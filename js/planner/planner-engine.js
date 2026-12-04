// ============================================================
// P2: 플래너 계산 엔진 — planner-engine.js
//
// mockup-structure.html 인라인에 있던 **순수 계산 로직**만 옮겼다.
// 판단 기준은 딱 하나 — DOM 도 모듈 전역 상태(modules/structures/three)도
// 건드리지 않고, 인자만 보고 답을 내는가.
//
// 그래서 남겨둔 것들:
//   autoCalcForSet         showToast·getStructure·snapshotAutoCalc·persistPlannerState 호출
//   redistributeNonFixedWidths  showToast 호출
//   buildSets              모듈 전역 `modules` 를 클로저로 읽는다
//   buildPlannerPayload    같은 이유
// 이들은 상태를 인자로 받도록 바꾸는 별도 단계가 필요하다. 여기서 같이 하면
// "옮기기" 와 "설계 바꾸기" 가 한 diff 에 섞여 골든이 왜 바뀌었는지 못 읽는다.
//
// ⚠ mockup-shell.html 에는 싣지 않는다. 배치 단계는 이 중 **아무것도 쓰지 않는다**
//   (실측 0건). 공통이 아니라 구조 단계 전용이라서 planner-scope/view/sections 와
//   성격이 다르다 — planner-assets.test.js 가 이 구분을 강제한다.
//
// ⚠ 클래식 스크립트라 전역 렉시컬 스코프를 공유한다. 여기 최상위 이름을
//   HTML 인라인이 다시 선언하면 SyntaxError 로 **인라인 전체가 죽는다**(흰 화면).
// ============================================================

