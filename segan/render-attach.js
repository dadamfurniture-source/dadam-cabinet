/* ============================================================
   segan/render-attach.js — 연출컷 결과의 「프로젝트로 잇기」 (2026-12-07 대표님 「정한 것 8」)

   스탠다드 등급 밖 업체 계정(다담 공장 · Manager · Expert · Agent 협력업체 구성원)은 연출컷 뒤 「상담 신청」 대신
   그 연출컷의 완성 컷 모두 + 올린 현장 사진을 내 업체 프로젝트의 「상담」 단계 사진으로 넣는다.
   본사(platform) 계정 · Standard 업체 구성원 · 고객은 지금처럼 「상담 신청」 (segan/make.js 가 가른다).

   누구에게 — canAttach(지갑). 지갑 = RPC my_credit_wallet (segan/make.js loadWallet):
     scope 'company' (다담 공장 · 협력업체의 active 구성원 — 다담 공장은 plan 'agent' 로 온다, DB 0057)
     + plan manager · expert · agent + usable 이 false 가 아님 (usable = 업체 status 'active')
     = 서버 canHoldProjects (workflow-api company-projects.js — active 이고 hq 이거나 partner + PROJECT_PLANS).
     본사(platform) 구성원은 지갑이 personal 로 온다 (지갑은 partner · hq 구성원만 company).
     그래도 서버가 403 not_project_company · not_member 를 내면 「상담 신청」 길을 안내한다.

   시트 (SeganShell.sheet — 폰 아래 시트 · PC 옆 패널) 두 갈래:
     내 프로젝트에 넣기   GET /company/projects 목록에서 고른다 (서버가 준 대로 — 휴지통은 서버가 뺀다).
                          제목 · 고객 이름 · 단계, 많으면 찾기 칸
     새 프로젝트 만들기   목록 응답의 can_manage(대표 · 실장)일 때만 — 직원에게는 이 갈래가 없다.
                          칸은 마이페이지 「새 고객 · 프로젝트」와 같다 (segan/partner-projects.js — 프로젝트 이름 ·
                          고객 이름 · 전화(없으면 비움)). 이름 기본값 = 연출컷 품목 이름 (고칠 수 있다)
   고르거나 만든 뒤 POST /company/projects/:id/renders { generation_id }
     → { added, skipped { exists, too_large, bad_type, unreadable, failed, limit }, max, … }
     → 「사진 n장을 상담 단계에 넣었습니다」 + 건너뛴 까닭마다 한 줄 + 「프로젝트 열기」
        (me.html#partner-projects?project=<id> — segan/project-sheet.js 가 받아 그 프로젝트 한 건 창을 연다)
   새 프로젝트를 만들었는데 사진 넣기가 실패하면 — 프로젝트는 남는다고 알리고 「다시 넣기」(만든 프로젝트에 다시 넣는다,
     또 만들지 않는다). 만들기는 X-Idempotency-Key 를 실어 응답을 못 받은 채 다시 눌러도 한 건이다.
   이미 이은 연출컷이 어느 프로젝트에 들어갔는지는 기억하지 않는다 (서버에 길이 없다 — 다시 넣으면 서버가 「이미 넣은 사진」으로 건너뛴다).
   고객 이름 · 전화는 콘솔 · 주소에 싣지 않는다.

   쓰는 페이지: segan/make.html (make.js 보다 먼저 싣는다)
   의존: js/config.js (workflowApi.url) · segan/shell.js (SeganShell.sheet)
   ============================================================ */
