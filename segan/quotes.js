/* ============================================================
   segan/quotes.js — 「프로젝트 관리 › 영업 › 견적」 의 견적서 목록 (segan/me.html #quotes)

   마이페이지 B안 5단계 — 업체가 낸 견적서(고객 확인서)를 한 화면에 모아 본다.
   지금까지는 PC 상세설계에서 설계를 하나씩 열어야 볼 수 있었다.

   누가 보나  프로젝트를 가지는 업체의 구성원 — 다담 공장 구성원(account-api GET /partner/me 의 hq_member) ·
             협력업체 Manager · Expert · Agent 구성원 (대표 · 실장 · 직원 모두 — 서버 GET /company/projects 와 같은 판정).
             다담 본사 구성원 · 업체 없는 사람 · 고객에게는 그려지지 않는다. segan/me.js 가 업체 칸(segan/partner.js)을
             읽은 뒤 SeganQuotes.load(sb, session, partnerMe) 를 부른다.
   서버      workflow-api (본인 토큰 · 응답은 { success, data })
               GET /company/quotes   { company, items[{ id, doc_no, rev, status, title, created_at, expires_at,
                                       first_viewed_at, view_count, decision, decided_at, superseded,
                                       totals { subtotal, vat, total } | null, design { id, name },
                                       project { id, title } | null, customer_name }] } — 새 것부터 200건
             금액은 고객에게 나간 금액뿐이다 (원가 · 마진은 서버가 싣지 않는다) — 구성원 누구나 본다.
   화면      거르기 단추(전체 · 답 기다림 · 고객 확인 완료 · 수정 요청 — 건수) → 견적서 줄
             (고객 이름 · 프로젝트 / 설계 · 보낸 날 · 번호 · 판 · 상태 · 합계 · 열람 횟수 · 결정한 날).
             보기만 한다 — 견적서를 내고 거두는 일은 지금처럼 PC 상세설계에서.
   못 읽으면  칸째 감춘다 (오류 · 끊김 · 권한 없음) — 견적 화면에는 견적 단계 프로젝트만 남는다.
   정보      고객 이름 · 금액은 화면에만 그린다 — 알림 · 주소 · 기기 저장에 싣지 않는다.
   ============================================================ */
