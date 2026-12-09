/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect, afterEach, __dirname, document, window, DOMParser, sessionStorage, jest, setTimeout */
/**
 * 공개 탭의 가입 동의 창 — 로그인 칸([data-auth-view])이 없는 화면에서도 뜬다 (2026-12-09 점검 「높음」).
 *
 * 예전: segan/shell.js applyAuth 가 로그인 칸이 없는 화면(연출컷 · 상담 신청 · 시공사례 · 홈 …)에서는 세션을 읽지 않아
 *   SeganShell.ready 가 늘 { session: null } → SeganShell.consent() 가 늘 true → 카카오 · 구글로 막 가입한 회원
 *   (profiles.terms_agreed_at 빈 칸)이 동의 창 없이 크레딧을 쓰고 연출컷을 만들었다. 상담 신청도 같았다.
 *
 * 여기서는 흉내 낸 ready 가 아니라 실제 길을 지난다 —
 *   실제 segan/shell.js(applyAuth → ready → consent) + 실제 segan/consent.js(셸이 늦게 싣는 파일을 그대로 돌린다)
 *   + 실제 segan/make.js · segan/consult.js. 가짜는 Supabase 클라이언트 · fetch 뿐이다.
 * __tests__/segan-consent.test.js 는 동의 창 자체(칸 · 저장)를, 이 파일은 「공개 화면에서 그 창까지 닿는가」를 고정한다.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const ME = 'user-1';
const SESSION = {
  access_token: 'tok-1',
  user: {
    id: ME,
    email: 'customer@example.com',
    user_metadata: { name: '메타 이름', phone: '010-9999-0000' },
  },
};
// 시계를 세워 둔다 — 한국 시간 2026-12-09 낮 12시
const NOW = Date.parse('2026-12-09T03:00:00Z');
const API = 'https://gen.example.workers.dev/api/generate';
const GEN_ID = '11111111-2222-4333-8444-555555555555';
const DRAFT_KEY = 'segan.make.draft.v1';
const RESUME_KEY = 'segan.make.resume.v1';
const PHOTO = {
  base64: 'QUJD',
  mime: 'image/jpeg',
  name: 'kitchen.jpg',
  width: 1200,
  height: 900,
  focal35: 26,
};
const GEN = {
  id: GEN_ID,
  status: 'done',
  category: 'sink',
  options: { design_style: 'modern-minimal', door_color: 'white' },
  images: [0, 1, 2, 3].map((i) => ({
    url: `https://example.supabase.co/sign/v${i}.png?token=t`,
    label: '싱크대',
  })),
  quote: { items: [{ name: '하부장 캐비닛', total: 1280000 }], total: 3128400 },
};

const bound = []; // 시험 동안 화면 스크립트가 window · document 에 건 처리기 [target, type, fn, options]
const flush = () => new Promise((r) => setTimeout(r, 0));
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what) {
  for (let i = 0; i < 200; i++) {
    if (fn()) return;
    await tick();
  }
  throw new Error('기다린 상태가 오지 않았다 — ' + what);
}
const $ = (id) => document.getElementById(id);
const dialogs = () =>
  [...document.querySelectorAll('.sg-sheet-wrap--dialog')].filter((w) => w.querySelector('.sgc'));
const dialogOpen = () => dialogs().some((w) => w.querySelector('.sgc-agree'));

/** 가짜 Supabase — 회원 줄(terms_agreed_at) · 크레딧 통장 · 상담 표. 셸 · 화면이 저마다 만드는 클라이언트가 같은 상태를 본다 */
function fakeSupabase(state, calls) {
  const rowOf = (table) => {
    if (table === 'profiles')
      return {
        data: {
          terms_agreed_at: state.agreedAt,
          name: '김고객',
          phone: '010-2222-3333',
          sido: '대구광역시',
          gugun: '북구',
        },
        error: null,
      };
    if (table === 'credit_costs') return { data: { credits: 20 }, error: null };
    return { data: null, error: null };
  };
  const client = () => ({
    auth: {
      getSession: async () => {
        calls.sessions++;
        if (state.sessionFail) throw new Error('세션을 읽지 못했다');
        return { data: { session: state.session } };
      },
    },
    rpc: async (name) => {
      calls.rpc.push(name);
      return name === 'my_credit_wallet'
        ? {
            data: [
              {
                scope: 'personal',
                company_id: null,
                plan: 'standard',
                balance: 1000,
                monthly: 100,
                period_end: null,
                usable: true,
              },
            ],
            error: null,
          }
        : { data: null, error: { message: 'x' } };
    },
    from: (table) => {
      const q = { table, op: 'read', row: null };
      const answer = () => {
        if (q.op === 'update') {
          calls.updates.push({ table, row: q.row });
          if (table === 'profiles' && q.row && 'terms_agreed_at' in q.row)
            state.agreedAt = q.row.terms_agreed_at;
          return { data: [{ id: ME }], error: null };
        }
        if (q.op === 'insert') {
          calls.inserts.push({ table, row: q.row });
          return { data: null, error: null };
        }
        return rowOf(table);
      };
      const chain = {
        update: (row) => {
          q.op = 'update';
          q.row = row;
          return chain;
        },
        insert: (row) => {
          q.op = 'insert';
          q.row = row;
          return chain;
        },
        then: (ok, fail) => Promise.resolve().then(answer).then(ok, fail),
      };
      for (const m of [
        'select',
        'eq',
        'in',
        'is',
        'not',
        'order',
        'limit',
        'maybeSingle',
        'single',
      ])
        chain[m] = () => chain;
      return chain;
    },
  });
  return { createClient: client };
}

