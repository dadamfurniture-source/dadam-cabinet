/* ============================================================
   segan/customer.js — 고객 전용 링크 화면 (segan/customer.html)

   2026-12-04 대표님 「고객 링크는 별도로 고객 전용으로 고객 확인서와 진행 사항 알 수 있도록 만들어줘」
   (전체 워크플로우 4차 · 워커 workflow-api src/customer-link.js · DB 0099).

   업체가 프로젝트 한 건 화면의 「관리」 칸 「고객 링크」로 만든 주소  customer.html#t=<토큰>
   고객은 로그인 없이 연다. 토큰은 주소에서 바로 지우고 이 탭의 sessionStorage 에만 둔다
   (새로 고침해도 이어 보게 — 링크가 없다는 답이면 지운다). 토큰은 POST 본문으로만 보낸다 (주소 · 쿼리 · 로그에 두지 않는다).

   서버 (로그인 없음, 응답은 { success, data } · 오류는 { success:false, message, code })
     POST /public/project                               { token } → 진행 화면
          { company{name}, project{title, stage, stage_label, customer_name_masked}, steps[{key,label,done,current}],
            schedules{ measure{scheduled_at}|null, install{id, scheduled_at, status, confirmed_at, change_requested_at}|null },
            confirmations[{id,title,sent_at,expires_at,status,decided_at,pin_required}], reports[{created_at,note,photos,by}] }
          404 「링크가 없습니다. 업체에 새 링크를 요청해 주세요.」 (닫힘 · 모름 · 휴지통을 가르지 않는다)
     POST /public/project/confirmations/:id             { token, pin? } → { html, exterior_glb_url, doc_no, title, decision, expires_at }
          401 접근 번호가 필요하거나 틀림 · 429 잠김 · 410 기한 지남 · 거둠 (공개 확인서 /confirm.html 과 같다)
     POST /public/project/confirmations/:id/decide      { token, decision, signer_name, memo, reasons, pin? }
     POST /public/project/install/:id/confirm | change  { token, note? } → { customer_confirmed_at, customer_change_requested_at, … }
     POST /public/project/confirmations/pending         { token } → { items[{id, title, total, expires_at}], pin_skipped, max }
     POST /public/project/confirmations/decide-all      { token, ids, signer_name } → { results[{id, ok, code?, message?}] }
          ids 는 한 번에 max 장까지 (넘으면 422) — 화면이 max 장씩 잘라 차례로 보낸다. 중간에 막히면 거기서 멈추고 몇 장이 됐는지 알린다

   「모두 확인」 (2026-12-09 대표님 「설계가 여러 개면 확인서 발행시 하나의 프로젝트 기준으로 여러설계가 같이 발행」 → 질문 창 「한 번에 여러 장」):
   답하지 않은 · 접근 번호 없는 확인서가 둘 이상이면 확인서 목록 아래 「모두 확인 (n장)」 — 누르면 확인서마다 이름 · 금액 · 합계 + 성함 + 「모두 확인합니다」.
   확인서 한 장씩 여는 길은 그대로 (접근 번호가 걸린 확인서는 한 장씩만).

   화면 (위에서 아래로)  업체 이름 · 프로젝트 이름 · 「고객 이름 님」(가린 이름)
                        진행 단계 띠 · 지금 단계 / 일정(실측 · 설치 날 — 「이 날 좋아요」는 segan/customer-install.js 와 같은 말)
                        확인서 목록(누르면 그 확인서 — 접근 번호 · 본문 · 「확인합니다」) / 완료 보고(메모 · 사진)
   확인서 본문 · 답하기 칸은 공개 확인서(/confirm.html)와 같은 꼴이다 — 「확인합니다」만 (「수정 요청」은 2026-12-07 없앴다, F13).
   전화 · 주소는 서버가 싣지 않는다. 고객 이름은 가린 것만.
   ============================================================ */
