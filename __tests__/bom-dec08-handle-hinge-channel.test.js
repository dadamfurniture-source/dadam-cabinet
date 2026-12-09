/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, global, describe, test, expect */
/**
 * 2026-12-08 대표님 세 가지 — 손잡이 줄 · 경첩 자리 · C찬넬.
 *
 *   (가) 손잡이 줄  찬넬 품목(목찬넬 · C찬넬)의 키큰장에서 찬넬이 달리지 않아 푸쉬로 여는 도어는 「손잡이 | 푸쉬」 줄로 따로 (② 안).
 *                   두 줄의 합 = 예전 한 줄의 수량. 키큰장이 아닌 모듈 · 스마트바 품목은 그대로.
 *   (나) 경첩 자리  안쪽 경첩 위 · 아래 같은 치수 A (기본 700) · 도어 뒤 고정 판(단 이음 · 선반 · 칸막이)을 피한다.
 *
 * 합성 값만 쓴다 (세 단 861 · 979 · 460 = bom-door-merge-split 과 같은 스택).
 */
global.dlog = global.dlog || (() => {});
const WR = require('../js/detaildesign/bom-wardrobe-rules.js');
global.DadamWardrobeRules = WR;   // 브리지는 규칙 파일을 전역으로 읽는다
const { loadConverter, LEDGER_SPECS } = require('../test-utils/bom-parts');
const { loadExtractors } = require('../test-utils/bom-golden/golden');
require('../js/detaildesign/bom-open-cabinet-rules.js');
require('../js/detaildesign/bom-rice-cabinet-rules.js');
require('../js/detaildesign/bom-homecafe-rules.js');
require('../js/detaildesign/bom-el-rules.js');
const X = require('../js/detaildesign/extractors.js');

/** 브리지 → 자재 · 철물 */
function bomOf(payload, specs, item) {
  const conv = loadConverter()._convertPlannerModules(payload, specs);
  const it = Object.assign({ specs, modules: conv.modules }, item);
  const { MaterialExtractor, HardwareExtractor } = loadExtractors();
  const mat = new MaterialExtractor().extract({ items: [it] });
  const hw = new HardwareExtractor().extract({ items: [it] });
  return { conv, item: it, materials: mat.materials, notices: mat.notices, hardware: hw.hardware, hwNotices: hw.notices || [] };
}

/** 세 단 — 하부 861(좌대 60) · 중간 979 · 상부 460(상몰딩 60). 몸통 = 801 · 979 · 400 */
const TIERS = [
  { H: 861, pedestalH: 60, moldingH: 0 },
  { H: 979, pedestalH: 0, moldingH: 0 },
  { H: 460, pedestalH: 0, moldingH: 60 },
];
const tierKey = (i) => `0-planner-tall-${i}-0`;
function factsOf(tiers, o) {
  return tiers.map((t) => Object.assign({ h: t.H - t.pedestalH - t.moldingH, pedestalH: t.pedestalH, kind: 'door', doors: o.doors, hinge: o.doors === 1 ? o.hinge : null }));
}
/**
 * @param {[number, number]|null} merge  합치는 구간 [lo, hi] (없으면 값 없음)
 * @param {object} [o]  tiers · W · doors · hinge · over(단마다 구조 덮어쓰기) · span(단마다 span 덮어쓰기) · only(그 단만 — 단 모듈 TT-) · lower(옆 하부장 수)
 */
function tallPayload(merge, o) {
  const opt = Object.assign({ tiers: TIERS, W: 600, doors: 1, hinge: 'left', lower: 0 }, o);
  const facts = factsOf(opt.tiers, opt).map((f, i) => Object.assign(f, (opt.span || {})[i] || {}));
  const modules = [];
  const structures = {};
  opt.tiers.forEach((t, i) => {
    if (opt.only != null && opt.only !== i) return;
    modules.push({ id: `tall-${i}`, section: 'tall', W: opt.W, H: t.H, D: 620, x: 0, y: 0, areaH: 2300 });
    const s = Object.assign({
      moduleKind: 'normal', verticalCount: 1, horizontalLayout: 'doorOnly', areaTypes: ['door'], areaDirections: [opt.hinge],
      areaWidths: [opt.W], areaIs2D: [opt.doors === 2], legH: 0, pedestalH: t.pedestalH, moldingH: t.moldingH, shelves: [],
    }, (opt.over || {})[i] || {});
    if (merge && i >= merge[0] && i <= merge[1]) s.doorMerge = { role: i === merge[0] ? 'door' : 'none', span: facts.slice(merge[0], merge[1] + 1) };
    structures[`tall-${i}`] = s;
  });
  // 옆 하부장 (외짝 600 — 도어 1) — 키큰장 오른쪽에 붙여 세운다
  for (let k = 0; k < opt.lower; k++) {
    modules.push({ id: `lower-${k}`, section: 'lower', W: 600, H: 870, D: 600, x: opt.W + 600 * k, y: 0, areaH: 870 });
    structures[`lower-${k}`] = {
      moduleKind: 'normal', verticalCount: 1, horizontalLayout: 'doorOnly', areaTypes: ['door'], areaDirections: ['left'],
      areaWidths: [600], areaIs2D: [false], shelves: [],
    };
  }
  return { modules, structures, hasStructures: true };
}
function tall(merge, o) {
  const specs = Object.assign({}, LEDGER_SPECS, (o && o.specs) || {});
  return bomOf(tallPayload(merge, o), specs, Object.assign({ categoryId: 'sink', w: (o && o.W) || 600, h: 2300, d: 650 }, (o && o.item) || {}));
}
const handlesOf = (r) => r.hardware.filter((h) => h.category === '손잡이').map((h) => [h.item, h.qty]);
const doorQty = (r) => r.materials.filter((m) => m.part === '도어').reduce((a, m) => a + m.qty, 0);
const WOOD = '찬넬 (목찬넬)';

