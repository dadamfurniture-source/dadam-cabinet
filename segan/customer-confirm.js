/* ============================================================
   segan/customer-confirm.js — 고객 앱 「내 프로젝트」에서 확인서 열기 · 승인 (segan/me.html)

   2026-12-07 대표님 5차 리허설 F17 「고객 앱에서 확인서를 열 수 있어야」 (워커 workflow-api src/my-confirmations.js).

   내 프로젝트 줄 — segan/me.js 가 줄마다 slotHtml(p) 를 붙인다.
     줄의 confirmations [{ id, title, sent_at, expires_at, status, decided_at }] (GET /me/projects) 마다 한 줄:
       설계 확인서 · 제목 · 상태(확인 기다림 · 승인함 · 기한 지남) · 「열기」
     「열기」 → POST /me/confirmations/:id { pin? } → { html, decision, company_name } — 줄 아래 칸에 확인서를 그린다
       401 = 접근 번호를 묻는다 (문자로 받은 번호) · 429 잠김 · 410 지난 확인서 · 그 밖은 서버 글
     아직 답하지 않았으면 성함 칸 + 「확인했습니다」 → POST /me/confirmations/:id/decide { decision: 'approved', signer_name, pin? }
     「수정 요청」은 없다 — 고칠 곳은 업체에 직접 (F13).
   못 읽으면 · 옛 서버면(줄에 confirmations 없음) 칸이 없다.
   ============================================================ */
