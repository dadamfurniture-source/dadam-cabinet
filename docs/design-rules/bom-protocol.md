# BOM 산출 프로토콜

> Bill of Materials 산출 기준, 공식, 카테고리별 규칙 종합

## 1. 지원 카테고리 & 처리 계층

| 계층 | 위치 | 지원 카테고리 | 지위 |
|------|------|-------------|------|
| **프론트엔드** | `js/detaildesign/extractors.js` `MaterialExtractor` · `HardwareExtractor` | sink, island, custom, door(도어 판만), wardrobe, fridge, **shoerack, vanity, storage, warehouse** (B3) | **정본**. 상세설계 → 스냅샷 `bom_payload` → 작업지시서가 이 출력을 쓴다 |
| **MCP 서버** | `mcp-server/src/services/bom.service.ts` | sink, wardrobe, fridge, vanity, shoe, storage | **프로토타입**. MCP 도구(`generate_bom`·도면 렌더)만 호출하고, 상세설계·워커·문서 어느 생산 경로도 호출하지 않는다. 값이 정본과 다르다(18T·밴드 60·경첩 2) |
| **설계 규칙** | `docs/design-rules/` | 6개 문서 (common, sink, wardrobe, fridge, etc.) | 규칙 원본 |

> 신발장·화장대·수납장·창고장은 B3(계획 §5)부터 프론트엔드가 낸다 — `extractors.js extractSimpleBox`, 부재표는 §3-4 → `simple-categories.md` §6.
> `categoryId` 는 `data-constants.js CATEGORIES` 그대로(`shoerack`·`vanity`·`storage`·`warehouse`); MCP 의 `shoe` 는 별개 이름이다.
> 아일랜드(`island`)는 2026-10-20 부터 싱크대 추출기(`extractSink`)로 낸다 — `sink.md` 가 두 categoryId 를 같은 문서로 묶는다. 하부장 깊이는 플래너 모듈 깊이 그대로다(sink.md 아일랜드 칸의 BOM 깊이는 비어 있다 [확인 필요] — 사장님이 770·550 이 아닌 값을 정한다).
> 2026-10-20 사장님 카드 "도어만·싱크대 규칙": 비규격장(`custom`)은 싱크대 추출기 그대로, 도어교체(`door`)는 싱크대 규칙으로 푼 도어·서랍 전면 판만 내고 철물은 경첩만 낸다.
> 아일랜드 측판 비고에는 사장님 값이 올 때까지 `[확인 필요] 아일랜드 몸통 깊이` 가 붙는다.
>
> **정본 선언 (2026-09, 계획 B0)** — 이 문서의 부재표·철물 규칙과 어긋나는 코드가 있으면
> `extractors.js` 가 기준이고, 문서를 코드에 맞춘다. 표준 3종 출력은 `test-utils/bom-golden/*.golden.json`
> 에 동결돼 있다 (`__tests__/bom-golden-*.test.js`, 갱신은 `UPDATE_GOLDEN=1`). `bom.service.ts` 는
> 래퍼화 또는 값 동기가 끝날 때까지 프로토타입이며, AI 답변에 그 값이 섞이면 안 된다.

## 2. 공통 자재 기준

| 항목 | 값 |
|------|-----|
| 원판 규격 | 1220 × 2440mm (`data-constants.js` `SHEET_W`/`SHEET_H` 가 정본, 추출기·재단 도면은 같은 값으로 폴백) |
| 멍판 마감재 재단 폭 | **150mm** = 자리 60 + 멍판 위 겹침 90 (`CORNER_FINISH_PART_W`, W12-72: 100 → 150. `corner.md` §3.3) |
| 멍장 도어 재단 폭 | **doorW + 11** = 도어 자리(doorW + 목대 15) − 갭 4. 도어가 경첩목대를 **덮는다** (2026-09-15 결정, `corner.md` §3.5.1). doorW 는 라인 균등 분배 폭(§3.4), 카카스 W 가 아니다. `corner-engine.js blindDoorPartW` · `extractors.js blindDoorPartW` |
| 본체 자재 | **PB `T`** — 설계별 선택값. 기본 15T, 18T 선택 가능 |
| 도어 자재 | **MDF 18T** (본체 두께와 무관한 별개 값) |
| 뒷판 자재 | **우라 MDF 3T** (2026-10-18 사장님, 예전 2.7T) |
| 도어 엣지밴딩 | 1mm |
| 본체 엣지밴딩 | 0.6mm |
| 인조대리석 상판(countertop) | **12mm, 50mm** — 2026-10-18 사장님 (도어자재 18mm 상판은 없앴다) |
| 원판 소요 추정 | `(총면적 × 1.15) / (1220 × 2440)` — 15% 로스율 |

### 2-1. 마감 코드 정본 = `materials.code` (`database/materials-catalog-v2.sql`)

도어 마감·색의 자재 코드는 Supabase `materials` 표의 `code` 컬럼이 정본이다 (C0, 계획서 §4.3).
`js/detaildesign/bom-finish-color.js` 는 그 위의 얇은 해석기 + 오프라인 폴백이고,
`FurnitureOptionCatalog`(config-constants.js) 가 표를 한 번 읽어 `byCode()` / `forSlot()` / `codeFor()` 로 내준다.

| 종류 | 형식 | 예 |
|------|------|-----|
| 도어 마감 × 색 | `{FINISH}-{COLOR}[-{M\|G}]` | `PET-OAK-M`, `MFB-WHT`, `PNT-BLK-G` |
| 상판 | `TOP-{XXX}` | `TOP-SNW` 스노우, `TOP-MWH` 마블화이트, `TOP-GMB` 그레이마블, `TOP-CHC` 차콜 |
| 색만 (기존 `door` 행) | `{COLOR}` | `WHT`, `GRY`, `OAK` |
| 톤만 (기존 `door_finish` 행) | `TONE-{M\|G\|E}` | `TONE-M` 무광, `TONE-G` 유광, `TONE-E` 엠보 |

- `FINISH`: `PET`(PET 필름) `MFB`(멜라민) `LPM` `PNT`(도장) `VNR`(무늬목)
- `COLOR`: `CRM OAK WNT GRP WHT BLK SAG` (bom-finish-color 원래 7색) + `GRY BGE NVY` (상세설계 폴백 3색)
- 접미사: `tone=matte → -M`, `gloss → -G`, `single`(단톤 자재 MFB/LPM/VNR) → 없음
- `price_key`(`PET-M`, `MFB` …) 로만 단가표(`FINISH_BASE_PRICE` / `pricing_rules`)에 연결. 가격은 카탈로그에 두지 않는다.
- **불변조건 I6**: 코드는 더하기만. 이름 변경·삭제 금지 — 과거 작업지시서·단가에 박혀 있다.
- 기존 한글 사양값(`specs.doorColorUpper='화이트'`, `doorFinishUpper='무광'`)은 계속 읽힌다. 단 `'무광'` 은 기판(PET/도장…)을 모르므로 코드를 짐작하지 않고 `MDF-DEFAULT` 로 두며 톤·색 코드만 채운다 — 판매 라인이 정해지면 `LEGACY_FINISH_MAP` 한 줄로 기본 기판을 지정한다 [확인 필요].
- **행의 `finishCode` 우선순위 (B1, `extractors.js add()`)**: ① 디테일 마감 모델 `item.detail` (부재 > 모듈 > 섹션 > 품목 — `planner-finish.js plannerFinishResolve` 와 같은 해석, §7-1 의 partKey 로 부재를 가리킨다) → ② 모듈 `mod.doorFinish/doorColor/doorMaterialCode` → ③ 품목 사양 `specs.doorFinishUpper/Lower + doorColorUpper/Lower` (상/하 묶음은 `upper·hood → Upper`, 나머지 `Lower`). ②③ 은 도어·서랍도어에만 적용되고 `resolveDoorMaterial` 을 거치므로 한글 값은 코드가 비어 있다. 몸통·상판·손잡이·마감재·걸레받이는 ① 이 정한 때만 코드가 있고, 뒷판·서랍밑판(`slot: back`)은 언제나 빈 값이다. 다만 **몰딩 · 걸레받이 · 목찬넬** (`BOM_TRIM_FOLLOWS_DOOR` — 마감재 칸의 몰딩 이름 · `kick` 키 · 손잡이 칸) 은 ① 에 제 색이 없으면 ① 의 그 자리 도어 색(`door` 슬롯, 부재 > 모듈 > 섹션 > 품목)을 받는다 (2026-11-06 사장님 「도어 색을 따라감」). EP · 휠라 · 멍가림판 · 좌대 · 가림판은 그대로다.

## 3. 카테고리별 BOM 산출 공식

