/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, global, describe, test, expect */
/**
 * 2026-12-09 대표님 — C찬넬.
 *
 *   측판 따내기  「1. 추천」 (①) C찬넬 따내기 65 × 28 은 목찬넬(70 × 40)과 같은 짜임 — 앞 밴드는 따내기 아래 · 처짐방지목 H − 2T − 65 ·
 *               세로칸막이 · 속서랍 윗선 65 · 서랍 박스 칸 · 멍가림판 H − 65. 서랍장 중간 따내기도 65 (깊이 28 — 위와 같게).
 *               MDF 목찬넬 전면 · 지면판은 없다 (C찬넬은 알루미늄 — 조각은 철물 행). 하부장 도어 높이 식은 그대로.
 *   키큰장 도어  (2026-12-09 대표님) C찬넬 바닥 단(따내기가 걸리는 단) 도어는 목찬넬처럼 H − 30. 바닥 단을 낀 합친 도어(푸쉬)도 목찬넬과 같은 높이 ·
 *               자리 · 경첩 (아래 끝 = 몸통 바닥). 가운데 · 위 단은 그대로.
 *
 * 골든 픽스처를 손잡이만 바꿔 쓴다 (목찬넬 품목은 골든 시험이 지킨다).
 */
global.dlog = global.dlog || (() => {});
const WR = require('../js/detaildesign/bom-wardrobe-rules.js');
global.DadamWardrobeRules = WR;
const { loadConverter, LEDGER_SPECS } = require('../test-utils/bom-parts');
const { loadExtractors } = require('../test-utils/bom-golden/golden');
require('../js/detaildesign/bom-open-cabinet-rules.js');
const X = require('../js/detaildesign/extractors.js');
const DRules = require('../js/detaildesign/bom-drawer-rules.js');
const IR = require('../js/detaildesign/bom-interior-rules.js');
const Asm = require('../js/detaildesign/bom-assembly.js');
const F = require('../test-utils/bom-golden/fixtures.js');
const { findOverlaps, IDENTITY } = require('../test-utils/box-overlap.js');

const DR = DRules.DRAWER_RULES;
const WOOD = '찬넬 (목찬넬)';
const CCH = 'C찬넬';

function fixtureItem(name, handle) {
  const fx = JSON.parse(JSON.stringify(F[name]));
  if (handle) fx.specs.handle = handle;
  return fx;
}
/** 골든 픽스처를 손잡이만 바꿔 자재 · 철물 */
function fixtureBom(name, handle) {
  const fx = fixtureItem(name, handle);
  const { MaterialExtractor, HardwareExtractor } = loadExtractors();
  return { item: fx, materials: new MaterialExtractor().extract({ items: [fx] }).materials, hardware: new HardwareExtractor().extract({ items: [fx] }).hardware };
}
const rowsOf = (r, mk, part) => r.materials.filter((m) => m.moduleKey === mk && m.part === part);
const one = (r, mk, part, module) => {
  const hit = rowsOf(r, mk, part).filter((m) => !module || m.module === module);
  expect(hit).toHaveLength(1);
  return hit[0];
};
/** 조립 명세 — 모듈 하나 */
function asmModule(item, mk) {
  const design = { items: [item] };
  const { MaterialExtractor } = loadExtractors();
  const spec = Asm.of(design, { materials: new MaterialExtractor().extract(design).materials });
  const m = spec.items[0].modules.find((x) => x.moduleKey === mk);
  expect(m).toBeTruthy();
  return m;
}
const overlapsOf = (m) => findOverlaps(m.parts.map((p) => ({ id: p.id, part: p, solids: Asm.solidsOf(p).map((s) => Object.assign({ m: IDENTITY }, s)) })));

