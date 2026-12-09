/* ============================================================
   segan/partner.js — 「내 정보」 탭의 업체 칸 (segan/me.html #partner)

   데이터 (segan/me.js 가 로그인 뒤 SeganPartner.load 를 부른다)
     account-api  GET /partner/me     내 업체 · 내 가장 최근 신청 · (대표면) 구성원 · 초대
     payments-api GET /plans          Manager · Expert · Agent 월 금액 · 토스 client_key (segan/plans.html 과 같은 호출)
     credit_plans                     등급별 월 크레딧 (segan/plans.html 과 같은 표) — 금액 · 크레딧을 적어 두지 않는다
     RPC my_credit_wallet             업체 통장 잔액 (segan/make.js loadWallet — 내 정보의 크레딧 줄과 같은 값)
   /partner/me 를 못 읽으면(오류 · 404 · 주소 없음) · 다담 공장 구성원(hq_member) · 다담 본사 구성원(platform_member)이면
   칸째 감춘다 — 내 프로젝트와 같다. 「팩토리로 시작하기」도 없다 (서버도 409 already_member).

   등급 (낮은 것부터, DB 0047 · payments-api src/plans.js): Manager < Expert < Agent
     세 등급 모두 신청 없이 결제하고 시작 (2026-12-04 대표님 — Agent 도 본사 확인 없이).
     ★ company.plan 의 manager(등급 「Manager」)와 company.role 의 manager(직책 「실장」)는 다른 낱말이다 — 섞지 않는다.

   화면 (위에서부터 먼저 맞는 것)
     업체 있음         업체 이름 · 등급(다음 결제일부터 바뀌는 등급) · 상태 · 내 역할 · 크레딧
                       대표: 등급 바꾸기 · 결제 관리(segan/billing.html)
                       주소(시·도 · 시·군·구) 줄은 모두에게, 「주소 바꾸기」는 이용 중인 업체 대표에게 — 영업 공간도
                       (2026-12-08 대표님 「영업사원도 주소도 설정 할 수 있도록」 — account-api POST /partner/company/region)
                       Agent 대표: 직원(내보내기) · 직원 초대(링크) — .me-pt-staff 한 덩이, 마이페이지 인사 › 직원(#staff)
                       화면에서만 보인다 (segan/me.js · shell.css data-me-view). Manager · Expert 는 인력 도구가 없다
                       (2026-11-09 대표님 결정 — account-api STAFF_TOOL_PLANS)
                       실장 · 직원: 업체 이름 · 내 역할 · 크레딧만
                       정지(suspended) 「결제가 멈춰 있어 읽기만 됩니다」, 해지(closed) 「해지된 업체입니다」
     등급 바꾸기(대표 · 이용 중) — 다음 결제일부터 (일할 계산 없음, account-api POST /partner/plan)
                       낮은 등급이면 「내리기」, 높은 등급이면 「올리기」 (Agent 도 예약으로)
     회사 등록 요청(Expert · Agent 대표 · 이용 중) — 2026-12-04 대표님 답 ②(단추를 따로) · 평가 받는 등급 Expert · Agent
                       「회사 등록 요청」 → 대표자 · 연락처 · 사업자번호 · 하는 일 → POST /partner/apply (kind register)
                       단계 3칸 (요청 접수 → 미팅 예정 → 평가 마침), 미팅 시각은 한국 시간, 「요청 거두기」 · 보류면 다시 요청
     다시 시작(대표 · 정지 · 해지) — 세 등급 중 고르고 결제
     그 밖             「팩토리로 시작하기」 카드 셋 + 등급 비교(segan/plans.html) 링크
                       결제하고 시작: 업체 이름 · 시·도 · 시·군·구 → 카드 등록

   사업자등록증 첫 달 무료 (2026-11-21 대표님 계획 승인 — 새 업체 · 모든 등급 / 카드 먼저 · 30일 뒤 자동 결제 /
   자동 확인 + 의심 건 본사 검토 / 사업자번호당 1회 · 계속사업자만. DB 0077)
     account-api  GET /partner/cert            내 사업자등록증 · 무료를 받을 수 있는가 { cert, trial: { eligible, reason, days } }
                  POST /partner/cert           사진 바이트(JPEG) — 올리면 AI 가 읽은 값(extracted)이 함께 온다
                  POST /partner/cert/confirm   { biz_no, company_name, representative_name, open_date } — 사람이 확인한 값으로 자동 확인
     업체가 아직 없는 사람의 화면(시작하기) 맨 위에 사업자등록증 칸(.me-pt-cert)을 둔다.
       없음 → 「사업자등록증 사진 올리기」 / 올림(uploaded) → 읽은 값 확인 칸 / 검토(review) · 반려(rejected) → 안내 + 다시 올리기 /
       확인됨(verified) · 받을 수 있음 → 「첫 달 무료」 — 아래 결제 칸의 글 · 단추가 「오늘 0원 · 첫 결제일 · 금액」으로 바뀌고
       카드 등록 때 partnerSignup 에 trial: true 를 싣는다 (payments-api 가 받을 수 있는지 다시 본다 — 못 받으면 결제 없이 멈춘다).
     사진은 영수증과 같게 캔버스로 다시 그려 JPEG 로(EXIF 빠짐 · 긴 변 2576px · 5MB 까지). 이 기기에서 못 여는 사진(HEIC 등)은 안내만.
     /partner/cert 를 못 읽으면(서버 준비 전 · 오류) 칸을 보이지 않는다 — 지금처럼 바로 결제로 시작한다.

   결제 — pricing.html 과 같은 토스 requestBillingAuth → billing-success.html?plan=…
     떠나기 전에 sessionStorage partnerSignup 에 { plan, company?, returnTo, trial? } 를 둔다 (billing-success.html 이 읽는다).
     returnTo = 결제 뒤 앱으로 돌아올 곳 (이 업체 칸, 같은 사이트 안 경로).
     창을 닫았거나 못 열었으면 지운다. 실패해 돌아오면(me.html?failed=1) 그 안내를 업체 칸에 보인다.
   지우는 동작(요청 거두기 · 내보내기 · 초대 취소 · 등급 예약)은 페이지 안에서 한 번 더 묻는다.
   대표 넘기기 (2026-12-09 대표님 — account-api POST /partner/members/:user_id/owner): 대표가 활동 중인 구성원 한 명에게
     대표를 넘긴다 (나는 실장이 된다). 구성원 줄의 「대표 넘기기」 → 가운데 창(SeganShell.sheet)에서 한 번 더 확인.
     Agent 는 직원 목록(#staff)의 줄에, 직원 화면이 없는 등급은 구성원이 있을 때만 팩토리 칸 아래 「구성원」 묶음에 둔다.
     정지 · 해지된 팩토리에는 두지 않는다 (그때는 탈퇴하면 팩토리가 함께 닫힌다 — segan/settings.js).
     확인 창의 둘째 글은 구독 이어받기(payments-api POST /subscription/takeover, 2026-12-10 대표님 r1)가 열렸는가에 따라 다르다 —
       열림: 새 대표가 「구독 관리」에서 자기 카드로 이어받을 수 있다 · 닫힘: 지금처럼 구독이 끝나야 내가 탈퇴할 수 있다.
       열렸는가 = payments-api GET /subscription 의 takeover.open (모두에게 열었거나 관리자). 넘길 구성원이 있는 대표만 읽는다,
       못 읽으면 닫힌 글.
   ============================================================ */
