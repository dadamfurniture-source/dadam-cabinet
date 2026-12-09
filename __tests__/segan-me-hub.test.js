/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect, afterEach, __dirname, document, window, DOMParser, sessionStorage, jest, setTimeout, Element, Event */
/**
 * SEGAN 마이페이지 메뉴 · 대시보드 · 하위 화면 (segan/me.js + segan/me.html) — 페이지가 싣는 실제 모듈을 모두 올린다
 * (업체 칸 · 상담 · 회계 · 프로젝트 · A/S · 결제 · 셸 · 만들기 · 마이페이지, 알림 push.js 만 뺀다).
 *
 *   메뉴    B안 (2026-11-10) — 업무(홈 · 프로젝트 관리) / 관리(구매 · 재고 · 회계 · 인사 · 기준정보 · 플랫폼) / 내 계정,
 *           쓸 수 있는 줄만 — 고객 · Manager · Expert · Agent · 다담 공장 · 다담 본사 · 관리자 · 작업자.
 *           큰 메뉴 이름 = 그 대시보드(#dash-이름), 옆 ▾ = 하위 줄만 접고 편다 (폰 · PC 모두 한 번에 하나). 맨 아래 로그아웃
 *   대시보드 하위 줄마다 칸 하나 (프로젝트 관리는 단계별 수), 아래에 그 메뉴의 칸 (프로젝트 목록 · 회계 요약)
 *   구역    프로젝트 관리 하위 줄이 묶은 화면들 (영업 = 상담 · 견적 · 계약 · 수금 · 고객) — 같은 기록 안에서 바꾼다
 *   하위 화면 주소 #이름 — 프로젝트 관리 #p-… · 인사 #staff … · 알림 · 결제가 여는 옛 주소(#partner · #partner-consults ·
 *           #as · ?failed=1)도 그 화면. 메뉴에서 누르면 기록을 넣고, 「‹ 마이페이지」 는 메뉴에서 왔으면 뒤로 · 바로 왔으면 메뉴로
 *   PC      1100px~ 두 칸 — # 가 없으면 처음 보이는 큰 메뉴의 대시보드
 *   플래너  PC 브라우저에서만 새 탭 (SeganShell.desktopTab — 규칙은 __tests__/segan-shell.test.js)
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const SESSION = { access_token: 'tok-1', user: { id: 'user-1', email: 'owner@example.com' } };
const PAY = 'https://pay.example.workers.dev';
const WORK = 'https://work.example.workers.dev';
const ACC = 'https://acc.example.workers.dev';
const ASSIST = 'https://assist.example.workers.dev';
const CO = '11111111-1111-4111-8111-111111111111';

const ok = (data, status = 200) => ({ ok: true, status, body: { success: true, data } });
const fail = (status, code = 'x') => ({
  ok: false,
  status,
  body: { success: false, code, error: 'x' },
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
const partnerMe = (extra = {}) =>
  ok({ company: null, application: null, members: [], invites: [], ...extra });
const member = (extra = {}) => partnerMe({ company: company(extra) });
const HQ = partnerMe({ hq_member: true });
const PLANNER = { company: { id: CO, name: 'x', kind: 'partner', plan: 'agent' }, role: 'owner' };
const WORKER = {
  ready: true,
  worker: { id: 'w1', status: 'approved', display_name: '김작업' },
  counts: { open: 4, mine: 2, revision: 1, newEvents: 3 },
  next_job: {
    id: '99999999-9999-4999-8999-999999999999',
    kind: 'install',
    title: '거실 붙박이장',
    region_label: '대구 북구',
    starts_at: '2026-11-10T00:00:00Z', // 한국 시간 11/10(화) 09:00
    my: { assignment_status: 'confirmed' },
  },
};

/** PC · 폰 — matchMedia 가짜 (PC = 마우스 · 1100px~) */
const media = (on) => (q) => ({
  matches: !!on[q],
  media: q,
  addEventListener() {},
  removeEventListener() {},
});
const PC = { '(pointer: fine)': true, '(min-width: 1100px)': true };

/**
 * me.html 을 올린다. 서버 응답: partner(/partner/me) · projects(/me/projects) · mineAs(/me/as-requests) ·
 * consults(/company/consults) · companyProjects(/company/projects) · box(/company/as-requests) · ledger(/ledger/me) ·
 * planner(/planner/access data — 없으면 403) · workMe(/work/me data) · assistant(/assistant/me data — 없으면 403) ·
 * factoryWorkers(/production/factory-workers — 다담 공장 구성원일 때만 묻는다) · isAdmin · wide(PC 두 칸)
 */