// W9-90: 마스터 규칙 (Supabase design_rules source=master-onedrive-2026-05 와 동기)
const MASTER_RULES = {
  DOOR_GAP: 4,                  // 도어 가로 갭 (장W - 4)
  // W12-7: 상부장 도어는 장H 보다 15 길고, 그 15 가 몸통 **아래로** 내려와
  // 도어 내림 손잡이가 된다 (design_rules 싱크상부장도어H, 2026-08-27 20→15).
  SINK_UPPER_DOOR_H_PLUS:  15,  // 싱크 상부장 도어 H = 장H + 15
  SINK_LOWER_DOOR_H_MINUS: 30,  // 싱크 하부장 도어 H = 장H - 30 (다리발 위)
  SINK_LEG: 150,                // 싱크 하부장 다리발 H (또는 120)
  // W9-113: 다리발 mesh 표준 (OBJ undermodule_sink_base.obj 측정)
  LEG_SIZE: 42,                 // 다리발 가로/세로 단면
  LEG_INSET: 25,                // 모듈 코너에서 안쪽 offset
  // W9-115: 상몰딩 (crown molding) — 상부장 상단 마감
  CROWN_MOLDING_SINK: 60,       // 싱크 상부장 상몰딩 H
  CROWN_MOLDING_FRIDGE: 50,     // 냉장고 상부장 상몰딩
  // P11: 붙박이장 상몰딩 — js/detaildesign/data-constants.js DEFAULT_SPECS.wardrobeMoldingH(20).
  //   예전 15 는 호출처가 없는 죽은 값이었다. 20 이 실제 품목이 갖고 태어나는 값이다.
  //   (docs/design-rules/wardrobe.md §1 도 20. 60 미만이라 BOM 상몰딩 부재는 안 나온다.)
  CROWN_MOLDING_WARDROBE: 20,   // 붙박이장 상몰딩
  // W9-117: 목찬넬 (channel handle) — 마스터 자재추출규칙
  CHANNEL_FRONT_W: 52,          // 전면판 높이 (design_rules 목찬넬전면 52 × effectiveW)
  CHANNEL_BACK_W: 40,           // 지면판 폭   (design_rules 목찬넬지면 40 × effectiveW)
  CHANNEL_DEPTH: 12,            // 목찬넬 매립 깊이 (도어 안쪽)
  // W12-5: 하부장 목찬넬 따내기 — 측판·칸막이 상단 전면 모서리를 도려낸다.
  // 도려낸 자리를 ㄴ자로 채운다: 지면판(40 × 18T)이 바닥에 깔리고 그 위에
  // 전면판(52 × 18T)이 얹힌다. 18 + 52 = 70 이 따내기 높이와 정확히 맞는다.
  // 처짐방지목이 목찬넬일 때 70 짧아지는 것(sink.md bandH = H-36-70)과 같은 70이다.
  CHANNEL_BOARD_T: 18,          // 목찬넬 부재 두께 (18T MDF)
  CHANNEL_NOTCH_H: 70,          // 따내기 높이 = CHANNEL_BOARD_T + CHANNEL_FRONT_W
  CHANNEL_NOTCH_D: 40,          // 따내기 깊이 = CHANNEL_BACK_W (지면판 폭)
  // 2026-10-19 사장님: 뒷판(우라 MDF 3T) 크기는 측판 사쿠리가 정한다 — BOM extractors.js bomBackPanelSize 와 같다.
  //   사쿠리 있음 (W − 20) × (H − 1) 홈 끼움 · 없음 (W − 1) × (H − 1) 측판 뒤 덮음
  BACK_PANEL_T: 3,
  BACK_SAKURI_W_MINUS: 20,
  BACK_FLAT_W_MINUS: 1,
  BACK_H_MINUS: 1,
  SAKURI_GROOVE_FROM_BACK: 15,  // 사쿠리 홈 = 측판 뒤끝에서 15 들어간 자리 (천지판 D − 18 = 15 + 뒷판 3)
  SINK_LOWER_H: 870,            // 싱크 하부장 표준 H (다리발 150 포함)
  SINK_UPPER_H: 720,            // 싱크 상부장 표준 H
  SINK_UPPER_D: 295,            // 싱크 상부장 표준 D
  SINK_LOWER_D: 600,            // 싱크 하부장 표준 D
  FRIDGE_UPPER_H_MAX: 400,      // 냉장고 상부장 H 최대
  FRIDGE_D: 550,                // 냉장고장 표준 D
  FRIDGE_NICHE_W: 900,          // W9-99: 표준 니치 폭 (LG/삼성/인피니트)
  FRIDGE_NICHE_W_TOL: 50,       // W9-99: 니치 허용 오차 ±50mm
  // 아래 둘은 js/detaildesign/data-constants.js 와 ui-fridge-el.js 가 정본이다.
  // 플래너에서 그 파일들을 읽지 않아 값을 옮겨 적었다 — 바뀌면 같이 고쳐야 한다.
  FRIDGE_TOP_GAP: 15,           // 냉장고 상단 간격 (FRIDGE_RULES.TOP_GAP)
  MIDDLE_BODY_RATIO: 0.55,      // 중간장이 차지하는 몸통 비율 (ui-fridge-el.js: moduleBodyH * 0.55)
  SHELF_SPACE_MIN: 300,         // 선반 분배 공간 최소 (일반)
  SHELF_SPACE_MAX: 450,         // 선반 분배 공간 최대 (일반)
  SHELF_SPACE_MIN_SHOE: 150,    // 선반 분배 공간 최소 (신발장) — 2026-10-13 사장님 150~300 (예전 180~350)
  SHELF_SPACE_MAX_SHOE: 300,    // 선반 분배 공간 최대 (신발장) — BOM extractors.js BOM_SIMPLE_CATEGORY_RULES.shoerack 과 같다
  DOOR_W_MIN: 350,              // 도어 W 최소
  DOOR_W_MAX: 600,              // 도어 W 최대
  DOOR_W_TARGET: 450,           // 도어 W 목표
  // 처짐방지목은 BOM 규칙(sink.md 부재표 · extractors.js `bomBraceQtyOf`)과 같은 값을 쓴다.
  //   폭 문턱을 넘는 모듈에만 70 × (H − 2T) **한 장**을 모듈 중앙에 (2026-09-19 사장님 확정).
  //   목찬넬이면 따내기 70 만큼 짧다. 문턱 미만이면 부재가 아예 없다 — 문턱은 장수가 아니라
  //   들어가느냐 마느냐의 조건이다 (예전엔 이상이면 2장·미만이면 1장이라 단문에도 한 장이 나갔다).
  SINK_BAND_W_MIN_UPPER: 700,   // 상부장 W ≥ 700 → 처짐방지목 1장 (extractors.js BOM_BRACE_W_MIN_UPPER)
  SINK_BAND_W_MIN_LOWER: 800,   // 하부장·키큰장 단 W ≥ 800 → 1장 (BOM_BRACE_W_MIN_LOWER)
  // W9-101 은 OBJ 측정 60 을 썼는데 마스터·BOM 은 70 이다 — 원장이 두 값을 나란히 놓자 60 이 3D 만의 값이었다.
  BAND_BRACE_W: 60,             // 처짐방지목 폭 (assembly-rules CARCASS.BRACE_W — 2026-11-20 사장님 「항상 60」, 70 → 60)
  BAND_BRACE_THICK: 15,         // 처짐방지목 두께 (15T PB 동일)
  // W9-95: 가전 X 정밀 분할 + 먹장 자동
  BLANK_THRESHOLD: 350,         // 세그먼트 W < 350 → 'blank' 자동 (도어 최소와 동일)
  // W9-96: distributeModules 잔여 최적화 (calc-utils.ts 포팅)
  MIN_REMAINDER: 5,             // 최소 잔여 (mm)
  MAX_REMAINDER: 10,            // 최대 잔여 (gap > 10 면 후보 거부)
  // W12-73: **조립 여유** — 모듈 하나당 1mm.
  //   모듈을 서로 결합하면 실제 길이가 조금씩 늘어난다. 그래서 모듈 수만큼은
  //   짧게 잘라도 자리가 채워진다. 이 여유 안이면 잔여를 **나눠 붙이지 않는다** —
  //   붙이면 도어 하나만 커져 라인의 도어가 어긋난다.
  //   예) 모듈 4개 → 4mm 까지는 그대로 두고 도어를 전부 같은 폭으로 유지한다.
  JOINT_SLACK_PER_MODULE: 1,
  // W12-49: 코너(멍장) — docs/design-rules/corner.md §3.
  //   정본은 js/detaildesign/data-constants.js 지만 플래너는 그 파일을 로드하지 않는다.
  //   값이 갈라지면 같은 코너를 화면과 BOM 이 다르게 계산한다 — 바뀌면 같이 고쳐야 한다.
  CORNER_DRIP: 10,              // 물끊기 여유 (§3.3)
  CORNER_WALL_GAP: 50,          // 멍장 측판 ↔ 코너 벽 여유 (§3.4) — 기본값. 사람이 코너마다 바꿀 수 있다 (deriveCornerArea wallGap)
  CORNER_MOLDING: 60,           // 코너 접합부 몰딩 기본값 (§3.3) — **자리**다
  // W12-61/72: 그 마감재의 **재단 폭**. 자리(60)와 다르다.
  //   마감재는 멍가림판 3T MDF 를 **덮고** 붙으므로 접착면을 더 물어야 한다.
  //     150 = 겹침 90 + 자리 60      (W12-72: 100 → 150, 겹침 40 → 90)
  //   공식(멍 W)에는 여전히 60 만 들어간다 — 150 은 BOM 재단과 화면 표현에만 쓴다.
  //   여기를 공식에 섞으면 멍장 폭이 늘어나 원장이 깨진다.
  CORNER_FINISH_PART_W: 150,    // 멍판 마감재 재단 폭 (§3.3)
  // 2026-10-26 사장님: 멍가림판은 **3T** (예전 2.7T). data-constants.js CORNER_BLIND_COVER_T 와 같은 값.
  CORNER_BLIND_COVER_T: 3,      // 멍가림판 MDF 두께 (§3.5)
  CORNER_BLIND_EP_T: 18,        // 키큰장 멍판 EP 두께 (§3.9) — 가림판 대신 EP 한 장
  CORNER_FINISH_T: 18,          // 멍판 마감재(휠라 · 몰딩) 두께 — 멍가림판 위에 포개진다 (§3.5.1)
  // W12-68: 상부 배치 공간의 **기본** 깊이. 멍 폭은 이제 실제 배치 공간 깊이로 재므로
  //   규칙이 아니라 기본값이다 — 플래너 상부 사각형 기본 h 와 같은 320, 그리고 배치
  //   공간 개념이 없는 레거시가 상부에 쓰는 값이다 (§3.6).
  CORNER_UPPER_MODULE: 320,     // 상부 배치 공간 기본 깊이 (몸통295+도어18 → 관례 320)
  CORNER_EP_W: 20,              // 멍장 라인 반대쪽 끝 EP (§3.4 예시)
  // W12-54: 멍장 도어 경첩을 달 목대. 멍 폭에 들어가고 BOM 부재로도 나간다.
  //   인접 라인 시작 offset(§3.7)에는 붙지 않는다 — 멍장 도어용이기 때문이다.
  CORNER_HINGE_BATTEN_T: 15,    // 목대 두께 15T — 멍 폭에 더해진다
  // 2026-09-13: 목대는 ㄱ자다 (data-constants.js 가 정본, 여기는 3D 표현용 사본 — 바뀌면 같이).
  //   앞다리 60(정면과 나란히, 멍판 뒤) + 옆다리 60(도어 쪽 끝, 깊이 방향), 모두 15T.
  //   앞선에서 15 + 60 = 75 만 들어간다 — 몸통 깊이 전체를 가로지르는 칸막이가 아니다.
  //   선반은 그만큼 짧다. 멍장 하나에 한 벌 — 상부장도 같다.
  CORNER_HINGE_BATTEN_LEG: 60,
  CORNER_HINGE_BATTEN_DEPTH: 75,
  // 2026-09-13: 상부장 기본 선반 2개 — 내경(몸통 H − 2T)에서 선반 두께(n·T)를 뺀 높이를 3등분.
  //   data-constants.js UPPER_SHELF_COUNT · BODY_THICKNESS_DEFAULT 가 정본 (플래너는 그 파일을 안 읽는다).
  UPPER_SHELF_COUNT: 2,
  BODY_T: 15,
  // W12-54: 배치 공간 깊이 분해에서 도어가 차지하는 자리. **자재는 18T 그대로**이고
  //   (DOOR_T) 여기 20 은 시공 갭을 포함한 자리다 — 발주 치수가 아니다.
  //   배치 공간 깊이 = 물끊기 + 도어 자리 + 몸통 + 여유(뒤).  700 = 10 + 20 + 550 + 120
  DOOR_SEAT_D: 20,
  // 2026-12-04 대표님 「도어는 18T + 5(도어와 모듈의 틈)」 — 도어 뒷면 ↔ 몸통 앞선 (assembly-rules CARCASS.DOOR_FRONT_GAP 와 같은 값).
  //   몸통 깊이 셈(위 DOOR_SEAT_D)은 그대로 두고, 모듈을 도어 앞면으로 줄 기준면에 맞춘다 (cornerFrontAir).
  DOOR_FRONT_GAP: 5,
  // 2026-12-04 대표님 「모듈 깊이가 배치 도형 깊이보다 깊으면 배치 도형 깊이에서 10의 단위로 빼서 도어 + 틈 + 몸통 깊이가
  //   배치도형 깊이보다 10 여유 있게」 (확인 페이지 ㄱ 「나」 — 상판 있는 줄은 물끊기 10 과 따로): 모듈이 기준면 뒤 자리에 안 들어가면
  //   몸통을 10 씩 줄여 뒤 여유(벽 → 몸통 뒷면)가 10 이상이 되게 한다 (frontSeatOf).
  SEAT_TRIM_STEP: 10,
  SEAT_BACK_MIN: 10,
  // 2026-10-20 사장님 확정: 냉장고 위 상부장 몸통 깊이 = 좌우 EP 깊이 − 25, 싱크대 상부장처럼 벽에 건다
  FRIDGE_UPPER_EP_MINUS: 25,
  // 2026-10-20 사장님: 냉장고 자리(장 안쪽) 폭 = 냉장고 폭 + 양옆 설치 여유 + **전체 여유 6** (fridgeNicheWidthsOf — 냉장고 수로 등분)
  FRIDGE_NICHE_EXTRA: 6,
  // 플래너 전용 — 레거시엔 없다. 라인이 선언돼 있지 않아 코너를 좌표로 찾기 때문에,
  // 사람이 손으로 그린 사각형의 어긋남을 얼마까지 코너로 볼지 정해야 한다.
  CORNER_TOUCH_TOL: 20,         // 두 배치 공간이 이 안쪽으로 만나면 코너로 본다
  // W12-72: 코너에서 **모듈끼리 맞닿게** 하기 위해 배치 공간 밖으로 나갈 수 있는 한계.
  //   배치 공간은 상판 기준이라 서로 겹치지 않게 그린다. 그런데 몸통은 앞선에서
  //   물끊기+도어 자리만큼 물러나 앉으므로(seatModuleDepth), 상판끼리 맞닿아도
  //   **몸통은 그만큼 뜬다**. 코너에서는 그 틈이 그대로 벌어진 자리로 보인다.
  //   상판은 그대로 두고 몸통만 앞으로 내밀어 붙인다 — 그 한계가 20 이다.
  CORNER_AREA_OVERRUN: 20,
  // 도어 자재 두께. 위 DOOR_SEAT_D(20) 는 시공 갭을 포함한 **자리**이고
  // 이건 실제 판 두께다 — 둘의 차이가 앞선 공기층에 들어간다 (cornerFrontAir).
  DOOR_T: 18,
};

