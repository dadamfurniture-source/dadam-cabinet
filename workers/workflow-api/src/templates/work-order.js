/**
 * 작업지시서 — 공장 A4 인쇄용.
 *
 * 서버 렌더인 이유:
 *   1) 공장은 계정이 없다. 링크 하나로 열려야 실무가 굴러간다.
 *   2) 인쇄물은 동결된 문서다. 프론트 리팩터나 ?v= 캐시 스큐가 과거
 *      작업지시서의 내용을 바꾸면 안 된다.
 *
 * ★ 금액을 표시하지 않는다. 고객확인서와의 결정적 차이.
 *
 * v2 (B5, 계획 §4.6 · §5 B5) — 같은 work_order 문서에 섹션을 더했다:
 *   ① 표지: 기존 + 품목별 정면 렌더 + 색 스와치 범례
 *   ② 모듈별 키팅 시트 (라벨 번호 · 치수 · 마감 칩 · 엣지 면 도식 · 그 모듈의 철물) — 2026-11-05 사장님 「굳이 보여줄 필요는 없다 ·
 *      검증 차원에서 시스템에서는 돌아가지만」 → 종이(전체 · 조립 꾸러미)에서 뺐다. 묶는 함수(groupByItemModule · kittingHtml)는 시험이 계속 돌린다
 *   ③ 시트별 재단표 (배치 SVG 축소판 + 부재 표 + 잔재)
 *   ④ 철물·체결구 (기존)
 *   ⑤ (꾸러미 개편에서 ⑩ 로 옮김 — 보링 공정이 없고 컵 보링은 도어 외주처가 한다)
 *   ⑥ 조립 순서 체크
 *   ⑦ 이전 rev 와의 차이
 *   ⑧ 부재 라벨 부록 (partId QR)
 *
 * 꾸러미 (계획 work-order-stage.plan.md §4.3) — 같은 동결 문서를 사람별로 골라 찍는다 (`?pack=`):
 *   cut       재단·엣지 지시서 — ③ 에 엣지 변 표시·엣지 합계를 합쳤다. 사내 재단(본체·뒷판)만.
 *             엣지 붙일 변 표시는 재단 기사가 자르면서 한다 (2026-10-13 사장님).
 *   cut-vendor 같은 재단·엣지를 외주처(일성합판)로 보낼 때 — 고객 이름·설계 제목·특기사항·정면도·시간 없음
 *   assembly  조립 지시서 — 모듈 명세 · ④ 철물 · ⑥ 조립 체크 · ⑦ 차이 (② 키팅은 2026-11-05 부터 싣지 않는다)
 *   door      ⑩ 도어재 발주서 — 도어 그룹(도어·몰딩·걸레받이·목찬넬·마감) 부재 + 경첩 컵 위치. 고객 이름 없음
 *   labels    ⑧ 라벨 — 사내 부재 먼저, 도어재는 뒤 (입고 시 부착)
 *   all       전부 (사무실 보관)
 * 불변: 사내 재단 부재 + 도어재 부재 = 자재 행 전체 (partClassOf 하나로 가른다).
 * 자료는 발행 시 `render_payload` 에 동결된 것만 읽는다 (work-order-data.js). v1 문서(그 필드가 없는
 * 것)도 열려야 하므로 모든 섹션은 자료가 없으면 안내 문구로 내려앉는다.
 */

import { esc, num, ymd, tr, thead, documentShell } from './html.js';
import { countertopSheets } from './countertop-order.js';
import { hasCountertop } from '../countertop.js';
import { PRINT_CSS, PRINT_TOOLBAR, CUT_VIEW_SCRIPT } from './print-css.js';
import { specialNotesOfDoc, NOTE_ROLE_LABEL } from '../work/special-notes.js';
import { qrSvg } from '../util/qr.js';
import { CHECK_LISTS, checkListOfDoc, itemsFor, itemApplies } from '../work/check-items.js';
import {
  materialsOf,
  hardwareOf,
  partIdOf,
  distinctFinishCodes,
  normalizeHex,
  parseBoringNote,
  doorHeightFromBoring,
  doorRowsForHinge,
  moduleNameOf,
  partClassOf,
  partClassOfRow,
  isDoorClass,
  isOutsourcedCutRow,
  isOutsourcedTopRow,
  pieceBaseId,
  processingOf,
  rowRouteOf,
  processingKeyOfClass,
  DEFAULT_PROCESSING,
} from '../work-order-data.js';
import { laborEstimate, fmtMinutes } from '../labor-standards.js';
import { elevationSvg, elevationModel, moduleDrawingSvg, modulePosLabel } from './elevation.js';
import { moduleDoorCount } from '../module-doors.js';
import { partDrawingsSheet } from './part-drawing.js';
import { moduleSectionsSheet } from './module-section.js';
import { isCornerItem, isoSvg, runLengths } from './isometric.js';
import { cutPackV2, doorPackV2 } from './work-order-layout2.js';
import { assemblyCards } from './assembly-layout2.js';
import { unitNameOf } from '../hardware-units.js';
import { hardwareShownOf } from '../hardware-names.js';

const CATEGORY_NAMES = {
  sink: '싱크대',
  island: '아일랜드',
  wardrobe: '붙박이장',
  fridge: '냉장고장',
  shoerack: '신발장',
  vanity: '화장대',
  storage: '수납장',
  warehouse: '창고장',
  tvcabinet: 'TV장',
  door: '도어교체',
  custom: '비규격장',
};


export const LABELS_PER_SHEET = 24; // 3 × 8

export function itemLabel(item, index) {
  return (
    item.labelName ||
    CATEGORY_NAMES[item.categoryId || item.category] ||
    item.name ||
    `품목 ${index + 1}`
  );
}

/** 문서·스냅샷에서 섹션들이 공통으로 쓰는 값. v1 문서는 v2 필드가 없다 — 전부 폴백을 둔다. */
function buildContext(doc, snapshot, renderUrls) {
  const rp = (doc && doc.render_payload) || {};
  const design = (snapshot && snapshot.design_payload) || {};
  const items = Array.isArray(design.items) ? design.items : [];
  const materials = materialsOf(snapshot);
  const hardware = hardwareOf(snapshot);

  const cutPlan = rp.cut_plan !== undefined
    ? rp.cut_plan
    : (snapshot && snapshot.cut_plan_payload) || null;

  let swatches = Array.isArray(rp.swatches) ? rp.swatches : null;
  if (!swatches) {
    // v1 문서: 카탈로그 조회가 없었다 — 코드만 범례로
    swatches = distinctFinishCodes(materials).map((code) => ({
      code, known: false, color_name: code, color_hex: null, vendor_code: null, series: null, finish: null, tone: null,
    }));
  }

  const plan = cutPlan && typeof cutPlan === 'object' && Array.isArray(cutPlan.sheets) ? cutPlan : null;
  // 라벨 번호 차례 — 발행 때 고정 (2026-11-05 사장님 A 「재단 차례」: label_order 'cut' — 원장 1 조각부터). 옛 문서는 자재 행 차례 그대로
  const labelOrder = rp.label_order === 'cut' && plan ? 'cut' : 'row';
  // 가공 구분 (2026-11-19 — 설계에 실려 온 것, 없으면 기본: 도어재 외주 · 몸통 · 뒷판 내수)
  const processing = processingOf(design);
  return {
    doc,
    snapshot,
    items,
    materials,
    hardware,
    labelOrder,
    processing,
    // 그림 묶음 판이 있는 문서만 새 칸을 그린다 (재단기 파일 · 도어재 원장 그림 …) — 옛 문서는 그대로
    drawingVersion: Number(rp.drawing_version) || 0,
    // 지시서 새 판 (2026-11-20 사장님 「작업지시서 미리보기 … 정리」 — work-order-layout2.js). 발행 때 고정, 옛 문서는 0 (예전 틀 그대로)
    layoutVersion: Number(rp.sheet_layout) || 0,
    // 새 틀 문서의 정면도 글자 배율 (「치수 숫자 더 크고 굵게」)
    elevScale: Number(rp.sheet_layout) >= 2 ? LAYOUT2_ELEV_SCALE : 0,
    plannerDesign: design.source === 'planner-lite',
    renders: Array.isArray(rp.renders) ? rp.renders : null,
    isoRenders: Array.isArray(rp.iso_renders) ? rp.iso_renders : null,
    planRenders: Array.isArray(rp.plan_renders) ? rp.plan_renders : null,
    // 벽마다 속 구조 정면도 (플래너 도면 — 조립 카드가 모듈 자리로 잘라 보인다, 2026-11-19)
    insideRenders: Array.isArray(rp.inside_renders) ? rp.inside_renders : null,
    renderUrls: renderUrls instanceof Map ? renderUrls : new Map(Object.entries(renderUrls || {})),
    swatches,
    swatchByCode: new Map(swatches.map((s) => [s.code, s])),
    // 회사를 모르는 철물의 주문 거래처 — 발행 때 고정한 것 (documents.js docPayloadOf · 2026-11-21). 옛 문서는 없다
    hardwareSuppliers: rp.hardware_suppliers && typeof rp.hardware_suppliers === 'object' ? rp.hardware_suppliers : null,
    cutPlan: plan,
    prevRev: rp.prev_rev, // undefined = v1 문서(비교 안 함), null = 첫 발행
    isV2: Number(rp.work_order_version) >= 2,
    labor: rp.labor && typeof rp.labor === 'object' ? rp.labor : null, // 없으면(옛 문서) 예상 시간 생략
    rowById: new Map(materials.map((m, i) => [partIdOf(m, i), { row: m, index: i }])),
    // 조각 id → 라벨 번호 — 표에는 긴 부재 ID 대신 이 번호 (부재 ID 는 라벨 QR · CSV · 재단 배치에 그대로)
    labelNo: labelNumbers(materials, labelOrder === 'cut' ? plan : null, processing),
    // 작업자 필수 확인 — 발행 때 고정한 판 (없으면 옛 문서 v0, src/work/check-items.js)
    checkList: checkListOfDoc(doc),
    // 특별 지시 — 발행 때 고정 (자동 + 사무실 글, src/work/special-notes.js). 옛 문서는 빈 값
    specialNotes: specialNotesOfDoc(doc),
  };
}

/**
 * 특별 지시 빨간 상자 — 그 역할의 글을 지시서 맨 위에 (2026-11-05 사장님 「자동 + 사무실 글」). 없으면 '' (옛 문서 · 지시 없음은 바이트 그대로).
 *   ☐ = 종이 확인 칸. 재단 · 조립 · 설치는 작업자 화면 필수 확인에도 같은 글이 뜬다.
 */
export function specialNotesBox(notes, roles) {
  const blocks = roles
    .map((r) => [r, Array.isArray(notes && notes[r]) ? notes[r] : []])
    .filter(([, list]) => list.length)
    .map(([r, list]) => `<div class="special-notes"><div class="sn-title">⚠ 특별 지시 — ${esc(NOTE_ROLE_LABEL[r] || r)}</div>${list
      .map((n) => `<div class="sn-item">☐ ${esc(n.text)} <span class="sn-src">${n.src === 'office' ? '사무실' : '자동'}</span></div>`)
      .join('')}</div>`);
  return blocks.join('');
}

/** 섹션 HTML 의 첫 쪽 맨 위(쪽 머리 뒤)에 끼운다 */
function withTopBox(html, box) {
  if (!box) return html;
  const open = '<div class="sheet">';
  const at = html.indexOf(open);
  return at >= 0 ? `${html.slice(0, at + open.length)}${box}${html.slice(at + open.length)}` : `${box}${html}`;
}

// ── 꾸러미 ───────────────────────────────────────────────────────

export const WORK_ORDER_PACKS = {
  all: { title: '작업지시서', who: '사무실 보관 — 전체' },
  cut: { title: '재단·엣지 지시서', who: '재단 기사 — 자르면서 엣지 붙일 변 표시' },
  // 2026-10-13 사장님 Q2: 재단·엣지를 가끔 외주(일성합판)로 보낸다 — 같은 내용, 고객 이름·설계 제목·특기사항·시간 없음
  'cut-vendor': { title: '재단·엣지 의뢰서', who: '재단·엣지 외주처' },
  assembly: { title: '조립 지시서', who: '조립 기사 — 통 조립 · 도어 달기 · 서랍 · 검수·포장' },
  door: { title: '도어재 발주서', who: '도어 외주처' },
  // 2026-10-18 사장님: 인조대리석 · 엔지니어드 스톤 · 세라믹 상판 발주 요청서 — 고객 이름·금액 없음 (보관함 §2.2)
  top: { title: '상판 발주 요청서', who: '상판 업체' },
  labels: { title: '부재 라벨', who: '재단 기사 — 재단 직후 부착 (도어재는 입고 시)' },
};

/** `?pack=` 값 → 키. 비면 'all', 모르는 값이면 null. */
export function normalizePack(v) {
  if (v === undefined || v === null || v === '') return 'all';
  const k = String(v).trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(WORK_ORDER_PACKS, k) ? k : null;
}

export function qtyOf(m) {
  return Math.max(0, Math.round(Number(m && m.qty) || 0));
}

export function isDoorRow(m) {
  return m.slot ? m.slot === 'door' : /^도어/.test(String(m.part || ''));
}

export function isDrawerFrontRow(m) {
  return m.slot ? m.slot === 'drawerFront' : /서랍.*(전면|도어)/.test(String(m.part || ''));
}

/** 꾸러미 머리 숫자의 재료 — 사내/도어재 시트·행, 통·서랍·도어 수. (순수, 시험용으로 노출) */
/**
 * 그 행이 가는 곳 — 이 문서의 가공 구분대로 (work-order-data.js rowRouteOf): in 사내 재단 · door 도어재 발주 · cut 재단 외주 · top 상판 업체.
 *   기본 가공 구분이면 사내 = 도어재(외주) · 밥솥장·홈카페장·오픈장 MDF 18T 몸통(재단 외주) · 석재 상판(상판 업체)을 뺀 나머지.
 */
export const routeOf = (ctx, m) => rowRouteOf(m, ctx.processing || DEFAULT_PROCESSING);
const isInHouse = (ctx) => (m) => routeOf(ctx, m) === 'in';

/** 재단 시트에서 사내에서 자르지 않는 조각을 뺀다. 다 빠지면 null (그 원판은 사내에서 자르지 않는다). 행을 못 찾은 조각은 원장의 부재 구분으로 본다 */
export function inHouseSheetOf(ctx, sheet) {
  const proc = ctx.processing || DEFAULT_PROCESSING;
  const bySheet = proc[processingKeyOfClass(sheet.partClass)] === 'in';
  const parts = Array.isArray(sheet.parts) ? sheet.parts : [];
  const kept = parts.filter((p) => {
    const m = rowOfPiece(ctx, p);
    return m ? routeOf(ctx, m) === 'in' : bySheet;
  });
  if (kept.length === parts.length) return parts.length || bySheet ? sheet : null;
  return kept.length ? { ...sheet, parts: kept } : null;
}

