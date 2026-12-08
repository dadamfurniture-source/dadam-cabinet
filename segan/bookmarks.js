/* ============================================================
   segan/bookmarks.js — 책갈피 막대 (2026-12-08 대표님 「프로젝트 메뉴를 책갈피 형식으로」)

   서류철의 색인 책갈피처럼 — 장마다 책갈피 하나, 지금 장의 책갈피만 종이(화면 바탕)와 이어진다.
   이 파일은 막대만 그린다: 무엇이 장인지 · 누르면 어디로 가는지는 부르는 화면이 정한다
   (마이페이지 프로젝트 관리 = segan/me.js). 좌우 넘김은 segan/motion.js pager 가 하고, 넘기는 만큼
   표시(.bm-mark)를 옆으로 옮기는 것만 여기서 한다 (mark).

   SeganBookmarks.bar(nav, { pick(key, index, event) }) → {
     set(tabs, current, still)
                          tabs = [{ key, label, href, count, end }] — end = 막대 끝의 작은 책갈피 (넘김 차례에 들지 않는다)
                          count 는 수 · null(모름 — 비운다). 글이 바뀔 때만 다시 그린다 (누른 책갈피의 초점을 지킨다)
                          still = 표시는 그대로 둔다 (넘기는 중 — 표시는 넘김이 옮긴다)
     mark(p)              표시 자리 — 넘김 차례의 소수 번호 (1.5 = 둘째와 셋째 사이). 가장 가까운 책갈피가 지금 장
     keys()               넘김 차례의 key 들
     index()              지금 장의 넘김 차례 번호 (끝 책갈피 · 없으면 -1)
   }
   표시는 transform 만 움직인다 (자리 = translate, 너비 = scaleX — 채운 네모라 늘려도 모양이 같다).
   수는 지난 값 → 새 값으로 굴린다 (segan/motion.js roll).
   ============================================================ */
/* global window */
(function () {
  'use strict';

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function whole(v) {
    return String(Math.round(v));
  }

  function tabHtml(t, on) {
    return (
      '<a class="bm-tab' +
      (t.end ? ' bm-tab-end' : '') +
      '" href="' +
      esc(t.href || '#') +
      '" data-bm="' +
      esc(t.key) +
      '"' +
      (on ? ' aria-current="page"' : '') +
      '><span class="bm-label">' +
      esc(t.label) +
      '</span>' +
      (t.end ? '' : '<span class="bm-n" data-bm-n></span>') +
      '</a>'
    );
  }

  function bar(nav, opts) {
    var o = opts || {};
    var S = { tabs: [], current: '', shape: '' };

    function els() {
      return [].slice.call(nav.querySelectorAll('.bm-tab:not(.bm-tab-end)'));
    }

    function keys() {
      return S.tabs
        .filter(function (t) {
          return !t.end;
        })
        .map(function (t) {
          return t.key;
        });
    }

    function index() {
      return keys().indexOf(S.current);
    }

    /** 수 — 모르면 비우고, 바뀌면 굴린다 */
    function counts() {
      var M = window.SeganMotion;
      S.tabs.forEach(function (t) {
        if (t.end) return;
        var a = nav.querySelector('.bm-tab[data-bm="' + t.key + '"]');
        var el = a ? a.querySelector('[data-bm-n]') : null;
        if (!el) return;
        var text = t.count == null ? '' : String(t.count);
        var was = el.getAttribute('data-n');
        if (was === text) return;
        el.setAttribute('data-n', text);
        if (M && typeof M.roll === 'function' && text && was) M.roll(el, Number(was), Number(text), whole);
        else el.textContent = text;
      });
    }

    /** 표시 — p 번째(소수) 책갈피 자리 · 너비로. 가장 가까운 책갈피를 지금 장으로 밝힌다 */
    function mark(p) {
      var list = els();
      var mk = nav.querySelector('.bm-mark');
      if (!list.length || !mk) return;
      var end = S.tabs.some(function (t) {
        return t.end && t.key === S.current;
      });
      if (!(p >= 0) || end) {
        // 넘김 차례 밖의 장(막대 끝 책갈피) — 표시를 감춘다
        mk.style.opacity = '0';
        return;
      }
      p = Math.max(0, Math.min(list.length - 1, p));
      var a = list[Math.floor(p)];
      var b = list[Math.min(list.length - 1, Math.floor(p) + 1)];
      var f = p - Math.floor(p);
      var near = Math.round(p);
      list.forEach(function (el, i) {
        if (i === near) el.setAttribute('aria-current', 'page');
        else el.removeAttribute('aria-current');
      });
      if (!a.offsetWidth) return; // 아직 그려지지 않았다 (감춘 칸)
      var left = a.offsetLeft + (b.offsetLeft - a.offsetLeft) * f;
      var w = a.offsetWidth + (b.offsetWidth - a.offsetWidth) * f;
      mk.style.opacity = '';
      mk.style.transform = 'translate3d(' + left.toFixed(1) + 'px,0,0) scaleX(' + w.toFixed(1) + ')';
      // 표시가 막대 가운데에 오게 막대를 옆으로 민다 (책갈피가 화면보다 길 때)
      if (nav.scrollWidth > nav.clientWidth + 1) nav.scrollLeft = left + w / 2 - nav.clientWidth / 2;
    }

    function set(tabs, current, still) {
      S.tabs = (tabs || []).filter(function (t) {
        return t && t.key && t.label;
      });
      S.current = current || '';
      var shape = S.tabs
        .map(function (t) {
          return [t.key, t.label, t.href || '', t.end ? 1 : 0].join('\u0001');
        })
        .join('\u0002');
      if (shape !== S.shape) {
        S.shape = shape;
        nav.innerHTML =
          '<div class="bm-in"><span class="bm-mark" aria-hidden="true"></span>' +
          S.tabs
            .map(function (t) {
              return tabHtml(t, t.key === S.current);
            })
            .join('') +
          '</div>';
      }
      [].forEach.call(nav.querySelectorAll('.bm-tab'), function (a) {
        if (a.getAttribute('data-bm') === S.current) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
      });
      counts();
      if (!still) mark(index());
    }

    function onClick(e) {
      var a = e.target && e.target.closest ? e.target.closest('.bm-tab') : null;
      if (!a || !nav.contains(a)) return;
      // 새 탭 · 다른 단추로 누르면 브라우저에 맡긴다
      if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      var key = a.getAttribute('data-bm');
      if (typeof o.pick === 'function') o.pick(key, keys().indexOf(key), e);
    }

    // 손잡이는 하나만 (같은 막대를 다시 만들어도 겹치지 않게)
    if (nav.__bmClick) nav.removeEventListener('click', nav.__bmClick);
    nav.__bmClick = onClick;
    nav.addEventListener('click', onClick);

    return { set: set, mark: mark, keys: keys, index: index };
  }

  window.SeganBookmarks = { bar: bar };
})();
