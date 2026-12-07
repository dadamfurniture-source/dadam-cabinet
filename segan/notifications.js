/* ============================================================
   segan/notifications.js — 위 막대의 종 · 앱 안 알림함 · 「알림 꺼짐」 띠
   (2026-12-03 대표님 「앱 안 알림함 · 「알림 꺼짐」 경고」 — 전체 워크플로우 잇기 1차)

   왜   알림은 기기(푸시)로만 갔다. 켠 기기가 없으면 아무도 모르고 지나갔다 (12-03 제작 의뢰가 다담 공장 앞에서 멈춘 일).
        이제 기기로 못 간 알림도 앱 위 막대의 종에 남고, 알림을 받을 기기가 없는 계정에는 「알림 꺼짐」을 띄운다.

   누가 부르나  segan/shell.js — 로그인한 화면에서 이 파일을 늦게 불러온다 (셸 주소의 ?v= 를 그대로).
   서버   workflow-api (응답은 { success, data })
            GET  /me/notifications       → { ready, unread, items [{ id, kind, title, body, url, at, read, delivered, source? }] }
                                           source 'render'(연출컷 상담) | 'sales'(영업 의뢰) — 새 일이 들어온 알림에만. 제목 옆에 출처 태그
                                           (SeganShell.sourceTag, 2026-12-07)
                                           ready false = 읽음 칸(DB 0094) 전 — 목록만, 수 · 읽음 없음
            POST /me/notifications/read  { ids } → { ready, read }
            GET  /push/status            → { eligible, devices } — 알림을 받는 사람인가 · 등록한 기기 수
   화면
     종     .sg-header 오른쪽 끝. 목록을 읽은 뒤에만 넣는다 (옛 서버 · 실패면 없음). 안 읽은 수(9 넘으면 9+)
     알림함  종을 누르면 시트(폰) · 옆 패널(PC). 새 것부터, 안 읽은 줄은 「새」. 기기로 못 간 줄은 「기기로 못 보냄」.
            줄을 누르면 그 알림의 화면(같은 사이트 /segan/ 안만)으로 간다. 열면 보이는 안 읽은 줄을 읽음으로 적는다.
     꺼짐 띠 알림을 받는 사람인데 등록한 기기가 0이면 — 알림함 맨 위, 그리고 마이페이지 TODAY WORK 맨 위(#meInbox 앞).
            「켜기」는 마이페이지 알림 칸(me.html#notify — segan/push.js 가 아이폰이면 홈 화면에 추가하는 법부터 보인다).
     다시 읽기 화면으로 돌아올 때(visibilitychange) — 1분에 한 번까지.
   글은 서버가 넣을 때 정한 것뿐이다 (개인정보 · 금액 없음 — workflow-api push/messages.js). 여기서는 보태지 않는다.
   ============================================================ */
