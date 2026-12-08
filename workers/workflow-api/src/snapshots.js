/**
 * 설계 스냅샷 — 1·2단계 동결.
 *
 * ★ design_items 를 읽지 않는다.
 *   persistence-init.js:1055 의 저장이 "design_items 전체 delete → insert" 이고
 *   트랜잭션이 아니라서, 중간에 실패하면 DB 상 아이템이 0행이 된다.
 *   그 상태를 읽어 동결하면 빈 BOM 으로 0원 확인서가 발행된다.
 *   그래서 클라이언트 메모리의 DadamAgent.exportDesign() 결과를 그대로 받는다.
 *
 * ★ BOM 도 서버가 계산하지 않는다.
 *   extractors.js 의 doorMatFor(:105-108) 는 window.DadamBomFinishColor 가 없으면
 *   조용히 MDF 로 폴백한다. Worker 에는 window 가 없으므로 모든 도어의 finishCode 가
 *   빈 문자열이 되고, 도어 마감 업차지가 예외 없이 전액 0원이 된다.
 *   서버는 계산자가 아니라 검증자 + 가격 결정자다.
 */

import {
  ValidationError,
  ConflictError,
  NotFoundError,
  DbError,
  assertDesignAccess,
  designAccess,
  designTitleOf,
  hqCompanyId,
  insertOne,
  selectOne,
  selectMany,
} from './supabase.js';
import { snapshotHash, cutDigestOf, canonicalJson, sha256Hex } from './util/hash.js';
import { designMeasureOf, measureUsedOf, pinnedDemolitionOf } from './company-project-measure.js';
import { getActivePricebook, getPricebookById } from './pricing.js';
import { bomTopMaterials, calculateSheetQuote } from './quote-sheet.js';
import { companySettings, mergeSettings } from './production/service.js';
import { bomWithHardware } from './production/workload.js';
import { DEFAULT_QUOTE } from './production/standards.js';
import { quotePricesOf } from './price-resolve.js';
import { topCatalogFor } from './top-catalog.js';
import { stockPricesOf } from './planner-prices.js';
import { currentPriceItems } from './price-lists.js';
import { catalogDefaultsOf, fixturePartsByIds, fixturePicksOf, fixturePriceOf } from './catalog-prices.js';

const VALID_GRADES = ['basic', 'mid', 'premium'];

/** 견적이 읽는 설정 묶음 — 동결 때 quote_payload.settings_used 로 그대로 박는다 */
const QUOTE_SETTING_GROUPS = ['standards', 'crew', 'costs', 'quote'];

function settingsUsedOf(settings) {
  return Object.fromEntries(QUOTE_SETTING_GROUPS.map((k) => [k, settings[k]]));
}

/**
 * 설계가 속한 업체의 원가 설정 — { settings, missing }.
 * 줄이 없으면 기본값 + missing (다른 업체 설정으로 대신하지 않는다).
 * 못 읽어도 기본값으로 계산한다 — 스냅샷 저장을 막지 않는다 (missing 으로 남긴다).
 */
async function quoteSettingsOf(env, companyId) {
  try {
    const { settings, missing } = await companySettings(env, companyId);
    return { settings, missing };
  } catch (e) {
    console.error('company settings unavailable, using defaults:', e && e.message);
    return { settings: mergeSettings(null), missing: true };
  }
}

/**
 * 설계 도어 색 코드 → 공급사 코드 (앱 자재 카탈로그 materials.vendor_code — 간편 플래너 supplierCodeOf 와 같은 값).
 *   공급사 줄이 아니거나 못 읽으면 빈 Map (설계 코드 그대로 묻는다).
 */
async function vendorCodesOf(env, codes) {
  const list = [...new Set(codes.filter((c) => typeof c === 'string' && /^[A-Z][A-Z0-9-]{1,39}$/.test(c)))];
  if (!list.length) return new Map();
  try {
    const rows = await selectMany(env, 'materials', {
      code: `in.(${list.map((c) => `"${c}"`).join(',')})`,
      select: 'code,vendor,vendor_code',
      limit: String(Math.max(50, list.length)),
    });
    return new Map((rows || []).filter((r) => r && r.vendor && typeof r.vendor_code === 'string' && r.vendor_code).map((r) => [String(r.code), r.vendor_code]));
  } catch (e) {
    console.error('materials vendor codes unavailable:', e && e.message);
    return new Map();
  }
}

/**
 * 고객 견적에 박을 단가 — 간편 플래너 BOM 요약과 같은 차례 (가격표 → 재고 → 생산 설정, price-resolve.js) (2026-12-03 대표님 「BOM 요약과 같게」).
 *   재고 · 가격표 표가 아직 없으면(0059 · 0070 전) 그 칸은 건너뛴다. 그 밖에 못 읽으면 생산 설정만으로 고르고 read_error 를 남긴다 — 스냅샷 저장을 막지 않는다.
 *   부자재 (2026-12-03 「철물 · 부속 카탈로그에서」 — 3단계, catalog-prices.js): 철물은 카탈로그 「견적에 사용」 상품, 설비는 설계에서 고른 상품의 값.
 *   DB 0091 전이면 철물 카탈로그는 비어 있다 (예전 차례 그대로 — catalog_pending 을 남긴다).
 */
async function quotePricesFor(env, { companyId, settings, bom, cutPlan, design }) {
  const quote = { ...DEFAULT_QUOTE, ...((settings && settings.quote) || {}) };
  let stock = new Map();
  let listItems = [];
  let readError = false;
  let vendor = new Map();
  try {
    const company = await selectOne(env, 'companies', { id: `eq.${companyId}`, select: 'id,kind,plan,status' });
    [stock, listItems] = await Promise.all([stockPricesOf(env, company), currentPriceItems(env, companyId)]);
  } catch (e) {
    console.error('quote prices unavailable, using settings only:', e && e.message);
    readError = true;
  }
  const colors = ((cutPlan && Array.isArray(cutPlan.sheets)) ? cutPlan.sheets : []).map((sh) => sh && sh.color).filter(Boolean);
  if (colors.length) vendor = await vendorCodesOf(env, colors);
  // 상판 조사 참고가 (2026-12-03) — BOM 에 상판 줄이 있을 때만 읽는다
  const topCatalog = bomTopMaterials(bom).size ? await topCatalogFor(env) : null;
  const picks = fixturePicksOf(design);
  const [catalog, parts] = await Promise.all([catalogDefaultsOf(env, companyId), fixturePartsByIds(env, companyId, picks.map((p) => p.id))]);
  if (catalog.readError || parts.readError) readError = true;
  const fixtures = picks.map((pk) => fixturePriceOf(pk, parts.map, companyId));
  const prices = quotePricesOf({ stock, quote, listItems, topCatalog, catalog: catalog.map }, { bom, cutPlan, design, vendorCodeOf: (code) => vendor.get(code) || '', fixtures });
  return { ...prices, ...(readError ? { read_error: true } : {}), ...(catalog.pending ? { catalog_pending: true } : {}) };
}