export function workCounts(ctx) {
  const sheets = ctx.cutPlan ? ctx.cutPlan.sheets : null;
  const inHouseSheets = sheets ? sheets.map((s) => inHouseSheetOf(ctx, s)).filter(Boolean) : null;
  // 도어재 발주로 가는 원장 — 도어재를 내수로 하면 사내 원장이다
  const doorSheets = sheets ? sheets.filter((s) => s.partClass === '도어' && (ctx.processing || DEFAULT_PROCESSING).door !== 'in') : null;
  const inHouseRows = ctx.materials.filter(isInHouse(ctx));
  const doorRows = ctx.materials.filter((m) => routeOf(ctx, m) === 'door');
  const outsourcedRows = ctx.materials.filter((m) => routeOf(ctx, m) === 'cut');
  return {
    inHouseSheets,
    doorSheets,
    outsourcedRows,
    bodySheets: inHouseSheets ? inHouseSheets.filter((s) => s.partClass === '본체').length : null,
    edgeFaces: inHouseRows.reduce((s, m) => { const e = rowEdges(m); return s + ['L', 'R', 'T', 'B'].filter((k) => e[k]).length * qtyOf(m); }, 0),
    inHouseRows,
    doorRows,
    cabinets: ctx.items.reduce((s, it) => s + (Array.isArray(it.modules) ? it.modules.length : 0), 0),
    drawers: ctx.materials.filter(isDrawerFrontRow).reduce((s, m) => s + qtyOf(m), 0),
    doors: ctx.materials.filter(isDoorRow).reduce((s, m) => s + qtyOf(m), 0),
  };
}

/**
 * 외주 발주 내역의 수량 요약 (work-reports-archive.plan.md §2.1) — 종이에 찍힌 숫자와 같은 출처.
 * door: 도어재 부재 장 · 원장 · 도어 짝 / cut-vendor: 사내 원판 · 엣지 m · 부재 장
 */
export function outsourceCounts(doc, snapshot, pack) {
  const c = workCounts(buildContext(doc, snapshot, new Map()));
  const parts = (rows) => rows.reduce((s, m) => s + qtyOf(m), 0);
  if (pack === 'door') {
    return { doorParts: parts(c.doorRows), doorSheets: c.doorSheets ? c.doorSheets.length : null, doors: c.doors, drawers: c.drawers };
  }
  if (pack === 'cut-vendor') {
    const mm = edgeTotals(c.inHouseRows).reduce((s, g) => s + g.mm, 0);
    return { sheets: c.inHouseSheets ? c.inHouseSheets.length : null, edgeM: Math.round(mm / 100) / 10, parts: parts(c.inHouseRows) };
  }
  return {};
}

function laborOf(ctx, counts) {
  return laborEstimate(ctx.labor, {
    cutSheets: counts.inHouseSheets ? counts.inHouseSheets.length : 0,
    bodySheets: counts.bodySheets || 0,
    edgeFaces: counts.edgeFaces || 0,
    cabinets: counts.cabinets,
    drawers: counts.drawers,
    doors: counts.doors,
  });
}

// ── 공통 조각 ────────────────────────────────────────────────────

/** 마감 칩 + 코드. hex 는 저장값이라도 다시 검증해서 style 에 넣는다. */
export function swatchChip(ctx, code) {
  if (!code) return '<span class="muted">-</span>';
  const s = ctx.swatchByCode.get(code);
  const hex = normalizeHex(s && s.color_hex);
  const chip = hex
    ? `<span class="chip" style="background:${hex}"></span>`
    : '<span class="chip none"></span>';
  return `${chip}<span class="mono">${esc(code)}</span>`;
}

/**
 * 옛 행(B1 이전, `edges` 없음)의 문자열 edge → 변. bom-protocol.md §7-2 와 같은 규칙:
 * 세로가 길면(h > w) 긴 변은 L/R, 아니면 T/B.
 */
export function edgesFromLegacy(edge, w, h) {
  const tall = Number(h) > Number(w);
  const long2 = tall ? { L: true, R: true } : { T: true, B: true };
  const short2 = tall ? { T: true, B: true } : { L: true, R: true };
  const long1 = tall ? { L: true } : { T: true };
  const none = { L: false, R: false, T: false, B: false };
  const s = String(edge || '').trim();
  if (s === '4면') return { L: true, R: true, T: true, B: true };
  if (s === '3면') return { ...none, ...long1, ...short2 };
  if (s === '2면(장)') return { ...none, ...long2 };
  if (s === '2면(가로)') return { ...none, T: true, B: true };
  if (s === '1면(전)' || s === '1면(장)') return { ...none, ...long1 };
  // 몸통 측판 앞변 하나 — 높이 방향 변 (엔진 bomEdgeSidesOf 「1면(세로)」, 2026-11-20 사장님 「측판의 엣지는 앞면 하나만」)
  if (s === '1면(세로)') return { ...none, L: true };
  return none;
}

/** 엣지 면 도식 — 굵은 변이 밴딩. */
export function edgeSvg(edges) {
  const e = edges || {};
  const line = (x1, y1, x2, y2, on) =>
    `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#000" stroke-width="${on ? 2.6 : 0.5}"${on ? '' : ' stroke-dasharray="1.2 1.2"'}/>`;
  return (
    '<svg class="edge-svg" viewBox="0 0 24 16" xmlns="http://www.w3.org/2000/svg">' +
    line(2, 2, 22, 2, e.T) + line(2, 14, 22, 14, e.B) + line(2, 2, 2, 14, e.L) + line(22, 2, 22, 14, e.R) +
    '</svg>'
  );
}

function edgeCell(m) {
  const edges = m.edges && typeof m.edges === 'object' ? m.edges : edgesFromLegacy(m.edge, m.w, m.h);
  const bits = [];
  if (m.edgeT) bits.push(`${esc(m.edgeT)}T`);
  if (m.edge) bits.push(esc(m.edge));
  return `${edgeSvg(edges)}<span class="muted">${bits.join(' ')}</span>`;
}

function dims3(w, h, d) {
  return `${num(w)} × ${num(h)} × ${num(d)}`;
}

// ── 엣지 (재단·엣지 지시서 · 도어재 발주서 · 라벨 공용) ──────────

export function rowEdges(m) {
  return m.edges && typeof m.edges === 'object' ? m.edges : edgesFromLegacy(m.edge, m.w, m.h);
}

/** 장당 엣지 길이 mm — B1 의 edgeLen, 없으면 변에서 (L/R → h, T/B → w, bom-protocol §7-2). */
export function edgeLenOf(m) {
  if (m.edgeLen !== undefined && m.edgeLen !== null && m.edgeLen !== '' && Number.isFinite(Number(m.edgeLen))) {
    return Number(m.edgeLen);
  }
  const e = rowEdges(m);
  const w = Number(m.w) || 0;
  const h = Number(m.h) || 0;
  return (e.L ? h : 0) + (e.R ? h : 0) + (e.T ? w : 0) + (e.B ? w : 0);
}

/**
 * 붙일 변을 길이로 — "720×1 · 550×2". 원판 위에서 돌려 놓아도 길이는 그대로라
 * 재단 기사가 부재를 손에 들고 바로 맞춰 볼 수 있다.
 */
export function edgeSidesText(m) {
  const e = rowEdges(m);
  const nh = (e.L ? 1 : 0) + (e.R ? 1 : 0);
  const nw = (e.T ? 1 : 0) + (e.B ? 1 : 0);
  const out = [];
  if (nh) out.push(`${num(m.h)}×${nh}`);
  if (nw) out.push(`${num(m.w)}×${nw}`);
  return out.join(' · ') || '없음';
}

/** 엣지 합계 — 두께 × 엣지 코드별 길이·부재 수 (붙일 변이 있는 행만). 두께 큰 것 먼저. */
export function edgeTotals(rows) {
  const map = new Map();
  for (const m of rows || []) {
    const per = edgeLenOf(m);
    const qty = qtyOf(m);
    if (per <= 0 || qty <= 0) continue;
    const t = Number(m.edgeT) || 0.6;
    const code = m.edgeCode || '';
    const key = `${t}|${code}`;
    if (!map.has(key)) map.set(key, { edgeT: t, code, mm: 0, parts: 0 });
    const g = map.get(key);
    g.mm += per * qty;
    g.parts += qty;
  }
  return [...map.values()].sort((a, b) => b.edgeT - a.edgeT || String(a.code).localeCompare(String(b.code)));
}

export function edgeText(m) {
  const sides = edgeSidesText(m);
  if (sides === '없음') return '<span class="muted">없음</span>';
  return `${fmtEdgeT(m.edgeT)} · ${esc(sides)}${m.edgeCode ? ` · <span class="mono">${esc(m.edgeCode)}</span>` : ''}`;
}

/** 엣지 두께 표기 — 0.6 / 1.0 (값이 없으면 몸통 기본 0.6). */
function fmtEdgeT(t) {
  return (Number(t) || 0.6).toFixed(1);
}

export function fmtMeters(mm) {
  const v = (Number(mm) || 0) / 1000;
  return `${v.toFixed(1)} m`;
}

// ── ① 표지 ───────────────────────────────────────────────────────

export function renderBoxes(ctx) {
  const boxes = ctx.items.map((item, i) => {
    const r = ctx.renders ? ctx.renders.find((x) => x && x.item_index === i) : null;
    const url = r && r.path ? ctx.renderUrls.get(r.path) : null;
    const label = esc(itemLabel(item, i));
    if (url) {
      return `<div class="render-box"><img src="${esc(url)}" alt="${label} 정면 렌더">` +
        `<div>${label} · 정면${r.width && r.height ? ` ${num(r.width)}×${num(r.height)}px` : ''}${r.created_at ? ` · ${esc(ymd(r.created_at))}` : ''}</div></div>`;
    }
    const why = r && r.path ? '렌더를 불러올 수 없음' : '정면 렌더 없음';
    return `<div class="render-box"><div class="ph">${why}</div><div>${label}</div></div>`;
  });
  return `<div class="render-grid">${boxes.join('')}</div>`;
}

function swatchLegend(ctx) {
  if (ctx.swatches.length === 0) return '<div class="muted">마감 코드가 지정된 부재 없음 (기본 자재)</div>';
  const rows = ctx.swatches
    .map((s) =>
      tr([
        swatchChip(ctx, s.code),
        esc(s.color_name || s.code),
        esc([s.series, s.finish, s.tone].filter(Boolean).join(' · ') || (s.known ? '' : '카탈로그에 없음')),
        esc(s.vendor_code || '-'),
      ]),
    )
    .join('');
  return `<table class="compact">${thead(['색 / 코드', '이름', '시리즈 · 소재 · 톤', '발주 코드'])}<tbody>${rows}</tbody></table>`;
}

/** 표지 — 문서 정보 + 정면 렌더 + 스와치 범례 + 품목 요약 + 서명란. */
function coverSheet(ctx) {
  const { doc, snapshot, items } = ctx;
  const totals = (doc && doc.totals) || {};

  const summaryRows = items
    .map((item, i) =>
      tr(
        [
          esc(itemLabel(item, i)),
          esc(CATEGORY_NAMES[item.categoryId || item.category] || item.categoryId || '-'),
          dims3(item.w, item.h, item.d),
          num(Array.isArray(item.modules) ? item.modules.length : 0),
        ],
        ['', '', 'num', 'num'],
      ),
    )
    .join('');

  const sheetCount = ctx.cutPlan ? ctx.cutPlan.sheets.length : totals.sheet_count;
  const labelCount = totals.label_count ?? ctx.materials.reduce((s, m) => s + (Number(m.qty) || 0), 0);
  const counts = workCounts(ctx);
  const labor = laborOf(ctx, counts);
  const laborRows = labor
    ? `<dt>예상 시간</dt><dd>재단 ${fmtMinutes(labor.cutMin)} · 엣지 ${fmtMinutes(labor.edgeMin)} · 조립 ${fmtMinutes(labor.assemblyMin)}</dd>`
    : '';
  const sheetSplit = counts.inHouseSheets
    ? ` <span class="muted">(사내 ${num(counts.inHouseSheets.length)} · 도어재 ${num(counts.doorSheets.length)})</span>`
    : '';

  return `
<div class="sheet">
  <div class="doc-header">
    <div>
      <h1>작 업 지 시 서</h1>
      <div>${esc(doc.title)}</div>
    </div>
    <div class="doc-meta">
      <div class="doc-no">${esc(doc.doc_no)}</div>
      <div>Rev. ${esc(doc.rev)}</div>
      <div>발행 ${esc(ymd(doc.created_at))}</div>
    </div>
  </div>

  <div class="section-title">기본 정보</div>
  <dl class="kv">
    <dt>고객</dt><dd>${esc(doc.customer_name || doc.customer_name_masked || '-')}</dd>
    <dt>설계 rev</dt><dd>${esc(snapshot.rev)}</dd>
    <dt>품목 수</dt><dd>${num(snapshot.item_count)}</dd>
    <dt>모듈 수</dt><dd>${num(snapshot.module_count)}</dd>
    <dt>부재 수</dt><dd>${num(snapshot.panel_count)}</dd>
    <dt>재단 시트</dt><dd>${sheetCount === null || sheetCount === undefined ? '배치 없음' : `${num(sheetCount)}장`}${sheetSplit}</dd>
    <dt>라벨 수</dt><dd>${num(labelCount)}</dd>
    ${laborRows}
    <dt>설계 해시</dt><dd class="doc-no">${esc(String(snapshot.content_hash).slice(0, 12))}</dd>
  </dl>

  <div class="section-title">${drawingTitle(ctx)}</div>
  ${elevationBlock(ctx)}

  <div class="section-title">정면 렌더 <span class="muted">참고</span></div>
  ${renderBoxes(ctx)}

  <div class="section-title">색 스와치 범례</div>
  ${swatchLegend(ctx)}

  <div class="section-title">품목 요약</div>
  <table>
    ${thead(['품목', '분류', 'W × H × D (mm)', '모듈'], ['', '', 'num', 'num'])}
    <tbody>${summaryRows || tr(['품목 없음', '', '', ''])}</tbody>
  </table>

  <div class="section-title">특기사항</div>
  <div class="note" style="min-height:18mm; border:0.4pt solid #999; padding:6pt;">
    ${esc(doc.render_payload?.instructions || '')}
  </div>

  <div class="sign-box no-break">
    <div>제작 담당<br><br></div>
    <div>검수<br><br></div>
    <div>출고<br><br></div>
  </div>
</div>`;
}

/** 아이템별 모듈 명세 (v1 그대로). */
function moduleSheets(ctx) {
  const { items } = ctx;
  if (items.length === 0) return '';

  const rows = items
    .flatMap((item, i) => {
      const label = itemLabel(item, i);
      const modules = Array.isArray(item.modules) ? item.modules : [];
      return modules.map((m, mi) =>
        tr(
          [
            esc(label),
            `<b>${num(mi + 1)}</b>`,
            esc(modulePosLabel(m)),
            esc(m.name || m.type || '-'),
            dims3(m.w, m.h, m.d),
            num(moduleDoorCount(m, i, ctx.materials) || 0),
            esc(
              [
                m.isDrawer ? '서랍' : '',
                m.isEL ? 'EL' : '',
                m.isFixed ? '고정' : '',
                m.isDerived ? '멍장파생' : '',
                m.line || m.orientation ? `라인:${m.line || m.orientation}` : '',
                m.doorFinish ? `마감:${m.doorFinish}` : '',
                m.doorColor ? `색:${m.doorColor}` : '',
              ]
                .filter(Boolean)
                .join(' · '),
            ),
          ],
          ['', 'num', '', '', 'num', 'num', ''],
        ),
      );
    })
    .join('');

  return `
<div class="sheet">
  <div class="section-title">모듈 명세 <span class="muted">번호 = 정면도 동그라미 번호</span></div>
  <table>
    ${thead(['품목', '번호', '위치', '모듈', 'W × H × D (mm)', '도어', '비고'], ['', 'num', '', '', 'num', 'num', ''])}
    <tbody>${rows}</tbody>
  </table>
</div>`;
}

