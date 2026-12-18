/*
 * 임시 일회성 마이그레이션 — 꿀팁 1건의 작성일을 2026-12-15로 옮겨요.
 * 확인 후 바로 삭제하는 파일이에요.
 */
import { ensureSchema, json, preflight, dbError } from '../_lib/tipsdb.js';

const TIP_ID = 'tmxssgl0z84de4b7a60f4';
const NEW_DATE = '2026-12-15T08:20:00.000Z';

export function onRequestOptions() {
  return preflight();
}

export async function onRequestPost(context) {
  const db = context.env && context.env.DB;
  if (!db) return json({ ok: false, error: 'db_not_bound' }, 503);
  try {
    const body = await context.request.json().catch(() => ({}));
    if (!body || body.confirm !== 'nm-migrate-20261218') {
      return json({ ok: false, error: 'forbidden' }, 403);
    }
    await ensureSchema(db);
    await db.prepare('UPDATE tips SET created_at = ? WHERE id = ?').bind(NEW_DATE, TIP_ID).run();
    const row = await db.prepare('SELECT id, title, created_at FROM tips WHERE id = ?').bind(TIP_ID).first();
    return json({ ok: true, row: row || null });
  } catch (e) {
    return dbError(e);
  }
}
