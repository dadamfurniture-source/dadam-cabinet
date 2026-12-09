/**
 * 다담 본사 상담 분배 — 관리자(is_admin) 화면의 서버.
 *
 *   GET  /admin/consult-inbox?state=pending|assigned|all   본사 상담 목록 + 지금 배정 · 거쳐 간 업체
 *   GET  /admin/consultations/:id/candidates               1~3순위(점수 내역) + 걸러진 업체와 이유
 *   POST /admin/consultations/:id/assign { company_id }    거르기 다시 확인 → 업체 사본 → 배정 기록 → 앱 알림
 *   GET  /admin/consultations/:id/image?kind=render|room   본사 상담의 연출컷 첫 장 · 고객 현장 사진 (2026-11-23)
 *                                                          — 그림 그대로, 버킷 경로 · 서명 주소는 내보내지 않는다
 *   GET  /admin/companies?pool=1                           업체 목록 (등급 · 서류 · 상담 설정 여부)
 *   GET  /admin/companies/:id/evaluation                   평가표 + 항목 목록 + 이력
 *   PUT  /admin/companies/:id/evaluation                   평가표 저장 (목록 밖 키는 422) — 등급은 평가표 점수로 매김
 *
 * 배정 (assignConsultation)
 *   1) 본사 상담이고 대기(pending)여야 한다. 기다리는 배정이 있으면 409 open_assignment.
 *      업체 제공 동의(third_party_agreed_at)가 없으면 422 no_consent — 본사가 직접 상담한다
 *      (목록 · 후보 응답의 consent: false).
 *   2) 순위를 다시 계산해 그 업체가 거르기를 통과하는지 본다 — 아니면 422 not_eligible (details.reasons).
 *   3) 본사 상담을 pending → assigned 로 (읽은 그대로일 때만 — 동시에 두 배정이 나가지 않게).
 *   4) 업체 company_id 로 상담 사본을 넣는다 (origin_consultation_id = 본사 상담). 넘기는 칸은 동의 문구의 항목
 *      (COPY_FIELDS + 품목)뿐 — 공간 · 치수 · 예산 · 스타일, 관리자 메모 · 담당자 · 본사 내부 칸 · 동의 기록 · 회원 id 는
 *      넘기지 않는다. 품목은 고객 품목 키로 채운다.
 *      연출컷은 사본에 잇지 않는다 (표 권한이 생기지 않게) — 업체 화면이 원래 연출컷의 짧은 서명 주소를 받는다.
 *   5) 배정 기록(consult_assignments)에 순위 · 총점 · 점수 내역을 남긴다.
 *   6) 응답 뒤에 그 업체 대표 · 실장에게 앱 알림 consult_assigned (품목 · 시/군/구만).
 *   중간에 실패하면 사본을 지우고 본사 상담을 대기로 되돌린다.
 */

import {
  ConflictError,
  DbError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  insertOne,
  restDelete,
  selectMany,
  selectOne,
  updateBy,
  upsertOne,
  platformCompanyId,
} from '../supabase.js';
import { isAdmin } from '../reports/admin.js';
import { IMAGE_KINDS, imageKindOf, readStorageImage, renderRef, roomRef } from './consult-images.js';
import { FURNITURE_LABELS } from '../consult-notify.js';
import { isMissingRelation } from '../work-order-data.js';
import { buildMessage } from '../push/messages.js';
import { notifyRoles } from '../push/outbox.js';
import {
  RULES_VERSION,
  TOP_N,
  ASSIGNMENT_TTL_HOURS,
  REQUIRE_MONTHLY_LIMIT,
  TRIED_STATES,
} from './rules.js';
import {
  customerItems,
  rankCandidates,
  candidateView,
  isPoolCompany,
  companyMetrics,
  kstToday,
} from './score.js';
import {
  loadCompanies,
  loadSettings,
  loadEvaluations,
  loadRankingContext,
  loadStats,
  EVALUATION_COLUMNS,
  COMPANY_COLUMNS,
} from './data.js';
import { evaluationCatalog, emptyEvaluation, parseEvaluation, docsOk } from './catalog.js';
import { evaluationScore } from './grade.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v);
const has = (obj, k) => Object.prototype.hasOwnProperty.call(obj, k);

