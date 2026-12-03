/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect, __dirname, document, window, DOMParser, jest */
/**
 * 구독 화면의 크레딧 충전 칸 (segan/plans.html · plans.js — 2026-12-03 충전 계획 4단계, payments-api /credit-topups).
 *
 *   - 칸은 숨겨 두고, 로그인한 사람의 충전 내역을 서버가 주면 연다 — 고객에게 열기 전에는 관리자만 받는다(403 topup_closed)
 *     열기 전에는 「본사 확인용」 표시. 로그인이 없으면 충전 주소를 부르지 않는다
 *   - 금액 · 크레딧 · 환불 비율은 서버 값 그대로 — 금액을 고르면 결제 바로 전 확인 글(5년 · 7일 안 전액 · 그 뒤 비율 · 미성년자)
 *   - 동의 칸을 켜야 「충전하기」 → checkout { amount_krw, agreed: true } → 토스 결제창 CARD, 돌아올 곳 pay.html
 *   - 팩토리 직원(can_buy false)은 금액 · 단추 없이 「대표만」 안내
 *   - 7일 안 · 미사용 줄에 「결제 취소」 → 화면 안에서 한 번 더 묻고 → cancel { id }
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const PAY = 'https://pay.example.workers.dev';
const PACKS = [
  { amount_krw: 10000, credits: 100, refund_rate: 0.9 },
  { amount_krw: 30000, credits: 320, refund_rate: 0.9 },
  { amount_krw: 50000, credits: 550, refund_rate: 0.9 },
  { amount_krw: 100000, credits: 1200, refund_rate: 0.95 },
];
const PAID = {
  id: '11111111-1111-4111-8111-111111111111',
  amount_krw: 30000,
  credits: 320,
  remaining: 320,
  status: 'paid',
  paid_at: '2026-12-03T03:00:00Z',
  expires_at: '2031-12-03T03:00:00Z',
  refund_amount_krw: null,
  cancellable: true,
};

const tick = async (n = 12) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};

/** 구독 화면을 올린다. opts: session · list(GET /credit-topups 응답 { status, body }) · open · wallet */
async function load(options = {}) {
  const opts = {
    session: { access_token: 'tok-1', user: { id: 'u1' } },
    open: false,
    list: {
      status: 200,
      body: { success: true, data: { scope: 'personal', can_buy: true, items: [PAID] } },
    },
    wallet: { topup: 320, topup_expires: '2031-12-03T03:00:00Z' },
    ...options,
  };
  const doc = new DOMParser().parseFromString(read('segan/plans.html'), 'text/html');
  document.body.innerHTML = doc.body.innerHTML;
  for (const a of [...document.body.attributes]) document.body.removeAttribute(a.name);
  for (const a of [...doc.body.attributes]) document.body.setAttribute(a.name, a.value);
  for (const k of ['SeganShell', 'SeganPlans', 'TossPayments']) delete window[k];
  window.DADAM_CONFIG = {
    supabase: { url: 'https://example.supabase.co', anonKey: 'anon' },
    paymentsApi: { url: PAY },
  };
  const chain = {
    select: () => chain,
    eq: () => chain,
    maybeSingle: async () => ({ data: { credits: 20 }, error: null }),
    then: (resolve) => resolve({ data: [{ tier: 'standard', monthly_credits: 100 }], error: null }),
  };
  const client = {
    auth: {
      getSession: async () => ({ data: { session: opts.session } }),
      onAuthStateChange: () => ({}),
    },
    from: () => chain,
    rpc: async (fn) => ({ data: fn === 'my_credit_wallet' ? [opts.wallet] : null, error: null }),
  };
  window.supabase = { createClient: () => client };
  const calls = [];
  window.fetch = jest.fn(async (url, init = {}) => {
    const u = String(url);
    calls.push({
      url: u,
      method: init.method || 'GET',
      auth: init.headers && init.headers.Authorization,
      body: init.body ? JSON.parse(init.body) : null,
    });
    const ok = (body) => ({ ok: true, status: 200, json: async () => body });
    if (u === `${PAY}/plans`) return ok({ success: true, data: { plans: [] } });
    if (u === `${PAY}/credit-topups/packs`)
      return ok({ success: true, data: { packs: PACKS, open: opts.open } });
    if (u === `${PAY}/credit-topups`)
      return {
        ok: opts.list.status < 400,
        status: opts.list.status,
        json: async () => opts.list.body,
      };
    if (u === `${PAY}/credit-topups/checkout`)
      return ok({
        success: true,
        data: {
          order_id: 'dadamtopup-x',
          amount: 30000,
          credits: 320,
          order_name: 'SEGAN 크레딧 320',
          client_key: 'ck',
        },
      });
    if (u === `${PAY}/credit-topups/refund-request`)
      return ok({
        success: true,
        data: { topup: { ...PAID, refund_requested_at: '2026-12-10T00:00:00Z' } },
      });
    if (u === `${PAY}/credit-topups/cancel`)
      return ok({ success: true, data: { topup: { ...PAID, status: 'cancelled' } } });
    throw new Error('예상하지 못한 요청: ' + u);
  });
  const toss = { requestPayment: jest.fn(async () => undefined) };
  window.TossPayments = jest.fn(() => toss);
  (0, eval)(read('segan/shell.js'));
  (0, eval)(read('segan/plans.js'));
  await window.SeganShell.ready;
  await window.SeganPlans.ready;
  const opened = await window.SeganPlans.topupReady;
  await tick();
  return { calls, toss, opened };
}
const $ = (sel) => document.querySelector(sel);
const text = (el) => el.textContent.replace(/\s+/g, ' ').trim();
const click = (el) => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));

