/* ============================================================
   segan/house-map.js — 연출컷 탭 공간 맵 (2026-12-08 대표님 「이대로 진행」 · 안 B)

   대표님 메모: 「중앙에 하나를 먼저 놔두고 그 안에서 현장사진과, 참고사진을 고르고 변환 되도록 ·
   변방의 공간은 클릭하면 중앙으로 움직이도록 · 아이폰 느낌의 동적 기능」
   미리보기(시제품 · 영상) https://claude.ai/artifact/Lrw8tAZequozM1gDfDiTXe → 「이대로 진행」.

   이 파일은 make.js(연출컷 흐름)를 그대로 두고 그 위에 맵을 얹는다:
     · 맵 — 가운데 큰 원 = 지금 공간, 바깥 꼭지점 = 다른 공간. 누르면 그 공간이 가운데로(위치 · 크기 스프링,
       지금 화면 값에서 출발). 손가락으로 돌리면 손 뗀 속도만큼 더 돌다 칸에 맞춰 멈춘다(SeganMotion.project).
     · 가운데 칸 — make.js 의 사진 · 품목 · 참고 사진 칸을 한 칸에 펼치고, 「○○ 변환」 = 지금 「연출컷 생성」.
       결과는 원 안에, 아래는 지금 결과 화면(견적 · 상담 신청 · 공유 · 관리) 그대로.
       「1 · 2 · 3안」 자리 = 지금 결과(기본안 + 추천안) 그대로 (2026-12-08 답 — 관문 통과 뒤 색 바꾼 안으로)
     · 공간마다 사진 · 고른 값은 이 탭에 담아 두고(sessionStorage), 끝난 공간은 대표 그림이 꼭지점에 붙는다.
   여는 범위 MAP_OPEN (2026-12-08 답 「본사 계정 먼저」 → 2026-12-09 대표님 「연출컷 변경 UI 모두 공개」 'all'): 'hq' = 본사 관리자만 · 'all' = 모두.
   열리지 않으면 아무것도 하지 않는다 — 지금 네 화면 그대로.
   움직임은 segan/motion.js 한 벌 (CLAUDE.md 「SEGAN 앱 모션 규칙」) — 동작 줄이기면 스프링이 바로 끝난다.
   ============================================================ */