/** 목록 상태 — 쿼리 값 → 상담 status (null 은 거르지 않음) */
export const INBOX_STATES = Object.freeze({ pending: 'pending', assigned: 'assigned', all: null });
export const INBOX_LIMIT = 200;

/**
 * 업체 사본에 넘기는 칸 (본사 상담 그대로) — 업체 제공 동의 문구의 항목만.
 * 품목(furniture_categories) · 제목 · 회사 · 상태 · 원래 상담은 따로 정한다. 연출컷은 업체 화면이 서명 주소로 받는다.
 */
export const COPY_FIELDS = Object.freeze([
  'name',
  'phone',
  'email',
  'sido',
  'gugun',
  'preferred_date',
  'preferred_time',
  'wanted_done_date',
  'description',
  'door_finish',
  'demolition_needed',
  'wanted_price_tier',
  'request_detail_design',
  'quote',
]);

/**
 * 시공 주소(consultations.address, DB 0101)를 업체에 넘기는 동의 문구 판 — 「제공하는 내용」에 시공 주소를 적은 판.
 * 2026-12-08 대표님 F28 문구 검수 「올려도 됨」 — 연출컷 신청서 v4 → v5 · 일반 상담 신청서 v2 → v5 (앱 consult.js · consultation.html).
 * 그 전 판으로 동의한 상담 · 동의하지 않은 상담의 주소는 본사만 본다 (사본에 싣지 않는다).
 */
export const ADDRESS_CONSENT_VERSIONS = Object.freeze(['v5']);
export const addressConsented = (consult) =>
  Boolean(consult && consult.third_party_agreed_at && ADDRESS_CONSENT_VERSIONS.includes(consult.consent_version));

const CONSULT_COLUMNS = [
  'id',
  'company_id',
  'created_at',
  'status',
  'furniture_categories',
  'generation_id',
  'third_party_agreed_at',
  'consent_version',
  'address',
  ...COPY_FIELDS,
].join(',');

// 유입 칸(DB 0080) — 본사 목록에만. 업체 사본(COPY_FIELDS)에는 넘기지 않는다 (처리방침 10항)
const INBOX_COLUMNS =
  'id,created_at,status,name,phone,sido,gugun,furniture_categories,door_finish,demolition_needed,wanted_price_tier,' +
  'preferred_date,preferred_time,wanted_done_date,request_detail_design,quote,generation_id,third_party_agreed_at,' +
  'address,inflow_source,inflow_medium,inflow_campaign,inflow_referrer';

/** 업체 제공 동의가 있나 — 없으면 배정하지 않고 본사가 직접 상담한다 */
export const hasConsent = (consult) => Boolean(consult && consult.third_party_agreed_at);

const HOUR_MS = 3600 * 1000;

async function assertAdmin(env, user) {
  if (!(await isAdmin(env, user))) throw new ForbiddenError('관리자만 할 수 있습니다', 'not_admin');
}

function conflict(message, code, details = null) {
  const err = new ConflictError(message, details);
  err.code = code;
  return err;
}

function notEligible(reasons) {
  const err = new ValidationError('이 팩토리는 지금 배정할 수 없습니다 (거르기를 통과하지 못함)', {
    reasons,
  });
  err.code = 'not_eligible';
  return err;
}

/** 배정 응답 기한 */
export function expiresAt(assignedAt) {
  const t = Date.parse(assignedAt);
  return Number.isFinite(t) ? new Date(t + ASSIGNMENT_TTL_HOURS * HOUR_MS).toISOString() : null;
}

export function quoteTotal(quote) {
  const n = quote && typeof quote === 'object' ? Number(quote.total) : NaN;
  return Number.isFinite(n) ? n : null;
}

/** 본사 상담 하나 — 없거나 본사 상담이 아니면 404 */
async function loadPlatformConsult(env, consultationId) {
  if (!isUuid(consultationId)) throw new NotFoundError('본사 상담을 찾을 수 없습니다');
  const [row, platform] = await Promise.all([
    selectOne(env, 'consultations', { id: `eq.${consultationId}`, select: CONSULT_COLUMNS }),
    platformCompanyId(env),
  ]);
  if (!row || row.company_id !== platform) throw new NotFoundError('본사 상담을 찾을 수 없습니다');
  return { consult: row, platform };
}

