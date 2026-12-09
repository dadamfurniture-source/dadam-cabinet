/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect, afterEach, __dirname, document, window, navigator, DOMParser, sessionStorage, jest, setTimeout, Element */
/**
 * SEGAN 「내 정보」 업체 칸 (segan/partner.js + segan/me.html #partner)
 *
 *   데이터  account-api GET /partner/me · payments-api GET /plans (금액) · credit_plans (월 크레딧)
 *           · RPC my_credit_wallet (업체 통장) — 금액 · 크레딧을 적어 두지 않는다
 *   감춤    /partner/me 를 못 읽으면(404 · 오류 · 주소 없음) · 본사 구성원이면 칸째 감춘다
 *   화면    a 팩토리로 시작하기(Manager · Expert · Agent — 셋 다 결제하고 바로, 2026-12-04) / e 업체 있음
 *           (Expert · Agent 대표: 「회사 등록 요청」 → 본사 연락 · 미팅 · 평가, kind register)
 *   결제    billing.html(결제 관리)과 같은 토스 requestBillingAuth → billing-success.html?plan=…,
 *           떠나기 전 sessionStorage partnerSignup = { plan, company?, returnTo: '/segan/me.html#partner' }
 *   주소    me.html#partner 로 오면 업체 칸으로 내려간다, ?failed=1 이면 안내
 *   대표 넘기기  구성원 줄 「대표 넘기기」 → 가운데 창 확인 → POST /partner/members/:id/owner (2026-12-09)
 *   첫 달 무료  account-api GET /partner/cert · POST /partner/cert(사진) · /partner/cert/confirm — 업체가 없는 사람의 화면
 *           맨 위 사업자등록증 칸. 확인되면 결제 칸이 「오늘 0원 · 첫 결제일 · 금액」으로 바뀌고 partnerSignup 에 trial: true
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

// 페이지를 여러 번 여는 시험(창 닫기 · 사진 올리기 · 무료 거절)은 바쁜 기계에서 5초를 넘긴다 — 한 시험 30초까지
jest.setTimeout(30000);
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const AuthRedirect = require('../js/auth-redirect.js');

const SESSION = { access_token: 'tok-1', user: { id: 'user-1', email: 'owner@example.com' } };
const PAY = 'https://pay.example.workers.dev';
const WORK = 'https://work.example.workers.dev';
const ACC = 'https://acc.example.workers.dev';
const ORIGIN = 'http://localhost';
const CO = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const U3 = '33333333-3333-4333-8333-333333333333';
const INV1 = '44444444-4444-4444-8444-444444444444';
const INV2 = '55555555-5555-4555-8555-555555555555';
const TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcd';

const PLANS = {
  success: true,
  data: {
    client_key: 'test_ck_1',
    plans: [
      { id: 'manager', name: 'Manager', price_krw: 99000, order_name: 'm' },
      { id: 'expert', name: 'Expert', price_krw: 199000, order_name: 'x' },
      { id: 'agent', name: 'Agent', price_krw: 299000, order_name: 'y' },
    ],
  },
};
const CREDIT_PLANS = [
  { tier: 'standard', monthly_credits: 100 },
  { tier: 'manager', monthly_credits: 500 },
  { tier: 'expert', monthly_credits: 1000 },
  { tier: 'agent', monthly_credits: 3000 },
];

const ok = (data, status = 200) => ({ ok: true, status, body: { success: true, data } });
const fail = (status, code, error, extra = {}) => ({
  ok: false,
  status,
  body: { success: false, code, error, ...extra },
});
const meData = (extra = {}) => ({
  company: null,
  application: null,
  members: [],
  invites: [],
  ...extra,
});
const app = (extra = {}) => ({
  id: '66666666-6666-4666-8666-666666666666',
  kind: 'new',
  status: 'applied',
  company_name: '다담 협력 주방',
  sido: '대구광역시',
  gugun: '북구',
  meeting_at: null,
  decided_at: null,
  used_at: null,
  created_at: '2026-10-20T03:00:00Z',
  ...extra,
});
const company = (extra = {}) => ({
  id: CO,
  name: '다담 협력 주방',
  plan: 'agent',
  next_plan: null,
  status: 'active',
  sido: '대구광역시',
  gugun: '북구',
  role: 'owner',
  created_at: '2026-10-01T00:00:00Z',
  ...extra,
});
const MEMBERS = [
  {
    user_id: 'user-1',
    name: '김대표',
    email: 'owner@example.com',
    role: 'owner',
    status: 'active',
    joined_at: '2026-10-01T00:00:00Z',
  },
  {
    user_id: U2,
    name: '이실장',
    email: 'manager@example.com',
    role: 'manager',
    status: 'active',
    joined_at: '2026-10-05T00:00:00Z',
  },
  {
    user_id: U3,
    name: '박직원',
    email: 'staff@example.com',
    role: 'staff',
    status: 'removed',
    joined_at: '2026-10-06T00:00:00Z',
  },
];
const INVITES = [
  {
    id: INV1,
    role: 'staff',
    created_at: '2026-10-27T00:00:00Z',
    expires_at: '2099-11-04T15:30:00Z',
    accepted_at: null,
    revoked_at: null,
  },
  // 쓴 것 · 취소한 것 · 만료된 것은 보이지 않는다
  {
    id: INV2,
    role: 'manager',
    created_at: '2026-10-01T00:00:00Z',
    expires_at: '2099-10-08T00:00:00Z',
    accepted_at: '2026-10-02T00:00:00Z',
    revoked_at: null,
  },
  {
    id: '77777777-7777-4777-8777-777777777777',
    role: 'manager',
    created_at: '2026-10-01T00:00:00Z',
    expires_at: '2099-10-08T00:00:00Z',
    accepted_at: null,
    revoked_at: '2026-10-03T00:00:00Z',
  },
  {
    id: '88888888-8888-4888-8888-888888888888',
    role: 'staff',
    created_at: '2020-10-01T00:00:00Z',
    expires_at: '2020-10-08T00:00:00Z',
    accepted_at: null,
    revoked_at: null,
  },
];
const companyWallet = (extra = {}) => [
  {
    scope: 'company',
    company_id: CO,
    plan: 'agent',
    balance: 2400,
    monthly: 3000,
    period_end: '2026-11-20T00:00:00Z',
    usable: true,
    ...extra,
  },
];

/**
 * me.html 을 올린다. opts.partner: GET /partner/me 응답 (목록이면 차례로, 마지막을 되풀이)
 * opts.posts: { 'POST 경로': 응답 }
 */
async function load(options = {}) {
  const opts = {
    session: SESSION,
    url: '/segan/me.html',
    accountUrl: ACC,
    partner: fail(404, 'not_found', 'Not found'),
    plans: { ok: true, status: 200, body: PLANS },
    credits: CREDIT_PLANS,
    wallet: [
      {
        scope: 'personal',
        company_id: null,
        plan: 'standard',
        balance: 100,
        monthly: 100,
        period_end: null,
        usable: true,
      },
    ],
    posts: {},
    cert: fail(404, 'not_found', 'Not found'), // GET /partner/cert — 기본은 서버 준비 전(칸 없음)
    toss: undefined, // requestBillingAuth: 함수면 그 결과, Error 면 던짐 (기본: 끝나지 않는 약속 — 페이지를 떠난 셈)
    noToss: false,
    signup: undefined,
    ...options,
  };
  window.history.replaceState(null, '', opts.url);
  const doc = new DOMParser().parseFromString(read('segan/me.html'), 'text/html');
  document.body.innerHTML = doc.body.innerHTML;
  for (const a of [...document.body.attributes]) document.body.removeAttribute(a.name);
  for (const a of [...doc.body.attributes]) document.body.setAttribute(a.name, a.value);
  sessionStorage.clear();
  if (opts.signup !== undefined) sessionStorage.setItem('partnerSignup', opts.signup);
  for (const k of [
    'AdminAccess',
    'DetailDesignAccess',
    'DadamMyPageWork',
    'SeganShell',
    'SeganMake',
    'SeganMe',
    'SeganPartner',
    'SeganRegions',
    'TossPayments',
  ])
    delete window[k];
  window.DADAM_CONFIG = {
    supabase: { url: 'https://example.supabase.co', anonKey: 'anon' },
    workflowApi: { url: WORK },
    paymentsApi: { url: PAY },
    accountApi: { url: opts.accountUrl },
  };
  const calls = { fetch: [], rpc: [], tables: [], toss: [] };
  window.supabase = {
    createClient: () => ({
      auth: { getSession: async () => ({ data: { session: opts.session } }) },
      rpc: async (name) => {
        calls.rpc.push(name);
        if (name === 'my_credit_wallet') return { data: opts.wallet, error: null };
        return { data: false, error: null };
      },
      from: (table) => {
        calls.tables.push(table);
        const out = () => {
          if (table === 'credit_plans') return { data: opts.credits, error: null };
          if (table === 'credit_costs') return { data: { credits: 20 }, error: null };
          if (table === 'profiles') return { data: { tier: 'agent' }, error: null };
          if (table === 'consultations') return { data: [], error: null };
          return { data: null, error: null };
        };
        const chain = {
          select: () => chain,
          eq: () => chain,
          order: () => chain,
          limit: () => chain,
          maybeSingle: async () => out(),
          then: (resolve) => resolve(out()),
        };
        return chain;
      },
    }),
  };
  let meCalls = 0;
  window.fetch = jest.fn(async (url, init = {}) => {
    const method = init.method || 'GET';
    calls.fetch.push({
      url,
      method,
      auth: (init.headers || {}).Authorization,
      type: (init.headers || {})['Content-Type'],
      // 사진 바이트(Blob)는 그대로 둔다
      body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body,
    });
    const reply = (r) => {
      if (r instanceof Error) throw r;
      return { ok: r.ok, status: r.status, json: async () => r.body };
    };
    if (url === PAY + '/subscription')
      return reply(
        opts.subscription ||
          ok({ plan: 'agent', status: 'active', next_charge_at: '2026-11-20T00:00:00Z' })
      );
    if (url === PAY + '/plans') return reply(opts.plans);
    if (url === WORK + '/me/projects') return reply(fail(404, 'not_found', 'x'));
    if (url === ACC + '/partner/cert' && method === 'GET') return reply(opts.cert);
    if (url === ACC + '/partner/me' && method === 'GET') {
      const list = Array.isArray(opts.partner) ? opts.partner : [opts.partner];
      return reply(list[Math.min(meCalls++, list.length - 1)]);
    }
    if (url.startsWith(ACC + '/') && method === 'POST') {
      const p = url.slice(ACC.length);
      return reply(opts.posts[p] || ok({}));
    }
    return reply(ok({ ready: true, worker: null })); // /work/me
  });
  if (!opts.noToss) {
    window.TossPayments = jest.fn((key) => ({
      requestBillingAuth: jest.fn((method, params) => {
        calls.toss.push({ key, method, params, signup: sessionStorage.getItem('partnerSignup') });
        if (opts.toss instanceof Error) throw opts.toss;
        if (typeof opts.toss === 'function') return opts.toss();
        return new Promise(() => {});
      }),
    }));
  }
  Element.prototype.scrollIntoView = jest.fn();
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: jest.fn(async () => {}) },
  });
  for (const src of [...doc.querySelectorAll('script[src]')].map((s) => s.getAttribute('src'))) {
    if (!src.startsWith('../js/') || src.startsWith('../js/config.js')) continue;
    (0, eval)(read(src.slice(3).split('?')[0]));
  }
  for (const f of [
    'segan/regions.js',
    'segan/partner.js',
    'segan/shell.js',
    'segan/make.js',
    'segan/me.js',
  ])
    (0, eval)(read(f));
  await window.SeganShell.ready;
  await window.SeganMe.ready;
  return calls;
}

