/**
 * 상담 분배 — 거르기 · 점수 상수와 규칙 (이 파일 한 곳).
 *
 * 다담 본사가 받은 상담을 업체 풀(활동 중인 Expert · Agent 협력업체 + 다담 공장)에 나눌 때 쓰는 값.
 * 계산 순서 · 자료 읽기는 score.js · data.js — 숫자와 규칙은 여기만 고친다.
 *
 * ★ 대표 확인 (2026-10-30, 추천값 그대로) — 아래 넷. 바꿀 때는 이 파일만 고친다.
 *   ① 위치          같은 시/군/구 15 · 같은 시/도 10 · 그 밖 5            (locationScore)
 *                   이웃 시/군/구 표가 없어(segan/regions.js 에 없다) 처음엔 같은 시/도를 이웃으로 본다.
 *                   이웃 표가 생기면 locationScore 만 바꾼다.
 *   ② 고객 가격대    상담의 wanted_price_tier. 모름 · 빈 값이면 모든 업체 만점의 절반 2.5 (customerPriceTier · PRICE_UNKNOWN)
 *   ③ 희망 시기      업체가 마칠 수 있는 날(오늘 + 고객 확정 ~ 시공 완료 기간)이 고객 시공 완료 희망 날짜 안 5 ·
 *                   14일 안 늦음 2.5 · 그 밖 0, 희망 날짜 없으면 모두 5 (timingScore). 기간은 업체의 최소 제작 기간
 *                   1~14일, 일 단위 (LEAD_DAYS_MIN · LEAD_DAYS_MAX). 상담 → 고객 확정까지 걸리는 날은 셈에 넣지 않는다 (10-30 확인)
 *   ④ 설정 덜 함     한 달 한도(monthly_limit) · 고객 확정 ~ 시공 완료 기간(lead_days)을 정하지 않은 업체는
 *                   거른다 — 상담 설정을 마쳐야 배정받는다 (REQUIRE_MONTHLY_LIMIT · REQUIRE_LEAD_DAYS)
 *   ⑤ 거친 업체      같은 상담을 못 받음 · 무응답으로 돌려보낸 업체는 그 상담 후보에서 뺀다 (TRIED_STATES)
 *   ⑥ 본사 등급      평가표 영역별 배율 합(100)으로 매긴다 — 설비 30 · 인력 20 · 본사 소통 20 · 설계 15 ·
 *                   품질 · 서비스 10 · 신뢰 · 서류 5 (가격대 빼고), S 85 · A 70 · B 50 이상 · 그 밖 C.
 *                   저장할 때 서버가 매기고 손으로 고르지 않는다 (grade.js, EVAL_WEIGHTS · GRADE_CUTS) (10-31 확인)
 *                   본사 소통 = 본사 설계 · 구성에 맞을수록 높게 — 평가 항목을 정할 때까지 본사가 0~20 을 직접 넣는다.
 *                   마감 · 자재(거래 회사)는 점수에 넣지 않는다 — 우선순위를 정하면 그때 차등 (10-31 확인)
 *                   인력은 직무마다 전담 1 · 겸직 0.3 · 없음 0 — 전담 = 그 일만 하는 사람이 있음 (STAFF_SCORE, 10-31 확인)
 *   ⑦ 선택 적합도    도어 마감 점수를 뺐다 — 35 = 품목 실적 15 · 가격대 5 · 희망 시기 5 · 상세 설계 10 (10-31 확인).
 *                   항목 안의 세부 점수는 만점과 같은 비율로 맞췄다 (예: 실적 1건 이상 6/12 → 7.5/15)
 *
 * ☆ 정하지 않음 — 약속서에 값이 없어 임시로 둔 것. 역시 여기만 고친다.
 *   NO_GRADE_POINTS · RESPONSE_WINDOW_DAYS · FEEDBACK_SCORE_MAX 환산
 */

/** 이 규칙 묶음의 판 — 배정 기록(consult_assignments.score)에 같이 남겨 나중에 기준을 견준다 */
export const RULES_VERSION = '2026-11-08';

/** 순위에 올리는 업체 수 (1~3순위) */
export const TOP_N = 3;

/** 배정 뒤 업체가 답할 시간 — 지나면 무응답(expired)으로 돌려보낸다 */
export const ASSIGNMENT_TTL_HOURS = 24;

// ── 거르기 ────────────────────────────────────────────────────

/** 걸러진 이유 이름 (화면 계약) */
export const FILTER_REASONS = Object.freeze([
  'region',
  'item',
  'limit',
  'period',
  'docs',
  'tier',
  'inactive',
  'tried',
]);

