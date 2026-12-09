/**
 * 모듈마다 상판 (2026-12-09 대표님 「하부장의 경우 모든 하부장 모듈이 상판을 선택할 수 있도록」 → 그림 질문 「② 있음 · 없음 + 재질 · 두께도 모듈마다」,
 *   높이가 옆과 같으면 이어진 한 장 · 다르면 따로 한 장).
 *   구조 s.top { on?: false, material?, t?, y? } → 브리지 mod.top → BOM 상판 행이 장마다 하나 (extractors bomTopPiecesOf).
 *   표시가 하나도 없으면 예전 그대로 — 품목당 한 장.
 */
const { loadConverter, LEDGER_SPECS } = require('../test-utils/bom-parts');
const { loadExtractors } = require('../test-utils/bom-golden/golden');
require('../js/detaildesign/bom-open-cabinet-rules.js');

const SPECS = Object.assign({}, LEDGER_SPECS, { handle: '찬넬 (목찬넬)', finishLeftType: 'None', finishLeftWidth: 0, finishRightType: 'None', finishRightWidth: 0 });
const D = 550, BACK = 70, AREA_D = 650;
const doors = (W, extra) => Object.assign({
  moduleKind: 'normal', verticalCount: 1, horizontalLayout: 'doorOnly', areaTypes: ['door'], areaDirections: ['left'],
  areaWidths: [W], areaIs2D: [true],
}, extra || {});

/** 하부 줄 2도어 600 × 4 (x 0 · 600 · 1200 · 1800) — tops[i] = 그 모듈 구조의 top, fins = 첫 모듈에 싣는 도면 마감재 */
function line(tops, fins) {
  const ids = ['l0', 'l1', 'l2', 'l3'];
  const modules = ids.map((id, i) => Object.assign({ id, section: 'lower', W: 600, H: 870, D, x: i * 600, y: BACK, areaH: 870 }, i === 0 && fins ? { finishings: fins } : {}));
  const structures = {};
  ids.forEach((id, i) => { structures[id] = doors(600, tops && tops[i] ? { top: tops[i] } : {}); });
  const specs = Object.assign({}, SPECS);   // 변환이 도면 마감재를 specs.drawnFinishes 에 적는다
  const conv = loadConverter()._convertPlannerModules({ modules, structures, hasStructures: true }, specs);
  const item = { categoryId: 'sink', w: 2400, h: 2310, d: AREA_D, specs, modules: conv.modules };
  const { MaterialExtractor } = loadExtractors();
  const materials = new MaterialExtractor().extract({ items: [item] }).materials;
  const tops2 = materials.filter((m) => m.part === '상판').map((m) => [m.material, m.thickness, m.w, m.h, m.qty]);
  return { conv, materials, tops: tops2, notes: materials.filter((m) => m.part === '상판').map((m) => String(m.note || '')) };
}

describe('모듈마다 상판', () => {
  test('표시가 없으면 예전 그대로 — 품목당 한 장', () => {
    const r = line(null);
    expect(r.tops).toEqual([['인조대리석', 12, 2400, AREA_D, 1]]);
    expect(r.notes[0]).toMatch(/하부 라인 한 장/);
    expect(r.conv.modules.every((m) => m.top === undefined)).toBe(true);
  });

  test('브리지 — 아는 값만 싣는다 (on false · 재질 · 두께 · 윗면 높이)', () => {
    const r = line([{ on: false, junk: 1 }, { material: '세라믹', t: 12 }, { y: 900 }, { on: true, t: 0 }]);
    const tops = r.conv.modules.filter((m) => m.pos === 'lower').map((m) => m.top);
    expect(tops).toEqual([{ on: false }, { material: '세라믹', t: 12 }, { y: 900 }, undefined]);
  });

  test('상판 없는 칸에서 끊긴다 — 양쪽이 따로 한 장, 그 칸 폭은 빠진다', () => {
    const r = line([null, { on: false }, null, null]);
    expect(r.tops).toEqual([['인조대리석', 12, 600, AREA_D, 1], ['인조대리석', 12, 1200, AREA_D, 1]]);
    expect(r.notes[0]).toMatch(/1\/2 장 — 모듈마다 상판/);
  });

  test('재질 · 두께가 다른 모듈은 따로 한 장 — 같은 것끼리 붙어 있으면 이어진 한 장', () => {
    expect(line([null, null, { material: '세라믹', t: 12 }, null]).tops).toEqual([
      ['인조대리석', 12, 1200, AREA_D, 1], ['세라믹', 12, 600, AREA_D, 1], ['인조대리석', 12, 600, AREA_D, 1]]);
    expect(line([{ material: 'PT', t: 30 }, { material: 'PT', t: 30 }, null, null]).tops).toEqual([
      ['PT', 30, 1200, AREA_D, 1], ['인조대리석', 12, 1200, AREA_D, 1]]);
    // 두께만 적으면 재질은 품목 것, 재질만 적으면 두께는 그 재질 첫 값
    expect(line([{ t: 50 }, null, null, { material: '엔지니어드 스톤' }]).tops).toEqual([
      ['인조대리석', 50, 600, AREA_D, 1], ['인조대리석', 12, 1200, AREA_D, 1], ['엔지니어드 스톤', 12, 600, AREA_D, 1]]);
  });

  test('윗면 높이가 다르면 따로 한 장 — 비고에 윗면 높이', () => {
    const r = line([null, null, null, { y: 900 }]);
    expect(r.tops).toEqual([['인조대리석', 12, 1800, AREA_D, 1], ['인조대리석', 12, 600, AREA_D, 1]]);
    expect(r.notes[1]).toMatch(/윗면 900/);
    expect(r.notes[0]).not.toMatch(/윗면/);
    // 같은 높이끼리는 이어진다
    expect(line([null, null, { y: 900 }, { y: 900 }]).tops).toEqual([['인조대리석', 12, 1200, AREA_D, 1], ['인조대리석', 12, 1200, AREA_D, 1]]);
  });

  test('모두 상판 없음 — 상판 행이 없다 · 목록에 없는 두께는 [확인 필요]', () => {
    expect(line([{ on: false }, { on: false }, { on: false }, { on: false }]).tops).toEqual([]);
    const r = line([{ material: '세라믹', t: 20 }, null, null, null]);
    expect(r.tops[0]).toEqual(['세라믹', 20, 600, AREA_D, 1]);
    expect(r.notes[0]).toMatch(/\[확인 필요\] 세라믹 상판 두께 목록 12/);
    expect(r.notes[1]).not.toMatch(/확인 필요/);
  });

  test('하부 도면 마감재는 붙은 장에 더한다 — 상판 없는 칸 옆 마감재는 더하지 않는다', () => {
    const fin = (x) => [{ section: 'filler', side: x < 0 ? 'left' : 'right', edge: x < 0 ? 'left' : 'right', area: 'lower', W: 60, partW: 60, H: 678, D: AREA_D, baseY: 150, x }];
    expect(line([null, null, null, { on: false }], fin(-60)).tops).toEqual([['인조대리석', 12, 1860, AREA_D, 1]]);
    expect(line([{ on: false }, null, null, null], fin(-60)).tops).toEqual([['인조대리석', 12, 1800, AREA_D, 1]]);
    expect(line([null, null, null, { y: 900 }], fin(2400)).tops).toEqual([['인조대리석', 12, 1800, AREA_D, 1], ['인조대리석', 12, 660, AREA_D, 1]]);
  });
});
