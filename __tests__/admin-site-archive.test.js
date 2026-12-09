/**
 * @jest-environment jsdom
 */
/**
 * 현장 자료 화면 (admin/site-archive.html — DB 0107, 2026-12-09 대표님 「데이터베이스로 사용」).
 *
 * 고정하는 것:
 *   1) 관리자만 — AdminAccess 가 아니라고 하면 화면을 열지 않고 서버도 부르지 않는다
 *   2) 찾기 — 공간 · 글 · 치수(축 · 이름 · mm 범위 · 확인 필요 빼기)로 사진을 거른다
 *   3) 치수 분포 — 이름이 같은 치수끼리 개수 · 현장 · 최소 · 1/4 · 가운데 · 3/4 · 최대
 *   4) 사진은 서명 주소로만, 60장씩 묻는다 · 서버에서 온 글은 풀어 쓰고 그림 주소는 https 만
 */
const fs = require('fs');
const path = require('path');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'admin', 'site-archive.html'), 'utf8');
const SCRIPT = [...HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).pop();
const BODY = HTML.split('<body>')[1].split('</body>')[0].replace(/<script[\s\S]*?<\/script>/g, '');
const API = 'https://gen.example.workers.dev';

const SPACES = { kitchen: { label: '주방', gate: 'kitchen' }, wardrobe: { label: '붙박이장', gate: 'bedroom_main' } };
const SITES = [
  { id: 's1', src: 'samsung_notes', ref: '001', date: '2023-08-03', name: '<b>침산</b> 화성파크', spaces: ['kitchen'], memo: '샌드그레이' },
  { id: 's2', src: 'samsung_notes', ref: '002', date: '2023-12-06', name: '가람주공', spaces: ['kitchen', 'wardrobe'], memo: null },
];
const photos = () => {
  const out = [
    { id: 'p1', site: 's1', ref: '001_p01_01', space: 'kitchen', w: 2048, h: 1536, desc: '주방 전경' },
    { id: 'p2', site: 's2', ref: '002_p01_03', space: 'kitchen', w: 2048, h: 1536, desc: '싱크대' },
    { id: 'p3', site: 's2', ref: '002_p02_01', space: 'wardrobe', w: 2048, h: 1536, desc: '안방 벽' },
  ];
  for (let i = 0; i < 70; i++) out.push({ id: 'x' + i, site: 's2', ref: '002_p09_' + i, space: 'wardrobe', w: 10, h: 10, desc: '더 ' + i });
  return out;
};
const m = (site, space, raw, label, axis, mm, unc = false) => ({ site, photo: null, ref: '001_p01_01', seq: 1, space, raw, label, axis, mm, mm2: null, unc, check: unc ? '확인' : null });
const MEASURES = [
  m('s1', 'kitchen', 'H2300 (천장 높이)', '천장 높이', 'H', 2300),
  m('s2', 'kitchen', 'H2400 (천장 높이)', '천장 높이', 'H', 2400),
  m('s2', 'kitchen', 'H2350 (천장 높이)', '천장 높이', 'H', 2350),
  m('s2', 'kitchen', 'H2600? (왼쪽 천장 높이)', '왼쪽 천장 높이', 'H', 2600, true),
  m('s1', 'kitchen', 'W3200 (주방 벽 폭)', '주방 벽 폭', 'W', 3200),
  m('s2', 'wardrobe', 'W2500 (벽 폭)', '벽 폭', 'W', 2500),
];

let calls;
async function boot({ admin = true } = {}) {
  document.body.innerHTML = BODY;
  calls = [];
  window.DADAM_CONFIG = { supabase: { url: 'https://example.supabase.co', anonKey: 'anon' }, generateApi: { url: API + '/api/generate' } };
  window.supabase = { createClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: 'tok', user: { email: 'hq@example.com', user_metadata: {} } } } }) } }) };
  window.AdminAccess = { isAdmin: jest.fn(async () => admin) };
  global.fetch = jest.fn(async (url, init = {}) => {
    const u = String(url).replace(API + '/api/admin/site-archive', '');
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ path: u, method: init.method || 'GET', body, auth: init.headers && init.headers.Authorization });
    const ok = (j) => ({ ok: true, status: 200, json: async () => ({ success: true, ...j }) });
    if (u === '/index') return ok({ spaces: SPACES, sites: SITES, photos: photos(), measures: MEASURES });
    if (u === '/urls') {
      const urls = {};
      for (const id of body.ids) urls[id] = id === 'p2' ? 'javascript:alert(1)' : `https://example.supabase.co/storage/v1/object/sign/site-archive/${body.size}/${id}.jpg?token=t`;
      return ok({ urls });
    }
    return { ok: false, status: 404, json: async () => ({ success: false, error: 'nope' }) };
  });
  (0, eval)(SCRIPT);
  await tick();
}
const tick = async (n = 14) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};
const $ = (id) => document.getElementById(id);
const shown = () => [...document.querySelectorAll('#grid [data-photo]')].map((b) => b.getAttribute('data-photo'));
const set = async (id, value, ev = 'change') => {
  $(id).value = value;
  $(id).dispatchEvent(new Event(ev));
  await new Promise((r) => setTimeout(r, 300));
  await tick();
};