/** 이 상담을 이미 못 받음 · 무응답으로 돌려보낸 업체 — 같은 상담의 후보에서 뺀다 */
async function triedCompanyIds(env, consultationId) {
  const rows =
    (await selectMany(env, 'consult_assignments', {
      consultation_id: `eq.${consultationId}`,
      state: `in.(${TRIED_STATES.join(',')})`,
      select: 'company_id',
      limit: '2000',
    })) || [];
  return new Set(rows.map((r) => r.company_id));
}

async function rankFor(env, consult, nowMs) {
  const items = customerItems(consult);
  const [ctx, triedIds] = await Promise.all([
    loadRankingContext(env, { nowMs }),
    triedCompanyIds(env, consult.id),
  ]);
  return { items, ...rankCandidates({ consult, items, ...ctx, triedIds, nowMs }) };
}

async function companyNames(env, ids) {
  const unique = [...new Set(ids.filter(isUuid))];
  if (!unique.length) return new Map();
  const rows =
    (await selectMany(env, 'companies', { id: `in.(${unique.join(',')})`, select: 'id,name' })) ||
    [];
  return new Map(rows.map((r) => [r.id, r.name]));
}

// ── 목록 ──────────────────────────────────────────────────────

/** GET /admin/consult-inbox */
export async function consultInbox(env, { user, query = {} }) {
  await assertAdmin(env, user);
  const state = query.state || 'pending';
  if (!has(INBOX_STATES, state))
    throw new ValidationError('state 는 pending · assigned · all 중 하나여야 합니다');
  const platform = await platformCompanyId(env);
  const q = {
    company_id: `eq.${platform}`,
    select: INBOX_COLUMNS,
    order: 'created_at.desc',
    limit: String(INBOX_LIMIT),
  };
  if (INBOX_STATES[state]) q.status = `eq.${INBOX_STATES[state]}`;
  // 다담 공장이 직접 적은 상담(intake — consult-direct.js)은 나눠 줄 것이 아니다. 칸이 없으면(DB 0103 전) 거르지 않는다
  const rows =
    (await selectMany(env, 'consultations', { ...q, intake: 'is.null' }).catch((e) => {
      if (!isMissingRelation(e)) throw e;
      return selectMany(env, 'consultations', q);
    })) || [];
  if (!rows.length) return { items: [] };

  const assignments =
    (await selectMany(env, 'consult_assignments', {
      consultation_id: `in.(${rows.map((r) => r.id).join(',')})`,
      select: 'id,consultation_id,company_id,state,assigned_at',
      order: 'assigned_at.asc',
      limit: '2000',
    })) || [];
  const names = await companyNames(
    env,
    assignments.map((a) => a.company_id)
  );
  const byConsult = new Map();
  for (const a of assignments) {
    if (!byConsult.has(a.consultation_id)) byConsult.set(a.consultation_id, []);
    byConsult.get(a.consultation_id).push(a);
  }

  const items = rows.map((r) => {
    const list = byConsult.get(r.id) || [];
    const current =
      [...list].reverse().find((a) => a.state === 'assigned' || a.state === 'accepted') || null;
    return {
      id: r.id,
      created_at: r.created_at,
      status: r.status,
      name: r.name,
      phone: r.phone,
      sido: r.sido,
      gugun: r.gugun,
      address: r.address ?? null,
      furniture_categories: r.furniture_categories || [],
      door_finish: r.door_finish ?? null,
      demolition_needed: r.demolition_needed ?? null,
      wanted_price_tier: r.wanted_price_tier ?? null,
      preferred_date: r.preferred_date,
      preferred_time: r.preferred_time,
      wanted_done_date: r.wanted_done_date ?? null,
      request_detail_design: r.request_detail_design === true,
      quote_total: quoteTotal(r.quote),
      has_generation: Boolean(r.generation_id),
      consent: hasConsent(r),
      inflow_source: r.inflow_source ?? null,
      inflow_medium: r.inflow_medium ?? null,
      inflow_campaign: r.inflow_campaign ?? null,
      inflow_referrer: r.inflow_referrer ?? null,
      assignment: current
        ? {
            id: current.id,
            company_id: current.company_id,
            company_name: names.get(current.company_id) || null,
            state: current.state,
            assigned_at: current.assigned_at,
            expires_at: expiresAt(current.assigned_at),
          }
        : null,
      tried: list
        .filter((a) => TRIED_STATES.includes(a.state))
        .map((a) => ({
          company_id: a.company_id,
          company_name: names.get(a.company_id) || null,
          state: a.state,
        })),
    };
  });
  return { items };
}

