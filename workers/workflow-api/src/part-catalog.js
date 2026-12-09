/**
 * 철물 · 부속 카탈로그 (DB 0071 — 2026-11-18 사장님 「키친가이드 사이트 제품들도 정리해서 DB에 넣으려고」
 *   · 「키친가이드, 무림상사, 모아가구 철물 처럼 회사별로 구분」 · 「구매 · 재고 아래 메뉴로, 다담 공장만 따로 보게」)
 *
 * 공급 회사마다 파는 상품(씽크볼 · 후드 · 수전 · 쿡탑 · 서랍재 · 레일 · 경첩 · 손잡이 · 하드웨어 · 악세사리 …)을 모아 두고
 * 마이페이지 구매 · 재고 › 「철물 · 부속 카탈로그」에서 본다.
 *
 *   GET   /parts/catalog              공급 회사 · 상품 전부 { company, can_manage, viewing, companies?, vendors[], items[] } — 구성원 누구나 (매입가는 대표 · 실장에게만)
 *     ?company=<팩토리 id> — 본사 구성원 · 관리자가 다른 팩토리의 카탈로그를 볼 때 (보기만 · 매입가 · 숨긴 상품은 안 준다).
 *     본사 구성원 · 관리자에게는 companies[{ id, name, kind, vendors }] (카탈로그가 있는 팩토리들 + 다담 공장)를 같이 준다.
 *   POST  /parts/import               카탈로그 파일의 한 묶음 { vendor{ name, site_url? }, seen_on, items[] } — 대표 · 실장. 201
 *     items[] = { vendor_item_no?, category?, sub_category?, brand?, name, ref_price?, buy_price?, buy_price_on?, options?, addons?, specs?, width_mm?, depth_mm?, height_mm?, source_url?, note? }
 *     같은 공급 회사의 같은 상품 번호(번호가 없으면 같은 이름)는 고친다 — 사진 · 쓰는지는 건드리지 않고,
 *     사람이 확인한 사양 · 치수(specs_checked)도 건드리지 않는다. 없으면 새로 넣는다. 한 번에 PART_IMPORT_MAX 개까지 (나눠 보낸다).
 *     매입가는 파일에 매입가와 그 날짜(buy_price + buy_price_on — 거래명세서의 단가와 날짜)가 같이 있을 때만 적는다
 *     (2026-11-19 사장님 「…회계세무자료\거래명세서 여기에 거래명세서 자료 있음」 — PC 에 모아 둔 명세서 사진을 읽어 만든 파일).
 *     이미 같은 날이나 더 최근 날짜의 매입가가 적힌 상품은 그대로 둔다 (「거래명세표에서 가져오기」와 같다). 파일에 매입가가 없으면 건드리지 않는다.
 *   POST  /parts/items/:id/photo      사진 올리기 (본문 = 이미지 바이트) — 대표 · 실장. 201
 *   PATCH /parts/items/:id            매입가 · 쓰는지 · 레일 종류 · 엔진 철물 종류 · 견적에 사용 고치기
 *     { buy_price?(원 | null), active?, rail_type?('under' | 'ball' | null), engine_kind?(ENGINE_HW_KINDS | null), quote_default?(bool) } — 대표 · 실장
 *     engine_kind · quote_default (DB 0091 — 2026-12-03 대표님 「부자재 값은 철물 · 부속 카탈로그에서」 견적 정확도 3단계):
 *       이 상품이 엔진 BOM 의 어느 철물 분류인지 · 그 분류의 견적 단가로 쓰는지 (팩토리 · 분류마다 하나 — 켜면 같은 분류의 다른 상품은 꺼진다).
 *       견적 · 플래너 BOM 요약이 매입가 → 참고가로 쓴다 (catalog-prices.js). 분류를 지우거나 숨기면 「견적에 사용」도 꺼진다.
 *       답 { item, cleared[] } — cleared = 같이 꺼진 상품 id. 0091 전이면 이 두 칸만 409 db_pending (다른 칸은 그대로 고친다).
 *     rail_type (2026-11-21 사장님 「플래너 구조에 서랍장 모듈을 선택하면 레일 회사, 종류를 선택」): 레일 상품이 언더레일인지 볼레일인지 —
 *     사양 「레일 종류」(RAIL_TYPE_SPEC) 에 적는다. 플래너 서랍장은 이 값이 있는 레일만 고른다 (박스 여유가 종류로 정해진다).
 *   GET   /parts/ledger-suppliers     회계장부의 거래명세표 · 영수증에서 읽힌 파는 곳들 { suppliers[{ key, name, biz_no, docs, items }] } — 대표 · 실장
 *   POST  /parts/from-ledger          그 파는 곳의 품목 · 단가를 카탈로그로 { supplier_key, vendor_name? } — 대표 · 실장. 201
 *     (2026-11-18 사장님 「무림상사, 모아가구철물은 거래명세표에 자재 가격있고, 사진은 없음」 · 「명세표는 장부에 있고」)
 *     품목 이름마다 가장 최근 명세표의 단가를 매입가로, 그 명세표 날짜를 본 날로 적는다. 이미 더 최근 값이 적힌 상품은 그대로.
 *     읽는 것은 사진의 마지막 읽음 가운데 품목 합 검사가 맞은 것만 (DB 함수 ledger_doc_items 와 같은 규칙) · 반려한 사진은 뺀다.
 *     한 번에 고치는 상품은 PART_LEDGER_UPDATE_MAX 개까지 — 남으면 left 로 알려 주고 다시 부르면 이어서 한다.
 *
 *   GET   /planner/parts              간편 플래너의 설비장에서 고를 상품 { company, money, catalog, total, items[≤60] } — 플래너 업체 구성원
 *     (2026-11-19 사장님 「개수대 모듈 클릭하면 수전, 싱크볼 우측 패널에서 검색 및 선택 … 후드장도 … 가스대도」)
 *     ?kind=sink|faucet|hood|cooktop|rail  분류 글에 그 설비 낱말(PLANNER_PART_KINDS)이 든 상품 — rail 은 레일 종류가 적힌 것만 (rail_type)
 *     &q=글                            분류와 상관없이 이름 · 브랜드 · 분류 · 공급 회사에서 찾는다 (그 설비 분류의 상품이 앞에 온다)
 *     ?ids=a,b                         그 상품들의 지금 값 (플래너 BOM 창이 값을 다시 읽을 때)
 *     부르는 사람의 플래너 업체 카탈로그만 (본사 구성원 · 관리자는 다담 공장). 쓰는 상품만. 매입가는 대표 · 실장에게만.
 *     치수는 사람이 확인한 것(specs_checked)만 싣는다. 카탈로그를 못 쓰는 팩토리는 catalog false 와 빈 목록.
 *
 * 누가 (2026-11-19 사장님 「각 카탈로그는 각 공장에서 자료 올려서 각자 볼 수 있도록 해. 본사는 각 공장의 자료들 볼 수 있도록 해줘」):
 *   팩토리 구성원 = 자기 팩토리 카탈로그 (플래너를 쓰는 팩토리 — 다담 공장 · active Manager · Expert · Agent, planner-drafts.js canUsePlanner.
 *   2026-11-20 사장님 「Manager 도 카탈로그 메뉴 사용」 — 예전에는 재고를 쓰는 팩토리(Expert 이상)만). 올리기 · 매입가 · 숨기기는 대표 · 실장.
 *   다담 본사 구성원(· 관리자) = 다담 공장 카탈로그를 지금처럼 고치고, 다른 팩토리 것은 ?company= 로 보기만 한다 (그 팩토리의 매입가는 안 본다).
 *   쓰는 길(올리기 · 사진 · 고치기 · 거래명세표)은 company 를 받지 않는다 — 언제나 자기 카탈로그에 쓴다.
 *   그 밖은 403 not_catalog_company (화면에는 메뉴가 없다).
 * 고객 정보: 없다. 사진: 비공개 버킷 part-photos, 읽을 때 서명 주소를 만들어 준다.
 * DB 0071 적용 전: 모두 409 db_pending. DB 0091 적용 전: 목록 · 고치기는 예전 그대로 (quote_kinds false — 화면이 두 칸을 숨긴다).
 */

