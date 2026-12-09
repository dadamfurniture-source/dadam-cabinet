/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect, afterEach, __dirname, document, window, DOMParser, sessionStorage, jest, URL, setTimeout */
/**
 * SEGAN ④ 상담 신청 (segan/consult.html + segan/consult.js) + database/consultations-app.sql.
 *
 *   - 저장은 consultation.html 과 같은 길 (Supabase consultations insert) — 새 엔드포인트 없음
 *   - 고객이 적는 칸은 필수만 (2026-12-07 대표님) — 이름 · 연락처 · 시공 지역 · 철거 · 시공 완료 희망 날짜 · 요청 사항 · 동의.
 *     뺀 칸: 연락 방법(전화 갈래) · 품목 칩 · 도어 마감 · 가격대 · 연락 시간 (+ 상담 종류 · 공간 · 치수 · 예산 · 스타일)
 *   - 품목은 고르지 않는다 — 연출컷 품목 하나를 그대로 보낸다 (shoe → shoerack 만 바꾸고, 서버 목록에 없으면 other)
 *   - 시공 완료 희망 날짜 = 연 · 월 · 일 select 셋 (올해 ~ 내후년, 지난 달 · 날은 목록에 없다, 일부만 고르면 막는다)
 *   - 상담받을 곳은 고르지 않는다 (모두 다담 본사 → 업체 배정). 시공 지역은 언제나 필수
 *   - 동의 — 수집 · 이용(안내 글) · 업체 제공(선택) · 시공 사진 학습(선택). 글은 그대로다
 *   - 시공 지역 목록 = consultation.html
 *   - 보내는 칸은 consultation.html 이 쓰는 칸 + SQL 파일 · 0019 가 더하는 칸뿐
 *   - 새 칸이 없으면 신청서 대신 「아직 받을 수 없습니다」 + 전화
 *   - ?g= 가 없으면 일반 상담 — consultation.html 과 같은 칸 · 검사 · 동의 · insert, 로그인 없이도
 *     (consultation.html 의 「상세설계 권한 신청」 한 칸만 앱에 두지 않는다 — 견줄 때 그 칸만 뺀다)
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const AuthRedirect = require('../js/auth-redirect.js');
const SQL = read('database/consultations-app.sql');
// 도어 마감 · 철거 · 가격대 · 업체 제공 동의 칸 — database/migrations/0019 (DB 쪽 PR) 가 더한다
const COLUMNS_0019 = [
  'door_finish',
  'demolition_needed',
  'wanted_price_tier',
  'third_party_agreed_at',
  'consent_version',
];
const MIGRATION_0019 = (() => {
  const dir = path.join(ROOT, 'database/migrations');
  const f = fs.readdirSync(dir).find((n) => /^0019_.*\.sql$/.test(n));
  return f ? read('database/migrations/' + f) : null;
})();
// 시공 완료 희망 날짜 칸 — database/migrations/0021 (DB 쪽 PR) 이 더한다
const COLUMNS_0021 = ['wanted_done_date'];
const MIGRATION_0021 = (() => {
  const dir = path.join(ROOT, 'database/migrations');
  const f = fs.readdirSync(dir).find((n) => /^0021_.*\.sql$/.test(n));
  return f ? read('database/migrations/' + f) : null;
})();
// 0044 시공 사진 학습 활용 동의 (2026-11-06 작업 분배 ⑥)
const COLUMNS_0044 = ['photo_learn_agreed_at'];
const MIGRATION_0044 = (() => {
  const dir = path.join(ROOT, 'database/migrations');
  const f = fs.readdirSync(dir).find((n) => /^0044_.*.sql$/.test(n));
  return f ? read('database/migrations/' + f) : null;
})();
const ID = '11111111-2222-4333-8444-555555555555';
const API = 'https://gen.example.workers.dev/api/generate';
const SESSION = {
  access_token: 'tok-1',
  user: {
    id: 'user-1',
    email: 'customer@example.com',
    user_metadata: { name: '메타 이름', phone: '010-9999-0000' },
  },
};
// 시계를 세워 둔다 — 한국 시간 2026-12-07 낮 12시 (load 가 Date.now 를 이 값으로 둔다, 시험마다 now 로 바꿀 수 있다)
const NOW = Date.parse('2026-12-07T03:00:00Z');
/** 오늘(KST)에서 days 날 뒤 'YYYY-MM-DD' */
const kstDay = (days) =>
  new Date(Date.now() + 9 * 3600 * 1000 + days * 86400000).toISOString().slice(0, 10);
const QUOTE = { items: [{ name: '하부장 캐비닛', total: 1280000 }], total: 3128400 };
const GEN = {
  id: ID,
  status: 'done',
  category: 'sink',
  options: { design_style: 'modern-minimal', door_color: 'white' },
  images: [0, 1, 2, 3].map((i) => ({
    url: `https://example.supabase.co/sign/v${i}.png?token=t`,
    label: i ? '추천' : '싱크대 · 기본안',
  })),
  quote: QUOTE,
};

function res(status, body) {
  return { ok: status < 400, status, json: async () => body };
}

async function load(options = {}) {
  const opts = {
    session: SESSION,
    url: `/segan/consult.html?g=${ID}`,
    profile: { name: '김고객', phone: '010-2222-3333', sido: '대구광역시', gugun: '북구' },
    columnsMissing: false,
    insertError: null,
    gen: GEN,
    now: NOW,
    ...options,
  };
  jest.spyOn(Date, 'now').mockReturnValue(opts.now);
  const doc = new DOMParser().parseFromString(read('segan/consult.html'), 'text/html');
  document.body.innerHTML = doc.body.innerHTML;
  for (const a of [...document.body.attributes]) document.body.removeAttribute(a.name);
  for (const a of [...doc.body.attributes]) document.body.setAttribute(a.name, a.value);
  window.history.replaceState(null, '', opts.url);
  sessionStorage.clear();
  for (const k of ['SeganShell', 'SeganMake', 'SeganRegions', 'SeganConsult']) delete window[k];
  window.DADAM_CONFIG = {
    supabase: { url: 'https://example.supabase.co', anonKey: 'anon' },
    generateApi: { url: API },
  };
  const calls = { inserts: [], probes: [], fetch: [], updates: [] };
  window.supabase = {
    createClient: () => ({
      auth: { getSession: async () => ({ data: { session: opts.session } }) },
      from: (table) => {
        const q = { table, eq: [] };
        const chain = {
          select: (cols) => {
            if (table === 'consultations') calls.probes.push(cols);
            return chain;
          },
          update: (row) => {
            q.row = row;
            calls.updates.push(q);
            return chain;
          },
          eq: (c, v) => {
            q.eq.push([c, v]);
            return chain;
          },
          limit: async () =>
            opts.columnsMissing
              ? {
                  data: null,
                  error: { message: 'column consultations.generation_id does not exist' },
                }
              : { data: [], error: null },
          maybeSingle: async () => ({
            data: table === 'profiles' ? opts.profile : null,
            error: null,
          }),
          insert: async (row) => {
            calls.inserts.push({ table, row });
            return { error: opts.insertError };
          },
        };
        return chain;
      },
    }),
  };
  window.fetch = jest.fn(async (url, init = {}) => {
    calls.fetch.push({ url, auth: (init.headers || {}).Authorization });
    if (url === `https://gen.example.workers.dev/api/generate/${ID}`) {
      return opts.gen
        ? res(200, { success: true, generation: opts.gen })
        : res(404, { success: false });
    }
    throw new Error('예상하지 못한 요청: ' + url);
  });
  // 셸은 로그인한 화면에서 가입 동의 창(consent.js) · 종(notifications.js)을 늦게 싣는다 — 로그인 칸이 없는 이 화면에서도
  //   (2026-12-09). jsdom 은 <script src> 를 받지 않으니 consent.js 는 실제 파일을 돌리고 onload 를 불러 준다 (브라우저가 하는 일).
  //   여기 회원은 동의 기록이 빈 칸이 아니라(가짜 profiles 에 terms_agreed_at 칸이 없다) 창은 뜨지 않는다.
  //   동의 전 회원의 길은 __tests__/segan-consent-public.test.js
  delete window.SeganConsent;
  const realAppend = document.head.appendChild.bind(document.head);
  jest.spyOn(document.head, 'appendChild').mockImplementation((node) => {
    if (!node || node.tagName !== 'SCRIPT') return realAppend(node);
    if (/(^|\/)consent\.js(\?|$)/.test(String(node.getAttribute('src') || '')))
      setTimeout(() => {
        (0, eval)(read('segan/consent.js'));
        if (node.onload) node.onload();
      }, 0);
    return node;
  });
  for (const f of ['segan/shell.js', 'segan/make.js', 'segan/regions.js', 'segan/consult.js'])
    (0, eval)(read(f));
  await window.SeganConsult.ready;
  return calls;
}

