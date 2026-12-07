/**
 * 작업지시서 v2 — 발행 시점에 모아 `render_payload` 에 동결하는 자료 (B5).
 *
 * 문서는 동결된 인쇄물이다 (work-order.js 머리말, 불변조건 I3). 그래서 표지 렌더·색 스와치·
 * 재단 배치·이전 rev 차이는 **발행할 때** 한 번 모아 `design_documents.render_payload` 에 넣고,
 * 인쇄는 그 값만 읽는다. 나중에 렌더를 다시 찍거나 카탈로그 이름이 바뀌어도 이미 나간
 * 지시서는 그대로다. 서명 URL 만 인쇄 시점에 만든다 (storage.js — 만료되는 값이라 저장하지 않는다).
 *
 * 모으는 것:
 *   renders      design_renders 의 품목별 최신 kind='front' 행 (path·width·height). 없으면 path null
 *   swatches     materials[].finishCode 의 고유값 → materials 표 (color_name·color_hex·vendor_code·series·finish·tone)
 *   cut_plan     snapshot.cut_plan_payload 그대로 (없으면 null)
 *   parts_digest 자재 행의 식별·치수·수량·마감만 — 다음 rev 가 이 문서와 비교할 때 읽는다
 *   prev_rev     같은 설계의 직전 work_order 와의 차이 (partId 기준 added/removed/changed). 첫 발행이면 null
 *   labor        공장 표준시간 (labor-standards.js) — 꾸러미 머리의 예상 시간. 상수를 고쳐도 이 문서는 그대로
 *
 * 표·컬럼이 아직 없는 DB(design_renders 미적용, materials.series 미적용)에서도 발행이 멈추면 안 된다 —
 * 그 부분만 비우고 경고 로그를 남긴다.
 */

import { DbError, selectMany, selectOne } from './supabase.js';
import { LABOR_STANDARDS } from './labor-standards.js';

export const WORK_ORDER_VERSION = 2;

export const SWATCH_COLUMNS = ['code', 'color_name', 'color_hex', 'vendor_code', 'series', 'finish', 'tone'];
const SWATCH_SELECT = SWATCH_COLUMNS.join(',');
const SWATCH_SELECT_NO_SERIES = SWATCH_COLUMNS.filter((c) => c !== 'series').join(',');

/** 표·컬럼이 없어서 난 오류인가 (PostgREST: 표 PGRST205/42P01, 컬럼 PGRST204/42703). */
export function isMissingRelation(err) {
  if (!(err instanceof DbError)) return false;
  return /PGRST20[45]|42P01|42703/.test(String(err.message || ''));
}

// ── 품목 · 자재 헬퍼 (순수) ──────────────────────────────────────

/** design_renders.item_unique_id 와 같은 규칙 — persistence-init.js 가 Math.floor(item.uniqueId) 로 저장한다. */
export function itemUniqueIdOf(item) {
  const raw = item && (item.uniqueId ?? item.unique_id);
  const n = typeof raw === 'number' ? raw : parseFloat(raw);
  return Number.isFinite(n) ? Math.floor(n) : null;
}

export function materialsOf(snapshot) {
  const rows = snapshot && snapshot.bom_payload && snapshot.bom_payload.materials;
  return Array.isArray(rows) ? rows.filter((m) => m && typeof m === 'object') : [];
}

export function hardwareOf(snapshot) {
  const rows = snapshot && snapshot.hardware_payload && snapshot.hardware_payload.hardware;
  return Array.isArray(rows) ? rows.filter((h) => h && typeof h === 'object') : [];
}

/** 자재 행의 partId. B1 이전 행은 nesting-engine 과 같은 `row-<index>`. */
export function partIdOf(row, index) {
  return row && row.partId != null && row.partId !== '' ? String(row.partId) : `row-${index}`;
}

/** 자재 행에서 고유 finishCode (빈 값 제외, 첫 등장 순). edgeCode 는 finishCode 의 부분집합이라 따로 안 센다. */
export function distinctFinishCodes(materials) {
  const seen = new Set();
  for (const m of materials || []) {
    const code = m && typeof m.finishCode === 'string' ? m.finishCode.trim() : '';
    if (code) seen.add(code);
  }
  return [...seen];
}

