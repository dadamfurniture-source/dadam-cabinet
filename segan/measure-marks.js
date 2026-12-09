/* ============================================================
   segan/measure-marks.js — 실측 사진 위 선 (2026-12-08 대표님 「실측 = 사진 위에 선을 긋고 선마다 종류 · 치수,
   선은 그룹(벽 A · B …)으로 묶고 「+ 그룹 추가」, 사진 한 장에 A · B 함께, 숫자 칸은 없앤다」)

   한 건 창(segan/project-sheet.js)의 실측 단계 칸이 이 파일을 쓴다 — 이 파일은 그리기 · 셈만 하고,
   읽기 · 저장 · 사진 올리기는 그 창이 한다 (PUT /company/projects/:id/measure { marks, demolition_state, demolition_note }).
   서버가 선에서 벽 · 철거 칸을 셈해 같이 저장한다 (workers/workflow-api/src/company-project-measure.js — 셈은 여기 summary 와 같다).
   같은 그룹 · 같은 종류 치수가 여럿이면 보내는 차례(bundles — 묶음은 처음 나온 차례)의 마지막 것 — 화면 「셈한 값」과 저장되는 값이 같다.

   적는 값 (draft)
     { file   지금 고른 사진 번호 ('' = 아직 없다)
       cur    지금 고른 그룹 (0 = 벽 A) · groups 그룹 수
       lines  [{ file(사진 번호 · null = 사진 없이 적은 「치수만」 줄), group, kind, mm(글자), a, b }] — a · b = 사진 위 두 끝 [x, y] 0 ~ 1
       state  철거 선이 없을 때의 철거 ('' 미확정 · 'none' 없음) · note 철거 메모 }

   SeganMeasureMarks = { KINDS, draftOf, bodyOf, summary, sync, groupName, editHtml, viewHtml, act, input, draw }
   그룹 색은 달력 색 네 가지를 돌려 쓴다 (shell.css [data-gc]) — 색만으로 알리지 않는다: 선마다 번호, 줄마다 「벽 A · 종류」.
   ============================================================ */
