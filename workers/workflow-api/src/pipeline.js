/**
 * 프로젝트 한 길 — 프로젝트의 「지금 단계」(step)와 「다음 할 일」(next)을 한 곳에서 정한다.
 * (2026-11-21 대표님 승인 계획 — 상담 → 설계 → 견적 → 계약 → 생산 → 설치 → A/S 가 단추 하나씩으로 이어지게)
 *
 * 순수 함수 둘뿐이다 — DB 를 읽지 않는다. 값(facts)은 부르는 쪽이 모아 넘긴다
 * (업체 프로젝트 목록 company-projects.js · 받은 일 company-inbox.js · 프로젝트 한 건).
 * 프로젝트 줄 · 「새로 생긴 일」 표 · 프로젝트 창이 같은 판정을 쓰므로 서로 어긋나지 않는다.
 *
 * 정한 것
 *   차례      설계 먼저 — 상담 → 실측 → 설계 → 견적(= 고객 확인서) → 계약(수주 · 계약금) → 생산 → 설치 → 끝(A/S)
 *   실측      상담 다음 · 설계 앞 (2026-11-21 대표님 「실측 일정을 잡아야 하고 설계 전에 이루어져야 함」 — 뒤 공정 2차).
 *             설계가 아직 없는 프로젝트는 「실측 일정 잡기」 → 「실측 완료 처리」 뒤에야 「설계 시작」이 다음 할 일이 된다.
 *             이미 설계(초안 포함)가 있는 프로젝트는 그대로 둔다 — 실측 단계로 되돌리지 않는다.
 *             DB 0079 전(visit_ready 가 아님)이면 지금처럼 상담 다음이 바로 「설계 시작」이다.
 *   막지 않는다 다음 할 일은 「추천」이다. 새로 막는 조건은 없다 — 지금 서버가 막는 것(승인된 확인서만 수주가 된다 등)만 그대로.
 *   직책 그대로 대표 · 실장만 하는 일(앱으로 보내기 · 입금 적기 · 제작 의뢰 …)은 allowed 로 알린다 — 화면이 「대표 · 실장이 합니다」를 적는다.
 *   단계 규칙   projects.js projectStage(상담 · 연출컷 · 설계 · 견적 · 수주 · 시공 완료) 위에 얹는다:
 *              연출컷만 있는 프로젝트는 지금처럼 「설계」, 플래너에 저장만 한 설계(초안)도 「설계」,
 *              팩토리가 받은 제작 의뢰로 생긴 프로젝트는 「생산」, 수주가 완료되면 「끝」(예전 메뉴는 설치에 계속 쌓였다).
 *
 * facts (모르는 값은 null · false · 0 으로 둔다)
 *   id · status(projects.status) · created_at · stage(projectStage)
 *   hold_until  보류(status on_hold)를 다시 볼 날 'YYYY-MM-DD' | null
 *   factory     다담 공장 · Expert · Agent 업체 (아니면 Manager 등급 = 가구설계 영업 사원 — 생산은 제작 의뢰로 넘긴다)
 *   born        팩토리가 받은 제작 의뢰로 생긴 프로젝트 (production_requests.factory_project_id)
 *   draft       이 프로젝트에 이어진 가장 새 플래너 초안 { id, created_by, updated_at } | null
 *   designs     이 프로젝트에 이어진 앱 설계 수 (앱으로 보낸 설계)
 *   quote       가장 새 살아 있는 고객 확인서(거두지 않았고 새 판에 밀리지 않은 것)
 *               { id, created_at, expires_at, first_viewed_at, view_count, decision, decided_at, total } | null   total = 고객 금액(totals.total) | null
 *   order       가장 새 취소 아닌 수주 { id, status, ordered_at, delivered_at, completed_at } | null
 *   dead_order  승인된 그 확인서의 수주가 취소됐다 (다시 만들 수 없다 — 문서 하나에 수주 하나)
 *   deposit     'paid'(계약금 줄이 입금됨) | 'unpaid'(계약금 줄이 있는데 아직) | null(계약금 줄이 없다)
 *   balance     'paid' | 'unpaid'(완료된 수주에 아직 안 받은 잔금 줄이 있다) | null(잔금 줄이 없다 — 묻지 않는다)
 *   request     Manager 업체의 가장 새 제작 의뢰(거둔 것 빼고) { id, status, status_at, work_stage?, stage_at? } | null
 *               work_stage — 받은 팩토리의 진행 단계 (DB 0097, null = 받음). 칸이 없으면(0097 전) 값 자체가 없다(undefined) → 예전 그대로
 *   install     그 수주 설계에 취소 아닌 설치 일정이 있다 (true · false, 묻지 않았으면 null · undefined)
 *               받은 팩토리 따라가기(영업 사원이 정한 설치 날)와 「설치로 넘기기」 앞 「설치일 정하기」(false 일 때만)에 쓴다
 *   people      작업자를 쓰는 팩토리다 (다담 공장 · active Agent) — 「작업 배정」을 낼 수 있다
 *   work        그 프로젝트에 끝나지 않은 작업(work_jobs)이 있다 (모르면 undefined)
 *   reported    완료된 그 수주에 설치 완료 보고가 있다 (모르면 undefined)
 *   work_stage  팩토리가 받은 의뢰로 생긴 프로젝트(born)의 진행 단계 (DB 0097) · stage_at. 0097 전이면 undefined → 예전 그대로
 *   pending     대표 승인을 기다리는 수주 요청 { order_id, kind } | null (걸려 있는 동안 수주 상태를 못 바꾼다)
 *   as_open     처리 중인 A/S 접수 수
 *   visit_ready 실측 일정 표가 있다 (DB 0079) — 아니면 실측 단계 없이 지금처럼
 *   visit       지금의 실측 { id, status: scheduled | done, scheduled_at, done_at } | null (취소한 것은 없는 것)
 *   assignee_id 그 프로젝트의 담당자 (실측은 대표 · 실장 · 담당자가 잡고 끝낸다)
 * viewer { role: owner | manager | staff | null, user_id }
 *
 * 제작 의뢰 곁줄 request_note (2026-12-03 전체 워크플로우 잇기 2차)
 *   영업 사원(Manager 업체)은 계약 전에도 제작 의뢰를 낸다 (2026-12-02 — 팩토리가 미리 받아 본다). 그동안 프로젝트 줄은
 *   견적 · 계약 일만 보여 의뢰가 어디쯤인지 보이지 않았다. 이제
 *     · 본사 추천이 왔으면(recommended) 수주가 없어도 「팩토리 고르기」가 다음 할 일이다 (답 기한이 있다)
 *     · 그 밖에 의뢰가 남을 기다리면(본사 차례 · 팩토리 답 기다림 · 제작 대기) 다음 할 일은 내 일(견적 · 계약 · 계약금) 그대로 두고
 *       next.request_note = { key, label, since, until } 로 곁에 한 줄 적는다 — 내 일을 가리지 않는다
 *       (예전에는 계약금 전 「팩토리 답 기다림」이 「계약금 입금 적기」에 가려 보이지 않았다).
 *   until 은 팩토리 답 기한 — 고른 때 + ASSIGNMENT_TTL_HOURS (production-requests/common.js OFFER_TTL_HOURS 와 같다)
 *
 * 받은 팩토리 따라가기 (2026-12-03 대표님 답 — 전체 워크플로우 3차, DB 0097)
 *   제작 의뢰를 받은 팩토리가 설치까지 한다. 영업 사원 수주는 팩토리 단계를 따라 서버가 옮긴다 (production-requests/stage.js).
 *   그래서 받은 의뢰(accepted)가 있는 영업 사원 수주에는 「생산 시작 · 설치로 넘기기 · 설치 완료 처리」 단추를 내지 않고
 *   팩토리 단계를 글로 적는다 — 팩토리 생산 준비 · 생산 중 · 출고 · 설치 준비 · 설치 완료 · 완료 보고 기다림.
 *   설치 날은 영업 사원이 정한다 — 설치 일정이 아직 없으면(설치 완료 전) 「설치일 정하기」(수주 창의 설치 칸)가 다음 할 일.
 *   완료 보고(done)까지 왔는데 수주가 아직 완료가 아니면(맞추기 실패) 예전 단추로 돌아간다 — 영업 사원이 마무리할 수 있게.
 *   팩토리 쪽(받은 의뢰로 생긴 프로젝트)은 단계를 따라 「생산 시작 → 출고 → 설치 완료 → 완료 보고 올리기」(제작 의뢰함 p-make).
 *
 * 본선 빈칸 (2026-12-04 전체 워크플로우 4차 — 공장이 직접 하는 길)
 *   작업 배정   생산 중(in_production)인 수주인데 그 프로젝트에 끝나지 않은 작업(work_jobs — 끝 · 마감 · 취소 아닌 것)이 없으면
 *              작업자를 쓰는 팩토리(다담 공장 · active Agent — work-shifts.js canHoldPeople)는 「작업 배정」이 먼저다 (대표 · 실장).
 *              facts.people = 작업자를 쓰는 팩토리 · facts.work = 끝나지 않은 작업이 있다 (모르면 undefined → 예전 그대로).
 *              Expert 팩토리 · 영업 사원은 예전 그대로.
 *   설치일 먼저 「설치로 넘기기」 앞에 그 수주 설계의 설치 일정(취소 아닌 installation)이 없으면 「설치일 정하기」 (install === false 일 때만).
 *   완료 보고   완료된 · 설치 중인 수주에 설치 완료 보고(order_reports install_done)가 없으면 잔금보다 먼저 「완료 보고」 — 수주 창의 보고 칸.
 *              설치 중인 수주는 보고 → 잔금이 끝나면 저절로 완료된다 (2026-12-08 대표님 — src/order-auto.js).
 *              보고는 대표 · 실장 · 그 프로젝트 담당자 (order-reports.js canReport). facts.reported (모르면 undefined → 예전 그대로).
 *              받은 팩토리가 설치를 마친 영업 사원 수주(완료 보고 기다림)는 팩토리가 보고한다 — 「완료 보고 기다림」 글 그대로.
 */