/** GET /admin/consultations/:id/candidates */
/**
 * GET /admin/consultations/:id/image?kind=render|room — 본사 상담(본사 업체 행)의 연출컷 첫 장 · 현장 사진.
 * 본사는 고객이 연출컷을 만들며 올린 사진을 이미 가진 곳이라 동의 판과 상관없이 본다. 그 밖은 404.
 */
export async function readAdminConsultImage(env, { user, consultationId, kind = 'render' }) {
  await assertAdmin(env, user);
  const k = imageKindOf(kind);
  if (!isUuid(consultationId)) throw new NotFoundError(IMAGE_KINDS[k]);
  const platform = await platformCompanyId(env);
  const consult = await selectOne(env, 'consultations', {
    id: `eq.${consultationId}`,
    company_id: `eq.${platform}`,
    select: 'id,generation_id',
  });
  const gen =
    consult && consult.generation_id
      ? await selectOne(env, 'generations', { id: `eq.${consult.generation_id}`, select: 'id,images,inputs' })
      : null;
  const bucket = env.GENERATIONS_BUCKET || 'generations';
  const ref = gen ? (k === 'room' ? roomRef(gen.inputs, bucket) : renderRef(gen.images, bucket)) : null;
  if (!ref) throw new NotFoundError(IMAGE_KINDS[k]);
  return readStorageImage(env, ref, IMAGE_KINDS[k]);
}

export async function consultCandidates(env, { user, consultationId, nowMs = Date.now() }) {
  await assertAdmin(env, user);
  const { consult } = await loadPlatformConsult(env, consultationId);
  const { ranked, filtered } = await rankFor(env, consult, nowMs);
  return {
    consent: hasConsent(consult),
    items: ranked.slice(0, TOP_N).map(candidateView),
    filtered,
  };
}

// ── 배정 ──────────────────────────────────────────────────────

/** 사본 제목 — 고객이 적은 제목 대신 품목으로 (제목 칸은 비울 수 없다) */
export function copyTitle(items) {
  const labels = items.map((k) => FURNITURE_LABELS[k]).filter(Boolean);
  return labels.length ? `${labels.join('·')} 상담` : '상담';
}

/** 업체 사본 한 줄 */
export function copyRow(consult, companyId, items) {
  const row = {
    company_id: companyId,
    origin_consultation_id: consult.id,
    status: 'pending',
    title: copyTitle(items),
    furniture_categories: items,
  };
  for (const f of COPY_FIELDS) row[f] = consult[f] === undefined ? null : consult[f];
  // 이름 · 이메일 칸은 비울 수 없다 (consultations NOT NULL)
  row.name = consult.name || '';
  row.email = consult.email || '';
  row.request_detail_design = consult.request_detail_design === true;
  // 시공 주소 — 주소를 적은 동의 문구(v5)로 동의한 상담만
  row.address = addressConsented(consult) && typeof consult.address === 'string' && consult.address ? consult.address : null;
  return row;
}

/**
 * POST /admin/consultations/:id/assign
 * @returns {{ data: { assignment_id, copy_consultation_id }, notice: object }} notice 는 응답 뒤 앱 알림 (notifyConsultAssigned)
 */
