/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect, afterEach, __dirname, document, window, DOMParser, jest, sessionStorage, setTimeout */
/**
 * SEGAN 「내 연출컷」 탭 (segan/renders.html + segan/renders.js) — 목록 · 줄마다 「삭제」.
 *
 * my-designs.html 과 같은 데이터 · 호출인지 확인한다 (my-designs.html 은 고치지 않는다):
 *   generations 목록(같은 칸 · internal_only 거르기 · 최신순 200) · js/storage-urls.js 서명 · 5초 다시 읽기
 *   collection_posts(ai_render · 본사가 고른 것, DB 0075) 표시
 * 하나를 누르면 만들기 ③ 결과 화면(make.html?g=<id>#result)으로 간다 — 결과 화면은 그것 하나다
 * (컷 · 견적 · 상담 신청 · 공유 중단 · 내리기 · 학습 동의는 segan-make-result-manage.test.js).
 * 삭제는 여기 (2026-12-07 대표님, 결과 화면에서 옮겼다): 줄의 「삭제」 → 가운데 창으로 한 번 묻고 →
 *   DELETE /api/generate/:id → 줄을 빼고 알림 칸. 못 지우면 줄은 그대로 · 까닭은 창에. 생성 중인 줄에는 없다.
 * 옛 주소 renders.html?g=<id> 는 목록을 그리기 전에 그 결과 주소로 넘긴다.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const API = 'https://gen.example.workers.dev/api/generate';
const SESSION = { access_token: 'tok-1', user: { id: 'user-1', email: 'c@example.com' } };
const ID1 = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';
const ID3 = '33333333-3333-4333-8333-333333333333';
const pub = (id, i) =>
  `https://example.supabase.co/storage/v1/object/public/generations/user-1/${id}/v${i}.png`;

function gens() {
  const now = Date.now();
  return [
    {
      id: ID1,
      status: 'rendering',
      progress: 40,
      step_label: '가구 배치 중',
      category: 'sink',
      title: null,
      quote: null,
      images: [{ url: pub(ID1, 0), label: '싱크대 · 기본안' }],
      created_at: new Date(now - 60000).toISOString(),
    },
    {
      id: ID2,
      status: 'done',
      progress: 100,
      category: 'wardrobe',
      title: null,
      images: [0, 1, 2, 3].map((i) => ({
        url: pub(ID2, i),
        label: i ? `붙박이장 · 추천 ${i}` : '붙박이장 · 기본안',
      })),
      share_expires_at: null,
      share_revoked_at: null,
      created_at: new Date(now - 3600000).toISOString(),
    },
    {
      id: ID3,
      status: 'failed',
      error: '사진에서 벽을 찾지 못했습니다',
      category: 'fridge',
      title: null,
      quote: null,
      images: [],
      created_at: new Date(now - 7200000).toISOString(),
    },
  ];
}

async function load(options = {}) {
  const opts = {
    session: SESSION,
    url: '/segan/renders.html',
    rows: gens(),
    posts: [{ id: 'post-1', generation_id: ID2, storage_path: 'ai/post-1.jpg' }],
    ...options,
  };
  const doc = new DOMParser().parseFromString(read('segan/renders.html'), 'text/html');
  document.body.innerHTML = doc.body.innerHTML;
  for (const a of [...document.body.attributes]) document.body.removeAttribute(a.name);
  for (const a of [...doc.body.attributes]) document.body.setAttribute(a.name, a.value);
  window.history.replaceState(null, '', opts.url);
  for (const k of ['SeganShell', 'SeganMake', 'SeganRenders', 'DadamStorageUrls']) delete window[k];
  window.scrollTo = () => {};
  window.DADAM_CONFIG = {
    supabase: { url: 'https://example.supabase.co', anonKey: 'anon' },
    generateApi: { url: API },
  };
  const calls = { gen: [], posts: [], signed: [], fetch: [] };
  const client = {
    auth: { getSession: async () => ({ data: { session: opts.session } }) },
    // 크레딧 통장 — my_credit_wallet (segan/make.js loadWallet)
    rpc: async (name) =>
      name === 'my_credit_wallet'
        ? { data: [{ scope: 'personal', balance: 1000, monthly: 100, usable: true }], error: null }
        : { data: null, error: { message: 'x' } },
    storage: {
      from: (bucket) => ({
        createSignedUrls: async (paths) => {
          calls.signed.push({ bucket, paths });
          return {
            data: paths.map((p) => ({ path: p, signedUrl: `https://signed.example/${p}?t=1` })),
            error: null,
          };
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
        or: (expr) => {
          q.or = expr;
          return chain;
        },
        not: (c, op, v) => {
          q.filters.push(['not', c, op, v]);
          return chain;
        },
        order: (c, o) => {
          q.order = [c, o];
          return chain;
        },
        limit: (n) => {
          q.limit = n;
          return chain;
        },
        maybeSingle: async () => ({ data: null, error: null }),
        then: (resolve) => {
          if (table === 'generations') {
            calls.gen.push(q);
            return resolve({ data: JSON.parse(JSON.stringify(opts.rows)), error: null });
          }
          if (table === 'collection_posts') {
            calls.posts.push(q);
            return resolve({ data: opts.posts, error: null });
          }
          return resolve({ data: null, error: null });
        },
      };
      return chain;
    },
  };
  window.supabase = { createClient: () => client };
  // 목록이 생성 API 에 보내는 것은 삭제(DELETE /api/generate/:id)뿐이다 — 읽기는 결과 화면이 한다
  window.fetch = jest.fn(async (url, init = {}) => {
    const method = init.method || 'GET';
    calls.fetch.push({ url, method, auth: (init.headers || {}).Authorization });
    if (method === 'DELETE' && url.startsWith(API + '/')) {
      if (opts.del === 'offline') throw new TypeError('Failed to fetch');
      const r = typeof opts.del === 'function' ? await opts.del(url) : opts.del;
      return r || res(200, { success: true });
    }
    throw new Error('예상하지 못한 요청: ' + url);
  });
  for (const f of ['js/storage-urls.js', 'segan/shell.js', 'segan/make.js', 'segan/renders.js'])
    (0, eval)(read(f));
  await window.SeganRenders.ready;
  return calls;
}

const $ = (id) => document.getElementById(id);
const visible = (el) => {
  for (let n = el; n && n !== document.body; n = n.parentElement) if (n.hidden) return false;
  return true;
};
const card = (id) => document.querySelector(`[data-id="${id}"]`).closest('.rd-card');
const res = (status, body) => ({ ok: status < 400, status, json: async () => body });
const del = (id) => document.querySelector(`[data-del="${id}"]`);
const dialog = () => document.querySelector('.sg-sheet-wrap--dialog');
const button = (root, label) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent === label);
async function until(fn) {
  for (let i = 0; i < 200; i++) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error('기다린 상태가 오지 않았다');
}
/** 창을 닫으면 셸이 표시 칸을 뒤로 가기로 되돌린다 — 그 popstate 까지 기다린다 */
const settled = () =>
  until(() => !dialog() && !window.SeganShell.sheet.isSheetState(window.history.state));