> **`T` = 본체 두께** (기본 15, 설계에서 18 선택 가능 — `specs.bodyThickness`).
> 몸통 부재 폭이 `W-2T` 로 파생되므로 15T 는 `W-30`, 18T 는 `W-36` 이 된다.
> 과거 이 문서(`W-30`)와 `ACTIVE_RULES.md`(`W-36`)가 모순돼 보였던 것은
> 서로 다른 두께의 결과를 각각 적어둔 탓이다. 이제 `T` 로 통일해 표기한다.
> 도어 MDF 18T 는 `T` 를 따라가지 않는 별개 값이다.

### 3-1. 싱크대 (sink)

#### 상부장

> 코드 위치: `js/detaildesign/extractors.js` `extractSink()` 상부장 루프

| 부품 | 자재 | 두께 | 크기(W×H) | 수량 | 엣지 | 비고 |
|------|------|------|----------|------|------|------|
| 측판 | PB | T | D(295) × H | 2 | 1면(세로) | sakuri(15→3mm) · 앞변만 (2026-11-20) |
| 천판 | PB | T | (W-2T) × (D-18) | 1 | 1면(전) | sakuri 감소 |
| 지판 | PB | T | (W-2T) × (D-18) | 1 | 1면(전) | sakuri 감소 |
| 뒷판 | MDF | 3T | (W-20) × (H-1) | 1 | - | 사쿠리홈 끼움 |
| 밴드(보강목) | PB | 15T | (W-2T) × 60 | 2 | 2면(장) | 2026-10-20 사장님: 60, 15T 고정 (몸통 18T 여도), 사쿠리 홈 뒤 (장의 맨 뒤). **후드장은 지판 없이 3장** (2026-12-09 대표님 — 위 뒤 · 아래 뒤 · 아래 앞, 행 비고 「후드장 — 지판 없음 …」, `bom-fixture-cabinet-rules` `HOOD.BAND_QTY`) |
| 밴드(처짐방지) | PB | T | 60 × (H-2T) | **W≥700: 1 (모듈 중앙) / 없음 · 멍장 없음 (ㄱ자 기둥 앞판, 2026-10-26)** | 2면(장) | 2026-09-19 — 문턱은 장수가 아니라 유무 |
| 선반 | PB | T | (W-2T) × (D-34) | 2 | 1면(전) | |
| 도어 | MDF | 18T | (W/doorCount-4) × (H+overlap) | doorCount | 4면 | overlap 기본 15 |

#### 하부장

| 부품 | 자재 | 두께 | 크기(W×H) | 수량 | 엣지 | 조건 |
|------|------|------|----------|------|------|------|
| 측판 | PB | T | D × H | 2 | 1면(세로) | 하부장은 사쿠리 없음 · 앞변만 (2026-11-20 사장님 「측판의 엣지는 앞면 하나만」 — 천지판이 붙는 위 · 아래 변 없음) |
| 지판 | PB | T | (W-2T) × D | 1 | 1면(전) | D 그대로 |
| 밴드 | PB | T | 60 × (W-2T) | 2 | 2면(장) | 2026-11-20 사장님 「더하기, 빼기 상관없이 항상 60, 단, 개수대, 가스대는 50으로」 · 「앞 50 그대로 · 뒤 세움 60」 (70 → 60) |
| 뒷판 | MDF | 3T | (W-1) × (H-1) | 1 | - | 측판 뒤 덮음 (사쿠리 없음, 2026-10-19) |
| 밴드(처짐방지) | PB | T | 60 × bandH | **W≥800: 1 (모듈 중앙) / 없음 · 멍장 없음 (ㄱ자 기둥 앞판, 2026-10-26)** | 2면(장) | 목찬넬시 bandH=H-2T-70 · 2026-09-19 — 문턱은 장수가 아니라 유무 |
| 선반 | PB | T | (W-2T) × (D-T) | 1 | 1면(전) | **서랍/EL/오픈/싱크 제외** |
| 도어 | MDF | 18T | (W/doorCount-4) × (H-30) | doorCount | 4면 | |

> **2026-08 정정** — 위 표는 `extractors.js` 실제 산출과 대조해 맞춘 값이다.
> 밴드 · 처짐방지 폭은 2026-11-20 사장님 「더하기, 빼기 상관없이 항상 60, 단, 개수대, 가스대는 50으로」 · 「앞 50 그대로 · 뒤 세움 60」 로 70 → 60 (설비장 앞 눕힘 밴드만 50).
> 이전 판의 오기: 밴드 폭 50(실제 70), 하부장 지판 `D-18`(실제 `D`),
> 하부장 뒷판 `(W-20)×(H-1)`(실제 `(W-2T)×(H-T)`), 하부장 선반 `D-34`(실제 `D-T`),
> 측판 엣지 4면(실제 3면). 밴드 폭은 `ACTIVE_RULES.md`·`bom-rules.json` 의 60 과도
> 다르며, **생산 실적이 있는 코드값 70 을 정본으로 삼는다.**

#### EP (마감재)

| 부품 | 자재 | 두께 | 크기 |
|------|------|------|------|
| 상몰딩 | MDF | 18T | moldingH × 조각 길이 — **상부장이 있을 때만** (P1-2; 예전엔 `totalUpperW \|\| effectiveW` 로 하부 폭에 떨어졌다). 싱크는 후드 자리와 같은 벽 상부장 사이 빈 자리도 넣어 잇고, **벽마다** (ㄱ자 상부면 따로), 상부장 사이에 서거나 줄 끝에 붙은 키큰장은 깊이가 같을 때만 그 위까지 잇는다 — 깊이가 다른 키큰장 양옆은 다른 자리 (2026-10-25 · 2026-10-26 사장님 확정 — sink.md EP). 조각: 2026-10-26 사장님 확정 — 자리(벽마다 · 실제로 붙는 길이, 키큰장 · 빈 자리에서 따로)를 **모듈 경계에서 800~2400 조각**으로, 장 수가 가장 적게 · 앞 조각이 가장 길게 ("자르는 건 모듈길이별로 잘라야해" — 600 · 600 · 600 · 600 · 500 → 1800 + 1100). 800 보다 짧은 조각은 800 으로 내고 현장에서 자른다 — 이웃과 깊이가 달라 나뉜 자리는 짧아도 그대로 ("800보다 작지만 깊이가 구분되는 모듈이라면 800이하도 가능."). 같은 발주 길이는 한 행에 수량 (sink.md EP 「조각」) |
| 걸레받이 | MDF | 18T | 조각 길이 × (legH-5) — 자리 = 벽마다 붙어 있는 하부장 (`effectiveW` 몫, 키큰장 단 · 쿡탑장 · 상자 모듈 · 빈 자리에서 따로). 조각은 상몰딩과 같은 규칙 (예전 원판 2440 단위 나누기를 대신한다). 걸레받이카바는 자재 행 전체 길이 ÷ 2400 |
| 목찬넬(전면) | MDF | 18T | 52 × 조각 길이 — 걸레받이와 같은 자리 · 같은 조각 (하부 밥솥장 칸에서만 더 나뉜다 — 그 칸에 닿은 자리는 800 보다 짧아도 붙는 길이 그대로, 2026-10-26 사장님 "600 그대로" (쌓기 칸에서 끊긴 짧은 목찬넬), sink.md) |
| 목찬넬(지면) | MDF | 18T | 40 × 조각 길이 — 걸레받이와 같은 자리 · 같은 조각 (하부 밥솥장 칸에서만 더 나뉜다 — 그 칸에 닿은 자리는 짧아도 그대로 "600 그대로", sink.md) |
| 휠라(좌) | MDF | 18T | finishLeftWidth × lowerH |
| 휠라(우) | MDF | 18T | finishRightWidth × lowerH |
| 상판 | 인조대리석 12 · 50T (2026-10-18) | `specs.topThickness` | (하부 폭 합 + 좌·우 마감 폭) × 품목 D(도면 그대로) · 이음은 상판 업체 판단 · **품목당 1장** · 코드 `TOP-*` (§2-1) — P1-3, `sink.md` §9 상판. 품목당 한 장은 사용자 결정(2026-09-15)이다 — ㄱ·ㄷ자도 폭 합 한 장, 런(배치 공간)마다 나누지 않는다. 3D 가 런마다 한 장 그리는 것은 표시용 단순화 |

> `effectiveW` = 하부장 모듈 폭 합. **키큰장 단(`type:'tall'`)과 쿡탑장은 뺀다** (P1-1). 키큰장은 하부장 규칙이 아니라
> `sink.md` §5.1 단별 부재표(단별 도어 H · shelfCount · 좌대 상자 · 상몰딩 · 목찬넬)를 탄다 — `extractors.js addTallTierParts`.

---

### 3-2. 붙박이장 (wardrobe)

