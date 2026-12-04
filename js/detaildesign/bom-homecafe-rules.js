/**
 * 홈카페장 규칙 — fridge.md §11 "홈카페장" 부재표 (예전 냉장고장 전용 화면의 extractFridge 와 같은 식).
 *
 * 2026-10-20: 냉장고장이 플래너로 옮겨 오면서 홈카페장을 **모듈 타입**으로 고르게 했다 (결정 카드 추천안,
 * 사장님 답 전). 부재표는 문서에 있던 그대로 옮겼다 — 새로 정한 치수는 없다.
 *
 * 몸통 전체가 MDF 18T 이고 뒷판도 18T 통판이다 (일반 3T 우라가 아님 — fridge.md §11).
 * 오픈장(bom-open-cabinet-rules.js)과 다르다: 선반 2 장, 도어가 달린다. 천지판 = 측판 − 20 (18T 뒷판 자리)은 같다.
 * 둘을 합치려면 사장님 확인이 필요하다 (오픈장 규칙 파일 머리말).
 *
 * ── 부재 (몸통 외경 W × H × D, mm, 가로×세로) ──────────────────────────
 *   측판  MDF 18T  S × H              2  3면      S = 측판 깊이 (아래 2026-12-04)
 *   천판  MDF 18T  (W−36) × (S−20)    1  2면(가로)
 *   지판  MDF 18T  (W−36) × (S−20)    1  2면(가로)
 *   뒷판  MDF 18T  (W−36) × H         1  2면(가로)
 *   선반  MDF 18T  (W−36) × (S−35)    2  1면(전)
 *   도어  MDF 18T  (floor(W/n)−4) × (H+20)   n  4면   (n = 도어 수, 없으면 1)
 *         하부장 위(상판 위)에 선 홈카페장은 (floor(W/n)−4) × H — 아래 2026-12-02
 *
 * 2026-10-29 사장님 (간편 플래너 키큰장 가운데 단 홈카페 — 「도어 있음도 있고, 없음도 있는 걸로」): **도어 없는 홈카페장** —
 *   부재는 위 몸통 그대로이고 도어만 없다 (fridge.md §6 "오픈형 중간장"). 구조 칸 타입이 'open' 이면 브리지가 BOM 모듈에
 *   homecafeOpen 을 싣고, doorOf(…, { open: true }) 가 null 이다 (자재 도어 행 · 경첩이 같이 없다).
 *
 * 2026-12-02 대표님 「홈카페장에 도어가 있고 상판이 있다면, 도어는 상판 위에 맞게 맞춤」: 하부장 위 수납장(상판 위 — 브리지
 *   mod.stackBox)으로 선 홈카페장은 도어가 몸통 밑으로 내려갈 자리가 없다 → 도어 = 몸통 높이 (DOOR_H_PLUS_ON_TOP 0,
 *   doorOf(…, { onTop: true })). 하부장 위 다른 수납장의 도어 내림 0(extractors.js BOM_STACK_BOX, 2026-11-21)과 같다.
 *   상판 없는 자리(바닥에 선 홈카페장 · 냉장고장)는 예전 그대로 H + 20.
 *
 * 2026-12-04 대표님 (앞선 맞춤 — 「도어는 18T + 5(도어와 모듈의 틈)」, 확인 페이지 ㄴ 「가」): 측판 깊이 S 가 도어 유무로 갈린다.
 *   도어 있음  S = D (보통 장처럼 — 몸통 앞 + 틈 5 + 도어 18, 이웃 장 도어와 같은 면)
 *   도어 없음  S = D + 23 (오픈장 FRONT_PLUS 와 같이 이웃 도어 앞면까지)
 *   예전엔 늘 D + 20 이고 천지판 = D 였다 (도어가 이웃보다 20 나오고, 도어 없으면 3 들어갔다).
 *
 * 순수 함수만 있다. 브라우저는 전역 `DadamHomecafeRules`, Node(Jest)는 module.exports.
 * BOM(extractors.js)과 플래너(mockup-structure)가 같은 이 파일을 읽는다.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DadamHomecafeRules = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const HOMECAFE_RULES = Object.freeze({
    KIND: 'homecafe',        // 구조(structures)·BOM 모듈의 moduleKind 값
    LABEL: '홈카페장',
    MATERIAL: 'MDF',
    T: 18,
    SIDE_D_PLUS: 0,          // 측판 = D — 도어 있음 (2026-12-04, 예전 + 20)
    OPEN_SIDE_D_PLUS: 23,    // 측판 = D + 23 — 도어 없음 (2026-12-04, 오픈장 FRONT_PLUS 와 같다)
    BACK_GAP: 20,            // 천지판 = 측판 − 20 (18T 뒷판 + 여유 2)
    SHELF_D_MINUS: 15,       // 선반 = D − 15
    SHELF_QTY: 2,
    DOOR_W_MINUS: 4,         // 도어 = floor(W / n) − 4
    DOOR_H_PLUS: 20,         // 도어 = H + 20
    DOOR_H_PLUS_ON_TOP: 0,   // 하부장 위(상판 위) 홈카페장 도어 = H (2026-12-02 대표님 「상판 위에 맞게」)
    DEFAULT_W: 600,          // data-constants.js FRIDGE_RULES.HOMECAFE_W
  });

  const R = HOMECAFE_RULES;

  function dim(v) {
    const n = Math.round(Number(v) || 0);
    return n > 0 ? n : 0;
  }

  /** 이 모듈이 홈카페장인가 — 플래너 구조(s.moduleKind)와 BOM 모듈(mod.moduleKind) 둘 다 같은 값. 예전 화면 모듈은 type. */
  function isHomecafe(o) {
    return !!o && (String(o.moduleKind || '') === R.KIND || String(o.type || '') === R.KIND);
  }

  /** 측판 깊이 — 도어 있음 D, 도어 없음 D + 23 (2026-12-04). @param {{open?: boolean}} [opts] */
  function sideDOf(D, opts) {
    return D + (opts && opts.open ? R.OPEN_SIDE_D_PLUS : R.SIDE_D_PLUS);
  }

  /**
   * 몸통 부재 (도어 빼고). 치수가 안 잡히면 빈 배열.
   * @param {{open?: boolean}} [opts] open = 도어 없는 홈카페장 — 측판이 23 길다 (2026-12-04)
   */
  function partsOf(o, opts) {
    const W = dim(o && o.W), H = dim(o && o.H), D = dim(o && o.D);
    const innerW = W - 2 * R.T;
    const S = sideDOf(D, opts), inD = S - R.BACK_GAP;
    if (!W || !H || !D || innerW <= 0 || inD - R.SHELF_D_MINUS <= 0) return [];
    const M = R.MATERIAL, T = R.T;
    return [
      { part: '측판', material: M, t: T, w: S, h: H, qty: 2, edge: '3면' },
      { part: '천판', material: M, t: T, w: innerW, h: inD, qty: 1, edge: '2면(가로)' },
      { part: '지판', material: M, t: T, w: innerW, h: inD, qty: 1, edge: '2면(가로)' },
      { part: '뒷판', material: M, t: T, w: innerW, h: H, qty: 1, edge: '2면(가로)' },
      { part: '선반', material: M, t: T, w: innerW, h: inD - R.SHELF_D_MINUS, qty: R.SHELF_QTY, edge: '1면(전)' },
    ];
  }

  /**
   * 도어 — 수는 doorCount, 없거나 0 이하면 1 (extractFridge 와 같다).
   * @param {{open?: boolean, onTop?: boolean}} [opts] open = 도어 없는 홈카페장 (2026-10-29) — null
   *   onTop = 하부장 위(상판 위)에 선 홈카페장 (2026-12-02) — 도어 높이 = 몸통 H
   */
  function doorOf(o, doorCount, opts) {
    if (opts && opts.open) return null;
    const W = dim(o && o.W), H = dim(o && o.H);
    const n = Math.max(1, Math.round(Number(doorCount) || 0));
    if (!W || !H) return null;
    const plus = opts && opts.onTop ? R.DOOR_H_PLUS_ON_TOP : R.DOOR_H_PLUS;
    return { w: Math.floor(W / n) - R.DOOR_W_MINUS, h: H + plus, qty: n };
  }

  return { RULES: HOMECAFE_RULES, isHomecafe, sideDOf, partsOf, doorOf };
});
