/* ============================================================
   segan/make.js — 만들기 탭, 진행 단계 6칸:
     1 사진 → 2 품목 → 3 참고 사진 → 4 생성 → 5 견적서 → 6 상담 신청
   화면 단계는 넷이다 (주소 # — photo · kind · refs · result). 4 생성 · 5 견적서는 결과 화면 안에서 차례로 켜지고
   (진행 → 완료 + 예상 견적서), 6 상담 신청은 consult.html?g=<id> 로 간다 (결과의 「상담 신청」 버튼과 같다).
   업체 계정(다담 공장 · Manager · Expert · Agent 협력업체 구성원)에게는 6 이 「프로젝트」다 (2026-12-07 대표님) —
   결과의 단추도 「상담 신청」 대신 「프로젝트로 잇기」(segan/render-attach.js 시트: 연출컷 완성 컷 + 현장 사진을
   내 프로젝트 상담 단계 사진으로). 가르는 값은 지갑(my_credit_wallet)의 scope · plan · usable — S.route.
   지갑을 읽기 전(wait)에는 두 단추 다 감추고, 못 읽었거나 본사(platform) · Standard · 고객이면 「상담 신청」.

   생성 백엔드는 ai-design.html 이 쓰는 그대로다 (generate-api: POST /api/generate → 202, GET 으로 읽기).
   품목 · 냉장고 값도 ai-design.html 과 같은 목록이다 (시험이 둘을 비교한다).
   새 API 칸 · 품목 · 선택지를 만들지 않는다.

   ② 요청 · AI 상담 (2026-11-21 대표님 — 스타일 · 도어 색 · 치수 · 설비 칸을 뺐다. 그 값은 워커 기본값 · 자동 인식):
     로그인하면 상담 단추 없이 AI 첫 질문(chatOpener, 화면 글 — 바로 뜬다)과 입력 칸이 보이고, 고객은 답만 한다(11-21 대표님).
     답마다 POST /api/chat (app:true · 긴 변 512 로 줄인 방 사진) 이 다음 질문을 준다. 「정리하기」 → POST /api/chat/brief
     → 「연출컷 참고 내용」 칸(고칠 수 있다). 로그인 전에는 「원하는 연출」 글 칸만 (로그인하면 그 글이 첫 답 칸에 들어간다).
     정리본은 서버가 마이페이지 「AI 상담 기록」(me.html#consult-notes, DB 0081)에 적는다 — 상담마다 열쇠(noteKey, uuid)를
     만들어 보내고, 같은 상담에서 다시 정리하면 같은 줄을 고친다(11-23 대표님 「정리본 자동저장」).
     「상담 내용 초기화」 단추 · 다시 만들기(다른 사진으로 · 사진 다시 선택) · 생성 시작 때 상담 · 참고 내용을 비운다
     (11-23 대표님 「다시 진행하니 이전 상담 내역이 그대로 남아 있다 — 다시 시도하면 초기화」).
     생성 본문 customer_request = 참고 내용 (없으면 적은 글 · 고객 답). 정리 때 AI 가 목록 안에서 고른 도어 색 · 스타일은
     door_color · design_style 로 싣고, 고객이 참고 내용을 고치면 버린다 (글이 FINISH 줄보다 앞선다 — 워커 프롬프트).
     상담은 로그인한 고객만 — 로그인 전에는 사진이 이 기기 밖으로 나가지 않는다.

   ① 사진 — 고른 사진은 칸 안에 원본 전체가 보이게 그린다(전체 보기, 기본). 채워 보기는 보기만 바꾼다 —
   올리는 사진은 자르지 않는다 (긴 변 1600 JPEG 로 줄이기만 한다, ai-design.html 과 같다).

   ③ 참고 사진 (고르지 않아도 된다) — 단계 안 좌우로 넘기는 시공사례 줄에서 최대 5장 (워커 MAX_REFS 와 같다).
   2026-12-08 대표님 「고르기 버튼 만들지 말고 바로 고를 수 있게」 — 시트 대신 줄을 바로 보인다:
     시공사례  collection_posts (AI 연출컷 source 'ai_render' 는 뺀다 — ai-design.html loadGallery 와 같다) + 자체 시공
               사진(segan/collection.js STATIC 과 같은 목록). 고른 품목의 사례가 있으면 그것만, 없으면 전체
     좋아요    따로 칸을 두지 않는다(2026-12-09 대표님) — 내가 시공사례에서 ♡ 를 누른 사진(RPC collection_my_likes,
               로그인한 사람만)은 시공사례 줄의 그 사진에 붉은 하트로 보인다.
               예전에 담아 둔 테마(t:) 사진은 그대로 보낸다(역할 'theme')
   보낼 때 사진을 받아 방 사진처럼 긴 변 1600 JPEG 로 줄여 reference_images 로 싣는다 (ai-design.html run() 과 같은 모양):
     { base64, mimeType, role: 'style'(시공사례) | 'theme'(테마), note?(테마 설명 — 테마일 때만) }
   못 받은 사진은 빼고 만든다 (그렇다고 알린다). 크레딧은 그대로 한 번 단가다.
   고른 것은 이 기기(sessionStorage)에 id · 주소 · 이름만 담는다 — 그림 자료는 담지 않는다.
   ?ref=<시공사례 id> (또는 ?refs=a,b — 자체 시공 사진은 파일 이름, 예: kitchen-n1-1) 로 열면 그 사진을 미리 담는다.

   결과(./?g=<id>#result)가 연출컷 결과 화면 하나다 — 방금 만든 것도, 내 연출컷 목록(renders.html)에서
   연 것도 여기서 본다. 이 화면에 있는 관리 (같은 호출 · 같은 글, my-designs.html 과 같다):
     공유 링크  새로 만들지 않는다 (2026-12-07 대표님 — 위 막대 「공유」 · 「공유 링크 만들기」 · 「다시 생성」을 뺐다).
                이미 보낸 링크가 살아 있는 연출컷에만 「공유 중 · 날짜 까지」와 「공유 중단」
                (DELETE /api/generate/:id/share) 이 보인다 — 보낸 링크를 끌 길은 남긴다
     시공사례   collection_posts (본인 · source ai_render) 가 있으면 「시공사례에서 내리기」 — 가운데 창으로 묻고
                행을 먼저 지우고 collection 버킷 파일을 지운다
     학습 동의  이 화면에 없다 — 설정(segan/settings.js 「사진 AI 학습 · 품질 검증」)에서 켜고 끈다.
                연출컷의 generations.consent_training 은 만들 때 회원 동의에 따라 정해진다 (workers/generate-api)
     삭제       이 화면에 없다 — 내 연출컷 목록(segan/renders.js)의 줄마다 있다 (2026-12-07 대표님)
     내려받기   받기 직전에 서명 URL 을 다시 확인한다 (js/storage-urls.js)
   만들지 못한 연출컷(실패 · 12분 넘게 멈춘 잡)은 크레딧을 돌려드린다는 안내를 붙인다.
   로그인 없이 결과 주소를 열면 로그인으로 보내고, 로그인하면 같은 결과 주소로 돌아온다.

   로그인 문 — 누구나 사진 · 품목 · 참고 사진을 고를 수 있다. 크레딧을 쓰는 버튼(연출컷 생성)을 누를 때
   로그인이 없으면, 사진과 고른 값을 이 기기(sessionStorage)에만 담고 기존 login.html 로 보낸다
   (돌아올 곳 = 이 페이지). 돌아오면 같은 단계 · 같은 사진 · 같은 선택으로 되살리고, 그 생성을 바로 이어 간다
   (2026-11-23 대표님 「견본 체험 + 바로 이어 만들기」 — 로그인하러 갈 때 표지 RESUME_KEY 를 남기고, 돌아오면
   먼저 지운 뒤 세션 · 사진이 있고 ?g= 가 없을 때만 한 번. 30분이 지났거나 사진을 담지 못했거나 새 탭에서
   로그인했으면 예전처럼 다시 한 번 누른다). 로그인 전에는 아무것도 올리지 않는다.
   담아 둔 사진은 생성이 시작되면, 또는 사진을 버리면(다시 선택) 지운다.

   쓰는 페이지: segan/make.html (data-tab="make")
   의존: js/config.js · supabase-js (없으면 로그인 안 된 것으로 본다)
   ============================================================ */
