/**
 * 앱 알림 글 — 모든 알림의 제목 · 본문 · 열 곳을 이 파일 하나에서 정한다.
 *
 * 넣지 않는 것: 고객 이름 · 전화 · 주소 · 금액 · 설계 제목(제목에 이름이 들어갈 수 있다).
 *   새 상담 배정(consult_assigned)만 품목 · 시/군/구를 싣는다 — 정해진 목록 · 모양에 맞는 값만.
 *   장부 알림(ledger_*)은 사진 수만 싣는다 — 금액 · 상호 · 메모 · 돌려보낸 이유는 없다.
 * 수주 번호는 서버가 만든 모양(SO-YYYYMMDD-XXXX: 날짜 + 설계 id 앞 4자, 겹쳤으면 뒤에 -순번)일 때만 싣는다 (safeOrderNo).
 * 열 곳은 앱 안(/segan/…)만 — DB 도 ^/segan/ 만 받는다.
 *
 * 다른 워커가 같은 글을 따로 들고 있다 (서로 import 하지 않는다 — 워커마다 따로 배포된다):
 *   workers/account-api/src/push-outbox.js  업체 신청 (partner_application) · 사업자등록증 검토 (biz_cert_review · biz_cert_decided)
 *                                            · 대표 넘겨받음 (owner_transferred)
 *   workers/payments-api/src/push-outbox.js 결제 실패 · 업체 정지 (billing_failed · company_suspended) · 무료가 곧 끝남 (trial_ending)
 *                                            · 크레딧 자동충전 · 멈춤 · 충전 기간 (topup_charged · topup_auto_stopped · topup_expiring)
 * 시험이 이 파일과 같은지 본다 — 글을 바꾸면 세 곳을 같이 바꾼다.
 */

/**
 * DB notification_outbox_kind_check 의 종류 (작업자 넷은 0023, 장부 둘 · 아침 브리핑 assistant_brief 는 0030,
 * 장부 알림 ledger_notice 는 0033, A/S 접수 as_request 는 0045, 제작 의뢰 셋 production_* 은 0050,
 * 제작 의뢰 거둠 production_cancelled 는 0053, 팩토리 대표 · 실장에게 가는 작업자 알림 셋 work_link_request ·
 * work_reply · work_report 는 0064, 설계 저장 · 학습 길 점검이 막힌 날 system_check_failed 는 0067, 밴드 만들기 요청 stock_band_low 는 0074,
 * 사업자등록증 · 첫 달 무료 셋 trial_ending · biz_cert_review · biz_cert_decided 는 0077).
 */
export const NOTIFICATION_KINDS = Object.freeze([
  'order_request',
  'order_request_decided',
  'confirmation_decided',
  'partner_application',
  'billing_failed',
  'company_suspended',
  'consult_assigned',
  'work_invited',
  'work_registration',
  'work_assigned',
  'work_schedule',
  'ledger_pending',
  'ledger_returned',
  'ledger_notice',
  'assistant_brief',
  'as_request',
  'production_recommended',
  'production_offered',
  'production_answered',
  'production_cancelled',
  'work_link_request',
  'work_reply',
  'work_report',
  'system_check_failed',
  'stock_band_low',
  'trial_ending',
  'biz_cert_review',
  'biz_cert_decided',
  // 0082 (2026-11-23 뒤 공정 3차) — 영업 사원 업체 수주의 A/S 를 만든 팩토리가 받는다 · 고객이 설치 날을 바꿔 달라고 했다
  'as_factory',
  'install_change',
  // 0095 (2026-12-03 크레딧 충전 6단계) — 자동충전했다 · 자동충전을 멈췄다 · 충전 크레딧이 30일 뒤 끝난다 (업체 없이 그 사람에게)
  'topup_charged',
  'topup_auto_stopped',
  'topup_expiring',
  // 0097 (2026-12-03 전체 워크플로우 3차) — 받은 팩토리의 진행 단계 → 영업 사원 · 영업 사원이 정한 설치 날 → 받은 팩토리
  'production_stage',
  'production_install',
  // 0099 (2026-12-04 전체 워크플로우 4차) — 실측 일정이 잡힘 · 바뀜 · 내일 실측 → 그 실측을 갈 구성원(없으면 프로젝트 담당자)
  'measure_visit',
  // 0101 (2026-12-07 대표님 5차 리허설 D5 「고객에게도 앱 알림」) — 확인서 옴 · 설치 날 · 완료 보고 · A/S 받음 · 끝 → 고객 (업체 없이)
  'customer_update',
  // 0111 (2026-12-10 대표님 r9 「대표 넘기기 — 받는 분에게 알림」) — 팩토리 대표를 넘겨받았다 → 받은 사람 (그 팩토리)
  'owner_transferred',
]);

/** 작업자 알림 — 업체 없이(company_id 비움) 넣고 업체 없는 기기로 간다 (DB notification_outbox_company_check, 0023) */
export const WORK_NOTIFICATION_KINDS = Object.freeze(['work_invited', 'work_registration', 'work_assigned', 'work_schedule']);

/**
 * 올린 사람에게 가는 알림 (0077) — 업체 없이(company_id 비움) 넣는다 (올린 사람에게 업체가 아직 없다, DB notification_outbox_company_check).
 *   biz_cert_decided  사업자등록증 본사 검토 결과 (승인 · 반려). 그 사람의 기기 모두로 간다 (sender.js)
 */
export const PERSON_NOTIFICATION_KINDS = Object.freeze(['biz_cert_decided', 'topup_charged', 'topup_auto_stopped', 'topup_expiring', 'customer_update']);

/** 고객 — 앱 「내 프로젝트」 (customer_update, 0101) */
export const CUSTOMER_PROJECTS_URL = '/segan/me.html#projects-mine';
/** 고객 — 앱 「A/S 접수」 */
export const CUSTOMER_AS_URL = '/segan/me.html#as-mine';

/** 구독 › 크레딧 충전 (자동충전 · 충전 내역) */
export const TOPUP_URL = '/segan/plans.html#topup';
/** 자동충전 한 달 상한 (payments-api src/auto-topup.js AUTO_MONTH_LIMIT 와 같다 — 약관 초안 제7조의3) */
export const TOPUP_AUTO_LIMIT = 3;

