/* ============================================================
   segan/plans.js — 「구독」 (segan/plans.html) — 등급 넷 비교

   등급 · 도구 목록은 plans.html 에 적혀 있다 (검색 · 스크립트 없이도 보인다). 이 파일은 숫자만 채운다:
     이름 · 월 금액   payments-api GET /plans  { data: { plans: [{ id, name, price_krw }] } }
                      (segan/partner.js · billing.js 와 같은 주소 — DADAM_CONFIG.paymentsApi.url)
     월 크레딧        credit_plans (tier → monthly_credits) — partner.js 와 같은 표
     연출컷 횟수      credit_costs (action generate) — 한 번 만드는 데 드는 크레딧으로 나눈다 — make.js · pricing.html 과 같은 출처
   금액 · 크레딧을 이 파일에 적어 두지 않는다. /plans 를 못 읽으면(또는 등급 하나라도 금액이 없으면)
   금액 없이 표만 두고 「가격을 불러오지 못했습니다」를 알린다. 크레딧을 못 읽으면 그 줄만 비운다.
   Standard 는 결제 대상이 아니라 /plans 에 없다 — 「무료」는 plans.html 에 적혀 있다.

   크레딧 충전 (2026-12-03 충전 계획 4단계 — 약관 초안 제7조의2)
     payments-api GET /credit-topups/packs (공개) · GET /credit-topups (로그인) — 둘 다 읽혀야 칸을 연다.
     고객에게 열기 전(packs.open=false)에는 서버가 관리자에게만 내역을 준다 → 관리자에게만 보인다 (「본사 확인용」 표시)
     금액 고르기 → 결제 전 확인 글 · 동의 칸 → POST /credit-topups/checkout { amount_krw, agreed: true } → 토스 결제창(CARD)
     → 돌아오면 segan/pay.html 이 승인한다 (pay.js). 7일 안 · 미사용 충전분은 내역에서 「결제 취소」 (POST /credit-topups/cancel)
     그 밖의 남은 충전분은 「환불 신청」 (POST /credit-topups/refund-request — 신청만, 본사가 확인한 뒤 돌려준다 · 2026-12-03 5단계)
     금액 · 크레딧 · 환불 비율은 서버 값 그대로 — 이 파일에 적지 않는다

   가입 단추: 세 등급 모두 「결제하고 시작」 (2026-12-04 Agent 도 본사 승인 없이) — 모두 me.html#partner
   (결제 흐름은 마이페이지 팩토리 칸 segan/partner.js. 로그인이 없으면 그 화면의 로그인 안내가
   돌아올 곳에 #partner 를 붙인다 — me.js keepHashOnGate).
   ============================================================ */
