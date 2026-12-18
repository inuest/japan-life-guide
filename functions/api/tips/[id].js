/*
 * PATCH  /api/tips/:id — 내가 쓴 꿀팁 고치기 (제목·본문·분류·태그)
 * DELETE /api/tips/:id — 내가 쓴 꿀팁 지우기 (답글도 함께)
 *
 * 권한은 화면이 아니라 서버에서 판단해요.
 * - 로그인 세션(HttpOnly nm_session 쿠키)이 없으면 401
 * - 글 주인이 로그인한 계정과 다르면 403 (클라이언트가 보낸 user_id 등은 믿지 않음)
 * - 로그인 전 예전 글(user_id 없음)은 로그인한 사람의 브라우저 토큰이 같을 때만 허용
 */
import {
  CATS,
  TAGS,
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
  tooManyLinks
} from '../../_lib/tipsdb.js';
import { getSessionUser } from '../../_lib/auth.js';

export function onRequestOptions() {
  return preflight();
}

export async function onRequestPatch(context) {
  const db = context.env && context.env.DB;
  if (!db) return dbMissing();

  const tipId = clean(context.params && context.params.id, 80);
  if (!tipId) return json({ ok: false, error: 'bad_tip_id', message: '글을 찾지 못했어요.' }, 400);

  try {
    await ensureSchema(db);
    const user = await getSessionUser(context.request, context.env, db);
    if (!user) return loginRequired();

    const payload = await readJson(context.request);
    if (!payload) return json({ ok: false, error: 'bad_request', message: '요청을 읽지 못했어요.' }, 400);
    if (honeypotHit(payload)) return spamRejected();

    const row = await db
      .prepare('SELECT id, cat, tag, title, body, author, author_token, user_id FROM tips WHERE id = ?')
      .bind(tipId)
      .first();
    if (!row) return json({ ok: false, error: 'tip_not_found', message: '이미 지워졌어요.' }, 404);

    const token = readToken(context.request, null);
    if (!ownsRow(row, user, token)) return forbidden('내가 쓴 글만 수정할 수 있어요.');

    const title = clean(payload.title, 80);
    const body = clean(payload.body, 2000);
    if (!title) return json({ ok: false, error: 'title_required', message: '제목을 적어주세요.' }, 400);
    if (!body) return json({ ok: false, error: 'body_required', message: '내용을 적어주세요.' }, 400);

    let cat = row.cat;
    if (payload.cat !== undefined && payload.cat !== null) {
      if (CATS.indexOf(payload.cat) < 0) {
        return json({ ok: false, error: 'bad_cat', message: '분류를 다시 골라주세요.' }, 400);
      }
      cat = payload.cat;
    }
    let tag = row.tag;
    if (payload.tag !== undefined && payload.tag !== null) {
      if (TAGS.indexOf(payload.tag) < 0) {
        return json({ ok: false, error: 'bad_tag', message: '태그를 다시 골라주세요.' }, 400);
      }
      tag = payload.tag;
    }

    if (linkCount(title) + linkCount(body) > 2) return tooManyLinks();

    /* 주인 조건을 UPDATE에도 한 번 더 걸어 중간에 상태가 바뀌어도 남의 글은 바뀌지 않게 해요 */
    const upd = row.user_id
      ? await db
          .prepare('UPDATE tips SET cat = ?, tag = ?, title = ?, body = ? WHERE id = ? AND user_id = ?')
          .bind(cat, tag, title, body, tipId, user.id)
          .run()
      : await db
          .prepare(
            'UPDATE tips SET cat = ?, tag = ?, title = ?, body = ? WHERE id = ? AND user_id IS NULL AND author_token = ?'
          )
          .bind(cat, tag, title, body, tipId, token)
          .run();
    if (upd && upd.meta && typeof upd.meta.changes === 'number' && upd.meta.changes === 0) {
      return forbidden('내가 쓴 글만 수정할 수 있어요.');
    }

    return json(
      {
        ok: true,
        tip: { id: tipId, cat, tag, title, body, author: row.author || '' }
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

  const tipId = clean(context.params && context.params.id, 80);
  if (!tipId) return json({ ok: false, error: 'bad_tip_id', message: '글을 찾지 못했어요.' }, 400);

  const payload = await readJson(context.request);
  const token = readToken(context.request, null);

  try {
    await ensureSchema(db);
    const user = await getSessionUser(context.request, context.env, db);
    if (!user) return loginRequired();

    const row = await db
      .prepare('SELECT id, author_token, user_id FROM tips WHERE id = ?')
      .bind(tipId)
      .first();
    if (!row) return json({ ok: false, error: 'tip_not_found', message: '이미 지워졌어요.' }, 404);
    if (!ownsRow(row, user, token)) return forbidden('내가 쓴 글만 지울 수 있어요.');

    await db.batch([
      db.prepare('DELETE FROM tip_replies WHERE tip_id = ?').bind(tipId),
      db.prepare('DELETE FROM tips WHERE id = ?').bind(tipId)
    ]);

    return json({ ok: true, deleted: tipId });
  } catch (e) {
    return dbError(e);
  }
}