/**
 * 업체 풀에 드는 협력업체 등급 (companies.plan) — Expert · Agent (2026-11-08, DB 0047). Manager 는 상담을 받지 않는다 (tier).
 * 다담 공장(hq)은 plan 없이 언제나 풀 안. company_members.role 의 manager(실장)와는 다른 값이다
 */
export const POOL_PLANS = Object.freeze(['expert', 'agent']);

/** 품목 거르기 — 업체 「하는 품목」 값 중 통과하는 것 (함 · 외주). 「안 함(no)」 · 빈 값은 탈락 */
export const ITEM_PASS = Object.freeze(['do', 'outsource']);

/** 서류 거르기 — 본사가 확인한(checked_at 이 있는) 서류 둘 다 있어야 한다: 배상 책임 보험 · 표준 계약서 */
export const REQUIRED_DOCS = Object.freeze(['insurance', 'contract']);

/** ★④ 한 달 한도를 정하지 않은 업체는 거른다 (대표 확인 2026-10-30) */
export const REQUIRE_MONTHLY_LIMIT = true;

/** ★④ 고객 확정 ~ 시공 완료 기간을 정하지 않은 업체도 거른다 (대표 확인 2026-10-30) */
export const REQUIRE_LEAD_DAYS = true;

/** ★⑤ 같은 상담에서 이 배정 상태였던 업체는 거른다 — 못 받음 · 무응답 (대표 확인 2026-10-30) */
export const TRIED_STATES = Object.freeze(['declined', 'expired']);

// ── 점수 1) 본사 평가 40 ───────────────────────────────────────

/** 등급 점수 */
export const GRADE_POINTS = Object.freeze({ S: 16, A: 13, B: 10, C: 4 });
/** ☆ 등급을 아직 매기지 않은 업체 (정하지 않음 — 임시 0) */
export const NO_GRADE_POINTS = 0;

/** 고객 만족 만점 — 설치 후 문항 평균(0~5) ÷ 5 × 12 */
export const SATISFACTION_MAX = 12;
/**
 * ☆ 설치 후 문항(install_feedback.score)은 0~10 으로 받는다 (src/feedback.js).
 * 약속서의 0~5 로 바꿔 쓴다: 평균 ÷ 10 × 5 (정하지 않음 — 받는 칸이 0~5 로 바뀌면 5 로)
 */
export const FEEDBACK_SCORE_MAX = 10;
/** 만족을 0~5 로 보여 줄 때의 만점 */
export const SATISFACTION_SCALE = 5;

/** 재작업 만점 — 최근 90일 수주 중 재작업이 없는 비율 × 6 */
export const REWORK_MAX = 6;
export const REWORK_WINDOW_DAYS = 90;

/** 응답 만점 — 최근 배정 중 24시간 안에 받은 비율 × 6 */
export const RESPONSE_MAX = 6;
export const RESPONSE_WITHIN_HOURS = 24;
/** ☆ 「최근 배정」 기간 (정하지 않음 — 재작업과 같은 90일로 둠) */
export const RESPONSE_WINDOW_DAYS = 90;

/** 만족 · 재작업 · 응답은 자료가 없으면 만점의 절반 */
export const NO_DATA_SHARE = 0.5;

// ── 점수 2) 선택 적합도 35 ─────────────────────────────────────

/** ★⑦ 품목 실적 (만점 15) — 그 품목 완료 수주 수 → 점수 (위에서부터 처음 맞는 줄) */
export const ITEM_RECORD_STEPS = Object.freeze([
  Object.freeze({ min: 5, points: 15 }),
  Object.freeze({ min: 1, points: 7.5 }),
  Object.freeze({ min: 0, points: 3.8 }),
]);

/** ★⑦ 가격대 (만점 5) — 같음 5 · 한 칸 차이 1.7 · 그 밖 0 */
export const PRICE_TIERS = Object.freeze(['basic', 'mid', 'high']);
export const PRICE_SAME = 5;
export const PRICE_ONE_STEP = 1.7;
/** ★② 고객 가격대를 모르면 모든 업체 만점의 절반 (대표 확인 2026-10-30, 만점 5 로 맞춤 10-31) */
export const PRICE_UNKNOWN = 2.5;

