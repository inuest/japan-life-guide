/*
 * POST /api/tips/:id/replies — 꿀팁에 답글 남기기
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
  isDuplicateReply,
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

  const tipId = clean(context.params && context.params.id, 80);
  if (!tipId) return json({ ok: false, error: 'bad_tip_id', message: '글을 찾지 못했어요.' }, 400);

  try {
    await ensureSchema(db);
    const user = await getSessionUser(context.request, context.env, db);
    if (!user) return loginRequired();
    if (!user.nickname_set) return nicknameRequired();

    const payload = await readJson(context.request);
    if (!payload) return json({ ok: false, error: 'bad_request', message: '요청을 읽지 못했어요.' }, 400);
    if (honeypotHit(payload)) return spamRejected();

    const body = clean(payload.body, 1000);
    /* 작성자 이름은 화면이 보낸 값이 아니라 로그인 계정에 정해둔 닉네임을 써요 */
    const author = clean(user.nickname, 24) || '익명';
    const token = readToken(context.request, payload);
    if (!body) return json({ ok: false, error: 'body_required', message: '답글 내용을 적어주세요.' }, 400);
    if (linkCount(body) > 2) return tooManyLinks();

    const found = await db.prepare('SELECT id FROM tips WHERE id = ?').bind(tipId).first();
    if (!found) return json({ ok: false, error: 'tip_not_found', message: '이미 지워진 글이에요.' }, 404);

    const hash = await ipHash(context.request);
    const rate = await checkRate(db, hash, { action: 'reply', ...LIMITS.reply });
    if (!rate.ok) return tooFast(rate.retryAfter);

    if (await isDuplicateReply(db, tipId, body, 5 * 60 * 1000)) {
      return json({ ok: false, error: 'duplicate', message: '방금 같은 답글을 남겼어요.' }, 409);
    }

    const reply = {
      id: newId('r'),
      tip_id: tipId,
      body,
      author,
      created_at: new Date().toISOString(),
      mine: true
    };

    await db
      .prepare('INSERT INTO tip_replies (id, tip_id, body, author, author_token, user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(reply.id, reply.tip_id, reply.body, reply.author, token || null, user.id, reply.created_at)
      .run();

    await logEvent(db, hash, 'reply');

    return json({ ok: true, reply }, 201);
  } catch (e) {
    return dbError(e);
  }
}