const $ = (id) => document.getElementById(id);
const visible = (el) => {
  for (let n = el; n && n !== document.body; n = n.parentElement) if (n.hidden) return false;
  return true;
};
const view = () =>
  [...document.querySelectorAll('[data-cs-view]')]
    .filter((e) => !e.hidden)
    .map((e) => e.getAttribute('data-cs-view'));
const flush = () => new Promise((r) => setTimeout(r, 0));
async function send() {
  $('csForm').dispatchEvent(new window.Event('submit', { cancelable: true }));
  await flush();
}
function pick(name, value) {
  const el = document.querySelector(`input[name="${name}"][value="${value}"]`);
  el.checked = true;
  el.dispatchEvent(new window.Event('change'));
}
/** select 한 칸을 고른다 (시공 완료 희망 날짜의 연 · 월 · 일) */
function choose(id, value) {
  $(id).value = value;
  $(id).dispatchEvent(new window.Event('change'));
}
/** 필수로 고르는 칸은 철거 하나 (이름 · 연락처 · 지역은 프로필로 채워진다. 수집 · 이용은 체크 칸 없이 안내 글 — 2026-11-23) */
function fillRequired() {
  pick('demolition', 'yes');
}
const radios = (name) =>
  [...document.querySelectorAll(`input[name="${name}"]`)].map((el) => [
    el.value,
    el.closest('label').textContent.trim(),
  ]);

afterEach(() => jest.restoreAllMocks());

describe('들어오기 전', () => {
  test('로그인 없음 — 로그인 후 이 페이지(연출컷 id 포함)로 돌아온다, 아무것도 묻지 않는다', async () => {
    const calls = await load({ session: null });
    expect(view()).toEqual(['signed-out']);
    const href = $('csLogin').getAttribute('href');
    const url = new URL(href, `https://dadamfurniture.com/segan/consult.html?g=${ID}`);
    expect(url.pathname).toBe('/login.html');
    expect(AuthRedirect.fromSearch(url.search)).toBe(`segan/consult.html?g=${ID}`);
    expect(calls.fetch).toEqual([]);
    expect(calls.probes).toEqual([]);
  });

  test('연출컷 id 가 틀리면 — 만들기로 가는 길과 전화 (?g= 가 아예 없으면 일반 상담)', async () => {
    await load({ url: '/segan/consult.html?g=not-a-uuid' });
    expect(view()).toEqual(['no-gen']);
    expect(visible($('csTelLine'))).toBe(true);
    expect($('csTelLine').querySelector('a').getAttribute('href')).toBe('tel:01077386822');
  });

  test('새 칸이 아직 없으면(SQL 적용 전) — 신청서 대신 「아직 받을 수 없습니다」 + 전화', async () => {
    const calls = await load({ columnsMissing: true });
    expect(view()).toEqual(['unavailable']);
    expect(calls.probes).toEqual([
      'generation_id,quote,sido,gugun,privacy_agreed_at,' +
        'demolition_needed,third_party_agreed_at,consent_version,wanted_done_date,photo_learn_agreed_at',
    ]);
    expect(visible($('csTelLine'))).toBe(true);
    expect(calls.inserts).toEqual([]);
  });

  test('연출컷을 못 찾으면 — 안내', async () => {
    await load({ gen: null });
    expect(view()).toEqual(['no-gen']);
    expect($('csNoGenTitle').textContent).toBe('연출컷을 찾지 못했습니다');
  });
});

