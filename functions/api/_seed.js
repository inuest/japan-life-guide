/*
 * 임시: 예시 꿀팁 4장 + 미니앱에만 있던 수현님 글을 D1에 넣는 시드 엔드포인트.
 * 확인이 끝나면 이 파일은 지웁니다.
 */
import { ensureSchema, json, preflight, dbMissing, dbError } from '../_lib/tipsdb.js';

const KEY = 'nm-seed-8c41b7e2d95f';

const EXAMPLES = [
  {
    id: 'ex-airport',
    cat: 'airport',
    tag: 'good',
    title: '공항에서 資格外活動許可 같이 내면 알바 허가 끝!',
    body:
      '입국심사 때 여권에 신청서 끼워서 같이 내면 재류카드 뒷면에 바로 기재돼요. 나중에 출입국청 안 가도 됨. 신청서는 미리 출력해 가세요 — 공항에도 있지만 줄 서서 받으면 늦어요.',
    author: '공항에서 5분컷한 사람',
    likes: 12,
    created_at: '2026-12-01T03:00:00.000Z'
  },
  {
    id: 'ex-care',
    cat: 'care',
    tag: 'wish',
    title: '柔軟剤를 세제인 줄 알고 빨래했던 썰',
    body:
      '「洗濯用」은 세제, 「柔軟剤」는 마지막 헹굼에 넣는 섬유유연제예요. 병 색만 보고 샀다가 옷에서 거품이 안 빠져서 한참 헹궜어요… 한자 한 자만 확인하면 안 헷갈려요.',
    author: '익명 유학생',
    likes: 8,
    created_at: '2026-11-30T03:00:00.000Z'
  },
  {
    id: 'ex-med',
    cat: 'med',
    tag: 'good',
    title: '약국에서 이 한마디면 졸음약 피할 수 있어요',
    body:
      '「眠くなりにくいものは ありますか？」라고 하면 ロキソニンS나 アレグラFX처럼 졸음 성분 없는 걸로 골라주세요. 第1類는 카운터에서 설명 듣고 살 수 있어요. イブA錠은 진정 성분이 있어서 밤에 먹는 게 좋다고 하셨어요.',
    author: '약사한테 물어본 사람',
    likes: 15,
    created_at: '2026-11-28T03:00:00.000Z'
  },
  {
    id: 'ex-life',
    cat: 'life',
    tag: 'wish',
    title: '편의점 「温めますか？」에 굳지 않기',
    body:
      '도시락 살 때 「お弁当、温めますか？」라고 물어봐요. 따뜻하게 원하면 「お願いします」, 아니면 「大丈夫です」. 이거 모르고 그냥 서 있으면 줄이 밀려요 ㅋㅋ',
    author: '익명 유학생',
    likes: 6,
    created_at: '2026-11-25T03:00:00.000Z'
  }
];

/* 미니앱 저장값(post.v1.pmxdh1qdmfu9d)에만 있던 수현님 글 — 원문 그대로 */
const MIGRATED = {
  id: 't20261208tonghak',
  cat: 'life',
  tag: 'wish',
  title: '통학정기권 구입법',
  body:
    '저는 학생증에 통학인정서?도 같이 붙어있었어서 그거들고 통학할 역 (집앞역이나 학교앞역 상관없음) 역무원에게 어케하냐고 물어보거나 따로 정기권뽑아주는 장소가있어요 거기가서 하시면 됩니다 4월초는 많은사람이 정기권신청하러 오기때문에 한방에 아실수있다고 생각합니다',
  author: '도쿄 유학생',
  likes: 1,
  created_at: '2026-12-07T16:15:21.802Z'
};

export function onRequestOptions() {
  return preflight();
}

/* 진단할 때 만든 테스트 글 정리 */
export async function onRequestDelete(context) {
  const db = context.env && context.env.DB;
  if (!db) return dbMissing();
  if ((context.request.headers.get('x-seed-key') || '') !== KEY) {
    return json({ ok: false, error: 'forbidden' }, 403);
  }
  try {
    await ensureSchema(db);
    const res = await db.prepare("DELETE FROM tips WHERE title LIKE '진단용%' OR title = '..' OR body = '.....'").run();
    return json({ ok: true, deleted: (res && res.meta && res.meta.changes) || 0 });
  } catch (e) {
    return dbError(e);
  }
}

export async function onRequestPost(context) {
  const db = context.env && context.env.DB;
  if (!db) return dbMissing();
  if ((context.request.headers.get('x-seed-key') || '') !== KEY) {
    return json({ ok: false, error: 'forbidden' }, 403);
  }

  try {
    await ensureSchema(db);
    const added = [];
    for (const t of EXAMPLES.concat([MIGRATED])) {
      const res = await db
        .prepare(
          'INSERT OR IGNORE INTO tips (id, cat, tag, title, body, author, author_token, likes, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)'
        )
        .bind(t.id, t.cat, t.tag, t.title, t.body, t.author, t.likes, t.created_at)
        .run();
      if (res && res.meta && res.meta.changes) added.push(t.id);
    }
    const count = await db.prepare('SELECT COUNT(*) AS n FROM tips').first();
    return json({ ok: true, added, total: (count && count.n) || 0 });
  } catch (e) {
    return dbError(e);
  }
}
