/*
 * DELETE /api/tips/:id/replies/:replyId — 내가 쓴 답글 지우기
 */
import {
  ensureSchema,
  json,
  preflight,
  dbMissing,
  dbError,
  clean,
  readJson,
  readToken
} from '../../../../_lib/tipsdb.js';
import { getSessionUser } from '../../../../_lib/auth.js';

export function onRequestOptions() {
  return preflight();
}

export async function onRequestDelete(context) {
  const db = context.env && context.env.DB;
  if (!db) return dbMissing();

  const tipId = clean(context.params && context.params.id, 80);
  const replyId = clean(context.params && context.params.replyId, 80);
  if (!tipId || !replyId) return json({ ok: false, error: 'bad_id', message: '답글을 찾지 못했어요.' }, 400);

  const payload = await readJson(context.request);
  const token = readToken(context.request, payload);

  try {
    await ensureSchema(db);
    const user = await getSessionUser(context.request, context.env, db);

    const row = await db
      .prepare('SELECT id, tip_id, author_token, user_id FROM tip_replies WHERE id = ? AND tip_id = ?')
      .bind(replyId, tipId)
      .first();
    if (!row) return json({ ok: false, error: 'reply_not_found', message: '이미 지워졌어요.' }, 404);
    const tokenOk = !!(token && row.author_token && row.author_token === token);
    const userOk = !!(user && row.user_id && row.user_id === user.id);
    if (!tokenOk && !userOk) {
      return json({ ok: false, error: 'forbidden', message: '내가 쓴 답글만 지울 수 있어요.' }, 403);
    }

    await db.prepare('DELETE FROM tip_replies WHERE id = ?').bind(replyId).run();
    return json({ ok: true, deleted: replyId });
  } catch (e) {
    return dbError(e);
  }
}
