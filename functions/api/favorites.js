/*
 * GET /api/favorites — 로그인한 사용자의 찜 목록(약·세제)을 돌려줘요.
 * PUT /api/favorites — 이 기기의 찜 목록을 서버에 저장해요. { med: [...], care: [...] }
 *
 * 로그인 세션(nm_session 쿠키)이 있어야 하고, 없으면 401 unauthorized.
 */
import { ensureSchema, json, preflight, dbMissing, dbError, readJson } from '../_lib/tipsdb.js';
import { getSessionUser } from '../_lib/auth.js';

const ID_RE = /^[A-Za-z0-9._-]{1,80}$/;

function cleanList(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = {};
  const out = [];
  for (const v of raw) {
    if (typeof v !== 'string') continue;
    const s = v.trim();
    if (!ID_RE.test(s) || seen[s]) continue;
    seen[s] = 1;
    out.push(s);
    if (out.length >= 300) break;
  }
  return out;
}

function parseStored(raw) {
  try {
    const o = JSON.parse(raw || '{}');
    return { med: cleanList(o && o.med), care: cleanList(o && o.care) };
  } catch (e) {
    return { med: [], care: [] };
  }
}

export function onRequestOptions() {
  return preflight();
}

export async function onRequestGet(context) {
  const db = context.env && context.env.DB;
  if (!db) return dbMissing();
  try {
    await ensureSchema(db);
    const user = await getSessionUser(context.request, context.env, db);
    if (!user) {
      return json({ ok: false, error: 'unauthorized', message: '로그인이 필요해요.' }, 401);
    }
    const row = await db
      .prepare('SELECT data_json, updated_at FROM user_favorites WHERE user_id = ? LIMIT 1')
      .bind(user.id)
      .first();
    return json({
      ok: true,
      mode: 'd1',
      favorites: row ? parseStored(row.data_json) : { med: [], care: [] },
      updated_at: (row && row.updated_at) || null
    });
  } catch (e) {
    return dbError(e);
  }
}

export async function onRequestPut(context) {
  const db = context.env && context.env.DB;
  if (!db) return dbMissing();

  const payload = await readJson(context.request);
  if (!payload) return json({ ok: false, error: 'bad_request', message: '요청을 읽지 못했어요.' }, 400);
  const src = payload.favorites && typeof payload.favorites === 'object' ? payload.favorites : payload;
  const favorites = { med: cleanList(src.med), care: cleanList(src.care) };

  try {
    await ensureSchema(db);
    const user = await getSessionUser(context.request, context.env, db);
    if (!user) {
      return json({ ok: false, error: 'unauthorized', message: '로그인이 필요해요.' }, 401);
    }
    const now = new Date().toISOString();
    await db
      .prepare(
        'INSERT INTO user_favorites (user_id, data_json, updated_at) VALUES (?, ?, ?) ' +
          'ON CONFLICT(user_id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at'
      )
      .bind(user.id, JSON.stringify(favorites), now)
      .run();
    return json({ ok: true, mode: 'd1', favorites, updated_at: now });
  } catch (e) {
    return dbError(e);
  }
}
