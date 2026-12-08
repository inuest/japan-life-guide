/*
 * 꿀팁(D1) 공용 도우미 — Cloudflare Pages Functions.
 * 표는 첫 요청 때 자동으로 만들기 때문에 따로 SQL을 실행할 필요가 없어요.
 */

export const CATS = ['airport', 'med', 'care', 'life'];
export const TAGS = ['good', 'wish'];

const DDL = [
  `CREATE TABLE IF NOT EXISTS tips (
     id TEXT PRIMARY KEY,
     cat TEXT NOT NULL DEFAULT 'life',
     tag TEXT NOT NULL DEFAULT 'good',
     title TEXT NOT NULL,
     body TEXT NOT NULL,
     author TEXT NOT NULL DEFAULT '익명',
     likes INTEGER NOT NULL DEFAULT 0,
     created_at TEXT NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS idx_tips_created ON tips (created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS tip_replies (
     id TEXT PRIMARY KEY,
     tip_id TEXT NOT NULL,
     body TEXT NOT NULL,
     author TEXT NOT NULL DEFAULT '익명',
     created_at TEXT NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS idx_tip_replies_tip ON tip_replies (tip_id, created_at)`
];

/* 같은 인스턴스에서 두 번 만들지 않도록 약속을 기억해 둬요. */
let schemaReady = false;

export async function ensureSchema(db) {
  if (schemaReady) return;
  try {
    await db.batch(DDL.map((sql) => db.prepare(sql)));
  } catch (e) {
    /* batch가 막히는 환경이면 하나씩 만들어요 (IF NOT EXISTS라 여러 번 해도 안전) */
    for (const sql of DDL) await db.prepare(sql).run();
  }
  schemaReady = true;
}

export function cors() {
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '86400'
  };
}

export function json(data, status, extraHeaders) {
  const headers = Object.assign(
    {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store'
    },
    cors(),
    extraHeaders || {}
  );
  return new Response(JSON.stringify(data), { status: status || 200, headers });
}

export function preflight() {
  return new Response(null, { status: 204, headers: cors() });
}

export function dbMissing() {
  return json({ ok: false, error: 'db_not_bound' }, 503);
}

export function dbError(e) {
  const detail = String((e && e.message) || e || '').slice(0, 200);
  return json({ ok: false, error: 'db_error', detail }, 500);
}

/* 앞뒤 공백·제어문자를 정리하고 길이를 자르되, 잘린 이모지가 깨지지 않게 해요. */
export function clean(value, max) {
  if (typeof value !== 'string') return '';
  let out = value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
  if (out.length > max) {
    out = out.slice(0, max);
    const last = out.charCodeAt(out.length - 1);
    if (last >= 0xd800 && last <= 0xdbff) out = out.slice(0, -1);
  }
  return out;
}

export async function readJson(request) {
  let raw = '';
  try {
    raw = await request.text();
  } catch (e) {
    return null;
  }
  if (!raw || raw.length > 20000) return null;
  try {
    const out = JSON.parse(raw);
    return out && typeof out === 'object' && !Array.isArray(out) ? out : null;
  } catch (e) {
    return null;
  }
}

export function newId(prefix) {
  let tail = '';
  try {
    tail = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  } catch (e) {
    tail = Math.random().toString(36).slice(2, 14);
  }
  return (prefix || '') + Date.now().toString(36) + tail;
}