const $ = (id) => document.getElementById(id);
const section = () => $('partner');
const root = () => $('mePartner');
const flush = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
};
const buttons = () =>
  [...root().querySelectorAll('button, a.mk-btn, a.sg-row')].map((b) => b.textContent);
const press = async (label) => {
  const b = [...root().querySelectorAll('button')].find((x) => x.textContent === label);
  expect([label, !!b]).toEqual([label, true]);
  b.click();
  await flush();
};
/** 시작 카드(등급) 안의 단추 */
const pressCard = async (plan) => {
  const b = root().querySelector(`.me-pt-card[data-plan="${plan}"] button`);
  expect([plan, !!b]).toEqual([plan, true]);
  b.click();
  await flush();
};
const facts = (scope = root()) =>
  Object.fromEntries(
    [...scope.querySelectorAll('.me-facts div')].map((d) => [
      d.querySelector('dt').textContent,
      d.querySelector('dd').textContent,
    ])
  );
const steps = (scope = root()) =>
  [...scope.querySelectorAll('.me-steps li')].map((s) => ({
    label: s.textContent,
    done: s.classList.contains('me-step--done'),
    now: s.getAttribute('aria-current') === 'step',
  }));
const posts = (calls) => calls.fetch.filter((f) => f.method === 'POST');
const meGets = (calls) => calls.fetch.filter((f) => f.url === ACC + '/partner/me');
const formOf = (kind) => root().querySelector(`[data-form="${kind}"]`);
const fill = (form, values) => {
  for (const [name, v] of Object.entries(values)) {
    const el = form.querySelector(`[name="${name}"]`);
    el.value = v;
    el.dispatchEvent(new window.Event('change', { bubbles: true }));
  }
};
const submit = async (form) => {
  form.querySelector('button[type="submit"]').click();
  await flush();
};
const formError = (form) => form.querySelector('[data-err]');

afterEach(() => jest.restoreAllMocks());

describe('칸 자리 · 감춤', () => {
  test('me.html — 내 프로젝트 · 내 A/S 접수 바로 아래 id="partner" 칸, 처음엔 감춰 둔다', () => {
    const doc = new DOMParser().parseFromString(read('segan/me.html'), 'text/html');
    const sec = doc.getElementById('partner');
    expect(sec).not.toBeNull();
    expect(sec.hasAttribute('hidden')).toBe(true);
    expect(sec.previousElementSibling.id).toBe('meAsSection');
    expect(sec.previousElementSibling.previousElementSibling.id).toBe('meProjectSection');
    expect(sec.querySelector('h2').textContent).toBe('내 팩토리'); // 기본 정보 › 내 팩토리
    // 토스 결제창 · 지역 목록 · 업체 칸 스크립트를 싣는다 (billing.html 과 같은 토스 주소)
    const srcs = [...doc.querySelectorAll('script[src]')].map((s) => s.getAttribute('src'));
    const toss = read('billing.html').match(
      /<script src="(https:\/\/js\.tosspayments\.com[^"]+)"/
    )[1];
    expect(srcs).toContain(toss);
    expect(srcs.some((s) => /^regions\.js\?v=/.test(s))).toBe(true);
    expect(srcs.some((s) => /^partner\.js\?v=/.test(s))).toBe(true);
  });

  test.each([
    ['404 (아직 배포 전)', {}],
    ['500', { partner: fail(500, 'error', '오류') }],
    ['네트워크 실패', { partner: new TypeError('Failed to fetch') }],
    ['success 아님', { partner: { ok: true, status: 200, body: { success: false } } }],
    ['data 없음', { partner: { ok: true, status: 200, body: { success: true } } }],
    ['data 가 목록', { partner: ok([]) }],
    ['본사 구성원', { partner: ok(meData({ hq_member: true })) }],
    ['다담 본사 구성원', { partner: ok(meData({ platform_member: true })) }],
  ])('못 읽으면 · 본사 구성원이면 칸째 감춘다 — %s', async (_name, extra) => {
    await load(extra);
    expect(section().hidden).toBe(true);
    expect(root().textContent).toBe('');
    // 다른 칸은 그대로 채워진다
    expect($('meSub').textContent).toBe('이용 중 · 다음 결제 2026.11.20');
  });

  test('account-api 주소가 없으면 묻지도 않는다', async () => {
    const calls = await load({ accountUrl: '' });
    expect(section().hidden).toBe(true);
    expect(calls.fetch.some((f) => /\/partner\//.test(f.url))).toBe(false);
  });

  test('본사 구성원이면 금액 · 크레딧도 읽지 않는다', async () => {
    const calls = await load({ partner: ok(meData({ hq_member: true })) });
    expect(calls.fetch.some((f) => f.url === PAY + '/plans')).toBe(false);
  });

  test('로그인 없으면 아무것도 읽지 않고, #partner 로 왔으면 로그인 뒤 같은 곳으로', async () => {
    const calls = await load({ session: null, url: '/segan/me.html#partner' });
    expect(calls.fetch).toEqual([]);
    expect(section().hidden).toBe(true);
    const href = document
      .querySelector('[data-auth-view="signed-out"] a.sg-btn')
      .getAttribute('href');
    expect(href).toBe('../login.html?redirect=' + encodeURIComponent('segan/me.html#partner'));
    const url = new URL(href, `${ORIGIN}/segan/me.html`);
    expect(AuthRedirect.fromSearch(url.search)).toBe('segan/me.html#partner');

    await load({ session: null });
    expect(
      document.querySelector('[data-auth-view="signed-out"] a.sg-btn').getAttribute('href')
    ).toBe('../login.html?redirect=' + encodeURIComponent('segan/me.html'));
  });

  test('본인 토큰으로 GET /partner/me', async () => {
    const calls = await load({ partner: ok(meData()) });
    expect(meGets(calls)).toEqual([
      { url: ACC + '/partner/me', method: 'GET', auth: 'Bearer tok-1', body: undefined },
    ]);
    expect(section().hidden).toBe(false);
  });
});

describe('a. 팩토리로 시작하기 — 카드 셋', () => {
  test('Manager · Expert · Agent — 월 금액은 /plans, 월 크레딧은 credit_plans, 시작 방법', async () => {
    const calls = await load({ partner: ok(meData()) });
    const cards = [...root().querySelectorAll('.me-pt-card')].map((c) => ({
      plan: c.getAttribute('data-plan'),
      name: c.querySelector('.me-pt-name').textContent,
      info: c.querySelector('.me-pt-info').textContent,
      how: c.querySelector('.me-pt-how').textContent,
      btn: c.querySelector('button').textContent,
    }));
    expect(cards).toEqual([
      {
        plan: 'manager',
        name: 'Manager',
        info: '월 99,000원 · 크레딧 월 500',
        how: '결제하면 바로 시작',
        btn: '결제하고 시작',
      },
      {
        plan: 'expert',
        name: 'Expert',
        info: '월 199,000원 · 크레딧 월 1,000',
        how: '결제하면 바로 시작',
        btn: '결제하고 시작',
      },
      {
        plan: 'agent',
        name: 'Agent',
        info: '월 299,000원 · 크레딧 월 3,000',
        how: '결제하면 바로 시작',
        btn: '결제하고 시작',
      },
    ]);
    expect(calls.tables).toContain('credit_plans');
    expect(calls.fetch.find((f) => f.url === PAY + '/plans').auth).toBeUndefined(); // 공개 주소
  });

  test('등급 비교 — 앱 안 구독 화면(segan/plans.html)으로', async () => {
    await load({ partner: ok(meData()) });
    const links = [...root().querySelectorAll('a.mk-link')];
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['등급별 도구 · 금액 비교', 'plans.html'],
    ]);
    expect(fs.existsSync(path.join(ROOT, 'segan', 'plans.html'))).toBe(true);
    // 구독 화면의 가입 단추는 이 칸으로 온다 (돌아오는 길)
    expect(read('segan/plans.html')).toContain('href="me.html#partner" data-signup="manager"');
  });

  test('금액 · 크레딧을 적어 두지 않는다 — 서버 값이 바뀌면 화면도 바뀐다', async () => {
    await load({
      partner: ok(meData()),
      plans: ok({
        client_key: 'k',
        plans: [
          { id: 'manager', price_krw: 77000 },
          { id: 'expert', price_krw: 123000 },
          { id: 'agent', price_krw: 456000 },
        ],
      }),
      credits: [
        { tier: 'manager', monthly_credits: 700 },
        { tier: 'expert', monthly_credits: 1500 },
        { tier: 'agent', monthly_credits: 4500 },
      ],
    });
    expect([...root().querySelectorAll('.me-pt-info')].map((x) => x.textContent)).toEqual([
      '월 77,000원 · 크레딧 월 700',
      '월 123,000원 · 크레딧 월 1,500',
      '월 456,000원 · 크레딧 월 4,500',
    ]);
    const src = read('segan/partner.js');
    expect(src).not.toMatch(/99,?000|199,?000|299,?000|[^\d]1,000[^\d]|3,000|[^\d]500[^\d]/);
  });

  test('금액을 못 읽으면 금액만 빠진다', async () => {
    await load({ partner: ok(meData()), plans: fail(500, 'x', 'x') });
    expect([...root().querySelectorAll('.me-pt-info')].map((x) => x.textContent)).toEqual([
      '크레딧 월 500',
      '크레딧 월 1,000',
      '크레딧 월 3,000',
    ]);
  });

  test('옛 신청이 남은 사람(열림 · 미팅 · 승인 · 보류 · 거둠 · 업그레이드)도 시작 카드 — 기다리는 화면이 없다', async () => {
    for (const a of [
      app(),
      app({ status: 'meeting', meeting_at: '2026-11-05T05:00:00Z' }),
      app({ status: 'approved' }),
      app({ status: 'held' }),
      app({ status: 'withdrawn' }),
      app({ status: 'approved', used_at: '2026-10-21T00:00:00Z' }),
      app({ kind: 'upgrade', status: 'approved', used_at: '2026-10-21T00:00:00Z' }),
    ]) {
      await load({ partner: ok(meData({ application: a })) });
      expect(root().querySelectorAll('.me-pt-card')).toHaveLength(3);
      expect(root().querySelector('[data-view="pending"]')).toBeNull();
      expect(root().querySelector('.me-steps')).toBeNull();
    }
  });

});

