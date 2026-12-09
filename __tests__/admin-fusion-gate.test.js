/**
 * @jest-environment jsdom
 */
/**
 * 퓨전 관문 화면 (admin/fusion-gate.html — 세간AI 공간 연출컷 계획 1단계, 2026-12-02 대표님 승인).
 *
 * 고정하는 것:
 *   1) 관리자만 — AdminAccess 가 아니라고 하면 화면을 열지 않고 서버도 부르지 않는다
 *   2) 자동 검수의 판정은 대표님이 누르신 뒤에만 보인다 (먼저 보면 판단이 끌려간다)
 *   3) 그림을 누르면 원본 ↔ 결과가 같은 자리에서 바뀐다
 *   4) 통과율 — ○ / 전체, 그림이 안 나온 건은 × 로 센다, 통과하려면 90 % 이상
 *   5) 판정은 서버에 보낸다 — × 는 사유와 함께
 *   6) 서버에서 온 글 · 주소는 그대로 믿지 않는다 (글은 풀어 쓰고, 그림 주소는 https 만)
 *   7) 조합 띄우기 — 남은 조합을 열 개씩 나눠, 뒤 묶음일수록 늦게 시작하게 보낸다
 */
const fs = require('fs');
const path = require('path');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'admin', 'fusion-gate.html'), 'utf8');
const SCRIPT = [...HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).pop();
const BODY = HTML.split('<body>')[1].split('</body>')[0].replace(/<script[\s\S]*?<\/script>/g, '');

const API = 'https://gen.example.workers.dev';
const RUN = '77777777-7777-4777-8777-777777777777';
const img = (name) => `https://example.supabase.co/storage/v1/object/sign/generations/${name}?token=t`;
const META = {
  spaces: { kitchen: { label: '주방', categories: ['sink', 'island'] }, entrance: { label: '현관', categories: ['shoe'] } },
  categories: { sink: '싱크대', island: '아일랜드', shoe: '신발장' },
  models: ['claude-fable-5-2', 'claude-haiku-5-5'],
  defaults: {},
};
const runList = () => [{ id: RUN, round: 1, kind: 'fusion', label: '<b>첫</b> 회차', sites: 2, refs: 1, items: 3, ok: 0, bad: 0, created_at: '2026-12-02T01:00:00Z', closed_at: null, params: {} }];
const auto = (passed) => ({ passed, verdict: passed ? 'pass' : 'fail', issues: passed ? [] : [{ code: 'moved', id: 'w1' }], rules: [], draws: passed ? 1 : 3 });
const item = (id, site, extra = {}) => ({
  id,
  site_key: site,
  ref_key: 'r01',
  arm: 'main',
  verdict: null,
  reason: null,
  memo: null,
  generation: {
    id: 'g-' + id,
    status: 'done',
    progress: 100,
    step_label: '완료',
    error: null,
    category: 'sink',
    style: { fronts: 'matte <i>white</i>' },
    auto: auto(true),
    images: [{ slot: 'base', label: '싱크대 · 1안', url: img(id + '-a1.jpg') }],
    attempts: [],
  },
  ...extra,
});
/** s01 현장 사진에 덧붙일 칸 (요청 글 시험) */
let S01 = {};
const detail = (items) => ({
  success: true,
  run: { id: RUN, round: 1, kind: 'fusion', label: '첫 회차', params: { prompt_version: 1, tol: { move: 0.03, size: 0.22, wall: 0.035, frame: 0.06 } }, result: null, closed_at: null },
  photos: {
    sites: [
      { key: 's01', label: '주방 1', space: 'kitchen', categories: ['sink'], source: 'upload', url: img('s01.jpg'), ...S01 },
      { key: 's02', label: '주방 2', space: 'kitchen', categories: ['sink'], source: 'consent', url: 'javascript:alert(1)' },
    ],
    refs: [{ key: 'r01', label: 'luxe-01', source: 'portfolio:luxe-01', url: img('r01.jpg') }],
  },
  items,
  summary: { total: items.length, finished: items.length, no_result: 0, judged: 0, ok: 0, bad: 0, per_site: {} },
});