/* global window, document, fetch, setTimeout */
(function () {
  'use strict';

  var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var NAME_MAX = 40;

  var TEXT = {
    label: '설계 확인서',
    open: '열기',
    close: '닫기',
    loading: '확인서를 여는 중…',
    status: { sent: '확인 기다림', approved: '승인함', change_requested: '고칠 곳 말씀함', expired: '기한 지남' },
    pinAsk: '업체가 문자로 보낸 접근 번호를 넣어 주세요.',
    pinBtn: '열기',
    pinWrong: '접근 번호가 맞지 않습니다.',
    locked: '여러 번 틀려 잠시 잠겼습니다. 30분 뒤 다시 열어 주세요.',
    gone: '지난 확인서입니다. 업체에 새 확인서를 받아 주세요.',
    signer: '성함',
    approve: '확인했습니다',
    byContact: '고칠 곳이 있으면 업체에 직접 말씀해 주세요 — 고친 확인서를 다시 보내 드립니다.',
    nameEmpty: '성함을 넣어 주세요.',
    approved: '확인이 끝났습니다. 업체가 이어서 연락드립니다.',
    decided: '이미 답한 확인서입니다.',
    generic: '처리하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  };

  var S = {
    sb: null,
    session: null,
    base: '',
    byProject: {}, // 프로젝트 id → 줄
    open: null, // { pid, id, pin, state: 'loading'|'pin'|'doc'|'error', html, decision, sender, msg, err, busy }
    bound: false,
  };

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
  /** → { ok, status, body } (끊기면 status 0) */
  async function call(path, body) {
    if (!S.base) return { ok: false, status: 0, body: {} };
    try {
      var res = await fetch(S.base + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (await token()) },
        body: JSON.stringify(body || {}),
        cache: 'no-store',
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
  function errText(r) {
    return (r && r.body && typeof r.body.message === 'string' && r.body.message) || TEXT.generic;
  }

  // ── 그리기 ─────────────────────────────────────────────
  function listOf(p) {
    var list = p && Array.isArray(p.confirmations) ? p.confirmations : [];
    return list.filter(function (c) {
      return c && typeof c === 'object' && UUID_RE.test(String(c.id || ''));
    });
  }

  function viewerHtml(o) {
    if (o.state === 'loading') return '<p class="cc-note" role="status">' + esc(TEXT.loading) + '</p>';
    if (o.state === 'error')
      return '<p class="cc-note cc-note--err" role="alert">' + esc(o.msg || TEXT.generic) + '</p>';
    if (o.state === 'pin')
      return (
        '<form class="cc-pin" data-cc-pin>' +
        '<label><span>' +
        esc(TEXT.pinAsk) +
        '</span><input type="text" inputmode="numeric" autocomplete="off" maxlength="12" name="pin" data-cc-pin-input /></label>' +
        '<button type="submit" class="v5-btn v5-btn--ghost">' +
        esc(TEXT.pinBtn) +
        '</button>' +
        (o.msg ? '<p class="cc-note cc-note--err" role="alert">' + esc(o.msg) + '</p>' : '') +
        '</form>'
      );
    // doc
    var answer = o.decision
      ? '<p class="cc-note" role="status">' + esc(o.decision === 'approved' ? TEXT.approved : TEXT.decided) + '</p>'
      : '<form class="cc-decide" data-cc-decide>' +
        '<p class="cc-note">' +
        esc(TEXT.byContact) +
        '</p>' +
        '<label><span>' +
        esc(TEXT.signer) +
        '</span><input type="text" autocomplete="name" maxlength="' +
        NAME_MAX +
        '" name="signer" data-cc-signer value="' +
        esc(o.signer || '') +
        '" /></label>' +
        '<button type="submit" class="v5-btn"' +
        (o.busy ? ' disabled' : '') +
        '>' +
        esc(TEXT.approve) +
        '</button>' +
        (o.msg ? '<p class="cc-note' + (o.err ? ' cc-note--err" role="alert"' : '" role="status"') + '>' + esc(o.msg) + '</p>' : '') +
        '</form>';
    return (
      (o.sender ? '<p class="cc-from">' + esc(o.sender) + '</p>' : '') +
      '<iframe class="cc-frame" data-cc-frame title="' +
      esc(TEXT.label) +
      '" sandbox="allow-same-origin"></iframe>' +
      answer
    );
  }

  /** 내 프로젝트 줄의 확인서 칸 — 확인서가 없으면 '' */
  function slotHtml(p) {
    var list = listOf(p);
    if (!p || !p.id || !list.length) return '';
    S.byProject[p.id] = p;
    var o = S.open && S.open.pid === p.id ? S.open : null;
    return (
      '<div class="cc-box" data-cconf="' +
      esc(p.id) +
      '">' +
      list
        .map(function (c) {
          var on = o && o.id === c.id;
          var status = TEXT.status[c.status] || '';
          return (
            '<div class="cc-row"><p class="ci-line"><span>' +
            esc(TEXT.label) +
            '</span> <b>' +
            esc(c.title || kstDay(c.sent_at)) +
            '</b>' +
            (status ? ' <small class="me-badge">' + esc(status) + '</small>' : '') +
            '</p><button type="button" class="v5-btn v5-btn--ghost" data-cc-open="' +
            esc(c.id) +
            '" data-for="' +
            esc(p.id) +
            '" aria-expanded="' +
            (on ? 'true' : 'false') +
            '">' +
            esc(on ? TEXT.close : TEXT.open) +
            '</button>' +
            (on ? '<div class="cc-view" data-cc-view>' + viewerHtml(o) + '</div>' : '') +
            '</div>'
          );
        })
        .join('') +
      '</div>'
    );
  }

  /** 확인서 본문을 칸 너비에 맞춘다 — 본문은 A4 폭이라 폰에서 줄여 보인다 */
  function fit(frame) {
    try {
      var doc = frame.contentDocument;
      if (!doc || !doc.documentElement) return;
      var box = frame.parentNode ? frame.parentNode.clientWidth : 0;
      var w = doc.documentElement.scrollWidth;
      var k = box && w > box ? box / w : 1;
      if (k < 1) {
        doc.documentElement.style.zoom = String(k);
      }
      frame.style.height = Math.ceil(doc.documentElement.scrollHeight * k) + 24 + 'px';
    } catch {
      frame.style.height = '120vh';
    }
  }

  function repaint(pid) {
    var el = document.querySelector('[data-cconf="' + pid + '"]');
    var p = S.byProject[pid];
    if (!el || !p) return;
    var tmp = document.createElement('div');
    tmp.innerHTML = slotHtml(p);
    var next = tmp.firstChild;
    if (!next) {
      el.remove();
      return;
    }
    el.replaceWith(next);
    var o = S.open;
    var frame = o && o.pid === pid && o.state === 'doc' ? next.querySelector('[data-cc-frame]') : null;
    if (frame) {
      frame.addEventListener('load', function () {
        fit(frame);
      });
      frame.srcdoc = o.html || '';
    }
  }

  // ── 동작 ───────────────────────────────────────────────
  async function load(o) {
    o.state = 'loading';
    repaint(o.pid);
    var r = await call('/me/confirmations/' + o.id, o.pin ? { pin: o.pin } : {});
    if (S.open !== o) return; // 그 사이 닫거나 다른 것을 열었다
    if (r.ok && r.body.data && typeof r.body.data.html === 'string') {
      var d = r.body.data;
      o.state = 'doc';
      o.html = d.html;
      o.decision = d.decision || null;
      o.sender = typeof d.company_name === 'string' ? d.company_name.trim() : '';
      o.msg = '';
    } else if (r.status === 401) {
      o.msg = o.pin ? errText(r) || TEXT.pinWrong : '';
      o.state = 'pin';
    } else if (r.status === 429) {
      o.state = 'error';
      o.msg = TEXT.locked;
    } else if (r.status === 410) {
      o.state = 'error';
      o.msg = TEXT.gone;
    } else {
      o.state = 'error';
      o.msg = errText(r);
    }
    repaint(o.pid);
  }

  async function approve(o, name) {
    if (o.busy) return;
    o.signer = name;
    if (!name) {
      o.msg = TEXT.nameEmpty;
      o.err = true;
      repaint(o.pid);
      return;
    }
    o.busy = true;
    o.msg = '';
    repaint(o.pid);
    var body = { decision: 'approved', signer_name: name.slice(0, NAME_MAX) };
    if (o.pin) body.pin = o.pin;
    var r = await call('/me/confirmations/' + o.id + '/decide', body);
    o.busy = false;
    if (r.ok) {
      o.decision = 'approved';
      var p = S.byProject[o.pid];
      (listOf(p) || []).forEach(function (c) {
        if (c.id === o.id) {
          c.status = 'approved';
          c.decided_at = (r.body.data && r.body.data.decided_at) || null;
        }
      });
    } else {
      o.msg = errText(r);
      o.err = true;
    }
    repaint(o.pid);
  }

  function onClick(e) {
    var b = e.target && e.target.closest ? e.target.closest('[data-cc-open]') : null;
    if (!b) return;
    var pid = b.getAttribute('data-for') || '';
    var id = b.getAttribute('data-cc-open') || '';
    if (!S.byProject[pid] || !UUID_RE.test(id)) return;
    var was = S.open;
    if (was && was.id === id) {
      S.open = null;
      repaint(pid);
      return;
    }
    S.open = { pid: pid, id: id, pin: '', state: 'loading', html: '', decision: null, sender: '', msg: '', err: false, busy: false };
    if (was && was.pid !== pid) repaint(was.pid);
    load(S.open);
  }

  function onSubmit(e) {
    var o = S.open;
    var f = e.target;
    if (!o || !f || !f.closest || !f.closest('[data-cconf="' + o.pid + '"]')) return;
    if (f.hasAttribute('data-cc-pin')) {
      e.preventDefault();
      var input = f.querySelector('[data-cc-pin-input]');
      o.pin = input ? String(input.value || '').trim() : '';
      if (o.pin) load(o);
    } else if (f.hasAttribute('data-cc-decide')) {
      e.preventDefault();
      var s = f.querySelector('[data-cc-signer]');
      approve(o, s ? String(s.value || '').trim() : '');
    }
  }

  function bind() {
    if (S.bound) return;
    var list = document.getElementById('meProjects');
    if (!list) return;
    S.bound = true;
    list.addEventListener('click', onClick);
    list.addEventListener('submit', onSubmit);
  }

  function init(sb, session) {
    var cfg = window.DADAM_CONFIG || {};
    S.base = (cfg.workflowApi && cfg.workflowApi.url) || '';
    S.sb = sb || null;
    S.session = session || null;
    if (S.session) bind();
  }

  function boot() {
    var tries = 0;
    (function go() {
      var Shell = window.SeganShell;
      if (Shell && Shell.ready && typeof Shell.ready.then === 'function') {
        Shell.ready.then(
          function (auth) {
            init(auth && auth.sb, auth && auth.session);
          },
          function () {
            init(null, null);
          }
        );
        return;
      }
      if (tries++ < 100) setTimeout(go, 20);
    })();
  }

  window.SeganConfirm = { slotHtml: slotHtml, TEXT: TEXT, state: S, init: init };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
