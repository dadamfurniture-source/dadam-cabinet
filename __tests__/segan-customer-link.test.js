/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect, afterEach, __dirname, document, window, DOMParser, sessionStorage, jest, setTimeout, Event */
/**
 * segan/customer.html · customer.js — 고객 전용 링크 화면 (2026-12-04 대표님 「고객 링크는 별도로 고객 전용으로
 * 고객 확인서와 진행 사항 알 수 있도록」, 워커 workflow-api src/customer-link.js · DB 0099).
 *   1) 페이지 — 검색 · 참조자 막기, 셸 없이 config · customer.js 만, 서비스 워커가 담는다
 *   2) 토큰 — 주소 #t= 에서 읽어 바로 지우고 이 탭 저장소에만, POST 본문으로만 보낸다 (주소 · 쿼리에 두지 않는다)
 *   3) 진행 화면 — 업체 · 프로젝트 · 가린 이름, 단계 띠, 일정, 확인서 목록, 완료 보고 / 404 는 「링크가 없습니다」
 *   4) 설치 날 「이 날 좋아요」 · 「바꿔 주세요」 (segan/customer-install.js 와 같은 말)
 *   5) 확인서 — 접근 번호 → 본문(iframe) → 「확인합니다」 · 「수정 요청」(첫 누름은 사유 칸만)
 * 시험 데이터는 모두 가짜다.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const WORK = 'https://work.example.workers.dev';
const TOKEN = 'Tk_' + 'a'.repeat(40);
const DOC1 = '11111111-1111-4111-8111-111111111111';
const DOC2 = '11111111-1111-4111-8111-111111111112';
const INST = '22222222-2222-4222-8222-222222222222';

const ok = (data, status = 200) => ({ ok: true, status, body: { success: true, data } });
const fail = (status, code, message) => ({ ok: false, status, body: { success: false, code, message } });

const view = (extra = {}) => ({
  company: { name: '가나 주방' },
  project: { title: '싱크대 교체', stage: 'quote', stage_label: '견적', customer_name_masked: '김*수' },
  steps: [
    { key: 'consult', label: '상담', done: true, current: false },
    { key: 'render', label: '연출컷', done: true, current: false },
    { key: 'design', label: '설계', done: true, current: false },
    { key: 'quote', label: '견적', done: true, current: true },
    { key: 'order', label: '수주', done: false, current: false },
    { key: 'installed', label: '시공 완료', done: false, current: false },
  ],
  schedules: {
    measure: { scheduled_at: '2026-12-05T01:00:00Z' }, // 한국 12.05 (토) 10:00
    install: {
      id: INST,
      scheduled_at: '2026-12-10T00:00:00Z', // 한국 12.10 (목) 09:00
      status: 'scheduled',
      confirmed_at: null,
      change_requested_at: null,
    },
  },
  confirmations: [
    {
      id: DOC1,
      title: '싱크대 확인서',
      sent_at: '2026-12-03T05:00:00Z',
      expires_at: '2026-12-17T05:00:00Z',
      status: 'sent',
      decided_at: null,
      pin_required: false,
    },
    {
      id: DOC2,
      title: '붙박이장 확인서',
      sent_at: '2026-12-01T05:00:00Z',
      expires_at: '2026-12-15T05:00:00Z',
      status: 'approved',
      decided_at: '2026-12-02T05:00:00Z',
      pin_required: true,
    },
  ],
  reports: [
    {
      created_at: '2026-12-03T09:00:00Z',
      note: '설치를 마쳤습니다\n문 높이 맞춤',
      photos: ['https://example.supabase.co/storage/v1/object/sign/r/a.jpg?token=x', 'javascript:alert(1)'],
      by: '다담 공장',
    },
  ],
  ...extra,
});

const docBody = (extra = {}) => ({
  html: '<!doctype html><html><body><h1>확인서 본문</h1></body></html>',
  exterior_glb_url: null,
  doc_no: 'CC-1',
  title: '싱크대 확인서',
  decision: null,
  expires_at: '2099-12-17T05:00:00Z',
  ...extra,
});

/**
 * customer.html 을 올린다. opts.project() · confirm(id, body) · decide(id, body) · install(id, what, body) → 응답
 */
