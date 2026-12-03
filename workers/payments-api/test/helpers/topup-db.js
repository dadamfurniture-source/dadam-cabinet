/**
 * 크레딧 충전 DB 함수 흉내 (DB 0093 topup_* · 0095 auto_topup_due) — 가짜 백엔드(fake-backend.js)의 state.rpc 에 단다.
 * 규칙은 SQL 과 같게 둔다. 실제 규칙은 database/probes/0093 · 0095 확인표가 실DB 에서 본다.
 *
 * 통장의 지금 크레딧(credit_wallet_total)은 be.state.walletTotals[company_id || user_id] 로 준다 (기본 0).
 */
const DAY = 86_400_000;
const raise = (message, status = 400) => ({ error: { status, code: 'P0001', message } });

export const PACKS = [
  { amount_krw: 10000, credits: 100, refund_rate: '0.900', active: true, sort: 1 },
  { amount_krw: 30000, credits: 320, refund_rate: '0.900', active: true, sort: 2 },
  { amount_krw: 50000, credits: 550, refund_rate: '0.900', active: true, sort: 3 },
  { amount_krw: 100000, credits: 1200, refund_rate: '0.950', active: true, sort: 4 },
];

export function kstMonthOf(ms) {
  return new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 7);
}

export function installTopupDb(be) {
  be.db.credit_topup_packs = PACKS.map((p) => ({ ...p }));
  be.db.credit_topups = [];
  be.db.credit_auto_topups = be.db.credit_auto_topups || [];
  be.state.walletTotals = be.state.walletTotals || {};
  const rows = () => be.db.credit_topups;
  const nowIso = () => new Date(be.state.nowMs).toISOString();
  be.state.rpc = {
    topup_open: (b) => {
      const pack = be.db.credit_topup_packs.find((k) => k.amount_krw === b.p_amount && k.active);
      if (!pack) return raise('unknown_pack');
      if (b.p_company) {
        const ok = be.db.company_members.some(
          (m) =>
            m.company_id === b.p_company &&
            m.user_id === b.p_user &&
            m.status === 'active' &&
            m.role === 'owner'
        );
        if (!ok) return raise('not_owner');
      }
      const row = {
        id: crypto.randomUUID(),
        order_id: b.p_order_id,
        user_id: b.p_user,
        company_id: b.p_company,
        amount_krw: pack.amount_krw,
        credits: pack.credits,
        refund_rate: pack.refund_rate,
        remaining: 0,
        status: 'ready',
        auto: !!b.p_auto,
        payment_key: null,
        created_at: nowIso(),
      };
      rows().push(row);
      return [{ id: row.id, amount_krw: row.amount_krw, credits: row.credits }];
    },
    topup_mark_paid: (b) => {
      const t = rows().find((x) => x.order_id === b.p_order_id);
      if (!t) return raise('unknown_order');
      if (t.status === 'paid') return [{ id: t.id, credits: t.credits, first_time: false }];
      if (t.status !== 'ready') return raise('not_ready');
      if (b.p_amount !== t.amount_krw) return raise('amount_mismatch');
      Object.assign(t, {
        status: 'paid',
        remaining: t.credits,
        payment_key: b.p_payment_key,
        method: b.p_method,
        paid_at: nowIso(),
        expires_at: new Date(be.state.nowMs + 5 * 365 * DAY).toISOString(),
      });
      return [{ id: t.id, credits: t.credits, first_time: true }];
    },
    topup_mark_failed: (b) => {
      const t = rows().find((x) => x.order_id === b.p_order_id && x.status === 'ready');
      if (t) t.status = 'failed';
      return !!t;
    },
    auto_topup_due: () => {
      const month = kstMonthOf(be.state.nowMs);
      return be.db.credit_auto_topups
        .filter((a) => a.enabled && a.billing_key)
        .map((a) => ({ a, total: be.state.walletTotals[a.company_id || a.user_id] || 0 }))
        .filter(({ a, total }) => {
          const count = a.month_key === month ? a.month_count : 0;
          const busy = rows().some(
            (t) =>
              t.auto &&
              t.status === 'ready' &&
              Date.parse(t.created_at) > be.state.nowMs - 15 * 60 * 1000 &&
              (a.company_id
                ? t.company_id === a.company_id
                : !t.company_id && t.user_id === a.user_id)
          );
          return total < a.threshold && count < 3 && !busy;
        })
        .map(({ a, total }) => ({
          id: a.id,
          user_id: a.user_id,
          company_id: a.company_id || null,
          threshold: a.threshold,
          amount_krw: a.amount_krw,
          billing_key: a.billing_key,
          customer_key: a.customer_key,
          month_key: a.month_key,
          month_count: a.month_key === month ? a.month_count : 0,
          total,
        }));
    },
  };
}
