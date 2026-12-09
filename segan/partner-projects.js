/* ============================================================
   segan/partner-projects.js — 「내 정보 › 업체」 안의 프로젝트 (segan/me.html #partnerProjects)

   누가 보나  다담 공장 구성원 · Manager · Expert · Agent 협력업체 구성원 — account-api GET /partner/me 로 가린다.
             (프로젝트 저장은 Manager 이상 — 2026-11-08 DB 0047. company.plan 의 manager 는 등급, role 의 manager 는 실장)
             목록은 구성원 모두, 「새 고객 · 프로젝트」는 서버 응답의 can_manage(대표 · 실장)일 때만.
             서버가 403(다담 본사 · 멈춘 업체 · 구성원 아님)이면 칸째 감춘다.
             segan/me.js 가 업체 칸(segan/partner.js)을 읽은 뒤 SeganPartnerProjects.load(sb, session, partnerMe) 를
             부른다 (/partner/me 를 두 번 묻지 않는다). 다담 공장 구성원이면 이 칸을 그렸을 때 업체 칸(#partner)을 연다.
   서버      workflow-api (본인 토큰 · 응답은 { success, data } · 오류는 { success:false, message, code })
               GET  /company/projects   { company, can_manage, assignee_ready, members[{ user_id, name, role }],
                                          items[{ id, title, status, created_at, closed_at,
                                          customer { id, name, phone } | null, design_count, assignee | null,
                                          stage, order { id, order_no, status } | null }] }
               POST /company/projects   { title, customer: { name, phone } } | { title, customer_id }
                                        → 201 { project_id, customer_id }
               PUT  /company/projects/:id/assignee  { assignee_id | null } (대표 · 실장 — DB 0042)
               POST /company/projects/:id/trash     { reason? } → { project_id, trashed_at, purge_after, designs }
                                        (대표 · 실장 · 담당자 — 「관리」 칸의 「지우기」. 수주 · 제작 의뢰가 있으면 422 reason_required)
               GET  /company/projects/:id/customer-link        → { ready, can_manage,
                                          live { created_at, created_by_name, last_opened_at, reshow, url? } | null }
                                        (reshow = 주소를 다시 보여 줄 수 있는 링크 · url 은 can_manage 이고 reshow 일 때만)
               POST /company/projects/:id/customer-link        → 201 { url, created_at, reshow } (앞 링크는 닫힌다 · reshow false 면 주소는 이 응답에서만)
               POST /company/projects/:id/customer-link/close  → { closed, closed_at }
                                        (「관리」 칸의 「고객 링크」 — 보기는 구성원 모두, 만들기 · 닫기는 대표 · 실장 · 담당자(can_manage).
                                         고객은 로그인 없이 segan/customer.html#t= 로 진행 · 확인서를 본다 — DB 0099 전이면 ready false)
   2026-11-23 대표님 승인 「프로젝트 관리 새 틀」 (답: 반복 목록 뺌 · 줄을 누르면 한 건 화면 · 작업 분배 뺌):
             줄 = 이름 · 고객 · 담당 · 작은 단계 띠 · 지금 단계와 머문 날(느림 · 멈춤) · 다음 할 일 단추 하나.
             목록 위에 보기 고르기 — 전체 · 단계마다 · 멈춘 것 · 보류 · 담당자 없음 (수와 함께).
             실측 일정 · 담당자 · 작업 배정 · 보류/그만둠은 줄이 아니라 프로젝트 한 건 화면(segan/project-sheet.js) 안의
             「관리」 칸에서 한다 — 그 화면이 mountDetail(el, id) 로 자리를 주면 여기서 그 칸을 그리고 듣는다.
             아래의 「작업 분배」 보기 · 줄의 단추 설명은 그 전 모습이다 (기록으로 둔다).
   화면      마이페이지 메뉴가 고른 보기 (segan/me.js 가 setView 로 넘긴다):
               프로젝트 관리 › 상담 ~ 설치 = 그 단계 프로젝트만 (단계 = menuStage — segan/me.js 와 같다),
               인력 관리 › 작업 분배 = 진행 중 프로젝트 모두 (담당자 고르기), 옛 주소 #partner-projects = 모두.
               「새 고객 · 프로젝트」는 모두 · 상담 보기에서만. 견적 ~ 설치 보기는 상세가 PC 화면이라는 안내 한 줄.
             프로젝트 한 줄마다 이름 · 상태(진행 중은 적지 않는다) · (모두 보기면 단계) · 고객 이름 · 전화 · 만든 날 · 이어진 설계 수 · 담당자
             담당자 (2026-11-06 작업 분배 ① Expert · Agent 모두 ② 프로젝트에 한 명 ③ 대표 · 실장 · 직원):
               대표 · 실장은 줄의 「담당자」 → 지금 구성원 중 고르기 · 비우기 (Agent 의 비서 추천은 비서 대화의 승인 카드).
               서버가 담당자 칸을 아직 못 받으면(assignee_ready false — DB 0042 전) 담당자를 적지도 고르지도 않는다.
             새 고객 · 프로젝트 — 프로젝트 이름 + 「새 고객」(이름 · 전화) 또는 「있는 고객」(목록에 나온 고객 중 고르기)
             작업 배정 (2026-11-13 「작업자 한 길」 — 작업 종류 → 작업자 → 배정 → 승인(작업자 수락) → 연결):
               인사를 쓰는 팩토리(다담 공장 · Agent)의 진행 중 프로젝트 줄마다 「작업 배정」(직원은 「작업자 보기」) →
               그 줄 아래에 종류 줄(철거 · 재단 · 엣지 · 조립 · 설치 · A/S) 표. 그리기 · 서버는 segan/project-work.js.
   이름      상태 = segan/me.js PROJECT_STATUS 와 같다 (active 는 적지 않는다)
   못 읽으면  처음(403 · 404 · 오류 · 끊김 · 모양이 틀림) → 칸째 감춘다. 만들기를 못 하면 서버 글을 그 자리에.
   ============================================================ */