describe('(가) 손잡이 줄 — 키큰장의 찬넬 없는 도어는 「푸쉬」 줄', () => {
  test('LEDGER_SPECS 는 목찬넬 품목이다 (아래 기대값의 전제)', () => {
    expect(X.bomChannelHandleOf(LEDGER_SPECS)).toBe('wood');
    expect(X.bomChannelHandleOf({ handle: 'C찬넬' })).toBe('c');
    expect(X.bomChannelHandleOf({ handle: '스마트바' })).toBe(null);
    expect(X.bomChannelHandleOf({ handle: '푸쉬 도어' })).toBe(null);
    expect(X.bomChannelHandleOf({})).toBe(null);
    expect(X.BOM_HANDLE_PUSH).toBe('푸쉬');
  });

  test('키큰장 3단 (목찬넬) — 목찬넬 1 (맨 아래 단) · 푸쉬 2 (가운데 · 위 단), 합은 도어 장수', () => {
    const r = tall(null);
    expect(handlesOf(r)).toEqual([['목찬넬', 1], ['푸쉬', 2]]);
    expect(doorQty(r)).toBe(3);
  });

  test('양문 키큰장 3단 — 목찬넬 2 · 푸쉬 4', () => {
    const r = tall(null, { W: 800, doors: 2 });
    expect(handlesOf(r)).toEqual([['목찬넬', 2], ['푸쉬', 4]]);
    expect(doorQty(r)).toBe(6);
  });

  test.each([
    ['아래 + 가운데', [0, 1], [['푸쉬', 2]]],            // 합친 도어(목찬넬 단을 낌) 푸쉬 1 + 위 단 푸쉬 1 — 목찬넬 줄은 0 이라 없다
    ['가운데 + 위', [1, 2], [['목찬넬', 1], ['푸쉬', 1]]],   // 아래 단 목찬넬 1 + 합친 도어 푸쉬 1
    ['셋 다', [0, 2], [['푸쉬', 1]]],                    // 합친 도어 한 장 — 푸쉬
  ])('합친 도어 %s — 찬넬 단을 낀 합친 도어는 푸쉬로 센다', (_, merge, want) => {
    const r = tall(merge);
    expect(handlesOf(r)).toEqual(want);
    expect(handlesOf(r).reduce((a, h) => a + h[1], 0)).toBe(doorQty(r));
    // 찬넬 단을 낀 합치기는 그 단의 목찬넬 부재가 없다 (2026-12-07) — 손잡이 줄과 같은 답
    expect(r.materials.some((m) => /목찬넬/.test(m.part))).toBe(merge[0] !== 0);
  });

  test('단 하나만 물은 설계 (단 모듈 TT-) — 아래 단은 목찬넬 줄만, 가운데 · 위 단은 푸쉬 줄만', () => {
    expect(handlesOf(tall(null, { only: 0 }))).toEqual([['목찬넬', 1]]);
    expect(handlesOf(tall(null, { only: 1 }))).toEqual([['푸쉬', 1]]);
    expect(handlesOf(tall(null, { only: 2 }))).toEqual([['푸쉬', 1]]);
  });

  test('하부장이 같이 선 설계 — 하부장 도어는 목찬넬 줄 그대로, 키큰장 가운데 · 위 단만 푸쉬', () => {
    const r = tall(null, { lower: 2, item: { w: 1800 } });
    expect(handlesOf(r)).toEqual([['목찬넬', 3], ['푸쉬', 2]]);
    expect(doorQty(r)).toBe(5);
  });

  test('키큰장이 없는 설계는 예전과 같다 — 푸쉬 줄이 없다', () => {
    const p = tallPayload(null, { lower: 2 });
    p.modules = p.modules.filter((m) => m.section !== 'tall');
    const r = bomOf(p, Object.assign({}, LEDGER_SPECS), { categoryId: 'sink', w: 1200, h: 2300, d: 650 });
    expect(handlesOf(r)).toEqual([['목찬넬', 2]]);
  });

  test('C찬넬 품목도 같은 규칙 — C찬넬 1 · 푸쉬 2', () => {
    const r = tall(null, { specs: { handle: 'C찬넬' } });
    expect(handlesOf(r)).toEqual([['C찬넬', 1], ['푸쉬', 2]]);
  });

  test('찬넬 품목이 아니면 그대로 — 스마트바는 모듈 수 · 푸쉬 도어 · 손잡이 값 없음은 도어 장수 한 줄', () => {
    expect(handlesOf(tall(null, { specs: { handle: '스마트바' } }))).toEqual([['스마트바', 3]]);
    expect(handlesOf(tall(null, { specs: { handle: '푸쉬 도어' } }))).toEqual([['푸쉬 도어', 3]]);
    expect(handlesOf(tall(null, { specs: { handle: undefined } }))).toEqual([['찬넬', 3]]);
    // 스마트바는 합친 도어도 예전 셈 그대로 (모듈 수 — 정해지지 않았다)
    expect(handlesOf(tall([0, 2], { specs: { handle: '스마트바' } }))).toEqual([['스마트바', 3]]);
  });

  test('단순 상자 품목(신발장)의 키큰장 단도 같다 · 띄움 시공은 그대로', () => {
    const shoe = (specs) => tall(null, { specs: Object.assign({ handle: WOOD }, specs), item: { categoryId: 'shoerack' } });
    expect(handlesOf(shoe({ floatH: 0 }))).toEqual([['목찬넬', 1], ['푸쉬', 2]]);
    const floated = shoe({ floatH: 200 });
    expect(handlesOf(floated).map((h) => h[0])).toEqual(['목찬넬']);   // 띄움 시공 키큰장은 정해지지 않았다 — 예전 한 줄
  });

  test('판정 함수 — 가운데 · 위 단 여닫이 도어와 합친 도어만 (서랍 · 플랩 · 상자 단 · 하부장은 아니다)', () => {
    const specs = { handle: WOOD };
    const tier = (hp, more) => Object.assign({ pos: 'lower', type: 'tall', h: 900, w: 600, doorCount: 1, heightParts: hp }, more);
    const bottom = { pedestalH: 60, moldingH: 0 }, middle = { pedestalH: 0, moldingH: 0 }, top = { pedestalH: 0, moldingH: 60 };
    expect(X.bomTallPushDoorOf(tier(bottom), specs, null)).toBe(false);
    expect(X.bomTallPushDoorOf(tier(middle), specs, null)).toBe(true);
    expect(X.bomTallPushDoorOf(tier(top), specs, null)).toBe(true);
    expect(X.bomTallPushDoorOf(tier(undefined), specs, null)).toBe(false);            // 통짜 키큰장 — 좌대 단
    expect(X.bomTallPushDoorOf(tier(top, { doorOpen: 'up' }), specs, null)).toBe(false);   // 플랩
    expect(X.bomTallPushDoorOf(tier(middle, { isDrawer: true }), specs, null)).toBe(false);
    expect(X.bomTallPushDoorOf(tier(middle, { moduleKind: 'rice' }), specs, null)).toBe(false);
    expect(X.bomTallPushDoorOf(tier(bottom), specs, { merged: true, role: 'door' })).toBe(true);
    expect(X.bomTallPushDoorOf(tier(bottom), specs, { merged: false, reason: 'x' })).toBe(false);
    expect(X.bomTallPushDoorOf({ pos: 'lower', type: 'storage', h: 720, w: 600, doorCount: 1 }, specs, null)).toBe(false);
    expect(X.bomTallPushDoorOf(tier(middle), { handle: '스마트바' }, null)).toBe(false);
  });
});

