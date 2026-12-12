/* ============================================================
   segan/sw.js — SEGAN 앱 셸 서비스 워커 (범위 /segan/ 만)

   담는 것: segan/ 안의 앱 셸 파일(HTML · CSS · JS · 아이콘 · 매니페스트)과 오프라인 화면.
   담지 않는 것: 그 밖의 모든 것.
     - GET 이 아닌 요청 → 손대지 않는다 (브라우저가 그대로 보낸다)
     - 다른 출처 → 손대지 않는다 (Supabase · Workers API · 저장소 서명 URL · CDN · 글꼴)
     - 같은 출처라도 /segan/ 밖 → 손대지 않는다 (기존 사이트 · /api/)
     - Authorization 헤더가 붙은 요청 → 손대지 않는다 (사용자마다 다른 응답)
     - 정적 파일 확장자가 아닌 것 → 손대지 않는다
   전략:
     - HTML(페이지 이동) → 네트워크 먼저, 끊기면 담아 둔 페이지, 없으면 offline.html
       캐시 키에서 쿼리를 뺀다 — 로그인 복귀 코드 같은 값이 캐시 키로 남지 않게.
     - ?v= 가 붙은 정적 파일 → 캐시 먼저 (주소가 버전마다 바뀌므로 오래된 내용이 남지 않는다)
     - ?v= 없는 정적 파일(매니페스트 · 매니페스트 아이콘) → 네트워크 먼저, 끊기면 캐시
   캐시 이름에 사이트 자산 버전을 넣는다. 새 워커가 켜지면 이전 버전 캐시를 지운다.
   ASSET_VERSION 은 scripts/stamp-asset-version.mjs 가 찍는다 (손으로 고치지 않는다).

   업무 알림 (web push — 구독 · 끄기는 segan/push.js):
     - push: 서버(workflow-api)가 보낸 { title, body, url, tag } 를 그대로 띄운다. 글을 보태지 않는다
       (고객 개인정보를 넣지 않는 것은 서버 몫). 아이콘은 segan/icons.
     - notificationclick: 같은 출처 /segan/ 안 주소만 연다 (그 밖 · 틀린 주소는 /segan/).
       열린 앱 창(/segan/)이 있으면 그 창을 앞으로 가져와 그 주소로, 없으면 새 창.
   ============================================================ */
/* global self, caches, fetch, Request, Response, URL */
'use strict';

const ASSET_VERSION = '2026121205';
const CACHE_PREFIX = 'segan-shell-';
const CACHE = CACHE_PREFIX + ASSET_VERSION;
const SCOPE = new URL('./', self.location.href).pathname; // '/segan/'
const OFFLINE = SCOPE + 'offline.html';
const versioned = (p) => `${p}?v=${ASSET_VERSION}`;

