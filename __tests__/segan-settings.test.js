/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect, afterEach, __dirname, document, window, DOMParser, sessionStorage, jest, setTimeout */
/**
 * SEGAN 「설정」 화면 (segan/settings.html + segan/settings.js) — 사이트 mypage.html 의
 * 계정 정보 · 프로필 수정 · 회원탈퇴를 그대로 옮겼다. 정본은 mypage.html 이다:
 *   - 계정 정보   user_metadata 이름(name · full_name · 이메일 앞부분) · 연락처 · 거주지역 · 가입일, 없으면 「미등록」
 *   - 프로필 수정 이름 필수 · auth.updateUser({ data }) + profiles 같은 값, 지역 목록 = mypage.html gugunData
 *   - 회원탈퇴    지우는 것 · 남는 것 안내 = mypage.html, 확인 문구 = WITHDRAW_WORD,
 *                 account-api POST /delete (본인 토큰, 본문 없음) → 로그아웃 · 앱 첫 화면
 *                 창을 열 때 GET /delete/check — 하나뿐인 대표(대표 넘기기 링크 · 팩토리 닫기 확인) ·
 *                 남은 유료 충전 크레딧(환불 신청하고 탈퇴 · 환불 없이 탈퇴, 환불은 payments-api 의 기존 길)
 *   - 내 정보 탭을 켜고, 로그인 안내는 이 화면으로 돌아온다
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const MYPAGE = read('mypage.html');
const ACCOUNT = 'https://account.example.workers.dev';
const PAY = 'https://pay.example.workers.dev';
const USER = {
  id: 'user-1',
  email: 'customer@example.com',
  created_at: '2026-10-05T03:00:00Z',
  user_metadata: { name: '김고객', phone: '010-1234-5678', sido: '대구광역시', gugun: '북구' },
};
const session = (user = USER) => ({ access_token: 'tok-1', user });

const tick = () => new Promise((r) => setTimeout(r, 0));

async function load(options = {}) {
  const opts = {
    session: session(),
    accountUrl: ACCOUNT,
    updateError: null,
    profilesThrow: false,
    deleteRes: { ok: true, status: 200, body: { success: true } },
    deleteFail: false,
    check: null, // GET /delete/check 응답 { ok, status, body } — 없으면 404 (서버 준비 전 · 못 읽음)
    pay: null, // payments-api POST (path, body) => { ok, status, body } — 없으면 성공
    afterUpdateUser: null, // updateUser 뒤 getSession 이 줄 계정
    ...options,
  };
  const doc = new DOMParser().parseFromString(read('segan/settings.html'), 'text/html');
  document.body.innerHTML = doc.body.innerHTML;
  for (const a of [...document.body.attributes]) document.body.removeAttribute(a.name);
  for (const a of [...doc.body.attributes]) document.body.setAttribute(a.name, a.value);
  sessionStorage.clear();
  for (const k of ['AdminAccess', 'DadamMyPageWork', 'SeganShell', 'SeganRegions', 'SeganSettings'])
    delete window[k];
  window.DADAM_CONFIG = {
    supabase: { url: 'https://example.supabase.co', anonKey: 'anon' },
    accountApi: opts.accountUrl ? { url: opts.accountUrl } : undefined,
    paymentsApi: { url: PAY },
  };
  const calls = { updateUser: [], profiles: [], signOut: 0, fetch: [], go: [] };
  let current = opts.session;
  window.supabase = {
    createClient: () => ({
      auth: {
        getSession: async () => ({ data: { session: current } }),
        updateUser: async (attrs) => {
          calls.updateUser.push(attrs);
          if (opts.updateError) return { data: null, error: opts.updateError };
          if (opts.afterUpdateUser) current = session(opts.afterUpdateUser);
          return { data: { user: current && current.user }, error: null };
        },
        signOut: async () => {
          calls.signOut += 1;
          current = null;
          return { error: null };
        },
      },
      rpc: async () => ({ data: false, error: null }),
      from: (table) => {
        if (opts.from) return opts.from(table, calls);
        const q = { table };
        const chain = {
          select: () => chain,
          update: (row) => {
            if (opts.profilesThrow) throw new Error('profiles 없음');
            q.update = row;
            return chain;
          },
          eq: async (c, v) => {
            q.eq = [c, v];
            calls.profiles.push(q);
            return { data: null, error: null };
          },
          maybeSingle: async () => ({ data: null, error: null }),
        };
        return chain;
      },
    }),
  };
  window.fetch = jest.fn(async (url, init = {}) => {
    calls.fetch.push({
      url,
      method: init.method || 'GET',
      auth: (init.headers || {}).Authorization,
      body: init.body,
      ...((init.headers || {})['Content-Type'] ? { type: init.headers['Content-Type'] } : {}),
    });
    if (url === ACCOUNT + '/delete/check' && opts.check)
      return { ok: opts.check.ok, status: opts.check.status, json: async () => opts.check.body };
    if (url.startsWith(PAY + '/')) {
      const r = opts.pay
        ? opts.pay(url.slice(PAY.length), JSON.parse(init.body))
        : { ok: true, status: 200, body: { success: true, data: {} } };
      return { ok: r.ok, status: r.status, json: async () => r.body };
    }
    if (url === ACCOUNT + '/delete') {
      if (opts.deleteFail) throw new TypeError('Failed to fetch');
      const r = opts.deleteRes;
      return { ok: r.ok, status: r.status, json: async () => r.body };
    }
    return { ok: false, status: 404, json: async () => ({ success: false }) };
  });
  const scripts = [...doc.querySelectorAll('script[src]')].map((s) => s.getAttribute('src'));
  for (const src of scripts) {
    if (!src.startsWith('../js/') || src.startsWith('../js/config.js')) continue;
    (0, eval)(read(src.slice(3).split('?')[0]));
  }
  for (const f of ['segan/shell.js', 'segan/regions.js', 'segan/settings.js']) (0, eval)(read(f));
  window.SeganSettings.go = (url) => calls.go.push(url);
  await window.SeganShell.ready;
  await window.SeganSettings.ready;
  return calls;
}

const $ = (id) => document.getElementById(id);
const texts = (sel) =>
  [...document.querySelectorAll(sel)].map((el) => el.textContent.replace(/\s+/g, ' ').trim());
const setVal = (id, v) => {
  $(id).value = v;
  $(id).dispatchEvent(new window.Event('input', { bubbles: true }));
};
const choose = (id, v) => {
  $(id).value = v;
  $(id).dispatchEvent(new window.Event('change', { bubbles: true }));
};
const submitEdit = async () => {
  $('stEditForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await tick();
  await tick();
};

/** mypage.html 의 <ul class="withdraw-list…"> 안 글 (정본) */
function mypageList(re) {
  const from = MYPAGE.search(re);
  expect(from).toBeGreaterThan(-1);
  const list = MYPAGE.slice(from, from + MYPAGE.slice(from).search(/<\/ul>/));
  return [...list.matchAll(/<li>([^<]+)<\/li>/g)].map((m) => m[1]);
}

