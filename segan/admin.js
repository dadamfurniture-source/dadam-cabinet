/* ============================================================
   segan/admin.js — 「관리」 탭 (segan/admin.html, 관리자에게만 탭이 보인다)

   누가 보나  관리자 — segan/shell.js 가 AdminAccess.isAdmin 으로 가려 SeganShell.ready 의 admin 에 싣는다.
             관리자가 아니면 「관리자만 볼 수 있습니다」만 (서버도 관리자만 답한다).
   오늘 할 일  수 여섯 — 서버가 준 그대로 센다. 못 읽은 줄은 「불러오지 못함」 (0 으로 채우지 않는다)
               새 업체 신청            account-api  GET /admin/partner/applications?status=applied,meeting  (data 배열)
               배정을 기다리는 상담    workflow-api GET /admin/consult-inbox?state=pending   (data.items)
               업체 답을 기다리는 배정  workflow-api GET /admin/consult-inbox?state=assigned  (data.items)
               추천할 제작 의뢰        workflow-api GET /admin/production-requests?state=todo  (data.items —
                                       DB 0050 적용 전 ready false 는 「불러오지 못함」)
               답이 늦은 제작 의뢰      workflow-api GET /admin/production-requests?state=waiting — 고른 팩토리가 아직 답하지 않았고
                                       답 기한까지 LATE_HOURS 시간 이하 남은 의뢰 (고른 줄 expires_at, 2026-12-03 전체 워크플로우 잇기 2차.
                                       같은 때 서버가 본사 Slack 「답 늦음」 · 팩토리 다시 알림을 보낸다). 기한이 없는 옛 서버면 「불러오지 못함」
               결정할 생산 제안        workflow-api GET /reports/summary  (data.pendingProposals)
             목록 한 번 상한(INBOX_LIMIT 200 — 워커 distribution/admin.js, 제작 의뢰는 LIST_LIMIT 200 —
             워커 production-requests/common.js)에 닿으면 「200+」.
             줄을 누르면 그 일을 하는 화면 — 앱 화면이 있으면 #화면(새 업체 신청 #applications),
             아직 없으면 PC 관리자 화면(admin/*.html).
   앱 화면    주소의 # 로 고른다 (VIEWS). 화면을 열면 오늘 할 일을 감추고, 「‹ 관리」로 돌아오면
             수를 다시 읽는다 (그 화면에서 처리했을 수 있다).
   알림 켠 기기가 없는 업체  workflow-api GET /admin/push/coverage (data.companies · total — 2026-12-03 전체 워크플로우 잇기 1차)
             대표 · 실장 누구도 알림을 켜지 않은 활동 업체(다담 공장 · Manager · Expert · Agent). 알림이 조용히 사라지는
             곳이라 오늘 할 일 아래에 이름까지 적는다. 못 읽으면(옛 서버 · 오류) 칸째 감춘다, 0 이면 「모두 켰습니다」.
   회원(#members) · PC 관리자 화면(admin/*.html) 줄은 여기 두지 않는다 — 마이페이지 본사 메뉴
   (계정관리 · 업체관리 · DB관리 · 인력관리, segan/me.html)가 같은 곳을 연다
   ============================================================ */
