/*
 * GET  /api/questions — 질문하기(Q&A) 목록 (답변 포함)
 * POST /api/questions — 새 질문 올리기 { title, body, cat, token?, website? }
 *
 * 비공개 답변은 질문 작성자와 답변 작성자 본인에게만 본문이 보여요.
 * 권한 없는 사람에게는 body를 비우고 hidden: true 로 내려보냅니다.
 */
import {
  CATS,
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
  tooManyLinks,
  ownsRow
} from '../_lib/tipsdb.js';
import { getSessionUser } from '../_lib/auth.js';

export function onRequestOptions() {
  return preflight();
}

/* 질문 행 하나와 답변 행 목록 → 화면에 내려줄 모양 (비공개 답변은 권한을 확인해 가려요) */
export function shapeQuestion(q, answers, user, token) {
  const qOwner = ownsRow(q, user, token);
  const list = (answers || []).map((a) => {
    const ansOwner = ownsRow(a, user, token);
    const isPrivate = !!a.is_private;
    const canSee = !isPrivate || ansOwner || qOwner;
    return {
      id: a.id,
      question_id: a.question_id,
      body: canSee ? a.body : '',
      author: a.author,
      created_at: a.created_at,
      private: isPrivate,
      hidden: isPrivate && !canSee,
      mine: ansOwner,
      canToggle: !!(ansOwner || qOwner)
    };
  });
  return {
    id: q.id,
    cat: CATS.indexOf(q.cat) >= 0 ? q.cat : 'life',
    title: q.title,
    body: q.body,
    author: q.author,
    created_at: q.created_at,
    mine: qOwner,
    answers: list
  };
}

export async function onRequestGet(context) {
  const db = context.env && context.env.DB;
  if (!db) return dbMissing();

  const token = readToken(context.request, null);

  try {
    await ensureSchema(db);
    const user = await getSessionUser(context.request, context.env, db);

    const qs = await db
      .prepare('SELECT id, cat, title, body, author, author_token, user_id, created_at FROM questions ORDER BY created_at DESC, rowid DESC LIMIT 200')
      .all();
    const ans = await db
      .prepare('SELECT id, question_id, body, author, author_token, user_id, is_private, created_at FROM question_answers ORDER BY created_at ASC, rowid ASC LIMIT 3000')
      .all();

    const byQ = {};
    for (const a of (ans && ans.results) || []) {
      if (!byQ[a.question_id]) byQ[a.question_id] = [];
      byQ[a.question_id].push(a);
    }

    const questions = ((qs && qs.results) || []).map((q) => shapeQuestion(q, byQ[q.id] || [], user, token));

    return json({ ok: true, mode: 'd1', questions: questions });
  } catch (e) {
    return dbError(e);
  }
}

export async function onRequestPost(context) {
  const db = context.env && context.env.DB;
  if (!db) return dbMissing();

  try {
    await ensureSchema(db);
    const user = await getSessionUser(context.request, context.env, db);
    if (!user) return loginRequired();
    if (!user.nickname_set) return nicknameRequired();

    const payload = await readJson(context.request);
    if (!payload) return json({ ok: false, error: 'bad_request', message: '요청을 읽지 못했어요.' }, 400);
    if (honeypotHit(payload)) return spamRejected();

    const title = clean(payload.title, 80);
    const body = clean(payload.body, 1000);
    const author = clean(user.nickname, 24) || '익명';
    const cat = CATS.indexOf(payload.cat) >= 0 ? payload.cat : 'life';
    const token = readToken(context.request, payload);

    if (!title) return json({ ok: false, error: 'title_required', message: '질문 제목을 적어주세요.' }, 400);
    if (!body) return json({ ok: false, error: 'body_required', message: '질문 내용을 적어주세요.' }, 400);
    if (linkCount(title) + linkCount(body) > 2) return tooManyLinks();

    const hash = await ipHash(context.request);
    const rate = await checkRate(db, hash, { action: 'question', ...LIMITS.question });
    if (!rate.ok) return tooFast(rate.retryAfter);

    const since = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    const dup = await db
      .prepare('SELECT id FROM questions WHERE title = ? AND body = ? AND created_at > ? LIMIT 1')
      .bind(title, body, since)
      .first();
    if (dup) return json({ ok: false, error: 'duplicate', message: '방금 같은 질문을 올렸어요.' }, 409);

    const q = {
      id: newId('q'),
      cat: cat,
      title: title,
      body: body,
      author: author,
      created_at: new Date().toISOString(),
      mine: true,
      answers: []
    };

    await db
      .prepare('INSERT INTO questions (id, cat, title, body, author, author_token, user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(q.id, q.cat, q.title, q.body, q.author, token || null, user.id, q.created_at)
      .run();

    await logEvent(db, hash, 'question');

    return json({ ok: true, question: q }, 201);
  } catch (e) {
    return dbError(e);
  }
}
