/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect, afterEach, __dirname, document, window, DOMParser, sessionStorage, localStorage, jest, setTimeout, Element */
/**
 * SEGAN 「프로젝트 관리 › 휴지통」 (segan/trash.js + segan/me.html #trashList)
 *
 *   누가    프로젝트 목록을 보는 사람 — 다담 공장 구성원 · Manager · Expert · Agent 협력업체 구성원.
 *           다담 본사 구성원 · 업체 없는 사람은 묻지도 않는다
 *   데이터  workflow-api GET /company/trash · POST /company/trash/projects/:id/restore · POST /company/trash/designs/:id/restore
 *   화면    지운 차례(새 것부터) 줄 — 종류 · 이름 · 남은 날 · 지운 사람 · 날 · 사유 · 같이 온 설계 · 기록 · 프로젝트와 같이 지운 설계 안내,
 *           「되살리기」는 서버가 can_restore 로 준 줄에만. 되살리면 목록을 다시 읽고 프로젝트면 프로젝트 목록도 다시 읽는다
 *   못 읽으면 칸째 감춘다 (메뉴 줄도). ready false(DB 적용 전)는 「준비 중」 한 줄
 *   이름 · 사유는 모두 지어낸 것이다
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const SESSION = { access_token: 'tok-1', user: { id: 'user-1', email: 'owner@example.com' } };
const PAY = 'https://pay.example.workers.dev';
const WORK = 'https://work.example.workers.dev';
const ACC = 'https://acc.example.workers.dev';
const CO = '11111111-1111-4111-8111-111111111111';
const P1 = '22222222-2222-4222-8222-222222222221';
const P2 = '22222222-2222-4222-8222-222222222222';
const D1 = '33333333-3333-4333-8333-333333333331';
const D2 = '33333333-3333-4333-8333-333333333332';
const NOW = Date.parse('2026-12-03T03:00:00Z');

const ok = (data, status = 200) => ({ ok: true, status, body: { success: true, data } });
const fail = (status, code, message) => ({
  ok: false,
  status,
  body: { success: false, code, message },
});
const company = (plan = 'expert', role = 'owner') => ({
  id: CO,
  name: '다담 협력 주방',
  plan,
  next_plan: null,
  status: 'active',
  sido: '대구광역시',
  gugun: '북구',
  role,
  created_at: '2026-10-01T00:00:00Z',
});
const partnerOf = (plan, role) =>
  ok({ company: company(plan, role), application: null, members: [], invites: [] });

/** 휴지통 줄 (서버 GET /company/trash 와 같은 꼴) */
const ITEMS = () => [
  {
    kind: 'design',
    id: D1,
    title: '안방 붙박이장',
    item: 'wardrobe',
    trashed_at: '2026-11-20T01:00:00Z',
    purge_after: '2026-12-20T01:00:00Z',
    days_left: 17,
    by: { name: '박직원' },
    reason: '',
    with_project: null,
    keeps_records: false,
    can_restore: true,
  },
  {
    kind: 'project',
    id: P1,
    title: '김고객 싱크대',
    trashed_at: '2026-12-02T16:00:00Z', // 한국 시간 12-03
    purge_after: '2027-01-01T16:00:00Z',
    days_left: 29,
    by: { name: '이실장' },
    reason: '고객이 계약을 물렀음',
    designs: 2,
    keeps_records: true,
    can_restore: true,
  },
  {
    kind: 'design',
    id: D2,
    title: '싱크대 1안',
    item: 'sink',
    trashed_at: '2026-12-02T16:00:00Z',
    purge_after: '2027-01-01T16:00:00Z',
    days_left: 29,
    by: { name: '이실장' },
    reason: '',
    with_project: { id: P1, title: '김고객 싱크대' },
    keeps_records: false,
    can_restore: false,
  },
  {
    kind: 'project',
    id: P2,
    title: '오래된 신발장',
    trashed_at: '2026-11-03T05:00:00Z',
    purge_after: '2026-12-03T05:00:00Z',
    days_left: 0,
    by: null,
    reason: '',
    designs: 0,
    keeps_records: false,
    can_restore: false,
  },
];

