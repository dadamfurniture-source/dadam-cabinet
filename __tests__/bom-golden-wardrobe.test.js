/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect */
/**
 * B0: 붙박이장 BOM 골든 동결 (docs/01-plan/detail-bom-deepening.plan.md §5 B0).
 *
 * short(짧은옷) · long(긴옷, 외부서랍) · shelf(선반형, 내부서랍) 세 모듈형과
 * EP(상몰딩·좌측몰딩·덧대·좌대 걸레받이·목찬넬)·모듈별 좌대를 한 픽스처로 동결한다.
 * 값의 옳고 그름은 여기서 보지 않는다. 갱신 방법은 test-utils/bom-golden/golden.js.
 */
const { FIXTURES, designOf } = require('../test-utils/bom-golden/fixtures');
const {
  snapshotOf, expectGolden, MATERIAL_ROW_KEYS, HARDWARE_ROW_KEYS,
} = require('../test-utils/bom-golden/golden');

describe('BOM 골든 — 붙박이장 (wardrobe)', () => {
  const snap = snapshotOf(designOf(FIXTURES.wardrobe));
  const parts = (mod) => snap.materials.filter((m) => m.module === mod).map((m) => m.part);

  test('자재·철물·요약·내보내기 첫 줄이 골든과 같다', () => {
    expectGolden('wardrobe', snap);
  });

  test('행 형태: 자재 11필드 · 철물 8필드 (I4 — 필드는 추가만)', () => {
    expect(snap.materials.length).toBeGreaterThan(0);
    snap.materials.forEach((m) => expect(Object.keys(m)).toEqual(MATERIAL_ROW_KEYS));
    // 철물은 부분집합 — 손잡이 행의 note 가 `item.category`(없는 필드) 라 JSON 에서 빠진다. 이 어긋남도 지금 상태다.
    snap.hardware.forEach((h) => expect(HARDWARE_ROW_KEYS.filter((k) => k in h)).toEqual(Object.keys(h)));
  });

  test('픽스처가 의도한 가지를 실제로 건다', () => {
    // short: 상·하부장 분리, 하부 선반 1, 도어는 모듈 라벨에
    expect(parts('짧은옷(2단)-상부장')).toEqual(['측판', '천판', '지판', '뒷판']);
    expect(parts('짧은옷(2단)-하부장')).toEqual(['측판', '천판', '지판', '뒷판', '선반']);
    expect(snap.materials.find((m) => m.module === '짧은옷(2단)' && m.part === '도어').qty).toBe(2); // round(900/450)
    // long + 외부서랍 2: 서랍모듈 본체·서랍 부재·하단보강·서랍도어 2장 (천판 없음 — 2026-10-20 카드 "천판 빼기")
    expect(parts('긴옷-서랍모듈')).toEqual([
      '측판', '지판', '뒷판', '밴드', '서랍전후판', '서랍측판', '서랍밑판', '서랍 하단보강', '서랍도어',
    ]);
    expect(snap.materials.find((m) => m.module === '긴옷-서랍모듈' && m.part === '서랍도어').qty).toBe(2);
    // shelf + 내부서랍 1: 내부서랍 프레임이 모듈 라벨에 붙는다, 상·하 선반 2
    expect(parts('선반형')).toEqual(expect.arrayContaining([
      '서랍전후판', '서랍측판', '서랍밑판', '내부서랍 상판', '내부서랍 측판', '내부서랍 지판',
      '내부서랍 밴드', '내부서랍 좌우몰딩', '내부서랍 전면판', '도어',
    ]));
    expect(snap.materials.find((m) => m.module === '선반형-상부장' && m.part === '선반').qty).toBe(2);
    expect(snap.materials.find((m) => m.module === '선반형-하부장' && m.part === '선반').qty).toBe(2);
    // EP: 상몰딩(60) · 좌측몰딩 + 덧대 · 우측 없음 · 좌대 걸레받이 · 외부서랍 2 → 목찬넬 100 + 120 (2026-10-20 사장님, 서랍마다 위에 하나씩)
    //   100 = 지면 40 + 전면 52, 120 = 지면 40 + 전면 72 로 나눠 ㄴ자 (2026-10-20 사장님) — 싱크 서랍장 목찬넬과 같은 판
    expect(parts('EP')).toEqual(['상몰딩', '좌측몰딩', '좌측몰딩 덧대', '좌대 걸레받이', '목찬넬(전면)', '목찬넬(지면)', '목찬넬(중간 전면)', '목찬넬(중간 지면)']);
    expect(snap.materials.filter((m) => m.module === 'EP' && /^목찬넬/.test(m.part)).map((m) => [m.w, m.thickness])).toEqual([[52, 18], [40, 18], [72, 18], [40, 18]]);
    // 좌대: 모듈마다, W≥700 이면 중간보강
    expect(parts('긴옷-좌대')).toEqual(['좌대 전후', '좌대 측', '좌대 중간보강']);
  });

  test('철물: 레일은 서랍 수, 손잡이(push)는 도어 수, 경첩은 자재 도어 행과 같은 수·높이', () => {
    const rails = snap.hardware.filter((h) => h.category === '레일');
    expect(rails.map((h) => [h.note, h.qty])).toEqual([['긴옷', 2], ['선반형', 1]]);
    expect(snap.hardware.find((h) => h.category === '손잡이').item).toBe('푸쉬');
    // 2026-10-13 (B4): 예전엔 doorCount 가 없는 short 모듈(UI 기본)이 경첩에서 빠졌다 — 자재는 round(W/450)=2 로 낸다.
    //   지금은 bomWardrobeDoorOf 로 자재 도어 행과 같은 수·높이를 센다. 외부 서랍 위 긴옷 도어(1580 — 2026-10-20 몸통 − 서랍모듈H, 1600 이하라 3구)도 그 높이로 보링한다.
    const hinges = snap.hardware.filter((h) => h.category === '경첩');
    expect(hinges.map((h) => [h.module, h.qty, h.boring])).toEqual([
      // 2026-12-08 대표님: 4구 안쪽 경첩 위아래 같은 치수 A 700 (예전 H/3 · 2H/3 = 773 · 1547). 통 구조 블록이 없는 옛 설계 — 판은 몸통 이음만이고 겹치지 않는다
      ['짧은옷(2단)', 8, [110, 700, 1620, 2210]],
      ['긴옷', 6, [110, 790, 1470]],
      ['선반형', 8, [110, 700, 1620, 2210]],
    ]);
    const doors = snap.materials.filter((m) => m.slot === 'door');
    hinges.forEach((h) => {
      const d = doors.find((m) => m.moduleKey === h.moduleKey);
      expect(d.h).toBe(h.boring[h.boring.length - 1] + 110);
    });
  });
});