describe.each([
  ['manager', 'Manager'],
  ['expert', 'Expert'],
  ['agent', 'Agent'],
])('%s — 팩토리 이름 · 지역 → 토스 카드 등록', (plan, label) => {
  const open = async (extra = {}) => {
    const calls = await load({ partner: ok(meData()), ...extra });
    await pressCard(plan);
    return calls;
  };

  test('입력 칸 — 팩토리 이름 · 시·도(signup.html 과 같은 목록) · 시·군·구(시·도 고른 뒤)', async () => {
    await open();
    const form = formOf(plan);
    expect(form).not.toBeNull();
    expect(form.querySelector('.me-pt-title').textContent).toBe(`${label} 로 시작하기`);
    // 열린 카드 단추만 「닫힘」 모양 (다른 등급 양식은 없다)
    expect(root().querySelectorAll('.me-pt-form')).toHaveLength(1);
    const sido = form.querySelector('select[name="sido"]');
    const gugun = form.querySelector('select[name="gugun"]');
    expect([...sido.options].slice(1).map((o) => o.value)).toEqual(
      Object.keys(window.SeganRegions)
    );
    expect(gugun.disabled).toBe(true);
    fill(form, { sido: '대구광역시' });
    expect(gugun.disabled).toBe(false);
    expect([...gugun.options].slice(1).map((o) => o.value)).toEqual(
      window.SeganRegions['대구광역시']
    );
    // 다시 누르면 닫힌다
    await pressCard(plan);
    expect(formOf(plan)).toBeNull();
  });

  test.each([
    [{}, '팩토리 이름을 적어 주세요.', 'name'],
    [{ name: '   ' }, '팩토리 이름을 적어 주세요.', 'name'],
    [{ name: '다담 협력' }, '시·도와 시·군·구를 골라 주세요.', 'sido'],
    [{ name: '다담 협력', sido: '대구광역시' }, '시·도와 시·군·구를 골라 주세요.', 'gugun'],
  ])('빠진 칸 %j → 안내, 결제창을 열지 않는다', async (values, msg, field) => {
    const calls = await open();
    const form = formOf(plan);
    fill(form, values);
    await submit(form);
    expect(formError(form).hidden).toBe(false);
    expect(formError(form).textContent).toBe(msg);
    expect(form.querySelector(`[name="${field}"]`).getAttribute('aria-invalid')).toBe('true');
    expect(calls.toss).toEqual([]);
    expect(sessionStorage.getItem('partnerSignup')).toBeNull();
  });

  test('다 적으면 partnerSignup 을 두고 billing.html 과 같은 토스 카드 등록', async () => {
    const calls = await open();
    const form = formOf(plan);
    fill(form, { name: '  다담 협력 주방 ', sido: '대구광역시', gugun: '북구' });
    await submit(form);
    expect(calls.toss).toHaveLength(1);
    const t = calls.toss[0];
    expect(t.key).toBe('test_ck_1');
    expect(t.method).toBe('CARD');
    expect(t.params).toEqual({
      customerKey: 'dadam-user-1',
      successUrl: `${ORIGIN}/billing-success.html?plan=${plan}`,
      failUrl: `${ORIGIN}/segan/me.html?failed=1`,
    });
    // 결제창을 열기 전에 이미 담겨 있다
    expect(JSON.parse(t.signup)).toEqual({
      plan,
      company: { name: '다담 협력 주방', sido: '대구광역시', gugun: '북구' },
      returnTo: '/segan/me.html#partner', // billing-success.html 의 「돌아가기」
    });
    expect(JSON.parse(sessionStorage.getItem('partnerSignup'))).toEqual(JSON.parse(t.signup));
    // billing.html(결제 관리)의 customerKey · successUrl 모양과 같다
    const billing = read('billing.html');
    expect(billing).toContain("customerKey: 'dadam-' + session.user.id");
    expect(billing).toContain("'/billing-success.html?plan=' + encodeURIComponent(");
    // 서버에는 아무것도 보내지 않았다 (업체는 결제 뒤 결제 서버가 만든다)
    expect(posts(calls)).toEqual([]);
  });

  test('창을 닫으면(USER_CANCEL) 조용히 지운다, 못 열면 지우고 안내', async () => {
    await open({
      toss: () => Promise.reject(Object.assign(new Error('취소'), { code: 'USER_CANCEL' })),
    });
    let form = formOf(plan);
    fill(form, { name: '다담', sido: '대구광역시', gugun: '북구' });
    await submit(form);
    expect(sessionStorage.getItem('partnerSignup')).toBeNull();
    expect(formError(form).hidden).toBe(true);

    await open({
      toss: () => Promise.reject(Object.assign(new Error('잘못된 키'), { code: 'X' })),
    });
    form = formOf(plan);
    fill(form, { name: '다담', sido: '대구광역시', gugun: '북구' });
    await submit(form);
    expect(sessionStorage.getItem('partnerSignup')).toBeNull();
    expect(formError(form).textContent).toBe('결제창을 열지 못했습니다. 잘못된 키');

    await open({ toss: new Error('던짐') });
    form = formOf(plan);
    fill(form, { name: '다담', sido: '대구광역시', gugun: '북구' });
    await submit(form);
    expect(sessionStorage.getItem('partnerSignup')).toBeNull();
    expect(formError(form).textContent).toBe('결제창을 열지 못했습니다. 던짐');
  });

  test.each([
    ['client_key 없음', { plans: ok({ client_key: '', plans: [] }) }],
    ['토스 모듈 없음', { noToss: true }],
  ])('%s — 결제 모듈 안내, partnerSignup 을 두지 않는다', async (_name, extra) => {
    await open(extra);
    const form = formOf(plan);
    fill(form, { name: '다담', sido: '대구광역시', gugun: '북구' });
    await submit(form);
    expect(formError(form).textContent).toBe(
      '결제 모듈을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.'
    );
    expect(sessionStorage.getItem('partnerSignup')).toBeNull();
  });
});

