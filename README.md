# 니혼메이트 (NihonMate)

한국인이 일본에 처음 왔을 때 필요한 약·생활 정보를 한곳에 모은 사이트입니다.

- 웹사이트: https://nihonmate.pages.dev/
- 미러: https://inuest.github.io/japan-life-guide/

## 꿀팁 공유 API (Cloudflare Pages Functions + D1)

`functions/api/` 아래의 함수가 Cloudflare Pages에서 돌아갑니다. `_routes.json`이 `/api/*`만 함수로 보내서 나머지 파일은 그대로 정적 배포됩니다.

| 경로 | 하는 일 |
|---|---|
| `GET /api/tips` | 공유 꿀팁 목록 (글마다 `replies` 배열 포함, 최신 글이 먼저) |
| `POST /api/tips` | 새 글 — `{ title, body, author?, cat?, tag?, token?, website? }` (**로그인 필요** — 없으면 `401 login_required`) |
| `POST /api/tips/:id/replies` | 답글 — `{ body, author?, token?, website? }` (**로그인 필요** — 없으면 `401 login_required`) |
| `DELETE /api/tips/:id` | 내가 쓴 글 지우기 (답글도 함께) — `x-author-token` 헤더 |
| `DELETE /api/tips/:id/replies/:replyId` | 내가 쓴 답글 지우기 — `x-author-token` 헤더 |
| `POST /api/tips/:id/like` | 도움돼요 — `{ delta: 1 \| -1 }` |
| `POST /api/tips/:id/report` | 꿀팁 신고 — `{ reason, detail?, token?, website? }` (`reason`: `abuse\|spam\|false\|privacy\|other`, 로그인 없이도 가능, 같은 사람이 같은 글을 24시간 안에 또 신고하면 `409 duplicate_report`) |
| `GET /api/reviews?product=wash.attack-zero` | 세제·약 하나의 후기 목록 (최신순, `mode: "d1"`). `product` 없으면 전체(D1 `product_reviews`) |
| `POST /api/reviews` | 새 후기 — `{ product, body, author?, tags?, token?, website? }` (**로그인 필요** — 없으면 `401 login_required`). 약 후기는 `product: "med.<약 id>"` |
| `PATCH /api/reviews/:id` · `DELETE /api/reviews/:id` | 내가 쓴 후기 고치기/지우기 — 서버 세션·`x-author-token` 대조 |
| `GET /api/questions` | 질문하기(Q&A) 목록. 비공개 답변은 질문 작성자·답변 작성자에게만 본문이 보이고, 아니면 `body: ""`, `hidden: true` |
| `POST /api/questions` | 새 질문 — `{ title, body, cat?, token?, website? }` (**로그인+닉네임 필요**) |
| `PATCH /api/questions/:id` · `DELETE /api/questions/:id` | 내 질문 수정/삭제 (답변도 함께 삭제) |
| `POST /api/questions/:id/answers` | 답변 — `{ body, private?: true\|false, token?, website? }` (**로그인+닉네임 필요**) |
| `PATCH /api/questions/:id/answers/:answerId` | 답변 수정(답변 작성자) · 공개↔비공개 전환(답변 작성자 또는 질문 작성자) — `{ body?, private? }` |
| `DELETE /api/questions/:id/answers/:answerId` | 내가 쓴 답변 삭제 |
| `GET /api/auth/me` | 로그인한 사용자(`{ id, provider, nickname }` 또는 `null`)와 사용 가능한 로그인 수단(`providers.google/kakao`) |
| `GET /api/auth/google` | 구글 OAuth 로그인 시작 (state 쿠키 저장 후 Google로 리다이렉트) |
| `GET /api/auth/google/callback` | 구글 콜백 — 토큰 교환 → `users` upsert → 30일 세션 + `nm_session` 쿠키 → `/?auth=1` (화면이 마이를 열고 주소를 `/`로 정리) |
| `GET /api/auth/kakao` | 카카오 OAuth 로그인 시작 (state 쿠키 저장 후 Kakao로 리다이렉트) |
| `GET /api/auth/kakao/callback` | 카카오 콜백 — 토큰 교환 → `users` upsert → 30일 세션 + `nm_session` 쿠키 → `/?auth=1` |
| `POST /api/auth/logout` | 로그인 세션 삭제 + `nm_session` 쿠키 만료 |
| `GET /api/favorites` | 로그인한 사용자의 찜 목록(약·세제) 조회 (없으면 401) |
| `PUT /api/favorites` | 찜 목록 저장 — `{ med: [...], care: [...] }` (없으면 401) |

- 표(`tips`, `tip_replies`, `tip_reports`, `questions`, `question_answers`, `product_reviews`, `post_events`, `users`, `sessions`, `user_favorites`)는 첫 요청 때 `functions/_lib/tipsdb.js`가 자동으로 만듭니다. 따로 SQL을 돌릴 필요가 없습니다. `author_token`·`user_id` 칸은 이미 있는 표에도 `PRAGMA table_info` 확인 후 `ALTER TABLE`로 안전하게 더합니다.
- Pages 프로젝트에 D1 데이터베이스를 **`DB`** 라는 이름으로 바인딩해야 합니다. 바인딩이 없으면 `GET /api/tips`가 `503 {"ok":false,"error":"db_not_bound"}`를 돌려주고, 화면은 자동으로 이 기기 저장(localStorage)으로 넘어갑니다.
- 글·답글 본문은 저장할 때 그대로 두고 화면에서만 `esc()`로 이스케이프합니다. 길이 제한은 글 제목 80자·내용 2000자, 답글 1000자, 닉네임 24자입니다.
- `author_token`은 응답에 절대 넣지 않습니다. 대신 요청에 `x-author-token`이 있으면 각 글·답글에 `mine: true/false`만 붙여 줍니다.

