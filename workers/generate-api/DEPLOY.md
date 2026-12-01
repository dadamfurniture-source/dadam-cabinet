# dadam-generate-api — 배포 가이드

## 자동 배포 (권장)

`main` 브랜치에 `workers/generate-api/**` 하위 파일 변경이 푸시되면 GitHub Actions 가 자동으로 `wrangler deploy` 실행.

### 1회 Secret 등록 (이미 등록됐으면 스킵)

GitHub repo → **Settings → Secrets and variables → Actions → New repository secret**

| Name | Value |
|---|---|
| `CLOUDFLARE_API_TOKEN` | Cloudflare 대시보드 → My Profile → API Tokens → Create Token → **"Edit Cloudflare Workers"** 템플릿 → Create → 생성된 토큰 복사 |
| `CLOUDFLARE_ACCOUNT_ID` | `8bd8e054dfc7bcdc577f9bb79edd3284` (wrangler.toml 에 박혀있음) |

등록 후 main 으로 푸시 → 자동 배포. 진행 상황은 GitHub → **Actions** 탭.

### 수동 트리거
GitHub → **Actions → Deploy Cloudflare Worker (generate-api) → Run workflow**.

## 수동 배포 (로컬 검증·긴급)

```powershell
cd C:\Users\hchan\dadam-cabinet\workers\generate-api
npx wrangler login       # 최초 1회만, 브라우저 인증
npx wrangler deploy
```

배포 성공 시 `https://dadam-generate-api.dadamfurniture.workers.dev/` 로 즉시 반영.

## 배포 확인

```powershell
curl https://dadam-generate-api.dadamfurniture.workers.dev/health
# → {"status":"ok","service":"dadam-generate-api","worker":true}
```

## 환경 변수 (Secret)

> 2026-10-19 삭제 — `FAL_KEY`·ControlNet 경로(`engine: 'controlnet'`, `src/controlnet.js`)와 실사화(`realize`)를 지웠다 (계획 `docs/01-plan/planner-render-realize.plan.md` §8·P6). 코드는 더 이상 `FAL_KEY` 를 읽지 않는다.

> 2026-10-18 추가 — `OPENAI_API_KEY`: 연출컷 기본안·추천안을 GPT(`gpt-image-2.5-sunburst`)로 그린다 (`src/openai.js`, `src/images.js`).
> https://platform.openai.com/api-keys 에서 발급, 조직 인증(Organization Verification)과 선불 크레딧이 필요할 수 있다 → `npx wrangler secret put OPENAI_API_KEY`.
> 키가 없으면 Gemini 로 그리고, GPT 가 실패한 칸은 Gemini 가 대신 그린다(칸에 `provider`·`fallback_reason`). 되돌리기는 `wrangler.toml` 의 `IMAGE_PROVIDER = "gemini"`.
>
> 2026-10-19 추가 — 플래너 모드(사진으로 만들기) 기본 공급자는 `PLANNER_IMAGE_PROVIDER = "openai"` (GPT). 요청에 `image_provider` 가 없을 때 쓰고,
> 결정된 값은 `options.image_provider` 에 늘 남는다. GPT 에는 번호 입면(`elevation_labeled`)을, Gemini(기본이든 대체든)에는 번호 없는 입면을 보낸다.
> 되돌리기는 `PLANNER_IMAGE_PROVIDER = "gemini"`. 지금 값은 `/health` 의 `planner_image_provider`.
>
> 2026-12-02 — 두 값 모두 `"gemini"` 로 바꿨다 (대표님 「그림 = Gemini」). OpenAI 계정 크레딧 소진으로 10-27 부터 GPT 호출이 전부
> 429(`You have no credits remaining`)로 거절돼 그림 62장을 Gemini 가 대신 그리고 있었다 — 그림은 그대로이고 거절될 호출만 없앴다.
> `/health` 는 설정값만 보여 준다(실제로 누가 그렸는지는 칸의 `provider`·`fallback_reason`). GPT 로 되돌리려면 OpenAI 크레딧을 채운 뒤 두 값을 `"openai"` 로.
> 예전 플래너 행을 다시 생성하면 그 행에 기록된 `options.image_provider` 를 잇는다 — `openai` 로 기록된 행은 GPT 를 먼저 부르고 실패하면 Gemini 가 그린다.
>
> 2026-10-20 추가 — 플래너 요청 본문의 선택 옵션 `place_guide: false`: 운영 변수 `PLANNER_PLACE_GUIDE` 를 바꿔 배포하지 않고도 그 생성 한 건만
> 도면 덩어리 안내(IMAGE A 에 칠하기, 잡 1-d)를 끈다 — 반복 시험용. false 일 때만 `options.place_guide` 에 남고(기본은 키 없음), 재생성은 원본 값을 잇는다.
> 클라이언트 UI 는 보내지 않는다. 칠한 생성은 `ck.place.ref`(칠한 기준 좌표, `docs/02-design/features/position-qc.md` §2.3)를 함께 기록한다.