test('관리자가 아니면 화면을 열지 않고 서버도 부르지 않는다', async () => {
  await boot({ admin: false });
  expect($('accessDenied').style.display).toBe('block');
  expect(global.fetch).not.toHaveBeenCalled();
});

test('읽기 — 토큰을 실어 본사 라우트 · 합계 · 서명 주소는 60장씩 · 글은 풀어 쓰고 주소는 https 만', async () => {
  await boot();
  expect(calls[0]).toEqual({ path: '/index', method: 'GET', body: null, auth: 'Bearer tok' });
  expect($('stats').textContent).toContain('2현장');
  expect($('stats').textContent).toContain('73사진');
  const signs = calls.filter((c) => c.path === '/urls');
  expect(signs[0].body.ids.length).toBeLessThanOrEqual(60);
  expect(signs[0].body.size).toBe('thumb');
  expect(shown()).toHaveLength(48);
  expect($('grid').innerHTML).not.toContain('javascript:');
  expect($('grid').querySelector('b')).toBeNull();
  $('btnMore').click();
  await tick();
  expect(shown()).toHaveLength(73);
  expect($('btnMore').disabled).toBe(true);
});

test('찾기 — 공간 · 글 · 치수 조건', async () => {
  await boot();
  await set('fSpace', 'kitchen');
  expect(shown()).toEqual(['p1', 'p2']);
  await set('fQ', '샌드', 'input');
  expect(shown()).toEqual(['p1']);
  await set('fQ', '', 'input');
  // 천장 높이 2,380 이상 — 확인 필요(2,600?)는 빼고 2,400 인 가람주공만
  await set('fLabel', '천장', 'input');
  await set('fMin', '2380', 'input');
  expect(shown()).toEqual(['p2']);
  $('fSure').checked = false;
  await set('fSure', '');
  expect(shown()).toEqual(['p2']);
  await set('fMin', '2500', 'input');
  expect(shown()).toEqual(['p2'], '확인 필요까지 보면 2,600 인 가람주공');
  $('fSure').checked = true;
  await set('fSure', '');
  expect(shown()).toEqual([]);
});

test('현장 한 건 — 사진 · 메모 · 치수, 큰 사진은 full 서명 주소', async () => {
  await boot();
  $('grid').querySelector('[data-photo="p1"]').click();
  await tick();
  expect($('panel').classList.contains('open')).toBe(true);
  expect($('pTitle').textContent).toBe('<b>침산</b> 화성파크');
  expect($('pMemo').textContent).toBe('샌드그레이');
  expect($('pMeasures').textContent).toContain('H2300 (천장 높이)');
  expect(calls.filter((c) => c.path === '/urls').at(-1).body).toEqual({ ids: ['p1'], size: 'full' });
  expect($('pBig').querySelector('img').getAttribute('src')).toContain('/full/p1.jpg');
});

test('치수 분포 — 이름마다 개수 · 현장 · 사분위, 말을 적으면 그 말이 든 이름을 한 묶음으로', async () => {
  await boot();
  const rows = () => [...$('distTable').querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((td) => td.textContent));
  expect(rows()[0]).toEqual(['천장 높이', '3', '2', '2,300', '2,325', '2,350', '2,375', '2,400']);
  $('dSure').checked = false;
  await set('dSure', '');
  await set('dQ', '천장', 'input');
  expect(rows()).toEqual([['「천장」 든 이름 모두', '4', '2', '2,300', '2,338', '2,375', '2,450', '2,600']]);
  expect($('distDetail').style.display).toBe('block');
  expect($('hist').querySelectorAll('.bar').length).toBeGreaterThan(1);
  await set('dQ', '', 'input');
  await set('dSpace', 'wardrobe');
  expect(rows()).toEqual([['벽 폭', '1', '1', '2,500', '2,500', '2,500', '2,500', '2,500']]);
});