describe('e. 업체 있음', () => {
  const owner = (extra = {}, data = {}) =>
    ok(meData({ company: company(extra), members: MEMBERS, invites: INVITES, ...data }));

  test('대표 — 팩토리 이름 · 등급 · 상태 · 내 역할 · 크레딧(업체 통장)', async () => {
    await load({ partner: owner(), wallet: companyWallet() });
    const box = root().querySelector('[data-view="company"]');
    expect(facts(box)).toEqual({
      '팩토리 이름': '다담 협력 주방',
      주소: '대구광역시 북구',
      등급: 'Agent',
      상태: '이용 중',
      '내 역할': '대표',
      크레딧: '2,400 크레딧 · 월 3,000',
    });
    expect(root().querySelector('.me-pt-warn')).toBeNull();
    const billing = [...root().querySelectorAll('a.sg-row')].find(
      (a) => a.textContent === '결제 관리'
    );
    expect(billing.getAttribute('href')).toBe('billing.html');
    expect(fs.existsSync(path.join(ROOT, 'segan', 'billing.html'))).toBe(true);
  });

  test('다음 결제일부터 바뀌는 등급', async () => {
    await load({ partner: owner({ next_plan: 'expert' }) });
    expect(facts(root().querySelector('[data-view="company"]'))['등급']).toBe(
      'Agent · 다음 결제일부터 Expert'
    );
    await load({ partner: owner({ next_plan: 'manager' }) });
    expect(facts(root().querySelector('[data-view="company"]'))['등급']).toBe(
      'Agent · 다음 결제일부터 Manager'
    );
  });

  test('등급 Manager 와 직책 실장은 다른 이름 — company.plan manager · company.role manager', async () => {
    await load({ partner: owner({ plan: 'manager' }), wallet: companyWallet() });
    const box = root().querySelector('[data-view="company"]');
    expect(facts(box)['등급']).toBe('Manager');
    expect(facts(box)['내 역할']).toBe('대표');
    // Manager · Expert 는 인력 도구(직원 · 초대)가 없다 — 인력 관리는 Agent (2026-11-09)
    expect(root().querySelector('.me-pt-staff')).toBeNull();
    // 구성원이 남아 있으면 대표를 넘길 줄만 보인다 (2026-12-09 대표 넘기기 — 내보내기 · 초대는 없다)
    const left = [...root().querySelectorAll('[data-member]')];
    expect(left.every((li) => li.closest('[data-handoff]'))).toBe(true);
    expect(left.flatMap((li) => [...li.querySelectorAll('button')].map((b) => b.textContent))).toEqual([
      '대표 넘기기',
    ]);
    await load({ partner: owner({ plan: 'expert' }) });
    expect(root().querySelector('.me-pt-staff')).toBeNull();
    // 구성원의 직책 manager 는 「실장」 (Agent 업체의 직원 칸)
    await load({ partner: owner() });
    const row = root().querySelector(`.me-pt-staff [data-member="${U2}"] .me-badge`);
    expect(row.textContent).toBe('실장 · 활동 중');

    await load({ partner: ok(meData({ company: company({ plan: 'manager', role: 'manager' }) })) });
    expect(facts()).toEqual({
      '영업 공간 이름': '다담 협력 주방',
      주소: '대구광역시 북구',
      '내 역할': '실장',
    });
  });

  test('주소 바꾸기 (2026-12-08 — 영업 공간도) — 대표 · 이용 중에만, 지금 값을 고른 채로 열고 POST /partner/company/region', async () => {
    const calls = await load({
      partner: [
        owner({ plan: 'manager', sido: null, gugun: null }),
        owner({ plan: 'manager', sido: '서울특별시', gugun: '강남구' }),
      ],
      posts: { '/partner/company/region': ok({ company: company({ plan: 'manager' }) }) },
    });
    expect(facts(root().querySelector('[data-view="company"]'))['주소']).toBe('정하지 않음');
    await press('주소 바꾸기');
    const form = formOf('region');
    expect(form.querySelector('[name="sido"]').value).toBe('');
    expect(form.querySelector('[name="gugun"]').disabled).toBe(true);
    // 고르지 않으면 보내지 않는다
    await submit(form);
    expect(form.querySelector('[data-err]').textContent).toBe('시·도와 시·군·구를 골라 주세요.');
    expect(posts(calls)).toEqual([]);
    fill(form, { sido: '서울특별시' });
    fill(form, { gugun: '강남구' });
    await submit(form);
    expect(posts(calls).map((p) => [p.url, p.auth, p.body])).toEqual([
      [`${ACC}/partner/company/region`, 'Bearer tok-1', { sido: '서울특별시', gugun: '강남구' }],
    ]);
    expect(root().querySelector('.me-pt-msg').textContent).toBe('주소를 바꿨습니다.');
    expect(facts(root().querySelector('[data-view="company"]'))['주소']).toBe('서울특별시 강남구');
    expect(formOf('region')).toBeNull();
    // 지금 값을 고른 채로 연다
    await press('주소 바꾸기');
    expect(formOf('region').querySelector('[name="sido"]').value).toBe('서울특별시');
    expect(formOf('region').querySelector('[name="gugun"]').value).toBe('강남구');
  });

  test('주소 바꾸기 단추 — 실장 · 직원 · 결제 멈춤에는 없다', async () => {
    for (const c of [company({ role: 'manager' }), company({ role: 'staff' }), company({ status: 'suspended' })]) {
      await load({ partner: ok(meData({ company: c })) });
      expect(buttons()).not.toContain('주소 바꾸기');
    }
  });

  test('다른 통장(내 통장 · 다른 업체)이면 크레딧 줄을 적지 않는다', async () => {
    await load({ partner: owner() });
    expect(facts(root().querySelector('[data-view="company"]'))['크레딧']).toBeUndefined();
    await load({ partner: owner(), wallet: companyWallet({ company_id: U2 }) });
    expect(facts(root().querySelector('[data-view="company"]'))['크레딧']).toBeUndefined();
  });

  test('직원 — 이름 · 역할 · 상태, 내보내기는 활동 중인 다른 직원만', async () => {
    await load({ partner: owner() });
    const rows = [...root().querySelectorAll('[data-member]')].map((li) => ({
      name: li.querySelector('.me-c-main b').textContent,
      state: li.querySelector('.me-badge').textContent,
      remove: !!li.querySelector('button'),
    }));
    expect(rows).toEqual([
      { name: '김대표', state: '대표 · 활동 중', remove: false },
      { name: '이실장', state: '실장 · 활동 중', remove: true },
      { name: '박직원', state: '직원 · 내보냄', remove: false },
    ]);
  });

  test('내보내기 — 한 번 더 묻고 POST /partner/members/:id/remove, 다시 읽는다', async () => {
    const calls = await load({
      partner: [owner(), owner({}, { members: MEMBERS.map((m) => ({ ...m, status: 'removed' })) })],
    });
    await press('내보내기');
    expect(root().querySelector('.me-pt-ask').textContent).toContain('이실장을 내보낼까요?');
    expect(posts(calls)).toEqual([]);
    await press('내보내기');
    expect(posts(calls).map((p) => [p.url, p.auth])).toEqual([
      [`${ACC}/partner/members/${U2}/remove`, 'Bearer tok-1'],
    ]);
    expect(meGets(calls)).toHaveLength(2);
    expect(root().querySelector('.me-pt-msg').textContent).toBe('내보냈습니다.');
  });

  test('내보내지 못하면(409) 서버 안내', async () => {
    await load({
      partner: owner(),
      posts: {
        [`/partner/members/${U2}/remove`]: fail(
          409,
          'cannot_remove',
          '내보낼 수 없는 구성원입니다.'
        ),
      },
    });
    await press('내보내기');
    await press('내보내기');
    expect(root().querySelector('.me-pt-err').textContent).toBe('내보낼 수 없는 구성원입니다.');
  });

  test('직원 초대 — 쓸 수 있는 초대만 보이고, 취소는 한 번 더 묻는다', async () => {
    const calls = await load({ partner: owner() });
    const invites = [...root().querySelectorAll('[data-invite]')];
    expect(invites.map((li) => li.getAttribute('data-invite'))).toEqual([INV1]);
    expect(invites[0].querySelector('.me-c-main').textContent).toBe('직원 초대2099.11.05까지');
    await press('초대 취소');
    expect(root().querySelector('.me-pt-ask').textContent).toContain('초대 링크를 못 쓰게');
    await press('초대 취소');
    expect(posts(calls).map((p) => p.url)).toEqual([`${ACC}/partner/invites/${INV1}/revoke`]);
    expect(root().querySelector('.me-pt-msg').textContent).toBe('초대를 취소했습니다.');
  });

  test('직원 초대 — 실장/직원 고름 → 링크 만들기 → join.html#t= 링크 · 복사', async () => {
    const calls = await load({
      partner: owner(),
      posts: {
        '/partner/invites': ok(
          { id: INV2, role: 'manager', expires_at: '2026-11-04T15:30:00Z', token: TOKEN },
          201
        ),
      },
    });
    await press('직원 초대');
    const box = formOf('invite');
    expect([...box.querySelectorAll('input[name="inviteRole"]')].map((r) => r.value)).toEqual([
      'manager',
      'staff',
    ]);
    expect([...box.querySelectorAll('.cs-opt b')].map((b) => b.textContent)).toEqual([
      '실장',
      '직원',
    ]);
    await press('링크 만들기');
    expect(formError(formOf('invite')).textContent).toBe('실장 · 직원 중에서 골라 주세요.');
    expect(posts(calls)).toEqual([]);

    formOf('invite').querySelector('input[value="manager"]').checked = true;
    await press('링크 만들기');
    expect(posts(calls).map((p) => [p.url, p.body])).toEqual([
      [`${ACC}/partner/invites`, { role: 'manager' }],
    ]);
    const link = `${ORIGIN}/segan/join.html#t=${TOKEN}`;
    expect(window.SeganPartner.inviteLink(ORIGIN, TOKEN)).toBe(link);
    expect($('mePartnerLink').value).toBe(link);
    const made = root().querySelector('[data-view="invite-link"]');
    expect(made.querySelector('.me-pt-title').textContent).toBe('실장 초대 링크');
    expect(made.textContent).toContain('2026.11.05까지 쓸 수 있습니다');
    expect(meGets(calls)).toHaveLength(2); // 초대 목록을 다시 읽는다
    await press('링크 복사');
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(link);
    expect(root().querySelector('[data-copy]').textContent).toBe(
      '복사했습니다. 메시지로 보내 주세요.'
    );
  });

  test('복사를 못 하면 길게 눌러 복사 안내', async () => {
    await load({
      partner: owner(),
      posts: {
        '/partner/invites': ok({ id: INV2, role: 'staff', expires_at: null, token: TOKEN }),
      },
    });
    navigator.clipboard.writeText.mockRejectedValue(new Error('denied'));
    await press('직원 초대');
    formOf('invite').querySelector('input[value="staff"]').checked = true;
    await press('링크 만들기');
    await press('링크 복사');
    expect(root().querySelector('[data-copy]').textContent).toBe(
      '복사하지 못했습니다. 링크를 길게 눌러 복사해 주세요.'
    );
  });

  test('토큰이 없는 응답이면 링크를 만들지 않는다', async () => {
    await load({
      partner: owner(),
      posts: { '/partner/invites': ok({ id: INV2, role: 'staff', expires_at: null }) },
    });
    await press('직원 초대');
    formOf('invite').querySelector('input[value="staff"]').checked = true;
    await press('링크 만들기');
    expect($('mePartnerLink')).toBeNull();
    expect(formError(formOf('invite')).hidden).toBe(false);
  });

  /** 등급 바꾸기 칸 */
  const LABEL = { manager: 'Manager', expert: 'Expert', agent: 'Agent' };
  const planGroup = () => root().querySelector('[data-group="plan"]');
  const planButtons = () => [...planGroup().querySelectorAll('button')].map((b) => b.textContent);
  const changeInfo = (plan) =>
    planGroup().querySelector(`[data-change="${plan}"] .me-pt-info`).textContent;

  test.each([
    ['agent', ['다음 결제일부터 Manager 로 내리기', '다음 결제일부터 Expert 로 내리기']],
    ['expert', ['다음 결제일부터 Manager 로 내리기', '다음 결제일부터 Agent 로 올리기']],
    ['manager', ['다음 결제일부터 Expert 로 올리기', '다음 결제일부터 Agent 로 올리기']],
  ])('등급 사다리 — 지금 %s 이면 %j', async (plan, labels) => {
    await load({ partner: owner({ plan }) });
    expect(planButtons()).toEqual(labels);
    // 등급마다 그 등급의 금액 · 크레딧 (서버 값), 아래에 등급 비교 링크
    const info = {
      manager: '월 99,000원 · 크레딧 월 500',
      expert: '월 199,000원 · 크레딧 월 1,000',
      agent: '월 299,000원 · 크레딧 월 3,000',
    };
    for (const p of ['manager', 'expert', 'agent'].filter((x) => x !== plan))
      expect(changeInfo(p)).toBe(info[p]);
    expect(planGroup().querySelector('a.mk-link').getAttribute('href')).toBe('plans.html');
  });

  test.each([
    ['agent', 'expert', '내리기', '내릴까요?'],
    ['agent', 'manager', '내리기', '내릴까요?'],
    ['expert', 'manager', '내리기', '내릴까요?'],
    ['manager', 'expert', '올리기', '올릴까요?'],
    ['manager', 'agent', '올리기', '올릴까요?'],
    ['expert', 'agent', '올리기', '올릴까요?'],
  ])(
    '등급 바꾸기 — 지금 %s → 다음 결제일부터 %s (%s), 한 번 더 묻는다',
    async (plan, next, verb, ask) => {
      const calls = await load({ partner: [owner({ plan }), owner({ plan, next_plan: next })] });
      await press(`다음 결제일부터 ${LABEL[next]} 로 ${verb}`);
      expect(planGroup().querySelector('.me-pt-ask').textContent).toContain(
        `다음 결제일부터 ${LABEL[next]} 로 ${ask}`
      );
      expect(posts(calls)).toEqual([]);
      await press(`${LABEL[next]} 로 ${verb}`);
      expect(posts(calls).map((p) => [p.url, p.body, p.auth])).toEqual([
        [`${ACC}/partner/plan`, { next_plan: next }, 'Bearer tok-1'],
      ]);
      expect(root().querySelector('.me-pt-msg').textContent).toBe(
        `다음 결제일부터 ${LABEL[next]} 로 바뀝니다.`
      );
      expect(planButtons()).toContain('예약 취소');
      // 예약한 등급은 다시 고르지 않는다
      expect(planButtons()).not.toContain(`다음 결제일부터 ${LABEL[next]} 로 ${verb}`);
    }
  );

  test('그만두기 — 보내지 않는다', async () => {
    const calls = await load({ partner: owner() });
    await press('다음 결제일부터 Manager 로 내리기');
    await press('그만두기');
    expect(planGroup().querySelector('.me-pt-ask')).toBeNull();
    expect(posts(calls)).toEqual([]);
  });

  test('Manager · Expert 예약이 있어도 다른 등급으로 바꿀 수 있다 (예약을 덮는다)', async () => {
    const calls = await load({ partner: owner({ plan: 'agent', next_plan: 'expert' }) });
    expect(planButtons()).toEqual(['예약 취소', '다음 결제일부터 Manager 로 내리기']);
    await press('다음 결제일부터 Manager 로 내리기');
    await press('Manager 로 내리기');
    expect(posts(calls).map((p) => p.body)).toEqual([{ next_plan: 'manager' }]);
  });

  test.each([
    ['expert', 'agent'],
    ['agent', 'expert'],
    ['agent', 'manager'],
    ['manager', 'expert'],
  ])(
    '예약 취소 (지금 %s, 예약 %s) → POST /partner/plan { next_plan: null }',
    async (plan, next) => {
      const calls = await load({ partner: owner({ plan, next_plan: next }) });
      expect(planGroup().textContent).toContain(`다음 결제일부터 ${LABEL[next]} 로 바뀝니다.`);
      await press('예약 취소');
      expect(planGroup().querySelector('.me-pt-ask').textContent).toContain(
        '지금 등급 그대로 이어집니다.'
      );
      await press('예약 취소');
      expect(posts(calls).map((p) => [p.url, p.body])).toEqual([
        [`${ACC}/partner/plan`, { next_plan: null }],
      ]);
      expect(root().querySelector('.me-pt-msg').textContent).toBe('예약을 취소했습니다.');
    }
  );

  test('Agent 예약도 다른 예약과 같다 — 다른 등급을 고를 수 있다 (승인 예약이 따로 없다)', async () => {
    for (const [plan, other] of [
      ['expert', '다음 결제일부터 Manager 로 내리기'],
      ['manager', '다음 결제일부터 Expert 로 올리기'],
    ]) {
      await load({ partner: owner({ plan, next_plan: 'agent' }) });
      expect(planGroup().textContent).toContain('다음 결제일부터 Agent 로 바뀝니다.');
      expect(planGroup().textContent).not.toContain('본사 승인');
      expect(planButtons()).toEqual(['예약 취소', other]);
    }
  });

  test('그 밖의 실패는 위에 서버 안내', async () => {
    await load({
      partner: owner(),
      posts: {
        '/partner/plan': fail(
          409,
          'invalid_plan_change',
          '지금 등급에서는 그렇게 바꿀 수 없습니다.'
        ),
      },
    });
    await press('다음 결제일부터 Expert 로 내리기');
    await press('Expert 로 내리기');
    expect(root().querySelector('.me-pt-err').textContent).toBe(
      '지금 등급에서는 그렇게 바꿀 수 없습니다.'
    );
  });

  test('실장 · 직원 — 팩토리 이름 · 내 역할 · 크레딧만 (직원 목록 · 초대 · 결제 관리 없음)', async () => {
    for (const role of ['manager', 'staff']) {
      await load({
        partner: ok(meData({ company: company({ role }) })),
        wallet: companyWallet(),
      });
      expect(facts()).toEqual({
        '팩토리 이름': '다담 협력 주방',
        주소: '대구광역시 북구',
        '내 역할': role === 'manager' ? '실장' : '직원',
        크레딧: '2,400 크레딧 · 월 3,000',
      });
      expect(buttons()).toEqual([]);
      expect(root().querySelectorAll('.me-pt-group')).toHaveLength(0);
    }
  });

  test('결제 멈춤 — 읽기만: 대표에게 다시 시작 · 결제 관리, 초대 · 등급 바꾸기 · 내보내기 없음', async () => {
    await load({ partner: owner({ status: 'suspended' }) });
    expect(root().querySelector('.me-pt-warn').textContent).toBe('결제가 멈춰 있어 읽기만 됩니다.');
    expect(facts(root().querySelector('[data-view="company"]'))['상태']).toBe('결제 멈춤');
    expect(buttons()).toEqual([
      'Manager 로 다시 시작',
      'Expert 로 다시 시작',
      'Agent 로 다시 시작',
      '결제 관리',
    ]);
    expect(root().querySelector('[data-group="plan"]')).toBeNull();
    expect(root().querySelectorAll('[data-member]')).toHaveLength(3);

    await load({
      partner: ok(meData({ company: company({ role: 'staff', status: 'suspended' }) })),
    });
    expect(root().querySelector('.me-pt-warn').textContent).toBe('결제가 멈춰 있어 읽기만 됩니다.');
    expect(buttons()).toEqual([]);
  });

  test('해지 — 「해지된 팩토리입니다」', async () => {
    await load({ partner: owner({ status: 'closed' }) });
    expect(root().querySelector('.me-pt-warn').textContent).toBe('해지된 팩토리입니다.');
    expect(facts(root().querySelector('[data-view="company"]'))['상태']).toBe('해지됨');
  });

  const restartCards = () =>
    [...root().querySelectorAll('[data-group="restart"] .me-pt-card')].map((c) => ({
      plan: c.getAttribute('data-plan'),
      info: c.querySelector('.me-pt-info').textContent,
      how: c.querySelector('.me-pt-how').textContent,
    }));

  test.each([
    ['expert', null, ['manager', 'expert', 'agent']],
    ['manager', null, ['manager', 'expert', 'agent']],
    ['expert', 'agent', ['manager', 'expert', 'agent']],
    ['agent', 'expert', ['manager', 'expert', 'agent']],
  ])(
    '다시 시작 — 지금 %s · 예약 %s 이면 %j (셋 다 — 2026-12-04 Agent 도 승인 없이)',
    async (plan, next, list) => {
      for (const status of ['suspended', 'closed']) {
        await load({ partner: owner({ plan, next_plan: next, status }) });
        const cards = restartCards();
        expect(cards.map((c) => c.plan)).toEqual(list);
        expect(cards.find((c) => c.plan === plan).how).toBe('지금 등급');
        for (const c of cards.filter((x) => x.plan !== plan)) expect(c.how).toBe('바로 시작');
        expect(cards.find((c) => c.plan === 'manager').info).toBe('월 99,000원 · 크레딧 월 500');
        const link = root().querySelector('[data-group="restart"] a.mk-link');
        expect(link.getAttribute('href')).toBe('plans.html');
      }
    }
  );

  test('다시 시작 — 다른 등급을 고르면 그 등급으로 카드 등록 (업체를 새로 만들지 않는다)', async () => {
    const calls = await load({ partner: owner({ plan: 'agent', status: 'closed' }) });
    await press('Manager 로 다시 시작');
    expect(calls.toss).toHaveLength(1);
    expect(calls.toss[0].params).toEqual({
      customerKey: 'dadam-user-1',
      successUrl: `${ORIGIN}/billing-success.html?plan=manager`,
      failUrl: `${ORIGIN}/segan/me.html?failed=1`,
    });
    expect(JSON.parse(calls.toss[0].signup)).toEqual({
      plan: 'manager',
      returnTo: '/segan/me.html#partner',
    });
    expect(posts(calls)).toEqual([]); // 업체는 결제 서버가 다시 연다
  });

  test('다시 시작 — 결제 모듈이 없으면 그 칸에 안내', async () => {
    await load({ partner: owner({ plan: 'expert', status: 'suspended' }), noToss: true });
    await press('Expert 로 다시 시작');
    expect(root().querySelector('[data-group="restart"] [data-err]').textContent).toBe(
      '결제 모듈을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.'
    );
    expect(sessionStorage.getItem('partnerSignup')).toBeNull();
  });

  test('서버 글은 글자로만 넣는다 (팩토리 이름 · 직원 이름 · 이메일)', async () => {
    const bad = '<img src=x onerror=alert(1)>';
    await load({
      partner: ok(
        meData({
          company: company({ name: bad }),
          members: [{ ...MEMBERS[1], name: bad, email: bad }],
          invites: [],
        })
      ),
    });
    expect(root().querySelector('img')).toBeNull();
    expect(root().querySelector('[onerror]')).toBeNull();
    expect(root().textContent).toContain(bad);
  });
});

