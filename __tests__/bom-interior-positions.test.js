/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect */
/**
 * 모듈 속 정한 자리 (2026-12-03 대표님 「선반이나 서랍 등의 옵션도 … 드래그시 위치 변경」 · 질문 창 「추천대로」,
 *   js/detaildesign/bom-interior-rules.js 「정한 자리」 · docs/design-rules/interior-parts.md §3.1).
 *
 *   ys  칸마다 선반 밑면 자리 (칸 바닥에서) — 장수 = 목록 길이, 이웃 판 중심 사이가 최소(일반 200 · 신발장 150)보다 좁으면 막는다
 *   xs  세로칸막이 왼쪽 면 자리 (몸통 왼쪽 겉면부터) — 칸 균등 대신, 칸 폭 최소 200 (붙박이장 MIN_CELL_W)
 *   자리가 없는 모듈은 예전과 같다 (bom-interior-parts.test.js).
 */
const { loadConverter, LEDGER_SPECS } = require('../test-utils/bom-parts');
const { loadExtractors } = require('../test-utils/bom-golden/golden');
require('../js/detaildesign/bom-open-cabinet-rules.js');
const IR = require('../js/detaildesign/bom-interior-rules.js');
const WR = require('../js/detaildesign/bom-wardrobe-rules.js');
const Asm = require('../js/detaildesign/bom-assembly.js');
const Check = require('../js/detaildesign/assembly-check.js');

const SPECS = Object.assign({}, LEDGER_SPECS, { handle: '찬넬 (목찬넬)', finishLeftType: 'None', finishLeftWidth: 0, finishRightType: 'None', finishRightWidth: 0 });
const T = 15, D = 550, BACK = 70, AREA_D = 650;
const LOWER_H = 870 - SPECS.sinkLegHeight - SPECS.topThickness;   // 708
const doors = (W, extra) => Object.assign({
  moduleKind: 'normal', verticalCount: 1, horizontalLayout: 'doorOnly', areaTypes: ['door'], areaDirections: ['left'],
  areaWidths: [W], areaIs2D: [true],
}, extra || {});

describe('규칙 파일 — 정한 자리', () => {
  test('선반 밑면 자리 ys — 중심 = 칸 바닥 + y + T/2, 장수 = 목록 길이', () => {
    const L = IR.interiorLayoutOf({ H: LOWER_H, W: 600, D, shelves: 1, ys: [[200]] });
    expect(L.shelves).toEqual([223]);   // 15 + 200 + 7.5
    expect(L.errors).toEqual([]);
    expect(IR.interiorLayoutOf({ H: LOWER_H, W: 600, D, ys: [[200, 450]] }).shelves).toEqual([223, 473]);
  });

  test('이웃 판 중심 사이가 최소보다 좁으면 막는다 — 바닥 · 천장은 지판 · 천판 중심, 신발장은 150', () => {
    expect(IR.interiorLayoutOf({ H: LOWER_H, W: 600, D, ys: [[150, 350]] }).errors).toEqual(['칸 간격 166 이 최소 200 보다 좁습니다 (판 중심 사이)']);
    expect(IR.interiorLayoutOf({ H: LOWER_H, W: 600, D, ys: [[200, 500]] }).errors).toEqual(['칸 간격 178 이 최소 200 보다 좁습니다 (판 중심 사이)']);
    expect(IR.interiorLayoutOf({ H: LOWER_H, W: 600, D, ys: [[150, 350]], shoe: true }).errors).toEqual([]);
  });

  test('세로칸막이 자리 xs — 칸 = 앞 판 오른쪽 면 ~ 다음 판 왼쪽 면, 나뉜 칸마다 ys', () => {
    const L = IR.interiorLayoutOf({ H: LOWER_H, W: 900, D, mids: 1, xs: [300], cols: [1, 0], ys: [null, [200]] });
    expect(L.cols.map((c) => [c.x0, c.w, c.shelves])).toEqual([[15, 285, 1], [315, 570, 1]]);
    expect(L.cols[1].ys).toEqual([223]);
    expect([L.divs, L.braceOff, L.custom, L.errors]).toEqual([[{ x0: 300 }], false, true, []]);
    // 가운데(450)를 덮으면 처짐방지목 빼기 — 균등과 같은 판정
    expect(IR.interiorLayoutOf({ H: LOWER_H, W: 900, D, mids: 1, xs: [443] }).braceOff).toBe(true);
  });

  test('칸 폭이 붙박이장 MIN_CELL_W 보다 좁으면 막는다', () => {
    expect(WR.WARDROBE_RULES.MIN_CELL_W).toBe(200);
    expect(IR.interiorLayoutOf({ H: LOWER_H, W: 900, D, mids: 1, xs: [150] }).errors).toEqual(['1번째 칸 폭 135 이 최소 200 보다 좁습니다']);
    expect(IR.interiorLayoutOf({ H: LOWER_H, W: 900, D, mids: 1, xs: [215] }).errors).toEqual([]);
  });

  test('normalize — 장수와 맞는 xs · 칸마다 숫자 목록 ys 만 남긴다 (없으면 예전 모양 그대로)', () => {
    expect(IR.normalize({ mids: 1, xs: [300], ys: [[200], null] })).toEqual({ mids: 1, cols: null, inner: 0, xs: [300], ys: [[200], null] });
    expect(IR.normalize({ mids: 2, xs: [300] })).toEqual({ mids: 2, cols: null, inner: 0 });
    expect(IR.normalize({ mids: 0, ys: [[200, 'a']] })).toEqual({ mids: 0, cols: null, inner: 0 });
    expect(IR.columnsOf(900, T, 1).custom).toBe(false);
  });
});

