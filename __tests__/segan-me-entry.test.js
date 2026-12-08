/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect, beforeEach, __dirname, document, window, DOMParser, sessionStorage, localStorage, jest, setTimeout */
/**
 * SEGAN 마이페이지 들어오기 (segan/me.js start · sync) — 2026-12-08 대표님 「마이페이지 들어오면 버벅거림 … 아이폰처럼 부드럽게」.
 *
 *   두 차례   메뉴 줄의 수 · TODAY WORK · 프로젝트 관리가 쓰는 모듈을 먼저, 나머지(재고 · 인사 · 본사 · 카탈로그 …)는
 *             먼저 것이 끝나고 화면을 그린 뒤에. 프로젝트 관리 밖의 화면으로 들어오면 나누지 않고, 도중에 그런 화면을 열면 그때 바로
 *   한 번에   모듈이 잇달아 끝나도 메뉴 맞추기는 한 프레임에 한 번
 *   지난 메뉴 다 읽은 메뉴 줄 · 수를 적어 두었다가 다음에 들어올 때 그 모습부터 — 같은 사람 · 같은 업체 · 직책일 때만,
 *             다 읽으면 지금 판정으로, 로그아웃 때 지운다
 *
 * 모듈은 가짜(load 만)로 세운다 — 실제 모듈을 모두 올린 메뉴 시험은 __tests__/segan-me-hub.test.js.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const HUB_KEY = 'segan.me.hub.v1';
const CO = '11111111-1111-4111-8111-111111111111';
const SESSION = { access_token: 'tok', user: { id: 'user-1', email: 'a@example.com' } };
const ME = { company: { id: CO, name: '예시 주방', plan: 'agent', role: 'owner' } };

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
/** 다음 그림 뒤까지 — jsdom 의 requestAnimationFrame 은 16ms 쯤 */
const frames = () => tick(60);

function deferred() {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
}

/** 먼저 읽는 것 · 나중 읽는 것 — window 이름 */
const FIRST = [
  'SeganPartnerConsults',
  'SeganPartnerProjects',
  'SeganOrders',
  'SeganQuotes',
  'SeganCustomers',
  'SeganCompanyDashboard',
  'SeganInbox',
  'SeganCalendar',
  'SeganSiteMap',
  'SeganAs',
  'SeganProduction',
  'SeganFactoryRequests',
];
const LATER = [
  'SeganBooks',
  'SeganProductionPlan',
  'SeganProductionWorkers',
  'SeganCompanyWorkers',
  'SeganOutsourceOrders',
  'SeganTrash',
  'SeganCounterparties',
  'SeganStock',
  'SeganStockOffcuts',
  'SeganStockMoves',
  'SeganWorkShifts',
  'SeganStockOrders',
  'SeganStockNeeds',
  'SeganPartCatalog',
  'SeganProductionSettings',
  'SeganHqCompanies',
  'SeganHqDesignCheck',
  'SeganHqCollection',
  'SeganHqBizCert',
  'SeganPartnerEval',
  'SeganDoneReports',
  'SeganAsStatus',
  'SeganApplianceList',
  'SeganGalleryView',
  'SeganThemeImagesView',
  'SeganPush',
];

/**
 * me.html 을 올리고 가짜 모듈로 me.js 를 돌린다.
 *   hold  — 그 이름의 load 는 풀어 줄 때까지 끝나지 않는다 (gates[name].resolve())
 *   items — 프로젝트 모듈이 읽은 줄 (step 으로 센다), 없으면 프로젝트 칸을 열지 않는다
 */
function boot(options = {}) {
  const opts = {
    url: '/segan/me.html',
    session: SESSION,
    me: ME,
    hold: [],
    items: null,
    ...options,
  };
  window.history.replaceState(null, '', opts.url);
  const doc = new DOMParser().parseFromString(read('segan/me.html'), 'text/html');
  document.body.innerHTML = doc.body.innerHTML;
  sessionStorage.clear();
  delete window.matchMedia;
  window.DADAM_CONFIG = {};
  const calls = [];
  const gates = {};
  const chain = () => {
    const q = { then: (ok) => Promise.resolve({ data: null, error: null }).then(ok) };
    for (const k of ['select', 'eq', 'order', 'limit', 'maybeSingle', 'in', 'is']) q[k] = () => q;
    return q;
  };
  const sb = {
    from: chain,
    auth: { getSession: async () => ({ data: { session: opts.session } }) },
  };
  const partner = { me: null };
  window.SeganPartner = {
    state: partner,
    viewOf: (me) => (me && me.company ? 'company' : 'hidden'),
    load: jest.fn(async () => {
      partner.me = opts.me;
    }),
  };
  for (const name of FIRST.concat(LATER)) {
    gates[name] = deferred();
    const mod = {
      state: {},
      load: jest.fn(() => {
        calls.push(name);
        return opts.hold.includes(name) ? gates[name].promise : Promise.resolve();
      }),
    };
    window[name] = mod;
  }
  // 프로젝트 모듈 — 읽으면 칸을 열고 줄을 둔다 (메뉴 줄 · 수가 그것으로 선다)
  const pp = window.SeganPartnerProjects;
  const loadProjects = pp.load;
  pp.load = jest.fn((...a) =>
    Promise.resolve(loadProjects(...a)).then(() => {
      if (!opts.items) return;
      pp.state.data = { items: opts.items, visit: true };
      document.getElementById('partnerProjects').hidden = false;
    })
  );
  window.SeganInbox.render = jest.fn();
  window.SeganShell = { ready: Promise.resolve({ session: opts.session, sb, roles: {} }) };
  delete window.SeganMe;
  (0, eval)(read('segan/me.js'));
  return { calls, gates, ready: window.SeganMe.ready, H: window.SeganMe.state };
}

