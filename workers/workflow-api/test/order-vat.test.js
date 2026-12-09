/**
 * 부가세 미포함 계약의 매출 계산 (src/order-vat.js · 쓰는 곳: 월 손익 · 경영 요약 · 장부).
 * 2026-12-08 대표님 답: 「부가세 미포함 = 계약 금액이 합계 ÷ 1.1 (부가세 안 받는 계약)」 — 그런 수주의 매출은 다시 나누지 않는다.
 *
 * 고정하는 것
 *   1) 포함(기본 · 칸이 없는 옛 수주) = 계약 금액 ÷ 1.1, 미포함(vat_included false) = 계약 금액 그대로
 *   2) 월 손익(summarizeMonth) · 장부(monthBooks) · 만약에 판(scenarioBase) 이 같은 값을 쓴다
 * 시험 데이터는 모두 가짜다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exVat, supplyOf, supplyRawOf, vatIncludedOf } from '../src/order-vat.js';
import { summarizeMonth } from '../src/production/service.js';
import { monthBooks } from '../src/books.js';
import { scenarioBase } from '../src/management/summary.js';

const order = (id, extra = {}) => ({
  id,
  order_no: 'SO-' + id,
  snapshot_id: null,
  customer_name: '고객',
  contract_amount: 1100000,
  status: 'confirmed',
  ordered_at: '2026-12-02T03:00:00Z',
  ...extra,
});

test('매출(공급가) — 포함은 ÷ 1.1, 미포함은 그대로 · 칸이 없으면 포함', () => {
  assert.equal(vatIncludedOf({}), true);
  assert.equal(vatIncludedOf({ vat_included: null }), true);
  assert.equal(vatIncludedOf({ vat_included: true }), true);
  assert.equal(vatIncludedOf({ vat_included: false }), false);
  assert.equal(supplyOf(order('a')), 1000000);
  assert.equal(supplyOf(order('b', { vat_included: false, contract_amount: 1000000 })), 1000000);
  assert.equal(supplyOf(order('c', { contract_amount: 1000001 })), 909092);
  assert.equal(supplyRawOf(order('d', { vat_included: false, contract_amount: 123 })), 123);
  assert.equal(supplyOf(null), 0);
  // 확인서 합계 → 미포함 계약 금액
  assert.equal(exVat(1100000), 1000000);
  assert.equal(exVat(1100001), 1000001);
  assert.equal(exVat(0), 0);
});

test('월 손익 · 장부 · 만약에 판 — 같은 합계의 포함 계약과 미포함 계약은 매출이 같다 (미포함을 다시 나누지 않는다)', () => {
  const orders = [
    order('in', { contract_amount: 1100000 }),
    order('ex', { contract_amount: 1000000, vat_included: false }),
    order('gone', { contract_amount: 5500000, status: 'cancelled' }),
  ];
  const snaps = new Map();
  const month = summarizeMonth(orders, snaps, { month: '2026-12', overheadMonthly: 0 });
  assert.deepEqual(month.rows.map((r) => [r.id, r.revenue]), [['in', 1000000], ['ex', 1000000]]);
  assert.equal(month.totals.revenue, 2000000);

  const books = monthBooks({ orders, snapshotsById: snaps, costsByOrder: new Map(), payments: [], month: '2026-12' });
  assert.equal(books.contract_total, 2100000, '계약 합은 적은 금액 그대로');

  const base = scenarioBase(orders, snaps, {}, '2026-12');
  assert.equal(base.revenueUnknown + base.revenueCustomer + base.revenuePartner, 2000000);
});