/* global window, document, fetch */
(function () {
  'use strict';

  var INBOX_LIMIT = 200; // 워커 distribution/admin.js INBOX_LIMIT
  var PRODUCTION_LIMIT = 200; // 워커 production-requests/common.js LIST_LIMIT
  var LATE_HOURS = 12; // 워커 production-requests/factory.js REMIND_LEFT_HOURS
  var TODAY = [
    { key: 'applications', label: '새 팩토리 신청', href: '#applications' },
    { key: 'pending', label: '배정을 기다리는 상담', href: '#consults' },
    { key: 'assigned', label: '팩토리 답을 기다리는 배정', href: '#consults-assigned' },
    { key: 'production', label: '추천할 제작 의뢰', href: '#production' },
    { key: 'late', label: '답이 늦은 제작 의뢰', href: '#production-waiting' },
    { key: 'proposals', label: '결정할 생산 제안', href: '#reports' },
  ];
  var FAIL = '불러오지 못함';
  var PLAN_NAME = { manager: 'Manager', expert: 'Expert', agent: 'Agent' };
  var PUSH_TEXT = {
    lead: '대표 · 실장 누구도 알림을 켜지 않아 새 상담 · 제작 의뢰가 와도 휴대폰으로 모르는 업체입니다. 앱 위 종에는 남습니다.',
    none: '모든 업체의 대표 · 실장이 알림을 켰습니다.',
    hq: '다담 공장',
    managers: '대표 · 실장 ',
    noName: '이름 없는 업체',
  };
  // 앱 화면 — 주소 # 이름 → [칸 id, 채우는 모듈 이름]
  var VIEWS = {
    applications: ['adApplications', 'SeganAdminApplications'],
    consults: ['adConsults', 'SeganAdminConsults'], // #consults-assigned = 답 기다림 탭으로
    production: ['adProduction', 'SeganAdminProduction'], // #production-waiting · -done = 그 탭으로
    reports: ['adReports', 'SeganAdminReports'],
    members: ['adMembers', 'SeganAdminMembers'],
  };

  var A = { sb: null, session: null, counts: {}, view: '' };

  var $ = function (id) {
    return document.getElementById(id);
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // ── 판정 · 본문 (순수 함수 — 시험이 직접 부른다) ─────────
  /** 받은 수 → 보일 글자. null(못 읽음)은 FAIL, 상한에 닿으면 「N+」 */
  function countText(n, limit) {
    if (n == null || !isFinite(Number(n)) || Number(n) < 0) return FAIL;
    var v = Number(n);
    if (limit && v >= limit) return limit + '+건';
    return v + '건';
  }

  /** account-api 신청 목록 본문 → 수 | null */
  function applicationsOf(body) {
    var d = body && body.success === true ? body.data : null;
    return Array.isArray(d) ? d.length : null;
  }

  /** workflow-api consult-inbox 본문 → 수 | null */
  function inboxOf(body) {
    var d = body && body.success === true ? body.data : null;
    return d && typeof d === 'object' && Array.isArray(d.items) ? d.items.length : null;
  }

  /** workflow-api production-requests 본문 → 수 | null (DB 0050 적용 전 ready false 도 null) */
  function productionOf(body) {
    var d = body && body.success === true ? body.data : null;
    return d && typeof d === 'object' && d.ready === true && Array.isArray(d.items)
      ? d.items.length
      : null;
  }

  /**
   * workflow-api production-requests?state=waiting 본문 → 답이 늦은 의뢰 수 | null.
   * 고른 줄(chosen)이 아직 답 기다림(open)이고 기한까지 LATE_HOURS 시간 이하(지난 것 포함). 기한이 없으면 셀 수 없다 → null
   */
  function lateOf(body, nowMs) {
    var d = body && body.success === true ? body.data : null;
    if (!d || typeof d !== 'object' || d.ready !== true || !Array.isArray(d.items)) return null;
    var now = typeof nowMs === 'number' ? nowMs : Date.now();
    var n = 0;
    for (var i = 0; i < d.items.length; i++) {
      var recs = Array.isArray(d.items[i] && d.items[i].recommendations) ? d.items[i].recommendations : [];
      for (var j = 0; j < recs.length; j++) {
        var r = recs[j];
        if (!r || r.chosen !== true || r.state !== 'open') continue;
        var at = Date.parse(r.expires_at || '');
        if (!isFinite(at)) return null;
        if (at - now <= LATE_HOURS * 3600000) n += 1;
        break;
      }
    }
    return n;
  }

  /** workflow-api reports/summary 본문 → 결정할 생산 제안 수 | null */
  function proposalsOf(body) {
    var d = body && body.success === true ? body.data : null;
    var n = d && typeof d === 'object' ? d.pendingProposals : null;
    return Number.isInteger(n) && n >= 0 ? n : null;
  }

  // ── 서버 ───────────────────────────────────────────────
  async function token() {
    try {
      var r = A.sb && (await A.sb.auth.getSession());
      var s = r && r.data && r.data.session;
      if (s && s.access_token) return s.access_token;
    } catch {
      /* 아래 세션으로 */
    }
    return A.session ? A.session.access_token : '';
  }

  /** GET → 본문 | null (주소 없음 · 오류 · 끊김 · JSON 아님) */
  async function getJson(base, path) {
    if (!base) return null;
    try {
      var res = await fetch(base + path, {
        headers: { Authorization: 'Bearer ' + (await token()) },
        cache: 'no-store',
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  async function loadCounts() {
    var cfg = window.DADAM_CONFIG || {};
    var work = (cfg.workflowApi && cfg.workflowApi.url) || '';
    var acc = (cfg.accountApi && cfg.accountApi.url) || '';
    var got = await Promise.all([
      getJson(acc, '/admin/partner/applications?status=applied,meeting'),
      getJson(work, '/admin/consult-inbox?state=pending'),
      getJson(work, '/admin/consult-inbox?state=assigned'),
      getJson(work, '/admin/production-requests?state=todo'),
      getJson(work, '/reports/summary'),
      getJson(work, '/admin/production-requests?state=waiting'),
    ]);
    return {
      applications: applicationsOf(got[0]),
      pending: inboxOf(got[1]),
      assigned: inboxOf(got[2]),
      production: productionOf(got[3]),
      proposals: proposalsOf(got[4]),
      late: lateOf(got[5]),
    };
  }

  /** GET /admin/push/coverage 본문 → { companies, total } | null */
  function coverageOf(body) {
    var d = body && body.success === true ? body.data : null;
    if (!d || !Array.isArray(d.companies)) return null;
    return { companies: d.companies, total: Number(d.total) || d.companies.length };
  }

  // ── 그리기 ─────────────────────────────────────────────
  function pushHtml(cov) {
    return cov.companies
      .map(function (c) {
        var kind = c.kind === 'hq' ? PUSH_TEXT.hq : PLAN_NAME[c.plan] || '';
        return (
          '<li data-push-company="' +
          esc(c.id) +
          '"><span class="sg-row ad-row">' +
          esc(c.name || PUSH_TEXT.noName) +
          '<span class="ad-count is-on">' +
          esc((kind ? kind + ' · ' : '') + PUSH_TEXT.managers + (Number(c.managers) || 0) + '명') +
          '</span></span></li>'
        );
      })
      .join('');
  }

  function paintPush(cov) {
    var box = $('adPush');
    if (!box) return;
    if (!cov) {
      box.hidden = true;
      return;
    }
    $('adPushNote').textContent = cov.companies.length ? PUSH_TEXT.lead : PUSH_TEXT.none;
    $('adPushRows').innerHTML = pushHtml(cov);
    box.hidden = false;
  }

  function todayHtml(counts) {
    return TODAY.map(function (t) {
      var n = counts[t.key];
      var limit =
        t.key === 'pending' || t.key === 'assigned'
          ? INBOX_LIMIT
          : t.key === 'production' || t.key === 'late'
            ? PRODUCTION_LIMIT
            : 0;
      var on = Number(n) > 0;
      return (
        '<li data-today="' +
        t.key +
        '"><a class="sg-row ad-row" href="' +
        esc(t.href) +
        '">' +
        esc(t.label) +
        '<span class="ad-count' +
        (on ? ' is-on' : '') +
        '">' +
        esc(countText(n, limit)) +
        '</span></a></li>'
      );
    }).join('');
  }

  async function showHome() {
    var cfg = window.DADAM_CONFIG || {};
    var got = await Promise.all([
      loadCounts(),
      getJson((cfg.workflowApi && cfg.workflowApi.url) || '', '/admin/push/coverage'),
    ]);
    A.counts = got[0];
    $('adTodayRows').innerHTML = todayHtml(A.counts);
    $('adToday').hidden = false;
    paintPush(coverageOf(got[1]));
  }

  /** 주소의 # 로 화면을 고른다 — '이름' 또는 '이름-값'(값은 그 화면에 넘긴다), 모르는 # 는 첫 화면 */
  async function route() {
    var hash = String(window.location.hash || '').slice(1);
    var dash = hash.indexOf('-');
    var name = dash > 0 ? hash.slice(0, dash) : hash;
    var arg = dash > 0 ? hash.slice(dash + 1) : '';
    var view = Object.prototype.hasOwnProperty.call(VIEWS, name) ? VIEWS[name] : null;
    Object.keys(VIEWS).forEach(function (k) {
      var el = $(VIEWS[k][0]);
      if (el) el.hidden = !view || VIEWS[k] !== view;
    });
    var mod = view ? window[view[1]] : null;
    if (view && mod && mod.load) {
      $('adToday').hidden = true;
      if ($('adPush')) $('adPush').hidden = true;
      A.view = name;
      await mod.load(A.sb, A.session, arg);
      return;
    }
    if (view) $(view[0]).hidden = true; // 모듈이 없으면 첫 화면
    A.view = '';
    await showHome();
  }

  async function start(r) {
    if (!r || !r.session) return; // 로그인 안내는 셸이 보인다
    A.sb = r.sb || null;
    A.session = r.session;
    if (r.admin !== true) {
      $('adDenied').hidden = false;
      return;
    }
    // 주소 # 가 바뀌면 화면을 다시 고른다 — 손잡이는 하나만 (스크립트를 다시 실어도 겹치지 않게)
    if (window.__seganAdminHash) window.removeEventListener('hashchange', window.__seganAdminHash);
    window.__seganAdminHash = function () {
      api.routed = route();
    };
    window.addEventListener('hashchange', window.__seganAdminHash);
    await route();
  }

  var api = {
    TODAY: TODAY,
    INBOX_LIMIT: INBOX_LIMIT,
    PRODUCTION_LIMIT: PRODUCTION_LIMIT,
    VIEWS: VIEWS,
    state: A,
    countText: countText,
    applicationsOf: applicationsOf,
    inboxOf: inboxOf,
    productionOf: productionOf,
    lateOf: lateOf,
    LATE_HOURS: LATE_HOURS,
    proposalsOf: proposalsOf,
    coverageOf: coverageOf,
    PUSH_TEXT: PUSH_TEXT,
  };
  window.SeganAdmin = api;
  api.ready = (
    window.SeganShell && window.SeganShell.ready ? window.SeganShell.ready : Promise.resolve(null)
  ).then(start);
})();
