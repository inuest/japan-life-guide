/*
 * 구글·카카오 간편 로그인 공용 도우미 — 세션 쿠키(nm_session) · OAuth state 쿠키.
 *
 * 회원은 D1 `users`, 로그인 세션은 D1 `sessions`에 저장해요.
 * 표는 tipsdb.js의 ensureSchema()가 자동으로 만들기 때문에 따로 SQL을 돌릴 필요가 없어요.
 */

export const SITE_ORIGIN = 'https://nihonmate.pages.dev';
export const SESSION_COOKIE = 'nm_session';
export const STATE_COOKIE = 'nm_oauth_state';
export const SESSION_SECONDS = 30 * 24 * 60 * 60; /* 30일 */

/* 닉네임은 한 달(30일)에 한 번만 바꿀 수 있어요 */
export const NICKNAME_CHANGE_DAYS = 30;
export const NICKNAME_COOLDOWN_MS = NICKNAME_CHANGE_DAYS * 24 * 60 * 60 * 1000;

export function nextNicknameChangeAt(changedAt) {
  if (!changedAt) return null;
  const t = Date.parse(changedAt);
  if (isNaN(t)) return null;
  return new Date(t + NICKNAME_COOLDOWN_MS).toISOString();
}

const ID_RE = /^[A-Za-z0-9_-]{16,64}$/;

/* 환경변수에 딸려 들어온 앞뒤 공백·줄바꿈·BOM을 지워요. 없으면 빈 문자열. */
export function envValue(env, name) {
  const raw = env && env[name];
  if (raw == null) return '';
  return String(raw).replace(/^\uFEFF/, '').trim();
}

/* 화면이 물어보는 "지금 쓸 수 있는 로그인 수단" — 공백만 든 값은 없는 것으로 쳐요. */
export function oauthProviders(env) {
  return {
    google: !!envValue(env, 'GOOGLE_CLIENT_ID'),
    kakao: !!envValue(env, 'KAKAO_CLIENT_ID')
  };
}

export function googleConfig(env) {
  return {
    clientId: envValue(env, 'GOOGLE_CLIENT_ID'),
    clientSecret: envValue(env, 'GOOGLE_CLIENT_SECRET')
  };
}

export function kakaoConfig(env) {
  return {
    clientId: envValue(env, 'KAKAO_CLIENT_ID'),
    clientSecret: envValue(env, 'KAKAO_CLIENT_SECRET')
  };
}

export function getCookie(request, name) {
  let raw = '';
  try {
    raw = request.headers.get('cookie') || '';
  } catch (e) {
    raw = '';
  }
  if (!raw) return '';
  const parts = raw.split(';');
  for (const part of parts) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (k !== name) continue;
    const v = part.slice(i + 1).trim();
    try {
      return decodeURIComponent(v);
    } catch (e) {
      return v;
    }
  }
  return '';
}

export function sessionCookie(sessionId) {
  return (
    SESSION_COOKIE +
    '=' +
    sessionId +
    '; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=' +
    SESSION_SECONDS
  );
}

export function clearSessionCookie() {
  return SESSION_COOKIE + '=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0';
}

export function stateCookie(state) {
  return STATE_COOKIE + '=' + state + '; HttpOnly; Secure; SameSite=Lax; Path=/api/auth; Max-Age=600';
}

export function clearStateCookie() {
  return STATE_COOKIE + '=; HttpOnly; Secure; SameSite=Lax; Path=/api/auth; Max-Age=0';
}