let calls;
async function boot({ admin = true, items } = {}) {
  document.body.innerHTML = BODY;
  calls = [];
  let current = items || [item('i1', 's01'), item('i2', 's02', { generation: { ...item('i2', 's02').generation, auto: auto(false) } }), item('i3', 's01', { generation: { id: 'g3', status: 'failed', error: '방 구조를 지키지 못했습니다', images: [], attempts: [], auto: null } })];
  window.DADAM_CONFIG = { supabase: { url: 'https://example.supabase.co', anonKey: 'anon' }, generateApi: { url: API + '/api/generate' } };
  window.supabase = { createClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: 'tok', user: { email: 'hq@example.com', user_metadata: {} } } } }) } }) };
  window.AdminAccess = { isAdmin: jest.fn(async () => admin) };
  global.fetch = jest.fn(async (url, init = {}) => {
    const u = String(url).replace(API + '/api/admin/fusion-gate', '');
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ path: u, method: init.method || 'GET', body, auth: init.headers && init.headers.Authorization });
    const ok = (j) => ({ ok: true, status: 200, json: async () => ({ success: true, ...j }) });
    if (u === '/runs') return ok({ runs: runList(), ...META });
    if (u === '/runs/' + RUN) return ok(detail(current));
    if (u.startsWith('/items/')) {
      const id = u.split('/').pop();
      current = current.map((i) => (i.id === id ? { ...i, verdict: body.verdict, reason: body.verdict === 'bad' ? body.reason || null : null, memo: body.memo || null } : i));
      const it = current.find((i) => i.id === id);
      return ok({ item: { id, verdict: it.verdict, reason: it.reason, memo: it.memo } });
    }
    if (u === '/runs/' + RUN + '/start') return ok({ started: body.pairs });
    return { ok: false, status: 404, json: async () => ({ success: false, error: 'nope' }) };
  });
  (0, eval)(SCRIPT);
  await tick();
}
const tick = async (n = 12) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};
const $ = (id) => document.getElementById(id);
const open = async () => {
  $('runTable').querySelector('[data-open]').click();
  await tick();
};
const card = (id) => document.querySelector(`[data-item="${id}"]`);

afterEach(() => {
  jest.useRealTimers();
  S01 = {};
});

test('관리자가 아니면 화면을 열지 않고 서버도 부르지 않는다', async () => {
  await boot({ admin: false });
  expect($('accessDenied').style.display).toBe('block');
  expect($('pageContent').style.display).toBe('none');
  expect(global.fetch).not.toHaveBeenCalled();
});

test('회차 목록 — 서버에서 온 글은 풀어 쓴다, 토큰을 실어 본사 라우트를 부른다', async () => {
  await boot();
  expect(calls[0]).toEqual({ path: '/runs', method: 'GET', body: null, auth: 'Bearer tok' });
  const row = $('runTable').querySelector('tbody tr');
  expect(row.querySelector('b')).toBeNull();
  expect(row.textContent).toContain('<b>첫</b> 회차');
  expect([...$('siteSpace').options].map((o) => o.textContent)).toEqual(['주방', '현관']);
  // 공간을 고르면 그 공간의 품목 후보가 켜진다 (고칠 수 있다)
  expect([...$('siteCats').querySelectorAll('input:checked')].map((i) => i.getAttribute('data-cat'))).toEqual(['sink', 'island']);
});

test('자동 검수의 판정은 대표님이 누르신 뒤에만 보인다', async () => {
  await boot();
  await open();
  expect(document.querySelectorAll('.card')).toHaveLength(3);
  expect(document.querySelector('.auto')).toBeNull();
  card('i2').querySelector('[data-verdict="bad"]').click();
  await tick();
  // 판정을 서버에 보냈다
  expect(calls.at(-1)).toMatchObject({ path: '/items/i2', method: 'POST', body: { verdict: 'bad' } });
  $('filter').value = 'all';
  $('filter').dispatchEvent(new Event('change'));
  expect(card('i1').querySelector('.auto')).toBeNull();
  expect(card('i2').querySelector('.auto').textContent).toContain('자동 검수: 불통과 · 그림 3장 · moved w1');
  expect(card('i2').className).toContain('bad');
});

test('그림을 누르면 원본 ↔ 결과가 같은 자리에서 바뀐다 · 그림 주소는 https 만', async () => {
  await boot();
  await open();
  const view = () => card('i1').querySelector('.view');
  expect(view().querySelector('img').getAttribute('src')).toBe(img('i1-a1.jpg'));
  expect(view().querySelector('.tag').textContent).toBe('결과 · 1안');
  view().click();
  expect(view().querySelector('img').getAttribute('src')).toBe(img('s01.jpg'));
  expect(view().querySelector('.tag').textContent).toBe('원본');
  view().click();
  expect(view().querySelector('.tag').textContent).toBe('결과 · 1안');
  // 원본 주소가 https 가 아니면 그리지 않는다 — 어디에도 javascript: 가 없다
  expect(document.body.innerHTML).not.toContain('javascript:');
  // 서버에서 온 글(참고 사진의 색 구절)은 태그로 풀리지 않는다
  expect(card('i1').querySelector('.card-head i')).toBeNull();
  expect(card('i1').querySelector('.card-head').textContent).toContain('matte <i>white</i>');
});

