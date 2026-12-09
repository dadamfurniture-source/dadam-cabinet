/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect, beforeEach, afterEach, __dirname, document, window, DOMParser, sessionStorage, jest */
/**
 * SEGAN 만들기 — 결과 (4 생성 · 5 견적서, segan/make.js 생성 부분). 6 상담 신청은 segan-consult.test.js.
 *
 * 생성 백엔드는 ai-design.html 이 쓰는 그대로다:
 *   POST {generateApi.url} → 202 { id }, 3초마다 GET {base}/api/generate/:id, 서명 URL 이미지, 견적은 잡 결과
 * 가짜 fetch 로 요청 모양 · 진행 · 결과 · 오류를 확인한다.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const AuthRedirect = require('../js/auth-redirect.js');
const AI = read('ai-design.html');
const MAKE = read('segan/make.js');
const KEY = 'segan.make.draft.v1';
const API = 'https://gen.example.workers.dev/api/generate';
const ID = '11111111-2222-4333-8444-555555555555';
const SESSION = { access_token: 'tok-1', user: { id: 'user-1', email: 'customer@example.com' } };
const PHOTO = {
  base64: 'QUJD',
  mime: 'image/jpeg',
  name: 'kitchen.jpg',
  width: 1200,
  height: 900,
  focal35: 26,
};
const QUOTE = {
  items: [
    { name: '하부장 캐비닛', quantity: '4개', unit_price: 320000, total: 1280000 },
    { name: '시공비', quantity: '1식', unit_price: 300000, total: 300000 },
  ],
  subtotal: 1580000,
  vat: 158000,
  total: 1738000,
};
const img = (i, sig = 'a') => ({
  url: `https://example.supabase.co/storage/v1/object/sign/generations/user-1/${ID}/v${i}.png?token=${sig}${i}`,
  path: `user-1/${ID}/v${i}.png`,
  label: i === 0 ? '싱크대 · 기본안' : `싱크대 · 추천 ${i}`,
});
const RUNNING = {
  id: ID,
  status: 'running',
  progress: 45,
  step_label: '가구 배치 중',
  images: [img(0)],
  quote: null,
};
const DONE = {
  id: ID,
  status: 'done',
  progress: 100,
  step_label: '완료',
  images: [0, 1, 2, 3].map((i) => img(i)),
  quote: QUOTE,
};

function res(status, body) {
  return { ok: status < 400, status, json: async () => body };
}

function fakeClient(opts) {
  const tables = {
    credit_costs: { data: { credits: 20 }, error: null },
    user_credits: { data: { balance: 1000 }, error: null },
    appliance_models: { data: [], error: null },
  };
  return {
    auth: { getSession: async () => ({ data: { session: opts.session } }) },
    rpc: async (name) =>
      name === 'my_credit_wallet'
        ? { data: [{ scope: 'personal', balance: 1000, monthly: 100, usable: true }], error: null }
        : { data: null, error: { message: 'x' } },
    from: (table) => {
      const result = tables[table] || { data: null, error: null };
      const chain = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        order: () => Promise.resolve(result),
        maybeSingle: async () => result,
      };
      return chain;
    },
  };
}

/**
 * opts.post: POST 응답 (기본 202), opts.gets: GET 응답을 차례로 (마지막 것을 되풀이).
 *   gets 의 칸이 Error 면 fetch 가 그것을 던진다 (연결 끊김), status 가 400 이상이면 그 응답을 그대로 준다
 */