const SHELL = [
  SCOPE, // 홈 (index.html = start_url)
  SCOPE + 'make.html', // AI 연출컷 — 만들기
  SCOPE + 'collection.html', // 시공사례
  SCOPE + 'blog.html', // 매거진 — 분류마다 글 목록
  SCOPE + 'blog-materials.html', // 매거진 › 자재 글
  SCOPE + 'blog-edge-finish.html', // 매거진 › 설치 글
  SCOPE + 'blog-hardware.html', // 매거진 › 하드웨어 글
  SCOPE + 'blog-kitchen-appliances.html', // 매거진 › 주방기기 글
  SCOPE + 'blog-drawer-rails.html', // 매거진 › 철물 시리즈 01 서랍레일
  SCOPE + 'blog-hinges.html', // 매거진 › 철물 시리즈 02 경첩
  SCOPE + 'about.html', // AI 시스템 소개 (폰 탭 SEGAN)
  SCOPE + 'plans.html', // 구독 (폰 탭 SEGAN 안 [소개 | 구독])
  SCOPE + 'renders.html', // 마이페이지 › 내 연출컷
  SCOPE + 'me.html', // 마이페이지
  SCOPE + 'settings.html', // 마이페이지 › 설정 · 프로필 · 탈퇴
  SCOPE + 'billing.html', // 마이페이지 › 구독 관리 (토스 카드 등록이 돌아오는 곳)
  SCOPE + 'activity.html', // 마이페이지 › 내 활동 (추천 팩토리 · 시공 평가 · 내 시공사례)
  SCOPE + 'consult.html', // 만들기 ④ 상담 신청
  SCOPE + 'join.html', // 마이페이지 — 업체 직원 초대 받기
  SCOPE + 'admin.html', // 마이페이지 › 업무 › 관리 (관리자)
  SCOPE + 'work.html', // 마이페이지 › 업무 › 작업 (작업자 — 예전 worker.html)
  SCOPE + 'pay.html', // 마이페이지 — 수금 일정 결제 결과 (결제창이 돌아오는 곳)
  SCOPE + 'ledger.html', // 마이페이지 › 회계 — 업체 장부 (대표 · 실장)
  SCOPE + 'ledger-board.html', // 회계 한눈에 옛 주소 — 회계(ledger.html#board)로 넘긴다
  SCOPE + 'ledger-report.html', // 회계 › 보고서 — 인쇄용 월 회계 보고서 (대표 · 실장)
  SCOPE + 'assistant.html', // 마이페이지 › 업무 › 비서 — AI 비서 대화 (자격이 있는 업체 구성원)
  SCOPE + 'hq-board.html', // 마이페이지 › 본사 — 이익 · 목표 · 손익 분석 · 현금 · 미수 · 매출 예측 (관리자)
  SCOPE + 'customer.html', // 고객 전용 링크 — 로그인 없이 진행 · 확인서 (토큰은 주소 #t= 라 담는 페이지에 없다)
  OFFLINE,
  SCOPE + 'manifest.webmanifest',
  versioned(SCOPE + 'shell.css'),
  versioned(SCOPE + 'shell.js'),
  versioned(SCOPE + 'guide.js'), // SEGAN 비서 — 셸 화면마다 (위 막대 「비서」 · PC 아래 입력 줄)
  versioned(SCOPE + 'motion.js'), // 움직임 한 벌 (CLAUDE.md 「SEGAN 모션 규칙」)
  versioned(SCOPE + 'source.js'), // 유입 경로 — 공개 화면마다 (상담 · 가입에 같이 남긴다)
  versioned(SCOPE + 'home.css'), // 홈
  versioned(SCOPE + 'forward.js'), // 홈 머리 — 옛 만들기 주소를 make.html 로
  versioned(SCOPE + 'info.css'),
  versioned(SCOPE + 'magazine.css'), // 매거진 책장 · 표지
  versioned(SCOPE + 'blog.js'), // 매거진 — 책장 끌기 · 책 ↔ 글 화면 바꾸기
  versioned(SCOPE + 'plans.js'),
  versioned(SCOPE + 'customer.css'), // 고객 전용 링크
  versioned(SCOPE + 'customer.js'),
  versioned(SCOPE + 'make.css'),
  versioned(SCOPE + 'make.js'),
  versioned(SCOPE + 'house-data.js'), // 연출컷 탭 공간 맵 (2026-12-08 안 B)
  versioned(SCOPE + 'house-store.js'),
  versioned(SCOPE + 'house-map.js'),
  versioned(SCOPE + 'render-attach.js'), // 만들기 결과 — 「프로젝트로 잇기」 시트 (업체 계정)
  versioned(SCOPE + 'consult.js'),
  versioned(SCOPE + 'regions.js'),
  versioned(SCOPE + 'push.js'),
  versioned(SCOPE + 'collection-view.js'),
  versioned(SCOPE + 'consult-notes.js'),
  versioned(SCOPE + 'consent.js'),
  versioned(SCOPE + 'notifications.js'), // 위 막대의 종 · 앱 안 알림함 (셸이 로그인한 화면에서 늦게 싣는다)
  versioned(SCOPE + 'collection.js'),
  versioned(SCOPE + 'renders.js'),
  versioned(SCOPE + 'bookmarks.js'), // 프로젝트 관리 책갈피 막대
  versioned(SCOPE + 'me.js'),
  versioned(SCOPE + 'settings.js'),
  versioned(SCOPE + 'billing.js'),
  versioned(SCOPE + 'activity.js'),
  versioned(SCOPE + 'pay.js'),
  versioned(SCOPE + 'partner.js'),
  versioned(SCOPE + 'partner-consults.js'),
  versioned(SCOPE + 'books.js'),
  versioned(SCOPE + 'ledger.css'),
  versioned(SCOPE + 'ledger.js'),
  versioned(SCOPE + 'ledger-board.css'),
  versioned(SCOPE + 'ledger-board.js'),
  versioned(SCOPE + 'ledger-book.js'),
  versioned(SCOPE + 'ledger-report.css'),
  versioned(SCOPE + 'ledger-report.js'),
  versioned(SCOPE + 'assistant.css'),
  versioned(SCOPE + 'assistant.js'),
  versioned(SCOPE + 'partner-projects.js'),
  versioned(SCOPE + 'work-recruit.js'),
  versioned(SCOPE + 'project-work.js'),
  versioned(SCOPE + 'calendar.js'),
  versioned(SCOPE + 'site-map.js'),
  versioned(SCOPE + 'orders.js'),
  versioned(SCOPE + 'production-plan.js'),
  versioned(SCOPE + 'production-workers.js'),
  versioned(SCOPE + 'company-workers.js'),
  versioned(SCOPE + 'production-settings.js'),
  versioned(SCOPE + 'price-list.js'),
  versioned(SCOPE + 'outsource-orders.js'),
  versioned(SCOPE + 'trash.js'),
  versioned(SCOPE + 'counterparties.js'),
  versioned(SCOPE + 'stock.js'),
  versioned(SCOPE + 'stock-bands.js'),
  versioned(SCOPE + 'stock-offcuts.js'),
  versioned(SCOPE + 'stock-moves.js'),
  versioned(SCOPE + 'work-shifts.js'),
  versioned(SCOPE + 'stock-orders.js'),
  versioned(SCOPE + 'stock-needs.js'),
  versioned(SCOPE + 'part-catalog.js'),
  versioned(SCOPE + 'quotes.js'),
  versioned(SCOPE + 'inbox.js'),
  versioned(SCOPE + 'measure-marks.js'), // 실측 사진 위 선
  versioned(SCOPE + 'flow-switch.js'), // 새 흐름 스위치
  versioned(SCOPE + 'project-sheet.js'),
  versioned(SCOPE + 'customers.js'),
  versioned(SCOPE + 'charts.js'),
  versioned(SCOPE + 'company-dashboard.js'),
  versioned(SCOPE + 'hq-companies.js'),
  versioned(SCOPE + 'hq-design-check.js'),
  versioned(SCOPE + 'hq-collection.js'),
  versioned(SCOPE + 'hq-biz-cert.js'),
  versioned(SCOPE + 'partner-eval.js'),
  versioned(SCOPE + 'done-reports.js'),
  versioned(SCOPE + 'as-status.js'),
  versioned(SCOPE + 'appliance-list.js'),
  versioned(SCOPE + 'gallery-view.js'),
  versioned(SCOPE + 'theme-images-view.js'),
  versioned(SCOPE + 'hq-board.css'),
  versioned(SCOPE + 'hq-board.js'),
  versioned(SCOPE + 'as-requests.js'),
  versioned(SCOPE + 'customer-install.js'),
  versioned(SCOPE + 'customer-confirm.js'),
  versioned(SCOPE + 'production-requests.js'),
  versioned(SCOPE + 'factory-requests.js'),
  versioned(SCOPE + 'join.js'),
  versioned(SCOPE + 'admin.js'),
  versioned(SCOPE + 'admin-applications.js'),
  versioned(SCOPE + 'admin-consults.js'),
  versioned(SCOPE + 'admin-production.js'),
  versioned(SCOPE + 'admin-reports.js'),
  versioned(SCOPE + 'admin-members.js'),
  versioned(SCOPE + 'work.css'),
  versioned(SCOPE + 'icons/icon.svg'),
  versioned(SCOPE + 'icons/wordmark.svg'),
  versioned(SCOPE + 'icons/favicon-32.png'),
  versioned(SCOPE + 'icons/favicon-16.png'),
  versioned(SCOPE + 'icons/apple-touch-icon.png'),
  SCOPE + 'icons/icon-192.png',
  SCOPE + 'icons/icon-512.png',
  SCOPE + 'icons/icon-maskable-512.png',
];

