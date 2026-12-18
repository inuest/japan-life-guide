/*
 * POST /api/auth/logout — 로그인 세션을 지우고 nm_session 쿠키를 만료시켜요.
 */
import { ensureSchema, json, preflight } from '../../_lib/tipsdb.js';
import { clearSessionCookie, destroySession } from '../../_lib/auth.js';

export function onRequestOptions() {
  return preflight();
}

export async function onRequestPost(context) {
  const db = context.env && context.env.DB;
  if (db) {
    try {
      await ensureSchema(db);
      await destroySession(context.request, db);
    } catch (e) {
      /* 쿠키는 그래도 지워요 */
    }
  }
  const res = json({ ok: true, logged_out: true });
  res.headers.append('set-cookie', clearSessionCookie());
  return res;
}
