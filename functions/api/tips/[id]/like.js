/*
 * POST /api/tips/:id/like — 도움돼요 +1 (body: { delta: -1 } 이면 하나 줄이기)
 */
import { ensureSchema, json, preflight, dbMissing, dbError, clean, readJson } from '../../../_lib/tipsdb.js';

export function onRequestOptions() {
  return preflight();
}

export async function onRequestPost(context) {
  const db = context.env && context.env.DB;
  if (!db) return dbMissing();

  const tipId = clean(context.params && context.params.id, 80);
  if (!tipId) return json({ ok: false, error: 'bad_tip_id' }, 400);

  const payload = (await readJson(context.request)) || {};
  const delta = payload.delta === -1 ? -1 : 1;

  try {
    await ensureSchema(db);
    const found = await db.prepare('SELECT id FROM tips WHERE id = ?').bind(tipId).first();
    if (!found) return json({ ok: false, error: 'tip_not_found' }, 404);

    await db
      .prepare('UPDATE tips SET likes = MAX(likes + ?, 0) WHERE id = ?')
      .bind(delta, tipId)
      .run();

    const row = await db.prepare('SELECT likes FROM tips WHERE id = ?').bind(tipId).first();
    return json({ ok: true, likes: (row && row.likes) || 0 });
  } catch (e) {
    return dbError(e);
  }
}
