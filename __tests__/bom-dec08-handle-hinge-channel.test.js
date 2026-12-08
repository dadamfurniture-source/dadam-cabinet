/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, global, describe, test, expect */
/**
 * 2026-12-08 대표님 세 가지 — 손잡이 줄 · 경첩 자리 · C찬넬.
 *
 *   (가) 손잡이 줄  찬넬 품목(목찬넬 · C찬넬)의 키큰장에서 찬넬이 달리지 않아 푸쉬로 여는 도어는 「손잡이 | 푸쉬」 줄로 따로 (② 안).
 *                   두 줄의 합 = 예전 한 줄의 수량. 키큰장이 아닌 모듈 · 스마트바 품목은 그대로.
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
