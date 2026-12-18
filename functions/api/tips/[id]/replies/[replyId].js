/*
 * PATCH  /api/tips/:id/replies/:replyId — 내가 쓴 답글 고치기
 * DELETE /api/tips/:id/replies/:replyId — 내가 쓴 답글 지우기
 *
 * 서버 세션(HttpOnly nm_session)과 글 주인을 서버에서 대조해요.
 * 로그인 없으면 401, 남의 글이면 403.
 */
import {
  ensureSchema,
  json,
  preflight,
  dbMissing,
  dbError,
  clean,
  readJson,
  readToken,
  loginRequired,
  forbidden,
  ownsRow,
  honeypotHit,
  linkCount,
  spamRejected,
  tooManyLinks
} from '../../../../_lib/tipsdb.js';
import { getSessionUser } from '../../../../_lib/auth.js';

export function onRequestOptions() {
  return preflight();
}

export async function onRequestPatch(context) {
  const db = context.env && context.env.DB;
  if (!db) return dbMissing();

  const tipId = clean(context.params && context.params.id, 80);
  const replyId = clean(context.params && context.params.replyId, 80);
  if (!tipId || !replyId) return json({ ok: false, error: 'bad_id', message: '답글을 찾지 못했어요.' }, 400);

  try {
    await ensureSchema(db);
    const user = await getSessionUser(context.request, context.env, db);
    if (!user) return loginRequired();

    const payload = await readJson(context.request);
    if (!payload) return json({ ok: false, error: 'bad_request', message: '요청을 읽지 못했어요.' }, 400);
    if (honeypotHit(payload)) return spamRejected();

    const row = await db
      .prepare(
        'SELECT id, tip_id, body, author, author_token, user_id, created_at FROM tip_replies WHERE id = ? AND tip_id = ?'
      )
      .bind(replyId, tipId)
      .first();
    if (!row) return json({ ok: false, error: 'reply_not_found', message: '이미 지워졌어요.' }, 404);

    const token = readToken(context.request, null);
    if (!ownsRow(row, user, token)) return forbidden('내가 쓴 답글만 수정할 수 있어요.');

    const body = clean(payload.body, 1000);
    if (!body) return json({ ok: false, error: 'body_required', message: '답글 내용을 적어주세요.' }, 400);
    if (linkCount(body) > 2) return tooManyLinks();

    const upd = row.user_id
      ? await db
          .prepare('UPDATE tip_replies SET body = ? WHERE id = ? AND tip_id = ? AND user_id = ?')
          .bind(body, replyId, tipId, user.id)
          .run()
      : await db
          .prepare('UPDATE tip_replies SET body = ? WHERE id = ? AND tip_id = ? AND user_id IS NULL AND author_token = ?')
          .bind(body, replyId, tipId, token)
          .run();
    if (upd && upd.meta && typeof upd.meta.changes === 'number' && upd.meta.changes === 0) {
      return forbidden('내가 쓴 답글만 수정할 수 있어요.');
    }

    return json(
      {
        ok: true,
        reply: {
          id: replyId,
          tip_id: tipId,
          body,
          author: row.author || '익명',
          created_at: row.created_at
        }
      },
      200,
      { 'cache-control': 'no-store' }
    );
  } catch (e) {
    return dbError(e);
  }
}

export async function onRequestDelete(context) {
  const db = context.env && context.env.DB;
  if (!db) return dbMissing();

  const tipId = clean(context.params && context.params.id, 80);
  const replyId = clean(context.params && context.params.replyId, 80);
  if (!tipId || !replyId) return json({ ok: false, error: 'bad_id', message: '답글을 찾지 못했어요.' }, 400);

  const payload = await readJson(context.request);
  const token = readToken(context.request, null);

  try {
    await ensureSchema(db);
    const user = await getSessionUser(context.request, context.env, db);
    if (!user) return loginRequired();

    const row = await db
      .prepare('SELECT id, tip_id, author_token, user_id FROM tip_replies WHERE id = ? AND tip_id = ?')
      .bind(replyId, tipId)
      .first();
    if (!row) return json({ ok: false, error: 'reply_not_found', message: '이미 지워졌어요.' }, 404);
    if (!ownsRow(row, user, token)) return forbidden('내가 쓴 답글만 지울 수 있어요.');

    await db.prepare('DELETE FROM tip_replies WHERE id = ? AND tip_id = ?').bind(replyId, tipId).run();
    return json({ ok: true, deleted: replyId });
  } catch (e) {
    return dbError(e);
  }
}
