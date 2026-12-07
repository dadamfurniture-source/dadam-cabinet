/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect, afterEach, __dirname, document, window, DOMParser, sessionStorage, jest, setTimeout, Event */
/**
 * SEGAN 만들기 결과 — 「프로젝트로 잇기」 (segan/render-attach.js + segan/make.js, 2026-12-07 대표님 「정한 것 8」).
 *
 *   - 누구에게: 지갑(my_credit_wallet)의 scope company + plan manager · expert · agent + 멈춘 업체가 아님 → 「프로젝트로 잇기」.
 *     고객 · Standard · 본사(platform — 지갑이 personal) · 지갑을 못 읽음 → 「상담 신청」. 읽는 동안에는 둘 다 감춘다
 *   - 시트 두 갈래: 내 프로젝트에 넣기(GET /company/projects) · 새 프로젝트 만들기(can_manage 일 때만 — 직원에게는 없다)
 *   - POST /company/projects/:id/renders { generation_id } → 넣은 수 + 건너뛴 까닭마다 한 줄 + 「프로젝트 열기」
 *   - 만들기 성공 + 넣기 실패 → 「다시 넣기」는 프로젝트를 또 만들지 않는다
 *   - 403 not_project_company → 「상담 신청」 길 안내, 409 no_renders 글
 *   - 「프로젝트 열기」 주소(me.html#partner-projects?project=<id>)는 segan/project-sheet.js 가 받는다
 * 가짜 서버 답은 workflow-api 의 실제 모양 그대로다 (project-renders.js · company-projects.js).
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const GEN_API = 'https://gen.example.workers.dev/api/generate';
const WF = 'https://wf.example.workers.dev';
const SESSION = { access_token: 'tok-1', user: { id: 'user-1', email: 'sales@example.com' } };
const ID = '22222222-2222-4222-8222-222222222222';
const P1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const P2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const NEW = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const CUSTOMER = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';

const WALLET = {
  customer: {
    scope: 'personal',
    company_id: null,
    plan: 'standard',
    balance: 100,
    monthly: 100,
    usable: true,
  },
  standard: {
    scope: 'company',
    company_id: 'co-1',
    plan: 'standard',
    balance: 100,
    monthly: 100,
    usable: true,
  },
  manager: {
    scope: 'company',
    company_id: 'co-1',
    plan: 'manager',
    balance: 100,
    monthly: 100,
    usable: true,
  },
  expert: {
    scope: 'company',
    company_id: 'co-1',
    plan: 'expert',
    balance: 100,
    monthly: 100,
    usable: true,
  },
  // 다담 공장 구성원 — 지갑이 plan agent 로 준다 (DB 0057)
  agent: {
    scope: 'company',
    company_id: 'co-hq',
    plan: 'agent',
    balance: 100,
    monthly: 100,
    usable: true,
  },
  // 본사(platform) 구성원 — 지갑은 partner · hq 구성원만 company 로 주므로 personal 로 온다
  platform: {
    scope: 'personal',
    company_id: null,
    plan: 'agent',
    balance: 100,
    monthly: 100,
    usable: true,
  },
  // 멈춘 업체 — 서버 canHoldProjects 가 false (status 가 active 가 아니다)
  stopped: {
    scope: 'company',
    company_id: 'co-1',
    plan: 'expert',
    balance: 0,
    monthly: 100,
    usable: false,
  },
};

const img = (i) => ({
  url: `https://example.supabase.co/storage/v1/object/sign/generations/user-1/${ID}/v${i}.png?token=a${i}`,
  path: `user-1/${ID}/v${i}.png`,
  label: i ? `붙박이장 · 추천 ${i}` : '붙박이장 · 기본안',
});
const GEN = {
  id: ID,
  status: 'done',
  progress: 100,
  step_label: '완료',
  category: 'wardrobe',
  title: null,
  quote: { items: [], total: 1738000 },
  images: [0, 1].map(img),
  share_expires_at: null,
  share_revoked_at: null,
  created_at: new Date(Date.now() - 3600000).toISOString(),
};

const project = (id, title, name, over = {}) => ({
  id,
  title,
  status: 'active',
  created_at: '2026-12-01T00:00:00Z',
  closed_at: null,
  customer: name ? { id: CUSTOMER, name, phone: '010-1234-5678', app: false } : null,
  design_count: 0,
  stage: 'consult',
  order: null,
  step: 'consult',
  assignee: null,
  ...over,
});
const LIST = [
  project(P1, '김포 주방', '김하늘'),
  project(P2, '분당 붙박이장', '이바다', { step: 'design', status: 'on_hold' }),
];
/** GET /company/projects 답 (listCompanyProjects) */
const listBody = (items = LIST, manage = true) => ({
  success: true,
  data: {
    company: { id: 'co-1', name: '가나 팩토리', kind: 'partner', plan: 'expert' },
    can_manage: manage,
    role: manage ? 'owner' : 'staff',
    assignee_ready: true,
    invite_ready: true,
    hold_ready: true,
    visit_ready: true,
    elevator_ready: true,
    members: [],
    items,
  },
});
/** POST /company/projects/:id/renders 답 (attachProjectRenders) */
const attachBody = (projectId, added, skipped = {}, items = []) => ({
  success: true,
  data: {
    project_id: projectId,
    generation_id: ID,
    stage: 'consult',
    max: 30,
    added,
    skipped: {
      exists: 0,
      too_large: 0,
      bad_type: 0,
      unreadable: 0,
      failed: 0,
      limit: 0,
      ...skipped,
    },
    items,
  },
});
const errBody = (message, code) => ({ success: false, message, code });

