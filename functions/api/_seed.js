/*
 * 임시: 검증 중에 D1을 정리하고 예시 글을 채워 넣는 엔드포인트.
 * 확인이 끝나면 이 파일은 지웁니다.
 */
import { ensureSchema, json, preflight, dbMissing, dbError, readJson, clean } from '../_lib/tipsdb.js';

const KEY = 'nm-seed-8c41b7e2d95f';

export function onRequestOptions() {
  return preflight();
}

/* 검증용 테스트 글 지우기: { ids: [...] } */
export async function onRequestDelete(context) {
  const db = context.env && context.env.DB;
  if (!db) return dbMissing();
  if ((context.request.headers.get('x-seed-key') || '') !== KEY) {
    return json({ ok: false, error: 'forbidden' }, 403);
  }
  try {
    await ensureSchema(db);
    const payload = (await readJson(context.request)) || {};
    const ids = Array.isArray(payload.ids) ? payload.ids.map((v) => clean(v, 80)).filter(Boolean) : [];
    const replyIds = Array.isArray(payload.reply_ids) ? payload.reply_ids.map((v) => clean(v, 80)).filter(Boolean) : [];
    let deleted = 0;
    for (const rid of replyIds) {
      await db.prepare('DELETE FROM tip_replies WHERE id = ?').bind(rid).run();
    }
    for (const id of ids) {
      await db.prepare('DELETE FROM tip_replies WHERE tip_id = ?').bind(id).run();
      const res = await db.prepare('DELETE FROM tips WHERE id = ?').bind(id).run();
      if (res && res.meta && res.meta.changes) deleted++;
    }
    const count = await db.prepare('SELECT COUNT(*) AS n FROM tips').first();
    return json({ ok: true, deleted, total: (count && count.n) || 0 });
  } catch (e) {
    return dbError(e);
  }
}