/** 자재 행 → rev 비교용 요약. */
export function partsDigest(materials) {
  return (materials || []).map((m, i) => ({
    partId: partIdOf(m, i),
    itemLabel: m.itemLabel || '',
    module: m.module || '',
    part: m.part || '',
    material: m.material || '',
    thickness: numOrNull(m.thickness),
    w: numOrNull(m.w),
    h: numOrNull(m.h),
    qty: numOrNull(m.qty),
    finishCode: m.finishCode || '',
  }));
}

function numOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) ? n : null;
}

// ── 사내 재단 / 도어재 외주 구분 (꾸러미) ────────────────────────

/**
 * 원판 그룹을 가르는 부재 구분 — `js/detaildesign/nesting-engine.js` partClassOf 와 같은 규칙이어야 한다
 * (시험이 두 함수를 대조한다). '도어' 그룹(도어·몰딩·걸레받이·목찬넬·마감)은 도어 외주로 가고,
 * '본체'·'뒷판' 은 사내 재단이다.
 */
export function partClassOf(partName, thickness) {
  const s = String(partName || '');
  if (/도어/.test(s)) return '도어';
  // 5T 이상 뒷판(오픈 상자 · 밥솥장 18T 뒷판)은 몸통 원장 — 2026-11-05 사장님 (엔진 THIN_BACK_LIMIT 와 같다)
  if (/뒷판|서랍밑판/.test(s)) return Number(thickness) >= 5 ? '본체' : '뒷판';
  if (/몰딩|걸레받이|목찬넬|마감/.test(s)) return '도어';
  return '본체';
}

/**
 * 자재 행의 부재 구분 — 행에 실려 온 값(row.partClass)이 먼저, 없으면 이름 · 두께로(partClassOf — 예전 그대로).
 *   간편 플래너는 엔진이 재질까지 보고 정한 부재 구분을 행마다 싣는다 (2026-11-20 사장님 「멍가림판도 우라에 한데 뭉쳐서 …
 *   몸통 MDF 18T도 도어재에 합쳐져야해」 — 멍가림판 3T = 뒷판(우라) · MDF 18T 몸통 판 = 도어(도어재)). 재단 배치의 원장 묶음과 같은 값이다.
 *   그 칸이 없는 옛 동결본 · 상세설계 행은 예전 규칙 그대로라 이미 낸 지시서는 바뀌지 않는다.
 */
export const PART_CLASSES = Object.freeze(['본체', '도어', '뒷판']);
export function partClassOfRow(row) {
  const c = row && row.partClass;
  if (typeof c === 'string' && PART_CLASSES.includes(c)) return c;
  return partClassOf(row && row.part, row && row.thickness);
}

/**
 * 상판 업체에 발주하는 석재 상판 — 사내 재단 · 라벨에서 뺀다 (엔진 nesting-engine.js isOutsourcedTop 과 같은 규칙,
 * 2026-11-05 사장님 「석재 상판은 사내 재단 원장에서 뺀다」). MDF · PB 상판은 사내 재단 그대로. 발주는 상판 발주 요청서.
 * 2026-12-03 대표님: PT 상판(포스트포밍 30T)도 상판 업체 발주 (엔진 #1857).
 */
export const OUTSOURCED_TOP_MATERIALS = Object.freeze(['인조대리석', '엔지니어드 스톤', '세라믹', 'PT']);
export function isOutsourcedTopRow(row) {
  if (!row) return false;
  const isTop = row.slot === 'top' || String(row.part || '') === '상판';
  return isTop && OUTSOURCED_TOP_MATERIALS.includes(String(row.material || '').trim());
}

export function isDoorClass(row) {
  return partClassOfRow(row) === '도어';
}

/**
 * 밥솥장·홈카페장·오픈장의 MDF 18T 몸통 — 재단은 외주, 조립은 사내 (2026-10-20 사장님 "재단 외주, 조립 사내",
 * 오픈장은 같은 날 14:47 카드 「재단 외주」).
 * 사내 재단 시트·라벨 묶음에서 빼고 「MDF 18T 재단 외주」 목록으로 낸다. 도어 행은 원래대로 도어재 발주서.
 * 외주처는 정해지지 않았다 — 종이에 업체 이름을 적지 않는다. 견적은 이 판을 이미 외주 장수(MDF 15T 이상)로 센다.
 */
