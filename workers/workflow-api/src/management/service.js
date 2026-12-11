/**
 * 경영 대시보드 — DB 를 읽어 summary.js 에 넘긴다.
 *
 * **관리자만** 본다. 수주는 설계 주인 기준이 아니라 회사 전체다 (작업 지시 보고 보관함과
 * 같은 방식). 상담은 고객이 남긴 것이라 건수만 읽는다 — 이름 · 연락처는 싣지 않는다.
 *
 * 본사 대시보드다 — 수주 · 상담 · 연출컷 · 설계 · 작업 기록(production_worklogs) · 거래처 · 공급처 ·
 * 외주 발주 보관함(work_reports)은 company_id 로, 수주 · 설계에 붙은 표
 * (원가 · 수금 · 재작업 · 설치 후 문항 · 확인서 · 일정)는 PostgREST 내장 조인(!inner)으로 본사 것만 읽는다.
 * 상담은 업체 하나로 거르지 않는다 — 상담 수는 **고객 신청 전체 + 다담 공장이 직접 적은 상담**이다
 *   (2026-12-10 대표님 결정 r4 · 2026-12-11 q1. 전에는 다담 공장 줄만 셌다).
 *   고객의 신청은 다담 본사(platform) 줄로 들어오고(DB 0017), 배정하면 받는 업체 줄에 사본(origin_consultation_id)이 생긴다.
 *   그래서 원본(origin_consultation_id 가 빈 줄)만 센다 — 배정 전 · 협력 팩토리로 간 것 · 업체 제공 동의가 없는 것이 모두 한 번씩 들어가고,
 *   배정 사본은 두 번 세지 않는다. 업체가 직접 적은 상담(전화 · 방문 · 소개, consult-direct.js — intake 칸이 찬 줄, DB 0103)은
 *   다담 공장(hq) 것만 넣고 협력 팩토리 것은 뺀다 (q1): intake 가 비었거나(고객 신청) 업체가 다담 공장인 줄.
 *   「연출컷 만든 사람 가운데 상담 신청」의 신청자(회원 id)도 같은 줄에서 본다 (본사 줄에 회원 id 가 있다 — #2070).
 * 업체 칸이 없는 표(현금 잔액 · 과거 매출 · 분기 목표)는 그대로 읽는다. 원가 설정은 본사 줄(company_settings)을 읽는다.
 */
import { selectMany, hqCompanyId, ForbiddenError } from '../supabase.js';
import { isAdmin } from '../reports/admin.js';
import { hqSettings, kstDate } from '../production/service.js';
import { buildManagementSummary, prevMonthOf, QUALITY_WINDOW_DAYS, PARTNER_WINDOW_DAYS, monthsOfQuarter } from './summary.js';
import { quarterOf } from '../okrs.js';
import { selectOrders } from '../orders.js';

const MONTH_RE = /^\d{4}-\d{2}$/;
/** 처리능력 실측 창 — 그 달 끝에서 거꾸로 90일 (근무일 20일이 넉넉히 들어가게) */
export const PACE_WINDOW_DAYS = 90;

function monthLastDay(m) {
  const [y, mm] = m.split('-').map(Number);
  return new Date(Date.UTC(y, mm, 0)).toISOString().slice(0, 10);
}

/** 그 달 마지막 날에서 days 일 전 (그날 포함해 days 일) */
export function windowStart(m, days) {
  const end = Date.parse(`${monthLastDay(m)}T00:00:00Z`);
  return new Date(end - (days - 1) * 86400000).toISOString().slice(0, 10);
}

/** 주문 기준으로 읽은 기록과 달 기준으로 읽은 기록이 겹치면 한 번만 (기록 id 로) */
export function mergeLogs(a, b) {
  const seen = new Set();
  const out = [];
  for (const w of [...a, ...b]) {
    if (w.id && seen.has(w.id)) continue;
    if (w.id) seen.add(w.id);
    out.push(w);
  }
  return out;
}