describe('대표 넘기기 — 구성원 줄 → 가운데 창 확인 → POST /partner/members/:id/owner (2026-12-09)', () => {
  const owner = (extra = {}, data = {}) =>
    ok(meData({ company: company(extra), members: MEMBERS, invites: INVITES, ...data }));
  const dialog = () => document.querySelector('.sg-sheet-wrap--dialog');
  const inDialog = (label) => [...dialog().querySelectorAll('button')].find((b) => b.textContent === label);
  const until = async (fn) => {
    for (let i = 0; i < 200; i++) {
      if (fn()) return;
      await new Promise((r) => setTimeout(r, 5));
    }
    throw new Error('기다린 상태가 오지 않았다');
  };
  const rowButtons = () =>
    [...root().querySelectorAll('[data-member]')].map((li) => [
      li.querySelector('.me-c-main b').textContent,
      [...li.querySelectorAll('button')].map((b) => b.textContent),
    ]);

  test('Agent 대표 — 활동 중인 다른 구성원 줄에만 「대표 넘기기」', async () => {
    await load({ partner: owner() });
    expect(rowButtons()).toEqual([
      ['김대표', []],
      ['이실장', ['대표 넘기기', '내보내기']],
      ['박직원', []],
    ]);
    expect(root().querySelector('[data-handoff]')).toBeNull();
  });

  test('한 번 더 확인 — 가운데 창에 넘긴 뒤 달라지는 것, 「그만두기」면 보내지 않는다', async () => {
    const calls = await load({ partner: owner() });
    await press('대표 넘기기');
    await until(() => dialog());
    expect(dialog().querySelector('.sg-sheet-title, h2, [id]').textContent).toContain('대표 넘기기');
    expect([...dialog().querySelectorAll('.mk-note')].map((p) => p.textContent)).toEqual([
      '이실장 님에게 팩토리 대표를 넘길까요? 넘기면 나는 실장이 되고, 구성원 · 등급 · 결제 관리는 새 대표가 합니다.',
      // 구독 이어받기가 닫혀 있을 때(관리자 아님 — GET /subscription takeover.open 없음) = 지금 동작
      '넘긴 뒤에도 구독은 내 카드로 결제됩니다. 새 대표가 구독을 해지하고 이용 기간이 끝나야 내가 탈퇴할 수 있습니다. 팩토리 크레딧 자동충전은 꺼집니다.',
    ]);
    // 열렸는가는 payments-api GET /subscription 에서 (로그인 토큰으로)
    const subReads = calls.fetch.filter((f) => f.url === PAY + '/subscription');
    expect(subReads.length).toBeGreaterThan(0);
    for (const r of subReads) expect(r.auth).toMatch(/^Bearer .+/);
    expect(document.activeElement).toBe(inDialog('그만두기')); // 처음 초점은 그만두기
    inDialog('그만두기').click();
    await until(() => !dialog());
    expect(posts(calls)).toEqual([]);
  });

  test('구독 이어받기가 열렸으면(takeover.open) 둘째 글 — 새 대표가 「구독 관리」에서 이어받을 수 있다', async () => {
    await load({
      partner: owner(),
      subscription: {
        ok: true,
        status: 200,
        body: { success: true, data: { plan: 'agent', status: 'active' }, role: 'owner', takeover: { open: true, needed: false } },
      },
    });
    await press('대표 넘기기');
    await until(() => dialog());
    expect([...dialog().querySelectorAll('.mk-note')].map((p) => p.textContent)[1]).toBe(
      '넘긴 뒤에도 구독은 우선 내 카드로 결제됩니다. 새 대표가 「구독 관리」에서 자기 카드를 등록해 구독을 이어받으면, 다음 결제부터 새 대표의 카드로 결제되고 나는 탈퇴할 수 있습니다. 팩토리 크레딧 자동충전은 꺼집니다.'
    );
  });

  test('넘기기 — POST /partner/members/:id/owner (본문 없음), 다시 읽고 「대표를 넘겼습니다.」', async () => {
    const calls = await load({
      partner: [owner(), ok(meData({ company: company({ role: 'manager' }) }))],
    });
    await press('대표 넘기기');
    await until(() => dialog());
    inDialog('넘기기').click();
    await until(() => !dialog() && root().querySelector('.me-pt-msg'));
    expect(posts(calls).map((p) => [p.url, p.auth, p.body])).toEqual([
      [`${ACC}/partner/members/${U2}/owner`, 'Bearer tok-1', undefined],
    ]);
    expect(meGets(calls)).toHaveLength(2);
    expect(root().querySelector('.me-pt-msg').textContent).toBe('대표를 넘겼습니다.');
    expect(facts(root().querySelector('[data-view="company"]'))['내 역할']).toBe('실장');
    expect(root().querySelectorAll('[data-member]')).toHaveLength(0);
  });

  test('넘기지 못하면(409) 서버 안내', async () => {
    await load({
      partner: owner(),
      posts: {
        [`/partner/members/${U2}/owner`]: fail(409, 'transfer_changed', '그사이 구성원이 바뀌었습니다. 다시 확인해 주세요.'),
      },
    });
    await press('대표 넘기기');
    await until(() => dialog());
    inDialog('넘기기').click();
    await until(() => !dialog() && root().querySelector('.me-pt-err'));
    expect(root().querySelector('.me-pt-err').textContent).toBe('그사이 구성원이 바뀌었습니다. 다시 확인해 주세요.');
  });

  test('직원 화면이 없는 등급 — 구성원이 남아 있을 때만 팩토리 칸 아래 「구성원」 묶음(넘기기만), 없으면 두지 않는다', async () => {
    await load({ partner: owner({ plan: 'expert' }) });
    const group = root().querySelector('[data-handoff]');
    expect(group.querySelector('.me-pt-sub').textContent).toBe('구성원');
    expect(group.closest('.me-pt-staff')).toBeNull();
    expect(rowButtons()).toEqual([['이실장', ['대표 넘기기']]]);

    await load({ partner: owner({ plan: 'expert' }, { members: MEMBERS.filter((m) => m.user_id !== U2) }) });
    expect(root().querySelector('[data-handoff]')).toBeNull();
    expect(root().querySelectorAll('[data-member]')).toHaveLength(0);
  });

  test.each(['suspended', 'closed'])('%s 팩토리에는 두지 않는다 (탈퇴하면 팩토리가 함께 닫힌다)', async (status) => {
    await load({ partner: owner({ status }) });
    expect(buttons()).not.toContain('대표 넘기기');
    await load({ partner: owner({ status, plan: 'expert' }) });
    expect(root().querySelector('[data-handoff]')).toBeNull();
  });

  test('가운데 창을 못 쓰면(셸 없음) 줄 안에서 한 번 더 묻는다', async () => {
    const calls = await load({ partner: owner() });
    const sheet = window.SeganShell.sheet;
    window.SeganShell.sheet = null;
    try {
      await press('대표 넘기기');
      expect(root().querySelector('.me-pt-ask').textContent).toContain('이실장 님에게 팩토리 대표를 넘길까요?');
      expect(posts(calls)).toEqual([]);
      await press('넘기기');
      expect(posts(calls).map((p) => p.url)).toEqual([`${ACC}/partner/members/${U2}/owner`]);
    } finally {
      window.SeganShell.sheet = sheet;
    }
  });
});

