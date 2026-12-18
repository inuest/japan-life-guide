/*
 * PATCH (또는 POST) /api/auth/nickname — 내 닉네임 정하기 · 바꾸기 { nickname }
 *
 * - 로그인 세션(HttpOnly nm_session) 필수 → 없으면 401
 * - 닉네임 2~12자(앞뒤 공백 제거, 줄바꿈/빈 값 차단)
 * - 대소문자 구분 없이 다른 사람과 겹치면 409 "이미 사용 중인 닉네임이에요."
 * - 한 번 정한 뒤에는 30일에 한 번만 바꿀 수 있어요 (429)
 * - 바꾸면 내가 쓴 꿀팁·답글·세제 후기의 작성자 이름도 함께 새 닉네임으로 맞춰요
 */
import {
  ensureSchema,
  json,
  preflight,
  dbMissing,
  dbError,
  clean,
  readJson,
  loginRequired
} from '../../_lib/tipsdb.js';
import { getSessionUser, nextNicknameChangeAt, NICKNAME_COOLDOWN_MS } from '../../_lib/auth.js';

const MIN_LEN = 2;
const MAX_LEN = 12;

function jstDateLabel(iso) {
  const t = Date.parse(iso || '');
  if (isNaN(t)) return '';
  const d = new Date(t + 9 * 60 * 60 * 1000);
  return (
    d.getUTCFullYear() +
    '.' +
    String(d.getUTCMonth() + 1).padStart(2, '0') +
    '.' +
    String(d.getUTCDate()).padStart(2, '0')
  );
}

export function onRequestOptions() {
  return preflight();
}

async function handle(context) {
  const env = context.env || {};
  const db = env.DB;
  if (!db) return dbMissing();

  try {
    await ensureSchema(db);
    const user = await getSessionUser(context.request, env, db);
    if (!user) return loginRequired();

    const payload = await readJson(context.request);
    if (!payload || typeof payload.nickname !== 'string') {
      return json({ ok: false, error: 'nickname_required', message: '닉네임을 2~12자로 적어주세요.' }, 400);
    }
    const raw = payload.nickname;
    if (/[\r\n]/.test(raw)) {
      return json({ ok: false, error: 'bad_nickname', message: '닉네임은 한 줄로 2~12자로 적어주세요.' }, 400);
    }
    const nickname = clean(raw.replace(/[\t]/g, ' '), 64).replace(/\s+/g, ' ').trim();
    const len = Array.from(nickname).length;
    if (len < MIN_LEN || len > MAX_LEN) {
      return json({ ok: false, error: 'bad_nickname', message: '닉네임은 2~12자로 적어주세요.' }, 400);
    }

    /* 한 번 정한 닉네임은 30일(한 달)에 한 번만 바꿀 수 있어요 */
    if (user.nickname_set && user.nickname_changed_at) {
      const nextIso = nextNicknameChangeAt(user.nickname_changed_at);
      const changedMs = Date.parse(user.nickname_changed_at);
      const unlockMs = !isNaN(changedMs) ? changedMs + NICKNAME_COOLDOWN_MS : 0;
      if (nextIso && Date.now() < unlockMs) {
        return json(
          {
            ok: false,
            error: 'nickname_locked',
            next_nickname_change_at: nextIso,
            message:
              '닉네임은 한 달(30일)에 한 번만 바꿀 수 있어요. ' + jstDateLabel(nextIso) + '부터 변경 가능해요.'
          },
          429
        );
      }
    }

    /* 대소문자 구분 없이, 나를 뺀 다른 사람 닉네임과 겹치면 안 돼요 */
    const taken = await db
      .prepare('SELECT id FROM users WHERE LOWER(nickname) = LOWER(?) AND id != ? LIMIT 1')
      .bind(nickname, user.id)
      .first();
    if (taken) {
      return json({ ok: false, error: 'nickname_taken', message: '이미 사용 중인 닉네임이에요.' }, 409);
    }

    const now = new Date().toISOString();
    try {
      await db.batch([
        db
          .prepare('UPDATE users SET nickname = ?, nickname_set = 1, nickname_changed_at = ? WHERE id = ?')
          .bind(nickname, now, user.id),
        db.prepare('UPDATE tips SET author = ? WHERE user_id = ?').bind(nickname, user.id),
        db.prepare('UPDATE tip_replies SET author = ? WHERE user_id = ?').bind(nickname, user.id),
        db.prepare('UPDATE product_reviews SET author = ? WHERE user_id = ?').bind(nickname, user.id)
      ]);
    } catch (e) {
      if (/UNIQUE/i.test(String((e && e.message) || e))) {
        return json({ ok: false, error: 'nickname_taken', message: '이미 사용 중인 닉네임이에요.' }, 409);
      }
      return dbError(e);
    }

    return json({
      ok: true,
      user: {
        id: user.id,
        provider: user.provider,
        nickname,
        nickname_set: true,
        nickname_changed_at: now,
        next_nickname_change_at: nextNicknameChangeAt(now)
      }
    });
  } catch (e) {
    return dbError(e);
  }
}

export async function onRequestPatch(context) {
  return handle(context);
}

export async function onRequestPost(context) {
  return handle(context);
}