describe('신청서', () => {
  test('보내는 연출컷 요약 · 프로필로 채운 이름 · 연락처 · 지역 · 결과로 돌아가는 길', async () => {
    const calls = await load();
    expect(view()).toEqual(['form']);
    expect(calls.fetch[0]).toEqual({
      url: `https://gen.example.workers.dev/api/generate/${ID}`,
      auth: 'Bearer tok-1',
    });
    expect($('csSumLine1').textContent).toBe('싱크대 · 모던 미니멀 · 화이트');
    // 기준 견적(3,128,400원)과 최소(−10 %) · 최대(+50 %) (2026-12-02 대표님)
    expect($('csSumLine2').textContent).toBe('예상 견적 313만 원 (최저 예상 282만 원 ~ 최고 예상 469만 원) · 연출컷 4장');
    expect($('csThumb').getAttribute('src')).toBe(GEN.images[0].url);
    expect($('csName').value).toBe('김고객');
    expect($('csPhone').value).toBe('010-2222-3333');
    expect($('csSido').value).toBe('대구광역시');
    expect($('csGugun').value).toBe('북구');
    expect($('csBack').getAttribute('href')).toBe(`make.html?g=${ID}#result`);
    expect(document.querySelector('[aria-current="page"]').getAttribute('data-tab-link')).toBe(
      'make'
    );
  });

  test('프로필이 비면 가입 정보(user_metadata)로 채운다 — consultation.html 과 같은 출처', async () => {
    await load({ profile: null });
    expect($('csName').value).toBe('메타 이름');
    expect($('csPhone').value).toBe('010-9999-0000');
    expect($('csSido').value).toBe('');
  });

  test('적는 칸은 필수만 — 이름 · 연락처 · 지역 · 철거 · 희망 날짜 · 요청 사항 · 동의 (2026-12-07 대표님)', async () => {
    await load();
    // 칸 차례 — 신청서 안의 고르는 것 · 적는 것 모두
    expect(
      [...$('csForm').querySelectorAll('input, select, textarea')].map(
        (el) => el.id || `${el.name}=${el.value}`
      )
    ).toEqual([
      'csName',
      'csPhone',
      'csSido',
      'csGugun',
      'csAddress',
      'demolition=yes',
      'demolition=no',
      'csWantY',
      'csWantM',
      'csWantD',
      'csDesc',
      'csAgreeAll',
      'csAgreeThird',
      'csAgreePhoto',
    ]);
    expect([...$('csForm').querySelectorAll('.mk-input > span')].map((s) => s.textContent)).toEqual([
      '이름 · 필수',
      '연락처 · 필수',
      '시공 지역 · 시/도 · 필수',
      '시/군/구 · 필수',
      '시공 주소 · 선택',
      '요청 사항 · 선택',
    ]);
    // 시공 주소 — 선택 · 200자 (2026-12-08 F28)
    expect($('csAddress').getAttribute('maxlength')).toBe('200');
    expect($('csAddress').getAttribute('placeholder')).toBe('동 · 호수까지 — 실측 때 다시 확인합니다');
    expect([...$('csForm').querySelectorAll('legend')].map((l) => l.textContent)).toEqual([
      '철거가 필요한가요? · 필수',
      '시공 완료 희망 날짜 (예: 입주 날) · 선택',
    ]);
    expect($('csDesc').getAttribute('placeholder')).toBe('언제쯤 현장상담 가능해요');
    // 단추는 「상담 신청하기」 하나
    expect(
      [...$('csForm').querySelectorAll('button, a.mk-btn')].map((b) => [b.id, b.textContent.trim()])
    ).toEqual([['csSubmit', '상담 신청하기']]);
  });

  test('뺀 칸 — 연락 방법(전화 갈래) · 품목 칩 · 도어 마감 · 가격대 · 연락 시간, 그리고 상담 종류 · 공간 · 치수 · 예산 · 스타일', async () => {
    await load();
    for (const id of [
      'csItems',
      'csTime',
      'csWantDate',
      'csCall',
      'csCallNum',
      'csTel',
      'csHoursNote',
      'consultationType',
      'furnitureCategories',
      'spaceType',
      'spaceWidth',
      'budgetRange',
      'stylePreference',
      'preferredDate',
    ]) {
      expect([id, document.getElementById(id)]).toEqual([id, null]);
    }
    for (const name of ['how', 'item', 'doorFinish', 'priceTier'])
      expect([name, document.querySelectorAll(`input[name="${name}"]`).length]).toEqual([name, 0]);
    expect($('csForm').querySelectorAll('input[type="date"]')).toHaveLength(0);
    // 칸 이름 — 수집 안내 글(고치지 않는다)은 빼고 본다
    const names = [...$('csForm').querySelectorAll('legend, .mk-input > span, .cs-opt, .cs-choice')]
      .map((el) => el.textContent)
      .join(' ');
    expect(names.replace(/시공 완료 희망 날짜/g, '')).not.toMatch(
      /연락할까요|전화하기|품목|도어 마감|가격대|연락 받기|예산|상담 유형|가구 종류|희망 날짜|설치 공간/
    );
  });

  describe('시공 완료 희망 날짜 — 연 · 월 · 일 (시계: 2026-12-07 낮, 한국 시간)', () => {
    const values = (id) => [...$(id).options].map((o) => o.value);
    const texts = (id) => [...$(id).options].map((o) => o.textContent);
    const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i));

    test('처음 — 연도는 올해 ~ 내후년, 월 · 일은 앞 칸을 고른 뒤에 열린다, 아무것도 골라 두지 않는다', async () => {
      await load();
      expect(texts('csWantY')).toEqual(['연도', '2026년', '2027년', '2028년']);
      expect(values('csWantY')).toEqual(['', '2026', '2027', '2028']);
      expect([$('csWantY').value, $('csWantM').value, $('csWantD').value]).toEqual(['', '', '']);
      expect([$('csWantY').disabled, $('csWantM').disabled, $('csWantD').disabled]).toEqual([
        false,
        true,
        true,
      ]);
      expect(texts('csWantM')).toEqual(['월']);
      expect(texts('csWantD')).toEqual(['일']);
      // 화면 읽기 — 묶음 이름 + 칸 이름
      expect($('csWantY').closest('fieldset').querySelector('legend').textContent).toBe(
        '시공 완료 희망 날짜 (예: 입주 날) · 선택'
      );
      expect(['csWantY', 'csWantM', 'csWantD'].map((id) => $(id).getAttribute('aria-label'))).toEqual([
        '연도',
        '월',
        '일',
      ]);
    });

    test('지난 달 · 지난 날은 목록에 없다 — 올해는 이번 달부터, 이번 달은 오늘부터', async () => {
      await load();
      choose('csWantY', '2026');
      expect($('csWantM').disabled).toBe(false);
      expect(values('csWantM')).toEqual(['', '12']);
      expect(texts('csWantM')).toEqual(['월', '12월']);
      expect($('csWantD').disabled).toBe(true);
      choose('csWantM', '12');
      expect($('csWantD').disabled).toBe(false);
      expect(values('csWantD')).toEqual([''].concat(range(7, 31)));
      expect(texts('csWantD').slice(0, 2)).toEqual(['일', '7일']);
      // 다음 해는 1월 1일부터
      choose('csWantY', '2027');
      expect(values('csWantM')).toEqual([''].concat(range(1, 12)));
      choose('csWantM', '1');
      expect(values('csWantD')).toEqual([''].concat(range(1, 31)));
    });

    test.each([
      ['2027', '1', 31],
      ['2027', '2', 28],
      ['2028', '2', 29], // 윤년
      ['2027', '4', 30],
      ['2027', '12', 31],
    ])('달마다 날 수 — %s년 %s월은 %i일까지', async (y, m, last) => {
      await load();
      choose('csWantY', y);
      choose('csWantM', m);
      expect(values('csWantD')).toEqual([''].concat(range(1, last)));
    });

    test('앞 칸을 바꾸면 — 새 목록에 있는 값은 지키고, 없는 값은 비운다. 연도를 비우면 월 · 일도 비우고 잠근다', async () => {
      await load();
      choose('csWantY', '2028');
      choose('csWantM', '2');
      choose('csWantD', '29');
      // 2027년 2월에는 29일이 없다 — 월은 남고 일만 비운다
      choose('csWantY', '2027');
      expect([$('csWantM').value, $('csWantD').value]).toEqual(['2', '']);
      expect(values('csWantD')).toEqual([''].concat(range(1, 28)));
      choose('csWantD', '15');
      // 3월에도 15일은 있다
      choose('csWantM', '3');
      expect($('csWantD').value).toBe('15');
      // 올해(2026)에는 3월이 지났다 — 월 · 일을 비우고 일은 잠근다
      choose('csWantY', '2026');
      expect([$('csWantM').value, $('csWantD').value, $('csWantD').disabled]).toEqual(['', '', true]);
      choose('csWantM', '12');
      choose('csWantD', '31');
      choose('csWantY', '');
      expect([$('csWantM').value, $('csWantD').value]).toEqual(['', '']);
      expect([$('csWantM').disabled, $('csWantD').disabled]).toEqual([true, true]);
    });

    test.each([
      // 한국 시간으로 해가 바뀐 직후 (UTC 로는 아직 12-31)
      ['2026-12-31T15:30:00Z', ['2027', '2028', '2029'], '2027', range(1, 12), '1', range(1, 31)],
      // 달의 마지막 날 — 그 날 하나만 남는다
      ['2027-01-31T03:00:00Z', ['2027', '2028', '2029'], '2027', range(1, 12), '1', ['31']],
      // 윤년 2월 29일
      ['2028-02-29T03:00:00Z', ['2028', '2029', '2030'], '2028', range(2, 12), '2', ['29']],
    ])('시계 %s — 연도 %j', async (now, years, y, months, m, days) => {
      await load({ now: Date.parse(now) });
      expect(values('csWantY')).toEqual([''].concat(years));
      choose('csWantY', y);
      expect(values('csWantM')).toEqual([''].concat(months));
      choose('csWantM', m);
      expect(values('csWantD')).toEqual([''].concat(days));
    });
  });

  test('시공 지역 목록 = 사이트 상담 신청(consultation.html)의 locationData', async () => {
    await load();
    // 가입 화면에는 지역 칸이 없다 (2026-11-23 카카오 · 구글 가입만)
    const site = read('consultation.html').match(/const locationData = (\{[\s\S]*?\n\s*\});/)[1];
    const expected = Function(`return ${site}`)();
    expect(JSON.parse(JSON.stringify(window.SeganRegions))).toEqual(expected);
    expect([...$('csSido').options].slice(1).map((o) => o.value)).toEqual(Object.keys(expected));
    $('csSido').value = '서울특별시';
    $('csSido').dispatchEvent(new window.Event('change'));
    expect([...$('csGugun').options].slice(1).map((o) => o.value)).toEqual(expected['서울특별시']);
    expect($('csGugun').disabled).toBe(false);
  });

  test('상담받을 곳(본사 · 협력업체)은 고르지 않는다 — 지역은 언제나 필수', async () => {
    await load();
    expect(document.querySelectorAll('input[name="target"]')).toHaveLength(0);
    expect($('csForm').textContent).not.toMatch(/누구와 상담할까요|가까운 협력업체|준비 중/);
    for (const id of ['csCallPartner', 'csDonePartner', 'csSidoLabel'])
      expect(document.getElementById(id)).toBeNull();
    const labels = [...$('csFields').querySelectorAll('.cs-region .mk-input > span')].map(
      (s) => s.textContent
    );
    expect(labels).toEqual(['시공 지역 · 시/도 · 필수', '시/군/구 · 필수']);
  });

  test('철거 — 고르는 칸은 이것 하나 (필수 · 처음엔 골라 두지 않는다). 도어 마감 · 가격대 값은 일반 상담이 쓴다', async () => {
    await load();
    expect(radios('demolition')).toEqual([
      ['yes', '예'],
      ['no', '아니요'],
    ]);
    expect(document.querySelector('input[name="demolition"]:checked')).toBeNull();
    expect($('csForm').querySelectorAll('input[type="radio"]')).toHaveLength(2);
    // 도어 마감 · 가격대 값 목록(일반 상담) — 이름은 업체 상담 칸(partner-consults.js)과 같다
    (0, eval)(read('segan/partner-consults.js'));
    const P = window.SeganPartnerConsults;
    expect(window.SeganConsult.DOOR_FINISHES).toEqual(Object.keys(P.DOOR_FINISH));
    expect(window.SeganConsult.PRICE_TIERS).toEqual(Object.keys(P.PRICE_TIER));
    // DB 쪽 마이그레이션이 들어와 있으면 CHECK 값과도 같다
    if (MIGRATION_0019) {
      const list = (col) =>
        [
          ...MIGRATION_0019.match(new RegExp(`${col} = ANY \\(ARRAY\\[([^\\]]*)\\]`))[1].matchAll(
            /'(\w+)'/g
          ),
        ].map((m) => m[1]);
      expect(list('door_finish')).toEqual(window.SeganConsult.DOOR_FINISHES);
      expect(list('wanted_price_tier')).toEqual(window.SeganConsult.PRICE_TIERS);
    }
  });

  test('수집 · 이용은 안내 글(체크 칸 없음) · 모두 동의 · 업체 제공(선택) · 시공 사진 학습(선택), 제공 · 쓰는 내용', async () => {
    await load();
    expect($('csAgree')).toBeNull();
    expect($('csPrivacyNote').textContent.replace(/\s+/g, ' ').trim()).toBe(
      '신청하면 상담을 위해 아래 내용을 씁니다. 개인정보 처리방침'
    );
    expect($('csPrivacyNote').querySelector('a').getAttribute('href')).toBe('../privacy.html');
    const agrees = [...$('csFields').querySelectorAll('.cs-agree')].map((l) => [
      l.querySelector('input').id,
      l.textContent.trim(),
    ]);
    expect(agrees).toEqual([
      ['csAgreeAll', '모두 동의 (선택 · 안 해도 상담은 똑같이 받습니다)'],
      [
        'csAgreeThird',
        '다담 협력업체 목록 중 다담이 정한 업체에 상담 정보를 제공하는 데 동의합니다 (선택)',
      ],
      ['csAgreePhoto', '시공이 끝난 뒤 찍은 사진을 SEGAN 설계 학습에 쓰는 데 동의합니다 (선택)'],
    ]);
    expect($('csAgreeThird').checked).toBe(false);
    expect($('csAgreePhoto').checked).toBe(false);
    expect(
      [...$('csPhotoDetail').querySelectorAll('li')].map((li) => li.textContent.trim())
    ).toEqual([
      '쓰는 것: 설치 · A/S 를 마친 팩토리가 올린 완료 사진 (가구 모습)',
      '목적: SEGAN 설계 · 연출 학습',
      '사진 말고 이름 · 전화 · 주소는 함께 쓰지 않습니다',
      '동의하지 않아도 상담 · 시공은 똑같이 받습니다',
    ]);
    const lis = [...$('csThirdDetail').querySelectorAll('li')].map((li) =>
      li.textContent.replace(/\s+/g, ' ').trim()
    );
    expect(lis).toEqual([
      '받는 곳: 다담 협력업체(다담 공장 포함) 중 다담이 정한 한 곳 — 연결되면 업체 이름을 알려 드립니다',
      // 업체 사본에 실제로 넘기는 칸과 같다 (서버는 이 항목만 넣는다).
      // 현장 사진 = 연출컷을 만들 때 올린 방 사진 — 서버는 이 글(v3 · v4)로 동의한 상담에만 넘긴다 (2026-11-23).
      // v4 (2026-12-07 대표님 승인) = 이 신청서가 받지 않는 연락 시간 · 도어 마감 · 가격대를 뺐다
      '항목: 이름 · 전화 · 이메일 · 지역 · 시공 주소 · 시공 완료 희망 날짜 · 품목 · 요청 사항 · 철거 · 상세 설계 요청 · 연출컷 · 현장 사진 · 예상 견적',
      '목적: 상담 · 견적 · 시공',
      '보유: 상담 목적을 이룰 때까지',
      '동의하지 않으면 업체 연결 없이 직접 상담해 드립니다',
    ]);
    // 수집 · 이용 목적에는 업체 연결을 넣지 않는다 (따로 묻는다)
    const privacy = $('csFields').querySelector('.cs-agree-detail').textContent;
    expect(privacy).toContain('필수: 이름, 연락처, 이메일, 상담 제목, 시공 지역, 품목, 철거');
    expect(privacy).not.toMatch(/도어 마감|가격대|연락 받기 좋은 시간/);
    expect(privacy).toContain('선택: 시공 주소, 시공 완료 희망 날짜, 요청 사항');
    expect(privacy).toContain('함께 보내는 것: 이 연출컷, 연출컷을 만들 때 올린 현장 사진, 예상 견적');
    expect($('csAttachNote').textContent).toBe('연출컷 · 올리신 현장 사진 · 예상 견적이 상담 내용에 함께 붙습니다.');
    expect(privacy).toContain('목적: 상담 신청 처리');
    expect(privacy).not.toContain('협력업체 연결');
  });

  test('모두 동의 — 켜면 선택 둘이 켜지고, 하나를 끄면 같이 꺼진다 (칸은 따로 남는다)', async () => {
    await load();
    const all = $('csAgreeAll');
    all.checked = true;
    all.dispatchEvent(new window.Event('change'));
    expect([$('csAgreeThird').checked, $('csAgreePhoto').checked]).toEqual([true, true]);
    $('csAgreePhoto').checked = false;
    $('csAgreePhoto').dispatchEvent(new window.Event('change'));
    expect(all.checked).toBe(false);
    expect($('csAgreeThird').checked).toBe(true);
    $('csAgreePhoto').checked = true;
    $('csAgreePhoto').dispatchEvent(new window.Event('change'));
    expect(all.checked).toBe(true);
  });

  test('품목은 고르지 않는다 — 상담 품목 키 = consult-notify.js FURNITURE_LABELS, 연출컷 품목 이름 = 그 이름', async () => {
    await load();
    const notify = read('workers/workflow-api/src/consult-notify.js');
    const labels = Function(
      `return ${notify.match(/FURNITURE_LABELS = Object\.freeze\((\{[\s\S]*?\})\);/)[1]}`
    )();
    const C = window.SeganConsult;
    expect(C.ITEM_KEYS).toEqual(Object.keys(labels));
    // 연출컷 품목(make.js KINDS)마다 — 보내는 키는 서버 목록에 있고, 요약에 보이는 이름이 서버 이름과 같다
    const kinds = window.SeganMake.KINDS;
    expect(kinds.map((k) => [k.key, labels[C.itemKeyOf(k.key)]])).toEqual(
      kinds.map((k) => [k.key, k.label])
    );
    // 키가 다른 것은 신발장 하나 (shoe → shoerack). 기타로 떨어지는 연출컷 품목은 없다
    expect(kinds.filter((k) => C.itemKeyOf(k.key) !== k.key).map((k) => [k.key, C.itemKeyOf(k.key)])).toEqual([
      ['shoe', 'shoerack'],
    ]);
    // 서버 목록에 없는 키 · 빈 값은 기타
    for (const k of ['tv', 'toString', '', null, undefined])
      expect([k, C.itemKeyOf(k)]).toEqual([k, 'other']);
  });

  test.each([
    ['sink', '싱크대', 'sink'],
    ['island', '아일랜드', 'island'],
    ['wardrobe', '붙박이장', 'wardrobe'],
    ['storage', '수납장', 'storage'],
    ['fridge', '냉장고장', 'fridge'],
    ['vanity', '화장대', 'vanity'],
    // 키가 다른 것은 신발장 하나
    ['shoe', '신발장', 'shoerack'],
    // 서버에 같은 키로 새로 생긴 셋 (2026-12-07)
    ['office', '책상장', 'office'],
    ['study', '책장', 'study'],
    ['bedroom', '헤드보드장', 'bedroom'],
    // 서버 목록에 없는 키
    ['tv', '가구', 'other'],
  ])('연출컷 품목 %s — 요약에 「%s」로 보이고 furniture_categories 는 [%s] 하나', async (category, name, key) => {
    const calls = await load({ gen: { ...GEN, category } });
    expect($('csSumLine1').textContent).toBe(`${name} · 모던 미니멀 · 화이트`);
    fillRequired();
    await send();
    expect(calls.inserts).toHaveLength(1);
    expect(calls.inserts[0].row.furniture_categories).toEqual([key]);
    expect(calls.inserts[0].row.title).toBe(`AI 연출컷 상담 — ${name}`);
  });
});

