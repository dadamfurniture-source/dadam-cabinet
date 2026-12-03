# generate-api 스크립트

## rescore-planner.mjs — 플래너 모드 재채점 (2026-10-19)

이미 만든 플래너 모드 결과를 **새 역판독**으로 다시 읽어 점수를 낸다. 워커 잡과 같은 함수를
부른다 (`layout.js` `buildPlannerReadPrompt` · `normalizePlannerRead`, `verify.js`
`compareLayoutToSpec`).

새 역판독은 Claude 에게 **[결과 사진, 정면 입면]** 과 도면 목록(줄 · 번호 L1·U1… · 폭 ·
도어/서랍 수)을 주고, 모듈마다 사진에 보이는 도어·서랍 수를 세게 한다. 덤으로 도면 밖 유닛
(`extra_units`)과 배치 모양(`layout_shape`)을 받는다.

### 준비

- `workers/generate-api` 에서 `npm ci` (SDK 가 필요하다)
- 키는 환경 변수로만: `ANTHROPIC_API_KEY` (저장소·명령 기록에 남기지 않는다). 모델은
  `ANTHROPIC_MODEL` (기본 `claude-fable-5-2`, 워커 `wrangler.toml` 과 같게)
- design_spec JSON 파일: `generations.options.design_spec` 를 그대로 저장하거나, generations
  행을 통째로 저장해도 된다 (`options.design_spec` · `category` · `wall_analysis` 를 꺼낸다)

### 실행

```bash
cd workers/generate-api
# 결과 폴더 — base.jpg 와 render-elevation_labeled.png (없으면 render-elevation.png)
node scripts/rescore-planner.mjs --spec d1.json \
  --folder https://<project>.supabase.co/storage/v1/object/public/generations/<user-id>/<generation-id> \
  --old --out rescore-<generation-id>.json

# URL 을 따로 줄 때 (번호 입면이면 --labeled)
node scripts/rescore-planner.mjs --spec d1.json --photo <결과 URL> --elevation <입면 URL> --labeled
```

- `--old` 는 옛 판독(사진 한 장, 벽 % 세그먼트)도 같이 돌려 나란히 찍는다. 옛 판독의 벽 치수는
  행의 `wall_analysis` 나 `--wall 3600x2400`
- `--category` 생략 시 행/spec 의 category, 없으면 `sink`

### 출력 (형식 예시 — 실제 결과 아님)

```
new  ok=true score=4/4 elevation=labeled shape=straight (8123ms, claude-fable-5-2)
     floor doors 5+0dr / upper doors 4  (plan 5+0 / 4)
  L1   plan cabinet/2d+0dr  read cabinet/2d+0dr
  ...
     - extra: wall unit not in plan (above the refrigerator), 2 doors + 0 drawers
old  ok=false score=2.6/3 floor doors 4+0dr / upper 6
```

`--out` 파일에는 새 판독 layout 전체(`units` · `extraUnits` · `shape` · `verify`)와, `--old` 면
옛 layout 이 들어간다.

## shoot.mjs — 홍보용 「촬영 연출」 사진 (2026-11-20)

SNS · 블로그에 올릴 「같은 주방, 다른 색」 사진을 찍는다. 고객 방 사진을 고치는
연출컷과 달리 사진 입력 없이 한국 아파트의 한 장면을 새로 찍는다. 프롬프트는
`src/shoot-prompts.js` (대표님 "다양한 구조로 실제 사진 작가가 찍은 것처럼").

한 장 = 품목 × 구조 × 평형 × 촬영(렌즈 · 자리) × 빛 × 소품 × 색 조합 × 자재.

| 축          | 값                                                                                                   |
| ----------- | ---------------------------------------------------------------------------------------------------- |
| 품목 · 구조 | 주방 5 (일자 · ㄱ자 · ㄷ자 · 대면 · 아일랜드), 붙박이장 · 드레스룸 4, 냉장고장 · 홈카페장 · 수납장 3 |
| 평형        | 24평 · 34평 · 40평대                                                                                 |
| 촬영        | 정면 광각 · 모서리에서 비스듬히 · 문틀 너머 · 가구 너머 · 한쪽 끝 반 장면 · 두 색이 만나는 곳        |
| 빛          | 흐린 낮 · 아침 해 · 늦은 오후 · 해 질 녘                                                             |
| 색 조합     | `prompts.js` 의 `TWO_TONES` 여덟 (연출컷 투톤 추천안과 같다)                                         |
| 상판 | 엔지니어드 스톤 · 세라믹 · 인조대리석 · 스테인리스 · 다크 스톤 · 테라조 (주방 · 수납장) |
| 바닥 | 오크 마루 · 포세린 타일 · 헤링본 마루 · 월넛 톤 마루 |
| 식탁 | 세라믹 · 트래버틴 · 오크 원형 · 월넛 · 테라조 · 유리와 스테인리스. 붙박이장 장면은 곁가구 재질 넷 |