// W9-115: 상몰딩 H — 섹션별. 선반 계산(autoCalcModule)과 3D 렌더 양쪽이 쓴다.
//   P11: wardrobe 도 배치 섹션이 됐다 (planner-sections.js 헤더 주석).
function getMoldingH(section) {
  if (section === 'upper') return MASTER_RULES.CROWN_MOLDING_SINK;         // 싱크 상부장 60
  if (section === 'fridge') return MASTER_RULES.CROWN_MOLDING_FRIDGE;      // 냉장고 50
  if (section === 'wardrobe') return MASTER_RULES.CROWN_MOLDING_WARDROBE;  // 붙박이장 20
  return 0;
}

// 구조가 지정한 높이 부위를 우선하고, 없으면 마스터 상수로 떨어진다.
//   구조 단계 UI 는 예전부터 s.legH / s.moldingH 를 편집하게 해뒀는데 계산·렌더가
//   상수를 직접 읽어 그 값이 아무 데도 닿지 않았다. 두 함수가 그 길을 잇는다.
function effectiveLegH(s) {
  const v = parseFloat(s && s.legH);
  return Number.isFinite(v) && v >= 0 ? v : MASTER_RULES.SINK_LEG;
}
function effectiveMoldingH(section, s) {
  const v = parseFloat(s && s.moldingH);
  return Number.isFinite(v) && v >= 0 ? v : getMoldingH(section);
}

/** 이 라인이 인정받는 조립 여유 (모듈 수 × 1mm) */
function jointSlack(moduleCount) {
  return Math.max(0, Number(moduleCount) || 0) * MASTER_RULES.JOINT_SLACK_PER_MODULE;
}

/**
 * 잔여를 **도어가 어긋나지 않게** 나눈다 (W12-73).
 *
 * 예전엔 `per = floor(gap/모듈수)` 를 모든 모듈에 더하고 나머지를 마지막에 몰았다.
 * 두 가지가 틀렸다.
 *   ① 모듈 단위로 더하면 양문 모듈(도어 2장)의 도어가 단문 모듈보다 작아진다.
 *   ② 나머지를 마지막에 몰면 도어 하나만 커진다.
 * 도어 단위로 나누고, 남는 것은 **조립 여유**로 그냥 둔다.
 *
 * @param {number} gap        채워야 할 잔여
 * @param {number[]} doorsPer  모듈별 도어 장수 (예: [2,2,1])
 * @param {number} [extra=0]   이 분배 밖에서 같은 라인에 서는 모듈 수 (멍장·고정 모듈).
 *                             그것들도 결합면을 가지므로 여유를 함께 낸다.
 * @returns {{add:number[], slack:number, perDoor:number}}
 *          add   모듈별로 더할 폭 (도어 폭은 모두 같은 값만큼 커진다)
 *          slack 남겨 두는 조립 여유
 */
function spreadGapEqually(gap, doorsPer, extra) {
  const doors = (doorsPer || []).map((n) => Math.max(1, Number(n) || 1));
  const n = doors.length;
  const add = doors.map(() => 0);
  const g = Math.max(0, Number(gap) || 0);
  if (!n || !g) return { add, slack: g, perDoor: 0 };
  const doorCount = doors.reduce((a, b) => a + b, 0);
  const perDoor = Math.floor(g / doorCount);          // 모든 도어가 **같이** 커진다
  let left = g - perDoor * doorCount;                 // 0 ≤ left < doorCount
  for (let i = 0; i < n; i++) add[i] = perDoor * doors[i];
  // 조립 여유를 넘는 만큼만 마지막 모듈이 흡수한다. 그 안이면 도어를 건드리지 않는다.
  const absorb = Math.max(0, left - jointSlack(n + Math.max(0, Number(extra) || 0)));
  if (absorb > 0) { add[n - 1] += absorb; left -= absorb; }
  return { add, slack: left, perDoor };
}

function calcDoorCount(W) {
  if (W <= 600)  return 1;
  if (W <= 1000) return 2;
  if (W <= 1400) return 3;
  if (W <= 1800) return 4;
  if (W <= 2200) return 5;
  return Math.max(1, Math.round(W / MASTER_RULES.DOOR_W_TARGET));
}

// W9-96: distributeModules — planner-vite/src/lib/calc-utils.ts 의 TS 알고리즘 vanilla 포팅
//   3가지 후보 (10단위 내림 / 짝수 내림 / 균등) 우선순위 정렬 + 잔여 0~10mm 최적화 + 2D 페어링
//   반환: { doorWidth, doorCount, modules: [{ w, is2D }], gap }

function distributeModules(totalSpace) {
  if (totalSpace < 100) return { modules: [], doorWidth: 0, doorCount: 0, gap: 0 };
  const DOOR_TARGET = MASTER_RULES.DOOR_W_TARGET;
  const DOOR_MAX = MASTER_RULES.DOOR_W_MAX;
  const DOOR_MIN = MASTER_RULES.DOOR_W_MIN;
  const MAX_REM = MASTER_RULES.MAX_REMAINDER;
  const minCount = Math.max(1, Math.ceil(totalSpace / DOOR_MAX));
  const baseCount = Math.round(totalSpace / DOOR_TARGET);
  const maxDoorCount = Math.floor(totalSpace / DOOR_MIN);
  const maxCount = Math.min(maxDoorCount, Math.max(baseCount + 3, minCount + 5));
  const allResults = [];
  for (let count = minCount; count <= maxCount; count++) {
    // 균등 분배 후보
    const evenWidth = Math.floor(totalSpace / count);
    const evenGap = totalSpace - evenWidth * count;
    if (evenWidth >= DOOR_MIN && evenWidth <= DOOR_MAX && evenGap >= 0 && evenGap <= MAX_REM) {
      allResults.push({ doorCount: count, doorWidth: evenWidth, gap: evenGap, targetDiff: Math.abs(evenWidth - DOOR_TARGET) });
    }
    // 10단위 내림 후보
    const floorWidth = Math.floor(totalSpace / count / 10) * 10;
    if (floorWidth >= DOOR_MIN && floorWidth <= DOOR_MAX) {
      const floorGap = totalSpace - floorWidth * count;
      if (floorGap >= 0 && floorGap <= MAX_REM) {
        allResults.push({ doorCount: count, doorWidth: floorWidth, gap: floorGap, targetDiff: Math.abs(floorWidth - DOOR_TARGET) });
      }
    }
    // 짝수 내림 후보
    const evenFloor = Math.floor(totalSpace / count / 2) * 2;
    if (evenFloor >= DOOR_MIN && evenFloor <= DOOR_MAX && evenFloor !== floorWidth) {
      const eg = totalSpace - evenFloor * count;
      if (eg >= 0 && eg <= MAX_REM) {
        allResults.push({ doorCount: count, doorWidth: evenFloor, gap: eg, targetDiff: Math.abs(evenFloor - DOOR_TARGET) });
      }
    }
  }
  // 정렬: 목표 450 근접 → 잔여 작은 순 → 도어 수 적은 순
  //   2026-10-27 사장님 "2072 … 도어가 5개, 몸통 2통 반이 맞다" → 목표 450 에 가까운 쪽 우선.
  //   W12-73 은 조립 여유(모듈 수 × 1mm) 안 후보를 먼저 봐서 빈 폭 2064 · 2069 · 2074 … 가 도어 4장(516 · 517 · 518)이 됐다.
  //   이제 2064 → 도어 5장 412. 잔여 처리는 W12-73 그대로다 (spreadGapEqually — 조립 여유 안이면 두고, 넘는 만큼만 마지막 모듈이 먹는다:
  //   2064 는 잔여 4 = 여유 3 + 마지막 모듈 1).
  allResults.sort((a, b) => {
    if (a.targetDiff !== b.targetDiff) return a.targetDiff - b.targetDiff;
    if (a.gap !== b.gap) return a.gap - b.gap;
    return a.doorCount - b.doorCount;
  });
  const best = allResults.length > 0 ? allResults[0] : null;
  if (!best) {
    // 후보 없음 → fallback 단순 calcDoorCount
    const n = calcDoorCount(totalSpace);
    const w = Math.floor(totalSpace / n);
    return { modules: Array(n).fill(0).map(() => ({ w, is2D: false, doors: 1 })), doorWidth: w, doorCount: n, gap: totalSpace - w * n };
  }
  // 2D 페어링: quotient = floor(N/2) 모듈은 폭 w*2, 1D 도어 2개
  const { doorCount, doorWidth, gap } = best;
  const quotient = Math.floor(doorCount / 2);
  const remainder = doorCount % 2;
  const modules = [];
  for (let i = 0; i < quotient; i++) modules.push({ w: doorWidth * 2, is2D: true, doors: 2 });
  if (remainder > 0) modules.push({ w: doorWidth, is2D: false, doors: 1 });
  return { modules, doorWidth, doorCount, gap };
}