async function load(options = {}) {
  const opts = {
    session: SESSION,
    url: '/segan/me.html',
    partner: partnerMe(),
    projects: fail(404, 'not_found'),
    mineAs: ok({ ready: true, items: [] }),
    consults: ok({ items: [] }),
    companyProjects: ok({ company: { id: CO }, can_manage: false, items: [] }),
    box: ok({ ready: true, items: [] }),
    ledger: fail(403),
    planner: null,
    workMe: { ready: true, worker: null },
    assistant: null,
    factoryWorkers: ok({ assigned: [], candidates: [] }),
    isAdmin: false,
    wide: false,
    profile: { tier: 'agent', name: '김대표' },
    ...options,
  };
  window.history.replaceState(null, '', opts.url);
  const doc = new DOMParser().parseFromString(read('segan/me.html'), 'text/html');
  document.body.innerHTML = doc.body.innerHTML;
  for (const a of [...document.body.attributes]) document.body.removeAttribute(a.name);
  for (const a of [...doc.body.attributes]) document.body.setAttribute(a.name, a.value);
  document.title = '마이페이지 · SEGAN';
  sessionStorage.clear();
  for (const k of [
    'AdminAccess',
    'DadamMyPageWork',
    'SeganShell',
    'SeganMake',
    'SeganMe',
    'SeganPartner',
    'SeganPartnerConsults',
    'SeganPartnerProjects',
    'SeganBooks',
    'SeganProductionWorkers',
    'SeganAs',
    'SeganPay',
    'SeganRegions',
    'SeganPush',
    'TossPayments',
  ])
    delete window[k];
  if (opts.wide) window.matchMedia = media(PC);
  else delete window.matchMedia;
  window.DADAM_CONFIG = {
    supabase: { url: 'https://example.supabase.co', anonKey: 'anon' },
    workflowApi: { url: WORK },
    paymentsApi: { url: PAY },
    accountApi: { url: ACC },
    assistantApi: { url: ASSIST },
  };
  const calls = { fetch: [] };
  window.supabase = {
    createClient: () => ({
      auth: {
        getSession: async () => ({ data: { session: opts.session } }),
        signOut: async () => {},
      },
      rpc: async (name) => {
        if (name === 'is_admin') return { data: opts.isAdmin, error: null };
        if (name === 'my_credit_wallet')
          return {
            data: [{ scope: 'personal', plan: 'agent', balance: 1200, usable: true }],
            error: null,
          };
        return { data: null, error: { message: 'x' } };
      },
      from: (table) => {
        const out = () => {
          if (table === 'profiles') return { data: opts.profile, error: null };
          if (table === 'credit_costs') return { data: { credits: 20 }, error: null };
          if (table === 'credit_plans') return { data: [], error: null };
          if (table === 'consultations') return { data: [], error: null };
          return { data: null, error: null };
        };
        const chain = {
          select: () => chain,
          eq: () => chain,
          order: () => chain,
          limit: () => chain,
          maybeSingle: async () => out(),
          single: async () => out(),
          then: (resolve) => resolve(out()),
        };
        return chain;
      },
    }),
  };
  window.fetch = jest.fn(async (url, init = {}) => {
    const method = init.method || 'GET';
    calls.fetch.push({ url, method });
    const reply = (r) => ({ ok: r.ok, status: r.status, json: async () => r.body });
    if (url === ACC + '/partner/me') return reply(opts.partner);
    if (url === PAY + '/subscription') return reply(ok({ plan: 'free', status: 'active' }));
    if (url === PAY + '/plans') return reply(ok({ client_key: 'k', plans: [] }));
    if (url === WORK + '/me/projects') return reply(opts.projects);
    if (url === WORK + '/me/as-requests') return reply(opts.mineAs);
    if (url === WORK + '/company/consults') return reply(opts.consults);
    if (url === WORK + '/company/my-score') return reply(fail(403));
    if (url === WORK + '/company/service-settings') return reply(fail(403));
    if (url === WORK + '/company/projects') return reply(opts.companyProjects);
    if (url === WORK + '/company/as-requests') return reply(opts.box);
    if (url.startsWith(WORK + '/books/summary')) return reply(fail(403));
    if (url === WORK + '/ledger/me') return reply(opts.ledger);
    if (url === WORK + '/planner/access') return reply(opts.planner ? ok(opts.planner) : fail(403));
    if (url === WORK + '/work/me') return reply(ok(opts.workMe));
    // 인사 › 작업자 (다담 공장) — 공장 배정을 읽은 때만 메뉴 줄이 보인다 (segan/production-workers.js)
    if (url === WORK + '/production/factory-workers') return reply(opts.factoryWorkers);
    if (url === WORK + '/production/worker-links') return reply(ok({ items: [] }));
    if (url === WORK + '/production/calibration')
      return reply(ok({ from: '2026-10-11', days: 30, result: [] }));
    if (url.startsWith(WORK + '/production/worklogs?')) return reply(ok({ items: [] }));
    if (url === ASSIST + '/assistant/me')
      return reply(opts.assistant ? ok(opts.assistant) : fail(403));
    return reply(fail(404));
  });
  Element.prototype.scrollIntoView = jest.fn();
  for (const src of [...doc.querySelectorAll('script[src]')].map((s) => s.getAttribute('src'))) {
    if (!src.startsWith('../js/') || src.startsWith('../js/config.js')) continue;
    (0, eval)(read(src.slice(3).split('?')[0]));
  }
  // 책갈피 막대 · 넘김 — 고른 시험만 싣는다 (opts.bookmarks). 나머지는 그 파일 없이 돈다 (막대 없이 지금 그대로)
  delete window.SeganBookmarks;
  if (opts.bookmarks) {
    (0, eval)(read('segan/motion.js'));
    (0, eval)(read('segan/bookmarks.js'));
  }
  for (const f of [
    'segan/regions.js',
    'segan/partner.js',
    'segan/partner-consults.js',
    'segan/books.js',
    'segan/partner-projects.js',
    'segan/production-workers.js',
    'segan/as-requests.js',
    'segan/pay.js',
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
const screen = () => $('main').getAttribute('data-me-screen');
/** 줄의 글 — 프로젝트 관리 줄은 이름 칸(data-row-label)만 (옆의 수는 counts() 로 본다) */
const labelOf = (a) => (a.querySelector('[data-row-label]') || a).textContent;
/** 보이는 메뉴 — [큰 메뉴, [하위 줄 글 …]] (묶음 · 메뉴 차례대로, 감춘 묶음 · 메뉴 · 줄은 빼고) */
const menus = () =>
  [...$('meHub').querySelectorAll('.me-group:not([hidden]) [data-menu]:not([hidden])')].map((m) => [
    m.querySelector('.me-menu-name').textContent.trim(),
    [...m.querySelectorAll('li[data-me-item]:not([hidden]) .sg-row')].map(labelOf),
  ]);
/** 프로젝트 관리 하위 줄의 수 — [[줄 이름, 수 글], …] (보이는 줄만, 수 칸이 있는 줄만) */
const counts = () =>
  [...$('meSubProject').querySelectorAll('li[data-me-item]:not([hidden]) a.sg-row')]
    .filter((a) => a.querySelector('[data-me-count]'))
    .map((a) => [labelOf(a), a.querySelector('[data-me-count]').textContent]);
/** 보이는 묶음 머리글 (차례대로) */
const groups = () =>
  [...$('meHub').querySelectorAll('.me-group:not([hidden])')].map((g) => {
    const h = g.querySelector('h2');
    return h && !h.hidden ? h.textContent : '';
  });
/** 하위 줄 — 큰 메뉴(data-menu) 안의 그 글 (같은 글이 여러 메뉴에 있으면 menu 로 고른다) */
const row = (label, menu) =>
  [
    ...$('meHub').querySelectorAll(
      (menu ? `[data-menu="${menu}"] ` : '') + 'li[data-me-item]:not([hidden]) a.sg-row'
    ),
  ].find((a) => labelOf(a) === label);
/** 하위 화면에 보이는 칸 · 업체 칸 안의 부분 */
const onScreen = () =>
  [...$('mePane').querySelectorAll(':scope > section')]
    .filter((s) => !s.hidden && !s.classList.contains('me-off'))
    .map((s) => s.id);
const partnerParts = () =>
  [...$('partner').children]
    .filter((el) => !el.hidden && !el.classList.contains('me-off'))
    .map((el) => el.id);
const opened = () =>
  [...$('meHub').querySelectorAll('[data-menu].is-open')].map((m) => m.getAttribute('data-menu'));

// 2026-11-21 대표님 「설계 먼저」 — 일 차례대로 여섯 줄 (옛 「영업」 = 「상담」 + 「견적 · 계약」)
// 2026-12-08 책갈피 — 이 줄들은 메뉴에 보이지 않고(shell.css .me-menu-bm) 책갈피 막대가 읽는 자리다. 「상담」 → 「상담 요청」(실측을 그 안으로).
//   책갈피 파일(segan/bookmarks.js)은 맨 아래 「책갈피」 시험만 싣는다 — 나머지는 막대 없이 돈다
const PJ = ['상담 요청', '설계', '견적 · 계약', '생산', '설치', 'A/S'];
const PJ_CUSTOMER = ['상담 요청', '설계', '견적 · 계약', '제작', '설치', 'A/S'];
// 11-23 「AI 상담 기록」(연출컷 상담 정리본, #consult-notes) 은 좋아요 다음
const BASIC = ['내 연출컷', '좋아요', 'AI 상담 기록', '크레딧 · 구독없음', '내 활동', '설정'];
const basic = (factory) => [...BASIC.slice(0, 4), factory, ...BASIC.slice(4)];
const LEDGER = ['한눈에', '매출', '매입', '사진', '보고서', '설정'];
const STOCK = ['기본 자재', '자투리 자재', '철물'];
const HOME = [
  '오늘 현황',
  '이익 · 목표',
  '손익 분석',
  '현금 · 미수',
  '매출 예측',
  '고객 흐름',
  '공정 · 품질',
];
const MASTER = ['시공사례', '참고 이미지', '학습 데이터셋', '가전 모델'];
const PLATFORM_ADMIN = [
  '팩토리 신청',
  '팩토리 평가',
  '상담 배정',
  '제작 의뢰 추천',
  '완료 보고',
  'A/S 현황',
  '거래처 · 공급처 성적',
  '회원',
  '관리자 계정',
  '활동 로그',
];
const HQ_CO = '77777777-7777-4777-8777-777777777777';
const PLATFORM = partnerMe({ platform_member: true });
/** 업체 프로젝트 — 단계마다 (영업 2 · 설계 1 · 생산 1 · 설치 1) */
const projectOf = (n, extra = {}) => ({
  id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, '0')}`,
  title: '프로젝트 ' + n,
  status: 'active',
  stage: 'consult',
  created_at: '2026-11-01T00:00:00Z',
  ...extra,
});
const PROJECTS = ok({
  company: { id: CO },
  can_manage: false,
  items: [
    projectOf(1),
    projectOf(2, { stage: 'quote' }),
    projectOf(3, { stage: 'design' }),
    projectOf(4, { stage: 'order', order: { status: 'in_production' } }),
    projectOf(5, { stage: 'installed' }),
  ],
});
const dashBtn = (key) => $('meHub').querySelector(`[data-me-dash="${key}"]`);
const toggle = (key) => $('meHub').querySelector(`[data-menu-toggle="${key}"]`);
/** 대시보드 칸 — [글, 수, 작은 글] (없으면 null) */
const tiles = () =>
  [...$('meDashBody').querySelectorAll('.me-tile')].map((t) => [
    t.querySelector('.me-tile-k').textContent,
    t.querySelector('.me-tile-n') ? t.querySelector('.me-tile-n').textContent : null,
    t.querySelector('.me-tile-d') ? t.querySelector('.me-tile-d').textContent : null,
  ]);
const tile = (label) =>
  [...$('meDashBody').querySelectorAll('.me-tile')].find(
    (t) => t.querySelector('.me-tile-k').textContent === label
  );
/** 구역 단추 — 보이면 글 차례대로, 감췄으면 [] */
const chips = () =>
  $('meParts').hidden
    ? []
    : [...$('meParts').querySelectorAll('.me-part')].map((a) => a.textContent);
const chip = (label) =>
  [...$('meParts').querySelectorAll('.me-part')].find((a) => a.textContent === label);
const chipOn = () => {
  const a = $('meParts').querySelector('[aria-current="page"]');
  return a ? a.textContent : null;
};
const lit = () => [...$('meHub').querySelectorAll('[aria-current="page"]')].map(labelOf);

afterEach(() => {
  jest.restoreAllMocks();
  delete window.matchMedia;
});

describe('메뉴 — B안 큰 메뉴 · 하위 줄, 쓸 수 있는 줄만', () => {
  test('고객 — 내 정보, 프로젝트 관리(상담) · 내 계정(팩토리로 시작하기), 머리글 없이, 맨 아래 로그아웃', async () => {
    await load();
    expect(screen()).toBe('');
    expect($('meName').textContent).toBe('김대표');
    expect($('sgAccountEmail').textContent).toBe('owner@example.com');
    expect($('meTier').textContent).toBe('Agent'); // segan/billing.js PLAN_KO 와 같은 이름
    expect($('meCredits').textContent).toBe('1,200 크레딧 · 생성 60회');
    expect($('meCompany').hidden).toBe(true);
    expect(menus()).toEqual([
      ['프로젝트 관리', ['상담 요청']],
      ['내 계정', basic('팩토리로 시작하기')],
    ]);
    expect(groups()).toEqual(['', '']); // 고객은 「업무」 머리글 없이, 관리 묶음은 없다
    expect(row('상담 요청').getAttribute('href')).toBe('#p-consult');
    expect(row('팩토리로 시작하기').getAttribute('href')).toBe('#partner');
    expect($('meWork').hidden).toBe(true);
    expect($('meHub').lastElementChild.contains($('sgLogout'))).toBe(true);
    for (const label of ['상담 내역', '내 프로젝트', 'A/S 접수', '영업', '견적 · 계약'])
      expect(row(label)).toBeUndefined();
  });

  test('고객 — 내 프로젝트를 읽으면 프로젝트 관리 하위 줄 여섯 (상담 · 설계 · 견적 · 계약 · 제작 · 설치 · A/S), 줄마다 수', async () => {
    await load({ projects: ok([]) });
    expect(menus()[0]).toEqual(['프로젝트 관리', PJ_CUSTOMER]);
    expect(counts()).toEqual(PJ_CUSTOMER.map((l) => [l, '0']));
    expect(PJ_CUSTOMER.map((l) => row(l, 'project').getAttribute('href'))).toEqual([
      '#p-consult',
      '#p-design',
      '#p-quote',
      '#p-make',
      '#p-install',
      '#p-as',
    ]);
  });

  test('옛 신청이 열려 있어도 — 내 계정 › 「팩토리로 시작하기」 (2026-12-04 신청을 기다리는 화면 없음)', async () => {
    await load({
      partner: partnerMe({
        application: {
          id: '66666666-6666-4666-8666-666666666666',
          kind: 'new',
          status: 'applied',
          company_name: '새 팩토리',
          created_at: '2026-10-20T03:00:00Z',
        },
      }),
    });
    expect(menus()[1]).toEqual(['내 계정', basic('팩토리로 시작하기')]);
  });

  test('Manager 업체 대표 — 업무: 프로젝트 관리(상담 ~ 설치 — A/S 줄은 준비될 때까지 없다), 관리 묶음 없음, 플래너 줄은 따로 없다, 내 정보에 업체 · 역할', async () => {
    await load({ partner: member({ plan: 'manager' }), planner: PLANNER });
    expect(groups()).toEqual(['업무', '']);
    expect(menus()).toEqual([
      // 영업 사원 업체의 A/S 는 아직 「준비 중」 글뿐이라 줄을 내지 않는다 (2026-11-23 대표님)
      ['프로젝트 관리', PJ.filter((label) => label !== 'A/S')],
      ['내 계정', basic('내 영업 공간다담 협력 주방')],
    ]);
    expect(row('설계').getAttribute('href')).toBe('#p-design'); // 플래너는 설계 화면 위 단추
    for (const label of ['새 설계', '설계 모음', 'BOM']) expect(row(label)).toBeUndefined();
    expect($('meCompany').textContent).toBe('다담 협력 주방 · 대표');
    expect($('meCompany').hidden).toBe(false);
  });

  test('Expert 업체 직원 — 프로젝트 관리 · 관리 › 구매 · 재고(준비 중), 인사 없음', async () => {
    await load({ partner: member({ plan: 'expert', role: 'staff' }) });
    expect(groups()).toEqual(['업무', '관리', '']);
    expect(menus()).toEqual([
      ['프로젝트 관리', PJ],
      ['구매 · 재고', STOCK],
      ['내 계정', basic('내 팩토리다담 협력 주방')],
    ]);
    expect(row('기본 자재').classList.contains('me-row-soon')).toBe(true);
    expect($('meCompany').textContent).toBe('다담 협력 주방 · 직원');
  });

  test('Agent 업체 대표 — 프로젝트 관리 · 구매 · 재고 · 회계 · 인사 (비서 줄은 없다 — 모든 화면 비서)', async () => {
    await load({
      partner: member(),
      ledger: ok({ money: true, level: 'full' }),
      planner: PLANNER,
      assistant: { level: 'full', can_chat: true },
    });
    expect(menus()).toEqual([
      ['프로젝트 관리', PJ],
      ['구매 · 재고', STOCK],
      ['회계', LEDGER],
      ['인사', ['직원', '근무 일정', '작업자']],
      ['내 계정', basic('내 팩토리다담 협력 주방')],
    ]);
    expect(LEDGER.map((l) => row(l, 'ledger').getAttribute('href'))).toEqual([
      'ledger.html#board',
      'ledger.html#sales',
      'ledger.html#buys',
      'ledger.html#photos',
      'ledger-report.html',
      'ledger.html#settings',
    ]);
    expect(row('직원').getAttribute('href')).toBe('#staff');
    expect(row('비서')).toBeUndefined();
  });

  test('인사 › 작업 분배 줄은 없다 (2026-11-23 대표님 「뺌」) — 담당자를 고를 수 있어도. 담당자는 프로젝트 한 건 화면에서', async () => {
    const assignable = ok({
      company: { id: CO },
      can_manage: true,
      assignee_ready: true,
      members: [],
      items: [],
    });
    await load({ partner: member(), companyProjects: assignable });
    expect(menus().find((m) => m[0] === '인사')).toEqual([
      '인사',
      ['직원', '근무 일정', '작업자'],
    ]);
    // Agent 실장 — 직원 · 초대는 대표만 (업체 칸이 그리지 않는다)
    await load({ partner: member({ role: 'manager' }), companyProjects: assignable });
    expect(menus().find((m) => m[0] === '인사')[1]).toEqual(['근무 일정', '작업자']);
    expect(document.querySelector('[data-me-item="assign"]')).toBeNull();
  });

  test('회계 — 장부를 보기만(read) 해도 여섯 줄, 사진만 올리면 「영수증 올리기」, 못 열면 없다', async () => {
    await load({ partner: member({ plan: 'expert' }), ledger: ok({ money: true, level: 'read' }) });
    expect(menus().find((m) => m[0] === '회계')).toEqual(['회계', LEDGER]);
    await load({
      partner: member({ plan: 'expert', role: 'staff' }),
      ledger: ok({ can_upload: true }),
    });
    expect(menus().find((m) => m[0] === '회계')).toEqual(['회계', ['영수증 올리기']]);
    expect(row('영수증 올리기').getAttribute('href')).toBe('ledger.html');
    await load({ partner: member({ plan: 'expert' }) });
    expect(menus().map((m) => m[0])).not.toContain('회계');
  });

  test('다담 공장 구성원 — Agent 업체처럼, 내 팩토리 줄 없이, 인사 › 작업자는 앱 화면 (공장 배정 · 링크 · 보정)', async () => {
    await load({ partner: HQ, ledger: ok({ money: true, level: 'full' }), planner: PLANNER });
    expect(menus()).toEqual([
      ['프로젝트 관리', PJ],
      ['구매 · 재고', STOCK],
      ['회계', LEDGER],
      ['인사', ['근무 일정', '작업자']],
      ['내 계정', BASIC],
    ]);
    expect(row('작업자').getAttribute('href')).toBe('#workers-hq');
    expect(row('작업자').hasAttribute('data-desktop-tab')).toBe(false);
    expect($('meCompany').textContent).toBe('다담 공장');
    row('작업자').click();
    await flush();
    expect(screen()).toBe('workers-hq');
    expect(onScreen()).toEqual(['partner']);
    expect(partnerParts()).toEqual(['productionWorkers']);
    expect($('meTitle').textContent).toBe('작업자');
  });

  test('다담 공장 직원 — 공장 배정을 못 읽으면(403) 인사 › 작업자 줄이 없다', async () => {
    const calls = await load({
      partner: HQ,
      ledger: ok({ money: true, level: 'full' }),
      planner: PLANNER,
      factoryWorkers: fail(403),
    });
    expect(menus().find((m) => m[0] === '인사')).toEqual(['인사', ['근무 일정']]);
    expect(row('작업자')).toBeUndefined();
    // 나머지 작업자 화면 주소는 묻지 않는다
    expect(
      calls.fetch.filter((c) => c.url.startsWith(WORK + '/production/')).map((c) => c.url)
    ).toEqual([WORK + '/production/factory-workers']);
  });

  test('관리자 — 홈(경영 대시보드 조각) · 관리 묶음의 관리자 줄 (거래처 · 인사 · 기준정보 · 플랫폼)', async () => {
    await load({ partner: HQ, isAdmin: true });
    expect(groups()).toEqual(['업무', '관리', '']);
    expect(menus()).toEqual([
      ['홈', HOME],
      ['프로젝트 관리', PJ],
      ['구매 · 재고', [...STOCK, '거래처 · 공급처']],
      ['인사', ['근무 일정', '작업자', '작업자 · 작업 배정', '작업 지시 보고']],
      ['기준정보', MASTER],
      ['플랫폼', PLATFORM_ADMIN],
      ['내 계정', BASIC],
    ]);
    expect(row('이익 · 목표').getAttribute('href')).toBe('hq-board.html#profit'); // 앱 화면
    expect(row('이익 · 목표').hasAttribute('data-desktop-tab')).toBe(false);
    expect(row('공정 · 품질').getAttribute('href')).toBe('../admin/management.html?part=process');
    expect(document.querySelector('#meHub a[href="../admin/management.html"]')).toBeNull();
    expect(row('오늘 현황').getAttribute('href')).toBe('admin.html');
    expect(row('상담 배정').getAttribute('href')).toBe('admin.html#consults');
    expect(row('제작 의뢰 추천').getAttribute('href')).toBe('admin.html#production');
    expect(row('팩토리 평가').getAttribute('href')).toBe('../admin/partner-eval.html');
    expect(row('회원').getAttribute('href')).toBe('admin.html#members');
    expect(row('거래처 · 공급처').getAttribute('href')).toBe('../admin/counterparties.html');
  });

  test('다담 본사 구성원 — 홈 · 관리, 업체 프로젝트 없음, 회계 = 본사 장부 (설정 없이, 공장 장부는 등록 업체 › 회계)', async () => {
    await load({
      partner: PLATFORM,
      isAdmin: true,
      ledger: ok({
        money: true,
        level: 'full',
        ledgers: [
          { company_id: 'p', name: '다담 본사', kind: 'platform', own: true },
          { company_id: HQ_CO, name: '다담 공장', kind: 'hq', own: false },
        ],
      }),
    });
    expect(groups()).toEqual(['업무', '관리', '']);
    expect(menus().map((m) => m[0])).toEqual([
      '홈',
      '구매 · 재고',
      '회계',
      '인사',
      '기준정보',
      '플랫폼',
      '내 계정',
    ]);
    expect(menus()[2]).toEqual(['회계', ['한눈에', '매출', '매입', '사진', '보고서']]);
    expect(menus()[3]).toEqual(['인사', ['작업자 · 작업 배정', '작업 지시 보고']]);
    expect(document.querySelector('#meHub a[href*="company=' + HQ_CO + '"]')).toBeNull();
    expect(row('한눈에', 'ledger').getAttribute('href')).toBe('ledger.html#board');
    expect(menus()[6]).toEqual(['내 계정', BASIC]);
    expect($('meCompany').textContent).toBe('다담 본사');
    // 관리자가 아니면 관리자 줄은 없다
    await load({ partner: PLATFORM, ledger: ok({ money: true, level: 'full', ledgers: [] }) });
    expect(groups()).toEqual(['관리', '']);
    expect(menus()).toEqual([
      ['회계', ['한눈에', '매출', '매입', '사진', '보고서']],
      ['내 계정', BASIC],
    ]);
  });

  test('다담 본사 구성원이 플래너를 쓰면 — 프로젝트 관리 › 설계 = 플래너 페이지 (본사 설계는 공장 설계함)', async () => {
    await load({ partner: PLATFORM, planner: PLANNER });
    expect(menus()).toEqual([
      ['프로젝트 관리', ['설계']],
      ['내 계정', BASIC],
    ]);
    const a = row('설계', 'project');
    expect(a.getAttribute('href')).toBe('planner/'); // SeganShell.ROLE_LINKS planner
    expect(a.hasAttribute('data-me-go')).toBe(false);
    expect(a.hasAttribute('data-desktop-tab')).toBe(true);
  });

  test('작업자 — 맨 위 「오늘 작업」 카드 (건수 · 다음 작업, 누르면 작업 화면)', async () => {
    await load({ workMe: WORKER });
    const card = $('meWork');
    expect(card.hidden).toBe(false);
    expect(card.getAttribute('href')).toBe('work.html');
    expect($('meWorkTitle').textContent).toBe('오늘 작업');
    expect([...card.querySelectorAll('.me-work-line')].map((s) => s.textContent)).toEqual([
      '예정 · 진행 2건 · 보완요청 1건 · 새 소식 3건 · 모집중 4건',
      '다음 작업 11/10(화) 09:00 · 설치 · 대구 북구 · 거실 붙박이장 (확정)',
    ]);
    // 메뉴 묶음보다 앞
    expect(card.compareDocumentPosition($('meGroupMine')) & 4).toBeTruthy();
    // 승인 대기 · 정지
    await load({ workMe: { ready: true, worker: { id: 'w1', status: 'pending' } } });
    expect($('meWorkBody').textContent).toBe('승인 대기 — 회사가 확인하면 작업을 볼 수 있습니다');
    await load({ workMe: { ...WORKER, worker: { ...WORKER.worker, status: 'suspended' } } });
    expect($('meWorkBody').textContent).toContain(window.DadamMyPageWork.SUSPENDED_NOTE);
    expect($('meWorkBody').textContent).not.toContain('모집중');
  });

  test('글은 글자로만 — 팩토리 이름 · 다음 작업 · 대시보드 칸', async () => {
    const bad = '<img src=x onerror=alert(1)>';
    await load({
      url: '/segan/me.html#dash-basic',
      partner: member({ name: bad }),
      workMe: { ...WORKER, next_job: { ...WORKER.next_job, title: bad } },
    });
    expect($('meHub').querySelector('img')).toBeNull();
    expect($('mePartnerVal').textContent).toBe(bad);
    expect($('meCompany').textContent).toBe(bad + ' · 대표');
    expect($('meWorkBody').textContent).toContain(bad);
    expect($('meDashBody').querySelector('img')).toBeNull();
    expect(tile('내 팩토리')).toBeDefined();
    expect(tiles().find((t) => t[0] === '내 팩토리')).toEqual(['내 팩토리', null, bad]);
  });

  test('알림 칸이 열리면(segan/push.js) 내 계정에 알림 줄', async () => {
    await load();
    expect(row('알림')).toBeUndefined();
    $('mePush').hidden = false;
    await flush();
    expect(row('알림', 'basic').getAttribute('href')).toBe('#notify');
  });
});

describe('메뉴 — 큰 메뉴 이름은 대시보드, ▾ 는 하위 줄만 (한 번에 하나, 폰 · PC 같다)', () => {
  test('폰 — 처음엔 처음 보이는 큰 메뉴, ▾ 를 누르면 그것만 · 다시 누르면 접는다, 고른 것은 이 탭 동안 기억', async () => {
    await load({ partner: member(), ledger: ok({ money: true, level: 'full' }) });
    expect(opened()).toEqual(['project']);
    expect(toggle('project').getAttribute('aria-expanded')).toBe('true');
    expect(toggle('ledger').getAttribute('aria-expanded')).toBe('false');
    toggle('ledger').click();
    expect(screen()).toBe(''); // ▾ 는 화면을 바꾸지 않는다
    expect(opened()).toEqual(['ledger']);
    expect(toggle('ledger').getAttribute('aria-expanded')).toBe('true');
    expect(toggle('project').getAttribute('aria-expanded')).toBe('false');
    expect(sessionStorage.getItem('segan.me.open')).toBe('ledger');
    toggle('ledger').click();
    expect(opened()).toEqual([]);
    // 하위 화면(알림 · 새로 고침으로 바로 온 직원 화면)에서 돌아오면 그 화면이 든 큰 메뉴가 펼쳐져 있다
    await load({ url: '/segan/me.html#staff', partner: member() });
    $('meBack').click();
    expect(screen()).toBe('');
    expect(opened()).toEqual(['people']);
  });

  test('큰 메뉴 이름을 누르면 그 대시보드 (기록 하나) · 그 큰 메뉴를 펼친다', async () => {
    await load({ partner: member(), ledger: ok({ money: true, level: 'full' }) });
    const before = window.history.length;
    dashBtn('ledger').click();
    expect(window.location.hash).toBe('#dash-ledger');
    expect(window.history.length).toBe(before + 1);
    expect(screen()).toBe('dash-ledger');
    expect($('meTitle').textContent).toBe('회계');
    expect(opened()).toEqual(['ledger']);
    expect(dashBtn('ledger').getAttribute('aria-current')).toBe('page');
    $('meBack').click();
    await flush();
    expect(screen()).toBe('');
    expect(opened()).toEqual(['ledger']);
  });

  test('PC — ▾ 도 접고 편다 (화면은 그대로), 처음엔 지금 대시보드의 큰 메뉴', async () => {
    await load({ wide: true, partner: member() });
    expect(screen()).toBe('dash-project');
    expect(opened()).toEqual(['project']);
    toggle('basic').click();
    expect(opened()).toEqual(['basic']);
    expect(toggle('basic').getAttribute('aria-expanded')).toBe('true');
    expect(toggle('project').getAttribute('aria-expanded')).toBe('false');
    toggle('basic').click();
    expect(opened()).toEqual([]);
    expect(screen()).toBe('dash-project');
  });

  test('CSS — 하위 줄은 접어 두고 .is-open 만 펼친다 (PC 도), ▾ 는 펼치면 돈다', () => {
    const css = read('segan/shell.css');
    expect(css).toMatch(/\.me-subs\s*\{[^}]*display:\s*none;/);
    expect(css).toMatch(/\.me-menu\.is-open > \.me-subs\s*\{\s*display:\s*block;/);
    expect(css).toMatch(
      /\.me-menu\.is-open \.me-chev::before\s*\{\s*transform:\s*rotate\(180deg\);/
    );
    const wide = css
      .split('@media (min-width: 1100px)')
      .slice(1)
      .find((b) => b.includes('.me-layout'));
    expect(wide).not.toMatch(/\.me-subs[^{]*\{[^}]*display:\s*block/);
    // 직원 화면은 업체 칸 안 직원 · 초대만, 다른 화면에서는 직원 · 초대를 감춘다
    expect(css).toMatch(
      /#partner:not\(\[data-me-view='staff'\]\) \.me-pt-staff\s*\{\s*display:\s*none;/
    );
  });
});

describe('대시보드 — #dash-이름 (하위 줄마다 칸, 아래에 그 메뉴의 칸)', () => {
  test('프로젝트 관리 (업체) — 단계별 프로젝트 수 · 처리 중 A/S, 아래에 모든 단계 프로젝트', async () => {
    await load({
      url: '/segan/me.html#dash-project',
      partner: member(),
      companyProjects: PROJECTS,
    });
    expect(screen()).toBe('dash-project');
    expect($('meTitle').textContent).toBe('프로젝트 관리');
    expect($('meDashTitle').textContent).toBe('프로젝트 관리');
    // 단계 칸은 없다 — 왼쪽 메뉴 줄과 같은 화면이라 뺐고, 수는 그 줄에 적는다 (2026-11-21 대표님)
    expect(tiles()).toEqual([]);
    expect($('meDashBody').hidden).toBe(true);
    expect(counts()).toEqual([
      ['상담 요청', '1'],
      ['설계', '1'],
      ['견적 · 계약', '1'],
      ['생산', '1'],
      ['설치', '1'],
      ['A/S', '0'],
    ]);
    expect(onScreen()).toEqual(['meDash', 'partner']);
    expect(partnerParts()).toEqual(['partnerProjects']);
    expect($('partnerProjects').querySelectorAll('[data-project]')).toHaveLength(5); // 모든 단계
    expect(lit()).toEqual(['프로젝트 관리']);
    // 왼쪽 줄을 누르면 그 화면 (기록 하나 — 대시보드에서 왔다)
    row('견적 · 계약').click();
    expect(screen()).toBe('p-quote');
    expect(window.history.state).toEqual({ meFrom: 'dash-project' });
    expect(lit()).toEqual(['견적 · 계약']);
  });

  test('프로젝트 관리 — 실측은 「상담 요청」 장 안의 작은 책갈피 (2026-12-08): 서버가 실측 단계를 쓸 때만(visit_ready · DB 0079), 수는 상담 요청에 더한다', async () => {
    const items = [
      projectOf(1, { step: 'consult' }),
      projectOf(2, { step: 'measure' }),
      projectOf(3, { step: 'measure' }),
      projectOf(4, { stage: 'design', step: 'design' }),
      projectOf(5, { step: 'measure', status: 'on_hold' }), // 보류는 세지 않는다
    ];
    // 아직 쓰지 않는 서버 — 실측 책갈피가 없다 (상담 요청 장은 화면 하나)
    await load({
      url: '/segan/me.html#p-consult',
      partner: member(),
      companyProjects: ok({ company: { id: CO }, can_manage: false, items: items.slice(0, 1) }),
    });
    expect(counts().map((c) => c[0])).toEqual(['상담 요청', '설계', '견적 · 계약', '생산', '설치', 'A/S']);
    // 팩토리의 상담 요청 장 — 홈페이지 요청 · 직접 추가 (2026-12-08 「상담 요청 추가」)
    expect(chips()).toEqual(['홈페이지 요청', '직접 추가']);
    await load({
      url: '/segan/me.html#p-consult',
      partner: member(),
      companyProjects: ok({ company: { id: CO }, can_manage: false, visit_ready: true, items }),
    });
    // 「실측」 줄은 따로 없다 — 상담 1 + 실측 2
    expect(counts()).toEqual([
      ['상담 요청', '3'],
      ['설계', '1'],
      ['견적 · 계약', '0'],
      ['생산', '0'],
      ['설치', '0'],
      ['A/S', '0'],
    ]);
    expect(row('실측')).toBeUndefined();
    // 팩토리의 상담 화면은 「홈페이지 요청」 — 작은 책갈피마다 색 · 수
    expect(chips()).toEqual(['홈페이지 요청', '직접 추가', '실측']);
    expect(chip('홈페이지 요청').getAttribute('data-tone')).toBe('sales');
    expect(chip('홈페이지 요청').getAttribute('data-n')).toBe('1');
    // 직접 추가 — 보라, 수 = 직접 적은 상담 단계 프로젝트 (segan/partner-projects.js directCount)
    expect(chip('직접 추가').getAttribute('data-tone')).toBe('design');
    expect(chip('직접 추가').getAttribute('data-n')).toBe('0');
    expect(chip('직접 추가').getAttribute('href')).toBe('#p-direct');
    expect(chip('실측').getAttribute('data-tone')).toBe('install');
    expect(chip('실측').getAttribute('data-n')).toBe('2');
    expect(chip('실측').getAttribute('href')).toBe('#p-measure');
    chip('실측').click();
    expect(screen()).toBe('p-measure');
    expect($('meTitle').textContent).toBe('실측');
    expect(partnerParts()).toEqual(['partnerProjects']);
    expect($('partnerProjects').querySelectorAll('[data-project]')).toHaveLength(2); // 실측 단계 · 진행 중만 (보류는 아래 묶음)
    expect(chipOn()).toBe('실측');
    expect(lit()).toEqual(['상담 요청']);
  });

  test('프로젝트 관리 — 끝난 프로젝트는 세지 않고, 서버가 정한 지금 단계(step)가 있으면 그것으로 센다', async () => {
    await load({
      url: '/segan/me.html#dash-project',
      partner: member(),
      companyProjects: ok({
        company: { id: CO },
        can_manage: false,
        items: [
          projectOf(1, { status: 'closed' }),
          projectOf(2, { stage: 'consult', step: 'make' }),
          projectOf(3, { stage: 'order', order: { status: 'completed' }, step: 'done' }),
        ],
      }),
    });
    expect(counts()).toEqual([
      ['상담 요청', '0'],
      ['설계', '0'],
      ['견적 · 계약', '0'],
      ['생산', '1'],
      ['설치', '0'],
      ['A/S', '0'],
    ]);
  });

  test('프로젝트 관리 (고객) — 끝난 프로젝트(시공 완료 · 수주 완료)는 「설치」에 세지 않는다 (2026-12-08 6차 리허설 — 고객 겸 작업자 「설치 3」)', async () => {
    await load({
      url: '/segan/me.html#dash-project',
      projects: ok([
        projectOf(1, { stage: 'installed', order: { status: 'completed' } }),
        projectOf(2, { stage: 'order', order: { status: 'completed' } }),
        projectOf(3, { stage: 'installed' }),
        projectOf(4, { stage: 'order', order: { status: 'delivered' } }),
        projectOf(5, { stage: 'order', order: { status: 'in_production' } }),
      ]),
    });
    expect(counts()).toEqual([
      ['상담 요청', '0'],
      ['설계', '0'],
      ['견적 · 계약', '0'],
      ['제작', '1'],
      ['설치', '1'],
      ['A/S', '0'],
    ]);
  });

  test('프로젝트 관리 (고객) — 내 프로젝트 · 내 A/S 로 센다, 아래에 내 프로젝트', async () => {
    await load({ url: '/segan/me.html#dash-project', projects: ok([]) });
    expect(tiles()).toEqual([]);
    expect(counts()).toEqual(PJ_CUSTOMER.map((l) => [l, '0']));
    expect(onScreen()).toEqual(['meDash', 'meProjectSection']);
    expect($('meProjectTitle').textContent).toBe('내 프로젝트');
  });

  test('회계 — 줄마다 칸 (수 없이), 회계 요약을 못 읽으면 칸만', async () => {
    await load({
      url: '/segan/me.html#dash-ledger',
      partner: member(),
      ledger: ok({ money: true, level: 'full' }),
    });
    expect(tiles().map((t) => t[0])).toEqual(LEDGER);
    expect(tiles().every((t) => t[1] === null)).toBe(true);
    expect(tile('한눈에').getAttribute('href')).toBe('ledger.html#board');
    expect(onScreen()).toEqual(['meDash']);
  });

  test('구매 · 재고 — 준비 중 칸 · 인사 — 화면 칸을 누르면 그 화면', async () => {
    await load({ url: '/segan/me.html#dash-stock', partner: member({ plan: 'expert' }) });
    expect(tiles()).toEqual(STOCK.map((l) => [l, null, '준비 중']));
    await load({ url: '/segan/me.html#dash-people', partner: member() });
    expect(tiles().map((t) => t[0])).toEqual(['직원', '근무 일정', '작업자']);
    tile('직원').click();
    expect(screen()).toBe('staff');
    expect(lit()).toEqual(['직원']);
  });

  test('내 계정 — 줄의 값(구독 상태)을 작은 글로', async () => {
    await load({ url: '/segan/me.html#dash-basic' });
    expect(tiles().find((t) => t[0] === '크레딧 · 구독')).toEqual(['크레딧 · 구독', null, '없음']);
  });

  test('볼 수 없는 메뉴의 대시보드 — 「볼 수 있는 내용이 없습니다」', async () => {
    await load({ url: '/segan/me.html#dash-platform' });
    expect(onScreen()).toEqual([]);
    expect($('mePaneNote').textContent).toBe('볼 수 있는 내용이 없습니다.');
  });
});

describe('구역 — 프로젝트 관리 하위 줄이 묶은 화면 (같은 기록 안에서)', () => {
  test('견적 · 계약 (업체) — 견적 · 계약 · 수금 · 고객, 누르면 기록을 늘리지 않고 바꾼다', async () => {
    await load({ url: '/segan/me.html#p-quote', partner: member({ plan: 'expert' }) });
    expect(chips()).toEqual(['견적', '계약', '수금', '고객']);
    expect(chipOn()).toBe('견적');
    expect(lit()).toEqual(['견적 · 계약']);
    const before = window.history.length;
    chip('계약').click();
    expect(window.location.hash).toBe('#p-contract');
    expect(window.history.length).toBe(before);
    expect(screen()).toBe('p-contract');
    expect($('meTitle').textContent).toBe('계약');
    expect(chipOn()).toBe('계약');
    chip('수금').click();
    // 수금 표는 수주 스크립트(orders.js)가 그린다 — 여기서는 올리지 않아 「불러오지 못했습니다」 (표는 segan-orders 시험)
    expect($('mePaneNote').textContent).toContain('수금을 불러오지 못했습니다.');
    expect(chips()).toHaveLength(4);
    // 「‹ 마이페이지」 — 바로 온 기록이라 메뉴로 바꾼다
    $('meBack').click();
    expect(screen()).toBe('');
    expect(opened()).toEqual(['project']);
  });

  test('상담 요청 › 직접 추가 (#p-direct) — 프로젝트 칸이 「직접 추가」 보기로: 적는 칸 + 직접 적은 상담 단계 프로젝트 (2026-12-08)', async () => {
    await load({
      url: '/segan/me.html#p-direct',
      partner: member(),
      companyProjects: ok({
        company: { id: CO },
        can_manage: true,
        items: [
          projectOf(1, { stage: 'consult', step: 'consult', source: 'direct' }),
          projectOf(2, { stage: 'consult', step: 'consult' }),
        ],
      }),
    });
    expect(screen()).toBe('p-direct');
    expect($('meTitle').textContent).toBe('직접 추가');
    expect(lit()).toEqual(['상담 요청']);
    expect(window.SeganPartnerProjects.state.view).toMatchObject({ stage: 'consult', direct: true });
    expect(chip('직접 추가').getAttribute('aria-current')).toBe('page');
    expect(chip('직접 추가').getAttribute('data-n')).toBe('1');
    const box = $('partnerProjects');
    expect(box.querySelector('[data-act="open"]').textContent).toBe('+ 상담 요청 추가');
    expect(box.querySelectorAll('[data-project]')).toHaveLength(1);
    // 옆 장으로 가면 보기가 풀린다
    chip('홈페이지 요청').click();
    expect(screen()).toBe('p-consult');
  });

  test('견적 · 계약 (고객) — 견적 · 계약 (수금 · 고객은 업체만)', async () => {
    await load({ url: '/segan/me.html#p-quote', projects: ok([]) });
    expect(chips()).toEqual(['견적', '계약']);
    expect(lit()).toEqual(['견적 · 계약']);
  });

  test('옛 주소(#partner-consults)는 그 화면의 줄을 밝힌다 · 화면 하나뿐이면 구역이 없다', async () => {
    await load({ url: '/segan/me.html#partner-consults', partner: member({ plan: 'expert' }) });
    expect(lit()).toEqual(['상담 요청']);
    expect(chips()).toEqual(['홈페이지 요청', '직접 추가']); // 실측 단계를 쓰지 않는 서버 — 실측 책갈피만 없다
    await load({ url: '/segan/me.html#p-install', partner: member({ plan: 'expert' }) });
    expect(chips()).toEqual([]);
  });

  test('설계 — 플래너를 쓰면 「플래너 열기」 (PC 브라우저면 새 탭)', async () => {
    await load({ wide: true, url: '/segan/me.html#p-design', partner: member(), planner: PLANNER });
    expect(chips()).toEqual(['설계', '플래너 열기']);
    const a = chip('플래너 열기');
    expect(a.getAttribute('href')).toBe('planner/');
    expect([a.getAttribute('target'), a.getAttribute('rel')]).toEqual(['_blank', 'noopener']);
    await load({ url: '/segan/me.html#p-design', partner: member() });
    expect(chips()).toEqual([]);
  });
});

describe('하위 화면 — 주소 #이름', () => {
  test.each([
    [
      '#partner',
      'partner',
      ['mePartnerTitle', 'mePartner'],
      '내 팩토리',
      '내 팩토리다담 협력 주방',
    ],
    ['#partner-consults', 'partner-consults', ['partner-consults'], '상담', '상담 요청'],
    ['#partner-projects', 'partner-projects', ['partnerProjects'], '프로젝트', null],
    ['#as', 'as', ['as'], 'A/S함', 'A/S'],
    // 단계 화면은 그 단계의 도구만 — 프로젝트 목록은 프로젝트 관리 한 곳에 (2026-11-23 대표님 「반복 목록 뺌」).
    //   생산만 예외 — 우리 생산 단계 프로젝트 (2026-12-08, 아래 시험. 제작 의뢰함은 옆 작은 책갈피)
    ['#p-consult', 'p-consult', ['partner-consults'], '상담', '상담 요청'],
    ['#p-design', 'p-design', ['partnerProjects'], '설계', '설계'],
    ['#p-make', 'p-make', ['partnerProjects'], '제작', '생산'],
    ['#p-as', 'p-as', ['as'], 'A/S', 'A/S'],
  ])(
    '%s → 업체 칸의 그 부분만 (제목 · 「‹ 마이페이지」 · 밝힌 하위 줄)',
    async (hash, name, parts, title, litRow) => {
      await load({ url: '/segan/me.html' + hash, partner: member({ plan: 'expert' }) });
      expect(screen()).toBe(name);
      expect(onScreen()).toEqual(['partner']);
      expect(partnerParts()).toEqual(parts);
      expect($('meTitle').textContent).toBe(title);
      expect($('meBack').hidden).toBe(false);
      expect($('mePaneNote').hidden).toBe(true);
      const current = [...$('meHub').querySelectorAll('a[aria-current="page"]')].map(labelOf);
      expect(current).toEqual(litRow ? [litRow] : []);
      expect(document.title).toBe(title + ' · 마이페이지 · SEGAN');
    }
  );

  test('생산 장 — 우리 생산 단계 프로젝트가 먼저, 제작 의뢰함은 옆 작은 책갈피 (2026-12-08 대표님 「생산메뉴에 프로젝트가 없음」 → 책갈피로 나눔)', async () => {
    await load({ partner: member({ plan: 'expert' }), companyProjects: PROJECTS });
    // 의뢰함 모듈이 칸을 연 모습 (segan/factory-requests.js 가 읽은 뒤 hidden 을 푼다)
    $('factory-requests').hidden = false;
    window.history.replaceState(null, '', '/segan/me.html#p-make');
    window.dispatchEvent(new window.HashChangeEvent('hashchange'));
    await flush();
    expect(screen()).toBe('p-make');
    expect(partnerParts()).toEqual(['partnerProjects']);
    expect($('partnerProjects').querySelectorAll('[data-project]')).toHaveLength(1); // 생산 단계만
    expect(chips()).toEqual(['프로젝트', '제작 의뢰함']);
    expect(chip('프로젝트').getAttribute('data-tone')).toBe('make');
    expect(chip('프로젝트').getAttribute('data-n')).toBe('1');
    expect(chip('제작 의뢰함').getAttribute('data-tone')).toBe('sales');
    const before = window.history.length;
    chip('제작 의뢰함').click();
    expect(window.history.length).toBe(before); // 같은 기록 안에서
    expect(screen()).toBe('p-requests');
    expect(partnerParts()).toEqual(['factory-requests']);
    expect($('meTitle').textContent).toBe('제작 의뢰함');
    expect(lit()).toEqual(['생산']);
    // 알림이 여는 옛 주소 — 그 칸 그대로, 생산 책갈피 · 제작 의뢰함을 밝힌다
    window.history.replaceState(null, '', '/segan/me.html#factory-requests');
    window.dispatchEvent(new window.HashChangeEvent('hashchange'));
    await flush();
    expect(screen()).toBe('factory-requests');
    expect(partnerParts()).toEqual(['factory-requests']);
    expect(chipOn()).toBe('제작 의뢰함');
    expect(lit()).toEqual(['생산']);
  });

  test('단계 화면 — 도구가 없는 단계는 프로젝트 목록을 그 단계로 고른다 (머리글은 「프로젝트」). 단계는 책갈피가 고르므로 목록 위에 단계 단추가 없다', async () => {
    await load({ url: '/segan/me.html#p-design', partner: member({ plan: 'expert' }) });
    const list = $('partnerProjects');
    expect(list.querySelector('.me-pt-sub').textContent).toBe('프로젝트');
    expect(list.querySelectorAll('.pj-chip')).toHaveLength(0);
    expect(window.SeganPartnerProjects.state.view.stage).toBe('design');
  });

  test('준비 중 — 구매 · 재고 · 근무 일정 · Manager 의 A/S: 칸 없이 안내 한 줄', async () => {
    await load({ url: '/segan/me.html#stock-board', partner: member({ plan: 'expert' }) });
    expect(onScreen()).toEqual([]);
    expect($('mePaneNote').hidden).toBe(false);
    expect($('mePaneNote').classList.contains('me-soon')).toBe(true);
    expect($('mePaneNote').textContent).toContain('재고 관리는 준비 중입니다.');
    expect($('meTitle').textContent).toBe('기본 자재');
    await load({ url: '/segan/me.html#p-as', partner: member({ plan: 'manager' }) });
    expect($('mePaneNote').textContent).toBe(window.SeganMe.TEXT.managerAs);
    await load({ url: '/segan/me.html#schedule', partner: member() });
    expect($('meTitle').textContent).toBe('근무 일정');
    expect($('mePaneNote').textContent).toContain('근무 일정은 준비 중입니다.');
  });

  test('인사 › 직원 — 업체 칸 안 직원 · 초대만 (data-me-view staff), 내 팩토리 화면에는 직원 · 초대가 없다', async () => {
    await load({ url: '/segan/me.html#staff', partner: member() });
    expect(screen()).toBe('staff');
    expect(partnerParts()).toEqual(['mePartner']);
    expect($('partner').getAttribute('data-me-view')).toBe('staff');
    expect($('mePartner').querySelector('.me-pt-staff')).not.toBeNull();
    expect($('meTitle').textContent).toBe('직원');
    await load({ url: '/segan/me.html#partner', partner: member() });
    expect($('partner').getAttribute('data-me-view')).toBe('');
    // Manager — 직원 화면이 없다
    await load({ url: '/segan/me.html#staff', partner: member({ plan: 'manager' }) });
    expect($('mePaneNote').textContent).toBe('볼 수 있는 내용이 없습니다.');
  });

  test.each([
    ['#consults', 'meConsultSection', '상담 내역'],
    ['#projects-mine', 'meProjectSection', '내 프로젝트'],
    ['#p-consult', 'meConsultSection', '상담'],
    ['#p-design', 'meProjectSection', '설계'],
  ])('고객 %s → 그 칸 하나', async (hash, id, title) => {
    await load({ url: '/segan/me.html' + hash, projects: ok([]) });
    expect(onScreen()).toEqual([id]);
    expect($('meTitle').textContent).toBe(title);
  });

  test('고객 A/S — 접수가 없으면 설치 화면에서 신청한다는 안내', async () => {
    await load({ url: '/segan/me.html#p-as', projects: ok([]) });
    expect(onScreen()).toEqual([]);
    expect($('mePaneNote').textContent).toBe(window.SeganMe.TEXT.noAsMine);
  });

  test('카드 등록이 끝나지 않고 돌아오면(?failed=1) 내 팩토리 화면에 안내', async () => {
    await load({ url: '/segan/me.html?failed=1&code=PAY_PROCESS_CANCELED', partner: partnerMe() });
    expect(window.location.hash).toBe('#partner');
    expect(screen()).toBe('partner');
    expect($('mePartner').querySelector('.me-pt-err').textContent).toBe(
      '결제가 완료되지 않았습니다. 다시 시도해 주세요.'
    );
  });

  test('못 여는 화면으로 오면 — 「볼 수 있는 내용이 없습니다」 (고객의 #as · 공장 구성원의 #partner)', async () => {
    await load({ url: '/segan/me.html#as' });
    expect(screen()).toBe('as');
    expect(onScreen()).toEqual([]);
    expect($('mePaneNote').hidden).toBe(false);
    expect($('mePaneNote').textContent).toBe('볼 수 있는 내용이 없습니다.');
    await load({ url: '/segan/me.html#partner', partner: HQ });
    expect($('partner').hidden).toBe(false); // 공장 구성원 — 업체 칸은 상담 · 프로젝트 · A/S함으로 열렸다
    expect($('mePartner').children).toHaveLength(0);
    expect(onScreen()).toEqual([]);
    expect($('mePaneNote').textContent).toBe('볼 수 있는 내용이 없습니다.');
  });

  test('모르는 # 는 메뉴', async () => {
    await load({ url: '/segan/me.html#nothing' });
    expect(screen()).toBe('');
    expect($('meBack').hidden).toBe(true);
    expect($('meTitle').textContent).toBe('마이페이지');
  });

  test('메뉴에서 누르면 기록을 넣고, 「‹ 마이페이지」 는 뒤로 가기로 메뉴에 돌아온다', async () => {
    await load({ partner: member({ plan: 'expert' }) });
    const before = window.history.length;
    row('상담 요청').click();
    expect(window.location.hash).toBe('#p-consult');
    expect(window.history.length).toBe(before + 1);
    expect(screen()).toBe('p-consult');
    expect($('meTitle').textContent).toBe('상담');
    $('meBack').click();
    await flush();
    expect(window.location.hash).toBe('');
    expect(screen()).toBe('');
    expect($('meTitle').textContent).toBe('마이페이지');
    expect($('meBack').hidden).toBe(true);
    // 앞으로 가기 — 다시 그 화면
    window.history.forward();
    await flush();
    expect(screen()).toBe('p-consult');
  });

  test('알림 · 새로 고침으로 바로 왔으면 「‹ 마이페이지」 가 이 기록을 메뉴로 바꾼다 (뒤로 가면 앱 밖)', async () => {
    await load({ url: '/segan/me.html#as', partner: member({ plan: 'expert' }) });
    const before = window.history.length;
    $('meBack').click();
    expect(window.location.hash).toBe('');
    expect(window.location.pathname).toBe('/segan/me.html');
    expect(window.history.length).toBe(before);
    expect(screen()).toBe('');
    expect(opened()).toEqual(['project']); // A/S함이 든 프로젝트 관리를 펼쳐 둔다
  });

  test('보이는 화면이 바뀔 때마다 한 번 알린다 (segan-me-screen) — 메뉴에서 누르면 hashchange 가 없어, 열 때 읽는 화면이 이것을 듣는다', async () => {
    await load({ partner: member({ plan: 'expert' }) });
    const heard = [];
    const onScreen = (e) => heard.push(e.detail.screen);
    const onHash = jest.fn();
    window.addEventListener('segan-me-screen', onScreen);
    window.addEventListener('hashchange', onHash);
    try {
      row('상담 요청').click();
      await flush();
      expect(window.location.hash).toBe('#p-consult');
      expect(onHash).not.toHaveBeenCalled(); // 기록만 넣는다 (pushState)
      expect(heard).toEqual(['p-consult']);
      // 같은 화면을 다시 맞춰도 (목록이 바뀜 · 같은 줄을 또 누름 · 같은 주소의 hashchange) 알리지 않는다
      window.SeganPartnerProjects.onChange();
      row('상담 요청').click();
      window.dispatchEvent(new Event('hashchange'));
      await flush();
      expect(heard).toEqual(['p-consult']);
      // 메뉴로 돌아가도 · 알림이 # 만 바꿔도 한 번씩
      $('meBack').click();
      await flush();
      expect(screen()).toBe('');
      expect(heard).toEqual(['p-consult', '']);
      window.history.replaceState(null, '', '/segan/me.html#as');
      window.dispatchEvent(new window.HashChangeEvent('hashchange'));
      await flush();
      expect(screen()).toBe('as');
      expect(heard).toEqual(['p-consult', '', 'as']);
    } finally {
      window.removeEventListener('segan-me-screen', onScreen);
      window.removeEventListener('hashchange', onHash);
    }
  });

  test('앱이 열린 채 알림이 # 만 바꾸면 그 화면으로', async () => {
    await load({ partner: member({ plan: 'expert' }) });
    window.history.replaceState(null, '', '/segan/me.html#as');
    window.dispatchEvent(new window.HashChangeEvent('hashchange'));
    await flush();
    expect(screen()).toBe('as');
    expect(partnerParts()).toEqual(['as']);
  });

  test('로그인 전 — 하위 화면 · 대시보드 주소면 로그인 뒤 같은 화면으로', async () => {
    for (const name of [
      'partner',
      'partner-consults',
      'as',
      'consults',
      'notify',
      'p-consult',
      'staff',
      'dash-project',
    ]) {
      await load({ session: null, url: '/segan/me.html#' + name });
      expect(
        document.querySelector('[data-auth-view="signed-out"] a.sg-btn').getAttribute('href')
      ).toBe('../login.html?redirect=' + encodeURIComponent('segan/me.html#' + name));
    }
    await load({ session: null, url: '/segan/me.html#nothing' });
    expect(
      document.querySelector('[data-auth-view="signed-out"] a.sg-btn').getAttribute('href')
    ).toBe('../login.html?redirect=' + encodeURIComponent('segan/me.html'));
  });
});

describe('움직임 — 들어온 쪽으로 (segan/motion.js · CLAUDE.md 「SEGAN 모션 규칙」)', () => {
  afterEach(() => {
    delete window.SeganMotion;
  });

  test('폰 — 하위 화면은 오른쪽에서, 메뉴는 왼쪽에서 들어온다 · 펼친 하위 줄은 차례로 내려온다', async () => {
    await load({ partner: member({ plan: 'expert' }) });
    const enter = jest.fn();
    window.SeganMotion = { enter };
    row('상담 요청').click();
    expect(enter).toHaveBeenCalledWith($('mePane'), {
      transform: 'translateX(28px)',
      opacity: 0.3,
    });
    enter.mockClear();
    $('meBack').click();
    await flush();
    expect(enter).toHaveBeenCalledWith($('meHub'), {
      transform: 'translateX(-28px)',
      opacity: 0.3,
    });
    enter.mockClear();
    toggle('basic').click();
    const rows = [
      ...$('meHub').querySelectorAll('[data-menu="basic"] li[data-me-item]:not([hidden])'),
    ];
    expect(rows.length).toBeGreaterThan(1);
    expect(enter.mock.calls.map((c) => c[0])).toEqual(rows);
    expect(enter.mock.calls[1]).toEqual([
      rows[1],
      { transform: 'translateY(-6px)', opacity: 0.2 },
      28,
    ]);
    // 접을 때는 움직이지 않는다
    enter.mockClear();
    toggle('basic').click();
    expect(enter).not.toHaveBeenCalled();
  });

  test('폰 — 구역 단추는 차례대로 좌우에서 (뒤 단추는 오른쪽, 앞 단추는 왼쪽)', async () => {
    await load({ url: '/segan/me.html#p-quote', partner: member({ plan: 'expert' }) });
    const enter = jest.fn();
    window.SeganMotion = { enter };
    chip('계약').click();
    expect(enter.mock.calls).toEqual([
      [$('mePane'), { transform: 'translateX(28px)', opacity: 0.3 }],
    ]);
    enter.mockClear();
    chip('견적').click();
    expect(enter.mock.calls).toEqual([
      [$('mePane'), { transform: 'translateX(-28px)', opacity: 0.3 }],
    ]);
  });

  test('줄의 수가 바뀌면 굴린다 — 실제 segan/motion.js 로 (적는 꼴 없이 불러 메뉴 맞추기가 멈추던 것, 2026-12-08), 끝은 새 수', async () => {
    await load({
      url: '/segan/me.html#dash-project',
      partner: member(),
      companyProjects: PROJECTS,
    });
    expect(counts()[0]).toEqual(['상담 요청', '1']);
    // 실제 움직임 파일 — 화면 주기는 손으로 돌린다 (16ms 씩)
    const raf = window.requestAnimationFrame;
    const caf = window.cancelAnimationFrame;
    let t = 0;
    let queue = [];
    window.requestAnimationFrame = (fn) => {
      queue.push(fn);
      return queue.length;
    };
    window.cancelAnimationFrame = () => {};
    jest.spyOn(window.performance, 'now').mockImplementation(() => t);
    const step = (n) => {
      for (let i = 0; i < n; i++) {
        t += 16;
        const q = queue;
        queue = [];
        q.forEach((fn) => fn(t));
      }
    };
    try {
      (0, eval)(read('segan/motion.js'));
      expect(typeof window.SeganMotion.roll).toBe('function');
      // 상담 단계 프로젝트가 둘 더 생겼다 — 목록을 다시 읽으면 partner-projects 가 onChange(= 메뉴 맞추기)를 부른다
      const more = ok({
        company: { id: CO },
        can_manage: false,
        items: [...PROJECTS.body.data.items, projectOf(6), projectOf(7)],
      });
      const prev = window.fetch;
      window.fetch = jest.fn(async (url, init) =>
        url === WORK + '/company/projects'
          ? { ok: true, status: 200, json: async () => more.body }
          : prev(url, init)
      );
      const sync = jest.spyOn(window.SeganPartnerProjects, 'onChange');
      expect(await window.SeganPartnerProjects.reload()).toBe(true);
      expect(sync.mock.results.map((r) => r.type)).toEqual(['return']); // 던지지 않는다
      expect(counts()[0]).toEqual(['상담 요청', '1']); // 처음은 지난 수 — 여기서 굴러간다
      await flush(); // 미룬 시작
      step(200);
      expect(counts()).toEqual([
        ['상담 요청', '3'],
        ['설계', '1'],
        ['견적 · 계약', '1'],
        ['생산', '1'],
        ['설치', '1'],
        ['A/S', '0'],
      ]);
      expect($('partnerProjects').querySelectorAll('[data-project]')).toHaveLength(7);
    } finally {
      window.requestAnimationFrame = raf;
      window.cancelAnimationFrame = caf;
    }
  });

  test('움직임 파일이 없으면 그대로 (화면만 바뀐다)', async () => {
    await load({ partner: member({ plan: 'expert' }) });
    row('상담 요청').click();
    expect(screen()).toBe('p-consult');
  });
});

describe('PC 1100px~ — 왼쪽 메뉴 + 오른쪽 하위 화면', () => {
  test('# 없이 — 처음 보이는 큰 메뉴의 대시보드 (업체 · 고객 모두 프로젝트 관리), 제목은 마이페이지 그대로', async () => {
    await load({ wide: true, partner: member({ plan: 'expert' }) });
    expect(screen()).toBe('dash-project');
    expect(window.location.hash).toBe('');
    expect(onScreen()).toEqual(['meDash', 'partner']);
    expect(partnerParts()).toEqual(['partnerProjects']);
    expect(dashBtn('project').getAttribute('aria-current')).toBe('page');
    expect($('meTitle').textContent).toBe('마이페이지');
    expect($('meBack').hidden).toBe(true);
    await load({ wide: true });
    expect(screen()).toBe('dash-project');
    expect(onScreen()).toEqual(['meDash']);
  });

  test('다담 공장 구성원 · 다담 본사 구성원(관리자) — 처음 대시보드', async () => {
    await load({ wide: true, partner: HQ });
    expect(screen()).toBe('dash-project');
    await load({ wide: true, partner: PLATFORM, isAdmin: true });
    expect(screen()).toBe('dash-home');
    expect(tiles().map((t) => t[0])).toEqual(HOME);
  });

  test('# 가 있어도 제목은 마이페이지 (왼쪽 메뉴가 늘 보인다)', async () => {
    await load({ wide: true, url: '/segan/me.html#consults' });
    expect(screen()).toBe('consults');
    expect($('meTitle').textContent).toBe('마이페이지');
  });

  test('CSS — 1100px~ 두 칸 · 1100px 아래는 메뉴와 하위 화면을 나눠 보인다', () => {
    const css = read('segan/shell.css');
    const wide = css
      .split('@media (min-width: 1100px)')
      .slice(1)
      .find((b) => b.includes('.me-layout'));
    expect(wide).toMatch(/\.me-layout\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:/);
    expect(wide).toMatch(/\.me-back\s*\{\s*display:\s*none;/);
    const narrow = css.split('@media (max-width: 1099.98px)')[1];
    expect(narrow).toMatch(/\.me-main\[data-me-screen=''\] \.me-pane\s*\{\s*display:\s*none;/);
    expect(narrow).toMatch(
      /\.me-main:not\(\[data-me-screen=''\]\) \.me-hub\s*\{\s*display:\s*none;/
    );
    expect(css).toMatch(/\.me-pane \.me-off\s*\{\s*display:\s*none;/);
    // 큰 메뉴 단추(.me-menu-name)와 화면 틀(<main class="me-main">)은 이름을 나눠 쓴다 — 틀에 단추 모양이 붙지 않게
    expect(css).not.toMatch(/(^|\n)\s*\.me-main\s*\{/);
    const doc = new DOMParser().parseFromString(read('segan/me.html'), 'text/html');
    expect([...doc.querySelectorAll('.me-main')].map((el) => el.tagName)).toEqual(['MAIN']);
  });
});

describe('플래너 · PC 관리자 화면 — PC 브라우저에서만 새 탭', () => {
  test('PC 브라우저면 target _blank · rel noopener, 폰 · 태블릿이면 같은 창', async () => {
    await load({ wide: true, partner: PLATFORM, planner: PLANNER });
    const a = row('설계', 'project');
    expect([a.getAttribute('target'), a.getAttribute('rel')]).toEqual(['_blank', 'noopener']);
    await load({ partner: PLATFORM, planner: PLANNER });
    expect(row('설계', 'project').getAttribute('target')).toBeNull();
    // 설치한 앱 (PC 라도 같은 창)
    window.matchMedia = media({ ...PC, '(display-mode: standalone)': true });
    document.addEventListener('click', (e) => e.preventDefault(), { once: true }); // jsdom 은 이동하지 않는다
    row('설계', 'project').dispatchEvent(
      new window.MouseEvent('click', { bubbles: true, cancelable: true })
    );
    expect(row('설계', 'project').getAttribute('target')).toBeNull();
  });

  test('앱 안 줄(회계 · 앱 관리)은 늘 같은 창, PC 관리자 화면은 PC 에서 새 탭', async () => {
    await load({
      wide: true,
      partner: member(),
      isAdmin: true,
      ledger: ok({ money: true, level: 'full' }),
    });
    for (const label of ['한눈에', '오늘 현황', '상담 배정'])
      expect([label, row(label).getAttribute('target')]).toEqual([label, null]);
    expect(row('관리자 계정').getAttribute('target')).toBe('_blank');
  });
});

describe('책갈피 — 프로젝트 관리 (segan/bookmarks.js · segan/motion.js pager, 2026-12-08 대표님 「프로젝트 메뉴를 책갈피 형식으로」)', () => {
  /** 보이는 책갈피 — [[이름, 수], …] (감췄으면 []) */
  const tabs = () =>
    $('meTabs').hidden
      ? []
      : [...$('meTabs').querySelectorAll('.bm-tab')].map((a) => [
          a.querySelector('.bm-label').textContent,
          a.querySelector('.bm-n') ? a.querySelector('.bm-n').textContent : null,
        ]);
  const tab = (label) =>
    [...$('meTabs').querySelectorAll('.bm-tab')].find((a) => a.querySelector('.bm-label').textContent === label);
  const tabOn = () => {
    const a = $('meTabs').querySelector('.bm-tab[aria-current="page"]');
    return a ? a.querySelector('.bm-label').textContent : null;
  };
  const FACTORY = { bookmarks: true, partner: member(), companyProjects: PROJECTS };

  // 화면 주기는 손으로 돌린다 (16ms 씩) — 실제 segan/motion.js 의 스프링
  let t = 0;
  let queue = [];
  let raf;
  let caf;
  const step = (n) => {
    for (let i = 0; i < n; i++) {
      t += 16;
      const q = queue;
      queue = [];
      q.forEach((fn) => fn(t));
    }
  };
  /** 손가락 하나 — 폰 화면 너비 390 */
  const point = (type, x, y, extra = {}) => {
    const ev = new window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
    for (const [k, v] of Object.entries({ pointerId: 1, pointerType: 'touch', isPrimary: true, timeStamp: t, ...extra }))
      Object.defineProperty(ev, k, { value: v });
    (extra.target || $('partnerProjects')).dispatchEvent(ev);
    return ev;
  };
  const moved = () => $('mePane').style.getPropertyValue('--bm-x');
  const phone = () => Object.defineProperty($('mePane'), 'clientWidth', { value: 390, configurable: true });

  /** 화면을 연 다음에 화면 주기를 손에 쥔다 (여는 동안은 실제 주기 — 메뉴 맞추기가 그것을 기다린다) */
  const open = async (o) => {
    window.requestAnimationFrame = raf;
    window.cancelAnimationFrame = caf;
    await load(o);
    queue = [];
    window.requestAnimationFrame = (fn) => {
      queue.push(fn);
      return queue.length;
    };
    window.cancelAnimationFrame = () => {};
  };

  beforeEach(() => {
    t = 0;
    queue = [];
    raf = window.requestAnimationFrame;
    caf = window.cancelAnimationFrame;
    jest.spyOn(window.performance, 'now').mockImplementation(() => t);
  });
  afterEach(() => {
    window.requestAnimationFrame = raf;
    window.cancelAnimationFrame = caf;
    delete window.SeganMotion;
    delete window.SeganBookmarks;
  });

  test('막대 — 전체 + 메뉴의 하위 줄 차례대로, 책갈피마다 수. 메뉴에는 이름 한 줄만 (하위 줄 · ▾ 는 보이지 않는다)', async () => {
    await open({ ...FACTORY, url: '/segan/me.html#dash-project' });
    expect(tabs()).toEqual([
      ['전체', '5'],
      ['상담 요청', '1'],
      ['설계', '1'],
      ['견적 · 계약', '1'],
      ['생산', '1'],
      ['설치', '1'],
      ['A/S', '0'],
    ]);
    expect(tabOn()).toBe('전체');
    expect($('meTabs').previousElementSibling).toBeNull(); // 하위 화면의 맨 위
    expect($('mePane').classList.contains('me-pane-bm')).toBe(true);
    expect($('meTitle').textContent).toBe('프로젝트 관리');
    expect(tab('전체').getAttribute('href')).toBe('#dash-project');
    expect(tab('견적 · 계약').getAttribute('href')).toBe('#p-quote');
    // 메뉴 — 프로젝트 관리는 이름 한 줄 (하위 줄은 책갈피가 읽는 자리로만 남는다)
    expect($('meHub').querySelector('[data-menu="project"]').classList.contains('me-menu-bm')).toBe(true);
    const css = read('segan/shell.css');
    expect(css).toMatch(/\.me-menu\.me-menu-bm \.me-chev,\s*\.me-menu\.me-menu-bm > \.me-subs \{\s*display: none;/);
    // 책갈피 파일을 싣지 않으면 막대가 없다 (화면은 그대로)
    delete window.SeganBookmarks;
    await open({ partner: member(), companyProjects: PROJECTS, url: '/segan/me.html#dash-project' });
    expect($('meTabs').hidden).toBe(true);
    expect($('mePane').classList.contains('me-pane-bm')).toBe(false);
  });

  test('책갈피를 누르면 그 장으로 — 기록을 늘리지 않는다. 제목은 「프로젝트 관리」 그대로, 장마다 마지막에 본 작은 책갈피를 기억한다', async () => {
    await open({ ...FACTORY, url: '/segan/me.html#dash-project' });
    phone();
    const before = window.history.length;
    tab('견적 · 계약').click();
    step(200);
    expect(screen()).toBe('p-quote');
    expect(window.history.length).toBe(before);
    expect(tabOn()).toBe('견적 · 계약');
    expect($('meTitle').textContent).toBe('프로젝트 관리');
    expect(document.title).toBe('견적 · 마이페이지 · SEGAN');
    expect(chips()).toEqual(['견적', '계약', '수금', '고객']);
    expect(moved()).toBe(''); // 멈추면 아무것도 남기지 않는다
    expect($('mePane').classList.contains('is-paging')).toBe(false);
    chip('계약').click();
    expect(screen()).toBe('p-contract');
    expect(tabOn()).toBe('견적 · 계약');
    tab('설계').click();
    step(200);
    expect(screen()).toBe('p-design');
    expect(tab('견적 · 계약').getAttribute('href')).toBe('#p-contract');
    tab('견적 · 계약').click();
    step(200);
    expect(screen()).toBe('p-contract');
    // 「‹ 마이페이지」 — 바로 온 기록이라 메뉴로 바꾼다 (책갈피마다 뒤로 가지 않는다)
    $('meBack').click();
    expect(screen()).toBe('');
    expect(tabs()).toEqual([]);
  });

  test('프로젝트 관리 밖의 화면에는 막대가 없다 · 고객에게는 「제작」', async () => {
    await open({ bookmarks: true, url: '/segan/me.html#partner', partner: member({ plan: 'expert' }) });
    expect(screen()).toBe('partner');
    expect(tabs()).toEqual([]);
    expect($('mePane').classList.contains('me-pane-bm')).toBe(false);
    expect($('meTitle').textContent).toBe('내 팩토리');
    await open({ bookmarks: true, url: '/segan/me.html#p-design', projects: ok([]) });
    expect(tabs().map((x) => x[0])).toEqual(['전체', '상담 요청', '설계', '견적 · 계약', '제작', '설치', 'A/S']);
    expect(tabOn()).toBe('설계');
  });

  test('넘기기 — 손가락을 1:1 로 따라가고, 반을 넘겨 놓으면 다음 장으로 (기록은 그대로). 조금 끌다 놓으면 제자리', async () => {
    await open({ ...FACTORY, url: '/segan/me.html#dash-project' });
    phone();
    const before = window.history.length;
    point('pointerdown', 300, 200);
    point('pointermove', 295, 201); // 방향을 정하기 전 — 움직이지 않는다
    expect(moved()).toBe('');
    point('pointermove', 280, 202); // 여기서부터 따라간다 (정하느라 움직인 만큼 튀지 않는다)
    point('pointermove', 180, 204);
    expect(moved()).toBe('-100.0px');
    expect($('mePane').classList.contains('is-paging')).toBe(true);
    expect(screen()).toBe('dash-project'); // 놓기 전에는 바꾸지 않는다
    point('pointermove', 60, 204);
    expect(moved()).toBe('-220.0px');
    expect(tabOn()).toBe('상담 요청'); // 표시는 넘기는 만큼 옮겨 간다
    t += 300; // 멈췄다 놓는다 — 속도 0, 반(195)을 넘겼으므로 넘긴다
    point('pointerup', 60, 204);
    step(1);
    expect(screen()).toBe('p-consult'); // 반쯤 나갔을 때 내용을 바꾼다
    expect(parseFloat(moved())).toBeGreaterThan(0); // 새 장은 반대쪽(오른쪽)에서 들어온다
    step(200);
    expect(moved()).toBe('');
    expect($('mePane').classList.contains('is-paging')).toBe(false);
    expect(tabOn()).toBe('상담 요청');
    expect(window.history.length).toBe(before);
    // 조금 끌다 놓는다 — 제자리
    point('pointerdown', 300, 200);
    point('pointermove', 280, 200);
    point('pointermove', 230, 200);
    expect(moved()).toBe('-50.0px');
    t += 300;
    point('pointerup', 230, 200);
    step(200);
    expect(screen()).toBe('p-consult');
    expect(moved()).toBe('');
  });

  test('넘기기 — 빠르게 튕기면 조금만 끌어도 넘어간다 · 첫 장에서 앞으로는 고무줄 (넘어가지 않는다)', async () => {
    await open({ ...FACTORY, url: '/segan/me.html#p-design' });
    phone();
    point('pointerdown', 300, 200);
    t += 16;
    point('pointermove', 280, 200);
    t += 16;
    point('pointermove', 250, 200);
    t += 16;
    point('pointermove', 220, 200);
    expect(moved()).toBe('-60.0px');
    point('pointerup', 220, 200); // 0.05초에 80px — 놓은 속도로 멈출 곳이 반을 넘는다
    step(200);
    expect(screen()).toBe('p-quote');
    // 앞으로도 같다
    point('pointerdown', 100, 200);
    t += 16;
    point('pointermove', 120, 200);
    t += 16;
    point('pointermove', 160, 200);
    t += 16;
    point('pointermove', 200, 200);
    point('pointerup', 200, 200);
    step(200);
    expect(screen()).toBe('p-design');
    // 첫 장(전체)에서 앞으로 — 끌수록 버틴다, 놓으면 제자리
    await new Promise((r) => setTimeout(r, 100)); // 끌다 놓은 바로 뒤의 누름(0.08초)은 끌기의 끝으로 보고 넘긴다
    tab('전체').click();
    step(200);
    expect(screen()).toBe('dash-project');
    point('pointerdown', 100, 200, { target: $('meDash') });
    point('pointermove', 120, 200, { target: $('meDash') });
    point('pointermove', 220, 200, { target: $('meDash') });
    const x = parseFloat(moved());
    expect(x).toBeGreaterThan(30);
    expect(x).toBeLessThan(60); // 100px 끌었지만 반쯤만 따라온다 (고무줄 0.55)
    t += 300;
    point('pointerup', 220, 200, { target: $('meDash') });
    step(200);
    expect(screen()).toBe('dash-project');
    expect(moved()).toBe('');
  });

  test('넘기지 않는 것 — 마우스 · 세로 끌기 · 글 칸 · 지도 · 따로 표시한 칸 · 화면 끝 · 프로젝트 관리 밖', async () => {
    await open({ ...FACTORY, url: '/segan/me.html#p-design' });
    phone();
    const idle = () => {
      expect(moved()).toBe('');
      point('pointerup', 0, 0);
      step(50);
      expect(screen()).toBe('p-design');
    };
    // 마우스는 책갈피를 누른다
    point('pointerdown', 300, 200, { pointerType: 'mouse' });
    point('pointermove', 100, 200, { pointerType: 'mouse' });
    idle();
    // 세로로 먼저 움직였다 — 스크롤에 맡긴다 (그 뒤 옆으로 가도 그대로)
    point('pointerdown', 300, 200);
    point('pointermove', 302, 240);
    point('pointermove', 100, 260);
    idle();
    // 글 칸 · 지도 · 따로 표시한 칸
    const box = $('partnerProjects');
    box.insertAdjacentHTML(
      'beforeend',
      '<input id="tIn"><div class="sm-map" id="tMap"></div><div data-no-swipe><b id="tNo">x</b></div>'
    );
    for (const id of ['tIn', 'tMap', 'tNo']) {
      point('pointerdown', 300, 200, { target: $(id) });
      point('pointermove', 100, 200, { target: $(id) });
      idle();
    }
    // 화면 끝 24px — 기기의 뒤로 가기 끌기
    point('pointerdown', 10, 200);
    point('pointermove', 200, 200);
    idle();
    // 프로젝트 관리 밖 (막대가 없는 화면)
    window.history.replaceState(null, '', '/segan/me.html#partner');
    window.dispatchEvent(new window.HashChangeEvent('hashchange'));
    await flush();
    step(2);
    expect(tabs()).toEqual([]);
    point('pointerdown', 300, 200, { target: $('partner') });
    point('pointermove', 100, 200, { target: $('partner') });
    expect(moved()).toBe('');
    point('pointerup', 100, 200, { target: $('partner') });
    step(50);
    expect(screen()).toBe('partner');
  });

  test('동작 줄이기 — 움직임 없이 바로 바꾼다 · PC 는 흐려지기 (넘김 움직임 없이)', async () => {
    await open({ ...FACTORY, url: '/segan/me.html#dash-project' });
    phone();
    const reduce = (q) => ({
      matches: /prefers-reduced-motion/.test(q),
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    });
    window.matchMedia = reduce;
    tab('설계').click();
    expect(screen()).toBe('p-design'); // 화면 주기를 돌리지 않아도
    expect(moved()).toBe('');
    // 끌다 놓아도 바로
    point('pointerdown', 300, 200);
    point('pointermove', 280, 200);
    point('pointermove', 60, 200);
    t += 300;
    point('pointerup', 60, 200);
    expect(screen()).toBe('p-quote');
    expect(moved()).toBe('');
    // PC — 책갈피를 누르면 바로 바꾸고 아래 칸만 흐려진다
    await open({ ...FACTORY, wide: true, url: '/segan/me.html#dash-project' });
    const enter = jest.spyOn(window.SeganMotion, 'enter');
    tab('설치').click();
    expect(screen()).toBe('p-install');
    expect(tabOn()).toBe('설치');
    expect(enter.mock.calls.length).toBeGreaterThan(0);
    for (const c of enter.mock.calls) {
      expect(c[0].id).not.toBe('meTabs'); // 막대는 제자리
      expect(c[1]).toEqual({ opacity: 0.4 });
    }
  });

  test('모양 (segan/shell.css) — 막대는 위 막대 아래에 붙는 불투명 띠 · 표시는 transform 만 · 넘기는 동안 막대는 제자리', () => {
    const css = read('segan/shell.css');
    const rule = (sel) => {
      const i = css.indexOf('\n' + sel + ' {');
      expect(i).toBeGreaterThan(-1);
      return css.slice(i, css.indexOf('}', i));
    };
    expect(rule('.bm-bar')).toContain('position: sticky;');
    expect(rule('.bm-bar')).toContain('background: var(--v5-well);');
    expect(rule('.bm-bar')).not.toMatch(/backdrop-filter|box-shadow|border-radius/); // 유리 · 그림자 · 둥근 모서리 없음
    expect(rule('.bm-mark')).toContain('background: var(--v5-invert);'); // 지금 장의 책갈피만 화면 바탕과 이어진다
    expect(rule('.bm-mark')).toContain('transform-origin: 0 50%;');
    expect(css).not.toMatch(/\.bm-[\w-]+[^{]*\{[^}]*transition:/); // 표시 · 책갈피는 CSS 로 움직이지 않는다 (넘김이 옮긴다)
    expect(rule('.me-pane.is-paging > :not(.bm-bar)')).toContain('transform: translate3d(var(--bm-x, 0), 0, 0);');
    expect(rule('.me-pane.me-pane-bm')).toContain('touch-action: pan-y pinch-zoom;');
    // 작은 색 책갈피 — 종류 색 다섯 + 회색 (값을 따로 적지 않는다)
    for (const [tone, v] of [
      ['sales', '--cal-sales'],
      ['design', '--cal-design'],
      ['make', '--cal-make'],
      ['install', '--cal-install'],
      ['as', '--cal-as'],
    ])
      expect(rule(".me-part[data-tone='" + tone + "']")).toContain('--tone: var(' + v + ');');
    expect(read('segan/sw.js')).toContain("versioned(SCOPE + 'bookmarks.js')");
    // 책갈피 파일은 마이페이지 스크립트보다 먼저 싣는다
    const scripts = [...read('segan/me.html').matchAll(/<script src="([\w./-]+)\?v=/g)].map((m) => m[1]);
    const at = (name) => scripts.findIndex((x) => x === name);
    expect(at('bookmarks.js')).toBeGreaterThan(-1);
    expect(at('bookmarks.js')).toBeLessThan(at('me.js'));
  });
});