export async function assignConsultation(env, { user, consultationId, body, nowMs = Date.now() }) {
  await assertAdmin(env, user);
  const companyId = body && body.company_id;
  if (!isUuid(companyId)) throw new ValidationError('company_id 가 필요합니다');
  const { consult, platform } = await loadPlatformConsult(env, consultationId);

  const open = await selectOne(env, 'consult_assignments', {
    consultation_id: `eq.${consult.id}`,
    state: 'eq.assigned',
    select: 'id',
  });
  if (open || consult.status === 'assigned')
    throw conflict('이미 팩토리의 답을 기다리는 배정이 있습니다', 'open_assignment');
  if (consult.status !== 'pending') {
    throw conflict('대기 중인 상담만 배정할 수 있습니다', 'not_pending', {
      status: consult.status,
    });
  }
  if (!hasConsent(consult)) {
    const err = new ValidationError('업체 제공 동의가 없는 상담입니다 — 본사가 직접 상담합니다');
    err.code = 'no_consent';
    throw err;
  }

  const ranking = await rankFor(env, consult, nowMs);
  const pick = ranking.ranked.find((c) => c.company.id === companyId);
  if (!pick) {
    const f = ranking.filtered.find((x) => x.company_id === companyId);
    throw notEligible(f ? f.reasons : []);
  }

  const nowIso = new Date(nowMs).toISOString();
  // 읽은 그대로(대기)일 때만 — 동시에 다른 배정이 나갔으면 0행
  const locked = await updateBy(
    env,
    'consultations',
    { id: `eq.${consult.id}`, company_id: `eq.${platform}`, status: 'eq.pending', select: 'id' },
    { status: 'assigned', updated_at: nowIso }
  );
  if (!locked || !locked.length)
    throw conflict('그사이 상담이 바뀌었습니다. 목록을 다시 불러오세요', 'open_assignment');

  let copy = null;
  let stage = 'copy';
  try {
    copy = await insertOne(env, 'consultations', copyRow(consult, companyId, ranking.items));
    if (!copy || !copy.id) throw new DbError('상담 사본을 만들지 못했습니다');
    stage = 'assignment';
    const assignment = await insertOne(env, 'consult_assignments', {
      consultation_id: consult.id,
      company_id: companyId,
      copy_consultation_id: copy.id,
      rank: pick.rank,
      total: pick.total,
      score: { ...pick.score, rules: RULES_VERSION },
      state: 'assigned',
      assigned_by: user.id,
    });
    if (!assignment || !assignment.id) throw new DbError('배정 기록을 남기지 못했습니다');
    return {
      data: { assignment_id: assignment.id, copy_consultation_id: copy.id },
      notice: {
        companyId,
        assignmentId: assignment.id,
        items: ranking.items,
        gugun: consult.gugun,
      },
    };
  } catch (err) {
    if (copy && copy.id) {
      await restDelete(env, 'consultations', { id: `eq.${copy.id}` }).catch((e) =>
        console.error('assign rollback (copy) failed:', e && e.statusCode)
      );
    }
    // 같은 상담에 기다리는 배정이 이미 있으면(유니크 색인) 상태는 그 배정의 것이라 그대로 둔다
    if (stage === 'assignment' && err instanceof ConflictError)
      throw conflict('이미 팩토리의 답을 기다리는 배정이 있습니다', 'open_assignment');
    await updateBy(
      env,
      'consultations',
      { id: `eq.${consult.id}`, status: 'eq.assigned', select: 'id' },
      { status: 'pending', updated_at: nowIso }
    ).catch((e) => console.error('assign rollback (status) failed:', e && e.statusCode));
    throw err;
  }
}

/** 배정된 업체 대표 · 실장에게 앱 알림 (던지지 않는다 — 응답 뒤에 돌린다) */
export async function notifyConsultAssigned(env, notice) {
  if (!notice) return 0;
  return notifyRoles(env, {
    companyId: notice.companyId,
    roles: ['owner', 'manager'],
    kind: 'consult_assigned',
    ...buildMessage('consult_assigned', { items: notice.items, gugun: notice.gugun }),
    refId: notice.assignmentId,
  });
}

// ── 업체 · 평가표 ───────────────────────────────────────────────

/** 배정받을 상담 설정이 되어 있나 — 한 달 한도 (rules.js REQUIRE_MONTHLY_LIMIT) */
export function settingsOk(settings) {
  if (!settings) return false;
  if (!REQUIRE_MONTHLY_LIMIT) return true;
  return settings.monthly_limit !== null && settings.monthly_limit !== undefined;
}

/** GET /admin/companies?pool=1 */
export async function listCompaniesAdmin(env, { user, query = {} }) {
  await assertAdmin(env, user);
  const companies = await loadCompanies(env);
  const list = query.pool === '1' ? companies.filter(isPoolCompany) : companies;
  const ids = list.map((c) => c.id);
  const [settingsBy, evaluationBy] = await Promise.all([
    loadSettings(env, ids),
    loadEvaluations(env, ids),
  ]);
  return {
    items: list.map((c) => {
      const ev = evaluationBy.get(c.id) || null;
      return {
        id: c.id,
        name: c.name,
        kind: c.kind,
        plan: c.plan ?? null,
        status: c.status,
        sido: c.sido ?? null,
        gugun: c.gugun ?? null,
        grade: ev ? (ev.grade ?? null) : null,
        evaluated_at: ev ? (ev.evaluated_at ?? null) : null,
        docs_ok: docsOk(ev),
        settings_ok: settingsOk(settingsBy.get(c.id) || null),
      };
    }),
  };
}