describe('C찬넬 측판 따내기 65 × 28 — 목찬넬과 같은 짜임 (2026-12-09 대표님 「1. 추천」)', () => {
  test('상수 — 위 65 × 28 · 중간 65 (깊이 28), extractors BOM_C_CHANNEL_NOTCH 와 같은 값 · 목찬넬은 그대로 70 × 40 · 90', () => {
    expect([DR.C_CHANNEL_TOP_NOTCH_H, DR.C_CHANNEL_NOTCH_D, DR.C_CHANNEL_MID_NOTCH_H]).toEqual([65, 28, 65]);
    expect(X.BOM_C_CHANNEL_NOTCH).toEqual({ H: DR.C_CHANNEL_TOP_NOTCH_H, D: DR.C_CHANNEL_NOTCH_D });
    expect(DRules.channelNotchOf('c')).toEqual({ kind: 'c', label: 'C찬넬', topH: 65, d: 28, midH: 65 });
    expect(DRules.channelNotchOf('wood')).toEqual({ kind: 'wood', label: '목찬넬', topH: 70, d: 40, midH: 90 });
    expect(DRules.channelNotchOf(null)).toBeNull();
    expect(X.bomChannelNotchOf({ handle: CCH }).topH).toBe(65);
    expect(X.bomChannelNotchOf({ handle: '스마트바' })).toBeNull();
    expect(DRules.channelNotchOfNote('C찬넬 따내기 상단 65×28 + 중간 65×28 ×1').kind).toBe('c');
    expect(DRules.channelNotchOfNote('목찬넬 따내기 상단 70×40').kind).toBe('wood');
    expect(DRules.channelNotchOfNote('sakuri(15→3mm)')).toBeNull();
  });

  test('비고 글 — 목찬넬은 예전 글 그대로, C찬넬은 같은 꼴에 65×28', () => {
    const L = { midCount: 1 };
    expect(DRules.notchNote(L)).toBe('목찬넬 따내기 상단 70×40 + 중간 90×40 ×1');
    expect(DRules.notchNote(L, DRules.channelNotchOf('wood'))).toBe(DRules.notchNote(L));
    expect(DRules.notchNote(L, DRules.channelNotchOf('c'))).toBe('C찬넬 따내기 상단 65×28 + 중간 65×28 ×1');
    const split = { midCount: 2, split: { viaMid: true } };
    expect(DRules.splitNotchNotes(split)).toEqual({ door: '목찬넬 따내기 상단 70×40', drawer: '목찬넬 따내기 상단 90×40 + 중간 90×40 ×1' });
    expect(DRules.splitNotchNotes(split, DRules.channelNotchOf('c'))).toEqual({ door: 'C찬넬 따내기 상단 65×28', drawer: 'C찬넬 따내기 상단 65×28 + 중간 65×28 ×1' });
  });

  test('sink15 — 하부장 측판 비고 · 처짐방지목 H − 2T − 65 · 서랍 모듈 중간 따내기 65, MDF 목찬넬 행 없음, 도어 H − 30 그대로', () => {
    const w = fixtureBom('sink15', WOOD);
    const c = fixtureBom('sink15', CCH);
    const H = 708, T = 15;
    ['0-l1', '0-l3', '0-l4', '0-l5'].forEach((mk) => {
      expect(one(w, mk, '측판').note).toBe('목찬넬 따내기 상단 70×40');
      expect(one(c, mk, '측판').note).toBe('C찬넬 따내기 상단 65×28');
    });
    expect(one(w, '0-l1', '밴드(처짐방지)').h).toBe(H - 2 * T - 70);
    expect(one(c, '0-l1', '밴드(처짐방지)').h).toBe(H - 2 * T - 65);
    // 위 도어 + 아래 서랍 (두 몸통) — 도어 몸통 상단 65 · 서랍 모듈 중간 65
    expect(one(c, '0-l2', '측판', '하부장-서랍장').note).toBe('C찬넬 따내기 상단 65×28');
    expect(one(c, '0-l2', '측판', '하부장-서랍장-서랍모듈').note).toBe('C찬넬 따내기 중간 65×28 ×1');
    expect(one(c, '0-l2', '밴드(처짐방지)').h).toBe(one(w, '0-l2', '밴드(처짐방지)').h + 5);
    // MDF 목찬넬 부재는 없다 (C찬넬 조각은 철물 행)
    expect(c.materials.filter((r) => /찬넬/.test(r.part))).toEqual([]);
    // 도어 · 서랍 앞판 높이는 목찬넬 품목과 같다
    const fronts = (r) => r.materials.filter((m) => m.part === '도어' || m.part === '서랍도어').map((m) => [m.moduleKey, m.w, m.h, m.qty]);
    expect(fronts(c)).toEqual(fronts(w));
    expect(one(c, '0-l1', '도어').h).toBe(H - 30);
  });

  test('서랍 박스 칸 — 위 따내기 65 + 밴드 밑부터 · 중간 따내기 65 밑부터 (목찬넬 70 · 90 자리)', () => {
    const fronts = [{ kind: 'drawer' }, { kind: 'drawer' }, { kind: 'drawer' }];
    const w = DRules.layoutDrawerModule({ H: 708, T: 15, fronts });
    const c = DRules.layoutDrawerModule({ H: 708, T: 15, fronts, channelNotch: DRules.channelNotchOf('c') });
    expect(DRules.layoutDrawerModule({ H: 708, T: 15, fronts, channelNotch: DRules.channelNotchOf('wood') })).toEqual(w);
    expect(c.fronts.map((f) => [f.y0, f.y1])).toEqual(w.fronts.map((f) => [f.y0, f.y1]));   // 전면은 그대로
    expect(c.channels.map((x) => [x.kind, x.y, x.notchH, x.notchD])).toEqual(w.channels.map((x) => [x.kind, x.y, x.kind === 'top' ? 65 : 65, 28]));
    expect(c.fronts[0].zone.top).toBe(65 + 15);
    expect(w.fronts[0].zone.top).toBe(70 + 15);
    const midI = w.fronts.findIndex((f) => f.channelAbove === 'mid');
    expect(midI).toBeGreaterThan(0);
    expect(c.fronts[midI].zone.top).toBe(w.fronts[midI].zone.top - (90 - 65));
    // 250 칸 규칙 — 250 − 따내기 − 밴드 15 − 지판 15
    expect(250 - DR.C_CHANNEL_TOP_NOTCH_H - 15 - 15).toBe(155);
  });

  test('storage 단순 상자 — 서랍장 · 하부장 측판 비고 65×28, MDF 목찬넬 행 없음', () => {
    const c = fixtureBom('storage', CCH);
    const sides = c.materials.filter((m) => m.part === '측판' && /하부장/.test(m.module) && !/키큰|장-1/.test(m.module));
    expect(sides.length).toBeGreaterThan(0);
    expect(sides.some((m) => /C찬넬 따내기 상단 65×28/.test(m.note))).toBe(true);
    sides.forEach((m) => expect(m.note || '').not.toMatch(/목찬넬/));
    expect(c.materials.filter((r) => /찬넬/.test(r.part))).toEqual([]);
  });

  test('조립 명세 sink15 — 측판 따내기 (D − 28 … D) × (H − 65 … H) · 앞 밴드 윗면 H − 65 · 처짐방지목이 앞 밴드 밑에 닿는다 · 겹침 없음', () => {
    const c = fixtureItem('sink15', CCH);
    const m = asmModule(c, '0-l1');
    const side = m.parts.find((p) => p.part === '측판');
    const D = 550, H = 708;
    expect(side.features.map((f) => [f.src, f.u0, f.u1, f.v0, f.v1])).toEqual([['channel-top', D - 28, D, H - 65, H]]);
    const bands = m.parts.filter((p) => p.part === '밴드').map((p) => p.box.max[1]).sort((a, b) => a - b);
    expect(bands).toEqual([H - 65, H]);
    const brace = m.parts.find((p) => p.part === '밴드(처짐방지)');
    expect(brace.box.max[1]).toBe(H - 65 - 15);
    expect(m.unplaced || []).toEqual([]);
    expect(overlapsOf(m)).toEqual([]);
    // 서랍장 (두 몸통) — 서랍 모듈 중간 따내기 65 × 28, 겹침 없음
    const d = asmModule(c, '0-l2');
    const mids = d.parts.filter((p) => p.part === '측판').flatMap((p) => p.features).filter((f) => f.src === 'channel-mid');
    expect(mids.length).toBeGreaterThan(0);
    mids.forEach((f) => { expect(f.v1 - f.v0).toBe(65); expect(f.u1 - f.u0).toBe(28); });
    expect(d.unplaced || []).toEqual([]);
    expect(overlapsOf(d)).toEqual([]);
  });

  test('sinkCorner 하부 멍장 — 멍가림판 H − 65 (C찬넬이 멍 구간을 지난다) · ㄱ자 기둥 H − 2T − 65 · 조립 명세가 놓는다', () => {
    const c = fixtureBom('sinkCorner', CCH);
    const cover = one(c, '0-corner-blind-lower', '멍가림판');
    expect(cover.h).toBe(708 - 65);
    expect(cover.note).toContain('C찬넬 따내기 아래까지 (C찬넬이 멍 구간을 지난다)');
    const w = fixtureBom('sinkCorner', WOOD);
    expect(one(w, '0-corner-blind-lower', '멍가림판').note).toContain('목찬넬 따내기 아래까지 (목찬넬이 멍 구간을 지난다)');
    expect(one(c, '0-corner-blind-lower', '밴드(처짐방지·멍장)').h).toBe(708 - 30 - 65);
    const m = asmModule(c.item, '0-corner-blind-lower');
    expect((m.unplaced || []).map((u) => u.reason)).toEqual([]);
  });

  test('세로칸막이 — C찬넬 하부장은 앞 밴드 밑까지 H − 2T − 65', () => {
    const T = 15, D = 550, H = 708;
    const L = IR.interiorLayoutOf({ W: 900, H, D, T, mids: 1, cols: [2, 0] });
    const modules = [{ id: 'd', section: 'lower', W: 900, H: 870, D, x: 0, y: 70, areaH: 870 }];
    const structures = { d: {
      moduleKind: 'normal', verticalCount: 1, horizontalLayout: 'doorOnly', areaTypes: ['door'], areaDirections: ['left'], areaWidths: [900], areaIs2D: [true],
      shelves: L.shelves, interior: { mids: 1, inner: 0, cols: [2, 0] },
    } };
    const bom = (handle) => {
      const specs = Object.assign({}, LEDGER_SPECS, { handle, finishLeftType: 'None', finishLeftWidth: 0, finishRightType: 'None', finishRightWidth: 0 });
      const conv = loadConverter()._convertPlannerModules({ modules, structures, hasStructures: true }, specs);
      const { MaterialExtractor } = loadExtractors();
      return new MaterialExtractor().extract({ items: [{ categoryId: 'sink', w: 900, h: 2310, d: 650, specs, modules: conv.modules }] }).materials;
    };
    const div = (rows) => rows.filter((r) => r.part === '세로칸막이').map((r) => r.h);
    expect(div(bom(WOOD))).toEqual([H - 2 * T - 70]);
    expect(div(bom(CCH))).toEqual([H - 2 * T - 65]);
  });
});