/**
 * 팩토리 대표 · 실장에게 가는 작업자 알림 (0064) — 업체 칸이 있어야 한다. 받는 사람은 그 팩토리의 대표 · 실장 (sender.js).
 *   work_link_request  작업자가 연결을 신청함      work_reply  배정을 수락 · 거절 · 포기함      work_report  완료 · 문제를 보고함
 */
export const WORK_MANAGER_KINDS = Object.freeze(['work_link_request', 'work_reply', 'work_report']);

/** 글자 수 상한 (DB notification_outbox_text_check · url_check 와 같다, 코드 포인트로 센다) */
export const TITLE_MAX = 60;
export const BODY_MAX = 160;
export const URL_MAX = 300;

/** 내 정보 › 업체 (결제 관리 · 신청 · 요청이 모두 여기서 이어진다) */
export const PARTNER_URL = '/segan/me.html#partner';
/**
 * 프로젝트 관리 › 견적 — 고객이 확인서(= 견적서)에 답했을 때,
 * 프로젝트 관리 › 계약 — 수주 승인 요청 · 결과 (「대표 승인 기다림」이 수주 표에 있다).
 * 2026-11-21 대표님 「프로젝트 한 길」 — 예전에는 셋 다 내 팩토리 화면(#partner)을 열어 거기서 다시 찾아가야 했다.
 */
export const QUOTES_URL = '/segan/me.html#p-quote';
export const CONTRACTS_URL = '/segan/me.html#p-contract';

/** 서버가 만드는 수주 번호 (orders.js buildOrderNo — 'SO-' + 날짜 8자리 + 설계 id 앞 4자, 번호가 겹쳤으면 뒤에 '-순번') */
const ORDER_NO_RE = /^SO-\d{8}-[0-9A-F]{4}(-\d{1,2})?$/;

/** 개인정보가 없는 수주 번호만 — 아니면 null */
export function safeOrderNo(v) {
  return typeof v === 'string' && ORDER_NO_RE.test(v) ? v : null;
}

/** 대표 승인이 필요한 수주 요청 종류 (order-events.js EVENT_KIND_LABELS 의 revive · revert) */
export const ORDER_REQUEST_LABELS = Object.freeze({
  revive: '되살리기',
  revert: '완료 되돌리기',
});

const orderPart = (orderNo) => {
  const no = safeOrderNo(orderNo);
  return no ? `수주 ${no}` : '수주';
};

/** 승인 요청 — 대표에게. { eventKind: revive | revert, orderNo } */
function orderRequest({ eventKind, orderNo } = {}) {
  const label = ORDER_REQUEST_LABELS[eventKind];
  if (!label) return null;
  return { title: '승인 요청', body: `${orderPart(orderNo)} ${label} 요청이 왔습니다. 확인해 주세요.`, url: CONTRACTS_URL };
}

/** 요청 결과 — 요청한 사람에게. { eventKind, orderNo, approved } */
function orderRequestDecided({ eventKind, orderNo, approved } = {}) {
  const label = ORDER_REQUEST_LABELS[eventKind];
  if (!label || typeof approved !== 'boolean') return null;
  return {
    title: '요청 결과',
    body: `${orderPart(orderNo)} ${label} 요청이 ${approved ? '승인' : '반려'}되었습니다.`,
    url: CONTRACTS_URL,
  };
}

/** 고객 확인서 결정 — 설계 업체에. { approved } (설계 제목 · 고객 이름은 싣지 않는다) */
function confirmationDecided({ approved } = {}) {
  if (typeof approved !== 'boolean') return null;
  return {
    title: '고객 확인서',
    body: approved ? '고객이 확인서를 승인했습니다.' : '고객이 확인서 수정을 요청했습니다.', // 「반려」는 업체 말 (2026-12-05 리허설 F04)
    url: QUOTES_URL,
  };
}

/** 업체 신청 — 신청한 사람에게. { status: meeting | approved | held, upgrade, rescheduled } */
function partnerApplication({ status, upgrade = false, register = false, rescheduled = false } = {}) {
  // 회사 등록 요청(kind register — Expert · Agent 팩토리 → 본사 평가, 2026-12-04)
  if (register) {
    let text;
    if (status === 'meeting') {
      text = rescheduled
        ? '회사 등록 미팅 일정이 바뀌었습니다. 내 정보에서 확인해 주세요.'
        : '회사 등록 미팅이 잡혔습니다. 내 정보에서 일정을 확인해 주세요.';
    } else if (status === 'approved') {
      text = '본사 평가를 마쳤습니다. 내 정보에서 확인해 주세요.';
    } else if (status === 'held') {
      text = '회사 등록 요청이 보류되었습니다. 내 정보에서 확인해 주세요.';
    } else {
      return null;
    }
    return { title: '회사 등록', body: text, url: PARTNER_URL };
  }
  let body;
  if (status === 'meeting') {
    body = rescheduled
      ? '팩토리 신청 미팅 일정이 바뀌었습니다. 내 정보에서 확인해 주세요.'
      : '팩토리 신청 미팅이 잡혔습니다. 내 정보에서 일정을 확인해 주세요.';
  } else if (status === 'approved') {
    body = upgrade
      ? 'Agent 등급 신청이 승인되었습니다. 다음 결제일부터 바뀝니다.'
      : '팩토리 신청이 승인되었습니다. 내 정보에서 다음 단계를 확인해 주세요.';
  } else if (status === 'held') {
    body = '팩토리 신청이 보류되었습니다. 내 정보에서 확인해 주세요.';
  } else {
    return null;
  }
  return { title: '팩토리 신청', body, url: PARTNER_URL };
}

/**
 * 결제 실패 — 업체 대표에게, 재시도가 시작될 때(첫 실패). 금액은 싣지 않는다.
 * 마지막 재시도도 실패해 업체가 정지되는 실행에서는 보내지 않고 업체 정지 하나만 간다 (payments-api).
 */
function billingFailed() {
  return {
    title: '결제 실패',
    body: '팩토리 구독 결제가 되지 않았습니다. 결제 관리에서 결제 수단을 확인해 주세요.',
    url: PARTNER_URL,
  };
}

/** 대표 넘겨받음 — 받은 사람에게 (account-api 대표 넘기기, 0111). 넘긴 사람 · 팩토리 이름은 넣지 않는다 */
function ownerTransferred() {
  return {
    title: '팩토리 대표',
    body: '팩토리 대표를 넘겨받았습니다. 이제 구성원 · 등급 · 결제 관리를 맡습니다. 내 팩토리에서 확인해 주세요.',
    url: PARTNER_URL,
  };
}