/* global window */
(function () {
  'use strict';

  var KINDS = ['length', 'ceiling', 'depth', 'demo_upper', 'demo_lower', 'demo_tall', 'demo_wardrobe', 'other'];
  var KIND_LABEL = {
    length: '벽 길이',
    ceiling: '천장 높이',
    depth: '깊이',
    demo_upper: '철거 상부장',
    demo_lower: '철거 하부장',
    demo_tall: '철거 키큰장',
    demo_wardrobe: '철거 붙박이장',
    other: '그 밖',
  };
  var DEMO = { demo_upper: 'upper_mm', demo_lower: 'lower_mm', demo_tall: 'tall_mm', demo_wardrobe: 'wardrobe_mm' };
  var DEMO_LABEL = { upper_mm: '상부장', lower_mm: '하부장', tall_mm: '키큰장', wardrobe_mm: '붙박이장' };
  var DEMO_KIND = { upper_mm: 'demo_upper', lower_mm: 'demo_lower', tall_mm: 'demo_tall', wardrobe_mm: 'demo_wardrobe' };
  var GROUPS_MAX = 12; // 서버 MEASURE_WALLS_MAX
  var LINES_MAX = 40; // 사진 한 장 (서버 MARK_LINES_MAX)
  var PHOTOS_MAX = 30; // 서버 MARKS_MAX
  var NOTE_MAX = 200;
  var MIN_DRAG = 14; // 이보다 짧게 끈 것은 선이 아니다 (px)

  var TEXT = {
    lead: '사진 위를 끌어 선을 긋고, 선마다 종류와 치수(mm)를 적습니다. 벽마다 그룹을 나눕니다 — 사진 한 장에 벽 A · B 를 함께 그어도 됩니다.',
    camera: '카메라',
    album: '앨범',
    photos: '실측 사진',
    noPhoto: '사진이 아직 없습니다 — 「카메라」 · 「앨범」으로 올리면 그 위에 선을 긋습니다.',
    groups: '그룹',
    groupAdd: '+ 그룹 추가',
    shot: '현장 사진 — 끌어서 선을 긋습니다',
    shotView: '실측 사진',
    lines: '이 사진의 선',
    noLines: '아직 그은 선이 없습니다.',
    bare: '사진 없이 적은 치수',
    bareAdd: '+ 치수만 추가',
    kind: '종류',
    mm: '치수 mm',
    del: '지우기',
    sum: '셈한 값',
    demo: '철거',
    demoNone: '철거 선이 없습니다.',
    demoPending: '미확정',
    demoNo: '철거 없음',
    demoAuto: '→ 견적 철거비에 자동',
    demoNote: '철거 메모',
    depth: '깊이',
    noLength: '벽 길이 선이 없습니다',
    save: '저장',
    cancel: '그만',
    full: '선은 사진 한 장에 ' + LINES_MAX + '개까지입니다.',
    lineN: '선 ',
  };

  function esc(v) {
    return String(v === null || v === undefined ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  function arr(v) {
    return Array.isArray(v) ? v : [];
  }
  function obj(v) {
    return v && typeof v === 'object' ? v : {};
  }
  function mmText(v) {
    var n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.round(n).toLocaleString('ko-KR') : '—';
  }
  function mmOf(v) {
    var n = Number(String(v === null || v === undefined ? '' : v).trim());
    return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
  }
  function groupName(g) {
    return '벽 ' + String.fromCharCode(65 + g);
  }
  function isPoint(p) {
    return (
      Array.isArray(p) &&
      p.length === 2 &&
      p.every(function (n) {
        return typeof n === 'number' && n >= 0 && n <= 1;
      })
    );
  }
  function pct(n) {
    return (Math.round(n * 10000) / 100).toFixed(2);
  }

  // ── 값 (순수 — 시험이 직접 부른다) ─────────────────────────
  /**
   * 읽은 값 → 적는 값. marks = 서버의 [{ file, lines }], measure = { walls, demolition }.
   * 선이 없는데 예전 숫자(벽 · 철거)가 있으면 그 숫자를 「치수만」 줄로 옮겨 온다 (저장해도 사라지지 않게).
   */
  function draftOf(marks, measure) {
    var m = obj(measure);
    var d = m.demolition && typeof m.demolition === 'object' ? m.demolition : null;
    var lines = [];
    arr(marks).forEach(function (e) {
      var file = typeof obj(e).file === 'string' ? e.file : null;
      arr(obj(e).lines).forEach(function (l) {
        var x = obj(l);
        if (!Number.isInteger(x.group) || x.group < 0 || x.group >= GROUPS_MAX || KINDS.indexOf(x.kind) < 0) return;
        var on = file && isPoint(x.a) && isPoint(x.b);
        lines.push({
          file: on ? file : null,
          group: x.group,
          kind: x.kind,
          mm: x.mm ? String(x.mm) : '',
          a: on ? x.a.slice() : null,
          b: on ? x.b.slice() : null,
        });
      });
    });
    if (!lines.length) {
      arr(m.walls)
        .slice(0, GROUPS_MAX)
        .forEach(function (w, g) {
          ['length', 'ceiling', 'depth'].forEach(function (k) {
            if (obj(w)[k]) lines.push({ file: null, group: g, kind: k, mm: String(w[k]), a: null, b: null });
          });
        });
      if (d && d.state === 'yes')
        Object.keys(DEMO_KIND).forEach(function (k) {
          if (d[k]) lines.push({ file: null, group: 0, kind: DEMO_KIND[k], mm: String(d[k]), a: null, b: null });
        });
    }
    var groups = lines.reduce(function (n, l) {
      return Math.max(n, l.group + 1);
    }, 1);
    return {
      file: '',
      cur: 0,
      groups: groups,
      lines: lines,
      state: d && d.state === 'none' ? 'none' : '',
      note: d && typeof d.note === 'string' ? d.note : '',
    };
  }

  /**
   * 보내는 차례 — 묶음(사진마다 하나 · 「치수만」 줄은 모아서 하나)은 처음 나온 차례, 묶음 안은 적은 차례.
   * 서버는 받은 차례의 마지막 치수를 벽에 쓴다 — 셈(summary)도 이 차례로 해야 보이는 값이 그대로 저장된다 (2026-12-09).
   * → [{ file(사진 번호 · null = 「치수만」), lines(draft 의 줄 그대로) }]
   */
  function bundles(lines) {
    var order = [];
    var by = {};
    arr(lines).forEach(function (l) {
      var key = l.file || '';
      if (!by[key]) {
        by[key] = [];
        order.push(key);
      }
      by[key].push(l);
    });
    return order.map(function (key) {
      return { file: key || null, lines: by[key] };
    });
  }

  /** 셈 — 서버와 같다: 벽 = 그룹마다 그 종류의 마지막 치수 (보내는 차례로 — 길이 선이 없으면 벽이 아니다), 철거 = 종류마다 합 */
  function summary(draft) {
    var by = {};
    var demo = {};
    var demoSum = 0;
    var sent = [];
    bundles(obj(draft).lines).forEach(function (m) {
      sent = sent.concat(m.lines);
    });
    sent.forEach(function (l) {
      var v = mmOf(l.mm);
      if (!v) return;
      if (DEMO[l.kind]) {
        demo[DEMO[l.kind]] = (demo[DEMO[l.kind]] || 0) + v;
        demoSum += v;
      } else if (l.kind !== 'other') {
        by[l.group] = by[l.group] || {};
        by[l.group][l.kind] = v;
      }
    });
    var groups = Object.keys(by)
      .map(Number)
      .sort(function (a, b) {
        return a - b;
      })
      .map(function (g) {
        return {
          group: g,
          name: groupName(g),
          length: by[g].length || 0,
          ceiling: by[g].ceiling || 0,
          depth: by[g].depth || 0,
        };
      });
    return { groups: groups, demo: demo, demoSum: demoSum };
  }

  /** 보낼 본문 — 사진마다 묶고 「치수만」 줄은 한 묶음, 묶음은 처음 나온 차례 (bundles — 셈과 같은 차례) */
  function bodyOf(draft) {
    var d = obj(draft);
    var marks = bundles(d.lines).map(function (m) {
      return {
        file: m.file,
        lines: m.lines.map(function (l) {
          var mm = mmOf(l.mm) || null;
          return m.file ? { group: l.group, kind: l.kind, mm: mm, a: l.a, b: l.b } : { group: l.group, kind: l.kind, mm: mm };
        }),
      };
    });
    var has = summary(d).demoSum > 0;
    var note = String(d.note || '').trim();
    var body = { marks: marks, demolition_state: has ? 'yes' : d.state === 'none' ? 'none' : null };
    if (has && note) body.demolition_note = note;
    return body;
  }

  /** 사진 목록에 맞춘다 — 지운 사진의 선은 「치수만」 줄로 (치수는 남긴다), 고른 사진이 없으면 첫 사진 */
  function sync(draft, photos) {
    var ids = arr(photos).map(function (p) {
      return p.id;
    });
    draft.lines.forEach(function (l) {
      if (l.file && ids.indexOf(l.file) < 0) {
        l.file = null;
        l.a = l.b = null;
      }
    });
    if (ids.indexOf(draft.file) < 0) draft.file = ids[0] || '';
    return draft;
  }

  // ── 그림 ───────────────────────────────────────────
  /** 사진 한 장 + 그 위의 선 — lines = 그 사진의 선 (차례 = 번호), live = 긋는 중인 선 자리를 둔다 */
  function shotHtml(photo, lines, live) {
    var svg = lines
      .map(function (l) {
        return (
          '<line data-gc="' +
          (l.group % 4) +
          '" x1="' +
          pct(l.a[0]) +
          '" y1="' +
          pct(l.a[1]) +
          '" x2="' +
          pct(l.b[0]) +
          '" y2="' +
          pct(l.b[1]) +
          '" />'
        );
      })
      .join('');
    var pins = lines
      .map(function (l, i) {
        return (
          '<span class="mm-pin" data-gc="' +
          (l.group % 4) +
          '" style="left:' +
          pct((l.a[0] + l.b[0]) / 2) +
          '%;top:' +
          pct((l.a[1] + l.b[1]) / 2) +
          '%">' +
          (i + 1) +
          '</span>'
        );
      })
      .join('');
    return (
      '<div class="mm-shot' +
      (live ? ' is-live' : '') +
      '"' +
      (live ? ' data-mm="shot"' : '') +
      '><img src="' +
      esc(photo.url) +
      '" alt="' +
      esc(live ? TEXT.shot : TEXT.shotView) +
      '" draggable="false" /><svg class="mm-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">' +
      svg +
      (live ? '<line class="mm-tmp" data-mm="tmp" />' : '') +
      '</svg>' +
      pins +
      '</div>'
    );
  }

  function lineLabel(l) {
    return groupName(l.group) + ' · ' + KIND_LABEL[l.kind];
  }

  /** 줄 한 개 — 번호 · 종류 고르기 · 치수 · 지우기. i = draft.lines 안의 자리, n = 보이는 번호 */
  function rowHtml(l, i, n) {
    return (
      '<div class="mm-ln" data-gc="' +
      (l.group % 4) +
      '"><b>' +
      n +
      '</b><select data-mm="kind" data-i="' +
      i +
      '" aria-label="' +
      esc(TEXT.lineN + n + ' ' + TEXT.kind) +
      '">' +
      KINDS.map(function (k) {
        return (
          '<option value="' +
          k +
          '"' +
          (k === l.kind ? ' selected' : '') +
          '>' +
          esc(groupName(l.group) + ' · ' + KIND_LABEL[k]) +
          '</option>'
        );
      }).join('') +
      '</select><input type="number" inputmode="numeric" min="0" step="1" data-mm="mm" data-i="' +
      i +
      '" value="' +
      esc(l.mm) +
      '" placeholder="mm" aria-label="' +
      esc(TEXT.lineN + n + ' ' + TEXT.mm) +
      '" /><button type="button" class="pg-x mm-x" data-act="mk-del" data-i="' +
      i +
      '" aria-label="' +
      esc(TEXT.lineN + n + ' ' + TEXT.del) +
      '">✕</button></div>'
    );
  }

  /** 셈한 값 한 칸 — 벽마다 한 줄 + 철거 */
  function sumHtml(draft) {
    var s = summary(draft);
    var walls = s.groups
      .map(function (g) {
        return (
          '<li data-gc="' +
          (g.group % 4) +
          '"><b>' +
          esc(g.name) +
          '</b> ' +
          (g.length
            ? esc(mmText(g.length) + ' × ' + mmText(g.ceiling) + (g.depth ? ' · ' + TEXT.depth + ' ' + mmText(g.depth) : ''))
            : esc(TEXT.noLength))
        );
      })
      .join('</li>');
    var demo = s.demoSum
      ? '<b>' +
        esc(TEXT.demo) +
        '</b> ' +
        esc(
          Object.keys(DEMO_LABEL)
            .filter(function (k) {
              return s.demo[k];
            })
            .map(function (k) {
              return DEMO_LABEL[k] + ' ' + mmText(s.demo[k]);
            })
            .join(' + ') +
            ' ' +
            TEXT.demoAuto
        )
      : '<b>' + esc(TEXT.demo) + '</b> ' + esc(TEXT.demoNone);
    return (
      '<ul class="mm-sum-list">' +
      (walls ? walls + '</li>' : '') +
      '<li>' +
      demo +
      '</li></ul>'
    );
  }

  /** 철거 칸 — 철거 선이 있으면 메모, 없으면 미확정 · 없음 고르기 */
  function demoHtml(draft, busy) {
    if (summary(draft).demoSum > 0)
      return (
        '<label class="mk-input ps-field"><span>' +
        esc(TEXT.demoNote) +
        '</span><input type="text" data-mm="note" maxlength="' +
        NOTE_MAX +
        '" value="' +
        esc(draft.note) +
        '" /></label>'
      );
    var pick = function (v, label) {
      var on = draft.state === v;
      return (
        '<button type="button" class="mk-btn' +
        (on ? ' mk-btn--solid' : '') +
        '" data-act="mk-demo" data-v="' +
        v +
        '" aria-pressed="' +
        on +
        '"' +
        (busy ? ' disabled' : '') +
        '>' +
        esc(label) +
        '</button>'
      );
    };
    return (
      '<div class="rd-acts" role="group" aria-label="' +
      esc(TEXT.demo) +
      '">' +
      pick('', TEXT.demoPending) +
      pick('none', TEXT.demoNo) +
      '</div>'
    );
  }

  /**
   * 적는 칸. st = { draft, busy, err } · photos = 실측 단계에 올린 사진 [{ id, url }] · o = { canAdd 사진을 더 올릴 수 있나, uploading }
   * 사진 올리기 칸(input[data-ps="file"][data-key="measure"])은 한 건 창의 올리기가 듣는다.
   */
  function editHtml(st, photos, o) {
    var opt = obj(o);
    var list = arr(photos);
    var dr = sync(st.draft, list);
    var photo = list.filter(function (p) {
      return p.id === dr.file;
    })[0];
    var file = function (label, extra) {
      return (
        '<label class="mk-btn pg-file' +
        (opt.uploading ? ' is-busy' : '') +
        '"><input type="file" ' +
        extra +
        ' data-ps="file" data-key="measure"' +
        (opt.uploading || st.busy ? ' disabled' : '') +
        ' />' +
        esc(label) +
        '</label>'
      );
    };
    var adds =
      opt.canAdd && list.length < PHOTOS_MAX
        ? '<div class="rd-acts">' +
          file(TEXT.camera, 'accept="image/*" capture="environment"') +
          file(TEXT.album, 'accept="image/jpeg,image/png" multiple') +
          '</div>'
        : '';
    var count = function (id) {
      return dr.lines.filter(function (l) {
        return l.file === id;
      }).length;
    };
    var thumbs = list.length
      ? '<ul class="mm-photos" aria-label="' +
        esc(TEXT.photos) +
        '">' +
        list
          .map(function (p, i) {
            var n = count(p.id);
            return (
              '<li><button type="button" data-act="mk-photo" data-id="' +
              esc(p.id) +
              '" aria-pressed="' +
              (p.id === dr.file) +
              '" aria-label="' +
              esc(TEXT.photos + ' ' + (i + 1) + (n ? ' · ' + TEXT.lineN + n : '')) +
              '"><img src="' +
              esc(p.url) +
              '" alt="" loading="lazy" />' +
              (n ? '<span class="mm-n">' + n + '</span>' : '') +
              '</button></li>'
            );
          })
          .join('') +
        '</ul>'
      : '<p class="pg-empty">' + esc(TEXT.noPhoto) + '</p>';
    var chips =
      '<div class="mm-groups" role="group" aria-label="' +
      esc(TEXT.groups) +
      '">' +
      Array.from({ length: dr.groups }, function (_, g) {
        return (
          '<button type="button" class="pj-chip mm-chip" data-gc="' +
          (g % 4) +
          '" data-act="mk-group" data-g="' +
          g +
          '" aria-pressed="' +
          (g === dr.cur) +
          '">' +
          esc(groupName(g)) +
          '</button>'
        );
      }).join('') +
      (dr.groups < GROUPS_MAX
        ? '<button type="button" class="pj-chip mm-chip" data-act="mk-group-add">' + esc(TEXT.groupAdd) + '</button>'
        : '') +
      '</div>';
    var n = 0;
    var mine = [];
    var bare = [];
    dr.lines.forEach(function (l, i) {
      if (!l.file) bare.push(rowHtml(l, i, bare.length + 1));
      else if (photo && l.file === photo.id) mine.push(rowHtml(l, i, ++n));
    });
    var onPhoto = photo
      ? dr.lines.filter(function (l) {
          return l.file === photo.id;
        })
      : [];
    return (
      '<div class="mm" data-ps="mm" data-no-swipe><p class="mk-note">' +
      esc(TEXT.lead) +
      '</p>' +
      adds +
      thumbs +
      chips +
      (photo
        ? shotHtml(photo, onPhoto, true) +
          '<div class="mm-lines" data-mm="lines" aria-label="' +
          esc(TEXT.lines) +
          '">' +
          (mine.length ? mine.join('') : '<p class="mk-note">' + esc(TEXT.noLines) + '</p>') +
          (onPhoto.length >= LINES_MAX ? '<p class="mk-note">' + esc(TEXT.full) + '</p>' : '') +
          '</div>'
        : '') +
      (bare.length ? '<p class="mk-note">' + esc(TEXT.bare) + '</p><div class="mm-lines" data-mm="bare">' + bare.join('') + '</div>' : '') +
      '<div class="rd-acts"><button type="button" class="mk-btn" data-act="mk-bare"' +
      (bare.length >= LINES_MAX ? ' disabled' : '') +
      '>' +
      esc(TEXT.bareAdd) +
      '</button></div><div class="mm-sum" data-mm="sum" aria-label="' +
      esc(TEXT.sum) +
      '">' +
      sumHtml(dr) +
      '</div><div data-mm="demo">' +
      demoHtml(dr, st.busy) +
      '</div>' +
      (st.err ? '<p class="mk-error" role="alert">' + esc(st.err) + '</p>' : '') +
      '<div class="rd-acts"><button type="button" class="mk-btn mk-btn--solid" data-act="mk-save"' +
      (st.busy ? ' disabled' : '') +
      '>' +
      esc(TEXT.save) +
      '</button><button type="button" class="mk-btn" data-act="mk-cancel"' +
      (st.busy ? ' disabled' : '') +
      '>' +
      esc(TEXT.cancel) +
      '</button></div></div>'
    );
  }

  /** 보기 — 선을 그은 사진마다 사진 + 선 + 줄 글 (읽기만). 선이 없으면 빈 글자 */
  function viewHtml(marks, photos) {
    var by = {};
    arr(photos).forEach(function (p) {
      if (p && typeof p.id === 'string' && typeof p.url === 'string' && /^https:\/\//.test(p.url)) by[p.id] = p;
    });
    return arr(marks)
      .map(function (e) {
        var p = by[obj(e).file];
        var lines = arr(obj(e).lines).filter(function (l) {
          return l && Number.isInteger(l.group) && KIND_LABEL[l.kind] && isPoint(l.a) && isPoint(l.b);
        });
        if (!p || !lines.length) return '';
        return (
          '<figure class="mm-fig">' +
          shotHtml(p, lines, false) +
          '<figcaption><ol>' +
          lines
            .map(function (l) {
              return (
                '<li data-gc="' +
                (l.group % 4) +
                '">' +
                esc(lineLabel(l) + ' ' + mmText(l.mm)) +
                '</li>'
              );
            })
            .join('') +
          '</ol></figcaption></figure>'
        );
      })
      .join('');
  }

  // ── 손잡이 ─────────────────────────────────────────
  /** 단추 — 다뤘으면 true (부르는 쪽이 다시 그린다). 저장 · 그만은 부르는 쪽이 한다 */
  function act(st, name, btn) {
    var dr = st.draft;
    var i = Number(btn && btn.getAttribute('data-i'));
    if (name === 'mk-photo') dr.file = btn.getAttribute('data-id') || '';
    else if (name === 'mk-group') dr.cur = Math.max(0, Math.min(dr.groups - 1, Number(btn.getAttribute('data-g')) || 0));
    else if (name === 'mk-group-add') {
      if (dr.groups >= GROUPS_MAX) return false;
      dr.cur = dr.groups++;
    } else if (name === 'mk-del') {
      if (!dr.lines[i]) return false;
      dr.lines.splice(i, 1);
    } else if (name === 'mk-bare')
      dr.lines.push({ file: null, group: dr.cur, kind: 'length', mm: '', a: null, b: null });
    else if (name === 'mk-demo') dr.state = btn.getAttribute('data-v') === 'none' ? 'none' : '';
    else return false;
    return true;
  }

  /**
   * 글 칸 · 종류 고르기 — 값만 바꾸고 셈한 값 칸만 다시 그린다 (적는 칸의 초점을 지킨다).
   * 철거 선이 생기거나 없어지면 철거 칸의 모양이 바뀌므로 true 를 돌려준다 (부르는 쪽이 다시 그린다).
   */
  function input(st, el, root) {
    var f = el && el.getAttribute ? el.getAttribute('data-mm') : '';
    var dr = st.draft;
    if (f === 'note') {
      dr.note = String(el.value || '').slice(0, NOTE_MAX);
      return false;
    }
    var l = dr.lines[Number(el.getAttribute('data-i'))];
    if (!l || (f !== 'mm' && f !== 'kind')) return false;
    var before = summary(dr).demoSum > 0;
    if (f === 'mm') l.mm = String(el.value || '');
    else if (KINDS.indexOf(el.value) >= 0) l.kind = el.value;
    var sum = root && root.querySelector ? root.querySelector('[data-mm="sum"]') : null;
    if (sum) sum.innerHTML = sumHtml(dr);
    return before !== summary(dr).demoSum > 0;
  }

  /**
   * 사진 위에 선 긋기 — node 안의 [data-mm="shot"] 에서 끈다. get() = 지금 적는 상태(없으면 null), done(line) = 선이 하나 생겼다.
   * 끄는 동안 점선이 손가락을 1:1 로 따라간다 (움직임 없음). 가로로 길면 「벽 길이」, 세로로 길면 「천장 높이」로 시작한다.
   * → 손잡이를 떼는 함수
   */
  function draw(node, get, done) {
    var d = null;
    function at(e, shot) {
      var r = shot.getBoundingClientRect();
      var w = r.width || 1;
      var h = r.height || 1;
      var unit = function (v) {
        return Math.round(Math.max(0, Math.min(1, v)) * 10000) / 10000; // 서버가 받는 자리수
      };
      return [unit((e.clientX - r.left) / w), unit((e.clientY - r.top) / h)];
    }
    function tmp(a, b) {
      var t = d && d.shot.querySelector('[data-mm="tmp"]');
      if (!t) return;
      t.setAttribute('data-gc', String(d.gc));
      t.setAttribute('x1', pct(a[0]));
      t.setAttribute('y1', pct(a[1]));
      t.setAttribute('x2', pct(b[0]));
      t.setAttribute('y2', pct(b[1]));
    }
    function down(e) {
      var shot = e.target && e.target.closest ? e.target.closest('[data-mm="shot"]') : null;
      var st = get();
      if (!shot || !st || st.busy || e.button) return;
      var dr = st.draft;
      var n = dr.lines.filter(function (l) {
        return l.file === dr.file;
      }).length;
      if (!dr.file || n >= LINES_MAX) return;
      d = { shot: shot, a: at(e, shot), b: null, id: e.pointerId, gc: dr.cur % 4 };
      try {
        if (shot.setPointerCapture && e.pointerId !== undefined) shot.setPointerCapture(e.pointerId);
      } catch {
        // 잡지 못해도 긋는다
      }
      e.preventDefault();
    }
    function move(e) {
      if (!d || (e.pointerId !== undefined && e.pointerId !== d.id)) return;
      d.b = at(e, d.shot);
      tmp(d.a, d.b);
    }
    function up(e) {
      if (!d || (e.pointerId !== undefined && e.pointerId !== d.id)) return;
      var q = d;
      d = null;
      var st = get();
      var r = q.shot.getBoundingClientRect();
      var dx = q.b ? (q.b[0] - q.a[0]) * (r.width || 1) : 0;
      var dy = q.b ? (q.b[1] - q.a[1]) * (r.height || 1) : 0;
      var t = q.shot.querySelector('[data-mm="tmp"]');
      if (t) ['x1', 'y1', 'x2', 'y2'].forEach(function (k) {
        t.removeAttribute(k);
      });
      if (!st || e.type === 'pointercancel' || Math.sqrt(dx * dx + dy * dy) < MIN_DRAG) return;
      var dr = st.draft;
      var line = {
        file: dr.file,
        group: dr.cur,
        kind: Math.abs(dx) >= Math.abs(dy) ? 'length' : 'ceiling',
        mm: '',
        a: q.a,
        b: q.b,
      };
      dr.lines.push(line);
      done(line);
    }
    node.addEventListener('pointerdown', down);
    node.addEventListener('pointermove', move);
    node.addEventListener('pointerup', up);
    node.addEventListener('pointercancel', up);
    return function () {
      node.removeEventListener('pointerdown', down);
      node.removeEventListener('pointermove', move);
      node.removeEventListener('pointerup', up);
      node.removeEventListener('pointercancel', up);
    };
  }

  window.SeganMeasureMarks = {
    KINDS: KINDS,
    KIND_LABEL: KIND_LABEL,
    GROUPS_MAX: GROUPS_MAX,
    LINES_MAX: LINES_MAX,
    TEXT: TEXT,
    groupName: groupName,
    draftOf: draftOf,
    bodyOf: bodyOf,
    summary: summary,
    sync: sync,
    editHtml: editHtml,
    viewHtml: viewHtml,
    act: act,
    input: input,
    draw: draw,
  };
})();