/* global window, document, location, history, navigator, sessionStorage, fetch */
(function () {
  'use strict';

  // 등급 이름 (company.plan) — 직책 이름 ROLE_LABEL 의 manager(실장)와 다르다
  var PLAN_LABEL = { manager: 'Manager', expert: 'Expert', agent: 'Agent' };
  var PLAN_LADDER = ['manager', 'expert', 'agent']; // 낮은 것부터 (DB 0047)
  var SELF_SERVE = ['manager', 'expert', 'agent']; // 신청 없이 결제하고 시작 · 서로 예약으로 바꾸기 (2026-12-04 Agent 도)
  var REGISTER_PLANS = ['expert', 'agent']; // 회사 등록 요청 → 본사 평가 (account-api REGISTER_PLANS · DB 0100)
  var ROLE_LABEL = { owner: '대표', manager: '실장', staff: '직원' };
  var COMPANY_STATUS = { active: '이용 중', suspended: '결제 멈춤', closed: '해지됨' };
  var MEMBER_STATUS = { active: '활동 중', removed: '내보냄' };
  // 대표 넘기기 (2026-12-09 대표님) — 넘긴 사람은 실장이 된다 (account-api FORMER_OWNER_ROLE)
  var HANDOFF = {
    title: '대표 넘기기',
    ask: '{who} 님에게 팩토리 대표를 넘길까요? 넘기면 나는 실장이 되고, 구성원 · 등급 · 결제 관리는 새 대표가 합니다.',
    // 둘째 글 — 구독 이어받기가 열렸으면 noteOpen, 아니면 noteClosed (handoffNote)
    noteOpen:
      '넘긴 뒤에도 구독은 우선 내 카드로 결제됩니다. 새 대표가 「구독 관리」에서 자기 카드를 등록해 구독을 이어받으면, 다음 결제부터 새 대표의 카드로 결제되고 나는 탈퇴할 수 있습니다. 팩토리 크레딧 자동충전은 꺼집니다.',
    noteClosed:
      '넘긴 뒤에도 구독은 내 카드로 결제됩니다. 새 대표가 구독을 해지하고 이용 기간이 끝나야 내가 탈퇴할 수 있습니다. 팩토리 크레딧 자동충전은 꺼집니다.',
    yes: '넘기기',
    done: '대표를 넘겼습니다.',
  };
  var APP_STEPS = ['요청 접수', '미팅 예정', '평가 마침'];
  var INVITE_ROLES = ['manager', 'staff'];
  var STAFF_PLANS = ['agent']; // 직원 · 초대를 보이는 등급 — account-api STAFF_TOOL_PLANS 와 같다

  var SIGNUP_KEY = 'partnerSignup'; // billing-success.html 이 읽는다
  var INVITE_PATH = '/segan/join.html#t=';
  var BILLING_PAGE = 'billing.html'; // 앱 안 구독 관리 (segan/billing.html — billing.html 과 같은 화면)
  var PLANS_PAGE = 'plans.html'; // 앱 안 「구독」 — 등급 넷의 도구 · 금액 비교 (segan/plans.html)
  var CONSULT_PAGE = 'consult.html'; // 앱 안 일반 상담 신청서 (consultation.html 과 같은 칸)
  var FAIL_PATH = '/segan/me.html?failed=1';
  var RETURN_TO = '/segan/me.html#partner'; // billing-success.html 의 「돌아가기」

  // DB 의 CHECK 와 같은 형식 (partner_applications) — 서버도 같은 것을 본다
  var PHONE_RE = /^[0-9][0-9-]{7,19}$/;
  var BIZNO_RE = /^[0-9]{3}-?[0-9]{2}-?[0-9]{5}$/;
  var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var TOKEN_RE = /^[A-Za-z0-9_-]{20,100}$/;

  var GENERIC_ERR = '처리하지 못했습니다. 잠시 후 다시 시도해 주세요.';
  var PAY_MODULE_ERR = '결제 모듈을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.';
  var FAILED_MSG = '결제가 완료되지 않았습니다. 다시 시도해 주세요.'; // pricing.html 과 같은 글

  // 회사 등록 요청 칸 — company: 업체 값을 쓰는 칸 (서버도 업체 값으로 채운다 — 화면에는 보이지 않는다)
  var APPLY_FIELDS = [
    { name: 'company_name', label: '팩토리 이름', max: 100, company: 'name' },
    { name: 'representative_name', label: '대표자 이름', max: 50 },
    {
      name: 'contact_phone',
      label: '연락처',
      re: PHONE_RE,
      bad: '연락처는 숫자와 - 로 적어 주세요. (예: 010-1234-5678)',
    },
    { name: 'sido', label: '시·도', max: 20, company: 'sido' },
    { name: 'gugun', label: '시·군·구', max: 40, company: 'gugun' },
    {
      name: 'business_number',
      label: '사업자등록번호',
      re: BIZNO_RE,
      bad: '사업자등록번호 10자리를 적어 주세요. (예: 123-45-67890)',
    },
    { name: 'intro', label: '하는 일 한 줄', max: 200 },
  ];

  // 사업자등록증 — 자동 확인에서 막힌 까닭(account-api 가 decision_reason 에 적는 코드). 본사가 반려한 글은 그대로 보인다
  var CERT_REJECT = {
    checksum: '사업자등록번호가 올바르지 않습니다. 번호를 확인해 다시 올려 주세요.',
    already_used: '이 사업자등록번호는 이미 첫 달 무료를 받았습니다.',
    not_active: '휴업 · 폐업 상태의 사업자는 첫 달 무료를 받을 수 없습니다.',
  };
  var CERT_FIELDS = [
    {
      name: 'biz_no',
      label: '사업자등록번호',
      re: BIZNO_RE,
      bad: '사업자등록번호 10자리를 적어 주세요. (예: 123-45-67890)',
    },
    { name: 'company_name', label: '상호', max: 100 },
    { name: 'representative_name', label: '대표자', max: 60 },
    { name: 'open_date', label: '개업일', re: /^\d{4}-\d{2}-\d{2}$/, bad: '개업일을 골라 주세요.' },
  ];
  // 사진 — segan/ledger.js 와 같은 한도 (긴 변 · 화소 · 바이트 · JPEG 품질)
  var CERT_PHOTO = { edge: 2576, pixels: 3750000, bytes: 5242880, quality: 0.85 };
  var CERT_OPEN_FAIL = '이 기기에서 열 수 없는 사진입니다. JPG · PNG 사진으로 올려 주세요.';
  var TRIAL_DAYS = 30; // payments-api GET /plans 의 trial_days 를 못 읽었을 때만

  var P = {
    sb: null,
    session: null,
    base: '', // account-api
    pay: '', // payments-api
    me: null, // GET /partner/me data
    plans: null, // GET /plans data { client_key, plans: [{ id, price_krw }] }
    takeoverOpen: false, // 구독 이어받기가 열렸나 (GET /subscription takeover.open) — 대표 넘기기 확인 글
    credits: {}, // credit_plans tier → monthly_credits
    wallet: null, // my_credit_wallet 한 줄
    cert: null, // GET /partner/cert data { cert, trial } — 못 읽으면 null (사업자등록증 칸 없음)
    open: null, // 'manager' | 'expert' | 'agent' | 'upgrade' | 'invite'
    // 한 번 더 묻는 동작 키 ('withdraw' · 'remove:<id>' · 'revoke:<id>' · 'owner:<id>' · 'plan:manager' · 'plan:expert' · 'plan:cancel')
    ask: null,
    invite: null, // 방금 만든 초대 { id, role, expires_at, link }
    msg: '',
    err: '',
    busy: false,
    scrolled: false,
  };

  var $ = function (id) {
    return document.getElementById(id);
  };

  // ── 글자 ───────────────────────────────────────────────
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function num(n) {
    return Number(n || 0).toLocaleString('ko-KR');
  }

  function won(n) {
    return num(n) + '원';
  }

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  /** 한국 시간 — 미팅 시각 · 초대 기한 (ISO UTC 로 온다) */
  function kst(iso) {
    var t = Date.parse(iso);
    if (isNaN(t)) return null;
    return new Date(t + 9 * 3600 * 1000);
  }

  function kstDay(iso) {
    var k = kst(iso);
    if (!k) return '';
    return k.getUTCFullYear() + '.' + pad(k.getUTCMonth() + 1) + '.' + pad(k.getUTCDate());
  }

  function kstTime(iso) {
    var k = kst(iso);
    if (!k) return '';
    var W = ['일', '월', '화', '수', '목', '금', '토'];
    return (
      kstDay(iso) +
      ' (' +
      W[k.getUTCDay()] +
      ') ' +
      pad(k.getUTCHours()) +
      ':' +
      pad(k.getUTCMinutes())
    );
  }

  /** 은/는 — 마지막 글자에 받침이 있으면 「은」 (segan/shell.js 와 같다) */
  function topic(word) {
    var c = word.charCodeAt(word.length - 1) - 0xac00;
    return word + (c >= 0 && c < 11172 && c % 28 !== 0 ? '은' : '는');
  }

  function planName(plan) {
    return PLAN_LABEL[plan] || String(plan || '');
  }

  /** 등급 순서 (모르는 등급은 -1) */
  function planRank(plan) {
    return PLAN_LADDER.indexOf(plan);
  }

  /**
   * 이용 중인 업체의 등급 바꾸기 — [{ plan, how }] (낮은 것부터). how:
   *   down  지금보다 낮은 등급 — 다음 결제일부터 내리기 (예약)
   *   up    지금보다 높은 등급 — 다음 결제일부터 올리기 (예약 · 2026-12-04 Agent 도 신청 없이)
   * 이미 예약한 등급은 뺀다. account-api POST /partner/plan 과 같은 판단 (서버가 다시 본다).
   */
  function planChanges(c) {
    if (!c || planRank(c.plan) < 0) return [];
    var out = [];
    PLAN_LADDER.forEach(function (p) {
      if (p === c.plan || p === c.next_plan) return;
      out.push({ plan: p, how: planRank(p) < planRank(c.plan) ? 'down' : 'up' });
    });
    return out;
  }

  /** 정지 · 해지된 업체가 다시 시작할 수 있는 등급 (낮은 것부터) — 셋 다 (payments-api restartWithOtherPlan) */
  function restartPlans(c) {
    return c ? PLAN_LADDER.slice() : [];
  }

  /** 회사 등록 요청을 보이는가 — 이용 중인 Expert · Agent 팩토리 대표 (account-api POST /partner/apply 와 같은 판단) */
  function canRegister(c) {
    return !!(c && c.role === 'owner' && c.status === 'active' && REGISTER_PLANS.indexOf(c.plan) >= 0);
  }

  function region(x) {
    return [x && x.sido, x && x.gugun].filter(Boolean).join(' ');
  }

  // ── 판정 · 신청 본문 (순수 함수 — 시험이 직접 부른다) ─────────
  /** 보일 화면 — hidden | company | start (2026-12-04 — 업체 없이 신청을 기다리는 화면은 없다, 바로 결제하고 시작) */
  function viewOf(d) {
    if (!d || typeof d !== 'object' || d.hq_member || d.platform_member) return 'hidden';
    return d.company ? 'company' : 'start';
  }

  /**
   * 회사 등록 요청 본문 — 앞뒤 공백을 자르고 형식을 본다. → { body } | { field, error }
   * company 가 있으면 업체 이름 · 지역은 업체 값을 넣는다 (서버도 업체 값으로 채운다)
   */
  function applyBody(values, company) {
    var v = values || {};
    var body = {};
    for (var i = 0; i < APPLY_FIELDS.length; i++) {
      var f = APPLY_FIELDS[i];
      var fromCompany = company && f.company;
      var raw = fromCompany ? company[f.company] : v[f.name];
      var val = String(raw == null ? '' : raw).trim();
      body[f.name] = val;
      if (fromCompany) continue;
      if (!val) {
        if (f.name === 'sido' || f.name === 'gugun')
          return { field: f.name, error: '시·도와 시·군·구를 골라 주세요.' };
        return { field: f.name, error: f.label + josa(f.label) + ' 적어 주세요.' };
      }
      if (f.max && val.length > f.max)
        return { field: f.name, error: topic(f.label) + ' ' + f.max + '자까지 적을 수 있습니다.' };
      if (f.re && !f.re.test(val)) return { field: f.name, error: f.bad };
    }
    return { body: body };
  }

  /** 을/를 */
  function josa(word) {
    var c = word.charCodeAt(word.length - 1) - 0xac00;
    return c >= 0 && c < 11172 && c % 28 !== 0 ? '을' : '를';
  }

  /** 팩토리 시작 (세 등급) — 업체 이름 · 시·도 · 시·군·구 → { company } | { field, error } */
  function startCompany(values) {
    var v = values || {};
    var name = String(v.name == null ? '' : v.name).trim();
    var sido = String(v.sido == null ? '' : v.sido).trim();
    var gugun = String(v.gugun == null ? '' : v.gugun).trim();
    if (!name) return { field: 'name', error: '팩토리 이름을 적어 주세요.' };
    if (name.length > 100)
      return { field: 'name', error: '팩토리 이름은 100자까지 적을 수 있습니다.' };
    if (!sido || sido.length > 20)
      return { field: 'sido', error: '시·도와 시·군·구를 골라 주세요.' };
    if (!gugun || gugun.length > 40)
      return { field: 'gugun', error: '시·도와 시·군·구를 골라 주세요.' };
    return { company: { name: name, sido: sido, gugun: gugun } };
  }

  /** 업체 주소 바꾸기 — 시·도 · 시·군·구 → { body } | { field, error } (account-api 와 같은 한도) */
  function regionBody(values) {
    var v = values || {};
    var sido = String(v.sido == null ? '' : v.sido).trim();
    var gugun = String(v.gugun == null ? '' : v.gugun).trim();
    if (!sido || sido.length > 20) return { field: 'sido', error: '시·도와 시·군·구를 골라 주세요.' };
    if (!gugun || gugun.length > 40)
      return { field: 'gugun', error: '시·도와 시·군·구를 골라 주세요.' };
    return { body: { sido: sido, gugun: gugun } };
  }

  /** 초대 링크 — 서버는 토큰만 준다. 링크는 화면이 만든다 */
  function inviteLink(origin, token) {
    return origin + INVITE_PATH + token;
  }

  /** 아직 쓸 수 있는 초대 (수락 · 취소 · 만료 아님) */
  function openInvites(list, now) {
    var t = now == null ? Date.now() : now;
    return (Array.isArray(list) ? list : []).filter(function (i) {
      if (!i || i.accepted_at || i.revoked_at) return false;
      var e = Date.parse(i.expires_at);
      return !isNaN(e) && e > t;
    });
  }

  // ── 그리기 조각 ─────────────────────────────────────────
  function fact(label, value) {
    return '<div><dt>' + esc(label) + '</dt><dd>' + esc(value) + '</dd></div>';
  }

  function errBox() {
    return '<p class="mk-error" data-err role="alert" hidden></p>';
  }

  /** 월 금액 · 크레딧 월 N — /plans · credit_plans 에서 (못 읽은 것은 뺀다) */
  function planInfo(plan) {
    var list = (P.plans && Array.isArray(P.plans.plans) && P.plans.plans) || [];
    var p = null;
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === plan) p = list[i];
    var parts = [];
    if (p && p.price_krw != null) parts.push('월 ' + won(p.price_krw));
    if (P.credits[plan] != null) parts.push('크레딧 월 ' + num(P.credits[plan]));
    return parts.join(' · ');
  }

  function infoLine(plan) {
    var t = planInfo(plan);
    return t ? '<p class="me-pt-info">' + esc(t) + '</p>' : '';
  }

  /** 한 번 더 묻기 — P.ask 가 key 면 확인 칸, 아니면 원래 단추 */
  function askOr(key, normal, text, yes) {
    if (P.ask !== key) return normal;
    return (
      '<div class="rd-confirm me-pt-ask"><p class="mk-note">' +
      esc(text) +
      '</p><div class="rd-acts"><button type="button" class="mk-btn mk-btn--solid" data-act="yes">' +
      esc(yes) +
      '</button><button type="button" class="mk-btn" data-act="no">그만두기</button></div></div>'
    );
  }

  function btn(act, label, solid, extra) {
    return (
      '<button type="button" class="mk-btn' +
      (solid ? ' mk-btn--solid' : '') +
      '" data-act="' +
      act +
      '"' +
      (extra || '') +
      '>' +
      esc(label) +
      '</button>'
    );
  }

  function acts(inner) {
    return '<div class="rd-acts">' + inner + '</div>';
  }

  function input(name, label, o) {
    var x = o || {};
    return (
      '<label class="mk-input"><span>' +
      esc(label) +
      '</span><input name="' +
      name +
      '" type="' +
      (x.type || 'text') +
      '"' +
      (x.max ? ' maxlength="' + x.max + '"' : '') +
      (x.mode ? ' inputmode="' + x.mode + '"' : '') +
      (x.auto ? ' autocomplete="' + x.auto + '"' : '') +
      (x.ph ? ' placeholder="' + esc(x.ph) + '"' : '') +
      (x.value ? ' value="' + esc(x.value) + '"' : '') +
      ' /></label>'
    );
  }

  /** 시·도 · 시·군·구 — segan/regions.js (signup.html 과 같은 목록). sido · gugun 을 주면 그 값을 고른 채로 */
  function regionHtml(sido, gugun) {
    var R = window.SeganRegions || {};
    var list = (sido && R[sido]) || [];
    var opt = function (v, on) {
      return '<option value="' + esc(v) + '"' + (on ? ' selected' : '') + '>' + esc(v) + '</option>';
    };
    return (
      '<div class="cs-region"><label class="mk-input"><span>시·도</span><select name="sido">' +
      '<option value="">시/도 선택</option>' +
      Object.keys(R)
        .map(function (s) {
          return opt(s, s === sido);
        })
        .join('') +
      '</select></label><label class="mk-input"><span>시·군·구</span><select name="gugun"' +
      (list.length ? '' : ' disabled') +
      '>' +
      '<option value="">시/군/구 선택</option>' +
      list
        .map(function (g) {
          return opt(g, g === gugun);
        })
        .join('') +
      '</select></label></div>'
    );
  }

  /** 업체 주소 바꾸기 칸 (대표 · 이용 중) — 지금 값을 고른 채로 */
  function regionFormHtml(c) {
    return (
      '<form class="me-pt-form" data-form="region" novalidate>' +
      '<p class="me-pt-title">주소 바꾸기</p>' +
      regionHtml(c.sido || '', c.gugun || '') +
      errBox() +
      acts(
        '<button type="submit" class="mk-btn mk-btn--solid">저장</button>' + btn('close', '닫기')
      ) +
      '</form>'
    );
  }

  function fillGugun(form) {
    var R = window.SeganRegions || {};
    var sido = form.querySelector('select[name="sido"]');
    var gugun = form.querySelector('select[name="gugun"]');
    if (!sido || !gugun) return;
    var list = R[sido.value] || [];
    gugun.innerHTML =
      '<option value="">시/군/구 선택</option>' +
      list
        .map(function (g) {
          return '<option value="' + esc(g) + '">' + esc(g) + '</option>';
        })
        .join('');
    gugun.disabled = !list.length;
  }

  // ── 사업자등록증 · 첫 달 무료 ────────────────────────────
  /** 첫 달 무료로 시작할 수 있는가 — 서버가 받을 수 있다고 한 때만 (결제 때 서버가 다시 본다) */
  function trialOn() {
    return !!(P.cert && P.cert.trial && P.cert.trial.eligible === true);
  }

  function trialDays() {
    var d = P.plans && Number(P.plans.trial_days);
    return d > 0 ? d : TRIAL_DAYS;
  }

  function planPrice(plan) {
    var list = (P.plans && Array.isArray(P.plans.plans) && P.plans.plans) || [];
    for (var i = 0; i < list.length; i++)
      if (list[i] && list[i].id === plan && list[i].price_krw != null) return list[i].price_krw;
    return null;
  }

  /** 첫 결제일 — 오늘 + 무료 기간 (한국 시간 「M월 D일」) */
  function firstChargeDay(now) {
    var t = new Date((now || Date.now()) + trialDays() * 86400000 + 9 * 3600000);
    return t.getUTCMonth() + 1 + '월 ' + t.getUTCDate() + '일';
  }

  /** 카드 등록 앞에 적는 글 — 무료면 「오늘 0원 · 첫 결제일 · 금액 · 그 전에 해지하면 결제 없음」 */
  function payNote(plan, normal) {
    if (!trialOn()) return normal;
    var price = planPrice(plan);
    return (
      '카드를 등록해도 오늘은 결제되지 않습니다. ' +
      trialDays() +
      '일 뒤인 ' +
      firstChargeDay() +
      '에 첫 결제' +
      // 「첫 결제 ○○원이」 · 금액을 못 읽었으면 「첫 결제가」
      (price != null ? ' ' + won(price) + '이' : '가') +
      ' 진행되고, 그 전에 해지하면 결제되지 않습니다.'
    );
  }

  function bizNoText(v) {
    var d = String(v || '').replace(/\D/g, '');
    return d.length === 10
      ? d.slice(0, 3) + '-' + d.slice(3, 5) + '-' + d.slice(5)
      : String(v || '');
  }

  /** 읽은 값 확인 칸의 처음 값 — 사람이 확인한 값이 있으면 그것, 없으면 AI 가 읽은 값 */
  function certValues(cert) {
    var x = (cert && cert.extracted && typeof cert.extracted === 'object' && cert.extracted) || {};
    var out = {};
    CERT_FIELDS.forEach(function (f) {
      var v = cert && cert[f.name] != null ? cert[f.name] : x[f.name];
      out[f.name] = v == null ? '' : String(v);
    });
    if (out.biz_no) out.biz_no = bizNoText(out.biz_no);
    return out;
  }

  /** 확인 칸 값 → { body } | { error, field } */
  function certBody(values) {
    var body = {};
    for (var i = 0; i < CERT_FIELDS.length; i++) {
      var f = CERT_FIELDS[i];
      var v = String((values && values[f.name]) || '').trim();
      if (!v) return { error: f.label + josa(f.label) + ' 적어 주세요.', field: f.name };
      if (f.max && v.length > f.max)
        return { error: f.label + '은(는) ' + f.max + '자까지 적을 수 있습니다.', field: f.name };
      if (f.re && !f.re.test(v)) return { error: f.bad, field: f.name };
      body[f.name] = f.name === 'biz_no' ? v.replace(/\D/g, '') : v;
    }
    return { body: body };
  }

  /** 올릴 크기 — 긴 변 · 화소 한도 안으로, 키우지 않는다 (segan/ledger.js fitSize 와 같은 셈) */
  function certFit(width, height) {
    var s = Math.min(
      1,
      CERT_PHOTO.edge / Math.max(width, height),
      Math.sqrt(CERT_PHOTO.pixels / (width * height))
    );
    return {
      width: Math.max(1, Math.floor(width * s)),
      height: Math.max(1, Math.floor(height * s)),
    };
  }

  /** 기기에서 열기 · JPEG 로 다시 그리기 — 시험이 바꿔 낀다 (SeganPartner.media) */
  var media = {
    decode: function (file) {
      return new Promise(function (resolve, reject) {
        var url = window.URL.createObjectURL(file);
        var img = new window.Image();
        img.onload = function () {
          resolve({
            source: img,
            width: img.naturalWidth,
            height: img.naturalHeight,
            release: function () {
              window.URL.revokeObjectURL(url);
            },
          });
        };
        img.onerror = function () {
          window.URL.revokeObjectURL(url);
          reject(new Error('decode'));
        };
        img.src = url;
      });
    },
    /** → Promise<Blob | null> — 흰 바탕에 그린 JPEG (위치 같은 EXIF 는 따라오지 않는다) */
    encode: function (source, width, height) {
      return new Promise(function (resolve) {
        var c = document.createElement('canvas');
        c.width = width;
        c.height = height;
        var ctx = c.getContext && c.getContext('2d');
        if (!ctx || !c.toBlob) return resolve(null);
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(source, 0, 0, width, height);
        c.toBlob(resolve, 'image/jpeg', CERT_PHOTO.quality);
      });
    },
  };

  /** 사진 하나 → { blob } | { error } */
  async function certPhoto(file) {
    var img = null;
    try {
      img = await media.decode(file);
    } catch {
      return { error: CERT_OPEN_FAIL };
    }
    try {
      if (!img || !(img.width > 0 && img.height > 0)) return { error: CERT_OPEN_FAIL };
      var size = certFit(img.width, img.height);
      var blob = await media.encode(img.source, size.width, size.height);
      if (!blob || !blob.size) return { error: '사진을 JPEG로 바꾸지 못했습니다.' };
      if (blob.size > CERT_PHOTO.bytes) return { error: '사진이 5MB를 넘습니다.' };
      return { blob: blob };
    } catch {
      return { error: '사진을 JPEG로 바꾸지 못했습니다.' };
    } finally {
      if (img && img.release) img.release();
    }
  }

  /** 사진 고르기 단추 — label 안의 file input (data-cert-file). 사진만, 한 장 */
  function certPick(label, solid) {
    return (
      '<label class="mk-btn' +
      (solid ? ' mk-btn--solid' : '') +
      ' me-pt-pick"><input type="file" accept="image/jpeg,image/png" data-cert-file />' +
      esc(label) +
      '</label>'
    );
  }

  function certConfirmHtml(cert) {
    var v = certValues(cert);
    var read = !!(cert.extracted && typeof cert.extracted === 'object');
    return (
      '<form class="me-pt-form me-pt-cert" data-form="cert" data-cert="uploaded" novalidate>' +
      '<p class="me-pt-title">사업자등록증에서 읽은 내용을 확인해 주세요</p>' +
      '<p class="mk-note">' +
      (read
        ? '사진과 다른 곳이 있으면 고쳐 주세요.'
        : '사진을 읽지 못했습니다. 사업자등록증을 보고 직접 적어 주세요.') +
      '</p>' +
      input('biz_no', '사업자등록번호', {
        mode: 'numeric',
        max: 12,
        ph: '123-45-67890',
        value: v.biz_no,
      }) +
      input('company_name', '상호', { max: 100, value: v.company_name }) +
      input('representative_name', '대표자', { max: 60, value: v.representative_name }) +
      input('open_date', '개업일', { type: 'date', value: v.open_date }) +
      errBox() +
      acts(
        '<button type="submit" class="mk-btn mk-btn--solid">확인</button>' +
          certPick('다른 사진 올리기')
      ) +
      '</form>'
    );
  }

  /** 사업자등록증 칸 — 업체가 아직 없는 사람의 화면 맨 위. 못 읽었으면(P.cert 없음) 빈 글 */
  function certHtml() {
    var c = P.cert;
    if (!c || typeof c !== 'object') return '';
    var cert = c.cert && typeof c.cert === 'object' ? c.cert : null;
    var st = cert ? cert.status : 'none';
    var days = trialDays();
    if (st === 'uploaded') return certConfirmHtml(cert);
    var box = function (state, title, note, actions) {
      return (
        '<div class="me-pt-box me-pt-cert" data-cert="' +
        state +
        '"><p class="me-pt-title">' +
        esc(title) +
        '</p><p class="mk-note">' +
        esc(note) +
        '</p>' +
        errBox() +
        (actions ? acts(actions) : '') +
        '</div>'
      );
    };
    if (st === 'verified') {
      var who = [cert.company_name, bizNoText(cert.biz_no)].filter(Boolean).join(' · ');
      if (trialOn())
        return box(
          'verified',
          '사업자등록증이 확인됐습니다 — 첫 달 무료',
          (who ? who + '. ' : '') +
            '아래에서 등급을 골라 카드를 등록하면 오늘은 결제되지 않고, ' +
            days +
            '일 뒤에 첫 결제가 진행됩니다.',
          ''
        );
      return box(
        'used',
        '사업자등록증이 확인됐습니다',
        (who ? who + '. ' : '') +
          CERT_REJECT.already_used +
          ' 아래에서 바로 결제하고 시작할 수 있습니다.',
        ''
      );
    }
    if (st === 'review')
      return box(
        'review',
        '사업자등록증을 본사에서 확인하고 있습니다',
        '확인이 끝나면 알림을 보내 드립니다. 기다리지 않고 아래에서 바로 결제하고 시작할 수도 있습니다 (그때는 첫 달 무료가 적용되지 않습니다).',
        certPick('다른 사진 올리기')
      );
    if (st === 'rejected') {
      var why = CERT_REJECT[cert.decision_reason];
      return box(
        'rejected',
        '사업자등록증을 확인하지 못했습니다',
        why ||
          (cert.decision_reason ? '본사 확인 결과: ' + cert.decision_reason : '다시 올려 주세요.'),
        cert.decision_reason === 'already_used' ? '' : certPick('다시 올리기', true)
      );
    }
    return box(
      'none',
      '사업자등록증을 올리면 첫 달 무료',
      '사업자등록증 사진을 올리면 번호를 확인한 뒤, 카드를 등록할 때 첫 달이 결제되지 않습니다. 사업자등록번호마다 한 번, 계속사업자만 받을 수 있습니다.',
      certPick('사업자등록증 사진 올리기', true)
    );
  }

  // ── 화면: 팩토리로 시작하기 ───────────────────────────────
  function card(plan, how, label, act) {
    var on = P.open === plan;
    return (
      '<div class="me-pt-card" data-plan="' +
      plan +
      '"><b class="me-pt-name">' +
      esc(planName(plan)) +
      '</b>' +
      infoLine(plan) +
      '<p class="me-pt-how">' +
      esc(how) +
      '</p>' +
      btn(act, label, !on, ' aria-expanded="' + on + '"') +
      '</div>'
    );
  }

  /** 등급 비교 링크 — segan/plans.html (등급마다 쓸 수 있는 도구 · 금액) */
  function compareLink() {
    return (
      '<p class="me-pt-more"><a class="mk-link" href="' +
      PLANS_PAGE +
      '">등급별 도구 · 금액 비교</a></p>'
    );
  }

  /** 팩토리 시작 (세 등급) — 업체 이름 · 지역 → 카드 등록 (data-form 은 등급) */
  function startFormHtml(plan) {
    return (
      '<form class="me-pt-form" data-form="' +
      plan +
      '" novalidate>' +
      '<p class="me-pt-title">' +
      esc(planName(plan) + ' 로 시작하기') +
      '</p>' +
      input('name', '팩토리 이름', { max: 100, auto: 'organization' }) +
      regionHtml() +
      '<p class="mk-note">' +
      esc(payNote(plan, '카드를 등록하면 첫 달이 결제되고 바로 시작합니다.')) +
      '</p>' +
      errBox() +
      acts(
        '<button type="submit" class="mk-btn mk-btn--solid">' +
          (trialOn() ? '카드 등록하고 무료로 시작' : '카드 등록하고 시작') +
          '</button>' +
          btn('close', '닫기')
      ) +
      '</form>'
    );
  }

  /** 회사 등록 요청 칸 — 업체 이름 · 지역은 업체 값 (칸이 없다) */
  function registerFormHtml() {
    return (
      '<form class="me-pt-form" data-form="apply" novalidate>' +
      '<p class="me-pt-title">회사 등록 요청</p>' +
      input('representative_name', '대표자 이름', { max: 50, auto: 'name' }) +
      input('contact_phone', '연락처', {
        type: 'tel',
        mode: 'tel',
        max: 20,
        auto: 'tel',
        ph: '010-1234-5678',
      }) +
      input('business_number', '사업자등록번호', { mode: 'numeric', max: 12, ph: '123-45-67890' }) +
      input('intro', '하는 일 한 줄', { max: 200, ph: '예: 주방 · 붙박이장 시공' }) +
      '<p class="mk-note">요청을 받으면 본사가 연락해 현장 미팅을 잡고 팩토리를 평가합니다.</p>' +
      errBox() +
      acts(
        '<button type="submit" class="mk-btn mk-btn--solid">요청 보내기</button>' +
          btn('close', '닫기')
      ) +
      '</form>'
    );
  }

  function startHtml() {
    var free = trialOn();
    var how = free ? '카드 등록 · 첫 달 무료' : '결제하면 바로 시작';
    var go = free ? '무료로 시작' : '결제하고 시작';
    return (
      '<p class="me-pt-lead">팩토리로 시작하면 직원과 크레딧을 함께 씁니다.</p>' +
      certHtml() +
      '<div class="me-pt-cards">' +
      card('manager', how, go, 'open-manager') +
      card('expert', how, go, 'open-expert') +
      card('agent', how, go, 'open-agent') +
      '</div>' +
      compareLink() +
      (SELF_SERVE.indexOf(P.open) >= 0 ? startFormHtml(P.open) : '')
    );
  }

  // ── 화면: 회사 등록 요청 ──────────────────────────────────
  function appStepsHtml(a) {
    var at = a.status === 'meeting' ? 1 : a.status === 'approved' ? 2 : 0;
    return (
      '<ol class="me-steps me-steps--3" aria-label="요청 단계">' +
      APP_STEPS.map(function (label, i) {
        return (
          '<li class="me-step' +
          (i <= at ? ' me-step--done' : '') +
          '"' +
          (i === at ? ' aria-current="step"' : '') +
          '>' +
          esc(label) +
          '</li>'
        );
      }).join('') +
      '</ol>'
    );
  }

  /** 요청 접수 · 미팅 (옛 Agent 신청이 열려 있어도 같은 칸 — 거두면 회사 등록을 요청할 수 있다) */
  function pendingHtml(a) {
    var facts = [];
    if (kstDay(a.created_at)) facts.push(fact('요청일', kstDay(a.created_at)));
    if (a.status === 'meeting' && kstTime(a.meeting_at))
      facts.push(fact('미팅', kstTime(a.meeting_at)));
    var note =
      a.status === 'meeting'
        ? '본사와 현장 미팅 뒤 팩토리를 평가합니다.'
        : '요청을 받았습니다. 본사가 연락해 현장 미팅을 잡습니다.';
    return (
      '<div class="me-pt-box" data-view="pending">' +
      appStepsHtml(a) +
      '<dl class="me-facts">' +
      facts.join('') +
      '</dl>' +
      '<p class="mk-note">' +
      esc(note) +
      '</p>' +
      askOr(
        'withdraw',
        acts(btn('ask-withdraw', '요청 거두기')),
        '요청을 거둘까요? 거둔 뒤에도 다시 요청할 수 있습니다.',
        '요청 거두기'
      ) +
      '</div>'
    );
  }

  /**
   * 회사 등록 요청 칸 (이용 중인 Expert · Agent 대표) — 내 가장 최근 신청으로:
   *   열린 신청 → 단계 · 거두기 / 평가 마침(register approved) → 평가일 / 보류 → 안내 + 다시 요청 / 그 밖 → 「회사 등록 요청」
   */
  function registerHtml(c, a) {
    var mine = a && typeof a === 'object' ? a : null;
    var body;
    if (mine && (mine.status === 'applied' || mine.status === 'meeting')) {
      body = pendingHtml(mine);
    } else if (mine && mine.kind === 'register' && mine.status === 'approved') {
      body =
        '<div class="me-pt-box" data-view="registered">' +
        appStepsHtml(mine) +
        '<dl class="me-facts">' +
        (kstDay(mine.decided_at) ? fact('평가일', kstDay(mine.decided_at)) : '') +
        '</dl>' +
        '<p class="mk-note">본사 평가를 마쳤습니다.</p>' +
        '</div>';
    } else {
      var held = mine && mine.kind === 'register' && mine.status === 'held';
      body =
        (held
          ? '<div class="me-pt-box" data-view="held"><p class="mk-note">회사 등록 요청이 보류되었습니다. 궁금한 점은 상담으로 물어봐 주세요. 다시 요청할 수도 있습니다.</p>' +
            acts('<a class="mk-btn" href="' + CONSULT_PAGE + '">상담 신청</a>') +
            '</div>'
          : '') +
        (P.open === 'register'
          ? registerFormHtml()
          : '<div class="me-pt-box" data-view="register">' +
            '<p class="mk-note">본사가 연락해 현장 미팅을 잡고 팩토리를 평가합니다.</p>' +
            acts(btn('open-register', '회사 등록 요청')) +
            '</div>');
    }
    return (
      '<div class="me-pt-group" data-group="register"><p class="me-pt-sub">회사 등록</p>' +
      body +
      '</div>'
    );
  }

  // ── 화면: 업체 있음 ─────────────────────────────────────
  /** 업체 통장 — my_credit_wallet 이 이 업체 통장일 때만 */
  function walletText(c) {
    var w = P.wallet;
    if (!w || w.scope !== 'company' || w.company_id !== c.id || w.balance == null) return '';
    return num(w.balance) + ' 크레딧' + (w.monthly ? ' · 월 ' + num(w.monthly) : '');
  }

  /** 대표를 넘길 수 있는 팩토리 상태 — 정지 · 해지가 아닐 때 (그때는 탈퇴하면 팩토리가 함께 닫힌다) */
  function canHandoff(c) {
    return !!c && c.role === 'owner' && c.status !== 'suspended' && c.status !== 'closed';
  }

  /** 대표를 받을 수 있는 구성원 — 활동 중 · 대표 아님 · 내가 아님 */
  function handoffTargets(d) {
    var me = P.session && P.session.user ? P.session.user.id : '';
    return (Array.isArray(d.members) ? d.members : []).filter(function (m) {
      return (
        m &&
        typeof m === 'object' &&
        m.status === 'active' &&
        m.role !== 'owner' &&
        m.user_id !== me &&
        UUID_RE.test(String(m.user_id || ''))
      );
    });
  }

  function memberName(id) {
    var list = P.me && Array.isArray(P.me.members) ? P.me.members : [];
    for (var i = 0; i < list.length; i++)
      if (list[i] && list[i].user_id === id) return list[i].name || list[i].email || '';
    return '';
  }

  function handoffAsk(who) {
    return HANDOFF.ask.replace('{who}', who || '이 구성원');
  }

  /** 확인 창 둘째 글 — 구독 이어받기가 열렸나 (P.takeoverOpen, load 가 읽는다) */
  function handoffNote() {
    return P.takeoverOpen === true ? HANDOFF.noteOpen : HANDOFF.noteClosed;
  }

  /**
   * 구성원 줄. editable = 내보내기를 둔다 (활동 중인 팩토리), handoff = 「대표 넘기기」를 둔다,
   * only = 대표를 받을 수 있는 구성원만 · 「구성원」 제목 (직원 화면이 없는 등급의 팩토리 칸)
   */
  function membersHtml(d, editable, handoff, only) {
    var me = P.session && P.session.user ? P.session.user.id : '';
    var list = only ? handoffTargets(d) : Array.isArray(d.members) ? d.members : [];
    var rows = list
      .filter(function (m) {
        return m && typeof m === 'object';
      })
      .map(function (m) {
        var other =
          m.status === 'active' &&
          m.role !== 'owner' &&
          m.user_id !== me &&
          UUID_RE.test(String(m.user_id || ''));
        var can = editable && other;
        var give = handoff && other;
        var key = 'remove:' + m.user_id;
        var giveKey = 'owner:' + m.user_id;
        var who = m.name || m.email || '이 사람';
        var state = [ROLE_LABEL[m.role] || m.role, MEMBER_STATUS[m.status] || m.status]
          .filter(Boolean)
          .join(' · ');
        return (
          '<li class="me-pt-row" data-member="' +
          esc(m.user_id) +
          '"><span class="me-pt-line"><span class="me-c-main"><b>' +
          esc(m.name || m.email || '이름 없음') +
          '</b>' +
          (m.name && m.email ? '<small>' + esc(m.email) + '</small>' : '') +
          '</span><span class="me-badge">' +
          esc(state) +
          '</span>' +
          (give && P.ask !== giveKey && P.ask !== key
            ? btn('ask-owner', HANDOFF.title, false, ' data-id="' + esc(m.user_id) + '"')
            : '') +
          (can && P.ask !== key && P.ask !== giveKey
            ? btn('ask-remove', '내보내기', false, ' data-id="' + esc(m.user_id) + '"')
            : '') +
          '</span>' +
          (give ? askOr(giveKey, '', handoffAsk(m.name || m.email) + ' ' + handoffNote(), HANDOFF.yes) : '') +
          (can
            ? askOr(
                key,
                '',
                who + josa(who) + ' 내보낼까요? 내보내면 팩토리 크레딧을 함께 쓰지 못합니다.',
                '내보내기'
              )
            : '') +
          '</li>'
        );
      });
    return (
      '<div class="me-pt-group"' +
      (only ? ' data-handoff' : '') +
      '><p class="me-pt-sub">' +
      (only ? '구성원' : '직원') +
      '</p>' +
      (rows.length
        ? '<ul class="me-pt-list">' + rows.join('') + '</ul>'
        : '<p class="me-empty">아직 직원이 없습니다.</p>') +
      '</div>'
    );
  }

  function invitesHtml(d) {
    var open = openInvites(d.invites).filter(function (i) {
      return UUID_RE.test(String(i.id || ''));
    });
    var list = open.length
      ? '<ul class="me-pt-list">' +
        open
          .map(function (i) {
            var key = 'revoke:' + i.id;
            return (
              '<li class="me-pt-row" data-invite="' +
              esc(i.id) +
              '"><span class="me-pt-line"><span class="me-c-main"><b>' +
              esc((ROLE_LABEL[i.role] || i.role) + ' 초대') +
              '</b><small>' +
              esc(kstDay(i.expires_at) + '까지') +
              '</small></span>' +
              (P.ask !== key
                ? btn('ask-revoke', '초대 취소', false, ' data-id="' + esc(i.id) + '"')
                : '') +
              '</span>' +
              askOr(key, '', '이 초대 링크를 못 쓰게 할까요?', '초대 취소') +
              '</li>'
            );
          })
          .join('') +
        '</ul>'
      : '';
    var made = '';
    if (P.invite) {
      made =
        '<div class="me-pt-box me-pt-made" data-view="invite-link">' +
        '<p class="me-pt-title">' +
        esc((ROLE_LABEL[P.invite.role] || '직원') + ' 초대 링크') +
        '</p>' +
        '<input class="me-pt-url" id="mePartnerLink" type="text" readonly aria-label="초대 링크" value="' +
        esc(P.invite.link) +
        '" />' +
        '<p class="mk-note">' +
        esc(
          (kstDay(P.invite.expires_at)
            ? kstDay(P.invite.expires_at) + '까지 쓸 수 있습니다. '
            : '') + '링크는 지금만 보이니 복사해서 보내 주세요.'
        ) +
        '</p>' +
        acts(btn('copy-invite', '링크 복사', true)) +
        '<p class="me-pt-msg" data-copy role="status"></p>' +
        '</div>';
    }
    var form =
      P.open === 'invite'
        ? '<div class="me-pt-form" data-form="invite">' +
          '<fieldset class="cs-set"><legend>어떤 역할로 초대할까요?</legend>' +
          INVITE_ROLES.map(function (r) {
            return (
              '<label class="cs-opt"><input type="radio" name="inviteRole" value="' +
              r +
              '" /><span><b>' +
              esc(ROLE_LABEL[r]) +
              '</b></span></label>'
            );
          }).join('') +
          '</fieldset>' +
          errBox() +
          acts(btn('make-invite', '링크 만들기', true) + btn('close', '닫기')) +
          '</div>'
        : acts(btn('open-invite', '직원 초대'));
    return (
      '<div class="me-pt-group"><p class="me-pt-sub">직원 초대</p>' + list + made + form + '</div>'
    );
  }

  /** 예약 취소 단추 (한 번 더 묻는다) */
  function cancelPlanHtml() {
    return askOr(
      'plan:cancel',
      acts(btn('ask-plan-cancel', '예약 취소')),
      '예약을 취소할까요? 지금 등급 그대로 이어집니다.',
      '예약 취소'
    );
  }

  /** 내리기 · 올리기 한 칸 — 그 등급의 금액 · 크레딧 + 다음 결제일부터 (한 번 더 묻는다) */
  function changeHtml(c, x) {
    var name = planName(x.plan);
    var verb = x.how === 'down' ? '내리기' : '올리기';
    var ask = x.how === 'down' ? '내릴까요?' : '올릴까요?';
    return (
      '<div class="me-pt-box" data-change="' +
      x.plan +
      '">' +
      infoLine(x.plan) +
      '<p class="mk-note">' +
      esc(
        '다음 결제일부터 ' +
          name +
          ' 금액 · 크레딧으로 바뀝니다. 그때까지는 ' +
          planName(c.plan) +
          ' 그대로입니다.'
      ) +
      '</p>' +
      askOr(
        'plan:' + x.plan,
        acts(
          btn(
            'ask-plan',
            '다음 결제일부터 ' + name + ' 로 ' + verb,
            false,
            ' data-plan="' + x.plan + '"'
          )
        ),
        '다음 결제일부터 ' + name + ' 로 ' + ask,
        name + ' 로 ' + verb
      ) +
      '</div>'
    );
  }

  /** 등급 바꾸기 (대표 · 이용 중) — 예약 · 예약 취소, 낮은 등급으로 내리기 · 높은 등급으로 올리기 (다음 결제일부터) */
  function planHtml(d) {
    var c = d.company;
    var body = '';
    if (c.next_plan) {
      body +=
        '<p class="mk-note">' +
        esc('다음 결제일부터 ' + planName(c.next_plan) + ' 로 바뀝니다.') +
        '</p>' +
        cancelPlanHtml();
    }
    planChanges(c).forEach(function (x) {
      body += changeHtml(c, x);
    });
    return body
      ? '<div class="me-pt-group" data-group="plan"><p class="me-pt-sub">등급 바꾸기</p>' +
          body +
          compareLink() +
          '</div>'
      : '';
  }

  /**
   * 다시 시작 (대표 · 정지 · 해지) — 고른 등급으로 카드 등록 · 첫 달 결제 (payments-api 가 업체를 다시 연다).
   * 업체를 새로 만들지 않으니 partnerSignup 에는 plan 만 둔다.
   */
  function restartHtml(c) {
    var list = restartPlans(c);
    if (!list.length) return '';
    return (
      '<div class="me-pt-group" data-group="restart"><p class="me-pt-sub">다시 시작하기</p>' +
      '<p class="mk-note">등급을 고르고 카드를 등록하면 첫 달이 결제되고 바로 다시 시작합니다.</p>' +
      '<div class="me-pt-cards">' +
      list
        .map(function (p) {
          return (
            '<div class="me-pt-card" data-plan="' +
            p +
            '"><b class="me-pt-name">' +
            esc(planName(p)) +
            '</b>' +
            infoLine(p) +
            '<p class="me-pt-how">' +
            esc(p === c.plan ? '지금 등급' : '바로 시작') +
            '</p>' +
            btn('restart', planName(p) + ' 로 다시 시작', p === c.plan, ' data-plan="' + p + '"') +
            '</div>'
          );
        })
        .join('') +
      '</div>' +
      errBox() +
      compareLink() +
      '</div>'
    );
  }

  function companyHtml(d) {
    var c = d.company;
    var owner = c.role === 'owner';
    var active = c.status === 'active';
    // Manager 업체 = 가구설계 영업 사원의 「내 영업 공간」 (2026-11-21 대표님)
    var sales = c.plan === 'manager';
    var facts = [fact(sales ? '영업 공간 이름' : '팩토리 이름', c.name)];
    facts.push(fact('주소', region(c) || '정하지 않음'));
    if (owner) {
      facts.push(
        fact(
          '등급',
          planName(c.plan) + (c.next_plan ? ' · 다음 결제일부터 ' + planName(c.next_plan) : '')
        )
      );
      facts.push(fact('상태', COMPANY_STATUS[c.status] || c.status));
    }
    facts.push(fact('내 역할', ROLE_LABEL[c.role] || c.role));
    var credit = walletText(c);
    if (credit) facts.push(fact('크레딧', credit));

    var notice = '';
    if (c.status === 'suspended') notice = '결제가 멈춰 있어 읽기만 됩니다.';
    else if (c.status === 'closed') notice = '해지된 팩토리입니다.';

    var out =
      '<div class="me-pt-box" data-view="company">' +
      '<dl class="me-facts">' +
      facts.join('') +
      '</dl>' +
      (notice ? '<p class="me-pt-warn">' + esc(notice) + '</p>' : '') +
      (owner && active && P.open !== 'region' ? acts(btn('open-region', '주소 바꾸기')) : '') +
      '</div>';
    if (owner && active && P.open === 'region') out += regionFormHtml(c);
    if (owner) {
      if (STAFF_PLANS.indexOf(c.plan) >= 0)
        out +=
          '<div class="me-pt-staff">' +
          membersHtml(d, active, canHandoff(c)) +
          (active ? invitesHtml(d) : '') +
          '</div>';
      // 직원 화면이 없는 등급 — 구성원이 남아 있으면 대표를 넘길 수 있게 그 줄만 보인다
      else if (canHandoff(c) && handoffTargets(d).length) out += membersHtml(d, false, true, true);
      if (canRegister(c)) out += registerHtml(c, d.application);
      if (active) out += planHtml(d);
      else if (c.status === 'suspended' || c.status === 'closed') out += restartHtml(c);
      out +=
        '<ul class="sg-rows me-pt-rows"><li><a class="sg-row" href="' +
        BILLING_PAGE +
        '">결제 관리</a></li></ul>';
    }
    return out;
  }

  function render() {
    var section = $('partner');
    var root = $('mePartner');
    if (!section || !root) return;
    var view = viewOf(P.me);
    if (view === 'hidden') {
      root.innerHTML = '';
      section.hidden = true;
      return;
    }
    var html =
      (P.msg ? '<p class="me-pt-msg" role="status">' + esc(P.msg) + '</p>' : '') +
      (P.err ? '<p class="mk-error me-pt-err" role="alert">' + esc(P.err) + '</p>' : '');
    if (view === 'company') html += companyHtml(P.me);
    else html += startHtml();
    root.innerHTML = html; // 모양이 틀린 응답은 여기서 던진다 → load 가 칸째 감춘다
    section.hidden = false;
  }

  // ── 서버 ───────────────────────────────────────────────
  async function token() {
    try {
      var r = P.sb && (await P.sb.auth.getSession());
      var s = r && r.data && r.data.session;
      if (s && s.access_token) return s.access_token;
    } catch {
      /* 아래 세션으로 */
    }
    return P.session ? P.session.access_token : '';
  }

  /** account-api 호출 → { ok, status, body } (본문이 JSON 이 아니면 body = {}) */
  async function call(path, opts) {
    var o = opts || {};
    var headers = { Authorization: 'Bearer ' + (await token()) };
    if (o.body) headers['Content-Type'] = 'application/json';
    var res;
    try {
      res = await fetch(P.base + path, {
        method: o.method || 'GET',
        headers: headers,
        body: o.body ? JSON.stringify(o.body) : undefined,
        cache: 'no-store',
      });
    } catch {
      return { ok: false, status: 0, body: {} };
    }
    var body = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    var b = body && typeof body === 'object' ? body : {};
    return { ok: res.ok && b.success === true, status: res.status, body: b };
  }

  function errText(r) {
    return (r && r.body && typeof r.body.error === 'string' && r.body.error) || GENERIC_ERR;
  }

  async function fetchMe() {
    var r = await call('/partner/me');
    var d = r.ok ? r.body.data : null;
    return d && typeof d === 'object' && !Array.isArray(d) ? d : null;
  }

  /** 내 사업자등록증 · 무료 가능 여부 — 못 읽으면 null (칸을 보이지 않는다) */
  async function fetchCert() {
    var r = await call('/partner/cert');
    var d = r.ok ? r.body.data : null;
    // 약속한 모양({ cert, trial })일 때만 — 다른 응답이면 칸을 보이지 않는다
    var ok =
      d &&
      typeof d === 'object' &&
      !Array.isArray(d) &&
      'cert' in d &&
      d.trial &&
      typeof d.trial === 'object';
    return ok ? d : null;
  }

  /** 사진 바이트 올리기 → { ok, status, body } (account-api POST /partner/cert) */
  async function postCertPhoto(blob) {
    var res;
    try {
      res = await fetch(P.base + '/partner/cert', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + (await token()), 'Content-Type': 'image/jpeg' },
        body: blob,
        cache: 'no-store',
      });
    } catch {
      return { ok: false, status: 0, body: {} };
    }
    var body = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    var b = body && typeof body === 'object' ? body : {};
    return { ok: res.ok && b.success === true, status: res.status, body: b };
  }

  async function loadPlans() {
    if (!P.pay) return null;
    try {
      var res = await fetch(P.pay + '/plans');
      var body = await res.json();
      return res.ok && body && body.data && typeof body.data === 'object' ? body.data : null;
    } catch {
      return null;
    }
  }

  /**
   * 구독 이어받기가 이 사람에게 열렸나 — payments-api GET /subscription 의 takeover.open (대표에게만 온다).
   * 대표 넘기기 확인 창의 둘째 글을 고르는 데만 쓴다. 못 읽으면 false (지금 동작의 글)
   */
  async function loadTakeoverOpen() {
    if (!P.pay) return false;
    try {
      var res = await fetch(P.pay + '/subscription', {
        headers: { Authorization: 'Bearer ' + (await token()) },
        cache: 'no-store',
      });
      var body = await res.json();
      return !!(res.ok && body && body.takeover && body.takeover.open === true);
    } catch {
      return false;
    }
  }

  async function loadCredits(sb) {
    var out = {};
    try {
      var r = await sb.from('credit_plans').select('tier, monthly_credits');
      (Array.isArray(r && r.data) ? r.data : []).forEach(function (x) {
        if (x && x.tier) out[x.tier] = x.monthly_credits;
      });
    } catch {
      /* 크레딧 줄만 뺀다 */
    }
    return out;
  }

  /** 다시 읽고 그린다 */
  async function refresh(err, msg) {
    var d = await fetchMe();
    if (d) P.me = d;
    P.err = err || '';
    P.msg = msg || '';
    P.ask = null;
    P.open = null;
    render();
  }

  // ── 동작 ───────────────────────────────────────────────
  function setBusy(on) {
    P.busy = on;
    var root = $('mePartner');
    if (!root) return;
    // 누르는 동안 칸 안의 단추 · 입력을 잠근다 (원래 잠긴 것은 그대로 둔다)
    root.querySelectorAll('button, input, select').forEach(function (el) {
      if (on && !el.disabled) {
        el.setAttribute('data-busy', '');
        el.disabled = true;
      } else if (!on && el.hasAttribute('data-busy')) {
        el.removeAttribute('data-busy');
        el.disabled = false;
      }
    });
  }

  /** 상자 안 오류 한 줄 (field 가 있으면 그 칸에 표시 · 초점) */
  function boxError(box, text, field) {
    var el = box && box.querySelector('[data-err]');
    if (el) {
      el.textContent = text;
      el.hidden = !text;
    } else {
      P.err = text;
      render();
    }
    if (!box) return;
    box.querySelectorAll('[aria-invalid]').forEach(function (x) {
      x.removeAttribute('aria-invalid');
    });
    // 칸 이름은 서버(422 field)에서도 온다 — 아는 모양만 고른다
    var f = /^[a-z_]{1,40}$/.test(String(field || ''))
      ? box.querySelector('[name="' + field + '"]')
      : null;
    if (f) {
      f.setAttribute('aria-invalid', 'true');
      if (f.focus) f.focus();
    }
  }

  function clearSignup() {
    try {
      sessionStorage.removeItem(SIGNUP_KEY);
    } catch {
      /* noop */
    }
  }

  /** 토스 카드 등록 — pricing.html 과 같은 호출. 떠나기 전에 partnerSignup 을 둔다 */
  function startBilling(plan, signup, box) {
    var key = P.plans && P.plans.client_key;
    if (!key || typeof window.TossPayments !== 'function') return boxError(box, PAY_MODULE_ERR);
    try {
      // 모든 업체 결제(Manager · Expert · Agent · 다시 시작)에 돌아올 곳을 함께 둔다
      var data = Object.assign({}, signup, { returnTo: RETURN_TO });
      sessionStorage.setItem(SIGNUP_KEY, JSON.stringify(data));
    } catch {
      return boxError(
        box,
        '이 브라우저에서는 결제를 이어 갈 수 없습니다. 다른 브라우저로 열어 주세요.'
      );
    }
    var fail = function (err) {
      clearSignup();
      // 창을 닫은 경우도 여기로 온다 — 오류로 소란 떨지 않는다 (pricing.html 과 같다)
      if (err && err.code === 'USER_CANCEL') return;
      boxError(box, '결제창을 열지 못했습니다. ' + (err && err.message ? err.message : ''));
    };
    try {
      var p = window.TossPayments(key).requestBillingAuth('CARD', {
        customerKey: 'dadam-' + P.session.user.id,
        successUrl: location.origin + '/billing-success.html?plan=' + encodeURIComponent(plan),
        failUrl: location.origin + FAIL_PATH,
      });
      if (p && typeof p.catch === 'function') p.catch(fail);
    } catch (err) {
      fail(err);
    }
  }

  async function submitApply(form) {
    var c = P.me && P.me.company && P.me.company.role === 'owner' ? P.me.company : null;
    var values = {};
    APPLY_FIELDS.forEach(function (f) {
      var el = form.elements[f.name];
      values[f.name] = el ? el.value : '';
    });
    var r = applyBody(values, c);
    if (r.error) return boxError(form, r.error, r.field);
    boxError(form, '');
    setBusy(true);
    var res = await call('/partner/apply', { method: 'POST', body: r.body });
    setBusy(false);
    var app = res.ok && res.body.data ? res.body.data.application : null;
    if (app && typeof app === 'object') {
      P.me.application = app;
      P.open = null;
      P.err = '';
      P.msg = '요청을 받았습니다. 본사가 연락드립니다.';
      render();
      return;
    }
    if (res.status === 409) return refresh(errText(res));
    boxError(form, errText(res), res.status === 422 ? res.body.field : null);
  }

  /** 사업자등록증 사진을 골랐다 — 줄여서 올리고, 읽은 값을 확인 칸에 보인다 */
  async function uploadCert(inputEl) {
    var file = inputEl && inputEl.files && inputEl.files[0];
    var box = inputEl && inputEl.closest ? inputEl.closest('.me-pt-cert') : null;
    if (!file || P.busy) return;
    boxError(box, '');
    setBusy(true);
    var ready = await certPhoto(file);
    if (ready.error) {
      setBusy(false);
      if (inputEl) inputEl.value = '';
      return boxError(box, ready.error);
    }
    var res = await postCertPhoto(ready.blob);
    setBusy(false);
    if (res.ok && res.body.data && res.body.data.cert) {
      P.cert = { cert: res.body.data.cert, trial: res.body.data.trial || { eligible: false } };
      P.err = '';
      P.msg = '';
      return render();
    }
    if (inputEl) inputEl.value = '';
    var text =
      res.status === 429
        ? '오늘 올릴 수 있는 횟수를 넘었습니다. 내일 다시 올려 주세요.'
        : res.status === 413 || res.status === 415 || res.status === 422
          ? 'JPG · PNG 사진(5MB 까지)만 올릴 수 있습니다.'
          : errText(res);
    boxError(box, text);
  }

  /** 읽은 값 확인 — 서버가 자동 확인을 돌리고 결과(통과 · 검토 · 안 됨)를 돌려준다 */
  async function submitCert(form) {
    var values = {};
    CERT_FIELDS.forEach(function (f) {
      var el = form.elements[f.name];
      values[f.name] = el ? el.value : '';
    });
    var r = certBody(values);
    if (r.error) return boxError(form, r.error, r.field);
    boxError(form, '');
    setBusy(true);
    var res = await call('/partner/cert/confirm', { method: 'POST', body: r.body });
    setBusy(false);
    if (res.ok && res.body.data && res.body.data.cert) {
      P.cert = { cert: res.body.data.cert, trial: res.body.data.trial || { eligible: false } };
      P.err = '';
      P.msg = '';
      return render();
    }
    boxError(form, errText(res), res.status === 422 ? res.body.field : null);
  }

  /** 업체 주소 바꾸기 (대표 · 이용 중 — 서버가 다시 본다) */
  async function submitRegion(form) {
    var r = regionBody({
      sido: form.elements.sido ? form.elements.sido.value : '',
      gugun: form.elements.gugun ? form.elements.gugun.value : '',
    });
    if (r.error) return boxError(form, r.error, r.field);
    boxError(form, '');
    setBusy(true);
    var res = await call('/partner/company/region', { method: 'POST', body: r.body });
    setBusy(false);
    if (res.ok) return refresh('', '주소를 바꿨습니다.');
    if (res.status === 403 || res.status === 409) return refresh(errText(res));
    boxError(form, errText(res), res.status === 422 ? res.body.field : null);
  }

  /** 팩토리 시작 (세 등급) — 새 업체 이름 · 지역을 partnerSignup 에 두고 카드 등록 */
  function submitStart(form, plan) {
    var r = startCompany({
      name: form.elements.name ? form.elements.name.value : '',
      sido: form.elements.sido ? form.elements.sido.value : '',
      gugun: form.elements.gugun ? form.elements.gugun.value : '',
    });
    if (r.error) return boxError(form, r.error, r.field);
    boxError(form, '');
    startBilling(plan, signupOf(plan, r.company), form);
  }

  /** 카드 등록 전에 남기는 값 — 첫 달 무료를 받을 수 있으면 trial: true (서버가 다시 본다) */
  function signupOf(plan, company) {
    var s = { plan: plan };
    if (company) s.company = company;
    if (trialOn()) s.trial = true;
    return s;
  }

  /** 정지 · 해지된 업체 다시 시작 — 고를 수 있는 등급일 때만 (서버가 다시 본다) */
  function restart(plan, box) {
    var c = P.me && P.me.company;
    if (!c || restartPlans(c).indexOf(plan) < 0) return;
    startBilling(plan, { plan: plan }, box);
  }

  async function makeInvite(box) {
    var picked = box.querySelector('input[name="inviteRole"]:checked');
    if (!picked || INVITE_ROLES.indexOf(picked.value) < 0)
      return boxError(box, '실장 · 직원 중에서 골라 주세요.');
    setBusy(true);
    var res = await call('/partner/invites', { method: 'POST', body: { role: picked.value } });
    setBusy(false);
    var d = res.ok ? res.body.data : null;
    if (!d || typeof d.token !== 'string' || !TOKEN_RE.test(d.token))
      return boxError(box, errText(res));
    P.invite = {
      id: d.id,
      role: d.role || picked.value,
      expires_at: d.expires_at,
      link: inviteLink(location.origin, d.token),
    };
    await refresh('', '');
  }

  async function copyInvite(box) {
    var out = box.querySelector('[data-copy]');
    var field = $('mePartnerLink');
    var link = P.invite ? P.invite.link : '';
    try {
      if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error('no clipboard');
      await navigator.clipboard.writeText(link);
      if (out) out.textContent = '복사했습니다. 메시지로 보내 주세요.';
    } catch {
      if (field && field.select) field.select();
      if (out) out.textContent = '복사하지 못했습니다. 링크를 길게 눌러 복사해 주세요.';
    }
  }

  /** 한 번 더 물은 동작 실행 */
  async function confirmed(key) {
    var res;
    var ok;
    setBusy(true);
    if (key === 'withdraw') {
      res = await call('/partner/apply/withdraw', { method: 'POST' });
      setBusy(false);
      var app = res.ok && res.body.data ? res.body.data.application : null;
      if (app && typeof app === 'object') {
        P.me.application = app;
        P.ask = null;
        P.err = '';
        P.msg = '요청을 거두었습니다.';
        render();
        return;
      }
      return refresh(errText(res));
    }
    var give = /^owner:(.+)$/.exec(key);
    if (give && UUID_RE.test(give[1])) {
      res = await call('/partner/members/' + encodeURIComponent(give[1]) + '/owner', { method: 'POST' });
      setBusy(false);
      return res.ok ? refresh('', HANDOFF.done) : refresh(errText(res));
    }
    var m = /^(remove|revoke):(.+)$/.exec(key);
    if (m && UUID_RE.test(m[2])) {
      var path =
        m[1] === 'remove'
          ? '/partner/members/' + encodeURIComponent(m[2]) + '/remove'
          : '/partner/invites/' + encodeURIComponent(m[2]) + '/revoke';
      res = await call(path, { method: 'POST' });
      setBusy(false);
      if (res.ok && m[1] === 'revoke' && P.invite && P.invite.id === m[2]) P.invite = null;
      ok = m[1] === 'remove' ? '내보냈습니다.' : '초대를 취소했습니다.';
      return res.ok ? refresh('', ok) : refresh(errText(res));
    }
    var plan = /^plan:(manager|expert|agent|cancel)$/.exec(key);
    if (plan) {
      var next = plan[1] === 'cancel' ? null : plan[1];
      res = await call('/partner/plan', { method: 'POST', body: { next_plan: next } });
      setBusy(false);
      ok = next ? '다음 결제일부터 ' + planName(next) + ' 로 바뀝니다.' : '예약을 취소했습니다.';
      return res.ok ? refresh('', ok) : refresh(errText(res));
    }
    setBusy(false);
    P.ask = null;
    render();
  }

  /**
   * 대표 넘기기 확인 — 가운데 창 (SeganShell.sheet, segan/make.js confirmDialog 와 같은 모양).
   * 창이 없으면(셸을 못 읽음) false — 부른 쪽이 줄 안에서 묻는다.
   */
  function askHandoff(id) {
    var sheet = window.SeganShell && window.SeganShell.sheet;
    if (!sheet || typeof sheet.open !== 'function') return false;
    var body = document.createElement('div');
    body.className = 'mk-confirm';
    [handoffAsk(memberName(id)), handoffNote()].forEach(function (text) {
      var p = document.createElement('p');
      p.className = 'mk-note';
      p.textContent = text;
      body.appendChild(p);
    });
    var acts = document.createElement('div');
    acts.className = 'mk-acts';
    var yes = document.createElement('button');
    yes.type = 'button';
    yes.className = 'mk-btn mk-btn--solid';
    yes.setAttribute('data-confirm', 'yes');
    yes.textContent = HANDOFF.yes;
    var no = document.createElement('button');
    no.type = 'button';
    no.className = 'mk-btn';
    no.setAttribute('data-confirm', 'no');
    no.textContent = '그만두기';
    acts.appendChild(yes);
    acts.appendChild(no);
    body.appendChild(acts);
    var h = sheet.open({ title: HANDOFF.title, body: body, kind: 'dialog', initialFocus: no });
    no.addEventListener('click', function () {
      h.close();
    });
    yes.addEventListener('click', function () {
      if (P.busy) return;
      h.close();
      confirmed('owner:' + id);
    });
    return true;
  }

  function onClick(e) {
    var el = e.target.closest ? e.target.closest('[data-act]') : null;
    if (!el || P.busy || el.disabled) return;
    var act = el.getAttribute('data-act');
    var box = el.closest('.me-pt-form, .me-pt-box, .me-pt-group') || null;
    var toggle = function (name) {
      P.open = P.open === name ? null : name;
      P.ask = null;
      P.msg = '';
      P.err = '';
      render();
      var f = $('mePartner').querySelector('[data-form] input, [data-form] select');
      if (P.open && f && f.focus) f.focus();
    };
    var open = {
      'open-manager': 'manager',
      'open-expert': 'expert',
      'open-agent': 'agent',
      'open-register': 'register',
      'open-invite': 'invite',
      'open-region': 'region',
    }[act];
    if (open) return toggle(open);
    if (act === 'close') {
      P.open = null;
      return render();
    }
    if (act === 'restart') return restart(el.getAttribute('data-plan'), box);
    if (act === 'make-invite') return makeInvite(box);
    if (act === 'copy-invite') return copyInvite(box);
    if (act === 'no') {
      P.ask = null;
      return render();
    }
    if (act === 'yes') return P.ask ? confirmed(P.ask) : null;
    var id = el.getAttribute('data-id') || '';
    var to = el.getAttribute('data-plan') || '';
    if (act === 'ask-owner' && UUID_RE.test(id) && askHandoff(id)) return;
    var ask = {
      'ask-withdraw': 'withdraw',
      'ask-owner': UUID_RE.test(id) ? 'owner:' + id : null,
      'ask-remove': 'remove:' + id,
      'ask-revoke': 'revoke:' + id,
      'ask-plan': SELF_SERVE.indexOf(to) >= 0 ? 'plan:' + to : null,
      'ask-plan-cancel': 'plan:cancel',
    }[act];
    if (ask) {
      P.ask = ask;
      P.msg = '';
      P.err = '';
      render();
    }
  }

  function onSubmit(e) {
    var form = e.target;
    if (!form || !form.getAttribute) return;
    var kind = form.getAttribute('data-form');
    if (!kind) return;
    e.preventDefault();
    if (P.busy) return;
    if (SELF_SERVE.indexOf(kind) >= 0) return submitStart(form, kind);
    if (kind === 'apply') return submitApply(form);
    if (kind === 'cert') return submitCert(form);
    if (kind === 'region') return submitRegion(form);
  }

  function onChange(e) {
    var el = e.target;
    if (el && el.hasAttribute && el.hasAttribute('data-cert-file')) return uploadCert(el);
    if (el && el.name === 'sido' && el.closest) {
      var form = el.closest('[data-form]');
      if (form) fillGugun(form);
    }
  }

  function bind() {
    var root = $('mePartner');
    if (!root || root.getAttribute('data-bound')) return;
    root.setAttribute('data-bound', '1');
    root.addEventListener('click', onClick);
    root.addEventListener('submit', onSubmit);
    root.addEventListener('change', onChange);
  }

  /** 카드 등록이 끝나지 않고 돌아왔다 (me.html?failed=1) — 안내를 두고 주소에서 뗀다 */
  function takeFailed() {
    if (!/[?&]failed=1(?:&|$)/.test(location.search)) return false;
    clearSignup();
    try {
      history.replaceState(null, '', location.pathname + '#partner');
    } catch {
      /* noop */
    }
    return true;
  }

  function scrollIfAsked(force) {
    var section = $('partner');
    if (!section || section.hidden || P.scrolled) return;
    if (!force && location.hash !== '#partner') return;
    P.scrolled = true;
    if (section.scrollIntoView) section.scrollIntoView({ block: 'start' });
  }

  /**
   * 업체 칸 채우기 — me.js 가 로그인 뒤 부른다. wallet 은 me.js 와 함께 쓰는 my_credit_wallet 약속
   */
  async function load(sb, session, wallet) {
    var section = $('partner');
    if (!section) return;
    section.hidden = true;
    var cfg = window.DADAM_CONFIG || {};
    P.base = (cfg.accountApi && cfg.accountApi.url) || '';
    P.pay = (cfg.paymentsApi && cfg.paymentsApi.url) || '';
    P.sb = sb;
    P.session = session;
    if (!P.base || !session) return;
    var failed = takeFailed();
    try {
      P.me = await fetchMe();
      if (viewOf(P.me) === 'hidden') {
        section.hidden = true;
        return;
      }
      var got = await Promise.all([
        loadPlans(),
        loadCredits(sb),
        Promise.resolve(wallet).catch(function () {
          return null;
        }),
        // 업체가 아직 없는 사람만 사업자등록증을 묻는다 (업체 대표 · 구성원에게는 칸이 없다)
        viewOf(P.me) === 'company' ? null : fetchCert(),
        // 대표 넘기기 확인 글 — 넘길 구성원이 있는 대표만 묻는다
        viewOf(P.me) === 'company' && canHandoff(P.me.company) && handoffTargets(P.me).length
          ? loadTakeoverOpen()
          : false,
      ]);
      P.plans = got[0];
      P.credits = got[1] || {};
      P.wallet = got[2] || null;
      P.cert = got[3] || null;
      P.takeoverOpen = got[4] === true;
      if (failed) P.err = FAILED_MSG;
      bind();
      render();
      scrollIfAsked(failed);
    } catch {
      section.hidden = true;
    }
  }

  window.SeganPartner = {
    SIGNUP_KEY: SIGNUP_KEY,
    RETURN_TO: RETURN_TO,
    PLAN_LABEL: PLAN_LABEL,
    PLAN_LADDER: PLAN_LADDER,
    ROLE_LABEL: ROLE_LABEL,
    COMPANY_STATUS: COMPANY_STATUS,
    APPLY_FIELDS: APPLY_FIELDS,
    PLANS_PAGE: PLANS_PAGE,
    state: P,
    viewOf: viewOf,
    applyBody: applyBody,
    startCompany: startCompany,
    regionBody: regionBody,
    certBody: certBody,
    certValues: certValues,
    certFit: certFit,
    firstChargeDay: firstChargeDay,
    media: media,
    CERT_FIELDS: CERT_FIELDS,
    planChanges: planChanges,
    restartPlans: restartPlans,
    canRegister: canRegister,
    inviteLink: inviteLink,
    openInvites: openInvites,
    kstTime: kstTime,
    load: load,
  };
})();