async function load(options = {}) {
  const opts = {
    session: SESSION,
    draft: { v: 1, step: 'refs', photo: PHOTO, choices: {} },
    url: '/segan/',
    post: res(202, { success: true, id: ID, credit: { balance: 980 } }),
    gets: [RUNNING, DONE],
    ...options,
  };
  const doc = new DOMParser().parseFromString(read('segan/make.html'), 'text/html');
  document.body.innerHTML = doc.body.innerHTML;
  window.history.replaceState(null, '', opts.url);
  sessionStorage.clear();
  if (opts.draft) sessionStorage.setItem(KEY, JSON.stringify(opts.draft));
  delete window.SeganMake;
  window.scrollTo = () => {}; // jsdom 에 없다 (콘솔 오류만 낸다)
  window.DADAM_CONFIG = {
    supabase: { url: 'https://example.supabase.co', anonKey: 'anon' },
    generateApi: { url: API },
  };
  window.supabase = { createClient: () => fakeClient(opts) };
  const calls = [];
  let g = 0;
  window.fetch = jest.fn(async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', headers: init.headers || {}, body: init.body });
    if (url === API && init.method === 'POST') return opts.post;
    if (url === `https://gen.example.workers.dev/api/generate/${ID}`) {
      const body = opts.gets[Math.min(g++, opts.gets.length - 1)];
      if (body instanceof Error) throw body;
      return body && body.status >= 400 ? body : res(200, { success: true, generation: body });
    }
    throw new Error('예상하지 못한 요청: ' + url);
  });
  (0, eval)(MAKE);
  const M = window.SeganMake;
  M.go = jest.fn();
  await M.ready;
  return { M, calls };
}

