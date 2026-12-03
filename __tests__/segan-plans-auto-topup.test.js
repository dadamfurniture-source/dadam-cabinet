/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect, __dirname, document, window, DOMParser, jest, history */
/**
 * 구독 화면의 자동충전 칸 (segan/plans.html · plans.js — 2026-12-03 충전 계획 6단계 · 약관 제7조의3,
 * payments-api GET · POST /credit-topups/auto · POST /credit-topups/auto/card).
 *
 *   - 충전 칸을 연 사람에게만, 서버가 설정을 주면 연다 (주지 않으면 숨긴 채)
 *   - 처음에는 꺼짐 · 기준과 금액은 미리 골라 두지 않는다 · 둘 다 고르고 카드가 있고 동의 칸을 켜야 「자동충전 켜기」
 *   - 고른 것이 바뀌면 동의 칸이 꺼진다 (다시 동의) · 끄기는 단추 한 번
 *   - 카드 등록은 토스 requestBillingAuth('CARD') — ?auto=card 로 돌아오면 카드 저장 · 주소창에서 지움
 *   - 팩토리 직원은 「대표만」 안내만
 *   - 기준 크레딧 · 한 달 상한 · 금액은 서버 값 (화면 파일에 적지 않는다)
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
const OFF = {
  scope: 'personal',
  can_set: true,
  customer_key: 'dadam-u1',
  client_key: 'ck',
  thresholds: [20, 40, 100],
  month_limit: 3,
  setting: null,
};
const SET = (over) => ({
  enabled: false,
  threshold: null,
  amount_krw: null,
  card_label: '카드 끝 1234',
  has_card: true,
  month_count: 0,
  month_limit: 3,
  last_charged_at: null,
  stopped_reason: null,
  ...over,
});

const tick = async (n = 12) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};

async function load(options = {}) {
  const opts = { auto: OFF, autoStatus: 200, search: '', ...options };
  const doc = new DOMParser().parseFromString(read('segan/plans.html'), 'text/html');
  document.body.innerHTML = doc.body.innerHTML;
  for (const a of [...document.body.attributes]) document.body.removeAttribute(a.name);
  for (const a of [...doc.body.attributes]) document.body.setAttribute(a.name, a.value);
  for (const k of ['SeganShell', 'SeganPlans', 'TossPayments']) delete window[k];
  history.replaceState(null, '', '/segan/plans.html' + opts.search);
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
      getSession: async () => ({
        data: { session: { access_token: 'tok-1', user: { id: 'u1' } } },
      }),
      onAuthStateChange: () => ({}),
    },
    from: () => chain,
    rpc: async () => ({ data: [{ topup: 0, topup_expires: null }], error: null }),
  };
  window.supabase = { createClient: () => client };
  const calls = [];
  let auto = opts.auto;
  window.fetch = jest.fn(async (url, init = {}) => {
    const u = String(url);
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url: u, method: init.method || 'GET', body });
    const ok = (b) => ({ ok: true, status: 200, json: async () => b });
    if (u === `${PAY}/plans`) return ok({ success: true, data: { plans: [] } });
    if (u === `${PAY}/credit-topups/packs`)
      return ok({ success: true, data: { packs: PACKS, open: true } });
    if (u === `${PAY}/credit-topups`)
      return ok({ success: true, data: { scope: 'personal', can_buy: true, items: [] } });
    if (u === `${PAY}/credit-topups/auto` && (init.method || 'GET') === 'GET')
      return {
        ok: opts.autoStatus < 400,
        status: opts.autoStatus,
        json: async () =>
          opts.autoStatus < 400 ? { success: true, data: auto } : { success: false },
      };
    if (u === `${PAY}/credit-topups/auto`) {
      auto = body.enabled
        ? {
            ...auto,
            setting: SET({ enabled: true, threshold: body.threshold, amount_krw: body.amount_krw }),
          }
        : { ...auto, setting: SET({ enabled: false }) };
      return ok({ success: true, data: auto });
    }
    if (u === `${PAY}/credit-topups/auto/card`) {
      auto = { ...auto, setting: SET() };
      return ok({ success: true, data: auto });
    }
    throw new Error('예상하지 못한 요청: ' + u);
  });
  const toss = { requestPayment: jest.fn(), requestBillingAuth: jest.fn(async () => undefined) };
  window.TossPayments = jest.fn(() => toss);
  (0, eval)(read('segan/shell.js'));
  (0, eval)(read('segan/plans.js'));
  await window.SeganShell.ready;
  await window.SeganPlans.ready;
  await window.SeganPlans.topupReady;
  const opened = await window.SeganPlans.autoReady;
  await tick();
  return { calls, toss, opened };
}
const $ = (sel) => document.querySelector(sel);
const text = (el) => el.textContent.replace(/\s+/g, ' ').trim();
const click = (el) => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
const opts = (id) => [...document.querySelectorAll(`#${id} .pl-auto-opt`)];
const agree = (on = true) => {
  $('#plAutoAgree').checked = on;
  $('#plAutoAgree').dispatchEvent(new window.Event('change'));
};

describe('구독 화면 — 자동충전 칸', () => {
  test('서버가 설정을 주지 않으면(배포 전 404) 칸은 숨긴 채 · 충전 칸은 그대로', async () => {
    const { opened } = await load({ autoStatus: 404 });
    expect(opened).toBe(false);
    expect($('#plAuto').hidden).toBe(true);
    expect($('#plTopup').hidden).toBe(false);
  });

  test('처음 — 꺼짐 · 카드 없음 · 기준 셋과 금액 넷(서버 값)은 하나도 골라 두지 않았다 · 켜기 단추는 막힘', async () => {
    const { opened } = await load();
    expect(opened).toBe(true);
    expect($('#plAuto').hidden).toBe(false);
    expect(text($('#plAutoState'))).toBe('자동충전 꺼짐.');
    expect(text($('#plAutoCard'))).toBe('등록한 카드 없음');
    expect(text($('#plAutoCardBtn'))).toBe('카드 등록');
    expect(opts('plAutoThresholds').map(text)).toEqual(['20', '40', '100']);
    expect(opts('plAutoAmounts').map(text)).toEqual(['1만 원', '3만 원', '5만 원', '10만 원']);
    expect(
      [...opts('plAutoThresholds'), ...opts('plAutoAmounts')].every(
        (b) => b.getAttribute('aria-checked') === 'false'
      )
    ).toBe(true);
    expect($('#plAutoAgree').checked).toBe(false);
    expect($('#plAutoOn').disabled).toBe(true);
    expect($('#plAutoOff').hidden).toBe(true);
    expect(text($('#plAutoTerms'))).toBe('자동충전에 쓸 카드를 먼저 등록해 주세요.');
  });

  test('카드 등록 — 토스 카드 등록창(CARD · 고객 키 · 돌아올 곳 ?auto=card), 돌아오면 카드 저장 · 주소창에서 지움', async () => {
    const first = await load();
    click($('#plAutoCardBtn'));
    await tick();
    expect(window.TossPayments).toHaveBeenCalledWith('ck');
    const [method, args] = first.toss.requestBillingAuth.mock.calls[0];
    expect(method).toBe('CARD');
    expect(args.customerKey).toBe('dadam-u1');
    expect(args.successUrl).toMatch(/\/segan\/plans\.html\?auto=card$/);
    expect(args.failUrl).toMatch(/\/segan\/plans\.html\?auto=cardfail$/);

    const back = await load({ search: '?auto=card&customerKey=dadam-u1&authKey=ak_9' });
    const card = back.calls.find((c) => c.url === `${PAY}/credit-topups/auto/card`);
    expect(card.body).toEqual({ auth_key: 'ak_9', customer_key: 'dadam-u1' });
    expect(window.location.search).toBe('');
    expect(window.location.hash).toBe('#topup');
    expect(text($('#plAutoMsg'))).toBe('카드를 등록했습니다.');
    expect(text($('#plAutoCard'))).toBe('카드 끝 1234');
    expect(text($('#plAutoCardBtn'))).toBe('카드 바꾸기');
  });

  test('켜기 — 기준 · 금액을 고르면 승인 초안 글, 동의 칸을 켜야 눌린다 → { enabled, threshold, amount_krw, agreed }', async () => {
    const { calls } = await load({ auto: { ...OFF, setting: SET() } });
    click(opts('plAutoThresholds')[1]);
    expect($('#plAutoOn').disabled).toBe(true);
    click(opts('plAutoAmounts')[1]);
    expect(text($('#plAutoTerms'))).toBe(
      '크레딧이 40 아래로 내려가면 3만 원을 등록한 카드(카드 끝 1234)로 결제합니다. 한 달에 3번까지 결제되고, 결제할 때마다 알림을 보냅니다. 구독 관리에서 언제든 끌 수 있습니다.'
    );
    expect($('#plAutoOn').disabled).toBe(true);
    agree();
    expect($('#plAutoOn').disabled).toBe(false);
    // 고른 것이 바뀌면 다시 동의
    click(opts('plAutoAmounts')[0]);
    expect($('#plAutoAgree').checked).toBe(false);
    expect($('#plAutoOn').disabled).toBe(true);
    click(opts('plAutoAmounts')[1]);
    agree();
    click($('#plAutoOn'));
    await tick();
    const save = calls.find((c) => c.url === `${PAY}/credit-topups/auto` && c.method === 'POST');
    expect(save.body).toEqual({ enabled: true, threshold: 40, amount_krw: 30000, agreed: true });
    expect(text($('#plAutoMsg'))).toBe('자동충전을 켰습니다.');
    expect(text($('#plAutoState'))).toBe(
      '자동충전 켜짐 — 크레딧이 40 아래로 내려가면 3만 원을 등록한 카드(카드 끝 1234)로 결제합니다. 이번 달 0 / 3번.'
    );
    // 켠 뒤에도 기준 · 금액은 다시 골라 두지 않는다 · 끄기 단추
    expect(opts('plAutoThresholds').every((b) => b.getAttribute('aria-checked') === 'false')).toBe(
      true
    );
    expect(text($('#plAutoOn'))).toBe('바꾼 내용으로 저장');
    expect($('#plAutoOff').hidden).toBe(false);
  });

  test('켜 둔 상태 — 이번 달 상한에 닿았으면 알리고, 끄기는 단추 한 번 → { enabled: false }', async () => {
    const { calls } = await load({
      auto: {
        ...OFF,
        setting: SET({
          enabled: true,
          threshold: 100,
          amount_krw: 100000,
          month_count: 3,
          stopped_reason: 'limit',
        }),
      },
    });
    expect(text($('#plAutoState'))).toBe(
      '자동충전 켜짐 — 크레딧이 100 아래로 내려가면 10만 원을 등록한 카드(카드 끝 1234)로 결제합니다. 이번 달 3 / 3번. 이번 달 상한에 닿아 다음 달부터 다시 충전합니다.'
    );
    click($('#plAutoOff'));
    await tick();
    const off = calls.find((c) => c.url === `${PAY}/credit-topups/auto` && c.method === 'POST');
    expect(off.body).toEqual({ enabled: false });
    expect(text($('#plAutoMsg'))).toBe('자동충전을 껐습니다.');
    expect(text($('#plAutoState'))).toBe('자동충전 꺼짐.');
    expect($('#plAutoOff').hidden).toBe(true);
  });

  test('결제 실패로 꺼졌으면 까닭을 보인다', async () => {
    await load({ auto: { ...OFF, setting: SET({ stopped_reason: 'failed' }) } });
    expect(text($('#plAutoState'))).toBe(
      '자동충전 꺼짐. 자동충전 결제에 실패해 자동충전을 껐습니다. 카드를 확인해 주세요.'
    );
  });

  test('팩토리 직원 — 「대표만」 안내만, 고르는 칸 없음', async () => {
    await load({ auto: { scope: 'company', can_set: false, setting: null } });
    expect(text($('#plAutoState'))).toBe('팩토리 자동충전은 팩토리 대표만 설정할 수 있습니다.');
    expect($('#plAutoSet').hidden).toBe(true);
  });

  test('화면 파일에 기준 크레딧 · 상한 숫자를 적어 두지 않는다 (서버 값만)', () => {
    const js = read('segan/plans.js');
    expect(js).not.toMatch(/\b(20|40|100)\s*[,\]]/);
    expect(js).not.toMatch(/month_limit\s*\|\|\s*\d/);
  });
});