const row = (key) => document.querySelector('#meHub li[data-me-item="' + key + '"]');
const countText = (key) => row(key).querySelector('[data-me-count]').getAttribute('data-n');
const ITEMS = [
  { id: 'p1', status: 'active', step: 'design' },
  { id: 'p2', status: 'active', step: 'design' },
  { id: 'p3', status: 'active', step: 'make' },
];

beforeEach(() => {
  localStorage.clear();
});

describe('두 차례로 읽는다', () => {
  test('먼저 = 프로젝트 관리 · TODAY WORK 모듈, 나머지는 먼저 것이 끝나고 화면을 그린 뒤', async () => {
    const t = boot({ hold: ['SeganPartnerProjects'] });
    await tick();
    expect([...t.calls].sort()).toEqual([...FIRST].sort());
    await frames();
    expect(t.calls.filter((n) => LATER.includes(n))).toEqual([]); // 먼저 것이 아직 안 끝났다
    expect(t.H.loaded).toBe(false);
    t.gates.SeganPartnerProjects.resolve();
    await frames();
    expect([...t.calls].sort()).toEqual([...FIRST, ...LATER].sort());
    await t.ready;
    expect(t.H.loaded).toBe(true);
    // 모듈마다 한 번만 읽는다
    for (const name of FIRST.concat(LATER)) expect(window[name].load).toHaveBeenCalledTimes(1);
  });

  test('모듈에 넘기는 값은 그대로 — (sb, session, me) · 본사 · 관리자 화면에는 판정을 더', async () => {
    const t = boot();
    await t.ready;
    expect(window.SeganOrders.load.mock.calls[0]).toHaveLength(3);
    expect(window.SeganOrders.load.mock.calls[0][2]).toBe(ME);
    expect(window.SeganStock.load.mock.calls[0]).toHaveLength(3);
    expect(window.SeganHqCollection.load.mock.calls[0][3]).toEqual({ admin: false });
    expect(window.SeganApplianceList.load.mock.calls[0][3]).toEqual({ admin: false, member: true });
    expect(window.SeganPush.load.mock.calls[0][3]).toEqual({ worker: false });
  });

  test('프로젝트 관리 밖의 화면으로 들어오면 나누지 않는다', async () => {
    const t = boot({ url: '/segan/me.html#part-catalog', hold: ['SeganPartnerProjects'] });
    await tick();
    expect([...t.calls].sort()).toEqual([...FIRST, ...LATER].sort());
  });

  test('프로젝트 단계 화면으로 들어오면 나눈다', async () => {
    const t = boot({ url: '/segan/me.html#p-design', hold: ['SeganPartnerProjects'] });
    await tick();
    expect([...t.calls].sort()).toEqual([...FIRST].sort());
  });

  test('먼저 것을 읽는 중에 나중 차례의 화면을 열면 그때 바로 읽는다', async () => {
    const t = boot({ hold: ['SeganPartnerProjects'] });
    await tick();
    expect(t.calls).not.toContain('SeganStock');
    window.history.replaceState(null, '', '/segan/me.html#stock-board');
    window.SeganMe.apply();
    expect(t.calls).toContain('SeganStock');
    expect(t.calls).toContain('SeganPartCatalog');
    t.gates.SeganPartnerProjects.resolve();
    await t.ready;
    for (const name of LATER) expect(window[name].load).toHaveBeenCalledTimes(1); // 두 번 읽지 않는다
  });
});

