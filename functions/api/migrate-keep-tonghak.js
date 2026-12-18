/*
 * 임시 정리 — 꿀팁 게시판에서 통학정기권 글(t20261208tonghak)만 남기고 나머지 글·답글을 지운다.
 * 확인이 끝나면 다음 커밋에서 이 파일을 지운다. (2026-12-18)
 *
 *   GET/POST /api/migrate-keep-tonghak?key=<MIGRATE_KEY>
 */
const KEY = 'nihonmate-2026-12-18-keep-tonghak';
const KEEP_ID = 't20261208tonghak';

export async function onRequestGet(context) {
  return run(context);
}
export async function onRequestPost(context) {
  return run(context);
}

function reply(data, status) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  });
}

async function run(context) {
  const url = new URL(context.request.url);
  if (url.searchParams.get('key') !== KEY) return reply({ ok: false, error: 'nope' }, 403);
  const db = context.env && context.env.DB;
  if (!db) return reply({ ok: false, error: 'no-db' }, 500);
  try {
    const beforeTips = await db.prepare('SELECT id, title FROM tips ORDER BY created_at DESC').all();
    const beforeReplies = await db.prepare('SELECT COUNT(*) AS n FROM tip_replies').first();

    const results = await db.batch([
      db.prepare('DELETE FROM tip_replies WHERE tip_id <> ?').bind(KEEP_ID),
      db.prepare('DELETE FROM tips WHERE id <> ?').bind(KEEP_ID),
      db.prepare('DELETE FROM tip_replies WHERE tip_id NOT IN (SELECT id FROM tips)')
    ]);

    const afterTips = await db.prepare('SELECT id, title, author, likes FROM tips ORDER BY created_at DESC').all();
    const afterReplies = await db.prepare('SELECT COUNT(*) AS n FROM tip_replies').first();
    return reply({
      ok: true,
      changes: (results || []).map((r) => (r && r.meta && r.meta.changes) || 0),
      before: { tips: (beforeTips.results || []).map((t) => t.id), replies: (beforeReplies && beforeReplies.n) || 0 },
      after: { tips: afterTips.results || [], replies: (afterReplies && afterReplies.n) || 0 }
    });
  } catch (e) {
    return reply({ ok: false, error: String((e && e.message) || e) }, 500);
  }
}
