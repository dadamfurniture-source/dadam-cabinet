/**
 * 세라믹 상판 원장 장수 (2026-12-03 대표님 「세라믹은 1장당 가격으로 책정하고 나머지 상판은 m당 책정」 ·
 *   질문 창 「원장에 조각 배치」 · 원장 기본 3200 × 1600 — 생산 설정에서 바꾼다).
 *
 *   상판 조각(길이 × 깊이)을 원장에 줄(띠)로 놓는다 — 줄의 폭 = 그 줄 첫 조각의 깊이, 조각은 원장 길이 방향으로만 (돌리지 않는다).
 *   원장보다 긴 조각은 원장 길이마다 끊어 놓는다 (이어 붙이는 것으로 본다).
 *   차례: 깊이 큰 것 → 길이 긴 것. 조각마다 들어가는 첫 줄 → 없으면 남은 폭이 되는 첫 원장에 새 줄 → 없으면 새 원장.
 *   톱날 · 여백은 넣지 않는다 (정해진 값이 없다).
 * 순수 함수.
 */

/**
 * @param {Array<[number, number]>} pieces  [길이 mm, 깊이 mm]
 * @param {{length:number, width:number}} slab  원장 (mm)
 * @returns {number|null}  장수 — 조각이 없거나 원장 크기가 없거나 원장 폭보다 깊은 조각이 있으면 null
 */
export function topSheetsOf(pieces, slab) {
  const SL = Number(slab && slab.length);
  const SW = Number(slab && slab.width);
  if (!(SL > 0) || !(SW > 0) || !Array.isArray(pieces) || !pieces.length) return null;
  const chunks = [];
  for (const p of pieces) {
    const L = Number(Array.isArray(p) ? p[0] : NaN);
    const D = Number(Array.isArray(p) ? p[1] : NaN);
    if (!(L > 0) || !(D > 0)) continue;
    if (D > SW) return null;
    let rest = L;
    while (rest > SL) { chunks.push([SL, D]); rest -= SL; }
    if (rest > 0) chunks.push([rest, D]);
  }
  if (!chunks.length) return null;
  chunks.sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const slabs = []; // 원장마다 쓴 폭
  const rows = []; // { slab, depth, used }
  for (const [L, D] of chunks) {
    const row = rows.find((r) => r.depth >= D && SL - r.used >= L);
    if (row) { row.used += L; continue; }
    let s = slabs.findIndex((used) => SW - used >= D);
    if (s < 0) { slabs.push(0); s = slabs.length - 1; }
    slabs[s] += D;
    rows.push({ slab: s, depth: D, used: L });
  }
  return slabs.length;
}