const STATIC_EXT = /\.(?:css|js|png|svg|ico|webmanifest|woff2?)$/i;
const abs = (p) => new URL(p, self.location.href).href;

/**
 * 셸 미리 담기. 호스팅이 *.html 을 확장자 없는 주소로 넘기면(리다이렉트) 그 응답은
 * redirected 표시가 붙어 페이지 이동에 그대로 내줄 수 없다 (브라우저가 거부한다).
 * 그래서 리다이렉트를 거친 응답은 본문 · 머리글만 옮긴 새 응답으로 담는다.
 */
async function precache() {
  const cache = await caches.open(CACHE);
  await Promise.all(
    SHELL.map(async (p) => {
      const req = new Request(abs(p), { cache: 'reload' });
      const res = await fetch(req);
      if (!res.ok) throw new Error(`precache ${p}: ${res.status}`);
      const clean = res.redirected
        ? new Response(await res.blob(), {
            status: res.status,
            statusText: res.statusText,
            headers: res.headers,
          })
        : res;
      await cache.put(req, clean);
    })
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE).map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

/** 담아도 되는 응답 — 같은 출처의 온전한 200, 리다이렉트 아님, no-store · private 아님 */
function cacheable(res) {
  if (!res || res.status !== 200 || res.type !== 'basic' || res.redirected) return false;
  return !/no-store|private/i.test(res.headers.get('Cache-Control') || '');
}

async function pageNetworkFirst(event, url) {
  const key = url.origin + url.pathname; // 쿼리 · 해시는 키에 넣지 않는다
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(event.request);
    if (cacheable(res)) event.waitUntil(cache.put(key, res.clone()));
    return res;
  } catch {
    return (await cache.match(key)) || (await cache.match(abs(OFFLINE))) || Response.error();
  }
}

