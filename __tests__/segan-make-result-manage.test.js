/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect, afterEach, __dirname, document, window, DOMParser, sessionStorage, jest, setTimeout */
/**
 * SEGAN 만들기 ③ 결과 — 결과 관리 (예전 내 연출컷 「하나 열기」에서 옮겨 온 것).
 *
 * 연출컷 결과 화면은 make.html?g=<id>#result 하나다. 내 연출컷에 있던 것을 같은 호출 · 같은 글로 여기서 한다:
 *   이름 · 날짜 · 시공사례에서 내리기(collection_posts 행 → 파일) · AI 학습 동의(generations.consent_training)
 *   · 내려받기(받기 직전 서명 다시 확인) · 실패 · 멈춘 잡의 환불 안내
 * 2026-12-07 대표님 — 단추 정리:
 *   뺀 것   위 막대 「공유」 · 「공유 링크 만들기」(복사 · 새 링크) · 「다시 생성」 · 「삭제」 · 「관리」 칸
 *   남긴 것 이미 공유 중인 연출컷에만 「공유 중 · 날짜 까지」 + 「공유 중단」(DELETE /api/generate/:id/share)
 *   옮긴 것 삭제 → 내 연출컷 목록의 줄마다 (segan-renders.test.js)
 * 막는 확인(시공사례에서 내리기)은 SeganShell.sheet 의 가운데 창(kind 'dialog')으로 묻는다.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const BASE = 'https://gen.example.workers.dev';
const API = `${BASE}/api/generate`;
const SESSION = { access_token: 'tok-1', user: { id: 'user-1', email: 'c@example.com' } };
const ID = '22222222-2222-4222-8222-222222222222';
const QUOTE = { items: [{ name: '하부장 캐비닛', total: 1280000 }], total: 1738000 };
const img = (i) => ({
  url: `https://example.supabase.co/storage/v1/object/sign/generations/user-1/${ID}/v${i}.png?token=a${i}`,
  path: `user-1/${ID}/v${i}.png`,
  label: i ? `붙박이장 · 추천 ${i}` : '붙박이장 · 기본안',
});

function gen(over = {}) {
  return {
    id: ID,
    status: 'done',
    progress: 100,
    step_label: '완료',
    category: 'wardrobe',
    title: null,
    options: { design_style: 'classic', door_color: 'oak woodgrain' },
    quote: QUOTE,
    images: [0, 1, 2, 3].map(img),
    share_expires_at: null,
    share_revoked_at: null,
    created_at: new Date(Date.now() - 3600000).toISOString(),
    ...over,
  };
}

function res(status, body) {
  return { ok: status < 400, status, json: async () => body };
}

async function load(options = {}) {
  const opts = {
    session: SESSION,
    url: `/segan/?g=${ID}#result`,
    gets: [gen()],
    consent: false,
    posts: [
      {
        id: 'post-1',
        generation_id: ID,
        storage_path: 'ai/post-1.jpg',
        hq_picked_at: '2026-11-20T01:00:00Z',
      },
    ],
    ...options,
  };
  const doc = new DOMParser().parseFromString(read('segan/make.html'), 'text/html');
  document.body.innerHTML = doc.body.innerHTML;
  for (const a of [...document.body.attributes]) document.body.removeAttribute(a.name);
  for (const a of [...doc.body.attributes]) document.body.setAttribute(a.name, a.value);
  window.history.replaceState(null, '', opts.url);
  sessionStorage.clear();
  for (const k of ['SeganShell', 'SeganMake', 'DadamStorageUrls']) delete window[k];
  window.scrollTo = () => {};
  window.DADAM_CONFIG = {
    supabase: { url: 'https://example.supabase.co', anonKey: 'anon' },
    generateApi: { url: API },
  };
  const calls = { fetch: [], reads: [], posts: [], deletes: [], removes: [], updates: [] };
  const client = {
    auth: { getSession: async () => ({ data: { session: opts.session } }) },
    rpc: async (name) =>
      name === 'my_credit_wallet'
        ? { data: [{ scope: 'personal', balance: 1000, monthly: 100, usable: true }], error: null }
        : { data: null, error: { message: 'x' } },
    storage: {
      from: (bucket) => ({
        createSignedUrls: async (paths) => ({
          data: paths.map((p) => ({ path: p, signedUrl: `https://signed.example/${p}?t=1` })),
          error: null,
        }),
        remove: async (paths) => {
          calls.removes.push({ bucket, paths });
          return { error: null };
        },
      }),
    },
    from: (table) => {
      const q = { table, filters: [] };
      const chain = {
        select: (cols) => {
          q.cols = cols;
          return chain;
        },
        eq: (c, v) => {
          q.filters.push(['eq', c, v]);
          return chain;
        },
        in: () => chain,
        order: () => chain,
        delete: () => {
          q.del = true;
          return chain;
        },
        update: (patch) => {
          q.update = patch;
          return chain;
        },
        maybeSingle: async () => {
          if (table === 'credit_costs') return { data: { credits: 20 }, error: null };
          if (table === 'generations') {
            calls.reads.push(q);
            if (opts.consentError) return { data: null, error: opts.consentError };
            return { data: { consent_training: opts.consent }, error: null };
          }
          return { data: null, error: null };
        },
        then: (resolve) => {
          if (table === 'generations' && q.update) {
            calls.updates.push(q);
            return resolve({ data: null, error: opts.updateError || null });
          }
          if (table === 'collection_posts' && q.del) {
            calls.deletes.push(q);
            return resolve(opts.unpost || { data: [{ id: 'post-1' }], error: null });
          }
          if (table === 'collection_posts') {
            calls.posts.push(q);
            return resolve({ data: opts.posts, error: null });
          }
          return resolve({ data: [], error: null });
        },
      };
      return chain;
    },
  };
  window.supabase = { createClient: () => client };
  let g = 0;
  window.fetch = jest.fn(async (url, init = {}) => {
    const method = init.method || 'GET';
    calls.fetch.push({ url, method, auth: (init.headers || {}).Authorization, body: init.body });
    if (url === `${API}/${ID}` && method === 'GET')
      return res(200, {
        success: true,
        generation: opts.gets[Math.min(g++, opts.gets.length - 1)],
      });
    // 이 화면이 생성 API 에 보내는 것은 읽기(GET)와 공유 중단(DELETE …/share)뿐이다 —
    // 공유 만들기(POST …/share) · 다시 생성(POST) · 삭제(DELETE /:id)를 부르면 아래 「예상하지 못한 요청」으로 깨진다
    if (url === `${API}/${ID}/share` && method === 'DELETE')
      return opts.stop || res(200, { success: true });
    if (url.startsWith('https://signed.example/')) {
      if (opts.dlFail) throw new TypeError('Failed to fetch');
      return { ok: true, status: 200, blob: async () => ({ type: 'image/png' }) };
    }
    throw new Error('예상하지 못한 요청: ' + url);
  });
  for (const f of ['js/storage-urls.js', 'segan/shell.js', 'segan/make.js']) (0, eval)(read(f));
  const M = window.SeganMake;
  M.go = jest.fn();
  await window.SeganShell.ready;
  await M.ready;
  if (!opts.noWait) await M.opening;
  return { M, calls };
}

const $ = (id) => document.getElementById(id);
const visible = (el) => {
  for (let n = el; n && n !== document.body; n = n.parentElement) if (n.hidden) return false;
  return true;
};
async function until(fn) {
  for (let i = 0; i < 200; i++) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error('기다린 상태가 오지 않았다');
}
const dialog = () => document.querySelector('.sg-sheet-wrap--dialog');
/** 창을 닫으면 셸이 표시 칸을 뒤로 가기로 되돌린다 — 그 popstate 까지 기다린다 */
const settled = () =>
  until(() => !dialog() && !window.SeganShell.sheet.isSheetState(window.history.state));
