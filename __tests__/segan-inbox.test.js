/**
 * 새로 생긴 일 (segan/inbox.js) — 프로젝트 관리 대시보드 맨 위의 할 일 표 · 소식.
 * 2026-11-21 대표님 「새롭게 발생 된 일을 표로 만들어서 제일 위에 표시 해주고 그다음에 달력을 표시」 · 「할 일 + 소식」.
 *
 * 고정하는 것
 *   1) 자리 — #meDash 안, 대시보드 칸(#meDashBody) 앞 · 업무 달력보다 위. 처음엔 감춘다. 서비스 워커가 담는다
 *   2) 할 일 = 서버 묶음(기한이 이른 것부터 — 서버 차례 그대로) + 프로젝트마다의 다음 할 일
 *      (남을 기다리는 일 · 내 직책으로 못 하는 일 · 묶음이 이미 센 일은 뺀다, 오래 머문 것부터, 20줄까지)
 *   3) 소식 — 새 것부터, 지난번에 본 뒤 생긴 것은 「새」(이 기기가 기억한다)
 *   4) 서버 길을 못 읽으면 프로젝트마다의 할 일만, 그릴 것이 없으면 칸을 감춘다. 볼 사람이 아니면 묻지 않는다
 *   5) 서버에 쓰는 것은 「어디까지 봤나」 하나뿐 (POST /company/inbox/seen — 계정마다 읽음, 2026-11-21 뒤 공정 1차).
 *      단추는 프로젝트 칸의 것을 그대로 쓴다 (nextOf · runNext · openStatus)
 *   6) 「누가」 — 구성원 이름 · 고객. 보류한 프로젝트는 다시 볼 날이 됐을 때만 할 일 표에
 * 시험 데이터는 모두 가짜다.
 */
const fs = require('fs');
const path = require('path');

const read = (f) =>
  fs
    .readFileSync(path.join(__dirname, '..', f), 'utf8')
    .split('\r\n')
    .join('\n');
/** 셸의 출처 태그 도우미 — shell.js 의 그 함수 그대로 (셸을 통째로 올리지 않고 그 두 덩이만 읽는다) */
const SOURCE_TAG = (() => {
  const shell = read('segan/shell.js');
  const label = /\n {2}var SOURCE_LABEL = [^;]+;/.exec(shell)[0];
  const fn = /\n {2}function sourceTag\(source\) \{[\s\S]*?\n {2}\}/.exec(shell)[0];
  return new Function(label + fn + '\nreturn sourceTag;')();
})();
const WORK = 'https://workflow.test';
const NOW = Date.parse('2026-11-21T01:00:00Z'); // 한국 시간 11-21 10:00
const CO = 'c0000000-0000-4000-8000-000000000001';
const P = (n) => `22222222-2222-4222-8222-${String(n).padStart(12, '0')}`;
const ago = (days, hours = 0) => new Date(NOW - days * 86400000 - hours * 3600000).toISOString();
const ok = (data) => ({ ok: true, status: 200, body: { success: true, data } });
const fail = (status) => ({ ok: false, status, body: { success: false, code: 'x', message: 'x' } });

const ME = {
  company: { id: CO, name: '예시 팩토리', plan: 'agent', role: 'owner', status: 'active' },
};
const next = (key, label, go, extra = {}) => ({
  key,
  label,
  go,
  wait: false,
  since: null,
  allowed: true,
  ...extra,
});
const project = (n, title, nx, extra = {}) => ({
  id: P(n),
  title,
  status: 'active',
  step: 'consult',
  next: nx,
  ...extra,
});

const DATA = () => ({
  role: 'owner',
  todo: [
    {
      kind: 'offer',
      label: '제작 의뢰 답하기',
      count: 1,
      go: 'p-make',
      due: new Date(NOW + 16 * 3600000).toISOString(),
    },
    {
      kind: 'consult',
      label: '새 상담 받기',
      count: 2,
      go: 'p-consult',
      due: new Date(NOW + 40 * 60000).toISOString(),
    },
    { kind: 'approval', label: '수주 요청 승인 · 반려', count: 1, go: 'p-contract' },
    { kind: 'due', label: '받을 돈 확인', count: 3, go: 'p-collect', late: 2, total: 1500000 },
  ],
  news: [
    {
      kind: 'quote_approved',
      at: ago(0, 1),
      label: '고객이 견적을 승인했습니다',
      go: 'p-quote',
      project: { id: P(1), title: '예시 주방' },
    },
    {
      kind: 'consult_assigned',
      at: ago(1, 3),
      label: '새 상담이 배정됐습니다',
      go: 'p-consult',
      project: null,
    },
    {
      kind: 'order_completed',
      at: ago(4),
      label: '설치가 끝났습니다',
      go: 'p-install',
      project: { id: P(2), title: '<b>예시</b> 붙박이장' },
    },
  ],
});

const ITEMS = () => [
  project(
    1,
    '예시 주방',
    next('order', '계약 만들기', 'p-quote', {
      since: ago(0, 1),
      act: { kind: 'order', document_id: 'd-1' },
    })
  ),
  project(
    2,
    '설계 전',
    next('design_start', '설계 시작', `planner?project=${P(2)}`, { since: ago(3) })
  ),
  project(
    3,
    '답 기다림',
    next('customer', '고객 답 기다림', 'p-quote', { wait: true, allowed: false, since: ago(9) })
  ),
  project(
    4,
    '직원은 못 함',
    next('deposit', '계약금 입금 적기', 'order:o-4', { allowed: false, since: ago(8) })
  ),
  project(5, '승인 요청', next('approve', '요청 승인 · 반려', 'order:o-5', { since: ago(7) })), // 묶음(approval)이 이미 센다
  project(6, '끝난 것', next('deposit', '계약금 입금 적기', 'order:o-6'), { status: 'closed' }),
  project(7, '할 일 없음', null),
  project(8, '때 모름', next('produce', '생산 시작', 'order:o-8')),
];