import { ConflictError, DbError, ForbiddenError, NotFoundError, TooLargeError, ValidationError, activeMemberships, hqCompanyId, insertMany, insertOne, selectMany, selectOne, updateBy } from './supabase.js';
import { canUsePlanner, plannerCompanyOf, sniffPhoto } from './planner-drafts.js';
import { ENGINE_HW_KINDS } from './catalog-prices.js';

/** 카탈로그를 가지는 팩토리 — 플래너를 쓰는 팩토리와 같다 (다담 공장 · active Manager · Expert · Agent) */
const canHoldCatalog = canUsePlanner;
import { createSignedUrls, uploadObject } from './storage.js';

/** 사진 버킷 — DB 0071 */
export const PART_PHOTOS_BUCKET = 'part-photos';
/** 사진 크기 — DB 0071 버킷 한도와 같다 */
export const PART_PHOTO_MAX_BYTES = 5 * 1024 * 1024;
/** 한 번에 받는 상품 수 — 고칠 상품마다 DB 를 한 번 부르기 때문에 작게 잡는다 */
export const PART_IMPORT_MAX = 30;
/** 올리기 본문 크기 */
export const PART_IMPORT_BODY_MAX_BYTES = 1024 * 1024;
/** 글 길이 — DB 0071 의 CHECK 와 같다 */
export const PART_TEXT_MAX = Object.freeze({ vendor: 40, site_url: 200, vendor_item_no: 60, category: 40, sub_category: 80, brand: 40, name: 120, source_url: 300, note: 300 });
/** 값 상한 (원) · 치수 상한 (mm) · JSON 글 길이 — DB 0071 의 CHECK 와 같다 */
export const PART_PRICE_MAX = 100000000;
export const PART_SIZE_MAX = 10000;
export const PART_JSON_MAX = Object.freeze({ options: 20000, addons: 8000, specs: 20000 });
/** 한 팩토리 카탈로그에서 읽는 상품 수 한도 */
export const PART_ITEMS_MAX = 5000;
/** 장부에서 훑는 읽음 수 한도 · 한 번에 고치는 상품 수 · 돌려주는 파는 곳 수 */
export const PART_LEDGER_SCAN_MAX = 3000;
export const PART_LEDGER_UPDATE_MAX = 30;
export const PART_LEDGER_SUPPLIERS_MAX = 200;

const ITEM_TEXTS = ['vendor_item_no', 'category', 'sub_category', 'brand', 'source_url', 'note'];
const SIZES = ['width_mm', 'depth_mm', 'height_mm'];
const ITEM_COLS = 'id,vendor_id,vendor_item_no,category,sub_category,brand,name,ref_price,ref_price_on,buy_price,buy_price_on,options,addons,specs,specs_checked,width_mm,depth_mm,height_mm,source_url,note,photo_path,active,updated_at';
/** DB 0091 칸까지 — 적용 전이면 칸이 없다는 답(42703)에 ITEM_COLS 로 다시 읽는다 */
const ITEM_COLS_Q = `${ITEM_COLS},engine_kind,quote_default`;
const noColumn = (e) => e instanceof DbError && /42703/.test(String(e.message || ''));
/** 0091 칸까지 읽고, 칸이 없으면 예전 칸으로 — { value, kinds } */
async function withQuoteCols(fn) {
  try {
    return { value: await fn(ITEM_COLS_Q), kinds: true };
  } catch (e) {
    if (!noColumn(e)) throw e;
    return { value: await fn(ITEM_COLS), kinds: false };
  }
}
const PAGE = 1000;
const SIGN_CHUNK = 200;

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v) => (v == null ? '' : String(v)).replace(/\s+/g, ' ').trim();
const isMissing = (e) => e instanceof DbError && /PGRST20[245]|42P01|42703|42883/.test(String(e.message || ''));
const nameKey = (s) => text(s).toLowerCase();
/** 오늘 (한국 날짜) */
export const kstDay = (ms = Date.now()) => new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 10);

