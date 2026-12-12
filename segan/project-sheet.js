/* ============================================================
   segan/project-sheet.js — 프로젝트 한 건 창 (처음부터 끝까지 한 창에서)

   2026-11-21 대표님 「모든 공정이 자연 스럽게 이어지도록 UI가 배치 되어 있어야하고, 파이프라인도 구축 되어 있어야해」
   — 승인 계획 「프로젝트 한 길」 묶음 4. 새로 생긴 일 표의 프로젝트 이름이 연다 (줄의 「진행 보기」 단추는 11-21 뺌).

   2026-11-23 대표님 「선형 단계를 찍으면 구체적으로 어떤 사진 및 도면, 정보들이 있는지 한눈에」 — 승인 계획
   「프로젝트 관리 새 틀」: 프로젝트 줄의 이름을 눌러도 열린다. 띠의 단계 칸을 누르면 그 단계의 정보 · 일정 ·
   문서 · 사진이 아래에 나온다 (GET /company/projects/:id/stages/:key — SeganPartnerProjects.readStage).
   서버가 단계 띠(stages)를 주지 않으면(옛 서버) 아래의 옛 모습 그대로 그린다.

   창에 있는 것 (위에서부터)
     고객 · 전화 · 담당 · 시작한 날
     단계 띠 · 다음 할 일 — 프로젝트 줄과 같은 것 (SeganPartnerProjects.nextOf · runNext)
     (새 모습) 누른 단계의 칸 — 핵심 정보 · 사진 · 도면 · 문서 · 그 단계에 일어난 일, 맨 아래 「일어난 일 모두」
     일어난 일 — 오래된 것부터 (프로젝트 생김 → 설계 → 견적 → 계약 → 설치로 넘김 · 완료 → A/S).
       줄 끝에 「누가」 — 구성원 이름 · 고객 · 본사 (일지가 있는 일만 — 2026-11-21 뒤 공정 1차)
     설계 · 견적 · 계약 · 제작 의뢰 · A/S — 있는 것만, 저마다 그 화면으로 가는 링크 (계약은 수주 창을 연다)

   읽기: workflow-api GET /company/projects/:id (src/company-project.js) — SeganPartnerProjects.readProject 가 읽는다
         (로그인 · 주소는 프로젝트 칸의 것을 그대로 쓴다).
   못 읽으면(옛 서버 · 오류) 이미 읽은 프로젝트 줄로 위쪽(고객 · 단계 띠 · 다음 할 일)만 그리고 알린다.
   서버에 쓰지 않는다 — 다음 할 일 단추는 프로젝트 칸이 한다. 금액 · 주소는 오지 않는다.
   창 안의 화면 링크(#p-…)는 창을 닫은 뒤 그 화면으로 간다.
   ============================================================ */
