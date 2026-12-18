/*
 * GET /api/auth/kakao — 카카오 로그인 화면으로 보내요.
 * state를 쿠키(HttpOnly; Secure; SameSite=Lax)에 잠깐 저장했다가 callback에서 확인해요.
 * KAKAO_CLIENT_ID가 없으면 마이 탭으로 안전하게 돌려보내요.
 */
import { preflight } from '../../_lib/tipsdb.js';
import {
  SITE_ORIGIN,
  randomHex,
  redirect,
  stateCookie,
  authErrorRedirect,
  kakaoConfig
} from '../../_lib/auth.js';

export function onRequestOptions() {
  return preflight();
}

export async function onRequestGet(context) {
  const env = (context && context.env) || {};
  const clientId = kakaoConfig(env).clientId;
  if (!clientId) return authErrorRedirect('kakao_not_configured');

  const state = randomHex(16);
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: SITE_ORIGIN + '/api/auth/kakao/callback',
    response_type: 'code',
    state
  });

  return redirect('https://kauth.kakao.com/oauth/authorize?' + params.toString(), {
    'set-cookie': stateCookie(state)
  });
}