/* global window, document, setTimeout, clearTimeout, URLSearchParams */
(function () {
  'use strict';

  var MAP_OPEN = 'all';
  var DRAFTS_KEY = 'segan.house.drafts.v1'; // 공간마다 사진 · 고른 값 (이 탭)
  var CLEAR_CHAT = { prompt: '', chat: [], brief: '', briefDoor: '', briefStyle: '', noteKey: '' };
  var TAP_SLOP = 9; // 이만큼 움직이면 누르기가 아니라 돌리기
  var CALM = { damping: 1, response: 0.35 }; // 손으로 던지지 않은 움직임 — 튀지 않는다 (CLAUDE.md 모션 규칙)

  var D = null; // SeganHouseData
  var M = null; // SeganMotion
  var mk = null; // SeganMake
  var S = null; // SeganMake.state
  var store = null;
  var N = {}; // 공간 id → 꼭지점 { el, disc, label, src, ox, oy, rs, x, y, r }
  var ring = []; // 바깥 공간 id (꼭지점 차례)
  var center = null;
  var theta = null; // 맵 돌림 (라디안)
  var drafts = {};
  var thumbs = {}; // 끝난 공간의 대표 그림 주소
  var geo = { w: 340, h: 340, cx: 0, cy: 0, rn: 0, qx: 0, qy: 0, hx: 0, hy: 0, rr: 0 };
  var big = null; // 결과가 가운데에 있을 때 1 — 가운데 사진이 커진다
  var STAGE_MAX = 720; // 맵 칸 높이 한도 (PC) — 화면 높이에서 위 막대 · 아래 줄 몫을 뺀 것과 둘 중 작은 것
  var GAP = 10; // 가운데 원과 바깥 원 사이
  var LABEL = 22; // 위 · 아래 공간 이름 줄 몫
  var more = false; // 「다른 품목」 펼침
  var lastPick = '';
  var lastPhase = '';
  var stepQueued = false;
  var noteTimer = 0;

  function $(id) {
    return document.getElementById(id);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function photoUrl(p) {
    return p && p.base64 ? 'data:' + (p.mime || 'image/jpeg') + ';base64,' + p.base64 : '';
  }

  function note(text) {
    var n = $('smNote');
    if (!n) return;
    n.textContent = text;
    n.hidden = !text;
    clearTimeout(noteTimer);
    if (text)
      noteTimer = setTimeout(function () {
        n.hidden = true;
      }, 4000);
  }

  // ── 열지 말지 ─────────────────────────────────────────
  async function allowed() {
    if (MAP_OPEN === 'all') return true;
    if (!S.sb || !S.session) return false;
    var A = window.AdminAccess;
    if (!A || typeof A.isAdmin !== 'function') return false;
    try {
      return !!(await A.isAdmin(S.sb));
    } catch {
      return false;
    }
  }

  // ── 공간마다 담기 (이 탭) ──────────────────────────────
  function readDrafts() {
    try {
      var d = JSON.parse(window.sessionStorage.getItem(DRAFTS_KEY) || 'null');
      drafts = d && typeof d === 'object' && !Array.isArray(d) ? d : {};
    } catch {
      drafts = {};
    }
  }

  function writeDrafts() {
    try {
      window.sessionStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
    } catch {
      // 사진이 커서 못 담으면 사진만 빼고 (이 화면에는 남는다)
      var lite = {};
      Object.keys(drafts).forEach(function (k) {
        lite[k] = Object.assign({}, drafts[k], { photo: null });
      });
      try {
        window.sessionStorage.setItem(DRAFTS_KEY, JSON.stringify(lite));
      } catch {
        /* 저장소가 막힌 기기 */
      }
    }
  }

  /**
   * 지금 공간을 담는다 — 사진 · 참고 사진 · 고른 값, 그리고 보고 있던 결과(gen · sel).
   * view = 'result' 면 돌아왔을 때 그 결과를 다시 연다 (2026-12-08 대표님 「싱크대 → 큰방으로 돌아오니 연출컷이 없어짐」:
   * 예전에는 사진이 담겨 있으면 결과 대신 사진 단계를 열었다)
   */
  function stash() {
    if (!center) return;
    var showing = S.step === 'result' && !!S.genId && S.phase !== 'failed';
    drafts[center] = {
      photo: S.photo || null,
      refs: (S.refs || []).slice(0, 5),
      choices: Object.assign({}, S.choices),
      view: showing ? 'result' : 'edit',
      gen: showing ? S.genId : null,
      sel: showing ? S.sel || 0 : 0,
    };
    writeDrafts();
  }

  /** 이 공간에서 다시 열 결과 — 담아 둔 것이 있으면 그것대로(결과를 보던 중이었으면 그 결과), 없으면 공간의 대표 그림 */
  function resultOf(room) {
    var d = drafts[room.id];
    if (!d && S.photo) return null; // 담은 것 없이 새 사진을 넣어 둔 공간 — 만들던 것 그대로
    if (d && d.view === 'edit') return null;
    if (d && d.view === 'result' && typeof d.gen === 'string' && d.gen)
      return { gen: d.gen, sel: Number(d.sel) || 0 };
    return room.pick ? { gen: room.pick, sel: room.pickIndex || 0 } : null;
  }

  /** 결과를 가운데에 연다 — 그사이 다른 공간으로 옮겼으면 아무것도 하지 않는다 */
  async function showResult(id, hit) {
    await mk.openGeneration(hit.gen);
    if (center !== id) return;
    S.sel = Math.min(hit.sel, Math.max(0, S.results.length - 1));
    lastPick = id + '|' + S.genId + '|' + S.sel;
    mk.render();
  }

  function categories(room) {
    var sp = room && D.SPACES[room.kind];
    return sp ? sp.categories : [];
  }

  /** 공간에 맞는 품목 — 고른 품목이 이 공간 후보가 아니면 첫 후보로 */
  function fitKind(room) {
    var cats = categories(room);
    if (cats.length && cats.indexOf(S.choices.kind) < 0) {
      S.choices.kind = cats[0];
      mk.saveDraft();
    }
  }

  // ── 맵 그리기 ─────────────────────────────────────────
  /*
     크기 (2026-12-08 대표님 「가운데 다시 둥글게 · 사진이 최대한 많이 나오게」 — 네모(#2005)를 원으로 되돌리고 원을 가장 크게):
     · 맵 칸은 폰에서 본문 여백까지 써서 화면 폭 가득(make.css).
     · 칸 높이 = 폭 + 위 · 아래 이름 줄 몫 — 그래야 바깥 원이 위 · 아래 · 옆 어디에 와도 가운데에서 같은 거리라 가운데 원을
       그만큼 키울 수 있다(폰). PC 는 STAGE_MAX · 화면 높이 안, 바깥 원은 가로로 긴 타원 길을 돈다.
     · 가운데 원 반지름 = 바깥 길까지 가장 짧은 거리 − 바깥 원 − 틈. 사진은 원을 가득 채운다(가장자리만 잘림),
       원을 누르면 크게 보기에서 사진 전체.
     결과가 나오면 바깥 원이 작아지고 가운데 원이 커진다(big 0 → 1, 스프링).
     공간마다 rs = 가운데다움 0(바깥) ~ 1(가운데) — 크기는 그때그때 geo 로 셈
  */
  function measure() {
    var stage = $('smStage');
    var w = stage.clientWidth || 340;
    var vh = window.innerHeight || 800;
    var h = Math.min(w + 2 * (LABEL - 4), STAGE_MAX, Math.max(320, vh - 160));
    stage.style.height = h + 'px';
    geo.w = w;
    geo.h = h;
  }

  /** 바깥 길(타원 — 폰은 원) 위의 점 (각 a) — 가운데에서 본 x · y 몫 */
  function onPath(a) {
    return { x: geo.qx * Math.cos(a), y: geo.qy * Math.sin(a) };
  }

  function dims() {
    var m = Math.min(geo.w, geo.h);
    var b = big ? Math.max(0, Math.min(1, big.x)) : 0;
    var rn = m * (0.075 - 0.022 * b);
    geo.cx = geo.w / 2;
    geo.cy = geo.h / 2;
    geo.rn = rn;
    geo.qx = geo.w / 2 - rn - 4; // 옆 — 이름은 원 아래 · 위라 조금만
    geo.qy = geo.h / 2 - rn - LABEL; // 위 · 아래 — 이름 줄 몫
    geo.rr = (geo.qx + geo.qy) / 2; // 손으로 돌릴 때 속도 → 각도 셈에 쓰는 반지름
    // 가운데 원 — 바깥 길에서 가장 가까운 곳(짧은 쪽 반지름)에 바깥 원이 와도 닿지 않게
    var R = Math.max(rn, Math.min(geo.qx, geo.qy) - rn - GAP);
    geo.hx = R;
    geo.hy = R;
  }

  function layout(first) {
    measure();
    store.rooms.forEach(function (r) {
      var n = N[r.id];
      if (!n) return;
      var t = r.id === center ? 1 : 0;
      if (first) n.rs.set(t);
      else n.rs.to(t);
    });
    draw();
  }

  function slot(id) {
    if (id === center || ring.indexOf(id) < 0) return { x: geo.cx, y: geo.cy };
    var i = ring.indexOf(id);
    var a = theta.x + (i * 2 * Math.PI) / Math.max(1, ring.length) - Math.PI / 2;
    var p = onPath(a);
    return { x: geo.cx + p.x, y: geo.cy + p.y };
  }

  function draw() {
    if (!store) return;
    dims();
    var pts = [];
    var c = null;
    store.rooms.forEach(function (room) {
      var n = N[room.id];
      if (!n) return;
      var s = slot(room.id);
      var x = s.x + n.ox.x;
      var y = s.y + n.oy.x;
      var k = Math.max(0, Math.min(1.2, n.rs.x));
      var wx = Math.max(0, geo.rn + (geo.hx - geo.rn) * k);
      var wy = Math.max(0, geo.rn + (geo.hy - geo.rn) * k);
      var rad = Math.min(wx, wy); // 모두 원
      n.x = x;
      n.y = y;
      n.wx = wx;
      n.wy = wy;
      n.rad = rad;
      n.el.style.width = 2 * wx + 'px';
      n.el.style.height = 2 * wy + 'px';
      n.disc.style.borderRadius = rad.toFixed(1) + 'px';
      n.el.style.transform =
        'translate3d(' + (x - wx).toFixed(1) + 'px,' + (y - wy).toFixed(1) + 'px,0)';
      n.el.style.zIndex = k > 0.5 ? '3' : '2';
      // 위쪽 공간 이름은 원 위로 — 가운데와 겹치지 않게
      n.el.classList.toggle('is-up', room.id !== center && y < geo.cy - 1);
      if (room.id === center) c = n;
      else pts.push([x, y, Math.atan2(y - geo.cy, x - geo.cx)]);
    });
    pts.sort(function (a, b) {
      return a[2] - b[2];
    });
    $('smPoly').setAttribute(
      'points',
      pts
        .map(function (p) {
          return p[0].toFixed(1) + ',' + p[1].toFixed(1);
        })
        .join(' ')
    );
    $('smSpokes').innerHTML = c
      ? pts
          .map(function (p) {
            return (
              '<line x1="' +
              c.x.toFixed(1) +
              '" y1="' +
              c.y.toFixed(1) +
              '" x2="' +
              p[0].toFixed(1) +
              '" y2="' +
              p[1].toFixed(1) +
              '"/>'
            );
          })
          .join('')
      : '';
    if (c) {
      // 도는 선 — 가운데 원 둘레 (원 + 8px)
      var o = $('smOrbit');
      var ex = c.wx + 8;
      var ey = c.wy + 8;
      o.style.width = 2 * ex + 'px';
      o.style.height = 2 * ey + 'px';
      o.style.borderRadius = (c.rad + 8).toFixed(1) + 'px';
      o.style.transform =
        'translate3d(' + (c.x - ex).toFixed(1) + 'px,' + (c.y - ey).toFixed(1) + 'px,0)';
      // 원 위 이름 · 카메라 · 앨범 — 가운데 원과 같은 자리 · 크기
      var t = $('smCtl');
      t.style.width = 2 * c.wx + 'px';
      t.style.height = 2 * c.wy + 'px';
      t.style.transform =
        'translate3d(' + (c.x - c.wx).toFixed(1) + 'px,' + (c.y - c.wy).toFixed(1) + 'px,0)';
    }
  }

  /** 만드는 중 — 가운데 둘레를 연한 선이 계속 돈다(CSS 회전), 안은 사진이 흐려지고 「그리는 중 · n%」 */
  function paintBusy() {
    var on = S.phase === 'loading' && S.step === 'result';
    $('smOrbit').classList.toggle('is-on', on);
    store.rooms.forEach(function (r) {
      var n = N[r.id];
      if (!n) return;
      var busy = on && r.id === center;
      n.el.classList.toggle('is-busy', busy);
      if (busy) n.live.textContent = (Number(S.progress) || 0) + '%';
    });
  }

  function setDisc(id, src, label) {
    var n = N[id];
    if (!n) return;
    var key = src || '§' + label;
    if (n.src === key) return;
    n.src = key;
    if (src) {
      n.disc.innerHTML = '<img alt="" decoding="async" />';
      n.disc.firstChild.src = src;
    } else {
      n.disc.innerHTML = '<span class="sm-empty"></span>';
      n.disc.firstChild.textContent = label;
    }
  }

  /** 결과가 처음 나올 때 — 흐릿한 데서 또렷하게 (상태를 알리는 움직임 하나) */
  function materialize(id) {
    var img = N[id] && N[id].disc.querySelector('img');
    if (!img || !img.animate || M.reduced()) return;
    img.animate(
      [
        { opacity: 0.2, transform: 'scale(1.04)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 600, easing: M.UI ? M.UI.easing : 'ease-out' }
    );
  }

  function addNode(room) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'sm-node';
    b.setAttribute('data-room', room.id);
    b.innerHTML =
      '<span class="sm-disc"></span><span class="sm-live" aria-hidden="true"><span>그리는 중</span><b></b></span>' +
      '<span class="sm-dot" aria-hidden="true"></span><span class="sm-label"></span>';
    $('smStage').appendChild(b);
    var n = {
      el: b,
      disc: b.querySelector('.sm-disc'),
      label: b.querySelector('.sm-label'),
      live: b.querySelector('.sm-live b'),
      src: null,
      x: 0,
      y: 0,
      wx: 0,
      wy: 0,
      rad: 0,
    };
    n.ox = M.spring(draw, { value: 0 });
    n.oy = M.spring(draw, { value: 0 });
    n.rs = M.spring(draw, { value: 0, eps: 0.002 });
    N[room.id] = n;
    return n;
  }

  function buildNodes() {
    store.rooms.forEach(addNode);
    layout(true);
  }

  // ── 공간 바꾸기 ───────────────────────────────────────
  function swapVisual(id) {
    var old = center;
    var pos = {};
    [id, old].forEach(function (k) {
      pos[k] = { x: N[k].x, y: N[k].y };
    });
    ring[ring.indexOf(id)] = old;
    center = id;
    [id, old].forEach(function (k) {
      var s = slot(k);
      var n = N[k];
      n.ox.set(pos[k].x - s.x);
      n.oy.set(pos[k].y - s.y);
      n.ox.to(0);
      n.oy.to(0);
      n.rs.to(k === center ? 1 : 0);
      n.el.classList.toggle('is-center', k === center);
    });
    draw();
  }

  function switchTo(id) {
    if (!store.find(id) || id === center) return;
    if (S.phase === 'loading') {
      note('만드는 중에는 다른 공간으로 옮길 수 없습니다. 끝난 뒤 옮겨 주세요.');
      return;
    }
    stash();
    swapVisual(id);
    store.setCenter(id);
    var room = store.find(id);
    S.roomId = window.SeganHouseStore.isServerId(id) ? id : null;
    S.genId = null;
    S.phase = 'idle';
    S.error = '';
    S.notice = '';
    mk.resetResult();
    var d = drafts[id];
    S.photo = d && d.photo && typeof d.photo.base64 === 'string' ? d.photo : null;
    S.refs = d && Array.isArray(d.refs) ? d.refs : [];
    S.choices = Object.assign({}, S.choices, CLEAR_CHAT, d && d.choices ? d.choices : {});
    fitKind(room);
    more = false;
    lastPick = '';
    try {
      window.history.replaceState({ mk: 'photo' }, '', window.location.pathname);
    } catch {
      /* noop */
    }
    var hit = S.session ? resultOf(room) : null;
    if (hit) {
      showResult(id, hit);
    } else {
      mk.setStep(S.photo ? 'refs' : 'photo', false);
    }
    var head = document.querySelector('.sm-head');
    if (head && M.enter) M.enter(head, { transform: 'translateY(8px)', opacity: 0.4 });
  }

  // ── make.js 가 그린 뒤 ───────────────────────────────
  function filterKinds(room) {
    var cats = categories(room);
    var box = $('mkKinds');
    if (!box || !cats.length) return;
    var hidden = 0;
    box.querySelectorAll('[data-kind]').forEach(function (b) {
      var k = b.getAttribute('data-kind');
      var inRoom = cats.indexOf(k) >= 0;
      var keep = inRoom || more || k === S.choices.kind;
      b.hidden = !keep;
      b.style.order = inRoom ? String(cats.indexOf(k)) : '20';
      if (!keep) hidden++;
    });
    var t = box.querySelector('[data-more]');
    if (!t) {
      t = document.createElement('button');
      t.type = 'button';
      t.className = 'mk-chip sm-more';
      t.setAttribute('data-more', '');
      box.appendChild(t);
    }
    t.style.order = '30';
    t.textContent = more ? '다른 품목 접기' : '다른 품목 ' + hidden;
    t.hidden = !more && !hidden;
  }

  function status() {
    if (S.phase === 'loading') return '만드는 중 · ' + (Number(S.progress) || 0) + '%';
    if (S.phase === 'failed') return '다시 해 주세요';
    if (S.phase === 'done' && S.genId) return '완료';
    return S.photo ? '사진 넣음' : '비어 있음';
  }

  function paintRing() {
    store.rooms.forEach(function (r) {
      var n = N[r.id];
      if (!n) return;
      var done = !!(thumbs[r.id] || r.pick);
      n.el.classList.toggle('is-done', done);
      n.el.classList.toggle('is-center', r.id === center);
      n.label.textContent = r.name;
      n.el.setAttribute(
        'aria-label',
        r.name + (done ? ' · 완료' : '') + (r.id === center ? ' · 지금 공간' : '')
      );
      if (r.id === center) return;
      var d = drafts[r.id];
      setDisc(r.id, thumbs[r.id] || photoUrl(d && d.photo), '+');
    });
    var count = store.rooms.filter(function (r) {
      return thumbs[r.id] || r.pick;
    }).length;
    $('smCount').textContent = '완료 ' + count + ' / ' + store.rooms.length;
    $('smBoard').disabled = !count;
  }

  function paint() {
    if (!store) return;
    var room = store.find(center);
    if (!room) return;
    var res = S.step === 'result';
    // 1) 결과 전이면 사진 · 품목 · 참고 사진을 한 칸에
    document.querySelectorAll('[data-step]').forEach(function (sec) {
      var k = sec.getAttribute('data-step');
      sec.hidden = res ? k !== 'result' : k === 'result';
    });
    // 사진이 들어오면 「생성」 단계(refs)로 — 크레딧 줄 · 생성 단추가 그 단계를 따른다
    if (S.step === 'photo' && S.photo && !stepQueued) {
      stepQueued = true;
      Promise.resolve().then(function () {
        stepQueued = false;
        if (S.step === 'photo' && S.photo) mk.setStep('refs', false);
      });
    }
    // 2) 아래 줄 — 「다음」 없이 바로 변환
    $('mkNext').hidden = true;
    if (!res) {
      $('mkRun').hidden = false;
      $('mkRun').textContent = room.name + ' 변환';
    }
    // 3) 글 · 품목
    $('mkPhotoTitle').textContent = room.name + ' 사진을 올려주세요';
    filterKinds(room);
    // 4) 가운데 원
    var src = '';
    if (res && S.results[S.sel] && S.results[S.sel].src) src = S.results[S.sel].src;
    else if (S.photo) src = photoUrl(S.photo);
    // 사진은 가운데 원에서만 올린다 — 아래 따로 올리는 칸 없음, 이름 · 카메라 · 앨범은 원 위 smCtl (12-09 대표님)
    setDisc(center, src, '');
    var empty = canDrop();
    $('smCtl').classList.toggle('is-empty', !src);
    $('smActs').hidden = !empty;
    $('smHint').hidden = !empty;
    if (lastPhase === 'loading' && S.phase === 'done') materialize(center);
    lastPhase = S.phase;
    $('smName').textContent = room.name;
    $('smPill').textContent = status();
    $('smPill').classList.toggle('is-done', S.phase === 'done' && !!S.genId);
    // 결과가 원 안에 있으면 가운데 원을 크게 (① 원 안에 크게)
    var showing = res && S.phase === 'done' && !!(S.results[S.sel] && S.results[S.sel].src);
    var want = showing ? 1 : 0;
    if (big.target !== want) big.to(want);
    paintBusy();
    // 5) 끝났으면 이 공간의 대표 그림 (고른 장)
    if (S.phase === 'done' && S.genId && S.results[S.sel] && S.results[S.sel].src) {
      var key = center + '|' + S.genId + '|' + S.sel;
      if (key !== lastPick) {
        lastPick = key;
        thumbs[center] = S.results[S.sel].src;
        store.setPick(center, S.genId, S.sel).catch(function () {
          /* 다음에 다시 — 맵 그림은 이 화면에 남는다 */
        });
      }
    }
    paintRing();
  }

  // ── 끝난 공간의 대표 그림 읽기 ─────────────────────────
  async function loadThumbs() {
    var picked = store.rooms.filter(function (r) {
      return r.pick;
    });
    if (!picked.length || !S.sb || store.mode !== 'remote' || !window.DadamStorageUrls) return;
    try {
      var res = await S.sb
        .from('generations')
        .select('id,images')
        .in(
          'id',
          picked.map(function (r) {
            return r.pick;
          })
        );
      if (res.error) return;
      var byId = {};
      (res.data || []).forEach(function (g) {
        byId[g.id] = g;
      });
      var want = [];
      picked.forEach(function (r) {
        var g = byId[r.pick];
        var ims = (g && g.images) || [];
        var im = ims[r.pickIndex || 0] || ims[0];
        if (im) want.push({ room: r.id, value: im.url || im.path });
      });
      var urls = await window.DadamStorageUrls.signUrls(
        S.sb,
        want.map(function (w) {
          return w.value;
        }),
        { bucket: 'generations' }
      );
      want.forEach(function (w, i) {
        if (urls[i] && !thumbs[w.room]) thumbs[w.room] = urls[i];
      });
      paintRing();
    } catch {
      /* 그림 없이 완료 점만 */
    }
  }

  /** 결과 주소(?g=)로 열었다 — 그 연출컷의 공간을 가운데로 */
  async function roomOfGeneration(id) {
    var hit = store.rooms.filter(function (r) {
      return r.pick === id;
    })[0];
    if (hit || store.mode !== 'remote') return hit || null;
    try {
      var r = await S.sb.from('generations').select('house_room_id').eq('id', id).maybeSingle();
      return (r && r.data && store.find(r.data.house_room_id)) || null;
    } catch {
      return null;
    }
  }

  // ── 손가락 ────────────────────────────────────────────
  function bindStage() {
    var stage = $('smStage');
    var g = null;
    var dragged = false;
    var ang = function (e) {
      var b = stage.getBoundingClientRect();
      return Math.atan2(e.clientY - b.top - geo.cy, e.clientX - b.left - geo.cx);
    };
    stage.addEventListener('pointerdown', function (e) {
      if (e.button) return;
      dragged = false;
      g = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        a: ang(e),
        acc: 0,
        t0: theta.x,
        drag: false,
        h: [{ t: e.timeStamp, v: theta.x }],
      };
      theta.halt();
    });
    stage.addEventListener('pointermove', function (e) {
      if (!g || e.pointerId !== g.id) return;
      if (!g.drag) {
        if (Math.hypot(e.clientX - g.x, e.clientY - g.y) < TAP_SLOP || ring.length < 2) return;
        g.drag = true;
        dragged = true;
        try {
          stage.setPointerCapture(e.pointerId);
        } catch {
          /* noop */
        }
      }
      var a = ang(e);
      var d = a - g.a;
      if (d > Math.PI) d -= 2 * Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      g.acc += d;
      g.a = a;
      theta.set(g.t0 + g.acc); // 손가락을 1:1 로
      g.h.push({ t: e.timeStamp, v: theta.x });
      if (g.h.length > 6) g.h.shift();
    });
    var end = function (e) {
      if (!g || e.pointerId !== g.id) return;
      var G = g;
      g = null;
      if (!G.drag) return;
      var a = G.h[0];
      var b = G.h[G.h.length - 1];
      var dt = (b.t - a.t) / 1000 || 0.016;
      var vel = Math.max(-14, Math.min(14, (b.v - a.v) / dt)); // 라디안/초
      var step = (2 * Math.PI) / Math.max(1, ring.length);
      var proj = theta.x + M.project(vel * geo.rr) / geo.rr; // 놓은 속도로 멈출 곳
      theta.to(Math.round(proj / step) * step, { velocity: vel, damping: 0.8, response: 0.4 }); // 던진 것 — 튐 0.8
    };
    stage.addEventListener('pointerup', end);
    stage.addEventListener('pointercancel', end);
    stage.addEventListener('click', function (e) {
      var b = e.target.closest('[data-room]');
      if (!b || dragged) {
        dragged = false;
        return;
      }
      var id = b.getAttribute('data-room');
      if (id !== center) switchTo(id);
      else if (S.step === 'result' && S.results[S.sel] && S.results[S.sel].src) zoomSheet();
      else if (canDrop()) $('mkAlbum').click();
    });
    // PC — 가운데 원에 사진을 끌어다 놓아도 된다
    function centerOf(e) {
      var b = e.target.closest && e.target.closest('[data-room]');
      return b && b.getAttribute('data-room') === center && canDrop() ? b : null;
    }
    function over(b) {
      if (N[center]) N[center].el.classList.toggle('is-over', !!b);
    }
    ['dragenter', 'dragover'].forEach(function (t) {
      stage.addEventListener(t, function (e) {
        var b = centerOf(e);
        if (b) e.preventDefault();
        over(b);
      });
    });
    stage.addEventListener('dragleave', function (e) {
      if (!e.relatedTarget || !stage.contains(e.relatedTarget)) over(null);
    });
    stage.addEventListener('drop', function (e) {
      var b = centerOf(e);
      over(null);
      if (!b) return;
      e.preventDefault();
      var fs = e.dataTransfer && e.dataTransfer.files;
      if (fs && fs.length) mk.setPhoto(fs[0], false);
    });
  }

  /** 가운데 원에 사진을 넣을 수 있을 때 — 사진 없고 결과가 아닐 때 */
  function canDrop() {
    return !S.photo && S.step !== 'result';
  }

  // ── 시트 — 공간 더하기 · 이름 · 지우기 · 집 전체 ─────────
  function openSheet(title, body) {
    var sh = window.SeganShell && window.SeganShell.sheet;
    if (!sh) return null;
    return sh.open({ title: title, body: body, kind: 'sheet' });
  }

  /** 가운데 결과 크게 보기 — 맵 아래 따로 그리던 큰 사진 대신 (판 3) */
  function zoomSheet() {
    var r = S.results[S.sel];
    var room = store.find(center);
    var body = document.createElement('div');
    body.className = 'sm-sheet';
    body.innerHTML = '<img class="sm-zoom" alt="" />';
    body.firstChild.src = r.src;
    body.firstChild.alt = (room ? room.name + ' · ' : '') + (r.label || '연출컷');
    openSheet((room ? room.name + ' · ' : '') + (r.label || '연출컷'), body);
  }

  function addSheet() {
    var full = store.rooms.length >= D.MAX;
    var body = document.createElement('div');
    body.className = 'sm-sheet';
    body.innerHTML =
      '<p class="mk-note">' +
      (full
        ? '공간은 ' + D.MAX + '개까지 둘 수 있습니다.'
        : '더할 공간을 고르세요. 같은 공간을 둘 두면 「작은방 2」처럼 붙습니다.') +
      '</p><div class="sm-kinds">' +
      D.ORDER.map(function (k) {
        return (
          '<button type="button" class="mk-chip" data-add="' +
          k +
          '"' +
          (full ? ' disabled' : '') +
          '>' +
          esc(D.SPACES[k].label) +
          '</button>'
        );
      }).join('') +
      '</div>';
    var h = openSheet('공간 더하기', body);
    body.onclick = async function (e) {
      var b = e.target.closest('[data-add]');
      if (!b || b.disabled) return;
      b.disabled = true;
      try {
        var room = await store.add(b.getAttribute('data-add'));
        ring.push(room.id);
        addNode(room);
        var step = (2 * Math.PI) / ring.length;
        theta.to(Math.round(theta.x / step) * step, CALM);
        N[room.id].rs.set(0);
        paintRing();
        if (h) h.close();
      } catch (err) {
        b.disabled = false;
        note((err && err.message) || '공간을 더하지 못했습니다');
      }
    };
  }

  function editSheet() {
    var room = store.find(center);
    if (!room) return;
    var body = document.createElement('div');
    body.className = 'sm-sheet';
    body.innerHTML =
      '<label class="mk-input"><span>공간 이름</span><input type="text" id="smNameInput" maxlength="' +
      D.NAME_MAX +
      '" /></label>' +
      '<div class="mk-acts"><button type="button" class="mk-btn mk-btn--solid" data-act="save">이름 저장</button>' +
      '<button type="button" class="mk-btn" data-act="del"' +
      (store.rooms.length <= D.MIN || S.phase === 'loading' ? ' disabled' : '') +
      '>이 공간 지우기</button></div>' +
      '<p class="mk-note" data-msg>지워도 이 공간에서 만든 연출컷은 「내 연출컷」에 남습니다.</p>';
    body.querySelector('#smNameInput').value = room.name;
    var h = openSheet(room.name, body);
    var asked = false;
    body.onclick = async function (e) {
      var b = e.target.closest('[data-act]');
      if (!b || b.disabled) return;
      var msg = body.querySelector('[data-msg]');
      try {
        if (b.getAttribute('data-act') === 'save') {
          await store.rename(room.id, body.querySelector('#smNameInput').value);
          paint();
          if (h) h.close();
          return;
        }
        if (!asked) {
          asked = true;
          b.textContent = '한 번 더 누르면 지웁니다';
          msg.textContent =
            '「' + room.name + '」을 맵에서 지웁니다. 연출컷은 「내 연출컷」에 남습니다.';
          return;
        }
        var next = ring[0];
        var gone = room.id;
        if (h) await h.close();
        switchTo(next);
        await store.remove(gone);
        ring = ring.filter(function (x) {
          return x !== gone;
        });
        if (N[gone]) N[gone].el.remove();
        delete N[gone];
        delete drafts[gone];
        delete thumbs[gone];
        writeDrafts();
        var step = (2 * Math.PI) / Math.max(1, ring.length);
        theta.to(Math.round(theta.x / step) * step, CALM);
        paintRing();
      } catch (err) {
        msg.textContent = (err && err.message) || '고치지 못했습니다. 다시 눌러 주세요.';
      }
    };
  }

  function boardSheet() {
    var done = store.rooms.filter(function (r) {
      return thumbs[r.id];
    });
    var body = document.createElement('div');
    body.className = 'sm-sheet';
    body.innerHTML =
      '<div class="sm-board">' +
      done
        .map(function (r) {
          return (
            '<button type="button" class="sm-tile" data-go="' +
            esc(r.id) +
            '"><img alt="" /><span>' +
            esc(r.name) +
            '</span></button>'
          );
        })
        .join('') +
      '</div><p class="mk-note">다 끝나지 않아도 끝난 공간만 모아 봅니다. 누르면 그 공간의 결과 · 견적 · 상담 신청으로 갑니다.</p>';
    done.forEach(function (r, i) {
      body.querySelectorAll('img')[i].src = thumbs[r.id];
    });
    var h = openSheet('집 전체 · 완료 ' + done.length + '곳', body);
    body.onclick = async function (e) {
      var b = e.target.closest('[data-go]');
      if (!b) return;
      if (h) await h.close();
      switchTo(b.getAttribute('data-go'));
    };
  }

  // 공간 이름은 꾹 눌러야 이름 · 지우기 시트 (12-09 대표님 「제목을 꾹 누르면 변경 · 옆에 기능 달지 말고」).
  // 누르는 동안 이름이 옅어지고, 0.5초 넘기면 연다. 10px 넘게 움직이거나 떼면 취소. 키보드(Enter · Space)는 바로 연다.
  var HOLD_MS = 500;
  function bindHold(el, fire) {
    var timer = 0;
    var x0 = 0;
    var y0 = 0;
    var fired = false;
    function stop() {
      clearTimeout(timer);
      timer = 0;
      el.classList.remove('is-holding');
    }
    el.addEventListener('pointerdown', function (e) {
      if (e.button) return;
      fired = false;
      x0 = e.clientX;
      y0 = e.clientY;
      el.classList.add('is-holding');
      clearTimeout(timer);
      timer = setTimeout(function () {
        stop();
        fired = true;
        if (navigator.vibrate) navigator.vibrate(10);
        fire();
      }, HOLD_MS);
    });
    el.addEventListener('pointermove', function (e) {
      if (timer && Math.hypot(e.clientX - x0, e.clientY - y0) > 10) stop();
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (t) {
      el.addEventListener(t, stop);
    });
    el.addEventListener('contextmenu', function (e) {
      e.preventDefault();
    });
    el.addEventListener('click', function (e) {
      e.preventDefault();
      // 짧게 누름은 아무 일 없음 · 키보드로 누름(detail 0)만 바로 연다
      if (!fired && e.detail === 0) fire();
      fired = false;
    });
  }

  function bindButtons() {
    $('smAdd').onclick = addSheet;
    bindHold($('smEdit'), editSheet);
    $('smCamera').onclick = function () {
      $('mkCamera').click();
    };
    $('smAlbum').onclick = function () {
      $('mkAlbum').click();
    };
    $('smBoard').onclick = boardSheet;
    $('mkKinds').addEventListener('click', function (e) {
      if (!e.target.closest('[data-more]')) return;
      more = !more;
      paint();
    });
  }

  // ── 시작 ──────────────────────────────────────────────
  async function mount() {
    var userId = S.session && S.session.user ? S.session.user.id : null;
    store = window.SeganHouseStore.create({ sb: S.sb, userId: userId });
    await store.load();
    readDrafts();
    var g = new URLSearchParams(window.location.search).get('g');
    if (g) {
      var hit = await roomOfGeneration(g);
      if (hit) store.setCenter(hit.id);
    }
    center = store.center;
    ring = store.rooms
      .map(function (r) {
        return r.id;
      })
      .filter(function (id) {
        return id !== center;
      });
    S.roomId = window.SeganHouseStore.isServerId(center) ? center : null;
    if (!g) fitKind(store.find(center));
    theta = M.spring(draw, { value: 0, response: 0.4, damping: 0.8, eps: 0.0005 });
    big = M.spring(draw, { value: 0, response: 0.45, eps: 0.002 });
    document.body.classList.add('mk--map');
    $('smMap').hidden = false;
    $('smHouse').textContent = store.name;
    buildNodes();
    bindStage();
    bindButtons();
    mk.onPaint = paint;
    mk.render();
    window.addEventListener('resize', function () {
      layout(false);
    });
    loadThumbs();
    // 가운데 공간에 보던 결과(또는 대표 그림)가 있고 이 화면에 진행 중인 것이 없으면 그 결과를 연다
    var room = store.find(center);
    var open = !g && room && S.session && S.phase === 'idle' ? resultOf(room) : null;
    if (open) await showResult(room.id, open);
  }

  async function boot() {
    mk = window.SeganMake;
    D = window.SeganHouseData;
    M = window.SeganMotion;
    if (!mk || !mk.ready || !D || !M || !window.SeganHouseStore || !$('smMap')) return;
    await mk.ready;
    S = mk.state;
    if (!$('mkDrop') || !(await allowed())) return;
    await mount();
  }

  window.SeganHouseMap = {
    MAP_OPEN: MAP_OPEN,
    DRAFTS_KEY: DRAFTS_KEY,
    ready: null,
    /** 시험용 — 지금 가운데 · 바깥 차례 · 담긴 것 */
    view: function () {
      return {
        center: center,
        ring: ring.slice(),
        rooms: store ? store.rooms.slice() : [],
        mode: store ? store.mode : null,
      };
    },
    switchTo: function (id) {
      switchTo(id);
    },
  };
  var start = function () {
    window.SeganHouseMap.ready = boot().catch(function () {
      /* 맵이 실패해도 연출컷은 그대로 */
    });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
