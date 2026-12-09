/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect, afterEach, __dirname, document, window, DOMParser, sessionStorage, jest, setTimeout, Element, Event */
/**
 * SEGAN 제작 의뢰 (segan/production-requests.js · segan/factory-requests.js + segan/me.html)
 *
 *   Manager  내 정보 › 업체 › 제작 의뢰 (#production-requests) — Manager 등급(company.plan) 업체 구성원만
 *            GET /production-requests · GET /production-requests/:id · POST /production-requests ·
 *            POST …/:id/choose { company_id } · POST …/:id/cancel
 *            「제작 의뢰」 = 시트(설계 · 프로젝트 · 현장 지역 = 팩토리 주소 · 희망 날짜 · 메모, 사진은 보내지 않는다)
 *            추천 카드 = 이름 · 다담 공장/팩토리 · 지역 · 예상 가격대 · 제작 기간(본사가 적은 것만 — DB 0055) · 하는 품목 ·
 *            본사 소개, 품목 · 지역이 다르면 확인 한 줄(막지 않는다)
 *            고르기 · 거두기 = 가운데 창. 팩토리가 못 받은 사유는 그리지 않는다
 *   팩토리   내 정보 › 업체 › 제작 의뢰함 (#factory-requests) — 다담 공장 · Expert · Agent 구성원
 *            GET /factory/production-requests · POST …/:id/accept · POST …/:id/decline { reason? }
 *            답 기한 · 남은 시간, 못 받음 사유는 적지 않아도 되고 본사만 본다
 *   못 읽으면 403 · 404 · 오류 · ready false → 칸째 감춘다
 * 사람 · 업체 · 설계는 모두 지어낸 시험 값이다.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const SESSION = { access_token: 'tok-1', user: { id: 'user-1', email: 'me@example.com' } };
const PAY = 'https://pay.example.workers.dev';
const WORK = 'https://work.example.workers.dev';
const ACC = 'https://acc.example.workers.dev';
const CO = '11111111-1111-4111-8111-111111111111';
const R1 = '22222222-2222-4222-8222-222222222221';
const R2 = '22222222-2222-4222-8222-222222222222';
const F1 = '33333333-3333-4333-8333-333333333331';
const F2 = '33333333-3333-4333-8333-333333333332';
const F3 = '33333333-3333-4333-8333-333333333333';
const F9 = '33333333-3333-4333-8333-333333333339';
const P1 = '44444444-4444-4444-8444-444444444441';
const P2 = '44444444-4444-4444-8444-444444444442';
const NOW = Date.parse('2026-11-09T03:00:00Z'); // 한국 시간 12:00

const ok = (data, status = 200) => ({ ok: true, status, body: { success: true, data } });
const fail = (status, code, message) => ({
  ok: false,
  status,
  body: { success: false, code, message },
});
const company = (extra = {}) => ({
  id: CO,
  name: '가나 인테리어',
  plan: 'manager',
  next_plan: null,
  status: 'active',
  sido: '대구광역시',
  gugun: '북구',
  role: 'owner',
  created_at: '2026-10-01T00:00:00Z',
  ...extra,
});
const partnerMe = (extra = {}) =>
  ok({ company: company(extra), application: null, members: [], invites: [] });
const HQ = ok({ company: null, application: null, members: [], invites: [], hq_member: true });

/** Manager 목록 한 줄 (워커 manager.js listMyRequests) */
const req = (id, extra = {}) => ({
  id,
  status: 'recommended',
  label: '추천 도착',
  created_at: '2026-11-08T01:00:00Z', // 한국 시간 11-08 10:00
  status_at: '2026-11-08T05:00:00Z',
  item: 'sink',
  item_label: '싱크대',
  draft: { id: 'd-kitchen-01', name: '김고객 주방', rev: 3, current_rev: 3, walls: 2, modules: 9 },
  design_id: null,
  project: { id: P1, title: '김고객 주방 리모델링' },
  note: '상판은 세라믹으로 생각합니다',
  sido: '대구광역시',
  gugun: '북구',
  region: '대구광역시 북구',
  wanted_done_date: '2026-12-20',
  round: 2,
  recommendation_count: 3,
  factory: null,
  can_cancel: true,
  can_choose: true,
  ...extra,
});
const rec = (company_id, name, extra = {}) => ({
  company_id,
  name,
  kind: 'partner',
  factory_label: '팩토리',
  region: '대구광역시 북구',
  items: ['싱크대', '붙박이장'],
  note: null,
  rank: 1,
  chosen: false,
  offer: null,
  ...extra,
});
/** Manager 의뢰 하나 (워커 manager.js getMyRequest) */
const detail = (id, extra = {}) => ({
  ...req(id),
  hq_note: '세 곳 모두 대구 근처입니다.',
  recommendations: [
    rec(F1, '가나 공방', {
      note: '세라믹 상판 경험이 많습니다',
      rank: 1,
      price_min: 12000000,
      price_max: 15000000,
      lead_days: 20,
    }),
    rec(F2, '다라 가구', {
      region: '경상북도 경산시',
      items: ['붙박이장'],
      rank: 2,
      price_min: null,
      price_max: 15000000,
      lead_days: null,
    }),
    // 예상 가격대 · 제작 기간 칸이 없는 응답 (0055 전 서버) — 그 줄 없이 그린다
    rec(F3, '다담 공장', {
      kind: 'hq',
      factory_label: '다담 공장',
      region: '',
      items: [],
      rank: 3,
    }),
  ],
  offers: [
    {
      round: 1,
      company_id: F9,
      name: '마바 목공',
      state: 'declined',
      chosen_at: '2026-11-08T02:00:00Z',
      expires_at: '2026-11-09T02:00:00Z',
      responded_at: '2026-11-08T03:00:00Z',
      reason: '이번 달 일정이 꽉 찼습니다', // 서버는 Manager 에게 싣지 않는다 — 실려 와도 그리지 않는다
    },
  ],
  ...extra,
});
const chosenDetail = (id) =>
  detail(id, {
    status: 'chosen',
    label: '팩토리 답 기다림',
    can_choose: false,
    factory: { company_id: F2, name: '다라 가구' },
    recommendations: [
      rec(F1, '가나 공방', { rank: 1 }),
      rec(F2, '다라 가구', {
        rank: 2,
        chosen: true,
        offer: {
          state: 'open',
          chosen_at: '2026-11-09T01:00:00Z',
          expires_at: '2026-11-10T01:00:00Z', // 한국 시간 11-10 10:00 — 22시간 남음
          responded_at: null,
        },
      }),
    ],
  });
/** 제작 대기 — 고른 팩토리가 미리 받았다 (워커 manager.js — deposit_paid · can_start) */
const heldReq = (id, extra = {}) =>
  req(id, {
    status: 'held',
    label: '제작 대기',
    status_at: '2026-11-06T02:00:00Z', // 3일 1시간 전
    can_choose: false,
    factory: { company_id: F2, name: '다라 가구' },
    deposit_paid: false,
    can_start: true,
    ...extra,
  });
const heldDetail = (id, extra = {}) =>
  detail(id, {
    ...heldReq(id),
    recommendations: [
      rec(F1, '가나 공방', { rank: 1 }),
      rec(F2, '다라 가구', {
        rank: 2,
        chosen: true,
        offer: {
          state: 'held',
          chosen_at: '2026-11-05T01:00:00Z',
          expires_at: null,
          responded_at: '2026-11-06T02:00:00Z',
        },
      }),
    ],
    ...extra,
  });
const drafts = () =>
  ok({
    items: [
      { id: 'd-kitchen-01', name: '김고객 주방', item: 'sink', walls: 2, modules: 9, rev: 3 },
      {
        id: 'd-closet-02',
        name: '박고객 드레스룸',
        item: 'wardrobe',
        walls: 3,
        modules: 12,
        rev: 1,
      },
    ],
    count: 2,
  });
const companyProjects = () =>
  ok({
    company: { id: CO },
    can_manage: true,
    items: [
      {
        id: P1,
        title: '김고객 주방 리모델링',
        status: 'active',
        customer: { id: 'c1', name: '김고객' },
      },
      { id: P2, title: '끝난 현장', status: 'closed', customer: null },
    ],
  });

/** 팩토리 쪽 한 줄 (워커 factory.js listFactoryRequests) */
const offer = (id, extra = {}) => ({
  id,
  state: 'open',
  manager: { name: '가나 인테리어', region: '대구광역시 수성구' },
  item: 'sink',
  item_label: '싱크대',
  region: '대구광역시 북구',
  wanted_done_date: '2026-12-20',
  note: '상판은 세라믹으로 생각합니다',
  design: { name: '김고객 주방', walls: 2, modules: 9 },
  chosen_at: '2026-11-09T01:00:00Z',
  expires_at: '2026-11-10T01:00:00Z',
  responded_at: null,
  project_id: null,
  draft_id: null,
  can_act: true,
  ...extra,
});

/**
 * me.html 을 올린다. 응답: partner · list() · detail(id) · create(body) · choose(body, id) · start(id) · cancel(id) ·
 * drafts() · projects() · factory() · accept(id) · decline(body, id)
 */
async function load(options = {}) {
  const opts = {
    session: SESSION,
    url: '/segan/me.html#production-requests',
    partner: partnerMe(),
    list: () => ok({ ready: true, can_act: true, can_create: true, items: [req(R1)] }),
    detail: (id) => ok(detail(id)),
    create: () => ok(req(R2, { status: 'submitted', label: '접수' }), 201),
    choose: () => ok({ id: R1, status: 'chosen' }),
    cancel: () => ok({ id: R1, status: 'cancelled' }),
    start: () => ok({ id: R1, status: 'accepted' }),
    drafts,
    projects: companyProjects,
    factory: () => ok({ ready: true, can_act: true, items: [] }),
    accept: (id) => ok({ request_id: id, customer_id: 'c9', project_id: P2, draft_id: `pr-${id}` }),
    decline: (body, id) => ok({ request_id: id, status: 'declined' }),
    stage: (body, id) => ok({ request_id: id, work_stage: body.stage, order_synced: true }),
    reportPhoto: (body, id) => ok({ photo_path: `${CO}/order-1/${id}-photo.jpg` }, 201),
    report: (body, id) =>
      ok({ id: 'rep-1', request_id: id, work_stage: 'done', order_synced: true }, 201),
    ...options,
  };
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
  window.history.replaceState(null, '', opts.url);
  const doc = new DOMParser().parseFromString(read('segan/me.html'), 'text/html');
  document.body.innerHTML = doc.body.innerHTML;
  for (const a of [...document.body.attributes]) document.body.removeAttribute(a.name);
  for (const a of [...doc.body.attributes]) document.body.setAttribute(a.name, a.value);
  sessionStorage.clear();
  for (const k of [
    'AdminAccess',
    'DetailDesignAccess',
    'DadamMyPageWork',
    'SeganShell',
    'SeganMake',
    'SeganMe',
    'SeganPartner',
    'SeganPartnerProjects',
    'SeganProduction',
    'SeganFactoryRequests',
    'SeganRegions',
    'TossPayments',
  ])
    delete window[k];
  delete window.matchMedia;
  window.DADAM_CONFIG = {
    supabase: { url: 'https://example.supabase.co', anonKey: 'anon' },
    workflowApi: { url: WORK },
    paymentsApi: { url: PAY },
    accountApi: { url: ACC },
  };
  const calls = { fetch: [] };
  window.supabase = {
    createClient: () => ({
      auth: { getSession: async () => ({ data: { session: opts.session } }) },
      rpc: async () => ({ data: [], error: null }),
      from: () => {
        const chain = {
          select: () => chain,
          eq: () => chain,
          order: () => chain,
          limit: () => chain,
          maybeSingle: async () => ({ data: null, error: null }),
          then: (resolve) => resolve({ data: [], error: null }),
        };
        return chain;
      },
    }),
  };
  window.fetch = jest.fn(async (url, init = {}) => {
    const method = init.method || 'GET';
    const headers = init.headers || {};
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
    calls.fetch.push({
      url,
      method,
      auth: headers.Authorization,
      type: headers['Content-Type'],
      body,
    });
    const reply = (r) => {
      if (r instanceof Error) throw r;
      return { ok: r.ok, status: r.status, json: async () => r.body };
    };
    const tail = url.startsWith(WORK) ? url.slice(WORK.length) : '';
    let m;
    if (url === ACC + '/partner/me') return reply(opts.partner);
    if (tail === '/production-requests')
      return reply(method === 'POST' ? await opts.create(body) : await opts.list());
    if ((m = /^\/production-requests\/([^/]+)\/choose$/.exec(tail)))
      return reply(await opts.choose(body, m[1]));
    if ((m = /^\/production-requests\/([^/]+)\/cancel$/.exec(tail)))
      return reply(await opts.cancel(m[1]));
    if ((m = /^\/production-requests\/([^/]+)\/start$/.exec(tail)))
      return reply(await opts.start(m[1]));
    if ((m = /^\/production-requests\/([^/]+)$/.exec(tail))) return reply(await opts.detail(m[1]));
    if (tail === '/factory/production-requests') return reply(await opts.factory());
    if ((m = /^\/factory\/production-requests\/([^/]+)\/accept$/.exec(tail)))
      return reply(await opts.accept(m[1]));
    if ((m = /^\/factory\/production-requests\/([^/]+)\/decline$/.exec(tail)))
      return reply(await opts.decline(body, m[1]));
    if ((m = /^\/factory\/production-requests\/([^/]+)\/stage$/.exec(tail)))
      return reply(await opts.stage(body, m[1]));
    if ((m = /^\/factory\/production-requests\/([^/]+)\/report\/photo$/.exec(tail)))
      return reply(await opts.reportPhoto(body, m[1]));
    if ((m = /^\/factory\/production-requests\/([^/]+)\/report$/.exec(tail)))
      return reply(await opts.report(body, m[1]));
    if (tail === '/planner/drafts') return reply(await opts.drafts());
    if (tail === '/company/projects') return reply(await opts.projects());
    if (url === PAY + '/subscription') return reply(ok({ plan: 'free', status: 'active' }));
    if (url === PAY + '/plans') return reply(ok({ client_key: 'k', plans: [] }));
    if (tail === '/work/me') return reply(ok({ ready: true, worker: null }));
    return reply(fail(404, 'not_found', 'x'));
  });
  Element.prototype.scrollIntoView = jest.fn();
  for (const src of [...doc.querySelectorAll('script[src]')].map((s) => s.getAttribute('src'))) {
    if (!src.startsWith('../js/') || src.startsWith('../js/config.js')) continue;
    (0, eval)(read(src.slice(3).split('?')[0]));
  }
  for (const f of [
    'segan/regions.js',
    'segan/partner.js',
    'segan/partner-projects.js',
    'segan/production-requests.js',
    'segan/factory-requests.js',
    'segan/shell.js',
    'segan/make.js',
    'segan/me.js',
  ])
    (0, eval)(read(f));
  await window.SeganShell.ready;
  await window.SeganMe.ready;
  await flush();
  return calls;
}

