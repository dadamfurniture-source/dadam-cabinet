/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect */
/**
 * 앞선 맞춤 (2026-12-04 대표님) — 도어 앞면이 줄 기준면에 맞고, 몸통이 깊으면 10 씩 줄인다.
 *
 *   「기본적으로 배치 깊이를 기준으로 앞선을 맞추어야한다. 상판이 있다면 앞선의 기준 … 상판이 없다면 배치 깊이에서 앞선을 기준으로
 *    도어, 오픈장, 홈카페 등이 딱 맞게」 · 「앞선에서 비움 상판있음 : 33, 상판없음 : 23 … 도어는 18T + 5(도어와 모듈의 틈)」 ·
 *   「깊이나 몸통의 크기를 조정할 필요 없는데? 그럼 모듈 깊이가 배치 도형 깊이 보다 깊으면 배치 도형 깊이에서 10의 단위로 빼서
 *    도어 + 틈 + 몸통 깊이가 배치도형 깊이보다 10 여유 있게 생성되도록」 — 확인 페이지 답 「진행 · 나 · 가」.
 *
 *   기준면(도어 앞면) = 상판 있는 줄 배치 깊이 − 10 · 없는 줄 배치 깊이. 뒤 = 기준면 − (틈 5 + 도어 18) − 몸통.
 *   뒤 < 0 이면 몸통을 10 씩 줄여 뒤 ≥ 10.
 */
const engine = require('../js/planner/planner-engine.js');
const Asm = require('../js/detaildesign/assembly-rules.js');
const R = engine.MASTER_RULES;

describe('frontSeatOf — 도어 앞면 = 기준면, 남는 것은 뒤로', () => {
  test('규칙 값 — 틈 5 · 도어 18 · 10 씩 · 뒤 10, 조립 명세의 틈과 같다', () => {
    expect([R.DOOR_FRONT_GAP, R.DOOR_T, R.SEAT_TRIM_STEP, R.SEAT_BACK_MIN]).toEqual([5, 18, 10, 10]);
    expect(Asm.CARCASS.DOOR_FRONT_GAP).toBe(R.DOOR_FRONT_GAP);
  });

  test('싱크 하부 650 · 몸통 550 (상판 있음) — 몸통 그대로, 뒤 67', () => {
    expect(engine.frontSeatOf({ areaD: 650, bodyD: 550, hasTop: true })).toEqual({ bodyD: 550, back: 67, face: 640, trimmed: 0 });
  });

  test('상부 325 · 몸통 295 (상판 없음) — 몸통 그대로, 뒤 7', () => {
    expect(engine.frontSeatOf({ areaD: 325, bodyD: 295, hasTop: false })).toEqual({ bodyD: 295, back: 7, face: 325, trimmed: 0 });
  });

  test('화장대 530 · 몸통 500 (상판 있음) — 뒤가 모자라 10 씩: 480, 뒤 17', () => {
    expect(engine.frontSeatOf({ areaD: 530, bodyD: 500, hasTop: true })).toEqual({ bodyD: 480, back: 17, face: 520, trimmed: 20 });
  });

  test('수납장 상판 430 · 몸통 400 → 380 / 신발장 상판 380 · 350 → 330', () => {
    expect(engine.frontSeatOf({ areaD: 430, bodyD: 400, hasTop: true }).bodyD).toBe(380);
    expect(engine.frontSeatOf({ areaD: 380, bodyD: 350, hasTop: true }).bodyD).toBe(330);
  });

  test('줄인 뒤는 늘 10 이상 · 10 보다 많이 남기지 않는다 (줄일 때만)', () => {
    for (let areaD = 300; areaD <= 800; areaD += 1) {
      [true, false].forEach((hasTop) => {
        const s = engine.frontSeatOf({ areaD, bodyD: 550, hasTop });
        expect(s.back + s.bodyD + 23).toBe(s.face);
        if (s.trimmed > 0) {
          expect(s.back).toBeGreaterThanOrEqual(10);
          expect(s.back).toBeLessThan(20);
          expect(s.trimmed % 10).toBe(0);
        } else {
          expect(s.back).toBeGreaterThanOrEqual(0);
        }
      });
    }
  });

  test('벽에 거는 장 — 뒤 0, 도어 앞면 = 몸통 + 23 (같은 날 확인 페이지 답 「벽에 거는 모듈이면 뒤 여유 0으로」)', () => {
    expect(engine.frontSeatOf({ areaD: 325, bodyD: 295, hasTop: false, wallHung: true })).toEqual({ bodyD: 295, back: 0, face: 318, trimmed: 0 });
    expect(engine.frontSeatOf({ areaD: 675, bodyD: 650, wallHung: true })).toEqual({ bodyD: 650, back: 0, face: 673, trimmed: 0 });
    expect(engine.frontSeatOf({ areaD: 380, bodyD: 350, wallHung: true })).toEqual({ bodyD: 350, back: 0, face: 373, trimmed: 0 });
    // 앞면이 배치 깊이를 넘을 때만 10 씩 — 배치 공간 밖으로 나오지 않는다
    expect(engine.frontSeatOf({ areaD: 310, bodyD: 295, wallHung: true })).toEqual({ bodyD: 285, back: 0, face: 308, trimmed: 10 });
    for (let areaD = 200; areaD <= 500; areaD += 1) {
      const s = engine.frontSeatOf({ areaD, bodyD: 295, wallHung: true });
      expect(s.face).toBeLessThanOrEqual(areaD);
      expect(s.back).toBe(0);
    }
  });

  test('hasTop 을 주지 않으면 상판 있음 (코너 공기층 기본과 같다)', () => {
    expect(engine.frontSeatOf({ areaD: 650, bodyD: 550 })).toEqual(engine.frontSeatOf({ areaD: 650, bodyD: 550, hasTop: true }));
  });
});