/** 세 단 키큰장 (하부 861 좌대 60 · 중간 979 · 상부 460 상몰딩 60) — bom-dec08-handle-hinge-channel 과 같은 스택 */
function tallBom(handle, merge) {
  const tiers = [{ H: 861, pedestalH: 60, moldingH: 0 }, { H: 979, pedestalH: 0, moldingH: 0 }, { H: 460, pedestalH: 0, moldingH: 60 }];
  const facts = tiers.map((t) => ({ h: t.H - t.pedestalH - t.moldingH, pedestalH: t.pedestalH, kind: 'door', doors: 1, hinge: 'left' }));
  const modules = [];
  const structures = {};
  tiers.forEach((t, i) => {
    modules.push({ id: `tall-${i}`, section: 'tall', W: 600, H: t.H, D: 620, x: 0, y: 0, areaH: 2300 });
    const s = { moduleKind: 'normal', verticalCount: 1, horizontalLayout: 'doorOnly', areaTypes: ['door'], areaDirections: ['left'],
      areaWidths: [600], areaIs2D: [false], legH: 0, pedestalH: t.pedestalH, moldingH: t.moldingH, shelves: [] };
    if (merge && i >= merge[0] && i <= merge[1]) s.doorMerge = { role: i === merge[0] ? 'door' : 'none', span: facts.slice(merge[0], merge[1] + 1) };
    structures[`tall-${i}`] = s;
  });
  const specs = Object.assign({}, LEDGER_SPECS, { handle });
  const conv = loadConverter()._convertPlannerModules({ modules, structures, hasStructures: true }, specs);
  const { MaterialExtractor } = loadExtractors();
  return new MaterialExtractor().extract({ items: [{ categoryId: 'sink', w: 600, h: 2300, d: 650, specs, modules: conv.modules }] }).materials;
}

