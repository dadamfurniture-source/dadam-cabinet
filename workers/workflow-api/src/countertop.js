/**
 * 상판 발주 요청서 — 동결 스냅샷 → 상판 한 장마다 요청 데이터 (순수).
 * docs/01-plan/work-reports-archive.plan.md §2.2 · §8.1 (사장님 결정 2026-10-18).
 *
 *   재질 · 두께   BOM 상판 행 (사양 topMaterial · topThickness — 인조대리석 12·50 / 엔지니어드 스톤 12·20 / 세라믹 12)
 *   치수         BOM 상판 행 그대로 (도면 치수로 바로 발주 — 실측 확정 칸 없음, Q12). 이음은 업체 판단
 *   타공         개수대 · 쿡탑 모듈 자리 → 상판 좌측 끝에서 중심. 크기는 사양에서 고른 가전 모델(appliance_models)의
 *                cutout_w/d/r_mm, 수전은 싱크볼 모델의 faucet_hole_mm (Q10). 모델이 없으면 [확인 필요]
 *   마감         뒷턱 · 앞턱(등뜨기) · 물끊기 · 옆면 — 품목 사양 'on'/'off' 가 생산 설정 기본값을 덮어쓴다 (Q9)
 *   한 장 탑뷰    품목마다 요청 한 장 — 하부장만 배치 그대로(위에서 본 모습) · 개수대 · 가스대 표시 · 전체 치수 (2026-11-05 사장님
 *                「끊김 위치는 표시할 필요 없어 · 재단은 업체에서 알아서」). 엔진이 끊긴 상판을 여러 행으로 내도(bomTopRunsOf) 한 장에 그리고,
 *                하부장 위 수납장이 선 칸만 「상판 없음」. 실제 상판 길이 합(topLength)은 수량 셈에.
 *   모델         싱크볼 · 수전 · 쿡탑 — 사양 sinkModelId · faucetModelId · cooktopModelId (appliance_models)
 *   뒷백 · 뒷선반  뒷백 = 뒷턱(백가드) · 뒷선반 = 벽 쪽 선반 따로 — 사양 topRearShelf · D · H (기본값 없음)
 *   발주 마감     설치일 − 4 근무일 (Q11 · 근무일 기준)
 */

import { materialsOf, OUTSOURCED_TOP_MATERIALS } from './work-order-data.js';

/**
 * 석재 상판 발주 길이 — 1의 자리를 올려 10 단위 (2026-12-02 대표님 「가상 테스트 중인데 2400인데 상판 발주는 2398」 →
 *   「롤백 하고, 1의 자리 숫자를 올림 해서 10단위로 만들어줘」 — 2398 → 2400 · 2401 → 2410 · 2400 그대로).
 *   간편 플래너가 BOM 상판 줄을 이미 올려 보낸다 (server/bom.js topOrderRowOf). 예전 동결본 · 그림 길이(칸 + 마감)도 여기서 같이 올려
 *   요청서 길이 · 수량이 10 단위이고, 올림만큼의 차이는 [확인 필요]로 세지 않는다. MDF · PB 상판은 그대로.
 */
export const TOP_ORDER_STEP = 10;
export function topOrderLengthOf(len, material) {
  const n = Number(len) || 0;
  if (!OUTSOURCED_TOP_MATERIALS.includes(String(material || '').trim()) || !(n > 0)) return n;
  return Math.ceil(Math.round(n * 1000) / 1000 / TOP_ORDER_STEP) * TOP_ORDER_STEP;
}
import { isCornerItem, isoModel, runLengths } from './templates/isometric.js';
import { DEFAULT_COUNTERTOP } from './production/standards.js';
import { fixturePartNames } from './fixture-parts.js';

/** 재질 → 생산 설정 vendors 키 (재질마다 업체가 다르다, Q7) */
export const TOP_VENDOR_KEY = Object.freeze({
  '인조대리석': 'topMarble',
  '엔지니어드 스톤': 'topStone',
  '세라믹': 'topCeramic',
  'PT': 'topPt',   // 2026-12-03 대표님 「PT 상판 30T · 상판 업체 발주」
});

const num = (v) => {
  const x = parseFloat(v);
  return Number.isFinite(x) ? x : null;
};

export function isSinkModule(m) {
  return Boolean(m) && (m.type === 'sink' || m.hasSink === true || m.has_sink === true || /개수대|싱크/.test(String(m.name || '')));
}