export const OUTSOURCED_CUT_MODULE = /밥솥장|홈카페장|오픈장/;
export function isOutsourcedCutRow(row) {
  if (!row || isDoorClass(row)) return false;
  return (
    String(row.material || '').toUpperCase() === 'MDF' &&
    Number(row.thickness) >= 15 &&
    OUTSOURCED_CUT_MODULE.test(String(row.module || ''))
  );
}

/**
 * 가공 구분 — 원장 종류마다 사내에서 자르나(in) 외주에 맡기나(out)
 *   (2026-11-19 사장님 「외주, 내수가공 선택할 수 있게 도어는 외주를 기본값으로 나머지는 내수가공을 기본값으로」).
 *   설계에 실려 온다 (design_payload.processing { door, body, back } — 간편 플래너가 기본과 다를 때만 싣는다). 없는 칸은 기본값.
 *   door = 도어재 (도어 · 서랍 앞판 · 몰딩 · 걸레받이 · 목찬넬 · 마감) · body = 몸통 · back = 얇은 뒷판 · 서랍밑판.
 */
export const PROCESSING_KEYS = Object.freeze(['door', 'body', 'back']);
export const DEFAULT_PROCESSING = Object.freeze({ door: 'out', body: 'in', back: 'in' });
export function processingOf(design) {
  const p = design && design.processing && typeof design.processing === 'object' && !Array.isArray(design.processing) ? design.processing : {};
  const out = {};
  PROCESSING_KEYS.forEach((k) => { out[k] = p[k] === 'in' || p[k] === 'out' ? p[k] : DEFAULT_PROCESSING[k]; });
  return out;
}

/**
 * 자재 행이 가는 곳 — 'in' 사내 재단 · 'door' 도어재 발주 · 'cut' 재단 외주 · 'top' 상판 업체.
 *   기본 가공 구분이면 예전 가름과 같다: 도어재 = 발주, 밥솥장 · 홈카페장 · 오픈장 MDF 18T 몸통 = 재단 외주, 석재 상판 = 상판 업체, 나머지 = 사내.
 *   도어재를 내수로 하면 도어재와 그 MDF 18T 상자(도어와 같은 도어재다)가 사내 재단으로 온다. 몸통 · 뒷판을 외주로 하면 재단 외주 목록으로 간다.
 */
export function rowRouteOf(row, proc = DEFAULT_PROCESSING) {
  if (isOutsourcedTopRow(row)) return 'top';
  if (isDoorClass(row)) return proc.door === 'in' ? 'in' : 'door';
  if (isOutsourcedCutRow(row)) return proc.door === 'in' ? 'in' : 'cut';
  const key = partClassOfRow(row) === '뒷판' ? 'back' : 'body';
  return proc[key] === 'in' ? 'in' : 'cut';
}
/** 원장의 부재 구분(본체 · 도어 · 뒷판) → 가공 구분 칸 */
export const processingKeyOfClass = (partClass) => (partClass === '도어' ? 'door' : partClass === '뒷판' ? 'back' : 'body');

/** 재단 조각 id `partId#k` → 자재 행 partId (partId 자체에 '#' 이 있을 수 있어 마지막 '#' 을 뗀다). */
export function pieceBaseId(pieceId) {
  const s = String(pieceId || '');
  const i = s.lastIndexOf('#');
  return i > 0 ? s.slice(0, i) : s;
}

// ── rev 차이 ─────────────────────────────────────────────────────

const DIFF_FIELDS = ['w', 'h', 'thickness', 'qty', 'finishCode', 'material'];

/**
 * 두 요약을 partId 로 맞춰 차이를 낸다.
 * partId 가 없는 옛 행(`row-N`)은 순번이 밀리면 전부 바뀐 것으로 보이므로
 * `품목/모듈/부품#k` 로 키를 만든다 (같은 모듈 안 같은 부품의 k 번째).
 */