const button = (root, label) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent === label);

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('목록에서 연 결과 — 내 연출컷 「하나 열기」에 있던 것이 모두 있다', () => {
  test('이름 · 날짜, 컷 넷, 예상 견적 · 「상담 신청」(consult.html?g=<id>), 시공사례 · 학습', async () => {
    const { calls } = await load();
    expect($('mkResInfo').textContent).toMatch(/^붙박이장 연출컷 · \d{4}\.\d{2}\.\d{2}$/);
    expect($('mkShots').querySelectorAll('img')).toHaveLength(4);
    expect([$('mkQuoteBase').textContent, $('mkQuoteMin').textContent, $('mkQuoteMax').textContent]).toEqual(['174만 원', '156만 원', '261만 원']);
    expect($('mkConsult').getAttribute('href')).toBe(`consult.html?g=${ID}`);
    for (const id of ['mkPostBox', 'mkConsentBox', 'mkAgain', 'mkDownload'])
      expect([id, visible($(id))]).toEqual([id, true]);
    // 생성 API 가 싣지 않는 칸 — 내 연출컷과 같은 표에서 본인 것만 읽는다
    expect(calls.reads[0].cols).toBe('consent_training');
    expect(calls.reads[0].filters).toEqual([
      ['eq', 'id', ID],
      ['eq', 'user_id', 'user-1'],
    ]);
    expect(calls.posts[0].filters).toEqual([
      ['eq', 'user_id', 'user-1'],
      ['eq', 'source', 'ai_render'],
      ['eq', 'generation_id', ID],
    ]);
    // 결과 화면에서 내 연출컷 목록으로
    expect($('mkResFoot').querySelector('a').getAttribute('href')).toBe('renders.html');
    expect(document.body.textContent).not.toMatch(/즐겨찾기|★|☆/);
  });

  test('시공사례에 없으면 내리기가 없다, 학습 동의를 못 읽으면 그 칸을 감춘다', async () => {
    await load({ posts: [], consentError: { message: 'denied' } });
    expect($('mkPostBox').hidden).toBe(true);
    expect($('mkConsentBox').hidden).toBe(true);
  });

  test('실패한 연출컷 — 서버 문구 + 환불 안내, 견적 · 공유 없음', async () => {
    await load({
      gets: [
        gen({ status: 'failed', error: '사진에서 벽을 찾지 못했습니다', images: [], quote: null }),
      ],
    });
    expect($('mkResError').textContent).toBe('사진에서 벽을 찾지 못했습니다');
    expect(visible($('mkRefund'))).toBe(true);
    expect($('mkRefund').textContent).toBe(window.SeganMake.REFUND_NOTE);
    expect($('mkRefund').textContent).toBe('만들지 못한 연출컷의 크레딧은 돌려드립니다.');
    expect($('mkQuote').hidden).toBe(true);
    expect($('mkShareBox').hidden).toBe(true);
    expect(visible($('mkAgain'))).toBe(true); // 다른 사진으로 다시 만들기는 그대로
  });

  test('12분 넘게 진행 중인 잡은 실패로 본다 — 더 읽지 않고 환불 안내 (내 연출컷 목록과 같은 기준)', async () => {
    const { calls } = await load({
      gets: [
        gen({
          status: 'rendering',
          progress: 40,
          images: [],
          quote: null,
          created_at: new Date(Date.now() - 13 * 60000).toISOString(),
        }),
      ],
    });
    expect(visible($('mkResError'))).toBe(true);
    expect($('mkResError').textContent).toBe('연출컷을 만들지 못했습니다');
    expect(visible($('mkRefund'))).toBe(true);
    expect($('mkProgress').hidden).toBe(true);
    expect(calls.fetch.filter((f) => f.method === 'GET')).toHaveLength(1);
  });

  test('뺀 단추 — 위 막대 「공유」 · 공유 링크 만들기 · 다시 생성 · 삭제 · 관리 칸이 없다 (문서 · 코드 · 스타일)', async () => {
    const { M, calls } = await load();
    for (const id of [
      'mkShare',
      'mkShareMake',
      'mkLinkRow',
      'mkLink',
      'mkCopy',
      'mkManage',
      'mkRegen',
      'mkRegenAsk',
      'mkRegenYes',
      'mkRegenNo',
      'mkDelete',
    ])
      expect([id, $(id)]).toEqual([id, null]);
    // 위 막대에는 다운로드만
    expect([...$('mkResActs').querySelectorAll('button')].map((b) => b.id)).toEqual(['mkDownload']);
    const labels = [...document.querySelectorAll('[data-step="result"] button')].map((b) =>
      b.textContent.trim()
    );
    for (const word of ['공유', '공유 링크 만들기', '새 링크 만들기', '복사', '다시 생성', '삭제'])
      expect([word, labels.includes(word)]).toEqual([word, false]);
    expect(labels).toContain('다른 사진으로 다시 만들기');
    // 죽은 코드 · 스타일도 남기지 않는다
    const js = read('segan/make.js');
    for (const word of [
      'makeShare',
      'copyShare',
      'shareUrl',
      'navigator.share',
      'clipboard',
      'askRegen',
      'regenAsk',
      'REGEN_ASK',
      'parent_id',
      'askDelete',
      'DELETE_ASK',
      'LIST_NOTICE_KEY',
      'segan.renders.notice',
    ])
      expect([word, js.includes(word)]).toEqual([word, false]);
    expect(M.DELETE_ASK).toBeUndefined();
    expect(M.LIST_NOTICE_KEY).toBeUndefined();
    expect(read('segan/make.css')).not.toMatch(/\.mk-sharelink\b/);
    // 여는 것만으로는 읽기(GET)만 한다
    expect(calls.fetch.map((f) => f.method)).toEqual(['GET']);
    // 지우는 곳은 내 연출컷 목록 — 결과 화면 아래 글이 알려 준다
    expect($('mkResFoot').textContent).toContain('삭제도 내 연출컷에서 할 수 있습니다');
  });
});