test('통과율 — ○ / 전체, 그림이 안 나온 건은 × 로 센다, 통과하려면 90 % 이상', async () => {
  await boot();
  await open();
  expect($('score').textContent).toContain('0 / 3 ○');
  expect($('score').textContent).toContain('× 1 (그림 없음 1 포함)');
  expect($('score').textContent).toContain('통과하려면 ○ 3건 이상');
  expect(card('i3').querySelector('.wait').textContent).toContain('그림이 나오지 않았습니다');
  card('i1').querySelector('[data-verdict="ok"]').click();
  await tick();
  expect($('score').textContent).toContain('1 / 3 ○ (33 %)');
  expect($('score').querySelector('b').className).toBe('fail');
  // 사진별 집계 — s01: 조합 2 (○ 1 · 그림 없음 1), s02: 조합 1 (안 봄 1)
  expect([...$('siteTable').querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((td) => td.textContent))).toEqual([
    ['s01', '2', '1', '1', '0'],
    ['s02', '1', '0', '0', '1'],
  ]);
  // 자동 검수와 대표님 판정의 일치표 — 판정을 마친 것만
  expect([...$('agreeTable').querySelectorAll('tbody tr')][0].textContent).toBe('통과10');
});

test('× 는 사유와 메모를 함께 보낸다 · 지우기는 판정을 비운다', async () => {
  await boot();
  await open();
  card('i1').querySelector('[data-reason="i1"]').value = 'opening';
  card('i1').querySelector('[data-memo="i1"]').value = '창이 왼쪽으로';
  card('i1').querySelector('[data-verdict="bad"]').click();
  await tick();
  expect(calls.at(-1).body).toEqual({ verdict: 'bad', reason: 'opening', memo: '창이 왼쪽으로' });
  $('filter').value = 'all';
  $('filter').dispatchEvent(new Event('change'));
  card('i1').querySelector('[data-verdict=""]').click();
  await tick();
  expect(calls.at(-1).body).toMatchObject({ verdict: null });
});

test('조합 띄우기 — 남은 조합을 열 개씩, 뒤 묶음일수록 늦게 시작하게 보낸다', async () => {
  // 현장 2 × 참고 1 가운데 s01 × r01 은 이미 있다 → 남은 것은 s02 × r01 하나
  await boot({ items: [item('i1', 's01')] });
  await open();
  $('spacing').value = '30';
  $('btnStartAll').click();
  await tick();
  const start = calls.filter((c) => c.path.endsWith('/start'));
  expect(start).toHaveLength(1);
  expect(start[0].body).toEqual({ pairs: [{ site_key: 's02', ref_key: 'r01', arm: 'main' }], variants: false, spacing_sec: 30, delay_sec: 0 });
  expect($('startMsg').textContent).toContain('1개를 접수했습니다');
});

