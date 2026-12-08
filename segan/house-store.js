/* ============================================================
   segan/house-store.js — 우리 집 · 공간 담기 (연출컷 탭 공간 맵)

   2026-12-08 대표님 「이대로 진행」(안 B) · 답:
     · 고객 집 먼저 — 계정마다 「우리 집」 하나 (DB 0102 houses · house_rooms)
     · 로그인 전에도 맵이 보이고 이 기기에 담는다(localStorage) → 로그인하면 계정의 집으로 옮긴다
   2026-12-04 답(answers/house): 공간 1 ~ 10 · 같은 종류 둘째는 「작은방 2」 · 이름 고치기 ·
     지워도 그림은 「내 연출컷」에 남는다 (generations.house_room_id 는 DB 가 비운다).

   쓰는 법
     var store = SeganHouseStore.create({ sb: supabase 클라이언트 | null, userId: 'uuid' | null });
     await store.load();            // 로그인했으면 계정의 집, 아니면(또는 DB 를 못 쓰면) 이 기기
     store.rooms                    // [{ id, kind, name, pick, pickIndex }] — 꼭지점 차례
     store.mode                     // 'remote' | 'local'
     await store.add(kind) · rename(id, name) · remove(id) · setPick(id, genId, index)
     store.center / store.setCenter(id)   // 가운데 공간 (이 기기에 기억)
   쓰기가 실패하면 약속이 거절된다 — 화면이 안내한다. 지역 모드의 id 는 'local-…' (서버로 보내지 않는다)
   ============================================================ */