`wrangler secret put` 으로 등록한다 (wrangler.toml 에 넣지 않음).

| 이름 | 용도 |
|---|---|
| `GEMINI_API_KEY` | 필수 |
| `SUPABASE_SERVICE_ROLE_KEY` | `generations` 행·버킷 쓰기, 잡 안 환불(`refund_credit_svc`) |
| `SHARE_TOKEN_PEPPER` | 공유 토큰 해시. 32바이트 이상 랜덤 문자열 |
| `OPENAI_API_KEY` | 연출컷 이미지 — `IMAGE_PROVIDER = "openai"` 일 때만 쓴다 (2026-12-02 부터 기본은 `gemini`). 없으면 Gemini 로 그린다 |
| `ANTHROPIC_API_KEY` | 연출컷 구성 분석 (`POST /api/generate/:id/layout`, 플래너 가져오기). 없으면 그 라우트만 실패한다 |

```powershell
cd workers/generate-api
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put SHARE_TOKEN_PEPPER
npx wrangler secret put ANTHROPIC_API_KEY
npx wrangler secret put OPENAI_API_KEY
```

의존성: `@anthropic-ai/sdk` (package.json). 배포 워크플로가 `npm ci` 뒤 `wrangler deploy --dry-run` 으로 번들을
먼저 확인한다. 로컬도 같다: `npm ci && npm run check`.

DB: `database/generations-layout.sql` 을 한 번 적용해야 `generations.layout` 컬럼이 생긴다
(`node mcp-server/scripts/exec-sql.mjs database/generations-layout.sql` 또는 Supabase 대시보드).

로컬 `wrangler dev` 는 같은 폴더의 `.dev.vars` (gitignore) 에서 읽는다.

## 파이프라인 (2026-09 v2 · 비동기)

`POST /api/generate` 는 202 와 잡 id 만 돌려주고, 생성은 미국 콜로 Durable Object `GenerateJob`(src/job.js) 이
alarm 으로 실행한다. 진행 상태의 정본은 `generations` 행이고 클라이언트는 `GET /api/generate/:id` 를 3초마다 읽는다.

| 단계 | 모델 | 결과 |
|---|---|---|
| 1 분석 | gemini-3.8-flash | 벽 치수 + 방 브리프 + 철거 대상 (벽 폭 직접 입력 시 치수만 덮어씀). 플래너 모드는 새 사진이면 **3회** 돌려 중앙값(호출 3배), 같은 사용자의 같은 그림(sha256 또는 지각 해시 `phash`, `src/room-photo.js`)이 있으면 0회 — `wall_analysis.roomPhoto` |
| 2 설치 | gemini-3-pro-image 2K | 기본안 (문 닫힘) |
| 3 검사 | gemini-3.8-flash | 규칙 위반 판정, 실패 시 FIX 붙여 2단계 1회 재시도 |
| 4 변형 | gemini-3-pro-image 2K ×3 병렬 | 마감만 바꾼 추천안, 끝나는 대로 저장 |
| 5 마무리 | — | 견적, done |

- 기본안이 나왔으면 추천안이 모자라도 `done`. 기본안 실패만 환불.
- 잡 상한 10분(환불 창 30분 안). alarm 재시도 2회.
- 출력은 버킷 `generations/{uid}/{genId}/base.jpg, v1..3.jpg`, 입력은 `room.jpg, ref-N.jpg`.

## 엔드포인트