/** ★③ 희망 시기 (대표 확인 2026-10-30, ★⑦ 만점 5 로 맞춤 10-31) */
export const TIMING_ON_TIME = 5;
export const TIMING_LATE = 2.5;
export const TIMING_LATE_DAYS = 14;
export const TIMING_NO_DATE = 5;
/** 업체 「고객 확정 ~ 시공 완료 기간」 = 최소 제작 기간 1~14일, 일 단위 (대표 확인 2026-10-30)
 *  — DB company_service_settings_lead_days_check 와 같다 */
export const LEAD_DAYS_MIN = 1;
export const LEAD_DAYS_MAX = 14;

/** ★⑦ 상세 설계 (만점 10) — 요청이 있으면 설계 인원 1명 이상 + 플래너 사용 10 · 아니면 0. 요청 없으면 모두 10 */
export const DESIGN_MAX = 10;
export const DESIGN_MIN_STAFF = 1;

// ── 점수 3) 위치 15 ───────────────────────────────────────────

/** ★① 위치 (대표 확인 2026-10-30) */
export const LOCATION_SAME_GUGUN = 15;
export const LOCATION_SAME_SIDO = 10;
export const LOCATION_OTHER = 5;

// ── 점수 4) 기타 10 ───────────────────────────────────────────

/** 일감 고르게 — 최근 30일 배정 수 0 → 5, 많을수록 깎여 그 수가 가장 많은 업체 0 */
export const SPREAD_MAX = 5;
export const SPREAD_WINDOW_DAYS = 30;
/** 처리 여유 — 진행 중 수주 ÷ 한 달 한도 0 → 5, 1 이상 → 0 */
export const CAPACITY_MAX = 5;

// ── 본사 등급 — 평가표 영역별 배율 (grade.js) ─────────────────

/**
 * ★⑥ 영역 배율 (합 100). 가격대 · 마감 · 자재는 넣지 않는다 — 가격대는 고객 가격대와 맞추는 데만 쓴다.
 * 본사 소통(hq_comm)은 마감 · 자재 자리 — 지금은 본사가 0 ~ 배율 점수를 직접 넣는다 (대표 확인 2026-10-31)
 */
export const EVAL_WEIGHTS = Object.freeze({
  equipment: 30,
  staff: 20,
  hq_comm: 20,
  design: 15,
  quality: 10,
  docs: 5,
});
/** 설비 한 항목 — 있음 1 · 외주 0.5 · 없음 0 (합 ÷ 항목 수 × 배율) */
export const EQUIPMENT_SCORE = Object.freeze({ have: 1, outsource: 0.5, none: 0 });
/**
 * ★⑥ 인력 한 직무 — 전담 1 · 겸직 0.3 (합 ÷ 직무 수 × 배율). 인원 0 · 빈 칸은 0.
 * 전담은 평가표 staff.dedicated 에 든 직무 (그 일만 하는 사람이 있음), 그 밖에 인원이 있으면 겸직.
 */
export const STAFF_SCORE = Object.freeze({ dedicated: 1, shared: 0.3 });
/** 설계 — 가진 것 합 (손도면 · CAD · 스케치업 · 가구 전문 플래너, 합이 설계 배율) */
export const DESIGN_SCORE = Object.freeze({ hand_drawing: 2, cad: 4, sketchup: 4, planner: 5 });
/** 품질 · 서비스 — A/S 기간 · 하자 보증 기간 각각 [이 개월 이상, 점수], 위에서부터. 없음 · 0개월 0 */
export const SERVICE_MONTH_SCORE = Object.freeze([
  [24, 5],
  [12, 3],
  [1, 1],
]);
/** 신뢰 · 서류 — 본사가 확인한 서류 하나 (배상 책임 보험 · 표준 계약서) */
export const DOC_SCORE = 2.5;
/** 등급 구간 — 합(소수 첫째 자리)이 이 점수 이상이면 그 등급, 위에서부터 */
export const GRADE_CUTS = Object.freeze([
  ['S', 85],
  ['A', 70],
  ['B', 50],
  ['C', 0],
]);

// ── 대표 확인 규칙 (함수) ──────────────────────────────────

const DAY_MS = 86400000;
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/**
 * 시 · 도 이름의 줄임 — 「대구광역시」 · 「대구시」 · 「대구」를 같은 곳으로 본다 (2026-12-08 대표님 — 6차 리허설 F06
 * 「글자가 조금 달라도 같은 곳으로」). 행정 구역 이름(특별시 · 광역시 · 특별자치시 · 도 · 특별자치도)의 공식 줄임말.
 */
