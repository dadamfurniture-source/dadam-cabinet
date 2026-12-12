/* ============================================================
   segan/factory-requests.js — 「내 정보 › 업체 › 제작 의뢰함」 (segan/me.html#factory-requests)

   2026-11-08 제작 의뢰: 다담 본사가 추천한 팩토리 가운데 Manager 업체가 고른 곳에 의뢰가 온다.
   고른 때부터 24시간 안에 미리 받기 · 못 받음 (답이 없으면 1분 cron 이 답 없음으로 돌려보내고 본사가 다시 추천).
   2026-12-02 대표님 「제작에서 먼저 받아 볼수 있고, 계약금을 받고, 영업사원이 제작 시작(계약금 완료) 시동 걸면 제작 의뢰」 (DB 0088):
   미리 받으면 「제작 대기」 — 미리 보기 설계를 먼저 열어 본다 (기한 없음 · 며칠째인지만 적는다 · 못 받게 되면 못 받음으로 돌려보낸다).
   의뢰한 업체가 계약금을 받고 제작을 시작하면 이 팩토리에 — 고객(의뢰한 Manager 업체) · 새 프로젝트 · 간편 플래너 설계 사본 (사진은 오지 않는다).

   누가 보나  팩토리 풀의 구성원 — 다담 공장 구성원(hq_member) · Expert · Agent 협력업체 구성원
             (워커 distribution/rules.js POOL_PLANS — 추천받을 수 있는 곳). account-api GET /partner/me 로 가린다.
             ★ company.plan(등급)과 company.role(직책 — manager 는 실장)은 다르다.
             목록은 구성원 모두, 받기 · 못 받음은 서버 응답의 can_act(대표 · 실장)와 줄마다 can_act(답 기다림 · 기한 안).
             의뢰가 없어도 빈 칸을 보인다 (추천받을 수 있는 곳이라).
             segan/me.js 가 업체 칸을 읽은 뒤 SeganFactoryRequests.load(sb, session, partnerMe) 를 부른다.
             다담 공장 구성원이면 이 칸을 그렸을 때 업체 칸(#partner)을 연다.
   서버      workflow-api (본인 토큰 · 응답은 { success, data } · 오류는 { success:false, message, code })
               GET  /factory/production-requests             { ready, can_act, items[] } — 우리에게 온 의뢰(고른 줄만)
               POST /factory/production-requests/:id/accept  미리 받기 → { request_id, status: 'held', preview_draft_id }
                                                             (DB 0088 전에는 받기 → status 'accepted' · project_id · draft_id.
                                                              다시 누르면 빠진 미리 보기 · 설계 사본만 다시 만든다)
               POST /factory/production-requests/:id/decline { reason? } 못 받음 (답 기다림 · 제작 대기 — 줄의 can_decline)
               POST /factory/production-requests/:id/stage   { stage } 진행 단계 (받은 의뢰 — 줄의 can_stage · next_stages)
               POST /factory/production-requests/:id/report/photo  본문 = 사진 (JPEG) → { photo_path }
               POST /factory/production-requests/:id/report  { note?, photos } 완료 보고 (줄의 can_report)
   화면      답할 의뢰(답 기다림 · 기한 안)가 먼저 — 답 기한 · 남은 시간, 미리 받기 · 못 받음.
             제작 대기 — 미리 받은 의뢰. 「미리 보기 설계 열기」(줄의 preview_draft_id → 플래너) · 못 받음.
             못 받음은 그 자리에서 사유 칸이 열린다 (적지 않아도 된다). 사유는 다담 본사만 본다 — 의뢰한 업체에는 가지 않는다
               (워커 production-requests/manager.js 는 사유를 싣지 않는다).
             제작 중 — 받은 의뢰 가운데 완료 보고 전 (2026-12-04 4차 — 줄에 work_stage 칸이 없는 옛 서버면 지난 의뢰로).
             지난 의뢰 — 받음(프로젝트 보기) · 못 받음 · 답 없음 · 거둠(의뢰한 업체가 거뒀다). 의뢰 내용(메모 · 설계)은
               서버가 답 기다림 · 제작 대기 · 받은 의뢰만 준다.
             받은 의뢰의 진행 단계 (2026-12-03 대표님 답 — 전체 워크플로우 3차, DB 0097. 워커 production-requests/stage.js):
               받은 팩토리가 설치까지 한다. 「받음 · 생산 중 · 출고 · 설치 완료 · 완료 보고」 단계 막대 + 마지막으로 바뀐 때.
               고객 이름 · 전화 · 설치 주소(제작 시작 뒤 서버가 줄 때만 — 화면에만 그리고 주소 · 저장소 · 기록에 남기지 않는다),
               설치 날은 영업 사원이 정한다 (읽기만 — 고객 확인함 · 변경 요청함).
               단계 단추(대표 · 실장, next_stages 마다 — 앞으로만, 건너뛰기 됨)는 그 자리에서 한 번 묻는다.
               완료 보고 올리기(can_report) — 메모 · 사진(긴 변 2048 JPEG 로 줄여 한 장씩) → 영업 사원 · 고객에게 보인다.
               DB 0097 전 서버면(단계 칸이 비었다) 예전 그대로.
   못 읽으면  처음(403 · 404 · 오류 · 끊김 · ready false — DB 0050 전) → 칸째 감춘다.
   알림      새 제작 의뢰 알림이 me.html#factory-requests 를 연다 (워커 push/messages.js FACTORY_REQUESTS_URL).
             앱이 열린 채 주소의 # 만 바뀌면 목록을 다시 읽고 내려간다.
   ============================================================ */
