/* ============================================================
   segan/settings.js — 「설정」 화면 (segan/settings.html — 내 정보 › 설정 · 프로필 · 탈퇴)

   사이트 mypage.html 의 「계정 정보」 · 「프로필 수정」 · 「회원탈퇴」를 그대로 옮겼다. 새 규칙을 만들지 않는다.
     계정 정보   로그인 계정의 user_metadata (mypage.html loadUserProfile)
                 이름 = name · full_name · 이메일 앞부분, 연락처 · 거주지역(sido gugun)은 없으면 「미등록」,
                 가입일 = 계정 created_at
     프로필 수정 이름(필수) · 연락처 · 거주지역 시/도 · 시/군/구 (mypage.html submitEditProfile)
                 목록은 segan/regions.js — mypage.html gugunData 와 같은 목록이다 (시험이 본다)
                 auth.updateUser({ data }) 로 저장하고 profiles 도 같은 값으로 고친다 (profiles 실패는 넘긴다)
     로그인      카카오 · 구글 — 계정의 app_metadata.providers(없으면 provider)를 「카카오 · 구글」로 적는다.
                 2026-11-23 이메일 · 비밀번호 로그인을 없앴다 — 비밀번호 칸은 없다. 옛 이메일 가입이면 「이메일(예전 가입)」
     회원탈퇴    지우는 것 · 남는 것 안내 + 확인 문구 「탈퇴합니다」를 그대로 적어야 단추가 열린다 (mypage.html submitWithdraw)
                 account-api POST /delete (본인 토큰만 — 대상 id 를 보내지 않는다, 보내면 남의 계정을 지목할 수 있다).
                 되면 남은 세션을 지우고 앱 첫 화면으로 간다
                 창을 열 때 GET /delete/check 로 먼저 묻는다 (2026-12-09 대표님). 못 읽어도 탈퇴는 막지 않는다 —
                 서버가 같은 판정으로 409 를 주고, 그 답(code · close · credits)으로 같은 칸을 그린다:
                   하나뿐인 대표 · 다른 구성원 있음(sole_owner) → 「내 팩토리」에서 대표를 넘긴 뒤 (링크, 단추 잠금)
                   남이 결제한 구독이 살아 있음(subscription_live) → 구독 관리로 (링크, 단추 잠금)
                   내 카드로 결제하는 팩토리 구독이 남음(subscription_holder — 대표를 넘긴 옛 대표) → 글만 (단추 잠금)
                   혼자 · 정지 · 해지된 팩토리(close)            → 함께 닫힌다는 안내 + 확인 칸 → 본문 close_company: true
                   남은 유료 충전 크레딧(credits)                → 남은 양 · 환불 예상 금액 + 「환불 신청하고 탈퇴」|「환불 없이 탈퇴」
                     환불 신청은 payments-api 의 기존 길 그대로 — 7일 안 · 미사용은 POST /credit-topups/cancel(바로 전액 취소),
                     그 밖은 POST /credit-topups/refund-request(본사가 처리). 금액은 서버(DB topup_refund_quote)가 센 값만 보인다
                     → 본문 credits: 'refund' | 'forfeit'

   로그인 · 탭 · 로그인 안내는 segan/shell.js 가 맡는다 (data-tab="me" — 내 정보 탭 안의 화면).
   로그인 안내의 돌아올 곳만 이 화면(segan/settings.html)으로 바꾼다.
   ============================================================ */