describe('키큰장 단 — C찬넬도 바닥 단만 따내기, 바닥 단 도어 H − 30 (목찬넬과 같다)', () => {
  test('바닥 단 측판 65×28 · 처짐방지목 길이 = 목찬넬 + 5 · 가운데 · 위 단은 따내기 없음', () => {
    const w = tallBom(WOOD);
    const c = tallBom(CCH);
    const side = (rows, i) => rows.find((r) => r.part === '측판' && r.moduleKey === `0-planner-tall-${i}-0`);
    expect(side(w, 0).note).toBe('목찬넬 따내기 상단 70×40');
    expect(side(c, 0).note).toBe('C찬넬 따내기 상단 65×28');
    [1, 2].forEach((i) => expect(side(c, i).note || '').not.toMatch(/따내기/));
    // MDF 목찬넬 ㄴ자는 목찬넬 품목에만
    expect(w.some((r) => r.part === '목찬넬(전면)')).toBe(true);
    expect(c.some((r) => /찬넬/.test(r.part))).toBe(false);
  });

  test('2026-12-09 대표님 — C찬넬 바닥 단 도어 H − 30 (목찬넬과 같다) · 가운데 · 위 단은 푸쉬 H − 4 그대로', () => {
    const w = tallBom(WOOD);
    const c = tallBom(CCH);
    const doors = (rows) => [0, 1, 2].map((i) => rows.find((r) => r.part === '도어' && r.moduleKey === `0-planner-tall-${i}-0`).h);
    expect(doors(w)).toEqual([801 - 30, 979 - 4, 400 - 4]);
    expect(doors(c)).toEqual(doors(w));
    // 스마트바 · 푸쉬 도어 품목은 그대로 — 바닥 단도 H − 4
    expect(doors(tallBom('스마트바'))).toEqual([801 - 4, 979 - 4, 400 - 4]);
    expect(doors(tallBom('푸쉬 도어'))).toEqual([801 - 4, 979 - 4, 400 - 4]);
  });

  /** 세 단 키큰장 품목 (tallBom 과 같은 스택) — 조립 명세 · 철물을 보려고 품목째 */
  const tallItem = (handle, merge) => {
    const tiers = [{ H: 861, pedestalH: 60, moldingH: 0 }, { H: 979, pedestalH: 0, moldingH: 0 }, { H: 460, pedestalH: 0, moldingH: 60 }];
    const facts = tiers.map((t) => ({ h: t.H - t.pedestalH - t.moldingH, pedestalH: t.pedestalH, kind: 'door', doors: 1, hinge: 'left' }));
    const modules = [];
    const structures = {};
    tiers.forEach((t, i) => {
      modules.push({ id: `tall-${i}`, section: 'tall', W: 600, H: t.H, D: 620, x: 0, y: 0, areaH: 2300 });
      const s = { moduleKind: 'normal', verticalCount: 1, horizontalLayout: 'doorOnly', areaTypes: ['door'], areaDirections: ['left'],
        areaWidths: [600], areaIs2D: [false], legH: 0, pedestalH: t.pedestalH, moldingH: t.moldingH, shelves: [] };
      if (merge && i >= merge[0] && i <= merge[1]) s.doorMerge = { role: i === merge[0] ? 'door' : 'none', span: facts.slice(merge[0], merge[1] + 1) };
      structures[`tall-${i}`] = s;
    });
    const specs = Object.assign({}, LEDGER_SPECS, { handle });
    const conv = loadConverter()._convertPlannerModules({ modules, structures, hasStructures: true }, specs);
    return { categoryId: 'sink', w: 600, h: 2300, d: 650, specs, modules: conv.modules };
  };
  const mk = '0-planner-tall-0-0';
  const doorBox = (item) => asmModule(item, mk).parts.filter((p) => p.part === '도어').map((p) => [p.box.min[1], p.box.max[1]]);
  const hinge = (item) => {
    const { HardwareExtractor } = loadExtractors();
    return new HardwareExtractor().extract({ items: [item] }).hardware.filter((h) => h.moduleKey === mk && /경첩/.test(h.category || h.item)).map((h) => [h.qty, h.boring]);
  };

  test('C찬넬 바닥 단 — 조립 자리 도어 밑단 = 몸통 바닥 (목찬넬과 같다) · 경첩 수 · 보링이 도어 H 771 을 따른다', () => {
    const w = tallItem(WOOD), c = tallItem(CCH);
    expect(doorBox(c)).toEqual(doorBox(w));
    expect(doorBox(c)).toHaveLength(1);
    expect(doorBox(c)[0][1] - doorBox(c)[0][0]).toBe(801 - 30);
    expect(hinge(c)).toEqual(hinge(w));
    expect(hinge(c)).toEqual([[2, [110, 661]]]);
  });

  test.each([
    ['아래 + 가운데', [0, 1], 1778, [[4, [110, 700, 1078, 1668]]]],
    ['셋 다', [0, 2], 2178, [[4, [110, 700, 1478, 2068]]]],
  ])('C찬넬 합친 도어 %s — 높이 · 조립 자리(밑단 = 몸통 바닥) · 경첩 보링이 목찬넬과 같다', (_, merge, doorH, hinges) => {
    const w = tallItem(WOOD, merge), c = tallItem(CCH, merge);
    expect(doorBox(c)).toEqual(doorBox(w));
    expect(doorBox(c)).toEqual([[0, doorH]]);
    expect(hinge(c)).toEqual(hinge(w));
    expect(hinge(c)).toEqual(hinges);
  });

  test('합친 도어 단은 C찬넬이어도 따내기를 뺀다 (목찬넬과 같다)', () => {
    const c = tallBom(CCH, [0, 1]);
    const w = tallBom(WOOD, [0, 1]);
    const side = (rows) => rows.find((r) => r.part === '측판' && r.moduleKey === '0-planner-tall-0-0');
    expect(side(w).note || '').not.toMatch(/따내기/);
    expect(side(c).note || '').not.toMatch(/따내기/);
    // 2026-12-09: 합친 도어(푸쉬)도 목찬넬과 같다 — 아래 + 가운데 1778 · 셋 다 2178 (바닥 단 H − 30 → 아래 끝 = 몸통 바닥)
    const merged = (rows) => rows.find((r) => r.part === '도어' && r.moduleKey === '0-planner-tall-0-0');
    expect([merged(c).h, merged(c).note]).toEqual([1778, '합친 도어 (2단) · 푸쉬']);
    expect(merged(c)).toEqual(merged(w));
    expect(merged(tallBom(CCH, [0, 2])).h).toBe(2178);
    expect(merged(tallBom(CCH, [0, 2]))).toEqual(merged(tallBom(WOOD, [0, 2])));
  });
});