function dbPending() {
  const err = new ConflictError('DB 0071 적용 전입니다 — 철물 · 부속 카탈로그는 적용 뒤에 쓸 수 있습니다');
  err.code = 'db_pending';
  return err;
}
function dbPendingQuote() {
  const err = new ConflictError('DB 0091 적용 전입니다 — 엔진 철물 종류 · 견적에 사용은 적용 뒤에 고를 수 있습니다');
  err.code = 'db_pending';
  return err;
}
async function db(fn) {
  try {
    return await fn();
  } catch (e) {
    if (isMissing(e)) throw dbPending();
    throw e;
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const notCatalog = () => new ForbiddenError('카탈로그를 쓸 수 있는 팩토리가 아닙니다', 'not_catalog_company');

/**
 * 부르는 사람의 카탈로그 팩토리 — { company, canManage, viewing, overseer }.
 *   팩토리 구성원은 자기 팩토리 (재고를 쓰는 팩토리만). 본사 구성원 · 관리자(overseer)는 다담 공장.
 *   want = 보려는 팩토리 id — overseer 만 다른 팩토리를 고를 수 있고 그때는 보기만 (viewing, canManage false).
 */
export async function catalogCompanyOf(env, user, { manage = false, company: want = '' } = {}) {
  const { company, canManage } = await plannerCompanyOf(env, user);
  if (!canHoldCatalog(company)) throw notCatalog();
  // 본사 구성원 · 관리자 — plannerCompanyOf 가 다담 공장으로 바꿔 준 사람 (자기 구성원 업체가 아니다)
  const m = (await activeMemberships(env, user))[0];
  const overseer = !m || m.company_id !== company.id;
  if (want && want !== company.id) {
    if (!overseer || !UUID_RE.test(want)) throw notCatalog();
    if (manage) throw new ForbiddenError('다른 팩토리의 카탈로그는 보기만 합니다', 'read_only');
    const target = await selectOne(env, 'companies', { id: `eq.${want}`, select: 'id,kind,name,plan,status' });
    if (!canHoldCatalog(target)) throw notCatalog();
    return { company: target, canManage: false, viewing: true, overseer };
  }
  if (manage && !canManage) throw new ForbiddenError('카탈로그는 대표 · 실장만 고칩니다', 'not_manager');
  return { company, canManage: !!canManage, viewing: false, overseer };
}

/** 본사 구성원 · 관리자가 고를 팩토리들 — 다담 공장(home) 먼저, 그다음 공급 회사를 넣어 둔 팩토리 (이름 차례) */
async function catalogCompaniesOf(env, home) {
  const rows = (await selectMany(env, 'part_vendors', { select: 'company_id', limit: '2000' })) || [];
  const counts = new Map();
  rows.forEach((r) => counts.set(r.company_id, (counts.get(r.company_id) || 0) + 1));
  const ids = [...counts.keys()].filter((id) => id !== home.id && UUID_RE.test(String(id)));
  const others = ids.length ? (await selectMany(env, 'companies', { id: `in.(${ids.join(',')})`, select: 'id,kind,name,plan,status', limit: '500' })) || [] : [];
  const out = [{ id: home.id, name: home.name, kind: home.kind, vendors: counts.get(home.id) || 0 }];
  others.filter(canHoldCatalog).sort((a, b) => String(a.name).localeCompare(String(b.name), 'ko'))
    .forEach((c) => out.push({ id: c.id, name: c.name, kind: c.kind, vendors: counts.get(c.id) || 0 }));
  return out;
}

const moneyOf = (v) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.replace(/,/g, '')) : NaN);

function cleanList(raw, shape, max, bad, field) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw bad(`${field} 는 목록이어야 합니다`, field);
  const out = raw.map((o) => shape(o));
  if (out.some((o) => o === null)) throw bad(`${field} 의 줄 모양이 틀립니다`, field);
  if (JSON.stringify(out).length > max) throw bad(`${field} 가 너무 깁니다`, field);
  return out;
}
const optionShape = (o) => {
  if (!isPlainObject(o)) return null;
  const l = text(o.l).slice(0, 80);
  const d = o.d === undefined || o.d === null ? 0 : moneyOf(o.d);
  if (!l || !Number.isInteger(d) || Math.abs(d) > PART_PRICE_MAX) return null;
  return { g: text(o.g).slice(0, 40), l, d, x: o.x === true };
};
const addonShape = (o) => {
  if (!isPlainObject(o)) return null;
  const l = text(o.l).slice(0, 80);
  const p = moneyOf(o.p);
  if (!l || !Number.isInteger(p) || p < 0 || p > PART_PRICE_MAX) return null;
  return { l, p };
};

/** 올린 상품 하나를 다듬는다 — 틀리면 몇 번째 상품의 무엇이 틀렸는지 422 */
export function cleanPartItem(raw, i) {
  const row = i + 1;
  const bad = (msg, field) => new ValidationError(`${row}번째 상품: ${msg}`, { row, field });
  if (!isPlainObject(raw)) throw bad('상품 모양이 아닙니다');
  const out = {};
  const name = text(raw.name);
  if (!name || name.length > PART_TEXT_MAX.name) throw bad(`이름은 1 ~ ${PART_TEXT_MAX.name}자여야 합니다`, 'name');
  out.name = name;
  for (const k of ITEM_TEXTS) {
    const s = text(raw[k]);
    if (s.length > PART_TEXT_MAX[k]) throw bad(`${k} 는 ${PART_TEXT_MAX[k]}자까지입니다`, k);
    out[k] = s;
  }
  if (out.source_url && !/^https:\/\//.test(out.source_url)) throw bad('원래 주소는 https:// 로 시작해야 합니다', 'source_url');
  if (raw.ref_price === undefined || raw.ref_price === null || raw.ref_price === '') out.ref_price = null;
  else {
    const p = moneyOf(raw.ref_price);
    if (!Number.isInteger(p) || p < 0 || p > PART_PRICE_MAX) throw bad(`참고가는 0 ~ ${PART_PRICE_MAX} 사이 정수(원)여야 합니다`, 'ref_price');
    out.ref_price = p;
  }
  // 매입가는 날짜와 같이 보냈을 때만 싣는다 — 안 보내면 지금 값을 그대로 둔다
  if (!(raw.buy_price === undefined || raw.buy_price === null || raw.buy_price === '')) {
    const p = moneyOf(raw.buy_price);
    if (!Number.isInteger(p) || p < 0 || p > PART_PRICE_MAX) throw bad(`매입가는 0 ~ ${PART_PRICE_MAX} 사이 정수(원)여야 합니다`, 'buy_price');
    const on = text(raw.buy_price_on);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(on) || Number.isNaN(Date.parse(on))) throw bad('매입가에는 날짜(buy_price_on, YYYY-MM-DD)가 같이 있어야 합니다', 'buy_price_on');
    out.buy_price = p;
    out.buy_price_on = on;
  }
  out.options = cleanList(raw.options, optionShape, PART_JSON_MAX.options, bad, 'options');
  out.addons = cleanList(raw.addons, addonShape, PART_JSON_MAX.addons, bad, 'addons');
  // 사양 · 치수는 보냈을 때만 싣는다 — 안 보내면 지금 값을 그대로 둔다
  if (raw.specs !== undefined && raw.specs !== null) {
    if (!isPlainObject(raw.specs)) throw bad('사양은 이름: 글 묶음이어야 합니다', 'specs');
    const specs = {};
    for (const [k, v] of Object.entries(raw.specs)) {
      const key = text(k).slice(0, 40);
      const val = text(v).slice(0, 300);
      if (key && val) specs[key] = val;
    }
    if (JSON.stringify(specs).length > PART_JSON_MAX.specs) throw bad('사양이 너무 깁니다', 'specs');
    out.specs = specs;
  }
  for (const k of SIZES) {
    if (raw[k] === undefined || raw[k] === null || raw[k] === '') continue;
    const n = Number(raw[k]);
    if (!Number.isInteger(n) || n <= 0 || n > PART_SIZE_MAX) throw bad(`${k} 는 1 ~ ${PART_SIZE_MAX} 사이 정수(mm)여야 합니다`, k);
    out[k] = n;
  }
  return out;
}