| | 인증 | |
|---|---|---|
| `POST /api/generate` | JWT | 202 `{id, status, credit:{balance,cost}}`. `parent_id` 면 재생성. 실행 중 잡이 있으면 409. `mode:'planner'`(재생성 포함)는 `profiles.tier` expert · agent 또는 `admin_roles` admin · super_admin 만 — 아니면 403 `planner_tier`, 차감 없음 (`src/tier-gate.js`, 2026-10-20) |
| `GET /api/generate/:id` | JWT | `{generation:{status,progress,step_label,images[],quote,…}}` |
| `DELETE /api/generate/:id` | JWT | 파일·행 삭제 (실행 중이면 409) |
| `POST /api/generate/:id/share` | JWT | `{share_url, expires_at}` — 토큰은 1회만, 다시 부르면 회전 |
| `DELETE /api/generate/:id/share` | JWT | 회수 |
| `POST /api/generate/:id/layout` | JWT | `{layout}` — 기본안을 Claude 비전(ANTHROPIC_MODEL)으로 읽어 구성(세그먼트·가전·도어 수)을 남긴다. 완료된 결과만(409 `not_done`), 지원 품목만(400 `unsupported_category`: sink·island·fridge·storage·wardrobe). 이미 있으면 `cached:true`, `?force=1` 이면 재분석. 5~15초 동기 |
| `POST /api/chat` | JWT | `{reply}` — 연출컷 ③ 상세 요청의 다음 한 마디 (텍스트 모델 1회, 크레딧 없음). 앱 상담은 줄인 방 사진 `room_image`(base64 1MB 까지) · `image_type` · `app:true` 를 더 보낸다 (2026-11-21) |
| `POST /api/chat/brief` | JWT | `{brief, door_color?, design_style?}` — 앱 상담 「정리하기」: 대화를 연출컷 참고 내용(customer_request)으로 (같은 본문 · `CHAT_LIMIT`, 텍스트 모델 1회 JSON, 크레딧 없음, `src/chat-brief.js`) |
| `GET /api/share` | `X-Share-Token` | 이미지·견적. 만료·회수 410 |
| `GET /health` | — | 모델·공급자·콜로 (`/diag` 는 2026-10-26 지웠다) |

## 요청 관문 (2026-10-26, `src/guard.js`)

- **CORS**: `wrangler.toml` 의 `CORS_ORIGINS` 에 든 오리진만 `Access-Control-Allow-Origin` 을 받는다. 지금 목록은
  `https://dadamfurniture.com` · `https://www.dadamfurniture.com` · `https://dadamfurniture-source.github.io` (GitHub Pages 사본) ·
  `https://dadam-cabinet.pages.dev` · `https://*.dadam-cabinet.pages.dev` (Pages 미리보기) · `http://localhost:*` · `http://127.0.0.1:*`.
  `*` 는 한 칸(서브도메인 한 단계 또는 포트)만 받는다. 새 도메인에서 화면을 열면 여기에 더한다.
- **요청 한도** (`[[ratelimits]]`, 로그인 사용자 id 마다 · Cloudflare 위치마다 대략): `CHAT_LIMIT` 20회/60초 (`POST /api/chat`) ·
  `GENERATE_LIMIT` 10회/60초 (`POST /api/generate`) · `LAYOUT_LIMIT` 5회/60초 (`POST …/layout` 에서 Claude 를 실제로 부를 때만, `?force=1` 포함).
  넘으면 429 `rate_limited`. 바인딩은 배포 때 생긴다 — 대시보드 설정·새 시크릿 없음.
- **본문 크기**: 32MB 를 넘으면 413 `body_too_large` (Content-Length 를 먼저 보고, 없으면 읽으면서 센다). `/api/chat` 은 예전대로 32KB.
- **입력 검사** (크레딧 차감 전, 400): `image_type` 은 `image/jpeg` · `image/png` · `image/webp` 만 (`bad_image_type`).
  참고 이미지·플래너 렌더는 형식이 틀린 장만 버린다 (입면이 그러면 `missing_render`).
  `door_color` 는 `ai-design.html` `#doorColor` 의 값만 (`src/prompts.js` `DOOR_COLORS`, `bad_door_color`),
  `door_finish` 는 `matte` 만 (`DOOR_FINISHES`, `bad_door_finish`). 화면에 색·마감을 더하면 두 목록에도 더한다.

## Gemini 호출 경로 (지역 차단)

Cloudflare 워커는 HKG·KIX 콜로에서 뜨고, 거기서 Google AI Studio 는 게이트웨이·직접 호출을 모두
`400 User location is not supported` 로 막는다 (2026-09-09 `/diag` 실측 — 그 라우트는 2026-10-26 지웠다). 잡 DO 는 `locationHint: 'enam'` 으로
미국에서 뜨므로 직접 호출이 통하고, 막히면 `gemini.js` 가 gateway → direct → proxy(`GeminiProxy`) 순으로 넘어간다.