// ── 정면도 · ⑪ 모듈 치수도 (elevation.js) ─────────────────────────

/** 품목 i 의 플래너 ISO 도면 서명 주소 — 발행 때 고정한 것 (없으면 null) */
function isoUrlOf(ctx, i) {
  const r = Array.isArray(ctx.isoRenders) ? ctx.isoRenders.find((x) => x && x.item_index === i) : null;
  return r && r.path && ctx.renderUrls ? ctx.renderUrls.get(r.path) || null : null;
}

/** 도면 칸 제목 — 플래너 ISO 도면이 하나라도 있으면 「도면 (ISO 뷰)」, 아니면 정면도 */
export function drawingTitle(ctx) {
  return (ctx.items || []).some((_, i) => isoUrlOf(ctx, i)) ? '도면 <span class="muted">ISO 뷰 — 플래너 도면</span>' : '정면도';
}

/** 품목마다 치수 정면도 + 안내(위치 정보 없음 등). 빨간 검증 경고는 그림 안에 있다.
 *  플래너 ISO 도면이 있으면 그것을 싣는다 (2026-11-05 사장님 「정면도 말고 iso 뷰」 — 선 굵기 범례 · 치수는 플래너 그림 안에) */
export function elevationBlock(ctx) {
  if (ctx.items.length === 0) return '<div class="muted">품목 없음</div>';
  return ctx.items
    .map((item, i) => {
      const label = esc(itemLabel(item, i));
      const iso = isoUrlOf(ctx, i);
      if (iso) return `<div class="elev-box iso-plan"><img src="${esc(iso)}" alt="${label} ISO 도면" style="width:100%;height:auto"><div class="elev-cap">${label} · ISO 뷰 (플래너 도면 · mm) · 번호 = 모듈 명세 번호</div></div>`;
      // 사장님 결정 Q4: 벽이 둘 이상인 코너 품목은 아이소메트릭 (isometric.js)
      if (isCornerItem(item)) {
        const runs = runLengths(item)
          .map((r) => `${num(r.nos[0])}~${num(r.nos[r.nos.length - 1])}번 줄 ${num(r.length)}`)
          .join(' · ');
        return `<div class="elev-box">${isoSvg(item)}<div class="elev-cap">${label} · 아이소메트릭 (코너 · mm) · 번호 = 모듈 명세 번호${runs ? ` · <b>${esc(runs)}</b>` : ''}</div></div>`;
      }
      // 「도어 n」 글 — 합친 · 나눈 도어 모듈은 동결 BOM 의 도어 행으로 (자재 행이 없는 문맥은 예전 그대로)
      const doors = (m) => moduleDoorCount(m, i, ctx.materials);
      const svg = elevationSvg(item, ctx.elevScale ? { textScale: ctx.elevScale, doors } : { doors });
      if (!svg) return `<div class="elev-box"><div class="ph">모듈 없음</div><div>${label}</div></div>`;
      const infos = elevationModel(item).notes.filter((x) => x.level !== 'error');
      return `<div class="elev-box">${svg}<div class="elev-cap">${label} · 정면도 (mm)${infos.map((x) => ` · <span class="muted">${esc(x.text)}</span>`).join('')}</div></div>`;
    })
    .join('');
}

/** 모듈 카드의 속 구조 · 도어 앞모습 모양 — 그림 묶음 판이 있는 문서의 그 쪽에만 싣는다 (공통 인쇄 모양을 바꾸면 옛 문서의 출력이 달라진다) */
const MODULE_MORE_CSS = '<style>'
  + '.module-card .mc-inside{overflow:hidden;border:0.3pt solid #999;margin:1mm auto 0}'
  + '.module-card .mc-inside img{display:block;max-width:none;height:auto}'
  + '.module-card .mc-doors{display:flex;flex-wrap:wrap;gap:1mm 2mm;align-items:flex-end;margin-top:1mm}'
  + '.module-card .mc-door{max-width:48%}'
  + '.module-card .mc-door svg.door-drawing{display:block;max-width:100%;height:auto}'
  + '.module-card .mc-door .door-cap{font-size:7pt;line-height:1.3}'
  + '</style>';

/** 모듈 카드의 속 구조 칸 높이 한도 (mm) — 그림 값 (키큰장도 한 칸에 들어가게) */
const INSIDE_CROP_MAX_MM = 70;

/**
 * 모듈의 속 구조 — 벽 그림(플래너 속 구조 정면도)에서 그 모듈의 자리만 잘라 보인다.
 *   그림 칸의 폭에 맞춰 그림을 키우고 왼쪽 · 위로 민다 (여백 % 는 칸 폭 기준). 그 모듈의 자리가 없으면 '' (카드는 치수도만).
 */
function insideCropOf(ctx, itemIndex, moduleNo, label) {
  const r = Array.isArray(ctx.insideRenders) ? ctx.insideRenders.find((x) => x && x.item_index === itemIndex) : null;
  const url = r && r.path ? ctx.renderUrls.get(r.path) : null;
  if (!url) return '';
  const vw = Number(r.view && r.view.w);
  const box = (Array.isArray(r.boxes) ? r.boxes : []).find((b) => b && Array.isArray(b.nos) && b.nos.includes(moduleNo));
  if (!box || !(vw > 0) || !(Number(box.w) > 0) || !(Number(box.h) > 0)) return '';
  const pct = (v) => `${(v * 100).toFixed(3)}%`;
  const ratio = box.w / box.h;
  return `<div class="mc-inside" style="aspect-ratio:${ratio.toFixed(4)};width:min(100%, ${(INSIDE_CROP_MAX_MM * ratio).toFixed(1)}mm)"><img src="${esc(url)}" alt="${esc(label)} 속 구조" style="width:${pct(vw / box.w)};margin-left:-${pct(box.x / box.w)};margin-top:-${pct(box.y / box.w)}"></div>`;
}

/** 속 구조 정면도가 없는 까닭 한 줄 — 그림 묶음 판이 있는 플래너 설계의 문서만 (없음 · 다른 판 · 못 불러옴). 다 있으면 '' */
function insideStateLine(ctx) {
  if (!ctx.drawingVersion || !ctx.plannerDesign) return '';
  const list = Array.isArray(ctx.insideRenders) ? ctx.insideRenders : [];
  const why = ctx.items.map((item, i) => {
    const r = list.find((x) => x && x.item_index === i);
    const name = itemLabel(item, i);
    if (r && r.path) return ctx.renderUrls.get(r.path) ? '' : `${name} 속 구조 정면도 — 그림을 불러올 수 없음`;
    return r && r.stale ? `${name} 속 구조 정면도 — 이 설계 판의 그림이 아님` : `${name} 속 구조 정면도 없음`;
  }).filter(Boolean);
  return why.length ? `<div class="warn">${esc(why.join(' · '))} — 플래너에서 다시 보내고 지시서를 다시 내 주세요</div>` : '';
}

/** 도어 · 서랍 앞판 행인가 (몰딩 · 걸레받이 같은 긴 도어재는 아니다) */
const isFrontRow = (m) => m.slot === 'door' || m.slot === 'drawerFront' || m.part === '도어' || m.part === '서랍도어';
/** 조립 카드의 도어 앞모습 축척 — 그림 값 (모듈 카드 한 칸에 도어 두 짝) */
const CARD_DOOR_SCALE = 0.08;

/**
 * 그 모듈의 도어 · 서랍 앞판 앞모습 + 경첩 컵 자리 (2026-11-19 사장님 「조립: 도어 앞모습 · 경첩 자리」).
 *   플래너 설계의 판재 행은 모듈 이름이 「#n …」(n = 품목 안 모듈 번호)이라 번호로 묶는다 — 그 밖의 설계는 번호를 짐작하지 않는다 ('').
 */
function moduleDoorsOf(ctx, item, itemIndex, moduleNo, boringById) {
  if (!ctx.plannerDesign) return '';
  const wall = itemLabel(item, itemIndex);
  const head = `#${moduleNo} `;
  const rows = ctx.materials
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => isFrontRow(row) && String(row.itemLabel || '') === wall && String(row.module || '').startsWith(head));
  if (!rows.length) return '';
  return `<div class="mc-doors">${rows.map(({ row: m, index }) => {
    const b = boringById.get(partIdOf(m, index));
    return `<div class="mc-door">${doorDrawingSvg(m, b, CARD_DOOR_SCALE)}<div class="door-cap"><b>${rowLabelText(ctx, m, index)}</b> ${esc(m.part || '')} × ${num(m.qty)}${b ? ` · 컵 ${num(b.count)}구${b.side === 'top' ? ' (천판 쪽)' : ''}` : ''}</div></div>`;
  }).join('')}</div>`;
}

/**
 * ⑪ 모듈 치수도 — 모듈마다 정면(W × 몸통 H) + 측면(D). 번호는 정면도·⑥ 과 같다.
 *   그림 묶음 판이 있는 문서(2026-11-19 사장님 「조립: 모듈마다 속 구조 정면도 · 도어 앞모습 · 경첩 자리」)는 카드에 속 구조(플래너 도면에서 그 모듈 자리) · 도어 앞모습이 더 붙는다.
 */
function moduleDrawingsSheet(ctx) {
  const more = !!ctx.drawingVersion;
  const boringById = new Map();
  if (more) for (const b of boringRows(ctx.materials, ctx.hardware)) if (b.partId) boringById.set(b.partId, b);
  const cards = ctx.items.flatMap((item, i) => {
    const label = itemLabel(item, i);
    const modules = Array.isArray(item.modules) ? item.modules : [];
    const frame = {
      w: Math.max(0, ...modules.map((m) => (Number(m.w) || 0) + (Number(m.d) || 0))),
      h: Math.max(0, ...modules.map((m) => Number(m.h) || 0)),
    };
    return modules.map((m, mi) => {
      const svg = moduleDrawingSvg(m, frame);
      const doorCount = moduleDoorCount(m, i, ctx.materials);
      const bits = [
        m.isOpen ? '오픈' : Number(doorCount) > 0 ? `도어 ${num(doorCount)}` : '',
        m.isDrawer ? `서랍 ${num(Number(m.drawerCount) || 1)}단` : '',
        Number(m.shelfCount) > 0 ? `선반 ${num(m.shelfCount)}` : '',
      ].filter(Boolean);
      return `
    <div class="module-card">
      <div class="mc-head"><b>${num(mi + 1)}</b> ${esc(label)} · ${esc(modulePosLabel(m))} ${esc(m.name || m.type || '-')}</div>
      ${svg || '<div class="ph">치수 없음</div>'}
      <div class="mc-foot">몸통 ${dims3(m.w, m.h, m.d)}${bits.length ? ` · ${esc(bits.join(' · '))}` : ''}</div>${more ? `${insideCropOf(ctx, i, mi + 1, `${label} ${mi + 1}`)}${moduleDoorsOf(ctx, item, i, mi + 1, boringById)}` : ''}
    </div>`;
    });
  });
  if (cards.length === 0) return '';
  return `
<div class="sheet">
  <div class="section-title">⑪ 모듈 치수도 <span class="muted">몸통 기준 mm — 다리·상판·몰딩은 정면도${more ? ' · 속 구조 = 플래너 도면 · 도어 = 굵은 변 엣지 · 원 경첩 컵 (상단 기준 mm)' : ''}</span></div>
  ${more ? MODULE_MORE_CSS : ''}${insideStateLine(ctx)}<div class="module-grid">${cards.join('')}</div>
</div>`;
}

// ── ② 모듈별 키팅 ────────────────────────────────────────────────

/** 자재 행을 품목 → 모듈 순서(첫 등장 순)로 묶는다. */
export function groupByItemModule(materials) {
  const items = new Map();
  materials.forEach((m, index) => {
    const itemKey = m.itemLabel || '';
    if (!items.has(itemKey)) items.set(itemKey, { itemLabel: itemKey, modules: new Map() });
    const modules = items.get(itemKey).modules;
    // B4: moduleKey 가 있으면 그것으로 묶는다 — 이름이 같은 모듈(하부장 여러 칸)이 한 묶음으로 섞이지 않게
    const modKey = m.moduleKey ? `key:${m.moduleKey}` : `name:${m.module || ''}`;
    if (!modules.has(modKey)) modules.set(modKey, { module: m.module || '', moduleKey: m.moduleKey || null, rows: [] });
    modules.get(modKey).rows.push({ row: m, index });
  });
  return [...items.values()].map((it) => ({ itemLabel: it.itemLabel, modules: [...it.modules.values()] }));
}

/** 철물 행이 어느 모듈 것인지 — 경첩 비고의 모듈명, 또는 행의 module 필드. 못 찾으면 null. */
function hardwareModuleName(h) {
  if (h.module) return moduleNameOf(h.module);
  const parsed = parseBoringNote(h);
  if (parsed && parsed.moduleName) return parsed.moduleName;
  return null;
}

/** 라벨 번호 목록 → 글 (12 · 12–14 · 3, 7–9). 이어진 번호는 줄인다. */
function labelRunsText(nos) {
  const sorted = [...new Set(nos)].sort((a, b) => a - b);
  const runs = [];
  for (const n of sorted) {
    const last = runs[runs.length - 1];
    if (last && n === last[1] + 1) last[1] = n;
    else runs.push([n, n]);
  }
  return runs.map(([a, b]) => (a === b ? num(a) : `${num(a)}–${num(b)}`)).join(', ');
}

/** 라벨 칸 — 보이는 것은 번호, 부재 ID 는 data-pid 에만 (인쇄에 안 나오고 찾기 · 시험이 쓴다) */
function labelNoCell(text, pid) {
  return `<span data-pid="${esc(pid)}">${text}</span>`;
}

/** 자재 행의 라벨 칸 — 낱개(`partId#k`)마다 번호 하나. ks 를 주면 그 낱개만 (배치에 없는 부재). */
function rowLabelText(ctx, m, index, ks = null) {
  const base = partIdOf(m, index);
  // 석재 상판은 라벨이 없다 — 상판 업체가 가져온다 (2026-11-05)
  if (isOutsourcedTopRow(m)) return labelNoCell('<span class="muted">상판 업체</span>', base);
  const list = ks || Array.from({ length: qtyOf(m) }, (_, k) => k);
  return labelNoCell(labelRunsText(list.map((k) => ctx.labelNo.get(`${base}#${k}`)).filter(Boolean)), base);
}

/** 조각 id 들 (`partId#k`, 소부품은 partId + 수량) → 라벨 칸 */
export function pieceLabelText(ctx, ids, qty = 0) {
  const nos = [];
  for (const raw of ids) {
    const id = String(raw || '');
    if (ctx.labelNo.has(id)) nos.push(ctx.labelNo.get(id));
    else for (let k = 0; k < qty; k++) { const n = ctx.labelNo.get(`${id}#${k}`); if (n) nos.push(n); }
  }
  return labelNoCell(labelRunsText(nos), ids.join(' '));
}

