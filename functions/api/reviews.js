/*
 * 세제·제품별 사용 후기 — Cloudflare Pages Functions + D1(DB).
 *
 * GET    /api/reviews?product=<세제key>.<제품id> — 그 제품의 후기 목록
 * POST   /api/reviews — 새 후기 남기기 { product, body, author?, tags?, token?, website? }
 *
 * 표(product_reviews)는 첫 요청 때 ensureSchema()가 CREATE TABLE IF NOT EXISTS로 자동으로 만듭니다.
 */
import {
  LIMITS,
  ensureSchema,
  json,
  preflight,
  dbMissing,
  dbError,
  clean,
  readJson,
  newId,
  loginRequired,
  readToken,
  honeypotHit,
  linkCount,
  ipHash,
  checkRate,
  logEvent,
  isDuplicateReview,
  tooFast,
  spamRejected,
  tooManyLinks
} from '../_lib/tipsdb.js';
import { getSessionUser } from '../_lib/auth.js';

/* 화면의 태그 칩과 같은 목록 — 여기 없는 태그는 저장하지 않아요 */
export const PRODUCT_TAGS = ['세정력 좋음', '냄새 잡힘', '순해요', '가성비', '재구매'];

/* 예: wash.attack-zero, clean.daiso-pipe */
const PRODUCT_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*\.[a-z0-9]+(?:-[a-z0-9]+)*$/;

function parseTags(raw) {
  try {
    const a = JSON.parse(raw || '[]');
    return Array.isArray(a)
      ? a.filter((t) => PRODUCT_TAGS.indexOf(t) >= 0).slice(0, 4)
      : [];
  } catch (e) {
    return [];
  }
}

export function onRequestOptions() {
  return preflight();
}

export async function onRequestGet(context) {
  const db = context.env && context.env.DB;
  if (!db) return dbMissing();

  const token = readToken(context.request, null);
  let product = '';
  try {
    product = new URL(context.request.url).searchParams.get('product') || '';
  } catch (e) {
    product = '';
  }
  product = clean(product, 60);
  if (product && !PRODUCT_RE.test(product)) {
    return json({ ok: false, error: 'bad_product', message: '제품을 찾지 못했어요.' }, 400);
  }

  try {
    await ensureSchema(db);
    const user = await getSessionUser(context.request, context.env, db);

    const rows = product
      ? await db
          .prepare(
            'SELECT id, product, tags, body, author, author_token, user_id, created_at FROM product_reviews WHERE product = ? ORDER BY created_at DESC, rowid DESC LIMIT 100'
          )
          .bind(product)
          .all()
      : await db
          .prepare(
            'SELECT id, product, tags, body, author, author_token, user_id, created_at FROM product_reviews ORDER BY created_at DESC, rowid DESC LIMIT 300'
          )
          .all();

    const reviews = ((rows && rows.results) || []).map((r) => ({
      id: r.id,
      product: r.product,
      tags: parseTags(r.tags),
      body: r.body,
      author: r.author,
      created_at: r.created_at,
      mine: !!(
        (token && r.author_token && r.author_token === token) ||
        (user && r.user_id && r.user_id === user.id)
      )
    }));

    return json({ ok: true, mode: 'd1', product: product || null, reviews });
  } catch (e) {
    return dbError(e);
  }
}

export async function onRequestPost(context) {
  const db = context.env && context.env.DB;
  if (!db) return dbMissing();

  try {
    await ensureSchema(db);
    const user = await getSessionUser(context.request, context.env, db);
    if (!user) return loginRequired();

    const payload = await readJson(context.request);
    if (!payload) return json({ ok: false, error: 'bad_request', message: '요청을 읽지 못했어요.' }, 400);
    if (honeypotHit(payload)) return spamRejected();

    const product = clean(payload.product, 60);
    if (!product || !PRODUCT_RE.test(product)) {
      return json({ ok: false, error: 'bad_product', message: '제품을 찾지 못했어요.' }, 400);
    }

    const body = clean(payload.body, 200);
    const author = clean(payload.author, 24) || clean(user.nickname, 24) || '익명';
    const rawTags = Array.isArray(payload.tags) ? payload.tags : [];
    const tags = [];
    for (const t of rawTags) {
      const c = clean(t, 20);
      if (PRODUCT_TAGS.indexOf(c) >= 0 && tags.indexOf(c) < 0) tags.push(c);
      if (tags.length >= 4) break;
    }
    const token = readToken(context.request, payload);

    if (!body && !tags.length) {
      return json({ ok: false, error: 'body_required', message: '후기 내용이나 태그를 하나 남겨주세요.' }, 400);
    }
    if (linkCount(body) > 2) return tooManyLinks();

    const tagsKey = JSON.stringify(tags);

    const hash = await ipHash(context.request);
    const rate = await checkRate(db, hash, { action: 'review', ...LIMITS.review });
    if (!rate.ok) return tooFast(rate.retryAfter);

    if (await isDuplicateReview(db, product, body, tagsKey, 5 * 60 * 1000)) {
      return json({ ok: false, error: 'duplicate', message: '방금 같은 후기를 남겼어요.' }, 409);
    }

    const review = {
      id: newId('r'),
      product,
      tags,
      body,
      author,
      created_at: new Date().toISOString(),
      mine: true
    };

    await db
      .prepare(
        'INSERT INTO product_reviews (id, product, tags, body, author, author_token, user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .bind(review.id, review.product, tagsKey, review.body, review.author, token || null, user.id, review.created_at)
      .run();

    await logEvent(db, hash, 'review');

    return json({ ok: true, mode: 'd1', review }, 201);
  } catch (e) {
    return dbError(e);
  }
}