/* global window */
(function () {
  'use strict';

  var LOCAL_KEY = 'segan.house.v1'; // 로그인 전 공간 목록 (사진은 담지 않는다)
  var CENTER_KEY = 'segan.house.center.v1'; // 가운데 공간 — 기기마다
  var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var COLS = 'id,kind,name,position,pick_generation_id,pick_index';

  function data() {
    return window.SeganHouseData;
  }

  function localId() {
    return 'local-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  }

  function cleanName(name, kind) {
    var D = data();
    var n = String(name == null ? '' : name)
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, D.NAME_MAX);
    return n || (D.SPACES[kind] ? D.SPACES[kind].label : '공간');
  }

  /** 같은 이름이 있으면 「작은방 2」 「작은방 3」 … (2026-12-04 답 ③) */
  function nextName(rooms, kind) {
    var base = data().SPACES[kind].label;
    var taken = {};
    rooms.forEach(function (r) {
      taken[r.name] = true;
    });
    if (!taken[base]) return base;
    for (var i = 2; i <= 99; i++) if (!taken[base + ' ' + i]) return base + ' ' + i;
    return base;
  }

  function defaults() {
    var D = data();
    var rooms = [];
    D.DEFAULT.forEach(function (k) {
      rooms.push({ id: localId(), kind: k, name: nextName(rooms, k), pick: null, pickIndex: null });
    });
    return rooms;
  }

  function cleanLocal(list) {
    var D = data();
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (r) {
      if (!r || !D.SPACES[r.kind] || out.length >= D.MAX) return;
      out.push({
        id: typeof r.id === 'string' && /^local-[a-z0-9]{4,40}$/.test(r.id) ? r.id : localId(),
        kind: r.kind,
        name: cleanName(r.name, r.kind),
        pick: null,
        pickIndex: null,
      });
    });
    return out;
  }

  function readLocal() {
    try {
      var d = JSON.parse(window.localStorage.getItem(LOCAL_KEY) || 'null');
      if (d && d.v === 1) {
        var rooms = cleanLocal(d.rooms);
        if (rooms.length) return rooms;
      }
    } catch {
      /* 저장소가 막힌 기기 · 깨진 값 — 기본 여섯 */
    }
    return defaults();
  }

  function writeLocal(rooms) {
    try {
      window.localStorage.setItem(
        LOCAL_KEY,
        JSON.stringify({
          v: 1,
          rooms: rooms.map(function (r) {
            return { id: r.id, kind: r.kind, name: r.name };
          }),
        })
      );
    } catch {
      /* 담지 못해도 이 화면에서는 쓴다 */
    }
  }

  function fromRow(r) {
    return {
      id: r.id,
      kind: r.kind,
      name: r.name,
      position: r.position,
      pick: r.pick_generation_id || null,
      pickIndex: r.pick_index == null ? null : Number(r.pick_index),
    };
  }

  function must(r) {
    if (r && r.error) throw r.error;
    return r ? r.data : null;
  }

  function create(opts) {
    opts = opts || {};
    var sb = opts.sb || null;
    var userId = opts.userId && UUID_RE.test(opts.userId) ? opts.userId : null;
    var store = {
      mode: 'local',
      houseId: null,
      name: '우리 집',
      rooms: [],
      center: null,
      error: null, // 계정의 집을 못 읽어 이 기기로 돌아섰을 때 그 까닭 (화면은 조용히 쓴다)
    };

    function freePosition() {
      var used = {};
      store.rooms.forEach(function (r) {
        used[r.position] = true;
      });
      for (var i = 0; i < data().MAX; i++) if (!used[i]) return i;
      return store.rooms.length;
    }

    function rememberCenter() {
      try {
        window.localStorage.setItem(CENTER_KEY, String(store.center || ''));
      } catch {
        /* noop */
      }
    }

    function pickCenter() {
      var want = null;
      try {
        want = window.localStorage.getItem(CENTER_KEY);
      } catch {
        want = null;
      }
      var hit = store.rooms.filter(function (r) {
        return r.id === want;
      })[0];
      store.center = (hit || store.rooms[0] || {}).id || null;
    }

    /** 계정의 집 — 없으면 만들고, 이 기기에 담아 둔 공간을 옮긴다 (처음 로그인) */
    async function loadRemote() {
      var h = must(await sb.from('houses').select('id,name').maybeSingle());
      if (!h) {
        h = must(await sb.from('houses').insert({ user_id: userId }).select('id,name').single());
      }
      store.houseId = h.id;
      store.name = h.name || '우리 집';
      var rows = must(
        await sb.from('house_rooms').select(COLS).eq('house_id', h.id).order('position')
      );
      if (!rows || !rows.length) {
        var local = readLocal();
        var oldCenter = null;
        try {
          oldCenter = window.localStorage.getItem(CENTER_KEY);
        } catch {
          oldCenter = null;
        }
        rows = must(
          await sb
            .from('house_rooms')
            .insert(
              local.map(function (r, i) {
                return { house_id: h.id, kind: r.kind, name: r.name, position: i };
              })
            )
            .select(COLS)
        );
        rows.sort(function (a, b) {
          return a.position - b.position;
        });
        // 이 기기에서 가운데였던 공간을 계정에서도 가운데로
        var at = -1;
        local.forEach(function (r, i) {
          if (r.id === oldCenter) at = i;
        });
        if (at >= 0 && rows[at]) {
          try {
            window.localStorage.setItem(CENTER_KEY, rows[at].id);
          } catch {
            /* noop */
          }
        }
        try {
          window.localStorage.removeItem(LOCAL_KEY); // 옮겼다 — 이 기기 목록은 비운다
        } catch {
          /* noop */
        }
      }
      store.rooms = rows.map(fromRow);
      store.mode = 'remote';
    }

    store.load = async function () {
      store.error = null;
      if (sb && userId) {
        try {
          await loadRemote();
          pickCenter();
          return store;
        } catch (e) {
          store.error = e; // DB 0102 적용 전 · 연결 실패 — 이 기기로
        }
      }
      store.mode = 'local';
      store.houseId = null;
      store.rooms = readLocal().map(function (r, i) {
        return Object.assign(r, { position: i });
      });
      writeLocal(store.rooms);
      pickCenter();
      return store;
    };

    store.find = function (id) {
      return (
        store.rooms.filter(function (r) {
          return r.id === id;
        })[0] || null
      );
    };

    store.setCenter = function (id) {
      if (!store.find(id)) return;
      store.center = id;
      rememberCenter();
    };

    store.add = async function (kind) {
      var D = data();
      if (!D.SPACES[kind]) throw new Error('모르는 공간입니다');
      if (store.rooms.length >= D.MAX) throw new Error('공간은 ' + D.MAX + '개까지 둘 수 있습니다');
      var room = {
        kind: kind,
        name: nextName(store.rooms, kind),
        position: freePosition(),
        pick: null,
        pickIndex: null,
      };
      if (store.mode === 'remote') {
        var row = must(
          await sb
            .from('house_rooms')
            .insert({
              house_id: store.houseId,
              kind: kind,
              name: room.name,
              position: room.position,
            })
            .select(COLS)
            .single()
        );
        room = fromRow(row);
      } else {
        room.id = localId();
      }
      store.rooms.push(room);
      if (store.mode === 'local') writeLocal(store.rooms);
      return room;
    };

    store.rename = async function (id, name) {
      var r = store.find(id);
      if (!r) return null;
      var n = cleanName(name, r.kind);
      if (store.mode === 'remote')
        must(await sb.from('house_rooms').update({ name: n }).eq('id', id));
      r.name = n;
      if (store.mode === 'local') writeLocal(store.rooms);
      return r;
    };

    /** 하나는 남긴다 (2026-12-04 답 「1 ~ 10」). 그림은 「내 연출컷」에 남는다 */
    store.remove = async function (id) {
      if (store.rooms.length <= data().MIN) throw new Error('공간은 하나 이상 있어야 합니다');
      if (!store.find(id)) return;
      if (store.mode === 'remote') must(await sb.from('house_rooms').delete().eq('id', id));
      store.rooms = store.rooms.filter(function (r) {
        return r.id !== id;
      });
      if (store.center === id) store.setCenter(store.rooms[0].id);
      if (store.mode === 'local') writeLocal(store.rooms);
    };

    /** 이 공간의 대표 그림 — 본인 연출컷만 (DB 정책). 이 기기 모드에서는 화면에만 둔다 */
    store.setPick = async function (id, genId, index) {
      var r = store.find(id);
      if (!r) return;
      var i = Math.max(0, Math.min(3, Number(index) || 0));
      if (r.pick === genId && r.pickIndex === i) return;
      if (store.mode === 'remote' && UUID_RE.test(String(genId || '')))
        must(
          await sb
            .from('house_rooms')
            .update({ pick_generation_id: genId, pick_index: i })
            .eq('id', id)
        );
      r.pick = genId;
      r.pickIndex = i;
    };

    return store;
  }

  window.SeganHouseStore = {
    create: create,
    nextName: nextName,
    isServerId: function (id) {
      return UUID_RE.test(String(id || ''));
    },
    LOCAL_KEY: LOCAL_KEY,
    CENTER_KEY: CENTER_KEY,
  };
})();