describe('공유 중단 — 이미 공유 중인 연출컷에만 (새로 만드는 길은 없다)', () => {
  test('공유 중이 아니면 공유 칸이 없다 — 만든 적 없음 · 중단함 · 기한 지남', async () => {
    for (const over of [
      {},
      {
        share_expires_at: new Date(Date.now() + 5 * 86400000).toISOString(),
        share_revoked_at: new Date(Date.now() - 60000).toISOString(),
      },
      { share_expires_at: new Date(Date.now() - 60000).toISOString() },
    ]) {
      await load({ gets: [gen(over)] });
      expect([over, $('mkShareBox').hidden]).toEqual([over, true]);
      expect([over, visible($('mkShareStop'))]).toEqual([over, false]);
    }
  });

  test('공유 중이면 「공유 중 · 날짜 까지」 + 「공유 중단」만 → DELETE …/share → 칸이 사라지고 알린다', async () => {
    const { calls } = await load({ gets: [gen({ share_expires_at: new Date(Date.now() + 5 * 86400000).toISOString() })] });
    expect(visible($('mkShareBox'))).toBe(true);
    expect($('mkShareState').textContent).toMatch(/^공유 중 · \d{4}\.\d{2}\.\d{2} 까지/);
    expect([...$('mkShareBox').querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      '공유 중단',
    ]);
    expect($('mkShareBox').querySelector('input')).toBeNull(); // 링크를 다시 보여 주지 않는다
    $('mkShareStop').click();
    await until(() => $('mkShareBox').hidden);
    expect(calls.fetch.filter((f) => f.url.endsWith('/share'))).toEqual([
      { url: `${API}/${ID}/share`, method: 'DELETE', auth: 'Bearer tok-1', body: undefined },
    ]);
    expect(visible($('mkBoxMsg'))).toBe(true);
    expect($('mkBoxMsg').textContent).toBe(
      '공유를 중단했습니다 — 보낸 링크는 더 이상 열리지 않습니다'
    );
    // 중단한 뒤 다시 만드는 단추는 없다
    expect(document.body.textContent).not.toMatch(/공유 링크 만들기|새 링크 만들기/);
  });

  test('중단하지 못하면 칸은 그대로 두고 서버 문구 — 다시 누를 수 있다', async () => {
    await load({
      gets: [gen({ share_expires_at: new Date(Date.now() + 5 * 86400000).toISOString() })],
      stop: res(500, { success: false, error: '잠시 뒤 다시 시도해 주세요' }),
    });
    $('mkShareStop').click();
    await until(() => $('mkBoxMsg').textContent);
    expect($('mkBoxMsg').textContent).toBe('잠시 뒤 다시 시도해 주세요');
    expect(visible($('mkShareBox'))).toBe(true);
    expect($('mkShareStop').disabled).toBe(false);
  });

  test('진행 중에는 공유 칸이 없다', async () => {
    jest.useFakeTimers();
    const running = gen({
      status: 'rendering',
      progress: 40,
      images: [img(0)],
      quote: null,
      created_at: new Date().toISOString(),
    });
    await load({ noWait: true, gets: [running] });
    await jest.advanceTimersByTimeAsync(0);
    expect(visible($('mkProgress'))).toBe(true);
    expect($('mkShareBox').hidden).toBe(true);
  });
});

