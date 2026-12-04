/* ============================================================
   segan/house-data.js — 공간 맵 (시안) 의 정해 둔 자료

   대표님 계획서 「세간AI 연출컷 계획」 2. 공간 맵 화면 — 7. 개발 순서 2 「공간 맵 화면 단독 제작 (가짜 데이터로)」.
   공간 열 가지와 공간마다 미리 켜는 품목 후보는 퓨전 관문과 같다
   (workers/generate-api/src/fusion-gate.js GATE_SPACES — 시험 __tests__/segan-house.test.js 가 같은지 지킨다).
   품목 후보는 잠정이다 — 정본에 없다. 이 화면은 보여 주기만 한다.

   기본 여섯 (2026-12-02 대표님 「공간을 선택, 추가, 제거 할 수 있도록 했으면 좋겠음. 확실한 공간은 기본적으로」):
     주방 · 드레스룸 · 큰방 · 작은방 · 서재 · 현관
   2026-12-03 대표님 「아이방, 거실, 세탁실, 기타 까지 추가」 — 더하기로 고른다.
   2026-12-04 대표님 이름 답(answers/names): 품목 서재 → 책장 · 사무실 → 책상장 · 침실 → 헤드보드장,
     「사무실」은 공간으로(더하기로 고른다, 후보 책상장 · 책장 · 수납장).
   2026-12-04 대표님 정할 것 답(answers/house): 큰방에 수납장 · 공간 1 ~ 10개 · 이름 고치기 ·
     지워도 그림은 「내 연출컷」에 · 다시 퓨전은 1회 값 · 한 공간이라도 끝나면 집 전체 보기.
   ============================================================ */
/* global window */
(function () {
  'use strict';

  var SPACES = {
    kitchen: { label: '주방', categories: ['sink', 'island', 'fridge'] },
    living: { label: '거실', categories: ['storage', 'study'] },
    bedroom_main: { label: '큰방', categories: ['wardrobe', 'bedroom', 'vanity', 'storage'] },
    bedroom_small: { label: '작은방', categories: ['wardrobe', 'bedroom', 'vanity'] },
    kids: { label: '아이방', categories: ['wardrobe', 'study', 'storage'] },
    dressroom: { label: '드레스룸', categories: ['wardrobe', 'vanity'] },
    study: { label: '서재', categories: ['study', 'office'] },
    office: { label: '사무실', categories: ['office', 'study', 'storage'] },
    laundry: { label: '세탁실', categories: ['storage'] },
    entrance: { label: '현관', categories: ['shoe'] },
    other: { label: '기타', categories: [] },
  };

  // 연출컷 품목 이름 (segan/make.js ITEMS 와 같은 글)
  var CATEGORY_LABELS = {
    sink: '싱크대',
    island: '아일랜드',
    wardrobe: '붙박이장',
    storage: '수납장',
    fridge: '냉장고장',
    vanity: '화장대',
    shoe: '신발장',
    office: '책상장',
    study: '책장',
    bedroom: '헤드보드장',
  };

  window.SeganHouseData = {
    SPACES: SPACES,
    ORDER: Object.keys(SPACES),
    DEFAULT: ['kitchen', 'dressroom', 'bedroom_main', 'bedroom_small', 'study', 'entrance'],
    CATEGORY_LABELS: CATEGORY_LABELS,
    MIN: 1, // 2026-12-04 대표님 「1 ~ 10」 — 주방 하나만 해도 된다 (1개 = 점 · 2개 = 선)
    MAX: 10, // 계획서의 가장 큰 예 「10개 = 십각형」
    NAME_MAX: 20, // 고객이 고치는 공간 이름 (「아들 방」 「손님 방」)
    VARIANTS: 3, // 퓨전 한 번에 1안 + 색 바꿈 2 · 3안 (2026-12-02 대표님)
  };
})();
