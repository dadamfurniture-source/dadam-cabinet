/**
 * 조립 명세 `dadam.assembly/1` — 몸통 판재마다 위치 (다담 CAD 베타 PR6, docs/01-plan/planner-cad.plan.md §4-2 · §6).
 *
 * BOM 행(MaterialExtractor 출력)을 받아, 한 행이 대표하는 판재 조각 하나하나에 모듈 로컬 위치를 붙인다.
 * 재단 치수(w·h·t)는 BOM 행 그대로다 — 이 파일은 크기를 새로 셈하지 않고 **자리만** 정한다.
 * 자리를 정하는 숫자는 assembly-rules.js(몸통)와 bom-drawer-rules.js(목찬넬 따내기) 에서만 읽는다.
 *
 * 좌표 (모듈 로컬, mm) — 플래너 createModuleMesh 와 같은 축:
 *   x 오른쪽 · y 위 · z 앞 (+z 가 정면). 원점은 **몸통 바닥 가운데** (x = 0, y = 0, z = 0 이 몸통 깊이 가운데).
 *   다리발·좌대 높이는 여기 넣지 않는다 — 모듈을 세우는 자리(place)는 부르는 쪽(플래너)이 넘긴다.
 *   (붙박이장 좌대 상자는 BOM 행이 모듈에 있어 몸통 아래 y < 0 에 놓는다)
 *
 * 판재 하나 (Part):
 *   id         `${rowPartId}#${k}` — k 는 0부터, 왼→오 · 아래→위 · 앞→뒤 (네스팅 조각 번호와 같은 규약)
 *   rowPartId  BOM 행 partId
 *   cut        { w, h } — BOM 행 w·h 그대로
 *   t          두께
 *   frame      { o:[x,y,z], u, v, n } — 재단면 꼭짓점 o 에서 u 축으로 cut.w, v 축으로 cut.h, n 축으로 t.
 *              u·v·n 은 부호 있는 축 ('+x' '-z' …). 회전은 없다.
 *   box        { min, max } — frame 이 덮는 상자 (조회용)
 *   features   따내기·홈. notch 는 관통(u0..u1 × v0..v1), groove 는 face 쪽 면에서 depth 만큼 (2026-10-25 D5 — 몸통 사쿠리
 *              assembly-rules sakuriGrooveDepth(T) · 서랍 측판 bom-drawer-rules BOX_SAKURI_GROOVE_DEPTH)
 *
 * 이 단계(PR6)에서 자리를 정하는 부재 — 싱크 라인(상부장 · 하부장 · 키큰장 단)의 몸통:
 *   측판 · 지판 · 천판 · 뒷판 · 선반 · 처짐방지목 · 상부장 보강목 · 여닫이 도어 · 서랍장 전면 · 중간 목찬넬. 나머지 행은 `unplaced` 에 이유와 함께 남는다 (조용히 빠지지 않는다).
 *
 * 자리의 근거 (확정 사실 — 프로젝트 지침, PR #832, 플래너 addCarcassShell · addBraces):
 *   측판     모듈 양 끝. 사쿠리 측판에는 뒤끝에서 15 들어온 폭 3 홈 (깊이는 D5 미정)
 *   지판·천판 측판 사이. 사쿠리면 홈 앞까지 (D − 18, 앞선 맞춤), 아니면 측판 깊이 그대로
 *   뒷판     사쿠리면 홈 속 (뒤끝에서 15~18), 아니면 측판 뒤끝에 덮어 붙임 (측판 깊이 밖 3T). 높이 H − 1 은 가운데
 *   처짐방지목 모듈 폭 가운데, 측판 앞선에 맞대어 도어 바로 뒤, 지판 위에서 시작
 *   도어     측판 앞선에 붙어 밖으로. 가로·세로는 플래너 addFrontPanel 과 같은 칸 규칙 (doorXsOf · doorYOf)
 *   서랍장   전면(도어·서랍도어) · 중간 목찬넬 ㄴ자 · 측판 중간 따내기 — 서랍 레이아웃 (drawerOf, 플래너 frontSpanOf · addMidChannels)
 *            서랍 박스 판 — 플래너 addDrawerBoxes 외경 + 사장님 2026-10-20 짜임 (drawerBoxesOf)
 *   선반     측판 사이. 깊이가 "측판 깊이 − T (처짐방지목 몫)" 이라 처짐방지목 **뒤**에 놓인다 — 뒤로 붙인다
 *            (사쿠리면 홈 앞, 아니면 측판 뒤끝). 높이는 부르는 쪽이 넘긴 선반 중심 높이(opts.shelfY)를 쓴다
 *   붙박이장 통 — 몸통 여럿을 아래→위로 쌓는다 (외부 서랍 몸통 · 하부장 · 통 · 상부장, 규칙 파일 layoutWardrobeModule).
 *            몸통마다 위 짜임. 선반 높이는 규칙 파일 배치 또는 wardrobe.md §6 (wardrobeOf)
 *   오픈장·밥솥장 — 18T MDF 상자 (bom-open-cabinet-rules.js, 플래너 buildOpenCabinetMesh): 측판 양 끝 깊이 전체,
 *            천지판 측판 사이 앞선 맞춤 (뒤에 뒷판 자리 20), 18T 뒷판 측판 사이 뒤끝 맞춤 몸통 높이 전체.
 *            밥솥장 도어 (W − 4) × (H − 4) 는 측판 앞선에 붙어 가운데 (openBoxOf)
 *   라인 부재 (품목 단위 행 `<품목>-ep`, 2026-10-22) — items[].runs[] 에 호스트 모듈(라인 첫 모듈) 좌표로 낸다 (runsOf).
 *            부르는 쪽이 벽(배치 공간)마다 모듈의 x 를 넘긴다 (opts.lines) — 없으면 전부 unplaced 'run-part'.
 *            상판   하부 라인(키큰장 단 뺀 하부장 + 좌우 마감 폭) 위 한 장, 뒤 = 벽, 깊이 = 행 h (2026-10-18 사장님: 배치 깊이, 오버행 없음).
 *                   벽은 호스트 몸통 뒷면에서 lines 의 back 만큼 뒤 (2026-10-24 사장님 D3: 몸통 뒤를 벽에서 띄워 설치 — 배관 자리)
 *            상몰딩 상부 라인 위 띠 — 키큰장 상몰딩과 같은 자리 (2026-10-20 카드 "도어 앞면 맞춤"). 후드 자리를 넣고(2026-10-25)
 *                   상부장 사이 빈 자리 · 깊이가 같은 키큰장 자리를 건너 벽마다 한 장, 줄 끝에 붙은 깊이가 같은 키큰장 위까지 (2026-10-26 사장님 확정)
 *            목찬넬 EP (전면 52 · 지면 40 × 라인 폭) — 하부 라인 측판 따내기 70×40 자리의 ㄴ자, 키큰장 단 ㄴ자와 같은 자리
 *            걸레받이 (벽 길이 × 다리발−5) — 벽마다 하부 라인 폭 한 장, 바닥에 붙여 (틈 5 는 위, 캐쳐), 앞면 = 몸통 앞선 − 32 (2026-10-22 카드 "몸통 앞선에서 32 안쪽").
 *                   2440 넘는 벽은 2440 조각을 왼쪽부터, 남는 조각은 오른쪽 끝 (카드 "1")
 *            좌우 마감재 (휠라·몰딩·EP, 폭 × 품목H−다리발) — 하부 라인 양 끝 밖 세로, 밑단 = 하부 몸통 바닥, 앞면 = 도어 앞면 (2026-10-22 카드)
 *            띄움 가림판 (신발장 — 2026-10-28 사장님, simple-categories.md §7) — 걸레받이 크기 · 조각(계획 float), 뒷면 = 몸통 뒷면, 바닥에 붙여.
 *                   좌우 가림판 — 바닥 줄 양 끝 몸통 옆면 바깥, 뒷면 = 몸통 뒷면, 깊이 끝 마감재별 (BOM 과 같은 계획 floatSideRowsOf)
 *   철물 (modules[].hardware[], 2026-10-22, hardwareOf) — 다리발 4 코너(플래너 3D 자리) + 가운데 균등 분할 · 레일(언더레일 박스 밑 여유 30,
 *            볼레일 측판 밑단) · 경첩 컵 자리(변에서 21.5, 깊이 12.5)를 놓는다 (2026-10-23 4-1 A~D). 외짝 경첩 방향이 설계에 없으면 pending.
 *
 * 미정 (지금 BOM 동작을 그대로 두고 결과에 적는다):
 *   하부장·키큰장 단·붙박이장 서랍모듈·내부 서랍장 밴드 2장 — 2026-10-20 사장님 "뒤 눕힘": 천판 대신 상단 앞·뒤에
 *     눕는다 (윗면 = 몸통 상단). 목찬넬이면 앞 밴드는 ㄴ자 지면판 바로 아래. 판 두께는 몸통 T.
 *     행이 이 짜임(2장 · 70 × W−2T · T)과 다르면 unplaced 'band-position-pending'
 *   상부장 보강목 2장 — 2026-10-20 사장님: 사쿠리 홈 뒤 장의 맨 뒤, 지판 바로 위 · 천판 바로 아래.
 *     판은 몸통이 18T 여도 15T (assembly-rules UPPER_BAND_T).
 *   D2 처짐방지목 — 2026-10-25 사장님: 전부 서랍인 서랍장은 행이 없고, 위 도어 + 아래 서랍은 **두 몸통**(도어 모듈 · 서랍 모듈)이라
 *      도어 모듈 안에 보통 하부장처럼 선다 (서랍 모듈 행은 `-서랍모듈`, bom-drawer-rules layout.split)
 *   D1 다칸 모듈 — BOM 대로 칸마다 통 (BOM 행이 칸마다 있으면 칸마다 명세)
 *   D12 하부 선반 −15 = T — BOM 대로
 *   D5 사쿠리 홈 깊이 — 2026-10-25 정함 (몸통 T − 10 + 1 · 서랍 측판 10)
 *
 * 브라우저는 전역 `DadamAssembly`, Node(Jest)는 module.exports. DOM 없음.
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DadamAssembly = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  /* global require */
  const AsmRules = root.DadamAssemblyRules
    || (typeof require === 'function' ? require('./assembly-rules.js') : null);
  const DrawerRules = root.DadamDrawerRules
    || (typeof require === 'function' ? require('./bom-drawer-rules.js') : null);
  const WardrobeRules = root.DadamWardrobeRules
    || (typeof require === 'function' ? require('./bom-wardrobe-rules.js') : null);
  const OpenRules = root.DadamOpenCabinetRules
    || (typeof require === 'function' ? require('./bom-open-cabinet-rules.js') : null);
  const RiceRules = root.DadamRiceCabinetRules
    || (typeof require === 'function' ? require('./bom-rice-cabinet-rules.js') : null);
  const HomecafeRules = root.DadamHomecafeRules
    || (typeof require === 'function' ? require('./bom-homecafe-rules.js') : null);
  // 2026-10-26: 설비장(개수대 · 가스대 · 후드장) — 밴드 자리 (앞 50 눕힘 · 뒤 세움)
  const FixtureRules = root.DadamFixtureCabinetRules
    || (typeof require === 'function' ? require('./bom-fixture-cabinet-rules.js') : null);
  // 2026-10-29: 모듈 속 부재 — 세로칸막이 · 나뉜 칸 선반 자리 · 속서랍 구역 (간편 플래너 단추)
  const InteriorRules = root.DadamInteriorRules
    || (typeof require === 'function' ? require('./bom-interior-rules.js') : null);
  const C = AsmRules.CARCASS;
  const DR = DrawerRules.DRAWER_RULES;

  const SCHEMA = 'dadam.assembly/1';

  /** 이번 단계에서 자리를 정하는 모듈 — 상세설계 모듈 pos. */
  const SHELL_POS = ['upper', 'lower'];
  // 옛 냉장고장 화면 모듈(type, pos 없음 — extractFridge)을 몸통 짜임으로 읽는 자리. 2026-10-22 사장님: 냉장고상부장은 15T 사쿠리
  //   + 보강목(싱크 상부장과 같다), 도어 H+20 은 아래로 20(윗변 = 몸통 상단). 키큰장·EL장도 사쿠리 몸통에 천판 — 상부장 짜임,
  //   냉장고하부장은 뒤 덮음 뒷판 + 천판, 도어 H−30 은 밑단 = 몸통 바닥 — 하부장 짜임. 홈카페장은 18T 상자(openBoxOf).
  const FRIDGE_TYPE_POS = { upper: 'upper', tall: 'upper', el: 'upper', lower: 'lower' };

  const AXES = { '+x': [1, 0, 0], '-x': [-1, 0, 0], '+y': [0, 1, 0], '-y': [0, -1, 0], '+z': [0, 0, 1], '-z': [0, 0, -1] };

  /** frame 이 덮는 상자. */
  function boxOfFrame(frame, w, h, t) {
    const p = [frame.o.slice(), frame.o.slice()];
    const corners = [];
    [0, w].forEach((a) => [0, h].forEach((b) => [0, t].forEach((c) => {
      const u = AXES[frame.u], v = AXES[frame.v], n = AXES[frame.n];
      corners.push([0, 1, 2].map((i) => frame.o[i] + u[i] * a + v[i] * b + n[i] * c));
    })));
    p[0] = [0, 1, 2].map((i) => Math.min(...corners.map((q) => q[i])));
    p[1] = [0, 1, 2].map((i) => Math.max(...corners.map((q) => q[i])));
    return { min: p[0], max: p[1] };
  }

  /** 재단면 좌표 (u, v, n) → 모듈 로컬 점. */
  function pointOf(frame, u, v, n) {
    const U = AXES[frame.u], V = AXES[frame.v], N = AXES[frame.n];
    return [0, 1, 2].map((i) => frame.o[i] + U[i] * u + V[i] * v + N[i] * n);
  }

  /**
   * 판재를 서로 겹치지 않는 상자 여럿으로 — 관통 따내기(notch)를 뺀다. 홈(groove)은 깊이 미정이라 빼지 않는다.
   * @returns {Array<{min:number[], max:number[]}>} 모듈 로컬
   */
  function solidsOf(part) {
    const w = part.cut.w, h = part.cut.h, t = part.t;
    const notches = (part.features || []).filter((f) => f.type === 'notch');
    // u 경계마다 띠를 나누고, 띠 안에서 v 구간을 따내기로 뺀다
    const us = [...new Set([0, w].concat(...notches.map((f) => [f.u0, f.u1])))].sort((a, b) => a - b);
    const out = [];
    for (let i = 0; i + 1 < us.length; i++) {
      const u0 = us[i], u1 = us[i + 1], um = (u0 + u1) / 2;
      const cuts = notches.filter((f) => f.u0 < um && um < f.u1).map((f) => [f.v0, f.v1]).sort((a, b) => a[0] - b[0]);
      let v = 0;
      const spans = [];
      cuts.forEach(([a, b]) => { if (a > v) spans.push([v, a]); v = Math.max(v, b); });
      if (v < h) spans.push([v, h]);
      spans.forEach(([v0, v1]) => {
        const a = pointOf(part.frame, u0, v0, 0), b = pointOf(part.frame, u1, v1, t);
        out.push({ min: [0, 1, 2].map((k) => Math.min(a[k], b[k])), max: [0, 1, 2].map((k) => Math.max(a[k], b[k])) });
      });
    }
    return out;
  }

  /** BOM 행 → { partKey, family, n }. partId = `${moduleKey}-${partKey}-${n}`. */
  function keyOfRow(row) {
    const pid = String(row.partId || ''), mk = String(row.moduleKey || '');
    if (!mk || pid.indexOf(mk + '-') !== 0) return null;
    const rest = pid.slice(mk.length + 1);
    const m = rest.match(/^(.*)-(\d+)$/);
    if (!m) return null;
    return { partKey: m[1], family: m[1].split('#')[0], n: Number(m[2]) };
  }

  function makePart(row, k, frame, features, vis, tags) {
    const cut = { w: row.w, h: row.h };
    return {
      id: `${row.partId}#${k}`,
      rowPartId: row.partId,
      part: row.part,
      material: row.material,
      t: row.thickness,
      finishCode: row.finishCode || '',
      cut,
      frame,
      box: boxOfFrame(frame, cut.w, cut.h, row.thickness),
      features: features || [],
      vis: vis || 'interior',
      tags: tags || {},
    };
  }

  /**
   * 서랍장 레이아웃 — BOM 과 같은 답 (MaterialExtractor.drawerLayoutOf, 규칙은 bom-drawer-rules.js).
   * 플래너 iframe 은 추출기가 부모 창에 있으므로 opts.MaterialExtractor 로 받는다. 없으면 null (서랍장 전면은 놓지 않는다).
   */
  function drawerOf(mod, H, T, opts, specs) {
    const ME = (opts && opts.MaterialExtractor) || root.MaterialExtractor
      || (typeof require === 'function' ? require('./extractors.js').MaterialExtractor : null);
    if (!ME) return { layout: null, rules: null };
    const me = new ME();
    return {
      // 2026-12-07 띄움 서랍 — 맨 아래 전면이 옆 띄움 도어처럼 몸통 밑으로 내려온다 (extractors floatDrawerDropOf)
      //   2026-12-09 C찬넬이면 서랍 박스 칸이 C찬넬 따내기 밑부터 (specs)
      layout: me.drawerLayoutOf(mod, H, T, typeof me.floatDrawerDropOf === 'function' ? me.floatDrawerDropOf(mod, specs) : 0, specs),
      rules: typeof me.drawerRulesOf === 'function' ? me.drawerRulesOf(mod, T) : null,
    };
  }

  /**
   * 키큰장 단 「합친 도어」 (2026-12-07 대표님 — sink.md §5.1) — BOM 과 같은 답 (MaterialExtractor.tallDoorMergeOf → extractors bomTallDoorMergeOf).
   *   합친 도어는 구간 맨 아래 단 모듈의 행 하나다 — 그 단 몸통보다 길어 위 단들 앞까지 덮는다. 밑단 = 합치기 전 그 단 도어 밑단 (y0).
   *   값(mod.doorMerge)이 없거나 추출기를 못 찾으면 null.
   */
  function tallDoorMergeOf(mod, opts, specs) {
    if (!mod || !mod.doorMerge) return null;
    const ME = (opts && opts.MaterialExtractor) || root.MaterialExtractor
      || (typeof require === 'function' ? require('./extractors.js').MaterialExtractor : null);
    if (!ME) return null;
    const me = new ME();
    return typeof me.tallDoorMergeOf === 'function' ? me.tallDoorMergeOf(mod, specs || {}) : null;
  }

  /**
   * 서랍 박스 판 — 박스 외경은 플래너 addDrawerBoxes 와 같은 자리 (가로 가운데, 앞면 = 몸통 앞선, 바닥 = 존 바닥 + 레일 아래 여유).
   * 판 짜임 (2026-10-20 사장님 "박스 아래 덮음"): 측판이 외경 양 끝에 박스 길이 전체, 앞뒷판은 측판 사이 앞·뒤 끝,
   * 밑판(우라)은 측판·앞뒷판 밑면에 덮어 붙이고 (외경 −1 × 측판 −1, 가운데), 하단보강은 밑판 아래 폭 가운데에 앞뒤로 눕힌다.
   * @returns {Array<{dims, x0, y0, z0, zf}>|null} 레이아웃 박스 순서 (서랍 전면 위→아래)
   */
  function drawerBoxesOf(layout, rules, W, D, H, T) {
    if (!layout || !rules) return null;
    return layout.boxes.map((b) => {
      const f = layout.fronts[b.frontIndex];
      // 2026-10-26 (가스대): 박스마다 레일 · 사쿠리 (칸마다 — bom-drawer-rules frontSpecs), 없으면 모듈 값 — 예전과 같다
      const railK = b.rail || layout.rail;
      const rail = DR.RAIL_CLEARANCE[railK] || DR.RAIL_CLEARANCE[DR.RAIL_DEFAULT];
      const sakuri = b.sakuri != null ? !!b.sakuri : !!rules.sakuri;
      const dims = DrawerRules.drawerBoxDims({ W, D, bodyT: T, drawerT: rules.boxT, rail: railK, boxH: b.h, sakuri });
      const zf = D / 2;
      // 속서랍은 칸 맨 위 — 윗단 = 칸 위 + 레일 위 여유 (layout b.top, 몸통 위에서 잰 값). 그 밖은 칸 바닥 + 레일 아래 여유
      //   2026-12-03 대표님: 칸 레일 높이(b.railY — 측판 밑단 → 레일 밑단)를 정했으면 그 자리 — 언더레일은 박스 밑 = 레일 + 아래 여유, 볼레일은 박스 밑 = 레일 밑
      const set = !b.inner && Number.isFinite(b.railY);
      const y0 = b.inner ? H - b.top - b.h
        : set ? b.railY + (railK === 'ball' ? 0 : rail.below) : H - f.zone.bottom + rail.below;
      const out = { size: b.size, dims, x0: -dims.outerW / 2, y0, zf, z0: zf - dims.sideL, rail: railK, sakuri };
      if (set) Object.assign(out, { railY: b.railY, railYAuto: b.railYAuto, over: b.over });
      return out;
    });
  }

  /**
   * 서랍 박스 판 한 행을 박스 자리에 놓는다 (싱크 서랍장 · 붙박이장 외부 서랍 같은 짜임).
   *   boxes [{size, dims, x0, y0, zf, z0}] — y0 = 측판 밑단, zf = 박스 앞끝, z0 = 뒤끝. 치수가 맞지 않으면 false.
   */
  function placeBoxRow(parts, row, key, boxes, sakuri, rows) {
    // 사쿠리 서랍 — 우라가 측판 홈(바닥에서 BOX_SAKURI_GROOVE_Y)에 끼고, 앞뒷판은 그 위에 서서 측판 윗단에 맞춘다
    const bottomT = (rows.find((r) => keyOfRow(r) && keyOfRow(r).family === 'drawerbox:bottom') || {}).thickness || 0;
    // 행 → 박스: 전후판·측판은 같은 박스 묶음(크기 · 레일 · 사쿠리 — 행 번호 = 묶음 등장 순), 밑판·하단보강은 밑판 치수 · 사쿠리가 같은 묶음.
    //   BOM 행과 같은 묶음이다 (bom-drawer-rules boxGroupsOf). 박스에 레일 · 사쿠리가 없거나 모두 같으면 크기별 · 박스 전부 — 예전과 같다.
    const skOf = (b) => (b.sakuri != null ? !!b.sakuri : sakuri);
    const groups = [];
    boxes.forEach((b) => {
      const k = `${b.size}|${b.h != null ? b.h : ''}|${b.rail || ''}|${skOf(b)}`;
      let g = groups.find((x) => x.k === k);
      if (!g) { g = { k, boxes: [] }; groups.push(g); }
      g.boxes.push(b);
    });
    const bottoms = [];
    groups.forEach((g) => {
      const d = g.boxes[0].dims;
      const k = `${d.bottomW}|${d.bottomD}|${skOf(g.boxes[0])}`;
      let bt = bottoms.find((x) => x.k === k);
      if (!bt) { bt = { k, boxes: [] }; bottoms.push(bt); }
      bt.boxes = bt.boxes.concat(g.boxes).sort((a, b) => boxes.indexOf(a) - boxes.indexOf(b));
    });
    const pick = (list) => (list[key.n] || { boxes: [] }).boxes;
    const mine = (key.family === 'drawerbox:fb' || key.family === 'drawerbox:side') ? pick(groups)
      : key.family === 'drawerbox:bottom' ? pick(bottoms)
        : pick(bottoms.filter((bt) => bt.boxes[0].dims.brace));
    const per = (key.family === 'drawerbox:fb' || key.family === 'drawerbox:side') ? 2 : 1;
    const dimOk = mine.length * per === row.qty && mine.every((b) => {
      const d = b.dims;
      if (key.family === 'drawerbox:fb') return row.w === d.fbW && row.h === d.fbH;
      if (key.family === 'drawerbox:side') return row.w === d.sideL && row.h === d.sideH;
      if (key.family === 'drawerbox:bottom') return row.w === d.bottomW && row.h === d.bottomD;
      return d.brace && row.w === d.sideL;
    });
    if (!dimOk) return false;
    let k = 0;
    mine.forEach((b) => {
      const d = b.dims, t = row.thickness;
      const sakuri = skOf(b);
      const tag = { box: boxes.indexOf(b) };
      // 박스 가로 가운데 — 보통 0 (x0 = −외경/2). 외짝 속서랍은 몰딩 없는 쪽으로 비킨 모듈 가운데 (2026-11-01 placeInnerDrawer mx)
      const cx = b.x0 + d.outerW / 2;
      // 우라 밑면 높이 — 일반은 박스 바닥 바로 아래, 사쿠리는 측판 홈 속
      const yBottom = sakuri ? b.y0 + DR.BOX_SAKURI_GROOVE_Y : b.y0 - bottomT;
      if (key.family === 'drawerbox:side') {
        // 왼 · 오 — 서서 앞뒤로 (u = 뒤→앞). 사쿠리면 안쪽 면에 우라 홈 (깊이 10, D5)
        const feats = sakuri ? [{ type: 'groove', face: 'inner', u0: 0, u1: d.sideL, v0: DR.BOX_SAKURI_GROOVE_Y, v1: DR.BOX_SAKURI_GROOVE_Y + bottomT, depth: DR.BOX_SAKURI_GROOVE_DEPTH, src: 'drawer-sakuri' }] : [];
        parts.push(makePart(row, k++, { o: [b.x0, b.y0, b.z0], u: '+z', v: '+y', n: '+x' }, feats, 'interior', Object.assign({ side: 'left' }, tag)));
        parts.push(makePart(row, k++, { o: [2 * cx - b.x0, b.y0, b.z0], u: '+z', v: '+y', n: '-x' }, feats, 'interior', Object.assign({ side: 'right' }, tag)));
      } else if (key.family === 'drawerbox:fb') {
        // 앞 · 뒤 — 측판 사이, 윗단은 측판 윗단 (사쿠리면 측판 − 18 높이라 우라 위에 선다)
        const yfb = b.y0 + d.sideH - d.fbH;
        parts.push(makePart(row, k++, { o: [cx - d.fbW / 2, yfb, b.zf - t], u: '+x', v: '+y', n: '+z' }, [], 'interior', Object.assign({ end: 'front' }, tag)));
        parts.push(makePart(row, k++, { o: [cx - d.fbW / 2, yfb, b.z0], u: '+x', v: '+y', n: '+z' }, [], 'interior', Object.assign({ end: 'back' }, tag)));
      } else if (key.family === 'drawerbox:bottom') {
        // 가운데. 일반은 밑면에 덮어 붙이고, 사쿠리는 양쪽 측판 홈에 끼운다
        parts.push(makePart(row, k++, { o: [cx - row.w / 2, yBottom, (b.z0 + b.zf) / 2 - row.h / 2], u: '+x', v: '+z', n: '+y' }, [], 'interior',
          Object.assign(sakuri ? { mount: 'groove' } : {}, tag)));
      } else {
        // 하단보강 — 밑판 아래 폭 가운데, 앞뒤로 눕힘 (u = 앞뒤 길이, v = 폭 60)
        parts.push(makePart(row, k++, { o: [cx - row.h / 2, yBottom - t, b.z0], u: '+z', v: '+x', n: '+y' }, [], 'interior', tag));
      }
    });
    return true;
  }

  /**
   * 도어 가로 자리 (왼쪽 끝 x, 장마다). 플래너: 칸 폭 − 갭 4 를 칸 가운데에 (좌우 2 씩), 양문은 가운데 갭 4.
   * 1장 = W − 4, 2장 = W/2 − 4 (BOM floor(W/n) − 4) 일 때만 — 그 밖의 장수·폭은 자리를 모른다 (null).
   */
  function doorXsOf(W, row) {
    const G = C.DOOR_GAP;
    if (row.qty === 1 && row.w === W - G) return [-W / 2 + G / 2];
    if (row.qty === 2 && row.w === Math.floor(W / 2) - G) return [-W / 4 - row.w / 2, W / 4 - row.w / 2];
    return null;
  }

  /**
   * 도어 세로 자리 (밑단 y). 플래너 addFrontPanel:
   *   상부장 — 도어 내림: 윗변 = 몸통 상단, 밑단이 (도어 H − 장H) 만큼 아래로 (BOM 장H + 내림).
   *            내림 0 (2026-11-03 하부장 위 수납장 「몸통과 같게」)이면 밑단 = 몸통 바닥
   *   하부장 — 목찬넬 상단 틈: 밑단 = 몸통 바닥, 윗변이 몸통 상단보다 내려옴 (BOM 장H − 30)
   *   갭만 둔 도어 (장H − 4) — 위아래 2 씩
   * 그 밖은 null.
   */
  function doorYOf(pos, H, h) {
    const G = C.DOOR_GAP;
    if (h === H - G) return G / 2;
    if (pos === 'upper' && h >= H) return H - h;
    if (pos === 'lower' && h < H) return 0;
    return null;
  }

  /**
   * 멍장 정면 자리 (corner.md §3.3·§3.5·§3.5.1). 벽(코너) 쪽 0 → 도어 쪽으로 u 를 잰다:
   *   [멍가림판 0 … 멍W−15][도어 자리 멍W−15 … 멍W+doorW] — 목대 15 는 도어 자리 안쪽 구조재라 도어가 덮는다.
   *   멍장이 라인의 어느 끝인지는 specs.secondaryStartSide (corner-engine seedCornerModules: 'left' 면 멍장이 맨 앞 =
   *   벽이 왼쪽, 도어가 오른쪽). 플래너 멍장은 모듈마다 `blindDoorRight` 를 싣는다 (2026-10-25 — 플래너가 아는 벽 쪽,
   *   구조 칸 순서 [멍][도어] 면 true). 실려 있으면 그것을 쓴다 — 품목 설정 하나로는 ㄷ자 두 멍장 · 벽이 오른쪽인 멍장을 못 적는다.
   *   멍 W + doorW 가 몸통 W 와 다르면 null (놓지 않는다).
   * @returns {{zoneW:number, doorW:number, doorRight:boolean, coverEnd:number, xOf:function}|null} xOf(u0,u1) = 그 구간의 왼쪽 x
   */
  function blindGeomOf(mod, W, item) {
    const zoneW = Number(mod.blindZoneW) || 0, doorW = Number(mod.doorW) || 0;
    if (!(zoneW > 0) || !(doorW > 0) || zoneW + doorW !== W) return null;
    const startSide = (item && item.specs && item.specs.secondaryStartSide) || 'left';
    const doorRight = typeof mod.blindDoorRight === 'boolean' ? mod.blindDoorRight : startSide !== 'right';
    const xw = doorRight ? -W / 2 : W / 2, s = doorRight ? 1 : -1;
    return {
      zoneW, doorW, doorRight,
      coverEnd: zoneW - C.BLIND_BATTEN_T,
      xOf: (u0, u1) => Math.min(xw + s * u0, xw + s * u1),
    };
  }

  /**
   * 좌대 상자 — 몸통 아래 (y −h … 0). 2026-10-20 사장님 카드 "뒤 맞춤" (붙박이장·키큰장 좌대 상자):
   *   상자 뒷면 = 몸통 뒷면, 앞이 50 들어간다 (그 자리에 걸레받이 18T, 32 남음). 측판은 전후판 사이, 중간보강은 폭 가운데.
   *   tags.side 를 쓰지 않는다 — 검사가 몸통 측판(side)으로 읽는다.
   * @param {Array} ped keyed 행 (pedestal:fb · pedestal:side · pedestal:brace)
   * @returns {{h:number, zFront:number}|null} 놓았으면 좌대 높이와 상자 앞면 z, 행이 이 짜임과 다르면 null (놓지 않는다)
   */
  function placePedestal(parts, ped, W, D) {
    const pfam = (f) => ped.filter((x) => x.key.family === f).map((x) => x.row);
    const fbs = pfam('pedestal:fb'), psides = pfam('pedestal:side'), braces = pfam('pedestal:brace');
    const fb = fbs[0], ps = psides[0], br = braces[0];
    const ok = fbs.length === 1 && psides.length === 1 && braces.length <= 1 && ped.length === 2 + braces.length
      && fb.qty === 2 && fb.w === W && ps.qty === 2 && ps.h === fb.h && ps.thickness === fb.thickness
      && ps.w + 2 * fb.thickness <= D && (!br || (br.qty === 1 && br.w === ps.w && br.h === fb.h));
    if (!ok) return null;
    const t = fb.thickness, h = fb.h, zb = -D / 2;
    const tag = (o) => Object.assign({ pedestal: true }, o);
    parts.push(makePart(fb, 0, { o: [-W / 2, -h, zb + t + ps.w], u: '+x', v: '+y', n: '+z' }, [], 'interior', tag({ end: 'front' })));
    parts.push(makePart(fb, 1, { o: [-W / 2, -h, zb], u: '+x', v: '+y', n: '+z' }, [], 'interior', tag({ end: 'back' })));
    parts.push(makePart(ps, 0, { o: [-W / 2, -h, zb + t], u: '+z', v: '+y', n: '+x' }, [], 'interior', tag({ end: 'left' })));
    parts.push(makePart(ps, 1, { o: [W / 2, -h, zb + t], u: '+z', v: '+y', n: '-x' }, [], 'interior', tag({ end: 'right' })));
    if (br) parts.push(makePart(br, 0, { o: [-br.thickness / 2, -h, zb + t], u: '+z', v: '+y', n: '+x' }, [], 'interior', tag()));
    return { h, zFront: zb + t + ps.w + t };
  }

  /**
   * 한 모듈의 몸통. 지원하지 못하면 null (행은 모두 unplaced 로).
   * @returns {{module:object, unplaced:Array}|null}
   */
  function shellOf(mk, mod, rows, opts, item) {
    // 2026-10-29: 속서랍 모듈 · 전면 · 좌우몰딩 (bom-interior-rules.js — 모듈 이름 끝 `-내부서랍모듈` · innerdrawer:*) 은 몸통 행과 섞지 않는다 — 아래 placeInnerDrawer 가 놓는다
    const isInnerRow = (x) => /-내부서랍모듈$/.test(String(x.row.module || '')) || !!(x.key && /^innerdrawer:/.test(x.key.family));
    const keyedAll = rows.map((r) => ({ row: r, key: keyOfRow(r) }));
    const innerHit = keyedAll.filter(isInnerRow);
    const keyed = keyedAll.filter((x) => !isInnerRow(x));
    const one = (fam) => keyed.filter((x) => x.key && x.key.family === fam);
    const sides = one('body:side'), bottoms = one('body:bottom');
    // 2026-12-09 대표님 「후드장은 지판 없이 · 앞쪽, 뒷쪽에 각 1개 씩 가로목대」 — 지판 없는 후드장은 보강목 행 비고로 안다 (bom-fixture-cabinet-rules NO_BOTTOM_NOTE).
    //   폭은 천판에서 읽는다 (천판 = 지판과 같은 W − 2T).
    const hoodOpen = !!(FixtureRules && FixtureRules.isNoBottomNote) && keyed.some((x) => x.key && x.key.family === 'body:band' && FixtureRules.isNoBottomNote(x.row.note));
    const hoodTops = hoodOpen ? one('body:top') : [];
    // 2026-10-25 사장님: 위 도어 + 아래 서랍은 두 몸통 — 서랍 모듈 행은 module 이름 끝이 `-서랍모듈` (extractors addLowerCarcassRows).
    //   서랍 모듈이 아래 (y 0 … drawerH), 도어 모듈이 그 위 (drawerH … H). 전면 · 박스 · 중간 목찬넬은 모듈 전체 좌표 그대로.
    const inDrawerMod = (r) => /-서랍모듈$/.test(String(r.module || ''));
    let grp = null;
    if (mod.isDrawer && sides.length === 2 && bottoms.length === 2) {
      const us = sides.find((x) => !inDrawerMod(x.row)), ds = sides.find((x) => inDrawerMod(x.row));
      if (!us || !ds || us.row.qty !== 2 || ds.row.qty !== 2 || !bottoms.some((x) => !inDrawerMod(x.row))) return null;
      grp = { door: { y0: ds.row.h, h: us.row.h, side: us.row }, drawer: { y0: 0, h: ds.row.h, side: ds.row } };
    } else if (hoodOpen) {
      if (sides.length !== 1 || sides[0].row.qty !== 2 || bottoms.length !== 0 || hoodTops.length !== 1) return null;
    } else if (sides.length !== 1 || sides[0].row.qty !== 2 || bottoms.length !== 1) return null;

    const side = grp ? grp.door.side : sides[0].row;
    const bottom = hoodOpen ? hoodTops[0].row : grp ? bottoms.find((x) => !inDrawerMod(x.row)).row : bottoms[0].row;   // 후드장은 천판이 폭의 근거 (아래에서 지판으로 놓지 않는다)
    const T = side.thickness;
    const D = side.w, H = grp ? grp.door.h + grp.drawer.h : side.h;
    const W = bottom.w + 2 * T;
    const sakuri = /sakuri/.test(String(side.note || ''));
    // 측판 앞 위 따내기 — 목찬넬 70×40 · C찬넬 65×28 (2026-12-09 대표님 「목찬넬과 같은 짜임」, 측판 비고에서 읽는다 — DrawerRules.channelNotchOfNote)
    const topNotch = DrawerRules.channelNotchOfNote(side.note);
    const chanTop = !!topNotch;
    const topNotchH = topNotch ? topNotch.topH : 0;
    // 띄움 시공 (2026-10-28 사장님 — 신발장): 바닥 줄 사쿠리 몸통은 상부장 짜임 — 도어가 몸통 밑으로 내려온다 (extractors addSimpleSakuriBox)
    const doorPos = sakuri && mod.pos === 'lower' && AsmRules.floatHOf(item && item.specs) > 0 ? 'upper' : mod.pos;
    const zBack = -D / 2, zFront = D / 2;
    // 2026-12-04 대표님 「도어는 18T + 5(도어와 모듈의 틈)」 — 도어 · 서랍 앞판 · 멍판 마감재 · 상몰딩 띠는 몸통 앞선에서 5 떨어진다
    const zDoor = zFront + C.DOOR_FRONT_GAP;
    const blind = String(mod.id).indexOf('corner-blind-') === 0;   // 멍장 — 정면은 멍가림판·마감재·도어, 안쪽에 ㄱ자 목대
    const bl = blind ? blindGeomOf(mod, W, item) : null;
    const panelZ0 = sakuri ? zBack + C.SAKURI_PANEL_D_MINUS : zBack;   // 천지판 뒤끝 (앞선 맞춤)
    const shelfZ0 = sakuri ? zBack + C.SAKURI_PANEL_D_MINUS : zBack;   // 선반은 뒤로 붙인다
    const parts = [], unplaced = [], pending = [];
    const mirrorRows = [];   // 키큰장 도어 전신거울 — 도어를 다 놓은 뒤 (placeMirror)
    const drawer = mod.isDrawer ? drawerOf(mod, H, T, opts, item && item.specs) : { layout: null, rules: null };
    const layout = drawer.layout;
    // 두 몸통이면 레이아웃이 같은 자리에서 나눴어야 한다 — 다르면 놓지 않는다 (지어내지 않는다)
    if (grp && !(layout && layout.split && layout.split.doorH === grp.door.h && layout.split.drawerH === grp.drawer.h)) return null;
    if (grp) {
      // 서랍 모듈 위 따내기 — 도어 밑 중간 목찬넬로 나눴으면 그 90 (목찬넬 손잡이일 때만, 측판 비고), 아니면 없다
      const drawerNotch = DrawerRules.channelNotchOfNote(grp.drawer.side.note);   // 서랍 모듈 측판 비고 「… 따내기 상단 90×40」 (C찬넬 65×28)
      grp.drawer.notch = layout.split.viaMid && drawerNotch && drawerNotch.midH > 0 ? drawerNotch.midH : 0;
      grp.drawer.notchD = drawerNotch ? drawerNotch.d : DR.CHANNEL_BASE_W;
      grp.door.notch = topNotchH;
      grp.door.notchD = topNotch ? topNotch.d : DR.CHANNEL_BASE_W;
    }
    /** 행이 속한 몸통 — y0 · h · 위 따내기 높이 (두 몸통이 아니면 모듈 전체) */
    const geomOf = (row) => (!grp ? { y0: 0, h: H, notch: topNotchH } : inDrawerMod(row) ? grp.drawer : grp.door);
    const boxes = drawerBoxesOf(layout, drawer.rules, W, D, H, T);
    const frontsOf = (kind) => (layout ? layout.fronts.filter((f) => f.kind === kind && f.h >= DR.MIN_FRONT_H) : []);
    // 2026-10-29 사장님 (간편 플래너 세로칸막이 · 속서랍): 사람이 정한 모듈 속 — 속서랍 구역은 지판 위, 처짐방지목은 그 상판 위부터 (bom-interior-rules.js)
    const interior = InteriorRules && !grp ? InteriorRules.normalize(mod.interior) : null;
    const innerZone = interior && interior.inner > 0 ? InteriorRules.innerZoneOf({ W, D, T, inner: interior.inner, doorCount: mod.doorCount, hingeSide: mod.hingeSide }) : null;
    // 2026-10-30 세로칸막이 — 나뉜 칸 · 칸막이 자리 (BOM 행과 같은 규칙 interiorLayoutOf, x 는 몸통 왼쪽 겉면부터)
    const divLayout = interior && interior.mids > 0
      ? InteriorRules.interiorLayoutOf({ H, W, D, T, shelves: Math.max(0, Math.round(Number(mod.shelfCount) || 0)), mids: interior.mids, cols: interior.cols, inner: interior.inner,
        xs: interior.xs, ys: interior.ys, topCut: topNotchH })
      : null;
    const braceLift = innerZone ? innerZone.totalH : 0;
    const skip = (row, reason) => unplaced.push({ rowPartId: row.partId, moduleKey: mk, part: row.part, qty: row.qty, reason });

    keyed.forEach(({ row, key }) => {
      if (!key) { skip(row, 'no-part-key'); return; }
      switch (key.family) {
        case 'body:side': {
          const feats = [];
          if (grp) {
            // 두 몸통 — 몸통마다 제 높이의 측판. 위 따내기는 그 몸통 상단, 중간 따내기는 서랍 모듈 안의 것만 (모듈 좌표 → 측판 좌표)
            const g = geomOf(row);
            if (g.notch) feats.push({ type: 'notch', u0: D - g.notchD, u1: D, v0: g.h - g.notch, v1: g.h, src: g === grp.door ? 'channel-top' : 'channel-mid' });
            if (g === grp.drawer && /중간/.test(String(row.note || ''))) {
              layout.channels.filter((c) => c.kind === 'mid').forEach((c) => {
                const v1 = H - c.y;
                if (v1 >= g.h) return;   // 나눈 자리의 따내기 = 서랍 모듈 위 따내기 (위에서 넣었다)
                feats.push({ type: 'notch', u0: D - c.notchD, u1: D, v0: v1 - c.notchH, v1, src: 'channel-mid' });
              });
            }
            parts.push(makePart(row, 0, { o: [-W / 2, g.y0, zBack], u: '+z', v: '+y', n: '+x' }, feats, 'exterior', { side: 'left' }));
            parts.push(makePart(row, 1, { o: [W / 2, g.y0, zBack], u: '+z', v: '+y', n: '-x' }, feats, 'exterior', { side: 'right' }));
            return;
          }
          if (sakuri) feats.push({ type: 'groove', face: 'inner', u0: C.SAKURI_FROM_BACK, u1: C.SAKURI_FROM_BACK + C.SAKURI_W, v0: 0, v1: H, depth: AsmRules.sakuriGrooveDepth(T), src: 'sakuri' });
          const rowNotch = DrawerRules.channelNotchOfNote(row.note);   // 목찬넬 70×40 · C찬넬 65×28 (2026-12-09)
          if (rowNotch) {
            feats.push({ type: 'notch', u0: D - rowNotch.d, u1: D, v0: H - rowNotch.topH, v1: H, src: 'channel-top' });
          }
          if (/중간/.test(String(row.note || ''))) {
            // 서랍장 중간 따내기 — 서랍 레이아웃의 중간 목찬넬 자리 (y 는 몸통 상단에서 아래로, 플래너 notchesOf)
            const mids = layout ? layout.channels.filter((c) => c.kind === 'mid') : [];
            if (mids.length) mids.forEach((c) => feats.push({ type: 'notch', u0: D - c.notchD, u1: D, v0: H - c.y - c.notchH, v1: H - c.y, src: 'channel-mid' }));
            else pending.push('channel-mid-notch');
          }
          // u 는 뒤→앞 (BOM 측판 L = 앞)
          parts.push(makePart(row, 0, { o: [-W / 2, 0, zBack], u: '+z', v: '+y', n: '+x' }, feats, 'exterior', { side: 'left' }));
          parts.push(makePart(row, 1, { o: [W / 2, 0, zBack], u: '+z', v: '+y', n: '-x' }, feats, 'exterior', { side: 'right' }));
          return;
        }
        case 'body:bottom':
          parts.push(makePart(row, 0, { o: [-W / 2 + T, geomOf(row).y0, panelZ0], u: '+x', v: '+z', n: '+y' }));
          return;
        case 'body:top':
          parts.push(makePart(row, 0, { o: [-W / 2 + T, H - T, panelZ0], u: '+x', v: '+z', n: '+y' }));
          return;
        case 'back': {
          const g = geomOf(row);
          const y0 = g.y0 + (g.h - row.h) / 2;
          const z0 = sakuri ? zBack + C.SAKURI_FROM_BACK : zBack - row.thickness;
          parts.push(makePart(row, 0, { o: [-row.w / 2, y0, z0], u: '+x', v: '+y', n: '+z' }, [], 'interior', { mount: sakuri ? 'groove' : 'behind-sides' }));
          return;
        }
        case 'body:brace': {
          // 두 몸통이면 도어 모듈 안 (지판 위). 두 몸통이 아닌 서랍 모듈(레이아웃 없음 등)은 자리를 모른다
          //   위 서랍 + 아래 도어 (한 몸통 — 2026-11-05 「아래 도어 칸에만」)는 지판 위 — BOM 길이가 서랍 밑에서 끝난다
          if (mod.isDrawer && !grp && mod.drawerLayout !== 'drawerTop') { skip(row, 'pending-owner D2'); return; }
          if (grp && inDrawerMod(row)) { skip(row, 'pending-owner D2'); return; }
          for (let k = 0; k < row.qty; k++) {
            // 폭 가운데, 앞면 = 측판 앞선, 지판 위 (속서랍이 있으면 그 상판 위 — braceLift)
            parts.push(makePart(row, k, { o: [-row.w / 2, geomOf(row).y0 + T + braceLift, zFront - row.thickness], u: '+x', v: '+y', n: '+z' }));
          }
          return;
        }
        case 'shelf':
          return;   // 아래에서 모듈 선반을 한꺼번에 높이 순으로
        case 'divider:v':
          return;   // 세로칸막이 — 아래에서 나뉜 칸 자리 순으로
        case 'body:band': {
          if (row.part === '밴드(보강목)') {
            // 2026-10-20 사장님: 상부장 보강목 2장은 사쿠리 홈 뒤 — 장의 맨 뒤, 판이 서서 뒤를 본다.
            //   아래 1장은 지판 바로 위, 위 1장은 천판 바로 아래.
            // 2026-12-09 대표님: 지판 없는 후드장은 3장 — 위 뒤(천판 바로 아래, 그대로) · 아래 뒤(측판 밑선) · 아래 앞(측판 앞선 · 측판 밑선). 모두 세운다
            if (hoodOpen) {
              if (!sakuri || row.qty !== 3) { skip(row, 'band-position-pending'); return; }
              parts.push(makePart(row, 0, { o: [-W / 2 + T, H - T - row.h, zBack], u: '+x', v: '+y', n: '+z' }, [], 'interior', { mount: 'behind-groove', at: 'top-back' }));
              parts.push(makePart(row, 1, { o: [-W / 2 + T, 0, zBack], u: '+x', v: '+y', n: '+z' }, [], 'interior', { mount: 'behind-groove', at: 'bottom-back' }));
              parts.push(makePart(row, 2, { o: [-W / 2 + T, 0, zFront - row.thickness], u: '+x', v: '+y', n: '+z' }, [], 'interior', { at: 'bottom-front' }));
              return;
            }
            if (!sakuri || row.qty !== 2) { skip(row, 'band-position-pending'); return; }
            //   판은 몸통과 상관없이 15T (2026-10-20 사장님 "15T 고정") — 홈 뒤 15 자리에 맞는다.
            [T, H - T - row.h].forEach((y0, k) => {
              parts.push(makePart(row, k, { o: [-W / 2 + T, y0, zBack], u: '+x', v: '+y', n: '+z' }, [], 'interior', { mount: 'behind-groove' }));
            });
            return;
          }
          // 하부장·키큰장 단 밴드 2장 (70 × W−2T, 몸통 T) — 2026-10-20 사장님 "뒤 눕힘, 두께는 몸통과 같게":
          //   천판 대신 상단 앞·뒤에 눕는다 (70 이 앞뒤 방향, 측판 사이). 앞 밴드는 목찬넬 ㄴ자 지면판 바로 아래
          //   (프로젝트 지침 — 처짐방지목 윗끝이 앞 밴드 아랫면에 닿는다, BOM bandH = H − 2T − 70), 목찬넬이 없으면
          //   윗면 = 몸통 상단 (bandH = H − 2T). 뒤 밴드는 윗면 = 몸통 상단, 뒤끝 — 사쿠리면 천지판처럼 홈 앞(panelZ0).
          // 2026-10-26 사장님: 개수대 · 가스대 (bom-fixture-cabinet-rules BAND) — 앞 밴드 50 은 보통 앞 밴드 자리에 눕고,
          //   뒤 밴드 70 은 뒤끝에 선다 (70 이 높이 방향, 윗면 = 몸통 상단, 뒷면 = 천지판 뒤끝 panelZ0). 행은 앞 · 뒤 한 장씩.
          if (FixtureRules && FixtureRules.hasStandingBackBand(mod) && row.part === '밴드' && row.qty === 1 && row.h === W - 2 * T && row.thickness === T) {
            const gs = geomOf(row);
            if (row.w === FixtureRules.FIXTURE_CABINET_RULES.BAND.FRONT_W) {
              parts.push(makePart(row, 0, { o: [-W / 2 + T, gs.y0 + gs.h - gs.notch - T, zFront - row.w], u: '+z', v: '+x', n: '+y' }, [], 'interior', { end: 'front' }));
              return;
            }
            if (row.w === C.BAND_W) {
              parts.push(makePart(row, 0, { o: [-W / 2 + T, gs.y0 + gs.h - row.w, panelZ0], u: '+y', v: '+x', n: '+z' }, [], 'interior', { end: 'back', stand: true }));
              return;
            }
          }
          if (row.part !== '밴드' || row.qty !== 2 || row.w !== C.BAND_W || row.h !== W - 2 * T || row.thickness !== T) { skip(row, 'band-position-pending'); return; }
          const gb = geomOf(row);   // 두 몸통이면 몸통마다 (서랍 모듈 앞 밴드는 그 위 따내기 아래)
          const yFront = gb.y0 + gb.h - gb.notch - T;
          parts.push(makePart(row, 0, { o: [-W / 2 + T, yFront, zFront - row.w], u: '+z', v: '+x', n: '+y' }, [], 'interior', { end: 'front' }));
          parts.push(makePart(row, 1, { o: [-W / 2 + T, gb.y0 + gb.h - T, panelZ0], u: '+z', v: '+x', n: '+y' }, [], 'interior', { end: 'back' }));
          return;
        }
        case 'door': {
          // 여닫이 도어 — 플래너 addFrontPanel 과 같은 자리 (mockup-structure.html, 3D 장면과 대조 시험).
          //   앞뒤: 측판 앞선에 붙어 밖으로 (z = D/2 … D/2 + 두께). 서랍장 도어는 서랍 레이아웃 몫 (PR9 다음).
          if (blind) {
            // 멍장 도어 — 목대를 덮는다 (corner.md §3.5.2): 자리 = doorW + 15, 재단 = 자리 − 4, 갭 좌우 2. 높이는 보통 도어와 같다.
            const yb = doorYOf(doorPos, H, row.h);
            if (!bl || row.qty !== 1 || row.w !== bl.doorW + C.BLIND_BATTEN_T - C.DOOR_GAP || yb == null) { skip(row, 'blind-layout-unknown'); return; }
            const u0 = bl.coverEnd + C.DOOR_GAP / 2;
            parts.push(makePart(row, 0, { o: [bl.xOf(u0, u0 + row.w), yb, zDoor], u: '+x', v: '+y', n: '+z' }, [], 'exterior', { doorIdx: 0, blind: 'door' }));
            return;
          }
          const xs = doorXsOf(W, row);
          let y0 = doorYOf(doorPos, H, row.h);
          // 2026-12-07 합친 도어 (키큰장 단) — 몸통보다 긴 도어 한 장이 위 단들 앞까지 덮는다. 밑단은 합치기 전 그 단 도어 자리 (BOM 과 같은 답)
          const merged = tallDoorMergeOf(mod, opts, item && item.specs);
          if (merged && merged.merged && merged.role === 'door') y0 = row.h === merged.doorH ? merged.y0 : null;
          if (mod.isDrawer) {
            // 서랍장 도어 — 레이아웃 전면 (플래너 frontSpanOf: 몸통 상단에서 아래로 잰 y0..y1 을 뒤집는다)
            const f = frontsOf('door');
            y0 = f.length === 1 && f[0].h === row.h ? H - f[0].y1 : null;
          }
          if (!xs || y0 == null) { skip(row, 'door-layout-unknown'); return; }
          xs.forEach((x0, k) => parts.push(makePart(row, k, { o: [x0, y0, zDoor], u: '+x', v: '+y', n: '+z' }, [], 'exterior', { doorIdx: k })));
          return;
        }
        case 'drawer': {
          // 서랍 전면 — 레이아웃 전면 중 같은 높이의 것을 위에서부터 (BOM 은 같은 높이끼리 한 행). 가로 W − 4 가운데.
          const fs = frontsOf('drawer').filter((f) => f.h === row.h);
          if (!layout || row.w !== W - C.DOOR_GAP || fs.length !== row.qty) { skip(row, 'drawer-layout-unknown'); return; }
          fs.forEach((f, k) => parts.push(makePart(row, k, { o: [-W / 2 + C.DOOR_GAP / 2, H - f.y1, zDoor], u: '+x', v: '+y', n: '+z' }, [], 'exterior', { drawerIdx: layout.fronts.indexOf(f) })));
          return;
        }
        case 'channel:mid-front':
        case 'channel:mid-back': {
          // 서랍장 중간 목찬넬 ㄴ자 — 따낸 자리 바닥에 지면판, 그 위 따낸 자리 안쪽 끝에 전면판 (플래너 addMidChannels)
          const mids = layout ? layout.channels.filter((c) => c.kind === 'mid') : [];
          if (mids.length !== row.qty || row.h !== W) { skip(row, 'drawer-layout-unknown'); return; }
          // 측판에 중간 따내기 비고가 없으면(찬넬·손잡이 등 목찬넬이 아닌 서랍장) ㄴ자를 놓을 자리가 없다 — 측판에 파고든다.
          //   두 몸통이면 중간 따내기는 서랍 모듈 측판 비고에 있다 (2026-10-25)
          if (!/중간|상단 90/.test(String((grp ? grp.drawer.side : side).note || ''))) { skip(row, 'channel-layout-unknown'); return; }
          const face = key.family === 'channel:mid-front';
          mids.forEach((c, k) => {
            const yb = H - c.y - c.notchH;   // 따낸 자리 바닥
            const z0 = zFront - c.notchD;
            parts.push(makePart(row, k, face
              ? { o: [-W / 2, yb + row.thickness, z0], u: '+y', v: '+x', n: '+z' }
              : { o: [-W / 2, yb, z0], u: '+z', v: '+x', n: '+y' }, [], 'exterior', { channel: 'mid', mid: k }));
          });
          return;
        }
        case 'drawerbox:fb':
        case 'drawerbox:side':
        case 'drawerbox:bottom':
        case 'drawerbox:brace': {
          if (!boxes || !placeBoxRow(parts, row, key, boxes, !!drawer.rules.sakuri, rows)) skip(row, 'drawer-layout-unknown');
          return;
        }
        case 'channel:front':
        case 'channel:back': {
          // 키큰장 단의 상단 목찬넬 ㄴ자 — 그 단의 모듈 폭 (sink.md §5.1). 싱크 하부장의 목찬넬은 품목 행(run-part)이라 여기 오지 않는다.
          //   측판 따내기(70×40) 바닥에 지면판 40, 그 위 따낸 자리 안쪽 끝에 전면판 52 (붙박이장 서랍모듈 상단 ㄴ자와 같다).
          const face = key.family === 'channel:front';
          if (!chanTop || row.qty !== 1 || row.h !== W || row.w !== (face ? DR.CHANNEL_TOP_FACE_H : DR.CHANNEL_BASE_W) || row.thickness !== DR.CHANNEL_T) { skip(row, 'channel-layout-unknown'); return; }
          const yb = H - DR.CHANNEL_TOP_NOTCH_H, z0 = zFront - DR.CHANNEL_BASE_W;
          parts.push(makePart(row, 0, face
            ? { o: [-W / 2, yb + row.thickness, z0], u: '+y', v: '+x', n: '+z' }
            : { o: [-W / 2, yb, z0], u: '+z', v: '+x', n: '+y' }, [], 'exterior', { channel: 'top' }));
          return;
        }
        case 'pedestal:fb':
        case 'pedestal:side':
        case 'pedestal:brace':
        case 'kick':
          return;   // 아래에서 좌대 상자를 한꺼번에
        case 'rice:shelf':
        case 'rice:batten':
        case 'rice:front':
        case 'rice:hinge-batten':
          return;   // 아래에서 밥솥장 슬라이딩 선반을 한꺼번에 (도어가 달린 밥솥장 — 일반 장 몸통)
        case 'rice:top-batten':
          if (!placeRiceTopBattens(parts, row, { W, H, zFront, zBack })) skip(row, 'rice-top-batten-layout-unknown');
          return;
        case 'blind': {
          // 멍가림판 MDF 3T — 멍 W − 목대 15 × 몸통 H, 벽 쪽 끝부터. 2026-12-04: 도어 틈 5 안, 마감재 바로 뒤 (z D/2 + 2 … D/2 + 5)
          //   2026-10-27 사장님: 목찬넬 하부 멍장은 따내기 아래까지 (H − 70, 밑단 = 몸통 바닥) — 목찬넬이 멍 구간을 지나 코너까지
          const coverLow = chanTop && row.h === H - topNotchH;
          if (!bl || row.qty !== 1 || row.w !== bl.coverEnd || (row.h !== H && !coverLow)) { skip(row, 'blind-layout-unknown'); return; }
          //   마감재가 없는 멍판(키큰장 EP 18T)은 그 자체가 앞면 — 도어 앞면에 맞춘다 (도어 행 두께, 없으면 마감재 뒤 자리)
          const finOn = keyed.some((x) => x.key && x.key.family === 'blindfin');
          const doorRow = keyed.find((x) => x.key && x.key.family === 'door');
          const coverZ = !finOn && doorRow ? zDoor + doorRow.row.thickness - row.thickness : zDoor - row.thickness;
          parts.push(makePart(row, 0, { o: [bl.xOf(0, bl.coverEnd), 0, coverZ], u: '+x', v: '+y', n: '+z' }, [], 'exterior', { blind: 'cover' }));
          return;
        }
        case 'blindfin': {
          // 멍판 마감재 (휠라·몰딩) 150 × H × 18 — 멍가림판 위에 겹쳐 붙는다, 도어 쪽 끝 맞춤 (자리 60 + 겹침 90, §3.3.1·§3.5.1)
          //   2026-12-04: 앞면 = 도어 앞면 (z D/2 + 5 … D/2 + 23)
          //   2026-10-27 사장님: 휠라는 옆 멍장 도어와 같은 높이 — 하부 멍장은 도어처럼 밑단 = 몸통 바닥, H − 30 (목찬넬 틈). 몰딩은 H 그대로
          //   상부 멍장 휠라는 도어처럼 윗변 = 몸통 상단, 밑단이 내림만큼 아래 (H + 15, doorYOf 상부와 같다)
          const fillerLow = mod.pos === 'lower' && row.part === '휠라(멍판)' && row.h > 0 && row.h < H;
          const fillerDrop = mod.pos === 'upper' && row.part === '휠라(멍판)' && row.h > H;
          if (!bl || row.qty !== 1 || row.w !== C.BLIND_FINISH_W || (row.h !== H && !fillerLow && !fillerDrop)) { skip(row, 'blind-layout-unknown'); return; }
          parts.push(makePart(row, 0, { o: [bl.xOf(bl.coverEnd - row.w, bl.coverEnd), fillerDrop ? H - row.h : 0, zDoor], u: '+x', v: '+y', n: '+z' }, [], 'exterior', { blind: 'finish' }));
          return;
        }
        case 'body:batten-front':
        case 'body:batten-side': {
          // ㄱ자 경첩목대 (corner.md §3.5.0) — 2026-10-22 사장님 "천판과 지판 사이에 들어감 … 목찬넬이면 따내기 70 + 밴드 = 상단에서
          //   빠진 높이": 지판 윗면(y T)에서 천판 밑(H−T), 목찬넬 몸통은 따내기 아래 앞 밴드 밑(H−T−70)까지 — 높이 = 밴드와 같다.
          //   앞다리 60×15T 는 멍판 바로 뒤(z D/2−15…D/2) 정면과 나란히, 도어 쪽 끝이 옆다리 바깥면(u coverEnd+15) 에서 멍 쪽으로 60.
          //   옆다리 60×15T 는 도어 쪽 끝(u coverEnd…coverEnd+15) 깊이 방향, 앞다리 뒤(z D/2−75…D/2−15). 앞선에서 75 (§3.5.0).
          const legH = H - 2 * T - topNotchH;
          if (!bl || row.qty !== 1 || row.w !== C.BLIND_BATTEN_LEG || row.thickness !== C.BLIND_BATTEN_T || row.h !== legH) { skip(row, 'blind-layout-unknown'); return; }
          const uEnd = bl.coverEnd + C.BLIND_BATTEN_T;
          if (key.family === 'body:batten-front') {
            parts.push(makePart(row, 0, { o: [bl.xOf(uEnd - row.w, uEnd), T, zFront - row.thickness], u: '+x', v: '+y', n: '+z' }, [], 'interior', { blind: 'batten-front' }));
          } else {
            parts.push(makePart(row, 0, { o: [bl.xOf(bl.coverEnd, uEnd), T, zFront - row.thickness - row.w], u: '+z', v: '+y', n: '+x' }, [], 'interior', { blind: 'batten-side' }));
          }
          return;
        }
        case 'mirror':
          mirrorRows.push(row);   // 도어를 다 놓은 뒤 그 도어 앞면에 (placeMirror)
          return;
        case 'molding': {
          // 키큰장 상부단 상몰딩 띠 (MDF 18T, 몰딩H × W) — 2026-10-20 카드 "도어 앞면 맞춤":
          //   몸통 위에 올라서고(y H…H+몰딩H), 띠 앞면 = 도어 앞면(z D/2+5+18), 띠 뒷면 = 도어 뒷면(z D/2+5 — 2026-12-04 도어 틈).
          //   도어 두께 = 띠 두께 18 이라 도어 바로 위에 같은 면으로 선다. 3D(addCrownMolding)가 D+18 통판으로 그리는 것은
          //   BOM 과 다른 그림이고 자재 근거가 아니다.
          if (row.qty !== 1 || row.h !== W) { skip(row, 'molding-layout-unknown'); return; }
          parts.push(makePart(row, 0, { o: [-W / 2, H, zDoor], u: '+y', v: '+x', n: '+z' }, [], 'exterior', { molding: true }));
          return;
        }
        default:
          skip(row, 'not-yet');
      }
    });

    // 좌대 상자 + 걸레받이 — 키큰장 바닥 단 (sink.md §5.1, 상자 구성은 붙박이장과 같다). 자리는 2026-10-20 사장님 카드
    //   "뒤 맞춤" (붙박이장·키큰장): 상자 뒷면 = 몸통 뒷면, 앞이 50 들어가고 그 자리에 걸레받이 MDF 18T (상자 앞면에 붙어 선다, 앞에 32 남음).
    const ped = keyed.filter((x) => x.key && /^pedestal:/.test(x.key.family));
    const kicks = keyed.filter((x) => x.key && x.key.family === 'kick');
    const pd = ped.length ? placePedestal(parts, ped, W, D) : null;
    if (ped.length && !pd) ped.forEach((x) => skip(x.row, 'pedestal-layout-unknown'));
    kicks.forEach(({ row }) => {
      if (!pd || row.qty !== 1 || row.h !== W || row.w !== pd.h) { skip(row, 'pedestal-layout-unknown'); return; }
      parts.push(makePart(row, 0, { o: [-W / 2, -pd.h, pd.zFront], u: '+y', v: '+x', n: '+z' }, [], 'exterior', { pedestal: true, kick: true }));
    });
    // 2026-10-25 사장님: 도어가 달린 밥솥장 슬라이딩 선반 — 지판 윗면 = T, 몸통 앞선 = 측판 앞끝
    const rice = placeRiceShelf(parts, keyed, { W, D, T, floorY: T, zFront }, mod, skip);

    // 선반 — 높이는 부르는 쪽(플래너 구조 s.shelves)이 넘긴다. 개수가 BOM 과 다르면 놓지 않는다.
    //   세로칸막이로 나뉜 칸이면 칸마다 (폭 = 그 칸 폭인 행에서, 높이 = 규칙 interiorLayoutOf — BOM 과 같은 셈)
    const shelfRows = one('shelf').map((x) => x.row);
    const shelfQty = shelfRows.reduce((s, r) => s + r.qty, 0);
    if (shelfQty > 0 && divLayout) {
      const left = new Map(shelfRows.map((r) => [r, r.qty]));
      const used = new Map();
      const picks = [];
      divLayout.cols.forEach((c) => c.ys.forEach((yc) => {
        const r = shelfRows.find((x) => x.w === c.w && left.get(x) > 0);
        if (!r) { picks.push(null); return; }
        left.set(r, left.get(r) - 1);
        picks.push({ r, k: used.get(r) || 0, x0: c.x0, yc });
        used.set(r, (used.get(r) || 0) + 1);
      }));
      if (picks.some((p) => !p) || [...left.values()].some((n) => n !== 0)) shelfRows.forEach((r) => skip(r, 'shelf-layout-unknown'));
      else picks.forEach((p, i) => parts.push(makePart(p.r, p.k, { o: [-W / 2 + p.x0, p.yc - p.r.thickness / 2, shelfZ0], u: '+x', v: '+z', n: '+y' }, [], 'interior', { shelfIdx: i })));
    } else if (shelfQty > 0) {
      const ys = opts.shelfY && opts.shelfY[mk];
      if (!Array.isArray(ys) || ys.length !== shelfQty) {
        shelfRows.forEach((r) => skip(r, 'shelf-height-unknown'));
      } else {
        const sorted = ys.slice().sort((a, b) => a - b);
        let i = 0;
        shelfRows.forEach((r) => {
          for (let k = 0; k < r.qty; k++, i++) {
            const yc = sorted[i];
            parts.push(makePart(r, k, { o: [-W / 2 + T, yc - r.thickness / 2, shelfZ0], u: '+x', v: '+z', n: '+y' }, [], 'interior', { shelfIdx: i }));
          }
        });
      }
    }

    // 세로칸막이 (2026-10-30 사장님 「중간판을 세로칸막이로」 — bom-interior-rules.js): 측판처럼 선다 — 왼쪽 면 = 나뉜 칸 사이 (divs[i].x0),
    //   밑단 = 지판 · 속서랍 상판 윗면 (divY0), 뒤끝 = 천지판 뒤끝(panelZ0), 깊이 = 행 가로 (천지판 깊이 — 앞까지). 장수가 규칙과 다르면 놓지 않는다
    const divRows = one('divider:v').map((x) => x.row);
    const divQty = divRows.reduce((s, r) => s + r.qty, 0);
    if (divQty > 0) {
      if (!divLayout || divLayout.divs.length !== divQty) divRows.forEach((r) => skip(r, 'divider-layout-unknown'));
      else {
        let i = 0;
        divRows.forEach((r) => {
          for (let k = 0; k < r.qty; k++, i++) {
            parts.push(makePart(r, k, { o: [-W / 2 + divLayout.divs[i].x0, divLayout.divY0, panelZ0], u: '+z', v: '+y', n: '+x' }, [], 'interior', { divIdx: i }));
          }
        });
      }
    }
    // 속서랍 (2026-10-29 사장님 — 붙박이장 속서랍 규칙): 모듈 밑면 = 지판 윗면, 가로 가운데, 전면 = 앞선 − 70 (placeInnerDrawer)
    const innerBoxes = [];
    if (innerHit.length) {
      const placedInner = innerZone && !innerZone.errors.length
        ? placeInnerDrawer(parts, innerHit, Object.assign({}, innerZone, { y0: T }), { W, D, T }, innerBoxes) : new Set();
      innerHit.forEach(({ row }) => { if (!placedInner.has(row)) skip(row, 'inner-drawer-layout-unknown'); });
    }

    mirrorRows.forEach((row) => { if (!placeMirror(parts, row, mod)) skip(row, 'mirror-door-unknown'); });

    const kind = mod.type === 'tall' ? 'tall' : mod.pos;
    return {
      module: {
        moduleKey: mk,
        moduleId: String(mod.id),
        kind,
        box: { W, H, D, T },
        sakuri,
        blind: bl ? { zoneW: bl.zoneW, doorW: bl.doorW, doorRight: bl.doorRight } : null,
        place: (opts.place && opts.place[mk]) || null,
        parts,
        // 서랍 박스 자리 (레일 철물이 쓴다) — x0 = 박스 왼쪽 끝, y0 = 측판 밑단, zf·z0 = 앞·뒤끝
        drawerBoxes: boxes ? boxes.map((b) => Object.assign({ x0: b.x0, y0: b.y0, zf: b.zf, z0: b.z0, outerW: b.dims.outerW, railLength: b.dims.railLength, rail: b.rail || layout.rail },
          // 칸 레일 높이를 정한 박스만 (2026-12-03) — 플래너가 그 칸 값 · 넘침을 보인다
          b.railY != null ? { railY: b.railY, railYAuto: b.railYAuto, over: b.over } : {}))
          : rice.box ? [rice.box] : innerBoxes,
        pending,
      },
      unplaced,
    };
  }

  /**
   * 내부 서랍장 (속서랍) 모듈 놓기 — 규칙 파일 배치(innerDrawerLayout)의 모듈. 붙박이장 통(wardrobeOf)과 일반 장 속서랍(shellOf, 2026-10-29
   *   bom-interior-rules.js)이 같이 쓴다. z = innerDrawerLayout 결과 + y0 (모듈 밑면 = 몸통 지판 윗면).
   * @param {Array} innerHit 그 모듈의 속서랍 행 ({row, key} — module 이름 끝 `-내부서랍모듈` 또는 innerdrawer:* 부재)
   * @param {{W:number, D:number, T:number}} box 몸통 폭 · 깊이 · 두께 (가로 가운데 · 앞선 기준)
   * @param {Array} boxesOut 레일 철물 자리 — 놓은 박스를 더한다
   * @returns {Set} 놓은 행
   */
  function placeInnerDrawer(parts, innerHit, z, box, boxesOut) {
    const { W, D, T } = box;
    const placed = new Set();
    const groupOf = (r) => { const m = String(r.module || '').match(WARDROBE_GROUP_RE); return m ? m[1] : ''; };
    const I = WardrobeRules.WARDROBE_RULES.INNER_DRAWER;
    const one = (fam, g) => { const h = innerHit.filter((x) => x.key.family === fam && (g == null || groupOf(x.row) === g)); return h.length === 1 ? h[0].row : null; };
    const side = one('body:side', '내부서랍모듈'), bottom = one('body:bottom', '내부서랍모듈'), band = one('body:band', '내부서랍모듈');
    const back = one('back', '내부서랍모듈'), topP = one('top', '내부서랍모듈'), molding = one('innerdrawer:molding');
    const fronts = innerHit.filter((x) => x.key.family === 'innerdrawer:front').map((x) => x.row);
    const t = z.frontT;
    const zFace = D / 2 - I.FRONT_SETBACK;            // 도어·몰딩 앞면, 상판 앞선
    const zMod = zFace - t;                          // 모듈 앞선
    const mW = z.moduleW, mH = z.moduleH, mD = z.moduleD, y0 = z.y0;
    // 몰딩은 경첩 쪽만 (2026-11-01 사장님 — 규칙 파일 innerMoldingSidesOf): 몰딩이 없는 쪽은 모듈이 통 측판에 붙어 가운데가 mx 만큼 비킨다
    const sides = Array.isArray(z.moldingSides) && z.moldingSides.length ? z.moldingSides : ['left', 'right'];
    const mx = Number(z.moduleX) || 0;
    const frontHs = z.fronts.map((f) => f.h).sort((a, b) => a - b);
    const rowHs = [].concat(...fronts.map((r) => new Array(r.qty).fill(r.h))).sort((a, b) => a - b);
    const ok = side && side.qty === 2 && side.w === mD && side.h === mH && side.thickness === t
      && bottom && bottom.w === mW - 2 * t && bottom.h === z.panelD
      && band && band.qty === 2 && band.w === mW - 2 * t && band.h === I.BAND_H
      && back && back.w === mW - I.BACK_FLAT_W_MINUS && back.h === mH - I.BACK_H_MINUS && !I.SIDE_SAKURI
      && topP && topP.w === z.topPanelW && topP.h === z.topPanelD
      && molding && molding.qty === sides.length && molding.w === z.moldingH && molding.h === z.moldingW
      && fronts.every((r) => r.w === z.frontW) && rowHs.join() === frontHs.join()
      && z.topPanelW <= W - 2 * T && zMod - mD >= -D / 2;
    if (ok) {
      // 검사는 몸통마다 측판·뒷판을 본다 — 내부 서랍장은 따로 만드는 몸통이라 carcass 'inner'
      const tag = (o) => Object.assign({ innerDrawer: true, carcass: 'inner' }, o || {});
      parts.push(makePart(side, 0, { o: [mx - mW / 2, y0, zMod - mD], u: '+z', v: '+y', n: '+x' }, [], 'interior', tag({ side: 'left' })));
      parts.push(makePart(side, 1, { o: [mx + mW / 2, y0, zMod - mD], u: '+z', v: '+y', n: '-x' }, [], 'interior', tag({ side: 'right' })));
      parts.push(makePart(bottom, 0, { o: [mx - mW / 2 + t, y0, zMod - z.panelD], u: '+x', v: '+z', n: '+y' }, [], 'interior', tag()));
      parts.push(makePart(band, 0, { o: [mx - band.w / 2, y0 + mH - t, zMod - band.h], u: '+x', v: '+z', n: '+y' }, [], 'interior', tag({ end: 'front' })));
      parts.push(makePart(band, 1, { o: [mx - band.w / 2, y0 + mH - t, zMod - mD], u: '+x', v: '+z', n: '+y' }, [], 'interior', tag({ end: 'back' })));
      // 뒷판 — 측판 뒤 덮음 (사쿠리 없음), 위아래 가운데
      parts.push(makePart(back, 0, { o: [mx - back.w / 2, y0 + (mH - back.h) / 2, zMod - mD - back.thickness], u: '+x', v: '+y', n: '+z' }, [], 'interior', tag({ mount: 'behind-sides' })));
      // 상판 — 모듈 위, 통 내경 폭으로 좌우 몰딩까지 덮는다. 앞선 = 앞선 − 70, 뒤로 뻗는다
      parts.push(makePart(topP, 0, { o: [-topP.w / 2, y0 + mH, zFace - topP.h], u: '+x', v: '+z', n: '+y' }, [], 'interior', tag({ panel: 'top' })));
      // 좌우몰딩 — 모듈 옆 60 자리에 앞을 보고 선다 (u = 높이, v = 폭 60). 경첩 쪽만 — 왼쪽은 통 내경 왼끝, 오른쪽은 오른끝에서 60
      sides.forEach((s, k) => parts.push(makePart(molding, k, { o: [s === 'left' ? mx - mW / 2 - z.moldingW : mx + mW / 2, y0, zMod], u: '+y', v: '+x', n: '+z' }, [], 'exterior', tag({ end: s }))));
      // 서랍 도어 — 아래에서 위로 (f.y0 는 frontY0 위), 가로 가운데
      const pool = fronts.map((r) => ({ r, k: 0 }));
      z.fronts.forEach((f) => {
        const slot = pool.find((p) => p.r.h === f.h && p.k < p.r.qty);
        parts.push(makePart(slot.r, slot.k++, { o: [mx - z.frontW / 2, y0 + z.frontY0 + f.y0, zMod], u: '+x', v: '+y', n: '+z' }, [], 'exterior', tag({ drawerIdx: f.idx })));
      });
      [side, bottom, band, back, topP, molding].concat(fronts).forEach((r) => placed.add(r));

      // 박스 — 2026-10-20 사장님 카드 "싱크 규칙 바닥+30": 서랍 자리 = 자기 도어 높이 구간 (맨 아래는 지판 윗면부터),
      //   측판 밑단 = 그 바닥 + 레일 아래 여유, 가로 가운데, 앞끝 = 모듈 앞선. 치수는 규칙 파일 박스 (innerDrawerBoxOf).
      const ys = z.fronts.map((f) => y0 + z.frontY0 + f.y0);
      const boxes = [];
      z.fronts.forEach((f, i) => {
        const b = z.boxes[i];
        if (!b || b.idx !== f.idx) return;
        const rail = DR.RAIL_CLEARANCE[b.rail];
        const bottomY = i === 0 ? y0 + t : ys[i];
        const topY = i < z.fronts.length - 1 ? ys[i + 1] : y0 + mH - t;   // 맨 위는 눕힌 밴드 아랫면
        const by = bottomY + rail.below;
        if (by + b.sideH + rail.above > topY) return;
        boxes.push({ size: b.size, dims: b, x0: mx - b.outerW / 2, y0: by, zf: zMod, z0: zMod - b.sideL });
      });
      if (boxes.length === z.fronts.length) {
        const boxHit = innerHit.filter((x) => groupOf(x.row) === '내부서랍모듈' && /^drawerbox:/.test(x.key.family));
        const boxRowsOf = boxHit.map((x) => x.row);
        const placedBox = boxHit.filter(({ row, key }) => {
          const n0 = parts.length;
          if (!placeBoxRow(parts, row, key, boxes, false, boxRowsOf)) return false;
          for (let k = n0; k < parts.length; k++) Object.assign(parts[k].tags, { innerDrawer: true });
          return true;
        });
        placedBox.forEach((x) => placed.add(x.row));
        if (placedBox.length) boxes.forEach((b) => boxesOut.push({ x0: b.x0, y0: b.y0, zf: b.zf, z0: b.z0, outerW: b.dims.outerW, railLength: b.dims.railLength, rail: b.dims.rail, innerDrawer: true }));
      }
    }
    return placed;
  }

  /** 붙박이장 통의 몸통 묶음 — BOM 행의 module 이름 끝 (extractWardrobe: `${name}-상부장` · `-하부장` · `-서랍모듈`, 긴옷 통은 이름 그대로). */
  const WARDROBE_GROUP_RE = /-(상부장|하부장|서랍모듈|내부서랍모듈|좌대)$/;
  /** 아래→위 쌓는 순서 — 규칙 파일 layoutWardrobeModule: 외부 서랍 몸통이 맨 아래(y0 = 0), 그 위에 캐비닛 (cabinetsOf 0 = 하부장). */
  const WARDROBE_STACK = ['서랍모듈', '하부장', '', '상부장'];

  /**
   * 붙박이장 통 하나 — 몸통이 여럿이다 (2단 = 하부장 + 상부장, 외부 서랍 = 서랍모듈 몸통이 맨 아래).
   * 몸통마다 측판·천판·지판·뒷판은 싱크 몸통과 같은 짜임 (사쿠리면 홈 · 천지판 D − 18, 아니면 뒤에 덮음 · 측판 깊이).
   * 선반 높이 — 통 구조 블록(mod.wardrobe)이 있으면 규칙 파일 배치(layoutWardrobeModule)의 선반 자리,
   *   없는 옛 설계는 wardrobe.md §6 (shelfPositions: 긴옷은 상단 315 아래 첫 선반, 그 밖은 균등).
   * 선반은 싱크와 같이 천지판 뒤끝에 맞춘다 (§6 "천저판보다 70 짧게 — 전면 여유").
   * 도어는 좌대를 덮고 바닥에서 20, 외부 서랍 통은 서랍 몸통 위부터 (2026-10-20 카드). 서랍도어는 1~3단 (목찬넬 틈 30, 그 밖 전면 사이 4).
   *   외부 서랍 몸통은 천판이 없고 (카드 "천판 빼기") 측판 따내기 자리에 목찬넬 ㄴ자 (EP) 를 놓는다.
   *   외부 서랍 박스는 싱크 서랍 박스 짜임 (카드 "싱크 규칙"). 내부 서랍장은 도어 앞면 = 앞선 − 70 (카드 "도어 앞선−70").
   *   내부 서랍장 박스는 서랍 자리 바닥 + 30 (카드 "싱크 규칙 바닥+30").
   *   아직 자리를 정하지 않은 행: 서랍모듈 밴드, 규칙 블록이 없는 옛 내부 서랍. 좌대는 뒤 맞춤 (2026-10-20 카드). 칸막이는 규칙 파일 배치가 있을 때만 (없으면 'divider-layout-unknown').
   * @returns {{module:object, unplaced:Array}|null}
   */
  function wardrobeOf(mk, mod, rows, opts, item) {
    const keyed = rows.map((r) => ({ row: r, key: keyOfRow(r) }));
    const groupOf = (r) => { const m = String(r.module || '').match(WARDROBE_GROUP_RE); return m ? m[1] : ''; };
    const parts = [], unplaced = [], pending = [];
    const skip = (row, reason) => unplaced.push({ rowPartId: row.partId, moduleKey: mk, part: row.part, qty: row.qty, reason });

    // 몸통 — 측판 행이 있는 묶음
    const cars = [];
    for (const g of WARDROBE_STACK) {
      const mine = keyed.filter((x) => x.key && groupOf(x.row) === g);
      const fam = (f) => mine.filter((x) => x.key.family === f).map((x) => x.row);
      const sides = fam('body:side');
      if (!sides.length) continue;
      const tops = fam('body:top'), bottoms = fam('body:bottom'), backs = fam('back');
      // 서랍모듈은 천판이 없다 (2026-10-20 사장님 카드 "천판 빼기" — 싱크처럼 밴드만, 앞 위는 상단 목찬넬 ㄴ자)
      const topCount = g === '서랍모듈' ? 0 : 1;
      if (sides.length !== 1 || sides[0].qty !== 2 || tops.length !== topCount || bottoms.length !== 1 || backs.length !== 1) return null;
      const side = sides[0];
      const sakuri = /sakuri/.test(String(side.note || ''));
      const T = side.thickness, D = side.w;
      const top = tops[0] || null;
      if ((top && (top.w !== bottoms[0].w || top.h !== bottoms[0].h)) || bottoms[0].h !== D - (sakuri ? C.SAKURI_PANEL_D_MINUS : 0)) return null;
      cars.push({ group: g, rows: mine, side, top, bottom: bottoms[0], back: backs[0], sakuri, T, D, H: side.h, W: bottoms[0].w + 2 * T });
    }
    if (!cars.length || cars.some((c) => c.W !== cars[0].W || c.D !== cars[0].D || c.T !== cars[0].T)) return null;
    const { W, D, T } = cars[0];
    let y = 0;
    cars.forEach((c) => { c.y0 = y; y += c.H; });

    const ped = keyed.filter((x) => x.key && groupOf(x.row) === '좌대');
    const pedH = ped.length ? ped[0].row.h : 0;
    const drawerCar = cars.find((c) => c.group === '서랍모듈');

    // 외부 서랍 전면 자리 — 좌대를 덮고 바닥에서 20 위부터 쌓는다. 목찬넬 틈 30 자리 (2026-10-20 사장님):
    //   2단은 서랍마다 위에 하나씩, 그 밖은 목찬넬 손잡이 규칙 그대로 (서랍 규칙 assignChannels: 상단 1 + 중간 최소).
    //   목찬넬 없는 전면 사이는 싱크 규칙대로 4 (2026-10-20 카드 "4 띄움", 3단 342 × 3).
    //   BOM 은 단수 3 까지 단수만큼 전면을 낸다. 전면을 내림한 나머지가 있으면 맨 위 틈에 남는다.
    //   ys 아래→위, midBelow[i] — 위→아래 전면 i 와 i+1 사이에 틈. 측판 따내기가 같은 자리를 쓴다.
    const extFronts = (() => {
      const hit = keyed.filter((x) => x.key && x.key.family === 'drawer' && groupOf(x.row) === '서랍모듈');
      if (hit.length !== 1) return null;
      const row = hit[0].row, n = row.qty;
      if (!drawerCar || !pedH || n < 1 || n > 3 || row.w !== W - C.DOOR_GAP) return null;
      const midBelow = n === 2 ? [true] : DrawerRules.assignChannels(n);
      const slots = 1 + midBelow.filter(Boolean).length;
      const top = drawerCar.y0 + drawerCar.H;
      let yy = DR.SUPPORT_PEDESTAL_GAP - pedH;
      const ys = [];
      for (let i = n - 1; i >= 0; i--) {
        ys.push(yy);
        yy += row.h + (i > 0 ? (midBelow[i - 1] ? DR.SLOT : DR.FRONT_GAP) : 0);
      }
      const gaps = n - slots;   // 목찬넬 없는 전면 사이 — 싱크 규칙 FRONT_GAP 4 (2026-10-20 카드 "4 띄움")
      const rest = top - DR.SLOT - yy;   // 맨 위 틈 위로 남는 자리
      if (rest < 0 || rest >= n || slots * DR.SLOT + gaps * DR.FRONT_GAP + n * row.h + DR.SUPPORT_PEDESTAL_GAP + rest !== top - (-pedH)) return null;
      return { row, ys, midBelow };
    })();

    // 통 구조 블록이 있으면 BOM 과 같은 배치 (extractWardrobe 와 같은 입력)
    const WR = WardrobeRules;
    const R = WR.WARDROBE_RULES;
    const specs = (item && item.specs) || {};
    const block = mod.wardrobe ? WR.normalizeBlock(mod.wardrobe) : null;
    const layout = block && (block.preset || block.cells) ? WR.layoutWardrobeModule({
      W: parseFloat(mod.w) || R.SAMPLE_CELL_W,
      D: parseFloat(mod.d) || parseFloat(item && item.d) || R.DEFAULT_D,
      T,
      bodyH: (parseFloat(item && item.h) || R.DEFAULT_H) - (parseFloat(specs.wardrobePedestal) || R.PEDESTAL_H) - (parseFloat(specs.wardrobeMoldingH) || R.MOLDING_H),
      preset: block.preset, cells: block.cells, drawers: block.drawers, externalDrawer: block.externalDrawer, cellShelves: block.cellShelves, cellSplits: block.cellSplits,
      cellShelfYs: block.cellShelfYs, cellRods: block.cellRods,   // 2026-10-31 칸마다 선반 자리 · 옷봉 빼기
      doorCount: mod.doorCount, hingeSide: mod.hingeSide,   // 2026-11-01 내부 서랍 몰딩은 경첩 쪽만 (판재와 같다)
    }) : null;
    const cabs = layout ? WR.cabinetsOf(layout) : null;
    const ourCabs = cars.filter((c) => c.group !== '서랍모듈');
    const layoutOk = !!cabs && cabs.length === ourCabs.length && cabs.every((cb, i) => cb.y0 === ourCabs[i].y0 && cb.h === ourCabs[i].H);

    cars.forEach((c, ci) => {
      const zBack = -D / 2;
      const panelZ0 = c.sakuri ? zBack + C.SAKURI_PANEL_D_MINUS : zBack;
      const tag = (t) => Object.assign({ carcass: ci }, t || {});
      const feats = c.sakuri ? [{ type: 'groove', face: 'inner', u0: C.SAKURI_FROM_BACK, u1: C.SAKURI_FROM_BACK + C.SAKURI_W, v0: 0, v1: c.H, depth: AsmRules.sakuriGrooveDepth(c.T), src: 'sakuri' }] : [];
      if (c === drawerCar && /목찬넬 따내기 상단/.test(String(c.side.note || ''))) {
        // 2026-10-20 사장님 카드 "싱크처럼 따냄": 측판 앞선 따내기 — 싱크 서랍장과 같은 짜임.
        //   상단 70×40 은 몸통 상단에서, 중간 90×40 은 위 전면 아랫단에서 20 위가 따내기 윗선 (UPPER_DROP).
        feats.push({ type: 'notch', u0: D - DR.CHANNEL_BASE_W, u1: D, v0: c.H - DR.CHANNEL_TOP_NOTCH_H, v1: c.H, src: 'channel-top' });
        if (/중간/.test(String(c.side.note || ''))) {
          if (!extFronts) pending.push('channel-mid-notch');
          else {
            const { ys, midBelow } = extFronts;
            midBelow.forEach((on, i) => {
              if (!on) return;
              const yUp = ys[ys.length - 1 - i];   // 위→아래 i 번째 전면의 아랫단
              const v1 = yUp + DR.UPPER_DROP - c.y0;
              feats.push({ type: 'notch', u0: D - DR.CHANNEL_BASE_W, u1: D, v0: v1 - DR.CHANNEL_MID_NOTCH_H, v1, src: 'channel-mid' });
            });
          }
        }
      }
      parts.push(makePart(c.side, 0, { o: [-W / 2, c.y0, zBack], u: '+z', v: '+y', n: '+x' }, feats, 'exterior', tag({ side: 'left' })));
      parts.push(makePart(c.side, 1, { o: [W / 2, c.y0, zBack], u: '+z', v: '+y', n: '-x' }, feats, 'exterior', tag({ side: 'right' })));
      parts.push(makePart(c.bottom, 0, { o: [-W / 2 + T, c.y0, panelZ0], u: '+x', v: '+z', n: '+y' }, [], 'interior', tag()));
      if (c.top) parts.push(makePart(c.top, 0, { o: [-W / 2 + T, c.y0 + c.H - T, panelZ0], u: '+x', v: '+z', n: '+y' }, [], 'interior', tag()));
      const b = c.back;
      parts.push(makePart(b, 0, { o: [-b.w / 2, c.y0 + (c.H - b.h) / 2, c.sakuri ? zBack + C.SAKURI_FROM_BACK : zBack - b.thickness], u: '+x', v: '+y', n: '+z' },
        [], 'interior', tag({ mount: c.sakuri ? 'groove' : 'behind-sides' })));

      // 선반 — 몸통 안 선반 밑면 높이 (통 좌표)
      const shelfRows = c.rows.filter((x) => x.key.family === 'shelf').map((x) => x.row);
      if (shelfRows.length) {
        const cab = c.group === '서랍모듈' ? null : cabs && cabs[ourCabs.indexOf(c)];
        let spots = null;   // [{x0, y}] 행 순서대로
        if (layout) {
          if (layoutOk && cab) {
            const pool = cab.shelves.slice();
            spots = [];
            shelfRows.forEach((r) => {
              for (let k = 0; k < r.qty; k++) {
                const i = pool.findIndex((s) => s.cutW === r.w && s.cutH === r.h);
                if (i < 0) { spots = null; return; }
                spots && spots.push({ x0: pool[i].x0, y: pool[i].y });
                pool.splice(i, 1);
              }
            });
            if (spots && pool.length) spots = null;
          }
        } else {
          const n = shelfRows.reduce((s, r) => s + r.qty, 0);
          const long = c.group === '' && (mod.moduleType || 'long') === 'long';
          const ys = WR.shelfPositions({ h: c.H - 2 * T, shelves: n, rods: long ? 1 : 0 }, { T });
          if (ys.length === n) spots = ys.slice().sort((p, q) => p - q).map((v) => ({ x0: 0, y: c.y0 + T + v }));
        }
        if (!spots || shelfRows.some((r) => r.w > W - 2 * T)) {
          shelfRows.forEach((r) => skip(r, 'shelf-height-unknown'));
        } else {
          let i = 0;
          shelfRows.forEach((r) => {
            for (let k = 0; k < r.qty; k++, i++) {
              parts.push(makePart(r, k, { o: [-W / 2 + T + spots[i].x0, spots[i].y, panelZ0], u: '+x', v: '+z', n: '+y' }, [], 'interior', tag({ shelfIdx: i })));
            }
          });
        }
      }
    });

    // 칸막이 — 규칙 파일 배치의 자리 (세로 = 지판 위~천판 아래, 수평 = 칸 사이). 깊이는 천지판과 같아 천지판 뒤끝에 맞춘다.
    const divRows = new Set();
    cars.forEach((c, ci) => {
      const rowsHere = c.rows.filter((x) => x.key.family === 'divider:v' || x.key.family === 'divider:h').map((x) => x.row);
      if (!rowsHere.length) return;
      const cab = c.group === '서랍모듈' || !layoutOk ? null : cabs[ourCabs.indexOf(c)];
      const pool = cab ? cab.dividers.slice() : [];
      const picks = rowsHere.map((r) => {
        const axis = r.partId.indexOf('divider:v') >= 0 ? 'v' : 'h';
        const i = pool.findIndex((d) => d.axis === axis && d.cutW === r.w && d.cutH === r.h);
        return i < 0 || r.qty !== 1 ? null : pool.splice(i, 1)[0];
      });
      if (!cab || picks.some((d) => !d) || pool.length) { rowsHere.forEach((r) => { divRows.add(r); skip(r, 'divider-layout-unknown'); }); return; }
      const panelZ0 = c.sakuri ? -D / 2 + C.SAKURI_PANEL_D_MINUS : -D / 2;
      rowsHere.forEach((r, i) => {
        const d = picks[i];
        divRows.add(r);
        parts.push(makePart(r, 0, d.axis === 'v'
          ? { o: [-W / 2 + T + d.x, d.y0, panelZ0], u: '+z', v: '+y', n: '+x' }
          : { o: [-W / 2 + T + d.x0, d.y, panelZ0], u: '+x', v: '+z', n: '+y' }, [], 'interior', { carcass: ci, divider: d.axis }));
      });
    });

    // 좌대 상자 — 몸통 아래 (y −h … 0). 2026-10-20 사장님 카드 "뒤 맞춤": 상자 뒷면 = 몸통 뒷면, 앞이 50 들어간다
    //   (그 자리에 걸레받이 18T). 측판은 전후판 사이, 중간보강은 폭 가운데.
    //   tags.side 를 쓰지 않는다 — 검사가 몸통 측판(side)으로 읽는다.
    const pedRows = new Set();
    if (ped.length && placePedestal(parts, ped, W, D)) ped.forEach((x) => pedRows.add(x.row));

    // 도어 — 2026-10-20 사장님 카드 "바닥 20 띄움": 좌대를 덮고 바닥에서 20 뜬다, 윗변 = 몸통 상단 (BOM 좌대H + 몸통 − 20).
    //   좌대 높이는 좌대 행 높이. 외부 서랍 몸통이 있으면 도어는 그 몸통 상단부터 (카드 "도어 1580" — 좌대 덮기는 서랍 전면 몫).
    //   높이가 그 식과 다르면 자리를 모른다.
    //   2026-10-31 인몰딩 — 도어가 몰딩을 덮어 몸통 윗선 위로 늘어난다 (윗변 = 몸통 상단 + doorTopExtraOf, 도어 위 끝 = 천장 − 20)
    //   2026-12-07 대표님 「도어 나누기」 (mod.doorSplit — extractors bomWardrobeDoorSplitOf): 몸통 둘 위 통 도어를 몸통마다 한 장씩 —
    //   도어 행이 둘 (아래 → 위). 두 몸통 이음 선에서 위아래 DOOR_SPLIT_GAP / 2 씩 띄우고, 아래 · 위 끝은 통 도어 자리 그대로.
    //   doorSeq 0 아래 · 1 위 (경첩 행이 같은 번호로 제 도어를 찾는다), doorIdx 는 통 도어와 같이 좌 0 · 우 1.
    const doorRows = new Set();
    const doorTop = y + (WR.doorTopExtraOf ? WR.doorTopExtraOf(specs) : 0);
    const doorKeyed = keyed.filter((x) => x.key && x.key.family === 'door' && groupOf(x.row) === '');
    if (mod.doorSplit === true && doorKeyed.length === 2 && ourCabs.length === 2 && !drawerCar && pedH) {
      const seam = ourCabs[0].y0 + ourCabs[0].H, half = R.DOOR_SPLIT_GAP / 2;
      const spans = [[DR.SUPPORT_PEDESTAL_GAP - pedH, seam - half], [seam + half, doorTop]];
      doorKeyed.forEach(({ row }, seq) => {
        const xs = doorXsOf(W, row);
        const [y0, y1] = spans[seq];
        if (!xs || row.h !== y1 - y0) return;
        xs.forEach((x0, k) => parts.push(makePart(row, k, { o: [x0, y0, D / 2 + C.DOOR_FRONT_GAP], u: '+x', v: '+y', n: '+z' }, [], 'exterior', { doorIdx: k, doorSeq: seq })));
        doorRows.add(row);
      });
    } else doorKeyed.forEach(({ row }) => {
      const xs = doorXsOf(W, row);
      const y0 = drawerCar ? drawerCar.y0 + drawerCar.H : DR.SUPPORT_PEDESTAL_GAP - pedH;   // 서랍 규칙: 좌대가 있으면 바닥에서 20
      if (!xs || (!pedH && !drawerCar) || row.h !== doorTop - y0) return;
      xs.forEach((x0, k) => parts.push(makePart(row, k, { o: [x0, y0, D / 2 + C.DOOR_FRONT_GAP], u: '+x', v: '+y', n: '+z' }, [], 'exterior', { doorIdx: k })));
      doorRows.add(row);
    });

    // 외부 서랍 전면 — 위에서 푼 자리 (extFronts)
    if (extFronts) {
      const { row, ys } = extFronts;
      ys.forEach((y0, k) => parts.push(makePart(row, k, { o: [-W / 2 + C.DOOR_GAP / 2, y0, D / 2 + C.DOOR_FRONT_GAP], u: '+x', v: '+y', n: '+z' }, [], 'exterior', { drawerIdx: ys.length - 1 - k })));
      doorRows.add(row);
    }

    // 목찬넬 ㄴ자 (EP, 모듈 폭) — 서랍모듈 측판 따낸 자리 바닥에 지면판 40, 그 위 따낸 자리 안쪽 끝에 전면판 (싱크 서랍장 중간 목찬넬과 같은 짜임).
    //   상단은 서랍모듈 상단 70 따낸 자리 (2026-10-20 카드 "천판 빼기" — 천판 자리를 ㄴ 이 차지), 중간은 위 전면 아랫단 + 20 이 따낸 윗선.
    const chanRows = new Set();
    if (extFronts && drawerCar) {
      const { ys, midBelow } = extFronts;
      const top = drawerCar.y0 + drawerCar.H;
      const mids = [];
      midBelow.forEach((on, i) => { if (on) mids.push(ys[ys.length - 1 - i] + DR.UPPER_DROP - DR.CHANNEL_MID_NOTCH_H); });
      const z0 = D / 2 - DR.CHANNEL_BASE_W;
      const place = (fam, bottoms, faceH, label) => {
        const hit = keyed.filter((x) => x.key && x.key.family === fam && groupOf(x.row) === '');
        if (hit.length !== 1 || hit[0].row.qty !== bottoms.length || hit[0].row.h !== W) return;
        const row = hit[0].row;
        const face = /front$/.test(fam);
        if ((face ? row.w !== faceH : row.w !== DR.CHANNEL_BASE_W) || row.thickness !== DR.CHANNEL_T) return;
        bottoms.forEach((yb, k) => parts.push(makePart(row, k, face
          ? { o: [-W / 2, yb + row.thickness, z0], u: '+y', v: '+x', n: '+z' }
          : { o: [-W / 2, yb, z0], u: '+z', v: '+x', n: '+y' }, [], 'exterior', label === 'top' ? { channel: 'top' } : { channel: 'mid', mid: k })));
        chanRows.add(row);
      };
      if (!drawerCar.top) {
        place('channel:front', [top - DR.CHANNEL_TOP_NOTCH_H], DR.CHANNEL_TOP_FACE_H, 'top');
        place('channel:back', [top - DR.CHANNEL_TOP_NOTCH_H], DR.CHANNEL_TOP_FACE_H, 'top');
      }
      if (mids.length) {
        place('channel:mid-front', mids, DR.CHANNEL_MID_FACE_H, 'mid');
        place('channel:mid-back', mids, DR.CHANNEL_MID_FACE_H, 'mid');
      }
    }

    // 서랍모듈 밴드 2장 (W−2T × 70, 몸통 T) — 2026-10-20 사장님 "뒤 눕힘" (하부장과 같다): 천판 대신 상단 앞·뒤에 눕는다.
    //   앞 밴드는 상단 목찬넬 ㄴ자 지면판 바로 아래 (따내기 70 아래), 뒤 밴드는 윗면 = 몸통 상단, 뒤끝 — 사쿠리면 천지판처럼 홈 앞.
    const bandRows = new Set();
    if (drawerCar && !drawerCar.top) {
      const hit = drawerCar.rows.filter((x) => x.key.family === 'body:band');
      const row = hit.length === 1 ? hit[0].row : null;
      if (row && row.qty === 2 && row.w === W - 2 * T && row.h === C.BAND_W && row.thickness === T) {
        const ci = cars.indexOf(drawerCar);
        const top = drawerCar.y0 + drawerCar.H;
        const chanTop = /목찬넬 따내기 상단/.test(String(drawerCar.side.note || ''));
        const panelZ0 = drawerCar.sakuri ? -D / 2 + C.SAKURI_PANEL_D_MINUS : -D / 2;
        parts.push(makePart(row, 0, { o: [-W / 2 + T, top - (chanTop ? DR.CHANNEL_TOP_NOTCH_H : 0) - T, D / 2 - row.h], u: '+x', v: '+z', n: '+y' }, [], 'interior', { carcass: ci, end: 'front' }));
        parts.push(makePart(row, 1, { o: [-W / 2 + T, top - T, panelZ0], u: '+x', v: '+z', n: '+y' }, [], 'interior', { carcass: ci, end: 'back' }));
        bandRows.add(row);
      }
    }

    // 외부 서랍 박스 — 2026-10-20 사장님 카드 "싱크 규칙": 싱크 서랍 박스와 같은 짜임·자리 (언더레일).
    //   서랍 자리(존)는 싱크 layoutDrawerModule 과 같은 식: 위는 상단 따낸 밑선 · 중간 따낸 밑선 · 전면 사이 틈 가운데,
    //   아래는 중간 따낸 윗선 · 전면 사이 틈 가운데 · 지판 윗면. 박스 측판 밑단 = 존 바닥 + 레일 아래 여유, 가로 가운데, 앞끝 = 몸통 앞선.
    //   박스가 존에 들어가지 않으면 놓지 않는다.
    const boxRows = new Set();
    const drawerBoxes = [];   // 레일 철물 자리(hardwareOf) — 박스 외경 밑단·앞끝 (외부 서랍 + 내부 서랍장)
    if (extFronts && drawerCar) {
      const { row: frontRow, ys, midBelow } = extFronts;
      const n = ys.length;
      const top = drawerCar.y0 + drawerCar.H;
      const rail = DR.RAIL_CLEARANCE.under;
      const mineBox = drawerCar.rows.filter((x) => /^drawerbox:/.test(x.key.family));
      const sideRow = mineBox.find((x) => x.key.family === 'drawerbox:side');
      const boxes = [];
      for (let i = 0; i < n && sideRow; i++) {   // 위→아래
        const yb = ys[n - 1 - i], yt = yb + frontRow.h;
        const zoneTop = i === 0 ? top - DR.CHANNEL_TOP_NOTCH_H
          : midBelow[i - 1] ? ys[n - i] + DR.UPPER_DROP - DR.CHANNEL_MID_NOTCH_H : yt + DR.FRONT_GAP / 2;
        const zoneBottom = i < n - 1 && midBelow[i] ? yb + DR.UPPER_DROP
          : i < n - 1 ? yb - DR.FRONT_GAP / 2 : drawerCar.y0 + T;
        const dims = DrawerRules.drawerBoxDims({ W, D, bodyT: T, drawerT: sideRow.row.thickness, rail: 'under', boxH: sideRow.row.h, sakuri: false });
        const y0 = zoneBottom + rail.below;
        if (y0 + dims.sideH + rail.above > zoneTop) { boxes.length = 0; break; }
        boxes.push({ size: 'large', dims, x0: -dims.outerW / 2, y0, zf: D / 2, z0: D / 2 - dims.sideL });
      }
      const boxRowsOf = mineBox.map((x) => x.row);
      mineBox.forEach(({ row, key }) => {
        if (boxes.length && placeBoxRow(parts, row, key, boxes, false, boxRowsOf)) boxRows.add(row);
      });
      if (boxRows.size) boxes.forEach((b) => drawerBoxes.push({ x0: b.x0, y0: b.y0, zf: b.zf, z0: b.z0, outerW: b.dims.outerW, railLength: b.dims.railLength, rail: 'under' }));
    }

    // 내부 서랍장 — 규칙 파일 배치(innerDrawerLayout)의 모듈. 2026-10-20 사장님 카드 "도어 앞선−70":
    //   서랍 도어 앞면 = 통 앞선 − 70 (경첩 자리), 모듈은 그 뒤 (모듈 앞선 = 앞선 − 70 − 도어 두께), 뒤는 남는 만큼 빈다.
    //   좌우몰딩은 앞을 보고 서서 앞면 = 앞선 − 70, 상판 앞선도 앞선 − 70.
    //   높이는 규칙 그대로 — 통 지판 위(zone.y0)에 모듈, 그 위 상판, 도어는 모듈 외경 면에서 아래 2 (frontY0).
    //   가로는 통 내경 가운데, 좌우 몰딩 60. 몸통은 하부장과 같다 — 천판 없이 밴드 2장이 상단 앞·뒤에 눕는다
    //   (2026-10-20 사장님 "뒤 눕힘": 70 이 앞뒤 방향, 윗면 = 모듈 상단, 그 위에 상판).
    const innerRows = new Set();
    const zoneCab = layoutOk && cabs ? cabs.find((cb) => cb.drawerZone && cb.drawerZone.fronts && cb.drawerZone.fronts.length) : null;
    const innerHit = keyed.filter((x) => x.key && (groupOf(x.row) === '내부서랍모듈' || /^innerdrawer:/.test(x.key.family)));
    if (zoneCab && innerHit.length) placeInnerDrawer(parts, innerHit, zoneCab.drawerZone, { W, D, T }, drawerBoxes).forEach((r) => innerRows.add(r));
    const placed = new Set([...divRows, ...pedRows, ...doorRows, ...chanRows, ...bandRows, ...boxRows, ...innerRows]);
    cars.forEach((c) => [c.side, c.top, c.bottom, c.back].filter(Boolean).concat(c.rows.filter((x) => x.key.family === 'shelf').map((x) => x.row)).forEach((r) => placed.add(r)));
    keyed.forEach(({ row, key }) => {
      if (placed.has(row)) return;
      if (!key) { skip(row, 'no-part-key'); return; }
      if (key.family === 'door') skip(row, 'door-layout-unknown');
      else if (key.family === 'drawer') skip(row, 'drawer-layout-unknown');
      else if (key.family === 'body:band') skip(row, 'band-position-pending');
      else skip(row, 'not-yet');
    });

    return {
      module: {
        moduleKey: mk,
        moduleId: String(mod.id),
        kind: 'wardrobe',
        box: { W, H: y, D, T },
        sakuri: cars.some((c) => c.sakuri),
        carcasses: cars.map((c, ci) => ({ carcass: ci, group: c.group || '통', y0: c.y0, h: c.H, sakuri: c.sakuri })),
        place: (opts.place && opts.place[mk]) || null,
        parts,
        pending,
        drawerBoxes,
      },
      unplaced,
    };
  }

  /**
   * 2026-10-26 사장님: 하부 밥솥장(밑 서랍) 위 목대 30 × W × 18T 2장 — 몸통 위 (y H … H + 30), 폭 전체.
   *   앞 한 장은 앞면이 몸통 앞선에서 22 안쪽 (이웃 하부장 목찬넬 전면판 앞면), 뒷 한 장은 몸통 뒤끝 (bom-rice-cabinet-rules LOWER_TOP_BATTEN).
   *   행 모양이 규칙과 다르면 false (놓지 않는다 — 지어내지 않는다).
   */
  function placeRiceTopBattens(parts, row, g) {
    const B = RiceRules && RiceRules.RULES.LOWER_TOP_BATTEN;
    if (!B || row.qty !== B.QTY || row.h !== g.W || row.w !== B.H || row.thickness !== B.T) return false;
    const frame = (z) => ({ o: [-g.W / 2, g.H, z], u: '+y', v: '+x', n: '+z' });
    parts.push(makePart(row, 0, frame(g.zFront - B.FRONT_SETBACK - B.T), [], 'exterior', { riceTopBatten: 'front' }));
    parts.push(makePart(row, 1, frame(g.zBack), [], 'interior', { riceTopBatten: 'back' }));
    return true;
  }

  /** 밥솥장 슬라이딩 선반 부재 — 행 키 묶음 (BOM_PART_DEFS '밥솥장 …', bom-rice-cabinet-rules shelfPartsOf). */
  const RICE_SHELF_FAMILIES = ['rice:shelf', 'rice:batten', 'rice:front', 'rice:hinge-batten'];

  /**
   * 밥솥장 슬라이딩 선반 자리 — 2026-10-25 사장님 (오픈 상자 · 도어 몸통 같은 자리):
   *   레일 사이  측판 안면 사이. 여닫이면 경첩 쪽 레일은 추가 목대에 붙어 그쪽은 목대 면부터 (BOM 선반 · 마이다 W 도 목대 두께만큼 빠진다)
   *   선반       언더레일 바로 위에 얹는다 — 밑면 = 바닥판 윗면 + 언더레일 아래 여유 30 (서랍 RAIL_CLEARANCE.under.below), 레일 사이 가운데
   *   보강목 2   선반 밑면에 딱 붙는다 (폭 80 · 깊이 = 선반 D). 가로는 레일 바로 안쪽 — 선반 끝에서 15
   *              (선반 W = 내경 − 42 + 측판 15T × 2 — 그 15T 몫이 언더레일 위에 얹힌다)
   *   마이다     앞면 = 몸통 앞선, 밑단 = 바닥판 윗면 + 3, 레일 사이 가운데 — 선반 · 보강목 앞끝 = 마이다 뒷면
   *   추가 목대  (여닫이) 경첩 쪽 측판 안면에 세워 바닥판에 닿는다 (높이 100, 앞끝 = 몸통 앞선)
   * @param g {W, D, T, floorY, zFront}  몸통 바깥 폭 · 깊이 · 측판 두께 · 바닥판 윗면 · 몸통 앞선
   * @returns {{ rows: Set, box: object|null }} 놓은 행 · 레일 자리 (drawerBoxes 모양 — 언더레일은 선반 밑면 − 30)
   */
  function placeRiceShelf(parts, keyed, g, mod, skip) {
    const rowsOf = (f) => keyed.filter((x) => x.key && x.key.family === f).map((x) => x.row);
    const shelf = rowsOf('rice:shelf'), battens = rowsOf('rice:batten'), fronts = rowsOf('rice:front'), hinge = rowsOf('rice:hinge-batten');
    const all = shelf.concat(battens, fronts, hinge);
    const out = { rows: new Set(all), box: null };
    if (!all.length) return out;
    const fail = (reason) => { all.forEach((r) => skip(r, reason)); return out; };
    if (shelf.length !== 1 || battens.length !== 1 || fronts.length !== 1 || hinge.length > 1
      || shelf[0].qty !== 1 || battens[0].qty !== 2 || fronts[0].qty !== 1 || (hinge[0] && hinge[0].qty !== 1)) return fail('rice-shelf-layout-unknown');
    const S = shelf[0], B = battens[0], F = fronts[0], HB = hinge[0] || null;
    const SH = RiceRules.RULES.SHELF;
    const hingeSide = HB ? (mod && ['left', 'right'].includes(mod.hingeSide) ? mod.hingeSide : null) : null;
    // 경첩 쪽을 모르면 추가 목대 자리도, 레일 사이(선반 · 마이다 가로)도 모른다
    if (HB && !hingeSide) return fail('rice-hinge-side-unknown');
    const xIn0 = -g.W / 2 + g.T, xIn1 = g.W / 2 - g.T;
    const hbT = HB ? HB.thickness : 0;
    const xMid = (xIn0 + (hingeSide === 'left' ? hbT : 0) + xIn1 - (hingeSide === 'right' ? hbT : 0)) / 2;   // 레일 사이 가운데
    const zf = g.zFront - F.thickness;          // 선반 · 보강목 앞끝 = 마이다 뒷면
    const shelfY = g.floorY + DR.RAIL_CLEARANCE.under.below;   // 선반 밑면 — 언더레일 바로 위
    const sx0 = xMid - S.w / 2;
    // 보강목 — 선반 밑면에 붙는다, 레일 바로 안쪽 (선반 끝에서 측판 15T 몫)
    const inset = SH.W_SIDES_PLUS / 2;
    [sx0 + inset, sx0 + S.w - inset - B.w].forEach((x0, k) => parts.push(makePart(B, k, { o: [x0, shelfY - B.thickness, zf - B.h], u: '+x', v: '+z', n: '+y' }, [], 'interior', { rice: 'batten', side: k ? 'right' : 'left' })));
    // 추가 목대 — 경첩 쪽 측판 안면에 세워 바닥판에 닿는다
    if (HB) {
      const x0 = hingeSide === 'left' ? xIn0 : xIn1 - HB.thickness;
      parts.push(makePart(HB, 0, { o: [x0, g.floorY, g.zFront - HB.w], u: '+z', v: '+y', n: '+x' }, [], 'interior', { rice: 'hinge-batten', side: hingeSide }));
    }
    // 선반 — 언더레일 바로 위
    parts.push(makePart(S, 0, { o: [sx0, shelfY, zf - S.h], u: '+x', v: '+z', n: '+y' }, [], 'interior', { rice: 'shelf' }));
    // 마이다 — 앞면 = 몸통 앞선, 밑단 = 바닥판 윗면 + 3
    parts.push(makePart(F, 0, { o: [xMid - F.w / 2, g.floorY + SH.FRONT_LIFT, zf], u: '+x', v: '+y', n: '+z' }, [], 'exterior', { rice: 'front' }));
    out.box = { x0: sx0, y0: shelfY, zf, z0: zf - S.h, outerW: S.w, railLength: S.h + SH.D_RAIL_MINUS, rail: 'under' };
    return out;
  }

  /**
   * 키큰장 도어 전신거울 (2026-10-29 사장님 — 신발장, extractors addMirrorRow): 그 도어 앞면에 붙인다 — 사방 여백 = (도어 − 거울) / 2,
   *   앞면 = 도어 앞면 (z 도어 o + 두께), 거울 두께만큼 앞으로. 외짝은 도어 하나, 양문은 mod.mirror 쪽 (x 가 작은 쪽 = 왼쪽).
   *   도어를 못 찾거나 크기가 맞지 않으면 false.
   */
  function placeMirror(parts, row, mod) {
    const doors = parts.filter((p) => p.part === '도어' && p.frame && p.frame.u === '+x' && p.frame.v === '+y' && p.frame.n === '+z')
      .sort((a, b) => a.frame.o[0] - b.frame.o[0]);
    const side = mod && mod.mirror;
    const door = side === 'single' ? (doors.length === 1 ? doors[0] : null)
      : side === 'left' && doors.length === 2 ? doors[0] : side === 'right' && doors.length === 2 ? doors[1] : null;
    if (!door || row.qty !== 1) return false;
    const mx = (door.cut.w - row.w) / 2, my = (door.cut.h - row.h) / 2;
    if (!(mx >= 0 && my >= 0)) return false;
    const o = door.frame.o;
    parts.push(makePart(row, 0, { o: [o[0] + mx, o[1] + my, o[2] + door.t], u: '+x', v: '+y', n: '+z' }, [], 'exterior', { mirror: side }));
    return true;
  }

  /**
   * 신발장 벤치 (2026-10-29 사장님 — extractors addBenchParts · BOM_BENCH): 몸통 없이 앉는 판 + 양쪽 목대.
   *   좌표는 다른 하부 모듈과 같다 — y 0 = 몸통 바닥 자리 (바닥에서 다리발 · 띄움만큼 위), z −D/2 = 몸통 뒷면.
   *   앉는 판 — 윗면 = 바닥 ~ SEAT_H, 뒷면 = 몸통 뒷면, 폭 = 모듈 폭 (양쪽 키큰장 옆면 · 벽 사이), 깊이 = 행 h (몸통 + 앞 자리).
   *   목대 — 앉는 판 바로 아래 양쪽 끝 안쪽에 세로로 (두께 15 가 벤치 안쪽으로), 뒷면 = 몸통 뒷면. 띄움이면 받침은 각파이프(철물)라 판이 없다.
   */
  function benchOf(mk, mod, rows, opts, item) {
    const keyed = rows.map((r) => ({ row: r, key: keyOfRow(r) }));
    const seat = keyed.find((x) => x.key && x.key.family === 'bench:seat');
    if (!seat || seat.row.qty !== 1) return null;
    const specs = (item && item.specs) || {};
    const fh = AsmRules.floatHOf(specs);
    const baseH = fh > 0 ? fh : (parseFloat(specs.sinkLegHeight) || 150);
    const S = seat.row, W = S.w, D = parseFloat(mod.d) || S.h;
    const yTop = C.BENCH_SEAT_H - baseH, zBack = -D / 2;
    const parts = [], unplaced = [];
    const skip = (row, reason) => unplaced.push({ rowPartId: row.partId, moduleKey: mk, part: row.part, qty: row.qty, reason });
    parts.push(makePart(S, 0, { o: [-W / 2, yTop - S.thickness, zBack], u: '+x', v: '+z', n: '+y' }, [], 'exterior', { bench: 'seat' }));
    keyed.forEach(({ row, key }) => {
      if (row === S) return;
      if (key && key.family === 'bench:cleat' && row.qty === 2) {
        const y0 = yTop - S.thickness - row.h;
        parts.push(makePart(row, 0, { o: [-W / 2, y0, zBack], u: '+z', v: '+y', n: '+x' }, [], 'interior', { bench: 'cleat', side: 'left' }));
        parts.push(makePart(row, 1, { o: [W / 2 - row.thickness, y0, zBack], u: '+z', v: '+y', n: '+x' }, [], 'interior', { bench: 'cleat', side: 'right' }));
        return;
      }
      skip(row, key ? 'bench-layout-unknown' : 'no-part-key');
    });
    return {
      module: {
        moduleKey: mk,
        moduleId: String(mod.id),
        kind: 'bench',
        box: { W, H: yTop, D, T: S.thickness },
        sakuri: false,
        place: (opts.place && opts.place[mk]) || null,
        parts,
        pending: [],
        drawerBoxes: [],
      },
      unplaced,
    };
  }

  /**
   * 오픈장·밥솥장 상자 — 판 다섯 장 (+ 밥솥장 도어 한 장). 행 치수가 규칙 파일 모양이 아니면 null.
   * 키큰장 단을 상자로 바꾼 모듈이면 그 단의 좌대(바닥 단) · 상몰딩(맨 위 단)도 몸통 단과 같은 자리에 놓는다.
   */
  function openBoxOf(mk, mod, rows, opts) {
    const keyed = rows.map((r) => ({ row: r, key: keyOfRow(r) }));
    const fam = (f) => keyed.filter((x) => x.key && x.key.family === f).map((x) => x.row);
    const sides = fam('body:side'), tbs = fam('part:천지판'), backs = fam('back');
    // 홈카페장(fridge.md §11)은 천판·지판이 따로 한 장씩 — 같은 치수면 천지판 2장과 같은 상자 (측판 D+20 · 천지판 D · 18T 뒷판 측판 사이)
    const tops = fam('body:top'), bottoms = fam('body:bottom');
    const homecafe = !!(HomecafeRules && HomecafeRules.isHomecafe(mod));
    const split = tbs.length === 0 && tops.length === 1 && bottoms.length === 1 && tops[0].qty === 1 && bottoms[0].qty === 1
      && tops[0].w === bottoms[0].w && tops[0].h === bottoms[0].h && tops[0].thickness === bottoms[0].thickness;
    if (sides.length !== 1 || backs.length !== 1 || !(tbs.length === 1 || split)) return null;
    const side = sides[0], tb = split ? bottoms[0] : tbs[0], top = split ? tops[0] : tb, back = backs[0];
    const T = side.thickness, D = side.w, H = side.h, W = tb.w + 2 * T;
    // 2026-10-30 사장님: 빌트인 오븐장(mod.builtinOven) — 15T 상자, 뒷판 높이 절반 (자리 = 규칙 파일 innerOf backH · backY)
    const bi = OpenRules && OpenRules.isBuiltinOven && OpenRules.isBuiltinOven(mod) ? OpenRules.innerOf({ W, H, D, builtinOven: true }) : null;
    const backH = bi ? bi.backH : H, backY = bi ? bi.backY : 0;
    //   빌트인 오븐장 (2026-11-21 「측판, 천지판, 니치 570 · 뒷판은 우라를 덧댐」): 천지판 = 측판 깊이, 뒷판 = 우라 3T 가 상자 뒤에 덮임 (W − 1)
    const backT = bi ? bi.backT : T, backW = bi ? bi.backW : tb.w;
    if (side.qty !== 2 || (!split && tb.qty !== 2) || tb.thickness !== T || (bi ? tb.h > D : tb.h >= D)
      || back.qty !== 1 || back.thickness !== backT || back.w !== backW || back.h !== backH) return null;
    // 2026-11-20 사장님 「오픈장은 기본 570」 — 오픈 · 밥솥 상자는 몸통 깊이 + 20 (이웃 도어 자리, bom-open-cabinet-rules FRONT_PLUS).
    //   뒤끝은 몸통 뒤끝 그대로(뒤는 띄운다), 앞으로 20 나온다 — 측판 길이가 몸통 깊이(mod.d) + 20 일 때만. 홈카페장 · 빌트인 오븐장 · 옛 행은 예전처럼 가운데
    const bodyD = parseFloat(mod.d);
    const FP = OpenRules && OpenRules.RULES && OpenRules.RULES.FRONT_PLUS;
    //   빌트인 오븐장 (2026-11-21 사장님 「측판 깊이 570」 · 「오븐 칸만 뒤로」): 앞으로 20 은 같고, 니치가 깊으면 측판이 몸통 뒤끝보다 뒤로 더 나간다 (ext)
    //   2026-12-04 앞선 맞춤 뒤에도 + 20 (다시 검수 「오픈장, 밥솥장도 570」) — 이웃 도어 앞면보다 3 들어간다.
    //   홈카페장: 도어 없으면 + 23 (bom-homecafe-rules OPEN_SIDE_D_PLUS), 도어 있으면 측판 = 몸통 (plus 0 — 보통 장처럼 몸통 앞 + 틈 5 + 도어, bom-homecafe-rules)
    const plus = FP && bodyD > 0 && (bi ? D >= bodyD + FP - 0.5 : Math.abs(D - bodyD - FP) < 0.5) ? FP : 0;
    const ext = bi && plus ? Math.max(0, D - bodyD - plus) : 0;
    //   2026-12-04 대표님 세 번째 검수 「앞선으로 3들어간 모듈 땡겨서 도어 앞선에 맞추면 되잖아」: 상자를 앞으로 PULL_FORWARD(3) 당겨 앞면 = 이웃 도어 앞면 (몸통 + 23). 몸통 앞선 자리(상몰딩 · 목대 · 좌대)는 그대로
    const pull = plus ? (Number(OpenRules.RULES.PULL_FORWARD) || 0) : 0;
    const zBack = plus ? -bodyD / 2 - ext + pull : -(D - plus) / 2, zFront = zBack + D;
    const zBodyFront = zFront - plus - pull;   // 몸통 앞선 — 상몰딩 · 밥솥장 위 목대 · 좌대가 이웃 장과 같은 자리
    const parts = [], unplaced = [];
    const hcShelves = [];   // 홈카페장 선반 — 아래에서 구조 자리(opts.shelfY) 순으로
    const skip = (row, reason) => unplaced.push({ rowPartId: row.partId, moduleKey: mk, part: row.part, qty: row.qty, reason });
    parts.push(makePart(side, 0, { o: [-W / 2, 0, zBack], u: '+z', v: '+y', n: '+x' }, [], 'exterior', { side: 'left' }));
    parts.push(makePart(side, 1, { o: [W / 2, 0, zBack], u: '+z', v: '+y', n: '-x' }, [], 'exterior', { side: 'right' }));
    // 천판·지판 — 측판 사이, 앞선 맞춤 (뒤에 뒷판 자리)
    parts.push(makePart(tb, 0, { o: [-W / 2 + T, 0, zFront - tb.h], u: '+x', v: '+z', n: '+y' }, [], 'interior', { panel: 'bottom' }));
    parts.push(makePart(top, split ? 0 : 1, { o: [-W / 2 + T, H - T, zFront - tb.h], u: '+x', v: '+z', n: '+y' }, [], 'interior', { panel: 'top' }));
    // 뒷판 — 통판(상자 두께), 측판 사이 뒤끝 맞춤, 몸통 높이 전체
    //   빌트인 오븐장은 우라가 측판 · 천지판 뒤끝에 덮임 (폭 가운데, 높이 절반 — 밑단 backY, 2026-11-21)
    if (bi) parts.push(makePart(back, 0, { o: [-back.w / 2, backY, zBack - back.thickness], u: '+x', v: '+y', n: '+z' }, [], 'interior', { mount: 'behind-sides' }));
    else parts.push(makePart(back, 0, { o: [-W / 2 + T, backY, zBack], u: '+x', v: '+y', n: '+z' }, [], 'interior', { mount: 'between-sides' }));
    keyed.forEach(({ row, key }) => {
      if (row === side || row === tb || row === top || row === back) return;
      if (!key) { skip(row, 'no-part-key'); return; }
      if (key.family === 'door') {
        const xs = doorXsOf(W, row);
        if (homecafe) {
          // 홈카페장 도어 (W−4)/n × (H+20) — 2026-10-22 사장님 카드 "아래로 20": 윗변 = 몸통 상단, 밑단이 20 아래
          //   2026-12-02 하부장 위(상판 위) 홈카페장은 도어 = H — 밑단 = 몸통 바닥 (y0 0)
          const y0 = row.h >= H ? H - row.h : null;
          if (!xs || y0 == null) { skip(row, 'door-layout-unknown'); return; }
          xs.forEach((x0, k) => parts.push(makePart(row, k, { o: [x0, y0, zBodyFront + C.DOOR_FRONT_GAP], u: '+x', v: '+y', n: '+z' }, [], 'exterior', { doorIdx: k })));
          return;
        }
        const y0 = doorYOf(mod.pos, H, row.h);
        if (!xs || xs.length !== 1 || y0 == null || row.h !== H - C.DOOR_GAP) { skip(row, 'door-layout-unknown'); return; }
        parts.push(makePart(row, 0, { o: [xs[0], y0, zBodyFront + C.DOOR_FRONT_GAP], u: '+x', v: '+y', n: '+z' }, [], 'exterior', { doorIdx: 0 }));
        return;
      }
      if (key.family === 'shelf') {
        if (homecafe) { hcShelves.push(row); return; }
        skip(row, 'shelf-height-unknown'); return;
      }
      if (/^pedestal:/.test(key.family) || key.family === 'kick') return;   // 아래에서 좌대 상자를 한꺼번에
      if (RICE_SHELF_FAMILIES.includes(key.family)) return;                 // 아래에서 밥솥장 슬라이딩 선반을 한꺼번에
      if (key.family === 'rice:top-batten') { if (!placeRiceTopBattens(parts, row, { W, H, zFront: zBodyFront, zBack })) skip(row, 'rice-top-batten-layout-unknown'); return; }
      if (key.family === 'molding') {
        // 2026-10-24 (키큰장 조합): 키큰장 맨 위 단을 상자로 바꿔도 상몰딩은 그 단이 낸다 — 몸통 단과 같은 자리
        //   (몸통 위 y H…H+몰딩H, 앞면 = 도어 앞면 z D/2+18, 뒷면 = 몸통 앞선 — shellOf 'molding')
        if (row.qty !== 1 || row.h !== W) { skip(row, 'molding-layout-unknown'); return; }
        parts.push(makePart(row, 0, { o: [-W / 2, H, zBodyFront + C.DOOR_FRONT_GAP], u: '+y', v: '+x', n: '+z' }, [], 'exterior', { molding: true }));
        return;
      }
      skip(row, 'not-yet');
    });
    // 2026-10-24 (키큰장 조합): 키큰장 바닥 단을 상자로 바꿔도 좌대 상자 + 걸레받이는 그 단이 낸다 — 몸통 단과 같은 자리
    //   (sink.md §5.1 · 2026-10-20 카드 "뒤 맞춤": 상자 뒷면 = 몸통 뒷면, 앞 50 들어간 자리에 걸레받이 18T)
    const ped = keyed.filter((x) => x.key && /^pedestal:/.test(x.key.family));
    const kicks = keyed.filter((x) => x.key && x.key.family === 'kick');
    const pd = ped.length ? placePedestal(parts, ped, W, D - plus) : null;
    if (ped.length && !pd) ped.forEach((x) => skip(x.row, 'pedestal-layout-unknown'));
    kicks.forEach(({ row }) => {
      if (!pd || row.qty !== 1 || row.h !== W || row.w !== pd.h) { skip(row, 'pedestal-layout-unknown'); return; }
      parts.push(makePart(row, 0, { o: [-W / 2, -pd.h, pd.zFront], u: '+y', v: '+x', n: '+z' }, [], 'exterior', { pedestal: true, kick: true }));
    });
    // 2026-10-29: 홈카페장 선반 — 높이는 부르는 쪽(플래너 구조 s.shelves → opts.shelfY, 선반 중심 y)이 넘긴다. 장수가 BOM 과 다르면 놓지 않는다.
    //   뒤끝 = 천지판 뒤끝 (뒷판 앞), 깊이 = 행 (D − 15 — 앞이 15 들어간다), 측판 사이
    if (hcShelves.length) {
      const qty = hcShelves.reduce((s, r) => s + r.qty, 0);
      const ys = opts.shelfY && opts.shelfY[mk];
      if (!Array.isArray(ys) || ys.length !== qty) hcShelves.forEach((r) => skip(r, 'shelf-height-unknown'));
      else {
        const sorted = ys.slice().sort((a, b) => a - b);
        let i = 0;
        hcShelves.forEach((r) => {
          for (let k = 0; k < r.qty; k++, i++) parts.push(makePart(r, k, { o: [-W / 2 + T, sorted[i] - r.thickness / 2, zFront - tb.h], u: '+x', v: '+z', n: '+y' }, [], 'interior', { shelfIdx: i }));
        });
      }
    }
    // 2026-10-25 사장님: 오픈 밥솥장 슬라이딩 선반 — 바닥판(천지판) 윗면 = T, 몸통 앞선 = 측판 앞끝
    const rice = placeRiceShelf(parts, keyed, { W, D, T, floorY: T, zFront }, mod, skip);
    return {
      module: {
        moduleKey: mk,
        moduleId: String(mod.id),
        kind: homecafe ? 'homecafe' : 'open',
        box: { W, H, D, T },
        // 상자가 몸통 앞으로 나온 길이 (2026-11-20 — 오픈 상자 + 20). 다리발 · 좌대는 몸통 깊이(D − frontPlus) 자리
        ...(plus ? { frontPlus: plus } : {}),
        // 상자를 앞으로 당긴 길이 — 앞면 = 몸통 앞 + frontPlus + pullForward (2026-12-04 이웃 도어 앞면)
        ...(pull ? { pullForward: pull } : {}),
        // 몸통 뒤끝보다 뒤로 나간 길이 — 빌트인 오븐장 니치가 깊을 때 (2026-11-21)
        ...(ext ? { backPlus: ext } : {}),
        sakuri: false,
        place: (opts.place && opts.place[mk]) || null,
        parts,
        pending: [],
        // 레일 자리 (hardwareOf 레일) — 밥솥장 슬라이딩 선반 언더레일
        drawerBoxes: rice.box ? [rice.box] : [],
      },
      unplaced,
    };
  }

  /**
   * 라인 부재 — 품목 단위 행(moduleKey `<품목>-ep`)을 호스트 모듈 좌표로 놓는다.
   *   lines = [{ key, D, modules: [{ moduleKey, x0, back? }] }] — 벽(배치 공간)마다, x0 = 모듈 왼쪽 끝 (벽 시작 기준 mm).
   *     back = 모듈 몸통 뒷면에서 벽까지 (mm, 배치가 정한 뒤 여유). 없으면 0 — 몸통 뒷면이 벽.
   *   상판 — 구간(span) = 하부 라인 모듈들, 라인 안에서 붙어 있어야 하고(사이에 안 세는 모듈이 없음) 높이가 같아야 한다. 한 라인에만 있을 때 한 장.
   *   상몰딩 · 걸레받이 · 목찬넬 EP — 조각마다 한 장 (2026-10-26 사장님 확정 "자르는 건 모듈길이별로 잘라야해" · 최대 2400 · 최소 800).
   *     조각은 BOM 과 같은 계획(MaterialExtractor linePlanOf — 자리 · 단위 · 조각)을 받아 단위의 모듈 id 로 라인 위 자리를 찾는다 —
   *     3D 이음매가 BOM 과 같은 모듈 경계에 선다. 행은 길이별 수량이라, 계획 조각 중 행 길이와 같은 것이 행 수량만큼이고 모두 놓일 때만 놓는다.
   *     상몰딩 자리는 후드 · 상부장 사이 빈 자리 · 깊이가 같은 키큰장(사이 · 줄 끝)을 건너 잇고, 깊이가 다른 키큰장 양옆은 따로다 (2026-10-25 · 2026-10-26 사장님 확정).
   *   2026-10-26 사장님 (하부 밥솥장): 서랍 위에 쌓인 밥솥장(stacked)은 줄에 서지 않는다 — 밑 서랍 모듈(stackTop)이 그 자리를 세고, 그 윗면은
   *     서랍 + 밥솥장 + 목대 (topOf — 상판 높이 · 같은 높이 검사). 걸레받이 · 상판은 그 칸을 지나고, 목찬넬은 계획 channel 이 그 칸에서 나눈다.
   *   자리를 못 찾으면(계획 단위가 라인 자리와 어긋남 · 높이가 다름 · 사이에 안 세는 모듈) 'run-layout-unknown'.
   * @param {object} [o]  of() 의 opts — o.MaterialExtractor (플래너 iframe 은 부모 창 추출기, 조각 계획 linePlanOf)
   * @returns {{runs:Array, unplaced:Array}}
   */
  function runsOf(itemIdx, rows, lines, specMods, item, o) {
    const mk = `${itemIdx}-ep`;
    const runs = [], unplaced = [];
    const skip = (row, reason) => unplaced.push({ rowPartId: row.partId, moduleKey: mk, part: row.part, qty: row.qty, reason });
    const specs = (item && item.specs) || {};
    const byKey = new Map(specMods.map((m) => [m.moduleKey, m]));
    const rawOf = (moduleKey) => {
      const m = String(moduleKey).match(/^\d+-(.*)$/);
      return m && item ? (item.modules || []).find((x) => String(x.id) === m[1]) : null;
    };
    const isTallTier = (mod) => !!mod && (mod.type === 'tall' || mod.blindKind === 'tall');
    /** 2026-10-26: 위에 밥솥장이 쌓인 서랍 모듈의 윗면 = 서랍 + 밥솥장 + 목대 (상판이 그 위에 앉는다) — 같은 자리의 쌓인 모듈에서 읽는다 */
    const withStackTop = (entries, all) => entries.map((e) => {
      // 2026-10-26 사장님: 후드장 — 몸통이 HOOD.CUT 짧고 밑이 올라가 윗면은 이웃 상부장과 같다 (줄 기준 윗면 = 몸통 + 올라간 만큼).
      //   상몰딩은 호스트 몸통 윗면(b.H)에 앉으므로 같은 높이 검사만 이 값을 쓴다
      const cut = e.spec && FixtureRules ? FixtureRules.heightCutOf(e.mod) : 0;
      if (cut > 0) return Object.assign(e, { topH: e.spec.box.H + cut });
      if (!e.mod.stackTop || !e.spec) return e;
      const top = all.find((s) => s.mod.stacked && Math.abs(s.x0 - e.x0) <= 1);
      return Object.assign(e, { topH: e.spec.box.H + (top && top.spec ? top.spec.box.H + (Number(top.mod.riceTopBatten) || 0) : 0) });
    });
    const lineList = (Array.isArray(lines) ? lines : []).map((ln) => ({
      key: ln.key, D: Number(ln.D) || 0,
      // 명세 모듈이 없는 모듈(쿡탑장처럼 BOM 행이 없는 것)도 폭은 센다 — 상판이 그 위를 지난다. 호스트는 될 수 없다
      // 2026-10-26: 서랍 위에 쌓인 밥솥장(stacked)은 줄에 서지 않는다 — 밑 서랍 모듈이 그 자리를 센다 (걸레받이 · 상판 · 목찬넬 구간)
      entries: (ln.modules || []).map((e) => ({ mk: String(e.moduleKey), x0: Number(e.x0) || 0, back: Math.max(0, Number(e.back) || 0), spec: byKey.get(String(e.moduleKey)) || null, mod: rawOf(e.moduleKey) }))
        .filter((e) => e.mod).map((e) => Object.assign(e, { W: e.spec ? e.spec.box.W : (Number(e.mod.w) || 0) })).sort((a, b) => a.x0 - b.x0),
    })).map((ln) => Object.assign(ln, { entries: withStackTop(ln.entries.filter((e) => !e.mod.stacked), ln.entries) }));
    /** 줄 위에서 본 모듈 윗면 높이 — 쌓인 칸은 topH (상판 · 상몰딩 구간의 같은 높이 검사) */
    const topOf = (e) => (e.topH || (e.spec ? e.spec.box.H : 0));
    /** 한 라인에서 pred 가 세는 모듈 구간. 라인에 세는 모듈이 없으면 null. 같은 pos(하부/상부) 줄 안에서 사이에 안 세는 모듈이 있거나
     *  모듈 사이가 떨어져 있거나(빈 자리) 높이가 다르거나 첫 모듈에 명세가 없으면 { bad } — 한 장이 지나갈 수 없다. */
    const spanOf = (ln, pred) => {
      const counted = ln.entries.filter((e) => pred(e.mod));
      if (!counted.length) return null;
      const host = counted[0], last = counted[counted.length - 1];
      const lane = ln.entries.filter((e) => e.mod.pos === host.mod.pos);
      const i0 = lane.indexOf(host), i1 = lane.indexOf(last);
      const contiguous = i1 - i0 === counted.length - 1 && lane.slice(i0, i1 + 1).every((e) => pred(e.mod));
      const touching = counted.every((e, k) => k === 0 || Math.abs(counted[k - 1].x0 + counted[k - 1].W - e.x0) <= 1);
      const sameH = !!host.spec && counted.every((e) => !e.spec || topOf(e) === topOf(host));
      return { bad: !contiguous || !touching || !sameH, host, x0: host.x0, x1: last.x0 + last.W, line: ln };
    };
    /** 품목에서 pred 구간이 꼭 한 라인에만 있어야 한다 (행이 한 장이다) */
    const onlySpan = (pred) => {
      const spans = lineList.map((ln) => spanOf(ln, pred)).filter(Boolean);
      return spans.length === 1 && !spans[0].bad ? spans[0] : null;
    };
    // 2026-10-24 D9: 하부 배치 공간 끝의 도면 마감재(비움 포함) 폭 — 상판이 그 위를 지나간다 (BOM 상판 폭과 같은 값)
    const drawnEdgeW = (edge) => (Array.isArray(specs.drawnFinishes) ? specs.drawnFinishes : [])
      .filter((f) => f && f.area === 'lower' && f.edge === edge).reduce((s, f) => s + (Number(f.W) > 0 ? Number(f.W) : 0), 0);
    const put = (row, span, frame, vis, tags, k) => runs.push({
      key: row.partId, lineKey: span.line.key, hostModuleKey: span.host.mk,
      parts: [makePart(row, k || 0, frame, [], vis, tags)],
    });
    const xOf = (span, x) => x - (span.host.x0 + span.host.spec.box.W / 2);   // 벽 x → 호스트 모듈 로컬 x
    const lowerLine = (mod) => mod.pos === 'lower' && !isTallTier(mod) && String(mod.moduleKind || '') !== 'bench';   // 벤치는 상판 · 걸레받이 자리 밖 (2026-10-29)
    const hasTopNotch = (e) => !!e.spec && e.spec.parts.some((p) => p.part === '측판' && (p.features || []).some((f) => f.src === 'channel-top'));

    // 2026-10-26 사장님 확정 (상몰딩 · 걸레받이 · 목찬넬 조각): BOM 과 같은 계획 — MaterialExtractor linePlanOf (자리 · 단위 · 조각,
    //   상몰딩이 이은 키큰장 joinedTalls 도 여기에). 추출기를 못 찾으면 null — 그 행들은 자리 미정 (run-layout-unknown).
    //   플래너 iframe 은 부모 창 추출기를 o.MaterialExtractor 로 받는다 (drawerOf 와 같다)
    let planCache, meCache;
    const extractor = () => {
      if (meCache !== undefined) return meCache;
      const ME = (o && o.MaterialExtractor) || root.MaterialExtractor
        || (typeof require === 'function' ? require('./extractors.js').MaterialExtractor : null);
      meCache = ME ? new ME() : null;
      return meCache;
    };
    const linePlan = () => {
      if (planCache !== undefined) return planCache;
      const me = extractor();
      planCache = me && typeof me.linePlanOf === 'function' && typeof me.linePieceRowsOf === 'function' ? me.linePlanOf(item) : null;
      return planCache;
    };
    const near = (a, b) => Math.abs(a - b) <= 1;
    const placeCache = new Map();
    /**
     * 계획 자리 하나 → 라인 위 자리. 단위(모듈 · 후드 · 이은 키큰장)의 id 로 라인 칸을 찾아 진행 방향(dir)과 시작점(S)을 정하고,
     *   칸마다 라인 x 가 계획 경계(offsets)와 ±1 안인지 본다 — 빈 자리 단위는 그 사이에 든다.
     *   호스트 = 자리에서 isHost 인 명세 모듈 중 라인 x 가 가장 작은 것 (예전 구간 첫 모듈), 그런 모듈은 윗면 높이(topOf)가 모두 같아야 한다
     *   (2026-10-26 하부 밥솥장 — 밥솥장이 쌓인 서랍 모듈은 서랍 + 밥솥장 + 목대, 걸레받이 자리가 그 칸을 지난다).
     *   lane(e) 인 라인 칸이 자리 안에 들어와 있는데 자리의 단위가 아니면(사이에 안 세는 모듈 · 잇지 않은 키큰장) 못 놓는다.
     * @returns {{line, host, entries, xr:(from:number, to:number) => number[]} | null}
     */
    const placeOnLine = (pl, isHost, lane, anyTop) => {
      if (placeCache.has(pl)) return placeCache.get(pl);
      const at = (() => {
        let line = null;
        const mapped = [];
        const ids = new Set();
        for (let k = 0; k < pl.units.length; k++) {
          const want = (pl.units[k].ids || []).map(String);
          want.forEach((id) => ids.add(id));
          const hit = [];
          lineList.forEach((ln) => ln.entries.forEach((e) => { if (want.indexOf(String(e.mod.id)) >= 0) hit.push({ ln, e }); }));
          if (!hit.length) continue;
          if (hit.some((h) => h.ln !== hit[0].ln) || (line && hit[0].ln !== line)) return null;
          line = hit[0].ln;
          mapped.push({ k, x0: Math.min(...hit.map((h) => h.e.x0)), x1: Math.max(...hit.map((h) => h.e.x0 + h.e.W)), entries: hit.map((h) => h.e) });
        }
        if (!mapped.length) return null;
        const P = pl.offsets;
        const first = mapped[0], last = mapped[mapped.length - 1];
        // 칸 하나만 찾았는데 자리가 그 칸보다 길면 진행 방향을 모른다
        if (mapped.length === 1 && !(P[first.k] === 0 && P[first.k + 1] === pl.total)) return null;
        const dir = last.x0 >= first.x0 ? 1 : -1;
        const S = dir > 0 ? first.x0 - P[first.k] : first.x1 + P[first.k];
        const xr = (from, to) => (dir > 0 ? [S + from, S + to] : [S - to, S - from]);
        if (!mapped.every((m) => { const [a, b] = xr(P[m.k], P[m.k + 1]); return near(m.x0, a) && near(m.x1, b); })) return null;
        const [X0, X1] = xr(0, pl.total);
        if (line.entries.some((e) => lane(e) && !ids.has(String(e.mod.id)) && e.x0 < X1 - 1 && e.x0 + e.W > X0 + 1)) return null;
        const entries = [].concat(...mapped.map((m) => m.entries));
        const hosts = entries.filter((e) => isHost(e) && e.spec).sort((a, b) => a.x0 - b.x0);
        // anyTop — 띄움 가림판은 바닥 줄(키큰장 포함) 밑에 선다: 윗면이 달라도 밑면은 모두 띄움 높이라 윗면 검사를 하지 않는다
        if (!hosts.length || (!anyTop && hosts.some((e) => topOf(e) !== topOf(hosts[0])))) return null;
        return { line, host: hosts[0], entries, xr };
      })();
      placeCache.set(pl, at);
      return at;
    };
    const planRows = new Map(), rowCursor = new Map();
    /**
     * 그 부재의 다음 BOM 행 = 계획의 다음 행 — BOM(addMoldingRows · addKickBoards · addChannelRows)이 같은 계획(linePieceRowsOf)을
     *   같은 순서로 낸다. 발주 길이 · 수량이 같고 조각이 모두 라인 위에 놓일 때만 (조각 순서 = 행 낱장 #k), 아니면 null.
     *   조각마다 len(붙는 길이)과 site(800 보다 짧아 800 으로 내고 현장에서 자르는 조각 — 2026-10-26 사장님)를 함께 돌려준다.
     * @returns {Array<{at, x0:number, x1:number, len:number, site:boolean}>|null}
     */
    const piecesFor = (group, places, len, qty, isHost, lane, ok, anyTop) => {
      if (!planRows.has(group)) planRows.set(group, extractor().linePieceRowsOf(places || []));
      const i = rowCursor.get(group) || 0;
      rowCursor.set(group, i + 1);
      const pr = planRows.get(group)[i];
      if (!pr || pr.len !== len || pr.qty !== qty) return null;
      const out = [];
      for (const { place, piece } of pr.pieces) {
        const at = placeOnLine(place, isHost, lane, anyTop);
        if (!at || (ok && !ok(at))) return null;
        const [x0, x1] = at.xr(piece.from, piece.to);
        out.push({ at, x0, x1, len: piece.len, site: !!piece.site });
      }
      return out;
    };
    /**
     * 현장에서 자르는 조각(site)은 붙는 길이로 놓는다 — 2026-10-26 사장님 "800 보다 짧으면 … 최소 800이상의 길이가 되어야한다는 거지":
     *   BOM 행은 800 발주, 명세 판재는 붙는 길이(예 600)의 재단 치수 + tags.siteCut { order } (3D 는 붙는 길이 그대로 그린다 — 정한 차이,
     *   scene-bom-ledger.md). axis = 행에서 길이 쪽 ('w' 걸레받이 · 'h' 상몰딩 · 목찬넬)
     */
    const pieceRow = (row, pc, axis) => (pc.site ? Object.assign({}, row, { [axis]: pc.len }) : row);
    const pieceTags = (row, pc, axis, tags) => (pc.site ? Object.assign({}, tags, { siteCut: { order: row[axis] } }) : tags);
    // 하부 라인 자리 — 걸레받이 · 목찬넬 (쿡탑장 · 키큰장 단은 BOM 자리에 없다). 라인 칸은 하부 모듈 전부가 사이를 막는다
    const lowerHost = (e) => lowerLine(e.mod) && e.mod.type !== 'cook';
    const lowerLane = (e) => e.mod.pos === 'lower';
    // 상부 라인 자리 — 상몰딩. 호스트는 상부 모듈, 사이를 막는 것은 상부 칸과 키큰장 단 (BOM 이 이은 키큰장은 자리의 단위다)
    const upperHost = (e) => e.mod.pos === 'upper';
    const upperLane = (e) => e.mod.pos === 'upper' || isTallTier(e.mod);
    // 띄움 바닥 줄 자리 — 가림판 (2026-10-28 사장님 — 신발장). 호스트는 자리의 첫 바닥 모듈 (키큰장도 — 바닥 줄 전체가 떠 있다)
    const floatHost = (e) => e.mod.pos === 'lower';
    let sideRows = null, sideCursor = 0;

    rows.forEach((row) => {
      const key = keyOfRow(row);
      if (!key) { skip(row, 'no-part-key'); return; }
      if (!lineList.length) { skip(row, 'run-part'); return; }
      switch (key.family) {
        case 'top': {
          // 상판 — 하부 라인(쿡탑장 포함, 키큰장 단 제외) 폭 합 + 좌·우 끝 도면 마감재 폭 한 장, 뒤 = 벽, 깊이 = 행 h, 몸통 위.
          //   벽 = 호스트 몸통 뒷면 − back (2026-10-24 D3: 몸통은 벽에서 뒤 여유만큼 떠 있다, 상판은 벽까지)
          //   BOM 상판은 품목당 한 장이라 두 벽(ㄱ자)이면 놓지 않는다 — 2026-10-26 사장님 확정 "ㄱ자 한 장으로 보내면 업체에서 알아서 나눔":
          //   발주(BOM 행 · 상판 발주 요청서)는 ㄱ자 한 장이 정본이고 벽마다 나누는 것은 상판 업체 몫이다. 3D 가 배치 공간마다 그리는 것은 그림일 뿐
          const span = onlySpan(lowerLine);
          const finL = drawnEdgeW('left'), finR = drawnEdgeW('right');
          if (!span || row.qty !== 1 || row.w !== span.x1 - span.x0 + finL + finR) { skip(row, 'run-layout-unknown'); return; }
          const b = span.host.spec.box;
          put(row, span, { o: [xOf(span, span.x0 - finL), topOf(span.host), -b.D / 2 - span.host.back], u: '+x', v: '+z', n: '+y' }, 'exterior', { run: 'top' });
          return;
        }
        case 'molding': {
          // 상몰딩 — 상부 라인 위 띠, 앞면 = 도어 앞면 (키큰장 상몰딩과 같다). 조각마다 한 장 — BOM 계획(linePlanOf molding)의 조각 그대로.
          //   2026-10-25 사장님 확정: "상몰딩은 후드라고 해서 구별 하지 않음" — 후드 자리(type hood, 명세 모듈 없음)도 자리의 단위다.
          //   2026-10-26 사장님 확정: "상부장이 있다면 위에는 상몰딩이 있다고 보면됨. 가능한 이어지게." — 상부장 사이 빈 자리(빈 벽 · 창문)도
          //   단위. "깊이가 다르면 따로 함." — 깊이가 같은 키큰장(joinedTalls)만 단위로 잇고, 깊이가 다른 키큰장 양옆은 다른 자리.
          //   "잇는다." (줄 끝 키큰장) · "벽을 기준으로 나눠야함." — 자리는 벽마다. 호스트 = 자리의 첫 상부 모듈 (라인 x 순서).
          //   조각 — "자르는 건 모듈길이별로 잘라야해" · 최대 2400 · 최소 800 (2026-10-26, assembly-rules.js linePiecesOf)
          //   붙박이장 상몰딩은 2440 재단 장수 행 — 계획(상부 라인 자리)이 없으면 설치 길이가 아니다 (run-cut-blank)
          const plan = linePlan();
          const places = plan ? plan.molding.places : [];
          if (!places.length) { skip(row, row.qty !== 1 ? 'run-cut-blank' : 'run-layout-unknown'); return; }
          const mine = piecesFor('molding', places, row.h, row.qty, upperHost, upperLane);
          if (!mine) { skip(row, 'run-layout-unknown'); return; }
          mine.forEach((pc, k) => {
            const b = pc.at.host.spec.box;
            put(pieceRow(row, pc, 'h'), pc.at, { o: [xOf(pc.at, pc.x0), b.H, b.D / 2 + C.DOOR_FRONT_GAP], u: '+y', v: '+x', n: '+z' }, 'exterior',
              pieceTags(row, pc, 'h', { run: 'molding' }), k);
          });
          return;
        }
        case 'channel:front':
        case 'channel:back': {
          // 목찬넬 EP ㄴ자 — 측판 따내기 70×40 자리, 키큰장 단 ㄴ자와 같다. 걸레받이와 같은 자리 · 같은 조각 (BOM 계획 linePlanOf channel).
          //   2026-10-25 사장님 확정 "보통 벽마다 한장씩, 두장으로 나뉨" — 자리는 벽마다, 2026-10-26 조각은 모듈 경계에서 800~2400.
          //   2026-10-26 사장님 (하부 밥솥장): 밥솥장이 쌓인 서랍 모듈(stackTop) 칸에서 끊긴다 — 계획 channel 이 그 칸에서 자리를 나눈다
          //   (그 칸의 목찬넬은 서랍 모듈 제 부재). 그 칸에 닿은 자리는 짧아도 붙는 길이 그대로라 현장 자름(siteCut)이 없다 ("600 그대로").
          //   그 자리의 모든 하부 측판에 따내기가 있어야 한다
          const face = key.family === 'channel:front';
          const plan = linePlan();
          const notched = (at) => at.entries.filter((e) => lowerHost(e)).every(hasTopNotch);
          const mine = plan && row.w === (face ? DR.CHANNEL_TOP_FACE_H : DR.CHANNEL_BASE_W) && row.thickness === DR.CHANNEL_T
            ? piecesFor(key.family, plan.channel.places, row.h, row.qty, lowerHost, lowerLane, notched) : null;
          if (!mine) { skip(row, 'run-layout-unknown'); return; }
          mine.forEach((pc, k) => {
            const b = pc.at.host.spec.box;
            const yb = b.H - DR.CHANNEL_TOP_NOTCH_H, z0 = b.D / 2 - DR.CHANNEL_BASE_W, xL = xOf(pc.at, pc.x0);
            put(pieceRow(row, pc, 'h'), pc.at, face
              ? { o: [xL, yb + row.thickness, z0], u: '+y', v: '+x', n: '+z' }
              : { o: [xL, yb, z0], u: '+z', v: '+x', n: '+y' }, 'exterior', pieceTags(row, pc, 'h', { run: 'channel', channel: 'top' }), k);
          });
          return;
        }
        case 'kick': {
          // 하부장 걸레받이 — 조각마다 한 장, 바닥에 붙여 세운다 (행 h = 다리발 − 5, 바닥 = 몸통 바닥 − 다리발
          //   → 밑단 y = −(h + 5), 윗단 −5; 몸통 밑단과의 틈 5 는 캐쳐로 — 2026-10-22 사장님 "바닥에서 5 띄울 필요 없음"), 앞면 = 몸통 앞선 − 32 (2026-10-22 사장님 카드 "몸통 앞선에서 32 안쪽" —
          //   좌대 걸레받이와 같은 자리). 조각은 BOM 계획(linePlanOf lower) 그대로 — 2026-10-26 사장님 확정 "자르는 건 모듈길이별로 잘라야해" ·
          //   최대 2400 · 최소 800 (예전 왼쪽부터 2440 · 남는 조각 오른쪽 끝, 2026-10-22 카드 "1" 을 대신한다). 자리는 벽마다, 키큰장 단 · 빈 자리에서 따로.
          if (row.part !== '걸레받이' || row.thickness !== C.KICK_T) { skip(row, 'run-cut-blank'); return; }
          const plan = linePlan();
          const mine = plan ? piecesFor('kick', plan.lower.places, row.w, row.qty, lowerHost, lowerLane) : null;
          if (!mine) { skip(row, 'run-layout-unknown'); return; }
          mine.forEach((pc, k) => {
            const b = pc.at.host.spec.box;
            put(pieceRow(row, pc, 'w'), pc.at, { o: [xOf(pc.at, pc.x0), -(row.h + C.KICK_H_MINUS), b.D / 2 - C.KICK_SETBACK - row.thickness], u: '+x', v: '+y', n: '+z' },
              'exterior', pieceTags(row, pc, 'w', { run: 'kick' }), k);
          });
          return;
        }
        case 'float:cover': {
          // 띄움 가림판 (2026-10-28 사장님 — 신발장, simple-categories.md §7): 걸레받이 크기 · 조각, **몸통 뒤 맞춤** — 뒷면 = 몸통 뒷면,
          //   바닥에 붙여 세운다 (행 h = 띄움 − 5 → 밑단 y = −띄움, 윗단 −5 — 걸레받이처럼 틈 5 는 위). 자리는 BOM 계획 linePlanOf float
          //   (바닥 줄 전체 · 키큰장 포함) 조각 그대로
          const plan = linePlan();
          const mine = plan && plan.float && row.thickness === C.FLOAT_PANEL_T
            ? piecesFor('float', plan.float.places, row.w, row.qty, floatHost, lowerLane, null, true) : null;
          if (!mine) { skip(row, 'run-layout-unknown'); return; }
          mine.forEach((pc, k) => {
            const b = pc.at.host.spec.box;
            put(pieceRow(row, pc, 'w'), pc.at, { o: [xOf(pc.at, pc.x0), -(row.h + C.KICK_H_MINUS), -b.D / 2], u: '+x', v: '+y', n: '+z' },
              'exterior', pieceTags(row, pc, 'w', { run: 'float-cover' }), k);
          });
          return;
        }
        case 'float:side': {
          // 띄움 좌우 가림판 — 붙어 선 바닥 줄 양 끝 몸통 바깥 (2026-10-28 사장님 "정확히는 몸통 바깥쪽에서 결합되어 들어감").
          //   행 · 끝은 BOM 과 같은 계획 (MaterialExtractor floatSideRowsOf — 행마다 끝 목록, 같은 순서). 판은 몸통 옆면 바깥에 세로로 —
          //   뒷면 = 몸통 뒷면, 밑단 = 바닥 (y −띄움), 높이 = 행 w (띄움 + 20), 깊이 = 행 h (끝 마감재별)
          const me = extractor();
          const plan = linePlan();
          if (!sideRows) sideRows = plan && plan.float && me && typeof me.floatSideRowsOf === 'function' ? me.floatSideRowsOf(item, plan.float.places) : [];
          const g = sideRows[sideCursor++];
          const fh = AsmRules.floatHOf(specs);
          if (!g || g.d !== row.h || g.qty !== row.qty || row.w !== fh + C.FLOAT_SIDE_H_PLUS) { skip(row, 'run-layout-unknown'); return; }
          const hits = g.ends.map((end) => {
            let hit = null;
            lineList.forEach((ln) => ln.entries.forEach((e) => { if (!hit && e.spec && String(e.mod.id) === String(end.mod.id)) hit = { line: ln, host: e }; }));
            return hit && Object.assign(hit, { side: end.side });
          });
          if (hits.some((h) => !h)) { skip(row, 'run-layout-unknown'); return; }
          hits.forEach((h, k) => {
            const b = h.host.spec.box;
            const x = h.side === 'left' ? h.host.x0 - row.thickness : h.host.x0 + h.host.W;
            put(row, h, { o: [xOf(h, x), -fh, -b.D / 2], u: '+y', v: '+z', n: '+x' }, 'exterior', { run: 'float-side', side: h.side, finish: g.kind }, k);
          });
          return;
        }
        case 'filler:left':
        case 'filler:right':
        case 'molding:left':
        case 'molding:right':
        case 'ep:left':
        case 'ep:right':
          // 라인 좌·우 마감재 (휠라·몰딩·EP) — 2026-10-24 사장님 D9 부터 도면(플래너에 놓은 마감재)이 정본이고 자리도 플래너가 안다.
          //   플래너 3D 는 도면 마감재를 그대로 그린다. 명세 자리(lines 에 마감재 x 를 싣는 것)는 다음 단계 — 그때까지 자리 미정.
          skip(row, 'finish-drawn-pending');
          return;
        default:
          // 코너 마감재(휠라·몰딩 코너1·2)는 꺾임 자리가 정해지지 않았다
          skip(row, /:corner\d$/.test(key.family) ? 'finish-position-pending' : 'run-part');
      }
    });
    return { runs, unplaced };
  }

  /**
   * 철물 자리 — 철물 행(HardwareExtractor)을 모듈마다 hardware[] 로 놓는다. 자리를 정할 근거가 없는 것은 at: null 에 pending 이유.
   *   다리발  하부 모듈마다 폭으로 4·6·8 (extractLegs 와 같은 셈). 4 코너 = 플래너 3D addLegs 자리 (외곽에서 25 안쪽, 42 각, 앞줄은 걸레받이 뒤),
   *           밑면 = 바닥 (y −다리발). 6·8개면 가운데 다리를 앞줄·뒷줄마다 두 코너 사이 균등 분할 (2026-10-23 4-1 B, tags.side midFront·midBack).
   *   경첩    도어마다 (행 boring[] = 도어 상단에서 컵 중심까지, hardware.md §1 끝 110). 경첩 변 — 양문은 왼 도어 왼쪽·오른 도어 오른쪽,
   *           멍장 도어는 목대 쪽, 플랩은 윗변, 외짝 여닫이는 설계 mod.hingeSide 'left'|'right' (2026-10-23 4-1 C) — 없으면 'hinge-side-unknown'.
   *           변이 정해지면 컵마다 한 항목: at = 컵 중심 (도어 뒷면), 변에서 backset 21.5 (가장자리 4), 깊이 12.5 (2026-10-23 4-1 A).
   *   레일    서랍 박스마다 2개 (왼·오). 언더레일은 박스 측판 밑 여유 30 (bom-drawer-rules RAIL_CLEARANCE.under.below) 에, 앞끝 = 박스 앞끝,
   *           길이 = 규격. 볼레일은 측판 옆 두께 14, 밑단 = 박스 측판 밑단 (2026-10-23 4-1 D). 박스를 못 놓아 자리가 없는 몸통 → 'rail-box-unknown'.
   *   수량이 모듈·도어·박스 수와 맞지 않는 행은 전부 'hardware-count-mismatch'.
   */
  function hardwareOf(itemIdx, item, hwRows, modules, label) {
    const byKey = new Map(modules.map((m) => [m.moduleKey, m]));
    modules.forEach((m) => { m.hardware = m.hardware || []; });
    const specs = (item && item.specs) || {};
    const legH = parseFloat(specs.sinkLegHeight) || 150;
    const rawOf = (moduleKey) => { const mm = String(moduleKey).match(/^\d+-(.*)$/); return mm ? (item.modules || []).find((x) => String(x.id) === mm[1]) : null; };
    const isTallTier = (mod) => !!mod && (mod.type === 'tall' || mod.blindKind === 'tall');
    // 2026-10-24 사장님 (모듈 라이브러리 Q2 "BOM 먼저"): 하부 섹션에 바닥 다리발로 서는 상자 모듈(오픈장 · 홈카페)도
    //   일반 하부장과 같은 4모서리 다리발. 브리지가 하부 섹션 모듈에만 heightParts.legH 를 준다 — 키큰장 단의 상자는 좌대가 받친다.
    const boxOnLegs = (m, mod) => (m.kind === 'open' || m.kind === 'homecafe')
      && !!(mod && mod.heightParts && Number(mod.heightParts.legH) > 0);
    hwRows.forEach((row, hwIdx) => {
      const base = { hwIdx, category: row.category, item: row.item, spec: row.spec };
      const push = (m, e) => m.hardware.push(Object.assign({}, base, e));
      if (row.category === '다리발') {
        // 품목 단위 행 — 라벨로 품목을 찾는다 (extractLegs: pos lower, 키큰장 단 제외 — 좌대가 받친다, sink.md §5)
        //   2026-10-24: 싱크도 키큰장 단을 세지 않는다 (예전엔 단순 카테고리만 뺐다)
        if (row.moduleKey || (row.itemLabel && label && row.itemLabel !== label)) return;
        const lowers = (item.modules || []).filter((mod) => mod.pos === 'lower' && !isTallTier(mod) && !mod.stacked);   // 쌓인 밥솥장은 다리발 없음 (2026-10-26)
        const countOf = (mod) => { const w = parseFloat(mod.w) || 600; return w <= 600 ? 4 : w <= 900 ? 6 : 8; };
        const total = lowers.reduce((a, mod) => a + countOf(mod), 0);
        lowers.forEach((mod) => {
          const m = byKey.get(`${itemIdx}-${mod.id}`);
          if (!m) return;
          const n = countOf(mod);
          if (total !== row.qty) { push(m, { kind: 'leg', qty: n, at: null, pending: 'hardware-count-mismatch' }); return; }
          if (isTallTier(mod) || (m.kind !== 'lower' && !boxOnLegs(m, mod))) { push(m, { kind: 'leg', qty: n, at: null, pending: 'leg-tall-tier' }); return; }
          const b = m.box, half = C.LEG_SIZE / 2;
          const xs = [-b.W / 2 + C.LEG_INSET + half, b.W / 2 - C.LEG_INSET - half];
          // 오픈 상자는 몸통 앞으로 frontPlus 나와 있다 — 다리발은 몸통 깊이 자리 (이웃 하부장과 같은 줄, 2026-11-20)
          const bodyD = b.D - (Number(m.frontPlus) || 0) - (Number(m.backPlus) || 0);
          const zFront = bodyD / 2 - C.KICK_SETBACK - C.KICK_T - half, zBack = -bodyD / 2 + C.LEG_INSET + half;
          const leg = (x, z, tags) => push(m, { kind: 'leg', at: [x, -legH, z], size: [C.LEG_SIZE, legH, C.LEG_SIZE], tags });
          [[xs[0], zFront, 'leftFront'], [xs[0], zBack, 'leftBack'], [xs[1], zFront, 'rightFront'], [xs[1], zBack, 'rightBack']]
            .forEach(([x, z, side]) => leg(x, z, { side }));
          // 가운데 다리발 (6·8개) — 앞줄·뒷줄마다 두 코너 다리 중심 사이를 균등 분할 (2026-10-23 사장님 4-1 B)
          const perRow = n / 2;
          for (let i = 1; i < perRow - 1; i++) {
            const x = xs[0] + ((xs[1] - xs[0]) * i) / (perRow - 1);
            leg(x, zFront, { side: 'midFront', mid: i });
            leg(x, zBack, { side: 'midBack', mid: i });
          }
        });
        return;
      }
      const m = row.moduleKey ? byKey.get(String(row.moduleKey)) : null;
      if (!m) return;
      if (row.category === '경첩') {
        //   2026-12-07 붙박이장 나눈 도어 — 경첩 행이 도어 높이마다 (row.doorSeq 0 아래 · 1 위), 그 번호의 도어만
        const doors = m.parts.filter((p) => p.tags && p.tags.doorIdx !== undefined && /도어$/.test(p.part) && (row.doorSeq == null || p.tags.doorSeq === row.doorSeq));
        const cups = Array.isArray(row.boring) ? row.boring.slice() : [];
        if (!doors.length || !cups.length || doors.length * cups.length !== row.qty) { push(m, { kind: 'hinge', qty: row.qty, at: null, pending: 'hardware-count-mismatch' }); return; }
        const mod = rawOf(m.moduleKey);
        const hingeSide = mod && ['left', 'right'].includes(mod.hingeSide) ? mod.hingeSide : null;
        const backset = C.HINGE_CUP_EDGE + C.HINGE_CUP_D / 2;
        doors.forEach((d, k) => {
          let edge = null;
          if (row.boringSide === 'top') edge = 'top';
          else if (doors.length === 2) edge = k === 0 ? 'left' : 'right';
          else if (d.tags.blind && m.blind) edge = m.blind.doorRight ? 'left' : 'right';
          else if (doors.length === 1) edge = hingeSide;   // 외짝 — 설계의 좌개/우개 (2026-10-23 사장님 4-1 C)
          const hinge = { kind: 'hinge', partId: d.id, doorIdx: d.tags.doorIdx, edge, cupD: C.HINGE_CUP_D };
          if (!edge) { push(m, Object.assign(hinge, { qty: cups.length, cups, at: null, pending: 'hinge-side-unknown' })); return; }
          // 컵마다 한 항목 — at = 컵 중심, 도어 뒷면 위 (컵은 거기서 앞으로 depth 만큼 판다). 컵 중심은 경첩 변에서 backset (2026-10-23 4-1 A).
          //   cup = 행 boring 값 — 옆 변이면 도어 상단에서, 윗변(플랩)이면 도어 왼쪽 끝에서.
          const bx = d.box;
          cups.forEach((c, ci) => {
            const at = edge === 'top' ? [bx.min[0] + c, bx.max[1] - backset, bx.min[2]]
              : [edge === 'left' ? bx.min[0] + backset : bx.max[0] - backset, bx.max[1] - c, bx.min[2]];
            push(m, Object.assign({}, hinge, { cupIdx: ci, cup: c, backset, depth: C.HINGE_CUP_DEPTH, at }));
          });
        });
        return;
      }
      if (row.category === '레일') {
        const all = m.drawerBoxes || [];
        const len = parseFloat(row.spec);
        if (!all.length) { push(m, { kind: 'rail', qty: row.qty, at: null, pending: 'rail-box-unknown' }); return; }   // 박스를 못 놓은 몸통 — 박스 자리가 없다
        // 2026-10-26 (가스대): 레일 종류마다 한 행 — 그 종류의 박스만. 행에 종류(railType)가 없거나 어느 박스와도 안 맞으면(속서랍 · 밥솥장 선반 · 붙박이장) 박스 전부 — 예전과 같다
        //   2026-11-21: 품명이 회사 + 종류(「문주 댐핑 언더레일」 · 고른 카탈로그 레일)라 품명이 아니라 행의 railType 으로 맞춘다
        const named = row.railType ? all.filter((b) => (DR.RAIL_CLEARANCE[b.rail] ? b.rail : DR.RAIL_DEFAULT) === row.railType) : [];
        const boxes = named.length ? named : all;
        if (boxes.length !== row.qty || !boxes.every((b) => b.railLength === len)) { push(m, { kind: 'rail', qty: row.qty, at: null, pending: 'hardware-count-mismatch' }); return; }
        boxes.forEach((b) => {
          const bi = all.indexOf(b);
          if (b.rail === 'ball') {
            // 볼레일 — 박스 측판 바깥 옆에 두께 14, 밑단 = 박스 측판 밑단 (2026-10-23 사장님 4-1 D). at x = 측판 바깥면 (레일은 거기서 밖으로 thickness)
            const t = DR.RAIL_CLEARANCE.ball.thickness;
            //   박스 외경 양끝 (b.x0 · b.x0 + 외경 — 가운데 박스면 ∓외경/2, 외짝 속서랍 박스는 비킨 자리, 2026-11-01)
            push(m, { kind: 'rail', at: [b.x0, b.y0, b.zf - len], len, thickness: t, tags: { box: bi, side: 'left', rail: 'ball' } });
            push(m, { kind: 'rail', at: [b.x0 + b.outerW, b.y0, b.zf - len], len, thickness: t, tags: { box: bi, side: 'right', rail: 'ball' } });
            return;
          }
          // 박스 외경 양끝 — 밥솥장 여닫이 선반은 추가 목대만큼 가운데에서 비켜 있다 (placeRiceShelf)
          const y = b.y0 - DR.RAIL_CLEARANCE.under.below;
          push(m, { kind: 'rail', at: [b.x0, y, b.zf - len], len, tags: { box: bi, side: 'left' } });
          push(m, { kind: 'rail', at: [b.x0 + b.outerW, y, b.zf - len], len, tags: { box: bi, side: 'right' } });
        });
      }
    });
  }

  /**
   * 조립 명세를 만든다.
   * @param {{items:Array}} design   MaterialExtractor 에 넣는 것과 같은 설계
   * @param {object} [opts]
   *   materials   이미 뽑은 BOM 행 (없으면 MaterialExtractor 로 뽑는다)
   *   shelfY      { [moduleKey]: number[] } 선반 중심 높이 (몸통 바닥에서, mm)
   *   place       { [moduleKey]: {...} } 모듈을 세우는 자리 — 그대로 싣는다
   *   lines       { [itemIdx]: [{ key, D, modules: [{ moduleKey, x0, back? }] }] } 벽(배치 공간)마다 모듈 왼쪽 끝 x0 · 몸통 뒤 여유 back — 라인 부재(runsOf) 자리
   *   hardware    이미 뽑은 철물 행 (없으면 HardwareExtractor 로 뽑는다; 추출기가 없으면 hardware[] 는 빈다)
   */
  function of(design, opts) {
    const o = opts || {};
    let materials = o.materials;
    if (!materials) {
      const ME = root.MaterialExtractor
        || (typeof require === 'function' ? require('./extractors.js').MaterialExtractor : null);
      materials = new ME().extract(design).materials;
    }
    let hardware = o.hardware;
    if (!hardware) {
      const HE = o.HardwareExtractor || root.HardwareExtractor
        || (typeof require === 'function' ? require('./extractors.js').HardwareExtractor : null);
      hardware = HE ? new HE().extract(design).hardware : [];
    }
    const items = (design && design.items) || [];
    const byModule = new Map();
    materials.forEach((r) => {
      const mk = String(r.moduleKey || '');
      if (!byModule.has(mk)) byModule.set(mk, []);
      byModule.get(mk).push(r);
    });

    const outItems = items.map((item, itemIdx) => ({ itemIdx, label: (materials.find((r) => String(r.moduleKey || '').indexOf(itemIdx + '-') === 0) || {}).itemLabel || '', modules: [], runs: [] }));
    const unplaced = [];
    const epRows = new Map();   // itemIdx → 품목 단위 행 — 모듈이 다 선 뒤 runsOf
    byModule.forEach((rows, mk) => {
      const m = mk.match(/^(\d+)-(.*)$/);
      const itemIdx = m ? Number(m[1]) : -1;
      const item = items[itemIdx];
      if (m && m[2] === 'ep' && item) { epRows.set(itemIdx, rows); return; }
      const mod = item && (item.modules || []).find((x) => String(x.id) === m[2]);
      const blind = mod && String(mod.id).indexOf('corner-blind-') === 0;
      const wardrobe = mod && (item.categoryId || item.category) === 'wardrobe' && (mod.pos === 'wardrobe' || mod.pos === 'tall');
      // 2026-10-25 사장님: 도어가 달린 밥솥장은 일반 장 몸통이라 몸통 짜임(shellOf)으로 — 오픈 밥솥장만 18T 상자
      const riceDoorBody = !!(mod && RiceRules && RiceRules.isRiceCabinet(mod) && RiceRules.hasDoorBody(mod.doorType));
      const openBox = mod && !riceDoorBody && ((OpenRules && OpenRules.isOpenCabinet(mod)) || (RiceRules && RiceRules.isRiceCabinet(mod))
        || (HomecafeRules && HomecafeRules.isHomecafe(mod)));
      // 옛 냉장고장 화면 모듈(pos 없음, type) — 짜임 자리를 FRIDGE_TYPE_POS 로 읽는다 (상부장·하부장 짜임). 플래너 냉장고장은 pos 가 있다.
      const fridgePos = mod && !mod.pos && (item.categoryId || item.category) === 'fridge' ? FRIDGE_TYPE_POS[String(mod.type || '')] : null;
      const shellMod = fridgePos ? Object.assign({}, mod, { pos: fridgePos }) : mod;
      const bench = !!(mod && String(mod.moduleKind || '') === 'bench');
      const res = bench ? benchOf(mk, mod, rows, o, item)
        : openBox ? openBoxOf(mk, mod, rows, o)
        : wardrobe ? wardrobeOf(mk, mod, rows, o, item)
        : (shellMod && SHELL_POS.indexOf(shellMod.pos) >= 0) ? shellOf(mk, shellMod, rows, o, item) : null;
      if (!res) {
        // 2026-10-25: 두 몸통 서랍 모듈이 레이아웃과 안 맞으면(못 구함 · 나눈 자리 다름) 몸통째 못 놓는다 — 이유는 서랍 레이아웃
        const reason = !mod ? (m && m[2] === 'ep' ? 'run-part' : 'no-module') : blind ? 'blind-layout-unknown'
          : mod.isDrawer && rows.some((r) => /-서랍모듈$/.test(String(r.module || ''))) ? 'drawer-layout-unknown' : 'module-not-yet';
        rows.forEach((r) => unplaced.push({ rowPartId: r.partId, moduleKey: mk, part: r.part, qty: r.qty, reason }));
        return;
      }
      outItems[itemIdx].modules.push(res.module);
      res.unplaced.forEach((u) => unplaced.push(u));
    });
    epRows.forEach((rows, itemIdx) => {
      const r = runsOf(itemIdx, rows, o.lines && o.lines[itemIdx], outItems[itemIdx].modules, items[itemIdx], o);
      outItems[itemIdx].runs = r.runs;
      r.unplaced.forEach((u) => unplaced.push(u));
    });
    outItems.forEach((it) => {
      const mine = (hardware || []).filter((h) => (h.moduleKey ? String(h.moduleKey).indexOf(it.itemIdx + '-') === 0 : h.itemLabel === it.label));
      hardwareOf(it.itemIdx, items[it.itemIdx], mine, it.modules, it.label);
    });

    return {
      schema: SCHEMA,
      rulesVersion: AsmRules.RULES_VERSION,
      units: 'mm',
      items: outItems,
      unplaced,
    };
  }

  return { SCHEMA, AXES, of, solidsOf, boxOfFrame, keyOfRow };
});