/**
 * segan 화면을 올린다 — 실제 셸 → 그 화면의 스크립트 차례로.
 * jsdom 은 <script src> 를 받지 않는다. 셸이 늦게 싣는 consent.js 는 실제 파일을 돌리고 onload 를 불러 준다
 * (브라우저가 하는 일). notifications.js 는 싣지 않고 불렸는지만 적는다.
 */
async function boot(page, options = {}) {
  const opts = {
    session: SESSION,
    agreedAt: null,
    url: '/segan/' + page,
    draft: null,
    resumeAt: null,
    ...options,
  };
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
  const doc = new DOMParser().parseFromString(read('segan/' + page), 'text/html');
  document.body.innerHTML = doc.body.innerHTML;
  for (const a of [...document.body.attributes]) document.body.removeAttribute(a.name);
  for (const a of [...doc.body.attributes]) document.body.setAttribute(a.name, a.value);
  window.history.replaceState(null, '', opts.url);
  sessionStorage.clear();
  if (opts.draft) sessionStorage.setItem(DRAFT_KEY, JSON.stringify(opts.draft));
  if (opts.resumeAt != null) sessionStorage.setItem(RESUME_KEY, String(opts.resumeAt));
  for (const k of [
    'SeganShell',
    'SeganConsent',
    'SeganNotify',
    'SeganMake',
    'SeganRegions',
    'SeganConsult',
  ])
    delete window[k];
  window.scrollTo = () => {};
  window.DADAM_CONFIG = {
    supabase: { url: 'https://example.supabase.co', anonKey: 'anon' },
    generateApi: { url: API },
    workflowApi: { url: 'https://work.example.workers.dev' },
  };
  const state = {
    session: opts.session,
    agreedAt: opts.agreedAt,
    sessionFail: opts.sessionFail === true,
  };
  const calls = { rpc: [], updates: [], inserts: [], fetch: [], late: [], sessions: 0 };
  window.supabase = opts.noSupabase ? undefined : fakeSupabase(state, calls);
  window.fetch = jest.fn(async (url, init = {}) => {
    calls.fetch.push({ url: String(url), method: init.method || 'GET' });
    if (String(url) === `${API}/${GEN_ID}`)
      return { ok: true, status: 200, json: async () => ({ success: true, generation: GEN }) };
    // 생성 요청은 여기까지만 본다 — 서버가 거절한 것으로 끝낸다 (그 뒤의 진행 · 결과는 segan-make-result.test.js)
    return {
      ok: false,
      status: 500,
      json: async () => ({ success: false, error: '시험은 여기까지' }),
    };
  });
  // 화면 스크립트가 window · document 에 거는 처리기를 적어 둔다 — 시험이 끝나면 뗀다 (다음 시험의 뒤로 가기를 앞 화면이 듣지 않게)
  for (const target of [window, document]) {
    const realAdd = target.addEventListener.bind(target);
    jest.spyOn(target, 'addEventListener').mockImplementation((type, fn, o) => {
      bound.push([target, type, fn, o]);
      return realAdd(type, fn, o);
    });
  }
  const realAppend = document.head.appendChild.bind(document.head);
  jest.spyOn(document.head, 'appendChild').mockImplementation((node) => {
    if (!node || node.tagName !== 'SCRIPT') return realAppend(node);
    const name = String(node.getAttribute('src') || '')
      .split('?')[0]
      .split('/')
      .pop();
    calls.late.push(name);
    if (name === 'consent.js')
      setTimeout(() => {
        (0, eval)(read('segan/consent.js'));
        if (node.onload) node.onload();
      }, 0);
    return node;
  });
  (0, eval)(read('segan/shell.js'));
  for (const f of opts.scripts || []) (0, eval)(read(f));
  const ready = await window.SeganShell.ready;
  return { calls, state, ready };
}

