/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect, afterEach, __dirname, document, window, DOMParser, sessionStorage, jest, setTimeout, Element, Event */
/**
 * segan/customer-confirm.js — 고객 앱 「내 프로젝트」에서 확인서 열기 · 승인 (2026-12-07 대표님 5차 리허설 F17, 워커 src/my-confirmations.js).
 *   1) me.html 자리 · 서비스 워커
 *   2) 확인서 줄 — 제목 · 상태 · 「열기」, 확인서가 없으면 칸이 없다
 *   3) 열기 — POST /me/confirmations/:id → 본문 칸 · 보낸 업체, 401 이면 접근 번호, 410 · 429 글
 *   4) 승인 — 성함 없으면 보내지 않는다, POST /decide { decision: 'approved', signer_name, pin } · 「수정 요청」 단추 없음
 * 시험 데이터는 모두 가짜다.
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
const ORD = '55555555-5555-4555-8555-555555555551';
const A1 = '66666666-6666-4666-8666-666666666661';
const PHOTO_PATH = `${CO}/${ORD}/77777777-7777-4777-8777-777777777777.png`;

const ok = (data, status = 200) => ({ ok: true, status, body: { success: true, data } });
const fail = (status, code, message) => ({
  ok: false,
  status,
  body: { success: false, code, message },
});
const project = (extra = {}) => ({
  id: 'p-1',
  title: '싱크대',
  status: 'active',
  company_name: '다담 공장',
  created_at: '2026-10-01T00:00:00Z',
  stage: 'installed',
  order: null,
  payments: [],
  install_at: null,
  ...extra,
});

const mine = (items) => ok({ ready: true, items });

/**
 * me.html 을 올린다.
 *   opts.projects() · mine() · box() → GET 응답, opts.upload(raw) · send(body) · cancel(url) · act(url) → POST 응답
 */