const deletes = (calls) => calls.fetch.filter((f) => f.method === 'DELETE');

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('목록 — my-designs.html 과 같은 읽기', () => {
  test('로그인 없으면 안내만 (아무것도 읽지 않는다)', async () => {
    const calls = await load({ session: null });
    expect(visible(document.querySelector('[data-auth-view="signed-out"]'))).toBe(true);
    expect(calls.gen).toEqual([]);
  });

  test('같은 거르기 · 순서 · 수, 이미지는 서명 URL (버킷 generations)', async () => {
    const calls = await load();
    const q = calls.gen[0];
    expect(q.filters).toEqual([['eq', 'user_id', 'user-1']]);
    expect(q.or).toBe('options->>internal_only.is.null,options->>internal_only.neq.true');
    expect(q.order).toEqual(['created_at', { ascending: false }]);
    expect(q.limit).toBe(200);
    // 읽는 칸은 my-designs.html 이 읽는 칸 안에 있다 (권한이 있는 칸만)
    const site = read('my-designs.html')
      .match(/\.from\('generations'\)\s*\.select\(\s*'([^']+)'/)[1]
      .split(',');
    for (const c of q.cols.split(',')) expect([c, site.includes(c)]).toEqual([c, true]);
    expect(calls.signed[0].bucket).toBe('generations');
    expect(card(ID2).querySelector('.rd-thumb').getAttribute('style')).toContain(
      'https://signed.example/user-1/'
    );
    expect($('rdState').textContent).toBe('3건');
  });

  test('진행 중 · 실패(환불 안내) · 시공사례 표시', async () => {
    const calls = await load();
    expect(card(ID1).querySelector('.rd-badge').textContent).toBe('가구 배치 중 · 40%');
    expect(card(ID3).querySelector('.rd-badge').textContent).toBe('실패');
    expect(card(ID3).textContent).toContain('만들지 못한 연출컷의 크레딧은 돌려드립니다.');
    expect(card(ID2).querySelector('.rd-badge')).toBeNull();
    expect(card(ID2).textContent).toContain('붙박이장 연출컷');
    expect(card(ID2).textContent).toContain('시공사례');
    // 본사가 고른(공개된) 연출컷만 묻는다 — 예전 자동 게시 행은 시공사례에 안 보이므로 표시하지 않는다 (DB 0075)
    const mine = calls.posts.find((q) => q.filters.some((x) => x[1] === 'user_id'));
    expect(mine.filters).toContainEqual(['eq', 'source', 'ai_render']);
    expect(mine.filters).toContainEqual(['not', 'hq_picked_at', 'is', null]);
  });

  test('공유 중이면 「공유 중」 표시', async () => {
    const rows = gens();
    rows[1].share_expires_at = new Date(Date.now() + 5 * 86400000).toISOString();
    await load({ rows });
    expect(card(ID2).textContent).toContain('공유 중');
    expect(card(ID1).textContent).not.toContain('공유 중');
  });

  test('진행 중이 있으면 5초마다 다시 읽는다', async () => {
    jest.useFakeTimers();
    const calls = await load();
    expect(calls.gen).toHaveLength(1);
    await jest.advanceTimersByTimeAsync(5000);
    expect(calls.gen).toHaveLength(2);
  });

  test('없으면 만들기로 가는 안내', async () => {
    await load({ rows: [], posts: [] });
    expect(visible($('rdEmpty'))).toBe(true);
    expect($('rdEmpty').querySelector('a').getAttribute('href')).toBe('make.html');
  });
});

