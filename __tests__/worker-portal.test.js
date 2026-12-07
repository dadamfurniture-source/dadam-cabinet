/**
 * 작업자 포털 화면 (segan/work.html + js/worker-portal.js) — docs/01-plan/worker-portal-contract.md §3 · §4.
 * 2026-11-01 포털을 SEGAN 앱 「작업」 탭(segan/work.html)에도 올렸다. 앱은 공개 전까지 숨겨 두므로(사이트가 segan/ 을
 * 가리키지 않는다) worker.html 은 그대로 두고, 두 본문이 같은지 시험이 본다 — 넘기기는 공개할 때.
 *
 * 순수 함수(상태 고르기 · 카드 · 상세 · 기록 · 신청서)를 먼저 고정하고,
 * 페이지 본문을 jsdom 에 올려 가짜 Supabase · fetch 로 상태별 화면이 뜨는지 본다.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const { version: ASSET_VERSION } = require('../scripts/asset-version.json');
const HTML = fs.readFileSync(path.join(ROOT, 'segan/work.html'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'segan/work.css'), 'utf8');
const OLD = fs.readFileSync(path.join(ROOT, 'worker.html'), 'utf8');
/** 글 안에서 처음 나오는 자리 (없으면 -1) */
const at = (text, mark) => (text.includes(mark) ? text.split(mark)[0].length : -1);
const P = require('../js/worker-portal.js');

const J1 = '11111111-1111-4111-8111-111111111111';
const A1 = '22222222-2222-4222-8222-222222222222';
const AP1 = '33333333-3333-4333-8333-333333333333';
const U1 = '44444444-4444-4444-8444-444444444444';
const U2 = '55555555-5555-4555-8555-555555555555';
const TOKEN = 'TESTtoken_abcdefghijklmnop-0123456789';
const XSS = '<script>alert(1)</script>';
const NOW = Date.parse('2026-10-20T01:00:00Z'); // 10/20(화) 10:00 KST

function card(over) {
  return {
    id: J1, kind: 'install', title: '싱크대 설치', region_label: '테스트시 가구', starts_at: '2026-10-21T00:00:00Z',
    ends_at: '2026-10-21T09:00:00Z', apply_deadline: null, slots: 2, filled: 1, effective_status: 'open', my: {},
    ...over,
  };
}
function detail(over) {
  return { ...card(), detail: '상부장 3칸', site: null, site_note: '현장 주소·연락처는 배정을 수락한 뒤부터 작업이 끝나고 7일까지 열립니다', timeline: [], ...over };
}

describe('esc · 카드 — 사용자 글은 글자로 나온다', () => {
  test('esc 는 꺾쇠 · 따옴표 · & 를 바꾼다', () => {
    expect(P.esc(`${XSS}"'&`)).toBe('&lt;script&gt;alert(1)&lt;/script&gt;&quot;&#39;&amp;');
    expect(P.esc(null)).toBe('');
  });

  test('작업 카드 — 제목 · 지역의 <script> 는 글자, 링크는 #job=<id>', () => {
    const html = P.jobCardHtml(card({ title: XSS, region_label: '<img src=x onerror=alert(1)>' }), NOW);
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain(`href="#job=${J1}"`);
    expect(html).toContain('설치');
    expect(html).toContain('D-1');
    expect(html).toContain('확정 1/2명');
  });

  test('id 가 UUID 가 아니면 카드를 그리지 않는다 (주소에 엉뚱한 값이 섞이지 않게)', () => {
    expect(P.jobCardHtml(card({ id: '"><script>x</script>' }), NOW)).toBe('');
  });

  test('금액은 서버가 준 pay 만 — 없으면 아무 문구도 없다', () => {
    expect(P.payText(null)).toBe('');
    expect(P.payText({ amount: 150000, unit: 'day' })).toBe('150,000원 / 일');
    expect(P.jobCardHtml(card(), NOW)).not.toContain('원');
    expect(P.jobCardHtml(card({ pay: { amount: 150000, unit: 'day' } }), NOW)).toContain('150,000원 / 일');
  });

  test('내 상태 칩 — 배정 > 신청 > 작업 상태', () => {
    expect(P.myStatus(card({ my: { assignment_id: A1, assignment_status: 'offered', application_status: 'applied' } })).text).toBe('초대 받음');
    expect(P.myStatus(card({ my: { application_id: AP1, application_status: 'applied' } })).text).toBe('신청함');
    // 1주차 후속 0 — expired 의 화면 이름은 「지원 종료」 (「신청 마감」 글자는 없앤다)
    expect(P.myStatus(card({ effective_status: 'expired' })).text).toBe('지원 종료');
  });

  test('빈 목록은 탭마다 안내', () => {
    expect(P.jobListHtml([], 'open', NOW)).toContain('모집 중인 작업이 없습니다');
    expect(P.jobListHtml([], 'mine', NOW)).toContain('초대를 받으면');
  });
});

describe('주소 # 읽기 · 로그인 링크', () => {
  test('invite · job · tab 을 읽고, 형식이 틀리면 버린다', () => {
    expect(P.parseHash(`#invite=${TOKEN}`)).toEqual({ invite: TOKEN, job: null, tab: null, badJob: false });
    expect(P.parseHash(`#job=${J1.toUpperCase()}`).job).toBe(J1);
    expect(P.parseHash('#tab=mine').tab).toBe('mine');
    expect(P.parseHash('#tab=admin').tab).toBe(null);
    expect(P.parseHash('#job=../../x').badJob).toBe(true);
    expect(P.parseHash('#invite=<script>').invite).toBe(null);
    expect(P.parseHash('#invite=short').invite).toBe(null);
    expect(P.parseHash('').job).toBe(null);
  });

  test('돌아올 곳은 같은 사이트 상대 경로 + 해시 — login.html?redirect= 에 인코딩해 싣는다', () => {
    expect(P.returnTarget({}, TOKEN)).toBe(`worker.html#invite=${TOKEN}`);
    expect(P.returnTarget({ job: J1 }, null)).toBe(`worker.html#job=${J1}`);
    expect(P.returnTarget({ tab: 'done' }, null)).toBe('worker.html#tab=done');
    expect(P.returnTarget({}, null)).toBe('worker.html');
    expect(P.loginHref(`worker.html#job=${J1}`)).toBe(`login.html?redirect=worker.html%23job%3D${J1}`);
    // 앱 화면 — 돌아올 곳은 segan/work.html, 로그인은 한 칸 위
    expect(P.returnTarget({}, TOKEN, 'segan/work.html')).toBe(`segan/work.html#invite=${TOKEN}`);
    expect(P.returnTarget({ job: J1 }, null, 'segan/work.html')).toBe(`segan/work.html#job=${J1}`);
    expect(P.loginHref(`segan/work.html#job=${J1}`, '../login.html')).toBe(
      `../login.html?redirect=segan%2Fwork.html%23job%3D${J1}`
    );
  });
});

describe('상태별 화면 고르기 (계약 §4)', () => {
  const me = (worker, ready = true) => ({ ready, worker, counts: { open: 0, mine: 0, revision: 0, newEvents: 0 } });
  test.each([
    [{ apiReady: false, session: true, me: me(null) }, 'no_api'],
    [{ apiReady: true, session: null }, 'login'],
    [{ apiReady: true, session: true, me: me(null, false) }, 'not_ready'],
    [{ apiReady: true, session: true, me: me(null) }, 'register'],
    [{ apiReady: true, session: true, me: me({ status: 'pending' }) }, 'pending'],
    [{ apiReady: true, session: true, me: me({ status: 'approved' }) }, 'approved'],
    [{ apiReady: true, session: true, me: me({ status: 'rejected' }) }, 'rejected'],
    [{ apiReady: true, session: true, me: me({ status: 'suspended' }) }, 'suspended'],
  ])('%j → %s', (state, view) => {
    expect(P.selectView(state)).toBe(view);
  });

  test('처음 탭 — 주소의 탭, 없으면 내 작업이 있을 때 내 작업', () => {
    expect(P.defaultTab({ tab: 'done' }, { mine: 3 })).toBe('done');
    expect(P.defaultTab({}, { mine: 2 })).toBe('mine');
    expect(P.defaultTab({}, { mine: 0 })).toBe('open');
  });

  test('탭 줄 — 건수, 보완요청 · 새 소식은 탭 아래 한 줄, 지금 탭에 aria-current', () => {
    const html = P.tabsHtml('mine', { open: 3, mine: 2, revision: 1, newEvents: 4 });
    expect(html).toContain('href="#tab=open"');
    expect(html).toMatch(/모집중<\/span><span class="n">3<\/span>/);
    expect(html).toMatch(/내 작업<\/span><span class="n">2<\/span>/);
    expect(html).toContain('보완요청 1건 · 새 소식 4건');
    expect(html).toMatch(/class="tab on" aria-current="page"><span>내 작업/);
    const empty = P.tabsHtml('open', {});
    expect(empty).not.toContain('class="n"');
    expect(empty).not.toContain('tab-note');
  });
});

describe('신청서 (POST /work/register · /work/claim-invite)', () => {
  const ok = { display_name: ' 테스트 작업자 ', phone: '010-0000-0000', kinds: ['install', 'as', 'install', 'bogus'], region_label: '테스트시', consent: true, photo_consent: false };

  test('정상 — 값을 다듬고 동의 버전을 붙인다. 주민번호 · 계좌 칸은 없다', () => {
    const { body, errors } = P.registrationBody(ok, null);
    expect(errors).toEqual([]);
    expect(body).toEqual({
      display_name: '테스트 작업자', phone: '010-0000-0000', kinds: ['install', 'as'], region_label: '테스트시',
      consent_version: P.CONSENT_VERSION, photo_consent: false,
    });
    expect(P.CONSENT_VERSION.length).toBeLessThanOrEqual(40);
  });

  test('필수 동의 · 이름 · 작업 종류가 없으면 막는다', () => {
    const { errors } = P.registrationBody({ ...ok, display_name: '', kinds: [], consent: false }, null);
    expect(errors.join(' ')).toMatch(/이름/);
    expect(errors.join(' ')).toMatch(/작업 종류/);
    expect(errors.join(' ')).toMatch(/동의/);
  });

  test('휴대폰 형식 · 글자 수', () => {
    expect(P.registrationBody({ ...ok, phone: '010-abc' }, null).errors.join(' ')).toMatch(/휴대폰/);
    expect(P.registrationBody({ ...ok, display_name: 'x'.repeat(31) }, null).errors.join(' ')).toMatch(/30자/);
    expect(P.registrationBody({ ...ok, phone: '' }, null).body.phone).toBe(null);
  });

  test('초대로 오면 token 을 싣고, 작업 종류는 초대 프리셋에 맡길 수 있다', () => {
    const { body, errors } = P.registrationBody({ ...ok, kinds: [] }, TOKEN);
    expect(errors).toEqual([]);
    expect(body.token).toBe(TOKEN);
    expect(body.consent_version).toBe(P.CONSENT_VERSION);
  });
});

describe('작업 상세에서 할 수 있는 일 (서버 조건과 같다)', () => {
  const acts = (my, eff = 'open', kind = 'install') => P.availableActions(detail({ my, effective_status: eff, kind }));

  test('모집중 · 신청 없음 → 신청만', () => {
    expect(acts({})).toMatchObject({ apply: true, withdraw: false, start: false, reports: [] });
    expect(acts({}, 'expired').apply).toBe(false);
  });
  test('신청 대기 → 철회', () => {
    expect(acts({ application_id: AP1, application_status: 'applied' })).toMatchObject({ apply: false, withdraw: true });
  });
  test('초대 받음 → 수락 · 거절', () => {
    expect(acts({ assignment_id: A1, assignment_status: 'offered' }, 'filled')).toMatchObject({ confirm: true, decline: true, start: false, reports: [] });
  });
  test('확정 → 시작 · 포기 · 진행/문제 보고', () => {
    expect(acts({ assignment_id: A1, assignment_status: 'confirmed' }, 'filled')).toMatchObject({ start: true, release: true, reports: ['progress', 'issue'] });
  });
  test('작업 중 · 보완요청 → 완료 보고까지', () => {
    expect(acts({ assignment_id: A1, assignment_status: 'started' }, 'in_progress')).toMatchObject({ release: true, reports: ['progress', 'issue', 'result'] });
    expect(acts({ assignment_id: A1, assignment_status: 'revision' }, 'in_progress')).toMatchObject({ release: false, reports: ['progress', 'issue', 'result'] });
  });
  test('완료 뒤에도 추가 보고 (★5 가) — 완료 보고는 다시 못 한다', () => {
    expect(acts({ assignment_id: A1, assignment_status: 'accepted' }, 'done').reports).toEqual(['progress', 'issue']);
    expect(acts({ assignment_id: A1, assignment_status: 'submitted' }, 'review').reports).toEqual(['progress', 'issue']);
  });
  test('닫히거나 취소된 작업 · 포기한 배정 → 아무것도 못 한다', () => {
    expect(acts({ assignment_id: A1, assignment_status: 'accepted' }, 'closed').reports).toEqual([]);
    expect(acts({ assignment_id: A1, assignment_status: 'confirmed' }, 'cancelled')).toMatchObject({ start: false, release: false, reports: [] });
    expect(acts({ assignment_id: A1, assignment_status: 'released' }, 'open')).toMatchObject({ apply: false, reports: [] });
  });
});