export function diffParts(prevDigest, curDigest) {
  const keyed = (rows) => {
    const map = new Map();
    const seq = new Map();
    for (const r of rows || []) {
      let key = r.partId && !/^row-\d+$/.test(r.partId) ? r.partId : null;
      if (!key) {
        const base = `row:${r.itemLabel}/${r.module}/${r.part}`;
        const k = seq.get(base) || 0;
        seq.set(base, k + 1);
        key = `${base}#${k}`;
      }
      map.set(key, r);
    }
    return map;
  };
  const prev = keyed(prevDigest);
  const cur = keyed(curDigest);

  const added = [];
  const removed = [];
  const changed = [];
  for (const [key, row] of cur) {
    const before = prev.get(key);
    if (!before) {
      added.push({ key, ...pick(row) });
      continue;
    }
    const changes = [];
    for (const f of DIFF_FIELDS) {
      const a = before[f] ?? null;
      const b = row[f] ?? null;
      if (a !== b) changes.push({ field: f, from: a, to: b });
    }
    if (changes.length) changed.push({ key, ...pick(row), changes });
  }
  for (const [key, row] of prev) {
    if (!cur.has(key)) removed.push({ key, ...pick(row) });
  }
  return { added, removed, changed };
}

function pick(r) {
  return {
    partId: r.partId,
    itemLabel: r.itemLabel,
    module: r.module,
    part: r.part,
    w: r.w,
    h: r.h,
    thickness: r.thickness,
    qty: r.qty,
    finishCode: r.finishCode,
    material: r.material,
  };
}

// ── 보링 (경첩 비고 파싱) ────────────────────────────────────────

/**
 * extractors.js `extractHinges` 가 쓰는 비고 `${모듈명} (보링: 110, 400, 690)` 을 읽는다.
 * 구조화 필드 `boring`(배열)이 있으면 그것을 우선한다. 못 읽으면 null.
 */
export function parseBoringNote(row) {
  if (!row) return null;
  if (Array.isArray(row.boring) && row.boring.length) {
    const positions = row.boring.map(Number).filter((n) => Number.isFinite(n));
    if (positions.length) return { moduleName: String(row.module || row.moduleName || '').trim(), positions };
  }
  const note = typeof row.note === 'string' ? row.note : '';
  const m = note.match(/^(.*?)\s*\(\s*보링\s*:\s*([^)]*)\)/);
  if (!m) return null;
  const positions = m[2]
    .split(/[,\s]+/)
    .map((s) => parseFloat(s))
    .filter((n) => Number.isFinite(n));
  if (!positions.length) return null;
  return { moduleName: m[1].trim(), positions };
}

/** 보링 위치는 [110, …, H−110] 이다 (getBoringPositions). 양 끝이 110 이면 도어 높이를 되돌린다. */
export function doorHeightFromBoring(positions) {
  if (!positions || positions.length < 2) return null;
  const first = positions[0];
  const last = positions[positions.length - 1];
  if (first !== 110) return null;
  return last + 110;
}

/**
 * 자재 행의 `module` 라벨(`#1 하부장-개수대`, `상부장-후드장`, `키큰장(상단)`)에서
 * 모듈 이름만 남긴다 — 경첩 비고의 `mod.name` 과 맞추기 위해.
 */
export function moduleNameOf(label) {
  let s = String(label || '').trim();
  s = s.replace(/^#\d+\s+/, '');
  s = s.replace(/^(상부장|하부장)-/, '');
  s = s.replace(/\([^)]*\)\s*$/, '');
  return s.trim();
}

/**
 * 경첩 행이 가리키는 도어 자재 행들 (품목 라벨 + 모듈 이름으로 맞춘다).
 *   나눈 도어 (2026-12-07 붙박이장 「도어 나누기」 — 엔진 extractors.js extractHinges): 한 모듈에 도어 행이 둘(아래 → 위)이고 경첩 행도 둘이다.
 *   경첩 행의 doorSeq (0 = 아래 · 1 = 위) = 그 모듈의 n번째 도어 행 — 엔진 조립 명세(bom-assembly.js)가 잇는 방식과 같다.
 *   doorSeq 가 없는 행(예전 행 · 옛 스냅샷)은 예전 그대로 그 모듈의 도어 행 전부.
 */
export function doorRowsForHinge(materials, hingeRow) {
  const parsed = parseBoringNote(hingeRow);
  if (!parsed) return [];
  const name = parsed.moduleName;
  const rows = (materials || []).map((m, i) => ({ row: m, index: i }));
  const isDoor = (row) => row.slot === 'door' || row.part === '도어';
  // B4: 경첩 행과 자재 행 모두 moduleKey 가 있으면 키로 맞춘다 — 이름("하부장")이 겹치는 모듈끼리 섞이지 않는다
  if (hingeRow.moduleKey && rows.some(({ row }) => row.moduleKey)) {
    const doors = rows.filter(({ row }) => isDoor(row) && row.moduleKey === hingeRow.moduleKey);
    const seq = hingeRow.doorSeq;
    if (Number.isInteger(seq) && seq >= 0 && seq < doors.length) return [doors[seq]];
    return doors;
  }
  return rows
    .filter(({ row }) => {
      if (!isDoor(row)) return false;
      if (hingeRow.itemLabel && row.itemLabel && hingeRow.itemLabel !== row.itemLabel) return false;
      return name !== '' && moduleNameOf(row.module) === name;
    });
}

