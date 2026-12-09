/**
 * 생산 계획 서비스 — DB 를 읽어 planner 를 돌리고, 제안·지시를 저장·알린다.
 *
 * 흐름 (대표 확정 2026-10-13):
 *   주문 생성 → proposePlan(trigger='order_created') → 대표 Slack 에 추천 + 승인 링크
 *   대표가 production.html 에서 승인 → decideProposal → 지시 저장 + 작업자 Slack
 *
 * 계획 대상 = 진행 중인 수주(confirmed · in_production). 각 수주는 계약 시점 스냅샷의
 * BOM·재단 배치로 작업량을 세고, 같은 설계의 설치 일정(installation)으로 마감을 잡는다.
 *
 * 계획 · 제안 · 아침 요약 · 월 마감은 본사 Slack · 보관함으로 나가므로 본사 수주만 싣는다 —
 * 내가 만든 본사 설계의 수주 (orders.js listOwnHqOrders). 월 손익 화면(/production/monthly)은 본사 수주 전부.
 * 협력업체 구성원 · 업체가 없는 계정은 계획 · 제안을 못 쓴다 (assertHqProduction — 403 not_hq). 원가 설정은 자기 업체 것을 쓴다.
 */

import { selectOne, selectMany, insertOne, insertMany, updateById, updateBy, upsertOne, hqCompanyId, activeMemberships, MONEY_ROLES, ValidationError, NotFoundError, ConflictError, ForbiddenError } from '../supabase.js';
import { isAdmin } from '../reports/admin.js';
import { postToWebhook } from '../slack.js';
import { listOwnHqOrders, listHqOrdersOfMonth, tierOf } from '../orders.js';
import { supplyOf } from '../order-vat.js';
import { workloadFromSnapshot } from './workload.js';
import { planProduction } from './planner.js';
import { buildProposalBlocks, buildInstructionBlocks, buildDailyBlocks, assignmentsFromSuggestions, actionKey } from './notify.js';
import { DEFAULT_STANDARDS, DEFAULT_CREW, DEFAULT_COSTS, DEFAULT_LEADS, DEFAULT_QUOTE, DEFAULT_VENDORS, DEFAULT_COUNTERTOP, DEFAULT_CUT, CUT_LIMITS, DEFAULT_BAND, BAND_MODES, BAND_LIMITS, DEFAULT_INSTALL, INSTALL_CONSUMABLES_MAX, INSTALL_CONSUMABLE_LEN } from './standards.js';
import { orderLabel, workerOrderLabel } from './redact.js';
import { hasCountertop } from '../countertop.js';
import { safeRecord, safeSyncStatus } from '../reports/service.js';
import { reportFromProposal, reportFromDecision, reportFromDailyBrief, reportFromMonth, monthEnd } from '../reports/record.js';

const ACTIVE = new Set(['confirmed', 'in_production']);
const KST_MS = 9 * 3600 * 1000;

/** UTC ISO → KST 날짜 (YYYY-MM-DD) */
export function kstDate(iso) {
  const t = iso ? new Date(iso).getTime() : Date.now();
  return new Date(t + KST_MS).toISOString().slice(0, 10);
}

// ── 설정 ──
const NUMERIC_LIMITS = {
  standards: [0, 36000],
  crew: [0, 24],
  costs: [0, 10000000],
  leads: [0, 60],
  quote: [0, 100000000],
  countertop: [0, 200],
};

/** 저장값 중 지금 아는 키만 — 없어진 키(예: 엣지 PB 장당 edgePerPbSheet)가 남아 설정 저장을 막지 않게. */
function known(def, saved) {
  const out = { ...def };
  for (const [k, v] of Object.entries(saved || {})) if (k in def) out[k] = v;
  return out;
}

/**
 * 예전 기본값이 그대로 저장된 칸 — 설정 화면은 모든 칸을 함께 저장하므로, 한 번이라도 저장한 설정에는
 * 그때의 기본값이 박혀 있다. 대표가 나중에 값을 확정하면 그 옛 기본값은 새 기본값으로 읽는다.
 *   상판 125,000 → 133,333 (고객가 m당 16만, 2026-10-19 대표 확정)
 *   엣지 1롤 길이 200 → 100 m · 고정비 회수 32,800 → 31,500 (2026-11-18 대표 확정 — 둘을 같이 읽어야 표준 싱크대 견적이 그대로다)
 */
const STALE_QUOTE_DEFAULTS = Object.freeze({ countertopPerMeter: [125000], edgeRollMeters: [200], fixedPerPbSheet: [32800] });

function freshQuote(saved) {
  const q = { ...(saved || {}) };
  for (const [k, olds] of Object.entries(STALE_QUOTE_DEFAULTS)) if (olds.includes(Number(q[k]))) delete q[k];
  return q;
}

/**
 * 간편 플래너의 몸통 색 · 우라 색 이름 목록 (2026-11-17 사장님 「팩토리마다 자기 목록」) — 팩토리 대표 · 실장이 적고,
 * 설계하는 사람이 색상 탭에서 고른다 (planner-prices.js GET /planner/colors). 기본 목록은 없다 — 적은 것만.
 */
export const COLOR_GROUPS = Object.freeze(['body', 'back']);
export const COLOR_NAMES_MAX = 100;
export const COLOR_NAME_MAX = 40;

/**
 * 색상 탭의 기본값 가운데 이름 목록이 아니라 코드인 것 (2026-12-03 대표님 「색상 단계의 도어, 상판, 몸통, 우라 설정은 생산 설정에 기본으로 지정된 값으로」):
 *   door = 도어 색 코드 (간편 플래너 model.js DOOR_CODE_RE — 엔진 카탈로그 · 공급사 코드), top = 상판 색 코드 (TOP_CODE_RE — 앱 materials 상판 줄),
 *   topMaterial = 상판 재질 (엔진 data-constants.js TOP_MATERIALS 의 이름 — 두께는 플래너 배치 · 구조 단계 값이 최종이다).
 *   모양만 본다 — 카탈로그에 있는지는 플래너가 고를 때 본다 (없으면 채우지 않는다).
 */