import { ASSIGNMENT_TTL_HOURS } from './distribution/rules.js';

/** 지금 단계 — 왼쪽 메뉴 줄 · 단계 띠가 쓰는 값 (done = 끝난 것, 세지 않는다) */
export const STEPS = Object.freeze(['consult', 'measure', 'design', 'quote', 'contract', 'make', 'install', 'done']);
export const STEP_LABEL = Object.freeze({
  consult: '상담',
  measure: '실측',
  design: '설계',
  quote: '견적',
  contract: '계약',
  make: '생산',
  install: '설치',
  done: '끝',
});

/** 다음 할 일 글 (key → 화면 글). 화면은 이 글을 그대로 적는다 */
export const NEXT_LABEL = Object.freeze({
  approve: '요청 승인 · 반려',
  approval: '대표 승인 기다림',
  measure_plan: '실측 일정 잡기',
  measure_wait: '실측 예정',
  measure_done: '실측 완료 처리',
  design_start: '설계 시작',
  design: '설계 이어서',
  quote: '견적 내기',
  customer: '고객 답 기다림',
  requote_expired: '견적 기한 지남 — 다시 내기',
  requote_rejected: '설계 고쳐 다시 견적',
  order: '계약 만들기',
  order_dead: '취소된 계약 — 계약 화면에서 확인',
  deposit: '계약금 입금 적기',
  produce: '생산 시작',
  request: '제작 의뢰 보내기',
  hq: '본사 추천 기다림',
  choose: '팩토리 고르기',
  factory: '팩토리 답 기다림',
  start: '제작 시작(계약금 완료)', // 팩토리가 미리 받은 의뢰(제작 대기)를 계약금 뒤에 정식 의뢰로 (2026-12-02 대표님, DB 0088)
  factory_design: '받은 설계 열기',
  make: '생산 화면 열기', // DB 0097 전 — 받은 의뢰 프로젝트
  // 받은 팩토리 따라가기 (DB 0097) — 영업 사원 쪽은 글로, 설치 날만 영업 사원이 정한다
  // 영업 사원이 보는 글이라 「제작」 (2026-12-04 4차 — 팩토리 쪽 글은 「생산」 그대로)
  install_date: '설치일 정하기',
  factory_ready: '팩토리 제작 준비',
  factory_making: '팩토리 제작 중',
  factory_shipped: '팩토리 출고 · 설치 준비',
  factory_report: '설치 완료 · 완료 보고 기다림',
  // 받은 팩토리 쪽 — 제작 의뢰함(p-make)의 단계 단추
  stage_make: '생산 시작',
  stage_ship: '출고',
  stage_install: '설치 완료',
  stage_report: '완료 보고 올리기',
  assign_work: '작업 배정', // 생산 중인데 작업이 없다 — 작업자를 쓰는 팩토리 (2026-12-04 4차)
  deliver: '설치로 넘기기', // 생산이 끝나 설치 기사가 싣고 간다 (2026-12-02 대표님 — 예전 「배송으로 넘기기」)
  complete: '설치 완료 처리',
  report: '완료 보고', // 완료된 수주에 설치 완료 보고가 없다 — 잔금보다 먼저 (2026-12-04 4차)
  balance: '잔금 입금 적기',
  hold_due: '보류 — 다시 볼 날입니다',
  as: 'A/S 접수 보기',
  held: '팩토리가 미리 받음 — 계약금 뒤 제작 시작', // 곁줄만 (request_note)
});

