/**
 * 실측 사진 위 선 (segan/measure-marks.js) — 2026-12-08 대표님 「사진 위에 선을 긋고 선마다 종류 · 치수,
 * 선은 그룹(벽 A · B …)으로, 사진 한 장에 A · B 함께, 숫자 칸은 없앤다」.
 *
 * 고정하는 것
 *   1) 값 — 읽은 선 → 적는 값(예전 숫자는 「치수만」 줄로) · 셈(벽 = 그룹마다 마지막 치수, 철거 = 종류마다 합 — 서버와 같다) · 보낼 본문
 *   2) 지운 사진의 선은 「치수만」 줄로 (치수는 남긴다)
 *   3) 적는 칸 — 카메라 · 앨범 · 사진 고르기 · 그룹 · 선 · 줄 · 셈한 값 · 철거. 누르는 칸 44px (모양은 shell.css)
 *   4) 긋기 — 끌면 선 하나 (가로 = 벽 길이 · 세로 = 천장 높이), 짧은 끌기는 선이 아니다
 * 한 건 창에 잇는 것은 __tests__/segan-project-sheet.test.js 가 본다. 시험 데이터는 모두 가짜다.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const F1 = 'f0000000-0000-4000-8000-000000000001';
const F2 = 'f0000000-0000-4000-8000-000000000002';
const PHOTOS = () => [
  { id: F1, url: 'https://files.example/1.jpg' },
  { id: F2, url: 'https://files.example/2.jpg' },
];
const on = (file, group, kind, mm, a = [0.1, 0.2], b = [0.6, 0.2]) => ({ file, group, kind, mm, a, b });
const bare = (group, kind, mm) => ({ file: null, group, kind, mm, a: null, b: null });

let MM;
beforeEach(() => {
  document.body.innerHTML = '';
  delete window.SeganMeasureMarks;
  (0, eval)(read('segan/measure-marks.js'));
  MM = window.SeganMeasureMarks;
});

const host = (st, photos = PHOTOS(), o = { canAdd: true }) => {
  const el = document.createElement('div');
  el.innerHTML = MM.editHtml(st, photos, o);
  document.body.appendChild(el);
  return el;
};
const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : null);

describe('값', () => {
  test('읽은 선 → 적는 값 — 사진 위 선은 자리와 함께, 자리가 없는 선은 「치수만」 줄, 모르는 종류는 뺀다', () => {
    const d = MM.draftOf(
      [
        { file: F1, lines: [{ group: 0, kind: 'length', mm: 2400, a: [0.1, 0.2], b: [0.6, 0.2] }, { group: 2, kind: 'ceiling', mm: null, a: [0.1, 0.2], b: [0.1, 0.9] }, { group: 0, kind: 'width', mm: 1 }] },
        { file: null, lines: [{ group: 1, kind: 'depth', mm: 600 }] },
      ],
      { walls: [{ name: 'x', length: 9999 }], demolition: { state: 'none' } }
    );
    expect(d).toEqual({
      file: '',
      cur: 0,
      groups: 3,
      lines: [on(F1, 0, 'length', '2400'), on(F1, 2, 'ceiling', '', [0.1, 0.2], [0.1, 0.9]), bare(1, 'depth', '600')],
      state: 'none',
      note: '',
    });
  });

  test('선이 없는데 예전 숫자가 있으면 「치수만」 줄로 옮겨 온다 — 저장해도 사라지지 않는다', () => {
    const d = MM.draftOf([], {
      walls: [
        { name: '주방', length: 3200, ceiling: 2400, depth: null },
        { name: null, length: 1800, ceiling: null, depth: 600 },
      ],
      demolition: { state: 'yes', lower_mm: 3000, upper_mm: 2400, note: '타일' },
    });
    expect(d.lines).toEqual([
      bare(0, 'length', '3200'),
      bare(0, 'ceiling', '2400'),
      bare(1, 'length', '1800'),
      bare(1, 'depth', '600'),
      bare(0, 'demo_upper', '2400'),
      bare(0, 'demo_lower', '3000'),
    ]);
    expect([d.groups, d.state, d.note]).toEqual([2, '', '타일']);
    expect(MM.bodyOf(d)).toEqual({
      marks: [{ file: null, lines: d.lines.map((l) => ({ group: l.group, kind: l.kind, mm: Number(l.mm) })) }],
      demolition_state: 'yes',
      demolition_note: '타일',
    });
    // 아무것도 없으면 빈 그룹 하나
    expect(MM.draftOf(null, null)).toEqual({ file: '', cur: 0, groups: 1, lines: [], state: '', note: '' });
  });

  test('셈 — 벽은 그룹마다 그 종류의 마지막 치수, 철거는 종류마다 합, 「그 밖」 · 빈 치수는 세지 않는다', () => {
    const d = MM.draftOf(null, null);
    d.lines = [
      on(F1, 0, 'length', '2400'),
      on(F1, 0, 'ceiling', '2285'),
      on(F2, 0, 'length', '2410'),
      on(F1, 1, 'depth', '600'),
      on(F1, 1, 'other', '55'),
      on(F1, 0, 'demo_lower', '2400'),
      on(F2, 1, 'demo_lower', '1800'),
      bare(0, 'demo_tall', ''),
    ];
    expect(MM.summary(d)).toEqual({
      groups: [
        { group: 0, name: '벽 A', length: 2410, ceiling: 2285, depth: 0 },
        { group: 1, name: '벽 B', length: 0, ceiling: 0, depth: 600 },
      ],
      demo: { lower_mm: 4200 },
      demoSum: 4200,
    });
  });

  test('보낼 본문 — 사진마다 묶고 「치수만」 줄은 한 묶음, 묶음은 처음 나온 차례. 철거 선이 없으면 고른 상태(미확정 = null)', () => {
    const d = MM.draftOf(null, null);
    d.lines = [on(F2, 0, 'length', '2400'), bare(0, 'depth', ' 600 '), on(F1, 1, 'length', ''), on(F2, 0, 'ceiling', '2285', [0.1, 0.2], [0.1, 0.9]), bare(1, 'depth', '580')];
    d.note = '선이 없으면 보내지 않는다';
    expect(MM.bodyOf(d)).toEqual({
      marks: [
        { file: F2, lines: [{ group: 0, kind: 'length', mm: 2400, a: [0.1, 0.2], b: [0.6, 0.2] }, { group: 0, kind: 'ceiling', mm: 2285, a: [0.1, 0.2], b: [0.1, 0.9] }] },
        { file: null, lines: [{ group: 0, kind: 'depth', mm: 600 }, { group: 1, kind: 'depth', mm: 580 }] },
        { file: F1, lines: [{ group: 1, kind: 'length', mm: null, a: [0.1, 0.2], b: [0.6, 0.2] }] },
      ],
      demolition_state: null,
    });
    d.state = 'none';
    expect(MM.bodyOf(d).demolition_state).toBe('none');
    d.lines.push(on(F1, 0, 'demo_upper', '1200'));
    expect([MM.bodyOf(d).demolition_state, MM.bodyOf(d).demolition_note]).toEqual(['yes', '선이 없으면 보내지 않는다']);
  });

  // 서버 wallsOfMarks 와 같은 셈 — 받은 차례(묶음 → 줄)의 마지막 치수 (workers/workflow-api/src/company-project-measure.js)
  const serverWalls = (marks) => {
    const by = {};
    marks.forEach((m) =>
      m.lines.forEach((l) => {
        if (!l.mm || !['length', 'ceiling', 'depth'].includes(l.kind)) return;
        by[l.group] = by[l.group] || {};
        by[l.group][l.kind] = l.mm;
      })
    );
    return Object.keys(by)
      .map(Number)
      .sort((a, b) => a - b)
      .map((g) => ({ group: g, length: by[g].length || 0, ceiling: by[g].ceiling || 0, depth: by[g].depth || 0 }));
  };
  const shown = (d) => MM.summary(d).groups.map((g) => ({ group: g.group, length: g.length, ceiling: g.ceiling, depth: g.depth }));

  test('보이는 값 = 저장되는 값 — 예전 숫자(벽 A 3000)가 있는 프로젝트에서 사진 선으로 3200 을 적으면 3200 (2026-12-09 — 요약은 3,200 인데 3000 이 저장됐다)', () => {
    const d = MM.draftOf([], { walls: [{ name: '주방', length: 3000, ceiling: 2400, depth: null }], demolition: null });
    expect(d.lines).toEqual([bare(0, 'length', '3000'), bare(0, 'ceiling', '2400')]);
    d.lines.push(on(F1, 0, 'length', '3200'));
    expect(MM.summary(d).groups).toEqual([{ group: 0, name: '벽 A', length: 3200, ceiling: 2400, depth: 0 }]);
    const body = MM.bodyOf(d);
    // 「치수만」 묶음이 먼저 나왔으니 먼저 보낸다 — 서버가 받은 차례의 마지막(사진 선 3200)을 쓴다
    expect(body.marks.map((m) => m.file)).toEqual([null, F1]);
    expect(serverWalls(body.marks)).toEqual([{ group: 0, length: 3200, ceiling: 2400, depth: 0 }]);
    expect(serverWalls(body.marks)).toEqual(shown(d));
    // 저장한 것을 다시 읽어도 (서버는 묶음 차례를 그대로 돌려준다) 같은 값 · 같은 본문
    const again = MM.draftOf(body.marks, null);
    expect(shown(again)).toEqual(shown(d));
    expect(MM.bodyOf(again).marks).toEqual(body.marks);
  });

  test('보이는 값 = 저장되는 값 — 사진 선 뒤에 적은 「치수만」 줄 · 사진을 오가며 그은 선 · 지운 사진의 선도 보내는 차례로 셈한다', () => {
    const d = MM.draftOf(null, null);
    // 사진 선 뒤에 「치수만」 줄 — 뒤에 나온 묶음이 이긴다
    d.lines = [on(F1, 0, 'length', '3200'), bare(0, 'length', '3100')];
    expect(shown(d)).toEqual([{ group: 0, length: 3100, ceiling: 0, depth: 0 }]);
    expect(serverWalls(MM.bodyOf(d).marks)).toEqual(shown(d));
    // 사진 1 → 사진 2 → 다시 사진 1 — 사진 1 묶음이 먼저 간다 (요약도 그 차례 — 적은 차례의 3,200 이 아니다)
    d.lines = [on(F1, 0, 'length', '3000'), on(F2, 0, 'length', '3100'), on(F1, 0, 'length', '3200'), on(F2, 1, 'length', '1800'), on(F1, 1, 'length', '1900')];
    expect(shown(d)).toEqual([
      { group: 0, length: 3100, ceiling: 0, depth: 0 },
      { group: 1, length: 1800, ceiling: 0, depth: 0 },
    ]);
    expect(serverWalls(MM.bodyOf(d).marks)).toEqual(shown(d));
    // 지운 사진의 선은 「치수만」 묶음으로 — 묶음이 바뀌어도 보이는 값과 보내는 값은 같다
    d.lines.push(bare(0, 'length', '2900'));
    MM.sync(d, [PHOTOS()[1]]);
    expect(MM.bodyOf(d).marks.map((m) => m.file)).toEqual([null, F2]);
    expect(serverWalls(MM.bodyOf(d).marks)).toEqual(shown(d));
    expect(shown(d)[0].length).toBe(3100);
  });

  test('지운 사진의 선은 「치수만」 줄로 — 치수는 남는다. 고른 사진이 없으면 첫 사진', () => {
    const d = MM.draftOf(null, null);
    d.lines = [on(F1, 0, 'length', '2400'), on(F2, 0, 'ceiling', '2285')];
    d.file = F1;
    MM.sync(d, [PHOTOS()[1]]);
    expect(d.lines).toEqual([bare(0, 'length', '2400'), on(F2, 0, 'ceiling', '2285')]);
    expect(d.file).toBe(F2);
    MM.sync(d, []);
    expect([d.file, d.lines.every((l) => l.file === null)]).toEqual(['', true]);
  });

  test('서버와 같은 종류 · 그룹 수 — workers/workflow-api/src/company-project-measure.js', () => {
    const server = read('workers/workflow-api/src/company-project-measure.js');
    expect(server).toContain("export const MEASURE_WALLS_MAX = 12;");
    expect(MM.GROUPS_MAX).toBe(12);
    expect(MM.groupName(0) + MM.groupName(11)).toBe('벽 A벽 L');
    expect(Object.keys(MM.KIND_LABEL)).toEqual(MM.KINDS);
  });
});

describe('적는 칸', () => {
  const state = () => {
    const d = MM.draftOf(null, null);
    d.lines = [on(F1, 0, 'length', '2400'), on(F1, 1, 'ceiling', '', [0.1, 0.2], [0.1, 0.9]), on(F2, 0, 'depth', '600'), bare(1, 'length', '1800')];
    d.groups = 2;
    return { draft: d, busy: false, err: '' };
  };

  test('카메라 · 앨범 · 사진 고르기 · 그룹 · 사진 위 선(번호) · 줄 · 사진 없이 적은 치수 · 셈한 값 · 철거', () => {
    const st = state();
    const el = host(st);
    const root = el.querySelector('[data-ps="mm"]');
    expect(root.hasAttribute('data-no-swipe')).toBe(true);
    // 올리기 — 한 건 창의 올리기가 듣는 칸 (실측 단계)
    const files = [...el.querySelectorAll('input[type="file"][data-ps="file"][data-key="measure"]')];
    expect(files.map((f) => [f.parentElement.textContent, f.getAttribute('capture'), f.multiple])).toEqual([
      ['카메라', 'environment', false],
      ['앨범', null, true],
    ]);
    // 사진 — 첫 사진이 골라져 있고, 선 수를 적는다
    const thumbs = [...el.querySelectorAll('[data-act="mk-photo"]')];
    expect(thumbs.map((b) => [b.getAttribute('aria-pressed'), b.getAttribute('aria-label'), text(b)])).toEqual([
      ['true', '실측 사진 1 · 선 2', '2'],
      ['false', '실측 사진 2 · 선 1', '1'],
    ]);
    expect(st.draft.file).toBe(F1);
    // 그룹
    expect([...el.querySelectorAll('.mm-groups button')].map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['벽 A', 'true'],
      ['벽 B', 'false'],
      ['+ 그룹 추가', null],
    ]);
    // 사진 위 — 선 둘 + 긋는 자리, 번호표 둘
    const shot = el.querySelector('[data-mm="shot"]');
    expect(shot.querySelector('img').getAttribute('src')).toBe('https://files.example/1.jpg');
    expect([...shot.querySelectorAll('line')].map((l) => l.getAttribute('data-gc') || 'tmp')).toEqual(['0', '1', 'tmp']);
    expect([...shot.querySelectorAll('.mm-pin')].map((p) => [p.textContent, p.getAttribute('style')])).toEqual([
      ['1', 'left:35.00%;top:20.00%'],
      ['2', 'left:10.00%;top:55.00%'],
    ]);
    // 줄 — 이 사진의 선 둘, 사진 없이 적은 치수 하나. 종류 고르기에 그룹 이름
    const rows = [...el.querySelectorAll('[data-mm="lines"] .mm-ln')];
    expect(rows.map((r) => [r.querySelector('b').textContent, r.querySelector('select').value, r.querySelector('input').value, r.querySelector('select').getAttribute('data-i')])).toEqual([
      ['1', 'length', '2400', '0'],
      ['2', 'ceiling', '', '1'],
    ]);
    expect(rows[1].querySelector('option[selected]').textContent).toBe('벽 B · 천장 높이');
    expect(rows[0].querySelector('[data-act="mk-del"]').getAttribute('aria-label')).toBe('선 1 지우기');
    expect([...el.querySelectorAll('[data-mm="bare"] .mm-ln input')].map((i) => [i.value, i.getAttribute('data-i')])).toEqual([['1800', '3']]);
    // 셈한 값 — 다른 사진의 선도 함께
    expect([...el.querySelectorAll('.mm-sum-list li')].map(text)).toEqual(['벽 A 2,400 × — · 깊이 600', '벽 B 1,800 × —', '철거 철거 선이 없습니다.']);
    // 철거 선이 없다 — 미확정 · 없음 고르기
    expect([...el.querySelectorAll('[data-act="mk-demo"]')].map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['미확정', 'true'],
      ['철거 없음', 'false'],
    ]);
    expect(el.querySelector('[data-mm="note"]')).toBeNull();
  });

  test('사진이 없으면 안내 · 올릴 수 없으면 카메라 · 앨범을 빼고, 오류 · 바쁨을 적는다', () => {
    const st = { draft: MM.draftOf(null, null), busy: true, err: '1번째 벽 길이은(는) 100 ~ 30000 mm 입니다' };
    const el = host(st, [], { canAdd: false });
    expect(el.querySelector('input[type="file"]')).toBeNull();
    expect(text(el)).toContain('사진이 아직 없습니다');
    expect(el.querySelector('[data-mm="shot"]')).toBeNull();
    expect(text(el.querySelector('[role="alert"]'))).toBe(st.err);
    expect(el.querySelector('[data-act="mk-save"]').disabled).toBe(true);
    expect(el.querySelector('[data-act="mk-cancel"]').disabled).toBe(true);
  });

  test('단추 — 사진 · 그룹 고르기 · 그룹 더하기(12개까지) · 줄 지우기 · 치수만 추가 · 철거 고르기', () => {
    const st = state();
    const el = host(st);
    const btn = (sel) => el.querySelector(sel);
    expect(MM.act(st, 'mk-photo', btn('[data-act="mk-photo"][data-id="' + F2 + '"]'))).toBe(true);
    expect(st.draft.file).toBe(F2);
    expect(MM.act(st, 'mk-group', btn('[data-act="mk-group"][data-g="1"]'))).toBe(true);
    expect(st.draft.cur).toBe(1);
    MM.act(st, 'mk-group-add', btn('[data-act="mk-group-add"]'));
    expect([st.draft.groups, st.draft.cur]).toEqual([3, 2]);
    MM.act(st, 'mk-bare', btn('[data-act="mk-bare"]'));
    expect(st.draft.lines[4]).toEqual(bare(2, 'length', ''));
    MM.act(st, 'mk-del', btn('[data-act="mk-del"][data-i="0"]'));
    expect(st.draft.lines.map((l) => l.kind)).toEqual(['ceiling', 'depth', 'length', 'length']);
    MM.act(st, 'mk-demo', btn('[data-act="mk-demo"][data-v="none"]'));
    expect(st.draft.state).toBe('none');
    st.draft.groups = 12;
    expect(MM.act(st, 'mk-group-add', null)).toBe(false);
    expect(MM.act(st, 'mk-nope', null)).toBe(false);
    expect(host(st).querySelector('[data-act="mk-group-add"]')).toBeNull();
  });

  test('글 칸 — 값만 바꾸고 셈한 값만 다시 그린다 (초점을 지킨다). 철거 선이 생기면 다시 그리라고 알린다', () => {
    const st = state();
    const el = host(st);
    const mm = el.querySelector('input[data-mm="mm"][data-i="1"]');
    mm.value = '2285';
    expect(MM.input(st, mm, el)).toBe(false);
    expect(st.draft.lines[1].mm).toBe('2285');
    expect(text(el.querySelector('.mm-sum-list'))).toContain('벽 B 1,800 × 2,285');
    expect(el.querySelector('input[data-mm="mm"][data-i="1"]')).toBe(mm);
    // 종류를 철거로 — 철거 칸의 모양이 바뀐다
    const kind = el.querySelector('select[data-mm="kind"][data-i="0"]');
    kind.value = 'demo_lower';
    expect(MM.input(st, kind, el)).toBe(true);
    expect(st.draft.lines[0].kind).toBe('demo_lower');
    const again = host(st);
    expect(text(again.querySelector('.mm-sum-list'))).toContain('철거 하부장 2,400 → 견적 철거비에 자동');
    expect(again.querySelector('[data-act="mk-demo"]')).toBeNull();
    const note = again.querySelector('input[data-mm="note"]');
    note.value = '상판 포함';
    expect(MM.input(st, note, again)).toBe(false);
    expect(st.draft.note).toBe('상판 포함');
  });

  test('보기 — 선을 그은 사진마다 사진 + 선 + 줄 글. 사진이 없는 묶음 · 「치수만」 줄은 그리지 않는다', () => {
    const html = MM.viewHtml(
      [
        { file: F1, lines: [{ group: 0, kind: 'length', mm: 2400, a: [0.1, 0.2], b: [0.6, 0.2] }, { group: 1, kind: 'demo_lower', mm: null, a: [0.1, 0.7], b: [0.6, 0.7] }] },
        { file: 'f0000000-0000-4000-8000-000000000009', lines: [{ group: 0, kind: 'length', mm: 1, a: [0, 0], b: [1, 1] }] },
        { file: null, lines: [{ group: 0, kind: 'depth', mm: 600 }] },
      ],
      PHOTOS()
    );
    const el = document.createElement('div');
    el.innerHTML = html;
    expect(el.querySelectorAll('figure.mm-fig')).toHaveLength(1);
    expect(el.querySelector('[data-mm="shot"]')).toBeNull();
    expect(el.querySelectorAll('.mm-shot line')).toHaveLength(2);
    expect([...el.querySelectorAll('figcaption li')].map(text)).toEqual(['벽 A · 벽 길이 2,400', '벽 B · 철거 하부장 —']);
    expect(MM.viewHtml([], PHOTOS())).toBe('');
  });

  test('모양(shell.css) — 누르는 칸 44px · 긋는 칸은 화면이 따라 밀리지 않는다 · 선 굵기는 사진 크기와 무관', () => {
    const css = read('segan/shell.css');
    expect(css).toMatch(/\.mm-chip \{[^}]*min-height: 44px;/);
    expect(css).toMatch(/\.mm-ln select,\s*\.mm-ln input \{[^}]*min-height: 44px;[^}]*font-size: 16px;/);
    expect(css).toMatch(/\.mm-x \{[^}]*min-width: 44px;[^}]*min-height: 44px;/);
    expect(css).toMatch(/\.mm-shot\.is-live \{[^}]*touch-action: none;/);
    expect(css).toMatch(/\.mm-svg line \{[^}]*vector-effect: non-scaling-stroke;/);
  });
});

describe('긋기', () => {
  const setup = () => {
    const d = MM.draftOf(null, null);
    const st = { draft: d, busy: false, err: '' };
    const el = host(st);
    const shot = el.querySelector('[data-mm="shot"]');
    shot.getBoundingClientRect = () => ({ left: 10, top: 20, width: 300, height: 200, right: 310, bottom: 220 });
    const done = jest.fn();
    const off = MM.draw(el, () => st, done);
    const fire = (type, x, y, target = shot) =>
      target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y }));
    return { st, el, shot, done, off, fire };
  };

  test('가로로 끌면 「벽 길이」, 세로로 끌면 「천장 높이」 — 지금 그룹 · 지금 사진에, 자리는 0 ~ 1', () => {
    const { st, shot, done, fire } = setup();
    fire('pointerdown', 40, 60);
    fire('pointermove', 200, 62);
    const tmp = shot.querySelector('[data-mm="tmp"]');
    expect([tmp.getAttribute('x1'), tmp.getAttribute('y1'), tmp.getAttribute('x2')]).toEqual(['10.00', '20.00', '63.33']);
    fire('pointerup', 200, 62);
    expect(done).toHaveBeenCalledTimes(1);
    expect(st.draft.lines).toEqual([{ file: F1, group: 0, kind: 'length', mm: '', a: [0.1, 0.2], b: [0.6333, 0.21] }]);
    expect(tmp.hasAttribute('x1')).toBe(false);
    st.draft.cur = 1;
    fire('pointerdown', 40, 30);
    fire('pointermove', 44, 900); // 사진 밖으로 나가도 끝은 사진 안
    fire('pointerup', 44, 900);
    expect(st.draft.lines[1]).toMatchObject({ group: 1, kind: 'ceiling', b: [0.1133, 1] });
  });

  test('짧은 끌기 · 누르기만 · 끊긴 끌기는 선이 아니다. 저장 중 · 사진 밖 · 손잡이를 뗀 뒤에도 긋지 않는다', () => {
    const { st, el, done, off, fire } = setup();
    fire('pointerdown', 40, 60);
    fire('pointerup', 40, 60);
    fire('pointerdown', 40, 60);
    fire('pointermove', 48, 64);
    fire('pointerup', 48, 64);
    fire('pointerdown', 40, 60);
    fire('pointermove', 200, 60);
    fire('pointercancel', 200, 60);
    expect(st.draft.lines).toEqual([]);
    st.busy = true;
    fire('pointerdown', 40, 60);
    fire('pointermove', 200, 60);
    fire('pointerup', 200, 60);
    st.busy = false;
    fire('pointerdown', 40, 60, el.querySelector('.mm-groups'));
    fire('pointermove', 200, 60, el.querySelector('.mm-groups'));
    fire('pointerup', 200, 60, el.querySelector('.mm-groups'));
    off();
    fire('pointerdown', 40, 60);
    fire('pointermove', 200, 60);
    fire('pointerup', 200, 60);
    expect(st.draft.lines).toEqual([]);
    expect(done).not.toHaveBeenCalled();
  });
});