> 코드 위치: `detaildesign.html` MaterialExtractor.extractWardrobe
> 모듈 데이터 소스: `mod.w`, `mod.d`, `mod.upperH`, `mod.lowerH`, `mod.h`, `mod.moduleType`
> 기본 깊이: **600mm**

**공통 높이/깊이 계산:**
```
bodyH = 전체H - 좌대H(60) - 상몰딩H(15)
D     = mod.d || item.d || 600         // 모듈 깊이 우선, 없으면 아이템 깊이
doorCount = mod.doorCount || max(1, round(W / 450))  // SVG 프론트뷰와 동일
```

**BOM 근거 원칙:** 모듈 객체의 치수(`mod.w`, `mod.d`, `mod.upperH`, `mod.lowerH`, `mod.h`)가 BOM의 근거. item-level 독자 계산 아님.

#### 짧은옷 2단 (short) / 선반형 (shelf) — 상하분리

> **상부장·하부장 각각 독립 캐비닛으로 산출** (측판·천판·지판·뒷판 분리)

**상부장** — 높이 = `mod.upperH`

| 부품 | 자재 | 두께 | 크기(W×H) | 수량 | 엣지 | 비고 |
|------|------|------|----------|------|------|------|
| 측판 | PB | 15T | D × upperH | 2 | 4면 | sakuri(15→3mm) |
| 천판 | PB | 15T | (W-30) × (D-18) | 1 | 1면(전) | |
| 지판 | PB | 15T | (W-30) × (D-18) | 1 | 1면(전) | |
| 뒷판 | MDF | 3T | (W-20) × (upperH-1) | 1 | - | |
| 선반 | PB | 15T | (W-30) × (D-34) | shelfCountUpper | 1면(전) | short 기본 0, shelf 기본 2 |

**하부장** — 높이 = `mod.lowerH`

| 부품 | 자재 | 두께 | 크기(W×H) | 수량 | 엣지 | 비고 |
|------|------|------|----------|------|------|------|
| 측판 | PB | 15T | D × lowerH | 2 | 3면 | 사쿠리 없음 |
| 천판 | PB | 15T | (W-30) × D | 1 | 1면(전) | |
| 지판 | PB | 15T | (W-30) × D | 1 | 1면(전) | |
| 뒷판 | MDF | 3T | (W-1) × (lowerH-1) | 1 | - | 측판 뒤 덮음 (2026-10-19) |
| 선반 | PB | 15T | (W-30) × (D-34) | shelfCountLower | 1면(전) | short 기본 0, shelf 기본 2 |
| 서랍측판 | PB | 15T | (D-30) × 300 | drawerCount×2 | 1면(전) | 외부서랍일 때만 |
| 서랍전판 | MDF | 18T | (W-4) × 300 | drawerCount | 4면 | 외부서랍일 때만 |

**도어** — 좌대+bodyH-20 통일 (짧은옷/긴옷 모두 동일 높이)

| 부품 | 자재 | 두께 | 크기(W×H) | 수량 | 엣지 |
|------|------|------|----------|------|------|
| 도어 | MDF | 18T | (W/doorCount-4) × **(좌대H + bodyH - 20)** | doorCount | 4면 |

> 외부서랍 시: 도어 높이 = bodyH - drawerCount×350 (서랍모듈 상단~몸통 상단, 2026-10-20 사장님 카드 — 좌대 덮기는 서랍 전면 몫)
> **규칙: 도어 높이 = 다리발(좌대)높이 + 모듈높이(bodyH) - 20 → 모든 모듈 통일**

#### 긴옷 1단 (long) — 단일 캐비닛

> 높이 = `mod.h`

| 부품 | 자재 | 두께 | 크기(W×H) | 수량 | 엣지 | 비고 |
|------|------|------|----------|------|------|------|
| 측판 | PB | 15T | D × H | 2 | 4면 | sakuri(15→3mm) |
| 천판 | PB | 15T | (W-30) × (D-18) | 1 | 1면(전) | |
| 지판 | PB | 15T | (W-30) × (D-18) | 1 | 1면(전) | |
| 뒷판 | MDF | 3T | (W-20) × (H-1) | 1 | - | |
| 선반 | PB | 15T | (W-30) × (D-34) | shelfCount (기본 1) | 1면(전) | |
| 서랍측판 | PB | 15T | (D-30) × 300 | drawerCount×2 | 1면(전) | 서랍 높이 300mm 고정 |
| 서랍전판 | MDF | 18T | (W-4) × 300 | drawerCount | 4면 | |
| 도어 | MDF | 18T | (W/doorCount-4) × **(좌대H+bodyH-20)** | doorCount | 4면 | 좌대+bodyH-20 통일 |

#### EP

| 부품 | 자재 | 두께 | 크기 | 엣지 |
|------|------|------|------|------|
| 상몰딩 | MDF | 18T | totalW × moldingH | 2면(장) |
| 좌대 | PB | 15T | totalW × pedestalH | 1면(전) |

---

### 3-3. 냉장고장 (fridge)

#### 상부장 (upper)

| 부품 | 자재 | 두께 | 크기 | 수량 | 엣지 | 비고 |
|------|------|------|------|------|------|------|
| 측판 | PB | 15T | D × H | 2 | 4면 | sakuri(15→3mm) |
| 천판 | PB | 15T | (W-30) × (D-18) | 1 | 1면(전) | sakuri 감소 |
| 지판 | PB | 15T | (W-30) × (D-18) | 1 | 1면(전) | sakuri 감소 |
| 뒷판 | MDF | 3T | (W-20) × (H-1) | 1 | - | |
| 도어 | MDF | 18T | (W-4) × (H+20) | 1 | 4면 | 도어 1장 (분할 없음) |

**상부장 높이 자동계산:**
```
상부장H = min(MAX_UPPER_H(400), 전체H - 냉장고H - TOP_GAP(15) - MOLDING_H)
```

#### 키큰장 (tall) — 표준 PB 구조

| 부품 | 자재 | 두께 | 크기 | 수량 | 엣지 | 비고 |
|------|------|------|------|------|------|------|
| 측판 | PB | 15T | D × H | 2 | 4면 | sakuri(15→3mm) |
| 천판 | PB | 15T | (W-30) × (D-18) | 1 | 1면(전) | sakuri 감소 |
| 지판 | PB | 15T | (W-30) × (D-18) | 1 | 1면(전) | sakuri 감소 |
| 뒷판 | MDF | 3T | (W-20) × (H-1) | 1 | - | |
| 선반 | PB | 15T | (W-30) × (D-34) | 3 | 1면(전) | |
| 도어 | MDF | 18T | (W/doorCount-4) × (H+20) | doorCount | 4면 | |

#### 하부장 (lower)

| 부품 | 자재 | 두께 | 크기 | 수량 | 엣지 | 비고 |
|------|------|------|------|------|------|------|
| 측판 | PB | 15T | D × H | 2 | 4면 | sakuri(15→3mm) |
| 천판 | PB | 15T | (W-30) × (D-18) | 1 | 1면(전) | sakuri 감소 |
| 지판 | PB | 15T | (W-30) × (D-18) | 1 | 1면(전) | sakuri 감소 |
| 뒷판 | MDF | 3T | (W-20) × (H-1) | 1 | - | |
| 도어 | MDF | 18T | (W/doorCount-4) × (H-30) | doorCount | 4면 | |

#### EL장 (el) — 간소 구조 (뒷판만)

| 부품 | 자재 | 두께 | 크기 | 수량 | 엣지 | 비고 |
|------|------|------|------|------|------|------|
| 측판 | PB | 15T | D × H | 2 | 4면 | sakuri(15→3mm) |
| 천판 | PB | 15T | (W-30) × (D-18) | 1 | 1면(전) | sakuri 감소 |
| 지판 | PB | 15T | (W-30) × (D-18) | 1 | 1면(전) | sakuri 감소 |
| 뒷판 | MDF | 3T | (W-20) × (H-1) | 1 | - | |

> EL장은 도어/선반 없음 (전동수납 전용 공간)

#### 홈카페장 (homecafe) — 전체 MDF 18T 특수 규칙

| 부품 | 자재 | 두께 | 크기 | 수량 | 엣지 | 차이점 |
|------|------|------|------|------|------|--------|
| 측판 | **MDF** | 18T | **(D+20)** × H | 2 | 4면 | PB→MDF, 깊이+20 |
| 천판 | **MDF** | 18T | (W-36) × D | 1 | **2면(가로)** | 1면→2면 |
| 지판 | **MDF** | 18T | (W-36) × D | 1 | **2면(가로)** | 1면→2면 |
| 뒷판 | **MDF** | **18T** | (W-36) × H | 1 | **2면(가로)** | **3T→18T!** |
| 선반 | **MDF** | 18T | (W-36) × (D-15) | 2 | 1면(전) | 3→2개 |
| 도어 | MDF | 18T | (W/doorCount-4) × (H+20) | doorCount | 4면 | |