async function load(options = {}) {
  const opts = {
    hash: '#t=' + TOKEN,
    project: () => ok(view()),
    confirm: () => ok(docBody()),
    decide: (id, body) => ok({ decision: body.decision, decided_at: '2026-12-04T02:00:00Z', signer_name: body.signer_name }),
    install: (id, what) =>
      ok({
        id: INST,
        scheduled_at: '2026-12-10T00:00:00Z',
        customer_confirmed_at: what === 'confirm' ? '2026-12-04T02:00:00Z' : null,
        customer_change_requested_at: what === 'change' ? '2026-12-04T02:00:00Z' : null,
      }),
    pending: () => ok({ items: [], pin_skipped: 0, max: 8 }),
    decideAll: (body) => ok({ results: body.ids.map((id) => ({ id, ok: true, decided_at: '2026-12-09T02:00:00Z' })) }),
    keepStorage: false,
    ...options,
  };
  window.history.replaceState(null, '', '/segan/customer.html' + opts.hash);
  const doc = new DOMParser().parseFromString(read('segan/customer.html'), 'text/html');
  document.body.innerHTML = doc.body.innerHTML;
  if (!opts.keepStorage) sessionStorage.clear();
  delete window.SeganCustomer;
  window.DADAM_CONFIG = { workflowApi: { url: WORK } };
  window.scrollTo = jest.fn();
  const calls = { fetch: [] };
  window.fetch = jest.fn(async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.fetch.push({ url, method: init.method || 'GET', headers: init.headers || {}, body });
    const reply = (r) => {
      if (r instanceof Error) throw r;
      return { ok: r.ok, status: r.status, json: async () => r.body };
    };
    const path = url.slice(WORK.length);
    if (path === '/public/project') return reply(await opts.project(body));
    if (path === '/public/project/confirmations/pending') return reply(await opts.pending(body));
    if (path === '/public/project/confirmations/decide-all') return reply(await opts.decideAll(body));
    let m = /^\/public\/project\/confirmations\/([^/]+)\/decide$/.exec(path);
    if (m) return reply(await opts.decide(m[1], body));
    m = /^\/public\/project\/confirmations\/([^/]+)$/.exec(path);
    if (m) return reply(await opts.confirm(m[1], body));
    m = /^\/public\/project\/install\/([^/]+)\/(confirm|change)$/.exec(path);
    if (m) return reply(await opts.install(m[1], m[2], body));
    return reply(fail(404, 'not_found', 'x'));
  });
  (0, eval)(read('segan/customer.js'));
  await window.SeganCustomer.state.ready;
  await flush();
  return calls;
}

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const flush = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
};
const click = async (el) => {
  el.click();
  await flush();
};
const submit = async (form) => {
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await flush();
};

afterEach(() => {
  jest.restoreAllMocks();
  document.body.innerHTML = '';
  sessionStorage.clear();
});

describe('페이지', () => {
  test('검색 · 참조자 막기, 셸 없이 설정 · customer.js 만, 매니페스트 · 아이콘, 서비스 워커가 담는다', () => {
    const html = read('segan/customer.html');
    expect(html).toContain('<meta name="robots" content="noindex,nofollow" />');
    expect(html).toContain('<meta name="referrer" content="no-referrer" />');
    expect(html).not.toMatch(/data-segan-shell|shell\.js|supabase|guide\.js|source\.js|cloudflareinsights/);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const scripts = [...doc.querySelectorAll('script[src]')].map((s) => s.getAttribute('src').split('?')[0]);
    expect(scripts).toEqual(['../js/config.js', 'customer.js']);
    const sheets = [...doc.querySelectorAll('link[rel="stylesheet"]')].map((s) => s.getAttribute('href').split('?')[0]);
    expect(sheets.slice(-3)).toEqual(['shell.css', 'make.css', 'customer.css']);
    const sw = read('segan/sw.js');
    expect(sw).toContain("SCOPE + 'customer.html'");
    expect(sw).toContain("versioned(SCOPE + 'customer.js')");
    expect(sw).toContain("versioned(SCOPE + 'customer.css')");
  });

  test('고객 화면 글에는 「집주인」 · 「손님」을 쓰지 않는다', () => {
    for (const f of ['segan/customer.html', 'segan/customer.js'])
      expect([f, /집주인|손님/.test(read(f))]).toEqual([f, false]);
  });
});

