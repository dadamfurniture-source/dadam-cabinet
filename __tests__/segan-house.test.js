/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect, __dirname, document, window, DOMParser, sessionStorage, localStorage, beforeEach, afterEach, jest */
/**
 * 연출컷 탭 공간 맵 (2026-12-08 대표님 「이대로 진행」 · 안 B) — segan/house-data.js · house-store.js · house-map.js
 *
 *   · 집 · 공간 담기 (house-store.js): 로그인 전 = 이 기기(기본 여섯), 로그인 뒤 = DB 0102 houses · house_rooms.
 *     처음 로그인하면 이 기기의 공간을 계정 집으로 옮긴다. 1 ~ 10 · 「작은방 2」 · 이름 고치기 · 지우기(하나는 남긴다).
 *     DB 를 못 쓰면(적용 전) 이 기기로 돌아선다.
 *   · 맵 (house-map.js): 본사 관리자에게만 켜진다(MAP_OPEN 'hq'). 꼭지점 = 공간, 누르면 그 공간이 가운데로 ·
 *     공간마다 사진을 따로 담는다 · 품목은 그 공간 후보 먼저 · 계정 공간이면 요청에 house_room_id.
 *     관리자가 아니면 아무것도 바꾸지 않는다 (지금 네 화면 그대로).
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const UID = '11111111-1111-4111-8111-111111111111';
const HOUSE = '22222222-2222-4222-8222-222222222222';
const SESSION = { access_token: 'tok-1', user: { id: UID, email: 'customer@example.com' } };
const PHOTO = { base64: 'QUJD', mime: 'image/jpeg', name: 'room.jpg', width: 1200, height: 900 };
const flush = () => new Promise((r) => setTimeout(r, 0));
async function until(fn, ms = 4000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  if (!fn()) throw new Error('기다린 상태가 오지 않았다');
}
const $ = (id) => document.getElementById(id);

function loadData() {
  delete window.SeganHouseData;
  delete window.SeganHouseStore;
  (0, eval)(read('segan/house-data.js'));
  (0, eval)(read('segan/house-store.js'));
  return window.SeganHouseStore;
}

let seq = 0;
const uuid = () => `33333333-3333-4333-8333-${String(++seq).padStart(12, '0')}`;

/** houses · house_rooms 만 아는 작은 가짜 supabase (지운 · 고친 줄을 기록한다) */
function fakeDb(opts = {}) {
  const db = { houses: opts.houses || [], house_rooms: opts.rooms || [], log: [] };
  const from = (table) => {
    if (opts.missing) {
      const fail = { data: null, error: { code: '42P01', message: 'relation does not exist' } };
      const c = {
        select: () => c,
        eq: () => c,
        order: async () => fail,
        maybeSingle: async () => fail,
        single: async () => fail,
        insert: () => c,
      };
      return c;
    }
    let rows = db[table] || [];
    let op = 'select';
    let payload = null;
    const filters = [];
    const run = () => {
      let hit = rows.filter((r) => filters.every(([k, v]) => r[k] === v));
      if (op === 'insert') {
        const list = (Array.isArray(payload) ? payload : [payload]).map((p) => ({
          id: uuid(),
          ...(table === 'houses'
            ? { name: '우리 집' }
            : { pick_generation_id: null, pick_index: null }),
          ...p,
        }));
        db[table].push(...list);
        db.log.push([table, 'insert', list.length]);
        hit = list;
      } else if (op === 'update') {
        hit.forEach((r) => Object.assign(r, payload));
        db.log.push([table, 'update', payload]);
      } else if (op === 'delete') {
        db[table] = db[table].filter((r) => !hit.includes(r));
        db.log.push([table, 'delete', hit.length]);
      }
      return hit;
    };
    const c = {
      select: () => c,
      eq: (k, v) => {
        filters.push([k, v]);
        return c;
      },
      in: () => c,
      order: async () => ({ data: run().sort((a, b) => a.position - b.position), error: null }),
      maybeSingle: async () => ({ data: run()[0] || null, error: null }),
      single: async () => ({ data: run()[0], error: null }),
      insert: (p) => {
        op = 'insert';
        payload = p;
        return c;
      },
      update: (p) => {
        op = 'update';
        payload = p;
        return c;
      },
      delete: () => {
        op = 'delete';
        return c;
      },
      then: (res, rej) => Promise.resolve({ data: run(), error: null }).then(res, rej),
    };
    return c;
  };
  return { db, sb: { from } };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  seq = 0;
});