const vendorOut = (v, n) => ({ id: v.id, name: v.name, site_url: v.site_url || '', memo: v.memo || '', count: n || 0 });
const itemOut = (it, canManage, photo) => ({
  id: it.id, vendor_id: it.vendor_id, vendor_item_no: it.vendor_item_no || '', category: it.category || '', sub_category: it.sub_category || '', brand: it.brand || '',
  name: it.name, ref_price: it.ref_price === null || it.ref_price === undefined ? null : Number(it.ref_price), ref_price_on: it.ref_price_on || null,
  // 매입가는 대표 · 실장에게만
  buy_price: canManage && it.buy_price !== null && it.buy_price !== undefined ? Number(it.buy_price) : null, buy_price_on: canManage ? it.buy_price_on || null : null,
  options: Array.isArray(it.options) ? it.options : [], addons: Array.isArray(it.addons) ? it.addons : [], specs: isPlainObject(it.specs) ? it.specs : {},
  specs_checked: it.specs_checked === true, width_mm: it.width_mm ?? null, depth_mm: it.depth_mm ?? null, height_mm: it.height_mm ?? null,
  source_url: it.source_url || '', note: it.note || '', photo_url: photo || null, has_photo: !!it.photo_path, active: it.active !== false,
  // 엔진 철물 종류 · 견적에 사용 (DB 0091 — 적용 전이면 null · false)
  engine_kind: ENGINE_HW_KINDS.includes(it.engine_kind) ? it.engine_kind : null, quote_default: it.quote_default === true,
});