const MONEY_ROLES = ['owner', 'manager']; // 대표 · 실장 (supabase.js MONEY_ROLES 와 같다 — 등급 Manager 와 다른 말이다)
/** 본사 차례인 제작 의뢰 상태 (production-requests/common.js HQ_TURN 과 같다) */
const REQUEST_HQ_TURN = ['submitted', 'recommending', 'declined', 'expired'];

/** 보류 — 살아 있는 프로젝트다. 단계는 멈춘 자리 그대로 두고(어디서 멈췄는지 보이게) 다음 할 일만 없앤다 */
const HELD = 'on_hold';
const KST_MS = 9 * 3600 * 1000;

const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const str = (v) => (typeof v === 'string' && v ? v : null);

/**
 * 영업 사원 수주를 받은 팩토리가 이끄나 — 받은(accepted) 제작 의뢰이고 진행 단계 칸이 있다(DB 0097) → 그 의뢰 | null.
 * 완료 보고(done)까지 끝났으면 이끄는 일은 끝났다 (null — 수주가 덜 옮겨졌으면 예전 단추로 마무리).
 */
function factoryLed(f) {
  const request = !f.factory ? obj(f.request) : null;
  if (!request || request.status !== 'accepted' || request.work_stage === undefined) return null;
  return request.work_stage === 'done' ? null : request;
}
/** 한국 날짜 'YYYY-MM-DD' */
const kstDay = (ms) => new Date(ms + KST_MS).toISOString().slice(0, 10);