export function isCookModule(m) {
  return Boolean(m) && (m.type === 'cook' || m.hasCooktop === true || m.has_cooktop === true || /가스대|쿡탑|인덕션/.test(String(m.name || '')));
}

const finW = (type, w) => (type && type !== 'None' ? num(w) || 0 : 0);

/** 'on' · 'off' 면 그것, 아니면 기본값 */
const toggle = (v, def) => (v === 'on' || v === true ? true : v === 'off' || v === false ? false : Boolean(def));
const heightOr = (v, def) => (num(v) > 0 ? num(v) : def);

/** 옆면 — 사양이 없으면 몰딩 · 휠라 쪽은 벽, EP · 없음 쪽은 노출 (벽 아닌 쪽만 마감이 기본). 옆에 장(키큰장 · 하부장 위 수납장)이 붙으면 'cabinet' */
function sideOf(spec, finishType, cabinet = false) {
  if (spec === 'exposed' || spec === 'wall') return spec;
  if (cabinet) return 'cabinet';
  return finishType === 'Molding' || finishType === 'Filler' ? 'wall' : 'exposed';
}

const isOnTop = (m) => Boolean(m) && m.cabinetOnTop === true;

/**
 * 장마다 나뉜 상판 (2026-12-09 대표님 「모든 하부장 모듈이 상판을 선택」 → 「있음 · 없음 + 재질 · 두께도 모듈마다」) — 간편 플래너가 품목 사양 topPieces 로 보낸다:
 *   [{ x: 상판 왼쪽 바깥 끝(왼쪽 마감재 포함)에서, w: 길이, material, t, y: 윗면 높이 }]. 한 장 설계에는 칸이 없다 → null (예전 그대로).
 */
export function topPiecesOf(item) {
  const raw = item && item.specs && Array.isArray(item.specs.topPieces) ? item.specs.topPieces : [];
  const list = raw
    .filter((p) => p && num(p.x) !== null && num(p.w) > 0 && typeof p.material === 'string' && p.material && num(p.t) > 0)
    .map((p) => ({ x: Math.round(num(p.x)), w: Math.round(num(p.w)), material: p.material, t: num(p.t), y: num(p.y) }));
  return list.length ? list : null;
}
const topKeyOf = (material, t) => `${String(material || '')}|${num(t) || 0}`;