afterEach(() => jest.restoreAllMocks());

describe('화면 — 내 정보 탭 안', () => {
  test('내 정보 탭이 켜지고 · noindex · 서비스 워커가 담는다', async () => {
    await load();
    expect(document.body.getAttribute('data-tab')).toBe('me');
    expect(
      document.querySelector('nav.sg-tabbar a[aria-current="page"]').getAttribute('data-tab-link')
    ).toBe('me');
    expect(read('segan/settings.html')).toContain(
      '<meta name="robots" content="noindex,nofollow" />'
    );
    const sw = read('segan/sw.js');
    expect(sw).toContain("SCOPE + 'settings.html'");
    expect(sw).toContain("versioned(SCOPE + 'settings.js')");
    expect(document.querySelector('a.mk-back').getAttribute('href')).toBe('me.html');
  });

  test('로그인 없으면 아무것도 읽지 않고, 로그인 안내는 이 화면으로 돌아온다', async () => {
    const calls = await load({ session: null });
    expect(document.querySelector('[data-auth-view="signed-out"]').hidden).toBe(false);
    expect(document.querySelector('[data-auth-view="signed-in"]').hidden).toBe(true);
    const a = document.querySelector('[data-auth-view="signed-out"] a.sg-btn');
    expect(a.getAttribute('href')).toBe(
      '../login.html?redirect=' + encodeURIComponent('segan/settings.html')
    );
    // js/auth-redirect.js 가 받는 주소다
    const AuthRedirect = require('../js/auth-redirect.js');
    expect(AuthRedirect.sanitize('segan/settings.html')).toBe('segan/settings.html');
    expect(calls.fetch.some((f) => f.url.startsWith(ACCOUNT))).toBe(false);
    expect(calls.updateUser).toEqual([]);
  });
});

describe('계정 정보 — mypage.html 「계정 정보」와 같은 출처 · 같은 빈 값', () => {
  test('이름 · 이메일 · 연락처 · 거주지역 · 가입일', async () => {
    await load();
    expect($('stName').textContent).toBe('김고객');
    expect($('stEmail').textContent).toBe('customer@example.com');
    expect($('stPhone').textContent).toBe('010-1234-5678');
    expect($('stPlace').textContent).toBe('대구광역시 북구');
    expect($('stJoined').textContent).toBe(
      new Date(USER.created_at).toLocaleDateString('ko-KR', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    );
  });

  test.each([
    [{ full_name: '구글 이름' }, '구글 이름', '미등록', '미등록'],
    [{}, 'customer', '미등록', '미등록'],
    [{ name: '이름', sido: '서울특별시' }, '이름', '미등록', '서울특별시'],
  ])('메타 %j → 이름 %s · 연락처 %s · 지역 %s', async (meta, name, phone, place) => {
    await load({ session: session({ ...USER, user_metadata: meta }) });
    expect($('stName').textContent).toBe(name);
    expect($('stPhone').textContent).toBe(phone);
    expect($('stPlace').textContent).toBe(place);
  });

  test('글은 글자로만 넣는다', async () => {
    const bad = '<img src=x onerror=alert(1)>';
    await load({ session: session({ ...USER, user_metadata: { name: bad, phone: bad } }) });
    expect(document.querySelector('main img')).toBeNull();
    expect($('stName').textContent).toBe(bad);
  });
});

describe('프로필 수정 — mypage.html submitEditProfile', () => {
  test('지역 목록 = mypage.html gugunData (시/도 차례 · 시/군/구)', async () => {
    await load();
    const m = MYPAGE.match(/const gugunData = (\{[\s\S]*?\n {6}\});/);
    const gugunData = Function(`return ${m[1]}`)();
    expect(window.SeganRegions).toEqual(gugunData);
    $('stEditOpen').click();
    expect([...$('stEditSido').options].map((o) => o.value)).toEqual([
      '',
      ...Object.keys(gugunData),
    ]);
    // mypage.html 프로필 수정 시/도 목록과도 같다
    const sidoBlock = MYPAGE.slice(MYPAGE.indexOf('<select id="editSido"'));
    const sidoHtml = sidoBlock.slice(0, sidoBlock.indexOf('</select>'));
    expect([...sidoHtml.matchAll(/<option value="([^"]*)">/g)].map((x) => x[1])).toEqual([
      '',
      ...Object.keys(gugunData),
    ]);
    choose('stEditSido', '경기도');
    expect([...$('stEditGugun').options].map((o) => o.value)).toEqual(['', ...gugunData['경기도']]);
    choose('stEditSido', '');
    expect(texts('#stEditGugun option')).toEqual(['시/도를 먼저 선택하세요']);
  });

  test('열면 지금 값이 채워진다', async () => {
    await load();
    expect($('stEditForm').hidden).toBe(true);
    $('stEditOpen').click();
    expect($('stEditForm').hidden).toBe(false);
    expect($('stEditName').value).toBe('김고객');
    expect($('stEditPhone').value).toBe('010-1234-5678');
    expect($('stEditSido').value).toBe('대구광역시');
    expect($('stEditGugun').value).toBe('북구');
    $('stEditCancel').click();
    expect($('stEditForm').hidden).toBe(true);
  });

  test('이름이 비면 막는다 (mypage.html 과 같은 글)', async () => {
    const calls = await load();
    $('stEditOpen').click();
    setVal('stEditName', '   ');
    await submitEdit();
    expect($('stEditError').hidden).toBe(false);
    expect($('stEditError').textContent).toBe('이름을 입력해주세요.');
    expect(calls.updateUser).toEqual([]);
  });

  test('저장 — auth.updateUser({ data }) 뒤 profiles 도 같은 값, 화면을 고친다', async () => {
    const calls = await load({
      afterUpdateUser: {
        ...USER,
        user_metadata: { name: '새 이름', phone: '', sido: '경기도', gugun: '수원시' },
      },
    });
    $('stEditOpen').click();
    setVal('stEditName', ' 새 이름 ');
    setVal('stEditPhone', '');
    choose('stEditSido', '경기도');
    choose('stEditGugun', '수원시');
    await submitEdit();
    expect(calls.updateUser).toEqual([
      { data: { name: '새 이름', phone: '', sido: '경기도', gugun: '수원시' } },
    ]);
    // 앞의 한 줄은 화면을 열 때 읽는 혜택 · 새 소식 설정 — 고치기는 하나
    const updates = calls.profiles.filter((q) => q.update);
    expect(updates).toHaveLength(1);
    const p = updates[0];
    expect(p.table).toBe('profiles');
    expect(p.eq).toEqual(['id', 'user-1']);
    expect(Object.keys(p.update).sort()).toEqual(['gugun', 'name', 'phone', 'sido', 'updated_at']);
    expect(p.update).toMatchObject({ name: '새 이름', phone: '', sido: '경기도', gugun: '수원시' });
    expect($('stEditForm').hidden).toBe(true);
    expect($('stEditDone').hidden).toBe(false);
    expect($('stEditDone').textContent).toBe('프로필이 수정되었습니다.');
    expect($('stName').textContent).toBe('새 이름');
    expect($('stPhone').textContent).toBe('미등록');
    expect($('stPlace').textContent).toBe('경기도 수원시');
    // 다시 열면 바뀐 계정 값
    $('stEditOpen').click();
    expect($('stEditName').value).toBe('새 이름');
    expect($('stEditGugun').value).toBe('수원시');
  });

  test('profiles 를 못 고쳐도 저장은 된다 (mypage.html 처럼 넘긴다)', async () => {
    const calls = await load({ profilesThrow: true });
    $('stEditOpen').click();
    await submitEdit();
    expect(calls.updateUser).toHaveLength(1);
    expect($('stEditDone').hidden).toBe(false);
    expect($('stEditError').hidden).toBe(true);
  });

  test('계정 저장이 실패하면 그 글을 칸 아래에, 화면은 그대로', async () => {
    await load({ updateError: { message: '네트워크 오류' } });
    $('stEditOpen').click();
    setVal('stEditName', '다른 이름');
    await submitEdit();
    expect($('stEditError').textContent).toBe('프로필 수정 중 오류가 발생했습니다: 네트워크 오류');
    expect($('stEditForm').hidden).toBe(false);
    expect($('stName').textContent).toBe('김고객');
    expect($('stEditSave').disabled).toBe(false);
  });
});