describe('작업 상세 · 기록', () => {
  test('현장 주소 대신 site_note — 주소 · 연락처 칸이 없다', () => {
    const html = P.jobDetailHtml(detail({ my: { assignment_id: A1, assignment_status: 'confirmed' }, order_no: 'TEST-0001', customer_masked: '테*' }), NOW, 'mine');
    expect(html).toContain('현장 주소·연락처는 배정을 수락한 뒤부터 작업이 끝나고 7일까지 열립니다');
    expect(html).toContain('TEST-0001');
    expect(html).toContain('테*');
    expect(html).not.toMatch(/주소<\/dt>|연락처<\/dt>/);
    expect(html).toContain('href="#tab=mine"');
    expect(html).toContain('data-act="start"');
    expect(html).toContain('data-form="release"');
  });

  test('site_note 가 비면 계약 문구로 채운다', () => {
    expect(P.jobDetailHtml(detail({ site_note: undefined }), NOW, 'open')).toContain(P.SITE_NOTE);
  });

  test('상세의 제목 · 내용 · 가린 이름도 글자로', () => {
    const html = P.jobDetailHtml(detail({ title: XSS, detail: XSS, customer_masked: XSS, my: { assignment_id: A1, assignment_status: 'confirmed' } }), NOW, 'mine');
    expect(html).not.toContain('<script>');
    expect(html.match(/&lt;script&gt;/g).length).toBe(3);
  });

  test('모집중 · 신청 없음 → 신청 양식 (메모 300자)', () => {
    const html = P.jobDetailHtml(detail(), NOW, 'open');
    expect(html).toContain('data-form="apply"');
    expect(html).toContain('maxlength="300"');
    expect(html).not.toContain('작업 기록'); // 배정 전에는 기록 칸이 없다
  });

  test('완료 보고 안내 — 설치 · A/S 는 검수, 조립은 바로 완료', () => {
    const my = { assignment_id: A1, assignment_status: 'started' };
    expect(P.jobDetailHtml(detail({ my, kind: 'install' }), NOW, 'mine')).toContain('회사가 검수한 뒤');
    expect(P.jobDetailHtml(detail({ my, kind: 'assembly' }), NOW, 'mine')).toContain('바로 완료로 기록됩니다');
  });

  test('기록 — 회사 정정은 「회사 정정」으로 표시하고 원래 기록을 가리킨다. 본문은 글자로', () => {
    const tl = [
      { id: U1, assignment_id: A1, author_role: 'worker', kind: 'progress', body: `수평 맞춤 ${XSS}`, issue_chips: [], amends_id: null, created_at: '2026-10-21T02:00:00Z' },
      { id: U2, assignment_id: A1, author_role: 'company', kind: 'correction', body: '수량 3 → 4', issue_chips: [], amends_id: U1, created_at: '2026-10-21T05:30:00Z' },
      { id: 'x', assignment_id: null, author_role: 'company', kind: 'note', body: '공지', issue_chips: [], amends_id: null, created_at: '2026-10-21T06:00:00Z' },
    ];
    const html = P.timelineHtml(tl);
    expect(html).toContain('내 보고 · 진행 보고');
    expect(html).toContain('회사 정정');
    expect(html).toContain('회사 메모');
    expect(html).toContain('진행 보고 10/21(수) 11:00 을(를) 바로잡은 기록');
    expect(html).toContain('원래 기록은 그대로');
    expect(html).not.toContain('<script>');
    expect(P.timelineHtml([])).toContain('아직 기록이 없습니다');
  });

  test('내 정보 — 이름은 글자로, 받지 않는 정보 안내', () => {
    const html = P.workerInfoHtml({ id: 'w', status: 'approved', display_name: XSS, phone: null, kinds: ['install', 'assembly'], region_label: null, photo_consent: true, consent_version: P.CONSENT_VERSION });
    expect(html).not.toContain('<script>');
    expect(html).toContain('설치 · 조립 추가 인원');
    expect(html).toContain('주민등록번호 · 계좌는 받지 않습니다');
    expect(html).toContain('data-act="logout"');
  });
});

describe('segan/work.html — 머리 · 신청서', () => {
  test('noindex · no-referrer · 스크립트 ?v= · 돌아올 곳 · 로그인 주소 · 꾸밈은 work.css 의 #workerApp 안', () => {
    // 앱 화면은 SEGAN 페이지 공통 숨김 표시 (segan-app-install 시험), 참조자는 보내지 않는다
    expect(HTML).toMatch(/<meta name="robots" content="noindex,nofollow" \/>/);
    expect(HTML).toMatch(/<meta name="referrer" content="no-referrer" \/>/);
    expect(HTML).toMatch(/<script src="\.\.\/js\/worker-portal\.js\?v=\d+"><\/script>/);
    expect(HTML).toContain('id="workerApp" data-page="segan/work.html" data-login="../login.html"');
    expect(HTML).toContain('href="../login.html?redirect=segan%2Fwork.html"');
    expect(HTML).toContain('<body class="sg-app" data-tab="work">');
    expect(CSS).toMatch(/max-width: 560px/);
    // 규칙마다 #workerApp 안 — 앱 셸의 머리 · 탭 · 바닥글과 섞이지 않는다
    const selectors = [...CSS.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(^|\})\s*([^{}]+)\{/g)].map((m) => m[2].trim());
    expect(selectors.length).toBeGreaterThan(20);
    for (const s of selectors) for (const one of s.split(',')) expect(one.trim().startsWith('#workerApp')).toBe(true);
  });

  test('worker.html 과 앱 「작업」 탭의 포털 본문이 같다 — 다른 것은 돌아올 곳 · 로그인 주소 · 마이페이지 · 제목뿐', () => {
    // 빈칸 · 줄바꿈 차이는 무시한다 (코드 모양 정리가 줄을 다르게 나눠도 같은 본문)
    const norm = (s) => s.replace(/\s+/g, ' ').replace(/>\s+/g, '>').replace(/\s+</g, '<').trim();
    const oldStart = at(OLD, '<div class="wrap" id="workerApp">');
    const oldEnd = at(OLD, '<script src="js/worker-portal.js');
    const appStart = at(HTML, '<div class="wrap" id="workerApp"');
    const appEnd = at(HTML, '<!-- 작업자 포털 끝 -->');
    expect(oldStart).toBeGreaterThan(0);
    expect(appStart).toBeGreaterThan(0);
    const app = norm(HTML.slice(appStart, appEnd))
      .replace('<div class="wrap" id="workerApp" data-page="segan/work.html" data-login="../login.html" data-mypage="me.html">', '<div class="wrap" id="workerApp">')
      .replace('<h1 class="sg-h1">작업</h1>', '<h1>다담 작업자</h1>')
      .replace('href="../login.html?redirect=segan%2Fwork.html"', 'href="login.html?redirect=worker.html"');
    expect(app).toBe(norm(OLD.slice(oldStart, oldEnd)));
    // 사이트 쪽 worker.html 은 앱을 가리키지 않는다 (숨김)
    expect(OLD).not.toMatch(/segan\//i);
  });

  test('신청서 — 수집 항목 · 목적 · 주민번호/계좌 안내 · 사진 동의 따로, 받지 않는 칸 없음', () => {
    expect(HTML).toContain('이름 · 휴대폰(선택) · 작업 종류 · 활동 지역');
    expect(HTML).toContain('주민등록번호 · 계좌는 받지 않습니다');
    expect(HTML).toMatch(/name="consent"/);
    expect(HTML).toMatch(/name="photo_consent"/);
    // 작업자 종류 — 일곱 (서버 WORKER_KINDS · DB 0065: 설치 · A/S · 조립 · 재단 · 엣지 · 철거 + DB 0066: 납품)
    P.WORKER_KINDS.forEach((k) => expect(HTML).toContain(`name="kind_${k}" value="${k}" data-kind`));
    expect([...P.WORKER_KINDS]).toEqual(['install', 'as', 'assembly', 'cutting', 'edge', 'demolition', 'delivery']);
    expect(HTML).not.toMatch(/name="(rrn|resident|ssn|bank|account|account_no)"/i);
  });

  test('글자는 16px 이상', () => {
    const sizes = [...CSS.matchAll(/font-size:\s*(\d+)px/g)].map((m) => Number(m[1]));
    expect(sizes.length).toBeGreaterThan(5);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(16);
  });
});

// ── 페이지를 jsdom 에 올려 본다 ──
// 본문 = <body> 다음부터 페이지 스크립트 앞까지 (못 찾으면 시험이 바로 깨지게 한다)
const BODY_START = at(HTML, '<!-- 작업자 포털 시작');
const BODY_END = at(HTML, '<!-- 작업자 포털 끝 -->');
if (BODY_START < 0 || BODY_END < BODY_START) throw new Error('segan/work.html 포털 경계를 찾지 못했습니다');
const BODY = HTML.slice(BODY_START, BODY_END);
const API = 'https://api.test';
const flush = () => new Promise((r) => setTimeout(r, 0));
async function settle() {
  for (let i = 0; i < 15; i++) await flush();
}

// 앞 시험의 start() 가 단 hashchange 듣개 — 다음 mount 전에 뗀다 (안 떼면 주소를 바꿀 때 옛 화면들도 같이 다시 그린다)
const LIVE_HASH_LISTENERS = [];
function startPortal() {
  LIVE_HASH_LISTENERS.splice(0).forEach((fn) => window.removeEventListener('hashchange', fn));
  const orig = window.addEventListener;
  window.addEventListener = function (type, fn, o) {
    if (type === 'hashchange') LIVE_HASH_LISTENERS.push(fn);
    return orig.call(this, type, fn, o);
  };
  try {
    P.start();
  } finally {
    window.addEventListener = orig;
  }
}

function mount({ session = true, routes = {}, hash = '' } = {}) {
  document.body.innerHTML = BODY;
  window.history.replaceState(null, '', `/segan/work.html${hash}`);
  window.DADAM_CONFIG = { supabase: { url: 'https://sb.test', anonKey: 'anon' }, workflowApi: { url: API } };
  window.supabase = {
    createClient: () => ({
      auth: {
        getSession: async () => ({ data: { session: session ? { access_token: 'jwt-test', user: { id: 'u' } } : null } }),
        signOut: async () => ({}),
      },
    }),
  };
  window.scrollTo = jest.fn();
  window.confirm = jest.fn(() => true);
  const calls = [];
  global.fetch = jest.fn(async (url, opts = {}) => {
    const p = url.replace(API, '');
    const method = opts.method || 'GET';
    const call = { method, path: p, body: typeof opts.body === 'string' ? JSON.parse(opts.body) : opts.body || null, auth: opts.headers && opts.headers.Authorization, type: opts.headers && opts.headers['Content-Type'] };
    if (opts.headers && opts.headers['X-Worker-Token']) call.worker = opts.headers['X-Worker-Token'];
    calls.push(call);
    const hit = routes[`${method} ${p}`];
    const r = typeof hit === 'function' ? hit() : hit;
    if (!r) return { ok: false, status: 404, json: async () => ({ success: false, message: 'Not found' }) };
    const status = r.status || 200;
    return { ok: status < 400, status, json: async () => (status < 400 ? { success: true, data: r.data } : { success: false, message: r.message }) };
  });
  startPortal();
  return calls;
}
const visible = (id) => !document.getElementById(id).hidden;
const COUNTS = { open: 1, mine: 1, revision: 0, newEvents: 0 };

describe('페이지 — 상태별 화면', () => {
  beforeEach(() => sessionStorage.clear());

  test('미로그인 + 초대 링크 → 로그인 안내, 토큰은 sessionStorage, 로그인 링크가 돌아올 곳을 싣는다', async () => {
    const calls = mount({ session: false, hash: `#invite=${TOKEN}` });
    await settle();
    expect(visible('viewLogin')).toBe(true);
    expect(visible('loginInviteNote')).toBe(true);
    expect(sessionStorage.getItem(P.INVITE_KEY)).toBe(TOKEN);
    expect(document.getElementById('loginLink').getAttribute('href')).toBe(
      `../login.html?redirect=${encodeURIComponent(`segan/work.html#invite=${TOKEN}`)}`
    );
    expect(calls).toEqual([]);
  });

  test('로그인 + 작업자 아님 + 보관된 초대 → 초대 신청서, 보내면 claim-invite 에 토큰 · 동의 버전', async () => {
    sessionStorage.setItem(P.INVITE_KEY, TOKEN);
    const calls = mount({
      routes: {
        'GET /work/me': { data: { ready: true, worker: null, counts: {} } },
        'POST /work/claim-invite': { status: 201, data: { id: 'w', status: 'pending', display_name: '테스트 작업자', kinds: ['install'], region_label: null } },
      },
    });
    await settle();
    expect(visible('viewRegister')).toBe(true);
    expect(visible('regInviteNote')).toBe(true);
    const f = document.getElementById('regForm');
    f.elements.display_name.value = '테스트 작업자';
    f.elements.consent.checked = true;
    f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    const claim = calls.find((c) => c.path === '/work/claim-invite');
    expect(claim.body).toMatchObject({ token: TOKEN, display_name: '테스트 작업자', consent_version: P.CONSENT_VERSION, photo_consent: false });
    expect(claim.auth).toBe('Bearer jwt-test');
    expect(sessionStorage.getItem(P.INVITE_KEY)).toBe(null);
    expect(visible('viewPending')).toBe(true);
  });

  test('동의 안 하면 보내지 않는다', async () => {
    const calls = mount({ routes: { 'GET /work/me': { data: { ready: true, worker: null, counts: {} } } } });
    await settle();
    const f = document.getElementById('regForm');
    f.elements.display_name.value = '테스트';
    f.querySelector('input[value="install"]').checked = true;
    f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(calls.some((c) => c.path === '/work/register')).toBe(false);
    expect(document.getElementById('alert').textContent).toMatch(/동의/);
  });

  test('표가 아직 없으면(ready:false) 준비 중', async () => {
    mount({ routes: { 'GET /work/me': { data: { ready: false, worker: null, counts: {} } } } });
    await settle();
    expect(visible('viewNotReady')).toBe(true);
  });

  test('승인 대기 → 대기 화면 (이름은 글자로)', async () => {
    mount({ routes: { 'GET /work/me': { data: { ready: true, worker: { id: 'w', status: 'pending', display_name: XSS, kinds: ['as'] }, counts: {} } } } });
    await settle();
    expect(visible('viewPending')).toBe(true);
    expect(document.getElementById('pendingInfo').innerHTML).not.toContain('<script>');
    expect(document.getElementById('pendingInfo').textContent).toContain(XSS);
  });

  test('승인 작업자 → 탭 + 내 작업 목록 (제목은 글자로)', async () => {
    const calls = mount({
      routes: {
        'GET /work/me': { data: { ready: true, worker: { id: 'w', status: 'approved', display_name: '테스트 작업자', kinds: ['install'] }, counts: COUNTS } },
        'GET /work/jobs?tab=mine': { data: { items: [card({ title: XSS, my: { assignment_id: A1, assignment_status: 'confirmed' } })] } },
      },
    });
    await settle();
    expect(visible('viewApp')).toBe(true);
    expect(document.querySelector('.tab.on').textContent).toContain('내 작업');
    const body = document.getElementById('appBody');
    expect(body.querySelector('script')).toBe(null);
    expect(body.textContent).toContain(XSS);
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(['GET /work/me', 'GET /work/jobs?tab=mine']);
  });

  test('작업 상세 #job= → 시작 누르면 POST start 후 다시 그린다', async () => {
    const confirmed = detail({ effective_status: 'filled', my: { assignment_id: A1, assignment_status: 'confirmed' } });
    const started = detail({ effective_status: 'in_progress', my: { assignment_id: A1, assignment_status: 'started' } });
    let state = confirmed;
    const calls = mount({
      hash: `#job=${J1}`,
      routes: {
        'GET /work/me': { data: { ready: true, worker: { id: 'w', status: 'approved', display_name: '테스트', kinds: ['install'] }, counts: COUNTS } },
        [`GET /work/jobs/${J1}`]: () => ({ data: state }),
        [`POST /work/assignments/${A1}/start`]: () => {
          state = started;
          return { data: { id: A1, status: 'started' } };
        },
      },
    });
    await settle();
    expect(document.getElementById('appBody').textContent).toContain('현장 주소·연락처는 배정을 수락한 뒤부터 작업이 끝나고 7일까지 열립니다');
    document.querySelector('[data-act="start"]').click();
    await settle();
    expect(calls.some((c) => c.method === 'POST' && c.path === `/work/assignments/${A1}/start`)).toBe(true);
    expect(document.querySelector('[data-form="report"] input[value="result"]')).not.toBe(null);
  });

  test('포기는 사유가 있어야 보낸다', async () => {
    const calls = mount({
      hash: `#job=${J1}`,
      routes: {
        'GET /work/me': { data: { ready: true, worker: { id: 'w', status: 'approved', display_name: '테스트', kinds: ['install'] }, counts: COUNTS } },
        [`GET /work/jobs/${J1}`]: { data: detail({ effective_status: 'filled', my: { assignment_id: A1, assignment_status: 'confirmed' } }) },
        [`POST /work/assignments/${A1}/release`]: { data: { id: A1, status: 'released' } },
      },
    });
    await settle();
    const form = document.querySelector('[data-form="release"]');
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(calls.some((c) => c.path.endsWith('/release'))).toBe(false);
    form.elements.reason.value = '테스트 사유';
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(calls.find((c) => c.path.endsWith('/release')).body).toEqual({ reason: '테스트 사유' });
  });
});

