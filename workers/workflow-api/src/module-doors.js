/**
 * 모듈의 도어 장수 — 키큰장 단 「합친 도어」 · 붙박이장 「나눈 도어」 (2026-12-07 대표님, 엔진 extractors.js
 *   bomTallDoorMergeOf · bomWardrobeDoorSplitOf — docs/design-rules/sink.md §5.1 「도어 합치기」 · wardrobe.md 「도어 나누기」).
 *
 * 모듈의 doorCount 는 「그 모듈 폭에 도어가 몇 짝인가」(외짝 1 · 양문 2)다. 두 옵션에서는 실제로 만드는 도어 장수와 다르다:
 *   합친 도어  구간 맨 아래 단(doorMerge.role 'door')이 합친 도어를 내고, 그 위 단(role 'none')은 도어 · 경첩을 내지 않는다 —
 *              위 단의 doorCount 는 그대로 1 · 2 라, 그대로 읽으면 도어 없는 단에 「도어 1」 · 「도어 달기」 칸이 나온다.
 *   나눈 도어  통 하나(doorSplit true)에 도어 행이 둘(아래 · 위) — 양문이면 2짝이 아니라 4장.
 *
 * 합칠지 · 나눌지는 엔진이 정한다 (값이 있어도 안 합치는 · 안 나누는 경우가 있다 — 서랍 단이 낀 구간 · 몸통이 하나인 통 …).
 * 여기서는 그 규칙을 다시 셈하지 않고 **동결 BOM 의 도어 행**만 본다 (자재 행 moduleKey = `${품목 차례}-${모듈 id}`):
 *   role 'none' 인 단  그 모듈의 자재 행은 있는데 도어 행이 없으면 0 (합쳐졌다). 도어 행이 있으면 doorCount 그대로 (안 합쳤다).
 *   doorSplit 인 통    그 모듈의 도어 행이 둘 이상이면 그 수량 합 (나눴다). 아니면 doorCount 그대로 (안 나눴다).
 * 값이 없는 모듈(예전 설계 · 옛 스냅샷) · 모듈 id 가 없거나 자재 행에서 그 모듈을 못 찾는 경우는 doorCount 그대로 — 예전 출력이 달라지지 않는다.
 *
 * 간편 플래너(planner-lite)가 보낸 동결본 (2026-12-08): 설계 모듈에 doorMerge 를 싣지 않는다 (server/app-send.js designItemsOf — 모듈 id 도 없고,
 *   자재 · 철물 행의 moduleKey 는 `플래너 모듈 키|엔진 모듈 키` 라 설계 모듈과 짝을 짓지 못한다). 도어 장수는 플래너가 엔진 도어 행에서 세어 보내므로 맞다.
 *   합친 도어인지는 **엔진이 그 모듈의 행 비고에 적은 글**로 안다 (hasMergedDoor) — 도어 행 비고 「합친 도어 (N단) · 푸쉬」(mergedDoorTiersOf),
 *   또는 경첩 행 비고의 확인 글 「합친 도어 — 단 이음 자리 경첩 확인」(hasMergedDoorNote — docs/design-rules/sink.md §5.1. 엔진이 경첩 자리를 정해
 *   이음 자리를 다 피하면 이 글은 없다 — 2026-12-08). 글이 없는 행(예전 설계 · 옛 스냅샷)은 아무것도 달라지지 않는다.
 */

import { parseBoringNote } from './work-order-data.js';

/** 엔진이 합친 도어의 경첩 행 비고에 적는 확인 글 — js/detaildesign/extractors.js BOM_DOOR_MERGE_CHECK 와 같은 글 (엔진 글 그대로 찾는다, 여기서 짓지 않는다) */
export const DOOR_MERGE_CHECK = '합친 도어 — 단 이음 자리 경첩 확인';