const $ = (id) => document.getElementById(id);
const visible = (el) => {
  for (let n = el; n && n !== document.body; n = n.parentElement) if (n.hidden) return false;
  return true;
};
const tick = (ms = 0) => jest.advanceTimersByTimeAsync(ms);
const posts = (calls) => calls.filter((c) => c.method === 'POST' && c.url === API);
const gets = (calls) => calls.filter((c) => c.method === 'GET');

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('생성 요청 — ai-design.html 과 같은 모양', () => {
  test('싱크대: 본문 칸 · 값, 로그인 토큰 — 참고 사진 · 요청 글이 없으면 그 칸이 없다, 옛 초안의 스타일 · 도어 색 · 치수는 보내지 않는다', async () => {
    const { calls } = await load({
      draft: {
        v: 1,
        step: 'refs',
        photo: PHOTO,
        choices: {
          kind: 'sink',
          style: 'classic',
          door: 'oak woodgrain',
          wallW: '3200',
          water: '800',
        },
      },
    });
    $('mkRun').click();
    await tick();
    const p = posts(calls);
    expect(p).toHaveLength(1);
    expect(p[0].headers).toEqual({
      'Content-Type': 'application/json',
      Authorization: 'Bearer tok-1',
    });
    expect(JSON.parse(p[0].body)).toEqual({
      room_image: 'QUJD',
      image_type: 'image/jpeg',
      category: 'sink',
      room_focal35: 26,
    });
  });

  test('요청 글 — 참고 내용이 있으면 그것 + 정리가 고른 색 · 스타일, 없으면 적은 글만 (customer_request)', async () => {
    let r = await load({
      draft: {
        v: 1,
        step: 'refs',
        photo: PHOTO,
        choices: {
          kind: 'wardrobe',
          prompt: '따뜻하게',
          brief: '월넛 도어, 천장까지',
          briefDoor: 'walnut woodgrain',
          briefStyle: 'classic',
        },
      },
    });
    $('mkRun').click();
    await tick();
    expect(JSON.parse(posts(r.calls)[0].body)).toEqual({
      room_image: 'QUJD',
      image_type: 'image/jpeg',
      category: 'wardrobe',
      design_style: 'classic',
      door_color: 'walnut woodgrain',
      customer_request: '월넛 도어, 천장까지',
      room_focal35: 26,
    });

    r = await load({
      draft: {
        v: 1,
        step: 'refs',
        photo: PHOTO,
        choices: { kind: 'sink', prompt: '  화이트 무광 도어  ' },
      },
    });
    $('mkRun').click();
    await tick();
    const body = JSON.parse(posts(r.calls)[0].body);
    expect(body.customer_request).toBe('화이트 무광 도어');
    expect(body).not.toHaveProperty('door_color');
    expect(body).not.toHaveProperty('design_style');
  });

  test('참고 사진 — reference_images [{ base64, mimeType, role, note? }] · 고른 차례 · 시공사례 style · 테마 theme', async () => {
    const T1 = 't:aaaaaaaa-1111-4111-8111-111111111111';
    const C1 = 'c:bbbbbbbb-2222-4222-8222-222222222222';
    const refs = [
      {
        id: C1,
        src: 'https://example.supabase.co/storage/v1/object/public/collection/a.jpg',
        label: '다담가구 · 서울 논현',
      },
      {
        id: T1,
        src: 'https://example.supabase.co/storage/v1/object/public/theme-images/x/thumb.jpg',
        label: '꽃',
        note: '봄 꽃 색',
      },
      {
        id: 's:luxe-01',
        src: '../app/portfolio/luxe-01.jpg',
        label: '다담가구 · 서울 논현',
      },
    ];
    const { calls, M } = await load({
      draft: { v: 1, step: 'refs', photo: PHOTO, choices: { kind: 'sink' }, refs },
    });
    const read = jest.fn(async (r) => ({
      base64: 'B64-' + r.id.slice(0, 1),
      mimeType: 'image/jpeg',
    }));
    M.readRef = read;
    $('mkRun').click();
    await tick();
    expect(read.mock.calls.map((c) => c[0].id)).toEqual([C1, T1, 's:luxe-01']);
    const body = JSON.parse(posts(calls)[0].body);
    expect(body.reference_images).toEqual([
      { base64: 'B64-c', mimeType: 'image/jpeg', role: 'style' },
      { base64: 'B64-t', mimeType: 'image/jpeg', role: 'theme', note: '봄 꽃 색' },
      { base64: 'B64-s', mimeType: 'image/jpeg', role: 'style' },
    ]);
    expect(body.room_image).toBe('QUJD');
    // 시작되면 이 기기에는 사진을 지우고 참고 사진(id · 주소)은 남긴다 — 그림 자료는 담지 않는다
    const d = JSON.parse(sessionStorage.getItem(KEY));
    expect(d.photo).toBeNull();
    expect(d.refs.map((r) => r.id)).toEqual([C1, T1, 's:luxe-01']);
    expect(JSON.stringify(d)).not.toMatch(/B64-/);
  });

  test('못 받은 참고 사진은 빼고 만든다 — 결과 화면에 몇 장 뺐는지 알린다', async () => {
    const refs = [
      { id: 's:luxe-01', src: '../app/portfolio/luxe-01.jpg', label: 'a' },
      { id: 's:luxe-02', src: '../app/portfolio/luxe-02.jpg', label: 'b' },
    ];
    const { calls, M } = await load({
      draft: { v: 1, step: 'refs', photo: PHOTO, choices: {}, refs },
    });
    M.readRef = jest.fn(async (r) => {
      if (r.id === 's:luxe-02') throw new Error('404');
      return { base64: 'OK', mimeType: 'image/jpeg' };
    });
    $('mkRun').click();
    await tick();
    const body = JSON.parse(posts(calls)[0].body);
    expect(body.reference_images).toEqual([
      { base64: 'OK', mimeType: 'image/jpeg', role: 'style' },
    ]);
    expect(visible($('mkResMsg'))).toBe(true);
    expect($('mkResMsg').textContent).toBe('참고 사진 1장을 불러오지 못해 빼고 만듭니다');
  });

  test('다 못 받으면 reference_images 없이 보낸다 · 크레딧 단가는 그대로 (생성 1회)', async () => {
    const { calls, M } = await load({
      draft: {
        v: 1,
        step: 'refs',
        photo: PHOTO,
        choices: {},
        refs: [{ id: 's:luxe-01', src: '../app/portfolio/luxe-01.jpg', label: 'a' }],
      },
    });
    expect($('mkCost').textContent).toBe('20 크레딧 차감 · 남은 50회');
    M.readRef = jest.fn(async () => null);
    $('mkRun').click();
    await tick();
    expect(posts(calls)).toHaveLength(1);
    expect(JSON.parse(posts(calls)[0].body)).not.toHaveProperty('reference_images');
  });

  test('냉장고장: fridge_options(브랜드 · 위치 · 고른 모델), 급수 · 배기는 보내지 않는다', async () => {
    const { calls } = await load({
      draft: {
        v: 1,
        step: 'refs',
        photo: PHOTO,
        choices: { kind: 'fridge', fBrand: 'lg', fPos: 'right', fModel: 'M874GBB', water: '800' },
      },
    });
    $('mkRun').click();
    await tick();
    const body = JSON.parse(posts(calls)[0].body);
    expect(body.category).toBe('fridge');
    expect(body.fridge_options).toEqual({ brand: 'lg', position: 'right', models: ['M874GBB'] });
    expect(body).not.toHaveProperty('water_from_left_override');
  });

  test('보내는 칸은 모두 ai-design.html 이 보내는 칸이다 (새 API 칸 없음)', async () => {
    const block = AI.match(/var body = \{([\s\S]*?)\n {10}\};/)[1];
    const aiKeys = new Set(
      [...block.matchAll(/^\s+(\w+):/gm)].map((m) => m[1]).concat(['fridge_options'])
    );
    const { M } = await load({
      draft: {
        v: 1,
        step: 'refs',
        photo: PHOTO,
        choices: { kind: 'fridge', wallW: '3000', fModel: 'A1' },
      },
    });
    const keys = Object.keys(M.buildBody());
    expect(keys.length).toBeGreaterThan(4);
    for (const k of keys) expect([k, aiKeys.has(k)]).toEqual([k, true]);
  });
});