/* global window, document, fetch, location, setInterval */
(function () {
  'use strict';

  var POOL_PLANS = ['expert', 'agent']; // 추천받는 협력업체 등급 (companies.plan) — 워커 distribution/rules.js POOL_PLANS
  var MEMBER_ROLES = ['owner', 'manager', 'staff']; // 구성원 직책 (company.role — manager 는 실장)
  var HASH = '#factory-requests';
  var REASON_MAX = 500; // 워커 production-requests/common.js REASON_MAX
  var OFFER_TTL_HOURS = 24; // 워커 OFFER_TTL_HOURS
  var TICK_MS = 30000;
  var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var REPORT_NOTE_MAX = 500; // 워커 order-reports.js NOTE_MAX
  var REPORT_PHOTOS_MAX = 10; // 워커 order-reports.js PHOTOS_MAX
  var UP_EDGE = 2048; // 사진 긴 변 — 넘으면 줄여 올린다 (segan/project-sheet.js 와 같다)
  var UP_PIXELS = 3600000; // 서버가 받는 화소 수(375만)보다 조금 작게
  var UP_BYTES = 4 * 1024 * 1024;
  var WEEK = ['일', '월', '화', '수', '목', '금', '토'];

  // 받은 의뢰의 진행 단계 — 워커 production-requests/common.js WORK_STAGES · WORK_STAGE_LABEL (받음 = null)
  var WORK_STEPS = [
    ['', '받음'],
    ['in_production', '생산 중'],
    ['shipped', '출고'],
    ['installed', '설치 완료'],
    ['done', '완료 보고'],
  ];
  // 단계 단추 (next_stages) — 완료 보고는 「완료 보고 올리기」로만
  var STAGE_BUTTON = {
    in_production: '생산 시작',
    shipped: '출고',
    installed: '설치 완료',
  };
  var STAGE_ASK = {
    in_production: '생산을 시작할까요? 영업 사원 화면도 「생산 중」으로 바뀝니다.',
    shipped: '출고했나요? 「출고」로 적고 영업 사원에게 알립니다.',
    installed: '설치를 마쳤나요? 「설치 완료」로 적습니다. 그다음 완료 보고를 올려 주세요.',
  };
  var STAGE_DONE = {
    in_production: '생산을 시작했습니다.',
    shipped: '「출고」로 적었습니다.',
    installed: '「설치 완료」로 적었습니다. 완료 보고를 올려 주세요.',
  };

  // 우리 팩토리 쪽 답 (워커 common.js offerState) — open 은 우리가 답할 차례
  var STATE_LABEL = {
    open: '새 의뢰',
    held: '제작 대기',
    accepted: '받음',
    declined: '못 받음',
    expired: '답 없음',
    cancelled: '거둠',
  };

  var TEXT = {
    lead:
      'Manager 업체가 다담 본사의 추천을 보고 고른 제작 의뢰입니다. 고른 때부터 ' +
      OFFER_TTL_HOURS +
      '시간 안에 미리 받기 · 못 받음을 눌러 주세요. 미리 받으면 설계를 먼저 열어 볼 수 있고(제작 대기), 의뢰한 업체가 계약금을 받은 뒤 제작을 시작하면 그 업체를 고객으로 한 프로젝트와 플래너 설계 사본이 만들어집니다.',
    leadStaff: '미리 받기 · 못 받음은 대표 · 실장이 합니다.',
    empty: '아직 온 제작 의뢰가 없습니다.',
    past: '지난 의뢰',
    makingTitle: '제작 중',
    heldTitle: '제작 대기 · 계약금 전',
    heldRow:
      '미리 받은 의뢰입니다. 의뢰한 업체가 계약금을 받은 뒤 제작을 시작하면 프로젝트와 플래너 설계 사본이 만들어집니다.',
    heldSince: '제작 대기 ',
    today: '오늘',
    days: '일째',
    previewOpen: '미리 보기 설계 열기',
    previewMissing: '미리 보기 설계가 아직 없습니다. 「미리 보기 다시 만들기」를 눌러 주세요.',
    previewAgain: '미리 보기 다시 만들기',
    held: '미리 받았습니다. 미리 보기 설계를 먼저 열어 볼 수 있습니다. 의뢰한 업체가 계약금 뒤 제작을 시작하면 프로젝트가 만들어집니다.',
    heldNoPreview:
      '미리 받았습니다. 미리 보기 설계는 「미리 보기 다시 만들기」로 다시 만들 수 있습니다.',
    previewed: '미리 보기 설계를 만들었습니다.',
    late: '답할 시간이 지났습니다',
    lateRow: '답할 시간(' + OFFER_TTL_HOURS + '시간)이 지났습니다. 본사가 다시 추천합니다.',
    cancelledRow: '의뢰한 업체가 거둔 의뢰입니다.',
    acceptedRow: '받은 의뢰입니다. 프로젝트와 플래너 설계 사본이 만들어졌습니다.',
    copyMissing: '설계 사본이 아직 없습니다. 「설계 사본 다시 만들기」를 눌러 주세요.',
    reasonLabel: '못 받는 사유 (적지 않아도 됩니다)',
    reasonNote: '사유는 다담 본사만 봅니다. 의뢰한 업체에는 보이지 않습니다.',
    reasonLong: '사유는 ' + REASON_MAX + '자까지 적을 수 있습니다.',
    accepted: '받았습니다. 프로젝트와 플래너 설계 사본을 만들었습니다.',
    acceptedNoCopy:
      '받았습니다. 프로젝트를 만들었습니다. 설계 사본은 「설계 사본 다시 만들기」로 다시 만들 수 있습니다.',
    copied: '설계 사본을 만들었습니다.',
    declined: '못 받음으로 돌려보냈습니다. 본사가 다른 팩토리를 다시 추천합니다.',
    stageAt: ' 바뀜',
    stageBack: '단계는 앞으로만 갑니다.',
    stageNo: '그만두기',
    orderNotSynced: '영업 사원 수주는 옮기지 못했습니다 — 영업 사원에게 알려 주세요.',
    // 잔금이 남아 일부러 「설치 중」에 둔 것 — 고장처럼 읽히지 않게 (2026-12-07 6차 리허설)
    orderBalanceDue: '잔금이 남아 영업 사원 수주는 「설치 중」에 둡니다. 영업 사원이 잔금을 받으면 완료로 바꿉니다.',
    customer: '고객',
    phone: '전화',
    address: '설치 주소',
    install: '설치 날',
    installAt: '설치 예정 ',
    installOk: '고객 확인함',
    installAsked: '고객이 날짜 변경을 요청함',
    installNone: '아직 정하지 않음 — 영업 사원이 정합니다',
    reportOpen: '완료 보고 올리기',
    reportLead: '설치를 마친 모습을 남겨 주세요. 메모와 사진은 영업 사원과 고객에게 보입니다.',
    reportNote: '메모 (적지 않아도 됩니다)',
    reportPhotos: '사진 (' + REPORT_PHOTOS_MAX + '장까지)',
    reportSend: '보고 올리기',
    reportNoteLong: '메모는 ' + REPORT_NOTE_MAX + '자까지 적을 수 있습니다.',
    reportMany: '사진은 ' + REPORT_PHOTOS_MAX + '장까지입니다.',
    reportBadPhoto: '사진은 JPEG · PNG 만 올릴 수 있습니다.',
    reportUploading: '사진 올리는 중…',
    reportSending: '보내는 중…',
    reportPhotoFail: '사진을 올리지 못했습니다. 잠시 후 다시 시도해 주세요.',
    reported: '완료 보고를 올렸습니다. 영업 사원과 고객에게 보입니다.',
    reportDone: '완료 보고 올림 · ',
    generic: '처리하지 못했습니다. 잠시 후 다시 시도해 주세요.',
    order: '제작의뢰서',
    orderPreview: '제작의뢰서 미리보기',
    popup: '새 창이 막혔습니다. 팝업을 허용해 주세요.',
    orderFail: '제작의뢰서를 열지 못했습니다.',
  };

  var S = {
    sb: null,
    session: null,
    base: '', // workflow-api
    me: null, // GET /partner/me data
    data: null, // { act, items } — 못 읽으면 null
    decline: '', // 못 받음 사유 칸을 연 의뢰 id
    ask: null, // { id, stage } — 그 자리에서 묻는 진행 단계
    report: '', // 완료 보고 칸을 연 의뢰 id
    note: null, // { id, text, error } — 그 의뢰 안 한 줄 (id 가 없으면 칸 위)
    busy: false,
    timer: null,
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

  function has(obj, k) {
    return typeof k === 'string' && Object.prototype.hasOwnProperty.call(obj, k);
  }

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  /** 한국 시간 YYYY.MM.DD HH:MM (ISO UTC 로 온 시각) */
  function kstTime(iso) {
    var t = Date.parse(iso || '');
    if (isNaN(t)) return '';
    var k = new Date(t + 9 * 3600 * 1000);
    return (
      k.getUTCFullYear() +
      '.' +
      pad(k.getUTCMonth() + 1) +
      '.' +
      pad(k.getUTCDate()) +
      ' ' +
      pad(k.getUTCHours()) +
      ':' +
      pad(k.getUTCMinutes())
    );
  }

  /** 'YYYY-MM-DD' → 'YYYY.MM.DD' */
  function day(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s == null ? '' : s));
    return m ? m[1] + '.' + m[2] + '.' + m[3] : '';
  }

  /** 남은 시간 — 서버가 준 expires_at 까지 (segan/partner-consults.js 와 같은 글) */
  function leftText(expires, now) {
    var t = Date.parse(expires || '');
    if (isNaN(t)) return '';
    var ms = t - (now == null ? Date.now() : now);
    if (ms <= 0) return TEXT.late;
    var mins = Math.ceil(ms / 60000);
    var h = Math.floor(mins / 60);
    var m = mins % 60;
    return '남은 시간 ' + (h ? h + '시간' + (m ? ' ' + m + '분' : '') : m + '분');
  }

  function deadlineText(expires, now) {
    var at = kstTime(expires);
    return at ? '답 기한 ' + at + ' · ' + leftText(expires, now) : '';
  }

  // ── 판정 · 본문 (순수 함수 — 시험이 직접 부른다) ─────────
  function isHq(me) {
    return !!me && typeof me === 'object' && !Array.isArray(me) && me.hq_member === true;
  }

  /** 제작 의뢰함을 보이나 — 다담 공장 구성원 · Expert · Agent 협력업체 구성원 */
  function canSee(me) {
    if (isHq(me)) return true;
    if (!me || typeof me !== 'object' || Array.isArray(me)) return false;
    var c = me.company;
    return !!(
      c &&
      typeof c === 'object' &&
      POOL_PLANS.indexOf(c.plan) >= 0 &&
      MEMBER_ROLES.indexOf(c.role) >= 0
    );
  }

  /** GET /factory/production-requests 본문 → { act, items } | null */
  function listOf(body) {
    var d = body && body.success === true ? body.data : null;
    if (!d || typeof d !== 'object' || d.ready !== true || !Array.isArray(d.items)) return null;
    return {
      act: d.can_act === true,
      items: d.items.filter(function (x) {
        return x && typeof x === 'object' && UUID_RE.test(String(x.id || ''));
      }),
    };
  }

  /** 지금 답할 수 있는 의뢰 — 답 기다림이고 기한 안 (서버 can_act 가 대표 · 실장까지 본다) */
  function isOpen(x, now) {
    if (!x || x.state !== 'open') return false;
    var t = Date.parse(x.expires_at || '');
    return !isFinite(t) || t > (now == null ? Date.now() : now);
  }

  /** 제작 대기 — 미리 받았고 의뢰한 업체의 제작 시작을 기다린다 (기한 없음) */
  function isHeld(x) {
    return !!x && x.state === 'held';
  }

  /**
   * 제작 중 — 받은 의뢰인데 완료 보고 전 (2026-12-04 4차). 서버 줄에 work_stage 칸 자체가 없으면(DB 0097 전 서버)
   * 예전처럼 지난 의뢰로 둔다 — 칸이 있으면(null = 받음 포함) 완료 보고(done) 전까지 여기
   */
  function isMaking(x) {
    return !!x && x.state === 'accepted' && Object.prototype.hasOwnProperty.call(x, 'work_stage') && x.work_stage !== 'done';
  }

  /** 답할 의뢰(기한이 이른 차례) · 제작 대기(서버 차례) · 제작 중(서버 차례) · 지난 의뢰(서버 차례 — 고른 때 최신순) */
  function splitItems(items, now) {
    var open = [];
    var held = [];
    var making = [];
    var past = [];
    (items || []).forEach(function (x) {
      (isOpen(x, now) ? open : isHeld(x) ? held : isMaking(x) ? making : past).push(x);
    });
    open.sort(function (a, b) {
      return (Date.parse(a.expires_at) || 0) - (Date.parse(b.expires_at) || 0);
    });
    return { open: open, held: held, making: making, past: past };
  }

  /** 미리 받은 지 — 「제작 대기 오늘」 · 「제작 대기 3일째」 (모르면 빈 글자) */
  function heldSinceText(iso, now) {
    var t = Date.parse(iso || '');
    if (isNaN(t)) return '';
    var n = Math.floor(((now == null ? Date.now() : now) - t) / 86400000);
    return TEXT.heldSince + (n < 1 ? TEXT.today : n + TEXT.days);
  }

  /** 플래너에서 그 설계를 여는 주소 — 앱의 플래너 링크 + ?draft=<설계 id> (segan/partner-projects.js plannerUrl 과 같다). 없으면 '' */
  function plannerDraftUrl(draftId) {
    var id = String(draftId == null ? '' : draftId);
    if (!/^[A-Za-z0-9][A-Za-z0-9-]{3,80}$/.test(id)) return '';
    var links = (window.SeganShell && window.SeganShell.ROLE_LINKS) || [];
    var base = '';
    for (var i = 0; i < links.length; i++) if (links[i].key === 'planner') base = links[i].href;
    return base ? base + '?draft=' + id : '';
  }

  /** 못 받음 사유 → 보낼 본문 | { error } (빈 칸이면 사유 없이) */
  function declineBodyOf(text) {
    var s = String(text == null ? '' : text).trim();
    if ([...s].length > REASON_MAX) return { error: TEXT.reasonLong };
    return { body: s ? { reason: s } : {} };
  }

  /** 진행 단계가 있는 받은 의뢰인가 — DB 0097 뒤 서버 (단계가 적혔거나 갈 단계가 있다). 전이면 예전 그대로 */
  function isStaged(x) {
    if (!x || x.state !== 'accepted') return false;
    if (typeof x.work_stage === 'string' && x.work_stage) return true;
    return Array.isArray(x.next_stages) && x.next_stages.length > 0;
  }

  /** 단계 막대의 칸 — 받음(null) 0 · 생산 중 1 · 출고 2 · 설치 완료 3 · 완료 보고 4 */
  function stageIndex(stage) {
    for (var i = 0; i < WORK_STEPS.length; i++) if (WORK_STEPS[i][0] === (stage || '')) return i;
    return 0;
  }

  function stageLabel(stage) {
    return WORK_STEPS[stageIndex(stage)][1];
  }

  /** 단계 단추로 갈 수 있는 단계 — 서버 next_stages 가운데 아는 것만 (can_stage 일 때) */
  function stageMoves(x) {
    if (!x || x.can_stage !== true || !Array.isArray(x.next_stages)) return [];
    return x.next_stages.filter(function (s) {
      return has(STAGE_BUTTON, s);
    });
  }

  /** 'YYYY-MM-DD…' 설치 날 → 「12.10(수)」 (한국 시간) */
  function installDay(iso) {
    var t = Date.parse(iso || '');
    if (isNaN(t)) return '';
    var k = new Date(t + 9 * 3600 * 1000);
    return pad(k.getUTCMonth() + 1) + '.' + pad(k.getUTCDate()) + '(' + WEEK[k.getUTCDay()] + ')';
  }

  /** 설치 날 한 줄 — 영업 사원이 정한다 (읽기만). install 이 없으면 「아직 정하지 않음」 */
  function installText(install) {
    var i = install && typeof install === 'object' ? install : null;
    var at = i ? installDay(i.scheduled_at) : '';
    if (!at) return TEXT.installNone;
    var who = i.customer_change_requested_at
      ? TEXT.installAsked
      : i.customer_confirmed_at
        ? TEXT.installOk
        : '';
    return [TEXT.installAt + at, who].filter(Boolean).join(' · ');
  }

  /** 전화 → tel: 주소 (숫자 · + 만) | '' */
  function telHref(phone) {
    var d = String(phone == null ? '' : phone).replace(/[^0-9+]/g, '');
    return d.length >= 7 ? 'tel:' + d : '';
  }

  /** 완료 보고 칸 → { note, files } | { error } */
  function reportInputOf(text, files) {
    var note = String(text == null ? '' : text).trim();
    if (note.length > REPORT_NOTE_MAX) return { error: TEXT.reportNoteLong };
    var list = Array.prototype.slice.call(files || []);
    if (list.length > REPORT_PHOTOS_MAX) return { error: TEXT.reportMany };
    return { note: note, files: list };
  }

  /** 올릴 사진을 서버가 받는 크기로 — 줄일 길이 없으면 JPEG · PNG 만 그대로, 그 밖은 null (segan/project-sheet.js 와 같다) */
  async function shrinkPhoto(file) {
    var plain = !!file && (file.type === 'image/jpeg' || file.type === 'image/png');
    try {
      if (typeof window.createImageBitmap !== 'function') return plain ? file : null;
      var bmp = await window.createImageBitmap(file);
      var k = Math.min(
        1,
        UP_EDGE / Math.max(bmp.width, bmp.height),
        Math.sqrt(UP_PIXELS / (bmp.width * bmp.height))
      );
      if (k === 1 && file.size <= UP_BYTES && plain) return file;
      var c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bmp.width * k));
      c.height = Math.max(1, Math.round(bmp.height * k));
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      var blob = await new Promise(function (ok) {
        c.toBlob(ok, 'image/jpeg', 0.85);
      });
      return blob || (plain ? file : null);
    } catch {
      return plain ? file : null;
    }
  }

  // ── 그리기 ─────────────────────────────────────────────
  function fact(name, html) {
    return '<div><dt>' + esc(name) + '</dt><dd>' + html + '</dd></div>';
  }

  function noteHtml(n) {
    if (!n || !n.text) return '';
    return n.error
      ? '<p class="mk-error" role="alert">' + esc(n.text) + '</p>'
      : '<p class="me-pt-msg" role="status">' + esc(n.text) + '</p>';
  }

  function btn(act, label, solid, id) {
    return (
      '<button type="button" class="mk-btn' +
      (solid ? ' mk-btn--solid' : '') +
      '" data-act="' +
      act +
      '" data-id="' +
      esc(id) +
      '"' +
      (S.busy ? ' disabled' : '') +
      '>' +
      esc(label) +
      '</button>'
    );
  }

  function factsHtml(x) {
    var f = [];
    var m = x.manager && typeof x.manager === 'object' ? x.manager : {};
    if (m.name)
      f.push(fact('의뢰 업체', esc([m.name, m.region || ''].filter(Boolean).join(' · '))));
    if (x.region) f.push(fact('현장 지역', esc(x.region)));
    if (day(x.wanted_done_date))
      f.push(fact('설치일', esc(day(x.wanted_done_date)))); // 2026-12-08 설치일 먼저 — 이 날을 보고 미리 받기 · 못 받음
    var d = x.design && typeof x.design === 'object' ? x.design : null;
    if (d) {
      var size = [];
      if (Number(d.walls) > 0) size.push('벽 ' + Number(d.walls));
      if (Number(d.modules) > 0) size.push('모듈 ' + Number(d.modules));
      f.push(fact('설계', esc([d.name || '플래너 설계'].concat(size).join(' · '))));
    }
    if (typeof x.note === 'string' && x.note)
      f.push('<div class="me-cs-desc"><dt>요청 메모</dt><dd>' + esc(x.note) + '</dd></div>');
    if (kstTime(x.chosen_at)) f.push(fact('고른 때', esc(kstTime(x.chosen_at))));
    if (kstTime(x.responded_at)) f.push(fact('답한 때', esc(kstTime(x.responded_at))));
    return f.length ? '<dl class="me-facts">' + f.join('') + '</dl>' : '';
  }

  /** 못 받음 사유 칸을 열었나 */
  function declining(x) {
    return S.decline === x.id;
  }

  function actsHtml(x) {
    if (declining(x)) {
      return (
        '<div class="me-cs-decline" data-form="decline" data-id="' +
        esc(x.id) +
        '"><label class="mk-input"><span>' +
        esc(TEXT.reasonLabel) +
        '</span><textarea name="reason" rows="3" maxlength="' +
        REASON_MAX +
        '" placeholder="예: 이번 달 일정이 꽉 찼습니다."></textarea></label>' +
        '<p class="mk-note" data-reason-note>' +
        esc(TEXT.reasonNote) +
        '</p>' +
        '<p class="mk-error" data-err role="alert" hidden></p>' +
        '<div class="rd-acts">' +
        btn('decline-send', '못 받음 보내기', true, x.id) +
        btn('decline-cancel', '그만두기', false, x.id) +
        '</div></div>'
      );
    }
    return (
      '<div class="rd-acts">' +
      btn('accept', '미리 받기', true, x.id) +
      btn('decline-open', '못 받음', false, x.id) +
      btn('order', TEXT.orderPreview, false, x.id) +
      '</div>'
    );
  }

  /** 제작 대기 — 미리 보기 설계 열기(없으면 다시 만들기) · 못 받음 (대표 · 실장) */
  function heldHtml(x, now) {
    var act = !!(S.data && S.data.act);
    var url = plannerDraftUrl(x.preview_draft_id);
    var missing = !!x.design && !x.preview_draft_id;
    var since = heldSinceText(x.responded_at, now);
    var head =
      '<p class="me-pt-msg" data-held>' +
      esc([since, missing ? TEXT.previewMissing : TEXT.heldRow].filter(Boolean).join(' · ')) +
      '</p>';
    if (declining(x) && x.can_decline === true && act) return head + actsHtml(x);
    return (
      head +
      '<div class="rd-acts">' +
      (url
        ? '<a class="mk-btn mk-btn--solid" data-preview href="' +
          esc(url) +
          '">' +
          esc(TEXT.previewOpen) +
          '</a>'
        : '') +
      (missing && act ? btn('preview', TEXT.previewAgain, false, x.id) : '') +
      btn('order', TEXT.orderPreview, false, x.id) +
      (x.can_decline === true && act ? btn('decline-open', '못 받음', false, x.id) : '') +
      '</div>'
    );
  }

  /** 진행 단계 막대 — 받음 · 생산 중 · 출고 · 설치 완료 · 완료 보고, 아래에 마지막으로 바뀐 때 */
  function stageLineHtml(x) {
    var at = stageIndex(x.work_stage);
    var when = kstTime(x.stage_at);
    return (
      '<ol class="me-steps me-steps--5" aria-label="진행 단계" data-work-stage="' +
      esc(WORK_STEPS[at][0] || 'accepted') +
      '">' +
      WORK_STEPS.map(function (s, i) {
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
      '</ol>' +
      (when
        ? '<p class="me-pt-msg" data-stage-at>' +
          esc(WORK_STEPS[at][1] + ' · ' + when + TEXT.stageAt) +
          '</p>'
        : '')
    );
  }

  /** 고객 · 설치 날 — 고객 칸은 서버가 줄 때만 (제작 시작 뒤). 설치 날은 설치 완료 전까지 */
  function customerHtml(x) {
    var f = [];
    var c = x.customer && typeof x.customer === 'object' ? x.customer : null;
    if (c) {
      if (c.name) f.push(fact(TEXT.customer, esc(c.name)));
      if (c.phone) {
        var tel = telHref(c.phone);
        f.push(
          fact(
            TEXT.phone,
            tel ? '<a href="' + esc(tel) + '" data-tel>' + esc(c.phone) + '</a>' : esc(c.phone)
          )
        );
      }
      if (c.address) f.push(fact(TEXT.address, esc(c.address)));
    }
    if (stageIndex(x.work_stage) < stageIndex('installed'))
      f.push(fact(TEXT.install, '<span data-install>' + esc(installText(x.install)) + '</span>'));
    return f.length ? '<dl class="me-facts" data-customer>' + f.join('') + '</dl>' : '';
  }

  /** 단계 단추 (대표 · 실장) — 누르면 그 자리에서 한 번 묻는다 */
  function stageActsHtml(x) {
    var moves = stageMoves(x);
    if (!moves.length) return '';
    var ask = S.ask && S.ask.id === x.id && moves.indexOf(S.ask.stage) >= 0 ? S.ask.stage : '';
    if (ask) {
      return (
        '<div class="me-cs-decline" data-form="stage" data-id="' +
        esc(x.id) +
        '"><p class="me-pt-msg" data-stage-ask>' +
        esc(STAGE_ASK[ask] + ' ' + TEXT.stageBack) +
        '</p><div class="rd-acts">' +
        stageBtn('stage-send', STAGE_BUTTON[ask], true, x.id, ask) +
        btn('stage-cancel', TEXT.stageNo, false, x.id) +
        '</div></div>'
      );
    }
    return (
      '<div class="rd-acts" data-stage-acts>' +
      moves
        .map(function (s, i) {
          return stageBtn('stage-ask', STAGE_BUTTON[s], i === 0, x.id, s);
        })
        .join('') +
      '</div>'
    );
  }

  function stageBtn(act, label, solid, id, stage) {
    return btn(act, label, solid, id).replace(
      ' data-id="',
      ' data-stage="' + esc(stage) + '" data-id="'
    );
  }

  /** 완료 보고 — 단추 · 그 자리 칸 (can_report 이고 완료 보고 전), 올렸으면 「완료 보고 올림 · 때」 */
  function reportHtml(x) {
    var rep = x.report && typeof x.report === 'object' ? x.report : null;
    var done = rep
      ? '<p class="me-pt-msg" data-report-done>' +
        esc(TEXT.reportDone + (kstTime(rep.created_at) || '')) +
        '</p>'
      : '';
    if (x.can_report !== true || x.work_stage === 'done') return done;
    if (S.report !== x.id)
      return (
        done +
        '<div class="rd-acts">' +
        btn('report-open', TEXT.reportOpen, !stageMoves(x).length, x.id) +
        '</div>'
      );
    return (
      done +
      '<div class="me-cs-decline" data-form="report" data-id="' +
      esc(x.id) +
      '"><p class="mk-note">' +
      esc(TEXT.reportLead) +
      '</p><label class="mk-input"><span>' +
      esc(TEXT.reportNote) +
      '</span><textarea name="note" rows="3" maxlength="' +
      REPORT_NOTE_MAX +
      '"></textarea></label>' +
      '<label class="mk-input"><span>' +
      esc(TEXT.reportPhotos) +
      '</span><input type="file" name="photos" accept="image/jpeg,image/png" multiple /></label>' +
      '<p class="mk-note" data-progress role="status" hidden></p>' +
      '<p class="mk-error" data-err role="alert" hidden></p>' +
      '<div class="rd-acts">' +
      btn('report-send', TEXT.reportSend, true, x.id) +
      btn('report-cancel', TEXT.stageNo, false, x.id) +
      '</div></div>'
    );
  }

  /** 받은 의뢰 — 프로젝트 보기, 설계 사본이 빠졌으면 다시 만들기 (대표 · 실장) · 진행 단계 · 고객 · 완료 보고 (DB 0097) */
  function acceptedHtml(x) {
    var copyMissing = !!x.design && !x.draft_id;
    var staged = isStaged(x);
    return (
      (staged ? stageLineHtml(x) + customerHtml(x) : '') +
      '<p class="me-pt-msg">' +
      esc(copyMissing ? TEXT.copyMissing : TEXT.acceptedRow) +
      '</p>' +
      '<div class="rd-acts">' +
      (x.project_id
        ? '<a class="mk-btn" href="#partner-projects" data-sheet-project="' + esc(x.project_id) + '">프로젝트 보기</a>'
        : '') +
      btn('order', TEXT.order, false, x.id) +
      (copyMissing && S.data && S.data.act
        ? btn('copy', '설계 사본 다시 만들기', false, x.id)
        : '') +
      '</div>' +
      (staged ? stageActsHtml(x) : '') +
      (staged || x.report ? reportHtml(x) : '')
    );
  }

  function rowHtml(x, now) {
    var open = isOpen(x, now);
    var late = x.state === 'open' && !open;
    var m = x.manager && typeof x.manager === 'object' ? x.manager : {};
    var title = [m.name || 'Manager 업체', x.item_label || ''].filter(Boolean).join(' · ');
    var sub = [x.region || '', kstTime(x.chosen_at) ? '고름 ' + kstTime(x.chosen_at) : '']
      .filter(Boolean)
      .join(' · ');
    var held = isHeld(x);
    var badge = late ? '시간 지남' : has(STATE_LABEL, x.state) ? STATE_LABEL[x.state] : '';
    var off = !open && !held && x.state !== 'accepted';
    var extra = '';
    if (late) extra = '<p class="me-pt-msg">' + esc(TEXT.lateRow) + '</p>';
    else if (x.state === 'cancelled')
      extra = '<p class="me-pt-msg">' + esc(TEXT.cancelledRow) + '</p>';
    else if (x.state === 'accepted') extra = acceptedHtml(x);
    return (
      '<li class="me-cs-item' +
      (off ? ' me-cs-item--off' : '') +
      '" data-offer="' +
      esc(x.id) +
      '"><div class="me-pt-line"><span class="me-c-main"><b>' +
      esc(title) +
      '</b>' +
      (sub ? '<small>' + esc(sub) + '</small>' : '') +
      '</span>' +
      (badge ? '<span class="me-badge">' + esc(badge) + '</span>' : '') +
      '</div>' +
      (open
        ? '<p class="me-cs-left" data-expires="' +
          esc(x.expires_at) +
          '">' +
          esc(deadlineText(x.expires_at, now)) +
          '</p>'
        : '') +
      factsHtml(x) +
      extra +
      (S.note && S.note.id === x.id ? noteHtml(S.note) : '') +
      (open && x.can_act === true && S.data.act ? actsHtml(x) : '') +
      (held ? heldHtml(x, now) : '') +
      '</li>'
    );
  }

  function render() {
    var box = $('factory-requests');
    if (!box) return;
    var d = S.data;
    if (!d) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    var now = Date.now();
    var parts = splitItems(d.items, now);
    var matched =
      S.note &&
      d.items.some(function (x) {
        return x.id === S.note.id;
      });
    var list = function (items) {
      return (
        '<ul class="me-cs-list">' +
        items
          .map(function (x) {
            return rowHtml(x, now);
          })
          .join('') +
        '</ul>'
      );
    };
    box.innerHTML =
      '<h3 class="me-pt-sub" id="factoryRequestsTitle">제작 의뢰함</h3>' +
      '<p class="mk-note">' +
      esc(TEXT.lead + (d.act ? '' : ' ' + TEXT.leadStaff)) +
      '</p>' +
      (S.note && !matched ? noteHtml(S.note) : '') +
      (d.items.length
        ? (parts.open.length ? list(parts.open) : '') +
          (parts.held.length
            ? '<p class="me-pt-title me-prq-past" data-held-title>' +
              esc(TEXT.heldTitle) +
              '</p>' +
              list(parts.held)
            : '') +
          (parts.making.length
            ? '<p class="me-pt-title me-prq-past" data-making-title>' +
              esc(TEXT.makingTitle) +
              '</p>' +
              list(parts.making)
            : '') +
          (parts.past.length
            ? '<p class="me-pt-title me-prq-past">' + esc(TEXT.past) + '</p>' + list(parts.past)
            : '')
        : '<p class="me-empty">' + esc(TEXT.empty) + '</p>');
    box.hidden = false;
    showSection();
    startTick();
  }

  /** 다담 공장 구성원은 업체 칸에 협력업체 내용이 없다 — 이 칸을 그렸으면 업체 칸을 연다 */
  function showSection() {
    if (!isHq(S.me)) return;
    var section = $('partner');
    var box = $('factory-requests');
    if (section && box && !box.hidden) section.hidden = false;
  }

  // ── 서버 ───────────────────────────────────────────────
  async function token() {
    try {
      var r = S.sb && (await S.sb.auth.getSession());
      var s = r && r.data && r.data.session;
      if (s && s.access_token) return s.access_token;
    } catch {
      /* 아래 세션으로 */
    }
    return S.session ? S.session.access_token : '';
  }

  /** → { ok, status, body } (끊기면 status 0). init = { type, body } — 본문을 그대로 (사진) */
  async function send(method, path, init) {
    if (!S.base) return { ok: false, status: 0, body: {} };
    var headers = { Authorization: 'Bearer ' + (await token()) };
    if (init) headers['Content-Type'] = init.type;
    var res;
    try {
      res = await fetch(S.base + path, {
        method: method,
        headers: headers,
        body: init ? init.body : undefined,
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

  /** JSON 본문 → send */
  function call(method, path, body) {
    return send(
      method,
      path,
      body ? { type: 'application/json', body: JSON.stringify(body) } : null
    );
  }

  function messageOf(r) {
    var m = r && r.body && r.body.message;
    return typeof m === 'string' && m ? m : TEXT.generic;
  }

  async function fetchList() {
    var r = await call('GET', '/factory/production-requests');
    return r.ok ? listOf(r.body) : null;
  }

  /** 다시 읽기 — 못 읽으면 앞서 그린 목록을 둔다 */
  async function reload() {
    var list = await fetchList();
    if (list) S.data = list;
    render();
  }

  /** 받은 뒤 업체 › 프로젝트 칸도 새로 (segan/partner-projects.js — 새 프로젝트가 생겼다) */
  function refreshProjects() {
    var P = window.SeganPartnerProjects;
    if (P && P.load) P.load(S.sb, S.session, S.me);
  }

  async function accept(id, copyOnly) {
    S.busy = true;
    S.note = null;
    render();
    var r = await call(
      'POST',
      '/factory/production-requests/' + encodeURIComponent(id) + '/accept'
    );
    S.busy = false;
    if (r.ok) {
      var d = r.body.data && typeof r.body.data === 'object' ? r.body.data : {};
      // 미리 받음(제작 대기 — DB 0088) — 프로젝트는 아직 없다, 미리 보기 설계만
      if (d.status === 'held') {
        var withPreview = typeof d.preview_draft_id === 'string' && d.preview_draft_id;
        S.note = {
          id: id,
          text: copyOnly
            ? withPreview
              ? TEXT.previewed
              : TEXT.previewMissing
            : withPreview
              ? TEXT.held
              : TEXT.heldNoPreview,
          error: copyOnly && !withPreview,
        };
        S.decline = '';
        await reload();
        return;
      }
      var withCopy = typeof d.draft_id === 'string' && d.draft_id;
      S.note = {
        id: id,
        text: copyOnly
          ? withCopy
            ? TEXT.copied
            : TEXT.copyMissing
          : withCopy
            ? TEXT.accepted
            : TEXT.acceptedNoCopy,
        error: copyOnly && !withCopy,
      };
      S.decline = '';
      await reload();
      if (!copyOnly) refreshProjects();
      return;
    }
    S.note = { id: id, text: messageOf(r), error: true };
    await reload();
  }

  async function sendDecline(id) {
    var box = $('factory-requests');
    var form = box && box.querySelector('[data-form="decline"][data-id="' + id + '"]');
    if (!form) return;
    var ta = form.querySelector('textarea[name="reason"]');
    var got = declineBodyOf(ta ? ta.value : '');
    var err = form.querySelector('[data-err]');
    if (got.error) {
      if (err) {
        err.textContent = got.error;
        err.hidden = false;
      }
      if (ta && ta.focus) ta.focus();
      return;
    }
    S.busy = true;
    form.querySelectorAll('button, textarea').forEach(function (el) {
      el.disabled = true;
    });
    var r = await call(
      'POST',
      '/factory/production-requests/' + encodeURIComponent(id) + '/decline',
      got.body
    );
    S.busy = false;
    if (r.ok) {
      S.decline = '';
      S.note = { id: id, text: TEXT.declined };
      await reload();
      return;
    }
    // 그사이 거둠 · 시간 지남(409) — 목록을 다시 읽고 그 줄에 서버 글을, 그 밖은 사유 칸을 그대로 두고 글만
    if (r.status === 409) {
      S.decline = '';
      S.note = { id: id, text: messageOf(r), error: true };
      await reload();
      return;
    }
    form.querySelectorAll('button, textarea').forEach(function (el) {
      el.disabled = false;
    });
    if (err) {
      err.textContent = messageOf(r);
      err.hidden = false;
    }
  }

  function base(id) {
    return '/factory/production-requests/' + encodeURIComponent(id);
  }

  /**
   * 끝난 뒤 한 줄 — 영업 사원 수주를 못 옮겼으면(order_synced false) 알려 달라는 말을 붙인다 (까닭 코드는 적지 않는다).
   * 잔금이 남아 일부러 완료로 옮기지 않은 것(order_reason balance_due)은 그 뜻을 적는다 (2026-12-07 6차 리허설)
   */
  function doneText(text, data) {
    var d = data && typeof data === 'object' ? data : {};
    if (d.order_synced !== false) return text;
    return text + ' ' + (d.order_reason === 'balance_due' ? TEXT.orderBalanceDue : TEXT.orderNotSynced);
  }

  /** 진행 단계 — 물은 뒤 POST stage { stage } → 다시 읽는다. 409 는 서버 글을 그 줄에 */
  async function moveStage(id, stage) {
    if (!has(STAGE_BUTTON, stage)) return;
    S.busy = true;
    S.note = null;
    render();
    var r = await call('POST', base(id) + '/stage', { stage: stage });
    S.busy = false;
    S.ask = null;
    if (r.ok) {
      S.note = { id: id, text: doneText(STAGE_DONE[stage], r.body.data) };
      await reload();
      refreshProjects();
      return;
    }
    S.note = { id: id, text: messageOf(r), error: true };
    if (r.status === 409) await reload();
    else render();
  }

  /** 완료 보고 — 사진을 한 장씩 줄여 올린 다음 보고를 남긴다 (칸을 다시 그리지 않고 글만 바꾼다 — 고른 사진을 지키려고) */
  async function sendReport(id) {
    var box = $('factory-requests');
    var form = box && box.querySelector('[data-form="report"][data-id="' + id + '"]');
    if (!form) return;
    var ta = form.querySelector('textarea[name="note"]');
    var input = form.querySelector('input[name="photos"]');
    var err = form.querySelector('[data-err]');
    var progress = form.querySelector('[data-progress]');
    var tell = function (el, text) {
      if (!el) return;
      el.textContent = text;
      el.hidden = !text;
    };
    var got = reportInputOf(ta ? ta.value : '', input ? input.files : []);
    tell(err, '');
    if (got.error) {
      tell(err, got.error);
      return;
    }
    var lock = function (on) {
      form.querySelectorAll('button, textarea, input').forEach(function (el) {
        el.disabled = on;
      });
    };
    // 409(영업 사원 수주 없음 · 이미 보고함 · DB 전) — 칸에 서버 글. 이미 보고함이면 칸을 닫고 다시 읽는다
    var failed = async function (r, fallback) {
      S.busy = false;
      tell(progress, '');
      var code = r && r.body ? r.body.code : '';
      if (r && r.status === 409 && code === 'stage_done') {
        S.report = '';
        S.note = { id: id, text: messageOf(r), error: true };
        await reload();
        return;
      }
      lock(false);
      var m = r && r.body ? r.body.message : '';
      tell(err, typeof m === 'string' && m ? m : fallback);
    };
    S.busy = true;
    lock(true);
    var paths = [];
    for (var i = 0; i < got.files.length; i++) {
      tell(progress, TEXT.reportUploading + ' (' + (i + 1) + '/' + got.files.length + ')');
      var blob = await shrinkPhoto(got.files[i]);
      if (!blob) return failed(null, TEXT.reportBadPhoto);
      var up = await send('POST', base(id) + '/report/photo', {
        type: blob.type || 'image/jpeg',
        body: blob,
      });
      var d = up.ok && up.body.data && typeof up.body.data === 'object' ? up.body.data : {};
      var path = typeof d.photo_path === 'string' ? d.photo_path : '';
      if (!path) return failed(up, TEXT.reportPhotoFail);
      paths.push(path);
    }
    tell(progress, TEXT.reportSending);
    var body = { photos: paths };
    if (got.note) body.note = got.note;
    var r = await call('POST', base(id) + '/report', body);
    if (!r.ok) return failed(r, TEXT.generic);
    S.busy = false;
    S.report = '';
    S.note = { id: id, text: doneText(TEXT.reported, r.body.data) };
    await reload();
    refreshProjects();
  }

  /** 제작의뢰서를 새 창에 — 로그인이 필요해 받아서 쓴다 (project-sheet.js openPrint 와 같은 방식) */
  async function openOrder(id) {
    var win = window.open('', '_blank');
    var fail = function (text) {
      try {
        if (win) win.close();
      } catch {
        /* 이미 닫혔다 */
      }
      S.note = { id: id, text: text, error: true };
      render();
    };
    if (!win) return fail(TEXT.popup);
    if (!S.base) return fail(TEXT.orderFail);
    var res;
    try {
      res = await fetch(S.base + '/production-requests/' + encodeURIComponent(id) + '/order', {
        headers: { Authorization: 'Bearer ' + (await token()) },
        cache: 'no-store',
      });
    } catch {
      res = null;
    }
    if (!res || !res.ok) return fail(TEXT.orderFail);
    var html = await res.text();
    win.document.open();
    win.document.write(html);
    win.document.close();
  }

  function onClick(e) {
    // 「프로젝트 보기」 — 서류를 열 수 있으면 그 프로젝트의 「생산」 장으로 (정16), 아니면 링크대로 프로젝트 목록
    var link = e.target && e.target.closest ? e.target.closest('[data-sheet-project]') : null;
    if (link) {
      var Sheet = window.SeganProjectSheet;
      if (Sheet && typeof Sheet.openAt === 'function' && Sheet.openAt(link.getAttribute('data-sheet-project') || '', 'make'))
        e.preventDefault();
      return;
    }
    var el = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
    if (!el || el.disabled || S.busy) return;
    var act = el.getAttribute('data-act');
    var id = el.getAttribute('data-id') || '';
    if (!UUID_RE.test(id)) return;
    if (act === 'order') return openOrder(id);
    if (act === 'accept') return accept(id, false);
    if (act === 'copy' || act === 'preview') return accept(id, true);
    if (act === 'decline-open') {
      S.decline = id;
      S.note = null;
      render();
      var ta = $('factory-requests').querySelector('[data-form="decline"] textarea');
      if (ta && ta.focus) ta.focus();
      return;
    }
    if (act === 'decline-cancel') {
      S.decline = '';
      render();
      return;
    }
    if (act === 'decline-send') return sendDecline(id);
    var stage = el.getAttribute('data-stage') || '';
    if (act === 'stage-ask') {
      S.ask = { id: id, stage: stage };
      S.note = null;
      render();
      return;
    }
    if (act === 'stage-cancel') {
      S.ask = null;
      render();
      return;
    }
    if (act === 'stage-send') return moveStage(id, stage);
    if (act === 'report-open') {
      S.report = id;
      S.note = null;
      render();
      var note = $('factory-requests').querySelector('[data-form="report"] textarea');
      if (note && note.focus) note.focus();
      return;
    }
    if (act === 'report-cancel') {
      S.report = '';
      render();
      return;
    }
    if (act === 'report-send') return sendReport(id);
  }

  // ── 남은 시간 ─────────────────────────────────────────────
  function tick() {
    var now = Date.now();
    var root = $('factory-requests');
    if (!root) return;
    var expired = false;
    root.querySelectorAll('[data-expires]').forEach(function (el) {
      var exp = el.getAttribute('data-expires');
      if (Date.parse(exp) <= now) expired = true;
      var t = deadlineText(exp, now);
      if (t && el.textContent !== t) el.textContent = t;
    });
    // 기한이 지난 줄은 단추를 거두고 지난 의뢰로 (사유를 적는 중이면 그대로 둔다 — 보내면 서버가 409 로 알린다)
    if (expired && !S.decline && !S.report && !S.busy) render();
  }

  function startTick() {
    var root = $('factory-requests');
    if (S.timer || !root || !root.querySelector('[data-expires]')) return;
    S.timer = setInterval(tick, TICK_MS);
  }

  function scrollIfAsked() {
    var box = $('factory-requests');
    if (!box || box.hidden || location.hash !== HASH) return;
    if (box.scrollIntoView) box.scrollIntoView({ block: 'start' });
  }

  /** 앱이 열린 채 알림을 눌러 주소의 # 만 바뀌었다 — 새 의뢰를 다시 읽고 내려간다 */
  async function onHash() {
    if (location.hash !== HASH || !S.base || !canSee(S.me) || S.busy || !S.data) return;
    await reload();
    scrollIfAsked();
  }

  /** 제작 의뢰함 채우기 — me.js 가 업체 칸을 읽은 뒤 부른다. me = GET /partner/me data */
  async function load(sb, session, me) {
    var box = $('factory-requests');
    if (!box) return;
    box.hidden = true;
    box.innerHTML = '';
    var cfg = window.DADAM_CONFIG || {};
    S.base = (cfg.workflowApi && cfg.workflowApi.url) || '';
    S.sb = sb;
    S.session = session;
    S.me = me;
    S.data = null;
    S.decline = '';
    S.ask = null;
    S.report = '';
    S.note = null;
    S.busy = false;
    if (!S.base || !session || !canSee(me)) return;
    try {
      var list = await fetchList();
      if (!list) return; // 403 · 404 · 오류 · ready false — 칸째 감춘다
      S.data = list;
      if (!box.getAttribute('data-bound')) {
        box.setAttribute('data-bound', '1');
        box.addEventListener('click', onClick);
        window.addEventListener('hashchange', onHash);
      }
      render(); // 모양이 틀린 응답은 여기서 던진다 → 칸째 감춘다
      scrollIfAsked();
    } catch {
      S.data = null;
      box.hidden = true;
      box.innerHTML = '';
    }
  }

  window.SeganFactoryRequests = {
    POOL_PLANS: POOL_PLANS,
    HASH: HASH,
    REASON_MAX: REASON_MAX,
    OFFER_TTL_HOURS: OFFER_TTL_HOURS,
    STATE_LABEL: STATE_LABEL,
    WORK_STEPS: WORK_STEPS,
    STAGE_BUTTON: STAGE_BUTTON,
    REPORT_NOTE_MAX: REPORT_NOTE_MAX,
    REPORT_PHOTOS_MAX: REPORT_PHOTOS_MAX,
    TEXT: TEXT,
    state: S,
    canSee: canSee,
    listOf: listOf,
    isOpen: isOpen,
    isHeld: isHeld,
    isMaking: isMaking,
    splitItems: splitItems,
    heldSinceText: heldSinceText,
    plannerDraftUrl: plannerDraftUrl,
    declineBodyOf: declineBodyOf,
    isStaged: isStaged,
    stageIndex: stageIndex,
    stageLabel: stageLabel,
    stageMoves: stageMoves,
    installText: installText,
    telHref: telHref,
    reportInputOf: reportInputOf,
    leftText: leftText,
    deadlineText: deadlineText,
    load: load,
  };
})();