describe('구독 화면 — 크레딧 충전 칸', () => {
  test('로그인이 없으면 충전 주소를 부르지 않고 칸은 숨긴 채', async () => {
    const { calls, opened } = await load({ session: null });
    expect(opened).toBe(false);
    expect($('#plTopup').hidden).toBe(true);
    expect(calls.map((c) => c.url)).toEqual([`${PAY}/plans`]);
  });

  test('열기 전 · 관리자가 아니면(403 topup_closed) 칸은 숨긴 채', async () => {
    const { opened } = await load({
      list: { status: 403, body: { success: false, code: 'topup_closed' } },
    });
    expect(opened).toBe(false);
    expect($('#plTopup').hidden).toBe(true);
  });

  test('관리자(열기 전) — 칸을 열고 「본사 확인용」, 금액 넷 · 크레딧 · 연출컷 횟수는 서버 값으로, 내 충전분', async () => {
    const { opened, calls } = await load();
    expect(opened).toBe(true);
    expect($('#plTopup').hidden).toBe(false);
    expect($('#plTopupAdmin').hidden).toBe(false);
    expect(
      [...document.querySelectorAll('.pl-pack')].map((b) =>
        [...b.querySelectorAll('span')].map((x) => x.textContent).join(' ')
      )
    ).toEqual([
      '1만 원 100 크레딧 연출컷 5회',
      '3만 원 320 크레딧 연출컷 16회',
      '5만 원 550 크레딧 연출컷 27회',
      '10만 원 1,200 크레딧 연출컷 60회',
    ]);
    expect(text($('#plTopupWallet'))).toBe(
      '쓸 수 있는 충전 크레딧 320 · 가장 먼저 끝나는 날 2031. 12. 3.'
    );
    const list = calls.find((c) => c.url === `${PAY}/credit-topups`);
    expect(list.auth).toBe('Bearer tok-1');
    // 고객에게 열었으면 「본사 확인용」 표시가 없다
    await load({ open: true });
    expect($('#plTopupAdmin').hidden).toBe(true);
  });

  test('금액을 고르면 확인 글 — 동의 칸을 켜야 「충전하기」, 결제창은 CARD · 돌아올 곳 pay.html', async () => {
    const { calls, toss } = await load();
    expect($('#plTopupBuy').disabled).toBe(true);
    click(document.querySelector('.pl-pack[data-amount="100000"]'));
    expect([...document.querySelectorAll('#plTopupTerms li')].map(text)).toEqual([
      '10만 원(VAT 포함) · 1,200 크레딧 · 충전한 날부터 5년 동안 씁니다.',
      '결제 후 7일 안에 이 충전분을 쓰지 않았으면 전액 취소됩니다. 그 뒤에는 남은 크레딧의 95 %를 돌려드립니다.',
      '미성년자가 법정대리인의 동의 없이 결제하면 취소할 수 있습니다.',
    ]);
    expect($('#plTopupBuy').disabled).toBe(true);
    click(document.querySelector('.pl-pack[data-amount="30000"]'));
    expect(
      document.querySelector('.pl-pack[data-amount="30000"]').getAttribute('aria-checked')
    ).toBe('true');
    $('#plTopupAgree').checked = true;
    $('#plTopupAgree').dispatchEvent(new window.Event('change'));
    expect($('#plTopupBuy').disabled).toBe(false);
    click($('#plTopupBuy'));
    await tick();
    expect(calls.find((c) => c.url === `${PAY}/credit-topups/checkout`).body).toEqual({
      amount_krw: 30000,
      agreed: true,
    });
    expect(window.TossPayments).toHaveBeenCalledWith('ck');
    const [method, args] = toss.requestPayment.mock.calls[0];
    expect(method).toBe('CARD');
    expect([args.amount, args.orderId, args.orderName]).toEqual([
      30000,
      'dadamtopup-x',
      'SEGAN 크레딧 320',
    ]);
    expect(args.successUrl.endsWith('/pay.html')).toBe(true);
    expect(args.failUrl.endsWith('/pay.html?result=fail&kind=topup')).toBe(true);
  });

  test('팩토리 직원 — 금액 · 단추 없이 「대표만」 안내, 내역은 보인다', async () => {
    await load({
      list: {
        status: 200,
        body: { success: true, data: { scope: 'company', can_buy: false, items: [PAID] } },
      },
    });
    expect($('#plPacks').hidden).toBe(true);
    expect($('#plTopupBuy').hidden).toBe(true);
    expect(text($('#plTopupMsg'))).toContain('팩토리 충전은 팩토리 대표만 할 수 있습니다');
    expect(document.querySelectorAll('#plTopupList li').length).toBe(1);
    expect(document.querySelector('#plTopupList .in-btn')).toBeNull();
  });

  test('내역 — 7일 안 · 미사용 줄에 「결제 취소」 → 화면 안에서 한 번 더 묻고 취소', async () => {
    const { calls } = await load();
    const li = document.querySelector('#plTopupList li');
    expect(text(li)).toContain('3만 원 · 320 크레딧');
    expect(text(li)).toContain('사용 중');
    expect(text(li)).toContain('2031. 12. 3.까지');
    click(li.querySelector('.in-btn'));
    expect(text(li.querySelector('.pl-tu-ask'))).toContain(
      '3만 원 결제를 취소합니다. 320 크레딧이 빠집니다.'
    );
    click(li.querySelector('.pl-tu-ask .in-btn'));
    await tick();
    expect(calls.find((c) => c.url === `${PAY}/credit-topups/cancel`).body).toEqual({
      id: PAID.id,
    });
    expect(text($('#plTopupMsg'))).toBe('결제를 취소했습니다.');
  });

  test('내역 — 7일 지난 · 일부 쓴 줄에 「환불 신청」 → 지금 기준 금액을 보이고 한 번 더 묻고 신청, 신청한 줄은 「신청함」', async () => {
    const used = {
      ...PAID,
      id: '22222222-2222-4222-8222-222222222222',
      remaining: 120,
      cancellable: false,
      refund_estimate_krw: 10125,
    };
    const asked = {
      ...used,
      id: '33333333-3333-4333-8333-333333333333',
      refund_requested_at: '2026-12-10T00:00:00Z',
    };
    const { calls } = await load({
      list: {
        status: 200,
        body: { success: true, data: { scope: 'personal', can_buy: true, items: [used, asked] } },
      },
    });
    const [li, li2] = document.querySelectorAll('#plTopupList li');
    expect(li.querySelector('.in-btn').textContent).toBe('환불 신청');
    expect(text(li2)).toContain('환불 신청함 — 본사가 확인한 뒤 돌려드립니다');
    expect(li2.querySelector('.in-btn')).toBeNull();
    click(li.querySelector('.in-btn'));
    expect(text(li.querySelector('.pl-tu-ask'))).toContain(
      '남은 120 크레딧의 환불을 신청합니다. 지금 기준으로 10,125원을 돌려받습니다'
    );
    click(li.querySelector('.pl-tu-ask .in-btn'));
    await tick();
    expect(calls.find((c) => c.url === `${PAY}/credit-topups/refund-request`).body).toEqual({
      id: used.id,
    });
    expect(text($('#plTopupMsg'))).toBe(
      '환불을 신청했습니다. 본사가 확인한 뒤 3영업일 안에 결제한 카드로 돌려드립니다.'
    );
  });

  test('화면에 금액 · 크레딧 숫자를 적어 두지 않는다 (서버 값만)', () => {
    const js = read('segan/plans.js');
    for (const n of ['30000', '50000', '100000', '1200', '0.95', '0.9'])
      expect(js).not.toContain(n);
    expect(read('segan/plans.html')).toContain(
      '<script src="https://js.tosspayments.com/v1/payment" defer></script>'
    );
  });
});