describe('진행 → 결과', () => {
  test('생성이 시작되면 상담 · 참고 내용을 비운다 — 보낸 본문에는 참고 내용이 실렸다 (11-23 대표님 「다시 시도하면 초기화」)', async () => {
    const chat = [
      { role: 'ai', text: '싱크대 구성에서 원하시는 게 있으면 적어 주세요.' },
      { role: 'me', text: '정수기' },
    ];
    const NK = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    const { calls } = await load({
      draft: { v: 1, step: 'refs', photo: PHOTO, choices: { kind: 'sink', chat, brief: '정수기가 들어갑니다', noteKey: NK } },
    });
    $('mkRun').click();
    await tick();
    expect(JSON.parse(posts(calls)[0].body).customer_request).toBe('정수기가 들어갑니다');
    const d = JSON.parse(sessionStorage.getItem(KEY));
    expect(d.choices).toMatchObject({ kind: 'sink', chat: [], brief: '', prompt: '', noteKey: '' });
    expect(d.photo).toBeNull();
  });

  test('202 → 담아 둔 사진을 지우고 ?g=<id>#result, 3초마다 읽어 진행 안내 · 진행률', async () => {
    const { calls } = await load();
    $('mkRun').click();
    await tick();
    const d = JSON.parse(sessionStorage.getItem(KEY));
    expect(d.photo).toBeNull();
    expect(window.location.search).toBe(`?g=${ID}`);
    expect(window.location.hash).toBe('#result');
    expect(visible($('mkResultTitle'))).toBe(true);
    expect(visible($('mkProgress'))).toBe(true);
    expect($('mkBar').hidden).toBe(true);

    await tick(3000);
    const g = gets(calls);
    expect(g).toHaveLength(1);
    expect(g[0].url).toBe(`https://gen.example.workers.dev/api/generate/${ID}`);
    expect(g[0].headers.Authorization).toBe('Bearer tok-1');
    expect($('mkProgressLabel').textContent).toBe('가구 배치 중 · 45%');
    expect($('mkProgressBar').style.width).toBe('45%');
    expect($('mkShots').querySelector('.mk-shot--main img').getAttribute('src')).toBe(img(0).url);
  });

  test('끝나면 연출컷 넷(크게 하나 + 작게 셋) · 예상 견적 · 「상담 신청」 하나', async () => {
    await load();
    $('mkRun').click();
    await tick();
    await tick(3000);
    await tick(3000);
    expect($('mkProgress').hidden).toBe(true);
    expect($('mkResState').textContent).toBe('4 / 4');
    expect($('mkShots').querySelector('.mk-shot--main img').getAttribute('src')).toBe(img(0).url);
    expect($('mkShots').querySelector('figcaption').textContent).toBe('싱크대 · 기본안');
    expect(
      [...$('mkShots').querySelectorAll('.mk-thumb img')].map((i) => i.getAttribute('src'))
    ).toEqual([img(1).url, img(2).url, img(3).url]);
    // 견적 — 품목 줄 없이 기준 견적(1,738,000원)과 최소(−10 %) · 최대(+50 %) (2026-12-02 대표님)
    expect(visible($('mkQuote'))).toBe(true);
    const rows = [...$('mkQuote').querySelectorAll('.mk-qrow')].map((r) => r.textContent);
    expect(rows).toEqual(['기준 견적 (VAT 포함)174만 원', '최저 예상156만 원', '최고 예상261만 원']);
    expect($('mkQuote').textContent).not.toMatch(/하부장|시공비|1,738,000/);
    // 주 버튼은 「상담 신청」 하나 — ④ 단계로 연출컷 id 를 넘긴다
    const solid = [...document.querySelectorAll('[data-step="result"] .mk-btn--solid')].filter(
      visible
    );
    expect(solid.map((b) => b.textContent)).toEqual(['상담 신청']);
    expect($('mkConsult').getAttribute('href')).toBe(`consult.html?g=${ID}`);
    // 없앤 것: 파트너 추천 · 상세설계로 가져오기
    expect(document.body.textContent).not.toMatch(/파트너 추천 받기|상세설계로 가져오기/);
    expect(visible($('mkResFoot'))).toBe(true);
  });

  test('작은 컷을 누르면 크게 본다', async () => {
    await load({ gets: [DONE] });
    $('mkRun').click();
    await tick();
    await tick(3000);
    $('mkShots').querySelector('[data-shot="2"]').click();
    expect($('mkShots').querySelector('.mk-shot--main img').getAttribute('src')).toBe(img(2).url);
  });

  test('서명 URL 은 읽을 때마다 바뀌지만 같은 파일이면 처음 주소를 둔다 (이미지를 다시 받지 않게)', async () => {
    const again = { ...DONE, images: [0, 1, 2, 3].map((i) => img(i, 'b')) };
    await load({ gets: [RUNNING, RUNNING, again] });
    $('mkRun').click();
    await tick();
    await tick(3000);
    const first = $('mkShots').querySelector('.mk-shot--main img').getAttribute('src');
    await tick(3000);
    await tick(3000);
    expect($('mkShots').querySelector('.mk-shot--main img').getAttribute('src')).toBe(first);
  });

  test('잡이 실패하면 서버 문구 + 참고 사진 단계(생성 버튼)로 돌아가는 버튼', async () => {
    await load({
      gets: [{ id: ID, status: 'failed', error: '사진에서 벽을 찾지 못했습니다', images: [] }],
    });
    $('mkRun').click();
    await tick();
    await tick(3000);
    expect(visible($('mkResError'))).toBe(true);
    expect($('mkResError').textContent).toBe('사진에서 벽을 찾지 못했습니다');
    expect($('mkRetry').textContent).toBe('참고 사진 단계로 돌아가기');
    $('mkRetry').click();
    expect(visible($('mkRefsTitle'))).toBe(true);
    expect(visible($('mkRun'))).toBe(true);
    expect($('mkRun').disabled).toBe(false); // 화면의 사진은 남아 있어 다시 누를 수 있다
  });
});