/**
 * 지금 단계.
 * 위에서부터 먼저 맞는 것 — 끝남 · 수주 상태 · 받은 제작 의뢰 · 견적 · 설계 · 실측 · 상담.
 */
export function stepOf(facts) {
  const f = obj(facts) || {};
  if (f.status && f.status !== 'active' && f.status !== HELD) return 'done';
  const order = obj(f.order);
  if (order) {
    if (order.status === 'completed') return 'done';
    // 받은 팩토리가 출고한 뒤면 「설치」 (수주 맞추기가 빠졌어도 팩토리 단계를 따라간다)
    const led = factoryLed(f);
    if (led && (led.work_stage === 'shipped' || led.work_stage === 'installed')) return 'install';
    if (order.status === 'delivered') return 'install';
    if (order.status === 'in_production') return 'make';
    // 접수 — 영업 사원(Manager 업체)의 제작 의뢰는 제작이 시작된 뒤(받음 accepted)에 「생산」.
    //   계약금만 들어오고 제작 시작 전이면 아직 「계약」 (2026-12-05 리허설 F35 — 전에는 계약금이 들어오면 「생산」이었다)
    const request = !f.factory ? obj(f.request) : null;
    return request && request.status === 'accepted' ? 'make' : 'contract';
  }
  if (f.stage === 'installed') return 'done';
  if (f.born) {
    // 받은 팩토리의 진행 단계 (DB 0097) — 설치 완료면 「설치」, 완료 보고면 「끝」. 0097 전이면 예전 그대로 「생산」
    if (f.work_stage === 'installed') return 'install';
    if (f.work_stage === 'done') return 'done';
    return 'make';
  }
  if (obj(f.quote) || f.stage === 'quote') return 'quote';
  if (f.designs > 0 || obj(f.draft) || f.stage === 'design' || f.stage === 'render') return 'design';
  // 실측 — 일정을 잡았거나 끝냈으면 「실측」 (설계가 생기면 위에서 「설계」로 넘어간다)
  if (f.visit_ready && obj(f.visit)) return 'measure';
  return 'consult';
}