/** 평가할 수 있는 업체 (다담 공장 · 협력업체) — 아니면 404 */
async function loadEvaluableCompany(env, companyId) {
  if (!isUuid(companyId)) throw new NotFoundError('팩토리를 찾을 수 없습니다');
  const c = await selectOne(env, 'companies', { id: `eq.${companyId}`, select: COMPANY_COLUMNS });
  if (!c || (c.kind !== 'hq' && c.kind !== 'partner'))
    throw new NotFoundError('팩토리를 찾을 수 없습니다');
  return c;
}

/** 평가한 사람 이메일 — 관리자 화면 이력용. 못 읽으면 빈 칸 */
async function userEmails(env, ids) {
  const out = new Map();
  for (const id of [...new Set(ids.filter(isUuid))].slice(0, 20)) {
    try {
      const res = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users/${id}`, {
        headers: {
          apikey: env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        },
      });
      if (!res.ok) continue;
      const u = await res.json();
      if (u && typeof u.email === 'string') out.set(id, u.email);
    } catch {
      // 이메일은 덤이다
    }
  }
  return out;
}

/**
 * GET /admin/companies/:id/evaluation
 *   metrics — 자동 지표 (설치 후 문항 · 배정 응답 · 재작업에서): satisfaction(0~5) · response_rate(0~1) ·
 *             rework_free_rate(0~1), 자료가 없으면 null. 점수의 만족 · 응답 · 재작업과 같은 자료다.
 *   score   — 저장된 평가표의 영역별 점수 · 합 · 등급 (grade.js). 아직 평가하지 않았으면 null.
 */
export async function getCompanyEvaluation(env, { user, companyId, nowMs = Date.now() }) {
  await assertAdmin(env, user);
  const company = await loadEvaluableCompany(env, companyId);
  const [row, history, statsBy] = await Promise.all([
    selectOne(env, 'company_evaluations', {
      company_id: `eq.${company.id}`,
      select: EVALUATION_COLUMNS,
    }),
    selectMany(env, 'company_evaluation_history', {
      company_id: `eq.${company.id}`,
      select: 'snapshot,evaluated_by,evaluated_at,created_at',
      order: 'created_at.desc',
      limit: '50',
    }),
    loadStats(env, [company.id], { nowMs, withItems: false }),
  ]);
  const emails = await userEmails(
    env,
    (history || []).map((h) => h.evaluated_by)
  );
  return {
    company: {
      id: company.id,
      name: company.name,
      kind: company.kind,
      plan: company.plan ?? null,
      status: company.status,
    },
    evaluation: row || emptyEvaluation(company.id),
    score: row ? evaluationScore(row) : null,
    catalog: evaluationCatalog(),
    metrics: companyMetrics(statsBy.get(company.id)),
    history: (history || []).map((h) => ({
      evaluated_at: h.evaluated_at,
      evaluated_by_email: emails.get(h.evaluated_by) || null,
      grade: h.snapshot && h.snapshot.grade ? h.snapshot.grade : null,
    })),
  };
}

/** PUT /admin/companies/:id/evaluation */
export async function putCompanyEvaluation(env, { user, companyId, body, nowMs = Date.now() }) {
  await assertAdmin(env, user);
  const company = await loadEvaluableCompany(env, companyId);
  const existing = await selectOne(env, 'company_evaluations', {
    company_id: `eq.${company.id}`,
    select: 'docs',
  });
  const nowIso = new Date(nowMs).toISOString();
  const fields = parseEvaluation(body, { existing, userId: user.id, today: kstToday(nowMs) });
  // 본사 등급은 평가표 점수로 매긴다 — 본문의 grade 는 읽지 않는다
  const score = evaluationScore(fields);
  const row = await upsertOne(
    env,
    'company_evaluations',
    {
      company_id: company.id,
      ...fields,
      grade: score.grade,
      evaluated_at: nowIso,
      evaluated_by: user.id,
    },
    'company_id'
  );
  if (!row) throw new DbError('평가표를 저장하지 못했습니다');
  return { evaluation: row, score };
}