/* global window, document */
(function () {
  'use strict';

  var TEXT = {
    loading: '불러오는 중…',
    failed: '지나온 일을 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.',
    none: '프로젝트를 찾을 수 없습니다.',
    noTitle: '프로젝트',
    assignee: '담당 ',
    started: ' 시작',
    history: '일어난 일',
    designs: '설계',
    quotes: '견적',
    orders: '계약',
    orderPay: '계약 · 수금',
    requests: '제작 의뢰',
    as: 'A/S',
    asClosed: '계약 종료',
    asUntil: 'A/S ~',
    noName: '이름 없는 설계',
    edited: ' 고침',
    sent: ' 보냄',
    open: '열기',
    toDesign: '설계 화면',
    toQuote: '견적 화면',
    toMake: '제작 의뢰 화면',
    toAs: 'A/S 화면',
    quoteApproved: '고객 승인',
    quoteRejected: '고객 수정 요청',
    quoteExpired: '답 기한 지남',
    quoteWaiting: '고객 답 기다림',
    views: '번 열어 봄',
    depositPaid: '계약금 받음',
    depositUnpaid: '계약금 전',
    noOrderNo: '번호 없음',
    balancePaid: '잔금 받음',
    balanceUnpaid: '잔금 전',
    whoCustomer: '고객',
    whoAdmin: '본사',
    whoWorker: '작업자',
    whoFactory: '팩토리',
    whoMember: '구성원',
    held: '보류 중',
    cancelled: '그만둔 프로젝트',
    holdUntil: '다시 볼 날 ',
    // 단계 띠 · 단계 칸 (2026-11-23)
    stages: '단계',
    day: '일',
    dayth: '일째',
    won: '원',
    info: '핵심 정보',
    media: '사진 · 도면',
    docs: '문서',
    schedules: '일정',
    reports: '완료 보고',
    // 설치 완료 보고 남기기 — 수주 창에서 이리로 옮겼다 (2026-12-08 대표님 「견적, 계약서에서 … 완료보고 남기기는 빼라」)
    repAdd: '설치 완료 보고 남기기',
    repPick: '어느 품목의 설치 완료 보고인지 골라 주세요.',
    repLead: '설치를 마치면 사진과 함께 남깁니다. 고객에게 알림이 가고, 잔금까지 받았으면 수주가 완료로 바뀝니다.',
    // 보고 없이 완료된 수주 (2026-12-10 결정 r11) — 수주 상태는 그대로다
    repLeadDone: '이미 완료된 수주입니다. 설치 사진과 함께 보고를 남기면 고객에게 알림이 갑니다.',
    repPhotos: '사진 (한 장 이상)',
    repNote: '메모',
    repSend: '보고 남기기',
    repDone: '설치 완료 보고를 남겼습니다.',
    repDoneAll: '설치 완료 보고를 남겼습니다 — 잔금까지 끝나 수주를 완료로 바꿨습니다.',
    repDoneWait: '설치 완료 보고를 남겼습니다 — 잔금을 받으면 수주가 완료로 바뀝니다.',
    payments: '수금',
    quoteDocs: '고객 확인서',
    stageHistory: '이 단계에 일어난 일',
    allHistory: '일어난 일 모두',
    stageTodo: '아직 이 단계에 오지 않았습니다.',
    stageEmpty: '이 단계에 남은 자료가 없습니다.',
    stageFailed: '이 단계의 자료를 불러오지 못했습니다. 단계 칸을 다시 눌러 주세요.',
    photo: '사진',
    shot: 'AI 연출컷',
    view: '보기',
    order: '제작의뢰서',
    rev: '판',
    current: '지금 판',
    request: '요청',
    // 직접 적은 상담의 받은 경로 · 품목 고치기 (2026-12-08 — 서버 consult-direct.js)
    intake: '받은 경로',
    itemsEdit: '품목 고치기',
    itemsPick: '품목 (여러 개)',
    itemsSave: '저장',
    itemsClose: '닫기',
    itemsEmpty: '품목을 하나 이상 골라 주세요.',
    itemsFailed: '품목을 고치지 못했습니다. 잠시 후 다시 시도해 주세요.',
    items: '품목',
    region: '지역',
    wantVisit: '방문 희망',
    wantDone: '완료 희망',
    doorFinish: '도어 마감',
    priceTier: '가격대',
    demolition: '철거',
    yes: '필요',
    no: '필요 없음',
    received: '받은 날',
    visitDay: '실측 날',
    visitDone: '끝낸 때',
    visitWho: '갈 사람',
    visitBtn: '실측 일정',
    // 실측 치수 · 철거 확정 (2026-12-03 대표님 「철거는 실측 때 확정」 · 「실측과 설계가 어긋나면 확인서 발행을 막는다」 — DB 0089)
    size: '실측 치수 · 철거',
    sizeNone: '아직 적은 치수가 없습니다. 실측에서 벽 길이 · 천장 · 깊이와 철거할 가구 길이를 적어 주세요.',
    sizeAdd: '실측 적기',
    sizeEdit: '실측 고치기',
    sizeAt: '적은 때',
    sizeSave: '저장 (확정)',
    sizeCancel: '그만',
    sizeSaved: '저장했습니다. 플래너가 이 치수로 설계를 시작합니다.',
    sizeFail: '저장하지 못했습니다. 잠시 뒤 다시 해 주세요.',
    sizeLead:
      '벽마다 길이(꼭) · 천장 높이 · 깊이를 mm 로 적습니다. 설계와 이 값이 허용 차이보다 어긋나면 고객 확인서를 낼 수 없습니다.',
    sizeTol: '허용 차이 ',
    wall: '벽',
    wallName: '이름 (A · B …)',
    wallLength: '길이 (mm)',
    wallCeiling: '천장 높이 (mm)',
    wallDepth: '깊이 (mm)',
    wallAdd: '+ 벽',
    wallDel: '이 벽 빼기',
    demoHead: '철거',
    demoPending: '미확정',
    demoNone: '없음',
    demoYes: '있음',
    demoPendingText: '미확정 — 견적에 금액 없이 「실측 전 미확정」으로 적힙니다',
    demoNoneText: '없음 — 견적 · 철거 지시서에서 뺍니다',
    demoSum: '합 ',
    demoNote: '철거 메모',
    upper_mm: '상부장',
    lower_mm: '하부장',
    tall_mm: '키큰장',
    wardrobe_mm: '붙박이장',
    planned: '예정',
    memo: '메모',
    modules: '모듈',
    walls: '벽',
    orderNo: '수주 번호',
    state: '상태',
    ordered: '계약한 날',
    amount: '계약 금액',
    openOrder: '수주 창 열기',
    paid: '받음',
    notPaid: '아직',
    due: '받을 날',
    work: '작업 배정',
    schDone: '끝',
    schCancelled: '취소',
    confirmed: '고객 확인',
    notConfirmed: '고객 확인 전',
    asBody: '접수 글',
    asReceived: '받은 날',
    asDone: '끝낸 날',
    asPhoto: '고객 사진',
    itemOpen: '플래너에서 열기',
    itemAdd: '+ 품목 — 플래너에서 더하기',
    uploads: '올린 사진',
    upload: '사진 올리기',
    uploading: '올리는 중',
    uploaded: '장을 올렸습니다.',
    uploadFail: '사진을 올리지 못했습니다.',
    uploadType: 'JPEG · PNG 사진만 올립니다.',
    uploadFull: '한 단계에 올리는 사진이 다 찼습니다.',
    uploadSome: '자리가 모자라 앞의 몇 장만 올립니다.',
    photoDel: '지우기',
    photoDelAsk: '지울까요?',
    photoDelNo: '그만',
    photoDelFail: '사진을 지우지 못했습니다.',
    popup: '새 창이 막혀 문서를 열지 못했습니다. 팝업을 허용해 주세요.',
    printFailed: '문서를 열지 못했습니다.',
  };
  // 수금 줄 종류 — segan/orders.js 와 같은 이름
  var PAY_STAGE = { deposit: '계약금', interim: '중도금', balance: '잔금', other: '기타' };
  // 수주 상태 — segan/orders.js STATUS 와 같은 이름 (그 파일이 있으면 그것을 쓴다)
  var ORDER_STATUS = {
    confirmed: '접수',
    in_production: '생산 중',
    delivered: '설치 중',
    completed: '완료',
    cancelled: '취소',
  };
  // 제작 의뢰 상태 — segan/production-requests.js STATUS_LABEL 과 같은 이름
  var REQUEST_STATUS = {
    submitted: '접수',
    recommending: '본사 검토 중',
    recommended: '추천 도착',
    chosen: '팩토리 답 기다림',
    held: '제작 대기',
    accepted: '제작 요청 완료',
    declined: '팩토리가 못 받음',
    expired: '팩토리 답 없음',
  };
  // A/S 상태 — segan/as-requests.js STATE_LABEL 과 같은 이름
  var AS_STATE = { requested: '접수', received: '받음', done: '끝', cancelled: '거둠' };

  var S = {
    open: null, // { id, node, handle, data, note }
  };

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function obj(v) {
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  }
  function arr(v) {
    return Array.isArray(v) ? v : [];
  }
  function pad(n) {
    return n < 10 ? '0' + n : String(n);
  }
  function PP() {
    return window.SeganPartnerProjects || null;
  }
  /** 실측 사진 위 선 (segan/measure-marks.js) — 그 파일을 싣지 않은 화면은 숫자 칸 그대로 */
  function MM() {
    var m = window.SeganMeasureMarks;
    return m && typeof m.editHtml === 'function' ? m : null;
  }
  /** 사진 위 선으로 적나 — 그 파일이 있고 서버에 선 칸이 있다 (DB 0103 — size.marks_ready) */
  function byMarks(size) {
    return !!MM() && obj(size).marks_ready === true;
  }
  /** 실측 단계에 올린 사진 [{ id, url }] — 선을 긋는 사진 */
  function measureShots(photos) {
    return arr(photos).filter(function (p) {
      return isUpload(p) && typeof p.id === 'string' && typeof p.url === 'string' && /^https:\/\//.test(p.url);
    });
  }

  // ── 실측 치수 · 철거 (DB 0089 — 서버 company-project-measure.js) ─────────
  var MS_WALLS_MAX = 12; // 서버 MEASURE_WALLS_MAX 와 같다
  var DEMO_PARTS = ['upper_mm', 'lower_mm', 'tall_mm', 'wardrobe_mm']; // 서버 DEMOLITION_PARTS 차례
  /** 1234.4 → 「1,234」 */
  function mmText(v) {
    var n = Math.round(Number(v));
    return isFinite(n) ? String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',') : '';
  }
  /** 벽 한 줄 — 「길이 3,200 · 천장 2,400 · 깊이 600」 */
  function wallText(w) {
    var x = obj(w);
    return [
      x.length ? '길이 ' + mmText(x.length) : '',
      x.ceiling ? '천장 ' + mmText(x.ceiling) : '',
      x.depth ? '깊이 ' + mmText(x.depth) : '',
    ]
      .filter(Boolean)
      .join(' · ');
  }
  /** 철거 한 줄 — null 미확정 · none 없음 · yes 부위 길이 · 합 · 메모 */
  function demolitionText(d) {
    var x = d && typeof d === 'object' ? d : null;
    if (!x) return TEXT.demoPendingText;
    if (x.state === 'none') return TEXT.demoNoneText;
    var sum = 0;
    var parts = DEMO_PARTS.filter(function (k) {
      return Number(x[k]) > 0;
    }).map(function (k) {
      sum += Number(x[k]);
      return TEXT[k] + ' ' + mmText(x[k]);
    });
    return (
      TEXT.demoYes +
      ' — ' +
      parts.join(' · ') +
      ' (' +
      TEXT.demoSum +
      mmText(sum) +
      'mm)' +
      (typeof x.note === 'string' && x.note ? ' · ' + x.note : '')
    );
  }
  /** 고칠 거리 — 지금 값으로 (벽이 없으면 빈 벽 하나) */
  function measureDraftOf(m) {
    var x = obj(m);
    var walls = arr(x.walls).map(function (w) {
      var o = obj(w);
      return {
        name: o.name || '',
        length: o.length || '',
        ceiling: o.ceiling || '',
        depth: o.depth || '',
      };
    });
    if (!walls.length) walls.push({ name: '', length: '', ceiling: '', depth: '' });
    var d = x.demolition && typeof x.demolition === 'object' ? x.demolition : null;
    var demo = { note: d && d.note ? d.note : '' };
    DEMO_PARTS.forEach(function (k) {
      demo[k] = d && d[k] ? d[k] : '';
    });
    return { walls: walls, state: d ? d.state : '', demo: demo };
  }
  /** 보낼 본문 — 빈 벽 줄은 뺀다, 숫자 칸은 숫자로 (빈 칸 = null) */
  function measureBodyOf(draft) {
    var n = function (v) {
      var t = String(v === null || v === undefined ? '' : v).trim();
      return t === '' ? null : Number(t);
    };
    var walls = arr(draft.walls)
      .filter(function (w) {
        return ['name', 'length', 'ceiling', 'depth'].some(function (k) {
          return String(w[k] || '').trim() !== '';
        });
      })
      .map(function (w) {
        return {
          name: String(w.name || '').trim() || null,
          length: n(w.length),
          ceiling: n(w.ceiling),
          depth: n(w.depth),
        };
      });
    var demolition = null;
    if (draft.state === 'none') demolition = { state: 'none' };
    else if (draft.state === 'yes') {
      demolition = { state: 'yes' };
      DEMO_PARTS.forEach(function (k) {
        var v = n(draft.demo[k]);
        if (v !== null) demolition[k] = v;
      });
      var note = String(draft.demo.note || '').trim();
      if (note) demolition.note = note;
    }
    return { walls: walls, demolition: demolition };
  }
  function msInput(group, i, f, label, v, type, extra) {
    return (
      '<label class="mk-input ps-field"><span>' +
      esc(label) +
      '</span><input type="' +
      type +
      '"' +
      (type === 'number' ? ' inputmode="numeric" min="0" step="1"' : '') +
      ' data-ms="' +
      group +
      '" data-i="' +
      i +
      '" data-f="' +
      f +
      '" value="' +
      esc(v === null || v === undefined ? '' : String(v)) +
      '"' +
      (extra || '') +
      ' /></label>'
    );
  }
  /** 실측 적기 칸 — ms = { draft, busy, err } */
  function measureFormHtml(ms, tolerance) {
    var dr = ms.draft;
    var walls = dr.walls
      .map(function (w, i) {
        return (
          '<div data-ps="ms-wall"><p class="mk-note">' +
          esc(TEXT.wall + ' ' + (i + 1)) +
          '</p><div class="ps-grid">' +
          msInput('wall', i, 'name', TEXT.wallName, w.name, 'text', ' maxlength="20"') +
          msInput('wall', i, 'length', TEXT.wallLength, w.length, 'number') +
          msInput('wall', i, 'ceiling', TEXT.wallCeiling, w.ceiling, 'number') +
          msInput('wall', i, 'depth', TEXT.wallDepth, w.depth, 'number') +
          '</div>' +
          (dr.walls.length > 1
            ? '<div class="rd-acts"><button type="button" class="mk-btn" data-act="ms-del" data-i="' +
              i +
              '">' +
              esc(TEXT.wallDel) +
              '</button></div>'
            : '') +
          '</div>'
        );
      })
      .join('');
    var pick = function (v, label) {
      var on = dr.state === v;
      return (
        '<button type="button" class="mk-btn' +
        (on ? ' mk-btn--solid' : '') +
        '" data-act="ms-demo" data-v="' +
        v +
        '" aria-pressed="' +
        (on ? 'true' : 'false') +
        '">' +
        esc(label) +
        '</button>'
      );
    };
    var parts =
      dr.state === 'yes'
        ? '<div class="ps-grid">' +
          DEMO_PARTS.map(function (k) {
            return msInput('demo', 0, k, TEXT[k] + ' (mm)', dr.demo[k], 'number');
          }).join('') +
          msInput('demo', 0, 'note', TEXT.demoNote, dr.demo.note, 'text', ' maxlength="200"') +
          '</div>'
        : '';
    return (
      '<div class="me-pt-form" data-ps="ms-form"><p class="mk-note">' +
      esc(TEXT.sizeLead + (tolerance ? ' (' + TEXT.sizeTol + mmText(tolerance) + 'mm)' : '')) +
      '</p>' +
      walls +
      (dr.walls.length < MS_WALLS_MAX
        ? '<div class="rd-acts"><button type="button" class="mk-btn" data-act="ms-add">' +
          esc(TEXT.wallAdd) +
          '</button></div>'
        : '') +
      '<p class="mk-note">' +
      esc(TEXT.demoHead) +
      '</p><div class="rd-acts" role="group" aria-label="' +
      esc(TEXT.demoHead) +
      '">' +
      pick('', TEXT.demoPending) +
      pick('none', TEXT.demoNone) +
      pick('yes', TEXT.demoYes) +
      '</div>' +
      parts +
      (ms.err ? '<p class="mk-error" role="alert">' + esc(ms.err) + '</p>' : '') +
      '<div class="rd-acts"><button type="button" class="mk-btn mk-btn--solid" data-act="ms-save"' +
      (ms.busy ? ' disabled' : '') +
      '>' +
      esc(TEXT.sizeSave) +
      '</button><button type="button" class="mk-btn" data-act="ms-cancel"' +
      (ms.busy ? ' disabled' : '') +
      '>' +
      esc(TEXT.sizeCancel) +
      '</button></div></div>'
    );
  }
  /**
   * 실측 단계의 치수 · 철거 칸 — size = 단계 자료의 size { ready, measure, tolerance, marks_ready, marks }, ms = 이 창의 적기 상태.
   * d = 그 단계 자료 (사진 위 선으로 적을 때 올린 사진 · 올릴 자리를 본다 — 2026-12-08 「사진 위에 선」)
   */
  function sizeHtml(size, p, ms, d) {
    var sz = obj(size);
    if (sz.ready !== true) return '';
    var pp = PP();
    var can =
      !!pp &&
      typeof pp.canMeasure === 'function' &&
      typeof pp.saveMeasure === 'function' &&
      !!p.id &&
      pp.canMeasure(p);
    var m = sz.measure && typeof sz.measure === 'object' ? sz.measure : null;
    var st = obj(ms);
    var marks = byMarks(sz);
    var shots = marks ? measureShots(obj(d).shots) : [];
    if (st.edit && can && marks && st.mk) {
      var u = obj(obj(d).uploads);
      var busy = obj(S.open && S.open.up).busy === true;
      return (
        headHtml(TEXT.size) +
        MM().editHtml(st, shots, {
          canAdd: typeof pp.sendPhoto === 'function' && u.ready === true && !(Number(u.max) > 0 && Number(u.count) >= Number(u.max)),
          uploading: busy,
        })
      );
    }
    if (st.edit && can) return headHtml(TEXT.size) + measureFormHtml(st, sz.tolerance);
    var rows = arr(m && m.walls).map(function (w, i) {
      return [obj(w).name || TEXT.wall + ' ' + (i + 1), wallText(w)];
    });
    rows.push([TEXT.demoHead, demolitionText(m ? m.demolition : null)]);
    if (m && m.confirmed_at) rows.push([TEXT.sizeAt, whenText(m.confirmed_at)]);
    return (
      headHtml(TEXT.size) +
      (m && arr(m.walls).length ? '' : '<p class="pg-empty">' + esc(TEXT.sizeNone) + '</p>') +
      kvHtml(rows) +
      (marks ? MM().viewHtml(sz.marks, shots) : '') +
      (st.msg ? '<p class="mk-note" role="status">' + esc(st.msg) + '</p>' : '') +
      (can
        ? '<div class="rd-acts"><button type="button" class="mk-btn" data-act="ms-edit">' +
          esc(m ? TEXT.sizeEdit : TEXT.sizeAdd) +
          '</button></div>'
        : '')
    );
  }

  // ── 글 (순수 — 시험이 직접 부른다) ───────────────────────
  /** 때 (한국 시간) — 「2026.11.19 10:12」, 날짜뿐인 값은 「2026.11.19」 (모르면 빈 글자) */
  function whenText(at) {
    if (typeof at !== 'string' || !at) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(at)) return at.replace(/-/g, '.');
    var t = Date.parse(at);
    if (isNaN(t)) return '';
    var k = new Date(t + 9 * 3600000);
    return (
      k.getUTCFullYear() +
      '.' +
      pad(k.getUTCMonth() + 1) +
      '.' +
      pad(k.getUTCDate()) +
      ' ' +
      pad(k.getUTCHours()) +
      ':' +
      pad(k.getUTCMinutes())
    );
  }
  function dayText(at) {
    return whenText(at).slice(0, 10);
  }

  /** 견적 한 줄의 상태 글 — 고객 승인 · 수정 요청 · 답 기한 지남 · 답 기다림 (+ 몇 번 열어 봄) */
  function quoteText(q, now) {
    var r = obj(q);
    var views = Number(r.view_count) > 0 ? Math.floor(Number(r.view_count)) + TEXT.views : '';
    var state =
      r.decision === 'approved'
        ? TEXT.quoteApproved
        : r.decision === 'rejected'
          ? TEXT.quoteRejected
          : Date.parse(r.expires_at) <= now
            ? TEXT.quoteExpired
            : TEXT.quoteWaiting;
    return [state, views].filter(Boolean).join(' · ');
  }

  /** 누가 — 구성원 이름 · 「고객」 · 「본사」 (모르면 빈 글자). 고객 이름은 오지 않는다 */
  function byText(who) {
    var w = obj(who);
    if (w.kind === 'member') return typeof w.name === 'string' && w.name ? w.name : TEXT.whoMember;
    if (w.kind === 'customer') return TEXT.whoCustomer;
    if (w.kind === 'admin') return TEXT.whoAdmin;
    if (w.kind === 'worker') return TEXT.whoWorker;
    // 받은 팩토리가 옮긴 것 — 「다담 공장」 (2026-12-05 리허설 F33)
    if (w.kind === 'factory') return typeof w.name === 'string' && w.name ? w.name : TEXT.whoFactory;
    return '';
  }

  /** 보류 · 그만둠 한 줄 — 「보류 중 · 다시 볼 날 2026.12.05 · 「메모」」 (진행 중이면 빈 글자) */
  function stateText(p) {
    var r = obj(p);
    var state = r.status === 'on_hold' ? TEXT.held : r.status === 'cancelled' ? TEXT.cancelled : '';
    if (!state) return '';
    return [
      state,
      r.status === 'on_hold' && typeof r.hold_until === 'string' && r.hold_until
        ? TEXT.holdUntil + r.hold_until.replace(/-/g, '.')
        : '',
      typeof r.status_note === 'string' && r.status_note ? '「' + r.status_note + '」' : '',
    ]
      .filter(Boolean)
      .join(' · ');
  }

  /** 맨 위 한 줄 — 고객 · 담당 · 시작한 날 (전화는 따로 링크로) */
  function whoText(p) {
    var r = obj(p);
    var who = obj(r.customer).name;
    var a = obj(r.assignee);
    var pp = PP();
    var name = a.user_id ? (pp && pp.personLabel ? pp.personLabel(a) : a.name || '') : '';
    return [
      typeof who === 'string' ? who : '',
      name ? TEXT.assignee + name : '',
      dayText(r.created_at) ? dayText(r.created_at) + TEXT.started : '',
    ]
      .filter(Boolean)
      .join(' · ');
  }

  // ── 그리기 ─────────────────────────────────────────────
  function secHtml(key, title, count, inner, link) {
    return (
      '<section class="od-sec" data-ps="' +
      key +
      '"><h4 class="od-h">' +
      esc(title) +
      (count ? ' <span class="ps-n">' + count + '</span>' : '') +
      '</h4>' +
      inner +
      (link ? '<p class="ps-more"><a href="#' + link[0] + '">' + esc(link[1]) + '</a></p>' : '') +
      '</section>'
    );
  }
  function rowHtml(main, sub, act) {
    return (
      '<li><span class="ps-main">' +
      esc(main) +
      (sub ? '<small>' + esc(sub) + '</small>' : '') +
      '</span>' +
      (act || '') +
      '</li>'
    );
  }

  // ── 품목 (2026-11-23 — 서버 project.items: 한 프로젝트에 품목 설계가 여럿일 때 품목마다의 단계 · 다음 할 일) ──
  /** 지금 그리는 프로젝트의 품목 이름표 — { design: { 설계 id: 이름 }, draft: { 초안 id: 이름 } }. 품목이 둘 이상일 때만 채운다 */
  var TAGS = { design: {}, draft: {} };
  function setTags(p) {
    TAGS = { design: {}, draft: {} };
    var items = arr(obj(p).items).filter(function (x) {
      return x && typeof x.label === 'string' && x.label;
    });
    if (items.length < 2) return;
    items.forEach(function (x) {
      if (typeof x.design_id === 'string' && x.design_id) TAGS.design[x.design_id] = x.label;
      if (typeof x.draft_id === 'string' && x.draft_id) TAGS.draft[x.draft_id] = x.label;
    });
  }
  /** 글 앞에 품목 이름을 — 이미 그 이름이 들어 있으면 그대로 */
  function tagged(kind, id, text) {
    var label =
      typeof id === 'string' && Object.prototype.hasOwnProperty.call(TAGS[kind], id)
        ? TAGS[kind][id]
        : '';
    var t = String(text || '');
    return label && t.indexOf(label) < 0 ? label + ' · ' + t : t;
  }
  /**
   * 「품목」 칸 — 품목마다 이름 · 단계 · 그 품목의 다음 할 일 · 「플래너에서 열기」, 맨 아래 「+ 품목」.
   * 값은 프로젝트 칸이 준다 (segan/partner-projects.js itemFlowsOf — 프로젝트 줄과 같은 단추 · 같은 길).
   * 품목이 하나면 다음 할 일은 위의 것과 같아 다시 적지 않는다. 품목이 없으면 칸이 없다.
   */
  function itemsHtml(p) {
    var pp = PP();
    if (!pp || typeof pp.itemFlowsOf !== 'function' || !p.id) return '';
    var items = arr(pp.itemFlowsOf(p));
    if (!items.length) return '';
    var live = !p.status || p.status === 'active';
    var many = items.length > 1;
    var add = live && typeof pp.addItemUrl === 'function' ? pp.addItemUrl(p) : '';
    return (
      '<section data-ps="items">' +
      headHtml(TEXT.items, items.length) +
      '<ul class="pg-items">' +
      items
        .map(function (x) {
          return (
            '<li data-item="' +
            esc(x.key) +
            '"><span class="pg-item-main"><b>' +
            esc(x.label) +
            '</b><small>' +
            esc(x.stepLabel) +
            '</small></span>' +
            (many ? x.note : '') +
            '<div class="rd-acts">' +
            (many ? x.act + (x.tail || '') : '') +
            (x.open
              ? '<a class="mk-btn" href="' +
                esc(x.open) +
                '" data-desktop-tab data-ps="item-open">' +
                esc(TEXT.itemOpen) +
                '</a>'
              : '') +
            '</div></li>'
          );
        })
        .join('') +
      '</ul>' +
      (add
        ? '<div class="rd-acts"><a class="mk-btn" href="' +
          esc(add) +
          '" data-desktop-tab data-ps="item-add">' +
          esc(TEXT.itemAdd) +
          '</a></div>'
        : '') +
      '</section>'
    );
  }

  /** 일어난 일 목록 */
  function historyHtml(list) {
    return (
      '<ol class="ps-history">' +
      list
        .map(function (h) {
          return (
            '<li><time datetime="' +
            esc(h.at) +
            '">' +
            esc(whenText(h.at)) +
            '</time><span>' +
            esc(h.label) +
            (byText(h.who) ? ' <span class="ps-by">· ' + esc(byText(h.who)) + '</span>' : '') +
            '</span></li>'
          );
        })
        .join('') +
      '</ol>'
    );
  }

  // ── 단계 띠 · 단계 칸 (2026-11-23 대표님 「선형 단계를 찍으면 … 사진 및 도면, 정보들이 한눈에」) ──────
  //   띠 = 서버의 stages[] (끝난 단계는 걸린 날, 지금 단계는 머문 날). 칸을 누르면 그 단계의 자료를 읽어 아래에 그린다
  //   (GET /company/projects/:id/stages/:key — 정보 · 일정 · 문서 · 사진. 사진은 한 시간짜리 주소다).
  var MARK = { done: '✓ 끝', now: '● 지금', todo: '○ 아직' };
  var HISTORY_STAGE = {
    'p-quote': 'quote',
    'p-contract': 'contract',
    'p-make': 'make',
    'p-install': 'install',
    'p-as': 'done',
  };

  /** 'MM.DD' (한국 시간) */
  function shortDay(at) {
    var d = dayText(at);
    return d ? d.slice(5) : '';
  }
  function wonText(n) {
    return typeof n === 'number' && isFinite(n)
      ? Math.round(n).toLocaleString('ko-KR') + TEXT.won
      : '';
  }
  /**
   * 단계 이름 — 마지막 칸(끝)은 프로젝트 줄의 띠처럼 「A/S」, 완료 + 1년(A/S 기간)이 지났으면 「계약 종료」
   * (서버 as_until · closed — 2026-12-07 대표님 5차 리허설 F24 「1년 A/S 띠, 그 뒤 계약 종료」)
   */
  function stageLabel(s) {
    if (s.key !== 'done') return s.label;
    return s.closed === true ? TEXT.asClosed : TEXT.as;
  }
  /**
   * 「계약 · 수금」 — 살아 있는 가장 최근 수주의 창을 바로 연다. 설치 · 완료로 넘어간 뒤에도 지나간 「계약」 칸을
   * 다시 찾지 않게 (2026-12-05 리허설 F25). 수주가 없으면 없다
   */
  function orderButtonHtml(data) {
    var live = arr(obj(data).orders).filter(function (o) {
      return o && typeof o.id === 'string' && o.id && o.status !== 'cancelled';
    });
    live.sort(function (a, b) {
      return String(b.ordered_at || '').localeCompare(String(a.ordered_at || ''));
    });
    if (!live.length) return '';
    return (
      '<div class="rd-acts" data-ps="order-open"><button type="button" class="mk-btn" data-act="order" data-id="' +
      esc(live[0].id) +
      '">' +
      esc(TEXT.orderPay) +
      '</button></div>'
    );
  }

  /** 끝 칸의 작은 글 — A/S 기간이면 「~YYYY.MM.DD」 */
  function asUntilText(s) {
    if (s.key !== 'done' || s.closed === true || typeof s.as_until !== 'string') return '';
    var d = dayText(s.as_until);
    return d ? TEXT.asUntil + d : '';
  }
  /** 서버의 단계 띠 — 모양이 맞는 칸만 */
  function stagesOf(data) {
    return arr(obj(data).stages).filter(function (s) {
      return s && typeof s.key === 'string' && typeof s.label === 'string' && MARK[s.state];
    });
  }
  /** 처음 펼칠 단계 — 지금 단계, 없으면 마지막으로 끝난 단계, 그것도 없으면 첫 칸 */
  function firstStage(stages) {
    var now = stages.filter(function (s) {
      return s.state === 'now';
    })[0];
    var done = stages.filter(function (s) {
      return s.state === 'done';
    });
    return (now || done[done.length - 1] || stages[0] || {}).key || '';
  }
  /** 일어난 일 한 줄이 어느 단계 것인가 */
  function historyStage(h) {
    var r = obj(h);
    if (HISTORY_STAGE[r.go]) return HISTORY_STAGE[r.go];
    var k = typeof r.kind === 'string' ? r.kind : '';
    if (/^as_/.test(k)) return 'done';
    if (/measure|visit/.test(k)) return 'measure';
    if (/^(design|draft)/.test(k)) return 'design';
    if (/^quote/.test(k)) return 'quote';
    if (/^(order_created|deposit|approval|payment)/.test(k)) return 'contract';
    if (/^(request|produce)/.test(k)) return 'make';
    if (/deliver|install|complete/.test(k)) return 'install';
    return 'consult';
  }

  function stripHtml(stages, picked) {
    return (
      '<div class="pg-strip" role="group" aria-label="' +
      esc(TEXT.stages) +
      '" data-ps="strip">' +
      stages
        .map(function (s) {
          var when = s.state === 'todo' ? '' : shortDay(s.from);
          var days =
            typeof s.days === 'number' ? s.days + (s.state === 'now' ? TEXT.dayth : TEXT.day) : '';
          return (
            '<button type="button" class="pg-step pg-' +
            s.state +
            '" data-act="stage" data-key="' +
            esc(s.key) +
            '" aria-pressed="' +
            (s.key === picked) +
            '"><span class="pg-mark">' +
            MARK[s.state] +
            '</span><b>' +
            esc(stageLabel(s)) +
            '</b><small>' +
            esc([when, days, asUntilText(s)].filter(Boolean).join(' · ')) +
            '</small></button>'
          );
        })
        .join('') +
      '</div>'
    );
  }

  // ── 단계 책갈피 · 좌우 넘김 (2026-12-08 책갈피 개편 — segan/bookmarks.js 막대 + segan/motion.js pager) ──
  //   프로젝트 관리의 책갈피와 같은 막대다: 단계마다 책갈피 하나, 누르거나 단계 칸을 좌우로 끌어 넘긴다.
  //   끝난 단계 ✓ · 지금 단계 ● 는 책갈피 이름 앞에 글자로 (색만으로 알리지 않는다). 날 · 일수는 막대 아래 한 줄로.
  var NO_SWIPE = '[data-no-swipe], input, select, textarea, [contenteditable]';
  var EDGE = 24; // 화면 끝 이만큼은 기기의 뒤로 가기 끌기에 둔다 (px)
  var TAB_MARK = { done: '✓ ', now: '● ', todo: '' };

  /** 책갈피 줄 — 단계마다 { key, label } (수는 없다) */
  function tabsOf(stages) {
    return stages.map(function (s) {
      return { key: s.key, label: (TAB_MARK[s.state] || '') + stageLabel(s), href: '#', count: null };
    });
  }

  /** 막대 아래 한 줄 — 고른 단계의 상태 · 들어온 날 · 일수 (예전 단계 띠의 칸에 적던 것) */
  function stageNoteHtml(s) {
    var when = s.state === 'todo' ? '' : shortDay(s.from);
    var days = typeof s.days === 'number' ? s.days + (s.state === 'now' ? TEXT.dayth : TEXT.day) : '';
    return (
      '<p class="ps-stage-note pg-' +
      s.state +
      '" data-ps="stage-note">' +
      esc([MARK[s.state], when, days, asUntilText(s)].filter(Boolean).join(' · ')) +
      '</p>'
    );
  }

  function hasStage(stages, key) {
    return (
      !!key &&
      stages.some(function (s) {
        return s.key === key;
      })
    );
  }

  /** 단계 책갈피(없으면 단계 띠)가 보이게 창을 내려 준다 — 움직임 없이 바로 (멈춘 모습이 곧 최종 모습) */
  function focusStage(O) {
    var at = O.node.querySelector('[data-ps="strip"]');
    if (at && typeof at.scrollIntoView === 'function') at.scrollIntoView({ block: 'start' });
  }

  /** 그 단계를 보인다 — 책갈피를 눌렀거나 넘겼다 */
  function showStage(O, key) {
    if (!key) return;
    // 못 읽은 단계는 다시 고르면 다시 읽는다
    if (O.got[key] && O.got[key].failed) delete O.got[key];
    O.stage = key;
    O.ci = null;
    if (!obj(O.up).busy) O.up = null;
    paint();
  }

  /** 넘기는 만큼 단계 칸을 옮긴다 — 막대 · 머리는 제자리 (shell.css .ps.is-paging). 멈추면 아무것도 남기지 않는다 */
  function movePanel(O, x, t) {
    var n = O.node;
    if (!x) {
      n.classList.remove('is-paging');
      n.style.removeProperty('--bm-x');
      n.style.removeProperty('--bm-o');
      return;
    }
    n.classList.add('is-paging');
    n.style.setProperty('--bm-x', x.toFixed(1) + 'px');
    n.style.setProperty('--bm-o', (1 - 0.7 * t).toFixed(3));
  }

  /** 이 누름으로 넘겨도 되나 — 단계 칸 안에서, 글 칸 · 따로 표시한 칸 · 옆으로 스크롤되는 칸 · 화면 끝이 아닐 때 */
  function swipeOk(O, e) {
    var t = e.target;
    if (!O.bar || O.bar.index() < 0 || !t || !t.closest) return false;
    if (!t.closest('[data-ps="stage"]') || t.closest(NO_SWIPE)) return false;
    var w = window.innerWidth || 0;
    if (e.clientX < EDGE || (w && e.clientX > w - EDGE)) return false;
    for (var el = t; el && el !== O.node; el = el.parentNode) {
      if (el.nodeType !== 1 || !(el.scrollWidth > el.clientWidth + 1)) continue;
      try {
        var ox = window.getComputedStyle(el).overflowX;
        if (ox === 'auto' || ox === 'scroll') return false;
      } catch {
        // 모르면 넘김에 맡긴다
      }
    }
    return true;
  }

  /** 책갈피 막대 · 넘김을 만든다 (창을 열 때 한 번) — 막대 파일을 싣지 않은 화면은 단계 띠 그대로 */
  function mountTabs(O) {
    var BK = window.SeganBookmarks;
    var M = window.SeganMotion;
    if (!BK || typeof BK.bar !== 'function') return;
    var nav = document.createElement('nav');
    nav.className = 'bm-bar ps-bm';
    nav.setAttribute('aria-label', TEXT.stages);
    nav.setAttribute('data-ps', 'tabs');
    O.tabs = nav;
    O.bar = BK.bar(nav, {
      pick: function (key, i) {
        if (key === O.stage) return;
        // 손으로 넘기는 기기 — 그 장까지 넘긴다. PC · 동작 줄이기는 바로 바꾼다 (움직임은 0.2초 흐려지기 — shell.css)
        var fine = false;
        try {
          fine = typeof window.matchMedia === 'function' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
        } catch {
          fine = false;
        }
        if (O.pager && i >= 0 && O.bar.index() >= 0 && M && !M.reduced() && !fine) {
          O.pager.go(i);
          return;
        }
        showStage(O, key);
        var cur = O.tabs.querySelector('.bm-tab[aria-current="page"]');
        if (cur && cur.focus) cur.focus();
      },
    });
    if (!M || typeof M.pager !== 'function') return;
    O.pager = M.pager(O.node, {
      index: function () {
        return O.bar.index();
      },
      count: function () {
        return O.bar.keys().length;
      },
      set: function (i) {
        showStage(O, O.bar.keys()[i]);
      },
      move: function (x, t) {
        movePanel(O, x, t);
      },
      mark: function (p) {
        O.bar.mark(p);
      },
      width: function () {
        return O.node.clientWidth || window.innerWidth || 1;
      },
      allow: function (e) {
        return swipeOk(O, e);
      },
    });
  }

  function kvHtml(rows) {
    var live = rows.filter(function (r) {
      return r[1] !== null && r[1] !== undefined && r[1] !== '';
    });
    if (!live.length) return '';
    return (
      '<dl class="pg-kv">' +
      live
        .map(function (r) {
          return '<dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd>';
        })
        .join('') +
      '</dl>'
    );
  }
  function headHtml(title, n) {
    return (
      '<h4 class="od-h">' + esc(title) + (n ? ' <span class="ps-n">' + n + '</span>' : '') + '</h4>'
    );
  }
  /** 사진 격자 — list [{ url, label, at }] (https 주소만 그린다) */
  function photosHtml(list) {
    var ok = arr(list).filter(function (p) {
      return p && typeof p.url === 'string' && /^https:\/\//.test(p.url);
    });
    if (!ok.length) return '';
    return (
      '<ul class="pg-photos" data-ps="photos">' +
      ok
        .map(function (p) {
          var cap = [p.label, shortDay(p.at)].filter(Boolean).join(' · ');
          return (
            '<li><a href="' +
            esc(p.url) +
            '" target="_blank" rel="noopener"><img src="' +
            esc(p.url) +
            '" alt="' +
            esc(p.label || TEXT.photo) +
            '" loading="lazy" /></a><small>' +
            esc(cap) +
            (p.note ? ' · ' + esc(p.note) : '') +
            '</small></li>'
          );
        })
        .join('') +
      '</ul>'
    );
  }
  /** 올린 사진인가 — 서버가 단계 사진 맨 앞에 싣는다 (kind 'upload' · DB 0083) */
  function isUpload(p) {
    return !!p && p.kind === 'upload';
  }
  /**
   * 단계 칸의 「올린 사진」 — 격자(내가 지울 수 있는 것에는 지우기) + 「사진 올리기」.
   * info = 서버의 uploads { ready, max, count } · up = 이 창의 올리기 상태 { key, busy, msg, err, ask } · can = 올리는 길이 있다
   */
  function uploadsHtml(key, list, info, up, can) {
    var ups = arr(list).filter(function (p) {
      return isUpload(p) && typeof p.url === 'string' && /^https:\/\//.test(p.url);
    });
    var u = obj(info);
    var st = obj(up).key === key ? obj(up) : {};
    var canAdd = can && u.ready === true;
    if (!ups.length && !canAdd) return '';
    var full = canAdd && Number(u.max) > 0 && Number(u.count) >= Number(u.max);
    var grid = ups.length
      ? '<ul class="pg-photos" data-ps="uploads">' +
        ups
          .map(function (p) {
            var asking = st.ask === p.id;
            var tail =
              !p.mine || !can
                ? ''
                : asking
                  ? ' <span class="pg-ask">' +
                    esc(TEXT.photoDelAsk) +
                    '</span> <button type="button" class="pg-x" data-act="photo-del-yes" data-id="' +
                    esc(p.id) +
                    '"' +
                    (st.busy ? ' disabled' : '') +
                    '>' +
                    esc(TEXT.photoDel) +
                    '</button> <button type="button" class="pg-x" data-act="photo-del-no">' +
                    esc(TEXT.photoDelNo) +
                    '</button>'
                  : ' <button type="button" class="pg-x" data-act="photo-del" data-id="' +
                    esc(p.id) +
                    '">' +
                    esc(TEXT.photoDel) +
                    '</button>';
            return (
              '<li><a href="' +
              esc(p.url) +
              '" target="_blank" rel="noopener"><img src="' +
              esc(p.url) +
              '" alt="' +
              esc(TEXT.uploads) +
              '" loading="lazy" /></a><small>' +
              esc(shortDay(p.at)) +
              tail +
              '</small></li>'
            );
          })
          .join('') +
        '</ul>'
      : '';
    var add = !canAdd
      ? ''
      : full
        ? '<p class="pg-up-note" data-ps="up-full">' + esc(TEXT.uploadFull) + '</p>'
        : '<div class="rd-acts"><label class="mk-btn pg-file' +
          (st.busy ? ' is-busy' : '') +
          '"><input type="file" accept="image/jpeg,image/png" multiple data-ps="file" data-key="' +
          esc(key) +
          '"' +
          (st.busy ? ' disabled' : '') +
          ' />' +
          esc(TEXT.upload) +
          '</label></div>';
    var say = st.err || st.msg;
    return (
      '<div data-ps="upload">' +
      headHtml(TEXT.uploads, ups.length) +
      grid +
      add +
      (say
        ? '<p class="pg-up-note' +
          (st.err ? ' is-err' : '') +
          '" role="status" data-ps="up-msg">' +
          esc(say) +
          '</p>'
        : '') +
      '</div>'
    );
  }
  function schedulesHtml(list) {
    var rows = arr(list).map(function (x) {
      var s = obj(x);
      var state =
        s.status === 'cancelled'
          ? TEXT.schCancelled
          : s.completed_at
            ? TEXT.schDone + ' ' + shortDay(s.completed_at)
            : '';
      var confirm =
        s.customer_confirmed_at === undefined
          ? ''
          : s.customer_confirmed_at
            ? TEXT.confirmed
            : TEXT.notConfirmed;
      return rowHtml(
        tagged('design', s.design_id, (s.label || '') + ' · ' + whenText(s.scheduled_at)),
        [s.assignee_name, state, confirm].filter(Boolean).join(' · ')
      );
    });
    return rows.length ? '<ul class="ps-list" data-ps="schedules">' + rows.join('') + '</ul>' : '';
  }
  function docsHtml(list) {
    var rows = arr(list).map(function (x) {
      var d = obj(x);
      return rowHtml(
        tagged('design', d.design_id, (d.label || '') + (d.doc_no ? ' ' + d.doc_no : '')),
        [d.rev ? d.rev + TEXT.rev : '', dayText(d.created_at)].filter(Boolean).join(' · '),
        printBtn(d.id)
      );
    });
    return rows.length ? '<ul class="ps-list" data-ps="documents">' + rows.join('') + '</ul>' : '';
  }
  function printBtn(id) {
    return id
      ? '<button type="button" class="mk-btn" data-act="print" data-id="' +
          esc(id) +
          '">' +
          esc(TEXT.view) +
          '</button>'
      : '';
  }
  // 제작의뢰서를 여는 의뢰 상태 — 팩토리를 고른 뒤 (워커 production-requests/order.js)
  var ORDER_STATES = ['chosen', 'held', 'accepted'];
  function orderBtn(r) {
    return r && r.id && ORDER_STATES.indexOf(r.status) >= 0
      ? '<button type="button" class="mk-btn" data-act="make-order" data-id="' +
          esc(r.id) +
          '">' +
          esc(TEXT.order) +
          '</button>'
      : '';
  }
  function reportsHtml(list) {
    return arr(list)
      .map(function (x) {
        var r = obj(x);
        return (
          '<div data-ps="report"><p class="ps-who">' +
          esc([r.label, dayText(r.created_at), r.note].filter(Boolean).join(' · ')) +
          '</p>' +
          photosHtml(
            arr(r.photo_urls).map(function (u) {
              return { url: u, label: r.label, at: r.created_at };
            })
          ) +
          '</div>'
        );
      })
      .join('');
  }
  function labelOf(map, v) {
    return map && typeof v === 'string' && map[v] ? map[v] : typeof v === 'string' ? v : '';
  }

  /** 상담의 품목 고치기 칸 — 눌러 고르는 품목(여러 개) · 저장 · 닫기 */
  function consultItemsHtml(labels, ci) {
    var picked = arr(ci.items);
    return (
      '<div class="pj-press ps-ci" data-ps="consult-items" data-no-swipe><span id="psCiTitle">' +
      esc(TEXT.itemsPick) +
      '</span><span class="pj-press-row" role="group" aria-labelledby="psCiTitle">' +
      Object.keys(labels)
        .map(function (k) {
          return (
            '<button type="button" class="pj-chip" data-act="ci-item" data-value="' +
            esc(k) +
            '" aria-pressed="' +
            (picked.indexOf(k) >= 0) +
            '"' +
            (ci.busy ? ' disabled' : '') +
            '>' +
            esc(labels[k]) +
            '</button>'
          );
        })
        .join('') +
      '</span>' +
      (ci.err ? '<p class="mk-error" role="alert">' + esc(ci.err) + '</p>' : '') +
      '<div class="rd-acts"><button type="button" class="mk-btn mk-btn--solid" data-act="ci-save"' +
      (ci.busy ? ' disabled' : '') +
      '>' +
      esc(TEXT.itemsSave) +
      '</button><button type="button" class="mk-btn" data-act="ci-close"' +
      (ci.busy ? ' disabled' : '') +
      '>' +
      esc(TEXT.itemsClose) +
      '</button></div></div>'
    );
  }

  /** 품목 고치기 칸의 누름 — 열기 · 품목 켜고 끄기 · 저장(PATCH /company/consults/:id) · 닫기 */
  async function consultItemsAct(O, act, btn) {
    var pp = PP();
    var got = obj(O.got.consult);
    var list = arr(obj(got.data).consults);
    var refocus = function (sel) {
      var el = O.node.querySelector(sel);
      if (el && el.focus) el.focus();
    };
    if (act === 'ci-open') {
      var id = btn.getAttribute('data-id') || '';
      var row = list.filter(function (c) {
        return c && c.id === id;
      })[0];
      if (!row) return;
      O.ci = { id: id, items: arr(row.categories).slice(), busy: false, err: '' };
      paint();
      refocus('[data-act="ci-item"]');
      return;
    }
    var ci = O.ci;
    if (!ci || ci.busy) return;
    if (act === 'ci-close') {
      O.ci = null;
      paint();
      refocus('[data-act="ci-open"]');
      return;
    }
    if (act === 'ci-item') {
      var k = btn.getAttribute('data-value') || '';
      ci.items =
        ci.items.indexOf(k) >= 0
          ? ci.items.filter(function (x) {
              return x !== k;
            })
          : ci.items.concat([k]);
      ci.err = '';
      paint();
      refocus('[data-act="ci-item"][data-value="' + k + '"]');
      return;
    }
    if (act !== 'ci-save') return;
    if (!ci.items.length) {
      ci.err = TEXT.itemsEmpty;
      paint();
      return;
    }
    if (!pp || typeof pp.setConsultItems !== 'function') return;
    ci.busy = true;
    ci.err = '';
    paint();
    var r = await pp.setConsultItems(ci.id, ci.items);
    if (S.open !== O || O.ci !== ci) return;
    if (r && r.ok) {
      // 다시 읽지 않고 그 상담의 품목만 바꿔 그린다
      list.forEach(function (c) {
        if (c && c.id === ci.id) c.categories = ci.items.slice();
      });
      O.ci = null;
      paint();
      refocus('[data-act="ci-open"]');
      return;
    }
    ci.busy = false;
    ci.err = (r && r.message) || TEXT.itemsFailed;
    paint();
  }

  /** 단계마다 — 서버 자료 → 칸의 글. 빈 글자면 그 단계에 남은 자료가 없다 */
  var PANELS = {
    consult: function (d, p) {
      var C = window.SeganPartnerConsults || {};
      var pp = PP() || {};
      var labels = C.ITEMS || pp.ITEM_LABEL || {};
      // 품목 고치기 — 대표 · 실장 · 그 프로젝트 담당자 (실측을 적는 사람과 같다)
      var canEdit =
        typeof pp.setConsultItems === 'function' && typeof pp.canMeasure === 'function' && pp.canMeasure(p);
      var ci = obj(S.open && S.open.ci);
      return arr(d.consults)
        .map(function (x) {
          var c = obj(x);
          var items = arr(c.categories)
            .map(function (k) {
              return labelOf(labels, k);
            })
            .filter(Boolean)
            .join(' · ');
          var editing = canEdit && !!c.id && ci.id === c.id;
          return (
            headHtml(TEXT.info) +
            kvHtml([
              [TEXT.request, c.description],
              [TEXT.intake, labelOf(pp.INTAKES, c.intake)],
              [TEXT.items, items],
              [TEXT.region, [c.sido, c.gugun].filter(Boolean).join(' ')],
              [
                TEXT.wantVisit,
                [c.preferred_date, labelOf(C.TIME_LABELS, c.preferred_time)]
                  .filter(Boolean)
                  .join(' '),
              ],
              [TEXT.wantDone, c.wanted_done_date],
              [TEXT.doorFinish, labelOf(C.DOOR_FINISH, c.door_finish)],
              [TEXT.priceTier, labelOf(C.PRICE_TIER, c.price_tier)],
              [
                TEXT.demolition,
                c.demolition_needed === true
                  ? TEXT.yes
                  : c.demolition_needed === false
                    ? TEXT.no
                    : '',
              ],
              [TEXT.received, dayText(c.created_at)],
            ]) +
            (editing
              ? consultItemsHtml(labels, ci)
              : canEdit && c.id
                ? '<div class="rd-acts"><button type="button" class="mk-btn" data-act="ci-open" data-id="' +
                  esc(c.id) +
                  '">' +
                  esc(TEXT.itemsEdit) +
                  '</button></div>'
                : '') +
            (c.has_image && c.id
              ? headHtml(TEXT.media) +
                '<ul class="pg-photos"><li><a data-shot="' +
                esc(c.id) +
                '" target="_blank" rel="noopener" hidden><img alt="' +
                esc(TEXT.shot) +
                '" /></a><small>' +
                esc(TEXT.shot) +
                '</small></li></ul>'
              : '')
          );
        })
        .join('');
    },
    measure: function (d, p) {
      var v = d.visit ? obj(d.visit) : null;
      var pp = PP();
      var can = pp && typeof pp.canVisit === 'function' && p.id ? pp.canVisit(p) : false;
      var info = v
        ? kvHtml([
            [
              TEXT.visitDay,
              whenText(v.scheduled_at) + (v.status === 'done' ? '' : ' ' + TEXT.planned),
            ],
            [TEXT.visitDone, v.status === 'done' ? whenText(v.done_at) : ''],
            [TEXT.visitWho, v.assignee_name],
            [TEXT.memo, v.note],
          ])
        : '';
      var act = can
        ? '<div class="rd-acts"><button type="button" class="mk-btn" data-act="visit" data-for="' +
          esc(p.id) +
          '">' +
          esc(TEXT.visitBtn) +
          '</button></div>'
        : '';
      var photos = photosHtml(d.photos);
      var size = sizeHtml(d.size, p, S.open && S.open.id === p.id ? S.open.ms : null, d);
      if (!info && !photos && !act && !size) return '';
      return (
        (info || act ? headHtml(TEXT.info) + info + act : '') +
        size +
        (photos ? headHtml(TEXT.media) + photos : '')
      );
    },
    design: function (d) {
      var drafts = arr(d.drafts).map(function (x) {
        var r = obj(x);
        return rowHtml(
          tagged('draft', r.id, r.name || TEXT.noName),
          [
            r.modules ? TEXT.modules + ' ' + r.modules : '',
            r.walls ? TEXT.walls + ' ' + r.walls : '',
            dayText(r.updated_at) ? dayText(r.updated_at) + TEXT.edited : '',
          ]
            .filter(Boolean)
            .join(' · ')
        );
      });
      var designs = drafts.length
        ? []
        : arr(d.designs).map(function (x) {
            var r = obj(x);
            return rowHtml(
              tagged('design', r.id, r.name || TEXT.noName),
              dayText(r.updated_at) ? dayText(r.updated_at) + TEXT.edited : ''
            );
          });
      var rows = drafts.concat(designs);
      var media = photosHtml(arr(d.renders).concat(arr(d.photos)));
      return (
        (rows.length
          ? headHtml(TEXT.designs, rows.length) + '<ul class="ps-list">' + rows.join('') + '</ul>'
          : '') + (media ? headHtml(TEXT.media) + media : '')
      );
    },
    quote: function (d, p, now) {
      var rows = arr(d.quotes).map(function (x) {
        var q = obj(x);
        return rowHtml(
          tagged(
            'design',
            q.design_id,
            (q.rev ? q.rev + TEXT.rev : TEXT.quotes) +
              (q.current ? ' · ' + TEXT.current : '') +
              (wonText(q.total) ? ' · ' + wonText(q.total) : '')
          ),
          [
            dayText(q.created_at) + TEXT.sent,
            quoteText(q, now),
            q.decided_at ? dayText(q.decided_at) : '',
          ]
            .filter(Boolean)
            .join(' · '),
          printBtn(q.id)
        );
      });
      return rows.length
        ? headHtml(TEXT.quoteDocs, rows.length) +
            '<ul class="ps-list" data-ps="quotes">' +
            rows.join('') +
            '</ul>'
        : '';
    },
    contract: function (d) {
      var status = (window.SeganOrders && window.SeganOrders.STATUS) || ORDER_STATUS;
      return arr(d.orders)
        .map(function (x) {
          var o = obj(x);
          var pays = arr(o.payments).map(function (y) {
            var pay = obj(y);
            return rowHtml(
              (PAY_STAGE[pay.stage] || pay.stage || '') +
                (wonText(pay.amount) ? ' · ' + wonText(pay.amount) : ''),
              pay.paid_on
                ? pay.paid_on.replace(/-/g, '.') + ' ' + TEXT.paid
                : pay.due_on
                  ? TEXT.due + ' ' + pay.due_on.replace(/-/g, '.')
                  : TEXT.notPaid
            );
          });
          return (
            headHtml(tagged('design', o.design_id, TEXT.orders)) +
            kvHtml([
              [TEXT.orderNo, o.order_no || TEXT.noOrderNo],
              [TEXT.state, status[o.status] || ORDER_STATUS[o.status] || ''],
              [TEXT.ordered, dayText(o.ordered_at)],
              [TEXT.amount, wonText(o.amount)],
            ]) +
            '<div class="rd-acts"><button type="button" class="mk-btn" data-act="order" data-id="' +
            esc(o.id) +
            '">' +
            esc(TEXT.openOrder) +
            '</button></div>' +
            (pays.length
              ? headHtml(TEXT.payments) +
                '<ul class="ps-list" data-ps="payments">' +
                pays.join('') +
                '</ul>'
              : '')
          );
        })
        .join('');
    },
    make: function (d, p) {
      var pp = PP();
      var work =
        pp && typeof pp.openWork === 'function' && p.status === 'active'
          ? '<div class="rd-acts"><button type="button" class="mk-btn" data-act="work" data-for="' +
            esc(p.id) +
            '">' +
            esc(TEXT.work) +
            '</button></div>'
          : '';
      var sch = schedulesHtml(d.schedules);
      var docs = docsHtml(d.documents);
      var photos = photosHtml(d.photos);
      var reqs = arr(d.requests).map(function (x) {
        var r = obj(x);
        return rowHtml(REQUEST_STATUS[r.status] || '', dayText(r.status_at), orderBtn(r));
      });
      if (!sch && !docs && !photos && !reqs.length) return '';
      return (
        (sch ? headHtml(TEXT.schedules) + sch : '') +
        work +
        (reqs.length
          ? headHtml(TEXT.requests, reqs.length) + '<ul class="ps-list">' + reqs.join('') + '</ul>'
          : '') +
        (docs ? headHtml(TEXT.docs) + docs : '') +
        (photos ? headHtml(TEXT.media) + photos : '')
      );
    },
    install: function (d) {
      var sch = schedulesHtml(d.schedules);
      var docs = docsHtml(d.documents);
      var reports = reportsHtml(d.reports);
      var photos = photosHtml(d.photos);
      return (
        (sch ? headHtml(TEXT.schedules) + sch : '') +
        (reports ? headHtml(TEXT.reports) + reports : '') +
        (photos ? headHtml(TEXT.media) + photos : '') +
        (docs ? headHtml(TEXT.docs) + docs : '')
      );
    },
    done: function (d) {
      var list = arr(d.as)
        .map(function (x) {
          var a = obj(x);
          return (
            '<div data-ps="as-item"><p class="ps-who">' +
            esc(
              [a.label || AS_STATE[a.state] || '', dayText(a.created_at)]
                .filter(Boolean)
                .join(' · ')
            ) +
            '</p>' +
            kvHtml([
              [TEXT.asBody, a.body],
              [TEXT.asReceived, dayText(a.received_at)],
              [TEXT.asDone, dayText(a.done_at)],
            ]) +
            photosHtml(
              arr(a.photo_urls).map(function (u) {
                return { url: u, label: TEXT.asPhoto, at: a.created_at };
              })
            ) +
            '</div>'
          );
        })
        .join('');
      var sch = schedulesHtml(d.schedules);
      var reports = reportsHtml(d.reports);
      return (
        (list ? headHtml(TEXT.as) + list : '') +
        (sch ? headHtml(TEXT.schedules) + sch : '') +
        (reports ? headHtml(TEXT.reports) + reports : '')
      );
    },
  };

  /**
   * 누른 단계의 칸 — stage = 띠의 그 칸, got = { loading } | { failed } | { data }, history = 일어난 일 전부
   */
  function panelHtml(stage, got, p, history, now, up) {
    var g = obj(got);
    var inner;
    if (g.loading || (!g.failed && !g.data))
      inner = '<p class="pg-empty">' + esc(TEXT.loading) + '</p>';
    else if (g.failed) inner = '<p class="pg-empty">' + esc(TEXT.stageFailed) + '</p>';
    else {
      var data = obj(g.data);
      setTags(p);
      // 올린 사진은 아래 「올린 사진」 칸이 그린다 — 단계의 원래 칸에는 그 밖의 사진만
      var own = Object.assign({}, data, {
        photos: arr(data.photos).filter(function (x) {
          return !isUpload(x);
        }),
        // 실측 칸은 올린 사진 위에 선을 긋는다 (segan/measure-marks.js)
        shots: arr(data.photos).filter(isUpload),
      });
      var make = PANELS[stage.key];
      inner = make ? make(own, obj(p), now) : '';
      var pp = PP();
      var ups = uploadsHtml(
        stage.key,
        data.photos,
        data.uploads,
        up,
        !!pp && typeof pp.sendPhoto === 'function' && typeof pp.removePhoto === 'function'
      );
      if (!inner && !arr(data.photos).some(isUpload))
        inner =
          '<p class="pg-empty">' +
          esc(stage.state === 'todo' ? TEXT.stageTodo : TEXT.stageEmpty) +
          '</p>';
      inner += ups;
    }
    var events = arr(history).filter(function (h) {
      return historyStage(h) === stage.key;
    });
    return (
      '<div class="pg-panel" data-ps="stage" data-key="' +
      esc(stage.key) +
      '">' +
      inner +
      (events.length ? headHtml(TEXT.stageHistory) + historyHtml(events) : '') +
      '</div>'
    );
  }

  /**
   * 창의 몸 — d = GET /company/projects/:id 의 data (못 읽었으면 { project: 이미 읽은 줄 }).
   * view = { stage: 펼친 단계, got: { 단계: { loading | failed | data } } } — 서버가 단계 띠를 줄 때만 쓴다
   */
  function bodyHtml(d, now, view) {
    var data = obj(d);
    var p = obj(data.project);
    var pp = PP();
    var flow = pp && typeof pp.nextOf === 'function' && p.id ? pp.nextOf(p) : null;
    var phone = obj(p.customer).phone;
    var who = whoText(p);
    var html =
      who || phone
        ? '<p class="ps-who">' +
          esc(who) +
          (typeof phone === 'string' && phone
            ? (who ? ' · ' : '') +
              '<a href="tel:' +
              esc(phone.replace(/[^0-9+]/g, '')) +
              '">' +
              esc(phone) +
              '</a>'
            : '') +
          '</p>'
        : '';
    // 보류 · 그만둠이면 그 사정을 한 줄로 (바꾸는 것은 프로젝트 줄의 「보류 · 그만둠」에서)
    if (stateText(p)) html += '<p class="ps-state" data-ps="state">' + esc(stateText(p)) + '</p>';
    // 실측 한 줄 — 프로젝트 줄과 같은 글 (2026-11-21 뒤 공정 2차. 잡고 끝내는 것은 프로젝트 줄에서)
    var visit = pp && typeof pp.visitText === 'function' ? pp.visitText(p) : '';
    if (visit) html += '<p class="ps-state" data-ps="visit">' + esc(visit) + '</p>';
    var history = arr(data.history).filter(function (h) {
      return h && typeof h.label === 'string' && h.label && whenText(h.at);
    });
    var stages = stagesOf(data);
    if (stages.length) {
      // 새 모습 — 단계 띠(누르는 칸) · 다음 할 일 · 누른 단계의 칸 · 일어난 일 모두
      var v = obj(view);
      var picked =
        stages.filter(function (s) {
          return s.key === v.stage;
        })[0] ||
        stages.filter(function (s) {
          return s.key === firstStage(stages);
        })[0];
      // 막대 파일이 없는 화면은 예전 단계 띠 그대로 (맨 위). 책갈피 막대는 아래 — 단계 칸 바로 위
      if (!v.tabs) html += stripHtml(stages, picked.key);
      if (flow)
        html +=
          (flow.note || '') +
          (flow.act ? '<div class="rd-acts">' + flow.act + (flow.tail || '') + '</div>' : '');
      // 「품목」 칸 — 품목마다 단계 · 다음 할 일 · 플래너에서 열기 (품목이 있을 때만)
      html += itemsHtml(p);
      // 「관리」 칸 — 실측 일정 · 담당자 · 작업 배정 · 보류/그만둠 · 지우기. 프로젝트 칸(segan/partner-projects.js)이 그리고 듣는다
      html += orderButtonHtml(data);
      html += '<div data-ps="manage"></div>';
      // 단계 책갈피(2026-12-08) — 프로젝트 전체의 것(다음 할 일 · 품목 · 관리) 아래, 그 단계의 칸 바로 위.
      //   막대는 같은 마디를 끼운다(paint). 막대 아래 한 줄에 고른 단계의 상태 · 날 · 일수
      if (v.tabs) html += '<div data-ps="strip"></div>' + stageNoteHtml(picked);
      html += panelHtml(picked, obj(v.got)[picked.key], p, history, now, v.up);
      if (history.length)
        html +=
          '<details class="pg-all" data-ps="history"><summary>' +
          esc(TEXT.allHistory) +
          ' <span class="ps-n">' +
          history.length +
          '</span></summary>' +
          historyHtml(history) +
          '</details>';
      return html;
    }
    if (flow) {
      html +=
        (flow.strip || '') +
        (flow.note || '') +
        (flow.act ? '<div class="rd-acts">' + flow.act + (flow.tail || '') + '</div>' : '');
    }
    if (history.length) html += secHtml('history', TEXT.history, 0, historyHtml(history));
    var designs = arr(data.designs);
    if (designs.length)
      html += secHtml(
        'designs',
        TEXT.designs,
        designs.length,
        '<ul class="ps-list">' +
          designs
            .map(function (x) {
              var r = obj(x);
              return rowHtml(
                r.name || TEXT.noName,
                dayText(r.updated_at) ? dayText(r.updated_at) + TEXT.edited : ''
              );
            })
            .join('') +
          '</ul>',
        ['p-design', TEXT.toDesign]
      );
    var quotes = arr(data.quotes);
    if (quotes.length)
      html += secHtml(
        'quotes',
        TEXT.quotes,
        quotes.length,
        '<ul class="ps-list">' +
          quotes
            .map(function (q) {
              return rowHtml(dayText(obj(q).created_at) + TEXT.sent, quoteText(q, now));
            })
            .join('') +
          '</ul>',
        ['p-quote', TEXT.toQuote]
      );
    var orders = arr(data.orders);
    var status = (window.SeganOrders && window.SeganOrders.STATUS) || ORDER_STATUS;
    if (orders.length)
      html += secHtml(
        'orders',
        TEXT.orders,
        orders.length,
        '<ul class="ps-list">' +
          orders
            .map(function (x) {
              var o = obj(x);
              var deposit =
                o.status === 'cancelled'
                  ? ''
                  : o.deposit === 'paid'
                    ? TEXT.depositPaid
                    : o.deposit === 'unpaid'
                      ? TEXT.depositUnpaid
                      : '';
              // 잔금 — 끝난 수주에서만 (잔금 줄이 없으면 적지 않는다)
              var balance =
                o.status !== 'completed'
                  ? ''
                  : o.balance === 'paid'
                    ? TEXT.balancePaid
                    : o.balance === 'unpaid'
                      ? TEXT.balanceUnpaid
                      : '';
              return rowHtml(
                (o.order_no || TEXT.noOrderNo) +
                  ' · ' +
                  (status[o.status] || ORDER_STATUS[o.status] || ''),
                [dayText(o.ordered_at), deposit, balance].filter(Boolean).join(' · '),
                '<button type="button" class="mk-btn" data-act="order" data-id="' +
                  esc(o.id) +
                  '">' +
                  esc(TEXT.open) +
                  '</button>'
              );
            })
            .join('') +
          '</ul>'
      );
    var requests = arr(data.requests);
    if (requests.length)
      html += secHtml(
        'requests',
        TEXT.requests,
        requests.length,
        '<ul class="ps-list">' +
          requests
            .map(function (x) {
              var r = obj(x);
              return rowHtml(REQUEST_STATUS[r.status] || '', dayText(r.status_at), orderBtn(r));
            })
            .join('') +
          '</ul>',
        ['p-make', TEXT.toMake]
      );
    var as = arr(data.as);
    if (as.length)
      html += secHtml(
        'as',
        TEXT.as,
        as.length,
        '<ul class="ps-list">' +
          as
            .map(function (x) {
              var r = obj(x);
              return rowHtml(AS_STATE[r.state] || '', dayText(r.created_at));
            })
            .join('') +
          '</ul>',
        ['p-as', TEXT.toAs]
      );
    return html;
  }

  function paint() {
    var O = S.open;
    if (!O) return;
    var note = O.node.querySelector('[data-ps="note"]');
    var body = O.node.querySelector('[data-ps="body"]');
    note.textContent = O.note || '';
    note.hidden = !O.note;
    // 프로젝트 색 — 창 맨 위의 색 띠 (segan/partner-projects.js 가 색을 안다. 「관리」 칸에서 바꾸면 여기도 바로)
    var pp0 = PP();
    var tone = pp0 && typeof pp0.colorOf === 'function' ? pp0.colorOf(O.id) : null;
    if (tone === null) O.node.removeAttribute('data-pj-c');
    else O.node.setAttribute('data-pj-c', String(tone));
    var stages = stagesOf(O.data);
    if (stages.length && !O.stage) {
      O.stage = hasStage(stages, O.want) ? O.want : firstStage(stages);
      O.want = '';
    }
    var tabFocus = O.tabs && O.tabs.contains(document.activeElement) ? document.activeElement : null;
    body.innerHTML = O.data
      ? bodyHtml(O.data, Date.now(), { stage: O.stage, got: O.got, up: O.up, tabs: !!O.bar })
      : '';
    // 단계 책갈피 — 같은 마디를 제자리에 (넘기는 중이면 표시는 넘김이 옮긴다)
    var strip = O.bar ? body.querySelector('[data-ps="strip"]') : null;
    if (strip) {
      strip.appendChild(O.tabs);
      O.bar.set(tabsOf(stages), O.stage, !!O.pager && O.pager.busy());
      // 다시 그리느라 막대를 뗐다 붙였다 — 책갈피에 있던 초점을 돌려 둔다 (자판으로 넘기는 사람)
      if (tabFocus) {
        var back = O.tabs.contains(tabFocus) ? tabFocus : O.tabs.querySelector('.bm-tab[aria-current="page"]');
        if (back && back.focus) back.focus();
      }
    }
    var Shell = window.SeganShell || {};
    if (Shell.applyLinkTarget)
      body.querySelectorAll('a[data-desktop-tab]').forEach(function (a) {
        Shell.applyLinkTarget(a);
      });
    if (stages.length) {
      mountManage(O, body);
      mountReport(O, body);
      loadStage(O, O.stage);
      paintShots(O);
    }
  }

  /** 「관리」 칸을 제자리에 — 같은 마디를 다시 끼워 적던 값이 남게 한다 */
  function mountManage(O, body) {
    var pp = PP();
    var slot = body.querySelector('[data-ps="manage"]');
    if (!slot || !pp || typeof pp.mountDetail !== 'function') return;
    slot.appendChild(O.manage);
    pp.mountDetail(O.manage, O.id, {
      onChange: function () {
        refresh(O);
      },
    });
  }

  /**
   * 다음 할 일이 「완료 보고」인 수주 id — 프로젝트 · 품목 줄의 다음 할 일(key report, go order:<수주 id>) 가운데.
   * 서버(workflow-api pipeline.js)는 완료된 수주에 설치 완료 보고가 없을 때 이것을 낸다.
   */
  function reportDueOf(data) {
    var p = obj(obj(data).project);
    var due = {};
    [p.next]
      .concat(
        arr(p.items).map(function (x) {
          return obj(x).next;
        })
      )
      .forEach(function (n) {
        var go = obj(n).go;
        if (obj(n).key === 'report' && typeof go === 'string' && go.indexOf('order:') === 0) due[go.slice(6)] = true;
      });
    return due;
  }
  /**
   * 설치 완료 보고를 남길 수 있는 수주 — 살아 있고 생산 중 · 설치 중인 수주, 새 것부터 (없으면 빈 목록).
   * 완료된 수주도 다음 할 일이 「완료 보고」면 (보고 없이 완료된 수주 — 2026-12-10 결정 r11: 전에는 다음 할 일만 뜨고 양식이 없었다)
   */
  function reportOrdersOf(data) {
    var due = reportDueOf(data);
    var live = arr(obj(data).orders).filter(function (o) {
      return (
        o &&
        typeof o.id === 'string' &&
        o.id &&
        (o.status === 'in_production' || o.status === 'delivered' || (o.status === 'completed' && due[o.id] === true))
      );
    });
    live.sort(function (a, b) {
      return String(b.ordered_at || '').localeCompare(String(a.ordered_at || ''));
    });
    return live;
  }
  /** 그 수주의 품목 이름 — 서버 project.items 의 order_id 로 찾는다 (workflow-api pipeline-items.js). 모르면 「수주 번호 A-002」 */
  function reportLabelOf(data, order) {
    var item = arr(obj(obj(data).project).items).filter(function (x) {
      return x && x.order_id === order.id && typeof x.label === 'string' && x.label;
    })[0];
    return item ? item.label : TEXT.orderNo + ' ' + (order.order_no || TEXT.noOrderNo);
  }
  /** 어느 품목의 보고인지 고르는 줄 — 남길 수 있는 수주가 둘 이상일 때. 고른 것은 눌린 모양 */
  function reportPickHtml(data, orders, pickedId) {
    return (
      '<p class="mk-note" id="psRepPickTitle">' +
      esc(TEXT.repPick) +
      '</p><span class="pj-press-row" role="group" aria-labelledby="psRepPickTitle">' +
      orders
        .map(function (o) {
          return (
            '<button type="button" class="pj-chip" data-act="report-pick" data-id="' +
            esc(o.id) +
            '" aria-pressed="' +
            (o.id === pickedId) +
            '">' +
            esc(reportLabelOf(data, o)) +
            '</button>'
          );
        })
        .join('') +
      '</span>'
    );
  }
  /**
   * 보고 양식 — 한 번 만들어 같은 마디를 쓴다 (다시 그려도 고른 사진 · 적던 메모가 남는다).
   * label = 어느 품목의 보고인지 (품목이 여럿인 프로젝트에서만 — 제목 앞에 적는다) · done = 이미 완료된 수주 (안내 글이 다르다)
   */
  function buildReport(O, label, done) {
    var SO = window.SeganOrders;
    var noteMax = Number(SO.REPORT_NOTE_MAX) > 0 ? Number(SO.REPORT_NOTE_MAX) : 2000;
    O.report.innerHTML =
      '<details class="od-add" data-ps="report-add"><summary>' +
      esc(label ? label + ' · ' + TEXT.repAdd : TEXT.repAdd) +
      '</summary><form class="od-form" data-ps="report-form" novalidate><p class="mk-note">' +
      esc(done ? TEXT.repLeadDone : TEXT.repLead) +
      '</p><label class="mk-input"><span>' +
      esc(TEXT.repPhotos) +
      '</span><input type="file" name="photos" accept="image/jpeg,image/png" multiple /></label>' +
      '<label class="mk-input"><span>' +
      esc(TEXT.repNote) +
      '</span><textarea name="note" rows="2" maxlength="' +
      noteMax +
      '"></textarea></label>' +
      '<p class="mk-error" role="alert" data-ps="report-err" hidden></p>' +
      '<p class="pg-up-note" role="status" data-ps="report-msg" hidden></p>' +
      '<div class="mk-acts"><button type="submit" class="mk-btn mk-btn--solid">' +
      esc(TEXT.repSend) +
      '</button></div></form></details>';
    var form = O.report.querySelector('form');
    var err = form.querySelector('[data-ps="report-err"]');
    var msg = form.querySelector('[data-ps="report-msg"]');
    var btn = form.querySelector('button[type="submit"]');
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var rep = O.rep;
      if (!rep || rep.busy) return;
      rep.busy = true;
      btn.disabled = true;
      err.hidden = true;
      var r = await SO.sendReport(rep.orderId, { note: form.elements.note.value, files: form.elements.photos.files }, function (t) {
        msg.textContent = t || '';
        msg.hidden = !t;
      });
      rep.busy = false;
      btn.disabled = false;
      msg.hidden = true;
      if (S.open !== O) return;
      if (!r || !r.ok) {
        err.textContent = (r && r.error) || TEXT.stageFailed;
        err.hidden = false;
        return;
      }
      form.reset();
      O.report.querySelector('details').open = false;
      var done = r.order_status === 'completed' ? TEXT.repDoneAll : r.order_status === 'delivered' ? TEXT.repDoneWait : TEXT.repDone;
      // 띠 · 다음 할 일 · 설치 칸(보고 줄)을 다시 읽고, 그 위에 남겼다는 글
      await refresh(O);
      if (S.open !== O) return;
      O.note = done;
      paint();
    });
  }
  /**
   * 「설치」 칸 맨 위에 보고 양식을 끼운다 — 남길 수 있는 사람(GET /orders/:id/reports 의 can_report — 대표 · 실장 · 담당자,
   * 받은 팩토리가 이끄는 수주는 팩토리가 남긴다)에게만. 수주 창 파일(segan/orders.js)이 사진 줄이기 · 올리기를 한다
   *
   * 어느 수주에 남기나 (2026-12-09 점검 — 품목이 여럿인 프로젝트에서 다른 품목 수주로 들어갔다):
   *   · 줄에서 누른 수주(open 의 opts.order) · 여기서 고른 수주(O.repPick)가 있으면 그 수주
   *   · 남길 수 있는 수주가 하나뿐이면 그 수주 (예전 그대로 바로)
   *   · 둘 이상인데 고르지 않았으면 양식을 내지 않고 어느 품목인지 고르게 한다 — 저절로 고르지 않는다
   * 누른 수주에 남길 수 없으면(생산 중 · 설치 중 · 보고를 기다리는 완료 수주가 아님 · 남길 사람이 아님) 다른 수주의 양식을 대신 펼치지 않는다.
   */
  function mountReport(O, body) {
    var SO = window.SeganOrders;
    var panel = body.querySelector('[data-ps="stage"][data-key="install"]');
    var orders = reportOrdersOf(O.data);
    if (!panel || !obj(O.got.install).data || !orders.length || !SO || typeof SO.sendReport !== 'function' || typeof SO.canReport !== 'function') return;
    // 남길 수 있는 사람인가 — 수주마다 한 번만 묻는다. 다 물은 뒤에 그린다
    var asking = false;
    orders.forEach(function (o) {
      if (Object.prototype.hasOwnProperty.call(O.repCan, o.id)) {
        if (O.repCan[o.id] === null) asking = true;
        return;
      }
      asking = true;
      O.repCan[o.id] = null;
      Promise.resolve(SO.canReport(o.id))
        .catch(function () {
          return false;
        })
        .then(function (ok) {
          O.repCan[o.id] = ok === true;
          if (S.open === O) paint();
        });
    });
    if (asking) return;
    var can = orders.filter(function (o) {
      return O.repCan[o.id] === true;
    });
    if (!can.length) {
      O.wantReport = false;
      return;
    }
    var picked =
      can.filter(function (o) {
        return o.id === O.repPick;
      })[0] || null;
    if (O.repPick && !picked) {
      O.repPick = '';
      O.wantReport = false;
    }
    var target = picked || (can.length === 1 ? can[0] : null);
    if (target) {
      if (!O.rep || O.rep.orderId !== target.id) {
        O.rep = { orderId: target.id, busy: false };
        var named = can.length > 1 || arr(obj(obj(O.data).project).items).length > 1;
        buildReport(O, named ? reportLabelOf(O.data, target) : '', target.status === 'completed');
      }
      panel.insertBefore(O.report, panel.firstChild);
    }
    if (can.length > 1) {
      O.repPickBox.innerHTML = reportPickHtml(O.data, can, target ? target.id : '');
      panel.insertBefore(O.repPickBox, panel.firstChild);
    }
    if (!O.wantReport) return;
    // 다음 할 일 「설치 완료 보고」로 왔다 — 양식을 펼치고 그리로. 아직 고르지 않았으면 고르는 줄로
    O.wantReport = false;
    var to = target ? O.report : O.repPickBox;
    if (target) O.report.querySelector('details').open = true;
    if (typeof to.scrollIntoView === 'function') to.scrollIntoView({ block: 'start' });
    var first = to.querySelector(target ? 'input[type="file"]' : 'button');
    if (first && first.focus) first.focus({ preventScroll: true });
  }

  /** 「관리」 칸에서 한 일로 프로젝트가 바뀌었다 — 띠 · 다음 할 일 · 단계 칸을 다시 읽는다 */
  async function refresh(O) {
    var pp = PP();
    if (S.open !== O || !pp) return;
    var r = await pp.readProject(O.id);
    if (S.open !== O) return;
    if (r && r.ok && r.data && typeof r.data === 'object' && obj(r.data.project).id === O.id) {
      O.data = r.data;
      O.got = {};
      O.note = '';
    }
    paint();
  }

  /** 그 단계의 자료를 읽는다 — 한 번 읽은 단계는 다시 읽지 않는다 (못 읽은 단계는 칸을 다시 누르면 읽는다) */
  async function loadStage(O, key) {
    var pp = PP();
    if (!key || O.got[key] || !pp || typeof pp.readStage !== 'function') return;
    O.got[key] = { loading: true };
    paint();
    var r = await pp.readStage(O.id, key);
    if (S.open !== O) return;
    O.got[key] = r && r.ok && r.data ? { data: r.data } : { failed: true };
    paint();
  }

  // ── 단계 칸에 사진 올리기 · 지우기 (DB 0083) ─────────────────
  var UP_EDGE = 2048; // 긴 변 — 넘으면 줄여 올린다
  var UP_PIXELS = 3600000; // 서버가 받는 화소 수(375만)보다 조금 작게
  var UP_BYTES = 4 * 1024 * 1024;
  /** 올릴 사진을 서버가 받는 크기로 — 줄일 길이 없으면 JPEG · PNG 만 그대로, 그 밖은 null */
  async function shrinkPhoto(file) {
    var plain = !!file && (file.type === 'image/jpeg' || file.type === 'image/png');
    try {
      if (typeof window.createImageBitmap !== 'function') return plain ? file : null;
      var bmp = await window.createImageBitmap(file);
      var k = Math.min(
        1,
        UP_EDGE / Math.max(bmp.width, bmp.height),
        Math.sqrt(UP_PIXELS / (bmp.width * bmp.height))
      );
      if (k === 1 && file.size <= UP_BYTES && plain) return file;
      var c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bmp.width * k));
      c.height = Math.max(1, Math.round(bmp.height * k));
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      var blob = await new Promise(function (ok) {
        c.toBlob(ok, 'image/jpeg', 0.85);
      });
      return blob || (plain ? file : null);
    } catch {
      return plain ? file : null;
    }
  }
  /** 고른 사진을 그 단계에 차례로 올린다 — 올린 것은 읽어 둔 단계 자료 맨 앞에 끼운다 (다시 읽지 않는다) */
  async function uploadPhotos(O, key, files) {
    var pp = PP();
    var d = O.got[key] && O.got[key].data;
    if (!pp || typeof pp.sendPhoto !== 'function' || !d || obj(O.up).busy) return;
    var info = obj(d.uploads);
    var room = Math.max(0, (Number(info.max) || 0) - (Number(info.count) || 0));
    var all = Array.prototype.slice.call(files || []);
    var list = all.slice(0, room);
    if (!list.length) return;
    var up = (O.up = { key: key, busy: true, msg: '', err: '', ask: '' });
    var done = 0;
    for (var i = 0; i < list.length; i++) {
      up.msg = TEXT.uploading + ' (' + (i + 1) + '/' + list.length + ')';
      paint();
      var blob = await shrinkPhoto(list[i]);
      var r = blob ? await pp.sendPhoto(O.id, key, blob) : { ok: false, message: TEXT.uploadType };
      if (S.open !== O || O.up !== up) return;
      if (!r.ok || !r.data) {
        up.err = r.message || TEXT.uploadFail;
        break;
      }
      d.photos = [r.data].concat(arr(d.photos));
      d.uploads = Object.assign({}, info, { count: (Number(obj(d.uploads).count) || 0) + 1 });
      done += 1;
    }
    // 사진 위 선을 적는 중이면 방금 올린 사진을 고른다 (바로 그 위에 긋게)
    if (done && key === 'measure' && O.ms && O.ms.mk && O.ms.draft) O.ms.draft.file = obj(arr(d.photos)[0]).id || '';
    up.busy = false;
    up.msg = up.err
      ? ''
      : done + TEXT.uploaded + (all.length > list.length ? ' ' + TEXT.uploadSome : '');
    paint();
  }
  /** 올린 사진 한 장을 지운다 (두 번 눌러서) */
  async function removePhoto(O, fileId) {
    var pp = PP();
    var key = O.stage;
    var d = O.got[key] && O.got[key].data;
    if (!pp || typeof pp.removePhoto !== 'function' || !d || !fileId || obj(O.up).busy) return;
    var up = (O.up = { key: key, busy: true, msg: '', err: '', ask: fileId });
    paint();
    var r = await pp.removePhoto(O.id, fileId);
    if (S.open !== O || O.up !== up) return;
    up.busy = false;
    up.ask = '';
    // 이미 지워진 것(404)도 화면에서 뺀다
    if (r.ok || r.status === 404) {
      var before = arr(d.photos).length;
      d.photos = arr(d.photos).filter(function (x) {
        return !(isUpload(x) && x.id === fileId);
      });
      if (d.photos.length < before)
        d.uploads = Object.assign({}, obj(d.uploads), {
          count: Math.max(0, (Number(obj(d.uploads).count) || 0) - 1),
        });
    } else up.err = r.message || TEXT.photoDelFail;
    paint();
  }
  /** 실측 적기 칸의 글 — 고칠 거리에 바로 적는다 (다시 그려도 남게) */
  function onInput(e) {
    var O = S.open;
    var el = e.target;
    if (!O || !O.ms || !O.ms.draft || !el || !el.getAttribute) return;
    if (el.matches && el.matches('input[data-mm]') && marksInput(O, el)) return;
    var group = el.getAttribute('data-ms');
    var f = el.getAttribute('data-f');
    var dr = O.ms.draft;
    if (group === 'wall') {
      var w = dr.walls[Number(el.getAttribute('data-i'))];
      if (w && /^(name|length|ceiling|depth)$/.test(f)) w[f] = el.value;
    } else if (group === 'demo' && (DEMO_PARTS.indexOf(f) >= 0 || f === 'note')) dr.demo[f] = el.value;
  }
  /** 실측 적기 단추 — 열기 · 벽 더하기 · 빼기 · 철거 고르기 · 저장 · 그만 */
  async function measureAct(O, act, btn) {
    var got = O.got.measure && O.got.measure.data;
    var size = got ? obj(got.size) : {};
    var ms = O.ms;
    if (act === 'ms-edit' && byMarks(size)) {
      // 사진 위 선으로 적는다 — 가장 새 사진부터 (없으면 사진 올리기부터)
      O.ms = { edit: true, mk: true, busy: false, err: '', msg: '', draft: MM().draftOf(size.marks, size.measure) };
      paint();
      var shot = O.node.querySelector('[data-ps="mm"]');
      if (shot && shot.scrollIntoView) shot.scrollIntoView({ block: 'nearest' });
      return;
    }
    if (act === 'ms-edit') {
      O.ms = { edit: true, busy: false, err: '', msg: '', draft: measureDraftOf(size.measure) };
      paint();
      var first = O.node.querySelector('[data-ms="wall"]');
      if (first && first.focus) first.focus();
      return;
    }
    if (!ms || !ms.edit || ms.busy) return;
    if (act === 'ms-cancel') O.ms = null;
    else if (act === 'ms-add' && ms.draft.walls.length < MS_WALLS_MAX)
      ms.draft.walls.push({ name: '', length: '', ceiling: '', depth: '' });
    else if (act === 'ms-del') ms.draft.walls.splice(Number(btn.getAttribute('data-i')), 1);
    else if (act === 'ms-demo') ms.draft.state = btn.getAttribute('data-v') || '';
    else if (act === 'ms-save') {
      var pp = PP();
      if (!pp || typeof pp.saveMeasure !== 'function' || !got) return;
      ms.busy = true;
      ms.err = '';
      paint();
      var r = await pp.saveMeasure(O.id, measureBodyOf(ms.draft));
      if (S.open !== O || O.ms !== ms) return;
      ms.busy = false;
      if (r && r.ok && r.data) {
        got.size = { ready: true, measure: r.data.measure, tolerance: r.data.tolerance };
        O.ms = { edit: false, msg: TEXT.sizeSaved };
      } else ms.err = (r && r.message) || TEXT.sizeFail;
    }
    paint();
  }
  /** 사진 위 선 적기 단추 — 사진 · 그룹 고르기 · 줄 지우기 · 치수만 추가 · 철거 · 저장 · 그만 (segan/measure-marks.js) */
  async function marksAct(O, act, btn) {
    var mm = MM();
    var ms = O.ms;
    var got = O.got.measure && O.got.measure.data;
    if (!mm || !ms || !ms.edit || !ms.mk || ms.busy) return;
    if (act === 'mk-cancel') O.ms = null;
    else if (act === 'mk-save') {
      var pp = PP();
      if (!pp || typeof pp.saveMeasure !== 'function' || !got) return;
      ms.busy = true;
      ms.err = '';
      paint();
      var r = await pp.saveMeasure(O.id, mm.bodyOf(ms.draft));
      if (S.open !== O || O.ms !== ms) return;
      ms.busy = false;
      if (r && r.ok && r.data) {
        got.size = {
          ready: true,
          measure: r.data.measure,
          tolerance: r.data.tolerance,
          marks_ready: r.data.marks_ready === true,
          marks: arr(r.data.marks),
        };
        O.ms = { edit: false, msg: TEXT.sizeSaved };
      } else ms.err = (r && r.message) || TEXT.sizeFail;
    } else if (!mm.act(ms, act, btn)) return;
    paint();
    if (act === 'mk-bare') focusMark(O, ms.draft.lines.length - 1);
  }
  /** 그 선의 치수 칸에 초점 — 선을 긋거나 줄을 더한 바로 뒤 */
  function focusMark(O, i) {
    var el = O.node.querySelector('input[data-mm="mm"][data-i="' + i + '"]');
    if (el && el.focus) el.focus({ preventScroll: false });
  }
  /** 사진 위 선 적기의 글 칸 · 종류 고르기 → 다뤘나 */
  function marksInput(O, el) {
    var mm = MM();
    if (!mm || !O.ms || !O.ms.edit || !O.ms.mk || !el.getAttribute || !el.getAttribute('data-mm')) return false;
    if (!el.closest || !el.closest('[data-ps="mm"]')) return false;
    var f = el.getAttribute('data-mm');
    var i = el.getAttribute('data-i');
    // 철거 선이 생기거나 없어지면 철거 칸의 모양이 바뀐다 — 다시 그리고 적던 칸으로 돌아온다
    if (mm.input(O.ms, el, O.node)) {
      paint();
      var back = O.node.querySelector('[data-mm="' + f + '"][data-i="' + i + '"]');
      if (back && back.focus) back.focus();
    }
    return true;
  }
  function onChange(e) {
    var O = S.open;
    var el = e.target;
    if (O && el && el.matches && el.matches('select[data-mm="kind"]') && marksInput(O, el)) return;
    if (!O || !el || !el.matches || !el.matches('input[type="file"][data-ps="file"]')) return;
    if (O.manage && O.manage.contains(el)) return;
    var files = el.files;
    uploadPhotos(O, el.getAttribute('data-key') || O.stage, files);
  }

  /** 상담의 연출컷 — 본인 토큰으로 받아 그 칸에 채운다 (못 받으면 칸을 뺀다) */
  function paintShots(O) {
    var pp = PP();
    O.node.querySelectorAll('a[data-shot]').forEach(function (a) {
      var id = a.getAttribute('data-shot');
      var put = function (url) {
        if (!url) {
          var li = a.closest('li');
          if (li && li.parentNode && li.parentNode.children.length === 1) li.parentNode.remove();
          else if (li) li.remove();
          return;
        }
        a.href = url;
        a.querySelector('img').src = url;
        a.hidden = false;
      };
      if (O.shots[id] !== undefined) return put(O.shots[id]);
      if (!pp || typeof pp.fetchRaw !== 'function') return;
      O.shots[id] = '';
      pp.fetchRaw('/company/consults/' + encodeURIComponent(id) + '/image')
        .then(function (res) {
          return res && res.ok ? res.blob() : null;
        })
        .then(function (blob) {
          O.shots[id] =
            blob && window.URL && window.URL.createObjectURL
              ? window.URL.createObjectURL(blob)
              : '';
          if (S.open === O) paint();
        })
        .catch(function () {
          O.shots[id] = '';
        });
    });
  }

  /** 문서를 새 창에 — 인쇄 화면은 로그인이 필요해 받아서 쓴다 (segan/project-work.js openPrint 와 같은 방식) */
  async function openPrint(O, docId, path) {
    var pp = PP();
    if (!docId || !pp || typeof pp.fetchRaw !== 'function') return;
    var win = window.open('', '_blank');
    var fail = function (text) {
      try {
        if (win) win.close();
      } catch {
        /* 이미 닫혔다 */
      }
      O.note = text;
      paint();
    };
    if (!win) return fail(TEXT.popup);
    var res = await pp.fetchRaw(path || '/documents/' + encodeURIComponent(docId) + '/print');
    if (!res || !res.ok) return fail(TEXT.printFailed);
    var html = await res.text();
    win.document.open();
    win.document.write(html);
    win.document.close();
  }

  /** 창을 닫고 그 화면으로 — 닫기의 뒤로 가기가 끝난 뒤에 주소를 바꾼다 */
  function leaveTo(hash) {
    var O = S.open;
    var done = O && O.handle && typeof O.handle.close === 'function' ? O.handle.close('nav') : null;
    var move = function () {
      window.location.hash = hash;
    };
    if (done && typeof done.then === 'function') done.then(move, move);
    else move();
  }

  function onClick(e) {
    var O = S.open;
    if (!O || !e.target || !e.target.closest) return;
    // 「관리」 칸 안의 누름은 프로젝트 칸이 듣는다 — 여기서 또 하지 않는다
    if (O.manage && O.manage.contains(e.target)) return;
    var btn = e.target.closest('[data-act]');
    if (btn && !btn.disabled) {
      var act = btn.getAttribute('data-act');
      var id = btn.getAttribute('data-id') || '';
      var pp = PP();
      if (act.indexOf('ms-') === 0) {
        measureAct(O, act, btn);
        return;
      }
      if (act.indexOf('mk-') === 0) {
        marksAct(O, act, btn);
        return;
      }
      if (act.indexOf('ci-') === 0) {
        consultItemsAct(O, act, btn);
        return;
      }
      if (act === 'stage') {
        var key = btn.getAttribute('data-key') || '';
        showStage(O, key);
        var again = O.node.querySelector('[data-act="stage"][data-key="' + key + '"]');
        if (again && again.focus) again.focus();
      } else if (act === 'report-pick') {
        // 어느 품목의 설치 완료 보고인가 — 고르면 그 수주의 양식을 펼친다 (보내는 중에는 바꾸지 않는다)
        if (id && !(O.rep && O.rep.busy)) {
          O.repPick = id;
          O.wantReport = true;
          paint();
        }
      } else if (act === 'photo-del') {
        if (!obj(O.up).busy) {
          O.up = { key: O.stage, busy: false, msg: '', err: '', ask: id };
          paint();
          var yes = O.node.querySelector('[data-act="photo-del-yes"]');
          if (yes && yes.focus) yes.focus();
        }
      } else if (act === 'photo-del-no') {
        if (!obj(O.up).busy) {
          O.up = null;
          paint();
        }
      } else if (act === 'photo-del-yes') {
        removePhoto(O, id);
      } else if (act === 'print') {
        openPrint(O, id);
      } else if (act === 'make-order') {
        // 제작의뢰서 — 제작 의뢰 줄 (팩토리를 고른 뒤)
        openPrint(O, id, '/production-requests/' + encodeURIComponent(id) + '/order');
      } else if (act === 'work' && pp && typeof pp.openWork === 'function') {
        // 작업 배정 — 이 창의 「관리」 칸에서 펼친다. 다음 할 일 단추(data-id = 수주)는 못 열면 수주 창으로 (2026-12-04 4차)
        if (!pp.openWork(btn.getAttribute('data-for') || '') && id && typeof pp.runNext === 'function')
          pp.runNext('next-sheet', id);
      } else if (act === 'status' && pp && typeof pp.openStatus === 'function') {
        // 보류를 다시 볼 날 — 「관리」 칸의 다시 진행 · 그만둠
        pp.openStatus(btn.getAttribute('data-for') || '');
      } else if (act === 'order') {
        var Orders = window.SeganOrders;
        var projectId = O.id;
        var opened =
          Orders && typeof Orders.open === 'function'
            ? Orders.open(id, { onClose: function () { backToProject(projectId); } })
            : null;
        // 수주 창이 이 창을 바꾼다. 못 열면 계약 화면으로
        Promise.resolve(opened).then(function (ok) {
          if (!ok) leaveTo('#p-contract');
        });
      } else if (
        (act === 'next-sheet' || act === 'next-order' || act === 'next-start') &&
        pp &&
        typeof pp.runNext === 'function'
      ) {
        // 설치일 정하기 · 완료 보고 — 수주 창의 그 칸으로 (data-focus, 2026-12-04 4차).
        // 생산 시작 · 설치로 넘기기 · 계약 만들기 · 제작 시작은 묻는 창 (2026-12-07 D6 · D7 · F34)
        pp.runNext(
          act,
          id,
          btn.getAttribute('data-focus') || '',
          btn.getAttribute('data-next') || '',
          btn.getAttribute('data-project') || '',
          btn.getAttribute('data-total') || ''
        );
      } else if ((act === 'visit' || act === 'next-visit-done') && pp) {
        // 실측 — 이 창의 「관리」 칸에서 한다 (실측 칸을 펼치거나, 그 자리에서 끝낸다). 관리 칸이 없으면(옛 프로젝트 칸) 닫고 줄에서
        var target = btn.getAttribute('data-for') || '';
        var after = function () {
          if (act === 'visit' && typeof pp.openVisit === 'function') pp.openVisit(target);
          else if (act === 'next-visit-done' && typeof pp.runNext === 'function')
            pp.runNext(act, target);
        };
        if (typeof pp.mountDetail === 'function') after();
        else {
          var closing =
            O.handle && typeof O.handle.close === 'function' ? O.handle.close('nav') : null;
          if (closing && typeof closing.then === 'function') closing.then(after, after);
          else after();
        }
      }
      return;
    }
    // 창 안의 앱 화면 링크 — 창을 닫고 간다 (새 탭으로 여는 누름 · 밖으로 나가는 링크는 그대로)
    var a = e.target.closest('a[href^="#"]');
    if (
      !a ||
      e.defaultPrevented ||
      e.button > 0 ||
      e.metaKey ||
      e.ctrlKey ||
      e.shiftKey ||
      e.altKey
    )
      return;
    e.preventDefault();
    leaveTo(a.getAttribute('href'));
  }

  /** 열 수 있나 — 시트와 프로젝트 칸이 있고, 프로젝트를 읽는 길이 있다 */
  function canOpen() {
    var Shell = window.SeganShell;
    var pp = PP();
    return !!(
      Shell &&
      Shell.sheet &&
      typeof Shell.sheet.open === 'function' &&
      pp &&
      typeof pp.readProject === 'function'
    );
  }

  /** 프로젝트 창을 연다. 이미 읽은 줄이 있으면 그것으로 먼저 그리고, 서버에서 읽어 채운다 */
  /**
   * 수주 창을 닫으면 — 목록을 새로 읽고 이 프로젝트 창을 다시 연다 (상태 · 할 일이 바뀌었을 수 있다).
   * 이미 다른 창이 열려 있으면 그대로 둔다 (2026-12-05 리허설 F19)
   */
  function backToProject(projectId) {
    var pp = PP();
    var reloaded = pp && typeof pp.reload === 'function' ? pp.reload() : null;
    Promise.resolve(reloaded)
      .catch(function () {})
      .then(function () {
        if (S.open) return;
        var Shell = window.SeganShell;
        if (Shell && Shell.sheet && typeof Shell.sheet.current === 'function' && Shell.sheet.current()) return;
        open(projectId);
      });
  }

  /**
   * 한 건 창을 연다. opts(2026-12-08 책갈피 개편 — 줄의 단추가 그 일을 하는 단계로 바로 데려간다):
   *   stage = 처음 펼칠 단계 (그 프로젝트에 없는 단계면 지금 단계) · focus = true 단계 책갈피가 보이게 창을 내려 준다 ·
   *   'report' 「설치」 칸의 완료 보고 양식을 펼치고 그리로 · order = 그 보고를 남길 수주 (줄에서 누른 다음 할 일의 수주 —
   *   없으면 남길 수 있는 수주가 하나일 때만 바로, 둘 이상이면 어느 품목인지 고르게 한다).
   *   이미 그 프로젝트로 열려 있으면 그 단계로만 넘긴다.
   */
  async function open(id, opts) {
    if (!canOpen() || typeof id !== 'string' || !id) return false;
    var want = obj(opts);
    var wantStage = typeof want.stage === 'string' ? want.stage : '';
    var wantOrder = want.focus === 'report' && typeof want.order === 'string' ? want.order : '';
    if (S.open && S.open.id === id) {
      var live = S.open;
      if (want.focus === 'report') {
        live.wantReport = true;
        if (wantOrder) live.repPick = wantOrder;
      }
      if (wantStage && wantStage !== live.stage && hasStage(stagesOf(live.data), wantStage))
        showStage(live, wantStage);
      else if (want.focus === 'report') paint();
      if (want.focus === true) focusStage(live);
      return true;
    }
    var pp = PP();
    var items = pp.state && pp.state.data ? arr(pp.state.data.items) : [];
    var row = items.filter(function (x) {
      return x && x.id === id;
    })[0];
    var node = document.createElement('div');
    node.className = 'od-detail ps';
    node.innerHTML =
      '<p class="me-pt-msg" role="status" data-ps="note"></p><div data-ps="body"></div>';
    node.addEventListener('click', onClick);
    node.addEventListener('change', onChange);
    node.addEventListener('input', onInput);
    var O = {
      id: id,
      node: node,
      handle: null,
      data: row ? { project: row } : null,
      note: TEXT.loading,
      stage: '', // 펼친 단계
      want: wantStage, // 처음 펼칠 단계 (open 의 opts.stage — 단계 줄이 온 뒤 한 번 쓴다)
      focus: want.focus === true, // 단계 줄이 오면 책갈피가 보이게 한 번 내려 준다
      got: {}, // 단계 → { loading | failed | data }
      shots: {}, // 상담 id → 연출컷 blob 주소 ('' = 못 받음)
      up: null, // 사진 올리기 · 지우기 상태 { key, busy, msg, err, ask }
      ci: null, // 상담 품목 고치기 상태 { id, items, busy, err }
      tabs: null, // 단계 책갈피 막대 마디 · 막대 · 넘김 (mountTabs — 막대 파일이 없으면 셋 다 null)
      bar: null,
      pager: null,
      undraw: null, // 사진 위 선 긋기 손잡이를 떼는 함수
      ms: null, // 실측 치수 · 철거 적기 상태 { edit, busy, err, msg, draft } (DB 0089)
      manage: document.createElement('div'), // 「관리」 칸 자리 — 다시 그려도 같은 마디를 끼운다
      report: document.createElement('div'), // 설치 완료 보고 양식 — 같은 마디 (고른 사진 · 메모가 남게)
      rep: null, // 보고 상태 { orderId, busy } — 양식이 향하는 수주
      repCan: {}, // 수주 id → 남길 수 있나 (null 묻는 중 | true | false — GET /orders/:id/reports 의 can_report)
      repPick: wantOrder, // 보고를 남길 수주 — 줄에서 누른 것(opts.order) · 고르는 줄에서 고른 것 ('' = 아직)
      repPickBox: document.createElement('div'), // 어느 품목인지 고르는 줄 (남길 수 있는 수주가 둘 이상일 때)
      wantReport: want.focus === 'report', // 다음 할 일 「설치 완료 보고」로 열었다 — 양식을 펼친다
    };
    O.repPickBox.className = 'pj-press ps-rep-pick';
    O.repPickBox.setAttribute('data-ps', 'report-pick');
    O.repPickBox.setAttribute('data-no-swipe', '');
    S.open = O;
    mountTabs(O);
    // 실측 사진 위에 선 긋기 (segan/measure-marks.js) — 그은 뒤 그 선의 치수 칸으로
    if (MM())
      O.undraw = MM().draw(
        node,
        function () {
          return O.ms && O.ms.edit && O.ms.mk ? O.ms : null;
        },
        function () {
          paint();
          focusMark(O, O.ms.draft.lines.length - 1);
        }
      );
    O.handle = window.SeganShell.sheet.open({
      title: (row && row.title) || TEXT.noTitle,
      body: node,
      kind: 'sheet',
      onClose: function () {
        if (S.open === O) S.open = null;
        if (O.pager) O.pager.off();
        if (O.undraw) O.undraw();
        var pp2 = PP();
        if (pp2 && typeof pp2.unmountDetail === 'function') pp2.unmountDetail(O.manage);
      },
    });
    paint();
    var r = await pp.readProject(id);
    if (S.open !== O) return true; // 그 사이에 닫았다
    if (r && r.ok && r.data && typeof r.data === 'object' && obj(r.data.project).id === id) {
      O.data = r.data;
      O.note = '';
    } else {
      O.note = r && r.status === 404 && !row ? TEXT.none : TEXT.failed;
    }
    paint();
    if (O.focus && stagesOf(O.data).length) {
      O.focus = false;
      focusStage(O);
    }
    return true;
  }

  /** 열린 창을 닫는다 — 「관리」 칸에서 프로젝트를 휴지통으로 옮긴 뒤 (segan/partner-projects.js) */
  function close() {
    var O = S.open;
    return O && O.handle && typeof O.handle.close === 'function' ? O.handle.close() : null;
  }

  // ── 주소로 열기 — me.html#<화면>?project=<번호> (연출컷 결과의 「프로젝트 열기」 — segan/render-attach.js) ──
  //   이 파일은 me.js 보다 먼저 실린다. ?project= 를 떼고 화면 이름만 남겨 두면 me.js 가 그 화면을 열고,
  //   프로젝트 목록이 온 뒤(segan/partner-projects.js 가 서버 주소 · 로그인을 안다) 그 프로젝트 한 건 창을 연다.
  //   번호는 주소에 남기지 않는다 — 새로 고치거나 뒤로 가도 창이 다시 열리지 않는다. 목록이 오지 않으면(구성원이 아님) 그만둔다
  var LINK_RE = /^#([a-z][a-z0-9-]*)\?project=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
  var LINK_WAIT_MS = 20000;
  var LINK_TICK_MS = 200;

  /** 주소의 ?project= 번호 — 있으면 주소에서 떼고 돌려준다 (없으면 '') */
  function takeLink() {
    var m = LINK_RE.exec(String(window.location.hash || ''));
    if (!m) return '';
    try {
      window.history.replaceState(
        window.history.state,
        '',
        window.location.pathname + window.location.search + '#' + m[1]
      );
    } catch {
      // 주소를 못 고쳐도 창은 연다
    }
    return m[2].toLowerCase();
  }

  /** 프로젝트 목록이 오면 그 프로젝트 창을 연다 (LINK_WAIT_MS 까지 기다린다) */
  function openWhenReady(id) {
    var until = Date.now() + LINK_WAIT_MS;
    var tick = function () {
      var pp = PP();
      if (canOpen() && pp.state && pp.state.data) {
        open(id);
        return;
      }
      if (Date.now() < until) window.setTimeout(tick, LINK_TICK_MS);
    };
    tick();
  }

  /**
   * 목록 줄에서 프로젝트 서류를 그 장으로 연다 — 계약 표 · 수금 표 · 견적서 줄 · 달력 · 제작 의뢰 · 고객 · 지도 · A/S 함
   * (업무 흐름 개편 정16, 2026-12-12 대표님 「어디서 눌러도 그 프로젝트의 서류가 그 칸으로」).
   * 프로젝트 번호가 없거나 서류를 열 수 없는 화면이면 false — 부른 쪽이 하던 대로 (수주 창 등) 연다
   */
  var ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  /** 새 흐름 스위치를 켠 기기인가 (segan/flow-switch.js — 2026-12-12 「스위치 달고 올리기」) */
  function flowOn() {
    var F = window.SeganFlow;
    return !!F && typeof F.on === 'function' && F.on() === true;
  }
  /** 목록 줄에서 서류를 열 수 있는가 — 스위치를 켠 기기이고 서류를 열 수 있는 화면일 때 */
  function canOpenAt() {
    return flowOn() && canOpen();
  }
  function openAt(projectId, stage) {
    var id = String(projectId || '').toLowerCase();
    if (!ID_RE.test(id) || !canOpenAt()) return false;
    open(id, { stage: typeof stage === 'string' ? stage : '', focus: true });
    return true;
  }

  var linked = takeLink();
  if (linked) openWhenReady(linked);

  window.SeganProjectSheet = {
    repaint: paint, // 다시 읽지 않고 그리기만 (프로젝트 색을 바꿨을 때 — segan/partner-projects.js)
    TEXT: TEXT,
    LINK_RE: LINK_RE,
    state: S,
    whenText: whenText,
    quoteText: quoteText,
    byText: byText,
    stateText: stateText,
    whoText: whoText,
    stagesOf: stagesOf,
    firstStage: firstStage,
    historyStage: historyStage,
    panelHtml: panelHtml,
    itemsHtml: itemsHtml,
    uploadsHtml: uploadsHtml,
    sizeHtml: sizeHtml,
    demolitionText: demolitionText,
    measureDraftOf: measureDraftOf,
    measureBodyOf: measureBodyOf,
    bodyHtml: bodyHtml,
    canOpen: canOpen,
    open: open,
    openAt: openAt,
    canOpenAt: canOpenAt,
    flowOn: flowOn,
    close: close,
  };
})();