export function randomHex(bytes) {
  const n = bytes || 24;
  const arr = new Uint8Array(n);
  try {
    crypto.getRandomValues(arr);
  } catch (e) {
    for (let i = 0; i < n; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function redirect(location, extraHeaders) {
  const headers = Object.assign(
    {
      location,
      'cache-control': 'no-store, no-cache, must-revalidate',
      pragma: 'no-cache'
    },
    extraHeaders || {}
  );
  return new Response(null, { status: 302, headers });
}

/* 오류는 화면(마이 탭)으로 돌려보내요 — 주소의 ?auth_error=...를 화면이 읽어 안내 */
export function authErrorRedirect(code) {
  return redirect(SITE_ORIGIN + '/#my?auth_error=' + encodeURIComponent(code || 'failed'));
}

/* 쿠키의 세션 id로 로그인 사용자를 찾아요. 없거나 만료됐으면 null. */
export async function getSessionUser(request, env, db) {
  if (!db) return null;
  const sid = getCookie(request, SESSION_COOKIE);
  if (!sid || !ID_RE.test(sid)) return null;
  const now = new Date().toISOString();
  let row = null;
  try {
    row = await db
      .prepare(
        'SELECT u.id AS id, u.provider AS provider, u.nickname AS nickname, ' +
          'u.nickname_set AS nickname_set, u.nickname_changed_at AS nickname_changed_at, s.expires_at AS expires_at ' +
          'FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? LIMIT 1'
      )
      .bind(sid)
      .first();
  } catch (e) {
    return null;
  }
  if (!row) return null;
  if (!row.expires_at || row.expires_at <= now) {
    try {
      await db.prepare('DELETE FROM sessions WHERE id = ?').bind(sid).run();
    } catch (e) {}
    return null;
  }
  const nickSet = !!row.nickname_set;
  const changedAt = row.nickname_changed_at || null;
  return {
    id: row.id,
    provider: row.provider,
    nickname: row.nickname,
    nickname_set: nickSet,
    nickname_changed_at: changedAt,
    next_nickname_change_at: nickSet ? nextNicknameChangeAt(changedAt) : null
  };
}

/* (provider, provider_id)가 같으면 같은 회원으로 보고, 사용자가 직접 닉네임을 정하기 전(nickname_set=0)에만
   소셜 프로필 이름을 따라 바꿔요. 한 번 정한 닉네임은 다음 로그인 때 덮어쓰지 않아요. */
export async function upsertUser(db, provider, providerId, nickname) {
  const now = new Date().toISOString();
  const existing = await db
    .prepare('SELECT id, nickname_set, nickname FROM users WHERE provider = ? AND provider_id = ? LIMIT 1')
    .bind(provider, providerId)
    .first();
  if (existing && existing.id) {
    if (!existing.nickname_set) {
      await db.prepare('UPDATE users SET nickname = ? WHERE id = ?').bind(nickname, existing.id).run();
    }
    return existing.id;
  }
  const id = 'u' + randomHex(12);
  try {
    await db
      .prepare(
        'INSERT INTO users (id, provider, provider_id, nickname, nickname_set, nickname_changed_at, created_at) VALUES (?, ?, ?, ?, 0, NULL, ?)'
      )
      .bind(id, provider, providerId, nickname, now)
      .run();
    return id;
  } catch (e) {
    /* 동시에 같은 사람이 로그인해 UNIQUE에 걸리면 이미 만들어진 회원을 다시 찾아요 */
    const again = await db
      .prepare('SELECT id FROM users WHERE provider = ? AND provider_id = ? LIMIT 1')
      .bind(provider, providerId)
      .first();
    if (again && again.id) return again.id;
    throw e;
  }
}

export async function createSession(db, userId) {
  const id = randomHex(24);
  const nowMs = Date.now();
  const createdAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + SESSION_SECONDS * 1000).toISOString();
  await db
    .prepare('INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .bind(id, userId, expiresAt, createdAt)
    .run();
  /* 오래된 세션은 가끔 정리해요 */
  if (Math.random() < 0.1) {
    try {
      await db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(createdAt).run();
    } catch (e) {}
  }
  return id;
}

export async function destroySession(request, db) {
  const sid = getCookie(request, SESSION_COOKIE);
  if (!sid || !ID_RE.test(sid) || !db) return;
  try {
    await db.prepare('DELETE FROM sessions WHERE id = ?').bind(sid).run();
  } catch (e) {}
}

/* state 값이 같은지 (길이 차이만큼 시간이 새지 않게 아주 단순하게 비교) */
export function safeEqual(a, b) {
  const x = String(a || '');
  const y = String(b || '');
  if (!x || !y || x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}
