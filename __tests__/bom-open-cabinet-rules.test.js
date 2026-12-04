/**
 * 오픈장 규칙 — 2026-09-19 사장님이 준 예시를 그대로 고정한다.
 *
 *   W500 × H450 × D570 →
 *     측판 450×570 2장 · 천지판 464×550 2장 · 뒷판 450×464 1장   (사장님 표기: 세로×가로 섞임)
 *   이 파일은 저장소 관례대로 **가로×세로**로 확인한다 — 같은 판이다.
 *   2026-11-20 사장님 「기본 모듈의 깊이는 모두 550 … 그러면 오픈장은 기본 570」 — 상자 깊이 = 몸통 깊이 + 20 (FRONT_PLUS).
 *   그래서 이 예(측판 570 · 천지판 550)는 몸통 깊이 550 에서 나온다.
 *   2026-12-04 대표님 앞선 맞춤 — 이웃 도어 앞면 = 몸통 + 틈 5 + 도어 18 → FRONT_PLUS 23: 몸통 550 → 측판 573 · 천지판 553.
 */

const R = require('../js/detaildesign/bom-open-cabinet-rules.js');

/** 부재 한 줄을 "가로×세로×수량" 으로 — 실패 메시지가 치수를 바로 보여주게 */
const sig = (p) => `${p.w}×${p.h}×${p.qty}`;
const by = (parts, name) => parts.find((p) => p.part === name);

describe('오픈장 — 사장님 예시 (W500 H450, 몸통 D550 → 상자 573, 2026-12-04)', () => {
  const parts = R.partsOf({ W: 500, H: 450, D: 550 });

  test('부재는 측판·천지판·뒷판 세 줄이다 (도어·선반 없음)', () => {
    expect(parts.map((p) => p.part)).toEqual(['측판', '천지판', '뒷판']);
  });

  test('측판 = (몸통 깊이 + 23) × 높이, 2장 — 측판 엣지 4면 (2026-11-20 · 2026-12-04 + 23)', () => {
    expect(R.RULES.FRONT_PLUS).toBe(23);
    expect(by(parts, '측판').edge).toBe('4면');
    expect(sig(by(parts, '측판'))).toBe('573×450×2');
  });

  test('천지판 = (W−36) × (상자 깊이 − 뒷판 자리 20), 2장', () => {
    expect(sig(by(parts, '천지판'))).toBe('464×553×2');
  });

  test('뒷판 = (W−36) × H, 1장 — 2.7T 가림판이 아니라 18T 통판', () => {
    expect(sig(by(parts, '뒷판'))).toBe('464×450×1');
    expect(by(parts, '뒷판').t).toBe(18);
  });

  test('몸통 전체가 18T MDF 다 (PB 가 한 장도 없다)', () => {
    parts.forEach((p) => {
      expect(p.material).toBe('MDF');
      expect(p.t).toBe(18);
    });
  });
});