async function load(options = {}) {
  const opts = {
    session: SESSION,
    partner: partnerOf('expert', 'owner'),
    hash: '#p-trash',
    trash: () => ok({ ready: true, role: 'owner', items: ITEMS() }),
    restore: () => ok({}),
    ...options,
  };
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
  window.history.replaceState(null, '', '/segan/me.html' + opts.hash);
  const doc = new DOMParser().parseFromString(read('segan/me.html'), 'text/html');
  document.body.innerHTML = doc.body.innerHTML;
  for (const a of [...document.body.attributes]) document.body.removeAttribute(a.name);
  for (const a of [...doc.body.attributes]) document.body.setAttribute(a.name, a.value);
  sessionStorage.clear();
  localStorage.clear();
  for (const k of [
    'AdminAccess',
    'DetailDesignAccess',
    'DadamMyPageWork',
    'SeganShell',
    'SeganMake',
    'SeganMe',
    'SeganPartner',
    'SeganPartnerProjects',
    'SeganTrash',
    'SeganRegions',
    'TossPayments',
  ])
    delete window[k];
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
    calls.fetch.push({
      url,
      method,
      auth: (init.headers || {}).Authorization,
      cache: init.cache,
      body: init.body,
    });
    const reply = (r) => {
      if (r instanceof Error) throw r;
      return { ok: r.ok, status: r.status, json: async () => r.body };
    };
    if (url === ACC + '/partner/me') return reply(opts.partner);
    if (url === WORK + '/company/trash') return reply(await opts.trash());
    if (url.startsWith(WORK + '/company/trash/') && method === 'POST')
      return reply(await opts.restore(url));
    if (url === WORK + '/company/projects')
      return reply(ok({ company: { id: CO }, can_manage: true, items: [] }));
    if (url === PAY + '/subscription') return reply(ok({ plan: 'free', status: 'active' }));
    if (url === PAY + '/plans') return reply(ok({ client_key: 'k', plans: [] }));
    if (url === WORK + '/work/me') return reply(ok({ ready: true, worker: null }));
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
    'segan/trash.js',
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

const mod = () => {
  delete window.SeganTrash;
  (0, eval)(read('segan/trash.js'));
  return window.SeganTrash;
};
const $ = (id) => document.getElementById(id);
const flush = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
};
const text = (el) => el.textContent.replace(/\s+/g, ' ').trim();
const seen = (id) => !!$(id) && !$(id).hidden && !$(id).classList.contains('me-off');
const box = () => $('trashList');
const rowKeys = () =>
  [...box().querySelectorAll('li[data-trash]')].map((li) => li.getAttribute('data-trash'));
const row = (key) => box().querySelector(`li[data-trash="${key}"]`);
const notes = (key) => [...row(key).querySelectorAll('.tr-note')].map(text);
const restoreBtn = (key) => row(key).querySelector('[data-act="restore"]');
const trashGets = (calls) =>
  calls.fetch.filter((c) => c.method === 'GET' && c.url === WORK + '/company/trash');
const menuRow = () => document.querySelector('#meHub [data-me-item="pj-trash"]');

afterEach(() => {
  jest.restoreAllMocks();
});