/* global window, document, location, fetch */
(function () {
  'use strict';

  var WITHDRAW_WORD = '탈퇴합니다'; // mypage.html WITHDRAW_WORD
  var LOGIN_PAGE = '../login.html';
  var SELF = 'segan/settings.html';
  var HOME = './'; // 탈퇴 뒤 — 앱 첫 화면 (mypage.html 은 사이트 첫 화면)
  var ASSISTANT_MEMO = 'segan.assistant.on.'; // segan/shell.js 의 비서 탭 기억 — 로그아웃처럼 지운다
  var TEXT = {
    none: '미등록',
    marketingOn: '{d} 받기로 했습니다.',
    marketingOff: '{d} 받지 않기로 했습니다.',
    marketingNever: '받지 않고 있습니다.',
    marketingLoadFail: '설정을 불러오지 못했습니다.',
    marketingSaveFail: '바꾸지 못했습니다. 잠시 뒤 다시 눌러 주세요.',
    photoLearnOn: '{d} 동의했습니다. 새로 만드는 연출컷부터 학습 허용이 켜진 채로 만들어집니다.',
    photoLearnOff: '{d} 껐습니다. 지금까지 만든 연출컷의 학습 허용도 함께 껐습니다.',
    photoLearnNever: '동의하지 않았습니다.',
    photoLearnSaveFail: '바꾸지 못했습니다. 잠시 뒤 다시 눌러 주세요.',
    photoLearnPartFail: '동의는 껐지만 지난 연출컷의 학습 허용을 끄지 못했습니다. 아래 「모두 끄기」를 눌러 주세요.',
    learnLeft: '연출컷 {n}개에 학습 허용이 남아 있습니다',
    learnLeftDone: '연출컷 {n}개의 학습 허용을 껐습니다',
    learnLeftFail: '끄지 못했습니다. 잠시 뒤 다시 눌러 주세요.',
    nameRequired: '이름을 입력해주세요.',
    saved: '프로필이 수정되었습니다.',
    saveFail: '프로필 수정 중 오류가 발생했습니다: ',
    wordMismatch: '확인 문구가 일치하지 않습니다.',
    working: '처리 중…',
    expired: '로그인이 만료되었습니다. 다시 로그인해 주세요.',
    noApi: '탈퇴 기능을 사용할 수 없습니다.',
    withdrawFail: '탈퇴 처리에 실패했습니다.',
    // 탈퇴 판정 (2026-12-09 대표님) — 막힌 까닭의 글은 서버가 준다 (account-api GATE_ERRORS)
    toPartner: '내 팩토리에서 대표 넘기기',
    toBilling: '구독 관리로 가기',
    closeOne: '탈퇴하면 팩토리 「{name}」도 함께 닫힙니다.',
    closeMembers: ' 남은 구성원 {n}명은 팩토리에서 나가게 됩니다.',
    closeSub: ' 이용 중인 팩토리 구독도 함께 끝납니다.',
    closeKeep: ' 팩토리의 프로젝트 · 수주 · 장부 기록은 지워지지 않고 보관됩니다.',
    needClose: '팩토리가 함께 닫히는 것을 확인해 주세요.',
    credits: '남은 충전 크레딧이 {n} 있습니다. 지금 환불을 신청하면 {won}을 결제한 카드로 돌려받습니다.',
    creditsCompany: '남은 충전 크레딧(팩토리 충전분 포함)이 {n} 있습니다. 지금 환불을 신청하면 {won}을 결제한 카드로 돌려받습니다.',
    creditsRequested: '남은 충전 크레딧 {n}의 환불을 이미 신청했습니다. 탈퇴한 뒤에도 본사가 확인해 결제한 카드로 돌려드립니다.',
    creditsNote:
      '환불은 본사가 확인한 뒤 3영업일 안에 결제한 카드로 돌려드립니다. 결제한 지 7일이 안 됐고 쓰지 않은 충전분은 바로 결제가 취소됩니다.',
    forfeit: '환불 없이 탈퇴 — 남은 충전 크레딧 {n}이 사라집니다',
    needCredits: '남은 충전 크레딧을 환불 신청할지 골라 주세요.',
    refunding: '환불을 신청하는 중…',
    refundFail: '환불을 신청하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
  };
  var BLOCK_CODES = ['sole_owner', 'sole_owner_hq', 'subscription_live', 'subscription_holder']; // 탈퇴를 막는 판정 (서버 409 code)
  var PARTNER_PAGE = 'me.html#partner'; // 내 팩토리 (segan/partner.js) — 직원 화면이 없는 등급은 여기서 대표를 넘긴다
  var STAFF_PAGE = 'me.html#staff'; // 인사 › 직원 — Agent 팩토리의 구성원 줄 (account-api STAFF_TOOL_PLANS)
  var BILLING_PAGE = 'billing.html'; // 구독 관리 (segan/billing.html)
  // 로그인 수단 이름 — 고정 목록에서만 (모르는 값은 적지 않는다)
  var PROVIDER_KO = { kakao: '카카오', google: '구글', email: '이메일(예전 가입)' };

  // learnLeft — 학습 허용이 켜진 내 연출컷 수. 화면이 열릴 때 한 번 센다 (못 세면 null — 줄을 그리지 않는다)
  // gate — 탈퇴 판정 { blocked, close, credits } (GET /delete/check 또는 POST /delete 의 409). 모르면 null
  var S = { sb: null, session: null, user: null, saving: false, learnLeft: null, gate: null, gateSeq: 0, busy: false };

  var $ = function (id) {
    return document.getElementById(id);
  };

  // ── 계정 정보 ──────────────────────────────────────────
  function metaOf(user) {
    return (user && user.user_metadata) || {};
  }

  /** 이름 — mypage.html 과 같은 차례: name · full_name · 이메일 앞부분 */
  function nameOf(user) {
    var meta = metaOf(user);
    return meta.name || meta.full_name || String((user && user.email) || '').split('@')[0];
  }

  /** 거주지역 — 시/도 · 시/군구가 다 있으면 「시/도 시/군/구」, 시/도만 있으면 그것, 없으면 「미등록」 */
  function placeOf(meta) {
    return meta.sido && meta.gugun ? meta.sido + ' ' + meta.gugun : meta.sido || TEXT.none;
  }

  /** 가입일 — 「2026년 11월 7일」 (mypage.html 과 같은 ko-KR 긴 날짜) */
  function joinedOf(iso) {
    var d = new Date(iso);
    if (!iso || isNaN(d)) return '-';
    return d.toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });
  }

  /** 로그인 수단 — 「카카오 · 구글」, 모르면 「-」 */
  function loginOf(user) {
    var app = (user && user.app_metadata) || {};
    var list =
      Array.isArray(app.providers) && app.providers.length ? app.providers : [app.provider];
    var names = [];
    list.forEach(function (p) {
      var ko = PROVIDER_KO[p];
      if (ko && names.indexOf(ko) < 0) names.push(ko);
    });
    return names.join(' · ') || '-';
  }

  function renderInfo(user, meta) {
    var m = meta || metaOf(user);
    $('stName').textContent = meta ? meta.name : nameOf(user);
    $('stEmail').textContent = (user && user.email) || '-';
    $('stLogin').textContent = loginOf(user);
    $('stPhone').textContent = m.phone || TEXT.none;
    $('stPlace').textContent = placeOf(m);
    $('stJoined').textContent = joinedOf(user && user.created_at);
  }

  // ── 거주지역 고르기 ────────────────────────────────────
  function option(value, label) {
    var o = document.createElement('option');
    o.value = value;
    o.textContent = label;
    return o;
  }

  function fillSido(selected) {
    var R = window.SeganRegions || {};
    var sel = $('stEditSido');
    sel.textContent = '';
    sel.appendChild(option('', '선택하세요'));
    Object.keys(R).forEach(function (s) {
      sel.appendChild(option(s, s));
    });
    sel.value = R[selected] ? selected : '';
  }

  /** 시/군/구 — 시/도를 고르기 전에는 안내 한 줄만 (mypage.html updateGugun) */
  function fillGugun(selected) {
    var R = window.SeganRegions || {};
    var list = R[$('stEditSido').value] || null;
    var sel = $('stEditGugun');
    sel.textContent = '';
    if (!list) {
      sel.appendChild(option('', '시/도를 먼저 선택하세요'));
      return;
    }
    sel.appendChild(option('', '선택하세요'));
    list.forEach(function (g) {
      sel.appendChild(option(g, g));
    });
    sel.value = list.indexOf(selected) >= 0 ? selected : '';
  }

  // ── 프로필 수정 ────────────────────────────────────────
  function editError(msg) {
    $('stEditError').textContent = msg || '';
    $('stEditError').hidden = !msg;
  }

  function openEdit() {
    var meta = metaOf(S.user);
    $('stEditName').value = meta.name || meta.full_name || '';
    $('stEditPhone').value = meta.phone || '';
    fillSido(meta.sido || '');
    fillGugun(meta.gugun || '');
    editError('');
    $('stEditDone').hidden = true;
    $('stEditForm').hidden = false;
    $('stEditOpen').hidden = true;
  }

  function closeEdit() {
    $('stEditForm').hidden = true;
    $('stEditOpen').hidden = false;
    editError('');
  }

  async function saveEdit(e) {
    if (e) e.preventDefault();
    if (S.saving) return;
    var name = $('stEditName').value.trim();
    var phone = $('stEditPhone').value.trim();
    var sido = $('stEditSido').value;
    var gugun = $('stEditGugun').value;
    if (!name) return editError(TEXT.nameRequired);
    editError('');
    S.saving = true;
    $('stEditSave').disabled = true;
    try {
      // 1. 로그인 계정의 user_metadata
      var r = await S.sb.auth.updateUser({
        data: { name: name, phone: phone, sido: sido, gugun: gugun },
      });
      if (r && r.error) throw r.error;
      // 2. profiles 도 같은 값으로 (실패해도 넘긴다 — mypage.html 과 같다)
      try {
        await S.sb
          .from('profiles')
          .update({
            name: name,
            phone: phone,
            sido: sido,
            gugun: gugun,
            updated_at: new Date().toISOString(),
          })
          .eq('id', S.user.id);
      } catch {
        /* profiles 고치기는 건너뛴다 */
      }
      // 세션을 다시 읽어 바뀐 계정 정보를 쓴다
      try {
        var g = await S.sb.auth.getSession();
        var session = g && g.data ? g.data.session : null;
        if (session && session.user) {
          S.session = session;
          S.user = session.user;
        }
      } catch {
        /* 못 읽으면 적은 값으로 보인다 */
      }
      closeEdit();
      renderInfo(S.user, { name: name, phone: phone, sido: sido, gugun: gugun });
      $('stEditDone').hidden = false;
    } catch (err) {
      editError(TEXT.saveFail + ((err && err.message) || ''));
    }
    S.saving = false;
    $('stEditSave').disabled = false;
  }

  // ── 혜택 · 새 소식 받기 (마케팅 수신) ─────────────────────
  function dayOf(iso) {
    var d = iso ? new Date(iso) : null;
    if (!d || isNaN(d.getTime())) return '';
    return d.getFullYear() + '. ' + (d.getMonth() + 1) + '. ' + d.getDate() + '.';
  }

  function renderMarketing(row) {
    var on = !!(row && row.marketing_agreed_at);
    $('stMarketing').checked = on;
    var day = on ? dayOf(row.marketing_agreed_at) : dayOf(row && row.marketing_withdrawn_at);
    $('stMarketingState').textContent = on
      ? TEXT.marketingOn.replace('{d}', day)
      : day
        ? TEXT.marketingOff.replace('{d}', day)
        : TEXT.marketingNever;
  }

  async function loadMarketing() {
    try {
      var q = await S.sb
        .from('profiles')
        .select('marketing_agreed_at, marketing_withdrawn_at')
        .eq('id', S.user.id)
        .maybeSingle();
      if (q.error) throw q.error;
      S.marketing = q.data || {};
      renderMarketing(S.marketing);
      $('stMarketing').disabled = false;
    } catch {
      $('stMarketingState').textContent = TEXT.marketingLoadFail;
    }
  }

  async function saveMarketing() {
    var box = $('stMarketing');
    var on = box.checked;
    var now = new Date().toISOString();
    var patch = on ? { marketing_agreed_at: now } : { marketing_agreed_at: null, marketing_withdrawn_at: now };
    box.disabled = true;
    try {
      var r = await S.sb.from('profiles').update(patch).eq('id', S.user.id).select('id');
      if (r.error || !r.data || !r.data.length) throw new Error('no row');
      S.marketing = Object.assign({}, S.marketing, patch);
      renderMarketing(S.marketing);
    } catch {
      box.checked = !on;
      $('stMarketingState').textContent = TEXT.marketingSaveFail;
    }
    box.disabled = false;
  }

  // ── 사진 AI 학습 · 품질 검증 (2026-12-02 대표님 · DB 0087) ─────────
  function renderPhotoLearn(row) {
    var on = !!(row && row.photo_learn_agreed_at);
    $('stPhotoLearn').checked = on;
    var day = on ? dayOf(row.photo_learn_agreed_at) : dayOf(row && row.photo_learn_withdrawn_at);
    $('stPhotoLearnState').textContent = on
      ? TEXT.photoLearnOn.replace('{d}', day)
      : day
        ? TEXT.photoLearnOff.replace('{d}', day)
        : TEXT.photoLearnNever;
  }

  /** 칸을 못 읽으면(DB 적용 전 · 끊김) 구역을 감춘 채로 둔다 — 다른 설정을 막지 않는다 */
  async function loadPhotoLearn() {
    try {
      var q = await S.sb
        .from('profiles')
        .select('photo_learn_agreed_at, photo_learn_withdrawn_at')
        .eq('id', S.user.id)
        .maybeSingle();
      if (q.error) throw q.error;
      S.photoLearn = q.data || {};
      renderPhotoLearn(S.photoLearn);
      $('stPhotoLearn').disabled = false;
      $('stPhotoLearnBox').hidden = false;
      renderLearnLeft();
    } catch {
      /* 감춘 채로 */
    }
  }

  async function savePhotoLearn() {
    var box = $('stPhotoLearn');
    var on = box.checked;
    var now = new Date().toISOString();
    var patch = on ? { photo_learn_agreed_at: now } : { photo_learn_agreed_at: null, photo_learn_withdrawn_at: now };
    box.disabled = true;
    learnLeftNote('', '');
    try {
      var r = await S.sb.from('profiles').update(patch).eq('id', S.user.id).select('id');
      if (r.error || !r.data || !r.data.length) throw new Error('no row');
      S.photoLearn = Object.assign({}, S.photoLearn, patch);
      renderPhotoLearn(S.photoLearn);
      // 끄면 지금까지 켜 둔 연출컷도 끈다 (약관 11조 「철회하면 학습 자료에서 뺍니다」). 켤 때는 지난 연출컷을 건드리지 않는다
      if (!on) {
        var g = await learnOffAll();
        if (g && g.error) $('stPhotoLearnState').textContent = TEXT.photoLearnPartFail;
        else S.learnLeft = 0; // 다 껐다 — 남은 것이 없다. 끄지 못했으면 열 때 센 수 그대로 「모두 끄기」 줄이 보인다
      }
    } catch {
      box.checked = !on;
      $('stPhotoLearnState').textContent = TEXT.photoLearnSaveFail;
    }
    box.disabled = false;
    renderLearnLeft();
  }

  // ── 연출컷에 남은 학습 허용 — 「모두 끄기」 (2026-12-07 대표님: 연출컷 결과 화면의 「AI 학습」 단추를 뺐다) ──
  // 동의는 꺼져 있는데 예전에 연출컷마다 켠 허용이 남은 경우만을 위한 줄이다. 동의가 켜진 동안에는 그리지 않는다 —
  // 그때 끄면 지난 것만 꺼지고 새로 만드는 것은 동의에 따라 다시 켜진 채 만들어져 헷갈린다 (동의를 끄면 지난 것도 같이 꺼진다).

  /**
   * 내 연출컷의 학습 허용을 모두 끈다 — 동의를 끌 때와 「모두 끄기」가 같이 쓰는 하나뿐인 길.
   * generations 에서 user_id = 나 · consent_training = true 인 줄을 false 로 (RLS generations_update_own).
   * 던지지 않는다: 끊기면 { error } 로 돌려준다
   */
  async function learnOffAll() {
    try {
      return await S.sb
        .from('generations')
        .update({ consent_training: false })
        .eq('user_id', S.user.id)
        .eq('consent_training', true);
    } catch (e) {
      return { error: e };
    }
  }

  /** 줄 아래 글 — 끄지 못함(줄 안, 다시 누를 수 있다) · 껐음(줄이 사라진 자리) */
  function learnLeftNote(error, done) {
    if (!$('stLearnLeft')) return;
    $('stLearnLeftError').textContent = error;
    $('stLearnLeftError').hidden = !error;
    $('stLearnLeftDone').textContent = done;
    $('stLearnLeftDone').hidden = !done;
  }

  function renderLearnLeft() {
    if (!$('stLearnLeft')) return;
    var consentOff = !!S.photoLearn && !S.photoLearn.photo_learn_agreed_at;
    var n = S.learnLeft;
    var show = consentOff && typeof n === 'number' && n >= 1;
    $('stLearnLeft').hidden = !show;
    if (show) $('stLearnLeftText').textContent = TEXT.learnLeft.replace('{n}', String(n));
  }

  /** 화면이 열릴 때 한 번 센다 (동의를 끌 때와 같은 조건 — 내 것 · 켜진 것). 못 세면 줄 없이 */
  async function loadLearnLeft() {
    try {
      var q = await S.sb
        .from('generations')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', S.user.id)
        .eq('consent_training', true);
      if (!q || q.error || typeof q.count !== 'number') throw new Error('no count');
      S.learnLeft = q.count;
    } catch {
      S.learnLeft = null;
    }
    renderLearnLeft();
  }

  async function learnLeftOff() {
    var btn = $('stLearnLeftOff');
    var n = S.learnLeft;
    if (btn.disabled || !(typeof n === 'number' && n >= 1)) return;
    btn.disabled = true;
    learnLeftNote('', '');
    var res = await learnOffAll();
    btn.disabled = false;
    if (res && res.error) {
      learnLeftNote(TEXT.learnLeftFail, ''); // 줄 · 단추는 그대로 — 다시 누를 수 있다
      return;
    }
    S.learnLeft = 0;
    renderLearnLeft();
    // 「동의는 껐지만 … 끄지 못했습니다」가 남아 있었다면 지금 상태(껐습니다)로 고쳐 적는다
    if ($('stPhotoLearnState').textContent === TEXT.photoLearnPartFail) renderPhotoLearn(S.photoLearn);
    learnLeftNote('', TEXT.learnLeftDone.replace('{n}', String(n)));
    $('stLearnLeftDone').focus(); // 단추가 사라진 자리 — 초점을 잃지 않게
  }

  // ── 회원탈퇴 ───────────────────────────────────────────
  function withdrawStatus(msg) {
    $('stWithdrawStatus').textContent = msg || '';
    $('stWithdrawStatus').hidden = !msg;
  }

  function num(n) {
    return (Number(n) || 0).toLocaleString('ko-KR');
  }

  function won(n) {
    return num(n) + '원';
  }

  function accountBase() {
    var cfg = window.DADAM_CONFIG || {};
    return (cfg.accountApi && cfg.accountApi.url) || '';
  }

  function paymentsBase() {
    var cfg = window.DADAM_CONFIG || {};
    return (cfg.paymentsApi && cfg.paymentsApi.url) || '';
  }

  /** 서버가 준 판정을 화면이 쓰는 모양으로 — 모르는 값은 버린다 */
  function gateOf(d) {
    var x = d && typeof d === 'object' ? d : {};
    var b = x.blocked && typeof x.blocked === 'object' && typeof x.blocked.code === 'string' ? x.blocked : null;
    var c = x.credits && typeof x.credits === 'object' ? x.credits : {};
    return {
      blocked: b ? { code: b.code, error: String(b.error || ''), plan: b.plan || null } : null,
      close: (Array.isArray(x.close) ? x.close : []).filter(function (k) {
        return k && typeof k === 'object';
      }),
      credits: {
        credits: Number(c.credits) || 0,
        refund_krw: Number(c.refund_krw) || 0,
        items: (Array.isArray(c.items) ? c.items : []).filter(function (i) {
          return i && typeof i.id === 'string';
        }),
      },
    };
  }

  function creditItems() {
    return S.gate ? S.gate.credits.items : [];
  }

  /** 환불을 아직 신청하지 않은 충전분 */
  function creditsOpen() {
    return creditItems().filter(function (i) {
      return !i.requested;
    });
  }

  /** 고른 것 — 'refund' | 'forfeit' | ''. 모두 이미 신청했으면 고를 것 없이 'refund' */
  function creditChoice() {
    if (!creditItems().length) return '';
    if (!creditsOpen().length) return 'refund';
    if ($('stWithdrawRefund').checked) return 'refund';
    return $('stWithdrawForfeit').checked ? 'forfeit' : '';
  }

  /** 탈퇴 단추 — 확인 문구 · 막힘 없음 · 팩토리 닫기 확인 · 크레딧 고르기가 다 돼야 열린다 */
  function updateWithdrawBtn() {
    var g = S.gate;
    var ok = $('stWithdrawInput').value.trim() === WITHDRAW_WORD && !S.busy;
    if (g && g.blocked) ok = false;
    if (g && g.close.length && !$('stWithdrawCloseOk').checked) ok = false;
    if (g && g.credits.items.length && !creditChoice()) ok = false;
    $('stWithdrawBtn').disabled = !ok;
  }

  function renderGate() {
    var g = S.gate || { blocked: null, close: [], credits: { credits: 0, refund_krw: 0, items: [] } };
    // 막힘 — 글은 서버 것, 갈 곳만 여기서
    var b = g.blocked;
    $('stWithdrawBlock').hidden = !b;
    $('stWithdrawBlockText').textContent = b ? b.error : '';
    var link = $('stWithdrawBlockLink');
    var to =
      b && b.code === 'sole_owner'
        ? [b.plan === 'agent' ? STAFF_PAGE : PARTNER_PAGE, TEXT.toPartner]
        : b && b.code === 'subscription_live'
          ? [BILLING_PAGE, TEXT.toBilling]
          : null;
    link.hidden = !to;
    if (to) {
      link.setAttribute('href', to[0]);
      link.textContent = to[1];
    }
    $('stWithdrawAsk').hidden = !!b;
    $('stWithdrawInput').disabled = !!b;

    // 함께 닫히는 팩토리
    $('stWithdrawClose').hidden = !!b || !g.close.length;
    $('stWithdrawCloseText').textContent = g.close
      .map(function (c) {
        return (
          TEXT.closeOne.replace('{name}', String(c.name || '')) +
          (Number(c.members) > 0 ? TEXT.closeMembers.replace('{n}', num(c.members)) : '') +
          (c.subscription === true ? TEXT.closeSub : '') +
          TEXT.closeKeep
        );
      })
      .join(' ');

    // 남은 유료 충전 크레딧
    var items = g.credits.items;
    var open = creditsOpen();
    $('stWithdrawCredits').hidden = !!b || !items.length;
    var company = items.some(function (i) {
      return i.scope === 'company';
    });
    $('stWithdrawCreditsText').textContent = (
      !open.length ? TEXT.creditsRequested : company ? TEXT.creditsCompany : TEXT.credits
    )
      .replace('{n}', num(g.credits.credits))
      .replace('{won}', won(g.credits.refund_krw));
    $('stWithdrawCreditsPick').hidden = !open.length;
    $('stWithdrawForfeitText').textContent = TEXT.forfeit.replace('{n}', num(g.credits.credits));
    $('stWithdrawCreditsNote').textContent = open.length ? TEXT.creditsNote : '';
    $('stWithdrawCreditsNote').hidden = !open.length;
    updateWithdrawBtn();
  }

  function setGate(d) {
    S.gate = gateOf(d);
    renderGate();
  }

  /** 탈퇴 창을 열 때 묻는다. 못 읽으면 그대로 둔다 — 서버가 탈퇴 때 같은 판정으로 막는다 */
  async function loadGate() {
    var seq = ++S.gateSeq;
    var base = accountBase();
    if (!base) return;
    try {
      var res = await fetch(base + '/delete/check', {
        method: 'GET',
        headers: { Authorization: 'Bearer ' + S.session.access_token },
        cache: 'no-store',
      });
      var body = await res.json().catch(function () {
        return null;
      });
      if (seq !== S.gateSeq || !res.ok || !body || body.success !== true) return;
      setGate(body.data);
    } catch {
      /* 못 읽음 — 서버가 막는다 */
    }
  }

  function openWithdraw() {
    $('stWithdrawInput').value = '';
    $('stWithdrawCloseOk').checked = false;
    $('stWithdrawRefund').checked = false;
    $('stWithdrawForfeit').checked = false;
    withdrawStatus('');
    S.gate = null;
    S.busy = false;
    renderGate();
    $('stWithdraw').hidden = false;
    $('stWithdrawOpen').hidden = true;
    return loadGate();
  }

  function closeWithdraw() {
    S.gateSeq += 1; // 늦게 온 답을 그리지 않는다
    $('stWithdraw').hidden = true;
    $('stWithdrawOpen').hidden = false;
  }

  /** payments-api 한 번 — { ok, code } */
  async function payPost(path, token, id) {
    try {
      var res = await fetch(paymentsBase() + path, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: id }),
      });
      var body = await res.json().catch(function () {
        return null;
      });
      return { ok: res.ok && !!body && body.success === true, code: (body && body.code) || '' };
    } catch {
      return { ok: false, code: '' };
    }
  }

  /**
   * 남은 충전분마다 환불을 건다 — 기존 길 그대로 (새 셈법 없음).
   *   7일 안 · 미사용(full_cancel) → 결제 취소(바로 전액), 그 밖 → 환불 신청(본사가 처리).
   *   그사이 7일이 지났거나(not_cancellable) 아직 7일 안이면(use_cancel) 다른 길로 한 번 더. 이미 끝난 충전분(not_refundable)은 넘어간다.
   *   하나라도 못 걸면 던진다 — 탈퇴하지 않는다 (건 것은 그대로 남아 다시 누르면 이어 간다).
   */
  async function requestRefunds(token) {
    if (!paymentsBase()) throw new Error(TEXT.refundFail);
    var CANCEL = '/credit-topups/cancel';
    var REQUEST = '/credit-topups/refund-request';
    var list = creditsOpen();
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      var r = await payPost(it.full_cancel ? CANCEL : REQUEST, token, it.id);
      if (!r.ok && r.code === 'use_cancel') r = await payPost(CANCEL, token, it.id);
      else if (!r.ok && r.code === 'not_cancellable') r = await payPost(REQUEST, token, it.id);
      if (!r.ok && r.code !== 'not_refundable') throw new Error(TEXT.refundFail);
      it.requested = true;
    }
  }

  /** 로그아웃과 같은 정리 — 이 기기에 남은 판정 기억을 지운다 (segan/shell.js 로그아웃) */
  function forgetCaches() {
    try {
      if (window.AdminAccess && window.AdminAccess.clearCache) window.AdminAccess.clearCache();
      if (window.DetailDesignAccess && window.DetailDesignAccess.clearCache)
        window.DetailDesignAccess.clearCache();
      for (var i = window.sessionStorage.length - 1; i >= 0; i--) {
        var k = window.sessionStorage.key(i);
        if (k && k.indexOf(ASSISTANT_MEMO) === 0) window.sessionStorage.removeItem(k);
      }
    } catch {
      /* noop */
    }
  }

  async function submitWithdraw() {
    var btn = $('stWithdrawBtn');
    if ($('stWithdrawInput').value.trim() !== WITHDRAW_WORD) {
      withdrawStatus(TEXT.wordMismatch);
      return;
    }
    if (S.busy) return;
    var gate = S.gate;
    if (gate && gate.blocked) return;
    if (gate && gate.close.length && !$('stWithdrawCloseOk').checked) return withdrawStatus(TEXT.needClose);
    var choice = creditChoice();
    if (gate && gate.credits.items.length && !choice) return withdrawStatus(TEXT.needCredits);
    S.busy = true;
    btn.disabled = true;
    withdrawStatus(TEXT.working);
    try {
      var g = await S.sb.auth.getSession();
      var session = g && g.data ? g.data.session : null;
      if (!session) throw new Error(TEXT.expired);

      var base = accountBase();
      if (!base) throw new Error(TEXT.noApi);

      // 환불 신청을 먼저 — 계정을 지운 뒤에는 신청할 수 없다
      if (choice === 'refund' && creditsOpen().length) {
        withdrawStatus(TEXT.refunding);
        await requestRefunds(session.access_token);
        withdrawStatus(TEXT.working);
      }

      // 확인한 것만 싣는다 — 실을 것이 없으면 본문 없이 (지금까지와 같다)
      var flags = {};
      if (gate && gate.close.length) flags.close_company = true;
      if (choice) flags.credits = choice;
      var headers = { Authorization: 'Bearer ' + session.access_token };
      var init = { method: 'POST', headers: headers };
      if (Object.keys(flags).length) {
        headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(flags);
      }
      var res = await fetch(base + '/delete', init);
      var body = await res.json().catch(function () {
        return {};
      });
      if (!res.ok || !body || !body.success) {
        // 서버 판정에 걸렸다 — 그 답으로 안내 · 확인 칸을 그린다 (창을 열 때 못 읽었거나 그사이 바뀐 것)
        var code = res.status === 409 && body ? body.code : '';
        var next = gateOf(S.gate || {});
        var known = true;
        if (BLOCK_CODES.indexOf(code) >= 0)
          next.blocked = { code: code, error: String(body.error || ''), plan: body.plan || null };
        else if (code === 'company_close') next.close = gateOf({ close: body.close }).close;
        else if (code === 'paid_credits' || code === 'refund_not_requested')
          next.credits = gateOf({ credits: body.credits }).credits;
        else known = false;
        if (known) {
          S.busy = false;
          S.gate = next;
          renderGate();
          return withdrawStatus(
            code === 'company_close' ? TEXT.needClose : code === 'paid_credits' ? TEXT.needCredits : String(body.error || '')
          );
        }
        throw new Error((body && body.error) || TEXT.withdrawFail);
      }

      // 계정이 사라졌으므로 남은 세션도 지우고 첫 화면으로
      try {
        await S.sb.auth.signOut();
      } catch {
        /* 그래도 간다 */
      }
      forgetCaches();
      api.go(HOME);
    } catch (err) {
      S.busy = false;
      renderGate(); // 걸어 둔 환불 신청이 있으면 그 상태로 다시 그린다 (단추도 여기서 연다)
      withdrawStatus((err && err.message) || TEXT.withdrawFail);
    }
  }

  // ── 시작 ───────────────────────────────────────────────
  function bind() {
    $('stEditOpen').addEventListener('click', openEdit);
    $('stEditCancel').addEventListener('click', closeEdit);
    $('stEditForm').addEventListener('submit', saveEdit);
    $('stEditSido').addEventListener('change', function () {
      fillGugun('');
    });
    $('stWithdrawOpen').addEventListener('click', openWithdraw);
    $('stWithdrawCancel').addEventListener('click', closeWithdraw);
    $('stWithdrawInput').addEventListener('input', updateWithdrawBtn);
    ['stWithdrawCloseOk', 'stWithdrawRefund', 'stWithdrawForfeit'].forEach(function (id) {
      $(id).addEventListener('change', updateWithdrawBtn);
    });
    $('stWithdrawBtn').addEventListener('click', submitWithdraw);
    if ($('stMarketing')) $('stMarketing').addEventListener('change', saveMarketing);
    if ($('stPhotoLearn')) $('stPhotoLearn').addEventListener('change', savePhotoLearn);
    if ($('stLearnLeftOff')) $('stLearnLeftOff').addEventListener('click', learnLeftOff);
  }

  function start(auth) {
    if (!$('stName')) return;
    if (!auth || !auth.session || !auth.sb) {
      // 로그인 안내 — 로그인한 뒤 이 화면으로 돌아온다
      var a = document.querySelector('[data-auth-view="signed-out"] a.sg-btn');
      if (a) a.setAttribute('href', LOGIN_PAGE + '?redirect=' + encodeURIComponent(SELF));
      return;
    }
    S.sb = auth.sb;
    S.session = auth.session;
    S.user = auth.session.user || {};
    renderInfo(S.user);
    bind();
    if ($('stPhotoLearn')) loadPhotoLearn();
    if ($('stLearnLeft')) loadLearnLeft();
    if ($('stMarketing')) return loadMarketing();
  }

  var api = {
    WITHDRAW_WORD: WITHDRAW_WORD,
    TEXT: TEXT,
    state: S,
    nameOf: nameOf,
    placeOf: placeOf,
    /** 페이지 이동 — 시험이 바꿔 끼운다 */
    go: function (url) {
      location.assign(url);
    },
  };
  window.SeganSettings = api;
  api.ready = (
    window.SeganShell && window.SeganShell.ready ? window.SeganShell.ready : Promise.resolve(null)
  ).then(start);
})();