export const TOP_MATERIAL_NAMES = Object.freeze(['인조대리석', '엔지니어드 스톤', '세라믹', 'PT', 'MDF', 'PB']);
export const CODE_DEFAULTS = Object.freeze({
  door: (v) => /^[A-Z][A-Z0-9-]{1,39}$/.test(v),
  top: (v) => /^TOP-[A-Z0-9-]{1,20}$/.test(v),
  topMaterial: (v) => TOP_MATERIAL_NAMES.includes(v),
});

/**
 * 저장된 색 목록 → { body: [이름…], back: [이름…], defaults?: { body?, back? } } (글자가 아닌 것 · 빈 글은 버린다).
 *   defaults = 묶음마다 기본 이름 하나 (2026-12-02 사장님 「몸통 · 우라 기본값 = 생산 설정에 기본 표시 칸」) — 그 묶음 목록에 있는 이름만,
 *   하나도 없으면 칸째 없다. 플래너가 몸통 · 우라 색이 빈 설계(새 설계 · 열 때)에만 채운다 (planner-prices.js GET /planner/colors).
 *   2026-12-03 도어 색 · 상판 재질 · 상판 색 기본값도 같은 칸 (CODE_DEFAULTS — 모양이 맞는 코드만).
 */
function colorsOf(saved) {
  const out = {};
  for (const g of COLOR_GROUPS) {
    const list = saved && Array.isArray(saved[g]) ? saved[g] : [];
    out[g] = list.filter((v) => typeof v === 'string' && v.trim()).map((v) => v.trim());
  }
  const d = saved && saved.defaults && typeof saved.defaults === 'object' && !Array.isArray(saved.defaults) ? saved.defaults : null;
  const defaults = {};
  if (d) for (const g of COLOR_GROUPS) if (typeof d[g] === 'string' && out[g].includes(d[g].trim())) defaults[g] = d[g].trim();
  if (d) for (const [k, ok] of Object.entries(CODE_DEFAULTS)) if (typeof d[k] === 'string' && ok(d[k].trim())) defaults[k] = d[k].trim();
  if (Object.keys(defaults).length) out.defaults = defaults;
  return out;
}

export function mergeSettings(saved) {
  const s = saved || {};
  return {
    standards: known(DEFAULT_STANDARDS, s.standards),
    crew: known(DEFAULT_CREW, s.crew),
    costs: known(DEFAULT_COSTS, s.costs),
    leads: known(DEFAULT_LEADS, s.leads),
    quote: known(DEFAULT_QUOTE, freshQuote(s.quote)),
    vendors: known(DEFAULT_VENDORS, s.vendors),
    countertop: known(DEFAULT_COUNTERTOP, s.countertop),
    holidays: Array.isArray(s.holidays) ? s.holidays : [],
    colors: colorsOf(s.colors),
    cut: cutOf(s.cut),
    band: bandOf(s.band),
    install: installOf(s.install),
  };
}

/** 소모품 이름 목록 다듬기 — 글만 · 앞뒤 빈칸 · 겹침 · 빈 줄 뺌, 길이 · 개수 한도 (넘으면 throwOver 일 때 400) */
function consumablesOf(list, throwOver) {
  const out = [];
  for (const v of list) {
    if (typeof v !== 'string') { if (throwOver) throw new ValidationError('install.consumables 는 글 목록이어야 합니다'); continue; }
    const name = v.replace(/\s+/g, ' ').trim();
    if (!name) continue;
    if (name.length > INSTALL_CONSUMABLE_LEN) { if (throwOver) throw new ValidationError(`install.consumables 한 줄은 ${INSTALL_CONSUMABLE_LEN}자까지입니다`); continue; }
    if (!out.includes(name)) out.push(name);
  }
  if (out.length > INSTALL_CONSUMABLES_MAX) {
    if (throwOver) throw new ValidationError(`install.consumables 는 ${INSTALL_CONSUMABLES_MAX}개까지입니다`);
    out.length = INSTALL_CONSUMABLES_MAX;
  }
  return out;
}

/** 저장된 설치 설정 → { consumables } — 저장한 목록이 있으면 그것(비운 목록도 그대로), 없으면 기본 목록 */
export function installOf(saved) {
  const s = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  return { consumables: Array.isArray(s.consumables) ? consumablesOf(s.consumables, false) : [...DEFAULT_INSTALL.consumables] };
}

/** 저장된 소부품 · 밴드 재고 설정 → DEFAULT_BAND 모양 — 모르는 값 · 범위 밖은 기본값, 요청 수는 만드는 수보다 작게 */
export function bandOf(saved) {
  const out = { ...DEFAULT_BAND };
  const s = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  if (BAND_MODES.includes(s.mode)) out.mode = s.mode;
  for (const k of Object.keys(BAND_LIMITS)) {
    const v = s[k];
    const [lo, hi] = BAND_LIMITS[k];
    if (typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi) out[k] = v;
  }
  if (out.reorder >= out.base) out.reorder = Math.min(DEFAULT_BAND.reorder, out.base - 1);
  return out;
}

/** 저장된 재단기 설정 → { kerf, trim } — 숫자가 아니거나 범위를 벗어난 칸은 기본값 */
function cutOf(saved) {
  const out = { ...DEFAULT_CUT };
  for (const k of Object.keys(DEFAULT_CUT)) {
    const v = saved ? saved[k] : undefined;
    const [lo, hi] = CUT_LIMITS[k];
    if (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi) out[k] = v;
  }
  return out;
}