/** 화면을 띄운다 — #meInbox 하나, 프로젝트 칸은 흉내 */
async function load(options = {}) {
  const opts = {
    me: ME,
    inbox: () => ok(DATA()),
    sched: () => fail(403), // 달력 일정 — 따로 주지 않으면 못 읽는다 (할 일만)
    items: ITEMS(),
    canSee: true,
    sourceTag: SOURCE_TAG, // false 면 옛 셸(도우미 없음)
    session: { access_token: 'tok-1' },
    ...options,
  };
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
  document.body.innerHTML =
    '<section id="meDash"><div class="ib" id="meInbox" hidden></div></section>';
  delete window.SeganInbox;
  delete window.SeganCalendar;
  delete window.SeganProjectSheet;
  if (opts.range === undefined) localStorage.removeItem('segan.inbox.range');
  else localStorage.setItem('segan.inbox.range', opts.range);
  if (opts.sheet) window.SeganProjectSheet = opts.sheet;
  window.DADAM_CONFIG = { workflowApi: { url: opts.work === undefined ? WORK + '/' : opts.work } };
  const calls = [];
  window.fetch = jest.fn(async (url, init = {}) => {
    calls.push({
      url,
      method: init.method || 'GET',
      auth: (init.headers || {}).Authorization,
      cache: init.cache,
    });
    if ((init.method || 'GET') === 'POST') {
      calls[calls.length - 1].body = JSON.parse(init.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({ success: true, data: { seen_at: calls[calls.length - 1].body.at } }),
      };
    }
    const r = await (String(url).includes('/company/schedules') ? opts.sched(url) : opts.inbox(url));
    if (r instanceof Error) throw r;
    return { ok: r.ok, status: r.status, json: async () => r.body };
  });
  const runNext = jest.fn();
  window.SeganPartnerProjects = {
    canSee: () => opts.canSee,
    state: { data: opts.items ? { items: opts.items } : null },
    // 프로젝트 줄과 같은 단추 — 여기서는 글만 본다
    nextOf: (p) => ({
      act: `<button type="button" class="mk-btn mk-btn--solid" data-act="next-sheet" data-id="${p.id}">${p.next.label}</button>`,
    }),
    runNext,
  };
  window.SeganShell = { applyLinkTarget: jest.fn() };
  if (opts.sourceTag) window.SeganShell.sourceTag = opts.sourceTag;
  if (opts.calendar !== false) (0, eval)(read('segan/calendar.js')); // 일정 줄의 색 · 열기 · 작업 배정은 달력의 것
  (0, eval)(read('segan/inbox.js'));
  await window.SeganInbox.load(
    { auth: { getSession: async () => ({ data: { session: opts.session } }) } },
    opts.session,
    opts.me
  );
  return { calls, runNext };
}

const box = () => document.getElementById('meInbox');
const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : null);
const rows = () =>
  [...box().querySelectorAll('.ib-table tbody tr:not(.ib-day)')].map((tr) =>
    [...tr.children].map(text)
  );
// 머리줄과 줄을 차례대로 — 머리줄은 ['# 이름'], 줄은 첫 칸(할 일)
const outline = () =>
  [...box().querySelectorAll('.ib-table tbody tr')].map((tr) =>
    tr.classList.contains('ib-day') ? '# ' + text(tr) : text(tr.children[0])
  );
const tabs = () => [...box().querySelectorAll('[data-act="range"]')].map(text);
const pick = async (range) => {
  box().querySelector(`[data-range="${range}"]`).click();
};
const news = () => [...box().querySelectorAll('.ib-news li')].map((li) => text(li));

afterEach(() => {
  jest.restoreAllMocks();
  localStorage.clear();
});