describe('로그인 — 카카오 · 구글만 (2026-11-23 이메일 · 비밀번호 로그인 없앰)', () => {
  test.each([
    [{ provider: 'kakao', providers: ['kakao'] }, '카카오'],
    [{ provider: 'google', providers: ['google'] }, '구글'],
    [{ provider: 'email', providers: ['email', 'google'] }, '이메일(예전 가입) · 구글'],
    [{ provider: 'kakao' }, '카카오'],
    [{ provider: '<img src=x>', providers: ['<img src=x>'] }, '-'],
    [undefined, '-'],
  ])('계정 정보 「로그인」 줄: %j → %s (고정 이름만, textContent)', async (app, text) => {
    await load({ session: session({ ...USER, app_metadata: app }) });
    expect($('stLogin').textContent).toBe(text);
    expect($('stLogin').querySelector('img')).toBeNull();
  });

  test('비밀번호 칸 · 비밀번호 찾기 링크가 없다', async () => {
    await load();
    for (const id of ['stPwTitle', 'stPwNote', 'stPwLink']) expect($(id)).toBeNull();
    expect(document.querySelector('a[href*="reset-password"]')).toBeNull();
    expect(read('segan/settings.html')).not.toMatch(/비밀번호 찾기/);
  });

  test('비밀번호 칸 · 바꾸기 호출이 없다 (새 재설정 흐름을 만들지 않는다)', async () => {
    const calls = await load();
    expect(document.querySelectorAll('input[type="password"]')).toHaveLength(0);
    const src = read('segan/settings.js').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    expect(src).not.toMatch(/password|resetPasswordForEmail/i);
    expect(calls.updateUser).toEqual([]);
  });
});

describe('회원탈퇴 — mypage.html submitWithdraw', () => {
  const open = () => $('stWithdrawOpen').click();
  const press = async () => {
    $('stWithdrawBtn').click();
    await tick();
    await tick();
    await tick();
  };

  test('지우는 것 · 남는 것 · 확인 문구 = mypage.html', async () => {
    await load();
    expect(texts('#stWithdrawGone li')).toEqual(mypageList(/<ul class="withdraw-list">/));
    expect(texts('#stWithdrawKeep li')).toEqual(
      mypageList(/<ul class="withdraw-list" id="withdrawKeep">/)
    );
    const word = MYPAGE.match(/const WITHDRAW_WORD = '([^']+)';/)[1];
    expect(window.SeganSettings.WITHDRAW_WORD).toBe(word);
    expect($('stWithdrawWord').textContent).toBe(word);
  });

  test('확인 문구를 그대로 적어야 단추가 열린다', async () => {
    await load();
    expect($('stWithdraw').hidden).toBe(true);
    open();
    expect($('stWithdraw').hidden).toBe(false);
    expect($('stWithdrawBtn').disabled).toBe(true);
    setVal('stWithdrawInput', '탈퇴');
    expect($('stWithdrawBtn').disabled).toBe(true);
    setVal('stWithdrawInput', ' 탈퇴합니다 ');
    expect($('stWithdrawBtn').disabled).toBe(false);
    $('stWithdrawCancel').click();
    expect($('stWithdraw').hidden).toBe(true);
    open();
    expect($('stWithdrawInput').value).toBe('');
    expect($('stWithdrawBtn').disabled).toBe(true);
  });

  test('영구 삭제 — account-api POST /delete (본인 토큰 · 대상 id 없음) → 로그아웃 · 앱 첫 화면', async () => {
    const calls = await load();
    sessionStorage.setItem('segan.assistant.on.user-1', String(Date.now()));
    open();
    setVal('stWithdrawInput', '탈퇴합니다');
    await press();
    const del = calls.fetch.filter((f) => f.url === ACCOUNT + '/delete');
    expect(del).toEqual([
      { url: ACCOUNT + '/delete', method: 'POST', auth: 'Bearer tok-1', body: undefined },
    ]);
    expect(calls.signOut).toBe(1);
    expect(calls.go).toEqual(['./']);
    expect(sessionStorage.getItem('segan.assistant.on.user-1')).toBeNull();
  });

  test.each([
    [
      '서버가 거절',
      {
        deleteRes: {
          ok: false,
          status: 401,
          body: { success: false, error: '로그인이 필요합니다' },
        },
      },
      '로그인이 필요합니다',
    ],
    [
      '본문 없음',
      { deleteRes: { ok: false, status: 500, body: null } },
      '탈퇴 처리에 실패했습니다.',
    ],
    ['주소 없음', { accountUrl: '' }, '탈퇴 기능을 사용할 수 없습니다.'],
  ])('실패 — %s: 글을 보이고 단추를 다시 연다, 로그아웃하지 않는다', async (_n, extra, msg) => {
    const calls = await load(extra);
    open();
    setVal('stWithdrawInput', '탈퇴합니다');
    await press();
    expect($('stWithdrawStatus').hidden).toBe(false);
    expect($('stWithdrawStatus').textContent).toBe(msg);
    expect($('stWithdrawBtn').disabled).toBe(false);
    expect(calls.signOut).toBe(0);
    expect(calls.go).toEqual([]);
  });

  test('세션이 끝났으면 다시 로그인하라고 한다', async () => {
    const calls = await load();
    open();
    setVal('stWithdrawInput', '탈퇴합니다');
    // 화면을 연 뒤 세션이 끝남
    window.SeganSettings.state.sb.auth.getSession = async () => ({ data: { session: null } });
    await press();
    expect($('stWithdrawStatus').textContent).toBe(
      '로그인이 만료되었습니다. 다시 로그인해 주세요.'
    );
    expect(calls.fetch.some((f) => f.url === ACCOUNT + '/delete')).toBe(false);
  });
});

