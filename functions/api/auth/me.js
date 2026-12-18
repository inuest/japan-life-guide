/*
 * GET /api/auth/me — 지금 로그인한 사람과 사용 가능한 로그인 수단을 알려줘요.
 * 응답: { ok: true, mode: "d1", user: { id, provider, nickname } | null, providers: { google, kakao } }
 */
import { ensureSchema, json, preflight, dbError } from '../../_lib/tipsdb.js';
import { getSessionUser } from '../../_lib/auth.js';

export function onRequestOptions() {
  return preflight();
}

export async function onRequestGet(context) {
  const env = (context && context.env) || {};
  const providers = {
    google: !!env.GOOGLE_CLIENT_ID,
    kakao: !!env.KAKAO_CLIENT_ID
  };
  const db = env.DB;
  if (!db) {
    return json({ ok: true, mode: 'local', user: null, providers });
  }
  try {
    await ensureSchema(db);
    const user = await getSessionUser(context.request, env, db);
    return json({ ok: true, mode: 'd1', user: user || null, providers });
  } catch (e) {
    return dbError(e);
  }
}