const $ = (id) => document.getElementById(id);
const flush = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
};
async function until(fn) {
  for (let i = 0; i < 200; i++) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error('기다린 상태가 오지 않았다');
}
const box = () => $('production-requests');
const fbox = () => $('factory-requests');
const visible = (el) => !!el && !el.hidden && !el.classList.contains('me-off');
const menu = (key) => document.querySelector(`#meHub [data-me-item="${key}"]`);
const sheetEl = () => document.querySelector('.sg-sheet-wrap--sheet');
const dialog = () => document.querySelector('.sg-sheet-wrap--dialog');
const button = (root, label) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent === label);
const click = async (el) => {
  el.dispatchEvent(new Event('click', { bubbles: true }));
  await flush();
};
const posts = (calls, re) => calls.fetch.filter((f) => f.method === 'POST' && re.test(f.url));
const gets = (calls, pathName) =>
  calls.fetch.filter((f) => f.method === 'GET' && f.url === WORK + pathName);

afterEach(() => {
  jest.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('자리 · 이름 — 워커와 같은 값', () => {
  test('me.html — 제작 의뢰함 · 제작 의뢰는 프로젝트 관리 › 생산(제작) (둘 다 프로젝트 칸 앞), 칸은 업체 칸 안에 감춰 둔다', () => {
    const doc = new DOMParser().parseFromString(read('segan/me.html'), 'text/html');
    const keys = [...doc.querySelectorAll('#meSubProject > li[data-me-item]')].map((li) =>
      li.getAttribute('data-me-item')
    );
    expect(keys).toEqual([
      'pj-consult',
      'pj-measure', // 실측 — 상담 다음 · 설계 앞 (2026-11-21 뒤 공정 2차, 서버가 실측 단계를 쓸 때만 보인다)
      'pj-design',
      'pj-planner',
      'pj-deal',
      'pj-make',
      'pj-install',
      'pj-as',
      'pj-trash', // 휴지통 — 지운 프로젝트 · 설계 30일 (segan/trash.js, 읽었을 때만 보인다)
    ]);
    expect(doc.querySelector('[data-me-item="pj-make"] a').getAttribute('href')).toBe('#p-make');
    const parts = [...doc.getElementById('partner').children].map((el) => el.id);
    const partAt = (id) => parts.findIndex((x) => x === id);
    for (const id of ['production-requests', 'factory-requests']) {
      const el = doc.getElementById(id);
      expect(el.hasAttribute('hidden')).toBe(true);
      expect(el.closest('section').id).toBe('partner');
      expect(partAt(id)).toBeLessThan(partAt('partnerProjects'));
    }
    const srcs = [...doc.querySelectorAll('script[src]')].map((s) => s.getAttribute('src'));
    const at = (name) => srcs.findIndex((s) => s.startsWith(name + '?v='));
    for (const f of ['production-requests.js', 'factory-requests.js']) {
      expect(at(f)).toBeGreaterThan(at('partner-projects.js'));
      expect(at(f)).toBeLessThan(at('me.js'));
      expect(read('segan/sw.js')).toContain(`versioned(SCOPE + '${f}')`);
    }
  });

  test('한도 · 상태 이름 · 등급 · 24시간 · 알림 주소 = 워커 production-requests · distribution · push', async () => {
    await load();
    const P = window.SeganProduction;
    const F = window.SeganFactoryRequests;
    const common = read('workers/workflow-api/src/production-requests/common.js');
    const rules = read('workers/workflow-api/src/distribution/rules.js');
    const push = read('workers/workflow-api/src/push/messages.js');
    expect(common).toContain(`export const NOTE_MAX = ${P.NOTE_MAX};`);
    expect(common).toContain(`export const REASON_MAX = ${F.REASON_MAX};`);
    const list = (a) => '[' + a.map((x) => `'${x}'`).join(', ') + ']';
    expect(common).toContain(`REQUEST_PLANS = Object.freeze(${list(P.PLANS)});`);
    expect(rules).toContain(`export const ASSIGNMENT_TTL_HOURS = ${P.OFFER_TTL_HOURS};`);
    expect(F.OFFER_TTL_HOURS).toBe(P.OFFER_TTL_HOURS);
    expect(rules).toContain(`POOL_PLANS = Object.freeze(${list(F.POOL_PLANS)});`);
    for (const [k, v] of Object.entries(P.STATUS_LABEL))
      expect(common).toContain(`  ${k}: '${v}',`);
    expect(Object.keys(P.STATUS_LABEL)).toEqual([
      'submitted',
      'recommending',
      'recommended',
      'chosen',
      'held',
      'accepted',
      'declined',
      'expired',
      'cancelled',
    ]);
    expect(push).toContain(`PRODUCTION_REQUESTS_URL = '/segan/me.html${P.HASH}';`);
    expect(push).toContain(`FACTORY_REQUESTS_URL = '/segan/me.html${F.HASH}';`);
    expect(read('workers/workflow-api/src/planner-drafts.js')).toContain(
      'export const DRAFT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9-]{3,80}$/;'
    );
    // 품목 이름 = 워커 consult-notify.js FURNITURE_LABELS
    const notify = read('workers/workflow-api/src/consult-notify.js');
    for (const [k, v] of Object.entries(P.ITEMS)) expect(notify).toContain(`  ${k}: '${v}',`);
  });
});

describe('누가 보나 — 등급(company.plan)으로, 직책(role)과 견주지 않는다', () => {
  test('Manager 등급 업체 대표 — 프로젝트 관리 › 생산에 「제작 의뢰」, 목록 · 「제작 의뢰」 단추, 제작 의뢰함은 없다', async () => {
    const calls = await load();
    expect(visible(menu('pj-make'))).toBe(true);
    expect(menu('pj-make').querySelector('a').getAttribute('aria-current')).toBe('page'); // 옛 주소 → 그 하위 줄 (생산)
    expect(fbox().hidden).toBe(true);
    expect(visible(box())).toBe(true);
    expect($('meTitle').textContent).toBe('제작 의뢰');
    expect(box().querySelector('[data-act="new"]').textContent).toBe('제작 의뢰');
    expect(gets(calls, '/factory/production-requests')).toHaveLength(0);
    expect(calls.fetch.find((f) => f.url === WORK + '/production-requests').auth).toBe(
      'Bearer tok-1'
    );
  });

  test('Manager 등급 업체 직원 — 목록만 (서버 can_create · can_act false), 「대표 · 실장이 합니다」', async () => {
    await load({
      partner: partnerMe({ role: 'staff' }),
      list: () =>
        ok({
          ready: true,
          can_act: false,
          can_create: false,
          items: [req(R1, { can_cancel: false, can_choose: false })],
        }),
      detail: (id) => ok(detail(id, { can_cancel: false, can_choose: false })),
    });
    expect(visible(box())).toBe(true);
    expect(box().querySelector('[data-act="new"]')).toBeNull();
    expect(box().querySelector('.mk-note').textContent).toContain(
      '의뢰 · 고르기 · 제작 시작 · 거두기는 대표 · 실장이 합니다.'
    );
    await click(box().querySelector('[data-act="pick"]'));
    await until(() => box().querySelector('.me-prq-detail'));
    expect(box().querySelector('[data-act="choose"]')).toBeNull();
    expect(box().querySelector('[data-act="cancel"]')).toBeNull();
  });

  test('Expert 등급 업체의 실장(role manager) — 제작 의뢰는 묻지 않고, 제작 의뢰함만', async () => {
    const calls = await load({
      url: '/segan/me.html#factory-requests',
      partner: partnerMe({ plan: 'expert', role: 'manager' }),
    });
    expect(gets(calls, '/production-requests')).toHaveLength(0);
    expect(visible(menu('pj-make'))).toBe(true);
    expect(menu('pj-make').querySelector('a').getAttribute('aria-current')).toBe('page'); // 받은 제작 의뢰 = 생산
    expect(visible(fbox())).toBe(true);
    expect(fbox().textContent).toContain('아직 온 제작 의뢰가 없습니다.');
  });

  test('다담 공장 구성원 — 제작 의뢰함, 그린 뒤 업체 칸을 연다', async () => {
    await load({ url: '/segan/me.html#factory-requests', partner: HQ });
    expect($('partner').hidden).toBe(false);
    expect(visible(fbox())).toBe(true);
    expect(visible(menu('pj-make'))).toBe(true);
  });

  test('DB 0050 전(ready false) · 403 — 칸째 감춘다, 메뉴 줄도 없다', async () => {
    await load({ list: () => ok({ ready: false, can_act: true, can_create: true, items: [] }) });
    expect(box().hidden).toBe(true);
    expect($('mePaneNote').textContent).toBe('볼 수 있는 내용이 없습니다.');
    await load({ list: () => fail(403, 'not_member', 'x') });
    expect(box().hidden).toBe(true);
  });
});

describe('Manager — 목록 · 단계 · 추천 카드', () => {
  test('줄 — 품목 · 설계 이름 · 현장 지역 · 의뢰일 · 상태, 추천 도착이면 「추천 3곳 — 골라 주세요」', async () => {
    await load();
    const item = box().querySelector(`[data-request="${R1}"]`);
    expect(item.querySelector('.me-c-main b').textContent).toBe('싱크대 · 김고객 주방');
    expect(item.querySelector('.me-c-main small').textContent).toBe(
      '대구광역시 북구 · 의뢰 2026.11.08'
    );
    expect(item.querySelector('.me-badge').textContent).toBe('추천 도착');
    expect(item.textContent).toContain('추천 3곳 — 골라 주세요');
  });

  test('누르면 그 자리에 — 단계(지금 칸) · 의뢰 내용 · 본사 말 · 추천 카드 · 고른 기록, 못 받은 사유는 없다', async () => {
    const calls = await load();
    await click(box().querySelector(`[data-act="pick"][data-id="${R1}"]`));
    await until(() => box().querySelector('.me-prq-detail'));
    expect(gets(calls, `/production-requests/${R1}`).length).toBeGreaterThan(0);
    const d = box().querySelector('.me-prq-detail');
    const steps = [...d.querySelectorAll('.me-step')];
    expect(steps.map((s) => s.textContent)).toEqual([
      '접수',
      '본사 검토',
      '추천 도착',
      '팩토리 답',
      '제작 대기',
      '제작 요청 완료',
    ]);
    expect(d.querySelector('[aria-current="step"]').textContent).toBe('추천 도착');
    expect(steps.filter((s) => s.classList.contains('me-step--done'))).toHaveLength(3);
    expect(d.textContent).toContain('김고객 주방 · 벽 2 · 모듈 9');
    expect(d.textContent).toContain('김고객 주방 리모델링');
    expect(d.textContent).toContain('설치일2026.12.20'); // 2026-12-08 설치일 먼저
    expect(d.textContent).toContain('세 곳 모두 대구 근처입니다.');
    const cards = [...d.querySelectorAll('.me-prq-rec')];
    expect(cards.map((c) => c.querySelector('.me-prq-rec-head').textContent)).toEqual([
      '가나 공방팩토리 · 대구광역시 북구',
      '다라 가구팩토리 · 경상북도 경산시',
      '다담 공장다담 공장',
    ]);
    expect(cards[0].textContent).toContain('싱크대 · 붙박이장');
    expect(cards[0].textContent).toContain('세라믹 상판 경험이 많습니다');
    // 품목 · 지역이 다르면 확인 한 줄 — 막지 않는다 (고르기 단추는 그대로)
    expect([...cards[1].querySelectorAll('[data-hint]')].map((h) => h.textContent)).toEqual([
      '품목 확인 — 하는 품목에 「싱크대」 없음',
      '지역 확인 — 현장 대구광역시 북구 · 팩토리 경상북도 경산시',
    ]);
    expect(cards[0].querySelectorAll('[data-hint]')).toHaveLength(0);
    expect(cards[2].querySelectorAll('[data-hint]')).toHaveLength(0); // 하는 품목 · 지역을 모르면 적지 않는다
    expect(cards.every((c) => c.querySelector('[data-act="choose"]'))).toBe(true);
    // 본사가 적은 예상 가격대 · 제작 기간 — 이름 줄 바로 아래 한 줄, 적은 값만, 칸이 없는 응답은 그 줄이 없다
    expect(
      cards.map((c) => {
        const el = c.querySelector('[data-estimate]');
        return el ? el.textContent : null;
      })
    ).toEqual(['가격대 1,200만~1,500만 원 · 제작 기간 약 20일', '가격대 1,500만 원까지', null]);
    expect(
      cards[0].querySelector('.me-prq-rec-head').nextElementSibling.hasAttribute('data-estimate')
    ).toBe(true);
    expect(cards[2].textContent).not.toMatch(/가격대|제작 기간/);
    // 고른 기록 — 차례 · 이름 · 답, 사유 없음 (본사만 본다)
    expect(d.querySelector('[data-offers]').textContent).toBe(
      '1차 마바 목공 · 못 받음 · 고름 2026.11.08 11:00 · 답 2026.11.08 12:00'
    );
    expect(document.body.textContent).not.toContain('이번 달 일정이 꽉 찼습니다');
  });

  test('예상 가격대 · 제작 기간 한 줄 (순수) — 적은 값만 · 한쪽만이면 그 끝만 · 만 원으로 떨어지면 「만 원」, 본사 화면과 같은 글', async () => {
    await load();
    const P = window.SeganProduction;
    const cases = [
      [
        { price_min: 12000000, price_max: 15000000, lead_days: 20 },
        '가격대 1,200만~1,500만 원 · 제작 기간 약 20일',
      ],
      [{ price_min: 12000000, price_max: null, lead_days: null }, '가격대 1,200만 원부터'],
      [{ price_max: 15000000 }, '가격대 1,500만 원까지'],
      [{ lead_days: 20 }, '제작 기간 약 20일'],
      [
        { price_min: 15000000, price_max: 15000000, lead_days: 1 },
        '가격대 1,500만 원 · 제작 기간 약 1일',
      ],
      [{ price_min: 0, price_max: 120000000 }, '가격대 0~12,000만 원'],
      [{ price_min: 0 }, '가격대 0원부터'],
      [{ price_min: 12345678, price_max: 13000000 }, '가격대 12,345,678~1,300만 원'],
      [{ price_max: 12345678 }, '가격대 12,345,678원까지'],
      [{}, ''],
      [{ price_min: null, price_max: null, lead_days: null }, ''],
      // 모양이 틀린 값은 적지 않은 것으로 (서버는 이런 값을 주지 않는다)
      [{ price_min: -1, price_max: '15000000', lead_days: 0 }, ''],
      [{ price_min: 1.5, lead_days: 2.5 }, ''],
    ];
    for (const [f, want] of cases) expect([f, P.estimateText(f)]).toEqual([f, want]);
    // 본사 「관리 › 제작 의뢰」(segan/admin-production.js) 줄에도 같은 글
    delete window.SeganAdminProduction;
    (0, eval)(read('segan/admin-production.js'));
    for (const [f, want] of cases)
      expect([f, window.SeganAdminProduction.estimateText(f)]).toEqual([f, want]);
  });

  test('못 받음 · 답 없음 — 본사 검토 칸으로, 사유 없이 「본사가 다시 추천합니다」, 지난 추천 카드는 감춘다', async () => {
    await load({
      list: () =>
        ok({
          ready: true,
          can_act: true,
          can_create: true,
          items: [req(R1, { status: 'declined', label: '팩토리가 못 받음', can_choose: false })],
        }),
      detail: (id) =>
        ok(detail(id, { status: 'declined', label: '팩토리가 못 받음', can_choose: false })),
    });
    await click(box().querySelector('[data-act="pick"]'));
    await until(() => box().querySelector('.me-prq-detail'));
    const d = box().querySelector('.me-prq-detail');
    expect(d.querySelector('[aria-current="step"]').textContent).toBe('본사 검토');
    expect(d.querySelector('[data-status-note]').textContent).toBe(
      '고른 팩토리가 받지 못했습니다. 본사가 다시 추천합니다.'
    );
    expect(d.querySelectorAll('.me-prq-rec')).toHaveLength(0);
    expect(document.body.textContent).not.toContain('이번 달 일정이 꽉 찼습니다');
  });

  test('답 기다림 — 펼치지 않아도 줄 위에 답 기한 · 남은 시간 (목록 줄의 expires_at, 더 읽지 않는다), 고른 카드는 「고름 · 답 기다림」', async () => {
    const calls = await load({
      list: () =>
        ok({
          ready: true,
          can_act: true,
          can_create: true,
          items: [
            req(R1, {
              status: 'chosen',
              label: '팩토리 답 기다림',
              can_choose: false,
              factory: { company_id: F2, name: '다라 가구' },
              expires_at: '2026-11-10T01:00:00Z', // 한국 시간 11-10 10:00 — 22시간 남음
            }),
          ],
        }),
      detail: (id) => ok(chosenDetail(id)),
    });
    expect(gets(calls, `/production-requests/${R1}`)).toHaveLength(0); // 목록이 기한을 준다
    const item = box().querySelector(`[data-request="${R1}"]`);
    expect(item.textContent).toContain('「다라 가구」 답 기다림');
    expect(item.querySelector('[data-expires]').textContent).toBe(
      '답 기한 2026.11.10 10:00 · 남은 시간 22시간'
    );
    await click(item.querySelector('[data-act="pick"]'));
    await until(() => box().querySelector('.me-prq-detail [data-offer]'));
    expect(box().querySelector('.me-prq-detail [aria-current="step"]').textContent).toBe(
      '팩토리 답'
    );
    expect(box().querySelector('.me-prq-detail [data-offer]').textContent).toBe('고름 · 답 기다림');
    expect(box().querySelectorAll('[data-expires]')).toHaveLength(1); // 기한은 한 번만
  });
});

describe('Manager — 고르기 · 거두기 (가운데 창)', () => {
  test('「이 팩토리에 맡기기」 → 창으로 묻고 → POST choose { company_id } → 닫고 다시 읽는다', async () => {
    let state = 'recommended';
    const calls = await load({
      list: () =>
        ok({
          ready: true,
          can_act: true,
          can_create: true,
          items: [
            state === 'recommended'
              ? req(R1)
              : req(R1, {
                  status: 'chosen',
                  label: '팩토리 답 기다림',
                  can_choose: false,
                  factory: { company_id: F2, name: '다라 가구' },
                }),
          ],
        }),
      detail: (id) => ok(state === 'recommended' ? detail(id) : chosenDetail(id)),
      choose: () => {
        state = 'chosen';
        return ok({ id: R1, status: 'chosen' });
      },
    });
    await click(box().querySelector('[data-act="pick"]'));
    await until(() => box().querySelector('[data-act="choose"]'));
    const open = jest.spyOn(window.SeganShell.sheet, 'open');
    await click(box().querySelector(`[data-act="choose"][data-company="${F2}"]`));
    expect(open.mock.calls[0][0]).toMatchObject({ kind: 'dialog', title: '팩토리 고르기' });
    expect(dialog().textContent).toContain('「다라 가구」에 제작을 맡길까요?');
    expect(dialog().textContent).toContain('24시간 안에 받기 · 못 받음을 답합니다');
    // 그대로 두기 — 아무것도 보내지 않는다
    button(dialog(), '그대로 두기').click();
    await until(() => !dialog());
    expect(posts(calls, /\/choose$/)).toHaveLength(0);
    await click(box().querySelector(`[data-act="choose"][data-company="${F2}"]`));
    button(dialog(), '맡기기').click();
    await until(() => !dialog() && box().querySelector('[data-expires]'));
    expect(posts(calls, /\/choose$/).map((f) => [f.url, f.body])).toEqual([
      [WORK + `/production-requests/${R1}/choose`, { company_id: F2 }],
    ]);
    expect(box().textContent).toContain(
      '「다라 가구」에 맡겼습니다. 팩토리가 24시간 안에 답합니다.'
    );
    expect(box().querySelector('.me-badge').textContent).toBe('팩토리 답 기다림');
  });

  test('고르지 못하면(서버 422) 창 안에 서버 글, 창은 그대로', async () => {
    await load({
      choose: () => fail(422, 'not_eligible', '이 팩토리는 지금 의뢰를 받을 수 없습니다'),
    });
    await click(box().querySelector('[data-act="pick"]'));
    await until(() => box().querySelector('[data-act="choose"]'));
    await click(box().querySelector(`[data-act="choose"][data-company="${F1}"]`));
    button(dialog(), '맡기기').click();
    await until(() => !dialog().querySelector('[data-err]').hidden);
    expect(dialog().querySelector('[data-err]').textContent).toBe(
      '이 팩토리는 지금 의뢰를 받을 수 없습니다'
    );
    expect(button(dialog(), '맡기기').disabled).toBe(false);
  });

  test('「의뢰 거두기」 → 창 (답 기다림이면 팩토리 의뢰도 닫힌다는 글, 알렸다고 적지 않는다) → POST cancel', async () => {
    let gone = false;
    const calls = await load({
      list: () =>
        ok({
          ready: true,
          can_act: true,
          can_create: true,
          items: [
            gone
              ? req(R1, {
                  status: 'cancelled',
                  label: '거둠',
                  can_cancel: false,
                  can_choose: false,
                })
              : req(R1, { status: 'chosen', label: '팩토리 답 기다림', can_choose: false }),
          ],
        }),
      detail: (id) =>
        ok(
          gone
            ? detail(id, {
                status: 'cancelled',
                label: '거둠',
                can_cancel: false,
                can_choose: false,
              })
            : chosenDetail(id)
        ),
      cancel: () => {
        gone = true;
        return ok({ id: R1, status: 'cancelled' });
      },
    });
    await click(box().querySelector('[data-act="pick"]'));
    await until(() => box().querySelector('[data-act="cancel"]'));
    await click(box().querySelector('[data-act="cancel"]'));
    expect(dialog().querySelector('.sg-sheet-title').textContent).toBe('제작 의뢰 거두기');
    expect(dialog().textContent).toContain(
      '이 제작 의뢰를 거둘까요? 거둔 뒤 같은 설계로 다시 의뢰할 수 있습니다. 답을 기다리던 팩토리의 의뢰도 닫힙니다.'
    );
    expect(dialog().textContent).not.toMatch(/알림|알렸/);
    button(dialog(), '거두기').click();
    await until(() => !dialog() && box().querySelector('.me-cs-item--off'));
    expect(posts(calls, /\/cancel$/).map((f) => f.url)).toEqual([
      WORK + `/production-requests/${R1}/cancel`,
    ]);
    expect(box().textContent).toContain('제작 의뢰를 거뒀습니다.');
    expect(box().querySelector('[data-act="cancel"]')).toBeNull();
    expect(box().querySelector('.me-prq-detail [aria-current="step"]')).toBeNull(); // 거둠은 단계 칸이 없다
  });
});

describe('Manager — 「제작 의뢰」 시트', () => {
  const openSheet = async () => {
    await click(box().querySelector('[data-act="new"]'));
    await until(() => sheetEl());
    return sheetEl().querySelector('form[data-form="production"]');
  };
  const submit = async (form) => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flush();
  };

  test('설계 · 프로젝트를 읽어 시트로 — 현장 지역은 팩토리 주소, 열린 의뢰가 걸린 설계는 「의뢰 중」, 사진은 보내지 않는다', async () => {
    const calls = await load();
    const open = jest.spyOn(window.SeganShell.sheet, 'open');
    const form = await openSheet();
    expect(open.mock.calls[0][0]).toMatchObject({ kind: 'sheet', title: '제작 의뢰' });
    expect(gets(calls, '/planner/drafts')).toHaveLength(1);
    const opts = [...form.querySelectorAll('select[name="draft_id"] option')].map((o) => [
      o.value,
      o.textContent,
      o.disabled,
    ]);
    expect(opts).toEqual([
      ['', '설계 고르기', false],
      ['d-kitchen-01', '김고객 주방 · 싱크대 · 벽 2 · 모듈 9 (의뢰 중)', true],
      ['d-closet-02', '박고객 드레스룸 · 붙박이장 · 벽 3 · 모듈 12', false],
    ]);
    // 진행 중 프로젝트만
    expect(
      [...form.querySelectorAll('select[name="project_id"] option')].map((o) => o.value)
    ).toEqual(['', P1]);
    expect(form.querySelector('select[name="sido"]').value).toBe('대구광역시');
    expect(form.querySelector('select[name="gugun"]').value).toBe('북구');
    expect(form.querySelector('[data-region-note]').textContent).toBe(
      '팩토리 주소로 채웠습니다. 현장이 다르면 바꿔 주세요.'
    );
    expect(form.querySelector('[data-photo-note]').textContent).toBe(
      '고른 플래너 설계는 팩토리가 미리 받을 때 미리 보기 사본으로, 제작을 시작할 때 정식 사본으로 넘어갑니다. 현장 사진은 보내지 않습니다.'
    );
    expect(form.querySelector('textarea[name="note"]').getAttribute('maxlength')).toBe('1000');
  });

  test('설계를 고르지 않으면 보내지 않는다 → 고르면 POST — 지역 · 날짜 · 메모 · 프로젝트, 닫고 새 의뢰를 펼친다', async () => {
    let made = false;
    const calls = await load({
      list: () =>
        ok({
          ready: true,
          can_act: true,
          can_create: true,
          items: made
            ? [
                req(R2, {
                  status: 'submitted',
                  label: '접수',
                  round: 0,
                  recommendation_count: 0,
                  can_choose: false,
                }),
                req(R1),
              ]
            : [req(R1)],
        }),
      detail: (id) =>
        ok(
          id === R2
            ? detail(R2, {
                status: 'submitted',
                label: '접수',
                round: 0,
                recommendations: [],
                offers: [],
                hq_note: null,
                can_choose: false,
              })
            : detail(id)
        ),
      create: () => {
        made = true;
        return ok(req(R2, { status: 'submitted', label: '접수' }), 201);
      },
    });
    const form = await openSheet();
    await submit(form);
    expect(form.querySelector('[data-err]').textContent).toBe('의뢰할 설계를 골라 주세요.');
    expect(posts(calls, /\/production-requests$/)).toHaveLength(0);
    form.querySelector('select[name="draft_id"]').value = 'd-closet-02';
    form.querySelector('select[name="project_id"]').value = P1;
    form.querySelector('select[name="sido"]').value = '경상북도';
    form.querySelector('select[name="sido"]').dispatchEvent(new Event('change', { bubbles: true }));
    expect(form.querySelector('select[name="gugun"]').value).toBe('');
    form.querySelector('select[name="gugun"]').value = '경산시';
    form.querySelector('input[name="wanted_done_date"]').value = '2027-01-15';
    form.querySelector('textarea[name="note"]').value = '  드레스룸 거울 문  ';
    await submit(form);
    await until(() => !sheetEl() && box().querySelector('.me-prq-detail'));
    expect(posts(calls, /\/production-requests$/).map((f) => f.body)).toEqual([
      {
        draft_id: 'd-closet-02',
        project_id: P1,
        sido: '경상북도',
        gugun: '경산시',
        wanted_done_date: '2027-01-15',
        install_time: '09:00', // 시각 기본값 (2026-12-08 설치일 먼저)
        note: '드레스룸 거울 문',
      },
    ]);
    expect(box().textContent).toContain(
      '제작 의뢰를 보냈습니다. 본사가 검토해 팩토리를 추천합니다.'
    );
    expect(
      box().querySelector(`[data-act="pick"][data-id="${R2}"]`).getAttribute('aria-expanded')
    ).toBe('true');
    expect(box().querySelector('.me-prq-detail [aria-current="step"]').textContent).toBe('접수');
  });

  test('서버가 막으면(409 열린 의뢰) 시트 안에 서버 글 · 그 칸을 짚는다, 시트는 그대로', async () => {
    await load({
      create: () => fail(409, 'open_request', '이 설계로 이미 열린 제작 의뢰가 있습니다'),
    });
    const form = await openSheet();
    form.querySelector('select[name="draft_id"]').value = 'd-closet-02';
    form.querySelector('input[name="wanted_done_date"]').value = '2027-01-15';
    await submit(form);
    await until(() => !form.querySelector('[data-err]').hidden);
    expect(form.querySelector('[data-err]').textContent).toBe(
      '이 설계로 이미 열린 제작 의뢰가 있습니다'
    );
    expect(form.querySelector('select[name="draft_id"]').getAttribute('aria-invalid')).toBe('true');
    expect(sheetEl()).not.toBeNull();
    expect(form.querySelector('button[type="submit"]').disabled).toBe(false);
  });

  test('저장한 설계가 없으면 안내만 (보내기 단추 없음), 설계를 못 읽으면 시트를 열지 않고 한 줄', async () => {
    await load({ drafts: () => ok({ items: [], count: 0 }) });
    let form = await openSheet();
    expect(form.textContent).toContain(
      '저장한 플래너 설계가 없습니다. 설계(플래너)에서 먼저 저장해 주세요.'
    );
    expect(form.querySelector('button[type="submit"]')).toBeNull();
    await load({ drafts: () => fail(403, 'not_member', 'x') });
    await click(box().querySelector('[data-act="new"]'));
    await until(() => box().textContent.includes('플래너 설계를 불러오지 못했습니다.'));
    expect(sheetEl()).toBeNull();
  });

  test('본문 검사 (순수) — 서버와 같은 규칙', async () => {
    await load();
    const P = window.SeganProduction;
    expect(P.bodyOf({ draft_id: '' })).toEqual({
      error: '의뢰할 설계를 골라 주세요.',
      field: 'draft_id',
    });
    expect(P.bodyOf({ draft_id: 'd-1' }).field).toBe('draft_id'); // 4자 미만
    expect(P.bodyOf({ draft_id: 'd-closet-02' }, { 'd-closet-02': true }).error).toBe(
      '이 설계로 이미 열린 제작 의뢰가 있습니다.'
    );
    expect(P.bodyOf({ draft_id: 'd-closet-02', gugun: '북구' }).field).toBe('sido');
    expect(P.bodyOf({ draft_id: 'd-closet-02', wanted_done_date: '2027/01/15' }).field).toBe(
      'wanted_done_date'
    );
    // 설치일 먼저 (2026-12-08) — 설치일 필수 · 시각 HH:MM
    const W = { wanted_done_date: '2027-01-15', install_time: '09:00' };
    expect(P.bodyOf({ draft_id: 'd-closet-02' })).toEqual({
      error: '설치일을 골라 주세요 — 팩토리가 이 날을 보고 받을지 정합니다.',
      field: 'wanted_done_date',
    });
    expect(P.bodyOf({ draft_id: 'd-closet-02', wanted_done_date: '2027-01-15', install_time: '9시' }).field).toBe(
      'install_time'
    );
    expect(P.bodyOf({ ...W, draft_id: 'd-closet-02', note: '가'.repeat(1001) }).field).toBe('note');
    expect(P.bodyOf({ ...W, draft_id: 'd-closet-02', note: '가'.repeat(1000) }).body.note).toHaveLength(
      1000
    );
    expect(P.bodyOf({ ...W, draft_id: 'd-closet-02', project_id: '', sido: '', note: ' ' })).toEqual({
      body: { draft_id: 'd-closet-02', ...W },
    });
    expect(
      P.busyDrafts([
        req(R1),
        req(R2, { status: 'accepted', draft: { id: 'd-x-9' } }),
        req(R2, { status: 'cancelled', draft: { id: 'd-y-9' } }),
      ])
    ).toEqual({
      'd-kitchen-01': true,
    });
    expect(P.stepIndex('cancelled')).toBe(-1);
    expect(
      P.hintsOf({ item_label: '싱크대', sido: '대구광역시' }, { items: [], region: '' })
    ).toEqual([]);
  });
});

describe('팩토리 — 제작 의뢰함', () => {
  const factoryOf =
    (items, can_act = true) =>
    () =>
      ok({ ready: true, can_act, items });
  const loadF = (extra = {}) =>
    load({
      url: '/segan/me.html#factory-requests',
      partner: partnerMe({ plan: 'agent' }),
      ...extra,
    });

  test('답할 의뢰가 먼저 — 업체 · 품목 · 지역 · 고른 때 · 답 기한 · 남은 시간 · 의뢰 내용, 미리 받기 · 못 받음', async () => {
    const O2 = '55555555-5555-4555-8555-555555555552';
    await loadF({
      factory: factoryOf([
        offer('55555555-5555-4555-8555-555555555551', {
          state: 'declined',
          note: null,
          design: null,
          can_act: false,
          responded_at: '2026-11-08T03:00:00Z',
        }),
        offer(O2),
      ]),
    });
    expect($('meTitle').textContent).toBe('제작 의뢰함');
    const rows = [...fbox().querySelectorAll('[data-offer]')];
    expect(rows.map((r) => r.getAttribute('data-offer'))).toEqual([
      O2,
      '55555555-5555-4555-8555-555555555551',
    ]);
    const first = rows[0];
    expect(first.querySelector('.me-c-main b').textContent).toBe('가나 인테리어 · 싱크대');
    expect(first.querySelector('.me-c-main small').textContent).toBe(
      '대구광역시 북구 · 고름 2026.11.09 10:00'
    );
    expect(first.querySelector('.me-badge').textContent).toBe('새 의뢰');
    expect(first.querySelector('[data-expires]').textContent).toBe(
      '답 기한 2026.11.10 10:00 · 남은 시간 22시간'
    );
    expect(first.textContent).toContain('김고객 주방 · 벽 2 · 모듈 9');
    expect(first.textContent).toContain('상판은 세라믹으로 생각합니다');
    expect([...first.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      '미리 받기',
      '못 받음',
      '제작의뢰서 미리보기',
    ]);
    expect(fbox().querySelector('.me-prq-past').textContent).toBe('지난 의뢰');
    expect(rows[1].classList.contains('me-cs-item--off')).toBe(true);
    expect(rows[1].querySelectorAll('button')).toHaveLength(0);
  });

  test('직원 — 단추 없이 「미리 받기 · 못 받음은 대표 · 실장이 합니다」', async () => {
    await loadF({
      partner: partnerMe({ plan: 'agent', role: 'staff' }),
      factory: factoryOf([offer(R1, { can_act: false })], false),
    });
    expect(fbox().querySelectorAll('button')).toHaveLength(0);
    expect(fbox().querySelector('.mk-note').textContent).toContain(
      '미리 받기 · 못 받음은 대표 · 실장이 합니다.'
    );
  });

  test('기한이 지났는데 아직 답 기다림(cron 전) — 「시간 지남」, 단추 없음', async () => {
    await loadF({ factory: factoryOf([offer(R1, { expires_at: '2026-11-09T02:59:00Z' })]) });
    const row = fbox().querySelector('[data-offer]');
    expect(row.querySelector('.me-badge').textContent).toBe('시간 지남');
    expect(row.textContent).toContain('답할 시간(24시간)이 지났습니다. 본사가 다시 추천합니다.');
    expect(row.querySelectorAll('button')).toHaveLength(0);
  });

  test('DB 0088 전 서버 — 미리 받기 → POST accept → 답에 status 가 없으면 바로 받음: 「프로젝트와 플래너 설계 사본을 만들었습니다」, 프로젝트 칸도 다시 읽는다', async () => {
    let accepted = false;
    const calls = await loadF({
      factory: () =>
        factoryOf([
          accepted
            ? offer(R1, {
                state: 'accepted',
                can_act: false,
                project_id: P2,
                draft_id: `pr-${R1}`,
                responded_at: '2026-11-09T03:00:00Z',
              })
            : offer(R1),
        ])(),
      accept: (id) => {
        accepted = true;
        return ok({ request_id: id, customer_id: 'c9', project_id: P2, draft_id: `pr-${id}` });
      },
    });
    const before = gets(calls, '/company/projects').length;
    await click(button(fbox(), '미리 받기'));
    await until(() =>
      fbox().textContent.includes('받았습니다. 프로젝트와 플래너 설계 사본을 만들었습니다.')
    );
    expect(posts(calls, /\/accept$/).map((f) => f.url)).toEqual([
      WORK + `/factory/production-requests/${R1}/accept`,
    ]);
    const row = fbox().querySelector('[data-offer]');
    expect(row.querySelector('.me-badge').textContent).toBe('받음');
    expect(row.querySelector('a[href="#partner-projects"]').textContent).toBe('프로젝트 보기');
    expect(row.querySelector('[data-act="copy"]')).toBeNull();
    await until(() => gets(calls, '/company/projects').length > before);
  });

  test('받은 의뢰에 설계 사본이 빠졌으면 「설계 사본 다시 만들기」 → 같은 받기를 다시 보낸다', async () => {
    const calls = await loadF({
      factory: factoryOf([
        offer(R1, { state: 'accepted', can_act: false, project_id: P2, draft_id: null }),
      ]),
    });
    const row = fbox().querySelector('[data-offer]');
    expect(row.textContent).toContain('설계 사본이 아직 없습니다.');
    await click(row.querySelector('[data-act="copy"]'));
    await until(() => posts(calls, /\/accept$/).length === 1);
    await until(() => fbox().textContent.includes('설계 사본을 만들었습니다.'));
  });

  test('못 받음 — 그 자리에 사유 칸(적지 않아도 됨 · 본사만 봄), 빈 칸은 사유 없이, 500자 넘으면 보내지 않는다', async () => {
    let gone = false;
    const sent = [];
    const calls = await loadF({
      factory: () =>
        factoryOf([
          gone
            ? offer(R1, { state: 'declined', can_act: false, note: null, design: null })
            : offer(R1),
        ])(),
      decline: (body, id) => {
        sent.push(body);
        gone = true;
        return ok({ request_id: id, status: 'declined' });
      },
    });
    await click(button(fbox(), '못 받음'));
    const form = fbox().querySelector('[data-form="decline"]');
    expect(form.querySelector('label span').textContent).toBe('못 받는 사유 (적지 않아도 됩니다)');
    expect(form.querySelector('[data-reason-note]').textContent).toBe(
      '사유는 다담 본사만 봅니다. 의뢰한 업체에는 보이지 않습니다.'
    );
    form.querySelector('textarea').value = '가'.repeat(501);
    await click(button(form, '못 받음 보내기'));
    expect(form.querySelector('[data-err]').textContent).toBe('사유는 500자까지 적을 수 있습니다.');
    expect(posts(calls, /\/decline$/)).toHaveLength(0);
    form.querySelector('textarea').value = '   ';
    await click(button(form, '못 받음 보내기'));
    await until(() => fbox().textContent.includes('못 받음으로 돌려보냈습니다.'));
    expect(sent).toEqual([{}]);
    expect(fbox().querySelector('.me-badge').textContent).toBe('못 받음');
  });

  test('못 받음 사유 — 적으면 { reason } 으로, 그사이 거둬졌으면(409) 그 줄에 서버 글', async () => {
    const sent = [];
    await loadF({
      factory: factoryOf([offer(R1)]),
      decline: (body) => {
        sent.push(body);
        return fail(409, 'not_open', '이미 답했거나 거둬진 의뢰입니다');
      },
    });
    await click(button(fbox(), '못 받음'));
    fbox().querySelector('[data-form="decline"] textarea').value = ' 이번 달 일정이 꽉 찼습니다 ';
    await click(button(fbox(), '못 받음 보내기'));
    await until(() => fbox().textContent.includes('이미 답했거나 거둬진 의뢰입니다'));
    expect(sent).toEqual([{ reason: '이번 달 일정이 꽉 찼습니다' }]);
    expect(fbox().querySelector('[data-form="decline"]')).toBeNull();
  });

  test('거둔 의뢰 — 「의뢰한 업체가 거둔 의뢰입니다」, 의뢰 내용 없이 흐리게', async () => {
    await loadF({
      factory: factoryOf([
        offer(R1, { state: 'cancelled', can_act: false, note: null, design: null }),
      ]),
    });
    const row = fbox().querySelector('[data-offer]');
    expect(row.querySelector('.me-badge').textContent).toBe('거둠');
    expect(row.textContent).toContain('의뢰한 업체가 거둔 의뢰입니다.');
    expect(row.classList.contains('me-cs-item--off')).toBe(true);
  });

  test('본문 검사 (순수)', async () => {
    await loadF();
    const F = window.SeganFactoryRequests;
    expect(F.declineBodyOf('')).toEqual({ body: {} });
    expect(F.declineBodyOf(' 사유 ')).toEqual({ body: { reason: '사유' } });
    expect(F.declineBodyOf('가'.repeat(501)).error).toBeTruthy();
    expect(F.isOpen(offer(R1), NOW)).toBe(true);
    expect(F.isOpen(offer(R1, { expires_at: '2026-11-09T03:00:00Z' }), NOW)).toBe(false);
    expect(F.leftText('2026-11-09T03:30:00Z', NOW)).toBe('남은 시간 30분');
    expect(F.leftText('2026-11-09T05:15:00Z', NOW)).toBe('남은 시간 2시간 15분');
    expect(F.listOf({ success: true, data: { ready: false, items: [] } })).toBeNull();
    expect(F.canSee({ company: company({ plan: 'manager', role: 'manager' }) })).toBe(false);
    expect(F.canSee({ company: company({ plan: 'expert', role: 'staff' }) })).toBe(true);
  });
});

describe('Manager — 제작 대기 · 제작 시작(계약금 완료) (2026-12-02, DB 0088)', () => {
  const loadHeld = (row, det, extra = {}) =>
    load({
      list: () => ok({ ready: true, can_act: true, can_create: true, items: [row] }),
      detail: () => ok(det),
      ...extra,
    });

  test('순수 값 — 며칠째 · 제작 대기 한 줄 · 상태 글', async () => {
    await load();
    const P = window.SeganProduction;
    expect(P.STEPS.map((x) => x[0])).toEqual([
      'submitted',
      'recommending',
      'recommended',
      'chosen',
      'held',
      'accepted',
    ]);
    expect(P.stepIndex('held')).toBe(4);
    expect(P.stepIndex('accepted')).toBe(5);
    expect(P.OFFER_LABEL.held).toBe('미리 받음');
    expect(P.sinceText('2026-11-09T01:00:00Z', NOW)).toBe('오늘');
    expect(P.sinceText('2026-11-06T02:00:00Z', NOW)).toBe('3일째');
    expect(P.sinceText('', NOW)).toBe('');
    expect(P.heldText(heldReq(R1), NOW)).toBe(
      '「다라 가구」 미리 받음 · 제작 대기 · 3일째 · 계약금 전'
    );
    expect(P.heldText(heldReq(R1, { deposit_paid: true }), NOW)).toBe(
      '「다라 가구」 미리 받음 · 제작 대기 · 3일째 · 계약금 완료 — 제작 시작을 눌러 주세요'
    );
    // 계약금을 모르면(수주가 아직 없다 등) 그 말은 뺀다
    expect(P.heldText(heldReq(R1, { deposit_paid: null, factory: null }), NOW)).toBe(
      '미리 받음 · 제작 대기 · 3일째'
    );
    expect(P.statusNote(heldReq(R1))).toContain('계약금 받은 날을 적은 뒤');
    expect(P.statusNote(heldReq(R1, { deposit_paid: true }))).toContain('계약금도 들어왔습니다');
    expect(P.statusNote({ status: 'nope' })).toBe('');
    expect(read('segan/shell.css')).toContain('.me-steps--6 {');
  });

  test('제작 대기 — 줄 위에 「미리 받음 · 제작 대기 · n일째 · 계약금 전」, 펼치면 단계 「제작 대기」 · 「제작 시작(계약금 완료)」 단추 · 고른 카드 「고름 · 미리 받음」', async () => {
    await loadHeld(heldReq(R1), heldDetail(R1));
    const item = box().querySelector(`[data-request="${R1}"]`);
    expect(item.querySelector('.me-badge').textContent).toBe('제작 대기');
    expect(item.querySelector('[data-held]').textContent).toBe(
      '「다라 가구」 미리 받음 · 제작 대기 · 3일째 · 계약금 전'
    );
    expect(item.querySelector('[data-expires]')).toBeNull(); // 제작 대기에는 기한이 없다
    await click(item.querySelector('[data-act="pick"]'));
    await until(() => box().querySelector('.me-prq-detail'));
    const d = box().querySelector('.me-prq-detail');
    expect(d.querySelectorAll('.me-step')).toHaveLength(6);
    expect(d.querySelector('.me-steps').classList.contains('me-steps--6')).toBe(true);
    expect(d.querySelector('[aria-current="step"]').textContent).toBe('제작 대기');
    expect(d.querySelector('[data-status-note]').textContent).toContain(
      '고른 팩토리가 미리 받아 설계를 보고 있습니다.'
    );
    expect(d.querySelector('[data-act="start"]').textContent).toBe('제작 시작(계약금 완료)');
    expect(d.querySelector('[data-offer]').textContent).toBe('고름 · 미리 받음');
    expect(d.querySelector('[data-act="choose"]')).toBeNull();
  });

  test('직원 · 옛 서버(can_start 없음) — 제작 시작 단추가 없다', async () => {
    await loadHeld(
      heldReq(R1, { can_start: false, can_cancel: false }),
      heldDetail(R1, { can_start: false, can_cancel: false })
    );
    await click(box().querySelector('[data-act="pick"]'));
    await until(() => box().querySelector('.me-prq-detail'));
    expect(box().querySelector('[data-act="start"]')).toBeNull();
    const old = heldDetail(R1);
    delete old.can_start;
    await loadHeld(heldReq(R1), old);
    await click(box().querySelector('[data-act="pick"]'));
    await until(() => box().querySelector('.me-prq-detail'));
    expect(box().querySelector('[data-act="start"]')).toBeNull();
  });

  test('제작 시작 → 가운데 창으로 한 번 묻고 → POST start → 「제작 요청 완료」, 목록을 다시 읽는다', async () => {
    let started = false;
    const calls = await loadHeld(null, null, {
      list: () =>
        ok({
          ready: true,
          can_act: true,
          can_create: true,
          items: [
            started
              ? req(R1, {
                  status: 'accepted',
                  label: '제작 요청 완료',
                  can_choose: false,
                  can_cancel: false,
                  factory: { company_id: F2, name: '다라 가구' },
                })
              : heldReq(R1, { deposit_paid: true }),
          ],
        }),
      detail: () =>
        ok(
          started
            ? heldDetail(R1, {
                status: 'accepted',
                label: '제작 요청 완료',
                can_start: false,
                can_cancel: false,
              })
            : heldDetail(R1, { deposit_paid: true })
        ),
      start: (id) => {
        started = true;
        return ok({ id, status: 'accepted' });
      },
    });
    await click(box().querySelector('[data-act="pick"]'));
    await until(() => box().querySelector('[data-act="start"]'));
    expect(box().querySelector('[data-status-note]').textContent).toContain(
      '계약금도 들어왔습니다'
    );
    await click(box().querySelector('[data-act="start"]'));
    await until(() => dialog());
    expect(posts(calls, /\/start$/)).toHaveLength(0); // 묻기 전에는 보내지 않는다
    expect(dialog().textContent).toContain('「다라 가구」에 제작을 시작할까요?');
    expect(dialog().textContent).toContain('그 뒤에는 의뢰를 거둘 수 없습니다');
    await click(dialog().querySelector('[data-confirm="yes"]'));
    await until(() =>
      box().textContent.includes('제작 요청 완료 — 설계 사본이 팩토리로 넘어갔습니다.')
    );
    expect(posts(calls, /\/start$/).map((f) => [f.url, f.body])).toEqual([
      [WORK + `/production-requests/${R1}/start`, undefined],
    ]);
    expect(box().querySelector(`[data-request="${R1}"] .me-badge`).textContent).toBe(
      '제작 요청 완료'
    );
    expect(box().querySelector('[data-act="start"]')).toBeNull();
  });

  test('계약금 전(409 deposit_required) — 서버 글을 창 안에 적고 창은 그대로, 의뢰는 그대로 제작 대기', async () => {
    const calls = await loadHeld(heldReq(R1), heldDetail(R1), {
      start: () =>
        fail(409, 'deposit_required', '계약금 받은 날을 먼저 적어 주세요 (수주 창 › 수금).'),
    });
    await click(box().querySelector('[data-act="pick"]'));
    await until(() => box().querySelector('[data-act="start"]'));
    await click(box().querySelector('[data-act="start"]'));
    await until(() => dialog());
    await click(dialog().querySelector('[data-confirm="yes"]'));
    await until(() => dialog() && !dialog().querySelector('[data-err]').hidden);
    expect(dialog().querySelector('[data-err]').textContent).toBe(
      '계약금 받은 날을 먼저 적어 주세요 (수주 창 › 수금).'
    );
    expect(posts(calls, /\/start$/)).toHaveLength(1);
    expect(box().querySelector(`[data-request="${R1}"] .me-badge`).textContent).toBe('제작 대기');
  });

  test('그사이 바뀜(409 not_held) — 창을 닫고 그 줄에 서버 글, 목록을 다시 읽는다', async () => {
    const calls = await loadHeld(heldReq(R1), heldDetail(R1), {
      start: () => fail(409, 'not_held', '제작 대기인 의뢰가 아닙니다.'),
    });
    await click(box().querySelector('[data-act="pick"]'));
    await until(() => box().querySelector('[data-act="start"]'));
    const before = gets(calls, '/production-requests').length;
    await click(box().querySelector('[data-act="start"]'));
    await until(() => dialog());
    await click(dialog().querySelector('[data-confirm="yes"]'));
    await until(() => box().textContent.includes('제작 대기인 의뢰가 아닙니다.'));
    expect(gets(calls, '/production-requests').length).toBeGreaterThan(before);
  });

  test('제작 대기에서 거두기 — 「미리 받은 팩토리의 제작 대기도 풀립니다」', async () => {
    const calls = await loadHeld(heldReq(R1), heldDetail(R1));
    await click(box().querySelector('[data-act="pick"]'));
    await until(() => box().querySelector('[data-act="cancel"]'));
    await click(box().querySelector('[data-act="cancel"]'));
    await until(() => dialog());
    expect(dialog().textContent).toContain('미리 받은 팩토리의 제작 대기도 풀립니다.');
    expect(posts(calls, /\/cancel$/)).toHaveLength(0);
  });
});

describe('팩토리 — 미리 받기 · 제작 대기 (2026-12-02, DB 0088)', () => {
  const O1 = '55555555-5555-4555-8555-555555555561';
  const heldOffer = (extra = {}) =>
    offer(O1, {
      state: 'held',
      expires_at: null,
      responded_at: '2026-11-07T02:00:00Z', // 2일 1시간 전
      can_act: false,
      can_decline: true,
      preview_draft_id: `pv-${O1}`,
      ...extra,
    });
  const loadF = (extra = {}) =>
    load({
      url: '/segan/me.html#factory-requests',
      partner: partnerMe({ plan: 'agent' }),
      ...extra,
    });
  const items = (list, can_act = true) => ok({ ready: true, can_act, items: list });

  test('순수 값 — 셋으로 나누기 · 며칠째 · 플래너 주소', async () => {
    await loadF();
    const F = window.SeganFactoryRequests;
    const parts = F.splitItems(
      [offer(R1), heldOffer(), offer(R2, { state: 'declined', can_act: false })],
      NOW
    );
    expect(parts.open.map((x) => x.id)).toEqual([R1]);
    expect(parts.held.map((x) => x.id)).toEqual([O1]);
    expect(parts.past.map((x) => x.id)).toEqual([R2]);
    expect(F.isHeld(heldOffer())).toBe(true);
    expect(F.isHeld(offer(R1))).toBe(false);
    expect(F.heldSinceText('2026-11-07T02:00:00Z', NOW)).toBe('제작 대기 2일째');
    expect(F.heldSinceText('2026-11-09T02:00:00Z', NOW)).toBe('제작 대기 오늘');
    expect(F.heldSinceText(null, NOW)).toBe('');
    const base = window.SeganShell.ROLE_LINKS.find((l) => l.key === 'planner').href;
    expect(F.plannerDraftUrl(`pv-${O1}`)).toBe(base + `?draft=pv-${O1}`);
    for (const bad of ['', null, 'a', 'x y z w', '-abcd', 'abcd?x=1', 'ab/cd', 'a'.repeat(82)])
      expect(F.plannerDraftUrl(bad)).toBe('');
    expect(F.STATE_LABEL.held).toBe('제작 대기');
  });

  test('미리 받기 → POST accept → 답 status held: 「미리 받았습니다」, 프로젝트 칸은 다시 읽지 않는다 → 「제작 대기 · 계약금 전」 칸에 미리 보기 설계 열기 · 못 받음', async () => {
    let held = false;
    const calls = await loadF({
      factory: () =>
        items([held ? heldOffer({ responded_at: '2026-11-09T03:00:00Z' }) : offer(O1)]),
      accept: (id) => {
        held = true;
        return ok({ request_id: id, status: 'held', preview_draft_id: `pv-${id}` });
      },
    });
    const before = gets(calls, '/company/projects').length;
    await click(button(fbox(), '미리 받기'));
    await until(() =>
      fbox().textContent.includes('미리 받았습니다. 미리 보기 설계를 먼저 열어 볼 수 있습니다.')
    );
    expect(posts(calls, /\/accept$/).map((f) => f.url)).toEqual([
      WORK + `/factory/production-requests/${O1}/accept`,
    ]);
    expect(fbox().querySelector('[data-held-title]').textContent).toBe('제작 대기 · 계약금 전');
    const row = fbox().querySelector('[data-offer]');
    expect(row.querySelector('.me-badge').textContent).toBe('제작 대기');
    expect(row.classList.contains('me-cs-item--off')).toBe(false);
    expect(row.querySelector('[data-expires]')).toBeNull();
    expect(row.querySelector('[data-held]').textContent).toContain(
      '제작 대기 오늘 · 미리 받은 의뢰입니다.'
    );
    const base = window.SeganShell.ROLE_LINKS.find((l) => l.key === 'planner').href;
    const a = row.querySelector('a[data-preview]');
    expect(a.textContent).toBe('미리 보기 설계 열기');
    expect(a.getAttribute('href')).toBe(base + `?draft=pv-${O1}`);
    expect([...row.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['제작의뢰서 미리보기', '못 받음']);
    expect(row.querySelector('a[href="#partner-projects"]')).toBeNull(); // 프로젝트는 제작 시작 뒤에
    await flush();
    expect(gets(calls, '/company/projects').length).toBe(before);
  });

  test('제작 대기에서 못 받음 — 사유 칸 → POST decline → 지난 의뢰로', async () => {
    let declined = false;
    const calls = await loadF({
      factory: () =>
        items([
          declined
            ? offer(O1, {
                state: 'declined',
                can_act: false,
                can_decline: false,
                design: null,
                note: null,
              })
            : heldOffer(),
        ]),
      decline: (body, id) => {
        declined = true;
        return ok({ request_id: id, status: 'declined' });
      },
    });
    await click(button(fbox(), '못 받음'));
    const form = fbox().querySelector('[data-form="decline"]');
    expect(form.getAttribute('data-id')).toBe(O1);
    expect(fbox().querySelector('a[data-preview]')).toBeNull(); // 사유를 적는 동안은 사유 칸만
    form.querySelector('textarea').value = '자재가 맞지 않습니다';
    await click(button(fbox(), '못 받음 보내기'));
    await until(() => fbox().textContent.includes('못 받음으로 돌려보냈습니다.'));
    expect(posts(calls, /\/decline$/).map((f) => [f.url, f.body])).toEqual([
      [WORK + `/factory/production-requests/${O1}/decline`, { reason: '자재가 맞지 않습니다' }],
    ]);
    expect(fbox().querySelector('[data-held-title]')).toBeNull();
    expect(fbox().querySelector('[data-offer] .me-badge').textContent).toBe('못 받음');
  });

  test('미리 보기 설계가 빠졌으면 「미리 보기 다시 만들기」 → 같은 받기를 다시 보낸다', async () => {
    let made = false;
    const calls = await loadF({
      factory: () => items([heldOffer(made ? {} : { preview_draft_id: null })]),
      accept: (id) => {
        made = true;
        return ok({ request_id: id, status: 'held', preview_draft_id: `pv-${id}` });
      },
    });
    const row = fbox().querySelector('[data-offer]');
    expect(row.querySelector('[data-held]').textContent).toContain(
      '미리 보기 설계가 아직 없습니다.'
    );
    expect(row.querySelector('a[data-preview]')).toBeNull();
    await click(row.querySelector('[data-act="preview"]'));
    await until(() => fbox().textContent.includes('미리 보기 설계를 만들었습니다.'));
    expect(posts(calls, /\/accept$/)).toHaveLength(1);
    expect(fbox().querySelector('a[data-preview]')).not.toBeNull();
    expect(fbox().querySelector('[data-act="preview"]')).toBeNull();
  });

  test('직원 — 제작 대기를 보기만 (미리 보기 설계 열기는 된다, 못 받음 · 다시 만들기는 없다)', async () => {
    await loadF({
      partner: partnerMe({ plan: 'agent', role: 'staff' }),
      factory: () => items([heldOffer({ can_decline: false })], false),
    });
    const row = fbox().querySelector('[data-offer]');
    expect(row.querySelector('a[data-preview]')).not.toBeNull();
    // 제작의뢰서는 구성원 누구나 연다
    expect([...row.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['제작의뢰서 미리보기']);
  });
});

describe('팩토리 — 받은 의뢰의 진행 단계 · 고객 · 완료 보고 (2026-12-03, DB 0097)', () => {
  const O1 = '55555555-5555-4555-8555-555555555571';
  /** 받은 의뢰 한 줄 (워커 factory.js listFactoryRequests + stage.js factoryExtrasOf) */
  const acceptedOffer = (extra = {}) =>
    offer(O1, {
      state: 'accepted',
      expires_at: null,
      responded_at: '2026-11-07T02:00:00Z',
      can_act: false,
      can_decline: false,
      project_id: P2,
      draft_id: `pr-${O1}`,
      work_stage: null,
      stage_at: null,
      installed_at: null,
      done_at: null,
      next_stages: ['in_production', 'shipped', 'installed'],
      can_stage: true,
      can_report: true,
      install: null,
      customer: {
        name: '김고객',
        phone: '010-1234-5678',
        address: '대구광역시 북구 산격동 1-2 101호',
      },
      report: null,
      ...extra,
    });
  const loadF = (extra = {}) =>
    load({
      url: '/segan/me.html#factory-requests',
      partner: partnerMe({ plan: 'agent' }),
      ...extra,
    });
  const items = (list, can_act = true) => ok({ ready: true, can_act, items: list });
  const row = () => fbox().querySelector(`[data-offer="${O1}"]`);
  const labels = (root) => [...root.querySelectorAll('button')].map((b) => b.textContent);

  test('제작 중 묶음 (2026-12-04 4차) — 완료 보고 전 받은 의뢰는 「제작 대기」 다음 「제작 중」, 완료 보고 · 못 받음은 「지난 의뢰」. work_stage 칸이 없는 옛 서버 줄은 지난 의뢰', async () => {
    const H1 = '55555555-5555-4555-8555-555555555581';
    const A2 = '55555555-5555-4555-8555-555555555582';
    const A3 = '55555555-5555-4555-8555-555555555583';
    const D1 = '55555555-5555-4555-8555-555555555584';
    const held = offer(H1, { state: 'held', expires_at: null, can_act: false, can_decline: true, responded_at: '2026-11-08T02:00:00Z' });
    const making = acceptedOffer({ work_stage: 'in_production', stage_at: '2026-11-08T05:00:00Z', next_stages: ['shipped', 'installed'] });
    const fresh = { ...acceptedOffer(), id: A2 }; // 받음 (work_stage null)
    const done = { ...acceptedOffer({ work_stage: 'done', next_stages: [], can_stage: false, can_report: false }), id: A3 };
    const declined = offer(D1, { state: 'declined', note: null, design: null, can_act: false });
    await loadF({ factory: () => items([declined, done, making, offer(R1), fresh, held]) });
    const F = window.SeganFactoryRequests;
    const parts = F.splitItems([declined, done, making, offer(R1, { expires_at: '2026-11-10T01:00:00Z' }), fresh, held], NOW);
    expect(parts.open.map((x) => x.id)).toEqual([R1]);
    expect(parts.held.map((x) => x.id)).toEqual([H1]);
    expect(parts.making.map((x) => x.id)).toEqual([O1, A2]);
    expect(parts.past.map((x) => x.id)).toEqual([D1, A3]);
    // 옛 서버(DB 0097 전) — 받은 줄에 work_stage 칸 자체가 없다 → 예전처럼 지난 의뢰
    const legacy = offer(R2, { state: 'accepted', expires_at: null, can_act: false });
    expect('work_stage' in legacy).toBe(false);
    expect(F.isMaking(legacy)).toBe(false);
    expect(F.splitItems([legacy], NOW).past.map((x) => x.id)).toEqual([R2]);
    expect(F.isMaking(making)).toBe(true);
    expect(F.isMaking(fresh)).toBe(true);
    expect(F.isMaking(done)).toBe(false);
    expect(F.isMaking(held)).toBe(false);
    // 화면 — 묶음 제목 차례와 줄 차례
    expect([...fbox().querySelectorAll('.me-pt-title')].map((t) => t.textContent)).toEqual([
      '제작 대기 · 계약금 전',
      '제작 중',
      '지난 의뢰',
    ]);
    expect(fbox().querySelector('[data-making-title]').textContent).toBe('제작 중');
    expect([...fbox().querySelectorAll('[data-offer]')].map((r) => r.getAttribute('data-offer'))).toEqual([R1, H1, O1, A2, D1, A3]);
    const makingList = fbox().querySelector('[data-making-title]').nextElementSibling;
    expect([...makingList.querySelectorAll('[data-offer]')].map((r) => r.getAttribute('data-offer'))).toEqual([O1, A2]);
    // 제작 중이 없으면 제목도 없다
    await loadF({ factory: () => items([done, legacy]) });
    expect(fbox().querySelector('[data-making-title]')).toBeNull();
    expect([...fbox().querySelectorAll('.me-pt-title')].map((t) => t.textContent)).toEqual(['지난 의뢰']);
  }, 30000);

  test('순수 값 — 단계 칸 · 단추 · 설치 날 글 · 전화 주소 · 보고 칸 검사', async () => {
    await loadF();
    const F = window.SeganFactoryRequests;
    expect(F.WORK_STEPS.map((s) => s[1])).toEqual([
      '받음',
      '생산 중',
      '출고',
      '설치 완료',
      '완료 보고',
    ]);
    expect(F.stageIndex(null)).toBe(0);
    expect(F.stageIndex('shipped')).toBe(2);
    expect(F.stageIndex('done')).toBe(4);
    expect(F.stageLabel('installed')).toBe('설치 완료');
    expect(F.STAGE_BUTTON).toEqual({
      in_production: '생산 시작',
      shipped: '출고',
      installed: '설치 완료',
    });
    // 진행 단계가 있는 받은 의뢰 — DB 0097 전 서버(단계 칸 비었음)면 아니다
    expect(F.isStaged(acceptedOffer())).toBe(true);
    expect(F.isStaged(acceptedOffer({ work_stage: 'done', next_stages: [] }))).toBe(true);
    expect(F.isStaged(acceptedOffer({ next_stages: [], can_stage: false }))).toBe(false);
    expect(F.isStaged(offer(R1, { state: 'accepted' }))).toBe(false);
    expect(F.isStaged(offer(R1))).toBe(false);
    expect(F.stageMoves(acceptedOffer({ next_stages: ['shipped', 'done', 'x'] }))).toEqual([
      'shipped',
    ]);
    expect(F.stageMoves(acceptedOffer({ can_stage: false }))).toEqual([]);
    // 설치 날 — 한국 시간 날짜 · 요일, 고객 변경 요청이 확인보다 앞선다
    expect(F.installText(null)).toBe('아직 정하지 않음 — 영업 사원이 정합니다');
    expect(F.installText({ scheduled_at: '2026-12-10T00:00:00Z' })).toBe('설치 예정 12.10(목)');
    expect(
      F.installText({
        scheduled_at: '2026-12-09T15:30:00Z',
        customer_confirmed_at: '2026-12-01T00:00:00Z',
      })
    ).toBe('설치 예정 12.10(목) · 고객 확인함');
    expect(
      F.installText({
        scheduled_at: '2026-12-10T01:00:00Z',
        customer_confirmed_at: '2026-12-01T00:00:00Z',
        customer_change_requested_at: '2026-12-02T00:00:00Z',
      })
    ).toBe('설치 예정 12.10(목) · 고객이 날짜 변경을 요청함');
    expect(F.telHref('010-1234-5678')).toBe('tel:01012345678');
    expect(F.telHref('+82 10 1234 5678')).toBe('tel:+821012345678');
    expect(F.telHref('없음')).toBe('');
    expect(F.reportInputOf('  설치 끝  ', [])).toEqual({ note: '설치 끝', files: [] });
    expect(F.reportInputOf('가'.repeat(501), []).error).toBe('메모는 500자까지 적을 수 있습니다.');
    expect(F.reportInputOf('', new Array(11).fill({})).error).toBe('사진은 10장까지입니다.');
    expect(F.REPORT_NOTE_MAX).toBe(500);
    expect(F.REPORT_PHOTOS_MAX).toBe(10);
    expect(read('segan/shell.css')).toContain('.me-steps--5 {');
  });

  test('받은 의뢰 — 단계 막대(받음) · 고객 이름 · 전화(tel:) · 설치 주소 · 설치 날, 단계 단추는 next_stages 마다', async () => {
    await loadF({
      factory: () =>
        items([
          acceptedOffer(),
          // 다른 상태의 줄에는 고객 칸이 없다 (서버가 주지 않는다 — 실려 와도 받은 의뢰가 아니면 그리지 않는다)
          offer(R1, { customer: { name: '박고객', phone: '010-9999-0000', address: '어딘가' } }),
        ]),
    });
    const r = row();
    const steps = r.querySelector('ol.me-steps');
    expect(steps.classList.contains('me-steps--5')).toBe(true);
    expect([...steps.querySelectorAll('.me-step')].map((li) => li.textContent)).toEqual([
      '받음',
      '생산 중',
      '출고',
      '설치 완료',
      '완료 보고',
    ]);
    expect(steps.querySelector('[aria-current="step"]').textContent).toBe('받음');
    expect(r.querySelector('[data-stage-at]')).toBeNull(); // 아직 바뀐 적 없다
    const facts = r.querySelector('[data-customer]').textContent;
    expect(facts).toContain('고객김고객');
    expect(facts).toContain('설치 주소대구광역시 북구 산격동 1-2 101호');
    const tel = r.querySelector('a[data-tel]');
    expect(tel.getAttribute('href')).toBe('tel:01012345678');
    expect(tel.textContent).toBe('010-1234-5678');
    expect(r.querySelector('[data-install]').textContent).toBe(
      '아직 정하지 않음 — 영업 사원이 정합니다'
    );
    expect(labels(r.querySelector('[data-stage-acts]'))).toEqual([
      '생산 시작',
      '출고',
      '설치 완료',
    ]);
    expect(button(r, '완료 보고 올리기')).toBeDefined();
    expect(fbox().querySelector(`[data-offer="${R1}"]`).textContent).not.toContain('박고객');
    // 고객 정보는 화면에만 — 주소창 · 저장소에 남기지 않는다
    expect(window.location.href).not.toContain('010');
    expect(JSON.stringify({ ...sessionStorage })).not.toContain('김고객');
  });

  test('생산 중 — 지금 칸 · 바뀐 때, 고객이 확인한 설치 날, 직원(can_stage false)은 단추 없이 보기만', async () => {
    await loadF({
      partner: partnerMe({ plan: 'agent', role: 'staff' }),
      factory: () =>
        items(
          [
            acceptedOffer({
              work_stage: 'in_production',
              stage_at: '2026-11-08T05:00:00Z',
              next_stages: ['shipped', 'installed'],
              can_stage: false,
              can_report: false,
              install: {
                scheduled_at: '2026-12-10T01:00:00Z',
                status: 'scheduled',
                customer_confirmed_at: '2026-12-01T00:00:00Z',
                customer_change_requested_at: null,
              },
              customer: { name: null, phone: null, address: '대구광역시 북구' },
            }),
          ],
          false
        ),
    });
    const r = row();
    expect(r.querySelector('[aria-current="step"]').textContent).toBe('생산 중');
    expect(r.querySelectorAll('.me-step--done')).toHaveLength(2);
    expect(r.querySelector('[data-stage-at]').textContent).toBe('생산 중 · 2026.11.08 14:00 바뀜');
    expect(r.querySelector('[data-install]').textContent).toBe('설치 예정 12.10(목) · 고객 확인함');
    expect(r.querySelector('[data-customer]').textContent).not.toContain('고객김');
    expect(r.querySelector('a[data-tel]')).toBeNull();
    expect([...r.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['제작의뢰서']);
  });

  test('단계 단추 → 그 자리에서 한 번 묻고(그만두기 되돌림) → POST stage { stage } → 다시 읽는다', async () => {
    let stage = null;
    const calls = await loadF({
      factory: () =>
        items([
          acceptedOffer(
            stage
              ? { work_stage: stage, stage_at: '2026-11-09T03:00:00Z', next_stages: ['installed'] }
              : {}
          ),
        ]),
      stage: (body, id) => {
        stage = body.stage;
        return ok({
          request_id: id,
          work_stage: body.stage,
          next_stages: ['installed'],
          order_synced: true,
          order_reason: null,
        });
      },
    });
    await click(button(row(), '출고'));
    expect(posts(calls, /\/stage$/)).toHaveLength(0); // 묻기만
    expect(row().querySelector('[data-stage-ask]').textContent).toBe(
      '출고했나요? 「출고」로 적고 영업 사원에게 알립니다. 단계는 앞으로만 갑니다.'
    );
    expect(labels(row().querySelector('[data-form="stage"]'))).toEqual(['출고', '그만두기']);
    await click(button(row(), '그만두기'));
    expect(row().querySelector('[data-form="stage"]')).toBeNull();
    expect(labels(row().querySelector('[data-stage-acts]'))).toEqual([
      '생산 시작',
      '출고',
      '설치 완료',
    ]);
    await click(button(row(), '출고'));
    await click(button(row().querySelector('[data-form="stage"]'), '출고'));
    await until(() => fbox().textContent.includes('「출고」로 적었습니다.'));
    expect(posts(calls, /\/stage$/).map((f) => [f.url, f.body])).toEqual([
      [WORK + `/factory/production-requests/${O1}/stage`, { stage: 'shipped' }],
    ]);
    expect(row().querySelector('[aria-current="step"]').textContent).toBe('출고');
    expect(labels(row().querySelector('[data-stage-acts]'))).toEqual(['설치 완료']);
    expect(fbox().textContent).not.toContain('영업 사원 수주는 옮기지 못했습니다');
  });

  test('영업 사원 수주를 못 옮겼으면(order_synced false) 짧게 알린다 — 까닭 코드는 적지 않는다', async () => {
    await loadF({
      factory: () => items([acceptedOffer()]),
      stage: (body, id) =>
        ok({
          request_id: id,
          work_stage: body.stage,
          order_synced: false,
          order_reason: 'deposit_required',
        }),
    });
    await click(button(row(), '생산 시작'));
    await click(button(row().querySelector('[data-form="stage"]'), '생산 시작'));
    await until(() => fbox().textContent.includes('생산을 시작했습니다.'));
    const msg = row().querySelector('.me-pt-msg[role="status"]').textContent;
    expect(msg).toContain('영업 사원 수주는 옮기지 못했습니다 — 영업 사원에게 알려 주세요.');
    expect(fbox().textContent).not.toContain('deposit_required');
  });

  test('잔금이 남아 옮기지 않았으면(order_reason balance_due) 그 뜻을 적는다 — 「알려 주세요」가 아니다 (2026-12-07 6차 리허설)', async () => {
    await loadF({
      factory: () => items([acceptedOffer()]),
      stage: (body, id) =>
        ok({
          request_id: id,
          work_stage: body.stage,
          order_synced: false,
          order_reason: 'balance_due',
        }),
    });
    await click(button(row(), '생산 시작'));
    await click(button(row().querySelector('[data-form="stage"]'), '생산 시작'));
    await until(() => fbox().textContent.includes('생산을 시작했습니다.'));
    const msg = row().querySelector('.me-pt-msg[role="status"]').textContent;
    expect(msg).toContain('잔금이 남아 영업 사원 수주는 「설치 중」에 둡니다. 영업 사원이 잔금을 받으면 완료로 바꿉니다.');
    expect(msg).not.toContain('옮기지 못했습니다');
    expect(fbox().textContent).not.toContain('balance_due');
  });

  test('409 — 서버 글을 그 줄에, 목록을 다시 읽는다', async () => {
    const calls = await loadF({
      factory: () => items([acceptedOffer()]),
      stage: () => fail(409, 'stale', '그사이 의뢰가 바뀌었습니다. 다시 불러오세요'),
    });
    const before = gets(calls, '/factory/production-requests').length;
    await click(button(row(), '설치 완료'));
    await click(button(row().querySelector('[data-form="stage"]'), '설치 완료'));
    await until(() => row().querySelector('.mk-error'));
    expect(row().querySelector('.mk-error').textContent).toBe(
      '그사이 의뢰가 바뀌었습니다. 다시 불러오세요'
    );
    expect(fbox().textContent).not.toContain('stale');
    expect(gets(calls, '/factory/production-requests').length).toBeGreaterThan(before);
  });

  test('완료 보고 — 칸 열기 → 메모 · 사진 → 사진을 한 장씩 올리고 POST report { note, photos } → 「완료 보고 올림」', async () => {
    let reported = false;
    const calls = await loadF({
      factory: () =>
        items([
          acceptedOffer(
            reported
              ? {
                  work_stage: 'done',
                  stage_at: '2026-11-09T03:00:00Z',
                  done_at: '2026-11-09T03:00:00Z',
                  next_stages: [],
                  can_stage: false,
                  can_report: false,
                  report: { id: 'rep-1', created_at: '2026-11-09T03:00:00Z' },
                }
              : { work_stage: 'installed', stage_at: '2026-11-09T01:00:00Z', next_stages: [] }
          ),
        ]),
      reportPhoto: (body, id) =>
        ok({ photo_path: `${CO}/order-1/${id}-${calls.fetch.length}.jpg` }, 201),
      report: (body, id) => {
        reported = true;
        return ok({ id: 'rep-1', request_id: id, work_stage: 'done', order_synced: true }, 201);
      },
    });
    // 설치 완료 — 단계 단추는 없고 완료 보고만, 설치 날 줄은 거둔다
    expect(row().querySelector('[data-stage-acts]')).toBeNull();
    expect(row().querySelector('[data-install]')).toBeNull();
    await click(button(row(), '완료 보고 올리기'));
    const form = row().querySelector('[data-form="report"]');
    expect(form.textContent).toContain('메모와 사진은 영업 사원과 고객에게 보입니다.');
    form.querySelector('textarea[name="note"]').value = '  설치 마쳤습니다  ';
    const a = new window.File(['a'], 'a.jpg', { type: 'image/jpeg' });
    const b = new window.File(['b'], 'b.png', { type: 'image/png' });
    Object.defineProperty(form.querySelector('input[name="photos"]'), 'files', { value: [a, b] });
    await click(button(form, '보고 올리기'));
    await until(() => fbox().textContent.includes('완료 보고를 올렸습니다.'));
    const ups = posts(calls, /\/report\/photo$/);
    expect(ups.map((f) => [f.url, f.type])).toEqual([
      [WORK + `/factory/production-requests/${O1}/report/photo`, 'image/jpeg'],
      [WORK + `/factory/production-requests/${O1}/report/photo`, 'image/png'],
    ]);
    const sent = posts(calls, /\/report$/);
    expect(sent).toHaveLength(1);
    expect(sent[0].body.note).toBe('설치 마쳤습니다');
    expect(sent[0].body.photos).toHaveLength(2);
    expect(sent[0].body.photos.every((p) => p.startsWith(`${CO}/order-1/`))).toBe(true);
    expect(row().querySelector('[aria-current="step"]').textContent).toBe('완료 보고');
    expect(row().querySelector('[data-report-done]').textContent).toBe(
      '완료 보고 올림 · 2026.11.09 12:00'
    );
    expect(button(row(), '완료 보고 올리기')).toBeUndefined();
  });

  test('완료 보고 — 영업 사원 수주가 없으면(409 no_order) 칸 안에 서버 글, 칸은 그대로 · 다른 형식 사진은 보내지 않는다', async () => {
    const calls = await loadF({
      factory: () => items([acceptedOffer({ work_stage: 'installed', next_stages: [] })]),
      reportPhoto: () =>
        fail(
          409,
          'no_order',
          '영업 사원 쪽 계약(수주)을 찾지 못했습니다 — 영업 사원에게 계약을 확인해 달라고 해 주세요'
        ),
    });
    await click(button(row(), '완료 보고 올리기'));
    const form = row().querySelector('[data-form="report"]');
    Object.defineProperty(form.querySelector('input[name="photos"]'), 'files', {
      value: [new window.File(['g'], 'g.gif', { type: 'image/gif' })],
      configurable: true,
    });
    await click(button(form, '보고 올리기'));
    await until(() => !form.querySelector('[data-err]').hidden);
    expect(form.querySelector('[data-err]').textContent).toBe(
      '사진은 JPEG · PNG 만 올릴 수 있습니다.'
    );
    expect(posts(calls, /\/report/)).toHaveLength(0);
    Object.defineProperty(form.querySelector('input[name="photos"]'), 'files', {
      value: [new window.File(['a'], 'a.jpg', { type: 'image/jpeg' })],
      configurable: true,
    });
    await click(button(form, '보고 올리기'));
    await until(() => form.querySelector('[data-err]').textContent.startsWith('영업 사원 쪽'));
    expect(row().querySelector('[data-form="report"]')).toBe(form); // 다시 그리지 않았다 (고른 사진 그대로)
    expect(posts(calls, /\/report$/)).toHaveLength(0);
    expect(button(form, '보고 올리기').disabled).toBe(false);
  });

  test('DB 0097 전 서버 — 받은 의뢰는 예전 그대로 (단계 · 고객 · 단추 없음)', async () => {
    await loadF({
      factory: () =>
        items([
          offer(O1, {
            state: 'accepted',
            can_act: false,
            project_id: P2,
            draft_id: `pr-${O1}`,
            work_stage: null,
            next_stages: [],
            can_stage: false,
            can_report: false,
            install: null,
            customer: null,
            report: null,
          }),
        ]),
    });
    const r = row();
    expect(r.querySelector('ol.me-steps')).toBeNull();
    expect(r.querySelector('[data-customer]')).toBeNull();
    expect(labels(r)).toEqual(['제작의뢰서']);
    expect(r.querySelector('a[href="#partner-projects"]').textContent).toBe('프로젝트 보기');
  });
});

describe('Manager — 받은 팩토리의 진행 단계를 따라간다 (2026-12-03, DB 0097)', () => {
  const acceptedReq = (extra = {}) =>
    req(R1, {
      status: 'accepted',
      label: '제작 요청 완료',
      can_choose: false,
      can_cancel: false,
      factory: { company_id: F2, name: '다라 가구' },
      work_stage: 'shipped',
      stage_at: '2026-11-08T05:00:00Z',
      installed_at: null,
      done_at: null,
      ...extra,
    });

  test('줄 위에 「다라 가구」 출고 · 때, 펼치면 팩토리 진행 막대(받음 · 생산 중 · 출고 · 설치 완료 · 완료 보고)', async () => {
    await load({
      list: () => ok({ ready: true, can_act: true, can_create: true, items: [acceptedReq()] }),
      detail: () => ok({ ...detail(R1), ...acceptedReq() }),
    });
    const item = box().querySelector(`[data-request="${R1}"]`);
    expect(item.querySelector('[data-work]').textContent).toBe(
      '「다라 가구」 출고 · 2026.11.08 14:00'
    );
    await click(item.querySelector('[data-act="pick"]'));
    await until(() => box().querySelector('.me-prq-detail'));
    const d = box().querySelector('.me-prq-detail');
    const work = d.querySelector('ol[data-work-stage]');
    expect(work.classList.contains('me-steps--5')).toBe(true);
    expect([...work.querySelectorAll('.me-step')].map((li) => li.textContent)).toEqual([
      '받음',
      '생산 중',
      '출고',
      '설치 완료',
      '완료 보고',
    ]);
    expect(work.querySelector('[aria-current="step"]').textContent).toBe('출고');
    expect(d.textContent).toContain('팩토리 진행');
  });

  test('완료 보고까지 — 「설치 완료 · 완료 보고 올라옴 · 때」, 옛 서버(단계 칸 없음)는 줄이 없다', async () => {
    await load();
    const P = window.SeganProduction;
    expect(
      P.workText(
        acceptedReq({
          work_stage: 'done',
          done_at: '2026-11-09T03:00:00Z',
          stage_at: '2026-11-09T03:00:00Z',
        })
      )
    ).toBe('설치 완료 · 완료 보고 올라옴 · 2026.11.09 12:00');
    expect(P.workText(acceptedReq({ work_stage: null, stage_at: null }))).toBe(
      '「다라 가구」 받음'
    );
    const old = acceptedReq();
    delete old.work_stage;
    expect(P.workText(old)).toBe('');
    expect(P.workText(heldReq(R1, { work_stage: null }))).toBe('');
    expect(P.WORK_STEPS.map((s) => s[1])).toEqual(
      window.SeganFactoryRequests.WORK_STEPS.map((s) => s[1])
    );
  });
});
