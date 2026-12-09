      // ============================================================
      // 자재 추출 클래스 (Material Extractor) V2.0
      // SKILL: material-extractor-v2.md 기반
      // ============================================================
      /**
       * W12-53: 멍장 모듈인가.
       *
       * 예전엔 id 를 `=== 'corner-blind-lower'` 로 **정확히** 비교했다. 코너가
       * 하나뿐인 ㄱ자에서는 맞았지만, ㄷ자는 한 단에 멍장이 둘이라 두 번째가 이
       * 가지에 안 걸린다. 그러면 도어가 **카카스 폭**으로 나가고(1133 → 1129)
       * 멍가림판이 통째로 빠진다 — 멍장 하나당 도어 700mm 과잉 + 2.7T 누락이라
       * 화면에는 아무 표시도 없는 오발주다.
       *
       * 접두어로 본다 — `corner-blind-lower`, `corner-blind-lower-2`,
       * `corner-blind-upper` …
       */
      function isBlindModule(mod, pos) {
        return String((mod && mod.id) || '').indexOf('corner-blind-' + pos) === 0;
      }

      // 2026-09-15: 서랍장·목찬넬·레일 규칙은 js/detaildesign/bom-drawer-rules.js 한 곳에 있다.
      //   브라우저(detaildesign.html)는 그 파일을 extractors.js 앞에 실어 전역 DadamDrawerRules 를 주고,
      //   Node 시험은 require 로 받는다. 규칙 숫자를 여기 다시 적지 않는다.
      const DrawerRules = (typeof DadamDrawerRules !== 'undefined') ? DadamDrawerRules
        : (typeof require === 'function' ? require('./bom-drawer-rules.js') : null);

      // 2026-10-19 (CAD 베타 PR3): 몸통 판재 숫자(뒷판·사쿠리·밴드·처짐방지목·천지판/선반 깊이)는
      //   js/detaildesign/assembly-rules.js 한 표에 있다. 조립 명세(bom-assembly.js)도 같은 표를 읽는다.
      //   규칙 표 없이 BOM 을 내지 않는다 — 폴백 숫자를 두지 않는다 (detaildesign.html 이 이 파일보다 먼저 싣는다).
      const AsmRules = (typeof DadamAssemblyRules !== 'undefined') ? DadamAssemblyRules
        : (typeof require === 'function' ? require('./assembly-rules.js') : null);
      const ASM = AsmRules.CARCASS;

      // 2026-09-16: 붙박이장 통 내부 구조(칸·칸막이·선반·옷봉) 규칙도 같은 방식으로 한 곳에 있다.
      //   js/detaildesign/bom-wardrobe-rules.js — 플래너도 같은 파일을 읽는다.
      const WardrobeRules = (typeof DadamWardrobeRules !== 'undefined') ? DadamWardrobeRules
        : (typeof require === 'function' ? require('./bom-wardrobe-rules.js') : null);
      /** 붙박이장 기본값 — 규칙 파일이 정본. 없으면(구형 로드) 문서값으로 버틴다. */
      // 2026-10-20: 밥솥장 규칙 — js/detaildesign/bom-rice-cabinet-rules.js (플래너와 같은 파일, 오픈장 규칙 다음에 싣는다).
      const RiceRules = (typeof DadamRiceCabinetRules !== 'undefined') ? DadamRiceCabinetRules
        : (typeof require === 'function' ? require('./bom-rice-cabinet-rules.js') : null);
      // 2026-10-20: 홈카페장 규칙 — js/detaildesign/bom-homecafe-rules.js (fridge.md §11 부재표, 플래너와 같은 파일).
      const HomecafeRules = (typeof DadamHomecafeRules !== 'undefined') ? DadamHomecafeRules
        : (typeof require === 'function' ? require('./bom-homecafe-rules.js') : null);
      // 2026-10-20: EL장 모듈 타입 — js/detaildesign/bom-el-rules.js (도어 종류만, 치수 [확인 필요]).
      const ElRules = (typeof DadamElRules !== 'undefined') ? DadamElRules
        : (typeof require === 'function' ? require('./bom-el-rules.js') : null);
      // 2026-10-26: 설비장(개수대 · 가스대 · 후드장) 규칙 — js/detaildesign/bom-fixture-cabinet-rules.js (밴드 · 선반 · 후드장 높이 · 가스대 서랍)
      const FixtureRules = (typeof DadamFixtureCabinetRules !== 'undefined') ? DadamFixtureCabinetRules
        : (typeof require === 'function' ? require('./bom-fixture-cabinet-rules.js') : null);
      // 2026-10-29: 모듈 속 부재(세로칸막이 · 선반 · 속서랍) 규칙 — js/detaildesign/bom-interior-rules.js (간편 플래너 단추, 붙박이장 규칙 다음에 싣는다)
      const InteriorRules = (typeof DadamInteriorRules !== 'undefined') ? DadamInteriorRules
        : (typeof require === 'function' ? require('./bom-interior-rules.js') : null);
      const WR_DEFAULTS = (WardrobeRules && WardrobeRules.WARDROBE_RULES)
        || { DEFAULT_D: 620, DEFAULT_H: 2310, PEDESTAL_H: 60, MOLDING_H: 20 };

      // ============================================================
      // B1: 부재 식별자 (partId) · 슬롯 — 계획 §5 B1, bom-protocol.md §7-1
      //
      //   partId = `${itemIdx}-${moduleId}-${partKey}-${n}`
      //     itemIdx   design.items 의 순번 (BOM 이 안 나오는 품목도 센다 — 문서·플래너와 같은 번호)
      //     moduleId  플래너/상세설계 모듈 id (mod.id). 없으면 `${pos|type}-${idx}`.
      //               품목 단위 마감재(EP) 행은 'ep'. id 에 '-' 가 들어갈 수 있어 partId 를 쪼개 읽지 않는다.
      //     partKey   부재 종류의 안정된 키 (아래 표). 같은 종류가 한 모듈에 여럿이면 `#k` (0부터).
      //     n         같은 (품목, 모듈, partKey) 가 되풀이될 때의 순번 — 보통 0.
      //
      //   partKey 는 플래너 디테일 모델(js/planner/planner-finish.js plannerFinishPartKeyOf)의 키와
      //   **같은 이름**을 쓴다 — `door#1`, `drawer#0`, `body:left`, `shelf#…`, `kick`, `pedestal`, `molding`,
      //   `blind#0`, `blindfin#0`, `channel:…`. 다만 BOM 행은 수량으로 묶여 있어(측판 qty 2 = 좌+우) 한 행이
      //   플래너 부재 여러 개를 대표한다. 그래서 행 키는 `body:side` 처럼 묶음 이름이고, 부재 단위 지정은
      //   BOM_PART_KEY_ALIASES 로 그 행에 닿는다 (resolveFinish 참고).
      //
      //   slot 은 planner-finish.js 의 7 슬롯 + `back`(뒷판·서랍밑판 2.7T — 칠하지 않는다). slot 이 null 인
      //   행은 없다 — 표에 없는 부재 이름은 `part:<이름>` 키 + slot null 로 떨어지지만 시험이 그걸 막는다.
      // ============================================================
      const BOM_PART_DEFS = {
        // 몸통 (PB T) — 측판은 좌·우 한 행
        '측판':            { key: 'body:side',        slot: 'body' },
        '천판':            { key: 'body:top',         slot: 'body' },
        '지판':            { key: 'body:bottom',      slot: 'body' },
        '뒷판':            { key: 'back',             slot: 'back' },
        '선반':            { key: 'shelf',            slot: 'body', indexed: true },
        '밴드':            { key: 'body:band',        slot: 'body', indexed: true },
        '밴드(보강목)':    { key: 'body:band',        slot: 'body', indexed: true },
        '밴드(처짐방지)':  { key: 'body:brace',       slot: 'body', indexed: true },
        // 멍장 ㄱ자 기둥 (corner.md §3.5.0) — 앞판 = 처짐방지 밴드 60, 그 뒤에 경첩목대 (2026-10-26 사장님)
        '밴드(처짐방지·멍장)': { key: 'body:batten-front', slot: 'body' },
        '경첩목대':          { key: 'body:batten-side',  slot: 'body' },
        // 2026-10-25 사장님: 밥솥장 슬라이딩 선반 (bom-rice-cabinet-rules.js shelfPartsOf) — 몸통 · 오픈장과 같은 색
        '밥솥장 선반':      { key: 'rice:shelf',        slot: 'body' },
        '밥솥장 보강목':    { key: 'rice:batten',       slot: 'body' },
        '밥솥장 마이다':    { key: 'rice:front',        slot: 'body' },
        '밥솥장 추가 목대': { key: 'rice:hinge-batten', slot: 'body' },
        // 2026-10-26 사장님: 하부 밥솥장(밑 서랍) 위 목대 30 × W × 18T 2장 — 도어 재질 · 색 (bom-rice-cabinet-rules LOWER_TOP_BATTEN)
        '밥솥장 위 목대':   { key: 'rice:top-batten',   slot: 'door' },
        // 전면 (MDF 18T)
        '도어':            { key: 'door',             slot: 'door', indexed: true },
        '서랍도어':        { key: 'drawer',           slot: 'drawerFront', indexed: true },
        // 서랍 상자 (PB T / 밑판 2.7T)
        '서랍전후판':      { key: 'drawerbox:fb',     slot: 'body' },
        '서랍측판':        { key: 'drawerbox:side',   slot: 'body' },
        '서랍밑판':        { key: 'drawerbox:bottom', slot: 'back' },
        '서랍 하단보강':   { key: 'drawerbox:brace',  slot: 'body' },
        '내부서랍 상판':   { key: 'innerdrawer:top',    slot: 'body' },
        '내부서랍 측판':   { key: 'innerdrawer:side',   slot: 'body' },
        '내부서랍 지판':   { key: 'innerdrawer:bottom', slot: 'body' },
        '내부서랍 밴드':   { key: 'innerdrawer:band',   slot: 'body' },
        '내부서랍 좌우몰딩': { key: 'innerdrawer:molding', slot: 'body' },
        '내부서랍 전면판': { key: 'innerdrawer:front',  slot: 'body' },
        // 2026-09-17: 붙박이장 통 내부 칸막이 (bom-wardrobe-rules.js dividersOf)
        //   중간칸막이 = 수평 판 (문서 §11 행), 세로칸막이 = 세로 판 (반 분할·옆 분할 · 2026-10-30 일반 장 모듈 속 세로칸막이 — bom-interior-rules.js)
        '중간칸막이':      { key: 'divider:h',        slot: 'body' },
        '세로칸막이':      { key: 'divider:v',        slot: 'body' },
        // 손잡이 자리 (목찬넬)
        '목찬넬':          { key: 'channel:front',    slot: 'handle' },
        '목찬넬(전면)':    { key: 'channel:front',    slot: 'handle' },
        '목찬넬(지면)':    { key: 'channel:back',     slot: 'handle' },
        // 2026-09-15: 서랍장 중간 목찬넬 (따내기 90×40 = 전면판 72 + 지면판 18) — 모듈 폭, 모듈 단위 부재
        '목찬넬(중간 전면)': { key: 'channel:mid-front', slot: 'handle' },
        '목찬넬(중간 지면)': { key: 'channel:mid-back',  slot: 'handle' },
        // 마감재 — EP·몰딩·휠라·멍판
        '상몰딩':          { key: 'molding',          slot: 'finishing' },
        '좌측몰딩':        { key: 'molding:left',     slot: 'finishing' },
        '우측몰딩':        { key: 'molding:right',    slot: 'finishing' },
        '좌측몰딩 덧대':   { key: 'molding:left-pad', slot: 'finishing' },
        '우측몰딩 덧대':   { key: 'molding:right-pad', slot: 'finishing' },
        '몰딩(좌)':        { key: 'molding:left',     slot: 'finishing' },
        '몰딩(우)':        { key: 'molding:right',    slot: 'finishing' },
        '몰딩(코너1)':     { key: 'molding:corner1',  slot: 'finishing' },
        '몰딩(코너2)':     { key: 'molding:corner2',  slot: 'finishing' },
        '휠라(좌)':        { key: 'filler:left',      slot: 'finishing' },
        '휠라(우)':        { key: 'filler:right',     slot: 'finishing' },
        '휠라(코너1)':     { key: 'filler:corner1',   slot: 'finishing' },
        '휠라(코너2)':     { key: 'filler:corner2',   slot: 'finishing' },
        'EP(좌)':          { key: 'ep:left',          slot: 'finishing' },
        'EP(우)':          { key: 'ep:right',         slot: 'finishing' },
        '멍가림판':        { key: 'blind',            slot: 'finishing', indexed: true },
        '멍판 EP':         { key: 'blind',            slot: 'finishing', indexed: true },
        '휠라(멍판)':      { key: 'blindfin',         slot: 'finishing', indexed: true },
        '몰딩(멍판)':      { key: 'blindfin',         slot: 'finishing', indexed: true },
        // 상판 — 하부 라인 한 장 (P1-3, bom-protocol.md §2 두께 · §3-1 상판)
        '상판':            { key: 'top',              slot: 'top' },
        // 바닥 마감 — 걸레받이·좌대
        '걸레받이':        { key: 'kick',             slot: 'kick' },
        '좌대 걸레받이':   { key: 'kick',             slot: 'kick' },
        '좌대 전후':       { key: 'pedestal:fb',      slot: 'kick' },
        '좌대 측':         { key: 'pedestal:side',    slot: 'kick' },
        '좌대 중간보강':   { key: 'pedestal:brace',   slot: 'kick' },
        // 띄움 시공 (2026-10-28 사장님 — 신발장): 걸레받이 자리의 가림판 (몸통 뒤 맞춤) · 줄 좌우 가림판 (몸통 바깥, assembly-rules CARCASS.FLOAT_*)
        '가림판':          { key: 'float:cover',      slot: 'kick' },
        '가림판(좌우)':    { key: 'float:side',       slot: 'finishing' },
        // 신발장 벤치 (2026-10-29 사장님 "키큰장 사이 벤치 450" · "앉는 판 + 목대"): 앉는 판 = MDF 도어 재질 (마감재와 같은 색), 목대 = PB (몸통)
        '벤치 앉는 판':    { key: 'bench:seat',       slot: 'finishing' },
        '벤치 목대':       { key: 'bench:cleat',      slot: 'body' },
        // 신발장 키큰장 도어 전신거울 (2026-10-29 사장님) — 유리라 칠하지 않는다 (뒷판처럼 slot back — 도어 색이 덮어쓰지 않게)
        '거울':            { key: 'mirror',           slot: 'back' },
      };

      /**
       * 2026-11-06 사장님 (작업지시서 마무리 「몰딩 · 걸레받이 · 목찬넬 색」 → 도어 색을 따라감):
       *   디테일 모델에 제 색이 없는 이 부재들은 그 자리의 도어 색(디테일 모델 부재 > 모듈 > 섹션 > 품목)을 받는다.
       *   몰딩 = 마감재 칸에서 이름에 몰딩이 든 부재 (상몰딩 · 좌우측몰딩 · 덧대 · 코너 · 멍판), 걸레받이 = kick 키 (걸레받이 · 좌대 걸레받이),
       *   목찬넬 = 손잡이 칸 전부. EP · 휠라 · 멍가림판 · 좌대 · 가림판 · 내부서랍 좌우몰딩(몸통)은 그대로다.
       */
      const BOM_TRIM_FOLLOWS_DOOR = Object.freeze(Object.keys(BOM_PART_DEFS).reduce((m, name) => {
        const d = BOM_PART_DEFS[name];
        if ((d.slot === 'finishing' && /몰딩/.test(name)) || d.key === 'kick' || d.slot === 'handle') m[name] = true;
        return m;
      }, {}));

      /** 2026-10-20: 아일랜드 몸통 깊이는 사장님 값 대기 — 측판 비고에 붙인다 (extract 'island'). */
      const BOM_ISLAND_DEPTH_NOTE = '[확인 필요] 아일랜드 몸통 깊이';
      /** 2026-10-20: 도어교체 품목이 내는 판 — 도어·서랍 전면 (extract 'door'). */
      const BOM_DOOR_ONLY_SLOTS = ['door', 'drawerFront'];

      /** 부재 이름 → {key, slot, indexed}. 표에 없으면 `part:<이름>` + slot null (시험이 잡는다). */
      function bomPartDefOf(part) {
        const def = BOM_PART_DEFS[part];
        if (def) return def;
        return { key: 'part:' + String(part || '').trim().replace(/\s+/g, '_'), slot: null, fallback: true };
      }

      // ============================================================
      // P1-1: 키큰장 단 판별 — 싱크대 하부 라인의 `type:'tall'` 모듈은 하부장이 아니다 (sink.md §5).
      //
      // 플래너 브리지(ui-step1.js _convertPlannerModules)는 키큰장 스택의 단(하부장·중간장·상부장)을
      // 각각 `pos:'lower', type:'tall'` 로 보내고, 단이 짊어진 부위를 `heightParts` 에 남긴다
      // (mockup-structure.html stackForArea: 맨 아래 단만 pedestalH, 맨 위 단만 moldingH, 중간은 둘 다 0).
      // 상세설계 화면의 키큰장(ui-workspace.js addTallModule)은 단이 없는 **한 장** — heightParts 가 없다.
      //
      //   'bottom'  좌대를 짊어진 단 — 목찬넬·좌대가 여기
      //   'middle'  좌대도 상몰딩도 없는 단 — 푸쉬 도어
      //   'top'     상몰딩을 짊어진 단 — 푸쉬 도어·상몰딩
      //   'single'  단 정보가 없는 통짜 키큰장 — 좌대·상몰딩 모두 (상세설계 화면 · 옛 저장 설계)
      //   null      키큰장이 아니다
      // 멍장 키큰장(corner-blind, blindKind 'tall')도 단이다 — 폭이 걸레받이에 세 번 더해지는 같은 결함이 있었다.
      // ============================================================
      /**
       * 상판이 지나가는 멍장 벽 띄움 (2026-12-02 대표님 「띄움 폭을 더하기」 — corner.md §3.4) — 하부 멍장 몸통은 코너 벽에서 띄움만큼
       *   떨어져 서지만 상판은 그 틈 위를 지나 벽까지 간다. 그래서 상판 폭(모듈 폭 합)에 띄움을 더한다. 하부 멍장만 (상부 · 키큰장 멍장 아님).
       *   값 = 브리지가 실은 mod.blindWallGap (플래너가 정한 값, 0 이면 0), 없으면 엔진 기본 CORNER_WALL_GAP (기존 플래너는 늘 기본 띄움).
       */
      function bomBlindTopGapOf(mod) {
        if (!isBlindModule(mod, 'lower') || mod.blindKind === 'tall') return 0;
        const g = mod.blindWallGap;
        if (g != null && Number.isFinite(Number(g)) && Number(g) >= 0) return Number(g);
        return typeof CORNER_WALL_GAP !== 'undefined' ? CORNER_WALL_GAP : 50;
      }
      function bomTallTierOf(mod) {
        if (!mod) return null;
        if (mod.type !== 'tall' && mod.blindKind !== 'tall') return null;
        const hp = mod.heightParts;
        if (!hp || typeof hp !== 'object') return 'single';
        const ped = parseFloat(hp.pedestalH);
        const mold = parseFloat(hp.moldingH);
        const hasPed = Number.isFinite(ped) && ped > 0;
        const hasMold = Number.isFinite(mold) && mold > 0;
        if (hasPed && hasMold) return 'single';
        if (hasPed) return 'bottom';
        if (hasMold) return 'top';
        return 'middle';
      }

      const BOM_TALL_TIER_LABEL = { bottom: '하부단', middle: '중간단', top: '상부단', single: '' };

      // 2026-10-24 사장님 (키큰장 조합) "싱크 서랍장 규칙 그대로": 키큰장 서랍은 **바닥에 닿는 단**(하부단 · 통짜)에만 —
      //   단 몸통이 하부장 몸통 자리다. 중간 · 상부 단의 서랍은 규칙이 없다 (부재를 내지 않고 측판 비고에 남긴다).
      function bomTallDrawerTier(mod) {
        const tier = bomTallTierOf(mod);
        return !!(mod && mod.isDrawer && (tier === 'bottom' || tier === 'single'));
      }
      /**
       * 띄움 서랍 맨 아래 전면 내림 — 2026-12-07 대표님 「옆 도어처럼 15내림」: 띄움 시공 바닥 줄의 서랍(하부장 서랍장 ·
       *   키큰장 맨 아래 서랍 단)은 옆 띄움 도어(상부장 짜임 — 몸통 밑으로 upperDoorOverlap, 기본 15 내림)와 아랫선을 맞춘다.
       *   맨 아래 전면만 그만큼 길어진다. 띄움이 아니거나 서랍이 아니면 0.
       */
      function bomFloatDrawerDropOf(mod, specs) {
        if (!mod || mod.pos !== 'lower' || !mod.isDrawer || !(AsmRules.floatHOf(specs) > 0)) return 0;
        if (bomTallTierOf(mod) && !bomTallDrawerTier(mod)) return 0;
        return parseFloat(specs && specs.upperDoorOverlap) || 15;
      }
      const BOM_TALL_DRAWER_TIER_NOTE = '[확인 필요] 키큰장 서랍은 맨 아래 단만 — 이 단의 서랍 전면·박스는 내지 않는다 (sink.md §5.1)';

      // 2026-10-25 사장님: 밥솥장 슬라이딩 선반 언더레일 길이 — 서랍과 같은 규칙 (모듈 깊이 − 50 이하의 최대 규격, 모자라면 가장 짧은 규격).
      //   자재 행(선반 D = 레일 − 10)과 철물 행(레일 1 SET)이 같은 함수를 쓴다.
      function bomRiceRailLengthOf(mod) {
        const D = parseFloat(mod && mod.d) || 0;
        const len = DrawerRules ? DrawerRules.railLengthFor(D) : null;
        if (len !== null && len !== undefined) return len;
        return DrawerRules ? DrawerRules.DRAWER_RULES.RAIL_LENGTHS[0] : 250;
      }

      // ============================================================
      // 상몰딩 · 걸레받이 · 목찬넬 EP 조각 — 2026-10-26 사장님 확정 (예전: 걸레받이만 원판 2440 단위, 2026-10-20 카드 「꺾임에서 나누기」).
      //   "상몰딩, 걸레받이, 목찬넬은 자동으로 최대 2400, 최소 1000 이상, 최대 길이로 하되 최소 길이 조건은 맞추어야함.
      //    하나의 품목에 상몰딩의 높이가 다른 경우는 없음."
      //   "자르는 건 모듈길이별로 잘라야해, 예) 600장 +500 이라면 1100으로 잘라서 넣어야함. 그리고 최소 길이는 800이상으로 변경해줘."
      //   깊이가 다른 키큰장이 상부장 사이에 설 때 · 신발장 · 수납장 — "상몰딩, 걸레받이, 목찬넬 조건 적용".
      //   같은 답에서 그대로 둔 Claude 제안 ① ④, 같은 날 고쳐 답한 ③:
      //   ① 자리(조각을 붙이는 곧은 구간)는 벽마다, 실제로 붙는 길이다. 벽 = 모듈 앞면 방향 _place.front (자리가 없는 옛 설계는 한 벽).
      //      하부 라인(걸레받이 · 목찬넬)은 하부장 사이가 1mm 넘게 비면(키큰장 단 · 쿡탑장 · 상자 모듈이 서거나 빈 자리) 자리를 나눈다 —
      //      거기에는 붙일 장이 없다. 자리가 없는 설계는 배열 순서로 보고, 세지 않는 모듈이 사이에 서면 나눈다.
      //      상몰딩은 빈 자리 · 후드 · 깊이가 같은 키큰장을 예전처럼 건너 잇는다 (bomSinkMoldingPlanOf, 2026-10-26 확정 그대로).
      //   ③ 자리 전체가 2400 이하면 한 장. 800 보다 짧은 자리는 — 같은 날 사장님이 고쳐 답함 "800 보다 짧으면 그 길이 그대로 내는게 아니라
      //      최소 800이상의 길이가 되어야한다는 거지" — **800 한 장으로 내고 현장에서 자른다** (예: 상부장 600 하나 → 800 발주, 붙는 길이 600).
      //      모듈 경계로 800~2400 을 못 맞춰 남는 짧은 조각(2400 + 500)도 800 으로 낸다. 3D · 조립 명세는 붙는 길이 그대로 그린다.
      //      예외 — 같은 날 사장님 "800보다 작지만 깊이가 구분되는 모듈이라면 800이하도 가능.": 한 줄에서 이웃 모듈과 깊이(mod.d) · 앞면이
      //      달라 자리가 나뉘면("깊이가 다르면 따로 함" 과 같은 원칙) 그 자리는 짧아도 붙는 길이 그대로 낸다 (depthBound → linePiecesOf keepShort).
      //      키큰장(깊이가 다른)이 사이에 서서 나뉜 양옆 자리 · 홀로 짧은 줄 · 남는 조각은 그대로 800. 키큰장 제 상몰딩 · 좌대 걸레받이 · 단 목찬넬은
      //      모듈 행(addTallTierParts)이라 이 규칙을 타지 않는다 — 제 폭 그대로.
      //      두 번째 예외 — 2026-10-26 사장님 "600 그대로" (쌓기 칸에서 끊긴 짧은 목찬넬): 하부 밥솥장이 쌓인 서랍 모듈(stackTop) 칸에서 끊긴
      //      목찬넬 자리는 깊이 예외와 똑같이 짧아도 붙는 길이 그대로 낸다 (stackBound → linePiecesOf keepShort, 그 칸에 닿은 자리 양쪽).
      //   ④ 깊이가 다른 키큰장 양옆은 서로 다른 자리다 (상몰딩 1200 · 1200 → 1200 두 장, 하부 라인의 걸레받이 · 목찬넬도 키큰장 양옆이 따로).
      //   조각 나누기 = assembly-rules.js linePiecesOf (조립 명세 runsOf 가 같은 계획을 받아 3D 에 같은 이음매를 놓는다).
      //   걸레받이카바 개수는 그대로다 — 자재 행 전체 길이(발주 조각 길이 × 수량 합)로 센다.
      // ============================================================
      /** 플래너 브리지가 실은 자리(_place)가 있는가 — 진행 방향 · 앞면 방향 · 평면 중심 */
      function bomPlacedOf(m) {
        const p = m && m._place;
        return !!p && Array.isArray(p.run) && Array.isArray(p.front)
          && Number.isFinite(Number(p.cx)) && Number.isFinite(Number(p.cy));
      }
      const bomWidthOf = (m) => parseFloat(m && m.w) || 0;
      /** 모듈의 벽 열쇠 — 앞면 방향, 자리가 없으면 '-' (한 벽) */
      const bomWallKeyOf = (m) => (bomPlacedOf(m) ? m._place.front.join(',') : '-');
      /**
       * 벽 위 자리 — 중심을 진행 방향에 투영한 a…b, 앞면 = 중심을 앞면 방향에 투영 + 깊이 / 2, 윗면 = z0 + h.
       * 1mm 안은 같다 (조립 명세 runsOf 의 '붙어 있다'와 같은 허용).
       */
      function bomRunSegOf(m) {
        const p = m._place;
        const c = Number(p.cx) * Number(p.run[0]) + Number(p.cy) * Number(p.run[1]);
        return {
          m, a: c - bomWidthOf(m) / 2, b: c + bomWidthOf(m) / 2,
          d: parseFloat(m.d) || 0,
          front: Number(p.cx) * Number(p.front[0]) + Number(p.cy) * Number(p.front[1]) + (Number(p.d) || 0) / 2,
          top: (Number(p.z0) || 0) + (Number(p.h) || 0),
        };
      }
      /** 자리의 단위 하나 — 모듈 (후드 자리 포함) */
      const bomModuleUnitOf = (m) => ({ len: bomWidthOf(m), ids: [String(m.id)], kind: m.type === 'hood' ? 'hood' : 'module' });

      /**
       * 상자 모듈 (오픈장 · 밥솥장 · 플래너 홈카페장 · EL장) — extract() 가 카테고리 추출기 앞에서 걷어내는 모듈과 같은 판별
       *   (extractOpenCabinets · extractRiceCabinets · extractHomecafes · extractEls). 하부 라인 길이에 들지 않는다 (예전과 같다).
       */
      function bomIsBoxModule(m) {
        if (!m) return false;
        const OR = (typeof DadamOpenCabinetRules !== 'undefined' && DadamOpenCabinetRules)
          || (typeof window !== 'undefined' && window.DadamOpenCabinetRules) || null;
        return !!((OR && OR.isOpenCabinet(m))
          || (RiceRules && RiceRules.isRiceCabinet(m))
          || (HomecafeRules && String(m.moduleKind || '') === HomecafeRules.RULES.KIND)
          || (ElRules && ElRules.isEl(m)));
      }

      /**
       * 이웃 두 모듈의 깊이 · 앞면이 같은가 (1mm 안) — 다르면 한 장이 곧게 못 지나 자리를 나눈다 (2026-10-26 "800보다 작지만 깊이가 구분되는
       *   모듈이라면 800이하도 가능." · "깊이가 다르면 따로 함"). 깊이(mod.d)는 둘 다 있을 때만, 앞면은 둘 다 자리(_place)가 있을 때만 본다.
       *   후드 자리(type hood)는 몸통이 없는 칸이라 깊이를 보지 않는다 — "상몰딩은 후드라고 해서 구별 하지 않음".
       */
      function bomSameDepthOf(a, b) {
        const da = parseFloat(a && a.d), db = parseFloat(b && b.d);
        if (da > 0 && db > 0 && Math.abs(da - db) > 1) return false;
        if (bomPlacedOf(a) && bomPlacedOf(b)) return Math.abs(bomRunSegOf(a).front - bomRunSegOf(b).front) <= 1;
        return true;
      }
      /** 깊이를 보는 모듈 — 후드 자리는 빼고 */
      const bomDepthRefOf = (m) => !!m && m.type !== 'hood';

      /**
       * 줄 모듈 → 자리들 (①). 벽마다, 벽 안에서는 진행 방향 자리 순서로 붙어 있는(1mm 안) 모듈끼리 한 자리.
       *   이웃 모듈의 깊이 · 앞면이 다르면(bomSameDepthOf) 거기서도 나누고, 그렇게 나뉜 자리에 depthBound 를 단다 (③ 예외 — 짧아도 그대로).
       *   자리가 없는 모듈(옛 설계 · 사선 줄)은 한 벽('-') — 배열 순서로 보고 세지 않는 모듈(counts 거짓)이 사이에 서면 나눈다.
       *   stop 이 참인 세지 않는 모듈(목찬넬의 하부 밥솥장 stackTop 칸)에 닿은 자리에는 stackBound 를 단다 — 2026-10-26 사장님 "600 그대로"
       *   (쌓기 칸에서 끊긴 짧은 목찬넬, depthBound 와 같은 keepShort). 닿음 = 자리 끝과 그 칸 끝이 1mm 안 (자리가 없으면 배열에서 바로 이웃).
       * @param {object[]} mods    줄 후보 모듈 (배열 순서)
       * @param {(m: object) => boolean} counts  자리를 이루는 모듈
       * @param {(m: object) => boolean} [stop]  자리를 끊고 닿은 자리를 짧아도 그대로 두는 칸 (세지 않는 모듈 중)
       * @returns {Array<{wall:string, units:Array<{len:number, ids:string[], kind:string}>, depthBound?:boolean, stackBound?:boolean}>}
       *   벽 순서 = 모듈이 처음 나온 순서
       */
      function bomLinePlacesOf(mods, counts, stop) {
        const order = [];
        const byWall = new Map();
        (mods || []).forEach((m) => {
          if (!m) return;
          const k = bomWallKeyOf(m);
          if (!byWall.has(k)) { byWall.set(k, []); order.push(k); }
          byWall.get(k).push(m);
        });
        const places = [];
        order.forEach((wall) => {
          const list = byWall.get(wall);
          let cur = null, ref = null;
          /** 새 자리 — 깊이가 달라 나누면 앞뒤 자리 둘 다 depthBound */
          const open = (byDepth) => {
            if (byDepth && cur) cur.depthBound = true;
            cur = { wall, units: [] };
            if (byDepth) cur.depthBound = true;
            places.push(cur);
            ref = null;
          };
          const add = (m) => {
            if (cur && ref && bomDepthRefOf(m) && !bomSameDepthOf(ref, m)) open(true);
            cur.units.push(bomModuleUnitOf(m));
            if (bomDepthRefOf(m)) ref = m;
          };
          const isStop = (m) => !!stop && !counts(m) && !!stop(m);
          if (wall === '-') {
            let afterStop = false;   // 바로 앞 칸이 stop 이었다 — 다음에 여는 자리가 그 칸에 닿는다
            list.forEach((m) => {
              if (!counts(m)) {
                if (isStop(m) && cur) cur.stackBound = true;
                afterStop = isStop(m);
                cur = null; ref = null;
                return;
              }
              if (!(bomWidthOf(m) > 0)) return;
              if (!cur) { open(false); if (afterStop) cur.stackBound = true; }
              afterStop = false;
              add(m);
            });
            return;
          }
          // stop 칸 — 자리 끝이 그 칸 시작에, 자리 시작이 그 칸 끝에 1mm 안으로 닿으면 그 자리는 stackBound
          const stops = list.filter((m) => isStop(m) && bomWidthOf(m) > 0).map(bomRunSegOf);
          const stopAt = (x, side) => stops.some((st) => Math.abs(st[side] - x) <= 1);
          let end = -Infinity;
          list.filter((m) => counts(m) && bomWidthOf(m) > 0).map(bomRunSegOf).sort((x, y) => x.a - y.a).forEach((g) => {
            if (!cur || g.a - end > 1) {
              if (cur && stopAt(end, 'a')) cur.stackBound = true;
              open(false);
              if (stopAt(g.a, 'b')) cur.stackBound = true;
            }
            add(g.m);
            end = Math.max(end, g.b);
          });
          if (cur && stopAt(end, 'a')) cur.stackBound = true;
        });
        return places;
      }

      /**
       * 자리들에 조각을 단다 — assembly-rules.js linePiecesOf (total · offsets · pieces · fallback · inside).
       *   깊이가 달라 나뉜 자리(depthBound)는 짧아도 붙는 길이 그대로 (keepShort — 2026-10-26 "800보다 작지만 깊이가 구분되는 모듈이라면 800이하도 가능.")
       *   하부 밥솥장 쌓기 칸에서 끊긴 목찬넬 자리(stackBound)도 같다 (keepShort — 2026-10-26 사장님 "600 그대로")
       */
      function bomPlanPlaces(places) {
        return (places || []).map((pl) => Object.assign({}, pl, AsmRules.linePiecesOf(pl.units.map((u) => u.len), { keepShort: !!(pl.depthBound || pl.stackBound) })))
          .filter((pl) => pl.pieces.length);
      }

      /**
       * 800 보다 짧은 조각 — 800 으로 내고 현장에서 붙는 길이로 자른다 (2026-10-26 사장님 "800 보다 짧으면 그 길이 그대로 내는게 아니라
       * 최소 800이상의 길이가 되어야한다는 거지"). 자리 전체가 짧을 때(상부장 600 하나 · 키큰장 한쪽 600)와 경계가 모자라 남는 조각(2400 + 500).
       */
      const BOM_LINE_PIECE_SITE_NOTE = `${ASM.LINE_PIECE_MIN}보다 짧은 조각 — ${ASM.LINE_PIECE_MIN}으로 내고 현장에서 자름`;
      /** 2400 을 넘는 단위(모듈 · 빈 자리 · 모듈이 없는 옛 설계의 품목 폭)를 그 안에서 자른 조각 — 정한 규칙이 없다 */
      const BOM_LINE_PIECE_CHECK_NOTE = `[확인 필요] ${ASM.LINE_PIECE_MAX} 을 넘는 단위를 모듈 안에서 ${ASM.LINE_PIECE_MAX} 마다 자름`;

      /**
       * 조각 → 행. 같은 발주 길이(order)는 한 행에 수량으로, 긴 것부터 (예전 벽마다 행과 같은 꼴). 현장에서 자르는 조각(site)과
       * 모듈 안에서 자른 조각(inside)은 같은 길이라도 따로 행 — 비고가 그 조각에만 붙게.
       *   비고: 벽이 둘 이상이면 `벽 n개`, 자리가 벽보다 많으면 `자리 n곳`(키큰장 · 빈 자리에서 끊김),
       *   한 자리를 나눴으면 `2400 넘으면 모듈 경계에서 나눔 (조각 800~2400)`, 아니면 `벽마다 한 장` · `자리마다 한 장`.
       *   + site 면 BOM_LINE_PIECE_SITE_NOTE, inside 면 BOM_LINE_PIECE_CHECK_NOTE.
       * @param {object[]} places  bomPlanPlaces 결과
       * @returns {Array<{len:number, qty:number, note:string, site:boolean, inside:boolean, pieces:Array<{place:object, piece:object}>}>}
       *   len = 발주 길이 (BOM 행), pieces = 그 행의 조각 (계획 순서 — 조립 명세가 이 순서로 #k 를 붙인다)
       */
      function bomLinePieceRowsOf(places) {
        const ps = places || [];
        const rows = new Map();
        let pieces = 0;
        ps.forEach((pl) => pl.pieces.forEach((p) => {
          const key = `${p.order}|${p.site ? 1 : 0}|${p.inside ? 1 : 0}`;
          if (!rows.has(key)) rows.set(key, { len: p.order, site: !!p.site, inside: !!p.inside, pieces: [] });
          rows.get(key).pieces.push({ place: pl, piece: p });
          pieces++;
        }));
        const walls = new Set(ps.map((pl) => pl.wall)).size;
        const split = pieces > ps.length;
        const base = [
          walls > 1 ? `벽 ${walls}개` : '',
          ps.length > walls ? `자리 ${ps.length}곳` : '',
          split ? `${ASM.LINE_PIECE_MAX} 넘으면 모듈 경계에서 나눔 (조각 ${ASM.LINE_PIECE_MIN}~${ASM.LINE_PIECE_MAX})`
            : ps.length > 1 ? (ps.length > walls ? '자리마다 한 장' : '벽마다 한 장') : '',
        ];
        return [...rows.values()]
          .sort((a, b) => b.len - a.len || Number(a.site) - Number(b.site) || Number(a.inside) - Number(b.inside))
          .map((r) => Object.assign(r, {
            qty: r.pieces.length,
            note: base.concat([r.site ? BOM_LINE_PIECE_SITE_NOTE : '', r.inside ? BOM_LINE_PIECE_CHECK_NOTE : '']).filter(Boolean).join(' · '),
          }));
      }

      /** 키큰장 단의 상몰딩 높이 — 단이 짊어진 값(heightParts.moldingH), 없으면 품목 상몰딩(specs.moldingH), 없으면 60 (sink.md §5) */
      function bomTallMoldingHOf(mod, specs) {
        const hp = (mod && mod.heightParts && typeof mod.heightParts === 'object') ? mod.heightParts : {};
        const n = (v, d) => { const x = parseFloat(v); return Number.isFinite(x) && x >= 0 ? x : d; };
        return n(hp.moldingH, n(specs && specs.moldingH, 60));
      }

      /**
       * 품목 상몰딩 높이 — specs.moldingH, 비었으면 60 (sink.md §5). **0 은 "없음"** 이다 (플래너 높이 구성 · 간편 플래너 "상몰딩 없음").
       *   예전엔 `parseFloat(specs.moldingH) || 60` 이라 0 이 60 으로 떨어져, 상몰딩을 뺀 설계에도 60 상몰딩이 나갔다 (2026-10-27).
       *   산출은 그대로 20 이상일 때만 (moldingH >= 20).
       */
      function bomItemMoldingHOf(specs) {
        const x = parseFloat(specs && specs.moldingH);
        return Number.isFinite(x) && x >= 0 ? x : 60;
      }

      /** 싱크대 규칙(extractSink)으로 상부 라인 상몰딩을 내는 품목 — sinkMoldingPlanOf 가 이 품목만 계획한다 */
      const BOM_SINK_MOLDING_CATEGORIES = ['sink', 'island', 'custom', 'door', 'fridge'];

      /**
       * 싱크 상몰딩 자리 (bomSinkMoldingPlanOf) — 벽마다, 키큰장에서 끊기면 그 양옆이 따로. 사장님 확정:
       *   2026-10-26 "상부장이 있다면 위에는 상몰딩이 있다고 보면됨. 가능한 이어지게." — 한 벽의 가장 바깥 상부장 두 끝 사이를 잇는다.
       *     상부 모듈 폭(후드 자리 type hood 포함 — 2026-10-25 "후드라고 해서 구별 하지 않음")에 그 벽 상부장 사이 빈 자리(빈 벽 · 창문)를
       *     더한다. 바깥 상부장 밖으로는 늘리지 않는다.
       *   2026-10-26 "벽을 기준으로 나눠야함." — 상부장이 두 벽(ㄱ자 상부)에 걸치면 목찬넬처럼 벽마다 따로. 벽 = 모듈 앞면 방향
       *     _place.front (걸레받이 · 목찬넬 bomLinePlacesOf 와 같다), 모서리는 그 자리에 선 모듈(멍장)의 벽 몫.
       *   2026-10-26 "깊이가 다르면 따로 함." — 빈 자리에 키큰장이 서 있으면 깊이(mod.d)가 다를 때 잇지 않는다 — 키큰장 상부단이
       *     제 상몰딩을 따로 낸다 (addTallTierParts, sink.md §5.1). 깊이가 같으면 그 키큰장 위까지 잇고, 그 키큰장 상부단은
       *     상몰딩을 따로 내지 않는다 (addTallMoldingPart). 한 장이 곧게 지나가야 하므로 앞면 · 윗면 높이 · 몰딩 높이도 같을 때만 잇는다 —
       *     깊이만 같고 이 셋 중 하나가 다르면 정해지지 않았으므로 예전처럼 따로 (사장님께 여쭐 것).
       *   2026-10-26 사장님 확정 — "깊이가 같은 키큰장이 상부장 사이가 아니라 줄 끝에 붙어 있으면, 상몰딩을 그 키큰장 위까지 이을까요?"
       *     "잇는다." — 가장 바깥 상부장의 시작 · 끝에 붙은(1mm 안) 키큰장 스택도 같은 검사(깊이 · 앞면 · 윗면 높이 · 몰딩 높이)를 지나면
       *     그 폭만큼 늘리고 joinedTalls 에 든다. 그 스택에 또 붙은 스택도 같은 검사로 이어간다.
       *     줄 끝에서 떨어져 선 스택 · 다른 벽 · 깊이가 다른 스택은 잇지 않는다 (예전과 같다). 상부장이 없는 벽은 그대로 (상몰딩이 없다).
       *   2026-10-26 사장님 확정 (조각, 위 bomLinePlacesOf 머리 주석) — 잇지 않은 빈 자리(깊이가 다른 키큰장)는 그 양옆을 **다른 자리**로
       *     나눈다 (④, 예전엔 양옆 폭을 더해 한 행이었다). 자리 안의 단위 = 상부 모듈 · 후드 자리 · 이은 빈 자리 · 이은 키큰장 스택 —
       *     조각은 이 단위 경계에서만 자른다 (assembly-rules.js linePiecesOf).
       *   벽 위 자리 = bomRunSegOf. 키큰장 단은 브리지가 스택 바닥(z0 0)에 싣는다 — 스택 윗면 = 같은 자리 단 높이 합.
       *   모듈 하나라도 자리(_place)가 없으면(상세설계 화면 · 옛 payload) 벽 · 사이를 알 수 없어 배열 순서 한 자리 (예전 폭 합 한 장과 같은 길이).
       * @param {object[]} uppers  상부 라인 모듈 (pos upper, 후드 자리 포함)
       * @param {object[]} talls   키큰장 단 모듈 (bomTallTierOf — 상자 모듈 단도 넣는다)
       * @param {object} specs     품목 스펙 (상몰딩 높이)
       * @returns {{places:Array<{wall:string, units:Array<{len:number, ids:string[], kind:string}>}>, lens:number[], joinedTalls:string[]}}
       *   places = 자리 (벽 순서, 벽 안은 진행 순서), lens = 자리마다 길이, joinedTalls = 이어진 키큰장 스택의 단 id 전부
       */
      function bomSinkMoldingPlanOf(uppers, talls, specs) {
        const ups = (uppers || []).filter(Boolean);
        const done = (places, joinedTalls) => {
          const ps = places.map((pl) => Object.assign(pl, { units: pl.units.filter((u) => u.len > 0) })).filter((pl) => pl.units.length);
          return { places: ps, lens: ps.map((pl) => Math.round(pl.units.reduce((s, u) => s + u.len, 0))).filter((l) => l > 0), joinedTalls };
        };
        if (!ups.length) return done([], []);
        if (!ups.every(bomPlacedOf)) {
          // 자리를 몰라 배열 순서 한 줄 — 이웃 상부장 깊이가 다르면 거기서만 나눈다 (bomLinePlacesOf 와 같은 깊이 원칙)
          return done(bomLinePlacesOf(ups.map((m) => Object.assign({}, m, { _place: null })), () => true), []);
        }
        const same = (a, b) => Math.abs(a - b) <= 1;
        const epH = bomItemMoldingHOf(specs);
        const walls = new Map();
        ups.forEach((m) => {
          if (!walls.has(bomWallKeyOf(m))) walls.set(bomWallKeyOf(m), []);
          walls.get(bomWallKeyOf(m)).push(bomRunSegOf(m));
        });
        const places = [];
        const joinedTalls = [];
        walls.forEach((segs, wall) => {
          // 그 벽의 키큰장 스택 — 같은 자리(진행 방향 두 끝)의 단 묶음, 상몰딩은 맨 위 단(상부단 · 통짜)이 짊어진다
          const stacks = [];
          (talls || []).filter((t) => bomPlacedOf(t) && bomWallKeyOf(t) === wall).map(bomRunSegOf).forEach((t) => {
            const st = stacks.find((x) => same(x.a, t.a) && same(x.b, t.b));
            if (st) st.tiers.push(t); else stacks.push({ a: t.a, b: t.b, tiers: [t] });
          });
          /** 키큰장 스택이 상부장들(us)과 한 장으로 곧게 이어지는가 — 깊이 · 앞면 · 윗면 높이 · 몰딩 높이가 모두 같다 */
          const matches = (st, us) => {
            const crown = st.tiers.find((t) => { const tier = bomTallTierOf(t.m); return tier === 'top' || tier === 'single'; });
            if (!crown) return false;
            const stackTop = st.tiers.reduce((s, t) => s + (Number(t.m._place.h) || 0), 0);
            return us.every((u) => same(crown.d, u.d) && same(crown.front, u.front) && same(stackTop, u.top))
              // 몰딩 높이 — 2026-10-26 사장님 "하나의 품목에 상몰딩의 높이가 다른 경우는 없음." 검사는 그대로 둔다 (다른 값이 오면 예전처럼 따로)
              && epH >= 20 && Math.abs(bomTallMoldingHOf(crown.m, specs) - epH) < 0.5;
          };
          /** 깊이가 같은 키큰장 스택을 잇는다 — 양옆 상부장과 맞고(matches), 스택이 빈 자리 안에 있을 때만 */
          const joinable = (st, left, right, g0, g1) => !(st.a < g0 - 1 || st.b > g1 + 1) && matches(st, [left, right]);
          const join = (st) => st.tiers.forEach((t) => joinedTalls.push(String(t.m.id)));
          const tallUnit = (st, a, b) => ({ len: b - a, ids: st.tiers.map((t) => String(t.m.id)), kind: 'tall' });
          /** 이은 빈 자리 g0…g1 의 단위 — 빈 칸 · 그 안에 선 이은 키큰장 스택마다 한 칸 (1mm 이하 조각은 옆 칸에 붙인다) */
          const gapUnits = (g0, g1, inGap) => {
            const cells = [];
            let x = g0;
            inGap.slice().sort((p, q) => p.a - q.a).forEach((st) => {
              const a = Math.max(x, st.a), b = Math.min(g1, st.b);
              if (b <= a) return;
              if (a > x) cells.push({ a: x, b: a, st: null });
              cells.push({ a, b, st });
              x = b;
            });
            if (g1 > x) cells.push({ a: x, b: g1, st: null });
            const out = [];
            cells.forEach((c) => {
              const prev = out[out.length - 1];
              if (prev && (c.b - c.a <= 1 || prev.b - prev.a <= 1)) {
                prev.b = c.b;
                if (!prev.st) prev.st = c.st;
                return;
              }
              out.push(Object.assign({}, c));
            });
            return out.map((c) => (c.st ? tallUnit(c.st, c.a, c.b) : { len: c.b - c.a, ids: [], kind: 'gap' }));
          };
          segs.sort((x, y) => x.a - y.a);
          const wallPlaces = [{ wall, units: [bomModuleUnitOf(segs[0].m)] }];
          let last = segs[0];
          let ref = bomDepthRefOf(segs[0].m) ? segs[0].m : null;   // 깊이를 견줄 앞 상부장 (후드 자리는 빼고)
          segs.slice(1).forEach((g) => {
            const g0 = last.b, g1 = g.a;
            const inGap = g1 - g0 > 1 ? stacks.filter((st) => st.a < g1 - 1 && st.b > g0 + 1) : [];
            if (g1 - g0 > 1 && !inGap.every((st) => joinable(st, last, g, g0, g1))) {
              // ④ 잇지 않는 키큰장(깊이가 다름 · 한 장이 곧게 못 지남)이 선 빈 자리 — 양옆은 다른 자리 (짧으면 800 — 깊이 예외가 아니다)
              wallPlaces.push({ wall, units: [] });
              ref = null;
            } else if (ref && bomDepthRefOf(g.m) && !bomSameDepthOf(ref, g.m)) {
              // 2026-10-26 "800보다 작지만 깊이가 구분되는 모듈이라면 800이하도 가능." — 이웃 상부장의 깊이 · 앞면이 다르면 한 장이 곧게
              //   못 지난다 ("깊이가 다르면 따로 함" 과 같은 원칙): 다른 자리, 사이 빈 자리는 잇지 않는다. 두 자리 모두 depthBound (짧아도 그대로)
              wallPlaces[wallPlaces.length - 1].depthBound = true;
              wallPlaces.push({ wall, units: [], depthBound: true });
            } else if (g1 - g0 > 1) {
              wallPlaces[wallPlaces.length - 1].units.push(...gapUnits(g0, g1, inGap));
              inGap.forEach(join);
            }
            wallPlaces[wallPlaces.length - 1].units.push(bomModuleUnitOf(g.m));
            if (bomDepthRefOf(g.m)) ref = g.m;
            if (g.b > last.b) last = g;
          });
          // 2026-10-26 사장님 확정 "잇는다." — 줄 끝(가장 바깥 상부장의 끝 · 시작)에 붙은 키큰장 스택도 그 폭만큼 잇는다.
          //   비교는 그 끝 상부장과 (빈 자리와 같은 matches). 이은 스택 끝에 또 붙은 스택도 이어간다 (dir +1 = 끝 쪽, −1 = 시작 쪽)
          const used = new Set();
          const touchingAt = (at, dir, ref) => stacks.find((s) => !used.has(s) && same(dir > 0 ? s.a : s.b, at) && matches(s, [ref])) || null;
          [[last, 1], [segs[0], -1]].forEach(([ref, dir]) => {
            let at = dir > 0 ? ref.b : ref.a;
            for (let st = touchingAt(at, dir, ref); st; st = touchingAt(at, dir, ref)) {
              used.add(st);
              if (dir > 0) wallPlaces[wallPlaces.length - 1].units.push(tallUnit(st, st.a, st.b));
              else wallPlaces[0].units.unshift(tallUnit(st, st.a, st.b));
              at = dir > 0 ? st.b : st.a;
              join(st);
            }
          });
          places.push(...wallPlaces);
        });
        return done(places, joinedTalls);
      }

      /** 싱크 상몰딩 길이 합 — 자리마다 길이(bomSinkMoldingPlanOf)를 더한 값 */
      function bomSinkMoldingLenOf(uppers, talls, specs) {
        return bomSinkMoldingPlanOf(uppers, talls, specs).lens.reduce((s, l) => s + l, 0);
      }

      /** 키큰장 단이 목찬넬을 짊어지는가 — 바닥 단(하부단·통짜) + 목찬넬 손잡이 스펙. 도어 H·처짐방지·목찬넬 부재가 이걸 본다. */
      function bomTallTierHasChannel(tier, specs) {
        return bomTallTierGrounded(tier) && String((specs && specs.handle) || '').includes('목찬넬');
      }
      /** 바닥에 닿는 단(하부단 · 통짜) — 찬넬을 짊어지는 자리 (bomTallTierHasChannel 의 단 판정 그대로) */
      function bomTallTierGrounded(tier) {
        return tier === 'bottom' || tier === 'single';
      }
      /**
       * 품목 손잡이의 찬넬 종류 — 'wood' 목찬넬 · 'c' C찬넬 · null 그 밖 (스마트바 · 푸쉬 도어 …).
       *   목찬넬 판정은 예전 그대로 includes('목찬넬') — 값은 specs.handle ('찬넬 (목찬넬)' · 'C찬넬', config-constants FurnitureOptionCatalog handle).
       */
      function bomChannelHandleOf(specs) {
        const h = String((specs && specs.handle) || '');
        if (h.includes('목찬넬')) return 'wood';
        return h.includes('C찬넬') ? 'c' : null;
      }
      /**
       * 품목 손잡이의 측판 따내기 — 목찬넬 70 × 40 · C찬넬 65 × 28 (2026-12-09 대표님 「1. 추천」 ① — 목찬넬과 같은 짜임).
       *   몸통 측판 비고 · 앞 밴드 · 처짐방지목 · 세로칸막이 · 속서랍 윗선 · 멍가림판 · 서랍 박스 칸이 이 값을 쓴다.
       *   하부장 도어 높이(H − 30)와 MDF 목찬넬 부재는 이걸 보지 않는다 — 예전 판정(includes('목찬넬')) 그대로.
       *   키큰장 단 도어(bomTallTierDoorH)는 2026-12-09 대표님 — C찬넬 바닥 단도 H − 30 (bomTallTierChannelDoor).
       * @returns {{kind:string, label:string, topH:number, d:number, midH:(number|null)}|null}  bom-drawer-rules channelNotchOf
       */
      function bomChannelNotchOf(specs) {
        return DrawerRules ? DrawerRules.channelNotchOf(bomChannelHandleOf(specs)) : null;
      }
      /** 예전 부름(true = 목찬넬)과 따내기 값을 같은 꼴로 */
      const bomNotchArg = (channel) => (channel === true ? (DrawerRules ? DrawerRules.channelNotchOf('wood') : null) : (channel || null));
      /**
       * 키큰장 「푸쉬로 여는 도어」 — 2026-12-08 대표님 (② 안 「푸쉬 도어는 따로 줄」, hardware.md §2 손잡이).
       *   품목 손잡이가 찬넬(목찬넬 · C찬넬)이어도 키큰장에서 찬넬이 달리는 곳은 바닥 단뿐이다 — 그 밖의 도어는 푸쉬로 연다:
       *     · 찬넬을 짊어지지 않는 단(가운데 · 위 단)의 여닫이 도어
       *     · 합친 도어 (bomTallDoorMergeOf) — 찬넬 단을 낀 합치기는 그 단의 찬넬을 빼고 푸쉬, 가운데 + 위는 본디 푸쉬
       *   단 판정은 bomTallTierHasChannel 과 같은 것(bomTallTierGrounded)을 쓴다. 손잡이 줄(extractHandles)이 이 도어를 「푸쉬」 줄로 따로 센다.
       *   범위는 키큰장 단의 여닫이 도어뿐 — 하부장 · 상부장 · 서랍 단 · 플랩 · 상자 단 · 띄움 시공 · 스마트바 품목의 셈은 그대로다.
       * @param {object|null} merge bomTallDoorMergeOf 결과 (합쳐진 위 단 role 'none' 은 도어가 없어 부르는 쪽이 먼저 거른다)
       */
      function bomTallPushDoorOf(mod, specs, merge) {
        if (!mod || mod.pos !== 'lower' || !bomChannelHandleOf(specs)) return false;
        const tier = bomTallTierOf(mod);
        if (!tier || AsmRules.floatHOf(specs) > 0) return false;
        if (mod.isDrawer || mod.isOpen || mod.isEL || mod.moduleKind || mod.doorOpen === 'up' || mod.doorType) return false;
        if (merge && merge.merged) return merge.role === 'door';
        return !bomTallTierGrounded(tier);
      }

      /**
       * 처짐방지목(밴드(처짐방지)) — **폭 문턱을 넘는 모듈에만 1장, 모듈 중앙**. 2026-09-19 사장님 확정.
       *
       *   상부장            W ≥ 700 → 1장, 미만 → 없음
       *   하부장·키큰장 단  W ≥ 800 → 1장, 미만 → 없음
       *
       * 문턱은 **장수**가 아니라 **들어가느냐 마느냐**의 조건이다. 도어 분배가 350~600 이라 문턱을 넘는
       * 모듈은 전부 양문이므로, 이 규칙은 "양문이면 도어 두 장이 맞닿는 가운데 한 장" 과 같은 말이다.
       * 단문 모듈(400·600 …)에는 들어가지 않는다.
       *
       * 그때까지는 문턱 **이상이면 2장, 미만이면 1장** 이었다. 그래서 단문에도 한 장이 나갔고, 양문에는
       * 두 장이 나가 3D 가 그 둘을 폭의 1/3·2/3 — 도어 한 장씩의 가운데 뒤 — 에 세웠다. 양문 캐비닛에서
       * 세로 부재가 설 자리는 가운데 한 곳뿐이라 실물에 없는 그림이었다 (원장 P2-6 이 자리를
       * `[확인 필요] 실제 조립 위치` 로 남겨 둔 곳이다 — scene-bom-ledger.md §4 항목 6).
       *
       * 자리(중앙)는 BOM 이 정하지 않는다 — 3D(`mockup-structure.html addBraces`)가 같은 결정을 그린다.
       */
      // 문턱(상부 700 · 하부 800)과 판정은 assembly-rules.js (CARCASS.BRACE_W_MIN_*, braceQtyOf).
      const bomBraceQtyOf = AsmRules.braceQtyOf;
      /**
       * 2026-10-25 사장님 D2 (b): **전부 서랍인 서랍장**(위 칸도 서랍)에는 처짐방지목을 넣지 않는다.
       *   처짐방지목은 양문 두 장이 맞닿는 가운데 뒤에 서는 부재인데, 서랍장에는 맞닿는 도어가 없고 앞선 가운데에
       *   세우면 서랍 박스를 막는다. 위 도어 + 아래 서랍은 그대로 (자리는 D2 의 남은 질문).
       * @param {object|null} layout  drawerLayoutOf 결과
       */
      const bomAllDrawers = (layout) => !!(layout && layout.fronts && layout.fronts.length && layout.fronts[0].kind === 'drawer');
      /**
       * 위 서랍 + 아래 도어 처짐방지목 (2026-11-05 사장님 「아래 도어 칸에만」) — 지판 위에서 서랍 밑까지: 목찬넬이면 중간 따내기 아랫선
       *   (목찬넬 ㄴ자 지면판 밑), 아니면 위 서랍 존 밑. 몸통 처짐방지목 식(H − 2T − 상단 따내기)에서 뺄 길이(braceCut 자리)를 낸다.
       *   조립은 보통처럼 지판 위에 세운다 (bom-assembly body:brace).
       * @param {object} L  drawerLayoutOf (drawerTop)
       */
      function bomDrawerTopBraceCutOf(L, H, T, channel) {
        const cn = bomNotchArg(channel);   // 2026-12-09: 목찬넬 · C찬넬 따내기 (bomChannelNotchOf)
        const mid = (L.channels || []).find((c) => c.kind === 'mid');
        const top = cn && cn.midH > 0 && mid ? mid.y + mid.notchH : (L.fronts[0] && L.fronts[0].zone ? L.fronts[0].zone.bottom : 0);
        const full = cn ? H - T * 2 - cn.topH : H - T * 2;
        return Math.max(0, full - (H - T - top));
      }
      /**
       * 2026-10-29 사장님 (간편 플래너 세로칸막이 · 속서랍 — bom-interior-rules.js): 모듈 속 부재 표시 { mids, cols, inner } 또는 null.
       *   표시가 있는 모듈은 사람이 속을 정했다 — 선반 수도 구조 그대로(mod.shelfCount)이고 싱크 상부 2 · 하부 1 고정을 타지 않는다.
       */
      const bomInteriorOf = (mod) => (InteriorRules && mod ? InteriorRules.normalize(mod.interior) : null);
      /** 속서랍 구역 (붙박이장 속서랍 규칙 — 통 내경 W − 2T · 통 깊이 modD). 속서랍이 없으면 null */
      const bomInnerZoneOf = (mod, W, modD, T) => {
        const it = bomInteriorOf(mod);
        return it && it.inner > 0 ? InteriorRules.innerZoneOf({ W, D: modD, T, inner: it.inner, doorCount: mod.doorCount, hingeSide: mod.hingeSide }) : null;   // 몰딩은 경첩 쪽만 (2026-11-01)
      };
      /** 처짐방지목 밑단을 올릴 높이 — 속서랍이 있으면 그 구역(350 × 단수 + 상판), 처짐방지목은 속서랍 상판 위부터 (2026-10-29 사장님) */
      const bomBraceCutOf = (mod, W, modD, T) => { const L = bomInnerZoneOf(mod, W, modD, T); return L ? L.totalH : 0; };
      /** 2026-10-30 세로칸막이 배치 (bom-interior-rules interiorLayoutOf — 나뉜 칸 · 칸막이 높이). 칸막이가 없으면 null */
      const bomDividerLayoutOf = (mod, W, H, modD, T, topCut) => {
        const it = bomInteriorOf(mod);
        if (!it || !(it.mids > 0)) return null;
        return InteriorRules.interiorLayoutOf({ H, W, D: modD, T, shelves: Math.max(0, Math.round(Number(mod.shelfCount) || 0)), mids: it.mids, cols: it.cols, inner: it.inner, xs: it.xs, ys: it.ys, topCut });
      };
      /** 가운데 세로칸막이가 처짐방지목 자리를 차지하나 — 그러면 처짐방지목을 뺀다 (2026-10-30 사장님 「가운데 칸막이가 있으면 처짐방지목 빼기」) */
      const bomBraceOffOf = (mod, W, T) => { const it = bomInteriorOf(mod); return !!(it && it.mids > 0 && InteriorRules.columnsOf(W, T, it.mids, it.xs).braceOff); };
      /** 2026-10-25 사장님: 위 도어 + 아래 서랍은 두 몸통 — 서랍 모듈 행의 module 이름 (붙박이장 `-서랍모듈` 과 같은 꼴) */
      const bomDrawerModLabel = (modLabel, layout) => (layout && layout.split ? `${modLabel}-서랍모듈` : modLabel);

      // 2026-10-19: 기둥·배관 따내기 비고 — "따내기 좌측판 80×350 뒤·아래". 위치 말은 플래너 따내기 칸
      //   (js/planner/planner-cutout.js PLANNER_CUTOUT_PANELS) 과 같다. 판에서 본 격자 열·행이다.
      const BOM_CUTOUT_PANELS = {
        left: { label: '좌측판', cols: ['뒤', '가운데', '앞'], rows: ['아래', '가운데', '위'] },
        right: { label: '우측판', cols: ['뒤', '가운데', '앞'], rows: ['아래', '가운데', '위'] },
        top: { label: '천판', cols: ['좌', '가운데', '우'], rows: ['뒤', '가운데', '앞'] },
        bottom: { label: '지판', cols: ['좌', '가운데', '우'], rows: ['뒤', '가운데', '앞'] },
      };
      function bomCutoutNoteOf(c) {
        const P = c && BOM_CUTOUT_PANELS[c.panel];
        const col = P && P.cols[Number(c.col)];
        const row = P && P.rows[Number(c.row)];
        if (!P || !col || !row || !(Number(c.w) > 0) || !(Number(c.h) > 0)) return '';
        return `따내기 ${P.label} ${Number(c.w)}×${Number(c.h)} ${col}·${row}`;
      }

      // 키큰장 단의 도어 높이 (sink.md §5.1) — 목찬넬 단만 H−30 (목찬넬 틈, 하부장과 같다), 나머지(푸쉬)는 H−4 (도어 간격 4).
      // 자재 행(addTallTierParts)과 경첩 수(HardwareExtractor.extractHinges)가 **같은 함수**를 쓴다 — 경첩이 하부장 가정
      // (H−30)으로 도어 높이를 따로 셈해 푸쉬 단 경첩 수가 어긋나던 결함(bom-protocol.md §4-1).
      // 2026-12-09 대표님: C찬넬 바닥 단(측판 따내기가 걸리는 단)도 목찬넬처럼 H − 30 (bomTallTierChannelDoor).
      //   합친 도어(bomTallDoorMergeOf — 푸쉬)도 같은 식으로 셈한다 — C찬넬 단을 낀 합친 도어도 아래 끝 = 몸통 바닥 (목찬넬과 같다).
      function bomTallTierDoorH(mod, tier, specs) {
        const H = parseFloat(mod && mod.h) || 0;
        return bomTallTierChannelDoor(tier, specs) ? H - 30 : H - 4;
      }
      /** 키큰장 단 도어가 찬넬 틈(H − 30)을 두는가 — 바닥 단(하부단 · 통짜) + 목찬넬 · C찬넬 손잡이 (2026-12-09 대표님 — C찬넬도 목찬넬처럼) */
      function bomTallTierChannelDoor(tier, specs) {
        return bomTallTierGrounded(tier) && !!bomChannelHandleOf(specs);
      }
      /** 단 도어 밑단 자리 (몸통 밑에서) — 갭만 둔 도어(H − 4)는 위아래 2 씩, 목찬넬 단(H − 30)은 밑단 = 몸통 바닥 (bom-assembly.js doorYOf 와 같은 답) */
      function bomTallTierDoorY0(H, doorH) {
        return doorH === H - ASM.DOOR_GAP ? ASM.DOOR_GAP / 2 : 0;
      }

      // ============================================================
      // 키큰장 단 「합친 도어」 — 2026-12-07 대표님 (sink.md §5.1 「도어 합치기」).
      //   이웃한 단 구간(아래+가운데 · 가운데+위 · 셋 다)의 도어를 한 장으로: 구간 맨 아래 도어의 아래 끝 ~ 맨 위 도어의 위 끝.
      //   새 숫자는 없다 — 단 도어 식(bomTallTierDoorH · bomTallTierDoorY0)에서 나온다 (세 단 801 · 979 · 400 몸통, 목찬넬 · C찬넬이면 1778 · 1375 · 2178 — C찬넬은 2026-12-09).
      //   찬넬 단(아래 단 — 목찬넬 · C찬넬)을 낀 합치기는 합친 도어가 **푸쉬** — 그 단의 목찬넬 부재 · 측판 따내기를 빼고 도어 아래 끝은 그대로.
      //   값 = 모듈 doorMerge { role, span } (브리지 ui-step1.js 가 구조 s.doorMerge 를 그대로 옮긴다):
      //     role  'door' = 구간 맨 아래 단 — 합친 도어 한 장을 이 단이 낸다 / 'none' = 그 위 단 — 도어 · 경첩을 내지 않는다
      //     span  구간의 단들 아래 → 위 [{ h 몸통 높이, pedestalH 좌대(맨 아래 단만), kind 'door' = 여닫이 도어 단, doors 도어 수, hinge 외짝 경첩 'left'|'right' }]
      //   단마다 따로 셈해도(단 모듈 TT- 는 모듈 하나씩 온다) 같은 답이 나오게, 합칠지는 span 과 품목 스펙만으로 정한다. 그 뒤 이 단이 값과 같은지 본다.
      //   합치지 않는 경우 (값을 쓰지 않고 까닭을 알린다): 여닫이 도어 단이 아닌 단(서랍 · 오픈 · 가전 · 밥솥 · 플랩 …)이 낌 · 단끼리 도어 수 / 경첩 방향이 다름 ·
      //     합친 높이가 BOM_DOOR_MERGE_MAX_H 를 넘음 · 띄움 시공(단 도어 식이 다르다 — 정해지지 않았다) · 이 단이 값과 다름.
      //   경첩 수는 기존 규칙 그대로(합친 높이로 셈), 경첩 **위치** 규칙은 정하지 않았다 — 「합친 도어 — 단 이음 자리 경첩 확인」 을 알린다.
      // ============================================================
      const BOM_DOOR_MERGE_MAX_H = 2420;
      const BOM_DOOR_MERGE_CHECK = '합친 도어 — 단 이음 자리 경첩 확인';
      /**
       * @returns {null | {merged:false, reason:string} | {merged:true, role:'door'|'none', doorH:number, y0:number, tiers:number, dropChannel:boolean}}
       *   null = 값 없음 (예전과 같다). doorH = 합친 도어 재단 높이, y0 = 도어 밑단 (맨 아래 단 몸통 밑에서), dropChannel = 이 단의 목찬넬을 뺀다
       */
      function bomTallDoorMergeOf(mod, specs) {
        const dm = mod && mod.doorMerge;
        if (!dm || typeof dm !== 'object') return null;
        const tier = bomTallTierOf(mod);
        if (!tier) return null;
        const off = (reason) => ({ merged: false, reason });
        const span = Array.isArray(dm.span) ? dm.span : [];
        if ((dm.role !== 'door' && dm.role !== 'none') || span.length < 2 || span.some((t) => !t || typeof t !== 'object')) return off('합치기 값(doorMerge)을 읽지 못했습니다');
        // ── 구간 판정 — span 과 스펙만 본다 (구간의 어느 단이 셈해도 같은 답) ──
        const hs = span.map((t) => parseFloat(t.h));
        if (hs.some((h) => !(h > 0)) || span.some((t, i) => i > 0 && parseFloat(t.pedestalH) > 0)) return off('합치기 값(doorMerge)의 단 높이 · 좌대가 맞지 않습니다');
        const other = span.find((t) => t.kind !== 'door');
        if (other) return off(`여닫이 도어 단이 아닌 단(${other.kind || '?'})이 구간에 있습니다`);
        const doors = Number(span[0].doors);
        if ((doors !== 1 && doors !== 2) || span.some((t) => Number(t.doors) !== doors)) return off('단끼리 도어 수가 다릅니다');
        if (doors === 1 && (['left', 'right'].indexOf(span[0].hinge) < 0 || span.some((t) => t.hinge !== span[0].hinge))) return off('단끼리 경첩 방향이 다릅니다');
        if (AsmRules.floatHOf(specs) > 0) return off('띄움 시공 키큰장은 도어 합치기 규칙이 정해지지 않았습니다');
        // 합친 높이 = 맨 아래 도어 아래 끝 ~ 맨 위 도어 위 끝. 맨 위 단은 좌대가 없어 늘 푸쉬 단이다
        const last = hs.length - 1;
        const loH = bomTallTierDoorH({ h: hs[0] }, parseFloat(span[0].pedestalH) > 0 ? 'bottom' : 'middle', specs);   // 2026-12-09: C찬넬 바닥 단도 목찬넬처럼 H − 30 (아래 끝 = 몸통 바닥)
        const hiH = bomTallTierDoorH({ h: hs[last] }, 'middle', specs);
        const y0 = bomTallTierDoorY0(hs[0], loH);
        const doorH = hs.reduce((a, h) => a + h, 0) - y0 - (hs[last] - bomTallTierDoorY0(hs[last], hiH) - hiH);
        if (doorH > BOM_DOOR_MERGE_MAX_H) return off(`합친 도어 높이 ${doorH} 가 ${BOM_DOOR_MERGE_MAX_H} 을 넘습니다`);
        // ── 이 단이 값과 같은가 (도어 수 · 경첩 · 몸통 높이 · 좌대, 여닫이 도어 단) ──
        const ownDoors = mod.doorCount || 0;
        const swing = !mod.isDrawer && !mod.isOpen && !mod.isEL && !mod.moduleKind && !isBlindModule(mod, 'lower') && mod.doorOpen !== 'up' && !mod.doorType && ownDoors > 0;
        if (!swing) return off('이 단은 여닫이 도어 단이 아닙니다');
        const grounded = tier === 'bottom';
        const same = (t, i) => Math.abs(hs[i] - (parseFloat(mod.h) || 0)) <= 0.5 && Number(t.doors) === ownDoors && (doors === 2 || t.hinge === mod.hingeSide)
          && (parseFloat(t.pedestalH) > 0) === grounded;
        const mine = dm.role === 'door' ? same(span[0], 0) : span.some((t, i) => i > 0 && same(t, i));
        if (tier === 'single' || !mine) return off('이 단이 합치기 값(doorMerge)과 다릅니다');
        return { merged: true, role: dm.role, doorH, y0, tiers: span.length, dropChannel: dm.role === 'door' && bomTallTierHasChannel(tier, specs) };
      }

      // ============================================================
      // B3: 단순 상자 카테고리 — 신발장·화장대·수납장·창고장 (simple-categories.md §6, 계획 §5 B3)
      //
      // 네 카테고리는 싱크대와 같은 **범용 워크스페이스**(상부 + 하부 2행 + 키큰장, simple-categories.md §3)를 쓰고
      // DEFAULT_SPECS(상부 720 · 하부 870 · 상몰딩 60 · 다리발 150 · 좌우 휠라 60, §2)를 그대로 상속한다. 모듈 모양도
      // 싱크대와 같다 — ui-workspace.js addStorageModule/addModuleAtGap/addTallModule 이 `pos upper|lower · type storage|tall ·
      // w/h/d · isDrawer/drawerCount · doorCount` 를 만들고, 플래너 브리지(ui-step1.js _convertPlannerModules)는 isOpen ·
      // shelfCount · heightParts 를 더한다. 그래서 몸통 부재표는 bom-protocol.md §3-1(싱크대 상부장·하부장)과
      // sink.md §5.1(키큰장 단, addTallTierParts 그대로)을 **준용**하고, 싱크대에만 있는 것(개수대·쿡탑·상판·코너 마감)은
      // 내지 않는다. 카테고리 차이는 아래 표의 상수뿐이라 추출기는 하나(extractSimpleBox)다.
      //
      //   label      품목 라벨 (data-constants.js CATEGORIES 의 name)
      //   defaultD   하부 모듈 깊이 폴백 — mod.d → item.d → 이 값 (simple-categories.md §1 기본 깊이)
      //   upperD     상부 모듈 깊이 폴백 (ui-workspace.js addStorageModule 의 295 — 싱크대와 같다)
      //   shelfSpace 선반 기본 개수 규칙 — 모듈에 shelfCount 가 없을 때. null 이면 싱크 규칙(상부 2 · 하부 1 · 키큰장 1).
      //              신발장은 플래너 선반 분배 규칙(js/planner/planner-engine.js calcDefaultShelves,
      //              MASTER_RULES.SHELF_SPACE_MIN/MAX_SHOE = 180~350)으로 몸통 H 에서 센다 — 얕은 칸이 촘촘한 장이라
      //              싱크 규칙(2/1)이면 칸이 대부분 비어 나간다 (simple-categories.md §5 "오픈선반").
      //
      // categoryId 는 data-constants.js CATEGORIES 의 id 그대로다 (`shoerack`·`vanity`·`storage`·`warehouse`).
      // 플래너 프리셋 이름 `shoe`(ui-step1.js fullHeightPresets · planner-engine.js section) 는 품목 id 가 아니라 여기 없다.
      // 문서(simple-categories.md)에 없는 값은 싱크·붙박이장 규칙을 빌리고 행 비고에 [확인 필요] 를 남긴다 — 목록은 §6.5.
      // ============================================================
      // 2026-10-13 사장님: 선반 기본 개수는 플래너 규칙(calcDefaultShelves)과 같다 — 상부장 2, 그 밖은 칸 간격
      //   일반 300~450 · 신발장 150~300 (예전 신발장 180~350, 나머지는 싱크 규칙 하부 1 · 키큰장 1 을 빌렸다).
      const BOM_SHELF_SPACE_GENERAL = { min: 300, max: 450 };
      const BOM_UPPER_SHELF_COUNT = 2;
      const BOM_SIMPLE_CATEGORY_RULES = {
        // 2026-10-28 사장님 (간편 플래너 신발장 모듈): 신발장 상부장 깊이 350 — 하부와 같은 깊이 (예전 295, 싱크 상부와 같았다)
        shoerack:  { label: '신발장', defaultD: 350, upperD: 350, shelfSpace: { min: 150, max: 300 } },
        vanity:    { label: '화장대', defaultD: 500, upperD: 295, shelfSpace: BOM_SHELF_SPACE_GENERAL },
        storage:   { label: '수납장', defaultD: 400, upperD: 295, shelfSpace: BOM_SHELF_SPACE_GENERAL },
        warehouse: { label: '창고장', defaultD: 450, upperD: 295, shelfSpace: BOM_SHELF_SPACE_GENERAL },
        // 2026-10-20 TV장 — 깊이 400 사장님 확정(결정 카드). 선반 칸 간격은 수납장 규칙 준용 [확인 필요] (simple-categories.md §1)
        tvcabinet: { label: 'TV장', defaultD: 400, upperD: 295, shelfSpace: BOM_SHELF_SPACE_GENERAL },
      };

      /**
       * 신발장 품목 기본값 — 2026-10-28 사장님 (간편 플래너 신발장 모듈 · 띄움 시공):
       *   하부장 높이 = 바닥~윗면 1000 (띄움 · 상판 포함 — 싱크 870 과 같은 잼, 띄움 200 이면 몸통 800 · 상판 18T 면 782) ·
       *   띄움 시공 기본 200 (설계마다 바꾼다) · 상판은 있을 때 기본 18T MDF.
       *   품목 스펙(lowerH · floatH · topMaterial · topThickness)을 만드는 쪽(플래너 · 모듈 라이브러리)이 이 값을 쓴다 — BOM 은 스펙을 읽는다.
       */
      const BOM_SHOERACK_DEFAULTS = Object.freeze({ lowerH: 1000, floatH: 200, topMaterial: 'MDF', topThickness: 18 });
      /**
       * 단순 상자 품목 상판 깊이 = 몸통 + 앞 자리 — 2026-10-28 사장님 "380 = 몸통 + 앞 자리" (싱크 상판 "도면 깊이 그대로"와 같은 식,
       *   단순 상자 품목은 품목 깊이가 몸통이라 배치 공간 앞 자리를 더한다). 앞 자리 = 물끊기 10 + 도어 자리 20
       *   (js/planner/planner-engine.js MASTER_RULES.CORNER_DRIP + DOOR_SEAT_D — 시험이 대조한다).
       */
      const BOM_SIMPLE_TOP_FRONT = 30;
      /** 상판 두께 — 품목 스펙 topThickness, 0 이면 상판 없음 (2026-10-28 신발장 — 상판이 없는 장). 값이 없으면 12 (DEFAULT_SPECS) */
      function bomSimpleTopTOf(specs) {
        const v = parseFloat(specs && specs.topThickness);
        return Number.isFinite(v) && v >= 0 ? v : 12;
      }
      /** 띄움 시공 서랍장 — 정한 규칙이 없다 (하부장 짜임 그대로 낸다) */
      const BOM_FLOAT_DRAWER_NOTE = '[확인 필요] 띄움 시공 서랍장 — 규칙 없음 (하부장 짜임 그대로)';
      /** 좌우 가림판 비고 — 끝 마감재 종류별 (CARCASS.FLOAT_SIDE_D_MINUS) */
      const BOM_FLOAT_SIDE_NOTE = Object.freeze({
        filler: '쫄 뒤 — 깊이 몸통 − 40 (쫄 몸통 안 35 + 여유 5)',
        molding: '몰딩 안쪽 — 깊이 몸통 − 5 (몰딩 36 중 몸통 안 11, 여유 5)',
        none: '끝 마감재 없음 — 깊이 = 배치 공간 (몸통 + 앞 자리)',
      });
      /**
       * 바닥 줄 끝 모듈 그 쪽(side)에 붙은 도면 마감재 (specs.drawnFinishes — 상부 것은 빼고). 위치가 있으면 모듈 끝과 1mm 안
       *   (모듈 _x · 마감재 x · W 는 같은 플래너 좌표), 모듈 위치가 없는 옛 도면이면 배치 공간 끝(edge)이 그 쪽인 것. 없으면 null.
       */
      function bomFloatEndFinishOf(mod, side, fins) {
        const x0 = mod && mod._x != null ? Number(mod._x) : NaN;
        const x1 = x0 + bomWidthOf(mod);
        return (fins || []).find((f) => {
          if (!f || f.area === 'upper') return false;
          if (Number.isFinite(x0) && Number.isFinite(f.x) && Number.isFinite(f.W)) return side === 'left' ? Math.abs(f.x + f.W - x0) <= 1 : Math.abs(f.x - x1) <= 1;
          return !Number.isFinite(x0) && f.edge === side;
        }) || null;
      }
      /**
       * 띄움 좌우 가림판 깊이 — 끝 마감재(section)에 따라 (2026-10-28 사장님): 쫄 · 몰딩은 몸통에서 FLOAT_SIDE_D_MINUS 만큼 빼고,
       *   EP 는 0 (가림판 없음 — EP 가 바닥까지), 마감재 없음 · 비움은 배치 공간 깊이 (몸통 + 앞 자리).
       */
      function bomFloatSideDepthOf(section, bodyD) {
        if (section === 'ep') return 0;
        const minus = ASM.FLOAT_SIDE_D_MINUS[section];
        return minus != null ? bodyD - minus : bodyD + BOM_SIMPLE_TOP_FRONT;
      }
      /**
       * 신발장 벤치 — 2026-10-29 사장님 ("키큰장 사이 벤치 450" · "앉는 판 + 목대" · "MDF 18T 한 장 · 깊이 380" · 기본 폭 900 ·
       *   목대 "띄움이 없으면 PB 15T × 60 · 길이 350, 띄움이면 철제 30T 각파이프" · "벽에도 목대").
       *   SEAT_H = 바닥 ~ 앉는 면, 앉는 판 깊이 = 몸통 + 앞 자리 (BOM_SIMPLE_TOP_FRONT — 신발장 380), 목대 길이 = 몸통 깊이 (350).
       *   목대 규격은 상부장 보강목과 같다 (assembly-rules CARCASS.UPPER_BAND_T · UPPER_BAND_W).
       */
      const BOM_BENCH = Object.freeze({ SEAT_H: ASM.BENCH_SEAT_H, SEAT_T: 18, CLEAT_T: ASM.UPPER_BAND_T, CLEAT_W: ASM.UPPER_BAND_W, PIPE: 30, W: 900 });
      /** 벤치 모듈 — 브리지가 moduleKind 'bench' 로 넘긴다 (몸통 없음 — 줄 부재 · 다리발 · 상판 자리에서 빠진다) */
      const bomIsBenchModule = (m) => !!m && String(m.moduleKind || '') === 'bench';
      /** 키큰장 도어 전신거울 — 2026-10-29 사장님 "5T · 도어 사방 여백 50", 양문은 "한 짝만 — 좌 · 우 고름" (mod.mirror 'single' | 'left' | 'right') */
      const BOM_MIRROR = Object.freeze({ T: 5, MARGIN: 50, MATERIAL: '거울', SIDES: Object.freeze(['single', 'left', 'right']) });
      /**
       * 하부장 위 수납장 (2026-11-03 사장님 「밑에 2개의 하부장 위에 1개의 수납장을 올리려고」 → 질문 답 「몸통 위에 바로」):
       *   위에 수납장이 올라간 하부장(브리지 mod.cabinetOnTop)은 밴드 2 대신 천판 — 키큰장 단 · 하부 밥솥장과 같은 짜임 (addLowerCarcassRows topPanel),
       *   그 칸 위에는 상판이 없다 (상판 폭에서 뺀다). 위 수납장은 상부장 짜임의 따로 짠 상자 (pos upper — 모듈 라이브러리가 높이 · 깊이를 준다).
       * 2026-11-21 사장님 「하부장 위 수납장은 상판위에 올라가는 모듈로 만들어야해」 — 간편 플래너는 cabinetOnTop 을 더 보내지 않는다
       *   (아래 하부장은 밴드 · 상판 그대로, 수납장은 상판 위). cabinetOnTop 은 그 전에 보낸 도면을 읽을 때만 쓰인다.
       */
      const bomCabinetOnTop = (m) => !!m && m.cabinetOnTop === true;
      /**
       * 상판 장 — 하부장 위 수납장(cabinetOnTop)이 올라간 칸에서 상판이 끊긴다 (2026-11-05 사장님 「끊긴 자리마다 한 장」).
       *   mods = 상판이 지나가는 하부 모듈 (키큰장 단 뺀, 줄 차례 — 모두 _x 가 있으면 _x 차례).
       *   끊긴 칸이 없으면 null — 예전처럼 한 장 (품목당 한 장 · 이음은 업체 판단, 2026-09-15 · 10-26 그대로, ㄱ·ㄷ자 포함).
       *   있으면 [{ w }] — 끊긴 칸 사이 이어진 모듈마다 한 장. 하부 도면 마감재는 위치(x)가 있으면 그 장 끝과 1mm 안에 붙은 것만 더하고,
       *   위치가 없으면 왼쪽(edge left) 마감재는 첫 장 · 그 밖은 마지막 장에 더한다.
       */
      function bomTopRunsOf(mods, fins) {
        if (!(mods || []).some(bomCabinetOnTop)) return null;
        const xs = mods.every((m) => m && m._x != null && Number.isFinite(Number(m._x)));
        const list = xs ? mods.slice().sort((a, b) => Number(a._x) - Number(b._x)) : mods;
        const runs = [];
        let cur = null;
        list.forEach((m) => {
          if (bomCabinetOnTop(m)) { cur = null; return; }
          const w = parseFloat(m.w) || 0;
          const x0 = xs ? Number(m._x) : NaN;
          if (!cur) { cur = { w: 0, x0, x1: x0 }; runs.push(cur); }
          cur.w += w;
          cur.w += bomBlindTopGapOf(m);   // 멍장 벽 띄움 — 상판은 벽까지 (2026-12-02)
          cur.x1 = xs ? x0 + w : NaN;
        });
        (Array.isArray(fins) ? fins : []).filter((f) => f && f.area === 'lower' && Number(f.W) > 0).forEach((f) => {
          let run = null;
          if (xs && Number.isFinite(Number(f.x))) {
            const fx0 = Number(f.x), fx1 = fx0 + Number(f.W);
            run = runs.find((r) => Math.abs(fx1 - r.x0) <= 1 || Math.abs(fx0 - r.x1) <= 1) || null;
          } else if (runs.length) {
            run = f.edge === 'left' ? runs[0] : runs[runs.length - 1];
          }
          if (run) run.w += Number(f.W);
        });
        return runs.filter((r) => r.w > 0).map((r) => ({ w: r.w }));
      }
      /**
       * 모듈마다 상판 (2026-12-09 대표님 「하부장의 경우 모든 하부장 모듈이 상판을 선택할 수 있도록」 → 그림 질문 「② 있음 · 없음 + 재질 · 두께도 모듈마다」,
       *   「모든 모듈의 높이 … 변경」 — 높이가 옆과 같으면 이어진 한 장, 다르면 따로 한 장).
       *   브리지가 구조 s.top 을 mod.top 으로 싣는다: { on: false } = 그 모듈 위에 상판 없음 · { material, t } = 그 모듈만 다른 재질 · 두께 ·
       *   { y } = 그 모듈 상판 윗면 높이 (바닥에서 mm — 모듈 높이를 따로 적었을 때). 적지 않은 값은 품목 사양(base)을 따른다.
       *   mod.top 이 하나도 없으면 null — 예전 그대로 (품목당 한 장 · bomTopRunsOf).
       *   있으면 장 목록 [{ w, material, t, y }] — 벽마다(bomWallKeyOf), 줄 차례로 붙어 있고(1mm 안) 재질 · 두께 · 윗면 높이가 같은 모듈끼리 한 장.
       *   상판 없는 칸 · 하부장 위 수납장 칸(cabinetOnTop)에서 끊긴다. 하부 도면 마감재는 bomTopRunsOf 와 같이 붙은 장에 더한다. 멍장 벽 띄움도 그 장에.
       * @param {object[]} mods 상판이 지나가는 하부 모듈 (키큰장 단 뺀, 배열 순서)
       * @param {object[]} fins specs.drawnFinishes
       * @param {{material:string, t:number}} base 품목 상판 (재질 · 두께) — 없으면(t 0) 재질 · 두께를 다 적은 모듈만 상판이 있다
       */
      const bomModuleTopOf = (m) => (m && m.top && typeof m.top === 'object' ? m.top : null);
      function bomTopPiecesOf(mods, fins, base) {
        const list = (mods || []).filter(Boolean);
        if (!list.some(bomModuleTopOf)) return null;
        const specOf = (m) => {
          const o = bomModuleTopOf(m) || {};
          if (o.on === false || bomCabinetOnTop(m)) return null;
          const own = Object.prototype.hasOwnProperty.call(BOM_TOP_MATERIALS, o.material);
          const material = own ? o.material : base && base.material;
          const t = Number(o.t) > 0 ? Number(o.t) : own && o.material !== (base && base.material) ? BOM_TOP_MATERIALS[o.material][0] : Number(base && base.t) || 0;
          if (!material || !(t > 0)) return null;
          const y = Number.isFinite(Number(o.y)) && Number(o.y) > 0 ? Math.round(Number(o.y)) : null;
          return { material, t, y };
        };
        const xs = list.every((m) => m._x != null && Number.isFinite(Number(m._x)));
        const order = [];
        const byWall = new Map();
        list.forEach((m) => {
          const k = bomWallKeyOf(m);
          if (!byWall.has(k)) { byWall.set(k, []); order.push(k); }
          byWall.get(k).push(m);
        });
        const pieces = [];
        order.forEach((wall) => {
          const segs = byWall.get(wall).map((m, i) => {
            const w = bomWidthOf(m);
            const a = xs ? Number(m._x) : bomPlacedOf(m) ? bomRunSegOf(m).a : NaN;
            return { m, i, w, a, b: a + w };
          });
          if (segs.every((g) => Number.isFinite(g.a))) segs.sort((p, q) => p.a - q.a || p.i - q.i);
          let cur = null, end = NaN;
          segs.forEach((g) => {
            const sp = specOf(g.m);
            const touch = !Number.isFinite(g.a) || !Number.isFinite(end) || Math.abs(g.a - end) <= 1;
            if (!sp) { cur = null; end = g.b; return; }
            if (!cur || !touch || cur.material !== sp.material || cur.t !== sp.t || cur.y !== sp.y) {
              cur = { w: 0, material: sp.material, t: sp.t, y: sp.y, x0: xs ? g.a : NaN, x1: xs ? g.a : NaN };
              pieces.push(cur);
            }
            cur.w += g.w + bomBlindTopGapOf(g.m);
            if (xs) cur.x1 = g.b;
            end = g.b;
          });
        });
        (Array.isArray(fins) ? fins : []).filter((f) => f && f.area === 'lower' && Number(f.W) > 0).forEach((f) => {
          let piece = null;
          if (xs && Number.isFinite(Number(f.x))) {
            const fx0 = Number(f.x), fx1 = fx0 + Number(f.W);
            piece = pieces.find((r) => Math.abs(fx1 - r.x0) <= 1 || Math.abs(fx0 - r.x1) <= 1) || null;
          } else if (pieces.length) {
            piece = f.edge === 'left' ? pieces[0] : pieces[pieces.length - 1];
          }
          if (piece) piece.w += Number(f.W);
        });
        return pieces.filter((r) => r.w > 0).map((r) => ({ w: r.w, material: r.material, t: r.t, y: r.y }));
      }
      /** 모듈마다 상판 행의 비고 — 장 번호 · 끊긴 까닭 · 윗면 높이 */
      const bomTopPieceNoteOf = (r, k, n) => `하부 라인 ${k + 1}/${n} 장 — 모듈마다 상판 (재질 · 두께 · 높이가 다르거나 상판 없는 자리에서 끊김, 2026-12-09 대표님)${r.y != null ? ` · 윗면 ${r.y}` : ''} · 도면 마감재 폭 포함`;
      /** 상판 두께가 그 재질 목록에 없으면 [확인 필요] */
      const bomTopPieceWarnOf = (r) => {
        const ts = BOM_TOP_MATERIALS[r.material];
        return ts && ts.includes(r.t) ? '' : ` [확인 필요] ${r.material} 상판 두께 목록 ${ts ? ts.join(' · ') : '없음'} — 지정 값 ${r.t}`;
      };
      /**
       * 하부장 위 수납장 도어 아래 끝 — 2026-11-03 사장님 「아랫장이 목찬넬이면 5내림, 아니면 몸통과 같게」.
       *   목찬넬은 품목 손잡이(specs.handle)다 — 아래 하부장이 같은 품목이라 같은 손잡이.
       * 2026-11-21 사장님 「하부장 위 수납장은 상판위에 올라가는 모듈」 — 수납장 밑이 상판 윗면이라 도어가 몸통 밑으로 내려갈 자리가 없다:
       *   손잡이와 관계없이 몸통과 같게 (0). 칸 이름은 간편 플래너 manifest(stackBox.doorDropChannel · doorDropOther)가 읽어 두어 그대로 둔다.
       */
      const BOM_STACK_BOX = Object.freeze({ DOOR_DROP_CHANNEL: 0, DOOR_DROP_OTHER: 0 });
      /** 하부장 위 수납장 (상부 짜임 상자 — 브리지 mod.stackBox) */
      const bomStackBoxOf = (m) => !!m && m.stackBox === true;
      /**
       * 상몰딩 자리에 서지 않는 하부장 위 수납장 — 위에 상부장이 있는 것 (2026-11-03 사장님 높이 「위에 뭐 닿을 때까지」: 수납장 윗면이
       *   그 상부장 도어 밑이라 상몰딩은 상부장 위에만 있다. 위에 아무것도 없으면 상몰딩 밑까지 올라가 상몰딩 자리에 선다 — 간편 플래너 layoutStack).
       *   자리(_place)로 본다 — 같은 벽에서 진행 구간이 겹치는 상부장(수납장 아닌 것)이 있으면. 자리가 없으면(옛 도면 · 모듈 하나) 예전처럼 센다.
       *   (없으면 상부장과 그 밑 수납장이 같은 자리에 상몰딩 두 장이 된다)
       */
      function bomStackUnderUpperOf(m, mods) {
        if (!bomStackBoxOf(m) || !bomPlacedOf(m)) return false;
        const s = bomRunSegOf(m);
        const k = bomWallKeyOf(m);
        return (mods || []).some((u) => {
          if (!u || u === m || u.pos !== 'upper' || bomStackBoxOf(u) || !bomPlacedOf(u) || bomWallKeyOf(u) !== k) return false;
          const g = bomRunSegOf(u);
          return g.a < s.b - 1 && g.b > s.a + 1;
        });
      }
      /**
       * 위가 빈 하부장 위 수납장 — 닿는 곳(상몰딩 밑)보다 낮아 제 상몰딩이 0 인 것 (가전 칸 — 2026-11-05 사장님 「남는 위는 비움」 · 사람이 적은 높이).
       *   상몰딩은 위까지 올라간 장 위에만 선다 (「위에 뭐 닿을 때까지」 — 간편 플래너 layoutStack 이 그때만 상몰딩을 준다). 상몰딩 값이 없는 옛 도면은 예전처럼 센다.
       */
      const bomStackOpenTopOf = (m) => bomStackBoxOf(m) && !!m.heightParts && Number(m.heightParts.moldingH) === 0;
      /** 상몰딩 자리를 세울 상부 모듈 — pos upper 에서 상부장 밑 수납장 (bomStackUnderUpperOf) · 위가 빈 수납장 (bomStackOpenTopOf) 을 뺀다 */
      //   상부장 밑 오픈 상자 (underUpper — 2026-11-05 사장님 「상부장 밑 오픈 칸」)도 뺀다 — 위 상부장 몸통 밑이라 상몰딩은 그 상부장 위에만
      const bomMoldingUppersOf = (mods) => (mods || []).filter((m) => m && m.pos === 'upper' && !bomStackUnderUpperOf(m, mods) && !bomStackOpenTopOf(m) && m.underUpper !== true);
      /**
       * 상부장 도어 내림 — 하부장 위 수납장이면 BOM_STACK_BOX (목찬넬 5 · 그 밖 0), 아니면 품목 사양 upperDoorOverlap (기본 15).
       */
      const bomUpperOverlapOf = (mod, specs) => {
        // 2026-11-05 사장님 (상부장 밑 오픈 칸 — 확정 「도어장 + 18T 오픈 상자」 · 「도어 안 내려옴」): 밑에 오픈 상자가 붙은 상부장 도어는 몸통 그대로
        if (mod && mod.openBelow === true) return 0;
        if (bomStackBoxOf(mod)) return String((specs && specs.handle) || '').includes('목찬넬') ? BOM_STACK_BOX.DOOR_DROP_CHANNEL : BOM_STACK_BOX.DOOR_DROP_OTHER;
        return parseFloat(specs && specs.upperDoorOverlap) || 15;
      };
      /**
       * 콘센트 — 2026-11-03 사장님 (하부장 전자제품): 전자제품을 넣은 하부장마다 「콘센트 자재 + 뒤판 타공」 · 「모듈마다 1개 (2구)」 ·
       *   타공 「50*80」 · 위치는 「모듈 칸에서 높이 적기」 (브리지 mod.outlet = { h: 바닥에서 mm | null } — 없으면 현장 확인).
       */
      const BOM_OUTLET = Object.freeze({ CATEGORY: '전기', ITEM: '콘센트 2구 (매립)', SPEC: '2구', HOLE_W: 50, HOLE_H: 80 });
      const bomOutletOf = (m) => (m && m.outlet && typeof m.outlet === 'object' ? m.outlet : null);
      /** 콘센트 뒤판 타공 비고 — 높이는 바닥에서 (플래너가 적은 값), 가로 자리는 정하지 않았다 */
      const bomOutletNoteOf = (o) => {
        const h = Number(o && o.h);
        return `콘센트 타공 ${BOM_OUTLET.HOLE_W}×${BOM_OUTLET.HOLE_H} — ${Number.isFinite(h) && h > 0 ? `바닥에서 ${Math.round(h)}` : '위치 현장 확인'} (가로 자리 현장 확인)`;
      };
      /**
       * 알루미늄 프레임 유리 도어 — 2026-11-03 사장님 (하부장 위 수납장 종류 「유리 도어」 → 「알루미늄 프레임 + 유리」): 사서 단다.
       *   도어 판 행을 구매품 행으로 바꾼다 — 크기 = 엔진 도어 재단 치수 그대로, 칠하지 않는다 (거울처럼 slot back). 경첩은 엔진 경첩 규칙 그대로.
       */
      const BOM_GLASS_DOOR = Object.freeze({
        KIND: 'alu', MATERIAL: '알루미늄 프레임 유리',
        NOTE: '구매품 — 알루미늄 프레임 유리 도어 (크기 = 도어 재단 치수) [확인 필요] 프레임 두께',
        HINGE_NOTE: '[확인 필요] 알루미늄 프레임 도어 경첩 품번',
      });
      const bomGlassDoorOf = (m) => !!m && m.glassDoor === BOM_GLASS_DOOR.KIND;

      /**
       * 도어 수 기본값 — 2026-10-13 사장님: 플래너와 같게. 도어 한 장 최대 600 (MASTER_RULES.DOOR_W_MAX) —
       *   600 이하 1장, 넘으면 600 을 안 넘게 나눈다 (W700 → 2, W1300 → 3). 예전엔 붙박이장 규칙 round(W/450).
       */
      const BOM_DOOR_W_MAX = 600;
      /** 경첩 — 2026-10-13 사장님: 여닫이 도어 폭이 이 값을 넘으면 높이로 센 개수에 1개 더. */
      const BOM_HINGE_WIDE_DOOR_W = 600;
      /** 걸레받이카바(18T) 투명 — 2026-10-13 사장님: 한 개 2400mm, 걸레받이 전체 길이로 센다. */
      const BOM_KICK_COVER_LEN = 2400;
      /** 서랍 밑판 — 2026-10-13 사장님: 우라 3T (예전 MDF 2.7T). 싱크·간단 카테고리·붙박이장 서랍 모두. */
      const BOM_DRAWER_BOTTOM_T = 3;
      /** 몸통 뒷판 — 2026-10-18 사장님: 우라 MDF 3T (예전 2.7T). 서랍 밑판과 같은 판 (홈카페장 18T 통판은 따로). */
      const BOM_BACK_PANEL_T = ASM.BACK_PANEL_T;
      /**
       * 뒷판 크기는 **측판 사쿠리**가 정한다 (2026-10-19 사장님 — 모든 모듈 공통).
       *   사쿠리 있음  측판 홈(15→3mm)에 끼운다 → (W − 20) × (H − 1)   좌우 10씩 홈 속
       *   사쿠리 없음  측판 뒤끝에 덮어 붙인다 → (W − 1) × (H − 1)    측판 깊이를 먹지 않는다
       * 예전 하부장(사쿠리 없음)은 (W − 2T) × (H − T) 로 측판 사이에 끼우는 크기였다 — 실제 조립(뒤에 덮음)과 달라
       * 900 하부장에서 폭 29 · 높이 14 가 모자랐다. 홈카페장·오픈장 18T 통판 뒷판은 구조재라 이 규칙 밖이다.
       */
      // 숫자(W − 20 · W − 1 · H − 1)와 계산은 assembly-rules.js (CARCASS.BACK_*, backPanelSize).
      const bomBackPanelSize = AsmRules.backPanelSize;
      /** 상판 두께 — 2026-10-18 사장님: 12 · 50T (인조대리석). data-constants.js TOP_THICKNESS_OPTIONS 와 같다. */
      const BOM_TOP_THICKNESS_OPTIONS = [12, 50];
      /** 상판 재질별 두께 — 2026-10-18 사장님 Q8 (상판 발주 요청서) · 2026-10-27 사장님 "18T MDF, 18T PB 추가". data-constants.js TOP_MATERIALS 와 같다. 첫 재질이 기본. */
      const BOM_TOP_MATERIALS = { '인조대리석': [12, 50], '엔지니어드 스톤': [12, 20], '세라믹': [12], 'PT': [30], 'MDF': [18], 'PB': [18] };
      function bomDoorCountByWidth(W) {
        return Math.max(1, Math.ceil((parseFloat(W) || 0) / BOM_DOOR_W_MAX));
      }

      /** 문서에 없어 붙박이장 규칙을 빌린 행의 비고 — simple-categories.md §6.5 목록과 같은 문구. */
      const BOM_SIMPLE_NOTE_WARDROBE = '[확인 필요] simple-categories.md 에 없음 — 붙박이장 규칙 준용';
      /** 문서에 없어 싱크대 규칙을 빌린 행의 비고. */
      const BOM_SIMPLE_NOTE_SINK = '[확인 필요] simple-categories.md 에 없음 — 싱크대 규칙 준용';

      /**
       * 서랍레일 길이 — bom-protocol.md §4-2 "모듈 깊이 − 50 이하의 최대 규격" (bom-drawer-rules.js railLengthFor).
       * 2026-10-13: 간단 카테고리만 폐기된 깊이 구간표(≤350→350, ≤450→450, 그 밖 500)를 쓰고 있어 깊이 400 장에
       *   450 레일(몸통보다 긴 레일)이 나갔다. 싱크·냉장고장과 같은 규칙으로 맞춘다. 거래명세서에도 550 레일은 없다 — 500 이 끝.
       */
      function bomSimpleRailLenOf(depth) {
        const d = parseFloat(depth) || 550;
        const len = DrawerRules ? DrawerRules.railLengthFor(d) : null;
        if (len !== null) return len;
        return DrawerRules ? DrawerRules.DRAWER_RULES.RAIL_LENGTHS[0] : 250;
      }

      /**
       * 플랩 가스쇼바 — 2026-10-13 사장님 결정. 도어당 양쪽 1개씩, 규격은 도어 무게로 자동.
       *   규격은 거래명세서에서 산 것만: 1kg 고정형(5182-17) · 5kg MJG180-50 · 7kg 180-70 · 9kg MJG250-90.
       *   도어 무게 = 폭 × 높이 × 18T × MDF 밀도 750kg/m³. 쪽당 규격 ≥ 도어 무게 중 가장 약한 것.
       */
      const BOM_GAS_STRUT_PER_DOOR = 2;
      const BOM_DOOR_MDF_T = 18;
      const BOM_MDF_DENSITY = 750;   // kg/m³
      const BOM_GAS_STRUTS = [
        { kg: 1, model: '고정형 1kg' },
        { kg: 5, model: 'MJG180-50' },
        { kg: 7, model: '180-70' },
        { kg: 9, model: 'MJG250-90' },
      ];
      function bomGasStrutFor(doorW, doorH) {
        const weight = (Math.max(0, doorW) / 1000) * (Math.max(0, doorH) / 1000) * (BOM_DOOR_MDF_T / 1000) * BOM_MDF_DENSITY;
        const pick = BOM_GAS_STRUTS.find((g) => g.kg >= weight);
        const g = pick || BOM_GAS_STRUTS[BOM_GAS_STRUTS.length - 1];
        return { kg: g.kg, model: g.model, weight, over: !pick };
      }

      /**
       * 좌대 상자 — 2026-10-13 사장님 확정. 키큰장 단(싱크대·간단 카테고리 하부 라인)과 붙박이장이 같은 규칙을 쓴다.
       *   좌대 전후  W (모듈 W) × 좌대 H × 2
       *   좌대 측    (D − 80) × 좌대 H × 2
       *   중간보강   (D − 80) × 좌대 H × 1 — W ≥ 700 일 때만
       */
      const BOM_PEDESTAL_D_SETBACK = 80;
      const BOM_PEDESTAL_BRACE_W_MIN = 700;

      /** 하부 모듈 깊이 — mod.d → item.d → 카테고리 기본 깊이 (simple-categories.md §1). 상부는 upperD. */
      function bomSimpleDepthOf(mod, pos, item, rules) {
        const md = parseFloat(mod && mod.d);
        if (Number.isFinite(md) && md > 0) return md;
        if (pos === 'upper') return rules.upperD;
        const id = parseFloat(item && item.d);
        return (Number.isFinite(id) && id > 0) ? id : rules.defaultD;
      }

      /**
       * 선반 기본 개수 — 모듈 shelfCount 가 없을 때.
       *   shelfSpace 있음(신발장)  planner-engine.js calcDefaultShelves 와 같은 식: 분배 공간 H/(n+1) 이 min~max 안에 들도록
       *   없음                    싱크 규칙 — 상부 2 (bom-protocol.md §3-1 상부장), 하부 1 (하부장), 키큰장 통짜 1 (sink.md §5.1)
       */
      function bomSimpleDefaultShelfCount(H, pos, rules) {
        // 플래너 calcDefaultShelves 와 같다 — 상부장은 2, 그 밖은 칸 간격 규칙
        if (pos === 'upper') return BOM_UPPER_SHELF_COUNT;
        const sp = (rules && rules.shelfSpace) || BOM_SHELF_SPACE_GENERAL;
        const h = parseFloat(H) || 0;
        let count = Math.max(0, Math.floor(h / sp.min) - 1);
        if (count === 0) return 0;
        if (h / (count + 1) > sp.max) count = Math.max(0, Math.ceil(h / sp.max) - 1);
        return count;
      }

      /**
       * 한 모듈이 내는 선반 수 — 자재 행(extractSimpleBox)과 선반 브라켓(HardwareExtractor.extractBrackets)이 **같은 함수**를 쓴다.
       *   shelfCount 가 숫자면 그대로 (0 이면 없음 — 플래너 브리지가 준다, 오픈 칸이라도 지정값이 있으면 낸다)
       *   아니면 서랍·EL·오픈(isOpen 또는 doorCount 0) 모듈은 0 (싱크 하부장 규칙), 그 밖은 기본 규칙(bomSimpleDefaultShelfCount)
       * @returns {{qty:number, defaulted:boolean}} defaulted = 기본 규칙으로 정했다 (행 비고에 [확인 필요] 를 남긴다)
       */
      function bomSimpleShelfQtyOf(mod, rules) {
        const m = mod || {};
        const raw = Number(m.shelfCount);
        if (Number.isFinite(raw)) return { qty: Math.max(0, Math.round(raw)), defaulted: false };
        const tier = bomTallTierOf(m);
        const pos = tier ? 'tall' : (m.pos === 'upper' ? 'upper' : 'lower');
        if (!tier) {
          const rawDoor = Number(m.doorCount);
          const open = !!m.isOpen || (Number.isFinite(rawDoor) && rawDoor === 0);
          if (m.isDrawer || m.isEL || open) return { qty: 0, defaulted: false };
        }
        return { qty: bomSimpleDefaultShelfCount(m.h, pos, rules), defaulted: true };
      }

      /** 도어 수 — 모듈 doorCount 가 숫자면 그대로(0 존중), 없으면 오픈은 0, 아니면 bomDoorCountByWidth (플래너와 같다 → 비고). */
      function bomSimpleDoorCountOf(mod, W) {
        const raw = Number(mod && mod.doorCount);
        if (Number.isFinite(raw)) return { count: Math.max(0, Math.round(raw)), defaulted: false };
        if (mod && mod.isOpen) return { count: 0, defaulted: false };
        return { count: bomDoorCountByWidth(W), defaulted: true };
      }

      /**
       * 한 모듈의 여닫이 도어 수·재단 높이 — 자재 행(extractSimpleBox)과 철물(HardwareExtractor 경첩·손잡이)이 같은 답을 낸다.
       *   상부장   bomSimpleDoorCountOf · H + overlap (하부장 위 수납장은 bomUpperOverlapOf — 목찬넬 5 · 그 밖 0)
       *   하부장   서랍장이면 서랍 아래 여닫이(hingeDoorH > 50 → round(W/450)) · 그 높이, 아니면 bomSimpleDoorCountOf · H − 30
       *   키큰장 단  doorCount 그대로 · bomTallTierDoorH (addTallTierParts 와 같다)
       * @returns {{count:number, doorH:number}}
       */
      function bomSimpleHingeDoorsOf(mod, specs) {
        const m = mod || {};
        const s = specs || {};
        const W = parseFloat(m.w) || 600;
        const tier = bomTallTierOf(m);
        const floatH = AsmRules.floatHOf(s);
        if (floatH > 0 && m.pos === 'lower' && !m.isDrawer) {
          // 띄움 시공 — 하부장 · 키큰장도 상부장 짜임: 도어 H + 내림 (extractSimpleBox addSimpleSakuriBox 와 같다)
          const overlap = parseFloat(s.upperDoorOverlap) || 15;
          const H = parseFloat(m.h) || (parseFloat(s.lowerH) || 870) - bomSimpleTopTOf(s) - floatH;
          return { count: bomSimpleDoorCountOf(m, W).count, doorH: H + overlap };
        }
        if (tier) {
          // 2026-12-07 합친 도어 — 합친 도어를 낸 단은 그 높이, 합쳐진 위 단은 도어가 없다 (bomTallDoorMergeOf, 자재 행과 같다)
          const mg = bomTallDoorMergeOf(m, s);
          if (mg && mg.merged) return mg.role === 'none' ? { count: 0, doorH: 0 } : { count: m.doorCount || 0, doorH: mg.doorH };
          return { count: m.doorCount || 0, doorH: bomTallTierDoorH(m, tier, s) };
        }
        if (m.pos === 'upper') {
          const overlap = parseFloat(s.upperDoorOverlap) || 15;
          const H = parseFloat(m.h) || (parseFloat(s.upperH) || 720) - overlap;
          // 하부장 위 수납장 내림 (5 · 0) — 자재 행(extractSimpleBox)과 같다
          return { count: bomSimpleDoorCountOf(m, W).count, doorH: H + bomUpperOverlapOf(m, s) };
        }
        const H = parseFloat(m.h) || (parseFloat(s.lowerH) || 870) - bomSimpleTopTOf(s) - (floatH > 0 ? floatH : (parseFloat(s.sinkLegHeight) || 150));
        if (m.isDrawer) {
          // 2026-10-22: 싱크 서랍 규칙 — 도어는 doorCount 가 있을 때만 그 수 (레이아웃 [도어, 서랍×n]). 서랍장 전면은 마이다라
          //   경첩은 bomIsMaidaModule 이 먼저 거르고, 손잡이 수만 여기서 센다 (싱크 extractHandles 의 mod.doorCount 와 같다).
          return { count: m.doorCount || 0, doorH: null };
        }
        return { count: bomSimpleDoorCountOf(m, W).count, doorH: H - 30 };
      }

      // ============================================================
      // P1-3: 상판 마감 코드 — 품목 사양 `specs.topColor`(한글) → materials.code `TOP-*`.
      // 정본은 config-constants.js FurnitureOptionCatalog._LEGACY_CODE_MAP.countertop (database/materials-catalog-v2.sql
      // 시드와 같다). 그 파일이 없는 환경(Node 시험)용으로 같은 값을 폴백으로 둔다. 이미 코드면 그대로.
      // ============================================================
      const BOM_TOP_CODE_FALLBACK = { '스노우': 'TOP-SNW', '마블화이트': 'TOP-MWH', '그레이마블': 'TOP-GMB', '차콜': 'TOP-CHC' };

      function bomTopCodeOf(topColor) {
        const s = String(topColor || '').trim();
        if (!s) return '';
        if (/^TOP-/i.test(s)) return s.toUpperCase();
        const cat = (typeof window !== 'undefined' && window.FurnitureOptionCatalog
          && window.FurnitureOptionCatalog._LEGACY_CODE_MAP) || null;
        const map = (cat && cat.countertop) || BOM_TOP_CODE_FALLBACK;
        return map[s] || BOM_TOP_CODE_FALLBACK[s] || '';
      }

      // ============================================================
      // B1: 마감 코드 해석 — 디테일 모델(item.detail, 계획 §4.2) 을 읽는다.
      //
      // 정본 해석기는 js/planner/planner-finish.js `plannerFinishResolve` (부재 > 모듈 > 섹션 > 품목).
      // 상세설계 페이지는 그 파일을 extractors.js 앞에 싣는다 (detaildesign.html). 아래 내장판은 그 파일이
      // 없는 환경(Node 시험·옛 페이지)용이며 **같은 답**을 내야 한다 — bom-part-id.test.js 가 둘을 대조한다.
      // 여기 로직을 고치려면 planner-finish.js 를 먼저 고치고 옮겨 적는다.
      // ============================================================
      function bomFinishSectionGroup(section) {
        return (section === 'upper' || section === 'hood') ? 'upper' : 'lower';
      }

      function bomFinishEntry(v) {
        if (!v) return null;
        const code = typeof v === 'string' ? v : v.code;
        if (typeof code !== 'string' || !code.trim()) return null;
        return { code: code.trim() };
      }

      function bomFinishResolveEmbedded(detail, slot, moduleId, section, partKey) {
        if (!detail || !slot) return null;
        if (moduleId && partKey && detail.parts && detail.parts[moduleId]) {
          const e = bomFinishEntry(detail.parts[moduleId][partKey]);
          if (e) return { code: e.code, level: 'part' };
        }
        if (moduleId && detail.modules && detail.modules[moduleId]) {
          const e = bomFinishEntry(detail.modules[moduleId][slot]);
          if (e) return { code: e.code, level: 'module' };
        }
        if (section && detail.sections) {
          const g = bomFinishSectionGroup(section);
          const e = bomFinishEntry(detail.sections[g] && detail.sections[g][slot]);
          if (e) return { code: e.code, level: 'section' };
        }
        if (detail.item) {
          const e = bomFinishEntry(detail.item[slot]);
          if (e) return { code: e.code, level: 'item' };
        }
        return null;
      }

      /** item.detail 이 문자열(JSON)·객체·없음 어느 것이어도 객체 또는 null. 플래너 normalize 가 있으면 그것으로. */
      function bomDetailOf(raw) {
        let d = raw;
        if (typeof d === 'string') {
          try { d = JSON.parse(d); } catch (e) { d = null; }
        }
        if (!d || typeof d !== 'object') return null;
        if (typeof window !== 'undefined' && typeof window.plannerFinishNormalize === 'function') {
          return window.plannerFinishNormalize(d);
        }
        return d;
      }

      /**
       * BOM 행 하나가 플래너 부재 여럿을 대표하므로, 부재 단위 지정이 행에 닿도록 **후보 (moduleId, partKey)** 를 늘어놓는다.
       *   · 묶음 행 별칭: 측판(body:side) ← body:left / body:right
       *   · 양문·칸 접미: door#k ← door#k-0, door#k-1 (plannerFinishPartKeyOf 의 `-doorIdx`), shelf#k ← shelf#k-*
       *   · 플래너 셀 모듈: 상세설계가 플래너 모듈 X 의 칸 i 를 `planner-X-i` 모듈로 쪼갠다 (ui-step1.js _convertPlannerModules).
       *     그 행의 door#0 은 플래너에선 X 의 door#i (또는 door#i-*, 하단 서랍줄 drawer#bi) 다. 모듈 단위 지정도 X 에 있다.
       * 순서는 곧 우선순위다 — 같은 단계(level)면 앞선 후보가 이긴다.
       */
      const BOM_PART_KEY_ALIASES = { 'body:side': ['body:left', 'body:right'] };

      function bomFinishCandidates(detail, moduleId, partKey) {
        const out = [];
        const seen = {};
        const push = (mid, key) => {
          const k = `${mid} ${key}`;
          if (mid && key && !seen[k]) { seen[k] = 1; out.push({ moduleId: mid, partKey: key }); }
        };
        const prefixed = (mid, key) => {
          const parts = detail && detail.parts && detail.parts[mid];
          if (!parts) return;
          Object.keys(parts).forEach((k) => { if (k.indexOf(key + '-') === 0) push(mid, k); });
        };
        const expand = (mid, key) => {
          push(mid, key);
          (BOM_PART_KEY_ALIASES[key] || []).forEach((a) => push(mid, a));
          prefixed(mid, key);
        };
        expand(moduleId, partKey);
        const m = /^planner-(.+)-(\d+)$/.exec(String(moduleId || ''));
        if (m) {
          const base = m[1];
          const cell = m[2];
          const k = /^(door|drawer|shelf)#\d+$/.exec(partKey || '');
          if (k) {
            expand(base, `${k[1]}#${cell}`);
            if (k[1] === 'drawer') push(base, `drawer#b${cell}`);
          } else {
            expand(base, partKey);
          }
        }
        return out;
      }

      const BOM_FINISH_LEVEL_RANK = { part: 0, module: 1, section: 2, item: 3 };

      // ============================================================
      // B1: 엣지밴딩을 길이로 — bom-protocol.md §7-2
      //
      // 엣지 문자열(`4면`·`3면`·`2면(장)`·`2면(가로)`·`1면(전)`·`1면(장)`·`-`)은 그대로 두고(I4), 붙이는 변을
      // **기하로** 정한다: L/R 은 세로(h) 변, T/B 는 가로(w) 변. 길이는 그 변의 치수다.
      //   4면        네 변 전부
      //   3면        긴 변 하나 + 짧은 변 둘 — 측판이면 앞(L) + 위(T)·아래(B), 뒤는 벽·뒷판 쪽이라 안 붙인다
      //   2면(장)    긴 변 둘
      //   2면(가로)  가로 변 둘 (T·B) — 홈카페장 천·지·뒷판
      //   1면(전)·1면(장)·1면  긴 변 하나(전면)   [확인 필요] 좌대 측처럼 짧은 변이 앞인 부재는 길이가 조금 과하다
      //   - / 모르는 값  없음
      // 세로가 길면(h>w) 긴 변은 L/R, 아니면 T/B 다.
      //
      // toCNC() 의 1면·2면 열은 옛 관례(1면→L, 2면→w>h ? L,R : T,B) 그대로 둔다 — CNC 기종·파일 관례를 확인하기
      // 전엔 바꾸지 않는다 (§7 표에 차이를 적어 두었다). 이 함수는 길이·요약용이다.
      //
      // edgeT  두께: 도어·서랍전판(MDF 18T 전면) 1.0, 나머지 0.6 (§2 "도어 1mm / 본체 0.6mm").
      // edgeCode 밴드 색: 전면·마감재는 면과 같은 마감이라 그 행의 finishCode, 몸통·바닥·손잡이는 null.
      // ============================================================
      function bomEdgeSidesOf(edge, w, h) {
        const e = String(edge || '').trim();
        const tall = h > w;
        const sides = { L: false, R: false, T: false, B: false };
        if (e === '4면') {
          sides.L = sides.R = sides.T = sides.B = true;
        } else if (e === '3면') {
          if (tall) { sides.L = sides.T = sides.B = true; } else { sides.T = sides.L = sides.R = true; }
        } else if (e.indexOf('2면(가로)') === 0) {
          sides.T = sides.B = true;
        } else if (e.indexOf('2면') === 0) {
          if (tall) { sides.L = sides.R = true; } else { sides.T = sides.B = true; }
        } else if (e.indexOf('1면(세로)') === 0) {
          // 측판 앞변 — 높이 방향 변 하나 (판이 높든 낮든 L). 2026-11-20 사장님 「측판의 엣지는 앞면 하나만 바르면되. 천지판이 들어가는 부분은 안발라도 됨」
          sides.L = true;
        } else if (e.indexOf('1면') === 0) {
          if (tall) sides.L = true; else sides.B = true;
        }
        return sides;
      }

      function bomEdgeLenOf(sides, w, h) {
        return Math.round((sides.L ? h : 0) + (sides.R ? h : 0) + (sides.T ? w : 0) + (sides.B ? w : 0));
      }

      function bomEdgeThicknessOf(slot) {
        return (slot === 'door' || slot === 'drawerFront') ? 1.0 : 0.6;
      }

      const BOM_EDGE_CODE_SLOTS = ['door', 'drawerFront', 'finishing'];

      /**
       * 붙박이장 통의 여닫이 도어 — 수와 재단 높이. extractWardrobe 의 도어 행과 **같은 식**이다 (두 갈래 모두):
       *   수   mod.doorCount, 없으면 max(1, round(W/450))
       *   높이 좌대 + 몸통(item.h − 좌대 − 상몰딩) − 20, 외부 서랍이 있으면 − 단수 × 350
       * 2026-10-13 (B4): 경첩이 이 값을 쓴다. 예전엔 mod.h(2280) 로 세서 외부 서랍 위 1620 도어에 2170 보링이 나갔고,
       *   doorCount 가 없는 통(짧은옷 기본형)은 도어 2장이 자재에 있는데 경첩이 0 이었다.
       * 붙박이장 통이 아니면 null.
       */
      function bomWardrobeDoorOf(item, mod) {
        const category = item && (item.categoryId || item.category);
        if (category !== 'wardrobe' || !mod || (mod.pos !== 'wardrobe' && mod.pos !== 'tall')) return null;
        const specs = item.specs || {};
        const pedestalH = parseFloat(specs.wardrobePedestal) || WR_DEFAULTS.PEDESTAL_H;
        const moldingH = parseFloat(specs.wardrobeMoldingH) || WR_DEFAULTS.MOLDING_H;
        const totalH = parseFloat(item.h) || WR_DEFAULTS.DEFAULT_H;
        const bodyH = totalH - pedestalH - moldingH;
        const W = parseFloat(mod.w) || 900;
        const drawerCount = mod.drawerCount || 0;
        const external = mod.isExternalDrawer && drawerCount > 0 ? drawerCount * 350 : 0;
        // 2026-10-20 (도어 1580): 외부 서랍 위 도어는 몸통 − 서랍모듈H (extractWardrobe 와 같은 식)
        // 2026-10-31 인몰딩 — 도어가 몰딩을 덮어 위로 늘어난다 (bom-wardrobe-rules doorTopExtraOf, extractWardrobe 와 같은 식)
        const extra = WardrobeRules && WardrobeRules.doorTopExtraOf ? WardrobeRules.doorTopExtraOf(specs) : 0;
        return { count: mod.doorCount || Math.max(1, Math.round(W / 450)), h: (external ? bodyH - external : pedestalH + bodyH - 20) + extra };
      }

      /**
       * 붙박이장 「나눈 도어」 — 2026-12-07 대표님 (wardrobe.md 「도어 나누기」). 몸통 둘(하부장 + 상부장) 위 통 도어 한 장을 몸통마다 한 장씩으로.
       *   간격 4 (DOOR_SPLIT_GAP — 두 몸통 이음 선에서 위아래 2 씩). 아래 · 위 끝은 통 도어 그대로:
       *     아래 도어 = 좌대 + 아래 몸통 − 20 − 2 · 위 도어 = 위 몸통 − 2 (+ 인몰딩 늘림 doorTopExtraOf)   → 아래 + 4 + 위 = 통 도어
       *   값 = 모듈 doorSplit true (브리지가 구조 s.doorSplit 를 옮긴다). 몸통 높이는 extractWardrobe 상하분리형과 같은 식 (mod.upperH · lowerH).
       *   나누지 않는 경우 (값을 쓰지 않고 까닭을 알린다): 몸통이 하나인 통 · 외부 서랍 통 (도어가 서랍모듈 위부터 — 나눈 도어 식이 정해지지 않았다) ·
       *     두 몸통 높이의 합이 통 몸통 높이와 다른 통 (통 도어와 끝이 이어지지 않는다).
       * @returns {null | {split:false, reason:string} | {split:true, lowerH:number, upperH:number}}  null = 값 없음 · 붙박이장 통 아님
       */
      function bomWardrobeDoorSplitOf(item, mod) {
        if (!mod || mod.doorSplit !== true || !bomWardrobeDoorOf(item, mod) || !(WR_DEFAULTS.DOOR_SPLIT_GAP > 0)) return null;
        const modType = mod.moduleType || 'long';
        if (modType !== 'short' && modType !== 'shelf') return { split: false, reason: '몸통이 하나인 통입니다' };
        if (mod.isExternalDrawer && (mod.drawerCount || 0) > 0) return { split: false, reason: '외부 서랍 통은 도어 나누기 규칙이 정해지지 않았습니다' };
        const specs = item.specs || {};
        const pedestalH = parseFloat(specs.wardrobePedestal) || WR_DEFAULTS.PEDESTAL_H;
        const moldingH = parseFloat(specs.wardrobeMoldingH) || WR_DEFAULTS.MOLDING_H;
        const bodyH = (parseFloat(item.h) || WR_DEFAULTS.DEFAULT_H) - pedestalH - moldingH;
        const upperH = parseFloat(mod.upperH) || Math.floor(bodyH / 2);
        const lowerH = parseFloat(mod.lowerH) || Math.floor(bodyH / 2);
        // 두 몸통이 통 높이를 꽉 채워야 아래 + 4 + 위 = 통 도어다 (플래너 길은 늘 그렇다 — splitStack). 아니면 나누지 않는다
        if (lowerH + upperH !== bodyH) return { split: false, reason: '두 몸통 높이의 합이 통 몸통 높이와 다릅니다' };
        const extra = WardrobeRules && WardrobeRules.doorTopExtraOf ? WardrobeRules.doorTopExtraOf(specs) : 0;
        const half = WR_DEFAULTS.DOOR_SPLIT_GAP / 2;
        return { split: true, lowerH: pedestalH + lowerH - 20 - half, upperH: upperH - half + extra };
      }

      /**
       * 냉장고장 모듈의 여닫이 도어 — extractFridge 도어 행과 같은 식. 키큰장·홈카페장·상부장 H + 20, 하부장 H − 30,
       * 수는 mod.doorCount 없으면 1. 그 밖 타입(EL장·냉장고 자리)은 null — 경첩은 예전 경로(리프트업 등 제 철물)를 탄다.
       * 2026-10-13 (B4): 예전엔 mod.h 그대로 세서 보링이 도어보다 20 짧은 높이 기준이었다.
       */
      function bomFridgeDoorOf(item, mod) {
        const category = item && (item.categoryId || item.category);
        // 2026-10-24: 플래너 모듈(pos 있음)은 싱크대 규칙이다 (fridge.md 머리 — 자재 행도 extractSink). 이 표는 예전 화면의 type 모듈만.
        //   예전엔 플래너 냉장고장 품목의 키큰장 단(type 'tall', pos 'lower')도 여기서 H + 20 으로 셈해 자재 행(단 규칙 H − 4)과 어긋났다.
        if (category !== 'fridge' || !mod || mod.pos) return null;
        const t = mod.type || '';
        if (t !== 'tall' && t !== 'homecafe' && t !== 'upper' && t !== 'lower') return null;
        const H = parseFloat(mod.h) || 2000;
        return { count: mod.doorCount || 1, h: t === 'lower' ? H - 30 : H + 20 };
      }

      /**
       * 서랍장 모듈 — 전면이 전부 "마이다"라 보링하지 않는다 (2026-10-18 사장님: "서랍 도어는 마이다라고 해서 보링을 하지 않음",
       * 맨 위 칸 전면까지 전부). 하부 라인의 서랍장(싱크·단순 카테고리)이 해당한다. 키큰장 단은 제 규칙(bomTallTierDoorH)을 탄다.
       * 자재 행은 그대로(도어·서랍도어) — 경첩·보링만 내지 않는다.
       */
      function bomIsMaidaModule(mod) {
        // 2026-10-24: 키큰장 서랍 단(맨 아래 단)도 싱크 서랍장과 같다 — 전면이 서랍 레이아웃이다
        //   2026-11-05: 위 서랍 + 아래 도어는 아래 도어가 경첩 여닫이 (사장님 확정 「경첩 여닫이」) — 경첩은 그 도어만 (bomDrawerTopDoorH)
        return Boolean(mod && mod.isDrawer && mod.pos === 'lower' && !bomDrawerTopOf(mod) && (!bomTallTierOf(mod) || bomTallDrawerTier(mod)));
      }
      /** 위 서랍 + 아래 도어 하부장인가 (2026-11-05 사장님 — 브리지 drawerLayout 'drawerTop') */
      function bomDrawerTopOf(mod) {
        return Boolean(mod && mod.isDrawer && mod.drawerLayout === 'drawerTop');
      }
      /**
       * 위 서랍 + 아래 도어의 도어 — 경첩 수 · 보링이 자재 행 도어 높이와 같게 (레이아웃 아래 전면, MaterialExtractor.drawerLayoutOf 와 같은 답).
       * @returns {number|null} 도어 재단 높이 (레이아웃이 없으면 null)
       */
      function bomDrawerTopDoorH(mod, specs) {
        if (!bomDrawerTopOf(mod) || !DrawerRules) return null;
        const me = new MaterialExtractor();
        const T = me.thicknessFor(specs || {});
        const L = me.drawerLayoutOf(mod, parseFloat(mod.h) || 0, T, bomFloatDrawerDropOf(mod, specs), specs);
        const f = L && L.fronts.find((x) => x.kind === 'door');
        return f ? f.h : null;
      }

      /** 손잡이 줄 「푸쉬」 — 붙박이장 푸쉬 줄(extractHandles nameMap)과 같은 이름. 키큰장의 찬넬 없는 도어가 이 줄로 나간다 (2026-12-08, bomTallPushDoorOf) */
      const BOM_HANDLE_PUSH = '푸쉬';

      /**
       * C찬넬 길이 조각 — 2026-12-08 대표님 「C찬넬도 같은 규칙 사용」 (hardware.md §7 `c_channel_pieces`).
       *   C찬넬 품목(specs.handle 'C찬넬')에서 목찬넬과 **같은 자리 · 같은 조각 길이 · 같은 수량**으로 C찬넬 조각을 낸다:
       *   줄 조각(linePlanOf channel — 하부 줄 붙은 모듈끼리 · 모듈 경계에서만 자름 · 최대 2400 · 최소 800 · 벽마다 · 하부 밥솥장 쌓인 칸에서 끊김) +
       *   모듈 몫(키큰장 아래 단 · 서랍장 중간 · 밥솥장 밑 서랍 위 — 모듈 폭 한 조각).
       *   C찬넬은 사 오는 알루미늄 프로파일 — 판재가 아니라 **철물 행**(분류 CATEGORY, 규격 = 조각 길이)이라 재단 배치 · 판재 원장에 들지 않는다.
       *   막대 수는 목찬넬 막대와 같은 셈 (bom-site-bar-rules.js cChannelBarsOf — 막대 길이 · 톱날은 목찬넬 막대와 같은 값 — C찬넬 막대 길이 = 2026-12-08 목찬넬과 같게).
       *   → 2026-12-09 대표님: C찬넬 막대 = 사 오는 길이 3000 (bom-site-bar-rules C_CHANNEL_BAR.LEN), 톱날은 목찬넬 막대와 같은 값.
       *   C찬넬 품목의 몸통 · 도어 치수(도어 높이 · 측판 따내기 · 처짐방지목)는 바꾸지 않는다 — 조각 자리만 목찬넬 규칙을 빌린다.
       *   → 2026-12-09 대표님 「1. 추천」: 측판 따내기 · 처짐방지목은 C찬넬도 목찬넬과 같은 짜임 (65 × 28, BOM_C_CHANNEL_NOTCH · bomChannelNotchOf).
       *     도어 높이(H − 30 · 키큰장 단 도어)는 그대로다.
       *   AS_WOOD = 조각 자리를 셀 때만 쓰는 손잡이 값 (목찬넬 판정 includes('목찬넬') 이 서는 값 — FurnitureOptionCatalog handle 의 목찬넬 이름)
       */
      /**
       * C찬넬 측판 따내기 — 2026-12-08 대표님 Q7 「② C찬넬 품목도 측판 따내기를 한다 · 65,28」.
       *   목찬넬 따내기 「70 × 40」(bom-drawer-rules CHANNEL_TOP_NOTCH_H 70 · CHANNEL_BASE_W 40 — 높이 × 깊이)과 같은 차례로 읽는다:
       *   H 65 = 측판 위에서 아래로 (70 자리) · D 28 = 앞에서 뒤로 (40 자리).
       *   엔진 적용 대기 — 따내기가 앞 밴드 자리 · 처짐방지목 길이(목찬넬 −70) · 서랍 박스 자리와 한 짜임이라 그 셈을 대표님께 여쭌 뒤.
       *   (목찬넬은 따내기 높이만큼 앞 밴드가 내려가고(bom-assembly yFront) 처짐방지목이 짧아진다(bandH = H − 2T − 70) — C찬넬도 같은 짜임인지는 대표님 답 대기)
       *   → 2026-12-09 대표님 「1. 추천」 (①) 「목찬넬과 같은 짜임」 — 엔진 적용: 값은 bom-drawer-rules C_CHANNEL_TOP_NOTCH_H · C_CHANNEL_NOTCH_D
       *     (이 상수와 같은 값 — 시험이 맞춰 본다), 서랍장 중간 따내기 C_CHANNEL_MID_NOTCH_H 65 (2026-12-09 다시 여쭘 답, 깊이 28 은 위와 같게).
       *     앞 밴드는 65 따내기 아래 · 처짐방지목 H − 2T − 65 · 세로칸막이 · 속서랍 윗선 65 · 서랍 박스 칸 「250 − 65 − 밴드 − 지판」 · 멍가림판 H − 65.
       *     MDF 목찬넬 전면 · 지면판은 내지 않는다 (C찬넬은 알루미늄 — 조각은 철물 행, extractCChannelPieces).
       */
      const BOM_C_CHANNEL_NOTCH = Object.freeze({ H: 65, D: 28 });

      const BOM_C_CHANNEL = Object.freeze({
        CATEGORY: 'C찬넬', TOP: 'C찬넬', MID: 'C찬넬(중간)', AS_WOOD: '찬넬 (목찬넬)',
        NOTE: '알루미늄 프로파일 — 재단 배치에 넣지 않는다 · 목찬넬과 같은 자리 · 조각 (2026-12-08 대표님)',
        // 2026-12-09 대표님 값 「… 꺽쇠 1개 200원 · 마감캡 2개 500원」 — 조각마다 붙는 부속 (extractCChannelPieces):
        //   마감캡 「2개」 = 조각 하나의 양 끝에 하나씩 → 조각 수 × CAP_PER_PIECE
        //   꺽쇠 「목찬넬 수량 정하는 방법으로 재단되는 경우 +2씩」 = 목찬넬과 같은 조각 셈의 조각 하나마다 2개 → 조각 수 × BRACKET_PER_PIECE
        CAP: 'C찬넬 마감캡', CAP_PER_PIECE: 2,
        CAP_NOTE: '조각 하나 양 끝 2개 (2026-12-09 대표님 「마감캡 2개」)',
        BRACKET: 'C찬넬 꺽쇠', BRACKET_PER_PIECE: 2,
        BRACKET_NOTE: '조각 하나마다 2개 (2026-12-09 대표님 「목찬넬 수량 정하는 방법으로 재단되는 경우 +2씩」)',
      });

      /**
       * C찬넬 색 — 2026-12-09 대표님 값 「3000mm 당 실버 29,000원 · 흑니켈 · 골드 · 화이트 33,000원」: 색마다 막대 값이 다르다.
       *   품목 사양 specs.handleColor — VALUES 가운데 하나, 없거나 모르는 값이면 DEFAULT 실버.
       *   C찬넬 줄 규격에 붙인다: 조각 · 막대 '<길이>mm · <색>' · 마감캡 · 꺽쇠 '<색>' (앱 값 셈이 막대 규격 끝의 색으로 단가를 고른다).
       *   목찬넬 품목에는 쓰지 않는다.
       */
      const BOM_C_CHANNEL_COLOR = Object.freeze({ VALUES: Object.freeze(['실버', '흑니켈', '골드', '화이트']), DEFAULT: '실버' });
      function bomCChannelColorOf(specs) {
        const v = String((specs && specs.handleColor) || '').trim();
        return BOM_C_CHANNEL_COLOR.VALUES.indexOf(v) >= 0 ? v : BOM_C_CHANNEL_COLOR.DEFAULT;
      }

      /** 경첩 컵 사이 최소 간격(mm) — 이보다 가까우면 비고에 [확인 필요] (끝 110 규칙이 짧은 도어에서 무너진다). */
      const BOM_HINGE_MIN_GAP = 100;

      // ============================================================
      // 경첩 자리 (보링) — 2026-12-08 대표님 「플래너에서 설계한 그대로 넘기면 됨. 대신 자동으로 경첩 자리를 표시할 것,
      //   최대한 선반에 겹치지 않게 통일된 위아래 치수로 설정 (예: 2200 높이 도어에 경첩 총 4구 보링 위에서 110, 700, 아래에서 110, 700)」
      //   (hardware.md §1 `boring_positions` · `hinge_place`).
      //   경첩 수는 그대로 (≤ 900 → 2 · ≤ 1600 → 3 · 넘으면 4 · 폭 > 600 이면 +1), 끝 110 그대로 (2026-10-13 확정).
      //   안쪽 경첩은 위 · 아래에서 같은 치수 A:  4구 [110, A, H − A, H − 110] · 5구 [110, A, H/2, H − A, H − 110]. 2구 · 3구 식은 그대로.
      //   A 가 그 도어에 맞지 않으면(안쪽 컵 간격이 BOM_HINGE_MIN_GAP 보다 좁다) 예전 셈 — 4구 H/3 (위아래 같은 치수다) · 5구 끝 110 사이 균등.
      //     (짧은 4구 H/3 — 2026-12-08 대표님 확인 「①」. 붙박이장도 같은 셈 — 2026-12-08 대표님 확인 「①」)
      //   도어 뒤 몸통에 고정된 판(단 이음 = 천판 · 지판 · 밴드, 선반, 수평 칸막이)과 겹치면 A 를 위 · 아래 **같이** 옮긴다 —
      //   기본값에서 가장 가까운 겹치지 않는 값. 3구 · 5구의 가운데 경첩은 따로 가장 가까운 자리로 (이때는 대칭이 아니다). 끝 110 은 옮기지 않는다.
      //   판 높이는 엔진이 아는 값만 쓴다 — 합친 도어의 단 몸통 높이(span) · 붙박이장 통 배치(layoutWardrobeModule) ·
      //   플래너 구조 선반 자리(mod.shelfYs — 브리지가 구조 s.shelves 를 싣는다, 조립 명세 opts.shelfY 와 같은 값). 모르는 선반은 지어내지 않는다.
      //   끝까지 못 피하면 겹침이 가장 적은 값을 쓰고 경첩 행 비고에 무엇과 겹치는지 한 줄 (합친 도어는 알림에도).
      // ============================================================
      /**
       * 새 숫자 — 2026-12-08 대표님 확인 (CLEAR · STEP · RANGE 「① 그대로」, INNER 700 은 대표님 예시):
       *   END    끝 경첩 — 도어 위 · 아래 끝에서 (2026-10-13 확정, 그대로)
       *   INNER  안쪽 경첩 A — 위 · 아래 끝에서 같은 치수 (대표님 예시 「위에서 110, 700, 아래에서 110, 700」)
       *   CLEAR  경첩 컵 중심 ~ 판 면 최소 거리 — 이보다 가까우면 겹침 (컵 지름 35 의 반 17.5 + 여유) [2026-12-08 대표님 확인]
       *   STEP   겹칠 때 A · 가운데 경첩을 옮기는 걸음 [2026-12-08 대표님 확인]
       *   RANGE  기본 자리에서 옮길 수 있는 범위 (±) [2026-12-08 대표님 확인]
       */
      const BOM_HINGE_PLACE = Object.freeze({ END: 110, INNER: 700, CLEAR: 30, STEP: 10, RANGE: 300 });

      /** 경첩 수 — 높이(재단 도어 H)로 2 · 3 · 4, 여닫이 도어 폭이 BOM_HINGE_WIDE_DOOR_W 를 넘으면 +1 (HardwareExtractor.getHingeCount 와 같은 문턱) */
      function bomHingeCountOf(doorH, doorW) {
        const base = doorH <= 900 ? 2 : doorH <= 1600 ? 3 : 4;
        return base + (doorW > BOM_HINGE_WIDE_DOOR_W ? 1 : 0);
      }

      /** 몸통 판 두께 — MaterialExtractor.thicknessFor 와 같은 답 (설정 없는 추출기 기준) */
      function bomBodyTOf(specs) {
        const t = parseFloat((specs || {}).bodyThickness);
        if (Number.isFinite(t) && t > 0) return t;
        return typeof BODY_THICKNESS_DEFAULT !== 'undefined' ? BODY_THICKNESS_DEFAULT : 15;
      }

      /**
       * 경첩 자리 — 도어 위 끝 기준 mm (boring[]).
       * @param {number} H      재단 도어 높이
       * @param {number} count  경첩 수
       * @param {Array<{p0:number, p1:number, what:string}>} [panels]  도어 뒤 고정 판 — 도어 위 끝에서 p0 ~ p1 (p0 < p1)
       * @returns {{boring:number[], hits:Array<{at:number, what:string, p0:number, p1:number}>, avoided:Array<{what:string, p0:number, p1:number}>, base:number[]}}
       *   base = 판을 보지 않은 자리 · avoided = 기본 자리에서 겹쳤는데 옮겨 피한 판 · hits = 옮겨도 남은 겹침 (끝 110 포함)
       */
      function bomHingeBoringOf(H, count, panels) {
        const P = BOM_HINGE_PLACE, G = BOM_HINGE_MIN_GAP, E = P.END;
        const list = (panels || []).filter((p) => p && p.p1 > 0 && p.p0 < H);
        const over = (c, p) => { const lo = p.p0 - P.CLEAR, hi = p.p1 + P.CLEAR; return c > lo && c < hi ? Math.min(c - lo, hi - c) : 0; };
        const hitsAt = (c) => list.filter((p) => over(c, p) > 0);
        const cost = (cs) => cs.reduce((a, c) => a + list.reduce((b, p) => b + over(c, p), 0), 0);
        const steps = Math.floor(P.RANGE / P.STEP);
        /** 기본 v0 에서 가장 가까운 (±STEP) 값 — ok(v) 인 것 중 겹침이 없는 첫 값, 없으면 겹침이 가장 적은 값 (같으면 가까운 쪽, 위쪽 먼저) */
        const nearest = (v0, ok, cs) => {
          let best = null;
          for (let k = 0; k <= steps; k++) {
            for (const v of k ? [v0 - k * P.STEP, v0 + k * P.STEP] : [v0]) {
              if (!ok(v)) continue;
              const c = cost(cs(v));
              if (c === 0) return v;
              if (!best || c < best.c) best = { v, c };
            }
          }
          return best ? best.v : v0;
        };
        let base, boring;
        if (count <= 2) {
          base = boring = [E, H - E];
        } else if (count === 3) {
          const mid = Math.round(H / 2);
          base = [E, mid, H - E];
          const m = nearest(mid, (v) => v - E >= G && H - E - v >= G, (v) => [v]);
          boring = [E, m, H - E];
        } else if (count === 4 || count === 5) {
          const mid = Math.round(H / 2);
          const okA = count === 4 ? (a) => a - E >= G && H - 2 * a >= G : (a) => a - E >= G && mid - a >= G;
          // A 가 맞지 않는 짧은 도어 — 예전 셈 (4구 H/3 · 5구 끝 110 사이 균등). 둘 다 위아래 같은 치수다
          const A0 = okA(P.INNER) ? P.INNER : count === 4 ? Math.round(H / 3) : Math.round(E + (H - 2 * E) / 4);
          base = count === 4 ? [E, A0, H - A0, H - E] : [E, A0, mid, H - A0, H - E];
          const A = list.length ? nearest(A0, (a) => a === A0 || okA(a), (a) => [a, H - a]) : A0;
          if (count === 4) boring = [E, A, H - A, H - E];
          else {
            const m = list.length ? nearest(mid, (v) => v - A >= G && H - A - v >= G, (v) => [v]) : mid;
            boring = [E, A, m, H - A, H - E];
          }
        } else {
          // 6구 이상 — 지금 셈 그대로 (끝 110 사이 균등). 경첩 수 규칙으로는 나오지 않는다 (4 + 폭 1)
          const span = H - 2 * E;
          base = boring = Array.from({ length: count }, (_, i) => Math.round(E + (span * i) / (count - 1)));
        }
        const hits = [];
        boring.forEach((c) => hitsAt(c).forEach((p) => hits.push({ at: c, what: p.what, p0: p.p0, p1: p.p1 })));
        const avoided = [];
        base.forEach((c, i) => {
          if (boring[i] === c) return;
          hitsAt(c).forEach((p) => { if (!avoided.some((q) => q.p0 === p.p0 && q.p1 === p.p1) && over(boring[i], p) === 0) avoided.push({ what: p.what, p0: p.p0, p1: p.p1 }); });
        });
        return { boring, hits, avoided, base };
      }

      /** 남은 겹침 한 줄 — 「위에서 700: 선반 (위에서 690 ~ 708)」 */
      function bomHingeHitText(hits) {
        return hits.map((h) => `위에서 ${h.at}: ${h.what} (위에서 ${Math.round(h.p0)} ~ ${Math.round(h.p1)})`).join(', ');
      }

      /** 자리 글 — 「위에서 110 · 700 / 아래에서 110 · 700」 (홀수의 가운데는 「/ 가운데 위에서 n」) */
      function bomHingeSpotText(boring, H) {
        const n = boring.length;
        const half = Math.floor(n / 2);
        const top = boring.slice(0, half);
        const bottom = boring.slice(n - half).map((v) => H - v).reverse();
        return `위에서 ${top.join(' · ')} / 아래에서 ${bottom.join(' · ')}${n % 2 ? ` / 가운데 위에서 ${boring[half]}` : ''}`;
      }

      /** 판 높이(몸통 좌표 — 아래에서 y0 ~ y1) → 도어 위 끝 좌표 (도어 위 끝 = top) */
      const bomPanelsFromTop = (body, top) => body.map((p) => ({ p0: top - p.y1, p1: top - p.y0, what: p.what }));
      /** 구조 선반 자리(중심 y) → 판 (두께 T) */
      const bomShelfPanels = (ys, T, base, what) => (Array.isArray(ys) ? ys : [])
        .map(Number).filter(Number.isFinite).map((y) => ({ y0: base + y - T / 2, y1: base + y + T / 2, what: what || '선반' }));

      /**
       * 합친 도어 뒤 고정 판 — 단 이음(아래 단 천판 · 밴드 + 위 단 지판, 이음 선 ± T)과 선반.
       *   선반은 이 단의 구조 자리(mod.shelfYs)와 span 에 실려 온 단마다 자리(span[i].shelves — 있으면)만. 몸통 좌표 = 구간 맨 아래 단 몸통 밑에서.
       */
      function bomMergedDoorPanelsOf(mod, specs, merge) {
        const span = (mod && mod.doorMerge && mod.doorMerge.span) || [];
        const T = bomBodyTOf(specs);
        const body = [];
        let cum = 0;
        span.forEach((t, i) => {
          const h = parseFloat(t.h) || 0;
          const own = i === 0 && Array.isArray(mod.shelfYs) ? mod.shelfYs : t.shelves;
          bomShelfPanels(own, T, cum).forEach((p) => body.push(p));
          cum += h;
          if (i < span.length - 1) body.push({ y0: cum - T, y1: cum + T, what: '단 이음' });
        });
        return bomPanelsFromTop(body, merge.y0 + merge.doorH);
      }

      /**
       * 합친 도어 경첩 — 경첩 수 · 자리 (알림 · 경첩 행이 같은 답을 쓴다).
       * @returns {{count:number, H:number, boring:number[], hits:Array, avoided:Array}}
       */
      function bomMergedHingeOf(mod, specs, merge) {
        const doorCount = mod.doorCount || 0;
        const doorW = parseFloat(mod.doorW) || (Math.floor((parseFloat(mod.w) || 0) / Math.max(1, doorCount)) - 4);
        const count = bomHingeCountOf(merge.doorH, doorW);
        const r = bomHingeBoringOf(merge.doorH, count, bomMergedDoorPanelsOf(mod, specs, merge));
        return Object.assign({ count, H: merge.doorH }, r);
      }

      /**
       * 붙박이장 통 도어 뒤 고정 판 — 통 배치(layoutWardrobeModule — 추출기 extractWardrobe 와 같은 입력)의 몸통 이음 · 선반 · 수평 칸막이.
       *   통 구조 블록이 없는 옛 설계는 몸통 이음만 (선반 자리는 정해지지 않았다). 몸통 좌표 = 좌대 위 몸통 밑에서.
       * @returns {{body:Array, bodyH:number, extra:number, lowerH:number}}
       */
      function bomWardrobePanelsOf(item, mod) {
        const specs = item.specs || {};
        const T = bomBodyTOf(specs);
        const pedestalH = parseFloat(specs.wardrobePedestal) || WR_DEFAULTS.PEDESTAL_H;
        const moldingH = parseFloat(specs.wardrobeMoldingH) || WR_DEFAULTS.MOLDING_H;
        const bodyH = (parseFloat(item.h) || WR_DEFAULTS.DEFAULT_H) - pedestalH - moldingH;
        const extra = WardrobeRules && WardrobeRules.doorTopExtraOf ? WardrobeRules.doorTopExtraOf(specs) : 0;
        const modType = mod.moduleType || 'long';
        const external = mod.isExternalDrawer && (mod.drawerCount || 0) > 0 ? mod.drawerCount * 350 : 0;
        const avail = bodyH - external;
        const lowerH = parseFloat(mod.lowerH) || Math.floor(avail / 2);
        const body = [];
        const block = (WardrobeRules && mod.wardrobe) ? WardrobeRules.normalizeBlock(mod.wardrobe) : null;
        const L = block && (block.preset || block.cells) ? WardrobeRules.layoutWardrobeModule({
          W: parseFloat(mod.w) || WR_DEFAULTS.SAMPLE_CELL_W,
          D: parseFloat(mod.d) || parseFloat(item.d) || WR_DEFAULTS.DEFAULT_D,
          T, bodyH,
          preset: block.preset, cells: block.cells, drawers: block.drawers, externalDrawer: block.externalDrawer,
          cellShelves: block.cellShelves, cellSplits: block.cellSplits, cellShelfYs: block.cellShelfYs, cellRods: block.cellRods,
          doorCount: mod.doorCount, hingeSide: mod.hingeSide,
        }) : null;
        if (L) {
          const cars = (L.carcasses || []).slice().sort((a, b) => a.y0 - b.y0);
          cars.forEach((c, i) => { if (i > 0) body.push({ y0: c.y0 - T, y1: c.y0 + T, what: '몸통 이음' }); });
          (L.shelves || []).forEach((s) => body.push({ y0: s.y, y1: s.y + T, what: '선반' }));
          (L.dividers || []).filter((d) => d.axis === 'h').forEach((d) => body.push({ y0: d.y, y1: d.y + T, what: '칸막이' }));
        } else {
          if (external) body.push({ y0: external - T, y1: external + T, what: '몸통 이음' });
          if (modType === 'short' || modType === 'shelf') body.push({ y0: external + lowerH - T, y1: external + lowerH + T, what: '몸통 이음' });
        }
        return { body, bodyH, extra, lowerH };
      }

      /** 도어 밑단 자리 (몸통 밑에서) — 조립 명세 doorYOf 와 같은 식. 모르면 null */
      function bomDoorY0Of(pos, H, h) {
        if (h === H - ASM.DOOR_GAP) return ASM.DOOR_GAP / 2;
        if (pos === 'upper' && h >= H) return H - h;
        if (pos === 'lower' && h < H) return 0;
        return null;
      }

      class MaterialExtractor {
        // W12-1: 제조 표준은 data-constants.js 가 정본.
        // Jest/Node 에서는 그 파일이 로드되지 않으므로 같은 값을 폴백으로 둔다
        // (corner-engine.js 의 CORNER_* 폴백과 동일한 방식).
        constructor(config = {}) {
          this.PANEL_W = config.sheetW || (typeof SHEET_W !== 'undefined' ? SHEET_W : 1220);
          this.PANEL_H = config.sheetH || (typeof SHEET_H !== 'undefined' ? SHEET_H : 2440);
          this.T = config.thickness
            || (typeof BODY_THICKNESS_DEFAULT !== 'undefined' ? BODY_THICKNESS_DEFAULT : 15);
        }

        // ========================================
        // W12-1: 몸통 두께는 설계별 선택값 (15T 90% / 18T 가끔)
        // 천판·지판 폭이 W-2T 로 파생되므로 15T→W-30, 18T→W-36 이 된다.
        // 도어(MDF 18T)는 몸통 두께와 무관하며 여기를 따르지 않는다.
        // ========================================
        thicknessFor(specs) {
          const t = parseFloat((specs || {}).bodyThickness);
          return Number.isFinite(t) && t > 0 ? t : this.T;
        }

        // ========================================
        // 메인 추출 함수
        // ========================================
        extract(designData) {
          const materials = [];
          const items = designData.items || [];
          // 2026-10-24 D9: 발행 전 확인창에 띄울 알림 (마감재 없음 등) — bom-preflight.js opts.notices 가 오류로 올린다
          this._notices = [];

          // ★ 같은 카테고리 아이템 카운트 (싱크대 2개 등)
          const categoryCounts = {};
          const categoryTotals = {};
          items.forEach(item => {
            const cat = item.categoryId || item.category;
            categoryTotals[cat] = (categoryTotals[cat] || 0) + 1;
          });

          dlog('[MaterialExtractor] 추출 시작, 아이템 수:', items.length, 'categoryTotals:', JSON.stringify(categoryTotals));

          items.forEach((item, itemIdx) => {
            // ★ categoryId 사용 (category가 아님!)
            const category = item.categoryId || item.category;
            categoryCounts[category] = (categoryCounts[category] || 0) + 1;
            // B1: 이 품목의 부재 식별 문맥 — add() 가 partId·slot 을 붙일 때 읽는다.
            this.beginItem(item, itemIdx);
            // 2026-10-26 사장님 확정: 싱크 상몰딩 계획(벽마다 · 빈 자리 건너 · 깊이가 같은 키큰장은 이어서) — 상자 모듈(오픈장 · 밥솥장 ·
            //   홈카페장 · EL장)을 걷어내기 **전** 모듈로 한 번 세운다. 키큰장 단이 상자 모듈이어도 그 자리가 이음을 막거나(깊이 다름)
            //   그 단의 상몰딩이 빠져야(이어짐) 하기 때문이다 — 상자 모듈 단의 상몰딩도 addTallMoldingPart 를 지난다.
            this._ctx.sinkMolding = this.sinkMoldingPlanOf(item);
            // 2026-10-26 사장님 확정: 상몰딩 · 걸레받이 · 목찬넬 조각 (자리마다 모듈 경계에서 800~2400) — 같은 까닭으로 걷어내기 전 품목으로
            this._ctx.linePlan = this.linePlanOf(item);
            // ★ 같은 카테고리 2개 이상이면 #1, #2 접두사 부여
            const prefix = categoryTotals[category] > 1 ? `#${categoryCounts[category]} ` : '';
            // ★ 품목 라벨 (아이템 구분용)
            // B3: 단순 카테고리 라벨은 규칙표(BOM_SIMPLE_CATEGORY_RULES)에서 — 기존 셋은 그대로.
            const catNames = { sink: '싱크대', island: '아일랜드', door: '도어교체', custom: '비규격장', wardrobe: '붙박이장', fridge: '냉장고장' };
            const simpleRules = BOM_SIMPLE_CATEGORY_RULES[category] || null;
            const catName = catNames[category] || (simpleRules && simpleRules.label) || category;
            const itemLabel = item.labelName || `${prefix}${catName}`;
            const mods = item.modules || [];
            dlog(`[BOM-TRACE] === 아이템 처리: ${itemLabel} ===`);
            dlog(`[BOM-TRACE]   모듈 수: ${mods.length}`);
            dlog(`[BOM-TRACE]   상부장: ${mods.filter(m=>m.pos==='upper').length}개, 하부장: ${mods.filter(m=>m.pos==='lower').length}개`);
            dlog(`[BOM-TRACE]   모듈 상세:`, mods.map(m => `${m.pos}/${m.type}/${m.name}(${m.w})`));
            const beforeLen = materials.length;

            // 2026-09-19: 오픈장은 **카테고리 추출기 앞에서** 걷어낸다.
            //   모듈 타입이라 싱크대에도 붙박이장에도 수납장에도 붙을 수 있는데, 규칙(18T MDF)은
            //   어디 붙든 같다. 카테고리 추출기에 그대로 넘기면 그쪽 규칙(PB 몸통·도어·선반)으로
            //   한 번 더 산출돼 한 상자가 두 벌 나간다.
            // 2026-10-20: 밥솥장도 같은 이유로 먼저 걷어낸다 (상자는 오픈장 규칙 + 도어 한 장).
            // 2026-10-20: 플래너 홈카페장(moduleKind)도 같은 이유로 먼저 걷어낸다 — 어느 품목에 붙든 fridge.md §11 부재표.
            //   EL장 모듈 타입도 같다 (몸통만, 도어 [확인 필요]).
            const catItem = this.extractEls(this.extractHomecafes(
              this.extractRiceCabinets(this.extractOpenCabinets(item, materials, prefix), materials, prefix), materials, prefix),
            materials, prefix);

            switch (category) {
              // 2026-10-20 플래너 점검: 아일랜드는 싱크대 규칙 문서를 같이 쓴다 (docs/design-rules/sink.md "categoryId: sink / island").
              //   분기가 없어 아일랜드 BOM 이 0 개였다(철물만 나왔다). 깊이는 플래너 모듈 깊이(mod.d) 그대로다.
              //   2026-10-20 카드: 사장님이 몸통 깊이를 따로 정한다(770·550 아님) — 값이 올 때까지 측판 비고에 [확인 필요].
              case 'island': {
                const from = materials.length;
                this.extractSink(catItem, materials, prefix);
                for (let i = from; i < materials.length; i++) {
                  const m = materials[i];
                  if (m.part !== '측판') continue;
                  m.note = (m.note ? m.note + ' · ' : '') + BOM_ISLAND_DEPTH_NOTE;
                }
                break;
              }
              // 2026-10-20 카드 "도어만·싱크대 규칙" (사장님): 비규격장은 싱크대 규칙으로 산출한다 (door.md 워크스페이스 = 싱크 기반).
              case 'custom':
              case 'sink':
                this.extractSink(catItem, materials, prefix);
                break;
              // 2026-10-20 같은 카드: 도어교체는 도어 판만 (door.md "BOM: 도어 자재만", ACTIVE_RULES §12 "도어재만").
              //   싱크대 규칙으로 모듈을 풀어 도어·서랍 전면 판만 남긴다 — 도어 치수 규칙을 따로 두지 않는다. 철물은 경첩만 (HardwareExtractor).
              case 'door': {
                const tmp = [];
                const noticeLen = this._notices.length;
                this.extractSink(catItem, tmp, prefix);
                this._notices.length = noticeLen;   // 2026-10-24 D9: 도어 판만 내므로 마감재 알림은 뜻이 없다
                tmp.forEach((m) => { if (BOM_DOOR_ONLY_SLOTS.indexOf(m.slot) >= 0) materials.push(m); });
                break;
              }
              case 'wardrobe':
                this.extractWardrobe(catItem, materials, prefix);
                break;
              // 2026-10-20: 냉장고장이 플래너로 옮겨 왔다. 플래너 브리지가 만든 모듈(pos: 냉장고 위 상부장 'upper',
              //   키큰장 단 'lower'+단 표시)은 싱크대 규칙으로 낸다 — 위장은 2026-09-22 사장님 확정(일반 상부장 규칙),
              //   키큰장 단은 싱크대 옆 키큰장과 같은 sink.md §5.1. 전용 화면이 만든 type 모듈(옛 설계)만 extractFridge.
              case 'fridge':
                //   위장 깊이 = 좌우 EP − 25, 싱크대 상부장처럼 벽에 건다 (2026-10-20 사장님 확정, 구조 단계가 깊이를 앉힌다).
                if ((catItem.modules || []).some((m) => m && m.pos)) this.extractSink(catItem, materials, prefix);
                else this.extractFridge(catItem, materials, prefix);
                break;
              default:
                // B3: 신발장·화장대·수납장·창고장 — 같은 상자 규칙, 카테고리 상수만 다르다 (BOM_SIMPLE_CATEGORY_RULES)
                if (simpleRules) this.extractSimpleBox(catItem, materials, prefix, simpleRules);
                break;
            }
            // 2026-10-19: 기둥·배관 따내기 — 그 모듈의 해당 판 비고에 적는다 (재단기는 사각 판만 자른다)
            this.applyCutoutNotes(item, materials, beforeLen, itemIdx);
            // 2026-11-03 사장님: 콘센트 뒤판 타공 (그 모듈 뒷판 비고) · 알루미늄 프레임 유리 도어 (도어 판 행 → 구매품 행)
            this.applyOutletNotes(item, materials, beforeLen, itemIdx);
            this.applyGlassDoors(item, materials, beforeLen, itemIdx);
            // ★ 새로 추가된 자재에 품목 라벨 태깅
            for (let i = beforeLen; i < materials.length; i++) {
              materials[i].itemLabel = itemLabel;
            }
            this._ctx = null;
            dlog(`[BOM-TRACE]   → 추출된 자재: ${materials.length - beforeLen}개 (누적 ${materials.length}개)`);
          });

          dlog('[MaterialExtractor] 추출 완료, 자재 수:', materials.length, '전체 모듈 목록:', materials.map(m => m.module).filter((v,i,a) => a.indexOf(v)===i));

          return {
            materials,
            notices: this._notices.slice(),
            summary: this.calculateSummary(materials),
            // B1: 엣지밴딩 총길이 — 두께별 { '1': mm, '0.6': mm }. summary 옆에 두는 이유는 calculateEdgeBanding 주석.
            edgeBanding: this.calculateEdgeBanding(materials),
            extractDate: new Date().toISOString(),
          };
        }

        /**
         * 2026-10-19: 기둥·배관 따내기 (플래너 s.cutouts → 브리지 mod.cutouts) — 측판·천판·지판 행의 비고에 붙인다.
         *   치수·수량은 바꾸지 않는다: 원판에서 사각으로 자르고 따내기는 가공이다. 측판은 두 장이 한 행이라
         *   비고가 어느 쪽(좌·우) 판인지 적는다. 그 판 행이 없으면(하부장 천판) 비고 없이 dlog 로 남긴다.
         */
        /** 콘센트 — 그 모듈 뒷판 행 비고에 타공 50 × 80 · 높이 (BOM_OUTLET). 뒷판 행이 없으면(오픈장 등) dlog 만 */
        applyOutletNotes(item, materials, fromIdx, itemIdx) {
          (item.modules || []).forEach((mod) => {
            const o = bomOutletOf(mod);
            if (!o || mod.id === undefined || mod.id === null) return;
            const moduleKey = `${itemIdx | 0}-${String(mod.id)}`;
            const row = materials.slice(fromIdx).find((r) => r.moduleKey === moduleKey && r.part === '뒷판');
            const note = bomOutletNoteOf(o);
            if (!row) { dlog(`[Outlet] ${moduleKey}: ${note} 를 붙일 뒷판 행이 없다`); return; }
            row.note = row.note ? `${row.note} · ${note}` : note;
          });
        }

        /** 알루미늄 프레임 유리 도어 — 그 모듈 도어 판 행을 구매품 행으로 (BOM_GLASS_DOOR). 치수 · 수량 · 부재 이름은 그대로 (조립 명세가 도어 자리에 놓는다) */
        applyGlassDoors(item, materials, fromIdx, itemIdx) {
          (item.modules || []).forEach((mod) => {
            if (!bomGlassDoorOf(mod) || mod.id === undefined || mod.id === null) return;
            const moduleKey = `${itemIdx | 0}-${String(mod.id)}`;
            materials.slice(fromIdx).filter((r) => r.moduleKey === moduleKey && r.part === '도어').forEach((r) => {
              const edges = bomEdgeSidesOf('-', r.w, r.h);
              Object.assign(r, { material: BOM_GLASS_DOOR.MATERIAL, edge: '-', note: BOM_GLASS_DOOR.NOTE, finishCode: '', slot: 'back',
                edges, edgeLen: bomEdgeLenOf(edges, r.w, r.h), edgeT: bomEdgeThicknessOf('back'), edgeCode: null, glassDoor: true });
            });
          });
        }

        applyCutoutNotes(item, materials, fromIdx, itemIdx) {
          const PART = { left: '측판', right: '측판', top: '천판', bottom: '지판' };
          (item.modules || []).forEach((mod) => {
            const cuts = Array.isArray(mod && mod.cutouts) ? mod.cutouts : [];
            if (!cuts.length || mod.id === undefined || mod.id === null) return;
            const moduleKey = `${itemIdx | 0}-${String(mod.id)}`;
            cuts.forEach((c) => {
              const row = materials.slice(fromIdx).find((r) => r.moduleKey === moduleKey && r.part === PART[c.panel]);
              const note = bomCutoutNoteOf(c);
              if (!row || !note) { dlog(`[Cutout] ${moduleKey}: ${note || c.panel} 를 붙일 판 행이 없다`); return; }
              row.note = row.note ? `${row.note} · ${note}` : note;
            });
          });
        }

        // ========================================
        // B1: 부재 식별 문맥 — extract() 가 품목마다, 각 추출기가 모듈 루프마다 세운다.
        //   add() 는 이 문맥으로 partId·slot 을 만든다. 문맥 없이 add() 를 부르면(외부 직접 호출)
        //   품목 0 · 모듈 'none' 으로 떨어져 행은 나오되 식별자만 밋밋하다.
        // ========================================
        /**
         * 2026-10-24 사장님 D9: 좌·우 마감재(휠라 · 몰딩 · EP)는 **도면이 정본** — 플래너에 놓은 마감재(specs.drawnFinishes,
         *   브리지 ui-step1.js 가 적는다)를 그대로 발주한다. 스펙 finishLeft/Right 는 발주에 쓰지 않는다.
         *   휠라 · 몰딩 = MDF 18T, 부재 폭(partW, 60) × 높이(H) / EP = MDF partW(18)T, 깊이(D) × 높이(H) — 플래너가 그린 치수 그대로.
         *   높이는 플래너 규칙(W12-42) 그대로: 휠라 = 옆 도어, 몰딩 · EP = 상판 아래, 상부장 옆은 상부 영역 높이 (하부 · 상부 따로).
         *   비움(gap)은 판이 없다. 쪽(좌/우)은 붙은 모듈의 쪽(side), 없으면 배치 공간 끝(edge).
         *   도면에 마감재가 하나도 없으면 발주하지 않고 발행 전 확인창에 알린다 (사장님 D9 B-1). 치수를 모르는 옛 값도 알린다.
         */
        addDrawnFinishes(materials, epLabel, item) {
          const list = Array.isArray(item && item.specs && item.specs.drawnFinishes) ? item.specs.drawnFinishes : [];
          const ctx = this._ctx || this.beginItem(item, 0);
          const label = (item && item.labelName) || epLabel.replace(/EP$/, '').trim() || '품목';
          const notice = (code, message) => this._notices && this._notices.push({ itemIdx: ctx.itemIdx, code, message });
          if (!list.length) {
            notice('finish-none', `${label}: 도면에 좌·우 마감재(휠라 · 몰딩 · EP)가 없어 마감재를 발주하지 않습니다 — 플래너에서 마감재를 넣었는지 확인해 주세요`);
            return;
          }
          const NAME = { filler: '휠라', molding: '몰딩', ep: 'EP' };
          const pos = (n) => (Number.isFinite(n) && n > 0 ? n : 0);
          let unknown = 0;
          list.forEach((f) => {
            if (!f || !NAME[f.section]) return;   // 비움(gap) — 판이 없다
            const side = f.side || f.edge;
            const partW = pos(f.partW), H = pos(f.H), D = pos(f.D);
            const w = f.section === 'ep' ? D : partW;
            const t = f.section === 'ep' ? partW : 18;
            if (!side || !partW || !H || !w) { unknown++; return; }
            this.beginItemLevel(f.area === 'upper' ? 'upper' : 'lower');
            this.add(materials, epLabel, `${NAME[f.section]}(${side === 'left' ? '좌' : '우'})`, 'MDF', t, w, H, 1, '4면', '도면 마감재');
          });
          if (unknown) {
            notice('finish-unknown', `${label}: 도면 마감재 ${unknown}개의 쪽·치수를 몰라 발주하지 않았습니다 — 플래너를 새로 고친 뒤 결과를 다시 적용해 주세요`);
          }
        }

        beginItem(item, itemIdx) {
          this._ctx = {
            itemIdx: itemIdx | 0,
            item: item || {},
            specs: (item && item.specs) || {},
            // B1: 디테일 마감 모델 — DadamAgent.exportDesign() 이 item.detail 로 넘긴다 (D1). 없으면 null.
            detail: bomDetailOf(item && item.detail),
            mod: null,
            moduleId: 'none',
            section: null,
            seq: {},   // `${itemIdx}|${moduleId}|${kind}` → 다음 k, `…|${partKey}` → 다음 n
          };
          return this._ctx;
        }

        /** 모듈 루프 진입. section 은 'upper'|'lower'|'hood'|'wardrobe'|'tall'… (planner-finish 가 상/하 묶음으로 접는다). */
        beginModule(mod, idx, section) {
          const ctx = this._ctx || this.beginItem(null, 0);
          const m = mod || {};
          const sec = section || m.pos || m.type || null;
          ctx.mod = m;
          ctx.moduleId = (m.id !== undefined && m.id !== null && String(m.id) !== '')
            ? String(m.id)
            : `${sec || 'mod'}-${idx | 0}`;
          ctx.section = sec;
          return ctx;
        }

        /** 품목 단위 행(EP·마감재) — 모듈이 없다. moduleId 'ep'. */
        beginItemLevel(section) {
          const ctx = this._ctx || this.beginItem(null, 0);
          ctx.mod = null;
          ctx.moduleId = 'ep';
          ctx.section = section || null;
          return ctx;
        }

        /** 문맥 카운터 — 같은 키가 몇 번째인지. */
        _nextSeq(key) {
          const ctx = this._ctx;
          const n = ctx.seq[key] || 0;
          ctx.seq[key] = n + 1;
          return n;
        }

        // ========================================
        // B1: 디테일 모델에서 한 행의 마감 코드를 정한다 — 부재 > 모듈 > 섹션 > 품목 > null.
        //   planner-finish.js 가 실려 있으면 그 함수(window.plannerFinishResolve), 아니면 내장판.
        //   행이 대표하는 부재 후보(bomFinishCandidates)를 모두 물어 가장 센 단계를 고른다.
        // @returns {{code:string, level:string}|null}
        // ========================================
        resolveFinish(slot, moduleId, section, partKey) {
          const detail = this._ctx && this._ctx.detail;
          if (!detail || !slot) return null;
          const fn = (typeof window !== 'undefined' && typeof window.plannerFinishResolve === 'function')
            ? window.plannerFinishResolve
            : bomFinishResolveEmbedded;
          let best = null;
          bomFinishCandidates(detail, moduleId, partKey).forEach((c) => {
            const r = fn(detail, slot, c.moduleId, section, c.partKey);
            if (r && (!best || BOM_FINISH_LEVEL_RANK[r.level] < BOM_FINISH_LEVEL_RANK[best.level])) best = r;
          });
          return best;
        }

        /**
         * B1: 도어 마감의 마지막 폴백 — 품목 사양 specs.doorFinishUpper/Lower + doorColorUpper/Lower.
         * 상/하 묶음은 planner-finish 와 같은 규칙(upper·hood → Upper, 나머지 → Lower).
         * 한글 값('무광'·'화이트')은 기판을 몰라 MDF-DEFAULT(코드 없음)로 돌아온다 — bom-finish-color.js 가 정한다.
         */
        legacyDoorEntryFor(section) {
          const specs = (this._ctx && this._ctx.specs) || {};
          const sfx = bomFinishSectionGroup(section) === 'upper' ? 'Upper' : 'Lower';
          const finish = specs['doorFinish' + sfx];
          const color = specs['doorColor' + sfx];
          if (!finish && !color) return null;
          return { doorFinish: finish, doorColor: color };
        }

        // ========================================
        // 자재 추가 헬퍼 (W7-3: mod 옵셔널 — 도어/서랍도어 자동 자재 코드 매핑)
        // B1: 모든 행에 partId·slot 을 더한다 (기존 필드는 그대로 — I4).
        // ========================================

        /** 뒷판 한 장 — 크기는 측판 사쿠리 여부로 (bomBackPanelSize). 비고에 조립 방식을 적는다. */
        addBackPanel(materials, label, W, H, sakuri) {
          const b = bomBackPanelSize(W, H, sakuri);
          this.add(materials, label, '뒷판', 'MDF', BOM_BACK_PANEL_T, b.w, b.h, 1, '-', sakuri ? '사쿠리 홈 끼움' : '측판 뒤 덮음');
        }

        add(arr, module, part, material, thickness, w, h, qty, edge, note = '', mod = null) {
          const ctx = this._ctx || this.beginItem(null, 0);
          const def = bomPartDefOf(part);
          const kindKey = `${ctx.itemIdx}|${ctx.moduleId}|${def.key}`;
          const partKey = def.indexed ? `${def.key}#${this._nextSeq(kindKey)}` : def.key;
          const n = this._nextSeq(`${kindKey}|${partKey}|n`);
          const partId = `${ctx.itemIdx}-${ctx.moduleId}-${partKey}-${n}`;
          const slot = def.slot;

          let finishCode = '';
          // B1: 디테일 모델(item.detail) 이 가장 세다 — 어느 단계(부재/모듈/섹션/품목)든. 뒷판(back)은 칠하지 않는다.
          const resolved = (slot && slot !== 'back') ? this.resolveFinish(slot, ctx.moduleId, ctx.section, partKey) : null;
          if (part === '도어' || part === '서랍도어') {
            // 도어/서랍도어 우선순위: 디테일 모델 > 모듈 doorFinish/doorColor(doorMaterialCode) > 품목 사양 상/하 값
            // 코드가 정해지면 자재(PET/MFB…)·비고(라벨)도 카탈로그에서 따라온다 (W7-3 방식 그대로).
            let dm = null;
            if (resolved) {
              dm = this.doorMatFor({ doorMaterialCode: resolved.code });
              finishCode = resolved.code; // 카탈로그가 모르는 코드라도 지정값은 버리지 않는다
            } else if (mod) {
              dm = this.doorMatFor(mod);
            }
            if (!dm || !dm.code) {
              const legacy = finishCode ? null : this.legacyDoorEntryFor(ctx.section);
              if (legacy) dm = this.doorMatFor(legacy);
            }
            if (dm && dm.code) {
              material = dm.material;
              finishCode = finishCode || dm.code;
              if (!note) note = dm.note;
            }
          } else if (resolved) {
            // 몸통·상판·손잡이·마감재·걸레받이: 디테일 모델이 정한 때만 코드. 자재·비고는 그대로.
            finishCode = resolved.code;
          } else if (BOM_TRIM_FOLLOWS_DOOR[part]) {
            // 몰딩 · 걸레받이 · 목찬넬 — 제 색이 없으면 그 자리 도어 색 (BOM_TRIM_FOLLOWS_DOOR). 자재 · 비고 · 밴드 색은 그대로.
            const door = this.resolveFinish('door', ctx.moduleId, ctx.section, 'door');
            if (door) finishCode = door.code;
          } else if (slot === 'top') {
            // P1-3: 상판은 디테일 모델이 없으면 품목 사양 topColor 의 카탈로그 코드(TOP-*)로 떨어진다.
            finishCode = bomTopCodeOf(ctx.specs.topColor);
          }
          const W = Math.round(w);
          const H = Math.round(h);
          const edges = bomEdgeSidesOf(edge, W, H);
          arr.push({
            module,
            part,
            material,
            thickness,
            w: W,
            h: H,
            qty,
            edge,
            note,
            // W7-3: 도어 자재 코드 (예: 'PET-OAK-M'). 비 도어 또는 finish/color 없으면 빈 문자열.
            finishCode,
            // B1: 부재 식별자 + 슬롯 (bom-protocol.md §7-1)
            partId,
            slot,
            // B1: 엣지밴딩 — 변·길이(장당 mm)·두께·밴드 마감 (bom-protocol.md §7-2). 문자열 edge 는 그대로.
            edges,
            edgeLen: bomEdgeLenOf(edges, W, H),
            edgeT: bomEdgeThicknessOf(slot),
            edgeCode: (BOM_EDGE_CODE_SLOTS.indexOf(slot) >= 0 && finishCode) ? finishCode : null,
            // 상 · 하 묶음 (2026-12-02 사장님 「휠라, EP, 쫄 등도 상부, 하부로 구분해야 함」) — 그 행이 선 자리의 도어 색 묶음
            //   (planner-finish 규칙 — bomFinishSectionGroup: 상부장 · 후드 = 'upper', 나머지(하부 · 키큰 · 냉장고장 · 붙박이장) = 'lower',
            //   품목 단위 행은 그 줄 — 도면 마감재는 area). 문맥에 자리가 없으면 null. 색 코드는 아니다 — 플래너가 상부장 · 하부장 도어 색을 고를 때 쓴다.
            zone: ctx.section ? bomFinishSectionGroup(ctx.section) : null,
            // B4 (2026-10-13): 모듈 키 = partId 의 `${itemIdx}-${moduleId}` 부분. partId 는 쪼개 읽지 않으므로 따로 싣는다 —
            //   철물 행(경첩·레일)의 moduleKey 와 같으면 같은 모듈이다 (작업지시서 키팅·도어재 발주서의 경첩 컵 위치).
            moduleKey: `${ctx.itemIdx}-${ctx.moduleId}`,
          });
        }

        // ========================================
        // W12-61: 멍장 정면 부재 (멍가림판 · 경첩목대 · 멍판 마감재)
        //
        // 멍 폭(blindZoneW)은 corner.md §3.3 대로 세 조각을 품는다:
        //
        //     멍 W = 인접 상판 D − 물끊기 10 + 마감재 자리 60 + 목대 15
        //     ├─ 멍가림판 3T MDF ───────────────┤├목대┤
        //     ├── 보이는 MDF ──┤├─ 마감재 150 ─┤
        //
        // 두 가지를 헷갈리기 쉬워 여기 적어 둔다.
        //   · **목대 15 는 뺀다.** 멍판은 목대 앞에서 끝난다 — 목대는 도어 경첩이
        //     물리는 구조재이고 이미 아래에서 따로 발주된다. 안 빼면 15 과다 재단.
        //   · **마감재 60 은 안 뺀다.** 마감재는 멍판을 대체하지 않고 그 **위에**
        //     붙는다. 그래서 마감재 재단이 자리(60)보다 넓은 150 이다 —
        //     접착면 90 을 멍판 위로 문다 (W12-72: 100 → 150). 빼면 마감재가 뜬다.
        //
        // 마감재 종류는 멍장이 속한 라인 마감을 따라온다 (mod.blindFinishType).
        // ========================================
        /** 2026-09-13: 멍장 선반이 목대(ㄱ자, 앞선에서 75) 뒤에서 끝나도록 줄일 깊이. 멍장이 아니면 0. */
        /**
         * 2026-09-15: 서랍장 전면 목록 → 레이아웃.
         *   서랍 단수  mod.drawerCount (1~4, 넘치면 규칙이 자른다)
         *   도어       mod.doorCount>0 이면 맨 위에 도어 한 칸 (mod.drawerLayout='all' 이면 서랍만)
         *   전면 높이  mod.drawerFronts[i] > (도어형이면) mod.drawerHeight > 규칙 기본 200 > 균등
         *   레일       mod.drawerRail 'under'(기본) | 'ball'
         */
        /**
         * 2026-09-15: 서랍 규칙 블록 — 플래너 구조의 `drawer` {rail, sakuri, boxT} 가 브리지를 타고 mod.drawer 로 온다.
         *   옛 평면 필드(drawerRail·drawerSakuri·drawerBoxT)도 읽는다. boxT 0 이면 몸통 두께.
         */
        drawerRulesOf(mod, T) {
          const d = (mod && mod.drawer) || {};
          // 2026-11-21: 플래너 서랍장에서 고른 카탈로그 레일(railItem {brand, name, type}) — 종류는 그 레일 종류
          const railRaw = (d.railItem && d.railItem.type) || d.rail || mod.drawerRail;
          const sakuri = d.sakuri != null ? !!d.sakuri : !!mod.drawerSakuri;
          const boxT = Number(d.boxT) || Number(mod.drawerBoxT) || T;
          // 2026-09-16: 전면 등급 — 서랍마다 소·중·대. 도어 등급은 따로 (기본 대).
          const grades = Array.isArray(d.grades) ? d.grades : null;
          const out = {
            rail: DrawerRules ? DrawerRules.railKeyOf(railRaw) : 'under', sakuri, boxT,
            grades, doorGrade: d.doorGrade || null,
          };
          // 2026-10-26 사장님 (가스대): 칸마다 레일 · 박스 크기 · 맨 위 속서랍 (bom-drawer-rules frontSpecs) — 있을 때만
          if (Array.isArray(d.fronts) && d.fronts.length) out.fronts = d.fronts;
          return out;
        }

        /**
         * 서랍 레이아웃 — drop > 0 이면 맨 아래 전면을 그만큼 몸통 밑으로 내린다 (띄움 서랍, bomFloatDrawerDropOf).
         *   박스 · 레일 · 목찬넬 자리는 몸통 그대로 — 전면 재단 높이와 자리(y1)만 늘어난다.
         */
        drawerLayoutOf(mod, H, T, drop, specs) {
          // 2026-12-09: specs 가 C찬넬이면 서랍 박스 칸이 C찬넬 따내기(65) 밑부터 (bomChannelNotchOf). 없으면 예전 그대로 (목찬넬 70)
          const L = this.drawerLayoutBaseOf(mod, H, T, specs);
          const d = Number(drop) || 0;
          if (!L || !(d > 0) || !Array.isArray(L.fronts) || !L.fronts.length) return L;
          const fronts = L.fronts.slice();
          const i = fronts.length - 1;
          fronts[i] = Object.assign({}, fronts[i], { h: fronts[i].h + d, y1: fronts[i].y1 + d, floatDrop: d });
          return Object.assign({}, L, { fronts });
        }

        /** 띄움 서랍 맨 아래 전면 내림 (mm) — bomFloatDrawerDropOf (bom-assembly 도 같은 값을 쓴다) */
        floatDrawerDropOf(mod, specs) {
          return bomFloatDrawerDropOf(mod, specs);
        }

        drawerLayoutBaseOf(mod, H, T, specs) {
          if (!DrawerRules) throw new Error('bom-drawer-rules.js 가 실리지 않았다 — extractors.js 앞에 넣는다');
          const R = DrawerRules.DRAWER_RULES;
          const n = Math.max(1, parseInt(mod.drawerCount, 10) || 1);
          const doorCount = mod.doorCount || 0;
          const layoutKind = mod.drawerLayout === 'all' ? 'all' : (mod.drawerLayout === 'doorTop' || doorCount > 0 ? 'doorTop' : 'all');
          const explicit = Array.isArray(mod.drawerFronts) ? mod.drawerFronts.map(Number) : null;
          const fronts = [];
          if (layoutKind === 'doorTop') fronts.push({ kind: 'door' });
          for (let i = 0; i < n; i++) {
            let h = null;
            if (explicit && explicit[i] > 0) h = explicit[i];
            else if (layoutKind === 'doorTop') h = Number(mod.drawerHeight) > 0 ? Number(mod.drawerHeight) : R.FRONT_DEFAULT_H;
            fronts.push({ kind: 'drawer', h });
          }
          const rules = this.drawerRulesOf(mod, T);
          const channelNotch = bomChannelNotchOf(specs) || undefined;
          // 2026-09-16: 전면 배분식 — 배치(영역) 높이를 알면 그것으로 전면을 나눈다 (사장님 확정식).
          //   (배치 H − 상판) − 받침보정 − 30 × 목찬넬 개수 를 버줌(소1 중2 대2)으로 나눈다.
          //   `areaH` 는 브리지가 넘긴다. 없으면 모듈 전체 높이(totalH) 로 떨어지고, 그것도 없으면
          //   옛 경로(전면별 고정 높이)를 그대로 쓴다 — 골든 픽스처가 그 경우다.
          // 2026-10-24 사장님 (키큰장 조합) "싱크 서랍장 규칙 그대로": 키큰장 단의 서랍은 **단 몸통**을 하부장 몸통으로 본다 —
          //   전면 영역 = 몸통 H − 30 × 목찬넬 (좌대는 덮지 않는다 — 단 도어 H − 30 과 같다). 배치 높이는 스택 전체라 단에 쓰면 전면이 단을 넘는다.
          //   중간 · 상부 단의 서랍은 규칙이 없다 — 레이아웃이 없다 (null: 자재 · 조립 명세 · 레일이 같이 서랍을 내지 않는다).
          const tallTier = bomTallTierOf(mod);
          if (tallTier && !bomTallDrawerTier(mod)) return null;
          const areaH = tallTier ? H : (Number(mod.areaH) > 0 ? Number(mod.areaH) : (Number(mod.totalH) || 0));
          // 2026-11-05 사장님: 위 서랍 + 아래 도어 (한 몸통 · 서랍 전면 기본 180 — bom-drawer-rules layoutDrawerTop). 하부 라인만 (키큰장 단은 아니다)
          if (bomDrawerTopOf(mod) && !tallTier) {
            const hp = (mod.heightParts && typeof mod.heightParts === 'object') ? mod.heightParts : {};
            if (areaH > 0) {
              return DrawerRules.layoutDrawerTop({
                areaH, topT: hp.topT, legH: hp.legH, pedestalH: hp.pedestalH, T, rail: rules.rail, frontSpecs: rules.fronts, drawerH: mod.drawerHeight, channelNotch,
              });
            }
            const top = Object.assign(DrawerRules.layoutDrawerModule({ H, T, rail: rules.rail, frontSpecs: rules.fronts, channelNotch,
              fronts: [{ kind: 'drawer', h: Number(mod.drawerHeight) > 0 ? Number(mod.drawerHeight) : R.TOP_DRAWER_FRONT_H }, { kind: 'door' }] }), { drawerTop: true });
            return top;
          }
          if (areaH > 0) {
            const hp = (!tallTier && mod.heightParts && typeof mod.heightParts === 'object') ? mod.heightParts : {};
            const graded = fronts.map((fr, i) => ({
              kind: fr.kind,
              grade: fr.kind === 'door'
                ? (rules.doorGrade || undefined)
                : ((rules.grades && rules.grades[layoutKind === 'doorTop' ? i - 1 : i]) || undefined),
            }));
            return DrawerRules.layoutByGrades({
              areaH, topT: hp.topT, legH: hp.legH, pedestalH: hp.pedestalH,
              T, fronts: graded, rail: rules.rail, frontSpecs: rules.fronts, channelNotch,
            });
          }
          return DrawerRules.layoutDrawerModule({ H, T, fronts, rail: rules.rail, frontSpecs: rules.fronts, channelNotch });
        }

        /**
         * 2026-09-15: 서랍장 부재 — 전면(도어·서랍도어), 박스(크기별 묶음), 우라, 하단보강, 중간 목찬넬.
         *   박스 치수는 레일 종류가 정한다 (DrawerRules.drawerBoxDims): 앞뒷판 가로 = W − 2몸통T − (볼레일 14×2 | 언더 12) − 2서랍T,
         *   측판 길이 = 레일 규격(≤ D − 50 최대) (언더는 −10), 사쿠리면 앞뒷판 높이 −18, 우라 = 외경 −1 (사쿠리면 앞뒷판 + 20).
         *   mod.drawerBoxT 서랍 자재 두께(기본 몸통 T) · mod.drawerSakuri 측판 사쿠리 여부.
         */
        /**
         * 선반 행 — 세로칸막이가 있으면 나뉜 칸마다 (폭 = 그 칸 폭, 장수 = 그 칸 선반 — 2026-10-30 사장님 「나뉜 칸마다 따로」, 같은 폭끼리 한 행),
         *   없으면 예전처럼 한 행 (W − 2T × qty). 깊이는 부르는 쪽 품목 규칙 그대로.
         */
        addShelfRows(materials, modLabel, mod, W, H, T, modD, shelfD, qty, note) {
          const DL = bomDividerLayoutOf(mod, W, H, modD, T);
          if (!DL) {
            if (qty > 0) this.add(materials, modLabel, '선반', 'PB', T, W - T * 2, shelfD, qty, '1면(전)', note || '');
            return;
          }
          const byW = new Map();
          DL.cols.forEach((c) => { if (c.shelves > 0) byW.set(c.w, (byW.get(c.w) || 0) + c.shelves); });
          byW.forEach((n, w) => this.add(materials, modLabel, '선반', 'PB', T, w, shelfD, n, '1면(전)', '세로칸막이로 나뉜 칸'));
        }

        /**
         * 2026-10-29 사장님 (간편 플래너 세로칸막이 · 속서랍 — bom-interior-rules.js · interior-parts.md): 모듈 속 부재 행.
         *   세로칸막이 (2026-10-30 「중간판을 세로칸막이로」) 몸통 PB T · 천지판 깊이 × 처짐방지목과 같은 높이 (지판 · 속서랍 상판 윗면 ~ 천판 · 밴드 아랫면,
         *            목찬넬이면 앞 밴드 아랫면 — topCut) · 장수 = 표시 칸막이 수
         *   속서랍 붙박이장 속서랍 규칙 그대로 — 모듈(`-내부서랍모듈`: 측판 · 지판 · 밴드 · 뒷판 · 상판 · 박스) + 전면 · 좌우몰딩 (그 모듈 이름)
         * 표시가 없는 모듈은 아무것도 내지 않는다. 선반은 addShelfRows.
         * @param {number} panelD 천지판 깊이 (사쿠리 몸통 D − 18 · 하부장 짜임 지판 D)
         * @param {number} [topCut] 목찬넬 상단 따내기 높이 — 칸막이 윗단이 앞 밴드 밑 (처짐방지목 bandH 와 같다)
         */
        addInteriorRows(materials, modLabel, mod, W, H, T, modD, panelD, topCut) {
          const it = bomInteriorOf(mod);
          if (!it) return;
          const DL = bomDividerLayoutOf(mod, W, H, modD, T, topCut);
          if (DL) {
            this.add(materials, modLabel, '세로칸막이', 'PB', T, panelD, DL.divH, it.mids, '1면(전)',
                     `세로칸막이 — ${DL.custom ? '칸 폭 정함' : '좌우 칸 균등'}${DL.braceOff ? ' · 처짐방지목 대신' : ''} (interior-parts.md)`);
          }
          const L = bomInnerZoneOf(mod, W, modD, T);
          if (!L || !WardrobeRules) return;
          if (L.errors.length) dlog(`[Interior] ${modLabel}: ${L.errors.join(' / ')}`);
          WardrobeRules.innerDrawerModulePartsOf(L).forEach((row) => {
            this.add(materials, `${modLabel}-내부서랍모듈`, row.part, row.material, row.t, row.w, row.h, row.qty, row.edge, row.note || '');
          });
          WardrobeRules.innerDrawerPartsOf(L).forEach((row) => {
            this.add(materials, modLabel, row.part, row.material, row.t, row.w, row.h, row.qty, row.edge, row.note || '');
          });
        }

        /**
         * 하부장 · 키큰장 단 몸통 (측판 · 지판 · 밴드 2 · 뒷판 · 처짐방지목) — 사쿠리 없음.
         *   보통은 몸통 하나. 2026-10-25 사장님: 위 도어 + 아래 서랍(L.split)은 **도어 모듈 · 서랍 모듈 두 몸통**으로 나누어 만든다 —
         *   몸통마다 같은 짜임, 서랍 모듈 행은 `-서랍모듈`. 처짐방지목은 도어 모듈에만 (서랍 모듈은 전부 서랍이라 없다, D2 (b)).
         * @param {boolean|object} channel  찬넬 따내기 — bomChannelNotchOf 값 (true = 목찬넬, 예전 부름). 측판 따내기 비고 · 처짐방지목 − 따내기 높이
         *   (목찬넬 −70 · C찬넬 −65, 2026-12-09 대표님)
         * @param {string} [extraNote]  측판 비고 뒤에 붙일 말 (키큰장 서랍 단 규칙 없음)
         * @param {boolean} [blind]  멍장 — 가운데 처짐방지목을 내지 않는다. ㄱ자 기둥 앞판이 처짐방지 밴드다 (addBlindFrontParts, 2026-10-26 사장님)
         * @param {boolean} [standBack]  개수대 · 가스대 — 앞 밴드 50 눕힘 · 뒤 밴드 70 세움 (bom-fixture-cabinet-rules BAND, 2026-10-26 사장님)
         */
        addLowerCarcassRows(materials, modLabel, W, H, T, modD, L, channel, extraNote, blind, standBack, braceCut, topPanel, braceOff) {
          channel = bomNotchArg(channel);
          const notchH = channel ? channel.topH : 0;
          const carcass = (label, h, note, brace, cut) => {
            this.add(materials, label, '측판', 'PB', T, modD, h, 2, '1면(세로)', note);
            this.add(materials, label, '지판', 'PB', T, W - T * 2, modD, 1, '1면(전)');
            if (topPanel) {
              // 2026-10-30 사장님 「지금 짜임에서 밴드만 천판으로」: 상판 밑이 아닌 몸통(키큰장 가운데 · 위 단)은 밴드 2 대신 천판 — 지판과 같은 판
              //   2026-11-03 사장님: 위에 수납장이 올라간 하부장도 같다 (bomCabinetOnTop — 「몸통 위에 바로」)
              this.add(materials, label, '천판', 'PB', T, W - T * 2, modD, 1, '1면(전)');
            } else if (standBack && FixtureRules) {
              // 앞 · 뒤 한 장씩 — 앞은 보통 앞 밴드 자리에 눕고(폭 50), 뒤는 뒤끝에 선다 (폭 70 이 높이 방향)
              this.add(materials, label, '밴드', 'PB', T, FixtureRules.FIXTURE_CABINET_RULES.BAND.FRONT_W, W - T * 2, 1, '2면(장)', '앞 · 눕힘');
              this.add(materials, label, '밴드', 'PB', T, ASM.BAND_W, W - T * 2, 1, '2면(장)', '뒤 · 세움');
            } else {
              this.add(materials, label, '밴드', 'PB', T, ASM.BAND_W, W - T * 2, 2, '2면(장)');
            }
            this.addBackPanel(materials, label, W, h, false);
            // 밴드(처짐방지목) — 목찬넬이면 −70. W ≥ 800 이면 1장, 모듈 중앙 (bomBraceQtyOf)
            //   2026-10-29 사장님: 속서랍이 있으면 그 상판 위부터 (braceCut = 속서랍 구역 — 서랍이 앞 가운데 목대에 걸리지 않는다)
            const bandH = (channel ? h - T * 2 - notchH : h - T * 2) - (cut != null ? cut : (Number(braceCut) > 0 ? Number(braceCut) : 0));
            const braceQty = brace ? bomBraceQtyOf(W, 'lower') : 0;
            if (braceQty > 0) this.add(materials, label, '밴드(처짐방지)', 'PB', T, ASM.BRACE_W, bandH, braceQty, '2면(장)');
          };
          const sp = L && L.split;
          if (!sp) {
            const notes = [];
            if (channel && DrawerRules) notes.push(DrawerRules.notchNote(L, channel));
            if (extraNote) notes.push(extraNote);
            // 전부 서랍이면 처짐방지목 없음 (D2) · 멍장은 ㄱ자 기둥이 대신 · 가운데 세로칸막이가 대신 (2026-10-30 사장님 「가운데 칸막이가 있으면 처짐방지목 빼기」)
            //   위 서랍 + 아래 도어 (2026-11-05 사장님 「아래 도어 칸에만」): 지판 위 ~ 서랍 밑 (목찬넬이면 중간 따내기 아랫선, 아니면 서랍 존 밑) — 위 서랍 박스를 막지 않는다
            if (L && L.drawerTop) {
              carcass(modLabel, H, notes.join(' · '), !blind && !braceOff, bomDrawerTopBraceCutOf(L, H, T, channel));
              return;
            }
            carcass(modLabel, H, notes.join(' · '), !bomAllDrawers(L) && !blind && !braceOff);
            return;
          }
          const nn = channel ? DrawerRules.splitNotchNotes(L, channel) : null;
          carcass(modLabel, sp.doorH, nn ? nn.door : '', true);
          carcass(bomDrawerModLabel(modLabel, L), sp.drawerH, nn ? nn.drawer : '', false);
        }

        addDrawerModuleParts(materials, modLabel, mod, W, T, doorCount, L, modD, woodChannel) {
          const R = DrawerRules.DRAWER_RULES;
          const doorLabel = modLabel;
          // 2026-10-25: 위 도어 + 아래 서랍은 두 몸통 — 서랍 전면 · 박스 · 중간 목찬넬은 서랍 모듈 행
          modLabel = bomDrawerModLabel(modLabel, L);
          // 전면 — 위에서 아래로. 도어는 doorCount 장이 가로로 나뉜다. 같은 높이의 서랍도어는 한 행(수량)으로 묶는다.
          const drawerFrontRows = [];
          L.fronts.forEach((f) => {
            // 2026-09-15: 최소 전면 높이 미만은 부재로 내지 않는다 (옛 규칙 `hingeDoorH > 50`)
            if (f.h < R.MIN_FRONT_H) return;
            if (f.kind === 'door') {
              const dc = Math.max(1, doorCount || 1);
              this.add(materials, doorLabel, '도어', 'MDF', 18, Math.floor(W / dc) - 4, f.h, dc, '4면', '', mod);
            } else {
              const row = drawerFrontRows.find((r) => r.h === f.h);
              if (row) row.qty += 1; else drawerFrontRows.push({ h: f.h, qty: 1 });
            }
          });
          drawerFrontRows.forEach((r) => {
            this.add(materials, modLabel, '서랍도어', 'MDF', 18, W - 4, r.h, r.qty, '4면', '', mod);
          });
          // 박스 — 같은 박스끼리 묶는다 (앞뒷판·측판은 서랍당 2장). 치수는 레일 종류·깊이·자재 두께로.
          //   2026-10-26 사장님 (가스대): 칸마다 레일 · 속서랍(사쿠리 없음)이 다를 수 있다 — 크기 · 레일 · 사쿠리가 같은 것끼리 묶고,
          //   밑판 · 하단보강은 치수가 같은 것끼리. 박스가 모두 모듈 레일 · 사쿠리면 예전과 같은 행이다 (bom-drawer-rules boxGroupsOf — 조립 명세도 같은 묶음으로 행을 박스에 잇는다).
          const rules = this.drawerRulesOf(mod, T);
          const drawerT = rules.boxT;
          const G = DrawerRules.boxGroupsOf(L, { boxT: drawerT, sakuri: rules.sakuri }, { W, D: modD, T });
          G.groups.forEach((g) => {
            const d = g.dims;
            if (d.warnings.length) dlog(`[Drawer] ${modLabel}: ${d.warnings.join(' / ')}`);
            const note = `${R.BOX_LABEL[g.size]} 박스${g.size === 'inner' ? ` ${g.h}` : ''}${g.fits ? '' : ' (레일 여유 부족)'}`;
            this.add(materials, modLabel, '서랍전후판', 'PB', drawerT, d.fbW, d.fbH, g.count * 2, '1면(장)',
              `${note}${g.sakuri ? ' · 사쿠리 −' + R.BOX_SAKURI_FB_MINUS : ''}`);
            this.add(materials, modLabel, '서랍측판', 'PB', drawerT, d.sideL, d.sideH, g.count * 2, '1면(장)',
              `${note} · ${R.RAIL_CLEARANCE[g.rail].name} ${d.railLength}${g.sakuri ? ' · 사쿠리' : ''}`);
          });
          G.bottoms.forEach((bt) => {
            this.add(materials, modLabel, '서랍밑판', 'MDF', BOM_DRAWER_BOTTOM_T, bt.w, bt.d, bt.n, '-', bt.sakuri ? '우라 · 사쿠리 홈' : '우라');
            if (bt.brace) {
              this.add(materials, modLabel, '서랍 하단보강', 'PB', drawerT, bt.sideL, R.BOX_BRACE_H, bt.n, '2면(장)');
            }
          });
          // 중간 목찬넬 — 따내기 90×40 자리를 채우는 ㄴ자 두 장, 모듈 폭.
          // 2026-10-22 사장님 "도어는 재단 규칙이 같음. 그러나 따내기, ㄴ자 목찬넬은 없음": 찬넬(알루미늄) 손잡이면
          //   전면 치수는 그대로 두고 측판 따내기(호출자 sideNote)와 ㄴ자 목찬넬 행은 내지 않는다.
          if (L.midCount > 0 && woodChannel !== false) {
            this.add(materials, modLabel, '목찬넬(중간 전면)', 'MDF', R.CHANNEL_T, R.CHANNEL_MID_FACE_H, W, L.midCount, '2면(장)',
              `중간 따내기 ${R.CHANNEL_MID_NOTCH_H}×${R.CHANNEL_BASE_W}`);
            this.add(materials, modLabel, '목찬넬(중간 지면)', 'MDF', R.CHANNEL_T, R.CHANNEL_BASE_W, W, L.midCount, '2면(장)');
          }
        }

        blindShelfCut(mod, pos) {
          if (!isBlindModule(mod, pos)) return 0;
          return typeof CORNER_HINGE_BATTEN_DEPTH !== 'undefined' ? CORNER_HINGE_BATTEN_DEPTH : 75;
        }

        /**
         * 멍장 도어 재단 폭 — corner.md §3.5.1 · 2026-09-15 결정 "멍장 도어는 목대를 덮는다".
         *
         *   도어 자리 = doorW + 목대 15   (정면 셀 `[멍 = 멍W−15][도어 = 도어W+15]`)
         *   도어 재단 = 도어 자리 − 갭 4 = **doorW + 11**
         *
         * 경첩목대는 모듈 안쪽의 구조재라 정면에 드러나지 않는다 — 마감재 다음은 바로 도어다.
         * 예전(P2 #652 까지)엔 도어가 목대 **옆**에 앉는다고 보고 doorW − 4 로 냈다 (411 → 407).
         * 이제 411 → 422. corner-engine.js `blindDoorPartW` 와 같은 식이다 (브라우저 전역이 없을 때를
         * 위해 여기서도 계산한다). doorW 가 없는 옛 저장 설계는 카카스 W − 4 그대로다 — 목대를 더하면
         * 카카스보다 넓은 도어가 나간다.
         */
        blindDoorPartW(mod, W) {
          const battenT = typeof CORNER_HINGE_BATTEN_T !== 'undefined' ? CORNER_HINGE_BATTEN_T : 15;
          const doorW = parseFloat(mod.doorW);
          if (!Number.isFinite(doorW) || doorW <= 0) return W - 4;
          return doorW + battenT - 4;
        }

        /**
         * 멍장 정면 부재 — 멍가림판 · ㄱ자 기둥(처짐방지 밴드 + 경첩목대) · 멍판 마감재.
         * @param {number} [fillerH] 휠라(멍판) 높이 — 옆 멍장 도어와 같다 (2026-10-27 사장님 "휠라는 옆 도어와 같은 높이로",
         *   W12-42 휠라 = 인접 도어). 하부 멍장 = 도어 H − 30 (목찬넬 틈), 상부 멍장 = 도어 H + 내림 15. 비우면 H. 몰딩(멍판)은 늘 H (상판 아래까지).
         * @param {number} [coverH] 멍가림판 높이 — 목찬넬 하부 멍장은 측판 따내기(70) 아래까지 (2026-10-27 사장님 "멍가림판을 따내기 아래까지만"
         *   — 목찬넬이 멍 구간을 지나 코너까지 이어져 보인다). 비우면 H.
         */
        addBlindFrontParts(materials, modLabel, mod, H, battenH, fillerH, coverH, channelLabel) {
          const coverT = typeof CORNER_BLIND_COVER_T !== 'undefined' ? CORNER_BLIND_COVER_T : 3;
          const battenT = typeof CORNER_HINGE_BATTEN_T !== 'undefined' ? CORNER_HINGE_BATTEN_T : 15;
          const battenLeg = typeof CORNER_HINGE_BATTEN_LEG !== 'undefined' ? CORNER_HINGE_BATTEN_LEG : 60;
          // W12-72: 정본 data-constants.js CORNER_FINISH_PART_W = 150. 폴백이 100 에 남아 있어
          //   브라우저(150)와 Node 시험·옛 저장 설계(100)가 갈렸다 — 같은 값으로 맞춘다 (계획 B0).
          const finPartW = typeof CORNER_FINISH_PART_W !== 'undefined' ? CORNER_FINISH_PART_W : 150;
          const finSeatW = 60; // 마감재 자리 — 멍 공식의 60 (corner.md §3.3). 재단 폭에서 이걸 뺀 만큼이 멍판 위 겹침이다.

          const zoneW = parseFloat(mod.blindZoneW) || 0;
          const coverW = Math.max(0, zoneW - battenT);
          // W12-65: 키큰장 멍장 — 멍 구간이 바닥부터 천장까지 통으로 드러나는 큰 면이라
          //   3T 가림판 대신 **멍판 EP 18T** 로 덮는다. 폭은 가림판과 같은 규칙
          //   (멍 − 목대 15: 경첩이 목대에 물려야 한다), 높이는 장 전체(좌대 포함),
          //   단이 셋이라도 가리는 면은 하나라 **한 번만** 낸다. EP 는 이미 마감된 판이라
          //   멍판 마감재 150 도 없다. 경첩목대는 단마다 나온다 (아래 공통).
          const isTall = mod.blindKind === 'tall';
          if (isTall) {
            if (mod.blindEpOnce) {
              const epW = parseFloat(mod.blindEpW) || coverW;
              const epH = parseFloat(mod.blindEpH) || H;
              this.add(materials, modLabel, '멍판 EP', 'MDF', 18, epW, epH, 1, '4면',
                       '키큰장 멍 구간 EP — 멍 폭 − 목대 15 · 장 높이 전체 (corner.md §3.9)');
            }
          } else {
            const cH = Number.isFinite(coverH) && coverH > 0 ? coverH : H;
            this.add(materials, modLabel, '멍가림판', 'MDF', coverT, coverW, cH, 1, '-',
                     `멍 가림 MDF — 멍 폭 − 목대 (corner.md §3.5)${cH !== H ? ` · ${channelLabel || '목찬넬'} 따내기 아래까지 (${channelLabel || '목찬넬'}이 멍 구간을 지난다)` : ''}`);
          }
          // W12-54: 경첩 목대 — 멍 폭에 15T 가 들어가 있으므로 자재표에도 나온다.
          // 2026-09-13: **ㄱ자** — 앞판 60(정면과 나란히, 멍판 뒤) + 옆판 60(도어 쪽 끝,
          //   깊이 방향) 모두 15T. 앞선에서 15 + 60 = 75 만 들어간다 (corner.md §3.5).
          //   멍장 하나에 한 벌 — 하부·상부·키큰장 단 모두 같다.
          // 2026-10-26 사장님: 앞판이 **처짐방지 밴드**(60)이고 그 뒷면에 경첩목대가 ㄱ자로 붙어 한 기둥으로 선다.
          //   그래서 멍장 몸통에는 가운데 처짐방지목(70)을 따로 내지 않는다 (addLowerCarcassRows · 상부 braceQty).
          // 2026-10-22 사장님: 목대는 **천판과 지판 사이**에 들어간다 (높이 H − 2T). 목찬넬 몸통은 따내기 70 아래에
          //   밴드가 들어가므로 그 밴드 밑까지 — H − 2T − 70 (15T 기준 H−30 / 목찬넬 H−100). 호출자가 밴드 높이와
          //   같은 battenH 를 넘긴다 (corner.md §3.5.0).
          const battenQty = 1;
          const legH = Number.isFinite(battenH) ? battenH : H;
          this.add(materials, modLabel, '밴드(처짐방지·멍장)', 'PB', battenT, battenLeg, legH, battenQty, '-',
                   'ㄱ자 기둥 앞판 = 처짐방지 밴드 60×15T — 멍판 바로 뒤, 지판·천판(밴드) 사이 (corner.md §3.5.0)');
          this.add(materials, modLabel, '경첩목대', 'PB', battenT, battenLeg, legH, battenQty, '-',
                   'ㄱ자 기둥 뒤판 = 경첩목대 60×15T — 처짐방지 밴드 뒷면, 도어 쪽 끝, 앞선에서 75 (corner.md §3.5.0)');
          // W12-61: 멍판 마감재 — 멍장 도어 바로 옆, 멍가림판 위에 붙는다.
          //   'None' 을 명시한 경우에만 뺀다. 미지정이면 휠라로 떨어진다(§3.3) —
          //   자리 60 은 이미 멍 폭에 있어서, 안 내면 그 자리가 MDF 로 발주된다.
          const finType = isTall ? 'None' : (mod.blindFinishType || 'Filler');
          if (finType !== 'None' && coverW > 0) {
            const finW = parseFloat(mod.blindFinishW) || finPartW;
            const finName = finType === 'Molding' ? '몰딩(멍판)' : '휠라(멍판)';
            // 2026-10-27 사장님: 휠라는 옆 도어와 같은 높이 (하부 멍장 H − 30, 밑단 = 몸통 바닥) — 몰딩은 몸통 전체 (상판 아래까지)
            const finH = finType !== 'Molding' && Number.isFinite(fillerH) && fillerH > 0 ? fillerH : H;
            this.add(materials, modLabel, finName, 'MDF', 18, finW, finH, 1, '4면',
                     `멍판 마감재 — 자리 ${finSeatW} + 멍판 위 겹침 ${finW - finSeatW} (corner.md §3.3)${finH !== H ? ' · 높이 = 옆 멍장 도어' : ''}`);
          }
        }

        // ========================================
        // W7-3: 도어 모듈 → 자재 정보 매핑
        // bom-finish-color.js 가 로드되면 finish/color → 자재 코드, 아니면 default MDF
        // ========================================
        doorMatFor(mod) {
          if (typeof window === 'undefined' || !window.DadamBomFinishColor) {
            return { material: 'MDF', code: '', label: '', note: '' };
          }
          const r = window.DadamBomFinishColor.resolveDoorMaterial(mod || {});
          return {
            material: r.material,
            code: r.code === 'MDF-DEFAULT' ? '' : r.code,
            label: r.label,
            note: r.label && r.code !== 'MDF-DEFAULT' ? r.label : '',
          };
        }

        // ========================================
        // P1-1: 키큰장 단 부재표 (sink.md §5) — 싱크대 하부 라인의 `type:'tall'` 모듈.
        //
        // 하부장 루프가 단을 하부장으로 재단하던 결함: 중간장·상부장 도어가 H−30(목찬넬 틈)으로 나가고, 선반 0 인
        // 단에 선반 1 이 강제되고, 걸레받이·목찬넬 폭에 세 단의 폭이 다 더해졌다(600×3 → 라인보다 1200 김).
        // 단별 규칙은 3D(mockup-structure.html defaultHandleType · stackForArea)와 같다:
        //   몸통     하부장과 같다 — 측판 3면 D×H · 지판 (W−2T)×D · 밴드 70×(W−2T) 2 · 뒷판 2.7T (W−2T)×(H−T) · 처짐방지 70
        //   선반     shelfCount 그대로 (0 이면 없음). 단 정보가 없는 통짜 키큰장은 1 [확인 필요]
        //   도어     하부단·통짜 + 목찬넬 손잡이 → H−30 (목찬넬 틈, 하부장과 같다) / 그 밖(푸쉬) → H−4 (도어 간격 4)
        //   목찬넬   하부단·통짜 + 목찬넬 손잡이 → 전면 52×W · 지면 40×W 를 그 단에 (라인 걸레받이·목찬넬 폭에서는 뺀다)
        //   좌대     하부단·통짜 — wardrobe.md 좌대 상자(전후 2 · 측 2 · W≥700 중간보강 1) + 좌대 걸레받이 MDF 18T
        //            [확인 필요] sink.md §5 는 높이 60 만 정한다. 상자 구성은 붙박이장 규칙을 빌렸다
        //   상몰딩   상부단·통짜 — MDF 18T · moldingH × W 를 그 단에 (상부 라인 상몰딩과 별개 — 높이가 다르다).
        //            2026-10-26 사장님 확정 "깊이가 다르면 따로 함." — 상부장 사이에 서서 깊이가 같으면 상부 라인 상몰딩이 이어 한 장이라 내지 않는다 (addTallMoldingPart).
        //            줄 끝에 붙어 깊이가 같아도 같다 (2026-10-26 사장님 확정 "잇는다.")
        // 걸레받이는 없다 — 다리발이 아니라 좌대가 받친다.
        // ========================================
        /** 키큰장 단 「합친 도어」 판정 — 조립 명세(bom-assembly.js)가 같은 답을 쓴다 (bomTallDoorMergeOf) */
        tallDoorMergeOf(mod, specs) {
          return bomTallDoorMergeOf(mod, specs || {});
        }

        /**
         * 「합친 도어」 판정 + 알림 (2026-12-07 대표님) — 합치지 않았으면 까닭, 합쳤으면 합친 도어를 낸 단에서 「단 이음 자리 경첩 확인」.
         *   같은 품목의 같은 글은 한 번만 (구간의 단마다 같은 까닭이 나온다).
         */
        tallDoorMergeNoticeOf(mod, specs, modLabel, stackLabel) {
          const merge = bomTallDoorMergeOf(mod, specs);
          if (!merge || !this._notices) return merge;
          const itemIdx = (this._ctx && this._ctx.itemIdx) | 0;
          const say = (code, message) => {
            if (!this._notices.some((n) => n.itemIdx === itemIdx && n.code === code && n.message === message)) this._notices.push({ itemIdx, code, message });
          };
          if (!merge.merged) say('door-merge-off', `${stackLabel || modLabel}: 도어를 합치지 않았습니다 — ${merge.reason}`);
          else if (merge.role === 'door') {
            // 2026-12-08 대표님: 경첩 자리를 알린다 (위 · 아래에서 같은 치수, 단 이음 · 선반을 피한다). 못 피했을 때만 「단 이음 자리 경첩 확인」 + 겹침
            const hp = bomMergedHingeOf(mod, specs, merge);
            const hit = hp.hits.length ? ` — ${BOM_DOOR_MERGE_CHECK}: 겹침 ${bomHingeHitText(hp.hits)}` : '';
            say('door-merge-hinge', `${modLabel}: 합친 도어 — 경첩 ${hp.count} (${bomHingeSpotText(hp.boring, hp.H)})${hit} (도어 H ${merge.doorH} · ${merge.tiers}단)`);
          }
          return merge;
        }

        addTallTierParts(materials, prefix, mod, tier, specs, opts) {
          const floated = !!(opts && opts.floated);   // 띄움 시공 — 좌대 대신 띄움 (좌대를 내지 않는다)
          const T = this.thicknessFor(specs);
          const W = parseFloat(mod.w) || 600;
          // 몸통 높이 — 브리지가 좌대·상몰딩을 이미 뺀 값 (ui-step1.js _carcassHeight), 상세설계 화면도 같다 (addTallModule)
          const H = parseFloat(mod.h) || 0;
          const modD = parseFloat(mod.d) || 550;
          const tierLabel = BOM_TALL_TIER_LABEL[tier] || '';
          const modLabel = `${prefix}${mod.name || '키큰장'}${tierLabel ? `(${tierLabel})` : ''}`;
          const grounded = tier === 'bottom' || tier === 'single';   // 바닥에 닿는 단 — 좌대·목찬넬
          const crowned = tier === 'top' || tier === 'single';       // 천장에 닿는 단 — 상몰딩
          // 2026-12-07 대표님 「도어 합치기」 (bomTallDoorMergeOf): 합친 도어를 내는 단(구간 맨 아래)은 푸쉬 — 목찬넬 단이어도 목찬넬 부재 · 측판 따내기를 뺀다.
          //   합쳐진 위 단은 도어를 내지 않는다. 몸통 W · H · 자리는 그대로. 값이 없으면 예전과 같다
          const merge = this.tallDoorMergeNoticeOf(mod, specs, modLabel, `${prefix}${mod.name || '키큰장'}`);
          const mergedDoor = !!(merge && merge.merged && merge.role === 'door');
          const mergedInto = !!(merge && merge.merged && merge.role === 'none');
          const channelHere = bomTallTierHasChannel(tier, specs) && !(mergedDoor && merge.dropChannel);
          // 2026-10-24 사장님 (키큰장 조합) "싱크 서랍장 규칙 그대로": 맨 아래 단 서랍 — 전면 · 박스 · 중간 목찬넬을
          //   싱크 하부장 서랍장과 같은 함수(drawerLayoutOf · addDrawerModuleParts)로, 단 몸통을 전면 영역으로 (bomTallDrawerTier).
          const drawerLayout = (bomTallDrawerTier(mod) && DrawerRules) ? this.drawerLayoutOf(mod, H, T, floated ? bomFloatDrawerDropOf(mod, specs) : 0, specs) : null;
          // 2026-12-09 대표님: 측판 따내기는 찬넬을 짊어지는 단 (바닥 단, 합친 도어 단은 뺀다) — 목찬넬 70 × 40 · C찬넬 65 × 28.
          //   목찬넬 단이면 channelHere 와 같은 자리다. MDF 목찬넬 부재는 channelHere (목찬넬만) 그대로, 도어 높이는 bomTallTierDoorH (C찬넬 바닥 단도 H − 30, 2026-12-09)
          const tierNotch = bomTallTierGrounded(tier) && !mergedDoor ? bomChannelNotchOf(specs) : null;
          if (drawerLayout && drawerLayout.warnings.length) dlog(`[Drawer] ${modLabel}: ${drawerLayout.warnings.join(' / ')}`);

          // 몸통 — 하부장과 같다 (사쿠리 없음). 목찬넬 단은 하부장처럼 측판 앞 위를 70×40 따낸다 (sink.md §5.1, 비고는 하부장과 같은 글).
          //   서랍 단이면 중간 따내기도 (하부장 서랍장과 같은 notchNote). 서랍을 고른 중간 · 상부 단은 규칙이 없다고 남긴다.
          //   키큰장 단은 하부장 문턱(800) · 전부 서랍이면 처짐방지목 없음 · 위 도어 + 아래 서랍은 두 몸통 (addLowerCarcassRows)
          //   2026-10-30 사장님: 맨 아래 단(좌대 단 · 통짜)만 밴드, 가운데 · 위 단은 밴드 2 대신 천판 (「지금 짜임에서 밴드만 천판으로」 ·
          //   "맨 아래 단만 하부장 처럼 밴드 구성 그대로둬")
          this.addLowerCarcassRows(materials, modLabel, W, H, T, modD, drawerLayout, tierNotch,
            mod.isDrawer && !drawerLayout ? BOM_TALL_DRAWER_TIER_NOTE : '', isBlindModule(mod, 'lower'), false, bomBraceCutOf(mod, W, modD, T), !grounded, bomBraceOffOf(mod, W, T));
          const bandH = tierNotch ? H - T * 2 - tierNotch.topH : H - T * 2;
          // 선반 — 단이 가진 만큼 (하부장 규칙 "서랍·EL·오픈 아니면 1" 을 타지 않는다). 서랍 단에는 없다 (하부장 서랍장과 같다)
          const rawShelf = Number(mod.shelfCount);
          const shelfQty = drawerLayout ? 0 : (Number.isFinite(rawShelf) ? Math.max(0, Math.round(rawShelf)) : 1);
          if (!drawerLayout) this.addShelfRows(materials, modLabel, mod, W, H, T, modD, modD - T - this.blindShelfCut(mod, 'lower'), shelfQty);
          // 2026-10-29 세로칸막이 · 속서랍 (서랍 단에는 없다) — 칸막이 깊이 = 지판 깊이 D
          if (!drawerLayout) this.addInteriorRows(materials, modLabel, mod, W, H, T, modD, modD, H - T * 2 - bandH);
          // 도어 — 찬넬 바닥 단(목찬넬 · C찬넬, 2026-12-09)만 H−30, 나머지는 푸쉬 H−4 (bomTallTierDoorH — 경첩 수도 같은 높이를 본다)
          const doorH = mergedDoor ? merge.doorH : bomTallTierDoorH(mod, tier, specs);
          if (isBlindModule(mod, 'lower')) {
            const blindDoorW = this.blindDoorPartW(mod, W); // doorW + 11 — 도어가 목대를 덮는다 (corner.md §3.5.1)
            this.add(materials, modLabel, '도어', 'MDF', 18, blindDoorW, doorH, mod.doorCount || 1, '4면', '멍장 도어(도어폭 기준) — 목대를 덮는다: doorW + 15 − 4 (corner.md §3.5.1)', mod);
            this.addBlindFrontParts(materials, modLabel, mod, H, bandH);
          } else if (drawerLayout) {
            // 서랍 단 — 전면(위 칸도 서랍이면 도어 없음) · 박스 · 중간 목찬넬, 싱크 하부장 서랍장과 같다
            this.addDrawerModuleParts(materials, modLabel, mod, W, T, mod.doorCount || 0, drawerLayout, modD, channelHere);
          } else {
            const doorCount = mergedInto ? 0 : (mod.doorCount || 0);
            if (doorCount > 0) {
              const doorW = Math.floor(W / doorCount) - 4;
              this.add(materials, modLabel, '도어', 'MDF', 18, doorW, doorH, doorCount, '4면', '', mod);
              // 합친 도어 — 색 비고(카탈로그 라벨) 뒤에 덧붙인다
              if (mergedDoor) {
                const row = materials[materials.length - 1];
                row.note = [row.note, `합친 도어 (${merge.tiers}단) · 푸쉬`].filter(Boolean).join(' · ');
              }
            }
          }
          // 목찬넬 — 하부단 폭으로 그 단에 (3D 도 모듈마다 모듈 폭으로 그린다)
          if (channelHere) {
            this.add(materials, modLabel, '목찬넬(전면)', 'MDF', 18, 52, W, 1, '2면(장)');
            this.add(materials, modLabel, '목찬넬(지면)', 'MDF', 18, 40, W, 1, '2면(장)');
          }
          // 좌대 — 스택에 한 벌, 바닥 단에 / 상몰딩 — 스택 맨 위 단에 한 장
          if (grounded && !floated) this.addTallPedestalParts(materials, modLabel, mod, W, modD, T, specs);
          if (crowned) this.addTallMoldingPart(materials, modLabel, mod, W, specs);
        }

        /**
         * 키큰장 좌대 — 스택에 한 벌, 바닥 단에 (sink.md §5 좌대 60 · 상자 구성은 wardrobe.md).
         * 2026-10-13 사장님: 좌대 앞뒤판 W = 모듈 W, 측판 = 모듈 D − 80, 중간보강도 측판과 같다 (BOM_PEDESTAL_*).
         *   (2026-10-12 의 "앞뒤 W − 2T · 측 D − 5 · 보강 D − 2T − 35" 를 바꾼다)
         */
        addTallPedestalParts(materials, modLabel, mod, W, modD, T, specs) {
          const hp = (mod.heightParts && typeof mod.heightParts === 'object') ? mod.heightParts : {};
          const n = (v, d) => { const x = parseFloat(v); return Number.isFinite(x) && x >= 0 ? x : d; };
          const pedestalH = n(hp.pedestalH, n(specs.wardrobePedestal, 60));
          if (!(pedestalH > 0)) return;
          const pedNote = '키큰장 좌대 — 앞뒤 W · 측·보강 D−80 (2026-10-13 사장님 확정, 붙박이장과 같다)';
          const pedLabel = `${modLabel}-좌대`;
          this.add(materials, pedLabel, '좌대 전후', 'PB', T, W, pedestalH, 2, '1면(전)', pedNote);
          this.add(materials, pedLabel, '좌대 측', 'PB', T, modD - BOM_PEDESTAL_D_SETBACK, pedestalH, 2, '1면(전)', pedNote);
          if (W >= BOM_PEDESTAL_BRACE_W_MIN) {
            this.add(materials, pedLabel, '좌대 중간보강', 'PB', T, modD - BOM_PEDESTAL_D_SETBACK, pedestalH, 1, '1면(전)', pedNote);
          }
          this.add(materials, pedLabel, '좌대 걸레받이', 'MDF', 18, pedestalH, W, 1, '2면(장)', pedNote);
        }

        /**
         * 싱크 상몰딩 계획 (bomSinkMoldingPlanOf) — 싱크대 규칙으로 상몰딩을 내는 품목(BOM_SINK_MOLDING_CATEGORIES)만, 아니면 null.
         *   상부 라인 모듈(후드 자리 포함)과 키큰장 단(쿡탑장 제외 하부 줄, 상자 모듈 단 포함)으로 세운다.
         *   BOM(extract → extractSink · addTallMoldingPart)과 조립 명세(bom-assembly.js runsOf 'molding' — linePlanOf 를 거쳐) · 플래너
         *   (planner-export.js moldingJoined)가 이 한 답을 쓴다.
         * @returns {{places:Array, lens:number[], joinedTalls:string[]}|null}
         */
        sinkMoldingPlanOf(item) {
          const cat = item && (item.categoryId || item.category);
          if (BOM_SINK_MOLDING_CATEGORIES.indexOf(cat) < 0) return null;
          const mods = (item && item.modules) || [];
          return bomSinkMoldingPlanOf(
            bomMoldingUppersOf(mods),
            mods.filter((m) => m && m.pos === 'lower' && m.type !== 'cook' && bomTallTierOf(m)),
            (item && item.specs) || {});
        }

        /**
         * 상몰딩 · 걸레받이 · 목찬넬 EP 조각 계획 — 2026-10-26 사장님 확정 (bomLinePlacesOf 머리 주석). 자리마다 조각(linePiecesOf)까지.
         *   싱크대 규칙 품목(BOM_SINK_MOLDING_CATEGORIES → extractSink)과 단순 상자 품목(BOM_SIMPLE_CATEGORY_RULES → extractSimpleBox)만, 아니면 null
         *   (붙박이장은 제 규칙 — 2440 재단 장수, bom-wardrobe-rules moldingPartFor).
         *   molding  싱크: bomSinkMoldingPlanOf (빈 자리 · 후드 · 깊이가 같은 키큰장을 건너 잇는다, 깊이가 다른 키큰장 양옆은 따로).
         *            단순 상자: 상부 모듈(상자 모듈 제외)을 하부 라인처럼 벽마다 붙은 것끼리 (예전 폭 합 한 장 — 잇는 규칙은 싱크만이다).
         *   lower    걸레받이 · 목찬넬 — 하부 라인 모듈(키큰장 단 · 상자 모듈, 싱크는 쿡탑장도 뺀다 — 예전 라인 폭과 같다)을 벽마다 붙은 것끼리.
         *            2026-10-26 사장님 (하부 밥솥장): 서랍 위에 쌓인 밥솥장(stacked)은 줄에 서지 않는다 — 밑 서랍 모듈(stackTop)이 그 자리를 센다.
         *   channel  목찬넬 — lower 와 같은 자리를, 싱크에서는 밥솥장이 쌓인 서랍 모듈(stackTop) 칸에서 더 나눈다 (2026-10-26 사장님
         *            "상판 아래 목찬넬은 그 칸에서 끊긴다", sink.md 하부 밥솥장). 쌓인 칸이 없으면 lower 와 같다.
         *            그 칸에 닿은 자리는 800 보다 짧아도 붙는 길이 그대로 (2026-10-26 사장님 "600 그대로" — stackBound).
         *   extract() 가 상자 모듈을 걷어내기 **전** 품목으로 한 번 세우고(_ctx.linePlan), 조립 명세(bom-assembly.js runsOf)가 같은 품목으로
         *   다시 묻는다 — 둘이 같은 조각을 쓴다. 모듈 id 로 단위를 가리키므로 3D 는 같은 모듈 경계에 이음매를 놓는다.
         * @param {object} item
         * @param {'sink'|'simple'} [kind]  카테고리 대신 정한 규칙 (extractSink · extractSimpleBox 를 문맥 없이 부를 때)
         * @returns {{ molding: {places:Array, joinedTalls:string[]}, lower: {places:Array}, channel: {places:Array} } | null}
         */
        linePlanOf(item, kind) {
          const cat = item && (item.categoryId || item.category);
          const k = kind || (BOM_SINK_MOLDING_CATEGORIES.indexOf(cat) >= 0 ? 'sink' : (BOM_SIMPLE_CATEGORY_RULES[cat] ? 'simple' : null));
          if (!k) return null;
          const mods = ((item && item.modules) || []).filter(Boolean);
          const sink = k === 'sink';
          const lowerCounts = (m) => m.pos === 'lower' && !(sink && m.type === 'cook') && !bomTallTierOf(m) && !bomIsBoxModule(m) && !bomIsBenchModule(m);
          const lowerMods = mods.filter((m) => m.pos === 'lower' && !m.stacked);
          const lower = bomPlanPlaces(bomLinePlacesOf(lowerMods, lowerCounts));
          if (sink) {
            const p = this.sinkMoldingPlanOf(Object.assign({}, item, { categoryId: 'sink' }));
            // 목찬넬은 stackTop 칸을 세지 않는다 — 그 칸에서 자리가 나뉜다. 그 칸에 닿은 자리는 짧아도 붙는 길이 그대로
            //   (2026-10-26 사장님 "600 그대로" — 쌓기 칸에서 끊긴 짧은 목찬넬, stackBound → keepShort)
            const channel = lowerMods.some((m) => m.stackTop)
              ? bomPlanPlaces(bomLinePlacesOf(lowerMods, (m) => lowerCounts(m) && !m.stackTop, (m) => lowerCounts(m) && !!m.stackTop)) : lower;
            return { molding: { places: bomPlanPlaces(p.places), joinedTalls: p.joinedTalls }, lower: { places: lower }, channel: { places: channel } };
          }
          const uppers = bomPlanPlaces(bomLinePlacesOf(bomMoldingUppersOf(mods), (m) => !bomIsBoxModule(m)));
          // 띄움 시공 — 바닥 줄 전체(키큰장 포함)가 떠 있다: 가림판 · 좌우 가림판 자리 (AsmRules.floatHOf).
          //   벤치는 빠진다 — 앉는 판 아래가 비어 있어(신발 놓는 자리) 가림판이 없고, 벤치 옆 키큰장 옆면이 줄 끝이 된다 (좌우 가림판)
          const float = AsmRules.floatHOf(item && item.specs) > 0
            ? { places: bomPlanPlaces(bomLinePlacesOf(lowerMods, (m) => m.pos === 'lower' && !bomIsBenchModule(m))) } : null;
          return { molding: { places: uppers, joinedTalls: [] }, lower: { places: lower }, channel: { places: lower }, float };
        }

        /**
         * 계획 자리들 → BOM 행 (bomLinePieceRowsOf) — 조립 명세 runsOf 가 BOM 과 같은 행 · 같은 조각 순서를 얻는다.
         *   행 순서는 addMoldingRows · addKickBoards · addChannelRows 가 내는 순서와 같다.
         */
        linePieceRowsOf(places) {
          return bomLinePieceRowsOf(places);
        }

        /**
         * 키큰장 상몰딩 — 스택 맨 위 단에 한 장 (sink.md §5 상몰딩 60, MDF 18T · moldingH × W).
         *   2026-10-26 사장님 확정 "깊이가 다르면 따로 함." — 상부장 사이에 선 키큰장의 깊이가 상부장과 같아 상부 라인 상몰딩이
         *   그 위까지 이어 한 장이면(bomSinkMoldingPlanOf joinedTalls) 이 단은 상몰딩을 따로 내지 않는다 — 그 길이는 EP 상몰딩에 들어 있다.
         *   줄 끝(가장 바깥 상부장 시작 · 끝)에 붙은 키큰장도 같다 — 2026-10-26 사장님 확정 "잇는다."
         */
        addTallMoldingPart(materials, modLabel, mod, W, specs) {
          const plan = this._ctx && this._ctx.sinkMolding;
          if (plan && plan.joinedTalls.indexOf(String(mod.id)) >= 0) return;
          const moldingH = bomTallMoldingHOf(mod, specs);
          if (moldingH >= 20) {
            this.add(materials, modLabel, '상몰딩', 'MDF', 18, moldingH, W, 1, W > 2000 ? '2면(장)' : '4면');
          }
        }

        /**
         * 2026-10-24 (키큰장 조합): 키큰장 단을 상자 타입(오픈장 · 밥솥장 · 홈카페장 · EL장)으로 바꾼 모듈 — 몸통은 상자 규칙 파일이 내고,
         *   그 단이 짊어진 **좌대(바닥 단) · 상몰딩(맨 위 단)**은 단 규칙 그대로 낸다 (sink.md §5.1 — 좌대는 스택에 한 벌, 상몰딩은 맨 위 단).
         *   브리지가 키큰장 섹션의 상자 모듈을 `type:'tall'` + heightParts 로 보낸다. 키큰장 단이 아니면 아무것도 하지 않는다.
         */
        addTallStackParts(materials, modLabel, mod, specs) {
          const tier = bomTallTierOf(mod);
          if (!tier) return;
          this.tallDoorMergeNoticeOf(mod, specs, modLabel, modLabel);   // 2026-12-07 합친 도어 — 상자 단은 합치지 않는다 (까닭만 알린다)
          const W = parseFloat(mod.w) || 0;
          const modD = parseFloat(mod.d) || 0;
          if (!(W > 0) || !(modD > 0)) return;
          if (tier === 'bottom' || tier === 'single') this.addTallPedestalParts(materials, modLabel, mod, W, modD, this.thicknessFor(specs), specs);
          if (tier === 'top' || tier === 'single') this.addTallMoldingPart(materials, modLabel, mod, W, specs);
        }

        // ========================================
        // 오픈장 자재 추출 (2026-09-19)
        //
        // 모듈 타입이다 — 카테고리를 가리지 않는다. 규칙은 js/detaildesign/bom-open-cabinet-rules.js
        // 한 파일뿐이고 플래너(mockup-structure)도 같은 파일로 그린다.
        //   측판 D×H 2 · 천지판 (W−36)×(D−20) 2 · 뒷판 (W−36)×H 1, 전부 18T MDF.
        //
        // 오픈장 모듈을 뺀 item 을 돌려준다 — 부르는 쪽이 그걸 카테고리 추출기에 넘겨
        // 같은 상자가 두 벌 나가지 않게 한다. 오픈장이 없으면 받은 item 을 그대로 돌려준다.
        // ========================================
        extractOpenCabinets(item, materials, prefix = '') {
          const R = (typeof DadamOpenCabinetRules !== 'undefined' && DadamOpenCabinetRules)
            || (typeof window !== 'undefined' && window.DadamOpenCabinetRules)
            || null;
          const mods = (item && item.modules) || [];
          if (!R || !mods.length) return item;
          const open = mods.filter((m) => R.isOpenCabinet(m));
          if (!open.length) return item;

          open.forEach((mod, i) => {
            // 2026-10-20: 행 식별자(partId·moduleKey)가 이 모듈을 가리키게 — 문맥이 없으면 '0-none' 으로 떨어져 조립 명세가 모듈을 못 찾는다.
            this.beginModule(mod, i, mod.pos);
            // 2026-10-30 사장님: 빌트인 오븐장(mod.builtinOven)은 같은 상자를 PB 15T 로 · 뒷판 높이 절반 — 규칙 파일이 낸다
            const builtin = !!(R.isBuiltinOven && R.isBuiltinOven(mod));
            const dims = { W: Number(mod.w) || 0, H: Number(mod.h) || 0, D: Number(mod.d) || 0 };
            if (builtin) dims.builtinOven = true;
            // 2026-11-21 사장님 「오븐 칸만 뒤로」 — 고른 오븐의 니치 깊이 (상자 깊이 = max(몸통 + 20, 니치), 천지판 = 상자 깊이 · 우라 덧댐)
            if (builtin && Number(mod.nicheD) > 0) dims.nicheD = Number(mod.nicheD);
            // 같은 품목에 오픈장이 여럿이면 자재표에서 구분되어야 한다 (#1·#2 는 품목 접두사라 여기선 못 쓴다).
            const name = `${prefix}${builtin ? R.RULES.BUILTIN_OVEN.LABEL : R.RULES.LABEL}${open.length > 1 ? ` ${i + 1}` : ''}`;
            const parts = R.partsOf(dims);
            if (!parts.length) {
              dlog(`[BOM] 오픈장 ${mod.id || name} 치수가 규칙을 못 채운다:`, dims, R.warningsOf(dims));
              return;
            }
            parts.forEach((p) => {
              this.add(materials, name, p.part, p.material, p.t, p.w, p.h, p.qty, p.edge, p.note || '', mod);
            });
            this.addTallStackParts(materials, name, mod, (item && item.specs) || {});
          });

          // 원본은 건드리지 않는다 — 호출자(extract)가 같은 item 을 다른 곳에서도 읽는다.
          return Object.assign({}, item, { modules: mods.filter((m) => !R.isOpenCabinet(m)) });
        }

        // ========================================
        // 2026-10-20: 밥솥장 (bom-rice-cabinet-rules.js — 사장님 확정: 오픈장 + 슬라이딩 선반, 도어 여닫이·포켓·리프트)
        //   몸통 (2026-10-25 사장님) — 오픈이면 오픈장 부재 그대로 (18T MDF 측판 2 · 천지판 2 · 뒷판 1),
        //     도어가 달리면 일반 장 몸통 (addRiceCarcassParts — 측판 · 지판 · 밴드 2 · 3T 뒷판, PB 품목 몸통 두께 15 · 18).
        //   슬라이딩 선반 = 규칙 파일 shelfPartsOf (선반 · 보강목 2 · 마이다 · 여닫이면 추가 목대), 레일 길이는 서랍 규칙 (railLengthFor).
        //   도어 = 규칙 파일 doorOf (W − 4) × (H − 4), 도어 종류를 비고에 적는다. 철물은 HardwareExtractor 가 doorType 으로 낸다.
        //   밥솥장 모듈을 뺀 item 을 돌려준다 (extractOpenCabinets 와 같은 이유).
        // ========================================
        extractRiceCabinets(item, materials, prefix = '') {
          const R = RiceRules;
          const mods = (item && item.modules) || [];
          if (!R || !mods.length) return item;
          const rice = mods.filter((m) => R.isRiceCabinet(m));
          if (!rice.length) return item;

          rice.forEach((mod, i) => {
            // 2026-10-20: 행 식별자(partId·moduleKey)가 이 모듈을 가리키게 — 문맥이 없으면 '0-none' 으로 떨어져 조립 명세가 모듈을 못 찾는다.
            this.beginModule(mod, i, mod.pos);
            const dims = { W: Number(mod.w) || 0, H: Number(mod.h) || 0, D: Number(mod.d) || 0 };
            const name = `${prefix}${R.RULES.LABEL}${rice.length > 1 ? ` ${i + 1}` : ''}`;
            const specs = (item && item.specs) || {};
            const bodyT = this.thicknessFor(specs);
            const doorType = mod.doorType || 'none';
            if (R.hasDoorBody(doorType)) {
              if (!dims.W || !dims.H || !dims.D) return;
              this.addRiceCarcassParts(materials, name, dims, bodyT);
            } else {
              const parts = R.partsOf(dims);
              if (!parts.length) {
                dlog(`[BOM] 밥솥장 ${mod.id || name} 치수가 규칙을 못 채운다:`, dims, R.warningsOf(dims));
                return;
              }
              parts.forEach((p) => {
                this.add(materials, name, p.part, p.material, p.t, p.w, p.h, p.qty, p.edge, p.note || '', mod);
              });
            }
            R.shelfPartsOf(dims, doorType, bodyT, bomRiceRailLengthOf(mod)).forEach((p) => {
              this.add(materials, name, p.part, p.material, p.t, p.w, p.h, p.qty, p.edge, p.note || '', mod);
            });
            const door = R.doorOf(dims, doorType);
            if (door) {
              const note = `밥솥장 ${door.name} 도어` + (door.note ? ` — ${door.note}` : '');
              this.add(materials, name, '도어', 'MDF', 18, door.w, door.h, door.qty, '4면', note, mod);
            }
            // 2026-10-26 사장님: 하부 줄 서랍 위에 쌓인 밥솥장 — 위에 목대 30 × W × 18T 2장 (도어 색, 브리지 riceTopBatten)
            if (mod.riceTopBatten && typeof R.topBattenPartsOf === 'function') {
              R.topBattenPartsOf(dims.W).forEach((p) => this.add(materials, name, p.part, p.material, p.t, p.w, p.h, p.qty, p.edge, p.note || '', mod));
            }
            this.addTallStackParts(materials, name, mod, specs);
          });

          return Object.assign({}, item, { modules: mods.filter((m) => !R.isRiceCabinet(m)) });
        }

        /**
         * 2026-10-25 사장님: 도어가 달린 밥솥장 몸통 = **일반 장 몸통** — 하부장 · 키큰장 단과 같은 짜임 (사쿠리 없음, 목찬넬 따내기 없음):
         *   측판 3면 D×H 2 · 지판 (W−2T)×D · 천판 (W−2T)×D · 뒷판 3T 측판 뒤 덮음 · 처짐방지 (W ≥ 800). PB, 품목 몸통 두께 (기본 15 · 18 옵션).
         *   2026-10-30 사장님: 밴드 2 대신 천판 — 키큰장 가운데 단 밥솥장 · 하부 밥솥장 모두 (「하부 밥솥장만 천판」 — 일반 하부장은 밴드 그대로)
         */
        addRiceCarcassParts(materials, name, dims, T) {
          const { W, H, D } = dims;
          this.add(materials, name, '측판', 'PB', T, D, H, 2, '1면(세로)');
          this.add(materials, name, '지판', 'PB', T, W - T * 2, D, 1, '1면(전)');
          this.add(materials, name, '천판', 'PB', T, W - T * 2, D, 1, '1면(전)');
          this.addBackPanel(materials, name, W, H, false);
          const braceQty = bomBraceQtyOf(W, 'lower');
          if (braceQty > 0) this.add(materials, name, '밴드(처짐방지)', 'PB', T, ASM.BRACE_W, H - T * 2, braceQty, '2면(장)');
        }

        /** EL장 몸통 — PB 측판(사쿠리)·천판·지판 + 뒷판, 도어 없음 (extractFridge 'el' 가지 그대로). sideNote 는 측판 비고에 덧붙인다. */
        addElParts(materials, name, dims, T, sideNote) {
          const { W, H, D } = dims;
          this.add(materials, name, '측판', 'PB', T, D, H, 2, '1면(세로)', 'sakuri(15→3mm)' + (sideNote ? ` · ${sideNote}` : ''));
          this.add(materials, name, '천판', 'PB', T, W - T * 2, D - ASM.SAKURI_PANEL_D_MINUS, 1, '1면(전)');
          this.add(materials, name, '지판', 'PB', T, W - T * 2, D - ASM.SAKURI_PANEL_D_MINUS, 1, '1면(전)');
          this.addBackPanel(materials, name, W, H, true);
        }

        // ========================================
        // 2026-10-20: EL장 모듈 타입 (플래너 — moduleKind 'el', 사장님 카드 "모듈 타입으로")
        //   몸통은 예전 extractFridge 'el' 과 같다. 도어 치수 규칙이 없어 도어 행은 내지 않고,
        //   측판 비고에 도어 종류와 [확인 필요] 를 적는다. EL장 모듈을 뺀 item 을 돌려준다.
        // ========================================
        extractEls(item, materials, prefix = '') {
          const R = ElRules;
          const mods = (item && item.modules) || [];
          if (!R || !mods.length) return item;
          const els = mods.filter((m) => R.isEl(m));
          if (!els.length) return item;
          const T = this.thicknessFor((item && item.specs) || {});
          els.forEach((mod, i) => {
            const dims = { W: Number(mod.w) || 0, H: Number(mod.h) || 0, D: Number(mod.d) || 0 };
            if (!dims.W || !dims.H || !dims.D) return;
            this.beginModule(mod, i, mod.pos || null);
            const door = R.doorTypeName(mod.doorType);
            const note = (door ? `도어 ${door} · ` : '도어 종류 미선택 · ') + R.RULES.NOTE;
            const name = `${prefix}${R.RULES.LABEL}${els.length > 1 ? ` ${i + 1}` : ''}`;
            this.addElParts(materials, name, dims, T, note);
            this.addTallStackParts(materials, name, mod, (item && item.specs) || {});
          });
          return Object.assign({}, item, { modules: mods.filter((m) => !R.isEl(m)) });
        }

        /** 홈카페장 한 칸 — 몸통 + 도어 (bom-homecafe-rules.js). 예전 화면(extractFridge)과 플래너 모듈 타입이 같이 쓴다. */
        addHomecafeParts(materials, name, mod, dims) {
          const R = HomecafeRules;
          if (!R) return;
          // 2026-12-04: 도어 없는 홈카페장은 측판 + 23 (앞선 맞춤 — bom-homecafe-rules sideDOf)
          R.partsOf(dims, { open: !!mod.homecafeOpen }).forEach((p) => {
            this.add(materials, name, p.part, p.material, p.t, p.w, p.h, p.qty, p.edge, p.note || '');
          });
          // 2026-10-29: 도어 없는 홈카페장 (mod.homecafeOpen — bom-homecafe-rules.js) 은 도어 행이 없다
          // 2026-12-02 대표님 「상판 위에 맞게」: 하부장 위(상판 위)에 선 홈카페장(mod.stackBox)은 도어 = 몸통 높이
          const door = R.doorOf(dims, mod.doorCount, { open: !!mod.homecafeOpen, onTop: bomStackBoxOf(mod) });
          if (door) this.add(materials, name, '도어', 'MDF', 18, door.w, door.h, door.qty, '4면', '', mod);
        }

        // ========================================
        // 2026-10-20: 홈카페장 모듈 타입 (플래너 — moduleKind 'homecafe', 결정 카드 추천안)
        //   부재는 fridge.md §11 홈카페장 그대로. 홈카페장 모듈을 뺀 item 을 돌려준다 (extractOpenCabinets 와 같은 이유).
        //   예전 냉장고장 화면의 type 'homecafe' 모듈은 여기서 걷지 않는다 — extractFridge 가 낸다.
        // ========================================
        extractHomecafes(item, materials, prefix = '') {
          const R = HomecafeRules;
          const mods = (item && item.modules) || [];
          if (!R || !mods.length) return item;
          const isPlannerHc = (m) => !!m && String(m.moduleKind || '') === R.RULES.KIND;
          const hc = mods.filter(isPlannerHc);
          if (!hc.length) return item;
          hc.forEach((mod, i) => {
            const dims = { W: Number(mod.w) || 0, H: Number(mod.h) || 0, D: Number(mod.d) || 0 };
            this.beginModule(mod, i, mod.pos || null);
            const name = `${prefix}${R.RULES.LABEL}${hc.length > 1 ? ` ${i + 1}` : ''}`;
            this.addHomecafeParts(materials, name, mod, dims);
            this.addTallStackParts(materials, name, mod, (item && item.specs) || {});
          });
          return Object.assign({}, item, { modules: mods.filter((m) => !isPlannerHc(m)) });
        }

        // ========================================
        // 싱크대 자재 추출
        // ========================================
        /**
         * 라인 EP 조각 행 — 상몰딩 · 걸레받이 · 목찬넬(전면 52 · 지면 40). 자리(bomPlanPlaces)의 조각을 길이별로 묶어 낸다 (bomLinePieceRowsOf).
         *   2026-10-26 사장님 확정 — "자르는 건 모듈길이별로 잘라야해" · 최대 2400 · 최소 800 (assembly-rules.js linePiecesOf).
         *   자재 · 두께 · 높이 · 엣지는 예전 행 그대로다 — 길이와 수량 · 비고만 조각을 따른다.
         */
        addKickBoards(materials, label, places, kickH) {
          bomLinePieceRowsOf(places).forEach((r) => this.add(materials, label, '걸레받이', 'MDF', 18, r.len, kickH, r.qty, '2면(장)', r.note));
        }

        /** 띄움 가림판 — 걸레받이와 같은 조각 · 높이 (띄움 − KICK_H_MINUS), 몸통 뒤 맞춤 (2026-10-28 사장님). 키큰장도 떠 있어 같은 줄이다 */
        addFloatCovers(materials, label, places, coverH) {
          bomLinePieceRowsOf(places).forEach((r) => this.add(materials, label, '가림판', 'MDF', ASM.FLOAT_PANEL_T, r.len, coverH, r.qty, '2면(장)',
            `띄움 가림판 — 걸레받이 크기 · 몸통 뒤 맞춤${r.note ? ` · ${r.note}` : ''}`));
        }

        /**
         * 띄움 줄 좌우 가림판 — 붙어 선 바닥 줄마다 양 끝, 몸통 바깥쪽에 붙는다 (2026-10-28 사장님 "정확히는 몸통 바깥쪽에서 결합되어 들어감").
         *   18T MDF 도어 재질 · 높이 띄움 + 20 · 깊이는 그 끝 도면 마감재에 따라 (floatSideRowsOf).
         */
        addFloatSideFinishes(materials, label, places, item, rules, floatH) {
          this.floatSideRowsOf(item, places, rules).forEach((s) => this.add(materials, label, '가림판(좌우)', 'MDF', ASM.FLOAT_PANEL_T,
            floatH + ASM.FLOAT_SIDE_H_PLUS, s.d, s.qty, '4면', `띄움 좌우 가림판 — 몸통 바깥 · 높이 띄움 + ${ASM.FLOAT_SIDE_H_PLUS} · ${BOM_FLOAT_SIDE_NOTE[s.kind]} · 도어 재질`));
        }

        /**
         * 띄움 좌우 가림판 행 계획 — BOM(addFloatSideFinishes)과 조립 명세(bom-assembly.js runsOf float:side)가 같은 행 · 같은 순서 · 같은 끝을 쓴다.
         *   깊이는 그 끝 도면 마감재에 따라 (bomFloatSideDepthOf — 쫄 몸통 − 40 · 몰딩 몸통 − 5 · EP 없음 · 마감재 없음 = 배치 공간 깊이).
         *   같은 크기 · 같은 끝 마감재는 한 행에 수량으로, 깊이 큰 행부터. 가림판 자리는 깊이가 다른 이웃에서도 나뉘므로(조각 규칙) 맞붙은 자리는
         *   한 줄로 합친다 — 자리 없는 옛 설계('-')는 차례대로 붙어 있고, 자리가 있으면 끝과 끝이 1mm 안이면 붙었다.
         * @param {object} item
         * @param {Array} places  linePlanOf(item).float.places
         * @param {object} [rules] 품목 규칙 (없으면 카테고리 BOM_SIMPLE_CATEGORY_RULES)
         * @returns {Array<{d:number, kind:string, qty:number, ends:Array<{mod:object, side:'left'|'right'}>}>}
         */
        floatSideRowsOf(item, places, rules) {
          const R = rules || BOM_SIMPLE_CATEGORY_RULES[item && (item.categoryId || item.category)] || {};
          // 줄 계획은 상자 모듈(오픈장 · 홈카페)을 걷어내기 전 품목으로 세웠다 (_ctx.item) — 끝 모듈은 그 목록에서 찾는다
          const all = ((this._ctx && this._ctx.item && this._ctx.item.modules) || []).concat(item.modules || []);
          const byId = new Map(all.map((m) => [String(m.id), m]));
          // 자리 없는 옛 설계('-')는 바닥 줄 모듈 차례로 붙음을 본다 — 사이에 벤치(가림판 자리 밖)가 있으면 떨어져 있다
          const order = (((this._ctx && this._ctx.item && this._ctx.item.modules) || item.modules || []))
            .filter((m) => m && m.pos === 'lower' && !m.stacked).map((m) => String(m.id));
          const next = (a, b) => !!a && !!b && order.indexOf(String(a.id)) >= 0 && order.indexOf(String(b.id)) === order.indexOf(String(a.id)) + 1;
          const runs = [];
          (places || []).forEach((pl) => {
            const units = pl.units || [];
            if (!units.length) return;
            const first = byId.get(String(units[0].ids[0]));
            const lastU = units[units.length - 1];
            const last = byId.get(String(lastU.ids[lastU.ids.length - 1]));
            const prev = runs[runs.length - 1];
            const touching = !!prev && prev.wall === pl.wall
              && (pl.wall === '-' ? next(prev.last, first) : (!!prev.last && !!first && !!prev.last._place && !!first._place && Math.abs(bomRunSegOf(prev.last).b - bomRunSegOf(first).a) <= 1));
            if (touching) prev.last = last;
            else runs.push({ wall: pl.wall, first, last });
          });
          const fins = Array.isArray(item && item.specs && item.specs.drawnFinishes) ? item.specs.drawnFinishes : [];
          const sizes = new Map();
          runs.forEach((r) => [[r.first, 'left'], [r.last, 'right']].forEach(([m, side]) => {
            if (!m) return;
            const f = bomFloatEndFinishOf(m, side, fins);
            const kind = f && BOM_FLOAT_SIDE_NOTE[f.section] ? f.section : f && f.section === 'ep' ? 'ep' : 'none';
            const d = bomFloatSideDepthOf(kind, bomSimpleDepthOf(m, 'lower', item, R));
            if (!(d > 0)) return;   // EP — 가림판 없음
            const key = `${d}|${kind}`;
            const s = sizes.get(key) || { d, kind, qty: 0, ends: [] };
            s.qty += 1;
            s.ends.push({ mod: m, side });
            sizes.set(key, s);
          }));
          return [...sizes.values()].sort((a, b) => b.d - a.d);
        }

        /**
         * 키큰장 도어 전신거울 (2026-10-29 사장님 — 신발장): 거울 5T, 크기 = 도어 − 사방 여백 50 (BOM_MIRROR), 도어 앞면 가운데.
         *   mod.mirror 'single' = 외짝 도어, 'left' · 'right' = 양문의 그 짝 ("한 짝만 — 좌 · 우 고름"). 크기는 그 모듈이 방금 낸 도어 행
         *   (fromIdx 뒤)에서 읽는다. 도어가 없거나 짝이 맞지 않으면 거울을 내지 않고 알린다 (조용히 빠지지 않는다).
         */
        addMirrorRow(materials, fromIdx, mod) {
          const side = mod && mod.mirror;
          if (!side) return;
          const door = materials.slice(fromIdx).find((r) => r.part === '도어');
          const ok = !!door && (side === 'single' ? door.qty === 1 : (side === 'left' || side === 'right') && door.qty === 2);
          if (!ok) {
            const ctx = this._ctx || {};
            if (this._notices) this._notices.push({ itemIdx: ctx.itemIdx | 0, code: 'mirror-door', message: `${(mod && mod.name) || '모듈'}: 거울(${side})을 붙일 도어가 맞지 않아 거울을 내지 않습니다 — 외짝은 single, 양문은 left · right` });
            return;
          }
          const M = BOM_MIRROR;
          this.add(materials, door.module, '거울', M.MATERIAL, M.T, door.w - M.MARGIN * 2, door.h - M.MARGIN * 2, 1, '-',
            `전신거울 — ${side === 'single' ? '도어' : side === 'left' ? '왼쪽 도어' : '오른쪽 도어'} 앞면 가운데 · 사방 여백 ${M.MARGIN} (2026-10-29 사장님)`);
        }

        /**
         * 신발장 벤치 (2026-10-29 사장님 — BOM_BENCH): 몸통 없이 앉는 판 한 장 + 양쪽 받침 (키큰장 옆면 · 벽).
         *   앉는 판 MDF 18T 도어 재질 — 폭 = 모듈 폭, 깊이 = 몸통 + 앞 자리 (380), 앉는 면 = 바닥 ~ 450 (조립 명세가 놓는 자리).
         *   받침 — 띄움이 아니면 목대 PB 15T × 60 × 몸통 깊이 2 (상부장 보강목 규격), 띄움이면 철제 각파이프 30 2 (철물 — HardwareExtractor extractBenchSupports).
         */
        addBenchParts(materials, modLabel, W, D, floatH) {
          const B = BOM_BENCH;
          this.add(materials, modLabel, '벤치 앉는 판', 'MDF', B.SEAT_T, W, D + BOM_SIMPLE_TOP_FRONT, 1, '4면',
            `앉는 면 바닥 ~ ${B.SEAT_H} · 깊이 = 몸통 + 앞 자리 ${BOM_SIMPLE_TOP_FRONT} · 도어 재질`);
          if (!(floatH > 0)) {
            this.add(materials, modLabel, '벤치 목대', 'PB', B.CLEAT_T, D, B.CLEAT_W, 2, '2면(장)', '앉는 판 받침 — 양쪽 (키큰장 옆면 · 벽)');
          }
        }

        /**
         * 단순 상자 품목의 사쿠리 몸통 — 상부장 (bom-protocol.md §3-1 상부장) · 띄움 시공 하부장 · 키큰장 (2026-10-28 사장님 "하부장도 사쿠리형으로").
         *   측판 사쿠리 · 천판 · 지판 · 홈 속 뒷판 · 벽 고정 보강목 2 · 처짐방지 (상부 문턱) · 선반 (품목 규칙) · 도어 H + 내림 — 도어가 몸통 밑으로 내려온다.
         * @param {{door:string, shelf:string}} notes 기본값으로 정한 행의 비고
         */
        addSimpleSakuriBox(materials, modLabel, mod, W, H, modD, T, rules, overlap, notes) {
          this.add(materials, modLabel, '측판', 'PB', T, modD, H, 2, '1면(세로)', 'sakuri(15→3mm)');
          this.add(materials, modLabel, '천판', 'PB', T, W - T * 2, modD - ASM.SAKURI_PANEL_D_MINUS, 1, '1면(전)');
          this.add(materials, modLabel, '지판', 'PB', T, W - T * 2, modD - ASM.SAKURI_PANEL_D_MINUS, 1, '1면(전)');
          this.addBackPanel(materials, modLabel, W, H, true);
          this.add(materials, modLabel, '밴드(보강목)', 'PB', ASM.UPPER_BAND_T, W - T * 2, ASM.UPPER_BAND_W, 2, '2면(장)');
          // 가운데 세로칸막이가 있으면 처짐방지목 없음 (2026-10-30 사장님)
          const braceQty = bomBraceOffOf(mod, W, T) ? 0 : bomBraceQtyOf(W, 'upper');
          // 2026-10-29 사장님: 속서랍이 있으면 처짐방지목은 그 상판 위부터 (bomBraceCutOf)
          if (braceQty > 0) this.add(materials, modLabel, '밴드(처짐방지)', 'PB', T, ASM.BRACE_W, H - T * 2 - bomBraceCutOf(mod, W, modD, T), braceQty, '2면(장)');
          const shelf = bomSimpleShelfQtyOf(mod, rules);
          this.addShelfRows(materials, modLabel, mod, W, H, T, modD, modD - ASM.SAKURI_SHELF_D_MINUS, shelf.qty, shelf.defaulted ? notes.shelf : '');
          // 2026-10-29 세로칸막이 · 속서랍 — 칸막이 깊이 = 천지판 깊이 D − 18
          this.addInteriorRows(materials, modLabel, mod, W, H, T, modD, modD - ASM.SAKURI_PANEL_D_MINUS);
          const door = bomSimpleDoorCountOf(mod, W);
          if (door.count > 0) {
            const doorW = Math.floor(W / door.count) - 4;
            this.add(materials, modLabel, '도어', 'MDF', 18, doorW, H + overlap, door.count, '4면', door.defaulted ? notes.door : '', mod);
          }
        }

        /** 목찬넬 EP ㄴ자 — 전면 52 행들, 지면 40 행들 (걸레받이와 같은 자리 · 조각) */
        addChannelRows(materials, label, places) {
          const rows = bomLinePieceRowsOf(places);
          rows.forEach((r) => this.add(materials, label, '목찬넬(전면)', 'MDF', 18, 52, r.len, r.qty, '2면(장)', r.note));
          rows.forEach((r) => this.add(materials, label, '목찬넬(지면)', 'MDF', 18, 40, r.len, r.qty, '2면(장)', r.note));
        }

        /** 상부 라인 상몰딩 — 몰딩H × 조각 길이, 2000 넘으면 2면(장) · 아니면 4면 (예전 행 그대로). extraNote = 키큰장 이음 비고 */
        addMoldingRows(materials, label, places, moldingH, extraNote) {
          bomLinePieceRowsOf(places).forEach((r) => this.add(materials, label, '상몰딩', 'MDF', 18, moldingH, r.len, r.qty,
            r.len > 2000 ? '2면(장)' : '4면', [r.note, extraNote].filter(Boolean).join(' · ')));
        }

        extractSink(item, materials, prefix = '') {
          const specs = item.specs || {};
          const T = this.thicknessFor(specs);
          const defaultUpperD = ASM.UPPER_D_DEFAULT; // 상부장 기본 깊이
          const defaultLowerD = ASM.LOWER_D_DEFAULT; // 하부장 기본 깊이
          const isWoodChannel = (specs.handle || '').includes('목찬넬');
          // 2026-12-09 대표님: 측판 따내기 · 앞 밴드 · 처짐방지목은 C찬넬도 같은 짜임 (65 × 28). MDF 목찬넬 부재는 isWoodChannel 만
          const chanNotch = bomChannelNotchOf(specs);
          const legH = specs.sinkLegHeight || 150;
          // W12-61: 멍장 정면 부재(멍가림판·목대·마감재) 치수는 addBlindFrontParts 로 모았다.

          // ===== 상부장 모듈 =====
          const upperModules = (item.modules || []).filter((m) => m.pos === 'upper' && m.type !== 'hood');
          dlog('[Sink] 상부장 모듈:', upperModules.length);

          upperModules.forEach((mod, idx) => {
            this.beginModule(mod, idx, 'upper');
            // ★ 모듈 치수가 BOM의 근거
            const W = parseFloat(mod.w) || 600;
            const H = parseFloat(mod.h) || specs.upperH || 720;
            const modD = parseFloat(mod.d) || defaultUpperD;
            const name = mod.name || `${W}/${mod.doorCount || 1}도어`;
            const modLabel = `${prefix}상부장-${name}`;

            // 측판 2개 (사쿠리홈)
            this.add(materials, modLabel, '측판', 'PB', T, modD, H, 2, '1면(세로)', 'sakuri(15→3mm)');
            // 천판 (사쿠리 반영 D-18)
            this.add(materials, modLabel, '천판', 'PB', T, W - T * 2, modD - ASM.SAKURI_PANEL_D_MINUS, 1, '1면(전)');
            // 지판 (사쿠리 반영 D-18) — 후드장은 없다 (2026-12-09 대표님 「후드장은 지판 없이」, bom-fixture-cabinet-rules noBottom)
            const hoodOpen = !!(FixtureRules && FixtureRules.noBottom(mod));
            if (!hoodOpen) this.add(materials, modLabel, '지판', 'PB', T, W - T * 2, modD - ASM.SAKURI_PANEL_D_MINUS, 1, '1면(전)');
            // 뒷판 (사쿠리홈에 끼움 — bomBackPanelSize)
            this.addBackPanel(materials, modLabel, W, H, true);
            // 밴드(보강목) 2개 — 후드장은 3개: 위 뒤 · 아래 뒤 · 아래 앞 (「앞쪽, 뒷쪽에 각 1개 씩 가로목대」 → 그림 질문 ① 세워서)
            if (hoodOpen) this.add(materials, modLabel, '밴드(보강목)', 'PB', ASM.UPPER_BAND_T, W - T * 2, ASM.UPPER_BAND_W, FixtureRules.FIXTURE_CABINET_RULES.HOOD.BAND_QTY, '2면(장)', FixtureRules.FIXTURE_CABINET_RULES.HOOD.NO_BOTTOM_NOTE);
            else this.add(materials, modLabel, '밴드(보강목)', 'PB', ASM.UPPER_BAND_T, W - T * 2, ASM.UPPER_BAND_W, 2, '2면(장)');
            // 밴드(처짐방지목) — W ≥ 700 이면 1장, 모듈 중앙 (bomBraceQtyOf). 멍장은 ㄱ자 기둥 앞판이 처짐방지 밴드라 따로 없다 (2026-10-26)
            //   가운데 세로칸막이가 있으면 처짐방지목 없음 (2026-10-30 사장님 「가운데 칸막이가 있으면 처짐방지목 빼기」)
            const braceQty = isBlindModule(mod, 'upper') || bomBraceOffOf(mod, W, T) ? 0 : bomBraceQtyOf(W, 'upper');
            // 2026-10-29 사장님: 속서랍이 있으면 처짐방지목은 그 상판 위부터 (bomBraceCutOf)
            if (braceQty > 0) this.add(materials, modLabel, '밴드(처짐방지)', 'PB', T, ASM.BRACE_W, H - T * 2 - bomBraceCutOf(mod, W, modD, T), braceQty, '2면(장)');
            // 선반 2개 (사쿠리 반영 D-34). 2026-09-13: 멍장은 ㄱ자 목대 깊이 75 만큼 짧다 (corner.md §3.5)
            //   2026-10-26 사장님: 후드장은 선반이 없다 (덕트 자리 — bom-fixture-cabinet-rules NO_SHELF)
            //   2026-10-29 사장님 (간편 플래너 선반 단추): 속을 정한 모듈(bomInteriorOf)은 구조 선반 수 그대로 (0 이면 없음)
            //   2026-10-30 사장님 (냉장고 위장 선반 「0장」): 냉장고장 위장(브리지 fridgeUpper)도 구조 선반 수 그대로 — 플래너가 0 을 준다
            if (!(FixtureRules && FixtureRules.noShelf(mod))) {
              const upperShelfQty = (bomInteriorOf(mod) || mod.fridgeUpper === true) ? Math.max(0, Math.round(Number(mod.shelfCount) || 0)) : 2;
              this.addShelfRows(materials, modLabel, mod, W, H, T, modD, modD - ASM.SAKURI_SHELF_D_MINUS - this.blindShelfCut(mod, 'upper'), upperShelfQty);
            }
            // 2026-10-29 세로칸막이 · 속서랍 — 칸막이 깊이 = 천지판 깊이 D − 18
            this.addInteriorRows(materials, modLabel, mod, W, H, T, modD, modD - ASM.SAKURI_PANEL_D_MINUS);
            // 도어 (H + overlap)
            // W11-13: 미지정(undefined)과 0 을 구분한다.
            //   기존 저장 설계는 doorCount 를 안 넣고 폴백 1 에 의존하므로 그대로 1.
            //   플래너 변환 모듈은 오픈 구간에 0 을 명시하는데, `|| 1` 이면
            //   0 이 falsy 라 도어가 1장 생겨 없는 도어가 발주된다.
            //   (하부장 루프는 이미 `mod.doorCount || 0` 으로 0 을 존중한다)
            const rawDoorCount = Number(mod.doorCount);
            const doorCount = Number.isFinite(rawDoorCount) ? rawDoorCount : 1;
            if (isBlindModule(mod, 'upper')) {
              // W10-4: 상부 멍장 — 도어는 doorW 기준 (카카스 W면 오발주), 멍 가림판 신규 (design §6)
              const overlap = parseFloat(specs.upperDoorOverlap) || 15;
              const blindDoorW = this.blindDoorPartW(mod, W); // doorW + 11 — 도어가 목대를 덮는다 (corner.md §3.5.1)
              this.add(materials, modLabel, '도어', 'MDF', 18, blindDoorW, H + overlap, mod.doorCount || 1, '4면', '멍장 도어(도어폭 기준) — 목대를 덮는다: doorW + 15 − 4 (corner.md §3.5.1)', mod);
              this.addBlindFrontParts(materials, modLabel, mod, H, H - T * 2, H + overlap);   // 휠라(멍판) = 도어 (내림 15 포함 — 2026-10-27 사장님)
            } else if (doorCount > 0) {
              // 2026-11-03: 하부장 위 수납장은 목찬넬이면 5 · 아니면 0 (bomUpperOverlapOf)
              const overlap = bomUpperOverlapOf(mod, specs);
              const doorW = Math.floor(W / doorCount) - 4;
              this.add(materials, modLabel, '도어', 'MDF', 18, doorW, H + overlap, doorCount, '4면', '', mod);
            }
          });

          // ===== 하부장 모듈 =====
          const lowerModules = (item.modules || []).filter((m) => m.pos === 'lower' && m.type !== 'cook');
          dlog('[Sink] 하부장 모듈:', lowerModules.length);

          lowerModules.forEach((mod, idx) => {
            // P1-1: 키큰장 단은 하부장 규칙을 타지 않는다 — 단별 부재표로 따로 낸다 (sink.md §5).
            const tallTier = bomTallTierOf(mod);
            if (tallTier) {
              this.beginModule(mod, idx, 'tall');
              this.addTallTierParts(materials, prefix, mod, tallTier, specs);
              return;
            }
            this.beginModule(mod, idx, 'lower');
            // ★ 모듈 치수가 BOM의 근거
            const W = parseFloat(mod.w) || 600;
            const topT = parseFloat(specs.topThickness) || 12;
            const H = parseFloat(mod.h) || (specs.lowerH || 870) - topT - legH;
            const modD = parseFloat(mod.d) || defaultLowerD;
            const name = mod.name || `${W}/${mod.doorCount || 1}도어`;
            const modLabel = `${prefix}하부장-${name}`;
            const isDrawer = mod.isDrawer || false;
            const isEL = mod.isEL || false;
            const isOpen = mod.isOpen || false;

            // 2026-09-15: 서랍장은 전면·목찬넬·존·박스를 먼저 푼다 — 측판 비고(따내기)와 아래 부재가 같은 답을 쓴다.
            const drawerLayout = isDrawer ? this.drawerLayoutOf(mod, H, T, 0, specs) : null;
            if (drawerLayout && drawerLayout.warnings.length) {
              dlog(`[Drawer] ${modLabel}: ${drawerLayout.warnings.join(' / ')}`);
            }

            // 몸통 — 측판 2 (하부장: 사쿠리 없음, 목찬넬이면 따내기 비고) · 지판 · 밴드 2 · 뒷판(측판 뒤 덮음) · 처짐방지목.
            //   위 도어 + 아래 서랍은 두 몸통 (2026-10-25, addLowerCarcassRows). 멍장은 가운데 처짐방지목 대신 ㄱ자 기둥 (2026-10-26)
            this.addLowerCarcassRows(materials, modLabel, W, H, T, modD, drawerLayout, chanNotch, '', isBlindModule(mod, 'lower'),
              !!(FixtureRules && FixtureRules.hasStandingBackBand(mod)), isDrawer ? 0 : bomBraceCutOf(mod, W, modD, T), bomCabinetOnTop(mod) || undefined, bomBraceOffOf(mod, W, T));
            const bandH = chanNotch ? H - T * 2 - chanNotch.topH : H - T * 2;
            // 선반 (서랍/EL/오픈장 없으면 1개, 하부장: 사쿠리 없음). 2026-10-26: 설비장 개수대도 없다 (예전 type 'sink' 와 같다)
            if (!isDrawer && !isEL && !isOpen && mod.type !== 'sink' && !(FixtureRules && FixtureRules.noShelf(mod))) {
              // 2026-09-13: 멍장은 ㄱ자 목대 깊이 75 만큼 짧다 (corner.md §3.5)
              //   2026-10-29 사장님 (간편 플래너 선반 단추): 속을 정한 모듈(bomInteriorOf)은 구조 선반 수 그대로 (0 이면 없음)
              const lowerShelfQty = bomInteriorOf(mod) ? Math.max(0, Math.round(Number(mod.shelfCount) || 0)) : 1;
              this.addShelfRows(materials, modLabel, mod, W, H, T, modD, modD - T - this.blindShelfCut(mod, 'lower'), lowerShelfQty);
              // 2026-10-29 세로칸막이 · 속서랍 — 칸막이 깊이 = 지판 깊이 D
              this.addInteriorRows(materials, modLabel, mod, W, H, T, modD, modD, H - T * 2 - bandH);
            }
            // 도어 (H - 30)
            const doorCount = mod.doorCount || 0;
            if (isBlindModule(mod, 'lower')) {
              // W10-4: 하부 멍장 — 도어는 doorW 기준 (카카스 W면 오발주), 멍 가림판 신규 (design §6)
              const blindDoorW = this.blindDoorPartW(mod, W); // doorW + 11 — 도어가 목대를 덮는다 (corner.md §3.5.1)
              this.add(materials, modLabel, '도어', 'MDF', 18, blindDoorW, H - 30, mod.doorCount || 1, '4면', '멍장 도어(도어폭 기준) — 목대를 덮는다: doorW + 15 − 4 (corner.md §3.5.1)', mod);
              // 휠라(멍판) = 도어 높이 · 멍가림판 = 목찬넬 따내기 아래까지 (목찬넬 손잡이일 때 — 2026-10-27 사장님)
              this.addBlindFrontParts(materials, modLabel, mod, H, bandH, H - 30, chanNotch ? H - chanNotch.topH : H, chanNotch ? chanNotch.label : '');
            } else if (isDrawer) {
              // ★ 2026-09-15: 서랍장 — 규칙은 bom-drawer-rules.js (도면 "서랍장 목찬넬 구조 도면").
              //   전면(위→아래): doorCount>0 이면 [도어, 서랍×n] — 플래너 doorTopDrawerBottom 과 같은 그림.
              //   예전엔 서랍을 위에 220 피치로 쌓고 남는 높이를 여닫이 도어로 냈다 — 2단부터 몸통이 안 맞았다
              //   (전면 합 H−50, 3단은 68 짜리 도어, 4단은 몸통 초과). 지금은 전면 합 = H 로 닫힌다.
              //   서랍 박스는 존(위·아래 따내기 사이)에 레일 여유를 빼고 들어가는 가장 큰 크기(대·중·소).
              //   목찬넬은 전면과 1:1 이 아니라 최소 수 — 중간 목찬넬만 모듈 부재(전면판 72·지면판 40 × W).
              //   상단 목찬넬은 그대로 EP(effectiveW 연속).
              this.addDrawerModuleParts(materials, modLabel, mod, W, T, doorCount, drawerLayout, modD, isWoodChannel);
            } else if (doorCount > 0) {
              const doorW = Math.floor(W / doorCount) - 4;
              // 2026-10-27 사장님: 양념망장 앞판은 재단이 도어와 같고 철물에 달린 풀아웃이다 (경첩 없음 — 비고로 남긴다)
              const doorNote = FixtureRules && FixtureRules.doorTypeOf(mod) ? FixtureRules.FIXTURE_CABINET_RULES.SPICE.FRONT_NOTE : '';
              this.add(materials, modLabel, '도어', 'MDF', 18, doorW, H - 30, doorCount, '4면', doorNote, mod);
            }
            // 2026-10-26 사장님: 위에 밥솥장이 쌓인 서랍 모듈 — 상단 목찬넬이 상판 아래가 아니라 이 모듈 위(밥솥장 밑)에 선다.
            //   하부장 상단 목찬넬과 같은 ㄴ자(전면 52 · 지면 40)를 이 모듈 폭으로 낸다 (키큰장 바닥 단과 같은 자리) — 목찬넬 줄에서는 빠진다.
            if (mod.stackTop === 'rice' && isWoodChannel) {
              this.add(materials, modLabel, '목찬넬(전면)', 'MDF', 18, 52, W, 1, '2면(장)', '밥솥장 밑 서랍 위 목찬넬');
              this.add(materials, modLabel, '목찬넬(지면)', 'MDF', 18, 40, W, 1, '2면(장)', '밥솥장 밑 서랍 위 목찬넬');
            }
          });

          // ===== EP (마감재) =====
          const epLabel = `${prefix}EP`;
          // P1-1: 키큰장 단은 라인 폭에 넣지 않는다 — 스택 세 단의 폭이 다 더해져 걸레받이·목찬넬이 1200 길었다.
          //   키큰장은 좌대가 받치므로 걸레받이 구간이 아니고, 목찬넬은 하부단이 제 폭으로 따로 낸다 (addTallTierParts).
          const lineLowerModules = lowerModules.filter((m) => !bomTallTierOf(m));
          const totalLowerW = lineLowerModules.reduce((sum, m) => sum + (parseFloat(m.w) || 0), 0);
          // 하부 모듈이 하나도 없는 옛 저장 설계만 품목 폭 − 좌우 마감 120 으로 떨어진다. 키큰장만 있는 라인은 0 — 걸레받이가 없다.
          const effectiveW = lowerModules.length ? totalLowerW : item.w - 120;
          const moldingH = bomItemMoldingHOf(specs);
          const lowerH = (specs.lowerH || 870) - legH;
          const totalH = parseFloat(item.h) || 2310;

          // 상몰딩 (moldingH >= 20이면 산출) — 상부 라인 위에 얹히므로 섹션 'upper'
          // P1-2: 상부장이 없으면 없다. 예전엔 상부 폭 합이 0 이면 하부 폭(effectiveW)에 떨어져 없는 상몰딩이 나갔다.
          //   키큰장 상부단의 상몰딩은 그 단이 따로 낸다 (addTallTierParts).
          // 2026-10-25 사장님 확정: "상몰딩은 후드라고 해서 구별 하지 않음" — 후드 자리(type hood, 몸통은 없다)도 상부 라인 폭에 넣는다.
          //   상몰딩이 후드 위를 끊기지 않고 지난다 (조립 명세 runsOf 'molding' 도 같은 계획).
          // 2026-10-26 사장님 확정: "상부장이 있다면 위에는 상몰딩이 있다고 보면됨. 가능한 이어지게." — 같은 벽 상부장 사이
          //   빈 자리(빈 벽 · 창문)도 건너 잇는다. "벽을 기준으로 나눠야함." — 두 벽(ㄱ자 상부)이면 목찬넬처럼 벽마다 따로.
          //   "깊이가 다르면 따로 함." — 빈 자리에 선 키큰장은 깊이가 다르면 그 단이 제 상몰딩을 따로 내고 양옆 상부장은 다른 자리,
          //   깊이가 같으면(앞면 · 윗면 · 몰딩 높이도 같을 때) 그 위까지 잇는다 (bomSinkMoldingPlanOf · sinkMoldingPlanOf).
          //   줄 끝에 붙은 키큰장도 같은 검사로 그 폭만큼 잇는다 — "잇는다." (2026-10-26 사장님 확정, 줄 끝 키큰장)
          // 2026-10-26 사장님 확정 (조각): 자리마다 모듈 경계에서 최대 2400 · 최소 800 — "자르는 건 모듈길이별로 잘라야해" (linePlanOf · linePiecesOf).
          //   계획은 extract() 가 상자 모듈을 걷어내기 전 모듈로 세운 것 (이 item 은 걷어낸 뒤라 상자 모듈 키큰장 단이 없다).
          const linePlan = (this._ctx && this._ctx.linePlan) || this.linePlanOf(item, 'sink');
          this.beginItemLevel('upper');
          if (moldingH >= 20) {
            this.addMoldingRows(materials, epLabel, linePlan.molding.places, moldingH,
              linePlan.molding.joinedTalls.length ? '키큰장 위까지 이음 (깊이 같음)' : '');
          }

          // 걸레받이 · 목찬넬 — 여기부터 하부 라인 마감. 자리마다 조각 (2026-10-26 사장님 확정, 예전 2026-10-20 카드 「꺾임에서 나누기」 2440 단위)
          //   자리 = 벽마다 붙어 있는 하부장 (쿡탑장 · 키큰장 단 · 상자 모듈 제외 — 예전 라인 폭과 같다). 사이에 키큰장이 서거나 비면 따로 (①④).
          //   목찬넬은 걸레받이와 같은 자리 · 같은 조각 (2026-10-25 사장님 확정 "보통 벽마다 한장씩, 두장으로 나뉨" 의 벽 나누기는 그대로 든다) —
          //   밥솥장이 쌓인 서랍 모듈 칸에서만 목찬넬 자리가 더 나뉜다 (아래, 2026-10-26 하부 밥솥장).
          //   하부 모듈이 하나도 없는 옛 저장 설계만 품목 폭 − 120 한 단위 — 모듈 경계가 없어 2400 을 넘으면 [확인 필요].
          const lowerPlaces = lowerModules.length ? linePlan.lower.places
            : bomPlanPlaces([{ wall: '-', units: [{ len: effectiveW, ids: [], kind: 'item' }] }]);
          this.beginItemLevel('lower');
          if (effectiveW > 0) this.addKickBoards(materials, epLabel, lowerPlaces, legH - 5);
          // 2026-10-26 사장님 (하부 밥솥장): 상판 아래 목찬넬은 밥솥장이 쌓인 서랍 모듈(stackTop)에서 끊긴다 — 그 칸은 서랍 모듈이 제 목찬넬을
          //   내고(위 모듈 행), 밥솥장 위 목대가 이웃 목찬넬 모양을 잇는다. 걸레받이는 그 칸을 지나 이어진다 (밑 서랍 모듈이 자리를 센다).
          //   목찬넬 자리 = linePlanOf channel — 걸레받이 자리를 stackTop 칸에서 더 나눈 것 (쌓인 칸이 없으면 걸레받이 자리와 같다).
          //   나뉜 자리는 「조각」 규칙을 타되, 그 칸에 닿은 자리는 800 보다 짧아도 붙는 길이 그대로 낸다 (2026-10-26 사장님 "600 그대로").
          const channelPlaces = lowerModules.length ? linePlan.channel.places : lowerPlaces;
          if (isWoodChannel && effectiveW > 0) this.addChannelRows(materials, epLabel, channelPlaces);

          // P1-3: 상판 — 하부 라인에 한 장 (3D addTopPanel 도 배치 공간 단위 한 장이다 · W12-38).
          //   두께 = specs.topThickness — 12 · 50T 인조대리석 (2026-10-18 사장님, 예전 선택지의 18 도어자재 상판은 없앴다).
          //   마감 코드는 디테일 모델 top 슬롯 > specs.topColor 의 TOP-* (add()).
          //   폭 = 하부 라인 폭 + 좌·우 마감 폭 (상판은 마감재 위를 지나간다 — 3D 는 영역 전폭 그대로). 깊이 = 품목 깊이(도면 그대로).
          //   이음·타공은 상판 업체가 판단한다 — BOM 은 한 장으로 낸다.
          //   **품목당 한 장**이다 — 사용자 결정 2026-09-15. 3D 가 배치 공간(런)마다 한 장 그리는 것은 표시용 단순화이고,
          //   ㄱ·ㄷ자도 발주는 폭 합 한 장이다 (scene-bom-ledger.md §3 — 원장은 3D 조각의 합으로 맞춘다, test-utils/ledger-diff.js splitDeclaredTop).
          //   2026-10-26 사장님 확정 "ㄱ자 한 장으로 보내면 업체에서 알아서 나눔." — ㄱ·ㄷ자도 **발주는 한 장**이다 (2026-10-25
          //   "보통 벽마다 한장씩, 두장으로 나뉨. 상판 외주업체에서 결정." 의 나누기는 상판 업체가 한다). 상판 발주 요청서
          //   (workers/workflow-api/src/countertop.js)도 이 한 행으로 요청 한 장(평면 · 벽 길이 · 타공)을 만든다. 벽마다 나누지 않는다.
          //   쿡탑장(type cook)은 몸통을 안 내지만 상판은 그 위를 지나가므로 폭에 넣는다 (걸레받이 effectiveW 는 예전대로 뺀다).
          //   2026-11-03 사장님 (하부장 위 수납장 「몸통 위에 바로」): 위에 수납장이 올라간 하부장 칸은 상판이 없다 — 폭에서 뺀다.
          //   2026-12-02 대표님 「띄움 폭을 더하기」: 하부 멍장의 코너 벽 띄움도 더한다 — 상판은 띄움 위를 지나 벽까지 (bomBlindTopGapOf).
          //   2026-12-03 대표님 「냉장고장 상판 없음」: 냉장고장 품목(냉장고 자리 · 위장 · 키큰장 — 플래너 모듈)에는 상판이 없다.
          //   하부 모듈이 없는 줄의 「품목 폭 − 120」 떨어짐(옛 저장 설계)이 냉장고장에서는 상판 한 장(예: 1070 자리 → 950)을 냈다 —
          //   냉장고장은 떨어지지 않는다. 냉장고장에 하부장(pos lower)을 놓았으면 그 하부장 위 상판은 그대로 (전용 화면 extractFridge 도 상판 없음).
          const noTopFallback = (item.categoryId || item.category) === 'fridge';
          const topLineW = (item.modules || [])
            .filter((m) => m.pos === 'lower' && !bomTallTierOf(m) && !bomCabinetOnTop(m))
            .reduce((sum, m) => sum + (parseFloat(m.w) || 0) + bomBlindTopGapOf(m), 0)
            || (lowerModules.length || noTopFallback ? 0 : effectiveW);
          // 2026-12-09 대표님: 모듈마다 상판 (있음 · 없음 · 재질 · 두께 · 윗면 높이) — mod.top 이 있으면 장마다 한 행 (bomTopPiecesOf), 없으면 아래 예전 그대로
          const topPieces = bomTopPiecesOf((item.modules || []).filter((m) => m.pos === 'lower' && !bomTallTierOf(m)), specs.drawnFinishes, {
            material: Object.prototype.hasOwnProperty.call(BOM_TOP_MATERIALS, specs.topMaterial) ? specs.topMaterial : '인조대리석',
            t: parseFloat(specs.topThickness) || 12,
          });
          if (topPieces) {
            const topD = parseFloat(item.d) || 650;
            topPieces.forEach((r, k) => this.add(materials, `${prefix}상판`, '상판', r.material, r.t, r.w, topD, 1, '-',
              `${bomTopPieceNoteOf(r, k, topPieces.length)} · 깊이 = 도면 · 이음은 상판 업체 판단` + bomTopPieceWarnOf(r)));
          } else if (topLineW > 0) {
            const topT = parseFloat(specs.topThickness) || 12;
            const topD = parseFloat(item.d) || 650;
            // 2026-10-24 D9: 상판은 하부 배치 공간의 도면 마감재(비움 포함) 위도 지나간다 — 그 공간 폭(W)을 더한다 (3D addTopPanel = 영역 전폭)
            const topW = topLineW + (Array.isArray(specs.drawnFinishes) ? specs.drawnFinishes : [])
              .filter((f) => f && f.area === 'lower').reduce((s, f) => s + (Number(f.W) > 0 ? Number(f.W) : 0), 0);
            // 2026-10-18 사장님: 두께 12 · 50T 인조대리석, 깊이는 도면 그대로(배치 깊이 — 오버행 없음), 이음은 상판 업체 판단.
            //   목록 밖의 옛 값(18 도어자재 상판 등)은 그대로 내되 비고로 알린다 — 재질은 인조대리석 하나다.
            //   재질은 사양 topMaterial (인조대리석 · 엔지니어드 스톤 · 세라믹, 없으면 인조대리석) — 두께 선택지가 재질마다 다르다.
            const topMat = Object.prototype.hasOwnProperty.call(BOM_TOP_MATERIALS, specs.topMaterial) ? specs.topMaterial : '인조대리석';
            const topTs = BOM_TOP_MATERIALS[topMat];
            const topOk = topTs.includes(topT);
            const topWarn = topOk ? '' : ` [확인 필요] ${topMat} 상판 두께는 ${topTs.join(' · ')}T — 지정 값 ${topT}`;
            // 2026-11-05 사장님: 하부장 위 수납장이 올라간 칸에서 끊기면 끊긴 자리마다 한 장 (bomTopRunsOf) — 이어진 줄은 위처럼 한 장
            const topRuns = bomTopRunsOf((item.modules || []).filter((m) => m.pos === 'lower' && !bomTallTierOf(m)), specs.drawnFinishes);
            if (topRuns && topRuns.length > 1) {
              topRuns.forEach((r, k) => this.add(materials, `${prefix}상판`, '상판', topMat, topT, r.w, topD, 1, '-',
                `하부 라인 ${k + 1}/${topRuns.length} 장 — 하부장 위 수납장 자리에서 끊김 (2026-11-05 사장님) · 도면 마감재 폭 포함 · 깊이 = 도면 · 이음은 상판 업체 판단` + topWarn));
            } else {
              this.add(materials, `${prefix}상판`, '상판', topMat, topT, topRuns && topRuns.length ? topRuns[0].w : topW, topD, 1, '-',
                       '하부 라인 한 장(도면 마감재 폭 포함) · 깊이 = 도면 · 이음은 상판 업체 판단' + topWarn);
            }
          }

          // 좌·우 마감 (휠라/몰딩/EP) — 2026-10-24 D9: 도면 마감재 그대로 (addDrawnFinishes)
          this.addDrawnFinishes(materials, epLabel, item);
          this.beginItemLevel('lower');

          // W10-4: 코너 마감 (몰딩/휠라) — ㄱ자/ㄷ자, 기존 finish 체계 (design §6)
          const layoutShape = specs.lowerLayoutShape || specs.layoutShape || 'I';
          if (layoutShape !== 'I' && specs.finishCorner1Type !== 'None' && parseFloat(specs.finishCorner1Width) > 0) {
            const c1Name = specs.finishCorner1Type === 'Filler' ? '휠라(코너1)' : '몰딩(코너1)';
            this.add(materials, epLabel, c1Name, 'MDF', 18, parseFloat(specs.finishCorner1Width), totalH - legH, 1, '4면');
          }
          if (layoutShape === 'U' && specs.finishCorner2Type !== 'None' && parseFloat(specs.finishCorner2Width) > 0) {
            const c2Name = specs.finishCorner2Type === 'Filler' ? '휠라(코너2)' : '몰딩(코너2)';
            this.add(materials, epLabel, c2Name, 'MDF', 18, parseFloat(specs.finishCorner2Width), totalH - legH, 1, '4면');
          }
        }

        // ========================================
        // 붙박이장 자재 추출
        // ========================================
        extractWardrobe(item, materials, prefix = '') {
          const specs = item.specs || {};
          const T = this.thicknessFor(specs);
          // 2026-09-16: 기본값을 여기 베껴 두지 않는다 — 깊이는 620 으로 바뀌었고(#670),
          //   상몰딩 기본은 문서·DEFAULT_SPECS 가 20 인데 여기만 15 라 specs 가 빈 품목에서
          //   몸통이 5mm 높게 잡혔다. 둘 다 규칙 파일(bom-wardrobe-rules.js)을 읽는다.
          const D = parseFloat(item.d) || WR_DEFAULTS.DEFAULT_D;
          const pedestalH = parseFloat(specs.wardrobePedestal) || WR_DEFAULTS.PEDESTAL_H;
          const moldingH = parseFloat(specs.wardrobeMoldingH) || WR_DEFAULTS.MOLDING_H;
          const totalH = parseFloat(item.h) || WR_DEFAULTS.DEFAULT_H;
          const bodyH = totalH - pedestalH - moldingH;
          // 2026-10-31 인몰딩 — 도어가 몰딩을 덮어 몸통 윗선 위로 늘어난다 (도어 위 끝 = 천장 − 20, bom-wardrobe-rules doorTopExtraOf)
          const doorTopExtra = WardrobeRules && WardrobeRules.doorTopExtraOf ? WardrobeRules.doorTopExtraOf(specs) : 0;

          dlog('[Wardrobe] ===== 붙박이장 자재 추출 시작 =====');
          dlog('[Wardrobe] item: w=%s, h=%s, d=%s, bodyH=%s', item.w, item.h, item.d, bodyH);

          // ★ 붙박이장 모듈만 필터 (pos=wardrobe 또는 W6-7 V2 pos=tall)
          const modules = (item.modules || []).filter(m => m.pos === 'wardrobe' || m.pos === 'tall');

          dlog('[Wardrobe] 모듈 수:', modules.length);

          if (modules.length === 0) {
            console.warn('[Wardrobe] ⚠️ 모듈이 없습니다!');
            return;
          }

          let totalW = 0;

          modules.forEach((mod, idx) => {
            this.beginModule(mod, idx, mod.pos || 'wardrobe');
            // 2026-09-17: 통 구조 블록이 있으면 칸막이·선반을 **칸에서** 낸다 (옛 선반수 필드보다 정확하다).
            //   블록이 없는 옛 설계는 예전 그대로 shelfCount* 를 쓴다.
            const wrBlock = (WardrobeRules && mod.wardrobe) ? WardrobeRules.normalizeBlock(mod.wardrobe) : null;
            const wrLayout = (wrBlock && (wrBlock.preset || wrBlock.cells))
              ? WardrobeRules.layoutWardrobeModule({
                W: parseFloat(mod.w) || WR_DEFAULTS.SAMPLE_CELL_W,
                D: parseFloat(mod.d) || D,
                T,
                bodyH,
                preset: wrBlock.preset,
                cells: wrBlock.cells,
                drawers: wrBlock.drawers,
                externalDrawer: wrBlock.externalDrawer,
                cellShelves: wrBlock.cellShelves,   // 2026-10-30 칸마다 선반 수
                cellSplits: wrBlock.cellSplits,     // 2026-10-30 칸마다 세로칸막이 (세로칸막이)
                cellShelfYs: wrBlock.cellShelfYs,   // 2026-10-31 칸마다 선반 자리 (간편 플래너 선반 높이)
                cellRods: wrBlock.cellRods,         // 2026-10-31 칸마다 옷봉 빼기
                doorCount: mod.doorCount, hingeSide: mod.hingeSide,   // 2026-11-01 내부 서랍 몰딩은 경첩 쪽만
              })
              : null;
            const modType = mod.moduleType || 'long';
            // 2026-09-19: 내부 서랍의 전면·좌우몰딩은 규칙 파일이 정한다 (사장님 확정 치수).
            //   전면 = 모듈 내경 −4 / 내경 높이 −4 에서 손잡이 빈 공간(30 × 목찬넬 갯수)을 뺀 것을 단수로 나눈다.
            //   몰딩은 각 60, 앞선에서 70 안쪽 — 문이 경첩에 걸리지 않게. 경첩이 있는 쪽만 (2026-11-01 — 외짝은 한쪽).
            const innerZone = wrLayout && WardrobeRules
              ? (WardrobeRules.cabinetsOf(wrLayout).find((c) => c.drawerZone) || {}).drawerZone
              : null;
            const innerRows = (innerZone && WardrobeRules)
              ? WardrobeRules.innerDrawerPartsOf(innerZone)
              : [];
            // 2026-09-19 사장님 확정: 내부 서랍은 **모듈을 따로 만든다** — 만드는 방식은 일반 모듈과 같고
            //   모듈 W = 통 내경 − 60 × 몰딩 수 (양문 120 · 외짝 60, 2026-11-01) · H = 단수 × 350 · D = 통 깊이 − 70 이다.
            //   몸통(측판·천판·지판·뒷판·밴드)과 박스(전후판·측판·우라)를 규칙 파일이 낸다.
            const innerModRows = (innerZone && WardrobeRules && WardrobeRules.innerDrawerModulePartsOf)
              ? WardrobeRules.innerDrawerModulePartsOf(innerZone)
              : [];
            const isDivided = modType === 'short' || modType === 'shelf';
            const rawName = mod.name || `${idx + 1}번`;
            const name = `${prefix}${rawName}`;

            // ★ 모듈 치수가 BOM의 근거
            const W = parseFloat(mod.w) || 900;
            const modD = parseFloat(mod.d) || D;
            const drawerCount = mod.drawerCount || 0;
            const isExternalDrawer = mod.isExternalDrawer || false;
            const doorCount = mod.doorCount || Math.max(1, Math.round(W / 450));
            // 2026-12-07 대표님 「도어 나누기」 — 몸통 둘 위 통 도어를 몸통마다 한 장씩 (값이 없으면 null — 예전과 같다). 나누지 않으면 까닭을 알린다
            const doorSplit = bomWardrobeDoorSplitOf(item, mod);
            if (doorSplit && !doorSplit.split && this._notices) {
              this._notices.push({ itemIdx: (this._ctx && this._ctx.itemIdx) | 0, code: 'door-split-off', message: `${name}: 도어를 나누지 않았습니다 — ${doorSplit.reason}` });
            }

            totalW += W;

            if (isDivided) {
              // ===== 상하분리형 (short/shelf): 상부장·하부장 각각 독립 캐비닛 =====
              const DRAWER_MOD_H = 350;
              const externalDrawerH = (isExternalDrawer && drawerCount > 0) ? drawerCount * DRAWER_MOD_H : 0;
              const availableH = bodyH - externalDrawerH;
              const upperH = parseFloat(mod.upperH) || Math.floor(availableH / 2);
              const lowerH = parseFloat(mod.lowerH) || Math.floor(availableH / 2);

              dlog(`[Wardrobe] 모듈 ${name}: type=${modType}, W=${W}, upperH=${upperH}, lowerH=${lowerH}, D=${modD}, doors=${doorCount}, extDrawerH=${externalDrawerH}`);

              // --- 상부장 ---
              this.add(materials, `${name}-상부장`, '측판', 'PB', T, modD, upperH, 2, '1면(세로)', 'sakuri(15→3mm)');
              this.add(materials, `${name}-상부장`, '천판', 'PB', T, W - T * 2, modD - ASM.SAKURI_PANEL_D_MINUS, 1, '1면(전)');
              this.add(materials, `${name}-상부장`, '지판', 'PB', T, W - T * 2, modD - ASM.SAKURI_PANEL_D_MINUS, 1, '1면(전)');
              this.addBackPanel(materials, `${name}-상부장`, W, upperH, true);
              const shelfUpper = wrLayout ? 0 : (mod.shelfCountUpper || 0);
              if (shelfUpper > 0) {
                this.add(materials, `${name}-상부장`, '선반', 'PB', T, W - T * 2, modD - ASM.WARDROBE_SHELF_D_MINUS, shelfUpper, '1면(전)');
              }

              // --- 하부장 ---
              this.add(materials, `${name}-하부장`, '측판', 'PB', T, modD, lowerH, 2, '1면(세로)');
              this.add(materials, `${name}-하부장`, '천판', 'PB', T, W - T * 2, modD, 1, '1면(전)');
              this.add(materials, `${name}-하부장`, '지판', 'PB', T, W - T * 2, modD, 1, '1면(전)');
              this.addBackPanel(materials, `${name}-하부장`, W, lowerH, false);
              const shelfLower = wrLayout ? 0 : (mod.shelfCountLower || 0);
              if (shelfLower > 0) {
                this.add(materials, `${name}-하부장`, '선반', 'PB', T, W - T * 2, modD - T, shelfLower, '1면(전)');
              }

              // 서랍
              if (drawerCount > 0) {
                const drawerFBW = isExternalDrawer ? W - 30 - 42 : W - 30 - 42 - 120;
                // 2026-10-20 사장님 카드 "싱크 규칙": 외부 서랍 박스는 싱크 서랍 박스 규칙 (언더레일, 레일 = 깊이 − 50 이하 최대 규격, 대 박스 180)
                const extBox = isExternalDrawer ? DrawerRules.drawerBoxDims({ W, D: modD, bodyT: T, drawerT: T, rail: 'under', boxH: DrawerRules.DRAWER_RULES.BOX_H.large, sakuri: false }) : null;
                if (isExternalDrawer) {
                  // 외부 서랍 모듈 본체 (별도 제작)
                  const drawerModH = drawerCount * DRAWER_MOD_H;
                  // 2026-10-20 사장님 카드 "싱크처럼 따냄": 측판 앞선에 목찬넬 따내기 — 상단 70×40, 서랍 사이 90×40 (2단은 서랍마다 위, 그 밖은 assignChannels)
                  const extMids = drawerCount === 2 ? 1 : DrawerRules.assignChannels(Math.min(drawerCount, 3)).filter(Boolean).length;
                  const extNotch = ` · ${DrawerRules.notchNote({ midCount: extMids })}`;
                  this.add(materials, `${name}-서랍모듈`, '측판', 'PB', T, modD, drawerModH, 2, '1면(세로)', `sakuri(15→3mm)${extNotch}`);
                  // 2026-10-20 사장님 카드 "천판 빼기": 서랍모듈은 싱크처럼 천판 없이 밴드만 — 위는 위 몸통 지판이 막고, 앞 위는 상단 목찬넬 ㄴ자 자리
                  this.add(materials, `${name}-서랍모듈`, '지판', 'PB', T, W - T * 2, modD - ASM.SAKURI_PANEL_D_MINUS, 1, '1면(전)');
                  this.addBackPanel(materials, `${name}-서랍모듈`, W, drawerModH, true);
                  this.add(materials, `${name}-서랍모듈`, '밴드', 'PB', T, W - T * 2, ASM.BAND_W, 2, '2면(장)');
                  // 외부 서랍 자재
                  this.add(materials, `${name}-서랍모듈`, '서랍전후판', 'PB', T, extBox.fbW, extBox.fbH, drawerCount * 2, '1면(장)');
                  this.add(materials, `${name}-서랍모듈`, '서랍측판', 'PB', T, extBox.sideL, extBox.sideH, drawerCount * 2, '1면(장)');
                  this.add(materials, `${name}-서랍모듈`, '서랍밑판', 'MDF', BOM_DRAWER_BOTTOM_T, extBox.bottomW, extBox.bottomD, drawerCount, '-');
                } else if (innerModRows.length) {
                  // 내부 서랍장 — **따로 만드는 모듈**이다. 몸통·박스 모두 규칙 파일 치수다.
                  //   옛 코드는 서랍 1단짜리 고정치(측판 350×500 · 박스 440×180)라 단수가 늘어도 그대로였다.
                  innerModRows.forEach((row) => {
                    this.add(materials, `${name}-내부서랍모듈`, row.part, row.material, row.t,
                      row.w, row.h, row.qty, row.edge, row.note || '');
                  });
                } else {
                  // 옛 설계(규칙 블록 없음) — 1단 기준 고정치를 그대로 쓴다
                  this.add(materials, `${name}`, '서랍전후판', 'PB', T, drawerFBW, 180, drawerCount * 2, '1면(장)');
                  this.add(materials, `${name}`, '서랍측판', 'PB', T, 440, 180, drawerCount * 2, '1면(장)');
                  this.add(materials, `${name}`, '서랍밑판', 'MDF', BOM_DRAWER_BOTTOM_T, W - 30 - 13, 449, drawerCount, '-');
                  this.add(materials, `${name}`, '내부서랍 상판', 'PB', T, W - 30, 520, 1, '1면(전)');
                  this.add(materials, `${name}`, '내부서랍 측판', 'PB', T, 350, 500, 2, '1면(세로)');
                  this.add(materials, `${name}`, '내부서랍 지판', 'PB', T, W - 30 - 120, 500, 1, '1면(전)');
                  this.add(materials, `${name}`, '내부서랍 밴드', 'PB', T, W - 30 - 120, ASM.BAND_W, 2, '2면(장)');
                  if (!innerRows.length) {
                    this.add(materials, `${name}`, '내부서랍 좌우몰딩', 'PB', T, 350, 60, 2, '2면(장)');
                    this.add(materials, `${name}`, '내부서랍 전면판', 'PB', T, W - 30 - 120 - 6, 298, 1, '4면');
                  }
                }
                // 서랍 전후판 가로 600 초과 시 하단 보강재
                const bogangModule = isExternalDrawer ? `${name}-서랍모듈` : `${name}`;
                // 내부 서랍을 모듈로 낼 때는 하단보강도 그 안에 있다 — 여기서 또 내면 두 번 나온다.
                if (drawerFBW > 600 && (isExternalDrawer || !innerModRows.length)) {
                  this.add(materials, bogangModule, '서랍 하단보강', 'PB', T, extBox ? extBox.sideL : 440, 60, drawerCount, '2면(장)');
                }
              }

              // 도어 (좌대+bodyH-20 통일 — 짧은옷/긴옷 모두 동일 높이)
              if (doorCount > 0) {
                const doorW = Math.floor(W / doorCount) - 4;
                const doorH = pedestalH + bodyH - 20 + doorTopExtra;
                if (isExternalDrawer && drawerCount > 0) {
                  // 2026-10-20 사장님 카드 "도어 1580": 외부 서랍 위 도어는 서랍모듈 상단~몸통 상단 (= 몸통 − 서랍모듈H). 좌대 덮기는 서랍 전면 몫이다
                  this.add(materials, `${name}`, '도어', 'MDF', 18, doorW, bodyH - drawerCount * DRAWER_MOD_H + doorTopExtra, doorCount, '4면', '', mod);
                  // 외부 서랍 도어 (목찬넬, 서랍수별 높이)
                  const drawerDoorW = W - 4;
                  const drawerModTotal = drawerCount * DRAWER_MOD_H + pedestalH;
                  let drawerDoorH, drawerDoorQty;
                  if (drawerCount === 1) {
                    drawerDoorH = drawerModTotal - 30 - 20;
                    drawerDoorQty = 1;
                  } else if (drawerCount === 2) {
                    // 2026-10-20 사장님: 2단은 서랍마다 위에 목찬넬 30 하나씩 (예전 30 하나 → 355, 지금 340)
                    drawerDoorH = Math.floor((drawerModTotal - 20 - 30 - 30) / 2);
                    drawerDoorQty = 2;
                  } else {
                    // 2026-10-20 사장님 카드 "4 띄움": 목찬넬 없는 위 두 전면 사이는 싱크 규칙대로 4 (FRONT_GAP)
                    drawerDoorH = Math.floor((drawerModTotal - 20 - 30 - 30 - 4) / 3);
                    drawerDoorQty = 3;
                  }
                  this.add(materials, `${name}-서랍모듈`, '서랍도어', 'MDF', 18, drawerDoorW, drawerDoorH, drawerDoorQty, '4면', '', mod);
                } else if (doorSplit && doorSplit.split) {
                  // 2026-12-07 대표님 「도어 나누기」: 몸통마다 한 장씩 — 아래 도어 · 위 도어 (간격 4, bomWardrobeDoorSplitOf). 행 차례 = 아래 → 위
                  [[doorSplit.lowerH, '아래 도어'], [doorSplit.upperH, '위 도어']].forEach(([h, label]) => {
                    this.add(materials, `${name}`, '도어', 'MDF', 18, doorW, h, doorCount, '4면', '', mod);
                    const row = materials[materials.length - 1];
                    row.note = [row.note, `나눈 도어 — ${label}`].filter(Boolean).join(' · ');
                  });
                } else {
                  this.add(materials, `${name}`, '도어', 'MDF', 18, doorW, doorH, doorCount, '4면', '', mod);
                }
              }

            } else {
              // ===== 긴옷(long): 단일 캐비닛 =====
              const DRAWER_MOD_H_LONG = 350;
              const externalDrawerH = (isExternalDrawer && drawerCount > 0) ? drawerCount * DRAWER_MOD_H_LONG : 0;
              const modH = (parseFloat(mod.h) || bodyH) - externalDrawerH;

              dlog(`[Wardrobe] 모듈 ${name}: type=${modType}, W=${W}, H=${modH}, D=${modD}, doors=${doorCount}, extDrawerH=${externalDrawerH}`);

              this.add(materials, `${name}`, '측판', 'PB', T, modD, modH, 2, '1면(세로)', 'sakuri(15→3mm)');
              this.add(materials, `${name}`, '천판', 'PB', T, W - T * 2, modD - ASM.SAKURI_PANEL_D_MINUS, 1, '1면(전)');
              this.add(materials, `${name}`, '지판', 'PB', T, W - T * 2, modD - ASM.SAKURI_PANEL_D_MINUS, 1, '1면(전)');
              this.addBackPanel(materials, `${name}`, W, modH, true);

              const shelfCount = wrLayout ? 0 : (mod.shelfCount || 1);
              if (shelfCount > 0) {
                this.add(materials, `${name}`, '선반', 'PB', T, W - T * 2, modD - ASM.WARDROBE_SHELF_D_MINUS, shelfCount, '1면(전)');
              }
              if (drawerCount > 0) {
                const drawerFBW = isExternalDrawer ? W - 30 - 42 : W - 30 - 42 - 120;
                // 2026-10-20 사장님 카드 "싱크 규칙": 외부 서랍 박스는 싱크 서랍 박스 규칙 (언더레일, 레일 = 깊이 − 50 이하 최대 규격, 대 박스 180)
                const extBox = isExternalDrawer ? DrawerRules.drawerBoxDims({ W, D: modD, bodyT: T, drawerT: T, rail: 'under', boxH: DrawerRules.DRAWER_RULES.BOX_H.large, sakuri: false }) : null;
                if (isExternalDrawer) {
                  // 외부 서랍 모듈 본체 (별도 제작)
                  const drawerModH = drawerCount * DRAWER_MOD_H_LONG;
                  // 2026-10-20 사장님 카드 "싱크처럼 따냄": 측판 앞선에 목찬넬 따내기 — 상단 70×40, 서랍 사이 90×40 (2단은 서랍마다 위, 그 밖은 assignChannels)
                  const extMids = drawerCount === 2 ? 1 : DrawerRules.assignChannels(Math.min(drawerCount, 3)).filter(Boolean).length;
                  const extNotch = ` · ${DrawerRules.notchNote({ midCount: extMids })}`;
                  this.add(materials, `${name}-서랍모듈`, '측판', 'PB', T, modD, drawerModH, 2, '1면(세로)', `sakuri(15→3mm)${extNotch}`);
                  // 2026-10-20 사장님 카드 "천판 빼기": 서랍모듈은 싱크처럼 천판 없이 밴드만 — 위는 위 몸통 지판이 막고, 앞 위는 상단 목찬넬 ㄴ자 자리
                  this.add(materials, `${name}-서랍모듈`, '지판', 'PB', T, W - T * 2, modD - ASM.SAKURI_PANEL_D_MINUS, 1, '1면(전)');
                  this.addBackPanel(materials, `${name}-서랍모듈`, W, drawerModH, true);
                  this.add(materials, `${name}-서랍모듈`, '밴드', 'PB', T, W - T * 2, ASM.BAND_W, 2, '2면(장)');
                  // 외부 서랍 자재
                  this.add(materials, `${name}-서랍모듈`, '서랍전후판', 'PB', T, extBox.fbW, extBox.fbH, drawerCount * 2, '1면(장)');
                  this.add(materials, `${name}-서랍모듈`, '서랍측판', 'PB', T, extBox.sideL, extBox.sideH, drawerCount * 2, '1면(장)');
                  this.add(materials, `${name}-서랍모듈`, '서랍밑판', 'MDF', BOM_DRAWER_BOTTOM_T, extBox.bottomW, extBox.bottomD, drawerCount, '-');
                } else if (innerModRows.length) {
                  // 내부 서랍장 — **따로 만드는 모듈**이다. 몸통·박스 모두 규칙 파일 치수다.
                  //   옛 코드는 서랍 1단짜리 고정치(측판 350×500 · 박스 440×180)라 단수가 늘어도 그대로였다.
                  innerModRows.forEach((row) => {
                    this.add(materials, `${name}-내부서랍모듈`, row.part, row.material, row.t,
                      row.w, row.h, row.qty, row.edge, row.note || '');
                  });
                } else {
                  // 옛 설계(규칙 블록 없음) — 1단 기준 고정치를 그대로 쓴다
                  this.add(materials, `${name}`, '서랍전후판', 'PB', T, drawerFBW, 180, drawerCount * 2, '1면(장)');
                  this.add(materials, `${name}`, '서랍측판', 'PB', T, 440, 180, drawerCount * 2, '1면(장)');
                  this.add(materials, `${name}`, '서랍밑판', 'MDF', BOM_DRAWER_BOTTOM_T, W - 30 - 13, 449, drawerCount, '-');
                  this.add(materials, `${name}`, '내부서랍 상판', 'PB', T, W - 30, 520, 1, '1면(전)');
                  this.add(materials, `${name}`, '내부서랍 측판', 'PB', T, 350, 500, 2, '1면(세로)');
                  this.add(materials, `${name}`, '내부서랍 지판', 'PB', T, W - 30 - 120, 500, 1, '1면(전)');
                  this.add(materials, `${name}`, '내부서랍 밴드', 'PB', T, W - 30 - 120, ASM.BAND_W, 2, '2면(장)');
                  if (!innerRows.length) {
                    this.add(materials, `${name}`, '내부서랍 좌우몰딩', 'PB', T, 350, 60, 2, '2면(장)');
                    this.add(materials, `${name}`, '내부서랍 전면판', 'PB', T, W - 30 - 120 - 6, 298, 1, '4면');
                  }
                }
                // 서랍 전후판 가로 600 초과 시 하단 보강재
                const bogangModule = isExternalDrawer ? `${name}-서랍모듈` : `${name}`;
                // 내부 서랍을 모듈로 낼 때는 하단보강도 그 안에 있다 — 여기서 또 내면 두 번 나온다.
                if (drawerFBW > 600 && (isExternalDrawer || !innerModRows.length)) {
                  this.add(materials, bogangModule, '서랍 하단보강', 'PB', T, extBox ? extBox.sideL : 440, 60, drawerCount, '2면(장)');
                }
              }

              // 도어 (좌대+bodyH-20 통일 — 짧은옷/긴옷 모두 동일 높이)
              if (doorCount > 0) {
                const doorW = Math.floor(W / doorCount) - 4;
                const doorH = pedestalH + bodyH - 20 + doorTopExtra;
                if (isExternalDrawer && drawerCount > 0) {
                  // 2026-10-20 사장님 카드 "도어 1580": 외부 서랍 위 도어는 서랍모듈 상단~몸통 상단 (= 몸통 − 서랍모듈H). 좌대 덮기는 서랍 전면 몫이다
                  this.add(materials, `${name}`, '도어', 'MDF', 18, doorW, bodyH - drawerCount * DRAWER_MOD_H_LONG + doorTopExtra, doorCount, '4면', '', mod);
                  // 외부 서랍 도어 (목찬넬, 서랍수별 높이)
                  const drawerDoorW = W - 4;
                  const drawerModTotal = drawerCount * DRAWER_MOD_H_LONG + pedestalH;
                  let drawerDoorH, drawerDoorQty;
                  if (drawerCount === 1) {
                    drawerDoorH = drawerModTotal - 30 - 20;
                    drawerDoorQty = 1;
                  } else if (drawerCount === 2) {
                    // 2026-10-20 사장님: 2단은 서랍마다 위에 목찬넬 30 하나씩 (예전 30 하나 → 355, 지금 340)
                    drawerDoorH = Math.floor((drawerModTotal - 20 - 30 - 30) / 2);
                    drawerDoorQty = 2;
                  } else {
                    // 2026-10-20 사장님 카드 "4 띄움": 목찬넬 없는 위 두 전면 사이는 싱크 규칙대로 4 (FRONT_GAP)
                    drawerDoorH = Math.floor((drawerModTotal - 20 - 30 - 30 - 4) / 3);
                    drawerDoorQty = 3;
                  }
                  this.add(materials, `${name}-서랍모듈`, '서랍도어', 'MDF', 18, drawerDoorW, drawerDoorH, drawerDoorQty, '4면', '', mod);
                } else {
                  this.add(materials, `${name}`, '도어', 'MDF', 18, doorW, doorH, doorCount, '4면', '', mod);
                }
              }
            }

            // 2026-09-19: 내부 서랍 전면·좌우몰딩 (규칙 파일 치수). 통 이름으로 붙는다.
            innerRows.forEach((row) => {
              this.add(materials, `${name}`, row.part, row.material, row.t,
                row.w, row.h, row.qty, row.edge, row.note || '');
            });

            // 2026-09-17: 통 구조에서 나오는 부재 — 칸막이(세로·수평)와 칸마다의 선반.
            //   몸통이 둘이면 그 몸통 이름으로 나눠 붙인다 (상부장·하부장 자재와 같은 묶음).
            if (wrLayout) {
              const cabs = WardrobeRules.cabinetsOf(wrLayout);
              cabs.forEach((car, ci) => {
                const label = cabs.length > 1
                  ? `${name}-${ci === 0 ? '하부장' : '상부장'}`
                  : `${name}`;
                WardrobeRules.partsOf({ dividers: car.dividers, shelves: car.shelves, T })
                  .forEach((row) => {
                    this.add(materials, label, row.part, row.material, row.t,
                      row.w, row.h, row.qty, row.edge, row.note || '');
                  });
              });
            }
          });

          dlog('[Wardrobe] 모듈 합계 너비:', totalW);

          // ===== EP (마감재) =====
          this.beginItemLevel('wardrobe');
          const finishLeftType = specs.finishLeftType || 'Molding';
          const finishLeftW = parseFloat(specs.finishLeftWidth) || 60;
          const finishRightType = specs.finishRightType || 'Molding';
          const finishRightW = parseFloat(specs.finishRightWidth) || 60;

          // 몰딩 EP 세로 고정 2440, 초과 시 2장
          const EP_H = 2440;
          const epQty = (len) => len > EP_H ? 2 : 1;

          // 상몰딩 — 규칙 파일이 정한다 (moldingPartFor).
          //   60 이상은 몰딩 폭 그대로, 60 미만은 마감재 스위치를 켤 때 60×18T MDF 로 낸다.
          //   2026-09-17: 붙박이장 기본 상몰딩 20 은 여태 아무 부재도 안 나왔다 — 그 자리를 막는 방법이다.
          const moldingRow = WardrobeRules && WardrobeRules.moldingPartFor
            ? WardrobeRules.moldingPartFor({
              moldingH, totalW,
              finish: WardrobeRules.moldingFinishOn(specs.wardrobeMoldingFinish),
              type: WardrobeRules.moldingTypeOf ? WardrobeRules.moldingTypeOf(specs) : null,   // 2026-10-31 상몰딩 · 인몰딩 · 무몰딩
            })
            : (moldingH >= 60 && totalW > 0
              ? { part: '상몰딩', material: 'MDF', t: 18, w: moldingH, h: EP_H, qty: epQty(totalW), edge: '2면(장)', note: '' }
              : null);
          if (moldingRow) {
            this.add(materials, 'EP', moldingRow.part, moldingRow.material, moldingRow.t,
              moldingRow.w, moldingRow.h, moldingRow.qty, moldingRow.edge, moldingRow.note || '');
          }

          // 좌측 몰딩
          if (finishLeftType !== 'None' && finishLeftW > 0) {
            this.add(materials, 'EP', '좌측몰딩', 'MDF', 18, finishLeftW, EP_H, epQty(bodyH), '2면(장)');
            if (finishLeftW >= 20) {
              this.add(materials, 'EP', '좌측몰딩 덧대', 'MDF', 18, 30, EP_H, epQty(bodyH), '2면(장)');
            }
          }

          // 우측 몰딩
          if (finishRightType !== 'None' && finishRightW > 0) {
            this.add(materials, 'EP', '우측몰딩', 'MDF', 18, finishRightW, EP_H, epQty(bodyH), '2면(장)');
            if (finishRightW >= 20) {
              this.add(materials, 'EP', '우측몰딩 덧대', 'MDF', 18, 30, EP_H, epQty(bodyH), '2면(장)');
            }
          }

          // 좌대 EP (전면 걸레받이)
          if (pedestalH > 0 && totalW > 0) {
            this.add(materials, 'EP', '좌대 걸레받이', 'MDF', 18, pedestalH, EP_H, epQty(totalW), '2면(장)');
          }

          // 외부 서랍 목찬넬 EP — 모듈에 딸린 손잡이 자리라 모듈 문맥으로 센다
          modules.forEach((mod, idx) => {
            const drawerCount = mod.drawerCount || 0;
            const isExternalDrawer = mod.isExternalDrawer || false;
            if (!isExternalDrawer || drawerCount <= 0) return;
            this.beginModule(mod, idx, mod.pos || 'wardrobe');
            const modW = parseFloat(mod.w) || 900;
            // 2026-10-20 사장님: EP 는 ㄴ자로 나눠 만든다 — 100 = 지면 40 + 전면 52 (상단), 120 = 지면 40 + 전면 72 (중간).
            //   싱크 서랍장 목찬넬과 같은 판이다 (bom-drawer-rules CHANNEL_*). 2단도 서랍마다 위에 하나씩이라 상단 + 중간.
            const CR = DrawerRules.DRAWER_RULES;
            this.add(materials, 'EP', '목찬넬(전면)', 'MDF', 18, CR.CHANNEL_TOP_FACE_H, modW, 1, '2면(장)');
            this.add(materials, 'EP', '목찬넬(지면)', 'MDF', 18, CR.CHANNEL_BASE_W, modW, 1, '2면(장)');
            if (drawerCount >= 2) {
              this.add(materials, 'EP', '목찬넬(중간 전면)', 'MDF', 18, CR.CHANNEL_MID_FACE_H, modW, 1, '2면(장)');
              this.add(materials, 'EP', '목찬넬(중간 지면)', 'MDF', 18, CR.CHANNEL_BASE_W, modW, 1, '2면(장)');
            }
          });

          // 좌대 (모듈별 본체)
          if (pedestalH > 0) {
            modules.forEach((mod, idx) => {
              this.beginModule(mod, idx, mod.pos || 'wardrobe');
              const modW = parseFloat(mod.w) || 900;
              const modD = parseFloat(mod.d) || D;
              const pName = `${prefix}${mod.name || `${idx + 1}번`}`;
              // 2026-10-13 사장님: 키큰장 단 좌대와 같은 규칙 — 앞뒤 W · 측·중간보강 D − 80 (예전 W − 30 · D − 35 · D − 65)
              this.add(materials, `${pName}-좌대`, '좌대 전후', 'PB', T, modW, pedestalH, 2, '1면(전)');
              this.add(materials, `${pName}-좌대`, '좌대 측', 'PB', T, modD - BOM_PEDESTAL_D_SETBACK, pedestalH, 2, '1면(전)');
              if (modW >= BOM_PEDESTAL_BRACE_W_MIN) {
                this.add(materials, `${pName}-좌대`, '좌대 중간보강', 'PB', T, modD - BOM_PEDESTAL_D_SETBACK, pedestalH, 1, '1면(전)');
              }
            });
          }

          dlog('[Wardrobe] ===== 추출 완료, 자재 수:', materials.length, '=====');
        }

        // ========================================
        // 냉장고장 자재 추출
        // ========================================
        extractFridge(item, materials, prefix = '') {
          const specs = item.specs || {};
          const T = this.thicknessFor(specs);
          const modules = item.modules || [];

          dlog('[Fridge] 모듈:', modules.length);

          if (modules.length === 0) return;

          modules.forEach((mod, idx) => {
            const modType = mod.type || '';
            if (modType === 'fridge') return; // 냉장고 자체는 제외
            this.beginModule(mod, idx, modType || null);

            // ★ 모듈 치수가 BOM의 근거
            const W = parseFloat(mod.w) || 600;
            const H = parseFloat(mod.h) || 2000;
            const D = parseFloat(mod.d) || specs.fridgeModuleD || 550;
            const name = mod.name || modType;

            dlog(`[Fridge] 모듈: ${modType}, W=${W}, H=${H}, D=${D}`);

            // 키큰장 (tall) — PB 구조
            const pf = prefix; // 같은 카테고리 복수 아이템 구분용
            if (modType === 'tall') {
              this.add(materials, `${pf}키큰장`, '측판', 'PB', T, D, H, 2, '1면(세로)', 'sakuri(15→3mm)');
              this.add(materials, `${pf}키큰장`, '천판', 'PB', T, W - T * 2, D - ASM.SAKURI_PANEL_D_MINUS, 1, '1면(전)');
              this.add(materials, `${pf}키큰장`, '지판', 'PB', T, W - T * 2, D - ASM.SAKURI_PANEL_D_MINUS, 1, '1면(전)');
              this.addBackPanel(materials, `${pf}키큰장`, W, H, true);
              this.add(materials, `${pf}키큰장`, '선반', 'PB', T, W - T * 2, D - ASM.SAKURI_SHELF_D_MINUS, 3, '1면(전)');
              const doorCount = mod.doorCount || 1;
              if (doorCount > 0) {
                const doorW = Math.floor(W / doorCount) - 4;
                this.add(materials, `${pf}키큰장`, '도어', 'MDF', 18, doorW, H + 20, doorCount, '4면', '', mod);
              }
            }
            // 홈카페장 (homecafe) - MDF 18T 전체 — 부재표는 규칙 파일(bom-homecafe-rules.js, fridge.md §11)
            else if (modType === 'homecafe') {
              this.addHomecafeParts(materials, `${pf}홈카페장`, mod, { W, H, D });
            }
            // 상부장 (upper) — PB 구조
            else if (modType === 'upper') {
              this.add(materials, `${pf}냉장고상부장`, '측판', 'PB', T, D, H, 2, '1면(세로)', 'sakuri(15→3mm)');
              this.add(materials, `${pf}냉장고상부장`, '천판', 'PB', T, W - T * 2, D - ASM.SAKURI_PANEL_D_MINUS, 1, '1면(전)');
              this.add(materials, `${pf}냉장고상부장`, '지판', 'PB', T, W - T * 2, D - ASM.SAKURI_PANEL_D_MINUS, 1, '1면(전)');
              this.addBackPanel(materials, `${pf}냉장고상부장`, W, H, true);
              // 2026-10-22 사장님: "냉장고장 몸통은 상부장 … 15T 이고 사쿠리 홈에 끼워서 보강목까지 붙는 형식", "냉장고 상부장에만 넣음"
              //   — 싱크 상부장과 같은 보강목 2장 (15T · 60 × W−2T, 홈 뒤 맨 뒤 위·아래). 키큰장·EL장은 없다.
              this.add(materials, `${pf}냉장고상부장`, '밴드(보강목)', 'PB', ASM.UPPER_BAND_T, W - T * 2, ASM.UPPER_BAND_W, 2, '2면(장)');
              const doorCount = mod.doorCount || 1;
              if (doorCount > 0) {
                const doorW = Math.floor(W / doorCount) - 4;
                this.add(materials, `${pf}냉장고상부장`, '도어', 'MDF', 18, doorW, H + 20, doorCount, '4면', '', mod);
              }
            }
            // 하부장 (lower) — PB 구조
            else if (modType === 'lower') {
              this.add(materials, `${pf}냉장고하부장`, '측판', 'PB', T, D, H, 2, '1면(세로)');
              this.add(materials, `${pf}냉장고하부장`, '천판', 'PB', T, W - T * 2, D, 1, '1면(전)');
              this.add(materials, `${pf}냉장고하부장`, '지판', 'PB', T, W - T * 2, D, 1, '1면(전)');
              this.addBackPanel(materials, `${pf}냉장고하부장`, W, H, false);
              const doorCount = mod.doorCount || 1;
              if (doorCount > 0) {
                const doorW = Math.floor(W / doorCount) - 4;
                this.add(materials, `${pf}냉장고하부장`, '도어', 'MDF', 18, doorW, H - 30, doorCount, '4면', '', mod);
              }
            }
            // EL장 (el) — PB 구조 (뒷판만)
            else if (modType === 'el') {
              this.addElParts(materials, `${pf}EL장`, { W, H, D }, T, '');
            }
          });
        }

        // ========================================
        // B3: 단순 상자 카테고리 자재 추출 — 신발장·화장대·수납장·창고장 (simple-categories.md §6)
        //
        // 싱크대 추출기(extractSink)의 상부장·하부장·키큰장 단·EP 뼈대를 그대로 따르되, 싱크대에만 있는 것은 뺀다:
        //   개수대(type sink)·쿡탑(type cook)·후드(type hood) 가지 — 이 워크스페이스는 만들지 않는다 (타입 선택은 isSink 만)
        //   상판 — 규칙 없음 [확인 필요] (하부 모듈 h 가 lowerH − topT − legH 라 상판 두께 자리는 비어 있다)
        //   코너 마감 — simple-categories.md §3 은 I자뿐이다
        // 다른 점은 카테고리 상수(rules)와 아래 셋뿐이다:
        //   깊이     mod.d → item.d → rules.defaultD (싱크는 550 고정 폴백)
        //   선반 수  mod.shelfCount 를 존중, 없으면 기본 규칙(bomSimpleShelfQtyOf — 신발장은 180~350 분배)
        //   서랍 상자 깊이가 550 이 아니므로 레일 길이(§4-2)로 환산 — 측판 = 레일 − 60, 밑판 = 측판 + 9 (싱크 D550: 440·449)
        // 부재표는 simple-categories.md §6.1~6.4, 빌린 규칙 목록은 §6.5.
        // ========================================
        extractSimpleBox(item, materials, prefix = '', rules) {
          const specs = item.specs || {};
          const T = this.thicknessFor(specs);
          const isWoodChannel = (specs.handle || '').includes('목찬넬');
          const chanNotch = bomChannelNotchOf(specs);   // 2026-12-09 대표님: C찬넬도 측판 따내기 (extractSink 와 같다)
          const legH = parseFloat(specs.sinkLegHeight) || 150;
          const overlap = parseFloat(specs.upperDoorOverlap) || 15;
          const topT = bomSimpleTopTOf(specs);
          // 띄움 시공 (2026-10-28 사장님 — 신발장): 바닥 줄이 floatH 만큼 떠 있다 — 다리발 대신 그 높이, 몸통은 상부장 짜임 (addSimpleSakuriBox)
          const floatH = AsmRules.floatHOf(specs);
          const baseH = floatH > 0 ? floatH : legH;
          // 2026-10-13 사장님 확정 — 도어·선반 기본값은 플래너와 같다 (비고는 "기본값으로 정했다"는 표시)
          const doorNote = `도어 수 미지정 → 한 장 최대 ${BOM_DOOR_W_MAX} (플래너와 같다)`;
          const sp = rules.shelfSpace || BOM_SHELF_SPACE_GENERAL;
          const shelfNote = `선반 수 미지정 → 상부 ${BOM_UPPER_SHELF_COUNT} · 그 밖 칸 간격 ${sp.min}~${sp.max} (플래너와 같다)`;
          const notes = { door: doorNote, shelf: shelfNote };

          dlog(`[SimpleBox:${rules.label}] 모듈:`, (item.modules || []).length);

          // ===== 상부장 모듈 — bom-protocol.md §3-1 상부장 (사쿠리) =====
          const upperModules = (item.modules || []).filter((m) => m.pos === 'upper');
          upperModules.forEach((mod, idx) => {
            this.beginModule(mod, idx, 'upper');
            const W = parseFloat(mod.w) || 600;
            const H = parseFloat(mod.h) || (parseFloat(specs.upperH) || 720) - overlap;
            const modD = bomSimpleDepthOf(mod, 'upper', item, rules);
            const door = bomSimpleDoorCountOf(mod, W);
            const name = mod.name || `${W}/${door.count}도어`;
            const modLabel = `${prefix}상부장-${name}`;
            // 하부장 위 수납장은 도어 내림이 목찬넬 5 · 그 밖 0 — 싱크와 같다 (2026-11-03 사장님 「모든 품목」, bomUpperOverlapOf)
            this.addSimpleSakuriBox(materials, modLabel, mod, W, H, modD, T, rules, bomUpperOverlapOf(mod, specs), notes);
          });

          // ===== 하부장 모듈 — bom-protocol.md §3-1 하부장 (사쿠리 없음) · 키큰장 단은 sink.md §5.1 =====
          const lowerModules = (item.modules || []).filter((m) => m.pos === 'lower');
          lowerModules.forEach((mod, idx) => {
            const tallTier = bomTallTierOf(mod);
            // 2026-12-07 대표님 「짧은 레일로 서랍을 넣어야함. 300레일이 최소임.」
            //   띄움 키큰장의 서랍 단(신발장 TT-LS · TL-S…)은 상부장 짜임 상자로 가면 서랍이 통째로 빠졌다 → 하부장 서랍 단 짜임 그대로, 좌대만 뺀다
            if (tallTier && floatH > 0 && bomTallDrawerTier(mod) && DrawerRules) {
              this.beginModule(mod, idx, 'tall');
              const from = materials.length;
              this.addTallTierParts(materials, prefix, mod, tallTier, specs, { floated: true });
              this.addMirrorRow(materials, from, mod);
              return;
            }
            if (tallTier && floatH > 0) {
              // 띄움 키큰장 — 상부장 짜임 몸통 (좌대 없음 · 몸통 높이는 브리지가 띄움 · 상몰딩을 뺀 값), 맨 위 단이면 상몰딩
              this.beginModule(mod, idx, 'tall');
              const W = parseFloat(mod.w) || 600;
              const tierLabel = BOM_TALL_TIER_LABEL[tallTier] || '';
              const modLabel = `${prefix}${mod.name || '키큰장'}${tierLabel ? `(${tierLabel})` : ''}`;
              const from = materials.length;
              this.tallDoorMergeNoticeOf(mod, specs, modLabel, `${prefix}${mod.name || '키큰장'}`);   // 2026-12-07 합친 도어 — 띄움 시공은 합치지 않는다 (까닭만 알린다)
              this.addSimpleSakuriBox(materials, modLabel, mod, W, parseFloat(mod.h) || 0, bomSimpleDepthOf(mod, 'lower', item, rules), T, rules, overlap, notes);
              if (tallTier === 'top' || tallTier === 'single') this.addTallMoldingPart(materials, modLabel, mod, W, specs);
              this.addMirrorRow(materials, from, mod);
              return;
            }
            if (tallTier) {
              this.beginModule(mod, idx, 'tall');
              // 선반 기본값만 카테고리 규칙으로 — addTallTierParts 는 shelfCount 가 없으면 1 (sink.md §5.1 통짜) 로 본다
              const shelf = bomSimpleShelfQtyOf(mod, rules);
              const tierMod = shelf.defaulted ? { ...mod, shelfCount: shelf.qty } : mod;
              const from = materials.length;
              this.addTallTierParts(materials, prefix, tierMod, tallTier, specs);
              this.addMirrorRow(materials, from, mod);
              return;
            }
            if (bomIsBenchModule(mod)) {
              // 신발장 벤치 — 몸통 없이 앉는 판 + 받침 (BOM_BENCH)
              this.beginModule(mod, idx, 'lower');
              const W = parseFloat(mod.w) || BOM_BENCH.W;
              this.addBenchParts(materials, `${prefix}벤치-${W}`, W, bomSimpleDepthOf(mod, 'lower', item, rules), floatH);
              return;
            }
            this.beginModule(mod, idx, 'lower');
            const W = parseFloat(mod.w) || 600;
            const H = parseFloat(mod.h) || (parseFloat(specs.lowerH) || 870) - topT - baseH;
            const modD = bomSimpleDepthOf(mod, 'lower', item, rules);
            const door = bomSimpleDoorCountOf(mod, W);
            const name = mod.name || `${W}/${door.count}도어`;
            const modLabel = `${prefix}하부장-${name}`;
            const isDrawer = !!mod.isDrawer;
            if (floatH > 0 && !isDrawer) {
              // 띄움 하부장 — 상부장 짜임 (사장님 "하부장도 사쿠리형으로"): 벽 고정 보강목 2 · 도어 아래로 내림, 목찬넬 따내기 없음
              this.addSimpleSakuriBox(materials, modLabel, mod, W, H, modD, T, rules, overlap, notes);
              return;
            }
            // 2026-10-22 사장님 카드 "싱크 규칙으로 통일": 서랍장은 전면·목찬넬·박스 모두 싱크 하부장 서랍 규칙 (drawerLayoutOf ·
            //   addDrawerModuleParts). 측판 비고(따내기)도 싱크처럼 레이아웃에서 나온다.
            const drawerLayout = isDrawer ? this.drawerLayoutOf(mod, H, T, bomFloatDrawerDropOf(mod, specs), specs) : null;
            if (drawerLayout && drawerLayout.warnings.length) dlog(`[Drawer] ${modLabel}: ${drawerLayout.warnings.join(' / ')}`);
            // 몸통 — 위 도어 + 아래 서랍은 두 몸통 (2026-10-25, addLowerCarcassRows)
            this.addLowerCarcassRows(materials, modLabel, W, H, T, modD, drawerLayout, chanNotch, floatH > 0 ? BOM_FLOAT_DRAWER_NOTE : '',
              false, false, isDrawer ? 0 : bomBraceCutOf(mod, W, modD, T), bomCabinetOnTop(mod) || undefined, !isDrawer && bomBraceOffOf(mod, W, T));
            // 서랍장은 선반이 없다 — 싱크 하부장 서랍 규칙 그대로 (2026-10-22 사장님 카드 "싱크 규칙으로 통일", extractSink 선반 조건).
            //   플래너 구조는 서랍 모듈에도 선반(shelves)을 남겨 shelfCount 가 실려 온다 — 서랍장 몸통에 선반 한 장이 더 나갔다
            const shelf = isDrawer ? { qty: 0, defaulted: false } : bomSimpleShelfQtyOf(mod, rules);
            this.addShelfRows(materials, modLabel, mod, W, H, T, modD, modD - T, shelf.qty, shelf.defaulted ? shelfNote : '');
            // 2026-10-29 세로칸막이 · 속서랍 (서랍장에는 없다) — 칸막이 깊이 = 지판 깊이 D
            if (!isDrawer) this.addInteriorRows(materials, modLabel, mod, W, H, T, modD, modD, chanNotch ? chanNotch.topH : 0);

            if (isDrawer) {
              // 서랍장 — 싱크 하부장 서랍 규칙 그대로 (bom-drawer-rules.js): 전면 합 = H, 목찬넬 ㄴ자(중간은 모듈 부재, 상단은 EP),
              //   박스는 존에 맞는 크기. 2026-10-22 사장님 카드 "싱크 규칙으로 통일" — 예전 옛 식(서랍도어 220 피치 · 1개면 250 ·
              //   남는 높이 아래 여닫이 · 목찬넬 120×W 한 장)은 전면 합이 몸통보다 50 짧아 자리를 정할 수 없었다.
              this.addDrawerModuleParts(materials, modLabel, mod, W, T, mod.doorCount || 0, drawerLayout, modD, isWoodChannel);
            } else if (door.count > 0) {
              const doorW = Math.floor(W / door.count) - 4;
              this.add(materials, modLabel, '도어', 'MDF', 18, doorW, H - 30, door.count, '4면', door.defaulted ? doorNote : '', mod);
            }
          });

          // ===== EP (마감재) — 싱크대 EP 준용 (상판·코너 마감 없음) =====
          const epLabel = `${prefix}EP`;
          const lineLowerModules = lowerModules.filter((m) => !bomTallTierOf(m) && !bomIsBenchModule(m));   // 벤치는 상판 · 줄 부재 밖
          const effectiveW = lineLowerModules.reduce((sum, m) => sum + (parseFloat(m.w) || 0), 0);
          const totalUpperW = upperModules.reduce((sum, m) => sum + (parseFloat(m.w) || 0), 0);
          const moldingH = bomItemMoldingHOf(specs);
          // 2026-10-26 사장님 확정 (신발장 · 수납장 — "상몰딩, 걸레받이, 목찬넬 조건 적용"): 싱크와 같은 조각 — 자리마다 모듈 경계에서
          //   최대 2400 · 최소 800 (linePlanOf 'simple' · linePiecesOf). 자리 = 벽마다 붙어 있는 모듈 (상부는 상부장, 하부는 키큰장 단 제외 하부장).
          //   빈 자리 · 키큰장을 건너 잇는 규칙(2026-10-26)은 싱크 상몰딩 것이라 여기는 붙은 것끼리다 — 길이 합은 예전 폭 합 그대로.
          const linePlan = (this._ctx && this._ctx.linePlan) || this.linePlanOf(item, 'simple');

          // 상몰딩 — 상부장이 있을 때만 (P1-2 와 같다). 키큰장 상부단 상몰딩은 그 단이 낸다.
          this.beginItemLevel('upper');
          if (moldingH >= 20 && totalUpperW > 0) this.addMoldingRows(materials, epLabel, linePlan.molding.places, moldingH, '');

          // 걸레받이·목찬넬 — 다리발 위 하부 라인 (키큰장 단은 좌대가 받치므로 뺀다). 하부장이 없으면 없다.
          //   띄움 시공이면 걸레받이 · 목찬넬 대신 가림판 · 좌우 마감재 — 바닥 줄 전체(키큰장 포함)가 떠 있다 (2026-10-28 사장님)
          this.beginItemLevel('lower');
          if (floatH > 0) {
            const floatPlaces = (linePlan.float && linePlan.float.places) || [];
            this.addFloatCovers(materials, epLabel, floatPlaces, floatH - ASM.KICK_H_MINUS);
            this.addFloatSideFinishes(materials, epLabel, floatPlaces, item, rules, floatH);
          } else {
            if (effectiveW > 0) this.addKickBoards(materials, epLabel, linePlan.lower.places, legH - 5);
            if (isWoodChannel && effectiveW > 0) this.addChannelRows(materials, epLabel, linePlan.channel.places);
          }

          // 상판 — 단순 상자 품목은 상판 규칙이 없어 내지 않았다 (§6.5). 2026-10-28 사장님: 화장대 기본 12T 인조대리석 · 신발장은 있을 때 18T MDF —
          //   품목 스펙에 상판 재질(topMaterial)이 있고 두께가 0 보다 클 때만 (예전 스펙엔 재질이 없다 → 예전과 같다).
          //   폭 = 하부 라인(키큰장 단 제외) + 하부 도면 마감재 (싱크와 같다), 깊이 = 몸통 + 앞 자리 (사장님 "380 = 몸통 + 앞 자리").
          //   2026-11-03 사장님: 위에 수납장이 올라간 하부장 칸은 상판이 없다 (bomCabinetOnTop — 싱크와 같다)
          const topLineW = lineLowerModules.filter((m) => !bomCabinetOnTop(m)).reduce((sum, m) => sum + (parseFloat(m.w) || 0) + bomBlindTopGapOf(m), 0);
          // 2026-12-09 대표님: 모듈마다 상판 — mod.top 이 있으면 장마다 한 행 (싱크와 같다 — bomTopPiecesOf). 품목에 상판이 없어도 재질 · 두께를 적은 모듈은 낸다
          const topPieces = bomTopPiecesOf(lineLowerModules, specs.drawnFinishes, { material: specs.topMaterial ? String(specs.topMaterial) : '', t: topT > 0 ? topT : 0 });
          if (topPieces) {
            if (topPieces.length) {
              const bodyD = Math.max(...lineLowerModules.map((m) => bomSimpleDepthOf(m, 'lower', item, rules)));
              const itemD = parseFloat(item && item.d);
              const topD = Number.isFinite(itemD) && itemD > bodyD + BOM_SIMPLE_TOP_FRONT ? itemD : bodyD + BOM_SIMPLE_TOP_FRONT;
              topPieces.forEach((r, k) => this.add(materials, `${prefix}상판`, '상판', r.material, r.t, r.w, topD, 1, '-',
                `${bomTopPieceNoteOf(r, k, topPieces.length)} · 깊이 ${topD}` + bomTopPieceWarnOf(r)));
            }
          } else if (specs.topMaterial && topT > 0 && topLineW > 0) {
            const topW = topLineW + (Array.isArray(specs.drawnFinishes) ? specs.drawnFinishes : [])
              .filter((f) => f && f.area === 'lower').reduce((s, f) => s + (Number(f.W) > 0 ? Number(f.W) : 0), 0);
            const bodyD = Math.max(...lineLowerModules.map((m) => bomSimpleDepthOf(m, 'lower', item, rules)));
            // 2026-12-04 대표님 앞선 맞춤 — 도어 앞면을 배치 앞선 − 10 에 맞추려 몸통을 10 씩 줄이면(planner-engine frontSeatOf) 몸통 + 앞 자리가
            //   배치 깊이보다 짧다. 상판은 배치 깊이(벽까지 — 2026-10-24 D3)라 품목 깊이(배치 공간 — 모듈 라이브러리 itemBaseOf)가 더 깊으면 그 값.
            const itemD = parseFloat(item && item.d);
            const topD = Number.isFinite(itemD) && itemD > bodyD + BOM_SIMPLE_TOP_FRONT ? itemD : bodyD + BOM_SIMPLE_TOP_FRONT;
            const topDNote = topD === bodyD + BOM_SIMPLE_TOP_FRONT ? `깊이 = 몸통 + 앞 자리 ${BOM_SIMPLE_TOP_FRONT}` : `깊이 = 배치 깊이 ${topD} (몸통 ${bodyD} — 앞선 맞춤 2026-12-04)`;
            const topMat = String(specs.topMaterial);
            const topTs = BOM_TOP_MATERIALS[topMat];
            const topOk = !!topTs && topTs.includes(topT);
            const topWarn = topOk ? '' : ` [확인 필요] ${topMat} 상판 두께 목록 ${topTs ? topTs.join(' · ') : '없음'} — 지정 값 ${topT}`;
            // 2026-11-05 사장님: 하부장 위 수납장 칸에서 끊기면 끊긴 자리마다 한 장 (싱크와 같다 — bomTopRunsOf)
            const topRuns = bomTopRunsOf(lineLowerModules, specs.drawnFinishes);
            if (topRuns && topRuns.length > 1) {
              topRuns.forEach((r, k) => this.add(materials, `${prefix}상판`, '상판', topMat, topT, r.w, topD, 1, '-',
                `하부 라인 ${k + 1}/${topRuns.length} 장 — 하부장 위 수납장 자리에서 끊김 (2026-11-05 사장님) · 도면 마감재 폭 포함 · ${topDNote}` + topWarn));
            } else {
              this.add(materials, `${prefix}상판`, '상판', topMat, topT, topRuns && topRuns.length ? topRuns[0].w : topW, topD, 1, '-',
                `하부 라인 한 장(도면 마감재 폭 포함) · ${topDNote} (2026-10-28 사장님)` + topWarn);
            }
          }

          // 좌·우 마감 — 2026-10-24 사장님 D9: 도면 마감재 그대로 (addDrawnFinishes). simple-categories.md §2 의 스펙 기본(Filler 60)은 발주에 쓰지 않는다.
          this.addDrawnFinishes(materials, epLabel, item);
        }

        // ========================================
        // 요약 계산
        // ========================================
        calculateSummary(materials) {
          const summary = {};
          materials.forEach((m) => {
            const key = `${m.material}_${m.thickness}`;
            if (!summary[key]) {
              summary[key] = { material: m.material, thickness: m.thickness, totalArea: 0, panelCount: 0 };
            }
            summary[key].totalArea += m.w * m.h * m.qty;
          });

          const panelArea = this.PANEL_W * this.PANEL_H;
          Object.values(summary).forEach((s) => {
            s.panelCount = Math.ceil(s.totalArea / panelArea);
          });

          return summary;
        }

        // ========================================
        // B1: 엣지밴딩 총길이(mm) — 두께별. { '1': Σ 전면 edgeLen×qty, '0.6': Σ 나머지 }.
        //   summary 안에 넣지 않는다: ai-design-report.js(:72, :2839)·워커 snapshots.js 가 summary 값을
        //   전부 `{material, thickness, totalArea, panelCount}` 로 순회해 표를 그리므로 다른 모양의 키가
        //   들어가면 깨진 행이 생긴다. extract() 결과의 형제 키 `edgeBanding` 으로 둔다 (add-only).
        // ========================================
        calculateEdgeBanding(materials) {
          const out = {};
          materials.forEach((m) => {
            const t = String(m.edgeT != null ? m.edgeT : bomEdgeThicknessOf(m.slot));
            const len = (Number(m.edgeLen) || 0) * (Number(m.qty) || 0);
            out[t] = (out[t] || 0) + len;
          });
          return out;
        }

        // ========================================
        // CSV 출력
        // ========================================
        toCSV(materials) {
          let csv = '모듈,부품,자재,두께,가로,세로,수량,엣지,비고\n';
          materials.forEach((m) => {
            csv += `${m.module},${m.part},${m.material},${m.thickness},${m.w},${m.h},${m.qty},${m.edge},${m.note || ''}\n`;
          });
          return csv;
        }

        // ========================================
        // CNC 출력
        // ========================================
        toCNC(materials) {
          let csv = '품목,자재,두께,가로,세로,수량,엣지L,엣지R,엣지T,엣지B\n';
          materials.forEach((m) => {
            let el = 0,
              er = 0,
              et = 0,
              eb = 0;
            if (m.edge === '4면') {
              el = er = et = eb = 1;
            } else if (m.edge === '3면') {
              // B1: 측판 3면 — 이 가지가 없어서 측판이 CNC 에 엣지 0,0,0,0 으로 나갔다 (골든 cncHead 2행).
              //   앞(L) + 위(T) + 아래(B). 뒤(R)는 벽·뒷판 쪽이라 안 붙인다. 1면(전)=L 인 이 표의 관례를 따른다.
              el = et = eb = 1;
            } else if (m.edge.includes('2면')) {
              if (m.w > m.h) {
                el = er = 1;
              } else {
                et = eb = 1;
              }
            } else if (m.edge.includes('1면')) {
              el = 1;
            }
            csv += `${m.part},${m.material},${m.thickness},${m.w},${m.h},${m.qty},${el},${er},${et},${eb}\n`;
          });
          return csv;
        }
      }

      // ============================================================
      // 부자재 추출 클래스 (Hardware Extractor) v1.0
      // ============================================================
      class HardwareExtractor {
        constructor() {
          this.hingeRules = { 900: 2, 1600: 3, 9999: 4 }; // 높이별 경첩 수
        }

        extract(designData) {
          const hardware = [];
          const items = designData.items || [];

          // 품목 라벨 생성 (MaterialExtractor와 동일 로직 — B3 단순 카테고리 라벨은 규칙표에서)
          const catNames = { sink: '싱크대', island: '아일랜드', door: '도어교체', custom: '비규격장', wardrobe: '붙박이장', fridge: '냉장고장' };
          const categoryTotals = {};
          const categoryCounts = {};
          items.forEach(item => {
            const cat = item.categoryId || item.category;
            categoryTotals[cat] = (categoryTotals[cat] || 0) + 1;
          });

          items.forEach((item, itemIdx) => {
            const category = item.categoryId || item.category;
            categoryCounts[category] = (categoryCounts[category] || 0) + 1;
            const prefix = categoryTotals[category] > 1 ? `#${categoryCounts[category]} ` : '';
            const simpleRules = BOM_SIMPLE_CATEGORY_RULES[category] || null;
            const catName = catNames[category] || (simpleRules && simpleRules.label) || category;
            const itemLabel = item.labelName || `${prefix}${catName}`;
            const beforeLen = hardware.length;
            this._itemIdx = itemIdx; // B4: 철물 행 moduleKey — 자재 행 partId 와 같은 품목 순번

            this.extractHinges(item, hardware);
            // 2026-10-20 카드 "도어만·싱크대 규칙": 도어교체는 도어 판 + 경첩만 — 레일·손잡이·다리발은 내지 않는다.
            if (category !== 'door') this.extractRest(item, hardware);

            // 새로 추가된 부자재에 품목 라벨 태깅
            for (let i = beforeLen; i < hardware.length; i++) {
              hardware[i].itemLabel = itemLabel;
            }
          });

          return {
            hardware,
            summary: this.calculateSummary(hardware),
            extractDate: new Date().toISOString(),
          };
        }

        /** 경첩 다음 철물 — 레일·옷봉·손잡이·다리발·브라켓·기타 (도어교체는 부르지 않는다). */
        extractRest(item, hardware) {
          this.extractRails(item, hardware);
          this.extractWardrobeRods(item, hardware);
          this.extractHandles(item, hardware);
          this.extractCChannelPieces(item, hardware);   // 2026-12-08 C찬넬 품목 — 목찬넬과 같은 자리 · 조각 (BOM_C_CHANNEL)
          this.extractLegs(item, hardware);
          this.extractBrackets(item, hardware);
          this.extractBenchSupports(item, hardware);
          this.extractOthers(item, hardware);
        }

        /**
         * C찬넬 조각 — 2026-12-08 대표님 「C찬넬도 같은 규칙 사용」 (BOM_C_CHANNEL).
         *   그 품목을 손잡이만 목찬넬로 바꿔 자재 추출기에 넣고, 목찬넬 전면 조각 행(목찬넬(전면) · 목찬넬(중간 전면))을 그대로 C찬넬 철물 행으로 옮긴다 —
         *   줄 조각 규칙 · 모듈 몫을 두 군데 적지 않는다 (목찬넬 규칙이 바뀌면 C찬넬도 같이 바뀐다). 지면 행(40)은 목찬넬 ㄴ자의 받침이라 옮기지 않는다.
         *   줄 조각은 자재 행과 같은 품목 단위 moduleKey (`<품목>-ep` — 플래너 server/bom.js lineLevel 이 줄 부재로 가르는 키), 모듈 몫은 그 모듈 moduleKey 와 module 이름으로.
         */
        extractCChannelPieces(item, hardware) {
          const specs = (item && item.specs) || {};
          if (bomChannelHandleOf(specs) !== 'c') return;
          const idx = this._itemIdx | 0;
          const color = bomCChannelColorOf(specs);   // 2026-12-09 대표님 — 줄 규격에 색 (BOM_C_CHANNEL_COLOR)
          const items = [];
          items[idx] = Object.assign({}, item, { specs: Object.assign({}, specs, { handle: BOM_C_CHANNEL.AS_WOOD }) });
          const rows = new MaterialExtractor().extract({ items }).materials || [];
          // 2026-12-09 대표님: 조각마다 마감캡 2 · 꺽쇠 2 — 조각 행과 같은 모듈 키로 묶어 (줄 조각 = 품목 -ep · 모듈 몫 = 그 모듈) 조각 뒤에 낸다
          const fits = [];
          // 조각 비고는 목찬넬 행에서 오므로 중간 따내기 크기를 C찬넬 것으로 (2026-12-09 — 목찬넬 90×40 → C찬넬 65×28)
          const woodN = DrawerRules ? DrawerRules.channelNotchOf('wood') : null;
          const cN = DrawerRules ? DrawerRules.channelNotchOf('c') : null;
          const pieceNote = (s) => (woodN && cN && cN.midH > 0
            ? String(s || '').split(`중간 따내기 ${woodN.midH}×${woodN.d}`).join(`중간 따내기 ${cN.midH}×${cN.d}`) : (s || ''));
          const fitOf = (tag, n) => {
            const k = `${tag.moduleKey || ''}|${tag.module || ''}`;
            let f = fits.find((x) => x.k === k);
            if (!f) { f = { k, tag, n: 0 }; fits.push(f); }
            f.n += n;
          };
          rows.filter((r) => r.part === '목찬넬(전면)' || r.part === '목찬넬(중간 전면)').forEach((r) => {
            const mid = r.part === '목찬넬(중간 전면)';
            const len = Math.round(parseFloat(r.h) || 0);
            const qty = Math.round(parseFloat(r.qty) || 0);
            if (!(len > 0) || !(qty > 0)) return;
            const key = String(r.moduleKey || '');
            const line = !key || /-ep$/.test(key);
            fitOf(line ? (key ? { moduleKey: key } : {}) : { module: r.module || '', moduleKey: key }, qty);
            hardware.push(Object.assign({
              category: BOM_C_CHANNEL.CATEGORY,
              item: mid ? BOM_C_CHANNEL.MID : BOM_C_CHANNEL.TOP,
              manufacturer: '-',
              spec: `${len}mm · ${color}`,
              qty,
              unit: 'EA',
              note: [line ? '' : r.module, pieceNote(r.note), BOM_C_CHANNEL.NOTE].filter(Boolean).join(' · '),
              cChannel: { len, kind: mid ? 'mid' : 'top', color },
            }, line ? (key ? { moduleKey: key } : {}) : { module: r.module || '', moduleKey: key }));
          });
          fits.forEach((f) => {
            [[BOM_C_CHANNEL.CAP, BOM_C_CHANNEL.CAP_PER_PIECE, BOM_C_CHANNEL.CAP_NOTE, 'cap'],
              [BOM_C_CHANNEL.BRACKET, BOM_C_CHANNEL.BRACKET_PER_PIECE, BOM_C_CHANNEL.BRACKET_NOTE, 'bracket']].forEach(([item, per, note, kind]) => {
              hardware.push(Object.assign({
                category: BOM_C_CHANNEL.CATEGORY,
                item,
                manufacturer: '-',
                spec: color,
                qty: f.n * per,
                unit: 'EA',
                note: [f.tag.module || '', note].filter(Boolean).join(' · '),
                cChannelFit: { kind, pieces: f.n, per },
              }, f.tag));
            });
          });
        }

        /**
         * 신발장 벤치 받침 — 띄움 시공이면 철제 각파이프 30 (2026-10-29 사장님 "띄움이면 철제 30T 각파이프"), 벤치마다 2 (양쪽 — 키큰장 옆면 · 벽).
         *   길이 = 목대와 같은 몸통 깊이. 띄움이 아니면 받침은 목대(PB 판 — 자재 행)라 철물이 없다.
         */
        extractBenchSupports(item, hardware) {
          if (!(AsmRules.floatHOf((item && item.specs) || {}) > 0)) return;
          const rules = BOM_SIMPLE_CATEGORY_RULES[item.categoryId || item.category] || {};
          (item.modules || []).filter(bomIsBenchModule).forEach((mod) => {
            const len = bomSimpleDepthOf(mod, 'lower', item, rules);
            hardware.push(Object.assign({
              category: '벤치 받침',
              item: `철제 각파이프 ${BOM_BENCH.PIPE}`,
              manufacturer: '-',
              spec: `${BOM_BENCH.PIPE}×${BOM_BENCH.PIPE} · 길이 ${len}mm`,
              qty: 2,
              unit: 'EA',
              note: '벤치 앉는 판 받침 — 양쪽 (키큰장 옆면 · 벽), 띄움 시공 (2026-10-29 사장님)',
            }, this.moduleTagOf(mod)));
          });
        }

        /**
         * 경첩 품번 — 2026-10-13 거래명세서 확인 (hardware.md §1 default_type · overlay_inset).
         *   실제로 사는 경첩은 H052W 105° 저압(슬라이드온) 하나뿐이고, 품번은 **몸통 두께**로 갈린다:
         *   15T 몸통 → H052W-5 (200개 단위로 다섯 번), 18T 몸통 → H052W-3. 인셋·반덮방 경첩은 산 적이 없다.
         */
        hingeModelOf(specs) {
          const t = parseFloat((specs || {}).bodyThickness);
          return Number.isFinite(t) && t >= 18 ? 'H052W-3' : 'H052W-5';
        }

        /**
         * 여닫이가 아닌 도어 — 경첩 대신 제 철물을 낸다 (hardware.md §1 el_lift_up · sliding_door, 2026-10-13 확정).
         *   리프트업  가변철물 1 SET/도어 — 명세서의 가변철물 小(23KG) 는 도어 폭 450~600 용이라 그 밖이면 비고에 남긴다
         *   슬라이딩  SDR-2 상·하레일 2500 1조/모듈 + 상부속·하부속 도어당 2개씩 (명세서 #089 #110)
         * 냉장고장 모듈의 doorType 값 (data-constants.js EL_DOOR_TYPES 'liftup'·'sliding', fridge.md §7 의 옛 표기 'lift'·'slide').
         * 플랩은 flapHardwareOf (경첩 + 가스쇼바), 포켓은 철물이 정해지지 않아 예전처럼 경첩으로 센다.
         */
        nonSwingHardwareOf(mod, doorCount) {
          const type = mod.doorType;
          const label = mod.name || mod.type;
          const doorW = (parseFloat(mod.w) || 0) / Math.max(1, doorCount);
          if (type === 'liftup' || type === 'lift') {
            const fits = doorW >= 450 && doorW <= 600;
            return [{
              category: '리프트업',
              item: '리프트업도어 가변철물 小(23KG)',
              manufacturer: '',
              spec: '폭 450~600',
              qty: doorCount,
              unit: 'SET',
              note: fits ? label : `${label} · 도어 폭 ${Math.round(doorW)} — 450~600 밖 [확인 필요]`,
              ...this.moduleTagOf(mod),
            }];
          }
          // 2026-10-27 사장님: 양념망장 풀아웃 — 경첩 대신 양념망 철물 1 SET. 품명 · 규격은 정해지지 않았다 [확인 필요]
          if (type === 'pullout' && FixtureRules) {
            const hw = FixtureRules.FIXTURE_CABINET_RULES.SPICE.HARDWARE;
            return [{
              category: hw.category, item: hw.item, manufacturer: '', spec: `폭 ${Math.round(parseFloat(mod.w) || 0)}`,
              qty: hw.qty, unit: hw.unit, note: `${label} · [확인 필요] 양념망 품명 · 규격 미정`, ...this.moduleTagOf(mod),
            }];
          }
          if (type === 'sliding' || type === 'slide') {
            const tag = this.moduleTagOf(mod);
            return [
              { category: '슬라이딩', item: 'SDR-2 상·하레일', manufacturer: '', spec: '2500mm', qty: 1, unit: '조', note: label, ...tag },
              { category: '슬라이딩', item: 'SDR-2 상부속', manufacturer: '', spec: '-', qty: doorCount * 2, unit: 'EA', note: label, ...tag },
              { category: '슬라이딩', item: 'SDR-2 하부속', manufacturer: '', spec: '-', qty: doorCount * 2, unit: 'EA', note: label, ...tag },
            ];
          }
          return null;
        }

        /**
         * 플랩(위로 여는 도어) 철물 — 2026-10-13 사장님 결정 (hardware.md §1 flap).
         *   경첩   천판 쪽에 달린다 → 개수·보링을 도어 **폭** 변으로 센다 (≤900 → 2구 · 끝 110). 품번은 여닫이와 같다.
         *          그래서 도어 최대폭 600 을 넘는 냉장고 자리 위장(615 → 도어 611)도 한 장이 된다.
         *   쇼바   도어당 양쪽 1개씩 2개. 규격은 도어 무게로 자동 — MDF 18T × 밀도 750kg/m³,
         *          쪽당 규격 ≥ 도어 무게인 것 중 가장 약한 것. 규격은 산 것만 (명세서 1·5·7·9kg).
         *          9kg 으로도 모자라면 9kg 을 내고 비고에 [확인 필요].
         * 도어 폭은 자재 행과 같은 식 — mod.doorW 가 있으면 그것, 없으면 floor(W / 도어 수) − 4.
         */
        flapHardwareOf(mod, doorCount, doorH, specs) {
          const label = mod.name || mod.type;
          const doorW = parseFloat(mod.doorW) || (Math.floor((parseFloat(mod.w) || 0) / Math.max(1, doorCount)) - 4);
          const hinges = this.getHingeCount(doorW);
          const boring = this.getBoringPositions(doorW);
          const strut = bomGasStrutFor(doorW, doorH);
          return [
            {
              category: '경첩',
              item: `문주 ${this.hingeModelOf(specs)} 105도 저압 경첩`,
              manufacturer: '문주',
              spec: `${hinges}구`,
              qty: hinges * doorCount,
              unit: 'EA',
              note: `${label} 플랩 — 천판 쪽, 도어 폭 ${doorW} 변 (보링: ${boring.join(', ')})`,
              ...this.moduleTagOf(mod),
              boring: boring.slice(),
              boringSide: 'top', // 플랩 — 보링이 도어 **폭** 변(천판 쪽)을 따라간다
            },
            {
              category: '가스쇼바',
              item: `가스쇼바 ${strut.kg}kg`,
              manufacturer: '',
              spec: strut.model,
              qty: BOM_GAS_STRUT_PER_DOOR * doorCount,
              unit: 'EA',
              note: `${label} 플랩 ${doorW}×${Math.round(doorH)} ≈ ${strut.weight.toFixed(1)}kg`
                + (strut.over ? ` — ${strut.kg}kg 로도 모자람 [확인 필요]` : ''),
              ...this.moduleTagOf(mod),
            },
          ];
        }

        /**
         * B4 (2026-10-13): 철물 행의 모듈 표시 — 이름(`module`)과 키(`moduleKey`).
         *   moduleKey 는 자재 행의 moduleKey(= partId 의 `${itemIdx}-${moduleId}`)와 같은 규칙이다. 모듈 id 가 없으면
         *   자재 쪽 폴백(`${pos}-${idx}`)을 여기서 똑같이 만들 수 없어 키를 싣지 않는다 — 작업지시서는 이름으로 맞춘다.
         */
        moduleTagOf(mod) {
          const tag = { module: (mod && (mod.name || mod.type)) || '' };
          if (mod && mod.id !== undefined && mod.id !== null && String(mod.id) !== '') {
            tag.moduleKey = `${this._itemIdx | 0}-${mod.id}`;
          }
          return tag;
        }

        // 경첩 수 계산 — bom-protocol.md §4-1 · ACTIVE_RULES.md §9.1: ≤900 → 2구, 901~1600 → 3구, 1601+ → 4구.
        //   문턱은 **재단 도어 높이**(자재 행의 h) 기준이다 — 몸통 H 가 아니다.
        getHingeCount(doorH) {
          if (doorH <= 900) return 2;
          if (doorH <= 1600) return 3;
          return 4;
        }

        /** 개수가 정해진 경첩의 보링 — 끝 110, 가운데는 균등 분배 (폭 +1 로 개수가 늘어난 도어용). */
        boringFor(len, count) {
          // 2026-12-08 대표님: 4구 [110, A, H − A, H − 110] · 5구 [110, A, H/2, H − A, H − 110] (A 700, 맞지 않으면 예전 셈) — 판을 보지 않은 자리.
          //   2 · 3구는 예전 식 그대로. 판을 피하는 자리는 bomHingeBoringOf(len, count, panels) (extractHinges)
          return bomHingeBoringOf(len, count, []).boring;
        }

        // 보링 위치 계산
        getBoringPositions(doorH) {
          const count = this.getHingeCount(doorH);
          if (count === 2) return [110, doorH - 110];
          if (count === 3) return [110, Math.round(doorH / 2), doorH - 110];
          return [110, Math.round(doorH / 3), Math.round((doorH * 2) / 3), doorH - 110];
        }

        // 경첩 추출
        extractHinges(item, hardware) {
          const specs = item.specs || {};
          // B3: 단순 카테고리는 도어 수·높이를 자재 행(extractSimpleBox)과 같은 식으로 센다 — doorCount 가 없는 모듈(round(W/450))과
          //   서랍장 아래 여닫이 도어가 자재 행엔 있는데 경첩엔 없던 어긋남을 막는다. 키큰장 단은 아래 공통 경로(bomTallTierDoorH).
          const simpleRules = BOM_SIMPLE_CATEGORY_RULES[item.categoryId || item.category];
          (item.modules || []).forEach((mod) => {
            // 2026-10-18: 서랍장 전면은 마이다 — 보링 없음 (bomIsMaidaModule)
            if (bomIsMaidaModule(mod)) return;
            // 2026-12-07 합친 도어 (키큰장 단) — 합쳐진 위 단은 도어가 없어 경첩도 없다. 합친 도어를 낸 단은 아래에서 그 높이로 센다
            const merge = mod.pos === 'lower' ? bomTallDoorMergeOf(mod, specs) : null;
            if (merge && merge.merged && merge.role === 'none') return;
            let doorCount = mod.doorCount || 0;
            let simpleDoorH = null;
            // 2026-10-20: 밥솥장 — 도어 수·높이는 자재 행과 같은 규칙 파일 doorOf (카테고리 규칙을 타지 않는다)
            const riceDoor = (RiceRules && RiceRules.isRiceCabinet(mod))
              ? (RiceRules.doorOf({ W: mod.w, H: mod.h }, mod.doorType || 'none') || { qty: 0 }) : null;
            if (riceDoor) doorCount = riceDoor.qty;
            // 2026-10-20: 플래너 홈카페장 모듈 타입 — 자재 행과 같은 규칙 파일 doorOf (H + 20, 수 없으면 1)
            //   2026-10-29: 도어 없는 홈카페장(homecafeOpen)은 경첩도 없다 — 도어 0
            const hcDoor = (!riceDoor && HomecafeRules && String(mod.moduleKind || '') === HomecafeRules.RULES.KIND)
              ? (HomecafeRules.doorOf({ W: mod.w, H: mod.h }, mod.doorCount, { open: !!mod.homecafeOpen, onTop: bomStackBoxOf(mod) }) || { qty: 0, h: 0 }) : null;
            // B4: 붙박이장 통 · 냉장고장 모듈은 자재 도어 행과 같은 수·높이
            const wardrobeDoor = riceDoor ? null
              : hcDoor ? { count: hcDoor.qty, h: hcDoor.h }
              : (bomWardrobeDoorOf(item, mod) || bomFridgeDoorOf(item, mod));
            if (wardrobeDoor) doorCount = wardrobeDoor.count;
            if (!riceDoor && !hcDoor && simpleRules && (mod.pos === 'upper' || mod.pos === 'lower')) {
              const d = bomSimpleHingeDoorsOf(mod, specs);
              doorCount = d.count;
              simpleDoorH = d.doorH;
            }
            if (doorCount === 0) return;

            const special = this.nonSwingHardwareOf(mod, doorCount);
            if (special) { special.forEach((row) => hardware.push(row)); return; }

            // 도어 높이 = 자재 행이 낸 재단 도어 높이와 같아야 한다 (bom-protocol.md §4-1).
            //   상부   H + 내림(overlap)
            //   하부   H − 30 (목찬넬 틈)
            //   키큰장 단(싱크 하부 라인 `type:'tall'`, sink.md §5.1)  bomTallTierDoorH — 찬넬(목찬넬 · C찬넬) 바닥 단 H−30 / 푸쉬 단 H−4.
            //          예전엔 `pos lower → H−30` 으로 떨어져 푸쉬 단(H−4)의 경첩 수·보링이 자재 행과 어긋났다
            //          (몸통 H 905~930 · 1605~1630 구간에서 도어마다 경첩 한 개가 빠진다).
            //   그 밖(붙박이·냉장고장 — pos 없음)  H 그대로 (예전과 같다)
            let doorH;
            const upperOverlap = parseFloat(specs.upperDoorOverlap) || 15;
            const tallTier = mod.pos === 'lower' ? bomTallTierOf(mod) : null;
            if (tallTier) doorH = bomTallTierDoorH(mod, tallTier, specs);
            else if (mod.pos === 'upper') doorH = (mod.h || specs.upperH - upperOverlap) + bomUpperOverlapOf(mod, specs);   // 2026-11-03 하부장 위 수납장 내림 (5 · 0)
            else if (mod.pos === 'lower') doorH = (mod.h || (specs.lowerH || 870) - (parseFloat(specs.topThickness) || 12) - (parseFloat(specs.sinkLegHeight) || 150)) - 30;
            else doorH = mod.h || 700;
            if (simpleDoorH !== null) doorH = simpleDoorH; // B3 서랍장 여닫이 도어 — 자재 행의 hingeDoorH
            // 2026-11-05: 위 서랍 + 아래 도어 — 도어 = 레이아웃 아래 전면 (자재 행과 같다)
            const drawerTopH = bomDrawerTopDoorH(mod, specs);
            if (drawerTopH != null) doorH = drawerTopH;
            if (riceDoor) doorH = riceDoor.h;
            if (wardrobeDoor) doorH = wardrobeDoor.h;
            if (merge && merge.merged) doorH = merge.doorH;   // 합친 도어 — 경첩 수 · 보링은 기존 규칙을 합친 높이로 (위치 규칙은 따로 정하지 않았다)
            // 2026-12-07 붙박이장 나눈 도어 — 도어 행이 둘(아래 · 위)이라 경첩 행도 도어 높이마다 (doorSeq 0 아래 · 1 위 — 조립 명세가 그 도어에 잇는다)
            const wSplit = (!riceDoor && !hcDoor) ? bomWardrobeDoorSplitOf(item, mod) : null;
            const doorHs = wSplit && wSplit.split ? [wSplit.lowerH, wSplit.upperH] : [doorH];

            // 2026-10-13: 위로 여는 도어(플랩) — 경첩이 천판 쪽에 달려 도어 **폭** 변을 따라 보링하고 가스쇼바 2 가 붙는다
            if (mod.doorOpen === 'up' || mod.doorType === 'flap') {
              this.flapHardwareOf(mod, doorCount, doorH, specs).forEach((row) => hardware.push(row));
              return;
            }

            // 2026-12-08 경첩 자리 — 도어 뒤 고정 판 (도어 위 끝 기준). 엔진이 아는 판만 — 합친 도어(단 이음 + 구조 선반) ·
            //   붙박이장 통(통 배치) · 그 밖은 구조 선반 자리(mod.shelfYs). 밥솥장 · 홈카페장 · 위 서랍 + 아래 도어 · 자리를 모르는 도어는 판을 보지 않는다.
            const wrDoor = (!riceDoor && !hcDoor) ? bomWardrobeDoorOf(item, mod) : null;
            const hingePanelsOf = (dH, seq) => {
              if (merge && merge.merged) return bomMergedDoorPanelsOf(mod, specs, merge);
              if (wrDoor) {
                const wp = bomWardrobePanelsOf(item, mod);
                const top = doorHs.length > 1 && seq === 0 ? wp.lowerH - WR_DEFAULTS.DOOR_SPLIT_GAP / 2 : wp.bodyH + wp.extra;
                return bomPanelsFromTop(wp.body, top);
              }
              if (riceDoor || hcDoor || drawerTopH != null || !Array.isArray(mod.shelfYs) || !mod.shelfYs.length) return [];
              const y0 = bomDoorY0Of(mod.pos, parseFloat(mod.h) || 0, dH);
              return y0 == null ? [] : bomPanelsFromTop(bomShelfPanels(mod.shelfYs, bomBodyTOf(specs), 0), y0 + dH);
            };

            // 2026-10-13 사장님: 여닫이 도어 폭이 600 을 넘으면 경첩 1개 더 (보링 끝 110 은 그대로 — 가운데를 균등 분배)
            const swingDoorW = parseFloat(mod.doorW) || (Math.floor((parseFloat(mod.w) || 0) / Math.max(1, doorCount)) - 4);
            doorHs.forEach((doorH, seq) => {
            const hingesPerDoor = this.getHingeCount(doorH) + (swingDoorW > BOM_HINGE_WIDE_DOOR_W ? 1 : 0);
            // 2026-12-08 대표님: 안쪽 경첩 위 · 아래 같은 치수 + 도어 뒤 고정 판(단 이음 · 선반 · 칸막이)을 피한다 (bomHingeBoringOf)
            const place = bomHingeBoringOf(doorH, hingesPerDoor, hingePanelsOf(doorH, seq));
            const boring = place.boring;
            // 끝 110 규칙은 짧은 도어에서 컵 간격이 무너진다 (서랍 위 244 도어 → 110 · 134). 값은 규칙대로 두고 알린다.
            const gap = boring.length >= 2 ? Math.min(...boring.slice(1).map((v, i) => v - boring[i])) : Infinity;
            const shortNote = gap < BOM_HINGE_MIN_GAP ? ` [확인 필요] 도어 H ${Math.round(doorH)} — 컵 간격 ${gap}` : '';
            // 못 피한 겹침만 적는다 — 합친 도어는 「단 이음 자리 경첩 확인」 글로 (다 피했으면 적지 않는다)
            const mergeNote = !place.hits.length ? ''
              : merge && merge.merged ? ` · ${BOM_DOOR_MERGE_CHECK} — 겹침 ${bomHingeHitText(place.hits)}` : ` · [확인 필요] 경첩 겹침 — ${bomHingeHitText(place.hits)}`;
            const splitNote = doorHs.length > 1 ? (seq === 0 ? ' · 나눈 도어 — 아래 도어' : ' · 나눈 도어 — 위 도어') : '';

            hardware.push({
              category: '경첩',
              item: `문주 ${this.hingeModelOf(specs)} 105도 저압 경첩`,
              manufacturer: '문주',
              spec: `${hingesPerDoor}구`,
              qty: hingesPerDoor * doorCount,
              unit: 'EA',
              note: `${mod.name || mod.type} (보링: ${boring.join(', ')})${shortNote}${bomGlassDoorOf(mod) ? ` ${BOM_GLASS_DOOR.HINGE_NOTE}` : ''}${mergeNote}${splitNote}`,
              // B4: 구조화 — 작업지시서가 비고 글자를 파싱하지 않아도 된다 (도어 상단 기준 mm)
              ...this.moduleTagOf(mod),
              boring: boring.slice(),
              ...(doorHs.length > 1 ? { doorSeq: seq } : {}),
            });
            });
          });
        }

        /**
         * 옷봉 — 2026-09-17 새로 낸다.
         *
         * 그때까지 옷봉은 **도면에만** 있었다. 자재·철물 어디에도 없어 발주 목록에서 통째로 빠졌고,
         * 붙박이장에서 그건 빠뜨리면 안 되는 물건이다. 규격은 사장님 확정 — 크롬 25파이 + 원형소켓 2EA,
         * 길이는 칸 내경 폭 − 5 (양쪽 소켓 자리).
         *
         * 칸 구조(mod.wardrobe)가 있으면 규칙 파일이 칸마다 낸다 — 반 분할 통은 봉이 둘, 길이도 반이다.
         * 없는 옛 설계는 통 하나를 한 칸으로 보고 옛 필드로 개수만 센다:
         *   긴옷(long)은 옷봉 1개 자동(ui-workspace 의 "옷봉 1개 자동 설치"), 나머지는 상·하 옷봉 수의 합.
         */
        extractWardrobeRods(item, hardware) {
          const category = item.categoryId || item.category;
          if (category !== 'wardrobe' || !WardrobeRules) return;
          const R = WardrobeRules.WARDROBE_RULES;
          const specs = item.specs || {};
          const bodyT = parseFloat(specs.bodyThickness);
          const T = Number.isFinite(bodyT) && bodyT > 0 ? bodyT : R.PANEL_T;
          const lengths = [];
          (item.modules || []).forEach((mod) => {
            if (mod.pos !== 'wardrobe' && mod.pos !== 'tall') return;
            const W = parseFloat(mod.w) || R.SAMPLE_CELL_W;
            const block = WardrobeRules.normalizeBlock(mod.wardrobe || null);
            if (block.preset || block.cells) {
              const L = WardrobeRules.layoutWardrobeModule({
                W, T, D: parseFloat(mod.d) || parseFloat(item.d) || R.DEFAULT_D,
                totalH: parseFloat(item.h) || R.DEFAULT_H,
                pedestalH: parseFloat(specs.wardrobePedestal),
                moldingH: parseFloat(specs.wardrobeMoldingH),
                // 서랍 종류도 판재와 같게 — 빠지면 프리셋 기본(짧은옷 2단은 외부)으로 셈해 속서랍 통의 옷봉 걸 공간(ROD_MIN_HANG)이 어긋난다
                preset: block.preset, cells: block.cells, drawers: block.drawers, externalDrawer: block.externalDrawer,
                cellShelves: block.cellShelves, cellSplits: block.cellSplits,
                cellShelfYs: block.cellShelfYs, cellRods: block.cellRods,   // 2026-10-31 선반 자리 · 사람이 뺀 옷봉도 판재와 같게
                doorCount: mod.doorCount, hingeSide: mod.hingeSide,   // 2026-11-01 내부 서랍 몰딩은 경첩 쪽만 — 판재와 같게
              });
              (L.rods || []).forEach((r) => lengths.push(r.length));
              return;
            }
            const modType = mod.moduleType || 'long';
            const n = modType === 'long'
              ? 1
              : (parseInt(mod.rodCountUpper, 10) || 0) + (parseInt(mod.rodCountLower, 10) || 0);
            for (let i = 0; i < n; i++) lengths.push(WardrobeRules.rodLengthFor(W - 2 * T));
          });
          WardrobeRules.rodHardwareFor(lengths).forEach((row) => hardware.push({
            category: '옷봉',
            item: row.name,
            manufacturer: '',
            spec: row.spec,
            qty: row.qty,
            unit: row.unit,
            note: row.note,
          }));
        }

        // 레일 추출
        extractRails(item, hardware) {
          const category = item.categoryId || item.category;
          // 2026-10-29 사장님 (간편 플래너 속서랍 — bom-interior-rules.js): 일반 장 속서랍은 붙박이장 속서랍과 같은 언더레일 —
          //   길이는 여유 30 기준 (innerRailLengthFor, 박스 측판과 같은 값), 단수만큼. 품목과 무관하게 먼저 센다.
          if (InteriorRules) {
            const sp = item.specs || {};
            const bodyT = parseFloat(sp.bodyThickness);
            const T = Number.isFinite(bodyT) && bodyT > 0 ? bodyT : InteriorRules.INTERIOR_RULES.PANEL_T;
            (item.modules || []).forEach((mod) => {
              const L = bomInnerZoneOf(mod, parseFloat(mod.w) || 0, parseFloat(mod.d) || 0, T);
              if (!L || !L.boxes.length) return;
              hardware.push({
                category: '레일',
                ...DrawerRules.railHardwareOf('under'),
                spec: `${L.boxes[0].railLength}mm`,
                qty: L.boxes.length,
                unit: 'SET',
                note: `${mod.name || mod.type} 속서랍`,
                ...this.moduleTagOf(mod),
              });
            });
          }
          // 2026-10-25 사장님: 밥솥장 슬라이딩 선반 — 문주 언더레일 1 SET (모듈 타입이라 카테고리와 무관)
          if (RiceRules) {
            (item.modules || []).filter((m) => RiceRules.isRiceCabinet(m)).forEach((mod) => {
              hardware.push({
                category: '레일',
                ...DrawerRules.railHardwareOf('under'),
                spec: `${bomRiceRailLengthOf(mod)}mm`,
                qty: 1,
                unit: 'SET',
                note: `${mod.name || '밥솥장'} 슬라이딩 선반`,
                ...this.moduleTagOf(mod),
              });
            });
          }

          // 붙박이장: 모듈별 drawerCount 기준
          if (category === 'wardrobe') {
            (item.modules || []).forEach((mod) => {
              const drawerCount = mod.drawerCount || 0;
              if (drawerCount <= 0) return;
              // 2026-10-20 사장님 카드 "싱크 규칙": 외부 서랍은 깊이 − 50 이하 최대 규격 (railLengthFor, 깊이 600 → 500). 내부 서랍은 그대로 450.
              //   박스 측판과 같은 값 (drawerBoxDims.railLength — 깊이가 모자라면 가장 짧은 규격).
              const extRail = mod.isExternalDrawer
                ? DrawerRules.drawerBoxDims({ W: parseFloat(mod.w) || 900, D: parseFloat(mod.d) || parseFloat(item.d) || WR_DEFAULTS.DEFAULT_D, rail: 'under' }).railLength
                : null;
              hardware.push({
                category: '레일',
                ...DrawerRules.railHardwareOf('under'),
                spec: `${extRail || 450}mm`,
                qty: drawerCount,
                unit: 'SET',
                note: mod.name || mod.type,
                ...this.moduleTagOf(mod),
              });
            });
            return;
          }

          // B3: 단순 카테고리 — 자재 행(extractSimpleBox)과 같은 깊이 폴백으로 레일 길이를 정하고, 서랍 **개수**만큼 센다.
          //   (아래 기타 경로는 모듈당 1 SET 로 과소 — 싱크는 골든에 묶여 있어 그대로 두고(계획 B2), 새 카테고리만 맞춘다)
          const simpleRules = BOM_SIMPLE_CATEGORY_RULES[category];
          if (simpleRules) {
            (item.modules || []).forEach((mod) => {
              // 2026-10-24: 키큰장 맨 아래 단 서랍은 센다 (bomTallDrawerTier — 자재 행이 박스를 낸다). 다른 단은 서랍이 없다
              if (!mod.isDrawer || mod.pos !== 'lower' || (bomTallTierOf(mod) && !bomTallDrawerTier(mod))) return;
              const depth = bomSimpleDepthOf(mod, 'lower', item, simpleRules);
              // 2026-11-21 사장님 「기본을 문주로 다 맞추고」 — 예전 「소프트클로즈 서랍레일」 블룸
              const sk = DrawerRules.railKeyOf((mod.drawer && mod.drawer.railItem && mod.drawer.railItem.type) || (mod.drawer && mod.drawer.rail) || mod.drawerRail);
              hardware.push({
                category: '레일',
                ...DrawerRules.railHardwareOf(sk, mod.drawer && mod.drawer.railItem),
                spec: `${bomSimpleRailLenOf(depth)}mm`,
                qty: mod.drawerCount || 1,
                unit: 'SET',
                note: mod.name || mod.type,
                ...this.moduleTagOf(mod),
                railType: sk,
              });
            });
            return;
          }

          // 기타 카테고리 — 2026-09-15: 레일은 단수만큼, 종류는 mod.drawer.rail (댐핑 언더레일 기본 · 댐핑 볼레일)
          (item.modules || []).forEach((mod) => {
            if (!mod.isDrawer) return;
            // 2026-10-24: 키큰장 단은 맨 아래 단 서랍만 (bomTallDrawerTier — 자재 행이 박스를 내는 단). 중간 · 상부 단 서랍은 규칙이 없어 박스도 레일도 없다
            if (bomTallTierOf(mod) && !bomTallDrawerTier(mod)) return;
            const depth = mod.d || 550;
            // 2026-09-15: 레일 길이 = 규격(250~500) 중 깊이 − 50 이하의 최대 (bom-drawer-rules.js railLengthFor)
            const R = DrawerRules ? DrawerRules.DRAWER_RULES : null;
            const railItem = (mod.drawer && mod.drawer.railItem) || null;
            const railKey = DrawerRules.railKeyOf((railItem && railItem.type) || (mod.drawer && mod.drawer.rail) || mod.drawerRail);
            let railLength = DrawerRules ? DrawerRules.railLengthFor(depth) : null;
            if (railLength === null) railLength = R ? R.RAIL_LENGTHS[0] : 250;
            const maxN = R ? R.MAX_COUNT : 4;
            const qty = Math.min(maxN, Math.max(1, parseInt(mod.drawerCount, 10) || 1));
            // 2026-10-26 사장님 (가스대): 칸마다 레일 · 속서랍 — 레일 종류마다 한 행 (bom-drawer-rules frontSpecs 와 같은 칸)
            const specs = mod.drawer && Array.isArray(mod.drawer.fronts) && mod.drawer.fronts.length ? mod.drawer.fronts : null;
            if (specs && DrawerRules) {
              const counts = {};
              const put = (k) => { counts[k] = (counts[k] || 0) + 1; };
              for (let i = 0; i < qty; i++) {
                const s = specs[i] || {};
                if (s.inner) put(DrawerRules.railKeyOf(s.inner.rail));
                put(s.rail ? DrawerRules.railKeyOf(s.rail) : railKey);
              }
              Object.keys(counts).forEach((k) => {
                hardware.push({
                  category: '레일',
                  ...DrawerRules.railHardwareOf(k, railItem),
                  spec: `${railLength}mm`,
                  qty: counts[k],
                  unit: 'SET',
                  note: `${mod.name || mod.type}${k === 'ball' ? ` · 두께 ${R.RAIL_CLEARANCE.ball.thickness}` : ''}`,
                  ...this.moduleTagOf(mod),
                  railType: k,
                });
              });
              return;
            }

            hardware.push({
              category: '레일',
              ...DrawerRules.railHardwareOf(railKey, railItem),
              spec: `${railLength}mm`,
              qty,
              unit: 'SET',
              note: `${mod.name || mod.type}${railKey === 'ball' && R ? ` · 두께 ${R.RAIL_CLEARANCE.ball.thickness}` : ''}`,
              ...this.moduleTagOf(mod),
              railType: railKey,
            });
          });
        }

        // 손잡이 추출
        extractHandles(item, hardware) {
          const specs = item.specs || {};
          const category = item.categoryId || item.category;
          let totalDoors = 0;
          // 2026-12-08 대표님 (② 안): 찬넬 품목(목찬넬 · C찬넬)의 키큰장에서 찬넬이 달리지 않아 푸쉬로 여는 도어 — 「푸쉬」 줄로 따로 (bomTallPushDoorOf).
          //   totalDoors 에도 들어 있다 — 두 줄의 합은 예전 한 줄의 수량과 같다.
          let pushDoors = 0;
          // B3: 단순 카테고리는 자재 도어 행과 같은 수(bomSimpleHingeDoorsOf — 경첩과 같은 함수)로 센다.
          const simpleRules = BOM_SIMPLE_CATEGORY_RULES[category];
          (item.modules || []).forEach((mod) => {
            // 2026-12-07 합친 도어 — 합쳐진 위 단은 도어가 없다
            const mg = mod.pos === 'lower' ? bomTallDoorMergeOf(mod, specs) : null;
            let n;
            if (simpleRules && (mod.pos === 'upper' || mod.pos === 'lower')) n = bomSimpleHingeDoorsOf(mod, specs).count;
            else {
              // 붙박이장 나눈 도어 — 도어가 몸통마다 한 장씩이라 두 배 (자재 도어 행과 같은 장수)
              const sp = bomWardrobeDoorSplitOf(item, mod);
              if (mg && mg.merged && mg.role === 'none') return;
              n = (mod.doorCount || 0) * (sp && sp.split ? 2 : 1);
            }
            totalDoors += n;
            if (category !== 'wardrobe' && bomTallPushDoorOf(mod, specs, mg)) pushDoors += n;
          });

          if (totalDoors === 0) return;

          // 붙박이장: handleType (push/smartbar/round)
          if (category === 'wardrobe') {
            const ht = specs.handleType || 'push';
            const nameMap = { push: '푸쉬', smartbar: '스마트바', round: '라운드' };
            // 푸쉬: 도어당 1EA, 스마트바: 모듈당 1EA, 라운드: 모듈당 1EA
            const totalModules = (item.modules || []).length;
            const qty = ht === 'push' ? totalDoors : totalModules;
            hardware.push({
              category: '손잡이',
              item: nameMap[ht] || ht,
              manufacturer: '-',
              spec: ht === 'smartbar' ? '30mm' : '-',
              qty: qty,
              unit: 'EA',
              note: item.category,
            });
          } else {
            // 기타 카테고리
            const handleType = specs.handle || '찬넬';
            // 스마트바 품목은 모듈 수 — 합친 도어 · 키큰장 푸쉬 도어를 따로 세지 않는다 (정해지지 않았다)
            const smartbar = handleType.includes('스마트바');
            const push = smartbar ? 0 : pushDoors;
            const qty = smartbar ? (item.modules || []).length : totalDoors - push;
            // 찬넬 줄이 0 이면 내지 않는다 (키큰장 가운데 · 위 단만 물은 설계 — 도어가 모두 푸쉬)
            if (qty > 0) hardware.push({
              category: '손잡이',
              item: smartbar
                ? '스마트바'
                : handleType.includes('목찬넬')
                  ? '목찬넬'
                  : handleType,
              manufacturer: '-',
              spec: '-',
              qty,
              unit: 'EA',
              note: item.category,
            });
            // 2026-12-08 대표님 (② 안): 키큰장의 찬넬이 달리지 않는 도어 — 푸쉬 줄 (0 이면 내지 않는다 — 키큰장 없는 설계는 예전과 같다)
            //   비고에 「합친 도어」 글을 쓰지 않는다 — 앱 지시서가 그 글로 합친 도어를 알아본다 (workers/workflow-api module-doors.js)
            if (push > 0) hardware.push({
              category: '손잡이',
              item: BOM_HANDLE_PUSH,
              manufacturer: '-',
              spec: '-',
              qty: push,
              unit: 'EA',
              note: [item.category, '키큰장 찬넬 없는 도어 — 푸쉬로 연다'].filter(Boolean).join(' · '),
            });
          }
        }

        // 다리발 추출
        extractLegs(item, hardware) {
          const category = item.categoryId || item.category;
          // B3: 단순 카테고리도 다리발 150 위에 선다 (simple-categories.md §2). 키큰장 단은 좌대가 받치므로 뺀다.
          //   2026-10-24: 싱크 · 아일랜드 · 비규격장도 같다 — sink.md §5 "키큰장은 하부장이 아니다, 다리발 대신 좌대(60)".
          //   예전엔 싱크만 골든에 묶여 키큰장 단도 세는 옛 셈이 남아, 조립 명세의 단마다 다리발 자리가 보류(leg-tall-tier)였다.
          const simple = !!BOM_SIMPLE_CATEGORY_RULES[category];
          // 2026-10-20: 아일랜드도 다리발 150 (sink.md §1 표). 비규격장은 싱크대 규칙 (2026-10-20 카드).
          if (category !== 'sink' && category !== 'island' && category !== 'custom' && !simple) return;
          const specs = item.specs || {};
          // 2026-10-28 사장님 (신발장 띄움 시공): 바닥 줄이 떠 있으면 다리발이 없다 (AsmRules.floatHOf)
          if (simple && AsmRules.floatHOf(specs) > 0) return;
          const legH = specs.sinkLegHeight || 150;
          let totalLegs = 0;

          // 2026-10-26: 서랍 위에 쌓인 하부 밥솥장(stacked)은 다리발이 없다 — 밑 서랍 모듈이 다리발 위에 선다
          // 2026-10-29: 신발장 벤치는 다리발이 없다 — 앉는 판이 양쪽 받침(목대)에 얹힌다
          (item.modules || [])
            .filter((m) => m.pos === 'lower' && !bomTallTierOf(m) && !m.stacked && !bomIsBenchModule(m))
            .forEach((mod) => {
              const w = mod.w || 600;
              if (w <= 600) totalLegs += 4;
              else if (w <= 900) totalLegs += 6;
              else totalLegs += 8;
            });

          if (totalLegs > 0) {
            hardware.push({
              category: '다리발',
              item: '조절 다리발',
              manufacturer: '-',
              spec: `${legH}mm`,
              qty: totalLegs,
              unit: 'EA',
              note: '하부장',
            });
          }
        }

        // 선반 브라켓 추출
        /**
         * 같은 품목의 자재 행 — 철물 중 자재에서 세는 것(선반 핀 · 걸레받이카바)이 자재 표와 갈라지지 않게
         * 자재 추출을 한 번 돌려 읽는다 (품목마다 한 번, 캐시).
         */
        materialRowsOf(item) {
          if (!this._matCache) this._matCache = new WeakMap();
          if (!this._matCache.has(item)) {
            const rows = new MaterialExtractor().extract({ items: [item] }).materials || [];
            this._matCache.set(item, rows);
          }
          return this._matCache.get(item);
        }

        extractBrackets(item, hardware) {
          // 2026-10-13 사장님: 선반 핀은 **자재 선반 수 × 4** — 자재 표의 '선반' 행 수량을 그대로 센다.
          //   (예전엔 철물이 따로 셌다: 상부 2 · 하부 1 — 키큰장·붙박이장·냉장고장 선반은 빠졌다)
          const shelfCount = this.materialRowsOf(item)
            .filter((r) => r.part === '선반')
            .reduce((n, r) => n + (Number(r.qty) || 0), 0);

          if (shelfCount > 0) {
            hardware.push({
              category: '브라켓',
              item: '선반 브라켓 (핀타입)',
              manufacturer: '-',
              spec: 'Φ5mm',
              qty: shelfCount * 4,
              unit: 'EA',
              note: `선반 ${shelfCount}개 × 4`,
            });
          }
        }

        // 기타 부자재
        extractOthers(item, hardware) {
          // 도어 댐퍼 미사용 (사내 규정)

          // 2026-11-03 사장님: 콘센트 — 전자제품을 넣은 하부장마다 2구 하나 (BOM_OUTLET), 뒤판 타공은 자재 행 비고 (applyOutletNotes)
          (item.modules || []).forEach((mod) => {
            const o = bomOutletOf(mod);
            if (!o) return;
            hardware.push({
              category: BOM_OUTLET.CATEGORY, item: BOM_OUTLET.ITEM, manufacturer: '-', spec: BOM_OUTLET.SPEC, qty: 1, unit: 'EA',
              note: `${mod.name || mod.type} · 뒤판 ${bomOutletNoteOf(o)}`,
              ...this.moduleTagOf(mod),
            });
          });

          // 2026-10-13 사장님: 걸레받이카바(18T 투명) — 한 개 2400mm, 걸레받이 전체 길이로 센다.
          //   자재 표의 '걸레받이'·'좌대 걸레받이' 행의 긴 변 × 수량 합 ÷ 2400 올림.
          //   2026-10-20: 걸레받이는 벽마다 나뉜다(addKickBoards) — 길이는 w 다. 나머지 조각(예 47)이 높이 145 보다
          //   짧아도 긴 변(145)으로 세면 전체 길이가 늘어 카바 개수가 바뀐다. 좌대 걸레받이는 행마다 놓는 방향이 달라 긴 변 그대로.
          const kickLen = this.materialRowsOf(item)
            .filter((r) => r.part === '걸레받이' || r.part === '좌대 걸레받이')
            .reduce((n, r) => n + (r.part === '걸레받이'
              ? Number(r.w) || 0
              : Math.max(Number(r.w) || 0, Number(r.h) || 0)) * (Number(r.qty) || 0), 0);
          if (kickLen > 0) {
            hardware.push({
              category: '걸레받이카바',
              item: '걸레받이카바(18T) 투명',
              manufacturer: '-',
              spec: `${BOM_KICK_COVER_LEN}mm`,
              qty: Math.ceil(kickLen / BOM_KICK_COVER_LEN),
              unit: 'EA',
              note: `걸레받이 ${Math.round(kickLen)}mm ÷ ${BOM_KICK_COVER_LEN}`,
            });
          }
        }

        // 요약
        calculateSummary(hardware) {
          const summary = {};
          hardware.forEach((h) => {
            if (!summary[h.category]) summary[h.category] = 0;
            summary[h.category] += h.qty;
          });
          return summary;
        }

        // CSV 생성
        toCSV(hardware) {
          let csv = '분류,품목,제조사,스펙,수량,단위,비고\n';
          hardware.forEach((h) => {
            csv += `${h.category},${h.item},${h.manufacturer},${h.spec},${h.qty},${h.unit},${h.note}\n`;
          });
          return csv;
        }
      }

      // ============================================================
      // 도면 시각화 클래스 (Drawing Visualizer) v1.0
      // ============================================================
      class DrawingVisualizer {
        // 원판 규격은 data-constants.js SHEET_W/H 가 정본 — MaterialExtractor 와 같은 폴백 방식 (계획 B0)
        constructor() {
          this.PANEL_W = typeof SHEET_W !== 'undefined' ? SHEET_W : 1220;
          this.PANEL_H = typeof SHEET_H !== 'undefined' ? SHEET_H : 2440;
          this.KERF = 4;
        }

        // 재단 도면 생성
        generateCuttingLayout(materials, mode = 'material') {
          const groups = this.groupByMaterial(materials);
          const panels = {};

          Object.keys(groups).forEach((key) => {
            panels[key] = this.packParts(groups[key], mode);
          });

          return panels;
        }

        // 자재별 그룹화
        groupByMaterial(materials) {
          const groups = {};
          materials.forEach((m) => {
            const key = `${m.material}_${m.thickness}T`;
            if (!groups[key]) groups[key] = [];
            for (let i = 0; i < m.qty; i++) {
              groups[key].push({ ...m, qty: 1 });
            }
          });
          return groups;
        }

        // Bin Packing
        packParts(parts, mode) {
          const sorted = [...parts].sort((a, b) => b.w * b.h - a.w * a.h);
          const panels = [];
          let panelId = 1;

          sorted.forEach((part) => {
            let placed = false;
            for (const panel of panels) {
              if (this.tryPlace(panel, part)) {
                placed = true;
                break;
              }
            }
            if (!placed) {
              const newPanel = this.createPanel(panelId++);
              this.tryPlace(newPanel, part);
              panels.push(newPanel);
            }
          });

          return panels;
        }

        createPanel(id) {
          return {
            id,
            w: this.PANEL_W,
            h: this.PANEL_H,
            parts: [],
            freeRects: [{ x: 0, y: 0, w: this.PANEL_W, h: this.PANEL_H }],
          };
        }

        tryPlace(panel, part) {
          const orientations = [
            { w: part.w, h: part.h, rotated: false },
            { w: part.h, h: part.w, rotated: true },
          ];

          for (const orient of orientations) {
            for (let i = 0; i < panel.freeRects.length; i++) {
              const rect = panel.freeRects[i];
              if (orient.w + this.KERF <= rect.w && orient.h + this.KERF <= rect.h) {
                const placed = {
                  ...part,
                  x: rect.x,
                  y: rect.y,
                  w: orient.w,
                  h: orient.h,
                  rotated: orient.rotated,
                };
                panel.parts.push(placed);
                this.splitRect(panel, rect, orient.w, orient.h);
                return true;
              }
            }
          }
          return false;
        }

        splitRect(panel, rect, usedW, usedH) {
          const idx = panel.freeRects.indexOf(rect);
          panel.freeRects.splice(idx, 1);

          const rightW = rect.w - usedW - this.KERF;
          if (rightW > 100) {
            panel.freeRects.push({ x: rect.x + usedW + this.KERF, y: rect.y, w: rightW, h: rect.h });
          }

          const bottomH = rect.h - usedH - this.KERF;
          if (bottomH > 100) {
            panel.freeRects.push({ x: rect.x, y: rect.y + usedH + this.KERF, w: usedW, h: bottomH });
          }

          panel.freeRects.sort((a, b) => b.w * b.h - a.w * a.h);
        }

        getEfficiency(panel) {
          const used = panel.parts.reduce((sum, p) => sum + p.w * p.h, 0);
          return ((used / (panel.w * panel.h)) * 100).toFixed(1);
        }

        // SVG 생성
        generateSVG(panel, matKey, scale = 0.25) {
          const svgW = Math.round(this.PANEL_W * scale);
          const svgH = Math.round(this.PANEL_H * scale);
          const eff = this.getEfficiency(panel);

          let svg = `<svg width="${svgW + 40}" height="${svgH + 60}" viewBox="0 0 ${svgW + 40} ${svgH + 60}" xmlns="http://www.w3.org/2000/svg">
      <style>
        .panel { fill: #f5f5f5; stroke: #333; stroke-width: 2; }
        .part { fill: #e3f2fd; stroke: #1976d2; stroke-width: 1; }
        .door { fill: #fff3e0; stroke: #f57c00; stroke-width: 1; }
        .back { fill: #f3e5f5; stroke: #7b1fa2; stroke-width: 1; }
        .label { font-family: Arial; font-size: 9px; fill: #333; }
        .dim { font-family: Arial; font-size: 7px; fill: #666; }
        .title { font-family: Arial; font-size: 11px; font-weight: bold; fill: #333; }
      </style>
      <text x="20" y="18" class="title">패널 #${panel.id} (${matKey}) - 효율: ${eff}%</text>
      <rect x="20" y="30" width="${svgW}" height="${svgH}" class="panel"/>`;

          panel.parts.forEach((part) => {
            const x = Math.round(part.x * scale) + 20;
            const y = Math.round(part.y * scale) + 30;
            const w = Math.round(part.w * scale);
            const h = Math.round(part.h * scale);
            const cls = part.part.includes('도어') ? 'door' : part.part.includes('뒷판') ? 'back' : 'part';

            svg += `<rect x="${x}" y="${y}" width="${w}" height="${h}" class="${cls}"/>`;
            svg += `<text x="${x + w / 2}" y="${y + h / 2 - 4}" class="label" text-anchor="middle">${part.part}</text>`;
            svg += `<text x="${x + w / 2}" y="${y + h / 2 + 8}" class="dim" text-anchor="middle">${part.w}×${part.h}</text>`;
            if (part.rotated) svg += `<text x="${x + 3}" y="${y + 12}" class="dim">↻</text>`;
          });

          svg += `</svg>`;
          return svg;
        }

        // HTML 리포트 생성
        generateReport(panelGroups) {
          let html = `<div style="font-family:Arial;padding:20px;">
      <h2 style="color:#1976d2;">🪵 재단 도면</h2>
      <p>생성일: ${new Date().toLocaleString('ko-KR')}</p>`;

          let totalPanels = 0;
          Object.keys(panelGroups).forEach((key) => {
            const panels = panelGroups[key];
            totalPanels += panels.length;
            html += `<h3>${key}: ${panels.length}장</h3>`;
            panels.forEach((panel) => {
              html += `<div style="margin:10px 0;border:1px solid #ddd;padding:10px;border-radius:8px;">`;
              html += this.generateSVG(panel, key);
              html += `<p style="font-size:12px;color:#666;">부품 ${panel.parts.length}개</p></div>`;
            });
          });

          html += `<h3>총 패널: ${totalPanels}장</h3></div>`;
          return html;
        }
      }

      // ============================================================
      // 전역 인스턴스 생성
      // ============================================================
      const materialExtractor = new MaterialExtractor();
      const hardwareExtractor = new HardwareExtractor();
      const drawingVisualizer = new DrawingVisualizer();

      // DadamAgent에 추출 기능 추가 (W10-4: Jest/Node 환경 가드 — jsdom은 window만 있고 DadamAgent 없음)
      if (typeof window !== 'undefined' && window.DadamAgent) {
        window.DadamAgent.extractMaterials = function () {
          const design = window.DadamAgent.exportDesign();
          return materialExtractor.extract(design);
        };

        window.DadamAgent.extractHardware = function () {
          const design = window.DadamAgent.exportDesign();
          return hardwareExtractor.extract(design);
        };

        window.DadamAgent.generateDrawings = function (mode = 'material') {
          const design = window.DadamAgent.exportDesign();
          const matResult = materialExtractor.extract(design);
          return drawingVisualizer.generateCuttingLayout(matResult.materials, mode);
        };
      }
      // 2026-10-23: 추출기를 window 에 올린다. `class` 선언은 고전 스크립트 최상위여도 window 속성이 되지 않는다 —
      //   그래서 플래너 iframe 이 부모 창 추출기를 찾는 길(planner-export.js plannerExportCadSpec: CAD GLB · 조립 검사 배지)과
      //   브라우저의 조립 명세(bom-assembly.js root.MaterialExtractor — 서랍장 레이아웃 · 철물 자리)가 추출기를 못 찾았다.
      if (typeof window !== 'undefined') {
        window.MaterialExtractor = MaterialExtractor;
        window.HardwareExtractor = HardwareExtractor;
      }
      // W10-4: Jest 단위 테스트용 CommonJS 이중 노출 (__tests__/extractors-corner.test.js)
      // B1: HardwareExtractor·DrawingVisualizer 도 내보낸다 — 골든 도우미(test-utils/bom-golden/golden.js)가
      //     이 둘을 얻으려고 소스를 Function 으로 평가하던 우회를 없앨 수 있다.
      if (typeof module !== 'undefined' && module.exports) {
        module.exports = {
          MaterialExtractor, HardwareExtractor, DrawingVisualizer,
          // B1 도우미 — 시험이 표·해석기를 직접 본다
          BOM_PART_DEFS, bomPartDefOf, BOM_TRIM_FOLLOWS_DOOR,
          BOM_PART_KEY_ALIASES, bomFinishResolveEmbedded, bomFinishCandidates, bomDetailOf,
          bomEdgeSidesOf, bomEdgeLenOf, bomEdgeThicknessOf,
          // B3 단순 카테고리 — 규칙표·선반/도어/깊이/레일 도우미 (bom-golden-simple.test.js)
          BOM_SIMPLE_CATEGORY_RULES, bomSimpleShelfQtyOf, bomSimpleDefaultShelfCount, bomSimpleDoorCountOf,
          bomSimpleHingeDoorsOf, bomSimpleDepthOf, bomSimpleRailLenOf,
          // 2026-10-28 신발장 — 품목 기본값 (하부 1000 · 띄움 200 · 상판 18T MDF) · 상판 앞 자리 · 상판 두께 (0 = 없음)
          BOM_SHOERACK_DEFAULTS, BOM_SIMPLE_TOP_FRONT, bomSimpleTopTOf, bomFloatEndFinishOf, bomFloatSideDepthOf,
          // 2026-10-29 신발장 벤치 · 키큰장 도어 전신거울
          BOM_BENCH, BOM_MIRROR, bomIsBenchModule,
          // 2026-11-03 하부장 위 수납장 (천판 · 상판 빼기 · 도어 내림) · 콘센트 · 알루미늄 프레임 유리 도어
          bomCabinetOnTop, bomStackBoxOf, BOM_STACK_BOX, bomUpperOverlapOf, BOM_OUTLET, bomOutletNoteOf, BOM_GLASS_DOOR,
          // 2026-10-13 플랩 가스쇼바 — 규격표·자동 선택
          BOM_GAS_STRUTS, bomGasStrutFor,
          // 2026-10-18 사전 오류 검사(bom-preflight.js)가 컵 간격 문턱을 여기서 읽는다
          BOM_HINGE_MIN_GAP,
          // 2026-10-26 상몰딩 · 걸레받이 · 목찬넬 조각 — 자리(벽마다 · 실제로 붙는 길이) · 모듈 경계에서 800~2400 · 행
          bomLinePlacesOf, bomPlanPlaces, bomLinePieceRowsOf, bomIsBoxModule, BOM_LINE_PIECE_SITE_NOTE, BOM_LINE_PIECE_CHECK_NOTE,
          // 2026-10-26 상몰딩은 같은 벽 상부장 사이 빈 자리도 건너 잇는다 · 벽마다 · 깊이가 같은 키큰장은 이어서 · 깊이가 다르면 양옆이 다른 자리
          bomSinkMoldingLenOf, bomSinkMoldingPlanOf,
          // 2026-12-07 키큰장 단 합친 도어 · 붙박이장 나눈 도어
          bomTallDoorMergeOf, bomWardrobeDoorSplitOf, BOM_DOOR_MERGE_MAX_H, BOM_DOOR_MERGE_CHECK,
          // 2026-12-08 손잡이 줄 — 키큰장의 찬넬 없는 도어는 「푸쉬」 줄
          bomChannelHandleOf, bomChannelNotchOf, bomTallPushDoorOf, BOM_HANDLE_PUSH,
          // 2026-12-08 경첩 자리 — 위아래 같은 치수 · 고정 판 피하기
          BOM_C_CHANNEL, BOM_C_CHANNEL_NOTCH, BOM_C_CHANNEL_COLOR, bomCChannelColorOf,
          BOM_HINGE_PLACE, bomHingeCountOf, bomHingeBoringOf, bomHingeSpotText, bomMergedHingeOf, bomMergedDoorPanelsOf, bomWardrobePanelsOf,
        };
      }