describe('자리 · 이름', () => {
  test('me.html — 대시보드(#meDash) 안, 대시보드 칸 앞 · 업무 달력보다 위, 처음엔 감춘다 · me.js 앞에 읽는다 · 서비스 워커가 담는다', () => {
    const html = read('segan/me.html');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const el = doc.getElementById('meInbox');
    expect(el).not.toBeNull();
    expect(el.hasAttribute('hidden')).toBe(true);
    expect(el.closest('section').id).toBe('meDash');
    expect(el.previousElementSibling.id).toBe('meCalendar'); // 2026-11-23 달력이 맨 위
    expect(el.nextElementSibling.id).toBe('meDashBody');
    expect(el.nextElementSibling.nextElementSibling.id).toBe('meNumbers');
    const at = (name) => html.indexOf('src="' + name);
    expect(at('inbox.js')).toBeGreaterThan(-1);
    expect(at('inbox.js')).toBeLessThan(at('me.js'));
    expect(read('segan/sw.js')).toContain("versioned(SCOPE + 'inbox.js')");
  });

  test('me.js — TODAY WORK 대시보드에서만 보이고(me-off), 업체 칸을 읽은 뒤 채우고, 목록이 바뀌면 다시 그린다', () => {
    const me = read('segan/me.js');
    expect(me).toContain("off('meInbox', !today);");
    // 2026-11-23 하위 줄 없앰 — 메뉴는 두 칸 가운데 하나라도 열렸을 때 (달력 → 새로 생긴 일)
    expect(me).toContain("var MENU_PARTS = { today: ['meCalendar', 'meInbox'] };");
    expect(me).not.toContain("'today-inbox'");
    expect(read('segan/me.html')).not.toContain('data-me-item="today-inbox"');
    // 먼저 읽는 차례에 든다 — TODAY WORK 가 첫 화면이다 (2026-12-08 두 차례로 나눠 읽기)
    expect(me).toMatch(/var first = \[[\s\S]*?\[Inbox\],[\s\S]*?\];\s+\/\/ 나중/);
    expect(me).toMatch(/window\.SeganInbox\.render\(\);/);
  });

  test('서버에 쓰는 것은 본 때 하나뿐(/company/inbox/seen) — 확인 창도 띄우지 않는다', () => {
    const code = read('segan/inbox.js')
      .split('\n')
      .filter((line) => !line.trim().startsWith('//') && !line.trim().startsWith('*'))
      .join('\n');
    expect(code.match(/method:/g)).toHaveLength(1);
    expect(code).toMatch(/I\.base \+ '\/company\/inbox\/seen', \{\s*method: 'POST',/);
    expect(code).not.toMatch(/\b(confirm|alert|prompt)\(/);
    expect(code).not.toMatch(/sessionStorage|indexedDB/);
  });
});

describe('글 (순수)', () => {
  test('dueText · sinceText · whenText', async () => {
    await load();
    const I = window.SeganInbox;
    expect(I.dueText(new Date(NOW + 19 * 3600000 + 5 * 60000).toISOString(), NOW)).toBe(
      '19시간 남음'
    );
    expect(I.dueText(new Date(NOW + 40 * 60000).toISOString(), NOW)).toBe('40분 남음');
    expect(I.dueText(new Date(NOW - 1000).toISOString(), NOW)).toBe('기한 지남');
    expect(I.dueText('', NOW)).toBe('');
    expect(I.sinceText(ago(0, 5), NOW)).toBe('오늘');
    expect(I.sinceText(ago(3, 1), NOW)).toBe('3일째');
    expect(I.sinceText(null, NOW)).toBe('');
    // 한국 시간 — NOW 는 11-21 10:00
    expect(I.whenText('2026-11-21T00:12:00Z', NOW)).toBe('오늘 09:12');
    expect(I.whenText('2026-11-20T08:40:00Z', NOW)).toBe('어제 17:40');
    expect(I.whenText('2026-11-19T02:00:00Z', NOW)).toBe('11.19');
    expect(I.whenText('x', NOW)).toBe('');
  });

  test('projectTodos — 남을 기다리는 일 · 못 하는 일 · 묶음이 센 일 · 끝난 프로젝트는 빼고, 오래 머문 것부터 (때 모르는 것은 뒤)', async () => {
    await load();
    const pick = (covered) => window.SeganInbox.projectTodos(ITEMS(), covered).map((p) => p.title);
    expect(pick({ approval: true })).toEqual(['설계 전', '예시 주방', '때 모름']);
    // 묶음에 없으면 줄마다 적는다
    expect(pick({})).toEqual(['승인 요청', '설계 전', '예시 주방', '때 모름']);
    expect(window.SeganInbox.projectTodos(null, {})).toEqual([]);
  });

  test('todoOf · newsOf — 아는 칸만, 이상한 줄은 버린다 (금액은 옮기지 않는다)', async () => {
    await load();
    const I = window.SeganInbox;
    expect(
      I.todoOf({
        todo: [
          {
            kind: 'due',
            label: '받을 돈 확인',
            count: 3,
            go: 'p-collect',
            late: 2,
            total: 1500000,
          },
          { kind: 'x' },
          null,
          { kind: 'a', label: 'b', count: 0 },
        ],
      })
    ).toEqual([
      { kind: 'due', label: '받을 돈 확인', count: 3, go: 'p-collect', due: '', late: 2 },
    ]);
    expect(
      I.todoOf({ todo: [{ kind: 'a', label: 'b', count: 1, go: 'javascript:alert(1)' }] })[0].go
    ).toBe('');
    expect(
      I.newsOf({
        news: [{ label: 'x', at: 't', go: '../x', project: { title: 7 } }, { label: '' }, 3],
      })
    ).toEqual([{ kind: '', at: 't', label: 'x', go: '', project: '', who: '', source: '' }]);
    // 출처는 글자일 때만 옮긴다 (태그로 그릴 값인지는 SeganShell.sourceTag 가 가린다)
    expect(
      I.newsOf({
        news: [
          { label: 'a', at: 't', source: 'render' },
          { label: 'b', at: 't', source: 7 },
          { label: 'c', at: 't', source: null },
        ],
      }).map((n) => n.source)
    ).toEqual(['render', '', '']);
    expect(I.todoOf(null)).toEqual([]);
  });
});

describe('화면', () => {
  test('한 목록 — 「지금 할 일」(기한 없는 묶음 · 지난 것 · 프로젝트마다) 다음에 날마다(기한 남은 묶음은 그 기한 날). 오늘이 처음 칸', async () => {
    const { calls } = await load();
    expect(calls.filter((c) => c.url === WORK + '/company/inbox')).toEqual([
      { url: WORK + '/company/inbox', method: 'GET', auth: 'Bearer tok-1', cache: 'no-store' },
    ]);
    expect(box().hidden).toBe(false);
    expect(text(box().querySelector('#meInboxTitle'))).toBe('새로 생긴 일');
    // 지금 11-21(토) 10:00 — 「제작 의뢰 답하기」 기한은 내일(11-22) 02:00 이라 오늘 칸에는 없다
    expect(tabs()).toEqual(['오늘 6', '주간 7', '월간 7']);
    expect(box().querySelector('[data-range="day"]').getAttribute('aria-pressed')).toBe('true');
    expect(outline()).toEqual([
      '# 지금 할 일',
      '수주 요청 승인 · 반려',
      '받을 돈 확인',
      '설계 시작',
      '계약 만들기',
      '생산 시작',
      '# 11월 21일 (토) · 오늘',
      '새 상담 받기',
    ]);
    expect(rows()).toEqual([
      ['수주 요청 승인 · 반려', '1건', '', '열기'],
      ['받을 돈 확인', '3건', '지난 것 2건', '열기'],
      ['설계 시작', '설계 전', '3일째', '설계 시작'],
      ['계약 만들기', '예시 주방', '오늘', '계약 만들기'],
      ['생산 시작', '때 모름', '', '생산 시작'],
      ['새 상담 받기', '2건', '40분 남음', '열기'],
    ]);
    await pick('week');
    expect(outline().slice(-2)).toEqual(['# 11월 22일 (일)', '제작 의뢰 답하기']);
    expect(rows().slice(-1)).toEqual([['제작 의뢰 답하기', '1건', '16시간 남음', '열기']]);
    const open = box().querySelector('[data-ib-todo="consult"] a');
    expect([open.getAttribute('href'), open.getAttribute('data-me-go')]).toEqual([
      '#p-consult',
      'p-consult',
    ]);
    // 금액은 그리지 않는다
    expect(box().textContent).not.toContain('1500000');
    expect(box().textContent).not.toContain('1,500,000');
  });

  test('프로젝트 줄의 단추를 그대로 쓴다 — 누르면 프로젝트 칸이 한다 (runNext)', async () => {
    const { runNext, calls } = await load();
    box()
      .querySelector(`[data-ib-project="${P(2)}"] [data-act="next-sheet"]`)
      .click();
    expect(runNext).toHaveBeenCalledWith('next-sheet', P(2), expect.any(String), expect.any(String), expect.any(String), expect.any(String));
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([]); // 이 파일은 서버에 쓰지 않는다
  });

  test('다음 할 일 4차 — 수주 창의 칸(data-focus)은 runNext 에 넘기고, 「작업 배정」은 openWork · 못 열면 수주 창', async () => {
    const { runNext } = await load();
    const PP = window.SeganPartnerProjects;
    box().insertAdjacentHTML(
      'beforeend',
      '<div id="probe4"><button type="button" data-act="next-sheet" data-id="ord-1" data-focus="report">완료 보고</button>' +
        '<button type="button" data-act="work" data-for="p-1" data-project="p-1" data-id="ord-2">작업 배정</button></div>'
    );
    const [report, work] = [...box().querySelectorAll('#probe4 button')];
    report.click();
    expect(runNext).toHaveBeenLastCalledWith('next-sheet', 'ord-1', 'report', expect.any(String), expect.any(String), expect.any(String));
    PP.openWork = jest.fn(() => true);
    runNext.mockClear();
    work.click();
    expect(PP.openWork).toHaveBeenCalledWith('p-1');
    expect(runNext).not.toHaveBeenCalled();
    PP.openWork = jest.fn(() => false);
    box().querySelector('#probe4 [data-act="work"]').click();
    expect(runNext).toHaveBeenLastCalledWith('next-sheet', 'ord-2');
  });

  test('프로젝트 이름 — 프로젝트 한 건 창이 있으면 누르는 단추, 누르면 그 창 (없으면 글자만)', async () => {
    await load();
    expect(box().querySelector('[data-act="project"]')).toBeNull();
    const sheet = { canOpen: () => true, open: jest.fn() };
    const { runNext } = await load({ sheet });
    const name = box().querySelector(`[data-ib-project="${P(2)}"] [data-act="project"]`);
    expect([name.tagName, name.getAttribute('type'), name.textContent]).toEqual([
      'BUTTON',
      'button',
      '설계 전',
    ]);
    name.click();
    expect(sheet.open).toHaveBeenCalledWith(P(2));
    expect(runNext).not.toHaveBeenCalled();
    // 표의 글은 그대로다
    expect(rows()[2]).toEqual(['설계 시작', '설계 전', '3일째', '설계 시작']);
    await load({ sheet: { canOpen: () => false, open: jest.fn() } });
    expect(box().querySelector('[data-act="project"]')).toBeNull();
  });

  test('소식 — 새 것부터, 프로젝트 이름은 글자 그대로. 지난번에 본 뒤 생긴 것만 「새」 (이 기기가 기억한다)', async () => {
    await load();
    expect(news()).toEqual([
      '오늘 09:00 고객이 견적을 승인했습니다 · 예시 주방',
      '어제 07:00 새 상담이 배정됐습니다',
      '11.17 설치가 끝났습니다 · <b>예시</b> 붙박이장',
    ]);
    expect(box().querySelector('.ib-news b')).toBeNull();
    expect(box().querySelector('.ib-new')).toBeNull(); // 처음 연 기기 — 「새」 없음
    const link = box().querySelector('.ib-news a');
    expect([link.getAttribute('href'), link.getAttribute('data-me-go')]).toEqual([
      '#p-quote',
      'p-quote',
    ]);
    // 본 때를 적어 둔다 → 다음에 열면 그 뒤에 생긴 것만 「새」
    // 서버가 본 때를 주지 않았다(DB 0078 전 · 옛 서버) — 이 기기가 기억한다. 사람마다 따로 (열쇠에 사람 id)
    expect(localStorage.getItem('segan.inbox.seen.' + CO + '.me')).toBe(ago(0, 1));
    const later = DATA();
    later.news.unshift({
      kind: 'as_requested',
      at: new Date(NOW + 60000).toISOString(),
      label: 'A/S 가 접수됐습니다',
      go: 'p-as',
      project: null,
    });
    await load({ inbox: () => ok(later) });
    expect(
      [...box().querySelectorAll('.ib-news li')].map((li) => !!li.querySelector('.ib-new'))
    ).toEqual([true, false, false, false]);
    expect(text(box().querySelector('.ib-news li'))).toContain('새');
  });

  test('소식의 출처 태그 — 서버 source 가 있는 줄만: 연출컷 상담 · 영업 의뢰. 글 뒤 · 「새」 앞 (2026-12-07 대표님, SeganShell.sourceTag)', async () => {
    const data = DATA();
    data.news[0].source = 'sales'; // 프로젝트가 있는 줄 — 그 프로젝트의 출처
    data.news[1].source = 'render'; // 프로젝트가 없는 줄 — 새 상담
    data.news.push({
      kind: 'x',
      at: ago(5),
      label: '모르는 출처',
      go: 'p-make',
      project: null,
      source: 'phone',
    });
    await load({ inbox: () => ok(data) });
    const lis = [...box().querySelectorAll('.ib-news li')];
    expect(
      lis.map((li) => {
        const t = li.querySelector('.src-tag');
        return t ? [t.getAttribute('data-source'), t.textContent] : null;
      })
    ).toEqual([['sales', '영업 의뢰'], ['render', '연출컷 상담'], null, null]);
    expect(news().slice(0, 3)).toEqual([
      '오늘 09:00 고객이 견적을 승인했습니다 · 예시 주방 영업 의뢰',
      '어제 07:00 새 상담이 배정됐습니다 연출컷 상담',
      '11.17 설치가 끝났습니다 · <b>예시</b> 붙박이장',
    ]);
    // 자리 — 소식 글(.ib-what) 안, 링크 밖(뒤)
    const tag = lis[0].querySelector('.src-tag');
    expect(tag.parentElement.className).toBe('ib-what');
    expect(tag.previousElementSibling.tagName).toBe('A');
    expect(lis[0].querySelector('a .src-tag')).toBeNull();
    // 「새」와 같이 — 태그가 먼저
    const later = DATA();
    later.news.unshift({
      kind: 'production_offered',
      at: new Date(NOW + 60000).toISOString(),
      label: '새 제작 의뢰가 왔습니다',
      go: 'p-make',
      project: null,
      source: 'sales',
    });
    await load({ inbox: () => ok(later) });
    const first = box().querySelector('.ib-news li');
    expect([...first.querySelectorAll('.ib-what > span')].map((s) => s.className)).toEqual([
      'src-tag src-tag--sales',
      'ib-new',
    ]);
    expect(text(first)).toBe('오늘 10:01 새 제작 의뢰가 왔습니다 영업 의뢰 새');
  });

  test('옛 셸(출처 도우미 없음)이면 태그 없이 예전 그대로 그린다', async () => {
    const data = DATA();
    data.news[0].source = 'sales';
    await load({ inbox: () => ok(data), sourceTag: false });
    expect(box().querySelector('.src-tag')).toBeNull();
    expect(news()[0]).toBe('오늘 09:00 고객이 견적을 승인했습니다 · 예시 주방');
  });

  test('다시 그리기 — 프로젝트 목록이 바뀌면 할 일 표가 따라온다 (글이 같으면 그대로 둔다)', async () => {
    await load();
    const before = box().firstElementChild;
    window.SeganInbox.render();
    expect(box().firstElementChild).toBe(before); // 글이 같다 — 다시 그리지 않았다
    window.SeganPartnerProjects.state.data.items = [ITEMS()[1]];
    window.SeganInbox.render();
    expect(rows().slice(2, 3)).toEqual([['설계 시작', '설계 전', '3일째', '설계 시작']]);
    expect(tabs()[0]).toBe('오늘 4');
  });

  test('프로젝트마다의 할 일은 20줄까지 — 넘으면 몇 건이 더 있는지 알린다', async () => {
    const many = [];
    for (let i = 1; i <= 23; i++)
      many.push(
        project(
          i,
          '프로젝트 ' + i,
          next('design_start', '설계 시작', `planner?project=${P(i)}`, { since: ago(i) })
        )
      );
    await load({ items: many, inbox: () => ok({ role: 'owner', todo: [], news: [] }) });
    expect(rows()).toHaveLength(20);
    expect(rows()[0][1]).toBe('프로젝트 23'); // 가장 오래 머문 것부터
    expect(text(box().querySelector('.mk-note'))).toBe('3건 더 — 프로젝트 관리 목록에서');
    expect(tabs()[0]).toBe('오늘 20');
  });

  test('할 일도 소식도 없으면 — 안내 글', async () => {
    await load({ items: [], inbox: () => ok({ role: 'staff', todo: [], news: [] }) });
    expect(box().hidden).toBe(false);
    expect(text(box().querySelector('[data-ib="none"]'))).toBe('오늘 할 일이 없습니다.');
    await pick('week');
    expect(text(box().querySelector('[data-ib="none"]'))).toBe('이번 주 할 일이 없습니다.');
    expect(text(box().querySelector('[data-ib="no-news"]'))).toBe(
      '최근 14일 동안 새로 생긴 일이 없습니다.'
    );
  });
});

describe('계정마다 읽음 · 누가 · 보류 다시 볼 날 (2026-11-21 뒤 공정 1차)', () => {
  test('서버가 본 때를 주면 그것이 「새」의 기준이다 — 가장 새 소식의 때를 한 번만 서버에 보내고, 기기에는 적지 않는다', async () => {
    const data = { ...DATA(), seen_at: ago(1) }; // 어제 봤다
    const { calls } = await load({
      inbox: () => ok(data),
      session: { access_token: 'tok-1', user: { id: 'user-1' } },
    });
    // 어제 뒤에 생긴 한 줄만 「새」
    expect(
      [...box().querySelectorAll('.ib-news li')].map((li) => !!li.querySelector('.ib-new'))
    ).toEqual([true, false, false]);
    await new Promise((r) => setTimeout(r, 0));
    const posts = calls.filter((c) => c.method === 'POST');
    expect(posts).toEqual([
      {
        url: WORK + '/company/inbox/seen',
        method: 'POST',
        auth: 'Bearer tok-1',
        cache: 'no-store',
        body: { at: ago(0, 1) },
      },
    ]);
    // 다시 그려도 같은 값은 다시 보내지 않는다
    window.SeganInbox.render();
    window.SeganPartnerProjects.state.data.items = [];
    window.SeganInbox.render();
    await new Promise((r) => setTimeout(r, 0));
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
    expect(Object.keys(localStorage).filter((k) => k.startsWith('segan.inbox.seen'))).toEqual([]);
  });

  test('처음 보는 계정(seen_at null) — 「새」 없이 그리고 본 때를 보낸다. 이미 다 본 계정은 보내지 않는다', async () => {
    let { calls } = await load({ inbox: () => ok({ ...DATA(), seen_at: null }) });
    expect(box().querySelector('.ib-new')).toBeNull();
    await new Promise((r) => setTimeout(r, 0));
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.body)).toEqual([
      { at: ago(0, 1) },
    ]);
    ({ calls } = await load({ inbox: () => ok({ ...DATA(), seen_at: ago(0, 1) }) }));
    expect(box().querySelector('.ib-new')).toBeNull();
    await new Promise((r) => setTimeout(r, 0));
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  test('한 기기 두 계정 — 기기가 기억할 때도 「새」 기준이 섞이지 않는다 (열쇠에 사람 id)', async () => {
    await load({ session: { access_token: 't', user: { id: 'user-a' } } });
    expect(localStorage.getItem('segan.inbox.seen.' + CO + '.user-a')).toBe(ago(0, 1));
    expect(localStorage.getItem('segan.inbox.seen.' + CO + '.user-b')).toBeNull();
  });

  test('소식 — 줄 끝에 누가: 구성원 이름 · 이름 모르면 「구성원」 · 「고객」 (모르면 붙이지 않는다)', async () => {
    const data = DATA();
    data.news[0].who = { kind: 'customer', name: null };
    data.news[1].who = { kind: 'member', name: '박실장' };
    data.news[2].who = { kind: 'member', name: null };
    await load({ inbox: () => ok(data) });
    expect(news()).toEqual([
      '오늘 09:00 고객이 견적을 승인했습니다 · 예시 주방 · 고객',
      '어제 07:00 새 상담이 배정됐습니다 · 박실장',
      '11.17 설치가 끝났습니다 · <b>예시</b> 붙박이장 · 구성원',
    ]);
    const I = window.SeganInbox;
    expect([I.whoText({ kind: 'admin' }), I.whoText({ kind: 'system' }), I.whoText(null)]).toEqual([
      '본사',
      '',
      '',
    ]);
  });

  test('보류한 프로젝트 — 다시 볼 날이 됐을 때만 할 일 표에. 단추는 프로젝트 목록의 그 줄 칸을 연다 (openStatus)', async () => {
    const items = [
      project(
        1,
        '보류 · 날이 됨',
        next('hold_due', '보류 — 다시 볼 날입니다', 'sheet', { since: ago(2) }),
        { status: 'on_hold' }
      ),
      project(2, '보류 · 아직', null, { status: 'on_hold' }),
      project(3, '그만둠', next('hold_due', '보류 — 다시 볼 날입니다', 'sheet'), {
        status: 'cancelled',
      }),
    ];
    expect(window.SeganInbox ? true : true).toBe(true);
    const { runNext } = await load({
      items,
      inbox: () => ok({ role: 'owner', todo: [], news: [] }),
    });
    const openStatus = jest.fn();
    window.SeganPartnerProjects.openStatus = openStatus;
    window.SeganPartnerProjects.nextOf = (p) => ({
      act:
        '<button type="button" class="mk-btn mk-btn--solid" data-act="status" data-for="' +
        p.id +
        '">' +
        p.next.label +
        '</button>',
    });
    window.SeganInbox.state.html = null;
    window.SeganInbox.render();
    expect(rows()).toEqual([
      ['보류 — 다시 볼 날입니다', '보류 · 날이 됨', '2일째', '보류 — 다시 볼 날입니다'],
    ]);
    box().querySelector('[data-act="status"]').click();
    expect(openStatus).toHaveBeenCalledWith(P(1));
    expect(runNext).not.toHaveBeenCalled();
  });
});

describe('실측 (2026-11-21 뒤 공정 2차)', () => {
  test('할 일 표의 실측 단추 — 「실측 일정 잡기」는 프로젝트 목록의 그 줄 실측 칸을 열고(openVisit), 「실측 완료 처리」는 그 자리에서 끝낸다(runNext). 실측 예정(기다림)은 표에 없다', async () => {
    const items = [
      project(1, '실측 전', next('measure_plan', '실측 일정 잡기', 'visit', { since: ago(3) })),
      project(2, '실측 날', next('measure_done', '실측 완료 처리', 'visit', { since: ago(1), act: { kind: 'visit_done' } })),
      project(3, '실측 예정', next('measure_wait', '실측 예정', 'visit', { wait: true, allowed: false })),
      project(4, '남의 실측', next('measure_plan', '실측 일정 잡기', 'visit', { allowed: false })),
    ];
    const { runNext } = await load({ items, inbox: () => ok({ role: 'owner', todo: [], news: [] }) });
    const openVisit = jest.fn();
    window.SeganPartnerProjects.openVisit = openVisit;
    window.SeganPartnerProjects.nextOf = (p) => ({
      act:
        '<button type="button" class="mk-btn mk-btn--solid" data-act="' +
        (p.next.act ? 'next-visit-done' : 'visit') +
        '" data-for="' +
        p.id +
        '">' +
        p.next.label +
        '</button>',
    });
    window.SeganInbox.state.html = null;
    window.SeganInbox.render();
    expect(rows().map((r) => [r[0], r[1]])).toEqual([
      ['실측 일정 잡기', '실측 전'],
      ['실측 완료 처리', '실측 날'],
    ]);
    box().querySelector('[data-act="visit"]').click();
    expect(openVisit).toHaveBeenCalledWith(P(1));
    expect(runNext).not.toHaveBeenCalled();
    box().querySelector('[data-act="next-visit-done"]').click();
    expect(runNext).toHaveBeenCalledWith('next-visit-done', P(2));
  });
});

describe('오늘 · 주간 · 월간 — 할 일 + 달력 일정 한 목록 (2026-11-23 대표님 「추천대로 진행」)', () => {
  const S = (key, extra) => ({ key, id: key, source: 'schedule', status: 'scheduled', ...extra });
  const SCHED = () => [
    S('s1', { kind: 'install', type: 'installation', label: '설치', day: '2026-11-21', time: '14:00', project: { id: P(1), title: '예시 주방' } }),
    { key: 'c1', source: 'consult', id: 'c1', kind: 'sales', label: '상담 희망일', day: '2026-11-21', time: '09:30' },
    { key: 'w1', source: 'work', id: 'w1', kind: 'make', label: '재단', day: '2026-11-22', time: null, status: 'unassigned', project: { id: P(2), title: '설계 전' } },
    S('s3', { kind: 'install', label: '설치', day: '2026-11-25', time: '10:00', status: 'cancelled' }), // 취소 — 뺀다
    S('s4', { kind: 'make', label: '제작 착수', day: '2026-11-28', time: '09:00', status: 'completed' }), // 끝남 — 뺀다
    { key: 'd1', source: 'design_due', id: 'd1', kind: 'design', label: '설계 마감', day: '2026-11-27', time: null, status: 'deposit_paid' },
    S('s6', { kind: 'as', label: 'A/S 방문', day: '2026-11-20', time: '10:00' }), // 어제 — 지난 날은 없다
    S('s7', { kind: 'install', label: '설치', day: '2026-12-01', time: '10:00' }), // 다음 달 — 월간에도 없다
  ];
  const opts = (more = {}) => ({
    items: [],
    inbox: () => ok({ role: 'owner', todo: [], news: [] }),
    sched: () => ok({ can_manage: true, today: '2026-11-21', items: SCHED() }),
    ...more,
  });

  test('일정은 오늘부터 이번 주 · 이번 달 끝 가운데 늦은 날까지 한 번 읽는다 (본인 토큰)', async () => {
    const { calls } = await load(opts());
    expect(calls.filter((c) => String(c.url).includes('/company/schedules'))).toEqual([
      {
        url: WORK + '/company/schedules?from=2026-11-21&to=2026-11-30',
        method: 'GET',
        auth: 'Bearer tok-1',
        cache: 'no-store',
      },
    ]);
  });

  test('기간마다 — 오늘 / 이번 주 일요일까지 / 이번 달 말일까지. 시각 차례 (시각 없는 줄은 그날 맨 아래), 끝남 · 취소 · 지난 날은 없다', async () => {
    await load(opts());
    expect(tabs()).toEqual(['오늘 2', '주간 3', '월간 4']);
    expect(outline()).toEqual(['# 11월 21일 (토) · 오늘', '상담 희망일', '설치']);
    expect(rows()).toEqual([
      ['상담 희망일', '영업', '09:30', ''],
      ['설치', '설치 · 예시 주방 · 예정', '14:00', ''],
    ]);
    // 종류 색은 달력과 같은 네모 (색만으로 가리지 않게 종류 이름도 적는다)
    expect(box().querySelector('[data-ib-sched="s1"] .cal-sw--install')).not.toBeNull();
    await pick('week');
    expect(outline()).toEqual([
      '# 11월 21일 (토) · 오늘',
      '상담 희망일',
      '설치',
      '# 11월 22일 (일)',
      '재단',
    ]);
    await pick('month');
    expect(outline().slice(-2)).toEqual(['# 11월 27일 (금)', '설계 마감']);
    expect(rows().slice(-1)).toEqual([['설계 마감', '설계 · 계약금 입금', '', '']]);
    expect(box().textContent).not.toContain('A/S 방문');
    expect(box().querySelector('[data-ib-sched="s3"], [data-ib-sched="s4"], [data-ib-sched="s7"]')).toBeNull();
  });

  test('할 일과 섞인다 — 「지금 할 일」이 맨 위, 기한 남은 묶음은 그 기한 시각 자리에', async () => {
    await load(opts({ inbox: () => ok(DATA()), items: [ITEMS()[1]] }));
    expect(outline()).toEqual([
      '# 지금 할 일',
      '수주 요청 승인 · 반려',
      '받을 돈 확인',
      '설계 시작',
      '# 11월 21일 (토) · 오늘',
      '상담 희망일', // 09:30
      '새 상담 받기', // 기한 10:40
      '설치', // 14:00
    ]);
    await pick('week');
    // 「제작 의뢰 답하기」 기한 11-22 02:00 — 그날 시각 있는 줄이 먼저, 시각 없는 작업 줄이 뒤
    expect(outline().slice(-3)).toEqual(['# 11월 22일 (일)', '제작 의뢰 답하기', '재단']);
  });

  test('고른 기간은 이 기기가 기억한다 — 처음은 오늘', async () => {
    await load(opts());
    await pick('month');
    expect(localStorage.getItem('segan.inbox.range')).toBe('month');
    await load(opts({ range: 'week' }));
    expect(box().querySelector('[data-range="week"]').getAttribute('aria-pressed')).toBe('true');
    await load(opts({ range: 'year' }));
    expect(box().querySelector('[data-range="day"]').getAttribute('aria-pressed')).toBe('true');
  });

  test('일정 줄의 단추 — 「열기」는 그 하위 화면(달력과 같은 곳), 작업 줄의 「작업 배정」은 프로젝트 목록의 그 칸 (못 열면 글)', async () => {
    window.SeganMe = { defOf: () => ({}), available: () => true };
    try {
      await load(opts());
      const open = box().querySelector('[data-ib-sched="c1"] a');
      expect([open.getAttribute('href'), open.getAttribute('data-me-go')]).toEqual(['#p-consult', 'p-consult']);
      const openWork = jest.fn(() => false);
      window.SeganPartnerProjects.openWork = openWork;
      window.SeganInbox.state.html = null;
      await pick('week');
      const btn = box().querySelector('[data-ib-sched="w1"] [data-act="work"]');
      expect(text(btn)).toBe('작업 배정'); // 대표 · 실장 (직원은 「작업자 보기」)
      btn.click();
      expect(openWork).toHaveBeenCalledWith(P(2));
      expect(text(box().querySelector('[data-ib="msg"]'))).toBe(
        '프로젝트 목록에 이 프로젝트가 없습니다. 끝났거나 보관한 프로젝트일 수 있습니다.'
      );
    } finally {
      delete window.SeganMe;
    }
  });

  test('일정을 못 읽거나 달력 파일이 없으면 할 일만 — 달력 파일이 없으면 묻지도 않는다', async () => {
    await load(opts({ inbox: () => ok(DATA()), items: [], sched: () => fail(403) }));
    expect(box().querySelector('[data-ib-sched]')).toBeNull();
    expect(rows().map((r) => r[0])).toContain('새 상담 받기');
    const { calls } = await load(opts({ calendar: false }));
    expect(calls.some((c) => String(c.url).includes('/company/schedules'))).toBe(false);
    // 일정만 읽혀도(할 일 길이 끊겨도) 칸은 보인다
    await load(opts({ inbox: () => fail(500) }));
    expect(box().hidden).toBe(false);
    expect(rows()).toHaveLength(2);
  });

  test('달력에서 일정을 넣거나 고치면 이 목록도 다시 읽는다 (segan/calendar.js afterWrite · reload)', () => {
    const cal = read('segan/calendar.js');
    expect(cal).toMatch(/sites\.reload\(\);\n\s+inboxAgain\(\);/);
    expect(cal).toMatch(/function reload\(\) \{\n\s+C\.cache = \{\};\n\s+if \(C\.data\) inboxAgain\(\);/);
  });

  test('순수 — rangeEnd · schedulesFrom · groupRows', async () => {
    await load(opts());
    const I = window.SeganInbox;
    expect(['day', 'week', 'month'].map((r) => I.rangeEnd(r, '2026-11-23'))).toEqual([
      '2026-11-23',
      '2026-11-29',
      '2026-11-30',
    ]);
    expect(I.rangeEnd('week', '2026-11-29')).toBe('2026-11-29'); // 일요일이면 그날까지
    expect(I.rangeEnd('month', '2026-02-10')).toBe('2026-02-28');
    expect(I.schedulesFrom(SCHED(), '2026-11-21').map((x) => x.key)).toEqual(['s1', 'c1', 'w1', 'd1', 's7']);
    expect(
      I.groupRows(
        [
          { at: '2026-11-22', time: '' },
          { at: 'now', time: '' },
          { at: '2026-11-21', time: '' },
          { at: '2026-11-21', time: '08:00' },
        ],
        'week',
        '2026-11-21'
      ).map((g) => [g.at, g.rows.map((r) => r.time)])
    ).toEqual([
      ['now', ['']],
      ['2026-11-21', ['08:00', '']],
      ['2026-11-22', ['']],
    ]);
  });
});

describe('안 보이는 때', () => {
  test('서버 길을 못 읽으면(옛 서버 · 오류 · 끊김) — 프로젝트마다의 할 일만 그리고 소식 칸은 없다', async () => {
    for (const inbox of [
      () => fail(404),
      () => fail(500),
      () => new Error('끊김'),
      () => ({ ok: true, status: 200, body: { success: true } }),
    ]) {
      await load({ inbox });
      expect(box().hidden).toBe(false);
      expect(rows().map((r) => r[0])).toEqual([
        '요청 승인 · 반려',
        '설계 시작',
        '계약 만들기',
        '생산 시작',
      ]);
      expect(box().querySelector('.ib-news')).toBeNull();
      expect(box().querySelectorAll('.ib-head')).toHaveLength(1);
    }
  });

  test('서버 길도 못 읽고 할 일도 없으면 칸을 감춘다 (가짜 「없음」을 그리지 않는다)', async () => {
    await load({ inbox: () => fail(500), items: [] });
    expect(box().hidden).toBe(true);
    expect(box().innerHTML).toBe('');
  });

  test('볼 사람이 아니면(고객 · 본사 구성원) · 로그인하지 않았으면 · 워커 주소가 없으면 — 묻지 않고 감춘다', async () => {
    for (const o of [{ canSee: false }, { session: null }, { work: '' }]) {
      const { calls } = await load(o);
      expect(calls).toEqual([]);
      expect(box().hidden).toBe(true);
    }
  });
});