describe('회사 등록 요청 — Expert · Agent 대표 → POST /partner/apply (kind register, 2026-12-04)', () => {
  const owner = (extra = {}, data = {}) =>
    ok(meData({ company: company(extra), members: MEMBERS, invites: INVITES, ...data }));
  const reg = () => root().querySelector('[data-group="register"]');
  const regApp = (extra = {}) => app({ kind: 'register', company_name: '다담 협력 주방', ...extra });
  const VALID = {
    representative_name: ' 김대표 ',
    contact_phone: '010-1234-5678',
    business_number: '123-45-67890',
    intro: ' 주방 · 붙박이장 시공 ',
  };
  const open = async (extra = {}) => {
    const calls = await load({ partner: owner({ plan: 'expert' }), ...extra });
    await press('회사 등록 요청');
    return calls;
  };

  test('이용 중인 Expert · Agent 대표에게만 「회사 등록」 칸 — Manager · 실장 · 직원 · 정지 · 해지는 없다', async () => {
    for (const plan of ['expert', 'agent']) {
      await load({ partner: owner({ plan }) });
      expect(reg().querySelector('.me-pt-sub').textContent).toBe('회사 등록');
      expect(reg().querySelector('.mk-note').textContent).toBe(
        '본사가 연락해 현장 미팅을 잡고 팩토리를 평가합니다.'
      );
      expect([...reg().querySelectorAll('button')].map((b) => b.textContent)).toEqual([
        '회사 등록 요청',
      ]);
    }
    for (const c of [
      { plan: 'manager' },
      { role: 'manager' },
      { role: 'staff' },
      { status: 'suspended' },
      { status: 'closed' },
    ]) {
      await load({ partner: owner(c) });
      expect([JSON.stringify(c), reg()]).toEqual([JSON.stringify(c), null]);
    }
  });

  test('칸 4개 (대표자 이름 · 연락처 · 사업자등록번호 · 하는 일 한 줄) — 팩토리 이름 · 지역은 업체 값이라 칸이 없다', async () => {
    await open();
    const form = formOf('apply');
    expect(form.querySelector('.me-pt-title').textContent).toBe('회사 등록 요청');
    expect([...form.querySelectorAll('input, select')].map((x) => x.name)).toEqual([
      'representative_name',
      'contact_phone',
      'business_number',
      'intro',
    ]);
    expect([...form.querySelectorAll('label > span')].map((x) => x.textContent)).toEqual([
      '대표자 이름',
      '연락처',
      '사업자등록번호',
      '하는 일 한 줄',
    ]);
    const max = (n) => form.querySelector(`[name="${n}"]`).getAttribute('maxlength');
    expect([max('representative_name'), max('intro')]).toEqual(['50', '200']);
    // 닫기
    await press('닫기');
    expect(formOf('apply')).toBeNull();
  });

  test.each([
    [{ contact_phone: '010 1234 5678' }, 'contact_phone', '연락처는 숫자와 - 로 적어 주세요.'],
    [{ contact_phone: '1234' }, 'contact_phone', '연락처는 숫자와 - 로 적어 주세요.'],
    [{ business_number: '12-345-67890' }, 'business_number', '사업자등록번호 10자리를'],
    [{ representative_name: '' }, 'representative_name', '대표자 이름을 적어 주세요.'],
    [{ intro: '  ' }, 'intro', '하는 일 한 줄을 적어 주세요.'],
  ])('형식이 틀리면 보내지 않는다 %j', async (bad, field, msg) => {
    const calls = await open();
    const form = formOf('apply');
    fill(form, { ...VALID, ...bad });
    await submit(form);
    expect(formError(form).textContent).toContain(msg);
    expect(form.querySelector(`[name="${field}"]`).getAttribute('aria-invalid')).toBe('true');
    expect(posts(calls)).toEqual([]);
  });

  test('보내기 — 업체 이름 · 지역 + 앞뒤 공백을 자른 칸 · 본인 토큰, 받으면 요청 접수 단계', async () => {
    const calls = await open({
      posts: { '/partner/apply': ok({ application: regApp() }, 201) },
    });
    const form = formOf('apply');
    fill(form, VALID);
    await submit(form);
    const p = posts(calls);
    expect(p).toHaveLength(1);
    expect(p[0].url).toBe(ACC + '/partner/apply');
    expect(p[0].auth).toBe('Bearer tok-1');
    expect(p[0].body).toEqual({
      company_name: '다담 협력 주방',
      representative_name: '김대표',
      contact_phone: '010-1234-5678',
      sido: '대구광역시',
      gugun: '북구',
      business_number: '123-45-67890',
      intro: '주방 · 붙박이장 시공',
    });
    expect(root().querySelector('.me-pt-msg').textContent).toBe(
      '요청을 받았습니다. 본사가 연락드립니다.'
    );
    expect(reg().querySelector('[data-view="pending"]')).not.toBeNull();
    expect(steps(reg()).map((x) => x.label)).toEqual(['요청 접수', '미팅 예정', '평가 마침']);
    expect(root().querySelector('[data-view="company"]')).not.toBeNull();
  });

  test('422 — 서버 안내를 그 칸에', async () => {
    await open({
      posts: {
        '/partner/apply': fail(422, 'invalid', '사업자등록번호 형식이 맞지 않습니다.', {
          field: 'business_number',
        }),
      },
    });
    const form = formOf('apply');
    fill(form, VALID);
    await submit(form);
    expect(formError(form).textContent).toBe('사업자등록번호 형식이 맞지 않습니다.');
    expect(form.querySelector('[name="business_number"]').getAttribute('aria-invalid')).toBe(
      'true'
    );
  });

  test('409 — 다시 읽고 위에 서버 안내', async () => {
    const calls = await open({
      partner: [owner({ plan: 'expert' }), owner({ plan: 'expert' }, { application: regApp() })],
      posts: { '/partner/apply': fail(409, 'application_open', '이미 진행 중인 신청이 있습니다.') },
    });
    const form = formOf('apply');
    fill(form, VALID);
    await submit(form);
    expect(meGets(calls)).toHaveLength(2);
    expect(root().querySelector('.me-pt-err').textContent).toBe('이미 진행 중인 신청이 있습니다.');
    expect(reg().querySelector('[data-view="pending"]')).not.toBeNull();
  });

  test('요청 접수 — 첫 칸이 지금, 요청일(한국 날짜) · 「요청 거두기」', async () => {
    await load({ partner: owner({ plan: 'expert' }, { application: regApp() }) });
    expect(steps(reg())).toEqual([
      { label: '요청 접수', done: true, now: true },
      { label: '미팅 예정', done: false, now: false },
      { label: '평가 마침', done: false, now: false },
    ]);
    expect(facts(reg())).toEqual({ 요청일: '2026.10.20' });
    expect([...reg().querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      '요청 거두기',
    ]);
    // 요청 중에도 등급은 바꾼다
    expect(buttons()).toContain('다음 결제일부터 Manager 로 내리기');
  });

  test('미팅 — 둘째 칸이 지금, 날짜 · 시각은 한국 시간', async () => {
    await load({
      partner: owner(
        { plan: 'agent' },
        { application: regApp({ status: 'meeting', meeting_at: '2026-11-05T05:00:00Z' }) }
      ),
    });
    expect(steps(reg()).map((x) => x.now)).toEqual([false, true, false]);
    expect(steps(reg()).map((x) => x.done)).toEqual([true, true, false]);
    expect(facts(reg())['미팅']).toBe('2026.11.05 (목) 14:00');
    expect(reg().querySelector('.mk-note').textContent).toBe('본사와 현장 미팅 뒤 팩토리를 평가합니다.');
    expect(window.SeganPartner.kstTime('2026-11-04T15:30:00Z')).toBe('2026.11.05 (목) 00:30');
  });

  test('옛 Agent 신청(upgrade)이 열려 있어도 같은 칸 — 거두면 회사 등록을 요청할 수 있다', async () => {
    await load({
      partner: owner({ plan: 'expert' }, { application: app({ kind: 'upgrade', status: 'applied' }) }),
    });
    expect(reg().querySelector('[data-view="pending"]')).not.toBeNull();
    expect(buttons()).toContain('요청 거두기');
    expect(buttons()).not.toContain('회사 등록 요청');
  });

  test('요청 거두기 — 한 번 더 묻고, 그만두면 보내지 않는다', async () => {
    const calls = await load({
      partner: owner({ plan: 'expert' }, { application: regApp() }),
      posts: { '/partner/apply/withdraw': ok({ application: regApp({ status: 'withdrawn' }) }) },
    });
    await press('요청 거두기');
    expect(reg().querySelector('.me-pt-ask').textContent).toContain('요청을 거둘까요?');
    await press('그만두기');
    expect(reg().querySelector('.me-pt-ask')).toBeNull();
    expect(posts(calls)).toEqual([]);

    await press('요청 거두기');
    await press('요청 거두기'); // 확인 칸의 단추
    expect(posts(calls).map((x) => x.url)).toEqual([ACC + '/partner/apply/withdraw']);
    expect(root().querySelector('.me-pt-msg').textContent).toBe('요청을 거두었습니다.');
    expect([...reg().querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      '회사 등록 요청',
    ]);
  });

  test('거둘 요청이 없으면(404) 다시 읽고 서버 안내', async () => {
    const calls = await load({
      partner: [
        owner({ plan: 'expert' }, { application: regApp() }),
        owner({ plan: 'expert' }),
      ],
      posts: { '/partner/apply/withdraw': fail(404, 'not_found', '거둘 신청이 없습니다.') },
    });
    await press('요청 거두기');
    await press('요청 거두기');
    expect(meGets(calls)).toHaveLength(2);
    expect(root().querySelector('.me-pt-err').textContent).toBe('거둘 신청이 없습니다.');
  });

  test('평가 마침 — 셋째 칸까지 · 평가일 · 「본사 평가를 마쳤습니다.」, 요청 단추 없음', async () => {
    await load({
      partner: owner(
        { plan: 'expert' },
        {
          application: regApp({
            status: 'approved',
            decided_at: '2026-11-10T03:00:00Z',
            used_at: '2026-11-10T03:00:00Z',
          }),
        }
      ),
    });
    const box = reg().querySelector('[data-view="registered"]');
    expect(box.querySelector('.mk-note').textContent).toBe('본사 평가를 마쳤습니다.');
    expect(facts(box)).toEqual({ 평가일: '2026.11.10' });
    expect(steps(box).map((x) => x.done)).toEqual([true, true, true]);
    expect(reg().querySelectorAll('button')).toHaveLength(0);
  });

  test('보류 — 안내 + 상담 신청(앱 안 일반 상담 신청서) + 다시 요청', async () => {
    await load({ partner: owner({ plan: 'agent' }, { application: regApp({ status: 'held' }) }) });
    const held = reg().querySelector('[data-view="held"]');
    expect(held.querySelector('.mk-note').textContent).toContain('회사 등록 요청이 보류되었습니다.');
    const link = held.querySelector('a');
    expect(link.textContent).toBe('상담 신청');
    expect(link.getAttribute('href')).toBe('consult.html');
    expect(fs.existsSync(path.join(ROOT, 'segan', 'consult.html'))).toBe(true);
    expect([...reg().querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      '회사 등록 요청',
    ]);
  });
});

