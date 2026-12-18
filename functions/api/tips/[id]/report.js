/*
 * POST /api/tips/:id/report — 꿀팁 신고 접수
 *   body: { reason, detail?, token?, website? }
 *
 * - 로그인하지 않아도 신고할 수 있어요(브라우저 익명 토큰으로 중복을 막아요).
 * - 로그인한 사람은 계정 id로 중복을 막아요. 같은 글이 24시간 안에 다시 신고되면 409.
 * - 신고 사유(reason)는 아래 REPORT_REASONS 중 하나여야 하고, '기타'는 자세한 이유를 적어야 해요.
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
  readToken,
  honeypotHit,
  ipHash,
  checkRate,
  logEvent,
  tooFast,
  spamRejected
} from '../../../_lib/tipsdb.js';
import { getSessionUser } from '../../../_lib/auth.js';

/* 화면의 라디오 버튼과 같은 목록 */
export const REPORT_REASONS = ['abuse', 'spam', 'false', 'privacy', 'other'];

export function onRequestOptions() {
  return preflight();
}

export async function onRequestPost(context) {
  const db = context.env && context.env.DB;
  if (!db) return dbMissing();

  const tipId = clean(context.params && context.params.id, 80);
  if (!tipId) return json({ ok: false, error: 'bad_tip_id', message: '글을 찾지 못했어요.' }, 400);

  try {
    await ensureSchema(db);
    const user = await getSessionUser(context.request, context.env, db);

    const payload = await readJson(context.request);
    if (!payload) return json({ ok: false, error: 'bad_request', message: '요청을 읽지 못했어요.' }, 400);
    if (honeypotHit(payload)) return spamRejected();

    const tip = await db.prepare('SELECT id FROM tips WHERE id = ? LIMIT 1').bind(tipId).first();
    if (!tip) return json({ ok: false, error: 'tip_not_found', message: '이미 지워졌어요.' }, 404);

    const reason = clean(payload.reason, 20);
    if (REPORT_REASONS.indexOf(reason) < 0) {
      return json({ ok: false, error: 'reason_required', message: '신고하는 이유를 골라주세요.' }, 400);
    }
    const detail = clean(payload.detail, 300);
    if (reason === 'other' && !detail) {
      return json({ ok: false, error: 'detail_required', message: '어떤 점이 문제인지 적어주세요.' }, 400);
    }

    const token = readToken(context.request, payload);
    const hash = await ipHash(context.request);

    /* 같은 사람이 같은 글을 또 신고하면 한 번만 접수해요 */
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    let dup = null;
    if (user && user.id) {
      dup = await db
        .prepare('SELECT id FROM tip_reports WHERE tip_id = ? AND reporter_user_id = ? AND created_at > ? LIMIT 1')
        .bind(tipId, user.id, since)
        .first();
    } else if (token) {
      dup = await db
        .prepare('SELECT id FROM tip_reports WHERE tip_id = ? AND reporter_token = ? AND created_at > ? LIMIT 1')
        .bind(tipId, token, since)
        .first();
    }
    if (dup) {
      return json({ ok: false, error: 'duplicate_report', message: '이미 신고한 글이에요. 확인 후 조치할게요.' }, 409);
    }

    const rate = await checkRate(db, hash, { action: 'report', ...LIMITS.report });
    if (!rate.ok) return tooFast(rate.retryAfter);

    const id = newId('rp');
    await db
      .prepare(
        'INSERT INTO tip_reports (id, tip_id, reason, detail, reporter_user_id, reporter_token, ip_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .bind(id, tipId, reason, detail, user ? user.id : null, token || null, hash, new Date().toISOString())
      .run();

    await logEvent(db, hash, 'report');

    return json({ ok: true, report: { id: id, tip_id: tipId, reason: reason } }, 201);
  } catch (e) {
    return dbError(e);
  }
}
