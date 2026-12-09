/**
 * 상담 분배 시험용 가짜 Supabase (PostgREST · Auth · Storage 서명).
 *
 * PostgREST 는 src/distribution/* · src/push/outbox.js · src/projects.js 가 쓰는 만큼만 흉내 낸다:
 *   거르기 eq · neq · in · is · gt · gte · lt · lte · not.<거르기>, select 칸 고르기(+ 「별명:칸->키」 JSON 꺼내기), order(여러 칸), limit · offset,
 *   POST (배열 · on_conflict + resolution=merge-duplicates | ignore-duplicates · return=minimal), PATCH, DELETE.
 * DB 규칙 (database/migrations/0003 · 0016 · 0018 · 0019 와 같게):
 *   consult_assignments  본사 상담당 기다리는(assigned) 배정 하나 (23505) · state 가 assigned 이면 responded_at 없음 (23514)
 *   consultations        name · email 은 비울 수 없다 (23502)
 *   customers            (company_id, user_id) 유니크 (user_id 가 있을 때)
 *   notification_outbox  dedupe_key 유니크
 *   orders               order_no 유니크 · document_id 유니크 (새로 넣을 때)
 *   company_evaluations  company_id 기본 키, 넣거나 고치면 company_evaluation_history 에 한 줄 (트리거)
 *   company_service_settings  company_id 기본 키
 *   planner_drafts       (company_id, id) 기본 키
 *   order_reports        (0097) production_request_id · factory_company_id 는 둘 다 있거나 둘 다 없다 (23514 order_reports_factory_check)
 *   production_requests  (0050) 같은 설계로 열린 의뢰 하나 · 상태 차례 · 고른 팩토리 칸 · 차례는 추천 때만 (지킴이와 같게),
 *                        상태 · 차례가 바뀌면 status_at
 *   project_customer_links (0099) 프로젝트마다 살아 있는(closed_at 없음) 링크 하나 (23505) · token_hash 는 64자 hex ·
 *                        링크 내용은 바뀌지 않고 닫은 링크는 다시 열거나 고치지 못한다 (22023). 시험이 표를 넣지 않으면 「없는 표」(0099 전)
 *   production_recommendations (0050) 차례마다 팩토리 · 순서 하나 · 답 기다림 하나 · 새 추천은 다음 차례로만 · 고르기 · 답은 한 번,
 *                        고르면 chosen_at · expires_at(+24시간), 답하면 responded_at,
 *                        (0055) 예상 가격대 price_min · price_max 0 이상 · 최소 ≤ 최대, 제작 기간 lead_days 1 이상, 넣은 뒤 그대로
 * Auth: Bearer 토큰이 곧 user id. admin/users/:id 는 { id, email }.
 * 시험 데이터는 모두 가짜다.
 */

export const SB = 'https://x.supabase.co';
export const ENV = { SUPABASE_URL: SB, SUPABASE_SERVICE_ROLE_KEY: 'service-key' };

const ISO_RE = /^\d{4}-\d{2}-\d{2}(T|$)/;
const cmpVal = (v) => (typeof v === 'string' && ISO_RE.test(v) ? Date.parse(v) : v);

function json(body, status = 200) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function matches(row, col, expr) {
  const dot = expr.indexOf('.');
  const op = expr.slice(0, dot);
  const raw = expr.slice(dot + 1);
  const v = row[col];
  switch (op) {
    case 'not':
      return !matches(row, col, raw);
    case 'eq':
      return v !== null && v !== undefined && String(v) === raw;
    case 'neq':
      return v !== null && v !== undefined && String(v) !== raw;
    case 'in':
      return (
        v !== null &&
        v !== undefined &&
        raw
          .replace(/^\(|\)$/g, '')
          .split(',')
          .includes(String(v))
      );
    case 'is':
      if (raw === 'null') return v === null || v === undefined;
      return String(v) === raw;
    case 'lt':
    case 'lte':
    case 'gt':
    case 'gte': {
      if (v === null || v === undefined) return false;
      const a = cmpVal(v);
      const b = typeof a === 'number' && !ISO_RE.test(raw) ? Number(raw) : cmpVal(raw);
      return op === 'lt' ? a < b : op === 'lte' ? a <= b : op === 'gt' ? a > b : a >= b;
    }
    default:
      throw new Error(`fake: op ${op}`);
  }
}

const RESERVED = new Set(['select', 'order', 'limit', 'offset', 'on_conflict']);
const PK = { company_evaluations: 'company_id', company_service_settings: 'company_id', project_measures: 'project_id' };

let seq = 0;
export const fakeId = () => {
  seq += 1;
  return `00000000-0000-4000-9000-${String(seq).padStart(12, '0')}`;
};