/* global window, document, fetch, location */
(function () {
  'use strict';

  if (window.SeganNotify) return;

  var REFRESH_MS = 60000; // 다시 읽기 한도
  var BADGE_MAX = 9;
  var TEXT = {
    bell: '알림',
    title: '알림',
    empty: '최근 30일 동안 받은 알림이 없습니다.',
    fresh: '새',
    undelivered: '기기로 못 보냄',
    off: '이 계정은 알림이 꺼져 있습니다',
    offLead: '새 상담 · 제작 의뢰 · 결정이 생겨도 휴대폰으로 알려 드릴 수 없습니다.',
    // 받는 사람마다 다른 말 — /push/status who (2026-12-05 리허설 F03 「고객 화면에 업체 말」)
    offLeadCustomer: '확인서 · 설치 날 · 완료 소식이 와도 휴대폰으로 알려 드릴 수 없습니다.',
    offLeadWorker: '새 작업 · 일정이 생겨도 휴대폰으로 알려 드릴 수 없습니다.',
    turnOn: '켜기',
    fail: '알림을 읽지 못했습니다. 잠시 후 다시 열어 주세요.',
    now: '방금',
    mins: '분 전',
    hours: '시간 전',
    days: '일 전',
  };
  var NOTIFY_HREF = 'me.html#notify';
  var BELL_PATH =
    '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>';

  var S = {
    base: '',
    token: '',
    data: null, // 마지막 목록
    status: null, // 마지막 알림 켬 상태
    at: 0, // 마지막으로 읽은 때
    bell: null,
    sheet: null,
    busy: null,
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /** 같은 사이트 /segan/ 안의 주소만 — 그 밖이면 null (서버도 넣을 때 막는다) */
  function safeUrl(url) {
    return typeof url === 'string' &&
      /^\/segan\/[^\s"'<>\\]*$/.test(url) &&
      url.indexOf('//', 1) < 0
      ? url
      : null;
  }

  function agoText(iso, now) {
    var t = Date.parse(iso);
    if (!isFinite(t)) return '';
    var m = Math.max(0, Math.floor((now - t) / 60000));
    if (m < 1) return TEXT.now;
    if (m < 60) return m + TEXT.mins;
    var h = Math.floor(m / 60);
    if (h < 24) return h + TEXT.hours;
    return Math.floor(h / 24) + TEXT.days;
  }

  /** 지금 토큰 — 셸 클라이언트의 세션(한 시간마다 새로 받는다), 없으면 시작할 때 받은 것 */
  async function token() {
    try {
      var Shell = window.SeganShell;
      var sb = Shell && Shell.client ? Shell.client() : null;
      var r = sb ? await sb.auth.getSession() : null;
      var t = r && r.data && r.data.session && r.data.session.access_token;
      if (t) S.token = t;
    } catch {
      /* 시작할 때 받은 토큰을 쓴다 */
    }
    return S.token;
  }

  async function call(method, path, body) {
    try {
      var init = {
        method: method,
        headers: { Authorization: 'Bearer ' + (await token()) },
        cache: 'no-store',
      };
      if (body !== undefined) {
        init.headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body);
      }
      var res = await fetch(S.base + path, init);
      if (!res.ok) return null;
      var b = await res.json();
      return b && b.success && b.data && typeof b.data === 'object' ? b.data : null;
    } catch {
      return null;
    }
  }

  function itemsOf(d) {
    return d && Array.isArray(d.items) ? d.items : [];
  }

  /** 알림을 받는 사람인데 등록한 기기가 없다 */
  function isOff() {
    return !!(S.status && S.status.eligible === true && S.status.devices === 0);
  }

  /** 꺼짐 안내 글 — 고객 · 작업자 · 업체 (서버가 who 를 안 주면 업체 글) */
  function offLead() {
    var who = S.status && S.status.who;
    return who === 'customer' ? TEXT.offLeadCustomer : who === 'worker' ? TEXT.offLeadWorker : TEXT.offLead;
  }

  /**
   * 꺼짐 빨간 점 — 알림함을 한 번 열어 안내(띠)를 본 뒤로는 이 창에서 감춘다. 안 읽은 알림 수와 헷갈렸다
   * (2026-12-05 리허설 F38 「종 빨간 점이 열어 본 뒤에도 남음」). 마이페이지 TODAY WORK 의 꺼짐 띠는 그대로.
   */
  var OFF_SEEN_KEY = 'sg-notify-off-seen';
  function offSeen() {
    try {
      return window.sessionStorage.getItem(OFF_SEEN_KEY) === '1';
    } catch {
      return S.offSeen === true;
    }
  }
  function markOffSeen() {
    S.offSeen = true;
    try {
      window.sessionStorage.setItem(OFF_SEEN_KEY, '1');
    } catch {
      /* 저장 못 하면 이 페이지 동안만 */
    }
  }

  // ── 종 ─────────────────────────────────────────────
  function badgeText(n) {
    return n > BADGE_MAX ? BADGE_MAX + '+' : String(n);
  }

  function paintBell() {
    var header = document.querySelector('.sg-header');
    if (!header || !S.data) return;
    if (!S.bell || !S.bell.isConnected) {
      S.bell = document.createElement('button');
      S.bell.type = 'button';
      S.bell.className = 'sg-bell';
      S.bell.id = 'sgBell';
      S.bell.addEventListener('click', openSheet);
      header.appendChild(S.bell);
    }
    var n = S.data.ready ? Number(S.data.unread) || 0 : 0;
    var off = isOff();
    S.bell.setAttribute(
      'aria-label',
      TEXT.bell + (n ? ' — 안 읽은 알림 ' + n + '개' : '') + (off ? ' — ' + TEXT.off : '')
    );
    S.bell.innerHTML =
      '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" ' +
      'stroke-width="1.2" aria-hidden="true" focusable="false">' +
      BELL_PATH +
      '</svg>' +
      (n
        ? '<span class="sg-bell-badge" aria-hidden="true">' + badgeText(n) + '</span>'
        : off && !offSeen()
          ? '<span class="sg-bell-off" aria-hidden="true"></span>'
          : '');
  }

  // ── 「알림 꺼짐」 띠 ─────────────────────────────────
  function offHtml(id) {
    return (
      '<div class="sg-notify-off" role="status"' +
      (id ? ' id="' + id + '"' : '') +
      '><p><strong>' +
      esc(TEXT.off) +
      '</strong> ' +
      esc(offLead()) +
      '</p><a class="sg-btn sg-notify-on" href="' +
      NOTIFY_HREF +
      '">' +
      esc(TEXT.turnOn) +
      '</a></div>'
    );
  }

  /** 마이페이지 TODAY WORK 맨 위 — #meInbox 앞 (그 칸이 없는 화면에는 없다) */
  function paintOffBanner() {
    var anchor = document.getElementById('meInbox');
    var old = document.getElementById('sgNotifyOff');
    if (!isOff()) {
      if (old) old.remove();
      return;
    }
    if (old || !anchor || !anchor.parentNode) return;
    anchor.insertAdjacentHTML('beforebegin', offHtml('sgNotifyOff'));
  }

  // ── 알림함 ──────────────────────────────────────────
  function listHtml(now) {
    var d = S.data;
    var items = itemsOf(d);
    var html = isOff() ? offHtml('') : '';
    if (!items.length) return html + '<p class="sg-notes-empty">' + esc(TEXT.empty) + '</p>';
    html += '<ul class="sg-notes">';
    items.forEach(function (it) {
      var url = safeUrl(it.url);
      var unread = d.ready && it.read === false;
      var Shell = window.SeganShell || {};
      var inner =
        '<span class="sg-notes-top"><strong>' +
        esc(it.title) +
        '</strong>' +
        (Shell.sourceTag ? Shell.sourceTag(it.source) : '') +
        (unread ? '<em class="sg-notes-new">' + esc(TEXT.fresh) + '</em>' : '') +
        '</span>' +
        (it.body ? '<span class="sg-notes-body">' + esc(it.body) + '</span>' : '') +
        '<span class="sg-notes-meta"><time datetime="' +
        esc(it.at) +
        '">' +
        esc(agoText(it.at, now)) +
        '</time>' +
        (it.delivered === false ? ' · ' + esc(TEXT.undelivered) : '') +
        '</span>';
      html +=
        '<li' +
        (unread ? ' class="is-new"' : '') +
        '>' +
        (url
          ? '<a class="sg-notes-row" href="' + esc(url) + '">' + inner + '</a>'
          : '<div class="sg-notes-row">' + inner + '</div>') +
        '</li>';
    });
    return html + '</ul>';
  }

  async function markRead() {
    var d = S.data;
    if (!d || !d.ready) return;
    var ids = itemsOf(d)
      .filter(function (it) {
        return it.read === false;
      })
      .map(function (it) {
        return it.id;
      })
      .slice(0, 100);
    if (!ids.length) return;
    var r = await call('POST', '/me/notifications/read', { ids: ids });
    if (!r) return;
    // 목록 그림은 열린 동안 그대로(「새」를 보여 준다), 종의 수만 내린다
    itemsOf(d).forEach(function (it) {
      if (ids.indexOf(it.id) >= 0) it.read = true;
    });
    d.unread = Math.max(0, (Number(d.unread) || 0) - (Number(r.read) || 0));
    paintBell();
  }

  /** 열린 알림함을 지금 목록으로 다시 그린다 (새 알림이 오면 — 2026-12-05 리허설 F02) */
  function paintSheet() {
    if (!S.sheetBody || !S.sheetBody.isConnected) return;
    S.sheetBody.innerHTML = listHtml(Date.now());
  }

  function openSheet() {
    var Shell = window.SeganShell;
    if (!Shell || !Shell.sheet || !S.data) return;
    var body = document.createElement('div');
    body.className = 'sg-notes-box';
    body.innerHTML = listHtml(Date.now());
    S.sheetBody = body;
    if (isOff()) markOffSeen();
    body.addEventListener('click', function (e) {
      var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a || !S.sheet) return;
      // 같은 화면 안의 # 로 가는 줄 — 시트를 닫은 뒤 옮긴다 (닫기가 기록 칸을 되돌린다)
      e.preventDefault();
      var href = a.getAttribute('href');
      var h = S.sheet;
      S.sheet = null;
      Promise.resolve(h.close()).then(function () {
        location.href = href;
      });
    });
    S.sheet = Shell.sheet.open({
      title: TEXT.title,
      body: body,
      kind: 'sheet',
      onClose: function () {
        S.sheet = null;
        S.sheetBody = null;
      },
    });
    markRead();
    // 연 김에 새로 읽는다 — 페이지를 다시 열지 않아도 새 알림이 보이게 (F02)
    refresh(true).then(function () {
      if (!S.sheet) return;
      paintSheet();
      markRead();
    });
  }

  // ── 읽기 ────────────────────────────────────────────
  async function refresh(force) {
    if (!S.base || !S.token) return null;
    if (S.busy) return S.busy;
    if (!force && S.at && Date.now() - S.at < REFRESH_MS) return S.data;
    S.busy = (async function () {
      var both = await Promise.all([call('GET', '/me/notifications'), call('GET', '/push/status')]);
      S.at = Date.now();
      if (both[0]) S.data = both[0];
      if (both[1]) S.status = both[1];
      paintBell();
      paintOffBanner();
      // 열어 둔 채로 새 알림이 오면 목록도 (F02) — 연 동안 온 것은 읽은 것으로
      if (S.sheet && both[0]) {
        paintSheet();
        markRead();
      }
      return S.data;
    })();
    try {
      return await S.busy;
    } finally {
      S.busy = null;
    }
  }

  /** 셸이 로그인한 뒤 부른다 — session 은 supabase 세션 */
  function start(session) {
    var cfg = window.DADAM_CONFIG || {};
    S.base = (cfg.workflowApi && cfg.workflowApi.url) || '';
    S.token = (session && session.access_token) || '';
    if (!S.base || !S.token) return Promise.resolve(null);
    return refresh(true);
  }

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') refresh(false);
  });
  // 보이는 동안 1분마다 — 종 수 · 열린 목록이 새 알림을 따라온다 (F02)
  window.setInterval(function () {
    if (document.visibilityState === 'visible') refresh(false);
  }, REFRESH_MS);

  window.SeganNotify = {
    start: start,
    refresh: refresh,
    isOff: isOff,
    offLead: offLead,
    safeUrl: safeUrl,
    agoText: agoText,
    TEXT: TEXT,
  };

  // 셸보다 늦게 실렸으면 바로 시작한다
  var Shell = window.SeganShell;
  if (Shell && Shell.ready) {
    Shell.ready.then(function (r) {
      if (r && r.session) start(r.session);
    });
  }
})();