/** 업체 정지 — 업체 대표에게 */
function companySuspended() {
  return {
    title: '팩토리 정지',
    body: '결제가 되지 않아 팩토리가 정지되었습니다. 결제 관리에서 확인해 주세요.',
    url: PARTNER_URL,
  };
}

/** 업체 › 상담 (배정 상담 받기 · 못 받음) */
export const PARTNER_CONSULTS_URL = '/segan/me.html#partner-consults';

/** 상담 품목 키 → 이름 — consult-notify.js FURNITURE_LABELS 와 같다 (시험이 견준다. 이 파일은 import 하지 않는다) */
export const CONSULT_ITEM_LABELS = Object.freeze({
  sink: '싱크대',
  island: '아일랜드',
  wardrobe: '붙박이장',
  fridge: '냉장고장',
  shoerack: '신발장',
  vanity: '화장대',
  storage: '수납장',
  office: '책상장',
  study: '책장',
  bedroom: '헤드보드장',
  other: '기타',
});

/** 시/군/구 모양 (consult-notify.js 와 같다) — 이 모양이 아니면 싣지 않는다 */
const GUGUN_RE = /^[가-힣]{1,10}(?:시|군|구)$/;

/**
 * 새 상담 배정 — 업체 대표 · 실장에게. { items: 품목 키[], gugun }
 * 품목 · 시/군/구만 싣는다 (이름 · 전화 · 요청 내용 없음). 목록 밖 품목 · 모양이 틀린 시/군/구는 뺀다.
 */
function consultAssigned({ items = [], gugun = null } = {}) {
  const labels = [];
  for (const k of Array.isArray(items) ? items : []) {
    const label =
      typeof k === 'string' && Object.prototype.hasOwnProperty.call(CONSULT_ITEM_LABELS, k)
        ? CONSULT_ITEM_LABELS[k]
        : null;
    if (label && !labels.includes(label)) labels.push(label);
  }
  const parts = [
    labels.join('·'),
    typeof gugun === 'string' && GUGUN_RE.test(gugun) ? gugun : '',
  ].filter(Boolean);
  const head = parts.length ? `${parts.join(' · ')} 상담이` : '상담이';
  return {
    title: '새 상담 배정',
    body: `${head} 배정되었습니다. 24시간 안에 받기 · 못 받음을 골라 주세요.`,
    url: PARTNER_CONSULTS_URL,
  };
}

/** 작업 탭 (앱 「작업」 — 예전 worker.html 작업자 포털) */
export const WORK_URL = '/segan/work.html';

/** 작업 종류 이름 — work/validate.js WORK_KINDS 와 같은 키 (작업 제목 · 지역은 싣지 않는다 — 고객 이름 · 주소가 섞일 수 있다) */
export const WORK_KIND_LABELS = Object.freeze({ install: '설치', as: 'A/S', assembly: '조립', cutting: '재단', edge: '엣지', demolition: '철거', delivery: '납품' });
const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];
const JOB_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 작업 날 — 한국 시간 'M/D(요일)', 모르면 '' */
export function workDay(iso) {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return '';
  const k = new Date(t + 9 * 3600 * 1000);
  return `${k.getUTCMonth() + 1}/${k.getUTCDate()}(${WEEKDAY[k.getUTCDay()]})`;
}

/** 작업 한 줄 — 「11/5(목) 설치 작업」, 열 곳은 그 작업 (#job=) — 종류를 모르면 null */
function workJob({ jobKind, startsAt, jobId } = {}) {
  const label = Object.prototype.hasOwnProperty.call(WORK_KIND_LABELS, jobKind) ? WORK_KIND_LABELS[jobKind] : null;
  if (!label) return null;
  const day = workDay(startsAt);
  const url = typeof jobId === 'string' && JOB_ID_RE.test(jobId) ? `${WORK_URL}#job=${jobId.toLowerCase()}` : WORK_URL;
  return { what: `${day ? `${day} ` : ''}${label} 작업`, day, label, url };
}

/**
 * 작업 초대 — 관리자가 작업에 초대(배정 제안)함. { jobKind, startsAt, jobId }
 * recruit 가 true 면 팩토리가 모집을 올린 것 — 같은 종류(work_invited)로 글만 다르다 (연결된 작업자에게)
 */
function workInvited(p) {
  const j = workJob(p);
  if (!j) return null;
  if (p && p.recruit === true) return { title: '작업 모집', body: `${j.what} 모집이 올라왔습니다. 작업 탭에서 보고 신청해 주세요.`, url: j.url };
  return { title: '작업 초대', body: `${j.what}에 초대받았습니다. 수락하거나 거절해 주세요.`, url: j.url };
}

/** 알림 글에 싣는 팩토리 이름 — 30자까지, 없으면 null */
function companyLabel(v) {
  const s = typeof v === 'string' ? v.trim() : '';
  return s ? [...s].slice(0, 30).join('') : null;
}

/**
 * 작업자 신청 결과. { status: approved | rejected }
 * companyName 이 있으면 그 팩토리와의 연결 결과 (0064 — 팩토리 대표 · 실장이 승인 · 반려).
 */
function workRegistration({ status, companyName } = {}) {
  const co = companyLabel(companyName);
  if (co && status === 'approved') {
    return { title: '팩토리 연결', body: `${co} 연결이 승인되었습니다. 작업 탭에서 확인해 주세요.`, url: WORK_URL };
  }
  if (co && status === 'rejected') {
    return { title: '팩토리 연결', body: `${co} 연결이 승인되지 않았습니다. 작업 탭에서 확인해 주세요.`, url: WORK_URL };
  }
  if (status === 'approved') {
    return { title: '작업자 신청', body: '작업자 신청이 승인되었습니다. 작업 탭에서 작업을 보고 신청할 수 있습니다.', url: WORK_URL };
  }
  if (status === 'rejected') {
    return { title: '작업자 신청', body: '작업자 신청이 승인되지 않았습니다. 작업 탭에서 확인해 주세요.', url: WORK_URL };
  }
  return null;
}

/** 작업 확정 — 신청한 작업에 뽑힘. { jobKind, startsAt, jobId } */
function workAssigned(p) {
  const j = workJob(p);
  if (!j) return null;
  return { title: '작업 확정', body: `${j.what}에 확정되었습니다. 작업 탭에서 확인해 주세요.`, url: j.url };
}