/** 저장 전 검증 — 아는 키만, 숫자만, 범위 안만. */
export function sanitizeSettings(body) {
  const out = {};
  const defaults = { standards: DEFAULT_STANDARDS, crew: DEFAULT_CREW, costs: DEFAULT_COSTS, leads: DEFAULT_LEADS, quote: DEFAULT_QUOTE, countertop: DEFAULT_COUNTERTOP };
  for (const [group, def] of Object.entries(defaults)) {
    if (!body || body[group] === undefined) continue;
    if (typeof body[group] !== 'object' || body[group] === null) throw new ValidationError(`${group} 는 객체여야 합니다`);
    out[group] = {};
    for (const [k, v] of Object.entries(body[group])) {
      if (!(k in def)) throw new ValidationError(`알 수 없는 설정: ${group}.${k}`);
      if (group === 'quote' && k === 'sheetBasis') {
        if (v !== 'area' && v !== 'nested') throw new ValidationError("quote.sheetBasis 는 'area' 또는 'nested' 여야 합니다");
        out[group][k] = v;
        continue;
      }
      const n = Number(v);
      const [lo, hi] = NUMERIC_LIMITS[group];
      // util 은 비율(0~1)
      const max = (group === 'crew' && k === 'util') || (group === 'quote' && ['marginRate', 'partnerMarginRate', 'pbYield', 'doorYield'].includes(k))
        || (group === 'countertop' && ['backsplash', 'frontLip', 'drip'].includes(k)) ? 1 : hi;
      if (!Number.isFinite(n) || n < lo || n > max) throw new ValidationError(`${group}.${k} 값이 범위를 벗어났습니다`);
      out[group][k] = n;
    }
  }
  if (body && body.vendors !== undefined) {
    if (typeof body.vendors !== 'object' || body.vendors === null) throw new ValidationError('vendors 는 객체여야 합니다');
    out.vendors = {};
    for (const [k, v] of Object.entries(body.vendors)) {
      if (!(k in DEFAULT_VENDORS)) throw new ValidationError(`알 수 없는 설정: vendors.${k}`);
      const name = String(v == null ? '' : v).trim();
      // 상판 업체(top*)는 비워 둘 수 있다 — 요청서에 [확인 필요]
      if ((!name && !k.startsWith('top')) || name.length > 40) throw new ValidationError(`vendors.${k} 는 1~40자 업체 이름이어야 합니다`);
      out.vendors[k] = name;
    }
  }
  if (body && body.holidays !== undefined) {
    if (!Array.isArray(body.holidays) || body.holidays.length > 100) throw new ValidationError('holidays 는 100개 이하 날짜 배열이어야 합니다');
    out.holidays = body.holidays.map((h) => {
      const s = String(h).slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new ValidationError(`공휴일 날짜 형식이 아닙니다: ${h}`);
      return s;
    });
  }
  if (body && body.colors !== undefined) {
    if (typeof body.colors !== 'object' || body.colors === null || Array.isArray(body.colors)) throw new ValidationError('colors 는 객체여야 합니다');
    out.colors = {};
    const defaults = body.colors.defaults;
    for (const [g, list] of Object.entries(body.colors)) {
      if (g === 'defaults') continue;   // 기본 이름 — 목록을 다 읽은 뒤 본다
      if (!COLOR_GROUPS.includes(g)) throw new ValidationError(`알 수 없는 설정: colors.${g}`);
      if (!Array.isArray(list) || list.length > COLOR_NAMES_MAX) throw new ValidationError(`colors.${g} 는 ${COLOR_NAMES_MAX}개 이하 이름 목록이어야 합니다`);
      const names = [];
      for (const v of list) {
        const name = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
        if (!name || name.length > COLOR_NAME_MAX) throw new ValidationError(`colors.${g} 의 색 이름은 1~${COLOR_NAME_MAX}자여야 합니다`);
        if (!names.includes(name)) names.push(name);   // 같은 이름은 한 번만 — 적은 차례 그대로
      }
      out.colors[g] = names;
    }
    // 기본 이름 (2026-12-02) — { body?, back? }, 그 묶음 목록에 있는 이름만 (빈 글 · null = 기본 없음). 하나도 없으면 칸째 싣지 않는다
    if (defaults !== undefined && defaults !== null) {
      if (typeof defaults !== 'object' || Array.isArray(defaults)) throw new ValidationError('colors.defaults 는 객체여야 합니다');
      const picked = {};
      for (const [g, v] of Object.entries(defaults)) {
        if (CODE_DEFAULTS[g]) {
          if (v == null || v === '') continue;
          const code = typeof v === 'string' ? v.trim() : '';
          if (!CODE_DEFAULTS[g](code)) throw new ValidationError(`colors.defaults.${g} 값이 맞지 않습니다`);
          picked[g] = code;
          continue;
        }
        if (!COLOR_GROUPS.includes(g)) throw new ValidationError(`알 수 없는 설정: colors.defaults.${g}`);
        if (v == null || v === '') continue;
        const name = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
        if (!name || !(out.colors[g] || []).includes(name)) throw new ValidationError(`colors.defaults.${g} 는 그 목록에 있는 이름이어야 합니다`);
        picked[g] = name;
      }
      if (Object.keys(picked).length) out.colors.defaults = picked;
    }
  }
  if (body && body.cut !== undefined) {
    if (typeof body.cut !== 'object' || body.cut === null || Array.isArray(body.cut)) throw new ValidationError('cut 은 객체여야 합니다');
    out.cut = {};
    for (const [k, v] of Object.entries(body.cut)) {
      if (!(k in DEFAULT_CUT)) throw new ValidationError(`알 수 없는 설정: cut.${k}`);
      const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
      const [lo, hi] = CUT_LIMITS[k];
      if (!Number.isFinite(n) || n < lo || n > hi) throw new ValidationError(`cut.${k} 는 ${lo} ~ ${hi} 사이 숫자여야 합니다`);
      out.cut[k] = Math.round(n * 10) / 10;   // 0.1mm 단위
    }
  }
  if (body && body.band !== undefined) {
    if (typeof body.band !== 'object' || body.band === null || Array.isArray(body.band)) throw new ValidationError('band 는 객체여야 합니다');
    out.band = {};
    for (const [k, v] of Object.entries(body.band)) {
      if (k === 'mode') {
        if (!BAND_MODES.includes(v)) throw new ValidationError(`band.mode 는 ${BAND_MODES.join(' · ')} 가운데 하나여야 합니다`);
        out.band.mode = v;
        continue;
      }
      if (!(k in BAND_LIMITS)) throw new ValidationError(`알 수 없는 설정: band.${k}`);
      const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
      const [lo, hi] = BAND_LIMITS[k];
      if (!Number.isInteger(n) || n < lo || n > hi) throw new ValidationError(`band.${k} 는 ${lo} ~ ${hi} 사이 정수여야 합니다`);
      out.band[k] = n;
    }
    if (out.band.base !== undefined && out.band.reorder !== undefined && out.band.reorder >= out.band.base) {
      throw new ValidationError('band.reorder 는 band.base 보다 작아야 합니다');
    }
  }
  if (body && body.install !== undefined) {
    if (typeof body.install !== 'object' || body.install === null || Array.isArray(body.install)) throw new ValidationError('install 은 객체여야 합니다');
    for (const k of Object.keys(body.install)) if (k !== 'consumables') throw new ValidationError(`알 수 없는 설정: install.${k}`);
    out.install = {};
    if (body.install.consumables !== undefined) {
      if (!Array.isArray(body.install.consumables)) throw new ValidationError('install.consumables 는 글 목록이어야 합니다');
      out.install.consumables = consumablesOf(body.install.consumables, true);
    }
  }
  return out;
}

