/* ============================================================
   segan/house.js — 공간 맵 (시안, 가짜 자료)

   대표님 계획서 「세간AI 연출컷 계획」 2. 공간 맵 화면.
     집 전체 공간을 다각형으로 펼친다 — 꼭지점마다 공간 하나, 공간 수에 따라 모양이 바뀐다 (1 = 점 · 2 = 선 · 3 = 삼각형 … 10 = 십각형).
     꼭지점을 누르면 그 공간이 가운데 편집 영역으로 온다. 상태 빈칸 → 진행중 → 완료 (색만이 아니라 글로도).
     편집: 현장 사진 1장 + 참고 사진 1장 → 「퓨전」 → 1 · 2 · 3안 → 하나 고르면 완료, 그 그림이 꼭지점 썸네일로.
     한 공간이라도 완료되면 「집 전체 보기」 (무드보드, 끝나지 않은 공간은 빈칸) → 「실측 요청」 · 「제작 주문」 (자리만).
     2026-12-04 대표님 답: 공간 이름은 고객이 고친다(품목 후보는 원래 종류) · 공간을 지워도 고른 그림은 「내 연출컷」에 남는다 ·
     퓨전 다시는 누를 때마다 연출컷 1회 값(시안이라 크레딧은 쓰지 않는다).

   시안이라 서버를 부르지 않는다:
     - 사진은 이 화면에만 보인다 (브라우저 안 주소, 저장하지 않는다).
     - 퓨전은 잠깐 기다렸다 견본 그림(손잡이 없는 평문 가구) 세 장을 보인다.
     - 공간 · 상태 · 고른 안은 이 탭(sessionStorage)에만 남는다. 「처음으로」로 지운다.
   메뉴 · 탭 · 홈 어디에도 이 화면으로 가는 길을 두지 않는다 (주소를 아는 사람만).
   ============================================================ */