const SIDO_SHORT = Object.freeze({
  서울특별시: '서울', 부산광역시: '부산', 대구광역시: '대구', 인천광역시: '인천', 광주광역시: '광주',
  대전광역시: '대전', 울산광역시: '울산', 세종특별자치시: '세종', 경기도: '경기', 강원도: '강원',
  강원특별자치도: '강원', 충청북도: '충북', 충청남도: '충남', 전라북도: '전북', 전북특별자치도: '전북',
  전라남도: '전남', 경상북도: '경북', 경상남도: '경남', 제주특별자치도: '제주', 제주도: '제주',
});
const squash = (v) => (typeof v === 'string' ? v.replace(/\s+/g, '') : '');

/** 시 · 도 견줄 값 (순수) — 띄어쓰기 없이 줄임말로. 빈 값이면 '' */
export function sidoKey(v) {
  const s = squash(v);
  if (!s) return '';
  if (SIDO_SHORT[s]) return SIDO_SHORT[s];
  const short = Object.values(SIDO_SHORT).find((k) => s === k || s === `${k}시`);
  return short || s;
}

/**
 * 시 · 군 · 구 견줄 값 (순수) — 띄어쓰기 없이. 앞에 띄어 쓴 시 · 도 이름(「대구 북구」 · 「대구광역시 북구」)은 뗀다.
 * 띄어 쓰지 않은 짧은 이름은 떼지 않는다 (「부산진구」 · 경기 「광주시」는 그대로).
 */
export function gugunKey(v, sido) {
  const t = typeof v === 'string' ? v.trim() : '';
  if (!t) return '';
  const names = [...Object.keys(SIDO_SHORT), ...Object.values(SIDO_SHORT), `${sidoKey(sido)}시`];
  if (typeof sido === 'string' && sido.trim()) names.push(sido.trim());
  const head = [...new Set(names)]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .find((n) => t.startsWith(n) && /^\s+\S/.test(t.slice(n.length)));
  return squash(head ? t.slice(head.length) : t);
}

/** 두 지역이 같은 시 · 군 · 구인가 (순수) — 줄임 · 띄어쓰기 차이는 같게 본다 */
export function sameRegion(a, b) {
  if (!a || !b) return false;
  const sa = sidoKey(a.sido);
  const ga = gugunKey(a.gugun, a.sido);
  return Boolean(sa && ga) && sa === sidoKey(b.sido) && ga === gugunKey(b.gugun, b.sido);
}

/**
 * ★① 위치 — 업체 주소(companies.sido · gugun)와 고객 지역. 이름은 sidoKey · gugunKey 로 견준다.
 * @returns {{ sum: number, why: 'same_gugun' | 'same_sido' | 'other' }}
 */
export function locationScore(consult, company) {
  const sido = consult && sidoKey(consult.sido);
  if (sido && company && sidoKey(company.sido) === sido) {
    const gugun = gugunKey(consult.gugun, consult.sido);
    if (gugun && gugunKey(company.gugun, company.sido) === gugun)
      return { sum: LOCATION_SAME_GUGUN, why: 'same_gugun' };
    // 이웃 시/군/구 표가 없어 같은 시/도를 이웃으로 본다
    return { sum: LOCATION_SAME_SIDO, why: 'same_sido' };
  }
  return { sum: LOCATION_OTHER, why: 'other' };
}

/** ★② 고객 가격대 — basic | mid | high, 모름(unknown) · 빈 값이면 null */
export function customerPriceTier(consult) {
  const t = consult && consult.wanted_price_tier;
  return PRICE_TIERS.includes(t) ? t : null;
}

/**
 * ★③ 희망 시기.
 *   wantedDoneDate  고객 시공 완료 희망 날짜 'YYYY-MM-DD' (없으면 모두 TIMING_NO_DATE)
 *   leadDays        업체 「고객 확정 ~ 시공 완료 기간」 1~14 — 마칠 수 있는 날 = 오늘 + leadDays
 *   today           오늘(KST) 'YYYY-MM-DD'
 * 기간이 없으면 잴 수 없어 0 (REQUIRE_LEAD_DAYS 가 켜져 있으면 여기 오지 않는다).
 */
export function timingScore(wantedDoneDate, leadDays, today) {
  if (!isDate(wantedDoneDate) || !isDate(today)) return TIMING_NO_DATE;
  if (!Number.isInteger(leadDays)) return 0;
  const late = Math.round(
    (Date.parse(`${today}T00:00:00Z`) +
      leadDays * DAY_MS -
      Date.parse(`${wantedDoneDate}T00:00:00Z`)) /
      DAY_MS
  );
  if (late <= 0) return TIMING_ON_TIME;
  if (late <= TIMING_LATE_DAYS) return TIMING_LATE;
  return 0;
}