/**
 * 작업 일정 바뀜 — 맡은 작업의 시각이 바뀜. { jobKind, startsAt(새 시각), jobId }
 * cancelled 가 true 면 일정이 취소돼 그 작업이 취소된 것 — 같은 종류(work_schedule)로 글만 다르다
 * sheet 가 true 면 그 작업의 지시서가 새 판으로 바뀐 것 (설계가 바뀌어 다시 냄 — work/sheet-issue.js) — 같은 종류로 글만 다르다
 */
function workSchedule(p) {
  const j = workJob(p);
  if (!j) return null;
  if (p && p.sheet === true) {
    return { title: '지시서 바뀜', body: `${j.what}의 지시서가 새 판으로 바뀌었습니다. 작업 탭에서 다시 열어 주세요.`, url: j.url };
  }
  if (p && p.cancelled === true) {
    return { title: '작업 취소', body: `${j.what}이 취소되었습니다. 작업 탭에서 확인해 주세요.`, url: j.url };
  }
  const body = j.day
    ? `${j.label} 작업 일정이 ${j.day}(으)로 바뀌었습니다. 작업 탭에서 확인해 주세요.`
    : `${j.label} 작업 일정이 바뀌었습니다. 작업 탭에서 확인해 주세요.`;
  return { title: '작업 일정 바뀜', body, url: j.url };
}

/** 팩토리 쪽 화면 — 인사 › 작업자 · 설치 · A/S 일정 · 프로젝트(작업 배정) */
export const COMPANY_WORKERS_URL = '/segan/me.html#workers';
export const COMPANY_INSTALL_URL = '/segan/me.html#p-install';
export const COMPANY_AS_URL = '/segan/me.html#p-as';
export const COMPANY_PROJECT_URL = '/segan/me.html#dash-project';
/** 일정 줄에서 생기는 종류 — 납품 · 설치는 설치 화면, A/S 는 A/S 화면 */
const SCHEDULE_ROW_KINDS = Object.freeze(['install', 'delivery', 'as']);
/** 납품 · 설치 · A/S 는 그 일정 화면, 철거 · 재단 · 엣지 · 조립은 프로젝트의 「작업 배정」 */
const companyJobUrl = (jobKind) => (jobKind === 'as' ? COMPANY_AS_URL : SCHEDULE_ROW_KINDS.includes(jobKind) ? COMPANY_INSTALL_URL : COMPANY_PROJECT_URL);

const companyWhere = (jobKind) => (SCHEDULE_ROW_KINDS.includes(jobKind) ? '일정' : '프로젝트');

/**
 * 작업자가 연결을 신청함 — 이름 · 전화는 싣지 않는다 (화면에서 본다).
 * left 가 true 면 작업자가 스스로 연결을 끊은 것 — 같은 종류(work_link_request)로 글만 다르다
 */
function workLinkRequest({ left } = {}) {
  if (left === true) {
    return { title: '작업자 연결 끊김', body: '작업자가 팩토리 연결을 끊었습니다. 인사 › 작업자에서 확인해 주세요.', url: COMPANY_WORKERS_URL };
  }
  return { title: '작업자 연결 신청', body: '작업자가 팩토리 연결을 신청했습니다. 인사 › 작업자에서 확인해 주세요.', url: COMPANY_WORKERS_URL };
}

const WORK_REPLY_TEXT = Object.freeze({ confirmed: '수락했습니다', declined: '거절했습니다', released: '포기했습니다' });

/**
 * 작업자가 배정에 답함. { reply: confirmed | declined | released, jobKind, startsAt } — 작업자 이름 · 사유는 싣지 않는다.
 * reply 가 applied 면 작업자가 모집에 신청한 것 — 같은 종류(work_reply)로 글만 다르다
 */
function workReply({ reply, jobKind, startsAt } = {}) {
  if (reply === 'applied') {
    const a = workJob({ jobKind, startsAt });
    return a ? { title: '작업 신청', body: `작업자가 ${a.what} 모집에 신청했습니다. ${companyWhere(jobKind)}에서 확인해 주세요.`, url: companyJobUrl(jobKind) } : null;
  }
  const said = Object.prototype.hasOwnProperty.call(WORK_REPLY_TEXT, reply) ? WORK_REPLY_TEXT[reply] : null;
  const j = workJob({ jobKind, startsAt });
  if (!said || !j) return null;
  return { title: '작업 배정 답', body: `작업자가 ${j.what} 배정을 ${said}. ${companyWhere(jobKind)}에서 확인해 주세요.`, url: companyJobUrl(jobKind) };
}

/** 작업자가 보고함. { report: result | issue, jobKind, startsAt } — 보고 글은 싣지 않는다 */
function workReport({ report, jobKind, startsAt } = {}) {
  const j = workJob({ jobKind, startsAt });
  if (!j) return null;
  if (report === 'result') return { title: '작업 완료 보고', body: `${j.what} 완료 보고가 왔습니다. ${companyWhere(jobKind)}에서 확인해 주세요.`, url: companyJobUrl(jobKind) };
  if (report === 'issue') return { title: '작업 문제 보고', body: `${j.what}에 문제 보고가 왔습니다. ${companyWhere(jobKind)}에서 확인해 주세요.`, url: companyJobUrl(jobKind) };
  return null;
}

/** 장부 화면 (내 정보 › 회계 › 장부 — 대표 · 실장은 「확인할 사진」, 직원은 올린 사진 상태) */
export const LEDGER_URL = '/segan/ledger.html';
/** 다담 본사 › 설계 · 학습 점검 (segan/hq-design-check.js) */
export const HQ_DESIGN_CHECK_URL = '/segan/me.html#hq-design-check';
/** 재고 › 기본 자재 — 밴드 재고 줄이 그 화면에 있다 */
export const STOCK_BAND_URL = '/segan/me.html#stock-board';
/** 확인할 사진 수 — 이보다 많으면 「N장 넘게」 */
export const LEDGER_PENDING_MAX = 999;

/** 확인할 사진 — 업체 대표 · 실장에게. { count } (확인 기다리는 사진 수, 1 이상) */
function ledgerPending({ count } = {}) {
  if (!Number.isInteger(count) || count < 1) return null;
  const n = count > LEDGER_PENDING_MAX ? `${LEDGER_PENDING_MAX}장 넘게` : `${count}장`;
  return { title: '확인할 사진', body: `확인할 영수증 · 명세표 사진이 ${n} 있습니다.`, url: LEDGER_URL };
}

