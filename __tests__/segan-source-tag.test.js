/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect, beforeAll, __dirname, document, window */
/**
 * 출처 태그 (SeganShell.sourceTag + segan/shell.css .src-tag) — 2026-12-07 대표님 「연출컷 상담 / 영업 제작 의뢰 색 구분」.
 *
 *   값      서버(workflow-api project-source.js)의 'render'(연출컷 상담) · 'sales'(영업 의뢰). 없으면 응답에 source 칸 자체가 없다
 *   그리기  한 곳(SeganShell.sourceTag) — 프로젝트 목록 줄 · 「새로 생긴 일」 소식 · 알림함이 같이 쓴다.
 *           값이 없거나 모르는 값이면 아무것도 그리지 않는다
 *   모양    글자는 늘 잉크색(황갈 글자는 대비가 모자란다), 색은 테두리 + 왼쪽 띠 — 황갈 --v5-tan · 파랑 --cal-sales.
 *           색만으로 가르지 않는다(이름이 글자다). 각진 모서리 · 그림자 없음. 태그 안에서 줄이 꺾이지 않는다
 *   세 곳의 그림은 그 화면의 시험에 있다 (segan-partner-projects · segan-inbox · segan-notifications)
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const CSS = read('segan/shell.css').replace(/\r\n/g, '\n');
/** 스타일 한 묶음의 안쪽 글 — 줄 머리의 선택자와 똑같은 것 */
const rule = (selector) => {
  const at = CSS.indexOf('\n' + selector + ' {\n');
  if (at < 0) return null;
  return CSS.slice(at, CSS.indexOf('\n}', at));
};
/** 토큰 값 (#rrggbb) */
const token = (name) => new RegExp(name + ':\\s*(#[0-9a-f]{6})').exec(CSS)[1];
/** WCAG 대비 */
const contrast = (a, b) => {
  const lum = (hex) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

let Shell;
beforeAll(() => {
  document.body.innerHTML = '<div data-segan-shell="header"></div><main id="main"></main>';
  delete window.SeganShell;
  (0, eval)(read('segan/shell.js'));
  Shell = window.SeganShell;
});

describe('SeganShell.sourceTag', () => {
  test('연출컷 상담 · 영업 의뢰 — 이름은 보이는 글자 (화면 읽기도 그대로 읽는다)', () => {
    expect(Shell.SOURCE_LABEL).toEqual({ render: '연출컷 상담', sales: '영업 의뢰', direct: '직접 추가' });
    // 직접 추가 — 팩토리가 전화 · 방문 · 소개로 받아 적은 상담 (2026-12-08)
    expect(Shell.sourceTag('direct')).toBe('<span class="src-tag src-tag--direct" data-source="direct">직접 추가</span>');
    expect(Shell.sourceTag('render')).toBe(
      '<span class="src-tag src-tag--render" data-source="render">연출컷 상담</span>'
    );
    expect(Shell.sourceTag('sales')).toBe(
      '<span class="src-tag src-tag--sales" data-source="sales">영업 의뢰</span>'
    );
    const box = document.createElement('div');
    box.innerHTML = Shell.sourceTag('render') + Shell.sourceTag('sales');
    const tags = [...box.children];
    expect(tags.map((t) => t.textContent)).toEqual(['연출컷 상담', '영업 의뢰']);
    // 가리지 않는다 — aria-hidden 이 없고, 이름을 다른 글로 덮는 aria-label 도 없다
    for (const t of tags) {
      expect(t.hasAttribute('aria-hidden')).toBe(false);
      expect(t.hasAttribute('aria-label')).toBe(false);
    }
  });

  test.each([
    ['값 없음', undefined],
    ['null', null],
    ['빈 글자', ''],
    ['모르는 값', 'phone'],
    ['대문자', 'RENDER'],
    ['객체의 타고난 이름', 'constructor'],
    ['객체의 타고난 이름 2', 'toString'],
    ['글자가 아닌 것', 1],
    ['글자가 아닌 것 2', { toString: () => 'render' }],
    ['태그를 품은 글', 'render"><b>x</b>'],
  ])('%s → 아무것도 그리지 않는다', (_n, value) => {
    expect(Shell.sourceTag(value)).toBe('');
  });

  test('서버의 출처 값과 같다 (workflow-api project-source.js PROJECT_SOURCES)', () => {
    const server = read('workers/workflow-api/src/project-source.js');
    const list = /PROJECT_SOURCES = Object\.freeze\(\[([^\]]*)\]\)/.exec(server)[1];
    expect([...list.matchAll(/'(\w+)'/g)].map((m) => m[1])).toEqual(Object.keys(Shell.SOURCE_LABEL));
  });
});