/** 하부 2도어 900 — 세로칸막이 1 (왼쪽 면 300) · 왼쪽 칸 선반 1 (밑면 200) · 오른쪽 칸 선반 1 (밑면 300) */
function kitchen() {
  const it = { mids: 1, inner: 0, cols: [1, 1], xs: [300], ys: [[200], [300]] };
  const L = IR.interiorLayoutOf({ H: LOWER_H, W: 900, D, T, mids: 1, cols: it.cols, xs: it.xs, ys: it.ys });
  const modules = [{ id: 'a', section: 'lower', W: 900, H: 870, D, x: 0, y: BACK, areaH: 870 }];
  const structures = { a: doors(900, { shelves: L.shelves, interior: it }) };
  const conv = loadConverter()._convertPlannerModules({ modules, structures, hasStructures: true }, Object.assign({}, SPECS));
  const item = { categoryId: 'sink', w: 900, h: 2310, d: AREA_D, specs: Object.assign({}, SPECS), modules: conv.modules };
  const { MaterialExtractor, HardwareExtractor } = loadExtractors();
  const materials = new MaterialExtractor().extract({ items: [item] }).materials;
  const hardware = new HardwareExtractor().extract({ items: [item] }).hardware;
  const mk = `0-${conv.modules[0].id}`;
  const lines = [[{ key: 'area-lower-0', D: AREA_D, modules: [{ moduleKey: mk, x0: 0, back: BACK }] }]];
  const spec = Asm.of({ items: [item] }, { materials, hardware, lines, shelfY: { [mk]: L.shelves } });
  return { conv, L, materials: materials.filter((m) => m.moduleKey === mk), spec, mod: spec.items[0].modules.find((m) => m.moduleKey === mk) };
}

describe('자재 · 조립 — 정한 자리', () => {
  const K = kitchen();
  test('브리지가 xs · ys 를 BOM 모듈에 싣는다', () => {
    expect(K.conv.modules[0].interior).toEqual({ mids: 1, inner: 0, cols: [1, 1], xs: [300], ys: [[200], [300]] });
  });

  test('선반 = 칸마다 그 칸 폭 (285 · 570), 칸막이 비고 「칸 폭 정함」, 가운데를 덮지 않아 처짐방지목 그대로', () => {
    const shelves = K.materials.filter((r) => r.part === '선반').map((r) => [r.w, r.qty]).sort((a, b) => a[0] - b[0]);
    expect(shelves).toEqual([[285, 1], [570, 1]]);
    const div = K.materials.filter((r) => r.part === '세로칸막이');
    expect(div).toHaveLength(1);
    expect(div[0].note).toMatch(/칸 폭 정함/);
    expect(K.materials.some((r) => r.part === '밴드(처짐방지)')).toBe(true);
  });

  test('조립 — 칸막이 왼쪽 면 x = 300, 선반은 그 칸 왼쪽 · 정한 높이 (중심 − T/2)', () => {
    const W = 900;
    const div = K.mod.parts.filter((p) => p.part === '세로칸막이');
    expect(div).toHaveLength(1);
    expect(div[0].frame.o[0]).toBe(-W / 2 + 300);
    const shelves = K.mod.parts.filter((p) => p.part === '선반').map((p) => [p.frame.o[0], p.frame.o[1]]).sort((a, b) => a[0] - b[0]);
    expect(shelves).toEqual([[-W / 2 + 15, K.L.cols[0].ys[0] - T / 2], [-W / 2 + 315, K.L.cols[1].ys[0] - T / 2]]);
    expect(K.L.cols.map((c) => c.ys[0])).toEqual([223, 323]);
  });

  test('못 놓은 행 없음 · 조립 검사 오류 없음', () => {
    expect(K.spec.unplaced).toEqual([]);
    expect(Check.check(K.spec).issues.filter((i) => i.level === 'error')).toEqual([]);
  });
});
