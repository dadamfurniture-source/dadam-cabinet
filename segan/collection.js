/* ============================================================
   segan/collection.js — 「시공사례」 탭 (segan/collection.html)

   사진을 인스타그램처럼 정사각 칸으로 늘어놓는다 — 폰 3칸 · PC(1024px~) 4칸, 칸 사이 2~3px (segan/shell.css .cl-grid).
   누구나(로그인 없이) 본다:
     collection_posts 최신순(created_at DESC), 24줄씩 키셋 (idx_collection_posts_created) — 공개 칸만 읽는다.
       직접 올린 사진(source 'upload')과 본사가 고른 연출컷(hq_picked_at 있음, DB 0075)만 읽는다 —
       2026-11-20 대표님 「연출컷은 본사에서 정하고 올릴 수 있도록」. 연출컷 자동 게시는 끔(COLLECTION_AUTO_POST "off"),
       본사는 마이페이지 › 플랫폼 › 시공사례 고르기(segan/hq-collection.js)에서 올리고 내린다
       id · image_url · place_label · door_color · company_id · like_count · source · created_at (DB 0049)
     업체 이름은 RPC collection_post_companies (업체가 있는 게시물만, 쪽마다 한 번)
     로그인했으면 이 쪽에서 내가 좋아한 것 — collection_likes post_id (본인 줄만 읽힌다)
     AI 연출 사진 46장(app/portfolio/luxe-manifest.json)은 DB 0076(36장) · 0105(10장)가 게시물 행으로 넣었다 (2026-11-21 대표님 「하트 달아주고」)
       — 다른 게시물처럼 읽히고 ♡ 가 달린다. DB 사례를 다 받은 뒤, 그 행으로 오지 않은 사진만 STATIC 에서 붙인다
       (DB 를 못 읽을 때 · 0076 적용 전 · 누가 내린 사진 — 그 칸에는 ♡ 가 없다. 같은 사진이 두 번 나오지 않는다)
   처음 24장 · 24장씩 더 — 아래까지 내리면 저절로(IntersectionObserver), 없으면 「더 보기」 단추.
   사진 아래 색상 영역에 색상을 하나씩과 ♡(좋아요 — DB 게시물만). 사진을 누르면 사진 보기
   (색상 · 업체 정보 · 좋아요 · 이 스타일로 연출컷), 그 안의 사진을 누르면 사진만 전체 화면
   — segan/collection-view.js (SeganPostView) (2026-11-21 대표님)
   (예전에 자동으로 올라간 연출컷 행은 DB 에 남아 있지만 본사가 고르기 전에는 안 보인다. 연출컷도 사진 위 표시 없이, 업체 칸 「AI 연출」)
   다운로드 단추 · 링크는 두지 않는다. 관리자 「내리기」는 사이트에만 있다.
   사진 보기의 「공유」는 사진 한 장 주소 /segan/p/<id> (DB 게시물만 — 메신저 미리보기는 functions/segan/p/[id].js).
   그 주소로 들어오면 여기 ?p=<id> 로 넘어와 그 사진 보기를 바로 연다 (목록에 없으면 한 건 읽는다 · ?p= 는 열 때 지운다).
   자재 칸은 여기서 뺐다 — 자재 글은 매거진으로 옮긴다 (/material 은 /segan/blog 로 넘긴다, _redirects).
   ============================================================ */
