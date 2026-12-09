/**
 * 수주의 부가세 — 계약 금액에 부가세가 들었나 (orders.vat_included, DB 0103).
 *
 * 2026-12-08 대표님: 「계약금액 적을 때 부가세 포함, 미포함 체크박스 만들어줘」 · 답 「부가세 미포함 = 계약 금액이
 * 합계 ÷ 1.1 (부가세 안 받는 계약)」.
 *   포함 (기본 · 옛 수주 모두)  계약 금액 = 확인서 합계.           매출(공급가) = 계약 금액 ÷ 1.1
 *   미포함                      계약 금액 = 확인서 합계 ÷ 1.1.     매출(공급가) = 계약 금액 그대로 (다시 나누지 않는다)
 * 칸을 못 읽었거나(0103 전) 값이 없으면 포함으로 본다.
 */

/** 부가세율 + 1 */
export const VAT_DIVISOR = 1.1;

/** 계약 금액에 부가세가 들었나 — false 일 때만 미포함 */
export const vatIncludedOf = (order) => !(order && order.vat_included === false);

/** 부가세를 뺀 금액 (원 아래 반올림) — 확인서 합계 → 미포함 계약 금액 */
export const exVat = (amount) => Math.round((Number(amount) || 0) / VAT_DIVISOR);

/** 그 수주의 매출(공급가), 반올림하지 않은 값 — 평균을 낼 때 */
export function supplyRawOf(order) {
  const n = Number(order && order.contract_amount) || 0;
  return vatIncludedOf(order) ? n / VAT_DIVISOR : n;
}

/** 그 수주의 매출(공급가) — 원 아래 반올림 */
export const supplyOf = (order) => Math.round(supplyRawOf(order));