describe('하나 열기 = 만들기 ③ 결과 화면 (결과 화면은 하나)', () => {
  test('카드는 make.html?g=<id>#result 로 가는 링크 — 진행 중 · 실패한 것도 같은 화면', async () => {
    await load();
    for (const id of [ID1, ID2, ID3]) {
      const a = card(id).querySelector('a.rd-thumb');
      expect(a.getAttribute('href')).toBe(`make.html?g=${id}#result`);
    }
    expect(card(ID2).querySelector('a.rd-thumb').getAttribute('aria-label')).toBe(
      '붙박이장 연출컷 열기'
    );
    expect(window.SeganRenders.resultHref(ID2)).toBe(`make.html?g=${ID2}#result`);
    // make.html 은 만들기 — 상담 신청의 「결과로 돌아가기」와 같은 주소 모양
    expect(
      new URL(`make.html?g=${ID2}#result`, 'https://x.example/segan/renders.html').pathname
    ).toBe('/segan/make.html');
    expect(read('segan/consult.js')).toContain(
      "'make.html?g=' + encodeURIComponent(C.id) + '#result'"
    );
  });

  test('목록 화면에는 하나 열기 화면이 없다 (#rdDetail · 관리 칸 · 화면 안 확인 줄 없음)', async () => {
    await load();
    for (const id of [
      'rdDetail',
      'rdBack',
      'rdShots',
      'rdQuote',
      'rdShare',
      'rdPost',
      'rdUnpostAsk',
      'rdConsent',
      'rdManage',
      'rdDeleteAsk',
      'rdMsg',
    ])
      expect([id, $(id)]).toEqual([id, null]);
    const js = read('segan/renders.js');
    for (const word of ['renderDetail', 'showDetail', 'popstate', 'unpost', 'consent_training'])
      expect([word, js.includes(word)]).toEqual([word, false]);
    expect(read('segan/make.css')).not.toMatch(
      /\.rd-(detail|shot|box|link|acts|confirm|title|sub)\b/
    );
  });
});