/** 수주에 붙은 표(order_id)를 본사 수주 것만 — orders!inner 로 걸러 읽는다 */
export function hqByOrder(query, hq) {
  return { ...query, select: `${query.select},orders!inner(company_id)`, 'orders.company_id': `eq.${hq}` };
}

/** 설계에 붙은 표(design_id)를 본사 설계 것만 — designs!inner 로 걸러 읽는다 */
export function hqByDesign(query, hq) {
  return { ...query, select: `${query.select},designs!inner(company_id)`, 'designs.company_id': `eq.${hq}` };
}

/**
 * 경영 숫자에 쓰는 설정 — 본사 원가 설정 (누가 열어도 같다).
 * source: 'hq' (본사 설정) · 'default' (본사 설정 줄이 없어 기본값)
 */
export async function businessSettings(env) {
  const { settings, missing } = await hqSettings(env);
  return { ...settings, source: missing ? 'default' : 'hq' };
}

export async function getManagementSummary(env, { user, month }) {
  if (!(await isAdmin(env, user))) throw new ForbiddenError('경영 대시보드는 관리자만 볼 수 있습니다');
  const m = MONTH_RE.test(String(month || '')) ? month : kstDate().slice(0, 7);
  // 지난 달(비교) 또는 분기 첫 달(분기 목표 누계) 중 이른 쪽부터 읽는다
  const firstOfQuarter = monthsOfQuarter(quarterOf(m))[0];
  const since = `${[prevMonthOf(m), firstOfQuarter].sort()[0]}-01T00:00:00+09:00`;
  const hq = await hqCompanyId(env);
  const HQ = `eq.${hq}`;

  const [orders, documents, consultations, generations, designs, settings] = await Promise.all([
    // 구분(price_tier) 칸까지 — 칸이 아직 없으면 빼고 읽는다
    selectOrders(env, {
      select: 'id,order_no,design_id,snapshot_id,customer_name,contract_amount,vat_included,status,ordered_at',
      company_id: HQ,
      ordered_at: `gte.${since}`,
      order: 'ordered_at.desc',
      limit: '1000',
    }),
    // 코호트는 설계에 확인서가 '처음' 나간 달로 묶는다 — 그래서 기간을 자르지 않고 읽는다
    selectMany(env, 'design_documents', hqByDesign({
      // 수정 요청 사유 코드만 꺼낸다 (메모 · 서명은 읽지 않는다)
      select: 'design_id,doc_type,status,decision,created_at,first_viewed_at,decided_at,reasons:render_payload->decision_reasons',
      doc_type: 'eq.customer_confirmation',
      order: 'created_at.asc',
      limit: '5000',
    }, hq)),
    // 상담은 건수와 '누가' 만 — 이름 · 연락처는 읽지 않는다. 원본 줄만 (배정 사본 빼고 — 결정 r4),
    //   그 가운데 고객 신청(intake 빈 줄) + 다담 공장이 직접 적은 상담 — 협력 팩토리가 직접 적은 상담은 뺀다 (q1).
    //   못 읽으면 null → 상담 수 · 「연출컷 만든 사람 가운데 상담 신청」은 비운다
    selectMany(env, 'consultations', { select: 'created_at,user_id', origin_consultation_id: 'is.null', or: `(intake.is.null,company_id.eq.${hq})`, created_at: `gte.${since}`, limit: '5000' }).catch(() => null),
    // 연출컷도 상태 · 사람 · 시각만 — 이미지 · 입력은 읽지 않는다.
    //   퓨전 관문 행(options.gate, generate-api fusion-gate.js — 본사 계정이 품질 검증으로 한 회차에 100건씩 만든다)은 뺀다:
    //   고객이 만든 것이 아니라, 섞이면 연출컷 수 · 실패율이 부풀고 상담 전환율이 떨어져 보인다 (2026-12-02)
    selectMany(env, 'generations', { select: 'id,user_id,status,created_at', company_id: HQ, 'options->>gate': 'is.null', created_at: `gte.${since}`, limit: '5000' }).catch(() => null),
    // 연출컷에서 시작한 설계 — 연출컷보다 늦게 생기므로 같은 기간으로 충분하다
    selectMany(env, 'designs', { select: 'id,generation_id', company_id: HQ, generation_id: 'not.is.null', created_at: `gte.${since}`, limit: '5000' }).catch(() => []),
    businessSettings(env),
  ]);

  const list = orders || [];
  let snaps = [], costs = [], worklogs = [];
  if (list.length) {
    const ids = [...new Set(list.map((o) => o.snapshot_id).filter(Boolean))];
    const orderIds = list.map((o) => o.id).join(',');
    [snaps, costs, worklogs] = await Promise.all([
      ids.length ? selectMany(env, 'design_snapshots', { id: `in.(${ids.join(',')})`, select: 'id,quote_payload', limit: '1000' }) : [],
      // 실적 원가 · 작업 실측은 그 수주에 붙은 것 — 언제 적었든 수주 기준으로 본다
      selectMany(env, 'order_costs', { order_id: `in.(${orderIds})`, select: 'order_id,category,amount', limit: '5000' }).catch(() => []),
      selectMany(env, 'production_worklogs', { order_id: `in.(${orderIds})`, company_id: HQ, select: 'id,order_id,role,minutes,work_date', limit: '5000' }).catch(() => []),
    ]);
  }
  // 부하의 '이달 실제로 한 일' 은 주문과 상관없이 그 달 본사 기록 전부다
  const monthLogs = (await selectMany(env, 'production_worklogs', {
    select: 'id,order_id,role,minutes,work_date',
    company_id: HQ,
    and: `(work_date.gte.${m}-01,work_date.lte.${monthLastDay(m)})`,
    limit: '5000',
  }).catch(() => [])) || [];
  // 처리능력 실측 — 수량 · 분이 있는 본사 기록만 쓴다 (표준시간 보정과 같은 재료)
  const paceLogs = (await selectMany(env, 'production_worklogs', {
    select: 'role,units,minutes,work_date',
    company_id: HQ,
    and: `(work_date.gte.${windowStart(m, PACE_WINDOW_DAYS)},work_date.lte.${monthLastDay(m)})`,
    limit: '10000',
  }).catch(() => [])) || [];
  // 재작업 · A/S (반년 창) — 표가 아직 없으면(2단계 SQL 전) null
  const reworks = await selectMany(env, 'rework_logs', hqByOrder({
    select: 'order_id,kind,cause,occurred_on,minutes,cost',
    and: `(occurred_on.gte.${windowStart(m, QUALITY_WINDOW_DAYS + 31)},occurred_on.lte.${monthLastDay(m)})`,
    limit: '5000',
  }, hq)).catch(() => null);
  const installed = (await selectMany(env, 'orders', {
    select: 'id,status,delivered_at,completed_at',
    company_id: HQ,
    status: 'in.(delivered,completed)',
    order: 'ordered_at.desc',
    limit: '2000',
  }).catch(() => [])) || [];
  // 설치 후 한 문항 (반년 창, 링크를 만든 날 또는 답한 날 기준) — 점수 · 날짜만 읽는다, 한 줄 메모는 읽지 않는다
  const fbFrom = windowStart(m, QUALITY_WINDOW_DAYS + 31);
  const feedback = await selectMany(env, 'install_feedback', hqByOrder({
    select: 'score,created_at,answered_at',
    or: `(created_at.gte.${fbFrom},answered_at.gte.${fbFrom})`,
    limit: '5000',
  }, hq)).catch(() => null);
  // 거래처 · 공급처 (한 해 창) — 본사 목록. 표 · 칸이 아직 없으면 null
  const yearFrom = windowStart(m, PARTNER_WINDOW_DAYS + 31);
  const counterparties = await selectMany(env, 'counterparties', { select: 'id,kind,name,category,active', company_id: HQ, limit: '2000' }).catch(() => null);
  let partnerOrders = null, supplierCosts = [], outsource = [];
  if (counterparties) {
    [partnerOrders, supplierCosts, outsource] = await Promise.all([
      selectMany(env, 'orders', {
        select: 'id,partner_id,price_tier,contract_amount,vat_included,snapshot_id,status,ordered_at',
        company_id: HQ,
        or: '(partner_id.not.is.null,price_tier.eq.partner)',
        ordered_at: `gte.${yearFrom}T00:00:00+09:00`,
        limit: '5000',
      }).catch(() => null),
      selectMany(env, 'order_costs', hqByOrder({
        select: 'counterparty_id,amount,spent_on,created_at',
        counterparty_id: 'not.is.null',
        created_at: `gte.${windowStart(m, PARTNER_WINDOW_DAYS + 400)}T00:00:00+09:00`,
        limit: '10000',
      }, hq)).catch(() => []),
      // 외주 · 상판 발주 (공급처 성적표) — 본사 발주만
      selectMany(env, 'work_reports', {
        select: 'status,period_start,period_end,metrics',
        company_id: HQ,
        kind: 'in.(outsource_order,countertop_order)',
        period_start: `gte.${yearFrom}`,
        limit: '5000',
      }).catch(() => []),
    ]);
    // 거래처 수주 중 이달 묶음에 없던 스냅샷도 읽는다 (공헌이익)
    const need = [...new Set((partnerOrders || []).map((o) => o.snapshot_id).filter((id) => id && !snaps.some((s) => s.id === id)))];
    if (need.length) {
      const more = (await selectMany(env, 'design_snapshots', { id: `in.(${need.join(',')})`, select: 'id,quote_payload', limit: '5000' }).catch(() => [])) || [];
      snaps = snaps.concat(more);
    }
  }
  // 현금 (오늘부터 13주) — 수금 · 잔액 표가 아직 없으면 null
  const [balances, payments] = await Promise.all([
    selectMany(env, 'cash_balances', { select: 'as_of,amount,created_at', order: 'as_of.desc,created_at.desc', limit: '20' }).catch(() => null),
    selectMany(env, 'order_payments', hqByOrder({ select: 'order_id,stage,amount,due_on,paid_on', limit: '10000' }, hq)).catch(() => null),
  ]);
  let dueCosts = [], cashOrders = [], installs = new Map();
  if (payments) {
    [dueCosts, cashOrders] = await Promise.all([
      selectMany(env, 'order_costs', hqByOrder({ select: 'amount,vat_amount,due_on,spent_on', spent_on: 'is.null', due_on: 'not.is.null', limit: '5000' }, hq)).catch(() => []),
      selectMany(env, 'orders', {
        select: 'id,order_no,customer_name,design_id,contract_amount,received_amount,status,delivered_at,completed_at',
        company_id: HQ,
        status: 'in.(confirmed,in_production,delivered,completed)',
        limit: '3000',
      }).catch(() => []),
    ]);
    // 일정 없는 수주는 설치일에 남은 돈이 들어온다고 본다
    const scheduled = new Set(payments.map((p) => p.order_id));
    const designs = [...new Set((cashOrders || []).filter((o) => !scheduled.has(o.id) && !o.delivered_at && !o.completed_at).map((o) => o.design_id).filter(Boolean))];
    if (designs.length) {
      const rows = (await selectMany(env, 'design_schedules', {
        select: 'design_id,scheduled_at,status',
        type: 'eq.installation',
        design_id: `in.(${designs.join(',')})`,
        status: 'neq.cancelled',
        order: 'scheduled_at.asc',
        limit: '5000',
      }).catch(() => [])) || [];
      for (const r of rows) if (!installs.has(r.design_id)) installs.set(r.design_id, kstDate(r.scheduled_at));
    }
  }
  // 리드타임 · 납기 (반년 창) — planned_at · completed_at 칸이 아직 없으면(3단계 SQL 전) null
  const leadFrom = windowStart(m, QUALITY_WINDOW_DAYS + 120);
  const [schedules, leadOrders] = await Promise.all([
    selectMany(env, 'design_schedules', hqByDesign({
      select: 'design_id,type,status,scheduled_at,planned_at,completed_at',
      type: 'in.(measurement,manufacturing_start,manufacturing_end,installation)',
      scheduled_at: `gte.${leadFrom}T00:00:00+09:00`,
      limit: '10000',
    }, hq)).catch(() => null),
    selectMany(env, 'orders', { select: 'design_id,ordered_at,status', company_id: HQ, ordered_at: `gte.${leadFrom}T00:00:00+09:00`, limit: '5000' }).catch(() => []),
  ]);
  // 원판 사용량 — 재단이 끝난(납품 · 완료) 수주의 견적 장수 대 재단 실측 장수
  const doneOrders = ((await selectMany(env, 'orders', {
    select: 'id,order_no,customer_name,snapshot_id,status,delivered_at,completed_at',
    company_id: HQ,
    status: 'in.(delivered,completed)',
    order: 'ordered_at.desc',
    limit: '1000',
  }).catch(() => [])) || []).filter((o) => {
    const d = o.completed_at || o.delivered_at;
    return d && kstDate(d) >= windowStart(m, QUALITY_WINDOW_DAYS + 31);
  });
  let cutLogs = [];
  if (doneOrders.length) {
    const ids = doneOrders.map((o) => o.id);
    const need = [...new Set(doneOrders.map((o) => o.snapshot_id).filter((id) => id && !snaps.some((s) => s.id === id)))];
    const [logs, more] = await Promise.all([
      selectMany(env, 'production_worklogs', { select: 'order_id,role,units', role: 'eq.cutter', order_id: `in.(${ids.join(',')})`, company_id: HQ, limit: '10000' }).catch(() => []),
      need.length ? selectMany(env, 'design_snapshots', { id: `in.(${need.join(',')})`, select: 'id,quote_payload', limit: '1000' }).catch(() => []) : [],
    ]);
    cutLogs = logs || [];
    snaps = snaps.concat(more || []);
  }
  // 계절 지수 · 예측 — 과거 월 매출(표가 없으면 null) + 시스템 수주 3년치
  const threeYears = new Date(Date.now() - 3 * 365 * 86400000).toISOString().slice(0, 10);
  const [history, sysOrders] = await Promise.all([
    selectMany(env, 'sales_history', { select: 'month,revenue,orders', order: 'month.asc', limit: '240' }).catch(() => null),
    selectMany(env, 'orders', { select: 'contract_amount,vat_included,status,ordered_at', company_id: HQ, ordered_at: `gte.${threeYears}`, limit: '10000' }).catch(() => []),
  ]);
  // 분기 목표 — 표가 아직 없으면 null
  const okrs = await selectMany(env, 'okrs', { quarter: `eq.${quarterOf(m)}`, select: 'id,objective,metric,target,direction,manual_value,sort', order: 'sort.asc', limit: '20' }).catch(() => null);
  return buildManagementSummary({
    orders: list,
    snapshotsById: new Map(snaps.map((s) => [s.id, s])),
    documents: documents || [],
    consultations,
    generations,
    designs: designs || [],
    costs: costs || [],
    worklogs: mergeLogs(worklogs || [], monthLogs),
    paceLogs,
    reworks,
    installed,
    feedback,
    counterparties,
    partnerOrders,
    supplierCosts: supplierCosts || [],
    outsource: outsource || [],
    balances,
    payments,
    dueCosts: dueCosts || [],
    cashOrders: cashOrders || [],
    installs,
    schedules,
    leadOrders: leadOrders || [],
    doneOrders,
    cutLogs,
    history,
    sysOrders: sysOrders || [],
    okrs,
    today: kstDate(),
    settings,
    month: m,
  });
}
