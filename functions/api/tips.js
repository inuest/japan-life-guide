/*
 * GET    /api/tips — 공유 꿀팁 목록 (답글 포함)
 * POST   /api/tips — 새 꿀팁 쓰기
 */
import {
  CATS,
  TAGS,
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
  readToken,
  honeypotHit,
  linkCount,
  ipHash,
  checkRate,
  logEvent,
  isDuplicateTip,
  tooFast,
  spamRejected,
  tooManyLinks
} from '../_lib/tipsdb.js';
import { getSessionUser } from '../_lib/auth.js';

export function onRequestOptions() {
  return preflight();
}

export async function onRequestGet(context) {
  const db = context.env && context.env.DB;
  if (!db) return dbMissing();

  const token = readToken(context.request, null);

  try {
    await ensureSchema(db);
    const user = await getSessionUser(context.request, context.env, db);

    const tips = await db
      .prepare(
        'SELECT id, cat, tag, title, body, author, author_token, user_id, likes, created_at FROM tips ORDER BY created_at DESC, rowid DESC LIMIT 200'
      )
      .all();
    const replies = await db
      .prepare(
        'SELECT id, tip_id, body, author, author_token, user_id, created_at FROM tip_replies ORDER BY created_at ASC, rowid ASC LIMIT 2000'
      )
      .all();

    const byTip = {};
    for (const r of (replies && replies.results) || []) {
      if (!byTip[r.tip_id]) byTip[r.tip_id] = [];
      byTip[r.tip_id].push({
        id: r.id,
        body: r.body,
        author: r.author,
        created_at: r.created_at,
        mine: !!(
          (token && r.author_token && r.author_token === token) ||
          (user && r.user_id && r.user_id === user.id)
        )
      });
    }

    const list = ((tips && tips.results) || []).map((t) => ({
      id: t.id,
      cat: t.cat,
      tag: t.tag,
      title: t.title,
      body: t.body,
      author: t.author,
      likes: t.likes || 0,
      created_at: t.created_at,
      mine: !!(
        (token && t.author_token && t.author_token === token) ||
        (user && t.user_id && t.user_id === user.id)
      ),
      replies: byTip[t.id] || []
    }));

    return json({ ok: true, mode: 'd1', tips: list });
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

    const payload = await readJson(context.request);
    if (!payload) return json({ ok: false, error: 'bad_request', message: '요청을 읽지 못했어요.' }, 400);
    if (honeypotHit(payload)) return spamRejected();

    const title = clean(payload.title, 80);
    const body = clean(payload.body, 2000);
    const author = clean(payload.author, 24) || clean(user.nickname, 24) || '익명';
    const cat = CATS.indexOf(payload.cat) >= 0 ? payload.cat : 'life';
    const tag = TAGS.indexOf(payload.tag) >= 0 ? payload.tag : 'good';
    const token = readToken(context.request, payload);

    if (!title) return json({ ok: false, error: 'title_required', message: '제목을 적어주세요.' }, 400);
    if (!body) return json({ ok: false, error: 'body_required', message: '내용을 적어주세요.' }, 400);
    if (linkCount(title) + linkCount(body) > 2) return tooManyLinks();

    const hash = await ipHash(context.request);
    const rate = await checkRate(db, hash, { action: 'tip', ...LIMITS.tip });
    if (!rate.ok) return tooFast(rate.retryAfter);

    if (await isDuplicateTip(db, title, body, 5 * 60 * 1000)) {
      return json({ ok: false, error: 'duplicate', message: '방금 같은 글을 올렸어요.' }, 409);
    }

    const tip = {
      id: newId('t'),
      cat,
      tag,
      title,
      body,
      author,
      likes: 0,
      created_at: new Date().toISOString(),
      mine: true,
      replies: []
    };

    await db
      .prepare(
        'INSERT INTO tips (id, cat, tag, title, body, author, author_token, user_id, likes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)'
      )
      .bind(tip.id, tip.cat, tip.tag, tip.title, tip.body, tip.author, token || null, user.id, tip.created_at)
      .run();

    await logEvent(db, hash, 'tip');

    return json({ ok: true, tip }, 201);
  } catch (e) {
    return dbError(e);
  }
}