/* global window, document, fetch */
(function () {
  'use strict';

  var PLANS = ['manager', 'expert', 'agent']; // 프로젝트를 가지는 협력업체 등급 (서버 PROJECT_PLANS)
  // 거르기 — 키 · 이름
  var FILTERS = [
    ['all', '전체'],
    ['waiting', '답 기다림'],
    ['approved', '고객 확인 완료'],
    ['rejected', '수정 요청'],
  ];

  var TEXT = {
    title: '견적서',
    note: '고객에게 보낸 견적서(고객 확인서)입니다. 새 것부터 200건까지 나옵니다. 견적서는 플래너 「앱으로 보내기」에서 냅니다.',
    makeOrder: '계약 만들기',
    openOrder: '계약 보기',
    orderDead: '취소된 계약',
    ordered: '계약을 만들었습니다.',
    orderFail: '계약을 만들지 못했습니다. 잠시 후 다시 시도해 주세요.',
    filter: '거르기',
    count: '건',
    empty: '보낸 견적서가 없습니다.',
    emptyFilter: '여기에 드는 견적서가 없습니다.',
    noCustomer: '고객 이름 없음',
    noDesign: '이름 없는 설계',
    rev: '판',
    total: '합계',
    supply: '공급가',
    vat: '부가세',
    seen: '열람',
    notSeen: '아직 안 봄',
    times: '번',
    first: '처음',
    decided: '결정',
    expires: '기한',
    // 상태 — 결정이 먼저, 그다음 문서 상태 (PC 상세설계 문서 목록의 말과 같다)
    approved: '고객 확인 완료',
    rejected: '수정 요청',
    revoked: '거둠',
    superseded: '지난 판',
    waiting: '답 기다림',
  };

  var Q = {
    base: '',
    sb: null,
    session: null,
    ready: false,
    items: [],
    filter: 'all',
  };

  function $(id) {
    return document.getElementById(id);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function str(v) {
    return typeof v === 'string' ? v : '';
  }

  function obj(v) {
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  }

  function num(v) {
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  }

  /** 이 칸을 읽어 볼 사람인가 — 다담 공장 구성원 · 협력업체 Manager · Expert · Agent 구성원 */
  function canSee(me) {
    if (!me || typeof me !== 'object' || Array.isArray(me)) return false;
    if (me.platform_member === true) return false;
    if (me.hq_member === true) return true;
    var c = me.company;
    if (!c || typeof c !== 'object' || Array.isArray(c)) return false;
    return c.status === 'active' && PLANS.indexOf(c.plan) >= 0;
  }

  /** 한국 시간 'MM.DD' */
  function day(iso) {
    var t = Date.parse(iso);
    if (Number.isNaN(t)) return '';
    var k = new Date(t + 9 * 3600 * 1000).toISOString();
    return k.slice(5, 7) + '.' + k.slice(8, 10);
  }

  function won(v) {
    return v === null ? '' : v.toLocaleString('ko-KR') + '원';
  }

  /**
   * 견적서 한 줄의 상태 키 — 결정(승인 · 수정 요청)이 먼저, 그다음 거둠 · 지난 판, 나머지는 답 기다림.
   * 승인된 뒤에 거둔 견적서는 「거둠」이다 — 「고객 확인 완료」로 보이면 「계약 만들기」가 뜬다 (서버도 거둔 확인서로는 계약을 만들지 않는다)
   */
  function stateOf(x) {
    if (x.decision === 'approved') return x.status === 'revoked' ? 'revoked' : 'approved';
    if (x.decision === 'rejected') return 'rejected';
    if (x.status === 'revoked') return 'revoked';
    if (x.superseded || x.status === 'superseded') return 'superseded';
    return 'waiting';
  }

  /** 서버가 준 줄 하나 — id 없는 줄은 버린다 */
  function rowOf(v) {
    var r = obj(v);
    var id = typeof r.id === 'string' ? r.id : '';
    if (!id) return null;
    var t = obj(r.totals);
    var row = {
      id: id,
      docNo: str(r.doc_no).trim(),
      rev: num(r.rev),
      status: str(r.status),
      decision: str(r.decision),
      superseded: r.superseded === true,
      title: str(r.title).trim(),
      at: str(r.created_at),
      expiresAt: str(r.expires_at),
      firstViewedAt: str(r.first_viewed_at),
      views: num(r.view_count) || 0,
      decidedAt: str(r.decided_at),
      total: num(t.total),
      subtotal: num(t.subtotal),
      vat: num(t.vat),
      design: str(obj(r.design).name).trim(),
      project: str(obj(r.project).title).trim(),
      // 그 견적의 프로젝트 — 줄에 프로젝트 색 띠를 그린다
      projectId: str(obj(r.project).id),
      customer: str(r.customer_name).trim(),
      // 그 문서의 수주 — 서버가 칸을 줄 때만 안다 (옛 서버면 null = 모름 → 단추를 내지 않는다)
      order: Object.prototype.hasOwnProperty.call(r, 'order')
        ? { id: str(obj(r.order).id), status: str(obj(r.order).status) }
        : null,
    };
    row.state = stateOf(row);
    return row;
  }

  /** 목록 — 배열이 아니면 null (이상한 답 → 칸을 감춘다) */
  function listOf(data) {
    var items = obj(data).items;
    if (!Array.isArray(items)) return null;
    return items.map(rowOf).filter(Boolean);
  }

  /** 거르기마다 몇 건 */
  function counts(rows) {
    var n = { all: rows.length, waiting: 0, approved: 0, rejected: 0 };
    rows.forEach(function (r) {
      if (Object.prototype.hasOwnProperty.call(n, r.state) && r.state !== 'all') n[r.state] += 1;
    });
    return n;
  }

  function filtered(rows, key) {
    return key === 'all'
      ? rows
      : rows.filter(function (r) {
          return r.state === key;
        });
  }

  /** 줄 아랫글 — 보낸 날 · 번호 · 판 */
  function subOf(r) {
    return [day(r.at), r.docNo, r.rev === null ? '' : r.rev + TEXT.rev].filter(Boolean).join(' · ');
  }

  /** 합계 글 — '합계 (공급가 … + 부가세 …)'. 합계가 없으면 빈 글 */
  function totalText(r) {
    if (r.total === null) return '';
    return (
      won(r.total) +
      (r.subtotal !== null && r.vat !== null
        ? ' (' + TEXT.supply + ' ' + won(r.subtotal) + ' + ' + TEXT.vat + ' ' + won(r.vat) + ')'
        : '')
    );
  }

  /** 고객이 본 횟수 글 */
  function seenText(r) {
    if (!r.views) return TEXT.notSeen;
    var first = day(r.firstViewedAt);
    return r.views + TEXT.times + (first ? ' (' + TEXT.first + ' ' + first + ')' : '');
  }

  async function token() {
    try {
      var r = Q.sb && (await Q.sb.auth.getSession());
      var s = r && r.data && r.data.session;
      if (s && s.access_token) return s.access_token;
    } catch {
      /* 아래 세션으로 */
    }
    return Q.session ? Q.session.access_token : '';
  }

  async function read() {
    var res;
    try {
      res = await fetch(Q.base + '/company/quotes', {
        headers: { Authorization: 'Bearer ' + (await token()) },
        cache: 'no-store',
      });
    } catch {
      return null;
    }
    var b = null;
    try {
      b = await res.json();
    } catch {
      b = null;
    }
    b = b && typeof b === 'object' ? b : {};
    if (!res.ok || b.success !== true) return null;
    return listOf(b.data);
  }

  function box() {
    return $('quotes');
  }

  // ── 그리기 ─────────────────────────────────────────────
  function filtersHtml() {
    var n = counts(Q.items);
    return (
      '<div class="al-cats" role="group" aria-label="' +
      esc(TEXT.filter) +
      '">' +
      FILTERS.map(function (f) {
        return (
          '<button type="button" class="mk-btn dr-day al-cat" data-act="filter" data-filter="' +
          f[0] +
          '" aria-pressed="' +
          (Q.filter === f[0] ? 'true' : 'false') +
          '">' +
          esc(f[1] + ' ' + n[f[0]]) +
          '</button>'
        );
      }).join('') +
      '</div>'
    );
  }

  function fact(k, v) {
    return v ? '<div><dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd></div>' : '';
  }

  /**
   * 승인된 견적의 계약 — 수주가 없으면 「계약 만들기」, 있으면 「계약 보기」, 취소됐으면 글만
   * (2026-11-21 대표님 「프로젝트 한 길」 — 예전에는 PC 상세설계에서만 수주를 만들었다)
   * 승인된 뒤에 거둔 견적서 — 「계약 만들기」는 내지 않고, 이미 만든 계약만 그대로 보여 준다
   */
  function orderActs(r) {
    var o = r.order;
    var pulled = r.state === 'revoked' && r.decision === 'approved';
    if (pulled ? !(o && o.id) : r.state !== 'approved') return '';
    if (r.superseded || !o) return '';
    var inner = !o.id
      ? '<button type="button" class="mk-btn mk-btn--solid" data-act="order" data-id="' +
        esc(r.id) +
        '">' +
        esc(TEXT.makeOrder) +
        '</button>'
      : o.status === 'cancelled'
        ? '<span class="pj-wait">' + esc(TEXT.orderDead) + '</span>'
        : '<button type="button" class="mk-btn" data-act="order-open" data-id="' +
          esc(o.id) +
          '" data-project="' +
          esc(r.projectId || '') +
          '">' +
          esc(TEXT.openOrder) +
          '</button>';
    return (
      '<div class="rd-acts">' +
      inner +
      '</div>' +
      (Q.note && Q.note.id === r.id
        ? '<p class="' +
          (Q.note.error ? 'mk-error' : 'me-pt-msg') +
          '" role="status">' +
          esc(Q.note.text) +
          '</p>'
        : '')
    );
  }

  /**
   * 프로젝트 이름 뒤에 붙이는 품목 — 플래너가 붙인 설계 이름(「프로젝트 이름 · 붙박이장 안방」)의 끝 조각.
   * 손으로 적은 옛 설계 이름(가운뎃점 조각이 없다)에는 붙이지 않는다 — 품목이 아니다.
   */
  function itemOf(r) {
    var design = typeof r.design === 'string' ? r.design.trim() : '';
    if (!r.project || !design) return '';
    var cut = design.lastIndexOf(' · ');
    return cut >= 0 ? design.slice(cut + 3).trim() : '';
  }

  /** 그 프로젝트의 색 띠 속성 — ' data-pj-c="3"' (segan/partner-projects.js 가 색을 안다. 모르면 빈 글자) */
  function colorAttr(projectId) {
    var pp = window.SeganPartnerProjects;
    return pp && typeof pp.colorAttr === 'function' && projectId ? pp.colorAttr(projectId) : '';
  }
  function rowHtml(r) {
    // 한 프로젝트에 품목 견적이 여럿일 수 있다 (2026-11-23) — 프로젝트 이름만 적으면 서로 가릴 수 없다
    var item = itemOf(r);
    var what = (r.project || r.design || r.title || TEXT.noDesign) + (item ? ' — ' + item : '');
    var done = r.state === 'approved' || r.state === 'rejected';
    return (
      '<li class="me-cs-item dr-item qt-item' +
      (r.state === 'revoked' || r.state === 'superseded' ? ' me-cs-item--off' : '') +
      '" data-qt-row="' +
      esc(r.id) +
      '"' +
      colorAttr(r.projectId) +
      '><div class="dr-head"><span class="me-c-main"><b>' +
      esc((r.customer || TEXT.noCustomer) + ' · ' + what) +
      '</b><small>' +
      esc(subOf(r)) +
      '</small></span><span class="me-badge dr-kind' +
      (r.state === 'approved' || r.state === 'rejected' ? ' as-late' : '') +
      '">' +
      esc(TEXT[r.state]) +
      '</span></div><dl class="me-facts al-facts">' +
      fact(TEXT.total, totalText(r)) +
      fact(TEXT.seen, seenText(r)) +
      fact(TEXT.decided, done ? day(r.decidedAt) : '') +
      fact(TEXT.expires, r.state === 'waiting' ? day(r.expiresAt) : '') +
      '</dl>' +
      orderActs(r) +
      '</li>'
    );
  }

  function listHtml() {
    if (!Q.items.length) return '<p class="me-empty" data-qt="empty">' + esc(TEXT.empty) + '</p>';
    var list = filtered(Q.items, Q.filter);
    if (!list.length)
      return '<p class="me-empty" data-qt="empty">' + esc(TEXT.emptyFilter) + '</p>';
    return '<ul class="me-cs-list dr-list">' + list.map(rowHtml).join('') + '</ul>';
  }

  function render() {
    var b = box();
    if (!b || !Q.ready) return;
    b.innerHTML =
      '<h3 class="me-pt-sub" id="quotesTitle">' +
      esc(TEXT.title) +
      '</h3><p class="mk-note">' +
      esc(TEXT.note) +
      '</p>' +
      (Q.items.length ? filtersHtml() : '') +
      listHtml();
    b.hidden = false;
    var sec = $('partner');
    if (sec) sec.hidden = false;
  }

  function hide() {
    var b = box();
    if (b) {
      b.hidden = true;
      b.innerHTML = '';
    }
    Q.ready = false;
  }

  /** 계약 만들기 — 수주 칸(segan/orders.js)이 보낸다. 끝나면 목록을 다시 읽고 프로젝트 목록 · 왼쪽 수를 맞춘 뒤 그 수주 창을 연다 */
  async function makeOrder(id) {
    var O = window.SeganOrders;
    if (Q.busy || !O || typeof O.createFromDocument !== 'function') return;
    Q.busy = true;
    var r = await O.createFromDocument(id);
    var items = await read();
    Q.busy = false;
    if (items) Q.items = items;
    // 설치일 창에서 그만뒀다 — 글 없이 (2026-12-08 설치일 먼저)
    Q.note = r.ok
      ? { id: id, text: r.dead ? TEXT.orderDead : TEXT.ordered, error: !!r.dead }
      : r.cancelled
        ? null
        : { id: id, text: r.error || TEXT.orderFail, error: true };
    render();
    var PP = window.SeganPartnerProjects;
    if (r.ok && PP && typeof PP.reload === 'function') PP.reload();
    if (r.ok && !r.dead && r.order && typeof O.open === 'function') O.open(r.order.id);
  }

  function onClick(e) {
    var act =
      e.target && e.target.closest
        ? e.target.closest('[data-act="order"], [data-act="order-open"]')
        : null;
    if (act) {
      var O = window.SeganOrders;
      if (act.getAttribute('data-act') === 'order') makeOrder(act.getAttribute('data-id') || '');
      else {
        // 프로젝트가 있으면 프로젝트 서류의 「계약」 장으로 (정16), 없으면 수주 창
        var Sheet = window.SeganProjectSheet;
        var pid = act.getAttribute('data-project') || '';
        if (pid && Sheet && typeof Sheet.openAt === 'function' && Sheet.openAt(pid, 'contract')) return;
        if (O && typeof O.open === 'function') O.open(act.getAttribute('data-id') || '');
      }
      return;
    }
    var el = e.target && e.target.closest ? e.target.closest('[data-act="filter"]') : null;
    if (!el) return;
    var key = el.getAttribute('data-filter') || '';
    var known = FILTERS.some(function (f) {
      return f[0] === key;
    });
    if (!known || key === Q.filter) return;
    Q.filter = key;
    render();
    var b = box();
    var again = b && b.querySelector('[data-act="filter"][data-filter="' + key + '"]');
    if (again && again.focus) again.focus();
  }

  function bind() {
    var b = box();
    if (!b || b.getAttribute('data-bound')) return;
    b.setAttribute('data-bound', '1');
    b.addEventListener('click', onClick);
  }

  /** segan/me.js 가 업체 칸을 읽은 뒤 부른다. 볼 사람이 아니거나 못 읽으면 칸을 감춘 채 둔다 */
  async function load(sb, session, me) {
    hide();
    var conf = window.DADAM_CONFIG && window.DADAM_CONFIG.workflowApi;
    Q.base = conf && conf.url ? String(conf.url).replace(/\/+$/, '') : '';
    Q.sb = sb || null;
    Q.session = session || null;
    Q.items = [];
    Q.filter = 'all';
    if (!Q.base || !session || !canSee(me)) return;
    try {
      var list = await read();
      if (!list) return;
      Q.items = list;
      bind();
      Q.ready = true;
      render();
    } catch {
      hide();
    }
  }

  window.SeganQuotes = {
    PLANS: PLANS,
    FILTERS: FILTERS,
    TEXT: TEXT,
    canSee: canSee,
    day: day,
    won: won,
    stateOf: stateOf,
    rowOf: rowOf,
    listOf: listOf,
    counts: counts,
    filtered: filtered,
    subOf: subOf,
    totalText: totalText,
    seenText: seenText,
    state: Q,
    load: load,
  };
})();
