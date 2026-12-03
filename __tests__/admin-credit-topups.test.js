/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, test, expect, __dirname, document, window, jest */
/**
 * 관리자 「크레딧 충전」 (admin/credit-topups.html — 2026-12-03 충전 계획 5단계, payments-api /admin/credit-topups).
 *
 *   - 관리자만 (AdminAccess.isAdmin) · 아니면 서버도 부르지 않는다
 *   - 환불 신청 줄: 예상 환불이 기본 금액, 「결제사 취소로 환불」 · 「직접 돌려줌」은 한 번 더 눌러야 보낸다(알림창 없음)
 *   - 보내는 값 { id, amount_krw, manual, note }, 서버에서 온 글은 풀어 쓴다
 */
const fs = require('fs');
const path = require('path');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'admin', 'credit-topups.html'), 'utf8');
const BODY = HTML.split('<body>')[1]
  .split('</body>')[0]
  .replace(/<script[\s\S]*?<\/script>/g, '');
const SCRIPT = [...HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n');
const PAY = 'https://pay.example.workers.dev';
const ID = '11111111-1111-4111-8111-111111111111';

const tick = async (n = 12) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};

async function boot({ admin = true } = {}) {
  document.body.innerHTML = BODY;
  window.DADAM_CONFIG = {
    supabase: { url: 'https://example.supabase.co', anonKey: 'anon' },
    paymentsApi: { url: PAY },
  };
  window.supabase = {
    createClient: () => ({
      auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) },
    }),
  };
  window.AdminAccess = { isAdmin: jest.fn(async () => admin) };
  const calls = [];
  window.fetch = jest.fn(async (url, init = {}) => {
    calls.push({
      url: String(url),
      method: init.method || 'GET',
      body: init.body ? JSON.parse(init.body) : null,
      auth: init.headers && init.headers.Authorization,
    });
    const ok = (data) => ({ ok: true, status: 200, json: async () => ({ success: true, data }) });
    if (String(url) === `${PAY}/admin/credit-topups`) {
      return ok({
        requested: [
          {
            id: ID,
            user_id: '22222222-aaaa',
            company_id: null,
            amount_krw: 30000,
            credits: 320,
            remaining: 120,
            refund_estimate_krw: 10125,
            refund_requested_at: '2026-12-03T03:00:00Z',
            status: 'paid',
          },
        ],
        recent: [
          {
            id: ID,
            user_id: '22222222-aaaa',
            amount_krw: 30000,
            credits: 320,
            remaining: 120,
            status: 'paid',
            paid_at: '2026-11-01T03:00:00Z',
            refund_requested_at: '2026-12-03T03:00:00Z',
            note: '<b>메모</b>',
          },
        ],
      });
    }
    if (String(url) === `${PAY}/admin/credit-topups/refund`)
      return ok({ topup: { id: ID, status: 'refunded' } });
    throw new Error('예상하지 못한 요청: ' + url);
  });
  (0, eval)(SCRIPT);
  await tick();
  return calls;
}
const $ = (sel) => document.querySelector(sel);

test('관리자가 아니면 화면을 열지 않고 서버도 부르지 않는다', async () => {
  const calls = await boot({ admin: false });
  expect($('#accessDenied').style.display).toBe('block');
  expect(calls).toEqual([]);
});

test('환불 신청 · 최근 충전 — 예상 환불이 기본 금액, 서버 글은 풀어 쓴다', async () => {
  const calls = await boot();
  expect(calls[0]).toMatchObject({
    url: `${PAY}/admin/credit-topups`,
    method: 'GET',
    auth: 'Bearer tok',
  });
  const row = $('#tblRequested tbody tr');
  expect(row.textContent).toContain('회원 22222222');
  expect(row.textContent).toContain('30,000원 · 320');
  expect(row.textContent).toContain('10,125원');
  expect(row.querySelector('[data-amount]').value).toBe('10125');
  const recent = $('#tblRecent tbody tr');
  expect(recent.textContent).toContain('사용 중 · 환불 신청');
  expect(recent.querySelector('b')).toBeNull();
  expect(recent.textContent).toContain('<b>메모</b>');
});

test('결제사 취소로 환불 — 한 번 더 눌러야 보낸다, { id, amount_krw, manual:false, note }', async () => {
  const calls = await boot();
  const row = $('#tblRequested tbody tr');
  row.querySelector('[data-note]').value = '고객 요청';
  row.querySelector('[data-act="card"]').click();
  await tick();
  expect(calls.filter((c) => c.url.endsWith('/refund'))).toHaveLength(0);
  expect(row.querySelector('[data-ask]').textContent).toContain(
    '결제사 취소로 10,125원을 돌려줍니다'
  );
  row.querySelector('[data-act="card"]').click();
  await tick();
  const sent = calls.filter((c) => c.url.endsWith('/refund'));
  expect(sent).toHaveLength(1);
  expect(sent[0].body).toEqual({ id: ID, amount_krw: 10125, manual: false, note: '고객 요청' });
});

test('직접 돌려줌 — 금액을 고쳐 적기만 (manual:true), 숫자가 아니면 보내지 않는다', async () => {
  const calls = await boot();
  const row = $('#tblRequested tbody tr');
  row.querySelector('[data-amount]').value = 'abc';
  row.querySelector('[data-act="manual"]').click();
  await tick();
  expect(row.querySelector('[data-ask]').textContent).toContain('원 단위 숫자로');
  row.querySelector('[data-amount]').value = '30000';
  row.querySelector('[data-act="manual"]').click();
  row.querySelector('[data-act="manual"]').click();
  await tick();
  expect(calls.find((c) => c.url.endsWith('/refund')).body).toEqual({
    id: ID,
    amount_krw: 30000,
    manual: true,
    note: '',
  });
});