/** 붙박이장 통 하나 900 × 2310 (몸통 2230) — 양문 (bom-door-merge-split 과 같은 모양) */
function wardrobe(preset, o) {
  const opt = o || {};
  const specs = Object.assign({ bodyThickness: 15, wardrobePedestal: 60, wardrobeMoldingH: 20, handleType: 'push' }, opt.specs || {});
  const structure = Object.assign({
    horizontalLayout: 'doorOnly', areaTypes: ['door'], areaWidths: [900], areaIs2D: [true], shelves: [],
    wardrobe: Object.assign({ preset }, opt.wardrobe || {}),
  }, opt.structure || {});
  return bomOf({ modules: [{ id: 'wardrobe-0', section: 'wardrobe', W: 900, H: 2310, D: 620, x: 0, y: 0 }], structures: { 'wardrobe-0': structure } },
    specs, { categoryId: 'wardrobe', w: 900, h: 2310, d: 620 });
}

// ────────────────────────────── (나) 경첩 자리 ──────────────────────────────
const P = X.BOM_HINGE_PLACE;
const hingeRows = (r) => r.hardware.filter((h) => h.category === '경첩');
const mergeNotes = (r) => r.notices.filter((n) => n.code === 'door-merge-hinge').map((n) => n.message);
const panel = (p0, p1, what) => ({ p0, p1, what: what || '선반' });