/* global window, document, location, history, sessionStorage, FileReader, Image, URL, URLSearchParams, atob, fetch, setTimeout, CustomEvent, Blob, File */
(function () {
  'use strict';

  // ── 정본 — ai-design.html 과 같은 값 ─────────────────────
  // 화면 라벨 → 생성 API 카테고리 (worker prompts.js CATEGORIES 키와 1:1)
  var KINDS = [
    { key: 'sink', label: '싱크대' },
    { key: 'island', label: '아일랜드' },
    { key: 'wardrobe', label: '붙박이장' },
    { key: 'storage', label: '수납장' },
    { key: 'fridge', label: '냉장고장' },
    { key: 'vanity', label: '화장대' },
    { key: 'shoe', label: '신발장' },
    // 2026-12-04 대표님: 공간과 품목을 나눈다 — 서재 → 책장 · 사무실 → 책상장 · 침실 → 헤드보드장 (앱 전체, 그림 지시문의 prompts.js CATEGORIES.label 은 그대로)
    { key: 'office', label: '책상장' },
    { key: 'study', label: '책장' },
    { key: 'bedroom', label: '헤드보드장' },
  ];
  // ai-design.html #style — 고르는 칸은 뺐다(2026-11-21). 상담 정리가 고른 값 · 옛 결과 이름(consult.js)에 쓴다
  var STYLES = [
    { value: 'modern-minimal', label: '모던 미니멀' },
    { value: 'scandinavian', label: '스칸디나비안' },
    { value: 'industrial', label: '인더스트리얼' },
    { value: 'classic', label: '클래식' },
    { value: 'luxury', label: '럭셔리' },
  ];
  // ai-design.html #doorColor — 고르는 칸은 뺐다(2026-11-21). 상담 정리가 고른 값 · 옛 결과 이름(consult.js)에 쓴다
  var DOORS = [
    { value: 'white', label: '화이트' },
    { value: 'cream', label: '크림' },
    { value: 'light grey', label: '라이트 그레이' },
    { value: 'greige', label: '그레이지' },
    { value: 'oak woodgrain', label: '오크' },
    { value: 'walnut woodgrain', label: '월넛' },
    { value: 'charcoal', label: '차콜' },
  ];
  // ai-design.html #fBrand · #fPos
  var FRIDGE_BRANDS = [
    { value: 'samsung', label: '삼성' },
    { value: 'lg', label: 'LG' },
  ];
  var FRIDGE_POS = [
    { value: 'left', label: '좌측' },
    { value: 'right', label: '우측' },
  ];
  // ③ 시공사례를 고른 품목으로 거를 때 쓰는 collection_posts.category (ai-design.html KINDS[].collection 과 같다)
  var CASE_KINDS = {
    sink: ['kitchen'],
    island: ['kitchen'],
    wardrobe: ['builtin'],
    storage: ['storage'],
    fridge: ['kitchen'],
    vanity: ['interior'],
    shoe: ['builtin'],
    office: ['other'],
    study: ['other'],
    bedroom: ['builtin'],
  };
  // AI 연출 사진 — segan/collection.js STATIC 과 같은 사진 · 차례 (app/portfolio/luxe-manifest.json). 칸 이름은 품목 · 문 색
  var CASE_STATIC = [
    {
      image_url: '../app/portfolio/mix-32.jpg',
      label: 'ㄱ자 주방 · 웨이비 그레이 · 네이처 오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-33.jpg',
      label: '안방 붙박이장 · 글로시 아이보리 · 피넛오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-34.jpg',
      label: '거실 TV장 · 글로시 펄 다크그레이 · 코임브라',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-35.jpg',
      label: '아일랜드 주방 · HW1077 · 매트 펄 블랙',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-36.jpg',
      label: '드레스룸 · 웨이브 화이트 · 던 오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-37.jpg',
      label: '아트월 수납장 · 콘크리트 화이트 · 소프트월넛',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-38.jpg',
      label: '11자 주방 · 글로시 브라운 · 세이 메이플',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-39.jpg',
      label: '오픈 드레스룸 · 팔라디나 · 오크딥',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-40.jpg',
      label: '홈바장 · 리치 펄 라이트그레이',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-41.jpg',
      label: 'ㄷ자 주방 · 글로시 코튼블루 · 프렌치오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-42.jpg',
      label: '현관 신발장 · 레더 모카 · 프리스틴오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-43.jpg',
      label: '거실 수납장 · 페일그레이 (항균) · 카타니아 오크',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-44.jpg',
      label: '일자형 주방 · 매트 코타화이트 · 카카오월넛',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-45.jpg',
      label: '중문 신발장 · 매트 브라운 · 윈체스터월넛',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-46.jpg',
      label: '윈도우 벤치 수납장 · 리치 펄 화이트 · 세이오크',
      category: 'interior',
    },
    {
      image_url: '../app/portfolio/mix-47.jpg',
      label: '냉장고장 · 세라믹 문 그레이 · 오크마일드',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-48.jpg',
      label: '아이방 붙박이장 · 매트 펄 다크그레이 · 밤부',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-49.jpg',
      label: '거실 벽면 책장 · 아라베스카토 · 슈가엘름',
      category: 'other',
    },
    {
      image_url: '../app/portfolio/mix-50.jpg',
      label: '홈카페장 · 아크 플랫화이트 · 브릭월넛',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-51.jpg',
      label: '침실 헤드보드장 · 메탈 쉐도우 그라파이트',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-52.jpg',
      label: '서재 책장 · 화이트 유광 · 피넛오크',
      category: 'other',
    },
    {
      image_url: '../app/portfolio/mix-53.jpg',
      label: '다이닝 그릇장 · 아크 미드나잇그레이 · 코임브라',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-54.jpg',
      label: '복도 붙박이 수납장 · 세라믹 문 퍼시픽 · 그레이쉬 오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-55.jpg',
      label: '공부방 책상장 · HW1081 · 매트 펄 블랙',
      category: 'other',
    },
    {
      image_url: '../app/portfolio/mix-56.jpg',
      label: '팬트리장 · 글로시 캐시미어 · 소프트월넛',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-57.jpg',
      label: '알파룸 수납장 · 스톤 블랙 · 세이 메이플',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-58.jpg',
      label: '재택 작업실 · 헤어라인 그레이 · 오크딥',
      category: 'other',
    },
    {
      image_url: '../app/portfolio/mix-59.jpg',
      label: '아일랜드 식탁 주방 · 매트 라이트그레이 · 몽블랑 체스넛',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-60.jpg',
      label: '슬라이딩 붙박이장 · 매트 듀이클라우드 · 프렌치오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-61.jpg',
      label: '진열 수납장 · 웨이브 그레이 · 프리스틴오크',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-62.jpg',
      label: '다용도실 수납장 · 메탈 헤어라인 · 카타니아 오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-63.jpg',
      label: '게스트룸 붙박이장 · 글로시 라이트그레이 · 카카오월넛',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-64.jpg',
      label: '수납 벤치장 · 글로시 펄 화이트 · 윈체스터월넛',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-65.jpg',
      label: '미니 주방 · 유로 화이트 · 세이오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-66.jpg',
      label: '파우더룸 화장대 · 아크 런던그레이 · 오크마일드',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-67.jpg',
      label: '계단 수납 벽장 · 사피아노 블루 · 밤부',
      category: 'interior',
    },
    {
      image_url: '../app/portfolio/mix-68.jpg',
      label: 'ㄱ자 주방 · 페일화이트 · 슈가엘름',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-69.jpg',
      label: '안방 붙박이장 · 글로시 샌드그레이 · 브릭월넛',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-70.jpg',
      label: '세탁 수납장 · 에크루 · 네이처 오크',
      category: 'interior',
    },
    {
      image_url: '../app/portfolio/mix-71.jpg',
      label: '아일랜드 주방 · 오크딥 · 크림화이트',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-72.jpg',
      label: '드레스룸 · 소프트 화이트 · 코임브라',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-73.jpg',
      label: '거실 TV장 · 쁘레 회벽화이트 · 그레이쉬 오크',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-74.jpg',
      label: '11자 주방 · 글로시 그레이 · 던 오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-75.jpg',
      label: '오픈 드레스룸 · 매트 스노우베이지 · 소프트월넛',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-76.jpg',
      label: '아트월 수납장 · 매트 펄 화이트 · 세이 메이플',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-77.jpg',
      label: 'ㄷ자 주방 · 쁘레 회벽웜그레이 · 오크딥',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-78.jpg',
      label: '현관 신발장 · 매트 포그그레이 · 몽블랑 체스넛',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-79.jpg',
      label: '홈바장 · 메탈 쉐도우 코퍼브라운 · 프렌치오크',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-80.jpg',
      label: '일자형 주방 · 매트 펄 블랙 · 프리스틴오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-81.jpg',
      label: '중문 신발장 · 스톤 그레이 · 카타니아 오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-82.jpg',
      label: '거실 수납장 · 헤어라인 화이트 · 카카오월넛',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-83.jpg',
      label: '냉장고장 · 글로시 펄 블랙 · 윈체스터월넛',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-84.jpg',
      label: '아이방 붙박이장 · 부클레 · 세이오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-85.jpg',
      label: '윈도우 벤치 수납장 · 라이트 그레이 · 오크마일드',
      category: 'interior',
    },
    {
      image_url: '../app/portfolio/mix-86.jpg',
      label: '홈카페장 · 스톤 화이트 · 밤부',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-87.jpg',
      label: '침실 헤드보드장 · 메탈 바이브레이션 브라운 · 슈가엘름',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-88.jpg',
      label: '거실 벽면 책장 · 크림화이트 · 브릭월넛',
      category: 'other',
    },
    {
      image_url: '../app/portfolio/mix-89.jpg',
      label: '다이닝 그릇장 · 글로시 밀크화이트 · 네이처 오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-90.jpg',
      label: '복도 붙박이 수납장 · 퓨어화이트 (항균) · 피넛오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-91.jpg',
      label: '서재 책장 · 매트 딥블루 · 코임브라',
      category: 'other',
    },
    {
      image_url: '../app/portfolio/mix-92.jpg',
      label: '팬트리장 · 퓨어브리즈 · 그레이쉬 오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-93.jpg',
      label: '알파룸 수납장 · 글로시 딥블루 · 던 오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-94.jpg',
      label: '공부방 책상장 · 웨이비 그레이 · 네이처 오크',
      category: 'other',
    },
    {
      image_url: '../app/portfolio/mix-95.jpg',
      label: '아일랜드 식탁 주방 · 글로시 아이보리 · 피넛오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-96.jpg',
      label: '슬라이딩 붙박이장 · 글로시 펄 다크그레이 · 코임브라',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-97.jpg',
      label: '재택 작업실 · HW1077 · 매트 펄 화이트',
      category: 'other',
    },
    {
      image_url: '../app/portfolio/mix-98.jpg',
      label: '다용도실 수납장 · 웨이브 화이트 · 던 오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-99.jpg',
      label: '게스트룸 붙박이장 · 콘크리트 화이트 · 소프트월넛',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-100.jpg',
      label: '진열 수납장 · 글로시 브라운 · 세이 메이플',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-101.jpg',
      label: '미니 주방 · 팔라디나 · 오크딥',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-102.jpg',
      label: '파우더룸 화장대 · 리치 펄 라이트그레이',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-103.jpg',
      label: '수납 벤치장 · 글로시 코튼블루 · 프렌치오크',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-104.jpg',
      label: 'ㄱ자 주방 · 레더 모카 · 프리스틴오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-105.jpg',
      label: '안방 붙박이장 · 페일그레이 (항균) · 카타니아 오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-106.jpg',
      label: '계단 수납 벽장 · 매트 코타화이트 · 카카오월넛',
      category: 'interior',
    },
    {
      image_url: '../app/portfolio/mix-107.jpg',
      label: '아일랜드 주방 · 매트 브라운 · 윈체스터월넛',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-108.jpg',
      label: '드레스룸 · 리치 펄 화이트 · 세이오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-109.jpg',
      label: '세탁 수납장 · 세라믹 문 그레이 · 오크마일드',
      category: 'interior',
    },
    {
      image_url: '../app/portfolio/mix-110.jpg',
      label: '11자 주방 · 매트 펄 다크그레이 · 밤부',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-111.jpg',
      label: '오픈 드레스룸 · 아라베스카토 · 슈가엘름',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-112.jpg',
      label: '거실 TV장 · 아크 플랫화이트 · 브릭월넛',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-113.jpg',
      label: 'ㄷ자 주방 · 메탈 쉐도우 그라파이트',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-114.jpg',
      label: '현관 신발장 · 화이트 유광 · 피넛오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-115.jpg',
      label: '아트월 수납장 · 아크 미드나잇그레이 · 코임브라',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-116.jpg',
      label: '일자형 주방 · 세라믹 문 퍼시픽 · 그레이쉬 오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-117.jpg',
      label: '중문 신발장 · HW1081 · 매트 펄 화이트',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-118.jpg',
      label: '홈바장 · 글로시 캐시미어 · 소프트월넛',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-119.jpg',
      label: '냉장고장 · 스톤 블랙 · 세이 메이플',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-120.jpg',
      label: '아이방 붙박이장 · 헤어라인 그레이 · 오크딥',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-121.jpg',
      label: '거실 수납장 · 매트 라이트그레이 · 몽블랑 체스넛',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-122.jpg',
      label: '홈카페장 · 매트 듀이클라우드 · 프렌치오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-123.jpg',
      label: '침실 헤드보드장 · 웨이브 그레이 · 프리스틴오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-124.jpg',
      label: '윈도우 벤치 수납장 · 메탈 헤어라인 · 카타니아 오크',
      category: 'interior',
    },
    {
      image_url: '../app/portfolio/mix-125.jpg',
      label: '다이닝 그릇장 · 글로시 라이트그레이 · 카카오월넛',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-126.jpg',
      label: '복도 붙박이 수납장 · 글로시 펄 화이트 · 윈체스터월넛',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-127.jpg',
      label: '거실 벽면 책장 · 유로 화이트 · 세이오크',
      category: 'other',
    },
    {
      image_url: '../app/portfolio/mix-128.jpg',
      label: '팬트리장 · 아크 런던그레이 · 오크마일드',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-129.jpg',
      label: '알파룸 수납장 · 사피아노 블루 · 밤부',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-130.jpg',
      label: '서재 책장 · 페일화이트 · 슈가엘름',
      category: 'other',
    },
    {
      image_url: '../app/portfolio/mix-131.jpg',
      label: '아일랜드 식탁 주방 · 글로시 샌드그레이 · 브릭월넛',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-132.jpg',
      label: '슬라이딩 붙박이장 · 에크루 · 네이처 오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-133.jpg',
      label: '공부방 책상장 · 오크딥 · 매트 스노우베이지',
      category: 'other',
    },
    {
      image_url: '../app/portfolio/mix-134.jpg',
      label: '다용도실 수납장 · 소프트 화이트 · 코임브라',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-135.jpg',
      label: '게스트룸 붙박이장 · 쁘레 회벽화이트 · 그레이쉬 오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-136.jpg',
      label: '재택 작업실 · 글로시 그레이 · 던 오크',
      category: 'other',
    },
    {
      image_url: '../app/portfolio/mix-137.jpg',
      label: '미니 주방 · 매트 스노우베이지 · 소프트월넛',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-138.jpg',
      label: '파우더룸 화장대 · 매트 펄 화이트 · 세이 메이플',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-139.jpg',
      label: '진열 수납장 · 쁘레 회벽웜그레이 · 오크딥',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-140.jpg',
      label: 'ㄱ자 주방 · 매트 포그그레이 · 몽블랑 체스넛',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-141.jpg',
      label: '안방 붙박이장 · 메탈 쉐도우 코퍼브라운 · 프렌치오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-142.jpg',
      label: '수납 벤치장 · 매트 펄 블랙 · 프리스틴오크',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-143.jpg',
      label: '아일랜드 주방 · 스톤 그레이 · 카타니아 오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-144.jpg',
      label: '드레스룸 · 헤어라인 화이트 · 카카오월넛',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-145.jpg',
      label: '계단 수납 벽장 · 글로시 펄 블랙 · 윈체스터월넛',
      category: 'interior',
    },
    {
      image_url: '../app/portfolio/mix-146.jpg',
      label: '11자 주방 · 부클레 · 세이오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-147.jpg',
      label: '오픈 드레스룸 · 라이트 그레이 · 오크마일드',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-148.jpg',
      label: '세탁 수납장 · 스톤 화이트 · 밤부',
      category: 'interior',
    },
    {
      image_url: '../app/portfolio/mix-149.jpg',
      label: 'ㄷ자 주방 · 메탈 바이브레이션 브라운 · 슈가엘름',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-150.jpg',
      label: '현관 신발장 · 크림화이트 · 브릭월넛',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-151.jpg',
      label: '거실 TV장 · 글로시 밀크화이트 · 네이처 오크',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-152.jpg',
      label: '일자형 주방 · 퓨어화이트 (항균) · 피넛오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-153.jpg',
      label: '중문 신발장 · 매트 딥블루 · 코임브라',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-154.jpg',
      label: '아트월 수납장 · 퓨어브리즈 · 그레이쉬 오크',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-155.jpg',
      label: '냉장고장 · 글로시 딥블루 · 던 오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-156.jpg',
      label: '아이방 붙박이장 · 웨이비 그레이 · 네이처 오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-157.jpg',
      label: '홈바장 · 글로시 아이보리 · 피넛오크',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-158.jpg',
      label: '홈카페장 · 글로시 펄 다크그레이 · 코임브라',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-159.jpg',
      label: '침실 헤드보드장 · HW1077 · 매트 라이트그레이',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-160.jpg',
      label: '거실 수납장 · 웨이브 화이트 · 던 오크',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-161.jpg',
      label: '다이닝 그릇장 · 콘크리트 화이트 · 소프트월넛',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-162.jpg',
      label: '복도 붙박이 수납장 · 글로시 브라운 · 세이 메이플',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-163.jpg',
      label: '윈도우 벤치 수납장 · 팔라디나 · 오크딥',
      category: 'interior',
    },
    {
      image_url: '../app/portfolio/mix-164.jpg',
      label: '팬트리장 · 리치 펄 라이트그레이',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-165.jpg',
      label: '알파룸 수납장 · 글로시 코튼블루 · 프렌치오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-166.jpg',
      label: '거실 벽면 책장 · 레더 모카 · 프리스틴오크',
      category: 'other',
    },
    {
      image_url: '../app/portfolio/mix-167.jpg',
      label: '아일랜드 식탁 주방 · 페일그레이 (항균) · 카타니아 오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-168.jpg',
      label: '슬라이딩 붙박이장 · 매트 코타화이트 · 카카오월넛',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-169.jpg',
      label: '서재 책장 · 매트 브라운 · 윈체스터월넛',
      category: 'other',
    },
    {
      image_url: '../app/portfolio/mix-170.jpg',
      label: '다용도실 수납장 · 리치 펄 화이트 · 세이오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-171.jpg',
      label: '게스트룸 붙박이장 · 세라믹 문 그레이 · 오크마일드',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-172.jpg',
      label: '공부방 책상장 · 매트 펄 다크그레이 · 밤부',
      category: 'other',
    },
    {
      image_url: '../app/portfolio/mix-173.jpg',
      label: '미니 주방 · 아라베스카토 · 슈가엘름',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-174.jpg',
      label: '파우더룸 화장대 · 아크 플랫화이트 · 브릭월넛',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-175.jpg',
      label: '재택 작업실 · 메탈 쉐도우 그라파이트',
      category: 'other',
    },
    {
      image_url: '../app/portfolio/mix-176.jpg',
      label: 'ㄱ자 주방 · 화이트 유광 · 피넛오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-177.jpg',
      label: '안방 붙박이장 · 아크 미드나잇그레이 · 코임브라',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-178.jpg',
      label: '진열 수납장 · 세라믹 문 퍼시픽 · 그레이쉬 오크',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-179.jpg',
      label: '아일랜드 주방 · HW1081 · 매트 라이트그레이',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-180.jpg',
      label: '드레스룸 · 글로시 캐시미어 · 소프트월넛',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-181.jpg',
      label: '수납 벤치장 · 스톤 블랙 · 세이 메이플',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-182.jpg',
      label: '11자 주방 · 헤어라인 그레이 · 오크딥',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-183.jpg',
      label: '오픈 드레스룸 · 매트 라이트그레이 · 몽블랑 체스넛',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-184.jpg',
      label: '계단 수납 벽장 · 매트 듀이클라우드 · 프렌치오크',
      category: 'interior',
    },
    {
      image_url: '../app/portfolio/mix-185.jpg',
      label: 'ㄷ자 주방 · 웨이브 그레이 · 프리스틴오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-186.jpg',
      label: '현관 신발장 · 메탈 헤어라인 · 카타니아 오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-187.jpg',
      label: '세탁 수납장 · 글로시 라이트그레이 · 카카오월넛',
      category: 'interior',
    },
    {
      image_url: '../app/portfolio/mix-188.jpg',
      label: '일자형 주방 · 글로시 펄 화이트 · 윈체스터월넛',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-189.jpg',
      label: '중문 신발장 · 유로 화이트 · 세이오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-190.jpg',
      label: '거실 TV장 · 아크 런던그레이 · 오크마일드',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-191.jpg',
      label: '냉장고장 · 사피아노 블루 · 밤부',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-192.jpg',
      label: '아이방 붙박이장 · 페일화이트 · 슈가엘름',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-193.jpg',
      label: '아트월 수납장 · 글로시 샌드그레이 · 브릭월넛',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-194.jpg',
      label: '홈카페장 · 에크루 · 네이처 오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-195.jpg',
      label: '침실 헤드보드장 · 오크딥 · 매트 펄 블랙',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-196.jpg',
      label: '홈바장 · 소프트 화이트 · 코임브라',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-197.jpg',
      label: '다이닝 그릇장 · 쁘레 회벽화이트 · 그레이쉬 오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-198.jpg',
      label: '복도 붙박이 수납장 · 글로시 그레이 · 던 오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-199.jpg',
      label: '거실 수납장 · 매트 스노우베이지 · 소프트월넛',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-200.jpg',
      label: '팬트리장 · 매트 펄 화이트 · 세이 메이플',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-201.jpg',
      label: '알파룸 수납장 · 쁘레 회벽웜그레이 · 오크딥',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-202.jpg',
      label: '윈도우 벤치 수납장 · 매트 포그그레이 · 몽블랑 체스넛',
      category: 'interior',
    },
    {
      image_url: '../app/portfolio/mix-203.jpg',
      label: '아일랜드 식탁 주방 · 메탈 쉐도우 코퍼브라운 · 프렌치오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-204.jpg',
      label: '슬라이딩 붙박이장 · 매트 펄 블랙 · 프리스틴오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-205.jpg',
      label: '거실 벽면 책장 · 스톤 그레이 · 카타니아 오크',
      category: 'other',
    },
    {
      image_url: '../app/portfolio/mix-206.jpg',
      label: '다용도실 수납장 · 헤어라인 화이트 · 카카오월넛',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-207.jpg',
      label: '게스트룸 붙박이장 · 글로시 펄 블랙 · 윈체스터월넛',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-208.jpg',
      label: '서재 책장 · 부클레 · 세이오크',
      category: 'other',
    },
    {
      image_url: '../app/portfolio/mix-209.jpg',
      label: '미니 주방 · 라이트 그레이 · 오크마일드',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-210.jpg',
      label: '파우더룸 화장대 · 스톤 화이트 · 밤부',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-211.jpg',
      label: '공부방 책상장 · 메탈 바이브레이션 브라운 · 슈가엘름',
      category: 'other',
    },
    {
      image_url: '../app/portfolio/mix-212.jpg',
      label: 'ㄱ자 주방 · 크림화이트 · 브릭월넛',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-213.jpg',
      label: '안방 붙박이장 · 글로시 밀크화이트 · 네이처 오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-214.jpg',
      label: '재택 작업실 · 퓨어화이트 (항균) · 피넛오크',
      category: 'other',
    },
    {
      image_url: '../app/portfolio/mix-215.jpg',
      label: '아일랜드 주방 · 매트 딥블루 · 코임브라',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-216.jpg',
      label: '드레스룸 · 퓨어브리즈 · 그레이쉬 오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-217.jpg',
      label: '진열 수납장 · 글로시 딥블루 · 던 오크',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-218.jpg',
      label: '11자 주방 · 웨이비 그레이 · 네이처 오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-219.jpg',
      label: '오픈 드레스룸 · 글로시 아이보리 · 피넛오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-220.jpg',
      label: '수납 벤치장 · 글로시 펄 다크그레이 · 코임브라',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-221.jpg',
      label: 'ㄷ자 주방 · HW1077 · 크림화이트',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-222.jpg',
      label: '현관 신발장 · 웨이브 화이트 · 던 오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-223.jpg',
      label: '계단 수납 벽장 · 콘크리트 화이트 · 소프트월넛',
      category: 'interior',
    },
    {
      image_url: '../app/portfolio/mix-224.jpg',
      label: '일자형 주방 · 글로시 브라운 · 세이 메이플',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-225.jpg',
      label: '중문 신발장 · 팔라디나 · 오크딥',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-226.jpg',
      label: '세탁 수납장 · 리치 펄 라이트그레이',
      category: 'interior',
    },
    {
      image_url: '../app/portfolio/mix-227.jpg',
      label: '냉장고장 · 글로시 코튼블루 · 프렌치오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-228.jpg',
      label: '아이방 붙박이장 · 레더 모카 · 프리스틴오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-229.jpg',
      label: '거실 TV장 · 페일그레이 (항균) · 카타니아 오크',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-230.jpg',
      label: '홈카페장 · 매트 코타화이트 · 카카오월넛',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-231.jpg',
      label: '침실 헤드보드장 · 매트 브라운 · 윈체스터월넛',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-232.jpg',
      label: '아트월 수납장 · 리치 펄 화이트 · 세이오크',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-233.jpg',
      label: '다이닝 그릇장 · 세라믹 문 그레이 · 오크마일드',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-234.jpg',
      label: '복도 붙박이 수납장 · 매트 펄 다크그레이 · 밤부',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-235.jpg',
      label: '홈바장 · 아라베스카토 · 슈가엘름',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-236.jpg',
      label: '팬트리장 · 아크 플랫화이트 · 브릭월넛',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-237.jpg',
      label: '알파룸 수납장 · 메탈 쉐도우 그라파이트',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-238.jpg',
      label: '거실 수납장 · 화이트 유광 · 피넛오크',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-239.jpg',
      label: '아일랜드 식탁 주방 · 아크 미드나잇그레이 · 코임브라',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-240.jpg',
      label: '슬라이딩 붙박이장 · 세라믹 문 퍼시픽 · 그레이쉬 오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-241.jpg',
      label: '윈도우 벤치 수납장 · HW1081 · 크림화이트',
      category: 'interior',
    },
    {
      image_url: '../app/portfolio/mix-242.jpg',
      label: '다용도실 수납장 · 글로시 캐시미어 · 소프트월넛',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-243.jpg',
      label: '게스트룸 붙박이장 · 스톤 블랙 · 세이 메이플',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-244.jpg',
      label: '거실 벽면 책장 · 헤어라인 그레이 · 오크딥',
      category: 'other',
    },
    {
      image_url: '../app/portfolio/mix-245.jpg',
      label: '미니 주방 · 매트 라이트그레이 · 몽블랑 체스넛',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-246.jpg',
      label: '파우더룸 화장대 · 매트 듀이클라우드 · 프렌치오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-247.jpg',
      label: '서재 책장 · 웨이브 그레이 · 프리스틴오크',
      category: 'other',
    },
    {
      image_url: '../app/portfolio/mix-248.jpg',
      label: 'ㄱ자 주방 · 메탈 헤어라인 · 카타니아 오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-249.jpg',
      label: '안방 붙박이장 · 글로시 라이트그레이 · 카카오월넛',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-250.jpg',
      label: '공부방 책상장 · 글로시 펄 화이트 · 윈체스터월넛',
      category: 'other',
    },
    {
      image_url: '../app/portfolio/mix-251.jpg',
      label: '아일랜드 주방 · 유로 화이트 · 세이오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-252.jpg',
      label: '드레스룸 · 아크 런던그레이 · 오크마일드',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-253.jpg',
      label: '재택 작업실 · 사피아노 블루 · 밤부',
      category: 'other',
    },
    {
      image_url: '../app/portfolio/mix-254.jpg',
      label: '11자 주방 · 페일화이트 · 슈가엘름',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-255.jpg',
      label: '오픈 드레스룸 · 글로시 샌드그레이 · 브릭월넛',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-256.jpg',
      label: '진열 수납장 · 에크루 · 네이처 오크',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-257.jpg',
      label: 'ㄷ자 주방 · 오크딥 · 매트 펄 화이트',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-258.jpg',
      label: '현관 신발장 · 소프트 화이트 · 코임브라',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-259.jpg',
      label: '수납 벤치장 · 쁘레 회벽화이트 · 그레이쉬 오크',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-260.jpg',
      label: '일자형 주방 · 글로시 그레이 · 던 오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-261.jpg',
      label: '중문 신발장 · 매트 스노우베이지 · 소프트월넛',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-262.jpg',
      label: '계단 수납 벽장 · 매트 펄 화이트 · 세이 메이플',
      category: 'interior',
    },
    {
      image_url: '../app/portfolio/mix-263.jpg',
      label: '냉장고장 · 쁘레 회벽웜그레이 · 오크딥',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-264.jpg',
      label: '아이방 붙박이장 · 매트 포그그레이 · 몽블랑 체스넛',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-265.jpg',
      label: '세탁 수납장 · 메탈 쉐도우 코퍼브라운 · 프렌치오크',
      category: 'interior',
    },
    {
      image_url: '../app/portfolio/mix-266.jpg',
      label: '홈카페장 · 매트 펄 블랙 · 프리스틴오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-267.jpg',
      label: '침실 헤드보드장 · 스톤 그레이 · 카타니아 오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-268.jpg',
      label: '거실 TV장 · 헤어라인 화이트 · 카카오월넛',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-269.jpg',
      label: '다이닝 그릇장 · 글로시 펄 블랙 · 윈체스터월넛',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-270.jpg',
      label: '복도 붙박이 수납장 · 부클레 · 세이오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-271.jpg',
      label: '아트월 수납장 · 라이트 그레이 · 오크마일드',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-22.jpg',
      label: '거실 TV장 · 아크 얼그레이 · 던 오크',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-23.jpg',
      label: '침실 헤드보드장 · 매트 코튼블루 · 세이 메이플',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-25.jpg',
      label: '팬트리장 · 아크 퓨어코튼 · 몽블랑 체스넛',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-24.jpg',
      label: '공부방 책상장 · 매트 허니드롭 · 프리스틴오크',
      category: 'other',
    },
    {
      image_url: '../app/portfolio/mix-26.jpg',
      label: '드레스룸 · 사피아노 그레이',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-28.jpg',
      label: '일자형 주방 · 세라믹 문 움브라 · 밤부',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-29.jpg',
      label: '홈바장 · 글로시 스모키올리브 · 브릭월넛',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-30.jpg',
      label: '거실 벽면 책장 · 사하라 누아르 · 코임브라',
      category: 'other',
    },
    {
      image_url: '../app/portfolio/mix-27.jpg',
      label: '현관 신발장 · 웨이비 퓨어코튼 · 오크마일드',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/mix-31.jpg',
      label: '파우더룸 화장대 · 레더 크림 · 메탈 바이브레이션 실버',
      category: 'interior',
    },
    {
      image_url: '../app/portfolio/mix-01.jpg',
      label: '일자형 주방 · 매트 딥그린 · 카카오월넛',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-10.jpg',
      label: '안방 붙박이장 · 매트 카페브라운 · 매트 아이보리',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/luxe-01.jpg',
      label: '아일랜드 주방 · 매트 화이트 · 세이오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-16.jpg',
      label: '홈카페장 · 아크 마멀레이드 · 매트 아이보리',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-02.jpg',
      label: '아일랜드 주방 · 매트 블랙 · 카타니아 오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/luxe-10.jpg',
      label: '안방 붙박이장 · 매트 캐시미어 · 세이오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/luxe-02.jpg',
      label: '일자형 주방 · 매트 아이보리 · 슈가엘름',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/luxe-13.jpg',
      label: '홈카페장 · 매트 밀크화이트 · 세이오크',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-03.jpg',
      label: 'ㄱ자형 주방 · 매트 인디고 · 매트 화이트',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-11.jpg',
      label: '드레스룸 · 그레이쉬 오크 · 매트 다크그레이',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/luxe-03.jpg',
      label: 'ㄱ자형 주방 · 매트 밀크화이트 · 매트 샌드그레이',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-17.jpg',
      label: '거실 수납장 · 매트 다크그레이 · 소프트월넛',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-04.jpg',
      label: 'ㄷ자형 주방 · 매트 미스트그린 · 매트 아이보리',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/luxe-11.jpg',
      label: '드레스룸 · 매트 화이트 · 프렌치오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/luxe-04.jpg',
      label: 'ㄷ자형 주방 · 매트 캐시미어 · 프렌치오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/luxe-14.jpg',
      label: '다이닝 수납장 · 매트 샌드그레이 · 매트 밀크화이트',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-05.jpg',
      label: '대면형 주방 · 매트 타우니레드 · 매트 샌드그레이',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-12.jpg',
      label: '아이방 붙박이장 · 매트 스카이브리즈 · 슈가엘름',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/luxe-05.jpg',
      label: '대면형 주방 · 매트 화이트 · 아크 샌드듄',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-18.jpg',
      label: '다이닝 수납장 · 아크 포레스트그린 · 네이처 오크',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-06.jpg',
      label: '일자형 주방 · 아크 플라워블루 · 매트 화이트',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/luxe-12.jpg',
      label: '드레스룸 · 매트 아이보리 · 슈가엘름',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/luxe-06.jpg',
      label: '아일랜드 주방 · 매트 샌드그레이 · 매트 화이트',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/luxe-15.jpg',
      label: '거실 수납장 · 아크 샌드듄 · 프렌치오크',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-07.jpg',
      label: '11자 주방 · 콘크리트 그레이 · 네이처 오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-13.jpg',
      label: '현관 신발장 · 매트 그레이 · 네이처 오크',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/luxe-07.jpg',
      label: '냉장고장 · 매트 아이보리 · 세이오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-19.jpg',
      label: '세탁실장 · 매트 버터스카치 · 매트 화이트',
      category: 'storage',
    },
    {
      image_url: '../app/portfolio/mix-08.jpg',
      label: '아일랜드 주방 · 글로시 화이트 · 윈체스터월넛',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-14.jpg',
      label: '드레스룸 · 매트 로지핑크 · 매트 화이트',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/luxe-08.jpg',
      label: '11자 주방 · 매트 밀크화이트 · 프렌치오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-20.jpg',
      label: '화장대 · 세라믹 문 브릭 · 매트 밀크화이트',
      category: 'interior',
    },
    {
      image_url: '../app/portfolio/mix-09.jpg',
      label: '냉장고장 · 매트 스모키올리브 · 피넛오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-15.jpg',
      label: '작은방 붙박이장 · 아크 미드나잇블루 · 카카오월넛',
      category: 'builtin',
    },
    {
      image_url: '../app/portfolio/luxe-09.jpg',
      label: '주방 디테일 · 매트 화이트 · 세이오크',
      category: 'kitchen',
    },
    {
      image_url: '../app/portfolio/mix-21.jpg',
      label: '서재 책장 · 카카오월넛 · 매트 블랙',
      category: 'other',
    },
  ];

  var MAX_BYTES = 20 * 1024 * 1024;
  var MAX_EDGE = 1600; // 업로드 전 축소 (ai-design.html 과 같다)
  var DRAFT_KEY = 'segan.make.draft.v1';
  // 로그인하러 간 「연출컷 생성」 표지 — 돌아오면 한 번 쓰고 지운다 (새로 고침 · 뒤로 가기에 두 번 생성되지 않게)
  var RESUME_KEY = 'segan.make.resume.v1';
  var RESUME_MS = 30 * 60 * 1000;
  var LOGIN_PAGE = '../login.html';
  var RETURN_TARGET = 'segan/make.html'; // login.html ?redirect= — js/auth-redirect.js 가 받는 같은 사이트 *.html
  var STEPS = ['photo', 'kind', 'refs', 'result'];
  // 진행 단계 줄 6칸 — 4 생성 · 5 견적서는 결과 화면(result) 안, 6 상담 신청은 consult.html
  var MARKS = ['photo', 'kind', 'refs', 'make', 'quote', 'consult'];
  var CONSULT_PAGE = 'consult.html';
  // 진행 단계 줄 6 번 칸 글 — 연출컷 뒤의 길(S.route)에 따라
  var MARK_CONSULT = '6 상담 신청';
  var MARK_PROJECT = '6 프로젝트';

  // ③ 참고 사진
  var MAX_REFS = 5; // generate-api worker.js MAX_REFS 와 같다 (넘는 것은 워커가 버린다)
  var REF_EDGE = MAX_EDGE; // 보내기 전 긴 변 — 방 사진과 같은 1600 JPEG (ai-design.html 업로드 참고 이미지와 같다)
  var REF_ROWS = 300; // 서버에서 읽는 줄 수 (ai-design.html loadGallery 와 같다)
  var LIKE_ROWS = 100; // 좋아요 — collection_my_likes 한 번에 읽는 한도(서버 최대 100)
  var REF_FULL = '최대 ' + MAX_REFS + '장까지 고를 수 있습니다';
  var REF_ID_RE = /^(c:[0-9a-f-]{36}|t:[0-9a-f-]{36}|s:[a-z0-9-]{1,40})$/i;
  var STATIC_STEM_RE = /^[a-z0-9-]{1,40}$/i;
  // 게시물로 들어간 AI 연출 사진의 주소 (DB 0076 · 0105 · 0108 — source 'ai_render') → 파일 이름. segan/collection-view.js PORTFOLIO_RE 와 같다
  var PORTFOLIO_RE = /^https:\/\/dadamfurniture\.com\/app\/portfolio\/([a-z0-9-]{1,40})\.jpg$/i;

  // 생성 API — ai-design.html 과 같은 주소 · 같은 흐름 (POST → 202 + id, GET 으로 3초마다 읽기)
  var API =
    (window.DADAM_CONFIG &&
      window.DADAM_CONFIG.generateApi &&
      window.DADAM_CONFIG.generateApi.url) ||
    'https://dadam-generate-api.dadamfurniture.workers.dev/api/generate';
  var API_BASE = API.replace(/\/api\/generate\/?$/, '');
  var POLL_MS = 3000;
  // 만드는 중에 상태를 못 읽을 때(연결 끊김 · 서버 5xx) — 실패로 치지 않고 이어서 읽는다. 잡은 서버에서 계속 돈다.
  // 이어서 이만큼 못 읽으면 진행 줄에 안내를 보인다 (3초 × 3)
  var POLL_MISS_NOTICE = 3;
  var RECONNECT_NOTE = '연결을 다시 확인하고 있습니다';
  var MAX_SHOTS = 4; // 기본안 + 추천안 (ai-design.html 과 같이 넷까지)
  var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var ACTIVE = ['queued', 'analyzing', 'rendering', 'qc', 'variants']; // my-designs.html 과 같다
  var STALE_MS = 12 * 60000; // 12분 넘게 진행 중이면 멈춘 잡으로 본다 (워커와 같은 기준)
  var REFUND_NOTE = '만들지 못한 연출컷의 크레딧은 돌려드립니다.';
  var UNPOST_ASK = '내린 뒤에는 다시 올릴 수 없습니다. 내릴까요?';

  // ② 요청 · AI 상담 — 워커 CUSTOMER_REQUEST_MAX · CHAT_MAX_TEXT 와 같은 길이
  var REQUEST_MAX = 600;
  var CHAT_TEXT_MAX = 500;
  var CHAT_TURNS = 12; // 고객 말 수 (wrangler.toml CHAT_LIMIT 주석 「최대 12마디」)
  var CHAT_EDGE = 512; // 상담에 같이 보내는 방 사진 긴 변 (11-21 「느림」 — 벽 · 바닥 색만 보면 된다, 서버도 낮은 해상도로 본다)
  var CHAT_FAIL = '답을 받지 못했습니다. 잠시 뒤 다시 보내 주세요.';
  var BRIEF_FAIL = '정리하지 못했습니다. 잠시 뒤 다시 눌러 주세요.';

  var DEFAULTS = {
    kind: 'sink',
    prompt: '', // 원하는 연출 (고객이 적은 글)
    chat: [], // 상담 — [{ role: 'me' | 'ai', text }]
    brief: '', // 연출컷 참고 내용 (정리 뒤 고객이 고친 글)
    briefDoor: '', // 정리가 고른 도어 색 (DOORS 값) — 고객이 참고 내용을 고치면 ''
    briefStyle: '', // 정리가 고른 스타일 (STYLES 값) — 같다
    noteKey: '', // 상담 한 번의 열쇠 (uuid) — 정리본을 마이페이지에 적을 때 같은 상담이면 같은 줄 (DB 0081)
    fBrand: 'samsung',
    fPos: 'left',
    fModel: '',
    fKimchi: '',
  };

  var S = {
    step: 'photo',
    photo: null, // { base64, mime, name, width, height, focal35 }
    fit: 'contain', // ① 사진 보기 — contain(전체 보기) | cover(채워 보기). 보기만 바꾼다
    choices: Object.assign({}, DEFAULTS),
    refs: [], // ③ 고른 참고 사진 (고른 차례) — [{ id, src, label, note? }]. id: c:<게시물> · s:<자체 사진> · t:<테마>
    cases: null, // 시공사례 목록 (읽기 전 null) — [{ id, src, label, category }]
    likes: null, // 좋아요 목록 (읽기 전 null) — [{ id, src, label }]
    casesFailed: false, // 지난번에 못 읽었다 — 고르기 창을 다시 열면 다시 읽는다
    likesFailed: false,
    sb: null,
    session: null,
    cost: null, // 생성 1회 크레딧 — credit_costs (ai-design.html 과 같은 출처)
    balance: null, // 남은 크레딧 — RPC my_credit_wallet (업체 구성원이면 업체 통장)
    // 연출컷 뒤의 길 — wait(지갑을 읽기 전 · 두 단추 다 감춘다) | consult(상담 신청) | project(프로젝트로 잇기)
    route: 'wait',
    notice: '',
    fridgeRows: null,
    // ③ 결과
    phase: 'idle', // idle | loading | done | failed | signin (로그인 없이 결과 주소를 열었다)
    genId: null,
    results: [], // [{ src, path, label }]
    sel: 0, // 크게 보는 컷
    quote: null,
    progress: 0,
    progressLabel: '',
    error: '',
    resMsg: '',
    // 결과 관리 (예전 내 연출컷 하나 열기)
    gen: null, // 서버가 준 행 — { id, status, error, category, title, created_at, share_* }
    post: null, // 시공사례에 올라간 게시물 — { id, storage_path } | null
    boxMsg: '',
    // 공간 맵 (2026-12-08, segan/house-map.js) — 가운데 공간의 서버 id (DB 0102 house_rooms). 맵이 없으면 늘 null
    roomId: null,
  };

  var $ = function (id) {
    return document.getElementById(id);
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function has(list, value, key) {
    var k = key || 'value';
    return list.some(function (x) {
      return x[k] === value;
    });
  }

  // ── 사진 — 축소 후 base64 (ai-design.html readImage · exifFocal35 와 같은 처리) ──
  // 사진 EXIF 의 35mm 환산 초점거리 (태그 0xA405). 캔버스로 줄이면 EXIF 가 사라지므로 원본에서 먼저 읽는다.
  function exifFocal35(dataUrl) {
    try {
      var b64 = String(dataUrl).split(',')[1] || '';
      var bin = atob(b64.slice(0, 174760));
      var u = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      if (u[0] !== 0xff || u[1] !== 0xd8) return null;
      var p = 2;
      while (p + 4 < u.length) {
        if (u[p] !== 0xff) return null;
        var marker = u[p + 1];
        var len = (u[p + 2] << 8) | u[p + 3];
        if (
          marker === 0xe1 &&
          u[p + 4] === 0x45 &&
          u[p + 5] === 0x78 &&
          u[p + 6] === 0x69 &&
          u[p + 7] === 0x66
        ) {
          var t = p + 10;
          var le = u[t] === 0x49;
          var r16 = function (o) {
            return le ? u[t + o] | (u[t + o + 1] << 8) : (u[t + o] << 8) | u[t + o + 1];
          };
          var r32 = function (o) {
            return le
              ? (u[t + o] | (u[t + o + 1] << 8) | (u[t + o + 2] << 16) | (u[t + o + 3] << 24)) >>> 0
              : ((u[t + o] << 24) | (u[t + o + 1] << 16) | (u[t + o + 2] << 8) | u[t + o + 3]) >>>
                  0;
          };
          var find = function (ifd, tag) {
            var n = r16(ifd);
            for (var k = 0; k < n; k++) {
              var e = ifd + 2 + k * 12;
              if (r16(e) === tag) return e;
            }
            return -1;
          };
          var ptr = find(r32(4), 0x8769);
          if (ptr < 0) return null;
          var e = find(r32(ptr + 8), 0xa405);
          if (e < 0) return null;
          var f = r16(e + 8);
          return f >= 8 && f <= 200 ? f : null;
        }
        if (marker === 0xda) return null;
        p += 2 + len;
      }
    } catch {
      /* EXIF 를 못 읽으면 없는 것으로 */
    }
    return null;
  }

  /**
   * 파일 → { base64, mime, name, width, height, focal35 }. 긴 변 1600px JPEG 로 다시 그린다.
   * 앨범은 JPG · PNG 만 받는다 (ai-design.html 과 같다). 카메라로 찍은 사진은 기기가 주는 형식을
   * 브라우저가 열 수 있으면 받는다 — 어차피 JPEG 로 다시 그려 보낸다.
   */
  function readImage(file, fromCamera) {
    return new Promise(function (resolve, reject) {
      var okType =
        /^image\/(jpeg|png)$/.test(file.type) ||
        (fromCamera && /^image\//.test(file.type || 'image/'));
      if (!okType) return reject(new Error('JPG · PNG 만 올릴 수 있습니다'));
      if (file.size > MAX_BYTES) return reject(new Error('20MB 이하만 올릴 수 있습니다'));
      var fr = new FileReader();
      fr.onerror = function () {
        reject(new Error('파일을 읽지 못했습니다'));
      };
      fr.onload = function () {
        var img = new Image();
        img.onerror = function () {
          reject(new Error('이미지를 열지 못했습니다'));
        };
        img.onload = function () {
          var w = img.naturalWidth;
          var h = img.naturalHeight;
          var scale = Math.min(1, MAX_EDGE / Math.max(w, h));
          var cw = Math.round(w * scale);
          var ch = Math.round(h * scale);
          var cv = document.createElement('canvas');
          cv.width = cw;
          cv.height = ch;
          cv.getContext('2d').drawImage(img, 0, 0, cw, ch);
          var url = cv.toDataURL('image/jpeg', 0.9);
          resolve({
            base64: url.split(',')[1],
            mime: 'image/jpeg',
            name: file.name || '사진',
            width: cw,
            height: ch,
            focal35: exifFocal35(fr.result),
          });
        };
        img.src = String(fr.result);
      };
      fr.readAsDataURL(file);
    });
  }

  // ── 이 기기에 담기 (sessionStorage) ─────────────────────
  function cleanChoices(c) {
    var o = Object.assign({}, DEFAULTS);
    if (!c || typeof c !== 'object') return o;
    if (has(KINDS, c.kind, 'key')) o.kind = c.kind;
    if (has(FRIDGE_BRANDS, c.fBrand)) o.fBrand = c.fBrand;
    if (has(FRIDGE_POS, c.fPos)) o.fPos = c.fPos;
    // 옛 초안의 style · door · wallW · water · exhaust 는 읽지 않는다 (칸을 뺐다, 2026-11-21)
    ['prompt', 'brief'].forEach(function (k) {
      if (typeof c[k] === 'string') o[k] = c[k].slice(0, REQUEST_MAX);
    });
    if (o.brief && has(DOORS, c.briefDoor)) o.briefDoor = c.briefDoor;
    if (o.brief && has(STYLES, c.briefStyle)) o.briefStyle = c.briefStyle;
    if (typeof c.noteKey === 'string' && UUID_RE.test(c.noteKey)) o.noteKey = c.noteKey;
    o.chat = cleanChat(c.chat);
    ['fModel', 'fKimchi'].forEach(function (k) {
      if (/^[A-Za-z0-9][A-Za-z0-9._()-]{0,39}$/.test(String(c[k] || ''))) o[k] = String(c[k]);
    });
    return o;
  }

  /** 상담 기록 — 역할을 아는 것 · 빈 글 아닌 것만, 한 마디 500자, 고객 말 CHAT_TURNS 개까지 */
  function cleanChat(list) {
    if (!Array.isArray(list)) return [];
    var out = [];
    var mine = 0;
    list.forEach(function (m) {
      if (!m || (m.role !== 'me' && m.role !== 'ai') || typeof m.text !== 'string') return;
      var t = m.text.trim().slice(0, CHAT_TEXT_MAX);
      if (!t) return;
      if (m.role === 'me' && ++mine > CHAT_TURNS) return;
      if (m.role === 'ai' && mine > CHAT_TURNS) return;
      out.push({ role: m.role, text: t });
    });
    return mine ? out : []; // 고객 말이 없는 기록은 상담이 아니다
  }

  function cleanPhoto(p) {
    if (!p || typeof p !== 'object' || typeof p.base64 !== 'string' || !p.base64) return null;
    if (!/^image\/(jpeg|png)$/.test(p.mime)) return null;
    return {
      base64: p.base64,
      mime: p.mime,
      name: typeof p.name === 'string' ? p.name.slice(0, 120) : '사진',
      width: Number(p.width) || null,
      height: Number(p.height) || null,
      focal35: Number(p.focal35) || null,
    };
  }

  /** 담아 둔 참고 사진 — id · 주소 · 이름(· 테마 설명)만. 모양이 이상한 것은 버린다 (최대 5장, 같은 id 는 하나) */
  function cleanRefs(list) {
    if (!Array.isArray(list)) return [];
    var out = [];
    list.forEach(function (r) {
      if (out.length >= MAX_REFS || !r || typeof r !== 'object') return;
      if (typeof r.id !== 'string' || !REF_ID_RE.test(r.id) || refIndexIn(out, r.id) >= 0) return;
      if (!safeSrc(r.src)) return;
      var ref = {
        id: r.id,
        src: r.src,
        label: typeof r.label === 'string' ? r.label.slice(0, 80) : '',
      };
      if (refRole(ref) === 'theme' && typeof r.note === 'string' && r.note)
        ref.note = r.note.slice(0, 200);
      out.push(ref);
    });
    return out;
  }

  function readDraft() {
    try {
      var d = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null');
      if (!d || d.v !== 1) return null;
      return {
        step: STEPS.indexOf(d.step) >= 0 && d.step !== 'result' ? d.step : 'photo',
        choices: cleanChoices(d.choices),
        photo: cleanPhoto(d.photo),
        refs: cleanRefs(d.refs),
      };
    } catch {
      return null;
    }
  }

  /** 지금 상태를 담는다. 사진이 너무 커서 못 담으면 고른 값만 담고 false. 참고 사진은 id · 주소만 */
  function saveDraft() {
    var base = {
      v: 1,
      step: S.step === 'result' ? 'refs' : S.step,
      choices: S.choices,
      refs: cleanRefs(S.refs),
    };
    var started = S.genId && S.phase !== 'signin'; // 로그인 전에 연 결과 주소는 시작한 생성이 아니다
    try {
      sessionStorage.setItem(
        DRAFT_KEY,
        JSON.stringify(Object.assign({}, base, { photo: started ? null : S.photo })) // 생성이 시작되면 사진은 다시 담지 않는다
      );
      return true;
    } catch {
      try {
        sessionStorage.setItem(DRAFT_KEY, JSON.stringify(Object.assign({}, base, { photo: null })));
      } catch {
        /* 저장소가 막힌 기기 — 담지 못한다 */
      }
      return false;
    }
  }

  /** 담아 둔 초안의 고른 값만 지금 값으로 (단계 · 사진 · 참고 사진은 그대로). 초안이 없으면 하지 않는다 */
  function storeChoices() {
    try {
      var d = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null');
      if (!d || d.v !== 1) return;
      d.choices = S.choices;
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d));
    } catch {
      /* noop */
    }
  }

  function markResume() {
    try {
      sessionStorage.setItem(RESUME_KEY, String(Date.now()));
    } catch {
      /* 저장소가 막힌 기기 — 돌아와서 다시 누른다 */
    }
  }

  /** 표지를 읽고 바로 지운다 → 30분 안에 남긴 것이면 true */
  function takeResume() {
    var at = 0;
    try {
      at = Number(sessionStorage.getItem(RESUME_KEY)) || 0;
      sessionStorage.removeItem(RESUME_KEY);
    } catch {
      return false;
    }
    var age = Date.now() - at;
    return at > 0 && age >= 0 && age < RESUME_MS;
  }

  /** 담아 둔 사진만 지운다 (고른 값 · 참고 사진은 남긴다) */
  function dropDraftPhoto() {
    var d = readDraft();
    try {
      if (!d) sessionStorage.removeItem(DRAFT_KEY);
      else
        sessionStorage.setItem(
          DRAFT_KEY,
          JSON.stringify({ v: 1, step: 'photo', choices: d.choices, refs: d.refs, photo: null })
        );
    } catch {
      /* noop */
    }
  }

  // ── ③ 참고 사진 — 공용 ────────────────────────────────
  /** 시공사례(c: · s:)는 설치 참고 'style', 테마(t:)는 색감만 'theme' (워커 normalizeRefs 의 두 역할) */
  function refRole(r) {
    return /^t:/.test(r.id) ? 'theme' : 'style';
  }

  function refIndexIn(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return i;
    return -1;
  }

  function refIndex(id) {
    return refIndexIn(S.refs, id);
  }

  /** 담거나 그릴 수 있는 주소 — https 주소 또는 자체 시공 사진(../app/portfolio/…) */
  function safeSrc(u) {
    return (
      typeof u === 'string' &&
      u.length <= 1000 &&
      (/^https:\/\/[^\s"'()\\<>]+$/.test(u) || /^\.\.\/app\/portfolio\/[\w.-]+\.jpg$/.test(u))
    );
  }

  /** CSS url() 안에 넣을 주소 — 따옴표 · 괄호 · 역슬래시를 막는다 (segan/collection.js 와 같다) */
  function cssUrl(u) {
    return 'url("' + String(u || '').replace(/["\\\n\r()]/g, encodeURIComponent) + '")';
  }

  /** 화면에 그리는 작은 그림 — 자체 시공 사진은 가벼운 사본(app/portfolio/display/), 그 밖은 그대로 */
  function refThumb(r) {
    var m = /^s:(.+)$/.exec(r.id);
    return m ? '../app/portfolio/display/' + m[1] + '.jpg' : r.src;
  }

  function caseLabel(region) {
    var g = String(region || '').trim();
    return g ? '다담가구 · ' + g : '다담가구'; // ai-design.html caseLabel 과 같다
  }

  function staticCase(row) {
    var stem = row.image_url.replace(/^.*\//, '').replace(/\.jpg$/, '');
    return {
      id: 's:' + stem,
      src: row.image_url,
      label: row.label,
      category: row.category,
    };
  }

  // ── 화면 ────────────────────────────────────────────────
  function chips(list, current, attr, key) {
    var k = key || 'value';
    return list
      .map(function (x) {
        return (
          '<button type="button" class="mk-chip" ' +
          attr +
          '="' +
          esc(x[k]) +
          '" aria-pressed="' +
          (x[k] === current) +
          '">' +
          esc(x.label) +
          '</button>'
        );
      })
      .join('');
  }

  /** 진행 단계 줄에서 지금 칸 — 결과 화면은 끝나고 견적서가 오면 5, 그 전(진행 · 실패)은 4 */
  function currentMark() {
    if (S.step !== 'result') return S.step;
    return S.phase === 'done' && S.quote ? 'quote' : 'make';
  }

  function consultHref() {
    return CONSULT_PAGE + '?g=' + encodeURIComponent(S.genId);
  }

  /**
   * 연출컷 뒤의 길 — 지갑(my_credit_wallet 한 줄)으로 가른다 (2026-12-07 대표님 「스탠다드 밖 계정은 프로젝트로 잇기」).
   * 판정은 segan/render-attach.js canAttach (서버 canHoldProjects 와 같은 뜻). 그 파일을 싣지 않은 화면은 늘 상담 신청
   */
  function routeOf(wallet) {
    var RA = window.SeganRenderAttach;
    return RA && typeof RA.canAttach === 'function' && RA.canAttach(wallet) ? 'project' : 'consult';
  }

  /** 품목 이름 (연출컷의 category) — 새 프로젝트 이름 기본값 */
  function genKind(g) {
    for (var i = 0; g && i < KINDS.length; i++) if (KINDS[i].key === g.category) return KINDS[i].label;
    return '';
  }

  /** 「프로젝트로 잇기」 — 시트를 연다. 서버가 프로젝트를 쓸 수 없는 계정이라 하면 그 뒤로는 상담 신청 길 */
  function openAttach() {
    var RA = window.SeganRenderAttach;
    if (!RA || !S.genId || S.phase !== 'done') return null;
    return RA.open({
      generationId: S.genId,
      kind: genKind(S.gen),
      sb: S.sb,
      session: S.session,
      consultHref: consultHref(),
      onDenied: function () {
        S.route = 'consult';
        renderSteps();
        renderQuote();
      },
    });
  }

  function renderSteps() {
    var at = STEPS.indexOf(S.step);
    var mark = MARKS.indexOf(currentMark());
    document.querySelectorAll('[data-mark]').forEach(function (b) {
      var i = MARKS.indexOf(b.getAttribute('data-mark'));
      b.classList.toggle('mk-stepnav--done', i <= mark);
      if (i === mark) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
      var to = b.getAttribute('data-goto');
      if (to === 'consult') {
        // 6 상담 신청 · 프로젝트 — 연출컷이 끝난 뒤에만 (결과의 「상담 신청」 · 「프로젝트로 잇기」 버튼과 같은 일).
        // 길을 아직 모르면(지갑을 읽는 중) 누르지 못한다
        var name = b.querySelector('[data-mark-name]');
        if (name) name.textContent = S.route === 'project' ? MARK_PROJECT : MARK_CONSULT;
        b.disabled = !(S.phase === 'done' && S.genId) || S.route === 'wait';
        return;
      }
      // 지나온 단계만 누를 수 있다 (되돌아가기). 결과(4 · 5)는 생성이 시작된 뒤에는 다시 갈 수 있다
      var t = STEPS.indexOf(to);
      b.disabled = t === at || (t > at && !(to === 'result' && S.genId));
    });
    document.querySelectorAll('[data-step]').forEach(function (sec) {
      sec.hidden = sec.getAttribute('data-step') !== S.step;
    });
    painted();
  }

  function renderPhoto() {
    var p = S.photo;
    $('mkEmpty').hidden = !!p;
    $('mkPhoto').hidden = !p;
    $('mkFileRow').hidden = !p;
    $('mkFitRow').hidden = !p;
    $('mkDrop').classList.toggle('mk-drop--photo', !!p);
    // 칸은 늘 같은 모양(4:3) — 원본 전체를 칸 안에 보인다(contain). 채워 보기(cover)는 보기만 바꾼다
    $('mkDrop').classList.toggle('mk-drop--fill', !!p && S.fit === 'cover');
    $('mkFit')
      .querySelectorAll('[data-fit]')
      .forEach(function (b) {
        b.setAttribute('aria-pressed', String(b.getAttribute('data-fit') === S.fit));
      });
    if (p) {
      $('mkPhoto').src = 'data:' + p.mime + ';base64,' + p.base64;
      $('mkFile').textContent = p.name + ' · 준비됨';
    } else {
      $('mkPhoto').removeAttribute('src');
      $('mkFile').textContent = '';
    }
    var n = S.refs.length;
    $('mkRefNote').hidden = !n;
    $('mkRefNote').textContent = n
      ? '참고 사진 ' + n + '장을 담아 두었습니다 · 3 참고 사진에서 바꿀 수 있습니다'
      : '';
  }

  // ── ③ 참고 사진 ────────────────────────────────────────
  function renderRefs() {
    var box = $('mkRefs');
    if (!box) return;
    $('mkRefCount').textContent = S.refs.length + ' / ' + MAX_REFS;
    box.innerHTML = S.refs.length
      ? S.refs
          .map(function (r) {
            var kind = refRole(r) === 'theme' ? '테마' : '시공사례';
            return (
              '<figure class="mk-ref"><span class="mk-ref-img" style="background-image:' +
              esc(cssUrl(refThumb(r))) +
              '"></span><figcaption class="mk-ref-cap">' +
              esc(kind + (r.label ? ' · ' + r.label : '')) +
              '</figcaption><button type="button" class="mk-btn mk-ref-x" data-unref="' +
              esc(r.id) +
              '" aria-label="' +
              esc(kind + ' ' + (r.label || '사진') + ' 빼기') +
              '">빼기</button></figure>'
            );
          })
          .join('')
      : '<p class="mk-note mk-refs-empty">고른 사진이 없습니다</p>';
  }

  function removeRef(id) {
    var i = refIndex(id);
    if (i < 0) return;
    S.refs.splice(i, 1);
    saveDraft();
    renderRefs();
    renderPhoto();
    syncPicker();
  }

  /**
   * 시공사례 — collection_posts 최신순 (AI 연출컷은 뺀다 · ai-design.html loadGallery 와 같다) + 자체 시공 사진.
   * 못 읽으면 자체 시공 사진만 보이고, 다음에 창을 열 때 다시 읽는다.
   */
  async function loadCases() {
    if (S.cases) return S.cases;
    var rows = [];
    var failed = false;
    if (S.sb) {
      try {
        var res = await S.sb
          .from('collection_posts')
          .select('id, image_url, region, category, source')
          .neq('source', 'ai_render')
          .order('created_at', { ascending: false })
          .limit(REF_ROWS);
        if (res && !res.error) rows = res.data || [];
        else failed = true;
      } catch {
        failed = true; // 자체 시공 사진만
      }
    }
    S.cases = rows
      .filter(function (r) {
        return r && UUID_RE.test(r.id) && safeSrc(r.image_url) && r.source !== 'ai_render';
      })
      .map(function (r) {
        return {
          id: 'c:' + r.id,
          src: r.image_url,
          label: caseLabel(r.region),
          category: r.category || '',
        };
      })
      .concat(CASE_STATIC.map(staticCase));
    S.casesFailed = failed;
    return S.cases;
  }

  /** 좋아요 — 내가 ♡ 를 누른 시공사례 사진 (collection_my_likes, 좋아한 때 최신순 100장). 로그인 전에는 빈 목록 */
  async function loadLikes() {
    if (S.likes) return S.likes;
    var rows = [];
    var failed = false;
    if (S.sb && S.session) {
      try {
        var res = await S.sb.rpc('collection_my_likes', { p_limit: LIKE_ROWS });
        if (res && !res.error && Array.isArray(res.data)) rows = res.data;
        else failed = true;
      } catch {
        failed = true;
      }
    }
    S.likes = rows
      .filter(function (r) {
        return r && UUID_RE.test(r.post_id) && safeSrc(r.image_url);
      })
      .map(function (r) {
        return {
          id: 'c:' + r.post_id,
          src: r.image_url,
          label: String(r.place_label || r.door_color || '좋아요').slice(0, 40),
        };
      });
    S.likesFailed = failed;
    return S.likes;
  }

  /** 고른 품목의 시공사례만 — 없으면 전체 (ai-design.html caseByKind 와 같다) */
  function caseScope() {
    var all = S.cases || [];
    var cats = CASE_KINDS[S.choices.kind] || [];
    var hit = all.filter(function (r) {
      return cats.indexOf(r.category) >= 0;
    });
    return hit.length ? { list: hit, filtered: true } : { list: all, filtered: false };
  }

  function kindLabel() {
    for (var i = 0; i < KINDS.length; i++)
      if (KINDS[i].key === S.choices.kind) return KINDS[i].label;
    return '';
  }

  // 고르기 줄 — ③ 단계 안에서 바로 좌우로 넘기며 고른다 (2026-12-08 대표님 「고르기 버튼 만들지 말고 바로」).
  // 시공사례 한 줄 — 내가 좋아요한 사진은 붉은 하트 (12-09). 줄이 처음 보일 때 P 를 만들고 목록을 읽는다
  var P = null;

  function pickTile(r) {
    return (
      '<button type="button" class="mk-pick-tile" data-ref="' +
      esc(r.id) +
      '" aria-pressed="false" aria-label="' +
      esc(r.label || '사진') +
      '"><img class="mk-pick-img" alt="" loading="lazy" decoding="async" src="' +
      esc(refThumb(r)) +
      '" /><span class="mk-pick-cap">' +
      esc(r.label) +
      '</span><span class="mk-pick-no" aria-hidden="true"></span>' +
      '<span class="mk-pick-like" aria-hidden="true" hidden><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">' +
      '<path d="M12 20s-7.5-4.6-7.5-10.1A4.2 4.2 0 0 1 12 7.4a4.2 4.2 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20z"/></svg>' +
      '</span></button>'
    );
  }

  function pickList() {
    return S.cases ? caseScope().list : null;
  }

  /**
   * 내가 좋아요한 시공사례 id ('c:' + 게시물 id) — 읽기 전 · 로그인 전에는 빈 것.
   * AI 연출 사진은 줄에 's:' + 파일 이름으로 들어간다 (그 게시물은 source 'ai_render' 라 loadCases 가 뺀다) —
   * 좋아요한 게시물의 사진 주소가 그 파일이면 's:' + 파일 이름에도 하트를 단다 (2026-12-09 — 시공사례에서 ♡ 한 AI 연출 사진에 하트가 없었다).
   */
  function likedSet() {
    var o = {};
    (S.likes || []).forEach(function (r) {
      o[r.id] = true;
      var m = PORTFOLIO_RE.exec(r.src);
      if (m) o['s:' + m[1]] = true;
    });
    return o;
  }

  /** 지금 칸을 다시 그린다 (칸을 바꿨거나 · 목록이 왔거나 · 품목이 바뀌었을 때) — 넘긴 자리는 처음으로 */
  function paintPicker() {
    if (!P) return;
    var b = P.body;
    var list = pickList();
    var grid = b.querySelector('[data-pick-grid]');
    var hint = b.querySelector('[data-pick-hint]');
    P.kind = S.choices.kind;
    if (!list) {
      grid.innerHTML = '';
      hint.textContent = '불러오는 중…';
      return;
    }
    grid.innerHTML = list.map(pickTile).join('');
    grid.scrollLeft = 0;
    paintHint();
    syncPicker();
  }

  function paintHint() {
    var b = P.body;
    var list = pickList() || [];
    var hint = b.querySelector('[data-pick-hint]');
    if (!list.length) {
      hint.textContent = S.casesFailed ? '시공사례를 불러오지 못했습니다' : '아직 시공사례가 없습니다';
    } else {
      var scope = caseScope();
      var k = kindLabel();
      hint.textContent =
        (scope.filtered ? k + ' 사례 ' : k ? k + ' 사례가 아직 없어 전체 ' : '전체 ') +
        list.length +
        '장 · 옆으로 넘겨 보세요';
    }
  }

  /** 누른 표시 · 고른 차례 번호 · 장수 — 줄은 다시 그리지 않는다 (다시 그리면 넘긴 자리가 처음으로 튄다) */
  function syncPicker() {
    if (!P) return;
    var liked = likedSet();
    P.body.querySelectorAll('[data-ref]').forEach(function (t) {
      var id = t.getAttribute('data-ref');
      var i = refIndex(id);
      t.setAttribute('aria-pressed', String(i >= 0));
      t.querySelector('.mk-pick-no').textContent = i >= 0 ? String(i + 1) : '';
      t.querySelector('.mk-pick-like').hidden = !liked[id];
      var cap = t.querySelector('.mk-pick-cap').textContent || '사진';
      t.setAttribute('aria-label', liked[id] ? cap + ' · 좋아요한 사진' : cap);
    });
    var msg = P.body.querySelector('[data-pick-msg]');
    msg.textContent = P.msg;
    msg.hidden = !P.msg;
  }

  function findRef(id) {
    var lists = [S.cases || [], S.likes || []];
    for (var k = 0; k < lists.length; k++) {
      var i = refIndexIn(lists[k], id);
      if (i >= 0) return lists[k][i];
    }
    return null;
  }

  function toggleRef(id) {
    var i = refIndex(id);
    P.msg = '';
    if (i >= 0) S.refs.splice(i, 1);
    else if (S.refs.length >= MAX_REFS) P.msg = REF_FULL;
    else {
      var r = findRef(id);
      if (!r) return;
      var ref = { id: r.id, src: r.src, label: r.label };
      if (r.note) ref.note = r.note;
      S.refs.push(ref);
    }
    saveDraft();
    syncPicker();
    renderRefs();
    renderPhoto();
  }

  /** 줄 채우기 — 시공사례를 읽고, 로그인했으면 내 좋아요도 같이 읽어 하트를 단다 */
  async function fillPicker() {
    if (!P) return;
    P.msg = '';
    paintPicker();
    await Promise.all([pickList() ? null : loadCases(), loadLikes()]);
    if (!P) return;
    if (P.kind !== S.choices.kind || !P.body.querySelector('[data-ref]')) paintPicker();
    else syncPicker();
  }

  function onPickClick(e) {
    var tile = e.target.closest('[data-ref]');
    if (tile) toggleRef(tile.getAttribute('data-ref'));
  }

  /** ③ 칸이 보일 때 한 번 — 시공사례부터 읽는다. 그 뒤 품목이 바뀌면 시공사례 줄을 다시 거른다 */
  function ensurePicker() {
    var box = $('mkPick');
    if (!box) return;
    var sec = box.closest('[data-step]');
    var shown = S.step === 'refs' || (sec && !sec.hidden);
    if (!P) {
      if (!shown) return;
      P = { body: box, msg: '', kind: null };
      box.addEventListener('click', onPickClick);
      api.picking = fillPicker();
      return;
    }
    if (S.cases && P.kind !== S.choices.kind) paintPicker();
    else syncPicker();
  }

  function renderKind() {
    var c = S.choices;
    $('mkKinds').innerHTML = chips(KINDS, c.kind, 'data-kind', 'key');
    $('mkFBrands').innerHTML = chips(FRIDGE_BRANDS, c.fBrand, 'data-fbrand');
    $('mkFPos').innerHTML = chips(FRIDGE_POS, c.fPos, 'data-fpos');
    $('mkFridge').hidden = c.kind !== 'fridge';
    if ($('mkPrompt').value !== c.prompt) $('mkPrompt').value = c.prompt;
    if ($('mkBrief').value !== c.brief) $('mkBrief').value = c.brief;
    renderChat();
    if (c.kind === 'fridge') loadFridgeModels();
    painted();
  }

  // ── ② AI 상담 ──────────────────────────────────────────
  function mineCount() {
    return S.choices.chat.filter(function (m) {
      return m.role === 'me';
    }).length;
  }

  /** AI 첫 말 — 화면 글이라 기다림 없이 뜬다. 품목 구성에서 원하는 것을 부드럽게 묻는다(11-21 대표님).
      다음 질문부터 서버(차례: 도어 색 → 상판 · 벽 타일 → 조명 → 분위기) */
  function chatOpener() {
    return (
      (kindLabel() || '가구') +
      ' 구성에서 원하시는 게 있으면 편하게, 되도록 구체적으로 적어 주세요. 이야기 들으면서 하나씩 같이 정해 볼게요.'
    );
  }

  function renderChat() {
    var c = S.choices;
    var on = !!S.session;
    var talked = mineCount() > 0;
    var busy = !!S.chatBusy;
    var full = mineCount() >= CHAT_TURNS;
    var log = $('mkChatLog');
    var msgs = c.chat.length ? c.chat : [{ role: 'ai', text: chatOpener() }];
    var rows = !on
      ? []
      : msgs.map(function (m) {
          return '<p class="mk-chat-msg mk-chat-msg--' + m.role + '">' + esc(m.text) + '</p>';
        });
    if (on && busy)
      rows.push(
        '<p class="mk-chat-msg mk-chat-msg--ai mk-chat-msg--wait">' + esc(S.chatBusy) + '</p>'
      );
    log.innerHTML = rows.join('');
    log.hidden = !rows.length;
    log.scrollTop = log.scrollHeight;
    // 로그인 전에 적은 글은 첫 답 칸으로 옮겨 둔다 (한 번만 — 고객이 지우면 다시 넣지 않는다)
    if (on && !c.chat.length && c.prompt.trim() && !S.promptCarried && !$('mkChatInput').value) {
      $('mkChatInput').value = c.prompt.trim().slice(0, CHAT_TEXT_MAX);
      S.promptCarried = true;
    }
    $('mkPromptBox').hidden = on;
    $('mkChatRow').hidden = !(on && !full);
    $('mkChatSend').disabled = busy;
    $('mkBriefMake').hidden = !(on && talked);
    $('mkBriefMake').disabled = busy;
    $('mkBriefMake').textContent = c.brief ? '다시 정리하기' : '정리하기';
    $('mkChatReset').hidden = !(on && (talked || !!c.brief));
    $('mkChatReset').disabled = busy;
    $('mkChatLogin').hidden = on;
    $('mkChatLogin').setAttribute('href', loginHref());
    var note = full ? '상담은 ' + CHAT_TURNS + '마디까지입니다. 「정리하기」를 눌러 주세요.' : '';
    $('mkChatNote').textContent = note;
    $('mkChatNote').hidden = !note;
    $('mkChatError').textContent = S.chatError || '';
    $('mkChatError').hidden = !S.chatError;
    $('mkBriefBox').hidden = !c.brief && !S.briefOpen;
    $('mkBriefSaved').hidden = !(on && c.brief && S.briefSaved);
  }

  /** 상담 · 참고 내용을 비운다 — 「상담 내용 초기화」 · 다시 만들기 · 생성 시작. 이미 적은 정리본(마이페이지)은 그대로 둔다 */
  function clearConsult() {
    var c = S.choices;
    c.chat = [];
    c.prompt = '';
    c.brief = '';
    c.briefDoor = '';
    c.briefStyle = '';
    c.noteKey = '';
    S.briefOpen = false;
    S.briefSaved = false;
    S.chatError = '';
    S.promptCarried = false;
    ['mkChatInput', 'mkPrompt', 'mkBrief'].forEach(function (id) {
      var el = $(id);
      if (el) el.value = '';
    });
  }

  /** 상담 한 번의 열쇠 — 없으면 만든다 (uuid v4) */
  function noteKey() {
    var c = S.choices;
    if (c.noteKey) return c.noteKey;
    var k = '';
    try {
      if (window.crypto && typeof window.crypto.randomUUID === 'function') k = window.crypto.randomUUID();
    } catch {
      k = '';
    }
    if (!UUID_RE.test(k)) {
      var b = new Uint8Array(16);
      if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(b);
      else for (var i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
      b[6] = (b[6] & 0x0f) | 0x40;
      b[8] = (b[8] & 0x3f) | 0x80;
      var h = Array.prototype.map
        .call(b, function (x) {
          return (x + 256).toString(16).slice(1);
        })
        .join('');
      k = h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
    }
    c.noteKey = k;
    return k;
  }

  /** 상담에 같이 보내는 방 사진 — 긴 변 CHAT_EDGE JPEG. 한 번 만들어 같은 사진 동안 다시 쓴다. 못 만들면 null (글만 보낸다) */
  async function chatPhoto() {
    var p = S.photo;
    if (!p) return null;
    if (S.chatImg && S.chatImg.from === p.base64) return S.chatImg.img;
    var img = null;
    try {
      img = await api.shrinkPhoto(p, CHAT_EDGE);
    } catch {
      img = null;
    }
    S.chatImg = { from: p.base64, img: img };
    return img;
  }

  /** base64 사진 → 긴 변 edge JPEG ({ base64, mimeType }) */
  function shrinkPhoto(p, edge) {
    var bin = atob(p.base64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return shrinkBlob(new Blob([bytes], { type: p.mime }), edge);
  }

  /** 상담 서버 한 번 — path: '/api/chat' | '/api/chat/brief'. 실패면 던진다 */
  async function chatCall(path) {
    var c = S.choices;
    var body = { category: c.kind, app: true, messages: c.chat };
    if (path === '/api/chat/brief') body.note_key = noteKey(); // 정리본을 마이페이지에 (같은 상담이면 같은 줄)
    var img = await chatPhoto();
    if (img) {
      body.room_image = img.base64;
      body.image_type = img.mimeType;
    }
    var res = await fetch(API_BASE + path, {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify(body),
    });
    var data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!res.ok || !data || !data.success) throw new Error('chat ' + res.status);
    return data;
  }

  /** 고객 말 하나를 보내고 AI 답을 붙인다. 실패하면 그 말을 입력 칸으로 되돌린다 */
  async function sendChat(text) {
    var t = String(text || '')
      .trim()
      .slice(0, CHAT_TEXT_MAX);
    if (!t || S.chatBusy || !S.session || mineCount() >= CHAT_TURNS) return;
    if (!(await consentOk())) return;
    var before = S.choices.chat;
    // 첫 답이면 화면이 띄운 첫 질문도 대화에 넣는다 (AI 가 무엇에 대한 답인지 알게)
    var asked = before.length ? before : [{ role: 'ai', text: chatOpener() }];
    S.choices.chat = asked.concat([{ role: 'me', text: t }]);
    S.chatBusy = '답을 쓰는 중…';
    S.chatError = '';
    $('mkChatInput').value = '';
    renderChat();
    try {
      var data = await chatCall('/api/chat');
      var reply = typeof data.reply === 'string' ? data.reply.trim().slice(0, CHAT_TEXT_MAX) : '';
      if (!reply) throw new Error('empty');
      S.choices.chat = S.choices.chat.concat([{ role: 'ai', text: reply }]);
    } catch {
      S.choices.chat = before;
      $('mkChatInput').value = t;
      S.chatError = CHAT_FAIL;
    }
    S.chatBusy = '';
    saveDraft();
    renderChat();
  }

  /** 「정리하기」 — 상담을 연출컷 참고 내용으로. 고객이 읽고 고친다 */
  async function makeBrief() {
    if (S.chatBusy || !S.session || !mineCount()) return;
    S.chatBusy = '상담 내용을 정리하는 중…';
    S.chatError = '';
    renderChat();
    try {
      var data = await chatCall('/api/chat/brief');
      var brief = typeof data.brief === 'string' ? data.brief.trim().slice(0, REQUEST_MAX) : '';
      if (!brief) throw new Error('empty');
      S.choices.brief = brief;
      S.choices.briefDoor = has(DOORS, data.door_color) ? data.door_color : '';
      S.choices.briefStyle = has(STYLES, data.design_style) ? data.design_style : '';
      S.briefOpen = true;
      S.briefSaved = data.saved === true;
      $('mkBrief').value = brief;
    } catch {
      S.chatError = BRIEF_FAIL;
    }
    S.chatBusy = '';
    saveDraft();
    renderChat();
  }

  function costText() {
    if (!S.cost) return '';
    var t = S.cost + ' 크레딧 차감';
    if (!S.session) return t + ' · 로그인하면 생성할 수 있습니다';
    if (S.balance != null) t += ' · 남은 ' + Math.floor(S.balance / S.cost) + '회';
    return t;
  }

  function renderBar() {
    var kind = S.step === 'kind';
    var refs = S.step === 'refs';
    // ① → ② → ③ 은 「다음」, ③ 에서 「연출컷 생성」 (참고 사진은 고르지 않아도 된다)
    $('mkNext').hidden = !(S.step === 'photo' || kind);
    $('mkNext').disabled = !S.photo;
    $('mkNext').textContent = kind ? '다음 · 참고 사진 고르기' : '다음 · 품목 고르기';
    $('mkRun').hidden = !refs;
    // 참고 사진을 준비하거나 요청을 보내는 동안은 막는다 (시작된 뒤 누르면 결과 화면으로 간다)
    $('mkRun').disabled = !S.photo || (S.phase === 'loading' && !S.genId);
    $('mkPost').hidden = !refs;
    var cost = refs ? costText() : '';
    $('mkCost').hidden = !cost;
    $('mkCost').textContent = cost;
    $('mkNotice').textContent = S.notice;
    $('mkNotice').hidden = !S.notice;
    $('mkBar').hidden = S.step === 'result';
    painted();
  }

  /** 그린 뒤 — 공간 맵(segan/house-map.js)이 가운데 칸 모양을 맞춘다. 맵이 없으면 아무것도 안 한다 */
  function painted() {
    if (typeof api.onPaint !== 'function') return;
    try {
      api.onPaint();
    } catch {
      /* 맵이 실패해도 연출컷 흐름은 그대로 */
    }
  }

  function render() {
    renderSteps();
    renderPhoto();
    renderKind();
    renderRefs();
    renderBar();
    renderResult();
    ensurePicker();
  }

  // ── ③ 결과 ─────────────────────────────────────────────
  function shotLabel(r) {
    return r && r.label ? r.label : '연출컷';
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

  /** 연출컷 이름 — 제목, 없으면 「품목 연출컷」 (내 연출컷 목록과 같다) */
  function genLabel(g) {
    if (g.title) return g.title;
    for (var i = 0; i < KINDS.length; i++) {
      if (KINDS[i].key === g.category) return KINDS[i].label + ' 연출컷';
    }
    return (g.category || '가구') + ' 연출컷';
  }

  /** 12분 넘게 진행 중인 잡 — 멈춘 것으로 본다 (내 연출컷 목록 · 워커와 같은 기준) */
  function staleJob(g) {
    return (
      ACTIVE.indexOf(g.status) >= 0 && Date.now() - new Date(g.created_at).getTime() >= STALE_MS
    );
  }

  function jobFailed(g) {
    return !!g && (g.status === 'failed' || staleJob(g));
  }

  function isShared(g) {
    return !!(
      g.share_expires_at &&
      !g.share_revoked_at &&
      new Date(g.share_expires_at) > new Date()
    );
  }

  /** 로그인하면 돌아올 곳 — 같은 결과 주소 (js/auth-redirect.js 가 받는 같은 사이트 *.html) */
  function resultLoginHref(id) {
    return (
      LOGIN_PAGE +
      '?redirect=' +
      encodeURIComponent(RETURN_TARGET + '?g=' + encodeURIComponent(id) + '#result')
    );
  }

  function renderResult() {
    var box = $('mkShots');
    if (!box) return;
    var loading = S.phase === 'loading';
    var done = S.phase === 'done';
    var gate = S.phase === 'signin';
    var n = S.results.length;
    if (S.sel >= n) S.sel = 0;

    // 로그인 없이 연 결과 주소 — 로그인 안내만
    $('mkResGate').hidden = !gate;
    if (gate) $('mkResLogin').setAttribute('href', resultLoginHref(S.genId));
    $('mkResInfo').hidden = !S.gen;
    $('mkResInfo').textContent = S.gen
      ? genLabel(S.gen) + (S.gen.created_at ? ' · ' + when(S.gen.created_at) : '')
      : '';

    // 만드는 중에는 진행 줄(서버의 단계 안내 · 진행률)만, 끝나면 장수
    $('mkResState').textContent = loading ? '약 1~2분 걸립니다' : done ? n + ' / ' + MAX_SHOTS : '';
    $('mkResActs').hidden = !(done && n);
    $('mkDownload').textContent = n > 1 ? '모두 다운로드 · ' + n + '장' : '다운로드';
    $('mkProgress').hidden = !loading;
    $('mkProgressBar').style.width = Math.max(4, Math.min(100, S.progress || 0)) + '%';
    $('mkProgressLabel').textContent = S.progressLabel || '생성을 요청하는 중';

    var main = S.results[S.sel];
    var thumbs = [];
    for (var i = 0; i < MAX_SHOTS; i++) {
      if (i === S.sel && main) continue;
      thumbs.push(i);
    }
    var mainHTML = main
      ? '<figure class="mk-shot mk-shot--main"><img src="' +
        esc(main.src) +
        '" alt="' +
        esc(shotLabel(main)) +
        '" /><figcaption>' +
        esc(shotLabel(main)) +
        '</figcaption></figure>'
      : '<div class="mk-shot mk-shot--main mk-shot--wait" aria-hidden="true"></div>';
    var thumbHTML = thumbs
      .slice(0, MAX_SHOTS - 1)
      .map(function (i) {
        var r = S.results[i];
        return r
          ? '<button type="button" class="mk-thumb" data-shot="' +
              i +
              '" aria-label="' +
              esc(shotLabel(r)) +
              ' 크게 보기"><img src="' +
              esc(r.src) +
              '" alt="" /></button>'
          : '<span class="mk-thumb mk-thumb--wait" aria-hidden="true"></span>';
      })
      .join('');
    box.innerHTML = mainHTML + '<div class="mk-thumbs">' + thumbHTML + '</div>';
    box.hidden = gate || (S.phase === 'failed' && !n);

    var err = $('mkResError');
    err.hidden = S.phase !== 'failed';
    err.textContent = S.error;
    // 잡이 실패했거나 멈췄으면 크레딧을 돌려드린다 (워커가 기본안 없이 끝나면 환불한다)
    $('mkRefund').hidden = !(S.phase === 'failed' && jobFailed(S.gen));
    $('mkRefund').textContent = REFUND_NOTE;
    $('mkRetry').hidden = S.phase !== 'failed';
    $('mkResMsg').textContent = S.resMsg;
    $('mkResMsg').hidden = !S.resMsg;

    renderQuote();
    renderManage();
    $('mkResFoot').hidden = !(done || S.phase === 'failed');
    painted();
  }

  // ── 결과 관리 — 공유 중단 · 시공사례 ──
  function renderManage() {
    var g = S.gen;
    var on = !!g && S.phase !== 'signin';
    var done = on && S.phase === 'done';

    // 공유 링크 — 새로 만들지 않는다. 이미 보낸 링크가 살아 있을 때만 칸이 보이고, 끌 수만 있다
    var shared = done && isShared(g);
    $('mkShareBox').hidden = !shared;
    if (shared)
      $('mkShareState').textContent =
        '공유 중 · ' +
        when(g.share_expires_at) +
        ' 까지. 그때까지 보낸 링크로 로그인 없이 이 연출컷을 볼 수 있습니다.';

    // 시공사례에서 내리기 — 읽은 것만 그린다
    $('mkPostBox').hidden = !(on && S.post);

    $('mkBoxMsg').textContent = S.boxMsg;
    $('mkBoxMsg').hidden = !S.boxMsg;
  }

  function boxMsg(text) {
    S.boxMsg = text || '';
    renderManage();
  }

  /** 시공사례 게시물 — 생성 API 가 싣지 않는 칸이라 Supabase 에서 읽는다 (내 연출컷과 같은 표) */
  async function loadExtras() {
    var g = S.gen;
    if (!g || !S.sb || !S.session || !S.session.user) return;
    var uid = S.session.user.id;
    var post = null;
    try {
      var p = await S.sb
        .from('collection_posts')
        .select('id, generation_id, storage_path, hq_picked_at')
        .eq('user_id', uid)
        .eq('source', 'ai_render')
        .eq('generation_id', g.id);
      // 본사가 고른 것(공개된 것)만 「시공사례에서 내리기」 — 예전 자동 게시 행은 시공사례에 안 보이므로 단추가 없다 (DB 0075)
      if (p && !p.error && Array.isArray(p.data))
        post = (p.data[0] && p.data[0].hq_picked_at && p.data[0]) || null;
    } catch {
      /* 못 읽으면 내리기를 그리지 않는다 */
    }
    if (S.gen !== g) return; // 그 사이 다른 결과로 바뀌었다
    S.post = post;
  }

  /** 가운데 작은 창으로 묻는다 (segan/shell.js SeganShell.sheet, kind 'dialog') — 막는 확인만 */
  function confirmDialog(title, text, yesLabel, onYes) {
    var sheet = window.SeganShell && window.SeganShell.sheet;
    if (!sheet) return null;
    var body = document.createElement('div');
    body.className = 'mk-confirm';
    var p = document.createElement('p');
    p.className = 'mk-note';
    p.textContent = text;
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
    body.appendChild(p);
    body.appendChild(acts);
    var h = sheet.open({ title: title, body: body, kind: 'dialog', initialFocus: no });
    no.addEventListener('click', function () {
      h.close();
    });
    yes.addEventListener('click', function () {
      yes.disabled = true;
      no.disabled = true;
      onYes(h);
    });
    return h;
  }

  // 공유 중단 — 보낸 링크를 끈다 (새로 만드는 길은 없다)
  async function stopShare() {
    var g = S.gen;
    if (!g) return;
    $('mkShareStop').disabled = true;
    try {
      var res = await fetch(API_BASE + '/api/generate/' + g.id + '/share', {
        method: 'DELETE',
        headers: await authHeaders(),
      });
      var data = await res.json().catch(function () {
        return {};
      });
      if (!res.ok) throw new Error(data.error || '공유를 중단하지 못했습니다');
      g.share_revoked_at = new Date().toISOString();
      S.boxMsg = '공유를 중단했습니다 — 보낸 링크는 더 이상 열리지 않습니다';
    } catch (e) {
      S.boxMsg = e.message || '공유를 중단하지 못했습니다';
    }
    $('mkShareStop').disabled = false;
    renderManage();
  }

  // 시공사례에서 내리기 (my-designs.html unpost 와 같은 순서 — 행을 먼저 지우고 파일을 지운다)
  function askUnpost() {
    if (!S.gen || !S.post) return;
    confirmDialog('시공사례에서 내리기', UNPOST_ASK, '내리기', unpost);
  }

  async function unpost(h) {
    var post = S.post;
    var fail = '';
    try {
      var res = await S.sb.from('collection_posts').delete().eq('id', post.id).select('id');
      if (res.error || !res.data || !res.data.length)
        fail = '시공사례에서 내리지 못했습니다' + (res.error ? ' — ' + res.error.message : '');
    } catch (e) {
      fail = '시공사례에서 내리지 못했습니다' + (e && e.message ? ' — ' + e.message : '');
    }
    if (!fail && post.storage_path) {
      try {
        await S.sb.storage.from('collection').remove([post.storage_path]);
      } catch {
        /* 행은 지웠다 — 파일이 남아도 목록에는 안 보인다 */
      }
    }
    await h.close();
    if (!fail && S.post === post) S.post = null;
    boxMsg(fail || '시공사례에서 내렸습니다');
  }

  /**
   * 예상 견적 — 기준 견적(합계, VAT 포함)과 최소(−10 %) · 최대(+50 %), 만 원 단위.
   * 2026-12-02 대표님 「상세 품목별로 보여주지 말고 최종 견적만」 → 같은 날 「기준 견적 표시 해주고 최소 최대 견적
   * 보여줘. 최소는 -10% 최대는 +50%」. 늘 합계에서 센다 — 서버(generate-api quote.js QUOTE_MIN_RATE ·
   * QUOTE_MAX_RATE)와 같은 비율이고, 예전에 저장된 띠(quote.band)는 보지 않는다. 합계가 없으면 null.
   */
  var QUOTE_MIN_RATE = 0.9;
  var QUOTE_MAX_RATE = 1.5;
  function quoteParts(q) {
    var total = Number(q && q.total) || 0;
    if (!(total > 0)) return null;
    var man = function (v) {
      return Math.round(v / 10000).toLocaleString('ko-KR') + '만 원';
    };
    return { base: man(total), min: man(total * QUOTE_MIN_RATE), max: man(total * QUOTE_MAX_RATE) };
  }

  /** 한 줄로 — 「174만 원 (최저 예상 156만 원 ~ 최고 예상 261만 원)」. 합계가 없으면 빈 글 (상담 신청 요약 줄이 쓴다).
   *  글은 2026-12-02 대표님 「최저 예상, 최고 예상으로 바꿔줘」 */
  function quoteRange(q) {
    var p = quoteParts(q);
    return p ? p.base + ' (최저 예상 ' + p.min + ' ~ 최고 예상 ' + p.max + ')' : '';
  }

  /** 5 견적서 (예상 견적) — 품목 줄 없이 「기준 견적」 · 「최저 예상」 · 「최고 예상」 세 줄 */
  function renderQuote() {
    var p = quoteParts(S.quote);
    var box = $('mkQuote');
    var show = S.phase === 'done' && !!p;
    box.hidden = !show;
    if (!show) return;
    $('mkQuoteBase').textContent = p.base;
    $('mkQuoteMin').textContent = p.min;
    $('mkQuoteMax').textContent = p.max;
    $('mkConsult').setAttribute('href', consultHref());
    // 버튼은 하나 — 길(S.route)에 따라 「상담 신청」 또는 「프로젝트로 잇기」. 길을 모르는 동안에는 둘 다 감춘다
    $('mkConsult').hidden = S.route !== 'consult';
    $('mkConsultNote').hidden = S.route !== 'consult';
    $('mkAttach').hidden = S.route !== 'project';
    $('mkAttachNote').hidden = S.route !== 'project';
  }

  // ── 단계 이동 ───────────────────────────────────────────
  /** popstate 가 시트 · 옆 패널의 기록 칸인가 (segan/shell.js SeganShell.sheet.isSheetState) */
  function sheetEntry(e) {
    var sheet = window.SeganShell && window.SeganShell.sheet;
    return !!(sheet && sheet.isSheetState(e && e.state));
  }

  function setStep(step, push) {
    if (step === 'result' && !S.genId) step = 'refs';
    if ((step === 'kind' || step === 'refs') && !S.photo) step = 'photo';
    S.step = step;
    S.notice = '';
    var hash = step === 'photo' ? '' : '#' + step;
    try {
      var url = location.pathname + location.search + hash;
      if (push) history.pushState({ mk: step }, '', url);
      else history.replaceState({ mk: step }, '', url);
    } catch {
      /* noop */
    }
    saveDraft();
    render();
    // 새 단계는 맨 위(진행 단계 줄)부터 보인다 — 위 막대가 sticky 라 요소로 스크롤하면 줄이 가려진다
    if (push && typeof window.scrollTo === 'function') {
      try {
        window.scrollTo(0, 0);
      } catch {
        /* jsdom */
      }
    }
  }

  async function setPhoto(file, fromCamera) {
    $('mkPhotoError').hidden = true;
    try {
      S.photo = await api.readImage(file, fromCamera);
    } catch (e) {
      $('mkPhotoError').textContent = e.message;
      $('mkPhotoError').hidden = false;
      return;
    }
    S.fit = 'contain'; // 새 사진은 전체 보기부터
    saveDraft();
    render();
  }

  function clearPhoto() {
    S.photo = null;
    $('mkCameraInput').value = '';
    $('mkAlbumInput').value = '';
    dropDraftPhoto();
    clearConsult(); // 다른 방 사진 — 지난 상담은 비운다
    storeChoices();
    if (S.step !== 'photo') setStep('photo', false);
    else render();
  }

  function setChoice(key, value) {
    S.choices[key] = value;
    saveDraft();
    renderKind();
    renderBar();
  }

  // ── 크레딧을 쓰는 버튼 ──────────────────────────────────
  function loginHref() {
    return LOGIN_PAGE + '?redirect=' + encodeURIComponent(RETURN_TARGET);
  }

  async function run() {
    if (S.phase === 'loading') {
      setStep('result', true); // 이미 만드는 중 — 두 번 차감하지 않는다
      return;
    }
    if (!S.photo) return;
    if (!S.session) {
      // 로그인 전: 이 기기에만 담고 로그인하러 간다. 돌아오면 같은 단계로 되살린다 (참고 사진은 id · 주소만).
      S.step = 'refs';
      if (saveDraft()) markResume();
      else {
        S.notice =
          '사진이 커서 이 기기에 잠시 담지 못했습니다. 로그인한 뒤 사진을 다시 골라 주세요.';
        renderBar();
      }
      api.go(loginHref());
      return;
    }
    await api.start();
  }

  // ── 생성 (ai-design.html 과 같은 요청 · 같은 흐름) ──────
  async function authHeaders() {
    var h = { 'Content-Type': 'application/json' };
    try {
      if (S.sb) {
        var r = await S.sb.auth.getSession();
        var t = r && r.data && r.data.session && r.data.session.access_token;
        if (t) h.Authorization = 'Bearer ' + t;
      }
    } catch {
      /* 토큰이 없으면 서버가 401 */
    }
    return h;
  }

  /**
   * 요청 본문 — ai-design.html run() 과 같은 칸.
   * 2026-11-21: 스타일 · 도어 색 · 벽 폭 · 급수 · 배기 칸을 뺐다 (워커 기본값 · 자동 인식). 요청 글은 customer_request —
   *   연출컷 참고 내용(정리 뒤 고친 글)이 있으면 그것, 없으면 적은 글. 정리가 고른 색 · 스타일은 참고 내용과 함께만.
   * refs: 보낼 참고 사진 (encodeRefs) — [{ base64, mimeType, role, note? }]. 없으면 칸째 뺀다 (예전과 같은 본문)
   */
  /** 정리 전 요청 글 — 적은 글과 고객 답(같은 글은 한 번), ' / ' 로 잇는다 */
  function plainRequest() {
    var out = [];
    [S.choices.prompt]
      .concat(
        S.choices.chat
          .filter(function (m) {
            return m.role === 'me';
          })
          .map(function (m) {
            return m.text;
          })
      )
      .forEach(function (t) {
        t = String(t || '').trim();
        if (t && out.indexOf(t) < 0) out.push(t);
      });
    return out.join(' / ');
  }

  function buildBody(refs) {
    var c = S.choices;
    var p = S.photo;
    var brief = c.brief.trim();
    var request = (brief || plainRequest()).slice(0, REQUEST_MAX);
    var body = {
      room_image: p.base64,
      image_type: p.mime,
      category: c.kind,
      design_style: (brief && c.briefStyle) || undefined,
      door_color: (brief && c.briefDoor) || undefined,
      customer_request: request || undefined,
      reference_images: refs && refs.length ? refs : undefined,
      room_focal35: p.focal35 || undefined,
    };
    if (c.kind === 'fridge') {
      body.fridge_options = { brand: c.fBrand, position: c.fPos };
      var models = [c.fModel, c.fKimchi].filter(Boolean);
      if (models.length) body.fridge_options.models = models;
    }
    // 공간 맵 — 계정에 담긴 공간일 때만 (서버가 본인 집 공간인지 다시 본다, generate-api resolveHouseRoom)
    if (S.roomId && UUID_RE.test(S.roomId)) body.house_room_id = S.roomId;
    return body;
  }

  /** 긴 변을 max 까지 줄인 크기 (키우지는 않는다) — js/reference-images.js fitLongEdge 와 같은 셈 */
  function fitEdge(w, h, max) {
    var long = Math.max(w, h);
    if (!long || long <= max) return { w: Math.round(w), h: Math.round(h) };
    var k = max / long;
    return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
  }

  /** 그림 파일(Blob) → 긴 변 REF_EDGE 의 JPEG base64. 투명한 곳은 흰 바탕 (JPEG 는 투명이 없다) */
  function shrinkBlob(blob, edge) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(blob); // 같은 출처 주소라 캔버스가 더럽혀지지 않는다
      var img = new Image();
      var done = function () {
        URL.revokeObjectURL(url);
      };
      img.onerror = function () {
        done();
        reject(new Error('이미지를 열지 못했습니다'));
      };
      img.onload = function () {
        try {
          var size = fitEdge(img.naturalWidth, img.naturalHeight, edge || REF_EDGE);
          var cv = document.createElement('canvas');
          cv.width = size.w;
          cv.height = size.h;
          var ctx = cv.getContext('2d');
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, size.w, size.h);
          ctx.drawImage(img, 0, 0, size.w, size.h);
          resolve({
            base64: cv.toDataURL('image/jpeg', 0.9).split(',')[1],
            mimeType: 'image/jpeg',
          });
        } catch (e) {
          reject(e);
        }
        done();
      };
      img.src = url;
    });
  }

  /**
   * 참고 사진 하나 → { base64, mimeType }. 주소에서 받아(ai-design.html fetchAsBase64 와 같이) 줄인다.
   * 시험이 바꿔 끼운다 (api.readRef)
   */
  async function readRef(ref) {
    var res = await fetch(ref.src, { cache: 'force-cache' });
    if (!res.ok) throw new Error('참고 사진을 받지 못했습니다');
    return shrinkBlob(await res.blob());
  }

  /**
   * 고른 참고 사진을 보낼 모양으로 (고른 차례) — 못 받은 것은 뺀다. { list, skipped }
   * 한 장씩 차례로 줄인다 — 폰에서 큰 사진 다섯 장을 한꺼번에 풀면 메모리가 모자랄 수 있다
   */
  async function encodeRefs() {
    var picked = S.refs.slice(0, MAX_REFS);
    var list = [];
    for (var i = 0; i < picked.length; i++) {
      var r = picked[i];
      try {
        var img = await api.readRef(r);
        if (!img || typeof img.base64 !== 'string' || !img.base64) continue;
        var role = refRole(r);
        var ref = { base64: img.base64, mimeType: img.mimeType || 'image/jpeg', role: role };
        // 테마 사진의 설명은 색감을 뽑을 때 힌트로 쓴다 (워커 cleanThemeNote — 테마일 때만 받는다)
        if (role === 'theme' && r.note) ref.note = r.note;
        list.push(ref);
      } catch {
        /* 이 한 장만 뺀다 */
      }
    }
    return { list: list, skipped: picked.length - list.length };
  }

  function wait(ms) {
    return new Promise(function (r) {
      setTimeout(r, ms);
    });
  }

  /** 서버 행 → 화면 상태 (ai-design.html applyGeneration 과 같다). 서명 URL 은 같은 파일이면 처음 주소를 둔다 */
  function applyGeneration(g) {
    S.genId = g.id;
    var had = {};
    S.results.forEach(function (r) {
      if (r.path) had[r.path] = r.src;
    });
    S.results = (g.images || []).slice(0, MAX_SHOTS).map(function (im) {
      return {
        src: (im.path && had[im.path]) || im.url,
        path: im.path || null,
        label: im.label || '',
      };
    });
    S.quote = g.quote || null;
    S.progress = Number(g.progress) || 0;
    // 결과 관리에 쓰는 칸 (생성 API GET 이 싣는 그대로)
    S.gen = {
      id: g.id,
      status: g.status,
      error: g.error || '',
      category: g.category || null,
      title: g.title || null,
      created_at: g.created_at || null,
      share_expires_at: g.share_expires_at || null,
      share_revoked_at: g.share_revoked_at || null,
    };
  }

  /** 결과 화면 상태를 비운다 (새 생성 · 다른 결과 열기 · 처음부터) */
  function resetResult() {
    S.results = [];
    S.quote = null;
    S.sel = 0;
    S.progress = 0;
    S.error = '';
    S.resMsg = '';
    S.gen = null;
    S.post = null;
    S.boxMsg = '';
  }

  /** 멈춘 잡(12분 넘게 진행 중)은 실패로 본다 — 더 읽지 않는다 */
  function failIfStale(g) {
    if (staleJob(g)) throw new Error(g.error || '연출컷을 만들지 못했습니다');
  }

  /**
   * 잡 상태를 한 번 읽는다. 못 읽었으면 null — 연결이 끊겼거나(fetch 가 던짐) 서버가 5xx · JSON 아닌 답을 줬다.
   * 못 읽은 것은 잡이 실패한 것이 아니다 (서버 잡은 계속 돈다). 없는 결과(404) · 서버가 거절한 요청은 던진다
   */
  async function readJob(id) {
    var res;
    var data;
    try {
      res = await fetch(API_BASE + '/api/generate/' + id, { headers: await authHeaders() });
    } catch {
      return null;
    }
    if (res.status === 404) throw new Error('생성 결과를 찾을 수 없습니다');
    try {
      data = await res.json();
    } catch {
      return null;
    }
    if (res.status >= 500 || !data) return null;
    if (!res.ok || !data.success) throw new Error(data.error ? data.error : '상태를 읽지 못했습니다');
    return data.generation || null;
  }

  /**
   * 잡이 끝날 때까지 3초마다 읽는다. 실패 화면은 서버가 잡을 「실패」로 줄 때만 —
   * 읽기가 안 되면 이어서 다시 읽고, 이어지면 진행 줄에 연결 안내를 보인다 (오류 원문은 보이지 않는다).
   * 여기서 실패로 바꾸면 「다시 시도」가 떠서, 돌고 있는 잡을 두고 크레딧을 한 번 더 쓰게 된다
   */
  async function poll(id) {
    var misses = 0;
    for (;;) {
      await wait(POLL_MS);
      var g = await readJob(id);
      if (!g) {
        misses += 1;
        if (misses >= POLL_MISS_NOTICE && S.progressLabel !== RECONNECT_NOTE) {
          S.progressLabel = RECONNECT_NOTE;
          renderResult();
        }
        continue;
      }
      misses = 0;
      applyGeneration(g);
      if (g.status === 'done') {
        S.phase = 'done';
        S.progressLabel = '';
        return;
      }
      if (g.status === 'failed') throw new Error(g.error || '생성에 실패했습니다');
      failIfStale(g);
      S.progressLabel = (g.step_label || '생성 중') + ' · ' + (g.progress || 0) + '%';
      renderResult();
    }
  }

  function failed(e) {
    S.phase = 'failed';
    S.error = (e && e.message) || '생성에 실패했습니다';
    S.progressLabel = '';
  }

  /** 크레딧을 쓰는 곳 — 로그인한 사람이 버튼을 눌렀을 때만 온다 */
  /** 가입 동의(segan/consent.js, 셸이 부른다) — 동의 전이면 창을 띄우고, 닫으면 false. 셸이 없거나 로그인 전이면 true */
  function consentOk() {
    var S = window.SeganShell;
    return S && S.consent ? S.consent() : Promise.resolve(true);
  }

  async function start() {
    if (S.phase === 'loading' || !S.photo || !S.session) return;
    if (!(await consentOk())) return;
    S.phase = 'loading';
    S.genId = null;
    resetResult();
    S.progressLabel = '생성을 요청하는 중';
    // 참고 사진을 받아 줄이는 동안 — 버튼은 막고 안내한다 (renderBar)
    S.notice = S.refs.length ? '참고 사진을 준비하는 중' : '';
    renderBar();
    try {
      $('mkRun').disabled = true;
      var refs = await encodeRefs();
      var body = buildBody(refs.list);
      S.notice = '';
      renderBar();
      var res = await fetch(API, {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify(body),
      });
      // 402 는 크레딧 소진(업체 구독이 멈춘 업체면 그 안내), 409 는 이미 만드는 중 (ai-design.html 과 같은 문구)
      if (res.status === 402) throw await paymentRequiredError(res);
      if (res.status === 409)
        throw new Error('이미 생성 중인 작업이 있습니다. 끝난 뒤 다시 시도해 주세요.');
      var data = await res.json();
      if (!res.ok || !data.success)
        throw new Error(data && data.error ? data.error : '생성에 실패했습니다');
      if (res.status !== 202 || !data.id) throw new Error('생성에 실패했습니다');
      S.genId = data.id;
      if (data.credit && data.credit.balance != null) S.balance = data.credit.balance;
      if (refs.skipped) S.resMsg = '참고 사진 ' + refs.skipped + '장을 불러오지 못해 빼고 만듭니다';
      // 시작됐다 — 이 기기에 담아 둔 사진을 지운다 (화면의 사진은 실패 때 다시 시도하려고 남긴다)
      dropDraftPhoto();
      // 상담도 썼다 — 비운다 (보낸 참고 내용은 이 연출컷에 남고, 정리본은 마이페이지에)
      clearConsult();
      storeChoices();
      try {
        history.replaceState(
          { mk: 'result' },
          '',
          location.pathname + '?g=' + encodeURIComponent(data.id) + '#result'
        );
      } catch {
        /* noop */
      }
      setStep('result', true);
      await poll(data.id);
    } catch (e) {
      failed(e);
      if (!S.genId) {
        // 시작도 못 했다 — 생성 버튼이 있는 참고 사진 단계에서 안내하고 다시 누를 수 있게
        S.phase = 'idle';
        S.notice = S.error;
        S.step = 'refs';
        render();
        return;
      }
    }
    await loadExtras(); // 끝나면 시공사례에 올라간다 — 그 게시물을 읽는다
    render();
  }

  /** 저장된 결과 열기 (?g=<id>) — 읽기만 한다. 크레딧을 쓰지 않는다 */
  async function openGeneration(id) {
    S.genId = id;
    S.phase = 'loading';
    resetResult();
    S.progressLabel = '불러오는 중';
    setStep('result', false);
    try {
      var res = await fetch(API_BASE + '/api/generate/' + id, { headers: await authHeaders() });
      var data = await res.json();
      if (!res.ok || !data.success)
        throw new Error(data && data.error ? data.error : '불러오지 못했습니다');
      var g = data.generation;
      applyGeneration(g);
      await loadExtras();
      if (g.status === 'done') S.phase = 'done';
      else if (g.status === 'failed') failed(new Error(g.error || '생성에 실패했습니다'));
      else {
        failIfStale(g);
        S.progressLabel = (g.step_label || '생성 중') + ' · ' + (g.progress || 0) + '%';
        renderResult();
        await poll(id);
        await loadExtras();
      }
    } catch (e) {
      failed(e);
    }
    render();
  }

  /** 로그인 없이 결과 주소를 열었다 — 로그인 안내만 (로그인하면 같은 주소로 돌아온다) */
  function showSignin(id) {
    S.genId = id;
    S.phase = 'signin';
    resetResult();
    setStep('result', false);
  }

  /** 다른 사진으로 다시 만들기 — 처음부터 (고른 가구 · 설정은 남긴다) */
  function restart() {
    S.photo = null;
    S.genId = null;
    S.phase = 'idle';
    resetResult();
    dropDraftPhoto();
    clearConsult(); // 다시 만들기 — 지난 상담은 비운다 (정리본은 마이페이지에 남는다)
    storeChoices();
    try {
      history.replaceState({ mk: 'photo' }, '', location.pathname);
    } catch {
      /* noop */
    }
    setStep('photo', false);
  }

  /** 받을 주소 — 오래 열어 둔 화면이면 서명이 낡았을 수 있어 받기 직전에 다시 확인한다 (js/storage-urls.js) */
  async function freshSrc(r) {
    if (!(window.DadamStorageUrls && S.sb)) return r.src;
    try {
      return (await window.DadamStorageUrls.signUrl(S.sb, r.src)) || r.src;
    } catch {
      return r.src;
    }
  }

  function saveBlob(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 10000);
  }

  /**
   * 다운로드 = 이 결과의 연출컷 모두 (기본안 + 추천안, 2026-12-08 대표님 「가운데 하나만 받아진다 → 모두」).
   * 이름: 기본안 segan-<품목>, 추천안 -2 · -3 …  폰(공유로 파일 보내기가 되는 기기)은 공유 창 한 번으로 모두 —
   * 사진 앱에 한꺼번에 저장된다. 그 밖에는 차례로 받는다. 못 받은 장은 새 창으로 연다.
   */
  async function download() {
    var list = [];
    S.results.forEach(function (r, i) {
      if (r && r.src) list.push({ r: r, i: i });
    });
    if (!list.length) return;
    var kind = (S.gen && S.gen.category) || S.choices.kind;
    var got = [];
    for (var k = 0; k < list.length; k++) {
      var it = list[k];
      var src = await freshSrc(it.r);
      try {
        var blob = await (await fetch(src)).blob();
        got.push({
          blob: blob,
          name:
            'segan-' +
            kind +
            (it.i ? '-' + (it.i + 1) : '') +
            (blob.type === 'image/png' ? '.png' : '.jpg'),
        });
      } catch {
        window.open(src, '_blank');
      }
    }
    if (!got.length) return;
    var nav = window.navigator;
    var touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    if (got.length > 1 && touch && nav.canShare && typeof File === 'function') {
      var files = got.map(function (g) {
        return new File([g.blob], g.name, { type: g.blob.type || 'image/jpeg' });
      });
      try {
        if (nav.canShare({ files: files })) {
          await nav.share({ files: files });
          return;
        }
      } catch (e) {
        if (e && e.name === 'AbortError') return; // 고객이 공유 창을 닫았다
      }
    }
    got.forEach(function (g, i) {
      // 한꺼번에 누르면 브라우저가 둘째부터 막는 일이 있어 조금씩 띄운다
      setTimeout(function () {
        saveBlob(g.blob, g.name);
      }, i * 400);
    });
  }

  // ── 데이터 (Supabase) ───────────────────────────────────
  function client() {
    try {
      if (window.DADAM_CONFIG && window.supabase) {
        return window.supabase.createClient(
          window.DADAM_CONFIG.supabase.url,
          window.DADAM_CONFIG.supabase.anonKey
        );
      }
    } catch {
      /* 없으면 로그인 안 된 것으로 */
    }
    return null;
  }

  /**
   * 지금 쓰는 크레딧 통장 — RPC my_credit_wallet (협력업체 구성원이면 업체 통장, 아니면 내 통장).
   * { scope: 'company' | 'personal', company_id, plan, balance, monthly, period_end, usable } | null.
   * 기간이 끝났으면 DB 가 월 지급량을 돌려준다 — 화면은 다시 계산하지 않는다
   */
  async function loadWallet(sb) {
    var r = await sb.rpc('my_credit_wallet');
    if (r && r.error) throw r.error;
    var rows = r ? r.data : null;
    var w = Array.isArray(rows) ? rows[0] : rows;
    return w && typeof w === 'object' ? w : null;
  }

  /** 남은 크레딧 — 지금 쓰는 통장의 잔액 (못 읽으면 null) */
  async function loadBalance(sb) {
    var w = await loadWallet(sb);
    return w && w.balance != null ? Number(w.balance) : null;
  }

  /** 402 — 업체 구독이 멈춘 업체(company_inactive)면 서버 문구, 그 밖은 크레딧 부족 */
  async function paymentRequiredError(res) {
    var body = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    if (body && body.code === 'company_inactive')
      return new Error(
        body.error || '팩토리 구독이 멈춰 있어 연출컷을 만들 수 없습니다. 결제를 확인해 주세요.'
      );
    return new Error('크레딧이 부족합니다. 구독 화면에서 크레딧을 충전하거나 구독을 올리면 더 만들 수 있습니다.');
  }

  async function loadAccount() {
    var sb = S.sb;
    if (!sb) {
      S.route = 'consult';
      renderSteps();
      return;
    }
    try {
      var r = await sb.auth.getSession();
      S.session = (r && r.data && r.data.session) || null;
    } catch {
      S.session = null;
    }
    try {
      // 생성 1회 단가 — 화면에 숫자를 적어 두지 않고 표에서 읽는다 (ai-design.html 과 같다)
      var cc = await sb
        .from('credit_costs')
        .select('credits')
        .eq('action', 'generate')
        .maybeSingle();
      if (cc && cc.data) S.cost = cc.data.credits;
    } catch {
      /* 단가를 못 읽으면 줄을 감춘다 */
    }
    // 지갑 한 번 — 남은 크레딧과 연출컷 뒤의 길(상담 신청 | 프로젝트로 잇기). 못 읽으면 상담 신청
    var route = 'consult';
    if (S.session) {
      try {
        var w = await loadWallet(sb);
        S.balance = w && w.balance != null ? Number(w.balance) : null;
        route = routeOf(w);
      } catch {
        S.balance = null;
      }
    }
    S.route = route;
    renderSteps();
    if ($('mkQuote')) renderQuote();
    renderBar();
    renderChat(); // 상담 단추 · 로그인 안내는 로그인 여부를 따른다
  }

  // 냉장고 모델 (ai-design.html loadFridgeModels 와 같은 조회) — 못 받으면 「기본 모델」만
  var fridgeLoading = null;
  function loadFridgeModels() {
    if (S.fridgeRows) return fillFridgeModels();
    if (fridgeLoading || !S.sb) return fillFridgeModels();
    fridgeLoading = Promise.resolve(
      S.sb
        .from('appliance_models')
        .select('brand,model_name,model_code,subtype,width_mm,height_mm,depth_mm,image_path')
        .in('brand', ['삼성', 'LG'])
        .in('subtype', ['french_4door', 'kimchi_stand'])
        .eq('discontinued', false)
        .eq('verified', true)
        .order('width_mm')
    )
      .then(function (res) {
        if (res.error) throw res.error;
        S.fridgeRows = res.data || [];
        fillFridgeModels();
      })
      .catch(function () {
        fridgeLoading = null;
      });
    fillFridgeModels();
  }

  function fillFridgeModels() {
    var brand = S.choices.fBrand === 'lg' ? 'LG' : '삼성';
    [
      ['mkFModel', 'french_4door', 'fModel'],
      ['mkFKimchi', 'kimchi_stand', 'fKimchi'],
    ].forEach(function (t) {
      var sel = $(t[0]);
      var rows = (S.fridgeRows || []).filter(function (m) {
        return m.brand === brand && m.subtype === t[1];
      });
      sel.innerHTML =
        '<option value="">기본 모델</option>' +
        rows
          .map(function (m) {
            return (
              '<option value="' +
              esc(m.model_code) +
              '">' +
              esc(m.model_name + ' · ' + m.width_mm + '×' + m.height_mm + '×' + m.depth_mm) +
              '</option>'
            );
          })
          .join('');
      var keep = S.choices[t[2]];
      sel.value = rows.some(function (m) {
        return m.model_code === keep;
      })
        ? keep
        : '';
    });
  }

  // ── 연결 ────────────────────────────────────────────────
  function bindDrop(el) {
    ['dragenter', 'dragover'].forEach(function (t) {
      el.addEventListener(t, function (e) {
        e.preventDefault();
        el.classList.add('mk-drop--over');
      });
    });
    ['dragleave', 'drop'].forEach(function (t) {
      el.addEventListener(t, function (e) {
        e.preventDefault();
        el.classList.remove('mk-drop--over');
      });
    });
    el.addEventListener('drop', function (e) {
      var fs = e.dataTransfer && e.dataTransfer.files;
      if (fs && fs.length) setPhoto(fs[0], false);
    });
  }

  function bind() {
    $('mkCamera').onclick = function () {
      $('mkCameraInput').click();
    };
    $('mkAlbum').onclick = function () {
      $('mkAlbumInput').click();
    };
    $('mkCameraInput').onchange = function (e) {
      if (e.target.files && e.target.files[0]) setPhoto(e.target.files[0], true);
    };
    $('mkAlbumInput').onchange = function (e) {
      if (e.target.files && e.target.files[0]) setPhoto(e.target.files[0], false);
    };
    $('mkClear').onclick = clearPhoto;
    bindDrop($('mkDrop'));
    // 전체 보기 · 채워 보기 — 보기만 바꾼다
    $('mkFit').onclick = function (e) {
      var b = e.target.closest('[data-fit]');
      if (!b) return;
      S.fit = b.getAttribute('data-fit') === 'cover' ? 'cover' : 'contain';
      renderPhoto();
    };

    $('mkNext').onclick = function () {
      if (!S.photo) return;
      if (S.step === 'photo') setStep('kind', true);
      else if (S.step === 'kind') setStep('refs', true);
    };
    $('mkRun').onclick = run;

    // ③ 참고 사진
    $('mkRefs').onclick = function (e) {
      var b = e.target.closest('[data-unref]');
      if (b) removeRef(b.getAttribute('data-unref'));
    };

    // 결과의 「프로젝트로 잇기」 (업체 계정 — 상담 신청 자리)
    $('mkAttach').onclick = openAttach;

    // 진행 단계 줄 — 누를 수 있는 칸만 (renderSteps). 6 상담 신청은 consult.html 로, 업체 계정은 「프로젝트로 잇기」 시트
    document.querySelectorAll('[data-goto]').forEach(function (b) {
      b.onclick = function () {
        if (b.disabled) return;
        var to = b.getAttribute('data-goto');
        if (to === 'consult') {
          if (!(S.genId && S.phase === 'done')) return;
          if (S.route === 'project') openAttach();
          else if (S.route === 'consult') api.go(consultHref());
          return;
        }
        if (to !== S.step) setStep(to, true);
      };
    });

    var pick = function (id, attr, key) {
      $(id).onclick = function (e) {
        var b = e.target.closest('[' + attr + ']');
        if (b) setChoice(key, b.getAttribute(attr));
      };
    };
    pick('mkKinds', 'data-kind', 'kind');
    pick('mkFBrands', 'data-fbrand', 'fBrand');
    pick('mkFPos', 'data-fpos', 'fPos');

    // ② 요청 · AI 상담
    $('mkPrompt').oninput = function (e) {
      S.choices.prompt = String(e.target.value || '').slice(0, REQUEST_MAX);
      saveDraft();
    };
    $('mkBrief').oninput = function (e) {
      S.choices.brief = String(e.target.value || '').slice(0, REQUEST_MAX);
      // 고객이 고쳤다 — 정리가 고른 색 · 스타일은 버린다 (고친 글이 앞선다)
      S.choices.briefDoor = '';
      S.choices.briefStyle = '';
      saveDraft();
    };
    $('mkChatSend').onclick = function () {
      api.chatting = sendChat($('mkChatInput').value);
    };
    $('mkChatInput').onkeydown = function (e) {
      if (e.key !== 'Enter' || e.isComposing) return; // 한글 조합 중 Enter 는 글자 확정
      e.preventDefault();
      api.chatting = sendChat($('mkChatInput').value);
    };
    $('mkBriefMake').onclick = function () {
      api.chatting = makeBrief();
    };
    $('mkChatReset').onclick = function () {
      if (S.chatBusy) return;
      clearConsult();
      saveDraft();
      renderChat();
      $('mkChatInput').focus();
    };
    $('mkChatLogin').onclick = function (e) {
      // 로그인 전: 고른 값 · 사진을 이 기기에만 담고 로그인하러 간다 (생성 버튼과 같은 길)
      e.preventDefault();
      saveDraft();
      api.go(loginHref());
    };
    [
      ['mkFModel', 'fModel'],
      ['mkFKimchi', 'fKimchi'],
    ].forEach(function (t) {
      $(t[0]).onchange = function (e) {
        S.choices[t[1]] = e.target.value;
        saveDraft();
      };
    });

    // ③ 결과
    $('mkShots').onclick = function (e) {
      var b = e.target.closest('[data-shot]');
      if (!b) return;
      S.sel = Number(b.getAttribute('data-shot')) || 0;
      renderResult();
    };
    $('mkDownload').onclick = download;
    $('mkAgain').onclick = restart;
    $('mkRetry').onclick = function () {
      setStep(S.photo ? 'refs' : 'photo', true);
    };
    // 결과 관리
    $('mkShareStop').onclick = stopShare;
    $('mkUnpost').onclick = askUnpost;

    window.addEventListener('popstate', function (e) {
      // 시트 · 옆 패널이 넣은 기록 칸 (shell.js SeganShell.sheet) — 주소가 그대로라 단계를 바꾸지 않는다
      if (sheetEntry(e)) return;
      var to = (location.hash || '').slice(1);
      setStep(STEPS.indexOf(to) >= 0 ? to : 'photo', false);
    });
  }

  /**
   * ?ref=<시공사례 id> · ?refs=a,b — 시공사례 화면의 「이 스타일로 연출컷」. 읽고 주소에서 뗀다
   * (새로 고쳐도 다시 담지 않게 — 고른 것은 이 기기에 담는다). 자체 시공 사진은 파일 이름(kitchen-n1-1)
   */
  function takeLinkRefs() {
    var q = new URLSearchParams(location.search);
    var raw = [];
    ['ref', 'refs'].forEach(function (k) {
      q.getAll(k).forEach(function (v) {
        String(v || '')
          .split(',')
          .forEach(function (t) {
            t = t.trim();
            if (t && raw.indexOf(t) < 0) raw.push(t);
          });
      });
      q.delete(k);
    });
    if (!raw.length) return [];
    try {
      var rest = q.toString();
      history.replaceState(
        history.state,
        '',
        location.pathname + (rest ? '?' + rest : '') + location.hash
      );
    } catch {
      /* noop */
    }
    return raw.slice(0, MAX_REFS * 2);
  }

  /** 주소로 받은 시공사례를 고른 차례대로 담는다 — AI 연출컷 · 없는 글은 건너뛴다. 담은 장수 */
  async function addLinkRefs(tokens) {
    var ids = tokens.filter(function (t) {
      return UUID_RE.test(t);
    });
    var rows = {};
    if (ids.length && S.sb) {
      try {
        var res = await S.sb
          .from('collection_posts')
          .select('id, image_url, region, category, source')
          .in('id', ids);
        ((res && !res.error && res.data) || []).forEach(function (r) {
          if (r && r.source !== 'ai_render' && safeSrc(r.image_url))
            rows[String(r.id).toLowerCase()] = r;
        });
      } catch {
        /* 못 읽으면 담지 않는다 */
      }
    }
    var added = 0;
    tokens.forEach(function (t) {
      if (S.refs.length >= MAX_REFS) return;
      var ref = null;
      if (UUID_RE.test(t)) {
        var r = rows[t.toLowerCase()];
        if (r) ref = { id: 'c:' + r.id, src: r.image_url, label: caseLabel(r.region) };
      } else {
        var stem = t.replace(/^s:/, '');
        if (STATIC_STEM_RE.test(stem)) {
          CASE_STATIC.forEach(function (row) {
            var c = staticCase(row);
            if (c.id === 's:' + stem) ref = { id: c.id, src: c.src, label: c.label };
          });
        }
      }
      if (ref && refIndex(ref.id) < 0) {
        S.refs.push(ref);
        added++;
      }
    });
    return added;
  }

  async function init() {
    if (!$('mkDrop')) return;
    var d = readDraft();
    if (d) {
      S.choices = d.choices;
      S.photo = d.photo;
      S.refs = d.refs;
      S.step = d.photo && d.step !== 'photo' ? d.step : 'photo';
    }
    var linked = takeLinkRefs();
    bind();
    S.sb = client();
    setStep(S.step, false);
    if (linked.length && (await addLinkRefs(linked))) {
      saveDraft();
      render();
    }
    await loadAccount();
    // 가입 유입 — 로그인했으면 내 회원 줄에 한 번 (segan/source.js, 기다리지 않는다)
    if (S.session && window.SeganSource) window.SeganSource.claim(S.sb, S.session);
    // 저장된 결과 (?g=<id>) — 생성 직후 새로 고쳤거나, 내 연출컷 목록 · 상담 신청에서 돌아왔을 때. 읽기만 한다
    var g = new URLSearchParams(location.search).get('g');
    if (g && UUID_RE.test(g)) {
      if (S.session) api.opening = openGeneration(g);
      else showSignin(g);
    }
    // 로그인하러 갔다 돌아왔다 — 누른 「연출컷 생성」을 이어 간다 (표지는 먼저 지운다 · 한 번만)
    if (takeResume() && S.session && S.photo && !g && S.phase !== 'loading')
      api.resuming = api.start();
    window.dispatchEvent(new CustomEvent('segan:make-ready'));
  }

  var api = {
    KINDS: KINDS,
    STYLES: STYLES,
    DOORS: DOORS,
    FRIDGE_BRANDS: FRIDGE_BRANDS,
    FRIDGE_POS: FRIDGE_POS,
    DRAFT_KEY: DRAFT_KEY,
    RESUME_KEY: RESUME_KEY,
    RESUME_MS: RESUME_MS,
    STEPS: STEPS,
    MARKS: MARKS,
    MAX_REFS: MAX_REFS,
    REF_EDGE: REF_EDGE,
    CASE_KINDS: CASE_KINDS,
    CASE_STATIC: CASE_STATIC,
    REFUND_NOTE: REFUND_NOTE,
    state: S,
    readImage: readImage,
    exifFocal35: exifFocal35,
    /** 크레딧 통장 · 남은 크레딧 — my_credit_wallet (내 정보 탭도 쓴다) */
    loadWallet: loadWallet,
    loadBalance: loadBalance,
    paymentRequiredError: paymentRequiredError,
    quoteParts: quoteParts,
    quoteRange: quoteRange,
    routeOf: routeOf,
    loginHref: loginHref,
    /** 페이지 이동 — 시험이 바꿔 끼운다 */
    go: function (url) {
      location.assign(url);
    },
    start: start,
    buildBody: buildBody,
    setPhoto: setPhoto,
    /** ③ 참고 사진 — 사진 하나 받기(시험이 바꿔 끼운다) · 긴 변 줄이기 */
    readRef: readRef,
    fitEdge: fitEdge,
    /** ② AI 상담 — 방 사진 줄이기(시험이 바꿔 끼운다) · 지금 보내는 중인 상담 (시험이 기다린다) */
    shrinkPhoto: shrinkPhoto,
    CHAT_EDGE: CHAT_EDGE,
    CHAT_TURNS: CHAT_TURNS,
    chatting: null,
    picking: null, // 고르기 칸의 목록 읽기 (시험이 기다린다)
    ready: null,
    /** 공간 맵(segan/house-map.js)이 쓰는 것 — 그린 뒤 부르기 · 공간을 바꿀 때 결과 열기 · 비우기 · 단계 */
    onPaint: null,
    render: render,
    setStep: setStep,
    saveDraft: saveDraft,
    resetResult: resetResult,
    openGeneration: openGeneration,
    run: run,
  };
  window.SeganMake = api;

  api.ready = new Promise(function (resolve) {
    var go = function () {
      init().then(resolve, resolve);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go);
    else go();
  });
})();