describe('사업자등록증 · 첫 달 무료 (2026-11-21 대표님 계획 승인, DB 0077)', () => {
  const NO_TRIAL = { eligible: false, reason: 'no_cert', days: 30 };
  const certOf = (cert, trial = NO_TRIAL) => ok({ cert, trial });
  const CERT = {
    id: '99999999-9999-4999-8999-999999999999',
    status: 'uploaded',
    extracted: {
      biz_no: '1234567890',
      company_name: '다담 협력 주방',
      representative_name: '홍길동',
      open_date: '2020-01-02',
    },
    biz_no: null,
    company_name: null,
    representative_name: null,
    open_date: null,
    review_reason: null,
    decision_reason: null,
    created_at: '2026-11-21T03:00:00Z',
  };
  const VERIFIED = {
    ...CERT,
    status: 'verified',
    biz_no: '1234567890',
    company_name: '다담 협력 주방',
    representative_name: '홍길동',
    open_date: '2020-01-02',
  };
  const FREE = { eligible: true, reason: null, days: 30 };
  /** 업체도 신청도 없는 사람 — 「팩토리로 시작하기」 화면 */
  const start = (extra = {}) => load({ partner: ok(meData()), ...extra });
  const certBox = () => root().querySelector('.me-pt-cert');
  const certGets = (calls) =>
    calls.fetch.filter((f) => f.url === ACC + '/partner/cert' && f.method === 'GET');
  /** 사진을 고른다 — 기기에서 열기 · JPEG 로 그리기는 가짜로 */
  const pick = async (sizes = []) => {
    const M = window.SeganPartner.media;
    M.decode = async () => ({ source: {}, width: 4000, height: 3000, release() {} });
    M.encode = async (src, w, h) => {
      sizes.push([w, h]);
      return new window.Blob(['x'.repeat(20)], { type: 'image/jpeg' });
    };
    const input = certBox().querySelector('input[type="file"]');
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: [{ name: 'cert.jpg', type: 'image/jpeg' }],
    });
    input.dispatchEvent(new window.Event('change', { bubbles: true }));
    await flush();
    await flush();
  };

  test('서버가 준비되기 전(404) · 약속한 모양이 아니면 칸이 없다 — 지금처럼 바로 결제로 시작한다', async () => {
    const calls = await start();
    expect(certGets(calls)).toHaveLength(1);
    expect(certBox()).toBeNull();
    expect(root().querySelector('.me-pt-card[data-plan="manager"] button').textContent).toBe(
      '결제하고 시작'
    );
    await start({ cert: ok({ something: 1 }) });
    expect(certBox()).toBeNull();
  });

  test('아직 안 올렸으면 시작 카드 위에 안내와 「사업자등록증 사진 올리기」 — 사진(JPG · PNG) 한 장', async () => {
    await start({ cert: certOf(null) });
    const box = certBox();
    expect(box.getAttribute('data-cert')).toBe('none');
    expect(box.querySelector('.me-pt-title').textContent).toBe('사업자등록증을 올리면 첫 달 무료');
    expect(box.querySelector('.mk-note').textContent).toMatch(
      /사업자등록번호마다 한 번, 계속사업자만/
    );
    const input = box.querySelector('label.me-pt-pick input[type="file"]');
    expect(input.getAttribute('accept')).toBe('image/jpeg,image/png');
    expect(input.hasAttribute('multiple')).toBe(false);
    expect(box.querySelector('label.me-pt-pick').textContent).toBe('사업자등록증 사진 올리기');
    // 칸은 시작 카드보다 위
    const kids = [...root().children];
    const at = (cls) => kids.findIndex((c) => c.classList.contains(cls));
    expect(at('me-pt-cert')).toBeGreaterThanOrEqual(0);
    expect(at('me-pt-cert')).toBeLessThan(at('me-pt-cards'));
    // 아직 무료가 아니다
    expect(root().querySelector('.me-pt-card[data-plan="expert"] button').textContent).toBe(
      '결제하고 시작'
    );
  });

  test('사진을 고르면 줄여서(긴 변 2576px) JPEG 바이트로 올리고, 읽은 값이 확인 칸에 채워진다', async () => {
    const sizes = [];
    const calls = await start({ cert: certOf(null), posts: { '/partner/cert': certOf(CERT) } });
    await pick(sizes);
    expect(sizes).toEqual([[2236, 1677]]); // 375만 화소 한도가 먼저 걸린다 (segan/ledger.js 와 같은 셈)
    const post = posts(calls).find((f) => f.url === ACC + '/partner/cert');
    expect(post.auth).toBe('Bearer tok-1');
    expect(post.type).toBe('image/jpeg');
    expect(post.body instanceof window.Blob).toBe(true);
    const form = formOf('cert');
    expect(form.getAttribute('data-cert')).toBe('uploaded');
    expect(form.querySelector('.me-pt-title').textContent).toBe(
      '사업자등록증에서 읽은 내용을 확인해 주세요'
    );
    expect(
      [...form.querySelectorAll('input:not([type="file"])')].map((i) => [i.name, i.value])
    ).toEqual([
      ['biz_no', '123-45-67890'],
      ['company_name', '다담 협력 주방'],
      ['representative_name', '홍길동'],
      ['open_date', '2020-01-02'],
    ]);
    expect(form.querySelector('[name="open_date"]').type).toBe('date');
    expect(buttons()).toEqual(expect.arrayContaining(['확인']));
  });

  test('못 읽은 사진은 빈 칸으로 — 직접 적으라고 알린다. 못 여는 사진 · 하루 한도 · 형식 거절은 그 자리에 안내', async () => {
    await start({ cert: certOf({ ...CERT, extracted: null }) });
    expect(formOf('cert').querySelector('.mk-note').textContent).toMatch(/사진을 읽지 못했습니다/);
    expect(formOf('cert').querySelector('[name="biz_no"]').value).toBe('');

    // 이 기기에서 못 여는 사진
    let calls = await start({ cert: certOf(null) });
    window.SeganPartner.media.decode = async () => {
      throw new Error('decode');
    };
    const input = certBox().querySelector('input[type="file"]');
    Object.defineProperty(input, 'files', { configurable: true, value: [{ name: 'a.heic' }] });
    input.dispatchEvent(new window.Event('change', { bubbles: true }));
    await flush();
    expect(formError(certBox()).textContent).toBe(
      '이 기기에서 열 수 없는 사진입니다. JPG · PNG 사진으로 올려 주세요.'
    );
    expect(posts(calls)).toEqual([]);

    for (const [status, msg] of [
      [429, '오늘 올릴 수 있는 횟수를 넘었습니다. 내일 다시 올려 주세요.'],
      [422, 'JPG · PNG 사진(5MB 까지)만 올릴 수 있습니다.'],
    ]) {
      calls = await start({
        cert: certOf(null),
        posts: { '/partner/cert': fail(status, 'x', '서버 글') },
      });
      await pick();
      expect([status, formError(certBox()).textContent]).toEqual([status, msg]);
      expect(certBox().getAttribute('data-cert')).toBe('none');
    }
  });

  test('확인 — 빈 칸 · 번호 형식은 보내기 전에 막고, 맞으면 숫자 10자리로 보낸다 → 통과하면 「첫 달 무료」', async () => {
    const calls = await start({
      cert: certOf(CERT),
      posts: { '/partner/cert/confirm': certOf(VERIFIED, FREE) },
    });
    const form = formOf('cert');
    fill(form, { biz_no: '123-45' });
    await submit(form);
    expect(formError(form).textContent).toBe(
      '사업자등록번호 10자리를 적어 주세요. (예: 123-45-67890)'
    );
    expect(form.querySelector('[name="biz_no"]').getAttribute('aria-invalid')).toBe('true');
    fill(form, { biz_no: '123-45-67890', representative_name: ' ' });
    await submit(form);
    expect(formError(form).textContent).toBe('대표자를 적어 주세요.');
    expect(posts(calls)).toEqual([]);

    fill(form, { representative_name: ' 홍길동 ' });
    await submit(form);
    const post = posts(calls).find((f) => f.url === ACC + '/partner/cert/confirm');
    expect(post.body).toEqual({
      biz_no: '1234567890',
      company_name: '다담 협력 주방',
      representative_name: '홍길동',
      open_date: '2020-01-02',
    });
    const box = certBox();
    expect(box.getAttribute('data-cert')).toBe('verified');
    expect(box.querySelector('.me-pt-title').textContent).toBe(
      '사업자등록증이 확인됐습니다 — 첫 달 무료'
    );
    expect(box.querySelector('.mk-note').textContent).toContain('다담 협력 주방 · 123-45-67890');
    expect(box.querySelector('input[type="file"]')).toBeNull(); // 확인된 뒤에는 다시 올리지 않는다
  });

  test('확인됐으면 결제 칸이 바뀐다 — 「무료로 시작」 · 오늘 0원 · 첫 결제일과 금액 · 그 전에 해지하면 결제 없음, partnerSignup 에 trial: true', async () => {
    const calls = await start({ cert: certOf(VERIFIED, FREE) });
    for (const plan of ['manager', 'expert', 'agent']) {
      const card = root().querySelector(`.me-pt-card[data-plan="${plan}"]`);
      expect(card.querySelector('button').textContent).toBe('무료로 시작');
      expect(card.querySelector('.me-pt-how').textContent).toBe('카드 등록 · 첫 달 무료');
    }
    await pressCard('expert');
    const form = formOf('expert');
    const note = form.querySelector('.mk-note').textContent;
    expect(note).toBe(
      '카드를 등록해도 오늘은 결제되지 않습니다. 30일 뒤인 ' +
        window.SeganPartner.firstChargeDay() +
        '에 첫 결제 199,000원이 진행되고, 그 전에 해지하면 결제되지 않습니다.'
    );
    expect(note).not.toMatch(/첫 달이 결제되고/);
    expect(form.querySelector('button[type="submit"]').textContent).toBe(
      '카드 등록하고 무료로 시작'
    );
    fill(form, { name: '다담 협력 주방', sido: '대구광역시', gugun: '북구' });
    await submit(form);
    expect(calls.toss).toHaveLength(1);
    expect(JSON.parse(calls.toss[0].signup)).toEqual({
      plan: 'expert',
      company: { name: '다담 협력 주방', sido: '대구광역시', gugun: '북구' },
      trial: true,
      returnTo: '/segan/me.html#partner',
    });
  });

  test('받을 수 없으면 trial 을 싣지 않는다 — 안 올림 · 검토 중 · 반려 · 이미 받은 번호', async () => {
    for (const [cert, trial, state, text] of [
      [null, NO_TRIAL, 'none', '사업자등록증을 올리면 첫 달 무료'],
      [
        { ...VERIFIED, status: 'review', review_reason: 'nts_mismatch' },
        { eligible: false, reason: 'not_verified', days: 30 },
        'review',
        '사업자등록증을 본사에서 확인하고 있습니다',
      ],
      [
        { ...VERIFIED, status: 'rejected', decision_reason: 'not_active' },
        { eligible: false, reason: 'not_verified', days: 30 },
        'rejected',
        '사업자등록증을 확인하지 못했습니다',
      ],
      [
        VERIFIED,
        { eligible: false, reason: 'already_used', days: 30 },
        'used',
        '사업자등록증이 확인됐습니다',
      ],
    ]) {
      const calls = await start({ cert: certOf(cert, trial) });
      expect([state, certBox().getAttribute('data-cert')]).toEqual([state, state]);
      expect(certBox().querySelector('.me-pt-title').textContent).toBe(text);
      expect(root().querySelector('.me-pt-card[data-plan="manager"] button').textContent).toBe(
        '결제하고 시작'
      );
      await pressCard('manager');
      const form = formOf('manager');
      expect(form.querySelector('.mk-note').textContent).toBe(
        '카드를 등록하면 첫 달이 결제되고 바로 시작합니다.'
      );
      fill(form, { name: '다담', sido: '대구광역시', gugun: '북구' });
      await submit(form);
      expect(JSON.parse(calls.toss[0].signup).trial).toBeUndefined();
    }
  });

  test('검토 중 · 반려 안내 — 기다리지 않고 바로 시작할 수 있음 · 막힌 까닭 · 본사가 적은 사유는 글자로만', async () => {
    await start({ cert: certOf({ ...VERIFIED, status: 'review' }) });
    expect(certBox().querySelector('.mk-note').textContent).toMatch(
      /기다리지 않고 아래에서 바로 결제하고 시작할 수도 있습니다/
    );
    expect(certBox().querySelector('label.me-pt-pick').textContent).toBe('다른 사진 올리기');
    for (const [reason, text, again] of [
      ['checksum', '사업자등록번호가 올바르지 않습니다. 번호를 확인해 다시 올려 주세요.', true],
      ['not_active', '휴업 · 폐업 상태의 사업자는 첫 달 무료를 받을 수 없습니다.', true],
      ['already_used', '이 사업자등록번호는 이미 첫 달 무료를 받았습니다.', false],
      ['<b>사진이 잘렸습니다</b>', '본사 확인 결과: <b>사진이 잘렸습니다</b>', true],
    ]) {
      await start({ cert: certOf({ ...VERIFIED, status: 'rejected', decision_reason: reason }) });
      expect(certBox().querySelector('.mk-note').textContent).toBe(text);
      expect(certBox().querySelector('.mk-note b')).toBeNull();
      expect(!!certBox().querySelector('input[type="file"]')).toBe(again);
    }
  });

  test('Agent — 시작 칸에서 확인돼 있으면 「카드 등록하고 무료로 시작」 → { plan: agent, company, trial: true }', async () => {
    const calls = await start({ cert: certOf(VERIFIED, FREE) });
    expect(certBox().getAttribute('data-cert')).toBe('verified');
    await pressCard('agent');
    const form = formOf('agent');
    expect(form.querySelector('.mk-note').textContent).toMatch(
      /오늘은 결제되지 않습니다.*첫 결제 299,000원/
    );
    fill(form, { name: '다담 협력 주방', sido: '대구광역시', gugun: '북구' });
    await submit(form);
    expect(JSON.parse(calls.toss[0].signup)).toEqual({
      plan: 'agent',
      company: { name: '다담 협력 주방', sido: '대구광역시', gugun: '북구' },
      trial: true,
      returnTo: '/segan/me.html#partner',
    });
  });

  test('업체가 있는 사람에게는 묻지 않는다 — 칸도 없다', async () => {
    const calls = await load({
      partner: ok(meData({ company: company() })),
      cert: certOf(VERIFIED, FREE),
    });
    expect(certGets(calls)).toEqual([]);
    expect(certBox()).toBeNull();
  });

  test('순수 함수 — 확인 값 다듬기 · 처음 값 · 사진 크기 · 첫 결제일', async () => {
    await start();
    const P = window.SeganPartner;
    expect(P.CERT_FIELDS.map((f) => f.name)).toEqual([
      'biz_no',
      'company_name',
      'representative_name',
      'open_date',
    ]);
    expect(
      P.certBody({
        biz_no: ' 123-45-67890 ',
        company_name: '가',
        representative_name: '나',
        open_date: '2020-01-02',
      })
    ).toEqual({
      body: {
        biz_no: '1234567890',
        company_name: '가',
        representative_name: '나',
        open_date: '2020-01-02',
      },
    });
    expect(
      P.certBody({
        biz_no: '1234567890',
        company_name: '',
        representative_name: '나',
        open_date: '2020-01-02',
      }).field
    ).toBe('company_name');
    expect(
      P.certBody({
        biz_no: '1234567890',
        company_name: '가',
        representative_name: '나',
        open_date: '2020/01/02',
      }).field
    ).toBe('open_date');
    expect(
      P.certBody({
        biz_no: '1234567890',
        company_name: '가'.repeat(101),
        representative_name: '나',
        open_date: '2020-01-02',
      }).field
    ).toBe('company_name');
    // 사람이 확인한 값이 읽은 값보다 먼저
    expect(
      P.certValues({
        extracted: { biz_no: '1112233333', company_name: '읽음' },
        company_name: '확인함',
      })
    ).toEqual({
      biz_no: '111-22-33333',
      company_name: '확인함',
      representative_name: '',
      open_date: '',
    });
    expect(P.certFit(1000, 800)).toEqual({ width: 1000, height: 800 }); // 키우지 않는다
    expect(P.certFit(5152, 1000)).toEqual({ width: 2576, height: 500 });
    // 오늘 + 30일, 한국 날짜 (UTC 15:30 = 한국 다음 날 00:30)
    expect(P.firstChargeDay(Date.UTC(2026, 10, 21, 3))).toBe('12월 21일');
    expect(P.firstChargeDay(Date.UTC(2026, 10, 21, 15, 30))).toBe('12월 22일');
  });

  test('모습 — 파일 고르기 칸은 보이지 않고 단추(label)가 대신 눌린다, 확인된 칸은 진한 선', () => {
    const css = read('segan/shell.css');
    expect(css).toMatch(/\.me-pt-pick input \{[^}]*clip-path:\s*inset\(50%\);/);
    expect(css).toMatch(/\.me-pt-pick:focus-within \{[^}]*outline:/);
    expect(css).toMatch(
      /\.me-pt-cert\[data-cert='verified'\] \{\s*border-color:\s*var\(--v5-ink\);/
    );
  });
});