test('화면 약속 — 관리자 판정은 AdminAccess, 색 바꿈 표본은 갈래 variants 로 띄운다', () => {
  expect(HTML).toMatch(/AdminAccess\.isAdmin\(/);
  expect(SCRIPT).toContain("startPairs('variants', true,");
  expect(SCRIPT).toContain("startPairs('main', false, 0)");
  // 판정 전에는 자동 검수를 그리지 않는다
  expect(SCRIPT).toContain('i.verdict && g && g.auto');
});

// ─── 창문 규칙 (2026-12-02 대표님) — 고객 요청 글 ───

test('고객 요청 글 — 사진과 카드에 풀어 쓰고, 가리기로 읽은 창 · 고객 안내는 판정한 뒤에만 보인다', async () => {
  S01 = { request: '창문을 <b>가려</b> 주세요' };
  const failed = {
    ...auto(false),
    cover: ['w2'],
    warns: [{ code: 'cover_missed', id: 'w2' }],
    guidance: { code: 'openings', cause: '결과에서 창문이나 문의 자리 · 크기가 원본과 달라졌습니다.', actions: [{ key: 'step_back', text: '한두 걸음 물러나 찍어 주세요.' }] },
  };
  await boot({ items: [item('i1', 's01', { generation: { ...item('i1', 's01').generation, auto: failed } })] });
  await open();
  // 사진 목록 · 카드에 요청 글 — 글 그대로 (태그로 읽지 않는다)
  expect($('siteThumbs').textContent).toContain('요청: 창문을 <b>가려</b> 주세요');
  expect(card('i1').querySelector('.asked').textContent).toBe('고객 요청 글: 창문을 <b>가려</b> 주세요');
  expect(card('i1').querySelector('.asked b')).toBeNull();
  // 판정 전에는 자동 검수 쪽 글이 없다
  expect(card('i1').querySelector('.auto')).toBeNull();
  card('i1').querySelector('[data-verdict="bad"]').click();
  await tick();
  $('filter').value = 'all';
  $('filter').dispatchEvent(new Event('change'));
  const lines = [...card('i1').querySelectorAll('.auto')].map((el) => el.textContent);
  expect(lines[0]).toContain('가리기로 읽은 창 w2 · 알림 cover_missed w2');
  expect(lines[1]).toBe('고객 안내: 결과에서 창문이나 문의 자리 · 크기가 원본과 달라졌습니다. → 한두 걸음 물러나 찍어 주세요.');
});

test('요청 글 칸 — 적으면 동의 사진을 고를 때 같이 보내고, 비우면 보내지 않는다', () => {
  expect(BODY).toContain('id="siteRequest"');
  expect(BODY).toContain('창문은 피해서 그리는 것이 기본이고');
  expect(SCRIPT).toContain("request: role === 'site' ? $('siteRequest').value.trim() || undefined : undefined");
  expect(SCRIPT).toContain("label: '동의 사진', request: $('siteRequest').value.trim() || undefined");
});

test('공간 칸 — 올리기 뒤 목록을 다시 읽어도 고른 공간이 「주방」으로 돌아가지 않고, 여러 장은 누른 때의 공간으로 (2026-12-08)', () => {
  expect(SCRIPT).toContain("if (!$('siteSpace').options.length) {");
  expect(SCRIPT).toContain("const space = role === 'site' ? $('siteSpace').value : undefined;");
  expect(SCRIPT).toContain('space: space, categories');
  expect(SCRIPT).not.toContain("space: role === 'site' ? $('siteSpace').value : undefined");
});

test('현장 자료에서 고르기 (DB 0107) — 공간을 고르면 관문 공간이 따라 바뀌고, 「이 사진 쓰기」는 archive_photo_id 로 보낸다', async () => {
  await boot();
  await open();
  const AP = '66666666-6666-4666-8666-666666666661';
  const base = global.fetch;
  const archiveCalls = [];
  global.fetch = jest.fn(async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith(API + '/api/admin/site-archive')) {
      const p = u.replace(API + '/api/admin/site-archive', '');
      archiveCalls.push({ path: p, body: init.body ? JSON.parse(init.body) : null });
      const ok = (j) => ({ ok: true, status: 200, json: async () => ({ success: true, ...j }) });
      if (p === '/index')
        return ok({
          spaces: { kitchen: { label: '주방', gate: 'kitchen' }, shoe: { label: '신발장', gate: 'entrance' } },
          sites: [{ id: 'st1', name: '<i>가람</i>주공', date: '2023-12-06', memo: null }],
          photos: [
            { id: AP, site: 'st1', space: 'shoe', desc: '현관 신발장' },
            { id: 'p2', site: 'st1', space: 'kitchen', desc: '주방 전경' },
          ],
          measures: [],
        });
      if (p === '/urls') return ok({ urls: { [AP]: 'https://x.supabase.co/t.jpg', p2: 'javascript:alert(1)' } });
    }
    if (u.endsWith('/runs/' + RUN + '/photos')) {
      calls.push({ path: '/runs/' + RUN + '/photos', method: 'POST', body: JSON.parse(init.body) });
      return { ok: true, status: 200, json: async () => ({ success: true, photo: {} }) };
    }
    return base(url, init);
  });
  $('btnArchive').click();
  await tick();
  expect(archiveCalls[0].path).toBe('/index');
  expect(document.querySelectorAll('#archiveList .thumb')).toHaveLength(2);
  expect($('archiveList').innerHTML).not.toContain('javascript:');
  expect($('archiveList').querySelector('i')).toBeNull();
  $('archiveSpace').value = 'shoe';
  $('archiveSpace').dispatchEvent(new Event('change'));
  await tick();
  expect($('siteSpace').value).toBe('entrance');
  expect(document.querySelectorAll('#archiveList .thumb')).toHaveLength(1);
  $('archiveList').querySelector('[data-archive]').click();
  await tick();
  const sent = calls.filter((c) => c.path === '/runs/' + RUN + '/photos').at(-1);
  expect(sent.body).toMatchObject({ role: 'site', archive_photo_id: AP, space: 'entrance', categories: ['shoe'] });
});