### 구글·카카오 간편 로그인

- Cloudflare Pages 프로젝트의 **환경변수**에 아래 네 개를 넣으면 바로 동작합니다(없어도 화면은 에러 없이 "아직 로그인 키 설정 중이에요" 안내만 보여요).
  - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` — 승인된 리디렉션 URI: `https://nihonmate.pages.dev/api/auth/google/callback`
  - `KAKAO_CLIENT_ID`, `KAKAO_CLIENT_SECRET` — Redirect URI: `https://nihonmate.pages.dev/api/auth/kakao/callback`
- 로그인에 성공하면 `users`에 회원을 만들고 `sessions`에 30일 세션을 저장한 뒤 `HttpOnly; Secure; SameSite=Lax; Path=/`인 `nm_session` 쿠키를 줍니다. OAuth `state`는 `nm_oauth_state` 쿠키(`Path=/api/auth`, 10분)에 저장해 callback에서 대조합니다.
- 로그인한 사람이 쓴 글·답글·후기는 `user_id`가 함께 저장되어, 다른 기기에서 로그인해도 `mine: true`로 보이고 지울 수 있습니다(기존 `x-author-token` 방식과 함께 동작).
- 찜 목록(약·세제)은 로그인하면 `user_favorites`와 병합 동기화됩니다. 읽기·도움돼요는 로그인 없이 가능하고, **꿀팁 글·답글·세제 후기 쓰기**는 로그인해야 합니다(세션 없으면 `401 {"ok":false,"error":"login_required","message":"로그인해야 작성할 수 있어요."}`). 비로그인 화면은 입력 폼 대신 "로그인 후 글을 쓸 수 있어요" 안내 카드와 Google/카카오 로그인 버튼을 보여줍니다.
- 피클 미니앱 화면은 외부 OAuth 리다이렉트가 안 되므로 마이 탭과 글쓰기 자리에 공개 웹(`https://nihonmate.pages.dev`)에서 로그인하라는 안내만 보여줍니다.

### 로그인 없는 삭제

브라우저마다 `localStorage`의 `nihonmate.authorToken.v1`에 무작위 토큰을 만들고, 글을 쓸 때 `author_token`으로 저장합니다. 그 토큰이 같은 요청만 지울 수 있어서(403 otherwise) 닉네임을 알아도 남의 글은 지울 수 없습니다. 화면에는 내가 쓴 글·답글에만 `삭제`가 보이고, `confirm()` 창이 없는 미니앱에서도 되도록 **두 번 누르면 지워지는** 방식입니다.

### 스팸 방지

- `post_events` 표에 IP(SHA-256 해시)와 시각을 남기고 확인합니다: 글 10분에 5개·연속 10초 쉼, 답글 10분에 15개·연속 5초 쉼. 넘으면 `429`와 함께 `retry_after`·한국어 `message`.
- 같은 제목+내용(글) / 같은 내용(같은 글의 답글)이 5분 안에 또 오면 `409 duplicate`.
- 화면에 보이지 않는 허니팟 칸(`website`)이 채워져 오면 `400 spam`.
- 링크(`http(s)://`, `www.`)가 3개 이상이면 `400 too_many_links`.

### 세제·제품 사용 후기 (`/api/reviews`)

- 제품 키는 세제 구별표의 `분류 key.제품 id`(예: `wash.attack-zero`, `clean.daiso-pipe`)입니다. 표 `product_reviews`는 `id, product, tags(JSON 배열), body, author, author_token, created_at` 칸을 씁니다.
- 태그는 화면 칩과 같은 세제 5개(`세정력 좋음`, `냄새 잡힘`, `순해요`, `가성비`, `재구매`)와 약 5개(`효과 좋음`, `졸림 있음`, `속 편함`, `쓴맛/냄새`, `재구매`) 중 제품 키에 맞는 것만 최대 4개 저장합니다(`med.`로 시작하면 약 후기). 본문 200자·닉네임 24자(비우면 `익명`).
- 스팸 방지는 꿀팁과 같습니다: `post_events`에 `action='review'`로 IP 해시 기록(10분에 10개·연속 5초 쉼), 같은 제품의 같은 내용·태그가 5분 안에 또 오면 `409 duplicate`, 허니팟 `website`, 링크 3개 이상 `400 too_many_links`, 모든 응답에 `Cache-Control: no-store`.
- 삭제는 `x-author-token` 헤더(또는 본문 `token`)가 저장된 `author_token`과 같을 때만 됩니다. 응답에는 각 후기의 `mine: true/false`만 붙고 토큰은 나가지 않습니다.
- 화면은 서버에 닿지 않으면 이 기기에만 저장된 후기(`care.review.v1.<제품키>.<id>`)와 마지막으로 받은 목록 캐시를 보여줍니다.

### 미니앱(피클) 쪽

피클 미니앱 페이지는 바깥 네트워크를 못 쓰기 때문에 `work/miniapp/app.py`(원본 `tmp/miniapp_app.py`)가 `/api/tips`·`/api/reviews`·`/api/questions`·신고 계열을 이 사이트로 그대로 넘겨 줍니다. 그래서 미니앱에서 쓴 글·답글도 D1에 저장되어 사이트 방문자 모두에게 보입니다. 미니앱 목록은 마지막으로 받은 것을 `localStorage`(`nihonmate.tipsCache.v1`)에 캐시해 두고, 백엔드가 응답하지 않을 때(컴퓨터가 잠들었을 때) 그 목록을 보여 줍니다.