describe('만드는 중에 상태를 못 읽을 때 — 실패로 치지 않는다 (2026-12-09 앱 코드 점검)', () => {
  const DROP = () => new TypeError('Failed to fetch');
  const HTML_502 = {
    ok: false,
    status: 502,
    json: async () => {
      throw new SyntaxError("Unexpected token '<'");
    },
  };

  test('한 번 끊겨도 실패 화면이 뜨지 않는다 — 이어서 읽어 끝까지 간다', async () => {
    const { calls } = await load({ gets: [RUNNING, DROP(), DONE] });
    $('mkRun').click();
    await tick();
    await tick(3000);
    expect($('mkProgressLabel').textContent).toBe('가구 배치 중 · 45%');
    await tick(3000); // 끊김
    expect(visible($('mkProgress'))).toBe(true);
    expect(visible($('mkResError'))).toBe(false);
    expect($('mkRetry').hidden).toBe(true);
    expect($('mkRefund').hidden).toBe(true);
    expect($('mkProgressLabel').textContent).toBe('가구 배치 중 · 45%'); // 한 번은 조용히
    await tick(3000);
    expect(gets(calls)).toHaveLength(3);
    expect($('mkProgress').hidden).toBe(true);
    expect($('mkResState').textContent).toBe('4 / 4');
    expect(posts(calls)).toHaveLength(1);
  });

  test('서버가 JSON 아닌 5xx · JSON 5xx 를 줘도 실패로 치지 않는다', async () => {
    await load({
      gets: [HTML_502, res(500, { success: false, error: 'DB 오류' }), DONE],
    });
    $('mkRun').click();
    await tick();
    await tick(3000);
    await tick(3000);
    expect(visible($('mkProgress'))).toBe(true);
    expect(visible($('mkResError'))).toBe(false);
    expect($('mkRetry').hidden).toBe(true);
    await tick(3000);
    expect($('mkResState').textContent).toBe('4 / 4');
  });

  test('세 번 이어 못 읽으면 「연결을 다시 확인하고 있습니다」 — 오류 원문 · 「다시 시도」는 없다, 이어지면 진행 안내로 돌아온다', async () => {
    const { calls } = await load({ gets: [RUNNING, DROP(), DROP(), DROP(), DROP(), RUNNING, DONE] });
    $('mkRun').click();
    await tick();
    await tick(3000);
    await tick(3000);
    await tick(3000);
    expect($('mkProgressLabel').textContent).toBe('가구 배치 중 · 45%');
    await tick(3000); // 세 번째
    expect($('mkProgressLabel').textContent).toBe('연결을 다시 확인하고 있습니다');
    await tick(3000);
    expect($('mkProgressLabel').textContent).toBe('연결을 다시 확인하고 있습니다');
    expect(visible($('mkProgress'))).toBe(true);
    expect(visible($('mkResError'))).toBe(false);
    expect($('mkRetry').hidden).toBe(true);
    expect(document.body.textContent).not.toContain('Failed to fetch');
    // 그리던 그림은 그대로 둔다
    expect($('mkShots').querySelector('.mk-shot--main img').getAttribute('src')).toBe(img(0).url);
    await tick(3000); // 다시 읽힘
    expect($('mkProgressLabel').textContent).toBe('가구 배치 중 · 45%');
    await tick(3000);
    expect($('mkResState').textContent).toBe('4 / 4');
    expect(posts(calls)).toHaveLength(1);
  });

  test('끊겼다 이어진 뒤 서버가 잡을 「실패」로 주면 그때 실패 화면', async () => {
    await load({
      gets: [DROP(), { id: ID, status: 'failed', error: '사진에서 벽을 찾지 못했습니다', images: [] }],
    });
    $('mkRun').click();
    await tick();
    await tick(3000);
    expect(visible($('mkResError'))).toBe(false);
    await tick(3000);
    expect(visible($('mkResError'))).toBe(true);
    expect($('mkResError').textContent).toBe('사진에서 벽을 찾지 못했습니다');
    expect($('mkRetry').hidden).toBe(false);
  });

  test('없는 결과(404)는 그대로 실패로 알린다', async () => {
    await load({ gets: [res(404, { success: false, error: 'not found' })] });
    $('mkRun').click();
    await tick();
    await tick(3000);
    expect(visible($('mkResError'))).toBe(true);
    expect($('mkResError').textContent).toBe('생성 결과를 찾을 수 없습니다');
  });

  test('저장된 결과(?g=)를 열어 이어 읽는 중에 끊겨도 같다', async () => {
    await load({ url: `/segan/?g=${ID}#result`, gets: [RUNNING, DROP(), DONE] });
    await tick();
    await tick(3000);
    expect(visible($('mkResError'))).toBe(false);
    expect(visible($('mkProgress'))).toBe(true);
    await tick(3000);
    expect($('mkResState').textContent).toBe('4 / 4');
  });
});

