/*
 * 임시 일회성 마이그레이션 — 수현님이 손글씨 메모로 요청한 꿀팁 3건을 고쳐요.
 * 확인 후 바로 삭제하는 파일이에요. (POST + confirm 값 필요)
 */
import { ensureSchema, json, preflight, dbError } from '../_lib/tipsdb.js';

const CONFIRM = 'nm-migrate-20261219';

const T1 = 'tmxsshs5v8c622a3bdec3'; /* 비리얼·인스타 (익명) */
const T2 = 'tmxssgl0z84de4b7a60f4'; /* 집 역 근처 (하루) */
const T3 = 'tmxssgvg1a9e86b9978de'; /* 유초은행 → 미쓰비시UFJ (누군가) */

export function onRequestOptions() {
  return preflight();
}

export async function onRequestPost(context) {
  const db = context.env && context.env.DB;
  if (!db) return json({ ok: false, error: 'db_not_bound' }, 503);
  try {
    const body = await context.request.json().catch(() => ({}));
    if (!body || body.confirm !== CONFIRM) return json({ ok: false, error: 'forbidden' }, 403);

    await ensureSchema(db);

    await db
      .prepare('UPDATE tips SET title = ?, body = ? WHERE id = ?')
      .bind(
        '일본 대학생활에는 비리얼과 인스타 필수...',
        '일본 대학생활 할 때 특히 여자분들 비리얼이랑 인스타는 필수로 가지고 있어야 편해요. 미리 깔아두고 오시길...',
        T1
      )
      .run();

    await db
      .prepare('UPDATE tips SET body = ? WHERE id = ?')
      .bind(
        '직접 일본에서 살아보니 역이랑 집이 가까워야지 편하긴 하더라고요. 근데 단점은 지상철인 경우에는 시끄러워요. 집 고를 때 잘 보고 선택하세요.',
        T2
      )
      .run();

    const row3 = await db.prepare('SELECT body FROM tips WHERE id = ?').bind(T3).first();
    if (row3) {
      const old = String(row3.body || '');
      const add = '역시 저는 데빗카드가 편하더라고요...';
      const newBody = old.indexOf(add) >= 0 ? old : old + '\n' + add;
      await db
        .prepare('UPDATE tips SET title = ?, body = ? WHERE id = ?')
        .bind('일본살이 6개월 지나면 미쓰비시 UFJ 계좌 만드세요!', newBody, T3)
        .run();
    }

    const rows = await db
      .prepare('SELECT id, title, body, author FROM tips WHERE id IN (?, ?, ?)')
      .bind(T1, T2, T3)
      .all();
    return json({ ok: true, rows: (rows && rows.results) || [] });
  } catch (e) {
    return dbError(e);
  }
}
