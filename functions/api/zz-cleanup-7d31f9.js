/*
 * 임시 정리용 (검증 후 이 파일은 삭제합니다)
 * POST /api/zz-cleanup-7d31f9  header: x-nm-key, body: { ids: [...] }
 */
import { json, preflight } from '../_lib/tipsdb.js';

const KEY = 'nm-9f4c1b7a2e6d0583';

export function onRequestOptions() {
  return preflight();
}

export async function onRequestPost(context) {
  const db = context.env && context.env.DB;
  if (!db) return json({ ok: false, error: 'db_not_bound' }, 503);
  const key = context.request.headers.get('x-nm-key');
  if (key !== KEY) return json({ ok: false, error: 'forbidden' }, 403);

  let body = null;
  try {
    body = await context.request.json();
  } catch (e) {
    body = null;
  }
  const ids = (body && Array.isArray(body.ids) ? body.ids : []).filter((x) => typeof x === 'string').slice(0, 50);
  if (!ids.length) return json({ ok: false, error: 'no_ids' }, 400);

  const out = { ok: true, tips: 0, replies: 0 };
  for (const id of ids) {
    const r = await db.prepare('DELETE FROM tip_replies WHERE tip_id = ? OR id = ?').bind(id, id).run();
    const t = await db.prepare('DELETE FROM tips WHERE id = ?').bind(id).run();
    out.replies += (r && r.meta && r.meta.changes) || 0;
    out.tips += (t && t.meta && t.meta.changes) || 0;
  }
  return json(out);
}