/**
 * 고객 견적 = 장당 견적 (2026-10-13 대표 결정).
 * 캐비닛은 BOM 원판 장수, 상판·설비·철거는 설계 품목으로 세고, 전부 실제 원가 × (1 + 마진율).
 * 원가 · 마진율은 설계가 속한 업체의 설정이다 (본사 설계 → 본사, 협력업체 설계 → 그 업체).
 * 거래처 금액(본사 → 거래처)은 본사 견적에만 낸다. 단가표에서는 범위 배수만 가져온다.
 *
 * pinned: 동결된 스냅샷에 박힌 설정 { settings, missing } — 있으면 지금 설정 대신 그것으로 계산한다.
 * 쓴 설정은 settings_used 로, 설정 줄이 없었는지는 settings_missing 으로 견적에 남긴다.
 * measureUsed: 그 설계 프로젝트의 실측에서 쓴 철거 { demolition, confirmed_at } (company-project-measure.js measureUsedOf) —
 *   undefined 면 예전 셈 (DB 0089 전 · 박기 전 동결본). 견적에 measure_used 로 남아 다시 계산할 때도 그 값이다.
 * pricesUsed: 자재 단가 (2026-12-03 「BOM 요약과 같게」) — undefined 면 지금 고른다 (새 동결본), 객체면 동결 때 박힌 값,
 *   null 이면 예전 셈 (이 값을 박기 전 동결본 — 이미 나간 견적 금액이 바뀌지 않는다). 견적에 prices_used 로 남는다.
 */
async function buildCustomerQuote(env, { companyId, designPayload, bom, hardware, cutPlan, pricebook, grade, pinned = null, measureUsed = undefined, pricesUsed = undefined }) {
  const isHq = companyId === (await hqCompanyId(env));
  const { settings, missing } = pinned || (await quoteSettingsOf(env, companyId));
  const fullBom = bomWithHardware(bom, hardware);
  const prices = pricesUsed === undefined ? await quotePricesFor(env, { companyId, settings, bom: fullBom, cutPlan, design: designPayload }) : pricesUsed;
  const minMult = pricebook.rangeMin();
  const maxMult = pricebook.rangeMax();
  const sheet = calculateSheetQuote({
    design: designPayload,
    // 철물(경첩·레일·다리발·브라켓·옷봉)은 hardware 에 따로 온다 — 합쳐야 몸통 줄에 철물 값이 든다
    bom: fullBom,
    cutPlan,
    settings,
    range: minMult !== null && maxMult !== null ? { min: minMult, max: maxMult } : null,
    partnerPrice: isHq,
    demolition: measureUsed === undefined ? undefined : measureUsed.demolition,
    prices,
  });
  return {
    ...sheet,
    ...(prices ? { prices_used: prices } : {}),
    ...(measureUsed === undefined ? {} : { measure_used: measureUsed }),
    grade,
    pricing_version: pricebook.version,
    pricing_rule_set_id: pricebook.ruleSetId,
    settings_missing: missing,
    settings_used: settingsUsedOf(settings),
  };
}

/** 동결된 견적에 박힌 자재 단가 — 없으면(단가를 박기 전 스냅샷) null (예전 셈) */
export function pinnedPricesOf(quote) {
  const p = quote && quote.prices_used;
  return p && typeof p === 'object' && !Array.isArray(p) && Array.isArray(p.boards) ? p : null;
}

/** 동결된 견적에 박힌 설정 — 없으면(설정을 박기 전 스냅샷) null */
export function pinnedSettingsOf(quote) {
  const used = quote && quote.settings_used;
  if (!used || typeof used !== 'object' || Array.isArray(used)) return null;
  return { settings: used, missing: quote.settings_missing === true };
}

const MAX_REV_RETRY = 3;

function resolveGrade(env, requested) {
  if (VALID_GRADES.includes(requested)) return requested;
  const fallback = env.DEFAULT_QUOTE_GRADE;
  return VALID_GRADES.includes(fallback) ? fallback : 'basic';
}

