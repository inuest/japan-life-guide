/*
 * DELETE /api/reviews/:id — 내가 쓴 세제·제품 후기 지우기
 * 브라우저마다 만든 익명 토큰(authorToken)이 후기를 쓸 때 저장된 토큰과 같아야 지울 수 있어요.
 */
import {
  ensureSchema,
  json,
  preflight,
  dbMissing,
  dbError,
  clean,
  readJson,
  readToken
} from '../../_lib/tipsdb.js';
import { getSessionUser } from '../../_lib/auth.js';

export function onRequestOptions() {
  return preflight();
}

export async function onRequestDelete(context) {
  const db = context.env && context.env.DB;
  if (!db) return dbMissing();

  const reviewId = clean(context.params && context.params.id, 80);
  if (!reviewId) return json({ ok: false, error: 'bad_review_id', message: '후기를 찾지 못했어요.' }, 400);

  const payload = await readJson(context.request);
  const token = readToken(context.request, payload);

  try {
    await ensureSchema(db);
    const user = await getSessionUser(context.request, context.env, db);

    const row = await db.prepare('SELECT id, author_token, user_id FROM product_reviews WHERE id = ?').bind(reviewId).first();
    if (!row) return json({ ok: false, error: 'review_not_found', message: '이미 지워졌어요.' }, 404);
    const tokenOk = !!(token && row.author_token && row.author_token === token);
    const userOk = !!(user && row.user_id && row.user_id === user.id);
    if (!tokenOk && !userOk) {
      return json({ ok: false, error: 'forbidden', message: '내가 쓴 후기만 지울 수 있어요.' }, 403);
    }

    await db.prepare('DELETE FROM product_reviews WHERE id = ?').bind(reviewId).run();

    return json({ ok: true, deleted: reviewId });
  } catch (e) {
    return dbError(e);
  }
}