describe('시공사례에서 내리기 — 가운데 창으로 묻고, my-designs.html 과 같은 순서', () => {
  test('가운데 창(kind dialog) → 취소는 그대로, 내리기 → 행 삭제 → collection 버킷 파일 삭제', async () => {
    const { calls } = await load();
    const open = jest.spyOn(window.SeganShell.sheet, 'open');
    $('mkUnpost').click();
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0][0]).toMatchObject({ kind: 'dialog', title: '시공사례에서 내리기' });
    expect(dialog().textContent).toContain('내린 뒤에는 다시 올릴 수 없습니다. 내릴까요?');
    expect(document.activeElement).toBe(button(dialog(), '취소')); // 처음 초점은 취소
    button(dialog(), '취소').click();
    await settled();
    expect(calls.deletes).toEqual([]);
    expect(window.history.state).toEqual({ mk: 'result' });

    $('mkUnpost').click();
    button(dialog(), '내리기').click();
    await until(() => $('mkPostBox').hidden);
    expect(calls.deletes[0].filters).toEqual([['eq', 'id', 'post-1']]);
    expect(calls.removes).toEqual([{ bucket: 'collection', paths: ['ai/post-1.jpg'] }]);
    expect(dialog()).toBeNull();
    expect($('mkBoxMsg').textContent).toBe('시공사례에서 내렸습니다');
    expect(document.body.textContent).not.toMatch(/다시 올리기|시공사례에 올리기/);
    // 화면 안 확인 줄은 없다 — 창으로만 묻는다
    expect(document.getElementById('mkUnpostAsk')).toBeNull();
  });

  test('내리지 못하면 창을 닫고 안내, 칸은 그대로', async () => {
    const { calls } = await load({ unpost: { data: [], error: { message: 'denied' } } });
    $('mkUnpost').click();
    button(dialog(), '내리기').click();
    await until(() => !dialog() && $('mkBoxMsg').textContent);
    expect($('mkBoxMsg').textContent).toBe('시공사례에서 내리지 못했습니다 — denied');
    expect(calls.removes).toEqual([]);
    expect(visible($('mkPostBox'))).toBe(true);
  });
});

