/*
 * 임시 마이그레이션 — 꿀팁 예시 ex-airport 의 제목·작성자만 바꾼다.
 * 확인이 끝나면 다음 커밋에서 이 파일을 지운다. (2026-12-14)
 *
 *   GET/POST /api/migrate-airport-example?key=<MIGRATE_KEY>
 */
const KEY = 'nihonmate-2026-12-14-airport';
const TITLE = '공항에서 資格外活動許可 같이 내면 알바 허가 끝납니다';
const AUTHOR = '아이우에오';

export async function onRequestGet(context) {
  return run(context);
}
export async function onRequestPost(context) {
  return run(context);
}

async function run(context) {
  const url = new URL(context.request.url);
  if (url.searchParams.get('key') !== KEY) {
    return new Response(JSON.stringify({ ok: false, error: 'nope' }), {
      status: 403,
      headers: { 'content-type': 'application/json; charset=utf-8' }
    });
  }
  const db = context.env && context.env.DB;
  if (!db) {
    return new Response(JSON.stringify({ ok: false, error: 'no-db' }), {
      status: 500,
      headers: { 'content-type': 'application/json; charset=utf-8' }
    });
  }
  try {
    const res = await db
      .prepare('UPDATE tips SET title = ?, author = ? WHERE id = ?')
      .bind(TITLE, AUTHOR, 'ex-airport')
      .run();
    const after = await db
      .prepare('SELECT id, title, author FROM tips WHERE id = ?')
      .bind('ex-airport')
      .all();
    return new Response(
      JSON.stringify({ ok: true, changed: res.meta && res.meta.changes, rows: after.results }),
      { headers: { 'content-type': 'application/json; charset=utf-8' } }
    );
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: String(e) }), {
      status: 500,
      headers: { 'content-type': 'application/json; charset=utf-8' }
    });
  }
}