// ── 1주차 후속 (2026-10-20, 계약 머리 "1주차 후속" 절) ──

describe('지원 종료일 — 형식 · 꼬리표 (KST, 날짜 경계)', () => {
  const at = (iso) => Date.parse(iso);

  test('형식은 한국 시간 "10/25(일) 18:00"', () => {
    expect(P.fmtDateTime('2026-10-25T09:00:00Z')).toBe('10/25(일) 18:00');
    // UTC 로는 10/20 이지만 한국은 10/21 0시
    expect(P.fmtDateTime('2026-10-20T15:00:00Z')).toBe('10/21(수) 00:00');
  });

  test.each([
    ['2026-10-25T09:00:00Z', NOW, 'D-5'],
    ['2026-10-20T09:00:00Z', NOW, '오늘 종료'], // 같은 날 18:00, 지금 10:00
    ['2026-10-20T14:59:00Z', NOW, '오늘 종료'], // 같은 날 23:59
    ['2026-10-20T15:00:00Z', NOW, 'D-1'], // 다음 날 00:00 — UTC 로는 같은 날이지만 한국 날짜로 하루 뒤
    ['2026-10-20T01:00:00Z', NOW, '오늘 종료'], // 지금과 같은 시각은 아직 안 지남 (서버 expired = 지원 종료일 < 지금)
    ['2026-10-20T00:59:00Z', NOW, '지원 종료'], // 1분 전
    ['2026-10-18T09:00:00Z', NOW, '지원 종료'],
    ['2026-10-20T15:30:00Z', at('2026-10-20T14:30:00Z'), 'D-1'], // 밤 23:30 에 본 다음 날 00:30 — 한 시간 남아도 D-1
    ['2026-10-20T14:45:00Z', at('2026-10-20T14:30:00Z'), '오늘 종료'],
    ['2026-10-21T10:00:00Z', at('2026-10-20T16:00:00Z'), '오늘 종료'], // 한국 10/21 01:00 에 본 10/21 19:00 (UTC 날짜는 다르다)
  ])('%s (지금 %s) → %s', (iso, now, tag) => {
    expect(P.deadlineTag(iso, now)).toBe(tag);
  });

  test('지원 종료일이 없거나 이상하면 꼬리표 없음 · 지나지 않음', () => {
    expect(P.deadlineTag(null, NOW)).toBe('');
    expect(P.deadlineTag('nope', NOW)).toBe('');
    expect(P.deadlinePassed(null, NOW)).toBe(false);
    expect(P.deadlinePassed('2026-10-20T00:59:00Z', NOW)).toBe(true);
    expect(P.deadlinePassed('2026-10-20T01:00:00Z', NOW)).toBe(false);
  });

  test('꼬리표 HTML — 오늘 종료 · 지원 종료는 눈에 띄는 칸', () => {
    expect(P.deadlineTagHtml('오늘 종료')).toBe('<span class="dl-tag dl-today">오늘 종료</span>');
    expect(P.deadlineTagHtml('지원 종료')).toContain('dl-over');
    expect(P.deadlineTagHtml('D-3')).toContain('dl-days');
    expect(P.deadlineTagHtml('')).toBe('');
  });
});

describe('지원 종료일 — 카드 · 상세 · 신청 버튼', () => {
  test('모집중 카드 — "지원 종료일 10/25(일) 18:00 · D-5", 없으면 줄이 없다', () => {
    const html = P.jobCardHtml(card({ apply_deadline: '2026-10-25T09:00:00Z' }), NOW, 'open');
    expect(html).toContain('지원 종료일 10/25(일) 18:00 · <span class="dl-tag dl-days">D-5</span>');
    expect(P.jobCardHtml(card(), NOW, 'open')).not.toContain('지원 종료일');
  });

  test('모집중 카드 — 오늘 종료는 눈에 띄게', () => {
    const html = P.jobListHtml([card({ apply_deadline: '2026-10-20T09:00:00Z' })], 'open', NOW);
    expect(html).toContain('지원 종료일 10/20(화) 18:00 · <span class="dl-tag dl-today">오늘 종료</span>');
  });

  test('내 작업 · 완료 카드에는 지원 종료일 줄이 없다', () => {
    const c = card({ apply_deadline: '2026-10-25T09:00:00Z', my: { assignment_id: A1, assignment_status: 'confirmed' } });
    expect(P.jobCardHtml(c, NOW, 'mine')).not.toContain('지원 종료일');
    expect(P.jobListHtml([c], 'done', NOW)).not.toContain('지원 종료일');
  });

  test('상세 사실 행 「지원 종료일」 — 없으면 "정하지 않음 (정원이 차면 마감)"', () => {
    const none = P.jobDetailHtml(detail(), NOW, 'open');
    expect(none).toContain('<dt>지원 종료일</dt><dd>정하지 않음 (정원이 차면 마감)</dd>');
    expect(none).not.toContain('신청 마감');
    const some = P.jobDetailHtml(detail({ apply_deadline: '2026-10-23T09:00:00Z' }), NOW, 'open');
    expect(some).toContain('<dt>지원 종료일</dt><dd>10/23(금) 18:00 · <span class="dl-tag dl-days">D-3</span></dd>');
  });

  test('상세 꼬리표는 모집중 · 지원 종료 작업에만 (인원이 찼으면 날짜만)', () => {
    const filled = P.jobDetailHtml(detail({ apply_deadline: '2026-10-23T09:00:00Z', effective_status: 'filled', my: { assignment_id: A1, assignment_status: 'confirmed' } }), NOW, 'mine');
    expect(filled).toContain('<dt>지원 종료일</dt><dd>10/23(금) 18:00</dd>');
    const expired = P.jobDetailHtml(detail({ apply_deadline: '2026-10-19T09:00:00Z', effective_status: 'expired' }), NOW, 'open');
    expect(expired).toContain('<span class="dl-tag dl-over">지원 종료</span>');
  });

  test('화면 시각으로 지났으면 신청 양식 대신 잠긴 「지원 종료」 버튼 (서버가 아직 open 이라고 해도)', () => {
    const d = detail({ apply_deadline: '2026-10-20T00:30:00Z', effective_status: 'open' });
    expect(P.availableActions(d, { nowMs: NOW })).toMatchObject({ apply: false, applyEnded: true });
    const html = P.jobDetailHtml(d, NOW, 'open');
    expect(html).not.toContain('data-form="apply"');
    expect(html).toContain('<button type="button" class="big" disabled>지원 종료</button>');
    expect(html).toContain('지원 종료일이 지났습니다.');
    // 상태 칩도 화면 시각을 따른다 — 「모집중」 칩과 「지원 종료」 꼬리표가 엇갈리지 않게
    expect(html).toContain('<span class="chip t-off">지원 종료</span>');
    expect(html).not.toContain('모집중');
    expect(P.jobCardHtml(card({ apply_deadline: '2026-10-20T00:30:00Z' }), NOW, 'open')).toContain('<span class="chip t-off">지원 종료</span>');
    // 아직 전이면 신청 양식
    expect(P.jobDetailHtml(detail({ apply_deadline: '2026-10-20T09:00:00Z' }), NOW, 'open')).toContain('data-form="apply"');
  });

  test('서버가 expired 로 준 작업도 잠긴 「지원 종료」 — 신청 · 배정이 있으면 버튼 없음', () => {
    expect(P.availableActions(detail({ effective_status: 'expired' }), { nowMs: NOW })).toMatchObject({ apply: false, applyEnded: true });
    expect(P.availableActions(detail({ effective_status: 'expired', my: { application_id: AP1, application_status: 'applied' } }), { nowMs: NOW }))
      .toMatchObject({ applyEnded: false, withdraw: true });
  });
});

describe('정지된 작업자 — 새 신청 · 수락만 막는다 (순수)', () => {
  const opts = { nowMs: NOW, suspended: true };

  test('탭 — 모집중이 없고 기본은 내 작업 (주소가 #tab=open 이어도)', () => {
    expect(P.tabsFor(true).map((t) => t.key)).toEqual(['mine', 'done', 'me']);
    const html = P.tabsHtml('mine', { open: 3, mine: 1 }, true);
    expect(html).not.toContain('#tab=open');
    expect(html).not.toContain('모집중');
    expect(P.defaultTab({}, { mine: 0 }, true)).toBe('mine');
    expect(P.defaultTab({ tab: 'open' }, { mine: 0 }, true)).toBe('mine');
    expect(P.defaultTab({ tab: 'done' }, { mine: 0 }, true)).toBe('done');
    expect(P.isSuspended({ worker: { status: 'suspended' } })).toBe(true);
    expect(P.isSuspended({ worker: { status: 'approved' } })).toBe(false);
  });

  test('초대 받음 → 수락은 없고 거절은 있다', () => {
    const d = detail({ effective_status: 'filled', my: { assignment_id: A1, assignment_status: 'offered' } });
    expect(P.availableActions(d, opts)).toMatchObject({ confirm: false, decline: true });
    const html = P.jobDetailHtml(d, NOW, 'mine', { suspended: true });
    expect(html).not.toContain('data-act="confirm"');
    expect(html).toContain('data-form="decline"');
    expect(html).toContain('계정이 정지되어 수락할 수 없습니다');
  });

  test('모집중 작업에 신청 버튼이 없다 (잠긴 버튼도 없다)', () => {
    const html = P.jobDetailHtml(detail(), NOW, 'open', { suspended: true });
    expect(P.availableActions(detail(), opts)).toMatchObject({ apply: false, applyEnded: false });
    expect(html).not.toContain('data-form="apply"');
    expect(html).not.toContain('disabled>지원 종료');
    expect(html).toContain('href="#tab=mine"'); // 모집중 탭이 없으니 돌아갈 곳은 내 작업
  });

  test('나머지는 그대로 — 철회 · 시작 · 포기 · 보고', () => {
    expect(P.availableActions(detail({ my: { application_id: AP1, application_status: 'applied' } }), opts).withdraw).toBe(true);
    expect(P.availableActions(detail({ effective_status: 'filled', my: { assignment_id: A1, assignment_status: 'confirmed' } }), opts))
      .toMatchObject({ start: true, release: true, reports: ['progress', 'issue'] });
    expect(P.availableActions(detail({ effective_status: 'in_progress', my: { assignment_id: A1, assignment_status: 'started' } }), opts).reports)
      .toEqual(['progress', 'issue', 'result']);
  });
});

describe('지난 작업(완료) 탭 — 거절 배정의 사유', () => {
  test('작업이 마감 · 취소돼 끝난 초대 — 칩은 배정 상태 그대로 「거절함」, 서버 사유를 "사유:" 줄로 (문구 글자로 판별하지 않는다)', () => {
    const closed = card({ effective_status: 'closed', my: { assignment_id: A1, assignment_status: 'declined', release_reason: '작업이 마감돼 초대가 끝났습니다' } });
    const html = P.jobListHtml([closed], 'done', NOW);
    expect(html).toContain('거절함');
    expect(html).not.toContain('초대 끝남');
    expect(html).toContain('<div class="jd reason">사유: 작업이 마감돼 초대가 끝났습니다</div>');
    expect(html).not.toContain('거절 사유');
    const cancelled = card({ effective_status: 'cancelled', my: { assignment_id: A1, assignment_status: 'declined', release_reason: '작업이 취소돼 초대가 끝났습니다' } });
    expect(P.jobListHtml([cancelled], 'done', NOW)).toContain('사유: 작업이 취소돼 초대가 끝났습니다');
    // 상세 한 줄은 작업 상태로 (취소 · 종료) — 사유 글자에 기대지 않는다
    expect(P.stateText(cancelled)).toBe('취소된 작업입니다.');
    expect(P.stateText(closed)).toBe('종료된 작업입니다.');
    expect(P.isAutoDeclined).toBeUndefined();
    expect(P.AUTO_DECLINE_REASONS).toBeUndefined();
  });

  test('서버 문구가 조금 바뀌어도 화면은 같다 — 칩 「거절함」 + "사유:" 줄', () => {
    const changed = card({ effective_status: 'closed', my: { assignment_id: A1, assignment_status: 'declined', release_reason: '작업이 마감되어 초대가 끝났습니다' } });
    const exact = card({ effective_status: 'closed', my: { assignment_id: A1, assignment_status: 'declined', release_reason: '작업이 마감돼 초대가 끝났습니다' } });
    const strip = (h) => h.replace(/작업이 마감(돼|되어) 초대가 끝났습니다/, '#');
    expect(strip(P.jobCardHtml(changed, NOW, 'done'))).toBe(strip(P.jobCardHtml(exact, NOW, 'done')));
    expect(P.myStatus(exact, NOW)).toEqual(P.myStatus(changed, NOW));
    expect(P.stateText(exact)).toBe(P.stateText(changed));
  });

  test('내가 거절한 초대는 「거절함」 + 사유 (글자로)', () => {
    const mine = card({ effective_status: 'filled', my: { assignment_id: A1, assignment_status: 'declined', release_reason: XSS } });
    const html = P.jobCardHtml(mine, NOW, 'done');
    expect(html).toContain('거절함');
    expect(html).toContain('사유: &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>');
  });

  test('사유가 없거나 거절이 아니면 줄이 없다 · 다른 탭에서는 보이지 않는다', () => {
    expect(P.releaseReasonHtml(card({ my: { assignment_id: A1, assignment_status: 'declined' } }))).toBe('');
    expect(P.releaseReasonHtml(card({ my: { assignment_id: A1, assignment_status: 'accepted', release_reason: 'x' } }))).toBe('');
    const c = card({ my: { assignment_id: A1, assignment_status: 'declined', release_reason: '일정이 겹침' } });
    expect(P.jobCardHtml(c, NOW, 'mine')).not.toContain('일정이 겹침');
  });
});

describe("작업 상세 '← 목록으로'", () => {
  test('목록에서 왔으면 그 탭', () => {
    expect(P.backTabFor(detail({ my: { assignment_id: A1, assignment_status: 'confirmed' } }), 'open', false)).toBe('open');
  });
  test('#job= 로 바로 들어왔으면 내 배정이 든 탭 — 진행 중은 내 작업, 끝난 배정은 완료, 없으면 모집중', () => {
    expect(P.backTabFor(detail({ my: { assignment_id: A1, assignment_status: 'confirmed' } }), null, false)).toBe('mine');
    expect(P.backTabFor(detail({ my: { assignment_id: A1, assignment_status: 'offered' } }), null, false)).toBe('mine');
    expect(P.backTabFor(detail({ my: { assignment_id: A1, assignment_status: 'accepted' } }), null, false)).toBe('done');
    expect(P.backTabFor(detail(), null, false)).toBe('open');
    expect(P.backTabFor(detail({ my: { application_id: AP1, application_status: 'applied' } }), null, true)).toBe('mine');
  });
});