describe('오픈장 — 규칙 자체', () => {
  test('두께 18 · 뒷판 자리 20 — 천지판이 깊이에서 물러난 만큼이 뒷판(18) + 여유(2)', () => {
    expect(R.RULES.T).toBe(18);
    expect(R.RULES.BACK_GAP).toBe(20);
    const g = R.innerOf({ W: 500, H: 450, D: 550 });
    expect([g.D, g.bodyD]).toEqual([573, 550]);
    expect(g.innerD + g.backT).toBe(571);   // 573 − 2 (여유)
  });

  test('isOpenCabinet 은 moduleKind 하나만 본다 — 플래너 구조와 BOM 모듈이 같은 값을 쓴다', () => {
    expect(R.isOpenCabinet({ moduleKind: 'open' })).toBe(true);
    expect(R.isOpenCabinet({ moduleKind: 'normal' })).toBe(false);
    expect(R.isOpenCabinet({})).toBe(false);
    expect(R.isOpenCabinet(null)).toBe(false);
  });

  test('치수가 없으면 부재도 없다 (빈 모듈이 BOM 을 깨뜨리지 않는다)', () => {
    expect(R.partsOf({ W: 0, H: 0, D: 0 })).toEqual([]);
    expect(R.partsOf(null)).toEqual([]);
    expect(R.warningsOf({}).length).toBe(1);
  });

  test('폭이 측판 두 장보다 좁으면 경고한다 — 조용히 음수 판을 내지 않는다', () => {
    expect(R.partsOf({ W: 30, H: 450, D: 570 })).toEqual([]);
    expect(R.warningsOf({ W: 30, H: 450, D: 570 }).join()).toMatch(/좁아/);
  });

  test('상자는 몸통 깊이 + 20 이라 몸통 깊이가 있으면 천지판이 늘 남는다 — 빌트인 오븐장도 (2026-11-21 측판 570)', () => {
    expect(R.warningsOf({ W: 500, H: 450, D: 15, builtinOven: true }).join()).not.toMatch(/얕아/);
    expect(R.warningsOf({ W: 500, H: 450, D: 15 }).join()).not.toMatch(/얕아/);
    expect(R.warningsOf({ W: 500, H: 450, D: 0 }).join()).toMatch(/아직 정해지지 않았습니다/);
  });
});

describe('가전 칸 (전자레인지) — 2026-10-25 사장님: 오픈장 내경 ≥ 가전 외경 + 20', () => {
  const R = require('../js/detaildesign/bom-open-cabinet-rules.js');
  // 가전 칸 600 × 500, 몸통 깊이 600 → 상자 623 — 내경 564 × 464 × 603 (2026-12-04 + 23)
  const niche = { W: 600, H: 500, D: 600 };
  test('여유가 20 이상이면 경고 없음 (딱 20 도 된다)', () => {
    expect(R.RULES.APPLIANCE_CLEARANCE).toBe(20);
    expect(R.applianceWarningsOf(niche, { W: 544, H: 444, D: 580 }, '전자레인지')).toEqual([]);
  });
  test('모자라는 치수마다 한 줄', () => {
    expect(R.applianceWarningsOf(niche, { W: 545, H: 300, D: 584 }, '전자레인지')).toEqual([
      '오픈장 내경 폭 564 가 전자레인지 폭 545 + 20 = 565 보다 작습니다',
      '오픈장 내경 깊이 603 가 전자레인지 깊이 584 + 20 = 604 보다 작습니다',
    ]);
  });
  test('외경을 모르면 검사하지 않는다', () => {
    expect(R.applianceWarningsOf(niche, null)).toEqual([]);
  });
  test('같은 날 "제조사가 적은 여유가 있으면 그 값" — 폭은 옆 × 2, 높이는 위, 깊이는 뒤. 없는 치수만 + 20', () => {
    // LG 전자레인지 MW23FDI 476 × 272 × 369, 설치환경 위 200 · 옆 100 · 뒤 100 — 키큰장 가전 칸 564 × 464 × 600 에 폭이 모자란다
    expect(R.applianceWarningsOf(niche, { W: 476, H: 272, D: 369, sideGap: 100, topGap: 200, backGap: 100 }, '전자레인지')).toEqual([
      '오픈장 내경 폭 564 가 전자레인지 폭 476 + 옆 여유 100 × 2 = 676 보다 작습니다',
      '오픈장 내경 높이 464 가 전자레인지 높이 272 + 위 여유 200 = 472 보다 작습니다',
    ]);
    // 위 여유만 있으면 폭 · 깊이는 + 20 그대로
    expect(R.applianceWarningsOf(niche, { W: 544, H: 300, D: 580, topGap: 170 }, '전자레인지')).toEqual([
      '오픈장 내경 높이 464 가 전자레인지 높이 300 + 위 여유 170 = 470 보다 작습니다',
    ]);
    // 여유 0 은 0 (제조사가 0 이라 적은 것)
    expect(R.applianceWarningsOf(niche, { W: 564, H: 464, D: 600, sideGap: 0, topGap: 0, backGap: 0 })).toEqual([]);
  });
});
