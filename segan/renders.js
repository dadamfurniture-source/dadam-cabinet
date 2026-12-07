/* ============================================================
   segan/renders.js — 「내 연출컷」 탭 (segan/renders.html) — 목록 · 줄마다 「삭제」

   사이트 my-designs.html 과 같은 데이터 · 같은 호출을 쓴다 (my-designs.html 은 고치지 않는다):
     목록   generations (본인, 내부 확인용 internal_only 제외, 최신순 200개) — 같은 칸 · 같은 거르기
     이미지 js/storage-urls.js signUrls (버킷 generations) — 비공개 버킷도 본인 세션으로 열린다
     진행   진행 중(queued · analyzing · rendering · qc · variants, 12분 안)이면 5초마다 다시 읽는다
     시공사례 collection_posts (본인 · source ai_render · 본사가 고른 것 hq_picked_at, DB 0075) 가 있으면 카드에 「시공사례」 표시
   하나를 누르면 만들기 ③ 결과 화면(./?g=<id>#result)으로 간다 — 연출컷 결과 화면은 그것 하나다.
   컷 · 예상 견적 · 「상담 신청」 · 공유 중단 · 시공사례에서 내리기는 그 화면(segan/make.js)에 있다. 학습 동의는 설정(segan/settings.js).
   삭제는 여기 — 줄마다 「삭제」 (2026-12-07 대표님, 결과 화면에서 옮겼다. 생성 중인 줄에는 없다 — 워커도 막는다):
     가운데 창(SeganShell.sheet, kind 'dialog')으로 한 번 묻고 → DELETE /api/generate/:id (결과 화면이 부르던 것과
     같은 호출 — 워커가 공유 링크 · 시공사례 게시물 · 파일까지 지운다) → 줄을 빼고 알림 칸에 「삭제했습니다」.
     지우지 못하면 줄은 그대로 두고 까닭을 그 창에 적는다 (창을 이미 닫았으면 알림 칸에).
   옛 「하나 열기」 주소(renders.html?g=<id>)는 목록을 그리기 전에 그 결과 주소로 넘긴다.
   만들지 못한 연출컷은 크레딧을 돌려드린다는 안내를 붙인다 (워커가 기본안 없이 끝나면 환불한다).
   알림 칸(#rdNotice)은 role="status" — 처음부터 문서에 비어 있고, 글을 나중에 넣는다.

   로그인 · 클라이언트는 segan/shell.js 가 맡는다 (SeganShell.ready 의 sb · session).
   ============================================================ */