#### 밥솥장 (rice, 모듈 타입) — 슬라이딩 선반 · 2026-10-25 사장님

정본 `js/detaildesign/bom-rice-cabinet-rules.js` (`shelfPartsOf` · `hasDoorBody`). 밑에는 무조건 서랍.

| 도어 | 몸통 | 슬라이딩 선반 재질 |
|------|------|------|
| 오픈 (없음) | 오픈장 상자 그대로 — MDF 18T 측판 2 · 천지판 2 · 뒷판 18T | MDF 18T (오픈장과 같은 색) |
| 여닫이 · 리프트 · 포켓 | **일반 장 몸통** — 측판 · 지판 · 천판 (W−2T)×D · 3T 뒷판 (하부장 짜임에서 밴드 2 대신 천판 — 2026-10-30 사장님), PB 품목 몸통 두께 (기본 15T · 18T 옵션) | PB 몸통 두께 (몸통과 같은 색) |

슬라이딩 선반 (두께 말고는 오픈 · 도어 같은 식, 내경 = 몸통 안쪽 폭 — 오픈 W − 36, 도어 W − 2T. **여닫이**는 경첩 쪽 레일이 추가 목대에 붙어 선반 · 마이다의 내경에서 목대 두께를 더 뺀다):

| 부품 | 크기 | 수량 | 엣지 | 비고 |
|------|------|------|------|------|
| 밥솥장 선반 | (내경 − 42 + 30) × (레일 − 10) | 1 | 1면(전) | 문주 언더레일 서랍 설치 방식 (가구 내경 − 42 + 측판 15T × 2) |
| 밥솥장 보강목 | 80 × 선반 D | 2 | - | 레일 부속품 설치 — 선반 밑면에 딱 붙인다 |
| 밥솥장 마이다 | (내경 − 5) × 95 | 1 | 4면 | 앞면 = 몸통 앞선, 밑단 = 지판 윗면 + 3 (선반 앞에 단다) |
| 밥솥장 추가 목대 | (레일 + 30) × 100 | 1 | - | **여닫이만** — 경첩에 서랍레일이 걸리지 않게 경첩 쪽 측판에 세워 지판에 닿게, 그쪽 레일은 목대에 붙인다 |

- 레일: 문주 언더레일 1 SET, 길이 = 서랍과 같은 규칙 (모듈 깊이 − 50 이하의 최대 규격, §4-2).
- 자리 (`assembly-spec.md` 오픈장 · 밥솥장): 선반은 언더레일 바로 위 (밑면 = 지판 윗면 + 30 언더레일 아래 여유), 보강목은 그 밑면에 딱, 마이다 밑단 = 지판 윗면 + 3.
- 키큰장 가운데 단 (W 600 · 레일 500) — 오픈: 선반 552 × 490 · 마이다 559 × 95 / 여닫이 15T: 선반 543 × 490 · 마이다 550 × 95 · 추가 목대 530 × 100 (내경 570 − 목대 15).

#### 냉장고 설치 스펙

**높이 자동계산:**
```
상부장H  = min(400, 전체H - 냉장고H - TOP_GAP(15) - MOLDING_H)
모듈본체H = 전체H - MOLDING_H - 상부장H - PEDESTAL_H(60)
중간장H  = floor(모듈본체H × 0.55)
하부장H  = floor(모듈본체H - 중간장H)
```
> 냉장고는 바닥에서 시작 (좌대 영역 무관)

**브랜드별 여유공간:**

| 브랜드/타입 | 좌우 간격(sideGap) | 유닛 간 간격(betweenGap) |
|------------|-------------------|----------------------|
| LG 빌트인 (Fit&Max) | 4mm | 8mm |
| LG 빌트인 (Built-in) | 22mm | 11mm |
| LG 프리스탠딩 | 50mm | 0mm |
| Samsung Bespoke | 12mm | 10mm |
| Samsung Infinite | 5mm | 10mm |
| Samsung 프리스탠딩 | 50mm | 0mm |

**냉장고 총너비 계산:**
```
냉장고W = sideGap×2 + Σ(unit.w) + (unitCount-1) × betweenGap
```

**주요 모델 치수 (72개 모델 중 대표):**

| 모델 | W(mm) | H(mm) | D(mm) |
|------|-------|-------|-------|
| LG 단독 300L | 595 | 1780 | 680 |
| LG 단독 500L | 700 | 1850 | 730 |
| LG 단독 600L | 700 | 1920 | 730 |
| LG 빌트인 냉장+1도어 | 1568 | 1860 | 698 |
| LG 프리스탠딩 양문 | 913 | 1790 | 738 |
| SS Bespoke 1도어 | 595 | 1853 | 688 |
| SS Bespoke 4도어 | 912 | 1853 | 688 |
| SS Infinite 1도어 | 595 | 1855 | 688 |
| SS 양문형 RS84 | 912 | 1825 | 738 |
| SS 김치 스탠드 4도어 | 595 | 1530 | 688 |

---

### 3-4. 신발장 · 화장대 · 수납장 · 창고장 (shoerack · vanity · storage · warehouse) — B3

> 코드 위치: `extractors.js` `BOM_SIMPLE_CATEGORY_RULES` + `MaterialExtractor.extractSimpleBox`. 부재표 정본: `simple-categories.md` §6.
> 골든: `test-utils/bom-golden/{shoerack,vanity,storage,warehouse}.golden.json` (`__tests__/bom-golden-simple.test.js`).

네 카테고리는 싱크대와 같은 범용 워크스페이스(상부 + 하부 + 키큰장)를 쓰므로 **§3-1 상부장·하부장 표와 `sink.md` §5.1 키큰장 단 표를 그대로 탄다.**
추출기는 하나이고 카테고리 차이는 상수뿐이다:

| categoryId | 하부 깊이 폴백 (`mod.d` → `item.d` → 이 값) | 선반 기본 개수 (`shelfCount` 없을 때) |
|------------|------|------|
| shoerack 신발장 | 350 | 플래너 신발장 분배 180~350 (`planner-engine.js calcDefaultShelves`) — 705 → 2, 2190 → 11 |
| vanity 화장대 | 500 | 싱크 규칙 상부 2 · 하부 1 · 키큰장 1 |
| storage 수납장 | 400 | 싱크 규칙 |
| warehouse 창고장 | 450 | 싱크 규칙 |
| tvcabinet TV장 | 400 (2026-10-20 사장님 확정) | 수납장 준용 [확인 필요] |

싱크대와 다른 점 — 깊이 폴백(550 고정이 아니다), `shelfCount`·`doorCount` 를 존중(없으면 폴백 + `[확인 필요]` 비고: 도어 `round(W/450)` 은 붙박이장 준용),
서랍 상자를 레일 길이로 환산(측판 = 레일 − 60 · 밑판 = 측판 + 9; D550 이면 싱크와 같은 440·449), 상판·코너 마감·개수대·쿡탑·후드 없음.
철물(경첩·손잡이·브라켓)은 자재 행과 같은 함수(`bomSimpleHingeDoorsOf` · `bomSimpleShelfQtyOf`)로 센다. 빌린 규칙 목록은 `simple-categories.md` §6.5.

---

## 4. 하드웨어 산출 규칙

> 코드 위치: `detaildesign.html` HardwareExtractor 클래스, `docs/design-rules/common.md`

### 4-1. 경첩

| 도어 높이 | 경첩 수 | 보링 위치 |
|-----------|---------|----------|
| ≤900mm | 2구 | [110, H-110] |
| ≤1600mm | 3구 | [110, H/2, H-110] |
| >1600mm | 4구 | [110, H/3, H×2/3, H-110] |

여기서 H 는 **재단 도어 높이** — 자재 행(`MaterialExtractor`)이 낸 도어 h 와 같아야 한다. 몸통 H 가 아니다.
`HardwareExtractor.extractHinges` 가 모듈 종류별로 같은 식을 쓴다 (`agent/bom-followups`, 시험 `__tests__/bom-followups.test.js`):

| 모듈 | 도어 높이 H | 근거 |
|------|------|------|
| 상부장 (`pos:'upper'`) | 몸통 H + 내림(`upperDoorOverlap`, 기본 15) | §3-1 상부장 |
| 하부장 (`pos:'lower'`) | 몸통 H − 30 (목찬넬 틈) | §3-1 하부장 |
| 키큰장 단 (싱크 하부 라인 `type:'tall'`, `sink.md` §5.1) | 목찬넬 단(하부단·통짜 + 목찬넬 손잡이) H − 30 / 푸쉬 단(중간·상부단, 또는 푸쉬 손잡이) H − 4 — `extractors.js bomTallTierDoorH`, 자재 행과 같은 함수 | `sink.md` §5.1 |
| 붙박이·냉장고장 (`pos` 없음) | 몸통 H 그대로 (예전과 같다) | §3-2 · §3-3 |