function partsTable(ctx, rows) {
  const body = rows
    .map(({ row: m, index }) =>
      tr(
        [
          rowLabelText(ctx, m, index),
          esc(m.part || ''),
          `${esc(m.material || '')} ${num(m.thickness)}T`,
          `${num(m.w)} × ${num(m.h)}`,
          num(m.qty),
          swatchChip(ctx, m.finishCode),
          edgeCell(m),
          esc(m.note || ''),
        ],
        ['num', '', '', 'num', 'num', '', '', ''],
      ),
    )
    .join('');
  return `<table class="compact">${thead(
    ['라벨', '부품', '자재', '가로 × 세로', '수량', '마감', '엣지', '비고'],
    ['num', '', '', 'num', 'num', '', '', ''],
  )}<tbody>${body}</tbody></table>`;
}

function hardwareRowsTable(rows) {
  if (rows.length === 0) return '';
  const body = rows
    .map((h) => tr([esc(h.category || ''), esc(h.item || ''), esc(h.spec || ''), num(h.qty), esc(unitNameOf(h.unit)), esc(h.note || '')], ['', '', '', 'num', '', '']))
    .join('');
  return `<table class="compact">${thead(['철물', '품목', '규격', '수량', '단위', '비고'], ['', '', '', 'num', '', ''])}<tbody>${body}</tbody></table>`;
}

/** 키팅 시트 HTML — 종이에는 싣지 않고(2026-11-05) 검증 · 시험용으로만 (모듈마다 판재 · 철물이 제 모듈로 묶이는지) */
export function kittingHtml(doc, snapshot) {
  return kittingSheets(buildContext(doc, snapshot, new Map()));
}

function kittingSheets(ctx) {
  const groups = groupByItemModule(ctx.materials);
  if (groups.length === 0) {
    return `<div class="sheet"><div class="section-title">② 모듈별 키팅</div><div class="muted">자재 행 없음</div></div>`;
  }

  return groups
    .map((g) => {
      const itemHardware = ctx.hardware.filter((h) => !h.itemLabel || !g.itemLabel || h.itemLabel === g.itemLabel);
      const used = new Set();
      const blocks = g.modules.map((mod) => {
        const name = moduleNameOf(mod.module);
        const hw = itemHardware.filter((h) => {
          if (used.has(h)) return false;
          // B4: 키가 양쪽에 있으면 키로만 — 같은 이름의 다른 모듈로 새지 않는다
          if (h.moduleKey && mod.moduleKey) {
            if (h.moduleKey !== mod.moduleKey) return false;
          } else {
            const hn = hardwareModuleName(h);
            if (hn === null || hn !== name || name === '') return false;
          }
          used.add(h);
          return true;
        });
        const qtySum = mod.rows.reduce((s, { row }) => s + (Number(row.qty) || 0), 0);
        return `
  <div class="kit-module">
    <div class="sub-title">${esc(mod.module || '(모듈 미지정)')} <span class="muted">부재 ${num(mod.rows.length)}종 · ${num(qtySum)}장</span></div>
    ${partsTable(ctx, mod.rows)}
    ${hardwareRowsTable(hw)}
  </div>`;
      });
      const rest = itemHardware.filter((h) => !used.has(h));
      const restBlock = rest.length
        ? `<div class="kit-module"><div class="sub-title">기타 철물 <span class="muted">모듈 미지정</span></div>${hardwareRowsTable(rest)}</div>`
        : '';
      return `
<div class="sheet">
  <div class="section-title">② 모듈별 키팅 — ${esc(g.itemLabel || '품목')}</div>
  ${blocks.join('')}
  ${restBlock}
</div>`;
    })
    .join('');
}

// ── ③ 재단·엣지 지시서 (사내 재단 — 본체·뒷판) ───────────────────

export function fmtPct(v) {
  const n = Number(v);
  return Number.isFinite(n) ? `${(n * 100).toFixed(1)}%` : '-';
}

/**
 * 부재 기준 변(L/R = 세로 h 변, T/B = 가로 w 변) → 원판 위에 그려진 변.
 * 회전 조각은 발자국이 h×w 다 — 시계 방향 90° 로 본다: 부재 L → 위, T → 오른쪽, R → 아래, B → 왼쪽.
 * 길이가 맞는 변끼리 옮기는 것이라 어느 쪽으로 돌렸는지와 무관하게 "어느 길이의 변에 몇 개" 는 같다.
 */
export function drawnEdges(edges, rot) {
  const e = edges || {};
  if (!rot) return { L: !!e.L, R: !!e.R, T: !!e.T, B: !!e.B };
  return { T: !!e.L, R: !!e.T, B: !!e.R, L: !!e.B };
}

/**
 * 배치 축소판. 트림 영역은 회색, 조각은 흰 사각형 + 부품명 (+ partId, 자리가 있을 때).
 * opts.edgeOf(piece) → { edges, edgeT } 를 주면 붙일 변을 안쪽에 굵게 그린다 —
 * 0.6 은 굵은 실선, 1.0 은 이중선 (흑백 인쇄에서도 구분되게 선 모양으로).
 * opts.labelNoOf(piece) → 번호를 주면 조각 왼쪽 위에 라벨 번호를 적는다.
 */
export function sheetSvg(sheet, opts = {}) {
  const W = Number(sheet.size && sheet.size.w) || 0;
  const H = Number(sheet.size && sheet.size.h) || 0;
  if (W <= 0 || H <= 0) return '';
  const trim = Number.isFinite(Number(sheet.trim)) ? Number(sheet.trim) : 10;
  const parts = Array.isArray(sheet.parts) ? sheet.parts : [];
  const strokeW = Math.max(2, Math.round(W / 400));
  const ew = Math.max(12, Math.round(W / 80)); // 엣지 표시 굵기
  const edgeOf = typeof opts.edgeOf === 'function' ? opts.edgeOf : null;
  const labelNoOf = typeof opts.labelNoOf === 'function' ? opts.labelNoOf : null;

  const edgeLines = (x, y, pw, ph, sides, thick) => {
    const seg = (o) => {
      const out = [];
      if (sides.T) out.push([x, y + o, x + pw, y + o]);
      if (sides.B) out.push([x, y + ph - o, x + pw, y + ph - o]);
      if (sides.L) out.push([x + o, y, x + o, y + ph]);
      if (sides.R) out.push([x + pw - o, y, x + pw - o, y + ph]);
      return out;
    };
    const lines = thick
      ? [...seg(ew * 0.3), ...seg(ew * 1.1)].map((l) => [...l, ew * 0.45])
      : seg(ew / 2).map((l) => [...l, ew]);
    return lines
      .map(([x1, y1, x2, y2, sw]) => `<line class="edge-mark" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#000" stroke-width="${sw}"/>`)
      .join('');
  };

  const rects = parts
    .map((p) => {
      const pw = Number(p.rot ? p.h : p.w) || 0;
      const ph = Number(p.rot ? p.w : p.h) || 0;
      const x = Number(p.x) || 0;
      const y = Number(p.y) || 0;
      if (pw <= 0 || ph <= 0) return '';
      const fs = Math.max(26, Math.min(56, Math.round(Math.min(pw, ph) * 0.32)));
      const name = String(p.part || '');
      const id = String(p.partId || '');
      const cx = x + pw / 2;
      const lines = [];
      if (name && pw >= name.length * fs * 0.95 && ph >= fs * 1.2) lines.push(name);
      if (id && pw >= id.length * fs * 0.58 && ph >= fs * (lines.length ? 2.6 : 1.2)) lines.push(id);
      const text = lines
        .map((t, i) => {
          const y0 = y + ph / 2 + (i - (lines.length - 1) / 2) * fs * 1.15 + fs * 0.35;
          return `<text x="${cx}" y="${y0}" font-size="${fs}" text-anchor="middle" font-family="Consolas, monospace">${esc(t)}</text>`;
        })
        .join('');
      const info = edgeOf ? edgeOf(p) : null;
      const marks = info ? edgeLines(x, y, pw, ph, drawnEdges(info.edges, p.rot), Number(info.edgeT) >= 1) : '';
      const no = labelNoOf ? labelNoOf(p) : null;
      const noText = no && pw >= fs * 2.2 && ph >= fs * 1.6
        ? `<text x="${x + ew * 1.8}" y="${y + ew * 1.4 + fs * 0.8}" font-size="${fs}" font-weight="700" font-family="Consolas, monospace">${num(no)}</text>`
        : '';
      return `<rect x="${x}" y="${y}" width="${pw}" height="${ph}" fill="#fff" stroke="#000" stroke-width="${strokeW}"/>${marks}${text}${noText}${p.rot ? `<text x="${x + pw - fs * 0.9}" y="${y + fs}" font-size="${fs}" fill="#444">↻</text>` : ''}`;
    })
    .join('');

  return (
    `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges">` +
    `<rect x="0" y="0" width="${W}" height="${H}" fill="#d9d9d9"/>` +
    `<rect x="${trim}" y="${trim}" width="${Math.max(0, W - trim * 2)}" height="${Math.max(0, H - trim * 2)}" fill="#f3f3f3"/>` +
    rects +
    '</svg>'
  );
}

/** 조각 → 자재 행 (partId#k 의 partId 로). 못 찾으면 null — 엣지 표시 없이 그린다. */
export function rowOfPiece(ctx, piece) {
  const hit = ctx.rowById.get(pieceBaseId(piece && piece.partId));
  return hit ? hit.row : null;
}

/**
 * 재단기 화면대로 놓은 원장 — 화면의 「길이」(먼저 나누는 변)가 가로다 (2026-11-18 사장님 화면 사진).
 *   길이가 원장의 세로 변이면 가로 · 세로를 맞바꾼다: 조각 자리 x ↔ y, 눕힘이 뒤집힌다 (엣지는 길이가 맞는 변끼리 옮겨진다 — drawnEdges).
 */
export function screenSheetOf(sheet, file) {
  const w = Number(sheet.size && sheet.size.w);
  const h = Number(sheet.size && sheet.size.h);
  if (!file || !(w > 0) || !(h > 0) || w === h || Number(file.length) !== h) return sheet;
  return {
    ...sheet,
    size: { w: h, h: w },
    parts: (Array.isArray(sheet.parts) ? sheet.parts : []).map((p) => ({ ...p, x: p.y, y: p.x, rot: !p.rot })),
  };
}

/** 그 원장의 재단기 파일 (cutPlan.cnc — 플래너가 CNC 파일을 만들 때의 이름 · 화면 값) — { file, problem } */
export function cncOf(ctx, sheet) {
  const cnc = ctx.cutPlan && ctx.cutPlan.cnc && typeof ctx.cutPlan.cnc === 'object' ? ctx.cutPlan.cnc : null;
  if (!cnc) return { has: false, file: null, problem: null };
  const file = (Array.isArray(cnc.files) ? cnc.files : []).find((f) => f && Array.isArray(f.sheetNos) && f.sheetNos.includes(sheet.no)) || null;
  const problem = (Array.isArray(cnc.problems) ? cnc.problems : []).find((p) => p && p.sheetNo === sheet.no) || null;
  return { has: true, file, problem };
}

/** 원장 머리의 재단기 파일 글 — 그림 묶음 판이 있는 문서만. 외주로 가는 원장(참고 그림)에는 적지 않는다 */
function cncLine(ctx, sheet, { file, problem, has }) {
  if (!ctx.drawingVersion) return '';
  if (file) {
    const others = file.sheetNos.filter((n) => n !== sheet.no);
    return `<div class="cut-file">재단기 파일 <b class="mono">${esc(file.name)}</b> · 길이 ${num(file.length)} × 넓이 ${num(file.width)} · 선재단 ${num(file.lead)}${others.length ? ` · 같은 파일 — 시트 ${others.map((n) => `#${num(n)}`).join(' ')}` : ''}</div>`;
  }
  if (problem) return `<div class="cut-file warn">재단기 파일 없음 — ${esc(problem.reason || '')}</div>`;
  if (!has && ctx.plannerDesign) return '<div class="cut-file warn">재단기 파일 이름 없음 — 플래너에서 다시 보내고 지시서를 다시 내 주세요</div>';
  return '';
}

function cutSheetBlock(ctx, rawSheet, labelNo, { reference = false } = {}) {
  const cnc = reference ? { has: false, file: null, problem: null } : cncOf(ctx, rawSheet);
  // 재단기 파일이 있는 원장은 재단기 화면대로 (길이 가로 · 넓이 세로) — 그림과 표의 자리가 같다
  const sheet = ctx.drawingVersion ? screenSheetOf(rawSheet, cnc.file) : rawSheet;
  const parts = Array.isArray(sheet.parts) ? sheet.parts : [];
  const rows = parts
    .map((p) => {
      const m = rowOfPiece(ctx, p);
      const no = labelNo.get(p.partId);
      return tr(
        [
          labelNoCell(no ? num(no) : '', p.partId || ''),
          esc(p.part || ''),
          `${num(p.w)} × ${num(p.h)}`,
          num(p.x),
          num(p.y),
          p.rot ? '↻' : '-',
          m ? `${edgeSvg(rowEdges(m))}${edgeText(m)}` : '<span class="muted">행 미확인</span>',
          m ? esc(m.note || '') : '',
        ],
        ['num', '', 'num', 'num', 'num', '', '', ''],
      );
    })
    .join('');
  const layout = sheet.layout && sheet.layout.stack > 1 ? ` · 겹침 ${num(sheet.layout.stack)}장 중 ${num(sheet.layout.index)}` : '';
  const svg = sheetSvg(sheet, {
    edgeOf: (p) => {
      const m = rowOfPiece(ctx, p);
      return m ? { edges: rowEdges(m), edgeT: m.edgeT } : null;
    },
    labelNoOf: (p) => labelNo.get(p.partId) || null,
  });
  return `
  <div class="cut-head">
    <b>시트 #${num(sheet.no)}</b> ${esc(sheet.material || '')} ${num(sheet.thickness)}T · ${esc(sheet.partClass || '')}${sheet.color ? ` · ${esc(sheet.color)}` : ''}
    · 원판 ${num(sheet.size && sheet.size.w)} × ${num(sheet.size && sheet.size.h)} · 조각 ${num(parts.length)} · 수율 ${fmtPct(sheet.yield)}${layout}
    ${reference ? '' : `<span class="checks">${itemsFor(ctx.checkList, 'cut', 'sheet').map((x) => `${esc(x.short || x.label)} ☐`).join(' ')}</span>`}
  </div>${reference ? '' : cncLine(ctx, rawSheet, cnc)}
  <div class="cut-sheet">
    <div class="cut-svg">${svg}</div>
    <div class="cut-parts">
      <table class="compact">${thead(['라벨', '부품', 'w × h', 'x', 'y', '회전', '엣지 (두께 · 변 길이×개수)', '비고'], ['num', '', 'num', 'num', 'num', '', '', ''])}<tbody>${rows}</tbody></table>
    </div>
  </div>`;
}