describe('모양 (segan/shell.css)', () => {
  test('글자는 잉크색, 색은 테두리 + 왼쪽 띠 — 연출컷 상담 = 황갈(--v5-tan), 영업 의뢰 = 파랑(--cal-sales)', () => {
    const base = rule('.src-tag');
    expect(base).toContain('color: var(--v5-ink);');
    expect(base).toContain('border: 1px solid');
    expect(base).toContain('border-left-width: 3px;');
    expect(base).toContain('white-space: nowrap;'); // 태그 안에서 줄이 꺾이지 않는다
    expect(base).toContain('flex: none;'); // 옆 글에 밀려 찌그러지지 않는다
    // v5 재질 — 각진 모서리 · 그림자 없음, 글자색을 갈래마다 바꾸지 않는다
    const render = rule('.src-tag--render');
    const sales = rule('.src-tag--sales');
    for (const r of [base, render, sales]) expect(r).not.toMatch(/border-radius|box-shadow/);
    expect(render.trim().split('\n').slice(1).map((l) => l.trim())).toEqual([
      'border-color: var(--v5-tan);',
    ]);
    expect(sales.trim().split('\n').slice(1).map((l) => l.trim())).toEqual([
      'border-color: var(--cal-sales);',
    ]);
  });

  test('대비 — 잉크 글자는 본문 기준(4.5:1)을 넘고, 띠 색은 흰 바탕 · 앱 바탕에서 3:1 을 넘는다. 황갈 글자는 모자라 쓰지 않는다', () => {
    const ink = token('--v5-ink');
    const tan = token('--v5-tan');
    const blue = token('--cal-sales');
    for (const bg of [token('--v5-paper'), token('--v5-invert'), token('--v5-work')]) {
      expect(contrast(ink, bg)).toBeGreaterThan(4.5);
      expect(contrast(tan, bg)).toBeGreaterThan(3);
      expect(contrast(blue, bg)).toBeGreaterThan(3);
    }
    expect(contrast(tan, token('--v5-paper'))).toBeLessThan(4.5);
    // 두 띠 색은 서로 다른 색이다 (같은 값으로 바뀌면 색 구분이 사라진다)
    expect(tan).not.toBe(blue);
  });

  test('종류 색 다섯은 :root 에 한 번만 — 업무 달력(.cal)은 그 값을 그대로 쓴다 (달력 모습 그대로)', () => {
    expect(CSS.split('--cal-sales:').length - 1).toBe(1);
    const root = CSS.slice(CSS.indexOf(':root {'), CSS.indexOf('\n}', CSS.indexOf(':root {')));
    expect(root).toContain('--cal-sales: #2f6fb0;');
    const cal = rule('.cal');
    expect(cal).not.toContain('--cal-sales:');
    // 나머지 넷도 :root 로 옮겼다 (2026-12-08 — 프로젝트 관리의 작은 색 책갈피가 같이 쓴다). 달력이 다시 적지 않는다
    for (const name of ['--cal-design', '--cal-make', '--cal-install', '--cal-as']) {
      expect(CSS.split(name + ':').length - 1).toBe(1);
      expect(root).toContain(name + ':');
      expect(cal).not.toContain(name + ':');
    }
    // 달력이 쓰는 곳은 그대로
    expect(CSS).toContain('background: var(--cal-sales);');
  });

  test('세 곳의 자리 — 프로젝트 줄은 이름 아래 한 줄, 알림함은 제목이 길면 다음 줄로', () => {
    expect(rule('.me-c-main > .src-tag')).toContain('align-self: flex-start;');
    expect(rule('.sg-notes-top:has(.src-tag)')).toContain('flex-wrap: wrap;');
  });
});
