// 설치 지시서 「챙길 것」 (2026-12-04 대표님 「설치 지시서에 챙겨야할 품목 나와야함」 → 질문 페이지 답)
//   모듈 · 마감재 · 설비 · 철물 · 부자재 / 다리발 · 레일 · 가전 · 인조대리석 상판은 뺀다 / 부자재 = 생산 설정 「설치 때 챙길 것」 이름만
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapshot, materials, hardware } from './fixtures/work-order-v2.js';
import { renderInstallationOrder, packRowsOf } from '../src/templates/installation-order.js';
import { mergeSettings, sanitizeSettings, installOf } from '../src/production/service.js';
import { DEFAULT_INSTALL } from '../src/production/standards.js';

const docOf = (rp = {}) => ({ id: 'doc1', doc_type: 'installation_order', doc_no: 'IN-1', rev: 1, created_at: '2026-12-04T01:00:00Z', render_payload: rp });

function snap() {
  const mats = [
    ...materials(),
    { partId: '0-ep-top', slot: 'top', moduleKey: '0-ep', module: '줄 부재', part: '상판', material: '인조대리석', thickness: 12, w: 2400, h: 600, qty: 1, note: '' },
    { partId: '0-ep-ep', moduleKey: '0-ep', module: '줄 부재', part: 'EP', material: 'PET', thickness: 18, w: 580, h: 720, qty: 1, note: '' },
    { partId: 'bar-kick-1', moduleKey: '0-ep', module: '줄 부재', part: '걸레받이', material: 'MDF', thickness: 18, w: 100, h: 2420, qty: 2, note: '',
      siteBar: { kind: 'kick', barLen: 2420, kerf: 4, pieces: [], layout: [[1200, 1000], [900]], over: [] } },
  ];
  const s = snapshot({ bom_payload: { materials: mats } });
  s.design_payload.items[0].specs = { ...(s.design_payload.items[0].specs || {}), fixtureParts: [{ slot: 'sink', name: '백조 싱크볼 SQ850', vendor: '백조' }] };
  s.design_payload.appliances = [{ kind: 'dishwasher', label: '식기세척기', qty: 1, brand: 'LG', name: 'DUE6BG', w: 600, h: 850 }];
  return s;
}

test('챙길 것 — 모듈 · 마감재 · 설비 · 철물로 나누고 다리발 · 레일 · 인조대리석 상판은 뺀다', () => {
  const { groups, consumables } = packRowsOf(snap(), ['실리콘', '피스']);
  const by = Object.fromEntries(groups);
  assert.deepEqual(groups.map(([g]) => g), ['모듈', '마감재', '설비', '철물']);
  assert.ok(by['모듈'].length >= 1 && by['모듈'].every((r) => /개$/.test(r.qty)));
  assert.deepEqual(by['마감재'].map((r) => r.kind), ['EP', '걸레받이'], '인조대리석 상판 뺌');
  assert.equal(by['마감재'][1].qty, '2본');
  assert.deepEqual(by['설비'].map((r) => [r.kind, r.text]), [['싱크볼', '백조 싱크볼 SQ850']]);
  // 경첩 둘(같은 이름 · 규격)은 한 줄로 합침, 레일 · 다리는 뺌
  assert.deepEqual(by['철물'].map((r) => [r.kind, r.qty]), [['경첩', '12 개']]);
  assert.ok(hardware().some((h) => h.category === '레일') && hardware().some((h) => h.category === '다리'));
  assert.deepEqual(consumables, ['실리콘', '피스']);
});

test('표지 — pack 이 있는 문서만 「챙길 것」, 가전은 표에 없고 부자재는 이름만', () => {
  const html = renderInstallationOrder(docOf({ pack: 1, install_consumables: ['실리콘', '우라칩'] }), snap(), { toolbar: false });
  const pack = html.slice(html.indexOf('챙길 것'), html.indexOf('</table>', html.indexOf('챙길 것')));
  assert.ok(pack.includes('부자재') && pack.includes('☐ 실리콘') && pack.includes('☐ 우라칩'));
  assert.ok(!pack.includes('DUE6BG'), '가전 뺌');
  assert.ok(!pack.includes('인조대리석'));
  const old = renderInstallationOrder(docOf({}), snap(), { toolbar: false });
  assert.ok(!old.includes('챙길 것'), '옛 문서는 그대로');
});

