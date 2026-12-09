/**
 * 제작의뢰서 — 영업 사원(Manager) → 팩토리 제작 의뢰 한 건을 A4 한 장으로 (화면 열람 + 인쇄 겸용).
 * (2026-12-04 대표님 「제작의뢰서 미리보기 만들어서 띄워줘」 → 시안 확인 → 「제작 시작 누른 때로」)
 *
 * 금액은 싣지 않는다. 그리는 값은 모두 production-requests/order.js makeOrderView 가 정한다 — 고객 이름 · 연락처 · 상세 주소를
 * 가리는 것(제작 시작 전)도 거기서 한다. 이 틀은 받은 값만 그린다.
 *
 *   머리     제작의뢰서 · 제목 · 상태 도장 · 문서 번호 · 설계 rev · 미리 받음 / 제작 요청 때
 *   의뢰     의뢰한 곳 · 받는 팩토리 · 희망 시공 완료일 · 계약금 · 현장 · 엘리베이터 · 고객 · 설치일
 *   요청 메모
 *   품목 사양  품목 · 분류 · W × H × D · 도어 마감 · 색상 + 몸통
 *   실측     벽마다 길이 · 천장 · 깊이 + 설계와 차이 (허용 mm)
 *   외관 도면  확인서와 같은 그림 (플래너 입체도, 없으면 정면도 · 아이소)
 *   자재 · 설비 요약  원장 · 철물 · 상판 · 설비 수량
 *   철거     확정 범위 · 현장 사진
 *   확인     의뢰 · 받음 · 제작 시작일
 */

import { esc, num, ymd, ymdhm, tr, thead, documentShell } from './html.js';
import { PRINT_CSS, PRINT_TOOLBAR } from './print-css.js';
import { CATEGORY_NAMES, doorFinishOfItem, exteriorSheet } from './customer-confirmation.js';
import { BOARD_KIND_LABEL, DEMOLITION_PARTS, demolitionMmOf, boardGroupsOf, hardwareLinesOf, bomTopGroups } from '../quote-sheet.js';

const MAKE_CSS = `
.mo-stamp { display:inline-block; margin-top:3pt; padding:1pt 6pt; border:1pt solid #000; font-size:8.5pt; font-weight:700; }
.mo-preview { border:1pt dashed #000; padding:4pt 8pt; margin:0 0 8pt; font-weight:700; font-size:9.5pt; }
.mo-memo { border:0.4pt solid #000; padding:4pt 6pt; min-height:10mm; white-space:pre-wrap; }
.mo-two { display:grid; grid-template-columns:1fr 1fr; gap:6pt; }
.mo-two table { margin:2pt 0 6pt; }
.mo-line { margin:2pt 0 4pt; font-size:10pt; }
.elev-box { border:0.4pt solid #000; padding:4pt; margin:4pt 0; break-inside:avoid; }
.elev-cap { font-size:8.5pt; text-align:center; }
`;

const dash = (v) => (v === null || v === undefined || v === '' ? '-' : v);
const itemsOf = (snap) => (snap && snap.design_payload && Array.isArray(snap.design_payload.items) ? snap.design_payload.items : []);
const itemNameOf = (item, i) => item.labelName || CATEGORY_NAMES[item.categoryId] || `품목 ${i + 1}`;

/** 몸통 — 재단 배치 원장 가운데 몸통 묶음의 재질 · 두께 · 색 (없으면 '') */
export function bodyTextOf(snap) {
  const groups = boardGroupsOf(snap && snap.cut_plan_payload) || [];
  return [...new Set(groups.filter((g) => g.kind === 'body').map((g) => [g.material, g.thickness ? `${g.thickness}T` : '', g.color].filter(Boolean).join(' ')))].join(', ');
}

function specBlock(snap) {
  const items = itemsOf(snap);
  if (!snap) return `<div class="section-title">품목 사양</div><div class="mo-line">앱으로 보낸 설계 없음</div>`;
  const rows = items
    .map((item, i) =>
      tr(
        [
          esc(itemNameOf(item, i)),
          esc(CATEGORY_NAMES[item.categoryId || item.category] || item.categoryId || '-'),
          `${num(item.w)} × ${num(item.h)} × ${num(item.d)}`,
          esc(doorFinishOfItem(item) || '-'),
        ],
        ['', '', 'num', ''],
      ),
    )
    .join('');
  const body = bodyTextOf(snap);
  return `<div class="section-title">품목 사양</div>
  <table>
    ${thead(['품목', '분류', 'W × H × D (mm)', '도어 마감 · 색상'], ['', '', 'num', ''])}
    <tbody>${rows || tr(['품목 없음', '', '', ''])}</tbody>
  </table>
  ${body ? `<div class="mo-line"><b>몸통</b> ${esc(body)}</div>` : ''}`;
}