describe('페이지 — 1주차 후속', () => {
  const SUSPENDED_ME = { data: { ready: true, worker: { id: 'w', status: 'suspended', display_name: '테스트', kinds: ['install'] }, counts: { open: 0, mine: 1, revision: 0, newEvents: 0 }, next_job: null } };
  const APPROVED_ME = { data: { ready: true, worker: { id: 'w', status: 'approved', display_name: '테스트', kinds: ['install'] }, counts: COUNTS, next_job: null } };
  const goto = async (hash) => {
    window.history.replaceState(null, '', `/segan/work.html${hash}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await settle();
  };
  beforeEach(() => {
    sessionStorage.clear();
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
  });
  afterEach(() => jest.restoreAllMocks());

  test('segan/work.html — 맨 위 정지 안내 자리, 정지 전용 화면은 없다, 스크립트 ?v= 는 사이트 자산 버전', () => {
    expect(HTML).toContain(`<p class="alert warn" id="suspendedNote" hidden>${P.SUSPENDED_NOTE}</p>`);
    expect(HTML).not.toContain('id="viewSuspended"');
    expect(HTML).not.toContain('신청 마감');
    expect(HTML).toContain(`<script src="../js/worker-portal.js?v=${ASSET_VERSION}"></script>`);
  });

  test('정지 작업자 → 앱 화면 + 맨 위 안내, 모집중 탭 없음, 기본 탭 내 작업 — 모집중 목록은 부르지 않는다', async () => {
    const calls = mount({
      routes: {
        'GET /work/me': SUSPENDED_ME,
        'GET /work/jobs?tab=mine': { data: { items: [card({ effective_status: 'filled', my: { assignment_id: A1, assignment_status: 'offered' } })] } },
        'GET /work/jobs?tab=done': { data: { items: [] } },
      },
    });
    await settle();
    expect(visible('viewApp')).toBe(true);
    expect(visible('suspendedNote')).toBe(true);
    expect(document.getElementById('suspendedNote').textContent).toBe(P.SUSPENDED_NOTE);
    const tabs = document.getElementById('tabs');
    expect(tabs.classList.contains('three')).toBe(true);
    expect(tabs.querySelector('a[href="#tab=open"]')).toBe(null);
    expect(document.querySelector('.tab.on').textContent).toContain('내 작업');
    await goto('#tab=open'); // 주소로 모집중을 열어도 내 작업
    await goto('#tab=done');
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(['GET /work/me', 'GET /work/jobs?tab=mine', 'GET /work/jobs?tab=mine', 'GET /work/jobs?tab=done']);
  });

  test('정지 작업자 상세 — 수락 버튼 없이 거절만, 거절은 보낼 수 있다', async () => {
    const calls = mount({
      hash: `#job=${J1}`,
      routes: {
        'GET /work/me': SUSPENDED_ME,
        [`GET /work/jobs/${J1}`]: { data: detail({ effective_status: 'filled', my: { assignment_id: A1, assignment_status: 'offered' } }) },
        [`POST /work/assignments/${A1}/decline`]: { data: { id: A1, status: 'declined' } },
      },
    });
    await settle();
    expect(document.querySelector('[data-act="confirm"]')).toBe(null);
    expect(document.querySelector('.back').getAttribute('href')).toBe('#tab=mine');
    document.querySelector('[data-form="decline"]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(calls.some((c) => c.method === 'POST' && c.path === `/work/assignments/${A1}/decline`)).toBe(true);
  });

  test('승인 작업자는 정지 안내가 숨겨져 있고 모집중 탭이 있다', async () => {
    mount({ routes: { 'GET /work/me': APPROVED_ME, 'GET /work/jobs?tab=mine': { data: { items: [] } } } });
    await settle();
    expect(visible('suspendedNote')).toBe(false);
    expect(document.querySelector('#tabs a[href="#tab=open"]')).not.toBe(null);
  });

  test('쓰는 도중 정지되면 — 신청 403 문구를 그대로 보이고 정지 화면으로 다시 그린다', async () => {
    let suspended = false;
    const calls = mount({
      hash: `#job=${J1}`,
      routes: {
        'GET /work/me': () => (suspended ? SUSPENDED_ME : APPROVED_ME),
        [`GET /work/jobs/${J1}`]: () => (suspended ? null : { data: detail() }),
        [`POST /work/jobs/${J1}/apply`]: () => {
          suspended = true;
          return { status: 403, message: '정지된 계정은 새 작업에 신청할 수 없습니다' };
        },
      },
    });
    await settle();
    document.querySelector('[data-form="apply"]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(calls.filter((c) => c.path === '/work/me').length).toBe(2);
    expect(visible('suspendedNote')).toBe(true);
    expect(document.getElementById('alert').textContent).toBe('정지된 계정은 새 작업에 신청할 수 없습니다');
    expect(document.querySelector('[data-form="apply"]')).toBe(null);
  });

  test('신청 409 — 서버 문구 "지원 종료일이 지났습니다" 를 그대로 보인다', async () => {
    mount({
      hash: `#job=${J1}`,
      routes: {
        'GET /work/me': APPROVED_ME,
        [`GET /work/jobs/${J1}`]: { data: detail({ apply_deadline: '2026-10-20T09:00:00Z' }) },
        [`POST /work/jobs/${J1}/apply`]: { status: 409, message: '지원 종료일이 지났습니다' },
      },
    });
    await settle();
    expect(document.getElementById('appBody').textContent).toContain('오늘 종료');
    document.querySelector('[data-form="apply"]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(document.getElementById('alert').textContent).toBe('지원 종료일이 지났습니다');
  });

  test('신청 409 뒤에는 상세를 다시 받는다 — 서버가 expired 를 주면 신청 양식 대신 잠긴 「지원 종료」 (휴대폰 시계가 늦어도)', async () => {
    // 화면 시각으로는 아직 모집중(오늘 종료)인데 서버 기준으로는 이미 지원 종료
    let serverExpired = false;
    const calls = mount({
      hash: `#job=${J1}`,
      routes: {
        'GET /work/me': APPROVED_ME,
        [`GET /work/jobs/${J1}`]: () => ({
          data: detail(serverExpired
            ? { effective_status: 'expired', apply_deadline: '2026-10-20T09:00:00Z' }
            : { apply_deadline: '2026-10-20T09:00:00Z' }),
        }),
        [`POST /work/jobs/${J1}/apply`]: () => {
          serverExpired = true;
          return { status: 409, message: '지원 종료일이 지났습니다' };
        },
      },
    });
    await settle();
    expect(document.querySelector('[data-form="apply"]')).not.toBe(null);
    document.querySelector('[data-form="apply"]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(calls.filter((c) => c.method === 'GET' && c.path === `/work/jobs/${J1}`).length).toBe(2);
    expect(document.getElementById('alert').textContent).toBe('지원 종료일이 지났습니다');
    expect(document.querySelector('[data-form="apply"]')).toBe(null);
    const btn = Array.from(document.querySelectorAll('#appBody button')).find((b) => b.textContent === '지원 종료');
    expect(btn).toBeTruthy();
    expect(btn.disabled).toBe(true);
  });

  test('409 가 아닌 실패(예: 500)는 상세를 다시 받지 않고 컨트롤만 다시 켠다', async () => {
    const calls = mount({
      hash: `#job=${J1}`,
      routes: {
        'GET /work/me': APPROVED_ME,
        [`GET /work/jobs/${J1}`]: { data: detail() },
        [`POST /work/jobs/${J1}/apply`]: { status: 500, message: '잠시 뒤 다시 시도해 주세요' },
      },
    });
    await settle();
    document.querySelector('[data-form="apply"]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(calls.filter((c) => c.method === 'GET' && c.path === `/work/jobs/${J1}`).length).toBe(1);
    expect(document.getElementById('alert').textContent).toBe('잠시 뒤 다시 시도해 주세요');
    expect(document.querySelector('[data-form="apply"] button').disabled).toBe(false);
  });

  test('화면 시각으로 지원 종료일이 지난 상세 — 신청 양식 대신 잠긴 「지원 종료」 버튼', async () => {
    mount({
      hash: `#job=${J1}`,
      routes: {
        'GET /work/me': APPROVED_ME,
        [`GET /work/jobs/${J1}`]: { data: detail({ apply_deadline: '2026-10-20T00:30:00Z' }) },
      },
    });
    await settle();
    const btn = Array.from(document.querySelectorAll('#appBody button')).find((b) => b.textContent === '지원 종료');
    expect(btn).toBeTruthy();
    expect(btn.disabled).toBe(true);
    expect(document.querySelector('[data-form="apply"]')).toBe(null);
  });

  test('모집중 탭 카드에 지원 종료일 줄', async () => {
    mount({
      hash: '#tab=open',
      routes: {
        'GET /work/me': APPROVED_ME,
        'GET /work/jobs?tab=open': { data: { items: [card({ apply_deadline: '2026-10-20T09:00:00Z' })] } },
      },
    });
    await settle();
    const line = document.querySelector('#appBody .jd.dl');
    expect(line.textContent).toBe('지원 종료일 10/20(화) 18:00 · 오늘 종료');
    expect(line.querySelector('.dl-today')).not.toBe(null);
  });

  test("#job= 로 바로 들어온 내 배정 작업 — '← 목록으로' 는 내 작업 탭", async () => {
    mount({
      hash: `#job=${J1}`,
      routes: {
        'GET /work/me': APPROVED_ME,
        [`GET /work/jobs/${J1}`]: { data: detail({ effective_status: 'filled', my: { assignment_id: A1, assignment_status: 'confirmed' } }) },
      },
    });
    await settle();
    expect(document.querySelector('.back').getAttribute('href')).toBe('#tab=mine');
  });

  test("완료 탭에서 들어간 상세 — '← 목록으로' 는 완료 탭", async () => {
    mount({
      hash: '#tab=done',
      routes: {
        'GET /work/me': APPROVED_ME,
        'GET /work/jobs?tab=done': { data: { items: [card({ effective_status: 'closed', my: { assignment_id: A1, assignment_status: 'declined', release_reason: '작업이 마감돼 초대가 끝났습니다' } })] } },
        [`GET /work/jobs/${J1}`]: { data: detail({ effective_status: 'closed', my: { assignment_id: A1, assignment_status: 'declined', release_reason: '작업이 마감돼 초대가 끝났습니다' } }) },
      },
    });
    await settle();
    expect(document.getElementById('appBody').textContent).toContain('작업이 마감돼 초대가 끝났습니다');
    await goto(`#job=${J1}`);
    expect(document.querySelector('.back').getAttribute('href')).toBe('#tab=done');
  });
});

// ── 공장 (서버 work/factory.js · DB 0024) ──
const FA1 = '66666666-6666-4666-8666-666666666666';
const FA2 = '77777777-7777-4777-8777-777777777777';
const O1 = '88888888-8888-4888-8888-888888888888';
const O2 = '99999999-9999-4999-8999-999999999999';
const LINK_TOKEN = 'linkTOKEN_abcdefghijklmnop-0123456789';
function factoryData(over) {
  return {
    worker: '김재단',
    today: '2026-10-20',
    roles: ['cutter', 'asm'],
    work: {
      cutter: [
        { orderId: O1, label: '홍*동 (SO-1)', due: '2026-10-25', plannedStart: '2026-10-20', today: true, units: 4, unit: '장', detail: 'PB 3 · 뒷판 1' },
        { orderId: O2, label: XSS, due: '2026-10-28', plannedStart: '2026-10-22', today: false, units: 2, unit: '장', detail: 'PB 2 · 뒷판 0' },
      ],
      asm: [],
    },
    activeJobs: 2,
    skipped: [],
    assignments: [
      { id: FA1, kind: 'task', role: 'cutter', text: '홍*동 (SO-1) 재단 먼저', status: 'instructed', done_at: null },
      { id: FA2, kind: 'task', role: 'cutter', text: XSS, status: 'done', done_at: '2026-10-20T00:00:00Z' },
    ],
    logs: [{ id: 'l1', role: 'cutter', order_label: '홍*동 (SO-1)', units: 3, minutes: 40, created_at: '2026-10-20T00:30:00Z' }],
    ...over,
  };
}

describe('공장 (순수)', () => {
  test('작업자 종류 — 재단 · 엣지 이름, 신청서는 다섯 종류만 받는다', () => {
    expect(P.KIND_LABEL.cutting).toBe('재단');
    expect(P.KIND_LABEL.edge).toBe('엣지');
    const { body } = P.registrationBody({ display_name: '김', kinds: ['cutting', 'edge', 'welding', 'cutting'], consent: true }, null);
    expect(body.kinds).toEqual(['cutting', 'edge']);
  });

  test('탭 — 공장은 factory 일 때만, 내 정보 앞. #tab=factory 는 공장 탭이 있을 때만 그 탭', () => {
    expect(P.tabsFor(false, true).map((x) => x.key)).toEqual(['open', 'mine', 'done', 'factory', 'me']);
    expect(P.tabsFor(false, false).map((x) => x.key)).toEqual(['open', 'mine', 'done', 'me']);
    expect(P.tabsFor(true, false).map((x) => x.key)).toEqual(['mine', 'done', 'me']);
    expect(P.parseHash('#tab=factory').tab).toBe('factory');
    expect(P.defaultTab({ tab: 'factory' }, COUNTS, false, true)).toBe('factory');
    expect(P.defaultTab({ tab: 'factory' }, COUNTS, false, false)).toBe('mine');
    expect(P.tabsHtml('factory', COUNTS, false, true)).toContain('href="#tab=factory" class="tab on"');
    expect(P.returnTarget({ tab: 'factory' }, null)).toBe('worker.html#tab=factory');
  });

  test('공정 고르기 · 날짜 · 기록 값 (서버 상한과 같다)', () => {
    expect(P.factoryRoleOf(['cutter', 'asm'], 'asm')).toBe('asm');
    expect(P.factoryRoleOf(['cutter', 'asm'], 'edge')).toBe('cutter');
    expect(P.factoryRoleOf([], 'edge')).toBe(null);
    expect(P.factoryDay('2026-10-20')).toBe('10/20(화)');
    expect(P.factoryDay('nope')).toBe('-');
    expect(P.worklogBody({ role: 'cutter', units: '3', minutes: '40', order_id: O1, order_label: ' SO-1 ' })).toEqual({
      body: { role: 'cutter', units: 3, minutes: 40, order_id: O1, order_label: 'SO-1' },
      errors: [],
    });
    expect(P.worklogBody({ role: 'cutter', units: '', minutes: '0' }).errors).toHaveLength(2);
    expect(P.worklogBody({ role: 'cutter', units: '1001', minutes: '1441' }).errors).toHaveLength(2);
    expect(P.worklogBody({ role: 'cutter', units: 1, minutes: 1, order_id: 'not-uuid' }).body.order_id).toBeUndefined();
  });

  test('공장 화면 — 공정 버튼은 내 공정만, 지시 · 주문 이름은 글자로, 진행 중이면 수량 · 시간 칸', () => {
    const html = P.factoryHtml(factoryData(), { role: 'cutter', timers: { [O1]: String(NOW - 25 * 60000) }, nowMs: NOW });
    document.body.innerHTML = `<div id="x">${html}</div>`;
    const box = document.getElementById('x');
    expect([...box.querySelectorAll('[data-act="fw-role"]')].map((b) => b.textContent)).toEqual(['재단', '조립']);
    expect(box.querySelector('[data-act="fw-role"].on').getAttribute('data-role')).toBe('cutter');
    expect(box.querySelector('script')).toBe(null);
    expect(box.textContent).toContain(XSS);
    expect(box.querySelectorAll('input[data-fa]')).toHaveLength(2);
    expect(box.querySelector(`input[data-fa="${FA2}"]`).checked).toBe(true);
    expect(box.querySelector('.fw-run').textContent).toBe('진행 중 · 25분째');
    expect(box.querySelector('#fwU0').value).toBe('4');
    expect(box.querySelector('#fwM0').value).toBe('25');
    expect(box.querySelector('[data-act="fw-start"][data-i="1"]')).not.toBe(null);
    expect(box.textContent).toContain('다른 진행 중 주문');
    expect(box.querySelector('.fw-log').textContent).toBe('재단 · 홍*동 (SO-1)3 · 40분');
    // 조립 — 할 일이 없으면 이유
    expect(P.factoryHtml(factoryData(), { role: 'asm', nowMs: NOW })).toContain('진행 중인 주문에 조립 작업이 없습니다.');
    // 공정이 없으면 기록 칸 없이 안내
    const none = P.factoryHtml(factoryData({ roles: [] }), { nowMs: NOW });
    expect(none).toContain('재단 · 엣지 · 조립이 없어');
    expect(none).not.toContain('fw-free');
    // 공정이 하나면 버튼 대신 제목
    expect(P.factoryHtml(factoryData({ roles: ['cutter'] }), { nowMs: NOW })).not.toContain('fw-role');
  });

  test('공장 할 일 카드 — 내 공정 꾸러미(재단 · 라벨 / 조립) · 필수 확인 단추, 주문 id 가 없으면 없음', () => {
    document.body.innerHTML = `<div id="x">${P.factoryHtml(factoryData(), { role: 'cutter', nowMs: NOW })}</div>`;
    const box = document.getElementById('x');
    const first = box.querySelectorAll('.card.job')[0];
    expect([...first.querySelectorAll('[data-act="fw-pack"]')].map((b) => [b.getAttribute('data-pack'), b.textContent])).toEqual([['cut', '재단 지시서'], ['labels', '부재 라벨']]);
    expect(first.querySelector('[data-act="fw-checks"]').getAttribute('data-order')).toBe(O1);
    expect(P.factoryDocButtons('asm', O1)).toContain('data-pack="assembly"');
    expect(P.factoryDocButtons('asm', O1)).not.toContain('data-pack="cut"');
    expect(P.factoryDocButtons('cutter', 'not-uuid')).toBe('');
  });

  test('필수 확인 화면 — 역할마다 칸 × 항목 체크, 권장 · 사진 필수 표시, 글은 글자로, 저장 준비 전이면 잠금', () => {
    const v = {
      order_label: XSS,
      document: { id: 'doc', doc_no: 'WO-1', rev: 1 },
      list_version: 'v0',
      db_ready: true,
      roles: [
        { role: 'cut', label: '재단', done: 1, total: 2, must_left: 1, cells: [{ scope_key: 'sheet:1', label: '원장 1 · PB 15T', items: [
          { key: 'cut-sheet-cut', label: '재단', must: true, photo: 'none', checked: true },
          { key: 'cut-sheet-x', label: XSS, must: false, photo: 'need', checked: false },
        ] }] },
        { role: 'edge', label: '엣지', done: 0, total: 0, must_left: 0, cells: [] },
      ],
    };
    document.body.innerHTML = `<div id="x">${P.checksHtml(v)}</div>`;
    const box = document.getElementById('x');
    expect(box.querySelector('script')).toBe(null);
    expect(box.textContent).toContain(XSS);
    const inputs = box.querySelectorAll('input[data-ck-item]');
    expect([...inputs].map((i) => [i.getAttribute('data-ck-role'), i.getAttribute('data-ck-scope'), i.getAttribute('data-ck-item'), i.checked, i.disabled])).toEqual([
      ['cut', 'sheet:1', 'cut-sheet-cut', true, false],
      ['cut', 'sheet:1', 'cut-sheet-x', false, false],
    ]);
    expect(box.textContent).toContain('1/2 · 필수 남음 1');
    expect(box.textContent).toContain('권장');
    expect(box.textContent).toContain('사진 필수');
    expect(box.textContent).toContain('이 역할에 확인할 항목이 없습니다.');
    expect(box.querySelector('[data-act="ck-back"]')).not.toBe(null);
    expect([...inputs].map((i) => i.getAttribute('data-ck-photo'))).toEqual(['none', 'need']);
    expect(box.querySelector('#ckPhotoFile')).not.toBe(null);
    expect(box.textContent).toContain('사진 필수 항목은 체크하면 사진 고르기가 열립니다');
    document.body.innerHTML = `<div id="y">${P.checksHtml({ ...v, db_ready: false })}</div>`;
    expect([...document.querySelectorAll('#y input[data-ck-item]')].every((i) => i.disabled)).toBe(true);
    expect(document.getElementById('y').textContent).toContain('저장 준비가 안 되어');
    expect(P.checksHtml(null)).toContain('불러오지 못했습니다');
  });

  test('내 작업 상세 — 재단 · 엣지 · 철거 · 납품 작업도 확정 뒤에 그 지시서 · 필수 확인 단추 (2026-11-17)', () => {
    const my = { assignment_id: A1, assignment_status: 'confirmed' };
    const html = (kind) => P.jobDetailHtml(detail({ my, kind }), NOW, 'mine');
    const packs = (kind) => {
      document.body.innerHTML = '<div id="pk">' + html(kind) + '</div>';
      return [...document.querySelectorAll('#pk [data-act="as-pack"]')].map((b) => [b.getAttribute('data-pack') || '', b.textContent]);
    };
    expect(packs('demolition')).toEqual([['', '철거 지시서']]);
    expect(packs('delivery')).toEqual([['', '납품 지시서']]);
    expect(packs('cutting')).toEqual([['cut', '재단 지시서'], ['labels', '부재 라벨']]);
    expect(packs('edge')).toEqual([['cut', '재단 지시서'], ['labels', '부재 라벨']]);
    expect(packs('install')).toEqual([['', '시공 지시서']]);
    expect(packs('assembly')).toEqual([['', '조립 지시서']]);
    expect(packs('as')).toEqual([]);
    ['demolition', 'delivery', 'cutting', 'edge'].forEach((k) => expect(html(k)).toContain('data-act="as-checks"'));
    expect(P.jobDetailHtml(detail({ my: { assignment_id: A1, assignment_status: 'offered' }, kind: 'demolition' }), NOW, 'mine')).not.toContain('data-act="as-pack"');
    // 꾸러미를 고른 단추는 그 꾸러미로 연다
    expect(fs.readFileSync(path.join(ROOT, 'js/worker-portal.js'), 'utf8')).toContain("openPack(`/work/assignments/${id}/pack${docQuery(pack, b.getAttribute('data-design'))}`)");
  });

  test('지시서 · 필수 확인 길의 쿼리 — 꾸러미 · 고른 설계 (없는 것은 뺀다, 설계는 uuid 만)', () => {
    const D1 = '77777777-7777-4777-8777-777777777771';
    expect(P.docQuery('', '')).toBe('');
    expect(P.docQuery('labels', null)).toBe('?pack=labels');
    expect(P.docQuery('', D1)).toBe('?design=' + D1);
    expect(P.docQuery('cut', D1)).toBe('?pack=cut&design=' + D1);
    expect(P.docQuery('cut', 'x y&z')).toBe('?pack=cut');
    // 화면이 그 쿼리로 부른다 — 꾸러미 · 필수 확인 읽기 · 체크 · 사진 올리기
    const src = fs.readFileSync(path.join(ROOT, 'js/worker-portal.js'), 'utf8');
    expect(src).toContain("openChecks(`/work/assignments/${id}`, b.getAttribute('data-design'), b.getAttribute('data-item'))");
    expect(src).toContain("await api(`${base}/checks${docQuery('', d)}`)");
    expect(src).toContain("await api(`${base}/checks${docQuery('', design)}`, { method: 'POST', body })");
    expect(src).toContain("fetch(`${API}${base}/checks/photo${docQuery('', design)}`");
    expect(src).toContain('await openChecks(base, design, item)');
    // 공장 길은 그대로 — 설계를 고르지 않는다
    expect(src).toContain("openChecks(`/work/factory/orders/${order}`)");
  });

  test('내 작업 상세 — 지시서 목록(sheets)이 오면 설계마다: 있으면 그 설계로 여는 단추, 없으면 「지시서 준비 전」 (2026-11-19)', () => {
    const D1 = '77777777-7777-4777-8777-777777777771';
    const D2 = '77777777-7777-4777-8777-777777777772';
    const D3 = '77777777-7777-4777-8777-777777777773';
    const my = { assignment_id: A1, assignment_status: 'confirmed' };
    const sheet = (design, label, state, doc_no = null) => ({ design, label, state, doc_no, rev: doc_no ? 1 : null, packs: ['cut', 'labels'] });
    const draw = (over) => {
      document.body.innerHTML = '<div id="pk">' + P.jobDetailHtml(detail({ my, kind: 'cutting', ...over }), NOW, 'mine') + '</div>';
      return document.getElementById('pk');
    };
    const buttons = (el) => [...el.querySelectorAll('[data-act="as-pack"], [data-act="as-checks"]')].map((b) => [b.getAttribute('data-act'), b.getAttribute('data-pack') || '', b.getAttribute('data-design'), b.getAttribute('data-item'), b.textContent]);

    // 설계 셋 — 묶음마다 품목 이름 · 문서 번호, 지시서가 없는 설계는 단추 대신 글
    const many = draw({ sheets: [sheet(D1, XSS, 'issued', 'DD-20261119-AAAA-WO-r1'), sheet(D2, '붙박이장', 'issued', 'DD-20261119-BBBB-WO-r2'), sheet(D3, '신발장', 'none')] });
    expect(many.querySelector('script')).toBe(null);
    const sets = [...many.querySelectorAll('.doc-set')];
    expect(sets.map((s) => s.querySelector('.fw-head').textContent)).toEqual([XSS + ' · DD-20261119-AAAA-WO-r1', '붙박이장 · DD-20261119-BBBB-WO-r2', '신발장']);
    expect(buttons(sets[0])).toEqual([
      ['as-pack', 'cut', D1, null, '재단 지시서'],
      ['as-pack', 'labels', D1, null, '부재 라벨'],
      ['as-checks', '', D1, XSS, '필수 확인'],
    ]);
    expect(buttons(sets[1]).map((b) => b[2])).toEqual([D2, D2, D2]);
    expect(buttons(sets[2])).toEqual([]);
    expect(sets[2].querySelector('[data-doc="none"]').textContent).toBe('지시서 준비 전');

    // 설계 하나 — 품목 이름 줄 없이 지금 모습 (단추는 그 설계로)
    const one = draw({ sheets: [sheet(D1, '싱크대', 'issued', 'DD-20261119-AAAA-WO-r1')] });
    expect(one.querySelector('.doc-set')).toBe(null);
    expect(buttons(one)).toEqual([
      ['as-pack', 'cut', D1, null, '재단 지시서'],
      ['as-pack', 'labels', D1, null, '부재 라벨'],
      ['as-checks', '', D1, null, '필수 확인'],
    ]);
    const oneNone = draw({ sheets: [sheet(D1, '싱크대', 'none')] });
    expect(buttons(oneNone)).toEqual([]);
    expect(oneNone.querySelector('[data-doc="none"]').textContent).toBe(P.SHEET_NOT_READY);
    // 여는 설계가 없다 (프로젝트에 이은 설계 없음) · 모르는 모양의 줄은 버린다
    expect(buttons(draw({ sheets: [] }))).toEqual([]);
    expect(draw({ sheets: [] }).querySelector('[data-doc="none"]')).not.toBe(null);
    expect(P.sheetListOf([{ design: 'nope', state: 'issued' }, { design: D1, state: 'weird' }, null, sheet(D2, ' 붙박이장 ', 'issued', 'X-1')])).toEqual([{ design: D2, label: '붙박이장', state: 'issued', docNo: 'X-1' }]);
    expect(P.sheetListOf(undefined)).toBe(null);

    // 서버가 목록을 안 주면 (예전 서버) — 지금 그대로: 설계를 고르지 않는 단추
    const old = draw({});
    expect(buttons(old)).toEqual([
      ['as-pack', 'cut', null, null, '재단 지시서'],
      ['as-pack', 'labels', null, null, '부재 라벨'],
      ['as-checks', '', null, null, '필수 확인'],
    ]);
    expect(old.querySelector('[data-doc="none"]')).toBe(null);
    // 수락 전에는 목록이 와도 단추 · 글이 없다
    const offered = P.jobDetailHtml(detail({ my: { assignment_id: A1, assignment_status: 'offered' }, kind: 'cutting', sheets: [sheet(D1, '싱크대', 'issued', 'X')] }), NOW, 'mine');
    expect(offered).not.toContain('data-act="as-pack"');
    expect(offered).not.toContain(P.SHEET_NOT_READY);
    // 현장 문서(철거)도 같다
    const dm = draw({ kind: 'demolition', sheets: [{ design: D1, label: '싱크대', state: 'issued', doc_no: 'DM-1', packs: ['demolition'] }, { design: D2, label: '붙박이장', state: 'none', doc_no: null, packs: ['demolition'] }] });
    expect(buttons(dm)).toEqual([['as-pack', '', D1, null, '철거 지시서'], ['as-checks', '', D1, '싱크대', '필수 확인']]);
  });

  test('필수 확인 화면 — 고른 설계의 품목 이름을 머리에 같이 적는다 (설계가 여럿일 때만 넘어온다)', () => {
    const v = { order_label: '수주 전 · DD-1', document: { id: 'doc', doc_no: 'DD-1', rev: 1 }, db_ready: true, roles: [] };
    const head = (html) => {
      document.body.innerHTML = '<div id="hd">' + html + '</div>';
      return document.querySelector('#hd h3').textContent;
    };
    expect(head(P.checksHtml(v))).toBe('필수 확인 · 수주 전 · DD-1');
    expect(head(P.checksHtml(v, '붙박이장'))).toBe('필수 확인 · 붙박이장 · 수주 전 · DD-1');
    expect(head(P.checksHtml(v, XSS))).toBe('필수 확인 · ' + XSS + ' · 수주 전 · DD-1');
    expect(document.querySelector('#hd script')).toBe(null);
  });

  test('내 작업 상세 — 설치 · 조립 작업은 확정 뒤에 지시서 · 필수 확인 단추', () => {
    const my = { assignment_id: A1, assignment_status: 'confirmed' };
    expect(P.jobDetailHtml(detail({ my, kind: 'install' }), NOW, 'mine')).toContain('data-act="as-pack"');
    expect(P.jobDetailHtml(detail({ my, kind: 'install' }), NOW, 'mine')).toContain('시공 지시서');
    expect(P.jobDetailHtml(detail({ my, kind: 'assembly' }), NOW, 'mine')).toContain('조립 지시서');
    expect(P.jobDetailHtml(detail({ my, kind: 'as' }), NOW, 'mine')).not.toContain('data-act="as-pack"');
    expect(P.jobDetailHtml(detail({ my: { assignment_id: A1, assignment_status: 'offered' }, kind: 'install' }), NOW, 'mine')).not.toContain('data-act="as-checks"');
  });

  test('생산 링크 화면 — 같은 기기 저장 키에 토큰을 두고, 포털 「공장」 탭으로 잇기 안내', () => {
    const LINK_PAGE = fs.readFileSync(path.join(ROOT, 'production-worker.html'), 'utf8');
    expect(LINK_PAGE).toContain(`localStorage.setItem('${P.LINK_TOKEN_KEY}', token)`);
    expect(LINK_PAGE).toContain('href="worker.html#tab=factory"');
    expect(LINK_PAGE).not.toMatch(/segan\//i);
  });

  test('내 정보 — 마이페이지 주소는 페이지가 정한다 (앱은 me.html)', () => {
    const w = { display_name: '김', kinds: ['cutting'], status: 'approved' };
    expect(P.workerInfoHtml(w)).toContain('href="mypage.html"');
    expect(P.workerInfoHtml(w, 'me.html')).toContain('href="me.html"');
    expect(P.workerInfoHtml(w)).toContain('<dd>재단</dd>');
  });
});

describe('페이지 — 공장 탭', () => {
  const FACTORY_ME = { data: { ready: true, worker: { id: 'w', status: 'approved', display_name: '김재단', kinds: ['cutting', 'assembly'] }, counts: COUNTS, next_job: null, factory: { roles: ['cutter', 'asm'], from_link: false } } };
  const PLAIN_ME = { data: { ready: true, worker: { id: 'w', status: 'approved', display_name: '김설치', kinds: ['install'] }, counts: COUNTS, next_job: null, factory: null } };
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
  });
  afterEach(() => jest.restoreAllMocks());

  test('공장 배정이 없고 이을 링크도 없으면 공장 탭이 없다 (4칸)', async () => {
    mount({ hash: '#tab=factory', routes: { 'GET /work/me': PLAIN_ME, 'GET /work/jobs?tab=mine': { data: { items: [] } } } });
    await settle();
    expect(document.querySelector('a[href="#tab=factory"]')).toBe(null);
    expect(document.getElementById('tabs').classList.contains('five')).toBe(false);
    expect(document.querySelector('.tab.on').textContent).toContain('내 작업');
  });

  test('공장 배정 → 5칸, #tab=factory 에서 할 일을 받고 시작 → 완료 기록을 보낸다 (타이머는 이 기기)', async () => {
    let fetched = 0;
    const calls = mount({
      hash: '#tab=factory',
      routes: {
        'GET /work/me': FACTORY_ME,
        'GET /work/factory': () => {
          fetched += 1;
          return { data: factoryData() };
        },
        'POST /work/factory/worklogs': { status: 201, data: { id: 'n', role: 'cutter', units: 4, minutes: 1 } },
      },
    });
    await settle();
    expect(document.getElementById('tabs').classList.contains('five')).toBe(true);
    expect(document.querySelector('.tab.on').textContent).toContain('공장');
    expect(fetched).toBe(1);
    document.querySelector('[data-act="fw-start"][data-i="0"]').click();
    await settle();
    expect(localStorage.getItem(P.factoryTimerKey('cutter', O1))).toBe(String(NOW));
    expect(document.querySelector('.fw-run').textContent).toBe('진행 중 · 1분째');
    document.getElementById('fwM0').value = '35';
    document.querySelector('[data-act="fw-done"]').click();
    await settle();
    const post = calls.find((c) => c.path === '/work/factory/worklogs');
    expect(post.body).toEqual({ role: 'cutter', units: 4, minutes: 35, order_id: O1, order_label: '홍*동 (SO-1)' });
    expect(post.auth).toBe('Bearer jwt-test');
    expect(localStorage.getItem(P.factoryTimerKey('cutter', O1))).toBe(null);
    expect(fetched).toBe(2);
    expect(document.getElementById('alert').textContent).toBe('재단 기록했습니다.');
  });

  test('값이 틀리면 보내지 않는다 · 공정을 바꾸면 기억한다 · 다른 작업 기록은 무엇을 · 수량 · 시간', async () => {
    const calls = mount({
      hash: '#tab=factory',
      routes: {
        'GET /work/me': FACTORY_ME,
        'GET /work/factory': { data: factoryData() },
        'POST /work/factory/worklogs': { status: 201, data: { id: 'n' } },
      },
    });
    await settle();
    document.querySelector('[data-act="fw-free"]').click();
    await settle();
    expect(calls.some((c) => c.path === '/work/factory/worklogs')).toBe(false);
    expect(document.getElementById('alert').textContent).toMatch(/수량/);
    document.querySelector('[data-act="fw-role"][data-role="asm"]').click();
    await settle();
    expect(localStorage.getItem(P.FACTORY_ROLE_KEY)).toBe('asm');
    expect(document.querySelector('[data-act="fw-role"].on').getAttribute('data-role')).toBe('asm');
    document.getElementById('fwFreeLabel').value = '추가 조립';
    document.getElementById('fwFreeUnits').value = '2';
    document.getElementById('fwFreeMinutes').value = '30';
    document.querySelector('[data-act="fw-free"]').click();
    await settle();
    expect(calls.find((c) => c.path === '/work/factory/worklogs').body).toEqual({ role: 'asm', units: 2, minutes: 30, order_label: '추가 조립' });
  });

  test('오늘 지시 체크 → POST done (풀면 done:false), 실패하면 되돌린다', async () => {
    let fail = false;
    const calls = mount({
      hash: '#tab=factory',
      routes: {
        'GET /work/me': FACTORY_ME,
        'GET /work/factory': { data: factoryData() },
        [`POST /work/factory/assignments/${FA1}/done`]: () => (fail ? { status: 500, message: '잠시 뒤 다시' } : { data: { id: FA1, status: 'done' } }),
        [`POST /work/factory/assignments/${FA2}/done`]: { data: { id: FA2, status: 'instructed' } },
      },
    });
    await settle();
    const box = (id) => document.querySelector(`input[data-fa="${id}"]`);
    box(FA1).click();
    await settle();
    expect(calls.find((c) => c.path === `/work/factory/assignments/${FA1}/done`).body).toEqual({ done: true });
    expect(box(FA1).closest('label').classList.contains('done')).toBe(true);
    box(FA2).click();
    await settle();
    expect(calls.find((c) => c.path === `/work/factory/assignments/${FA2}/done`).body).toEqual({ done: false });
    fail = true;
    box(FA1).click();
    await settle();
    expect(box(FA1).checked).toBe(true);
    expect(document.getElementById('alert').textContent).toBe('잠시 뒤 다시');
  });

  test('필수 확인 — 할 일 카드에서 열고, 체크하면 POST 뒤 다시 받는다 · 새 판(409)이면 되돌리고 다시 연다 · 돌아가기', async () => {
    let state = false;
    let superseded = false;
    const view = () => ({ data: {
      order_label: '홍*동 (SO-1)', document: { id: 'doc-2', doc_no: 'WO-2', rev: 2 }, list_version: 'v0', db_ready: true,
      roles: [{ role: 'cut', label: '재단', done: state ? 1 : 0, total: 1, must_left: state ? 0 : 1, cells: [{ scope_key: 'sheet:1', label: '원장 1', items: [{ key: 'cut-sheet-cut', label: '재단', must: true, photo: 'none', checked: state }] }] }],
    } });
    const calls = mount({
      hash: '#tab=factory',
      routes: {
        'GET /work/me': FACTORY_ME,
        'GET /work/factory': { data: factoryData() },
        [`GET /work/factory/orders/${O1}/checks`]: view,
        [`POST /work/factory/orders/${O1}/checks`]: () => {
          if (superseded) return { status: 409, message: '작업지시서가 새 판으로 바뀌었습니다 — 다시 열어 주세요' };
          state = true;
          return { status: 201, data: { checked: true } };
        },
      },
    });
    await settle();
    document.querySelector(`[data-act="fw-checks"][data-order="${O1}"]`).click();
    await settle();
    expect(document.getElementById('appBody').textContent).toContain('필수 확인 · 홍*동 (SO-1)');
    document.querySelector('input[data-ck-item="cut-sheet-cut"]').click();
    await settle();
    expect(calls.find((c) => c.method === 'POST' && c.path === `/work/factory/orders/${O1}/checks`).body).toEqual({ document_id: 'doc-2', role: 'cut', scope_key: 'sheet:1', item_key: 'cut-sheet-cut', checked: true });
    expect(document.querySelector('input[data-ck-item="cut-sheet-cut"]').checked).toBe(true);
    expect(document.getElementById('appBody').textContent).toContain('1/1');
    superseded = true;
    document.querySelector('input[data-ck-item="cut-sheet-cut"]').click();
    await settle();
    expect(document.getElementById('alert').textContent).toContain('새 판');
    expect(document.querySelector('input[data-ck-item="cut-sheet-cut"]').checked).toBe(true);
    document.querySelector('[data-act="ck-back"]').click();
    await settle();
    expect(document.querySelector('[data-act="fw-checks"]')).not.toBe(null);
  });

  test('필수 확인 사진 — 사진 필수 항목은 체크하면 사진 고르기 → 올리기 → 경로를 붙여 체크, 고르지 않으면 되돌린다', async () => {
    let checked = false;
    const view = () => ({ data: {
      order_label: '홍*동 (SO-1)', document: { id: 'doc-1', doc_no: 'WO-1', rev: 1 }, list_version: 'v1', db_ready: true,
      roles: [{ role: 'assembly', label: '조립', done: checked ? 1 : 0, total: 1, must_left: 0, cells: [{ scope_key: 'module:0:0', label: '싱크대 · 1 도어장', items: [
        { key: 'asm-module-photo', label: '포장 전 정면 사진', must: false, photo: 'need', checked, has_photo: checked },
      ] }] }],
    } });
    const calls = mount({
      hash: '#tab=factory',
      routes: {
        'GET /work/me': FACTORY_ME,
        'GET /work/factory': { data: factoryData() },
        [`GET /work/factory/orders/${O1}/checks`]: view,
        [`POST /work/factory/orders/${O1}/checks/photo`]: { status: 201, data: { photo_path: 'co/o/d/11111111-1111-4111-8111-111111111111.jpg' } },
        [`POST /work/factory/orders/${O1}/checks`]: () => { checked = true; return { status: 201, data: { checked: true } }; },
      },
    });
    await settle();
    document.querySelector(`[data-act="fw-checks"][data-order="${O1}"]`).click();
    await settle();
    const input = document.getElementById('ckPhotoFile');
    expect(input).not.toBe(null);
    expect(input.getAttribute('accept')).toBe('image/jpeg,image/png');
    // 고르지 않음 (창을 닫음) → 되돌린다
    input.click = () => { Object.defineProperty(input, 'files', { configurable: true, value: [] }); input.onchange(); };
    document.querySelector('input[data-ck-item="asm-module-photo"]').click();
    await settle();
    expect(document.querySelector('input[data-ck-item="asm-module-photo"]').checked).toBe(false);
    expect(calls.some((c) => c.path.endsWith('/checks/photo'))).toBe(false);
    // 고름 → 올리고 체크
    const file = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], 'a.jpg', { type: 'image/jpeg' });
    const again = () => document.getElementById('ckPhotoFile');
    again().click = function () { Object.defineProperty(this, 'files', { configurable: true, value: [file] }); this.onchange(); };
    document.querySelector('input[data-ck-item="asm-module-photo"]').click();
    await settle();
    const up = calls.find((c) => c.method === 'POST' && c.path === `/work/factory/orders/${O1}/checks/photo`);
    expect(up.auth).toBe('Bearer jwt-test');
    expect(up.type).toBe('image/jpeg');
    expect(calls.find((c) => c.method === 'POST' && c.path === `/work/factory/orders/${O1}/checks`).body).toEqual({
      document_id: 'doc-1', role: 'assembly', scope_key: 'module:0:0', item_key: 'asm-module-photo', checked: true, photo_path: 'co/o/d/11111111-1111-4111-8111-111111111111.jpg',
    });
    expect(document.getElementById('appBody').textContent).toContain('사진 있음');
  });

  test('이 기기에 생산 링크가 있고 배정이 없으면 — 「내 계정에 잇기」, 이으면 링크를 지우고 공장 화면', async () => {
    localStorage.setItem(P.LINK_TOKEN_KEY, LINK_TOKEN);
    let linked = false;
    const calls = mount({
      hash: '#tab=factory',
      routes: {
        'GET /work/me': () => (linked ? FACTORY_ME : PLAIN_ME),
        'POST /work/factory/link': () => {
          linked = true;
          return { status: 201, data: { id: 'f', linked: true } };
        },
        'GET /work/factory': { data: factoryData() },
      },
    });
    await settle();
    expect(document.querySelector('.tab.on').textContent).toContain('공장');
    expect(document.getElementById('appBody').textContent).toContain('생산 링크를 내 계정에 잇기');
    expect(calls.some((c) => c.path === '/work/factory')).toBe(false);
    document.querySelector('[data-act="fw-link"]').click();
    await settle();
    const post = calls.find((c) => c.path === '/work/factory/link');
    expect(post.worker).toBe(LINK_TOKEN);
    expect(post.auth).toBe('Bearer jwt-test');
    expect(localStorage.getItem(P.LINK_TOKEN_KEY)).toBe(null);
    expect(document.getElementById('alert').textContent).toMatch(/이었습니다/);
    expect(calls.some((c) => c.path === '/work/factory')).toBe(true);
    expect(document.querySelector('[data-act="fw-start"]')).not.toBe(null);
  });

  test('잇기 410(틀린 · 끊긴 · 만료 링크) — 이 기기에서 링크를 지우고 서버 문구, 공장 탭이 사라진다', async () => {
    localStorage.setItem(P.LINK_TOKEN_KEY, LINK_TOKEN);
    mount({
      hash: '#tab=factory',
      routes: {
        'GET /work/me': PLAIN_ME,
        'POST /work/factory/link': { status: 410, message: '만료된 링크입니다. 대표에게 새 링크를 받으세요' },
        'GET /work/jobs?tab=mine': { data: { items: [] } },
      },
    });
    await settle();
    document.querySelector('[data-act="fw-link"]').click();
    await settle();
    expect(localStorage.getItem(P.LINK_TOKEN_KEY)).toBe(null);
    expect(document.getElementById('alert').textContent).toBe('만료된 링크입니다. 대표에게 새 링크를 받으세요');
    expect(document.querySelector('a[href="#tab=factory"]')).toBe(null);
  });

  test('정지된 작업자는 링크가 있어도 공장 탭이 없다 · 앱 내 정보의 마이페이지는 me.html', async () => {
    localStorage.setItem(P.LINK_TOKEN_KEY, LINK_TOKEN);
    mount({
      hash: '#tab=me',
      routes: { 'GET /work/me': { data: { ...PLAIN_ME.data, worker: { ...PLAIN_ME.data.worker, status: 'suspended' } } } },
    });
    await settle();
    expect(document.querySelector('a[href="#tab=factory"]')).toBe(null);
    expect(document.querySelector('#appBody a.big').getAttribute('href')).toBe('me.html');
  });
});