/**
 * 철물 행에 합친 도어 확인 글이 든 경첩 행이 있는가 (한 모듈의 철물 행을 넘긴다).
 * @param {Array} hardware 동결 BOM 철물 행 (그 모듈 것)
 */
export function hasMergedDoorNote(hardware) {
  return Array.isArray(hardware) && hardware.some((h) => !!h && h.category === '경첩' && typeof h.note === 'string' && h.note.includes(DOOR_MERGE_CHECK));
}

/** 도어 자재 행 (여닫이 도어 — 서랍 앞판은 아니다). work-order-data.js doorRowsForHinge 와 같은 판정 */
export const isDoorRow = (row) => !!row && (row.slot === 'door' || row.part === '도어');

/**
 * 엔진이 합친 도어의 **도어 행 비고**에 적는 글 — js/detaildesign/extractors.js addTallTierParts 「합친 도어 (N단) · 푸쉬」.
 *   도어 색 비고(카탈로그 라벨)가 있으면 그 뒤에 「 · 」 로 붙는다 — 비고 맨 앞이거나 「 · 」 바로 뒤의 것만 본다.
 *   (2026-12-08 — 경첩 자리를 엔진이 정하게 되면 경첩 행의 확인 글은 이음 자리를 다 피했을 때 사라진다. 도어 행의 이 글은 남는다.)
 */
const MERGED_DOOR_ROW_RE = /(?:^| · )합친 도어 \((\d+)단\)/;

/**
 * 도어 행이 합친 도어인가 → 한 장으로 덮는 단 수 N. 합친 도어가 아니면(글이 없으면) null.
 * @param {object} row 동결 BOM 자재 행
 */
export function mergedDoorTiersOf(row) {
  if (!isDoorRow(row) || typeof row.note !== 'string') return null;
  const m = MERGED_DOOR_ROW_RE.exec(row.note);
  const n = m ? Number(m[1]) : NaN;
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * 한 모듈의 행에 합친 도어가 있는가 — 도어 행 비고 「합친 도어 (N단)」, 또는 (이미 낸 지시서의 동결본) 경첩 행 비고의 확인 글.
 * @param {Array} rows     그 모듈의 자재 행
 * @param {Array} hardware 그 모듈의 철물 행
 */
export function hasMergedDoor(rows, hardware) {
  return (Array.isArray(rows) && rows.some((r) => mergedDoorTiersOf(r) !== null)) || hasMergedDoorNote(hardware);
}

/**
 * 경첩 자리를 위 · 아래 끝에서 잰 치수로 (2026-12-08 대표님 「통일된 위아래 치수로 — 위에서 110, 700, 아래에서 110, 700」).
 *   자리를 정하지 않는다 — 엔진 보링 값(도어 위 끝 기준 mm)을 **적는 방식만** 바꾼다: 반으로 갈라 위쪽 것은 그대로(위 끝에서),
 *   아래쪽 것은 도어 높이 − 값(아래 끝에서 — 아래 끝에 가까운 것부터), 홀수면 가운데 것은 위 끝에서 잰 값 그대로.
 *   값이 도어 안(0 < 값 < 높이)에 오름차순으로 있지 않으면 null — 바꿔 적지 않는다 (부르는 쪽이 엔진 글 그대로 둔다).
 * @param {number[]} positions 보링 값 (도어 위 끝 기준)
 * @param {number} doorH       도어 높이
 * @returns {{top:number[], middle:number|null, bottom:number[]}|null}
 */
export function hingeEndsOf(positions, doorH) {
  const H = Number(doorH);
  const ps = Array.isArray(positions) ? positions.map(Number) : [];
  if (!(H > 0) || !ps.length || ps.some((p, i) => !Number.isFinite(p) || p <= 0 || p >= H || (i > 0 && p <= ps[i - 1]))) return null;
  const half = Math.floor(ps.length / 2);
  return {
    top: ps.slice(0, half),
    middle: ps.length % 2 ? ps[half] : null,
    bottom: ps.slice(ps.length - half).reverse().map((p) => H - p),
  };
}

/** hingeEndsOf 의 글 — 「위에서 110 · 726 / 아래에서 110 · 726」 · 홀수면 「위에서 110 / 가운데 688 (위에서) / 아래에서 110」 */
export function hingeEndsText(ends, fmt = String) {
  if (!ends) return '';
  return [
    ends.top.length ? `위에서 ${ends.top.map(fmt).join(' · ')}` : '',
    ends.middle !== null ? `가운데 ${fmt(ends.middle)} (위에서)` : '',
    ends.bottom.length ? `아래에서 ${ends.bottom.map(fmt).join(' · ')}` : '',
  ].filter(Boolean).join(' / ');
}

/**
 * 합친 도어의 경첩 행 → 위 · 아래 끝 치수 + 비고의 나머지 글 (보링 괄호 뒤 — 확인 글 · [확인 필요] 등 엔진 글 그대로).
 *   보링 값은 행의 boring[] 을 먼저, 없으면 비고 「(보링: …)」 (work-order-data.js parseBoringNote). 못 읽으면 null.
 * @param {object} hingeRow 경첩 행
 * @param {number} doorH    그 도어의 높이 (도어 행 h)
 * @returns {{ends:object, rest:string}|null}
 */
export function mergedHingeOf(hingeRow, doorH) {
  if (!hingeRow || hingeRow.boringSide === 'top') return null;
  const parsed = parseBoringNote(hingeRow);
  const ends = parsed ? hingeEndsOf(parsed.positions, doorH) : null;
  if (!ends) return null;
  const note = typeof hingeRow.note === 'string' ? hingeRow.note : '';
  const m = /\(\s*보링\s*:[^)]*\)(.*)$/.exec(note);
  return { ends, rest: (m ? m[1] : note).replace(/^[\s·]+/, '').trim() };
}