// W9-90: 선반 — 마스터 규칙 (분배공간 300~450, 신발장 180~350) 안 최대 갯수
// ── 코너 (멍장) 정면 부재 배치 ───────────────────────────────
//
// W12-66/67: 멍 구간의 **정면**에서 보이는 것 — 칸이 아니라 겹침이다.
//
//   벽 쪽 0 ─────────────────────────────── 도어 쪽 zoneW
//   [ 멍가림판 3T (EP 면 18T)     0 .. zoneW−15 ]         ← 목대 앞에서 끝난다
//                  [ 마감재 18T   zoneW−115 .. zoneW−15 ]  ← 멍판 위 · 이어서 바로 도어
//   (목대 15 는 zoneW−15 .. zoneW 에 **모듈 안쪽**에 서는 구조재 — 도어가 그 위를 덮는다)
//
// 마감재 100 중 벽 쪽 40 은 옆(트리밍된) 라인의 측판 + 도어 뒤에 숨고, 60 만 보인다.
// 그래서 마감재를 그릴 때 40 을 "멍판 위 겹침" 이라 부르지 않는다 — 가려지는 것이다.
// 예전엔 [멍][마감재][도어] 나란한 칸으로 넣어 멍판이 85 짧고 마감재가 옆에 따로 섰다.
// 2D·3D·테스트가 이 함수 하나에서 좌표를 받는다.
//
// @param {number} zoneW   멍 폭 (목대 15 포함)
// @param {object} [o]
// @param {boolean} [o.ep=false]  키큰장 — 멍판이 EP 18T 이고 마감재는 없다
// @returns {{cover:[number,number], finish:([number,number]|null), doorFrom:number, coverT:number}}
/**
 * 배치 공간 **앞선**에서 **도어 앞면**까지의 거리.
 *
 * 2026-12-04 대표님 (앞선 맞춤): 「상판이 있다면 앞선의 기준이 되고 … 상판이 없다면 배치 깊이에서 앞선을 기준으로 도어 ·
 *   오픈장 · 홈카페 등이 딱 맞게」 · 「앞선에서 비움 상판있음 33, 상판없음 23 · 도어는 18T + 5(도어와 모듈의 틈)」.
 *   모듈은 도어 앞면을 기준면에 맞춰 앞에 붙고 남는 깊이는 뒤로 간다 — 몸통 깊이 셈(물끊기 10 + 도어 자리 20, seat)은 그대로.
 *     상판 있는 줄  도어 앞면 = 앞선 − 물끊기 10
 *     상판 없는 줄  도어 앞면 = 앞선
 *   예전(W12-72)엔 몸통이 앞선에서 30 물러나고 도어가 몸통에 붙어 늘 12 였다 (10 + 20 − 18).
 *
 * 코너에서 옆 라인의 끝판이 이 라인의 **도어 면**에 닿으려면 그만큼 더 와야 한다.
 * @param {object} [o]
 * @param {boolean} [o.hasTop=true]  주인 라인에 상판이 있는가 (상부장 · 상판 없는 품목은 false)
 */
function cornerFrontAir(o) {
  const R = MASTER_RULES;
  return o && o.hasTop === false ? 0 : R.CORNER_DRIP;
}

/**
 * 배치 공간 **앞선**에서 멍장 **멍판 앞면**(마감재 · 키큰장은 EP)까지의 거리 — 옆 라인 끝판이 닿는 면.
 * 2026-10-26 사장님 결정: 옆(트리밍된) 라인의 측판은 멍판 마감재(휠라 · 몰딩) **앞면에 닿는다**.
 *
 * 2026-12-04: 멍판 마감재 · 키큰장 멍판 EP 앞면 = 도어 앞면 (멍가림판 3T 는 도어 틈 5 안, 마감재 뒤 — bom-assembly).
 *   그래서 도어 면과 같다 (cornerFrontAir). 예전엔 마감재가 3 나와 9, EP 는 12 였다.
 * @param {object} [o]
 * @param {boolean} [o.ep=false]     주인이 키큰장 멍장 — 멍판이 EP 18T (앞면은 같다)
 * @param {boolean} [o.hasTop=true]  주인 라인에 상판이 있는가
 */
function cornerAdjAir(o) {
  return cornerFrontAir(o);
}

/**
 * 모듈 앞뒤 자리 — 2026-12-04 대표님 앞선 맞춤 (cornerFrontAir 머리말).
 *   도어 앞면 = 기준면 (상판 있는 줄 앞선 − 물끊기 10, 없는 줄 앞선). 도어 · 서랍 앞판 = 몸통 앞 + 틈 5 + 18T,
 *   오픈 상자 · 도어 없는 홈카페장도 같은 면 (몸통 + 23). 남는 깊이는 뒤로.
 *   안 들어가면(뒤 < 0) 몸통을 SEAT_TRIM_STEP(10) 씩 줄여 뒤 ≥ SEAT_BACK_MIN(10).
 * @param {object} p
 * @param {number} p.areaD   배치 깊이 (벽 → 앞선)
 * @param {number} p.bodyD   몸통 깊이 — 품목 · 섹션 규칙으로 셈한 값 (상한과 깊이 − 앞 자리 30 가운데 작은 것 등)
 * @param {boolean} [p.hasTop=true]  줄에 상판이 있는가
 * @param {boolean} [p.wallHung=false]  벽에 거는 장 (상부장 · 냉장고 위장) — 뒤 여유 0, 몸통 뒷면이 벽에 붙는다.
 *   2026-12-04 대표님 확인 페이지 답 「벽에 거는 모듈이면 뒤 여유 0으로」 · 「깊이가 배치 공간보다 튀어 나오게 설치 되면 안된다」:
 *   도어 앞면 = 몸통 + 23 (배치 앞선보다 들어갈 수 있다 — 상부 325 · 295 → 318). 앞면이 배치 깊이를 넘으면 몸통을 10 씩 줄인다.
 * @returns {{bodyD:number, back:number, face:number, trimmed:number}}  trimmed = 줄인 깊이 (0 이면 그대로)
 */
function frontSeatOf(p) {
  const R = MASTER_RULES;
  const areaD = Number(p && p.areaD) || 0;
  if (p && p.wallHung === true) {
    const front = R.DOOR_FRONT_GAP + R.DOOR_T;
    const b0 = Math.max(0, Number(p.bodyD) || 0);
    const over = b0 + front - areaD;
    const bd = over > 0 ? Math.max(0, b0 - Math.ceil(over / R.SEAT_TRIM_STEP) * R.SEAT_TRIM_STEP) : b0;
    return { bodyD: bd, back: 0, face: bd + front, trimmed: b0 - bd };
  }
  const face = areaD - cornerFrontAir({ hasTop: !(p && p.hasTop === false) });
  const body0 = Math.max(0, Number(p && p.bodyD) || 0);
  const back0 = face - (R.DOOR_FRONT_GAP + R.DOOR_T) - body0;
  const n = back0 < 0 ? Math.ceil((R.SEAT_BACK_MIN - back0) / R.SEAT_TRIM_STEP) : 0;
  const bodyD = Math.max(0, body0 - n * R.SEAT_TRIM_STEP);
  return { bodyD, back: face - (R.DOOR_FRONT_GAP + R.DOOR_T) - bodyD, face, trimmed: body0 - bodyD };
}

function blindFrontLayout(zoneW, o) {
  const R = MASTER_RULES;
  const z = Math.max(0, Number(zoneW) || 0);
  const coverEnd = Math.max(0, z - R.CORNER_HINGE_BATTEN_T);
  const ep = !!(o && o.ep);
  const finW = Math.min(R.CORNER_FINISH_PART_W, coverEnd);
  return {
    cover: [0, coverEnd],
    finish: ep || finW <= 0 ? null : [coverEnd - finW, coverEnd],
    doorFrom: coverEnd,            // 도어는 마감재 바로 다음부터 보인다 — 목대는 그 뒤에 숨는다
    coverT: ep ? R.CORNER_BLIND_EP_T : R.CORNER_BLIND_COVER_T,
  };
}