describe('작업 화면 꾸밈 — 앱과 같은 색 · 글꼴 · 각진 모서리 (segan/work.css)', () => {
  test('바탕 · 글 · 선 · 주 단추는 v5 토큰, 모서리 · 그림자 없음', () => {
    const vars = Object.fromEntries(
      [...CSS.matchAll(/^\s+(--[a-z]+): ([^;]+);/gm)].map((m) => [m[1], m[2]])
    );
    expect(vars).toMatchObject({
      '--bg': 'var(--v5-well)',
      '--panel': 'var(--v5-paper)',
      '--border': 'var(--v5-line-18)',
      '--text': 'var(--v5-ink)',
      '--muted': 'var(--v5-ink-62)',
      '--accent': 'var(--v5-ink)',
      '--info': 'var(--v5-navy)',
    });
    expect(CSS).not.toMatch(/border-radius|box-shadow/);
    expect(CSS).toMatch(/font-family: var\(--v5-sans\);/);
    expect(CSS).not.toMatch(/#fff\b(?![0-9a-f])/i);
  });

  test('주의 · 위험 색은 회계 · 본사 대시보드와 같은 값', () => {
    const ledger = fs.readFileSync(path.join(ROOT, 'segan/ledger.css'), 'utf8');
    const val = (css, name) => css.match(new RegExp(name + ': (#[0-9a-f]{6});'))[1];
    expect(val(CSS, '--warn')).toBe(val(ledger, '--lg-warn'));
    expect(val(CSS, '--danger')).toBe(val(ledger, '--lg-crit'));
    expect(CSS).toContain(val(ledger, '--lg-warn-bg'));
  });
});


// ── 팩토리 연결 (2026-11-13 「작업자 한 길」 — 작업자는 팩토리마다 연결된다) ──
describe('팩토리 연결', () => {
  beforeEach(() => sessionStorage.clear());
  const WORKER = { id: 'w', status: 'approved', display_name: '테스트', kinds: ['install'] };
  const ME = (links) => ({ data: { ready: true, worker: WORKER, counts: COUNTS, next_job: null, links } });
  const LIST = { data: { items: [] } };

  test('순수 — 카드 · 상세에 팩토리 이름, 내 정보에 연결된 팩토리, 대기 화면에 확인하는 곳', () => {
    const card = { id: '11111111-1111-4111-8111-111111111111', kind: 'install', title: '시험 설치', slots: 1, filled: 0, effective_status: 'open', my: {} };
    expect(P.jobCardHtml({ ...card, company_name: '가나 <인테리어>' }, Date.now(), 'open')).toContain('<div class="jd co">가나 &lt;인테리어&gt;</div>');
    expect(P.jobCardHtml(card, Date.now(), 'open')).not.toContain('jd co');
    expect(P.jobDetailHtml({ ...card, company_name: '가나 인테리어', timeline: [] }, Date.now(), 'open', {})).toContain('<dt>팩토리</dt><dd>가나 인테리어</dd>');
    expect(P.jobDetailHtml({ ...card, timeline: [] }, Date.now(), 'open', {})).not.toContain('<dt>팩토리</dt>');

    expect(P.LINK_STATUS_LABEL).toEqual({ pending: '승인 대기', approved: '연결됨', suspended: '정지', rejected: '승인되지 않음' });
    expect(P.linksHtml(null)).toBe('');
    expect(P.linksHtml([])).toContain('아직 연결된 팩토리가 없습니다.');
    const html = P.linksHtml([
      { company_name: '다담 공장', status: 'approved' },
      { company_name: '가나 <b>', status: 'pending' },
      { company_name: null, status: 'suspended' },
      { company_name: '모르는 상태', status: 'ended' },
    ]);
    expect(html).toContain('<dt>다담 공장</dt><dd>연결됨</dd>');
    expect(html).toContain('<dt>가나 &lt;b&gt;</dt><dd>승인 대기</dd>');
    expect(html).toContain('<dt>이름 없는 팩토리</dt><dd>정지</dd>');
    expect(html).not.toContain('모르는 상태');
    expect(P.workerInfoHtml(WORKER, 'me.html', [{ company_name: '다담 공장', status: 'approved' }])).toContain('<h3>연결된 팩토리</h3>');
    expect(P.workerInfoHtml(WORKER, 'me.html')).not.toContain('연결된 팩토리');
    expect(P.pendingInfoHtml(WORKER, [{ company_name: '가나 인테리어', status: 'pending' }, { company_name: '다담 공장', status: 'approved' }])).toContain('<dt>확인하는 곳</dt><dd>가나 인테리어</dd>');
    expect(P.pendingInfoHtml(WORKER)).not.toContain('확인하는 곳');
    expect(P.linkAskText({ company_name: '가나 인테리어' })).toBe('가나 인테리어에서 작업자로 초대했습니다. 연결을 신청하면 가나 인테리어에서 확인한 뒤 승인합니다. 승인되면 그 팩토리의 작업을 여기서 봅니다.');
    expect(P.linkAskText(null)).toContain('초대한 팩토리에서');
  });

  test('이미 작업자 + 초대 링크 → 어느 팩토리인지 묻고, 「연결 신청하기」를 누르면 신청서 없이 토큰만 보낸다', async () => {
    sessionStorage.setItem(P.INVITE_KEY, TOKEN);
    let linked = false;
    const calls = mount({
      routes: {
        'GET /work/me': () => ME(linked ? [{ company_name: '가나 인테리어', status: 'pending' }] : []),
        'POST /work/invites/peek': { data: { company_name: '가나 인테리어', kinds_preset: [], expires_at: '2099-01-01T00:00:00Z', already_worker: true, link_status: null } },
        'POST /work/claim-invite': () => {
          linked = true;
          return { status: 201, data: { ...WORKER, linked: { company_name: '가나 인테리어', status: 'pending' } } };
        },
        'GET /work/jobs?tab=mine': LIST,
        'GET /work/jobs?tab=open': LIST,
      },
    });
    await settle();
    expect(visible('viewLink')).toBe(true);
    expect(visible('viewApp')).toBe(false);
    expect(document.getElementById('linkTitle').textContent).toBe('가나 인테리어 연결');
    expect(document.getElementById('linkText').textContent).toContain('가나 인테리어에서 작업자로 초대했습니다.');
    expect(calls.find((c) => c.path === '/work/invites/peek').body).toEqual({ token: TOKEN });
    expect(calls.some((c) => c.path === '/work/claim-invite')).toBe(false);

    document.getElementById('linkGo').click();
    await settle();
    expect(calls.find((c) => c.path === '/work/claim-invite').body).toEqual({ token: TOKEN });
    expect(sessionStorage.getItem(P.INVITE_KEY)).toBe(null);
    expect(visible('viewApp')).toBe(true);
    expect(document.getElementById('alert').textContent).toBe('연결을 신청했습니다. 가나 인테리어에서 승인하면 그 팩토리의 작업이 보입니다.');
  });

  test('이미 연결된 팩토리의 초대 · 「그만두기」 · 못 쓰는 초대 — 초대를 쓰지 않고 내 화면으로', async () => {
    const routes = (peek) => ({ 'GET /work/me': ME([]), 'POST /work/invites/peek': peek, 'GET /work/jobs?tab=mine': LIST, 'GET /work/jobs?tab=open': LIST });
    sessionStorage.setItem(P.INVITE_KEY, TOKEN);
    let calls = mount({ routes: routes({ data: { company_name: '다담 공장', already_worker: true, link_status: 'approved' } }) });
    await settle();
    expect(visible('viewApp')).toBe(true);
    expect(document.getElementById('alert').textContent).toBe('이미 연결된 팩토리입니다 — 다담 공장');
    expect(sessionStorage.getItem(P.INVITE_KEY)).toBe(null);
    expect(calls.some((c) => c.path === '/work/claim-invite')).toBe(false);

    sessionStorage.setItem(P.INVITE_KEY, TOKEN);
    calls = mount({ routes: routes({ data: { company_name: '가나 인테리어', already_worker: true, link_status: 'rejected' } }) });
    await settle();
    expect(visible('viewLink')).toBe(true);
    document.getElementById('linkSkip').click();
    await settle();
    expect(visible('viewApp')).toBe(true);
    expect(sessionStorage.getItem(P.INVITE_KEY)).toBe(null);
    expect(calls.some((c) => c.path === '/work/claim-invite')).toBe(false);

    sessionStorage.setItem(P.INVITE_KEY, TOKEN);
    mount({ routes: routes({ status: 410, message: '거둔 초대 링크입니다' }) });
    await settle();
    expect(visible('viewApp')).toBe(true);
    expect(document.getElementById('alert').textContent).toBe('거둔 초대 링크입니다');

    // 옛 서버(미리보기 주소 없음) — 예전 안내 그대로
    sessionStorage.setItem(P.INVITE_KEY, TOKEN);
    mount({ routes: routes(null) });
    await settle();
    expect(visible('viewApp')).toBe(true);
    expect(document.getElementById('alert').textContent).toBe('이미 작업자로 등록돼 있어 초대 링크는 쓰지 않았습니다.');
  });

  test('처음인 사람 + 초대 링크 — 신청서 안내에 초대한 팩토리 이름 (못 읽으면 원래 글)', async () => {
    sessionStorage.setItem(P.INVITE_KEY, TOKEN);
    mount({
      routes: {
        'GET /work/me': { data: { ready: true, worker: null, counts: {} } },
        'POST /work/invites/peek': { data: { company_name: '가나 인테리어', already_worker: false, link_status: null } },
      },
    });
    await settle();
    expect(visible('viewRegister')).toBe(true);
    expect(document.getElementById('regInviteNote').textContent).toBe('가나 인테리어의 초대 링크로 신청합니다. 초대에 작업 종류가 정해져 있으면 그 종류로 등록됩니다. 가나 인테리어에서 승인하면 작업을 볼 수 있습니다.');

    sessionStorage.setItem(P.INVITE_KEY, TOKEN);
    mount({ routes: { 'GET /work/me': { data: { ready: true, worker: null, counts: {} } } } });
    await settle();
    expect(document.getElementById('regInviteNote').textContent).toBe('초대 링크로 신청합니다. 초대에 작업 종류가 정해져 있으면 그 종류로 등록됩니다.');
  });
});

// ── 현장 (2026-11-13 「작업자 한 길」 ⑤ — 수락한 때부터 작업이 끝나고 7일까지, 서버가 연 것만 그린다) ──
describe('현장', () => {
  const SITE = {
    address: '시험시 시험구 시험로 1',
    address_detail: '1동 <1호>',
    floor: '3',
    has_elevator: false,
    elevator_note: '사다리차 필요',
    access_note: '공동현관 #0000',
    contact_name: '시험고객',
    contact_phone: '010-0000-0002',
  };
  const open = (site = SITE, over = {}) =>
    P.jobDetailHtml(detail({ site, site_note: null, my: { assignment_id: 'a', assignment_status: 'confirmed' }, ...over }), NOW, 'mine');

  test('서버가 site 를 주면 현장 카드 — 주소 · 층 · 엘리베이터 · 출입 · 현장 연락처(전화 걸기), 안내 한 줄', () => {
    const html = open();
    expect(html).toContain('<div class="card site-card"><h3>현장</h3>');
    expect(html).toContain('<dt>주소</dt><dd>시험시 시험구 시험로 1 1동 &lt;1호&gt;</dd>');
    expect(html).toContain('<dt>층</dt><dd>3</dd>');
    expect(html).toContain('<dt>엘리베이터</dt><dd>없음 — 사다리차 필요</dd>');
    expect(html).toContain('<dt>출입</dt><dd>공동현관 #0000</dd>');
    expect(html).toContain('<dt>현장 연락처</dt><dd>시험고객 <a href="tel:01000000002">010-0000-0002</a></dd>');
    expect(html).toContain(P.SITE_OPEN_NOTE);
    expect(html).not.toContain('site-note');
    // 현장 카드는 작업 카드 다음 · 「내 상태」 앞
    expect(html.split('<h3>내 상태</h3>')[0]).toContain('site-card');
  });

  test('적힌 칸만 그린다 — 엘리베이터를 모르면 줄이 없고, 전화가 숫자가 아니면 걸기 주소를 만들지 않는다', () => {
    const html = open({ address: '시험시 시험로 2', has_elevator: null, contact_phone: '사무실로 연락' });
    expect(html).toContain('<dt>주소</dt><dd>시험시 시험로 2</dd>');
    expect(html).not.toContain('<dt>층</dt>');
    expect(html).not.toContain('<dt>엘리베이터</dt>');
    expect(html).toContain('<dt>현장 연락처</dt><dd>사무실로 연락</dd>');
    expect(html).not.toContain('tel:');
    expect(P.telOf('010-0000-0002')).toBe('01000000002');
    expect(P.telOf('+82 10 0000 0002')).toBe('+821000000002');
    expect(P.telOf('"><script>')).toBe('');
    expect(open({ has_elevator: true })).toContain('<dt>엘리베이터</dt><dd>있음</dd>');
  });

  test('site 가 없으면 안내 한 줄만 · 안내가 null 이면(현장이 없는 종류) 아무것도 없다 · 빈 site 는 없는 것으로', () => {
    const closed = P.jobDetailHtml(detail(), NOW, 'open');
    expect(closed).toContain('<p class="site-note">현장 주소·연락처는 배정을 수락한 뒤부터 작업이 끝나고 7일까지 열립니다</p>');
    expect(closed).not.toContain('site-card');
    const none = P.jobDetailHtml(detail({ kind: 'assembly', site: null, site_note: null }), NOW, 'open');
    expect(none).not.toContain('site-note');
    expect(none).not.toContain('site-card');
    const empty = open({}, { site_note: '현장 주소·연락처가 아직 입력되지 않았습니다. 팩토리에 확인해 주세요' });
    expect(empty).toContain('<p class="site-note">현장 주소·연락처가 아직 입력되지 않았습니다. 팩토리에 확인해 주세요</p>');
    expect(empty).not.toContain('site-card');
    // 배열 · 글자 같은 틀린 모양은 그리지 않는다
    expect(P.siteHtml({ site: ['x'], site_note: 'y' })).toEqual({ note: '<p class="site-note">y</p>', card: '' });
    expect(P.siteHtml({ site: null }).note).toContain(P.SITE_NOTE);
  });

  test('페이지 — 받은 현장을 그리되 기기 저장소 · 주소에 남기지 않는다', async () => {
    sessionStorage.clear();
    localStorage.clear();
    mount({
      hash: `#job=${J1}`,
      routes: {
        'GET /work/me': { data: { ready: true, worker: { id: 'w', status: 'approved', display_name: '테스트', kinds: ['install'] }, counts: COUNTS } },
        [`GET /work/jobs/${J1}`]: { data: detail({ site: SITE, site_note: null, effective_status: 'filled', my: { assignment_id: A1, assignment_status: 'confirmed' } }) },
      },
    });
    await settle();
    const body = document.getElementById('appBody');
    expect(body.querySelector('.site-card h3').textContent).toBe('현장');
    expect(body.textContent).toContain('시험시 시험구 시험로 1 1동 <1호>');
    expect(body.querySelector('.site-card a[href^="tel:"]').getAttribute('href')).toBe('tel:01000000002');
    const kept = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }) + window.location.href;
    for (const v of ['시험로', '0000-0002', '시험고객', '공동현관']) expect(kept).not.toContain(v);
  });
});