const FIELD_LABEL = { length: '길이', ceiling: '천장' };

function measureBlock(v) {
  const m = v.measure;
  const walls = m && Array.isArray(m.walls) ? m.walls : [];
  if (!walls.length) return `<div class="section-title">실측</div><div class="mo-line">실측 없음</div>`;
  const rows = walls
    .map((w, i) => tr([esc(w.name || `벽 ${i + 1}`), num(w.length), w.ceiling ? num(w.ceiling) : '-', w.depth ? num(w.depth) : '-'], ['', 'num', 'num', 'num']))
    .join('');
  const mis = Array.isArray(v.mismatches) ? v.mismatches : [];
  const diff = mis.length
    ? mis.map((x) => `${esc(x.wall)} ${FIELD_LABEL[x.field] || esc(x.field)} 설계 ${num(x.design)} · 실측 ${num(x.measured)} (${num(x.diff)})`).join(' / ')
    : `허용 ${num(v.tolerance)}mm 안`;
  return `<div class="section-title">실측 <span class="muted">${m.confirmed_at ? `확정 ${esc(ymd(m.confirmed_at))}` : ''}</span></div>
  <table>
    ${thead(['벽', '길이', '천장', '깊이'], ['', 'num', 'num', 'num'])}
    <tbody>${rows}</tbody>
  </table>
  <div class="mo-line"><b>설계와 차이</b> ${diff}</div>`;
}

/** 자재 · 설비 요약 — 수량만 */
export function materialRows(snap) {
  const bom = (snap && snap.bom_payload) || {};
  const boards = (boardGroupsOf(snap && snap.cut_plan_payload) || []).map((g) => ({
    name: [BOARD_KIND_LABEL[g.kind] || '', g.material, g.thickness ? `${g.thickness}T` : '', g.color].filter(Boolean).join(' '),
    qty: `${num(g.sheets)}장`,
  }));
  const hardware = hardwareLinesOf(bom).map((h) => ({ name: [h.category, h.item].filter(Boolean).join(' '), qty: `${num(h.qty)}` }));
  const items = itemsOf(snap);
  // 재질마다 한 줄 (2026-12-09 모듈마다 상판 — 한 재질뿐인 품목은 예전처럼 한 줄 + 상판 색). 재질이 여럿이면 색은 적지 않는다 (어느 재질의 색인지 모른다)
  const tops = [...bomTopGroups(bom)].flatMap(([i, groups]) => {
    const color = groups.length === 1 && items[i] && items[i].specs ? items[i].specs.topColor : '';
    return groups.map((g) => ({ name: ['상판', g.material || '', color || ''].filter(Boolean).join(' '), qty: `${num(g.length)}mm` }));
  });
  const fixtures = new Map();
  for (const item of items) {
    for (const p of (item && item.specs && Array.isArray(item.specs.fixtureParts) ? item.specs.fixtureParts : [])) {
      if (!p || !p.name) continue;
      const name = [p.label, p.name, p.option].filter(Boolean).join(' ');
      fixtures.set(name, (fixtures.get(name) || 0) + (Number(p.qty) > 0 ? Number(p.qty) : 1));
    }
  }
  return {
    materials: boards,
    parts: [...tops, ...[...fixtures].map(([name, q]) => ({ name, qty: `${num(q)}개` })), ...hardware],
  };
}

function materialBlock(snap) {
  if (!snap) return '';
  const { materials, parts } = materialRows(snap);
  const table = (head, rows) =>
    `<table class="compact">${thead([head, '수량'], ['', 'num'])}<tbody>${rows.length ? rows.map((r) => tr([esc(r.name), esc(r.qty)], ['', 'num'])).join('') : tr(['없음', ''])}</tbody></table>`;
  return `<div class="section-title">자재 · 설비 요약</div>
  <div class="mo-two">${table('원장', materials)}${table('상판 · 설비 · 철물', parts)}</div>`;
}