/* global window, document, sessionStorage, URL */
(function () {
  'use strict';

  var D = window.SeganHouseData;
  var STORE = 'segan.house.draft';
  var STATUS = { empty: '빈칸', working: '진행중', done: '완료' };
  var VARIANT_LABEL = ['1안', '2안 · 색 바꿈', '3안 · 색 바꿈'];
  // 견본 그림의 문 색 — 그림을 그리는 데만 쓴다 (실제 추천색이 아니다)
  var SAMPLE_FRONTS = [
    ['#efe9df', '#cdbfa8'],
    ['#c9b79a', '#9a8460'],
    ['#9aa39a', '#6f786f'],
  ];

  var S = { rooms: [], sel: null, seq: 0, photos: {}, busy: {}, board: false, ask: null };

  var $ = function (id) {
    return document.getElementById(id);
  };

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  // ── 자료 ───────────────────────────────────────────
  function nameFor(kind, rooms) {
    var label = D.SPACES[kind].label;
    var same = rooms.filter(function (r) {
      return r.kind === kind;
    }).length;
    return same ? label + ' ' + (same + 1) : label;
  }

  function newRoom(kind, rooms) {
    S.seq += 1;
    var name = nameFor(kind, rooms);
    return {
      id: 'r' + S.seq,
      kind: kind,
      name: name,
      base: name,
      status: 'empty',
      options: 0,
      pick: null,
    };
  }

  function fresh() {
    S.seq = 0;
    var rooms = [];
    D.DEFAULT.forEach(function (k) {
      rooms.push(newRoom(k, rooms));
    });
    return rooms;
  }

  function save() {
    try {
      sessionStorage.setItem(STORE, JSON.stringify({ rooms: S.rooms, sel: S.sel, seq: S.seq }));
    } catch {
      /* 저장소가 막히면 이 화면에서만 */
    }
  }

  function load() {
    try {
      var j = JSON.parse(sessionStorage.getItem(STORE) || 'null');
      if (j && Array.isArray(j.rooms) && j.rooms.length >= D.MIN) {
        var ok = j.rooms.every(function (r) {
          return r && D.SPACES[r.kind] && STATUS[r.status];
        });
        if (ok) {
          j.rooms.forEach(function (r) {
            if (!r.base) r.base = r.name;
          });
          S.rooms = j.rooms;
          S.sel = j.sel;
          S.seq = Number(j.seq) || j.rooms.length;
          return;
        }
      }
    } catch {
      /* 못 읽으면 처음부터 */
    }
    S.rooms = fresh();
    S.sel = null;
  }

  function room(id) {
    return S.rooms.filter(function (r) {
      return r.id === id;
    })[0];
  }

  /** 꼭지점 자리 — 0 ~ 100 비율. 첫 꼭지점이 위 가운데, 시계 방향 (2개는 좌우 한 줄) */
  function polygonPoints(n, r) {
    var out = [];
    var rad = r || 38;
    if (n === 2)
      return [
        { x: 50 - rad, y: 50 },
        { x: 50 + rad, y: 50 },
      ];
    for (var i = 0; i < n; i++) {
      var a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      out.push({
        x: +(50 + rad * Math.cos(a)).toFixed(2),
        y: +(50 + rad * Math.sin(a)).toFixed(2),
      });
    }
    return out;
  }

  function anyDone() {
    return S.rooms.some(function (r) {
      return r.status === 'done';
    });
  }

  // ── 견본 그림 (손잡이 없는 평문 가구 — 시안) ───────────────
  function sampleSvg(roomObj, idx) {
    var c = SAMPLE_FRONTS[idx % SAMPLE_FRONTS.length];
    var doors = '';
    for (var i = 1; i < 4; i++)
      doors +=
        '<line x1="' +
        (60 + i * 45) +
        '" y1="52" x2="' +
        (60 + i * 45) +
        '" y2="232" stroke="' +
        c[1] +
        '" stroke-width="1.5"/>';
    var svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">' +
      '<rect width="400" height="300" fill="#e7e1d7"/>' +
      '<polygon points="0,0 50,40 50,240 0,300" fill="#d9d1c4"/>' +
      '<polygon points="400,0 350,40 350,240 400,300" fill="#d9d1c4"/>' +
      '<polygon points="0,300 50,240 350,240 400,300" fill="#cfc6b7"/>' +
      '<rect x="260" y="70" width="70" height="80" fill="#dce7ee" stroke="#8a7457" stroke-width="2"/>' +
      '<rect x="60" y="52" width="180" height="180" fill="' +
      c[0] +
      '" stroke="' +
      c[1] +
      '" stroke-width="2"/>' +
      doors +
      '<rect x="250" y="176" width="90" height="56" fill="' +
      c[0] +
      '" stroke="' +
      c[1] +
      '" stroke-width="2"/>' +
      '<line x1="295" y1="176" x2="295" y2="232" stroke="' +
      c[1] +
      '" stroke-width="1.5"/>' +
      '</svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  // ── 그리기 ─────────────────────────────────────────
  function renderMap() {
    var box = $('hmMap');
    var n = S.rooms.length;
    var pts = polygonPoints(n);
    var svg = box.querySelector('svg');
    svg.querySelector('.hm-outline').setAttribute(
      'points',
      pts
        .map(function (p) {
          return p.x + ',' + p.y;
        })
        .join(' ')
    );
    box.setAttribute('data-sides', String(n));
    var layer = $('hmNodes');
    layer.textContent = '';
    S.rooms.forEach(function (r, i) {
      var b = el('button', 'hm-node hm-node--' + r.status + (r.id === S.sel ? ' is-on' : ''));
      b.type = 'button';
      b.setAttribute('data-room', r.id);
      b.style.left = pts[i].x + '%';
      b.style.top = pts[i].y + '%';
      b.setAttribute('aria-label', r.name + ' · ' + STATUS[r.status]);
      b.setAttribute('aria-pressed', r.id === S.sel ? 'true' : 'false');
      var dot = el('span', 'hm-dot');
      if (r.status === 'done' && r.pick != null) {
        var img = el('img', 'hm-thumb');
        img.src = sampleSvg(r, r.pick);
        img.alt = '';
        dot.appendChild(img);
      }
      b.appendChild(dot);
      b.appendChild(el('span', 'hm-name', r.name));
      b.appendChild(el('span', 'hm-state', STATUS[r.status]));
      layer.appendChild(b);
    });
    var cur = room(S.sel);
    $('hmCenter').textContent = cur ? cur.name : '공간을 고르세요';
    var done = S.rooms.filter(function (r) {
      return r.status === 'done';
    }).length;
    $('hmCount').textContent =
      '공간 ' +
      n +
      '개 · 완료 ' +
      done +
      ' · 진행중 ' +
      S.rooms.filter(function (r) {
        return r.status === 'working';
      }).length +
      ' · 빈칸 ' +
      S.rooms.filter(function (r) {
        return r.status === 'empty';
      }).length;
    $('hmBoardBtn').disabled = !anyDone();
    $('hmBoardNote').textContent = !anyDone()
      ? '한 공간이라도 완료하면 집 전체를 볼 수 있습니다.'
      : done === n
        ? '모든 공간이 찼습니다.'
        : '끝나지 않은 공간은 빈칸으로 보입니다.';
    $('hmAddKind').disabled = n >= D.MAX;
    $('hmAdd').disabled = n >= D.MAX;
    $('hmAddNote').textContent = n >= D.MAX ? '공간은 ' + D.MAX + '개까지입니다.' : '';
  }

  function photoSlot(r, role, title) {
    var wrap = el('div', 'hm-slot');
    wrap.appendChild(el('span', 'hm-slot-title', title));
    var has = S.photos[r.id] && S.photos[r.id][role];
    var view = el('div', 'hm-slot-view');
    if (has) {
      var img = el('img');
      img.src = has;
      img.alt = title;
      view.appendChild(img);
    } else {
      view.appendChild(el('span', 'hm-slot-empty', '아직 없음'));
    }
    wrap.appendChild(view);
    var label = el('label', 'mk-btn hm-file');
    label.appendChild(document.createTextNode(has ? '바꾸기' : '사진 고르기'));
    var input = el('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.setAttribute('data-photo', role);
    input.hidden = true;
    label.appendChild(input);
    wrap.appendChild(label);
    return wrap;
  }

  function renderEdit() {
    var box = $('hmEdit');
    box.textContent = '';
    var r = room(S.sel);
    box.hidden = !r;
    if (!r) return;
    var head = el('div', 'hm-edit-head');
    head.appendChild(el('h2', 'hm-edit-title', r.name));
    head.appendChild(el('span', 'hm-badge hm-badge--' + r.status, STATUS[r.status]));
    box.appendChild(head);

    // 이름 고치기 — 「작은방 2」 → 「아들 방」. 품목 후보는 원래 종류를 따른다
    var nameRow = el('div', 'hm-rename');
    var nameLabel = el('label', 'mk-note', '공간 이름');
    nameLabel.setAttribute('for', 'hmName');
    var nameInput = el('input', 'hm-name-input');
    nameInput.id = 'hmName';
    nameInput.type = 'text';
    nameInput.maxLength = D.NAME_MAX;
    nameInput.value = r.name;
    var nameBtn = el('button', 'mk-btn', '이름 바꾸기');
    nameBtn.type = 'button';
    nameBtn.id = 'hmRename';
    nameRow.appendChild(nameLabel);
    nameRow.appendChild(nameInput);
    nameRow.appendChild(nameBtn);
    box.appendChild(nameRow);
    if (r.name !== r.base) box.appendChild(el('p', 'mk-note', '종류: ' + D.SPACES[r.kind].label));

    var cats = D.SPACES[r.kind].categories;
    box.appendChild(
      el(
        'p',
        'mk-note',
        '그릴 품목 후보 (잠정): ' +
          (cats.length
            ? cats
                .map(function (k) {
                  return D.CATEGORY_LABELS[k] || k;
                })
                .join(' · ')
            : '없음 — 사진마다 고릅니다')
      )
    );

    var slots = el('div', 'hm-slots');
    slots.appendChild(photoSlot(r, 'site', '현장 사진'));
    slots.appendChild(photoSlot(r, 'ref', '참고 사진'));
    box.appendChild(slots);
    box.appendChild(
      el(
        'p',
        'mk-note',
        '현장 사진은 고객이 찍은 그 공간, 참고 사진은 따라 할 가구 사진입니다. 시안이라 사진은 이 화면에만 보이고 보내지 않습니다.'
      )
    );

    var p = S.photos[r.id] || {};
    var go = el(
      'button',
      'mk-btn mk-btn--solid mk-btn--lg',
      S.busy[r.id] ? '만드는 중…' : r.options ? '퓨전 다시' : '퓨전'
    );
    go.type = 'button';
    go.id = 'hmFuse';
    go.disabled = !!S.busy[r.id] || !(p.site && p.ref);
    box.appendChild(go);
    if (!(p.site && p.ref) && !S.busy[r.id])
      box.appendChild(
        el('p', 'mk-note', '현장 사진과 참고 사진을 둘 다 넣으면 퓨전을 누를 수 있습니다.')
      );
    if (S.busy[r.id])
      box.appendChild(
        el('p', 'mk-note', '견본 그림을 고르는 중입니다 (시안 — 실제로 그리지 않습니다).')
      );
    if (r.options && !S.busy[r.id])
      box.appendChild(
        el(
          'p',
          'mk-note',
          '퓨전 다시는 누를 때마다 연출컷 1회 값이 듭니다. 만들지 못하면 돌려 드립니다. (시안 — 크레딧은 쓰지 않습니다)'
        )
      );

    if (r.options) {
      var grid = el('div', 'hm-variants');
      for (var i = 0; i < r.options; i++) {
        var b = el('button', 'hm-variant' + (r.pick === i ? ' is-on' : ''));
        b.type = 'button';
        b.setAttribute('data-pick', String(i));
        b.setAttribute('aria-pressed', r.pick === i ? 'true' : 'false');
        var img = el('img');
        img.src = sampleSvg(r, i);
        img.alt = r.name + ' ' + VARIANT_LABEL[i] + ' 견본';
        b.appendChild(img);
        b.appendChild(el('span', '', VARIANT_LABEL[i] + (r.pick === i ? ' · 고름' : '')));
        grid.appendChild(b);
      }
      box.appendChild(grid);
      box.appendChild(
        el('p', 'mk-note', '견본 그림입니다. 하나를 고르면 이 공간이 완료되고 꼭지점에 붙습니다.')
      );
    }

    var tools = el('div', 'hm-tools');
    if (S.ask === r.id) {
      tools.appendChild(
        el(
          'p',
          'mk-note',
          r.name + '을(를) 맵에서 지울까요? 만든 그림은 「내 연출컷」에 그대로 남습니다.'
        )
      );
      var yes = el('button', 'mk-btn', '지우기');
      yes.type = 'button';
      yes.id = 'hmRemoveYes';
      var no = el('button', 'mk-btn', '그대로 두기');
      no.type = 'button';
      no.id = 'hmRemoveNo';
      tools.appendChild(yes);
      tools.appendChild(no);
    } else {
      var del = el('button', 'mk-btn', '이 공간 지우기');
      del.type = 'button';
      del.id = 'hmRemove';
      del.disabled = S.rooms.length <= D.MIN;
      tools.appendChild(del);
      if (S.rooms.length <= D.MIN)
        tools.appendChild(el('p', 'mk-note', '공간은 ' + D.MIN + '개보다 적게 둘 수 없습니다.'));
    }
    box.appendChild(tools);
  }

  function renderBoard() {
    var box = $('hmBoard');
    box.hidden = !S.board;
    if (!S.board) return;
    var grid = $('hmBoardGrid');
    grid.textContent = '';
    S.rooms.forEach(function (r) {
      var done = r.status === 'done' && r.pick != null;
      var f = el('figure', 'hm-tile' + (done ? '' : ' hm-tile--empty'));
      if (done) {
        var img = el('img');
        img.src = sampleSvg(r, r.pick);
        img.alt = r.name + ' 고른 그림';
        f.appendChild(img);
      } else {
        f.appendChild(el('div', 'hm-tile-empty', '아직 없음'));
      }
      f.appendChild(
        el('figcaption', '', r.name + ' · ' + (done ? VARIANT_LABEL[r.pick] : STATUS[r.status]))
      );
      grid.appendChild(f);
    });
  }

  function render() {
    renderMap();
    renderEdit();
    renderBoard();
  }

  // ── 하는 일 ────────────────────────────────────────
  function select(id) {
    if (!room(id)) return;
    S.sel = id;
    S.ask = null;
    save();
    render();
    // 가운데 글(안쪽 글자)만 들어온다 — 자리를 잡는 바깥 칸의 transform 은 건드리지 않는다
    var c = $('hmCenter');
    if (window.SeganMotion && c)
      window.SeganMotion.enter(c, { opacity: 0, transform: 'scale(0.96)' });
  }

  function rename(id, name) {
    var r = room(id);
    var v = String(name == null ? '' : name)
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, D.NAME_MAX);
    if (!r || !v) return false;
    r.name = v;
    save();
    render();
    return true;
  }

  function add(kind) {
    if (!D.SPACES[kind] || S.rooms.length >= D.MAX) return null;
    var r = newRoom(kind, S.rooms);
    S.rooms.push(r);
    S.sel = r.id;
    S.board = false;
    save();
    render();
    return r;
  }

  function remove(id) {
    if (S.rooms.length <= D.MIN || !room(id)) return false;
    S.rooms = S.rooms.filter(function (r) {
      return r.id !== id;
    });
    delete S.photos[id];
    if (S.sel === id) S.sel = null;
    S.ask = null;
    save();
    render();
    return true;
  }

  function setPhoto(id, role, url) {
    var r = room(id);
    if (!r) return;
    S.photos[id] = S.photos[id] || {};
    S.photos[id][role] = url;
    if (r.status === 'empty') r.status = 'working';
    save();
    render();
  }

  /** 가짜 퓨전 — 잠깐 기다렸다 견본 세 장 (그동안 단추는 잠긴다) */
  function fuse(id) {
    var r = room(id);
    var p = S.photos[id] || {};
    if (!r || S.busy[id] || !(p.site && p.ref)) return Promise.resolve(false);
    S.busy[id] = true;
    r.status = 'working';
    render();
    return new Promise(function (done) {
      window.setTimeout(function () {
        S.busy[id] = false;
        r.options = D.VARIANTS;
        r.pick = null;
        r.status = 'working';
        save();
        render();
        done(true);
      }, api.FUSE_MS);
    });
  }

  function pick(id, i) {
    var r = room(id);
    if (!r || !r.options || i < 0 || i >= r.options) return;
    r.pick = i;
    r.status = 'done';
    save();
    render();
  }

  function reset() {
    S.rooms = fresh();
    S.sel = null;
    S.photos = {};
    S.busy = {};
    S.board = false;
    S.ask = null;
    save();
    render();
  }

  function say(text) {
    $('hmBoardMsg').textContent = text;
  }

  // ── 묶기 ───────────────────────────────────────────
  function bind() {
    $('hmNodes').addEventListener('click', function (e) {
      var b = e.target.closest('[data-room]');
      if (b) select(b.getAttribute('data-room'));
    });
    $('hmAddKind').innerHTML = '';
    D.ORDER.forEach(function (k) {
      var o = el('option', '', D.SPACES[k].label);
      o.value = k;
      $('hmAddKind').appendChild(o);
    });
    $('hmAdd').addEventListener('click', function () {
      add($('hmAddKind').value);
    });
    $('hmReset').addEventListener('click', reset);
    $('hmEdit').addEventListener('click', function (e) {
      var t = e.target;
      if (t.closest('#hmFuse')) fuse(S.sel);
      else if (t.closest('#hmRename')) rename(S.sel, $('hmName').value);
      else if (t.closest('#hmRemove')) {
        S.ask = S.sel;
        renderEdit();
      } else if (t.closest('#hmRemoveYes')) remove(S.sel);
      else if (t.closest('#hmRemoveNo')) {
        S.ask = null;
        renderEdit();
      } else {
        var v = t.closest('[data-pick]');
        if (v) pick(S.sel, Number(v.getAttribute('data-pick')));
      }
    });
    $('hmEdit').addEventListener('change', function (e) {
      var input = e.target.closest('input[data-photo]');
      if (!input || !input.files || !input.files[0]) return;
      var url = '';
      try {
        url = URL.createObjectURL(input.files[0]);
      } catch {
        return;
      }
      setPhoto(S.sel, input.getAttribute('data-photo'), url);
    });
    $('hmBoardBtn').addEventListener('click', function () {
      if (!anyDone()) return;
      S.board = true;
      say('');
      renderBoard();
      var b = $('hmBoard');
      if (b.scrollIntoView) b.scrollIntoView({ block: 'start' });
    });
    $('hmMeasure').addEventListener('click', function () {
      say('시안입니다 — 실측 요청은 아직 보내지 않습니다.');
    });
    $('hmOrder').addEventListener('click', function () {
      say('시안입니다 — 제작 주문은 아직 보내지 않습니다.');
    });
  }

  var api = {
    STORE: STORE,
    STATUS: STATUS,
    FUSE_MS: 1200,
    state: S,
    polygonPoints: polygonPoints,
    select: select,
    add: add,
    rename: rename,
    remove: remove,
    setPhoto: setPhoto,
    fuse: fuse,
    pick: pick,
    reset: reset,
    render: render,
  };
  window.SeganHouse = api;

  function start() {
    if (!$('hmMap')) return;
    load();
    bind();
    render();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