/** 동의 창이 뜰 때까지 기다린다 */
const waitDialog = () => until(dialogOpen, '동의 창');
/** 동의 창이 닫힐 때까지 (닫기는 history.back() 을 기다린다) */
const waitClosed = () => until(() => !dialogOpen(), '동의 창 닫힘');
async function later() {
  document.querySelector('.sgc-later').click();
  await waitClosed();
  await flush();
}
async function agree() {
  const box = $('sgcRequired');
  box.checked = true;
  box.dispatchEvent(new window.Event('change'));
  document.querySelector('.sgc-agree').click();
  await waitClosed();
  await flush();
}
const generatePosts = (calls) => calls.fetch.filter((c) => c.url === API && c.method === 'POST');

afterEach(() => {
  jest.restoreAllMocks();
  while (bound.length) {
    const [target, type, fn, o] = bound.pop();
    target.removeEventListener(type, fn, o);
  }
});

describe('AI 연출컷(make.html) — 로그인 칸이 없는 화면에서도 동의 전 회원을 가려낸다', () => {
  const MAKE = {
    scripts: ['segan/make.js'],
    draft: { v: 1, step: 'refs', photo: PHOTO, choices: { kind: 'fridge' } },
  };
  const made = async () => {
    await window.SeganMake.ready;
    await flush();
  };

  test('셸이 세션을 읽어 ready 에 싣는다 — 로그인 칸이 없어도 (그래서 동의 창 파일 · 종 파일을 싣는다)', async () => {
    const { ready, calls } = await boot('make.html', MAKE);
    expect(document.querySelectorAll('[data-auth-view]')).toHaveLength(0);
    expect(ready.session).toBe(SESSION);
    expect(ready.sb).toBe(window.SeganShell.client());
    expect(ready.gated).toBe(false);
    await made();
    expect(calls.late.sort()).toEqual(['consent.js', 'notifications.js']);
    // 관리자 · 역할은 묻지 않는다 (공개 화면에서 쓰는 곳이 없다)
    expect(ready.admin).toBe(false);
    expect(calls.rpc.filter((n) => n === 'is_admin')).toEqual([]);
  });

  test('동의 전 회원 — 화면을 열면 한 번 뜨고, 「나중에」로 닫은 뒤 「연출컷 생성」을 누르면 다시 뜬다. 닫으면 만들지 않는다', async () => {
    const { calls } = await boot('make.html', MAKE);
    await made();
    await waitDialog(); // 이 접속에 한 번 저절로
    await later();
    expect($('mkRun').hidden).toBe(false);
    $('mkRun').click();
    await waitDialog(); // 하려는 일 앞에서 다시
    expect(document.querySelector('.sg-sheet-title').textContent).toBe(
      '시작하기 전에 한 번만 확인해 주세요'
    );
    expect(generatePosts(calls)).toEqual([]);
    await later();
    await flush();
    expect(generatePosts(calls)).toEqual([]); // 크레딧을 쓰는 요청이 나가지 않았다
    expect(calls.updates).toEqual([]);
    expect(window.SeganMake.state.phase).not.toBe('loading');
  });

  test('동의 전 회원 — 동의하면 회원 줄에 남기고, 누른 「연출컷 생성」을 그대로 이어 간다', async () => {
    const { calls, state } = await boot('make.html', MAKE);
    await made();
    await waitDialog();
    await later();
    $('mkRun').click();
    await waitDialog();
    await agree();
    await until(() => generatePosts(calls).length === 1, '생성 요청');
    expect(calls.updates).toHaveLength(1);
    const row = calls.updates[0].row;
    expect(calls.updates[0].table).toBe('profiles');
    expect(typeof row.terms_agreed_at).toBe('string'); // 「지금」 — 값은 segan-consent.test.js 가 본다
    expect([row.privacy_agreed_at, row.age_confirmed_at]).toEqual([
      row.terms_agreed_at,
      row.terms_agreed_at,
    ]);
    expect(state.agreedAt).toBe(row.terms_agreed_at);
    // 다시 눌러도 더 묻지 않는다
    await until(() => window.SeganMake.state.phase !== 'loading', '생성 끝');
    $('mkRun').click();
    await until(() => generatePosts(calls).length === 2, '둘째 생성 요청');
    expect(dialogOpen()).toBe(false);
    expect(calls.updates).toHaveLength(1);
  });

  test('로그인하러 갔다 돌아와 이어 만들기 — 동의 전이면 저절로 만들지 않고 동의 창부터, 동의하면 만든다', async () => {
    const { calls } = await boot('make.html', { ...MAKE, resumeAt: NOW - 60 * 1000 });
    await made();
    await waitDialog();
    expect(dialogs()).toHaveLength(1); // 저절로 뜨는 창과 「하려는 일」의 창은 같은 창 하나다
    expect(generatePosts(calls)).toEqual([]);
    expect(sessionStorage.getItem(RESUME_KEY)).toBeNull();
    await agree();
    await until(() => generatePosts(calls).length === 1, '생성 요청');
    expect(calls.updates).toHaveLength(1);
  });

  test('이미 동의한 회원 — 창 없이 바로 만든다', async () => {
    const { calls } = await boot('make.html', { ...MAKE, agreedAt: '2026-11-23T00:00:00Z' });
    await made();
    $('mkRun').click();
    await until(() => generatePosts(calls).length === 1, '생성 요청');
    expect(dialogOpen()).toBe(false);
    expect(calls.updates).toEqual([]);
  });

  test.each([
    ['로그인 안 한 방문자', { session: null }],
    ['Supabase 라이브러리를 못 받은 화면', { noSupabase: true }],
    ['세션 읽기가 실패한 화면', { sessionFail: true }],
  ])(
    '%s — 예전 그대로: ready 는 로그인 안 함, 동의 창 · 종 파일을 싣지 않고, consent() 는 막지 않는다',
    async (_, patch) => {
      const { ready, calls } = await boot('make.html', { ...MAKE, ...patch });
      await made();
      expect(ready.session).toBeNull();
      expect(calls.late).toEqual([]);
      await expect(window.SeganShell.consent()).resolves.toBe(true);
      expect(dialogOpen()).toBe(false);
      expect(calls.fetch).toEqual([]); // 로그인 전에는 아무것도 묻지 않는다
      expect(calls.rpc).toEqual([]);
      expect(document.querySelector('.sg-header nav.sg-nav')).not.toBeNull(); // 막대는 그대로 그린다
    }
  );
});