/* global window, document, location, fetch, setTimeout, clearTimeout, URLSearchParams */
(function () {
  'use strict';

  var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  /** 연출컷 결과 화면 — 만들기 ③ (segan/make.html) */
  function resultHref(id) {
    return 'make.html?g=' + encodeURIComponent(id) + '#result';
  }

  // 옛 「하나 열기」 주소 — 기록 칸을 바꿔 넘긴다 (뒤로 가기가 다시 여기로 오지 않게)
  var oldId = new URLSearchParams(location.search).get('g');
  if (oldId && UUID_RE.test(oldId)) {
    location.replace(resultHref(oldId));
    return;
  }

  var ACTIVE = ['queued', 'analyzing', 'rendering', 'qc', 'variants']; // my-designs.html 과 같다
  var STALE_MS = 12 * 60000; // 12분 넘게 진행 중이면 멈춘 잡으로 본다 (워커와 같은 기준)
  var POLL_MS = 5000;
  // 목록 카드가 쓰는 칸만 (견적 · 설정은 결과 화면이 읽는다)
  var COLUMNS =
    'id,status,progress,step_label,category,title,images,share_expires_at,share_revoked_at,created_at';
  var REFUND_NOTE = '만들지 못한 연출컷의 크레딧은 돌려드립니다.';
  // 삭제 — 생성 API (segan/make.js 와 같은 주소). 확인 글의 앞 두 문장은 my-designs.html 과 같은 내용
  var API_BASE = (
    (window.DADAM_CONFIG &&
      window.DADAM_CONFIG.generateApi &&
      window.DADAM_CONFIG.generateApi.url) ||
    'https://dadam-generate-api.dadamfurniture.workers.dev/api/generate'
  ).replace(/\/api\/generate\/?$/, '');
  var DELETE_ASK =
    '이 연출컷을 삭제할까요? 이미지와 공유 링크, 시공사례에 올라간 사진이 함께 사라집니다. 삭제한 뒤에는 되돌릴 수 없습니다.';
  var DELETE_SHARED = '지금 공유 중인 링크도 더 이상 열리지 않습니다.';
  var DELETE_DONE = '삭제했습니다';
  var DELETE_FAIL = '삭제하지 못했습니다';

  var R = {
    sb: null,
    session: null,
    rows: [],
    posts: {}, // generation id → { id, storage_path }
    timer: null,
    busy: {}, // 지우는 중인 id — 그 줄의 「삭제」를 막아 둔다
    gone: {}, // 지운 id — 그 사이 떠난 다시 읽기가 돌아와도 줄을 되살리지 않는다
  };

  var $ = function (id) {
    return document.getElementById(id);
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function cssUrl(u) {
    return 'url("' + String(u || '').replace(/["\\\n\r()]/g, encodeURIComponent) + '")';
  }

  function when(iso) {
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

  function kindLabel(category) {
    var K = (window.SeganMake && window.SeganMake.KINDS) || [];
    for (var i = 0; i < K.length; i++) if (K[i].key === category) return K[i].label;
    return category || '가구';
  }

  function label(r) {
    return r.title || kindLabel(r.category) + ' 연출컷';
  }

  function isActive(r) {
    return (
      ACTIVE.indexOf(r.status) >= 0 && Date.now() - new Date(r.created_at).getTime() < STALE_MS
    );
  }

  function isFailed(r) {
    return r.status === 'failed' || (ACTIVE.indexOf(r.status) >= 0 && !isActive(r));
  }

  function isShared(r) {
    return !!(
      r.share_expires_at &&
      !r.share_revoked_at &&
      new Date(r.share_expires_at) > new Date()
    );
  }

  // ── 데이터 ─────────────────────────────────────────────
  /** 이미지 url → 서명 URL (my-designs.html signImages 와 같다). 화면 값만 바꾼다 */
  async function signImages(list) {
    var U = window.DadamStorageUrls;
    if (!U) return;
    var ims = [];
    list.forEach(function (r) {
      (r.images || []).forEach(function (im) {
        if (im) ims.push(im);
      });
    });
    if (!ims.length) return;
    var urls = await U.signUrls(
      R.sb,
      ims.map(function (im) {
        return im.url || im.path;
      }),
      { bucket: 'generations' }
    );
    ims.forEach(function (im, i) {
      im.url = urls[i];
    });
  }

  /** 시공사례에 공개된 내 연출컷 — 본사가 고른 것만 (예전 자동 게시 행은 공개되지 않는다, DB 0075). 못 읽으면 표시를 그리지 않는다 */
  async function loadPosts() {
    try {
      var res = await R.sb
        .from('collection_posts')
        .select('id, generation_id, storage_path')
        .eq('user_id', R.session.user.id)
        .eq('source', 'ai_render')
        .not('hq_picked_at', 'is', null);
      if (res.error) throw res.error;
      var map = {};
      (res.data || []).forEach(function (p) {
        if (p.generation_id) map[p.generation_id] = p;
      });
      R.posts = map;
    } catch {
      R.posts = {};
    }
  }

  async function load(silent) {
    if (!silent) $('rdState').textContent = '불러오는 중';
    var res = await R.sb
      .from('generations')
      .select(COLUMNS)
      .eq('user_id', R.session.user.id)
      // 내부 확인용(options.internal_only)은 내지 않는다 — my-designs.html 과 같은 거르기
      .or('options->>internal_only.is.null,options->>internal_only.neq.true')
      .order('created_at', { ascending: false })
      .limit(200);
    if (res.error) {
      $('rdState').textContent = '불러오지 못했습니다 — ' + res.error.message;
      return;
    }
    R.rows = (res.data || []).filter(function (r) {
      return !R.gone[r.id];
    });
    await signImages(R.rows);
    await loadPosts();
    // 읽는 사이에 지운 줄 (서명 · 시공사례 읽기를 기다리는 동안 끝난 삭제)
    R.rows = R.rows.filter(function (r) {
      return !R.gone[r.id];
    });
    render();
    clearTimeout(R.timer);
    if (R.rows.some(isActive)) {
      R.timer = setTimeout(function () {
        load(true);
      }, POLL_MS);
    }
  }

  // ── 목록 ───────────────────────────────────────────────
  function badgeHTML(r) {
    if (isActive(r))
      return (
        '<span class="rd-badge">' +
        esc(r.step_label || '생성 중') +
        ' · ' +
        (r.progress || 0) +
        '%</span>'
      );
    if (isFailed(r)) return '<span class="rd-badge rd-badge--fail">실패</span>';
    if (r.status === 'done' && r.images && r.images.length < 4)
      return '<span class="rd-badge">' + r.images.length + ' / 4</span>';
    return '';
  }

  function cardHTML(r) {
    var first = r.images && r.images[0];
    return (
      '<article class="rd-card">' +
      '<a class="rd-thumb" href="' +
      esc(resultHref(r.id)) +
      '" data-id="' +
      esc(r.id) +
      '" aria-label="' +
      esc(label(r)) +
      ' 열기"' +
      (first ? ' style="background-image:' + esc(cssUrl(first.url)) + '"' : '') +
      '>' +
      badgeHTML(r) +
      '</a>' +
      '<div class="rd-foot"><div class="rd-cap"><b>' +
      esc(label(r)) +
      '</b><span>' +
      esc(when(r.created_at)) +
      (isShared(r) ? ' · 공유 중' : '') +
      (R.posts[r.id] ? ' · 시공사례' : '') +
      '</span>' +
      (isFailed(r) ? '<span class="rd-fail-note">' + esc(REFUND_NOTE) + '</span>' : '') +
      '</div>' +
      toolsHTML(r) +
      '</div></article>'
    );
  }

  /** 줄의 「삭제」 — 생성 중인 줄에는 없다 (워커도 막는다). 어느 연출컷인지는 aria-label 에 이름 · 날짜로 */
  function toolsHTML(r) {
    if (isActive(r)) return '';
    var busy = !!R.busy[r.id];
    return (
      '<div class="rd-tools"><button type="button" class="rd-del" data-del="' +
      esc(r.id) +
      '" aria-label="' +
      esc(nameOf(r)) +
      (busy ? ' 삭제 중"' : ' 삭제"') +
      (busy ? ' disabled' : '') +
      '>' +
      (busy ? '삭제 중' : '삭제') +
      '</button></div>'
    );
  }

  /** 어느 연출컷인지 — 「붙박이장 연출컷 · 2026.12.07」 (확인 창 · aria-label) */
  function nameOf(r) {
    var d = when(r.created_at);
    return label(r) + (d ? ' · ' + d : '');
  }

  /** 그 줄의 것 — attr 'data-del'(「삭제」) | 'data-id'(사진 링크). 없으면 null */
  function inRow(attr, id) {
    var list = $('rdGrid').querySelectorAll('[' + attr + ']');
    for (var i = 0; i < list.length; i++) if (list[i].getAttribute(attr) === id) return list[i];
    return null;
  }

  /** 목록을 다시 그린다 — 초점이 목록 안에 있었으면 같은 줄 · 같은 것으로 되돌린다 (5초 다시 읽기에 초점을 잃지 않게) */
  function render() {
    var grid = $('rdGrid');
    var at = document.activeElement;
    var attr = '';
    if (at && grid.contains(at)) attr = at.hasAttribute('data-del') ? 'data-del' : 'data-id';
    var id = attr ? at.getAttribute(attr) : '';
    grid.innerHTML = R.rows.map(cardHTML).join('');
    $('rdEmpty').hidden = R.rows.length > 0;
    $('rdState').textContent = R.rows.length ? R.rows.length + '건' : '';
    if (!id) return;
    var back = inRow(attr, id);
    if (back && back.disabled) back = inRow('data-id', id);
    // 보던 자리를 옮기지 않는다 — 다른 줄을 보고 있어도 초점만 되돌린다
    if (back) back.focus({ preventScroll: true });
  }

  /** 알림 칸 (role="status") */
  function notice(text) {
    var el = $('rdNotice');
    if (el) el.textContent = text || '';
  }

  // ── 삭제 ───────────────────────────────────────────────
  async function authHeaders() {
    var h = { 'Content-Type': 'application/json' };
    try {
      var s = await R.sb.auth.getSession();
      var t = s && s.data && s.data.session && s.data.session.access_token;
      if (t) h.Authorization = 'Bearer ' + t;
    } catch {
      /* 토큰이 없으면 서버가 401 */
    }
    return h;
  }

  /**
   * 가운데 작은 창으로 묻는다 (segan/shell.js SeganShell.sheet, kind 'dialog' — segan/make.js confirmDialog 와 같은 모양).
   * 「예」를 누르면 onYes(): 글을 돌려주면 그 글을 창에 적고 다시 누를 수 있게 한다 (실패), 없으면 onYes 가 닫는다.
   * lines — 한 줄에 한 문단. 첫 줄은 어느 연출컷인지. onClose — 창이 닫힌 뒤 (초점 되돌리기)
   */
  function confirmDialog(title, lines, yesLabel, onYes, onClose) {
    var sheet = window.SeganShell && window.SeganShell.sheet;
    if (!sheet) return null;
    var body = document.createElement('div');
    body.className = 'mk-confirm';
    lines.forEach(function (text, i) {
      var p = document.createElement('p');
      p.className = i ? 'mk-note' : 'mk-msg';
      p.textContent = text;
      body.appendChild(p);
    });
    var err = document.createElement('p');
    err.className = 'mk-error';
    err.setAttribute('role', 'alert');
    err.setAttribute('data-err', '');
    err.hidden = true;
    var acts = document.createElement('div');
    acts.className = 'mk-acts';
    var yes = document.createElement('button');
    yes.type = 'button';
    yes.className = 'mk-btn mk-btn--solid';
    yes.setAttribute('data-confirm', 'yes');
    yes.textContent = yesLabel;
    var no = document.createElement('button');
    no.type = 'button';
    no.className = 'mk-btn';
    no.setAttribute('data-confirm', 'no');
    no.textContent = '취소';
    acts.appendChild(yes);
    acts.appendChild(no);
    body.appendChild(err);
    body.appendChild(acts);
    var h = sheet.open({
      title: title,
      body: body,
      kind: 'dialog',
      initialFocus: no,
      onClose: onClose,
    });
    no.addEventListener('click', function () {
      h.close();
    });
    yes.addEventListener('click', async function () {
      yes.disabled = true;
      no.disabled = true;
      var fail = await onYes(h);
      if (!fail || !h.isOpen()) return;
      err.textContent = fail;
      err.hidden = false;
      yes.disabled = false;
      no.disabled = false;
      no.focus();
    });
    return h;
  }

  function rowOf(id) {
    for (var i = 0; i < R.rows.length; i++) if (R.rows[i].id === id) return R.rows[i];
    return null;
  }

  function askDelete(id) {
    var r = rowOf(id);
    if (!r || isActive(r) || R.busy[id]) return;
    var name = nameOf(r);
    var lines = [name, DELETE_ASK];
    if (isShared(r)) lines.push(DELETE_SHARED);
    confirmDialog(
      '연출컷 삭제',
      lines,
      '삭제',
      function (h) {
        return remove(id, name, h);
      },
      function () {
        // 창이 열린 사이 목록을 다시 그렸으면(5초 다시 읽기 · 지우는 중 표시) 셸이 초점을 돌려줄 곳이 없다 — 그 줄로
        var at = document.activeElement;
        if (at && at !== document.body) return;
        var to = inRow('data-del', id);
        if (!to || to.disabled) to = inRow('data-id', id);
        if (to) to.focus();
      }
    );
  }

  /** 지운다 — 못 지웠으면 까닭을 돌려준다 (창이 적는다). 창을 이미 닫았으면 알림 칸에 적는다 */
  async function remove(id, name, h) {
    var fail = '';
    R.busy[id] = true;
    render();
    try {
      var res = await fetch(API_BASE + '/api/generate/' + encodeURIComponent(id), {
        method: 'DELETE',
        headers: await authHeaders(),
      });
      var data = await res.json().catch(function () {
        return {};
      });
      if (!res.ok) fail = (data && data.error) || DELETE_FAIL;
    } catch {
      fail = DELETE_FAIL + '. 잠시 뒤 다시 눌러 주세요.';
    }
    delete R.busy[id];
    if (fail) {
      render(); // 줄은 그대로 — 「삭제」를 다시 누를 수 있게
      if (!h.isOpen()) notice(fail);
      return fail;
    }
    // 창을 먼저 닫는다 (초점이 그 줄로 돌아온다) — 그 뒤에 줄을 빼고 초점을 옮긴다
    await h.close();
    drop(id);
    notice(DELETE_DONE + ' — ' + name);
    return '';
  }

  /** 줄을 뺀다 — 초점은 그 자리에 온 줄(없으면 앞 줄, 다 지웠으면 「만들기」)로 */
  function drop(id) {
    var at = -1;
    R.rows.forEach(function (r, i) {
      if (r.id === id) at = i;
    });
    R.gone[id] = true;
    delete R.posts[id];
    if (at < 0) return;
    var had = document.activeElement;
    var mine =
      !had ||
      had === document.body ||
      had.getAttribute('data-del') === id ||
      had.getAttribute('data-id') === id;
    R.rows.splice(at, 1);
    render();
    if (!mine) return; // 그 사이 다른 곳을 보고 있다 — 초점을 옮기지 않는다
    var next = R.rows[Math.min(at, R.rows.length - 1)];
    var to = next ? inRow('data-id', next.id) : $('rdEmpty').querySelector('a');
    if (to) to.focus();
  }

  // ── 시작 ───────────────────────────────────────────────
  async function start(auth) {
    if (!auth || !auth.session || !auth.sb || !$('rdGrid')) return;
    R.sb = auth.sb;
    R.session = auth.session;
    $('rdGrid').addEventListener('click', function (e) {
      var b = e.target.closest('[data-del]');
      if (b && !b.disabled) askDelete(b.getAttribute('data-del'));
    });
    await load(false);
  }

  var api = {
    state: R,
    load: load,
    resultHref: resultHref,
    REFUND_NOTE: REFUND_NOTE,
    DELETE_ASK: DELETE_ASK,
  };
  window.SeganRenders = api;
  api.ready = (
    window.SeganShell && window.SeganShell.ready ? window.SeganShell.ready : Promise.resolve(null)
  ).then(start);
})();