/* global window, document, fetch, location, sessionStorage, history */
(function () {
  'use strict';

  var KEY = 'segan.customerLink'; // 이 탭의 sessionStorage — 새로 고침해도 이어 보게
  var TOKEN_RE = /^[A-Za-z0-9_-]{20,100}$/; // 워커 customer-link.js TOKEN_RE
  var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var NOTE_MAX = 200; // 워커 my-schedules.js CHANGE_NOTE_MAX
  var OPEN = ['scheduled', 'confirmed', 'in_progress']; // 고객이 답할 수 있는 설치 일정
  var WEEK = ['일', '월', '화', '수', '목', '금', '토'];
  var CONFIRM_STATUS = {
    sent: '답을 기다립니다',
    approved: '확인함',
    change_requested: '수정 요청함',
    expired: '기한 지남',
  };

  var TEXT = {
    loading: '불러오는 중…',
    goneTitle: '링크가 없습니다',
    goneHint: '업체에 새 링크를 요청해 주세요.',
    failTitle: '불러오지 못했습니다',
    failHint: '잠시 후 다시 열어 주세요.',
    retry: '다시 불러오기',
    sir: ' 님',
    steps: '진행 단계',
    now: '지금 ',
    schedule: '일정',
    measure: '실측 날',
    install: '설치 날',
    noSchedule: '날짜가 정해지면 여기에 보입니다.',
    // 설치 날 — segan/customer-install.js 와 같은 말
    ok: '이 날 좋아요',
    confirmed: '확인했습니다',
    asked: '바꿔 달라고 했습니다 — 업체가 날짜를 고치면 알려 드립니다',
    noteLabel: '바라는 날 · 시간 (선택)',
    noteLong: '바라는 것은 ' + NOTE_MAX + '자까지 적을 수 있습니다.',
    send: '보내기',
    sentOk: '이 날로 확인했습니다.',
    sentChange: '업체에 바꿔 달라고 알렸습니다.',
    confirms: '확인서',
    noConfirms: '아직 받은 확인서가 없습니다.',
    confirmTitle: '확인서',
    sentAt: '보낸 날 ',
    until: '까지',
    pinNeed: '접근 번호 필요',
    reports: '완료 보고',
    noReports: '설치를 마치면 업체가 사진과 함께 알려 드립니다.',
    photo: '완료 보고 사진 ',
    back: '진행 화면으로',
    docLoading: '확인서를 불러오는 중…',
    pinTitle: '접근 번호',
    pinLead: '담당자에게 안내받으신 번호(연락처 뒤 4자리)를 적어 주세요.',
    pinBtn: '확인',
    pinWrong: '접근 번호가 맞지 않습니다.',
    locked: '잠시 잠겼습니다. 30분 뒤 다시 해 주세요.',
    docGone: '기한이 지났거나 업체가 거둔 확인서입니다. 업체에 문의해 주세요.',
    docMissing: '확인서를 찾을 수 없습니다.',
    decideTitle: '확인',
    // 「수정 요청」 · 「바꿔 주세요」는 없앴다 — 고칠 것은 업체에 직접 (2026-12-07 대표님 — 5차 리허설 F13 · F32, 서버 422 change_by_contact)
    decideLead:
      '내용을 확인하셨으면 성함을 적고 「확인합니다」를 눌러 주세요. 고칠 곳이 있으면 업체에 직접 말씀해 주세요 — 고친 확인서를 다시 보내 드립니다.',
    byContact: '날짜를 바꾸려면 업체에 직접 말씀해 주세요.',
    signer: '성함',
    reasonLabel: '고칠 부분 (선택, 여럿 고를 수 있습니다)',
    memo: '요청 사항 (선택)',
    approve: '확인합니다',
    reject: '수정 요청',
    print: '인쇄 · PDF 저장',
    nameEmpty: '성함을 적어 주세요.',
    doneApproved: '확인이 끝났습니다',
    doneRejected: '수정 요청을 보냈습니다',
    doneHint: '담당자가 확인한 뒤 연락드립니다.',
    expired: '답할 수 있는 기한이 지났습니다. 업체에 문의해 주세요.',
    foot: '이 주소는 고객님만 보시는 링크입니다. 다른 사람에게 보내지 마세요.',
    // 잔금을 모두 받은 날 + 1년이면 링크가 닫힌다 (2026-12-07 대표님 「계약 잔금을 받은 날로부터 1년」 — 서버 customer-link.js linkUntilOf. 그 전에는 link_until 이 없어 이 줄도 없다)
    // A/S 접수는 SEGAN 앱에서 (2026-12-07 대표님 5차 리허설 F26)
    linkUntil: '이 링크는 {day}까지 열 수 있습니다. A/S 접수는 SEGAN 앱 「내 프로젝트」에서 해 주세요.',
    generic: '처리하지 못했습니다. 잠시 후 다시 시도해 주세요.',
    // 앱에서 보기 (2026-12-08 대표님 「고객 단추는 고객 링크 하나만 — 그 화면에서 로그인하면 앱 계정에 이어진다」)
    appTitle: '앱에서 보기',
    appLead: 'SEGAN 앱에 로그인하면 이 프로젝트가 「내 프로젝트」에 이어져, 진행 · 설치 날 · 결제 · A/S 를 앱에서 볼 수 있습니다.',
    appBtn: '앱에서 보기',
    // 모두 확인 (2026-12-09)
    allBtn: '모두 확인 ({n}장)',
    allTitle: '확인서 모두 확인',
    allLead: '아래 확인서를 한 번에 확인합니다. 내용은 진행 화면의 확인서 목록에서 한 장씩 열어 보실 수 있습니다.',
    allSum: '합계 (부가세 포함)',
    allNoPrice: '금액 없음',
    allPin: '접근 번호가 걸린 확인서 {n}장은 목록에서 한 장씩 열어 확인해 주세요.',
    allNone: '한 번에 확인할 확인서가 없습니다.',
    allGo: '모두 확인합니다',
    allDone: '{n}장 확인이 끝났습니다',
    allFailed: '확인하지 못한 확인서',
    // 여러 번에 나눠 보내다 중간에 막혔다 (2026-12-09 — 서버는 한 번에 8장까지)
    allStopped: '나머지 {n}장은 아직 확인되지 않았습니다. 진행 화면으로 돌아가 다시 확인해 주세요.',
  };

  var S = {
    base: '',
    token: '',
    data: null, // POST /public/project 의 data
    state: 'loading', // loading | ready | gone | fail
    busy: false,
    msg: null, // 설치 날 칸 글 { text, err }
    doc: null, // 연 확인서 { id, item, pin, needPin, pinErr, loading, err, data, reasonsOpen, done, decErr }
    all: null, // 모두 확인 { loading, err, items, pinSkipped, decErr, results }
    bound: false,
  };

  // ── 글자 ───────────────────────────────────────────────
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function two(n) {
    return String(n).padStart(2, '0');
  }
  /** 한국 날짜 「2026.12.10」 */
  function kstDay(iso) {
    var ms = Date.parse(iso || '');
    if (!Number.isFinite(ms)) return '';
    var d = new Date(ms + 9 * 3600000);
    return d.getUTCFullYear() + '.' + two(d.getUTCMonth() + 1) + '.' + two(d.getUTCDate());
  }
  /** 한국 시각 「12.10 (목) 09:00」 */
  function kstText(iso) {
    var ms = Date.parse(iso || '');
    if (!Number.isFinite(ms)) return '';
    var d = new Date(ms + 9 * 3600000);
    return (
      two(d.getUTCMonth() + 1) +
      '.' +
      two(d.getUTCDate()) +
      ' (' +
      WEEK[d.getUTCDay()] +
      ') ' +
      two(d.getUTCHours()) +
      ':' +
      two(d.getUTCMinutes())
    );
  }
  function obj(v) {
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  }
  function list(v) {
    return Array.isArray(v) ? v.filter(obj) : [];
  }

  // ── 토큰 ───────────────────────────────────────────────
  function store() {
    try {
      return sessionStorage.getItem(KEY) || '';
    } catch {
      return '';
    }
  }
  function put(val) {
    try {
      if (val) sessionStorage.setItem(KEY, val);
      else sessionStorage.removeItem(KEY);
    } catch {
      /* 저장소를 못 쓰면 이 페이지에서만 */
    }
  }
  /**
   * 주소의 #t= 토큰을 꺼내 이 탭 저장소로 옮기고 주소에서 지운다 (보이는 주소 · 방문 기록에 남지 않게).
   * 주소에 없으면 저장소의 것 (새로 고침).
   */
  function takeToken() {
    var h = String(location.hash || '').replace(/^#/, '');
    var m = /(?:^|&)t=([^&]*)/.exec(h);
    if (m) {
      var t = '';
      try {
        t = decodeURIComponent(m[1]);
      } catch {
        t = '';
      }
      try {
        history.replaceState(null, '', location.pathname + location.search);
      } catch {
        location.hash = '';
      }
      if (TOKEN_RE.test(t)) {
        put(t);
        return t;
      }
      put('');
      return '';
    }
    var kept = store();
    return TOKEN_RE.test(kept) ? kept : '';
  }

  // ── 서버 ───────────────────────────────────────────────
  /** POST — 본문에 토큰을 넣는다 → { ok, status, body } (끊기면 status 0) */
  async function post(path, extra) {
    if (!S.base) return { ok: false, status: 0, body: {} };
    var payload = Object.assign({}, extra || {}, { token: S.token });
    try {
      var res = await fetch(S.base + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
      var json = {};
      try {
        json = (await res.json()) || {};
      } catch {
        json = {};
      }
      return { ok: res.ok && json.success === true, status: res.status, body: json };
    } catch {
      return { ok: false, status: 0, body: {} };
    }
  }
  function errText(r, fallback) {
    return (r && r.body && typeof r.body.message === 'string' && r.body.message) || fallback || TEXT.generic;
  }

  // ── 판정 (순수 — 시험이 직접 부른다) ───────────────────
  /** 고객이 답할 수 있는 설치 일정 | null */
  function installOf(data) {
    var s = obj(data) && obj(data.schedules);
    var i = s && obj(s.install);
    if (!i || !UUID_RE.test(String(i.id || '')) || !Number.isFinite(Date.parse(i.scheduled_at || ''))) return null;
    if (i.status && OPEN.indexOf(i.status) < 0) return null;
    return i;
  }
  /** 연 확인서에 지금 답할 수 있나 — 답이 없고 기한이 남았다 */
  function canDecide(d, nowMs) {
    if (!obj(d) || d.decision) return false;
    var exp = Date.parse(d.expires_at || '');
    return !(Number.isFinite(exp) && exp <= (nowMs == null ? Date.now() : nowMs));
  }

  // ── 그리기 ─────────────────────────────────────────────
  function root() {
    return document.getElementById('cuMain');
  }

  function centerHtml(title, hint, retry) {
    return (
      '<section class="cu-center" data-cu="' +
      (retry ? 'fail' : 'gone') +
      '" role="alert"><h1 class="cu-center-title">' +
      esc(title) +
      '</h1><p class="cu-note">' +
      esc(hint) +
      '</p>' +
      (retry
        ? '<div class="cu-acts"><button type="button" class="mk-btn" data-cu-act="retry">' + esc(TEXT.retry) + '</button></div>'
        : '') +
      '</section>'
    );
  }

  function headHtml(d) {
    var c = obj(d.company) || {};
    var p = obj(d.project) || {};
    return (
      '<header class="cu-head" data-cu="head">' +
      (c.name ? '<p class="cu-company">' + esc(c.name) + '</p>' : '') +
      '<h1 class="cu-title">' +
      esc(p.title || '프로젝트') +
      '</h1>' +
      (p.customer_name_masked ? '<p class="cu-who">' + esc(p.customer_name_masked + TEXT.sir) + '</p>' : '') +
      '</header>'
    );
  }

  function stepsHtml(d) {
    var steps = list(d.steps);
    var p = obj(d.project) || {};
    // 「지금」 글 — 띠의 지금 칸과 같게 (서버 steps 가 정본, 2026-12-07 D3). 띠가 없으면 예전 stage_label
    var cur = steps.filter(function (s) {
      return s && s.current === true && typeof s.label === 'string' && s.label;
    })[0];
    var nowLabel = cur ? cur.label : p.stage_label || '';
    if (!steps.length && !nowLabel) return '';
    return (
      '<section class="cu-sec" data-cu="steps"><h2 class="cu-h2">' +
      esc(TEXT.steps) +
      '</h2>' +
      (steps.length
        ? '<ol class="cu-steps" style="--cu-n:' +
          steps.length +
          '">' +
          steps
            .map(function (s) {
              return (
                '<li class="cu-step' +
                (s.done ? ' is-done' : '') +
                (s.current ? ' is-current' : '') +
                '"' +
                (s.current ? ' aria-current="step"' : '') +
                '><span>' +
                esc(s.label || '') +
                '</span></li>'
              );
            })
            .join('') +
          '</ol>'
        : '') +
      (nowLabel ? '<p class="cu-stage">' + esc(TEXT.now) + '<b>' + esc(nowLabel) + '</b></p>' : '') +
      '</section>'
    );
  }

  function installHtml(i) {
    var asked = !!i.change_requested_at;
    var ok = !asked && !!i.confirmed_at;
    var btn = function (act, label, solid) {
      return (
        '<button type="button" class="mk-btn' +
        (solid ? ' mk-btn--solid' : '') +
        '" data-cu-act="' +
        act +
        '"' +
        (S.busy ? ' disabled' : '') +
        '>' +
        esc(label) +
        '</button>'
      );
    };
    return (
      '<div class="cu-install" data-cu="install"><p class="cu-line"><span>' +
      esc(TEXT.install) +
      '</span> <b>' +
      esc(kstText(i.scheduled_at)) +
      '</b>' +
      (ok ? ' <small data-cu="confirmed">' + esc(TEXT.confirmed) + '</small>' : '') +
      (asked ? ' <small data-cu="asked">' + esc(TEXT.asked) + '</small>' : '') +
      '</p>' +
      (ok ? '' : '<div class="cu-acts">' + btn('ok', TEXT.ok, false) + '</div>') +
      '<p class="cu-note" data-cu="by-contact">' +
      esc(TEXT.byContact) +
      '</p>' +
      (S.msg
        ? '<p class="' +
          (S.msg.err ? 'mk-error' : 'cu-note') +
          '" data-cu="install-msg"' +
          (S.msg.err ? ' role="alert"' : ' role="status"') +
          '>' +
          esc(S.msg.text) +
          '</p>'
        : '') +
      '</div>'
    );
  }

  function scheduleHtml(d) {
    var s = obj(d.schedules) || {};
    var m = obj(s.measure);
    var mAt = m && Number.isFinite(Date.parse(m.scheduled_at || '')) ? m.scheduled_at : '';
    var raw = obj(s.install);
    var i = installOf(d);
    var rawAt = raw && Number.isFinite(Date.parse(raw.scheduled_at || '')) ? raw.scheduled_at : '';
    var body =
      (mAt
        ? '<p class="cu-line" data-cu="measure"><span>' + esc(TEXT.measure) + '</span> <b>' + esc(kstText(mAt)) + '</b></p>'
        : '') +
      (i
        ? installHtml(i)
        : rawAt
          ? '<p class="cu-line" data-cu="install"><span>' + esc(TEXT.install) + '</span> <b>' + esc(kstText(rawAt)) + '</b></p>'
          : '');
    return (
      '<section class="cu-sec" data-cu="schedules"><h2 class="cu-h2">' +
      esc(TEXT.schedule) +
      '</h2>' +
      (body || '<p class="cu-note">' + esc(TEXT.noSchedule) + '</p>') +
      '</section>'
    );
  }

  function confirmsHtml(d) {
    var items = list(d.confirmations).filter(function (c) {
      return UUID_RE.test(String(c.id || ''));
    });
    return (
      '<section class="cu-sec" data-cu="confirmations"><h2 class="cu-h2">' +
      esc(TEXT.confirms) +
      '</h2>' +
      (items.length
        ? '<ul class="cu-list">' +
          items
            .map(function (c) {
              var bits = [];
              if (c.sent_at) bits.push(TEXT.sentAt + kstDay(c.sent_at));
              if (CONFIRM_STATUS[c.status]) bits.push(CONFIRM_STATUS[c.status]);
              if (c.status === 'sent' && c.expires_at && kstDay(c.expires_at)) bits.push(kstDay(c.expires_at) + TEXT.until);
              if (c.pin_required) bits.push(TEXT.pinNeed);
              return (
                '<li><button type="button" class="cu-row" data-cu-act="open" data-id="' +
                esc(c.id) +
                '"><b>' +
                esc(c.title || TEXT.confirmTitle) +
                '</b><small>' +
                esc(bits.join(' · ')) +
                '</small><span class="cu-chev" aria-hidden="true">›</span></button></li>'
              );
            })
            .join('') +
          '</ul>' +
          allBtnHtml(items)
        : '<p class="cu-note">' + esc(TEXT.noConfirms) + '</p>') +
      '</section>'
    );
  }

  /** 답하지 않은 · 접근 번호 없는 확인서가 둘 이상이면 「모두 확인 (n장)」 (2026-12-09) */
  function openToAll(items) {
    return items.filter(function (c) {
      return c.status === 'sent' && !c.pin_required;
    });
  }
  function allBtnHtml(items) {
    var n = openToAll(items).length;
    if (n < 2) return '';
    return (
      '<div class="cu-acts"><button type="button" class="mk-btn mk-btn--solid" data-cu-act="all-open">' +
      esc(TEXT.allBtn.replace('{n}', n)) +
      '</button></div>'
    );
  }

  function reportsHtml(d) {
    var items = list(d.reports);
    return (
      '<section class="cu-sec" data-cu="reports"><h2 class="cu-h2">' +
      esc(TEXT.reports) +
      '</h2>' +
      (items.length
        ? items
            .map(function (r) {
              var photos = (Array.isArray(r.photos) ? r.photos : []).filter(function (u) {
                return typeof u === 'string' && /^https:\/\//.test(u);
              });
              var note = typeof r.note === 'string' ? r.note : '';
              var head = [kstDay(r.created_at), typeof r.by === 'string' ? r.by : ''].filter(Boolean).join(' · ');
              return (
                '<article class="cu-report" data-cu="report">' +
                (head ? '<p class="cu-line"><b>' + esc(head) + '</b></p>' : '') +
                (note ? '<p class="cu-body">' + esc(note) + '</p>' : '') +
                (photos.length
                  ? '<div class="cu-photos">' +
                    photos
                      .map(function (u, n) {
                        return (
                          '<a href="' +
                          esc(u) +
                          '" target="_blank" rel="noopener noreferrer"><img src="' +
                          esc(u) +
                          '" alt="' +
                          esc(TEXT.photo + (n + 1)) +
                          '" loading="lazy" referrerpolicy="no-referrer" /></a>'
                        );
                      })
                      .join('') +
                    '</div>'
                  : '') +
                '</article>'
              );
            })
            .join('')
        : '<p class="cu-note">' + esc(TEXT.noReports) + '</p>') +
      '</section>'
    );
  }

  /**
   * 「앱에서 보기」 — 마이페이지로 가서 로그인한 계정과 이 프로젝트를 잇는다 (segan/customer-install.js 가 받는다).
   * 토큰은 fragment 로 넘긴다 (서버 · Referer 에 남지 않는다 — 받는 쪽이 주소에서 바로 지운다).
   */
  function appHtml() {
    return (
      '<section class="cu-sec" data-cu="app"><h2 class="cu-h2">' +
      esc(TEXT.appTitle) +
      '</h2><p class="cu-note">' +
      esc(TEXT.appLead) +
      '</p><div class="cu-acts"><button type="button" class="mk-btn" data-cu-act="app">' +
      esc(TEXT.appBtn) +
      '</button></div></section>'
    );
  }

  /** 진행 화면 전체 (data → HTML) */
  function pageHtml(d) {
    return (
      headHtml(d) +
      stepsHtml(d) +
      scheduleHtml(d) +
      confirmsHtml(d) +
      reportsHtml(d) +
      appHtml() +
      (kstDay(d.link_until) ? '<p class="cu-note" data-cu="link-until">' + esc(TEXT.linkUntil.replace('{day}', kstDay(d.link_until))) + '</p>' : '') +
      '<p class="cu-foot">' +
      esc(TEXT.foot) +
      '</p>'
    );
  }

  /** 지금 상태대로 그린다 (확인서를 연 동안은 그 화면 — 문서 칸은 다시 그리지 않는다) */
  function render() {
    var el = root();
    if (!el) return;
    if (S.doc) return;
    if (S.all) {
      el.setAttribute('aria-busy', S.all.loading ? 'true' : 'false');
      el.innerHTML = allHtml(S.all);
      return;
    }
    el.setAttribute('aria-busy', S.state === 'loading' ? 'true' : 'false');
    if (S.state === 'loading') el.innerHTML = '<p class="cu-note cu-loading">' + esc(TEXT.loading) + '</p>';
    else if (S.state === 'gone') el.innerHTML = centerHtml(TEXT.goneTitle, TEXT.goneHint, false);
    else if (S.state === 'fail') el.innerHTML = centerHtml(TEXT.failTitle, TEXT.failHint, true);
    else el.innerHTML = pageHtml(S.data);
  }

  /** 설치 날 칸만 다시 (적던 글이 없는 때만 부른다) */
  function repaintInstall() {
    var box = root() && root().querySelector('[data-cu="schedules"]');
    if (!box || !S.data) return render();
    var tmp = document.createElement('div');
    tmp.innerHTML = scheduleHtml(S.data);
    box.replaceWith(tmp.firstChild);
  }

  // ── 진행 화면 읽기 ─────────────────────────────────────
  async function load() {
    if (!S.token) {
      S.state = 'gone';
      render();
      return;
    }
    var r = await post('/public/project');
    if (r.ok && obj(r.body.data)) {
      S.data = r.body.data;
      S.state = 'ready';
    } else if (r.status === 404 || r.status === 422) {
      put('');
      S.data = null;
      S.state = 'gone'; // 서버 글(「링크가 없습니다. …」)은 제목과 겹쳐 안내 한 줄만 쓴다
    } else if (!S.data) {
      S.state = 'fail';
    }
    render();
  }

  // ── 설치 날 ─────────────────────────────────────────────
  async function sendInstall(what, note) {
    var i = installOf(S.data);
    if (!i || S.busy) return;
    S.busy = true;
    S.msg = null;
    repaintInstall();
    var r = await post(
      '/public/project/install/' + i.id + '/' + (what === 'ok' ? 'confirm' : 'change'),
      what === 'ok' ? null : { note: note || null }
    );
    S.busy = false;
    if (r.ok && obj(r.body.data)) {
      var d = r.body.data;
      S.data.schedules.install = Object.assign({}, i, {
        scheduled_at: d.scheduled_at || i.scheduled_at,
        confirmed_at: d.customer_confirmed_at || null,
        change_requested_at: d.customer_change_requested_at || null,
      });
      S.msg = { text: what === 'ok' ? TEXT.sentOk : TEXT.sentChange, err: false };
    } else {
      if (r.status === 404 && !installOf(S.data)) put('');
      S.msg = { text: errText(r), err: true };
    }
    repaintInstall();
  }

  // ── 확인서 ─────────────────────────────────────────────
  function docItem(id) {
    return (
      list(S.data && S.data.confirmations).filter(function (c) {
        return c.id === id;
      })[0] || null
    );
  }

  /** 확인서 화면의 뼈대 — 문서 칸 · 답하기 칸은 따로 채운다 */
  function docShellHtml(doc) {
    return (
      '<div class="cu-doc" data-cu="doc"><div class="cu-bar"><button type="button" class="mk-btn" data-cu-act="back">‹ ' +
      esc(TEXT.back) +
      '</button></div><h1 class="cu-title" data-cu="doc-title">' +
      esc((doc.item && doc.item.title) || TEXT.confirmTitle) +
      '</h1><div data-cu="doc-body"></div><div data-cu="decide"></div></div>'
    );
  }

  function pinHtml(doc) {
    return (
      '<form class="cu-sec cu-form" data-cu-form="pin" novalidate><h2 class="cu-h2">' +
      esc(TEXT.pinTitle) +
      '</h2><p class="cu-note">' +
      esc(TEXT.pinLead) +
      '</p><label class="mk-input"><span>' +
      esc(TEXT.pinTitle) +
      '</span><input name="pin" type="tel" inputmode="numeric" autocomplete="off" maxlength="12" /></label>' +
      (doc.pinErr ? '<p class="mk-error" role="alert" data-cu="pin-err">' + esc(doc.pinErr) + '</p>' : '') +
      '<div class="cu-acts"><button type="submit" class="mk-btn mk-btn--solid"' +
      (doc.loading ? ' disabled' : '') +
      '>' +
      esc(TEXT.pinBtn) +
      '</button></div></form>'
    );
  }

  function decideHtml(doc) {
    var d = doc.data;
    if (!d) return '';
    var done = doc.done || d.decision;
    if (done)
      return (
        '<section class="cu-sec" data-cu="done" role="status"><h2 class="cu-h2">' +
        esc(done === 'approved' ? TEXT.doneApproved : TEXT.doneRejected) +
        '</h2><p class="cu-note">' +
        esc(TEXT.doneHint) +
        '</p><div class="cu-acts"><button type="button" class="mk-btn" data-cu-act="print">' +
        esc(TEXT.print) +
        '</button></div></section>'
      );
    if (!canDecide(d))
      return (
        '<section class="cu-sec" data-cu="expired"><p class="cu-note">' +
        esc(TEXT.expired) +
        '</p><div class="cu-acts"><button type="button" class="mk-btn" data-cu-act="print">' +
        esc(TEXT.print) +
        '</button></div></section>'
      );
    return (
      '<form class="cu-sec cu-form" data-cu-form="decide" novalidate><h2 class="cu-h2">' +
      esc(TEXT.decideTitle) +
      '</h2><p class="cu-note">' +
      esc(TEXT.decideLead) +
      '</p><label class="mk-input"><span>' +
      esc(TEXT.signer) +
      '</span><input name="signer_name" type="text" autocomplete="name" maxlength="50" /></label>' +
      '<p class="mk-error" role="alert" data-cu="decide-err"' +
      (doc.decErr ? '' : ' hidden') +
      '>' +
      esc(doc.decErr || '') +
      '</p><div class="cu-acts"><button type="button" class="mk-btn mk-btn--solid" data-cu-act="approve">' +
      esc(TEXT.approve) +
      '</button><button type="button" class="mk-btn" data-cu-act="print">' +
      esc(TEXT.print) +
      '</button></div></form>'
    );
  }

  function docPart(name) {
    var el = root();
    return el && el.querySelector('[data-cu="' + name + '"]');
  }

  /**
   * 확인서 틀 — 문서 높이만큼 늘이고, 문서가 화면보다 넓으면(A4 가로 869px 등) 폭에 맞춰 줄인다
   * (2026-12-05 리허설 F15 「확인서 오른쪽이 잘림」). 인쇄는 틀 안 문서 그대로
   */
  function fitFrame(frame, box) {
    var root = frame.contentDocument.documentElement;
    var h = root.scrollHeight;
    var docW = root.scrollWidth;
    var boxW = box.clientWidth;
    if (h) frame.style.height = h + 24 + 'px';
    if (!(docW > boxW && boxW > 0)) return;
    var k = boxW / docW;
    frame.style.width = docW + 'px';
    frame.style.transform = 'scale(' + k + ')';
    frame.style.transformOrigin = '0 0';
    frame.setAttribute('data-fit', String(Math.round(k * 100) / 100));
    box.style.height = Math.ceil((h + 24) * k) + 'px';
    box.style.overflow = 'hidden';
  }

  /** 문서 칸 — 접근 번호 · 오류 · 불러오는 중 · 본문(iframe 은 한 번만 넣는다) */
  function paintDocBody() {
    var doc = S.doc;
    var body = docPart('doc-body');
    if (!doc || !body) return;
    if (doc.data) {
      if (body.querySelector('iframe')) return;
      body.innerHTML = '';
      var frame = document.createElement('iframe');
      frame.className = 'cu-frame';
      frame.title = (doc.data.title || TEXT.confirmTitle) + '';
      // 본문은 서버가 그린 문서 HTML 뿐 — 스크립트는 돌리지 않는다 (높이 재기 · 인쇄만 바깥에서)
      frame.setAttribute('sandbox', 'allow-same-origin allow-modals');
      frame.setAttribute('referrerpolicy', 'no-referrer');
      frame.addEventListener('load', function () {
        try {
          fitFrame(frame, body);
        } catch {
          frame.style.height = '120vh';
        }
      });
      frame.srcdoc = String(doc.data.html || '');
      body.appendChild(frame);
      return;
    }
    if (doc.needPin) body.innerHTML = pinHtml(doc);
    else if (doc.err) body.innerHTML = '<p class="mk-error cu-sec" role="alert" data-cu="doc-err">' + esc(doc.err) + '</p>';
    else body.innerHTML = '<p class="cu-note cu-loading">' + esc(TEXT.docLoading) + '</p>';
  }

  function paintDecide() {
    var box = docPart('decide');
    if (box && S.doc) box.innerHTML = decideHtml(S.doc);
  }

  async function fetchDoc() {
    var doc = S.doc;
    if (!doc) return;
    doc.loading = true;
    doc.err = '';
    paintDocBody();
    var r = await post('/public/project/confirmations/' + doc.id, doc.pin ? { pin: doc.pin } : null);
    if (S.doc !== doc) return;
    doc.loading = false;
    if (r.ok && obj(r.body.data) && typeof r.body.data.html === 'string') {
      doc.data = r.body.data;
      doc.needPin = false;
      doc.pinErr = '';
      var t = docPart('doc-title');
      if (t && doc.data.title) t.textContent = doc.data.title;
    } else if (r.status === 401) {
      doc.needPin = true;
      doc.pinErr = doc.pin ? errText(r, TEXT.pinWrong) : '';
      doc.pin = '';
    } else {
      doc.needPin = false;
      doc.err =
        r.status === 429
          ? errText(r, TEXT.locked)
          : r.status === 410
            ? errText(r, TEXT.docGone)
            : r.status === 404
              ? errText(r, TEXT.docMissing)
              : errText(r);
    }
    paintDocBody();
    paintDecide();
    if (doc.needPin) {
      var input = root() && root().querySelector('[data-cu-form="pin"] input');
      if (input && input.focus) input.focus();
    }
  }

  /** 확인서를 연다 — 접근 번호가 필요한 확인서는 번호 칸부터 */
  function openDoc(id) {
    var item = docItem(id);
    if (!item) return;
    S.doc = {
      id: id,
      item: item,
      pin: '',
      needPin: item.pin_required === true,
      pinErr: '',
      loading: false,
      err: '',
      data: null,
      reasonsOpen: false,
      done: '',
      decErr: '',
    };
    var el = root();
    el.setAttribute('aria-busy', 'false');
    el.innerHTML = docShellHtml(S.doc);
    try {
      history.pushState({ cu: 'doc' }, '', location.pathname + location.search);
    } catch {
      /* 뒤로 가기 없이도 「진행 화면으로」 단추가 있다 */
    }
    if (window.scrollTo) window.scrollTo(0, 0);
    if (S.doc.needPin) {
      paintDocBody();
      var input = el.querySelector('[data-cu-form="pin"] input');
      if (input && input.focus) input.focus();
    } else fetchDoc();
  }

  /** 진행 화면으로 — 답했으면 다시 읽어 확인서 줄을 고친다 */
  function closeDoc(fromHistory) {
    if (!S.doc) return;
    var answered = !!S.doc.done;
    S.doc = null;
    if (!fromHistory) {
      try {
        if (history.state && history.state.cu === 'doc') history.back();
      } catch {
        /* 그대로 */
      }
    }
    render();
    if (window.scrollTo) window.scrollTo(0, 0);
    if (answered) load();
  }

  function decideForm() {
    return root() && root().querySelector('form[data-cu-form="decide"]');
  }

  async function decide(decision) {
    var doc = S.doc;
    var form = decideForm();
    if (!doc || !form || S.busy) return;
    var nameEl = form.querySelector('[name="signer_name"]');
    var memoEl = form.querySelector('[name="memo"]');
    var name = nameEl ? String(nameEl.value || '').trim() : '';
    var errEl = form.querySelector('[data-cu="decide-err"]');
    var showErr = function (text) {
      doc.decErr = text;
      if (errEl) {
        errEl.textContent = text;
        errEl.hidden = !text;
      }
    };
    showErr('');
    if (!name) {
      showErr(TEXT.nameEmpty);
      if (nameEl && nameEl.focus) nameEl.focus();
      return;
    }
    var reasons = [].slice
      .call(form.querySelectorAll('input[name="reason"]'))
      .filter(function (b) {
        return b.checked;
      })
      .map(function (b) {
        return b.value;
      });
    var buttons = [].slice.call(form.querySelectorAll('button'));
    S.busy = true;
    buttons.forEach(function (b) {
      b.disabled = true;
    });
    var body = {
      decision: decision,
      signer_name: name,
      memo: memoEl ? memoEl.value : '',
      reasons: decision === 'rejected' ? reasons : [],
    };
    if (doc.pin) body.pin = doc.pin;
    var r = await post('/public/project/confirmations/' + doc.id + '/decide', body);
    S.busy = false;
    if (S.doc !== doc) return;
    if (r.ok) {
      doc.done = decision;
      paintDecide();
      return;
    }
    buttons.forEach(function (b) {
      b.disabled = false;
    });
    showErr(errText(r));
  }

  // ── 모두 확인 (2026-12-09) ─────────────────────────────
  function won(n) {
    return Number(n).toLocaleString('ko-KR') + '원';
  }

  function allHtml(a) {
    var head =
      '<div class="cu-doc" data-cu="all"><div class="cu-bar"><button type="button" class="mk-btn" data-cu-act="all-back">‹ ' +
      esc(TEXT.back) +
      '</button></div><h1 class="cu-title">' +
      esc(TEXT.allTitle) +
      '</h1>';
    if (a.loading) return head + '<p class="cu-note cu-loading">' + esc(TEXT.loading) + '</p></div>';
    if (a.err) return head + '<p class="mk-error" role="alert">' + esc(a.err) + '</p></div>';
    if (a.results) {
      var ok = a.results.filter(function (x) {
        return x.ok;
      });
      var bad = a.results.filter(function (x) {
        return !x.ok;
      });
      var nameOf = function (id) {
        var it = a.items.filter(function (x) {
          return x.id === id;
        })[0];
        return (it && it.title) || TEXT.confirmTitle;
      };
      return (
        head +
        '<section class="cu-sec" data-cu="all-done" role="status"><h2 class="cu-h2">' +
        esc(TEXT.allDone.replace('{n}', ok.length)) +
        '</h2><p class="cu-note">' +
        esc(TEXT.doneHint) +
        '</p>' +
        (a.stopped
          ? '<p class="mk-error" role="alert" data-cu="all-stopped">' +
            esc(TEXT.allStopped.replace('{n}', a.stopped.left)) +
            '</p><p class="cu-note">' +
            esc(a.stopped.message) +
            '</p>'
          : '') +
        (bad.length
          ? '<p class="mk-error" role="alert">' +
            esc(TEXT.allFailed) +
            '</p><ul class="cu-list">' +
            bad
              .map(function (x) {
                return '<li class="cu-row"><b>' + esc(nameOf(x.id)) + '</b><small>' + esc(x.message || TEXT.generic) + '</small></li>';
              })
              .join('') +
            '</ul>'
          : '') +
        '</section></div>'
      );
    }
    var items = a.items || [];
    var sum = 0;
    var priced = true;
    var rows = items
      .map(function (x) {
        var has = typeof x.total === 'number' && isFinite(x.total);
        if (has) sum += x.total;
        else priced = false;
        return (
          '<li class="cu-row"><b>' +
          esc(x.title || TEXT.confirmTitle) +
          '</b><small>' +
          esc((has ? won(x.total) : TEXT.allNoPrice) + (x.expires_at && kstDay(x.expires_at) ? ' · ' + kstDay(x.expires_at) + TEXT.until : '')) +
          '</small></li>'
        );
      })
      .join('');
    var pin = a.pinSkipped ? '<p class="cu-note">' + esc(TEXT.allPin.replace('{n}', a.pinSkipped)) + '</p>' : '';
    if (items.length < 1) return head + '<p class="cu-note">' + esc(TEXT.allNone) + '</p>' + pin + '</div>';
    return (
      head +
      '<section class="cu-sec"><p class="cu-note">' +
      esc(TEXT.allLead) +
      '</p><ul class="cu-list" data-cu="all-list">' +
      rows +
      '</ul><p class="cu-sum"><span>' +
      esc(TEXT.allSum) +
      '</span> <b data-cu="all-sum">' +
      esc(won(sum) + (priced ? '' : ' + ' + TEXT.allNoPrice)) +
      '</b></p>' +
      pin +
      '</section><form class="cu-sec cu-form" data-cu-form="all" novalidate><label class="mk-input"><span>' +
      esc(TEXT.signer) +
      '</span><input name="signer_name" type="text" autocomplete="name" maxlength="50" /></label>' +
      '<p class="mk-error" role="alert" data-cu="all-err"' +
      (a.decErr ? '' : ' hidden') +
      '>' +
      esc(a.decErr || '') +
      '</p><div class="cu-acts"><button type="button" class="mk-btn mk-btn--solid" data-cu-act="all-go">' +
      esc(TEXT.allGo) +
      '</button></div></form></div>'
    );
  }

  /** 모두 확인 화면 — 지금 답할 확인서와 금액을 서버에서 다시 읽는다 (목록은 금액을 싣지 않는다) */
  async function openAll() {
    if (S.busy) return;
    S.all = { loading: true, err: '', items: [], pinSkipped: 0, max: 0, decErr: '', results: null, stopped: null };
    render();
    if (window.scrollTo) window.scrollTo(0, 0);
    var a = S.all;
    var r = await post('/public/project/confirmations/pending');
    if (S.all !== a) return;
    a.loading = false;
    if (r.ok && obj(r.body.data)) {
      a.items = list(r.body.data.items).filter(function (x) {
        return x && UUID_RE.test(String(x.id || ''));
      });
      a.pinSkipped = Number(r.body.data.pin_skipped) || 0;
      // 한 번에 답할 수 있는 장수 — 「모두 확인합니다」가 이 장수씩 잘라 보낸다 (없으면 0 = 한 번에)
      var max = Number(r.body.data.max);
      a.max = Number.isInteger(max) && max > 0 ? max : 0;
    } else a.err = errText(r);
    render();
  }

  function closeAll() {
    var answered = !!(S.all && S.all.results);
    S.all = null;
    render();
    if (window.scrollTo) window.scrollTo(0, 0);
    if (answered) load();
  }

  async function decideAll() {
    var a = S.all;
    var form = root() && root().querySelector('form[data-cu-form="all"]');
    if (!a || !form || S.busy) return;
    var nameEl = form.querySelector('[name="signer_name"]');
    var name = nameEl ? String(nameEl.value || '').trim() : '';
    var errEl = form.querySelector('[data-cu="all-err"]');
    var showErr = function (text) {
      a.decErr = text;
      if (errEl) {
        errEl.textContent = text;
        errEl.hidden = !text;
      }
    };
    showErr('');
    if (!name) {
      showErr(TEXT.nameEmpty);
      if (nameEl && nameEl.focus) nameEl.focus();
      return;
    }
    var buttons = [].slice.call(form.querySelectorAll('button'));
    S.busy = true;
    buttons.forEach(function (b) {
      b.disabled = true;
    });
    // 서버는 한 번에 max 장까지만 받는다 (pending 답의 max — 워커 DECIDE_ALL_MAX). 그보다 많으면 max 장씩 잘라 차례로 보낸다.
    // max 를 모르면 한 번에 보낸다 (예전 그대로).
    var ids = a.items.map(function (x) {
      return x.id;
    });
    var size = a.max > 0 ? a.max : ids.length;
    var results = [];
    var failed = null;
    var sent = 0;
    while (sent < ids.length) {
      var r = await post('/public/project/confirmations/decide-all', {
        ids: ids.slice(sent, sent + size),
        signer_name: name,
      });
      if (S.all !== a) {
        // 보내는 사이 이 화면을 떠났다 — 남은 묶음은 보내지 않는다. 이미 답이 된 묶음이 있으면 목록을 다시 읽는다
        S.busy = false;
        if ((sent > 0 || r.ok) && !S.all) load();
        return;
      }
      if (!r.ok || !obj(r.body.data)) {
        failed = r;
        break;
      }
      results = results.concat(list(r.body.data.results));
      sent += size;
    }
    S.busy = false;
    if (failed && !sent) {
      buttons.forEach(function (b) {
        b.disabled = false;
      });
      showErr(errText(failed));
      return;
    }
    // 중간에 막히면 거기서 멈춘다 — 앞 묶음은 이미 답이 됐으니 결과 화면에 몇 장이 됐는지 · 몇 장이 남았는지 알린다
    a.results = results;
    a.stopped = failed ? { left: ids.length - sent, message: errText(failed) } : null;
    render();
  }

  function printDoc() {
    var frame = root() && root().querySelector('iframe.cu-frame');
    try {
      if (frame && frame.contentWindow) {
        frame.contentWindow.focus();
        frame.contentWindow.print();
      }
    } catch {
      /* 인쇄를 못 하는 브라우저 */
    }
  }

  // ── 듣기 ───────────────────────────────────────────────
  function onClick(e) {
    var b = e.target && e.target.closest ? e.target.closest('[data-cu-act]') : null;
    if (!b || b.disabled) return;
    var act = b.getAttribute('data-cu-act');
    if (act === 'retry') {
      S.state = 'loading';
      render();
      load();
    } else if (act === 'open') openDoc(b.getAttribute('data-id') || '');
    else if (act === 'back') closeDoc(false);
    else if (act === 'print') printDoc();
    else if (act === 'approve') decide('approved');
    else if (act === 'all-open') openAll();
    else if (act === 'all-back') closeAll();
    else if (act === 'all-go') decideAll();
    else if (act === 'app') {
      if (TOKEN_RE.test(S.token)) location.assign('me.html#customer-link=' + S.token);
    } else if (act === 'ok') {
      if (!S.busy) sendInstall('ok');
    }
  }

  function onSubmit(e) {
    var f = e.target && e.target.closest ? e.target.closest('form[data-cu-form]') : null;
    if (!f) return;
    e.preventDefault();
    var kind = f.getAttribute('data-cu-form');
    if (kind === 'pin' && S.doc) {
      var p = f.querySelector('input[name="pin"]');
      var pin = p ? String(p.value || '').trim() : '';
      if (!pin) {
        if (p && p.focus) p.focus();
        return;
      }
      S.doc.pin = pin;
      S.doc.pinErr = '';
      fetchDoc();
    } else if (kind === 'decide') {
      // 엔터로 보내지 않는다 — 단추로만
    }
  }

  function bind() {
    if (S.bound) return;
    var el = root();
    if (!el) return;
    S.bound = true;
    el.addEventListener('click', onClick);
    el.addEventListener('submit', onSubmit);
    window.addEventListener('popstate', function () {
      if (S.doc) closeDoc(true);
    });
  }

  /** 시작 — 토큰을 주소에서 빼고, 진행 화면을 읽는다 */
  function start() {
    var cfg = window.DADAM_CONFIG || {};
    S.base = ((cfg.workflowApi && cfg.workflowApi.url) || '').replace(/\/+$/, '');
    S.token = takeToken();
    S.data = null;
    S.doc = null;
    S.all = null;
    S.state = 'loading';
    S.busy = false;
    S.msg = null;
    bind();
    render();
    S.ready = load();
    return S.ready;
  }

  window.SeganCustomer = {
    KEY: KEY,
    TEXT: TEXT,
    NOTE_MAX: NOTE_MAX,
    state: S,
    kstText: kstText,
    kstDay: kstDay,
    installOf: installOf,
    canDecide: canDecide,
    pageHtml: pageHtml,
    allHtml: allHtml,
    fitFrame: fitFrame,
    takeToken: takeToken,
    start: start,
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