describe('진행 단계 줄 — 4 생성 → 5 견적서 → 6 상담 신청', () => {
  const current = () =>
    [...document.querySelectorAll('.mk-steps [aria-current="step"]')].map((b) => b.dataset.mark);
  const done = () =>
    [...document.querySelectorAll('.mk-steps .mk-stepnav--done')].map((b) => b.dataset.mark);

  test('만드는 중은 4, 끝나고 견적서가 오면 5 (1~5 켜짐) · 6 은 그때부터 상담 신청으로 간다', async () => {
    const { M } = await load();
    const consult = document.querySelector('[data-mark="consult"]');
    $('mkRun').click();
    await tick();
    expect(current()).toEqual(['make']);
    expect(done()).toEqual(['photo', 'kind', 'refs', 'make']);
    expect(consult.disabled).toBe(true);
    await tick(3000);
    await tick(3000);
    expect(current()).toEqual(['quote']);
    expect(done()).toEqual(['photo', 'kind', 'refs', 'make', 'quote']);
    expect(document.querySelector('[data-mark="make"]').disabled).toBe(true);
    expect(consult.disabled).toBe(false);
    consult.click();
    expect(M.go).toHaveBeenCalledWith(`consult.html?g=${ID}`);
    // 결과의 「상담 신청」 버튼과 같은 곳
    expect($('mkConsult').getAttribute('href')).toBe(`consult.html?g=${ID}`);
  });

  test('실패하면 4 에 머문다 · 6 은 막힌다', async () => {
    await load({ gets: [{ id: ID, status: 'failed', error: 'x', images: [] }] });
    $('mkRun').click();
    await tick();
    await tick(3000);
    expect(current()).toEqual(['make']);
    expect(document.querySelector('[data-mark="consult"]').disabled).toBe(true);
  });

  test('되돌아간 뒤에는 4 · 5 를 눌러 결과 화면으로 다시 간다', async () => {
    await load({ gets: [DONE] });
    $('mkRun').click();
    await tick();
    await tick(3000);
    document.querySelector('[data-mark="kind"]').click();
    expect(visible($('mkKindTitle'))).toBe(true);
    const quote = document.querySelector('[data-mark="quote"]');
    expect(quote.disabled).toBe(false);
    quote.click();
    expect(window.location.hash).toBe('#result');
    expect(visible($('mkResultTitle'))).toBe(true);
  });
});