// ── 코너 (멍장) ──────────────────────────────────────────────
//
// W12-49: 멍장 파생 계산 — docs/design-rules/corner.md §3.3~§3.7.
//
// 이 계산의 정본은 `js/detaildesign/corner-engine.js` 의 `deriveCorner` 다.
// 두 함수는 **같은 입력에 같은 값을 내야 한다** (planner-corner-blind.test.js 가
// 대조한다). 여기 따로 두는 이유는 하나뿐이다 — 플래너는 detaildesign 의
// 스크립트를 로드하지 않는다.
//
// 다른 점은 입력의 모양이다. 레거시는 `item.specs` 의 **선언된 라인**
// (layoutShape:'L', secondaryW)을 읽고, 플래너에는 그런 선언이 없다.
// 사각형만 있다. 그래서 라인 대신 배치 공간의 W·D 를 받는다.
//
// @param {object} p
// @param {number} p.ownerW  멍장이 설 배치 공간의 폭
// @param {number} p.ownerD  같은 공간의 깊이 — 인접 공간이 밀려날 거리를 정한다
// @param {number} p.adjD    인접(가로지르는) 배치 공간의 깊이 — 멍의 크기를 정한다
// @param {boolean} [p.isUpper=false] 상부장 — `adjHasTops` 를 안 줄 때 "상판 없음" 으로 갈음한다.
//                                    W12-68 부터 **깊이 기준은 상·하부가 같다** (배치 공간 깊이).
// @param {boolean[]} [p.adjHasTops]      인접 라인마다 상판이 있는가 — 없으면 멍에서 물끊기를 빼지 않는다
//
// W12-65: 물끊기 10 은 **상판 끝에서 떨어지는 물** 여유다 (§3.3). 상판이 없는 라인엔 없다 —
//   상부장은 §3.6 이 이미 그렇게 했고, 키큰장(상몰딩만 있음)도 같다. 새 규칙이 아니라
//   같은 규칙의 정확한 적용이다. 기본값 true 는 하부장 = 예전 동작 그대로다.
// @param {number} [p.molding]  코너 몰딩 (기본 60)
// @param {number} [p.epW]      멍장 반대쪽 끝 EP (기본 20)
// @param {number} [p.minDoorW] 도어 최소폭 (기본 350)
// @param {number} [p.wallGap]    멍장 측판 ↔ 코너 벽 띄움 (기본 CORNER_WALL_GAP 50) — 2026-10-26 사장님 "띄움도 입력해서 설정"
// @param {number[]} [p.wallGaps] 코너마다 띄움 (adjDs 와 같은 차례). 주면 wallGap 보다 먼저다
//
// 띄움을 바꿔도 **벽 기준 가림 폭**(인접 깊이 − 물끊기 + 마감재 + 목대)은 그대로다 — 멍(카카스 안)이
//   띄움을 뺀 나머지라(§3.3, W12-69) 띄움 + 멍 = 가림 폭. 그래서 도어 폭은 바뀌지 않고 멍장 W 와 자리만 바뀐다.
//
// W12-54: `ownerD`·`adjD` 는 **배치 공간 깊이 = 상판 깊이**다. 평면도에서 위에서
//   내려다보면 상판이 제일 바깥이므로, 배치 단계에서 그리는 사각형이 곧 상판
//   외곽이다. 그 깊이는 이렇게 나뉜다:
//
//     배치 공간 깊이 = 물끊기 + 도어 자리 + 몸통 깊이 + 여유(뒤)
//              700  =     10 +       20 +      550 +      120
//
//   여유공간은 입력이 아니라 **남는 값**이다.
function deriveCornerArea(p) {
  const R = MASTER_RULES;
  const molding  = Number.isFinite(p.molding)  ? p.molding  : R.CORNER_MOLDING;
  const epW      = Number.isFinite(p.epW)      ? p.epW      : R.CORNER_EP_W;
  const minDoorW = Number.isFinite(p.minDoorW) ? p.minDoorW : R.DOOR_W_MIN;
  const ownerW = Number(p.ownerW) || 0;
  const warnings = [];

  // 한 배치 공간이 **두 코너의 주인**일 수 있다 (ㄷ자 가운데 다리). 그때는 양끝에서
  // 각각 멍이 빠지고 벽 여유도 둘이다. 코너가 하나면 배열 길이가 1일 뿐 식은 같다.
  const adjDs = Array.isArray(p.adjDs) ? p.adjDs : [Number(p.adjD) || 0];
  const n = Math.max(1, adjDs.length);
  // 상판 유무를 안 주면 `isUpper` 로 갈음한다 — 상부장엔 상판이 없다 (§3.6).
  const adjHasTops = Array.isArray(p.adjHasTops) ? p.adjHasTops : adjDs.map(() => !p.isUpper);
  const dripOf = (hasTop) => (hasTop === false ? 0 : R.CORNER_DRIP);

  // ① 멍 (blind zone) — §3.3 / §3.6
  //   목대 15T 는 멍장 도어 경첩을 달 자리다 (W12-54). 마감재 60 은 몰딩 **또는
  //   휠라** — 코너 마감 선택값이다. 상판 없는 라인은 물끊기를 빼지 않는다.
  //
  //   W12-68: 상·하부 **한 식**이다. 예전엔 상부만 관례값 320 을 썼는데, 이제
  //   상부도 **인접 배치 공간의 실제 깊이**로 잰다 — 사람이 그린 사각형이 기준이다.
  //
  //   W12-69: 멍은 **벽 코너에서** 재는 값인데(인접 라인이 벽에서부터 가린다),
  //   멍장 측판은 벽에서 50 이격해 선다(§3.4). 그래서 **카카스 안의 멍 구간**은
  //   그 50 만큼 짧다 — 여유가 멍 안에 포함된다.
  //
  //     벽 기준 가려지는 폭 = 인접 깊이 − 물끊기 + 마감재 + 목대   (하부 700 → 765)
  //     멍 (카카스 안)      = 그 값 − 벽 여유 50                  (→ 715)
  //
  //   예전엔 벽 기준 값을 카카스 안에 그대로 써서 50 을 더 가렸다.
  const batten = R.CORNER_HINGE_BATTEN_T;
  // 벽 띄움 — 코너마다 (기본 50, §3.4). 사람이 정한 값이 있으면 그 값 (2026-10-26).
  const gapOf = (v) => (Number.isFinite(v) && v >= 0 ? v : R.CORNER_WALL_GAP);
  const wallGaps = adjDs.map((_, i) => gapOf(Array.isArray(p.wallGaps) ? p.wallGaps[i] : p.wallGap));
  const gapSum = wallGaps.reduce((a, b) => a + b, 0);
  const blindZoneWs = adjDs.map((d, i) =>
    Math.max(0, (Number(d) || 0) - dripOf(adjHasTops[i]) + molding + batten - wallGaps[i]));
  const zoneSum = blindZoneWs.reduce((a, b) => a + b, 0);

  // ② 도어 균등 분배 — §3.4 라인 원장. 도어 폭은 라인 하나에 하나다.
  const doorAvail = ownerW - epW - gapSum - zoneSum;

  // 멍장마다 최소 도어 한 장씩 들어가는 최소 폭. 거부할 때 이 값을 안내한다.
  const minOwnerW = epW + gapSum + zoneSum + minDoorW * n;

  // 멍이 라인을 다 먹었다 — 멍장을 세울 자리가 없다.
  // 반쯤 세우면 도어 없는 장이 서고 원장도 안 맞는다. 아예 만들지 않는다.
  if (doorAvail <= 0) {
    return { ok: false, reason: 'no-room', corners: n, blindZoneWs, blindZoneW: blindZoneWs[0],
             wallGaps, doorAvail, minOwnerW, warnings };
  }

  let nDoors, doorW;
  if (doorAvail < minDoorW * n) {
    // 코너마다 도어 한 장씩도 최소폭에 못 미친다 — 경고를 남기고 균등하게 쪼갠다
    // (레거시는 코너가 하나뿐이라 nDoors=1 이었다. n=1 이면 같은 값이다.)
    nDoors = n;
    doorW = Math.max(0, Math.floor(doorAvail / n));
    warnings.push('도어 가용폭 ' + Math.round(doorAvail) + 'mm < 최소 '
      + minDoorW + 'mm × 코너 ' + n);
  } else {
    // 최소폭을 만족하는 **최대** 도어 수 (1200 / 350 → 3장 → 400)
    nDoors = Math.floor(doorAvail / minDoorW);
    doorW = Math.floor(doorAvail / nDoors);
  }
  const remainder = Math.max(0, doorAvail - doorW * nDoors);

  // ③ 멍장 W = 멍 + 도어 1장 (§3.4). 코너마다 도어를 한 장씩 갖는다.
  const blindWs = blindZoneWs.map((z) => z + doorW);

  // ④ 인접 공간이 코너에서 밀려 시작하는 거리 — §3.7.
  //    멍장 라인의 깊이만 보므로 코너가 둘이어도 값은 하나다.
  //    **목대는 안 붙는다** — 멍장 도어 경첩용이라 인접 공간이 시작하는 자리와
  //    무관하다 (W12-54 확정).
  // W12-67 (§3.7 개정): 인접(세컨더리) 라인의 첫 모듈은 벽 코너에서 **주인 라인의
  //   깊이**만큼만 물러난다 — 트리밍 기준 라인(주인)에만 벽 여유 50 이 있고 트리밍된
  //   라인엔 여유가 없다. 마감재 자리 60 은 주인 **정면**에 있는 것이라(멍 폭 안) 인접
  //   라인의 시작과 무관하고, 물끊기도 인접 축 방향엔 나올 자리가 없다.
  //   예전 `ownerD − 10 + 60` 은 트리밍된 배치에서 세컨더리 라인에 50 빈 띠를 남겼다.
  //   W12-68: 상부도 같은 식 — 주인 배치 공간의 실제 깊이다.
  const adjStartOffset = Number(p.ownerD) || 0;

  return {
    ok: true,
    corners: n,
    blindZoneWs, blindWs,
    // 코너가 하나인 쪽에서 읽기 쉽도록 첫 값을 그대로도 낸다
    blindZoneW: blindZoneWs[0], blindW: blindWs[0],
    wallGaps,
    doorAvail, nDoors, doorW, remainder,
    adjStartOffset, epW, minOwnerW,
    // 멍장들을 뺀 나머지 수납이 나눠 가질 폭
    restBudget: doorAvail - doorW * n,
    warnings,
  };
}