// ── DB 조회 (발행 시점) ──────────────────────────────────────────

/** 지시서 그림 묶음의 판 — 이 칸(render_payload.drawing_version)이 있는 문서만 새 그림 칸(배치 평면 · 속 구조 정면도 …)과 「그림 없음」 상태 글을 그린다. 옛 문서는 한 글자도 바뀌지 않는다 (2026-11-19) */
export const DRAWING_VERSION = 1;
const RENDER_KINDS = ['front', 'iso', 'plan', 'layout', 'inside', 'photo'];

/**
 * 연출 사진 (kind photo — 플래너에서 고른 AI 연출, 2026-12-02 대표님 「확인서에 연출사진 칸을 두고 넣어줘」) — 품목이 아니라 설계에 여러 장.
 *   그 동결본과 같이 온 그림 가운데 **가장 최근에 보낸 묶음**(camera.batch — 플래너가 한 번 보낸 그림들)의 사진만, 보낸 차례대로 —
 *   다시 보내도 사진이 겹치지 않고, 사진을 다 빼고 다시 보내면 칸이 빠진다. 묶음 표시가 없는 줄은 만든 때로 묶는다.
 *   표가 없거나(0086 전이면 사진 줄이 없다) 못 읽으면 빈 목록.
 * @returns {Promise<{path:string, width:number|null, height:number|null, created_at:string|null}[]>}
 */
export async function collectPhotos(env, designId, { contentHash = null } = {}) {
  if (!designId) return [];
  let rows;
  try {
    rows = await selectMany(env, 'design_renders', {
      design_id: `eq.${designId}`,
      select: 'kind,path,width,height,camera,created_at',
      order: 'created_at.desc',
      limit: '200',
    });
  } catch (err) {
    if (!isMissingRelation(err)) throw err;
    return [];
  }
  const cam = (r) => (r && r.camera && typeof r.camera === 'object' && !Array.isArray(r.camera) ? r.camera : {});
  const mine = (rows || []).filter((r) => r && r.path && (!contentHash || cam(r).snapshot === contentHash));
  if (!mine.length) return [];
  const batchOf = (r) => (cam(r).batch != null ? `b${cam(r).batch}` : `t${r.created_at || ''}`);
  const last = batchOf(mine[0]);
  return mine
    .filter((r) => r.kind === 'photo' && batchOf(r) === last)
    .sort((a, b) => String(a.path).localeCompare(String(b.path), 'en', { numeric: true }))
    .map((r) => ({ path: r.path, width: numOrNull(r.width), height: numOrNull(r.height), created_at: r.created_at || null }));
}

/**
 * 품목별 최신 렌더 (kind front = 정면 PNG · iso = 플래너 ISO 도면 SVG · plan = 플래너 상판 탑뷰 SVG ·
 *   layout = 플래너 배치 평면 SVG (설계에 하나 — 실린 품목 줄에만 path) · inside = 플래너 속 구조 정면도 SVG). 표가 없으면 전부 path null.
 * contentHash 를 주면 그 동결본과 같이 온 그림만 고른다 — 다른 판의 그림만 있으면 path null + stale true
 *   (camera.snapshot 이 없는 옛 줄은 판을 가리지 않는다 — 예전 동작 그대로).
 * inside 줄에는 view · boxes (모듈 상자 자리 — planner-handoff.js) 가 같이 온다.
 */