describe('시작하지 못했을 때 — 참고 사진 단계에서 안내, 사진은 남긴다', () => {
  test.each([
    [
      402,
      { success: false, error: 'insufficient' },
      '크레딧이 부족합니다. 구독 화면에서 크레딧을 충전하거나 구독을 올리면 더 만들 수 있습니다.',
    ],
    [
      402,
      {
        success: false,
        code: 'company_inactive',
        error: '팩토리 구독이 멈춰 있어 연출컷을 만들 수 없습니다. 결제를 확인해 주세요.',
      },
      '팩토리 구독이 멈춰 있어 연출컷을 만들 수 없습니다. 결제를 확인해 주세요.',
    ],
    [
      402,
      { success: false, code: 'company_inactive' },
      '팩토리 구독이 멈춰 있어 연출컷을 만들 수 없습니다. 결제를 확인해 주세요.',
    ],
    [409, { success: false }, '이미 생성 중인 작업이 있습니다. 끝난 뒤 다시 시도해 주세요.'],
    [500, { success: false, error: '서버 오류' }, '서버 오류'],
  ])('%i %j', async (status, body, message) => {
    const { calls } = await load({ post: res(status, body) });
    $('mkRun').click();
    await tick();
    expect(visible($('mkRefsTitle'))).toBe(true);
    expect($('mkRun').disabled).toBe(false);
    expect($('mkNotice').textContent).toBe(message);
    expect(JSON.parse(sessionStorage.getItem(KEY)).photo).not.toBeNull();
    expect(gets(calls)).toEqual([]);
  });
});