// ─── 탈퇴 판정 (2026-12-09 대표님 — account-api GET /delete/check · POST /delete 의 409) ───
describe('회원탈퇴 — 하나뿐인 대표 · 남은 유료 충전 크레딧', () => {
  const T1 = '10000000-0000-4000-8000-000000000001';
  const T2 = '10000000-0000-4000-8000-000000000002';
  const item = (id, extra = {}) => ({ id, scope: 'personal', remaining: 120, refund_krw: 10125, full_cancel: false, requested: false, ...extra });
  const CREDITS = () => ({ credits: 440, refund_krw: 40125, items: [item(T1), item(T2, { remaining: 320, refund_krw: 30000, full_cancel: true })] });
  const NONE = { credits: 0, refund_krw: 0, items: [] };
  const check = (data) => ({ ok: true, status: 200, body: { success: true, data: { blocked: null, close: [], credits: NONE, ...data } } });
  const flush = async () => {
    for (let i = 0; i < 12; i++) await tick();
  };
  const open = async () => {
    $('stWithdrawOpen').click();
    await flush();
  };
  const press = async () => {
    $('stWithdrawBtn').click();
    await flush();
  };
  const pick = (id) => {
    $(id).checked = true;
    $(id).dispatchEvent(new window.Event('change', { bubbles: true }));
  };
  const sent = (calls, base) => calls.fetch.filter((f) => f.url.startsWith(base) && f.method === 'POST').map((f) => [f.url.slice(base.length), f.body]);

  test('창을 열 때 GET /delete/check (본인 토큰) — 걸리는 것이 없으면 지금까지와 같다 (본문 없이 POST /delete)', async () => {
    const calls = await load({ check: check({}) });
    await open();
    expect(calls.fetch.filter((f) => f.url === ACCOUNT + '/delete/check')).toEqual([
      { url: ACCOUNT + '/delete/check', method: 'GET', auth: 'Bearer tok-1', body: undefined },
    ]);
    for (const id of ['stWithdrawBlock', 'stWithdrawClose', 'stWithdrawCredits']) expect($(id).hidden).toBe(true);
    setVal('stWithdrawInput', '탈퇴합니다');
    await press();
    expect(sent(calls, ACCOUNT)).toEqual([['/delete', undefined]]);
    expect(calls.signOut).toBe(1);
  });

  test.each([
    ['sole_owner', 'agent', 'me.html#staff', '내 팩토리에서 대표 넘기기'],
    ['sole_owner', 'expert', 'me.html#partner', '내 팩토리에서 대표 넘기기'],
    ['subscription_live', null, 'billing.html', '구독 관리로 가기'],
    ['subscription_holder', null, null, ''],
    ['sole_owner_hq', null, null, ''],
  ])('막힘 %s(%s) — 서버 글을 보이고 갈 곳을 잇는다, 탈퇴 단추는 열리지 않는다', async (code, plan, href, label) => {
    const calls = await load({ check: check({ blocked: { code, error: '서버가 준 안내', plan } }) });
    await open();
    expect($('stWithdrawBlock').hidden).toBe(false);
    expect($('stWithdrawBlockText').textContent).toBe('서버가 준 안내');
    expect($('stWithdrawBlockLink').hidden).toBe(!href);
    if (href) {
      expect($('stWithdrawBlockLink').getAttribute('href')).toBe(href);
      expect($('stWithdrawBlockLink').textContent).toBe(label);
    }
    expect($('stWithdrawAsk').hidden).toBe(true);
    expect($('stWithdrawInput').disabled).toBe(true);
    setVal('stWithdrawInput', '탈퇴합니다');
    expect($('stWithdrawBtn').disabled).toBe(true);
    await press();
    expect(sent(calls, ACCOUNT)).toEqual([]);
    // 닫았다 다시 열면 다시 묻는다
    $('stWithdrawCancel').click();
    await open();
    expect(calls.fetch.filter((f) => f.url === ACCOUNT + '/delete/check')).toHaveLength(2);
  });

  test('혼자뿐인 팩토리 — 함께 닫힌다는 안내, 확인 칸을 켜야 단추가 열리고 close_company: true 를 보낸다', async () => {
    const calls = await load({
      check: check({ close: [{ name: '다담 협력 주방', status: 'active', members: 0, subscription: true }] }),
    });
    await open();
    expect($('stWithdrawClose').hidden).toBe(false);
    expect($('stWithdrawCloseText').textContent).toBe(
      '탈퇴하면 팩토리 「다담 협력 주방」도 함께 닫힙니다. 이용 중인 팩토리 구독도 함께 끝납니다. 팩토리의 프로젝트 · 수주 · 장부 기록은 지워지지 않고 보관됩니다.'
    );
    setVal('stWithdrawInput', '탈퇴합니다');
    expect($('stWithdrawBtn').disabled).toBe(true);
    pick('stWithdrawCloseOk');
    expect($('stWithdrawBtn').disabled).toBe(false);
    await press();
    expect(sent(calls, ACCOUNT)).toEqual([['/delete', JSON.stringify({ close_company: true })]]);
    expect(calls.fetch.find((f) => f.url === ACCOUNT + '/delete').type).toBe('application/json');
    expect(calls.signOut).toBe(1);
  });

  test('정지 · 해지된 팩토리에 남은 구성원 — 나가게 된다는 안내', async () => {
    await load({ check: check({ close: [{ name: '멈춘가구', status: 'suspended', members: 2, subscription: false }] }) });
    await open();
    expect($('stWithdrawCloseText').textContent).toBe(
      '탈퇴하면 팩토리 「멈춘가구」도 함께 닫힙니다. 남은 구성원 2명은 팩토리에서 나가게 됩니다. 팩토리의 프로젝트 · 수주 · 장부 기록은 지워지지 않고 보관됩니다.'
    );
  });

  test('남은 충전 크레딧 — 남은 양 · 환불 예상 금액을 보이고, 고르기 전에는 단추가 열리지 않는다', async () => {
    const calls = await load({ check: check({ credits: CREDITS() }) });
    await open();
    expect($('stWithdrawCredits').hidden).toBe(false);
    expect($('stWithdrawCreditsText').textContent).toBe(
      '남은 충전 크레딧이 440 있습니다. 지금 환불을 신청하면 40,125원을 결제한 카드로 돌려받습니다.'
    );
    expect(texts('#stWithdrawCreditsPick label')).toEqual([
      '환불 신청하고 탈퇴',
      '환불 없이 탈퇴 — 남은 충전 크레딧 440이 사라집니다',
    ]);
    expect($('stWithdrawCreditsNote').textContent).toBe(
      '환불은 본사가 확인한 뒤 3영업일 안에 결제한 카드로 돌려드립니다. 결제한 지 7일이 안 됐고 쓰지 않은 충전분은 바로 결제가 취소됩니다.'
    );
    setVal('stWithdrawInput', '탈퇴합니다');
    expect($('stWithdrawBtn').disabled).toBe(true);
    pick('stWithdrawForfeit');
    expect($('stWithdrawBtn').disabled).toBe(false);
    await press();
    // 환불 없이 — 결제 서버를 부르지 않는다
    expect(sent(calls, PAY)).toEqual([]);
    expect(sent(calls, ACCOUNT)).toEqual([['/delete', JSON.stringify({ credits: 'forfeit' })]]);
    expect(calls.signOut).toBe(1);
  });

  test('환불 신청하고 탈퇴 — 기존 길 그대로: 7일 안 · 미사용은 결제 취소, 그 밖은 환불 신청 → 그 뒤 POST /delete { credits: refund }', async () => {
    const calls = await load({ check: check({ credits: CREDITS() }) });
    await open();
    setVal('stWithdrawInput', '탈퇴합니다');
    pick('stWithdrawRefund');
    await press();
    expect(sent(calls, PAY)).toEqual([
      ['/credit-topups/refund-request', JSON.stringify({ id: T1 })],
      ['/credit-topups/cancel', JSON.stringify({ id: T2 })],
    ]);
    expect(calls.fetch.filter((f) => f.url.startsWith(PAY)).every((f) => f.auth === 'Bearer tok-1')).toBe(true);
    expect(sent(calls, ACCOUNT)).toEqual([['/delete', JSON.stringify({ credits: 'refund' })]]);
    const order = calls.fetch.filter((f) => f.method === 'POST').map((f) => f.url);
    expect(order.indexOf(ACCOUNT + '/delete')).toBe(2);
    expect(calls.signOut).toBe(1);
  });

  test('그사이 조건이 바뀌면 다른 길로 한 번 더 (use_cancel → 결제 취소, not_cancellable → 환불 신청), 이미 끝난 충전분은 넘어간다', async () => {
    const calls = await load({
      check: check({ credits: { credits: 560, refund_krw: 50250, items: [item(T1), item(T2, { full_cancel: true }), item('t3')] } }),
      pay: (path, body) => {
        if (path === '/credit-topups/refund-request' && body.id === T1) return { ok: false, status: 409, body: { success: false, code: 'use_cancel' } };
        if (path === '/credit-topups/cancel' && body.id === T2) return { ok: false, status: 409, body: { success: false, code: 'not_cancellable' } };
        if (body.id === 't3') return { ok: false, status: 409, body: { success: false, code: 'not_refundable' } };
        return { ok: true, status: 200, body: { success: true, data: {} } };
      },
    });
    await open();
    setVal('stWithdrawInput', '탈퇴합니다');
    pick('stWithdrawRefund');
    await press();
    expect(sent(calls, PAY).map(([p, b]) => [p, JSON.parse(b).id])).toEqual([
      ['/credit-topups/refund-request', T1],
      ['/credit-topups/cancel', T1],
      ['/credit-topups/cancel', T2],
      ['/credit-topups/refund-request', T2],
      ['/credit-topups/refund-request', 't3'],
    ]);
    expect(calls.signOut).toBe(1);
  });

  test('환불 신청에 실패하면 탈퇴하지 않는다 — 글을 보이고 단추를 다시 연다, 다시 누르면 남은 것부터 이어 간다', async () => {
    let failT2 = true;
    const calls = await load({
      check: check({ credits: CREDITS() }),
      pay: (path, body) =>
        body.id === T2 && failT2
          ? { ok: false, status: 403, body: { success: false, code: 'topup_closed' } }
          : { ok: true, status: 200, body: { success: true, data: {} } },
    });
    await open();
    setVal('stWithdrawInput', '탈퇴합니다');
    pick('stWithdrawRefund');
    await press();
    expect($('stWithdrawStatus').textContent).toBe('환불을 신청하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
    expect(sent(calls, ACCOUNT)).toEqual([]);
    expect(calls.signOut).toBe(0);
    expect($('stWithdrawBtn').disabled).toBe(false);
    failT2 = false;
    await press();
    expect(sent(calls, PAY).map(([p, b]) => [p, JSON.parse(b).id])).toEqual([
      ['/credit-topups/refund-request', T1],
      ['/credit-topups/cancel', T2],
      ['/credit-topups/cancel', T2],
    ]);
    expect(sent(calls, ACCOUNT)).toEqual([['/delete', JSON.stringify({ credits: 'refund' })]]);
    expect(calls.signOut).toBe(1);
  });

  test('이미 모두 환불 신청한 충전분 — 고를 것 없이 안내만, credits: refund 로 탈퇴한다', async () => {
    const calls = await load({
      check: check({ credits: { credits: 120, refund_krw: 10125, items: [item(T1, { requested: true })] } }),
    });
    await open();
    expect($('stWithdrawCreditsText').textContent).toBe(
      '남은 충전 크레딧 120의 환불을 이미 신청했습니다. 탈퇴한 뒤에도 본사가 확인해 결제한 카드로 돌려드립니다.'
    );
    expect($('stWithdrawCreditsPick').hidden).toBe(true);
    setVal('stWithdrawInput', '탈퇴합니다');
    expect($('stWithdrawBtn').disabled).toBe(false);
    await press();
    expect(sent(calls, PAY)).toEqual([]);
    expect(sent(calls, ACCOUNT)).toEqual([['/delete', JSON.stringify({ credits: 'refund' })]]);
  });

  test('팩토리를 닫으며 탈퇴 — 팩토리 충전분도 같이 보이고, 확인 · 고르기 둘 다 해야 한다', async () => {
    const calls = await load({
      check: check({
        close: [{ name: '다담 협력 주방', status: 'active', members: 0, subscription: false }],
        credits: { credits: 670, refund_krw: 55125, items: [item(T1), item(T2, { scope: 'company', remaining: 550, refund_krw: 45000 })] },
      }),
    });
    await open();
    expect($('stWithdrawCreditsText').textContent).toBe(
      '남은 충전 크레딧(팩토리 충전분 포함)이 670 있습니다. 지금 환불을 신청하면 55,125원을 결제한 카드로 돌려받습니다.'
    );
    setVal('stWithdrawInput', '탈퇴합니다');
    pick('stWithdrawForfeit');
    expect($('stWithdrawBtn').disabled).toBe(true);
    pick('stWithdrawCloseOk');
    expect($('stWithdrawBtn').disabled).toBe(false);
    await press();
    expect(sent(calls, ACCOUNT)).toEqual([['/delete', JSON.stringify({ close_company: true, credits: 'forfeit' })]]);
  });

  test('창을 열 때 못 읽었어도 서버 409 로 같은 칸을 그린다 — 로그아웃하지 않는다', async () => {
    const refuse = (body) => ({ ok: false, status: 409, body: { success: false, ...body } });
    const calls = await load({
      deleteRes: refuse({ code: 'paid_credits', error: '남은 충전 크레딧이 있습니다.', credits: CREDITS() }),
    });
    await open();
    expect($('stWithdrawCredits').hidden).toBe(true);
    setVal('stWithdrawInput', '탈퇴합니다');
    await press();
    expect($('stWithdrawCredits').hidden).toBe(false);
    expect($('stWithdrawStatus').textContent).toBe('남은 충전 크레딧을 환불 신청할지 골라 주세요.');
    expect($('stWithdrawBtn').disabled).toBe(true);
    expect(calls.signOut).toBe(0);

    const closing = await load({
      deleteRes: refuse({ code: 'company_close', error: '탈퇴하면 팩토리도 함께 닫힙니다.', close: [{ name: '다담 협력 주방', status: 'active', members: 0 }] }),
    });
    await open();
    setVal('stWithdrawInput', '탈퇴합니다');
    await press();
    expect($('stWithdrawClose').hidden).toBe(false);
    expect($('stWithdrawStatus').textContent).toBe('팩토리가 함께 닫히는 것을 확인해 주세요.');
    expect(closing.signOut).toBe(0);

    const blocked = await load({
      deleteRes: refuse({ code: 'sole_owner', error: '팩토리에 다른 구성원이 있습니다.', plan: 'agent' }),
    });
    await open();
    setVal('stWithdrawInput', '탈퇴합니다');
    await press();
    expect($('stWithdrawBlockText').textContent).toBe('팩토리에 다른 구성원이 있습니다.');
    expect($('stWithdrawBlockLink').getAttribute('href')).toBe('me.html#staff');
    expect($('stWithdrawBtn').disabled).toBe(true);
    expect(blocked.signOut).toBe(0);
  });
});

// ─── 사진 AI 학습 · 품질 검증 (2026-12-02 대표님 「처음 가입할 때 동의에 포함되도록」 · DB 0087) ───
describe('사진 AI 학습 · 품질 검증', () => {
  /**
   * 표를 흉내 낸다 — profiles 한 줄을 읽고 고치고, generations 고치기 · 세기를 적어 둔다.
   * genOn = 학습 허용이 켜진 내 연출컷 수 (null 이면 세지 못한다), genError = 고치기 실패, countError = 세기 실패
   */
  function db({ profile = {}, noColumn = false, genError = null, genOn = null, countError = null } = {}) {
    const state = { profile: { ...profile }, log: [], genError, genOn };
    const from = (table) => {
      const q = { table, eq: [] };
      const done = () => {
        state.log.push(q);
        if (table === 'generations') {
          if (q.update) {
            if (state.genError) return { data: null, error: state.genError };
            if (state.genOn !== null) state.genOn = 0;
            return { data: null, error: null };
          }
          return { data: null, count: countError ? null : state.genOn, error: countError };
        }
        if (q.update) Object.assign(state.profile, q.update);
        return { data: [{ id: 'user-1' }], error: null };
      };
      const chain = {
        select: (cols, selectOpts) => {
          q.select = cols;
          q.selectOpts = selectOpts;
          return chain;
        },
        update: (row) => {
          q.update = row;
          return chain;
        },
        eq: (c, v) => {
          q.eq.push([c, v]);
          return chain;
        },
        maybeSingle: async () =>
          noColumn && /photo_learn/.test(q.select || '')
            ? { data: null, error: { code: '42703', message: 'no column' } }
            : { data: { ...state.profile }, error: null },
        // update(...).eq(...).select('id') 와 update(...).eq(...).eq(...) 둘 다 기다릴 수 있게
        then: (res, rej) => Promise.resolve(done()).then(res, rej),
      };
      return chain;
    };
    return { from, state };
  }
  const settle = async () => {
    for (let i = 0; i < 6; i++) await tick();
  };
  const S = () => window.SeganSettings;

  test('구역 — 가입 동의 창의 [선택] 칸과 같은 말, 사람이 본다는 것을 알린다', async () => {
    const d = db();
    await load({ from: d.from });
    await settle();
    expect($('stPhotoLearnBox').hidden).toBe(false);
    expect($('stPhotoLearnTitle').textContent).toBe('사진 AI 학습 · 품질 검증');
    expect($('stPhotoLearnBox').textContent).toContain('올린 사진과 만든 연출컷을 AI 학습 · 품질 검증에 쓰는 데 동의합니다 (선택)');
    expect($('stPhotoLearnBox').textContent).toContain('본사 담당자가 사진과 결과를 직접 확인합니다');
    expect($('stPhotoLearn').checked).toBe(false);
    expect($('stPhotoLearnState').textContent).toBe('동의하지 않았습니다.');
    expect(read('segan/consent.js')).toContain('올린 사진과 만든 연출컷을 AI 학습 · 품질 검증에 쓰는 데 동의합니다');
  });

  test('DB 0087 적용 전(칸이 없다) — 구역을 감춘 채로 두고 다른 설정은 그대로', async () => {
    const d = db({ noColumn: true, profile: { marketing_agreed_at: '2026-11-23T00:00:00Z' } });
    await load({ from: d.from });
    await settle();
    expect($('stPhotoLearnBox').hidden).toBe(true);
    expect($('stMarketing').checked).toBe(true);
  });

  test('켜기 — 동의 시각만 남긴다 (지난 연출컷은 건드리지 않는다)', async () => {
    const d = db();
    await load({ from: d.from });
    await settle();
    $('stPhotoLearn').checked = true;
    $('stPhotoLearn').dispatchEvent(new window.Event('change', { bubbles: true }));
    await settle();
    const ups = d.state.log.filter((q) => q.update);
    expect(ups.map((q) => q.table)).toEqual(['profiles']);
    expect(Object.keys(ups[0].update)).toEqual(['photo_learn_agreed_at']);
    expect(ups[0].eq).toEqual([['id', 'user-1']]);
    expect($('stPhotoLearnState').textContent).toContain('새로 만드는 연출컷부터');
  });

  test('끄기 — 철회 시각을 남기고, 지금까지 켜 둔 내 연출컷의 학습 허용도 끈다', async () => {
    const d = db({ profile: { photo_learn_agreed_at: '2026-12-02T01:00:00Z' } });
    await load({ from: d.from });
    await settle();
    expect($('stPhotoLearn').checked).toBe(true);
    $('stPhotoLearn').checked = false;
    $('stPhotoLearn').dispatchEvent(new window.Event('change', { bubbles: true }));
    await settle();
    const ups = d.state.log.filter((q) => q.update);
    expect(ups.map((q) => q.table)).toEqual(['profiles', 'generations']);
    expect(ups[0].update.photo_learn_agreed_at).toBeNull();
    expect(ups[0].update.photo_learn_withdrawn_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(ups[1].update).toEqual({ consent_training: false });
    expect(ups[1].eq).toEqual([
      ['user_id', 'user-1'],
      ['consent_training', true],
    ]);
    expect($('stPhotoLearnState').textContent).toContain('지금까지 만든 연출컷의 학습 허용도 함께 껐습니다');
  });

  test('끄기 — 지난 연출컷을 끄지 못하면 그 사실을 알린다 (동의는 꺼진 채로)', async () => {
    const d = db({ profile: { photo_learn_agreed_at: '2026-12-02T01:00:00Z' }, genError: { message: 'x' } });
    await load({ from: d.from });
    await settle();
    $('stPhotoLearn').checked = false;
    $('stPhotoLearn').dispatchEvent(new window.Event('change', { bubbles: true }));
    await settle();
    expect($('stPhotoLearn').checked).toBe(false);
    expect($('stPhotoLearnState').textContent).toBe('동의는 껐지만 지난 연출컷의 학습 허용을 끄지 못했습니다. 아래 「모두 끄기」를 눌러 주세요.');
  });

  // ── 연출컷에 남은 학습 허용 — 「모두 끄기」 (2026-12-07 대표님: 연출컷 결과 화면의 「AI 학습」 단추를 뺐다) ──
  describe('연출컷에 남은 학습 허용 — 「모두 끄기」', () => {
    const MINE_ON = [
      ['user_id', 'user-1'],
      ['consent_training', true],
    ];
    const counts = (d) => d.state.log.filter((q) => q.table === 'generations' && !q.update);
    const offs = (d) => d.state.log.filter((q) => q.table === 'generations' && q.update);
    const toggle = async (on) => {
      $('stPhotoLearn').checked = on;
      $('stPhotoLearn').dispatchEvent(new window.Event('change', { bubbles: true }));
      await settle();
    };

    test('동의는 꺼져 있고 허용이 남은 연출컷이 있으면 — 「연출컷 N개에 학습 허용이 남아 있습니다」 + 「모두 끄기」', async () => {
      const d = db({ genOn: 3 });
      await load({ from: d.from });
      await settle();
      expect($('stLearnLeft').hidden).toBe(false);
      expect($('stLearnLeftText').textContent).toBe('연출컷 3개에 학습 허용이 남아 있습니다');
      expect($('stLearnLeftOff').textContent).toBe('모두 끄기');
      expect($('stLearnLeftOff').tagName).toBe('BUTTON');
      expect([$('stLearnLeftError').hidden, $('stLearnLeftDone').hidden]).toEqual([true, true]);
      // 「사진 AI 학습 · 품질 검증」 구역 안에 있다
      expect($('stPhotoLearnBox').contains($('stLearnLeft'))).toBe(true);
      // 세기 — 화면이 열릴 때 한 번, 내 것 · 켜진 것만 (줄을 받지 않고 수만)
      expect(counts(d)).toHaveLength(1);
      expect(counts(d)[0].select).toBe('id');
      expect(counts(d)[0].selectOpts).toEqual({ count: 'exact', head: true });
      expect(counts(d)[0].eq).toEqual(MINE_ON);
      expect(offs(d)).toHaveLength(0);
    });

    test('누르면 — 동의를 끌 때와 같은 길로 모두 끄고, 줄이 사라지고 「연출컷 N개의 학습 허용을 껐습니다」', async () => {
      const d = db({ genOn: 3 });
      await load({ from: d.from });
      await settle();
      $('stLearnLeftOff').click();
      await settle();
      expect(offs(d)).toHaveLength(1);
      expect(offs(d)[0].update).toEqual({ consent_training: false });
      expect(offs(d)[0].eq).toEqual(MINE_ON);
      expect($('stLearnLeft').hidden).toBe(true);
      expect($('stLearnLeftDone').hidden).toBe(false);
      expect($('stLearnLeftDone').textContent).toBe('연출컷 3개의 학습 허용을 껐습니다');
      expect($('stLearnLeftDone').getAttribute('role')).toBe('status');
      expect(document.activeElement).toBe($('stLearnLeftDone'));
      // 동의 칸 · 동의 기록은 건드리지 않는다, 다시 세지도 않는다
      expect(d.state.log.filter((q) => q.table === 'profiles' && q.update)).toHaveLength(0);
      expect($('stPhotoLearn').checked).toBe(false);
      expect($('stPhotoLearnState').textContent).toBe('동의하지 않았습니다.');
      expect(counts(d)).toHaveLength(1);
    });

    test('끄지 못하면 — 줄 · 단추는 그대로 두고 그 자리에 알린다, 다시 누르면 꺼진다', async () => {
      const d = db({ genOn: 2, genError: { message: 'x' } });
      await load({ from: d.from });
      await settle();
      $('stLearnLeftOff').click();
      await settle();
      expect($('stLearnLeft').hidden).toBe(false);
      expect($('stLearnLeftText').textContent).toBe('연출컷 2개에 학습 허용이 남아 있습니다');
      expect($('stLearnLeftOff').disabled).toBe(false);
      expect($('stLearnLeftError').hidden).toBe(false);
      expect($('stLearnLeftError').getAttribute('role')).toBe('alert');
      expect($('stLearnLeftError').textContent).toBe('끄지 못했습니다. 잠시 뒤 다시 눌러 주세요.');
      expect($('stLearnLeft').contains($('stLearnLeftError'))).toBe(true);
      expect($('stLearnLeftDone').hidden).toBe(true);

      d.state.genError = null;
      $('stLearnLeftOff').click();
      await settle();
      expect(offs(d)).toHaveLength(2);
      expect($('stLearnLeft').hidden).toBe(true);
      expect($('stLearnLeftError').hidden).toBe(true);
      expect($('stLearnLeftDone').textContent).toBe('연출컷 2개의 학습 허용을 껐습니다');
    });

    test('끊겨서 던져도 같은 안내 (다시 누를 수 있다)', async () => {
      const d = db({ genOn: 1 });
      const from = (table) => {
        const chain = d.from(table);
        if (table !== 'generations') return chain;
        const update = chain.update;
        chain.update = (row) => {
          if (d.state.cut) throw new TypeError('Failed to fetch');
          return update(row);
        };
        return chain;
      };
      await load({ from });
      await settle();
      d.state.cut = true;
      $('stLearnLeftOff').click();
      await settle();
      expect($('stLearnLeftError').textContent).toBe('끄지 못했습니다. 잠시 뒤 다시 눌러 주세요.');
      expect([$('stLearnLeft').hidden, $('stLearnLeftOff').disabled]).toEqual([false, false]);
    });

    test('남은 것이 없으면(0개) 줄이 없다, 세지 못해도 줄이 없다', async () => {
      for (const o of [{ genOn: 0 }, { genOn: 3, countError: { message: 'x' } }, {}]) {
        const d = db(o);
        await load({ from: d.from });
        await settle();
        expect([o, $('stPhotoLearnBox').hidden, $('stLearnLeft').hidden]).toEqual([o, false, true]);
        expect($('stLearnLeftDone').hidden).toBe(true);
      }
    });

    test('동의가 켜진 동안에는 줄이 없다 — 동의를 끄면 지난 것도 같이 꺼지므로 그 뒤에도 없다', async () => {
      const d = db({ profile: { photo_learn_agreed_at: '2026-12-02T01:00:00Z' }, genOn: 4 });
      await load({ from: d.from });
      await settle();
      expect($('stPhotoLearn').checked).toBe(true);
      expect($('stLearnLeft').hidden).toBe(true);
      await toggle(false);
      expect(offs(d)).toHaveLength(1);
      expect($('stLearnLeft').hidden).toBe(true);
      expect($('stLearnLeftDone').hidden).toBe(true);
      expect($('stPhotoLearnState').textContent).toContain('지금까지 만든 연출컷의 학습 허용도 함께 껐습니다');
    });

    test('줄이 보이는 채로 동의를 켜면 줄이 사라진다 (지난 연출컷은 건드리지 않는다)', async () => {
      const d = db({ genOn: 2 });
      await load({ from: d.from });
      await settle();
      expect($('stLearnLeft').hidden).toBe(false);
      await toggle(true);
      expect($('stLearnLeft').hidden).toBe(true);
      expect(offs(d)).toHaveLength(0);
    });

    test('동의를 끌 때 지난 연출컷을 끄지 못했으면 — 이 줄로 다시 끌 수 있고, 꺼지면 위 안내도 고쳐 적는다', async () => {
      const d = db({
        profile: { photo_learn_agreed_at: '2026-12-02T01:00:00Z' },
        genOn: 5,
        genError: { message: 'x' },
      });
      await load({ from: d.from });
      await settle();
      await toggle(false);
      expect($('stPhotoLearnState').textContent).toBe(S().TEXT.photoLearnPartFail);
      expect($('stLearnLeft').hidden).toBe(false);
      expect($('stLearnLeftText').textContent).toBe('연출컷 5개에 학습 허용이 남아 있습니다');

      d.state.genError = null;
      $('stLearnLeftOff').click();
      await settle();
      expect($('stLearnLeft').hidden).toBe(true);
      expect($('stLearnLeftDone').textContent).toBe('연출컷 5개의 학습 허용을 껐습니다');
      expect($('stPhotoLearnState').textContent).toContain('지금까지 만든 연출컷의 학습 허용도 함께 껐습니다');
      expect($('stPhotoLearn').checked).toBe(false);
    });

    test('브라우저 기본 확인 창을 쓰지 않는다, 새 서버 길도 없다 (generations 고치기 하나뿐)', () => {
      const js = read('segan/settings.js');
      expect(js).not.toMatch(/\b(confirm|alert)\s*\(/);
      expect(js.match(/\.update\(\{ consent_training: false \}\)/g)).toHaveLength(1);
      expect(js).not.toMatch(/consent_training: true \}\)/);
    });
  });
});
