/*
 * GET /api/auth/google/callback — 구글에서 돌아온 코드를 토큰으로 바꾸고 로그인 세션을 만들어요.
 */
import { ensureSchema, clean, preflight } from '../../../_lib/tipsdb.js';
import {
  SITE_ORIGIN,
  STATE_COOKIE,
  getCookie,
  clearStateCookie,
  sessionCookie,
  redirect,
  authErrorRedirect,
  safeEqual,
  upsertUser,
  createSession,
  googleConfig
} from '../../../_lib/auth.js';

export function onRequestOptions() {
  return preflight();
}

export async function onRequestGet(context) {
  const env = (context && context.env) || {};
  const request = context.request;
  const url = new URL(request.url);

  const cfg = googleConfig(env);
  if (!cfg.clientId || !cfg.clientSecret) {
    return authErrorRedirect('google_not_configured');
  }
  if (url.searchParams.get('error')) {
    return authErrorRedirect('google_cancelled');
  }

  const code = url.searchParams.get('code') || '';
  const state = url.searchParams.get('state') || '';
  const savedState = getCookie(request, STATE_COOKIE);
  if (!code || !state || !savedState || !safeEqual(state, savedState)) {
    return authErrorRedirect('state_mismatch');
  }

  let accessToken = '';
  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json'
      },
      body: new URLSearchParams({
        code,
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        redirect_uri: SITE_ORIGIN + '/api/auth/google/callback',
        grant_type: 'authorization_code'
      }).toString()
    });
    if (!tokenRes.ok) {
      return redirectWithClearedState(authErrorRedirect('google_failed'));
    }
    const token = await tokenRes.json();
    accessToken = (token && token.access_token) || '';
  } catch (e) {
    return redirectWithClearedState(authErrorRedirect('google_failed'));
  }
  if (!accessToken) return redirectWithClearedState(authErrorRedirect('google_failed'));

  let info = null;
  try {
    const uiRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { authorization: 'Bearer ' + accessToken, accept: 'application/json' }
    });
    if (!uiRes.ok) return redirectWithClearedState(authErrorRedirect('google_failed'));
    info = await uiRes.json();
  } catch (e) {
    return redirectWithClearedState(authErrorRedirect('google_failed'));
  }

  const providerId = info && info.sub ? String(info.sub).slice(0, 200) : '';
  if (!providerId) return redirectWithClearedState(authErrorRedirect('google_failed'));
  const nickname = clean((info && info.name) || '', 24) || '구글 사용자';

  const db = env.DB;
  if (!db) return redirectWithClearedState(authErrorRedirect('db_error'));

  try {
    await ensureSchema(db);
    const userId = await upsertUser(db, 'google', providerId, nickname);
    const sessionId = await createSession(db, userId);
    /* 로그인 직후에만 마이 화면을 열어요. 주소를 깨끗한 /?auth=1 로 돌려보내고,
       화면이 안내를 읽은 뒤 주소를 / 로 바꿔서 새로고침하면 항상 홈으로 열리게 해요. */
    const res = redirect(SITE_ORIGIN + '/?auth=1');
    res.headers.append('set-cookie', clearStateCookie());
    res.headers.append('set-cookie', sessionCookie(sessionId));
    return res;
  } catch (e) {
    return redirectWithClearedState(authErrorRedirect('server_error'));
  }
}

/* 실패해도 state 쿠키는 한 번 쓰고 지워요 (이미 로그인된 세션은 건드리지 않아요) */
function redirectWithClearedState(res) {
  res.headers.append('set-cookie', clearStateCookie());
  return res;
}