function res(status, body) {
  return { ok: status < 400, status, json: async () => body };
}

/**
 * opts.wallet  지갑 한 줄 | 'error' (읽기 실패) | Promise (읽는 중)
 * opts.list    GET /company/projects 답 (res) — 함수면 부를 때마다
 * opts.create  POST /company/projects 답들 (차례로, 마지막 것을 되풀이)
 * opts.attach  POST …/renders 답들 (차례로, 마지막 것을 되풀이)
 */
async function load(options = {}) {
  const opts = {
    wallet: WALLET.expert,
    list: res(200, listBody()),
    create: [
      res(200, { success: true, data: { project_id: NEW, customer_id: CUSTOMER, reused: false } }),
    ],
    attach: [res(200, attachBody(P1, 3))],
    wait: true,
    ...options,
  };
  const doc = new DOMParser().parseFromString(read('segan/make.html'), 'text/html');
  document.body.innerHTML = doc.body.innerHTML;
  for (const a of [...document.body.attributes]) document.body.removeAttribute(a.name);
  for (const a of [...doc.body.attributes]) document.body.setAttribute(a.name, a.value);
  window.history.replaceState(null, '', `/segan/make.html?g=${ID}#result`);
  sessionStorage.clear();
  for (const k of ['SeganShell', 'SeganMake', 'SeganRenderAttach']) delete window[k];
  window.scrollTo = () => {};
  window.DADAM_CONFIG = {
    supabase: { url: 'https://example.supabase.co', anonKey: 'anon' },
    generateApi: { url: GEN_API },
    workflowApi: { url: WF },
  };
  const client = {
    auth: { getSession: async () => ({ data: { session: SESSION } }) },
    rpc: async (name) => {
      if (name !== 'my_credit_wallet') return { data: null, error: { message: 'x' } };
      const w = await opts.wallet;
      return w === 'error'
        ? { data: null, error: { message: 'boom' } }
        : { data: [w], error: null };
    },
    from: () => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        order: () => chain,
        maybeSingle: async () => ({ data: null, error: null }),
        then: (resolve) => resolve({ data: [], error: null }),
      };
      return chain;
    },
  };
  window.supabase = { createClient: () => client };
  const calls = [];
  let c = 0;
  let a = 0;
  window.fetch = jest.fn(async (url, init = {}) => {
    const method = init.method || 'GET';
    calls.push({
      url,
      method,
      headers: init.headers || {},
      body: init.body ? JSON.parse(init.body) : null,
    });
    if (url === `${GEN_API}/${ID}` && method === 'GET')
      return res(200, { success: true, generation: GEN });
    if (url === `${WF}/company/projects` && method === 'GET')
      return typeof opts.list === 'function' ? opts.list() : opts.list;
    if (url === `${WF}/company/projects` && method === 'POST')
      return opts.create[Math.min(c++, opts.create.length - 1)];
    if (
      /^https:\/\/wf\.example\.workers\.dev\/company\/projects\/[0-9a-f-]{36}\/renders$/.test(
        url
      ) &&
      method === 'POST'
    ) {
      const r = opts.attach[Math.min(a++, opts.attach.length - 1)];
      if (r === 'network') throw new TypeError('Failed to fetch');
      return r;
    }
    throw new Error('예상하지 못한 요청: ' + method + ' ' + url);
  });
  for (const f of ['segan/shell.js', 'segan/render-attach.js', 'segan/make.js']) (0, eval)(read(f));
  const M = window.SeganMake;
  M.go = jest.fn();
  await window.SeganShell.ready;
  if (opts.wait) {
    await M.ready;
    await M.opening;
  }
  return { M, RA: window.SeganRenderAttach, calls };
}

const $ = (id) => document.getElementById(id);
const visible = (el) => {
  for (let n = el; n && n !== document.body; n = n.parentElement) if (n.hidden) return false;
  return true;
};
async function until(fn) {
  for (let i = 0; i < 400; i++) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error('기다린 상태가 오지 않았다');
}
const sheet = () => document.querySelector('.sg-sheet-wrap--sheet');
const part = (name) => sheet() && sheet().querySelector(`[data-ra="${name}"]`);
const button = (label) =>
  [...sheet().querySelectorAll('button')].find((b) => b.textContent === label);