// 원가 설정은 업체 소유다 — company_settings 에 업체당 한 줄 (database/migrations/0012).
//   견적: 설계가 속한 업체의 설정 (snapshots.js)
//   생산 계획 · 월 손익 · 경영 대시보드 · 작업자 보정: 본사 설정
// 줄이 없는 업체는 코드 기본값으로 계산한다 — 다른 업체(본사) 설정으로 대신하지 않는다 (본사 원가가 샌다).

/** 업체 원가 설정 — { settings (기본값과 합친 것), saved (저장된 그대로, 없으면 null), updated_at, missing } */
export async function companySettings(env, companyId) {
  const row = companyId
    ? await selectOne(env, 'company_settings', { company_id: `eq.${companyId}`, select: 'settings,updated_at' })
    : null;
  return {
    settings: mergeSettings(row && row.settings),
    saved: row ? row.settings : null,
    updated_at: row ? row.updated_at : null,
    missing: !row,
  };
}

/** 본사 원가 설정 */
export async function hqSettings(env) {
  return companySettings(env, await hqCompanyId(env));
}

/** 그 업체 설정을 다룰 수 있는가 — 그 업체의 대표 · 실장, 본사는 관리자(admin_roles)도. 아니면 403 */
async function checkSettingsEditor(env, user, companyId, membership, hq) {
  if (membership && membership.company_id === companyId && MONEY_ROLES.includes(membership.role)) return;
  if (companyId === hq && (await isAdmin(env, user))) return;
  if (membership && membership.company_id === companyId) {
    throw new ForbiddenError('원가 설정은 팩토리 대표 · 실장만 다룹니다', 'not_money');
  }
  throw new ForbiddenError('이 팩토리의 원가 설정을 다룰 권한이 없습니다', 'not_member');
}

/**
 * 호출자가 다루는 업체 — active 업체 (한 사람에 하나, 0003 company_members_one_active_company).
 *   협력업체 구성원 → 그 업체, 본사 구성원 · 구성원이 아닌 관리자 → 본사.
 * 그 업체 설정을 다룰 수 없으면 403 (구성원이 아니면 not_member, 대표 · 실장이 아니면 not_money).
 */
export async function settingsCompanyOf(env, user) {
  const hq = await hqCompanyId(env);
  const [membership] = await activeMemberships(env, user);
  if (membership) {
    await checkSettingsEditor(env, user, membership.company_id, membership, hq);
    return membership.company_id;
  }
  if (await isAdmin(env, user)) return hq;
  throw new ForbiddenError('팩토리 구성원만 원가 설정을 다룹니다', 'not_member');
}

/** companyId 설정을 다룰 수 없으면 403 (작업자 보정 → 본사 설정) */
export async function assertSettingsEditor(env, user, companyId) {
  const hq = await hqCompanyId(env);
  const [membership] = await activeMemberships(env, user);
  await checkSettingsEditor(env, user, companyId, membership || null, hq);
}

/**
 * 본사 원가 · 고정비가 실리는 화면(월 손익)을 볼 수 있는가 — 본사 설정을 다룰 수 있는 사람과 같다
 * (본사 대표 · 실장, 관리자). 아니면 403 not_money.
 */
export async function assertHqMoney(env, user) {
  try {
    await assertSettingsEditor(env, user, await hqCompanyId(env));
  } catch (e) {
    if (e instanceof ForbiddenError) throw new ForbiddenError('본사 원가 · 고정비는 본사 대표 · 실장 · 관리자만 봅니다', 'not_money');
    throw e;
  }
}

/**
 * 업체 설정 저장 — 보낸 묶음만 남긴다 (예전 개인 설정과 같은 방식). 권한은 부르는 쪽이 확인한다.
 * 장부 과세 묶음(tax — src/ledger/settings.js 가 따로 쓴다)은 이 화면이 보내지 않으므로 저장된 것을 그대로 둔다.
 * 플래너 색 목록(colors)도 보내지 않았으면 그대로 둔다 — 색 칸이 없는 화면(PC production.html · 캐시된 옛 앱 화면)이 저장해도 목록이 지워지지 않게.
 * 재단기 설정(cut)도 같다 — 보내지 않았으면 그대로, 한 칸만 보냈으면 다른 칸은 저장된 값을 둔다.
 */