describe('자리 · 이름', () => {
  test('me.html — 업체 칸(#partner) 안 A/S함 다음, 처음엔 감춘다 · 메뉴 줄은 A/S 다음 · me.js 앞에 읽는다 · 서비스 워커가 담는다', () => {
    const doc = new DOMParser().parseFromString(read('segan/me.html'), 'text/html');
    const el = doc.getElementById('trashList');
    expect(el).not.toBeNull();
    expect(el.hasAttribute('hidden')).toBe(true);
    expect(el.closest('section').id).toBe('partner');
    expect(el.previousElementSibling.id).toBe('as');
    const li = doc.querySelector('[data-me-item="pj-trash"]');
    expect(li.hasAttribute('hidden')).toBe(true);
    expect(li.previousElementSibling.getAttribute('data-me-item')).toBe('pj-as');
    expect(li.querySelector('a').getAttribute('href')).toBe('#p-trash');
    expect(li.querySelector('a').getAttribute('data-me-go')).toBe('p-trash');
    expect(text(li)).toBe('휴지통');
    const srcs = [...doc.querySelectorAll('script[src]')].map((s) => s.getAttribute('src'));
    const at = (name) => srcs.findIndex((s) => s.split('?')[0] === name);
    expect(at('trash.js')).toBeGreaterThanOrEqual(0);
    expect(at('trash.js')).toBeLessThan(at('me.js'));
    expect(srcs[at('trash.js')]).toBe(
      srcs[at('outsource-orders.js')].replace('outsource-orders.js', 'trash.js')
    );
    expect(read('segan/sw.js')).toContain("versioned(SCOPE + 'trash.js')");
  });

  test('이름 · 사유를 기기에 남기지 않는다 — 저장소 · 알림을 쓰지 않고, 확인 창도 띄우지 않는다 · 그림자 없음', () => {
    const code = read('segan/trash.js')
      .split('\n')
      .filter((line) => !line.trim().startsWith('//') && !line.trim().startsWith('*'))
      .join('\n');
    expect(code).not.toMatch(/localStorage|sessionStorage|indexedDB|Notification/);
    expect(code).not.toMatch(/\b(confirm|alert|prompt)\(/);
    const css = read('segan/shell.css');
    const rules = css.match(/(^|\n)\.(tr-|pj-trash)[^{]*\{[^}]*\}/g) || [];
    expect(rules.length).toBeGreaterThanOrEqual(5);
    expect(rules.join('\n')).not.toMatch(/box-shadow|border-radius/);
  });
});

describe('순수 함수', () => {
  test('canSee — 프로젝트 목록을 보는 사람과 같다 (segan/partner-projects.js canSee)', () => {
    const T = mod();
    (0, eval)(read('segan/partner-projects.js'));
    const PP = window.SeganPartnerProjects;
    const cases = [
      { hq_member: true },
      { company: { plan: 'manager', role: 'staff' } },
      { company: { plan: 'expert', role: 'owner' } },
      { company: { plan: 'agent', role: 'manager' } },
      { company: { plan: 'standard', role: 'owner' } },
      { company: { plan: 'expert', role: 'guest' } },
      { platform_member: true },
      { company: null },
      null,
      [],
      'x',
    ];
    for (const me of cases) expect(T.canSee(me)).toBe(PP.canSee(me));
    expect(T.canSee({ hq_member: true })).toBe(true);
    expect(T.canSee({ platform_member: true })).toBe(false);
  });

  test('글 — 종류 · 남은 날 · 지운 사람 · 날 · 줄 아래 글', () => {
    const T = mod();
    const [design, project, withProject, old] = ITEMS();
    expect(T.kindText(design)).toBe('설계 · 붙박이장');
    expect(T.kindText(withProject)).toBe('설계 · 싱크대');
    expect(T.kindText({ kind: 'design', item: 'shoe' })).toBe('설계 · 신발장');
    expect(T.kindText({ kind: 'design', item: 'zz' })).toBe('설계');
    expect(T.kindText(project)).toBe('프로젝트');
    expect(T.daysText(29)).toBe('29일 뒤 지워짐');
    expect(T.daysText(1)).toBe('1일 뒤 지워짐');
    expect(T.daysText(0)).toBe('오늘 지워짐');
    expect(T.daysText(-2)).toBe('오늘 지워짐');
    expect(T.daysText(null)).toBe('');
    expect(T.daysText('3')).toBe('');
    expect(T.byText(project)).toBe('이실장 · 2026.12.03 지움'); // 한국 날짜
    expect(T.byText(old)).toBe('2026.11.03 지움');
    expect(T.byText({})).toBe('');
    expect(T.notesOf(project)).toEqual([
      '사유 「고객이 계약을 물렀음」',
      '설계 2개 같이',
      '30일 뒤에도 수주 · 수금 기록은 남습니다',
    ]);
    expect(T.notesOf(withProject)).toEqual([
      '프로젝트 「김고객 싱크대」와 같이 지움 — 프로젝트를 되살리면 같이 돌아옵니다',
    ]);
    expect(T.notesOf(design)).toEqual([]);
    expect(T.notesOf(old)).toEqual([]);
  });

  test('listOf — 새 것부터 · 모르는 종류 · 번호가 이상한 줄은 버린다 · ready false 는 빈 목록', () => {
    const T = mod();
    const got = T.listOf(
      ok({
        ready: true,
        items: [...ITEMS(), { kind: 'order', id: P1 }, { kind: 'project', id: '../x' }, null],
      }).body
    );
    expect(got.ready).toBe(true);
    expect(got.items.map((x) => x.kind + ':' + x.id)).toEqual([
      'project:' + P1,
      'design:' + D2,
      'design:' + D1,
      'project:' + P2,
    ]);
    expect(T.listOf(ok({ ready: false, role: 'owner' }).body)).toEqual({ ready: false, items: [] });
    for (const b of [
      ok({ ready: true }).body,
      ok({ items: 'x' }).body,
      ok(null).body,
      {},
      null,
      { success: false },
    ])
      expect(T.listOf(b)).toBeNull();
  });
});

describe('화면', () => {
  test('업체 대표 — 프로젝트 관리 › 휴지통. 새 것부터 줄마다 종류 · 이름 · 남은 날 · 지운 사람 · 날, 여는 것만으로는 바꾸지 않는다', async () => {
    const calls = await load();
    expect(trashGets(calls)).toHaveLength(1);
    const c = trashGets(calls)[0];
    expect([c.auth, c.cache]).toEqual(['Bearer tok-1', 'no-store']);
    expect(calls.fetch.filter((x) => x.method === 'POST')).toHaveLength(0);
    expect(seen('trashList')).toBe(true);
    expect($('partner').hidden).toBe(false);
    expect(text($('meTitle'))).toBe('휴지통');
    expect($('partner').getAttribute('aria-labelledby')).toBe('trashListTitle');
    expect(seen('partnerProjects')).toBe(false);
    // 메뉴 줄
    expect(menuRow().hidden).toBe(false);
    expect(rowKeys()).toEqual(['project:' + P1, 'design:' + D2, 'design:' + D1, 'project:' + P2]);
    const r = row('project:' + P1);
    expect(text(r.querySelector('[data-tr="kind"]'))).toBe('프로젝트');
    expect(text(r.querySelector('b'))).toBe('김고객 싱크대');
    expect(text(r.querySelector('[data-tr="left"]'))).toBe('29일 뒤 지워짐');
    expect(text(r.querySelector('[data-tr="by"]'))).toBe('이실장 · 2026.12.03 지움');
    expect(notes('project:' + P1)).toEqual([
      '사유 「고객이 계약을 물렀음」',
      '설계 2개 같이',
      '30일 뒤에도 수주 · 수금 기록은 남습니다',
    ]);
    expect(text(row('design:' + D1).querySelector('[data-tr="kind"]'))).toBe('설계 · 붙박이장');
    expect(notes('design:' + D2)).toEqual([
      '프로젝트 「김고객 싱크대」와 같이 지움 — 프로젝트를 되살리면 같이 돌아옵니다',
    ]);
    expect(text(row('project:' + P2).querySelector('[data-tr="left"]'))).toBe('오늘 지워짐');
    expect(row('project:' + P2).querySelector('[data-tr="by"]').textContent).toBe(
      '2026.11.03 지움'
    );
    expect(notes('project:' + P2)).toEqual([]);
  });

  test('「되살리기」는 서버가 can_restore 로 준 줄에만', async () => {
    await load();
    expect(text(restoreBtn('project:' + P1))).toBe('되살리기');
    expect(restoreBtn('design:' + D1)).not.toBeNull();
    expect(restoreBtn('design:' + D2)).toBeNull(); // 프로젝트와 같이 지운 설계
    expect(restoreBtn('project:' + P2)).toBeNull();
  });

  test('프로젝트 되살리기 — 그 길로 보내고 휴지통 · 프로젝트 목록을 다시 읽는다', async () => {
    let items = ITEMS();
    const sent = [];
    const calls = await load({
      trash: () => ok({ ready: true, role: 'owner', items }),
      restore: (url) => {
        sent.push(url);
        items = items.filter((x) => x.id !== P1 && x.id !== D2);
        return ok({ project_id: P1, restored: true, designs: 1 });
      },
    });
    const projectsBefore = calls.fetch.filter((c) => c.url === WORK + '/company/projects').length;
    restoreBtn('project:' + P1).click();
    await flush();
    expect(sent).toEqual([WORK + '/company/trash/projects/' + P1 + '/restore']);
    const post = calls.fetch.find((c) => c.method === 'POST');
    expect([post.auth, post.body]).toEqual(['Bearer tok-1', undefined]);
    expect(trashGets(calls)).toHaveLength(2);
    expect(rowKeys()).toEqual(['design:' + D1, 'project:' + P2]);
    expect(text(box().querySelector('[data-tr="msg"]'))).toBe('프로젝트를 되살렸습니다.');
    expect(calls.fetch.filter((c) => c.url === WORK + '/company/projects').length).toBe(
      projectsBefore + 1
    );
  });

  test('설계 되살리기 — 설계 길로 보낸다 (프로젝트 목록은 다시 읽지 않는다)', async () => {
    let items = ITEMS();
    const sent = [];
    const calls = await load({
      trash: () => ok({ ready: true, role: 'owner', items }),
      restore: (url) => {
        sent.push(url);
        items = items.filter((x) => x.id !== D1);
        return ok({ id: D1, restored: true });
      },
    });
    const projectsBefore = calls.fetch.filter((c) => c.url === WORK + '/company/projects').length;
    restoreBtn('design:' + D1).click();
    await flush();
    expect(sent).toEqual([WORK + '/company/trash/designs/' + D1 + '/restore']);
    expect(rowKeys()).not.toContain('design:' + D1);
    expect(text(box().querySelector('[data-tr="msg"]'))).toBe('되살렸습니다.');
    expect(calls.fetch.filter((c) => c.url === WORK + '/company/projects').length).toBe(
      projectsBefore
    );
  });

  test('서버가 거절하면 그 줄에 서버 글 (목록은 다시 읽지 않는다) · 글이 없으면 기본 글', async () => {
    let reply = fail(409, 'expired', '30일이 지나 되살릴 수 없습니다');
    const calls = await load({ restore: () => reply });
    restoreBtn('project:' + P1).click();
    await flush();
    expect(text(row('project:' + P1).querySelector('.mk-error'))).toBe(
      '30일이 지나 되살릴 수 없습니다'
    );
    expect(row('design:' + D1).querySelector('.mk-error')).toBeNull();
    expect(trashGets(calls)).toHaveLength(1);
    reply = new Error('끊김');
    restoreBtn('design:' + D1).click();
    await flush();
    expect(text(row('design:' + D1).querySelector('.mk-error'))).toBe(
      '처리하지 못했습니다. 잠시 뒤 다시 해 주세요.'
    );
    expect(row('project:' + P1).querySelector('.mk-error')).toBeNull();
  });

  test('비어 있으면 안내 한 줄 · 메뉴 줄은 있다', async () => {
    await load({ trash: () => ok({ ready: true, role: 'staff', items: [] }) });
    expect(seen('trashList')).toBe(true);
    expect(text(box().querySelector('.me-empty'))).toBe(
      '휴지통이 비어 있습니다. 지운 프로젝트 · 설계는 30일 동안 여기 있다가 지워집니다.'
    );
    expect(box().querySelector('li[data-trash]')).toBeNull();
    expect(menuRow().hidden).toBe(false);
  });

  test('ready false(DB 적용 전) — 「준비 중」 한 줄만', async () => {
    await load({ trash: () => ok({ ready: false, role: 'owner' }) });
    expect(seen('trashList')).toBe(true);
    expect(text(box().querySelector('[data-tr="soon"]'))).toBe('휴지통은 준비 중입니다.');
    expect(box().querySelector('ul')).toBeNull();
    expect(box().querySelector('.me-empty')).toBeNull();
  });

  test('이름 · 사유 · 지운 사람은 글자 그대로 (태그로 읽지 않는다)', async () => {
    const bad = '<img src=x onerror="window.__hit=1">';
    const items = ITEMS();
    items[1].title = bad;
    items[1].reason = bad;
    items[1].by = { name: bad };
    items[2].with_project = { id: P1, title: bad };
    await load({ trash: () => ok({ ready: true, role: 'owner', items }) });
    await flush();
    expect(box().querySelector('img')).toBeNull();
    expect(window.__hit).toBeUndefined();
    expect(row('project:' + P1).querySelector('b').textContent).toBe(bad);
    expect(notes('project:' + P1)[0]).toBe('사유 「' + bad + '」');
    expect(notes('design:' + D2)[0]).toContain(bad);
  });

  test('reload — 감추지 않고 다시 읽는다 (프로젝트를 지운 뒤 segan/partner-projects.js 가 부른다)', async () => {
    let items = ITEMS().slice(0, 1);
    const calls = await load({ trash: () => ok({ ready: true, role: 'owner', items }) });
    expect(rowKeys()).toEqual(['design:' + D1]);
    items = ITEMS();
    expect(await window.SeganTrash.reload()).toBe(true);
    expect(trashGets(calls)).toHaveLength(2);
    expect(rowKeys()).toHaveLength(4);
    expect(box().hidden).toBe(false);
  });
});

describe('안 보이는 때', () => {
  test('다담 본사 구성원 · 업체 없는 사람 — 묻지 않고 메뉴 줄도 없다', async () => {
    for (const partner of [
      ok({ company: null, application: null, members: [], invites: [], platform_member: true }),
      ok({ company: null, application: null, members: [], invites: [] }),
    ]) {
      const calls = await load({ partner });
      expect(trashGets(calls)).toHaveLength(0);
      expect(seen('trashList')).toBe(false);
      expect(menuRow().hidden).toBe(true);
    }
  });

  test('못 읽으면(403 · 오류 · 끊김 · 모양이 틀림) — 칸째 감추고 메뉴 줄도 없다', async () => {
    for (const trash of [
      () => fail(403, 'forbidden', '볼 수 없습니다'),
      () => ({ ok: false, status: 500, body: {} }),
      () => new Error('끊김'),
      () => ok({ ready: true }),
      () => ok(null),
    ]) {
      const calls = await load({ trash });
      expect(trashGets(calls)).toHaveLength(1);
      expect(seen('trashList')).toBe(false);
      expect(box().innerHTML).toBe('');
      expect(menuRow().hidden).toBe(true);
    }
  });

  test('워커 주소가 없으면 묻지 않는다', async () => {
    const T = mod();
    document.body.innerHTML = '<section id="partner" hidden><div id="trashList"></div></section>';
    window.DADAM_CONFIG = {};
    window.fetch = jest.fn();
    await T.load(null, SESSION, { hq_member: true });
    expect(window.fetch).not.toHaveBeenCalled();
    expect($('trashList').hidden).toBe(true);
    expect($('partner').hidden).toBe(true);
  });
});