describe('내려받기 — 받기 직전 서명 확인 → blob 저장, 못 받으면 새 창', () => {
  test('크게 보는 컷 — 기본안은 segan-<품목>.png, 추천안은 -2 · -3 …', async () => {
    const { calls } = await load();
    window.URL.createObjectURL = jest.fn(() => 'blob:x');
    window.URL.revokeObjectURL = jest.fn();
    const names = [];
    jest.spyOn(window.HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
      if (this.download) names.push(this.download);
    });
    $('mkDownload').click();
    await until(() => names.length === 1);
    $('mkShots').querySelector('[data-shot="2"]').click();
    $('mkDownload').click();
    await until(() => names.length === 2);
    expect(names).toEqual(['segan-wardrobe.png', 'segan-wardrobe-3.png']);
    const dl = calls.fetch.filter((f) => f.url.startsWith('https://signed.example/'));
    expect(dl.map((f) => f.url)).toEqual([
      `https://signed.example/user-1/${ID}/v0.png?t=1`,
      `https://signed.example/user-1/${ID}/v2.png?t=1`,
    ]);
  });

  test('받지 못하면 새 창으로 연다', async () => {
    await load({ dlFail: true });
    const open = jest.fn();
    window.open = open;
    $('mkDownload').click();
    await until(() => open.mock.calls.length);
    expect(open).toHaveBeenCalledWith(`https://signed.example/user-1/${ID}/v0.png?t=1`, '_blank');
  });

  test('make.html 이 서명 도우미(js/storage-urls.js)를 싣는다', () => {
    expect(read('segan/make.html')).toMatch(
      /<script src="\.\.\/js\/storage-urls\.js\?v=\d+"><\/script>/
    );
  });
});

