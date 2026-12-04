/* ============================================================
   segan/trash.js — 「프로젝트 관리 › 휴지통」 (segan/me.html #trashList)

   2026-12-03 대표님 — 프로젝트 · 설계를 지울 수 있게. 지운 것은 30일 동안 휴지통에 있다가(되살리기) 그 뒤 지워진다.
   수주(취소된 것도) · 제작 의뢰가 있는 프로젝트는 사유를 적어야 지울 수 있고, 30일 뒤에는 영영 감춰지지만
   수주 · 수금 기록은 남는다. 프로젝트를 지우면 그 플래너 설계도 같이 오고, 프로젝트를 되살리면 같이 돌아간다.
   지우기는 프로젝트 한 건 화면의 「관리」 칸 「지우기」(segan/partner-projects.js) · 플래너의 「버리기」가 한다 — 여기는 보기 · 되살리기만.

   누가 보나  프로젝트 목록을 보는 사람과 같다 — 다담 공장 구성원 · Manager · Expert · Agent 협력업체 구성원
             (segan/partner-projects.js canSee 와 같은 판정). 서버가 403 이면 칸째 감춘다.
             segan/me.js 가 업체 칸(segan/partner.js)을 읽은 뒤 SeganTrash.load(sb, session, partnerMe) 를 부른다.
             이 칸을 그렸을 때 업체 칸(#partner)을 연다.
   서버      workflow-api (본인 토큰 · 응답은 { success, data } · 오류는 { success:false, message, code })
               GET  /company/trash   { ready, role, items: [{ kind: 'project' | 'design', id, title, item?, trashed_at,
                                       purge_after, days_left, by: { name } | null, reason, designs?, with_project?: { id, title } | null,
                                       keeps_records, can_restore }] } — ready false = DB 적용 전 (「준비 중」 한 줄)
               POST /company/trash/projects/:id/restore → { project_id, restored, designs } (대표 · 실장 — 409 expired)
               POST /company/trash/designs/:id/restore  → { id, restored } (409 with_project = 프로젝트를 되살려야 · 409 expired)
   화면      지운 차례(새 것부터) 줄 — 종류(프로젝트 · 설계 · 품목) · 이름 · 「N일 뒤 지워짐」 · 지운 사람 · 날 · 사유 ·
             프로젝트와 같이 온 설계 수 · 수주 · 수금 기록이 남는다는 말 · 프로젝트와 같이 지운 설계의 안내 ·
             「되살리기」(서버가 can_restore 로 준 것만). 되살리면 목록을 다시 읽고, 프로젝트면 프로젝트 목록도 다시 읽는다.
   못 읽으면  칸째 감춘다 (오류 · 끊김 · 모양이 틀림). 되살리기가 안 되면 서버 글을 그 줄에 적는다.
   정보      이름 · 사유는 화면에만 그린다 — 주소 · 기기 저장 · 알림에 싣지 않는다.
   ============================================================ */