/** 팩토리 상품 전부 — 배열 (DB 0091 칸을 읽었는지는 배열의 quoteKinds) */
async function itemsOf(env, companyId, extra = {}) {
  const out = [];
  let cols = ITEM_COLS_Q;
  for (let offset = 0; offset < PART_ITEMS_MAX; offset += PAGE) {
    const page = (c) => selectMany(env, 'part_items', { company_id: `eq.${companyId}`, ...extra, select: c, order: 'category.asc,name.asc,id.asc', limit: String(PAGE), offset: String(offset) });
    let rows;
    if (cols === ITEM_COLS_Q) {
      const got = await withQuoteCols(page);
      rows = got.value || [];
      if (!got.kinds) cols = ITEM_COLS;
    } else rows = (await page(cols)) || [];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  Object.defineProperty(out, 'quoteKinds', { value: cols === ITEM_COLS_Q });
  return out;
}

async function signedPhotos(env, items) {
  const paths = items.map((it) => it.photo_path).filter(Boolean);
  const out = new Map();
  for (let i = 0; i < paths.length; i += SIGN_CHUNK) {
    try {
      (await createSignedUrls(env, PART_PHOTOS_BUCKET, paths.slice(i, i + SIGN_CHUNK))).forEach((url, p) => out.set(p, url));
    } catch {
      /* 사진 주소를 못 만들어도 목록은 준다 */
    }
  }
  return out;
}

/** GET /parts/catalog */
export async function partCatalog(env, { user, query }) {
  const home = await catalogCompanyOf(env, user);
  const { company, canManage, viewing } = await catalogCompanyOf(env, user, { company: text(query && query.company) });
  return db(async () => {
    const companies = home.overseer ? await catalogCompaniesOf(env, home.company) : null;
    const vendors = (await selectMany(env, 'part_vendors', { company_id: `eq.${company.id}`, select: 'id,name,site_url,memo', order: 'created_at.asc', limit: '200' })) || [];
    // 숨긴 상품은 대표 · 실장에게만 보인다 (다시 살릴 수 있게)
    const items = await itemsOf(env, company.id, canManage ? {} : { active: 'eq.true' });
    const photos = await signedPhotos(env, items);
    const counts = new Map();
    items.forEach((it) => counts.set(it.vendor_id, (counts.get(it.vendor_id) || 0) + 1));
    return {
      company: { id: company.id, name: company.name }, can_manage: canManage, viewing,
      ...(companies ? { companies } : {}),
      // 엔진 철물 종류 · 견적에 사용 칸 (DB 0091 적용 뒤에만 true) · 고를 수 있는 종류
      quote_kinds: items.quoteKinds === true, engine_kinds: ENGINE_HW_KINDS,
      vendors: vendors.map((v) => vendorOut(v, counts.get(v.id))),
      items: items.map((it) => itemOut(it, canManage, photos.get(it.photo_path))),
    };
  });
}

/**
 * 플래너 설비 자리 → 분류 글에서 찾는 낱말.
 *   분류(category)는 공급 회사가 붙인 글이라 정해진 값이 없다 — 낱말이 들어 있으면 그 자리의 상품으로 본다.
 */
export const PLANNER_PART_KINDS = Object.freeze({
  sink: Object.freeze(['씽크볼', '싱크볼']),
  faucet: Object.freeze(['수전']),
  hood: Object.freeze(['후드']),
  cooktop: Object.freeze(['쿡탑', '가스레인지', '인덕션', '전기레인지']),
  // 2026-11-21 서랍장 레일 — 레일 종류(RAIL_TYPE_SPEC)가 적힌 것만 (railTypeOf)
  rail: Object.freeze(['레일']),
});

/** 레일 종류를 적는 사양 이름과 값 — 사람이 읽는 글로 (카탈로그 상품 사양 목록에 그대로 보인다) */
export const RAIL_TYPE_SPEC = '레일 종류';
export const RAIL_TYPE_VALUES = Object.freeze({ under: '언더레일', ball: '볼레일' });
/** 상품의 레일 종류 'under' | 'ball' | null */
export function railTypeOf(it) {
  const v = it && isPlainObject(it.specs) ? String(it.specs[RAIL_TYPE_SPEC] || '').trim() : '';
  return Object.keys(RAIL_TYPE_VALUES).find((k) => RAIL_TYPE_VALUES[k] === v) || null;
}
/** 플래너에 한 번에 주는 상품 수 · 찾는 글 길이 */
export const PLANNER_PARTS_MAX = 60;
export const PLANNER_PARTS_Q_MAX = 60;
/**
 * 플래너 설비 목록 차례 (2026-12-09 대표님 「설비 검색시 제품 정렬 가격순 가능하도록」) — 참고가(플래너 줄에 보이는 값) 낮은 순 · 높은 순.
 *   값이 없는 상품은 어느 쪽이든 맨 뒤, 값이 같으면 하던 차례(자기 팩토리 먼저 · 분류 · 이름) 그대로. 자르기(60개) 앞에서 차례를 잡아 전체에서 가격순이다.
 *   모르는 값 · 없음 = 하던 차례.
 */
export const PLANNER_PART_SORTS = Object.freeze(['price_asc', 'price_desc']);
export function sortPlannerParts(items, sort) {
  if (!PLANNER_PART_SORTS.includes(sort)) return items;
  const priceOf = (it) => (it.ref_price === null || it.ref_price === undefined || !Number.isFinite(Number(it.ref_price)) ? null : Number(it.ref_price));
  const dir = sort === 'price_desc' ? -1 : 1;
  return items
    .map((it, i) => ({ it, i, p: priceOf(it) }))
    .sort((a, b) => (a.p === null) - (b.p === null) || (a.p === null ? 0 : (a.p - b.p) * dir) || a.i - b.i)
    .map((x) => x.it);
}

const partOut = (it, canManage, vendor, photo, shared = false) => ({
  id: it.id, vendor: vendor || '', brand: it.brand || '', name: it.name, category: it.category || '', sub_category: it.sub_category || '',
  ref_price: it.ref_price === null || it.ref_price === undefined ? null : Number(it.ref_price), ref_price_on: it.ref_price_on || null,
  buy_price: canManage && it.buy_price !== null && it.buy_price !== undefined ? Number(it.buy_price) : null, buy_price_on: canManage ? it.buy_price_on || null : null,
  options: Array.isArray(it.options) ? it.options : [],
  // 치수는 사람이 확인한 것만 (그림에서 읽은 값은 확인 전에는 도면에 쓰지 않는다)
  width_mm: it.specs_checked === true ? it.width_mm ?? null : null, depth_mm: it.specs_checked === true ? it.depth_mm ?? null : null, height_mm: it.specs_checked === true ? it.height_mm ?? null : null,
  photo_url: photo || null,
  rail_type: railTypeOf(it),
  ...(shared ? { shared: true } : {}),
});

/**
 * 공용 설비 목록 (2026-12-03 대표님 「싱크볼, 수전, 가스레인지 및 인덕션, 후드 목록이 안나옴」 · 질문 창 「공용 설비 목록」 —
 *   모은 설비 상품을 모든 팩토리가 보고, 팩토리가 올린 자기 상품이 맨 위 · 매입가는 각 팩토리 것만).
 *   공용 = 다담 공장 카탈로그 가운데 공개 사이트에서 모은 공급 회사(사이트 주소가 https 인 곳 — 키친가이드 등)의 쓰는 상품.
 *   그 가운데 사이트에서 모은 상품(상품 번호 있음)만 — 거래명세서에서 온 상품(번호 없음 · 매입가뿐)은 사이트 주소가 있는 공급 회사여도 넣지 않는다
 *   (2026-12-03 확인: 무림상사는 사이트 주소가 있지만 상품 66개 모두 명세서에서 왔다).
 *   부르는 사람 팩토리가 다담 공장이면 이미 자기 것이라 빈 목록. 다담 공장을 못 찾으면 공용 없이 (자기 것만).
 * @returns {Promise<{ items: object[], vendors: Map<string,string> }>}
 */
async function sharedPartsOf(env, companyId) {
  let hq = null;
  try {
    hq = await hqCompanyId(env);
  } catch (e) {
    if (!(e instanceof DbError)) throw e;
  }
  if (!hq || hq === companyId) return { items: [], vendors: new Map() };
  const pub = ((await selectMany(env, 'part_vendors', { company_id: `eq.${hq}`, select: 'id,name,site_url', limit: '200' })) || [])
    .filter((v) => UUID_RE.test(String(v.id)) && /^https:\/\/\S/.test(String(v.site_url || '')));
  if (!pub.length) return { items: [], vendors: new Map() };
  // 사이트에서 모은 상품만 (공급 회사 상품 번호가 있다) — 거래명세서에서 온 상품(번호 없음 · 매입가뿐)은 같은 공급 회사여도 뺀다
  const items = (await itemsOf(env, hq, { active: 'eq.true', vendor_id: `in.(${pub.map((v) => v.id).join(',')})` })).filter((it) => text(it.vendor_item_no) !== '');
  return { items, vendors: new Map(pub.map((v) => [v.id, v.name])) };
}

/** GET /planner/parts */
export async function plannerParts(env, { user, query }) {
  const { company, canManage } = await plannerCompanyOf(env, user);
  const q = isPlainObject(query) ? query : {};
  const kind = text(q.kind);
  const words = Object.prototype.hasOwnProperty.call(PLANNER_PART_KINDS, kind) ? PLANNER_PART_KINDS[kind] : null;
  const ids = text(q.ids) ? [...new Set(text(q.ids).split(',').map((s) => s.trim()).filter(Boolean))] : null;
  if (ids) {
    if (ids.length > PLANNER_PARTS_MAX || !ids.every((id) => UUID_RE.test(id))) throw new ValidationError(`상품 id 는 한 번에 ${PLANNER_PARTS_MAX}개까지입니다`, { field: 'ids' });
  } else if (!words) throw new ValidationError('설비 종류(kind)는 sink · faucet · hood · cooktop · rail 가운데 하나입니다', { field: 'kind' });
  const find = nameKey(q.q).slice(0, PLANNER_PARTS_Q_MAX).split(' ').filter(Boolean);
  const head = { company: { id: company.id, name: company.name }, money: !!canManage };
  if (!canHoldCatalog(company)) return { ...head, catalog: false, total: 0, items: [] };
  return db(async () => {
    const own = await itemsOf(env, company.id, { active: 'eq.true' });
    const vendors = new Map(((await selectMany(env, 'part_vendors', { company_id: `eq.${company.id}`, select: 'id,name', limit: '200' })) || []).map((v) => [v.id, v.name]));
    // 공용 설비 목록 — 자기 팩토리 상품 뒤에 (같은 차례 규칙 안에서 자기 것이 먼저)
    const shared = await sharedPartsOf(env, company.id);
    shared.vendors.forEach((name, id) => vendors.set(id, name));
    const sharedIds = new Set(shared.items.map((it) => it.id));
    const all = [...own, ...shared.items];
    const ofKind = (it) => !!words && words.some((w) => nameKey(it.category).includes(nameKey(w))) && (kind !== 'rail' || !!railTypeOf(it));
    let hit;
    if (ids) hit = all.filter((it) => ids.includes(it.id));
    else if (find.length) {
      hit = all.filter((it) => {
        const hay = [it.name, it.brand, it.category, it.sub_category, vendors.get(it.vendor_id)].map(nameKey).join(' ');
        return find.every((w) => hay.includes(w));
      });
      // 그 설비 분류의 상품이 앞에 (차례는 그대로)
      hit = [...hit.filter(ofKind), ...hit.filter((it) => !ofKind(it))];
    } else hit = all.filter(ofKind);
    if (!ids) hit = sortPlannerParts(hit, text(q.sort));
    const page = hit.slice(0, PLANNER_PARTS_MAX);
    const photos = await signedPhotos(env, page);
    return { ...head, catalog: true, total: hit.length, items: page.map((it) => partOut(it, canManage && !sharedIds.has(it.id), vendors.get(it.vendor_id), photos.get(it.photo_path), sharedIds.has(it.id))) };
  });
}

const sameJson = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** POST /parts/import */
export async function importParts(env, { user, body }) {
  const { company } = await catalogCompanyOf(env, user, { manage: true });
  if (!isPlainObject(body) || !isPlainObject(body.vendor)) throw new ValidationError('본문에 공급 회사(vendor)가 있어야 합니다', { field: 'vendor' });
  const vendorName = text(body.vendor.name);
  if (!vendorName || vendorName.length > PART_TEXT_MAX.vendor) throw new ValidationError(`공급 회사 이름은 1 ~ ${PART_TEXT_MAX.vendor}자여야 합니다`, { field: 'vendor.name' });
  const siteUrl = text(body.vendor.site_url);
  if (siteUrl.length > PART_TEXT_MAX.site_url || (siteUrl && !/^https:\/\//.test(siteUrl))) throw new ValidationError('사이트 주소는 https:// 로 시작하고 200자까지입니다', { field: 'vendor.site_url' });
  const seenOn = text(body.seen_on) || kstDay();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(seenOn) || Number.isNaN(Date.parse(seenOn))) throw new ValidationError('본 날(seen_on)은 YYYY-MM-DD 여야 합니다', { field: 'seen_on' });
  if (!Array.isArray(body.items) || !body.items.length || body.items.length > PART_IMPORT_MAX) {
    throw new ValidationError(`상품은 한 번에 1 ~ ${PART_IMPORT_MAX}개씩 보냅니다`, { field: 'items' });
  }
  const items = body.items.map(cleanPartItem);
  const keyOf = (it) => (it.vendor_item_no ? `#${it.vendor_item_no}` : `=${nameKey(it.name)}`);
  const keys = items.map(keyOf);
  if (new Set(keys).size !== keys.length) throw new ValidationError('같은 상품 번호(번호가 없으면 같은 이름)가 두 번 들어 있습니다', { field: 'items' });

  return db(async () => {
    const all = (await selectMany(env, 'part_vendors', { company_id: `eq.${company.id}`, select: 'id,name,site_url', limit: '200' })) || [];
    let vendor = all.find((v) => nameKey(v.name) === nameKey(vendorName)) || null;
    if (!vendor) vendor = await insertOne(env, 'part_vendors', { company_id: company.id, name: vendorName, site_url: siteUrl, created_by: user.id });
    const have = new Map((await itemsOf(env, company.id, { vendor_id: `eq.${vendor.id}` })).map((r) => [keyOf(r), r]));
    const fresh = [];
    const ids = {};
    let updated = 0;
    let same = 0;
    for (const it of items) {
      const cur = have.get(keyOf(it));
      const price = it.ref_price === null ? { ref_price: null, ref_price_on: null } : { ref_price: it.ref_price, ref_price_on: seenOn };
      if (!cur) {
        // 한 번에 넣는 줄은 칸이 모두 같아야 한다 (PostgREST) — 안 보낸 칸은 null 로 채운다
        const blank = { buy_price: null, buy_price_on: null, width_mm: null, depth_mm: null, height_mm: null };
        fresh.push({ company_id: company.id, vendor_id: vendor.id, ...blank, ...it, ...price, specs: it.specs || {}, created_by: user.id });
        continue;
      }
      ids[keyOf(it).slice(1)] = { id: cur.id, has_photo: !!cur.photo_path };
      const patch = {};
      for (const k of ['name', 'category', 'sub_category', 'brand', 'source_url', 'note']) if ((cur[k] || '') !== it[k]) patch[k] = it[k];
      for (const k of ['options', 'addons']) if (!sameJson(cur[k], it[k])) patch[k] = it[k];
      // 값이 달라졌을 때만 본 날을 옮긴다
      const curPrice = cur.ref_price === null || cur.ref_price === undefined ? null : Number(cur.ref_price);
      if (curPrice !== it.ref_price) Object.assign(patch, price);
      // 매입가 — 파일의 날짜가 더 최근일 때만 (손으로 적었거나 더 최근 명세서에서 온 값은 그대로)
      if (it.buy_price !== undefined && (!cur.buy_price_on || String(cur.buy_price_on) < it.buy_price_on)) Object.assign(patch, { buy_price: it.buy_price, buy_price_on: it.buy_price_on });
      // 사람이 확인한 사양 · 치수는 건드리지 않는다
      if (cur.specs_checked !== true) {
        // 레일 종류(손으로 고른 값)는 파일 사양에 없으면 그대로 둔다
        const keep = isPlainObject(cur.specs) && cur.specs[RAIL_TYPE_SPEC] && it.specs && !(RAIL_TYPE_SPEC in it.specs) ? { [RAIL_TYPE_SPEC]: cur.specs[RAIL_TYPE_SPEC] } : {};
        const nextSpecs = it.specs ? { ...it.specs, ...keep } : null;
        if (nextSpecs && !sameJson(cur.specs, nextSpecs)) patch.specs = nextSpecs;
        for (const k of SIZES) if (it[k] !== undefined && cur[k] !== it[k]) patch[k] = it[k];
      }
      if (!Object.keys(patch).length) {
        same += 1;
        continue;
      }
      await updateBy(env, 'part_items', { id: `eq.${cur.id}`, company_id: `eq.${company.id}` }, patch);
      updated += 1;
    }
    const added = fresh.length ? (await insertMany(env, 'part_items', fresh)) || [] : [];
    added.forEach((r) => {
      ids[keyOf(r).slice(1)] = { id: r.id, has_photo: false };
    });
    return { company: { id: company.id, name: company.name }, vendor: { id: vendor.id, name: vendor.name }, added: added.length, updated, same, ids };
  });
}

async function itemOfCompany(env, companyId, id) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) throw new NotFoundError('상품을 찾을 수 없습니다');
  const got = await withQuoteCols((cols) => selectOne(env, 'part_items', { id: `eq.${id}`, company_id: `eq.${companyId}`, select: cols }));
  const it = got.value;
  if (!it) throw new NotFoundError('상품을 찾을 수 없습니다');
  return Object.defineProperty(it, 'quoteKinds', { value: got.kinds });
}