목록은 시드가 같으면 같다. 주방이 절반이고, 구조 · 촬영 · 빛 · 색이 고르게 돈다.

### 실행

```bash
cd workers/generate-api
# 목록과 프롬프트만 (찍지 않는다)
node scripts/shoot.mjs --out shoots/2026-11-20 --count 12 --seed 20261120 --dry
# 찍기 — 키는 환경 변수 GEMINI_API_KEY (한 장마다 구글 요금). 바탕마다 색만 바꾼 장 2장 더
node scripts/shoot.mjs --out shoots/2026-11-20 --count 6 --seed 20261120 --recolour 2
```

`--only 1,3` 은 목록의 그 번호만, `--subjects kitchen` 은 품목을 좁힌다,
`--ratio 9:16` 은 쇼츠용. 결과 폴더의 `manifest.json` 에 장마다 조건과
프롬프트가 남는다.

### 규칙

- 손잡이는 매립형 (CLAUDE.md). 문장은 `prompts.js` 의 `HANDLES_LINE` 과 같아야
  한다 — 시험이 본다.
- 사람 · 글자 · 상표는 넣지 않는다. 「AI 연출」 표시는 올리는 단계에서 사진에
  찍는다.
- 실제 시공 사진처럼 소개하지 않는다 (표시광고법). 게시물에도 AI 연출이라고
  적는다.

## carousel.mjs — 캐러셀 장 만들기 (2026-11-20)

찍어 둔 색 조합 사진에 색 이름 · 「AI 연출 이미지」 · 주소를 찍고, 마지막에 사이트로 부르는 장을 붙여
1080 × 1350 JPEG 묶음과 게시 글(`caption.txt`)을 낸다. HTML 은 `carousel-html.mjs`.

```bash
cd workers/generate-api
node scripts/carousel.mjs --spec shoots/set-a.json --out out/set-a
```

`spec.json` 은 `{ title, subject, campaign, slides: [{ file, tone }] }` — `file` 은 spec 파일 기준 경로,
`tone` 은 「세이지 · 크림」 같은 색 조합 이름이다.

- 필요한 것은 크롬(또는 엣지)뿐이다 (`CHROME_PATH` 로 바꿀 수 있다). 화면 없이 띄워 개발자 도구 통로로 찍는다.
- 사진 장마다 「AI 연출 이미지」를 사진 안에 찍고, 마지막 장과 게시 글에도 한 번 더 적는다.
- 게시 글의 링크에는 유입 꼬리표가 붙는다 (`utm_source=instagram&utm_medium=social&utm_campaign=…`).

## week-plan.mjs — SNS 주간 편성 (2026-12-02)

하루에 하나, 날마다 다른 품목을 올리기 위한 한 주 편성을 낸다 (대표님 「주방
말고, 다른 품목도 날마다 다르게」). 규칙은 `src/week-plan.js`.

| 요일 | 꼴               | 품목 · 내용                                             |
| ---- | ---------------- | ------------------------------------------------------- |
| 월   | 색 조합 캐러셀   | 주방 — 일자 · ㄱ자 · ㄷ자 · 대면 · 아일랜드를 주마다    |
| 화   | 색 조합 캐러셀   | 붙박이장 · 드레스룸 — 안방 한 벽 · 드레스룸 ㄱ자 · 11자 |
| 수   | 짧은 영상        | 그 주 캐러셀 하루의 사진에서 (자리만 — 틀은 아직 없다)  |
| 목   | 업체 대상 카드   | 상담 배분 · 첫 달 무료 · 플래너 · 작업지시서 (자리만)   |
| 금   | 색 조합 캐러셀   | 냉장고장 · 홈카페장을 번갈아                            |
| 토   | 매거진 요약 카드 | 매거진 여섯 편을 차례로 (자리만)                        |
| 일   | 색 조합 캐러셀   | 다이닝 수납장 · 작은방 붙박이장 + 책상을 번갈아         |

```bash
cd workers/generate-api
# 다음 월요일 주 (한국 시간). 사진은 찍지 않는다 — 키가 필요 없다
node scripts/week-plan.mjs --out weeks/next
# 주를 정해서
node scripts/week-plan.mjs --out weeks/2026-12-07 --week 2026-12-07 --source instagram
```

- `plan.json` — 일곱 날. 캐러셀 날은 사진 다섯 장의 색 조합 이름과 프롬프트(첫
  장은 새로 찍고, 나머지는 첫 장을 참고 이미지로 넣어 가구 색만 바꾼다).