describe('주소 — #partner · ?failed=1', () => {
  test('me.html#partner 로 오면 업체 칸으로 내려간다', async () => {
    await load({ partner: ok(meData()), url: '/segan/me.html#partner' });
    expect(section().hidden).toBe(false);
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(Element.prototype.scrollIntoView.mock.contexts[0]).toBe(section());
  });

  test('#partner 가 없으면 내려가지 않는다', async () => {
    await load({ partner: ok(meData()) });
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });

  test('카드 등록이 끝나지 않고 돌아오면(?failed=1) 안내 · partnerSignup 지움 · 주소 정리', async () => {
    await load({
      partner: ok(meData()),
      url: '/segan/me.html?failed=1&code=PAY_PROCESS_CANCELED',
      signup: JSON.stringify({ plan: 'expert', company: { name: 'x', sido: 'y', gugun: 'z' } }),
    });
    expect(root().querySelector('.me-pt-err').textContent).toBe(
      '결제가 완료되지 않았습니다. 다시 시도해 주세요.'
    );
    expect(sessionStorage.getItem('partnerSignup')).toBeNull();
    expect(window.location.search).toBe('');
    expect(window.location.hash).toBe('#partner');
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });
});

describe('판정 · 본문 (순수 함수)', () => {
  test('viewOf — 화면 고르기', async () => {
    await load();
    const { viewOf } = window.SeganPartner;
    expect(viewOf(null)).toBe('hidden');
    expect(viewOf(meData({ hq_member: true, company: null }))).toBe('hidden');
    expect(viewOf(meData({ platform_member: true, company: null }))).toBe('hidden');
    expect(viewOf(meData())).toBe('start');
    expect(viewOf(meData({ company: company() }))).toBe('company');
    // 업체 없이 신청을 기다리는 화면은 없다 (2026-12-04 — 바로 결제하고 시작)
    for (const status of ['applied', 'meeting', 'approved', 'held', 'withdrawn'])
      expect(viewOf(meData({ application: app({ status }) }))).toBe('start');
  });

  test('applyBody · startCompany · openInvites', async () => {
    await load();
    const { applyBody, startCompany, openInvites } = window.SeganPartner;
    expect(applyBody({}).field).toBe('company_name');
    expect(
      applyBody({
        company_name: 'a'.repeat(101),
        representative_name: 'b',
        contact_phone: '01012345678',
        sido: 's',
        gugun: 'g',
        business_number: '1234567890',
        intro: 'i',
      })
    ).toEqual({ field: 'company_name', error: '팩토리 이름은 100자까지 적을 수 있습니다.' });
    expect(startCompany({ name: ' A ', sido: 'S', gugun: 'G' })).toEqual({
      company: { name: 'A', sido: 'S', gugun: 'G' },
    });
    expect(openInvites(INVITES, Date.parse('2026-10-28T00:00:00Z')).map((i) => i.id)).toEqual([
      INV1,
    ]);
    expect(openInvites(null)).toEqual([]);
  });

  test('등급 사다리 — planChanges · restartPlans (payments-api · account-api 와 같은 판단)', async () => {
    await load();
    const { planChanges, restartPlans, PLAN_LADDER, PLAN_LABEL, ROLE_LABEL } = window.SeganPartner;
    // DB 0047 · payments-api src/plans.js PAID_PLANS 와 같은 순서
    expect(PLAN_LADDER).toEqual(['manager', 'expert', 'agent']);
    expect(PLAN_LABEL).toEqual({ manager: 'Manager', expert: 'Expert', agent: 'Agent' });
    expect(ROLE_LABEL.manager).toBe('실장'); // 직책 manager 는 등급이 아니다
    const plans = read('workers/payments-api/src/plans.js');
    expect(plans).toContain("export const PAID_PLANS = ['manager', 'expert', 'agent'];");
    const ch = (c) => planChanges(c).map((x) => x.plan + ':' + x.how);
    expect(ch({ plan: 'agent', next_plan: null })).toEqual(['manager:down', 'expert:down']);
    expect(ch({ plan: 'expert', next_plan: null })).toEqual(['manager:down', 'agent:up']);
    expect(ch({ plan: 'manager', next_plan: null })).toEqual(['expert:up', 'agent:up']);
    expect(ch({ plan: 'agent', next_plan: 'manager' })).toEqual(['expert:down']);
    expect(ch({ plan: 'expert', next_plan: 'agent' })).toEqual(['manager:down']);
    expect(ch({ plan: 'standard', next_plan: null })).toEqual([]);
    expect(ch(null)).toEqual([]);
    for (const c of [
      { plan: 'expert', next_plan: null },
      { plan: 'manager', next_plan: 'expert' },
    ])
      expect(restartPlans(c)).toEqual(['manager', 'expert', 'agent']);
    expect(restartPlans({ plan: 'expert', next_plan: 'agent' })).toEqual([
      'manager',
      'expert',
      'agent',
    ]);
    expect(restartPlans({ plan: 'agent', next_plan: null })).toEqual([
      'manager',
      'expert',
      'agent',
    ]);
    expect(restartPlans(null)).toEqual([]);
  });

  test('canRegister — 이용 중인 Expert · Agent 대표만 (account-api REGISTER_PLANS 와 같은 판단)', async () => {
    await load();
    const { canRegister } = window.SeganPartner;
    expect(canRegister(company({ plan: 'expert' }))).toBe(true);
    expect(canRegister(company({ plan: 'agent' }))).toBe(true);
    expect(canRegister(company({ plan: 'manager' }))).toBe(false);
    expect(canRegister(company({ role: 'manager' }))).toBe(false);
    expect(canRegister(company({ status: 'suspended' }))).toBe(false);
    expect(canRegister(null)).toBe(false);
  });

  test('partnerSignup 키 이름 — billing-success.html 이 읽는 이름', async () => {
    await load();
    expect(window.SeganPartner.SIGNUP_KEY).toBe('partnerSignup');
  });
});