/**
 * W12-49: 멍장이 있는 배치 공간의 수납 분배 — **도어 우선**.
 *
 * 일반 `distributeModules` 는 폭을 보고 도어 수를 정한다. 멍장 라인에서는 그럴 수
 * 없다 — 라인 전체의 도어가 같은 폭이어야 하기 때문이다(§3.4). 그래서 폭이 아니라
 * **도어 장수**를 나눈다. 모듈 W 는 언제나 `도어 수 × doorW` 다.
 *
 * W12-73: 잔여는 **조립 여유**(모듈 수 × 1mm) 안이면 그대로 둔다. 마지막 모듈에
 * 몰면 그 모듈의 도어 하나만 커져 §3.4(라인 도어 균등)가 깨진다. 여유를 넘는
 * 만큼만 마지막이 흡수한다.
 */
function distributeByDoorW(budget, doorW, opt) {
  const total = Math.max(0, Number(budget) || 0);
  const w = Number(doorW) || 0;
  if (w <= 0 || total < w) return { modules: [], gap: total };
  let left = Math.floor(total / w);
  const mods = [];
  while (left > 0) {
    const take = left >= 2 ? 2 : 1;      // 양문 우선, 홀수면 마지막이 단문
    mods.push({ doors: take, w: take * w, is2D: take === 2 });
    left -= take;
  }
  const remainder = total - mods.reduce((s, m) => s + m.w, 0);
  // 도어 폭은 이미 라인 전체에 묶여 있다(§3.4) — 여기서 도어를 키우면 그 묶음이
  // 깨진다. 그래서 여유를 넘는 만큼만 마지막 모듈이 먹는다.
  // 멍장·고정 모듈도 같은 라인에서 결합된다 — 여유를 함께 낸다 (opt.extraModules).
  const extra = Math.max(0, Number(opt && opt.extraModules) || 0);
  const absorb = Math.max(0, remainder - jointSlack(mods.length + extra));
  if (absorb > 0) mods[mods.length - 1].w += absorb;
  // 잔여는 여기서 이미 처리했다. `gap` 을 0 이 아닌 값으로 돌려주면 호출부가
  // 한 번 더 나눠 붙여 **두 번 더해진다** (autoCalcArea 의 잔여 분배).
  return { modules: mods, gap: 0, remainder, slack: remainder - absorb };
}

/**
 * 2026-09-13: 내경 균등 분할 — 선반 두께를 뺀 높이를 (n+1) 등분한다. 상부장 기본 규칙.
 *   내경 = H − 2T (천판·지판 안쪽), 칸 높이 = (내경 − n·T) / (n+1)
 *   값은 3D·패널이 쓰는 **선반 중심** 높이(몸통 바닥 기준).
 * @param {number} H  몸통 높이
 * @param {number} n  선반 수
 * @param {number} [T] 판 두께 (기본 MASTER_RULES.BODY_T)
 */
/**
 * 키큰장 단 높이 — 단 하나하나를 따로 고르는 모듈(모듈 라이브러리 키큰장 단 TT-, 2026-11-04 사장님 「개별 모듈 형태 —
 *   하부장을 포함한 중간장, 상부장 형태의 수납장」 · 「키큰장 가운데 단 모양인데, 천판, 지판을 포함하여 결합되는 모듈」)이 쓰는 식.
 *
 * 세 단 (하부장 · 중간장 · 상부장, 아래 → 위) — mockup-structure.html tallTiers 의 보존 단 없는 경우와 같은 식:
 *   상부장 = min(FRIDGE_UPPER_H_MAX + 상몰딩, H), 몸통 = H − 상부장 − 좌대, 중간장 = floor(몸통 × MIDDLE_BODY_RATIO),
 *   하부장 = 좌대 + (몸통 − 중간장). 몸통이 나오지 않으면 (H − 상몰딩 − FRIDGE_UPPER_H_MAX − 좌대 ≤ 0) 아무 단도 세우지 않는다.
 * 두 단 (2026-11-04 사장님 「위 단이 가져감」 — 빠진 단 높이는 위 단이 가져간다):
 *   아래 단(하부장)은 세 단일 때 높이 그대로, 위 단 = H − 하부장 (상몰딩 포함). 하부장 + 중간장 이면 중간장이 맨 위 단이라
 *   상몰딩을 진다 (moldingH > 0 단 — sink.md §5.1 표의 상부장 단 규칙: 푸쉬 도어 · 상몰딩).
 * 좌대는 맨 아래 단, 상몰딩은 맨 위 단만 진다 (§5.1 heightParts).
 *
 * @param {number} H 쌓을 자리 높이 (상몰딩 포함)
 * @param {{moldingH:number, pedestalH:number, parts?:string[]}} o  parts = 쌓을 단 이름 (아래 → 위, 기본 세 단).
 *   하부장이 맨 아래에 있고 2~3 단이어야 한다 (차례는 하부장 · 중간장 · 상부장).
 * @returns {{part:string, H:number, baseY:number, pedestalH:number, moldingH:number}[]} 아래 → 위
 */
function tallTierSplitOf(H, o) {
  const ORDER = ['하부장', '중간장', '상부장'];
  const parts = (o && Array.isArray(o.parts)) ? o.parts : ORDER;
  const ok = parts.length >= 2 && parts.length <= 3 && parts[0] === '하부장'
    && parts.every((p, i) => ORDER.indexOf(p) >= 0 && (i === 0 || ORDER.indexOf(p) > ORDER.indexOf(parts[i - 1])));
  if (!ok) throw new TypeError(`키큰장 단은 하부장부터 2~3 단입니다: ${JSON.stringify(parts)}`);
  const molding = Math.max(0, Number(o && o.moldingH) || 0);
  const pedestal = Math.max(0, Number(o && o.pedestalH) || 0);
  const upperMax = MASTER_RULES.FRIDGE_UPPER_H_MAX;
  if (!(H > 0) || H - molding - upperMax - pedestal <= 0) return [];
  // 세 단 높이 (두 단도 아래 단은 이 값)
  const upper = Math.min(upperMax + molding, H);
  let room = H - upper;
  let lower = Math.min(pedestal, room);
  room -= lower;
  const middle = Math.floor(room * MASTER_RULES.MIDDLE_BODY_RATIO);
  lower += room - middle;
  const heights = parts.length === 3
    ? { 하부장: lower, 중간장: middle, 상부장: upper }
    : { 하부장: lower, [parts[1]]: H - lower };
  let y = 0;
  return parts.map((part, i) => {
    const h = heights[part];
    const out = {
      part, H: h, baseY: y,
      pedestalH: i === 0 ? Math.min(pedestal, h) : 0,
      moldingH: i === parts.length - 1 ? Math.min(molding, h) : 0,
    };
    y += h;
    return out;
  });
}

