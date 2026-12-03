/**
 * 견적 — 품목별 단가 표 하나로 전 품목을 계산한다.
 * 단가는 이전 카테고리별 견적 함수의 값을 그대로 옮겼다 (mcp-server quote.service 표준값).
 *   per: 300 → 300mm(1자) 단위 올림, 없으면 벽 폭 1000mm 당
 *   share: 벽 폭 중 이 품목이 차지하는 비율 (상부장은 후드 존 제외 70%)
 */

const RATES = {
  sink: {
    lines: [
      { name: '하부장 캐비닛', price: 160000 },
      { name: '상부장 캐비닛', price: 140000, share: 0.7 },
      { name: '상판 (인조대리석)', price: 150000 },
    ],
    fixed: [
      { name: '수전', price: 40000 },
      { name: '싱크볼', price: 80000 },
      { name: '후드', price: 65000 },
    ],
  },
  wardrobe: { lines: [{ name: '붙박이장 캐비닛', price: 140000, per: 300 }] },
  storage: { lines: [{ name: '수납장 캐비닛', price: 160000 }] },
  fridge: {
    lines: [
      { name: '팬트리 하부장', price: 180000 },
      { name: '상단 브릿지 캐비닛', price: 140000 },
    ],
  },
  vanity: { lines: [{ name: '파우더룸 캐비닛', price: 250000 }] },
  shoe: { lines: [{ name: '신발장 캐비닛', price: 400000 }] },
  office: { lines: [{ name: '사무실 붙박이', price: 220000 }] },
};
RATES.island = RATES.sink; // 아일랜드 단가는 별도 표준값이 없어 싱크대 표를 쓴다
// 서재·침실도 표준값이 아직 없다 — 가장 가까운 품목의 표를 쓴다 (2026-10-08)
RATES.study = RATES.office;
RATES.bedroom = RATES.wardrobe;

const INSTALL = 200000;
// 기존 철거 줄은 싣지 않는다 (2026-12-03 대표님 「철거를 고려하지 않음」 — 상담 전이라 철거 여부를 모른다.
//   철거는 실측 때 확정해 고객 견적(workflow-api quote-sheet)에 들어간다). 예전에 만든 연출컷의 철거 줄 · 합계는 그대로 둔다.

/**
 * 고객에게 보이는 예상 견적의 최소 · 최대. 기준 = 합계(VAT 포함). 합계가 없으면 null.
 *   2026-12-02 대표님 「상세 품목별로 보여주지 말고 최종 견적만」 → 같은 날 「기준 견적 표시 해주고 최소 최대 견적 보여줘.
 *   최소는 -10% 최대는 +50%」. 화면은 기준 견적(합계)과 함께 이 둘을 보인다 — 화면도 같은 비율로 합계에서 센다
 *   (앱 연출컷 결과 화면 segan/make.js 의 QUOTE_MIN_RATE · QUOTE_MAX_RATE — 시험 __tests__/ai-quote-band-sync.test.js 가 두 값이 같은지 본다).
 * 비율은 이 둘 하나뿐이다 — 예전 칸 range 도 같은 띠다 (2026-12-03, 전에는 0.95 ~ 1.30 을 따로 적었다).
 */
export const QUOTE_MIN_RATE = 0.9;
export const QUOTE_MAX_RATE = 1.5;
export function quoteBand(total) {
  const t = Number(total);
  if (!(t > 0)) return null;
  return { min: Math.round(t * QUOTE_MIN_RATE), max: Math.round(t * QUOTE_MAX_RATE) };
}

/**
 * 공유 링크로 나가는 견적 — 품목 줄 · 소계는 싣지 않고 기준 견적(합계)과 최소 · 최대만. 띠는 저장된 값이 아니라
 *   늘 합계에서 지금 비율로 센다 (비율을 바꾸기 전에 만든 연출컷도 같은 식으로 보인다).
 * 견적이 없거나 합계가 없으면 null.
 */
export function sharedQuote(quote) {
  const band = quote && typeof quote === 'object' ? quoteBand(quote.total) : null;
  return band ? { total: Number(quote.total), band } : null;
}

export function buildQuote(category, wallW) {
  const rate = RATES[category] || RATES.storage;
  const mm = Math.max(0, Number(wallW) || 0);
  const items = [];
  for (const l of rate.lines) {
    const span = Math.round(mm * (l.share || 1));
    if (l.per === 300) {
      const units = Math.ceil(span / 300);
      items.push({
        name: l.name,
        quantity: `${span}mm (${units}자)`,
        unit_price: l.price,
        total: units * l.price,
      });
    } else {
      items.push({
        name: l.name,
        quantity: `${span}mm`,
        unit_price: l.price,
        total: Math.round((l.price * span) / 1000),
      });
    }
  }
  for (const f of rate.fixed || []) {
    items.push({ name: f.name, quantity: '1개', unit_price: f.price, total: f.price });
  }
  items.push({ name: '시공비', quantity: '1식', unit_price: INSTALL, total: INSTALL });
  const subtotal = items.reduce((s, i) => s + i.total, 0);
  const vat = Math.round(subtotal * 0.1);
  const total = subtotal + vat;
  return {
    items,
    subtotal,
    vat,
    total,
    range: quoteBand(total),   // 예전 칸 — band 와 같은 띠 (읽는 곳이 남아 있을 수 있어 이름은 둔다)
    // 화면이 고객에게 보이는 범위 — 품목 줄(items)은 기록 · 직원 화면용으로 남긴다
    band: quoteBand(total),
    grade: 'basic',
  };
}