test('생산 설정 — 설치 때 챙길 것 기본 목록 · 저장 검사', () => {
  assert.deepEqual(mergeSettings(null).install.consumables, [...DEFAULT_INSTALL.consumables]);
  assert.deepEqual(installOf({ consumables: [] }).consumables, [], '비운 목록은 비운 그대로');
  assert.deepEqual(sanitizeSettings({ install: { consumables: [' 실리콘 ', '실리콘', '', '피스'] } }).install.consumables, ['실리콘', '피스']);
  assert.throws(() => sanitizeSettings({ install: { consumables: 'x' } }));
  assert.throws(() => sanitizeSettings({ install: { other: 1 } }));
  assert.throws(() => sanitizeSettings({ install: { consumables: ['가'.repeat(41)] } }));
});

test('상판 — PT 는 챙길 것 그대로(비고 없음), 세라믹 · 엔지니어드 스톤은 「상판 업체」, 인조대리석은 뺀다', () => {
  const top = (material) => ({ slot: 'top', moduleKey: '0-ep', module: '줄 부재', part: '상판', material, thickness: 30, w: 2400, h: 600, qty: 1 });
  const s = snapshot({ bom_payload: { materials: [top('PT'), top('세라믹'), top('엔지니어드 스톤'), top('인조대리석')] } });
  const fin = Object.fromEntries(packRowsOf(s, []).groups)['마감재'];
  assert.deepEqual(fin.map((r) => [r.text.split(' ')[0], r.note]), [['PT', ''], ['세라믹', '상판 업체'], ['엔지니어드', '상판 업체']]);
});

// 2026-12-09 대표님 「시공지시서에 표 안에 내용 정렬」 — 머리글 가운데 · 짧은 값 가운데 · 칸 너비는 표마다
test('표 맞춤 — 설치 지시서 표는 칸 너비를 정하고 짧은 값은 가운데 (옛 틀 · 새 틀 모두)', () => {
  for (const rp of [{ pack: 1 }, { pack: 1, sheet_layout: 2 }]) {
    const html = renderInstallationOrder(docOf(rp), snap(), { toolbar: false });
    assert.ok(html.includes('th { text-align: center; vertical-align: middle; }') && html.includes('td.c { text-align: center;'));
    const pack = html.slice(html.indexOf('<table class="pack">'), html.indexOf('</table>', html.indexOf('<table class="pack">')));
    assert.ok(pack.includes('<colgroup><col style="width:6%"><col style="width:16%"><col style="width:48%"><col style="width:12%"><col style="width:18%"></colgroup>'), '체크 칸은 좁게 · 내용 칸은 넓게');
    assert.match(pack, /<td class="pack-box">☐<\/td><td class="c">EP<\/td><td>PET 18T 580 × 720<\/td><td class="c">1<\/td><td><\/td>/);
    const mods = html.slice(html.indexOf('<h2>설치 모듈 명세</h2>'));
    assert.match(mods, /<colgroup>(<col style="width:\d+%">){7}<\/colgroup>/);
    assert.match(mods, /<td class="c">1<\/td><td class="c">[^<]+<\/td><td>[^<]+<\/td><td class="c nowrap">[\d,]+ × [\d,]+ × [\d,]+<\/td><td class="c">\d+<\/td>/);
    const sum = (m) => m[0].match(/width:(\d+)%/g).reduce((a, x) => a + Number(x.match(/\d+/)[0]), 0);
    for (const m of html.matchAll(/<colgroup>.*?<\/colgroup>/g)) assert.equal(sum(m), 100, '칸 너비 합 100');
  }
});
