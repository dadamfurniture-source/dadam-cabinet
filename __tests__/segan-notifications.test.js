/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect, __dirname, document, window, jest, afterEach */
/**
 * SEGAN 위 막대의 종 · 앱 안 알림함 · 「알림 꺼짐」 띠 (segan/notifications.js)
 *   2026-12-03 대표님 「앱 안 알림함 · 「알림 꺼짐」 경고」 — 전체 워크플로우 잇기 1차
 *
 *   종      목록을 읽은 뒤에만 .sg-header 끝에. 안 읽은 수(9 넘으면 9+), 꺼짐이면 점
 *   알림함  시트 — 새 것부터 · 「새」 · 「기기로 못 보냄」 · /segan/ 안 주소만 줄 링크. 열면 안 읽은 줄 읽음 → 수 0
 *   꺼짐 띠 알림을 받는 사람인데 기기 0 → 알림함 맨 위 + 마이페이지 TODAY WORK(#meInbox) 앞, 「켜기」 = me.html#notify
 *   읽음 칸 전(ready false) · 옛 서버(404) — 수 · 읽음 없이, 또는 종 없이
 *   셸이 로그인한 화면에서 늦게 싣는다 (shell.js loadNotify), 서비스 워커가 미리 담는다
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const CODE = read('segan/notifications.js');
/** 셸의 출처 태그 도우미 — shell.js 의 그 함수 그대로 (셸을 통째로 올리지 않고 그 두 덩이만 읽는다) */
const SOURCE_TAG = (() => {
  const shell = read('segan/shell.js').replace(/\r\n/g, '\n');
  const label = /\n {2}var SOURCE_LABEL = [^;]+;/.exec(shell)[0];
  const fn = /\n {2}function sourceTag\(source\) \{[\s\S]*?\n {2}\}/.exec(shell)[0];
  return new Function(label + fn + '\nreturn sourceTag;')();
})();
const WORK = 'https://work.example.workers.dev';
const NOW = Date.parse('2026-12-03T12:00:00+09:00');
const ago = (min) => new Date(NOW - min * 60000).toISOString();
const tick = () => new Promise((r) => setTimeout(r, 0));
const id = (i) => `0b000000-0000-4000-8000-${String(i).padStart(12, '0')}`;

const ITEMS = [
  {
    id: id(1),
    kind: 'production_offered',
    title: '새 제작 의뢰',
    body: '붙박이장 제작 의뢰가 왔습니다',
    url: '/segan/me.html#p-make',
    at: ago(5),
    read: false,
    delivered: false,
  },
  {
    id: id(2),
    kind: 'consult_assigned',
    title: '새 상담 <배정>',
    body: '',
    url: 'https://evil.example/x',
    at: ago(180),
    read: true,
    delivered: true,
  },
  {
    id: id(3),
    kind: 'biz_cert_decided',
    title: '사업자등록증 확인',
    body: '확인을 마쳤습니다',
    url: '/segan/settings.html',
    at: ago(60 * 26),
    read: false,
    delivered: true,
  },
];

function setup({
  list = { ready: true, unread: 2, items: ITEMS },
  status = { eligible: true, devices: 1 },
  readReply = null,
  inbox = false,
  sourceTag = SOURCE_TAG, // false 면 옛 셸(도우미 없음)
} = {}) {
  document.head.innerHTML = '';
  document.body.innerHTML =
    '<header class="sg-header"><a class="sg-brand" href="./">SEGAN</a></header>' +
    (inbox ? '<section id="meDash"><div class="ib" id="meInbox"></div></section>' : '');
  delete window.SeganNotify;
  window.DADAM_CONFIG = { workflowApi: { url: WORK } };
  const calls = { fetch: [], opened: [], closed: 0 };
  window.fetch = jest.fn(async (url, init = {}) => {
    calls.fetch.push({
      url,
      method: init.method || 'GET',
      auth: init.headers && init.headers.Authorization,
      body: init.body ? JSON.parse(init.body) : undefined,
    });
    const path = url.slice(WORK.length);
    const reply =
      path === '/me/notifications'
        ? list
        : path === '/push/status'
          ? status
          : path === '/me/notifications/read'
            ? readReply || { ready: true, read: JSON.parse(init.body).ids.length }
            : null;
    if (!reply) return { ok: false, status: 404, json: async () => ({ success: false }) };
    return {
      ok: true,
      status: 200,
      json: async () => JSON.parse(JSON.stringify({ success: true, data: reply })),
    };
  });
  window.SeganShell = {
    ready: Promise.resolve({ session: { access_token: 'tok-start' } }),
    client: () => ({
      auth: { getSession: async () => ({ data: { session: { access_token: 'tok-fresh' } } }) },
    }),
    sheet: {
      open: (opts) => {
        const box = document.createElement('section');
        box.className = 'test-sheet';
        box.appendChild(opts.body);
        document.body.appendChild(box);
        const h = {
          opts,
          close: async () => {
            box.remove();
            calls.closed++;
          },
        };
        calls.opened.push(h);
        return h;
      },
    },
  };
  if (sourceTag) window.SeganShell.sourceTag = sourceTag;
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
  new Function(CODE)();
  return calls;
}