/** 플래너로 가는 글표 — 초안이 있으면 그 초안, 없으면 프로젝트 번호로 새 설계 */
function plannerGo(f) {
  const draft = obj(f.draft);
  if (draft && str(draft.id)) return `planner?draft=${draft.id}`;
  return str(f.id) ? `planner?project=${f.id}` : 'p-design';
}

/** 제작 의뢰 곁줄 — 의뢰가 남을 기다리는 동안 (본사 차례 · 팩토리 답 기다림 · 제작 대기) | null */
export function requestNote(facts) {
  const f = obj(facts) || {};
  if (f.factory) return null;
  const request = obj(f.request);
  if (!request) return null;
  const order = obj(f.order);
  // 생산이 시작된 뒤에는 곁줄이 없다 (수주 단계가 말해 준다)
  if (order && order.status !== 'confirmed') return null;
  const since = str(request.status_at);
  if (REQUEST_HQ_TURN.includes(request.status)) return { key: 'hq', label: NEXT_LABEL.hq, since, until: null };
  if (request.status === 'chosen') {
    const at = Date.parse(since || '');
    const until = Number.isFinite(at) ? new Date(at + ASSIGNMENT_TTL_HOURS * 3600000).toISOString() : null;
    return { key: 'factory', label: NEXT_LABEL.factory, since, until };
  }
  if (request.status === 'held') return { key: 'held', label: NEXT_LABEL.held, since, until: null };
  return null;
}

/** 다음 할 일이 의뢰 그 자체면 곁줄을 붙이지 않는다 */
const REQUEST_KEYS = ['request', 'hq', 'choose', 'factory', 'start'];

/**
 * 다음 할 일 — { key, label, go, act?, wait, since, allowed, views?, request_note? } | null(할 일 없음 — 끝난 프로젝트).
 *   go      어디로 — 화면 이름(p-quote · p-make · p-contract · p-as · p-design) · planner?project=<id> · planner?draft=<id> · order:<수주 id> ·
 *           sheet(그 프로젝트의 창 — 보류를 다시 볼 날) · visit(그 프로젝트 줄의 실측 칸).
 *           주소는 화면이 만든다 (서버는 앱 주소를 모른다).
 *   act     그 자리에서 하는 일 — { kind: 'order', document_id, total? } (계약 만들기 = POST /documents/:id/order, total = 고객 금액 — 확인 창이 적는다) ·
 *           { kind: 'visit_done' } (실측 완료 처리 = PATCH /company/projects/:id/visit) ·
 *           { kind: 'work' } (작업 배정 — 그 프로젝트의 「작업 배정」 칸. go 는 수주 창이다) ·
 *           { kind: 'start', request_id } (제작 시작 = POST /production-requests/:id/start — 2026-12-05 리허설 F34)
 *   at      그 일의 날짜 · 시각 (실측 예정 · 실측 완료 처리 — 화면이 「실측 11.25 14:00 예정」을 적는다)
 *   wait    남(고객 · 대표 · 본사 · 팩토리)을 기다리는 중 — 단추가 아니라 글로 적는다
 *   since   이 상태가 시작된 때 (모르면 null) — 화면이 「N일째」를 적는다
 *   allowed 보는 사람이 할 수 있나 — 아니면 「대표 · 실장이 합니다」 (wait 이면 뜻 없음)
 */
