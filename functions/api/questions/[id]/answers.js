/*
 * POST /api/questions/:id/answers — 질문에 답변 달기
 *   body: { body, private?: true|false, token?, website? }
 *
 * - 로그인 + 닉네임을 정한 사람만 쓸 수 있어요.
 * - private: true 면 질문 작성자와 답변 작성자 본인만 볼 수 있어요.
 */
import {
  LIMITS,
  ensureSchema,
  json,
  preflight,
  dbMissing,
  dbError,
  clean,
  readJson,
  newId,
  loginRequired,
  nicknameRequired,
  readToken,
  honeypotHit,
  linkCount,
  ipHash,
  checkRate,
  logEvent,
  tooFast,
  spamRejected,
  tooManyLinks
} from '../../../_lib/tipsdb.js';
import { getSessionUser } from '../../../_lib/auth.js';

export function onRequestOptions() {
  return preflight();
}

export async function onRequestPost(context) {
  const db = context.env && context.env.DB;
  if (!db) return dbMissing();

  const qId = clean(context.params && context.params.id, 80);
  if (!qId) return json({ ok: false, error: 'bad_question_id', message: '질문을 찾지 못했어요.' }, 400);

  try {
    await ensureSchema(db);
    const user = await getSessionUser(context.request, context.env, db);
    if (!user) return loginRequired();
    if (!user.nickname_set) return nicknameRequired();

    const q = await db.prepare('SELECT id, author_token, user_id FROM questions WHERE id = ? LIMIT 1').bind(qId).first();
    if (!q) return json({ ok: false, error: 'question_not_found', message: '이미 지워진 질문이에요.' }, 404);

    const payload = await readJson(context.request);
    if (!payload) return json({ ok: false, error: 'bad_request', message: '요청을 읽지 못했어요.' }, 400);
    if (honeypotHit(payload)) return spamRejected();

    const body = clean(payload.body, 1000);
    const isPrivate = payload.private === true || payload.private === 1 || payload.private === 'true';
    const author = clean(user.nickname, 24) || '익명';
    const token = readToken(context.request, payload);

    if (!body) return json({ ok: false, error: 'body_required', message: '답변 내용을 적어주세요.' }, 400);
    if (linkCount(body) > 2) return tooManyLinks();

    const hash = await ipHash(context.request);
    const rate = await checkRate(db, hash, { action: 'answer', ...LIMITS.answer });
    if (!rate.ok) return tooFast(rate.retryAfter);

    const since = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    const dup = await db
      .prepare('SELECT id FROM question_answers WHERE question_id = ? AND body = ? AND is_private = ? AND created_at > ? LIMIT 1')
      .bind(qId, body, isPrivate ? 1 : 0, since)
      .first();
    if (dup) return json({ ok: false, error: 'duplicate', message: '방금 같은 답변을 남겼어요.' }, 409);

    const a = {
      id: newId('a'),
      question_id: qId,
      body: body,
      author: author,
      created_at: new Date().toISOString(),
      private: isPrivate,
      hidden: false,
      mine: true,
      canToggle: true
    };

    await db
      .prepare(
        'INSERT INTO question_answers (id, question_id, body, author, author_token, user_id, is_private, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .bind(a.id, qId, a.body, a.author, token || null, user.id, isPrivate ? 1 : 0, a.created_at)
      .run();

    await logEvent(db, hash, 'answer');

    return json({ ok: true, answer: a }, 201);
  } catch (e) {
    return dbError(e);
  }
}