/* global window, document, fetch */
(function () {
  'use strict';

  var MEMBER_ROLES = ['owner', 'manager', 'staff'];
  var PLANS = ['manager', 'expert', 'agent']; // 프로젝트를 가지는 협력업체 (Manager 이상) — 워커 company-projects.js PROJECT_PLANS
  var PROJECT_STATUS = { on_hold: '보류', closed: '끝남', cancelled: '취소', handed_over: '넘김' }; // segan/me.js 와 같다
  var ROLE_NAME = { owner: '대표', manager: '실장', staff: '직원' }; // 업체 안 역할 — manager 는 화면 「실장」
  var TITLE_MAX = 100; // 워커 PROJECT_TITLE_MAX
  var NAME_MAX = 50; // 워커 CUSTOMER_NAME_MAX
  var PHONE_RE = /^[0-9][0-9-]{7,19}$/; // 워커 PHONE_RE (account-api partner.js 와 같은 꼴)
  // 상담 요청 직접 추가 — 받은 경로 · 품목 · 메모 (워커 consult-direct.js INTAKES · consult-notify.js FURNITURE_LABELS · NOTE_MAX)
  var INTAKES = { phone: '전화', visit: '방문', referral: '소개' };
  var ITEM_LABEL = {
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
  };
  var NOTE_MAX = 300;
  var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  // 고객 링크 주소 — segan/customer.html#t=토큰 (워커 share.js buildCustomerLinkUrl)
  var LINK_URL_RE = /\/customer\.html#t=[A-Za-z0-9_-]{20,100}$/;
  // 프로젝트 관리 하위 메뉴 단계 이름 — segan/me.js MENU_STAGES 와 같다
  var STAGE_LABEL = {
    consult: '상담',
    measure: '실측', // 상담 다음 · 설계 앞 (2026-11-21 대표님 「실측 일정을 잡아야 하고 설계 전에 이루어져야 함」 — 뒤 공정 2차, DB 0079)
    design: '설계',
    quote: '견적',
    contract: '계약',
    make: '제작',
    install: '설치',
    done: '완료', // 서버가 정한 지금 단계 (step — workflow-api pipeline.js): 수주가 완료된 프로젝트
  };
  // 단계 띠 — 일 차례대로 (2026-11-21 대표님 「프로젝트 한 길」 · 「설계 먼저」). 마지막 칸은 완료 뒤 = A/S
  var STRIP = [
    ['consult', '상담'],
    ['design', '설계'],
    ['quote', '견적'],
    ['contract', '계약'],
    ['make', '생산'],
    ['install', '설치'],
    ['done', 'A/S'],
  ];
  var VISIT_NAME_MAX = 50; // 워커 VISIT_NAME_MAX
  var VISIT_NOTE_MAX = 200; // 워커 VISIT_NOTE_MAX

  var TEXT = {
    requestNote: '제작 의뢰',
    hoursLeft: '시간 남음',
    overdue: '답 기한 지남',
    lead: '상담에서 받은 고객과 전화 · 방문 고객의 프로젝트입니다. 설계는 프로젝트에 이어 저장합니다.',
    empty: '아직 프로젝트가 없습니다.',
    stageEmpty: '이 단계의 프로젝트가 없습니다.',
    assignEmpty: '진행 중인 프로젝트가 없습니다.',
    assignLead: '진행 중인 프로젝트마다 담당자를 정합니다.',
    notMine: '대표 · 실장이 합니다',
    // 보기 고르기 · 머문 날 (2026-11-23)
    viewAll: '전체',
    viewStuck: '멈춘 것',
    viewHeld: '보류',
    viewUnassigned: '담당자 없음',
    viewLabel: '보기',
    pickEmpty: '여기에 드는 프로젝트가 없습니다.',
    stuck: '멈춤',
    slow: '느림',
    pastDue: '잡은 날 지남',
    stripLabel: '단계 ',
    manage: '관리',
    assignee: '담당 ',
    // 실측 (2026-11-21 뒤 공정 2차 — 서버 PUT · PATCH /company/projects/:id/visit, DB 0079)
    visitMine: '대표 · 실장 · 담당자가 합니다',
    visitBtn: '실측 일정',
    customerApp: '고객 앱 연결',
    itemDone: '끝', // 품목 줄 — 그 품목의 수주가 완료됐다
    visitPlan: '실측 일정 잡기',
    visitEdit: '일정 고치기',
    visitDone: '실측 완료 처리',
    visitCancel: '실측 취소',
    visitLead: '실측을 끝내야 「설계 시작」이 다음 할 일이 됩니다.',
    visitDate: '실측 날짜',
    visitTime: '시각',
    visitWho: '갈 사람',
    visitWhoNone: '정하지 않음',
    visitWhoName: '구성원이 아니면 이름 (안 적어도 됩니다)',
    visitNote: '메모 (안 적어도 됩니다)',
    visitWhenEmpty: '실측 날짜와 시각을 적어 주세요.',
    visitLine: '실측 ',
    visitSoon: ' 예정',
    visitDoneLine: '실측 끝 ',
    doneVisitSet: '실측 일정을 잡았습니다.',
    doneVisitEdit: '실측 일정을 고쳤습니다.',
    doneVisitDone: '실측을 끝냈습니다. 이제 설계를 시작할 수 있습니다.',
    doneVisitCancel: '실측 일정을 취소했습니다.',
    // 엘리베이터 (2026-12-03 대표님 「현장 엘리베이터는 실측 단계에서 설정할 수 있도록」 — DB 0090, 서버 has_elevator)
    elevator: '엘리베이터',
    elevatorUnknown: '미확인',
    elevatorYes: '있음',
    elevatorNo: '없음 — 계단 · 사다리차',
    elevatorLineYes: '엘리베이터 있음',
    elevatorLineNo: '엘리베이터 없음',
    doneElevator: '엘리베이터를 적었습니다.',
    // 보류 · 그만둠 (2026-11-21 뒤 공정 1차 — 서버 PATCH /company/projects/:id/status, DB 0078)
    held: '보류',
    holdUntil: '다시 볼 날 ',
    statusBtn: '보류 · 그만둠',
    statusBtnHeld: '다시 진행 · 그만둠',
    statusBtnCancelled: '되살리기',
    statusLoading: '불러오는 중…',
    statusFailed: '불러오지 못했습니다. 잠시 뒤 다시 눌러 주세요.',
    hold: '보류',
    cancel: '그만둠',
    resume: '다시 진행',
    revive: '되살리기',
    stateHeld: '보류 중',
    stateCancelled: '그만둔 프로젝트',
    blockedDeposit: '계약금을 받은 프로젝트는 보류 · 그만둠을 할 수 없습니다.',
    blockedOrder: '그만두려면 계약(수주)을 먼저 취소해 주세요.',
    holdLead: '보류하면 단계 줄의 수와 할 일에서 빠집니다. 다시 볼 날을 적으면 그날 「새로 생긴 일」에 알려 줍니다.',
    cancelLead: '그만두면 단계 줄의 수와 할 일에서 빠집니다. 대표 · 실장이 되살릴 수 있습니다.',
    untilLabel: '다시 볼 날 (안 적어도 됩니다)',
    noteLabel: '메모 (안 적어도 됩니다)',
    doneHold: '보류했습니다.',
    doneCancel: '프로젝트를 그만뒀습니다.',
    doneResume: '다시 진행합니다.',
    // 지우기 — 휴지통으로 (2026-12-03 대표님 「지운 것은 30일 동안 휴지통」 — 서버 POST /company/projects/:id/trash)
    trashBtn: '지우기',
    // 프로젝트 색 (2026-12-08 책갈피 개편 — 프로젝트마다 색 띠, 대표 · 실장이 바꾼다)
    colorTitle: '프로젝트 색',
    colorNo: '색 ',
    colorFail: '색을 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.',
    trashLead:
      '이 프로젝트를 휴지통으로 옮깁니다. 30일 안에는 마이페이지 › 휴지통에서 되살릴 수 있고, 그 뒤에는 지워집니다. 이 프로젝트의 설계도 같이 옮겨집니다.',
    trashReason: '사유',
    trashHint: '수주 · 제작 의뢰가 있는 프로젝트는 사유를 꼭 적어 주세요. 30일 뒤에도 수주 · 수금 기록은 남습니다.',
    trashGo: '휴지통으로',
    trashKeep: '그대로 두기',
    doneTrash: '프로젝트를 휴지통으로 옮겼습니다.',
    // 고객 링크 (2026-12-04 대표님 「고객 링크는 별도로 고객 전용으로 고객 확인서와 진행 사항 알 수 있도록」 — 워커 customer-link.js, DB 0099)
    linkBtn: '고객 링크',
    //   2026-12-07 대표님 「같은 주소를 언제든 다시 복사」 — 서버가 주소를 다시 주면(live.url) 언제든 복사 · 새 링크는 한 번 더 묻는다
    //   2026-12-08 대표님 「고객 단추는 고객 링크 하나만」 — 「고객 초대」 단추를 없앴다. 고객이 그 화면의 「앱에서 보기」로 로그인하면 앱 계정과 이어진다
    linkLead:
      '고객이 로그인 없이 진행 단계 · 일정 · 확인서 · 완료 보고를 보는 링크입니다. 고객이 그 화면의 「앱에서 보기」로 로그인하면 앱 「내 프로젝트」에도 이어집니다.',
    linkSame: '확인서를 새로 내도 · 단계가 바뀌어도 고객 링크 주소는 그대로이고, 고객이 보는 내용만 바뀝니다.',
    linkAnytime: '이 주소는 언제든 다시 복사해 보낼 수 있습니다.',
    linkLegacy:
      '이 링크는 주소를 다시 보여 줄 수 없습니다. 고객이 가진 주소는 그대로 열립니다. 다시 복사하려면 새 링크를 만드세요 — 앞 주소는 닫힙니다.',
    linkNone: '아직 없음',
    linkLive: '보낸 링크',
    linkMadeAt: '만든 날 ',
    linkSeen: '마지막으로 본 때 ',
    linkUnseen: '고객이 아직 열어 보지 않았습니다',
    linkPending: '준비 중 — 고객 링크는 곧 쓸 수 있습니다.',
    linkMine: '링크 주소 복사 · 만들기 · 닫기는 대표 · 실장 · 담당자가 합니다.',
    linkMake: '링크 만들기',
    linkRemake: '새 링크 만들기 — 앞 링크는 닫힙니다',
    linkShut: '링크 닫기',
    linkCopy: '복사',
    linkShare: '공유',
    linkMade: '링크를 만들었습니다. 지금 복사해 고객에게 보내 주세요 — 이 칸을 닫으면 다시 볼 수 없습니다.',
    linkMadeKeep: '링크를 만들었습니다. 복사해 고객에게 보내 주세요 — 언제든 다시 복사할 수 있습니다.',
    linkFound: '그 사이 고객 링크가 만들어져 있어 새로 만들지 않았습니다.',
    linkAsk:
      '새 링크를 만들면 지금 고객이 가진 주소는 닫힙니다. 고객은 그 주소로 더 볼 수 없고, 새 주소를 다시 보내야 합니다. 새 링크를 만들까요?',
    linkAskYes: '새 링크 만들기',
    linkAskFail: '확인 창을 열지 못했습니다. 화면을 새로 고친 뒤 다시 해 주세요.',
    linkCopied: '링크를 복사했습니다. 문자 · 메신저로 고객에게 보내 주세요.',
    linkCopyFail: '복사하지 못했습니다. 칸의 링크를 길게 눌러 복사해 주세요.',
    linkShut1: '링크를 닫았습니다. 고객은 그 링크로 더 볼 수 없습니다.',
    linkShut0: '닫을 링크가 없습니다.',
    today: '오늘',
    days: '일째',
    views: '번 열어 봄',
    ordered: '계약을 만들었습니다.',
    askTitle: '확인',
    askKeep: '그대로 두기',
    askRequested: '대표 승인 요청을 보냈습니다.',
    askOrder: '승인된 확인서로 계약(수주)을 만들까요?',
    askOrderYes: '계약 만들기',
    // 2026-12-08 대표님 「수주금액 기본값, 견적값과 동일하게 · 계약금은 50%, 잔금은 50%」
    askOrderAmount: '계약 금액 (원)',
    askOrderTotal: '확인서 합계 ',
    askOrderFixed: ' — 금액을 고쳐 적기는 대표 · 실장이 합니다.',
    askOrderSplit: '수금 일정에 계약금 {d} · 잔금 {b} 이 저절로 들어갑니다. 날짜 · 금액은 수금 칸에서 고칠 수 있습니다.',
    askOrderBad: '계약 금액을 숫자로 넣어 주세요.',
    // 2026-12-08 대표님 「계약금액 적을 때 부가세 포함, 미포함 체크박스」 · 답 「미포함 = 계약 금액이 합계 ÷ 1.1 (부가세 안 받는 계약)」
    askOrderNoVat: '부가세 미포함 (부가세를 받지 않는 계약)',
    askOrderNoVatNote: '부가세 미포함 — 계약 금액은 확인서 합계 ÷ 1.1 인 {a} 입니다. 매출 · 장부에서 부가세를 다시 빼지 않습니다.',
    askStart: '계약금이 들어왔습니다. 팩토리에 제작을 시작하라고 보낼까요? 보내면 팩토리가 생산을 시작합니다.',
    askStartYes: '제작 시작',
    started: '제작을 시작했습니다 — 팩토리가 생산 단계를 옮깁니다.',
    orderDead: '이 견적의 계약은 취소됐습니다 — 계약 화면에서 확인해 주세요.',
    titleEmpty: '프로젝트 이름을 적어 주세요.',
    titleLong: '프로젝트 이름은 ' + TITLE_MAX + '자까지 적을 수 있습니다.',
    nameEmpty: '고객 이름을 적어 주세요.',
    nameLong: '고객 이름은 ' + NAME_MAX + '자까지 적을 수 있습니다.',
    phoneBad: '전화는 숫자와 - 로 8~20자로 적어 주세요.',
    pickCustomer: '고객을 골라 주세요.',
    created: '프로젝트를 만들었습니다.',
    // 상담 요청 직접 추가 (2026-12-08 대표님 「전화 · 방문으로 받은 상담을 적으면 바로 프로젝트」 — 서버 consult-direct.js)
    addBtn: '+ 상담 요청 추가',
    addSave: '저장 — 상담 기록 + 프로젝트 만들기',
    addDone: '상담 기록과 프로젝트를 만들었습니다.',
    intakeTitle: '받은 경로',
    itemsTitle: '품목 (여러 개)',
    noteTitle: '메모',
    itemsEmpty: '품목을 하나 이상 골라 주세요.',
    noteLong: '메모는 300자까지 적을 수 있습니다.',
    directLead: '전화 · 방문 · 소개로 받은 상담을 여기서 적습니다. 적으면 상담 기록과 프로젝트가 함께 생깁니다.',
    directEmpty: '직접 적은 상담 단계 프로젝트가 없습니다.',
    assigned: '담당자를 정했습니다.',
    unassigned: '담당자를 비웠습니다.',
    noAssignee: '담당자 없음',
    generic: '처리하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  };

  var J = {
    sb: null,
    session: null,
    base: '', // workflow-api
    me: null,
    data: null, // { company, can_manage, items }
    open: false, // 새 고객 · 프로젝트 칸
    assignFor: '', // 담당자를 고르는 프로젝트 id
    workFor: '', // 작업 배정 칸을 펼친 프로젝트 id (segan/project-work.js)
    mode: 'new', // new | existing
    intake: 'phone', // 상담 요청 추가 — 받은 경로 (INTAKES)
    items: [], // 상담 요청 추가 — 고른 품목 (ITEM_LABEL)
    err: '',
    msg: '',
    busy: false,
    view: { stage: '', pick: '' }, // 보기 — 단계 · 멈춘 것/보류/담당자 없음 (setView)
    detail: null, // 한 건 화면이 준 「관리」 칸 자리 { el, id, onChange } (mountDetail)
    trashFor: '', // 「지우기」 칸을 펼친 프로젝트 id
    trashUi: null, // { reason, err } — 다시 그려도 적던 사유가 남게
    linkFor: '', // 「고객 링크」 칸을 펼친 프로젝트 id
    linkUi: null, // { loading, ready, live, can, url, once, err, msg, loadErr } — once = 이 칸에서만 보이는 주소 (reshow 아님)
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

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  /** 한국 시간 날짜 (ISO UTC 로 온 시각) */
  function own(o, k) {
    return Object.prototype.hasOwnProperty.call(o, k);
  }

  // ── 판정 · 본문 (순수 함수 — 시험이 직접 부른다) ─────────
  /** 프로젝트 → 하위 메뉴 단계 (segan/me.js menuStage 와 같다): 연출컷 · 설계 = 설계, 수주는 상태로 계약 · 제작 · 설치 */
  function menuStage(stage, orderStatus) {
    if (stage === 'installed') return 'install';
    if (stage === 'order') {
      if (orderStatus === 'in_production') return 'make';
      if (orderStatus === 'delivered' || orderStatus === 'completed') return 'install';
      return 'contract';
    }
    if (stage === 'quote') return 'quote';
    if (stage === 'design' || stage === 'render') return 'design';
    return 'consult';
  }

  function stageOf(p) {
    // 서버가 정한 지금 단계(step)가 있으면 그것 — 플래너 초안 · 받은 제작 의뢰 · 완료까지 본다. 없으면(옛 서버) 지금처럼
    if (p && typeof p.step === 'string' && own(STAGE_LABEL, p.step)) return p.step;
    return menuStage(
      p && p.stage,
      p && p.order && typeof p.order === 'object' ? p.order.status : ''
    );
  }

  /** 진행 중인 프로젝트 (보류 · 끝남 · 취소가 아니다) */
  function isLive(p) {
    return !!p && (p.status === 'active' || !p.status);
  }
  /** 멈춘 프로젝트 — 서버가 줄에 실은 머문 날(stay)로 (workflow-api project-stay.js) */
  function isStuck(p) {
    return isLive(p) && !!p.stay && p.stay.state === 'stuck';
  }
  /**
   * 지금 보기에 들 프로젝트.
   *   보류는 「보류」 보기에서만 나온다 (왼쪽 수 · 할 일에서 빠져 있다).
   *   멈춘 것 · 담당자 없음 · 단계 보기는 진행 중인 것만. 전체는 보류를 뺀 모두 (끝난 것 포함).
   */
  function inView(p, view) {
    var v = view || {};
    if (v.pick === 'held') return p.status === 'on_hold';
    if (p.status === 'on_hold') return false;
    if (v.pick === 'stuck') return isStuck(p);
    if (v.pick === 'unassigned') return isLive(p) && !p.assignee;
    // 「직접 추가」 장 — 직접 적은 상담으로 생긴 상담 단계 프로젝트만 (서버 source 'direct')
    if (v.direct) return isLive(p) && stageOf(p) === 'consult' && p.source === 'direct';
    if (v.stage) return isLive(p) && stageOf(p) === v.stage;
    return true;
  }
  /** 다담 공장 구성원 — /partner/me 가 company 없이 hq_member 로 준다 */
  function isHq(me) {
    return !!me && typeof me === 'object' && !Array.isArray(me) && me.hq_member === true;
  }

  /** 프로젝트 칸을 보이나 — 다담 공장 구성원 · Manager · Expert · Agent 협력업체 구성원 */
  function canSee(me) {
    if (isHq(me)) return true;
    if (!me || typeof me !== 'object' || Array.isArray(me)) return false;
    var c = me.company;
    return !!(
      c &&
      typeof c === 'object' &&
      PLANS.indexOf(c.plan) >= 0 &&
      MEMBER_ROLES.indexOf(c.role) >= 0
    );
  }

  /** GET /company/projects 본문 → { company, manage, items } | null (id 가 uuid 인 프로젝트만) */
  function listOf(body) {
    var d = body && body.success === true ? body.data : null;
    if (!d || typeof d !== 'object' || Array.isArray(d) || !Array.isArray(d.items)) return null;
    return {
      company: d.company && typeof d.company === 'object' ? d.company : null,
      manage: d.can_manage === true,
      // 담당자 칸 — 서버가 assignee_ready true 로 답할 때만 (DB 0042 전 · 옛 서버면 없음)
      assignee: d.assignee_ready === true,
      // 보류 · 그만둠 — 서버가 hold_ready true 로 답할 때만 (DB 0078 전 · 옛 서버면 단추가 없다)
      hold: d.hold_ready === true,
      // 실측 단계 — 서버가 visit_ready true 로 답할 때만 (DB 0079 전 · 옛 서버면 지금처럼 상담 다음이 설계)
      visit: d.visit_ready === true,
      // 실측 엘리베이터 — 서버가 elevator_ready true 로 답할 때만 (DB 0090 전 · 옛 서버면 칸이 없다)
      elevator: d.elevator_ready === true,
      // 고객 줄에 앱 계정 칸이 있다 (DB 0082 — 서버 invite_ready) — 「고객 앱 연결」 글을 보일 때만 쓴다
      invite: d.invite_ready === true,
      // 프로젝트 색 — 서버가 color_ready true 로 답할 때만 (DB 0103 전 · 옛 서버면 색 띠 · 색 바꾸기가 없다)
      color: d.color_ready === true,
      members: (Array.isArray(d.members) ? d.members : []).filter(function (m) {
        return m && typeof m === 'object' && UUID_RE.test(String(m.user_id || ''));
      }),
      items: d.items.filter(function (p) {
        return p && typeof p === 'object' && UUID_RE.test(String(p.id || ''));
      }),
    };
  }

  /** 사람 이름표 — 이름(없으면 역할) · 역할 */
  function personLabel(m) {
    if (!m || typeof m !== 'object') return '';
    var role = ROLE_NAME[m.role] || '';
    if (m.name) return role ? m.name + ' (' + role + ')' : String(m.name);
    return role || '나간 구성원';
  }

  /** 담당자 고르기 칸 값 → 보낼 본문 (빈 값 = 비우기) | { error } */
  function assignBodyOf(value, members) {
    var v = String(value || '');
    if (!v) return { body: { assignee_id: null } };
    var ok = (members || []).some(function (m) {
      return m && m.user_id === v;
    });
    return ok ? { body: { assignee_id: v } } : { error: TEXT.generic };
  }

  /** 목록에 나온 고객 (id 차례 그대로, 한 번씩) — 「있는 고객」 고르기 */
  function customersOf(items) {
    var seen = {};
    var out = [];
    (items || []).forEach(function (p) {
      var c = p && p.customer;
      if (!c || typeof c !== 'object' || !UUID_RE.test(String(c.id || '')) || seen[c.id]) return;
      seen[c.id] = true;
      out.push(c);
    });
    return out;
  }

  /**
   * 새 고객 · 프로젝트 칸 값 → 보낼 본문 | { error } (서버와 같은 검사)
   * v = { mode: 'new' | 'existing', name, phone, customer_id, intake, items[], note } — 상담 요청 추가 (POST /company/consult-requests)
   */
  function bodyOf(v) {
    var out = {};
    if (v.mode === 'existing') {
      if (!UUID_RE.test(String(v.customer_id || '')))
        return { error: TEXT.pickCustomer, field: 'customer_id' };
      out.customer_id = v.customer_id;
    } else {
      var name = String(v.name || '').trim();
      if (!name) return { error: TEXT.nameEmpty, field: 'name' };
      if (name.length > NAME_MAX) return { error: TEXT.nameLong, field: 'name' };
      var phone = String(v.phone || '').trim();
      if (phone && !PHONE_RE.test(phone)) return { error: TEXT.phoneBad, field: 'phone' };
      out.customer = { name: name, phone: phone || null };
    }
    out.intake = Object.prototype.hasOwnProperty.call(INTAKES, v.intake) ? v.intake : 'phone';
    var items = (Array.isArray(v.items) ? v.items : []).filter(function (k, i, all) {
      return Object.prototype.hasOwnProperty.call(ITEM_LABEL, k) && all.indexOf(k) === i;
    });
    if (!items.length) return { error: TEXT.itemsEmpty, field: 'items' };
    out.items = items;
    var note = String(v.note || '').trim();
    if (note.length > NOTE_MAX) return { error: TEXT.noteLong, field: 'note' };
    if (note) out.note = note;
    return { body: out };
  }

  /** PATCH /company/consults/:id { items } — 프로젝트에 이어진 상담의 품목 고치기 (한 건 창 「상담」 칸, segan/project-sheet.js) */
  async function setConsultItems(id, items) {
    if (!J.base || !UUID_RE.test(String(id || '')) || !Array.isArray(items))
      return { ok: false, message: TEXT.generic };
    var r = await call('PATCH', '/company/consults/' + id, { items: items });
    return { ok: r.ok, message: r.ok ? '' : errText(r) };
  }

  /** 「직접 추가」 장의 수 — 직접 적은 상담 단계 프로젝트 (목록을 못 읽었으면 null) */
  function directCount() {
    if (!J.data) return null;
    return J.data.items.filter(function (p) {
      return inView(p, { direct: true });
    }).length;
  }

  // ── 프로젝트 색 (2026-12-08 대표님 「구분되는 자료는 여러 색으로」) ──────────────
  //   색은 번호 0 ~ 11 (서버 projects.color, DB 0103) — 값은 shell.css 의 --pj-c0 ~ 11 한 곳에만 적는다.
  //   줄 왼쪽의 색 띠는 그 프로젝트의 것이라는 표시다 (이름이 늘 함께 있다 — 색만으로 가리지 않는다).
  //   견적 · 계약 줄도 같은 띠를 그린다 (colorAttr — 그 줄의 프로젝트 id 로).
  var COLOR_COUNT = 12;
  function isColor(n) {
    return typeof n === 'number' && n % 1 === 0 && n >= 0 && n < COLOR_COUNT;
  }
  /** 그 프로젝트의 색 번호 — 모르면(색 전 서버 · 없는 프로젝트 · 아직 안 정함) null */
  function colorOf(id) {
    var d = J.data;
    if (!d || !d.color || typeof id !== 'string' || !id) return null;
    for (var i = 0; i < d.items.length; i++)
      if (d.items[i].id === id) return isColor(d.items[i].color) ? d.items[i].color : null;
    return null;
  }
  /** 줄에 붙일 속성 — ' data-pj-c="3"' (색을 쓰는 서버면 색이 없는 줄도 ' data-pj-c=""' — 글이 같은 자리에서 시작한다) */
  function colorAttr(id) {
    if (!J.data || !J.data.color) return '';
    var c = colorOf(id);
    return ' data-pj-c="' + (c === null ? '' : c) + '"';
  }
  /** 색 고르기 — 대표 · 실장에게만 (한 건 화면 「관리」 칸 맨 위) */
  function colorPickHtml(p) {
    var d = J.data || {};
    if (!d.color || !d.manage) return '';
    var out = '';
    for (var i = 0; i < COLOR_COUNT; i++)
      out +=
        '<button type="button" class="pj-sw" data-act="color" data-for="' +
        esc(p.id) +
        '" data-color="' +
        i +
        '" data-pj-c="' +
        i +
        '" aria-pressed="' +
        (p.color === i) +
        '" aria-label="' +
        esc(TEXT.colorNo + (i + 1)) +
        '"></button>';
    return (
      '<div class="pj-color" data-pj="color"><span class="pj-color-k" id="pjColor-' +
      esc(p.id) +
      '">' +
      esc(TEXT.colorTitle) +
      '</span><span class="pj-sws" role="group" aria-labelledby="pjColor-' +
      esc(p.id) +
      '">' +
      out +
      '</span></div>'
    );
  }
  /** PATCH /company/projects/:id/color → { ok, status, code, message, data } */
  async function setColor(id, color) {
    if (!J.base || typeof id !== 'string' || !UUID_RE.test(id) || !isColor(color))
      return { ok: false, status: 0, code: '', message: '', data: null };
    var r = await call('PATCH', '/company/projects/' + id + '/color', { color: color });
    return {
      ok: r.ok,
      status: r.status,
      code: typeof r.body.code === 'string' ? r.body.code : '',
      message: r.ok ? '' : errText(r),
      data: r.ok && r.body.data && typeof r.body.data === 'object' ? r.body.data : null,
    };
  }
  /** 색을 눌렀다 — 바로 그 색으로 그리고(누른 것이 곧 결과) 서버에 적는다. 못 적으면 되돌리고 알린다 */
  async function pickColor(id, color) {
    var d = J.data;
    if (!d || !d.color || !d.manage || !isColor(color)) return false;
    var p = null;
    for (var i = 0; i < d.items.length; i++) if (d.items[i].id === id) p = d.items[i];
    if (!p || p.color === color) return false;
    var before = p.color;
    var paint = function () {
      render();
      changed();
      // 한 건 창의 색 띠 — 다시 읽지 않고 그리기만 (segan/project-sheet.js)
      var sheet = window.SeganProjectSheet;
      if (sheet && typeof sheet.repaint === 'function') sheet.repaint();
    };
    p.color = color;
    J.msg = '';
    paint();
    var r = await setColor(id, color);
    if (r.ok) return true;
    if (J.data !== d) return false;
    p.color = before;
    J.msg = r.message || TEXT.colorFail;
    paint();
    return false;
  }

  // ── 그리기 ─────────────────────────────────────────────
  function rowHtml(p) {
    var d = J.data || {};
    var c = p.customer && typeof p.customer === 'object' ? p.customer : null;
    var who = c && c.name ? String(c.name) : '';
    var status = PROJECT_STATUS[p.status] || '';
    // 보류 · 그만둠 — 다시 볼 날 · 메모 (서버가 그 줄에만 싣는다)
    var holdNote = [
      p.status === 'on_hold' && typeof p.hold_until === 'string' && p.hold_until
        ? TEXT.holdUntil + p.hold_until.replace(/-/g, '.')
        : '',
      (p.status === 'on_hold' || p.status === 'cancelled') && typeof p.status_note === 'string' && p.status_note
        ? '「' + p.status_note + '」'
        : '',
    ]
      .filter(Boolean)
      .join(' · ');
    // 줄에는 다음 할 일 단추 하나만 — 실측 일정 · 담당자 · 작업 배정 · 보류/그만둠은 한 건 화면의 「관리」 칸 (detailHtml)
    var visitNote = visitText(p);
    // 고객 · 담당을 한 줄에
    var owner = d.assignee
      ? '<span data-assignee>' +
        esc(p.assignee ? TEXT.assignee + personLabel(p.assignee) : TEXT.noAssignee) +
        '</span>'
      : '';
    var sub = [who ? esc(who) : '', owner].filter(Boolean).join(' · ');
    // 머문 날은 단계 한 줄에 한 번만 적는다 (서버가 센 날) — 기다림 글 · 단추 옆의 「n일째」는 그때 뺀다
    var counted = !!p.stay && typeof p.stay.days === 'number' && isLive(p);
    var flow = flowOf(p, counted);
    var acts = flow.act + (flow.tail || '');
    return (
      '<li class="me-pt-row pj-row" data-project="' +
      esc(p.id) +
      '"' +
      colorAttr(p.id) +
      '><span class="me-pt-line"><span class="me-c-main"><b>' +
      // 이름을 누르면 프로젝트 한 건 화면 (2026-11-23 대표님 「줄을 누르면 한 건 화면」 — segan/project-sheet.js 가 있을 때)
      (canPage()
        ? '<button type="button" class="pj-title" data-act="page" data-for="' +
          esc(p.id) +
          '">' +
          esc(p.title || '프로젝트') +
          '</button>'
        : esc(p.title || '프로젝트')) +
      '</b>' +
      // 출처 태그 — 연출컷 상담 · 영업 의뢰 (서버 source, 없으면 아무것도 — SeganShell.sourceTag)
      (window.SeganShell && window.SeganShell.sourceTag ? window.SeganShell.sourceTag(p.source) : '') +
      (sub ? '<small>' + sub + '</small>' : '') +
      (holdNote ? '<small class="pj-hold">' + esc(holdNote) + '</small>' : '') +
      (visitNote ? '<small class="pj-visit-line" data-pj="visit">' + esc(visitNote) + '</small>' : '') +
      // 고객이 앱 계정과 이어졌다 (고객 링크의 「앱에서 보기」 · 앱 상담)
      (c && c.app === true && d.invite
        ? '<small class="pj-visit-line pj-app" data-pj="app">' + esc(TEXT.customerApp) + '</small>'
        : '') +
      '</span>' +
      (status ? '<span class="me-pr-status">' + esc(status) + '</span>' : '') +
      '</span>' +
      miniHtml(p) +
      itemsLineHtml(p) +
      flow.note +
      (acts ? '<div class="rd-acts">' + acts + '</div>' : '') +
      '</li>'
    );
  }

  // ── 품목 줄 (2026-11-23 대표님 「워크플로우를 현재 변경된 프로젝트 지정에 맞게」 — 서버 items: workflow-api pipeline-items.js) ──
  //   한 프로젝트에 품목 설계가 여럿이면 줄의 단계 · 다음 할 일은 가장 늦은 품목 것이다. 품목마다의 상태는 한 줄로 같이 적는다.

  /** 그 프로젝트의 품목 줄 — 모양이 맞는 것만 */
  function itemsOf(p) {
    return (p && Array.isArray(p.items) ? p.items : []).filter(function (x) {
      return x && typeof x === 'object' && typeof x.label === 'string' && x.label && typeof x.step === 'string' && own(STAGE_LABEL, x.step);
    });
  }
  /** 품목 줄의 단계 이름 — 줄의 단계 띠와 같은 이름(생산 …), 끝난 품목은 「끝」 */
  function itemStepLabel(step) {
    if (step === 'done') return TEXT.itemDone;
    var cells = stripOf();
    for (var i = 0; i < cells.length; i++) if (cells[i][0] === step) return cells[i][1];
    return STAGE_LABEL[step];
  }
  /** 「싱크대 생산 · 붙박이장 설계」 — 품목이 둘 이상인 진행 중 프로젝트에만 */
  function itemsLineHtml(p) {
    if (p.status && p.status !== 'active' && p.status !== 'on_hold') return '';
    var items = itemsOf(p);
    if (items.length < 2) return '';
    return (
      '<p class="pj-items" data-pj="items">' +
      esc(
        items
          .map(function (x) {
            return x.label + ' ' + itemStepLabel(x.step);
          })
          .join(' · ')
      ) +
      '</p>'
    );
  }
  /**
   * 품목마다 { key, label, step, stepLabel, flow(그 품목의 다음 할 일 — flowOf 와 같은 꼴), open(플래너에서 여는 주소 | '') } —
   * 한 건 화면의 「품목」 칸이 그린다 (segan/project-sheet.js). 다음 할 일 단추는 프로젝트 줄의 것과 같은 길로 눌린다.
   */
  function itemFlowsOf(p) {
    return itemsOf(p).map(function (x) {
      var flow = flowOf({ id: p.id, status: p.status, step: x.step, next: x.next || null });
      return {
        key: String(x.key || ''),
        label: x.label,
        step: x.step,
        stepLabel: itemStepLabel(x.step),
        note: flow.note || '',
        act: flow.act || '',
        tail: flow.tail || '',
        open: typeof x.draft_id === 'string' && x.draft_id ? plannerUrl('planner?draft=' + x.draft_id) : '',
        draftId: typeof x.draft_id === 'string' ? x.draft_id : '',
        designId: typeof x.design_id === 'string' ? x.design_id : '',
        orderId: typeof x.order_id === 'string' ? x.order_id : '',
      };
    });
  }
  /** 그 프로젝트에 품목을 더하러 플래너로 — 플래너가 그 프로젝트의 설계를 열고 「+ 품목」을 누른다 */
  function addItemUrl(p) {
    return p && typeof p.id === 'string' && UUID_RE.test(p.id) ? plannerUrl('planner?project=' + p.id) : '';
  }

  /** 작은 단계 띠와 지금 단계 한 줄 — 「견적 · 9일째 · 멈춤」. 단계를 모르면(옛 서버 · 끝난 프로젝트) 빈 글자 */
  function miniHtml(p) {
    if (p.status && p.status !== 'active' && p.status !== 'on_hold') return '';
    if (typeof p.step !== 'string' || !own(STAGE_LABEL, p.step)) return '';
    var cells = stripOf();
    var at = -1;
    cells.forEach(function (s, i) {
      if (s[0] === p.step) at = i;
    });
    if (at < 0) return '';
    var stay = p.stay && typeof p.stay === 'object' ? p.stay : null;
    var days = stay && typeof stay.days === 'number' && stay.days > 0 ? stay.days + TEXT.days : '';
    var mark =
      !stay || !isLive(p)
        ? ''
        : stay.state === 'stuck'
          ? '<span class="pj-stuck">' + esc((stay.days === null ? TEXT.pastDue + ' · ' : '') + TEXT.stuck) + '</span>'
          : stay.state === 'slow'
            ? '<span class="pj-slow">' + esc(TEXT.slow) + '</span>'
            : '';
    return (
      '<div class="pj-now"><ol class="pj-mini" aria-label="' +
      esc(TEXT.stripLabel + cells.length + ' 가운데 ' + (at + 1) + '번째') +
      '">' +
      cells
        .map(function (s, i) {
          return '<li' + (i < at ? ' class="is-done"' : i === at ? ' class="is-now"' : '') + '></li>';
        })
        .join('') +
      '</ol><p class="pj-step" data-pj="step"><b>' +
      esc(cells[at][1]) +
      '</b>' +
      (days ? ' · ' + esc(days) : '') +
      (mark ? ' · ' + mark : '') +
      '</p></div>'
    );
  }

  /**
   * 한 건 화면의 「관리」 칸 — 실측 일정 · 담당자 · 작업 배정 · 보류/그만둠 단추와 펼친 칸.
   * 같은 단추를 다시 누르면 접힌다 (펼친 동안 단추 색이 바뀐다 — 따로 「닫기」를 두지 않는다, 대표님 2026-11-21).
   */
  function detailHtml(p) {
    var d = J.data || {};
    var canHold = canStatus(p);
    var holding = canHold && J.statusFor === p.id;
    var canMeasure = canVisit(p);
    var measuring = canMeasure && J.visitFor === p.id;
    var canAssign = d.assignee && d.manage;
    var canWork = canWorkOn(p);
    var working = canWork && J.workFor === p.id;
    var assigning = canAssign && J.assignFor === p.id;
    var canTrashed = canTrash(p);
    var trashing = canTrashed && J.trashFor === p.id;
    // 고객 링크 — 구성원 모두 본다 (만들기 · 닫기 단추는 서버의 can_manage 일 때만)
    var linking = J.linkFor === p.id;
    var acts =
      (canMeasure && p.visit
        ? '<button type="button" class="mk-btn' +
          (measuring ? ' mk-btn--solid' : '') +
          '" data-act="visit" data-for="' +
          esc(p.id) +
          '" aria-expanded="' +
          measuring +
          '">' +
          esc(TEXT.visitBtn) +
          '</button>'
        : '') +
      (canAssign
        ? '<button type="button" class="mk-btn' +
          (assigning ? ' mk-btn--solid' : '') +
          '" data-act="assign" data-for="' +
          esc(p.id) +
          '" aria-expanded="' +
          assigning +
          '">담당자</button>'
        : '') +
      (canWork
        ? '<button type="button" class="mk-btn' +
          (working ? ' mk-btn--solid' : '') +
          '" data-act="' +
          (working ? 'work-close' : 'work') +
          '" data-for="' +
          esc(p.id) +
          '" aria-expanded="' +
          working +
          '">' +
          esc(d.manage ? '작업 배정' : '작업자 보기') +
          '</button>'
        : '') +
      // 보류 · 그만둠 — 담당자 · 작업 배정처럼 같은 단추로 펼치고 접는다. 계약금을 받은 진행 중 프로젝트에는 없다
      (canHold
        ? '<button type="button" class="mk-btn' +
          (holding ? ' mk-btn--solid' : '') +
          '" data-act="status" data-for="' +
          esc(p.id) +
          '" aria-expanded="' +
          holding +
          '">' +
          esc(p.status === 'on_hold' ? TEXT.statusBtnHeld : p.status === 'cancelled' ? TEXT.statusBtnCancelled : TEXT.statusBtn) +
          '</button>'
        : '') +
      '<button type="button" class="mk-btn' +
      (linking ? ' mk-btn--solid' : '') +
      '" data-act="clink" data-for="' +
      esc(p.id) +
      '" aria-expanded="' +
      linking +
      '">' +
      esc(TEXT.linkBtn) +
      '</button>' +
      // 지우기 — 휴지통으로. 대표 · 실장 · 그 프로젝트의 담당자, 같은 단추로 펼치고 접는다
      (canTrashed
        ? '<button type="button" class="mk-btn' +
          (trashing ? ' mk-btn--solid' : '') +
          '" data-act="trash" data-for="' +
          esc(p.id) +
          '" aria-expanded="' +
          trashing +
          '">' +
          esc(TEXT.trashBtn) +
          '</button>'
        : '');
    var panels =
      (assigning ? assignHtml(p) : '') +
      (holding ? statusPanelHtml(p) : '') +
      (trashing ? trashPanelHtml(p) : '') +
      (measuring ? visitPanelHtml(p) : '') +
      (linking ? linkPanelHtml(p) : '') +
      (working ? '<div class="pjw" data-pj-work="' + esc(p.id) + '"></div>' : '');
    var colors = colorPickHtml(p);
    if (!acts && !panels && !J.msg && !colors) return '';
    return (
      '<div class="pj-manage" data-project="' +
      esc(p.id) +
      '">' +
      (J.msg ? '<p class="me-pt-msg" role="status">' + esc(J.msg) + '</p>' : '') +
      colors +
      (acts ? '<div class="rd-acts" data-pj="manage">' + acts + '</div>' : '') +
      panels +
      '</div>'
    );
  }

  // ── 단계 띠 · 다음 할 일 (2026-11-21 대표님 「모든 공정이 자연스럽게 이어지도록」) ──
  //   판정은 서버가 한다 (workflow-api pipeline.js — 줄의 step · next). 여기는 그 값을 그리기만 한다.
  //   서버가 값을 주지 않으면(옛 서버 · 못 모음) 띠도 단추도 없이 지금처럼.

  /** 플래너 주소 — planner?project=<번호> · planner?draft=<설계 id> 를 앱의 플래너 링크로 (없으면 설계 화면) */
  function plannerUrl(go) {
    var links = (window.SeganShell && window.SeganShell.ROLE_LINKS) || [];
    var base = '';
    for (var i = 0; i < links.length; i++) if (links[i].key === 'planner') base = links[i].href;
    var q = String(go).slice('planner'.length);
    if (!base || !/^\?(project|draft)=[A-Za-z0-9-]{4,81}$/.test(q)) return '';
    return base + q;
  }

  /** 그 상태가 시작된 지 — 「오늘」 · 「3일째」 (모르면 빈 글자) */
  function sinceText(iso) {
    var t = Date.parse(iso);
    if (isNaN(t)) return '';
    var n = Math.floor((Date.now() - t) / 86400000);
    return n < 1 ? TEXT.today : n + TEXT.days;
  }

  /** 줄 하나의 { strip 단계 띠, note 기다림 · 못 하는 일 글, act 다음 단추 } — 진행 중 프로젝트만. quiet = 「n일째」를 적지 않는다 (줄이 머문 날을 따로 적을 때) */
  // 제작 의뢰 곁줄 (서버 next.request_note — 2026-12-03 전체 워크플로우 잇기 2차). 계약 전에 낸 의뢰가 남을 기다리는 동안
  // 내 일(견적 · 계약 · 계약금) 단추 아래에 한 줄: 「제작 의뢰 · 팩토리 답 기다림 · 9시간 남음」. 글은 서버 것 그대로
  var REQUEST_NOTE_KEYS = { hq: 1, factory: 1, held: 1 };
  // 수주 창을 열 때 그 칸으로 옮기는 다음 할 일 (segan/orders.js open 의 focus — 2026-12-04 4차)
  var NEXT_FOCUS = { install_date: 'install', report: 'report' };
  /**
   * 한 번 묻고 바로 바꾸는 다음 할 일 — 수주 창을 열어 상태를 다시 고르지 않는다
   * (2026-12-07 대표님 — 5차 리허설 D6 「생산을 시작할까요? → 예」). 못 바꾸면(계약금 · 사유 · 승인) 수주 창을 연다
   */
  var NEXT_DIRECT = {
    produce: { to: 'in_production', ask: '생산을 시작할까요?', yes: '생산 시작', done: '생산을 시작했습니다.' },
    deliver: { to: 'delivered', ask: '설치로 넘길까요? 수주가 「설치 중」이 됩니다.', yes: '설치로 넘기기', done: '설치로 넘겼습니다.' },
    complete: { to: 'completed', ask: '설치를 마친 것으로 할까요? 수주가 「완료」가 됩니다.', yes: '설치 완료', done: '완료로 바꿨습니다.' },
  };

  function requestNoteHtml(n) {
    var rn = n && n.request_note && typeof n.request_note === 'object' ? n.request_note : null;
    if (!rn || !own(REQUEST_NOTE_KEYS, rn.key) || typeof rn.label !== 'string' || !rn.label) return '';
    var bits = [TEXT.requestNote, rn.label];
    var until = Date.parse(rn.until || '');
    if (isFinite(until)) {
      var left = until - Date.now();
      bits.push(left > 0 ? Math.ceil(left / 3600000) + TEXT.hoursLeft : TEXT.overdue);
    }
    return '<p class="pj-req" data-req="' + esc(rn.key) + '">' + esc(bits.join(' · ')) + '</p>';
  }

  function flowOf(p, quiet) {
    var r = flowCore(p, quiet);
    var line = p && p.next ? requestNoteHtml(p.next) : '';
    if (line) r.note = (r.note || '') + line;
    return r;
  }

  function flowCore(p, quiet) {
    var none = { strip: '', note: '', act: '', tail: '' };
    // 보류는 단계 띠를 그대로 보인다 (어디서 멈췄는지) — 다음 할 일은 다시 볼 날이 됐을 때만 서버가 준다
    if (p.status && p.status !== 'active' && p.status !== 'on_hold') return none;
    if (typeof p.step !== 'string' || !own(STAGE_LABEL, p.step)) return none;
    var at = -1;
    var cells = stripOf();
    cells.forEach(function (s, i) {
      if (s[0] === p.step) at = i;
    });
    var strip =
      '<ol class="pj-strip" aria-label="단계">' +
      cells.map(function (s, i) {
        return (
          '<li' +
          (i < at ? ' class="is-done"' : i === at ? ' class="is-now" aria-current="step"' : '') +
          '>' +
          esc(s[1]) +
          '</li>'
        );
      }).join('') +
      '</ol>';
    var n = p.next && typeof p.next === 'object' ? p.next : null;
    if (!n || typeof n.label !== 'string' || !n.label) return { strip: strip, note: '', act: '' };
    // 품목이 여럿인 프로젝트 — 어느 품목의 일인지 앞에 적는다 (서버 next.item, 2026-11-23 품목 줄)
    var label = (typeof n.item === 'string' && n.item ? n.item + ' ' : '') + n.label;
    var since = quiet ? '' : sinceText(n.since);
    // 남을 기다리는 중 — 단추 없이 글로 (고객 답 기다림 · 4일째 · 2번 열어 봄)
    if (n.wait === true) {
      // 실측 날 전 — 「실측 11.25 (화) 14:00 예정」
      var soon = n.key === 'measure_wait' ? kstParts(n.at) : null;
      var bits = [soon ? TEXT.visitLine + soon.text + TEXT.visitSoon : label, since, n.views > 0 ? n.views + TEXT.views : ''].filter(Boolean);
      return { strip: strip, note: '<p class="pj-wait" data-next="' + esc(n.key) + '">' + esc(bits.join(' · ')) + '</p>', act: '' };
    }
    // 내 직책으로는 못 하는 일 — 무엇이 남았는지만 알린다
    if (n.allowed === false) {
      return {
        strip: strip,
        note:
          '<p class="pj-wait" data-next="' +
          esc(n.key) +
          '">' +
          esc(label + ' — ' + (n.go === 'visit' ? TEXT.visitMine : TEXT.notMine)) +
          '</p>',
        act: '',
      };
    }
    var go = typeof n.go === 'string' ? n.go : '';
    var cls = 'mk-btn mk-btn--solid';
    var tail = since && since !== TEXT.today ? '<small class="pj-since">' + esc(since) + '</small>' : '';
    var act = '';
    var doc = n.act && typeof n.act === 'object' && n.act.kind === 'order' ? String(n.act.document_id || '') : '';
    if (go === 'visit') {
      // 실측 — 「실측 완료 처리」는 그 자리에서, 「실측 일정 잡기」는 그 줄의 실측 칸을 연다 (같은 단추로 펼치고 접는다)
      var finishing = n.act && typeof n.act === 'object' && n.act.kind === 'visit_done';
      act = finishing
        ? '<button type="button" class="' + cls + '" data-act="next-visit-done" data-for="' + esc(p.id) + '" data-next="' + esc(n.key) + '">' + esc(label) + '</button>'
        : '<button type="button" class="' + cls + '" data-act="visit" data-for="' + esc(p.id) + '" data-next="' + esc(n.key) + '" aria-expanded="' + (J.visitFor === p.id) + '">' + esc(label) + '</button>';
    } else if (go === 'sheet') {
      // 보류를 다시 볼 날 — 그 줄의 「다시 진행 · 그만둠」 칸을 연다 (서버 글표는 sheet 지만 줄에는 창 단추를 두지 않는다 — 대표님 11-21)
      act =
        '<button type="button" class="' + cls + '" data-act="status" data-for="' + esc(p.id) + '" data-next="' + esc(n.key) + '">' + esc(label) + '</button>';
    } else if (doc && UUID_RE.test(doc)) {
      act =
        '<button type="button" class="' + cls + '" data-act="next-order" data-id="' + esc(doc) + '" data-project="' + esc(p.id) + '"' +
        (typeof n.act.total === 'number' && isFinite(n.act.total) ? ' data-total="' + Math.round(n.act.total) + '"' : '') +
        '>' + esc(label) + '</button>';
    } else if (n.act && typeof n.act === 'object' && n.act.kind === 'start' && UUID_RE.test(String(n.act.request_id || ''))) {
      // 제작 시작(계약금 완료) — 할 일 줄에서 바로 묻는 창 (2026-12-05 리허설 F34 「목록 → 카드 → 단추 → 확인」)
      act =
        '<button type="button" class="' + cls + '" data-act="next-start" data-id="' + esc(n.act.request_id) + '" data-project="' + esc(p.id) + '" data-next="' + esc(n.key) + '">' + esc(label) + '</button>';
    } else if (n.act && typeof n.act === 'object' && n.act.kind === 'work' && p.id && canWorkOn(p)) {
      // 작업 배정 (2026-12-04 4차) — 수주 창 대신 그 프로젝트의 「작업 배정」 칸을 바로 연다 (못 열면 수주 창 — data-id)
      act =
        '<button type="button" class="' + cls + '" data-act="work" data-for="' + esc(p.id) + '" data-project="' + esc(p.id) + '"' +
        (go.indexOf('order:') === 0 && UUID_RE.test(go.slice(6)) ? ' data-id="' + esc(go.slice(6)) + '"' : '') +
        ' data-next="' + esc(n.key) + '">' + esc(label) + '</button>';
    } else if (go.indexOf('order:') === 0 && UUID_RE.test(go.slice(6))) {
      // 설치일 정하기 · 완료 보고 — 수주 창을 열고 그 칸으로 (2026-12-04 4차)
      var focus = own(NEXT_FOCUS, n.key) ? NEXT_FOCUS[n.key] : '';
      act =
        '<button type="button" class="' + cls + '" data-act="next-sheet" data-id="' + esc(go.slice(6)) + '"' +
        (focus ? ' data-focus="' + focus + '"' : '') +
        ' data-next="' + esc(n.key) + '" data-project="' + esc(p.id) + '">' + esc(label) + '</button>';
    } else if (go.indexOf('planner') === 0) {
      var href = plannerUrl(go);
      act = href
        ? '<a class="' + cls + '" href="' + esc(href) + '" data-desktop-tab data-next="' + esc(n.key) + '">' + esc(label) + '</a>'
        : '<a class="' + cls + '" href="#p-design" data-next="' + esc(n.key) + '">' + esc(label) + '</a>';
    } else if (/^p-[a-z]+$/.test(go)) {
      act = '<a class="' + cls + '" href="#' + esc(go) + '" data-next="' + esc(n.key) + '">' + esc(label) + '</a>';
    }
    return { strip: strip, note: '', act: act, tail: act ? tail : '' };
  }

  /** 그 프로젝트의 다음 할 일 — 다른 칸이 같은 단추를 그린다 (새로 생긴 일 표 segan/inbox.js). 보기와 상관없이 */
  function nextOf(p) {
    return flowOf(p);
  }

  /** 다른 칸에서 다음 할 일 단추를 눌렀다 — 프로젝트 줄에서 누른 것과 같다 */
  function runNext(act, id, focus, key, projectId, total) {
    if (J.busy || !J.data) return;
    if (act === 'next-sheet' && own(NEXT_DIRECT, key || '')) return askDirect(id, key, projectId);
    // 설치 완료 보고 — 한 건 화면의 「설치」 칸에서 남긴다 (2026-12-08 — 수주 창의 남기기 칸은 뺐다). 못 열면 수주 창으로.
    //   누른 줄의 수주(id)를 같이 넘긴다 — 품목이 여럿인 프로젝트에서 다른 품목 수주에 보고가 들어가지 않게 (2026-12-09 점검)
    if (act === 'next-sheet' && focus === 'report' && projectId && canPage()) {
      window.SeganProjectSheet.open(projectId, { stage: 'install', focus: 'report', order: id });
      return;
    }
    if (act === 'next-sheet') return nextSheet(id, focus);
    if (act === 'next-order') return askOrder(id, projectId, total);
    if (act === 'next-start') return askStart(id, projectId);
    if (act === 'next-visit-done') return doVisit(id, 'PATCH', { status: 'done' }, TEXT.doneVisitDone);
  }

  /**
   * 다음 할 일 — 수주 창 열기 (계약금 입금 적기 · 생산 시작 · 설치로 넘기기 · 설치 완료 · 승인). 못 열면 계약 화면으로.
   * focus = 'install' (설치일 정하기) · 'report' (완료 보고) — 열고 그 칸으로 옮긴다
   */
  async function nextSheet(id, focus) {
    var O = window.SeganOrders;
    // 수주 창에서 고쳤으면 닫을 때 목록을 다시 읽는다 — 줄의 할 일이 옛것으로 남지 않게 (2026-12-07 6차 리허설 F19)
    var opts = {
      onClose: function (why, changed) {
        if (changed) afterChange(J.msg);
      },
    };
    if (focus) opts.focus = focus;
    var ok = O && typeof O.open === 'function' ? await O.open(id, opts) : false;
    if (!ok) window.location.hash = '#p-contract';
  }

  // ── 묻는 창 (D6 · D7 · F34) ──────────────────────────
  function projectOf(id) {
    var items = J.data && Array.isArray(J.data.items) ? J.data.items : [];
    return items.filter(function (x) {
      return x && x.id === id;
    })[0] || null;
  }
  /** 가운데 작은 창 — 「예」를 누르면 onYes(): 글을 돌려주면 그 글을 창에 (실패), 없으면 닫는다 */
  function askDialog(title, text, yesLabel, onYes) {
    var sheet = window.SeganShell && window.SeganShell.sheet;
    if (!sheet || typeof sheet.open !== 'function') return null;
    var body = document.createElement('div');
    body.className = 'mk-confirm';
    body.innerHTML =
      '<p class="mk-note"></p><p class="mk-error" role="alert" data-err hidden></p>' +
      '<div class="mk-acts"><button type="button" class="mk-btn mk-btn--solid" data-confirm="yes"></button>' +
      '<button type="button" class="mk-btn" data-confirm="no"></button></div>';
    body.querySelector('.mk-note').textContent = text;
    var yes = body.querySelector('[data-confirm="yes"]');
    var no = body.querySelector('[data-confirm="no"]');
    var err = body.querySelector('[data-err]');
    yes.textContent = yesLabel;
    no.textContent = TEXT.askKeep;
    var h = sheet.open({ title: title, body: body, kind: 'dialog', initialFocus: no });
    no.addEventListener('click', function () {
      h.close();
    });
    yes.addEventListener('click', async function () {
      yes.disabled = true;
      no.disabled = true;
      var msg = await onYes(h);
      if (!msg) return;
      err.textContent = msg;
      err.hidden = false;
      yes.disabled = false;
      no.disabled = false;
    });
    return h;
  }
  /** 고친 뒤 — 목록 · 왼쪽 수를 맞춘다 */
  async function afterChange(text) {
    var list = await fetchList();
    if (list) J.data = list;
    J.msg = text || '';
    render();
    if (list) changed();
  }

  /** 생산 시작 · 설치로 넘기기 · 설치 완료 — 한 번 묻고 바로 (D6). 계약금 · 사유 · 승인이 필요하면 수주 창으로 */
  function askDirect(orderId, key, projectId) {
    var d = NEXT_DIRECT[key];
    var p = projectOf(projectId);
    var h = askDialog((p && p.title) || TEXT.askTitle, d.ask, d.yes, async function (dialog) {
      var r = await call('PATCH', '/orders/' + encodeURIComponent(orderId), { status: d.to });
      if (r.ok && !(r.body.data && r.body.data.state === 'pending')) {
        dialog.close();
        await afterChange(d.done);
        return '';
      }
      // 바로 못 바꾸는 것(사유 · 대표 승인 · 계약금)은 수주 창에서 — 잔금 · 팩토리 진행처럼 까닭이 있으면 그 글
      var code = r.body && r.body.code;
      if (r.ok || code === 'reason_required') {
        dialog.close();
        if (r.ok) await afterChange(TEXT.askRequested);
        else nextSheet(orderId);
        return '';
      }
      return errText(r);
    });
    if (!h) nextSheet(orderId);
  }

  /** 계약 금액을 계약금 · 잔금으로 — 계약금 = 절반(원 아래 버림), 잔금 = 나머지 (서버 orders.js seedPayments 와 같다) */
  function splitOf(amount) {
    var n = Math.max(0, Math.round(Number(amount) || 0));
    var deposit = Math.floor(n / 2);
    return { deposit: deposit, balance: n - deposit };
  }
  function won(n) {
    return Math.round(n).toLocaleString('ko-KR') + '원';
  }
  /**
   * 계약 만들기 — 금액 · 고객을 보여 주고 한 번 묻는다 (D7 「잘못 누르면 취소해야 했다」).
   * 2026-12-08 대표님 「수주금액 기본값, 견적값과 동일하게 · 계약금은 50%, 잔금은 50%」 — 계약 금액 칸(기본 = 확인서 합계,
   * 고쳐 적기는 대표 · 실장만 — 서버가 다시 본다)과 계약금 · 잔금으로 나뉘는 금액을 그 자리에서 보인다.
   * 합계를 모르면(옛 서버) 금액 칸 없이 예전처럼 묻는다.
   */
  function askOrder(documentId, projectId, totalText) {
    var p = projectOf(projectId);
    var who = p && p.customer && p.customer.name ? p.customer.name : '';
    var total = /^[0-9]+$/.test(String(totalText || '')) ? Number(totalText) : null;
    var sheet = window.SeganShell && window.SeganShell.sheet;
    if (total === null || !(total > 0) || !sheet || typeof sheet.open !== 'function') {
      var text = TEXT.askOrder + (who ? ' 고객 ' + who + '.' : '') + (total !== null ? ' 금액 ' + won(total) + '.' : '');
      var h0 = askDialog((p && p.title) || TEXT.askTitle, text, TEXT.askOrderYes, async function (dialog) {
        dialog.close();
        await nextOrder(documentId);
        return '';
      });
      if (!h0) nextOrder(documentId);
      return;
    }
    var canEdit = !!(J.data && J.data.manage === true);
    var form = document.createElement('form');
    form.className = 'mk-confirm';
    form.setAttribute('novalidate', '');
    form.setAttribute('data-pj', 'order-ask');
    form.innerHTML =
      '<p class="mk-note">' +
      esc(TEXT.askOrder + (who ? ' 고객 ' + who + '.' : '')) +
      '</p><label class="mk-input"><span>' +
      esc(TEXT.askOrderAmount) +
      '</span><input type="number" name="amount" min="1" step="1000" inputmode="numeric" autocomplete="off" value="' +
      total +
      '"' +
      (canEdit ? '' : ' readonly') +
      ' /></label>' +
      // 부가세 미포함 — 금액이 달라지므로 대표 · 실장만 (서버가 다시 본다)
      (canEdit
        ? '<label class="pe-check" data-pj="order-novat"><input type="checkbox" name="novat" /> <span>' + esc(TEXT.askOrderNoVat) + '</span></label>'
        : '') +
      '<p class="mk-note" data-pj="order-total">' +
      esc(TEXT.askOrderTotal + won(total) + (canEdit ? '' : TEXT.askOrderFixed)) +
      '</p><p class="mk-note" data-pj="order-split"></p>' +
      '<p class="mk-error" role="alert" data-err hidden></p>' +
      '<div class="mk-acts"><button type="submit" class="mk-btn mk-btn--solid" data-confirm="yes">' +
      esc(TEXT.askOrderYes) +
      '</button><button type="button" class="mk-btn" data-confirm="no">' +
      esc(TEXT.askKeep) +
      '</button></div>';
    var input = form.querySelector('input[name="amount"]');
    var split = form.querySelector('[data-pj="order-split"]');
    var err = form.querySelector('[data-err]');
    var yes = form.querySelector('[data-confirm="yes"]');
    var no = form.querySelector('[data-confirm="no"]');
    var amountOf = function () {
      var n = Number(input.value);
      return /^[0-9]+$/.test(String(input.value).trim()) && n > 0 ? n : null;
    };
    var novat = form.querySelector('input[name="novat"]');
    var totalNote = form.querySelector('[data-pj="order-total"]');
    var exTotal = Math.round(total / 1.1); // 부가세 미포함 계약 금액 (서버 order-vat.js exVat 와 같다)
    var isNoVat = function () {
      return !!(novat && novat.checked);
    };
    /** 따로 고쳐 적지 않았을 때의 계약 금액 — 포함 = 확인서 합계 · 미포함 = 합계 ÷ 1.1 */
    var baseOf = function () {
      return isNoVat() ? exTotal : total;
    };
    var paintSplit = function () {
      var n = amountOf();
      var sp = splitOf(n || 0);
      split.textContent = n ? TEXT.askOrderSplit.replace('{d}', won(sp.deposit)).replace('{b}', won(sp.balance)) : '';
    };
    paintSplit();
    input.addEventListener('input', paintSplit);
    if (novat)
      novat.addEventListener('change', function () {
        // 금액 칸이 지금까지의 기본값 그대로면 새 기본값으로 — 고쳐 적은 금액은 건드리지 않는다
        var was = isNoVat() ? total : exTotal;
        if (amountOf() === was || amountOf() === null) input.value = String(baseOf());
        totalNote.textContent = TEXT.askOrderTotal + won(total) + (isNoVat() ? ' · ' + TEXT.askOrderNoVatNote.replace('{a}', won(exTotal)) : '');
        paintSplit();
      });
    var h = sheet.open({ title: (p && p.title) || TEXT.askTitle, body: form, kind: 'dialog', initialFocus: no });
    no.addEventListener('click', function () {
      h.close();
    });
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var n = amountOf();
      if (!n) {
        err.textContent = TEXT.askOrderBad;
        err.hidden = false;
        return;
      }
      yes.disabled = true;
      no.disabled = true;
      h.close();
      var extra = {};
      if (isNoVat()) extra.vat_included = false;
      if (n !== baseOf()) extra.contract_amount = n;
      await nextOrder(documentId, extra.vat_included === false || extra.contract_amount !== undefined ? extra : null);
    });
  }

  /** 제작 시작(계약금 완료) — 할 일 줄에서 바로 묻고 보낸다 (F34) */
  function askStart(requestId, projectId) {
    var p = projectOf(projectId);
    askDialog((p && p.title) || TEXT.askTitle, TEXT.askStart, TEXT.askStartYes, async function (dialog) {
      var r = await call('POST', '/production-requests/' + encodeURIComponent(requestId) + '/start');
      if (!r.ok) return errText(r);
      dialog.close();
      await afterChange(TEXT.started);
      return '';
    });
  }

  /** 다음 할 일 — 승인된 견적으로 계약(수주) 만들기. 만든 뒤 목록 · 왼쪽 수를 맞추고 그 수주 창을 연다 */
  async function nextOrder(documentId, extra) {
    var O = window.SeganOrders;
    if (J.busy || !O || typeof O.createFromDocument !== 'function') return;
    J.busy = true;
    J.msg = '';
    render();
    // extra — 「계약 만들기」 창에서 고쳐 적은 계약 금액 · 부가세 미포함 { contract_amount?, vat_included?: false } (합계 그대로 · 포함이면 보내지 않는다)
    var r = extra ? await O.createFromDocument(documentId, extra) : await O.createFromDocument(documentId);
    var list = r.ok ? await fetchList() : null;
    J.busy = false;
    // 설치일 창에서 그만뒀다 — 글 없이 (2026-12-08 설치일 먼저)
    J.msg = r.cancelled ? '' : !r.ok ? r.error || TEXT.generic : r.dead ? TEXT.orderDead : TEXT.ordered;
    if (list) J.data = list;
    render();
    if (list) changed();
    if (r.ok && !r.dead && r.order && typeof O.open === 'function') O.open(r.order.id);
  }

  /** 담당자 고르기 — 지금 구성원(역할 차례) · 비우기 */
  function assignHtml(p) {
    var cur = p.assignee && p.assignee.user_id ? p.assignee.user_id : '';
    var members = (J.data && J.data.members) || [];
    return (
      '<form class="me-pt-form me-pr-form" data-form="assign" data-for="' +
      esc(p.id) +
      '" novalidate>' +
      '<label class="mk-input"><span>담당자</span><select name="assignee_id"><option value="">' +
      esc(TEXT.noAssignee) +
      '</option>' +
      members
        .map(function (m) {
          return (
            '<option value="' +
            esc(m.user_id) +
            '"' +
            (m.user_id === cur ? ' selected' : '') +
            '>' +
            esc(personLabel(m)) +
            '</option>'
          );
        })
        .join('') +
      '</select></label>' +
      '<p class="mk-error" data-err role="alert"' +
      (J.err ? '' : ' hidden') +
      '>' +
      esc(J.err) +
      '</p>' +
      '<div class="rd-acts"><button type="submit" class="mk-btn mk-btn--solid"' +
      (J.busy ? ' disabled' : '') +
      '>저장</button></div>' +
      '</form>'
    );
  }

  function choiceHtml(value, label) {
    return (
      '<label class="cs-choice"><input type="radio" name="mode" value="' +
      value +
      '"' +
      (J.mode === value ? ' checked' : '') +
      ' /><span>' +
      esc(label) +
      '</span></label>'
    );
  }

  /** 눌러 고르는 줄 — 받은 경로(하나) · 품목(여러 개). 누른 것은 aria-pressed (글자가 늘 함께 있다) */
  function pressHtml(kind, title, labels, picked) {
    var id = 'pjAdd-' + kind;
    return (
      '<div class="mk-input pj-press"><span id="' +
      id +
      '">' +
      esc(title) +
      '</span><span class="pj-press-row" role="group" aria-labelledby="' +
      id +
      '">' +
      Object.keys(labels)
        .map(function (k) {
          return (
            '<button type="button" class="pj-chip" data-act="add-' +
            kind +
            '" data-value="' +
            k +
            '" aria-pressed="' +
            (picked.indexOf(k) >= 0) +
            '"' +
            (J.busy ? ' disabled' : '') +
            '>' +
            esc(labels[k]) +
            '</button>'
          );
        })
        .join('') +
      '</span></div>'
    );
  }

  function formHtml(customers) {
    var existing = J.mode === 'existing';
    return (
      '<form class="me-pt-form me-pr-form" data-form="project" data-no-swipe novalidate>' +
      '<div class="cs-choices" role="radiogroup" aria-label="고객">' +
      choiceHtml('new', '새 고객') +
      (customers.length ? choiceHtml('existing', '있는 고객') : '') +
      '</div>' +
      (existing
        ? '<label class="mk-input"><span>고객</span><select name="customer_id"><option value="">고객 고르기</option>' +
          customers
            .map(function (c) {
              return (
                '<option value="' +
                esc(c.id) +
                '">' +
                esc([c.name || '이름 없음', c.phone || ''].filter(Boolean).join(' · ')) +
                '</option>'
              );
            })
            .join('') +
          '</select></label>'
        : '<label class="mk-input"><span>고객 이름</span><input name="name" type="text" maxlength="' +
          NAME_MAX +
          '" autocomplete="off" /></label>' +
          '<label class="mk-input"><span>전화 (없으면 비워 두세요)</span><input name="phone" type="tel" inputmode="tel" maxlength="20" autocomplete="off" /></label>') +
      pressHtml('intake', TEXT.intakeTitle, INTAKES, [J.intake]) +
      pressHtml('item', TEXT.itemsTitle, ITEM_LABEL, J.items) +
      '<label class="mk-input"><span>' +
      esc(TEXT.noteTitle) +
      '</span><textarea name="note" rows="2" maxlength="' +
      NOTE_MAX +
      '"></textarea></label>' +
      '<p class="mk-error" data-err role="alert"' +
      (J.err ? '' : ' hidden') +
      '>' +
      esc(J.err) +
      '</p>' +
      '<div class="rd-acts"><button type="submit" class="mk-btn mk-btn--solid"' +
      (J.busy ? ' disabled' : '') +
      '>' +
      esc(TEXT.addSave) +
      '</button><button type="button" class="mk-btn" data-act="close"' +
      (J.busy ? ' disabled' : '') +
      '>닫기</button></div>' +
      '</form>'
    );
  }

  function render() {
    var box = $('partnerProjects');
    if (!box) return;
    var d = J.data;
    var v = J.view;
    var items = d.items.filter(function (p) {
      return inView(p, v);
    });
    var picked = !!(v.stage || v.pick);
    var empty = v.direct
      ? TEXT.directEmpty
      : !d.items.length
        ? TEXT.empty
        : v.pick
          ? TEXT.pickEmpty
          : v.stage
            ? TEXT.stageEmpty
            : TEXT.empty;
    // 상담 요청 추가 — 전체 · 상담 보기에서만 (새 프로젝트는 상담 단계로 들어온다)
    var canCreate = d.manage && !v.pick && (!v.stage || v.stage === 'consult');
    var addHtml = canCreate
      ? J.open
        ? formHtml(customersOf(d.items))
        : '<div class="rd-acts"><button type="button" class="mk-btn' +
          (v.direct ? ' mk-btn--solid' : '') +
          '" data-act="open">' +
          esc(TEXT.addBtn) +
          '</button></div>'
      : '';
    // 한 건 화면 안에서 한 일의 알림은 그 화면의 「관리」 칸에 적는다 — 목록에는 목록에서 한 일만
    var msgHere = J.msg && !detailLive();
    box.innerHTML =
      '<h3 class="me-pt-sub" id="partnerProjectsTitle">프로젝트</h3>' +
      (v.direct
        ? '<p class="mk-note">' + esc(TEXT.directLead) + '</p>'
        : picked
          ? ''
          : '<p class="mk-note">' + esc(TEXT.lead) + '</p>') +
      (v.direct ? '' : chipsHtml(d)) +
      (msgHere ? '<p class="me-pt-msg" role="status">' + esc(J.msg) + '</p>' : '') +
      // 「직접 추가」 장에서는 적는 칸이 먼저, 그 밖에서는 목록 아래
      (v.direct ? addHtml : '') +
      (items.length
        ? '<ul class="me-pt-list me-pr-list">' + items.map(rowHtml).join('') + '</ul>'
        : '<p class="me-empty">' + esc(empty) + '</p>') +
      (v.direct ? '' : addHtml);
    box.hidden = false;
    // 플래너 링크 — PC 브라우저에서만 새 탭 (segan/shell.js applyLinkTarget)
    var Shell = window.SeganShell || {};
    if (Shell.applyLinkTarget)
      box.querySelectorAll('a[data-desktop-tab]').forEach(function (a) {
        Shell.applyLinkTarget(a);
      });
    renderDetail();
  }

  /**
   * 보기 고르기 — 전체 · 단계마다 · 멈춘 것 · 보류 · 담당자 없음 (수와 함께). 누른 것이 켜진다 (aria-pressed).
   * 단계의 수는 왼쪽 메뉴 줄의 수와 같다 (진행 중인 것만). 멈춘 것은 서버가 머문 날을 줄 때만, 담당자 없음은 대표 · 실장에게만.
   */
  function chipsHtml(d) {
    var v = J.view;
    var items = d.items;
    var count = function (view) {
      return items.filter(function (p) {
        return inView(p, view);
      }).length;
    };
    var chip = function (label, n, view) {
      var on = (view.stage || '') === (v.stage || '') && (view.pick || '') === (v.pick || '');
      return (
        '<button type="button" class="pj-chip" data-act="view" data-stage="' +
        esc(view.stage || '') +
        '" data-pick="' +
        esc(view.pick || '') +
        '" aria-pressed="' +
        on +
        '">' +
        esc(label) +
        ' <span class="pj-chip-n">' +
        n +
        '</span></button>'
      );
    };
    // 단계는 화면 위 책갈피가 고른다 (2026-12-08 책갈피 — segan/me.js). 여기에는 단계와 따로 보는 것만 남긴다:
    //   멈춘 것 · 보류 · 담당자 없음. 책갈피가 단계를 고른 화면(v.stage)에서는 보기 고르기를 내지 않는다
    if (v.stage) return '';
    var out = '';
    var hasStay = items.some(function (p) {
      return !!p.stay;
    });
    if (hasStay) out += chip(TEXT.viewStuck, count({ pick: 'stuck' }), { pick: 'stuck' });
    var held = count({ pick: 'held' });
    if (held || v.pick === 'held') out += chip(TEXT.viewHeld, held, { pick: 'held' });
    if (d.assignee && d.manage) out += chip(TEXT.viewUnassigned, count({ pick: 'unassigned' }), { pick: 'unassigned' });
    if (!out) return '';
    out = chip(TEXT.viewAll, count({}), {}) + out;
    return '<div class="pj-chips" role="group" aria-label="' + esc(TEXT.viewLabel) + '">' + out + '</div>';
  }

  // ── 한 건 화면의 「관리」 칸 (2026-11-23) ─────────────────────────
  //   프로젝트 한 건 화면(segan/project-sheet.js)이 자리(el)를 주면 그 프로젝트의 단추 · 펼친 칸을 여기서 그리고 듣는다.
  //   판정 · 서버 길 · 펼친 상태는 줄에 있던 때와 같다 — 자리만 옮겼다.

  /** 지금 자리를 받은 한 건 화면이 살아 있나 */
  function detailLive() {
    var D = J.detail;
    return !!(D && D.el && D.el.isConnected !== false && D.id);
  }
  function detailProject() {
    if (!detailLive() || !J.data) return null;
    return (
      J.data.items.filter(function (p) {
        return p.id === J.detail.id;
      })[0] || null
    );
  }
  /** 폼 · 단추를 찾을 곳 — 한 건 화면이 열려 있으면 그 칸, 아니면 목록 */
  function obj(v) {
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  }
  function scopeEl() {
    return detailLive() ? J.detail.el : $('partnerProjects');
  }
  function renderDetail() {
    if (!J.detail || !J.detail.el) return;
    var el = J.detail.el;
    var p = detailProject();
    el.innerHTML = p ? detailHtml(p) : '';
    var Shell = window.SeganShell || {};
    if (Shell.applyLinkTarget)
      el.querySelectorAll('a[data-desktop-tab]').forEach(function (a) {
        Shell.applyLinkTarget(a);
      });
    mountWork(el);
  }
  /**
   * 한 건 화면이 「관리」 칸 자리를 준다 — 같은 자리 · 같은 프로젝트면 다시 그리지 않는다 (적던 값이 남게).
   * opts.onChange = 여기서 한 일로 프로젝트가 바뀌었을 때 부를 것 (그 화면이 다시 읽는다)
   */
  function mountDetail(el, id, opts) {
    if (!el || typeof id !== 'string' || !id) return false;
    var same = !!J.detail && J.detail.el === el && J.detail.id === id;
    J.detail = { el: el, id: id, onChange: opts && typeof opts.onChange === 'function' ? opts.onChange : null };
    if (!el.getAttribute('data-bound')) {
      el.setAttribute('data-bound', '1');
      el.addEventListener('click', onClick);
      el.addEventListener('change', onChange);
      el.addEventListener('submit', onSubmit);
    }
    if (!same || !el.firstChild) renderDetail();
    return true;
  }
  /** 한 건 화면이 닫혔다 — 펼친 칸을 접는다 */
  function unmountDetail(el) {
    if (!J.detail || (el && J.detail.el !== el)) return;
    var PW = window.SeganProjectWork;
    if (J.workFor && PW) PW.unmount();
    J.detail = null;
    J.workFor = '';
    J.assignFor = '';
    J.statusFor = '';
    J.statusUi = null;
    J.visitFor = '';
    J.visitUi = null;
    closeTrash();
    foldLink();
    J.err = '';
  }
  /** 한 건 화면에 알린다 — 여기서 한 일로 프로젝트가 바뀌었다 (그 화면이 띠 · 단계 칸을 다시 읽는다) */
  function detailChanged() {
    var fn = J.detail && J.detail.onChange;
    if (typeof fn !== 'function') return;
    try {
      fn();
    } catch {
      // 다시 못 읽어도 여기 칸은 그대로 둔다
    }
  }
  /** 그 프로젝트의 한 건 화면을 연다 (이미 그 프로젝트로 열려 있으면 그대로) → 열었나 */
  function openPage(id, opts) {
    if (detailLive() && J.detail.id === id) return true;
    if (!canPage()) return false;
    if (opts) window.SeganProjectSheet.open(id, opts);
    else window.SeganProjectSheet.open(id);
    return true;
  }

  /** 그 프로젝트에 「작업 배정」 단추가 있나 — 인사를 쓰는 팩토리의 진행 중 프로젝트 */
  function canWorkOn(p) {
    var PW = window.SeganProjectWork;
    // 받은 팩토리가 제작 · 설치를 하는 프로젝트(서버 factory_led)는 팩토리가 작업 배정을 한다 — 영업 사원 화면에는 없다 (2026-12-07 6차 리허설 F30)
    return !!PW && PW.canSee(J.me) && (p.status === 'active' || !p.status) && p.factory_led !== true;
  }

  /**
   * 그 프로젝트의 「작업 배정」 칸을 연다 — 업무 달력의 작업 줄에서 부른다 (segan/calendar.js).
   * 지금 보기에 그 프로젝트 줄이 있고 단추가 있을 때만 — 열었으면(이미 열려 있어도) true, 아니면 false.
   * 그 줄로 옮기고(움직임 없이) 펼친 「작업 배정」 단추에 초점을 둔다.
   */
  function openWork(id) {
    if (!J.data || !id) return false;
    var p = J.data.items.filter(function (x) {
      return x.id === id;
    })[0];
    if (!p || !canWorkOn(p)) return false;
    // 2026-11-23 — 줄이 아니라 그 프로젝트의 한 건 화면 「관리」 칸에서 연다 (업무 달력 · 새로 생긴 일 · 생산 칸의 단추)
    if (J.workFor !== id) {
      window.SeganProjectWork.unmount();
      J.workFor = id;
      J.open = false;
      J.assignFor = '';
      J.statusFor = '';
      J.statusUi = null;
      J.visitFor = '';
      J.visitUi = null;
      J.err = '';
      J.msg = '';
    }
    if (!openPage(id)) {
      J.workFor = '';
      return false;
    }
    render();
    focusManage('[data-act="work-close"]');
    return true;
  }

  /** 「관리」 칸의 그 단추(없으면 칸)로 옮기고 초점을 둔다 */
  function focusManage(selector) {
    if (!detailLive()) return;
    var el = J.detail.el;
    var btn = selector ? el.querySelector(selector) : null;
    var to = btn || el;
    if (typeof to.scrollIntoView === 'function') to.scrollIntoView({ block: 'nearest' });
    if (btn && typeof btn.focus === 'function') btn.focus({ preventScroll: true });
  }

  /** 펼쳐 둔 「작업 배정」 자리에 칸을 올린다 — 「관리」 칸을 다시 그릴 때마다 (읽어 둔 것은 그 모듈이 기억한다) */
  function mountWork(root) {
    var PW = window.SeganProjectWork;
    if (!PW) return;
    var host = J.workFor && root ? root.querySelector('[data-pj-work]') : null;
    if (!host) {
      // 그 프로젝트의 한 건 화면이 닫혔거나 단추가 없어졌다 — 닫는다
      if (J.workFor) PW.unmount();
      J.workFor = '';
      return;
    }
    PW.mount(host, { id: J.workFor, sb: J.sb, session: J.session });
  }

  /** 다담 공장 구성원은 업체 칸에 협력업체 내용이 없다 — 이 칸을 그렸으면 업체 칸을 연다 */
  function showSection() {
    if (!isHq(J.me)) return;
    var section = $('partner');
    var box = $('partnerProjects');
    if (section && box && !box.hidden) section.hidden = false;
  }

  // ── 서버 ───────────────────────────────────────────────
  async function token() {
    try {
      var r = J.sb && (await J.sb.auth.getSession());
      var s = r && r.data && r.data.session;
      if (s && s.access_token) return s.access_token;
    } catch {
      /* 아래 세션으로 */
    }
    return J.session ? J.session.access_token : '';
  }

  async function call(method, path, body) {
    var headers = { Authorization: 'Bearer ' + (await token()) };
    if (body) headers['Content-Type'] = 'application/json';
    var res;
    try {
      res = await fetch(J.base + path, {
        method: method,
        headers: headers,
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store',
      });
    } catch {
      return { ok: false, status: 0, body: {} };
    }
    var b = null;
    try {
      b = await res.json();
    } catch {
      b = null;
    }
    b = b && typeof b === 'object' ? b : {};
    return { ok: res.ok && b.success === true, status: res.status, body: b };
  }

  function errText(r) {
    var m = r && r.body && r.body.message;
    return typeof m === 'string' && m ? m : TEXT.generic;
  }

  /** 프로젝트 한 건 화면을 열 수 있나 (segan/project-sheet.js 를 실은 화면) */
  function canPage() {
    var Sheet = window.SeganProjectSheet;
    return !!(Sheet && typeof Sheet.open === 'function');
  }

  /** GET /company/projects/:id/stages/:key → { ok, status, data } — 한 건 화면이 누른 단계의 자료를 읽는다 */
  async function readStage(id, key) {
    if (!J.base || typeof id !== 'string' || !UUID_RE.test(id) || !/^[a-z]{1,20}$/.test(String(key || '')))
      return { ok: false, status: 0, data: null };
    var r = await call('GET', '/company/projects/' + id + '/stages/' + key);
    return { ok: r.ok, status: r.status, data: r.ok && r.body.data && typeof r.body.data === 'object' ? r.body.data : null };
  }

  /** POST /company/projects/:id/stages/:key/photos (본문 = 사진) → { ok, status, data, message } — 한 건 화면의 단계 칸이 올린다 (DB 0083) */
  async function sendPhoto(id, key, blob) {
    var none = { ok: false, status: 0, data: null, message: '' };
    if (!J.base || typeof id !== 'string' || !UUID_RE.test(id) || !/^[a-z]{1,20}$/.test(String(key || '')) || !blob) return none;
    var res;
    try {
      res = await fetch(J.base + '/company/projects/' + id + '/stages/' + key + '/photos', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + (await token()), 'Content-Type': blob.type || 'image/jpeg' },
        body: blob,
        cache: 'no-store',
      });
    } catch {
      return none;
    }
    var b = null;
    try {
      b = await res.json();
    } catch {
      b = null;
    }
    b = b && typeof b === 'object' ? b : {};
    var ok = res.ok && b.success === true && !!b.data && typeof b.data === 'object';
    return { ok: ok, status: res.status, data: ok ? b.data : null, message: ok ? '' : errText({ body: b }) };
  }

  /** DELETE /company/projects/:id/photos/:fileId → { ok, status, message } */
  async function removePhoto(id, fileId) {
    if (!J.base || !UUID_RE.test(String(id || '')) || !UUID_RE.test(String(fileId || '')))
      return { ok: false, status: 0, message: '' };
    var r = await call('DELETE', '/company/projects/' + id + '/photos/' + fileId);
    return { ok: r.ok, status: r.status, message: r.ok ? '' : errText(r) };
  }

  /** 본인 토큰으로 그대로 받는다 (그림 · 인쇄 화면) → Response | null. path 는 '/' 로 시작하는 서버 길 */
  async function fetchRaw(path) {
    if (!J.base || typeof path !== 'string' || path.charAt(0) !== '/') return null;
    try {
      return await fetch(J.base + path, {
        headers: { Authorization: 'Bearer ' + (await token()) },
        cache: 'no-store',
      });
    } catch {
      return null;
    }
  }

  /** GET /company/projects/:id → { ok, status, data } — 프로젝트 한 건 창이 읽는다 (segan/project-sheet.js) */
  async function readProject(id) {
    if (!J.base || typeof id !== 'string' || !UUID_RE.test(id)) return { ok: false, status: 0, data: null };
    var r = await call('GET', '/company/projects/' + id);
    return { ok: r.ok, status: r.status, data: r.ok && r.body.data && typeof r.body.data === 'object' ? r.body.data : null };
  }

  // ── 보류 · 그만둠 · 다시 진행 (2026-11-21 대표님 뒤 공정 1차) ──────────────
  //   줄의 단추로 펼친다 (담당자 · 작업 배정과 같은 꼴 — 같은 단추를 다시 누르면 접힌다).
  //   펼칠 때 서버에서 그 프로젝트를 읽어 할 수 있는 일(actions)대로만 단추를 낸다 —
  //   계약금을 받은 프로젝트는 보류 · 그만둠이 없다 (대표님 「계약금을 받으면 … 작동하지 않아야함」). 서버도 거절한다.

  /** 내 계정 id */
  function myId() {
    var u = J.session && J.session.user;
    return u && typeof u.id === 'string' ? u.id : '';
  }

  /**
   * 그 줄에 「보류 · 그만둠」 단추가 있나 — 대표 · 실장 · 그 프로젝트의 담당자.
   * 진행 중: 계약금을 받았으면 없다. 보류: 늘 있다(다시 진행). 그만둠: 대표 · 실장에게만(되살리기).
   */
  function canStatus(p) {
    var d = J.data || {};
    if (!d.hold) return false;
    var mine = !!myId() && !!p.assignee && p.assignee.user_id === myId();
    if (!d.manage && !mine) return false;
    if (p.status === 'on_hold') return true;
    if (p.status === 'cancelled') return d.manage === true;
    return (p.status === 'active' || !p.status) && p.deposit_paid !== true;
  }

  /** 펼친 칸 — 서버가 준 actions 대로. 확인 창 없이 그 자리에서 한 번 더 누른다 */
  function statusPanelHtml(p) {
    var u = J.statusUi || {};
    var wrap = function (inner) {
      return '<div class="pj-status" data-pj-status="' + esc(p.id) + '">' + inner + '</div>';
    };
    if (u.loading) return wrap('<p class="mk-note" role="status">' + esc(TEXT.statusLoading) + '</p>');
    var data = u.data && typeof u.data === 'object' ? u.data : null;
    if (!data) return wrap('<p class="mk-error" role="alert">' + esc(u.err || TEXT.statusFailed) + '</p>');
    var a = data.actions && typeof data.actions === 'object' ? data.actions : {};
    var cur = data.project && typeof data.project === 'object' ? data.project : p;
    var btn = function (act, label, on, kind) {
      return (
        '<button type="button" class="mk-btn' +
        (on ? ' mk-btn--solid' : '') +
        '" data-act="' +
        act +
        '"' +
        (kind ? ' data-kind="' + kind + '" aria-expanded="' + (u.form === kind) + '"' : '') +
        '>' +
        esc(label) +
        '</button>'
      );
    };
    var btns =
      (a.resume === true ? btn('status-resume', cur.status === 'cancelled' ? TEXT.revive : TEXT.resume, true) : '') +
      (a.hold === true ? btn('status-form', TEXT.hold, u.form === 'hold', 'hold') : '') +
      (a.cancel === true ? btn('status-form', TEXT.cancel, u.form === 'cancel', 'cancel') : '');
    var blocked = a.blocked === 'deposit' ? TEXT.blockedDeposit : a.blocked === 'order' ? TEXT.blockedOrder : '';
    var v = u.values || {};
    var noteField =
      '<label class="mk-input"><span>' +
      esc(TEXT.noteLabel) +
      '</span><input type="text" name="note" maxlength="200" value="' +
      esc(v.note || '') +
      '"></label>';
    var form = '';
    if (u.form === 'hold' && a.hold === true) {
      form =
        '<form class="me-pt-form me-pr-form" data-form="status" data-kind="hold" novalidate><p class="mk-note">' +
        esc(TEXT.holdLead) +
        '</p><label class="mk-input"><span>' +
        esc(TEXT.untilLabel) +
        '</span><input type="date" name="hold_until" min="' +
        esc(todayKst()) +
        '" value="' +
        esc(v.hold_until || '') +
        '"></label>' +
        noteField +
        '<div class="rd-acts"><button type="submit" class="mk-btn mk-btn--solid">' +
        esc(TEXT.hold) +
        '</button></div></form>';
    } else if (u.form === 'cancel' && a.cancel === true) {
      form =
        '<form class="me-pt-form me-pr-form" data-form="status" data-kind="cancel" novalidate><p class="mk-note">' +
        esc(TEXT.cancelLead) +
        '</p>' +
        noteField +
        '<div class="rd-acts"><button type="submit" class="mk-btn mk-btn--solid">' +
        esc(TEXT.cancel) +
        '</button></div></form>';
    }
    return wrap(
      (btns ? '<div class="rd-acts">' + btns + '</div>' : '') +
        form +
        (blocked ? '<p class="mk-note" data-pj="blocked">' + esc(blocked) + '</p>' : '') +
        (u.err ? '<p class="mk-error" role="alert">' + esc(u.err) + '</p>' : '')
    );
  }

  // ── 실측 (2026-11-21 대표님 뒤 공정 2차 — 「실측 일정을 잡아야 하고 설계 전에 이루어져야 함」) ──────────────
  //   차례는 서버가 정한다 (다음 할 일: 실측 일정 잡기 → 실측 예정 → 실측 완료 처리 → 설계 시작). 여기는 그 일정을 적는 칸이다.
  //   서버가 visit_ready 로 답할 때만 (DB 0079) — 아니면 줄도 칸도 없이 지금처럼.

  /** 지금 쓰는 단계 띠 — 실측 단계를 쓰면 상담 다음에 「실측」 칸 (여덟 칸) */
  function stripOf() {
    if (!(J.data && J.data.visit)) return STRIP;
    return [STRIP[0], ['measure', STAGE_LABEL.measure]].concat(STRIP.slice(1));
  }

  /** 한국 시각으로 — { day: 'YYYY-MM-DD', time: 'HH:MM', text: '11.25 (화) 14:00' } (모르면 null) */
  function kstParts(iso) {
    var t = Date.parse(iso);
    if (typeof iso !== 'string' || isNaN(t)) return null;
    var d = new Date(t + 9 * 3600000);
    var time = pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes());
    return {
      day: d.toISOString().slice(0, 10),
      time: time,
      text: pad(d.getUTCMonth() + 1) + '.' + pad(d.getUTCDate()) + ' (' + '일월화수목금토'.charAt(d.getUTCDay()) + ') ' + time,
    };
  }

  /** 그 줄에 실측 칸이 있나 — 대표 · 실장 · 그 프로젝트의 담당자, 진행 중이고 아직 설계 전(상담 · 실측 단계)인 프로젝트 */
  function canVisit(p) {
    var d = J.data || {};
    if (!d.visit || !p) return false;
    var mine = !!myId() && !!p.assignee && p.assignee.user_id === myId();
    if (!d.manage && !mine) return false;
    if (p.status && p.status !== 'active') return false;
    return p.step === 'consult' || p.step === 'measure';
  }

  /** 잡힌 실측 한 줄 — 「실측 11.25 (화) 14:00 · 박실장 · 「메모」」 · 끝냈으면 「실측 끝 11.20」. 설계로 넘어간 줄에는 적지 않는다 */
  function visitText(p) {
    var v = p && p.visit && typeof p.visit === 'object' ? p.visit : null;
    if (!v || (p.step !== 'consult' && p.step !== 'measure')) return '';
    var elev = v.has_elevator === true ? TEXT.elevatorLineYes : v.has_elevator === false ? TEXT.elevatorLineNo : '';
    if (v.status === 'done') {
      var done = kstParts(v.done_at || v.scheduled_at);
      return done ? [TEXT.visitDoneLine + done.text.slice(0, 5), elev].filter(Boolean).join(' · ') : '';
    }
    var when = kstParts(v.scheduled_at);
    if (!when) return '';
    return [
      TEXT.visitLine + when.text,
      typeof v.assignee_name === 'string' ? v.assignee_name : '',
      typeof v.note === 'string' && v.note ? '「' + v.note + '」' : '',
      elev,
    ]
      .filter(Boolean)
      .join(' · ');
  }

  /** 펼친 실측 칸 — 날짜 · 시각 · 갈 사람 · 메모. 예정인 실측이 있으면 그 값으로 열고, 완료 처리 · 취소 단추가 붙는다 */
  function visitPanelHtml(p) {
    var d = J.data || {};
    var u = J.visitUi || {};
    var cur = p.visit && typeof p.visit === 'object' && p.visit.status === 'scheduled' ? p.visit : null;
    var when = cur ? kstParts(cur.scheduled_at) : null;
    var v = u.values || {
      day: when ? when.day : '',
      time: when ? when.time : '',
      // 처음 잡을 때는 그 프로젝트의 담당자를 갈 사람으로 골라 둔다 (바꿀 수 있다)
      assignee_id: cur ? cur.assignee_id || '' : (p.assignee && p.assignee.user_id) || '',
      assignee_name: cur && !cur.assignee_id && cur.assignee_name ? cur.assignee_name : '',
      note: (cur && cur.note) || '',
    };
    var field = function (type, name, label, extra) {
      return (
        '<label class="mk-input"><span>' +
        esc(label) +
        '</span><input type="' +
        type +
        '" name="' +
        name +
        '"' +
        (extra || '') +
        ' value="' +
        esc(v[name] || '') +
        '"></label>'
      );
    };
    var options =
      '<option value="">' +
      esc(TEXT.visitWhoNone) +
      '</option>' +
      (d.members || [])
        .map(function (m) {
          return (
            '<option value="' +
            esc(m.user_id) +
            '"' +
            (m.user_id === v.assignee_id ? ' selected' : '') +
            '>' +
            esc(personLabel(m)) +
            '</option>'
          );
        })
        .join('');
    return (
      '<div class="pj-status pj-visit" data-pj-visit="' +
      esc(p.id) +
      '"><form class="me-pt-form me-pr-form" data-form="visit" novalidate><p class="mk-note">' +
      esc(TEXT.visitLead) +
      '</p>' +
      field('date', 'day', TEXT.visitDate) +
      field('time', 'time', TEXT.visitTime) +
      '<label class="mk-input"><span>' +
      esc(TEXT.visitWho) +
      '</span><select name="assignee_id">' +
      options +
      '</select></label>' +
      field('text', 'assignee_name', TEXT.visitWhoName, ' maxlength="' + VISIT_NAME_MAX + '"') +
      field('text', 'note', TEXT.visitNote, ' maxlength="' + VISIT_NOTE_MAX + '"') +
      elevatorFieldHtml(p) +
      '<div class="rd-acts"><button type="submit" class="mk-btn mk-btn--solid">' +
      esc(cur ? TEXT.visitEdit : TEXT.visitPlan) +
      '</button>' +
      (cur
        ? '<button type="button" class="mk-btn" data-act="visit-done">' +
          esc(TEXT.visitDone) +
          '</button><button type="button" class="mk-btn" data-act="visit-cancel">' +
          esc(TEXT.visitCancel) +
          '</button>'
        : '') +
      '</div></form>' +
      (u.err ? '<p class="mk-error" role="alert">' + esc(u.err) + '</p>' : '') +
      '</div>'
    );
  }

  /** 지금 실측(예정 · 끝)에 적힌 엘리베이터 — 'yes' · 'no' · '' (미확인) */
  function elevatorValueOf(p) {
    var v = p && p.visit && typeof p.visit === 'object' ? p.visit : null;
    return v && v.has_elevator === true ? 'yes' : v && v.has_elevator === false ? 'no' : '';
  }

  /**
   * 실측 칸의 엘리베이터 (2026-12-03 대표님 「현장 엘리베이터는 실측 단계에서」) — 서버가 elevator_ready 일 때만 (DB 0090).
   *   잡힌 실측(예정 · 끝)이 있으면 고르는 즉시 적는다. 아직 없으면 「실측 일정 잡기」와 같이 보낸다.
   *   상판 발주서 · 시공 지시서 · 작업자 현장 정보가 이 값을 읽는다.
   */
  function elevatorFieldHtml(p) {
    if (!(J.data && J.data.elevator === true)) return '';
    var u = J.visitUi || {};
    var cur = u.values && typeof u.values.has_elevator === 'string' ? u.values.has_elevator : elevatorValueOf(p);
    var opt = function (v, label) {
      return '<option value="' + v + '"' + (cur === v ? ' selected' : '') + '>' + esc(label) + '</option>';
    };
    return (
      '<label class="mk-input"><span>' +
      esc(TEXT.elevator) +
      '</span><select name="has_elevator" data-pj-elevator="' +
      esc(p.id) +
      '">' +
      opt('', TEXT.elevatorUnknown) +
      opt('yes', TEXT.elevatorYes) +
      opt('no', TEXT.elevatorNo) +
      '</select></label>'
    );
  }

  /** 'yes' · 'no' · '' → true · false · null */
  function elevatorBody(v) {
    return v === 'yes' ? true : v === 'no' ? false : null;
  }

  /** 실측 칸에 적던 값 — 다시 그려도 남게 */
  function visitValuesOf(form) {
    var get = function (name) {
      var el = form.querySelector('[name="' + name + '"]');
      return el && typeof el.value === 'string' ? el.value.trim() : '';
    };
    return {
      day: get('day'),
      time: get('time'),
      assignee_id: get('assignee_id'),
      assignee_name: get('assignee_name'),
      note: get('note'),
      has_elevator: get('has_elevator'),
    };
  }

  /** 엘리베이터를 고르면 — 잡힌 실측이 있으면 바로 적는다 (칸은 펼친 채, 적던 일정 값은 그대로) */
  async function changeElevator(el) {
    var id = el.getAttribute('data-pj-elevator') || '';
    var row = (J.data && J.data.items ? J.data.items : []).filter(function (p) {
      return p.id === id;
    })[0];
    var form = el.form || null;
    if (J.visitUi && form) J.visitUi.values = visitValuesOf(form);
    // 아직 잡힌 실측이 없으면 일정과 같이 보낸다 (submitVisit)
    if (!row || !row.visit || J.busy) return;
    J.busy = true;
    var r = await setVisit(id, 'PATCH', { has_elevator: elevatorBody(el.value) });
    J.busy = false;
    if (!r.ok) {
      if (J.visitUi) J.visitUi.err = r.message || TEXT.generic;
      else J.msg = r.message || TEXT.generic;
      render();
      return;
    }
    var list = await fetchList();
    if (list) J.data = list;
    if (J.visitUi) {
      J.visitUi.err = '';
      if (J.visitUi.values) delete J.visitUi.values.has_elevator; // 이제 서버 값으로 그린다
    }
    J.msg = TEXT.doneElevator;
    render();
    if (list) changed();
    detailChanged();
  }

  // ── 고객 링크 (2026-12-04 대표님 「고객 링크는 별도로 고객 전용으로 고객 확인서와 진행 사항 알 수 있도록」) ──
  //   고객이 로그인 없이 segan/customer.html#t= 로 진행 단계 · 일정 · 확인서 · 완료 보고를 본다 (워커 customer-link.js, DB 0099).
  //   펼치면 지금 상태를 읽는다 (GET — 구성원 모두). 만들기 · 닫기는 서버가 can_manage 라고 답할 때만 (대표 · 실장 · 담당자).
  //   주소 (2026-12-07 대표님 「같은 주소를 언제든 다시 복사」): 서버가 다시 보여 줄 수 있는 링크(live.reshow)면 can_manage 에게
  //   주소(live.url)를 준다 → 펼칠 때마다 복사 · 공유할 수 있다. 옛 링크(reshow false)는 주소가 없다 — 새 링크를 만들어야 다시 본다.
  //   reshow 가 아닌 링크를 방금 만들었으면 그 주소는 이 칸에서 한 번만 보인다 (once).
  //   어느 쪽이든 주소는 저장소에 두지 않고, 칸을 접으면 화면에서도 지운다.
  //   「새 링크 만들기」는 살아 있는 링크가 있으면 한 번 더 묻는다 — 고객이 가진 주소가 닫히기 때문 (askDialog).

  /** 「고객 링크」 칸을 접는다 (다른 칸을 펼칠 때) */
  function foldLink() {
    J.linkFor = '';
    J.linkUi = null;
  }

  /** 한국 날짜 「2026.12.04」 */
  function kstDayText(iso) {
    var k = kstParts(iso);
    return k ? k.day.replace(/-/g, '.') : '';
  }

  /** 펼친 고객 링크 칸 — 상태 · (만든 주소 · 복사 · 공유) · 만들기 · 닫기 */
  function linkPanelHtml() {
    var u = J.linkUi || {};
    var out = '<div class="pj-status pj-clink" data-pj="clink">';
    if (u.loading) return out + '<p class="mk-note">' + esc(TEXT.statusLoading) + '</p></div>';
    if (u.loadErr) return out + '<p class="mk-error" role="alert">' + esc(u.loadErr) + '</p></div>';
    if (!u.ready) return out + '<p class="mk-note" data-pj="clink-pending">' + esc(TEXT.linkPending) + '</p></div>';
    var live = u.live;
    var state = live
      ? esc(TEXT.linkLive) +
        ' · ' +
        esc(TEXT.linkMadeAt + kstDayText(live.created_at)) +
        (live.created_by_name ? ' (' + esc(live.created_by_name) + ')' : '') +
        ' · ' +
        (live.last_opened_at
          ? esc(TEXT.linkSeen + ((kstParts(live.last_opened_at) || {}).text || ''))
          : esc(TEXT.linkUnseen))
      : esc(TEXT.linkNone);
    var canShare = !!(window.navigator && typeof window.navigator.share === 'function');
    // 주소 안내 — 다시 볼 수 있는 링크: 「언제든 다시 복사」 · 옛 링크(주소 없음): 「새 링크를 만들어야」 (만들고 닫는 사람에게만)
    var how = '';
    if (live && u.can && live.reshow === true && u.url) how = TEXT.linkAnytime;
    else if (live && u.can && live.reshow !== true && !u.url) how = TEXT.linkLegacy;
    return (
      out +
      '<p class="mk-note">' +
      esc(TEXT.linkLead) +
      '</p><p class="pj-visit-line" data-pj="clink-state"><b>' +
      state +
      '</b></p>' +
      (live ? '<p class="mk-note" data-pj="clink-same">' + esc(TEXT.linkSame) + '</p>' : '') +
      (how ? '<p class="mk-note" data-pj="clink-how">' + esc(how) + '</p>' : '') +
      (u.url
        ? '<label class="mk-input"><span>링크</span><input type="text" readonly data-pj="clink-url" value="' +
          esc(u.url) +
          '" /></label><div class="rd-acts"><button type="button" class="mk-btn mk-btn--solid" data-act="clink-copy">' +
          esc(TEXT.linkCopy) +
          '</button>' +
          (canShare ? '<button type="button" class="mk-btn" data-act="clink-share">' + esc(TEXT.linkShare) + '</button>' : '') +
          '</div>'
        : '') +
      (u.err ? '<p class="mk-error" role="alert">' + esc(u.err) + '</p>' : '') +
      (u.msg ? '<p class="mk-note" data-pj="clink-msg" role="status">' + esc(u.msg) + '</p>' : '') +
      (u.can
        ? '<div class="rd-acts"><button type="button" class="mk-btn' +
          (live || u.url ? '' : ' mk-btn--solid') +
          '" data-act="clink-make"' +
          (J.busy ? ' disabled' : '') +
          '>' +
          esc(live || u.url ? TEXT.linkRemake : TEXT.linkMake) +
          '</button>' +
          (live
            ? '<button type="button" class="mk-btn" data-act="clink-shut"' +
              (J.busy ? ' disabled' : '') +
              '>' +
              esc(TEXT.linkShut) +
              '</button>'
            : '') +
          '</div>'
        : '<p class="mk-note" data-pj="clink-mine">' + esc(TEXT.linkMine) + '</p>') +
      '</div>'
    );
  }

  /** 고객 링크 주소 꼴인가 — segan/customer.html#t= (그 밖의 글은 칸에 넣지 않는다) */
  function linkUrlOf(v) {
    return typeof v === 'string' && LINK_URL_RE.test(v) ? v : '';
  }

  /**
   * GET 답을 칸에 담는다. 주소: 서버가 주면(live.url — can_manage 이고 다시 보여 줄 수 있는 링크) 그 주소,
   * 링크가 없으면 지운다. 주소 없이 살아 있는 링크(옛 링크)면 이 칸에서 방금 만든 주소(once)만 남긴다.
   */
  function applyLink(ui, d) {
    ui.loadErr = '';
    ui.ready = d.ready !== false;
    ui.live = d.live && typeof d.live === 'object' ? d.live : null;
    ui.can = d.can_manage === true;
    var url = ui.live && ui.can ? linkUrlOf(ui.live.url) : '';
    if (url) {
      ui.url = url;
      ui.once = false;
    } else if (!ui.live || !ui.can || !ui.once) {
      ui.url = '';
      ui.once = false;
    }
  }

  /** GET /company/projects/:id/customer-link — 칸의 상태를 채운다 (글은 그대로 둔다) */
  async function readLink(ui, id) {
    var r = await call('GET', '/company/projects/' + id + '/customer-link');
    if (J.linkUi !== ui) return;
    ui.loading = false;
    var d = r.ok && r.body.data && typeof r.body.data === 'object' ? r.body.data : null;
    if (d) applyLink(ui, d);
    else if (!ui.url) ui.loadErr = errText(r);
    render();
  }

  /** 「고객 링크」 칸을 펼치거나 접는다 (같은 단추) — 펼치면 다른 칸은 접고 지금 상태를 읽는다 */
  function toggleLink(id) {
    if (!id || !UUID_RE.test(id)) return;
    if (J.linkFor === id) {
      foldLink();
      render();
      return;
    }
    var ui = { loading: true, ready: true, live: null, can: false, url: '', once: false, err: '', msg: '', loadErr: '' };
    J.linkFor = id;
    J.linkUi = ui;
    closeTrash();
    J.open = false;
    J.assignFor = '';
    J.statusFor = '';
    J.statusUi = null;
    J.visitFor = '';
    J.visitUi = null;
    J.err = '';
    J.msg = '';
    render();
    return readLink(ui, id);
  }

  /**
   * 「링크 만들기」 · 「새 링크 만들기」 단추.
   * 살아 있는 링크가 있으면 한 번 더 묻는다 — 새로 만들면 서버가 앞 링크를 닫아 고객이 가진 주소가 열리지 않는다.
   * 없다고 알고 있어도 그 사이 생겼을 수 있다 (확인서를 내면 서버가 만든다 — customerLinkForIssue) → 먼저 다시 읽고,
   * 생겨 있으면 만들지 않고 그 링크를 보여 준다.
   */
  async function makeLink() {
    var ui = J.linkUi;
    var id = J.linkFor;
    if (!ui || !id || !UUID_RE.test(id) || J.busy || !ui.can) return;
    if (ui.live || ui.url) return askRemake(ui, id);
    J.busy = true;
    ui.err = '';
    ui.msg = '';
    render();
    var r = await call('GET', '/company/projects/' + id + '/customer-link');
    J.busy = false;
    if (J.linkUi !== ui) return;
    var d = r.ok && r.body.data && typeof r.body.data === 'object' ? r.body.data : null;
    if (!d) {
      ui.err = errText(r);
      render();
      return;
    }
    applyLink(ui, d);
    if (ui.ready && ui.can && !ui.live) return postLink(ui, id);
    if (ui.live) ui.msg = TEXT.linkFound;
    render();
  }

  /** 살아 있는 링크를 새 링크로 바꾸기 전에 묻는다 — 「새 링크 만들기」를 눌러야 보낸다 */
  function askRemake(ui, id) {
    var p = projectOf(id);
    var h = askDialog((p && p.title) || TEXT.askTitle, TEXT.linkAsk, TEXT.linkAskYes, async function (dialog) {
      dialog.close();
      // 묻는 사이 칸을 접었거나 다른 프로젝트 칸을 폈으면 보내지 않는다
      if (J.linkUi === ui && J.linkFor === id) await postLink(ui, id);
      return '';
    });
    if (h) return;
    ui.err = TEXT.linkAskFail;
    render();
  }

  /**
   * POST /company/projects/:id/customer-link → 주소 (앞 링크는 서버가 닫는다).
   * reshow true 면 언제든 다시 복사할 수 있는 주소, 아니면 이 응답에서만 보인다 (once — 칸을 접으면 다시 볼 수 없다)
   */
  async function postLink(ui, id) {
    if (J.busy || !ui.can) return;
    J.busy = true;
    ui.err = '';
    ui.msg = '';
    render();
    var r = await call('POST', '/company/projects/' + id + '/customer-link');
    J.busy = false;
    if (J.linkUi !== ui) return;
    var d = r.ok && r.body.data && typeof r.body.data === 'object' ? r.body.data : null;
    var url = linkUrlOf(d && d.url);
    if (url) {
      var reshow = d.reshow === true;
      ui.url = url;
      ui.once = !reshow;
      ui.msg = reshow ? TEXT.linkMadeKeep : TEXT.linkMade;
      ui.live = { created_at: d.created_at || null, created_by_name: null, last_opened_at: null, reshow: reshow };
      render();
      await readLink(ui, id); // 만든 사람 이름 · 상태를 서버 값으로
      return;
    }
    ui.err = r.ok ? TEXT.generic : errText(r);
    render();
    if (r.body && r.body.code === 'stale') await readLink(ui, id);
  }

  /** POST /company/projects/:id/customer-link/close — 살아 있는 링크를 닫는다 (만든 주소도 화면에서 지운다) */
  async function shutLink() {
    var ui = J.linkUi;
    var id = J.linkFor;
    if (!ui || !id || !UUID_RE.test(id) || J.busy || !ui.can) return;
    J.busy = true;
    ui.err = '';
    ui.msg = '';
    render();
    var r = await call('POST', '/company/projects/' + id + '/customer-link/close');
    J.busy = false;
    if (J.linkUi !== ui) return;
    var d = r.ok && r.body.data && typeof r.body.data === 'object' ? r.body.data : null;
    if (d) {
      ui.url = '';
      ui.once = false;
      ui.live = null;
      ui.msg = d.closed ? TEXT.linkShut1 : TEXT.linkShut0;
    } else ui.err = errText(r);
    render();
  }

  async function copyLink() {
    var u = J.linkUi;
    if (!u || !u.url) return;
    var ok = false;
    try {
      if (window.navigator && window.navigator.clipboard && window.navigator.clipboard.writeText) {
        await window.navigator.clipboard.writeText(u.url);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      var el = scopeEl() && scopeEl().querySelector('[data-pj="clink-url"]');
      if (el && el.select) el.select();
    }
    if (J.linkUi !== u) return;
    u.msg = ok ? TEXT.linkCopied : TEXT.linkCopyFail;
    render();
  }

  /** 폰의 공유 창 (문자 · 메신저) — 닫거나 못 하면 그대로 */
  async function shareLink() {
    var u = J.linkUi;
    var nav = window.navigator;
    if (!u || !u.url || !nav || typeof nav.share !== 'function') return;
    try {
      await nav.share({ title: TEXT.linkBtn, url: u.url });
    } catch {
      /* 닫음 · 못 함 — 복사 단추가 있다 */
    }
  }

  /** 줄의 실측 칸을 펼치거나 접는다 (같은 단추) */
  function toggleVisit(id) {
    if (!id) return;
    var open = J.visitFor !== id;
    J.visitFor = open ? id : '';
    J.visitUi = open ? { err: '', values: null } : null;
    closeTrash();
    foldLink();
    J.open = false;
    J.assignFor = '';
    J.statusFor = '';
    J.statusUi = null;
    J.err = '';
    J.msg = '';
    render();
    if (!open) return;
    var first = scopeEl().querySelector('form[data-form="visit"] input');
    if (first && first.focus) first.focus();
  }

  /** 실측 칸을 냈다 — 날짜 · 시각이 있어야 한다 (한국 시각으로 보낸다) */
  function submitVisit(form) {
    var id = J.visitFor;
    if (!id || !J.visitUi) return;
    var values = visitValuesOf(form);
    // 못 넣어서 다시 그려도 적던 값이 남게
    J.visitUi.values = values;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(values.day) || !/^\d{2}:\d{2}$/.test(values.time)) {
      J.visitUi.err = TEXT.visitWhenEmpty;
      render();
      return;
    }
    var row = (J.data.items || []).filter(function (p) {
      return p.id === id;
    })[0];
    var had = !!(row && row.visit && row.visit.status === 'scheduled');
    var body = {
      scheduled_at: values.day + 'T' + values.time + ':00+09:00',
      assignee_id: values.assignee_id || null,
      // 구성원을 골랐으면 이름 글은 보내지 않는다
      assignee_name: values.assignee_id ? null : values.assignee_name || null,
      note: values.note || null,
    };
    // 엘리베이터 (DB 0090) — 칸이 있을 때만
    if (form.querySelector('[name="has_elevator"]')) body.has_elevator = elevatorBody(values.has_elevator);
    doVisit(id, 'PUT', body, had ? TEXT.doneVisitEdit : TEXT.doneVisitSet);
  }

  /** 실측을 잡는다 · 고친다 · 끝낸다 · 취소한다 — 끝나면 목록을 다시 읽고 왼쪽 수 · 할 일 표도 맞춘다 */
  async function doVisit(id, method, body, done) {
    if (!id || J.busy || !J.data) return;
    J.busy = true;
    var r = await setVisit(id, method, body);
    J.busy = false;
    if (!r.ok) {
      // 펼친 칸이 있으면 그 자리에, 아니면(다음 할 일 단추 · 다른 칸) 목록 위에 알린다
      if (J.visitFor === id && J.visitUi) J.visitUi.err = r.message || TEXT.generic;
      else J.msg = r.message || TEXT.generic;
      render();
      return;
    }
    var list = await fetchList();
    J.visitFor = '';
    J.visitUi = null;
    J.msg = done;
    if (list) J.data = list;
    render();
    if (list) changed();
    detailChanged();
  }

  /** 다른 칸(새로 생긴 일 표 · 프로젝트 창)에서 그 프로젝트의 실측 칸을 연다 — 그 줄로 옮긴다 */
  function openVisit(id) {
    if (!J.data || !id) return false;
    // 2026-11-23 — 줄이 아니라 그 프로젝트의 한 건 화면 「관리」 칸에서 연다
    if (J.visitFor !== id) {
      J.visitFor = id;
      J.visitUi = { err: '', values: null };
      J.open = false;
      J.assignFor = '';
      J.statusFor = '';
      J.statusUi = null;
      J.err = '';
      J.msg = '';
    }
    if (!openPage(id)) {
      J.visitFor = '';
      J.visitUi = null;
      return false;
    }
    render();
    focusManage('form[data-form="visit"] input');
    return true;
  }

  /**
   * PUT · PATCH /company/projects/:id/visit → { ok, status, code, message, data } — 실측 일정 잡기 · 고치기 / 완료 처리 · 취소.
   * 대표 · 실장 · 그 프로젝트의 담당자만 (서버가 거절한다 — 403 not_allowed).
   */
  async function setVisit(id, method, body) {
    if (!J.base || typeof id !== 'string' || !UUID_RE.test(id) || (method !== 'PUT' && method !== 'PATCH'))
      return { ok: false, status: 0, code: '', message: '', data: null };
    var r = await call(method, '/company/projects/' + id + '/visit', body);
    return {
      ok: r.ok,
      status: r.status,
      code: typeof r.body.code === 'string' ? r.body.code : '',
      message: r.ok ? '' : errText(r),
      data: r.ok && r.body.data && typeof r.body.data === 'object' ? r.body.data : null,
    };
  }

  /**
   * 실측 치수 · 철거를 적을 수 있나 (2026-12-03 대표님 「철거는 실측 때 확정」 — DB 0089) — 대표 · 실장 · 담당자, 진행 중인 프로젝트.
   * 실측 일정과 달리 단계를 보지 않는다 (설계 뒤에 다시 재도 고친다). 서버 company-project-measure.js 와 같은 판정
   */
  function canMeasure(p) {
    var d = J.data || {};
    if (!p) return false;
    var mine = !!myId() && !!p.assignee && p.assignee.user_id === myId();
    if (!d.manage && !mine) return false;
    return !p.status || p.status === 'active';
  }

  /** PUT /company/projects/:id/measure { walls?, demolition? } → { ok, status, code, message, data } */
  async function saveMeasure(id, body) {
    if (!J.base || typeof id !== 'string' || !UUID_RE.test(id) || !body || typeof body !== 'object')
      return { ok: false, status: 0, code: '', message: '', data: null };
    var r = await call('PUT', '/company/projects/' + id + '/measure', body);
    return {
      ok: r.ok,
      status: r.status,
      code: typeof r.body.code === 'string' ? r.body.code : '',
      message: r.ok ? '' : errText(r),
      data: r.ok && r.body.data && typeof r.body.data === 'object' ? r.body.data : null,
    };
  }

  /** 오늘 (한국 날짜) — 다시 볼 날의 가장 이른 값 */
  function todayKst() {
    return new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  }

  /** 줄의 「보류 · 그만둠」 칸을 펼치거나 접는다 — 펼칠 때 서버에서 그 프로젝트를 읽는다 */
  async function toggleStatus(id) {
    if (!id) return;
    if (J.statusFor === id) {
      J.statusFor = '';
      J.statusUi = null;
      render();
      return;
    }
    var ui = { loading: true, data: null, form: '', err: '', values: {} };
    J.statusFor = id;
    J.statusUi = ui;
    closeTrash();
    foldLink();
    J.open = false;
    J.assignFor = '';
    J.visitFor = '';
    J.visitUi = null;
    J.err = '';
    J.msg = '';
    render();
    var r = await readProject(id);
    if (J.statusUi !== ui) return; // 그 사이에 접었다
    ui.loading = false;
    if (r.ok && r.data) ui.data = r.data;
    else ui.err = TEXT.statusFailed;
    render();
  }

  /** 상태를 바꾼다 — 끝나면 목록을 다시 읽고 왼쪽 수 · 할 일 표도 맞춘다 */
  async function doStatus(body, done) {
    var ui = J.statusUi;
    var id = J.statusFor;
    if (!ui || !id || J.busy) return;
    var cur = ui.data && ui.data.project ? ui.data.project : null;
    J.busy = true;
    var r = await setStatus(id, Object.assign({ expect_status: (cur && cur.status) || 'active' }, body));
    J.busy = false;
    if (J.statusUi !== ui) return;
    if (!r.ok) {
      ui.err = r.message || TEXT.generic;
      render();
      return;
    }
    var list = await fetchList();
    J.statusFor = '';
    J.statusUi = null;
    J.msg = done;
    if (list) J.data = list;
    render();
    if (list) changed();
    detailChanged();
  }

  /**
   * 다른 칸(새로 생긴 일 표)에서 그 프로젝트의 「보류 · 그만둠」 칸을 연다 — 보류를 다시 볼 날.
   * 보류 묶음을 펼치고 그 줄로 옮긴다.
   */
  async function openStatus(id) {
    if (!J.data || !id) return false;
    // 2026-11-23 — 줄이 아니라 그 프로젝트의 한 건 화면 「관리」 칸에서 연다
    if (!openPage(id)) return false;
    if (J.statusFor !== id) await toggleStatus(id);
    else render();
    focusManage('[data-act="status"]');
    return true;
  }

  /**
   * PATCH /company/projects/:id/status → { ok, status, code, message, data } — 보류 · 그만둠 · 다시 진행.
   * 계약금을 받은 프로젝트는 서버가 거절한다 (409 deposit_paid).
   */
  async function setStatus(id, body) {
    if (!J.base || typeof id !== 'string' || !UUID_RE.test(id))
      return { ok: false, status: 0, code: '', message: '', data: null };
    var r = await call('PATCH', '/company/projects/' + id + '/status', body);
    return {
      ok: r.ok,
      status: r.status,
      code: typeof r.body.code === 'string' ? r.body.code : '',
      message: r.ok ? '' : errText(r),
      data: r.ok && r.body.data && typeof r.body.data === 'object' ? r.body.data : null,
    };
  }

  // ── 지우기 — 휴지통으로 (2026-12-03 대표님 「지운 프로젝트 · 설계는 30일 동안 휴지통, 그 뒤 지움」) ──────────────
  //   한 건 화면의 「관리」 칸 단추로 펼친다 (보류 · 그만둠과 같은 꼴 — 창 없이 그 자리에서 한 번 더 누른다).
  //   수주(취소된 것도) · 제작 의뢰가 있는 프로젝트는 사유를 적어야 한다 — 판정은 서버가 한다 (422 reason_required).
  //   옮기면 그 프로젝트의 설계도 같이 휴지통으로 간다. 되살리기는 마이페이지 › 휴지통(segan/trash.js)

  /** 「지우기」 단추가 있나 — 대표 · 실장 · 그 프로젝트의 담당자 */
  function canTrash(p) {
    var d = J.data || {};
    if (!p) return false;
    var mine = !!myId() && !!p.assignee && p.assignee.user_id === myId();
    return d.manage === true || mine;
  }

  /** 펼친 칸 — 안내 · 사유 · 「휴지통으로」 / 「그대로 두기」 */
  function trashPanelHtml(p) {
    var u = J.trashUi || {};
    return (
      '<div class="pj-trash" data-pj-trash="' +
      esc(p.id) +
      '"><form class="me-pt-form me-pr-form" data-form="trash" data-for="' +
      esc(p.id) +
      '" novalidate><p class="mk-note">' +
      esc(TEXT.trashLead) +
      '</p><label class="mk-input"><span>' +
      esc(TEXT.trashReason) +
      '</span><textarea name="reason" rows="3" maxlength="500">' +
      esc(u.reason || '') +
      '</textarea></label><p class="mk-note">' +
      esc(TEXT.trashHint) +
      '</p>' +
      (u.err ? '<p class="mk-error" role="alert">' + esc(u.err) + '</p>' : '') +
      '<div class="rd-acts"><button type="submit" class="mk-btn mk-btn--solid">' +
      esc(TEXT.trashGo) +
      '</button><button type="button" class="mk-btn" data-act="trash-keep">' +
      esc(TEXT.trashKeep) +
      '</button></div></form></div>'
    );
  }

  /** 「지우기」 칸을 접는다 (다른 칸을 펼칠 때) */
  function closeTrash() {
    J.trashFor = '';
    J.trashUi = null;
  }

  /** 「지우기」 칸을 펼치거나 접는다 (같은 단추) — 펼치면 다른 칸은 접는다 */
  function toggleTrash(id) {
    if (!id) return;
    var open = J.trashFor !== id;
    J.trashFor = open ? id : '';
    J.trashUi = open ? { reason: '', err: '' } : null;
    foldLink();
    J.open = false;
    J.assignFor = '';
    J.statusFor = '';
    J.statusUi = null;
    J.visitFor = '';
    J.visitUi = null;
    J.err = '';
    J.msg = '';
    render();
    if (open) focusManage('form[data-form="trash"] textarea');
  }

  /** 한 건 화면을 닫는다 (segan/project-sheet.js close) — 그 자리의 「관리」 칸도 비운다 */
  function closePage() {
    var el = J.detail && J.detail.el;
    var Sheet = window.SeganProjectSheet;
    if (Sheet && typeof Sheet.close === 'function') {
      try {
        Sheet.close();
      } catch {
        // 창을 못 닫아도 아래에서 칸은 비운다
      }
    }
    if (el) {
      unmountDetail(el);
      el.innerHTML = '';
    }
  }

  /**
   * POST /company/projects/:id/trash { reason? } — 옮기면 한 건 화면을 닫고 목록을 다시 읽는다 (휴지통 칸도).
   * 사유가 필요하면(422 reason_required) 서버 글을 그 자리에 적고 사유 칸에 초점을 둔다
   */
  async function submitTrash(form) {
    var ui = J.trashUi;
    var id = J.trashFor;
    if (!ui || !id || J.busy || !UUID_RE.test(id)) return;
    var box = form.querySelector('[name="reason"]');
    var reason = box && typeof box.value === 'string' ? box.value.trim().slice(0, 500) : '';
    ui.reason = reason;
    ui.err = '';
    J.busy = true;
    var r = await call('POST', '/company/projects/' + id + '/trash', reason ? { reason: reason } : {});
    J.busy = false;
    if (J.trashUi !== ui) return;
    if (!r.ok) {
      ui.err = errText(r);
      render();
      if (r.body && r.body.code === 'reason_required') focusManage('form[data-form="trash"] textarea');
      return;
    }
    closeTrash();
    closePage();
    var list = await fetchList();
    J.msg = TEXT.doneTrash;
    if (list) J.data = list;
    render();
    if (list) changed();
    var T = window.SeganTrash;
    if (T && typeof T.reload === 'function') T.reload();
  }

  /** GET /company/projects → { company, manage, items } | null */
  async function fetchList() {
    var r = await call('GET', '/company/projects');
    return r.ok ? listOf(r.body) : null;
  }

  // ── 고치기 ─────────────────────────────────────────────
  function formOf() {
    var box = $('partnerProjects');
    return box && box.querySelector('form[data-form="project"]');
  }

  /** 다시 그려도 적던 값이 남게 */
  function valuesOf(form) {
    var get = function (name) {
      var el = form.querySelector('[name="' + name + '"]');
      return el ? el.value : '';
    };
    return {
      mode: J.mode,
      name: get('name'),
      phone: get('phone'),
      customer_id: get('customer_id'),
      intake: J.intake,
      items: J.items.slice(),
      note: get('note'),
    };
  }

  function restore(v) {
    var form = formOf();
    if (!form || !v) return;
    ['name', 'phone', 'customer_id', 'note'].forEach(function (name) {
      var el = form.querySelector('[name="' + name + '"]');
      if (el && v[name] != null) el.value = v[name];
    });
  }

  function focusField(field) {
    var form = formOf();
    var el = form && form.querySelector('[name="' + field + '"]');
    if (!el) return;
    el.setAttribute('aria-invalid', 'true');
    if (el.focus) el.focus();
  }

  /** 담당자 저장 — PUT /company/projects/:id/assignee → 목록 다시 읽기 */
  async function submitAssign(form) {
    if (J.busy) return;
    var id = form.getAttribute('data-for') || '';
    var sel = form.querySelector('[name="assignee_id"]');
    var got = assignBodyOf(sel ? sel.value : '', (J.data && J.data.members) || []);
    if (!UUID_RE.test(id) || got.error) {
      J.err = got.error || TEXT.generic;
      render();
      return;
    }
    J.busy = true;
    J.err = '';
    render();
    var r = await call('PUT', '/company/projects/' + id + '/assignee', got.body);
    if (!r.ok) {
      J.busy = false;
      J.err = errText(r);
      render();
      return;
    }
    var list = await fetchList();
    J.busy = false;
    J.assignFor = '';
    J.msg = got.body.assignee_id ? TEXT.assigned : TEXT.unassigned;
    if (list) J.data = list;
    render();
    detailChanged();
  }

  async function submit(form) {
    if (J.busy) return;
    var v = valuesOf(form);
    var got = bodyOf(v);
    if (got.error) {
      J.err = got.error;
      render();
      restore(v);
      focusField(got.field);
      return;
    }
    J.busy = true;
    J.err = '';
    render();
    restore(v);
    var r = await call('POST', '/company/consult-requests', got.body);
    if (!r.ok) {
      J.busy = false;
      J.err = errText(r);
      render();
      restore(v);
      return;
    }
    var list = await fetchList();
    J.busy = false;
    J.open = false;
    J.mode = 'new';
    J.intake = 'phone';
    J.items = [];
    // 상담 줄을 못 적는 서버(DB 0103 전)면 프로젝트만 생겼다
    J.msg = obj(r.body.data).consult_ready === false ? TEXT.created : TEXT.addDone;
    if (list) J.data = list;
    render();
    if (list) changed();
  }

  /** 목록이 바뀌었다 — 마이페이지가 왼쪽 메뉴 줄의 수를 다시 센다 (me.js 가 onChange 에 건다). 그리기에서는 부르지 않는다 (되풀이 방지) */
  function changed() {
    var fn = window.SeganPartnerProjects && window.SeganPartnerProjects.onChange;
    if (typeof fn !== 'function') return;
    try {
      fn();
    } catch {
      // 메뉴를 못 맞춰도 목록은 그대로 둔다
    }
  }

  /**
   * 감추지 않고 다시 읽는다 — 다른 칸이 프로젝트를 만들었을 때 (상담 받기 — segan/partner-consults.js).
   * load 와 달리 칸을 비우지 않아 메뉴 줄이 깜박이지 않는다. 못 읽었으면 지금 것을 둔다 (false)
   */
  async function reload() {
    if (!J.data || !J.base || !J.session) return false;
    var list = await fetchList();
    if (!list) return false;
    J.data = list;
    try {
      render();
    } catch {
      return false;
    }
    changed();
    return true;
  }

  /** 그 프로젝트 줄로 옮기고 초점을 둔다 (받은 상담의 「프로젝트 열기」) — 지금 보기에 그 줄이 없으면 false */
  function focusProject(id) {
    var box = $('partnerProjects');
    if (!box || box.hidden || box.classList.contains('me-off') || !id) return false;
    var row = Array.prototype.filter.call(box.querySelectorAll('[data-project]'), function (el) {
      return el.getAttribute('data-project') === id;
    })[0];
    if (!row) return false;
    row.setAttribute('tabindex', '-1');
    if (typeof row.scrollIntoView === 'function') row.scrollIntoView({ block: 'center' });
    if (typeof row.focus === 'function') row.focus({ preventScroll: true });
    return true;
  }

  function onClick(e) {
    var el = e.target.closest ? e.target.closest('[data-act]') : null;
    if (!el || el.disabled || J.busy) return;
    var nextAct = el.getAttribute('data-act');
    if (nextAct === 'page') {
      if (canPage()) window.SeganProjectSheet.open(el.getAttribute('data-for') || '');
      return;
    }
    if (nextAct === 'view') {
      pickView({ stage: el.getAttribute('data-stage') || '', pick: el.getAttribute('data-pick') || '' });
      return;
    }
    // 목록 줄의 다음 할 일 가운데 「실측 일정 잡기」 · 「보류 — 다시 볼 날」은 한 건 화면의 「관리」 칸을 연다
    var inList = !(J.detail && J.detail.el && J.detail.el.contains(el));
    if (inList && nextAct === 'visit') return openVisit(el.getAttribute('data-for') || '');
    if (inList && nextAct === 'status') return openStatus(el.getAttribute('data-for') || '');
    // 다음 할 일 「작업 배정」 — 한 건 화면의 「작업 배정」 칸을 연다. 못 열면 수주 창 (2026-12-04 4차)
    if (inList && nextAct === 'work') {
      if (!openWork(el.getAttribute('data-for') || '') && el.getAttribute('data-id'))
        nextSheet(el.getAttribute('data-id'));
      return;
    }
    if (nextAct === 'next-sheet' || nextAct === 'next-order' || nextAct === 'next-start')
      return runNext(
        nextAct,
        el.getAttribute('data-id') || '',
        el.getAttribute('data-focus') || '',
        el.getAttribute('data-next') || '',
        el.getAttribute('data-project') || '',
        el.getAttribute('data-total') || ''
      );
    if (nextAct === 'next-visit-done')
      return doVisit(el.getAttribute('data-for') || '', 'PATCH', { status: 'done' }, TEXT.doneVisitDone);
    var act = el.getAttribute('data-act');
    if (act === 'open') {
      J.open = true;
      J.mode = 'new';
      J.intake = 'phone';
      J.items = [];
      J.err = '';
      J.msg = '';
      render();
      var form = formOf();
      var nameEl = form && form.querySelector('[name="name"]');
      if (nameEl && nameEl.focus) nameEl.focus();
    } else if (act === 'add-intake' || act === 'add-item') {
      // 받은 경로는 하나, 품목은 여러 개 — 적던 글은 그대로 두고 다시 그린다
      if (J.busy) return;
      var value = el.getAttribute('data-value') || '';
      var kept = formOf() ? valuesOf(formOf()) : null;
      if (act === 'add-intake') J.intake = value;
      else if (J.items.indexOf(value) >= 0)
        J.items = J.items.filter(function (k) {
          return k !== value;
        });
      else J.items = J.items.concat([value]);
      J.err = '';
      render();
      restore(kept);
      var again = scopeEl().querySelector('[data-act="' + act + '"][data-value="' + value + '"]');
      if (again && again.focus) again.focus();
    } else if (act === 'close') {
      J.open = false;
      J.err = '';
      render();
    } else if (act === 'clink') {
      toggleLink(el.getAttribute('data-for') || '');
    } else if (act === 'clink-make') {
      makeLink();
    } else if (act === 'clink-shut') {
      shutLink();
    } else if (act === 'clink-copy') {
      copyLink();
    } else if (act === 'clink-share') {
      shareLink();
    } else if (act === 'visit') {
      toggleVisit(el.getAttribute('data-for') || '');
    } else if (act === 'visit-done') {
      doVisit(J.visitFor, 'PATCH', { status: 'done' }, TEXT.doneVisitDone);
    } else if (act === 'visit-cancel') {
      doVisit(J.visitFor, 'PATCH', { status: 'cancelled' }, TEXT.doneVisitCancel);
    } else if (act === 'trash') {
      toggleTrash(el.getAttribute('data-for') || '');
    } else if (act === 'trash-keep') {
      closeTrash();
      render();
    } else if (act === 'color') {
      pickColor(el.getAttribute('data-for') || '', Number(el.getAttribute('data-color')));
    } else if (act === 'status') {
      toggleStatus(el.getAttribute('data-for') || '');
    } else if (act === 'status-form') {
      // 보류 · 그만둠 가운데 하나를 고른다 — 같은 단추를 다시 누르면 그 칸을 접는다
      var kind = el.getAttribute('data-kind') || '';
      if (J.statusUi) {
        J.statusUi.form = J.statusUi.form === kind ? '' : kind;
        J.statusUi.err = '';
        render();
        var first = scopeEl().querySelector('form[data-form="status"] input');
        if (first && first.focus) first.focus();
      }
    } else if (act === 'status-resume') {
      doStatus({ status: 'active' }, TEXT.doneResume);
    } else if (act === 'assign') {
      var aid = el.getAttribute('data-for') || '';
      J.assignFor = J.assignFor === aid ? '' : aid; // 펼친 줄의 단추를 다시 누르면 접는다
      closeTrash();
      foldLink();
      J.visitFor = '';
      J.visitUi = null;
      J.open = false;
      J.err = '';
      J.msg = '';
      render();
    } else if (act === 'work' || act === 'work-close') {
      var PW = window.SeganProjectWork;
      if (PW) PW.unmount();
      J.workFor = act === 'work' ? el.getAttribute('data-for') || '' : '';
      closeTrash();
      foldLink();
      J.open = false;
      J.assignFor = '';
      J.err = '';
      J.msg = '';
      render();
    }
  }

  function onChange(e) {
    var el = e.target;
    if (el && el.getAttribute && el.getAttribute('data-pj-elevator') !== null) {
      changeElevator(el);
      return;
    }
    if (!el || el.name !== 'mode' || J.busy) return;
    var form = formOf();
    var v = form ? valuesOf(form) : null;
    J.mode = el.value === 'existing' ? 'existing' : 'new';
    J.err = '';
    render();
    restore(v);
  }

  function onSubmit(e) {
    var form = e.target;
    var kind = form && form.getAttribute('data-form');
    if (kind === 'assign') {
      e.preventDefault();
      submitAssign(form);
      return;
    }
    if (kind === 'visit') {
      e.preventDefault();
      submitVisit(form);
      return;
    }
    if (kind === 'trash') {
      e.preventDefault();
      submitTrash(form);
      return;
    }
    if (kind === 'status') {
      e.preventDefault();
      var get = function (name) {
        var el = form.querySelector('[name="' + name + '"]');
        return el && typeof el.value === 'string' ? el.value.trim() : '';
      };
      // 못 바꿔서 다시 그려도 적던 값이 남게
      if (J.statusUi) J.statusUi.values = { hold_until: get('hold_until'), note: get('note') };
      if (form.getAttribute('data-kind') === 'hold')
        doStatus({ status: 'on_hold', hold_until: get('hold_until') || null, note: get('note') || null }, TEXT.doneHold);
      else doStatus({ status: 'cancelled', note: get('note') || null }, TEXT.doneCancel);
      return;
    }
    if (kind !== 'project') return;
    e.preventDefault();
    submit(form);
  }

  /** 프로젝트 칸 채우기 — me.js 가 업체 칸을 읽은 뒤 부른다. me = GET /partner/me data */
  async function load(sb, session, me) {
    var box = $('partnerProjects');
    if (!box) return;
    box.hidden = true;
    box.innerHTML = '';
    var cfg = window.DADAM_CONFIG || {};
    J.base = (cfg.workflowApi && cfg.workflowApi.url) || '';
    J.sb = sb;
    J.session = session;
    J.me = me;
    J.data = null;
    J.open = false;
    J.assignFor = '';
    J.workFor = '';
    J.statusFor = '';
    J.statusUi = null;
    J.visitFor = '';
    J.visitUi = null;
    closeTrash();
    foldLink();
    if (window.SeganProjectWork) window.SeganProjectWork.unmount();
    J.mode = 'new';
    J.err = '';
    J.msg = '';
    J.busy = false;
    if (!J.base || !session || !canSee(me)) return;
    try {
      var list = await fetchList();
      if (!list) return; // 403 · 404 · 오류 — 칸째 감춘다
      J.data = list;
      if (!box.getAttribute('data-bound')) {
        box.setAttribute('data-bound', '1');
        box.addEventListener('click', onClick);
        box.addEventListener('change', onChange);
        box.addEventListener('submit', onSubmit);
      }
      render(); // 모양이 틀린 응답은 여기서 던진다 → 칸째 감춘다
      showSection();
    } catch {
      box.hidden = true;
      box.innerHTML = '';
    }
  }

  /**
   * 보기 — { stage: '' | 'consult' … 'install', pick: '' | 'stuck' | 'held' | 'unassigned' }.
   * 마이페이지 메뉴(segan/me.js — 화면을 옮길 때) · 목록 위의 보기 고르기 · 대시보드의 단계 줄이 고른다.
   * 같은 보기면 그대로 (칸을 다시 그리면 메뉴가 다시 맞추므로 되풀이하지 않게)
   */
  function setView(v) {
    var pick = v && typeof v.pick === 'string' ? v.pick : '';
    var next = { stage: pick ? '' : (v && v.stage) || '', pick: pick };
    // 「직접 추가」 장일 때만 붙인다 (그 밖에는 보기의 모양이 예전 그대로 — { stage, pick })
    if (!pick && v && v.direct === true) next.direct = true;
    if (next.stage === J.view.stage && next.pick === J.view.pick && (next.direct === true) === (J.view.direct === true)) return;
    J.view = next;
    J.open = false;
    J.err = '';
    if (!detailLive()) J.msg = '';
    if (J.data) render();
  }
  /** 목록 위의 보기 고르기를 눌렀다 — 켜진 것을 다시 누르면 전체로 */
  function pickView(v) {
    var same = (v.stage || '') === J.view.stage && (v.pick || '') === J.view.pick;
    setView(same ? {} : v);
    var box = $('partnerProjects');
    var on = box && box.querySelector('.pj-chip[aria-pressed="true"]');
    if (on && on.focus) on.focus();
  }
  /** 목록으로 옮긴다 — 대시보드의 단계 줄을 눌렀을 때 (segan/company-dashboard.js) */
  function focusList() {
    var box = $('partnerProjects');
    if (!box || box.hidden || box.classList.contains('me-off')) return false;
    if (typeof box.scrollIntoView === 'function') box.scrollIntoView({ block: 'start' });
    return true;
  }

  /** 담당자를 고를 수 있나 — 대표 · 실장이고 서버가 담당자 칸을 받을 때 (인력 관리 › 작업 분배) */
  function canAssign() {
    return !!(J.data && J.data.manage && J.data.assignee);
  }

  window.SeganPartnerProjects = {
    PROJECT_STATUS: PROJECT_STATUS,
    TITLE_MAX: TITLE_MAX,
    NAME_MAX: NAME_MAX,
    PHONE_RE: PHONE_RE,
    state: J,
    canSee: canSee,
    listOf: listOf,
    customersOf: customersOf,
    bodyOf: bodyOf,
    personLabel: personLabel,
    assignBodyOf: assignBodyOf,
    menuStage: menuStage,
    STAGE_LABEL: STAGE_LABEL,
    setView: setView,
    canAssign: canAssign,
    openWork: openWork,
    load: load,
    reload: reload,
    focusProject: focusProject,
    nextOf: nextOf,
    runNext: runNext,
    readProject: readProject,
    itemFlowsOf: itemFlowsOf,
    addItemUrl: addItemUrl,
    readStage: readStage,
    sendPhoto: sendPhoto,
    removePhoto: removePhoto,
    fetchRaw: fetchRaw,
    isStuck: isStuck,
    inView: inView,
    mountDetail: mountDetail,
    unmountDetail: unmountDetail,
    focusList: focusList,
    canStatus: canStatus,
    canTrash: canTrash,
    openStatus: openStatus,
    setStatus: setStatus,
    INTAKES: INTAKES,
    ITEM_LABEL: ITEM_LABEL,
    directCount: directCount,
    setConsultItems: setConsultItems,
    COLOR_COUNT: COLOR_COUNT,
    colorOf: colorOf,
    colorAttr: colorAttr,
    setColor: setColor,
    pickColor: pickColor,
    kstParts: kstParts,
    canVisit: canVisit,
    visitText: visitText,
    openVisit: openVisit,
    setVisit: setVisit,
    canMeasure: canMeasure,
    saveMeasure: saveMeasure,
    onChange: null, // 목록이 바뀌면 부를 것 (me.js 가 건다)
  };
})();