describe('삭제 — 줄마다 「삭제」, 가운데 창으로 한 번 묻고 DELETE /api/generate/:id (결과 화면이 부르던 호출)', () => {
  const ASK =
    '이 연출컷을 삭제할까요? 이미지와 공유 링크, 시공사례에 올라간 사진이 함께 사라집니다. 삭제한 뒤에는 되돌릴 수 없습니다.';

  test('끝난 줄 · 실패한 줄에 「삭제」 — 생성 중인 줄에는 없다. 어느 연출컷인지 aria-label, 누르는 넓이 44px', async () => {
    const calls = await load();
    expect(del(ID1)).toBeNull(); // 생성 중 (워커도 409 로 막는다)
    expect(card(ID1).querySelector('.rd-tools')).toBeNull();
    for (const id of [ID2, ID3]) {
      const b = del(id);
      expect(b.tagName).toBe('BUTTON');
      expect(b.getAttribute('type')).toBe('button');
      expect(b.textContent).toBe('삭제');
      expect(b.disabled).toBe(false);
      expect(card(id).contains(b)).toBe(true);
      expect(b.closest('a')).toBeNull(); // 사진 링크 안에 넣지 않는다 — 따로 초점이 간다
    }
    expect(del(ID2).getAttribute('aria-label')).toMatch(
      /^붙박이장 연출컷 · \d{4}\.\d{2}\.\d{2} 삭제$/
    );
    expect(del(ID3).getAttribute('aria-label')).toMatch(/^냉장고장 연출컷 · [\d.]+ 삭제$/);
    const css = read('segan/make.css').match(/\n\.rd-del \{[^}]+\}/)[0];
    expect(css).toContain('min-width: 44px;');
    expect(css).toContain('min-height: 44px;');
    // 그리는 것만으로는 아무것도 보내지 않는다
    expect(calls.fetch).toEqual([]);
  });

  test('12분 넘게 멈춘 잡은 실패 줄 — 「삭제」가 있다', async () => {
    const rows = gens();
    rows[0].created_at = new Date(Date.now() - 13 * 60000).toISOString();
    await load({ rows });
    expect(card(ID1).querySelector('.rd-badge').textContent).toBe('실패');
    expect(del(ID1).textContent).toBe('삭제');
  });

  test('「삭제」 → 가운데 창(kind dialog) · 처음 초점은 취소 → 취소하면 보내지 않고 줄 그대로', async () => {
    const calls = await load();
    const open = jest.spyOn(window.SeganShell.sheet, 'open');
    const confirm = jest.spyOn(window, 'confirm').mockImplementation(() => true);
    const alert = jest.spyOn(window, 'alert').mockImplementation(() => {});
    del(ID2).focus();
    del(ID2).click();
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0][0]).toMatchObject({ kind: 'dialog', title: '연출컷 삭제' });
    expect(dialog().querySelector('[role="dialog"]')).not.toBeNull();
    // 어느 연출컷인지 · 무엇이 함께 사라지는지 · 되돌릴 수 없다는 것
    const lines = [...dialog().querySelectorAll('.mk-confirm > p:not([data-err])')].map(
      (p) => p.textContent
    );
    expect(lines[0]).toMatch(/^붙박이장 연출컷 · \d{4}\.\d{2}\.\d{2}$/);
    expect(lines.slice(1)).toEqual([ASK]);
    expect(window.SeganRenders.DELETE_ASK).toBe(ASK);
    expect(document.activeElement).toBe(button(dialog(), '취소'));
    expect(calls.fetch).toEqual([]); // 묻기 전에는 보내지 않는다
    button(dialog(), '취소').click();
    await settled();
    expect(deletes(calls)).toEqual([]);
    expect(card(ID2)).not.toBeNull();
    expect($('rdNotice').textContent).toBe('');
    expect(document.activeElement).toBe(del(ID2)); // 초점은 누른 단추로
    // 브라우저 기본 창을 쓰지 않는다
    expect(confirm).not.toHaveBeenCalled();
    expect(alert).not.toHaveBeenCalled();
    expect(read('segan/renders.js')).not.toMatch(/\b(confirm|alert)\(/);
  });

  test('삭제 → DELETE(본인 토큰) → 창을 닫고 줄이 빠진다 · 건수 · 알림 칸 · 초점은 그 자리에 온 줄로', async () => {
    const calls = await load();
    del(ID2).click();
    button(dialog(), '삭제').click();
    await until(() => !document.querySelector(`[data-id="${ID2}"]`));
    expect(deletes(calls)).toEqual([
      { url: `${API}/${ID2}`, method: 'DELETE', auth: 'Bearer tok-1' },
    ]);
    expect(dialog()).toBeNull();
    expect(window.SeganShell.sheet.isSheetState(window.history.state)).toBe(false);
    expect([...document.querySelectorAll('.rd-card a.rd-thumb')].map((a) => a.dataset.id)).toEqual([
      ID1,
      ID3,
    ]);
    expect($('rdState').textContent).toBe('2건');
    const note = $('rdNotice');
    expect(note.getAttribute('role')).toBe('status');
    expect(visible(note)).toBe(true);
    expect(note.textContent).toMatch(/^삭제했습니다 — 붙박이장 연출컷 · \d{4}\.\d{2}\.\d{2}$/);
    expect(document.activeElement).toBe(card(ID3).querySelector('a.rd-thumb'));
    expect(window.location.pathname).toBe('/segan/renders.html'); // 화면을 옮기지 않는다
  });

  test('공유 중인 줄 — 보낸 링크도 열리지 않게 된다고 알린다 (공유 중이 아니면 그 줄이 없다)', async () => {
    const rows = gens();
    rows[1].share_expires_at = new Date(Date.now() + 5 * 86400000).toISOString();
    await load({ rows });
    del(ID2).click();
    expect(dialog().textContent).toContain(ASK);
    expect(dialog().textContent).toContain('지금 공유 중인 링크도 더 이상 열리지 않습니다.');
    button(dialog(), '취소').click();
    await settled();
    del(ID3).click();
    expect(dialog().textContent).toContain(ASK);
    expect(dialog().textContent).not.toContain('공유 중인 링크');
  });

  test('지우지 못하면 — 줄은 그대로, 까닭(서버 문구)은 창에 (role="alert") · 다시 누를 수 있다', async () => {
    let n = 0;
    const calls = await load({
      del: () =>
        n++
          ? res(200, { success: true })
          : res(403, { success: false, error: '본인 것만 지울 수 있습니다' }),
    });
    del(ID2).click();
    button(dialog(), '삭제').click();
    const err = () => dialog() && dialog().querySelector('[data-err]');
    await until(() => err() && !err().hidden);
    expect(err().getAttribute('role')).toBe('alert');
    expect(err().textContent).toBe('본인 것만 지울 수 있습니다');
    expect(card(ID2)).not.toBeNull();
    expect(del(ID2).disabled).toBe(false);
    expect($('rdState').textContent).toBe('3건');
    expect($('rdNotice').textContent).toBe('');
    // 같은 창에서 다시 — 이번에는 지워진다
    expect(button(dialog(), '삭제').disabled).toBe(false);
    button(dialog(), '삭제').click();
    await until(() => !document.querySelector(`[data-id="${ID2}"]`));
    expect(deletes(calls)).toHaveLength(2);
    expect($('rdNotice').textContent).toContain('삭제했습니다');
  });

  test('서버 문구가 없거나 연결이 끊겼을 때 — 「삭제하지 못했습니다」, 줄 그대로 · 취소하면 초점은 그 줄의 「삭제」', async () => {
    await load({ del: res(500, {}) });
    del(ID3).click();
    button(dialog(), '삭제').click();
    const err = () => dialog().querySelector('[data-err]');
    await until(() => !err().hidden);
    expect(err().textContent).toBe('삭제하지 못했습니다');
    button(dialog(), '취소').click();
    await settled();
    expect(card(ID3)).not.toBeNull();
    expect(document.activeElement).toBe(del(ID3));

    await load({ del: 'offline' });
    del(ID3).click();
    button(dialog(), '삭제').click();
    await until(() => !err().hidden);
    expect(err().textContent).toBe('삭제하지 못했습니다. 잠시 뒤 다시 눌러 주세요.');
    expect(err().textContent).not.toContain('Failed to fetch');
    expect(card(ID3)).not.toBeNull();
    button(dialog(), '취소').click();
    await settled();
  });

  test('지우는 동안 그 줄은 「삭제 중」(누를 수 없다) — 창을 닫아 버린 뒤 실패하면 까닭은 알림 칸에', async () => {
    let answer;
    const calls = await load({ del: () => new Promise((r) => (answer = r)) });
    del(ID2).click();
    button(dialog(), '삭제').click();
    await until(() => deletes(calls).length === 1);
    expect(del(ID2).disabled).toBe(true);
    expect(del(ID2).textContent).toBe('삭제 중');
    expect(del(ID2).getAttribute('aria-label')).toMatch(/ 삭제 중$/);
    expect(del(ID3).disabled).toBe(false); // 다른 줄은 그대로
    // 답을 기다리는 사이 창을 닫았다 (닫기 단추 · Esc · 뒤로 가기)
    dialog().querySelector('.sg-sheet-x').click();
    await settled();
    del(ID2).click(); // 막힌 단추 — 창이 다시 뜨지 않는다
    expect(dialog()).toBeNull();
    answer(res(409, { success: false, error: '생성 중인 결과는 삭제할 수 없습니다' }));
    await until(() => $('rdNotice').textContent);
    expect($('rdNotice').textContent).toBe('생성 중인 결과는 삭제할 수 없습니다');
    expect(card(ID2)).not.toBeNull();
    expect(del(ID2).disabled).toBe(false);
    expect(del(ID2).textContent).toBe('삭제');
    expect(deletes(calls)).toHaveLength(1);
  });

  test('마지막 하나를 지우면 「아직 만든 연출컷이 없습니다」 — 초점은 「만들기」로', async () => {
    const calls = await load({ rows: [gens()[1]], posts: [] });
    del(ID2).click();
    button(dialog(), '삭제').click();
    await until(() => visible($('rdEmpty')));
    expect(deletes(calls)).toHaveLength(1);
    expect($('rdGrid').children).toHaveLength(0);
    expect($('rdState').textContent).toBe('');
    await settled();
    expect(document.activeElement).toBe($('rdEmpty').querySelector('a'));
  });

  test('지운 줄은 그 사이 떠난 다시 읽기(5초)가 돌아와도 되살아나지 않는다', async () => {
    jest.useFakeTimers();
    const calls = await load(); // 가짜 서버는 지운 뒤에도 같은 세 줄을 준다 (늦게 온 옛 답)
    del(ID2).click();
    button(dialog(), '삭제').click();
    await jest.advanceTimersByTimeAsync(2000);
    expect(deletes(calls)).toHaveLength(1);
    expect(document.querySelector(`[data-id="${ID2}"]`)).toBeNull();
    await jest.advanceTimersByTimeAsync(5000);
    expect(calls.gen.length).toBeGreaterThanOrEqual(2);
    expect(document.querySelector(`[data-id="${ID2}"]`)).toBeNull();
    expect($('rdState').textContent).toBe('2건');
  });

  test('5초 다시 읽기로 목록을 다시 그려도 초점은 같은 줄 · 같은 단추에 남는다', async () => {
    jest.useFakeTimers();
    const calls = await load();
    del(ID3).focus();
    await jest.advanceTimersByTimeAsync(5000);
    expect(calls.gen).toHaveLength(2);
    expect(document.activeElement).toBe(del(ID3));
    card(ID2).querySelector('a.rd-thumb').focus();
    await jest.advanceTimersByTimeAsync(5000);
    expect(document.activeElement).toBe(card(ID2).querySelector('a.rd-thumb'));
  });

  test('확인 글은 my-designs.html 의 삭제 확인과 같은 내용 + 되돌릴 수 없다는 것', () => {
    expect(read('my-designs.html')).toContain(
      "confirm('이 연출컷을 삭제할까요?\\n이미지와 공유 링크, 시공사례에 올라간 사진이 함께 사라집니다.')"
    );
    expect(
      ASK.startsWith(
        '이 연출컷을 삭제할까요? 이미지와 공유 링크, 시공사례에 올라간 사진이 함께 사라집니다.'
      )
    ).toBe(true);
    expect(ASK.endsWith('삭제한 뒤에는 되돌릴 수 없습니다.')).toBe(true);
  });
});