const of = (calls, method, tail) =>
  calls.filter((x) => x.method === method && x.url.endsWith(tail));
const type = (el, value) => {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
};
const pick = (id) => {
  const el = sheet().querySelector(`input[name="raProject"][value="${id}"]`);
  el.checked = true;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
/** 결과 화면의 「프로젝트로 잇기」를 눌러 시트를 열고 목록이 올 때까지 */
async function openSheet(RA) {
  $('mkAttach').click();
  await RA.loading;
}

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('누구에게 — 지갑으로 가른다 (서버 canHoldProjects 와 같은 뜻)', () => {
  test('canAttach: 업체(scope company) + Manager 이상 + 멈춘 업체가 아님일 때만', async () => {
    const { RA } = await load();
    expect(RA.canAttach(WALLET.manager)).toBe(true);
    expect(RA.canAttach(WALLET.expert)).toBe(true);
    expect(RA.canAttach(WALLET.agent)).toBe(true);
    expect(RA.canAttach(WALLET.customer)).toBe(false);
    expect(RA.canAttach(WALLET.standard)).toBe(false);
    expect(RA.canAttach(WALLET.platform)).toBe(false);
    expect(RA.canAttach(WALLET.stopped)).toBe(false);
    expect(RA.canAttach(null)).toBe(false);
    expect(RA.canAttach(undefined)).toBe(false);
    expect(RA.canAttach({ scope: 'company' })).toBe(false);
  });

  test('등급 목록 = 워커 PROJECT_PLANS = 마이페이지 프로젝트 칸 PLANS', async () => {
    const { RA } = await load();
    const worker = /PROJECT_PLANS = Object\.freeze\(\[([^\]]+)\]\)/.exec(
      read('workers/workflow-api/src/company-projects.js')
    );
    expect(RA.PLANS).toEqual(worker[1].split(',').map((s) => s.trim().replace(/'/g, '')));
    expect(read('segan/partner-projects.js')).toContain(
      "var PLANS = ['manager', 'expert', 'agent'];"
    );
    // 건너뛴 까닭 차례 = 워커 RENDER_SKIPS
    const skips = /RENDER_SKIPS = Object\.freeze\(\[([^\]]+)\]\)/.exec(
      read('workers/workflow-api/src/project-renders.js')
    );
    expect(RA.SKIPS).toEqual(skips[1].split(',').map((s) => s.trim().replace(/'/g, '')));
  });

  test.each([
    ['고객', WALLET.customer],
    ['Standard 업체 구성원', WALLET.standard],
    ['본사(platform) 구성원', WALLET.platform],
    ['멈춘 업체', WALLET.stopped],
    ['지갑 읽기 실패', 'error'],
  ])('%s — 지금처럼 「상담 신청」 (6 상담 신청 → consult.html?g=)', async (_name, wallet) => {
    const { M, calls } = await load({ wallet });
    expect(M.state.route).toBe('consult');
    expect(visible($('mkQuote'))).toBe(true);
    expect([$('mkConsult').hidden, $('mkConsultNote').hidden]).toEqual([false, false]);
    expect([$('mkAttach').hidden, $('mkAttachNote').hidden]).toEqual([true, true]);
    expect($('mkConsult').getAttribute('href')).toBe(`consult.html?g=${ID}`);
    const six = document.querySelector('[data-mark="consult"]');
    expect(six.textContent.trim()).toBe('6 상담 신청');
    expect(six.disabled).toBe(false);
    six.click();
    expect(M.go).toHaveBeenCalledWith(`consult.html?g=${ID}`);
    expect(sheet()).toBeNull();
    expect(calls.filter((x) => x.url.startsWith(WF))).toHaveLength(0);
  });

  test.each([
    ['Manager', WALLET.manager],
    ['Expert', WALLET.expert],
    ['Agent · 다담 공장', WALLET.agent],
  ])(
    '%s 업체 구성원 — 「프로젝트로 잇기」 (6 프로젝트), 상담 신청 단추는 없다',
    async (_name, wallet) => {
      const { M } = await load({ wallet });
      expect(M.state.route).toBe('project');
      expect([$('mkAttach').hidden, $('mkAttachNote').hidden]).toEqual([false, false]);
      expect([$('mkConsult').hidden, $('mkConsultNote').hidden]).toEqual([true, true]);
      expect($('mkAttach').textContent).toBe('프로젝트로 잇기');
      const solid = [...document.querySelectorAll('[data-step="result"] .mk-btn--solid')].filter(
        visible
      );
      expect(solid.map((b) => b.textContent)).toEqual(['프로젝트로 잇기']);
      const six = document.querySelector('[data-mark="consult"]');
      expect(six.textContent.trim()).toBe('6 프로젝트');
      expect(six.disabled).toBe(false);
    }
  );

  test('지갑을 읽는 동안 — 두 단추 다 감추고 6 은 누르지 못한다, 읽으면 한 번에 정해진다', async () => {
    let done;
    const wallet = new Promise((r) => (done = r));
    const { M } = await load({ wallet, wait: false });
    await new Promise((r) => setTimeout(r, 20));
    expect(M.state.route).toBe('wait');
    expect([$('mkConsult').hidden, $('mkAttach').hidden]).toEqual([true, true]);
    expect([$('mkConsultNote').hidden, $('mkAttachNote').hidden]).toEqual([true, true]);
    expect(document.querySelector('[data-mark="consult"]').disabled).toBe(true);
    done(WALLET.manager);
    await M.ready;
    await M.opening;
    expect(M.state.route).toBe('project');
    expect([$('mkConsult').hidden, $('mkAttach').hidden]).toEqual([true, false]);
  });

  test('make.html — 두 단추는 감춘 채로 실리고, render-attach.js 가 make.js 보다 먼저 · 서비스 워커 셸 목록에 있다', () => {
    const html = read('segan/make.html');
    expect(html).toMatch(/id="mkConsult" href="consult\.html" hidden/);
    expect(html).toMatch(/id="mkAttach"[^>]* hidden/);
    // 실리는 차례 — render-attach.js 바로 다음이 make.js
    expect(html).toMatch(
      /<script src="render-attach\.js\?v=\d+" defer><\/script>\s*<script src="make\.js\?v=\d+" defer><\/script>/
    );
    expect(read('segan/sw.js')).toContain("versioned(SCOPE + 'render-attach.js')");
  });
});

describe('시트 — 내 프로젝트에 넣기', () => {
  test('대표 · 실장: 갈래 둘, 목록(제목 · 고객 이름 · 단계) → 고르고 넣기 → 넣은 수 + 「프로젝트 열기」', async () => {
    const { RA, calls } = await load({
      attach: [
        res(
          200,
          attachBody(P1, 2, { exists: 1 }, [
            { key: 'base', result: 'exists' },
            { key: 'v1', result: 'added' },
            { key: 'room', result: 'added' },
          ])
        ),
      ],
    });
    await openSheet(RA);
    expect(sheet().querySelector('.sg-sheet-title').textContent).toBe('프로젝트로 잇기');
    expect(
      [...sheet().querySelectorAll('[role="tab"]')].map((t) => [
        t.textContent,
        t.getAttribute('aria-selected'),
      ])
    ).toEqual([
      ['내 프로젝트에 넣기', 'true'],
      ['새 프로젝트 만들기', 'false'],
    ]);
    expect(part('keep').textContent).toBe('연출컷을 지워도 프로젝트에 넣은 사진은 남습니다.');
    expect([...sheet().querySelectorAll('.ra-row')].map((r) => r.textContent)).toEqual([
      '김포 주방김하늘 · 상담 단계',
      '분당 붙박이장이바다 · 설계 단계 · 보류',
    ]);
    // 전화는 목록에 싣지 않는다
    expect(sheet().textContent).not.toContain('010-1234-5678');
    // 고르지 않고 누르면 알린다 — 서버에 보내지 않는다
    button('이 프로젝트에 넣기').click();
    expect(part('err').textContent).toBe('넣을 프로젝트를 골라 주세요.');
    expect(of(calls, 'POST', '/renders')).toHaveLength(0);
    pick(P1);
    button('이 프로젝트에 넣기').click();
    await until(() => part('done'));
    const post = of(calls, 'POST', '/renders');
    expect(post).toHaveLength(1);
    expect(post[0].url).toBe(`${WF}/company/projects/${P1}/renders`);
    expect(post[0].body).toEqual({ generation_id: ID });
    expect(post[0].headers.Authorization).toBe('Bearer tok-1');
    expect(part('head').textContent).toBe('사진 2장을 상담 단계에 넣었습니다');
    expect(part('into').textContent).toBe('프로젝트 「김포 주방」');
    expect([...part('skips').children].map((li) => li.textContent)).toEqual(['이미 넣은 사진 1장']);
    expect(part('open').getAttribute('href')).toBe(`me.html#partner-projects?project=${P1}`);
    expect(part('keep')).not.toBeNull();
    // 결과 알림으로 초점이 간다
    expect(document.activeElement).toBe(part('head'));
    // 프로젝트를 새로 만들지 않았다
    expect(of(calls, 'POST', '/company/projects')).toHaveLength(0);
  });

  test('직원(can_manage 아님): 「새 프로젝트 만들기」 갈래가 없다 — 고르기만', async () => {
    const { RA, calls } = await load({ list: res(200, listBody(LIST, false)) });
    await openSheet(RA);
    expect(sheet().querySelectorAll('[role="tab"]')).toHaveLength(0);
    expect(sheet().querySelector('form')).toBeNull();
    expect(sheet().textContent).not.toContain('새 프로젝트 만들기');
    expect(part('staff').textContent).toBe(
      '새 프로젝트는 대표 · 실장이 만듭니다. 있는 프로젝트를 골라 주세요.'
    );
    pick(P2);
    button('이 프로젝트에 넣기').click();
    await until(() => part('done'));
    expect(of(calls, 'POST', '/renders')[0].url).toBe(`${WF}/company/projects/${P2}/renders`);
    expect(of(calls, 'POST', '/company/projects')).toHaveLength(0);
  });

  test('프로젝트가 없을 때 — 직원에게는 대표 · 실장이 만든다고 알린다', async () => {
    let r = await load({ list: res(200, listBody([], false)) });
    await openSheet(r.RA);
    expect(part('empty').textContent).toBe(
      '아직 프로젝트가 없습니다. 프로젝트는 대표 · 실장이 만듭니다. 만든 뒤 여기서 고를 수 있습니다.'
    );
    expect(button('이 프로젝트에 넣기')).toBeUndefined();
    r = await load({ list: res(200, listBody([], true)) });
    await openSheet(r.RA);
    expect(part('empty').textContent).toBe(
      '아직 프로젝트가 없습니다. 「새 프로젝트 만들기」에서 만들어 넣을 수 있습니다.'
    );
  });

  test('많으면 찾기 칸 — 프로젝트 이름 · 고객 이름으로 거른다 (칸은 다시 그리지 않는다)', async () => {
    const many = Array.from({ length: 8 }, (_, i) =>
      project(
        `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa1${i}`,
        `현장 ${i}`,
        i === 3 ? '박나래' : `고객${i}`
      )
    );
    const { RA } = await load({ list: res(200, listBody(many)) });
    await openSheet(RA);
    const box = part('q');
    expect(box).not.toBeNull();
    expect(sheet().querySelectorAll('.ra-row')).toHaveLength(8);
    type(box, '나래');
    expect(part('q')).toBe(box);
    expect([...sheet().querySelectorAll('.ra-row b')].map((b) => b.textContent)).toEqual([
      '현장 3',
    ]);
    type(box, '현장 5');
    expect([...sheet().querySelectorAll('.ra-row b')].map((b) => b.textContent)).toEqual([
      '현장 5',
    ]);
    type(box, '없는 이름');
    expect(part('none').textContent).toBe('찾는 프로젝트가 없습니다.');
    // 적은 수면 찾기 칸이 없다
    const few = await load();
    await openSheet(few.RA);
    expect(part('q')).toBeNull();
  });

  test('두 번 눌러도 한 번만 보낸다 · 보내는 동안 단추를 막고 진행 글을 적는다', async () => {
    let go;
    const slow = new Promise((r) => (go = r));
    const { RA, calls } = await load({ attach: [slow.then(() => res(200, attachBody(P1, 1)))] });
    await openSheet(RA);
    pick(P1);
    const put = button('이 프로젝트에 넣기');
    put.click();
    put.click();
    await until(() => of(calls, 'POST', '/renders').length === 1);
    expect(put.disabled).toBe(true);
    expect(part('status').textContent).toBe('사진을 넣는 중…');
    expect(part('status').hidden).toBe(false);
    put.click();
    go();
    await until(() => part('done'));
    expect(of(calls, 'POST', '/renders')).toHaveLength(1);
  });

  test('6 프로젝트 칸도 같은 시트를 연다 · 열려 있으면 또 열지 않는다', async () => {
    const { RA, M, calls } = await load();
    document.querySelector('[data-mark="consult"]').click();
    await RA.loading;
    expect(sheet()).not.toBeNull();
    expect(M.go).not.toHaveBeenCalled();
    $('mkAttach').click();
    expect(document.querySelectorAll('.sg-sheet-wrap--sheet')).toHaveLength(1);
    expect(of(calls, 'GET', '/company/projects')).toHaveLength(1);
  });

  test('목록을 못 읽으면 알리고 「다시 불러오기」', async () => {
    let n = 0;
    const { RA } = await load({
      list: () => (n++ ? res(200, listBody()) : res(500, errBody('서버 오류'))),
    });
    await openSheet(RA);
    expect(part('err').textContent).toBe('프로젝트를 불러오지 못했습니다.');
    expect(part('err').hidden).toBe(false);
    button('다시 불러오기').click();
    await until(() => sheet().querySelectorAll('.ra-row').length === 2);
  });
});

describe('넣기 결과 글 — 넣은 수 + 건너뛴 까닭마다 한 줄', () => {
  test('resultOf: 까닭마다 글 · 0 인 까닭은 뺀다 · 한도 숫자는 서버의 max', async () => {
    const { RA } = await load();
    const all = RA.resultOf(
      attachBody(P1, 2, {
        exists: 1,
        too_large: 2,
        bad_type: 3,
        unreadable: 4,
        failed: 5,
        limit: 6,
      }).data
    );
    expect(all.head).toBe('사진 2장을 상담 단계에 넣었습니다');
    expect(all.lines).toEqual([
      '이미 넣은 사진 1장',
      '5MB 를 넘는 사진 2장',
      '형식이 맞지 않는 사진 3장 (JPEG · PNG 만 넣습니다)',
      '원본을 읽지 못한 사진 4장',
      '넣지 못한 사진 5장 (다시 눌러 주세요)',
      '상담 단계 사진 30장이 차서 못 넣은 사진 6장',
    ]);
    expect(all.again).toBe(true);
    const clean = RA.resultOf(attachBody(P1, 5).data);
    expect(clean).toEqual({
      head: '사진 5장을 상담 단계에 넣었습니다',
      lines: [],
      added: 5,
      again: false,
    });
    const none = RA.resultOf(attachBody(P1, 0, { exists: 3 }).data);
    expect(none.head).toBe('새로 넣은 사진이 없습니다');
    expect(none.lines).toEqual(['이미 넣은 사진 3장']);
    expect(RA.resultOf({ ...attachBody(P1, 0, { limit: 2 }).data, max: 40 }).lines).toEqual([
      '상담 단계 사진 40장이 차서 못 넣은 사진 2장',
    ]);
  });

  test('넣다가 오류 난 사진이 있으면 결과에 「다시 넣기」 — 같은 프로젝트에 다시 보낸다', async () => {
    const { RA, calls } = await load({
      attach: [
        res(200, attachBody(P1, 1, { failed: 2 })),
        res(200, attachBody(P1, 2, { exists: 1 })),
      ],
    });
    await openSheet(RA);
    pick(P1);
    button('이 프로젝트에 넣기').click();
    await until(() => part('done'));
    expect([...part('skips').children].map((li) => li.textContent)).toEqual([
      '넣지 못한 사진 2장 (다시 눌러 주세요)',
    ]);
    button('다시 넣기').click();
    await until(() => part('head').textContent === '사진 2장을 상담 단계에 넣었습니다');
    expect(of(calls, 'POST', '/renders').map((x) => x.url)).toEqual([
      `${WF}/company/projects/${P1}/renders`,
      `${WF}/company/projects/${P1}/renders`,
    ]);
    expect(button('다시 넣기')).toBeUndefined();
  });
});

describe('시트 — 새 프로젝트 만들기 (대표 · 실장)', () => {
  async function openNew(options) {
    const r = await load(options);
    await openSheet(r.RA);
    button('새 프로젝트 만들기').click();
    return r;
  }
  const field = (name) => sheet().querySelector(`form [name="${name}"]`);

  test('칸은 마이페이지 「새 고객 · 프로젝트」와 같다 — 이름 기본값은 연출컷 품목 이름, 고칠 수 있다', async () => {
    const { calls } = await openNew({ attach: [res(200, attachBody(NEW, 3))] });
    expect(
      [...sheet().querySelectorAll('form .mk-input > span')].map((s) => s.textContent)
    ).toEqual(['프로젝트 이름', '고객 이름', '전화 (없으면 비워 두세요)']);
    expect(field('title').value).toBe('붙박이장');
    // 빈 칸 · 틀린 전화 — 서버에 보내지 않는다 (서버와 같은 검사)
    button('만들고 사진 넣기').click();
    expect(part('err').textContent).toBe('고객 이름을 적어 주세요.');
    expect(document.activeElement).toBe(field('name'));
    type(field('name'), '  최가을 ');
    type(field('phone'), '전화없음');
    button('만들고 사진 넣기').click();
    expect(part('err').textContent).toBe('전화는 숫자와 - 로 8~20자로 적어 주세요.');
    expect(of(calls, 'POST', '/company/projects')).toHaveLength(0);
    type(field('title'), '최가을 고객 붙박이장');
    type(field('phone'), '');
    button('만들고 사진 넣기').click();
    await until(() => part('done'));
    const made = of(calls, 'POST', '/company/projects');
    expect(made).toHaveLength(1);
    expect(made[0].body).toEqual({
      title: '최가을 고객 붙박이장',
      customer: { name: '최가을', phone: null },
    });
    expect(made[0].headers['X-Idempotency-Key']).toMatch(/^render-attach:[A-Za-z0-9_.:-]{1,180}$/);
    expect(of(calls, 'POST', '/renders').map((x) => x.url)).toEqual([
      `${WF}/company/projects/${NEW}/renders`,
    ]);
    expect(part('head').textContent).toBe('사진 3장을 상담 단계에 넣었습니다');
    expect(part('into').textContent).toBe('프로젝트 「최가을 고객 붙박이장」');
    expect(part('open').getAttribute('href')).toBe(`me.html#partner-projects?project=${NEW}`);
    // 고객 이름 · 전화는 주소에 싣지 않는다
    for (const x of calls) expect(x.url).not.toMatch(/최가을|%EC%B5%9C|010/);
  });

  test('갈래를 오가도 적던 값이 남는다 · 화살표로 갈래를 옮긴다', async () => {
    await openNew();
    type(field('name'), '한여름');
    button('내 프로젝트에 넣기').click();
    expect(sheet().querySelector('form')).toBeNull();
    const tab = sheet().querySelector('[data-ra-tab="pick"]');
    tab.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(field('name').value).toBe('한여름');
    expect(document.activeElement.getAttribute('data-ra-tab')).toBe('new');
  });

  test('만들기 성공 + 넣기 실패 — 프로젝트는 남는다고 알리고, 「다시 넣기」는 프로젝트를 또 만들지 않는다', async () => {
    const { calls } = await openNew({
      attach: [res(500, errBody('서버 오류')), 'network', res(200, attachBody(NEW, 3))],
    });
    type(field('name'), '최가을');
    button('만들고 사진 넣기').click();
    await until(() => part('created'));
    expect(part('head').textContent).toBe(
      '프로젝트 「붙박이장」은 만들었습니다. 사진은 아직 넣지 못했습니다.'
    );
    expect(part('created').textContent).toContain('프로젝트는 그대로 남아 있습니다.');
    expect(part('err').textContent).toBe('넣지 못했습니다. 잠시 뒤 다시 눌러 주세요.');
    expect(part('err').hidden).toBe(false);
    expect(part('open').getAttribute('href')).toBe(`me.html#partner-projects?project=${NEW}`);
    // 만들기 칸 · 갈래는 이제 없다 (또 만들 길이 없다)
    expect(sheet().querySelector('form')).toBeNull();
    expect(sheet().querySelectorAll('[role="tab"]')).toHaveLength(0);
    // 다시 넣기 — 또 실패 (끊김)
    button('다시 넣기').click();
    await until(() => of(calls, 'POST', '/renders').length === 2 && !button('다시 넣기').disabled);
    expect(part('created')).not.toBeNull();
    expect(part('err').textContent).toBe('넣지 못했습니다. 잠시 뒤 다시 눌러 주세요.');
    // 다시 넣기 — 성공
    button('다시 넣기').click();
    await until(() => part('done'));
    expect(part('head').textContent).toBe('사진 3장을 상담 단계에 넣었습니다');
    expect(of(calls, 'POST', '/company/projects')).toHaveLength(1);
    expect(of(calls, 'POST', '/renders').map((x) => x.url)).toEqual([
      `${WF}/company/projects/${NEW}/renders`,
      `${WF}/company/projects/${NEW}/renders`,
      `${WF}/company/projects/${NEW}/renders`,
    ]);
  });

  test('만들기가 실패하면(응답을 못 받음) 다시 눌러도 같은 열쇠 — 서버가 한 건으로 본다', async () => {
    const { calls } = await openNew({
      create: [
        res(500, errBody('서버 오류')),
        res(200, { success: true, data: { project_id: NEW, customer_id: CUSTOMER, reused: true } }),
      ],
      attach: [res(200, attachBody(NEW, 1))],
    });
    type(field('name'), '최가을');
    button('만들고 사진 넣기').click();
    await until(() => part('err') && !part('err').hidden);
    expect(part('err').textContent).toBe('프로젝트를 만들지 못했습니다. 잠시 뒤 다시 눌러 주세요.');
    expect(field('name').value).toBe('최가을');
    button('만들고 사진 넣기').click();
    await until(() => part('done'));
    const keys = of(calls, 'POST', '/company/projects').map((x) => x.headers['X-Idempotency-Key']);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });
});

describe('서버가 막을 때', () => {
  test('403 not_project_company (목록) — 「상담 신청」 길을 안내하고 결과 화면도 상담 신청으로 돌린다', async () => {
    const { RA, M } = await load({
      list: res(403, errBody('프로젝트를 쓸 수 있는 팩토리가 아닙니다', 'not_project_company')),
    });
    await openSheet(RA);
    expect(part('head').textContent).toBe(
      '이 계정은 프로젝트를 쓸 수 없습니다. 상담 신청으로 이어 주세요.'
    );
    expect(part('consult').getAttribute('href')).toBe(`consult.html?g=${ID}`);
    expect(part('consult').textContent).toBe('상담 신청');
    expect(part('keep')).toBeNull();
    expect(M.state.route).toBe('consult');
    expect([$('mkConsult').hidden, $('mkAttach').hidden]).toEqual([false, true]);
    expect(document.querySelector('[data-mark="consult"]').textContent.trim()).toBe('6 상담 신청');
  });

  test('403 not_project_company (넣기) — 같은 안내', async () => {
    const { RA, M } = await load({
      attach: [res(403, errBody('프로젝트를 쓸 수 있는 팩토리가 아닙니다', 'not_project_company'))],
    });
    await openSheet(RA);
    pick(P1);
    button('이 프로젝트에 넣기').click();
    await until(() => part('denied'));
    expect(part('consult').getAttribute('href')).toBe(`consult.html?g=${ID}`);
    expect(M.state.route).toBe('consult');
  });

  test('409 no_renders · 404 · 409 db_pending · 401 — 까닭 글, 다시 누를 수 있다', async () => {
    const { RA, calls } = await load({
      attach: [
        res(409, errBody('아직 완성된 컷이 없는 연출컷입니다', 'no_renders')),
        res(404, errBody('프로젝트를 찾을 수 없습니다')),
        res(409, errBody('준비 중', 'db_pending')),
        res(401, errBody('로그인이 필요합니다')),
      ],
    });
    await openSheet(RA);
    pick(P1);
    const texts = [];
    for (let i = 1; i <= 4; i++) {
      button('이 프로젝트에 넣기').click();
      await until(
        () => of(calls, 'POST', '/renders').length === i && !button('이 프로젝트에 넣기').disabled
      );
      expect(part('err').hidden).toBe(false);
      texts.push(part('err').textContent);
    }
    expect(texts).toEqual([
      '아직 완성된 컷이 없는 연출컷입니다. 연출컷이 완성된 뒤 다시 눌러 주세요.',
      '프로젝트나 연출컷을 찾을 수 없습니다. 지워졌거나 내 연출컷이 아닙니다.',
      '아직 준비 중인 기능입니다. 잠시 뒤 다시 눌러 주세요.',
      '로그인이 풀렸습니다. 다시 로그인한 뒤 눌러 주세요.',
    ]);
    expect(part('done')).toBeNull();
  });
});

describe('이름표 · 주소 — 마이페이지 프로젝트 칸과 같다', () => {
  test('단계 · 상태 이름 = segan/partner-projects.js', async () => {
    const { RA } = await load();
    delete window.SeganPartnerProjects;
    (0, eval)(read('segan/partner-projects.js'));
    const PP = window.SeganPartnerProjects;
    expect(RA.STAGE_LABEL).toEqual(PP.STAGE_LABEL);
    expect(RA.PROJECT_STATUS).toEqual(PP.PROJECT_STATUS);
    // 단계 판정도 같다 (서버가 준 step 먼저, 없으면 stage · 수주 상태로)
    for (const p of [
      { step: 'measure' },
      { stage: 'order', order: { status: 'in_production' } },
      { stage: 'order', order: { status: 'delivered' } },
      { stage: 'order', order: { status: 'confirmed' } },
      { stage: 'render' },
      { stage: 'quote' },
      { stage: 'installed' },
      {},
    ])
      expect([p, RA.stageOf(p)]).toEqual([
        p,
        p.step || PP.menuStage(p.stage, p.order ? p.order.status : ''),
      ]);
    delete window.SeganPartnerProjects;
  });

  test('「프로젝트 열기」 주소를 segan/project-sheet.js 가 받는다 — ?project= 를 떼고, 목록이 오면 그 프로젝트 창을 연다', async () => {
    const { RA } = await load();
    const href = RA.projectHref(P1);
    expect(href).toBe(`me.html#partner-projects?project=${P1}`);
    window.history.replaceState(null, '', '/segan/' + href);
    const opened = [];
    window.SeganShell = {
      sheet: {
        open: (o) => {
          opened.push(o.title);
          return { close: () => {} };
        },
        current: () => null,
      },
    };
    const readProject = jest.fn(async () => ({ ok: false, status: 404 }));
    window.SeganPartnerProjects = { state: { data: null }, readProject };
    delete window.SeganProjectSheet;
    (0, eval)(read('segan/project-sheet.js'));
    // 주소에는 화면 이름만 남는다 (me.js 가 그 화면을 연다)
    expect(window.location.hash).toBe('#partner-projects');
    expect(opened).toEqual([]);
    // 프로젝트 목록이 왔다
    window.SeganPartnerProjects.state.data = {
      items: [{ id: P1, title: '김포 주방', status: 'active' }],
    };
    await until(() => opened.length === 1);
    expect(opened).toEqual(['김포 주방']);
    expect(readProject).toHaveBeenCalledWith(P1);
    expect(window.SeganProjectSheet.LINK_RE.test('#partner-projects?project=not-a-uuid')).toBe(
      false
    );
    expect(window.SeganProjectSheet.LINK_RE.test('#partner-projects')).toBe(false);
    delete window.SeganPartnerProjects;
    delete window.SeganProjectSheet;
  });
});
