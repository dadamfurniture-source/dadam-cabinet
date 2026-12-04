/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect, __dirname, document, window, sessionStorage, beforeEach, afterEach, jest */
/**
 * 공간 맵 (시안) — segan/house.html · house.js · house-data.js
 *
 * 대표님 계획서 「세간AI 연출컷 계획」 2. 공간 맵 화면 (가짜 자료):
 *   다각형 꼭지점마다 공간 하나 · 공간 수 = 꼭지점 수 · 기본 여섯 · 더하기 · 지우기 · 상태 빈칸 → 진행중 → 완료(글로도) ·
 *   사진 두 장 → 퓨전(가짜) → 1 · 2 · 3안 → 고르면 완료 · 꼭지점 썸네일 · 다 차면 집 전체 보기.
 * 시안이라 지키는 것: 서버를 부르지 않는다 · 메뉴 · 탭 · 홈 어디에도 길이 없다 · 검색에서 숨긴다.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const HTML = read('segan/house.html');
const BODY = HTML.split('<body')[1].split('>').slice(1).join('>').split('</body>')[0];

const $ = (id) => document.getElementById(id);
const nodes = () => [...document.querySelectorAll('#hmNodes .hm-node')];
const fakeFile = () => new window.File(['x'], 'room.jpg', { type: 'image/jpeg' });

function boot() {
  document.body.innerHTML = BODY;
  delete window.SeganHouse;
  delete window.SeganHouseData;
  window.URL.createObjectURL = jest.fn(() => 'blob:fake/' + Math.random());
  (0, eval)(read('segan/house-data.js'));
  (0, eval)(read('segan/house.js'));
  return window.SeganHouse;
}

function choose(role) {
  const input = document.querySelector(`#hmEdit input[data-photo="${role}"]`);
  Object.defineProperty(input, 'files', { value: [fakeFile()], configurable: true });
  input.dispatchEvent(new window.Event('change', { bubbles: true }));
}

beforeEach(() => {
  sessionStorage.clear();
  jest.useRealTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

describe('맵', () => {
  test('기본 여섯 — 주방 · 드레스룸 · 큰방 · 작은방 · 서재 · 현관, 꼭지점 수 = 공간 수, 모두 빈칸', () => {
    boot();
    expect(nodes().map((n) => n.querySelector('.hm-name').textContent)).toEqual([
      '주방',
      '드레스룸',
      '큰방',
      '작은방',
      '서재',
      '현관',
    ]);
    expect($('hmMap').getAttribute('data-sides')).toBe('6');
    expect(document.querySelector('.hm-outline').getAttribute('points').split(' ')).toHaveLength(6);
    // 상태는 색만이 아니라 글로도
    expect(nodes().map((n) => n.querySelector('.hm-state').textContent)).toEqual(
      Array(6).fill('빈칸')
    );
    expect(nodes()[0].getAttribute('aria-label')).toBe('주방 · 빈칸');
    expect($('hmCount').textContent).toBe('공간 6개 · 완료 0 · 진행중 0 · 빈칸 6');
  });

  test('다각형 꼭지점 — 3 = 삼각형 … 10 = 십각형, 첫 꼭지점이 위 가운데', () => {
    const H = boot();
    for (let n = 3; n <= 10; n++) {
      const pts = H.polygonPoints(n);
      expect(pts).toHaveLength(n);
      expect(pts[0]).toEqual({ x: 50, y: 12 });
      // 모두 가운데에서 같은 거리
      for (const p of pts) expect(Math.round(Math.hypot(p.x - 50, p.y - 50))).toBe(38);
    }
    // 2026-12-04 대표님 「1 ~ 10」 — 1개 = 점(위 가운데), 2개 = 좌우 한 줄
    expect(H.polygonPoints(1)).toEqual([{ x: 50, y: 12 }]);
    expect(H.polygonPoints(2)).toEqual([
      { x: 12, y: 50 },
      { x: 88, y: 50 },
    ]);
  });

  test('더하기 — 열한 가지 공간에서, 같은 종류는 「작은방 2」, 열 개까지', () => {
    boot();
    expect([...$('hmAddKind').options].map((o) => o.textContent)).toEqual([
      '주방',
      '거실',
      '큰방',
      '작은방',
      '아이방',
      '드레스룸',
      '서재',
      '사무실',
      '세탁실',
      '현관',
      '기타',
    ]);
    $('hmAddKind').value = 'bedroom_small';
    $('hmAdd').click();
    expect(
      nodes()
        .map((n) => n.querySelector('.hm-name').textContent)
        .at(-1)
    ).toBe('작은방 2');
    expect(document.querySelector('.hm-outline').getAttribute('points').split(' ')).toHaveLength(7);
    // 더한 공간이 가운데로 온다
    expect($('hmCenter').textContent).toBe('작은방 2');
    for (const k of ['living', 'kids', 'laundry']) {
      $('hmAddKind').value = k;
      $('hmAdd').click();
    }
    expect(nodes()).toHaveLength(10);
    expect($('hmAdd').disabled).toBe(true);
    expect($('hmAddNote').textContent).toBe('공간은 10개까지입니다.');
  });

  test('지우기 — 화면 안에서 한 번 더 묻고(그림은 내 연출컷에 남는다), 하나까지 지울 수 있다', () => {
    const H = boot();
    nodes()[5].click(); // 현관
    expect($('hmCenter').textContent).toBe('현관');
    $('hmRemove').click();
    expect($('hmEdit').textContent).toContain(
      '현관을(를) 맵에서 지울까요? 만든 그림은 「내 연출컷」에 그대로 남습니다.'
    );
    $('hmRemoveNo').click();
    expect(nodes()).toHaveLength(6);
    $('hmRemove').click();
    $('hmRemoveYes').click();
    expect(nodes()).toHaveLength(5);
    expect($('hmEdit').hidden).toBe(true);
    // 하나까지 지우고 나면 더는 못 지운다 (주방 하나만 해도 된다)
    for (let i = 0; i < 4; i++) expect(H.remove(H.state.rooms[1].id)).toBe(true);
    expect(nodes()).toHaveLength(1);
    expect(document.querySelector('.hm-outline').getAttribute('points')).toBe('50,12');
    expect(H.remove(H.state.rooms[0].id)).toBe(false);
    nodes()[0].click();
    expect($('hmRemove').disabled).toBe(true);
    expect($('hmEdit').textContent).toContain('공간은 1개보다 적게 둘 수 없습니다.');
  });

  test('이름 고치기 — 「작은방 2」 → 「아들 방」, 품목 후보는 원래 종류(작은방)를 따른다', () => {
    const H = boot();
    $('hmAddKind').value = 'bedroom_small';
    $('hmAdd').click();
    expect($('hmName').value).toBe('작은방 2');
    $('hmName').value = '  아들   방 ';
    $('hmRename').click();
    expect(nodes().at(-1).querySelector('.hm-name').textContent).toBe('아들 방');
    expect($('hmCenter').textContent).toBe('아들 방');
    expect($('hmEdit').textContent).toContain('종류: 작은방');
    expect($('hmEdit').textContent).toContain(
      '그릴 품목 후보 (잠정): 붙박이장 · 헤드보드장 · 화장대'
    );
    // 빈 이름은 받지 않는다 · 길이는 20자까지
    expect(H.rename(H.state.sel, '   ')).toBe(false);
    expect(H.rename(H.state.sel, '가'.repeat(30))).toBe(true);
    expect(H.state.rooms.at(-1).name).toBe('가'.repeat(20));
  });
});

describe('공간 하나 — 사진 두 장 → 퓨전 → 고르기', () => {
  test('사진을 넣으면 진행중, 두 장이 다 있어야 퓨전 — 견본 세 장 → 하나 고르면 완료 · 꼭지점 썸네일', async () => {
    const H = boot();
    H.FUSE_MS = 0;
    nodes()[0].click();
    expect($('hmEdit').hidden).toBe(false);
    expect($('hmEdit').textContent).toContain(
      '그릴 품목 후보 (잠정): 싱크대 · 아일랜드 · 냉장고장'
    );
    expect($('hmFuse').disabled).toBe(true);
    choose('site');
    expect(nodes()[0].querySelector('.hm-state').textContent).toBe('진행중');
    expect($('hmFuse').disabled).toBe(true);
    choose('ref');
    expect($('hmFuse').disabled).toBe(false);
    const run = H.fuse(H.state.sel);
    expect($('hmFuse').disabled).toBe(true); // 만드는 동안 잠긴다
    expect($('hmFuse').textContent).toBe('만드는 중…');
    await run;
    const opts = [...document.querySelectorAll('.hm-variant')];
    expect(opts.map((b) => b.textContent)).toEqual(['1안', '2안 · 색 바꿈', '3안 · 색 바꿈']);
    // 다시 누르면 1회 값 (2026-12-04 대표님) — 시안이라 크레딧은 쓰지 않는다
    expect($('hmFuse').textContent).toBe('퓨전 다시');
    expect($('hmEdit').textContent).toContain('퓨전 다시는 누를 때마다 연출컷 1회 값이 듭니다.');
    expect(nodes()[0].querySelector('.hm-state').textContent).toBe('진행중');
    opts[1].click();
    expect(nodes()[0].querySelector('.hm-state').textContent).toBe('완료');
    expect(nodes()[0].getAttribute('aria-label')).toBe('주방 · 완료');
    expect(nodes()[0].querySelector('img.hm-thumb').getAttribute('src')).toMatch(
      /^data:image\/svg\+xml/
    );
    expect(document.querySelector('.hm-variant.is-on').textContent).toBe('2안 · 색 바꿈 · 고름');
  });

  test('견본 그림에 손잡이를 그리지 않는다 (문은 매립형 평문)', () => {
    const src = read('segan/house.js');
    expect(src).not.toMatch(/handle|knob|손잡이를 그린/i);
  });

  test('공간마다 그릴 품목 후보 = 퓨전 관문의 잠정 표 (GATE_SPACES) — 같은 것 · 같은 차례', () => {
    boot();
    const gate = read('workers/generate-api/src/fusion-gate.js');
    const block = gate.split('export const GATE_SPACES = Object.freeze({')[1].split('});')[0];
    const rows = [
      ...block.matchAll(/(\w+): \{ label: '([^']+)', categories: \[([^\]]*)\] \}/g),
    ].map((m) => [m[1], m[2], m[3] ? m[3].split(',').map((s) => s.trim().replace(/'/g, '')) : []]);
    expect(rows).toHaveLength(11);
    const D = window.SeganHouseData;
    expect(D.ORDER.map((k) => [k, D.SPACES[k].label, D.SPACES[k].categories])).toEqual(rows);
    // 품목 이름은 연출컷 화면과 같은 글
    const make = read('segan/make.js');
    for (const [k, label] of Object.entries(D.CATEGORY_LABELS))
      expect(make).toContain(`{ key: '${k}', label: '${label}' }`);
  });
});

describe('집 전체 보기', () => {
  test('한 공간이라도 완료되면 열린다 — 끝나지 않은 공간은 빈칸', async () => {
    const H = boot();
    H.FUSE_MS = 0;
    expect($('hmBoardBtn').disabled).toBe(true);
    expect($('hmBoardNote').textContent).toBe('한 공간이라도 완료하면 집 전체를 볼 수 있습니다.');
    const first = H.state.rooms[0];
    H.select(first.id);
    H.setPhoto(first.id, 'site', 'blob:a');
    H.setPhoto(first.id, 'ref', 'blob:b');
    await H.fuse(first.id);
    H.pick(first.id, 1);
    expect($('hmBoardBtn').disabled).toBe(false);
    expect($('hmBoardNote').textContent).toBe('끝나지 않은 공간은 빈칸으로 보입니다.');
    $('hmBoardBtn').click();
    expect($('hmBoard').hidden).toBe(false);
    expect([...document.querySelectorAll('.hm-tile figcaption')].map((f) => f.textContent)).toEqual(
      [
        '주방 · 2안 · 색 바꿈',
        '드레스룸 · 빈칸',
        '큰방 · 빈칸',
        '작은방 · 빈칸',
        '서재 · 빈칸',
        '현관 · 빈칸',
      ]
    );
    expect(document.querySelectorAll('.hm-tile img')).toHaveLength(1);
    expect(document.querySelectorAll('.hm-tile--empty .hm-tile-empty')).toHaveLength(5);
  });

  test('모든 공간이 완료되면 — 무드보드 · 실측 요청 · 제작 주문은 「시안입니다」', async () => {
    const H = boot();
    H.FUSE_MS = 0;
    for (const r of [...H.state.rooms]) {
      H.select(r.id);
      H.setPhoto(r.id, 'site', 'blob:a');
      H.setPhoto(r.id, 'ref', 'blob:b');
      await H.fuse(r.id);
      H.pick(r.id, 0);
    }
    expect($('hmBoardBtn').disabled).toBe(false);
    expect($('hmBoardNote').textContent).toBe('모든 공간이 찼습니다.');
    $('hmBoardBtn').click();
    expect($('hmBoard').hidden).toBe(false);
    expect([...document.querySelectorAll('.hm-tile figcaption')].map((f) => f.textContent)).toEqual(
      ['주방 · 1안', '드레스룸 · 1안', '큰방 · 1안', '작은방 · 1안', '서재 · 1안', '현관 · 1안']
    );
    $('hmMeasure').click();
    expect($('hmBoardMsg').textContent).toBe('시안입니다 — 실측 요청은 아직 보내지 않습니다.');
    $('hmOrder').click();
    expect($('hmBoardMsg').textContent).toBe('시안입니다 — 제작 주문은 아직 보내지 않습니다.');
  });

  test('이 탭에 남는다 — 다시 열어도 공간 · 상태가 그대로, 「처음으로」는 기본 여섯으로', async () => {
    let H = boot();
    H.FUSE_MS = 0;
    H.add('kids');
    const id = H.state.sel;
    H.setPhoto(id, 'site', 'blob:a');
    H.setPhoto(id, 'ref', 'blob:b');
    await H.fuse(id);
    H.pick(id, 2);
    H = boot();
    expect(
      nodes()
        .map((n) => n.querySelector('.hm-name').textContent)
        .at(-1)
    ).toBe('아이방');
    expect(nodes().at(-1).querySelector('.hm-state').textContent).toBe('완료');
    $('hmReset').click();
    expect(nodes()).toHaveLength(6);
    expect(nodes().every((n) => n.querySelector('.hm-state').textContent === '빈칸')).toBe(true);
  });
});

describe('시안이라 지키는 것', () => {
  test('서버를 부르지 않는다 — fetch · supabase 쓰기 · 외부 주소가 없다', () => {
    for (const f of ['segan/house.js', 'segan/house-data.js']) {
      // 견본 그림의 SVG 이름 공간(www.w3.org)은 주소가 아니다
      const src = read(f).split('http://www.w3.org/2000/svg').join('');
      expect([f, /fetch\(|XMLHttpRequest|\.from\(|\.rpc\(|https?:\/\//.test(src)]).toEqual([
        f,
        false,
      ]);
    }
  });

  test('검색에서 숨기고, 메뉴 · 탭 · 홈 · 다른 화면 어디에도 이 화면으로 가는 길이 없다', () => {
    expect(HTML).toContain('<meta name="robots" content="noindex,nofollow" />');
    const walk = (dir) =>
      fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
        const rel = `${dir}/${e.name}`;
        if (e.isDirectory())
          return ['node_modules', '.git', 'icons', 'og', 'magazine'].includes(e.name)
            ? []
            : walk(rel);
        return /\.(html|js|txt|xml|webmanifest)$/.test(e.name) ? [rel] : [];
      });
    // sw.js 는 미리 담는 목록이지 고객이 누르는 길이 아니다 (segan-sw.test.js — 모든 앱 화면을 담는다)
    const own = ['segan/house.html', 'segan/house.js', 'segan/house-data.js', 'segan/sw.js'];
    const offenders = [
      ...walk('segan'),
      ...walk('js'),
      'segan/../_redirects',
      'robots.txt',
      'sitemap.xml',
    ]
      .filter((f) => fs.existsSync(path.join(ROOT, f)) && !own.includes(f))
      .filter((f) => /house\.html|segan\/house\b|['"(]house['")]/.test(read(f)));
    expect(offenders).toEqual([]);
  });
});