describe('토큰', () => {
  test('주소 #t= 에서 읽어 바로 지우고 이 탭 저장소에만, POST 본문으로만 보낸다', async () => {
    const calls = await load();
    expect(window.location.hash).toBe('');
    expect(window.location.href).not.toContain(TOKEN);
    expect(sessionStorage.getItem('segan.customerLink')).toBe(TOKEN);
    expect(calls.fetch).toHaveLength(1);
    const f = calls.fetch[0];
    expect([f.url, f.method, f.body]).toEqual([WORK + '/public/project', 'POST', { token: TOKEN }]);
    expect(f.url).not.toContain(TOKEN);
    expect(JSON.stringify(f.headers)).not.toContain(TOKEN);
  });

  test('잔금을 모두 받은 뒤 — 링크가 열리는 마지막 날(받은 날 + 1년) · A/S 는 앱에서 (link_until, 2026-12-07 리허설 F26 · 대표님 「잔금을 받은 날로부터 1년」). 없으면 그 줄도 없다', async () => {
    await load({ project: () => ok(view({ link_until: '2027-12-10T00:00:00Z' })) });
    expect($('[data-cu="link-until"]').textContent).toBe('이 링크는 2027.12.10까지 열 수 있습니다. A/S 접수는 SEGAN 앱 「내 프로젝트」에서 해 주세요.');
    await load();
    expect($('[data-cu="link-until"]')).toBeNull();
  });

  test('확인서 틀 — 문서가 칸보다 넓으면 폭에 맞춰 줄이고, 좁으면 높이만 (2026-12-05 리허설 F15)', async () => {
    await load();
    const fit = window.SeganCustomer.fitFrame;
    const make = (docW, docH, boxW) => {
      const frame = { style: {}, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, contentDocument: { documentElement: { scrollWidth: docW, scrollHeight: docH } } };
      const box = { clientWidth: boxW, style: {} };
      fit(frame, box);
      return { frame, box };
    };
    const wide = make(869, 1176, 598);
    expect(wide.frame.style.width).toBe('869px');
    expect(wide.frame.style.transform).toBe('scale(' + 598 / 869 + ')');
    expect(wide.frame.style.height).toBe('1200px');
    expect(wide.box.style.height).toBe(Math.ceil(1200 * (598 / 869)) + 'px');
    const narrow = make(500, 800, 598);
    expect(narrow.frame.style.transform).toBeUndefined();
    expect(narrow.frame.style.height).toBe('824px');
  });

  test('새로 고침 — 주소에 없으면 저장소의 토큰으로 다시 연다', async () => {
    await load();
    const calls = await load({ hash: '', keepStorage: true });
    expect(calls.fetch[0].body).toEqual({ token: TOKEN });
    expect($('[data-cu="head"]')).not.toBeNull();
  });

  test('토큰이 없거나 모양이 틀리면 묻지 않고 「링크가 없습니다」', async () => {
    let calls = await load({ hash: '' });
    expect(calls.fetch).toHaveLength(0);
    expect($('[data-cu="gone"] h1').textContent).toBe('링크가 없습니다');
    expect($('[data-cu="gone"] p').textContent).toBe('업체에 새 링크를 요청해 주세요.');
    calls = await load({ hash: '#t=짧음' });
    expect(calls.fetch).toHaveLength(0);
    expect(window.location.hash).toBe('');
    expect($('[data-cu="gone"]')).not.toBeNull();
  });

  test('404 — 「링크가 없습니다」 화면(제목 · 「업체에 새 링크를 요청해 주세요.」), 저장소의 토큰을 지운다', async () => {
    await load({ project: () => fail(404, 'not_found', '링크가 없습니다. 업체에 새 링크를 요청해 주세요.') });
    expect($('[data-cu="gone"] h1').textContent).toBe('링크가 없습니다');
    expect($('[data-cu="gone"] p').textContent).toBe('업체에 새 링크를 요청해 주세요.');
    expect(sessionStorage.getItem('segan.customerLink')).toBeNull();
    expect($('[data-cu="head"]')).toBeNull();
  });

  test('끊김 · 서버 오류 — 「불러오지 못했습니다」 · 「다시 불러오기」, 토큰은 남긴다', async () => {
    let n = 0;
    await load({ project: () => (n++ === 0 ? new Error('offline') : ok(view())) });
    expect($('[data-cu="fail"] h1').textContent).toBe('불러오지 못했습니다');
    expect(sessionStorage.getItem('segan.customerLink')).toBe(TOKEN);
    await click($('[data-cu-act="retry"]'));
    expect($('[data-cu="head"]')).not.toBeNull();
  });
});

