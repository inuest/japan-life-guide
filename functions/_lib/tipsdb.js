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
     author_token TEXT,
     likes INTEGER NOT NULL DEFAULT 0,
     created_at TEXT NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS idx_tips_created ON tips (created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS tip_replies (
     id TEXT PRIMARY KEY,
     tip_id TEXT NOT NULL,
     body TEXT NOT NULL,
     author TEXT NOT NULL DEFAULT '익명',
     author_token TEXT,
     created_at TEXT NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS idx_tip_replies_tip ON tip_replies (tip_id, created_at)`,
  /* 꿀팁 신고 — 같은 글이 여러 번 신고되면 여기에 쌓여요 */
  `CREATE TABLE IF NOT EXISTS tip_reports (
     id TEXT PRIMARY KEY,
     tip_id TEXT NOT NULL,
     reason TEXT NOT NULL,
     detail TEXT NOT NULL DEFAULT '',
     reporter_user_id TEXT,
     reporter_token TEXT,
     ip_hash TEXT,
     created_at TEXT NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS idx_tip_reports_tip ON tip_reports (tip_id, created_at DESC)`,
  /* 질문하기(Q&A) — 질문과 답변(공개/비공개) */
  `CREATE TABLE IF NOT EXISTS questions (
     id TEXT PRIMARY KEY,
     cat TEXT NOT NULL DEFAULT 'life',
     title TEXT NOT NULL,
     body TEXT NOT NULL,
     author TEXT NOT NULL DEFAULT '익명',
     author_token TEXT,
     user_id TEXT,
     created_at TEXT NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS idx_questions_created ON questions (created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS question_answers (
     id TEXT PRIMARY KEY,
     question_id TEXT NOT NULL,
     body TEXT NOT NULL,
     author TEXT NOT NULL DEFAULT '익명',
     author_token TEXT,
     user_id TEXT,
     is_private INTEGER NOT NULL DEFAULT 0,
     created_at TEXT NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS idx_question_answers_q ON question_answers (question_id, created_at ASC)`,
  /* 세제·약 후기 (제품 키 = 세제 분류 key + '.' + 제품 id, 약은 'med.' + 약 id) */
  `CREATE TABLE IF NOT EXISTS product_reviews (
     id TEXT PRIMARY KEY,
     product TEXT NOT NULL,
     tags TEXT NOT NULL DEFAULT '[]',
     body TEXT NOT NULL DEFAULT '',
     author TEXT NOT NULL DEFAULT '익명',
     author_token TEXT,
     created_at TEXT NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS idx_product_reviews_product ON product_reviews (product, created_at DESC)`,
  /* 스팸 방지용 기록: 어느 IP(해시)가 언제 몇 번 썼는지 */
  `CREATE TABLE IF NOT EXISTS post_events (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     ip_hash TEXT NOT NULL,
     action TEXT NOT NULL,
     created_at INTEGER NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS idx_post_events_ip ON post_events (ip_hash, action, created_at)`,
  /* 구글·카카오 간편 로그인 — 회원 · 세션 · 기기 간 찜 목록 */
  `CREATE TABLE IF NOT EXISTS users (
     id TEXT PRIMARY KEY,
     provider TEXT NOT NULL,
     provider_id TEXT NOT NULL,
     nickname TEXT NOT NULL,
     nickname_set INTEGER NOT NULL DEFAULT 0,
     nickname_changed_at TEXT,
     created_at TEXT NOT NULL,
     UNIQUE(provider, provider_id)
   )`,
  `CREATE TABLE IF NOT EXISTS sessions (
     id TEXT PRIMARY KEY,
     user_id TEXT NOT NULL,
     expires_at TEXT NOT NULL,
     created_at TEXT NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id)`,
  `CREATE TABLE IF NOT EXISTS user_favorites (
     user_id TEXT PRIMARY KEY,
     data_json TEXT NOT NULL,
     updated_at TEXT NOT NULL
   )`
];

/* 이미 만들어진 표에도 조용히 칸을 더해요 (있으면 오류만 무시). */
const ADD_COLUMNS = [
  ['tips', 'author_token', 'TEXT'],
  ['tip_replies', 'author_token', 'TEXT'],
  /* 로그인한 사용자가 쓴 글·답글·후기 — 다른 기기에서도 내 것으로 보이게 */
  ['tips', 'user_id', 'TEXT'],
  ['tip_replies', 'user_id', 'TEXT'],
  ['product_reviews', 'user_id', 'TEXT'],
  /* 닉네임: 사용자가 직접 정했는지(nickname_set) · 마지막 변경 시각(30일에 한 번 제한) */
  ['users', 'nickname_set', 'INTEGER NOT NULL DEFAULT 0'],
  ['users', 'nickname_changed_at', 'TEXT']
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
  for (const [table, column, type] of ADD_COLUMNS) {
    try {
      const info = await db.prepare(`PRAGMA table_info(${table})`).all();
      const has = ((info && info.results) || []).some((c) => c.name === column);
      if (!has) await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`).run();
    } catch (e) {
      /* 이미 있는 칸이면 그대로 씁니다 */
    }
  }
  /* 사용자가 직접 정한 닉네임끼리는 대소문자 구분 없이 겹치지 않게 (임시 프로필명 nickname_set=0은 겹칠 수 있어요) */
  try {
    await db
      .prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_nickname_nocase ON users(LOWER(nickname)) WHERE nickname_set = 1')
      .run();
  } catch (e) {}
  schemaReady = true;
}

export function cors() {
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'access-control-allow-headers': 'content-type, x-author-token',
    'access-control-max-age': '86400'
  };
}

export function json(data, status, extraHeaders) {
  const headers = Object.assign(
    {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store, no-cache, must-revalidate',
      pragma: 'no-cache'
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
  return json({ ok: false, error: 'db_not_bound', message: '공유 서버가 아직 연결되지 않았어요.' }, 503);
}

/* 글·답글·후기 쓰기는 로그인한 사람만 (읽기·도움돼요는 그대로 열려 있음) */
export function loginRequired() {
  return json({ ok: false, error: 'login_required', message: '로그인해야 작성할 수 있어요.' }, 401);
}

/* 로그인은 했지만 아직 닉네임을 정하지 않은 사람이 글을 쓰려 할 때 */
export function nicknameRequired() {
  return json({ ok: false, error: 'nickname_required', message: '먼저 닉네임을 정해주세요.' }, 403);
}

/* 남의 글을 고치거나 지우려 할 때의 공통 403 응답 */
export function forbidden(message) {
  return json({ ok: false, error: 'forbidden', message: message || '내가 쓴 글만 수정할 수 있어요.' }, 403);
}

/* 서버 세션의 계정과 글 주인이 분명히 같을 때만 허용해요.
   - user_id가 있는 글: 반드시 로그인한 계정의 id와 같아야 함 (토큰만으로는 못 건드림)
   - user_id가 없는 로그인 전 예전 글: 로그인한 사람이 쓰던 브라우저 토큰(author_token)이 같을 때만 */
export function ownsRow(row, user, token) {
  if (!user || !row) return false;
  if (row.user_id) return row.user_id === user.id;
  return !!(token && row.author_token && row.author_token === token);
}

export function dbError(e) {
  const detail = String((e && e.message) || e || '').slice(0, 200);
  return json({ ok: false, error: 'db_error', detail, message: '서버에 잠깐 문제가 있어요. 잠시 뒤 다시 시도해 주세요.' }, 500);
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

/* ---------- 작성자 토큰 (로그인 없이 내 글만 지우기) ---------- */

export function readToken(request, payload) {
  let raw = '';
  try {
    raw = request.headers.get('x-author-token') || '';
  } catch (e) {
    raw = '';
  }
  if (!raw && payload && typeof payload.token === 'string') raw = payload.token;
  raw = String(raw || '').trim();
  /* 브라우저가 만든 UUID 모양만 받아요 */
  return /^[A-Za-z0-9_-]{16,64}$/.test(raw) ? raw : '';
}

/* 세제·제품 후기 태그 — 화면의 태그 칩과 같은 목록 */
export const PRODUCT_TAGS = ['세정력 좋음', '냄새 잡힘', '순해요', '가성비', '재구매'];
/* 약 후기 태그 — 약 상세 페이지의 「먹어본 후기」 칩과 같은 목록 */
export const MED_PRODUCT_TAGS = ['효과 좋음', '졸림 있음', '속 편함', '쓴맛/냄새', '재구매'];

/* 제품 키가 'med.'로 시작하면 약 후기, 아니면 세제·생활용품 후기 */
export function tagsForProduct(product) {
  return String(product || '').indexOf('med.') === 0 ? MED_PRODUCT_TAGS : PRODUCT_TAGS;
}

export function parseProductTags(raw, allowed) {
  const list = Array.isArray(allowed) ? allowed : PRODUCT_TAGS;
  try {
    const a = JSON.parse(raw || '[]');
    return Array.isArray(a)
      ? a.filter((t) => list.indexOf(t) >= 0).slice(0, 4)
      : [];
  } catch (e) {
    return [];
  }
}

/* ---------- 스팸 방지 ---------- */

const URL_RE = /https?:\/\/|www\.[a-z0-9-]+\.[a-z]{2,}/gi;

export function linkCount(text) {
  const m = String(text || '').match(URL_RE);
  return m ? m.length : 0;
}

/* 허니팟: 화면에 보이지 않는 칸. 사람은 비워 두고, 봇은 채워요. */
export function honeypotHit(payload) {
  if (!payload) return false;
  return ['website', 'url', 'homepage', 'hp'].some((k) => {
    const v = payload[k];
    return typeof v === 'string' && v.trim().length > 0;
  });
}

async function sha256(text) {
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 32);
  } catch (e) {
    /* crypto가 없는 환경 대비 (해시는 스팸 판정용이라 가벼운 것으로 충분) */
    let h = 0;
    for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
    return 'f' + (h >>> 0).toString(16);
  }
}

export async function ipHash(request) {
  let ip = '';
  try {
    ip = request.headers.get('cf-connecting-ip') || '';
    if (!ip) {
      const xf = request.headers.get('x-forwarded-for') || '';
      ip = xf.split(',')[0];
    }
  } catch (e) {}
  ip = String(ip || '').trim() || 'unknown';
  return sha256('nihonmate|' + ip);
}

/* 최근 기록을 보고 쓸 수 있는지 판단해요.
   opts: { action, limit, windowMs, cooldownMs } */
export async function checkRate(db, hash, opts) {
  const now = Date.now();
  const since = now - opts.windowMs;
  let rows = [];
  try {
    const r = await db
      .prepare(
        'SELECT created_at FROM post_events WHERE ip_hash = ? AND action = ? AND created_at > ? ORDER BY created_at DESC LIMIT 60'
      )
      .bind(hash, opts.action, since)
      .all();
    rows = (r && r.results) || [];
  } catch (e) {
    rows = [];
  }

  if (rows.length) {
    const last = rows[0].created_at;
    if (opts.cooldownMs && now - last < opts.cooldownMs) {
      return { ok: false, retryAfter: Math.max(1, Math.ceil((last + opts.cooldownMs - now) / 1000)) };
    }
  }
  if (rows.length >= opts.limit) {
    const oldest = rows[rows.length - 1].created_at;
    return { ok: false, retryAfter: Math.max(1, Math.ceil((oldest + opts.windowMs - now) / 1000)) };
  }
  return { ok: true };
}

export async function logEvent(db, hash, action) {
  try {
    await db.prepare('INSERT INTO post_events (ip_hash, action, created_at) VALUES (?, ?, ?)').bind(hash, action, Date.now()).run();
    /* 오래된 기록은 가끔 정리 (하루 지난 것) */
    if (Math.random() < 0.05) {
      await db.prepare('DELETE FROM post_events WHERE created_at < ?').bind(Date.now() - 86400000).run();
    }
  } catch (e) {}
}

/* 같은 내용이 방금 올라갔는지 (5분) */
export async function isDuplicateTip(db, title, body, windowMs) {
  const since = new Date(Date.now() - windowMs).toISOString();
  const row = await db
    .prepare('SELECT id FROM tips WHERE title = ? AND body = ? AND created_at > ? LIMIT 1')
    .bind(title, body, since)
    .first();
  return !!row;
}

export async function isDuplicateReply(db, tipId, body, windowMs) {
  const since = new Date(Date.now() - windowMs).toISOString();
  const row = await db
    .prepare('SELECT id FROM tip_replies WHERE tip_id = ? AND body = ? AND created_at > ? LIMIT 1')
    .bind(tipId, body, since)
    .first();
  return !!row;
}

/* 같은 제품에 같은 내용·태그의 후기가 방금 올라갔는지 (5분) */
export async function isDuplicateReview(db, product, body, tagsKey, windowMs) {
  const since = new Date(Date.now() - windowMs).toISOString();
  const row = await db
    .prepare('SELECT id FROM product_reviews WHERE product = ? AND body = ? AND tags = ? AND created_at > ? LIMIT 1')
    .bind(product, body, tagsKey, since)
    .first();
  return !!row;
}

export const LIMITS = {
  tip: { limit: 5, windowMs: 10 * 60 * 1000, cooldownMs: 10 * 1000 },
  reply: { limit: 15, windowMs: 10 * 60 * 1000, cooldownMs: 5 * 1000 },
  review: { limit: 10, windowMs: 10 * 60 * 1000, cooldownMs: 5 * 1000 },
  report: { limit: 10, windowMs: 10 * 60 * 1000, cooldownMs: 3 * 1000 },
  question: { limit: 5, windowMs: 10 * 60 * 1000, cooldownMs: 10 * 1000 },
  answer: { limit: 15, windowMs: 10 * 60 * 1000, cooldownMs: 5 * 1000 }
};

export function tooFast(retryAfter) {
  var message;
  if (retryAfter >= 60) {
    message = '잠시 후 다시 시도해 주세요 (약 ' + Math.ceil(retryAfter / 60) + '분 뒤)';
  } else if (retryAfter > 1) {
    message = '너무 빨라요. ' + retryAfter + '초 뒤에 다시 시도해 주세요.';
  } else {
    message = '잠시 후 다시 시도해 주세요.';
  }
  return json({ ok: false, error: 'rate_limited', retry_after: retryAfter, message: message }, 429);
}

export function spamRejected() {
  return json({ ok: false, error: 'spam', message: '잠시 후 다시 시도해 주세요.' }, 400);
}

export function tooManyLinks() {
  return json({ ok: false, error: 'too_many_links', message: '링크는 2개까지 넣을 수 있어요.' }, 400);
}