/** 배치가 없을 때의 폴백 — 자재 재단 목록 (+ 엣지). ks = 그 행에서 실을 낱개 (배치에 없는 부재), 없으면 전부. */
export function flatMaterialTable(ctx, rows) {
  const body = rows
    .map(({ row: m, index, ks }) =>
      tr(
        [
          rowLabelText(ctx, m, index, ks),
          esc(m.itemLabel || ''),
          esc(m.module || ''),
          esc(m.part || ''),
          esc(m.material || ''),
          num(m.thickness),
          num(m.w),
          num(m.h),
          num(m.qty),
          `${edgeSvg(rowEdges(m))}${edgeText(m)}`,
          esc(m.note || ''),
        ],
        ['num', '', '', '', '', 'num', 'num', 'num', 'num', '', ''],
      ),
    )
    .join('');
  return `<table class="compact">${thead(
    ['라벨', '품목', '모듈', '부품', '자재', '두께', '가로', '세로', '수량', '엣지', '비고'],
    ['num', '', '', '', '', 'num', 'num', 'num', 'num', '', ''],
  )}<tbody>${body}</tbody></table>`;
}

/**
 * 배치에 없는 사내 부재 — 시트 조각 · 소부품 · 미배치 어디에도 없는 `partId#k`.
 * 배치와 자재표가 어긋나면(옛 스냅샷, 손으로 고친 행) 부재가 재단 종이에서 조용히 빠지지 않게 따로 싣는다.
 * 반환: [{ row, index, missing: [k…] }] (순수, 시험용으로 노출)
 */
/**
 * 재고 밴드 조각 (재단 배치 bandStock — 2026-11-20 소부품 「빼기」) — [{ color, no(본 번호), used, pieces [{ partId, part, len }] }] 를 본 차례로.
 *   없으면 빈 배열 (옛 배치 · 더하기 팩토리)
 */
export function bandCutsOf(plan) {
  const bs = plan && plan.bandStock && typeof plan.bandStock === 'object' ? plan.bandStock : null;
  if (!bs || !Array.isArray(bs.groups)) return [];
  const out = [];
  bs.groups.forEach((g) => (g && Array.isArray(g.cuts) ? g.cuts : []).forEach((c, i) => {
    if (!c || !Array.isArray(c.pieces)) return;
    out.push({ color: g.color == null ? '' : String(g.color), no: Number(c.no) || i + 1, used: Number(c.used) || 0, pieces: c.pieces.filter((p) => p && typeof p.partId === 'string') });
  }));
  return out;
}

export function uncoveredInHouse(materials, plan, proc = DEFAULT_PROCESSING) {
  if (!plan || !Array.isArray(plan.sheets)) return [];
  const covered = new Set();
  for (const s of plan.sheets) for (const p of Array.isArray(s.parts) ? s.parts : []) covered.add(String(p.partId));
  for (const u of Array.isArray(plan.unallocated) ? plan.unallocated : []) {
    for (const id of Array.isArray(u.partIds) ? u.partIds : []) covered.add(String(id));
  }
  for (const sp of Array.isArray(plan.smallParts) ? plan.smallParts : []) {
    const q = qtyOf(sp);
    for (let k = 0; k < q; k++) covered.add(`${sp.partId}#${k}`);
  }
  // 재고 밴드에서 꺼내는 조각 — 배치에 있는 것으로 본다
  for (const c of bandCutsOf(plan)) for (const p of c.pieces) covered.add(String(p.partId));
  const out = [];
  materials.forEach((row, index) => {
    if (rowRouteOf(row, proc) !== 'in') return;
    const base = partIdOf(row, index);
    const missing = [];
    for (let k = 0; k < qtyOf(row); k++) if (!covered.has(`${base}#${k}`)) missing.push(k);
    if (missing.length) out.push({ row, index, missing });
  });
  return out;
}

function edgeTotalsTable(rows) {
  const totals = edgeTotals(rows);
  if (totals.length === 0) return '<div class="muted">엣지 붙일 부재 없음</div>';
  const body = totals
    .map((g) => tr([fmtEdgeT(g.edgeT), g.code ? `<span class="mono">${esc(g.code)}</span>` : '몸통 기본', num(g.parts), fmtMeters(g.mm)], ['num', '', 'num', 'num']))
    .join('');
  return `<table class="compact">${thead(['두께', '엣지 코드', '부재 수', '길이'], ['num', '', 'num', 'num'])}<tbody>${body}</tbody></table>`;
}

/** vendor: 외주처용 판 — 사내 안내(도어재 행방·알바 메모)를 빼고 제목을 바꾼다. 부재·배치·엣지는 같다. */
/**
 * 주문 확인 칸 — 정본 목록(check-items.js)의 주문 범위 항목 (시작 전 · 끝). 조건(confirm · outlet)은 동결본으로 거른다. 없으면 빈 글.
 */
export function orderChecksBlock(ctx, role) {
  // 특별 지시 항목(note)은 빨간 상자에 있다 — 여기서는 빼고
  const list = itemsFor(ctx.checkList, role, 'order').filter((x) => !x.note && x.paper !== 'sign' && itemApplies(x, null, ctx.snapshot, ctx.cutPlan));
  if (!list.length) return '';
  const line = (xs) => xs.map((x) => `${esc(x.label)}${x.must ? '' : ' <span class="muted">(권장)</span>'}${x.photo === 'need' ? ' <span class="muted">· 사진</span>' : ''} ☐`).join(' &nbsp; ');
  const start = list.filter((x) => x.at === 'start');
  const end = list.filter((x) => x.at === 'end');
  const other = list.filter((x) => x.at !== 'start' && x.at !== 'end');
  return `<div class="order-checks" style="margin:4px 0 8px;padding:4px 6px;border:1px solid #999;font-size:9.5pt;line-height:1.7"><b>주문 확인</b>${start.length ? ` <span class="muted">시작 전</span> ${line(start)}` : ''}${other.length ? ` ${line(other)}` : ''}${end.length ? ` <span class="muted">끝</span> ${line(end)}` : ''}</div>`;
}

function cutSheets(ctx, { vendor = false } = {}) {
  const counts = workCounts(ctx);
  const labelNo = ctx.labelNo;
  const proc = ctx.processing || DEFAULT_PROCESSING;
  const inHouse = ctx.materials
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => routeOf(ctx, row) === 'in');
  const outsourced = ctx.materials
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => routeOf(ctx, row) === 'cut');
  // 2026-10-20 사장님 "재단 외주, 조립 사내" — 외주처 미정이라 업체 이름 없이 적는다.
  //   가공 구분으로 몸통 · 뒷판을 외주로 돌린 판이 섞이면 묶음 이름만 「재단 외주」로 (2026-11-19)
  const outsourcedQty = num(outsourced.reduce((s, x) => s + qtyOf(x.row), 0));
  const outsourcedTitle = outsourced.every(({ row }) => isOutsourcedCutRow(row))
    ? `MDF 18T 재단 외주 <span class="muted">밥솥장·홈카페장·오픈장 몸통 ${outsourcedQty}장 — 사내에서 자르지 않는다 · 입고 후 사내 조립</span>`
    : `재단 외주 <span class="muted">${outsourcedQty}장 — 사내에서 자르지 않는다 · 입고 후 사내 조립</span>`;
  const outsourcedBlock = outsourced.length
    ? `<div class="sub-title">${outsourcedTitle}</div>${flatMaterialTable(ctx, outsourced)}`
    : '';
  const doorNote = !vendor && counts.doorRows.length
    ? `<div class="muted">도어재 ${num(counts.doorRows.reduce((s, m) => s + qtyOf(m), 0))}장${counts.doorSheets ? ` (원장 ${num(counts.doorSheets.length)}장)` : ''} 은 외주 — ⑩ 도어재 발주서.</div>`
    : '';
  const totalsBlock = `<div class="sub-title">엣지 합계 <span class="muted">${vendor ? '두께 · 엣지 코드별' : '사내 재단 부재 — 알바가 롤을 미리 챙긴다'}</span></div>${edgeTotalsTable(counts.inHouseRows)}`;
  const title = vendor ? '재단·엣지 목록' : '③ 재단·엣지 지시서';

  const plan = ctx.cutPlan;
  if (!plan) {
    return `
<div class="sheet">
  <div class="section-title">${title}</div>
  <div class="warn">재단 배치 없음 (스냅샷 재발행 필요) — 배치 없이 자재 목록만 싣는다.</div>
  ${inHouse.length ? flatMaterialTable(ctx, inHouse) : ''}
  ${doorNote}
  ${outsourcedBlock}
  ${totalsBlock}
</div>`;
  }

  const sheets = counts.inHouseSheets;
  const sheetNos = new Set(sheets.map((s) => s.no));
  const byMatMap = new Map();
  for (const s of sheets) {
    const k = `${s.material || ''}_${s.thickness ?? ''}`;
    byMatMap.set(k, (byMatMap.get(k) || 0) + 1);
  }
  const byMat = [...byMatMap.entries()].map(([k, v]) => `${esc(k)} ${num(v)}장`).join(' · ');

  const offcuts = (Array.isArray(plan.offcuts) ? plan.offcuts : []).filter((o) => sheetNos.has(o.sheetNo));
  const offRowsOf = (list) => list
    .map((o) => tr([num(o.sheetNo), o.kind === 'strip' ? '스트립 잔여' : '원판 잔여', `${num(o.w)} × ${num(o.h)}`, num(o.x), num(o.y), num(o.free)], ['num', '', 'num', 'num', 'num', 'num']))
    .join('');
  // 사내에서 자르는 소부품만 — 그 행의 가공 구분대로 (행을 못 찾으면 부재 구분으로)
  const inByClass = (x) => proc[processingKeyOfClass(x.partClass || partClassOf(x.part, x.thickness))] === 'in';
  const smalls = (Array.isArray(plan.smallParts) ? plan.smallParts : []).filter((s) => {
    const hit = ctx.rowById.get(s.partId);
    return hit ? routeOf(ctx, hit.row) === 'in' : inByClass(s);
  });
  const smallRowsOf = (list) => list
    .map((s) => {
      const hit = ctx.rowById.get(s.partId);
      return tr([pieceLabelText(ctx, [s.partId], qtyOf(s)), esc(s.part || ''), `${esc(s.material || '')} ${num(s.thickness)}T`, `${num(s.w)} × ${num(s.h)}`, num(s.qty), hit ? edgeText(hit.row) : '', hit ? esc(hit.row.note || '') : ''], ['num', '', '', 'num', 'num', '', '']);
    })
    .join('');
  const missingRows = uncoveredInHouse(ctx.materials, plan, proc);
  const unalloc = (Array.isArray(plan.unallocated) ? plan.unallocated : []).filter((u) => {
    const ids = Array.isArray(u.partIds) ? u.partIds : [];
    if (!ids.length) return inByClass(u);
    return ids.some((id) => {
      const m = rowOfPiece(ctx, { partId: id });
      return m ? routeOf(ctx, m) === 'in' : inByClass(u);
    });
  });
  const unRowsOf = (list) => list
    .map((u) => tr([pieceLabelText(ctx, Array.isArray(u.partIds) ? u.partIds : []), esc(Array.isArray(u.parts) ? u.parts.join(', ') : ''), `${esc(u.material || '')} ${num(u.thickness)}T`, `${num(u.w)} × ${num(u.h)}`, num(u.qty)], ['num', '', '', 'num', 'num']))
    .join('');
  const smallTable = (rows) => `<div class="sub-title">소부품 (원판 미배치 — 잔재에서 뽑는다)</div><table class="compact">${thead(['라벨', '부품', '자재', 'w × h', '수량', '엣지', '비고'], ['num', '', '', 'num', 'num', '', ''])}<tbody>${rows}</tbody></table>`;
  const unTable = (rows) => `<div class="sub-title">미배치 (원판 초과)</div><div class="warn">원판보다 큰 부재가 있다 — 별도 재단.</div><table class="compact">${thead(['라벨', '부품', '자재', 'w × h', '수량'], ['num', '', '', 'num', 'num'])}<tbody>${rows}</tbody></table>`;

  // 원장 묶음(자재 · 두께 · 부재 구분)마다 따로 — 2026-11-05 사장님 메모 「부재 종류마다」 → 「원장 묶음마다 따로」 · 「그림 또는 표로 볼 수 있도록 버튼」.
  //   묶음마다 새 쪽에서 시작하고, 화면에서는 [그림] [표] [둘 다] · [이 묶음만 인쇄] (인쇄에는 단추가 안 나온다 — CUT_VIEW_SCRIPT)
  const groups = [];
  for (const s of sheets) {
    const key = `${s.material || ''}|${s.thickness ?? ''}|${s.partClass || ''}`;
    let g = groups.find((x) => x.key === key);
    if (!g) { g = { key, material: s.material, thickness: s.thickness, partClass: s.partClass, sheets: [] }; groups.push(g); }
    g.sheets.push(s);
  }
  const classOfPiece = (x) => x.partClass || partClassOf(x.part, x.thickness);
  const inGroup = (g, x) => x.material === g.material && Number(x.thickness) === Number(g.thickness) && classOfPiece(x) === g.partClass;
  const groupBlock = (g, gi) => {
    const nos = new Set(g.sheets.map((s) => s.no));
    const offRows = offRowsOf(offcuts.filter((o) => nos.has(o.sheetNo)));
    const smallRows = smallRowsOf(smalls.filter((s) => inGroup(g, s)));
    const unRows = unRowsOf(unalloc.filter((u) => inGroup(g, u)));
    const pieces = g.sheets.reduce((n, s) => n + (Array.isArray(s.parts) ? s.parts.length : 0), 0);
    return `
  <div class="cut-group${gi ? ' cut-group-next' : ''}" id="cut-group-${gi}" data-group="${gi}" data-view="both">
    <div class="cut-group-head">
      <b>${esc(g.material || '')} ${num(g.thickness)}T · ${esc(g.partClass || '')}</b> <span class="muted">원장 ${num(g.sheets.length)}장 · 조각 ${num(pieces)}</span>
      <span class="cut-btns no-print" role="group" aria-label="보기"><button type="button" data-cut-view="draw" aria-pressed="false">그림</button><button type="button" data-cut-view="table" aria-pressed="false">표</button><button type="button" data-cut-view="both" aria-pressed="true">둘 다</button><button type="button" data-cut-print="${gi}">이 묶음만 인쇄</button></span>
    </div>
    ${g.sheets.map((s) => cutSheetBlock(ctx, s, labelNo)).join('')}
    ${offRows ? `<div class="sub-title">잔재 (60mm 이상)</div><table class="compact">${thead(['시트', '종류', 'w × h', 'x', 'y', '남는 쪽'], ['num', '', 'num', 'num', 'num', 'num'])}<tbody>${offRows}</tbody></table>` : ''}
    ${smallRows ? smallTable(smallRows) : ''}
    ${unRows ? unTable(unRows) : ''}
  </div>`;
  };
  // 도어재 원장 — 외주로 가는 원장도 재단 그림을 싣는다 (2026-11-19 사장님 「재단: 도어재 원장 재단 그림」 — 참고용, 사내에서 자르지 않는다).
  //   그림 묶음 판이 있는 문서의 사내용 종이에만. 내수로 하면 위 묶음에 들어 있다
  const doorRef = !vendor && ctx.drawingVersion && counts.doorSheets && counts.doorSheets.length
    ? `
  <div class="cut-group cut-group-next" id="cut-group-door" data-group="door" data-view="both">
    <div class="cut-group-head"><b>도어재 원장</b> <span class="muted">외주 · 참고 — 원장 ${num(counts.doorSheets.length)}장 · 사내에서 자르지 않는다</span></div>
    ${counts.doorSheets.map((s) => cutSheetBlock(ctx, s, labelNo, { reference: true })).join('')}
  </div>`
    : '';
  // 재고 밴드에서 꺼낼 것 (2026-11-20 소부품 「빼기」 — 사장님 「빼기는 밴드 재고 운영, 60*2440의 밴드」) — 색마다 본 수, 본마다 자를 길이 · 라벨 번호.
  //   사내에서 쓰는 부재만 (그 행의 가공 구분대로). 외주처 종이에는 없다
  const bandStock = !vendor && plan.bandStock && typeof plan.bandStock === 'object' ? plan.bandStock : null;
  const bandCuts = bandStock ? bandCutsOf(plan).map((c) => ({ ...c, pieces: c.pieces.filter((p) => { const m = rowOfPiece(ctx, p); return m ? routeOf(ctx, m) === 'in' : true; }) })).filter((c) => c.pieces.length) : [];
  const bandColors = [...new Set(bandCuts.map((c) => c.color))];
  const bandBlock = bandCuts.length
    ? `
  <div class="sub-title">밴드 재고에서 꺼낼 것 <span class="muted">${esc(bandStock.material || '')} ${num(bandStock.thickness)}T · ${num(bandStock.width)} × ${num(bandStock.length)} 본 · ${bandColors.map((c) => `${esc(c || '색 없음')} ${num(bandCuts.filter((x) => x.color === c).length)}본`).join(' · ')} — 원장에서 켜지 않는다</span></div>
  <table class="compact">${thead(['색', '본', '자를 것 (라벨 · 부품 · 길이)', '쓴 길이'], ['', 'num', '', 'num'])}<tbody>${bandCuts
    .map((c) => tr([esc(c.color || '색 없음'), num(c.no), c.pieces.map((p) => `${pieceLabelText(ctx, [p.partId])} ${esc(p.part || '')} ${num(p.len)}`).join(' · '), num(c.used)], ['', 'num', '', 'num']))
    .join('')}</tbody></table>`
    : '';
  // 그 자재 · 두께 원장이 없는 소부품 · 미배치 — 맨 뒤에 한 번
  const loneSmall = smallRowsOf(smalls.filter((s) => !groups.some((g) => inGroup(g, s))));
  const loneUn = unRowsOf(unalloc.filter((u) => !groups.some((g) => inGroup(g, u))));
  const tabs = groups.length > 1
    ? `<div class="cut-tabs no-print">${groups.map((g, gi) => `<a href="#cut-group-${gi}">${esc(g.material || '')} ${num(g.thickness)}T · ${esc(g.partClass || '')} ${num(g.sheets.length)}장</a>`).join('')}</div>`
    : '';

  return `
<div class="sheet">
  <div class="section-title">${title} <span class="muted">사내 원판 ${num(sheets.length)}장${byMat ? ` (${byMat})` : ''} · 톱날 ${num(plan.kerf)} · 트림 ${num(plan.trim)}</span></div>
  <div class="muted">굵은 실선 = 엣지 0.6 · 이중선 = 엣지 1.0 · 선 없음 = 엣지 없음 · 굵은 숫자 = 라벨 번호${ctx.labelOrder === 'cut' ? ' (재단 차례 — 원장 1 조각부터)' : ''}. 표의 변 길이는 부재 기준 (회전해도 같다).</div>
  ${doorNote}
  ${tabs}
  ${vendor ? '' : orderChecksBlock(ctx, 'cut')}${groups.map(groupBlock).join('')}${doorRef}${bandBlock}
  ${loneSmall ? smallTable(loneSmall) : ''}
  ${loneUn ? unTable(loneUn) : ''}
  ${outsourcedBlock}
  ${missingRows.length ? `<div class="sub-title">배치에 없는 부재</div><div class="warn">재단 배치와 자재표가 어긋난다 (스냅샷 재발행 권장) — 아래 부재는 목록대로 따로 재단.</div>${flatMaterialTable(ctx, missingRows.map(({ row, index, missing }) => ({ row: { ...row, qty: missing.length }, index, ks: missing })))}` : ''}
  ${totalsBlock}
</div>`;
}