/** 장부 알림 카드가 쌓이는 곳 — 비서 탭 「장부 알림」 */
export const LEDGER_NOTICE_URL = '/segan/assistant.html';

/**
 * 장부 알림 — 업체 대표 · 실장에게. { count, digest, ai } (아직 안 본 알림 수, 1 이상).
 * ai false(사진 AI 읽기 · 비서가 없는 Expert 업체)면 비서 탭 대신 회계 화면으로 — 월 보고 · 명세표 알림이 거기 보인다.
 * digest 면 아침 묶음(단가 · 새 거래처 · 휴업/폐업 · 증빙), 아니면 바로 알림(중복 의심 · 평소와 다른 큰 금액). 금액 · 상호 없음
 */
function ledgerNotice({ count, digest, ai } = {}) {
  if (!Number.isInteger(count) || count < 1) return null;
  const n = count > LEDGER_PENDING_MAX ? `${LEDGER_PENDING_MAX}건 넘게` : `${count}건`;
  if (ai === false) {
    return { title: '장부 알림', body: `장부에 새 알림이 ${n} 있습니다. 회계 화면에서 확인해 주세요.`, url: LEDGER_URL };
  }
  return digest
    ? { title: '장부에 바뀐 점', body: `장부에 바뀐 점이 ${n} 있습니다. 비서 탭에서 확인해 주세요.`, url: LEDGER_NOTICE_URL }
    : { title: '장부 확인 필요', body: `중복 의심 · 평소와 다른 큰 금액이 ${n} 있습니다. 비서 탭에서 확인해 주세요.`, url: LEDGER_NOTICE_URL };
}

/** 돌려받은 사진 — 사진을 올린 사람에게 (이유는 싣지 않는다 — 장부 화면에서 본다) */
function ledgerReturned() {
  return {
    title: '돌려받은 사진',
    body: '올린 영수증 · 명세표 사진이 돌려보내졌습니다. 이유를 확인해 주세요.',
    url: LEDGER_URL,
  };
}

/** 아침 브리핑이 보이는 곳 — 비서 탭 맨 위 「오늘 브리핑」 (src/brief.js) */
export const BRIEF_URL = '/segan/assistant.html';
/** 볼 것 수 — 이보다 많으면 「N건 넘게」 */
export const BRIEF_MAX = 999;

/** 아침 브리핑 — 비서를 쓰는 업체 구성원에게. { count } (그 사람이 볼 것 수, 1 이상). 이름 · 금액 · 무엇인지는 싣지 않는다 */
function assistantBrief({ count } = {}) {
  if (!Number.isInteger(count) || count < 1) return null;
  const n = count > BRIEF_MAX ? `${BRIEF_MAX}건 넘게` : `${count}건`;
  return { title: '오늘 브리핑', body: `오늘 볼 것이 ${n} 있습니다. 비서 탭에서 확인해 주세요.`, url: BRIEF_URL };
}

/** 팩토리 A/S함 (내 정보 › 팩토리 — 2026-11-06 A/S 접수) */
export const AS_URL = '/segan/me.html#as';

/** 새 A/S 접수 — 그 수주의 담당자(없으면 대표 · 실장)에게. { orderNo } — 고객 이름 · 내용은 싣지 않는다 */
function asRequest({ orderNo } = {}) {
  return { title: 'A/S 접수', body: `${orderPart(orderNo)} A/S 접수가 들어왔습니다. A/S함에서 받아 주세요.`, url: AS_URL };
}

/** 영업 사원 업체에 — 고객 A/S 가 들어와 만든 팩토리가 받았다 (0082 · 대표님 2026-11-23 ①). { orderNo } — 팩토리 이름 · 내용은 싣지 않는다 */
function asFactory({ orderNo } = {}) {
  return { title: 'A/S 접수', body: `${orderPart(orderNo)} A/S 접수가 들어와 만든 팩토리가 처리합니다. A/S함에서 진행을 볼 수 있습니다.`, url: AS_URL };
}

/**
 * 업체 대표 · 실장(과 담당자)에게 — 고객이 앱에서 설치 날을 바꿔 달라고 했다 (0082). 날짜 · 이름 · 글은 싣지 않는다.
 * { factory: true } 면 받은 팩토리에게 (0097 — 설치 날은 영업 사원이 다시 정한다. 팩토리는 제작 의뢰함에서 본다)
 */
function installChange({ factory, confirmed } = {}) {
  // 고객이 「이 날 좋아요」를 눌렀다 (2026-12-08 대표님 — 6차 리허설 「알림함 + 앱 푸시」). 「바꿔 주세요」는 12-07 에 없앴다
  if (confirmed === true)
    return factory === true
      ? { title: '고객 설치 날 확인', body: '고객이 설치 날을 확인했습니다. 제작 의뢰함에서 확인해 주세요.', url: FACTORY_REQUESTS_URL }
      : { title: '고객 설치 날 확인', body: '고객이 설치 날을 확인했습니다.', url: COMPANY_INSTALL_URL };
  if (factory === true)
    return {
      title: '설치 날 변경 요청',
      body: '고객이 설치 날을 바꿔 달라고 했습니다. 영업 사원이 날짜를 다시 정합니다. 제작 의뢰함에서 확인해 주세요.',
      url: FACTORY_REQUESTS_URL,
    };
  return { title: '설치 날 변경 요청', body: '고객이 설치 날을 바꿔 달라고 했습니다. 설치 일정을 확인해 주세요.', url: COMPANY_INSTALL_URL };
}

/** Manager 업체 › 제작 의뢰 (내 정보 — 2026-11-08 제작 의뢰) */
export const PRODUCTION_REQUESTS_URL = '/segan/me.html#production-requests';
/** 팩토리 › 제작 의뢰함 (내 정보 › 팩토리) */
export const FACTORY_REQUESTS_URL = '/segan/me.html#factory-requests';
/** 한 번에 추천하는 팩토리 수 상한 (production-requests/common.js RECOMMEND_MAX 와 같다) */
export const PRODUCTION_RECOMMEND_MAX = 5;