function shelvesEvenInner(H, n, T) {
  const t = Number.isFinite(T) ? T : MASTER_RULES.BODY_T;
  if (!(n > 0) || !(H > 0)) return [];
  const space = (H - 2 * t - n * t) / (n + 1);
  if (space <= 0) return [];
  return Array.from({ length: n }, (_, i) => Math.round(t + (i + 1) * space + i * t + t / 2));
}

function calcDefaultShelves(section, H) {
  // 2026-09-13: 상부장은 기본 2개, 내경 3등분 (data-constants UPPER_SHELF_COUNT).
  if (section === 'upper') return shelvesEvenInner(H, MASTER_RULES.UPPER_SHELF_COUNT);
  const isShoe = section === 'shoe';
  const MIN = isShoe ? MASTER_RULES.SHELF_SPACE_MIN_SHOE : MASTER_RULES.SHELF_SPACE_MIN;
  const MAX = isShoe ? MASTER_RULES.SHELF_SPACE_MAX_SHOE : MASTER_RULES.SHELF_SPACE_MAX;
  // 분배공간 space = H / (count+1). MIN ≤ space ≤ MAX 안 최대 count
  //   space ≥ MIN → count ≤ H/MIN - 1
  //   space ≤ MAX → count ≥ H/MAX - 1
  let count = Math.floor(H / MIN) - 1;       // 최대 가능 count (space ≥ MIN)
  count = Math.max(0, count);
  if (count === 0) return [];
  let step = H / (count + 1);
  if (step > MAX) {                          // 단일 선반도 분배공간 > MAX → count 늘려서 MAX 만족
    count = Math.ceil(H / MAX) - 1;
    if (count < 1) return [];
    step = H / (count + 1);
  }
  return Array.from({ length: count }, (_, i) => Math.round(step * (i + 1)));
}

// 세트의 가전 X 범위 수집
function collectXRanges(set, section) {
  return set.modules.filter(m => m.section === section).map(m => ({ x0: m.x, x1: m.x + m.W }));
}

// W9-95: 모듈 X 범위를 가전 분할점으로 세그먼트화
//   가전 영역 = kind:'open', 나머지 = kind:'general'
function splitModuleByAppliance(m, ranges) {
  const Mx0 = m.x, Mx1 = m.x + m.W;
  const appliances = (ranges || [])
    .map(r => ({ x0: Math.max(Mx0, r.x0), x1: Math.min(Mx1, r.x1) }))
    .filter(r => r.x1 > r.x0)
    .sort((a, b) => a.x0 - b.x0);
  const segs = [];
  let cursor = Mx0;
  appliances.forEach(a => {
    if (a.x0 > cursor) segs.push({ x0: cursor, x1: a.x0, kind: 'general' });
    segs.push({ x0: a.x0, x1: a.x1, kind: 'open' });
    cursor = a.x1;
  });
  if (cursor < Mx1) segs.push({ x0: cursor, x1: Mx1, kind: 'general' });
  if (!segs.length) segs.push({ x0: Mx0, x1: Mx1, kind: 'general' });
  return segs;
}

// 단일 모듈 자동계산 — 가전 위치 (sink/hood/dishwasher) 고려
//   s 를 **제자리에서 고친다**(반환값 없음). 호출부가 getStructure(m.id) 로 얻은
//   구조 객체를 그대로 넘기기 때문 — 이 부수효과가 계약이라 옮기면서도 유지했다.
function autoCalcModule(m, s, applianceRanges) {
  const W = m.W, H = m.H;
  const moduleX0 = m.x;
  // W9-90: 마스터 H 표준 검증 (경고만, 변경 안 함)
  if (m.section === 'lower' && Math.abs(H - MASTER_RULES.SINK_LOWER_H) > 50) {
    console.warn('[STRUCT] ' + m.id + ' H=' + H + ' ≠ 마스터 ' + MASTER_RULES.SINK_LOWER_H + ' (싱크 하부장 표준)');
  }
  if (m.section === 'upper' && Math.abs(H - MASTER_RULES.SINK_UPPER_H) > 50) {
    console.warn('[STRUCT] ' + m.id + ' H=' + H + ' ≠ 마스터 ' + MASTER_RULES.SINK_UPPER_H + ' (싱크 상부장 표준)');
  }
  // 1. 소구조
  if (m.section === 'lower') {
    s.horizontalLayout = 'doorTopDrawerBottom';
    s.drawerHeight = 200;
    s.bottomType = 'drawer';
    s.bottomDirection = 'left';
    // 2026-10-24: 자동계산 하부장은 "도어 + 아래 서랍" 이다 — 서랍장 표시(위 칸도 서랍)는 끈다
    if (s.drawer && s.drawer.topDrawer) s.drawer = Object.assign({}, s.drawer, { topDrawer: false });
  } else {
    s.horizontalLayout = 'doorOnly';
  }
  // 2. W9-95/99: 가전 X 정밀 분할 — 일반 부엌 모듈 (lower/upper) 만
  //   W9-99: 냉장고 (fridge) 는 바닥~천장 전체 차지 → lower+upper 양쪽에 적용
  const isKitchen = m.section === 'lower' || m.section === 'upper';
  const myRanges = isKitchen && applianceRanges
    ? [
        ...((m.section === 'lower') ? (applianceRanges.sink || []) : []),
        ...((m.section === 'lower') ? (applianceRanges.dishwasher || []) : []),
        ...((m.section === 'upper') ? (applianceRanges.hood || []) : []),
        ...(applianceRanges.fridge || []),     // W9-99: 냉장고 니치 (lower+upper 모두)
      ]
    : [];
  const segs = splitModuleByAppliance(m, myRanges);
  // 3. 세그먼트별 도어/오픈/먹장 결정 — areaTypes / areaDirections / areaWidths
  const areaTypes = [];
  const areaDirections = [];
  const areaWidths = [];
  const areaIs2D = [];   // W9-101: 양문 여부
  segs.forEach(seg => {
    const segW = seg.x1 - seg.x0;
    if (seg.kind === 'open') {
      areaTypes.push('open');
      areaDirections.push('left');
      areaWidths.push(segW);
      areaIs2D.push(false);
      return;
    }
    // 일반 세그먼트
    if (segW < MASTER_RULES.BLANK_THRESHOLD) {
      areaTypes.push('blank');
      areaDirections.push('left');
      areaWidths.push(segW);
      areaIs2D.push(false);
      return;
    }
    // W9-96/101: distributeModules — 잔여 0~10mm + 2D 페어링
    //   W9-101: 양문 모듈은 1 cell 유지 (areaIs2D=true), 가운데 처짐방지목 시각화
    const dist = distributeModules(segW);
    if (!dist.modules.length) {
      areaTypes.push('blank');
      areaDirections.push('left');
      areaWidths.push(segW);
      areaIs2D.push(false);
      return;
    }
    // 양문 (is2D) 1 cell 로 유지 + 단문 1 cell
    const cells = dist.modules.map(mod => ({
      w: mod.w,
      dir: mod.is2D ? 'both' : 'left',
      is2D: !!mod.is2D,
    }));
    // 잔여 gap 균등 분배 (마스터 common: Math.floor(gap/N) + 끝 cell 잉여)
    const N = cells.length;
    if (dist.gap > 0 && N > 0) {
      const per = Math.floor(dist.gap / N);
      const extra = dist.gap - per * N;
      cells.forEach((c, i) => { c.w += per + (i === N - 1 ? extra : 0); });
    }
    cells.forEach(c => {
      areaTypes.push('door');
      areaDirections.push(c.dir);
      areaWidths.push(c.w);
      areaIs2D.push(c.is2D);
    });
  });
  s.areaTypes = areaTypes;
  s.areaDirections = areaDirections;
  s.areaWidths = areaWidths;
  s.areaIs2D = areaIs2D;   // W9-101
  s.verticalCount = areaTypes.length;
  // 4. 선반 — W9-114/115: 본체 H 기준 (다리발 + 상몰딩 빼고)
  //   구조에 legH/moldingH 가 지정돼 있으면 그 값을 쓴다. 지정이 없으면 마스터 상수로
  //   떨어지므로 기존 계산과 같다 — 골든이 바뀌지 않는 이유다.
  const legH4Shelf = (m.section === 'lower') ? effectiveLegH(s) : 0;
  const moldingH4Shelf = effectiveMoldingH(m.section, s);
  const shelfH = H - legH4Shelf - moldingH4Shelf;
  s.shelves = calcDefaultShelves(m.section, shelfH);
  // 5. 손잡이 (다담 매립형)
  s.handleType = 'channel';
  s.handlePosition = (m.section === 'upper') ? 'bottom'
                   : (m.section === 'lower') ? 'top'
                   : 'middle';
}