// ── 엣지 — 부재마다 붙일 변 ──────────────────────────────────────

/** 엣지 카드의 부재 앞모습 축척 — 그림 값 (긴 부재도 한 칸에) */
const EDGE_CARD_SCALE = 0.1;

/**
 * 엣지 그림 쪽 — 사내에서 자르는 부재마다 앞모습에 엣지 붙일 변을 굵게 (2026-11-19 사장님 「엣지: 부재마다 엣지 붙는 변 그림(재단 그림과 같은 번호)」).
 *   재단 꾸러미 끝에 붙는다 (엣지는 재단 꾸러미에 합쳐 둔 것 그대로 — 엣지 기사도 이 꾸러미를 연다).
 *   원장 묶음(자재 · 두께 · 부재 구분)마다 라벨 번호 차례로 — 재단 지시서와 같은 묶음 · 같은 번호. 엣지가 없는 부재는 그리지 않고 수만 적는다.
 */
function edgeSheets(ctx) {
  const title = '엣지 — 부재마다 붙일 변';
  const rows = ctx.materials.map((row, index) => ({ row, index })).filter(({ row }) => routeOf(ctx, row) === 'in');
  if (!rows.length) return '';
  const edged = (m) => { const e = rowEdges(m) || {}; return !!(e.L || e.R || e.T || e.B); };
  const groups = new Map();
  rows.forEach((r) => {
    const m = r.row;
    const partClass = partClassOfRow(m);
    const key = `${m.material || ''}|${m.thickness ?? ''}|${partClass}`;
    if (!groups.has(key)) groups.set(key, { material: m.material, thickness: m.thickness, partClass, list: [] });
    groups.get(key).list.push(r);
  });
  const firstNo = ({ row, index }) => ctx.labelNo.get(`${partIdOf(row, index)}#0`) || Number.MAX_SAFE_INTEGER;
  const blocks = [...groups.values()]
    .map((g) => {
      const list = g.list.filter(({ row }) => edged(row)).sort((a, b) => firstNo(a) - firstNo(b));
      const none = g.list.length - list.length;
      const cards = list
        .map(({ row: m, index }) => `<div class="door-card">${doorDrawingSvg(m, null, EDGE_CARD_SCALE)}<div class="door-cap"><b>${rowLabelText(ctx, m, index)}</b> ${esc(m.part || '')} × ${num(m.qty)} · ${esc(moduleNameOf(m.module) || m.module || '')}<br>${edgeText(m)}</div></div>`)
        .join('');
      return `
  <div class="sub-title">${esc(g.material || '')} ${num(g.thickness)}T · ${esc(g.partClass)} <span class="muted">엣지 붙일 부재 ${num(list.length)}종${none ? ` · 엣지 없음 ${num(none)}종` : ''}</span></div>
  ${cards ? `<div class="door-grid">${cards}</div>` : ''}`;
    })
    .join('');
  return `
<div class="sheet">
  <div class="section-title">${title} <span class="muted">굵은 변 = 엣지 붙일 변 · 굵은 숫자 = 라벨 번호 (재단 그림과 같다) · 치수 mm</span></div>
  ${blocks}
</div>`;
}

/** 엣지 그림 쪽 — 그림 묶음 판이 있는 문서만 (옛 문서의 꾸러미는 바이트 그대로) */
const edgePages = (ctx) => (ctx.drawingVersion ? edgeSheets(ctx) : '');

// ── ④ 철물·체결구 ────────────────────────────────────────────────

/** 부자재 목록 — 분류별로 묶는다. */
function hardwareSheet(ctx) {
  const hardware = ctx.hardware;
  if (hardware.length === 0) return '';

  const groups = new Map();
  for (const h of hardware) {
    const key = h.category || '기타';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(h);
  }

  const blocks = [...groups.entries()]
    .map(([category, rows]) => {
      const body = rows
        .map((h) =>
          tr(
            [esc(h.itemLabel || ''), esc(hardwareShownOf(h, ctx.hardwareSuppliers).item), esc(hardwareShownOf(h, ctx.hardwareSuppliers).maker || h.manufacturer || ''), esc(h.spec || ''), num(h.qty), esc(unitNameOf(h.unit)), esc(h.note || '')],
            ['', '', '', '', 'num', '', ''],
          ),
        )
        .join('');
      const total = rows.reduce((s, h) => s + (Number(h.qty) || 0), 0);
      return `
  <div class="sub-title">${esc(category)} <span class="muted">${num(rows.length)}건 · ${num(total)}</span></div>
  <table class="compact">
    ${thead(['품목', '철물', '제조사', '규격', '수량', '단위', '비고'], ['', '', '', '', 'num', '', ''])}
    <tbody>${body}</tbody>
  </table>`;
    })
    .join('');

  return `
<div class="sheet">
  <div class="section-title">④ 철물·체결구 (${num(hardware.length)}건)</div>
  ${blocks}
</div>`;
}

// ── 경첩 보링 (⑩ 도어재 발주서가 읽는다) ─────────────────────────

/** 경첩 행 → 보링 표 행들 (순수, 시험용으로 노출). */
export function boringRows(materials, hardware) {
  const out = [];
  for (const h of hardware) {
    const parsed = parseBoringNote(h);
    if (!parsed) continue;
    const doors = doorRowsForHinge(materials, h);
    const doorH = doorHeightFromBoring(parsed.positions);
    const base = {
      itemLabel: h.itemLabel || '',
      moduleName: parsed.moduleName,
      count: parsed.positions.length,
      positions: parsed.positions,
      hingeQty: Number(h.qty) || null,
      spec: h.spec || '',
      side: h.boringSide || null, // B4: 'top' = 플랩 — 도어 폭 변(천판 쪽)
      warn: (String(h.note || '').match(/\[확인 필요\].*/) || [null])[0], // 짧은 도어 컵 간격 등 — 발주서에 그대로 보인다
    };
    if (doors.length === 0) {
      out.push({ ...base, partId: null, doorH, qty: null });
      continue;
    }
    for (const { row, index } of doors) {
      out.push({ ...base, partId: partIdOf(row, index), doorH: Number(row.h) || doorH, qty: Number(row.qty) || null });
    }
  }
  return out;
}

// ── ⑥ 조립 순서 체크 ─────────────────────────────────────────────

/** 공장 단계 — 각자 자기 작업을 스스로 검수한다. 보링 공정은 없다 (컵 보링은 도어 외주). 정본은 src/work/check-items.js (v0 = 이 칸들). */
export const ASSEMBLY_STEPS = itemsFor({ roles: CHECK_LISTS.v0 }, 'assembly', 'module').map((x) => x.label);

function assemblySheet(ctx) {
  const box = '☐';
  const na = '—';
  const steps = itemsFor(ctx.checkList, 'assembly', 'module');
  const rows = ctx.items.flatMap((item, i) => {
    const label = itemLabel(item, i);
    const modules = Array.isArray(item.modules) ? item.modules : [];
    return modules.map((m, mi) => {
      const on = steps.map((x) => itemApplies(x, m, ctx.snapshot, undefined, i));
      return tr(
        [
          esc(label),
          `<b>${num(mi + 1)}</b> ${esc(modulePosLabel(m))} ${esc(m.name || m.type || '-')} <span class="muted">${num(m.w)}×${num(m.h)}</span>`,
          ...on.map((y) => (y ? box : na)),
          '', '',
        ],
        ['', '', ...on.map((y) => (y ? 'box' : 'na')), 'blank', 'blank'],
      );
    });
  });

  return `
<div class="sheet">
  <div class="section-title">⑥ 조립 순서 체크 <span class="muted">— 칸은 해당 없음</span></div>
  <table class="check compact">
    ${thead(['품목', '모듈', ...steps.map((x) => x.short || x.label), '완료일', '서명'])}
    <tbody>${rows.join('') || tr(['모듈 없음', '', ...steps.map(() => ''), '', ''])}</tbody>
  </table>${orderChecksBlock(ctx, 'assembly')}
</div>`;
}

// ── ⑦ 이전 rev 와의 차이 ─────────────────────────────────────────

const FIELD_LABEL = { w: '가로', h: '세로', thickness: '두께', qty: '수량', finishCode: '마감', material: '자재' };

export function diffSheet(ctx) {
  const title = '<div class="section-title">⑦ 이전 rev 와의 차이</div>';
  if (ctx.prevRev === undefined) {
    return `<div class="sheet">${title}<div class="muted">${ctx.isV2 ? '비교 자료 없음' : 'v1 발행 문서 — 비교 자료 없음 (재발행하면 이전 rev 와 비교한다)'}</div></div>`;
  }
  if (!ctx.prevRev) {
    return `<div class="sheet">${title}<div class="muted">첫 발행</div></div>`;
  }
  const p = ctx.prevRev;
  const d = p.diff || { added: [], removed: [], changed: [] };
  const partRow = (r) =>
    tr([`<span class="mono">${esc(r.partId || r.key || '')}</span>`, esc(r.itemLabel || ''), esc(r.module || ''), esc(r.part || ''), `${num(r.w)} × ${num(r.h)} × ${num(r.thickness)}`, num(r.qty), esc(r.finishCode || '-')], ['', '', '', '', 'num', 'num', '']);
  // rev 차이는 부재 ID 그대로 — 라벨 번호는 rev 마다 다시 매겨져 두 rev 를 잇지 못한다
  const head = thead(['부재 ID', '품목', '모듈', '부품', 'w × h × t', '수량', '마감'], ['', '', '', '', 'num', 'num', '']);
  const changedRows = (d.changed || [])
    .map((r) =>
      tr([
        `<span class="mono">${esc(r.partId || r.key || '')}</span>`,
        esc(r.module || ''),
        esc(r.part || ''),
        esc((r.changes || []).map((c) => `${FIELD_LABEL[c.field] || c.field}: ${c.from ?? '-'} → ${c.to ?? '-'}`).join(' · ')),
      ]),
    )
    .join('');
  const nothing = !(d.added || []).length && !(d.removed || []).length && !(d.changed || []).length;

  return `
<div class="sheet">
  ${title}
  <div class="muted">비교 대상: ${esc(p.doc_no || `rev ${p.rev}`)} (Rev. ${esc(p.rev)}) → 이 문서 Rev. ${esc(ctx.doc.rev)}</div>
  ${nothing ? '<div class="muted" style="margin-top:6pt">부재 변경 없음</div>' : ''}
  ${(d.added || []).length ? `<div class="sub-title">추가 (${num(d.added.length)})</div><table class="compact">${head}<tbody>${d.added.map(partRow).join('')}</tbody></table>` : ''}
  ${(d.removed || []).length ? `<div class="sub-title">삭제 (${num(d.removed.length)})</div><table class="compact">${head}<tbody>${d.removed.map(partRow).join('')}</tbody></table>` : ''}
  ${(d.changed || []).length ? `<div class="sub-title">변경 (${num(d.changed.length)})</div><table class="compact">${thead(['부재 ID', '모듈', '부품', '변경'])}<tbody>${changedRows}</tbody></table>` : ''}
</div>`;
}