/** 숫자로 해석 가능한 양수인지. 문자열 치수("600")가 흔해서 느슨하게 받는다. */
function positiveNumber(v) {
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * 클라이언트가 보낸 payload 를 검증한다.
 * 위조 방지가 목적이 아니라(브라우저가 BOM 정본이므로 무의미) 버그 조기 발견이 목적이다.
 */
export function validateSnapshotInput(body) {
  if (!body || typeof body !== 'object') {
    throw new ValidationError('요청 본문이 비어 있습니다');
  }

  const design = body.design;
  if (!design || typeof design !== 'object' || !Array.isArray(design.items)) {
    throw new ValidationError('design.items 배열이 필요합니다');
  }
  if (design.items.length === 0) {
    throw new ValidationError('설계에 품목이 없습니다. 상세설계를 먼저 완료해 주세요.');
  }

  const bom = body.bom;
  if (!bom || typeof bom !== 'object' || !Array.isArray(bom.materials)) {
    throw new ValidationError('bom.materials 배열이 필요합니다');
  }
  if (bom.materials.length === 0) {
    // extractors.js 는 sink/wardrobe/fridge 만 산출한다 (extractors.js:45-55).
    // 그 외 카테고리만 있는 설계는 여기서 걸린다 — 의도된 동작이므로 이유를 밝힌다.
    throw new ValidationError(
      'BOM 자재가 없습니다. 자재 산출은 싱크대·붙박이장·냉장고장만 지원합니다.',
    );
  }

  const badRows = [];
  bom.materials.forEach((m, i) => {
    const problems = [];
    if (!m || typeof m !== 'object') {
      badRows.push({ index: i, problems: ['자재 항목이 객체가 아님'] });
      return;
    }
    if (positiveNumber(m.w) === null) problems.push('w 가 양수가 아님');
    if (positiveNumber(m.h) === null) problems.push('h 가 양수가 아님');
    if (positiveNumber(m.qty) === null) problems.push('qty 가 양수가 아님');
    if (typeof m.material !== 'string' || !m.material) problems.push('material 이 비어 있음');
    if (problems.length) badRows.push({ index: i, part: m.part, problems });
  });

  if (badRows.length) {
    throw new ValidationError('BOM 자재 항목에 잘못된 값이 있습니다', badRows.slice(0, 20));
  }

  return { design, bom, hardware: body.hardware && typeof body.hardware === 'object' ? body.hardware : {} };
}

/** 0 이상 유한수 (좌표). 문자열도 받는다. */
function nonNegativeNumber(v) {
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** `partId#k` → 자재 행 partId. 마지막 `#` 뒤가 숫자일 때만 떼어 낸다 (partId 자체에 `door#0` 처럼 `#` 이 있다). */
export function basePartId(instanceId) {
  const s = String(instanceId || '');
  const i = s.lastIndexOf('#');
  if (i < 0) return s;
  return /^\d+$/.test(s.slice(i + 1)) ? s.slice(0, i) : s;
}

/** 조각이 원판 위에서 차지하는 발자국 — rot 이면 h×w. */
function footprintOf(p) {
  const w = positiveNumber(p.w);
  const h = positiveNumber(p.h);
  if (w === null || h === null) return null;
  return p.rot ? { w: h, h: w } : { w, h };
}

/**
 * B4: 클라이언트가 보낸 재단 배치(cutPlan, nesting-engine.js 산출)를 검증한다.
 * 없으면 null — 배치는 선택 사항이다 (엔진이 없는 옛 캐시, 배치 대상이 없는 설계).
 *
 * 서버는 배치를 다시 계산하지 않는다(원판 규격·결 정보를 모른다). 대신 형태와
 * BOM 과의 정합만 본다:
 *   - 모양: version, sheets[], offcuts[] · 시트마다 no(고유)·material·size(양수)·parts[]
 *   - 조각마다 partId 가 bom.materials 에 있고, 행별 배치 개수 ≤ qty
 *   - 조각이 원판 안에 있고(rot 반영) 같은 시트의 조각끼리 겹치지 않는다
 *   - 재단 방식(strategy — 간편 플래너가 고른 것)이 있으면 짧은 이름 꼴. 방식이 실린 배치는 content_hash 에 든다 (util/hash.js cutDigestOf)
 * 통과하면 { cutPlan, sheetCount } 를 돌려준다. sheetCount = sheets.length (겹침 재단도 낱장으로 센다).
 */
const CUT_STRATEGY_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;

/** 재단기 파일 이름 — 간편 플래너 js/qk.js 가 짓는 꼴 (차례 번호-자재 두께[-구분]-x장수.qk) */
const CNC_FILE_RE = /^[0-9]{2,3}-[A-Za-z0-9.]{1,40}(-[A-Z])?-x[0-9]{1,3}\.qk$/;

export function validateCutPlan(cutPlan, bom) {
  if (cutPlan === undefined || cutPlan === null) return null;
  if (typeof cutPlan !== 'object' || Array.isArray(cutPlan)) {
    throw new ValidationError('cutPlan 은 객체여야 합니다');
  }
  if (cutPlan.version !== 1) {
    throw new ValidationError('cutPlan.version 은 1 이어야 합니다', { version: cutPlan.version });
  }
  if (!Array.isArray(cutPlan.sheets)) throw new ValidationError('cutPlan.sheets 배열이 필요합니다');
  if (cutPlan.offcuts !== undefined && !Array.isArray(cutPlan.offcuts)) {
    throw new ValidationError('cutPlan.offcuts 는 배열이어야 합니다');
  }
  // 재단 방식 — 있으면 짧은 이름 꼴만 (어떤 방식이 있는지는 엔진 NestingEngine.STRATEGIES 가 안다 — 여기서 고르지 않는다)
  if (cutPlan.strategy !== undefined && cutPlan.strategy !== null
    && (typeof cutPlan.strategy !== 'string' || !CUT_STRATEGY_RE.test(cutPlan.strategy))) {
    throw new ValidationError('cutPlan.strategy 모양이 올바르지 않습니다 (영문 소문자 · 숫자 · _ - 40자까지)');
  }
  // 소부품 모드 — 있으면 짧은 이름 꼴만 (엔진 NestingEngine.SMALL_MODES — place · stock)
  if (cutPlan.smallMode !== undefined && cutPlan.smallMode !== null
    && (typeof cutPlan.smallMode !== 'string' || !CUT_STRATEGY_RE.test(cutPlan.smallMode))) {
    throw new ValidationError('cutPlan.smallMode 모양이 올바르지 않습니다 (영문 소문자 · 숫자 · _ - 40자까지)');
  }

  // 자재 행 partId → qty. partId 가 없는 행은 엔진이 `row-<index>` 로 부른다.
  const materials = bom && Array.isArray(bom.materials) ? bom.materials : [];
  const qtyById = new Map();
  materials.forEach((m, i) => {
    if (!m || typeof m !== 'object') return;
    const id = m.partId != null && m.partId !== '' ? String(m.partId) : `row-${i}`;
    qtyById.set(id, (qtyById.get(id) || 0) + Math.round(positiveNumber(m.qty) || 0));
  });

  const problems = [];
  const seenNo = new Set();
  const placed = new Map();

  cutPlan.sheets.forEach((sheet, si) => {
    const tag = `sheets[${si}]`;
    if (!sheet || typeof sheet !== 'object') { problems.push(`${tag}: 객체가 아님`); return; }
    const no = Number(sheet.no);
    if (!Number.isInteger(no) || no <= 0) problems.push(`${tag}: no 가 양의 정수가 아님`);
    else if (seenNo.has(no)) problems.push(`${tag}: no ${no} 가 중복`);
    seenNo.add(no);
    if (typeof sheet.material !== 'string' || !sheet.material) problems.push(`${tag}: material 이 비어 있음`);
    const sw = sheet.size && positiveNumber(sheet.size.w);
    const sh = sheet.size && positiveNumber(sheet.size.h);
    if (!sw || !sh) { problems.push(`${tag}: size.w/h 가 양수가 아님`); return; }
    if (!Array.isArray(sheet.parts)) { problems.push(`${tag}: parts 배열이 없음`); return; }

    const rects = [];
    sheet.parts.forEach((p, pi) => {
      const ptag = `${tag}.parts[${pi}]`;
      if (!p || typeof p !== 'object') { problems.push(`${ptag}: 객체가 아님`); return; }
      if (typeof p.partId !== 'string' || !p.partId) { problems.push(`${ptag}: partId 가 비어 있음`); return; }
      const base = basePartId(p.partId);
      if (!qtyById.has(base)) { problems.push(`${ptag}: partId ${p.partId} 가 bom.materials 에 없음`); return; }
      placed.set(base, (placed.get(base) || 0) + 1);

      const f = footprintOf(p);
      const x = nonNegativeNumber(p.x);
      const y = nonNegativeNumber(p.y);
      if (!f) { problems.push(`${ptag}: w/h 가 양수가 아님`); return; }
      if (x === null || y === null) { problems.push(`${ptag}: x/y 가 0 이상이 아님`); return; }
      if (x + f.w > sw + 1e-6 || y + f.h > sh + 1e-6) {
        problems.push(`${ptag}: 원판(${sw}×${sh})을 벗어남 (${x}+${f.w}, ${y}+${f.h})`);
        return;
      }
      rects.push({ partId: p.partId, x, y, w: f.w, h: f.h });
    });

    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i], b = rects[j];
        if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) {
          problems.push(`${tag}: ${a.partId} 와 ${b.partId} 가 겹침`);
        }
      }
    }
  });

  // 재고 밴드 (엔진 small: 'stock' — 2026-11-20 소부품 빼기). 있으면: 본마다 쓴 길이 ≤ 본 길이 · 조각은 자재 행에 있는 것 · 원장 조각과 같이 수량을 넘지 않는다
  if (cutPlan.bandStock !== undefined && cutPlan.bandStock !== null) {
    const bs = cutPlan.bandStock;
    const length = bs && positiveNumber(bs.length);
    if (typeof bs !== 'object' || Array.isArray(bs) || !Array.isArray(bs.groups) || !length || !positiveNumber(bs.width)) {
      problems.push('bandStock: { width, length, groups: [] } 모양이 아님');
    } else {
      const kerf = nonNegativeNumber(bs.kerf) || 0;
      bs.groups.slice(0, 200).forEach((g, gi) => {
        const tag = `bandStock.groups[${gi}]`;
        if (!g || typeof g !== 'object' || !Array.isArray(g.cuts)) { problems.push(`${tag}: cuts 배열이 없음`); return; }
        if (g.color !== undefined && (typeof g.color !== 'string' || g.color.length > 40)) problems.push(`${tag}: color 가 40자 이하 글이 아님`);
        g.cuts.slice(0, 2000).forEach((c, ci) => {
          const ctag = `${tag}.cuts[${ci}]`;
          if (!c || typeof c !== 'object' || !Array.isArray(c.pieces) || !c.pieces.length) { problems.push(`${ctag}: pieces 가 비어 있음`); return; }
          let used = 0;
          c.pieces.forEach((p, pi) => {
            const len = p && positiveNumber(p.len);
            if (!p || typeof p.partId !== 'string' || !p.partId || !len) { problems.push(`${ctag}.pieces[${pi}]: { partId, len } 모양이 아님`); return; }
            const base = basePartId(p.partId);
            if (!qtyById.has(base)) { problems.push(`${ctag}.pieces[${pi}]: partId ${p.partId} 가 bom.materials 에 없음`); return; }
            placed.set(base, (placed.get(base) || 0) + 1);
            used += len;
          });
          if (used + kerf * (c.pieces.length - 1) > length + 1e-6) problems.push(`${ctag}: 본 길이(${length})를 넘음`);
        });
      });
    }
  }

  placed.forEach((n, id) => {
    const qty = qtyById.get(id) || 0;
    if (n > qty) problems.push(`partId ${id}: 배치 ${n}개 > 수량 ${qty}`);
  });

  // 재단기 파일 (플래너가 CNC 파일을 만들 때의 이름 · 화면 값 — 2026-11-19). 있으면 모양만 본다: 이름 꼴 · 있는 원장 · 원장은 한 파일에만 · 길이 · 넓이 = 그 원장의 두 변
  if (cutPlan.cnc !== undefined && cutPlan.cnc !== null) {
    const cnc = cutPlan.cnc;
    const sizeOf = new Map(cutPlan.sheets.map((s) => [Number(s && s.no), s && s.size]));
    if (typeof cnc !== 'object' || Array.isArray(cnc) || !Array.isArray(cnc.files)) {
      problems.push('cnc: { files: [] } 모양이 아님');
    } else {
      const owned = new Set();
      cnc.files.slice(0, 500).forEach((f, fi) => {
        const tag = `cnc.files[${fi}]`;
        if (!f || typeof f !== 'object') { problems.push(`${tag}: 객체가 아님`); return; }
        if (typeof f.name !== 'string' || !CNC_FILE_RE.test(f.name)) problems.push(`${tag}: name 모양이 올바르지 않음`);
        const nos = Array.isArray(f.sheetNos) ? f.sheetNos : [];
        if (!nos.length) problems.push(`${tag}: sheetNos 가 비어 있음`);
        nos.forEach((no) => {
          if (!sizeOf.has(Number(no))) problems.push(`${tag}: 원장 ${no} 가 없음`);
          else if (owned.has(Number(no))) problems.push(`${tag}: 원장 ${no} 가 두 파일에 있음`);
          owned.add(Number(no));
          const size = sizeOf.get(Number(no));
          const sides = size ? [Number(size.w), Number(size.h)].sort((a, b) => a - b) : null;
          const mine = [Number(f.length), Number(f.width)].sort((a, b) => a - b);
          if (sides && (sides[0] !== mine[0] || sides[1] !== mine[1])) problems.push(`${tag}: 길이 · 넓이가 원장 ${no} 의 두 변이 아님`);
        });
        if (!Number.isFinite(Number(f.lead))) problems.push(`${tag}: lead 가 숫자가 아님`);
      });
      if (cnc.files.length > 500) problems.push('cnc.files 가 500개를 넘음');
      if (cnc.problems !== undefined && !Array.isArray(cnc.problems)) problems.push('cnc.problems 는 배열이어야 함');
      (Array.isArray(cnc.problems) ? cnc.problems : []).slice(0, 500).forEach((p, pi) => {
        if (!p || typeof p !== 'object' || !sizeOf.has(Number(p.sheetNo)) || typeof p.reason !== 'string' || p.reason.length > 200) problems.push(`cnc.problems[${pi}]: { sheetNo(있는 원장), reason(200자까지) } 모양이 아님`);
      });
    }
  }

  if (problems.length) {
    throw new ValidationError('cutPlan 이 BOM 과 맞지 않습니다', problems.slice(0, 20));
  }

  return { cutPlan, sheetCount: cutPlan.sheets.length };
}