describe('(나) 경첩 자리 — 위아래 같은 치수 · 고정 판 피하기', () => {
  test('상수 — 끝 110 · A 700 (대표님 예시 = 기본값) · 겹침 30 · 걸음 10 · 범위 300 (2026-12-08 대표님 확인)', () => {
    expect(P).toEqual({ END: 110, INNER: 700, CLEAR: 30, STEP: 10, RANGE: 300 });
    expect(X.BOM_HINGE_MIN_GAP).toBe(100);
  });

  test('대표님 예시 — 2200 도어 4구: 위에서 110 · 700, 아래에서 110 · 700', () => {
    const r = X.bomHingeBoringOf(2200, 4, []);
    expect(r.boring).toEqual([110, 700, 1500, 2090]);
    expect(X.bomHingeSpotText(r.boring, 2200)).toBe('위에서 110 · 700 / 아래에서 110 · 700');
  });

  test.each([
    [771, 2, [110, 661]],                 // 2구 — 그대로
    [975, 3, [110, 488, 865]],            // 3구 — 그대로 (H/2)
    [1375, 3, [110, 688, 1265]],
    [1778, 4, [110, 700, 1078, 1668]],    // 4구 — A 700
    [2178, 4, [110, 700, 1478, 2068]],
    [2270, 4, [110, 700, 1570, 2160]],
    [2200, 5, [110, 700, 1100, 1500, 2090]],   // 5구 — 가운데 H/2
    [1200, 4, [110, 400, 800, 1090]],     // 폭 +1 로 4구가 된 짧은 도어 — A 가 맞지 않아 예전 셈 H/3 (위아래 같은 치수)
    [1499, 4, [110, 500, 999, 1389]],
    [1500, 4, [110, 700, 800, 1390]],     // 안쪽 컵 간격 100 — A 가 맞는다
  ])('판이 없으면 — H %d · %d구 → %j', (H, n, want) => {
    expect(X.bomHingeBoringOf(H, n, []).boring).toEqual(want);
    // HardwareExtractor.boringFor 도 같은 답 (판을 보지 않은 자리)
    expect(new X.HardwareExtractor().boringFor(H, n)).toEqual(want);
  });

  test('4구 — 선반과 겹치면 A 를 위 · 아래 같이 옮긴다 (가장 가까운 값, 위아래 같은 치수 유지)', () => {
    // 위에서 690 ~ 708 선반 — 700 이 겹친다 (컵 중심 ~ 판 면 30 미만). 660 은 판 면에서 30 — 겹치지 않는 가장 가까운 값
    const r = X.bomHingeBoringOf(2178, 4, [panel(690, 708)]);
    expect(r.boring).toEqual([110, 660, 1518, 2068]);
    expect(r.boring[1]).toBe(2178 - r.boring[2]);
    expect(r.hits).toEqual([]);
    expect(r.avoided).toEqual([panel(690, 708)]);
    // 아래쪽(H − A)이 겹쳐도 A 가 같이 옮겨진다
    const low = X.bomHingeBoringOf(2178, 4, [panel(1470, 1488)]);
    expect(low.boring).toEqual([110, 660, 1518, 2068]);
  });

  test('3구 가운데 경첩 — 따로 가장 가까운 자리 (대칭 아님) · 5구 가운데도 따로', () => {
    expect(X.bomHingeBoringOf(1375, 3, [panel(680, 716, '단 이음')]).boring).toEqual([110, 648, 1265]);   // 650 은 판 면에서 30 — 겹치지 않는다
    const five = X.bomHingeBoringOf(2200, 5, [panel(1090, 1108)]);
    expect(five.boring).toEqual([110, 700, 1060, 1500, 2090]);
  });

  test('못 피하면 — 겹침이 가장 적은 값 + 무엇과 겹치는지 (끝 110 은 옮기지 않는다)', () => {
    // 선반이 촘촘해 범위 안 어디에 놓아도 겹친다
    const shelves = Array.from({ length: 40 }, (_, i) => panel(300 + i * 40, 318 + i * 40));
    const r = X.bomHingeBoringOf(2178, 4, shelves);
    expect(r.hits.length).toBeGreaterThan(0);
    expect(r.boring[1]).toBe(2178 - r.boring[2]);
    // 끝 경첩이 판과 겹치면 옮기지 않고 알린다
    const end = X.bomHingeBoringOf(771, 2, [panel(100, 118)]);
    expect(end.boring).toEqual([110, 661]);
    expect(end.hits).toEqual([{ at: 110, what: '선반', p0: 100, p1: 118 }]);
  });

  test('합친 도어 셋 다 2178 — 경첩 행 boring [110, 700, 1478, 2068] · 「단 이음 자리 경첩 확인」 없음 · 알림은 자리', () => {
    const r = tall([0, 2]);
    const rows = hingeRows(r);
    expect(rows.map((h) => [h.spec, h.qty, h.boring])).toEqual([['4구', 4, [110, 700, 1478, 2068]]]);
    expect(rows[0].note).toBe('키큰장 (보링: 110, 700, 1478, 2068)');
    expect(rows[0].note).not.toContain(X.BOM_DOOR_MERGE_CHECK);
    expect(mergeNotes(r)).toEqual(['키큰장(하부단): 합친 도어 — 경첩 4 (위에서 110 · 700 / 아래에서 110 · 700) (도어 H 2178 · 3단)']);
    // 단 이음 판 (위에서) — 383 ~ 413 · 1362 ~ 1392 (몸통 801 · 979 · 400, 이음 선 ± 몸통 15T)
    const panels = X.bomMergedDoorPanelsOf(r.conv.modules[0], r.item.specs, X.bomTallDoorMergeOf(r.conv.modules[0], r.item.specs));
    expect(panels.filter((p) => p.what === '단 이음').map((p) => [p.p0, p.p1])).toEqual([[1362, 1392], [383, 413]]);
  });

  test.each([
    ['아래 + 가운데', [0, 1], '4구', [110, 700, 1078, 1668], '경첩 4 (위에서 110 · 700 / 아래에서 110 · 700) (도어 H 1778 · 2단)'],
    ['가운데 + 위', [1, 2], '3구', [110, 688, 1265], '경첩 3 (위에서 110 / 아래에서 110 / 가운데 위에서 688) (도어 H 1375 · 2단)'],
  ])('합친 도어 %s — 단 이음과 겹치지 않는 자리', (_, merge, spec, boring, text) => {
    const r = tall(merge);
    expect(hingeRows(r).filter((h) => h.boring.length > 2 || h.spec === spec).map((h) => [h.spec, h.boring])).toContainEqual([spec, boring]);
    expect(mergeNotes(r)[0]).toContain(`합친 도어 — ${text}`);
  });

  test('합친 도어 — 단 이음이 가운데 경첩 자리면 옮기고, 그 단 구조 선반도 피한다', () => {
    // 가운데 + 위 몸통 700 · 700 — 합친 도어 1396, 단 이음이 위에서 680 ~ 716 (가운데 경첩 698 과 겹친다)
    const tiers = [{ H: 861, pedestalH: 60, moldingH: 0 }, { H: 700, pedestalH: 0, moldingH: 0 }, { H: 760, pedestalH: 0, moldingH: 60 }];
    const r = tall([1, 2], { tiers });
    const row = hingeRows(r).find((h) => h.moduleKey === tierKey(1));
    expect(row.boring).toEqual([110, 648, 1286]);
    expect(row.note).not.toContain(X.BOM_DOOR_MERGE_CHECK);
    expect(mergeNotes(r)[0]).toContain('경첩 3 (위에서 110 / 아래에서 110 / 가운데 위에서 648)');
    // 맨 아래 단 구조 선반 700 (몸통 밑에서) — 셋 다 합친 2178 도어의 위에서 1469 ~ 1487 → A 를 같이 옮긴다
    const s = tall([0, 2], { over: { 0: { shelves: [700] } } });
    expect(s.conv.modules[0].shelfYs).toEqual([700]);
    expect(hingeRows(s)[0].boring).toEqual([110, 660, 1518, 2068]);
  });

  test('못 피한 합친 도어 — 경첩 행 비고 · 알림에 「단 이음 자리 경첩 확인 — 겹침 …」', () => {
    // 선반을 촘촘히 — 어디에 놓아도 겹친다
    const many = Array.from({ length: 30 }, (_, i) => 100 + i * 25);
    const r = tall([0, 2], { over: { 0: { shelves: many } } });
    const note = hingeRows(r)[0].note;
    expect(note).toContain(`${X.BOM_DOOR_MERGE_CHECK} — 겹침 위에서`);
    expect(mergeNotes(r)[0]).toContain(`${X.BOM_DOOR_MERGE_CHECK}: 겹침 위에서`);
  });

  test('합치지 않은 단 도어 — 3단 (771 · 975 · 396) 보링 그대로, 구조 선반이 겹치면 피한다', () => {
    const r = tall(null);
    expect(hingeRows(r).map((h) => [h.moduleKey, h.boring])).toEqual([
      [tierKey(0), [110, 661]],
      [tierKey(1), [110, 488, 865]],
      [tierKey(2), [110, 286]],
    ]);
    // 가운데 단 979 몸통 선반 490 (몸통 밑에서) — 도어(밑단 2 · 975) 위에서 478 ~ 496 → 가운데 경첩이 옮겨진다
    const s = tall(null, { over: { 1: { shelves: [490] } } });
    expect(hingeRows(s).find((h) => h.moduleKey === tierKey(1)).boring).toEqual([110, 448, 865]);
  });

  test('붙박이장 통도어 (short2 · 2270) — 4구 위아래 같은 치수, 통 배치의 몸통 이음 · 선반을 피한다', () => {
    const r = wardrobe('short2');
    const row = hingeRows(r)[0];
    expect(row.spec).toBe('4구');
    expect(row.boring[0]).toBe(110);
    expect(row.boring[3]).toBe(2270 - 110);
    expect(row.boring[1]).toBe(2270 - row.boring[2]);
    expect(row.note).not.toContain('겹침');
    // 판 (통 배치) — 몸통 이음이 있다
    const wp = X.bomWardrobePanelsOf(r.item, r.conv.modules[0]);
    expect(wp.body.some((p) => p.what === '몸통 이음')).toBe(true);
  });

  test('나눈 도어 (short2) — 도어마다 그 도어 뒤 판만 본다', () => {
    const r = wardrobe('short2', { structure: { doorSplit: true } });
    const rows = hingeRows(r);
    expect(rows.map((h) => h.doorSeq)).toEqual([0, 1]);
    rows.forEach((h) => expect(h.note).not.toContain('겹침'));
  });

  test('플랩 · 마이다는 그대로 — 플랩은 폭 변 보링 · 서랍 단은 경첩 없음', () => {
    const flap = tall(null, { only: 2, over: { 2: { areaDirections: ['up'] } } });
    const f = hingeRows(flap);
    expect(f.map((h) => [h.boringSide, h.boring])).toEqual([['top', [110, 486]]]);
  });

  test('조립 명세 — 경첩 컵 자리가 경첩 행 boring 과 같다 · 사전 검사 통과', () => {
    const Asm = require('../js/detaildesign/bom-assembly.js');
    const Pre = require('../js/detaildesign/bom-preflight.js');
    const r = tall([0, 2], { over: { 0: { shelves: [700] } } });
    const design = { items: [r.item] };
    const { HardwareExtractor } = loadExtractors();
    const spec = Asm.of(design, { HardwareExtractor });
    const cups = spec.items[0].modules.flatMap((m) => m.hardware || []).filter((h) => h.kind === 'hinge' && h.cup != null).map((h) => h.cup);
    expect(cups.slice(0, 4)).toEqual([110, 660, 1518, 2068]);
    // 사전 검사 (도어 밖 · 컵 간격) — 경첩 줄 문제 없음. 셋 다 · 못 피한 도어 · 붙박이장 · 나눈 도어 모두
    [r, tall([0, 1]), tall([1, 2]), tall(null), wardrobe('short2'), wardrobe('short2', { structure: { doorSplit: true } })].forEach((x) => {
      const pre = Pre.check(x.materials, x.hardware, { hingeMinGap: X.BOM_HINGE_MIN_GAP });
      expect(pre.issues.filter((i) => /^hinge/.test(i.code))).toEqual([]);
    });
  });
});