// ── 냉장고 자리 — 설치 여유 · 위장 폭 (2026-10-12 · 10-20 사장님) ─────────────────────────────
// 2026-10-29: 기존 플래너 배치(mockup-shell fridgeGapsOf)와 구조(mockup-structure fridgeNichesOf)에 있던 식을 여기로 옮겼다 —
//   간편 플래너(dadam-planner-lite)도 같은 식을 쓴다 (사장님 「냉장고 모델 고르기」). 값 · 식은 그대로다.

/**
 * 브랜드 라인 기본 여유 — js/detaildesign/data-constants.js FRIDGE_RULES.DEFAULT_GAPS 와 같은 수다
 * (플래너는 그 파일을 읽지 않아 옮겨 적었다 — 바뀌면 같이 고친다). 모델 표(appliance_models side_gap_mm · top_gap_mm)가 정본이고
 * 비어 있을 때만 쓴다. 설치 가이드를 확인하는 대로 모델 표의 값을 고쳐 나간다.
 */
const FRIDGE_DEFAULT_GAPS = {
  LG_BUILTIN:   { side: 4,  between: 8 },
  SS_BESPOKE:   { side: 12, between: 10 },
  SS_INFINITE:  { side: 5,  between: 10 },
  FREESTANDING: { side: 50, between: 0 },
};

/** 모델 이름으로 라인을 고른다 — 표에 값이 없을 때만 쓴다 */
function fridgeLineOf(m) {
  const s = `${(m && m.brand) || ''} ${(m && m.name) || ''}`;
  if (s.indexOf('키친핏') >= 0 || /kitchen ?fit/i.test(s)) return 'SS_BESPOKE';
  if (s.indexOf('인피니트') >= 0 || /infinite/i.test(s)) return 'SS_INFINITE';
  if (s.indexOf('빌트인') >= 0 || /built-?in|fit ?& ?max/i.test(s)) return 'LG_BUILTIN';
  return 'FREESTANDING';
}

/**
 * 냉장고 **설치 여유** — 위장 폭 = 냉장고 폭 + 양옆 여유 × 2 (2026-10-12 사장님 결정, 예: 10 + 595 + 10).
 * 2026-10-20 사장님: 빌트인은 **장 안쪽 치수(니치)** 기준. 모델 표에 니치가 있으면
 *   옆 여유 = (니치 폭 − 냉장고 폭) / 2, 위 여유 = 니치 높이 − 냉장고 높이 로 되돌려 싣는다 —
 *   구조 단계는 여유만 보므로 '니치 + 전체 여유 6' 이 그대로 나온다 (fridgeNicheWidthsOf).
 * 니치 = 냉장고 치수(표준 니치 템플릿처럼 겉 치수를 모를 때)면 여유 0 — 기본 여유 50 으로 새지 않게 >=
 * @param {{brand?, name?, w?, h?, nicheW?, nicheH?, sideGap?, topGap?}} m 모델 (mockup-shell fetchApplianceModels 모양)
 * @returns {{side:number, top:number}}
 */
function fridgeGapsOf(m) {
  const d = FRIDGE_DEFAULT_GAPS[fridgeLineOf(m)];
  const num = (v, def) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : def);
  const nw = num(m && m.nicheW, null);
  const nh = num(m && m.nicheH, null);
  const side = nw !== null && nw >= num(m && m.w, 0) ? (nw - m.w) / 2 : num(m && m.sideGap, d.side);
  const top = nh !== null && nh >= num(m && m.h, 0) ? nh - m.h : num(m && m.topGap, MASTER_RULES.FRIDGE_TOP_GAP);
  return { side, top };
}

/** 전체 여유를 n 통에 등분 — 정수로, 나머지는 왼쪽 통부터 1씩 (6 ÷ 4 → 2, 2, 1, 1) */
function fridgeExtraShares(n) {
  const base = Math.floor(MASTER_RULES.FRIDGE_NICHE_EXTRA / n);
  const rest = MASTER_RULES.FRIDGE_NICHE_EXTRA - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < rest ? 1 : 0));
}

/**
 * 나란히 붙은 냉장고 묶음(한 자리)의 위장 폭 — 냉장고마다 한 통 (2026-10-12 · 10-20 사장님).
 *   한 대: 여유 + 폭 + 여유 + 전체 여유 6 (10 + 595 + 10 + 6 = 621).
 *   여러 대: 사이 여유는 양쪽 중 큰 값 하나 — 반씩 나눠 갖고(홀수면 왼쪽이 내림), 전체 여유 6 은 냉장고 수로 등분 (fridgeExtraShares).
 * @param {{w:number, side:number}[]} units 왼쪽부터 (side = fridgeGapsOf 옆 여유)
 * @returns {number[]} 통마다 위장 폭
 */
function fridgeNicheWidthsOf(units) {
  const g = units || [];
  const extra = fridgeExtraShares(g.length || 1);
  return g.map((it, i) => {
    const left = i === 0 ? it.side : Math.ceil(Math.max(g[i - 1].side, it.side) / 2);
    const right = i === g.length - 1 ? it.side : Math.floor(Math.max(it.side, g[i + 1].side) / 2);
    return left + it.w + right + extra[i];
  });
}

// 브라우저에서는 클래식 스크립트의 최상위 선언이 전역 렉시컬 스코프에 올라가
// 뒤따르는 인라인이 그대로 참조한다. 하지만 테스트 하네스는 스크립트마다
// 함수 스코프를 만들기 때문에 그 연결이 끊긴다 — window 에 실어야 인라인이 찾는다.
// 이 블록이 빠지면 브라우저는 멀쩡한데 골든만 ReferenceError 로 죽는다.
if (typeof window !== 'undefined') {
  window.MASTER_RULES = MASTER_RULES;
  window.getMoldingH = getMoldingH;
  window.effectiveLegH = effectiveLegH;
  window.effectiveMoldingH = effectiveMoldingH;
  window.calcDoorCount = calcDoorCount;
  window.distributeModules = distributeModules;
  window.calcDefaultShelves = calcDefaultShelves;
  window.shelvesEvenInner = shelvesEvenInner;
  window.tallTierSplitOf = tallTierSplitOf;     // 2026-11-04 — 키큰장 단 모듈 (세 단 · 두 단)
  window.collectXRanges = collectXRanges;
  window.splitModuleByAppliance = splitModuleByAppliance;
  window.autoCalcModule = autoCalcModule;
  window.deriveCornerArea = deriveCornerArea;
  window.distributeByDoorW = distributeByDoorW;
  window.blindFrontLayout = blindFrontLayout;
  window.cornerFrontAir = cornerFrontAir;   // W12-66 — 2D·3D 가 같은 좌표를 쓴다
  window.cornerAdjAir = cornerAdjAir;
  window.frontSeatOf = frontSeatOf;   // 2026-12-04 앞선 맞춤       // 2026-10-26 — 옆 라인 끝판이 닿는 멍판 앞면
  window.jointSlack = jointSlack;           // W12-73
  window.spreadGapEqually = spreadGapEqually;
  window.fridgeLineOf = fridgeLineOf;               // 2026-10-29 — mockup-shell · mockup-structure 에서 옮김
  window.fridgeGapsOf = fridgeGapsOf;
  window.fridgeExtraShares = fridgeExtraShares;
  window.fridgeNicheWidthsOf = fridgeNicheWidthsOf;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    blindFrontLayout,
    cornerFrontAir,
    cornerAdjAir,
    frontSeatOf,
    MASTER_RULES,
    getMoldingH, effectiveLegH, effectiveMoldingH,
    calcDoorCount, distributeModules, calcDefaultShelves, shelvesEvenInner, tallTierSplitOf,
    collectXRanges, splitModuleByAppliance, autoCalcModule,
    deriveCornerArea, distributeByDoorW,
    jointSlack, spreadGapEqually,
    FRIDGE_DEFAULT_GAPS, fridgeLineOf, fridgeGapsOf, fridgeExtraShares, fridgeNicheWidthsOf,
  };
}