describe('자료 — house-data.js', () => {
  test('공간마다 그릴 품목 후보 = 퓨전 관문의 잠정 표 (GATE_SPACES) — 같은 것 · 같은 차례', () => {
    loadData();
    const gate = read('workers/generate-api/src/fusion-gate.js');
    const block = gate.split('export const GATE_SPACES = Object.freeze({')[1].split('});')[0];
    const rows = [
      ...block.matchAll(/(\w+): \{ label: '([^']+)', categories: \[([^\]]*)\] \}/g),
    ].map((m) => [m[1], m[2], m[3] ? m[3].split(',').map((s) => s.trim().replace(/'/g, '')) : []]);
    expect(rows).toHaveLength(11);
    const D = window.SeganHouseData;
    expect(D.ORDER.map((k) => [k, D.SPACES[k].label, D.SPACES[k].categories])).toEqual(rows);
    const make = read('segan/make.js');
    for (const [k, label] of Object.entries(D.CATEGORY_LABELS))
      expect(make).toContain(`{ key: '${k}', label: '${label}' }`);
  });
});

describe('담기 — house-store.js', () => {
  test('로그인 전: 기본 여섯 · 같은 종류는 「작은방 2」 · 열 개까지 · 이름 · 지우기(하나는 남긴다) · 이 기기에 남는다', async () => {
    const H = loadData();
    const s = H.create({});
    await s.load();
    expect(s.mode).toBe('local');
    expect(s.rooms.map((r) => r.name)).toEqual([
      '주방',
      '드레스룸',
      '큰방',
      '작은방',
      '서재',
      '현관',
    ]);
    expect((await s.add('bedroom_small')).name).toBe('작은방 2');
    expect((await s.add('bedroom_small')).name).toBe('작은방 3');
    await s.add('kids');
    await s.add('laundry');
    expect(s.rooms).toHaveLength(10);
    await expect(s.add('office')).rejects.toThrow('10개까지');
    await s.rename(s.rooms[3].id, '  아들   방  ');
    expect(s.rooms[3].name).toBe('아들 방');
    await s.rename(s.rooms[3].id, '   ');
    expect(s.rooms[3].name).toBe('작은방'); // 빈 이름 = 원래 공간 이름

    const again = H.create({});
    await again.load();
    expect(again.rooms.map((r) => r.name)).toEqual(s.rooms.map((r) => r.name));
    expect(again.rooms.map((r) => r.id)).toEqual(s.rooms.map((r) => r.id));

    for (const r of again.rooms.slice(1)) await again.remove(r.id);
    expect(again.rooms).toHaveLength(1);
    await expect(again.remove(again.rooms[0].id)).rejects.toThrow('하나 이상');
    // 사진은 이 기기 목록에 담지 않는다
    expect(localStorage.getItem(H.LOCAL_KEY)).not.toMatch(/base64|photo/);
  });

  test('처음 로그인: 집을 만들고 이 기기의 공간을 옮긴다(가운데도) · 이 기기 목록은 비운다', async () => {
    const H = loadData();
    const local = H.create({});
    await local.load();
    await local.rename(local.rooms[1].id, '안방 드레스룸');
    local.setCenter(local.rooms[2].id);
    const { db, sb } = fakeDb();
    const s = H.create({ sb, userId: UID });
    await s.load();
    expect(s.mode).toBe('remote');
    expect(db.houses).toHaveLength(1);
    expect(db.houses[0].user_id).toBe(UID);
    expect(db.house_rooms.map((r) => [r.kind, r.name, r.position])).toEqual([
      ['kitchen', '주방', 0],
      ['dressroom', '안방 드레스룸', 1],
      ['bedroom_main', '큰방', 2],
      ['bedroom_small', '작은방', 3],
      ['study', '서재', 4],
      ['entrance', '현관', 5],
    ]);
    expect(s.center).toBe(db.house_rooms[2].id);
    expect(H.isServerId(s.center)).toBe(true);
    expect(localStorage.getItem(H.LOCAL_KEY)).toBeNull();
  });

  test('계정의 집: 있는 공간을 그대로 읽는다 · 더하기는 빈 자리 · 대표 그림 · 지우기는 DB 에', async () => {
    const H = loadData();
    const rooms = [
      {
        id: uuid(),
        house_id: HOUSE,
        kind: 'kitchen',
        name: '주방',
        position: 0,
        pick_generation_id: null,
        pick_index: null,
      },
      {
        id: uuid(),
        house_id: HOUSE,
        kind: 'study',
        name: '서재',
        position: 2,
        pick_generation_id: uuid(),
        pick_index: 1,
      },
    ];
    const { db, sb } = fakeDb({ houses: [{ id: HOUSE, user_id: UID, name: '우리 집' }], rooms });
    const s = H.create({ sb, userId: UID });
    await s.load();
    expect(s.rooms.map((r) => [r.name, r.pick != null, r.pickIndex])).toEqual([
      ['주방', false, null],
      ['서재', true, 1],
    ]);
    const added = await s.add('kitchen');
    expect([added.name, added.position]).toEqual(['주방 2', 1]);
    const gen = uuid();
    await s.setPick(rooms[0].id, gen, 2);
    expect(db.house_rooms[0]).toMatchObject({ pick_generation_id: gen, pick_index: 2 });
    await s.setPick(rooms[0].id, gen, 2); // 같은 값은 다시 쓰지 않는다
    expect(db.log.filter((l) => l[1] === 'update')).toHaveLength(1);
    await s.remove(added.id);
    expect(db.house_rooms.map((r) => r.name)).toEqual(['주방', '서재']);
  });

  test('DB 0102 적용 전(표가 없다) — 이 기기로 돌아선다', async () => {
    const H = loadData();
    const { sb } = fakeDb({ missing: true });
    const s = H.create({ sb, userId: UID });
    await s.load();
    expect(s.mode).toBe('local');
    expect(s.error).toBeTruthy();
    expect(s.rooms).toHaveLength(6);
    expect(H.isServerId(s.rooms[0].id)).toBe(false);
  });
});

describe('맵 — house-map.js 를 연출컷 화면에', () => {
  async function boot({ admin, rooms }) {
    const doc = new DOMParser().parseFromString(read('segan/make.html'), 'text/html');
    document.body.innerHTML = doc.body.innerHTML;
    document.body.className = '';
    window.history.replaceState(null, '', '/segan/make');
    ['SeganMake', 'SeganHouseMap', 'SeganHouseData', 'SeganHouseStore', 'SeganMotion'].forEach(
      (k) => delete window[k]
    );
    window.scrollTo = () => {};
    window.DADAM_CONFIG = { supabase: { url: 'https://example.supabase.co', anonKey: 'anon' } };
    const fake = fakeDb({ houses: [{ id: HOUSE, user_id: UID, name: '우리 집' }], rooms });
    const generic = {
      select: () => generic,
      eq: () => generic,
      in: () => generic,
      order: async () => ({ data: [], error: null }),
      maybeSingle: async () => ({ data: null, error: null }),
      single: async () => ({ data: null, error: null }),
      then: (res) => Promise.resolve({ data: [], error: null }).then(res),
    };
    const sb = {
      auth: {
        getSession: async () => ({ data: { session: SESSION } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      },
      rpc: async () => ({ data: [], error: null }),
      from: (t) => (t === 'houses' || t === 'house_rooms' ? fake.sb.from(t) : generic),
      storage: { from: () => ({ createSignedUrls: async () => ({ data: [], error: null }) }) },
    };
    window.supabase = { createClient: () => sb };
    window.AdminAccess = { isAdmin: jest.fn(async () => admin) };
    window.fetch = jest.fn(async () => {
      throw new Error('맵은 생성 API 를 부르지 않는다');
    });
    window.matchMedia = () => ({ matches: true }); // 동작 줄이기 — 스프링이 바로 끝난다
    (0, eval)(read('segan/motion.js'));
    (0, eval)(read('segan/make.js'));
    window.SeganMake.readImage = jest.fn(async () => ({ ...PHOTO }));
    (0, eval)(read('segan/house-data.js'));
    (0, eval)(read('segan/house-store.js'));
    (0, eval)(read('segan/house-map.js'));
    await window.SeganMake.ready;
    await window.SeganHouseMap.ready;
    await flush();
    return { M: window.SeganMake, Map: window.SeganHouseMap, db: fake.db };
  }

  const ROOMS = () => [
    {
      id: uuid(),
      house_id: HOUSE,
      kind: 'kitchen',
      name: '주방',
      position: 0,
      pick_generation_id: null,
      pick_index: null,
    },
    {
      id: uuid(),
      house_id: HOUSE,
      kind: 'dressroom',
      name: '드레스룸',
      position: 1,
      pick_generation_id: null,
      pick_index: null,
    },
    {
      id: uuid(),
      house_id: HOUSE,
      kind: 'entrance',
      name: '현관',
      position: 2,
      pick_generation_id: null,
      pick_index: null,
    },
  ];

  afterEach(() => jest.restoreAllMocks());

  test('모두 공개 (2026-12-09 대표님 「연출컷 변경 UI 모두 공개」) — 관리자가 아니어도 맵이 켜진다 · 관리자 확인도 부르지 않는다', async () => {
    const rooms = ROOMS();
    const { M, Map } = await boot({ admin: false, rooms });
    expect(Map.MAP_OPEN).toBe('all');
    expect(window.AdminAccess.isAdmin).not.toHaveBeenCalled();
    expect(document.body.classList.contains('mk--map')).toBe(true);
    expect($('smMap').hidden).toBe(false);
    expect(M.state.roomId).toBe(rooms[0].id);
  });

  test('관리자: 꼭지점 = 공간 · 누르면 가운데로 · 공간마다 사진 따로 · 품목은 그 공간 후보 · 요청에 house_room_id', async () => {
    const rooms = ROOMS();
    const { M, Map } = await boot({ admin: true, rooms });
    expect(document.body.classList.contains('mk--map')).toBe(true);
    expect($('smMap').hidden).toBe(false);
    expect(document.querySelectorAll('#smStage .sm-node')).toHaveLength(3);
    expect(Map.view().center).toBe(rooms[0].id);
    expect($('smName').textContent).toBe('주방');
    expect($('mkRun').textContent).toBe('주방 변환');
    expect($('mkRun').hidden).toBe(false);
    expect($('mkNext').hidden).toBe(true);
    // 결과 전에는 사진 · 품목 · 참고 사진이 한 칸에
    const shown = [...document.querySelectorAll('[data-step]')]
      .filter((s) => !s.hidden)
      .map((s) => s.getAttribute('data-step'));
    expect(shown).toEqual(['photo', 'kind', 'refs']);
    // 주방 후보만 (다른 품목은 접힘)
    const kinds = () =>
      [...$('mkKinds').querySelectorAll('[data-kind]')]
        .filter((b) => !b.hidden)
        .map((b) => b.getAttribute('data-kind'));
    expect(kinds().sort()).toEqual([...window.SeganHouseData.SPACES.kitchen.categories].sort());

    await M.setPhoto(new window.File(['x'], 'k.jpg', { type: 'image/jpeg' }));
    await flush();
    expect(M.state.photo).toBeTruthy();
    expect(M.buildBody([]).house_room_id).toBe(rooms[0].id);

    // 바깥 「드레스룸」을 누르면 가운데로 — 사진은 비고, 품목은 드레스룸 후보
    document.querySelector(`[data-room="${rooms[1].id}"]`).click();
    await flush();
    expect(Map.view().center).toBe(rooms[1].id);
    expect(Map.view().ring).toContain(rooms[0].id);
    expect($('smName').textContent).toBe('드레스룸');
    expect(M.state.photo).toBeNull();
    expect(M.state.choices.kind).toBe('wardrobe');
    expect(M.state.roomId).toBe(rooms[1].id);

    // 주방으로 돌아오면 그 사진이 돌아온다
    document.querySelector(`[data-room="${rooms[0].id}"]`).click();
    await flush();
    expect(M.state.photo).toMatchObject({ base64: 'QUJD' });
    expect(M.state.choices.kind).toBe('sink');
  });

  test('사진은 가운데 원에서만 (12-09 「밑에 따로 사진 올리는 영역 두지 마」) — 누르면 앨범 · PC 는 끌어다 놓기 · 아래 올리기 칸은 숨김', async () => {
    const rooms = ROOMS();
    const { M } = await boot({ admin: true, rooms });
    const node = document.querySelector(`[data-room="${rooms[0].id}"]`);
    // 원 위 — 이름(누르면 이름 · 지우기) · 카메라 · 앨범 · 안내 (12-09 「중앙 원에 카메라, 앨범 버튼 · 이름 설정도 중앙 원에」)
    const ctl = $('smCtl');
    expect(ctl.parentElement).toBe($('smStage'));
    expect(ctl.classList.contains('is-empty')).toBe(true);
    expect($('smName').textContent).toBe('주방');
    expect(ctl.contains($('smEdit'))).toBe(true);
    expect($('smEdit').contains($('smName'))).toBe(true);
    expect(document.querySelector('#smMap > .sm-head')).toBeNull(); // 아래 따로 두던 이름 줄은 없다
    expect($('smActs').hidden).toBe(false);
    expect($('smHint').hidden).toBe(false);
    expect(ctl.style.width).toBe(node.style.width);
    expect(ctl.style.transform).toBe(node.style.transform);
    const camera = jest.fn();
    $('mkCameraInput').addEventListener('click', camera);
    const album0 = jest.fn();
    $('mkAlbumInput').addEventListener('click', album0);
    $('smCamera').click();
    $('smAlbum').click();
    expect(camera).toHaveBeenCalledTimes(1);
    expect(album0).toHaveBeenCalledTimes(1);
    $('mkAlbumInput').removeEventListener('click', album0);
    // 이름은 꾹 눌러야 이름 · 지우기 시트 — 옆 표시 없음 · 짧게 누름은 아무 일 없음 (12-09 「제목을 꾹 누르면 변경」)
    expect(document.querySelector('.sm-edit-mark')).toBeNull();
    expect($('smEdit').textContent.replace($('smEditHow').textContent, '').trim()).toBe('주방');
    const opened = jest.fn(() => ({ close() {} }));
    window.SeganShell = { sheet: { open: opened } };
    const ptr = (type, x = 10) => {
      const ev = new MouseEvent(type, { bubbles: true, clientX: x, clientY: 10, button: 0 });
      $('smEdit').dispatchEvent(ev);
    };
    jest.useFakeTimers();
    try {
      ptr('pointerdown');
      jest.advanceTimersByTime(200);
      ptr('pointerup');
      $('smEdit').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      jest.advanceTimersByTime(1000);
      expect(opened).not.toHaveBeenCalled();
      ptr('pointerdown');
      ptr('pointermove', 40); // 끌면 취소
      jest.advanceTimersByTime(1000);
      expect(opened).not.toHaveBeenCalled();
      ptr('pointerdown');
      expect($('smEdit').classList.contains('is-holding')).toBe(true);
      jest.advanceTimersByTime(500);
      expect(opened).toHaveBeenCalledTimes(1);
      expect(opened).toHaveBeenCalledWith(expect.objectContaining({ title: '주방' }));
      ptr('pointerup');
      $('smEdit').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      expect(opened).toHaveBeenCalledTimes(1); // 뗀 뒤 click 으로 두 번 열지 않는다
    } finally {
      jest.useRealTimers();
    }
    $('smEdit').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 })); // 키보드 Enter
    expect(opened).toHaveBeenCalledTimes(2);
    // 맵 모드에서는 ① 의 제목 · 올리기 칸 · 파일 줄을 숨긴다 (make.css)
    const css = read('segan/make.css');
    const rule = css.match(/\.mk--map \.mk-steps,[^{]*\{/)[0];
    for (const sel of [".mk--map [data-step='photo'] .mk-head", '.mk--map .mk-drop', '.mk--map .mk-file']) {
      expect(rule).toContain(sel);
    }
    // 누르면 앨범
    const album = jest.fn();
    $('mkAlbumInput').addEventListener('click', album);
    node.click();
    expect(album).toHaveBeenCalledTimes(1);
    // 끌어다 놓기 — 위에 오면 표시, 놓으면 그 사진
    const file = new window.File(['x'], 'k.jpg', { type: 'image/jpeg' });
    const drag = (type) => {
      const e = new window.Event(type, { bubbles: true, cancelable: true });
      e.dataTransfer = { files: [file] };
      node.querySelector('.sm-disc').dispatchEvent(e);
      return e;
    };
    expect(drag('dragover').defaultPrevented).toBe(true);
    expect(node.classList.contains('is-over')).toBe(true);
    const spy = jest.spyOn(M, 'setPhoto');
    drag('drop');
    expect(node.classList.contains('is-over')).toBe(false);
    expect(spy).toHaveBeenCalledWith(file, false);
    await flush();
    // 사진이 들어오면 카메라 · 앨범은 숨고, 이름은 원 위쪽 작은 띠로
    await until(() => !!M.state.photo);
    expect($('smActs').hidden).toBe(true);
    expect(ctl.classList.contains('is-empty')).toBe(false);
    // 바깥 공간에는 놓지 않는다
    const other = document.querySelector(`[data-room="${rooms[1].id}"] .sm-disc`);
    const e = new window.Event('dragover', { bubbles: true, cancelable: true });
    other.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
  });

  test('만드는 중에는 다른 공간으로 옮기지 않는다', async () => {
    const rooms = ROOMS();
    const { M, Map } = await boot({ admin: true, rooms });
    M.state.phase = 'loading';
    Map.switchTo(rooms[2].id);
    expect(Map.view().center).toBe(rooms[0].id);
    expect($('smNote').hidden).toBe(false);
  });

  test('판 3 ① — 만드는 중 도는 선 · 원 안 「그리는 중 n%」, 끝나면 결과가 가운데 원에 · 누르면 크게 보기 · 아래 큰 사진은 뺀다', async () => {
    const rooms = ROOMS();
    const { M } = await boot({ admin: true, rooms });
    const node = () => document.querySelector(`[data-room="${rooms[0].id}"]`);
    expect($('smOrbit').classList.contains('is-on')).toBe(false);
    await M.setPhoto(new window.File(['x'], 'k.jpg', { type: 'image/jpeg' }));
    await flush();
    M.state.step = 'result';
    M.state.phase = 'loading';
    M.state.progress = 42;
    M.render();
    await flush();
    expect($('smOrbit').classList.contains('is-on')).toBe(true);
    expect(node().classList.contains('is-busy')).toBe(true);
    expect(node().querySelector('.sm-live').textContent).toBe('그리는 중42%');
    // 끝 — 결과가 가운데 원에, 도는 선은 멈춘다
    M.state.phase = 'done';
    M.state.results = [{ src: 'https://example.supabase.co/r0.jpg', label: '기본안' }];
    M.state.sel = 0;
    M.render();
    await flush();
    expect($('smOrbit').classList.contains('is-on')).toBe(false);
    expect(node().classList.contains('is-busy')).toBe(false);
    expect(node().querySelector('.sm-disc img').getAttribute('src')).toBe(
      'https://example.supabase.co/r0.jpg'
    );
    // 가운데 원(결과)을 누르면 크게 보기
    const open = jest.fn(() => ({ close: async () => {} }));
    window.SeganShell = { sheet: { open } };
    node().click();
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0][0].body.querySelector('img.sm-zoom').getAttribute('src')).toBe(
      'https://example.supabase.co/r0.jpg'
    );
    delete window.SeganShell;
    // 맵 모드에서 아래 큰 사진 · 진행 막대는 뺀다 (결과 · 진행은 원 안에)
    const css = read('segan/make.css');
    expect(css).toMatch(/\.mk--map \.mk-shot--main,\s*\.mk--map \.mk-progress \{\s*display: none;/);
    // 동작 줄이기 — 도는 선 멈춤
    expect(css).toMatch(
      /prefers-reduced-motion: reduce\)[\s\S]*?\.sm-orbit-spin \{\s*animation: none;/
    );
  });

  test('결과는 공간마다 남는다 — 주방 결과 → 드레스룸 결과 → 주방 → 드레스룸 (2026-12-08 「돌아오니 연출컷이 없어짐」), 고치러 돌아간 공간은 고치던 화면', async () => {
    const rooms = ROOMS();
    const { M, Map } = await boot({ admin: true, rooms });
    const opened = [];
    M.openGeneration = jest.fn(async (id) => {
      opened.push(id);
      M.state.genId = id;
      M.state.step = 'result';
      M.state.phase = 'done';
      M.state.results = [{ src: 'https://example.supabase.co/' + id + '.jpg', label: '기본안' }];
      M.state.sel = 0;
      M.render();
    });
    const disc = (id) => document.querySelector(`[data-room="${id}"] .sm-disc img`);
    const finish = (gen) => {
      M.state.genId = gen;
      M.state.step = 'result';
      M.state.phase = 'done';
      M.state.results = [{ src: 'https://example.supabase.co/' + gen + '.jpg', label: '기본안' }];
      M.state.sel = 0;
      M.render();
    };
    const gK = uuid();
    const gD = uuid();
    await M.setPhoto(new window.File(['x'], 'k.jpg', { type: 'image/jpeg' }));
    finish(gK);
    await flush();
    Map.switchTo(rooms[1].id);
    await flush();
    expect(M.state.genId).toBeNull();
    await M.setPhoto(new window.File(['x'], 'd.jpg', { type: 'image/jpeg' }));
    finish(gD);
    await flush();
    // 주방으로 — 사진이 담겨 있어도 보던 결과를 연다
    Map.switchTo(rooms[0].id);
    await flush();
    expect(opened).toEqual([gK]);
    expect(M.state.step).toBe('result');
    expect(disc(rooms[0].id).getAttribute('src')).toBe('https://example.supabase.co/' + gK + '.jpg');
    // 드레스룸으로 — 그 결과
    Map.switchTo(rooms[1].id);
    await flush();
    expect(opened).toEqual([gK, gD]);
    expect(disc(rooms[1].id).getAttribute('src')).toBe('https://example.supabase.co/' + gD + '.jpg');
    // 바깥으로 간 주방은 대표 그림을 단다
    expect(disc(rooms[0].id).getAttribute('src')).toBe('https://example.supabase.co/' + gK + '.jpg');
    // 드레스룸에서 고치러(참고 사진 단계) 갔다가 옮기고 돌아오면 고치던 화면 그대로
    M.setStep('refs', false);
    Map.switchTo(rooms[0].id);
    await flush();
    Map.switchTo(rooms[1].id);
    await flush();
    expect(opened).toEqual([gK, gD, gK]);
    expect(M.state.step).toBe('refs');
    expect(M.state.photo).toMatchObject({ base64: 'QUJD' });
  });

  test('가운데 = 원(12-08 「다시 둥글게」) · 바깥 원과 닿지 않는 가장 큰 크기 · 칸 높이 = 폭 + 이름 줄 · 도는 선도 원 테', async () => {
    const rooms = ROOMS().concat(
      ['bedroom_main', 'laundry', 'study'].map((kind, i) => ({
        id: uuid(),
        house_id: HOUSE,
        kind,
        name: kind,
        position: 3 + i,
        pick_generation_id: null,
        pick_index: null,
      }))
    );
    await boot({ admin: true, rooms });
    const box = (id) => {
      const el = document.querySelector(`[data-room="${id}"]`);
      const m = /translate3d\(([-\d.]+)px,([-\d.]+)px/.exec(el.style.transform);
      const w = parseFloat(el.style.width);
      const h = parseFloat(el.style.height);
      return { x: +m[1], y: +m[2], w, h, rad: parseFloat(el.querySelector('.sm-disc').style.borderRadius) };
    };
    const c = box(rooms[0].id);
    expect(c.w).toBeCloseTo(c.h, 5);
    expect(c.rad).toBeCloseTo(c.w / 2, 0); // 원
    expect(c.w).toBeGreaterThan(0.6 * 340); // 칸 폭의 60 % 넘게 (예전 원은 45 %)
    expect(parseFloat($('smStage').style.height)).toBe(340 + 36);
    const outer = rooms.slice(1).map((r) => box(r.id));
    outer.forEach((o) => {
      expect(o.w).toBeCloseTo(o.h, 5);
      expect(o.rad).toBeCloseTo(o.w / 2, 0); // 원
      // 가운데 원과 닿지 않는다
      const d = Math.hypot(o.x + o.w / 2 - (c.x + c.w / 2), o.y + o.h / 2 - (c.y + c.h / 2));
      expect(d - c.w / 2).toBeGreaterThan(o.w / 2);
    });
    // 도는 선 — 원 둘레 테 (원 + 8px)
    const orbit = $('smOrbit');
    expect(orbit.tagName).toBe('DIV');
    expect(orbit.querySelector('.sm-orbit-spin')).not.toBeNull();
    expect(parseFloat(orbit.style.borderRadius)).toBeCloseTo(c.w / 2 + 8, 0);
    const css = read('segan/make.css');
    expect(css).toMatch(/\.sm-orbit \{[^}]*mask:/);
    // 폰 — 맵 칸은 본문 여백까지
    expect(css).toMatch(/@media \(max-width: 767px\) \{\s*\.sm-stage \{\s*margin: 0 calc\(-1 \* var\(--sg-px, 20px\)\);/);
  });
});

describe('옛 시안', () => {
  test('house.html · house.js(가짜 퓨전 시안)는 지웠다 — 맵은 연출컷 탭(make.html) 안에서만', () => {
    expect(fs.existsSync(path.join(ROOT, 'segan/house.html'))).toBe(false);
    expect(fs.existsSync(path.join(ROOT, 'segan/house.js'))).toBe(false);
    expect(read('segan/sw.js')).not.toMatch(/house\.(html|js|css)/);
    expect(read('segan/sw.js')).toMatch(/house-map\.js/);
  });
});
