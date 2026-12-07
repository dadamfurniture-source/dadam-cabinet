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
 *   합친 도어인지는 **엔진이 그 모듈의 경첩 행 비고에 적은 확인 글**로 안다 (hasMergedDoorNote — docs/design-rules/sink.md §5.1
 *   「알림과 경첩 행 비고에 「합친 도어 — 단 이음 자리 경첩 확인」 한 줄을 남긴다」). 글이 없는 행(예전 설계 · 옛 스냅샷)은 아무것도 달라지지 않는다.
 */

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
