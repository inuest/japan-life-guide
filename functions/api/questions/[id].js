/*
 * PATCH  /api/questions/:id — 내가 올린 질문 고치기 (제목·내용·카테고리)
 * DELETE /api/questions/:id — 내가 올린 질문 지우기 (달린 답변도 함께)
 *
 * 권한은 서버 세션과 글 주인을 대조해 판단해요. 남의 질문이면 403.
 */
import {
  CATS,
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
} from '../../_lib/tipsdb.js';
import { getSessionUser } from '../../_lib/auth.js';

export function onRequestOptions() {
  return preflight();
}

export async function onRequestPatch(context) {
  const db = context.env && context.env.DB;
  if (!db) return dbMissing();

  const qId = clean(context.params && context.params.id, 80);
  if (!qId) return json({ ok: false, error: 'bad_question_id', message: '질문을 찾지 못했어요.' }, 400);

  try {
    await ensureSchema(db);
    const user = await getSessionUser(context.request, context.env, db);
    if (!user) return loginRequired();

    const payload = await readJson(context.request);
    if (!payload) return json({ ok: false, error: 'bad_request', message: '요청을 읽지 못했어요.' }, 400);
    if (honeypotHit(payload)) return spamRejected();

    const row = await db
      .prepare('SELECT id, cat, title, body, author, author_token, user_id FROM questions WHERE id = ?')
      .bind(qId)
      .first();
    if (!row) return json({ ok: false, error: 'question_not_found', message: '이미 지워졌어요.' }, 404);

    const token = readToken(context.request, null);
    if (!ownsRow(row, user, token)) return forbidden('내가 올린 질문만 수정할 수 있어요.');

    const title = clean(payload.title, 80);
    const body = clean(payload.body, 1000);
    if (!title) return json({ ok: false, error: 'title_required', message: '질문 제목을 적어주세요.' }, 400);
    if (!body) return json({ ok: false, error: 'body_required', message: '질문 내용을 적어주세요.' }, 400);

    let cat = row.cat;
    if (payload.cat !== undefined && payload.cat !== null) {
      if (CATS.indexOf(payload.cat) < 0) {
        return json({ ok: false, error: 'bad_cat', message: '분류를 다시 골라주세요.' }, 400);
      }
      cat = payload.cat;
    }
    if (linkCount(title) + linkCount(body) > 2) return tooManyLinks();

    const upd = row.user_id
      ? await db
          .prepare('UPDATE questions SET cat = ?, title = ?, body = ? WHERE id = ? AND user_id = ?')
          .bind(cat, title, body, qId, user.id)
          .run()
      : await db
          .prepare('UPDATE questions SET cat = ?, title = ?, body = ? WHERE id = ? AND user_id IS NULL AND author_token = ?')
          .bind(cat, title, body, qId, token)
          .run();
    if (upd && upd.meta && typeof upd.meta.changes === 'number' && upd.meta.changes === 0) {
      return forbidden('내가 올린 질문만 수정할 수 있어요.');
    }

    return json({ ok: true, question: { id: qId, cat: cat, title: title, body: body, author: row.author || '' } });
  } catch (e) {
    return dbError(e);
  }
}

export async function onRequestDelete(context) {
  const db = context.env && context.env.DB;
  if (!db) return dbMissing();

  const qId = clean(context.params && context.params.id, 80);
  if (!qId) return json({ ok: false, error: 'bad_question_id', message: '질문을 찾지 못했어요.' }, 400);

  const token = readToken(context.request, null);

  try {
    await ensureSchema(db);
    const user = await getSessionUser(context.request, context.env, db);
    if (!user) return loginRequired();

    const row = await db
      .prepare('SELECT id, author_token, user_id FROM questions WHERE id = ?')
      .bind(qId)
      .first();
    if (!row) return json({ ok: false, error: 'question_not_found', message: '이미 지워졌어요.' }, 404);
    if (!ownsRow(row, user, token)) return forbidden('내가 올린 질문만 지울 수 있어요.');

    await db.batch([
      db.prepare('DELETE FROM question_answers WHERE question_id = ?').bind(qId),
      db.prepare('DELETE FROM questions WHERE id = ?').bind(qId)
    ]);

    return json({ ok: true, deleted: qId });
  } catch (e) {
    return dbError(e);
  }
}