export async function writeCompanySettings(env, { companyId, user, body }) {
  const clean = sanitizeSettings(body);
  const prev = await selectOne(env, 'company_settings', { company_id: `eq.${companyId}`, select: 'settings' });
  if (prev && prev.settings && prev.settings.tax) clean.tax = prev.settings.tax;
  if (clean.colors === undefined && prev && prev.settings && prev.settings.colors) clean.colors = prev.settings.colors;
  const prevCut = prev && prev.settings && typeof prev.settings.cut === 'object' && prev.settings.cut ? prev.settings.cut : null;
  if (prevCut) clean.cut = { ...prevCut, ...(clean.cut || {}) };
  // 소부품 · 밴드 재고(band)도 같다 — 보내지 않았으면 그대로, 한 칸만 보냈으면 다른 칸은 저장된 값 (2026-11-20)
  const prevBand = prev && prev.settings && typeof prev.settings.band === 'object' && prev.settings.band ? prev.settings.band : null;
  if (prevBand) clean.band = { ...prevBand, ...(clean.band || {}) };
  // 설치 때 챙길 것(install)도 같다 — 보내지 않았으면 저장된 그대로 (2026-12-04)
  const prevInstall = prev && prev.settings && typeof prev.settings.install === 'object' && prev.settings.install ? prev.settings.install : null;
  if (prevInstall) clean.install = { ...prevInstall, ...(clean.install || {}) };
  // 요청 수 < 만드는 수 — 저장된 값 · 기본값과 합친 결과로 본다
  const bandBase = clean.band && Number.isInteger(clean.band.base) ? clean.band.base : DEFAULT_BAND.base;
  if (clean.band && Number.isInteger(clean.band.reorder) && clean.band.reorder >= bandBase) {
    throw new ValidationError('band.reorder 는 band.base 보다 작아야 합니다');
  }
  const row = await upsertOne(env, 'company_settings', {
    company_id: companyId,
    settings: clean,
    updated_by: user.id,
    updated_at: new Date().toISOString(),
  }, 'company_id');
  return { settings: mergeSettings(row && row.settings), saved: clean };
}

/**
 * GET /production/settings — 내 업체 설정. missing 이면 저장된 줄이 없어 기본값이다.
 * hq: 본사 설정인가 — 아니면(협력업체) 생산 화면은 설정만 보여 준다 (계획 · 제안은 본사만).
 */
export async function getSettings(env, { user }) {
  const companyId = await settingsCompanyOf(env, user);
  return { ...(await companySettings(env, companyId)), hq: companyId === (await hqCompanyId(env)) };
}

/**
 * 생산 계획 · 제안은 본사 일이다 — 본사 Slack 으로 나간다.
 * 본사(다담 공장) active 구성원, 그리고 어느 업체의 구성원도 아닌 관리자만 쓴다 (원가 설정 settingsCompanyOf 와 같은 기준).
 * 다른 업체(협력업체)의 active 구성원은 관리자여도 403 not_hq. 업체가 하나도 없는 계정(고객 등)도 403 not_hq
 * — 예전에는 그대로 통과해 아무 계정이나 제안을 만들고 본사 Slack 에 글을 내보낼 수 있었다 (2026-12-09 점검).
 */
export async function assertHqProduction(env, user) {
  const hq = await hqCompanyId(env);
  const memberships = await activeMemberships(env, user);
  if (memberships.some((m) => m.company_id === hq)) return;
  if (!memberships.length && (await isAdmin(env, user))) return;
  throw new ForbiddenError('생산 계획 · 제안은 본사만 씁니다', 'not_hq');
}

/** POST /production/settings — 내 업체 설정 저장 */
export async function saveSettings(env, { user, body }) {
  return writeCompanySettings(env, { companyId: await settingsCompanyOf(env, user), user, body });
}

// ── 계획 입력 ──
/**
 * 수주 · 스냅샷 · 설치 일정 → planner jobs (순수).
 * 설치 일정은 설계당 가장 이른, 취소되지 않은 것.
 */
export function buildJobs(orders, snapshotsById, schedules, standards, doorOrdered = new Set(), topOrdered = new Set()) {
  const installByDesign = new Map();
  for (const s of schedules || []) {
    if (s.type !== 'installation' || s.status === 'cancelled') continue;
    const d = kstDate(s.scheduled_at);
    const cur = installByDesign.get(s.design_id);
    if (!cur || d < cur) installByDesign.set(s.design_id, d);
  }
  const jobs = [];
  const skipped = [];
  for (const o of orders) {
    if (!ACTIVE.has(o.status)) continue;
    // label 은 대표용(실명), workerLabel 은 작업자 화면용(가린 이름) — 결정 ★15
    const skip = (reason) => skipped.push({ id: o.id, label: o.customer_name || o.order_no, workerLabel: workerOrderLabel(o), reason });
    const snap = snapshotsById.get(o.snapshot_id);
    if (!snap || !snap.bom_payload) { skip('BOM 없음'); continue; }
    const work = workloadFromSnapshot(snap, standards);
    if (work.cutter + work.edge + work.asm <= 0) { skip('작업량 0'); continue; }
    jobs.push({
      id: o.id,
      label: orderLabel(o),
      workerLabel: workerOrderLabel(o),
      orderedAt: kstDate(o.ordered_at),
      installDate: installByDesign.get(o.design_id) || null,
      work,
      doorOrdered: doorOrdered.has(o.id),
      hasTop: hasCountertop(snap.bom_payload),
      topOrdered: topOrdered.has(o.id),
    });
  }
  return { jobs, skipped };
}

async function loadInputs(env, user) {
  const orders = (await listOwnHqOrders(env, { user })).filter((o) => ACTIVE.has(o.status));
  if (!orders.length) return { orders, snapshotsById: new Map(), schedules: [] };
  const snapIds = [...new Set(orders.map((o) => o.snapshot_id))].join(',');
  const designIds = [...new Set(orders.map((o) => o.design_id))].join(',');
  const snaps = (await selectMany(env, 'design_snapshots', { id: `in.(${snapIds})`, select: 'id,bom_payload,hardware_payload,cut_plan_payload', limit: '200' })) || [];
  const schedules = (await selectMany(env, 'design_schedules', {
    design_id: `in.(${designIds})`,
    type: 'eq.installation',
    select: 'design_id,type,status,scheduled_at',
    limit: '500',
  })) || [];
  const [doorOrdered, topOrdered] = await Promise.all([doorOrderedIds(env, user.id), topOrderedIds(env, user.id)]);
  return { orders, snapshotsById: new Map(snaps.map((s) => [s.id, s])), schedules, doorOrdered, topOrdered };
}

/** 상판 [발주 처리] 가 된 주문 — 계획의 '상판 발주 마감' 에서 뺀다. */
export async function topOrderedIds(env, userId) {
  try {
    const rows = (await selectMany(env, 'work_reports', {
      owner_id: `eq.${userId}`,
      kind: 'eq.countertop_order',
      status: 'in.(ordered,received)',
      select: 'order_ids',
      limit: '1000',
    })) || [];
    return new Set(rows.flatMap((r) => r.order_ids || []));
  } catch (e) {
    console.warn('top ordered lookup failed:', e && e.message);
    return new Set();
  }
}