> 예전엔 키큰장 단도 `pos:'lower'` 라 H−30 으로 셈해, 푸쉬 단(H−4)에서 몸통 H 905~930 · 1605~1630 구간의 경첩이 도어마다 하나 빠지고
> 보링 위치가 26mm 어긋났다. 문턱이 그대로라도 **도어 높이의 출처**가 자재 행과 같아야 한다.

### 4-2. 서랍레일

| 규칙 | 값 |
|------|----|
| 규격 | 300 · 350 · 400 · 450 · 500 (2026-12-07 대표님 「300레일이 최소임」 — 250 뺌, 깊이가 모자라도 서랍은 300 으로 넣고 경고) |
| 선택 | **모듈 깊이 − 50 이하의 최대 규격** (D550 → 500, D500 → 450, D450 → 400). 예전 깊이 구간표(≤350→350, ≤450→450, 그외 500)는 폐기 |
| 볼레일 두께 | 14 (한쪽) — 앞뒷판 가로에서 ×2 를 뺀다 |
| 언더레일 | 앞뒷판 가로 −12, 측판 길이 = 레일 − 10 |

- 수량: **서랍 단수만큼** (SET). 2026-09-15 이전엔 모듈당 1 세트로 나갔다. 서랍장 위 칸도 서랍이면(2026-10-24, `drawerLayout:'all'`) 위 칸도 한 단이다 — 박스 수 = 레일 수. 키큰장은 맨 아래 단 서랍만 센다(2026-10-24, `sink.md` §5.1) — 중간 · 상부 단 서랍은 박스가 없어 레일도 없다.
- 종류: `mod.drawerRail` — `under` **댐핑 언더레일**(기본, 박스 아래 30 · 위 10 여유) / `ball` **댐핑 볼레일**(아래 10 · 위 10).
  여유는 박스 크기 선택에 쓴다 (`sink.md` 하부장 · 서랍장, 정본 `js/detaildesign/bom-drawer-rules.js`).

> 수량: 붙박이장은 모듈 `drawerCount` SET, 단순 카테고리(§3-4)도 서랍장마다 `drawerCount` SET (깊이는 자재 행과 같은 폴백 `bomSimpleDepthOf`).
> 싱크대는 서랍장 모듈당 1 SET 로 과소다 — 골든에 묶여 있어 그대로 두고 계획 B2 에서 고친다.

### 4-3. 기타 하드웨어

| 항목 | 규칙 |
|------|------|
| 핸들 | 도어 수량 = 핸들 수량 (단순 카테고리는 자재 도어 행과 같은 함수 `bomSimpleHingeDoorsOf` 로 센다 — doorCount 폴백·서랍장 아래 여닫이 포함) |
| 다리발 | W≤600→4개, W≤900→6개, W>900→8개 (`extractLegs` 실제 문턱). 싱크대 + 단순 카테고리(§3-4) 의 하부장. 키큰장 단은 뺀다(좌대 — sink.md §5). 2026-10-24 부터 싱크대도 같다 (예전엔 골든에 묶여 옛 셈(단 포함)이 남아 있었다) |
| 선반 브래킷 | 선반당 4개 (Φ5mm 핀 타입) |
| 도어 댐퍼 | 도어당 2개 |

---

## 5. 설비 항목 (싱크대 전용)

| 설비 | 주요 속성 |
|------|----------|
| 싱크볼 | 타입, 너비 |
| 수전 | 타입 |
| 쿡탑 | 너비, H=60mm, D=520mm |
| 레인지후드 | 너비, H=300mm, D=350mm |

---

## 6. 부속 항목

| 부품 | 자재 | 규칙 |
|------|------|------|
| 걸레받이 | PVC | 전체 너비 × 다리발 높이 |
| 상부몰딩 | PVC | 전체 너비 × 몰딩 높이 |

> 조절다리는 다리발과 같은 품목이다 — 따로 세지 않는다 (2026-10-13 거래명세서 확인, `hardware.md` §5).

---

## 7. 출력 포맷

### CSV

```
모듈,부품,자재,두께,가로,세로,수량,엣지,비고
상부장-수납600,측판,PB,15,295,720,2,4면,sakuri(15mm→3mm)
상부장-수납600,도어,MDF,18,296,740,2,4면,
```

### CNC

```
품목,자재,두께,가로,세로,수량,엣지L,엣지R,엣지T,엣지B
측판,PB,15,295,720,2,1,1,1,1
도어,MDF,18,296,740,2,1,1,1,1
```

엣지 매핑 (`toCNC()` 실제 출력 — 2026-09 코드 대조로 정정):
- `4면` → L=1, R=1, T=1, B=1
- `3면` → L=1, R=0, T=1, B=1 (측판: 앞 + 위·아래, 뒤 없음. B1 에서 가지가 추가됐다 — 그 전엔 0,0,0,0 으로 나갔다)
- `1면(전)`·`1면(장)` → L=1 (코드는 전면을 L 로 본다. 이전 판 문서의 "B=1" 은 오기)
- `2면(장)`·`2면(가로)` → `w > h` 면 L=1, R=1 / 아니면 T=1, B=1
- `-` → 없음

> 위 1면·2면 열은 옛 관례를 그대로 둔 것이다. 기하로 보면 `w > h` 인 판의 긴 변은 T/B 인데 코드는 L/R 을 찍고,
> `2면(가로)` 도 `2면(장)` 과 같이 처리된다. CNC 기종·파일 관례를 확인하기 전엔 바꾸지 않는다 [확인 필요].
> 길이·요약은 아래 §7-2 의 `edges` 를 쓴다 — 그쪽은 기하 정의다.

### 7-1. 부재 식별자 `partId` · `slot` (B1, `bom_payload.materials[]` 행에 추가)

`MaterialExtractor.add()` 가 내는 **모든** 자재 행에 붙는다. 기존 필드는 그대로다 (불변조건 I4).

```
partId = `${itemIdx}-${moduleId}-${partKey}-${n}`     예: 0-l2-drawer#0-0, 1-w1-body:side-1, 3-corner-blind-lower-blindfin#0-0
```

| 조각 | 뜻 |
|------|-----|
| `itemIdx` | `design.items` 의 순번 (BOM 이 없는 품목도 센다 — 문서·플래너와 같은 번호) |
| `moduleId` | `mod.id` (플래너/상세설계 모듈 id). 없으면 `${pos\|type}-${idx}`. 품목 단위 마감재(EP) 행은 `ep`. id 에 `-` 가 들어갈 수 있으므로 partId 를 쪼개 읽지 않는다 |
| `partKey` | 부재 종류의 안정된 키. 같은 종류가 한 모듈에 여럿이면 `#k` (0부터) |
| `n` | 같은 (품목, 모듈, partKey) 되풀이 순번 — 보통 0. 붙박이 short/shelf 의 상·하부장 측판이 여기서 갈린다 |

`partKey` 는 플래너 디테일 모델(`js/planner/planner-finish.js` `plannerFinishPartKeyOf`)과 **같은 이름**을 쓴다.
부재 이름 → 키·슬롯 표는 `extractors.js` `BOM_PART_DEFS` 가 정본이다 (표에 없는 이름은 `part:<이름>` 폴백으로 떨어지며 시험이 막는다).

| 슬롯 | partKey | 부재 |
|------|---------|------|
| `door` | `door#k` | 도어 |
| `drawerFront` | `drawer#k` | 서랍도어 |
| `body` | `body:side` `body:top` `body:bottom` `shelf#k` `body:band#k` `body:brace#k` `body:batten-front/side` `drawerbox:fb/side/brace` `innerdrawer:*` | 측판(좌·우 한 행) · 천판 · 지판 · 선반 · 밴드 · 처짐방지 · 경첩목대 · 서랍 상자 · 내부서랍 |
| `back` | `back` `drawerbox:bottom` | 뒷판(우라 3T, 2026-10-18) · 서랍밑판(우라 3T, 2026-10-13) — 칠하지 않는다 |
| `handle` | `channel:front` `channel:back` | 목찬넬(전면·지면) |
| `finishing` | `molding` `molding:left/right[-pad]` `molding:corner1/2` `filler:left/right/corner1/2` `ep:left/right` `blind#k` `blindfin#k` | 상몰딩 · 좌우 몰딩·덧대 · 휠라 · EP · 멍가림판/멍판 EP · 멍판 마감재 |
| `kick` | `kick` `pedestal:fb/side/brace` | 걸레받이 · 좌대 |
| `top` | `top` | 상판 (P1-3 — 품목 단위 `ep` 한 장, `partId 0-ep-top-0`. 품목당 한 장은 결정 사항(2026-09-15)이라 런 번호가 붙지 않는다. 마감 코드는 디테일 `top` 슬롯 > `specs.topColor` 의 `TOP-*`; `edgeCode` 는 없다) |