/** 추천 도착 — 의뢰한 Manager 업체 대표 · 실장에게. { count } (추천한 팩토리 수). 팩토리 이름은 싣지 않는다 */
function productionRecommended({ count } = {}) {
  const n = Number.isInteger(count) && count >= 1 && count <= PRODUCTION_RECOMMEND_MAX ? `${count}곳을` : '';
  return {
    title: '제작 의뢰 추천',
    body: n ? `본사가 제작 의뢰에 팩토리 ${n} 추천했습니다. 맡길 곳을 골라 주세요.` : '본사가 제작 의뢰에 팩토리를 추천했습니다. 맡길 곳을 골라 주세요.',
    url: PRODUCTION_REQUESTS_URL,
  };
}

/** 제작 의뢰 품목 이름 — 상담 품목 키만, 목록 밖이면 '' */
const productionItem = (item) =>
  typeof item === 'string' && Object.prototype.hasOwnProperty.call(CONSULT_ITEM_LABELS, item) ? CONSULT_ITEM_LABELS[item] : '';

/**
 * 새 제작 의뢰 — Manager 가 고른 팩토리 대표 · 실장에게. { item } (품목 키 — 목록 밖이면 뺀다). 업체 이름 · 메모 · 설계 이름 없음.
 * { started: true } 면 제작 시작 — 미리 받은 의뢰(제작 대기)에 계약금이 들어와 영업 사원이 시동을 걸었다 (DB 0088 — 알림 종류는 그대로)
 */
function productionOffered({ item, started, hoursLeft, reask } = {}) {
  const label = productionItem(item);
  // 설치일이 바뀌어 다시 묻는다 — 제작 시작 전 (2026-12-08 대표님 「제작 시작 전이면 다시 답」, DB 0104)
  if (reask === true)
    return {
      title: '설치일 바뀜 — 다시 답해 주세요',
      body: `${label ? `${label} ` : ''}제작 의뢰의 설치일이 바뀌었습니다. 24시간 안에 받기 · 못 받음을 다시 골라 주세요.`,
      url: FACTORY_REQUESTS_URL,
    };
  // 답 기한이 다가옴 — 고른 지 12시간이 지나도 답이 없을 때 한 번 더 (2026-12-03 전체 워크플로우 잇기 2차)
  if (Number.isInteger(hoursLeft) && hoursLeft > 0)
    return {
      title: '제작 의뢰 답 기한',
      body: `${label ? `${label} ` : ''}제작 의뢰에 아직 답하지 않았습니다. ${hoursLeft}시간 안에 받기 · 못 받음을 골라 주세요.`,
      url: FACTORY_REQUESTS_URL,
    };
  if (started === true)
    return {
      title: '제작 시작',
      body: `미리 받은 ${label ? `${label} ` : ''}제작 의뢰가 시작됐습니다. 프로젝트에서 받은 설계를 열어 주세요.`,
      url: FACTORY_REQUESTS_URL,
    };
  return {
    title: '새 제작 의뢰',
    body: `${label ? `${label} ` : ''}제작 의뢰가 왔습니다. 24시간 안에 받기 · 못 받음을 골라 주세요.`,
    url: FACTORY_REQUESTS_URL,
  };
}

/**
 * 의뢰 거둠 — 답을 기다리던(chosen) · 미리 받은(held) 팩토리 대표 · 실장에게. { item } (품목 키 — 목록 밖이면 뺀다), { held: true } 면 미리 받은 뒤.
 * 업체 이름 · 메모 · 설계 이름 없음
 */
function productionCancelled({ item, held } = {}) {
  const label = productionItem(item);
  return {
    title: '제작 의뢰 거둠',
    body:
      held === true
        ? `의뢰한 업체가 미리 받은 ${label ? `${label} ` : ''}제작 의뢰를 거뒀습니다. 제작 대기가 풀렸습니다.`
        : `의뢰한 업체가 ${label ? `${label} ` : ''}제작 의뢰를 거뒀습니다. 받기 · 못 받음을 고르지 않아도 됩니다.`,
    url: FACTORY_REQUESTS_URL,
  };
}

/** 팩토리 답 — 의뢰한 Manager 업체 대표 · 실장에게. { answer: held(미리 받음 — 제작 대기) | accepted | declined | expired } */
function productionAnswered({ answer } = {}) {
  if (answer === 'held') {
    return {
      title: '제작 의뢰 미리 받음',
      body: '고른 팩토리가 제작 의뢰를 미리 받았습니다. 계약금을 받은 뒤 제작 시작을 눌러 주세요.',
      url: PRODUCTION_REQUESTS_URL,
    };
  }
  if (answer === 'accepted') {
    return { title: '제작 의뢰 받음', body: '고른 팩토리가 제작 의뢰를 받았습니다. 제작 의뢰에서 확인해 주세요.', url: PRODUCTION_REQUESTS_URL };
  }
  if (answer === 'declined') {
    return { title: '제작 의뢰 못 받음', body: '고른 팩토리가 제작 의뢰를 받지 못했습니다. 본사가 다시 추천해 드립니다.', url: PRODUCTION_REQUESTS_URL };
  }
  if (answer === 'expired') {
    return { title: '제작 의뢰 답 없음', body: '고른 팩토리가 24시간 안에 답하지 않았습니다. 본사가 다시 추천해 드립니다.', url: PRODUCTION_REQUESTS_URL };
  }
  return null;
}

/**
 * 받은 팩토리의 진행 단계 — 의뢰한 영업 사원 업체 대표 · 실장(과 그 프로젝트 담당자)에게 (0097).
 * { stage: in_production | shipped | installed | done, item } — 팩토리 이름 · 고객 · 날짜 · 보고 글은 싣지 않는다
 */
function productionStage({ stage, item } = {}) {
  const label = productionItem(item);
  const what = `${label ? `${label} ` : ''}제작 의뢰`;
  const text = {
    in_production: ['팩토리 생산 시작', `${what}를 팩토리가 생산하기 시작했습니다. 프로젝트에서 진행을 볼 수 있습니다.`],
    shipped: ['팩토리 출고', `${what}를 팩토리가 출고했습니다. 설치 날을 확인해 주세요.`],
    installed: ['설치 완료', `${what}의 설치를 팩토리가 마쳤습니다. 완료 보고를 기다립니다.`],
    done: ['완료 보고', `${what}의 완료 보고를 팩토리가 올렸습니다. 수주 창에서 사진을 볼 수 있습니다.`],
  }[stage];
  return text ? { title: text[0], body: text[1], url: COMPANY_PROJECT_URL } : null;
}