export async function collectRenders(env, designId, items, kind = 'front', { contentHash = null } = {}) {
  const list = Array.isArray(items) ? items : [];
  const out = list.map((item, i) => ({
    item_index: i,
    item_unique_id: itemUniqueIdOf(item),
    path: null,
    width: null,
    height: null,
    created_at: null,
  }));
  const ids = [...new Set(out.map((r) => r.item_unique_id).filter((v) => v !== null))];
  if (ids.length === 0) return out;

  let rows;
  try {
    rows = await selectMany(env, 'design_renders', {
      design_id: `eq.${designId}`,
      item_unique_id: `in.(${ids.join(',')})`,
      kind: `eq.${RENDER_KINDS.includes(kind) ? kind : 'front'}`,
      select: 'item_unique_id,path,width,height,camera,created_at',
      order: 'created_at.desc',
      limit: String(Math.max(50, ids.length * 5)),
    });
  } catch (err) {
    if (!isMissingRelation(err)) throw err;
    console.warn('[work-order] design_renders 표가 없습니다. database/design-renders.sql 을 적용하세요. 렌더 없이 발행합니다.');
    return out;
  }

  const cameraOf = (r) => (r && r.camera && typeof r.camera === 'object' && !Array.isArray(r.camera) ? r.camera : {});
  // 이 판의 그림인가 — 판을 적지 않은 옛 줄은 늘 맞는 것으로 본다
  const fits = (r) => !contentHash || !cameraOf(r).snapshot || cameraOf(r).snapshot === contentHash;
  const latest = new Map();
  const other = new Set();
  for (const r of rows || []) {
    const key = Number(r.item_unique_id);
    if (latest.has(key)) continue;
    if (fits(r)) latest.set(key, r);
    else other.add(key);
  }
  for (const r of out) {
    const hit = r.item_unique_id !== null ? latest.get(r.item_unique_id) : null;
    if (!hit || !hit.path) {
      // 다른 판의 그림만 있다 — 싣지 않고 알린다
      if (r.item_unique_id !== null && other.has(r.item_unique_id)) r.stale = true;
      continue;
    }
    r.path = hit.path;
    r.width = numOrNull(hit.width);
    r.height = numOrNull(hit.height);
    r.created_at = hit.created_at || null;
    if (kind === 'inside') {
      const cam = cameraOf(hit);
      r.view = cam.view && typeof cam.view === 'object' ? { w: numOrNull(cam.view.w), h: numOrNull(cam.view.h) } : null;
      r.boxes = Array.isArray(cam.boxes) ? cam.boxes : [];
    }
  }
  return out;
}

/** finishCode → 카탈로그 행. 모르는 코드는 hex null, 이름 = 코드. */
export async function collectSwatches(env, materials) {
  const codes = distinctFinishCodes(materials);
  const byCode = new Map();
  if (codes.length) {
    const query = (select) => ({
      code: `in.(${codes.map((c) => `"${c.replace(/"/g, '')}"`).join(',')})`,
      select,
      limit: String(Math.max(50, codes.length)),
    });
    let rows = null;
    try {
      rows = await selectMany(env, 'materials', query(SWATCH_SELECT));
    } catch (err) {
      if (!isMissingRelation(err)) throw err;
      try {
        rows = await selectMany(env, 'materials', query(SWATCH_SELECT_NO_SERIES));
      } catch (err2) {
        if (!isMissingRelation(err2)) throw err2;
        console.warn('[work-order] materials 카탈로그 컬럼이 없습니다. database/materials-catalog-v2.sql 을 적용하세요. 코드만 싣습니다.');
      }
    }
    for (const r of rows || []) if (r && r.code) byCode.set(String(r.code), r);
  }
  return codes.map((code) => {
    const r = byCode.get(code);
    return {
      code,
      known: Boolean(r),
      color_name: (r && r.color_name) || code,
      color_hex: normalizeHex(r && r.color_hex),
      vendor_code: (r && r.vendor_code) || null,
      series: (r && r.series) || null,
      finish: (r && r.finish) || null,
      tone: (r && r.tone) || null,
    };
  });
}

/** '#rrggbb' 만 통과 — 문서에 그대로 style 로 들어가므로 엄격히 본다. */
export function normalizeHex(v) {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toLowerCase() : null;
}

/**
 * 같은 설계의 직전 work_order (rev 가장 높은 것). 발행 전에 부른다.
 * 요약이 없는 v1 문서면 그 문서의 스냅샷에서 자재를 읽어 요약한다.
 */