describe('진행 화면', () => {
  test('업체 · 프로젝트 · 가린 이름, 단계 띠(지금 단계), 일정, 확인서 목록, 완료 보고', async () => {
    await load();
    expect($('.cu-company').textContent).toBe('가나 주방');
    expect($('.cu-title').textContent).toBe('싱크대 교체');
    expect($('.cu-who').textContent).toBe('김*수 님');
    const steps = $$('.cu-step').map((li) => [li.textContent, li.classList.contains('is-done'), li.classList.contains('is-current')]);
    expect(steps).toEqual([
      ['상담', true, false],
      ['연출컷', true, false],
      ['설계', true, false],
      ['견적', true, true],
      ['수주', false, false],
      ['시공 완료', false, false],
    ]);
    expect($('.cu-step[aria-current="step"]').textContent).toBe('견적');
    expect($('.cu-stage').textContent).toBe('지금 견적');
    expect($('[data-cu="measure"]').textContent).toBe('실측 날 12.05 (토) 10:00');
    expect($('[data-cu="install"] .cu-line').textContent).toBe('설치 날 12.10 (목) 09:00');
    expect($$('[data-cu="install"] button').map((b) => b.textContent)).toEqual(['이 날 좋아요']);
    expect($$('[data-cu-act="open"]').map((b) => [b.querySelector('b').textContent, b.querySelector('small').textContent])).toEqual([
      ['싱크대 확인서', '보낸 날 2026.12.03 · 답을 기다립니다 · 2026.12.17까지'],
      ['붙박이장 확인서', '보낸 날 2026.12.01 · 확인함 · 접근 번호 필요'],
    ]);
    const report = $('[data-cu="report"]');
    expect(report.querySelector('.cu-line').textContent).toBe('2026.12.03 · 다담 공장');
    expect(report.querySelector('.cu-body').textContent).toBe('설치를 마쳤습니다\n문 높이 맞춤');
    // https 사진만
    expect([...report.querySelectorAll('img')].map((i) => i.getAttribute('src'))).toEqual([
      'https://example.supabase.co/storage/v1/object/sign/r/a.jpg?token=x',
    ]);
    // 전화 · 주소 칸이 없다
    expect(document.body.textContent).not.toMatch(/전화|주소:|010-/);
  });

  test('빈 것 — 일정 · 확인서 · 보고가 없으면 안내 한 줄씩, 끝난 · 취소한 설치 일정은 날짜만 (단추 없음)', async () => {
    await load({
      project: () =>
        ok(view({ schedules: { measure: null, install: null }, confirmations: [], reports: [] })),
    });
    expect($('[data-cu="schedules"] .cu-note').textContent).toBe('날짜가 정해지면 여기에 보입니다.');
    expect($('[data-cu="confirmations"] .cu-note').textContent).toBe('아직 받은 확인서가 없습니다.');
    expect($('[data-cu="reports"] .cu-note').textContent).toBe('설치를 마치면 업체가 사진과 함께 알려 드립니다.');
    await load({
      project: () =>
        ok(view({ schedules: { measure: null, install: { ...view().schedules.install, status: 'completed' } } })),
    });
    expect($('[data-cu="install"]').textContent).toBe('설치 날 12.10 (목) 09:00');
    expect($$('[data-cu="schedules"] button')).toHaveLength(0);
  });
});

describe('앱에서 보기 (2026-12-08 대표님 「고객 단추는 고객 링크 하나만」)', () => {
  test('진행 화면 끝에 「앱에서 보기」 — 누르면 마이페이지로, 토큰은 fragment 로만 (서버에 보내지 않는다)', async () => {
    const calls = await load();
    const sec = $('[data-cu="app"]');
    expect(sec.querySelector('h2').textContent).toBe('앱에서 보기');
    expect(sec.textContent).toContain('「내 프로젝트」');
    const btn = sec.querySelector('[data-cu-act="app"]');
    expect(btn.textContent).toBe('앱에서 보기');
    const assign = jest.fn();
    const real = window.location;
    Object.defineProperty(window, 'location', { value: { ...window.location, assign }, configurable: true });
    try {
      await click(btn);
    } finally {
      Object.defineProperty(window, 'location', { value: real, configurable: true });
    }
    expect(assign.mock.calls).toEqual([['me.html#customer-link=' + TOKEN]]);
    expect(calls.fetch).toHaveLength(1); // 진행 화면 읽기 한 번뿐 — 잇기는 마이페이지가 로그인 뒤에 한다
  });

  test('링크가 없으면 · 못 읽으면 「앱에서 보기」도 없다', async () => {
    await load({ project: () => fail(404, 'not_found', '링크가 없습니다') });
    expect($('[data-cu="app"]')).toBeNull();
    document.body.innerHTML = '';
    await load({ project: () => fail(500, 'server', 'x') });
    expect($('[data-cu="app"]')).toBeNull();
  });
});

describe('설치 날', () => {
  test('「이 날 좋아요」 → confirm (토큰은 본문) · 「확인했습니다」, 「바꿔 주세요」는 없다 — 업체에 직접 (2026-12-07 리허설 F32)', async () => {
    const sent = [];
    const calls = await load({
      install: (id, what, body) => {
        sent.push([id, what, body]);
        return ok({ id: INST, scheduled_at: '2026-12-10T00:00:00Z', customer_confirmed_at: '2026-12-04T02:00:00Z', customer_change_requested_at: null });
      },
    });
    expect($('[data-cu-act="change"]')).toBeNull();
    expect($('[data-cu="by-contact"]').textContent).toBe('날짜를 바꾸려면 업체에 직접 말씀해 주세요.');
    await click($('[data-cu-act="ok"]'));
    expect(sent).toEqual([[INST, 'confirm', { token: TOKEN }]]);
    expect($('[data-cu="confirmed"]').textContent).toBe('확인했습니다');
    expect($('[data-cu="install-msg"]').textContent).toBe('이 날로 확인했습니다.');
    expect($$('[data-cu="install"] button')).toHaveLength(0);
    expect(calls.fetch.every((f) => !f.url.includes(TOKEN))).toBe(true);
  });

  test('서버가 막으면 그 글을 칸에', async () => {
    await load({ install: () => fail(409, 'not_open', '취소했거나 끝난 일정입니다') });
    await click($('[data-cu-act="ok"]'));
    expect($('[data-cu="install-msg"]').textContent).toBe('취소했거나 끝난 일정입니다');
    expect($('[data-cu="install-msg"]').getAttribute('role')).toBe('alert');
  });
});