/**
 * 영업 사원이 설치 날을 정했다 · 바꿨다 · 취소했다 — 받은 팩토리 대표 · 실장에게 (0097).
 * { change: set | moved | cancelled, item } — 날짜 · 고객 · 업체 이름은 싣지 않는다 (제작 의뢰함에서 본다)
 */
function productionInstall({ change, item } = {}) {
  const label = productionItem(item);
  const what = `${label ? `${label} ` : ''}제작 의뢰`;
  const text = {
    set: ['설치 날 정해짐', `${what}의 설치 날을 영업 사원이 정했습니다. 제작 의뢰함에서 확인해 주세요.`],
    moved: ['설치 날 바뀜', `${what}의 설치 날을 영업 사원이 바꿨습니다. 제작 의뢰함에서 확인해 주세요.`],
    cancelled: ['설치 날 취소', `${what}의 설치 일정을 영업 사원이 취소했습니다. 새 날짜를 기다려 주세요.`],
  }[change];
  return text ? { title: text[0], body: text[1], url: FACTORY_REQUESTS_URL } : null;
}

/** 실측 날 — 한국 시간 「12.10(수) 14:00」, 모르면 '' */
export function measureWhen(iso) {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return '';
  const k = new Date(t + 9 * 3600 * 1000);
  const hh = String(k.getUTCHours()).padStart(2, '0');
  const mm = String(k.getUTCMinutes()).padStart(2, '0');
  return `${k.getUTCMonth() + 1}.${k.getUTCDate()}(${WEEKDAY[k.getUTCDay()]}) ${hh}:${mm}`;
}

/**
 * 실측 일정 — 그 실측을 갈 구성원(없으면 프로젝트 담당자)에게 (0099).
 * { change: set(새로 잡힘) | moved(날짜 바뀜) | tomorrow(하루 전), at: 실측 시각 ISO } — 고객 이름 · 주소 · 메모는 싣지 않는다
 */
function measureVisit({ change, at } = {}) {
  const when = measureWhen(at);
  if (!when) return null;
  const text = {
    set: ['실측 일정', `실측 일정이 잡혔습니다 · ${when}. 프로젝트에서 확인해 주세요.`],
    moved: ['실측 일정 바뀜', `실측 일정이 바뀌었습니다 · ${when}. 프로젝트에서 확인해 주세요.`],
    tomorrow: ['내일 실측', `내일 실측이 있습니다 · ${when}. 프로젝트에서 확인해 주세요.`],
  }[change];
  return text ? { title: text[0], body: text[1], url: COMPANY_PROJECT_URL } : null;
}

/**
 * 고객에게 — { change, at?, company? } (2026-12-07 대표님 5차 리허설 D5). 고객 이름 · 금액 · 주소는 싣지 않는다.
 *   confirmation  확인서가 왔다             install  설치 날이 잡혔다 · 바뀌었다 (at = 그 시각)
 *   report        설치 완료 보고가 올라왔다  as_received · as_done  A/S 를 받았다 · 끝냈다 (완료 보고와 함께)
 * company = 보낸 업체 이름 (있으면 앞에). 모르는 change 는 null.
 */
function customerUpdate({ change, at, company } = {}) {
  const who = typeof company === 'string' && company.trim() ? company.trim().slice(0, 30) + ' — ' : '';
  if (change === 'install') {
    const when = measureWhen(at);
    if (!when) return null;
    return { title: '설치 날', body: `${who}설치 날은 ${when}입니다. 내 프로젝트에서 확인해 주세요.`, url: CUSTOMER_PROJECTS_URL };
  }
  const text = {
    confirmation: ['확인서가 왔습니다', '설계 확인서가 왔습니다. 내 프로젝트에서 열어 확인해 주세요.', CUSTOMER_PROJECTS_URL],
    report: ['설치 완료 보고', '설치 완료 보고가 올라왔습니다. 내 프로젝트에서 사진을 볼 수 있습니다.', CUSTOMER_PROJECTS_URL],
    as_received: ['A/S 받음', 'A/S 접수를 받았습니다. 곧 연락드립니다.', CUSTOMER_AS_URL],
    as_done: ['A/S 끝', 'A/S 를 끝냈습니다. A/S 접수에서 처리 내용을 볼 수 있습니다.', CUSTOMER_AS_URL],
  }[change];
  return text ? { title: text[0], body: who + text[1], url: text[2] } : null;
}

/** 설계 저장 · 학습 길 점검이 막힌 날 — 다담 본사 대표 · 실장에게 (막힌 걸음 수만, 무엇이 막혔는지는 화면에서) */
function systemCheckFailed({ failed } = {}) {
  if (!Number.isInteger(failed) || failed < 1) return null;
  return {
    title: '설계 저장 · 학습 점검',
    body: `오늘 점검에서 막힌 곳이 ${failed}곳 있습니다. 본사 메뉴의 설계 · 학습 점검에서 확인해 주세요.`,
    url: HQ_DESIGN_CHECK_URL,
  };
}

/**
 * 밴드 만들기 요청 (2026-11-19 사장님 「8개가 남으면 새로운 밴드재고 만들기로 요청」) — 팩토리 대표 · 실장에게.
 *   색 이름은 팩토리가 생산 설정에 적은 몸통 색 (고객 정보 아님), 수는 본.
 */
function stockBandLow({ color, qty, make } = {}) {
  if (typeof color !== 'string' || color.length > 40 || !Number.isFinite(qty) || qty < 0 || !Number.isInteger(make) || make < 1) return null;
  return {
    title: '밴드 만들기',
    body: `${color || '색 없음'} 밴드가 ${Math.floor(qty)}본 남았습니다. ${make}본을 만들어 주세요 — 재고에서 「만들었음」을 누르면 들어옵니다.`,
    url: STOCK_BAND_URL,
  };
}

/** 다담 본사 › 사업자등록증 확인 — 본사 화면이 생길 자리 */
export const HQ_BIZ_CERT_URL = '/segan/me.html#hq-biz-cert';
/** 무료가 끝나기 며칠 전에 알리는가 (payments-api 가 넣는다) */
export const TRIAL_ENDING_DAYS = Object.freeze([7, 1]);