/* global window, document, fetch, crypto */
(function () {
  'use strict';

  // 프로젝트를 가지는 등급 — 워커 company-projects.js PROJECT_PLANS · segan/partner-projects.js PLANS 와 같다
  var PLANS = ['manager', 'expert', 'agent'];
  var TITLE_MAX = 100; // 워커 PROJECT_TITLE_MAX
  var NAME_MAX = 50; // 워커 CUSTOMER_NAME_MAX
  var PHONE_RE = /^[0-9][0-9-]{7,19}$/; // 워커 PHONE_RE
  var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var SEARCH_FROM = 7; // 프로젝트가 이만큼부터 찾기 칸을 낸다
  var PROJECT_PAGE = 'me.html#partner-projects?project=';
  // 단계 이름 · 상태 이름 — segan/partner-projects.js STAGE_LABEL · PROJECT_STATUS 와 같다 (시험이 비교한다)
  var STAGE_LABEL = {
    consult: '상담',
    measure: '실측',
    design: '설계',
    quote: '견적',
    contract: '계약',
    make: '제작',
    install: '설치',
    done: '완료',
  };
  var PROJECT_STATUS = { on_hold: '보류', closed: '끝남', cancelled: '취소', handed_over: '넘김' };
  // 건너뛴 까닭 — 서버 project-renders.js RENDER_SKIPS 차례 그대로
  var SKIPS = ['exists', 'too_large', 'bad_type', 'unreadable', 'failed', 'limit'];

  var TEXT = {
    title: '프로젝트로 잇기',
    lead: '이 연출컷의 완성 컷과 올린 현장 사진을 프로젝트의 상담 단계 사진으로 넣습니다.',
    keep: '연출컷을 지워도 프로젝트에 넣은 사진은 남습니다.',
    tabPick: '내 프로젝트에 넣기',
    tabNew: '새 프로젝트 만들기',
    loading: '프로젝트를 불러오는 중…',
    listFail: '프로젝트를 불러오지 못했습니다.',
    reload: '다시 불러오기',
    empty: '아직 프로젝트가 없습니다.',
    emptyManage: '「새 프로젝트 만들기」에서 만들어 넣을 수 있습니다.',
    emptyStaff: '프로젝트는 대표 · 실장이 만듭니다. 만든 뒤 여기서 고를 수 있습니다.',
    staffNote: '새 프로젝트는 대표 · 실장이 만듭니다. 있는 프로젝트를 골라 주세요.',
    search: '프로젝트 찾기',
    searchHint: '프로젝트 이름 · 고객 이름',
    searchNone: '찾는 프로젝트가 없습니다.',
    pickLabel: '넣을 프로젝트',
    pickFirst: '넣을 프로젝트를 골라 주세요.',
    put: '이 프로젝트에 넣기',
    noTitle: '프로젝트',
    fTitle: '프로젝트 이름',
    fName: '고객 이름',
    fPhone: '전화 (없으면 비워 두세요)',
    create: '만들고 사진 넣기',
    creating: '프로젝트를 만드는 중…',
    putting: '사진을 넣는 중…',
    titleEmpty: '프로젝트 이름을 적어 주세요.',
    titleLong: '프로젝트 이름은 ' + TITLE_MAX + '자까지 적을 수 있습니다.',
    nameEmpty: '고객 이름을 적어 주세요.',
    nameLong: '고객 이름은 ' + NAME_MAX + '자까지 적을 수 있습니다.',
    phoneBad: '전화는 숫자와 - 로 8~20자로 적어 주세요.',
    addedA: '사진 ',
    addedB: '장을 상담 단계에 넣었습니다',
    addedNone: '새로 넣은 사진이 없습니다',
    skipTitle: '넣지 않은 사진',
    openProject: '프로젝트 열기',
    close: '닫기',
    retry: '다시 넣기',
    createdA: '프로젝트 「',
    createdB: '」은 만들었습니다. 사진은 아직 넣지 못했습니다.',
    createdKeep:
      '프로젝트는 그대로 남아 있습니다. 「다시 넣기」를 누르면 이 프로젝트에 사진만 다시 넣습니다.',
    denied: '이 계정은 프로젝트를 쓸 수 없습니다. 상담 신청으로 이어 주세요.',
    consult: '상담 신청',
    notManager: '새 프로젝트는 대표 · 실장만 만들 수 있습니다. 있는 프로젝트를 골라 주세요.',
    signin: '로그인이 풀렸습니다. 다시 로그인한 뒤 눌러 주세요.',
    notFound: '프로젝트나 연출컷을 찾을 수 없습니다. 지워졌거나 내 연출컷이 아닙니다.',
    noRenders: '아직 완성된 컷이 없는 연출컷입니다. 연출컷이 완성된 뒤 다시 눌러 주세요.',
    dbPending: '아직 준비 중인 기능입니다. 잠시 뒤 다시 눌러 주세요.',
    generic: '넣지 못했습니다. 잠시 뒤 다시 눌러 주세요.',
    createFail: '프로젝트를 만들지 못했습니다. 잠시 뒤 다시 눌러 주세요.',
  };

  var A = null; // 열린 시트 — 닫으면 null

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function own(o, k) {
    return Object.prototype.hasOwnProperty.call(o, k);
  }
  function count(v) {
    var n = Number(v);
    return n > 0 && isFinite(n) ? Math.floor(n) : 0;
  }

  // ── 판정 · 글 (순수 — 시험이 직접 부른다) ───────────────
  /**
   * 「프로젝트로 잇기」를 보일 계정인가 — 지갑(my_credit_wallet 한 줄)으로.
   * 서버 canHoldProjects 와 같은 뜻: 업체(다담 공장 · 협력업체) 구성원 + Manager 이상 + 멈춘 업체가 아님
   */
  function canAttach(wallet) {
    var w = wallet;
    return !!(
      w &&
      typeof w === 'object' &&
      w.scope === 'company' &&
      PLANS.indexOf(w.plan) >= 0 &&
      w.usable !== false
    );
  }

  /** 프로젝트 한 건 주소 — 마이페이지 프로젝트 화면에서 그 프로젝트 창을 연다 (segan/project-sheet.js) */
  function projectHref(id) {
    return PROJECT_PAGE + encodeURIComponent(id);
  }

  /** 프로젝트의 지금 단계 — segan/partner-projects.js stageOf · menuStage 와 같다 */
  function stageOf(p) {
    if (p && typeof p.step === 'string' && own(STAGE_LABEL, p.step)) return p.step;
    var stage = p && p.stage;
    var order = p && p.order && typeof p.order === 'object' ? p.order.status : '';
    if (stage === 'installed') return 'install';
    if (stage === 'order') {
      if (order === 'in_production') return 'make';
      if (order === 'delivered' || order === 'completed') return 'install';
      return 'contract';
    }
    if (stage === 'quote') return 'quote';
    if (stage === 'design' || stage === 'render') return 'design';
    return 'consult';
  }

  /** 줄 아래 글 — 고객 이름 · 단계 (· 보류/끝남 같은 상태) */
  function subText(p) {
    var c = p && p.customer && typeof p.customer === 'object' ? p.customer : null;
    return [
      c && c.name ? String(c.name) : '',
      STAGE_LABEL[stageOf(p)] + ' 단계',
      (p && PROJECT_STATUS[p.status]) || '',
    ]
      .filter(Boolean)
      .join(' · ');
  }

  /** GET /company/projects 본문의 data → { manage, items } | null (id 가 uuid 인 줄만) */
  function listOf(d) {
    if (!d || typeof d !== 'object' || Array.isArray(d) || !Array.isArray(d.items)) return null;
    return {
      manage: d.can_manage === true,
      items: d.items.filter(function (p) {
        return p && typeof p === 'object' && typeof p.id === 'string' && UUID_RE.test(p.id);
      }),
    };
  }

  /** 찾기 — 프로젝트 이름 · 고객 이름에 그 글이 든 줄 (대소문자 · 앞뒤 빈칸 무시) */
  function filterItems(items, q) {
    var needle = String(q || '')
      .trim()
      .toLowerCase();
    if (!needle) return items;
    return items.filter(function (p) {
      var c = p.customer && typeof p.customer === 'object' ? p.customer : null;
      return (
        (String(p.title || '') + '\n' + String((c && c.name) || ''))
          .toLowerCase()
          .indexOf(needle) >= 0
      );
    });
  }

  /** 새 프로젝트 칸 값 → 보낼 본문 | { error, field } (서버 · 마이페이지 「새 고객 · 프로젝트」와 같은 검사) */
  function bodyOf(v) {
    var title = String((v && v.title) || '').trim();
    if (!title) return { error: TEXT.titleEmpty, field: 'title' };
    if (title.length > TITLE_MAX) return { error: TEXT.titleLong, field: 'title' };
    var name = String((v && v.name) || '').trim();
    if (!name) return { error: TEXT.nameEmpty, field: 'name' };
    if (name.length > NAME_MAX) return { error: TEXT.nameLong, field: 'name' };
    var phone = String((v && v.phone) || '').trim();
    if (phone && !PHONE_RE.test(phone)) return { error: TEXT.phoneBad, field: 'phone' };
    return { body: { title: title, customer: { name: name, phone: phone || null } } };
  }

  /**
   * 넣기 응답 → { head, lines, added, again }.
   *   head  「사진 n장을 상담 단계에 넣었습니다」 (하나도 못 넣었으면 「새로 넣은 사진이 없습니다」)
   *   lines 건너뛴 까닭마다 한 줄 (0 인 까닭은 뺀다)
   *   again 넣다가 오류 난 사진이 있다 — 다시 누르면 남은 것만 넣는다
   */
  function resultOf(d) {
    var data = d && typeof d === 'object' ? d : {};
    var s = data.skipped && typeof data.skipped === 'object' ? data.skipped : {};
    var added = count(data.added);
    var max = count(data.max) || 30;
    var say = {
      exists: function (n) {
        return '이미 넣은 사진 ' + n + '장';
      },
      too_large: function (n) {
        return '5MB 를 넘는 사진 ' + n + '장';
      },
      bad_type: function (n) {
        return '형식이 맞지 않는 사진 ' + n + '장 (JPEG · PNG 만 넣습니다)';
      },
      unreadable: function (n) {
        return '원본을 읽지 못한 사진 ' + n + '장';
      },
      failed: function (n) {
        return '넣지 못한 사진 ' + n + '장 (다시 눌러 주세요)';
      },
      limit: function (n) {
        return '상담 단계 사진 ' + max + '장이 차서 못 넣은 사진 ' + n + '장';
      },
    };
    var lines = [];
    SKIPS.forEach(function (k) {
      var n = count(s[k]);
      if (n) lines.push(say[k](n));
    });
    return {
      head: added ? TEXT.addedA + added + TEXT.addedB : TEXT.addedNone,
      lines: lines,
      added: added,
      again: count(s.failed) > 0,
    };
  }

  /**
   * 실패한 응답 → { text, denied } — denied 면 프로젝트를 쓸 수 없는 계정 (「상담 신청」 길을 안내한다).
   * r = call() 의 답, what = 'list' | 'create' | 'attach'
   */
  function errorOf(r, what) {
    var status = r ? r.status : 0;
    var code = r ? r.code : '';
    if (status === 403 && (code === 'not_project_company' || code === 'not_member'))
      return { text: TEXT.denied, denied: true };
    if (status === 403 && code === 'not_manager') return { text: TEXT.notManager, denied: false };
    if (status === 401) return { text: TEXT.signin, denied: false };
    if (status === 409 && code === 'no_renders') return { text: TEXT.noRenders, denied: false };
    if (status === 409 && code === 'db_pending') return { text: TEXT.dbPending, denied: false };
    if (what === 'attach' && status === 404) return { text: TEXT.notFound, denied: false };
    return {
      text: what === 'list' ? TEXT.listFail : what === 'create' ? TEXT.createFail : TEXT.generic,
      denied: false,
    };
  }

  // ── 서버 ───────────────────────────────────────────────
  function base() {
    var cfg = window.DADAM_CONFIG || {};
    return (cfg.workflowApi && cfg.workflowApi.url) || '';
  }

  async function token(o) {
    try {
      var r = await o.sb.auth.getSession();
      var s = r && r.data && r.data.session;
      if (s && s.access_token) return s.access_token;
    } catch {
      /* 아래 세션으로 */
    }
    return o.session && o.session.access_token ? o.session.access_token : '';
  }

  /** → { ok, status, code, data } — 본문의 글(message)은 화면에 쓰지 않는다 (까닭은 status · code 로 가른다) */
  async function call(o, method, path, body, key) {
    var headers = { Authorization: 'Bearer ' + (await token(o)) };
    if (body) headers['Content-Type'] = 'application/json';
    if (key) headers['X-Idempotency-Key'] = key;
    var res;
    try {
      res = await fetch(base() + path, {
        method: method,
        headers: headers,
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store',
      });
    } catch {
      return { ok: false, status: 0, code: '', data: null };
    }
    var b = null;
    try {
      b = await res.json();
    } catch {
      b = null;
    }
    b = b && typeof b === 'object' ? b : {};
    return {
      ok: res.ok && b.success === true,
      status: res.status,
      code: typeof b.code === 'string' ? b.code : '',
      data: b.data && typeof b.data === 'object' ? b.data : null,
    };
  }

  function newKey() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID)
      return 'render-attach:' + crypto.randomUUID();
    return (
      'render-attach:' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10)
    );
  }

  // ── 그리기 ─────────────────────────────────────────────
  function q(sel) {
    return A ? A.body.querySelector(sel) : null;
  }

  function tabsHtml() {
    if (!A.list || !A.list.manage) return '';
    var tab = function (key, label) {
      var on = A.tab === key;
      return (
        '<button type="button" role="tab" id="raTab-' +
        key +
        '" data-ra-tab="' +
        key +
        '" data-ra-ctl aria-controls="raPane" aria-selected="' +
        on +
        '" tabindex="' +
        (on ? '0' : '-1') +
        '">' +
        esc(label) +
        '</button>'
      );
    };
    return (
      '<div class="cl-seg ra-tabs" role="tablist" aria-label="' +
      esc(TEXT.title) +
      '">' +
      tab('pick', TEXT.tabPick) +
      tab('new', TEXT.tabNew) +
      '</div>'
    );
  }

  function rowsHtml() {
    var all = A.list.items;
    var shown = filterItems(all, A.q);
    if (!shown.length)
      return '<p class="mk-note ra-none" data-ra="none">' + esc(TEXT.searchNone) + '</p>';
    return (
      '<ul class="ra-list">' +
      shown
        .map(function (p) {
          var on = A.picked === p.id;
          return (
            '<li><label class="ra-row"><input type="radio" name="raProject" data-ra-ctl value="' +
            esc(p.id) +
            '"' +
            (on ? ' checked' : '') +
            ' /><span class="ra-row-text"><b>' +
            esc(p.title || TEXT.noTitle) +
            '</b><small>' +
            esc(subText(p)) +
            '</small></span></label></li>'
          );
        })
        .join('') +
      '</ul>'
    );
  }

  function pickHtml() {
    var items = A.list.items;
    if (!items.length)
      return (
        '<p class="mk-note" data-ra="empty">' +
        esc(TEXT.empty) +
        ' ' +
        esc(A.list.manage ? TEXT.emptyManage : TEXT.emptyStaff) +
        '</p>'
      );
    return (
      (A.list.manage ? '' : '<p class="mk-note" data-ra="staff">' + esc(TEXT.staffNote) + '</p>') +
      (items.length >= SEARCH_FROM
        ? '<label class="mk-input ra-search"><span>' +
          esc(TEXT.search) +
          '</span><input type="search" data-ra="q" data-ra-ctl maxlength="50" autocomplete="off" placeholder="' +
          esc(TEXT.searchHint) +
          '" value="' +
          esc(A.q) +
          '" /></label>'
        : '') +
      '<div role="radiogroup" aria-label="' +
      esc(TEXT.pickLabel) +
      '" data-ra="rows">' +
      rowsHtml() +
      '</div>' +
      '<div class="ra-foot">' +
      '<p class="mk-error" data-ra="err" role="alert" hidden></p>' +
      '<p class="mk-msg" data-ra="status" role="status" hidden></p>' +
      '<button type="button" class="mk-btn mk-btn--solid mk-btn--wide" data-ra-act="put" data-ra-ctl>' +
      esc(TEXT.put) +
      '</button>' +
      '</div>'
    );
  }

  function newHtml() {
    var f = A.form;
    var input = function (name, label, attrs, value) {
      return (
        '<label class="mk-input"><span>' +
        esc(label) +
        '</span><input name="' +
        name +
        '" data-ra-ctl autocomplete="off" ' +
        attrs +
        ' value="' +
        esc(value) +
        '" /></label>'
      );
    };
    return (
      '<form class="ra-form" data-ra="form" novalidate>' +
      input('title', TEXT.fTitle, 'type="text" maxlength="' + TITLE_MAX + '"', f.title) +
      input('name', TEXT.fName, 'type="text" maxlength="' + NAME_MAX + '"', f.name) +
      input('phone', TEXT.fPhone, 'type="tel" inputmode="tel" maxlength="20"', f.phone) +
      '<div class="ra-foot">' +
      '<p class="mk-error" data-ra="err" role="alert" hidden></p>' +
      '<p class="mk-msg" data-ra="status" role="status" hidden></p>' +
      '<button type="submit" class="mk-btn mk-btn--solid mk-btn--wide" data-ra-ctl>' +
      esc(TEXT.create) +
      '</button>' +
      '</div>' +
      '</form>'
    );
  }

  /** 만든 프로젝트에 사진을 못 넣었다 — 프로젝트는 남는다 · 다시 넣기 */
  function createdHtml() {
    return (
      '<div class="ra-result" data-ra="created">' +
      '<p class="ra-head" data-ra="head" tabindex="-1">' +
      esc(TEXT.createdA + A.created.title + TEXT.createdB) +
      '</p>' +
      '<p class="mk-note">' +
      esc(TEXT.createdKeep) +
      '</p>' +
      '<p class="mk-error" data-ra="err" role="alert" hidden></p>' +
      '<p class="mk-msg" data-ra="status" role="status" hidden></p>' +
      '<div class="ra-acts">' +
      '<button type="button" class="mk-btn mk-btn--solid" data-ra-act="retry" data-ra-ctl>' +
      esc(TEXT.retry) +
      '</button>' +
      '<a class="mk-btn" data-ra="open" href="' +
      esc(projectHref(A.created.id)) +
      '">' +
      esc(TEXT.openProject) +
      '</a>' +
      '</div>' +
      '</div>'
    );
  }

  function doneHtml() {
    var r = A.done.result;
    return (
      '<div class="ra-result" data-ra="done">' +
      '<p class="ra-head" data-ra="head" role="status" tabindex="-1">' +
      esc(r.head) +
      '</p>' +
      (A.done.title
        ? '<p class="mk-note" data-ra="into">' + esc('프로젝트 「' + A.done.title + '」') + '</p>'
        : '') +
      (r.lines.length
        ? '<p class="ra-sub">' +
          esc(TEXT.skipTitle) +
          '</p><ul class="ra-skips" data-ra="skips">' +
          r.lines
            .map(function (t) {
              return '<li>' + esc(t) + '</li>';
            })
            .join('') +
          '</ul>'
        : '') +
      '<p class="mk-error" data-ra="err" role="alert" hidden></p>' +
      '<p class="mk-msg" data-ra="status" role="status" hidden></p>' +
      '<div class="ra-acts">' +
      '<a class="mk-btn mk-btn--solid" data-ra="open" href="' +
      esc(projectHref(A.done.id)) +
      '">' +
      esc(TEXT.openProject) +
      '</a>' +
      (r.again
        ? '<button type="button" class="mk-btn" data-ra-act="retry" data-ra-ctl>' +
          esc(TEXT.retry) +
          '</button>'
        : '') +
      '<button type="button" class="mk-btn" data-ra-act="close" data-ra-ctl>' +
      esc(TEXT.close) +
      '</button>' +
      '</div>' +
      '</div>'
    );
  }

  function deniedHtml() {
    return (
      '<div class="ra-result" data-ra="denied">' +
      '<p class="ra-head" data-ra="head" role="alert" tabindex="-1">' +
      esc(TEXT.denied) +
      '</p>' +
      '<div class="ra-acts">' +
      (A.o.consultHref
        ? '<a class="mk-btn mk-btn--solid" data-ra="consult" href="' +
          esc(A.o.consultHref) +
          '">' +
          esc(TEXT.consult) +
          '</a>'
        : '') +
      '<button type="button" class="mk-btn" data-ra-act="close" data-ra-ctl>' +
      esc(TEXT.close) +
      '</button>' +
      '</div>' +
      '</div>'
    );
  }

  /** 지금 모습을 다시 그린다 — 갈래를 바꿨거나 · 목록이 왔거나 · 결과가 왔을 때 (누르는 동안에는 그리지 않는다 — setBusy) */
  function paint() {
    if (!A) return;
    var html;
    if (A.denied) html = deniedHtml();
    else if (A.done) html = doneHtml();
    else if (A.created) html = createdHtml();
    else if (A.loading)
      html = '<p class="mk-note" data-ra="loading" role="status">' + esc(TEXT.loading) + '</p>';
    else if (!A.list)
      html =
        '<p class="mk-error" data-ra="err" role="alert" hidden></p>' +
        '<button type="button" class="mk-btn" data-ra-act="reload" data-ra-ctl>' +
        esc(TEXT.reload) +
        '</button>';
    else
      html =
        tabsHtml() +
        '<div class="ra-pane" id="raPane"' +
        (A.list.manage ? ' role="tabpanel" aria-labelledby="raTab-' + A.tab + '"' : '') +
        '>' +
        (A.tab === 'new' && A.list.manage ? newHtml() : pickHtml()) +
        '</div>';
    var plain = A.denied || A.done || A.created;
    A.body.innerHTML =
      (plain ? '' : '<p class="mk-note" data-ra="lead">' + esc(TEXT.lead) + '</p>') +
      html +
      (A.denied ? '' : '<p class="mk-note ra-keep" data-ra="keep">' + esc(TEXT.keep) + '</p>');
    showErr(A.err);
  }

  function showErr(text) {
    if (!A) return;
    A.err = text || '';
    var el = q('[data-ra="err"]');
    if (!el) return;
    el.textContent = A.err;
    el.hidden = !A.err;
  }

  /** 누르는 동안 — 다시 그리지 않고 단추 · 칸만 막고 진행 글을 적는다 (초점이 달아나지 않게) */
  function setBusy(text) {
    if (!A) return;
    A.busy = !!text;
    Array.prototype.forEach.call(A.body.querySelectorAll('[data-ra-ctl]'), function (el) {
      el.disabled = A.busy;
    });
    A.body.setAttribute('aria-busy', String(A.busy));
    var st = q('[data-ra="status"]');
    if (!st) return;
    st.textContent = text || '';
    st.hidden = !text;
  }

  function focusOn(sel) {
    var el = q(sel);
    if (!el || typeof el.focus !== 'function') return;
    try {
      el.focus();
    } catch {
      /* noop */
    }
  }

  // ── 하는 일 ────────────────────────────────────────────
  async function loadList() {
    var mine = A;
    mine.loading = true;
    mine.err = '';
    paint();
    var r = await call(mine.o, 'GET', '/company/projects');
    if (A !== mine) return; // 그 사이에 닫았다
    mine.loading = false;
    var list = r.ok ? listOf(r.data) : null;
    if (!list) {
      var e = errorOf(r, 'list');
      if (e.denied) return deny();
      mine.list = null;
      mine.err = e.text;
      paint();
      return;
    }
    mine.list = list;
    if (!list.manage) mine.tab = 'pick';
    paint();
  }

  /** 프로젝트를 쓸 수 없는 계정 — 「상담 신청」 길을 안내하고, 결과 화면도 그 길로 돌린다 */
  function deny() {
    A.denied = true;
    A.done = null;
    A.err = '';
    paint();
    focusOn('[data-ra="head"]');
    if (typeof A.o.onDenied === 'function') {
      try {
        A.o.onDenied();
      } catch {
        /* 결과 화면을 못 바꿔도 안내는 그대로 */
      }
    }
  }

  /** POST /company/projects/:id/renders — 넣은 뒤 결과 모습으로. 실패면 false (까닭은 지금 모습의 오류 줄에) */
  async function attach(id, title) {
    var mine = A;
    setBusy(TEXT.putting);
    var r = await call(mine.o, 'POST', '/company/projects/' + id + '/renders', {
      generation_id: mine.o.generationId,
    });
    if (A !== mine) return false;
    setBusy('');
    if (!r.ok || !r.data) {
      var e = errorOf(r, 'attach');
      if (e.denied) {
        deny();
        return false;
      }
      showErr(e.text);
      return false;
    }
    mine.err = '';
    mine.created = null; // 만든 프로젝트에 넣었다 — 이제 결과 모습
    mine.done = { id: id, title: title || '', result: resultOf(r.data) };
    paint();
    focusOn('[data-ra="head"]');
    if (typeof mine.o.onDone === 'function') {
      try {
        mine.o.onDone({ project_id: id, added: mine.done.result.added });
      } catch {
        /* noop */
      }
    }
    return true;
  }

  async function putPicked() {
    if (!A || A.busy) return;
    var p = A.list.items.filter(function (x) {
      return x.id === A.picked;
    })[0];
    if (!p) {
      showErr(TEXT.pickFirst);
      focusOn('input[name="raProject"]');
      return;
    }
    showErr('');
    await attach(p.id, p.title || TEXT.noTitle);
  }

  /** 새 프로젝트를 만들고 사진을 넣는다 — 만든 뒤 넣기가 실패하면 「다시 넣기」 모습 (또 만들지 않는다) */
  async function createAndPut() {
    if (!A || A.busy || A.created) return;
    var mine = A;
    var got = bodyOf(mine.form);
    if (got.error) {
      showErr(got.error);
      var el = q('[name="' + got.field + '"]');
      if (el) {
        el.setAttribute('aria-invalid', 'true');
        focusOn('[name="' + got.field + '"]');
      }
      return;
    }
    showErr('');
    setBusy(TEXT.creating);
    var r = await call(mine.o, 'POST', '/company/projects', got.body, mine.key);
    if (A !== mine) return;
    var id = r.ok && r.data && typeof r.data.project_id === 'string' ? r.data.project_id : '';
    if (!UUID_RE.test(id)) {
      setBusy('');
      var e = errorOf(r, 'create');
      if (e.denied) return deny();
      showErr(e.text);
      return;
    }
    mine.created = { id: id, title: got.body.title };
    var ok = await attach(id, got.body.title);
    if (A !== mine || ok || mine.denied) return;
    // 프로젝트는 만들어졌다 — 사진만 다시 넣게 한다 (못 넣은 까닭은 그대로 적는다)
    paint();
    focusOn('[data-ra="head"]');
  }

  /** 「다시 넣기」 — 만든(또는 방금 넣은) 프로젝트에 사진만 다시 넣는다 */
  async function retry() {
    if (!A || A.busy) return;
    var t = A.created || A.done;
    if (!t) return;
    showErr('');
    await attach(t.id, t.title);
  }

  function pickTab(tab) {
    if (!A || A.busy || !A.list || !A.list.manage || A.tab === tab) return;
    A.tab = tab === 'new' ? 'new' : 'pick';
    A.err = '';
    paint();
    focusOn('#raTab-' + A.tab);
  }

  function onClick(e) {
    if (!A) return;
    var t = e.target.closest ? e.target.closest('[data-ra-tab]') : null;
    if (t) return pickTab(t.getAttribute('data-ra-tab'));
    var b = e.target.closest ? e.target.closest('[data-ra-act]') : null;
    if (!b || b.disabled) return;
    var act = b.getAttribute('data-ra-act');
    if (act === 'put') putPicked();
    else if (act === 'retry') retry();
    else if (act === 'reload') loadList();
    else if (act === 'close') A.h.close();
  }

  function onChange(e) {
    if (!A) return;
    var el = e.target;
    if (el && el.name === 'raProject' && el.checked) {
      A.picked = el.value;
      showErr('');
    }
  }

  function onInput(e) {
    if (!A) return;
    var el = e.target;
    if (!el) return;
    if (el.getAttribute('data-ra') === 'q') {
      // 찾기 — 줄만 다시 그린다 (칸의 초점 · 적던 글은 그대로)
      A.q = el.value;
      var rows = q('[data-ra="rows"]');
      if (rows) rows.innerHTML = rowsHtml();
      return;
    }
    if (own(A.form, el.name)) {
      A.form[el.name] = el.value;
      el.removeAttribute('aria-invalid');
    }
  }

  function onSubmit(e) {
    e.preventDefault();
    createAndPut();
  }

  /** 갈래 단추 — 화살표로 옮긴다 (tablist) */
  function onKeydown(e) {
    if (!A || !e.target.getAttribute || !e.target.getAttribute('data-ra-tab')) return;
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    pickTab(A.tab === 'pick' ? 'new' : 'pick');
  }

  /**
   * 시트를 연다.
   * @param {{ generationId: string, kind?: string, sb?: object, session?: object, consultHref?: string,
   *           onDenied?: function(), onDone?: function({ project_id, added }) }} o
   *   kind = 연출컷 품목 이름 (새 프로젝트 이름 기본값) · consultHref = 프로젝트를 쓸 수 없는 계정에 안내할 상담 신청 주소
   * @returns 시트 손잡이 | null (셸이 없거나 · 연출컷 번호가 틀리거나 · 이미 열려 있다)
   */
  function open(o) {
    var sheet = window.SeganShell && window.SeganShell.sheet;
    if (!sheet || A || !o || !UUID_RE.test(String(o.generationId || ''))) return null;
    var body = document.createElement('div');
    body.className = 'ra';
    var mine = {
      o: o,
      body: body,
      h: null,
      tab: 'pick',
      list: null, // { manage, items } — 읽기 전 · 못 읽으면 null
      loading: false,
      q: '',
      picked: '',
      form: { title: String(o.kind || '').slice(0, TITLE_MAX), name: '', phone: '' },
      key: newKey(), // 새 프로젝트 만들기 열쇠 — 이 창에서 다시 눌러도 한 건
      created: null, // 만들었지만 사진을 못 넣은 프로젝트 { id, title }
      done: null, // { id, title, result }
      denied: false,
      busy: false,
      err: '',
    };
    A = mine;
    body.addEventListener('click', onClick);
    body.addEventListener('change', onChange);
    body.addEventListener('input', onInput);
    body.addEventListener('submit', onSubmit);
    body.addEventListener('keydown', onKeydown);
    mine.h = sheet.open({
      title: TEXT.title,
      body: body,
      kind: 'sheet',
      onClose: function () {
        if (A === mine) A = null;
      },
    });
    api.loading = loadList();
    return mine.h;
  }

  var api = {
    TEXT: TEXT,
    PLANS: PLANS,
    STAGE_LABEL: STAGE_LABEL,
    PROJECT_STATUS: PROJECT_STATUS,
    SKIPS: SKIPS,
    SEARCH_FROM: SEARCH_FROM,
    canAttach: canAttach,
    projectHref: projectHref,
    stageOf: stageOf,
    subText: subText,
    listOf: listOf,
    filterItems: filterItems,
    bodyOf: bodyOf,
    resultOf: resultOf,
    errorOf: errorOf,
    open: open,
    /** 열린 시트의 상태 (없으면 null) — 시험이 본다 */
    current: function () {
      return A;
    },
    loading: null, // 목록 읽기 (시험이 기다린다)
  };
  window.SeganRenderAttach = api;
})();