describe('AI 학습 동의 — consent_training (my-designs.html 과 같은 칸 · 같은 글)', () => {
  test('끔 → 켬: generations.update({ consent_training: true }).eq(id), 글 · aria-pressed', async () => {
    const { calls } = await load();
    expect($('mkConsent').textContent).toBe('AI 학습 안 함');
    expect($('mkConsent').getAttribute('aria-pressed')).toBe('false');
    expect($('mkConsentNote').textContent).toBe('학습에 쓰이지 않습니다. 누르면 켭니다.');
    $('mkConsent').click();
    await until(() => calls.updates.length && $('mkBoxMsg').textContent);
    expect(calls.updates[0].update).toEqual({ consent_training: true });
    expect(calls.updates[0].filters).toEqual([['eq', 'id', ID]]);
    expect($('mkConsent').textContent).toBe('AI 학습 허용');
    expect($('mkConsentNote').textContent).toBe(
      '이 연출컷과 함께 올린 사진이 다담 AI 학습 · 품질 검증에 쓰입니다. 누르면 끕니다.'
    );
    expect($('mkBoxMsg').textContent).toBe('학습에 사용하도록 켰습니다');
  });

  test('바꾸지 못하면 되돌리고 안내', async () => {
    await load({ updateError: { message: 'denied' } });
    $('mkConsent').click();
    await until(() => $('mkBoxMsg').textContent);
    expect($('mkConsent').textContent).toBe('AI 학습 안 함');
    expect($('mkBoxMsg').textContent).toBe('학습 동의를 바꾸지 못했습니다');
  });

  test('my-designs.html 과 같은 글', () => {
    const site = read('my-designs.html');
    const js = read('segan/make.js');
    for (const s of [
      '이 연출컷과 함께 올린 사진이 다담 AI 학습 · 품질 검증에 쓰입니다. 누르면 끕니다.',
      '학습에 쓰이지 않습니다. 누르면 켭니다.',
      '학습에 사용하도록 켰습니다',
      '학습에서 뺐습니다',
      '학습 동의를 바꾸지 못했습니다',
    ]) {
      expect([s, site.includes(s), js.includes(s)]).toEqual([s, true, true]);
    }
  });
});