BOM 행은 수량으로 묶여 있어(측판 qty 2 = 좌+우) 한 행이 플래너 부재 여럿을 대표한다. 디테일 모델의 부재 단위 지정이 행에 닿도록
`extractors.js` `bomFinishCandidates` 가 후보를 늘어놓는다: `body:side ← body:left/right`, `door#k ← door#k-0/1`(양문),
플래너 셀 모듈 `planner-X-i ← X 의 door#i · drawer#i · drawer#bi · X 의 모듈 지정`. 같은 단계면 앞선 후보가 이긴다.

### 7-2. 엣지밴딩 길이 (B1)

문자열 `edge` 는 그대로 두고 아래를 더한다. 변은 **기하**로 정한다 — `L/R` 은 세로(`h`) 변, `T/B` 는 가로(`w`) 변.

| 필드 | 값 |
|------|-----|
| `edges` | `{L,R,T,B}` 불리언. `4면` 전부 · `3면` 긴 변 하나 + 짧은 변 둘(측판 앞·위·아래) · `2면(장)` 긴 변 둘 · `2면(가로)` T·B · `1면(전)`/`1면(장)` 긴 변 하나(전면) · `-` 없음. 세로가 길면(`h > w`) 긴 변은 L/R, 아니면 T/B |
| `edgeLen` | 장당 mm = Σ 붙이는 변의 치수 (`L/R → h`, `T/B → w`) |
| `edgeT` | 밴드 두께: 도어·서랍도어(`door`/`drawerFront`) **1.0**, 나머지 **0.6** (§2) |
| `edgeCode` | 밴드 마감: `door`/`drawerFront`/`finishing` 은 그 행의 `finishCode` (비면 `null`), 몸통·바닥·손잡이는 `null` |
| `extract().edgeBanding` | `{ '1': mm, '0.6': mm }` = 두께별 Σ `edgeLen × qty`. `summary` 안이 아니라 형제 키다 — `ai-design-report.js`·워커가 `summary` 값을 전부 자재 그룹으로 순회하기 때문 |

`1면(전)` 을 "긴 변 하나" 로 보는 것은 근사다 — 좌대 측처럼 짧은 변이 앞인 부재는 길이가 조금 과하다 [확인 필요].

### 7-3. 재단 배치 `cutPlan` (B4, `design_snapshots.cut_plan_payload`)

`js/detaildesign/nesting-engine.js` `NestingEngine.plan(materials, opts)` 의 출력이다. CNC 탭(`ai-design-report.js`)이 그리는 것과
스냅샷 동결 시 `workflow-client.js` 가 POST 본문 `cutPlan` 으로 싣는 것이 **같은 함수·같은 입력**이라 같은 값이다.
같은 `materials` 와 같은 옵션이면 입력 순서와 무관하게 같은 JSON 이 나온다(결정적). 알고리즘·옵션은 `docs/02-design/features/nesting-engine.md`.
옵션 없이 부르면 아래 모양 그대로다. 재단 방식(`opts.strategy`) · 색(`opts.colorOf`)을 주면 그 아래 「재단 방식 · 색으로 붙는 칸」이 더 붙는다 (간편 플래너가 그렇게 부른다 — 2026-11-17).

```
cutPlan = {
  version: 1,
  sheetSize: {w, h},          // 기본 원판 (data-constants SHEET_W/H = 1220×2440)
  kerf: 4, trim: 10,          // 톱날 · 네 변 가장자리 트림(mm)
  sheets: [ {                 // 낱장 — 겹침 재단(stack)도 한 장씩 늘어놓는다
    no,                       // 1부터, 전체 고유
    material, thickness, partClass,   // partClass ∈ 본체 | 도어 | 뒷판 (원판을 섞지 않는 그룹) — 뒷판은 5T 미만만, 5T 이상 뒷판은 본체 (2026-11-05)
    size: {w, h}, trim,
    layout: { no, stack, index, dir, rotated },   // 같은 그룹에서 같은 layout.no = 같은 배치를 stack 장 겹침. dir ∈ H(가로→세로) | V
    strips: [ { no, offset, size, used, remain } ],  // 1차 재단 스트립 (H: offset=y·size=높이, V: offset=x·size=너비)
    parts: [ { partId, part, w, h, x, y, rot, grain, strip, edge?, itemLabel?, fromRemainder? } ],
    usedArea, yield           // Σ w×h / (size.w×size.h)
  } ],
  offcuts: [ { sheetNo, kind, x, y, w, h, free } ],  // kind ∈ strip | sheet. free = 잘려 남은 쪽 치수. 60mm 이상만
  groups:  [ { key, material, thickness, partClass, sheetSize, sheetCount, firstSheetNo, needed, placed } ],
  smallParts:  [ { partId, part, material, thickness, partClass, w, h, qty, itemLabel } ],  // 한 변 ≤ 70 — 원판에 놓지 않는다
  // opts.small 이 있을 때만 (2026-11-19 소부품 더하기 · 빼기): smallMode: 'place' | 'stock' — 이때 smallParts 는 [] (소부품도 원판에 놓는다),
  //   stock 이면 bandStock: { width, length, material, thickness, kerf, groups: [ { material, thickness, color?, strips, parts: [ { partId, part, w, h, qty, itemLabel?, edge? } ],
  //                        cuts: [ { no, used, pieces: [ { partId: "<row>#k", part, len } ] } ] } ] }  — 재고 밴드 본마다 자를 조각 (summary.bandStrips · bandParts)
  unallocated: [ { material, thickness, partClass, w, h, qty, parts, partIds } ],           // 원판보다 큰 부재 등
  skipped:     [ { partId, part, material, thickness, w, h, qty, reason } ],                 // 배치 안 함 — reason 'outsourced-top' = 석재 상판 (상판 업체 발주, 2026-11-05)
  summary: { sheetsByMaterial: {'PB_15': n}, sheetCount, totalYield, partsTotal, partsPlaced, smallCount, unallocatedCount, skippedCount }
}
```

| 필드 | 뜻 |
|------|-----|
| `parts[].partId` | `${자재 행 partId}#${k}`, k = 0..qty-1 — 수량을 낱개로 전개한 식별자. 행 partId 자체에 `#`(`door#0`) 이 있으므로 **마지막 `#숫자`** 만 뗀다 (`NestingEngine.basePartId`). partId 가 없는 옛 행은 `row-<index>` |
| `parts[].w, h` | 부재 자체 치수 — BOM 행 그대로 |
| `parts[].rot` | true 면 눕혀 놓았다: 원판 위 발자국은 `h × w`. 결 부재(`grain !== 'none'`)와 회전 금지 자재(무늬목·우드·결 PET)는 항상 false |
| `parts[].x, y` | 원판 좌상단 기준 절대 mm — 트림만큼 밀려 시작한다 (기본 10) |
| `parts[].strip` | 속한 1차 재단 스트립 번호 (1부터) |
| `parts[].fromRemainder` | 스트립 1차 배치가 끝난 뒤 남는 자리에 넣은 더 작은 부재 |
| `offcuts[].free` | 스트립 잔여는 스트립 방향(H 면 w), 원판 잔여는 스트립을 쌓는 방향(H 면 h). 60~70 = 자투리(밴드), 70 초과 = 잔재(소부품 추출·재활용) |

**재단 방식 · 색으로 붙는 칸** (2026-11-17 사장님 「재단은 총 3가지 중 선택」 — `version` 은 1 그대로, 위 칸은 바뀌지 않는다):