// ── ⑧ 부재 라벨 부록 ─────────────────────────────────────────────

/** 자재 행을 낱개로 전개 — 라벨 하나 = 부재 하나 (`partId#k`, 재단 배치의 조각 id 와 같다). */
export function labelUnits(materials) {
  const units = [];
  materials.forEach((m, index) => {
    const base = partIdOf(m, index);
    const qty = Math.max(0, Math.round(Number(m.qty) || 0));
    for (let k = 0; k < qty; k++) {
      units.push({ id: `${base}#${k}`, row: m });
    }
  });
  return units;
}

/**
 * 라벨 순서 — 사내 재단 부재 먼저(재단 직후 부착), MDF 18T 재단 외주·도어재는 뒤(입고 시 부착).
 * 석재 상판(top)은 상판 업체가 가져와 현장에서 얹는다 — 라벨 없음 (묶음은 부재 보존을 세려고 남긴다).
 */
export function labelGroups(materials, cutPlan = null, proc = DEFAULT_PROCESSING) {
  const units = labelUnits(materials);
  // 가공 구분대로 (work-order-data.js rowRouteOf) — 내수로 돌린 도어재는 사내 묶음(재단 차례)에, 외주로 돌린 몸통은 재단 외주 묶음에
  const of = (route) => units.filter((u) => rowRouteOf(u.row, proc) === route);
  const inHouse = of('in');
  return {
    inHouse: cutPlan && Array.isArray(cutPlan.sheets) ? cutOrderOf(inHouse, cutPlan) : inHouse,
    outsourced: of('cut'),
    door: of('door'),
    top: of('top'),
  };
}

/**
 * 사내 라벨을 재단 차례로 (2026-11-05 사장님 A) — 원장 1 의 조각부터 놓인 차례대로, 그다음 소부품 · 미배치 · 배치에 없는 부재 (자재 행 차례).
 *   재단 기사가 자르면서 1, 2, 3 … 차례로 붙인다. (순수, 시험용으로 노출)
 */
export function cutOrderOf(units, plan) {
  const byId = new Map(units.map((u) => [u.id, u]));
  const out = [];
  const taken = new Set();
  const take = (id) => {
    const u = byId.get(String(id));
    if (u && !taken.has(u.id)) { taken.add(u.id); out.push(u); }
  };
  (plan.sheets || []).forEach((s) => (Array.isArray(s.parts) ? s.parts : []).forEach((p) => take(p.partId)));
  (Array.isArray(plan.smallParts) ? plan.smallParts : []).forEach((sp) => { for (let k = 0; k < qtyOf(sp); k++) take(`${sp.partId}#${k}`); });
  // 재고 밴드 — 본 차례 · 본 안 차례 (원장 조각 다음)
  bandCutsOf(plan).forEach((c) => c.pieces.forEach((p) => take(p.partId)));
  (Array.isArray(plan.unallocated) ? plan.unallocated : []).forEach((u) => (Array.isArray(u.partIds) ? u.partIds : []).forEach(take));
  units.forEach((u) => take(u.id));
  return out;
}

/** 조각 id → 라벨 번호 (1부터, labelGroups 순서). 재단표와 라벨이 같은 번호를 쓴다. cutPlan 을 주면 사내 부재는 재단 차례 */
export function labelNumbers(materials, cutPlan = null, proc = DEFAULT_PROCESSING) {
  const { inHouse, outsourced, door } = labelGroups(materials, cutPlan, proc);
  return new Map([...inHouse, ...outsourced, ...door].map((u, i) => [u.id, i + 1]));
}

/** 이 문서의 라벨 묶음 — 고정한 차례대로 */
const docLabelGroups = (ctx) => labelGroups(ctx.materials, ctx.labelOrder === 'cut' ? ctx.cutPlan : null, ctx.processing || DEFAULT_PROCESSING);

function labelCell(unit, no, ctx) {
  const m = unit.row;
  let qr;
  try {
    qr = qrSvg(unit.id);
  } catch {
    qr = '<div class="muted">QR 불가</div>';
  }
  const s = ctx.swatchByCode.get(m.finishCode);
  const hex = normalizeHex(s && s.color_hex);
  const sides = edgeSidesText(m);
  // 2026-11-05 (작업지시서 손보기 2): 번호를 크게 한 줄 — 긴 부재 ID 가 번호를 밀어내던 것. 부재 ID 는 QR 안에만 (data-pid 는 찾기용)
  const where = [m.itemLabel, m.module].map((v) => String(v || '').trim()).filter(Boolean).join(' · ');
  return `
  <div class="label" data-pid="${esc(unit.id)}">
    ${qr}
    <div class="lt">
      <div class="no"><b>${num(no)}</b><span class="mod">${esc(where)}</span></div>
      <div><b>${esc(m.part || '')}</b> · ${esc(m.material || '')} ${num(m.thickness)}T</div>
      <div class="dim">${num(m.w)} × ${num(m.h)}</div>
      <div>${m.finishCode ? `${hex ? `<span class="chip" style="background:${hex}"></span>` : ''}<span class="mono">${esc(m.finishCode)}</span>` : '<span class="muted">마감 기본</span>'}</div>
      <div class="edge-line">${edgeSvg(rowEdges(m))}${sides === '없음' ? '엣지 없음' : `${fmtEdgeT(m.edgeT)} · ${esc(sides)}`}</div>
    </div>
  </div>`;
}

function labelSheets(ctx) {
  const { inHouse, outsourced, door } = docLabelGroups(ctx);
  const total = inHouse.length + outsourced.length + door.length;
  if (total === 0) return '';
  const pages = [];
  const pageCount = [inHouse, outsourced, door].reduce((n, g) => n + Math.ceil(g.length / LABELS_PER_SHEET), 0);
  const emit = (units, offset, heading) => {
    for (let i = 0; i < units.length; i += LABELS_PER_SHEET) {
      const chunk = units.slice(i, i + LABELS_PER_SHEET);
      const first = offset + i + 1;
      pages.push(`
<div class="sheet">
  <div class="section-title">⑧ 부재 라벨 — ${heading} <span class="muted">${num(first)}–${num(first + chunk.length - 1)} / ${num(total)} · ${esc(ctx.doc.doc_no)} · ${pages.length + 1}/${pageCount}</span></div>
  <div class="label-grid">${chunk.map((u, j) => labelCell(u, first + j, ctx)).join('')}</div>
</div>`);
    }
  };
  emit(inHouse, 0, '사내 재단 (재단 직후 부착)');
  emit(outsourced, inHouse.length, outsourced.every((u) => isOutsourcedCutRow(u.row)) ? 'MDF 18T 재단 외주 (입고 시 부착)' : '재단 외주 (입고 시 부착)');
  emit(door, inHouse.length + outsourced.length, '도어재 (입고 시 부착)');
  return pages.join('');
}

// ── ⑩ 도어재 발주서 ──────────────────────────────────────────────

/**
 * 서랍장 전면 = "마이다" — 보링하지 않는다 (2026-10-18 사장님, 맨 위 칸 전면까지 전부).
 * 서랍도어 행이거나, 같은 모듈(moduleKey **와** 모듈 라벨)에 서랍도어가 있는 도어 행 — 싱크·단순 카테고리 서랍장.
 * 붙박이장 외부 서랍은 서랍도어 라벨이 `…-서랍모듈` 로 따로라, 그 위 긴 여닫이 도어는 마이다가 아니다 (경첩 있음).
 * BOM 도 서랍장 모듈에는 경첩을 내지 않는다 (extractors.js bomIsMaidaModule). (순수, 시험용으로 노출)
 * 2026-10-25: 위 도어 + 아래 서랍은 두 몸통이라 서랍 전면 행이 `…-서랍모듈` 로 갈린다 (붙박이장과 같은 꼴). 그래서 철물을 함께 보면
 *   같은 모듈(moduleKey)에 서랍도어가 있고 **경첩이 하나도 없는** 도어 행도 마이다다 — 붙박이장 긴 도어는 경첩이 있어 빠진다.
 *   철물에 moduleKey 가 없는 옛 스냅샷은 라벨 규칙만.
 * @param {Array} [hardware]  철물 행 (경첩 category '경첩', moduleKey)
 */
export function isMaidaRow(materials, row, hardware) {
  if (!row) return false;
  if (row.slot === 'drawerFront' || row.part === '서랍도어') return true;
  if (!(row.slot === 'door' || row.part === '도어') || !row.moduleKey) return false;
  const drawerHere = (sameLabel) => (materials || []).some((m) => m && m.moduleKey === row.moduleKey && (!sameLabel || m.module === row.module)
    && (m.slot === 'drawerFront' || m.part === '서랍도어'));
  if (drawerHere(true)) return true;
  const hw = Array.isArray(hardware) ? hardware : [];
  if (!hw.some((h) => h && h.moduleKey)) return false;
  return drawerHere(false) && !hw.some((h) => h && h.category === '경첩' && h.moduleKey === row.moduleKey);
}

/**
 * 도어 외주처로 가는 종이. 도어 그룹(도어·몰딩·걸레받이·목찬넬·마감) 부재를 마감별로 묶고,
 * 도어 행에는 경첩 컵 위치(경첩 비고의 보링, 도어 상단 기준 mm)를 붙인다.
 * 금액도 고객 이름도 싣지 않는다 — 문서번호만.
 */
/**
 * 도어 한 장 앞모습 (2026-11-05 사장님 메모 「작업 지시서 내에서는 무조건 그림」) — 가로 × 세로 · 경첩 컵 자리(상단 기준, 플랩은 천판 쪽 폭 변) · 엣지.
 *   컵은 경첩 쪽 한 변에 그린다 — 좌 · 우는 모듈의 경첩 방향을 따른다 (그림은 자리 · 간격만). 같은 축척으로 그려 크기를 견줄 수 있다.
 */
export function doorDrawingSvg(m, boring, scale = 0.16) {
  const w = Math.max(0, Number(m.w) || 0);
  const h = Math.max(0, Number(m.h) || 0);
  if (!w || !h) return '';
  const W = w * scale, H = h * scale;
  const ml = 34, mt = 10, mr = 30, mb = 22;
  const e = rowEdges(m) || {};
  const thick = (on) => (on ? 2.4 : 0.6);
  const flap = boring && boring.side === 'top';
  const cups = boring ? (boring.positions || []).map((p) => Number(p) * scale).filter((p) => Number.isFinite(p)) : [];
  const cupSvg = cups.map((p) => (flap
    ? `<circle cx="${(ml + p).toFixed(1)}" cy="${(mt + 22 * scale + 4).toFixed(1)}" r="${Math.max(2.2, 35 * scale / 2).toFixed(1)}" fill="none" stroke="#1d4f91" stroke-width="0.9"/>`
    : `<circle cx="${(ml + 22 * scale + 4).toFixed(1)}" cy="${(mt + p).toFixed(1)}" r="${Math.max(2.2, 35 * scale / 2).toFixed(1)}" fill="none" stroke="#1d4f91" stroke-width="0.9"/>`)).join('');
  const dims = cups.map((p, i) => (flap ? '' : `<text x="${ml - 3}" y="${(mt + p + 3).toFixed(1)}" font-size="7" text-anchor="end" fill="#1d4f91">${num(boring.positions[i])}</text>`)).join('');
  // 크기를 viewBox 그대로(px) 적어 늘이지 않는다 — 장끼리 같은 축척
  const vw = (ml + W + mr).toFixed(0), vh = (mt + H + mb).toFixed(0);
  return `<svg class="door-drawing" width="${vw}" height="${vh}" viewBox="0 0 ${vw} ${vh}" xmlns="http://www.w3.org/2000/svg" font-family="'Malgun Gothic', sans-serif">`
    + `<rect x="${ml}" y="${mt}" width="${W.toFixed(1)}" height="${H.toFixed(1)}" fill="#fafafa" stroke="none"/>`
    + `<line x1="${ml}" y1="${mt}" x2="${(ml + W).toFixed(1)}" y2="${mt}" stroke="#000" stroke-width="${thick(e.T)}"/>`
    + `<line x1="${ml}" y1="${(mt + H).toFixed(1)}" x2="${(ml + W).toFixed(1)}" y2="${(mt + H).toFixed(1)}" stroke="#000" stroke-width="${thick(e.B)}"/>`
    + `<line x1="${ml}" y1="${mt}" x2="${ml}" y2="${(mt + H).toFixed(1)}" stroke="#000" stroke-width="${thick(e.L)}"/>`
    + `<line x1="${(ml + W).toFixed(1)}" y1="${mt}" x2="${(ml + W).toFixed(1)}" y2="${(mt + H).toFixed(1)}" stroke="#000" stroke-width="${thick(e.R)}"/>`
    + cupSvg + dims
    + `<text x="${(ml + W / 2).toFixed(1)}" y="${(mt + H + 14).toFixed(1)}" font-size="8.5" text-anchor="middle">${num(w)}</text>`
    + `<text x="${(ml + W + 4).toFixed(1)}" y="${(mt + H / 2 + 3).toFixed(1)}" font-size="8.5">${num(h)}</text>`
    + '</svg>';
}