const SB = require('../js/detaildesign/bom-site-bar-rules.js');
const piece = (len, qty, extra) => Object.assign({ category: 'C찬넬', item: 'C찬넬', manufacturer: '-', spec: `${len}mm`, qty, unit: 'EA', cChannel: { len, kind: 'top' } }, extra || {});

describe('C찬넬 막대 길이 3000 — 사 오는 알루미늄 길이 (2026-12-09 대표님)', () => {
  test('상수 — C찬넬 막대 3000 · 목찬넬 막대(원장 2440) 와 따로 · 톱날 4 그대로', () => {
    expect(SB.C_CHANNEL_BAR.LEN).toBe(3000);
    expect(SB.SITE_BAR_RULES.LEN).toBe(2440);
    expect(SB.SITE_BAR_RULES.KERF).toBe(4);
  });

  test('1500 + 1496 (+ 톱날 4) = 3000 은 막대 하나 — 목찬넬 막대 길이(barLen 2420)를 넘겨도 3000 으로 센다', () => {
    const r = SB.cChannelBarsOf([piece(1500, 1), piece(1496, 1)], { barLen: 2420 });
    expect(r.bars.map((b) => [b.item, b.qty, b.siteBar.barLen, b.siteBar.kerf])).toEqual([['C찬넬 막대', 1, 3000, 4]]);
    expect(SB.cChannelBarsOf([piece(1500, 1), piece(1497, 1)]).bars[0].qty).toBe(2);   // 톱날 4 를 넣으면 3001
  });

  test('톱날은 부르는 쪽 값을 쓴다 (재단기 설정)', () => {
    expect(SB.cChannelBarsOf([piece(1500, 1), piece(1497, 1)], { kerf: 3 }).bars[0].qty).toBe(1);
  });
});

