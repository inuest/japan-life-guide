# 니혼메이트 (NihonMate)

한국인이 일본에 처음 왔을 때 필요한 약·생활 정보를 한곳에 모은 사이트입니다.

- 웹사이트: https://nihonmate.pages.dev/
- 미러: https://inuest.github.io/japan-life-guide/

## 꿀팁 공유 API (Cloudflare Pages Functions + D1)

`functions/api/` 아래의 함수가 Cloudflare Pages에서 돌아갑니다. `_routes.json`이 `/api/*`만 함수로 보내서 나머지 파일은 그대로 정적 배포됩니다.

| 경로 | 하는 일 |
|---|---|
| `GET /api/tips` | 공유 꿀팁 목록 (글마다 `replies` 배열 포함, 최신 글이 먼저) |
| `POST /api/tips` | 새 글 — `{ title, body, author?, cat?, tag? }` |
| `POST /api/tips/:id/replies` | 답글 — `{ body, author? }` |
| `POST /api/tips/:id/like` | 도움돼요 — `{ delta: 1 \| -1 }` |

- 표(`tips`, `tip_replies`)는 첫 요청 때 `functions/_lib/tipsdb.js`가 자동으로 만듭니다. 따로 SQL을 돌릴 필요가 없습니다.
- Pages 프로젝트에 D1 데이터베이스를 **`DB`** 라는 이름으로 바인딩해야 합니다. 바인딩이 없으면 `GET /api/tips`가 `503 {"ok":false,"error":"db_not_bound"}`를 돌려주고, 화면은 자동으로 이 기기 저장(localStorage)으로 넘어갑니다.
- 글·답글 본문은 저장할 때 그대로 두고 화면에서만 `esc()`로 이스케이프합니다. 길이 제한은 글 제목 80자·내용 2000자, 답글 1000자, 닉네임 24자입니다.
