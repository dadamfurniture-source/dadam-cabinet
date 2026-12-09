/* ============================================================
   segan/me.js — 「마이」 탭 마이페이지 (segan/me.html) — 메뉴(첫 화면) + 하위 화면

   메뉴 (주소에 # 없음 · PC 1100px~ 에서는 왼쪽에 늘 보인다) — 쓸 수 있는 줄만 연다
     내 정보    이름(profiles.name) · 이메일 · 등급(profiles.tier — segan/billing.js PLAN_KO 와 같은 이름,
                업체 직책 「실장」과 다르다) · 남은 크레딧 · 업체 구성원이면 업체 이름 · 내 역할
     오늘 작업  작업자만 — 셸 판정 roles.workMe(GET /work/me) 의 건수 · 다음 작업을 js/mypage-work.js
                (summaryCounts · nextJobText · SUSPENDED_NOTE) 로 적는다, 누르면 작업 화면(work.html)
     메뉴 나무 — B안 (2026-11-10 대표님 승인, 캔버스 「SEGAN 관리 메뉴 — 안 B」). 다담 공장은 Agent 업체처럼, 다담 본사는 따로.
       큰 메뉴 이름을 누르면 그 대시보드(#dash-이름), 옆 ▾ 는 하위 줄만 접고 편다 — 폰 · PC 모두 한 번에 하나
       (처음엔 지금 화면이 든 큰 메뉴, 없으면 처음 보이는 큰 메뉴, 고른 것은 이 탭 동안 sessionStorage).
       보이는 하위 줄이 없으면 큰 메뉴 · 묶음째 감춘다.
       업무 (머리글은 업체 구성원 · 본사 구성원만)
         TODAY WORK    업체 구성원 — 하위 줄 · ▾ 없음. 이름을 누르면 대시보드(#dash-today)에 업무 달력(segan/calendar.js) →
                        새로 생긴 일(할 일 · 소식, segan/inbox.js)이 다 나온다 (칸은 #meDash 안의 #meCalendar · #meInbox).
                        2026-11-21 대표님 — 프로젝트 관리 대시보드에서 옮겼다 · 11-23 「달력을 맨위에」 「하위 메뉴는 없애주고」.
                        두 칸 다 못 읽었으면(고객 · 본사 · 서버 403) 큰 메뉴째 없다 (MENU_PARTS)
         홈            관리자 — 오늘 현황 · 경영 대시보드 조각(이익 · 목표 · 손익 분석 · 현금 · 미수 · 매출 예측은 앱 화면
                        segan/hq-board.html#조각, 고객 흐름 · 공정 · 품질은 PC 화면 admin/management.html?part=)
         프로젝트 관리  책갈피 (2026-12-08 대표님 「프로젝트 메뉴 자체를 책갈피 형식으로」). 메뉴에는 이름 한 줄만 보이고(▾ · 하위 줄 없음),
                        누르면 화면 위 책갈피 막대(#meTabs — segan/bookmarks.js)로 단계를 고른다:
                        전체(#dash-project) · 상담 요청 · 설계 · 견적 · 계약 · 생산 · 설치 · A/S, 막대 끝에 휴지통. 책갈피마다 그 단계의 수.
                        폰 · 태블릿은 화면을 좌우로 끌어 넘긴다 (segan/motion.js pager — 손가락 · 펜만, 끝 장은 고무줄, 기록은 늘리지 않는다).
                        메뉴의 하위 줄(#meSubProject)은 보이지 않지만 그대로 둔다 — 어느 책갈피를 낼지(hidden) · 수(data-me-count)를 정하는 자리다.
                        책갈피 한 장이 화면 여럿을 묶으면 그 장 위에 작은 색 책갈피(#meParts, SUBS · TONE)가 나온다 — 화면마다 색이 다르다:
                        상담 요청 = 상담 #p-consult(팩토리는 「홈페이지 요청」) · 실측 #p-measure(서버가 실측 단계를 쓸 때),
                        견적 · 계약 = 견적 #p-quote · 계약 · 수금 · 고객(수금 · 고객은 업체만), 설계 = #p-design (+ 플래너 단추),
                        생산 = 프로젝트 #p-make · 제작 의뢰(함) #p-requests · 생산 계획 #p-plan (다담 공장) · 외주 발주 #p-outsource · 생산 설정 #p-config,
                        설치 = #p-install, A/S = #p-as,
                        휴지통 = #p-trash (지운 프로젝트 · 설계 30일 · 되살리기 — #trashList, segan/trash.js, 프로젝트 목록을 보는 업체 구성원). 고객은 「상담 · 계약」 · 「제작」 이라 적는다 (data-customer).
                        고객: 상담 = 내 상담 내역, 견적 ~ 설치 = 내 프로젝트를 그 단계로 거름, A/S = 내 A/S 접수
                        업체: 상담 = 배정 상담 · 상담 단계 프로젝트 · 상담 설정 (팩토리 = 다담 공장 · Expert · Agent,
                        Manager 는 상담 단계 프로젝트만), 견적 ~ 설치 = 업체 프로젝트를 그 단계로 거름,
                        제작 = 팩토리는 받은 제작 의뢰도 · Manager 는 제작 의뢰도, A/S = 팩토리 A/S함 · Manager 는 준비 중
                        설치 = 설치 현장 지도 + 표(#siteInstall) 가 프로젝트 위에, A/S = A/S 현장 지도 + 표(#siteAs) 가 A/S함 위에
                        (segan/site-map.js — 카카오맵)
                        생산 계획 = 추천 · 주문별 일정 · 날짜별 부하 · 지시 내역 · 월 손익 (#productionPlan —
                        segan/production-plan.js, 다담 공장 구성원만)
                        외주 발주 = 외주 · 상판 발주 목록 · 입고 처리 · 발주 취소 (#outsourceOrders —
                        segan/outsource-orders.js, 다담 공장 · Expert · Agent 업체 구성원)
                        생산 설정 = 표준시간 · 인력 · 외주 업체 · 상판 · 납기 · 견적 원가 (#productionSettings —
                        segan/production-settings.js, 다담 공장 · 협력업체의 대표 · 실장)
                        단계 = 프로젝트 단계 + 최신 수주 상태 (menuStage — segan/partner-projects.js 와 같다).
                        대시보드(#dash-project) = 진행 현황(#meNumbers — 대표 · 실장, 큰 숫자 · 그래프, segan/company-dashboard.js) + 프로젝트 목록. 단계 칸은 없다 (수는 왼쪽 줄에).
                        다담 본사 구성원은 업체 프로젝트가 없다 — 플래너(셸 판정 roles.planner)를 쓰면 설계 = 플래너 페이지
       관리
         구매 · 재고   팩토리 — 기본 자재 · 철물 (#stock-board · #stock-hardware — segan/stock.js, 다담 공장 · Expert · Agent 구성원.
                        못 읽으면 — DB 적용 전 등 — 「준비 중」 안내) · 자투리 자재 (#stock-scrap — segan/stock-offcuts.js, 같은 사람 · 못 읽으면 「준비 중」),
                        거래처 · 공급처 (#counterparties — segan/counterparties.js, 다담 공장 · Expert · Agent 의 대표 · 실장.
                        그 화면을 못 쓰는 관리자에게는 PC 화면 줄)
         카탈로그      철물 · 부속 카탈로그 (#part-catalog — segan/part-catalog.js, 팩토리 · 본사 구성원 · 읽혔을 때만) ·
                        가전 카탈로그 (#appliances — segan/appliance-list.js, 팩토리 · 본사 구성원 · 관리자) — 2026-11-20 구매 · 재고에서 옮김
         회계          segan/books.js ledgerKind — 장부(full · read)면 한눈에 · 매출 · 매입 · 사진 · 보고서 (+ 업체는 설정),
                        사진만 올리면 영수증 올리기 (업체만). 본사 대표 · 실장은 본사 장부 — 공장 장부는 플랫폼 › 등록 업체 › 다담 공장 › 회계
         인사          Agent 대표 · 실장 · 다담 공장 — 직원(#staff — 업체 칸 안 직원 · 초대, Agent 대표) ·
                        작업 분배(#assign — 진행 중 프로젝트 담당자, 대표 · 실장) · 근무 일정(#schedule — segan/work-shifts.js) ·
                        작업자(#workers — 팩토리의 작업자 연결 · 초대, segan/company-workers.js. 못 읽으면 — DB 적용 전 등 — 「준비 중」.
                        다담 공장은 #workers-hq = 그 칸 + 공장 배정 · 작업자 링크 · 실측 보정, segan/production-workers.js),
                        관리자 — 작업자 · 작업 배정 · 작업 지시 보고
         기준정보      관리자 — 학습 데이터셋 (PC 관리자 화면),
                        참고 이미지(#ref-images — 사이트 관리자, segan/theme-images-view.js — 보기 · 찾기만, 확정 · 수정은 PC 화면),
                        시공사례(#gallery-list — 사이트 관리자, segan/gallery-view.js — 보기 · 찾기만, 올리기 · 지우기는 PC 화면),
                        가전 모델(#appliances — 사이트 관리자, segan/appliance-list.js — 보기 · 찾기만, 고치기는 PC 화면)
         플랫폼        등록 업체(#companies — 본사 대표 · 실장, segan/hq-companies.js — 업체마다 프로젝트 · 회계 · 인력),
                        설계 · 학습 점검(#hq-design-check — 본사 대표 · 실장, segan/hq-design-check.js — 플래너 설계가 학습 자료로 모이는 길 · 검토),
                        팩토리 평가(#partner-eval — 사이트 관리자, segan/partner-eval.js — 못 읽으면 PC 화면 줄),
                        완료 보고(#done-reports — 사이트 관리자, segan/done-reports.js — 못 읽으면 PC 화면 줄),
                        A/S 현황(#as-status — 사이트 관리자, segan/as-status.js — 못 읽으면 PC 화면 줄),
                        관리자 — 팩토리 신청 · 평가 · 상담 배정 · 제작 의뢰 추천 · 완료 보고 · A/S 현황 · 거래처 · 공급처 성적 ·
                        회원 · 관리자 계정 · 활동 로그 (앱 관리 admin.html#… 또는 PC 관리자 화면)
       내 계정 (누구나) — 내 연출컷 · 좋아요 #likes · AI 상담 기록 #consult-notes(segan/consult-notes.js) · 크레딧 · 구독(billing.html) · 내 팩토리 #partner(업체가 없으면
         「팩토리로 시작하기」, 다담 공장 · 본사 구성원은 없다) · 내 활동 · 알림 #notify · 설정
       맨 아래 로그아웃
   대시보드 (#dash-이름 — 칸 #meDash) — 그 큰 메뉴의 보이는 하위 줄마다 칸 하나 (누르면 그 줄과 같다).
     프로젝트 관리는 칸마다 그 단계 프로젝트 수 · A/S 는 처리 중(접수 · 받음) 수 — 이미 읽은 목록으로 센다 (새로 묻지 않는다).
     아래에 그 메뉴의 칸을 더 붙인다: 프로젝트 관리 = 프로젝트 목록(모든 단계), 회계 = 회계 요약(segan/books.js, 대표 · 실장)
   하위 화면 (SCREENS — 주소 #이름)
     폰 · 태블릿은 하나만 (메뉴를 감추고 위에 「‹ 마이페이지」 · 그 화면 이름), PC 는 오른쪽 칸 —
     # 가 없으면 처음 보이는 큰 메뉴의 대시보드. 다른 페이지(연출컷 · 구독 · 설정 · 활동 · 회계 · 작업 · 관리 · 플래너)는
     그대로 페이지 이동 (플래너 · PC 관리자 화면은 PC 브라우저에서만 새 탭 — SeganShell.desktopTab).
     알림 · 결제가 여는 옛 주소(me.html#partner · #partner-consults · #as · #production-requests · #factory-requests ·
     #partner-projects · #consults · #projects-mine · #as-mine · ?failed=1)는 그대로 그 화면이다 (메뉴 · 구역은 ALIAS 의 화면을 밝힌다).
     폰 · 태블릿은 화면이 바뀔 때 들어온 쪽으로 — 하위 화면은 오른쪽에서, 메뉴는 왼쪽에서 들어온다
     (segan/motion.js 를 실었을 때만 · 동작 줄이기면 흐려지기만, CLAUDE.md 「SEGAN 모션 규칙」).
     메뉴에서 누르면 기록을 하나 넣는다(pushState — 뒤로 가기가 메뉴로 돌아온다). 「‹ 마이페이지」 는 메뉴에서 왔으면
     뒤로, 알림 · 새로 고침으로 바로 왔으면 그 기록을 메뉴로 바꾼다(replaceState). 칸마다 「읽은 뒤에만 보인다」(hidden)는
     각 모듈이 정한다 — 메뉴 줄은 그 칸이 보일 때만 열고, 못 여는 화면으로 오면 「볼 수 있는 내용이 없습니다」.

   업체 칸은 segan/partner.js 가 그린다 (여기서 로그인 뒤 SeganPartner.load 를 부른다). 업체 › 상담 · 상담 설정은
   segan/partner-consults.js, 업체 › 회계는 segan/books.js, 업체 › 제작 의뢰 · 제작 의뢰함은
   segan/production-requests.js · factory-requests.js, 알림 칸은 segan/push.js 가 그린다 (업체 칸을 읽은 뒤
   SeganPartnerConsults.load · SeganBooks.load · SeganProduction.load · SeganFactoryRequests.load · SeganPush.load 에
   그 /partner/me 를 넘긴다). 로그아웃 · 사업자 정보는
   segan/shell.js. 여기서는 다섯을 채운다:
     내 프로젝트 workflow-api GET /me/projects (본인 토큰). 단계 6칸 · 끝난 상태 · 계약 금액 ·
                다음 결제(안 낸 것 중 낼 날이 가장 이른 것 — 워커 payments.js 와 같은 due_on 오름차순 ·
                빈 날 뒤) · 설치일. 수금 단계 이름은 erp.html PAY_STAGE_LABELS · 워커 payments.js 와 같다.
                다음 결제 줄 아래 결제 칸 — 결제 버튼 · 가상계좌 입금 안내 · 확인 중 (segan/pay.js, 다담 공장 수주만)
                못 읽으면(오류 · 404 · 주소 없음) 칸째 감춘다 — 가짜 값을 그리지 않는다
                시공 완료 줄 아래 「A/S 신청」 · 「A/S 접수」 칸 · 팩토리 A/S함은 segan/as-requests.js
                설치 날 칸 · 설치 완료 보고(가장 새 것 — 날짜 · 메모 · 사진)는 segan/customer-install.js
     좋아요    시공사례에서 ♡ 한 사진 — RPC collection_my_likes (DB 0049 — 본인 것만, 좋아한 때 liked_at 최신순).
                30장씩, 다음 쪽은 마지막 liked_at 을 p_before 로. 화면(#likes)을 처음 열 때 읽는다.
                타일 · 사진 보기 · ♡ 는 시공사례와 같다 (segan/collection-view.js SeganPostView) — ♡ 를 풀고 닫으면 뺀다
     상담 내역  consultations (본인 — RLS 「Users can view own consultations」), 최신순.
                상태 이름은 admin/consultations.html STATUS_LABELS 와 같다
     크레딧    RPC my_credit_wallet (업체 구성원이면 업체 통장, 아니면 내 통장) + credit_costs 로 「생성 N회」
                — segan/make.js 의 loadWallet 을 한 번 불러 업체 칸과 함께 쓴다
     구독      billing.html 과 같은 payments-api GET /subscription, 등급 · 이름은 profiles.
                상태 이름은 billing.html STATUS_KO 와 같다. 바꾸기는 앱 안 구독 관리(segan/billing.html)에서.
                업체 실장 · 직원은 구독 칸 없이 company 만 온다 — 「팩토리 구독은 대표가 관리합니다」
   ============================================================ */
