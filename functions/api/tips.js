/*
 * GET  /api/tips  — 공유 꿀팁 목록 (답글 포함)
 * POST /api/tips  — 새 꿀팁 쓰기
 */
import {
  CATS,
  TAGS,
  ensureSchema,
  json,
  preflight,
  dbMissing,
  dbError,
  clean,
  readJson,
  newId
} from '../_lib/tipsdb.js';

export function onRequestOptions() {
  return preflight();
}

export async function onRequestGet(context) {
  const db = context.env && context.env.DB;
  if (!db) return dbMissing();

  try {
    await ensureSchema(db);

    const tips = await db
      .prepare(
        'SELECT id, cat, tag, title, body, author, likes, created_at FROM tips ORDER BY created_at DESC, rowid DESC LIMIT 200'
      )
      .all();
    const replies = await db
      .prepare(
        'SELECT id, tip_id, body, author, created_at FROM tip_replies ORDER BY created_at ASC, rowid ASC LIMIT 2000'
      )
      .all();

    const byTip = {};
    for (const r of (replies && replies.results) || []) {
      if (!byTip[r.tip_id]) byTip[r.tip_id] = [];
      byTip[r.tip_id].push({
        id: r.id,
        body: r.body,
        author: r.author,
        created_at: r.created_at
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

  const payload = await readJson(context.request);
  if (!payload) return json({ ok: false, error: 'bad_request' }, 400);

  const title = clean(payload.title, 80);
  const body = clean(payload.body, 2000);
  const author = clean(payload.author, 24) || '익명';
  const cat = CATS.indexOf(payload.cat) >= 0 ? payload.cat : 'life';
  const tag = TAGS.indexOf(payload.tag) >= 0 ? payload.tag : 'good';

  if (!title) return json({ ok: false, error: 'title_required' }, 400);
  if (!body) return json({ ok: false, error: 'body_required' }, 400);

  const tip = {
    id: newId('t'),
    cat,
    tag,
    title,
    body,
    author,
    likes: 0,
    created_at: new Date().toISOString(),
    replies: []
  };

  try {
    await ensureSchema(db);
    await db
      .prepare(
        'INSERT INTO tips (id, cat, tag, title, body, author, likes, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)'
      )
      .bind(tip.id, tip.cat, tip.tag, tip.title, tip.body, tip.author, tip.created_at)
      .run();
    return json({ ok: true, tip }, 201);
  } catch (e) {
    return dbError(e);
  }
}
