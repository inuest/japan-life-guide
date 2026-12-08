/*
 * POST /api/tips/:id/replies — 꿀팁에 답글 남기기
 */
import {
  ensureSchema,
  json,
  preflight,
  dbMissing,
  dbError,
  clean,
  readJson,
  newId
} from '../../../_lib/tipsdb.js';

export function onRequestOptions() {
  return preflight();
}

export async function onRequestPost(context) {
  const db = context.env && context.env.DB;
  if (!db) return dbMissing();

  const tipId = clean(context.params && context.params.id, 80);
  if (!tipId) return json({ ok: false, error: 'bad_tip_id' }, 400);

  const payload = await readJson(context.request);
  if (!payload) return json({ ok: false, error: 'bad_request' }, 400);

  const body = clean(payload.body, 1000);
  const author = clean(payload.author, 24) || '익명';
  if (!body) return json({ ok: false, error: 'body_required' }, 400);

  try {
    await ensureSchema(db);

    const found = await db.prepare('SELECT id FROM tips WHERE id = ?').bind(tipId).first();
    if (!found) return json({ ok: false, error: 'tip_not_found' }, 404);

    const reply = {
      id: newId('r'),
      tip_id: tipId,
      body,
      author,
      created_at: new Date().toISOString()
    };

    await db
      .prepare('INSERT INTO tip_replies (id, tip_id, body, author, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(reply.id, reply.tip_id, reply.body, reply.author, reply.created_at)
      .run();

    return json({ ok: true, reply }, 201);
  } catch (e) {
    return dbError(e);
  }
}