/**
 * @param {object} o
 *   tables   처음 표 { 표: [행] } (깊은 복사)
 *   admins   관리자 user_id 목록
 *   nowMs    DB now()
 *   before   (method, table, params, body) → Response 면 그 요청을 그 응답으로 끝낸다 (경합 · 실패 흉내)
 *   objects  버킷 객체 { '<bucket>/<path>': { bytes: Uint8Array, type } } — 없는 객체는 Storage 처럼 400
 *   hold     제작 의뢰 「제작 대기」(DB 0088)가 적용됐나 — false 면 preview_draft_id 칸이 없고 held 상태를 모른다 (0050 그대로)
 *   stage    받은 팩토리의 진행 단계(DB 0097)가 적용됐나 — false 면 production_requests 의 work_stage · stage_at · installed_at · done_at,
 *            order_reports 의 production_request_id · factory_company_id 칸이 없다 (읽거나 쓰면 42703).
 *            true 면 지킴이 흉내 — 받은 의뢰에서 앞으로만, 때를 찍는다
 *   intake   직접 적은 상담(DB 0103)이 적용됐나 — false 면 consultations.intake · created_by 칸이 없다 (읽거나 쓰거나 거르면 42703)
 *   marks    실측 사진 위 선(DB 0103)이 적용됐나 — false 면 project_measures.marks 칸이 없다 (읽거나 쓰면 42703)
 *   color    프로젝트 색(DB 0103)이 적용됐나 — false 면 projects.color 칸이 없다 (읽거나 쓰거나 거르면 42703)
 *   reask    설치일 다시 묻기(DB 0104)가 적용됐나 — false 면 production_requests.install_changed_at 칸이 없고 설치일은 못 바꾼다.
 *            true 면 지킴이 흉내 — 받기 · 거두기 전에만 설치일을 바꾸고 바뀐 때를 찍는다, 설치일을 바꾸는 바꾸기에서만 held → chosen,
 *            추천 줄은 설치일이 고른 때 뒤에 바뀌었으면 기한을 새로 찍고 미리 받은 답을 비운다
 */