/** 조립 명세 스키마 (js/detaildesign/bom-assembly.js SCHEMA) */
export const ASSEMBLY_SCHEMA = 'dadam.assembly/1';

/**
 * 조립 명세 크기 상한 (UTF-8 바이트).
 * 계획(planner-cad.plan.md §7)의 추정이 싱크 한 세트 약 45KB, 아파트 한 채 150~300KB 라
 * 그 위쪽 추정의 3배 남짓을 둔다. 넘으면 명세 생성 쪽 버그(중복 부재 등)로 본다.
 */
export const MAX_ASSEMBLY_BYTES = 1024 * 1024;

/** 명세의 판재 — 모듈 부재(items[].modules[].parts[])와 라인 부재(items[].runs[].parts[]). */
function assemblyPartsOf(assembly, problems) {
  const out = [];
  assembly.items.forEach((it, ii) => {
    const tag = `items[${ii}]`;
    if (!it || typeof it !== 'object') { problems.push(`${tag}: 객체가 아님`); return; }
    [['modules', it.modules], ['runs', it.runs]].forEach(([key, list]) => {
      if (list === undefined && key === 'runs') return;
      if (!Array.isArray(list)) { problems.push(`${tag}.${key}: 배열이 아님`); return; }
      list.forEach((g, gi) => {
        const gtag = `${tag}.${key}[${gi}]`;
        if (!g || typeof g !== 'object' || !Array.isArray(g.parts)) { problems.push(`${gtag}: parts 배열이 없음`); return; }
        g.parts.forEach((p, pi) => out.push({ p, tag: `${gtag}.parts[${pi}]` }));
      });
    });
  });
  return out;
}