describe('C찬넬 마감캡 · 꺽쇠 — 조각마다 2개씩 (2026-12-09 대표님)', () => {
  const CC = X.BOM_C_CHANNEL;
  const fitRows = (hw) => hw.filter((h) => h.category === CC.CATEGORY && !h.cChannel);
  const piecesBy = (hw) => {
    const m = new Map();
    hw.filter((h) => h.category === CC.CATEGORY && h.cChannel).forEach((h) => {
      const k = `${h.moduleKey || ''}|${h.module || ''}`;
      m.set(k, (m.get(k) || 0) + h.qty);
    });
    return m;
  };

  test('상수 — 마감캡 · 꺽쇠 조각마다 2', () => {
    expect([CC.CAP, CC.CAP_PER_PIECE, CC.BRACKET, CC.BRACKET_PER_PIECE]).toEqual(['C찬넬 마감캡', 2, 'C찬넬 꺽쇠', 2]);
  });

  test('sink15 — 서랍장 중간 조각 1 → 마감캡 2 · 꺽쇠 2 (모듈 몫), 줄 조각 2 → 마감캡 4 · 꺽쇠 4 (품목 -ep)', () => {
    const hw = fixtureBom('sink15', CCH).hardware;
    expect(fitRows(hw).map((h) => [h.item, h.spec, h.qty, h.unit, h.moduleKey, h.module || ''])).toEqual([
      ['C찬넬 마감캡', '실버', 2, 'EA', '0-l2', '하부장-서랍장-서랍모듈'],
      ['C찬넬 꺽쇠', '실버', 2, 'EA', '0-l2', '하부장-서랍장-서랍모듈'],
      ['C찬넬 마감캡', '실버', 4, 'EA', '0-ep', ''],
      ['C찬넬 꺽쇠', '실버', 4, 'EA', '0-ep', ''],
    ]);
    // 조각 비고의 중간 따내기도 C찬넬 크기
    const mid = hw.find((h) => h.item === CC.MID);
    expect(mid.note).toContain('중간 따내기 65×28');
    expect(mid.note).not.toContain('90×40');
  });

  test.each(['sink15', 'sinkCorner', 'warehouse', 'storage'])('%s — 모듈 키마다 마감캡 = 꺽쇠 = 조각 수 × 2', (name) => {
    const hw = fixtureBom(name, CCH).hardware;
    const want = piecesBy(hw);
    expect(want.size).toBeGreaterThan(0);
    want.forEach((n, k) => {
      const at = fitRows(hw).filter((h) => `${h.moduleKey || ''}|${h.module || ''}` === k);
      expect(at.map((h) => [h.item, h.qty])).toEqual([[CC.CAP, n * 2], [CC.BRACKET, n * 2]]);
    });
    expect(fitRows(fixtureBom(name, WOOD).hardware)).toEqual([]);
  });

  test('막대로 바꿀 때 마감캡 · 꺽쇠 줄은 그대로 남는다 (조각만 막대로)', () => {
    const hw = fixtureBom('sink15', CCH).hardware;
    const r = SB.cChannelBarsOf(hw);
    expect(fitRows(r.rows.filter((h) => !h.siteBar))).toEqual(fitRows(hw));
  });
});