export function createFake({ tables = {}, admins = [], nowMs = Date.now(), before = null, objects = {}, buckets = null, hold = true, stage = true, reask = true, color = true, intake = true, marks = true } = {}) {
  let now = nowMs;
  const db = {
    companies: [],
    company_members: [],
    admin_roles: admins.map((user_id) => ({ user_id, role: 'admin' })),
    consultations: [],
    consult_assignments: [],
    company_service_settings: [],
    company_evaluations: [],
    company_evaluation_history: [],
    orders: [],
    rework_logs: [],
    install_feedback: [],
    design_snapshots: [],
    generations: [],
    customers: [],
    projects: [],
    notification_outbox: [],
    planner_drafts: [],
    designs: [],
    production_requests: [],
    production_recommendations: [],
    // 프로젝트 한 길(company-pipeline.js)이 읽는 표 — 비어 있어도 있어야 한다
    design_documents: [],
    order_events: [],
    order_payments: [],
    as_requests: [],
    // 프로젝트 일지 · 받은 일 읽음 (DB 0078)
    project_events: [],
    inbox_seen: [],
    // 완료 보고 (0043) · 설치 일정 · 현장 정보 — 받은 팩토리의 목록 · 보고가 읽는다 (0097)
    order_reports: [],
    design_schedules: [],
    design_site_info: [],
    ...JSON.parse(JSON.stringify(tables)),
  };
  const calls = [];
  const nowIso = () => new Date(now).toISOString();

  function project(row, select) {
    if (!select || select === '*') return { ...row };
    const out = {};
    for (const item of select.split(',')) {
      const alias = item.match(/^(\w+):(\w+)->>?(\w+)$/); // col->key · col->>key
      if (alias) {
        const [, name, col, key] = alias;
        const v = row[col];
        out[name] = v && typeof v === 'object' && v[key] !== undefined ? v[key] : null;
      } else {
        out[item] = row[item] === undefined ? null : row[item];
      }
    }
    return out;
  }

  function filterRows(table, params) {
    let out = db[table].filter((row) => {
      for (const [k, v] of params) {
        if (RESERVED.has(k)) continue;
        // or=(col.op.val,col.op.val) — 단순 조건끼리만 (괄호 안 괄호 없음)
        if (k === 'or') {
          const parts = v.replace(/^\(|\)$/g, '').split(',');
          if (!parts.some((c) => { const d = c.indexOf('.'); return matches(row, c.slice(0, d), c.slice(d + 1)); })) return false;
          continue;
        }
        if (!matches(row, k, v)) return false;
      }
      return true;
    });
    const order = params.get('order');
    if (order) {
      const keys = order.split(',').map((k) => {
        const [col, dir = 'asc'] = k.split('.');
        return { col, desc: dir === 'desc' };
      });
      out = [...out].sort((a, b) => {
        for (const { col, desc } of keys) {
          const x = cmpVal(a[col]);
          const y = cmpVal(b[col]);
          if (x === y) continue;
          if (x === null || x === undefined) return 1;
          if (y === null || y === undefined) return -1;
          return (x < y ? -1 : 1) * (desc ? -1 : 1);
        }
        return 0;
      });
    }
    const offset = Number(params.get('offset')) || 0;
    if (offset) out = out.slice(offset);
    const limit = params.get('limit');
    if (limit) out = out.slice(0, Number(limit));
    return out;
  }

  const fail = (code, status, message = code) => json({ code, message }, status);

  /** 넣거나 고친 뒤의 행이 DB 규칙을 지키나 — 어기면 응답 */
  function check(table, row, self = null) {
    // 실측 일정 (DB 0079) — 예정은 프로젝트 · 종류마다 하나, 끝났거나 취소한 방문은 바뀌지 않는다
    if (table === 'project_visits') {
      if (self && self.status !== 'scheduled' && (row.status !== self.status || row.scheduled_at !== self.scheduled_at))
        return fail('22023', 400, 'project_visits_guard');
      if (
        row.status === 'scheduled' &&
        db.project_visits.some(
          (x) => x !== self && x.status === 'scheduled' && x.project_id === row.project_id && x.kind === row.kind
        )
      )
        return fail('23505', 409, 'uq_project_visits_open');
    }
    // 고객 전용 링크 (DB 0099) — 지킴이 · 살아 있는 링크 하나
    if (table === 'project_customer_links') {
      if (!/^[0-9a-f]{64}$/.test(String(row.token_hash || ''))) return fail('23514', 400, 'project_customer_links_token_check');
      if (!self && (row.closed_at || row.closed_by || row.last_opened_at)) return fail('22023', 400, 'project_customer_links_guard');
      if (self) {
        for (const k of ['id', 'company_id', 'project_id', 'token_hash', 'created_at'])
          if (row[k] !== self[k]) return fail('22023', 400, 'project_customer_links_guard');
        if (
          self.closed_at &&
          (row.closed_at !== self.closed_at || row.closed_by !== self.closed_by || row.last_opened_at !== self.last_opened_at)
        )
          return fail('22023', 400, 'project_customer_links_guard');
      }
      if (!row.closed_at && db.project_customer_links.some((x) => x !== self && !x.closed_at && x.project_id === row.project_id))
        return fail('23505', 409, 'uq_project_customer_links_live');
      if (db.project_customer_links.some((x) => x !== self && x.token_hash === row.token_hash))
        return fail('23505', 409, 'project_customer_links_token_key');
    }
    if (table === 'consult_assignments') {
      if (
        (row.state === 'assigned') !==
        (row.responded_at === null || row.responded_at === undefined)
      ) {
        return fail('23514', 400, 'consult_assignments_responded_check');
      }
      if (
        row.state === 'assigned' &&
        db.consult_assignments.some(
          (x) => x !== self && x.state === 'assigned' && x.consultation_id === row.consultation_id
        )
      ) {
        return fail('23505', 409, 'consult_assignments_one_open');
      }
    }
    if (table === 'consultations') {
      if (
        row.name === null ||
        row.name === undefined ||
        row.email === null ||
        row.email === undefined
      )
        return fail('23502', 400, 'not null');
    }
    if (table === 'customers' && row.user_id) {
      if (
        db.customers.some(
          (x) => x !== self && x.company_id === row.company_id && x.user_id === row.user_id
        )
      )
        return fail('23505', 409);
    }
    // 두 번 실행 막기 키 (DB 0041) — 프로젝트는 업체, 수금 · 원가는 수주 안에서 하나
    const idemScope = { projects: 'company_id', order_payments: 'order_id', order_costs: 'order_id' }[table];
    if (idemScope && row.idempotency_key) {
      if (
        (db[table] || []).some(
          (x) => x !== self && x[idemScope] === row[idemScope] && x.idempotency_key === row.idempotency_key
        )
      )
        return fail('23505', 409);
    }
    if (table === 'planner_drafts') {
      if (db.planner_drafts.some((x) => x !== self && x.company_id === row.company_id && x.id === row.id)) return fail('23505', 409);
    }
    // 팩토리가 쓴 완료 보고 (DB 0097 order_reports_factory_check) — 의뢰 · 쓴 팩토리 칸은 둘 다 있거나 둘 다 없다
    if (table === 'order_reports' && stage) {
      const has = (v) => v !== null && v !== undefined;
      if (has(row.production_request_id) !== has(row.factory_company_id)) return fail('23514', 400, 'order_reports_factory_check');
    }
    if (table === 'production_requests') {
      const bad = productionRequestRule(row, self);
      if (bad) return fail(bad[0], bad[0] === '23505' ? 409 : 400, bad[1]);
    }
    if (table === 'production_recommendations') {
      const bad = productionRecRule(row, self);
      if (bad) return fail(bad[0], bad[0] === '23505' ? 409 : 400, bad[1]);
    }
    if (table === 'notification_outbox' && row.dedupe_key) {
      if (db.notification_outbox.some((x) => x !== self && x.dedupe_key === row.dedupe_key))
        return fail('23505', 409);
    }
    // 수주 (baseline) — 번호는 표 전체에서 하나, 문서 하나에 수주 하나. 새로 넣을 때만 본다 (시험이 처음 넣어 둔 줄은 그대로)
    if (table === 'orders' && !self) {
      if (row.order_no && db.orders.some((x) => x.order_no === row.order_no))
        return fail('23505', 409, 'duplicate key value violates unique constraint "orders_order_no_key"');
      if (row.document_id && db.orders.some((x) => x.document_id === row.document_id))
        return fail('23505', 409, 'duplicate key value violates unique constraint "orders_document_id_key"');
    }
    return null;
  }

  // ── 0050 · 0088 지킴이 · 제약 (database/migrations/0050_production_requests.sql · 0088_production_hold.sql 과 같게) ──
  const OPEN_DONE = ['accepted', 'cancelled'];
  const MOVES = {
    submitted: ['recommending', 'recommended', 'cancelled'],
    recommending: ['recommended', 'cancelled'],
    recommended: ['chosen', 'cancelled'],
    chosen: hold ? ['held', 'accepted', 'declined', 'expired', 'cancelled'] : ['accepted', 'declined', 'expired', 'cancelled'],
    held: ['accepted', 'declined', 'cancelled'], // 0088 — 제작 대기
    declined: ['recommended', 'cancelled'],
    expired: ['recommended', 'cancelled'],
    accepted: [],
    cancelled: [],
  };
  const same0 = (a, b) => (a ?? null) === (b ?? null);
  const WORK_STAGES = ['in_production', 'shipped', 'installed', 'done'];
  function productionRequestRule(row, old) {
    // 0097 — 진행 단계는 받은 의뢰에서 앞으로만
    if (old && stage && (row.work_stage ?? null) !== (old.work_stage ?? null)) {
      if (old.status !== 'accepted' || row.status !== 'accepted' || !row.work_stage) return ['22023', 'production_requests: 진행 단계'];
      if (WORK_STAGES.indexOf(row.work_stage) <= WORK_STAGES.indexOf(old.work_stage ?? '')) return ['22023', 'production_requests: 진행 단계'];
    }
    // 0088 전 — held 상태와 미리 보기 사본 칸이 없다
    if (!hold && row.status === 'held') return ['23514', 'production_requests_status_check'];
    if (!hold && row.preview_draft_id !== undefined && row.preview_draft_id !== null) return ['42703', 'preview_draft_id'];
    const factoryStates = ['chosen', 'held', 'accepted', 'declined', 'expired'];
    if (factoryStates.includes(row.status) !== Boolean(row.factory_company_id)) return ['23514', 'production_requests_factory_check'];
    if ((row.factory_project_id || row.factory_draft_id) && row.status !== 'accepted') return ['23514', 'production_requests_factory_check'];
    if (row.status !== 'cancelled' && ['submitted', 'recommending'].includes(row.status) !== (row.round === 0))
      return ['23514', 'production_requests_round_check'];
    if (!row.draft_id && !row.design_id) return ['23514', 'production_requests_design_ref_check'];
    const open = (x) => !OPEN_DONE.includes(x.status);
    if (open(row)) {
      if (row.draft_id && db.production_requests.some((x) => x !== old && open(x) && x.company_id === row.company_id && x.draft_id === row.draft_id))
        return ['23505', 'production_requests_one_open_draft'];
      if (row.design_id && db.production_requests.some((x) => x !== old && open(x) && x.design_id === row.design_id))
        return ['23505', 'production_requests_one_open_design'];
    }
    if (!old) return null;
    for (const k of ['id', 'company_id', 'draft_id', 'draft_rev', 'design_id', 'project_id', 'item', 'note', 'sido', 'gugun', 'created_at'])
      if (!same0(row[k], old[k])) return ['22023', `production_requests: ${k}`];
    // 0104 — 설치일은 받기 · 거두기 전에만, 비울 수 없다 (0104 전에는 못 바꾼다)
    const dateMoved = !same0(row.wanted_done_date, old.wanted_done_date);
    if (dateMoved && (!reask || OPEN_DONE.includes(old.status) || !row.wanted_done_date))
      return ['22023', 'production_requests: wanted_done_date'];
    if (OPEN_DONE.includes(old.status)) {
      for (const k of ['status', 'round', 'hq_note', 'factory_company_id', 'factory_project_id', 'preview_draft_id'])
        if (!same0(row[k], old[k])) return ['22023', 'production_requests: 끝난 의뢰'];
      if (!same0(row.factory_draft_id, old.factory_draft_id) && !(old.status === 'accepted' && !old.factory_draft_id))
        return ['22023', 'production_requests: 설계 사본'];
      return null;
    }
    const reasked = reask && dateMoved && old.status === 'held' && row.status === 'chosen';
    if (row.status !== old.status && !MOVES[old.status].includes(row.status) && !reasked)
      return ['22023', `production_requests: ${old.status} -> ${row.status}`];
    if ((row.round !== old.round || !same0(row.hq_note, old.hq_note)) && !(row.round > old.round && row.status === 'recommended'))
      return ['22023', 'production_requests: 차례'];
    if (!same0(row.factory_company_id, old.factory_company_id)) {
      const ok =
        (old.status === 'recommended' && row.status === 'chosen' && row.factory_company_id) ||
        (!row.factory_company_id && ['recommended', 'cancelled'].includes(row.status));
      if (!ok) return ['22023', 'production_requests: 고른 팩토리'];
    }
    const toAccepted = ['chosen', 'held'].includes(old.status) && row.status === 'accepted';
    if (!same0(row.factory_project_id, old.factory_project_id) && !toAccepted)
      return ['22023', 'production_requests: 프로젝트'];
    if (!same0(row.factory_draft_id, old.factory_draft_id) && !toAccepted)
      return ['22023', 'production_requests: 설계 사본'];
    // 0088 — 미리 보기 사본은 제작 대기에서 한 번
    if (!same0(row.preview_draft_id, old.preview_draft_id) && !(!old.preview_draft_id && row.status === 'held'))
      return ['22023', 'production_requests: 미리 보기 사본'];
    return null;
  }
  function productionRecRule(row, old) {
    const same = (x) => x !== old && x.request_id === row.request_id;
    if (db.production_recommendations.some((x) => same(x) && x.round === row.round && x.company_id === row.company_id)) return ['23505', 'round_company'];
    if (db.production_recommendations.some((x) => same(x) && x.round === row.round && x.rank === row.rank)) return ['23505', 'round_rank'];
    if (row.chosen && !row.response && db.production_recommendations.some((x) => same(x) && x.chosen && !x.response)) return ['23505', 'one_open'];
    if (row.response && !row.chosen) return ['23514', 'response_check'];
    if (row.reason && row.response !== 'declined') return ['23514', 'reason_check'];
    const won = (v) => v === null || v === undefined || v >= 0;
    if (!won(row.price_min) || !won(row.price_max) || (row.price_min != null && row.price_max != null && row.price_min > row.price_max))
      return ['23514', 'production_recommendations_price_check'];
    if (row.lead_days != null && !(row.lead_days >= 1)) return ['23514', 'production_recommendations_lead_days_check'];
    if (!old) {
      const req = db.production_requests.find((r) => r.id === row.request_id);
      if (!req) return ['23503', 'request_fkey'];
      if (!(row.round > req.round)) return ['22023', '다음 차례로만'];
      if (row.chosen || row.response) return ['22023', '고르기 · 답 없이'];
      return null;
    }
    for (const k of ['id', 'request_id', 'company_id', 'round', 'rank', 'note', 'price_min', 'price_max', 'lead_days', 'created_at'])
      if (!same0(row[k], old[k])) return ['22023', `production_recommendations: ${k}`];
    if (old.chosen && !row.chosen) return ['22023', '고른 줄은 그대로'];
    // 0104 — 고른 때 · 기한은 고를 때와 설치일이 바뀐 뒤 다시 물을 때만, 미리 받은 답은 다시 물을 때 비운다
    const again = recReaskOf(row, old);
    if (old.chosen && row.chosen && (!same0(row.expires_at, old.expires_at) || !same0(row.chosen_at, old.chosen_at)) && !again)
      return ['22023', '고른 때 · 기한'];
    if (old.response === 'accepted' && (row.response ?? null) === null && again) return null;
    if (old.response && row.response !== old.response) {
      // 0088 — 미리 받은 줄(accepted)은 그 의뢰가 제작 대기에서 못 받음으로 돌아간 뒤 declined 로 한 번
      const req = db.production_requests.find((r) => r.id === row.request_id);
      const back =
        hold &&
        old.response === 'accepted' &&
        row.response === 'declined' &&
        req &&
        req.round === row.round &&
        req.factory_company_id === row.company_id &&
        req.status === 'declined';
      if (!back) return ['22023', '답은 한 번'];
    }
    return null;
  }
  /** 0104 — 이 추천 줄을 고른 뒤 의뢰의 설치일이 바뀌었고 의뢰가 이 팩토리 · 차례로 답을 기다리나 */
  function recReaskOf(row, old) {
    if (!reask || !old || !old.chosen || !row.chosen) return false;
    const req = db.production_requests.find((r) => r.id === row.request_id);
    return Boolean(
      req && req.status === 'chosen' && req.round === row.round && req.factory_company_id === row.company_id &&
        req.install_changed_at && Date.parse(req.install_changed_at) >= Date.parse(old.chosen_at)
    );
  }
  /** 고친 뒤 DB 지킴이가 찍는 때 */
  function stamp(table, row, old) {
    // 실측 일정 지킴이 흉내 — 끝 · 취소한 때를 찍는다
    if (table === 'project_visits') {
      if (row.status === 'done' && old.status !== 'done') row.done_at = nowIso();
      if (row.status === 'cancelled' && old.status !== 'cancelled') row.cancelled_at = nowIso();
      row.updated_at = nowIso();
    }
    if (table === 'production_requests') {
      if (row.status !== old.status || row.round !== old.round) row.status_at = nowIso();
      // 0104 — 설치일이 바뀐 때 (보낸 값은 무시)
      if (reask) row.install_changed_at = !same0(row.wanted_done_date, old.wanted_done_date) ? nowIso() : old.install_changed_at ?? null;
      // 0097 — 진행 단계 때
      if (stage && (row.work_stage ?? null) !== (old.work_stage ?? null)) {
        row.stage_at = nowIso();
        if (['installed', 'done'].includes(row.work_stage) && !old.installed_at) row.installed_at = nowIso();
        if (row.work_stage === 'done') row.done_at = nowIso();
      }
      row.updated_at = nowIso();
    }
    if (table === 'production_recommendations') {
      // 0104 — 다시 묻기: 고른 때 · 기한을 새로, 미리 받은 답을 비운다
      if (recReaskOf(row, old) && (!same0(row.expires_at, old.expires_at) || !same0(row.chosen_at, old.chosen_at))) {
        row.chosen_at = nowIso();
        row.expires_at = new Date(now + 24 * 3600 * 1000).toISOString();
      }
      if (old.response === 'accepted' && (row.response ?? null) === null) {
        row.responded_at = null;
        row.responded_by = null;
        row.reason = null;
      }
      if (row.chosen && !old.chosen) {
        row.chosen_at = nowIso();
        row.expires_at = new Date(now + 24 * 3600 * 1000).toISOString();
      }
      if (row.response && row.response !== old.response) row.responded_at = nowIso();
    }
  }

  function defaults(table) {
    const base = { id: fakeId() };
    // A/S 접수 (0045) — 새 접수는 requested, 때 칸은 비어 있다 (지킴이가 상태가 바뀔 때 찍는다 — 여기서는 서버가 보낸 값 그대로)
    if (table === 'as_requests')
      return { ...base, state: 'requested', received_at: null, done_at: null, cancelled_at: null, created_at: nowIso() };
    // 단계 사진 (0083) — 새 줄은 지우지 않은 것
    if (table === 'project_files')
      return { ...base, note: null, created_by: null, created_at: nowIso(), deleted_at: null, deleted_by: null };
    // 실측 치수 (0089) — 벽 없음 · 철거 미확정
    if (table === 'project_measures')
      return { ...base, walls: [], demolition: null, ...(marks ? { marks: [] } : {}), confirmed_at: null, confirmed_by: null, created_at: nowIso(), updated_at: nowIso() };
    if (table === 'project_visits')
      return {
        ...base,
        kind: 'measure',
        status: 'scheduled',
        assignee_id: null,
        assignee_name: null,
        note: null,
        done_at: null,
        done_by: null,
        cancelled_at: null,
        created_at: nowIso(),
        updated_at: nowIso(),
      };
    if (table === 'consultations')
      return {
        ...base,
        created_at: nowIso(),
        updated_at: nowIso(),
        status: 'pending',
        customer_id: null,
        project_id: null,
        user_id: null,
        generation_id: null,
      };
    if (table === 'consult_assignments')
      return {
        ...base,
        assigned_at: nowIso(),
        state: 'assigned',
        score: {},
        responded_at: null,
        responded_by: null,
        reason: null,
      };
    if (table === 'notification_outbox') return { ...base, state: 'queued', created_at: nowIso() };
    if (table === 'company_evaluations') return { evaluated_at: nowIso() };
    if (table === 'company_service_settings') return { updated_at: nowIso() };
    if (table === 'planner_drafts') return { created_at: nowIso(), updated_at: nowIso(), discarded_at: null, app_state: null };
    if (table === 'production_requests')
      return {
        ...base,
        status: 'submitted',
        round: 0,
        hq_note: null,
        draft_id: null,
        draft_rev: null,
        design_id: null,
        project_id: null,
        factory_company_id: null,
        factory_project_id: null,
        factory_draft_id: null,
        ...(hold ? { preview_draft_id: null } : {}),
        ...(stage ? { work_stage: null, stage_at: null, installed_at: null, done_at: null } : {}),
        ...(reask ? { install_changed_at: null } : {}),
        created_at: nowIso(),
        updated_at: nowIso(),
        status_at: nowIso(),
      };
    if (table === 'production_recommendations')
      return {
        ...base,
        note: null,
        price_min: null,
        price_max: null,
        lead_days: null,
        chosen: false,
        chosen_at: null,
        expires_at: null,
        response: null,
        reason: null,
        responded_at: null,
        responded_by: null,
        created_at: nowIso(),
      };
    return { ...base, created_at: nowIso() };
  }

  function afterWrite(table, row) {
    if (table === 'company_evaluations') {
      db.company_evaluation_history.push({
        id: fakeId(),
        company_id: row.company_id,
        snapshot: JSON.parse(JSON.stringify(row)),
        evaluated_by: row.evaluated_by ?? null,
        evaluated_at: row.evaluated_at,
        created_at: nowIso(),
      });
    }
  }

  async function rest(url, init) {
    const method = (init.method || 'GET').toUpperCase();
    const table = url.pathname.replace('/rest/v1/', '');
    const headers = new Headers(init.headers || {});
    const body = init.body ? JSON.parse(init.body) : undefined;
    const prefer = headers.get('Prefer') || '';
    const params = url.searchParams;
    calls.push({ method, table, params, body, prefer, query: decodeURIComponent(url.search) });
    if (before) {
      const r = before(method, table, params, body);
      if (r) return r;
    }
    // 실측 일정(DB 0079) · 고객 초대(DB 0082) — 시험이 표를 넣지 않았으면 「없는 표」로 답한다 (적용 전과 같다)
    // 작업(work_jobs) — 프로젝트 한 길의 「작업 배정」(2026-12-04 4차)이 묻는다. 넣지 않은 시험은 모름(예전 그대로)
    if (!db[table] && (table === 'project_visits' || table === 'customer_invites' || table === 'project_files' || table === 'project_measures' || table === 'work_jobs' || table === 'project_customer_links'))
      return json({ code: '42P01', message: `relation "public.${table}" does not exist` }, 404);
    if (!db[table]) throw new Error(`fake: 모르는 표 ${table}`);
    const reply = (rows, status) =>
      prefer.includes('return=minimal') ? new Response(null, { status: 201 }) : json(rows, status);

    // 0088 전 — 없는 칸을 읽으면 PostgREST 처럼 42703 (production-requests/common.js holdReady 가 이것으로 안다)
    if (!hold && table === 'production_requests' && /(^|,)preview_draft_id(,|$)/.test(params.get('select') || ''))
      return json({ code: '42703', message: 'column production_requests.preview_draft_id does not exist' }, 400);

    // 0103 전 — 직접 적은 상담 칸이 없다
    if (!intake && table === 'consultations') {
      const keys = [...params.keys(), ...(body && typeof body === 'object' ? Object.keys(Array.isArray(body) ? body[0] || {} : body) : [])];
      if (/(^|,)(intake|created_by)(,|$)/.test(params.get('select') || '') || keys.includes('intake') || keys.includes('created_by'))
        return json({ code: '42703', message: 'column consultations.intake does not exist' }, 400);
    }
    // 0103 전 — 실측 사진 위 선 칸이 없다
    if (!marks && table === 'project_measures') {
      const keys = body && typeof body === 'object' ? Object.keys(Array.isArray(body) ? body[0] || {} : body) : [];
      if (/(^|,)marks(,|$)/.test(params.get('select') || '') || keys.includes('marks'))
        return json({ code: '42703', message: 'column project_measures.marks does not exist' }, 400);
    }
    // 0103 전 — 프로젝트 색 칸이 없다
    if (!color && table === 'projects') {
      const keys = [...params.keys(), ...(body && typeof body === 'object' ? Object.keys(Array.isArray(body) ? body[0] || {} : body) : [])];
      if (/(^|,)color(,|$)/.test(params.get('select') || '') || keys.includes('color'))
        return json({ code: '42703', message: 'column projects.color does not exist' }, 400);
    }
    // 0104 전 — 설치일 바뀐 때 칸이 없다 (production-requests/install-sync.js reaskReady 가 이것으로 안다)
    if (!reask && table === 'production_requests' && /(^|,)install_changed_at(,|$)/.test(params.get('select') || ''))
      return json({ code: '42703', message: 'column production_requests.install_changed_at does not exist' }, 400);

    // 0097 전 — 진행 단계 · 팩토리 보고 칸이 없다
    if (!stage) {
      const cols =
        table === 'production_requests'
          ? /(^|,)(work_stage|stage_at|installed_at|done_at)(,|$)/
          : table === 'order_reports'
            ? /(^|,)(production_request_id|factory_company_id)(,|$)/
            : null;
      const keys = [...params.keys(), ...(body && typeof body === 'object' ? Object.keys(Array.isArray(body) ? body[0] || {} : body) : [])];
      if (cols && (cols.test(params.get('select') || '') || keys.some((k) => cols.test(k))))
        return json({ code: '42703', message: `column ${table} does not exist (0097)` }, 400);
    }

    if (method === 'GET')
      return json(filterRows(table, params).map((r) => project(r, params.get('select'))));

    if (method === 'POST') {
      const list = Array.isArray(body) ? body : [body];
      const onConflict = params.get('on_conflict');
      const out = [];
      for (const r of list) {
        const key = PK[table] || (table === 'notification_outbox' ? 'dedupe_key' : null);
        const clash =
          key && onConflict === key && r[key] ? db[table].find((x) => x[key] === r[key]) : null;
        if (clash && prefer.includes('resolution=ignore-duplicates')) continue;
        if (clash && prefer.includes('resolution=merge-duplicates')) {
          const next = { ...clash, ...r };
          const bad = check(table, next, clash);
          if (bad) return bad;
          Object.assign(clash, r);
          afterWrite(table, clash);
          out.push({ ...clash });
          continue;
        }
        if (PK[table] && db[table].some((x) => x[PK[table]] === r[PK[table]]))
          return fail('23505', 409);
        const row = { ...defaults(table), ...r };
        const bad = check(table, row);
        if (bad) return bad;
        db[table].push(row);
        afterWrite(table, row);
        out.push({ ...row });
      }
      return reply(out, 201);
    }

    if (method === 'PATCH') {
      const hit = filterRows(table, params);
      for (const r of hit) {
        const bad = check(table, { ...r, ...body }, r);
        if (bad) return bad;
      }
      for (const r of hit) {
        const old = { ...r };
        Object.assign(r, body);
        stamp(table, r, old);
        afterWrite(table, r);
      }
      return reply(
        hit.map((r) => project(r, params.get('select'))),
        200
      );
    }

    if (method === 'DELETE') {
      const hit = new Set(filterRows(table, params));
      db[table] = db[table].filter((r) => !hit.has(r));
      return reply(
        [...hit].map((r) => project(r, params.get('select'))),
        200
      );
    }
    throw new Error(`fake: ${method} ${table}`);
  }

  async function fetchImpl(input, init = {}) {
    const url = new URL(typeof input === 'string' ? input : input.url);
    if (url.pathname.startsWith('/rest/v1/')) return rest(url, init);
    const auth = new Headers(init.headers || {}).get('Authorization') || '';
    if (url.pathname === '/auth/v1/user') {
      const id = auth.replace(/^Bearer\s+/i, '');
      return id && id !== 'bad'
        ? json({ id, email: `${id}@test.local` })
        : json({ message: 'bad jwt' }, 401);
    }
    const adminUser = url.pathname.match(/^\/auth\/v1\/admin\/users\/(.+)$/);
    if (adminUser) return json({ id: adminUser[1], email: `${adminUser[1]}@test.local` });
    const sign = url.pathname.match(/^\/storage\/v1\/object\/sign\/([^/]+)$/);
    if (sign) {
      const reqBody = JSON.parse(init.body);
      calls.push({ method: 'SIGN', table: `storage:${sign[1]}`, body: reqBody });
      return json(
        reqBody.paths.map((p) => ({
          path: p,
          signedURL: `/object/sign/${sign[1]}/${p}?token=t${reqBody.expiresIn}`,
        }))
      );
    }
    // 버킷에서 지우기 — DELETE /storage/v1/object/<버킷> { prefixes }
    const bucketOnly = url.pathname.match(/^\/storage\/v1\/object\/([^/]+)$/);
    if (bucketOnly && init.method === 'DELETE') {
      const { prefixes } = JSON.parse(init.body);
      calls.push({ method: 'REMOVE', table: `storage:${bucketOnly[1]}`, body: { prefixes } });
      for (const p of prefixes) delete objects[`${bucketOnly[1]}/${p}`];
      return json(prefixes.map((name) => ({ name })));
    }
    const obj = url.pathname.match(/^\/storage\/v1\/object\/([^/]+)\/(.+)$/);
    // 버킷에 올리기 — POST /storage/v1/object/<버킷>/<경로>. 시험이 buckets 를 주면 거기 없는 버킷은 「없는 버킷」
    if (obj && init.method === 'POST') {
      const path = decodeURIComponent(obj[2]);
      calls.push({ method: 'UPLOAD', table: `storage:${obj[1]}`, path });
      if (buckets && !buckets.includes(obj[1]))
        return json({ statusCode: '404', error: 'Bucket not found', message: 'Bucket not found' }, 400);
      const type = new Headers(init.headers || {}).get('Content-Type') || '';
      objects[`${obj[1]}/${path}`] = { bytes: init.body, type };
      return json({ Key: `${obj[1]}/${path}` });
    }
    if (obj && (init.method || 'GET') === 'GET') {
      const key = `${obj[1]}/${decodeURIComponent(obj[2])}`;
      calls.push({ method: 'GET', table: `storage:${obj[1]}`, path: decodeURIComponent(obj[2]), auth });
      const o = objects[key];
      return o
        ? new Response(o.bytes, { status: 200, headers: { 'Content-Type': o.type } })
        : json({ statusCode: '404', error: 'not_found', message: 'Object not found' }, 400);
    }
    throw new Error(`fake: 모르는 주소 ${url}`);
  }

  return {
    db,
    calls,
    objects,
    fetch: fetchImpl,
    /** DB now() 를 옮긴다 (기한 시험) */
    setNow(ms) {
      now = ms;
    },
  };
}