/**
 * PR10: 클라이언트가 보낸 조립 명세(bom.assembly, bom-assembly.js 산출)를 검증한다.
 * 없으면 null — 명세를 보내지 않는 옛 클라이언트도 받는다.
 *
 * 서버는 명세를 다시 계산하지 않는다(규칙 파일이 브라우저에 있다). 형태와 BOM 과의 정합만 본다:
 *   - 머리: schema = dadam.assembly/1, rulesVersion, items[], unplaced[] · 크기 ≤ MAX_ASSEMBLY_BYTES
 *   - 판재마다 rowPartId 가 bom.materials 에 있고, id 가 겹치지 않는다
 *   - 놓인 행은 판재 수 = qty, unplaced 의 rowPartId 도 bom.materials 에 있다
 * 통과하면 { assembly, partCount } 를 돌려준다.
 */
export function validateAssembly(assembly, bom) {
  if (assembly === undefined || assembly === null) return null;
  if (typeof assembly !== 'object' || Array.isArray(assembly)) {
    throw new ValidationError('bom.assembly 는 객체여야 합니다');
  }
  const bytes = new TextEncoder().encode(JSON.stringify(assembly)).length;
  if (bytes > MAX_ASSEMBLY_BYTES) {
    throw new ValidationError('조립 명세가 너무 큽니다', { bytes, max: MAX_ASSEMBLY_BYTES });
  }
  if (assembly.schema !== ASSEMBLY_SCHEMA) {
    throw new ValidationError(`bom.assembly.schema 는 ${ASSEMBLY_SCHEMA} 이어야 합니다`, { schema: assembly.schema });
  }
  if (typeof assembly.rulesVersion !== 'string' || !assembly.rulesVersion) {
    throw new ValidationError('bom.assembly.rulesVersion 이 비어 있습니다');
  }
  if (!Array.isArray(assembly.items)) throw new ValidationError('bom.assembly.items 배열이 필요합니다');
  if (!Array.isArray(assembly.unplaced)) throw new ValidationError('bom.assembly.unplaced 배열이 필요합니다');

  // 자재 행 partId → qty (validateCutPlan 과 같은 규약)
  //   2026-11-21: 현장 재단 막대로 바뀐 조각 행(bom.sitePieces — 목찬넬 · 걸레받이 · 상몰딩)도 명세의 판 자리다 (재단은 막대 행)
  const materials = (bom && Array.isArray(bom.materials) ? bom.materials : [])
    .concat(bom && Array.isArray(bom.sitePieces) ? bom.sitePieces.map((m) => (m && m.partId ? m : null)).filter(Boolean) : []);
  const qtyById = new Map();
  materials.forEach((m, i) => {
    if (!m || typeof m !== 'object') return;
    const id = m.partId != null && m.partId !== '' ? String(m.partId) : `row-${i}`;
    qtyById.set(id, (qtyById.get(id) || 0) + Math.round(positiveNumber(m.qty) || 0));
  });

  const problems = [];
  const seenId = new Set();
  const placed = new Map();
  const parts = assemblyPartsOf(assembly, problems);
  parts.forEach(({ p, tag }) => {
    if (!p || typeof p !== 'object') { problems.push(`${tag}: 객체가 아님`); return; }
    if (typeof p.rowPartId !== 'string' || !p.rowPartId) { problems.push(`${tag}: rowPartId 가 비어 있음`); return; }
    if (!qtyById.has(p.rowPartId)) { problems.push(`${tag}: rowPartId ${p.rowPartId} 가 bom.materials 에 없음`); return; }
    if (typeof p.id !== 'string' || !p.id) problems.push(`${tag}: id 가 비어 있음`);
    else if (seenId.has(p.id)) problems.push(`${tag}: id ${p.id} 가 중복`);
    seenId.add(p.id);
    placed.set(p.rowPartId, (placed.get(p.rowPartId) || 0) + 1);
  });

  placed.forEach((n, id) => {
    const qty = qtyById.get(id) || 0;
    if (n !== qty) problems.push(`rowPartId ${id}: 판재 ${n}개 ≠ 수량 ${qty}`);
  });

  assembly.unplaced.forEach((u, i) => {
    const tag = `unplaced[${i}]`;
    if (!u || typeof u !== 'object') { problems.push(`${tag}: 객체가 아님`); return; }
    if (!qtyById.has(String(u.rowPartId))) problems.push(`${tag}: rowPartId ${u.rowPartId} 가 bom.materials 에 없음`);
  });

  if (problems.length) {
    throw new ValidationError('조립 명세가 BOM 과 맞지 않습니다', problems.slice(0, 20));
  }

  return { assembly, partCount: parts.length };
}