// ── 작업 종류 여섯 · 「이 일로 바로」 초대 (2026-11-13 「작업자 한 길」 둘째 묶음 — DB 0065) ──
describe('작업 종류 여섯 · 이 일로 바로', () => {
  beforeEach(() => sessionStorage.clear());
  const WORKER = { id: 'w', status: 'approved', display_name: '테스트', kinds: ['install', 'demolition'] };
  const ME = { data: { ready: true, worker: WORKER, counts: COUNTS, next_job: null, links: [] } };
  const LIST = { data: { items: [] } };

  test('순수 — 철거 · 재단 · 엣지 이름표, 철거는 회사가 검수하는 현장 일. 초대의 작업 한 줄', () => {
    expect(P.KIND_LABEL.demolition).toBe('철거');
    const card = { id: '11111111-1111-4111-8111-111111111111', title: '철거', slots: 1, filled: 0, effective_status: 'open', my: {} };
    expect(P.jobCardHtml({ ...card, kind: 'demolition' }, NOW, 'mine')).toContain('<span class="chip k-demolition">철거</span>');
    expect(P.jobCardHtml({ ...card, kind: 'cutting', title: '재단' }, NOW, 'mine')).toContain('<span class="chip k-cutting">재단</span>');
    const started = (kind) =>
      P.jobDetailHtml(detail({ kind, site_note: null, effective_status: 'in_progress', my: { assignment_id: A1, assignment_status: 'started' } }), NOW, 'mine');
    expect(started('demolition')).toContain('완료 보고를 보내면 회사가 검수한 뒤 완료로 바뀝니다.');
    expect(started('edge')).toContain('완료 보고를 보내면 바로 완료로 기록됩니다.');

    expect(P.inviteJobText({ kind: 'install', starts_at: '2026-10-21T00:00:00Z' })).toBe('10/21(수) 설치 작업');
    expect(P.inviteJobText({ kind: 'demolition', starts_at: null })).toBe('철거 작업');
    expect(P.inviteJobText({ kind: 'assembly', starts_at: null })).toBe('조립 작업');
    expect(P.inviteJobText({ kind: 'paint' })).toBe('');
    expect(P.inviteJobText(null)).toBe('');
    const peek = { company_name: '가나 인테리어', job: { kind: 'demolition', starts_at: null } };
    expect(P.linkAskText({ ...peek, link_status: 'approved' })).toBe(
      '가나 인테리어에서 철거 작업을 맡기려고 합니다. 「작업 받기」를 누르면 「내 작업」에 초대로 들어옵니다. 수락해야 확정됩니다.'
    );
    expect(P.linkAskText({ ...peek, link_status: null })).toBe(
      '가나 인테리어에서 철거 작업을 맡기려고 초대했습니다. 연결을 신청하면 가나 인테리어에서 확인한 뒤 승인합니다. 승인되면 그 작업이 「내 작업」에 초대로 들어옵니다.'
    );
    // 작업이 없는 초대는 예전 글
    expect(P.linkAskText({ company_name: '가나 인테리어' })).toContain('가나 인테리어에서 작업자로 초대했습니다.');
  });

  test('신청서 — 종류에 철거가 있다 (두 페이지 모두)', () => {
    const fs = require('fs');
    const path = require('path');
    for (const file of ['worker.html', 'segan/work.html']) {
      const html = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
      expect(html).toContain('name="kind_demolition" value="demolition" data-kind /> 철거</label>');
    }
  });

  test('이미 연결된 팩토리의 「이 일로 바로」 초대 — 「작업 받기」 → 그 작업이 초대로 들어오고 그 작업을 연다', async () => {
    sessionStorage.setItem(P.INVITE_KEY, TOKEN);
    const calls = mount({
      routes: {
        'GET /work/me': ME,
        'POST /work/invites/peek': { data: { company_name: '가나 인테리어', already_worker: true, link_status: 'approved', job: { kind: 'install', starts_at: '2026-10-21T00:00:00Z' } } },
        'POST /work/claim-invite': { status: 201, data: { ...WORKER, linked: { company_name: '가나 인테리어', status: 'approved' }, offered_job_id: J1 } },
        'GET /work/jobs?tab=mine': LIST,
        'GET /work/jobs?tab=open': LIST,
        [`GET /work/jobs/${J1}`]: { data: detail({ my: { assignment_id: A1, assignment_status: 'offered' } }) },
      },
    });
    await settle();
    expect(visible('viewLink')).toBe(true);
    expect(document.getElementById('linkTitle').textContent).toBe('가나 인테리어 작업 초대');
    expect(document.getElementById('linkText').textContent).toContain('10/21(수) 설치 작업을 맡기려고 합니다.');
    expect(document.getElementById('linkGo').textContent).toBe('작업 받기');
    document.getElementById('linkGo').click();
    await settle();
    expect(calls.find((c) => c.path === '/work/claim-invite').body).toEqual({ token: TOKEN });
    expect(sessionStorage.getItem(P.INVITE_KEY)).toBe(null);
    expect(window.location.hash).toBe(`#job=${J1}`);
    expect(document.getElementById('alert').textContent).toBe('작업이 「내 작업」에 초대로 들어왔습니다. 내용을 보고 수락해 주세요.');
  });

  test('작업이 이미 끝난 초대 — 그렇게 알린다. 작업 없는 초대로 이미 연결된 팩토리면 예전처럼 쓰지 않는다', async () => {
    sessionStorage.setItem(P.INVITE_KEY, TOKEN);
    mount({
      routes: {
        'GET /work/me': ME,
        'POST /work/invites/peek': { data: { company_name: '가나 인테리어', already_worker: true, link_status: 'approved', job: { kind: 'cutting', starts_at: null } } },
        'POST /work/claim-invite': { status: 201, data: { ...WORKER, linked: { company_name: '가나 인테리어', status: 'approved' }, offered_job_id: null } },
        'GET /work/jobs?tab=mine': LIST,
        'GET /work/jobs?tab=open': LIST,
      },
    });
    await settle();
    document.getElementById('linkGo').click();
    await settle();
    expect(document.getElementById('alert').textContent).toBe('이 작업은 이미 끝났거나 받을 수 없습니다.');

    sessionStorage.setItem(P.INVITE_KEY, TOKEN);
    const calls = mount({
      routes: {
        'GET /work/me': ME,
        'POST /work/invites/peek': { data: { company_name: '가나 인테리어', already_worker: true, link_status: 'approved', job: null } },
        'GET /work/jobs?tab=mine': LIST,
        'GET /work/jobs?tab=open': LIST,
      },
    });
    await settle();
    expect(visible('viewApp')).toBe(true);
    expect(calls.some((c) => c.path === '/work/claim-invite')).toBe(false);
    expect(sessionStorage.getItem(P.INVITE_KEY)).toBe(null);
  });

  test('처음인 사람 — 신청서 안내에 그 작업을 적는다 · 연결 안 된 작업자는 「연결 신청하기」', async () => {
    sessionStorage.setItem(P.INVITE_KEY, TOKEN);
    mount({
      routes: {
        'GET /work/me': { data: { ready: true, worker: null, counts: {} } },
        'POST /work/invites/peek': { data: { company_name: '가나 인테리어', already_worker: false, link_status: null, job: { kind: 'demolition', starts_at: null } } },
      },
    });
    await settle();
    expect(document.getElementById('regInviteNote').textContent).toBe(
      '가나 인테리어의 초대 링크로 신청합니다. 초대에 작업 종류가 정해져 있으면 그 종류로 등록됩니다. 가나 인테리어에서 승인하면 철거 작업이 「내 작업」에 초대로 들어옵니다.'
    );

    sessionStorage.setItem(P.INVITE_KEY, TOKEN);
    mount({
      routes: {
        'GET /work/me': ME,
        'POST /work/invites/peek': { data: { company_name: '가나 인테리어', already_worker: true, link_status: null, job: { kind: 'demolition', starts_at: null } } },
        'GET /work/jobs?tab=mine': LIST,
        'GET /work/jobs?tab=open': LIST,
      },
    });
    await settle();
    expect(document.getElementById('linkTitle').textContent).toBe('가나 인테리어 연결');
    expect(document.getElementById('linkGo').textContent).toBe('연결 신청하기');
    expect(document.getElementById('linkText').textContent).toContain('승인되면 그 작업이 「내 작업」에 초대로 들어옵니다.');
  });
});