export async function collectPrevRev(env, designId, curDigest) {
  const prev = await selectOne(env, 'design_documents', {
    design_id: `eq.${designId}`,
    doc_type: 'eq.work_order',
    select: 'id,rev,doc_no,snapshot_id,render_payload',
    order: 'rev.desc',
  });
  if (!prev) return null;

  let prevDigest = Array.isArray(prev.render_payload && prev.render_payload.parts_digest)
    ? prev.render_payload.parts_digest
    : null;
  let snapshotRev = null;
  if (!prevDigest) {
    const snap = await selectOne(env, 'design_snapshots', {
      id: `eq.${prev.snapshot_id}`,
      select: 'rev,bom_payload',
    });
    prevDigest = partsDigest(materialsOf(snap));
    snapshotRev = snap ? snap.rev : null;
  }

  return {
    document_id: prev.id,
    rev: prev.rev,
    doc_no: prev.doc_no,
    snapshot_rev: snapshotRev,
    diff: diffParts(prevDigest, curDigest),
  };
}

/** 발행 시 render_payload 에 합칠 v2 필드 전부. */
export async function gatherWorkOrderPayload(env, { designId, snapshot, collect = null, prevRev: withPrev = true }) {
  const design = (snapshot && snapshot.design_payload) || {};
  const items = Array.isArray(design.items) ? design.items : [];
  const materials = materialsOf(snapshot);
  const digest = partsDigest(materials);

  const by = { contentHash: (snapshot && snapshot.content_hash) || null };
  // collect = 그림 목록을 주는 함수 (간편 플래너 미리보기 — 본문의 그림), 없으면 design_renders · prevRev false = 이전 판 차이를 읽지 않는다
  const take = collect || ((kind) => collectRenders(env, designId, items, kind, by));
  const [renders, isoRenders, planRenders, insideRenders, swatches, prevRev] = await Promise.all([
    take('front', items, by),
    take('iso', items, by),
    take('plan', items, by),
    take('inside', items, by),
    collectSwatches(env, materials),
    withPrev ? collectPrevRev(env, designId, digest) : null,
  ]);

  const cutPlan = snapshot && snapshot.cut_plan_payload ? snapshot.cut_plan_payload : null;
  // CAD 베타 PR17: 판재 도면 도장 — 발행 때의 스냅샷 rev · content_hash · 규칙 버전 (명세가 있는 스냅샷만)
  const asm = snapshot && snapshot.bom_payload && snapshot.bom_payload.assembly;
  const cad = asm && typeof asm === 'object'
    ? { schema: asm.schema || null, rules_version: asm.rulesVersion || null, snapshot_rev: snapshot.rev ?? null, content_hash: snapshot.content_hash || null }
    : null;

  return {
    work_order_version: WORK_ORDER_VERSION,
    renders,
    // 플래너 ISO 도면 (2026-11-05) — 있을 때만 싣는다 (옛 설계 · 상세설계는 정면도 그대로)
    ...(isoRenders.some((r) => r.path) ? { iso_renders: isoRenders } : {}),
    ...(planRenders.some((r) => r.path) ? { plan_renders: planRenders } : {}),
    // 속 구조 정면도 (2026-11-19 — 조립 지시서의 모듈 카드가 모듈 자리로 잘라 보인다). 다른 판의 그림뿐이면 그 사실만 싣는다
    ...(insideRenders.some((r) => r.path || r.stale) ? { inside_renders: insideRenders } : {}),
    drawing_version: DRAWING_VERSION,
    swatches,
    cut_plan: cutPlan,
    parts_digest: digest,
    prev_rev: prevRev,
    labor: { ...LABOR_STANDARDS },
    ...(cad ? { cad } : {}),
  };
}

/** 문서 totals 에 더할 수량 — 시트 수(배치 있을 때)와 라벨 수(Σ qty). */
export function workOrderTotals(snapshot, cutPlan) {
  const materials = materialsOf(snapshot);
  // 석재 상판은 상판 업체가 가져와 라벨을 붙이지 않는다
  const labelCount = materials.filter((m) => !isOutsourcedTopRow(m)).reduce((s, m) => s + Math.max(0, Math.round(numOrNull(m.qty) || 0)), 0);
  const sheetCount = cutPlan && Array.isArray(cutPlan.sheets)
    ? cutPlan.sheets.length
    : (snapshot && Number.isFinite(Number(snapshot.sheet_count)) && snapshot.sheet_count !== null
      ? Number(snapshot.sheet_count)
      : null);
  return { sheet_count: sheetCount, label_count: labelCount };
}