describe('C찬넬 색 specs.handleColor — 줄 규격 끝에 색 (2026-12-09 대표님)', () => {
  const CC = X.BOM_C_CHANNEL;
  const cRows = (hw) => hw.filter((h) => h.category === CC.CATEGORY);
  const withColor = (name, color) => {
    const fx = fixtureItem(name, CCH);
    if (color !== undefined) fx.specs.handleColor = color;
    const { HardwareExtractor } = loadExtractors();
    return new HardwareExtractor().extract({ items: [fx] }).hardware;
  };

  test('상수 — 실버 · 흑니켈 · 골드 · 화이트, 없거나 모르는 값은 실버', () => {
    expect(X.BOM_C_CHANNEL_COLOR.VALUES).toEqual(['실버', '흑니켈', '골드', '화이트']);
    expect(X.bomCChannelColorOf({})).toBe('실버');
    expect(X.bomCChannelColorOf({ handleColor: '로즈골드' })).toBe('실버');
    expect(X.bomCChannelColorOf({ handleColor: '흑니켈' })).toBe('흑니켈');
  });

  test('행 계약 — 조각 · 막대 「<길이>mm · <색>」, 마감캡 · 꺽쇠 「<색>」', () => {
    const hw = withColor('sink15', '골드');
    cRows(hw).forEach((h) => {
      if (h.cChannel) { expect(h.spec).toBe(`${h.cChannel.len}mm · 골드`); expect(h.cChannel.color).toBe('골드'); }
      else expect(h.spec).toBe('골드');
    });
    const bars = SB.cChannelBarsOf(hw).bars;
    expect(bars.map((b) => [b.item, b.spec, b.qty, b.siteBar.color])).toEqual([['C찬넬(중간) 막대', '3000mm · 골드', 1, '골드'], ['C찬넬 막대', '3000mm · 골드', 2, '골드']]);
    // 색이 없으면 실버
    expect(SB.cChannelBarsOf(withColor('sink15')).bars.map((b) => b.spec)).toEqual(['3000mm · 실버', '3000mm · 실버']);
  });

  test('색은 C찬넬 줄에만 — 손잡이 줄 「C찬넬」 · 다른 철물 · 판재는 색과 무관, 목찬넬 품목은 handleColor 를 읽지 않는다', () => {
    const silver = withColor('sink15', '실버');
    const black = withColor('sink15', '흑니켈');
    const strip = (hw) => hw.filter((h) => h.category !== CC.CATEGORY);
    expect(strip(black)).toEqual(strip(silver));
    const handle = black.filter((h) => h.category === '손잡이');
    expect(handle.map((h) => h.item)).toEqual(['C찬넬']);
    const wood = fixtureItem('sink15', WOOD);
    const { MaterialExtractor, HardwareExtractor } = loadExtractors();
    const before = { m: new MaterialExtractor().extract({ items: [wood] }).materials, h: new HardwareExtractor().extract({ items: [wood] }).hardware };
    wood.specs.handleColor = '골드';
    expect(new MaterialExtractor().extract({ items: [wood] }).materials).toEqual(before.m);
    expect(new HardwareExtractor().extract({ items: [wood] }).hardware).toEqual(before.h);
  });
});