/** materials 로부터 파생값을 서버가 다시 계산한다. */
export function deriveCounts(design, bom) {
  const itemCount = design.items.length;
  const moduleCount = design.items.reduce(
    (sum, it) => sum + (Array.isArray(it.modules) ? it.modules.length : 0),
    0,
  );
  const panelCount = bom.materials.reduce((sum, m) => sum + (positiveNumber(m.qty) || 0), 0);
  return { itemCount, moduleCount, panelCount: Math.round(panelCount) };
}

/**
 * 클라이언트 summary 와 서버 재계산값을 대조한다.
 * 불일치는 extractors.js 의 materials 배열과 calculateSummary 가 어긋났다는 뜻이라
 * 조용히 넘기지 않고 409 로 세운다.
 */
/**
 * 자재 목록에서 자재·두께별 면적을 다시 계산한다.
 * `extractors.js` 의 `calculateSummary()` 와 같은 식이다.
 */
export function recomputeAreas(materials) {
  const out = {};
  for (const m of Array.isArray(materials) ? materials : []) {
    const key = `${m.material}_${m.thickness}`;
    const area = (Number(m.w) || 0) * (Number(m.h) || 0) * (Number(m.qty) || 0);
    out[key] = (out[key] || 0) + area;
  }
  return out;
}

/**
 * 클라이언트 summary 가 제 materials 와 맞는지 대조한다.
 *
 * ⚠️ panelCount 로 비교하면 안 된다. 단위가 다르다:
 *   summary.panelCount = ceil(면적 / 원판면적)  → **원판 장수**
 *   derived.panelCount = Σ qty                  → **부재 개수**
 * 예전 코드가 이 둘을 비교해서 실제 설계는 **하나도 동결되지 않았다**
 * (자재 45건짜리 설계에서 장수 8 vs 개수 82 → 409). 루프 1회 실주행에서 잡혔다.
 * 단위 테스트는 픽스처가 우연히 5=5 로 맞아 통과하고 있었다.
 *
 * 그래서 **면적**으로 본다. 면적은 materials 에서 바로 나오고 원판 규격에
 * 의존하지 않는다 — 서버는 클라이언트가 어떤 원판을 쓰는지 알 수 없다.
 */
export function crossCheckSummary(bom, derived) {
  const summary = bom.summary;
  if (!summary || typeof summary !== 'object') return; // summary 가 없으면 대조 생략

  const recomputed = recomputeAreas(bom.materials);
  const claimed = Object.values(summary).reduce((s, g) => s + (Number(g && g.totalArea) || 0), 0);
  const actual = Object.values(recomputed).reduce((s, a) => s + a, 0);

  // 면적을 안 실어 보내는 클라이언트도 있다 — 그 경우 대조를 생략한다
  if (claimed === 0) return;
  if (actual === 0) return;

  // 부동소수 누적 오차만 허용한다 (0.1%)
  const diff = Math.abs(claimed - actual);
  if (diff / actual > 0.001) {
    throw new ConflictError('BOM 자재 목록과 요약 집계가 일치하지 않습니다', {
      summary_total_area: Math.round(claimed),
      materials_total_area: Math.round(actual),
      panel_count: derived.panelCount,
      hint: 'extractors.js 의 materials 배열과 calculateSummary() 산출이 어긋났습니다',
    });
  }
}

async function nextRev(env, designId) {
  const rows = await selectMany(env, 'design_snapshots', {
    design_id: `eq.${designId}`,
    select: 'rev',
    order: 'rev.desc',
    limit: '1',
  });
  return rows && rows.length ? Number(rows[0].rev) + 1 : 1;
}

async function findByHash(env, designId, contentHash) {
  return selectOne(env, 'design_snapshots', {
    design_id: `eq.${designId}`,
    content_hash: `eq.${contentHash}`,
    select: '*',
  });
}

/**
 * 단가를 다시 박은 판 (2026-12-08 대표님 「① 추천 진행」 — 「단가 없음」 줄이 있던 판은 다시 보내면 지금 단가로 새 판).
 *   설계 · BOM 이 같아 내용 해시가 같아도 새 판이어야 하므로 해시 뒤에 `~p` + 단가 지문을 붙인다
 *   (design_snapshots_hash_uniq 는 설계마다 해시 하나 — 같은 단가로 두 번 보내면 같은 판을 다시 쓴다).
 *   「이 설계가 내용상 같은가」는 앞부분(contentHash)이 그대로 말한다.
 */
export const REPRICE_MARK = '~p';

/** 견적의 단가 지문 — 동결 때 고른 자재 단가 + 원가 설정 + 단가 없는 줄 (금액이 이것으로만 달라진다) */
export function pricingDigestOf(quote) {
  const q = quote && typeof quote === 'object' ? quote : {};
  return canonicalJson({
    prices: q.prices_used === undefined ? null : q.prices_used,
    settings: q.settings_used === undefined ? null : q.settings_used,
    missing: Array.isArray(q.missing_prices) ? q.missing_prices : null,
  });
}

/**
 * 같은 내용의 판이 있는데 그 판에 「단가 없음」 줄이 있었으면 지금 단가로 새 판을 낼지.
 *   단가 없는 줄이 없던 판은 그대로 (이미 나간 금액이 바뀌지 않는다) · 지금 단가로 셈해도 같으면 그대로.
 */
export function shouldReprice(existingQuote, freshQuote) {
  const had = existingQuote && Array.isArray(existingQuote.missing_prices) ? existingQuote.missing_prices.length : 0;
  if (!had || !freshQuote) return false;
  return pricingDigestOf(freshQuote) !== pricingDigestOf(existingQuote);
}

export async function repricedHashOf(contentHash, quote) {
  return `${contentHash}${REPRICE_MARK}${(await sha256Hex(pricingDigestOf(quote))).slice(0, 16)}`;
}

/** 같은 내용의 판 가운데 가장 새 것 — 처음 판(contentHash) 또는 단가를 다시 박은 판(contentHash~p…) */
export function latestByContentQuery(designId, contentHash) {
  return {
    design_id: `eq.${designId}`,
    or: `(content_hash.eq.${contentHash},content_hash.like.${contentHash}${REPRICE_MARK}*)`,
    select: '*',
    order: 'rev.desc',
  };
}