describe('확인서', () => {
  test('누르면 그 확인서 — 본문(iframe · 스크립트 막음), 이름 없이는 보내지 않는다, 「확인합니다」 → decide · 끝 글 · 돌아가면 다시 읽는다', async () => {
    const opened = [];
    const decided = [];
    let n = 0;
    const calls = await load({
      project: () => {
        n++;
        return ok(view());
      },
      confirm: (id, body) => {
        opened.push([id, body]);
        return ok(docBody());
      },
      decide: (id, body) => {
        decided.push([id, body]);
        return ok({ decision: body.decision, decided_at: '2026-12-04T02:00:00Z', signer_name: body.signer_name });
      },
    });
    await click($(`[data-cu-act="open"][data-id="${DOC1}"]`));
    expect(opened).toEqual([[DOC1, { token: TOKEN }]]);
    const frame = $('iframe.cu-frame');
    expect(frame.getAttribute('sandbox')).toBe('allow-same-origin allow-modals');
    expect(frame.getAttribute('srcdoc')).toContain('확인서 본문');
    expect($('[data-cu="head"]')).toBeNull(); // 진행 화면 대신
    // 이름 없이
    await click($('[data-cu-act="approve"]'));
    expect(decided).toHaveLength(0);
    expect($('[data-cu="decide-err"]').textContent).toBe('성함을 적어 주세요.');
    $('[name="signer_name"]').value = ' 김고객 ';
    await click($('[data-cu-act="approve"]'));
    expect(decided).toEqual([[DOC1, { decision: 'approved', signer_name: '김고객', memo: '', reasons: [], token: TOKEN }]]);
    expect($('[data-cu="done"] h2').textContent).toBe('확인이 끝났습니다');
    expect($('iframe.cu-frame')).toBe(frame); // 본문은 다시 그리지 않는다
    // 돌아가면 진행 화면을 다시 읽는다
    await click($('[data-cu-act="back"]'));
    expect($('[data-cu="head"]')).not.toBeNull();
    expect(n).toBe(2);
    expect(calls.fetch.every((f) => !f.url.includes(TOKEN))).toBe(true);
  });

  test('「수정 요청」은 없다 — 승인만, 고칠 것은 업체에 직접 (2026-12-07 리허설 F13)', async () => {
    await load({});
    await click($(`[data-cu-act="open"][data-id="${DOC1}"]`));
    expect($('[data-cu-act="reject"]')).toBeNull();
    expect($('[data-cu="reasons"]')).toBeNull();
    expect($('[name="memo"]')).toBeNull();
    expect($('[data-cu-form="decide"] .cu-note').textContent).toContain('업체에 직접 말씀해 주세요');
  });


  test('접근 번호 — 필요한 확인서는 번호 칸부터, 틀리면 서버 글 · 맞으면 본문, 답할 때도 같은 번호를 보낸다', async () => {
    const opened = [];
    const decided = [];
    await load({
      project: () =>
        ok(
          view({
            confirmations: [{ ...view().confirmations[0], pin_required: true }],
          })
        ),
      confirm: (id, body) => {
        opened.push(body);
        if (body.pin !== '1234') return fail(401, 'pin_invalid', '접근 번호가 일치하지 않습니다. (남은 시도 4회)');
        return ok(docBody());
      },
      decide: (id, body) => {
        decided.push(body);
        return ok({ decision: body.decision });
      },
    });
    await click($(`[data-cu-act="open"][data-id="${DOC1}"]`));
    expect(opened).toHaveLength(0); // 번호 칸부터
    expect($('[data-cu-form="pin"] input').getAttribute('inputmode')).toBe('numeric');
    // 빈 번호는 보내지 않는다
    await submit($('[data-cu-form="pin"]'));
    expect(opened).toHaveLength(0);
    $('[data-cu-form="pin"] input').value = '0000';
    await submit($('[data-cu-form="pin"]'));
    expect(opened).toEqual([{ pin: '0000', token: TOKEN }]);
    expect($('[data-cu="pin-err"]').textContent).toBe('접근 번호가 일치하지 않습니다. (남은 시도 4회)');
    $('[data-cu-form="pin"] input').value = '1234';
    await submit($('[data-cu-form="pin"]'));
    expect($('iframe.cu-frame')).not.toBeNull();
    $('[name="signer_name"]').value = '김고객';
    await click($('[data-cu-act="approve"]'));
    expect(decided[0]).toEqual({ decision: 'approved', signer_name: '김고객', memo: '', reasons: [], pin: '1234', token: TOKEN });
  });

  test('번호 표시가 없어도 서버가 401 이면 번호 칸 · 잠김(429) · 기한 지남(410)은 그 글 · 답했거나 기한이 지난 확인서는 답하기 칸 없이', async () => {
    let reply = fail(401, 'pin_required', '접근 번호가 필요합니다');
    await load({ confirm: () => reply });
    await click($(`[data-cu-act="open"][data-id="${DOC1}"]`));
    expect($('[data-cu-form="pin"]')).not.toBeNull();
    expect($('[data-cu="pin-err"]')).toBeNull(); // 처음에는 꾸중하지 않는다
    reply = fail(429, 'locked', '접근 번호를 여러 번 틀려 30분 동안 잠겼습니다.');
    $('[data-cu-form="pin"] input').value = '9999';
    await submit($('[data-cu-form="pin"]'));
    expect($('[data-cu="doc-err"]').textContent).toBe('접근 번호를 여러 번 틀려 30분 동안 잠겼습니다.');
    await click($('[data-cu-act="back"]'));
    reply = fail(410, 'expired', '');
    await click($(`[data-cu-act="open"][data-id="${DOC1}"]`));
    expect($('[data-cu="doc-err"]').textContent).toBe('기한이 지났거나 업체가 거둔 확인서입니다. 업체에 문의해 주세요.');
    await click($('[data-cu-act="back"]'));
    reply = ok(docBody({ decision: 'approved' }));
    await click($(`[data-cu-act="open"][data-id="${DOC1}"]`));
    expect($('[data-cu="done"] h2').textContent).toBe('확인이 끝났습니다');
    expect($('form[data-cu-form="decide"]')).toBeNull();
    await click($('[data-cu-act="back"]'));
    reply = ok(docBody({ expires_at: '2020-01-01T00:00:00Z' }));
    await click($(`[data-cu-act="open"][data-id="${DOC1}"]`));
    expect($('[data-cu="expired"] p').textContent).toBe('답할 수 있는 기한이 지났습니다. 업체에 문의해 주세요.');
    expect($('form[data-cu-form="decide"]')).toBeNull();
  });

  test('뒤로 가기(popstate)로도 진행 화면으로 돌아간다', async () => {
    await load();
    await click($(`[data-cu-act="open"][data-id="${DOC1}"]`));
    expect($('[data-cu="doc"]')).not.toBeNull();
    window.dispatchEvent(new window.PopStateEvent('popstate', { state: null }));
    await flush();
    expect($('[data-cu="doc"]')).toBeNull();
    expect($('[data-cu="head"]')).not.toBeNull();
  });
});