async function settle() {
  for (let i = 0; i < 8; i++) await tick();
}

const bell = () => document.getElementById('sgBell');
const click = (el) =>
  el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));

afterEach(() => {
  jest.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('종', () => {
  test('목록을 읽은 뒤 위 막대 끝에 — 안 읽은 수, 새 토큰으로 묻는다', async () => {
    const calls = setup();
    await settle();
    expect(bell()).not.toBeNull();
    expect(bell().parentNode.className).toBe('sg-header');
    expect(bell().querySelector('.sg-bell-badge').textContent).toBe('2');
    expect(bell().getAttribute('aria-label')).toBe('알림 — 안 읽은 알림 2개');
    expect(calls.fetch.map((f) => [f.method, f.url.slice(WORK.length), f.auth])).toEqual([
      ['GET', '/me/notifications', 'Bearer tok-fresh'],
      ['GET', '/push/status', 'Bearer tok-fresh'],
    ]);
  });

  test('9 넘으면 9+ · 읽음 칸 전(ready false)이면 수 없이 · 옛 서버(404)면 종 없음', async () => {
    setup({ list: { ready: true, unread: 12, items: ITEMS } });
    await settle();
    expect(bell().querySelector('.sg-bell-badge').textContent).toBe('9+');
    setup({ list: { ready: false, unread: 0, items: ITEMS.map((i) => ({ ...i, read: null })) } });
    await settle();
    expect(bell().querySelector('.sg-bell-badge')).toBeNull();
    setup({ list: null });
    await settle();
    expect(bell()).toBeNull();
  });
});

describe('알림함', () => {
  test('새 것부터 · 「새」 · 「기기로 못 보냄」 · 때 · 글은 글로만, /segan/ 밖 주소는 링크 없음', async () => {
    setup();
    await settle();
    click(bell());
    await settle();
    const rows = [...document.querySelectorAll('.sg-notes li')];
    expect(
      rows.map((li) => [
        li.querySelector('strong').textContent,
        !!li.querySelector('.sg-notes-new'),
        li.querySelector('.sg-notes-meta').textContent,
      ])
    ).toEqual([
      ['새 제작 의뢰', true, '5분 전 · 기기로 못 보냄'],
      ['새 상담 <배정>', false, '3시간 전'],
      ['사업자등록증 확인', true, '1일 전'],
    ]);
    expect(rows[0].querySelector('a').getAttribute('href')).toBe('/segan/me.html#p-make');
    expect(rows[1].querySelector('a')).toBeNull();
    expect(document.querySelector('.sg-notes b, .sg-notes script')).toBeNull();
  });

  test('출처 태그 — 서버 source 가 있는 알림만 제목 옆에: 연출컷 상담 · 영업 의뢰 (2026-12-07 대표님, SeganShell.sourceTag)', async () => {
    const items = [
      { ...ITEMS[0], source: 'sales' },
      { ...ITEMS[1], url: '/segan/me.html#p-consult', source: 'render' },
      ITEMS[2], // 값이 없다 (칸 자체가 없다)
      { ...ITEMS[2], id: id(4), title: '모르는 출처', source: 'phone' },
    ];
    setup({ list: { ready: true, unread: 2, items } });
    await settle();
    click(bell());
    await settle();
    const rows = [...document.querySelectorAll('.sg-notes li')];
    expect(
      rows.map((li) => {
        const t = li.querySelector('.src-tag');
        return [
          li.querySelector('strong').textContent,
          t ? [t.getAttribute('data-source'), t.textContent] : null,
        ];
      })
    ).toEqual([
      ['새 제작 의뢰', ['sales', '영업 의뢰']],
      ['새 상담 <배정>', ['render', '연출컷 상담']],
      ['사업자등록증 확인', null],
      ['모르는 출처', null],
    ]);
    // 자리 — 제목 줄(.sg-notes-top) 안, 제목 뒤 · 「새」 앞. 줄 링크 안이라 화면 읽기가 제목과 같이 읽는다
    expect([...rows[0].querySelector('.sg-notes-top').children].map((el) => el.className || el.tagName)).toEqual([
      'STRONG',
      'src-tag src-tag--sales',
      'sg-notes-new',
    ]);
    expect(rows[0].querySelector('a.sg-notes-row .src-tag')).not.toBeNull();
    expect(rows[1].querySelector('a.sg-notes-row').textContent).toContain('새 상담 <배정>연출컷 상담');
  });

  test('옛 셸(출처 도우미 없음)이면 태그 없이 예전 그대로 그린다', async () => {
    setup({ list: { ready: true, unread: 1, items: [{ ...ITEMS[0], source: 'sales' }] }, sourceTag: false });
    await settle();
    click(bell());
    await settle();
    expect(document.querySelector('.sg-notes .src-tag')).toBeNull();
    expect(document.querySelector('.sg-notes strong').textContent).toBe('새 제작 의뢰');
  });

  test('열면 안 읽은 줄을 읽음으로 적고 종의 수가 0 — 그림의 「새」는 열린 동안 그대로', async () => {
    const calls = setup();
    await settle();
    click(bell());
    await settle();
    const post = calls.fetch.find((f) => f.method === 'POST');
    expect(post.url).toBe(WORK + '/me/notifications/read');
    expect(post.body).toEqual({ ids: [id(1), id(3)] });
    expect(bell().querySelector('.sg-bell-badge')).toBeNull();
    expect(document.querySelectorAll('.sg-notes-new')).toHaveLength(2);
  });

  test('읽음 칸 전(ready false)이면 읽음을 적지 않는다 · 비었으면 안내 한 줄', async () => {
    const calls = setup({ list: { ready: false, unread: 0, items: [] } });
    await settle();
    click(bell());
    await settle();
    expect(calls.fetch.some((f) => f.method === 'POST')).toBe(false);
    expect(document.querySelector('.sg-notes-empty').textContent).toBe(
      '최근 30일 동안 받은 알림이 없습니다.'
    );
  });

  test('줄을 누르면 시트를 닫은 뒤 그 화면으로', async () => {
    const calls = setup();
    await settle();
    click(bell());
    await settle();
    const a = document.querySelector('.sg-notes a');
    const ev = new window.MouseEvent('click', { bubbles: true, cancelable: true });
    a.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    await settle();
    expect(calls.closed).toBe(1);
  });

  test('주소 거르기 — /segan/ 안만', () => {
    setup();
    const N = window.SeganNotify;
    expect(N.safeUrl('/segan/me.html#p-make')).toBe('/segan/me.html#p-make');
    for (const bad of [
      'https://x.example/',
      '//x.example/segan/',
      '/segan//x',
      'javascript:alert(1)',
      '/segan/"x',
      null,
      3,
    ])
      expect(N.safeUrl(bad)).toBeNull();
  });
});

describe('「알림 꺼짐」 띠', () => {
  test('알림을 받는 사람인데 기기 0 — 종에 점, 알림함 맨 위, 마이페이지 TODAY WORK 앞에 「켜기」(me.html#notify)', async () => {
    setup({
      status: { eligible: true, devices: 0 },
      list: { ready: true, unread: 0, items: [] },
      inbox: true,
    });
    await settle();
    expect(bell().querySelector('.sg-bell-off')).not.toBeNull();
    expect(bell().getAttribute('aria-label')).toBe('알림 — 이 계정은 알림이 꺼져 있습니다');
    const band = document.getElementById('sgNotifyOff');
    expect(band.nextElementSibling.id).toBe('meInbox');
    expect(band.textContent).toContain('이 계정은 알림이 꺼져 있습니다');
    expect(band.querySelector('a').getAttribute('href')).toBe('me.html#notify');
    click(bell());
    await settle();
    expect(document.querySelector('.test-sheet .sg-notify-off a').getAttribute('href')).toBe(
      'me.html#notify'
    );
  });

  test('기기가 있거나 · 알림을 받는 사람이 아니면(고객) 띠가 없다', async () => {
    for (const status of [
      { eligible: true, devices: 2 },
      { eligible: false, devices: 0 },
    ]) {
      setup({ status, inbox: true });
      await settle();
      expect(document.getElementById('sgNotifyOff')).toBeNull();
      expect(bell().querySelector('.sg-bell-off')).toBeNull();
    }
  });
});

describe('싣기', () => {
  test('셸이 로그인한 화면에서 셸의 ?v= 로 늦게 싣고, 서비스 워커가 미리 담는다', () => {
    const shell = read('segan/shell.js');
    expect(shell).toContain(
      String.raw`SHELL_SRC.replace(/shell\.js(\?[^#]*)?$/, 'notifications.js$1')`
    );
    expect(shell).toMatch(/if \(r && r\.session\) \{\s+loadConsent\(\);\s+loadNotify\(\);/);
    expect(read('segan/sw.js')).toContain("versioned(SCOPE + 'notifications.js')");
  });
});