| 칸 | 언제 | 뜻 |
|------|------|-----|
| `strategy` · `summary.strategy` | `opts.strategy` | `standard`(표준) · `material`(부재 최적화) · `cuts`(최소 재단) |
| `sheets[].cuts` | `opts.strategy` | 그 원판의 배치를 자르는 횟수. 겹친 원판(같은 `layout.no`)은 같은 값 — 한 번에 자른다 |
| `groups[].cutCount` · `layoutCount` | `opts.strategy` | 그 묶음의 자르는 횟수(배치마다 한 번) · 배치 종류 수 |
| `groups[].standard {sheetCount, cutCount}` | `opts.strategy` | 그 묶음을 표준으로 놓았을 때의 원판 수 · 자르는 횟수 (어느 방식으로 불러도 같은 값) |
| `groups[].searched` | `opts.strategy` | 만들어 본 후보 배치 수 |
| `summary.cutCount` · `layoutCount` | `opts.strategy` | 묶음 합 |
| `sheets[].unusedArea` | `opts.strategy` | 그 원판에서 부재가 놓이지 않은 넓이 (mm² 정수) = `size.w × size.h − usedArea`. 가장자리 트림 · 톱날 몫까지 든 값이다 — `yield` 의 나머지. `offcuts[]`(60mm 이상 네모)의 넓이 합이 아니다 |
| `groups[].unusedArea` · `summary.unusedArea` | `opts.strategy` | 그 묶음 · 전체 원판의 `unusedArea` 합 |
| `sheets[].color` · `groups[].color` · `smallParts[].color` · `unallocated[].color` | `opts.colorOf` | 그 판의 색 이름 (없으면 빈 글). 색이 다르면 다른 묶음이다 — `groups[].key` 는 `자재\|두께\|구분\|색` |
| `summary.sheetsByColor [{material, thickness, color, sheetCount}]` | `opts.colorOf` | 자재 · 두께 · 색마다 원판 수 (구분은 합친다) |

- **자르는 횟수** (2026-11-17 사장님 「겹쳐 자르면 한 번, 여백 재단은 빼고」): 배치 하나마다 `스트립 수 + Σ(스트립의 조각 수 − 1) + Σ(스트립마다 fromRemainder 조각의 서로 다른 폭 수)`. 앞 두 항은 CNC 탭 셈(`ai-design-report.js sheetCutCount`)과 같고, 셋째 항이 「더 좁은 부재를 한 번 더 켜는」 수다. 겹친 원판은 배치 하나로 한 번, 가장자리 트림 재단은 세지 않는다. `NestingEngine.cutCount(sheet)` 가 같은 셈을 낸 원판에서 다시 센다.
- **`summary.sheetsByMaterial` 의 키는 색이 있어도 `자재_두께` 그대로다** — 재고(`workers/workflow-api/src/stock-needs.js boardNeeds`) · 견적(`quote-sheet.js doorSheets`) · 생산 부하(`production/workload.js`)가 이 키를 `_` 로 잘라 읽는다. 색별 장수는 `sheetsByColor` 에서 읽는다.
- **묶음 안 원판은 꽉 찬 것부터 낸다** (2026-11-19 사장님 「앞 장부터 꽉」 — `opts.strategy` 가 있을 때): `sheets[].no` · `layout.no` 가 놓인 넓이가 큰 차례이고 겹친 원판은 붙어 있다. 남는 넓이는 묶음의 마지막 원판에 모인다. 고르는 기준은 `docs/02-design/features/nesting-engine.md` §3-1.
- **재단기 파일 `cutPlan.cnc`** (2026-11-19 — 간편 플래너가 CNC 파일(.qk)을 만들 때의 이름 · 재단기 화면 값을 같이 실어 보낸다. 엔진은 만들지 않는다):
  `{ files: [{ name, sheetNos: [원장 번호…], count, length, width, lead }], problems: [{ sheetNo, reason }] }`. `length` = 재단기 화면의 「길이」(먼저 나누는 변) · `width` = 「넓이」 · `lead` = 「선재단」.
  워커는 모양만 본다 (이름 꼴 `NN-자재두께[-구분]-x장수.qk` · 있는 원장 · 원장은 한 파일에만 · 길이 · 넓이 = 그 원장의 두 변). 있으면 `content_hash` 에 넣는다 (`cutDigestOf`).
  작업지시서 재단 꾸러미가 원장 머리에 파일 이름 · 길이 × 넓이 · 선재단을 적고, 길이가 원장의 세로 변이면 그림 · 표를 가로 · 세로를 맞바꿔 재단기 화면대로 놓는다 (`templates/work-order.js screenSheetOf` — 그림 묶음 판이 있는 문서만).
- **가공 구분 `design.processing`** (2026-11-19 사장님 「외주, 내수가공 선택할 수 있게 도어는 외주를 기본값으로 나머지는 내수가공을 기본값으로」): `{ door, body, back }` 값은 `in`(사내 재단) · `out`(외주). 간편 플래너가 기본(도어재 out · 몸통 in · 뒷판 in)과 다를 때만 설계에 싣는다 — 없는 칸은 기본값이고 지시서는 예전과 같다.
  배치는 바뀌지 않는다 (원장 수 · 금액 셈은 그대로) — 작업지시서가 판을 어디로 보내는지만 바뀐다 (`work-order-data.js rowRouteOf`): 사내 재단(재단 지시서 원장 · 재단 차례 라벨 · 엣지 합계) · 도어재 발주 · 재단 외주 목록 · 상판 업체.
  도어재를 내수로 하면 도어재와 밥솥장 · 홈카페장 · 오픈장 MDF 18T 상자(도어와 같은 도어재)가 사내 재단으로 온다.
- 색으로 나뉜 묶음이 자재 · 두께 · 구분이 같으면 `layout.no` 를 이어 매긴다 — 그 셋 + 번호로 겹침을 묶는 곳(CNC 탭 · 작업지시서)이 색을 섞지 않는다.

워커(`workers/workflow-api/src/snapshots.js` `validateCutPlan`)는 배치를 **다시 계산하지 않고** 검증만 한다: `version === 1`, 시트 `no` 고유·`size` 양수·`material` 비지 않음,
모든 `partId` 의 기본 partId 가 `bom.materials` 에 있고 행별 배치 개수 ≤ `qty`, `rot` 을 반영한 발자국이 원판 안, 같은 시트에서 겹침 없음.
통과하면 `cut_plan_payload` 에 그대로, `sheet_count = sheets.length` 로 저장한다 (`database/workflow-cut-plan.sql`). `cutPlan` 이 없으면 둘 다 NULL.
`content_hash` 는 design+bom 만으로 계산하므로 배치는 rev 판정에 영향이 없다 — 같은 BOM 이면 같은 배치가 나온다.
**재단 방식이 실린 배치(`cutPlan.strategy`)는 예외다** — 같은 BOM 에서도 방식에 따라 배치가 달라지고 그 배치로 재단 꾸러미가 나가므로, 워커는 방식 · 원판(번호 · 자재 · 두께 · 색 · 크기) · 조각(partId · 자리 · 치수 · 눕힘)을 `content_hash` 에 넣는다 (`workers/workflow-api/src/util/hash.js cutDigestOf`). 재단 방식만 바꿔 다시 보내도 새 rev 다. 엔진의 고르는 기준이 바뀌어 같은 BOM · 같은 방식의 배치가 달라진 경우도 같다 — 다시 보내면 새 rev 다. 수율 · 자르는 횟수 같은 셈값은 넣지 않는다. `strategy` 는 짧은 이름 꼴(`^[a-z0-9][a-z0-9_-]{0,39}$`)만 받는다 — 어떤 방식이 있는지는 엔진이 안다.

### 7-3b. 모듈 키 · 경첩 보링 (B4, 2026-10-13 — 작업지시서 PR 4)

필드 추가만 (I4). 기준 다이제스트는 `test-utils/bom-golden/base-b0.digest.json` 의 `strippedKeys`·`strippedHardwareKeys`.

| 행 | 필드 | 값 |
|---|---|---|
| 자재 | `moduleKey` | `${itemIdx}-${moduleId}` — partId 의 앞부분. partId 는 쪼개 읽지 않으므로 따로 싣는다 |
| 자재 | `zone` | (2026-12-02 사장님 「휠라, EP, 쫄 등도 상부, 하부로 구분해야 함」) 그 행이 선 자리의 도어 색 묶음 — `'upper'` (상부장 · 후드) · `'lower'` (하부 · 키큰 · 냉장고장 · 붙박이장) · `null` (자리 없음). planner-finish 묶음 규칙 그대로(`bomFinishSectionGroup`), 품목 단위 행은 그 줄(도면 마감재는 `area`). 색 코드가 아니다 — 플래너가 상부장 · 하부장 도어 색을 고를 때 쓴다 |
| 철물 (경첩·쇼바·리프트업·슬라이딩·레일) | `module` · `moduleKey` | 모듈 이름 · 자재와 같은 규칙의 키 (모듈 id 가 없으면 키 없음) |
| 경첩 | `boring` | 컵 위치 배열 (도어 상단 기준 mm) — 비고의 `(보링: …)` 와 같은 값 |
| 경첩 (플랩) | `boringSide` | `'top'` — 천판 쪽, 도어 폭 변을 따라 보링 |