- `<날짜>-<구조>/spec.json` — 그 폴더에 `01.jpg` ~ `05.jpg` 를 넣고
  `node scripts/carousel.mjs --spec <spec.json> --out <폴더>/out` 으로 굽는다.
- 같은 주는 늘 같은 편성이다. 주방은 한 주에 한 번, 열두 구조가 차례로 돈다. 한
  주의 네 세트는 첫 장 색이 서로 다르다.

## week-review.mjs — 주간 검토 페이지 (2026-12-02)

한 주 폴더(`week-plan.mjs` 가 낸 것, 날마다 `carousel.mjs` 로 구운 뒤)를 읽어 대표님이 폰으로
훑어보는 검토 페이지를 만든다. HTML 은 `week-review-html.mjs`.

```bash
node scripts/week-review.mjs --dir weeks/2026-12-07
```

- `review.html` — 아티팩트로 게시하는 꼴(문서 태그 없음, 사진은 상대 경로).
- `review-files.json` — 게시할 때 같이 올릴 사진 목록 `{ "게시 경로": "원본 경로" }`.
- 굽지 않은 캐러셀 날은 「사진이 아직 없습니다」, 영상 · 업체 카드 · 매거진 카드는 「아직 만드는
  틀이 없습니다」로 나온다.
- 캐러셀 바탕 사진은 가구 전체가 보이는 구도 넷만 쓴다(정면 광각 · 모서리에서 비스듬히 · 문틀 너머 ·
  가구 너머).

## week-bake.mjs — 한 주를 통째로 굽기 (2026-12-02)

`plan.json` 을 읽어 날마다 올릴 것을 `<폴더>/out/` 에 만든다. 크롬만 있으면 되고 크레딧을 쓰지 않는다.

```bash
node scripts/week-bake.mjs --dir weeks/2026-12-07            # 넷 모두
node scripts/week-bake.mjs --dir weeks/2026-12-07 --only magazine,biz
```

| 꼴 | 무엇으로 | 파일 |
| --- | --- | --- |
| 색 조합 캐러셀 | 폴더의 `01.jpg` ~ `05.jpg` (없으면 건너뛴다) | `carousel.mjs` |
| 매거진 요약 카드 | 매거진 글 `segan/blog-*.html` — 표지 · 소제목 넷 · 「고객이 확인할 것」 | `cards-html.mjs` |
| 업체 대상 카드 | 구독 화면의 말 — 머리 · 세 가지 · 등급과 값 · 첫 달 무료 | `cards-html.mjs` |
| 짧은 영상 | 그 주 캐러셀 하루의 구운 장들을 흐려 넘긴 세로 mp4 (1080 × 1920) | `tone-video.mjs` |

- 굽는 부분은 `chrome-bake.mjs` 한 곳 (`carousel.mjs` 도 이것을 쓴다).
- 영상은 생성 모델을 쓰지 않는다 — 크롬 안의 캔버스를 녹화한다. 녹화는 실제 시간만큼 걸린다.
- 업체 카드의 값은 `workers/payments-api/wrangler.toml`, 첫 달 무료 조건 · 도구 이름은
  `segan/plans.html` 과 같아야 한다 (`test/cards-html.test.js`). 문구는
  `marketing-copy.json` 에서 읽고, 승인 전(`approved: false`)인 주제는 검토 페이지에 「문구 확인 전 —
  올리지 않습니다」로 나온다.
- 구운 뒤 `week-review.mjs` 가 `review.html`(조각) · `review-full.html`(완전한 문서) ·
  `review-files.json` 을 낸다.

## marketing-copy.json · apply-copy.mjs — 카드 문구 (2026-12-03)

업체 카드 넷과 캐러셀 상담 두 줄은 `marketing-copy.json` 한 곳에 있다. 대표님이 「SEGAN 문구 고치기」
페이지(https://claude.ai/artifact/Dz1pmS2VX2MsXgeCA2hMRb)에서 고쳐 저장하면, Claude 가 그 페이지 저장소의
`copy` 모음을 내보내 이 파일로 옮긴다.

```bash
node scripts/apply-copy.mjs --from copy-export.jsonl --dry   # 바뀌는 곳만 보기
node scripts/apply-copy.mjs --from copy-export.jsonl         # 옮기기
```

- 내보낸 파일은 문서마다 `{ "id": "biz-leads", "data": { … } }` 한 줄(또는 그 배열).
- 검사(`marketing-copy.mjs` `checkCopy`)에 걸리면 쓰지 않는다 — 빈 칸, 세 줄 넘는 머리, 세 가지가 아닌 둘째 장,
  캐러셀의 「무료」(상담 화면에 없는 말), 꺾쇠.
- 카드 · 캐러셀은 굽는 순간 이 파일을 읽는다. 매주 예약 작업은 main 을 쓰므로 병합해야 반영된다.