async function findLatestByContent(env, designId, contentHash) {
  return selectOne(env, 'design_snapshots', latestByContentQuery(designId, contentHash));
}

/**
 * 스냅샷 생성 (멱등).
 * 같은 내용이면 새 rev 를 만들지 않고 기존 스냅샷을 그대로 돌려준다.
 */
/**
 * B4 컬럼(cut_plan_payload · sheet_count)이 아직 없는 DB 인가.
 * database/workflow-cut-plan.sql 을 적용하기 전에도 스냅샷 생성·목록이 멈추지 않도록
 * 그 컬럼만 빼고 다시 시도한다. PostgREST 는 스키마 캐시에 없는 컬럼이면 PGRST204,
 * SELECT 에 없는 컬럼이면 42703 을 낸다.
 */
export const CUT_PLAN_COLUMNS = ['cut_plan_payload', 'sheet_count'];

export function isMissingCutPlanColumn(err) {
  if (!(err instanceof DbError)) return false;
  const msg = String(err.message || '');
  if (!/PGRST204|42703/.test(msg)) return false;
  return CUT_PLAN_COLUMNS.some((c) => msg.includes(c));
}

function withoutCutPlanColumns(row) {
  const out = { ...row };
  CUT_PLAN_COLUMNS.forEach((c) => { delete out[c]; });
  return out;
}

const LIST_SELECT_BASE =
  'id,rev,content_hash,design_title,item_count,module_count,panel_count,app_version,note,created_at';
const LIST_SELECT = `${LIST_SELECT_BASE},sheet_count`;

/**
 * 설계 + BOM 동결. 업체 구성원 누구나 한다.
 * money(원가 · 수금 권한)를 함께 돌려준다 — 부르는 쪽이 응답의 견적에서 원가 · 마진을 가릴지 정한다 (quoteForViewer).
 */
export async function createSnapshot(env, { designId, user, body }) {
  const { design, money } = await designAccess(env, designId, user);
  const { design: designPayload, bom, hardware } = validateSnapshotInput(body);

  const derived = deriveCounts(designPayload, bom);
  crossCheckSummary(bom, derived);

  // B4: 재단 배치 — 선택 사항. 있으면 BOM 과 맞는지 본다 (cutPlan 또는 cut_plan 키).
  const cut = validateCutPlan(body.cutPlan !== undefined ? body.cutPlan : body.cut_plan, bom);

  // PR10: 조립 명세 — 선택 사항. 있으면 BOM 과 맞는지 본다. bom_payload 에 그대로 실려 content_hash 에 든다.
  validateAssembly(bom.assembly, bom);

  // 실측에서 확정한 철거 (2026-12-03 대표님 「철거는 실측 때 확정」) — 견적 금액이 바뀌므로 판정에도 넣는다 (DB 0089 전이면 넣지 않는다 — 예전 값)
  const measureUsed = measureUsedOf(await designMeasureOf(env, design));

  // 재단 방식을 고른 배치(cutPlan.strategy)는 판정에 넣는다 — 같은 설계 · BOM 이어도 방식이나 배치가 바뀌면 새 리비전.
  //   재단 방식이 없는 배치(상세설계 CNC 탭)는 예전처럼 설계 · BOM 만으로 판정한다
  const contentHash = await snapshotHash(designPayload, bom, cut ? cutDigestOf(cut.cutPlan) : null, measureUsed === undefined ? null : { demolition: measureUsed.demolition });

  // 이미 같은 내용의 스냅샷이 있으면 재사용 — 단, 그 판에 「단가 없음」 줄이 있었고 지금 단가로 셈한 값이 다르면 새 판
  const existing = await findLatestByContent(env, designId, contentHash);
  const existingQuote = existing && existing.quote_payload;
  const hadMissing = Boolean(existingQuote && Array.isArray(existingQuote.missing_prices) && existingQuote.missing_prices.length);
  if (existing && !hadMissing) return { snapshot: existing, reused: true, money };

  const title =
    (typeof body.title === 'string' && body.title.trim()) || designTitleOf(design);

  // 금액은 클라이언트가 보낸 값을 쓰지 않는다. 서버가 활성 단가로 계산한다.
  const pricebook = await getActivePricebook(env);
  const quote = await buildCustomerQuote(env, {
    companyId: design.company_id,
    designPayload,
    bom,
    hardware,
    cutPlan: cut ? cut.cutPlan : null,
    pricebook,
    grade: resolveGrade(env, body.grade),
    measureUsed,
  });
  if (existing && !shouldReprice(existingQuote, quote)) return { snapshot: existing, reused: true, money };
  const hash = existing ? await repricedHashOf(contentHash, quote) : contentHash;

  const row = {
    design_id: designId,
    content_hash: hash,
    created_by: user.id,
    app_version: designPayload.appVersion || null,
    design_title: title,
    design_payload: designPayload,
    bom_payload: bom,
    hardware_payload: hardware,
    quote_payload: quote,
    pricing_rule_set_id: pricebook.ruleSetId,
    item_count: derived.itemCount,
    module_count: derived.moduleCount,
    panel_count: derived.panelCount,
    note: typeof body.note === 'string' ? body.note : null,
    // B4: 배치가 없으면 NULL — "배치 안 함" 과 "0장" 을 구분한다
    cut_plan_payload: cut ? cut.cutPlan : null,
    sheet_count: cut ? cut.sheetCount : null,
  };

  // rev 는 동시 요청에서 충돌할 수 있다 (design_snapshots_rev_uniq).
  // 해시 충돌이면 다른 요청이 같은 내용을 먼저 넣은 것이므로 그 행을 돌려준다.
  let insertRow = row;
  for (let attempt = 0; attempt < MAX_REV_RETRY; attempt++) {
    insertRow.rev = await nextRev(env, designId);
    try {
      const created = await insertOne(env, 'design_snapshots', insertRow);
      return { snapshot: created, reused: false, money };
    } catch (err) {
      if (isMissingCutPlanColumn(err) && insertRow === row) {
        // workflow-cut-plan.sql 미적용 — 배치 없이 저장하고 로그로 알린다. 시도 횟수는 소모하지 않는다.
        console.warn('[snapshots] design_snapshots 에 cut_plan_payload/sheet_count 컬럼이 없습니다. database/workflow-cut-plan.sql 을 적용하세요. 배치 없이 저장합니다.');
        insertRow = withoutCutPlanColumns(row);
        attempt -= 1;
        continue;
      }
      if (!(err instanceof ConflictError)) throw err;
      const raced = await findByHash(env, designId, hash);
      if (raced) return { snapshot: raced, reused: true, money };
      // 내용은 다른데 rev 만 겹친 경우 → 다시 시도
    }
  }

  throw new ConflictError('스냅샷 리비전 채번에 반복 실패했습니다. 다시 시도해 주세요.');
}