**서랍장 전면은 전부 "마이다" — 보링하지 않는다** (2026-10-18 사장님): 하부 라인의 서랍장 모듈(`isDrawer`, 싱크·단순 카테고리)은
맨 위 칸 전면까지 경첩을 내지 않는다 (`bomIsMaidaModule`). 자재 행(도어·서랍도어)은 그대로이고, 도어재 발주서에 "마이다 — 보링 없음".
붙박이장 외부 서랍 위 긴 도어는 마이다가 아니다 (경첩 있음).
2026-10-25: 위 도어 + 아래 서랍이 두 몸통이 되어 서랍 전면 행이 `…-서랍모듈` 로 갈린다 — 작업지시서(`isMaidaRow`)는 같은 모듈에
서랍도어가 있고 **경첩 철물이 없는** 도어 행도 마이다로 본다 (붙박이장 긴 도어는 경첩이 있어 빠진다).

**경첩은 자재 도어 행과 같은 높이로 센다** (같은 변경에서 고친 값): 붙박이장 통은 `bomWardrobeDoorOf`(좌대 + 몸통 − 20 − 외부 서랍 350×단수, 수 없으면 round(W/450)),
냉장고장은 `bomFridgeDoorOf`(키큰장·홈카페장·상부장 H + 20, 하부장 H − 30). 컵 간격이 100 미만이면 비고에 `[확인 필요]`.

### 7-4. 작업지시서 v2 가 읽는 것 (B5, `workers/workflow-api`)

문서는 `docs/02-design/features/work-order-v2.md`. 작업지시서는 위 필드를 이렇게 쓴다 — BOM 쪽에서 이름을 바꾸면 문서가 깨진다.

| 문서 섹션 | 읽는 필드 |
|---|---|
| ② 모듈별 키팅 · ⑧ 라벨 | `materials[].partId slot finishCode edges edgeT edge itemLabel module part material thickness w h qty note`. 라벨 id 는 `partId#k` (k = 0..qty−1) — §7-3 의 `parts[].partId` 와 같다. partId 없는 옛 행은 `row-<index>` |
| ③ 시트별 재단표 | `cutPlan.sheets[].{no material thickness partClass size trim layout parts[].{partId part w h x y rot} yield}` · `offcuts` · `smallParts` · `unallocated` · `summary.sheetsByMaterial totalYield` · `kerf trim` |
| ⑩ 도어재 발주서의 경첩 컵 | 경첩 행 **`boring[]`** (B4, 도어 상단 기준 mm) — 없으면 `note` = `${mod.name} (보링: 110, 358, 606)` 를 파싱. 플랩은 `boringSide: 'top'` (도어 폭 변). 도어 행 매칭은 **`moduleKey` 가 양쪽에 있으면 키로**, 없으면 `itemLabel` + `module` 라벨에서 `#n `·`상부장-/하부장-`·`(단)` 을 뗀 이름 = `mod.name`. 비고의 `[확인 필요] 도어 H … — 컵 간격 …` 은 발주서에 그대로 보인다 |
| ② 키팅의 철물 | 철물 행 `module`·`moduleKey` (B4 — 경첩·플랩 쇼바·리프트업·슬라이딩·레일). 키가 있으면 같은 `moduleKey` 의 자재 묶음에 붙는다 |
| ⑦ rev 차이 | `partId` 로 맞춰 `w h thickness qty finishCode material` 비교 |
| ① 스와치 | `finishCode` 고유값 → `materials.code` (`color_name color_hex vendor_code series finish tone`) — §2-1 정본 |

### 7-5. 사전 오류 검사 `BomPreflight.check` (2026-10-18, ArchiWood REA 1번)

`js/detaildesign/bom-preflight.js`. 동결(`workflow-client.js createSnapshot`) 직전에 위 자재 행·철물 행·`cutPlan` 이 **서로 맞는지**만 본다.
규칙 숫자를 새로 두지 않는다 — 원판 초과는 `NestingEngine.plan` 의 `unallocated`, 컵 간격 문턱은 `extractors.js BOM_HINGE_MIN_GAP`.
오류가 있으면 동결 전에 확인을 받고, 경고는 상태줄·콘솔에 남긴다. 시험 `__tests__/bom-preflight.test.js` (표준 픽스처 9종은 오류·경고 0).

| code | 수준 | 뜻 |
|---|---|---|
| `dim-invalid` | 오류 | w·h·thickness·qty 가 양수가 아님 |
| `dup-partid` | 오류 | partId 가 두 행 이상 |
| `oversize` | 오류 | 원판에 못 놓는 몸통·뒷판·도어·서랍도어 (`slot` 기준) |
| `hinge-no-door` | 오류 | 경첩·쇼바·리프트업·슬라이딩 행의 `moduleKey` 에 도어 행이 없음 |
| `hinge-out-of-door` | 오류 | `boring[]` 컵이 ≤0 또는 ≥ 도어 높이 (플랩 `boringSide:'top'` 은 폭) |
| `body-incomplete` | 경고 | 측판이 있는데 지판·뒷판 없음 / 도어가 있는데 측판 없음 |
| `door-no-hinge` | 경고 | 도어 모듈에 여는 철물이 없음 — 서랍도어가 있는 모듈(마이다)은 뺀다 |
| `hinge-gap` | 경고 | 컵 간격 < `BOM_HINGE_MIN_GAP` |
| `door-edge` | 경고 | 도어·서랍도어 `edges` 가 4면이 아님 |
| `long-part` · `small-part` · `unkeyed` | 안내 | 원판보다 긴 상판·걸레받이·몰딩 / 소부품(재단 배치 제외) / `moduleKey` 없는 옛 행이라 대조 생략 |

---

## 8. 핵심 공식 요약

```
내부 폭 (PB)  = W - (15 × 2) = W - 30       // 천판/지판/선반 (본체 PB 15T)
내부 폭 (MDF) = W - (18 × 2) = W - 36       // 홈카페장 등 MDF 18T 본체
천판/지판 깊이 = D - 18                      // sakuri 감소 (15mm 측판에 3mm 홈)
선반 깊이      = D - 34                      // sakuri(18) + 여유(16)
뒷판 크기     = (W - 20) × (H - 1)          // 사쿠리 있음: sakuri홈 끼움 (좌우 10mm씩)
             = (W - 1)  × (H - 1)          // 사쿠리 없음: 측판 뒤 덮음 (2026-10-19, bomBackPanelSize)
도어 폭       = W / doorCount - 4            // 4mm 간격
원판 소요     = (총면적 × 1.15) / (1220 × 2440)  // 15% 로스율
엣지밴딩 (도어) = Σ(도어 둘레 × doorCount)    // 1mm, mm 단위
엣지밴딩 (본체) = Σ(본체 둘레)               // 0.6mm, mm 단위
bodyH (붙박이) = 전체H - 좌대H - 상몰딩H
```

---

## 9. MCP 서버 BOM 규칙 설정 (bom-rules.json)

```json
{
  "materials": {
    "sheet_size": [1220, 2440],
    "body": "15T PB",
    "door": "18T MDF",
    "back_panel": "3T MDF (우라)",
    "edge_band_door": "1mm",
    "edge_band_body": "0.6mm",
    "countertop_door": "18mm",
    "countertop_stone": "12mm, 50mm"
  },
  "construction": {
    "side_panel_qty": 2,
    "bottom_panel_qty": 1,
    "band_qty": 2,
    "band_width": 50,
    "back_panel_qty": 1,
    "back_panel_clearance": 1,
    "door_gap": 4,
    "shelf_depth_reduction": 20
  },
  "upper_cabinet": {
    "depth_ratio": 0.55,
    "top_panel": true
  },
  "hardware": {
    "hinges_per_door": 2,
    "hinge_type": "soft-close",
    "slide_type": "soft-close"
  },
  "wardrobe": {
    "unit_width_min": 750,
    "unit_width_max": 1050,
    "allow_half_units": true,
    "shelf_per_section": 1
  }
}
```

---

## 10. BOM 타입 정의 (TypeScript)

```typescript
type BomPartCategory =
  | 'panel'      // 도어, 측판, 선반
  | 'board'      // 천판, 지판, 뒷판
  | 'hardware'   // 경첩, 레일, 핸들
  | 'countertop' // 상판
  | 'equipment'  // 싱크, 쿡탑, 후드
  | 'accessory'  // 몰딩, 다리발, 필러
  | 'finish';    // 엣지밴딩

interface BomItem {
  id: string;
  part_category: BomPartCategory;
  name: string;
  material: string;
  width_mm: number;
  height_mm: number;
  depth_mm: number;
  quantity: number;
  unit: string;           // "ea" | "mm" | "set"
  cabinet_ref?: string;   // "lower_0", "upper_2"
  notes?: string;
}

interface BomSummary {
  total_items: number;
  total_panels: number;
  total_hardware: number;
  total_equipment: number;
  categories: Record<BomPartCategory, number>;
  sheet_estimate?: number; // 1220×2440 원판 소요 매수
}
```