/* global window, document, IntersectionObserver, URL, URLSearchParams */
(function () {
  'use strict';

  var PAGE = 24; // 서버에서 한 번에 · 처음 노출 · 더 보기마다 (3칸 · 4칸 모두 줄이 꽉 찬다)
  var COLS = 'id,image_url,place_label,door_color,company_id,like_count,source,created_at';
  var SELF = 'collection'; // 로그인 뒤 돌아올 곳 (segan/shell.js loginHref)

  // AI 연출 사진 46장 (app/portfolio/luxe-manifest.json, segan/ 에서 보므로 ../) — 장소 대신 품목, 색상 = 예림 도어 자재 이름.
  // 맨 앞 10장 = 2026-12-09 mix-22 ~ mix-31 (주방 말고 다른 품목 · 36장에 안 쓴 색), 그 뒤 36장 =
  // 밝은 luxe 15장과 다양한 색 · 디자인 · 품목 mix 21장을 고르게 섞은 차례 (2026-11-20).
  // 실제 시공 사진이 아니므로 지역 · 업체를 붙이지 않는다 (사진 보기의 업체 줄은 「AI 연출」)
  // 같은 46장이 DB 게시물로도 들어 있다 (database/migrations/0105 앞 10장 · 0076 뒤 36장 — 차례 · 품목 · 색상이 이 목록과 같다, 시험이 견준다).
  // 여기 것은 DB 로 오지 않았을 때만 그린다 (syncPosts)
  var STATIC = [
    {
      image_url: '../app/portfolio/mix-32.jpg',
      place: 'ㄱ자 주방',
      color: '웨이비 그레이 · 네이처 오크',
    },
    {
      image_url: '../app/portfolio/mix-33.jpg',
      place: '안방 붙박이장',
      color: '글로시 아이보리 · 피넛오크',
    },
    {
      image_url: '../app/portfolio/mix-34.jpg',
      place: '거실 TV장',
      color: '글로시 펄 다크그레이 · 코임브라',
    },
    {
      image_url: '../app/portfolio/mix-35.jpg',
      place: '아일랜드 주방',
      color: 'HW1077 · 매트 펄 블랙',
    },
    {
      image_url: '../app/portfolio/mix-36.jpg',
      place: '드레스룸',
      color: '웨이브 화이트 · 던 오크',
    },
    {
      image_url: '../app/portfolio/mix-37.jpg',
      place: '아트월 수납장',
      color: '콘크리트 화이트 · 소프트월넛',
    },
    {
      image_url: '../app/portfolio/mix-38.jpg',
      place: '11자 주방',
      color: '글로시 브라운 · 세이 메이플',
    },
    {
      image_url: '../app/portfolio/mix-39.jpg',
      place: '오픈 드레스룸',
      color: '팔라디나 · 오크딥',
    },
    {
      image_url: '../app/portfolio/mix-40.jpg',
      place: '홈바장',
      color: '리치 펄 라이트그레이',
    },
    {
      image_url: '../app/portfolio/mix-41.jpg',
      place: 'ㄷ자 주방',
      color: '글로시 코튼블루 · 프렌치오크',
    },
    {
      image_url: '../app/portfolio/mix-42.jpg',
      place: '현관 신발장',
      color: '레더 모카 · 프리스틴오크',
    },
    {
      image_url: '../app/portfolio/mix-43.jpg',
      place: '거실 수납장',
      color: '페일그레이 (항균) · 카타니아 오크',
    },
    {
      image_url: '../app/portfolio/mix-44.jpg',
      place: '일자형 주방',
      color: '매트 코타화이트 · 카카오월넛',
    },
    {
      image_url: '../app/portfolio/mix-45.jpg',
      place: '중문 신발장',
      color: '매트 브라운 · 윈체스터월넛',
    },
    {
      image_url: '../app/portfolio/mix-46.jpg',
      place: '윈도우 벤치 수납장',
      color: '리치 펄 화이트 · 세이오크',
    },
    {
      image_url: '../app/portfolio/mix-47.jpg',
      place: '냉장고장',
      color: '세라믹 문 그레이 · 오크마일드',
    },
    {
      image_url: '../app/portfolio/mix-48.jpg',
      place: '아이방 붙박이장',
      color: '매트 펄 다크그레이 · 밤부',
    },
    {
      image_url: '../app/portfolio/mix-49.jpg',
      place: '거실 벽면 책장',
      color: '아라베스카토 · 슈가엘름',
    },
    {
      image_url: '../app/portfolio/mix-50.jpg',
      place: '홈카페장',
      color: '아크 플랫화이트 · 브릭월넛',
    },
    {
      image_url: '../app/portfolio/mix-51.jpg',
      place: '침실 헤드보드장',
      color: '메탈 쉐도우 그라파이트',
    },
    {
      image_url: '../app/portfolio/mix-52.jpg',
      place: '서재 책장',
      color: '화이트 유광 · 피넛오크',
    },
    {
      image_url: '../app/portfolio/mix-53.jpg',
      place: '다이닝 그릇장',
      color: '아크 미드나잇그레이 · 코임브라',
    },
    {
      image_url: '../app/portfolio/mix-54.jpg',
      place: '복도 붙박이 수납장',
      color: '세라믹 문 퍼시픽 · 그레이쉬 오크',
    },
    {
      image_url: '../app/portfolio/mix-55.jpg',
      place: '공부방 책상장',
      color: 'HW1081 · 매트 펄 블랙',
    },
    {
      image_url: '../app/portfolio/mix-56.jpg',
      place: '팬트리장',
      color: '글로시 캐시미어 · 소프트월넛',
    },
    {
      image_url: '../app/portfolio/mix-57.jpg',
      place: '알파룸 수납장',
      color: '스톤 블랙 · 세이 메이플',
    },
    {
      image_url: '../app/portfolio/mix-58.jpg',
      place: '재택 작업실',
      color: '헤어라인 그레이 · 오크딥',
    },
    {
      image_url: '../app/portfolio/mix-59.jpg',
      place: '아일랜드 식탁 주방',
      color: '매트 라이트그레이 · 몽블랑 체스넛',
    },
    {
      image_url: '../app/portfolio/mix-60.jpg',
      place: '슬라이딩 붙박이장',
      color: '매트 듀이클라우드 · 프렌치오크',
    },
    {
      image_url: '../app/portfolio/mix-61.jpg',
      place: '진열 수납장',
      color: '웨이브 그레이 · 프리스틴오크',
    },
    {
      image_url: '../app/portfolio/mix-62.jpg',
      place: '다용도실 수납장',
      color: '메탈 헤어라인 · 카타니아 오크',
    },
    {
      image_url: '../app/portfolio/mix-63.jpg',
      place: '게스트룸 붙박이장',
      color: '글로시 라이트그레이 · 카카오월넛',
    },
    {
      image_url: '../app/portfolio/mix-64.jpg',
      place: '수납 벤치장',
      color: '글로시 펄 화이트 · 윈체스터월넛',
    },
    {
      image_url: '../app/portfolio/mix-65.jpg',
      place: '미니 주방',
      color: '유로 화이트 · 세이오크',
    },
    {
      image_url: '../app/portfolio/mix-66.jpg',
      place: '파우더룸 화장대',
      color: '아크 런던그레이 · 오크마일드',
    },
    {
      image_url: '../app/portfolio/mix-67.jpg',
      place: '계단 수납 벽장',
      color: '사피아노 블루 · 밤부',
    },
    {
      image_url: '../app/portfolio/mix-68.jpg',
      place: 'ㄱ자 주방',
      color: '페일화이트 · 슈가엘름',
    },
    {
      image_url: '../app/portfolio/mix-69.jpg',
      place: '안방 붙박이장',
      color: '글로시 샌드그레이 · 브릭월넛',
    },
    {
      image_url: '../app/portfolio/mix-70.jpg',
      place: '세탁 수납장',
      color: '에크루 · 네이처 오크',
    },
    {
      image_url: '../app/portfolio/mix-71.jpg',
      place: '아일랜드 주방',
      color: '오크딥 · 크림화이트',
    },
    {
      image_url: '../app/portfolio/mix-72.jpg',
      place: '드레스룸',
      color: '소프트 화이트 · 코임브라',
    },
    {
      image_url: '../app/portfolio/mix-73.jpg',
      place: '거실 TV장',
      color: '쁘레 회벽화이트 · 그레이쉬 오크',
    },
    {
      image_url: '../app/portfolio/mix-74.jpg',
      place: '11자 주방',
      color: '글로시 그레이 · 던 오크',
    },
    {
      image_url: '../app/portfolio/mix-75.jpg',
      place: '오픈 드레스룸',
      color: '매트 스노우베이지 · 소프트월넛',
    },
    {
      image_url: '../app/portfolio/mix-76.jpg',
      place: '아트월 수납장',
      color: '매트 펄 화이트 · 세이 메이플',
    },
    {
      image_url: '../app/portfolio/mix-77.jpg',
      place: 'ㄷ자 주방',
      color: '쁘레 회벽웜그레이 · 오크딥',
    },
    {
      image_url: '../app/portfolio/mix-78.jpg',
      place: '현관 신발장',
      color: '매트 포그그레이 · 몽블랑 체스넛',
    },
    {
      image_url: '../app/portfolio/mix-79.jpg',
      place: '홈바장',
      color: '메탈 쉐도우 코퍼브라운 · 프렌치오크',
    },
    {
      image_url: '../app/portfolio/mix-80.jpg',
      place: '일자형 주방',
      color: '매트 펄 블랙 · 프리스틴오크',
    },
    {
      image_url: '../app/portfolio/mix-81.jpg',
      place: '중문 신발장',
      color: '스톤 그레이 · 카타니아 오크',
    },
    {
      image_url: '../app/portfolio/mix-82.jpg',
      place: '거실 수납장',
      color: '헤어라인 화이트 · 카카오월넛',
    },
    {
      image_url: '../app/portfolio/mix-83.jpg',
      place: '냉장고장',
      color: '글로시 펄 블랙 · 윈체스터월넛',
    },
    {
      image_url: '../app/portfolio/mix-84.jpg',
      place: '아이방 붙박이장',
      color: '부클레 · 세이오크',
    },
    {
      image_url: '../app/portfolio/mix-85.jpg',
      place: '윈도우 벤치 수납장',
      color: '라이트 그레이 · 오크마일드',
    },
    {
      image_url: '../app/portfolio/mix-86.jpg',
      place: '홈카페장',
      color: '스톤 화이트 · 밤부',
    },
    {
      image_url: '../app/portfolio/mix-87.jpg',
      place: '침실 헤드보드장',
      color: '메탈 바이브레이션 브라운 · 슈가엘름',
    },
    {
      image_url: '../app/portfolio/mix-88.jpg',
      place: '거실 벽면 책장',
      color: '크림화이트 · 브릭월넛',
    },
    {
      image_url: '../app/portfolio/mix-89.jpg',
      place: '다이닝 그릇장',
      color: '글로시 밀크화이트 · 네이처 오크',
    },
    {
      image_url: '../app/portfolio/mix-90.jpg',
      place: '복도 붙박이 수납장',
      color: '퓨어화이트 (항균) · 피넛오크',
    },
    {
      image_url: '../app/portfolio/mix-91.jpg',
      place: '서재 책장',
      color: '매트 딥블루 · 코임브라',
    },
    {
      image_url: '../app/portfolio/mix-92.jpg',
      place: '팬트리장',
      color: '퓨어브리즈 · 그레이쉬 오크',
    },
    {
      image_url: '../app/portfolio/mix-93.jpg',
      place: '알파룸 수납장',
      color: '글로시 딥블루 · 던 오크',
    },
    {
      image_url: '../app/portfolio/mix-94.jpg',
      place: '공부방 책상장',
      color: '웨이비 그레이 · 네이처 오크',
    },
    {
      image_url: '../app/portfolio/mix-95.jpg',
      place: '아일랜드 식탁 주방',
      color: '글로시 아이보리 · 피넛오크',
    },
    {
      image_url: '../app/portfolio/mix-96.jpg',
      place: '슬라이딩 붙박이장',
      color: '글로시 펄 다크그레이 · 코임브라',
    },
    {
      image_url: '../app/portfolio/mix-97.jpg',
      place: '재택 작업실',
      color: 'HW1077 · 매트 펄 화이트',
    },
    {
      image_url: '../app/portfolio/mix-98.jpg',
      place: '다용도실 수납장',
      color: '웨이브 화이트 · 던 오크',
    },
    {
      image_url: '../app/portfolio/mix-99.jpg',
      place: '게스트룸 붙박이장',
      color: '콘크리트 화이트 · 소프트월넛',
    },
    {
      image_url: '../app/portfolio/mix-100.jpg',
      place: '진열 수납장',
      color: '글로시 브라운 · 세이 메이플',
    },
    {
      image_url: '../app/portfolio/mix-101.jpg',
      place: '미니 주방',
      color: '팔라디나 · 오크딥',
    },
    {
      image_url: '../app/portfolio/mix-102.jpg',
      place: '파우더룸 화장대',
      color: '리치 펄 라이트그레이',
    },
    {
      image_url: '../app/portfolio/mix-103.jpg',
      place: '수납 벤치장',
      color: '글로시 코튼블루 · 프렌치오크',
    },
    {
      image_url: '../app/portfolio/mix-104.jpg',
      place: 'ㄱ자 주방',
      color: '레더 모카 · 프리스틴오크',
    },
    {
      image_url: '../app/portfolio/mix-105.jpg',
      place: '안방 붙박이장',
      color: '페일그레이 (항균) · 카타니아 오크',
    },
    {
      image_url: '../app/portfolio/mix-106.jpg',
      place: '계단 수납 벽장',
      color: '매트 코타화이트 · 카카오월넛',
    },
    {
      image_url: '../app/portfolio/mix-107.jpg',
      place: '아일랜드 주방',
      color: '매트 브라운 · 윈체스터월넛',
    },
    {
      image_url: '../app/portfolio/mix-108.jpg',
      place: '드레스룸',
      color: '리치 펄 화이트 · 세이오크',
    },
    {
      image_url: '../app/portfolio/mix-109.jpg',
      place: '세탁 수납장',
      color: '세라믹 문 그레이 · 오크마일드',
    },
    {
      image_url: '../app/portfolio/mix-110.jpg',
      place: '11자 주방',
      color: '매트 펄 다크그레이 · 밤부',
    },
    {
      image_url: '../app/portfolio/mix-111.jpg',
      place: '오픈 드레스룸',
      color: '아라베스카토 · 슈가엘름',
    },
    {
      image_url: '../app/portfolio/mix-112.jpg',
      place: '거실 TV장',
      color: '아크 플랫화이트 · 브릭월넛',
    },
    {
      image_url: '../app/portfolio/mix-113.jpg',
      place: 'ㄷ자 주방',
      color: '메탈 쉐도우 그라파이트',
    },
    {
      image_url: '../app/portfolio/mix-114.jpg',
      place: '현관 신발장',
      color: '화이트 유광 · 피넛오크',
    },
    {
      image_url: '../app/portfolio/mix-115.jpg',
      place: '아트월 수납장',
      color: '아크 미드나잇그레이 · 코임브라',
    },
    {
      image_url: '../app/portfolio/mix-116.jpg',
      place: '일자형 주방',
      color: '세라믹 문 퍼시픽 · 그레이쉬 오크',
    },
    {
      image_url: '../app/portfolio/mix-117.jpg',
      place: '중문 신발장',
      color: 'HW1081 · 매트 펄 화이트',
    },
    {
      image_url: '../app/portfolio/mix-118.jpg',
      place: '홈바장',
      color: '글로시 캐시미어 · 소프트월넛',
    },
    {
      image_url: '../app/portfolio/mix-119.jpg',
      place: '냉장고장',
      color: '스톤 블랙 · 세이 메이플',
    },
    {
      image_url: '../app/portfolio/mix-120.jpg',
      place: '아이방 붙박이장',
      color: '헤어라인 그레이 · 오크딥',
    },
    {
      image_url: '../app/portfolio/mix-121.jpg',
      place: '거실 수납장',
      color: '매트 라이트그레이 · 몽블랑 체스넛',
    },
    {
      image_url: '../app/portfolio/mix-122.jpg',
      place: '홈카페장',
      color: '매트 듀이클라우드 · 프렌치오크',
    },
    {
      image_url: '../app/portfolio/mix-123.jpg',
      place: '침실 헤드보드장',
      color: '웨이브 그레이 · 프리스틴오크',
    },
    {
      image_url: '../app/portfolio/mix-124.jpg',
      place: '윈도우 벤치 수납장',
      color: '메탈 헤어라인 · 카타니아 오크',
    },
    {
      image_url: '../app/portfolio/mix-125.jpg',
      place: '다이닝 그릇장',
      color: '글로시 라이트그레이 · 카카오월넛',
    },
    {
      image_url: '../app/portfolio/mix-126.jpg',
      place: '복도 붙박이 수납장',
      color: '글로시 펄 화이트 · 윈체스터월넛',
    },
    {
      image_url: '../app/portfolio/mix-127.jpg',
      place: '거실 벽면 책장',
      color: '유로 화이트 · 세이오크',
    },
    {
      image_url: '../app/portfolio/mix-128.jpg',
      place: '팬트리장',
      color: '아크 런던그레이 · 오크마일드',
    },
    {
      image_url: '../app/portfolio/mix-129.jpg',
      place: '알파룸 수납장',
      color: '사피아노 블루 · 밤부',
    },
    {
      image_url: '../app/portfolio/mix-130.jpg',
      place: '서재 책장',
      color: '페일화이트 · 슈가엘름',
    },
    {
      image_url: '../app/portfolio/mix-131.jpg',
      place: '아일랜드 식탁 주방',
      color: '글로시 샌드그레이 · 브릭월넛',
    },
    {
      image_url: '../app/portfolio/mix-132.jpg',
      place: '슬라이딩 붙박이장',
      color: '에크루 · 네이처 오크',
    },
    {
      image_url: '../app/portfolio/mix-133.jpg',
      place: '공부방 책상장',
      color: '오크딥 · 매트 스노우베이지',
    },
    {
      image_url: '../app/portfolio/mix-134.jpg',
      place: '다용도실 수납장',
      color: '소프트 화이트 · 코임브라',
    },
    {
      image_url: '../app/portfolio/mix-135.jpg',
      place: '게스트룸 붙박이장',
      color: '쁘레 회벽화이트 · 그레이쉬 오크',
    },
    {
      image_url: '../app/portfolio/mix-136.jpg',
      place: '재택 작업실',
      color: '글로시 그레이 · 던 오크',
    },
    {
      image_url: '../app/portfolio/mix-137.jpg',
      place: '미니 주방',
      color: '매트 스노우베이지 · 소프트월넛',
    },
    {
      image_url: '../app/portfolio/mix-138.jpg',
      place: '파우더룸 화장대',
      color: '매트 펄 화이트 · 세이 메이플',
    },
    {
      image_url: '../app/portfolio/mix-139.jpg',
      place: '진열 수납장',
      color: '쁘레 회벽웜그레이 · 오크딥',
    },
    {
      image_url: '../app/portfolio/mix-140.jpg',
      place: 'ㄱ자 주방',
      color: '매트 포그그레이 · 몽블랑 체스넛',
    },
    {
      image_url: '../app/portfolio/mix-141.jpg',
      place: '안방 붙박이장',
      color: '메탈 쉐도우 코퍼브라운 · 프렌치오크',
    },
    {
      image_url: '../app/portfolio/mix-142.jpg',
      place: '수납 벤치장',
      color: '매트 펄 블랙 · 프리스틴오크',
    },
    {
      image_url: '../app/portfolio/mix-143.jpg',
      place: '아일랜드 주방',
      color: '스톤 그레이 · 카타니아 오크',
    },
    {
      image_url: '../app/portfolio/mix-144.jpg',
      place: '드레스룸',
      color: '헤어라인 화이트 · 카카오월넛',
    },
    {
      image_url: '../app/portfolio/mix-145.jpg',
      place: '계단 수납 벽장',
      color: '글로시 펄 블랙 · 윈체스터월넛',
    },
    {
      image_url: '../app/portfolio/mix-146.jpg',
      place: '11자 주방',
      color: '부클레 · 세이오크',
    },
    {
      image_url: '../app/portfolio/mix-147.jpg',
      place: '오픈 드레스룸',
      color: '라이트 그레이 · 오크마일드',
    },
    {
      image_url: '../app/portfolio/mix-148.jpg',
      place: '세탁 수납장',
      color: '스톤 화이트 · 밤부',
    },
    {
      image_url: '../app/portfolio/mix-149.jpg',
      place: 'ㄷ자 주방',
      color: '메탈 바이브레이션 브라운 · 슈가엘름',
    },
    {
      image_url: '../app/portfolio/mix-150.jpg',
      place: '현관 신발장',
      color: '크림화이트 · 브릭월넛',
    },
    {
      image_url: '../app/portfolio/mix-151.jpg',
      place: '거실 TV장',
      color: '글로시 밀크화이트 · 네이처 오크',
    },
    {
      image_url: '../app/portfolio/mix-152.jpg',
      place: '일자형 주방',
      color: '퓨어화이트 (항균) · 피넛오크',
    },
    {
      image_url: '../app/portfolio/mix-153.jpg',
      place: '중문 신발장',
      color: '매트 딥블루 · 코임브라',
    },
    {
      image_url: '../app/portfolio/mix-154.jpg',
      place: '아트월 수납장',
      color: '퓨어브리즈 · 그레이쉬 오크',
    },
    {
      image_url: '../app/portfolio/mix-155.jpg',
      place: '냉장고장',
      color: '글로시 딥블루 · 던 오크',
    },
    {
      image_url: '../app/portfolio/mix-156.jpg',
      place: '아이방 붙박이장',
      color: '웨이비 그레이 · 네이처 오크',
    },
    {
      image_url: '../app/portfolio/mix-157.jpg',
      place: '홈바장',
      color: '글로시 아이보리 · 피넛오크',
    },
    {
      image_url: '../app/portfolio/mix-158.jpg',
      place: '홈카페장',
      color: '글로시 펄 다크그레이 · 코임브라',
    },
    {
      image_url: '../app/portfolio/mix-159.jpg',
      place: '침실 헤드보드장',
      color: 'HW1077 · 매트 라이트그레이',
    },
    {
      image_url: '../app/portfolio/mix-160.jpg',
      place: '거실 수납장',
      color: '웨이브 화이트 · 던 오크',
    },
    {
      image_url: '../app/portfolio/mix-161.jpg',
      place: '다이닝 그릇장',
      color: '콘크리트 화이트 · 소프트월넛',
    },
    {
      image_url: '../app/portfolio/mix-162.jpg',
      place: '복도 붙박이 수납장',
      color: '글로시 브라운 · 세이 메이플',
    },
    {
      image_url: '../app/portfolio/mix-163.jpg',
      place: '윈도우 벤치 수납장',
      color: '팔라디나 · 오크딥',
    },
    {
      image_url: '../app/portfolio/mix-164.jpg',
      place: '팬트리장',
      color: '리치 펄 라이트그레이',
    },
    {
      image_url: '../app/portfolio/mix-165.jpg',
      place: '알파룸 수납장',
      color: '글로시 코튼블루 · 프렌치오크',
    },
    {
      image_url: '../app/portfolio/mix-166.jpg',
      place: '거실 벽면 책장',
      color: '레더 모카 · 프리스틴오크',
    },
    {
      image_url: '../app/portfolio/mix-167.jpg',
      place: '아일랜드 식탁 주방',
      color: '페일그레이 (항균) · 카타니아 오크',
    },
    {
      image_url: '../app/portfolio/mix-168.jpg',
      place: '슬라이딩 붙박이장',
      color: '매트 코타화이트 · 카카오월넛',
    },
    {
      image_url: '../app/portfolio/mix-169.jpg',
      place: '서재 책장',
      color: '매트 브라운 · 윈체스터월넛',
    },
    {
      image_url: '../app/portfolio/mix-170.jpg',
      place: '다용도실 수납장',
      color: '리치 펄 화이트 · 세이오크',
    },
    {
      image_url: '../app/portfolio/mix-171.jpg',
      place: '게스트룸 붙박이장',
      color: '세라믹 문 그레이 · 오크마일드',
    },
    {
      image_url: '../app/portfolio/mix-172.jpg',
      place: '공부방 책상장',
      color: '매트 펄 다크그레이 · 밤부',
    },
    {
      image_url: '../app/portfolio/mix-173.jpg',
      place: '미니 주방',
      color: '아라베스카토 · 슈가엘름',
    },
    {
      image_url: '../app/portfolio/mix-174.jpg',
      place: '파우더룸 화장대',
      color: '아크 플랫화이트 · 브릭월넛',
    },
    {
      image_url: '../app/portfolio/mix-175.jpg',
      place: '재택 작업실',
      color: '메탈 쉐도우 그라파이트',
    },
    {
      image_url: '../app/portfolio/mix-176.jpg',
      place: 'ㄱ자 주방',
      color: '화이트 유광 · 피넛오크',
    },
    {
      image_url: '../app/portfolio/mix-177.jpg',
      place: '안방 붙박이장',
      color: '아크 미드나잇그레이 · 코임브라',
    },
    {
      image_url: '../app/portfolio/mix-178.jpg',
      place: '진열 수납장',
      color: '세라믹 문 퍼시픽 · 그레이쉬 오크',
    },
    {
      image_url: '../app/portfolio/mix-179.jpg',
      place: '아일랜드 주방',
      color: 'HW1081 · 매트 라이트그레이',
    },
    {
      image_url: '../app/portfolio/mix-180.jpg',
      place: '드레스룸',
      color: '글로시 캐시미어 · 소프트월넛',
    },
    {
      image_url: '../app/portfolio/mix-181.jpg',
      place: '수납 벤치장',
      color: '스톤 블랙 · 세이 메이플',
    },
    {
      image_url: '../app/portfolio/mix-182.jpg',
      place: '11자 주방',
      color: '헤어라인 그레이 · 오크딥',
    },
    {
      image_url: '../app/portfolio/mix-183.jpg',
      place: '오픈 드레스룸',
      color: '매트 라이트그레이 · 몽블랑 체스넛',
    },
    {
      image_url: '../app/portfolio/mix-184.jpg',
      place: '계단 수납 벽장',
      color: '매트 듀이클라우드 · 프렌치오크',
    },
    {
      image_url: '../app/portfolio/mix-185.jpg',
      place: 'ㄷ자 주방',
      color: '웨이브 그레이 · 프리스틴오크',
    },
    {
      image_url: '../app/portfolio/mix-186.jpg',
      place: '현관 신발장',
      color: '메탈 헤어라인 · 카타니아 오크',
    },
    {
      image_url: '../app/portfolio/mix-187.jpg',
      place: '세탁 수납장',
      color: '글로시 라이트그레이 · 카카오월넛',
    },
    {
      image_url: '../app/portfolio/mix-188.jpg',
      place: '일자형 주방',
      color: '글로시 펄 화이트 · 윈체스터월넛',
    },
    {
      image_url: '../app/portfolio/mix-189.jpg',
      place: '중문 신발장',
      color: '유로 화이트 · 세이오크',
    },
    {
      image_url: '../app/portfolio/mix-190.jpg',
      place: '거실 TV장',
      color: '아크 런던그레이 · 오크마일드',
    },
    {
      image_url: '../app/portfolio/mix-191.jpg',
      place: '냉장고장',
      color: '사피아노 블루 · 밤부',
    },
    {
      image_url: '../app/portfolio/mix-192.jpg',
      place: '아이방 붙박이장',
      color: '페일화이트 · 슈가엘름',
    },
    {
      image_url: '../app/portfolio/mix-193.jpg',
      place: '아트월 수납장',
      color: '글로시 샌드그레이 · 브릭월넛',
    },
    {
      image_url: '../app/portfolio/mix-194.jpg',
      place: '홈카페장',
      color: '에크루 · 네이처 오크',
    },
    {
      image_url: '../app/portfolio/mix-195.jpg',
      place: '침실 헤드보드장',
      color: '오크딥 · 매트 펄 블랙',
    },
    {
      image_url: '../app/portfolio/mix-196.jpg',
      place: '홈바장',
      color: '소프트 화이트 · 코임브라',
    },
    {
      image_url: '../app/portfolio/mix-197.jpg',
      place: '다이닝 그릇장',
      color: '쁘레 회벽화이트 · 그레이쉬 오크',
    },
    {
      image_url: '../app/portfolio/mix-198.jpg',
      place: '복도 붙박이 수납장',
      color: '글로시 그레이 · 던 오크',
    },
    {
      image_url: '../app/portfolio/mix-199.jpg',
      place: '거실 수납장',
      color: '매트 스노우베이지 · 소프트월넛',
    },
    {
      image_url: '../app/portfolio/mix-200.jpg',
      place: '팬트리장',
      color: '매트 펄 화이트 · 세이 메이플',
    },
    {
      image_url: '../app/portfolio/mix-201.jpg',
      place: '알파룸 수납장',
      color: '쁘레 회벽웜그레이 · 오크딥',
    },
    {
      image_url: '../app/portfolio/mix-202.jpg',
      place: '윈도우 벤치 수납장',
      color: '매트 포그그레이 · 몽블랑 체스넛',
    },
    {
      image_url: '../app/portfolio/mix-203.jpg',
      place: '아일랜드 식탁 주방',
      color: '메탈 쉐도우 코퍼브라운 · 프렌치오크',
    },
    {
      image_url: '../app/portfolio/mix-204.jpg',
      place: '슬라이딩 붙박이장',
      color: '매트 펄 블랙 · 프리스틴오크',
    },
    {
      image_url: '../app/portfolio/mix-205.jpg',
      place: '거실 벽면 책장',
      color: '스톤 그레이 · 카타니아 오크',
    },
    {
      image_url: '../app/portfolio/mix-206.jpg',
      place: '다용도실 수납장',
      color: '헤어라인 화이트 · 카카오월넛',
    },
    {
      image_url: '../app/portfolio/mix-207.jpg',
      place: '게스트룸 붙박이장',
      color: '글로시 펄 블랙 · 윈체스터월넛',
    },
    {
      image_url: '../app/portfolio/mix-208.jpg',
      place: '서재 책장',
      color: '부클레 · 세이오크',
    },
    {
      image_url: '../app/portfolio/mix-209.jpg',
      place: '미니 주방',
      color: '라이트 그레이 · 오크마일드',
    },
    {
      image_url: '../app/portfolio/mix-210.jpg',
      place: '파우더룸 화장대',
      color: '스톤 화이트 · 밤부',
    },
    {
      image_url: '../app/portfolio/mix-211.jpg',
      place: '공부방 책상장',
      color: '메탈 바이브레이션 브라운 · 슈가엘름',
    },
    {
      image_url: '../app/portfolio/mix-212.jpg',
      place: 'ㄱ자 주방',
      color: '크림화이트 · 브릭월넛',
    },
    {
      image_url: '../app/portfolio/mix-213.jpg',
      place: '안방 붙박이장',
      color: '글로시 밀크화이트 · 네이처 오크',
    },
    {
      image_url: '../app/portfolio/mix-214.jpg',
      place: '재택 작업실',
      color: '퓨어화이트 (항균) · 피넛오크',
    },
    {
      image_url: '../app/portfolio/mix-215.jpg',
      place: '아일랜드 주방',
      color: '매트 딥블루 · 코임브라',
    },
    {
      image_url: '../app/portfolio/mix-216.jpg',
      place: '드레스룸',
      color: '퓨어브리즈 · 그레이쉬 오크',
    },
    {
      image_url: '../app/portfolio/mix-217.jpg',
      place: '진열 수납장',
      color: '글로시 딥블루 · 던 오크',
    },
    {
      image_url: '../app/portfolio/mix-218.jpg',
      place: '11자 주방',
      color: '웨이비 그레이 · 네이처 오크',
    },
    {
      image_url: '../app/portfolio/mix-219.jpg',
      place: '오픈 드레스룸',
      color: '글로시 아이보리 · 피넛오크',
    },
    {
      image_url: '../app/portfolio/mix-220.jpg',
      place: '수납 벤치장',
      color: '글로시 펄 다크그레이 · 코임브라',
    },
    {
      image_url: '../app/portfolio/mix-221.jpg',
      place: 'ㄷ자 주방',
      color: 'HW1077 · 크림화이트',
    },
    {
      image_url: '../app/portfolio/mix-222.jpg',
      place: '현관 신발장',
      color: '웨이브 화이트 · 던 오크',
    },
    {
      image_url: '../app/portfolio/mix-223.jpg',
      place: '계단 수납 벽장',
      color: '콘크리트 화이트 · 소프트월넛',
    },
    {
      image_url: '../app/portfolio/mix-224.jpg',
      place: '일자형 주방',
      color: '글로시 브라운 · 세이 메이플',
    },
    {
      image_url: '../app/portfolio/mix-225.jpg',
      place: '중문 신발장',
      color: '팔라디나 · 오크딥',
    },
    {
      image_url: '../app/portfolio/mix-226.jpg',
      place: '세탁 수납장',
      color: '리치 펄 라이트그레이',
    },
    {
      image_url: '../app/portfolio/mix-227.jpg',
      place: '냉장고장',
      color: '글로시 코튼블루 · 프렌치오크',
    },
    {
      image_url: '../app/portfolio/mix-228.jpg',
      place: '아이방 붙박이장',
      color: '레더 모카 · 프리스틴오크',
    },
    {
      image_url: '../app/portfolio/mix-229.jpg',
      place: '거실 TV장',
      color: '페일그레이 (항균) · 카타니아 오크',
    },
    {
      image_url: '../app/portfolio/mix-230.jpg',
      place: '홈카페장',
      color: '매트 코타화이트 · 카카오월넛',
    },
    {
      image_url: '../app/portfolio/mix-231.jpg',
      place: '침실 헤드보드장',
      color: '매트 브라운 · 윈체스터월넛',
    },
    {
      image_url: '../app/portfolio/mix-232.jpg',
      place: '아트월 수납장',
      color: '리치 펄 화이트 · 세이오크',
    },
    {
      image_url: '../app/portfolio/mix-233.jpg',
      place: '다이닝 그릇장',
      color: '세라믹 문 그레이 · 오크마일드',
    },
    {
      image_url: '../app/portfolio/mix-234.jpg',
      place: '복도 붙박이 수납장',
      color: '매트 펄 다크그레이 · 밤부',
    },
    {
      image_url: '../app/portfolio/mix-235.jpg',
      place: '홈바장',
      color: '아라베스카토 · 슈가엘름',
    },
    {
      image_url: '../app/portfolio/mix-236.jpg',
      place: '팬트리장',
      color: '아크 플랫화이트 · 브릭월넛',
    },
    {
      image_url: '../app/portfolio/mix-237.jpg',
      place: '알파룸 수납장',
      color: '메탈 쉐도우 그라파이트',
    },
    {
      image_url: '../app/portfolio/mix-238.jpg',
      place: '거실 수납장',
      color: '화이트 유광 · 피넛오크',
    },
    {
      image_url: '../app/portfolio/mix-239.jpg',
      place: '아일랜드 식탁 주방',
      color: '아크 미드나잇그레이 · 코임브라',
    },
    {
      image_url: '../app/portfolio/mix-240.jpg',
      place: '슬라이딩 붙박이장',
      color: '세라믹 문 퍼시픽 · 그레이쉬 오크',
    },
    {
      image_url: '../app/portfolio/mix-241.jpg',
      place: '윈도우 벤치 수납장',
      color: 'HW1081 · 크림화이트',
    },
    {
      image_url: '../app/portfolio/mix-242.jpg',
      place: '다용도실 수납장',
      color: '글로시 캐시미어 · 소프트월넛',
    },
    {
      image_url: '../app/portfolio/mix-243.jpg',
      place: '게스트룸 붙박이장',
      color: '스톤 블랙 · 세이 메이플',
    },
    {
      image_url: '../app/portfolio/mix-244.jpg',
      place: '거실 벽면 책장',
      color: '헤어라인 그레이 · 오크딥',
    },
    {
      image_url: '../app/portfolio/mix-245.jpg',
      place: '미니 주방',
      color: '매트 라이트그레이 · 몽블랑 체스넛',
    },
    {
      image_url: '../app/portfolio/mix-246.jpg',
      place: '파우더룸 화장대',
      color: '매트 듀이클라우드 · 프렌치오크',
    },
    {
      image_url: '../app/portfolio/mix-247.jpg',
      place: '서재 책장',
      color: '웨이브 그레이 · 프리스틴오크',
    },
    {
      image_url: '../app/portfolio/mix-248.jpg',
      place: 'ㄱ자 주방',
      color: '메탈 헤어라인 · 카타니아 오크',
    },
    {
      image_url: '../app/portfolio/mix-249.jpg',
      place: '안방 붙박이장',
      color: '글로시 라이트그레이 · 카카오월넛',
    },
    {
      image_url: '../app/portfolio/mix-250.jpg',
      place: '공부방 책상장',
      color: '글로시 펄 화이트 · 윈체스터월넛',
    },
    {
      image_url: '../app/portfolio/mix-251.jpg',
      place: '아일랜드 주방',
      color: '유로 화이트 · 세이오크',
    },
    {
      image_url: '../app/portfolio/mix-252.jpg',
      place: '드레스룸',
      color: '아크 런던그레이 · 오크마일드',
    },
    {
      image_url: '../app/portfolio/mix-253.jpg',
      place: '재택 작업실',
      color: '사피아노 블루 · 밤부',
    },
    {
      image_url: '../app/portfolio/mix-254.jpg',
      place: '11자 주방',
      color: '페일화이트 · 슈가엘름',
    },
    {
      image_url: '../app/portfolio/mix-255.jpg',
      place: '오픈 드레스룸',
      color: '글로시 샌드그레이 · 브릭월넛',
    },
    {
      image_url: '../app/portfolio/mix-256.jpg',
      place: '진열 수납장',
      color: '에크루 · 네이처 오크',
    },
    {
      image_url: '../app/portfolio/mix-257.jpg',
      place: 'ㄷ자 주방',
      color: '오크딥 · 매트 펄 화이트',
    },
    {
      image_url: '../app/portfolio/mix-258.jpg',
      place: '현관 신발장',
      color: '소프트 화이트 · 코임브라',
    },
    {
      image_url: '../app/portfolio/mix-259.jpg',
      place: '수납 벤치장',
      color: '쁘레 회벽화이트 · 그레이쉬 오크',
    },
    {
      image_url: '../app/portfolio/mix-260.jpg',
      place: '일자형 주방',
      color: '글로시 그레이 · 던 오크',
    },
    {
      image_url: '../app/portfolio/mix-261.jpg',
      place: '중문 신발장',
      color: '매트 스노우베이지 · 소프트월넛',
    },
    {
      image_url: '../app/portfolio/mix-262.jpg',
      place: '계단 수납 벽장',
      color: '매트 펄 화이트 · 세이 메이플',
    },
    {
      image_url: '../app/portfolio/mix-263.jpg',
      place: '냉장고장',
      color: '쁘레 회벽웜그레이 · 오크딥',
    },
    {
      image_url: '../app/portfolio/mix-264.jpg',
      place: '아이방 붙박이장',
      color: '매트 포그그레이 · 몽블랑 체스넛',
    },
    {
      image_url: '../app/portfolio/mix-265.jpg',
      place: '세탁 수납장',
      color: '메탈 쉐도우 코퍼브라운 · 프렌치오크',
    },
    {
      image_url: '../app/portfolio/mix-266.jpg',
      place: '홈카페장',
      color: '매트 펄 블랙 · 프리스틴오크',
    },
    {
      image_url: '../app/portfolio/mix-267.jpg',
      place: '침실 헤드보드장',
      color: '스톤 그레이 · 카타니아 오크',
    },
    {
      image_url: '../app/portfolio/mix-268.jpg',
      place: '거실 TV장',
      color: '헤어라인 화이트 · 카카오월넛',
    },
    {
      image_url: '../app/portfolio/mix-269.jpg',
      place: '다이닝 그릇장',
      color: '글로시 펄 블랙 · 윈체스터월넛',
    },
    {
      image_url: '../app/portfolio/mix-270.jpg',
      place: '복도 붙박이 수납장',
      color: '부클레 · 세이오크',
    },
    {
      image_url: '../app/portfolio/mix-271.jpg',
      place: '아트월 수납장',
      color: '라이트 그레이 · 오크마일드',
    },
    {
      image_url: '../app/portfolio/mix-22.jpg',
      place: '거실 TV장',
      color: '아크 얼그레이 · 던 오크',
    },
    {
      image_url: '../app/portfolio/mix-23.jpg',
      place: '침실 헤드보드장',
      color: '매트 코튼블루 · 세이 메이플',
    },
    {
      image_url: '../app/portfolio/mix-25.jpg',
      place: '팬트리장',
      color: '아크 퓨어코튼 · 몽블랑 체스넛',
    },
    {
      image_url: '../app/portfolio/mix-24.jpg',
      place: '공부방 책상장',
      color: '매트 허니드롭 · 프리스틴오크',
    },
    {
      image_url: '../app/portfolio/mix-26.jpg',
      place: '드레스룸',
      color: '사피아노 그레이',
    },
    {
      image_url: '../app/portfolio/mix-28.jpg',
      place: '일자형 주방',
      color: '세라믹 문 움브라 · 밤부',
    },
    {
      image_url: '../app/portfolio/mix-29.jpg',
      place: '홈바장',
      color: '글로시 스모키올리브 · 브릭월넛',
    },
    {
      image_url: '../app/portfolio/mix-30.jpg',
      place: '거실 벽면 책장',
      color: '사하라 누아르 · 코임브라',
    },
    {
      image_url: '../app/portfolio/mix-27.jpg',
      place: '현관 신발장',
      color: '웨이비 퓨어코튼 · 오크마일드',
    },
    {
      image_url: '../app/portfolio/mix-31.jpg',
      place: '파우더룸 화장대',
      color: '레더 크림 · 메탈 바이브레이션 실버',
    },
    {
      image_url: '../app/portfolio/mix-01.jpg',
      place: '일자형 주방',
      color: '매트 딥그린 · 카카오월넛',
    },
    {
      image_url: '../app/portfolio/mix-10.jpg',
      place: '안방 붙박이장',
      color: '매트 카페브라운 · 매트 아이보리',
    },
    {
      image_url: '../app/portfolio/luxe-01.jpg',
      place: '아일랜드 주방',
      color: '매트 화이트 · 세이오크',
    },
    {
      image_url: '../app/portfolio/mix-16.jpg',
      place: '홈카페장',
      color: '아크 마멀레이드 · 매트 아이보리',
    },
    {
      image_url: '../app/portfolio/mix-02.jpg',
      place: '아일랜드 주방',
      color: '매트 블랙 · 카타니아 오크',
    },
    {
      image_url: '../app/portfolio/luxe-10.jpg',
      place: '안방 붙박이장',
      color: '매트 캐시미어 · 세이오크',
    },
    {
      image_url: '../app/portfolio/luxe-02.jpg',
      place: '일자형 주방',
      color: '매트 아이보리 · 슈가엘름',
    },
    {
      image_url: '../app/portfolio/luxe-13.jpg',
      place: '홈카페장',
      color: '매트 밀크화이트 · 세이오크',
    },
    {
      image_url: '../app/portfolio/mix-03.jpg',
      place: 'ㄱ자형 주방',
      color: '매트 인디고 · 매트 화이트',
    },
    {
      image_url: '../app/portfolio/mix-11.jpg',
      place: '드레스룸',
      color: '그레이쉬 오크 · 매트 다크그레이',
    },
    {
      image_url: '../app/portfolio/luxe-03.jpg',
      place: 'ㄱ자형 주방',
      color: '매트 밀크화이트 · 매트 샌드그레이',
    },
    {
      image_url: '../app/portfolio/mix-17.jpg',
      place: '거실 수납장',
      color: '매트 다크그레이 · 소프트월넛',
    },
    {
      image_url: '../app/portfolio/mix-04.jpg',
      place: 'ㄷ자형 주방',
      color: '매트 미스트그린 · 매트 아이보리',
    },
    {
      image_url: '../app/portfolio/luxe-11.jpg',
      place: '드레스룸',
      color: '매트 화이트 · 프렌치오크',
    },
    {
      image_url: '../app/portfolio/luxe-04.jpg',
      place: 'ㄷ자형 주방',
      color: '매트 캐시미어 · 프렌치오크',
    },
    {
      image_url: '../app/portfolio/luxe-14.jpg',
      place: '다이닝 수납장',
      color: '매트 샌드그레이 · 매트 밀크화이트',
    },
    {
      image_url: '../app/portfolio/mix-05.jpg',
      place: '대면형 주방',
      color: '매트 타우니레드 · 매트 샌드그레이',
    },
    {
      image_url: '../app/portfolio/mix-12.jpg',
      place: '아이방 붙박이장',
      color: '매트 스카이브리즈 · 슈가엘름',
    },
    {
      image_url: '../app/portfolio/luxe-05.jpg',
      place: '대면형 주방',
      color: '매트 화이트 · 아크 샌드듄',
    },
    {
      image_url: '../app/portfolio/mix-18.jpg',
      place: '다이닝 수납장',
      color: '아크 포레스트그린 · 네이처 오크',
    },
    {
      image_url: '../app/portfolio/mix-06.jpg',
      place: '일자형 주방',
      color: '아크 플라워블루 · 매트 화이트',
    },
    {
      image_url: '../app/portfolio/luxe-12.jpg',
      place: '드레스룸',
      color: '매트 아이보리 · 슈가엘름',
    },
    {
      image_url: '../app/portfolio/luxe-06.jpg',
      place: '아일랜드 주방',
      color: '매트 샌드그레이 · 매트 화이트',
    },
    {
      image_url: '../app/portfolio/luxe-15.jpg',
      place: '거실 수납장',
      color: '아크 샌드듄 · 프렌치오크',
    },
    {
      image_url: '../app/portfolio/mix-07.jpg',
      place: '11자 주방',
      color: '콘크리트 그레이 · 네이처 오크',
    },
    {
      image_url: '../app/portfolio/mix-13.jpg',
      place: '현관 신발장',
      color: '매트 그레이 · 네이처 오크',
    },
    {
      image_url: '../app/portfolio/luxe-07.jpg',
      place: '냉장고장',
      color: '매트 아이보리 · 세이오크',
    },
    {
      image_url: '../app/portfolio/mix-19.jpg',
      place: '세탁실장',
      color: '매트 버터스카치 · 매트 화이트',
    },
    {
      image_url: '../app/portfolio/mix-08.jpg',
      place: '아일랜드 주방',
      color: '글로시 화이트 · 윈체스터월넛',
    },
    {
      image_url: '../app/portfolio/mix-14.jpg',
      place: '드레스룸',
      color: '매트 로지핑크 · 매트 화이트',
    },
    {
      image_url: '../app/portfolio/luxe-08.jpg',
      place: '11자 주방',
      color: '매트 밀크화이트 · 프렌치오크',
    },
    {
      image_url: '../app/portfolio/mix-20.jpg',
      place: '화장대',
      color: '세라믹 문 브릭 · 매트 밀크화이트',
    },
    {
      image_url: '../app/portfolio/mix-09.jpg',
      place: '냉장고장',
      color: '매트 스모키올리브 · 피넛오크',
    },
    {
      image_url: '../app/portfolio/mix-15.jpg',
      place: '작은방 붙박이장',
      color: '아크 미드나잇블루 · 카카오월넛',
    },
    {
      image_url: '../app/portfolio/luxe-09.jpg',
      place: '주방 디테일',
      color: '매트 화이트 · 세이오크',
    },
    {
      image_url: '../app/portfolio/mix-21.jpg',
      place: '서재 책장',
      color: '카카오월넛 · 매트 블랙',
    },
  ];

  var S = {
    db: [], // DB 사례 (최신순, SeganPostView 모양)
    posts: [], // 화면 순서 = DB 사례 + (DB 를 다 받았으면) 정적 사례
    shown: 0,
    loading: false,
    exhausted: false,
    cursor: null,
    sb: null,
    userId: '', // 로그인한 사람 (없으면 '')
    liked: {}, // 게시물 id → true (내가 좋아한 것)
    sheet: null, // 열린 사진 보기
  };

  var $ = function (id) {
    return document.getElementById(id);
  };

  function PV() {
    return window.SeganPostView;
  }

  function loginHref() {
    var Shell = window.SeganShell;
    return Shell && Shell.loginHref ? Shell.loginHref(SELF) : '../login.html';
  }

  // ── 서버 ───────────────────────────────────────────────
  function queryPage() {
    var q = S.sb
      .from('collection_posts')
      .select(COLS)
      .or('source.eq.upload,hq_picked_at.not.is.null')
      .order('created_at', { ascending: false })
      .limit(PAGE);
    if (S.cursor) q = q.lt('created_at', S.cursor);
    return q;
  }

  /** 다음 쪽 — 게시물 + 업체 이름 + (로그인했으면) 내 좋아요. 못 읽으면 더 묻지 않는다 */
  async function fetchPage() {
    if (!S.sb || S.exhausted) return [];
    var res;
    try {
      res = await queryPage();
    } catch (e) {
      res = { error: e };
    }
    if (!res || res.error) {
      S.exhausted = true;
      return [];
    }
    var rows = (res.data || []).filter(function (r) {
      return r && r.id && r.image_url;
    });
    if ((res.data || []).length < PAGE) S.exhausted = true;
    if (rows.length) S.cursor = rows[rows.length - 1].created_at;
    var ids = rows.map(function (r) {
      return r.id;
    });
    var withCompany = rows
      .filter(function (r) {
        return !!r.company_id;
      })
      .map(function (r) {
        return r.id;
      });
    var both = await Promise.all([
      PV().companies(S.sb, withCompany),
      PV().myLikes(S.sb, S.userId, ids),
    ]);
    Object.keys(both[1]).forEach(function (id) {
      S.liked[id] = true;
    });
    return rows.map(function (r) {
      return PV().fromRow(r, both[0][r.id]);
    });
  }

  // ── 그리기 ─────────────────────────────────────────────
  function isLiked(p) {
    return !!(p && p.id && S.liked[p.id]);
  }

  function render(from) {
    var html = '';
    for (var i = from; i < S.shown; i++)
      html += PV().tileHTML(S.posts[i], i, { liked: isLiked(S.posts[i]) });
    $('clTiles').insertAdjacentHTML('beforeend', html);
  }

  function atEnd() {
    return S.exhausted && S.shown >= S.posts.length;
  }

  function updateState() {
    $('clState').textContent = S.loading
      ? '불러오는 중'
      : atEnd() && S.posts.length
        ? '마지막 사례입니다'
        : '';
    $('clMore').hidden = S.loading || atEnd();
  }

  /** DB 사례를 모두 받은 뒤에, 게시물 행으로 오지 않은 AI 연출 사진만 붙인다 (같은 사진을 두 번 그리지 않는다) */
  function syncPosts() {
    if (!S.exhausted) {
      S.posts = S.db.slice();
      return;
    }
    var have = {};
    S.db.forEach(function (p) {
      if (p.stem) have[p.stem] = true;
    });
    S.posts = S.db.concat(
      STATIC.map(PV().fromStatic).filter(function (p) {
        return !have[p.stem];
      })
    );
  }

  /** 다음 묶음 — 실제 레코드 수에서 멈춘다 (되풀이하지 않는다) */
  async function loadMore(n) {
    if (S.loading || atEnd()) return;
    S.loading = true;
    updateState();
    while (S.db.length - S.shown < n && !S.exhausted) {
      var rows = await fetchPage();
      S.db = S.db.concat(rows);
      if (!rows.length) break;
    }
    syncPosts();
    var from = S.shown;
    S.shown = Math.min(S.shown + n, S.posts.length);
    render(from);
    S.loading = false;
    updateState();
  }

  // ── 사진 보기 · 좋아요 ─────────────────────────────────
  /** 사진 한 장에 쓰는 것 — 사진 보기 · 타일의 ♡ 가 같이 쓴다 (post: 목록 밖 사진 — 공유 주소로 들어온 것) */
  function postOpts(i, tile, post) {
    var p = post || S.posts[i];
    return {
      sb: S.sb,
      userId: S.userId,
      // 열 때마다 다시 본다 — 타일에서 ♡ 를 누른 뒤 사진 보기를 열어도 맞는다
      liked: function () {
        return isLiked(p);
      },
      loginHref: loginHref(),
      consult: true, // 사진 보기 아래 「상담 신청」 (2026-12-03)
      img: tile ? tile.querySelector('img') : null,
      onLike: function (post, on) {
        if (on) S.liked[post.id] = true;
        else delete S.liked[post.id];
        // 타일의 ♡ 도 같이 (사진 보기에서 눌렀을 때)
        var heart = $('clTiles').querySelector('[data-like="' + i + '"]');
        if (heart) heart.setAttribute('aria-pressed', on ? 'true' : 'false');
      },
      onFail: function () {
        $('clState').textContent = PV().TEXT.likeFail;
      },
      onClose: function () {
        S.sheet = null;
      },
    };
  }

  /** 사진을 눌렀다 — 사진 보기 (색상 · 업체 정보). 사진만 전체 화면은 그 안의 사진을 누르면 */
  function openPost(i, tile) {
    var p = S.posts[i];
    if (!p || !PV()) return null;
    S.sheet = PV().open(p, postOpts(i, tile));
    return S.sheet;
  }

  /** 공유 주소로 들어왔다 (?p=<id>) — 그 사진 보기를 연다. 목록에 없으면 같은 공개 조건으로 한 건 읽는다 */
  function sharedId() {
    try {
      var id = new URLSearchParams(window.location.search).get('p') || '';
      return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
        ? id.toLowerCase()
        : '';
    } catch {
      return '';
    }
  }

  function dropShared() {
    try {
      var u = new URL(window.location.href);
      u.searchParams.delete('p');
      window.history.replaceState(window.history.state, '', u.pathname + u.search + u.hash);
    } catch {
      /* 주소는 그대로 둔다 */
    }
  }

  async function openShared(id) {
    // 주소에서 먼저 지운다 — 사진 보기는 방문 기록을 하나 쌓고 닫을 때 되돌아오므로, 되돌아온 주소에 ?p= 가 남지 않게
    dropShared();
    var i = S.posts.findIndex(function (p) {
      return p.id === id;
    });
    var post = i >= 0 ? S.posts[i] : null;
    if (!post && S.sb) {
      try {
        var res = await S.sb
          .from('collection_posts')
          .select(COLS)
          .eq('id', id)
          .or('source.eq.upload,hq_picked_at.not.is.null')
          .limit(1);
        var row = res && !res.error && res.data ? res.data[0] : null;
        if (row && row.image_url) {
          var both = await Promise.all([
            row.company_id ? PV().companies(S.sb, [row.id]) : {},
            PV().myLikes(S.sb, S.userId, [row.id]),
          ]);
          if (both[1][row.id]) S.liked[row.id] = true;
          post = PV().fromRow(row, both[0][row.id]);
        }
      } catch {
        post = null;
      }
    }
    if (!post) return null; // 없거나 숨은 사진 — 목록만
    var tile = i >= 0 ? $('clTiles').querySelector('[data-open="' + i + '"]') : null;
    S.sheet = PV().open(post, postOpts(i, tile, post));
    return S.sheet;
  }

  /** 타일의 ♡ 를 눌렀다 */
  function likePost(i, btn) {
    var p = S.posts[i];
    if (!p || !PV()) return Promise.resolve(false);
    if ($('clState').textContent === PV().TEXT.likeFail) $('clState').textContent = '';
    return PV().likeTile(btn, p, postOpts(i, null));
  }

  function bind() {
    $('clTiles').addEventListener('click', function (e) {
      var heart = e.target.closest('[data-like]');
      if (heart) {
        likePost(Number(heart.getAttribute('data-like')), heart);
        return;
      }
      var b = e.target.closest('[data-open]');
      if (b) openPost(Number(b.getAttribute('data-open')), b);
    });
    PV().guardImages($('clTiles'));
    $('clMore').addEventListener('click', function () {
      loadMore(PAGE);
    });
    // 아래까지 내리면 저절로 더 (지원하는 브라우저만 — 없으면 「더 보기」 단추)
    if (typeof IntersectionObserver === 'function') {
      var io = new IntersectionObserver(
        function (entries) {
          if (entries[0].isIntersecting && !S.loading && !atEnd()) loadMore(PAGE);
        },
        { rootMargin: '600px' }
      );
      io.observe($('clSentinel'));
    }
  }

  function client() {
    try {
      if (window.DADAM_CONFIG && window.supabase) {
        return window.supabase.createClient(
          window.DADAM_CONFIG.supabase.url,
          window.DADAM_CONFIG.supabase.anonKey
        );
      }
    } catch {
      /* 없으면 정적 사례만 */
    }
    return null;
  }

  /** 로그인한 사람 — 이 기기의 세션만 본다 (없으면 '') */
  async function userOf(sb) {
    if (!sb || !sb.auth || typeof sb.auth.getSession !== 'function') return '';
    try {
      var r = await sb.auth.getSession();
      var s = r && r.data ? r.data.session : null;
      return (s && s.user && s.user.id) || '';
    } catch {
      return '';
    }
  }

  async function init() {
    if (!$('clTiles') || !PV()) return;
    bind();
    S.sb = client();
    S.loading = true;
    updateState();
    S.userId = await userOf(S.sb);
    var rows = await fetchPage();
    S.db = rows;
    if (!S.sb) S.exhausted = true;
    syncPosts();
    S.loading = false;
    S.shown = Math.min(PAGE, S.posts.length);
    render(0);
    updateState();
    var shared = sharedId();
    if (shared) await openShared(shared);
  }

  var api = {
    STATIC: STATIC,
    PAGE: PAGE,
    COLS: COLS,
    state: S,
    loadMore: loadMore,
    openPost: openPost,
    openShared: openShared,
    likePost: likePost,
  };
  window.SeganCollection = api;
  api.ready = new Promise(function (resolve) {
    var go = function () {
      init().then(resolve, resolve);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go);
    else go();
  });
})();