describe('순수 판정', () => {
  test('installOf · canDecide · 시각', async () => {
    await load();
    const C = window.SeganCustomer;
    expect(C.installOf(view())).toMatchObject({ id: INST });
    expect(C.installOf(view({ schedules: { install: { ...view().schedules.install, status: 'cancelled' } } }))).toBeNull();
    expect(C.installOf(view({ schedules: { install: { ...view().schedules.install, id: 'x' } } }))).toBeNull();
    expect(C.canDecide({ decision: null, expires_at: '2026-12-17T00:00:00Z' }, Date.parse('2026-12-04T00:00:00Z'))).toBe(true);
    expect(C.canDecide({ decision: null, expires_at: '2026-12-01T00:00:00Z' }, Date.parse('2026-12-04T00:00:00Z'))).toBe(false);
    expect(C.canDecide({ decision: 'rejected' }, 0)).toBe(false);
    expect(C.kstText('2026-12-09T15:30:00Z')).toBe('12.10 (목) 00:30');
    expect(C.kstDay('2026-12-09T15:30:00Z')).toBe('2026.12.10');
  });
});

// ── 모두 확인 (2026-12-09 대표님 「여러 설계가 같이 발행」 → 질문 창 「한 번에 여러 장」) ─────────
describe('모두 확인', () => {
  const DOC3 = '11111111-1111-4111-8111-111111111113';
  const DOC4 = '11111111-1111-4111-8111-111111111114';
  const two = () =>
    view({
      confirmations: [
        { id: DOC1, title: '싱크대 확인서', sent_at: '2026-12-03T05:00:00Z', expires_at: '2099-12-17T05:00:00Z', status: 'sent', decided_at: null, pin_required: false },
        { id: DOC3, title: '붙박이장 확인서', sent_at: '2026-12-03T05:00:00Z', expires_at: '2099-12-17T05:00:00Z', status: 'sent', decided_at: null, pin_required: false },
        { id: DOC4, title: '신발장 확인서', sent_at: '2026-12-03T05:00:00Z', expires_at: '2099-12-17T05:00:00Z', status: 'sent', decided_at: null, pin_required: true },
      ],
    });

  test('답 안 한 · 번호 없는 확인서가 하나면 단추가 없다 (지금 화면 그대로)', async () => {
    await load({});
    expect($('[data-cu-act="all-open"]')).toBeNull();
  });

  test('둘 이상이면 「모두 확인 (n장)」 → 금액 · 합계 · 번호 확인서 안내, 이름 없이는 보내지 않는다, 보내면 장마다 결과 · 돌아가면 다시 읽는다', async () => {
    const sent = [];
    let n = 0;
    const calls = await load({
      project: () => {
        n++;
        return ok(two());
      },
      pending: () =>
        ok({
          items: [
            { id: DOC1, title: '싱크대 확인서', total: 2200000, expires_at: '2099-12-17T05:00:00Z' },
            { id: DOC3, title: '붙박이장 확인서', total: 1100000, expires_at: '2099-12-17T05:00:00Z' },
          ],
          pin_skipped: 1,
          max: 8,
        }),
      decideAll: (body) => {
        sent.push(body);
        return ok({ results: [{ id: DOC1, ok: true }, { id: DOC3, ok: false, code: 'not_pending', message: '이미 답했거나 새 판이 나온 확인서입니다' }] });
      },
    });
    const btn = $('[data-cu-act="all-open"]');
    expect(btn.textContent).toBe('모두 확인 (2장)');
    await click(btn);
    expect($('[data-cu="head"]')).toBeNull();
    const rows = $$('[data-cu="all-list"] li').map((li) => li.textContent);
    expect(rows[0]).toContain('싱크대 확인서');
    expect(rows[0]).toContain('2,200,000원');
    expect($('[data-cu="all-sum"]').textContent).toBe('3,300,000원');
    expect(document.body.textContent).toContain('접근 번호가 걸린 확인서 1장은 목록에서 한 장씩 열어 확인해 주세요.');
    await click($('[data-cu-act="all-go"]'));
    expect(sent).toHaveLength(0);
    expect($('[data-cu="all-err"]').textContent).toBe('성함을 적어 주세요.');
    $('[data-cu-form="all"] [name="signer_name"]').value = ' 김고객 ';
    await click($('[data-cu-act="all-go"]'));
    expect(sent).toEqual([{ ids: [DOC1, DOC3], signer_name: '김고객', token: TOKEN }]);
    expect($('[data-cu="all-done"] h2').textContent).toBe('1장 확인이 끝났습니다');
    expect($('[data-cu="all-done"]').textContent).toContain('붙박이장 확인서');
    expect($('[data-cu="all-done"]').textContent).toContain('이미 답했거나 새 판이 나온 확인서입니다');
    await click($('[data-cu-act="all-back"]'));
    expect($('[data-cu="head"]')).not.toBeNull();
    expect(n).toBe(2);
    expect(calls.fetch.every((f) => !f.url.includes(TOKEN))).toBe(true);
  });

  test('금액이 없는 확인서는 「금액 없음」 · 합계에 「+ 금액 없음」, 서버가 막으면 그 글', async () => {
    await load({
      project: () => ok(two()),
      pending: () =>
        ok({
          items: [
            { id: DOC1, title: '싱크대 확인서', total: 2200000, expires_at: null },
            { id: DOC3, title: '붙박이장 확인서', total: null, expires_at: null },
          ],
          pin_skipped: 0,
          max: 8,
        }),
      decideAll: () => fail(404, 'not_found', '링크가 없습니다. 업체에 새 링크를 요청해 주세요.'),
    });
    await click($('[data-cu-act="all-open"]'));
    expect($$('[data-cu="all-list"] li')[1].textContent).toContain('금액 없음');
    expect($('[data-cu="all-sum"]').textContent).toBe('2,200,000원 + 금액 없음');
    $('[data-cu-form="all"] [name="signer_name"]').value = '김고객';
    await click($('[data-cu-act="all-go"]'));
    expect($('[data-cu="all-err"]').textContent).toContain('링크가 없습니다');
    expect($('[data-cu-act="all-go"]').disabled).toBe(false);
  });

  // 서버는 한 번에 max(워커 DECIDE_ALL_MAX = 8)장까지만 받는다 — 화면이 pending 답의 max 를 읽어 그 장수씩 잘라 보낸다
  // (2026-12-09 — 9장 이상이면 모두 한 번에 보내 매번 422 였다)
  const many = (n) =>
    Array.from({ length: n }, (_, i) => ({
      id: '33333333-3333-4333-8333-' + String(i + 1).padStart(12, '0'),
      title: '확인서 ' + (i + 1),
      total: 100000,
      expires_at: null,
    }));
  /** 워커와 같다 — 한 번에 8장을 넘으면 422, 아니면 장마다 승인 */
  const worker = (sent, failAt) => (body) => {
    sent.push(body.ids);
    if (body.ids.length > 8) return fail(422, 'validation', '한 번에 8장까지 승인할 수 있습니다');
    if (failAt && sent.length === failAt) return fail(429, 'rate_limited', '요청이 많습니다. 잠시 후 다시 시도해 주세요.');
    return ok({ results: body.ids.map((id) => ({ id, ok: true, decided_at: '2026-12-09T02:00:00Z' })) });
  };
  const go = async () => {
    await click($('[data-cu-act="all-open"]'));
    $('[data-cu-form="all"] [name="signer_name"]').value = '김고객';
    await click($('[data-cu-act="all-go"]'));
  };

  test.each([
    [8, [8]],
    [9, [8, 1]],
    [17, [8, 8, 1]],
  ])('답 안 한 확인서 %i장 — max(8)장씩 잘라 차례로 보내고, 결과는 한 화면에 모은다', async (n, sizes) => {
    const items = many(n);
    const sent = [];
    await load({ project: () => ok(two()), pending: () => ok({ items, pin_skipped: 0, max: 8 }), decideAll: worker(sent) });
    await go();
    expect(sent.map((ids) => ids.length)).toEqual(sizes);
    expect(sent.flat()).toEqual(items.map((x) => x.id));
    expect($('[data-cu="all-done"] h2').textContent).toBe(n + '장 확인이 끝났습니다');
    expect($('[data-cu="all-stopped"]')).toBeNull();
    expect($('[data-cu="all-done"] [role="alert"]')).toBeNull();
  });

  test('17장을 보내다 둘째 묶음에서 막히면 거기서 멈춘다 — 된 장수 · 남은 장수 · 서버 글을 알리고, 돌아가면 다시 읽는다', async () => {
    const items = many(17);
    const sent = [];
    let n = 0;
    await load({
      project: () => {
        n++;
        return ok(two());
      },
      pending: () => ok({ items, pin_skipped: 0, max: 8 }),
      decideAll: worker(sent, 2),
    });
    await go();
    expect(sent.map((ids) => ids.length)).toEqual([8, 8]); // 셋째 묶음은 보내지 않는다
    expect($('[data-cu="all-done"] h2').textContent).toBe('8장 확인이 끝났습니다');
    expect($('[data-cu="all-stopped"]').textContent).toBe('나머지 9장은 아직 확인되지 않았습니다. 진행 화면으로 돌아가 다시 확인해 주세요.');
    expect($('[data-cu="all-done"]').textContent).toContain('요청이 많습니다. 잠시 후 다시 시도해 주세요.');
    expect($('[data-cu-form="all"]')).toBeNull();
    await click($('[data-cu-act="all-back"]'));
    expect(n).toBe(2);
  });

  test('첫 묶음부터 막히면 적는 칸에 그 글 (다시 누를 수 있다) · max 를 모르면 한 번에 보낸다 (예전 그대로)', async () => {
    const sent = [];
    await load({ project: () => ok(two()), pending: () => ok({ items: many(9), pin_skipped: 0, max: 8 }), decideAll: worker(sent, 1) });
    await go();
    expect(sent.map((ids) => ids.length)).toEqual([8]);
    expect($('[data-cu="all-done"]')).toBeNull();
    expect($('[data-cu="all-err"]').textContent).toBe('요청이 많습니다. 잠시 후 다시 시도해 주세요.');
    expect($('[data-cu-act="all-go"]').disabled).toBe(false);

    const once = [];
    await load({ project: () => ok(two()), pending: () => ok({ items: many(3), pin_skipped: 0 }), decideAll: worker(once) });
    await go();
    expect(once.map((ids) => ids.length)).toEqual([3]);
    expect($('[data-cu="all-done"] h2').textContent).toBe('3장 확인이 끝났습니다');
  });

  test('보내는 사이 화면을 떠나면 남은 묶음은 보내지 않는다 — 이미 답이 된 것이 보이게 목록을 다시 읽는다', async () => {
    const sent = [];
    let n = 0;
    let release = null;
    await load({
      project: () => {
        n++;
        return ok(two());
      },
      pending: () => ok({ items: many(9), pin_skipped: 0, max: 8 }),
      decideAll: (body) =>
        new Promise((resolve) => {
          sent.push(body.ids);
          release = () => resolve(ok({ results: body.ids.map((id) => ({ id, ok: true })) }));
        }),
    });
    await go();
    expect(sent).toHaveLength(1);
    await click($('[data-cu-act="all-back"]'));
    expect(n).toBe(1);
    release();
    await flush();
    expect(sent).toHaveLength(1);
    expect(n).toBe(2);
    expect($('[data-cu="head"]')).not.toBeNull();
    // 다시 열 수 있다 (바쁨이 풀렸다)
    await click($('[data-cu-act="all-open"]'));
    expect($('[data-cu-form="all"]')).not.toBeNull();
  });
});