/** POST /parts/items/:id/photo (본문 = 이미지 바이트) */
export async function addPartPhoto(env, { user, params, request }) {
  const { company } = await catalogCompanyOf(env, user, { manage: true });
  const tooBig = () => new TooLargeError(`사진은 ${PART_PHOTO_MAX_BYTES / 1024 / 1024}MB 까지 올립니다`);
  const declared = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(declared) && declared > PART_PHOTO_MAX_BYTES) throw tooBig();
  return db(async () => {
    const it = await itemOfCompany(env, company.id, params.id);
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.byteLength > PART_PHOTO_MAX_BYTES) throw tooBig();
    if (!bytes.byteLength) throw new ValidationError('사진이 비어 있습니다', { code: 'empty' });
    const img = sniffPhoto(bytes);
    if (!img) throw new ValidationError('JPEG · PNG · WEBP 사진만 받습니다', { code: 'bad_type' });
    const path = `${company.id}/${it.id}.${img.ext}`;
    try {
      await uploadObject(env, PART_PHOTOS_BUCKET, path, bytes, img.mime, { upsert: true });
    } catch (e) {
      if (/bucket|not found|404/i.test(String((e && e.message) || ''))) throw dbPending();
      throw e;
    }
    if (it.photo_path !== path) await updateBy(env, 'part_items', { id: `eq.${it.id}`, company_id: `eq.${company.id}` }, { photo_path: path });
    return { id: it.id, has_photo: true };
  });
}