// ── 2026-11-14 납품 종류 · 스스로 연결 끊기 ─────────────────────────────
describe('납품 종류 · 연결 끊기', () => {
  const L1 = '77777777-7777-4777-8777-777777777771';
  const L2 = '77777777-7777-4777-8777-777777777772';
  const L3 = '77777777-7777-4777-8777-777777777773';
  const WORKER = { id: 'w', status: 'approved', display_name: '시험기사', phone: null, kinds: ['install', 'delivery'], region_label: null, photo_consent: false, consent_version: 'v1' };
  beforeEach(() => sessionStorage.clear());

  test('순수 — 납품 이름표 · 현장 일(팩토리가 확인) · 신청서의 종류 칸 (두 페이지 모두)', () => {
    expect(P.KIND_LABEL.delivery).toBe('납품');
    const card = { id: '11111111-1111-4111-8111-111111111111', title: '납품', slots: 1, filled: 0, effective_status: 'open', my: {} };
    expect(P.jobCardHtml({ ...card, kind: 'delivery' }, Date.now(), 'mine')).toContain('<span class="chip k-delivery">납품</span>');
    expect(P.inviteJobText({ kind: 'delivery', starts_at: null })).toBe('납품 작업');
    for (const html of [HTML, OLD]) expect(html).toContain('name="kind_delivery" value="delivery" data-kind /> 납품</label>');
  });

  test('순수 — 연결 카드: 연결 id 가 있는 대기 · 연결됨 · 정지 줄에만 단추. 묻는 글은 맡은 일을 미리 알린다', () => {
    const html = P.linksHtml([
      { id: L1, company_name: '가나 <인테리어>', status: 'approved', offered: 1, working: 2 },
      { id: L2, company_name: '다라 가구', status: 'pending', offered: 0, working: 0 },
      { id: L3, company_name: '마바 목공', status: 'rejected' },
      { company_name: '옛 서버', status: 'approved' },
    ]);
    expect(html).toContain(`<dt>가나 &lt;인테리어&gt;</dt><dd>연결됨 <button type="button" class="link-leave" data-act="leave-link" data-id="${L1}">연결 끊기</button></dd>`);
    expect(html).toContain(`data-id="${L2}">신청 거두기</button>`);
    expect(html).toContain('<dt>마바 목공</dt><dd>승인되지 않음</dd>'); // 반려된 연결은 끊을 것이 없다
    expect(html).toContain('<dt>옛 서버</dt><dd>연결됨</dd>'); // 연결 id 가 없으면 단추도 없다
    expect(html.match(/data-act="leave-link"/g)).toHaveLength(2);
    expect(html).toContain('다시 연결하려면 그 팩토리의 초대 링크가 필요합니다.');
    expect(P.linksHtml([{ company_name: '옛 서버', status: 'approved' }])).not.toContain('연결을 끊으면');
    expect([...P.LEAVABLE_LINKS]).toEqual(['pending', 'approved', 'suspended']);

    expect(P.leaveAskText({ company_name: '가나 인테리어', status: 'approved', offered: 1, working: 2 })).toBe(
      '가나 인테리어와(과)의 연결을 끊을까요? 답하지 않은 초대 1건은 거절로 끝납니다. 수락한 작업 2건은 끝까지 진행해야 합니다. 다시 연결하려면 그 팩토리의 초대 링크가 필요합니다.'
    );
    expect(P.leaveAskText({ company_name: '가나 인테리어', status: 'suspended', offered: 0, working: 0 })).toBe(
      '가나 인테리어와(과)의 연결을 끊을까요? 다시 연결하려면 그 팩토리의 초대 링크가 필요합니다.'
    );
    expect(P.leaveAskText({ company_name: '다라 가구', status: 'pending' })).toBe('다라 가구에 낸 연결 신청을 거둘까요?');
    expect(P.leaveAskText(null)).toContain('이 팩토리');
  });

  test('내 정보 › 「연결 끊기」 — 되묻고, 보내고, 다시 읽어 줄이 사라진다. 취소하면 보내지 않는다', async () => {
    let left = false;
    const links = () => [
      ...(left ? [] : [{ id: L1, company_name: '가나 인테리어', status: 'approved', offered: 1, working: 0 }]),
      { id: L2, company_name: '다라 가구', status: 'pending', offered: 0, working: 0 },
    ];
    const calls = mount({
      hash: '#tab=me',
      routes: {
        'GET /work/me': () => ({ data: { ready: true, worker: WORKER, counts: COUNTS, next_job: null, factory: null, links: links() } }),
        [`POST /work/links/${L1}/leave`]: () => {
          left = true;
          return { data: { id: L1, status: 'ended', company_name: '가나 인테리어', declined: 1, working: 0 } };
        },
        [`POST /work/links/${L2}/leave`]: () => ({ status: 409, message: '그 사이 연결 상태가 바뀌었습니다. 새로 고친 뒤 다시 시도하세요' }),
      },
    });
    await settle();
    const body = () => document.getElementById('appBody');
    const btn = (id) => body().querySelector(`[data-act="leave-link"][data-id="${id}"]`);
    expect(btn(L1).textContent).toBe('연결 끊기');
    expect(btn(L2).textContent).toBe('신청 거두기');
    // 취소하면 보내지 않는다
    window.confirm = jest.fn(() => false);
    btn(L1).click();
    await settle();
    expect(window.confirm).toHaveBeenCalledWith('가나 인테리어와(과)의 연결을 끊을까요? 답하지 않은 초대 1건은 거절로 끝납니다. 다시 연결하려면 그 팩토리의 초대 링크가 필요합니다.');
    expect(calls.filter((c) => c.method === 'POST')).toEqual([]);
    // 끊는다
    window.confirm = jest.fn(() => true);
    btn(L1).click();
    await settle();
    const sent = calls.filter((c) => c.method === 'POST');
    expect(sent.map((c) => [c.path, c.body, c.auth])).toEqual([[`/work/links/${L1}/leave`, {}, 'Bearer jwt-test']]);
    expect(btn(L1)).toBeNull();
    expect(body().textContent).not.toContain('가나 인테리어');
    expect(document.body.textContent).toContain('연결을 끊었습니다.');
    // 서버가 막으면 그 글 — 줄은 그대로
    btn(L2).click();
    await settle();
    expect(window.confirm).toHaveBeenLastCalledWith('다라 가구에 낸 연결 신청을 거둘까요?');
    expect(document.body.textContent).toContain('그 사이 연결 상태가 바뀌었습니다');
    expect(btn(L2)).not.toBeNull();
  });
});

describe('초대받은 일 상세 — 「모집중」 칩을 같이 붙이지 않는다 (2026-12-05 리허설 F22)', () => {
  test('초대 받음 → 그 칩만, 직접 신청할 모집 일은 모집중', () => {
    const invited = P.jobDetailHtml(detail({ status: 'open', effective_status: 'open', my: { assignment_id: A1, assignment_status: 'offered' } }), NOW, 'mine');
    const chips = invited.match(/<div class="chips">[\s\S]*?<\/div>/)[0];
    expect(chips).toContain('초대 받음');
    expect(chips).not.toContain('모집중');
    const open = P.jobDetailHtml(detail({ status: 'open', effective_status: 'open' }), NOW, 'open');
    expect(open.match(/<div class="chips">[\s\S]*?<\/div>/)[0]).toContain('모집중');
  });
});