/**
 * 워커로 한 번 부른다 — fetch 를 갈아 끼우고, 응답 뒤 일(waitUntil)까지 기다린다.
 * @returns {Promise<{ status, json, headers, bytes? }>}
 */
export async function callWorker(worker, fake, path, token, { method = 'GET', body, headers: extra = {} } = {}) {
  const original = globalThis.fetch;
  globalThis.fetch = fake.fetch;
  const later = [];
  try {
    const headers = { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...extra };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const r = await worker.fetch(
      new Request(`https://api.test${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      ENV,
      { waitUntil: (p) => later.push(p) }
    );
    await Promise.all(later);
    // 이미지 응답은 바이트 그대로 (GET /company/consults/:id/image)
    if ((r.headers.get('Content-Type') || '').startsWith('image/'))
      return { status: r.status, json: null, bytes: new Uint8Array(await r.arrayBuffer()), headers: r.headers };
    const text = await r.text();
    return { status: r.status, json: text ? JSON.parse(text) : null, headers: r.headers };
  } finally {
    globalThis.fetch = original;
  }
}

/** fetch 만 갈아 끼우고 fn 을 돌린다 (서비스 함수를 바로 부를 때) */
export async function withFetch(fake, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = fake.fetch;
  try {
    return await fn();
  } finally {
    globalThis.fetch = original;
  }
}

/** 쓰기 요청 (GET 빼고) */
export const writesOf = (fake) =>
  fake.calls.filter((c) => c.method !== 'GET' && c.method !== 'SIGN' && c.table !== 'project_events');

/** 가짜 버킷에 있는 파일 경로 (올리기 · 지우기 시험) */
export const objectsOf = (fake, bucket) =>
  Object.keys(fake.objects)
    .filter((k) => k.startsWith(bucket + '/'))
    .map((k) => k.slice(bucket.length + 1));