/** PATCH /parts/items/:id */
export async function patchPartItem(env, { user, params, body }) {
  const { company, canManage } = await catalogCompanyOf(env, user, { manage: true });
  if (!isPlainObject(body)) throw new ValidationError('본문은 객체여야 합니다');
  const patch = {};
  if ('buy_price' in body) {
    if (body.buy_price === null || body.buy_price === '') Object.assign(patch, { buy_price: null, buy_price_on: null });
    else {
      const p = moneyOf(body.buy_price);
      if (!Number.isInteger(p) || p < 0 || p > PART_PRICE_MAX) throw new ValidationError(`매입가는 0 ~ ${PART_PRICE_MAX} 사이 정수(원)여야 합니다`, { field: 'buy_price' });
      Object.assign(patch, { buy_price: p, buy_price_on: kstDay() });
    }
  }
  if ('active' in body) {
    if (typeof body.active !== 'boolean') throw new ValidationError('쓰는지(active)는 참 · 거짓이어야 합니다', { field: 'active' });
    patch.active = body.active;
  }
  const railType = 'rail_type' in body ? body.rail_type : undefined;
  if (railType !== undefined && railType !== null && !Object.prototype.hasOwnProperty.call(RAIL_TYPE_VALUES, railType)) {
    throw new ValidationError('레일 종류(rail_type)는 under · ball · null 가운데 하나입니다', { field: 'rail_type' });
  }
  const kind = 'engine_kind' in body ? (body.engine_kind === '' ? null : body.engine_kind) : undefined;
  if (kind !== undefined && kind !== null && !ENGINE_HW_KINDS.includes(kind)) {
    throw new ValidationError(`엔진 철물 종류(engine_kind)는 ${ENGINE_HW_KINDS.join(' · ')} 가운데 하나이거나 null 입니다`, { field: 'engine_kind' });
  }
  const useInQuote = 'quote_default' in body ? body.quote_default : undefined;
  if (useInQuote !== undefined && typeof useInQuote !== 'boolean') throw new ValidationError('견적에 사용(quote_default)은 참 · 거짓이어야 합니다', { field: 'quote_default' });
  const quoteCols = kind !== undefined || useInQuote !== undefined;
  if (!Object.keys(patch).length && railType === undefined && !quoteCols) throw new ValidationError('고칠 값이 없습니다 (buy_price · active · rail_type · engine_kind · quote_default)');
  return db(async () => {
    const it = await itemOfCompany(env, company.id, params.id);
    let cleared = [];
    if (quoteCols || (it.quoteKinds && patch.active === false && it.quote_default === true)) {
      if (!it.quoteKinds) throw dbPendingQuote();
      const nextKind = kind !== undefined ? kind : it.engine_kind || null;
      let nextUse = useInQuote !== undefined ? useInQuote : it.quote_default === true;
      // 분류가 없거나 숨긴 상품은 견적에 쓰지 않는다
      const hidden = patch.active !== undefined ? patch.active === false : it.active === false;
      if (!nextKind || hidden) {
        if (useInQuote === true) throw new ValidationError(nextKind ? '숨긴 상품은 견적에 쓸 수 없습니다' : '견적에 쓰려면 엔진 철물 종류를 먼저 고릅니다', { field: 'quote_default' });
        nextUse = false;
      }
      if (kind !== undefined) patch.engine_kind = nextKind;
      if (nextUse !== (it.quote_default === true)) patch.quote_default = nextUse;
      // 팩토리 · 분류마다 하나 — 같은 분류의 다른 「견적에 사용」을 먼저 끈다 (DB 부분 유니크 색인이 둘을 막는다)
      if (nextUse && (patch.quote_default === true || patch.engine_kind !== undefined)) {
        const off = await updateBy(env, 'part_items', { company_id: `eq.${company.id}`, engine_kind: `eq.${nextKind}`, quote_default: 'eq.true', id: `neq.${it.id}` }, { quote_default: false });
        cleared = (Array.isArray(off) ? off : []).map((r) => r && r.id).filter(Boolean);
      }
    }
    if (railType !== undefined) {
      const specs = { ...(isPlainObject(it.specs) ? it.specs : {}) };
      if (railType === null) delete specs[RAIL_TYPE_SPEC];
      else specs[RAIL_TYPE_SPEC] = RAIL_TYPE_VALUES[railType];
      patch.specs = specs;
    }
    const rows = Object.keys(patch).length ? await updateBy(env, 'part_items', { id: `eq.${it.id}`, company_id: `eq.${company.id}` }, patch) : null;
    const next = { ...it, ...((rows && rows[0]) || patch) };
    const photo = next.photo_path ? (await signedPhotos(env, [next])).get(next.photo_path) : null;
    return { item: itemOut(next, canManage, photo), cleared };
  });
}

// ── 거래명세표(회계장부)에서 가져오기 ─────────────────────────────

/** 상호 다듬기 — DB 함수 ledger_name_key 와 같다 (소문자 · 주식회사 · (주) · ㈜ 빼기 · 글자와 숫자만) */
export const ledgerNameKey = (s) => String(s == null ? '' : s).toLowerCase().replace(/주식회사|\(주\)|㈜/g, '').replace(/[^0-9a-z가-힣]/g, '');

/** 읽은 결과 한 장 → 파는 곳 열쇠 (상호가 있으면 상호, 없으면 사업자번호) */
export function ledgerSupplierOf(result) {
  const r = isPlainObject(result) ? result : {};
  const name = text(r.supplier_name);
  const biz = String(r.supplier_biz_no == null ? '' : r.supplier_biz_no).replace(/\D/g, '');
  const nk = ledgerNameKey(name);
  if (nk) return { key: `n:${nk}`, name, biz_no: /^\d{10}$/.test(biz) ? biz : '' };
  if (/^\d{10}$/.test(biz)) return { key: `b:${biz}`, name: '', biz_no: biz };
  return null;
}