/** day 보다 앞선 n 번째 근무일 (월~금 · 공휴일 제외). 설치 10/24(금) − 4 → 10/20(월). */
export function workdaysBefore(day, n, holidays = []) {
  if (!day) return null;
  const off = new Set((holidays || []).map((h) => String(h).slice(0, 10)));
  let t = Date.parse(`${String(day).slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(t)) return null;
  let left = Math.max(1, Math.round(Number(n) || 1));
  while (left > 0) {
    t -= 86400000;
    const s = new Date(t).toISOString().slice(0, 10);
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6 && !off.has(s)) left -= 1;
  }
  return new Date(t).toISOString().slice(0, 10);
}

/** 모델 행 → 요청서 칸 (없으면 null) */
function modelOf(models, id) {
  if (!id || !models) return null;
  const m = models instanceof Map ? models.get(id) : models[id];
  if (!m) return null;
  return {
    id,
    name: [m.brand, m.model_name].filter(Boolean).join(' '),
    code: m.model_code || null,
    w: num(m.cutout_w_mm),
    d: num(m.cutout_d_mm),
    r: num(m.cutout_r_mm),
    faucet: num(m.faucet_hole_mm),
  };
}

/** 스냅샷에 상판 행이 있나 (생산 계획의 상판 발주 마감 대상) */
export function hasCountertop(bomPayload) {
  const rows = bomPayload && Array.isArray(bomPayload.materials) ? bomPayload.materials : [];
  return rows.some((m) => m && (m.slot === 'top' || m.part === '상판'));
}

/**
 * @param {Object} snapshot  동결 스냅샷 (design_payload · bom_payload)
 * @param {Object} opts      { countertop: 생산 설정 기본값, models: Map<id, appliance_models 행> }
 * @returns {Array} 상판 한 장마다 요청
 */
export function countertopRequests(snapshot, { countertop = DEFAULT_COUNTERTOP, models = null } = {}) {
  const def = { ...DEFAULT_COUNTERTOP, ...(countertop || {}) };
  const items = (snapshot && snapshot.design_payload && Array.isArray(snapshot.design_payload.items)) ? snapshot.design_payload.items : [];
  const rows = materialsOf(snapshot).filter((m) => m.slot === 'top' || m.part === '상판');
  // 품목 순번 = 엔진 partId 맨 앞 숫자. 간편 플래너 줄 부재는 `line|0-ep-top-0` (앞머리 line| 를 뗀다, 2026-11-05)
  const idxOf = (row, i) => {
    const idx = parseInt(String(row.partId || '').replace(/^line\|/, ''), 10);
    return Number.isInteger(idx) ? idx : i;
  };
  // 품목마다 한 장 (2026-11-05 사장님 「끊김 위치는 표시할 필요 없어 · 재단은 업체에서」) — 엔진이 끊긴 상판을 여러 행으로 내도 발주서는 한 장
  const byItem = new Map();
  rows.forEach((row, i) => {
    const k = idxOf(row, i);
    if (!byItem.has(k)) byItem.set(k, []);
    byItem.get(k).push(row);
  });
  // 재질 · 두께가 다른 줄은 따로 한 장 (2026-12-09 모듈마다 상판 — 업체가 다르다). 한 가지뿐이면 예전처럼 품목마다 한 장
  const entries = [...byItem.entries()].flatMap(([idx, list], ord) => {
    const groups = new Map();
    list.forEach((r) => { const k = topKeyOf(r.material, r.thickness); groups.set(k, [...(groups.get(k) || []), r]); });
    return groups.size > 1 ? [...groups.values()].map((g, k) => [idx, g, ord, { k, n: groups.size }]) : [[idx, list, ord, null]];
  });
  return entries.map(([idx, list, ri, part]) => {
    const row = list[0];
    const item = items[idx] || items[ri] || {};
    const specs = item.specs || {};
    const modules = Array.isArray(item.modules) ? item.modules : [];
    const lower = modules.filter((m) => m && m.pos === 'lower' && m.type !== 'tall'); // 하부장만 — 키큰장은 상판이 안 지나간다
    const xsKnown = lower.length > 0 && lower.every((m) => num(m._x) !== null);
    const ordered = xsKnown ? [...lower].sort((a, b) => num(a._x) - num(b._x)) : lower;
    const thickness = num(row.thickness) || 12;
    const corner = isCornerItem(item);
    // 실제 상판 길이 합 (BOM) — 석재면 10 단위 올림 (topOrderLengthOf — 예전 동결본도)
    const topLength = topOrderLengthOf(Math.round(list.reduce((s2, r) => s2 + (num(r.w) || 0), 0)), row.material);

    // 탑뷰 하부장 배치 — 줄 왼쪽 끝(왼쪽 마감 포함)에서. 마감 폭은 플래너가 준 값(topFinishLeftW · RightW), 없으면 사양 좌 · 우 마감
    const leftFin = num(specs.topFinishLeftW) !== null ? num(specs.topFinishLeftW) : finW(specs.finishLeftType, specs.finishLeftWidth);
    const minX = xsKnown ? num(ordered[0]._x) : 0;
    let seq = 0;
    const planMods = ordered.map((m) => {
      const w = num(m.w) || 0;
      const x = leftFin + (xsKnown ? num(m._x) - minX : seq);
      seq += w;
      const kind = isOnTop(m) ? 'onTop' : isSinkModule(m) ? 'sink' : isCookModule(m) ? 'cook' : 'plain';
      return { x: Math.round(x), w: Math.round(w), kind, no: modules.indexOf(m) + 1, name: String(m.name || '').split(' — ')[0] };
    });
    // 장마다 나뉜 상판 — 모듈이 놓인 장으로 칸을 가른다: 이 요청서의 장(같은 재질 · 두께) · 다른 상판(other) · 상판 없음(noTop)
    const pieces = corner ? null : topPiecesOf(item);
    const myKey = topKeyOf(row.material, thickness);
    if (pieces) planMods.forEach((m) => {
      if (m.kind === 'onTop') return;
      const cx = m.x + m.w / 2;
      const p = pieces.find((q) => cx >= q.x && cx < q.x + q.w);
      if (!p) m.kind = 'noTop';
      else if (topKeyOf(p.material, p.t) !== myKey) m.kind = 'other';
    });
    const lineEnd = planMods.length ? Math.max(...planMods.map((m) => m.x + m.w)) : 0;
    const covered = planMods.filter((m) => m.kind !== 'onTop').reduce((s2, m) => s2 + m.w, 0);
    // 오른쪽 마감 — 플래너 값, 없으면 상판 길이 합에서 모듈 · 왼쪽 마감을 뺀 나머지 (예전 사양 · 엔진 상판 폭과 같은 셈)
    const rightFin = num(specs.topFinishRightW) !== null ? num(specs.topFinishRightW) : Math.max(0, topLength - covered - leftFin);
    const drawn = Math.round(lineEnd + rightFin);
    //   장마다 나뉜 상판은 이 요청서의 장 길이 합 (BOM 줄 — 줄 전체가 아니다)
    const length = corner || pieces || part ? topLength : topOrderLengthOf(drawn, row.material);   // 전체 치수 — 상판 바깥 끝에서 끝 (석재면 10 단위 올림)
    // 그림 길이(칸 + 마감)와 BOM 상판 길이 합이 어긋나면 요청서에 [확인 필요] — 어느 쪽이 맞는지 지어내지 않는다
    const onTopW = planMods.filter((m) => m.kind === 'onTop').reduce((s2, m) => s2 + m.w, 0);
    //   그림 쪽도 같이 올려 견준다 — 올림만큼(9 이하)의 차이는 어긋남이 아니다
    const bomGap = corner || !planMods.length || pieces || part ? 0 : Math.round(topOrderLengthOf(drawn - onTopW, row.material) - topLength);

    // 타공 — 줄 왼쪽 끝에서 모듈 중심. 코너 품목은 펼친 길이 기준
    const sinkModel = modelOf(models, specs.sinkModelId);
    const cookModel = modelOf(models, specs.cooktopModelId);
    const faucetModel = modelOf(models, specs.faucetModelId);
    const cutouts = [];
    planMods.forEach((m) => {
      if (m.kind === 'sink') cutouts.push({ kind: 'sink', label: '싱크볼', center: Math.round(m.x + m.w / 2), no: m.no, model: sinkModel });
      else if (m.kind === 'cook') cutouts.push({ kind: 'cooktop', label: '쿡탑', center: Math.round(m.x + m.w / 2), no: m.no, model: cookModel });
    });
    if (cutouts.some((c) => c.kind === 'sink')) {
      const dia = faucetModel && faucetModel.faucet ? faucetModel.faucet : sinkModel ? sinkModel.faucet : null;
      cutouts.push({ kind: 'faucet', label: '수전', center: null, at: '싱크볼 뒤 중앙', dia, model: faucetModel || null, sinkModel });
    }
    // 장마다 나뉜 상판 — 업체는 그 장을 받는다: 중심을 그 장의 왼쪽 끝에서도 잰다 (from = 장 왼쪽 끝 · center 는 그림 자리라 줄 기준 그대로)
    if (pieces) cutouts.forEach((c) => {
      if (c.center === null) return;
      const p = pieces.find((q) => c.center >= q.x && c.center < q.x + q.w);
      if (p && p.x > 0) c.from = p.x;
    });

    // 옆면 — 키큰장에 붙거나 줄 끝 모듈 위에 수납장이 서 있으면 「장 옆」
    const talls = modules.filter((m) => m && m.pos === 'lower' && m.type === 'tall' && num(m._x) !== null);
    const x0 = xsKnown ? minX : null;
    const x1 = xsKnown && ordered.length ? num(ordered[ordered.length - 1]._x) + (num(ordered[ordered.length - 1].w) || 0) : null;
    const tallAt = (x, left) => x !== null && talls.some((t) => Math.abs((left ? num(t._x) + (num(t.w) || 0) : num(t._x)) - x) <= 1);
    const cabinetLeft = tallAt(x0, true) || (planMods.length > 0 && planMods[0].kind === 'onTop');
    const cabinetRight = tallAt(x1, false) || (planMods.length > 0 && planMods[planMods.length - 1].kind === 'onTop');

    // 간편 플래너 코너 — 품목이 벽마다라(앱 품목 = 벽) 상판 줄 부재(line|)는 설계 전체 한 번. 하부장이 두 벽 이상이면 벽마다 모듈을 모으고
    //   그림은 플래너가 그려 보낸 탑뷰(plan 렌더)로 — 앱은 벽 사이 자리를 모른다 (2026-11-05)
    const plannerWalls = list.every((r) => /^line\|/.test(String(r.partId || ''))) ? items
      .map((it) => ({ it, lower: (Array.isArray(it.modules) ? it.modules : []).filter((m) => m && m.pos === 'lower' && m.type !== 'tall') }))
      .filter((x) => x.lower.length) : [];
    const multiWall = plannerWalls.length > 1;
    // 벽 품목의 모듈이 이 요청서의 장 위에 있나 — 장마다 나뉜 벽만 가른다 (그 밖은 예전처럼 모두)
    const onMyPiece = (it, lower, m) => {
      const ps = topPiecesOf(it);
      const xs = lower.map((q) => num(q._x));
      if (!ps || xs.some((v) => v === null)) return true;
      const cx = (num(it.specs && it.specs.topFinishLeftW) || 0) + num(m._x) - Math.min(...xs) + (num(m.w) || 0) / 2;
      const p = ps.find((q) => cx >= q.x && cx < q.x + q.w);
      return Boolean(p) && topKeyOf(p.material, p.t) === myKey;
    };
    if (multiWall) {
      cutouts.length = 0;
      plannerWalls.forEach(({ it, lower }) => {
        const label = it.labelName || it.name || '';
        const mods = Array.isArray(it.modules) ? it.modules : [];
        lower.filter((m) => !isOnTop(m) && onMyPiece(it, lower, m)).forEach((m) => {
          const no = mods.indexOf(m) + 1;
          if (isSinkModule(m)) cutouts.push({ kind: 'sink', label: '싱크볼', center: null, at: `${label} ${no}번 칸 가운데`, no, model: sinkModel });
          else if (isCookModule(m)) cutouts.push({ kind: 'cooktop', label: '쿡탑', center: null, at: `${label} ${no}번 칸 가운데`, no, model: cookModel });
        });
      });
      if (cutouts.some((c) => c.kind === 'sink')) {
        cutouts.push({ kind: 'faucet', label: '수전', center: null, at: '싱크볼 뒤 중앙', dia: faucetModel && faucetModel.faucet ? faucetModel.faucet : sinkModel ? sinkModel.faucet : null, model: faucetModel || null, sinkModel });
      }
    }
    // 설계에서 고른 설비 상품 이름 (간편 플래너 specs.fixtureParts — 2026-11-19 사장님 「앱으로 보낼 때 같이」).
    //   타공 치수는 없다 — 모델(appliance_models)이 없는 타공 줄에 이름만 같이 적는다 ([확인 필요] 는 그대로)
    const partNames = fixturePartNames(multiWall ? plannerWalls.map((x) => x.it) : [item]);
    cutouts.forEach((c) => {
      if (partNames[c.kind]) c.part = partNames[c.kind];
    });
    // 이 요청서의 장 — 자리 · 윗면 높이는 플래너 사양, 길이는 BOM 줄 (발주 길이). 한 장 설계는 칸이 없다
    const pieceItems = multiWall ? plannerWalls.map((x) => x.it) : [item];
    const allPieces = pieceItems.flatMap((it) => (topPiecesOf(it) || []).map((p) => ({ ...p, wall: it.labelName || it.name || '' })));
    const split = Boolean(part) || allPieces.length > 0;
    const myPieces = allPieces.filter((p) => topKeyOf(p.material, p.t) === myKey).map((p) => ({ ...(multiWall ? { wall: p.wall } : {}), x: p.x, w: p.w, y: p.y }));
    const lipNa = thickness >= 50; // 50T 는 앞에서 이미 두껍다 — 앞턱(등뜨기) 해당 없음
    const rearOn = specs.topRearShelf === 'on' || specs.topRearShelf === true;
    const finishCode = row.finishCode || (/^TOP-/i.test(String(specs.topColor || '')) ? String(specs.topColor).toUpperCase() : null);
    return {
      index: idx,
      itemLabel: row.itemLabel || item.labelName || item.name || item.categoryId || `품목 ${ri + 1}`,
      material: row.material || '인조대리석',
      vendorKey: TOP_VENDOR_KEY[row.material] || 'topMarble',
      thickness,
      finishCode,
      length: multiWall ? topLength : length,
      topLength,
      // 모듈마다 상판 (2026-12-09) — 재질 · 두께마다 한 장: 몇째 장 · 장마다 발주 길이 · 장 자리 · 윗면 높이가 여럿인가 · 그림에 쓸 줄 전체 길이
      ...(part ? { part } : {}),
      ...(split ? { pieceLengths: list.map((r) => Math.round(num(r.w) || 0)), pieces: myPieces, mixedY: new Set(allPieces.map((p) => p.y)).size > 1 } : {}),
      ...(pieces || part ? { planLength: drawn } : {}),
      bomGap: !multiWall && Math.abs(bomGap) > 1 ? bomGap : 0,
      depth: Math.round(num(row.h) || 0),
      shape: corner || multiWall ? 'corner' : 'straight',
      runs: corner ? runLengths(item) : [],
      plan: corner ? isoModel(item).boxes.filter((b) => !(b.m && (b.m.pos === 'upper' || b.m.type === 'tall'))).map((b) => ({
        x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1, front: b.front, sink: isSinkModule(b.m), cook: isCookModule(b.m),
      })) : null,
      modules: corner || multiWall ? [] : planMods,
      ...(multiWall ? { walls: plannerWalls.map(({ it, lower }) => ({
        label: it.labelName || it.name || '',
        length: Math.round(lower.reduce((s2, m) => s2 + (num(m.w) || 0), 0)),
        mods: lower.map((m) => ({ no: (it.modules || []).indexOf(m) + 1, name: String(m.name || '').split(' — ')[0], w: Math.round(num(m.w) || 0), onTop: isOnTop(m) })),
      })) } : {}),
      finishW: { left: Math.round(leftFin), right: Math.round(rightFin) },
      cutouts,
      finishes: {
        // 뒷백 = 뒷턱(백가드) · 뒷선반 = 벽 쪽 선반 따로 (2026-11-05 사장님) — 뒷선반은 기본값 없이 적은 크기만
        backsplash: { on: toggle(specs.topBacksplash, def.backsplash), h: heightOr(specs.topBacksplashH, def.backsplashH) },
        rearShelf: { on: rearOn, d: rearOn ? num(specs.topRearShelfD) : null, h: rearOn ? num(specs.topRearShelfH) : null },
        frontLip: { na: lipNa, on: !lipNa && toggle(specs.topFrontLip, def.frontLip), h: heightOr(specs.topFrontLipH, def.frontLipH) },
        drip: { on: toggle(specs.topDrip, def.drip) },
        sideLeft: sideOf(specs.topSideLeft, specs.finishLeftType, cabinetLeft),
        sideRight: sideOf(specs.topSideRight, specs.finishRightType, cabinetRight),
      },
      modelIds: [specs.sinkModelId, specs.faucetModelId, specs.cooktopModelId].filter(Boolean),
    };
  });
}

/** 요청서에 필요한 가전 모델 id (인쇄 시점에 appliance_models 에서 읽는다) */
export function countertopModelIds(snapshot) {
  const items = (snapshot && snapshot.design_payload && Array.isArray(snapshot.design_payload.items)) ? snapshot.design_payload.items : [];
  return [...new Set(items.flatMap((it) => [it.specs && it.specs.sinkModelId, it.specs && it.specs.faucetModelId, it.specs && it.specs.cooktopModelId]).filter((v) => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v)))];
}

/** 수량 한 줄 (외주 발주 · 보관함) */
export function countertopQty(reqs) {
  const list = reqs || [];
  if (!list.length) return { pieces: 0 };
  // 재질 · 두께가 다른 장이 섞였으면 모두 적는다 (모듈마다 상판 — 2026-12-09): 기록의 글이 「재질 두께T」라 앞 것들은 두께까지 이름에, 마지막 것만 두께 칸에
  const kinds = [...new Map(list.map((r) => [`${r.material}|${r.thickness}`, r])).values()];
  return {
    pieces: list.reduce((s, r) => s + (Array.isArray(r.pieceLengths) && r.pieceLengths.length ? r.pieceLengths.length : 1), 0),
    material: kinds.map((r, i) => (i < kinds.length - 1 ? `${r.material} ${r.thickness}T` : r.material)).join(' · '),
    thickness: kinds[kinds.length - 1].thickness,
    lengthMm: list.reduce((s, r) => s + (r.topLength || r.length), 0),
    cutouts: list.reduce((s, r) => s + r.cutouts.length, 0),
  };
}