/* global window, document, fetch, location, URL, URLSearchParams, history */
(function () {
  'use strict';

  var PAID = ['manager', 'expert', 'agent'];
  var TIERS = ['standard'].concat(PAID);
  var SIGNUP = 'me.html#partner';
  var PRICE_FAIL = '가격을 불러오지 못했습니다. 잠시 후 다시 확인해 주세요.';

  var $ = function (id) {
    return document.getElementById(id);
  };

  function num(n) {
    return Number(n).toLocaleString('ko-KR');
  }

  /** 월 금액 글 — 숫자가 아니면 '' (지어내지 않는다) */
  function priceText(price) {
    return typeof price === 'number' && isFinite(price) && price >= 0
      ? '월 ' + num(price) + '원'
      : '';
  }

  /** 「월 N 크레딧 · 연출컷 M회」 — 크레딧을 모르면 '', 한 번 드는 크레딧을 모르면 크레딧만 */
  function creditText(credits, cost) {
    if (typeof credits !== 'number' || !isFinite(credits) || credits < 0) return '';
    var line = '월 ' + num(credits) + ' 크레딧';
    if (typeof cost === 'number' && cost > 0)
      line += ' · 연출컷 ' + num(Math.floor(credits / cost)) + '회';
    return line;
  }

  function config() {
    return window.DADAM_CONFIG || {};
  }

  /** GET /plans → [{ id, name, price_krw }] · 못 읽으면 null */
  async function loadPlans() {
    var base = (config().paymentsApi && config().paymentsApi.url) || '';
    if (!base) return null;
    try {
      var res = await fetch(base + '/plans');
      var body = await res.json();
      var list = res.ok && body && body.data && body.data.plans;
      return Array.isArray(list) ? list : null;
    } catch {
      return null;
    }
  }

  function client() {
    try {
      var cfg = config();
      if (cfg.supabase && window.supabase) {
        return window.supabase.createClient(cfg.supabase.url, cfg.supabase.anonKey);
      }
    } catch {
      /* 크레딧 줄만 비운다 */
    }
    return null;
  }

  /** credit_plans · credit_costs — { credits: { tier: n }, cost } · 못 읽은 것은 빈 값 */
  async function loadCredits() {
    var out = { credits: {}, cost: null };
    var sb = client();
    if (!sb) return out;
    try {
      var r = await sb.from('credit_plans').select('tier, monthly_credits');
      (Array.isArray(r && r.data) ? r.data : []).forEach(function (x) {
        if (x && x.tier) out.credits[x.tier] = x.monthly_credits;
      });
    } catch {
      /* 크레딧 줄만 비운다 */
    }
    try {
      var c = await sb
        .from('credit_costs')
        .select('credits')
        .eq('action', 'generate')
        .maybeSingle();
      if (c && c.data && typeof c.data.credits === 'number') out.cost = c.data.credits;
    } catch {
      /* 횟수만 뺀다 */
    }
    return out;
  }

  function slot(attr, tier) {
    return document.querySelector('[' + attr + '="' + tier + '"]');
  }

  /** 받은 값으로 칸을 채운다 — plans 가 null 이면 금액 없이 */
  function render(plans, got) {
    var byId = {};
    (plans || []).forEach(function (p) {
      if (p && typeof p.id === 'string') byId[p.id] = p;
    });
    var missing = false;
    PAID.forEach(function (tier) {
      var p = byId[tier];
      var name = slot('data-name', tier);
      if (name && p && typeof p.name === 'string' && p.name.trim())
        name.textContent = p.name.trim();
      var text = priceText(p && p.price_krw);
      var price = slot('data-price', tier);
      if (price) price.textContent = text;
      if (!text) missing = true;
    });
    TIERS.forEach(function (tier) {
      var c = slot('data-credit', tier);
      if (c) c.textContent = creditText(got.credits[tier], got.cost);
    });
    document.querySelectorAll('[data-signup]').forEach(function (a) {
      a.setAttribute('href', SIGNUP);
    });
    var state = $('plState');
    if (state) state.textContent = missing ? PRICE_FAIL : '';
    return { missing: missing };
  }

  // ── 크레딧 충전 ─────────────────────────────────────────
  var TOPUP = {
    agree: '위 내용을 확인했고 결제에 동의합니다',
    minor: '미성년자가 법정대리인의 동의 없이 결제하면 취소할 수 있습니다.',
    notOwner: '팩토리 충전은 팩토리 대표만 할 수 있습니다. 충전한 크레딧은 팩토리 구성원이 함께 씁니다.',
    failed: '결제를 시작하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
    module: '결제창을 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.',
    empty: '아직 충전한 내역이 없습니다.',
    cancelAsk: '{won} 결제를 취소합니다. {cr} 크레딧이 빠집니다.',
    cancelled: '결제를 취소했습니다.',
    cancelFail: '취소하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
    refundAsk: '남은 {cr} 크레딧의 환불을 신청합니다. 지금 기준으로 {won}을 돌려받습니다 (본사가 확인할 때 남은 크레딧으로 다시 셉니다).',
    refundDone: '환불을 신청했습니다. 본사가 확인한 뒤 3영업일 안에 결제한 카드로 돌려드립니다.',
    refundPending: '환불 신청함 — 본사가 확인한 뒤 돌려드립니다',
    refundFail: '신청하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
    status: { paid: '사용 중', cancelled: '결제 취소', refunded: '환불', expired: '기간 끝' },
  };
  var ts = { packs: [], pick: null, session: null, base: '', cost: null, data: null, busy: false };

  /**
   * 자동충전 (2026-12-03 충전 계획 6단계 · 약관 제7조의3 · payments-api /credit-topups/auto).
   *   처음에는 꺼짐 · 기준과 금액은 미리 골라 두지 않는다 · 둘 다 고르고 카드가 있고 동의 칸을 켜야 「자동충전 켜기」.
   *   켜 둔 채 기준이나 금액을 바꿔도 다시 동의 · 끄기는 단추 한 번. 기준 크레딧 · 한 달 상한 · 금액은 서버 값.
   *   카드 등록은 토스 requestBillingAuth('CARD') → 이 화면 ?auto=card 로 돌아오면 POST /credit-topups/auto/card
   *   (돌아온 값은 주소창에서 바로 지운다 — 새로 고침으로 같은 authKey 를 다시 보내지 않게, billing.js 와 같다)
   */
  var AUTO = {
    on: '자동충전 켜짐 — 크레딧이 {t} 아래로 내려가면 {won}을 {card}로 결제합니다. 이번 달 {k} / {limit}번.',
    limitReached: '이번 달 상한에 닿아 다음 달부터 다시 충전합니다.',
    off: '자동충전 꺼짐.',
    failed: '자동충전 결제에 실패해 자동충전을 껐습니다. 카드를 확인해 주세요.',
    notOwner: '팩토리 대표가 아니어서 팩토리 자동충전을 껐습니다.',
    staff: '팩토리 자동충전은 팩토리 대표만 설정할 수 있습니다.',
    noCard: '등록한 카드 없음',
    needCard: '자동충전에 쓸 카드를 먼저 등록해 주세요.',
    terms:
      '크레딧이 {t} 아래로 내려가면 {won}을 {card}로 결제합니다. 한 달에 {limit}번까지 결제되고, 결제할 때마다 알림을 보냅니다. 구독 관리에서 언제든 끌 수 있습니다.',
    turnedOn: '자동충전을 켰습니다.',
    changed: '바꾼 내용으로 저장했습니다.',
    turnedOff: '자동충전을 껐습니다.',
    cardDone: '카드를 등록했습니다.',
    cardFail: '카드를 등록하지 못했습니다. 다시 시도해 주세요.',
    fail: '저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
  };
  var as = { data: null, th: null, amt: null, busy: false };

  function won(n) {
    var v = Number(n) || 0;
    return v % 10000 === 0 ? num(v / 10000) + '만 원' : num(v) + '원';
  }
  function pct(rate) {
    return Math.round(Number(rate) * 100) + ' %';
  }
  function day(iso) {
    var t = Date.parse(iso || '');
    if (!t) return '';
    var d = new Date(t + 9 * 3600 * 1000); // 한국 날짜
    return d.getUTCFullYear() + '. ' + (d.getUTCMonth() + 1) + '. ' + d.getUTCDate() + '.';
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  async function topupFetch(method, path, body) {
    var headers = { 'Content-Type': 'application/json' };
    if (ts.session) headers.Authorization = 'Bearer ' + ts.session.access_token;
    var res = await fetch(ts.base + path, {
      method: method,
      headers: headers,
      body: method === 'GET' ? undefined : JSON.stringify(body || {}),
    });
    var data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    return { status: res.status, ok: res.ok && !!(data && data.success), body: data || {} };
  }

  /** 결제 바로 전 확인 글 — 고른 금액의 크레딧 · 기간 · 환불 기준 (약관 초안 「충전 결제 바로 전」) */
  function termsLines(p) {
    if (!p) return [];
    return [
      won(p.amount_krw) + '(VAT 포함) · ' + num(p.credits) + ' 크레딧 · 충전한 날부터 5년 동안 씁니다.',
      '결제 후 7일 안에 이 충전분을 쓰지 않았으면 전액 취소됩니다. 그 뒤에는 남은 크레딧의 ' +
        pct(p.refund_rate) +
        '를 돌려드립니다.',
      TOPUP.minor,
    ];
  }

  function renderPacks() {
    var box = $('plPacks');
    box.textContent = '';
    ts.packs.forEach(function (p) {
      var b = el('button', 'pl-pack');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(ts.pick === p.amount_krw));
      b.setAttribute('data-amount', String(p.amount_krw));
      b.appendChild(el('span', 'pl-pack-won', won(p.amount_krw)));
      b.appendChild(el('span', 'pl-pack-cr', num(p.credits) + ' 크레딧'));
      if (ts.cost > 0) {
        var times = Math.floor(p.credits / ts.cost);
        b.appendChild(el('span', 'pl-pack-sub', '연출컷 ' + num(times) + '회'));
      }
      b.addEventListener('click', function () {
        ts.pick = p.amount_krw;
        renderPacks();
        renderTerms();
      });
      box.appendChild(b);
    });
  }

  function picked() {
    return ts.packs.filter(function (p) {
      return p.amount_krw === ts.pick;
    })[0];
  }

  function renderTerms() {
    var ul = $('plTopupTerms');
    ul.textContent = '';
    termsLines(picked()).forEach(function (line) {
      ul.appendChild(el('li', '', line));
    });
    $('plTopupBuy').disabled = ts.busy || !picked() || !$('plTopupAgree').checked;
  }

  function renderList() {
    var ul = $('plTopupList');
    ul.textContent = '';
    var items = (ts.data && ts.data.items) || [];
    if (!items.length) {
      ul.appendChild(el('li', 'pl-tu-sub', TOPUP.empty));
      return;
    }
    items.forEach(function (t) {
      var li = el('li');
      li.appendChild(el('span', '', won(t.amount_krw) + ' · ' + num(t.credits) + ' 크레딧'));
      li.appendChild(el('span', '', TOPUP.status[t.status] || t.status));
      if (t.status === 'paid') li.appendChild(el('span', '', '남은 ' + num(t.remaining)));
      if (t.cancellable && ts.data.can_buy) {
        var btn = el('button', 'in-btn', '결제 취소');
        btn.type = 'button';
        btn.addEventListener('click', function () {
          askCancel(li, t);
        });
        li.appendChild(btn);
      } else if (t.status === 'paid' && t.remaining > 0 && ts.data.can_buy) {
        if (t.refund_requested_at) {
          li.appendChild(el('span', 'pl-tu-pending', TOPUP.refundPending));
        } else {
          var rb = el('button', 'in-btn', '환불 신청');
          rb.type = 'button';
          rb.addEventListener('click', function () {
            askRefund(li, t);
          });
          li.appendChild(rb);
        }
      }
      var sub = day(t.paid_at) + (t.expires_at && t.status === 'paid' ? ' · ' + day(t.expires_at) + '까지' : '');
      if (t.refund_amount_krw != null) sub += ' · 돌려받은 금액 ' + num(t.refund_amount_krw) + '원';
      li.appendChild(el('span', 'pl-tu-sub', sub));
      ul.appendChild(li);
    });
  }

  /** 결제 취소 — 화면 안에서 한 번 더 묻는다 (알림창을 쓰지 않는다) */
  function askCancel(li, t) {
    if (li.querySelector('.pl-tu-ask')) return;
    var ask = el('div', 'pl-tu-sub pl-tu-ask');
    ask.appendChild(
      el('span', '', TOPUP.cancelAsk.replace('{won}', won(t.amount_krw)).replace('{cr}', num(t.credits)) + ' ')
    );
    var yes = el('button', 'in-btn', '취소하기');
    yes.type = 'button';
    yes.addEventListener('click', async function () {
      yes.disabled = true;
      var msg = $('plTopupMsg');
      try {
        var r = await topupFetch('POST', '/credit-topups/cancel', { id: t.id });
        msg.textContent = r.ok ? TOPUP.cancelled : r.body.message || TOPUP.cancelFail;
      } catch {
        msg.textContent = TOPUP.cancelFail;
      }
      await reloadTopups();
    });
    ask.appendChild(yes);
    li.appendChild(ask);
  }

  /** 환불 신청 — 지금 기준 금액을 보이고 한 번 더 묻는다 (신청만 — 본사가 처리한다) */
  function askRefund(li, t) {
    if (li.querySelector('.pl-tu-ask')) return;
    var ask = el('div', 'pl-tu-sub pl-tu-ask');
    ask.appendChild(
      el(
        'span',
        '',
        TOPUP.refundAsk.replace('{cr}', num(t.remaining)).replace('{won}', num(t.refund_estimate_krw || 0) + '원') + ' '
      )
    );
    var yes = el('button', 'in-btn', '신청하기');
    yes.type = 'button';
    yes.addEventListener('click', async function () {
      yes.disabled = true;
      var msg = $('plTopupMsg');
      try {
        var r = await topupFetch('POST', '/credit-topups/refund-request', { id: t.id });
        msg.textContent = r.ok ? TOPUP.refundDone : r.body.message || TOPUP.refundFail;
      } catch {
        msg.textContent = TOPUP.refundFail;
      }
      await reloadTopups();
    });
    ask.appendChild(yes);
    li.appendChild(ask);
  }

  function renderWallet(w) {
    var line = '';
    if (w && typeof w.topup === 'number') {
      line = '쓸 수 있는 충전 크레딧 ' + num(w.topup);
      if (w.topup > 0 && w.topup_expires) line += ' · 가장 먼저 끝나는 날 ' + day(w.topup_expires);
    }
    $('plTopupWallet').textContent = line;
  }

  async function loadWallet() {
    var sb = client();
    if (!sb || !ts.session) return null;
    try {
      var r = await sb.rpc('my_credit_wallet');
      return Array.isArray(r && r.data) ? r.data[0] : null;
    } catch {
      return null;
    }
  }

  async function reloadTopups() {
    var r = await topupFetch('GET', '/credit-topups');
    if (!r.ok) return false;
    ts.data = r.body.data || { items: [], can_buy: false };
    renderList();
    renderWallet(await loadWallet());
    return true;
  }

  async function buy() {
    var p = picked();
    var msg = $('plTopupMsg');
    if (!p || !$('plTopupAgree').checked) return;
    ts.busy = true;
    renderTerms();
    msg.textContent = '';
    try {
      var r = await topupFetch('POST', '/credit-topups/checkout', { amount_krw: p.amount_krw, agreed: true });
      if (!r.ok) {
        msg.textContent = r.body.message || TOPUP.failed;
        return;
      }
      var d = r.body.data || {};
      if (!d.client_key || typeof window.TossPayments !== 'function') {
        msg.textContent = TOPUP.module;
        return;
      }
      // 돌아올 곳 — 수금 결제와 같은 결과 화면 (pay.js 가 주문번호로 충전 승인을 고른다)
      await window.TossPayments(d.client_key).requestPayment('CARD', {
        amount: d.amount,
        orderId: d.order_id,
        orderName: d.order_name,
        successUrl: new URL('pay.html', location.href).href,
        failUrl: new URL('pay.html?result=fail&kind=topup', location.href).href,
      });
    } catch (e) {
      // 결제창을 닫으면(USER_CANCEL) 아무 말 없이
      if (!(e && e.code === 'USER_CANCEL')) msg.textContent = (e && e.message) || TOPUP.failed;
    } finally {
      ts.busy = false;
      renderTerms();
    }
  }

  /** 충전 칸 열기 — 충전 값을 읽고, 로그인한 사람의 내역을 서버가 주면(열었거나 관리자) 보인다 */
  async function startTopup(cost) {
    var box = $('plTopup');
    ts.base = (config().paymentsApi && config().paymentsApi.url) || '';
    if (!box || !ts.base) return false;
    ts.cost = cost;
    var shell = window.SeganShell;
    var ready = shell && shell.ready ? await shell.ready.catch(function () { return null; }) : null;
    ts.session = ready && ready.session;
    if (!ts.session) {
      // 셸이 세션을 못 넘겨주면 직접 (pay.js 와 같다)
      try {
        var sb = client();
        var got = sb && (await sb.auth.getSession());
        ts.session = got && got.data ? got.data.session : null;
      } catch {
        ts.session = null;
      }
    }
    if (!ts.session) return false;
    var packs;
    try {
      packs = await topupFetch('GET', '/credit-topups/packs');
    } catch {
      return false;
    }
    if (!packs.ok || !Array.isArray(packs.body.data && packs.body.data.packs) || !packs.body.data.packs.length) return false;
    ts.packs = packs.body.data.packs;
    var ok = false;
    try {
      ok = await reloadTopups();
    } catch {
      ok = false;
    }
    if (!ok) return false; // 열기 전 · 관리자가 아님 (403 topup_closed) — 칸을 숨긴 채로
    $('plTopupAdmin').hidden = packs.body.data.open === true;
    renderPacks();
    renderTerms();
    var buyBtn = $('plTopupBuy');
    var agree = $('plTopupAgree');
    if (!ts.data.can_buy) {
      $('plPacks').hidden = true;
      agree.closest('label').hidden = true;
      buyBtn.hidden = true;
      $('plTopupMsg').textContent = TOPUP.notOwner;
    }
    agree.addEventListener('change', renderTerms);
    buyBtn.addEventListener('click', buy);
    box.hidden = false;
    if (location.hash === '#topup') box.scrollIntoView();
    // 자동충전 칸은 충전 칸 안에서 따로 연다 (SeganPlans.autoReady → 열었는지)
    api.autoReady = startAuto().catch(function () {
      return false;
    });
    return true;
  }

  function autoCard(s) {
    return s && s.card_label ? '등록한 카드(' + s.card_label + ')' : '등록한 카드';
  }

  function autoOption(label, on, pick) {
    var b = el('button', 'pl-auto-opt', label);
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(on));
    b.addEventListener('click', pick);
    return b;
  }

  function renderAutoForm() {
    var d = as.data || {};
    var s = d.setting;
    var limit = d.month_limit;
    var th = $('plAutoThresholds');
    th.textContent = '';
    (d.thresholds || []).forEach(function (t) {
      th.appendChild(
        autoOption(num(t), as.th === t, function () {
          as.th = t;
          $('plAutoAgree').checked = false; // 고르는 것이 바뀌면 다시 동의
          renderAutoForm();
        })
      );
    });
    var am = $('plAutoAmounts');
    am.textContent = '';
    ts.packs.forEach(function (p) {
      am.appendChild(
        autoOption(won(p.amount_krw), as.amt === p.amount_krw, function () {
          as.amt = p.amount_krw;
          $('plAutoAgree').checked = false;
          renderAutoForm();
        })
      );
    });
    var ul = $('plAutoTerms');
    ul.textContent = '';
    var hasCard = !!(s && s.has_card);
    if (as.th != null && as.amt != null) {
      ul.appendChild(
        el(
          'li',
          '',
          AUTO.terms
            .replace('{t}', num(as.th))
            .replace('{won}', won(as.amt))
            .replace('{card}', autoCard(s))
            .replace('{limit}', num(limit))
        )
      );
    }
    if (!hasCard) ul.appendChild(el('li', '', AUTO.needCard));
    var on = $('plAutoOn');
    on.textContent = s && s.enabled ? '바꾼 내용으로 저장' : '자동충전 켜기';
    on.disabled = as.busy || as.th == null || as.amt == null || !hasCard || !$('plAutoAgree').checked;
    $('plAutoOff').hidden = !(s && s.enabled);
    $('plAutoOff').disabled = as.busy;
    $('plAutoCardBtn').disabled = as.busy;
  }

  function renderAuto() {
    var d = as.data || {};
    var s = d.setting;
    var state = $('plAutoState');
    if (!d.can_set) {
      state.textContent = AUTO.staff;
      $('plAutoSet').hidden = true;
      return;
    }
    if (s && s.enabled) {
      var line = AUTO.on
        .replace('{t}', num(s.threshold))
        .replace('{won}', won(s.amount_krw))
        .replace('{card}', autoCard(s))
        .replace('{k}', num(s.month_count))
        .replace('{limit}', num(s.month_limit));
      if (s.month_count >= s.month_limit) line += ' ' + AUTO.limitReached;
      state.textContent = line;
    } else {
      var why = s && s.stopped_reason === 'failed' ? AUTO.failed : s && s.stopped_reason === 'not_owner' ? AUTO.notOwner : '';
      state.textContent = AUTO.off + (why ? ' ' + why : '');
    }
    $('plAutoCard').textContent = s && s.card_label ? s.card_label : AUTO.noCard;
    $('plAutoCardBtn').textContent = s && s.has_card ? '카드 바꾸기' : '카드 등록';
    $('plAutoSet').hidden = false;
    renderAutoForm();
  }

  async function saveAuto(enabled) {
    var msg = $('plAutoMsg');
    var wasOn = !!(as.data && as.data.setting && as.data.setting.enabled);
    var body = enabled
      ? { enabled: true, threshold: as.th, amount_krw: as.amt, agreed: $('plAutoAgree').checked === true }
      : { enabled: false };
    as.busy = true;
    renderAutoForm();
    msg.textContent = '';
    try {
      var r = await topupFetch('POST', '/credit-topups/auto', body);
      if (r.ok) {
        as.data = r.body.data || as.data;
        as.th = null;
        as.amt = null;
        $('plAutoAgree').checked = false;
        msg.textContent = enabled ? (wasOn ? AUTO.changed : AUTO.turnedOn) : AUTO.turnedOff;
      } else {
        msg.textContent = r.body.message || AUTO.fail;
      }
    } catch {
      msg.textContent = AUTO.fail;
    } finally {
      as.busy = false;
      renderAuto();
    }
  }

  async function registerCard() {
    var d = as.data || {};
    var msg = $('plAutoMsg');
    if (!d.client_key || typeof window.TossPayments !== 'function') {
      msg.textContent = TOPUP.module;
      return;
    }
    try {
      // 등록이 끝나면 토스가 successUrl 에 authKey · customerKey 를 붙여 이 화면으로 돌려보낸다
      await window.TossPayments(d.client_key).requestBillingAuth('CARD', {
        customerKey: d.customer_key,
        successUrl: new URL('plans.html?auto=card', location.href).href,
        failUrl: new URL('plans.html?auto=cardfail', location.href).href,
      });
    } catch (e) {
      if (!(e && e.code === 'USER_CANCEL')) msg.textContent = (e && e.message) || AUTO.cardFail;
    }
  }

  /** 토스 카드 등록에서 돌아왔는가 — 주소창에서는 바로 지운다 */
  function cardReturn() {
    var q = new URLSearchParams(location.search);
    var auto = q.get('auto');
    if (auto !== 'card' && auto !== 'cardfail') return null;
    try {
      history.replaceState(null, '', location.pathname + '#topup');
    } catch {
      /* 주소를 못 바꿔도 등록은 한다 */
    }
    if (auto === 'card' && q.get('authKey') && q.get('customerKey')) {
      return { auth_key: q.get('authKey'), customer_key: q.get('customerKey') };
    }
    return { fail: true };
  }

  /** 자동충전 칸 열기 — 충전 칸을 연 사람에게만. 서버가 설정을 주지 않으면 숨긴 채 */
  async function startAuto() {
    var box = $('plAuto');
    if (!box) return false;
    var back = cardReturn();
    var note = '';
    if (back && back.fail) note = AUTO.cardFail;
    if (back && back.auth_key) {
      try {
        var c = await topupFetch('POST', '/credit-topups/auto/card', back);
        note = c.ok ? AUTO.cardDone : c.body.message || AUTO.cardFail;
      } catch {
        note = AUTO.cardFail;
      }
    }
    var r;
    try {
      r = await topupFetch('GET', '/credit-topups/auto');
    } catch {
      return false;
    }
    if (!r.ok || !r.body.data) return false;
    as.data = r.body.data;
    $('plAutoAgree').addEventListener('change', renderAutoForm);
    $('plAutoOn').addEventListener('click', function () {
      saveAuto(true);
    });
    $('plAutoOff').addEventListener('click', function () {
      saveAuto(false);
    });
    $('plAutoCardBtn').addEventListener('click', registerCard);
    renderAuto();
    $('plAutoMsg').textContent = note;
    box.hidden = false;
    if (back) $('plTopup').scrollIntoView();
    return true;
  }

  async function start() {
    if (!$('plTiers')) return null;
    var got = await Promise.all([loadPlans(), loadCredits()]);
    var out = render(got[0], got[1]);
    // 충전 칸은 따로 — 등급 표는 기다리지 않는다 (SeganPlans.topupReady → 칸을 열었는지)
    api.topupReady = startTopup(got[1].cost).catch(function () {
      return false;
    });
    return out;
  }

  var api = {
    PAID: PAID,
    SIGNUP: SIGNUP,
    PRICE_FAIL: PRICE_FAIL,
    priceText: priceText,
    creditText: creditText,
    render: render,
    TOPUP: TOPUP,
    AUTO: AUTO,
    termsLines: termsLines,
  };
  window.SeganPlans = api;
  api.ready = new Promise(function (resolve) {
    var go = function () {
      start().then(resolve, function () {
        resolve(null);
      });
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go);
    else go();
  });
})();