/** 도어재 [발주 처리] 가 된 주문 — 계획의 '도어 발주 마감' 추천 · 아침 경고에서 뺀다 (보관함 §2.1). 표가 없으면 빈 집합. */
export async function doorOrderedIds(env, userId) {
  try {
    const rows = (await selectMany(env, 'work_reports', {
      owner_id: `eq.${userId}`,
      kind: 'eq.outsource_order',
      status: 'in.(ordered,received)',
      'metrics->>pack': 'eq.door',
      select: 'order_ids',
      limit: '1000',
    })) || [];
    return new Set(rows.flatMap((r) => r.order_ids || []));
  } catch (e) {
    console.warn('door ordered lookup failed:', e && e.message);
    return new Set();
  }
}

/**
 * 생산 계획 — 본사 설정(표준시간 · 인원 · 일당 · 납기 · 휴일)으로 돈다.
 * 설정 자체는 돌려주지 않는다 — 계획은 JWT 가 있으면 누구나 부르고, 본사 원가 설정은 대표 · 실장 · 관리자만 본다.
 */
export async function computePlan(env, { user, today }) {
  const { settings } = await hqSettings(env);
  const { orders, snapshotsById, schedules, doorOrdered, topOrdered } = await loadInputs(env, user);
  const { jobs, skipped } = buildJobs(orders, snapshotsById, schedules, settings.standards, doorOrdered, topOrdered);
  const plan = planProduction({
    today: today || kstDate(),
    jobs,
    crew: settings.crew,
    costs: settings.costs,
    leads: settings.leads,
    holidays: settings.holidays,
  });
  return { ...plan, skipped };
}

// ── 제안 · 승인 ──
function proposalLink(env, id) {
  const base = String(env.PUBLIC_BASE_URL || '').replace(/\/$/, '');
  return base ? `${base}/production.html?p=${encodeURIComponent(id)}` : null;
}

/**
 * 계획을 다시 돌려 제안으로 저장하고 대표 Slack 에 알린다.
 * Slack 실패는 제안 저장을 되돌리지 않는다 (slack_status 에 사유만 남긴다).
 */
export async function proposePlan(env, { user, trigger = 'manual', orderId = null, triggerLabel = null }) {
  const plan = await computePlan(env, { user });
  await updateBy(env, 'production_proposals', { user_id: `eq.${user.id}`, status: 'eq.pending' }, { status: 'superseded' });
  // 보관함: 이전 결정 전 제안 보고도 '대체됨' 으로 (실패해도 계속)
  await safeSyncStatus(env, { kind: 'eq.production_plan', owner_id: `eq.${user.id}`, status: 'eq.pending' }, 'superseded');
  const row = await insertOne(env, 'production_proposals', {
    user_id: user.id,
    trigger,
    trigger_order_id: orderId,
    plan: { days: plan.days, jobs: plan.jobs, suggestions: plan.suggestions, summary: plan.summary, skipped: plan.skipped, triggerLabel },
    status: 'pending',
  });
  const payload = buildProposalBlocks({ plan, link: proposalLink(env, row.id), triggerLabel });
  const sent = await postToWebhook(env, payload);
  const slackStatus = sent.ok ? 'sent' : `failed: ${sent.error || ''}`.slice(0, 300);
  await updateById(env, 'production_proposals', row.id, { slack_status: slackStatus });
  // 보관함: 생산 계획 보고 (그때의 계획을 동결)
  await safeRecord(env, reportFromProposal({ ...row, slack_status: slackStatus }));
  return { proposal: { ...row, slack_status: sent.ok ? 'sent' : 'failed' }, plan };
}

async function loadOwnedProposal(env, user, id) {
  const row = await selectOne(env, 'production_proposals', { id: `eq.${id}`, select: '*' });
  if (!row || row.user_id !== user.id) throw new NotFoundError('생산 계획 제안을 찾을 수 없습니다');
  return row;
}