async function cacheFirst(event) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(event.request);
  if (hit) return hit;
  const res = await fetch(event.request);
  if (cacheable(res)) event.waitUntil(cache.put(event.request, res.clone()));
  return res;
}

async function networkFirst(event) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(event.request);
    if (cacheable(res)) event.waitUntil(cache.put(event.request, res.clone()));
    return res;
  } catch (err) {
    const hit = await cache.match(event.request);
    if (hit) return hit;
    throw err;
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(SCOPE)) return;
  if (req.headers.has('Authorization')) return;
  if (url.pathname === SCOPE + 'sw.js') return;
  // 간편 플래너(/segan/planner/ — 다른 Worker, 출입증 쿠키 · 큰 라이브러리)는 담지 않는다
  if (url.pathname.startsWith(SCOPE + 'planner/') || url.pathname === SCOPE + 'planner') return;
  // 시공사례 사진 주소(/segan/p/<id> — Pages Function, 미리보기 HTML 뒤 시공사례로 넘긴다)는 담지 않는다
  if (url.pathname.startsWith(SCOPE + 'p/')) return;

  if (req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('.html')) {
    event.respondWith(pageNetworkFirst(event, url));
    return;
  }
  if (!STATIC_EXT.test(url.pathname)) return;
  event.respondWith(url.searchParams.has('v') ? cacheFirst(event) : networkFirst(event));
});

// ── 업무 알림 (web push) ──────────────────────────────────
const PUSH_ICON = SCOPE + 'icons/icon-192.png';
const PUSH_BADGE = SCOPE + 'icons/icon-192.png';

/** 알림을 누르면 열 곳 — 같은 출처 /segan/ 안 경로만, 그 밖은 /segan/ */
function pushTarget(raw) {
  try {
    const url = new URL(typeof raw === 'string' ? raw : '', self.location.origin + SCOPE);
    if (url.origin === self.location.origin && url.pathname.startsWith(SCOPE)) {
      return url.pathname + url.search + url.hash;
    }
  } catch {
    /* 아래로 */
  }
  return SCOPE;
}

function pushMessage(event) {
  try {
    const m = event.data ? event.data.json() : null;
    return m && typeof m === 'object' && !Array.isArray(m) ? m : {};
  } catch {
    return {};
  }
}

const text = (v) => (typeof v === 'string' ? v : '');

self.addEventListener('push', (event) => {
  const m = pushMessage(event);
  const options = {
    body: text(m.body),
    icon: PUSH_ICON,
    badge: PUSH_BADGE,
    data: { url: pushTarget(m.url) },
  };
  if (text(m.tag)) options.tag = m.tag;
  event.waitUntil(self.registration.showNotification(text(m.title) || 'SEGAN', options));
});

function inApp(client) {
  try {
    const u = new URL(client.url);
    return u.origin === self.location.origin && u.pathname.startsWith(SCOPE);
  } catch {
    return false;
  }
}

async function openApp(target) {
  const href = abs(target);
  const wins = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter(
    inApp
  );
  const win = wins.find((c) => c.url === href) || wins[0];
  if (win) {
    try {
      const focused = (await win.focus()) || win;
      if (focused.url !== href) await focused.navigate(href);
      return;
    } catch {
      /* 그 창으로 못 가면 새 창으로 */
    }
  }
  await self.clients.openWindow(href);
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  event.waitUntil(openApp(pushTarget(data.url)));
});