function demolitionBlockOf(v) {
  const d = v.measure ? v.measure.demolition : null;
  let line;
  if (!d) line = '실측 전 미확정';
  else if (d.state === 'none') line = '없음';
  else {
    const parts = DEMOLITION_PARTS.filter(([k]) => Number(d[k]) > 0).map(([k, label]) => `${label} ${num(d[k])}`);
    line = `있음 — ${parts.join(' · ') || '-'} (합 ${num(demolitionMmOf(d))})${d.note ? ` · ${d.note}` : ''}`;
  }
  const photo = v.sitePhoto === null || v.sitePhoto === undefined ? '제작 요청 뒤' : v.sitePhoto > 0 ? `${num(v.sitePhoto)}장 (철거 지시서)` : '없음';
  return `<div class="section-title">철거</div>
  <dl class="kv"><dt>철거</dt><dd>${esc(line)}</dd><dt>현장 사진</dt><dd>${esc(photo)}</dd></dl>`;
}

/**
 * @param {object} v  makeOrderView 의 값
 * @param {{toolbar?:boolean, renderUrls?:Map}} [opts]
 */
export function renderMakeOrder(v, { toolbar = true, renderUrls = null } = {}) {
  const snap = v.snapshot || null;
  const deposit = v.deposit === true ? '계약금 완료' : v.deposit === false ? '계약금 전' : '-';
  const exterior = snap ? exteriorSheet(snap, { render_payload: { iso_renders: v.isoRenders || [] } }, renderUrls, { note: false }) : '';
  const body = `
${toolbar ? PRINT_TOOLBAR : ''}
<div class="sheet">
  ${v.preview ? '<div class="mo-preview">미리보기 — 제작 시작 때 그때의 설계로 고정</div>' : ''}
  <div class="doc-header">
    <div>
      <h1>제작의뢰서</h1>
      <div>${esc(v.title)}</div>
      <span class="mo-stamp">${esc(v.stamp)}</span>
    </div>
    <div class="doc-meta">
      <div class="doc-no">${esc(v.docNo)}</div>
      <div>설계 rev ${esc(snap ? snap.rev : '-')}</div>
      ${v.heldAt ? `<div>미리 받음 ${esc(ymd(v.heldAt))}</div>` : ''}
      ${v.startedAt ? `<div>제작 요청 ${esc(ymdhm(v.startedAt))}</div>` : ''}
    </div>
  </div>

  <div class="section-title">의뢰</div>
  <dl class="kv">
    <dt>의뢰한 곳</dt><dd>${esc(dash(v.managerName))}</dd>
    <dt>받는 팩토리</dt><dd>${esc(dash(v.factoryName))}</dd>
    <dt>희망 완료일</dt><dd>${esc(v.wantedDate ? ymd(v.wantedDate) : '-')}</dd>
    <dt>계약금</dt><dd>${esc(deposit)}</dd>
    <dt>현장</dt><dd>${esc(dash(v.site))}</dd>
    <dt>엘리베이터</dt><dd>${esc(v.elevator === true ? '있음' : v.elevator === false ? '없음' : '-')}</dd>
    <dt>고객</dt><dd>${esc(v.customer ? [v.customer.name, v.customer.phone].filter(Boolean).join(' · ') || '-' : v.started ? '-' : '제작 요청 뒤')}</dd>
    <dt>설치일</dt><dd>${esc(v.installAt ? ymdhm(v.installAt) : '-')}</dd>
  </dl>

  ${v.note ? `<div class="section-title">요청 메모</div><div class="mo-memo">${esc(v.note)}</div>` : ''}

  ${specBlock(snap)}
  ${measureBlock(v)}
  ${exterior}
  ${materialBlock(snap)}
  ${demolitionBlockOf(v)}

  <div class="section-title">확인</div>
  <div class="sign-box">
    <div>의뢰 (영업 사원)</div>
    <div>받음 (팩토리)</div>
    <div>제작 시작일${v.startedAt ? `<br>${esc(ymd(v.startedAt))}` : ''}</div>
  </div>
</div>`;
  return documentShell({ title: `제작의뢰서 ${v.docNo}`, css: PRINT_CSS + MAKE_CSS, body });
}