export function nextStep(facts, viewer, nowMs = Date.now()) {
  const n = coreStep(facts, viewer, nowMs);
  if (!n || REQUEST_KEYS.includes(n.key)) return n;
  const note = requestNote(facts);
  return note ? { ...n, request_note: note } : n;
}

function coreStep(facts, viewer, nowMs) {
  const f = obj(facts) || {};
  const v = obj(viewer) || {};
  const manage = MONEY_ROLES.includes(v.role);

  const make = (key, go, extra = {}) => ({
    key,
    label: NEXT_LABEL[key],
    go,
    wait: false,
    since: null,
    allowed: true,
    ...extra,
  });

  // 보류 — 할 일은 없다. 다시 볼 날(한국 날짜)이 됐으면 그것만 알린다 (프로젝트 창에서 다시 진행 · 계속 보류)
  if (f.status === HELD) {
    const until = str(f.hold_until);
    return until && until <= kstDay(nowMs) ? make('hold_due', 'sheet', { since: until }) : null;
  }
  if (f.status && f.status !== 'active') return null;

  // 0) 대표 승인이 걸려 있으면 그것부터 — 걸려 있는 동안 수주 상태를 아무도 못 바꾼다
  const pending = obj(f.pending);
  if (pending && str(pending.order_id)) {
    const go = `order:${pending.order_id}`;
    return v.role === 'owner'
      ? make('approve', go, { since: str(pending.created_at) })
      : make('approval', go, { wait: true, since: str(pending.created_at), allowed: false });
  }

  // 1) 수주가 있다 — 계약 · 생산 · 설치
  const order = obj(f.order);
  if (order && str(order.id)) {
    const go = `order:${order.id}`;
    if (order.status === 'completed' || f.stage === 'installed') {
      // 고객이 기다리는 A/S 가 먼저다
      if (f.as_open > 0 && f.factory) return make('as', 'p-as');
      const done = factoryLed(f);
      // 설치 완료 보고가 아직 없다 — 잔금보다 먼저 (2026-12-04 4차). 수주 창의 보고 칸 · 대표 · 실장 · 그 프로젝트 담당자.
      //   받은 팩토리가 설치를 마친 수주는 팩토리가 보고한다 — 기다림 글
      if (order.status === 'completed' && f.reported === false) {
        if (done && done.work_stage === 'installed')
          return make('factory_report', go, { wait: true, since: str(done.stage_at), allowed: false });
        const mine = !!v.user_id && f.assignee_id === v.user_id;
        return make('report', go, { since: str(order.completed_at), allowed: manage || mine });
      }
      // 설치는 끝났는데 안 받은 잔금 줄이 남았다 — 수주 창의 수금 칸으로 (2026-11-21 뒤 공정. 잔금 줄이 없으면 묻지 않는다)
      if (f.balance === 'unpaid') return make('balance', go, { since: str(order.completed_at), allowed: manage });
      // 받은 팩토리가 설치를 마쳤다 — 완료 보고를 기다린다 (DB 0097)
      if (done && done.work_stage === 'installed')
        return make('factory_report', go, { wait: true, since: str(done.stage_at), allowed: false });
      return null;
    }
    // 받은 팩토리가 이끄는 수주 (DB 0097) — 생산 · 설치 단추 대신 팩토리 단계를 글로. 설치 날은 영업 사원이 정한다
    const led = factoryLed(f);
    if (led) {
      const stage = led.work_stage || null;
      const since = str(led.stage_at) || str(led.status_at);
      // 계약금이 비었으면 예전처럼 그것부터 (접수 상태일 때만 — 팩토리 단계가 수주를 옮기려면 계약금이 있어야 한다)
      if (order.status === 'confirmed' && f.deposit !== 'paid')
        return make('deposit', go, { since: str(order.ordered_at), allowed: manage });
      if (stage === 'installed') return make('factory_report', go, { wait: true, since, allowed: false });
      if (!f.install) return make('install_date', go, { since, allowed: manage });
      const key = stage === 'shipped' ? 'factory_shipped' : stage === 'in_production' ? 'factory_making' : 'factory_ready';
      return make(key, go, { wait: true, since, allowed: false });
    }
    if (order.status === 'delivered') {
      // 설치 중 — 완료는 일어난 일로 저절로 된다 (2026-12-08 대표님 「설치 완료 보고 + 잔금 → 완료」, src/order-auto.js).
      //   그래서 남은 일을 차례로: 설치 완료 보고 → 잔금 입금 적기. 둘 다 모르거나 끝났으면 예전 단추 「설치 완료 처리」
      const since = str(order.delivered_at);
      if (f.reported === false) {
        const mine = !!v.user_id && f.assignee_id === v.user_id;
        return make('report', go, { since, allowed: manage || mine });
      }
      if (f.balance === 'unpaid') return make('balance', go, { since, allowed: manage });
      return make('complete', go, { since });
    }
    if (order.status === 'in_production') {
      // 작업자를 쓰는 팩토리인데 끝나지 않은 작업이 없다 — 「작업 배정」부터 (대표 · 실장, 2026-12-04 4차).
      //   앱의 다음 할 일 단추가 아직 작업 배정 칸을 열지 못해 가는 곳은 수주 창 — act.kind 'work' 는 화면이 칸을 열 때 쓸 표시
      if (f.people === true && f.work === false)
        return make('assign_work', go, { act: { kind: 'work' }, allowed: manage });
      // 설치 일정이 없으면 「설치일 정하기」가 「설치로 넘기기」보다 먼저 (묻지 않았으면 — null · undefined — 예전 그대로)
      if (f.install === false) return make('install_date', go, { allowed: manage });
      return make('deliver', go);
    }
    // 접수(confirmed)
    const request = !f.factory ? obj(f.request) : null;
    // 영업 사원 — 본사 추천이 왔으면 고르기가 먼저다 (답 기한이 있다)
    if (request && request.status === 'recommended')
      return make('choose', 'p-make', { since: str(request.status_at), allowed: manage });
    if (f.deposit !== 'paid')
      return make('deposit', go, { since: str(order.ordered_at), allowed: manage });
    if (f.factory) return make('produce', go);
    if (!request) return make('request', 'p-make', { allowed: manage });
    if (request.status === 'chosen')
      return make('factory', 'p-make', { wait: true, since: str(request.status_at), allowed: false });
    // 제작 대기 — 팩토리가 미리 받았고 계약금도 들어왔다 (계약금 전이면 위에서 「계약금 입금 적기」가 먼저 나온다)
    if (request.status === 'held')
      return make('start', 'p-make', {
        since: str(request.status_at),
        allowed: manage,
        // 할 일 줄에서 바로 묻고 보낸다 — POST /production-requests/:id/start (2026-12-05 리허설 F34)
        ...(str(request.id) ? { act: { kind: 'start', request_id: request.id } } : {}),
      });
    if (request.status === 'accepted') return make('produce', go, { since: str(request.status_at) });
    if (REQUEST_HQ_TURN.includes(request.status))
      return make('hq', 'p-make', { wait: true, since: str(request.status_at), allowed: false });
    return make('request', 'p-make', { allowed: manage });
  }

  // 1-2) 영업 사원 — 계약 전에 낸 의뢰에 본사 추천이 왔다: 고르기가 먼저다 (답 기한이 있다, 2026-12-03)
  const early = !f.factory ? obj(f.request) : null;
  if (early && early.status === 'recommended')
    return make('choose', 'p-make', { since: str(early.status_at), allowed: manage });

  // 2) 팩토리가 받은 제작 의뢰로 생긴 프로젝트 — 받은 설계를 열어 앱으로 보내고(지시서), 생산 화면으로
  if (f.born) {
    const stage = f.work_stage;
    // DB 0097 전 — 예전 그대로 (받은 설계 열기 → 생산 화면 열기)
    if (stage === undefined) {
      if (!(f.designs > 0)) return make('factory_design', plannerGo(f), { allowed: manage });
      return make('make', 'p-make');
    }
    if (stage === 'done') return null;
    if (!stage && !(f.designs > 0)) return make('factory_design', plannerGo(f), { allowed: manage });
    const since = str(f.stage_at);
    // 설치 완료 — 완료 보고는 대표 · 실장 · 그 프로젝트 담당자 (production-requests/stage.js)
    if (stage === 'installed') {
      const mine = !!v.user_id && f.assignee_id === v.user_id;
      return make('stage_report', 'p-make', { since, allowed: manage || mine });
    }
    const key = !stage ? 'stage_make' : stage === 'in_production' ? 'stage_ship' : 'stage_install';
    return make(key, 'p-make', { since, allowed: manage });
  }

  // 3) 견적(고객 확인서)이 나갔다
  const quote = obj(f.quote);
  if (quote && str(quote.id)) {
    if (quote.decision === 'approved') {
      if (f.dead_order)
        return make('order_dead', 'p-contract', { wait: true, since: str(quote.decided_at), allowed: false });
      return make('order', 'p-quote', {
        act: Number.isFinite(quote.total)
          ? { kind: 'order', document_id: quote.id, total: quote.total }
          : { kind: 'order', document_id: quote.id },
        since: str(quote.decided_at),
      });
    }
    if (quote.decision === 'rejected')
      return make('requote_rejected', plannerGo(f), { since: str(quote.decided_at), allowed: manage });
    const expires = Date.parse(quote.expires_at);
    if (Number.isFinite(expires) && expires <= nowMs)
      return make('requote_expired', plannerGo(f), { since: str(quote.expires_at), allowed: manage });
    return make('customer', 'p-quote', {
      wait: true,
      since: str(quote.created_at),
      allowed: false,
      views: Number.isInteger(quote.view_count) && quote.view_count > 0 ? quote.view_count : 0,
    });
  }

  // 4) 앱으로 보낸 설계가 있다 — 견적(확인서)을 낸다. 플래너 설계면 그 초안, 아니면(PC 상세설계) 설계 화면
  if (f.designs > 0) {
    const draft = obj(f.draft);
    return make('quote', draft ? plannerGo(f) : 'p-design', { allowed: manage });
  }

  // 5) 플래너에 저장만 한 설계 — 이어서 (고치는 것은 만든 사람 · 대표 · 실장)
  const draft = obj(f.draft);
  if (draft && str(draft.id)) {
    const mine = !!v.user_id && draft.created_by === v.user_id;
    return make('design', plannerGo(f), { since: str(draft.updated_at), allowed: manage || mine });
  }

  // 6) 아직 설계가 없다 — 실측부터 (2026-11-21 대표님 「실측 일정을 잡아야 하고 설계 전에 이루어져야 함」).
  //    실측을 끝내야 「설계 시작」이 다음 할 일이 된다. 실측은 대표 · 실장 · 그 프로젝트의 담당자가 잡고 끝낸다
  if (f.visit_ready) {
    const visit = obj(f.visit);
    const can = manage || (!!v.user_id && f.assignee_id === v.user_id);
    if (!visit) return make('measure_plan', 'visit', { since: str(f.created_at), allowed: can });
    if (visit.status !== 'done') {
      const at = str(visit.scheduled_at);
      const when = Date.parse(at || '');
      // 실측 날(한국 날짜) 전에는 기다림 — 그날부터 「실측 완료 처리」
      if (Number.isFinite(when) && kstDay(when) > kstDay(nowMs))
        return make('measure_wait', 'visit', { wait: true, allowed: false, at });
      return make('measure_done', 'visit', {
        act: { kind: 'visit_done' },
        since: at,
        allowed: can,
        at,
      });
    }
    return make('design_start', plannerGo(f), { since: str(visit.done_at) });
  }

  // 7) 실측 단계가 아직 없다 (DB 0079 전) — 설계 시작 (플래너가 이 프로젝트로 열린다)
  return make('design_start', plannerGo(f), { since: str(f.created_at) });
}
