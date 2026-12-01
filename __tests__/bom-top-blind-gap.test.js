/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect */
/**
 * 상판 폭에 멍장 벽 띄움을 더한다 (2026-12-02 대표님 「띄움 폭을 더하기」 — corner.md §3.4).
 *   하부 멍장 몸통은 코너 벽에서 띄움(기본 CORNER_WALL_GAP 50)만큼 떨어져 서지만 상판은 그 틈 위를 지나 벽까지 간다.
 *   값 = 브리지가 실은 blindWallGap (0 이면 0), 없으면 엔진 기본. 상부 · 키큰장 멍장은 상판이 없어 더하지 않는다.
 */
const { loadExtractors } = require('../test-utils/bom-golden/golden');

const { MaterialExtractor } = loadExtractors();

const SPECS = {
  layoutShape: 'L', lowerLayoutShape: 'L',
  doorColorUpper: '화이트', doorFinishUpper: '무광', doorColorLower: '화이트', doorFinishLower: '무광',
  topColor: '스노우', topThickness: 12, bodyThickness: 15,
  lowerH: 870, upperH: 720, moldingH: 60, sinkLegHeight: 150,
  handle: '찬넬 (목찬넬)', upperDoorOverlap: 15,
};
/** ㄱ자 — 벽 A 하부장 942 + 942 + 472 · 벽 B 멍장 1026 + 하부장 722 (간편 플래너 시험 설계와 같은 폭) */
const blind = (extra) => Object.assign({
  id: 'corner-blind-lower', type: 'storage', name: 'LT망장', pos: 'lower', w: 1026, h: 708, d: 550,
  doorCount: 1, is2door: false, doorW: 361, blindZoneW: 665, blindKind: 'std', shelfCount: 1,
}, extra);
const lowers = () => [942, 942, 472, 722].map((w, i) => ({ id: `l${i}`, type: 'storage', name: '하부장', pos: 'lower', w, h: 708, d: 550, doorCount: w > 600 ? 2 : 1, shelfCount: 1 }));
const tops = (mods, specs) => new MaterialExtractor()
  .extract({ appVersion: 'top-blind-gap', items: [{ categoryId: 'sink', w: 3000, h: 2310, d: 650, specs: Object.assign({}, SPECS, specs), modules: mods }] })
  .materials.filter((r) => r.part === '상판');
const SUM = 942 + 942 + 472 + 722 + 1026;   // 4104 — 모듈 폭 합

describe('싱크대 상판 — 하부 멍장 벽 띄움', () => {
  test('띄움 값이 없으면 엔진 기본 50 을 더한다 (기존 플래너)', () => {
    const r = tops(lowers().concat(blind()));
    expect(r).toHaveLength(1);
    expect(r[0].w).toBe(SUM + 50);
  });

  test('플래너가 준 띄움 그대로 — 30 이면 30, 0 이면 0', () => {
    expect(tops(lowers().concat(blind({ blindWallGap: 30 })))[0].w).toBe(SUM + 30);
    expect(tops(lowers().concat(blind({ blindWallGap: 0 })))[0].w).toBe(SUM);
  });

  test('멍장이 없으면 예전 그대로 (모듈 폭 합)', () => {
    expect(tops(lowers())[0].w).toBe(942 + 942 + 472 + 722);
  });

  test('상부 멍장 · 키큰장 멍장은 더하지 않는다', () => {
    const upper = blind({ id: 'corner-blind-upper', pos: 'upper', h: 720, d: 295 });
    expect(tops(lowers().concat(upper))[0].w).toBe(942 + 942 + 472 + 722);
    // 키큰장 멍장은 단이라 상판 줄에 들지 않는다 (bomTallTierOf) — 띄움도 없다
    expect(tops(lowers().concat(blind({ blindKind: 'tall' })))[0].w).toBe(942 + 942 + 472 + 722);
  });
});