/** 팩토리 장부의 읽음들 → 파는 곳마다 { key, name, biz_no, docs(Set), items(Map 이름 열쇠 → { name, unit_price, on }) } — 품목마다 가장 최근 것 */
async function ledgerSuppliers(env, companyId) {
  const rejected = new Set(((await selectMany(env, 'ledger_documents', { company_id: `eq.${companyId}`, review_status: 'eq.rejected', select: 'id', limit: String(PART_LEDGER_SCAN_MAX) })) || []).map((d) => d.id));
  const latest = new Map();
  for (let offset = 0; offset < PART_LEDGER_SCAN_MAX; offset += PAGE) {
    const rows = (await selectMany(env, 'ledger_extractions', {
      company_id: `eq.${companyId}`, status: 'eq.done', select: 'document_id,attempt,result,checks,finished_at', order: 'finished_at.desc', limit: String(PAGE), offset: String(offset),
    })) || [];
    for (const x of rows) {
      const cur = latest.get(x.document_id);
      if (!cur || Number(x.attempt) > Number(cur.attempt)) latest.set(x.document_id, x);
    }
    if (rows.length < PAGE) break;
  }
  const out = new Map();
  for (const x of latest.values()) {
    if (rejected.has(x.document_id)) continue;
    // 품목 합 검사가 맞은 읽음만 (ledger_doc_items 와 같다)
    if (!isPlainObject(x.checks) || x.checks.items !== 'ok') continue;
    const res = isPlainObject(x.result) ? x.result : {};
    const sup = ledgerSupplierOf(res);
    const lines = Array.isArray(res.items) ? res.items : [];
    if (!sup || !lines.length) continue;
    const day = /^\d{4}-\d{2}-\d{2}$/.test(String(res.issue_date || '')) ? res.issue_date : x.finished_at ? kstDay(Date.parse(x.finished_at)) : null;
    if (!day) continue;
    let s = out.get(sup.key);
    if (!s) out.set(sup.key, (s = { key: sup.key, name: sup.name, biz_no: sup.biz_no, docs: new Set(), items: new Map() }));
    if (!s.name && sup.name) s.name = sup.name;
    if (!s.biz_no && sup.biz_no) s.biz_no = sup.biz_no;
    for (const line of lines) {
      const name = text(line && line.name).slice(0, PART_TEXT_MAX.name);
      const price = line && typeof line.unit_price === 'number' ? line.unit_price : NaN;
      if (!name || !Number.isInteger(price) || price < 0 || price > PART_PRICE_MAX) continue;
      s.docs.add(x.document_id);
      const k = nameKey(name);
      const cur = s.items.get(k);
      if (!cur || day > cur.on) s.items.set(k, { name, unit_price: price, on: day });
    }
  }
  for (const [k, s] of out) if (!s.items.size) out.delete(k);
  return out;
}

/** GET /parts/ledger-suppliers */
export async function partLedgerSuppliers(env, { user }) {
  const { company } = await catalogCompanyOf(env, user, { manage: true });
  return db(async () => {
    const list = [...(await ledgerSuppliers(env, company.id)).values()]
      .map((s) => ({ key: s.key, name: s.name || s.biz_no, biz_no: s.biz_no, docs: s.docs.size, items: s.items.size }))
      .sort((a, b) => b.items - a.items || a.name.localeCompare(b.name, 'ko'));
    return { company: { id: company.id, name: company.name }, suppliers: list.slice(0, PART_LEDGER_SUPPLIERS_MAX) };
  });
}

/** POST /parts/from-ledger */
export async function importPartsFromLedger(env, { user, body }) {
  const { company } = await catalogCompanyOf(env, user, { manage: true });
  if (!isPlainObject(body) || typeof body.supplier_key !== 'string' || !/^[nb]:.{1,200}$/.test(body.supplier_key)) throw new ValidationError('파는 곳(supplier_key)을 골라 주세요', { field: 'supplier_key' });
  const wantName = text(body.vendor_name);
  if (wantName.length > PART_TEXT_MAX.vendor) throw new ValidationError(`공급 회사 이름은 ${PART_TEXT_MAX.vendor}자까지입니다`, { field: 'vendor_name' });
  return db(async () => {
    const sup = (await ledgerSuppliers(env, company.id)).get(body.supplier_key);
    if (!sup) throw new NotFoundError('장부에서 그 파는 곳의 품목을 찾지 못했습니다');
    const vendorName = (wantName || sup.name || sup.biz_no).slice(0, PART_TEXT_MAX.vendor);
    const all = (await selectMany(env, 'part_vendors', { company_id: `eq.${company.id}`, select: 'id,name,site_url', limit: '200' })) || [];
    let vendor = all.find((v) => nameKey(v.name) === nameKey(vendorName)) || null;
    if (!vendor) vendor = await insertOne(env, 'part_vendors', { company_id: company.id, name: vendorName, memo: '거래명세표에서 가져옴', created_by: user.id });
    // 번호 없는 상품끼리만 이름으로 맞춘다 (사이트에서 모은 상품은 번호가 있다)
    const have = new Map((await itemsOf(env, company.id, { vendor_id: `eq.${vendor.id}` })).filter((r) => !r.vendor_item_no).map((r) => [nameKey(r.name), r]));
    const fresh = [];
    let updated = 0;
    let same = 0;
    let left = 0;
    for (const [k, it] of sup.items) {
      const cur = have.get(k);
      if (!cur) {
        fresh.push({ company_id: company.id, vendor_id: vendor.id, name: it.name, buy_price: it.unit_price, buy_price_on: it.on, created_by: user.id });
        continue;
      }
      const curPrice = cur.buy_price === null || cur.buy_price === undefined ? null : Number(cur.buy_price);
      // 이미 더 최근 값이 적혀 있으면(손으로 적은 값 포함) 그대로 둔다
      if (curPrice !== null && cur.buy_price_on && cur.buy_price_on >= it.on) {
        same += 1;
        continue;
      }
      if (updated >= PART_LEDGER_UPDATE_MAX) {
        left += 1;
        continue;
      }
      await updateBy(env, 'part_items', { id: `eq.${cur.id}`, company_id: `eq.${company.id}` }, { buy_price: it.unit_price, buy_price_on: it.on });
      updated += 1;
    }
    const added = fresh.length ? (await insertMany(env, 'part_items', fresh)) || [] : [];
    return { company: { id: company.id, name: company.name }, vendor: { id: vendor.id, name: vendor.name }, added: added.length, updated, same, left, docs: sup.docs.size };
  });
}
