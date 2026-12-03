      // ============================================================
      // 전역 변수 및 상수
      // ============================================================
      const CATEGORIES = [
        { id: 'sink', name: '싱크대', defaultD: 650, defaultH: 2310 },
        { id: 'island', name: '아일랜드', defaultD: 800, defaultH: 2310 },
        { id: 'wardrobe', name: '붙박이장', defaultD: 620, defaultH: 2310 },   // 2026-09-16: 600 → 620 (사장님 지시)
        { id: 'fridge', name: '냉장고장', defaultD: 700, defaultH: 2310 },
        { id: 'shoerack', name: '신발장', defaultD: 350, defaultH: 2310 },
        { id: 'vanity', name: '화장대', defaultD: 500, defaultH: 2310 },
        { id: 'storage', name: '수납장', defaultD: 400, defaultH: 2310 },
        { id: 'warehouse', name: '창고장', defaultD: 450, defaultH: 2310 },
        // 2026-10-20 TV장(거실장) — 사장님 확정(결정 카드): 기본 구성 거실장만, 깊이 400, 거실장 전체 높이 450 (정본 planner-sections.js PLANNER_CATEGORY_SECTION_OVERRIDES)
        { id: 'tvcabinet', name: 'TV장', defaultD: 400, defaultH: 2310 },
        { id: 'door', name: '도어교체', defaultD: 18, defaultH: 2310 },
        { id: 'custom', name: '비규격장', defaultD: 0, defaultH: 2310 },
      ];

      // ★ Rule 10: 균등분배 상수 (v28 업데이트)
      const DOOR_TARGET_WIDTH = 450; // 목표 도어 너비 (싱크대)
      const DOOR_MAX_WIDTH = 600; // 최대 도어 너비
      const DOOR_MIN_WIDTH = 350; // ★ 최소 도어 너비 (NEW)
      const MIN_REMAINDER = 5; // ★ 최소 잔여 (4→5, ACTIVE_RULES v28)
      const MAX_REMAINDER = 10; // 최대 잔여

      // ============================================================
      // ★ W12-1: 제조 표준 — 이 파일이 정본(single source of truth)
      // 같은 값을 다른 파일에서 다시 선언하지 말 것. 여기를 참조한다.
      // ============================================================

      // 원판 규격 (PB/MDF 공통) — 재단 배치·자재 산출이 모두 이 값을 쓴다
      const SHEET_W = 1220;
      const SHEET_H = 2440;
      const CUT_KERF = 4; // 톱날 두께

      // 몸통(카카스) 두께. 현장 기준 15T 90% / 18T 가끔 → 설계별 선택값이다.
      // 상수가 아니라 파라미터인 이유: 천판·지판 폭이 W-2T 로 파생되므로
      // 15T 는 W-30, 18T 는 W-36 이 된다. docs 의 두 공식은 모순이 아니라
      // 각 두께의 결과를 적어둔 것이다.
      const BODY_THICKNESS_DEFAULT = 15;
      const BODY_THICKNESS_OPTIONS = [15, 18];

      // ── 전체 높이(total height) — 플래너가 다루는 값 ──
      // 플래너 도면의 사각형 높이는 **전체 높이**다. 몸통(카카스)이 아니다.
      //   하부장 870 = 다리발 150 + 몸통 708 + 상판 12
      //   상부장 780 = 몸통 720 + 상몰딩 60
      //   키큰장     = 전체 - 상몰딩 - 좌대            (docs/design-rules/sink.md §5)
      // BOM(extractors.js)은 몸통 높이를 쓰므로 브리지에서 반드시 변환해야 한다.
      // 변환을 빠뜨리면 하부 +162mm, 상부 +60mm 로 전 부재가 크게 재단된다.
      const TOTAL_H_LOWER = 870;
      const TOTAL_H_UPPER = 780;
      // 2026-09-13: 상부장 기본 선반 2개. 자리는 **내경(몸통 H − 천판·지판 두께)에서 선반 두께를 뺀 높이를
      //   3등분**한 곳 — 세 칸이 같은 높이가 된다 (planner-engine calcDefaultShelves / shelvesEvenInner).
      const UPPER_SHELF_COUNT = 2;

      // 도어/몰딩/목찬넬 MDF 두께 — 몸통 두께와 무관한 별개 값이다.
      // BODY_THICKNESS 를 18 로 바꿔도 여기는 따라가지 않는다.
      const DOOR_MDF_THICKNESS = 18;
      const BACK_PANEL_THICKNESS = 3; // 뒷판 우라 MDF 3T — 2026-10-18 사장님 (예전 2.7, 거래명세서는 3T 우라)

      // 상판 두께 — 2026-10-18 사장님: 12 · 50T 두 가지 (인조대리석). 깊이는 도면 그대로, 이음은 상판 업체 판단.
      const TOP_THICKNESS_OPTIONS = [12, 50];
      /** 상판 두께 셀렉트의 <option> — 목록 밖의 옛 값(예: 18)은 지우지 않고 "옛 값"으로 보여 준다. */
      // 상판 재질별 두께 — 2026-10-18 사장님 Q8: 인조대리석 12·50 · 엔지니어드 스톤 12·20 · 세라믹 12. 첫 재질이 기본.
      //   2026-10-27 사장님 (간편 플래너 상판 설정): "18T MDF, 18T PB 추가".
      //   2026-12-03 대표님: PT 상판(포스트포밍) 30T 추가 — 석재처럼 상판 업체 발주 (nesting OUTSOURCED_TOP_MATERIALS).
      //   extractors.js BOM_TOP_MATERIALS 와 같다. 재질마다 상판 업체가 다르다 (워커 생산 설정 vendors — MDF · PB 발주처는 아직 없어 인조대리석 업체로 떨어진다 [확인 필요]).
      const TOP_MATERIALS = { '인조대리석': [12, 50], '엔지니어드 스톤': [12, 20], '세라믹': [12], 'PT': [30], 'MDF': [18], 'PB': [18] };
      function topMaterialOf(specs) {
        const m = specs && specs.topMaterial;
        return Object.prototype.hasOwnProperty.call(TOP_MATERIALS, m) ? m : '인조대리석';
      }
      function topMaterialOptionsHtml(cur) {
        const m = Object.prototype.hasOwnProperty.call(TOP_MATERIALS, cur) ? cur : '인조대리석';
        return Object.keys(TOP_MATERIALS).map((k) => `<option value="${k}" ${k === m ? 'selected' : ''}>${k}</option>`).join('');
      }
      /** 상판 두께 셀렉트의 <option> — 재질의 두께 목록. 목록 밖의 옛 값(예: 18)은 지우지 않고 "옛 값"으로 보여 준다. */
      function topThicknessOptionsHtml(cur, material) {
        const list = TOP_MATERIALS[material] || TOP_THICKNESS_OPTIONS;
        const v = parseFloat(cur);
        const opts = list.map((t) => `<option value="${t}" ${v === t ? 'selected' : ''}>${t}T</option>`);
        if (Number.isFinite(v) && !list.includes(v)) opts.push(`<option value="${v}" selected>${v}T (옛 값)</option>`);
        return opts.join('');
      }
      /**
       * 상판 발주 요청서 마감 항목 — 품목 사양에서 '' 이면 생산 설정 기본값(settings.countertop, 뒷턱 50 · 앞턱 40 · 물끊기 있음 ·
       * 옆면은 노출면만)을 따른다. 'on' · 'off' 로 품목마다 덮어쓴다. 높이 칸은 비우면 기본값.
       */
      const TOP_FINISH_DEFAULT_LABEL = { backsplashH: 50, frontLipH: 40 };
      function topToggleOptionsHtml(cur, defaultLabel) {
        const v = cur === 'on' || cur === 'off' ? cur : '';
        return [['', `기본 (${defaultLabel})`], ['on', '있음'], ['off', '없음']]
          .map(([k, label]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${label}</option>`).join('');
      }
      function topSideOptionsHtml(cur) {
        const v = cur === 'exposed' || cur === 'wall' ? cur : '';
        return [['', '기본 (벽 아니면 마감)'], ['exposed', '노출 — 마감'], ['wall', '벽 — 마감 안 함']]
          .map(([k, label]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${label}</option>`).join('');
      }

      // ★ 개수대 기본 너비 (실측 기준)
      const SINK_DEFAULT_W_SMALL = 950; // W ≤ 2500mm
      const SINK_DEFAULT_W_LARGE = 1000; // W > 2500mm

      // ★ 개수대 최대 너비
      const SINK_MAX_W = 1100;

      // ★ 고정 너비 모듈 (갭 흡수 대상 제외)
      const LT_FIXED_W = 200;
      const COOK_FIXED_W = 600;

      // ★ W10-1: 멍장(코너장) 상수 — docs/design-rules/corner.md §3 (2026-07-17 확정)
      // corner-engine.js의 Jest fallback 값과 반드시 일치할 것
      const CORNER_DRIP = 10;            // 물끊기 여유 (§3.3)
      const CORNER_WALL_GAP = 50;        // 멍장 측판-코너벽 여유 (§3.4)
      const CORNER_UPPER_MODULE = 320;   // 상부 멍 모듈값: 몸통295+도어18 → 관례 320 (§3.6)
      const CORNER_BLIND_COVER_T = 3;    // 멍 가림판 MDF 두께 (§3.5) — 2026-10-26 사장님 3T (예전 2.7T)
      const CORNER_EP_W = 20;            // 멍장 라인 EP 폭 (§3.4 예시, FINISH 'EP' defaultW와 동일)
      // W12-54: 멍장 도어 경첩을 달 목대. 멍 폭에 들어가고 BOM 부재로도 나간다 (§3.3/§3.5)
      const CORNER_HINGE_BATTEN_T = 15;  // 목대 두께 15T — 멍 폭에 더해진다
      // 2026-09-13: 목대는 **ㄱ자**다 — 몸통 깊이 전체를 가로지르는 칸막이가 아니다 (§3.5).
      //   앞다리: 정면과 나란히, 멍판 바로 뒤, 가로 60 × 15T
      //   옆다리: 도어 쪽 끝에서 깊이 방향으로 60 × 15T (경첩이 물리는 면)
      //   앞선에서 앞다리 두께 15 + 옆다리 60 = 75 만 들어가고 뒤는 트여 있다.
      //   선반은 그만큼 짧다 (기본 − 75). 멍장 하나에 한 벌 — 상부장도 같다 (2026-09-13 정정:
      //   "상부장 2개" 는 목대가 아니라 상부장 기본 선반 수였다 → UPPER_SHELF_COUNT).
      const CORNER_HINGE_BATTEN_LEG = 60;        // 앞다리 가로 = 옆다리 깊이 (재단 가로, 세로는 몸통 H)
      const CORNER_HINGE_BATTEN_DEPTH = CORNER_HINGE_BATTEN_T + CORNER_HINGE_BATTEN_LEG;   // 75
      // W12-61: 멍판 마감재(휠라/몰딩) 재단 폭. 멍 공식의 자리 60 과 다른 값이다 —
      //   마감재는 멍가림판 3T 를 덮고 붙으므로 접착면 40 을 더 문다 (100 = 40 + 60).
      const CORNER_FINISH_PART_W = 150;  // 멍판 마감재 재단 폭 (§3.3) — W12-72: 100 → 150
      // 도어 최소폭은 기존 DOOR_MIN_WIDTH(350) 재사용 (§3.4)

      const DEFAULT_SPECS = {
        layoutShape: 'I',
        doorColorUpper: '화이트',
        doorFinishUpper: '무광',
        doorColorLower: '화이트',
        doorFinishLower: '무광',
        // C2: 도어 마감 카탈로그 코드 (materials.code — YR-SM-01 · WHT …). null = 옛 방식(위 한글 색·톤이 정본).
        //     셀렉트가 바꾸면 위 doorColor*/doorFinish* 는 코드에서 파생돼 같이 채워진다 (ui-step1.js updateDoorMaterial).
        doorMaterialUpper: null,
        doorMaterialLower: null,
        topColor: '스노우',
        topThickness: 12,
        // W12-1: 몸통 두께 — 15T 기본, 18T 선택 가능 (BODY_THICKNESS_OPTIONS)
        bodyThickness: 15,
        // CD-1: 플래너가 쓰는 전체 높이 (다리발/좌대 + 몸통 + 상판/상몰딩).
        // 설계별로 바꿀 수 있다 — 몸통 두께와 같은 방식.
        lowerTotalH: 870,
        upperTotalH: 780,
        upperH: 720,
        lowerH: 870,
        moldingH: 60,
        sinkLegHeight: 150,
        handle: '찬넬 (목찬넬)',
        sink: '사각볼 850',
        faucet: '거위목 수전',
        hood: '히든 후드',
        cooktop: '인덕션',
        dishwasher: 'None',
        accessories: [{ id: Date.now(), type: 'LTMesh' }, { id: Date.now() + 1, type: 'Cutlery' }, { id: Date.now() + 2, type: 'Knife' }],
        // 실측 기준 = 분배기 기준 = 장 기준
        measurementBase: 'Left',
        distributorStart: null,
        distributorEnd: null,
        ventStart: null,
        secondaryUpperEnabled: true,
        finishLeftType: 'Filler',
        finishLeftWidth: 60,
        finishRightType: 'Filler',
        finishRightWidth: 60,
        finishCorner1Type: 'Filler',
        finishCorner1Width: 60,
        finishCorner2Type: 'Filler',
        finishCorner2Width: 60,
        topSizes: [{ w: '', d: '' }],
        effectiveUpperW: null,
        effectiveLowerW: null,
        // ★ 붙박이장 전용 설정
        curtainBoxW: 0,
        curtainBoxH: 0,
        wardrobePedestal: 60, // 좌대 높이 (기본 60mm)
        wardrobeMoldingH: 20, // 상몰딩 높이 (기본 20mm)
        // ★ 냉장고장 전용 설정 (규칙 기반)
        fridgeBrand: 'LG',
        fridgeUpperH: 400, // 상부장 높이 — 2026-10-25 사장님 확정 400 (FRIDGE_RULES.MAX_UPPER_H 와 같은 값, 예전 415)
        fridgeLowerH: 870, // 하부장 높이 (좌대 60 포함)
        fridgePedestal: 60, // 좌대 높이
        fridgeGap: 50, // 냉장고 좌우 여유 간격
        fridgeModuleD: 550, // 모듈 기본 깊이
        fridgeInstallD: 700, // 설치 필요 깊이
        // ★ 싱크대 필수장 체크 상태
        essentialLower: { sink: true, cook: true, lt: true },
        essentialUpper: { hood: true },
        upperDoorOverlap: 15, // 상부장 도어 오버랩 (기본 15mm)
        // ★ 상하부장 치수 모드: unified(통합) / split(분리)
        dimensionMode: 'unified',
        secondaryDimensionMode: 'unified', // Secondary Line 통합/분리
        // ── 하부장 구조 (layoutShape를 하부장용으로 유지)
        lowerLayoutShape: 'I',          // I / L / U
        lowerSecondaryW: '',
        lowerSecondaryH: '',
        lowerSecondaryD: '',
        lowerTertiaryW: '',
        lowerTertiaryH: '',
        lowerTertiaryD: '',
        // ── 상부장 구조 (분리 모드에서 독립)
        upperLayoutShape: 'I',          // I / L / U
        upperPrimeW: '',                // 분리 모드 상부장 가로
        upperPrimeD: '',                // 분리 모드 상부장 깊이
        upperSecondaryW: '',
        upperSecondaryH: '',
        upperSecondaryD: '',
        upperTertiaryW: '',
        upperTertiaryH: '',
        upperTertiaryD: '',
      };

      // ★ 냉장고장 규칙 상수 (업데이트)
      const FRIDGE_RULES = {
        MAX_UPPER_H: 400, // 상부장 최대 높이
        PEDESTAL_H: 60, // 좌대 높이
        LEG_H: 60, // 다리발 높이
        LOWER_BODY_H: 810, // 하부장 모듈 높이 (다리 제외)
        MODULE_D: 550, // 모듈 기본 깊이
        INSTALL_D: 700, // 설치 필요 깊이
        TOP_GAP: 15, // 냉장고 상단 간격 (고정)
        MOLDING_H: 50, // 상몰딩 기본 높이
        EL_W: 600, // 키큰장/EL장 기본 폭
        HOMECAFE_W: 600, // 홈카페장 기본 폭
        // 여유공간 기본값
        DEFAULT_GAPS: {
          LG_BUILTIN: { side: 4, between: 8 },
          LG_FREESTANDING: { side: 50, between: 0 },
          SS_BESPOKE: { side: 12, between: 10 },
          SS_INFINITE: { side: 5, between: 10 },
          SS_FREESTANDING: { side: 50, between: 0 },
        },
      };

      // ★ 냉장고장 다리 타입
      const FRIDGE_LEG_TYPES = [
        { id: 'pedestal', name: '좌대', defaultH: 60 },
        { id: 'leg', name: '다리발', defaultH: 60 },
      ];

      // ★ 냉장고 모델 데이터 (여유공간 정보 포함)
      // ★ 냉장고 모델 데이터 (개별 도어 정보 포함)
      const FRIDGE_DATA = {
        LG: {
          name: 'LG',
          categories: {
            '단독 (Fit&Max)': [
              {
                id: 'lg_300l',
                name: '단독 300L',
                w: 595,
                h: 1780,
                d: 680,
                type: 'builtin',
                line: 'fitmax',
                sideGap: 4,
                betweenGap: 8,
                units: [{ name: '300L', w: 595 }],
              },
              {
                id: 'lg_400l',
                name: '단독 400L',
                w: 595,
                h: 1850,
                d: 680,
                type: 'builtin',
                line: 'fitmax',
                sideGap: 4,
                betweenGap: 8,
                units: [{ name: '400L', w: 595 }],
              },
              {
                id: 'lg_500l',
                name: '단독 500L',
                w: 700,
                h: 1850,
                d: 730,
                type: 'builtin',
                line: 'fitmax',
                sideGap: 4,
                betweenGap: 8,
                units: [{ name: '500L', w: 700 }],
              },
              {
                id: 'lg_600l',
                name: '단독 600L',
                w: 700,
                h: 1920,
                d: 730,
                type: 'builtin',
                line: 'fitmax',
                sideGap: 4,
                betweenGap: 8,
                units: [{ name: '600L', w: 700 }],
              },
            ],
            '세트 (Fit&Max)': [
              {
                id: 'lg_set_1d1d',
                name: '1도어+1도어',
                w: 1198,
                h: 1850,
                d: 680,
                type: 'builtin',
                line: 'fitmax',
                sideGap: 4,
                betweenGap: 8,
                units: [
                  { name: '1도어', w: 595 },
                  { name: '1도어', w: 595 },
                ],
              },
              {
                id: 'lg_set_1d1d1d',
                name: '1도어×3',
                w: 1809,
                h: 1850,
                d: 680,
                type: 'builtin',
                line: 'fitmax',
                sideGap: 4,
                betweenGap: 8,
                units: [
                  { name: '1도어', w: 595 },
                  { name: '1도어', w: 595 },
                  { name: '1도어', w: 595 },
                ],
              },
              {
                id: 'lg_set_300_1d',
                name: '300+1도어',
                w: 1198,
                h: 1850,
                d: 680,
                type: 'builtin',
                line: 'fitmax',
                sideGap: 4,
                betweenGap: 8,
                units: [
                  { name: '300L', w: 595 },
                  { name: '1도어', w: 595 },
                ],
              },
              {
                id: 'lg_set_400_1d',
                name: '400+1도어',
                w: 1198,
                h: 1850,
                d: 680,
                type: 'builtin',
                line: 'fitmax',
                sideGap: 4,
                betweenGap: 8,
                units: [
                  { name: '400L', w: 595 },
                  { name: '1도어', w: 595 },
                ],
              },
              {
                id: 'lg_set_500_1d',
                name: '500+1도어',
                w: 1408,
                h: 1850,
                d: 730,
                type: 'builtin',
                line: 'fitmax',
                sideGap: 4,
                betweenGap: 8,
                units: [
                  { name: '500L', w: 700 },
                  { name: '1도어', w: 700 },
                ],
              },
              {
                id: 'lg_set_500_300',
                name: '500+300',
                w: 1303,
                h: 1850,
                d: 730,
                type: 'builtin',
                line: 'fitmax',
                sideGap: 4,
                betweenGap: 8,
                units: [
                  { name: '500L', w: 700 },
                  { name: '300L', w: 595 },
                ],
              },
              {
                id: 'lg_set_500_400',
                name: '500+400',
                w: 1303,
                h: 1850,
                d: 730,
                type: 'builtin',
                line: 'fitmax',
                sideGap: 4,
                betweenGap: 8,
                units: [
                  { name: '500L', w: 700 },
                  { name: '400L', w: 595 },
                ],
              },
              {
                id: 'lg_set_600_300',
                name: '600+300',
                w: 1303,
                h: 1920,
                d: 730,
                type: 'builtin',
                line: 'fitmax',
                sideGap: 4,
                betweenGap: 8,
                units: [
                  { name: '600L', w: 700 },
                  { name: '300L', w: 595 },
                ],
              },
              {
                id: 'lg_set_600_400',
                name: '600+400',
                w: 1303,
                h: 1920,
                d: 730,
                type: 'builtin',
                line: 'fitmax',
                sideGap: 4,
                betweenGap: 8,
                units: [
                  { name: '600L', w: 700 },
                  { name: '400L', w: 595 },
                ],
              },
            ],
            빌트인: [
              {
                id: 'lg_builtin_fridge_1d',
                name: '냉장고+1도어',
                w: 1568,
                h: 1860,
                d: 698,
                type: 'builtin',
                line: 'builtin',
                sideGap: 22,
                betweenGap: 11,
                units: [
                  { name: '냉장고', w: 897 },
                  { name: '1도어', w: 649 },
                ],
              },
              {
                id: 'lg_builtin_kimchi_1d',
                name: '김치+1도어',
                w: 1309,
                h: 1860,
                d: 698,
                type: 'builtin',
                line: 'builtin',
                sideGap: 22,
                betweenGap: 11,
                units: [
                  { name: '김치', w: 649 },
                  { name: '1도어', w: 649 },
                ],
              },
              {
                id: 'lg_builtin_fridge_kimchi',
                name: '냉장+김치',
                w: 1612,
                h: 1860,
                d: 698,
                type: 'builtin',
                line: 'builtin',
                sideGap: 22,
                betweenGap: 11,
                units: [
                  { name: '냉장', w: 897 },
                  { name: '김치', w: 649 },
                ],
              },
              {
                id: 'lg_builtin_fridge_kimchi_1d',
                name: '냉장+김치+1도어',
                w: 2272,
                h: 1860,
                d: 698,
                type: 'builtin',
                line: 'builtin',
                sideGap: 22,
                betweenGap: 11,
                units: [
                  { name: '냉장', w: 897 },
                  { name: '김치', w: 649 },
                  { name: '1도어', w: 649 },
                ],
              },
              {
                id: 'lg_builtin_1d3',
                name: '1도어×3',
                w: 2013,
                h: 1860,
                d: 698,
                type: 'builtin',
                line: 'builtin',
                sideGap: 22,
                betweenGap: 11,
                units: [
                  { name: '1도어', w: 649 },
                  { name: '1도어', w: 649 },
                  { name: '1도어', w: 649 },
                ],
              },
              {
                id: 'lg_builtin_mood',
                name: '무드냉장+무드김치',
                w: 1612,
                h: 1860,
                d: 698,
                type: 'builtin',
                line: 'builtin',
                sideGap: 22,
                betweenGap: 11,
                units: [
                  { name: '무드냉장', w: 897 },
                  { name: '무드김치', w: 649 },
                ],
              },
            ],
            프리스탠딩: [
              {
                id: 'lg_free_600_side',
                name: '냉장고600 양문형',
                w: 913,
                h: 1790,
                d: 738,
                type: 'freestanding',
                line: 'freestanding',
                sideGap: 50,
                betweenGap: 0,
                units: [{ name: '양문형600', w: 913 }],
              },
              {
                id: 'lg_free_800_side',
                name: '냉장고800 양문형',
                w: 913,
                h: 1820,
                d: 738,
                type: 'freestanding',
                line: 'freestanding',
                sideGap: 50,
                betweenGap: 0,
                units: [{ name: '양문형800', w: 913 }],
              },
              {
                id: 'lg_free_800_topbot',
                name: '냉장고800 상냉장하냉동',
                w: 913,
                h: 1820,
                d: 738,
                type: 'freestanding',
                line: 'freestanding',
                sideGap: 50,
                betweenGap: 0,
                units: [{ name: '상하냉장', w: 913 }],
              },
            ],
            모던엣지: [
              {
                id: 'lg_modern_1d1d',
                name: '모던엣지+1도어×2',
                w: 1198,
                h: 1850,
                d: 680,
                type: 'builtin',
                line: 'fitmax',
                sideGap: 4,
                betweenGap: 8,
                units: [
                  { name: '모던엣지', w: 595 },
                  { name: '1도어', w: 595 },
                ],
              },
            ],
          },
        },
        Samsung: {
          name: '삼성',
          categories: {
            'Bespoke 냉장고': [
              {
                id: 'ss_bespoke_1d',
                name: '1도어 키친핏',
                w: 595,
                h: 1853,
                d: 688,
                type: 'builtin',
                line: 'bespoke',
                sideGap: 12,
                betweenGap: 10,
                units: [{ name: '1도어', w: 595 }],
              },
              {
                id: 'ss_bespoke_2d',
                name: '2도어 키친핏',
                w: 595,
                h: 1853,
                d: 688,
                type: 'builtin',
                line: 'bespoke',
                sideGap: 12,
                betweenGap: 10,
                units: [{ name: '2도어', w: 595 }],
              },
              {
                id: 'ss_bespoke_4d',
                name: '4도어 키친핏',
                w: 912,
                h: 1853,
                d: 688,
                type: 'builtin',
                line: 'bespoke',
                sideGap: 12,
                betweenGap: 10,
                units: [{ name: '4도어', w: 912 }],
              },
            ],
            'Bespoke 김치플러스': [
              {
                id: 'ss_kimchi_1d',
                name: '1도어 키친핏',
                w: 595,
                h: 1853,
                d: 688,
                type: 'builtin',
                line: 'bespoke',
                sideGap: 12,
                betweenGap: 10,
                units: [{ name: '김치1도어', w: 595 }],
              },
              {
                id: 'ss_kimchi_3d',
                name: '3도어 키친핏',
                w: 695,
                h: 1853,
                d: 688,
                type: 'builtin',
                line: 'bespoke',
                sideGap: 12,
                betweenGap: 10,
                units: [{ name: '김치3도어', w: 695 }],
              },
              {
                id: 'ss_kimchi_4d',
                name: '4도어 키친핏',
                w: 912,
                h: 1853,
                d: 688,
                type: 'builtin',
                line: 'bespoke',
                sideGap: 12,
                betweenGap: 10,
                units: [{ name: '김치4도어', w: 912 }],
              },
            ],
            'Bespoke 키친핏 세트': [
              {
                id: 'ss_kf_2d1d',
                name: '2도어+1도어',
                w: 1200,
                h: 1853,
                d: 688,
                type: 'builtin',
                line: 'bespoke',
                sideGap: 12,
                betweenGap: 10,
                units: [
                  { name: '2도어', w: 595 },
                  { name: '1도어', w: 595 },
                ],
              },
              {
                id: 'ss_kf_4d1d',
                name: '4도어+1도어',
                w: 1517,
                h: 1853,
                d: 688,
                type: 'builtin',
                line: 'bespoke',
                sideGap: 12,
                betweenGap: 10,
                units: [
                  { name: '4도어', w: 912 },
                  { name: '1도어', w: 595 },
                ],
              },
              {
                id: 'ss_kf_4d3d',
                name: '4도어+3도어',
                w: 1617,
                h: 1853,
                d: 688,
                type: 'builtin',
                line: 'bespoke',
                sideGap: 12,
                betweenGap: 10,
                units: [
                  { name: '4도어', w: 912 },
                  { name: '3도어', w: 695 },
                ],
              },
              {
                id: 'ss_kf_4d3d1d',
                name: '4도어+3도어+1도어',
                w: 2222,
                h: 1853,
                d: 688,
                type: 'builtin',
                line: 'bespoke',
                sideGap: 12,
                betweenGap: 10,
                units: [
                  { name: '4도어', w: 912 },
                  { name: '3도어', w: 695 },
                  { name: '1도어', w: 595 },
                ],
              },
              {
                id: 'ss_kf_1d3',
                name: '1도어×3',
                w: 1805,
                h: 1853,
                d: 688,
                type: 'builtin',
                line: 'bespoke',
                sideGap: 12,
                betweenGap: 10,
                units: [
                  { name: '1도어', w: 595 },
                  { name: '1도어', w: 595 },
                  { name: '1도어', w: 595 },
                ],
              },
              {
                id: 'ss_kf_1d4',
                name: '1도어×4',
                w: 2410,
                h: 1853,
                d: 688,
                type: 'builtin',
                line: 'bespoke',
                sideGap: 12,
                betweenGap: 10,
                units: [
                  { name: '1도어', w: 595 },
                  { name: '1도어', w: 595 },
                  { name: '1도어', w: 595 },
                  { name: '1도어', w: 595 },
                ],
              },
              {
                id: 'ss_kf_max',
                name: 'Max 4도어+4도어',
                w: 1834,
                h: 1853,
                d: 688,
                type: 'builtin',
                line: 'bespoke',
                sideGap: 12,
                betweenGap: 10,
                units: [
                  { name: '4도어', w: 912 },
                  { name: '4도어', w: 912 },
                ],
              },
            ],
            'Bespoke 프리스탠딩': [
              {
                id: 'ss_bespoke_4d_free',
                name: '4도어 프리스탠딩',
                w: 912,
                h: 1853,
                d: 738,
                type: 'freestanding',
                line: 'freestanding',
                sideGap: 50,
                betweenGap: 0,
                units: [{ name: '4도어FS', w: 912 }],
              },
              {
                id: 'ss_kimchi_4d_free',
                name: '김치 4도어 프리스탠딩',
                w: 912,
                h: 1853,
                d: 738,
                type: 'freestanding',
                line: 'freestanding',
                sideGap: 50,
                betweenGap: 0,
                units: [{ name: '김치4도어FS', w: 912 }],
              },
            ],
            'Infinite Line 냉장고': [
              {
                id: 'ss_inf_1d',
                name: '1도어 키친핏',
                w: 595,
                h: 1855,
                d: 688,
                type: 'builtin',
                line: 'infinite',
                sideGap: 5,
                betweenGap: 10,
                units: [{ name: '1도어', w: 595 }],
              },
              {
                id: 'ss_inf_4d',
                name: '4도어 키친핏',
                w: 912,
                h: 1855,
                d: 688,
                type: 'builtin',
                line: 'infinite',
                sideGap: 5,
                betweenGap: 10,
                units: [{ name: '4도어', w: 912 }],
              },
            ],
            'Infinite Line 김치플러스': [
              {
                id: 'ss_inf_kimchi_1d',
                name: '1도어 키친핏',
                w: 595,
                h: 1855,
                d: 688,
                type: 'builtin',
                line: 'infinite',
                sideGap: 5,
                betweenGap: 10,
                units: [{ name: '김치1도어', w: 595 }],
              },
              {
                id: 'ss_inf_kimchi_4d',
                name: '4도어 키친핏',
                w: 912,
                h: 1855,
                d: 688,
                type: 'builtin',
                line: 'infinite',
                sideGap: 5,
                betweenGap: 10,
                units: [{ name: '김치4도어', w: 912 }],
              },
            ],
            'Infinite Line 키친핏 세트': [
              {
                id: 'ss_inf_1d1d',
                name: '1도어+1도어',
                w: 1200,
                h: 1855,
                d: 688,
                type: 'builtin',
                line: 'infinite',
                sideGap: 5,
                betweenGap: 10,
                units: [
                  { name: '1도어', w: 595 },
                  { name: '1도어', w: 595 },
                ],
              },
              {
                id: 'ss_inf_1d3',
                name: '1도어×3',
                w: 1815,
                h: 1855,
                d: 688,
                type: 'builtin',
                line: 'infinite',
                sideGap: 5,
                betweenGap: 10,
                units: [
                  { name: '1도어', w: 595 },
                  { name: '1도어', w: 595 },
                  { name: '1도어', w: 595 },
                ],
              },
              {
                id: 'ss_inf_1d4',
                name: '1도어×4',
                w: 2420,
                h: 1855,
                d: 688,
                type: 'builtin',
                line: 'infinite',
                sideGap: 5,
                betweenGap: 10,
                units: [
                  { name: '1도어', w: 595 },
                  { name: '1도어', w: 595 },
                  { name: '1도어', w: 595 },
                  { name: '1도어', w: 595 },
                ],
              },
              {
                id: 'ss_inf_4d4d',
                name: '4도어+4도어',
                w: 1834,
                h: 1855,
                d: 688,
                type: 'builtin',
                line: 'infinite',
                sideGap: 5,
                betweenGap: 10,
                units: [
                  { name: '4도어', w: 912 },
                  { name: '4도어', w: 912 },
                ],
              },
            ],
            'Infinite Line 프리스탠딩': [
              {
                id: 'ss_inf_4d_free',
                name: '4도어 프리스탠딩',
                w: 912,
                h: 1855,
                d: 738,
                type: 'freestanding',
                line: 'freestanding',
                sideGap: 50,
                betweenGap: 0,
                units: [{ name: '4도어FS', w: 912 }],
              },
            ],
            '김치플러스 스탠드': [
              {
                id: 'ss_stand_3d',
                name: '스탠드형 3도어',
                w: 595,
                h: 1380,
                d: 688,
                type: 'freestanding',
                line: 'freestanding',
                sideGap: 50,
                betweenGap: 0,
                units: [{ name: '스탠드3도어', w: 595 }],
              },
              {
                id: 'ss_stand_4d',
                name: '스탠드형 4도어',
                w: 595,
                h: 1530,
                d: 688,
                type: 'freestanding',
                line: 'freestanding',
                sideGap: 50,
                betweenGap: 0,
                units: [{ name: '스탠드4도어', w: 595 }],
              },
            ],
            양문형: [
              {
                id: 'ss_rs70',
                name: 'RS70',
                w: 912,
                h: 1780,
                d: 716,
                type: 'freestanding',
                line: 'freestanding',
                sideGap: 50,
                betweenGap: 0,
                units: [{ name: 'RS70', w: 912 }],
              },
              {
                id: 'ss_rs80f',
                name: 'RS80F',
                w: 912,
                h: 1780,
                d: 716,
                type: 'freestanding',
                line: 'freestanding',
                sideGap: 50,
                betweenGap: 0,
                units: [{ name: 'RS80F', w: 912 }],
              },
              {
                id: 'ss_rs84',
                name: 'RS84',
                w: 912,
                h: 1825,
                d: 738,
                type: 'freestanding',
                line: 'freestanding',
                sideGap: 50,
                betweenGap: 0,
                units: [{ name: 'RS84', w: 912 }],
              },
            ],
          },
        },
      };

      // ★ EL장 도어 타입 (5가지)
      const EL_DOOR_TYPES = [
        { id: 'liftup', name: '리프트업' },
        { id: 'flap', name: '플랩도어' },
        { id: 'pocket', name: '포켓도어' },
        { id: 'swing', name: '여닫이' },
        { id: 'sliding', name: '슬라이딩' },
      ];

      // ★ 도어 구분 타입 (3가지)
      const DOOR_DIVISION_TYPES = [
        { id: 'individual', name: '개별' },
        { id: 'midLower', name: '중간장ㆍ하부장' },
        { id: 'all', name: '전체' },
      ];

      // ★ 마감 타입 (몰딩, 휠라, EP, 없음)
      const FINISH_TYPES = [
        { id: 'Molding', name: '몰딩', defaultW: 60, editable: true },
        { id: 'Filler', name: '휠라', defaultW: 60, editable: true },
        { id: 'EP', name: 'EP', defaultW: 20, editable: false },
        { id: 'None', name: '없음', defaultW: 0, editable: false },
      ];

      // ★ 도어 색상 매핑
      const DOOR_COLOR_MAP = {
        화이트: '#f5f5f5',
        그레이: '#9e9e9e',
        베이지: '#d4c4b0',
        월넛: '#5d4037',
        오크: '#c4a35a',
      };

      function getDoorColor(colorName) {
        return DOOR_COLOR_MAP[colorName] || '#f5f5f5';
      }

      // ★ 하부장 모듈 타입
      const LOWER_MODULE_TYPES = [
        { id: 'default', name: '기본', defaultW: 600, color: '#6b7280', icon: '🗄️' },
        { id: 'robot', name: '로봇청소기', defaultW: 600, color: '#f59e0b', icon: '🤖' },
        { id: 'foodwaste', name: '음식물처리기', defaultW: 450, color: '#22c55e', icon: '♻️' },
        { id: 'rice', name: '밥솥', defaultW: 450, color: '#ef4444', icon: '🍚' },
      ];

