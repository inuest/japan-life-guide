/*
 * PATCH  /api/reviews/:id — 내가 쓴 세제·제품 후기 고치기 (태그·본문)
 * DELETE /api/reviews/:id — 내가 쓴 세제·제품 후기 지우기
 *
 * 서버 세션(HttpOnly nm_session)과 글 주인을 서버에서 대조해요.
 * 로그인 없으면 401, 남의 후기면 403.
 */
import {
  ensureSchema,
  json,
  preflight,
  dbMissing,
  dbError,
  clean,
  readJson,
  readToken,
  loginRequired,
  forbidden,
  ownsRow,
  honeypotHit,
  linkCount,
  spamRejected,
  tooManyLinks,
  PRODUCT_TAGS,
  parseProductTags,
  tagsForProduct
} from '../../_lib/tipsdb.js';
import { getSessionUser } from '../../_lib/auth.js';

export function onRequestOptions() {
  return preflight();
}

export async function onRequestPatch(context) {
  const db = context.env && context.env.DB;
  if (!db) return dbMissing();

  const reviewId = clean(context.params && context.params.id, 80);
  if (!reviewId) return json({ ok: false, error: 'bad_review_id', message: '후기를 찾지 못했어요.' }, 400);

  try {
    await ensureSchema(db);
    const user = await getSessionUser(context.request, context.env, db);
    if (!user) return loginRequired();

    const payload = await readJson(context.request);
    if (!payload) return json({ ok: false, error: 'bad_request', message: '요청을 읽지 못했어요.' }, 400);
    if (honeypotHit(payload)) return spamRejected();

    const row = await db
      .prepare(
        'SELECT id, product, tags, body, author, author_token, user_id, created_at FROM product_reviews WHERE id = ?'
      )
      .bind(reviewId)
      .first();
    if (!row) return json({ ok: false, error: 'review_not_found', message: '이미 지워졌어요.' }, 404);

    const token = readToken(context.request, null);
    if (!ownsRow(row, user, token)) return forbidden('내가 쓴 후기만 수정할 수 있어요.');

    const allowedTags = tagsForProduct(row.product);
    const body = payload.body === undefined ? String(row.body || '') : clean(payload.body, 200);
    let tags;
    if (Array.isArray(payload.tags)) {
      tags = [];
      for (const t of payload.tags) {
        const c = clean(t, 20);
        if (allowedTags.indexOf(c) >= 0 && tags.indexOf(c) < 0) tags.push(c);
        if (tags.length >= 4) break;
      }
    } else {
      tags = parseProductTags(row.tags, allowedTags);
    }

    if (!body && !tags.length) {
      return json({ ok: false, error: 'body_required', message: '후기 내용이나 태그를 하나 남겨주세요.' }, 400);
    }
    if (linkCount(body) > 2) return tooManyLinks();

    const tagsKey = JSON.stringify(tags);
    const upd = row.user_id
      ? await db
          .prepare('UPDATE product_reviews SET tags = ?, body = ? WHERE id = ? AND user_id = ?')
          .bind(tagsKey, body, reviewId, user.id)
          .run()
      : await db
          .prepare(
            'UPDATE product_reviews SET tags = ?, body = ? WHERE id = ? AND user_id IS NULL AND author_token = ?'
          )
          .bind(tagsKey, body, reviewId, token)
          .run();
    if (upd && upd.meta && typeof upd.meta.changes === 'number' && upd.meta.changes === 0) {
      return forbidden('내가 쓴 후기만 수정할 수 있어요.');
    }

    return json(
      {
        ok: true,
        review: {
          id: reviewId,
          product: row.product,
          tags,
          body,
          author: row.author || '익명',
          created_at: row.created_at
        }
      },
      200,
      { 'cache-control': 'no-store' }
    );
  } catch (e) {
    return dbError(e);
  }
}

export async function onRequestDelete(context) {
  const db = context.env && context.env.DB;
  if (!db) return dbMissing();

  const reviewId = clean(context.params && context.params.id, 80);
  if (!reviewId) return json({ ok: false, error: 'bad_review_id', message: '후기를 찾지 못했어요.' }, 400);

  const payload = await readJson(context.request);
  const token = readToken(context.request, null);

  try {
    await ensureSchema(db);
    const user = await getSessionUser(context.request, context.env, db);
    if (!user) return loginRequired();

    const row = await db
      .prepare('SELECT id, author_token, user_id FROM product_reviews WHERE id = ?')
      .bind(reviewId)
      .first();
    if (!row) return json({ ok: false, error: 'review_not_found', message: '이미 지워졌어요.' }, 404);
    if (!ownsRow(row, user, token)) return forbidden('내가 쓴 후기만 지울 수 있어요.');

    await db.prepare('DELETE FROM product_reviews WHERE id = ?').bind(reviewId).run();

    return json({ ok: true, deleted: reviewId });
  } catch (e) {
    return dbError(e);
  }
}