/** 목록 — payload 는 제외한다 (아이템이 많으면 수 MB). */
export async function listSnapshots(env, { designId, user, limit = 20 }) {
  // 목록 칸(LIST_SELECT)에는 금액이 없다
  await assertDesignAccess(env, designId, user, { money: false });
  const n = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100);
  const query = (select) => ({
    design_id: `eq.${designId}`,
    select,
    order: 'rev.desc',
    limit: String(n),
  });
  try {
    const rows = await selectMany(env, 'design_snapshots', query(LIST_SELECT));
    return rows || [];
  } catch (err) {
    if (!isMissingCutPlanColumn(err)) throw err;
    // B4 컬럼 미적용 DB — sheet_count 없이 목록을 낸다
    const rows = await selectMany(env, 'design_snapshots', query(LIST_SELECT_BASE));
    return rows || [];
  }
}

/**
 * 견적에서 원가 · 마진 칸을 뺀다 — 원가 · 수금 권한이 없는 구성원에게 돌려줄 때.
 * 고객 금액(items · subtotal · vat · total · range · 거래처 금액 · 옛 스냅샷의 legacy 합계)은 그대로 둔다.
 *   cost (원가 내역 — 원가 · 마진액 · 고정비 회수분 · 수량 · 작업 초) · margin_rate · partner.margin_rate
 *   settings_used (동결 때 쓴 원가 설정) · prices_used (동결 때 고른 자재 단가)
 */
export function quoteForViewer(quote, money) {
  if (money || !quote || typeof quote !== 'object') return quote;
  const out = { ...quote };
  delete out.cost;
  delete out.margin_rate;
  delete out.settings_used;
  delete out.prices_used;
  if (out.partner && typeof out.partner === 'object') {
    out.partner = { ...out.partner };
    delete out.partner.margin_rate;
  }
  return out;
}

/** 스냅샷 + 설계 접근 — { snapshot, design, money } */
async function loadSnapshot(env, snapshotId, user) {
  const snapshot = await selectOne(env, 'design_snapshots', {
    id: `eq.${snapshotId}`,
    select: '*',
  });
  if (!snapshot) throw new NotFoundError('스냅샷을 찾을 수 없습니다');
  const { design, money } = await designAccess(env, snapshot.design_id, user);
  return { snapshot, design, money };
}

/** 단건 — payload 그대로 (문서 발행 등 서버 안에서 쓴다). 업체 구성원 누구나. */
export async function getSnapshot(env, { snapshotId, user }) {
  return (await loadSnapshot(env, snapshotId, user)).snapshot;
}

/** 단건 + 설계 행 — 문서 발행이 설계 업체(기록의 company_id)를 쓴다. 업체 구성원 누구나. */
export async function getSnapshotWithDesign(env, { snapshotId, user }) {
  const { snapshot, design } = await loadSnapshot(env, snapshotId, user);
  return { snapshot, design };
}

/** GET /snapshots/:id — 원가 · 수금 권한이 없으면 견적의 원가 · 마진을 뺀다 */
export async function getSnapshotForViewer(env, { snapshotId, user }) {
  const { snapshot, money } = await loadSnapshot(env, snapshotId, user);
  return money ? snapshot : { ...snapshot, quote_payload: quoteForViewer(snapshot.quote_payload, false) };
}

/**
 * 견적 재계산 미리보기 — 저장하지 않는다.
 * 등급을 바꿔가며 금액을 비교하는 용도.
 *
 * 문서 발행 시에는 스냅샷에 핀으로 박힌 rule set 을 그대로 쓰지만,
 * 미리보기는 현재 활성 세트로 계산한다(단가 변경 반영 확인용).
 * 원가 설정은 동결 때 박힌 것(settings_used)으로 계산한다. 박히기 전 스냅샷이면 설계 업체의 지금 설정.
 */
export async function previewQuote(env, { snapshotId, user, grade, useActiveRules = false }) {
  const { snapshot, design, money } = await loadSnapshot(env, snapshotId, user);

  const pricebook =
    useActiveRules || !snapshot.pricing_rule_set_id
      ? await getActivePricebook(env)
      : await getPricebookById(env, snapshot.pricing_rule_set_id);

  const pinned = pinnedSettingsOf(snapshot.quote_payload);
  // 철거도 동결 때 박힌 값으로 (박기 전 동결본이면 예전 셈)
  const pinnedDemolition = pinnedDemolitionOf(snapshot.quote_payload);
  const quote = await buildCustomerQuote(env, {
    companyId: design.company_id,
    designPayload: snapshot.design_payload,
    bom: snapshot.bom_payload,
    hardware: snapshot.hardware_payload,
    cutPlan: snapshot.cut_plan_payload || null,
    pricebook,
    grade: resolveGrade(env, grade),
    pinned,
    measureUsed: pinnedDemolition === undefined ? undefined : snapshot.quote_payload.measure_used,
    // 자재 단가도 동결 때 박힌 값 (박기 전 동결본이면 예전 셈)
    pricesUsed: pinnedPricesOf(snapshot.quote_payload),
  });

  return {
    snapshot_id: snapshot.id,
    rev: snapshot.rev,
    quote: quoteForViewer(quote, money),
    stored_pricing_rule_set_id: snapshot.pricing_rule_set_id,
    used_pricing_rule_set_id: pricebook.ruleSetId,
    // 동결 때 박힌 원가 설정으로 계산했는가 (false 면 설계 업체의 지금 설정)
    settings_pinned: Boolean(pinned),
  };
}

/**
 * 최신 스냅샷의 content_hash.
 * 문서 목록에 stale 배지를 붙일 때 쓴다.
 */
export async function latestHash(env, designId) {
  const rows = await selectMany(env, 'design_snapshots', {
    design_id: `eq.${designId}`,
    select: 'content_hash,rev',
    order: 'rev.desc',
    limit: '1',
  });
  return rows && rows.length ? rows[0].content_hash : null;
}