// ────────────────────────────── (다) C찬넬 ──────────────────────────────
const SB = require('../js/detaildesign/bom-site-bar-rules.js');
const F = require('../test-utils/bom-golden/fixtures.js');
const C = X.BOM_C_CHANNEL;
const isWoodFront = (r) => r.part === '목찬넬(전면)' || r.part === '목찬넬(중간 전면)';
/** 골든 픽스처를 손잡이만 바꿔 자재 · 철물 */
function fixtureBom(name, handle) {
  const fx = JSON.parse(JSON.stringify(F[name]));
  if (handle) fx.specs.handle = handle;
  const { MaterialExtractor, HardwareExtractor } = loadExtractors();
  return { materials: new MaterialExtractor().extract({ items: [fx] }).materials, hardware: new HardwareExtractor().extract({ items: [fx] }).hardware };
}

describe('(다) C찬넬 — 목찬넬과 같은 자리 · 조각, 철물 행 (재단 배치 밖)', () => {
  test('상수 — 분류 C찬넬 · 조각 자리를 셀 때 쓰는 목찬넬 이름은 목찬넬 판정에 선다', () => {
    expect(C.CATEGORY).toBe('C찬넬');
    expect([C.TOP, C.MID]).toEqual(['C찬넬', 'C찬넬(중간)']);
    expect(X.bomChannelHandleOf({ handle: C.AS_WOOD })).toBe('wood');
    // 2026-12-09 대표님: 막대 = 사 오는 길이 3000 (목찬넬 막대와 떼어 냄 — bom-c-channel-notch.test.js)
    expect(SB.C_CHANNEL_BAR.NOTE).toContain('막대 = 사 오는 길이 3000');
  });

  test.each(['sink15', 'sinkCorner', 'warehouse'])('%s — C찬넬 조각 = 목찬넬 전면 조각 (길이 · 수량 · 모듈 키)', (name) => {
    const wood = fixtureBom(name, '찬넬 (목찬넬)');
    const c = fixtureBom(name, 'C찬넬');
    const want = wood.materials.filter(isWoodFront)
      .map((r) => [r.part === '목찬넬(중간 전면)' ? C.MID : C.TOP, `${r.h}mm · 실버`, r.qty, r.moduleKey]);
    const got = c.hardware.filter((h) => h.category === C.CATEGORY && h.cChannel).map((h) => [h.item, h.spec, h.qty, h.moduleKey]);
    expect(want.length).toBeGreaterThan(0);
    expect(got).toEqual(want);
    // 목찬넬 품목엔 C찬넬 조각이 없다
    expect(wood.hardware.filter((h) => h.category === C.CATEGORY)).toEqual([]);
    // 판재 행엔 C찬넬 · 목찬넬 행이 없다 — 재단 배치(nesting)에 들지 않는다
    expect(c.materials.filter((r) => /찬넬/.test(r.part))).toEqual([]);
  });

  test('sink15 C찬넬 — 줄 조각 1800 · 1700 + 서랍장 중간 800 (모듈 몫), 줄 조각은 품목 -ep 키 · 모듈 몫은 모듈 이름', () => {
    const rows = fixtureBom('sink15', 'C찬넬').hardware.filter((h) => h.category === C.CATEGORY && h.cChannel);
    expect(rows.map((h) => [h.item, h.cChannel.len, h.qty, h.moduleKey])).toEqual([
      ['C찬넬(중간)', 800, 1, '0-l2'], ['C찬넬', 1800, 1, '0-ep'], ['C찬넬', 1700, 1, '0-ep'],
    ]);
    expect(rows[0].module).toBe('하부장-서랍장-서랍모듈');
    rows.forEach((h) => expect(h.note).toContain('재단 배치에 넣지 않는다'));
  });

  test('C찬넬 품목의 판재 · 다른 철물은 그대로 — C찬넬 조각 행만 더해진다', () => {
    // 조각을 셀 때 품목을 목찬넬로 바꿔 넣은 것이 C찬넬 품목의 자재를 건드리지 않는다
    const { MaterialExtractor, HardwareExtractor } = loadExtractors();
    const fx = JSON.parse(JSON.stringify(F.sink15));
    fx.specs.handle = 'C찬넬';
    const before = JSON.stringify(new MaterialExtractor().extract({ items: [fx] }).materials);
    const hw = new HardwareExtractor().extract({ items: [fx] }).hardware;
    expect(JSON.stringify(new MaterialExtractor().extract({ items: [fx] }).materials)).toBe(before);
    expect(fx.specs.handle).toBe('C찬넬');
    // 손잡이 수 줄 「손잡이 | C찬넬」 은 예전 그대로 있다
    expect(hw.filter((h) => h.category === '손잡이').map((h) => h.item)).toEqual(['C찬넬']);
    // C찬넬 품목 하부 도어는 H − 30 그대로 (도어 치수 안 바꿈)
    const lowerDoor = JSON.parse(before).find((r) => r.part === '도어' && r.moduleKey === '0-l1');
    expect(lowerDoor.h).toBe(708 - 30);
  });

  test('키큰장 아래 단 (C찬넬 품목) — 모듈 몫 한 조각 + 옆 하부장 줄 조각 · (가) 푸쉬 줄도 C찬넬에 든다', () => {
    const c = tall(null, { lower: 2, specs: { handle: 'C찬넬' } });
    const w = tall(null, { lower: 2 });
    const want = w.materials.filter(isWoodFront).map((r) => [`${r.h}mm · 실버`, r.qty, r.moduleKey]);
    expect(c.hardware.filter((h) => h.category === C.CATEGORY && h.cChannel).map((h) => [h.spec, h.qty, h.moduleKey])).toEqual(want);
    expect(want.some((x) => x[2] === tierKey(0))).toBe(true);
    expect(handlesOf(c)).toEqual([['C찬넬', 3], ['푸쉬', 2]]);
  });

  test('C찬넬 막대 — 목찬넬 막대와 같은 셈 (큰 것부터 채우기 · 톱날 4), 막대 길이는 3000 (2026-12-09) · 종류마다 한 행 · 다른 철물은 그대로', () => {
    ['sink15', 'sinkCorner', 'warehouse'].forEach((name) => {
      const c = fixtureBom(name, 'C찬넬');
      const cb = SB.cChannelBarsOf(c.hardware, { barLen: 2420 });
      const lensOf = (item) => c.hardware.filter((h) => h.category === C.CATEGORY && h.item === item && h.cChannel)
        .flatMap((h) => Array(h.qty).fill(h.cChannel.len));
      const qtyOf = (rows, item) => rows.filter((b) => b.item === item).reduce((a, r) => a + r.qty, 0);
      [C.TOP, C.MID].forEach((item) => {
        const pk = SB.packBars(lensOf(item), 3000, 4);
        expect(qtyOf(cb.bars, `${item} 막대`)).toBe(pk.bars.length + pk.over.length);
      });
      expect(cb.rows.filter((h) => h.category !== C.CATEGORY)).toEqual(c.hardware.filter((h) => h.category !== C.CATEGORY));
      cb.bars.forEach((b) => { expect(b.siteBar.barLen).toBe(3000); expect(b.note).toContain('막대 = 사 오는 길이 3000'); });
    });
    // sink15 — 줄 1800 + 1700 → 막대 2 · 중간 800 → 막대 1
    const s = SB.cChannelBarsOf(fixtureBom('sink15', 'C찬넬').hardware, { barLen: 2420 }).bars;
    expect(s.map((b) => [b.item, b.qty])).toEqual([['C찬넬(중간) 막대', 1], ['C찬넬 막대', 2]]);
  });

  test('막대보다 긴 조각은 [확인 필요] · 조각이 없으면 막대 행도 없다', () => {
    const piece = (len, qty) => ({ category: 'C찬넬', item: 'C찬넬', spec: `${len}mm`, qty, unit: 'EA', cChannel: { len, kind: 'top' } });
    const r = SB.cChannelBarsOf([piece(3100, 1), piece(1000, 2)], { barLen: 2420 });
    expect(r.bars).toHaveLength(1);
    expect(r.bars[0].qty).toBe(2);   // 1000 + 1000 한 막대 · 3100 은 넘침 하나 (막대 3000 — 2026-12-09)
    expect(r.bars[0].note).toContain('[확인 필요] 3000 보다 긴 조각 3100');
    expect(SB.cChannelBarsOf([{ category: '경첩', qty: 2 }]).bars).toEqual([]);
  });
});

describe('(다) C찬넬 측판 따내기 — 2026-12-08 대표님 Q7 ② 「65,28」 (2026-12-09 엔진 적용 — bom-c-channel-notch.test.js)', () => {
  test('상수 — 목찬넬 70 × 40 과 같은 차례 (높이 65 · 깊이 28)', () => {
    expect(X.BOM_C_CHANNEL_NOTCH).toEqual({ H: 65, D: 28 });
    const DR = require('../js/detaildesign/bom-drawer-rules.js').DRAWER_RULES;
    expect([DR.CHANNEL_TOP_NOTCH_H, DR.CHANNEL_BASE_W]).toEqual([70, 40]);
  });

  test('2026-12-09 대표님 「1. 추천」 — C찬넬 품목도 따내기 65×28 (목찬넬과 같은 짜임, 자세한 셈은 bom-c-channel-notch.test.js)', () => {
    const c = fixtureBom('sink15', 'C찬넬');
    const sides = c.materials.filter((r) => r.part === '측판' && r.moduleKey === '0-l1');
    expect(sides.length).toBeGreaterThan(0);
    sides.forEach((r) => expect(String(r.note || '')).toBe('C찬넬 따내기 상단 65×28'));
  });
});
