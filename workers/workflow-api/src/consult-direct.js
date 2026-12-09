/**
 * 상담 요청 직접 추가 — 전화 · 방문 · 소개로 받은 상담을 팩토리가 적는다 (2026-12-08 대표님 「적으면 바로 프로젝트」).
 *
 *   POST  /company/consult-requests   { customer: { name, phone? } | customer_id, intake, items[], note? }
 *                                     → 201 { project_id, customer_id, consult_id, consult_ready, reused }
 *   PATCH /company/consults/:id       { items[] } → { id, items }   (프로젝트에 이어진 상담의 품목 고치기)
 *
 * 한 번 적으면 둘이 함께 생긴다 — 프로젝트(고객 · 색 · 제목)와 상담 기록(consultations 한 줄: 받은 경로 intake · 품목 · 메모).
 *   프로젝트 · 고객은 「새 고객 · 프로젝트」와 같은 길(company-projects.js createCompanyProject — 권한 · 검사 · 같은 키 다시 보내기까지)로 만든다.
 *   제목은 「<고객 이름> 고객 <첫 품목>」(승인받은 미리보기 그대로), 상담 제목은 본사 사본과 같은 「<품목…> 상담」(distribution/admin.js copyTitle).
 *   상담 줄은 처음부터 그 프로젝트에 이어져 있다 (status confirmed · project_id · customer_id) — 한 건 창의 「상담」 칸이 그대로 읽는다.
 *
 * 홈페이지 신청과 가르는 것은 intake 칸 하나다 (DB 0103 — 홈페이지 신청은 null).
 *   0103 전이면 상담 줄은 못 적는다 — 프로젝트 · 고객만 만들고 consult_ready false 로 답한다 (예전 「새 고객 · 프로젝트」와 같은 결과).
 *   상담 줄을 적다가 끊기면 프로젝트는 이미 있다 — 같은 키로 다시 보내면 그 프로젝트에 상담 줄만 채운다 (두 번 생기지 않는다).
 *
 * 개인정보: 고객 이름 · 전화는 그 업체가 직접 받은 것이라 그 업체 줄에만 적는다 (본사 상담 · 다른 업체와 섞이지 않는다 — company_id).
 */

import { DbError, NotFoundError, ValidationError, ForbiddenError, insertOne, selectMany, selectOne, updateBy } from './supabase.js';
import { PROJECT_TITLE_MAX, createCompanyProject, projectCompanyOf } from './company-projects.js';
import { copyTitle } from './distribution/admin.js';
import { FURNITURE_LABELS } from './consult-notify.js';
import { isMissingRelation } from './work-order-data.js';

/** 받은 경로 — DB 0103 consultations_intake_check 와 같다 */
export const INTAKES = Object.freeze(['phone', 'visit', 'referral']);
/** 메모 길이 */
export const NOTE_MAX = 300;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v);
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const KNOWN = Object.keys(FURNITURE_LABELS);

/** 품목 — 아는 품목 key 를 하나 이상, 겹치지 않게 (적은 차례 그대로) */
export function itemsOf(value) {
  if (!Array.isArray(value) || !value.length)
    throw new ValidationError('품목을 하나 이상 골라 주세요', { field: 'items' });
  const out = [];
  for (const k of value) {
    if (typeof k !== 'string' || !KNOWN.includes(k))
      throw new ValidationError('items 에 모르는 품목이 있습니다', { field: 'items' });
    if (!out.includes(k)) out.push(k);
  }
  return out;
}

function noteOf(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new ValidationError('note 는 글자여야 합니다', { field: 'note' });
  const text = value.trim();
  if (text.length > NOTE_MAX) throw new ValidationError(`note 는 ${NOTE_MAX}자까지입니다`, { field: 'note' });
  return text || null;
}

/** 프로젝트 제목 — 「<고객 이름> 고객 <첫 품목>」 */
export function directTitle(name, items) {
  return `${name} 고객 ${FURNITURE_LABELS[items[0]]}`.slice(0, PROJECT_TITLE_MAX);
}

/**
 * 그 프로젝트의 직접 적은 상담 줄 — 있으면 그것, 없으면 만든다. → { id, ready }
 * intake 칸이 없으면(DB 0103 전) { id: null, ready: false } (던지지 않는다 — 프로젝트는 이미 만들어졌다).
 */
async function ensureConsult(env, companyId, projectId, row) {
  try {
    const prev =
      (await selectMany(env, 'consultations', {
        company_id: `eq.${companyId}`,
        project_id: `eq.${projectId}`,
        intake: 'not.is.null',
        select: 'id',
        order: 'created_at.asc',
        limit: '1',
      })) || [];
    if (prev[0]) return { id: prev[0].id, ready: true };
    const made = await insertOne(env, 'consultations', row);
    if (!made || !made.id) throw new DbError('상담 기록을 만들지 못했습니다');
    return { id: made.id, ready: true };
  } catch (e) {
    if (isMissingRelation(e)) return { id: null, ready: false };
    throw e;
  }
}

