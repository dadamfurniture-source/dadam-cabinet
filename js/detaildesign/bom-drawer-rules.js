/**
 * 서랍장 · 목찬넬 · 레일 규칙 (2026-09-15 사장님 확정, 도면 "서랍장 목찬넬 구조 도면").
 *
 * 순수 함수만 있다 — DOM·전역 상태 없음. 브라우저는 전역 `DadamDrawerRules`, Node(Jest)는 module.exports.
 * BOM(extractors.js)이 서랍장 모듈의 전면·목찬넬·박스·레일을 이 파일로 계산한다.
 * 플래너(mockup-structure)가 같은 그림을 그리려면 이 파일을 실으면 된다 — 규칙을 두 군데 적지 않는다.
 *
 * 규칙 (몸통 높이 H 기준, mm):
 *   · 상단 목찬넬: 측판 상단 전면 70×40 따내기 = 지면판 18 + 전면판 52. 도어는 전면판 상단보다 30 아래에서 시작 (sink.md 도어 H−30).
 *   · 중간 목찬넬: 90×40 따내기 = 지면판 18 + 전면판 72. 위 전면이 따내기 윗선보다 20 내려와 전면판 위 20 을 가리고,
 *     그 아래 30 이 슬롯, 나머지 22 는 아래 전면 뒤. 한 슬롯에서 위 전면 밑단·아래 전면 윗단을 모두 잡는다.
 *   · 목찬넬 수: 전면과 1:1 이 아니다. 중간 목찬넬 하나가 위·아래 두 전면을 연다. 상단 목찬넬은 항상 있고(연속 EP),
 *     나머지는 "모든 전면이 슬롯 하나에 닿는 최소 수" — 아래에서 위로 짝지어 놓는다 (2단 1 · 3단 1 · 4단 2).
 *   · 목찬넬 없는 전면 사이는 도어 갭 4.
 *   · 서랍 최대 4단. 서랍 박스 높이 소 75 · 중 120 · 대 180 (2026-10-24 사장님 — 소 60 → 75).
 *   · 레일 여유: 댐핑 볼레일 = 박스 + 20 (아래 10 · 위 10), 댐핑 언더레일 = 박스 + 40 (아래 30 · 위 10).
 *   · 존(박스 자리): 위 따내기 바닥(또는 전면 경계) ~ 아래 따내기 윗선(또는 전면 경계, 마지막은 지판 윗면).
 *     존 안에 박스 + 여유가 들어가는 가장 큰 박스를 고른다 (2026-10-24 사장님 "설치 가능한 공간에 큰 서랍 우선").
 *     맨 위 전면이 서랍이면(서랍장 — 위 칸도 서랍) 존은 상단 따내기 아래 **앞 밴드 아래**부터다: 따내기 70 + 몸통 두께.
 *   · 박스 치수 (2026-09-15 철물 규격, drawerBoxDims):
 *       레일 길이 = 300·350·400·450·500 중 모듈 깊이 − 50 이하의 최대 (2026-12-07 대표님 「짧은 레일로 서랍을 넣어야함. 300레일이 최소임.」 — 250 뺌).
 *       깊이가 모자라도 서랍을 빼지 않고 가장 짧은 300 레일로 넣는다 (경고).
 *       댐핑 볼레일  앞뒷판 가로 = W − 2×몸통T − 2×레일 두께 14 − 2×서랍T, 측판 길이 = 레일 길이
 *       댐핑 언더레일 앞뒷판 가로 = W − 2×몸통T − 2×서랍T − 12,          측판 길이 = 레일 길이 − 10
 *       측판 사쿠리면 앞뒷판 높이 = 측판 높이 − 18
 *       우라(밑판) = 서랍 외경 (가로 − 1) × (세로 − 1); 사쿠리면 가로 = 앞뒷판 + 20, 세로 = 측판 − 1
 *   · 전면 배분 (2026-09-16 확정, distributeFronts):
 *       전면 영역 = (배치 영역 H − 상판 두께) − 받침보정 − 30 × 목찬넬 개수
 *       각 전면   = 전면 영역 × 버줌 ÷ Σ버줌          버줌: 소 1 · 중 2 · 대 2
 *       받침보정  = 좌대가 있으면 20 (도어가 다리발·좌대를 40 덮고 바닥에서 20 뜬다), 없으면 다리발 높이
 *     기준은 **모듈 높이가 아니라 배치(영역) 높이**다 — 한 런의 도어가 모듈 높이와 무관하게 줄을 맞춘다.
 *     소·중·대는 **전면 등급**이고 박스 75·120·180 과 다른 축이다 (중·대는 전면 높이가 같고 박스만 다르다).
 *   · 자동 등급 (2026-10-19 사장님 확정, 2026-10-24 바뀜, autoGradeFor):
 *       비율 문자열(예 "2:1:1")의 서랍 "2" 는 등급 'auto' — 버줌 2 로 전면을 나눈 뒤, 목찬넬 자리를 뺀 존에
 *       들어가는 가장 큰 박스 (대 180 · 중 120 · 소 75). 박스도 그 등급 박스다.
 *       2026-10-19 의 "존 250 이상이면 대" 기준은 2026-10-24 사장님 "큰 서랍 우선" 으로 없앴다.
 *       비율은 1 · 2 만 받는다 — 고정 mm 전면(1:200:1)은 받지 않는다.
 *   · 서랍장 위 칸 (2026-10-24 사장님 "서랍장 맨 위 칸도 서랍"): 플래너가 서랍장에 drawer.topDrawer 를 단다.
 *       그러면 비율의 첫 칸도 서랍이고(gradesFromRatio topDrawer), 전면은 모두 서랍이다(BOM drawerLayout 'all').
 *       자동계산 하부장(도어 + 아래 서랍)은 그대로 위 칸 도어다.
 *   · 칸마다 다른 서랍 (2026-10-26 사장님 가스대, bom-fixture-cabinet-rules.js COOKTOP_DRAWER): frontSpecs[k] = 서랍 k 칸 (위 → 아래)
 *       rail  그 칸 박스의 레일 (없으면 모듈 레일)
 *       box   박스 크기 고정 (BOX_H 키 — 없으면 들어가는 가장 큰 박스)
 *       inner 그 칸 맨 위 속서랍 {h, sakuri, rail} — 앞판이 없고, 칸 위에서 레일 위 여유만큼 내려와 선다.
 *             그 칸의 박스(앞판이 달리는 것)는 속서랍 + 레일 여유 아래 남는 자리에 든다.
 *       railY 그 칸 레일 높이 — 측판 밑단에서 레일 밑단까지 mm (2026-12-03 대표님 「플래너에서 서랍이 들어가면 레일 높이 설정할 수 있는 옵션」 ·
 *             질문 창: 박스 크기는 지금 기준 그대로 · 넘치면 경고 · 선 = 지금 칸 위 · 높이 = 측판 밑단 → 레일 밑단).
 *             비우면 예전처럼 칸 바닥 (언더레일 밑단 = 칸 바닥, 볼레일 밑단 = 칸 바닥 + 아래 여유). 박스 밑 = 언더레일 + 아래 여유 · 볼레일 그대로.
 *             박스 위 + 위 여유가 칸 위(위 목찬넬 따내기 밑 · 맨 위는 앞 밴드 밑)를 넘으면 warnings 「서랍 k: … 목찬넬 자리보다 N 높습니다」.
 *             박스 항목에 railY · railYAuto · over (넘친 mm, 0 이면 들어감)가 붙는다 — railY 를 준 칸만.
 *       frontSpecs 가 없는 모듈은 예전과 같은 답이다 (박스 항목에 새 필드가 붙지 않는다).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DadamDrawerRules = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DRAWER_RULES = Object.freeze({
    MAX_COUNT: 4,
    // 2026-10-24 사장님: 소 75 · 중 120 · 대 180 (소 60 → 75). 하단보강 BOX_BRACE_H 60 은 다른 값이다.
    BOX_H: Object.freeze({ small: 75, medium: 120, large: 180 }),
    BOX_LABEL: Object.freeze({ small: '소', medium: '중', large: '대', inner: '속서랍' }),
    BOX_BRACE_OVER_W: 600,        // 전후판 가로가 이보다 크면 하단보강 (측판 길이 × 60)
    BOX_BRACE_H: 60,
    BOX_T_DEFAULT: 15,            // 서랍 자재 두께 (15 or 18) — 모듈이 정하지 않으면 몸통 두께를 따른다
    BOX_SAKURI_FB_MINUS: 18,      // 측판 사쿠리면 앞뒷판 높이 = 측판 높이 − 18
    BOTTOM_TRIM: 1,               // 우라 = (가로 − 1) × (세로 − 1)
    BOTTOM_SAKURI_PLUS_W: 20,     // 사쿠리면 우라 가로 = 앞뒷판 + 20 (양쪽 홈 10)
    // 사쿠리 서랍 측판 홈 — 서랍 바닥에서 15 위 (2026-10-20 사장님 "15mm"). 우라 3T 가 15~18 에 끼고 앞뒷판(측판 − 18)이 그 위에 선다.
    BOX_SAKURI_GROOVE_Y: 15,
    // 사쿠리 서랍 측판 홈 깊이 — 2026-10-25 사장님 D5 B "실제로 10 들어가": 우라가 한쪽에 10 든다 (BOTTOM_SAKURI_PLUS_W 20 / 2).
    //   15T 서랍 측판이면 남는 살 5
    BOX_SAKURI_GROOVE_DEPTH: 10,
    RAIL_LENGTHS: Object.freeze([300, 350, 400, 450, 500]),   // 최소 300 (2026-12-07 대표님 「짧은 레일로 서랍을 넣어야함. 300레일이 최소임.」)
    RAIL_DEPTH_MARGIN: 50,        // 레일 길이 ≤ 모듈 깊이 − 50
    RAIL_CLEARANCE: Object.freeze({
      //   below/above 박스 상하 여유 · thickness 레일 한쪽 두께(가로에서 뺀다) · fbMinus 앞뒷판 가로 추가 감산 · sideMinus 측판 길이 = 레일 − sideMinus
      under: Object.freeze({ below: 30, above: 10, name: '댐핑 언더레일', thickness: 0,  fbMinus: 12, sideMinus: 10 }),
      ball:  Object.freeze({ below: 10, above: 10, name: '댐핑 볼레일',   thickness: 14, fbMinus: 0,  sideMinus: 0 }),
    }),
    RAIL_DEFAULT: 'under',
    // 2026-11-21 사장님 「문주 댐핑 언더레일 처럼, 회사이름) 제품기능이름」 · 「기본을 문주로 다 맞추고」:
    //   철물 행 품명 = 회사 + 종류 이름 (RAIL_CLEARANCE.name 은 종류 이름 — 박스 비고에 쓴다). 수량 단위 SET = 좌우 한 쌍.
    //   플래너 서랍장에서 팩토리 철물 카탈로그의 레일을 고르면 그 회사 · 이름 (mod.drawer.railItem — railHardwareOf).
    RAIL_MAKER: '문주',
    FRONT_DEFAULT_H: 200,         // 도어 + 하부 서랍 하부장의 서랍 전면 (플래너 drawerHeight 기본값과 같다)
    // 2026-11-05 사장님 (위 서랍 + 아래 도어 하부장 — 1단 · 한 몸통 · 경첩 여닫이 · 사이 목찬넬): 위 서랍 전면 기본값 180 (layoutDrawerTop)
    TOP_DRAWER_FRONT_H: 180,
    TOP_SLOT: 30,                 // 상단 슬롯 (도어 H−30)
    MID_SLOT: 30,                 // 중간 슬롯
    UPPER_DROP: 20,               // 위 전면이 중간 따내기 윗선 아래로 내려오는 길이
    FRONT_GAP: 4,                 // 목찬넬 없는 전면 사이 갭 (전면별 높이를 직접 줄 때)
    // 2026-09-16 전면 배분식 — 소·중·대는 전면 등급이다 (박스 BOX_H 와 다른 축).
    //   중·대 버줌이 둘 다 2 인 것은 사장님 확인값이다: 전면 높이는 같고 속 박스만 120 · 180 으로 다르다.
    FRONT_WEIGHT: Object.freeze({ small: 1, medium: 2, large: 2, auto: 2 }),
    FRONT_GRADE_LABEL: Object.freeze({ small: '소', medium: '중', large: '대', auto: '자동' }),
    // 2026-10-19 사장님: 비율 2 서랍은 존이 250 이상이면 대 — 2026-10-24 사장님 "큰 서랍 우선" 으로 규칙에서는 쓰지 않는다.
    //   플래너 등급 안내 문구(mockup-structure.html)가 아직 읽어서 남겨 둔다 — 플래너 PR 이 문구를 고치면 지운다.
    AUTO_LARGE_ZONE_MIN: 250,
    RATIO_GRADE: Object.freeze({ 1: 'small', 2: 'auto' }),   // 서랍 비율 → 등급 (도어 2 는 도어 기본 등급)
    FRONT_GRADE_DEFAULT: 'medium',
    DOOR_GRADE_DEFAULT: 'large',  // 도어도 배분에 끼는 전면이다
    SLOT: 30,                     // 목찬넬 하나당 30 (TOP_SLOT · MID_SLOT 과 같은 값)
    SUPPORT_PEDESTAL_GAP: 20,     // 좌대 + 다리발이면 도어가 바닥에서 20 뜬다 (다리발·좌대를 40 덮는다)
    MIN_FRONT_H: 50,              // 이보다 낮은 전면은 부재로 내지 않는다 (옛 규칙 `hingeDoorH > 50` 과 같은 값)
    CHANNEL_T: 18,                // 목찬넬 부재 MDF 두께
    CHANNEL_BASE_W: 40,           // 지면판 폭 = 따내기 깊이
    CHANNEL_TOP_FACE_H: 52,       // 상단 전면판
    CHANNEL_TOP_NOTCH_H: 70,      // 18 + 52
    CHANNEL_MID_FACE_H: 72,       // 중간 전면판 = 20 + 30 + 22
    CHANNEL_MID_NOTCH_H: 90,      // 18 + 72
    // 2026-12-09 대표님 「1. 추천」 (①): C찬넬 손잡이도 측판 앞 위를 따낸다 — 목찬넬과 같은 짜임, 높이 65 × 깊이 28 (2026-12-08 Q7 ②).
    //   목찬넬 70 × 40 자리에 그대로 들어간다: 앞 밴드는 따내기 아래 · 처짐방지목 H − 2T − 65 · 세로칸막이 · 속서랍 윗선 65 ·
    //   서랍 박스 칸 「위 따내기 65 + 밴드」 밑부터. C찬넬은 알루미늄 — MDF 전면 · 지면판은 없다 (channelNotchOf).
    C_CHANNEL_TOP_NOTCH_H: 65,
    C_CHANNEL_NOTCH_D: 28,
    // 2026-12-09 대표님 (다시 여쭘 답): 서랍장 중간 따내기도 65 — 목찬넬 90 자리, 같은 짜임 (서랍 박스 칸 셈도 65).
    //   깊이는 대표님이 높이만 말씀하셔서 위 따내기와 같은 C_CHANNEL_NOTCH_D 28 로 둔다.
    //   null 로 비우면 C찬넬 중간 따내기 없음 (측판 비고 · 조립 명세에 중간 따내기가 없고, 서랍 칸은 목찬넬 90 셈).
    C_CHANNEL_MID_NOTCH_H: 65,
    // 2026-11-21 사장님 「목찬넬은 40+52+여유로 100으로 재단 … 60이하는 엣지바르기가 너무 어려워. 100으로 엣지를 바른 후 재단」
    //   · 질문 창 「공장에서 켬」 · 중간 목찬넬 「120」(40 + 72): 재단은 이 폭의 막대, 엣지를 바른 뒤 공장에서 켠다.
    CHANNEL_BAR_W: Object.freeze({ top: 100, mid: 120 }),
  });

  const BOX_ORDER = ['large', 'medium', 'small'];

  /** 레일 여유 (미지정·모르는 값은 기본 레일). */
  function railOf(rail) {
    return DRAWER_RULES.RAIL_CLEARANCE[rail] || DRAWER_RULES.RAIL_CLEARANCE[DRAWER_RULES.RAIL_DEFAULT];
  }
  function railKeyOf(rail) {
    return DRAWER_RULES.RAIL_CLEARANCE[rail] ? rail : DRAWER_RULES.RAIL_DEFAULT;
  }
  /**
   * 2026-11-21: 레일 철물 행의 품명 · 회사.
   *   railItem {brand, name, type} — 플래너 서랍장에서 고른 팩토리 철물 카탈로그 레일. type 이 이 종류(key)와 같을 때만 쓴다.
   *   없으면 기본 회사(RAIL_MAKER) + 종류 이름 — 「문주 댐핑 언더레일」.
   * @returns {{item:string, manufacturer:string}}
   */
  function railHardwareOf(key, railItem) {
    const k = railKeyOf(key);
    const ri = railItem && typeof railItem === 'object' ? railItem : null;
    if (ri && ri.type === k && String(ri.name || '').trim()) {
      const brand = String(ri.brand || '').trim();
      const name = String(ri.name).trim();
      return { item: !brand || name.startsWith(brand) ? name : `${brand} ${name}`, manufacturer: brand };
    }
    return { item: `${DRAWER_RULES.RAIL_MAKER} ${DRAWER_RULES.RAIL_CLEARANCE[k].name}`, manufacturer: DRAWER_RULES.RAIL_MAKER };
  }

  /**
   * 목찬넬 최소 배치. fronts 는 위→아래 순서. 돌려주는 값은 각 전면 사이(i, i+1)에 중간 목찬넬이 있는지.
   *   상단(0번 전면 위)은 항상 있다. 아래에서 위로 올라오며 아직 슬롯이 없는 전면 i 를 만나면 (i−1, i) 사이에 놓는다 —
   *   그 하나가 i−1 의 밑단과 i 의 윗단을 함께 연다.
   */
  function assignChannels(n) {
    const midBelow = new Array(Math.max(0, n - 1)).fill(false); // midBelow[i] = 전면 i 와 i+1 사이
    const served = new Array(n).fill(false);
    if (n > 0) served[0] = true;
    for (let i = n - 1; i >= 1; i--) {
      if (served[i]) continue;
      midBelow[i - 1] = true;
      served[i - 1] = true;
      served[i] = true;
    }
    return midBelow;
  }

  /** 존 높이 안에 들어가는 가장 큰 박스. 없으면 소 + fits:false. */
  function pickBox(zoneH, rail) {
    const c = railOf(rail);
    for (const size of BOX_ORDER) {
      const h = DRAWER_RULES.BOX_H[size];
      if (h + c.below + c.above <= zoneH) return { size, h, fits: true };
    }
    return { size: 'small', h: DRAWER_RULES.BOX_H.small, fits: false };
  }

  /**
   * 2026-10-19: 자동 등급 — 존 높이로 대·중·소를 정하고 그 등급 박스를 쓴다.
   *   2026-10-24 사장님 "설치 가능한 공간에 큰 서랍 우선": 존에 들어가는 가장 큰 박스 (pickBox 와 같은 답).
   *   예전의 "존 250 이상이면 대" 기준은 없앴다.
   */
  function autoGradeFor(zoneH, rail) {
    return pickBox(zoneH, rail);
  }

  /**
   * 2026-10-19: 비율 문자열 → 전면 등급. 위→아래, 첫 칸은 도어 ("2:1:1" = 도어 2 · 서랍 1 · 서랍 1).
   *   1 = 소, 2 = 서랍이면 자동(대·중·소), 도어면 도어 기본 등급. 다른 수(고정 mm 포함)는 받지 않는다.
   *   2026-10-24: opts.topDrawer (서랍장 — 위 칸도 서랍) 이면 첫 칸도 서랍이다 — 모든 칸이 서랍 등급, 도어 등급 없음,
   *   서랍은 최대 MAX_COUNT 장 ("2:1:1" = 서랍 2 · 1 · 1).
   * @param {{topDrawer?: boolean}} [opts]
   * @returns {{doorGrade, grades, drawerCount} | {error}}
   */
  function gradesFromRatio(str, opts) {
    const R = DRAWER_RULES;
    const topDrawer = !!(opts && opts.topDrawer);
    const parts = String(str == null ? '' : str).split(':').map((x) => x.trim());
    const max = topDrawer ? R.MAX_COUNT : R.MAX_COUNT + 1;
    if (parts.length < 2 || parts.length > max) {
      return {
        error: topDrawer
          ? `서랍 2~${R.MAX_COUNT} 칸을 : 로 이어 적습니다 (예 2:1:1)`
          : `도어 1 + 서랍 1~${R.MAX_COUNT} 칸을 : 로 이어 적습니다 (예 2:1:1)`,
      };
    }
    if (parts.some((x) => x !== '1' && x !== '2')) {
      return { error: '비율은 1 또는 2 만 적습니다 (mm 고정은 받지 않습니다)' };
    }
    if (topDrawer) {
      const grades = parts.map((x) => R.RATIO_GRADE[x]);
      return { doorGrade: '', grades, drawerCount: grades.length };
    }
    const doorGrade = parts[0] === '1' ? 'small' : R.DOOR_GRADE_DEFAULT;
    const grades = parts.slice(1).map((x) => R.RATIO_GRADE[x]);
    return { doorGrade, grades, drawerCount: grades.length };
  }

  /**
   * 등급 → 비율 문자열 (입력칸 표시용). 소 1, 나머지 2.
   *   opts.topDrawer 이면 도어 칸 없이 서랍 등급만 잇는다.
   */
  function ratioOf(doorGrade, grades, opts) {
    const R = DRAWER_RULES;
    const w = (g, kind) => R.FRONT_WEIGHT[gradeOf(g, kind)];
    const drawers = (grades || []).map((g) => w(g, 'drawer'));
    return (opts && opts.topDrawer ? drawers : [w(doorGrade, 'door')].concat(drawers)).join(':');
  }

  /** 전면 n 장에 필요한 목찬넬 개수 — 상단 1 + 중간 최소 수. */
  function channelCountFor(n) {
    return 1 + assignChannels(Math.max(0, n)).filter(Boolean).length;
  }

  /** 등급 정규화 — 모르는 값은 기본 등급. 도어는 도어 기본 등급. */
  function gradeOf(g, kind) {
    const R = DRAWER_RULES;
    if (R.FRONT_WEIGHT[g]) return g;
    return kind === 'door' ? R.DOOR_GRADE_DEFAULT : R.FRONT_GRADE_DEFAULT;
  }

  /**
   * 2026-09-16: 전면 영역 — 배분식의 왼쪽.
   *   (배치 영역 H − 상판) − 받침보정 − 30 × 목찬넬 개수
   * @param {object} o  areaH 배치 높이 (없으면 totalH) · topT 상판 · legH 다리발 · pedestalH 좌대 · channelCount
   */
  function frontAreaOf(o) {
    const R = DRAWER_RULES;
    const areaH = Number(o.areaH) > 0 ? Number(o.areaH) : (Number(o.totalH) || 0);
    const base = areaH - (Number(o.topT) || 0);
    const pedestalH = Number(o.pedestalH) || 0;
    // 좌대가 있으면 도어가 다리발·좌대를 덮고 바닥에서 20 뜬다 — 다리발 높이를 빼지 않는다.
    const support = pedestalH > 0 ? R.SUPPORT_PEDESTAL_GAP : (Number(o.legH) || 0);
    const channelCount = Number(o.channelCount) > 0 ? Number(o.channelCount) : 1;
    return { areaH, base, support, channelCount, area: base - support - R.SLOT * channelCount };
  }

  /**
   * 2026-09-16: 전면 높이 배분 — 영역을 버줌(소1 중2 대2)으로 나눈다. 나머지는 마지막 전면이 먹는다.
   * @returns {{area, base, support, areaH, channelCount, fronts:[{kind, grade, weight, h}], warnings}}
   */
  function distributeFronts(o) {
    const R = DRAWER_RULES;
    const src = (o.fronts || []).map((f) => ({
      kind: f.kind === 'door' ? 'door' : 'drawer',
      grade: gradeOf(f.grade, f.kind === 'door' ? 'door' : 'drawer'),
    }));
    const n = src.length;
    const warnings = [];
    const a = frontAreaOf(Object.assign({}, o, { channelCount: channelCountFor(n) }));
    if (n === 0) return Object.assign(a, { fronts: [], warnings });
    if (a.area <= 0) warnings.push(`전면 영역이 ${a.area} 다 — 배치 높이 ${a.areaH} 에 목찬넬 ${a.channelCount} 곳은 들어가지 않는다`);
    const sum = src.reduce((s, f) => s + R.FRONT_WEIGHT[f.grade], 0) || 1;
    const area = Math.max(0, a.area);
    let used = 0;
    const fronts = src.map((f, i) => {
      const weight = R.FRONT_WEIGHT[f.grade];
      let h = Math.floor(area * weight / sum);
      if (i === n - 1) h = area - used;   // 나머지 mm 는 마지막 전면이 먹는다 (합 = 영역)
      used += h;
      return { kind: f.kind, grade: f.grade, weight, h };
    });
    return Object.assign(a, { fronts, warnings });
  }

  /**
   * 2026-09-16: 등급 배분으로 서랍장 한 모듈을 푼다 — 전면 높이를 식으로 정하고 나머지는 layoutDrawerModule 이 한다.
   *   목찬넬 없는 경계의 갭은 0 이다: 식이 30 × 목찬넬 개수만 빼므로 갭을 또 빼면 전면 합이 영역을 넘는다.
   * @param {object} o  areaH · topT · legH · pedestalH · T 몸통두께 · fronts [{kind, grade}] · rail
   */
  function layoutByGrades(o) {
    const d = distributeFronts(o);
    const L = layoutDrawerModule(Object.assign({}, o, {
      H: Math.max(0, d.base - d.support),
      fronts: d.fronts.map((f) => ({ kind: f.kind, h: f.h, grade: f.grade })),
      frontGap: 0,
    }));
    L.front = d;                      // 영역·받침보정·목찬넬 개수를 그대로 남긴다 (도면·검증용)
    L.warnings = d.warnings.concat(L.warnings);
    return L;
  }

  /**
   * 서랍장 한 모듈의 전면·목찬넬·존·박스를 계산한다.
   *
   * @param {object} o
   *   H        몸통 높이 (측판 세로)
   *   T        몸통 두께 (지판 두께 — 마지막 존의 바닥)
   *   fronts   [{kind:'door'|'drawer', h?, grade?}] 위→아래. h 없는 전면은 남는 높이를 균등 배분.
   *   rail     'under' | 'ball'
   *   frontGap 목찬넬 없는 경계의 갭 (기본 FRONT_GAP 4). 배분식 경로(layoutByGrades)는 0 —
   *            식이 30 × 목찬넬 개수만 빼므로 갭을 또 빼면 전면 합이 영역을 넘는다.
   *   frontSpecs [{rail?, box?, inner?, railY?}] 서랍 칸마다 (위 → 아래, 도어 칸은 세지 않는다) — 머리말 "칸마다 다른 서랍"
   * @returns {{fronts, channels, midCount, boxes, warnings}}
   *   fronts[i]   {kind, h, y0, y1, channelAbove:'top'|'mid'|null, channelBelow:'mid'|null, zone?, box?}
   *   channels    [{kind:'top'|'mid', y, notchH, notchD, faceH, baseW}]
   *   boxes       서랍 전면 순서대로 {frontIndex, size, h, fits, zoneH, rail}
   */
  function layoutDrawerModule(o) {
    const R = DRAWER_RULES;
    const H = Number(o.H) || 0;
    const T = Number(o.T) || 15;
    const rail = railKeyOf(o.rail);
    const frontGap = Number.isFinite(o.frontGap) ? Number(o.frontGap) : R.FRONT_GAP;
    const warnings = [];
    let fronts = (o.fronts || []).map((f) => ({
      kind: f.kind === 'door' ? 'door' : 'drawer',
      h: Number(f.h) > 0 ? Number(f.h) : null,
      grade: R.FRONT_WEIGHT[f.grade] ? f.grade : undefined,
    }));

    // 서랍 최대 4단 — 넘치면 아래쪽부터 자른다
    const drawerIdx = fronts.map((f, i) => (f.kind === 'drawer' ? i : -1)).filter((i) => i >= 0);
    if (drawerIdx.length > R.MAX_COUNT) {
      warnings.push(`서랍 ${drawerIdx.length}단 → 최대 ${R.MAX_COUNT}단으로 줄임`);
      const drop = new Set(drawerIdx.slice(R.MAX_COUNT));
      fronts = fronts.filter((_, i) => !drop.has(i));
    }
    const n = fronts.length;
    if (n === 0) return { fronts: [], channels: [], midCount: 0, boxes: [], warnings };

    const midBelow = assignChannels(n);
    const midCount = midBelow.filter(Boolean).length;
    const gapCount = n - 1 - midCount;

    // 높이 배분
    const fixed = fronts.reduce((s, f) => s + (f.h || 0), 0);
    const flexible = fronts.filter((f) => f.h === null);
    const avail = H - R.TOP_SLOT - R.MID_SLOT * midCount - frontGap * gapCount - fixed;
    if (flexible.length > 0) {
      if (avail <= 0) warnings.push(`전면 높이가 부족하다 (남는 높이 ${avail})`);
      const each = Math.max(0, Math.floor(avail / flexible.length));
      let rem = Math.max(0, avail - each * flexible.length);
      flexible.forEach((f, k) => { f.h = each + (k === flexible.length - 1 ? rem : 0); });
    } else if (avail !== 0) {
      warnings.push(`전면 높이 합이 몸통과 ${avail > 0 ? '모자란다' : '넘친다'} (${Math.abs(avail)})`);
    }

    // 2026-09-15: 너무 낮은 전면은 만들 수 없다 — 경고하고, 부재·그림에서 뺀다 (MIN_FRONT_H).
    //   서랍 전면 높이를 크게 주면 남는 도어가 한 자리 mm 로 쪼그라든다 (708 몸통에 서랍 200×3 → 도어 14).
    fronts.forEach((f, i) => {
      if (f.h > 0 && f.h < R.MIN_FRONT_H) {
        warnings.push(`전면 ${i + 1}(${f.kind === 'door' ? '도어' : '서랍'}) 높이 ${f.h} 가 최소 ${R.MIN_FRONT_H} 미만 — 부재로 내지 않는다`);
      }
    });

    // 위치
    // 2026-12-09 대표님: 따내기 크기는 손잡이 찬넬을 따른다 (o.channelNotch — channelNotchOf). 없으면 목찬넬 (예전 그대로)
    const cn = (o.channelNotch && o.channelNotch.topH > 0) ? o.channelNotch : channelNotchOf('wood');
    const topNotch = { h: cn.topH, d: cn.d };
    const midNotch = cn.midH > 0 ? { h: cn.midH, d: cn.d } : { h: R.CHANNEL_MID_NOTCH_H, d: R.CHANNEL_BASE_W };
    const channels = [{ kind: 'top', y: 0, notchH: topNotch.h, notchD: topNotch.d, faceH: R.CHANNEL_TOP_FACE_H, baseW: R.CHANNEL_BASE_W }];
    let y = R.TOP_SLOT;
    fronts.forEach((f, i) => {
      f.y0 = y;
      f.y1 = y + f.h;
      f.channelAbove = i === 0 ? 'top' : (midBelow[i - 1] ? 'mid' : null);
      f.channelBelow = i < n - 1 && midBelow[i] ? 'mid' : null;
      if (f.channelBelow === 'mid') {
        const S = f.y1 - R.UPPER_DROP;
        channels.push({ kind: 'mid', y: S, notchH: midNotch.h, notchD: midNotch.d, faceH: R.CHANNEL_MID_FACE_H, baseW: R.CHANNEL_BASE_W });
        y = S + R.UPPER_DROP + R.MID_SLOT;
      } else {
        y = f.y1 + frontGap;
      }
    });

    // 2026-10-25 사장님: 위 도어 + 아래 서랍은 **도어 모듈 · 서랍 모듈 두 몸통**으로 나누어 만든다 (붙박이장 "서랍 모듈 별도 제작" 과 같다).
    //   나누는 자리 (몸통 상단에서 아래로 잰 y) — 전면 치수는 그대로:
    //     도어 밑에 중간 목찬넬이 있으면 (서랍 1 · 3단) 그 따내기 윗선. 옛 중간 따내기 90 은 서랍 모듈의 위 손잡이 홈이 되고
    //       도어는 지금처럼 UPPER_DROP 20 내려와 그 위를 덮는다.
    //     없으면 (서랍 2 · 4단) 도어와 첫 서랍 사이 (전면 갭 가운데).
    //   서랍 모듈은 위에 앞 밴드(몸통 T)가 생겨 첫 서랍 존이 T 만큼 내려간다.
    let split = null;
    if (n >= 2 && fronts[0].kind === 'door' && fronts[1].kind === 'drawer') {
      const f0 = fronts[0], f1 = fronts[1];
      const viaMid = f0.channelBelow === 'mid';
      const y = viaMid ? f0.y1 - R.UPPER_DROP : f0.y1 + (f1.y0 - f0.y1) / 2;
      split = { y, viaMid, doorH: y, drawerH: H - y };
    }

    // 존 · 박스 (서랍 전면만)
    const boxes = [];
    const specs = Array.isArray(o.frontSpecs) ? o.frontSpecs : [];
    let drawerK = -1;
    fronts.forEach((f, i) => {
      if (f.kind !== 'drawer') return;
      drawerK += 1;
      const spec = specs[drawerK] || null;
      let top;
      // 2026-10-24: 맨 위 서랍은 상단 따내기 아래 앞 밴드(몸통 두께) 밑부터 — 박스가 밴드와 겹치지 않는다 (사장님 "설치 가능한 공간")
      if (f.channelAbove === 'top') top = topNotch.h + T;
      else if (f.channelAbove === 'mid') top = (f.y0 - R.MID_SLOT - R.UPPER_DROP) + midNotch.h;
      else top = f.y0 - frontGap / 2;
      if (split && i === 1) top += T;   // 서랍 모듈 위 앞 밴드 밑부터 (2026-10-25 두 몸통)
      let bottom;
      if (f.channelBelow === 'mid') bottom = f.y1 - R.UPPER_DROP;
      else if (i < n - 1) bottom = f.y1 + frontGap / 2;
      else bottom = H - T;
      const zoneH = bottom - top;
      if (!spec) {
        // 2026-10-19: 자동 등급이면 존 높이로 등급과 박스를 정한다 (autoGradeFor)
        const auto = f.grade === 'auto';
        const box = auto ? autoGradeFor(zoneH, rail) : pickBox(zoneH, rail);
        if (auto) { f.grade = box.size; f.gradeAuto = true; }
        f.zone = { top, bottom, h: zoneH };
        f.box = box;
        if (!box.fits) warnings.push(`전면 ${i + 1}: 존 ${zoneH} 에 소 박스(${box.h}+${railOf(rail).below + railOf(rail).above})도 안 들어간다`);
        boxes.push({ frontIndex: i, size: box.size, h: box.h, fits: box.fits, zoneH, rail });
        return;
      }
      // 2026-10-26 사장님 (가스대): 칸마다 레일 · 박스 크기 · 맨 위 속서랍
      const railK = spec.rail ? railKeyOf(spec.rail) : rail;
      let room = zoneH;
      let inner = null;
      if (spec.inner && Number(spec.inner.h) > 0) {
        const ir = railOf(spec.inner.rail);
        const ih = Number(spec.inner.h);
        const need = ir.above + ih + ir.below;
        inner = { frontIndex: i, size: 'inner', h: ih, fits: need <= zoneH, zoneH, rail: railKeyOf(spec.inner.rail), sakuri: !!spec.inner.sakuri, inner: true, top: top + ir.above };
        if (!inner.fits) warnings.push(`전면 ${i + 1}: 존 ${zoneH} 에 속서랍(${ih}+${ir.below + ir.above})이 안 들어간다`);
        room = zoneH - need;
      }
      const c = railOf(railK);
      const auto = f.grade === 'auto';
      let box;
      if (spec.box && R.BOX_H[spec.box]) {
        const h = R.BOX_H[spec.box];
        box = { size: spec.box, h, fits: h + c.below + c.above <= room };
      } else {
        box = auto ? autoGradeFor(room, railK) : pickBox(room, railK);
      }
      if (auto) { f.grade = box.size; f.gradeAuto = true; }
      f.zone = { top, bottom, h: zoneH };
      f.box = box;
      if (!box.fits) warnings.push(`전면 ${i + 1}: 존 ${zoneH}${inner ? ` (속서랍 아래 ${room})` : ''} 에 ${R.BOX_LABEL[box.size]} 박스(${box.h}+${c.below + c.above})가 안 들어간다`);
      if (inner) boxes.push(inner);
      const out = { frontIndex: i, size: box.size, h: box.h, fits: box.fits, zoneH, rail: railK };
      // 2026-12-03 대표님: 칸마다 레일 높이 (측판 밑단 → 레일 밑단) — 박스 크기는 그대로, 넘치면 경고 (머리말 railY)
      const ry = railYOfSpec(spec, H);
      if (ry != null) {
        const r = railFitOf({ H, top, bottom, rail: railK, boxH: box.h, railY: ry });
        Object.assign(out, { railY: ry, railYAuto: r.auto, over: r.over });
        if (r.over > 0) warnings.push(`서랍 ${drawerK + 1}: 레일 ${ry} 이면 박스 위가 목찬넬 자리보다 ${r.over} 높습니다`);
      }
      boxes.push(out);
    });

    return { fronts, channels, midCount, boxes, warnings, rail, split };
  }

  /** 칸 레일 높이 값 — 0 ~ H 의 정수 mm, 아니면 null (비움 = 칸 바닥) */
  function railYOfSpec(spec, H) {
    if (!spec || spec.railY == null || spec.railY === '') return null;
    const v = Number(spec.railY);
    return Number.isFinite(v) && v >= 0 && v <= H ? Math.round(v) : null;
  }

  /**
   * 레일 높이(측판 밑단 → 레일 밑단)로 놓은 박스가 칸 위를 넘는 만큼 (2026-12-03 대표님 — 머리말 railY).
   *   top · bottom = 칸 위 · 아래 (몸통 위에서 잰 값, layoutDrawerModule zone). 언더레일: 박스 밑 = 레일 + 아래 여유, 볼레일: 박스 밑 = 레일 밑.
   * @returns {{auto:number, over:number}} auto = 비웠을 때 레일 높이(칸 바닥), over = 박스 위 + 위 여유 − 칸 위 (0 이상)
   */
  function railFitOf(o) {
    const c = railOf(o.rail);
    const ball = railKeyOf(o.rail) === 'ball';
    const auto = Math.round(o.H - o.bottom + (ball ? c.below : 0));
    const boxBottom = o.railY + (ball ? 0 : c.below);
    const over = Math.max(0, Math.round(boxBottom + o.boxH + c.above - (o.H - o.top)));
    return { auto, over };
  }

  /**
   * 2026-11-05 사장님: 위 서랍 + 아래 도어 하부장 — 확정 「1단 · 한 몸통 · 경첩 여닫이 · 서랍과 도어 사이 목찬넬 있음」 · 「서랍 높이 기본값 180」.
   *   전면 영역(frontAreaOf — 배치 H − 상판 − 받침보정 − 30 × 목찬넬 2 곳: 상단 · 중간)에서 위 서랍 = drawerH (기본 TOP_DRAWER_FRONT_H),
   *   아래 도어 = 나머지. 나누는 몸통이 없다 (split 없음 — 한 몸통). 존 · 박스 · 목찬넬 자리는 layoutDrawerModule 그대로.
   * @param {object} o  areaH · topT · legH · pedestalH · T · rail · frontSpecs · drawerH (위 서랍 전면, 비우면 기본값)
   * @returns layoutDrawerModule 결과 + front (영역) · drawerTop: true
   */
  function layoutDrawerTop(o) {
    const R = DRAWER_RULES;
    const a = frontAreaOf(Object.assign({}, o, { channelCount: channelCountFor(2) }));
    const want = Number(o.drawerH) > 0 ? Number(o.drawerH) : R.TOP_DRAWER_FRONT_H;
    const area = Math.max(0, a.area);
    const drawerH = Math.min(want, area);
    const warnings = [];
    if (a.area <= 0) warnings.push(`전면 영역이 ${a.area} 다 — 배치 높이 ${a.areaH} 에 목찬넬 ${a.channelCount} 곳은 들어가지 않는다`);
    const L = layoutDrawerModule(Object.assign({}, o, {
      H: Math.max(0, a.base - a.support),
      fronts: [{ kind: 'drawer', h: drawerH }, { kind: 'door', h: area - drawerH }],
      frontGap: 0,
    }));
    L.front = Object.assign({}, a, { fronts: L.fronts.map((f) => ({ kind: f.kind, h: f.h })) });
    L.warnings = warnings.concat(L.warnings);
    L.drawerTop = true;
    return L;
  }

  /** 레일 길이 — 규격 중 모듈 깊이 − 50 이하의 최대. 가장 짧은 규격도 안 들어가면 null. */
  function railLengthFor(D) {
    const R = DRAWER_RULES;
    const max = (Number(D) || 0) - R.RAIL_DEPTH_MARGIN;
    let best = null;
    R.RAIL_LENGTHS.forEach((L) => { if (L <= max) best = L; });
    return best;
  }

  /**
   * 서랍 박스 치수 — 레일 종류·모듈 폭/깊이·자재 두께·사쿠리로 정한다.
   * @param {object} o  W 모듈 외경 · D 모듈 깊이 · bodyT 몸통 두께 · drawerT 서랍 자재 두께(없으면 bodyT) ·
   *                    rail 'under'|'ball' · boxH 박스(측판) 높이 · sakuri 측판 사쿠리 여부
   * @returns {{railLength, fbW, fbH, sideL, sideH, outerW, bottomW, bottomD, brace, warnings}}
   */
  function drawerBoxDims(o) {
    const R = DRAWER_RULES;
    const rail = railOf(o.rail);
    const W = Number(o.W) || 0;
    const D = Number(o.D) || 0;
    const bodyT = Number(o.bodyT) || R.BOX_T_DEFAULT;
    const drawerT = Number(o.drawerT) || bodyT;
    const boxH = Number(o.boxH) || 0;
    const sakuri = !!o.sakuri;
    const warnings = [];
    let railLength = railLengthFor(D);
    if (railLength === null) {
      railLength = R.RAIL_LENGTHS[0];
      warnings.push(`모듈 깊이 ${D} 에는 가장 짧은 레일 ${railLength} 도 안 들어간다 (깊이 − ${R.RAIL_DEPTH_MARGIN} 기준)`);
    }
    const fbW = W - 2 * bodyT - 2 * rail.thickness - 2 * drawerT - rail.fbMinus;
    const sideL = railLength - rail.sideMinus;
    const sideH = boxH;
    const fbH = sakuri ? boxH - R.BOX_SAKURI_FB_MINUS : boxH;
    const outerW = fbW + 2 * drawerT;
    const bottomW = sakuri ? fbW + R.BOTTOM_SAKURI_PLUS_W : outerW - R.BOTTOM_TRIM;
    const bottomD = sideL - R.BOTTOM_TRIM;
    return {
      railLength, fbW, fbH, sideL, sideH, outerW, bottomW, bottomD,
      brace: fbW > R.BOX_BRACE_OVER_W, drawerT, bodyT, sakuri, rail: railKeyOf(o.rail), warnings,
    };
  }

  /**
   * 2026-10-26: 박스 묶음 — BOM 행(extractors.js addDrawerModuleParts)과 조립 명세(bom-assembly.js placeBoxRow)가 같은 묶음을 쓴다.
   *   groups  크기 · 높이 · 레일 · 사쿠리가 같은 박스 — 앞뒷판 · 측판 행 하나씩 (등장 순)
   *   bottoms 밑판 치수 · 사쿠리가 같은 박스 — 밑판 · 하단보강 행 하나씩 (등장 순)
   *   박스의 레일 · 사쿠리는 박스에 적힌 값(칸마다 — frontSpecs), 없으면 모듈 값(layout.rail · rules.sakuri).
   *   칸마다 값이 없는 모듈은 예전 묶음(크기별 · 밑판 한 행)과 같다.
   * @param {object} layout layoutDrawerModule 결과
   * @param {{boxT:number, sakuri:boolean}} rules 서랍 자재 두께(0 이면 몸통 두께) · 모듈 사쿠리
   * @param {{W:number, D:number, T:number}} m 모듈 외경 · 깊이 · 몸통 두께
   * @returns {{groups:{size, h, rail, sakuri, count, fits, dims, boxes:number[]}[], bottoms:{w, d, sakuri, brace, sideL, n, boxes:number[]}[]}}
   */
  function boxGroupsOf(layout, rules, m) {
    const groups = [];
    const bottoms = [];
    ((layout && layout.boxes) || []).forEach((b, i) => {
      const rail = b.rail || layout.rail;
      const sakuri = b.sakuri != null ? !!b.sakuri : !!(rules && rules.sakuri);
      let g = groups.find((x) => x.size === b.size && x.h === b.h && x.rail === rail && x.sakuri === sakuri);
      if (!g) {
        const dims = drawerBoxDims({ W: m.W, D: m.D, bodyT: m.T, drawerT: rules && rules.boxT, rail, boxH: b.h, sakuri });
        g = { size: b.size, h: b.h, rail, sakuri, count: 0, fits: true, dims, boxes: [] };
        groups.push(g);
      }
      g.count += 1;
      g.boxes.push(i);
      if (!b.fits) g.fits = false;
    });
    groups.forEach((g) => {
      const d = g.dims;
      let bt = bottoms.find((x) => x.w === d.bottomW && x.d === d.bottomD && x.sakuri === g.sakuri);
      if (!bt) {
        bt = { w: d.bottomW, d: d.bottomD, sakuri: g.sakuri, brace: d.brace, sideL: d.sideL, n: 0, boxes: [] };
        bottoms.push(bt);
      }
      bt.n += g.count;
      bt.boxes = bt.boxes.concat(g.boxes);
    });
    return { groups, bottoms };
  }

  /**
   * 손잡이 찬넬의 측판 따내기 — 'wood' 목찬넬 70 × 40 (중간 90) · 'c' C찬넬 65 × 28 (중간 65, 2026-12-09 대표님 「목찬넬과 같은 짜임」). 그 밖은 null.
   * @returns {{kind:string, label:string, topH:number, d:number, midH:(number|null)}|null}  midH null = 서랍장 중간 따내기 없음
   */
  function channelNotchOf(kind) {
    const R = DRAWER_RULES;
    if (kind === 'wood') return { kind, label: '목찬넬', topH: R.CHANNEL_TOP_NOTCH_H, d: R.CHANNEL_BASE_W, midH: R.CHANNEL_MID_NOTCH_H };
    if (kind === 'c') return { kind, label: 'C찬넬', topH: R.C_CHANNEL_TOP_NOTCH_H, d: R.C_CHANNEL_NOTCH_D, midH: R.C_CHANNEL_MID_NOTCH_H > 0 ? R.C_CHANNEL_MID_NOTCH_H : null };
    return null;
  }
  /** 측판 비고(notchNote · splitNotchNotes 가 쓴 글)의 상단 따내기 — 조립 명세가 읽는다. 없으면 null */
  function channelNotchOfNote(note) {
    const s = String(note || '');
    if (/목찬넬 따내기 상단/.test(s)) return channelNotchOf('wood');
    if (/C찬넬 따내기 상단/.test(s)) return channelNotchOf('c');
    return null;
  }

  /** 측판 따내기 설명 — BOM 비고용. notch = channelNotchOf 결과 (없으면 목찬넬 — 예전 그대로) */
  function notchNote(layout, notch) {
    const cn = notch && notch.topH > 0 ? notch : channelNotchOf('wood');
    const mids = layout && layout.midCount ? layout.midCount : 0;
    let s = `${cn.label} 따내기 상단 ${cn.topH}×${cn.d}`;
    if (mids > 0 && cn.midH > 0) s += ` + 중간 ${cn.midH}×${cn.d} ×${mids}`;
    return s;
  }

  /**
   * 2026-10-25: 두 몸통(위 도어 모듈 · 아래 서랍 모듈)의 측판 따내기 비고 — 목찬넬 손잡이일 때.
   *   도어 모듈  상단 70×40 (보통 하부장과 같다)
   *   서랍 모듈  도어 밑 중간 목찬넬로 나눴으면 그 따내기 90×40 이 서랍 모듈 상단, 남은 중간 목찬넬은 그대로
   * @returns {{door:string, drawer:string}|null}  layout.split 이 없으면 null
   */
  function splitNotchNotes(layout, notch) {
    const cn = notch && notch.topH > 0 ? notch : channelNotchOf('wood');
    const sp = layout && layout.split;
    if (!sp) return null;
    const rest = (layout.midCount || 0) - (sp.viaMid ? 1 : 0);
    const parts = [];
    // 중간 따내기 값이 없는 찬넬이면 (C_CHANNEL_MID_NOTCH_H null) 서랍 모듈 위 · 중간 따내기도 없다
    if (cn.midH > 0) {
      if (sp.viaMid) parts.push(`상단 ${cn.midH}×${cn.d}`);
      if (rest > 0) parts.push(`중간 ${cn.midH}×${cn.d} ×${rest}`);
    }
    return {
      door: `${cn.label} 따내기 상단 ${cn.topH}×${cn.d}`,
      drawer: parts.length ? `${cn.label} 따내기 ${parts.join(' + ')}` : '',
    };
  }

  return { DRAWER_RULES, channelNotchOf, channelNotchOfNote, layoutDrawerModule, layoutDrawerTop, splitNotchNotes, layoutByGrades, distributeFronts, frontAreaOf, channelCountFor, gradeOf,
    assignChannels, pickBox, autoGradeFor, gradesFromRatio, ratioOf, railOf, railKeyOf, railHardwareOf, notchNote, railLengthFor, drawerBoxDims, boxGroupsOf, railFitOf };
});