/* global window, document, fetch, location, history, MutationObserver, sessionStorage, setTimeout, clearTimeout */
(function () {
  'use strict';

  var CONSULT_STATUS = { pending: '대기', confirmed: '확정', completed: '완료', cancelled: '취소' }; // admin/consultations.html
  var SUB_STATUS = {
    active: '이용 중',
    trialing: '첫 달 무료 이용 중', // segan/billing.js STATUS_KO 와 같다
    cancelled: '해지 예약됨',
    past_due: '결제 실패 · 재시도 중',
    expired: '종료됨',
  }; // billing.html
  // 등급 이름 — segan/billing.js PLAN_KO · segan/plans.html 과 같다 (profiles.tier, DB 0047)
  var TIER_NAME = { standard: 'Standard', manager: 'Manager', expert: 'Expert', agent: 'Agent' };
  var LIMIT = 20;
  var LIKE_PAGE = 30; // 좋아요 한 쪽 (collection_my_likes p_limit)
  var LIKE_RETURN = 'segan/me.html#likes'; // 좋아요 화면 로그인 뒤 돌아올 곳

  // 내 프로젝트 — GET /me/projects 의 stage 순서 그대로 (상담 → 시공 완료)
  var PROJECT_STAGES = [
    ['consult', '상담'],
    ['render', '연출컷'],
    ['design', '설계'],
    ['quote', '견적'],
    ['order', '수주'],
    ['installed', '시공 완료'],
  ];
  var PROJECT_STATUS = { on_hold: '보류', closed: '끝남', cancelled: '취소', handed_over: '넘김' }; // active 는 적지 않는다
  var PAY_STAGE = { deposit: '계약금', interim: '중도금', balance: '잔금', other: '기타' }; // erp.html · 워커 payments.js

  // 프로젝트 관리 하위 메뉴 단계 (고객 · 업체 같은 이름) — 프로젝트 단계(워커 projects.js PROJECT_STAGES)와 최신 수주 상태로 나눈다.
  // segan/partner-projects.js menuStage 와 같다
  var MENU_STAGES = [
    ['consult', '상담'],
    ['design', '설계'],
    ['quote', '견적'],
    ['contract', '계약'],
    ['make', '제작'],
    ['install', '설치'],
    ['as', 'A/S'],
  ];

  /** 프로젝트 → 하위 메뉴 단계: 연출컷 · 설계 = 설계, 수주는 상태로 계약(접수) · 제작(생산 중) · 설치(설치 중 · 완료) */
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

  var $ = function (id) {
    return document.getElementById(id);
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function day(iso) {
    // 날짜만 온 값(due_on 'YYYY-MM-DD')은 그대로 읽는다 — Date 로 바꾸면 시간대에 따라 하루 밀린다
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso == null ? '' : iso));
    if (m) return m[1] + '.' + m[2] + '.' + m[3];
    var d = new Date(iso);
    if (isNaN(d)) return '';
    return (
      d.getFullYear() +
      '.' +
      String(d.getMonth() + 1).padStart(2, '0') +
      '.' +
      String(d.getDate()).padStart(2, '0')
    );
  }

  function won(n) {
    return Number(n || 0).toLocaleString('ko-KR') + '원';
  }

  /** billing.html statusLabel 과 같다 — 해지 후 ended_at 이 찍혔으면 「종료됨」 */
  function subLabel(sub) {
    if (sub.status === 'cancelled' && sub.ended_at) return '종료됨';
    return SUB_STATUS[sub.status] || sub.status || '';
  }

  // ── 내 프로젝트 ────────────────────────────────────────
  /** 다음 결제 — 안 낸 것(paid_on 없음) 중 낼 날이 가장 이른 것. 날이 없는 것은 뒤, 같으면 받은 순서 */
  function nextPayment(payments) {
    var best = null;
    (Array.isArray(payments) ? payments : []).forEach(function (x) {
      if (!x || x.paid_on) return;
      if (!best) best = x;
      else if (x.due_on && (!best.due_on || String(x.due_on) < String(best.due_on))) best = x;
    });
    return best;
  }

  /**
   * 고객 단계 띠 — 서버 steps[{ key, label, done, current }] (상담 · 실측 · 설계 · 확인서 · 계약 · 제작 · 설치 · 완료,
   * 2026-12-07 대표님 5차 리허설 D3). 서버가 아직 안 주면 예전 6칸(stage)
   */
  function customerStepsHtml(steps) {
    var ok = steps.filter(function (x) {
      return x && typeof x.key === 'string' && typeof x.label === 'string' && x.label;
    });
    if (!ok.length) return '';
    return (
      '<ol class="me-steps me-steps--8" aria-label="진행 단계">' +
      ok
        .map(function (x) {
          return (
            '<li class="me-step' +
            (x.done === true ? ' me-step--done' : '') +
            '"' +
            (x.current === true ? ' aria-current="step"' : '') +
            '>' +
            esc(x.label) +
            '</li>'
          );
        })
        .join('') +
      '</ol>'
    );
  }

  /** 단계 6칸 — 지금 단계까지 막대를 채운다 (만들기 탭 단계 막대와 같은 모양) */
  function stepsHtml(stage, steps) {
    var fresh = Array.isArray(steps) ? customerStepsHtml(steps) : '';
    if (fresh) return fresh;
    var at = -1;
    PROJECT_STAGES.forEach(function (s, i) {
      if (s[0] === stage) at = i;
    });
    return (
      '<ol class="me-steps" aria-label="진행 단계">' +
      PROJECT_STAGES.map(function (s, i) {
        return (
          '<li class="me-step' +
          (i <= at ? ' me-step--done' : '') +
          '"' +
          (i === at ? ' aria-current="step"' : '') +
          '>' +
          esc(s[1]) +
          '</li>'
        );
      }).join('') +
      '</ol>'
    );
  }

  function factHtml(label, value) {
    return '<div><dt>' + esc(label) + '</dt><dd>' + esc(value) + '</dd></div>';
  }

  /** 프로젝트 한 줄 — 제목 · 회사 · 상태(active 아니면) · 단계 · 계약 금액 · 다음 결제 · 설치일 */
  function projectHtml(p) {
    var facts = [];
    var order = p.order || null;
    if (order && order.contract_amount != null) {
      facts.push(factHtml('계약 금액', won(order.contract_amount)));
    }
    var pay = nextPayment(p.payments);
    if (pay) {
      var t = PAY_STAGE[pay.stage] || pay.stage || '';
      if (pay.amount != null) t += (t ? ' ' : '') + won(pay.amount);
      if (pay.due_on) t += (t ? ' · ' : '') + day(pay.due_on);
      facts.push(factHtml('다음 결제', t));
    }
    if (p.install_at) facts.push(factHtml('설치일', day(p.install_at)));
    var payBox = pay && window.SeganPay ? window.SeganPay.boxHtml(pay) : '';
    var status = p.status && p.status !== 'active' ? PROJECT_STATUS[p.status] || p.status : '';
    return (
      '<li class="me-project"><span class="me-p-head"><span class="me-c-main"><b>' +
      esc(p.title || '프로젝트') +
      '</b>' +
      (p.company_name ? '<small>' + esc(p.company_name) + '</small>' : '') +
      '</span>' +
      (status ? '<span class="me-badge">' + esc(status) + '</span>' : '') +
      '</span>' +
      stepsHtml(p.stage, p.steps) +
      (facts.length ? '<dl class="me-facts">' + facts.join('') + '</dl>' : '') +
      payBox +
      (window.SeganConfirm ? window.SeganConfirm.slotHtml(p) : '') +
      (window.SeganInstall ? window.SeganInstall.slotHtml(p) : '') +
      (window.SeganInstall && window.SeganInstall.reportHtml
        ? window.SeganInstall.reportHtml(p)
        : '') +
      (window.SeganAs ? window.SeganAs.slotHtml(p) : '') +
      '</li>'
    );
  }

  var payBound = false;
  /** 다음 결제 줄의 결제 버튼 (segan/pay.js) — 막히면 칸 아래 글로. 입금 기다림 · 이미 받음(409)이면 칸을 다시 받는다 */
  function bindPay(session) {
    var list = $('meProjects');
    if (!list || payBound || !window.SeganPay) return;
    payBound = true;
    list.addEventListener('click', async function (e) {
      var b = e.target && e.target.closest ? e.target.closest('button[data-pay-id]') : null;
      if (!b) return;
      var err = $('mePayError');
      if (err) err.hidden = true;
      b.disabled = true;
      var r = await window.SeganPay.start(
        session,
        b.getAttribute('data-pay-id'),
        b.getAttribute('data-pay-method')
      );
      b.disabled = false;
      if (r.ok) return;
      if (err) {
        err.textContent = r.message;
        err.hidden = false;
      }
      if (r.reload) loadProjects(session);
    });
  }

  async function loadProjects(session) {
    var section = $('meProjectSection');
    if (!section) return;
    section.hidden = true;
    var cfg = window.DADAM_CONFIG || {};
    var base = (cfg.workflowApi && cfg.workflowApi.url) || '';
    if (!base) return;
    try {
      var res = await fetch(base + '/me/projects', {
        headers: { Authorization: 'Bearer ' + session.access_token },
        cache: 'no-store',
      });
      if (!res.ok) return; // 404(아직 없는 주소) · 오류 — 칸째 감춘다
      var body = await res.json();
      if (!body || body.success !== true || !Array.isArray(body.data)) return;
      var rows = body.data;
      H.projects = rows;
      H.projectStage = null;
      renderMyProjects(''); // 모양이 틀린 행은 던진다 → 칸째 감춘다
      section.hidden = false;
      bindPay(session);
    } catch {
      H.projects = null;
      section.hidden = true;
    }
  }

  /** 내 프로젝트를 하위 메뉴 단계로 거른다 ('' = 모두 — 옛 주소 #projects-mine). title = 칸 머리글 */
  function renderMyProjects(stage, title) {
    var list = $('meProjects');
    if (!list || !Array.isArray(H.projects) || H.projectStage === stage) return;
    H.projectStage = stage;
    var rows = H.projects.filter(function (p) {
      return !stage || menuStage(p.stage, p.order && p.order.status) === stage;
    });
    list.innerHTML = rows.map(projectHtml).join('');
    var empty = $('meProjectEmpty');
    empty.textContent = stage ? TEXT.stageEmpty : TEXT.projectEmpty;
    empty.hidden = rows.length > 0;
    var h = $('meProjectTitle');
    if (h) h.textContent = title || '내 프로젝트';
  }

  // ── 상담 내역 ──────────────────────────────────────────
  async function loadConsults(sb, session) {
    var list = $('meConsults');
    try {
      var res = await sb
        .from('consultations')
        .select('id, title, status, created_at')
        .eq('user_id', session.user.id)
        .order('created_at', { ascending: false })
        .limit(LIMIT);
      if (res.error) throw res.error;
      var rows = res.data || [];
      list.innerHTML = rows
        .map(function (c) {
          return (
            '<li><span class="sg-row me-consult"><span class="me-c-main"><b>' +
            esc(c.title || '상담') +
            '</b><small>' +
            esc(day(c.created_at)) +
            '</small></span><span class="me-badge me-badge--' +
            esc(c.status || 'pending') +
            '">' +
            esc(CONSULT_STATUS[c.status] || c.status || '대기') +
            '</span></span></li>'
          );
        })
        .join('');
      $('meConsultEmpty').hidden = rows.length > 0;
    } catch {
      list.innerHTML = '';
      $('meConsultEmpty').hidden = false;
      $('meConsultEmpty').textContent = '상담 내역을 불러오지 못했습니다.';
    }
  }

  // ── 크레딧 · 구독 ──────────────────────────────────────
  async function loadPlan(sb, session, wallet) {
    var tier = 'standard';
    try {
      var p = await sb
        .from('profiles')
        .select('tier, name')
        .eq('id', session.user.id)
        .maybeSingle();
      if (p && p.data && p.data.tier) tier = p.data.tier;
      var name = p && p.data && typeof p.data.name === 'string' ? p.data.name.trim() : '';
      $('meName').textContent = name;
      $('meName').hidden = !name;
    } catch {
      /* 등급을 못 읽으면 standard 로 적는다 (billing.html 과 같다) */
    }
    $('meTier').textContent = TIER_NAME[tier] || String(tier).toUpperCase();

    try {
      var w = await wallet;
      var left = w && w.balance != null ? Number(w.balance) : null;
      var cc = await sb
        .from('credit_costs')
        .select('credits')
        .eq('action', 'generate')
        .maybeSingle();
      var cost = cc && cc.data ? cc.data.credits : null;
      $('meCredits').textContent =
        left == null
          ? '-'
          : left.toLocaleString('ko-KR') +
            ' 크레딧' +
            (cost > 0 ? ' · 생성 ' + Math.floor(left / cost) + '회' : '');
    } catch {
      $('meCredits').textContent = '-';
    }

    var cfg = window.DADAM_CONFIG || {};
    var api = (cfg.paymentsApi && cfg.paymentsApi.url) || '';
    try {
      if (!api) throw new Error('no api');
      var res = await fetch(api + '/subscription', {
        headers: { Authorization: 'Bearer ' + session.access_token },
      });
      var body = await res.json();
      var sub = body && body.data ? body.data : null;
      if (!sub && body && body.company) {
        $('meSub').textContent = '팩토리 구독은 대표가 관리합니다';
      } else if (!sub || sub.plan === 'free') {
        $('meSub').textContent = '없음';
      } else {
        var t = subLabel(sub);
        if (sub.status === 'active' && sub.next_charge_at)
          t += ' · 다음 결제 ' + day(sub.next_charge_at);
        else if (sub.amount_krw) t += ' · 월 ' + won(sub.amount_krw);
        $('meSub').textContent = t;
      }
    } catch {
      $('meSub').textContent = '불러오지 못했습니다';
    }
  }

  // ── 좋아요 (#likes) ─────────────────────────────────────
  // posts = 그린 차례 (♡ 를 풀고 닫은 것은 null — 타일 차례 번호를 그대로 둔다), before = 다음 쪽 기준 liked_at
  var LK = { posts: [], before: null, done: false, loading: false, started: false, failed: false };

  function likeUser() {
    return (H.session && H.session.user && H.session.user.id) || '';
  }

  function paintLikes() {
    var left = LK.posts.filter(Boolean).length;
    $('meLikeEmpty').hidden = LK.loading || LK.failed || !LK.done || left > 0;
    $('meLikeState').textContent = LK.loading ? TEXT.likesLoading : LK.failed ? TEXT.likesFail : '';
    var more = $('meLikeMore');
    more.hidden = LK.loading || (LK.done && !LK.failed);
    more.textContent = LK.failed ? TEXT.likesRetry : TEXT.likesMore;
  }

  /** 다음 쪽 — collection_my_likes(p_limit, p_before). 못 읽으면 「다시 불러오기」 */
  async function loadLikes() {
    var PV = window.SeganPostView;
    if (!H.sb || !PV || !$('meLikes') || LK.loading || (LK.done && !LK.failed)) return;
    LK.started = true;
    LK.loading = true;
    LK.failed = false;
    paintLikes();
    var args = { p_limit: LIKE_PAGE };
    if (LK.before) args.p_before = LK.before;
    var rows = null;
    try {
      var res = await H.sb.rpc('collection_my_likes', args);
      if (res && !res.error && Array.isArray(res.data)) rows = res.data;
    } catch {
      rows = null;
    }
    LK.loading = false;
    if (!rows) {
      LK.failed = true;
      paintLikes();
      return;
    }
    var last = rows.length ? rows[rows.length - 1].liked_at : null;
    if (last) LK.before = last;
    // 한 쪽이 덜 찼거나 · 다음 쪽 기준이 없으면 끝
    LK.done = rows.length < LIKE_PAGE || !last;
    var from = LK.posts.length;
    rows.forEach(function (r) {
      if (r && r.post_id && r.image_url) LK.posts.push(PV.fromLike(r));
    });
    var html = '';
    for (var i = from; i < LK.posts.length; i++)
      html += PV.tileHTML(LK.posts[i], i, { liked: true });
    $('meLikes').insertAdjacentHTML('beforeend', html);
    paintLikes();
  }

  /**
   * 사진을 누르면 사진 보기(색상 · 업체 정보 — 그 안의 사진을 누르면 사진만 전체 화면) ·
   * 칸의 ♡ 를 누르면 바로 좋아요를 풀고 넣는다.
   * 사진 보기에서 ♡ 를 풀고 닫으면 목록에서 뺀다. 칸의 ♡ 로 푼 것은 다시 누를 수 있게 그 자리에 둔다
   */
  function onLikesClick(e) {
    var PV = window.SeganPostView;
    var t = e.target && e.target.closest ? e.target : null;
    if (!t || !PV) return;
    var heart = t.closest('[data-like]');
    var b = heart ? null : t.closest('[data-open]');
    if (!heart && !b) return;
    var i = Number((heart || b).getAttribute(heart ? 'data-like' : 'data-open'));
    var p = LK.posts[i];
    if (!p) return;
    var cell = (heart || b).closest('.cl-cell');
    var o = {
      sb: H.sb,
      userId: likeUser(),
      // 지금 칸의 ♡ 그대로 — 칸에서 풀었으면 사진 보기도 빈 ♡ 로 열린다
      liked: function () {
        var h = cell ? cell.querySelector('[data-like]') : null;
        return h ? h.getAttribute('aria-pressed') === 'true' : true;
      },
      loginHref: '../login.html?redirect=' + encodeURIComponent(LIKE_RETURN),
      img: b ? b.querySelector('img') : null,
      onLike: function (post, on) {
        var h = cell ? cell.querySelector('[data-like]') : null;
        if (h) h.setAttribute('aria-pressed', on ? 'true' : 'false');
      },
      onFail: function () {
        $('meLikeState').textContent = PV.TEXT.likeFail;
      },
      onClose: function (why, liked) {
        if (liked) return;
        LK.posts[i] = null;
        if (cell && cell.parentNode) cell.parentNode.removeChild(cell);
        paintLikes();
      },
    };
    if (heart) PV.likeTile(heart, p, o);
    else PV.open(p, o);
  }

  function bindLikes() {
    var grid = $('meLikes');
    if (!grid || grid.getAttribute('data-bound')) return;
    grid.setAttribute('data-bound', '1');
    grid.addEventListener('click', onLikesClick);
    if (window.SeganPostView) window.SeganPostView.guardImages(grid);
    var more = $('meLikeMore');
    if (more) more.addEventListener('click', loadLikes);
  }

  // ── 메뉴 · 하위 화면 ─────────────────────────────────────
  // section = 그 화면의 칸 · parts = 업체 칸(#partner) 안에서 보일 부분(그중 하나가 보여야 연다) ·
  // filled = 이 칸이 비어 있지 않아야 연다 (공장 구성원은 업체 내용 없이 상담 · 프로젝트 · A/S함만 온다) ·
  // needs = 이 칸 안에 이것이 있어야 연다 · label = 업체 칸 이름을 그 화면 제목으로 (모듈이 그리는 h3) ·
  // stage = 프로젝트를 이 단계로 거른다 ('' = 모두) · view = 업체 칸의 data-me-view (직원 화면은 업체 내용 안 직원만) ·
  // soon = 준비 중 안내 (칸 없이) · empty = 칸이 없을 때 「볼 수 있는 내용이 없습니다」 대신 · pick = 보는 사람마다 고른다

  // 하위 줄 없는 큰 메뉴 — 대시보드에 바로 보이는 칸들 (그 모듈이 하나라도 열었을 때만 메뉴가 보인다).
  //   TODAY WORK = 업무 달력 → 새로 생긴 일 (2026-11-23 대표님 「하위 메뉴는 없애주고 TODAY WORK 메뉴 누르면 다 나오게」)
  var MENU_PARTS = { today: ['meCalendar', 'meInbox'] };

  var SCREENS = {
    // 대시보드 — 큰 메뉴 이름을 누르면 (dash = 그 큰 메뉴 data-menu)
    'dash-today': { title: 'TODAY WORK', dash: 'today', section: 'meDash' }, // 업무 달력 · 새로 생긴 일 (2026-11-21 · 11-23)
    'dash-home': { title: '홈', dash: 'home', section: 'meDash' },
    'dash-project': {
      title: '프로젝트 관리',
      dash: 'project',
      section: 'meDash',
      pick: projectDash,
    },
    'dash-stock': { title: '구매 · 재고', dash: 'stock', section: 'meDash' },
    'dash-catalog': { title: '카탈로그', dash: 'catalog', section: 'meDash' }, // 철물 · 부속 · 가전 카탈로그 (2026-11-20)
    'dash-ledger': {
      title: '회계',
      dash: 'ledger',
      section: 'meDash',
      extra: { section: 'partner', parts: ['meBooks'] },
    },
    'dash-people': { title: '인사', dash: 'people', section: 'meDash' },
    'dash-master': { title: '기준정보', dash: 'master', section: 'meDash' },
    'dash-platform': { title: '플랫폼', dash: 'platform', section: 'meDash' },
    'dash-basic': { title: '내 계정', dash: 'basic', section: 'meDash' },
    // 프로젝트 관리 — 고객은 내 것, 업체 구성원은 업체 것 (pick)
    'p-consult': { title: '상담', pick: stageScreen('consult') },
    // 실측 — 상담 다음 · 설계 앞 (2026-11-21 대표님 「실측 일정을 잡아야 하고 설계 전에 이루어져야 함」, DB 0079)
    // 직접 추가 — 전화 · 방문 · 소개로 받은 상담을 팩토리가 적는다 (2026-12-08 대표님, segan/partner-projects.js 「상담 요청 추가」)
    'p-direct': { title: '직접 추가', pick: directScreen },
    'p-measure': { title: '실측', pick: stageScreen('measure') },
    'p-design': { title: '설계', pick: stageScreen('design') },
    'p-quote': { title: '견적', pick: stageScreen('quote') },
    'p-contract': { title: '계약', pick: stageScreen('contract') },
    'p-make': { title: '제작', pick: stageScreen('make') },
    // 생산 › 제작 의뢰 — 팩토리 = 받은 제작 의뢰함, 영업 사원 업체 = 내가 낸 제작 의뢰 (2026-12-08 책갈피 — 생산 장의 작은 책갈피)
    'p-requests': { title: '제작 의뢰', pick: requestsScreen },
    'p-install': { title: '설치', pick: stageScreen('install') },
    'p-as': { title: 'A/S', pick: stageScreen('as') },
    // 생산 › 생산 계획 (다담 공장) — 추천 · 일정 · 부하 · 지시 · 월 손익 (segan/production-plan.js)
    'p-plan': {
      title: '생산 계획',
      section: 'partner',
      parts: ['productionPlan'],
      label: 'productionPlanTitle',
    },
    // 생산 › 외주 발주 (다담 공장 · Expert · Agent) — 외주 · 상판 발주 입고 · 취소 (segan/outsource-orders.js)
    'p-outsource': {
      title: '외주 발주',
      section: 'partner',
      parts: ['outsourceOrders'],
      label: 'outsourceOrdersTitle',
    },
    // 프로젝트 관리 › 휴지통 (프로젝트 목록을 보는 업체 구성원) — 지운 프로젝트 · 설계 30일 · 되살리기 (segan/trash.js)
    'p-trash': {
      title: '휴지통',
      section: 'partner',
      parts: ['trashList'],
      label: 'trashListTitle',
    },
    // 생산 › 생산 설정 (다담 공장 · 협력업체 대표 · 실장) — 표준시간 · 인력 · 견적 원가 (segan/production-settings.js)
    'p-config': {
      title: '생산 설정',
      section: 'partner',
      parts: ['productionSettings'],
      label: 'productionSettingsTitle',
    },
    // 견적 · 계약 › 수금 (업체) — 수금 표 (segan/orders.js)
    'p-collect': { title: '수금', pick: collectScreen },
    // 견적 · 계약 › 고객 (업체) — 고객 목록 · 이름 · 전화 고치기 (segan/customers.js)
    'p-customers': { title: '고객', pick: customersScreen },
    // 구매 · 재고 (Expert 이상 · 공장) — 기본 자재 · 철물은 segan/stock.js 가 읽었을 때 그 화면, 아니면 준비 중
    'stock-board': {
      title: '기본 자재',
      pick: function () {
        return stockScreen('stock-board', 'stockBoard', 'stockBoardTitle');
      },
      soon0: '재고 관리는 준비 중입니다. 보드 · 판재 재고를 여기서 관리하게 됩니다.',
    },
    'stock-scrap': {
      title: '자투리 자재',
      pick: function () {
        return stockScreen('stock-scrap', 'stockOffcuts', 'stockOffcutsTitle');
      },
      soon0: '재고 관리는 준비 중입니다. 남은 조각 크기를 모아 다시 쓰게 됩니다.',
    },
    'stock-hardware': {
      title: '철물',
      pick: function () {
        return stockScreen('stock-hardware', 'stockHardware', 'stockHardwareTitle');
      },
      soon0: '재고 관리는 준비 중입니다. 경첩 · 서랍 레일 · 리프트업 철물 수량을 관리하게 됩니다.',
    },
    // 구매 · 재고 › 작업 자재 — 수주별 자재 상태 · 출고 · 자투리 후보 · 짝표 (segan/stock-needs.js)
    'stock-needs': {
      title: '작업 자재',
      section: 'partner',
      parts: ['stockNeeds'],
      label: 'stockNeedsTitle',
    },
    // 카탈로그 › 철물 · 부속 카탈로그 — 공급 회사별 상품 · 참고가 · 매입가 · 사진 (segan/part-catalog.js)
    'part-catalog': {
      title: '철물 · 부속 카탈로그',
      section: 'partner',
      parts: ['partCatalog'],
      label: 'partCatalogTitle',
    },
    // 구매 · 재고 › 발주 — 철물 · 판재 구매 발주 · 입고 · 발주서 인쇄 (segan/stock-orders.js)
    'stock-orders': {
      title: '발주',
      section: 'partner',
      parts: ['stockOrders'],
      label: 'stockOrdersTitle',
    },
    // 구매 · 재고 › 입출고 — 판재 · 철물이 들어오고 나간 기록, 읽기만 (segan/stock-moves.js)
    'stock-moves': {
      title: '입출고',
      section: 'partner',
      parts: ['stockMoves'],
      label: 'stockMovesTitle',
    },
    // 구매 · 재고 › 거래처 · 공급처 — 넣기 · 고치기 · 숨기기 (segan/counterparties.js)
    counterparties: {
      title: '거래처 · 공급처',
      section: 'partner',
      parts: ['counterparties'],
      label: 'counterpartiesTitle',
    },
    // 인사 (Agent · 공장)
    staff: {
      title: '직원',
      section: 'partner',
      parts: ['mePartner'],
      needs: '#mePartner .me-pt-staff',
      view: 'staff',
    },
    // 옛 주소 #assign (인사 › 작업 분배 — 2026-11-23 대표님 「뺌」: 담당자는 프로젝트 한 건 화면에서, 목록의 「담당자 없음」으로 고른다)
    assign: {
      title: '프로젝트',
      section: 'partner',
      parts: ['partnerProjects'],
      label: 'partnerProjectsTitle',
      stage: '',
    },
    // 인사 › 근무 일정 — segan/work-shifts.js 가 읽었으면 그 화면(쉬는 날 주간 표), 아니면 준비 중
    schedule: {
      title: '근무 일정',
      pick: function () {
        return stockScreen('schedule', 'workShifts', 'workShiftsTitle');
      },
      soon0: '근무 일정은 준비 중입니다. 직원 · 작업자의 근무와 쉬는 날을 한 표로 보게 됩니다.',
    },
    // 인사 › 작업자 — segan/company-workers.js 가 읽었으면 그 화면(작업자 연결 · 초대), 아니면 준비 중
    workers: {
      title: '작업자',
      pick: function () {
        return stockScreen('workers', 'companyWorkers', 'companyWorkersTitle');
      },
      soon0: '작업자는 준비 중입니다. 설치 · A/S 외부 작업자를 모으고 배정하게 됩니다.',
    },
    // 인사 › 작업자 (다담 공장) — 작업자 연결 · 초대 (segan/company-workers.js) +
    //   공장 배정 · 작업자 링크 · 실측 보정 (segan/production-workers.js). 읽힌 칸만 보인다
    'workers-hq': {
      title: '작업자',
      pick: function () {
        return {
          title: '작업자',
          section: 'partner',
          parts: ['companyWorkers', 'productionWorkers'],
          label: shown('companyWorkers') ? 'companyWorkersTitle' : 'productionWorkersTitle',
        };
      },
    },
    // 플랫폼 — 등록 업체 (segan/hq-companies.js)
    companies: { title: '등록 업체', section: 'hqCompanies' },
    // 플랫폼 — 설계 · 학습 점검 (segan/hq-design-check.js)
    'hq-design-check': { title: '설계 · 학습 점검', section: 'hqDesignCheck' },
    // 플랫폼 — 시공사례 고르기 (segan/hq-collection.js) — 본사가 고른 연출컷만 시공사례에
    'hq-collection': { title: '시공사례 고르기', section: 'hqCollection' },
    // 플랫폼 — 사업자등록증 확인 (segan/hq-biz-cert.js) — 첫 달 무료의 자동 확인이 애매한 건을 승인 · 반려
    'hq-biz-cert': { title: '사업자등록증 확인', section: 'hqBizCert' },
    // 플랫폼 — 팩토리 평가 (segan/partner-eval.js)
    'partner-eval': { title: '팩토리 평가', section: 'partnerEval' },
    // 플랫폼 — 완료 보고 (segan/done-reports.js)
    'done-reports': { title: '완료 보고', section: 'doneReports' },
    // 플랫폼 — A/S 현황 (segan/as-status.js)
    'as-status': { title: 'A/S 현황', section: 'asStatus' },
    // 기준정보 — 가전 모델 (segan/appliance-list.js — 보기 · 찾기)
    appliances: { title: '가전 카탈로그', section: 'applianceList' },
    // 기준정보 — 시공사례 (segan/gallery-view.js — 보기 · 찾기)
    'gallery-list': { title: '시공사례', section: 'galleryView' },
    // 기준정보 — 참고 이미지 (segan/theme-images-view.js — 보기 · 찾기)
    'ref-images': { title: '참고 이미지', section: 'themeImages' },
    // 내 계정
    // Manager 업체 = 가구설계 영업 사원의 「내 영업 공간」 (2026-11-21 대표님), 그 밖은 「내 팩토리」
    partner: {
      pick: function () {
        return {
          title: salesSpace() ? TEXT.salesSpace : TEXT.factory,
          section: 'partner',
          parts: ['mePartnerTitle', 'mePartner', 'meBooks'],
          filled: 'mePartner',
        };
      },
    },
    likes: { title: '좋아요', section: 'meLikeSection' },
    'consult-notes': { title: 'AI 상담 기록', section: 'meNoteSection' },
    notify: { title: '알림', section: 'mePush' },
    // 옛 주소 — 알림 · 결제 · 다른 화면이 여는 # 는 그대로 그 화면 (메뉴 줄은 위 하위 메뉴가 맡는다)
    'partner-consults': {
      title: '상담',
      section: 'partner',
      parts: ['partner-consults', 'partnerConsultSettings'],
      label: 'partnerConsultsTitle',
    },
    'partner-projects': {
      title: '프로젝트',
      section: 'partner',
      parts: ['partnerProjects'],
      label: 'partnerProjectsTitle',
      stage: '',
    },
    'production-requests': {
      title: '제작 의뢰',
      section: 'partner',
      parts: ['production-requests'],
      label: 'productionTitle',
    },
    'factory-requests': {
      title: '제작 의뢰함',
      section: 'partner',
      parts: ['factory-requests'],
      label: 'factoryRequestsTitle',
    },
    as: { title: 'A/S함', section: 'partner', parts: ['siteAs', 'as'], label: 'asTitle' },
    consults: { title: '상담 내역', section: 'meConsultSection' },
    'projects-mine': { title: '내 프로젝트', section: 'meProjectSection', stage: '' },
    'as-mine': { title: 'A/S 접수', section: 'meAsSection' },
  };
  // 옛 주소로 왔을 때 메뉴 · 구역에서 밝힐 화면
  var ALIAS = {
    'partner-consults': 'p-consult',
    'factory-requests': 'p-requests',
    consults: 'p-consult',
    'production-requests': 'p-requests',
    as: 'p-as',
    'as-mine': 'p-as',
  };
  // 프로젝트 관리 책갈피(하위 줄 data-me-item) → 묶은 화면 (차례 = 장 위 작은 색 책갈피 차례, 첫 화면이 책갈피의 주소)
  // 2026-11-21 대표님 「설계 먼저」 — 일 차례대로: 상담 요청 · 설계 · 견적 · 계약 · 생산 · 설치 · A/S
  // 2026-12-08 책갈피 — 실측은 「상담 요청」 장 안으로, 생산 장은 프로젝트와 제작 의뢰(함)를 나눴다
  var SUBS = {
    'pj-consult': ['p-consult', 'p-direct', 'p-measure'],
    'pj-design': ['p-design'],
    'pj-deal': ['p-quote', 'p-contract', 'p-collect', 'p-customers'],
    'pj-make': ['p-make', 'p-requests', 'p-plan', 'p-outsource', 'p-config'],
    'pj-install': ['p-install'],
    'pj-as': ['p-as'],
    'pj-trash': ['p-trash'],
  };
  var MEMBER_PARTS = ['p-collect', 'p-customers']; // 업체 구성원만 (수금 = 수금 표 · 고객 = 고객 목록)
  // 작은 색 책갈피의 색 — 화면마다 (shell.css .me-part[data-tone] — 업무 달력의 종류 색 다섯 + 회색을 그대로 쓴다).
  //   한 장 안에서 서로 다른 자료가 색으로 갈린다 (2026-12-08 대표님 「구분 가능한 자료가 있으면 여러 색상」). 이름이 늘 함께 있다 (색만으로 가리지 않는다)
  var TONE = {
    'p-consult': 'sales',
    'p-direct': 'design',
    'p-measure': 'install',
    'p-quote': 'sales',
    'p-contract': 'make',
    'p-collect': 'install',
    'p-customers': 'design',
    'p-make': 'make',
    'p-requests': 'sales',
    'p-plan': 'install',
    'p-outsource': 'design',
    'p-config': 'mute',
  };
  // 작은 색 책갈피의 수 — 그 화면이 보이는 단계 (업체 구성원만, 상담은 답을 기다리는 배정 상담도)
  var PART_COUNT = {
    'p-consult': { stages: ['consult'], waiting: true },
    'p-direct': { direct: true },
    'p-measure': { stages: ['measure'] },
    'p-quote': { stages: ['quote'] },
    'p-contract': { stages: ['contract'] },
    'p-make': { stages: ['make'] },
  };
  var TAB_ALL = 'all'; // 첫 책갈피 「전체」 = 프로젝트 관리 대시보드 (#dash-project)
  var TAB_END = ['pj-trash']; // 막대 끝의 작은 책갈피 — 넘김 차례에 들지 않는다
  // 이 안에서 시작한 끌기로는 넘기지 않는다 — 글 칸 · 지도(카카오맵이 끈다) · 따로 표시한 칸
  var NO_SWIPE = '[data-no-swipe], input, select, textarea, [contenteditable], .sm-map';
  var EDGE = 24; // 화면 끝 이만큼은 기기의 뒤로 가기 끌기에 둔다 (px)
  // 책갈피의 수 — 책갈피(하위 줄)마다 셀 단계 (2026-11-21 대표님 「숫자를 왼쪽 패널에」 → 2026-12-08 책갈피 위로).
  //   상담 요청 = 상담 · 실측 단계 프로젝트 + 답을 기다리는 배정 상담, A/S = 처리 중 접수
  var ROW_COUNT = {
    'pj-consult': { stages: ['consult', 'measure'], waiting: true },
    'pj-design': { stages: ['design'] },
    'pj-deal': { stages: ['quote', 'contract'] },
    'pj-make': { stages: ['make'] },
    'pj-install': { stages: ['install'] },
    'pj-as': { as: true },
  };
  var AS_OPEN = ['requested', 'received']; // 접수 · 받음 (segan/as-requests.js STATE_LABEL)
  var SECTIONS = [
    'meDash',
    'hqDesignCheck',
    'hqCollection',
    'hqBizCert',
    'hqCompanies',
    'partnerEval',
    'doneReports',
    'asStatus',
    'applianceList',
    'galleryView',
    'themeImages',
    'meProjectSection',
    'meAsSection',
    'partner',
    'meLikeSection',
    'meNoteSection',
    'meConsultSection',
    'mePush',
  ];
  var PARTNER_PARTS = [
    'mePartnerTitle',
    'mePartner',
    'partner-consults',
    'factory-requests',
    'production-requests',
    'productionPlan',
    'outsourceOrders',
    'productionSettings',
    'companyWorkers',
    'productionWorkers',
    'counterparties',
    'stockBoard',
    'stockHardware',
    'stockOffcuts',
    'stockMoves',
    'workShifts',
    'stockOrders',
    'stockNeeds',
    'partCatalog',
    'siteInstall',
    'orders',
    'quotes',
    'customers',
    'ordersCollect',
    'partnerProjects',
    'partnerConsultSettings',
    'siteAs',
    'as',
    'trashList',
    'meBooks',
  ];
  var GROUPS = ['meGroupWork', 'meGroupManage', 'meGroupMine'];
  var STOCK_PARTS = {
    'stock-board': 'stockBoard',
    'stock-hardware': 'stockHardware',
    'stock-scrap': 'stockOffcuts',
    schedule: 'workShifts',
    workers: 'companyWorkers',
  }; // 재고 · 근무 일정 · 작업자 줄 → 그 화면의 칸 (읽히면 「준비 중」 흐림을 뗀다)
  var FACTORY_PLANS = ['expert', 'agent']; // 상담 배정 · 받은 제작 의뢰 · A/S함 · 구매 · 재고 (+ 다담 공장)
  var PEOPLE_PLANS = ['agent']; // 인사 (+ 다담 공장) — account-api STAFF_TOOL_PLANS
  var CATALOG_PLANS = ['manager', 'expert', 'agent']; // 철물 · 부속 카탈로그 (+ 다담 공장) — 서버 part-catalog.js canHoldCatalog
  var MONEY_ROLES = ['owner', 'manager']; // 대표 · 실장
  var OPEN_KEY = 'segan.me.open'; // 펼친 큰 메뉴 (sessionStorage)
  var HUB_KEY = 'segan.me.hub.v1'; // 지난번 메뉴 줄 · 수 (localStorage — 로그아웃 때 지운다: segan/shell.js)
  // 먼저 읽는 화면 — 메뉴 · TODAY WORK · 프로젝트 관리(목록 · 단계 · 수금 · 고객). 그 밖의 화면을 열면 나머지 모듈도 바로 읽는다
  var FIRST_SCREENS = [
    'dash-today',
    'dash-project',
    'p-consult',
    'p-direct',
    'p-measure',
    'p-design',
    'p-quote',
    'p-contract',
    'p-make',
    'p-requests',
    'p-install',
    'p-as',
    'p-collect',
    'p-customers',
    'assign',
    'partner-consults',
    'partner-projects',
    'production-requests',
    'factory-requests',
    'as',
    'consults',
    'projects-mine',
    'as-mine',
  ];
  var WIDE = '(min-width: 1100px)'; // shell.css 두 칸 — 시트가 옆 패널이 되는 폭과 같다
  var HUB_TITLE = '마이페이지';
  var TEXT = {
    wait: '확인하는 중…',
    none: '볼 수 있는 내용이 없습니다.',
    factory: '내 팩토리',
    salesSpace: '내 영업 공간', // Manager 업체 — segan/partner.js 와 같은 글
    start: '팩토리로 시작하기',
    noAsMine: '접수한 A/S가 없습니다. 설치가 끝난 프로젝트의 「설치」 화면에서 A/S를 신청합니다.',
    managerAs:
      'A/S는 준비 중입니다. 내 고객의 A/S 접수를 확인하고 제작한 팩토리로 전달하게 됩니다.',
    noCollect: '수금을 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.',
    noCustomers: '고객을 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.',
    stageEmpty: '이 단계의 프로젝트가 없습니다.',
    projectEmpty: '진행 중인 프로젝트가 없습니다.',
    noJob: '없음',
    seeMine: '작업 화면 「내 작업」에서 확인하세요',
    pending: '승인 대기 — 회사가 확인하면 작업을 볼 수 있습니다', // js/mypage-work.js summaryHtml 과 같은 글
    rejected: '신청이 승인되지 않았습니다',
    likesLoading: '불러오는 중',
    likesFail: '좋아요를 불러오지 못했습니다.',
    likesMore: '더 보기',
    likesRetry: '다시 불러오기',
    planner: '플래너 열기',
    tabAll: '전체',
    partHome: '홈페이지 요청', // 상담 요청 › 팩토리가 받은 배정 상담
    partProjects: '프로젝트', // 생산 › 우리 생산 단계 프로젝트
    requestsBox: '제작 의뢰함', // 생산 › 팩토리가 받은 제작 의뢰 (segan/factory-requests.js 머리글과 같다)
    dashEmpty: '이 메뉴에서 볼 수 있는 화면이 없습니다.',
    open: '열기',
  };
  var ROLE_NAME = { owner: '대표', manager: '실장', staff: '직원' }; // 업체 안 직책 (등급 Manager 와 다르다)

  var H = {
    on: false, // 로그인해 메뉴를 그렸다
    loaded: false, // 칸을 모두 읽었다 (못 여는 화면 안내를 그때부터)
    partnerKnown: false, // /partner/me 를 읽었다 (PC 첫 칸을 그때 고른다)
    roles: null, // 셸 판정
    sb: null, // 로그인한 클라이언트 · 세션 (좋아요 화면이 쓴다)
    session: null,
    projects: null, // GET /me/projects 의 줄 (고객 프로젝트 관리 — 단계로 거른다)
    projectStage: null, // 지금 그린 고객 프로젝트 단계 (null = 아직 안 그림)
    open: '', // 펼친 큰 메뉴 (data-menu)
    touched: false, // 사람이 큰 메뉴를 골랐다 (전에는 지금 화면이 든 · 처음 보이는 큰 메뉴를 펼친다)
    shown: null, // 지난번에 보인 화면 (# — '' = 메뉴, null = 아직 안 그림)
    viewFor: '', // 프로젝트 목록의 보기를 맞춘 화면 (showStage — 화면을 옮겼을 때만 다시 맞춘다)
    kept: null, // 지난번 메뉴 줄 · 수 (localStorage — 다 읽기 전까지 그 모습부터 보인다)
    syncId: null, // 미뤄 둔 메뉴 맞추기 (syncSoon)
    loadRest: null, // 나중 차례 모듈을 지금 읽는다 (start — 프로젝트 관리 밖의 화면을 열면)
    told: '', // 지난번에 알린 화면 (segan-me-screen — 보이는 화면이 바뀔 때만 알린다)
    bar: null, // 책갈피 막대 (segan/bookmarks.js)
    pager: null, // 좌우 넘김 (segan/motion.js pager)
    subOf: {}, // 책갈피마다 마지막에 본 작은 책갈피 (이 화면을 떠날 때까지)
  };

  /** 움직임 — segan/motion.js 를 실은 화면만 (없으면 움직이지 않는다) */
  function motion() {
    return window.SeganMotion || null;
  }

  /** 폰 · 태블릿 화면 바꾸기 — 하위 화면은 오른쪽에서, 메뉴는 왼쪽에서 (들어온 쪽으로 나간다) */
  function slideIn(toPane) {
    var M = motion();
    var el = $(toPane ? 'mePane' : 'meHub');
    if (M && el)
      M.enter(el, { transform: 'translateX(' + (toPane ? 28 : -28) + 'px)', opacity: 0.3 });
  }

  function shown(id) {
    var el = $(id);
    return !!el && !el.hidden;
  }

  function own(o, k) {
    return Object.prototype.hasOwnProperty.call(o, k);
  }

  /** 업체 칸 판정 (segan/partner.js) → { me, view } */
  function partnerOf() {
    var P = window.SeganPartner;
    var me = P && P.state ? P.state.me : null;
    return { me: me, view: P && P.viewOf ? P.viewOf(me) : 'hidden' };
  }

  /**
   * 보는 사람 — /partner/me 로 가린다.
   * company = 협력업체(plan · role) · hq = 다담 공장 구성원 · platform = 다담 본사 구성원 ·
   * factory = 상담 배정 · 제작 의뢰함 · A/S함을 받는 팩토리 (다담 공장 · Expert · Agent)
   */
  function viewer() {
    var p = partnerOf();
    var me = p.me && typeof p.me === 'object' ? p.me : {};
    var c =
      p.view === 'company' && me.company && typeof me.company === 'object' ? me.company : null;
    var hq = me.hq_member === true;
    var plan = c ? c.plan : '';
    return {
      company: c,
      hq: hq,
      platform: me.platform_member === true,
      member: !!c || hq,
      plan: plan,
      role: c ? c.role : '',
      factory: hq || FACTORY_PLANS.indexOf(plan) >= 0,
      people: hq || (PEOPLE_PLANS.indexOf(plan) >= 0 && MONEY_ROLES.indexOf(c.role) >= 0),
    };
  }

  /** 내 업체가 Manager 등급 — 「내 영업 공간」으로 부른다 */
  function salesSpace() {
    return viewer().plan === 'manager';
  }

  /**
   * 프로젝트 관리 하위 화면 — 고객은 내 상담 · 내 프로젝트 · 내 A/S, 업체 구성원은 업체 칸.
   *   상담: 팩토리 = 배정 상담 · 상담 단계 프로젝트 · 상담 설정, Manager = 상담 단계 프로젝트
   *   계약: 수주 표 · 계약 단계 프로젝트
   *   제작: 우리 생산 단계 프로젝트 (제작 의뢰는 옆 작은 책갈피 #p-requests — requestsScreen)
   *   설치: 설치 현장 지도 + 표 · 설치 단계 프로젝트
   *   A/S: 팩토리 = A/S 현장 지도 + 표 · A/S함, Manager = 준비 중
   */
  function stageScreen(stage) {
    return function () {
      var title = SCREENS['p-' + stage].title;
      var v = viewer();
      if (!v.member) {
        if (stage === 'consult') return { title: title, section: 'meConsultSection' };
        if (stage === 'as') return { title: title, section: 'meAsSection', empty: TEXT.noAsMine };
        return { title: title, section: 'meProjectSection', stage: stage };
      }
      // 2026-11-23 대표님 「단계 화면 아래 반복 목록을 뺌」 — 단계 화면은 그 단계의 도구만 보인다.
      // 프로젝트 목록은 프로젝트 관리(#dash-project) 한 곳에 있고, 거기서 단계를 골라 본다 (segan/partner-projects.js 보기 고르기).
      var tools = [];
      // 상담 = 받은 상담 · 상담 설정 (segan/partner-consults.js)
      if (stage === 'consult' && v.factory) tools = ['partner-consults', 'partnerConsultSettings'];
      // 계약 = 수주 표(누르면 상세 시트) (segan/orders.js)
      if (stage === 'contract') tools = ['orders'];
      // 견적 = 보낸 견적서 목록 (segan/quotes.js)
      if (stage === 'quote') tools = ['quotes'];
      // 설치 = 설치 현장 지도 + 표, A/S = A/S 현장 지도 + 표 · A/S함 (segan/site-map.js)
      if (stage === 'install') tools = ['siteInstall'];
      if (stage === 'as')
        return v.factory
          ? { title: title, section: 'partner', parts: ['siteAs', 'as'], label: 'asTitle' }
          : { title: title, soon: TEXT.managerAs };
      if (tools.some(shown)) return { title: title, section: 'partner', parts: tools };
      // 도구가 없는 단계(실측 · 설계 · 생산)와 도구를 못 읽은 때 — 그 단계로 고른 프로젝트 목록.
      //   생산 = 우리 생산 단계 프로젝트 (2026-12-08 대표님 「생산메뉴에 프로젝트가 없음」) — 제작 의뢰(함)은 옆 작은 책갈피
      return { title: title, section: 'partner', parts: ['partnerProjects'], stage: stage };
    };
  }

  /** 상담 요청 › 직접 추가 — 「상담 요청 추가」 양식과 직접 적은 상담 단계 프로젝트 (segan/partner-projects.js 보기 direct) */
  function directScreen() {
    return { title: SCREENS['p-direct'].title, section: 'partner', parts: ['partnerProjects'], stage: 'consult', direct: true };
  }

  /** 생산 › 제작 의뢰 — 팩토리는 받은 제작 의뢰함 (segan/factory-requests.js), 영업 사원 업체는 내가 낸 제작 의뢰 (segan/production-requests.js) */
  function requestsScreen() {
    var f = viewer().factory;
    return {
      title: f ? TEXT.requestsBox : SCREENS['p-requests'].title,
      section: 'partner',
      parts: [f ? 'factory-requests' : 'production-requests'],
      label: f ? 'factoryRequestsTitle' : 'productionTitle',
    };
  }

  /** 영업 › 수금 — 업체 구성원의 수금 표 (segan/orders.js). 못 읽으면 그 말을, 구성원이 아니면 「볼 수 있는 내용이 없습니다」 */
  function collectScreen() {
    var s = {
      title: SCREENS['p-collect'].title,
      section: 'partner',
      parts: ['ordersCollect'],
      label: 'ordersCollectTitle',
    };
    if (viewer().member) s.empty = TEXT.noCollect;
    return s;
  }

  /** 영업 › 고객 — 업체 구성원의 고객 목록 (segan/customers.js). 못 읽으면 그 말을, 구성원이 아니면 「볼 수 있는 내용이 없습니다」 */
  function customersScreen() {
    var s = {
      title: SCREENS['p-customers'].title,
      section: 'partner',
      parts: ['customers'],
      label: 'customersTitle',
    };
    if (viewer().member) s.empty = TEXT.noCustomers;
    return s;
  }

  /** 구매 · 재고 › 기본 자재 · 철물 — segan/stock.js 가 그 칸을 열었으면 그 화면, 아니면(읽는 중 · DB 적용 전 · 못 읽음) 「준비 중」 */
  function stockScreen(key, part, label) {
    var base = SCREENS[key];
    if (!shown(part)) return { title: base.title, soon: base.soon0 };
    return { title: base.title, section: 'partner', parts: [part], label: label };
  }

  /** 프로젝트 관리 대시보드 — 아래에 모든 단계 프로젝트 (고객은 내 프로젝트, 업체는 업체 프로젝트) */
  function projectDash() {
    var base = { title: SCREENS['dash-project'].title, dash: 'project', section: 'meDash' };
    base.extra = viewer().member
      ? { section: 'partner', parts: ['partnerProjects'], stage: '' }
      : { section: 'meProjectSection', stage: '' };
    return base;
  }

  /** 화면 정의 — 보는 사람마다 고르는 것(pick)은 지금 판정으로 */
  function defOf(name) {
    var s = own(SCREENS, name) ? SCREENS[name] : null;
    if (!s) return null;
    return typeof s.pick === 'function' ? s.pick() : s;
  }

  /** 큰 메뉴 (li[data-menu]) */
  function menuEl(key) {
    return key ? document.querySelector('#meHub [data-menu="' + key + '"]') : null;
  }

  /** 그 화면을 보일 수 있나 — 칸을 그 모듈이 열었을 때만 (준비 중은 늘, 대시보드는 그 큰 메뉴가 보일 때) */
  function available(name) {
    var s = defOf(name);
    if (!s) return false;
    if (s.soon) return true;
    if (s.dash) {
      var m = menuEl(s.dash);
      return !!m && !m.hidden;
    }
    if (!shown(s.section)) return false;
    if (s.filled) {
      var f = $(s.filled);
      return !!f && f.children.length > 0;
    }
    if (s.needs) return !!document.querySelector(s.needs);
    if (s.parts) return s.parts.some(shown);
    return true;
  }

  function isWide() {
    try {
      return typeof window.matchMedia === 'function' && window.matchMedia(WIDE).matches;
    } catch {
      return false;
    }
  }

  /** 주소의 # 가 고른 화면 — 모르는 # 는 메뉴 */
  function askedScreen() {
    var h = String(location.hash || '').slice(1);
    return own(SCREENS, h) ? h : '';
  }

  /** 메뉴 줄 — data-me-item 이 그 이름인 li */
  function item(key) {
    return document.querySelector('#meHub [data-me-item="' + key + '"]');
  }

  /** 옛 주소는 그것이 여는 화면으로 */
  function aliasOf(name) {
    return own(ALIAS, name) ? ALIAS[name] : name;
  }

  /** 화면 → 밝힐 하위 줄(data-me-item) — 프로젝트 관리 화면은 그것을 묶은 줄 */
  function rowKeyOf(name) {
    var n = aliasOf(name);
    for (var k in SUBS) if (own(SUBS, k) && SUBS[k].indexOf(n) >= 0) return k;
    return n;
  }

  /** 그 화면이 든 큰 메뉴 — 대시보드는 그 메뉴, 나머지는 밝힐 하위 줄이 든 메뉴 */
  function menuOf(name) {
    var s = own(SCREENS, name) ? SCREENS[name] : null;
    if (s && s.dash) return s.dash;
    var li = item(rowKeyOf(name));
    var menu = li && li.closest ? li.closest('[data-menu]') : null;
    return menu ? menu.getAttribute('data-menu') : '';
  }

  /** PC 에서 # 없이 열면 — 처음 보이는 큰 메뉴의 대시보드 */
  function defaultScreen() {
    var m = document.querySelector('#meHub .me-group:not([hidden]) [data-menu]:not([hidden])');
    return 'dash-' + (m ? m.getAttribute('data-menu') : 'basic');
  }

  function off(id, yes) {
    var el = $(id);
    if (el) el.classList.toggle('me-off', yes);
  }

  /** 프로젝트 칸을 그 화면의 단계로 — 고객은 이 파일이, 업체는 segan/partner-projects.js 가 거른다 */
  function showStage(s, name) {
    if (!s) return;
    if (s.section === 'meProjectSection') renderMyProjects(s.stage || '', s.stage ? s.title : '');
    var PP = window.SeganPartnerProjects;
    if (!(s.parts && s.parts.indexOf('partnerProjects') >= 0 && PP && PP.setView)) return;
    // 화면을 옮겼을 때만 보기를 맞춘다 — 같은 화면에서 목록 위의 보기 고르기 · 대시보드의 단계 줄로 고른 것은 그대로 둔다
    var key = String(name || '') + '|' + (s.stage || '') + (s.direct ? '|direct' : '');
    if (H.viewFor === key) return;
    H.viewFor = key;
    PP.setView({ stage: s.stage || '', direct: s.direct === true });
  }

  /** 플래너 주소 — SeganShell.ROLE_LINKS planner (한 곳에서 정한다) */
  function plannerHref() {
    var links = (window.SeganShell && window.SeganShell.ROLE_LINKS) || [];
    for (var i = 0; i < links.length; i++) if (links[i].key === 'planner') return links[i].href;
    return '';
  }

  /** data-desktop-tab 링크 — PC 브라우저에서만 새 탭 (SeganShell.desktopTab) */
  function linkTargets(root) {
    var Shell = window.SeganShell || {};
    if (!root || !Shell.applyLinkTarget) return;
    root.querySelectorAll('a[data-desktop-tab]').forEach(function (a) {
      Shell.applyLinkTarget(a);
    });
  }

  /** 글이 바뀔 때만 다시 그린다 (누른 칸의 초점을 지키게) */
  function paint(el, html) {
    if (el.__meHtml === html) return;
    el.__meHtml = html;
    el.innerHTML = html;
    linkTargets(el);
  }

  /** 실측 화면을 쓰나 — 업체 프로젝트를 읽었고 서버가 실측 단계를 쓸 때만 (DB 0079 전에는 없다). 고객에게는 없다 */
  function measureOn(v) {
    var PP = window.SeganPartnerProjects;
    var d = PP && PP.state ? PP.state.data : null;
    return v.member && !v.platform && shown('partnerProjects') && !!d && d.visit === true;
  }

  /** 책갈피 한 장(하위 줄)이 묶은 화면 가운데 이 사람이 볼 것 — 수금 · 고객은 업체 구성원만, 실측은 서버가 쓸 때만 */
  function partsOf(key, v) {
    return (own(SUBS, key) ? SUBS[key] : []).filter(function (p) {
      if (MEMBER_PARTS.indexOf(p) >= 0) return v.member;
      if (p === 'p-measure') return measureOn(v);
      // 직접 추가 — 상담 장이 「홈페이지 요청」인 팩토리에만 (그 밖의 업체는 상담 장에 프로젝트 목록 · 추가 단추가 함께 있다)
      if (p === 'p-direct') return v.member && v.factory && !v.platform && shown('partnerProjects');
      return available(p);
    });
  }

  /** 작은 색 책갈피의 이름 — 화면 제목 그대로, 팩토리의 상담 = 「홈페이지 요청」 · 업체의 생산 = 「프로젝트」 */
  function partLabel(p, s, v) {
    if (p === 'p-consult' && v.factory) return TEXT.partHome;
    if (p === 'p-make' && v.member) return TEXT.partProjects;
    return s.title;
  }

  /** 작은 색 책갈피의 수 — 업체 구성원만, 모르면 null */
  function partCount(p, v) {
    var c = own(PART_COUNT, p) ? PART_COUNT[p] : null;
    if (!c || !v.member) return null;
    if (c.direct) {
      var PP = window.SeganPartnerProjects;
      return PP && typeof PP.directCount === 'function' ? PP.directCount() : null;
    }
    var n = stageCounts(v);
    if (!n) return null;
    return (
      c.stages.reduce(function (sum, k) {
        return sum + (n[k] || 0);
      }, 0) + (c.waiting ? waitingConsults(v) : 0)
    );
  }

  /**
   * 작은 색 책갈피 — 지금 장(책갈피)이 묶은 화면들, 설계는 플래너 단추도. 화면마다 색(data-tone) · 수(data-n).
   * 둘 이상일 때만 보인다
   */
  function renderParts(name) {
    var nav = $('meParts');
    if (!nav) return;
    var n = aliasOf(name);
    var key = name ? rowKeyOf(name) : '';
    var v = viewer();
    var html = partsOf(key, v).map(function (p) {
      var s = defOf(p);
      var count = partCount(p, v);
      return (
        '<a class="me-part' +
        (s.soon ? ' me-part-soon' : '') +
        '" href="#' +
        p +
        '" data-me-part="' +
        p +
        '"' +
        (own(TONE, p) ? ' data-tone="' + TONE[p] + '"' : '') +
        (count === null ? '' : ' data-n="' + count + '"') +
        (p === n ? ' aria-current="page"' : '') +
        '>' +
        esc(partLabel(p, s, v)) +
        '</a>'
      );
    });
    var href = key === 'pj-design' && (H.roles || {}).planner === true ? plannerHref() : '';
    if (href)
      html.push(
        '<a class="me-part me-part-link" href="' +
          esc(href) +
          '" data-desktop-tab>' +
          esc(TEXT.planner) +
          '</a>'
      );
    paint(nav, html.length > 1 ? html.join('') : '');
    nav.hidden = html.length < 2;
  }

  // ── 책갈피 막대 (#meTabs) ────────────────────────────────
  /** 그 화면이 프로젝트 관리 장인가 (책갈피 막대를 보일 화면) */
  function inProject(name) {
    return !!name && menuOf(name) === 'project';
  }

  /** 화면 → 그 화면이 든 책갈피 ('all' = 전체) */
  function tabOf(name) {
    var s = own(SCREENS, name) ? SCREENS[name] : null;
    return s && s.dash === 'project' ? TAB_ALL : rowKeyOf(name);
  }

  /** 책갈피 → 열 화면: 그 장에서 마지막에 본 작은 책갈피, 없으면 볼 수 있는 첫 화면 */
  function tabScreen(key, v) {
    if (key === TAB_ALL) return 'dash-project';
    var list = partsOf(key, v || viewer());
    var last = H.subOf[key];
    if (last && list.indexOf(last) >= 0) return last;
    return list[0] || (own(SUBS, key) ? SUBS[key][0] : '');
  }

  /** 진행 중인 프로젝트 수 (끝난 것은 세지 않는다) — 모르면 null */
  function allCount(v) {
    var n = stageCounts(v);
    if (!n) return null;
    var sum = 0;
    for (var k in n) if (own(n, k) && k !== 'done') sum += n[k];
    return sum;
  }

  /** 책갈피 차례 — 전체 + 메뉴의 보이는 하위 줄 (이름 · 수는 그 줄에서), 휴지통은 막대 끝 */
  function tabList(v) {
    var m = menuEl('project');
    if (!m || m.hidden) return [];
    var kept = H.kept;
    var all = allCount(v);
    if (all === null && kept && own(kept.counts, TAB_ALL)) all = kept.counts[TAB_ALL];
    var tabs = [{ key: TAB_ALL, label: TEXT.tabAll, href: '#dash-project', count: all }];
    [].forEach.call(m.querySelectorAll('li[data-me-item]:not([hidden]) > a[data-me-go]'), function (a) {
      var key = a.parentNode.getAttribute('data-me-item');
      var label = a.querySelector('[data-row-label]') || a;
      var c = a.querySelector('[data-me-count]');
      var n = c ? c.getAttribute('data-n') : '';
      tabs.push({
        key: key,
        label: label.textContent,
        href: '#' + (tabScreen(key, v) || a.getAttribute('data-me-go')),
        count: n ? Number(n) : null,
        end: TAB_END.indexOf(key) >= 0,
      });
    });
    return tabs;
  }

  /** 책갈피 막대를 지금 화면에 맞춘다 — 프로젝트 관리 장에서만 보인다 */
  function renderTabs(name) {
    var nav = $('meTabs');
    if (!nav) return;
    var on = !!H.bar && inProject(name);
    var tabs = on ? tabList(viewer()) : [];
    on = tabs.length > 1;
    nav.hidden = !on;
    var pane = $('mePane');
    if (pane) pane.classList.toggle('me-pane-bm', on); // 가로 끌기는 넘김이 듣는다 (shell.css)
    if (!on) {
      if (H.pager) H.pager.rest();
      return;
    }
    var key = tabOf(name);
    if (own(SUBS, key)) H.subOf[key] = aliasOf(name);
    // 넘기는 중에는 표시를 넘김이 옮긴다 (모듈이 읽기를 끝내 메뉴를 다시 맞춰도 표시가 튀지 않게)
    H.bar.set(tabs, key, !!(H.pager && H.pager.busy()));
  }

  /** 넘김 없이 바꾼 뒤 — 0.2초 흐려지기 (PC · 동작 줄이기 · 움직임 파일이 없을 때는 그대로) */
  function fadePane() {
    var M = motion();
    var pane = $('mePane');
    if (!M || !pane) return;
    [].forEach.call(pane.children, function (el) {
      if (el.id === 'meTabs' || el.hidden || el.classList.contains('me-off')) return;
      M.enter(el, { opacity: 0.4 });
    });
  }

  /** 그 책갈피의 화면으로 — 같은 기록 안에서 (뒤로 가기는 책갈피마다가 아니라 메뉴로) */
  function openTab(key) {
    var name = tabScreen(key, viewer());
    if (!name || name === askedScreen()) return;
    H.shown = name; // apply 의 화면 바꾸기 움직임 대신 넘김 · 흐려지기
    go(name, true);
  }

  /** 책갈피를 눌렀다 — 폰 · 태블릿은 넘김과 같은 움직임으로, PC · 동작 줄이기는 흐려지기 */
  function onTabPick(key, i) {
    var M = motion();
    var cur = H.bar ? H.bar.index() : -1;
    if (H.pager && i >= 0 && cur >= 0 && !isWide() && M && !M.reduced()) {
      H.pager.go(i);
      return;
    }
    if (tabScreen(key, viewer()) === askedScreen()) return;
    openTab(key);
    fadePane();
  }

  /** 넘기는 만큼 장을 옮긴다 — 막대는 제자리 (shell.css .me-pane.is-paging). 멈추면 아무것도 남기지 않는다 */
  function movePane(x, t) {
    var pane = $('mePane');
    if (!pane) return;
    if (!x) {
      pane.classList.remove('is-paging');
      pane.style.removeProperty('--bm-x');
      pane.style.removeProperty('--bm-o');
      return;
    }
    pane.classList.add('is-paging');
    pane.style.setProperty('--bm-x', x.toFixed(1) + 'px');
    pane.style.setProperty('--bm-o', (1 - 0.7 * t).toFixed(3));
  }

  /** 옆으로 스크롤되는 칸인가 (표 · 달력 — 그 칸의 스크롤이 먼저다) */
  function scrollsX(el) {
    if (!el || el.nodeType !== 1 || !(el.scrollWidth > el.clientWidth + 1)) return false;
    try {
      var o = window.getComputedStyle(el).overflowX;
      return o === 'auto' || o === 'scroll';
    } catch {
      return false;
    }
  }

  /** 이 누름으로 넘겨도 되나 — 넘김 차례의 장에서, 글 칸 · 지도 · 옆 스크롤 칸 · 화면 끝이 아닐 때 */
  function swipeOk(e) {
    var nav = $('meTabs');
    var pane = $('mePane');
    if (!H.bar || !nav || nav.hidden || H.bar.index() < 0) return false;
    var t = e.target;
    if (!t || !t.closest || t.closest(NO_SWIPE)) return false;
    var w = window.innerWidth || 0;
    if (e.clientX < EDGE || (w && e.clientX > w - EDGE)) return false;
    for (var el = t; el && el !== pane; el = el.parentNode) if (scrollsX(el)) return false;
    return true;
  }

  /** 책갈피 막대 · 넘김을 만든다 (한 번) — 그 파일을 싣지 않은 화면은 책갈피 없이 그대로 */
  function initTabs() {
    var nav = $('meTabs');
    var pane = $('mePane');
    var BK = window.SeganBookmarks;
    if (!nav || !pane || !BK || typeof BK.bar !== 'function') return;
    H.bar = BK.bar(nav, { pick: onTabPick });
    var M = motion();
    if (window.__seganMePager) window.__seganMePager.off();
    window.__seganMePager = H.pager = null;
    if (!M || typeof M.pager !== 'function') return;
    window.__seganMePager = H.pager = M.pager(pane, {
      index: function () {
        return H.bar.index();
      },
      count: function () {
        return H.bar.keys().length;
      },
      set: function (i) {
        openTab(H.bar.keys()[i]);
      },
      move: movePane,
      mark: function (p) {
        H.bar.mark(p);
      },
      width: function () {
        return pane.clientWidth || window.innerWidth || 1;
      },
      allow: swipeOk,
    });
  }

  /** 프로젝트 단계별 수 — 고객은 내 프로젝트, 업체는 업체 프로젝트 (읽지 못했으면 null) */
  function stageCounts(v) {
    var PP = window.SeganPartnerProjects;
    var d = v.member && PP && PP.state ? PP.state.data : null;
    var list = v.member ? d && d.items : H.projects;
    if (!Array.isArray(list)) return null;
    var n = {};
    list.forEach(function (p) {
      if (!p || (p.status && p.status !== 'active')) return; // 끝남 · 취소 · 넘김은 세지 않는다
      // 서버가 정한 지금 단계(step — workflow-api pipeline.js)가 있으면 그것, 없으면 지금처럼 단계 + 수주 상태.
      // 고객의 끝난 프로젝트(시공 완료 · 수주 완료)는 서버 step 처럼 'done' — 세지 않는다
      // (2026-12-08 6차 리허설: 고객 겸 작업자 계정에 끝난 프로젝트가 「설치 3」). 업체 줄은 서버가 늘 step 을 준다
      var os = p.order && typeof p.order === 'object' ? p.order.status : '';
      var k =
        typeof p.step === 'string' && p.step
          ? p.step
          : !v.member && (p.stage === 'installed' || os === 'completed')
            ? 'done'
            : menuStage(p.stage, os);
      n[k] = (n[k] || 0) + 1;
    });
    return n;
  }

  /** 답을 기다리는 배정 상담 수 — 팩토리만 (segan/partner-consults.js, 못 읽었으면 0) */
  function waitingConsults(v) {
    var C = window.SeganPartnerConsults;
    var n = v.member && C && typeof C.waitingCount === 'function' ? C.waitingCount() : null;
    return typeof n === 'number' ? n : 0;
  }

  /** 처리 중(접수 · 받음) A/S 수 — 업체는 A/S함, 고객은 내 접수 (읽지 못했으면 null) */
  function asCount(v) {
    var A = window.SeganAs;
    var list = A && A.state ? (v.member ? A.state.box : A.state.mine) : null;
    if (!Array.isArray(list)) return null;
    return list.filter(function (x) {
      return !!x && AS_OPEN.indexOf(x.state) >= 0;
    }).length;
  }

  /** 왼쪽 메뉴 줄의 수 — 프로젝트 관리 하위 줄만 (모르면 null) */
  function countOf(key, v) {
    var c = own(ROW_COUNT, key) ? ROW_COUNT[key] : null;
    if (!c) return null;
    if (c.as) return asCount(v);
    var n = stageCounts(v);
    if (!n) return null;
    return (
      c.stages.reduce(function (sum, k) {
        return sum + (n[k] || 0);
      }, 0) + (c.waiting ? waitingConsults(v) : 0)
    );
  }

  /** 굴리는 수를 적는 꼴 — 반올림한 정수 */
  function countText(v) {
    return String(Math.round(v));
  }

  /** 프로젝트 관리 하위 줄마다 수를 적는다 — 모르면 비운다 (값이 바뀌면 굴린다 — segan/motion.js) */
  function paintCounts(v, kept) {
    var M = motion();
    document.querySelectorAll('#meHub li[data-me-item] [data-me-count]').forEach(function (el) {
      var li = el.closest ? el.closest('li[data-me-item]') : null;
      var key = li ? li.getAttribute('data-me-item') : '';
      var n = li ? countOf(key, v) : null;
      // 아직 못 읽었다 — 지난번 수를 두었다가, 읽으면 그 값에서 새 값으로 굴린다
      if (n === null && kept && own(kept.counts, key)) n = kept.counts[key];
      var text = n === null ? '' : String(n);
      if (el.getAttribute('data-n') === text) return;
      var from = el.getAttribute('data-n');
      el.setAttribute('data-n', text);
      if (M && typeof M.roll === 'function' && n !== null && from)
        M.roll(el, Number(from), n, countText);
      else el.textContent = text;
    });
  }

  /** 대시보드 칸 하나 — 그 하위 줄과 같은 곳으로 (글 · 값은 줄에서) */
  function tileHtml(li) {
    var a = li.querySelector('a.sg-row');
    if (!a) return '';
    var first = a.querySelector('span');
    var val = a.querySelector('.me-val');
    var soon = a.classList.contains('me-row-soon');
    var go = a.getAttribute('data-me-go');
    var note = soon ? '준비 중' : val ? val.textContent : '';
    return (
      '<a class="me-tile' +
      (soon ? ' me-tile-soon' : '') +
      '" href="' +
      esc(a.getAttribute('href') || '#') +
      '"' +
      (go ? ' data-me-go="' + esc(go) + '"' : '') +
      (a.hasAttribute('data-desktop-tab') ? ' data-desktop-tab' : '') +
      '><span class="me-tile-k">' +
      esc((first || a).textContent) +
      '</span>' +
      (note ? '<span class="me-tile-d">' + esc(note) + '</span>' : '') +
      '</a>'
    );
  }

  /** 대시보드 — 그 큰 메뉴의 보이는 하위 줄마다 칸 하나 */
  function renderDash(key) {
    var body = $('meDashBody');
    if (!body) return;
    var m = menuEl(key);
    var rows = m ? [].slice.call(m.querySelectorAll('li[data-me-item]:not([hidden])')) : [];
    var title = $('meDashTitle');
    if (title) title.textContent = SCREENS['dash-' + key].title;
    // 프로젝트 관리 — 단계 칸은 왼쪽 메뉴 줄과 같은 화면이라 그리지 않는다 (수는 그 줄에 — paintCounts).
    //   수가 없는 줄(본사 · 관리자의 「설계」 = 플래너)만 칸으로 남긴다
    //   TODAY WORK — 하위 줄이 없다, 칸(업무 달력 · 새로 생긴 일)을 대시보드에 그대로 보인다 (MENU_PARTS)
    var tiles = rows.filter(function (li) {
      return !own(ROW_COUNT, li.getAttribute('data-me-item'));
    });
    var html = tiles.length
      ? '<div class="me-tiles">' +
        tiles
          .map(function (li) {
            return tileHtml(li);
          })
          .join('') +
        '</div>'
      : rows.length || own(MENU_PARTS, key)
        ? ''
        : '<p class="me-empty">' + esc(TEXT.dashEmpty) + '</p>';
    paint(body, html);
    body.hidden = !html;
  }

  /**
   * 보이는 화면이 바뀌었다고 알린다 — window 의 'segan-me-screen' (detail.screen = 화면 이름, '' = 메뉴만).
   * 메뉴에서 누르면(go — pushState) hashchange 가 없어, 화면을 열 때 읽는 칸(가전 카탈로그 · 시공사례 · 참고 이미지)이 이것을 듣는다
   */
  function tellScreen(name) {
    if (H.told === name) return;
    H.told = name;
    if (typeof window.CustomEvent !== 'function' || typeof window.dispatchEvent !== 'function')
      return;
    try {
      window.dispatchEvent(new window.CustomEvent('segan-me-screen', { detail: { screen: name } }));
    } catch {
      /* 못 알려도 화면은 그대로 */
    }
  }

  /** 지금 주소 · 폭에 맞는 화면을 보인다 ('' = 메뉴만, 폰 · 태블릿) */
  function apply() {
    var main = $('main');
    if (!main || !H.on) return;
    var asked = askedScreen();
    var wide = isWide();
    var name = asked || (wide && H.partnerKnown ? defaultScreen() : '');
    // 나중 차례 모듈의 화면을 열었다 — 기다리지 않고 지금 읽는다 (start)
    if (name && H.loadRest && FIRST_SCREENS.indexOf(name) < 0) H.loadRest();
    var s = name ? defOf(name) : null;
    var open = !!s && !s.soon && available(name); // 못 여는 화면 · 준비 중이면 칸 없이 안내만
    // 아래에 붙일 칸 (대시보드) — 그 모듈이 연 때만
    var x = open && s.extra && shown(s.extra.section) ? s.extra : null;
    if (x && x.parts && !x.parts.some(shown)) x = null;
    var parts = (s && s.parts ? s.parts : []).concat(x && x.parts ? x.parts : []);
    main.setAttribute('data-me-screen', name);
    SECTIONS.forEach(function (id) {
      off(id, !open || (s.section !== id && !(x && x.section === id)));
    });
    PARTNER_PARTS.forEach(function (id) {
      off(id, parts.indexOf(id) < 0);
    });
    var sec = $('partner');
    if (sec) {
      sec.setAttribute('aria-labelledby', s && s.label && $(s.label) ? s.label : 'mePartnerTitle');
      sec.setAttribute('data-me-view', (open && s.view) || '');
    }
    if (open) showStage(s, name);
    if (x) showStage(x, name);
    // 프로젝트 목록이 없는 화면으로 갔다 — 돌아오면 다시 맞춘다
    if (parts.indexOf('partnerProjects') < 0) H.viewFor = '';
    if (open && s.dash) renderDash(s.dash);
    var today = open && s.dash === 'today';
    off('meCalendar', !today); // 업무 달력 — TODAY WORK 대시보드 맨 위에서만 (segan/calendar.js)
    off('meInbox', !today); // 새로 생긴 일 — TODAY WORK 대시보드 달력 아래에서만 (segan/inbox.js)
    off('meNumbers', !(open && s.dash === 'project')); // 진행 현황 — 프로젝트 관리 대시보드에서만 (segan/company-dashboard.js)
    off('meStockNumbers', !(open && s.dash === 'stock')); // 재고 한눈에 — 구매 · 재고 대시보드에서만 (segan/stock-moves.js)
    off('meStockNeedsNumbers', !(open && s.dash === 'stock')); // 진행 중 작업 자재 — 구매 · 재고 대시보드에서만 (segan/stock-needs.js)
    renderParts(name);
    renderTabs(name);
    var note = $('mePaneNote');
    if (note) {
      var text = '';
      if (s && s.soon) text = s.soon;
      else if (name && !open) text = H.loaded ? s.empty || TEXT.none : TEXT.wait;
      else if (!name && wide) text = TEXT.wait; // PC — 업체 칸을 읽는 동안 첫 칸을 고르지 않는다
      note.textContent = text;
      note.hidden = !text;
      note.classList.toggle('me-soon', !!(s && s.soon));
    }
    // 밝힐 줄 — 하위 줄(프로젝트 관리는 화면을 묶은 줄) · 대시보드면 큰 메뉴 이름
    var lit = name ? rowKeyOf(name) : '';
    document.querySelectorAll('#meHub li[data-me-item] > a.sg-row').forEach(function (a) {
      if (lit && a.parentNode.getAttribute('data-me-item') === lit)
        a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    var dash = s && s.dash ? s.dash : '';
    document.querySelectorAll('#meHub [data-me-dash]').forEach(function (b) {
      if (dash && b.getAttribute('data-me-dash') === dash) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    var back = $('meBack');
    if (back) back.hidden = !asked;
    var title = $('meTitle');
    var askedTitle = asked ? (defOf(asked) || {}).title || '' : '';
    // PC 는 왼쪽 메뉴가 늘 보여 「마이페이지」 그대로, 폰 · 태블릿은 그 화면 이름.
    //   책갈피가 보이는 프로젝트 관리 장은 넘겨도 제목이 그대로다 (「프로젝트 관리」 — 어느 장인지는 책갈피가 말한다)
    var tabsOn = !!$('meTabs') && !$('meTabs').hidden;
    var shownTitle = tabsOn ? SCREENS['dash-project'].title : askedTitle;
    if (title) title.textContent = asked && !wide ? shownTitle : HUB_TITLE;
    document.title = (asked ? askedTitle + ' · ' : '') + HUB_TITLE + ' · SEGAN';
    if (open && name === 'likes' && !LK.started) loadLikes(); // 좋아요 — 처음 열 때 읽는다
    // AI 상담 기록 — 처음 열 때 읽는다 (segan/consult-notes.js 가 한 번만)
    if (open && name === 'consult-notes' && window.SeganConsultNotes) window.SeganConsultNotes.open(H);
    if (H.shown !== null && H.shown !== asked && !wide) slideIn(!!asked);
    H.shown = asked;
    tellScreen(name);
  }

  function toTop() {
    var se = document.scrollingElement || document.documentElement;
    if (se) se.scrollTop = 0;
  }

  /** 펼친 큰 메뉴 — 폰 · PC 모두 하나만. chosen = 사람이 골랐다 (이 탭 동안 기억) */
  function setOpen(key, chosen) {
    H.open = key || '';
    if (chosen) {
      H.touched = true;
      try {
        sessionStorage.setItem(OPEN_KEY, H.open);
      } catch {
        /* 저장 못 해도 이번 화면은 그대로 */
      }
    }
    document.querySelectorAll('#meHub [data-menu]').forEach(function (li) {
      var on = li.getAttribute('data-menu') === H.open;
      li.classList.toggle('is-open', on);
      var b = li.querySelector('[data-menu-toggle]');
      if (b) b.setAttribute('aria-expanded', String(on));
    });
  }

  /**
   * 메뉴에서 그 화면으로 — 그 화면이 든 큰 메뉴를 펼치고 기록을 하나 넣는다 (meFrom = 넣기 전 화면, '' 이면 메뉴).
   * replace = 구역 단추 — 같은 기록을 바꾼다 (뒤로 가기는 구역마다가 아니라 메뉴로)
   */
  function go(name, replace) {
    var from = askedScreen();
    var menu = menuOf(name);
    if (menu) setOpen(menu, true);
    if (name === from) return;
    try {
      if (replace) history.replaceState(history.state, '', '#' + name);
      else history.pushState({ meFrom: from }, '', '#' + name);
    } catch {
      location.hash = name;
      return;
    }
    apply();
    toTop();
  }

  /** 구역 단추 — 같은 기록 안에서, 폰 · 태블릿은 단추 차례대로 좌우에서 들어온다 */
  function goPart(name) {
    var from = askedScreen();
    var list = SUBS[rowKeyOf(name)] || [];
    if (!from || name === from) {
      go(name);
      return;
    }
    var dir = list.indexOf(name) > list.indexOf(aliasOf(from)) ? 1 : -1;
    H.shown = name; // apply 의 화면 바꾸기 움직임 대신 아래 좌우 움직임
    go(name, true);
    var M = motion();
    var el = $('mePane');
    if (M && el && !isWide())
      M.enter(el, { transform: 'translateX(' + dir * 28 + 'px)', opacity: 0.3 });
  }

  /** 「‹ 마이페이지」 — 메뉴에서 왔으면 뒤로, 아니면(알림 · 새로 고침) 이 기록을 메뉴로 바꾼다 */
  function backToHub(e) {
    if (e) e.preventDefault();
    var menu = menuOf(askedScreen());
    if (menu) setOpen(menu, true); // 돌아온 메뉴에서 그 화면이 든 큰 메뉴를 펼쳐 둔다
    var st = history.state;
    if (st && typeof st === 'object' && st.meFrom === '') {
      history.back(); // popstate → apply
      return;
    }
    try {
      history.replaceState(null, '', location.pathname + location.search);
    } catch {
      /* 그래도 메뉴를 보인다 */
    }
    apply();
    toTop();
  }

  /** 누름 — 새 탭 · 다른 단추로 누르면 브라우저에 맡긴다 */
  function plainClick(e) {
    return !(e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);
  }

  function onHubClick(e) {
    var t = e.target && e.target.closest ? e.target.closest('[data-menu-toggle]') : null;
    if (t) {
      var key = t.getAttribute('data-menu-toggle');
      setOpen(H.open === key ? '' : key, true);
      // 펼친 하위 줄이 위에서 차례로 내려온다
      var M = motion();
      var menu = t.closest('[data-menu]');
      var subs =
        H.open === key && menu ? menu.querySelectorAll('li[data-me-item]:not([hidden])') : [];
      if (M)
        [].forEach.call(subs, function (li, i) {
          M.enter(li, { transform: 'translateY(-6px)', opacity: 0.2 }, i * 28);
        });
      return;
    }
    // 큰 메뉴 이름 — 그 대시보드
    var d = e.target && e.target.closest ? e.target.closest('[data-me-dash]') : null;
    if (d) {
      go('dash-' + d.getAttribute('data-me-dash'));
      return;
    }
    var a = e.target && e.target.closest ? e.target.closest('a[data-me-go]') : null;
    if (!a || !plainClick(e)) return;
    e.preventDefault();
    go(a.getAttribute('data-me-go'));
  }

  /** 하위 화면 안 — 구역 단추 · 대시보드 칸 */
  function onPaneClick(e) {
    var a =
      e.target && e.target.closest ? e.target.closest('a[data-me-part], a[data-me-go]') : null;
    if (!a || !a.closest('#meParts, #meDash') || !plainClick(e)) return;
    e.preventDefault();
    if (a.hasAttribute('data-me-part')) goPart(a.getAttribute('data-me-part'));
    else go(a.getAttribute('data-me-go'));
  }

  function onPop(e) {
    var Shell = window.SeganShell;
    if (Shell && Shell.sheet && Shell.sheet.isSheetState(e && e.state)) return; // 시트 표시 칸 (segan/shell.js)
    apply();
  }

  /** 로그인 안내의 로그인 단추 — 하위 화면 주소(#partner · 알림의 #partner-consults · #as 등)로 왔으면 그 # 로 돌아온다 */
  function keepHashOnGate() {
    var name = askedScreen();
    if (!name) return;
    var a = document.querySelector('[data-auth-view="signed-out"] a.sg-btn');
    if (a)
      a.setAttribute(
        'href',
        '../login.html?redirect=' + encodeURIComponent('segan/me.html#' + name)
      );
  }

  /**
   * 메뉴 링크 손질 — data-role-link 는 SeganShell.ROLE_LINKS 의 그 key 주소 (플래너 — 한 곳에서 정한다),
   * data-desktop-tab 은 PC 브라우저에서만 새 탭 (플래너 · PC 관리자 화면 — SeganShell.desktopTab)
   */
  function hubLinks() {
    var links = (window.SeganShell && window.SeganShell.ROLE_LINKS) || [];
    document.querySelectorAll('#meHub a[data-role-link]').forEach(function (a) {
      for (var i = 0; i < links.length; i++)
        if (links[i].key === a.getAttribute('data-role-link'))
          a.setAttribute('href', links[i].href);
    });
    linkTargets($('meHub'));
  }

  /** 오늘 작업 — GET /work/me 요약 (js/mypage-work.js 의 건수 · 다음 작업 글) */
  function workLines(me) {
    var W = window.DadamMyPageWork;
    var w = (me && me.worker) || {};
    if (!W) return [];
    if (w.status === 'approved' || w.status === 'suspended') {
      var c = W.summaryCounts(me);
      var lines = [
        '예정 · 진행 ' +
          c.mine +
          '건 · 보완요청 ' +
          c.revision +
          '건 · 새 소식 ' +
          c.newEvents +
          '건' +
          (w.status === 'suspended' ? '' : ' · 모집중 ' + c.open + '건'),
      ];
      if (w.status === 'suspended') lines.push(W.SUSPENDED_NOTE);
      var job = me.next_job;
      var next = TEXT.noJob;
      if (job && typeof job === 'object') next = W.nextJobText(job);
      else if (c.mine > 0) next = TEXT.seeMine;
      lines.push('다음 작업 ' + next);
      return lines;
    }
    if (w.status === 'pending') return [TEXT.pending];
    if (w.status === 'rejected') return [TEXT.rejected];
    return [];
  }

  function renderWork(roles) {
    var card = $('meWork');
    if (!card) return;
    var me = roles && roles.workMe;
    card.hidden = !me;
    if (!me) return;
    var link = (window.SeganShell && window.SeganShell.ROLE_LINKS) || [];
    for (var i = 0; i < link.length; i++)
      if (link[i].group === 'work') card.setAttribute('href', link[i].href);
    try {
      $('meWorkBody').innerHTML = workLines(me)
        .map(function (t) {
          return '<span class="me-work-line">' + esc(t) + '</span>';
        })
        .join('');
    } catch {
      $('meWorkBody').innerHTML = ''; // 모양이 틀린 응답 — 제목 · 링크만
    }
  }

  /**
   * 하위 줄을 보이나 — 화면 줄(data-me-go)은 그 화면을 열 수 있을 때, 페이지 줄은 판정으로.
   * v = viewer(), roles = 셸 판정, ledger = segan/books.js ledgerKind ('book' · 'upload' · '')
   */
  function rowOn(key, v, roles, ledger) {
    var pr = shown('partnerProjects');
    // 견적 ~ 설치 — 단계로 거를 프로젝트를 읽었을 때 (본사 구성원은 업체 프로젝트가 없다)
    var staged = !v.platform && (v.member ? pr : shown('meProjectSection'));
    switch (key) {
      // 프로젝트 관리
      case 'pj-consult':
        return !v.platform && (v.member ? available('p-consult') : true);
      case 'pj-deal': // 견적 · 계약 (· 수금 · 고객) — 업체는 그 화면 가운데 하나라도 열렸을 때, 고객은 내 프로젝트를 읽었을 때
        return v.member ? !v.platform && SUBS['pj-deal'].some(available) : staged;
      case 'pj-design':
      case 'pj-make':
      case 'pj-install':
        return staged;
      case 'pj-planner': // 설계 화면이 없고 플래너를 쓰면 (본사 · 관리자) — 설계 = 플래너
        return roles.planner === true && !staged;
      case 'pj-as':
        if (v.platform) return false;
        if (!v.member) return shown('meProjectSection') || shown('meAsSection');
        // 영업 사원 업체(Manager 등급)의 A/S 는 아직 「준비 중」 글뿐이라 줄을 내지 않는다 (2026-11-23 대표님)
        return v.factory && shown('as');
      // 휴지통 — 프로젝트 목록을 보는 업체 구성원, 칸을 읽었을 때만 (segan/trash.js)
      case 'pj-trash':
        return v.member && !v.platform && available('p-trash');
      // 구매 · 재고 — 준비 중 (Expert 이상 · 공장)
      case 'stock-board':
      case 'stock-scrap':
      case 'stock-hardware':
        return v.factory && !v.platform;
      // 입출고 · 발주 — 읽혔을 때만 (segan/stock-moves.js · segan/stock-orders.js)
      case 'stock-moves':
      case 'stock-orders':
      case 'stock-needs':
        return v.factory && !v.platform && available(key);
      // 거래처 · 공급처 — 읽혔을 때만 (대표 · 실장). 못 쓰는 관리자에게는 PC 화면 줄 하나
      case 'counterparties':
        return v.factory && !v.platform && available(key);
      // 철물 · 부속 카탈로그 — 플래너를 쓰는 팩토리(자기 카탈로그 — Manager 도, 2026-11-20 사장님 「카탈로그 메뉴 사용」) ·
      // 본사 구성원(팩토리를 골라 본다), 읽혔을 때만 (segan/part-catalog.js)
      case 'part-catalog':
        return (v.factory || v.platform || CATALOG_PLANS.indexOf(v.plan) >= 0) && available(key);
      case 'hq-counterparties':
        return roles.admin === true && !rowOn('counterparties', v, roles, ledger);
      // 회계 — 장부를 열면 (본사 대표 · 실장은 본사 장부), 설정 · 영수증 올리기는 업체만
      case 'lg-board':
      case 'lg-sales':
      case 'lg-buys':
      case 'lg-photos':
      case 'lg-report':
        return ledger === 'book';
      case 'lg-settings':
        return ledger === 'book' && !v.platform;
      case 'lg-upload':
        return ledger === 'upload' && !v.platform;
      // 인사 — Agent 대표 · 실장 · 다담 공장
      case 'staff':
        return v.people && available(key);
      // 작업 분배 줄은 뺐다 (2026-11-23 대표님) — 담당자는 프로젝트 한 건 화면에서
      case 'assign':
        return false;
      // 근무 일정 — 대표 · 실장 · 공장에게는 늘(못 읽으면 준비 중), 그 밖의 구성원에게는 읽혔을 때 (segan/work-shifts.js)
      case 'schedule':
        return v.people || shown('workShifts');
      // 작업자 — 대표 · 실장에게는 늘(못 읽으면 준비 중), 그 밖의 구성원에게는 읽혔을 때 (segan/company-workers.js)
      case 'workers':
        return !v.hq && (v.people || shown('companyWorkers'));
      // 다담 공장 작업자 — 작업자 연결(구성원) 이나 공장 배정(대표 · 실장 · 관리자, segan/production-workers.js)을 읽은 때만
      case 'workers-hq':
        return v.people && v.hq && available(key);
      // 플랫폼 › 등록 업체 — 본사 대표 · 실장 (칸을 연 때만)
      case 'companies':
        return v.platform && available(key);
      // 플랫폼 › 설계 · 학습 점검 — 본사 대표 · 실장 (칸을 연 때만)
      case 'hq-design-check':
        return v.platform && available(key);
      // 플랫폼 › 시공사례 고르기 — 본사 대표 · 실장 · 사이트 관리자 (칸을 연 때만)
      case 'hq-collection':
        return (v.platform || roles.admin === true) && available(key);
      // 플랫폼 › 사업자등록증 확인 — 본사 대표 · 실장 · 사이트 관리자 (칸을 연 때만)
      case 'hq-biz-cert':
        return (v.platform || roles.admin === true) && available(key);
      // 플랫폼 › 팩토리 평가 — 사이트 관리자, 읽혔을 때만. 못 읽은 관리자에게는 PC 화면 줄 하나
      case 'partner-eval':
        return roles.admin === true && available(key);
      case 'hq-eval':
        return roles.admin === true && !rowOn('partner-eval', v, roles, ledger);
      // 플랫폼 › 완료 보고 — 사이트 관리자, 읽혔을 때만. 못 읽은 관리자에게는 PC 화면 줄 하나
      case 'done-reports':
        return roles.admin === true && available(key);
      case 'hq-done':
        return roles.admin === true && !rowOn('done-reports', v, roles, ledger);
      // 플랫폼 › A/S 현황 — 사이트 관리자, 읽혔을 때만. 못 읽은 관리자에게는 PC 화면 줄 하나
      case 'as-status':
        return roles.admin === true && available(key);
      case 'hq-as':
        return roles.admin === true && !rowOn('as-status', v, roles, ledger);
      // 카탈로그 › 가전 카탈로그 — 팩토리 · 본사 구성원 · 사이트 관리자, 칸이 열렸을 때만 (보기 · 찾기 — 2026-11-20)
      case 'appliances':
        return (roles.admin === true || v.member || v.platform) && available(key);
      // 기준정보 › 가전 모델 관리 — 사이트 관리자, PC 화면 (넣기 · 고치기 · 사진 가져오기)
      case 'hq-appliances':
        return roles.admin === true;
      // 기준정보 › 시공사례 — 사이트 관리자, 칸이 열렸을 때만 (보기 · 찾기). 못 연 관리자에게는 PC 화면 줄 하나
      case 'gallery-list':
        return roles.admin === true && available(key);
      case 'hq-gallery':
        return roles.admin === true && !rowOn('gallery-list', v, roles, ledger);
      // 기준정보 › 참고 이미지 — 사이트 관리자, 칸이 열렸을 때만 (보기 · 찾기). 못 연 관리자에게는 PC 화면 줄 하나
      case 'ref-images':
        return roles.admin === true && available(key);
      case 'hq-refs':
        return roles.admin === true && !rowOn('ref-images', v, roles, ledger);
      // 내 계정
      case 'partner':
      case 'likes':
      case 'consult-notes':
      case 'notify':
        return available(key);
      case 'renders':
      case 'billing':
      case 'activity':
      case 'settings':
        return true;
      default:
        return false;
    }
  }

  /** 관리자 줄 — data-need admin (is_admin) */
  function needOn(need, roles) {
    return need === 'admin' && roles.admin === true;
  }

  /** 메뉴 줄 · 큰 메뉴 · 묶음을 지금 칸 상태에 맞춘다 (모듈이 칸을 열고 닫을 때마다) */
  function sync() {
    dropSoon();
    if (!H.on) return;
    var v = viewer();
    var roles = H.roles || {};
    var B = window.SeganBooks;
    var ledger = B && B.state ? B.state.ledgerKind : '';
    // 다 읽기 전 — 지난번에 보이던 줄 · 큰 메뉴 · 수는 그대로 둔다 (모듈이 하나씩 끝날 때마다 줄이 띄엄띄엄 나오지 않게).
    //   업체 판정이 지난번과 다르면 버린다 (다른 업체 · 직책으로 바뀐 계정)
    if (H.kept && (H.loaded || (H.partnerKnown && !keptFits(v)))) H.kept = null;
    var kept = H.kept;
    var staff = v.member || v.platform || (!H.partnerKnown && !!kept && kept.staff === true);
    document.querySelectorAll('#meHub li[data-me-item]').forEach(function (li) {
      var need = li.getAttribute('data-need');
      var key = li.getAttribute('data-me-item');
      var on = need ? needOn(need, roles) : rowOn(key, v, roles, ledger);
      li.hidden = !(on || (!need && !!kept && kept.rows.indexOf(key) >= 0));
      // 재고 줄 — 화면이 열렸으면 「준비 중」 흐림을 뗀다 (segan/stock.js)
      if (own(STOCK_PARTS, key)) {
        var link = li.querySelector('a.sg-row');
        if (link) link.classList.toggle('me-row-soon', !shown(STOCK_PARTS[key]));
      }
    });
    // 프로젝트 관리 — 고객에게는 「제작」 (data-customer), 업체 · 본사는 「생산」. 이름 칸(data-row-label)만 바꾼다 — 옆의 수는 그대로
    document.querySelectorAll('#meHub a[data-customer]').forEach(function (a) {
      var name = a.querySelector('[data-row-label]') || a;
      if (!a.hasAttribute('data-label')) a.setAttribute('data-label', name.textContent);
      name.textContent = a.getAttribute(staff ? 'data-label' : 'data-customer');
    });
    paintCounts(v, kept);
    // 새로 생긴 일 — 프로젝트 목록이 바뀌면 할 일 표도 맞춘다 (글이 바뀔 때만 다시 그린다 — segan/inbox.js)
    if (window.SeganInbox && typeof window.SeganInbox.render === 'function')
      window.SeganInbox.render();
    // 내 계정 › 내 팩토리 — 업체 이름, 업체가 없으면 「팩토리로 시작하기」 (2026-12-04 — 신청을 기다리는 화면은 없다)
    var p = partnerOf();
    var label = $('mePartnerLabel');
    if (label)
      label.textContent = p.view === 'start' ? TEXT.start : salesSpace() ? TEXT.salesSpace : TEXT.factory;
    var head = $('mePartnerTitle');
    if (head) head.textContent = salesSpace() ? TEXT.salesSpace : TEXT.factory;
    var val = $('mePartnerVal');
    if (val)
      val.textContent =
        p.view === 'company' && p.me.company && p.me.company.name ? p.me.company.name : '';
    // 내 정보 — 업체 이름 · 내 역할
    var co = $('meCompany');
    if (co) {
      var t = v.company
        ? [v.company.name, ROLE_NAME[v.role] || ''].filter(Boolean).join(' · ')
        : v.hq
          ? '다담 공장'
          : v.platform
            ? '다담 본사'
            : '';
      co.textContent = t;
      co.hidden = !t;
    }
    // 큰 메뉴 — 보이는 하위 줄이 없으면 감춘다 (하위 줄 없는 메뉴는 그 칸을 모듈이 하나라도 열었을 때만), 묶음도 같게
    document.querySelectorAll('#meHub [data-menu]').forEach(function (m) {
      var key = m.getAttribute('data-menu');
      var none = own(MENU_PARTS, key)
        ? !MENU_PARTS[key].some(shown)
        : !m.querySelector('li[data-me-item]:not([hidden])');
      m.hidden = none && !(!!kept && kept.menus.indexOf(key) >= 0);
    });
    GROUPS.forEach(function (id) {
      var g = $(id);
      if (g) g.hidden = !g.querySelector('[data-menu]:not([hidden])');
    });
    // 업무 머리글 — 업체 · 본사 구성원에게만 (고객은 프로젝트 관리 하나라 머리글 없이)
    var wt = $('meGroupWorkTitle');
    if (wt) wt.hidden = !staff;
    // 펼칠 큰 메뉴 — 사람이 고르기 전에는 지금 화면이 든 큰 메뉴(없으면 처음 보이는 것), 고른 메뉴가 사라졌으면 처음 것
    var first = document.querySelector('#meHub .me-group:not([hidden]) [data-menu]:not([hidden])');
    var cur = menuEl(H.open);
    if (!H.touched || (H.open && (!cur || cur.hidden))) {
      var here = menuEl(menuOf(askedScreen() || (isWide() ? defaultScreen() : '')));
      H.open =
        here && !here.hidden
          ? here.getAttribute('data-menu')
          : first
            ? first.getAttribute('data-menu')
            : '';
    }
    setOpen(H.open, false);
    apply();
  }

  /** 미뤄 둔 메뉴 맞추기를 거둔다 — 지금 맞추니까 */
  function dropSoon() {
    var t = H.syncId;
    if (!t) return;
    H.syncId = null;
    if (t.raf && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(t.id);
    else clearTimeout(t.id);
  }

  /**
   * 메뉴를 곧 맞춘다 — 다음 그림 한 번에 모아서. 모듈 서른여 개가 따로 끝나도 한 프레임에 한 번만 맞춘다
   * (2026-12-08 대표님 「마이페이지 들어오면 버벅거림」 — 끝날 때마다 메뉴 전체를 다시 맞추던 것).
   */
  function syncSoon() {
    if (H.syncId) return;
    var run = function () {
      H.syncId = null;
      sync();
    };
    var raf = !document.hidden && typeof window.requestAnimationFrame === 'function';
    H.syncId = raf
      ? { raf: true, id: window.requestAnimationFrame(run) }
      : { raf: false, id: setTimeout(run, 0) };
  }

  /** 화면을 한 번 그린 뒤에 — 쉴 때를 아는 브라우저는 쉴 때, 아니면 다음 그림 뒤 */
  function afterPaint(fn) {
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(fn, { timeout: 1500 });
      return;
    }
    if (!document.hidden && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(function () {
        setTimeout(fn, 0);
      });
      return;
    }
    setTimeout(fn, 0);
  }

  /** 지금 보는 사람의 업체 — 지난번 메뉴가 같은 업체 · 직책 것인지 가린다 */
  function coKey(v) {
    return v.company ? String(v.company.id || v.company.name || 'co') : v.hq ? 'hq' : v.platform ? 'platform' : '';
  }

  function keptFits(v) {
    var k = H.kept;
    return !!k && k.co === coKey(v) && k.role === (v.role || '');
  }

  /** 지난번 메뉴 줄 · 수 — 같은 사람 것만 (모양이 틀리면 없는 것으로) */
  function readHub(session) {
    try {
      var k = JSON.parse(window.localStorage.getItem(HUB_KEY) || 'null');
      var uid = session && session.user ? session.user.id : '';
      if (!k || typeof k !== 'object' || !uid || k.uid !== uid) return null;
      if (!Array.isArray(k.rows) || !Array.isArray(k.menus)) return null;
      if (!k.counts || typeof k.counts !== 'object') k.counts = {};
      return k;
    } catch {
      return null;
    }
  }

  /** 다 읽은 메뉴 모습을 적어 둔다 — 줄 이름 · 수뿐이다 (고객 이름 · 금액은 적지 않는다) */
  function saveHub() {
    if (!H.loaded || !H.session || !H.session.user) return;
    var v = viewer();
    var rows = [];
    var menus = [];
    var counts = {};
    document.querySelectorAll('#meHub li[data-me-item]').forEach(function (li) {
      if (li.hidden) return;
      var key = li.getAttribute('data-me-item');
      rows.push(key);
      var c = li.querySelector('[data-me-count]');
      var n = c ? c.getAttribute('data-n') : '';
      if (n) counts[key] = Number(n);
    });
    document.querySelectorAll('#meHub [data-menu]').forEach(function (m) {
      if (!m.hidden) menus.push(m.getAttribute('data-menu'));
    });
    var all = allCount(v); // 책갈피 「전체」의 수
    if (all !== null) counts[TAB_ALL] = all;
    try {
      window.localStorage.setItem(
        HUB_KEY,
        JSON.stringify({
          uid: H.session.user.id,
          co: coKey(v),
          role: v.role || '',
          staff: !!(v.member || v.platform),
          rows: rows,
          menus: menus,
          counts: counts,
        })
      );
    } catch {
      /* 적지 못해도 화면은 그대로 */
    }
  }

  /** 모듈이 칸을 열고 닫으면(hidden) · 업체 내용을 다시 그리면 메뉴를 맞춘다 */
  function watch() {
    // 목록이 바뀌면(프로젝트 만들기 · 상담 받기 · 못 받음) 왼쪽 줄의 수를 다시 센다 — 칸의 hidden 은 그대로라 아래 관찰로는 모른다
    [window.SeganPartnerProjects, window.SeganPartnerConsults].forEach(function (mod) {
      if (mod) mod.onChange = sync;
    });
    if (typeof MutationObserver !== 'function') return;
    var mo = new MutationObserver(sync);
    SECTIONS.concat(PARTNER_PARTS).forEach(function (id) {
      var el = $(id);
      if (el) mo.observe(el, { attributes: true, attributeFilter: ['hidden'] });
    });
    if ($('mePartner')) mo.observe($('mePartner'), { childList: true });
  }

  /** 로그인 뒤 한 번 — 메뉴를 그리고 주소 · 폭 · 칸 변화를 듣는다 */
  function initHub(auth) {
    H.on = true;
    H.roles = auth.roles || null;
    renderWork(H.roles);
    hubLinks();
    var kept = null;
    try {
      kept = sessionStorage.getItem(OPEN_KEY);
    } catch {
      kept = null;
    }
    H.touched = kept !== null; // 이 탭에서 전에 고른 큰 메뉴 ('' = 모두 접음)
    H.kept = readHub(auth.session);
    H.open = kept || '';
    var hub = $('meHub');
    if (hub && !hub.getAttribute('data-bound')) {
      hub.setAttribute('data-bound', '1');
      hub.addEventListener('click', onHubClick);
    }
    var pane = $('mePane');
    if (pane && !pane.getAttribute('data-bound')) {
      pane.setAttribute('data-bound', '1');
      pane.addEventListener('click', onPaneClick);
    }
    if ($('meDash')) $('meDash').hidden = false; // 대시보드 칸은 이 파일이 그린다 (보이기는 me-off 로)
    initTabs();
    var back = $('meBack');
    if (back && !back.getAttribute('data-bound')) {
      back.setAttribute('data-bound', '1');
      back.addEventListener('click', backToHub);
    }
    // 손잡이는 하나만 (스크립트를 다시 실어도 겹치지 않게)
    if (window.__seganMeOff) window.__seganMeOff();
    var mq = null;
    try {
      mq = typeof window.matchMedia === 'function' ? window.matchMedia(WIDE) : null;
    } catch {
      mq = null;
    }
    var onWide = function () {
      setOpen(H.open, false);
      apply();
    };
    // 화면을 떠날 때 — 그동안 바뀐 줄 · 수를 적어 둔다 (다음에 들어올 때 그 모습부터)
    var onHide = function () {
      if (document.hidden) saveHub();
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener('hashchange', apply);
    document.addEventListener('visibilitychange', onHide);
    if (mq && mq.addEventListener) mq.addEventListener('change', onWide);
    else if (mq && mq.addListener) mq.addListener(onWide);
    window.__seganMeOff = function () {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('hashchange', apply);
      document.removeEventListener('visibilitychange', onHide);
      if (mq && mq.removeEventListener) mq.removeEventListener('change', onWide);
      else if (mq && mq.removeListener) mq.removeListener(onWide);
    };
    watch();
    sync();
  }

  /** 모듈 하나를 다 읽으면 메뉴를 맞춘다 (상태만 바뀌는 것 — 회계 자격 · 업체 판정). 여럿이 잇달아 끝나면 한 번에 */
  function synced(p) {
    return Promise.resolve(p).then(function (v) {
      syncSoon();
      return v;
    });
  }

  async function start(auth) {
    var Partner = window.SeganPartner;
    if (!auth || !auth.session || !auth.sb || !$('meConsults')) {
      // me.html#partner · #partner-consults · #as 등 → 로그인 뒤 같은 화면
      keepHashOnGate();
      return;
    }
    H.sb = auth.sb;
    H.session = auth.session;
    bindLikes();
    initHub(auth);
    // 크레딧 통장 — 크레딧 줄과 업체 칸이 같은 값을 쓴다 (한 번만 묻는다)
    var M = window.SeganMake;
    var wallet = Promise.resolve(M && M.loadWallet ? M.loadWallet(auth.sb) : null).catch(
      function () {
        return null;
      }
    );
    var partner = Partner && Partner.load ? Partner.load(auth.sb, auth.session, wallet) : null;
    apply(); // 업체 칸이 ?failed=1 을 #partner 로 바꾼 뒤 — 그 화면부터
    var Consults = window.SeganPartnerConsults;
    var Books = window.SeganBooks;
    var Projects = window.SeganPartnerProjects;
    var Cal = window.SeganCalendar;
    var SiteMap = window.SeganSiteMap;
    var Push = window.SeganPush;
    var As = window.SeganAs;
    var Production = window.SeganProduction;
    var Factory = window.SeganFactoryRequests;
    var HqCo = window.SeganHqCompanies;
    var HqCheck = window.SeganHqDesignCheck;
    var HqColl = window.SeganHqCollection;
    var HqCert = window.SeganHqBizCert;
    var Eval = window.SeganPartnerEval;
    var Done = window.SeganDoneReports;
    var AsStat = window.SeganAsStatus;
    var Appl = window.SeganApplianceList;
    var Gal = window.SeganGalleryView;
    var Refs = window.SeganThemeImagesView;
    var Orders = window.SeganOrders;
    var Plan = window.SeganProductionPlan;
    var Workers = window.SeganProductionWorkers;
    var CoWorkers = window.SeganCompanyWorkers;
    var Settings = window.SeganProductionSettings;
    var Outsource = window.SeganOutsourceOrders;
    var Trash = window.SeganTrash;
    var Vendors = window.SeganCounterparties;
    var Stock = window.SeganStock;
    var Offcuts = window.SeganStockOffcuts;
    var Moves = window.SeganStockMoves;
    var Shifts = window.SeganWorkShifts;
    var POrders = window.SeganStockOrders;
    var Needs = window.SeganStockNeeds;
    var Parts = window.SeganPartCatalog;
    var Quotes = window.SeganQuotes;
    var Customers = window.SeganCustomers;
    var Numbers = window.SeganCompanyDashboard;
    var Inbox = window.SeganInbox;
    await Promise.all([
      synced(loadProjects(auth.session)),
      // 내 A/S 접수 — 업체 칸과 상관없다 (segan/as-requests.js)
      synced(As && As.loadMine ? As.loadMine(auth.sb, auth.session) : null),
      // 업체 › 상담 · 회계 · 알림 — 업체 칸이 읽은 /partner/me 로 가린다
      //   상담 = Expert · Agent 업체 · 다담 공장 구성원 (segan/partner-consults.js), 회계 = 대표 · 실장 (segan/books.js),
      //   프로젝트 = 다담 공장 · Manager · Expert · Agent 업체 구성원 (segan/partner-projects.js),
      //   알림 = 업체 구성원 · 본사 · 신청 중 (segan/push.js)
      Promise.resolve(partner).then(function () {
        H.partnerKnown = true;
        sync();
        var me = Partner && Partner.state ? Partner.state.me : null;
        var admin = { admin: !!(auth.roles && auth.roles.admin) };
        var run = function (job) {
          var mod = job[0];
          if (!mod || !mod.load) return synced(null);
          return synced(
            job.length > 1
              ? mod.load(auth.sb, auth.session, me, job[1])
              : mod.load(auth.sb, auth.session, me)
          );
        };
        // 먼저 — 메뉴 줄의 수 · TODAY WORK · 프로젝트 관리 화면이 쓰는 것 (FIRST_SCREENS)
        var first = [
          // 상담 = Expert · Agent 업체 · 다담 공장 구성원 (segan/partner-consults.js)
          [Consults],
          // 프로젝트 = 다담 공장 · Manager · Expert · Agent 업체 구성원 (segan/partner-projects.js)
          [Projects],
          // 수주 · 수금 = 프로젝트를 보는 사람과 같다, 금액은 대표 · 실장 (segan/orders.js — 계약 · 수금 화면)
          [Orders],
          // 견적서 = 프로젝트를 가지는 업체 구성원 (segan/quotes.js — 영업 › 견적 화면)
          [Quotes],
          // 고객 = 프로젝트를 가지는 업체 구성원, 고치기는 대표 · 실장 (segan/customers.js — 영업 › 고객 화면)
          [Customers],
          // 진행 현황 = 프로젝트를 가지는 업체의 대표 · 실장 (segan/company-dashboard.js — 프로젝트 관리 대시보드)
          [Numbers],
          // 새로 생긴 일 = 프로젝트를 가지는 업체 구성원 (segan/inbox.js — TODAY WORK: 할 일 · 소식)
          [Inbox],
          // 업무 달력 = 프로젝트를 보는 사람과 같다 (segan/calendar.js — TODAY WORK)
          [Cal],
          // 설치 · A/S 지도 + 표 = 업무 달력 · A/S함을 보는 사람 (segan/site-map.js — 설치 · A/S 화면)
          [SiteMap],
          // A/S함 = 다담 공장 · Expert · Agent 구성원 (segan/as-requests.js)
          [As],
          // 제작 의뢰 = Manager 등급 업체 구성원 (segan/production-requests.js),
          // 제작 의뢰함 = 다담 공장 · Expert · Agent 구성원 (segan/factory-requests.js)
          [Production],
          [Factory],
        ];
        // 나중 — 첫 화면을 그린 뒤 쉴 때 (그 화면을 먼저 열면 그때 바로 — apply)
        var later = [
          // 회계 = 대표 · 실장 (segan/books.js)
          [Books],
          // 생산 계획 = 다담 공장 구성원 (segan/production-plan.js — 생산 › 생산 계획 화면)
          [Plan],
          // 작업자 = 다담 공장 대표 · 실장 · 관리자 (segan/production-workers.js — 인사 › 작업자 화면)
          [Workers],
          // 작업자 연결 · 초대 = 다담 공장 · Agent 업체 구성원, 바꾸기는 대표 · 실장 (segan/company-workers.js — 인사 › 작업자)
          [CoWorkers],
          // 외주 발주 = 다담 공장 · Expert · Agent 업체 구성원 (segan/outsource-orders.js — 생산 › 외주 발주 화면)
          [Outsource],
          // 휴지통 = 프로젝트 목록을 보는 업체 구성원 (segan/trash.js — 프로젝트 관리 › 휴지통 화면)
          [Trash],
          // 거래처 · 공급처 = 다담 공장 · Expert · Agent 업체의 대표 · 실장 (segan/counterparties.js — 구매 · 재고 › 거래처 · 공급처 화면)
          [Vendors],
          // 재고(기본 자재 · 철물) = 다담 공장 · Expert · Agent 업체 구성원 (segan/stock.js — 구매 · 재고 › 기본 자재 · 철물 화면)
          [Stock],
          // 자투리 자재 = 재고와 같은 사람 (segan/stock-offcuts.js — 구매 · 재고 › 자투리 자재 화면)
          [Offcuts],
          // 입출고 · 재고 한눈에 = 재고와 같은 사람, 읽기만 (segan/stock-moves.js — 구매 · 재고 › 입출고 · 대시보드)
          [Moves],
          // 근무 일정 = 다담 공장 · Agent 업체 구성원, 적는 것은 대표 · 실장 (segan/work-shifts.js — 인사 › 근무 일정)
          [Shifts],
          // 구매 발주 = 재고와 같은 사람, 적기 · 취소는 대표 · 실장 (segan/stock-orders.js — 구매 · 재고 › 발주)
          [POrders],
          // 작업 자재 = 재고와 같은 사람, 짝 정하기는 대표 · 실장 (segan/stock-needs.js — 구매 · 재고 › 작업 자재)
          [Needs],
          // 철물 · 부속 카탈로그 = 다담 공장 · Manager 이상 팩토리 · 본사 구성원, 고치기는 대표 · 실장 (segan/part-catalog.js — 카탈로그 › 철물 · 부속 카탈로그)
          [Parts],
          // 생산 설정 = 다담 공장 · 협력업체의 대표 · 실장 (segan/production-settings.js — 생산 › 생산 설정 화면)
          [Settings],
          // 등록 업체 = 다담 본사 구성원 (segan/hq-companies.js — 서버가 대표 · 실장만)
          [HqCo],
          // 설계 · 학습 점검 = 다담 본사 구성원 (segan/hq-design-check.js — 서버가 대표 · 실장만)
          [HqCheck],
          // 시공사례 고르기 = 다담 본사 구성원 · 사이트 관리자 (segan/hq-collection.js — 서버가 대표 · 실장 · 관리자만)
          [HqColl, admin],
          // 사업자등록증 확인 = 다담 본사 구성원 · 사이트 관리자 (segan/hq-biz-cert.js — 서버가 대표 · 실장 · 관리자만)
          [HqCert, admin],
          // 팩토리 평가 = 사이트 관리자 (segan/partner-eval.js — 플랫폼 › 팩토리 평가 화면)
          [Eval, admin],
          // 완료 보고 = 사이트 관리자 (segan/done-reports.js — 플랫폼 › 완료 보고 화면)
          [Done, admin],
          // A/S 현황 = 사이트 관리자 (segan/as-status.js — 플랫폼 › A/S 현황 화면)
          [AsStat, admin],
          // 가전 카탈로그 = 팩토리 · 본사 구성원 · 사이트 관리자 (segan/appliance-list.js — 카탈로그 › 가전 카탈로그 화면, 열었을 때 읽는다)
          [
            Appl,
            {
              admin: admin.admin,
              member: !!(me && (me.company || me.hq_member === true || me.platform_member === true)),
            },
          ],
          // 시공사례 = 사이트 관리자 (segan/gallery-view.js — 기준정보 › 시공사례 화면, 열었을 때 읽는다)
          [Gal, admin],
          // 참고 이미지 = 사이트 관리자 (segan/theme-images-view.js — 기준정보 › 참고 이미지 화면, 열었을 때 읽는다)
          [Refs, admin],
          // 알림 = 업체 구성원 · 본사 · 신청 중 — 작업자도 알림 칸, 셸의 작업 탭 판정을 그대로 넘긴다 (segan/push.js)
          [Push, { worker: !!(auth.roles && auth.roles.worker) }],
        ];
        var firstDone = Promise.all(first.map(run));
        var laterDone = new Promise(function (resolve) {
          var started = false;
          H.loadRest = function () {
            if (started) return;
            started = true;
            H.loadRest = null;
            resolve(Promise.all(later.map(run)));
          };
        });
        // 프로젝트 관리 밖의 화면으로 들어왔다 — 나누지 않고 함께 읽는다. 아니면 먼저 것이 끝나고 화면을 그린 뒤에
        var asked = askedScreen();
        if (asked && FIRST_SCREENS.indexOf(asked) < 0) H.loadRest();
        var rest = function () {
          afterPaint(function () {
            if (H.loadRest) H.loadRest();
          });
        };
        firstDone.then(rest, rest);
        return Promise.all([firstDone, laterDone]);
      }),
      loadConsults(auth.sb, auth.session),
      loadPlan(auth.sb, auth.session, wallet),
    ]);
    H.loaded = true;
    H.partnerKnown = true;
    sync();
    saveHub();
  }

  var api = {
    SCREENS: SCREENS,
    ALIAS: ALIAS,
    SUBS: SUBS,
    TONE: TONE,
    MENU_STAGES: MENU_STAGES,
    menuStage: menuStage,
    defOf: defOf,
    viewer: viewer,
    TEXT: TEXT,
    state: H,
    available: available,
    apply: apply,
    go: go, // 다른 화면으로 (기록 하나) — 업무 달력의 「작업 배정」이 프로젝트 관리 화면으로 넘어갈 때 (segan/partner-projects.js openWork)
    CONSULT_STATUS: CONSULT_STATUS,
    SUB_STATUS: SUB_STATUS,
    PROJECT_STAGES: PROJECT_STAGES,
    PROJECT_STATUS: PROJECT_STATUS,
    PAY_STAGE: PAY_STAGE,
    subLabel: subLabel,
    nextPayment: nextPayment,
    likes: LK,
    loadLikes: loadLikes,
    projectHtml: projectHtml,
  };
  window.SeganMe = api;
  api.ready = (
    window.SeganShell && window.SeganShell.ready ? window.SeganShell.ready : Promise.resolve(null)
  ).then(start);
})();