/** POST /company/consult-requests */
export async function createConsultRequest(env, { user, body, idempotencyKey }) {
  const { company } = await projectCompanyOf(env, user, { manage: true });
  if (!isPlainObject(body)) throw new ValidationError('JSON 본문이 필요합니다');
  if (!INTAKES.includes(body.intake))
    throw new ValidationError('intake 는 phone · visit · referral 중 하나입니다', { field: 'intake' });
  const items = itemsOf(body.items);
  const note = noteOf(body.note);

  // 고객 — 이 업체의 고객 가운데 고르거나 새로 적는다 (모양 검사 · 만들기는 createCompanyProject 가 한다. 여기서는 제목 · 상담 줄에 쓸 이름만)
  const picked = body.customer_id !== undefined && body.customer_id !== null && (body.customer === undefined || body.customer === null);
  let name = '';
  let phone = null;
  if (picked) {
    if (!isUuid(body.customer_id)) throw new ValidationError('customer_id 가 올바르지 않습니다', { field: 'customer_id' });
    const c = await selectOne(env, 'customers', {
      id: `eq.${body.customer_id}`,
      company_id: `eq.${company.id}`,
      select: 'id,name,phone',
    });
    if (!c) throw new NotFoundError('이 팩토리의 고객을 찾을 수 없습니다');
    name = typeof c.name === 'string' ? c.name.trim() : '';
    phone = c.phone || null;
  } else if (isPlainObject(body.customer)) {
    name = typeof body.customer.name === 'string' ? body.customer.name.trim() : '';
    phone = typeof body.customer.phone === 'string' && body.customer.phone.trim() ? body.customer.phone.trim() : null;
  }

  // 새로 적는 고객인데 이름이 없으면 여기서 알린다 (제목을 이름으로 짓기 때문에 — 그 밖의 모양 검사는 createCompanyProject)
  if (!picked && isPlainObject(body.customer) && !name)
    throw new ValidationError('customer.name 가 필요합니다', { field: 'customer.name' });
  const made = await createCompanyProject(env, {
    user,
    body: { title: directTitle(name || '새', items), customer_id: body.customer_id, customer: body.customer },
    idempotencyKey,
  });

  const consult = await ensureConsult(env, company.id, made.project_id, {
    company_id: company.id,
    project_id: made.project_id,
    customer_id: made.customer_id,
    status: 'confirmed',
    // 이름 · 이메일 · 제목 칸은 비울 수 없다 (consultations NOT NULL)
    name,
    phone,
    email: '',
    title: copyTitle(items),
    furniture_categories: items,
    description: note,
    intake: body.intake,
    created_by: user.id,
  });
  return {
    project_id: made.project_id,
    customer_id: made.customer_id,
    consult_id: consult.id,
    consult_ready: consult.ready,
    reused: made.reused === true,
  };
}

/**
 * PATCH /company/consults/:id { items } — 프로젝트에 이어진 상담의 품목을 고친다 (대표 · 실장 · 그 프로젝트 담당자).
 * 홈페이지에서 받은 사본도, 직접 적은 상담도 같다. 본사의 원래 상담은 건드리지 않는다 (이 업체 줄만).
 */
export async function setConsultItems(env, { user, params, body, nowMs = Date.now() }) {
  const id = params && params.id;
  if (!isUuid(id)) throw new NotFoundError('상담을 찾을 수 없습니다');
  const { company, canAct } = await projectCompanyOf(env, user);
  if (!isPlainObject(body)) throw new ValidationError('JSON 본문이 필요합니다');
  const items = itemsOf(body.items);
  const row = await selectOne(env, 'consultations', {
    id: `eq.${id}`,
    company_id: `eq.${company.id}`,
    select: 'id,status,project_id',
  });
  if (!row || row.status === 'returned' || !row.project_id) throw new NotFoundError('상담을 찾을 수 없습니다');
  if (!canAct) {
    const project = await selectOne(env, 'projects', {
      id: `eq.${row.project_id}`,
      company_id: `eq.${company.id}`,
      select: 'id,assignee_id',
    });
    if (!project || project.assignee_id !== user.id)
      throw new ForbiddenError('팩토리 대표 · 실장 · 담당자만 할 수 있습니다', 'not_manager');
  }
  const rows = await updateBy(
    env,
    'consultations',
    { id: `eq.${id}`, company_id: `eq.${company.id}` },
    { furniture_categories: items, title: copyTitle(items), updated_at: new Date(nowMs).toISOString() }
  );
  if (!rows || !rows.length) throw new NotFoundError('상담을 찾을 수 없습니다');
  return { id, items };
}