/** 합친 도어 값이 있는 단 */
const mergeRoleOf = (m) => (m && m.doorMerge && typeof m.doorMerge === 'object' ? m.doorMerge.role : null);

/** 이 모듈이 합친 · 나눈 도어 값을 실었나 (값이 없으면 예전 그대로 읽는다) */
export function hasDoorOption(module) {
  return !!module && (mergeRoleOf(module) === 'door' || mergeRoleOf(module) === 'none' || module.doorSplit === true);
}

/** 그 모듈의 자재 행 (모듈 id 가 없으면 null — 짐작하지 않는다) */
function rowsOfModule(module, itemIndex, materials) {
  if (!module || module.id === undefined || module.id === null || String(module.id) === '') return null;
  if (!Number.isInteger(itemIndex) || itemIndex < 0 || !Array.isArray(materials)) return null;
  const key = `${itemIndex}-${module.id}`;
  const rows = materials.filter((r) => r && r.moduleKey === key);
  return rows.length ? rows : null;
}

/**
 * 모듈의 도어 장수 (머리말). 값이 없거나 판단할 수 없으면 module.doorCount 를 **그대로** 돌려준다 (숫자로 바꾸지 않는다 — 부르는 쪽이 예전처럼 다룬다).
 * @param {object} module     동결 설계의 모듈 (design_payload.items[i].modules[j])
 * @param {number} itemIndex  품목 차례 i
 * @param {Array} materials   동결 BOM 자재 행 (bom_payload.materials)
 */
export function moduleDoorCount(module, itemIndex, materials) {
  const raw = module ? module.doorCount : undefined;
  const role = mergeRoleOf(module);
  const split = !!module && module.doorSplit === true;
  if (role !== 'none' && !split) return raw;
  const rows = rowsOfModule(module, itemIndex, materials);
  if (!rows) return raw;
  const doors = rows.filter(isDoorRow);
  if (role === 'none' && doors.length === 0) return 0;
  if (split && doors.length >= 2) return doors.reduce((s, r) => s + (Number(r.qty) || 0), 0);
  return raw;
}
