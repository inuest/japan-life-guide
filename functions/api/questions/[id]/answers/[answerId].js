/*
 * PATCH  /api/questions/:id/answers/:answerId — 답변 수정 / 공개·비공개 전환
 *   body: { body?, private? }
 *   - 답변 내용 수정: 답변 작성자 본인만
 *   - 공개 ↔ 비공개 전환: 답변 작성자 본인 또는 질문 작성자
 * DELETE /api/questions/:id/answers/:answerId — 답변 삭제 (답변 작성자 본인만)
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

async function loadPair(db, qId, aId) {
  const q = await db
    .prepare('SELECT id, author_token, user_id FROM questions WHERE id = ? LIMIT 1')
    .bind(qId)
    .first();
  if (!q) return { q: null, a: null };
  const a = await db
    .prepare('SELECT id, question_id, body, author, author_token, user_id, is_private, created_at FROM question_answers WHERE id = ? AND question_id = ? LIMIT 1')
    .bind(aId, qId)
    .first();
  return { q: q, a: a || null };
}

export async function onRequestPatch(context) {
  const db = context.env && context.env.DB;
  if (!db) return dbMissing();

  const qId = clean(context.params && context.params.id, 80);
  const aId = clean(context.params && context.params.answerId, 80);
  if (!qId || !aId) return json({ ok: false, error: 'bad_answer_id', message: '답변을 찾지 못했어요.' }, 400);

  try {
    await ensureSchema(db);
    const user = await getSessionUser(context.request, context.env, db);
    if (!user) return loginRequired();

    const payload = await readJson(context.request);
    if (!payload) return json({ ok: false, error: 'bad_request', message: '요청을 읽지 못했어요.' }, 400);
    if (honeypotHit(payload)) return spamRejected();

    const pair = await loadPair(db, qId, aId);
    if (!pair.q) return json({ ok: false, error: 'question_not_found', message: '이미 지워진 질문이에요.' }, 404);
    if (!pair.a) return json({ ok: false, error: 'answer_not_found', message: '이미 지워진 답변이에요.' }, 404);

    const token = readToken(context.request, null);
    const ansOwner = ownsRow(pair.a, user, token);
    const qOwner = ownsRow(pair.q, user, token);
    if (!ansOwner && !qOwner) return forbidden('이 답변을 바꿀 권한이 없어요.');

    let body = pair.a.body;
    let changed = false;
    if (payload.body !== undefined && payload.body !== null) {
      if (!ansOwner) return forbidden('답변 내용은 쓴 사람만 고칠 수 있어요.');
      body = clean(payload.body, 1000);
      if (!body) return json({ ok: false, error: 'body_required', message: '답변 내용을 적어주세요.' }, 400);
      if (linkCount(body) > 2) return tooManyLinks();
      changed = true;
    }

    let isPrivate = !!pair.a.is_private;
    if (payload.private !== undefined && payload.private !== null) {
      isPrivate = payload.private === true || payload.private === 1 || payload.private === 'true';
      changed = true;
    }
    if (!changed) return json({ ok: false, error: 'nothing_to_change', message: '바꿀 내용이 없어요.' }, 400);

    await db
      .prepare('UPDATE question_answers SET body = ?, is_private = ? WHERE id = ? AND question_id = ?')
      .bind(body, isPrivate ? 1 : 0, aId, qId)
      .run();

    /* 바뀐 뒤에도 화면이 지금 보는 사람 기준으로 다시 가려서 받아요 */
    const ansOwner2 = ownsRow(pair.a, user, token);
    const qOwner2 = ownsRow(pair.q, user, token);
    const canSee = !isPrivate || ansOwner2 || qOwner2;
    return json({
      ok: true,
      answer: {
        id: aId,
        question_id: qId,
        body: canSee ? body : '',
        author: pair.a.author || '익명',
        created_at: pair.a.created_at,
        private: isPrivate,
        hidden: isPrivate && !canSee,
        mine: ansOwner2,
        canToggle: !!(ansOwner2 || qOwner2)
      }
    });
  } catch (e) {
    return dbError(e);
  }
}

export async function onRequestDelete(context) {
  const db = context.env && context.env.DB;
  if (!db) return dbMissing();

  const qId = clean(context.params && context.params.id, 80);
  const aId = clean(context.params && context.params.answerId, 80);
  if (!qId || !aId) return json({ ok: false, error: 'bad_answer_id', message: '답변을 찾지 못했어요.' }, 400);

  const token = readToken(context.request, null);

  try {
    await ensureSchema(db);
    const user = await getSessionUser(context.request, context.env, db);
    if (!user) return loginRequired();

    const pair = await loadPair(db, qId, aId);
    if (!pair.a) return json({ ok: false, error: 'answer_not_found', message: '이미 지워졌어요.' }, 404);
    if (!ownsRow(pair.a, user, token)) return forbidden('내가 쓴 답변만 지울 수 있어요.');

    await db.prepare('DELETE FROM question_answers WHERE id = ? AND question_id = ?').bind(aId, qId).run();

    return json({ ok: true, deleted: aId });
  } catch (e) {
    return dbError(e);
  }
}