describe('메뉴 맞추기는 모아서', () => {
  test('모듈 여럿이 잇달아 끝나도 한 프레임에 한 번 — 다 읽으면 바로 한 번 더', async () => {
    const hold = [
      'SeganStock',
      'SeganStockMoves',
      'SeganStockOrders',
      'SeganStockNeeds',
      'SeganPartCatalog',
    ];
    const t = boot({ hold });
    await frames();
    await frames();
    const render = window.SeganInbox.render; // sync() 가 돌 때마다 한 번 부른다
    render.mockClear();
    hold.slice(0, 4).forEach((n) => t.gates[n].resolve());
    await frames();
    expect(render).toHaveBeenCalledTimes(1);
    render.mockClear();
    t.gates.SeganPartCatalog.resolve();
    await t.ready; // 미뤄 둔 것을 기다리지 않고 맞춘다
    expect(render).toHaveBeenCalledTimes(1);
    await frames();
    expect(render).toHaveBeenCalledTimes(1); // 미뤄 둔 것은 거뒀다
  });
});

describe('지난번 메뉴부터 보인다', () => {
  test('다 읽으면 메뉴 줄 · 수를 적어 둔다 — 줄 이름과 수뿐', async () => {
    const t = boot({ items: ITEMS });
    await t.ready;
    const kept = JSON.parse(localStorage.getItem(HUB_KEY));
    expect(kept).toEqual(
      expect.objectContaining({ uid: 'user-1', co: CO, role: 'owner', staff: true })
    );
    expect(kept.rows).toEqual(expect.arrayContaining(['pj-design', 'pj-make']));
    expect(kept.menus).toContain('project');
    expect(kept.counts['pj-design']).toBe(2);
    expect(kept.counts['pj-make']).toBe(1);
    expect(Object.keys(kept).sort()).toEqual([
      'co',
      'counts',
      'menus',
      'role',
      'rows',
      'staff',
      'uid',
    ]);
  });

  test('다음에 들어오면 읽기 전부터 지난번 줄 · 수 — 읽으면 지금 값으로', async () => {
    await boot({ items: ITEMS }).ready;
    const t = boot({
      items: [{ id: 'p9', status: 'active', step: 'design' }],
      hold: ['SeganPartnerProjects'],
    });
    await tick();
    expect(t.H.loaded).toBe(false);
    expect(row('pj-design').hidden).toBe(false);
    expect(row('pj-make').hidden).toBe(false);
    expect(countText('pj-design')).toBe('2');
    expect(document.querySelector('#meHub [data-menu="project"]').hidden).toBe(false);
    t.gates.SeganPartnerProjects.resolve();
    await t.ready;
    expect(countText('pj-design')).toBe('1');
    expect(countText('pj-make')).toBe('0');
    expect(JSON.parse(localStorage.getItem(HUB_KEY)).counts['pj-design']).toBe(1);
  });

  test('지난번 것이 없으면 읽기 전에는 줄이 없다 (지금처럼)', async () => {
    const t = boot({ items: ITEMS, hold: ['SeganPartnerProjects'] });
    await tick();
    expect(row('pj-design').hidden).toBe(true);
    t.gates.SeganPartnerProjects.resolve();
    await t.ready;
    expect(row('pj-design').hidden).toBe(false);
  });

  test('다른 사람이 적어 둔 것은 쓰지 않는다', async () => {
    await boot({ items: ITEMS }).ready;
    const t = boot({
      session: { access_token: 't2', user: { id: 'user-2' } },
      items: ITEMS,
      hold: ['SeganPartnerProjects'],
    });
    await tick();
    expect(t.H.kept).toBeNull();
    expect(row('pj-design').hidden).toBe(true);
    t.gates.SeganPartnerProjects.resolve();
    await t.ready;
  });

  test('업체 · 직책이 바뀌었으면 업체 칸을 읽자마자 버린다', async () => {
    await boot({ items: ITEMS }).ready;
    const t = boot({
      me: { company: { id: CO, name: '예시 주방', plan: 'agent', role: 'staff' } },
      items: ITEMS,
      hold: ['SeganPartnerProjects'],
    });
    await tick();
    expect(t.H.kept).toBeNull();
    expect(row('pj-design').hidden).toBe(true);
    t.gates.SeganPartnerProjects.resolve();
    await t.ready;
  });

  test('모양이 틀린 값은 없는 것으로', async () => {
    localStorage.setItem(HUB_KEY, '{"uid":"user-1","rows":"pj-design"}');
    const t = boot({ hold: ['SeganPartnerProjects'] });
    await tick();
    expect(t.H.kept).toBeNull();
    localStorage.setItem(HUB_KEY, 'not json');
    expect(boot({ hold: ['SeganPartnerProjects'] }).H.kept).toBeNull();
  });

  test('화면을 떠날 때 다시 적고, 로그아웃하면 지운다', async () => {
    const t = boot({ items: ITEMS });
    await t.ready;
    localStorage.removeItem(HUB_KEY);
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new window.Event('visibilitychange'));
    delete document.hidden;
    expect(JSON.parse(localStorage.getItem(HUB_KEY)).uid).toBe('user-1');
    expect(read('segan/shell.js')).toContain("window.localStorage.removeItem('" + HUB_KEY + "');");
  });
});