function doorOrderSheet(ctx) {
  const counts = workCounts(ctx);
  const title = '⑩ 도어재 발주서';
  const rows = ctx.materials.map((row, index) => ({ row, index })).filter(({ row }) => routeOf(ctx, row) === 'door');
  if (rows.length === 0) {
    // 도어재를 내수로 하는 설계 — 발주가 없다 (재단 지시서의 원장에 들어 있다)
    const inHouseDoors = (ctx.processing || DEFAULT_PROCESSING).door === 'in' && ctx.materials.some((m) => isDoorClass(m));
    return `<div class="sheet"><div class="section-title">${title}</div><div class="muted">${inHouseDoors ? '도어재 발주 없음 — 내수가공 (재단 지시서의 원장)' : '도어재 부재 없음'}</div></div>`;
  }

  const borings = boringRows(ctx.materials, ctx.hardware);
  const boringById = new Map();
  for (const b of borings) if (b.partId) boringById.set(b.partId, b);
  const orphans = borings.filter((b) => !b.partId);

  const groups = new Map();
  for (const r of rows) {
    const key = r.row.finishCode || '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }

  const blocks = [...groups.entries()]
    .map(([code, list]) => {
      const s = code ? ctx.swatchByCode.get(code) : null;
      const pieces = list.reduce((sum, { row }) => sum + qtyOf(row), 0);
      const head = code
        ? `${swatchChip(ctx, code)} ${esc((s && s.color_name) || '')}${s && s.vendor_code ? ` · 발주 코드 <span class="mono">${esc(s.vendor_code)}</span>` : ''}`
        : '마감 코드 없음 (기본 자재)';
      const body = list
        .map(({ row: m, index }) => {
          const pid = partIdOf(m, index);
          const b = boringById.get(pid);
          return tr(
            [
              rowLabelText(ctx, m, index),
              `${esc(m.itemLabel || '')} · ${esc(moduleNameOf(m.module) || m.module || '')}`,
              esc(m.part || ''),
              `${num(m.w)} × ${num(m.h)} × ${num(m.thickness)}`,
              num(m.qty),
              `${edgeSvg(rowEdges(m))}${edgeText(m)}`,
              b ? `${num(b.count)}구 · ${esc(b.positions.join(', '))}${b.side === 'top' ? ' <span class="muted">(플랩 — 천판 쪽 폭 변)</span>' : ''}${b.warn ? ` <span class="warn">${esc(b.warn)}</span>` : ''}`
                : isMaidaRow(ctx.materials, m, ctx.hardware) ? '<span class="muted">마이다 — 보링 없음</span>' : '',
            ],
            ['num', '', '', 'num', 'num', '', ''],
          );
        })
        .join('');
      return `
  <div class="sub-title">${head} <span class="muted">${num(list.length)}종 · ${num(pieces)}장</span></div>
  <table class="compact">${thead(['라벨', '품목 · 모듈', '부품', '가로 × 세로 × 두께', '수량', '엣지', '경첩 컵 (상단 기준 mm)'], ['num', '', '', 'num', 'num', '', ''])}<tbody>${body}</tbody></table>`;
    })
    .join('');

  const orphanBlock = orphans.length
    ? `<div class="sub-title">도어 행을 못 찾은 경첩</div><div class="warn">아래 모듈의 도어는 표에서 직접 맞춰 주세요.</div><table class="compact">${thead(['품목', '모듈', '도어 H', '구 수', '컵 위치 (mm)'], ['', '', 'num', 'num', ''])}<tbody>${orphans
        .map((b) => tr([esc(b.itemLabel), esc(b.moduleName), num(b.doorH), num(b.count), esc(b.positions.join(', '))], ['', '', 'num', 'num', '']))
        .join('')}</tbody></table>`
    : '';

  const pieces = rows.reduce((s, { row }) => s + qtyOf(row), 0);
  // 도어 · 서랍 앞판마다 앞모습 (몰딩 · 걸레받이 · 목찬넬 같은 긴 부재는 표로 충분)
  const isFront = (m) => m.slot === 'door' || m.slot === 'drawerFront' || m.part === '도어' || m.part === '서랍도어';
  const cards = rows.filter(({ row }) => isFront(row)).map(({ row: m, index }) => {
    const b = boringById.get(partIdOf(m, index));
    return `<div class="door-card">${doorDrawingSvg(m, b)}<div class="door-cap"><b>${rowLabelText(ctx, m, index)}</b> ${esc(m.part || '')} × ${num(m.qty)} · ${esc(moduleNameOf(m.module) || m.module || '')}${m.finishCode ? ` · <span class="mono">${esc(m.finishCode)}</span>` : ''}${b ? ` · 컵 ${num(b.count)}구${b.side === 'top' ? ' (천판 쪽)' : ''}` : isMaidaRow(ctx.materials, m, ctx.hardware) ? ' · 마이다' : ''}</div></div>`;
  }).join('');
  const cardBlock = cards ? `<div class="sub-title">도어 앞모습 <span class="muted">같은 축척 · 굵은 변 = 엣지 · 원 = 경첩 컵 (상단 기준 mm)</span></div><div class="door-grid">${cards}</div>` : '';
  return `
<div class="sheet">
  <div class="section-title">${title} <span class="muted">금액 없음</span></div>
  <dl class="kv">
    <dt>문서</dt><dd class="doc-no">${esc(ctx.doc.doc_no)} · Rev. ${esc(ctx.doc.rev)} · 발행 ${esc(ymd(ctx.doc.created_at))}</dd>
    <dt>도어재 원장</dt><dd>${counts.doorSheets ? `${num(counts.doorSheets.length)}장 (1220×2440 기준 배치)` : '배치 없음'}</dd>
    <dt>도어</dt><dd>${num(counts.doors)}짝</dd>
    <dt>도어재 부재</dt><dd>${num(rows.length)}종 · ${num(pieces)}장</dd>
  </dl>
  ${blocks}
  ${orphanBlock}
  ${cardBlock}
</div>`;
}

// ── 꾸러미 머리 ──────────────────────────────────────────────────

export function packHeader(ctx, pack) {
  const { doc } = ctx;
  const p = WORK_ORDER_PACKS[pack];
  const counts = workCounts(ctx);
  const labor = laborOf(ctx, counts);
  const facts = [];
  const vendor = pack === 'cut-vendor';
  if (pack === 'cut' || vendor) {
    const totals = edgeTotals(counts.inHouseRows);
    const thin = totals.filter((g) => g.edgeT < 1).reduce((s, g) => s + g.mm, 0);
    const thick = totals.filter((g) => g.edgeT >= 1).reduce((s, g) => s + g.mm, 0);
    facts.push([vendor ? '원판' : '사내 원판', counts.inHouseSheets ? `${num(counts.inHouseSheets.length)}장 (본체 ${num(counts.bodySheets)})` : '배치 없음']);
    facts.push(['엣지', `0.6 ${fmtMeters(thin)} · 1.0 ${fmtMeters(thick)}`]);
    if (labor && !vendor) facts.push(['예상 시간', `재단 ${fmtMinutes(labor.cutMin)} · 엣지 ${fmtMinutes(labor.edgeMin)} (알바)`]);
  } else if (pack === 'assembly') {
    facts.push(['통 · 서랍 · 도어', `${num(counts.cabinets)}통 · 서랍 ${num(counts.drawers)} · 도어 ${num(counts.doors)}짝`]);
    if (labor) facts.push(['예상 시간', `조립 ${fmtMinutes(labor.assemblyMin)}`]);
  } else if (pack === 'labels') {
    const g = docLabelGroups(ctx);
    const pages = [g.inHouse, g.outsourced, g.door].reduce((s, list) => s + Math.ceil(list.length / LABELS_PER_SHEET), 0);
    facts.push(['라벨', `사내 ${num(g.inHouse.length)}${g.outsourced.length ? ` · 재단 외주 ${num(g.outsourced.length)}` : ''} · 도어재 ${num(g.door.length)} (A4 ${num(pages)}쪽)`]);
  }
  const showRenders = pack === 'assembly'; // 재단은 치수 정면도만 — 3D 렌더는 조립 참고용
  return `
<div class="pack-head">
  <div class="doc-header">
    <div>
      <h1>${esc(p.title)}</h1>
      <div>${esc(p.who)}</div>
    </div>
    <div class="doc-meta">
      <div class="doc-no">${esc(doc.doc_no)}</div>
      <div>Rev. ${esc(doc.rev)}</div>
      <div>발행 ${esc(ymd(doc.created_at))}</div>
    </div>
  </div>
  <dl class="kv">
    ${vendor ? '' : ctx.worker ? `<dt>주문</dt><dd>${esc(ctx.worker.orderLabel)} · 설계 rev ${esc(ctx.snapshot.rev)}</dd>` : `<dt>설계</dt><dd>${esc(doc.title)} · 설계 rev ${esc(ctx.snapshot.rev)}</dd>`}
    ${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}
  </dl>
  ${pack === 'cut' || pack === 'assembly' ? `<div class="section-title">${drawingTitle(ctx)}</div>${elevationBlock(ctx)}` : ''}
  ${showRenders ? `<div class="section-title">정면 렌더 <span class="muted">참고</span></div>${renderBoxes(ctx)}` : ''}
  ${!vendor && doc.render_payload?.instructions ? `<div class="section-title">특기사항</div><div class="note">${esc(doc.render_payload.instructions)}</div>` : ''}
</div>`;
}

// ── 조립 ─────────────────────────────────────────────────────────

/**
 * CAD 베타 PR17: 판재 도면 — 동결 명세(bom_payload.assembly)의 따내기 · 홈 판재. 사내 재단 행만.
 *   도장은 발행 때 굳힌 render_payload.cad (rev · content_hash), 없으면(그 전 발행) 스냅샷 값. 명세가 없으면 쪽이 없다.
 */
function cadStampOf(ctx) {
  const snap = ctx.snapshot || {};
  const cad = ctx.doc && ctx.doc.render_payload && ctx.doc.render_payload.cad;
  return {
    assembly: snap.bom_payload && snap.bom_payload.assembly,
    materials: ctx.materials,
    rev: cad && cad.snapshot_rev != null ? cad.snapshot_rev : snap.rev,
    contentHash: (cad && cad.content_hash) || snap.content_hash,
  };
}

function partDrawingsSection(ctx) {
  return partDrawingsSheet(Object.assign(cadStampOf(ctx), { include: isInHouse(ctx) }));
}

/** CAD 베타 PR17b: 모듈 단면도 — 동결 명세의 모듈마다 옆 단면. 도장은 판재 도면과 같다. 명세가 없으면 쪽이 없다. */
function moduleSectionsSection(ctx) {
  return moduleSectionsSheet(cadStampOf(ctx));
}

const PACK_SECTIONS = {
  all: [(ctx) => withTopBox(coverSheet(ctx), specialNotesBox(ctx.specialNotes, ['cut', 'assembly', 'door', 'top'])), moduleSheets, (ctx) => moduleDrawingsSheet(ctx) + moduleSectionsSection(ctx), (ctx) => cutSheets(ctx) + partDrawingsSection(ctx) + edgePages(ctx), hardwareSheet, assemblySheet, diffSheet, doorOrderSheet, labelSheets, (ctx) => (hasCountertop(ctx.snapshot && ctx.snapshot.bom_payload) ? countertopSheets(ctx) : '')],
  // 판재 도면은 재단 쪽 바로 뒤에 붙인다 (없으면 '' — 옛 스냅샷의 묶음은 바이트 그대로)
  cut: [(ctx) => packHeader(ctx, 'cut') + specialNotesBox(ctx.specialNotes, ['cut']), (ctx) => cutSheets(ctx) + partDrawingsSection(ctx) + edgePages(ctx)],
  // 외주처 종이 — 고객 이름·설계 제목·특기사항·정면도·시간 없음 (door 와 같은 원칙)
  'cut-vendor': [(ctx) => packHeader(ctx, 'cut-vendor') + specialNotesBox(ctx.specialNotes, ['cut']), (ctx) => cutSheets(ctx, { vendor: true })],
  // 모듈 단면도는 치수도 바로 뒤에 붙인다 (없으면 '' — 옛 스냅샷의 묶음은 바이트 그대로)
  // ② 키팅은 싣지 않는다 (2026-11-05 사장님 — 검증만, kittingHtml)
  assembly: [(ctx) => packHeader(ctx, 'assembly') + specialNotesBox(ctx.specialNotes, ['assembly']), moduleSheets, (ctx) => moduleDrawingsSheet(ctx) + moduleSectionsSection(ctx), hardwareSheet, assemblySheet, diffSheet],
  door: [(ctx) => withTopBox(doorOrderSheet(ctx), specialNotesBox(ctx.specialNotes, ['door']))], // 외주처 종이 — 고객 정보가 든 머리를 붙이지 않는다
  top: [(ctx) => withTopBox(countertopSheets(ctx), specialNotesBox(ctx.specialNotes, ['top']))], // 상판 업체 종이 — 도어재 발주서와 같은 원칙
  labels: [(ctx) => packHeader(ctx, 'labels'), labelSheets],
};

/**
 * 새 판 (sheet_layout 2 — work-order-layout2.js) 꾸러미: 재단 · 엣지 지시서와 도어재 발주서가 원장 그림 중심으로 바뀐다
 *   (정면도 · 부재 표 · 판재 도면 · 부재마다 엣지 쪽 없음, 도어재 외주 원장은 발주서에만). 나머지 꾸러미는 예전 틀.
 */
/** 조립 새 틀 — 머리(전체 그림 · 특별 지시 · 주문 확인) + 모듈 카드(3D · 모듈 내용) + 줄 철물 + 바뀐 점. 모듈 명세 · 치수도 · 단면도 · 조립 순서 체크는 없다 */
function assemblyHeadV2(ctx) {
  return packHeader(ctx, 'assembly') + specialNotesBox(ctx.specialNotes, ['assembly']) + orderChecksBlock(ctx, 'assembly');
}
/** 모듈에 딸리지 않은 철물 (다리발 · 손잡이 목찬넬 · 줄 부재 철물) — 모듈 카드 뒤 한 표 */
function lineHardwareV2(ctx) {
  const rows = ctx.hardware.filter((h) => !h.moduleKey);
  if (!rows.length) return '';
  return `<div class="sheet"><div class="section-title">줄 · 설계 전체 철물</div><table class="compact">${thead(['분류', '품목', '규격', '수량', '비고'], ['', '', '', 'num', ''])}<tbody>${rows.map((h) => tr([esc(h.category || ''), esc(h.item || ''), esc(h.spec || ''), `${num(h.qty)} ${esc(h.unit || '')}`, esc(h.note || '')], ['', '', '', 'num', ''])).join('')}</tbody></table></div>`;
}
const ASSEMBLY_V2 = [assemblyHeadV2, assemblyCards, lineHardwareV2, diffSheet];

/** 새 틀 정면도 글자 배율 — 그림용 값 */
export const LAYOUT2_ELEV_SCALE = 1.35;

const PACK_SECTIONS_V2 = Object.assign({}, PACK_SECTIONS, {
  all: [PACK_SECTIONS.all[0], assemblyCards, (ctx) => cutPackV2(ctx), lineHardwareV2, diffSheet, doorPackV2, labelSheets, PACK_SECTIONS.all[PACK_SECTIONS.all.length - 1]],
  assembly: ASSEMBLY_V2,
  cut: [(ctx) => cutPackV2(ctx)],
  'cut-vendor': [(ctx) => cutPackV2(ctx, { vendor: true })],
  door: [doorPackV2],
});

export function renderWorkOrder(doc, snapshot, { toolbar = true, renderUrls = new Map(), pack = 'all', top = null, worker = null } = {}) {
  const key = normalizePack(pack) || 'all';
  const ctx = buildContext(doc, snapshot, renderUrls);
  ctx.top = top;
  // 작업자 보기 (작업자 포털 — work/checks.js): 설계 제목 대신 가린 주문 이름 (홍*동 · 주문번호)
  ctx.worker = worker && worker.orderLabel ? worker : null; // 상판 요청서 — 발주 마감 · 업체 · 가전 모델 (인쇄 시점, worker.js)
  const parts = (ctx.layoutVersion >= 2 ? PACK_SECTIONS_V2 : PACK_SECTIONS)[key].map((fn) => fn(ctx));
  // 꾸러미 머리는 따로 한 쪽을 쓰지 않는다 — 첫 섹션 쪽의 맨 위에 넣는다 (종이 한 장 아끼기)
  if (parts.length > 1 && parts[0].includes('class="pack-head"')) {
    const head = parts.shift();
    const open = '<div class="sheet">';
    const at = parts[0].indexOf(open);
    parts[0] = at >= 0
      ? `${parts[0].slice(0, at)}${open}${head}${parts[0].slice(at + open.length)}`
      : `${open}${head}</div>${parts[0]}`;
  }
  // 재단 원장 묶음 단추 스크립트 — 묶음이 있는 꾸러미에만
  const body = [toolbar ? PRINT_TOOLBAR : '', ...parts, parts.some((p) => p.includes('data-cut-view')) ? CUT_VIEW_SCRIPT : ''].join('\n');
  return documentShell({
    title: `${WORK_ORDER_PACKS[key].title} ${doc.doc_no}`,
    css: PRINT_CSS,
    body,
  });
}