/**
 * 무료 이용이 곧 끝남 (2026-11-21 대표님 「사업자등록증 등록 시 첫 달 무료」) — 업체 대표에게. { daysLeft: 7 | 1 }
 * 금액 · 업체 이름 · 결제일은 싣지 않는다 (결제 관리에서 본다).
 */
function trialEnding({ daysLeft } = {}) {
  if (!TRIAL_ENDING_DAYS.includes(daysLeft)) return null;
  const when = daysLeft === 1 ? '내일' : `${daysLeft}일 뒤`;
  return {
    title: '무료 이용 종료 예정',
    body: `무료 이용이 ${when} 끝나고 첫 결제가 진행됩니다. 결제 관리에서 결제일과 금액을 확인해 주세요.`,
    url: PARTNER_URL,
  };
}

/** 검토할 사업자등록증 — 다담 본사 대표 · 실장에게. 사업자번호 · 이름 · 상호는 싣지 않는다 */
function bizCertReview() {
  return { title: '사업자등록증 확인', body: '검토할 사업자등록증이 있습니다.', url: HQ_BIZ_CERT_URL };
}

/** 사업자등록증 검토 결과 — 올린 사람에게 (업체 없음). { approved } — 반려 사유는 싣지 않는다 (화면에서 본다) */
function bizCertDecided({ approved } = {}) {
  if (typeof approved !== 'boolean') return null;
  return approved
    ? { title: '사업자등록증 확인 완료', body: '사업자등록증 확인이 끝났습니다. 팩토리를 첫 달 무료로 시작할 수 있습니다.', url: PARTNER_URL }
    : { title: '사업자등록증 확인', body: '사업자등록증을 확인하지 못했습니다. 다시 올리거나 바로 시작할 수 있습니다.', url: PARTNER_URL };
}

/** 자동충전했다 — { threshold } = 기준 크레딧(20 · 40 · 100), { count } = 이번 달 몇 번째 (1 ~ 3). 금액 · 카드는 싣지 않는다 */
function topupCharged({ threshold, count } = {}) {
  if (!Number.isInteger(count) || count < 1 || count > TOPUP_AUTO_LIMIT) return null;
  if (![20, 40, 100].includes(threshold)) return null;
  return {
    title: '크레딧 자동충전',
    body: `크레딧이 ${threshold} 아래로 내려가 자동충전했습니다. 이번 달 ${count} / ${TOPUP_AUTO_LIMIT}번.`,
    url: TOPUP_URL,
  };
}

/** 자동충전을 멈췄다 — { reason } limit = 한 달 상한, failed = 결제 실패(자동충전을 껐다), not_owner = 팩토리 대표가 아니다 */
function topupAutoStopped({ reason } = {}) {
  const body = {
    limit: `이번 달 자동충전 ${TOPUP_AUTO_LIMIT}번을 다 써서 더 충전하지 않습니다.`,
    failed: '자동충전 결제에 실패해 자동충전을 껐습니다. 카드를 확인해 주세요.',
    not_owner: '팩토리 대표가 아니어서 팩토리 자동충전을 껐습니다.',
  }[reason];
  return body ? { title: '크레딧 자동충전 멈춤', body, url: TOPUP_URL } : null;
}

/** 충전 크레딧이 30일 뒤 끝난다 (약관 제7조의2 3호) — { credits } 남은 크레딧, { endsOn } 끝나는 날 「2031. 12. 2.」 */
function topupExpiring({ credits, endsOn } = {}) {
  if (!Number.isInteger(credits) || credits < 1) return null;
  if (typeof endsOn !== 'string' || !/^\d{4}\. \d{1,2}\. \d{1,2}\.$/.test(endsOn)) return null;
  return {
    title: '충전 크레딧 기간 안내',
    body: `충전 크레딧 ${credits.toLocaleString('ko-KR')} 이 30일 뒤(${endsOn}) 쓸 수 있는 기간이 끝납니다.`,
    url: TOPUP_URL,
  };
}

const BUILDERS = Object.freeze({
  order_request: orderRequest,
  order_request_decided: orderRequestDecided,
  confirmation_decided: confirmationDecided,
  partner_application: partnerApplication,
  billing_failed: billingFailed,
  company_suspended: companySuspended,
  consult_assigned: consultAssigned,
  work_invited: workInvited,
  work_registration: workRegistration,
  work_assigned: workAssigned,
  work_schedule: workSchedule,
  ledger_pending: ledgerPending,
  ledger_returned: ledgerReturned,
  ledger_notice: ledgerNotice,
  assistant_brief: assistantBrief,
  as_request: asRequest,
  production_recommended: productionRecommended,
  production_offered: productionOffered,
  production_answered: productionAnswered,
  production_cancelled: productionCancelled,
  work_link_request: workLinkRequest,
  work_reply: workReply,
  work_report: workReport,
  system_check_failed: systemCheckFailed,
  stock_band_low: stockBandLow,
  trial_ending: trialEnding,
  biz_cert_review: bizCertReview,
  biz_cert_decided: bizCertDecided,
  as_factory: asFactory,
  install_change: installChange,
  topup_charged: topupCharged,
  topup_auto_stopped: topupAutoStopped,
  topup_expiring: topupExpiring,
  production_stage: productionStage,
  production_install: productionInstall,
  measure_visit: measureVisit,
  customer_update: customerUpdate,
  owner_transferred: ownerTransferred,
});

/**
 * 알림 글 — { title, body, url }. 모르는 종류 · 맞지 않는 값이면 null.
 * @param {string} kind  NOTIFICATION_KINDS 중 하나
 * @param {object} [params]  종류마다 위 함수의 값
 */
export function buildMessage(kind, params = {}) {
  const fn = Object.prototype.hasOwnProperty.call(BUILDERS, kind) ? BUILDERS[kind] : null;
  return fn ? fn(params || {}) : null;
}

/** 글자 수 (DB length() 처럼 코드 포인트) */
export const charLen = (s) => [...String(s)].length;

/** DB CHECK 를 지키는 알림 글인가 */
export function isValidMessage(m) {
  return (
    !!m &&
    typeof m.title === 'string' &&
    typeof m.body === 'string' &&
    typeof m.url === 'string' &&
    charLen(m.title) >= 1 &&
    charLen(m.title) <= TITLE_MAX &&
    charLen(m.body) >= 1 &&
    charLen(m.body) <= BODY_MAX &&
    m.url.startsWith('/segan/') &&
    m.url.length <= URL_MAX
  );
}