async function load(options = {}) {
  const opts = {
    session: SESSION,
    url: '/segan/me.html',
    partner: fail(404, 'not_found', 'x'),
    projects: () => ok([project()]),
    mine: () => mine([]),
    box: () => ok({ ready: true, items: [] }),
    upload: () => ok({ photo_path: PHOTO_PATH }, 201),
    send: () =>
      ok(
        { id: A1, state: 'requested', route: 'assignee', created_at: '2026-11-06T01:00:00Z' },
        201
      ),
    cancel: () => ok({ id: A1, state: 'cancelled', cancelled_at: '2026-11-06T02:00:00Z' }),
    act: (url) => ok({ id: A1, state: url.endsWith('/receive') ? 'received' : 'done' }),
    peek: () => ok({ company_name: '가나 팩토리', expires_at: '2026-12-07T00:00:00Z' }),
    accept: () => ok({ project_id: 'p-1', company_name: '가나 팩토리' }),
    sched: () => ok({}),
    conf: () => fail(404, 'not_found', 'x'),
    decide: () => fail(404, 'not_found', 'x'),
    workflowUrl: WORK,
    ...options,
  };
  window.history.replaceState(null, '', opts.url);
  const doc = new DOMParser().parseFromString(read('segan/me.html'), 'text/html');
  document.body.innerHTML = doc.body.innerHTML;
  for (const a of [...document.body.attributes]) document.body.removeAttribute(a.name);
  for (const a of [...doc.body.attributes]) document.body.setAttribute(a.name, a.value);
  if (!opts.keepStorage) sessionStorage.clear();
  for (const k of [
    'AdminAccess',
    'DetailDesignAccess',
    'DadamMyPageWork',
    'SeganShell',
    'SeganMake',
    'SeganMe',
    'SeganPartner',
    'SeganPartnerProjects',
    'SeganAs',
    'SeganInstall',
    'SeganConfirm',
    'SeganRegions',
    'TossPayments',
  ])
    delete window[k];
  window.DADAM_CONFIG = {
    supabase: { url: 'https://example.supabase.co', anonKey: 'anon' },
    workflowApi: { url: opts.workflowUrl },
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
    if (url === ACC + '/partner/me') return reply(opts.partner);
    if (url === WORK + '/customer-invites/peek') return reply(await opts.peek(body, headers));
    if (url === WORK + '/customer-invites/accept') return reply(await opts.accept(body, headers));
    if (/\/me\/confirmations\/[^/]+\/decide$/.test(url)) return reply(await opts.decide(body, url));
    if (/\/me\/confirmations\/[^/]+$/.test(url)) return reply(await opts.conf(body, url));
    if (/\/me\/schedules\/[^/]+\/(confirm|change)$/.test(url))
      return reply(await opts.sched(url, body));
    if (url === WORK + '/me/projects') return reply(await opts.projects());
    if (url === WORK + '/me/as-requests') return reply(await opts.mine());
    if (/\/me\/orders\/[^/]+\/as-requests\/photo$/.test(url))
      return reply(await opts.upload(body, url));
    if (/\/me\/orders\/[^/]+\/as-requests$/.test(url)) return reply(await opts.send(body, url));
    if (/\/me\/as-requests\/[^/]+\/cancel$/.test(url)) return reply(await opts.cancel(url));
    if (url === WORK + '/company/as-requests') return reply(await opts.box());
    if (/\/company\/as-requests\/[^/]+\/(receive|done)$/.test(url))
      return reply(await opts.act(url, body));
    if (url === WORK + '/company/projects') return reply(fail(404, 'not_found', 'x'));
    if (url === PAY + '/subscription') return reply(ok({ plan: 'free', status: 'active' }));
    if (url === PAY + '/plans') return reply(ok({ client_key: 'k', plans: [] }));
    return reply(ok({ ready: true, worker: null })); // /work/me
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
    'segan/as-requests.js',
    'segan/customer-install.js',
    'segan/customer-confirm.js',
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

const P_ID = '99999999-9999-4999-8999-999999999991';
const DOC = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';
const conf = (extra = {}) => ({ id: DOC, title: '싱크대 확인서', sent_at: '2026-12-01T01:00:00Z', expires_at: '2026-12-15T01:00:00Z', status: 'sent', decided_at: null, url: null, ...extra });
const withConf = (list) => () => ok([project({ id: P_ID, stage: 'design', order: null, confirmations: list })]);
const box = () => $('meProjects').querySelector('[data-cconf]');
const click = async (el) => {
  el.dispatchEvent(new Event('click', { bubbles: true }));
  await flush();
};
const submit = async (form) => {
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await flush();
};
const view = (html = '<html><body><h1>설계 확인서</h1></body></html>', extra = {}) => ok({ html, decision: null, company_name: '가나 팩토리', ...extra });

afterEach(() => {
  jest.restoreAllMocks();
  document.body.innerHTML = '';
  sessionStorage.clear();
});

describe('자리', () => {
  test('me.html — customer-install.js 다음 · me.js 앞, 서비스 워커가 담는다', () => {
    const doc = new DOMParser().parseFromString(read('segan/me.html'), 'text/html');
    const srcs = [...doc.querySelectorAll('script[src]')].map((s) => s.getAttribute('src'));
    const at = (name) => srcs.findIndex((s) => s.startsWith(name + '?v='));
    expect(at('customer-confirm.js')).toBeGreaterThan(at('customer-install.js'));
    expect(at('customer-confirm.js')).toBeLessThan(at('me.js'));
    expect(read('segan/sw.js')).toContain("versioned(SCOPE + 'customer-confirm.js')");
  });
});

describe('확인서 줄', () => {
  test('제목 · 상태 · 「열기」, 확인서가 없거나 옛 서버면 칸이 없다', async () => {
    await load({ projects: withConf([conf(), conf({ id: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd2', title: null, status: 'approved' })]) });
    const rows = box().querySelectorAll('.cc-row');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('설계 확인서');
    expect(rows[0].textContent).toContain('싱크대 확인서');
    expect(rows[0].textContent).toContain('확인 기다림');
    expect(rows[1].textContent).toContain('2026.12.01');
    expect(rows[1].textContent).toContain('승인함');
    expect(rows[0].querySelector('[data-cc-open]').textContent).toBe('열기');
    document.body.innerHTML = '';
    await load({ projects: withConf([]) });
    expect(box()).toBeNull();
    document.body.innerHTML = '';
    await load();
    expect(box()).toBeNull();
  });
});

describe('열기', () => {
  test('POST /me/confirmations/:id → 보낸 업체 · 본문 칸 · 성함 칸 · 「수정 요청」 없음, 다시 누르면 닫힌다', async () => {
    const calls = await load({ projects: withConf([conf()]), conf: () => view() });
    await click(box().querySelector('[data-cc-open]'));
    const sent = calls.fetch.filter((c) => c.url === WORK + '/me/confirmations/' + DOC);
    expect(sent.map((c) => [c.method, c.auth, c.body])).toEqual([['POST', 'Bearer tok-1', {}]]);
    expect(box().querySelector('.cc-from').textContent).toBe('가나 팩토리');
    const frame = box().querySelector('[data-cc-frame]');
    expect(frame.getAttribute('sandbox')).toBe('allow-same-origin');
    expect(frame.srcdoc).toContain('설계 확인서');
    expect(box().querySelector('[data-cc-signer]')).not.toBeNull();
    expect(box().textContent).toContain('업체에 직접 말씀해 주세요');
    expect(box().textContent).not.toContain('수정 요청');
    expect(box().querySelector('[data-cc-open]').textContent).toBe('닫기');
    await click(box().querySelector('[data-cc-open]'));
    expect(box().querySelector('[data-cc-view]')).toBeNull();
  });

  test('401 이면 접근 번호를 묻고, 넣으면 그 번호로 다시 연다 · 410 · 429 · 이미 답한 확인서', async () => {
    let n = 0;
    const calls = await load({
      projects: withConf([conf()]),
      conf: (body) => (n++ === 0 || body.pin !== '1234' ? fail(401, 'pin_required', '접근 번호가 일치하지 않습니다') : view()),
    });
    await click(box().querySelector('[data-cc-open]'));
    const form = box().querySelector('[data-cc-pin]');
    expect(form.textContent).toContain('접근 번호');
    expect(form.querySelector('[role=alert]')).toBeNull(); // 처음엔 틀렸다는 글 없음
    form.querySelector('[data-cc-pin-input]').value = '1234';
    await submit(form);
    expect(calls.fetch.filter((c) => /confirmations/.test(c.url)).map((c) => c.body)).toEqual([{}, { pin: '1234' }]);
    expect(box().querySelector('[data-cc-frame]')).not.toBeNull();

    for (const [status, word] of [[410, '지난 확인서'], [429, '잠겼습니다']]) {
      document.body.innerHTML = '';
      await load({ projects: withConf([conf()]), conf: () => fail(status, 'x', 'x') });
      await click(box().querySelector('[data-cc-open]'));
      expect(box().querySelector('[role=alert]').textContent).toContain(word);
    }
    document.body.innerHTML = '';
    await load({ projects: withConf([conf({ status: 'approved' })]), conf: () => view(undefined, { decision: 'approved' }) });
    await click(box().querySelector('[data-cc-open]'));
    expect(box().querySelector('[data-cc-signer]')).toBeNull();
    expect(box().textContent).toContain('확인이 끝났습니다');
  });
});

describe('승인', () => {
  test('성함이 없으면 보내지 않는다 · 있으면 decide → 「확인이 끝났습니다」 · 줄 상태 승인함, 번호도 같이', async () => {
    let n = 0;
    const calls = await load({
      projects: withConf([conf()]),
      conf: () => (n++ === 0 ? fail(401, 'pin_required', 'x') : view()),
      decide: () => ok({ decision: 'approved', decided_at: '2026-12-07T03:00:00Z', signer_name: '김고객' }),
    });
    await click(box().querySelector('[data-cc-open]'));
    const pin = box().querySelector('[data-cc-pin]');
    pin.querySelector('[data-cc-pin-input]').value = '777';
    await submit(pin);
    await submit(box().querySelector('[data-cc-decide]'));
    expect(calls.fetch.filter((c) => /\/decide$/.test(c.url))).toHaveLength(0);
    expect(box().querySelector('[role=alert]').textContent).toBe('성함을 넣어 주세요.');
    box().querySelector('[data-cc-signer]').value = ' 김고객 ';
    await submit(box().querySelector('[data-cc-decide]'));
    const sent = calls.fetch.filter((c) => /\/decide$/.test(c.url));
    expect(sent.map((c) => [c.url, c.body])).toEqual([
      [WORK + '/me/confirmations/' + DOC + '/decide', { decision: 'approved', signer_name: '김고객', pin: '777' }],
    ]);
    expect(box().textContent).toContain('확인이 끝났습니다');
    expect(box().querySelector('.cc-row').textContent).toContain('승인함');
  });

  test('서버가 막으면 그 글을 두고 다시 누를 수 있다', async () => {
    await load({ projects: withConf([conf()]), conf: () => view(), decide: () => fail(409, 'already_decided', '이미 답한 확인서입니다') });
    await click(box().querySelector('[data-cc-open]'));
    box().querySelector('[data-cc-signer]').value = '김고객';
    await submit(box().querySelector('[data-cc-decide]'));
    expect(box().querySelector('[role=alert]').textContent).toBe('이미 답한 확인서입니다');
    expect(box().querySelector('[data-cc-decide] button').disabled).toBe(false);
  });
});