describe('보내기 — consultations insert (consultation.html 과 같은 길)', () => {
  const siteKeys = () => {
    const block = read('consultation.html').match(
      /from\('consultations'\)\.insert\(\{([\s\S]*?)\}\);/
    )[1];
    return [...block.matchAll(/^\s+(\w+):/gm)].map((m) => m[1]);
  };
  const sqlColumns = () => [...SQL.matchAll(/ADD COLUMN IF NOT EXISTS (\w+)/g)].map((m) => m[1]);

  test('한 줄 — 저절로 채우는 칸(이메일 · 제목 · 유형 · 연출컷 · 견적 · 동의 시각)과 고객 칸', async () => {
    const calls = await load();
    choose('csWantY', '2027');
    choose('csWantM', '1');
    choose('csWantD', '16');
    $('csDesc').value = '다음 달 입주라 급해요';
    fillRequired();
    await send();
    expect(calls.inserts).toHaveLength(1);
    const { table, row } = calls.inserts[0];
    expect(table).toBe('consultations');
    expect(row).toEqual({
      user_id: 'user-1',
      name: '김고객',
      email: 'customer@example.com',
      phone: '010-2222-3333',
      consultation_type: 'ai-design',
      title: 'AI 연출컷 상담 — 싱크대',
      description: '다음 달 입주라 급해요',
      wanted_done_date: '2027-01-16',
      status: 'pending',
      privacy_agreed_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      generation_id: ID,
      quote: QUOTE,
      sido: '대구광역시',
      gugun: '북구',
      address: null,
      furniture_categories: ['sink'],
      demolition_needed: true,
      third_party_agreed_at: null,
      consent_version: null,
      photo_learn_agreed_at: null,
    });
    // 상담받을 곳 · 회사는 보내지 않는다 (company_id 는 DB 기본값 — 다담 본사)
    expect(row).not.toHaveProperty('consult_target');
    expect(row).not.toHaveProperty('company_id');
    // 뺀 칸은 키째 보내지 않는다 — DB 에 빈 값으로 남는다 (2026-12-07)
    for (const k of ['preferred_time', 'door_finish', 'wanted_price_tier'])
      expect(row).not.toHaveProperty(k);
    // 보내는 칸은 consultation.html 이 쓰는 칸 + SQL 파일 · 0019 가 더하는 칸뿐
    const allowed = new Set(
      siteKeys().concat(sqlColumns(), COLUMNS_0019, COLUMNS_0021, COLUMNS_0044)
    );
    for (const k of Object.keys(row)) expect([k, allowed.has(k)]).toEqual([k, true]);
    if (MIGRATION_0019) {
      for (const c of COLUMNS_0019)
        expect([c, MIGRATION_0019.includes(`ADD COLUMN IF NOT EXISTS ${c} `)]).toEqual([c, true]);
    }
    if (MIGRATION_0021) {
      for (const c of COLUMNS_0021)
        expect([c, MIGRATION_0021.includes(`ADD COLUMN IF NOT EXISTS ${c} `)]).toEqual([c, true]);
    }
    if (MIGRATION_0044) {
      for (const c of COLUMNS_0044)
        expect([c, MIGRATION_0044.includes(`ADD COLUMN IF NOT EXISTS ${c} `)]).toEqual([c, true]);
    }
    // 접수 화면 — 업체 제공에 동의하지 않았으면 본사가 직접 · 전화 · 결과로
    expect(view()).toEqual(['done']);
    expect($('csDoneTitle').textContent).toBe('상담 신청이 접수되었습니다');
    expect($('csDoneText').textContent).toBe(
      '신청 내용을 확인한 뒤 남기신 연락처로 직접 연락드립니다.'
    );
    expect($('csDoneTel').querySelector('a').getAttribute('href')).toBe('tel:01077386822');
    expect($('csDoneBack').getAttribute('href')).toBe(`make.html?g=${ID}#result`);
  });

  test('시공 사진 학습 동의 — 같은 시각으로 photo_learn_agreed_at, 업체 제공 동의와 따로 (2026-11-06 작업 분배 ⑥)', async () => {
    const calls = await load();
    fillRequired();
    $('csAgreePhoto').checked = true;
    await send();
    const { row } = calls.inserts[0];
    expect(row.photo_learn_agreed_at).toBe(row.privacy_agreed_at);
    expect(row.third_party_agreed_at).toBeNull();
  });

  test('시공 주소 — 적으면 빈칸을 줄여 200자까지 보낸다, 비우면 null (2026-12-08 F28)', async () => {
    const calls = await load();
    fillRequired();
    $('csAddress').value = '  대구광역시 북구   시험로 1  101동 1203호 ';
    await send();
    expect(calls.inserts[0].row.address).toBe('대구광역시 북구 시험로 1 101동 1203호');
    const again = await load();
    fillRequired();
    $('csAddress').value = 'ㄱ'.repeat(250);
    await send();
    expect(again.inserts[0].row.address).toHaveLength(200);
  });

  test('업체 제공 동의 — 같은 시각으로 third_party_agreed_at · consent_version v5(제공 항목에 현장 사진 · 시공 주소), 접수 화면은 「가까운 팩토리를 연결」', async () => {
    const calls = await load();
    fillRequired();
    $('csAgreeThird').checked = true;
    await send();
    const { row } = calls.inserts[0];
    expect(row.third_party_agreed_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(row.third_party_agreed_at).toBe(row.privacy_agreed_at);
    // v5 — workflow-api distribution/company.js ROOM_CONSENT_VERSIONS 에 있다 (그 목록의 판일 때만 업체가 현장 사진을 받는다.
    //      서버가 먼저 알고 난 뒤에 화면이 올린다 — v4 2026-12-07 · v5 2026-12-08 #1993)
    expect(row.consent_version).toBe('v5');
    expect(window.SeganConsult.CONSENT_VERSION).toBe('v5');
    // 서버가 화면의 지금 판을 안다 (서버가 먼저 나가 다음 판을 미리 알 수 있다 — 2026-12-08 F28 v5)
    expect(read('workers/workflow-api/src/distribution/company.js')).toMatch(/ROOM_CONSENT_VERSIONS = Object\.freeze\(\[[^\]]*'v5'/);
    // 시공 주소를 넘기는 판 (2026-12-08 F28) — 서버가 같은 판을 안다
    expect(read('workers/workflow-api/src/distribution/admin.js')).toMatch(/ADDRESS_CONSENT_VERSIONS = Object\.freeze\(\[[^\]]*'v5'/);
    expect($('csDoneText').textContent).toBe(
      '신청 내용을 확인한 뒤 가까운 팩토리를 연결해 드립니다.'
    );
    // 특정 업체를 약속하지 않는다
    expect($('csDoneText').textContent).not.toMatch(/협력업체|공장|팩토리 이름/);
  });

  test.each([
    ['아니요', 'no', false],
    ['예', 'yes', true],
  ])('철거 — 고른 값 그대로 (%s)', async (_n, demolition, dem) => {
    const calls = await load();
    pick('demolition', demolition);
    await send();
    expect(calls.inserts[0].row.demolition_needed).toBe(dem);
  });

  test('시공 완료 희망 날짜 — 셋 다 비우면 null, 셋 다 고르면 YYYY-MM-DD (한 자리 월 · 일은 0 을 붙인다)', async () => {
    const calls = await load();
    fillRequired();
    await send();
    expect(calls.inserts[0].row.wanted_done_date).toBeNull();
    const again = await load();
    fillRequired();
    choose('csWantY', '2027');
    choose('csWantM', '3');
    choose('csWantD', '5');
    await send();
    expect(again.inserts[0].row.wanted_done_date).toBe('2027-03-05');
  });

  test.each([
    ['이름 없음', () => ($('csName').value = ''), '이름을 적어 주세요.'],
    ['연락처 없음', () => ($('csPhone').value = ' '), '연락처를 적어 주세요.'],
    [
      '시/군/구 없음',
      () => ($('csGugun').value = ''),
      '시공 지역(시/도 · 시/군/구)을 골라 주세요.',
    ],
    [
      '철거 안 고름',
      () => document.querySelectorAll('input[name="demolition"]').forEach((el) => (el.checked = false)),
      '철거가 필요한지 골라 주세요.',
    ],
    [
      '희망 날짜 — 연도만 고름',
      () => choose('csWantY', '2027'),
      '시공 완료 희망 날짜는 연 · 월 · 일을 모두 고르거나, 모두 비워 주세요.',
    ],
    [
      '희망 날짜 — 연 · 월만 고름',
      () => {
        choose('csWantY', '2027');
        choose('csWantM', '6');
      },
      '시공 완료 희망 날짜는 연 · 월 · 일을 모두 고르거나, 모두 비워 주세요.',
    ],
    [
      // 목록에는 지난 날이 없다 — 화면을 열어 둔 채 날이 바뀌면 보낼 때 막는다
      '희망 날짜 — 고른 뒤 날이 바뀌어 지난 날이 됨',
      () => {
        choose('csWantY', '2026');
        choose('csWantM', '12');
        choose('csWantD', '7');
        Date.now.mockReturnValue(NOW + 86400000);
      },
      '시공 완료 희망 날짜는 오늘이나 그 뒤로 골라 주세요.',
    ],
  ])('%s → 보내지 않고 안내', async (_n, change, message) => {
    const calls = await load();
    fillRequired();
    change();
    await send();
    expect(calls.inserts).toEqual([]);
    expect(visible($('csError'))).toBe(true);
    expect($('csError').getAttribute('role')).toBe('alert');
    expect($('csError').textContent).toBe(message);
  });

  test('일부만 고른 날짜를 마저 고르면 보낸다', async () => {
    const calls = await load();
    fillRequired();
    choose('csWantY', '2026');
    choose('csWantM', '12');
    await send();
    expect(calls.inserts).toEqual([]);
    choose('csWantD', '7'); // 오늘은 고를 수 있다
    await send();
    expect(calls.inserts[0].row.wanted_done_date).toBe('2026-12-07');
    expect(view()).toEqual(['done']);
  });

  test('지역은 언제나 필수 — 프로필에 없으면 골라야 보낸다', async () => {
    const calls = await load({ profile: { name: '김고객', phone: '010-2222-3333' } });
    fillRequired();
    await send();
    expect(calls.inserts).toEqual([]);
    expect($('csError').textContent).toBe('시공 지역(시/도 · 시/군/구)을 골라 주세요.');
    $('csSido').value = '경기도';
    $('csSido').dispatchEvent(new window.Event('change'));
    $('csGugun').value = '수원시';
    await send();
    expect(calls.inserts[0].row).toMatchObject({ sido: '경기도', gugun: '수원시' });
    expect(view()).toEqual(['done']);
  });

  test('전화 갈래는 없다 — 신청서에서는 전화 한 줄을 감추고, 「상담 신청하기」만 보인다', async () => {
    const calls = await load();
    expect(document.querySelectorAll('input[name="how"]')).toHaveLength(0);
    expect(visible($('csFields'))).toBe(true);
    expect(visible($('csSubmit'))).toBe(true);
    expect($('csForm').querySelector('a[href^="tel:"]')).toBeNull();
    expect($('csTelLine').hidden).toBe(true);
    fillRequired();
    await send();
    expect(calls.inserts).toHaveLength(1);
  });

  test('저장 실패 — 안내하고 다시 누를 수 있다, 전화 한 줄을 보인다', async () => {
    const calls = await load({ insertError: { message: 'permission denied' } });
    expect($('csTelLine').hidden).toBe(true);
    fillRequired();
    await send();
    expect(calls.inserts).toHaveLength(1);
    expect(view()).toEqual(['form']);
    expect($('csError').textContent).toContain('신청을 보내지 못했습니다');
    expect($('csError').textContent).toContain('전화로 연락해 주세요');
    expect($('csSubmit').disabled).toBe(false);
    expect(visible($('csTelLine'))).toBe(true);
    expect($('csTelLine').querySelector('a').getAttribute('href')).toBe('tel:01077386822');
    expect($('csTelLine').textContent).toContain('010-7738-6822');
  });
});

describe('일반 상담 — ?g= 없이 (consultation.html 과 같은 신청서)', () => {
  const GENERAL = '/segan/consult.html';
  const SITE = new DOMParser().parseFromString(read('consultation.html'), 'text/html');
  const norm = (t) => String(t).replace(/\s+/g, ' ').trim();
  const siteKeys = () => {
    const block = read('consultation.html').match(
      /from\('consultations'\)\.insert\(\{([\s\S]*?)\}\);/
    )[1];
    return [...block.matchAll(/^\s+(\w+):/gm)].map((m) => m[1]);
  };
  // 앱 신청서에 두지 않는 consultation.html 칸 — 「상세설계 권한 신청」 (request_detail_design).
  //   앱은 이 칸을 보내지 않고 profiles.detaildesign_requested_at 도 적지 않는다. 견줄 때 이것만 뺀다.
  const NOT_IN_APP = 'request_detail_design';
  const NOT_IN_APP_LABEL = '상세설계 권한 신청, ';
  const options = (sel) => [...sel.options].map((o) => [o.value, norm(o.textContent)]);
  const radioPairs = (root, name) =>
    [...root.querySelectorAll(`input[name="${name}"]`)].map((el) => [
      el.value,
      norm(el.closest('label').textContent),
    ]);
  const sendGeneral = async () => {
    $('csgForm').dispatchEvent(new window.Event('submit', { cancelable: true }));
    await flush();
    await flush();
  };
  const choose = (name, value) => {
    document.querySelector(`input[name="${name}"][value="${value}"]`).checked = true;
  };
  /** 필수를 모두 채운다 (consultation.html 시험의 fillRequired 와 같은 값) */
  const fillGeneral = () => {
    $('csgName').value = '이고객';
    $('csgPhone').value = '010-4444-5555';
    $('csgEmail').value = 'guest@example.com';
    $('csgTitle').value = '주방 싱크대 교체 문의';
    $('csgSido').value = '서울특별시';
    $('csgSido').dispatchEvent(new window.Event('change'));
    $('csgGugun').value = '강남구';
    choose('csgDoor', 'paint');
    choose('csgDemolition', 'yes');
    choose('csgPrice', 'mid');
  };

  test('로그인 없이도 연다 — 연출컷 · 칸 확인을 묻지 않는다, 전화 한 줄', async () => {
    const calls = await load({ url: GENERAL, session: null });
    expect(view()).toEqual(['general']);
    expect($('csTitle').textContent).toBe('상담 신청');
    expect($('csBack').hidden).toBe(true);
    expect(calls.fetch).toEqual([]);
    expect(calls.probes).toEqual([]);
    expect(visible($('csTelLine'))).toBe(true);
    expect($('csTelLine').querySelector('a').getAttribute('href')).toBe('tel:01077386822');
  });

  test('상담 유형 4개 = consultation.html (값 · 이름 · 설명), 처음엔 AI 설계 상담', async () => {
    await load({ url: GENERAL, session: null });
    const site = [...SITE.querySelectorAll('input[name="consultationType"]')].map((el) => [
      el.value,
      norm(el.closest('label').querySelector('h4').textContent),
      norm(el.closest('label').querySelector('p').textContent),
    ]);
    const app = [...document.querySelectorAll('input[name="csgType"]')].map((el) => [
      el.value,
      norm(el.closest('label').querySelector('b').textContent),
      norm(el.closest('label').querySelector('small').textContent),
    ]);
    expect(app).toEqual(site);
    expect(window.SeganConsult.CONSULT_TYPES).toEqual(site.map((x) => x[0]));
    expect(document.querySelector('input[name="csgType"]:checked').value).toBe('ai-design');
  });

  test('고르는 칸 = consultation.html — 도어 마감 · 철거 · 가격대 · 가구 종류 · 설치 공간 · 예산 · 스타일 · 시간대', async () => {
    await load({ url: GENERAL, session: null });
    expect(radioPairs(document, 'csgDoor')).toEqual(radioPairs(SITE, 'doorFinish'));
    expect(radioPairs(document, 'csgDemolition')).toEqual(radioPairs(SITE, 'demolition'));
    expect(radioPairs(document, 'csgPrice')).toEqual(radioPairs(SITE, 'priceTier'));
    expect(radioPairs(document, 'csgItem')).toEqual(radioPairs(SITE, 'furnitureCategory'));
    expect(
      [...document.querySelectorAll('input[name="csgItem"]')].every((el) => el.type === 'checkbox')
    ).toBe(true);
    for (const [app, site] of [
      ['csgSpace', 'spaceType'],
      ['csgBudget', 'budgetRange'],
      ['csgStyle', 'stylePreference'],
      ['csgTime', 'preferredTime'],
    ])
      expect([app, options($(app))]).toEqual([app, options(SITE.getElementById(site))]);
    // 처음엔 아무것도 골라 두지 않는다
    for (const n of ['csgDoor', 'csgDemolition', 'csgPrice', 'csgItem'])
      expect(document.querySelector(`input[name="${n}"]:checked`)).toBeNull();
  });

  test('필수 칸 = consultation.html 의 required, 이메일은 이메일 칸, 날짜는 오늘(KST)부터', async () => {
    await load({ url: GENERAL, session: null });
    const pairs = [
      ['csgName', 'name'],
      ['csgPhone', 'phone'],
      ['csgEmail', 'email'],
      ['csgSido', 'sido'],
      ['csgGugun', 'gugun'],
      ['csgTitle', 'title'],
      ['csgDesc', 'description'],
      ['csgAgreeThird', 'agreeThirdParty'],
      ['csgWantDate', 'wantedDoneDate'],
      ['csgPrefDate', 'preferredDate'],
    ];
    for (const [app, site] of pairs) {
      expect([app, $(app).required]).toEqual([app, SITE.getElementById(site).required]);
      expect([app, $(app).type]).toEqual([app, SITE.getElementById(site).type]);
    }
    for (const [app, site] of [
      ['csgDoor', 'doorFinish'],
      ['csgDemolition', 'demolition'],
      ['csgPrice', 'priceTier'],
    ])
      expect(document.querySelector(`input[name="${app}"]`).required).toBe(
        SITE.querySelector(`input[name="${site}"]`).required
      );
    expect($('csgWantDate').min).toBe(kstDay(0));
    expect($('csgPrefDate').min).toBe(kstDay(0));
    // 원래 신청서는 브라우저 검사를 쓴다 — 일반 상담 신청서도 끄지 않는다
    expect($('csgForm').noValidate).toBe(false);
  });

  test('동의 셋 — 수집 · 업체 제공 = consultation.html, 시공 사진 학습 = 연출컷 신청서와 같은 글', async () => {
    await load({ url: GENERAL, session: null });
    expect(norm($('csgPrivacyNote').textContent).replace('../', '')).toBe(
      norm(SITE.getElementById('privacyNotice').textContent)
    );
    expect($('csgAgree')).toBeNull();
    expect(norm($('csgAgreeThird').closest('label').textContent)).toBe(
      norm(SITE.getElementById('agreeThirdParty').closest('label').textContent)
    );
    const lis = (ul) => [...ul.querySelectorAll('li')].map((li) => norm(li.textContent));
    // 수집하는 내용 — consultation.html 과 같다, 앱에 없는 「상세설계 권한 신청」만 뺀다
    expect(lis($('csgPrivacyDetail'))).toEqual(
      lis(SITE.querySelector('.consent-detail ul')).map((t) => t.replace(NOT_IN_APP_LABEL, ''))
    );
    expect($('csgPrivacyDetail').textContent).not.toContain('상세설계');
    expect(lis($('csgThirdDetail'))).toEqual(lis(SITE.getElementById('thirdPartyDetail')));
    // 시공 사진 학습 활용 동의 (선택) — 연출컷 신청서(csAgreePhoto · csPhotoDetail)와 같은 글 · 같은 내용
    expect(
      [...$('csgForm').querySelectorAll('.cs-agree')].map((l) => l.querySelector('input').id)
    ).toEqual(['csgAgreeAll', 'csgAgreeThird', 'csgAgreePhoto']);
    expect(norm($('csgAgreePhoto').closest('label').textContent)).toBe(
      norm($('csAgreePhoto').closest('label').textContent)
    );
    expect(lis($('csgPhotoDetail'))).toEqual(lis($('csPhotoDetail')));
    expect($('csgAgreePhoto').required).toBe(false);
    expect($('csgAgreePhoto').checked).toBe(false);
  });

  test('시공 사진 학습 동의 — 하면 같은 시각으로 photo_learn_agreed_at, 안 하면 null (업체 제공과 따로)', async () => {
    const calls = await load({ url: GENERAL, session: null });
    fillGeneral();
    $('csgAgreePhoto').checked = true;
    await sendGeneral();
    const { row } = calls.inserts[0];
    expect(row.photo_learn_agreed_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(row.photo_learn_agreed_at).toBe(row.privacy_agreed_at);
    expect(row.third_party_agreed_at).toBeNull();
    // 칸 이름은 연출컷 신청서 · DB 0044 와 같다
    expect(COLUMNS_0044).toEqual(['photo_learn_agreed_at']);
    if (MIGRATION_0044)
      expect(MIGRATION_0044).toContain('ADD COLUMN IF NOT EXISTS photo_learn_agreed_at ');
  });

  test('로그인했으면 가입 정보(user_metadata)로 채운다 — 거주지역은 목록에 있을 때만', async () => {
    const meta = { name: '메타 이름', phone: '010-9999-0000', sido: '대구광역시', gugun: '북구' };
    await load({
      url: GENERAL,
      session: { ...SESSION, user: { ...SESSION.user, user_metadata: meta } },
    });
    expect($('csgName').value).toBe('메타 이름');
    expect($('csgEmail').value).toBe('customer@example.com');
    expect($('csgPhone').value).toBe('010-9999-0000');
    expect($('csgSido').value).toBe('대구광역시');
    expect($('csgGugun').value).toBe('북구');
    await load({
      url: GENERAL,
      session: {
        ...SESSION,
        user: { ...SESSION.user, user_metadata: { sido: '없는시', gugun: '북구' } },
      },
    });
    expect($('csgSido').value).toBe('');
    expect($('csgGugun').value).toBe('');
    expect($('csgGugun').disabled).toBe(true);
  });

  test('보내기 — consultation.html 의 insert 와 같은 칸 · 같은 값, 로그인 없으면 user_id null', async () => {
    const calls = await load({ url: GENERAL, session: null });
    fillGeneral();
    choose('csgType', 'estimate');
    $('csgDesc').value = ' 다음 달 입주 ';
    for (const v of ['wardrobe', 'sink']) choose('csgItem', v);
    $('csgSpace').value = 'kitchen';
    $('csgBudget').value = '500_1000';
    $('csgStyle').value = 'modern';
    $('csgWidth').value = '3000';
    $('csgHeight').value = '';
    $('csgDepth').value = '650';
    $('csgWantDate').value = kstDay(40);
    $('csgPrefDate').value = kstDay(3);
    $('csgTime').value = '09:00-12:00';
    await sendGeneral();
    expect(calls.inserts).toHaveLength(1);
    const { table, row } = calls.inserts[0];
    expect(table).toBe('consultations');
    // consultation.html insert 칸과 같은 차례 — 앱에 없는 request_detail_design 만 뺀다 (DB 기본값 false),
    //   끝에 앱의 시공 사진 학습 동의 칸 (연출컷 신청서와 같은 photo_learn_agreed_at)
    expect(siteKeys()).toContain(NOT_IN_APP);
    expect(Object.keys(row)).toEqual(
      siteKeys()
        .filter((k) => k !== NOT_IN_APP)
        .concat(COLUMNS_0044)
    );
    expect(row).toEqual({
      user_id: null,
      name: '이고객',
      email: 'guest@example.com',
      phone: '010-4444-5555',
      consultation_type: 'estimate',
      title: '주방 싱크대 교체 문의',
      description: '다음 달 입주',
      preferred_date: kstDay(3),
      preferred_time: '09:00-12:00',
      wanted_done_date: kstDay(40),
      status: 'pending',
      furniture_categories: ['sink', 'wardrobe'],
      space_type: 'kitchen',
      space_width_mm: 3000,
      space_height_mm: null,
      space_depth_mm: 650,
      budget_range: '500_1000',
      style_preference: 'modern',
      sido: '서울특별시',
      gugun: '강남구',
      address: null,
      door_finish: 'paint',
      demolition_needed: true,
      wanted_price_tier: 'mid',
      privacy_agreed_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      third_party_agreed_at: null,
      consent_version: null,
      photo_learn_agreed_at: null,
    });
    // 회사 · 연출컷은 보내지 않는다 (company_id 는 DB 기본값 — 다담 본사)
    expect(row).not.toHaveProperty('company_id');
    expect(row).not.toHaveProperty('generation_id');
    expect(calls.updates).toEqual([]);
    expect(view()).toEqual(['done']);
    expect($('csDoneText').textContent).toBe(window.SeganConsult.DONE_TEXT.hq);
    expect($('csDoneBack').getAttribute('href')).toBe('make.html');
    expect($('csDoneBack').textContent).toBe('만들기로 가기');
  });

  test('비운 선택 칸은 null, 업체 제공에 동의하면 같은 시각 · v2 · 「가까운 팩토리」', async () => {
    const calls = await load({ url: GENERAL, session: null });
    fillGeneral();
    choose('csgDemolition', 'no');
    $('csgAgreeThird').checked = true;
    await sendGeneral();
    const { row } = calls.inserts[0];
    expect(row).toMatchObject({
      description: null,
      preferred_date: null,
      preferred_time: null,
      wanted_done_date: null,
      furniture_categories: null,
      space_type: null,
      space_width_mm: null,
      budget_range: null,
      style_preference: null,
      demolition_needed: false,
      consent_version: 'v5',
    });
    expect(row.third_party_agreed_at).toBe(row.privacy_agreed_at);
    expect($('csDoneText').textContent).toBe(window.SeganConsult.DONE_TEXT.partner);
  });

  test('상세설계 권한 신청은 앱에 없다 — 칸 · 글이 없고, request_detail_design · profiles 를 쓰지 않는다', async () => {
    const calls = await load({ url: GENERAL });
    // 사이트 신청서에는 그대로 있다 (사이트는 바꾸지 않는다)
    expect(SITE.getElementById('requestDetailDesign')).not.toBeNull();
    expect(document.querySelector('#csgDetailDesign, #requestDetailDesign')).toBeNull();
    expect(document.getElementById('main').textContent).not.toMatch(
      /상세설계\(CAD\/BOM\)|권한 신청/
    );
    fillGeneral();
    await sendGeneral();
    expect(calls.inserts[0].row.user_id).toBe('user-1');
    expect(calls.inserts[0].row).not.toHaveProperty(NOT_IN_APP);
    expect(calls.updates).toEqual([]);
    // 주석을 뺀 코드에 그 칸 이름이 없다
    const src = read('segan/consult.js').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    expect(src).not.toMatch(/detaildesign_requested_at|request_detail_design|csgDetailDesign/);
  });

  const uncheck = (name) => () =>
    document.querySelectorAll(`input[name="${name}"]`).forEach((el) => (el.checked = false));
  test.each([
    ['이름 없음', () => ($('csgName').value = ' '), 'required'],
    ['연락처 없음', () => ($('csgPhone').value = ''), 'required'],
    ['이메일 없음', () => ($('csgEmail').value = ''), 'required'],
    ['상담 제목 없음', () => ($('csgTitle').value = ''), 'required'],
    ['시/군/구 없음', () => ($('csgGugun').value = ''), 'region'],
    ['도어 마감 안 고름', uncheck('csgDoor'), 'door'],
    ['철거 안 고름', uncheck('csgDemolition'), 'demolition'],
    ['가격대 안 고름', uncheck('csgPrice'), 'price'],
  ])('%s → 보내지 않고 consultation.html 과 같은 글', async (_n, change, key) => {
    const calls = await load({ url: GENERAL, session: null });
    fillGeneral();
    change();
    await sendGeneral();
    expect(calls.inserts).toEqual([]);
    const msg = window.SeganConsult.GENERAL_ERR[key];
    expect(read('consultation.html')).toContain(`'${msg}'`);
    expect(visible($('csgError'))).toBe(true);
    expect($('csgError').textContent).toBe(msg);
  });

  test('검사 차례 = consultation.html missingMessage', async () => {
    await load({ url: GENERAL, session: null });
    const fn = read('consultation.html').match(
      /function missingMessage\(f\) \{([\s\S]*?)\n\s*\}/
    )[1];
    const order = [...fn.matchAll(/return '([^']+)'/g)].map((m) => m[1]);
    const E = window.SeganConsult.GENERAL_ERR;
    expect(order).toEqual([E.required, E.region, E.door, E.demolition, E.price]);
    // 아무것도 안 적으면 첫 글
    await sendGeneral();
    expect($('csgError').textContent).toBe(E.required);
  });

  test.each([
    [{ message: 'relation "consultations" does not exist' }, 'noTable'],
    [{ message: 'permission denied' }, null],
  ])('저장 실패 %j — consultation.html 과 같은 글, 다시 누를 수 있다', async (err, key) => {
    const calls = await load({ url: GENERAL, session: null, insertError: err });
    fillGeneral();
    await sendGeneral();
    expect(calls.inserts).toHaveLength(1);
    expect(view()).toEqual(['general']);
    const E = window.SeganConsult.GENERAL_ERR;
    expect($('csgError').textContent).toBe(key ? E[key] : E.failed + err.message);
    expect($('csgSubmit').disabled).toBe(false);
    expect($('csgSubmit').textContent).toBe('상담 신청하기');
  });

  test('연출컷 상담 신청서는 그대로 — ?g= 가 있으면 일반 상담 칸은 감춘다', async () => {
    await load();
    expect(view()).toEqual(['form']);
    expect($('csgForm').hidden).toBe(true);
    expect($('csTitle').textContent).toBe('이 연출컷으로 상담받기');
  });
});

describe('database/consultations-app.sql', () => {
  test('여러 번 돌려도 같다 — 칸은 IF NOT EXISTS, 제약은 있을 때 건너뛴다', () => {
    const cols = [...SQL.matchAll(/ADD COLUMN (IF NOT EXISTS )?(\w+)/g)];
    expect(cols.length).toBeGreaterThan(4);
    for (const m of cols) expect([m[2], !!m[1]]).toEqual([m[2], true]);
    expect(SQL).toMatch(/IF NOT EXISTS \(\s*SELECT 1 FROM pg_constraint/);
    expect(SQL).toMatch(/CREATE INDEX IF NOT EXISTS idx_consultations_generation/);
  });

  test('더하는 칸 — 연출컷 · 견적 · 지역 · 상담받을 곳 (+ 이미 있는 동의 시각)', () => {
    expect([...SQL.matchAll(/ADD COLUMN IF NOT EXISTS (\w+)/g)].map((m) => m[1])).toEqual([
      'generation_id',
      'quote',
      'sido',
      'gugun',
      'consult_target',
      'privacy_agreed_at',
    ]);
    expect(SQL).toMatch(
      /generation_id UUID REFERENCES public\.generations\(id\) ON DELETE SET NULL/
    );
    expect(SQL).toMatch(/consult_target IN \('hq', 'partner'\)/);
  });

  const code = () => SQL.replace(/--[^\n]*/g, '');

  test('insert 정책만 좁힌다 — user_id 는 비우거나 자기 것, generation_id 는 비우거나 자기 연출컷', () => {
    const c = code();
    // 바꾸는 정책은 하나뿐 (읽기 · 고치기 정책은 그대로)
    expect(
      [...c.matchAll(/(?:DROP|CREATE) POLICY (?:IF EXISTS )?"([^"]+)"/g)].map((m) => m[1])
    ).toEqual(['Users can insert consultations', 'Users can insert consultations']);
    const policy = c.match(
      /CREATE POLICY "Users can insert consultations" ON public\.consultations([\s\S]*?);/
    )[1];
    expect(policy).toMatch(/FOR INSERT/);
    expect(policy).toMatch(/\(user_id IS NULL OR user_id = auth\.uid\(\)\)/);
    expect(policy).toMatch(/public\.consultation_generation_ok\(generation_id\)/);
    expect(policy).not.toMatch(/WITH CHECK \(\s*true\s*\)/);
    // DROP 은 그 정책 하나뿐, 한 트랜잭션
    expect(c.match(/DROP\s/g)).toHaveLength(1);
    expect(c.trim().startsWith('BEGIN;')).toBe(true);
    expect(c.trim().endsWith('COMMIT;')).toBe(true);
    expect(c).not.toMatch(/ROW LEVEL SECURITY/i);
  });

  test('연출컷 주인 확인 함수 — SECURITY DEFINER · search_path 고정 · 비면 참 · anon/authenticated 만 실행', () => {
    const c = code();
    const fn = c.match(
      /CREATE OR REPLACE FUNCTION public\.consultation_generation_ok\(gid UUID\)([\s\S]*?)\$\$;/
    )[1];
    expect(fn).toMatch(/SECURITY DEFINER/);
    expect(fn).toMatch(/SET search_path = public/);
    expect(fn).toMatch(
      /SELECT gid IS NULL\s+OR EXISTS \(SELECT 1 FROM public\.generations g WHERE g\.id = gid AND g\.user_id = auth\.uid\(\)\)/
    );
    expect(c).toMatch(
      /REVOKE ALL ON FUNCTION public\.consultation_generation_ok\(UUID\) FROM PUBLIC;/
    );
    expect(c).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.consultation_generation_ok\(UUID\) TO anon, authenticated;/
    );
    expect([...c.matchAll(/GRANT\s/g)]).toHaveLength(1);
  });

  test('consultation.html 의 insert 는 새 정책을 지난다 — 로그인 없으면 user_id null, generation_id 없음', () => {
    const site = read('consultation.html');
    const block = site.match(/from\('consultations'\)\.insert\(\{([\s\S]*?)\}\);/)[1];
    expect(block).toMatch(/user_id: currentUser\?\.id \|\| null,/);
    expect(block).not.toMatch(/generation_id/);
  });
});