/* global window, document, fetch */
(function () {
  'use strict';

  var MEMBER_ROLES = ['owner', 'manager', 'staff'];
  var PLANS = ['manager', 'expert', 'agent']; // 프로젝트를 가지는 협력업체 — segan/partner-projects.js PLANS 와 같다
  var KIND_NAME = { project: '프로젝트', design: '설계' };
  // 플래너 품목 이름 — workflow-api pipeline-items.js PLANNER_ITEM_LABEL 과 같다 (shoe 는 옛 이름)
  var ITEM_NAME = {
    sink: '싱크대',
    island: '아일랜드',
    shoerack: '신발장',
    shoe: '신발장',
    vanity: '화장대',
    storage: '수납장',
    wardrobe: '붙박이장',
    fridge: '냉장고장',
    fridge_reform: '냉장고장(리폼)',
  };
  var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  var TEXT = {
    title: '휴지통',
    soon: '휴지통은 준비 중입니다.',
    empty: '휴지통이 비어 있습니다. 지운 프로젝트 · 설계는 30일 동안 여기 있다가 지워집니다.',
    today: '오늘 지워짐',
    daysLeft: '일 뒤 지워짐',
    trashed: ' 지움',
    reason: '사유 ',
    designs: '설계 ',
    designsWith: '개 같이',
    keeps: '30일 뒤에도 수주 · 수금 기록은 남습니다',
    withProject: '와 같이 지움 — 프로젝트를 되살리면 같이 돌아옵니다',
    restore: '되살리기',
    restored: '되살렸습니다.',
    restoredProject: '프로젝트를 되살렸습니다.',
    generic: '처리하지 못했습니다. 잠시 뒤 다시 해 주세요.',
  };

  var J = {
    base: '',
    sb: null,
    session: null,
    me: null,
    ready: true, // 서버가 휴지통을 쓸 수 있나 (ready false = DB 적용 전)
    items: null, // 목록 | null(못 읽음)
    msg: '',
    errFor: '', // 되살리기를 못 한 줄 ('kind:id')
    err: '',
    busy: false,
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

  /** 휴지통을 보나 — 프로젝트 목록을 보는 사람 (다담 공장 구성원 · Manager · Expert · Agent 구성원) */
  function canSee(me) {
    if (!me || typeof me !== 'object' || Array.isArray(me)) return false;
    if (me.hq_member === true) return true;
    var c = me.company;
    return !!(
      c &&
      typeof c === 'object' &&
      PLANS.indexOf(c.plan) >= 0 &&
      MEMBER_ROLES.indexOf(c.role) >= 0
    );
  }

  // ── 글자 (순수 — 시험이 직접 부른다) ─────────────────
  /** 줄의 열쇠 — 'project:id' · 'design:id' */
  function keyOf(x) {
    return x.kind + ':' + x.id;
  }
  /** 종류 — 「프로젝트」 · 「설계 · 싱크대」 (품목을 모르면 「설계」) */
  function kindText(x) {
    var base = KIND_NAME[x.kind] || '';
    var item = x.kind === 'design' ? ITEM_NAME[str(x.item)] || '' : '';
    return item ? base + ' · ' + item : base;
  }
  /** 남은 날 — 0 = 「오늘 지워짐」, n = 「n일 뒤 지워짐」 (모르면 빈 글자) */
  function daysText(n) {
    if (typeof n !== 'number' || !isFinite(n)) return '';
    var d = Math.max(0, Math.floor(n));
    return d === 0 ? TEXT.today : d + TEXT.daysLeft;
  }
  /** 지운 날 (한국 날짜) — 「2026.12.03」 */
  function dayText(iso) {
    var t = Date.parse(iso);
    if (typeof iso !== 'string' || isNaN(t)) return '';
    return new Date(t + 9 * 3600000).toISOString().slice(0, 10).replace(/-/g, '.');
  }
  /** 지운 사람 · 날 — 「김실장 · 2026.12.03 지움」 */
  function byText(x) {
    var name = str(obj(x.by).name);
    var day = dayText(x.trashed_at);
    if (!name && !day) return '';
    return [name, day].filter(Boolean).join(' · ') + TEXT.trashed;
  }
  /** 줄 아래 글들 (차례대로) */
  function notesOf(x) {
    var out = [];
    var reason = str(x.reason).trim();
    if (reason) out.push(TEXT.reason + '「' + reason + '」');
    if (x.kind === 'project' && typeof x.designs === 'number' && x.designs > 0)
      out.push(TEXT.designs + x.designs + TEXT.designsWith);
    if (x.kind === 'project' && x.keeps_records === true) out.push(TEXT.keeps);
    var wp = x.kind === 'design' ? obj(x.with_project) : {};
    if (wp.id)
      out.push('프로젝트 「' + (str(wp.title) || KIND_NAME.project) + '」' + TEXT.withProject);
    return out;
  }
  /** GET /company/trash 본문 → { ready, items } | null — 모르는 종류 · 번호가 이상한 줄은 버리고 새 것부터 */
  function listOf(body) {
    var d = body && body.success === true ? body.data : null;
    if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
    if (d.ready === false) return { ready: false, items: [] };
    if (!Array.isArray(d.items)) return null;
    var items = d.items.filter(function (x) {
      return x && typeof x === 'object' && own(KIND_NAME, x.kind) && UUID_RE.test(str(x.id));
    });
    items.sort(function (a, b) {
      var ta = Date.parse(a.trashed_at) || 0;
      var tb = Date.parse(b.trashed_at) || 0;
      return tb - ta;
    });
    return { ready: true, items: items };
  }
  function own(o, k) {
    return Object.prototype.hasOwnProperty.call(o, k);
  }

  // ── 서버 ────────────────────────────────────────────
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
  async function call(method, path) {
    if (!J.base) return { ok: false, status: 0, body: {} };
    var res;
    try {
      res = await fetch(J.base + path, {
        method: method,
        headers: { Authorization: 'Bearer ' + (await token()) },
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
  /** 목록을 읽는다 → 읽었나 */
  async function fetchList() {
    var r = await call('GET', '/company/trash');
    var got = r.ok ? listOf(r.body) : null;
    if (!got) return false;
    J.ready = got.ready;
    J.items = got.items;
    return true;
  }

  // ── 그리기 ──────────────────────────────────────────
  function rowHtml(x) {
    var key = keyOf(x);
    var left = daysText(x.days_left);
    var by = byText(x);
    var notes = notesOf(x);
    return (
      '<li class="me-cs-item tr-item" data-trash="' +
      esc(key) +
      '"><div class="tr-head"><span class="me-c-main"><small data-tr="kind">' +
      esc(kindText(x)) +
      '</small><b>' +
      esc(str(x.title) || KIND_NAME[x.kind]) +
      '</b>' +
      (by ? '<small data-tr="by">' + esc(by) + '</small>' : '') +
      '</span>' +
      (left ? '<span class="tr-left" data-tr="left">' + esc(left) + '</span>' : '') +
      '</div>' +
      notes
        .map(function (t) {
          return '<p class="tr-note">' + esc(t) + '</p>';
        })
        .join('') +
      (J.errFor === key && J.err ? '<p class="mk-error" role="alert">' + esc(J.err) + '</p>' : '') +
      (x.can_restore === true
        ? '<div class="rd-acts"><button type="button" class="mk-btn" data-act="restore" data-kind="' +
          esc(x.kind) +
          '" data-id="' +
          esc(x.id) +
          '"' +
          (J.busy ? ' disabled' : '') +
          '>' +
          esc(TEXT.restore) +
          '</button></div>'
        : '') +
      '</li>'
    );
  }
  /** 다담 공장 구성원은 업체 내용이 없다 — 이 칸을 그렸으면 업체 칸을 연다 */
  function showSection() {
    var section = $('partner');
    var box = $('trashList');
    if (section && box && !box.hidden) section.hidden = false;
  }
  function render() {
    var box = $('trashList');
    if (!box) return;
    var body;
    if (!J.ready) body = '<p class="mk-note" data-tr="soon">' + esc(TEXT.soon) + '</p>';
    else if (!J.items.length) body = '<p class="me-empty">' + esc(TEXT.empty) + '</p>';
    else body = '<ul class="me-cs-list tr-list">' + J.items.map(rowHtml).join('') + '</ul>';
    box.innerHTML =
      '<h3 class="me-pt-sub" id="trashListTitle">' +
      esc(TEXT.title) +
      '</h3>' +
      (J.msg ? '<p class="me-pt-msg" data-tr="msg" role="status">' + esc(J.msg) + '</p>' : '') +
      body;
    if (J.busy) box.setAttribute('aria-busy', 'true');
    else box.removeAttribute('aria-busy');
    box.hidden = false;
    showSection();
  }

  // ── 누른 일 ─────────────────────────────────────────
  /** 되살리기 — 프로젝트면 프로젝트 목록도 다시 읽는다 (그 설계도 같이 돌아온다) */
  async function restore(kind, id) {
    if (J.busy || !own(KIND_NAME, kind) || !UUID_RE.test(String(id || ''))) return;
    var key = kind + ':' + id;
    J.busy = true;
    J.msg = '';
    J.errFor = '';
    J.err = '';
    render();
    var r = await call(
      'POST',
      '/company/trash/' + (kind === 'project' ? 'projects' : 'designs') + '/' + id + '/restore'
    );
    if (!r.ok) {
      J.busy = false;
      J.errFor = key;
      J.err = errText(r);
      render();
      return;
    }
    await fetchList();
    J.busy = false;
    J.msg = kind === 'project' ? TEXT.restoredProject : TEXT.restored;
    render();
    if (kind === 'project') {
      var PP = window.SeganPartnerProjects;
      if (PP && typeof PP.reload === 'function') PP.reload();
    }
  }

  function onClick(e) {
    var el = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
    if (!el || el.disabled || J.busy) return;
    if (el.getAttribute('data-act') === 'restore')
      restore(el.getAttribute('data-kind') || '', el.getAttribute('data-id') || '');
  }

  /**
   * 업체 칸을 읽은 뒤 부른다 (segan/me.js). 프로젝트 목록을 보는 사람만 — 못 읽으면 칸째 감춘다.
   * 읽기만 한다 — 여는 것만으로는 아무것도 바꾸지 않는다
   */
  async function load(sb, session, me) {
    var box = $('trashList');
    if (!box) return;
    var hide = function () {
      box.hidden = true;
      box.innerHTML = '';
    };
    hide();
    var cfg = window.DADAM_CONFIG || {};
    J.base = (cfg.workflowApi && cfg.workflowApi.url) || '';
    J.sb = sb;
    J.session = session;
    J.me = me;
    J.ready = true;
    J.items = null;
    J.msg = '';
    J.errFor = '';
    J.err = '';
    J.busy = false;
    if (!J.base || !session || !canSee(me)) return;
    try {
      if (!(await fetchList())) return;
      if (!box.getAttribute('data-bound')) {
        box.setAttribute('data-bound', '1');
        box.addEventListener('click', onClick);
      }
      render();
    } catch {
      hide();
    }
  }

  /**
   * 감추지 않고 다시 읽는다 — 프로젝트를 휴지통으로 옮긴 뒤 (segan/partner-projects.js).
   * 처음 읽기 전 · 못 읽으면 지금 것을 둔다 (false)
   */
  async function reload() {
    if (!J.items || !J.base || !J.session || J.busy) return false;
    if (!(await fetchList())) return false;
    J.msg = '';
    J.errFor = '';
    J.err = '';
    render();
    return true;
  }

  window.SeganTrash = {
    KIND_NAME: KIND_NAME,
    ITEM_NAME: ITEM_NAME,
    TEXT: TEXT,
    canSee: canSee,
    kindText: kindText,
    daysText: daysText,
    byText: byText,
    notesOf: notesOf,
    listOf: listOf,
    state: J,
    load: load,
    reload: reload,
  };
})();
