/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect */
/**
 * 상판 폭 = 배치 크기 (2026-12-02 사장님 「상판은 배치크기를 기반으로 산출 되어야 함」).
 *   간편 플래너가 배치에서 잰 하부 상판 구간의 합을 specs.layoutTopW 로 준다 (조립 여유 · 마감재 폭 포함 — 벽 2400 이면 2400).
 *   주면 모듈 폭 합 대신 그 값으로 한 장 (품목당 한 장 그대로), 0 이면 그 품목은 상판 없음, 안 주면 예전처럼 모듈 폭 합 + 하부 도면 마감재.
 */
const { loadExtractors } = require('../test-utils/bom-golden/golden');

const { MaterialExtractor } = loadExtractors();

const SPECS = {
  layoutShape: 'I',
  doorColorUpper: '화이트', doorFinishUpper: '무광', doorColorLower: '화이트', doorFinishLower: '무광',
  topColor: '스노우', topThickness: 12, bodyThickness: 15,
  lowerH: 870, upperH: 720, moldingH: 60, sinkLegHeight: 150,
  handle: '찬넬 (목찬넬)', upperDoorOverlap: 15,
};
/** 하부장 둘 — 자동계산이 조립 여유 1mm 씩을 남긴 폭 (합 2398, 벽 2400) */
const LOWERS = [
  { id: 'l1', type: 'storage', name: '하부장', pos: 'lower', w: 1199, h: 708, d: 550, doorCount: 2, shelfCount: 1 },
  { id: 'l2', type: 'storage', name: '하부장', pos: 'lower', w: 1199, h: 708, d: 550, doorCount: 2, shelfCount: 1 },
];
const tops = (item) => new MaterialExtractor().extract({ appVersion: 'top-layout', items: [item] }).materials.filter((r) => r.part === '상판');
const sink = (specs) => ({ categoryId: 'sink', w: 2400, h: 2310, d: 650, specs: Object.assign({}, SPECS, specs), modules: LOWERS.map((m) => Object.assign({}, m)) });

describe('싱크대 상판 — 배치 크기', () => {
  test('안 주면 예전처럼 모듈 폭 합 (2398)', () => {
    const r = tops(sink({}));
    expect(r).toHaveLength(1);
    expect(r[0].w).toBe(2398);
  });

  test('배치가 준 폭으로 한 장 (2400 — 조립 여유를 덮는다) · 깊이 · 재질은 그대로', () => {
    const before = tops(sink({}))[0];
    const r = tops(sink({ layoutTopW: 2400 }));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ w: 2400, h: before.h, material: before.material, thickness: before.thickness });
    expect(r[0].note).toMatch(/배치 크기/);
  });

  test('마감재 폭은 배치 값에 이미 있다 — 하부 도면 마감재를 다시 더하지 않는다', () => {
    const fins = ['left', 'right'].map((side) => ({ section: 'filler', side, edge: side, area: 'lower', W: 60, partW: 60, H: 678, D: 650, baseY: 150, x: null }));
    expect(tops(sink({ drawnFinishes: fins }))[0].w).toBe(2398 + 120);
    expect(tops(sink({ drawnFinishes: fins, layoutTopW: 2520 }))[0].w).toBe(2520);
  });

  test('0 이면 상판 없음 (배치가 다른 품목 몫으로 셌다) · 숫자가 아니면 예전대로', () => {
    expect(tops(sink({ layoutTopW: 0 }))).toHaveLength(0);
    expect(tops(sink({ layoutTopW: '2400' }))[0].w).toBe(2398);
    expect(tops(sink({ layoutTopW: -1 }))[0].w).toBe(2398);
  });
});

describe('화장대(단순 상자) 상판 — 배치 크기', () => {
  const vanity = (specs) => ({
    categoryId: 'vanity', w: 1200, h: 2310, d: 500,
    specs: Object.assign({}, SPECS, { topMaterial: '인조대리석', topThickness: 12 }, specs),
    modules: [{ id: 'v1', type: 'storage', name: '하부장', pos: 'lower', w: 1199, h: 708, d: 500, doorCount: 2, isDrawer: false, isEL: false }],
  });
  test('안 주면 모듈 폭, 주면 그 값, 0 이면 없음', () => {
    expect(tops(vanity({}))[0].w).toBe(1199);
    expect(tops(vanity({ layoutTopW: 1200 }))[0].w).toBe(1200);
    expect(tops(vanity({ layoutTopW: 0 }))).toHaveLength(0);
  });
});