/** 지난 제안 목록 (본문 없이 요약만) — production.html 의 '지난 제안'. */
export async function listProposals(env, { user, status, from }) {
  const q = { user_id: `eq.${user.id}`, select: 'id,trigger,status,decided_at,slack_status,created_at,plan->summary,plan->triggerLabel', order: 'created_at.desc', limit: '100' };
  if (status && /^(pending|approved|dismissed|superseded)$/.test(status)) q.status = `eq.${status}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(from || ''))) q.created_at = `gte.${from}T00:00:00+09:00`;
  return (await selectMany(env, 'production_proposals', q)) || [];
}

export async function getProposal(env, { user, proposalId }) {
  if (proposalId === 'latest') {
    const rows = (await selectMany(env, 'production_proposals', { user_id: `eq.${user.id}`, select: '*', order: 'created_at.desc', limit: '1' })) || [];
    if (!rows.length) throw new NotFoundError('아직 생산 계획 제안이 없습니다');
    return rows[0];
  }
  return loadOwnedProposal(env, user, proposalId);
}

/**
 * @param {Object} body  { decision: 'approve'|'dismiss', selected?: number[] }  selected = suggestions 인덱스 (없으면 전부)
 */
export async function decideProposal(env, { user, proposalId, body }) {
  const row = await loadOwnedProposal(env, user, proposalId);
  if (row.status !== 'pending') throw new ConflictError(`이미 처리된 제안입니다 (${row.status})`);
  const decision = body && body.decision;
  if (decision !== 'approve' && decision !== 'dismiss') throw new ValidationError("decision 은 'approve' 또는 'dismiss' 여야 합니다");
  if (decision === 'dismiss') {
    const decidedAt = new Date().toISOString();
    await updateById(env, 'production_proposals', row.id, { status: 'dismissed', decided_at: decidedAt });
    await safeSyncStatus(env, { kind: 'eq.production_plan', source_id: `eq.${row.id}` }, 'dismissed');
    await safeRecord(env, reportFromDecision(row, { decision, selected: null, chosen: [], assignments: [], deciderId: user.id, decidedAt }));
    return { status: 'dismissed', assignments: [] };
  }
  const all = (row.plan && row.plan.suggestions) || [];
  let chosen = all;
  let selected = null;
  if (Array.isArray(body.selected)) {
    const idx = new Set(body.selected.map(Number).filter((i) => Number.isInteger(i) && i >= 0 && i < all.length));
    chosen = all.filter((_, i) => idx.has(i));
    selected = [...idx].sort((a, b) => a - b);
  }
  const jobLabels = Object.fromEntries(((row.plan && row.plan.jobs) || []).map((j) => [j.id, j.label]));
  const rows = assignmentsFromSuggestions(chosen, { userId: user.id, proposalId: row.id, jobLabels });
  const saved = rows.length ? (await insertMany(env, 'production_assignments', rows)) || [] : [];
  const decidedAt = new Date().toISOString();
  await updateById(env, 'production_proposals', row.id, { status: 'approved', decided_at: decidedAt });
  // 보관함: 계획 보고 상태 + 인력 승인 보고 (고른 추천 · 승인자 — 예전엔 남지 않았다)
  await safeSyncStatus(env, { kind: 'eq.production_plan', source_id: `eq.${row.id}` }, 'approved');
  await safeRecord(env, reportFromDecision(row, { decision, selected, chosen, assignments: saved, deciderId: user.id, decidedAt }));
  let slack = { ok: false, error: 'no assignments' };
  if (saved.length) {
    const url = env.SLACK_WEBHOOK_PRODUCTION || env.SLACK_WEBHOOK_URL;
    slack = await postToWebhook(env, buildInstructionBlocks({ assignments: saved }), url);
  }
  return { status: 'approved', assignments: saved, slack: { ok: slack.ok, error: slack.ok ? undefined : slack.error } };
}

export async function listAssignments(env, { user, from }) {
  const q = { user_id: `eq.${user.id}`, select: '*', order: 'work_date.asc', limit: '500' };
  if (from) q.work_date = `gte.${String(from).slice(0, 10)}`;
  return (await selectMany(env, 'production_assignments', q)) || [];
}

// ── 매일 아침 요약 ──
/** 진행 중 본사 수주가 있는 계정 (설계 소유자). */
async function activeOwners(env) {
  const hq = await hqCompanyId(env);
  const orders = (await selectMany(env, 'orders', { status: 'in.(confirmed,in_production)', company_id: `eq.${hq}`, select: 'design_id', limit: '1000' })) || [];
  const ids = [...new Set(orders.map((o) => o.design_id))];
  if (!ids.length) return [];
  const designs = (await selectMany(env, 'designs', { id: `in.(${ids.join(',')})`, select: 'user_id', limit: '1000' })) || [];
  return [...new Set(designs.map((d) => d.user_id).filter(Boolean))];
}

/**
 * 한 계정의 아침 요약.
 *   1) 오늘 근무일이 아니면 건너뛴다 (주말·공휴일)
 *   2) 대표 채널: 오늘 부하·오늘 지시·도어 발주 마감(오늘·내일)
 *   3) 작업자 채널: 오늘 지시만
 *   4) 늦는 주문이 있고, 추천이 마지막 제안과 다르면 새 제안을 낸다 (같은 추천을 매일 다시 보내지 않는다)
 */
export async function dailyBrief(env, { userId, today }) {
  const user = { id: userId };
  const day = today || kstDate();
  const plan = await computePlan(env, { user, today: day });
  if (!plan.days.length || plan.days[0].date !== day) return { skipped: 'not a workday' };
  if (!plan.jobs.length) return { skipped: 'no active jobs' };

  const assignments = await listAssignments(env, { user, from: day });
  const todays = assignments.filter((a) => a.work_date === day && a.status === 'instructed');
  const blocks = buildDailyBlocks({ plan, assignments: todays, today: day });
  const owner = await postToWebhook(env, blocks);
  let workers = null;
  if (todays.length && env.SLACK_WEBHOOK_PRODUCTION) {
    workers = await postToWebhook(env, buildInstructionBlocks({ assignments: todays }), env.SLACK_WEBHOOK_PRODUCTION);
  }
  // 보관함: 아침 요약 매일 저장 (사장님 결정 Q3) — Slack 으로 나간 그대로
  await safeRecord(env, reportFromDailyBrief({
    ownerId: userId, day, plan, todays, blocks: blocks.blocks, sent: owner.ok, workersSent: workers ? workers.ok : undefined,
  }));

  let proposal = null;
  if (plan.summary.lateBefore > 0) {
    const last = (await selectMany(env, 'production_proposals', { user_id: `eq.${userId}`, select: 'plan,status', order: 'created_at.desc', limit: '1' })) || [];
    const prev = last[0] && last[0].plan ? actionKey(last[0].plan.suggestions || []) : null;
    if (prev !== actionKey(plan.suggestions)) {
      proposal = (await proposePlan(env, { user, trigger: 'manual', triggerLabel: '아침 점검 — 늦어질 주문 발견' })).proposal.id;
    }
  }
  return { owner: owner.ok, workers: workers ? workers.ok : null, proposal };
}

export async function runDailyBriefs(env, { today } = {}) {
  const owners = await activeOwners(env);
  const results = [];
  for (const userId of owners) {
    try {
      results.push({ userId, ...(await dailyBrief(env, { userId, today })) });
    } catch (e) {
      console.error('daily brief failed for', userId, e && e.message);
      results.push({ userId, error: e && e.message });
    }
  }
  return results;
}

// ── 월 손익 요약 ──
/**
 * 그 달(KST) 수주의 매출 · 지출비용 · 남는 돈, 그리고 간접비를 뺀 최종 손익 (순수).
 * 간접비는 품목 원가에 넣지 않으므로(2026-10-13 대표) 여기서 매출 전체로 덮는지 본다.
 *   매출  = 계약금액(부가세 포함) ÷ 1.1 — 부가세 미포함 계약은 계약금액 그대로 (order-vat.js)
 *   지출  = 계약 스냅샷 견적의 cost.total (장당 견적 이전 스냅샷이면 모름)
 */
export function summarizeMonth(orders, snapshotsById, { month, overheadMonthly }) {
  const rows = [];
  for (const o of orders) {
    if (o.status === 'cancelled') continue;
    if (kstDate(o.ordered_at).slice(0, 7) !== month) continue;
    const q = (snapshotsById.get(o.snapshot_id) || {}).quote_payload || null;
    const revenue = supplyOf(o);
    // 고정비 회수분(몸통 장당)은 지출이 아니다 — 월 고정비(overheadMonthly)와 두 번 빼지 않게 덜어낸다
    const cost = q && q.cost && Number.isFinite(Number(q.cost.total)) ? Number(q.cost.total) - (Number(q.cost.fixed_recovery) || 0) : null;
    const tier = tierOf(o, q);
    rows.push({
      id: o.id,
      order_no: o.order_no,
      label: orderLabel(o), // 대표 전용 (JWT /production/monthly · 경영 대시보드) — 작업자에게 가지 않는다
      status: o.status,
      tier,
      revenue,
      cost,
      gross: cost === null ? null : revenue - cost,
    });
  }
  const known = rows.filter((r) => r.cost !== null);
  const revenue = rows.reduce((t, r) => t + r.revenue, 0);
  const revenueKnown = known.reduce((t, r) => t + r.revenue, 0);
  const cost = known.reduce((t, r) => t + r.cost, 0);
  const gross = revenueKnown - cost;
  const overhead = Math.round(Number(overheadMonthly) || 0);
  return {
    month,
    rows,
    totals: {
      orders: rows.length,
      unknownCost: rows.length - known.length,
      revenue,
      cost,
      gross,
      grossRate: revenueKnown > 0 ? Math.round((gross / revenueKnown) * 1000) / 10 : null,
      overhead,
      net: gross - overhead,
      // 간접비까지 덮으려면 남는 돈이 얼마나 더 필요한가
      shortfall: Math.max(0, overhead - gross),
    },
  };
}

/**
 * 월 손익. scope — 'hq': 본사 수주 전부 (/production/monthly 화면) · 'own': 내가 만든 본사 설계의 수주 (월 마감 보고, 예전 그대로)
 */
export async function getMonthlySummary(env, { user, month, scope = 'own' }) {
  const m = /^\d{4}-\d{2}$/.test(String(month || '')) ? month : kstDate().slice(0, 7);
  // 월 고정비는 본사 설정
  const { settings } = await hqSettings(env);
  const orders = scope === 'hq' ? await listHqOrdersOfMonth(env, m) : await listOwnHqOrders(env, { user });
  const inMonth = orders.filter((o) => o.status !== 'cancelled' && kstDate(o.ordered_at).slice(0, 7) === m);
  let snaps = [];
  if (inMonth.length) {
    const ids = [...new Set(inMonth.map((o) => o.snapshot_id))].join(',');
    snaps = (await selectMany(env, 'design_snapshots', { id: `in.(${ids})`, select: 'id,quote_payload', limit: '500' })) || [];
  }
  return summarizeMonth(inMonth, new Map(snaps.map((s) => [s.id, s])), { month: m, overheadMonthly: settings.quote.overheadMonthly });
}

// ── 월 생산 마감 (보관함, work-reports-archive.plan.md §2 · 사장님 결정 Q4) ──
/** 'YYYY-MM-DD' 의 전월 'YYYY-MM' */
export function prevMonthOf(day) {
  const [y, m] = String(day).slice(0, 7).split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/** 한 계정의 한 달 마감 보고를 만든다 (이미 있으면 그대로 — 주인×달 하나). */
export async function closeMonth(env, { userId, month }) {
  const user = { id: userId };
  const summary = await getMonthlySummary(env, { user, month });
  const assignments = (await selectMany(env, 'production_assignments', {
    user_id: `eq.${userId}`,
    and: `(work_date.gte.${month}-01,work_date.lte.${monthEnd(month)})`,
    select: 'id,status,cost,work_date',
    limit: '2000',
  })) || [];
  return safeRecord(env, reportFromMonth({ ownerId: userId, summary, assignments }));
}

/**
 * 매월 첫 근무일 아침(평일 07시 cron) — 전월 마감이 없는 계정마다 하나 만든다.
 * 1일이 주말이면 cron 이 돌지 않으므로 '1일' 이 아니라 '그 달 7일까지 + 아직 없음' 으로 본다 (주인×달 UNIQUE 라 중복 없음).
 * 대상: 전월에 본사 수주가 있었던 계정 + 지금 진행 중 본사 수주가 있는 계정.
 */
export async function runMonthlyCloses(env, { today } = {}) {
  const day = today || kstDate();
  if (Number(day.slice(8, 10)) > 7) return [];
  const month = prevMonthOf(day);
  const ordered = (await selectMany(env, 'orders', {
    and: `(ordered_at.gte.${month}-01T00:00:00+09:00,ordered_at.lte.${monthEnd(month)}T23:59:59+09:00)`,
    company_id: `eq.${await hqCompanyId(env)}`,
    select: 'design_id',
    limit: '1000',
  })) || [];
  const ids = [...new Set(ordered.map((o) => o.design_id))];
  const owners = new Set(await activeOwners(env));
  if (ids.length) {
    for (const d of (await selectMany(env, 'designs', { id: `in.(${ids.join(',')})`, select: 'user_id', limit: '1000' })) || []) {
      if (d.user_id) owners.add(d.user_id);
    }
  }
  const results = [];
  for (const userId of owners) {
    try {
      const existing = await selectOne(env, 'work_reports', { kind: 'eq.monthly_close', owner_id: `eq.${userId}`, period_start: `eq.${month}-01`, select: 'id' });
      if (existing) { results.push({ userId, skipped: 'exists' }); continue; }
      const row = await closeMonth(env, { userId, month });
      results.push({ userId, created: Boolean(row) });
    } catch (e) {
      console.error('monthly close failed for', userId, e && e.message);
      results.push({ userId, error: e && e.message });
    }
  }
  return results;
}