describe('상담 신청(consult.html) — 동의 전 회원', () => {
  const CONSULT = {
    scripts: ['segan/make.js', 'segan/regions.js', 'segan/consult.js'],
    url: `/segan/consult.html?g=${GEN_ID}`,
  };
  const shown = () =>
    [...document.querySelectorAll('[data-cs-view]')]
      .filter((e) => !e.hidden)
      .map((e) => e.getAttribute('data-cs-view'));
  const fill = () => {
    const el = document.querySelector('input[name="demolition"][value="yes"]');
    el.checked = true;
    el.dispatchEvent(new window.Event('change'));
  };
  const submit = () => $('csForm').dispatchEvent(new window.Event('submit', { cancelable: true }));

  test('「상담 신청하기」를 누르면 동의 창이 뜬다 — 닫으면 보내지 않고, 동의하면 그 신청을 보낸다', async () => {
    const { calls, ready } = await boot('consult.html', CONSULT);
    expect(document.querySelectorAll('[data-auth-view]')).toHaveLength(0);
    expect(ready.session).toBe(SESSION);
    await window.SeganConsult.ready;
    expect(shown()).toEqual(['form']);
    await waitDialog();
    await later();
    fill();
    submit();
    await waitDialog();
    expect(calls.inserts).toEqual([]);
    await later();
    await flush();
    expect(calls.inserts).toEqual([]);
    expect(shown()).toEqual(['form']);
    // 다시 누르고 동의한다
    submit();
    await waitDialog();
    await agree();
    await until(() => calls.inserts.length === 1, '상담 저장');
    expect(calls.inserts[0].table).toBe('consultations');
    expect(calls.inserts[0].row).toMatchObject({ user_id: ME, generation_id: GEN_ID });
    expect(calls.updates.map((u) => u.table)).toEqual(['profiles']);
    await until(() => shown().join() === 'done', '보냄 화면');
  });

  test('이미 동의한 회원은 창 없이 바로 보낸다', async () => {
    const { calls } = await boot('consult.html', { ...CONSULT, agreedAt: '2026-11-23T00:00:00Z' });
    await window.SeganConsult.ready;
    fill();
    submit();
    await until(() => calls.inserts.length === 1, '상담 저장');
    expect(dialogOpen()).toBe(false);
    expect(calls.updates).toEqual([]);
  });
});