describe('알림 칸 — role="status", 처음부터 문서에 비어 있다', () => {
  const KEY = 'segan.renders.notice';
  afterEach(() => sessionStorage.removeItem(KEY));

  test('글을 나중에 넣어야 화면 읽기가 읽는다 — 처음에는 비어 있다', async () => {
    expect(read('segan/renders.html')).toMatch(
      /<p class="rd-notice" id="rdNotice" role="status"><\/p>/
    );
    await load();
    expect($('rdNotice').textContent).toBe('');
  });

  test('결과 화면이 남기던 「삭제했습니다」 코드(sessionStorage)는 이제 없다 — 읽지도 지우지도 않는다', async () => {
    sessionStorage.setItem(KEY, 'deleted');
    await load();
    expect($('rdNotice').textContent).toBe('');
    expect(sessionStorage.getItem(KEY)).toBe('deleted');
    expect(window.SeganRenders.NOTICE_KEY).toBeUndefined();
    const js = read('segan/renders.js');
    for (const word of ['sessionStorage', 'NOTICE_KEY', 'takeNotice', 'segan.renders.notice'])
      expect([word, js.includes(word)]).toEqual([word, false]);
  });
});

describe('옛 주소 renders.html?g=<id> — 결과 화면으로 넘긴다', () => {
  /** renders.js 를 가짜 location 으로 돌린다 (jsdom 은 다른 문서로 옮기지 못한다) */
  function runWith(search) {
    const loc = {
      pathname: '/segan/renders.html',
      search,
      hash: '',
      replace: jest.fn(),
      assign: jest.fn(),
    };
    delete window.SeganRenders;
    (0, eval)(`(function (location) {
${read('segan/renders.js')}
})`)(loc);
    return loc;
  }

  test('올바른 id 면 목록을 그리기 전에 make.html?g=<id>#result 로 바꿔 넘긴다 (기록 칸을 바꾼다)', async () => {
    await load({ rows: [], posts: [] }); // 페이지 · 셸만 올려 둔다
    const loc = runWith(`?g=${ID2}`);
    expect(loc.replace).toHaveBeenCalledTimes(1);
    expect(loc.replace).toHaveBeenCalledWith(`make.html?g=${ID2}#result`);
    expect(loc.assign).not.toHaveBeenCalled();
    expect(window.SeganRenders).toBeUndefined(); // 목록을 시작하지 않는다
  });

  test('id 모양이 아니거나 없으면 목록 그대로', async () => {
    await load({ rows: [], posts: [] });
    for (const search of ['', '?g=../../x', '?g=', '?id=1']) {
      const loc = runWith(search);
      expect([search, loc.replace.mock.calls.length]).toEqual([search, 0]);
      expect(window.SeganRenders).toBeDefined();
    }
  });

  test('renders.html 은 그대로 남긴다 (서비스 워커가 미리 담는 셸 페이지)', () => {
    expect(read('segan/sw.js')).toContain("SCOPE + 'renders.html'");
    expect(read('segan/renders.html')).toMatch(/<script src="renders\.js\?v=\d+" defer><\/script>/);
  });
});
