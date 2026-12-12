/* ============================================================
   segan/flow-switch.js — 새 흐름 스위치 (기기마다)

   2026-12-12 대표님 「스위치 달고 올리기」 — 업무 흐름 개편을 켠 기기에서만 쓴다.
     켜기: 주소 끝에 ?flow=on (me.html?flow=on) · 끄기: ?flow=off
     값은 이 기기 브라우저에만 남는다. 다른 직원 기기는 그대로다.
   쓰는 곳: segan/project-sheet.js 의 canOpenAt (목록 줄에서 서류를 그 장으로 열기)
   ============================================================ */
/* global window */
(function () {
  'use strict';

  var KEY = 'segan.flow.v2';

  function read() {
    try {
      var m = /[?&]flow=(on|off)\b/.exec(String(window.location.search || ''));
      if (m) {
        if (m[1] === 'on') window.localStorage.setItem(KEY, '1');
        else window.localStorage.removeItem(KEY);
      }
    } catch {
      // 저장소를 못 쓰면 스위치는 꺼진 채다
    }
  }

  function on() {
    try {
      return window.localStorage.getItem(KEY) === '1';
    } catch {
      return false;
    }
  }

  read();
  window.SeganFlow = { on: on };
})();