describe('두 번 차감하지 않는다 · 저절로 생성하지 않는다', () => {
  test('만드는 중에 다시 눌러도 POST 는 한 번', async () => {
    const { calls } = await load();
    $('mkRun').click();
    await tick();
    document.querySelector('[data-goto="refs"]').click();
    expect(visible($('mkRun'))).toBe(true);
    expect($('mkRun').disabled).toBe(false); // 시작된 뒤에는 눌러서 결과 화면으로 간다
    $('mkRun').click();
    await tick();
    expect(posts(calls)).toHaveLength(1);
    expect(visible($('mkResultTitle'))).toBe(true);
  });

  test('?g=<id> 로 열면 읽기만 한다 (POST 없음) — 로그인했을 때만', async () => {
    const { calls, M } = await load({ url: `/segan/?g=${ID}#result`, draft: null, gets: [DONE] });
    await M.opening;
    expect(posts(calls)).toEqual([]);
    expect(gets(calls)).toHaveLength(1);
    expect(visible($('mkResultTitle'))).toBe(true);
    expect($('mkResState').textContent).toBe('4 / 4');
    expect(visible($('mkResGate'))).toBe(false);
  });

  test('로그인 없이 결과 주소 — 아무것도 읽지 않고 로그인 안내, 돌아올 곳은 같은 결과 주소', async () => {
    const { calls } = await load({ session: null, url: `/segan/?g=${ID}#result`, draft: null });
    expect(calls).toEqual([]);
    expect(visible($('mkResultTitle'))).toBe(true);
    expect(visible($('mkResGate'))).toBe(true);
    expect(visible($('mkShots'))).toBe(false);
    expect(visible($('mkShareBox'))).toBe(false);
    const href = $('mkResLogin').getAttribute('href');
    expect(href).toBe(
      '../login.html?redirect=' + encodeURIComponent(`segan/make.html?g=${ID}#result`)
    );
    // login.html 이 받는 같은 사이트 주소 (js/auth-redirect.js) — 그대로 돌아온다
    const target = new URLSearchParams(href.split('?')[1]).get('redirect');
    expect(AuthRedirect.sanitize(target)).toBe(`segan/make.html?g=${ID}#result`);
  });

  test('로그인 없이 결과 주소를 연 뒤 사진을 골라 생성 → 사진은 이 기기에 담고 로그인으로', async () => {
    const { M } = await load({ session: null, url: `/segan/?g=${ID}#result`, draft: null });
    document.querySelector('[data-goto="photo"]').click();
    expect(visible($('mkPhotoTitle'))).toBe(true);
    M.readImage = jest.fn(async () => PHOTO);
    await M.setPhoto({ name: 'k.jpg' });
    $('mkNext').click();
    $('mkNext').click();
    $('mkRun').click();
    expect(M.go).toHaveBeenCalledWith('../login.html?redirect=segan%2Fmake.html');
    expect(JSON.parse(sessionStorage.getItem(KEY)).photo).toEqual(PHOTO);
  });

  test('id 모양이 아니면 무시한다', async () => {
    const { calls } = await load({ url: '/segan/?g=../../x', draft: null });
    expect(calls).toEqual([]);
  });
});

describe('결과 아래 — 다시 만들기', () => {
  test('다른 사진으로 다시 만들기 → 사진 단계, 주소에서 ?g 를 뺀다', async () => {
    await load({ gets: [DONE] });
    $('mkRun').click();
    await tick();
    await tick(3000);
    $('mkAgain').click();
    expect(visible($('mkPhotoTitle'))).toBe(true);
    expect(visible($('mkEmpty'))).toBe(true);
    expect(window.location.search).toBe('');
  });

  test('방금 만든 결과 — 위 막대에는 다운로드만 (「공유」는 뺐다, 2026-12-07 대표님) · 공유 주소를 만들지 않는다', async () => {
    const { calls } = await load({ gets: [DONE] });
    $('mkRun').click();
    await tick();
    await tick(3000);
    expect(visible($('mkResActs'))).toBe(true);
    expect([...$('mkResActs').querySelectorAll('button')].map((b) => b.id)).toEqual(['mkDownload']);
    expect($('mkDownload').textContent).toMatch(/^(다운로드|모두 다운로드 · \d+장)$/);
    expect($('mkShare')).toBeNull();
    expect(visible($('mkShareBox'))).toBe(false);
    expect(calls.filter((c) => c.url.endsWith('/share'))).toEqual([]);
  });
});
