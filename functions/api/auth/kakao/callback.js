/*
 * GET /api/auth/kakao/callback — 카카오에서 돌아온 코드를 토큰으로 바꾸고 로그인 세션을 만들어요.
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
  kakaoConfig
} from '../../../_lib/auth.js';

export function onRequestOptions() {
  return preflight();
}

export async function onRequestGet(context) {
  const env = (context && context.env) || {};
  const request = context.request;
  const url = new URL(request.url);

  const cfg = kakaoConfig(env);
  if (!cfg.clientId) {
    return authErrorRedirect('kakao_not_configured');
  }
  if (url.searchParams.get('error')) {
    return authErrorRedirect('kakao_cancelled');
  }

  const code = url.searchParams.get('code') || '';
  const state = url.searchParams.get('state') || '';
  const savedState = getCookie(request, STATE_COOKIE);
  if (!code || !state || !savedState || !safeEqual(state, savedState)) {
    return authErrorRedirect('state_mismatch');
  }

  let accessToken = '';
  try {
    const form = new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: cfg.clientId,
      redirect_uri: SITE_ORIGIN + '/api/auth/kakao/callback',
      code
    });
    if (cfg.clientSecret) form.set('client_secret', cfg.clientSecret);
    const tokenRes = await fetch('https://kauth.kakao.com/oauth/token', {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json'
      },
      body: form.toString()
    });
    if (!tokenRes.ok) return redirectWithClearedState(authErrorRedirect('kakao_failed'));
    const token = await tokenRes.json();
    accessToken = (token && token.access_token) || '';
  } catch (e) {
    return redirectWithClearedState(authErrorRedirect('kakao_failed'));
  }
  if (!accessToken) return redirectWithClearedState(authErrorRedirect('kakao_failed'));

  let me = null;
  try {
    const meRes = await fetch('https://kapi.kakao.com/v2/user/me', {
      headers: { authorization: 'Bearer ' + accessToken, accept: 'application/json' }
    });
    if (!meRes.ok) return redirectWithClearedState(authErrorRedirect('kakao_failed'));
    me = await meRes.json();
  } catch (e) {
    return redirectWithClearedState(authErrorRedirect('kakao_failed'));
  }

  const providerId = me && me.id != null ? String(me.id).slice(0, 200) : '';
  if (!providerId) return redirectWithClearedState(authErrorRedirect('kakao_failed'));
  const rawNick =
    (me && me.kakao_account && me.kakao_account.profile && me.kakao_account.profile.nickname) ||
    (me && me.properties && me.properties.nickname) ||
    '';
  const nickname = clean(rawNick, 24) || '카카오 사용자';

  const db = env.DB;
  if (!db) return redirectWithClearedState(authErrorRedirect('db_error'));

  try {
    await ensureSchema(db);
    const userId = await upsertUser(db, 'kakao', providerId, nickname);
    const sessionId = await createSession(db, userId);
    /* 로그인 직후에만 마이 화면을 열어요 (새로고침하면 홈으로 열리도록 주소를 바로 정리해요) */
    const res = redirect(SITE_ORIGIN + '/?auth=1');
    res.headers.append('set-cookie', clearStateCookie());
    res.headers.append('set-cookie', sessionCookie(sessionId));
    return res;
  } catch (e) {
    return redirectWithClearedState(authErrorRedirect('server_error'));
  }
}

function redirectWithClearedState(res) {
  res.headers.append('set-cookie', clearStateCookie());
  return res;
}
