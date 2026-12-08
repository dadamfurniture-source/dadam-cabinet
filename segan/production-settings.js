/* ============================================================
   segan/production-settings.js — 「생산 › 생산 설정」 (segan/me.html #productionSettings)

   PC 화면 production.html(생산 현황판)의 「표준시간 · 인력 설정」을 앱 안으로 옮긴 것 — 서버 · 권한은 그대로, 화면만.
   (마이페이지 B안 4단계 — 화면마다 PR 하나)

   누가 보나  다담 공장 구성원(account-api GET /partner/me 의 hq_member) · 협력업체의 대표 · 실장 가운데
             서버가 설정을 내주는 사람 (GET /production/settings — 원가 설정은 대표 · 실장 · 공장 관리자만, 나머지는 403).
             다담 본사 구성원 · 업체 직원 · 고객에게는 그려지지 않는다.
             segan/me.js 가 업체 칸(segan/partner.js)을 읽은 뒤 SeganProductionSettings.load(sb, session, partnerMe) 를
             부른다. 이 칸을 그렸을 때 업체 칸(#partner)을 연다.
   서버      workflow-api (본인 토큰 · 응답은 { success, data } · 오류는 { success:false, message, code })
               GET  /production/settings   { settings(기본값을 채운 것), saved(저장된 그대로 · 없으면 null), hq }
                                           hq === false 면 협력업체 설정 (견적 · 외주 발주에만 쓰인다)
               POST /production/settings   { standards, crew, costs, leads, quote, vendors, countertop [, holidays] }
                                           → { settings, saved } — 서버는 보낸 묶음만 남긴다 (과세 설정 tax 만 지킨다)
   화면      묶음 일곱(표준시간 · 인력 · 인건비 · 외주 단가 · 외주 업체 · 상판 · 납기 · 견적) — 칸 이름은 production.html 과 같다.
             그 아래 「플래너 색 목록」 (2026-11-17 사장님 「팩토리마다 자기 목록」) — 간편 플래너 색상 탭에서 고를
             몸통 색 · 우라 색 이름을 한 줄에 하나씩 적는다 (settings.colors { body, back }). PC 화면에는 없는 칸이다.
             「설정 저장」은 위 · 아래에 하나씩 (칸이 많다), 결과 글은 단추 옆에.
   저장      production.html 과 같은 꼴로 보낸다 — 빈 숫자 칸은 빼고(서버 기본값으로 돌아간다), 상판 업체는 빈 글도 보낸다.
             이 화면에 칸이 없는 값(공휴일 holidays · 원판 기준 quote.sheetBasis)은 저장돼 있던 그대로 다시 실어 지킨다.
   못 읽으면  칸째 감춘다 (403 · 오류 · 끊김). 저장이 안 되면 서버 글을 단추 옆에, 서버가 짚은 칸에 표시한다.
   정보      원가 · 마진 · 업체 이름은 화면에만 그린다 — 알림 · 주소 · 기기 저장에 싣지 않는다.
   ============================================================ */
/* global window, document, fetch */
(function () {
  'use strict';

  // 묶음 차례 · 칸 이름 — production.html LABELS 와 같다
  var GROUPS = ['standards', 'crew', 'costs', 'vendors', 'countertop', 'leads', 'quote'];
  var GROUP_TITLE = {
    standards: '표준시간 (초)',
    crew: '인력',
    costs: '인건비 · 외주 단가 (원)',
    vendors: '외주 업체',
    countertop: '상판',
    leads: '납기',
    quote: '견적',
  };
  var LABELS = {
    standards: {
      cutPerSheet: '재단 원판 1장',
      cutPerJob: '현장당 자재 피킹',
      edgePerFace: '엣지 부재 1면',
      asmPerBox: '통 조립 1통',
      asmPerDrawer: '서랍 1개',
      asmPerDoor: '도어 1짝 (검수+달기)',
      asmPerShelf: '선반 1장',
      asmPerLeg: '다리발 1개',
      asmPerRod: '옷봉 1개',
      packPerBox: '완성 검수·포장 1통',
    },
    crew: {
      hoursPerDay: '하루 근무시간',
      util: '실작업 비율 (0~1)',
      cutters: '재단 기사 (명)',
      edgeMachines: '엣지밴더 (대)',
      edgeMaxOvertimeHours: '알바 연장 최대 (시간)',
      assemblers: '조립 기사 기본 (명)',
      assemblersMaxExtra: '조립 추가 최대 (명)',
    },
    costs: {
      assemblerDay: '조립 일당',
      partTimeHourly: '알바 시급',
      outsourceCutEdgePerSheet: '재단+엣지 외주 (PB 1장)',
    },
    vendors: {
      door: '도어 외주 업체',
      cutEdge: '재단+엣지 외주 업체',
      topMarble: '인조대리석 상판 업체',
      topStone: '엔지니어드 스톤 상판 업체',
      topCeramic: '세라믹 상판 업체',
      topPt: 'PT 상판 업체',
    },
    countertop: {
      backsplash: '상판 뒷턱 기본 (1 있음 · 0 없음)',
      backsplashH: '뒷턱 높이 (mm)',
      frontLip: '앞턱(등뜨기) 기본 (1 · 0, 12T 만)',
      frontLipH: '앞턱 높이 (mm)',
      drip: '물끊기 기본 (1 · 0)',
    },
    leads: {
      doorLeadDays: '도어 외주 납기 (근무일)',
      outsourceLeadDays: '재단+엣지 외주 납기',
      defaultLeadDays: '설치일 없을 때 기본 (근무일)',
      topLeadDays: '상판 주문 마감 (설치 몇 근무일 전)',
    },
    quote: {
      marginRate: '고객 마진율 (0.2 = 20%)',
      partnerMarginRate: '거래처 마진율 (0.1 = 10%)',
      pbSheet: '몸통 PB 15T 원판',
      backSheet: '뒷판 MDF 2.7T 원판',
      edgeRoll: '0.6T 엣지 1롤',
      edgeRollMeters: '0.6T 엣지 1롤 길이 (m)',
      edgeRoll1T: '1T 엣지 1롤 (0 = 단가 없음)',
      edgeRoll1TMeters: '1T 엣지 1롤 길이 (m)',
      doorSheet: '도어 외주 원장 1장',
      drawerBox: '서랍 박스 (개당 원가)',
      fastenerPerBox: '체결 부속 (통당)',
      cutterMonthly: '재단 기사 월급',
      workDays: '월 근무일',
      overheadPerHour: '간접비 배분 (공장 1시간당, 0 = 매출 전체에서 충당)',
      fixedPerPbSheet: '고정비 회수 (몸통 PB 1장당 원가에 더함)',
      installPerMeter: '시공 외주 (시공 m당)',
      countertopPerMeter: '인조대리석 상판 원가 (m당)',
      stoneTopPerMeter: '엔지니어드 스톤 상판 원가 (m당, 0 = 조사 참고가)',
      ptTopPerMeter: 'PT 상판 원가 (m당, 0 = 조사 참고가)',
      mdfTopPerMeter: 'MDF 상판 원가 (m당, 0 = 조사 참고가)',
      pbTopPerMeter: 'PB 상판 원가 (m당, 0 = 조사 참고가)',
      ceramicSlab: '세라믹 상판 원장 1장 원가 (0 = 조사 참고가)',
      ceramicSlabLength: '세라믹 원장 길이 (mm)',
      ceramicSlabWidth: '세라믹 원장 폭 (mm)',
      pbYield: '원판 수율 PB·뒷판 (0.8 = 80%)',
      doorYield: '도어 원판 수율 (0.5장 단위 청구)',
      overheadMonthly: '월 고정비 — 월세·운영비·식대·전기·4대보험·퇴직 (손익 요약에서만 뺌)',
      sinkBowl: '싱크볼 원가',
      faucet: '수전 원가',
      hood: '후드 원가',
      demolitionPerMeter: '철거 원가 (m당)',
      measureTolerance: '실측 허용 차이 (mm — 넘게 어긋나면 확인서 발행을 막음)',
      // 철물 기본 단가 — 엔진 BOM 철물 분류마다 (단위 = 엔진 줄). 「견적」 묶음 안 「철물 기본 단가」 칸에 그린다 (HW_KEYS)
      hinge: '경첩 1개',
      rail: '서랍 레일 1조',
      leg: '다리발 1개',
      shelfPin: '선반 다보 1개',
      rod: '옷봉 1개',
      handle: '손잡이 1개 (0 = 단가 없음)',
      spiceBasket: '양념망 1세트 (0 = 단가 없음)',
      liftUp: '리프트업 철물 1세트 (0 = 단가 없음)',
      gasStay: '가스쇼바 1개 (0 = 단가 없음)',
      kickCover: '걸레받이카바 1개 (0 = 단가 없음)',
      slidingRail: '슬라이딩 상·하레일 1조 (0 = 단가 없음)',
      slidingFitting: '슬라이딩 상부속 · 하부속 1개 (0 = 단가 없음)',
      benchPipe: '벤치 받침 각파이프 1개 (0 = 단가 없음)',
      // C찬넬 (2026-12-08 · 12-09 대표님) — 막대 줄은 규격 끝 색마다 칸 (모르는 색 = 실버) · 꺽쇠 · 마감캡 줄 수량 × 칸 (조각 줄은 값 없음 · 손잡이 C찬넬 줄은 0원)
      cChannelBar: 'C찬넬 막대 (3000mm) — 실버 (0 = 단가 없음)',
      cChannelBarBlackNickel: 'C찬넬 막대 (3000mm) — 흑니켈 (0 = 단가 없음)',
      cChannelBarGold: 'C찬넬 막대 (3000mm) — 골드 (0 = 단가 없음)',
      cChannelBarWhite: 'C찬넬 막대 (3000mm) — 화이트 (0 = 단가 없음)',
      cChannelBracket: 'C찬넬 꺽쇠 1개 (0 = 단가 없음)',
      cChannelCap: 'C찬넬 마감캡 1개 (0 = 단가 없음)',
    },
  };
  // 「견적」 묶음 안에서 「철물 기본 단가」 칸으로 따로 그리는 키 (2026-12-03 대표님 「견적에 쓸 철물은 모두 쓸거고, 생산 설정에 기본값 입력」)
  var HW_KEYS = ['hinge', 'rail', 'leg', 'shelfPin', 'rod', 'handle', 'spiceBasket', 'liftUp', 'gasStay', 'kickCover', 'slidingRail', 'slidingFitting', 'benchPipe', 'cChannelBar', 'cChannelBarBlackNickel', 'cChannelBarGold', 'cChannelBarWhite', 'cChannelBracket', 'cChannelCap'];
  var SHEET_BASIS = ['area', 'nested']; // quote.sheetBasis — 이 화면에 칸이 없다 (저장된 값을 지킨다)
  var FIELD_RE = /(standards|crew|costs|leads|quote|vendors|countertop)\.([A-Za-z]+)/;
  var MONEY_ROLES = ['owner', 'manager']; // 원가 설정 — 대표 · 실장 (서버 settingsCompanyOf 와 같다)
  // 간편 플래너 색 목록 — 묶음 이름은 서버 settings.colors 와 같다 (workflow-api production/service.js COLOR_GROUPS)
  var COLOR_GROUPS = ['body', 'back'];
  var COLOR_LABELS = { body: '몸통 색 (PB)', back: '우라 색 (뒷판 MDF 3T)' };
  // 기본 이름 고르기 (2026-12-02 사장님 「몸통 · 우라 기본값 = 생산 설정에 기본 표시 칸」) — 서버 settings.colors.defaults { body?, back? }
  var COLOR_DEFAULT_LABELS = { body: '기본 몸통 색', back: '기본 우라 색' };
  var COLOR_RE = /colors\.(body|back)/;
  // 색상 탭 기본값 가운데 코드인 것 (2026-12-03 대표님 「색상 단계의 도어, 상판, 몸통, 우라 설정은 생산 설정에 기본으로 지정된 값으로」)
  //   서버 settings.colors.defaults { door, topMaterial, top } (workflow-api production/service.js CODE_DEFAULTS).
  //   상판 두께는 플래너 배치 · 구조 단계 값이 최종이라 여기에 없다. 재질 이름 · 차례 = 엔진 TOP_MATERIALS (서버 TOP_MATERIAL_NAMES)
  var CODE_DEFAULT_KEYS = ['door', 'topMaterial', 'top'];
  var CODE_DEFAULT_LABELS = { door: '기본 도어 색', topMaterial: '기본 상판 재질', top: '기본 상판 색' };
  var TOP_MATERIALS = ['인조대리석', '엔지니어드 스톤', '세라믹', 'PT', 'MDF', 'PB'];
  // 재단기 설정 — 칸 이름은 서버 settings.cut 과 같다 (workflow-api production/standards.js DEFAULT_CUT)
  var CUT_KEYS = ['kerf', 'trim'];
  var CUT_LABELS = { kerf: '톱날 두께 (mm)', trim: '원장 가장자리 여백 (mm)' };
  var CUT_RE = /cut\.(kerf|trim)/;
  // 소부품 더하기 · 빼기 (2026-11-19 사장님 「소부품 더하기, 빼기로 구분 … 빼기는 밴드 재고 운영, 60*2440의 밴드를 18개 기본 재고로 만들고 8개가 남으면 …」)
  //   칸 이름은 서버 settings.band 와 같다 (workflow-api production/standards.js DEFAULT_BAND). 재질 · 두께(PB 15T)는 바꾸지 않는다
  var BAND_NUM_KEYS = ['width', 'length', 'base', 'reorder'];
  var BAND_LABELS = { mode: '소부품', width: '밴드 폭 (mm)', length: '밴드 길이 (mm)', base: '한 번에 만드는 수 (본)', reorder: '이만큼 남으면 만들기 요청 (본)' };
  var BAND_MODES = [['place', '더하기 — 원장에 놓아 재단'], ['stock', '빼기 — 밴드 재고에서']];
  var BAND_RE = /band\.(mode|width|length|base|reorder)/;

  var TEXT = {
    title: '생산 설정',
    generic: '처리하지 못했습니다. 잠시 뒤 다시 해 주세요.',
    working: '저장하는 중입니다.',
    save: '설정 저장',
    units: '시간은 초, 금액은 원(부가세 별도).',
    hqHelp:
      '실제로 재 보고 바꾸면 추천이 정확해집니다. 저장한 뒤 생산 계획에서 「지금 다시 계산」을 누르세요.',
    partnerHelp:
      '우리 업체의 견적 · 외주 발주 설정입니다. 생산 계획 · 인력 추천 · Slack 지시는 다담 공장만 씁니다.',
    quoteHelp:
      '아래 「견적」 묶음은 상세설계 견적(장당 계산: BOM 수량 × 실제 원가 × (1 + 마진율))에 쓰입니다. 바꾸면 다음 스냅샷부터 반영됩니다.',
    emptyHelp: '숫자 칸을 비우고 저장하면 그 값은 기본값으로 돌아갑니다.',
    hwTitle: '철물 기본 단가',
    bandTitle: '소부품 · 밴드 재고',
    cutTitle: '재단기 설정',
    installTitle: '설치 때 챙길 것',
    installHelp: '설치 지시서 「챙길 것」 부자재 줄에 이름만 실립니다 (새로 낸 지시서부터). 한 줄에 하나씩 — 40자 · 40개까지.',
    cutHelp:
      '간편 플래너가 재단 배치를 셈하고 CNC 파일을 만들 때 쓰는 값입니다 (mm, 0.1 단위). 칸을 비우고 저장하면 그 칸은 저장된 값 그대로 둡니다.',
    colorsTitle: '플래너 색 목록',
    colorsHelp:
      '간편 플래너 색상 탭에서 고르는 이름입니다. 한 줄에 하나씩 적어 주세요 (이름 40자 · 100개까지).',
    colorsDefaultHelp: '기본으로 고른 색은 몸통 · 우라 색이 비어 있는 설계에 저절로 들어갑니다.',
    colorDefaultNone: '정하지 않음',
    codeDefaultsTitle: '플래너 색상 탭 기본값',
    codeDefaultsHelp: '도어 · 상판 색이 비어 있는 설계에 저절로 들어갑니다. 상판 두께는 플래너에서 정한 값을 씁니다.',
    topAnyMaterial: '공용',
    hqSaved: '설정을 저장했습니다. 생산 계획에서 「지금 다시 계산」을 누르면 반영됩니다.',
    partnerSaved: '설정을 저장했습니다.',
  };

  var J = {
    base: '',
    sb: null,
    session: null,
    me: null,
    ready: false, // 처음 읽기를 마쳤다 (칸을 그렸다)
    settings: null, // 기본값을 채운 설정 (못 읽으면 null — 칸째 감춘다)
    saved: null, // 저장된 그대로 (없으면 null)
    partner: false, // 협력업체 설정 (서버 hq === false)
    busy: false, // 저장하는 중
    catalog: null, // 앱 자재 표의 도어재 · 상판 줄 { door, top } (readCatalog — 기본값 고르기)
  };

  function $(id) {
    return document.getElementById(id);
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function str(v) {
    return typeof v === 'string' ? v : '';
  }
  function obj(v) {
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  }
  function own(o, k) {
    return Object.prototype.hasOwnProperty.call(o, k);
  }

  /** 다담 공장 구성원이거나 협력업체의 대표 · 실장인가 — 다담 본사 구성원 · 업체 직원은 아니다 */
  function canSee(me) {
    if (!me || typeof me !== 'object' || Array.isArray(me)) return false;
    if (me.platform_member === true) return false;
    if (me.hq_member === true) return true;
    var c = me.company;
    return !!c && typeof c === 'object' && !Array.isArray(c) && MONEY_ROLES.indexOf(c.role) >= 0;
  }

  /** 칸에 적을 값 — 숫자 칸은 유한한 수만, 업체 칸은 글자만 */
  function valueOf(group, key) {
    var g = obj(obj(J.settings)[group]);
    var v = g[key];
    if (group === 'vendors') return str(v);
    if (v == null || v === '') return '';
    return isFinite(Number(v)) ? String(Number(v)) : '';
  }

  /** 색 목록 칸에 적을 글 — 한 줄에 이름 하나 */
  function colorsText(group) {
    var list = obj(obj(J.settings).colors)[group];
    if (!Array.isArray(list)) return '';
    return list
      .filter(function (v) {
        return typeof v === 'string';
      })
      .join('\n');
  }

  /** 저장된 기본 이름 — 없으면 빈 글 */
  function colorDefault(group) {
    var d = obj(obj(J.settings).colors).defaults;
    var v = d && typeof d === 'object' ? d[group] : '';
    return typeof v === 'string' ? v : '';
  }
  /** 기본 고르기 칸의 고를 것 — 「정하지 않음」 + 그 목록의 이름 (지금 고른 이름이 목록에 없으면 「정하지 않음」) */
  function colorDefaultOptions(names, now) {
    var pick = names.indexOf(now) >= 0 ? now : '';
    return ['<option value=""' + (pick ? '' : ' selected') + '>' + esc(TEXT.colorDefaultNone) + '</option>']
      .concat(
        names.map(function (n) {
          return '<option value="' + esc(n) + '"' + (n === pick ? ' selected' : '') + '>' + esc(n) + '</option>';
        })
      )
      .join('');
  }
  /** 색 목록 칸 글 → 이름 목록 (colorsOf 와 같은 다듬기) */
  function namesOfText(text) {
    var out = [];
    String(text == null ? '' : text)
      .split(/\r?\n/)
      .forEach(function (line) {
        var name = line.replace(/\s+/g, ' ').trim();
        if (name && out.indexOf(name) < 0) out.push(name);
      });
    return out;
  }

  /** 재단기 설정 칸에 적을 값 — 숫자가 아니면 빈 글 */
  function cutValue(key) {
    var v = obj(obj(J.settings).cut)[key];
    return typeof v === 'number' && isFinite(v) ? String(v) : '';
  }

  /** 소부품 설정 칸에 적을 값 */
  function bandValue(key) {
    var v = obj(obj(J.settings).band)[key];
    if (key === 'mode') return v === 'stock' ? 'stock' : 'place';
    return typeof v === 'number' && isFinite(v) ? String(v) : '';
  }
  /** 소부품 칸들 → { mode, width, … } — 빈 수 칸은 뺀다 (서버가 저장된 값을 그대로 둔다) */
  function bandOf(bandInputs) {
    var out = {};
    Array.prototype.forEach.call(bandInputs || [], function (i) {
      var k = i.getAttribute('data-band');
      var v = String(i.value == null ? '' : i.value).trim();
      if (k === 'mode') {
        if (v === 'place' || v === 'stock') out.mode = v;
      } else if (BAND_NUM_KEYS.indexOf(k) >= 0 && v !== '') out[k] = Number(v);
    });
    return out;
  }

  /** 재단기 설정 칸들 → { kerf, trim } — 빈 칸은 뺀다 (서버가 저장된 값을 그대로 둔다) */
  function cutOf(cutInputs) {
    var out = {};
    Array.prototype.forEach.call(cutInputs || [], function (i) {
      var k = i.getAttribute('data-cut');
      if (CUT_KEYS.indexOf(k) < 0) return;
      var v = String(i.value == null ? '' : i.value).trim();
      if (v !== '') out[k] = Number(v);
    });
    return out;
  }

  /**
   * 색 목록 칸들 → { body: [이름…], back: [이름…], defaults?: { body?, back? } } — 빈 줄은 빼고 · 앞뒤 빈칸을 떼고 · 같은 이름은 한 번만 (적은 차례 그대로).
   * picks = 기본 고르기 칸들 (select[data-color-default]) — 그 목록에 있는 이름만 싣는다, 하나도 없으면 defaults 칸째 없다
   */
  function colorsOf(areas, picks) {
    var out = { body: [], back: [] };
    Array.prototype.forEach.call(areas || [], function (a) {
      var g = a.getAttribute('data-colors');
      if (COLOR_GROUPS.indexOf(g) < 0) return;
      String(a.value == null ? '' : a.value)
        .split(/\r?\n/)
        .forEach(function (line) {
          var name = line.replace(/\s+/g, ' ').trim();
          if (name && out[g].indexOf(name) < 0) out[g].push(name);
        });
    });
    var defaults = {};
    Array.prototype.forEach.call(picks || [], function (s) {
      var g = s.getAttribute('data-color-default');
      var v = String(s.value == null ? '' : s.value);
      if (COLOR_GROUPS.indexOf(g) >= 0 && v && out[g].indexOf(v) >= 0) defaults[g] = v;
      else if (CODE_DEFAULT_KEYS.indexOf(g) >= 0 && v) defaults[g] = v;   // 도어 · 상판 (코드 — 서버가 모양을 본다)
    });
    if (Object.keys(defaults).length) out.defaults = defaults;
    return out;
  }

  /**
   * 보낼 묶음 — production.html saveSettings 와 같다:
   * 빈 숫자 칸은 뺀다 · 상판 업체(vendors.top*)는 빈 글도 보낸다 · 그 밖의 업체는 적은 것만.
   * 이 화면에 칸이 없는 공휴일 · 원판 기준은 저장돼 있던 그대로 싣는다 (서버는 보낸 묶음만 남긴다)
   * 색 목록(colors)은 두 칸이 다 그려져 있을 때만 싣는다 — 싣지 않으면 서버가 저장된 목록을 그대로 둔다
   * 재단기 설정(cut)은 칸이 그려져 있을 때만 싣는다 (적은 칸만) — 싣지 않으면 서버가 저장된 값을 그대로 둔다
   */
  function bodyOf(inputs, saved, areas, cutInputs, bandInputs, picks, installArea) {
    var body = {
      standards: {},
      crew: {},
      costs: {},
      leads: {},
      quote: {},
      vendors: {},
      countertop: {},
    };
    Array.prototype.forEach.call(inputs || [], function (i) {
      var g = i.getAttribute('data-g');
      var k = i.getAttribute('data-k');
      if (!own(LABELS, g) || !own(LABELS[g], k)) return;
      var v = String(i.value == null ? '' : i.value).trim();
      if (g === 'vendors' && /^top/.test(k)) body[g][k] = v;
      else if (v !== '') body[g][k] = g === 'vendors' ? v : Number(v);
    });
    saved = obj(saved);
    var basis = obj(saved.quote).sheetBasis;
    if (SHEET_BASIS.indexOf(basis) >= 0) body.quote.sheetBasis = basis;
    if (Array.isArray(saved.holidays) && saved.holidays.length)
      body.holidays = saved.holidays.slice();
    var seen = Array.prototype.map.call(areas || [], function (a) {
      return a.getAttribute('data-colors');
    });
    if (
      COLOR_GROUPS.every(function (g) {
        return seen.indexOf(g) >= 0;
      })
    )
      body.colors = colorsOf(areas, picks);
    var hasCut = Array.prototype.some.call(cutInputs || [], function (i) {
      return CUT_KEYS.indexOf(i.getAttribute('data-cut')) >= 0;
    });
    if (hasCut) body.cut = cutOf(cutInputs);
    // 소부품(band)도 칸이 그려져 있을 때만 — 싣지 않으면 서버가 저장된 값을 그대로 둔다
    if (bandInputs && bandInputs.length) body.band = bandOf(bandInputs);
    // 설치 때 챙길 것도 칸이 그려져 있을 때만 — 비우고 저장하면 빈 목록
    if (installArea) body.install = { consumables: namesOfText(installArea.value) };
    return body;
  }

  /** 서버 글이 짚은 칸 — { group, key } (없으면 null). 색 목록은 { group: 'colors', key: body | back } */
  function fieldOf(message) {
    var m = FIELD_RE.exec(str(message));
    if (m && own(LABELS[m[1]], m[2])) return { group: m[1], key: m[2] };
    var c = COLOR_RE.exec(str(message));
    if (c) return { group: 'colors', key: c[1] };
    var k = CUT_RE.exec(str(message));
    if (k) return { group: 'cut', key: k[1] };
    var b = BAND_RE.exec(str(message));
    return b ? { group: 'band', key: b[1] } : null;
  }
  /** 칸 이름 — 숫자 · 업체 칸은 LABELS, 색 목록은 COLOR_LABELS, 재단기 설정은 CUT_LABELS */
  function labelOf(f) {
    if (f.group === 'colors') return COLOR_LABELS[f.key];
    if (f.group === 'cut') return CUT_LABELS[f.key];
    if (f.group === 'band') return BAND_LABELS[f.key];
    return LABELS[f.group][f.key];
  }

  // ── 서버 ────────────────────────────────────────────
  async function token() {
    try {
      var r = J.sb && (await J.sb.auth.getSession());
      var s = r && r.data && r.data.session;
      if (s && s.access_token) return s.access_token;
    } catch {
      /* 아래 세션으로 */
    }
    return J.session ? J.session.access_token : '';
  }
  async function call(method, path, body) {
    var headers = { Authorization: 'Bearer ' + (await token()) };
    if (body) headers['Content-Type'] = 'application/json';
    var res;
    try {
      res = await fetch(J.base + path, {
        method: method,
        headers: headers,
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store',
      });
    } catch {
      return { ok: false, status: 0, body: {} };
    }
    var b = null;
    try {
      b = await res.json();
    } catch {
      b = null;
    }
    b = b && typeof b === 'object' ? b : {};
    return { ok: res.ok && b.success === true, status: res.status, body: b };
  }
  function errText(r) {
    var m = r && r.body && r.body.message;
    return typeof m === 'string' && m ? m : TEXT.generic;
  }

  /** 받은 설정을 담는다 — 묶음이 하나도 없으면 못 읽은 것으로 본다 */
  function take(d) {
    d = obj(d);
    var s = d.settings;
    if (!s || typeof s !== 'object' || Array.isArray(s)) return false;
    J.settings = s;
    J.saved = d.saved && typeof d.saved === 'object' && !Array.isArray(d.saved) ? d.saved : null;
    return true;
  }
  async function read() {
    J.settings = null;
    J.saved = null;
    var r = await call('GET', '/production/settings');
    if (r.ok && take(r.body.data)) J.partner = obj(r.body.data).hq === false;
    return r;
  }

  // ── 그리기 ──────────────────────────────────────────
  function fieldHtml(group, key) {
    var id = 'ps-' + group + '-' + key;
    var text = group === 'vendors';
    return (
      '<label class="mk-input ps-field" for="' +
      id +
      '"><span>' +
      esc(LABELS[group][key]) +
      '</span><input id="' +
      id +
      '" ' +
      (text
        ? 'type="text" maxlength="40" autocomplete="off"'
        : 'type="number" step="any" inputmode="decimal"') +
      ' data-g="' +
      group +
      '" data-k="' +
      key +
      '" value="' +
      esc(valueOf(group, key)) +
      '"></label>'
    );
  }
  function groupHtml(group) {
    var keys = Object.keys(LABELS[group]);
    var hw = group === 'quote' ? keys.filter(function (k) { return HW_KEYS.indexOf(k) >= 0; }) : [];
    var rest = keys.filter(function (k) { return hw.indexOf(k) < 0; });
    var grid = function (list) {
      return '<div class="ps-grid">' + list.map(function (key) { return fieldHtml(group, key); }).join('') + '</div>';
    };
    return (
      '<div class="od-sec ps-sec" data-ps-group="' +
      group +
      '"><h4 class="od-h">' +
      esc(GROUP_TITLE[group]) +
      '</h4>' +
      grid(rest) +
      (hw.length ? '<h5 class="od-h ps-sub" data-ps-hw>' + esc(TEXT.hwTitle) + '</h5>' + grid(hw) : '') +
      '</div>'
    );
  }
  /** 소부품 · 밴드 재고 — 더하기 · 빼기 고르기 + 밴드 본 · 수 (재단기 설정 위). 값 · 고르기만, 풀이는 AI 도우미 지식에 */
  function bandHtml() {
    var mode = bandValue('mode');
    return (
      '<div class="od-sec ps-sec" data-ps-band><h4 class="od-h">' +
      esc(TEXT.bandTitle) +
      '</h4><div class="ps-grid"><label class="mk-input ps-field" for="ps-band-mode"><span>' +
      esc(BAND_LABELS.mode) +
      '</span><select id="ps-band-mode" data-band="mode">' +
      BAND_MODES.map(function (m) {
        return '<option value="' + m[0] + '"' + (m[0] === mode ? ' selected' : '') + '>' + esc(m[1]) + '</option>';
      }).join('') +
      '</select></label>' +
      BAND_NUM_KEYS.map(function (k) {
        var id = 'ps-band-' + k;
        return (
          '<label class="mk-input ps-field" for="' +
          id +
          '"><span>' +
          esc(BAND_LABELS[k]) +
          '</span><input id="' +
          id +
          '" type="number" step="1" min="0" inputmode="numeric" data-band="' +
          k +
          '" value="' +
          esc(bandValue(k)) +
          '"></label>'
        );
      }).join('') +
      '</div></div>'
    );
  }
  /** 설치 때 챙길 것 — 소모품 이름 목록 (2026-12-04 대표님, 서버 settings.install.consumables). 한 줄에 이름 하나 */
  function installHtml() {
    var list = obj(obj(J.settings).install).consumables;
    return (
      '<div class="od-sec ps-sec" data-ps-install><h4 class="od-h">' +
      esc(TEXT.installTitle) +
      '</h4><p class="mk-note">' +
      esc(TEXT.installHelp) +
      '</p><label class="mk-input ps-field ps-colors" for="ps-install"><span>' +
      esc(TEXT.installTitle) +
      '</span><textarea id="ps-install" rows="6" data-install="consumables">' +
      esc(Array.isArray(list) ? list.join('\n') : '') +
      '</textarea></label></div>'
    );
  }
  /** 재단기 설정 — 톱날 두께 · 원장 가장자리 여백 (묶음 일곱 아래, 색 목록 위) */
  function cutHtml() {
    return (
      '<div class="od-sec ps-sec" data-ps-cut><h4 class="od-h">' +
      esc(TEXT.cutTitle) +
      '</h4><p class="mk-note">' +
      esc(TEXT.cutHelp) +
      '</p><div class="ps-grid">' +
      CUT_KEYS.map(function (k) {
        var id = 'ps-cut-' + k;
        return (
          '<label class="mk-input ps-field" for="' +
          id +
          '"><span>' +
          esc(CUT_LABELS[k]) +
          '</span><input id="' +
          id +
          '" type="number" step="0.1" min="0" inputmode="decimal" data-cut="' +
          k +
          '" value="' +
          esc(cutValue(k)) +
          '"></label>'
        );
      }).join('') +
      '</div></div>'
    );
  }
  /** 플래너 색 목록 — 몸통 색 · 우라 색, 한 줄에 이름 하나 (묶음 일곱 아래) */
  function colorsHtml() {
    return (
      '<div class="od-sec ps-sec" data-ps-colors><h4 class="od-h">' +
      esc(TEXT.colorsTitle) +
      '</h4><p class="mk-note">' +
      esc(TEXT.colorsHelp) +
      '</p><div class="ps-grid">' +
      COLOR_GROUPS.map(function (g) {
        var id = 'ps-colors-' + g;
        var did = 'ps-colors-default-' + g;
        return (
          '<div class="ps-color-col"><label class="mk-input ps-field ps-colors" for="' +
          id +
          '"><span>' +
          esc(COLOR_LABELS[g]) +
          '</span><textarea id="' +
          id +
          '" rows="6" data-colors="' +
          g +
          '" autocomplete="off" spellcheck="false">' +
          esc(colorsText(g)) +
          '</textarea></label>' +
          '<label class="mk-input ps-field ps-color-default" for="' +
          did +
          '"><span>' +
          esc(COLOR_DEFAULT_LABELS[g]) +
          '</span><select id="' +
          did +
          '" data-color-default="' +
          g +
          '">' +
          colorDefaultOptions(namesOfText(colorsText(g)), colorDefault(g)) +
          '</select></label></div>'
        );
      }).join('') +
      '</div><p class="mk-note">' +
      esc(TEXT.colorsDefaultHelp) +
      '</p></div>' +
      codeDefaultsHtml()
    );
  }

  /** 도어 색 · 상판 재질 · 상판 색 기본값 (2026-12-03) — 고를 것은 앱 자재 표(materials)의 도어재 · 상판 줄 (J.catalog) */
  function codeDefaultsHtml() {
    return (
      '<div class="od-sec ps-sec" data-ps-code-defaults><h4 class="od-h">' +
      esc(TEXT.codeDefaultsTitle) +
      '</h4><div class="ps-grid">' +
      CODE_DEFAULT_KEYS.map(function (k) {
        var id = 'ps-colors-default-' + k;
        return (
          '<label class="mk-input ps-field ps-color-default" for="' +
          id +
          '"><span>' +
          esc(CODE_DEFAULT_LABELS[k]) +
          '</span><select id="' +
          id +
          '" data-color-default="' +
          k +
          '">' +
          codeOptions(k, colorDefault(k), colorDefault('topMaterial')) +
          '</select></label>'
        );
      }).join('') +
      '</div><p class="mk-note">' +
      esc(TEXT.codeDefaultsHelp) +
      '</p></div>'
    );
  }

  /**
   * 기본값 고르기 칸의 고를 것 — 「정하지 않음」 + 묶음(optgroup)별 줄.
   *   door = 도어재 줄 (공급사 · 시리즈로 묶음), topMaterial = 재질 여섯, top = 고른 재질의 상판 색 (재질이 비면 모두 · 재질 없는 옛 줄은 「공용」)
   *   지금 고른 값이 목록에 없으면(자재 표를 못 읽음 등) 그 코드를 그대로 한 줄 남긴다 — 저장해도 지워지지 않게
   */
  function codeOptions(key, now, material) {
    var none = '<option value=""' + (now ? '' : ' selected') + '>' + esc(TEXT.colorDefaultNone) + '</option>';
    var opt = function (v, label) {
      return '<option value="' + esc(v) + '"' + (v === now ? ' selected' : '') + '>' + esc(label) + '</option>';
    };
    if (key === 'topMaterial')
      return none + TOP_MATERIALS.map(function (m) {
        return opt(m, m);
      }).join('') + (now && TOP_MATERIALS.indexOf(now) < 0 ? opt(now, now) : '');
    var rows = (obj(J.catalog)[key === 'door' ? 'door' : 'top'] || []).filter(function (r) {
      return key !== 'top' || !material || !r.material || r.material === material;
    });
    var groups = [];
    var by = {};
    rows.forEach(function (r) {
      var g = key === 'top' ? r.material || TEXT.topAnyMaterial : r.group || '';
      if (!by[g]) {
        by[g] = [];
        groups.push(g);
      }
      by[g].push(r);
    });
    var seen = false;
    var html = groups
      .map(function (g) {
        return (
          '<optgroup label="' +
          esc(g) +
          '">' +
          by[g]
            .map(function (r) {
              if (r.code === now) seen = true;
              return opt(r.code, r.name + ' · ' + r.code);
            })
            .join('') +
          '</optgroup>'
        );
      })
      .join('');
    return none + html + (now && !seen ? opt(now, now) : '');
  }

  /**
   * 앱 자재 표에서 도어재 · 상판 줄을 읽는다 (읽기만 — 공개 자재 표). 못 읽으면 빈 목록 (저장된 값은 그대로 한 줄로 남는다).
   *   상판 재질 칸(top_material, DB 0091)이 아직 없으면 그 칸 없이 다시 읽는다.
   */
  async function readCatalog(sb) {
    var out = { door: [], top: [] };
    if (!sb || typeof sb.from !== 'function') return out;
    var cols = 'code,category,color_name,vendor,series,finish,top_material,sort_order';
    var res = null;
    try {
      res = await sb.from('materials').select(cols).in('category', ['door_material', 'countertop']).eq('is_active', true).order('sort_order');
      if (res && res.error) res = await sb.from('materials').select(cols.replace(',top_material', '')).in('category', ['door_material', 'countertop']).eq('is_active', true).order('sort_order');
    } catch {
      return out;
    }
    var rows = res && !res.error && Array.isArray(res.data) ? res.data : [];
    rows.forEach(function (r) {
      var code = r && typeof r.code === 'string' ? r.code : '';
      if (!code) return;
      var name = String(r.color_name || code);
      if (r.category === 'countertop' && /^TOP-[A-Z0-9-]{1,20}$/.test(code))
        out.top.push({ code: code, name: name, material: TOP_MATERIALS.indexOf(r.top_material) >= 0 ? r.top_material : null });
      else if (r.category === 'door_material' && /^[A-Z][A-Z0-9-]{1,39}$/.test(code))
        out.door.push({ code: code, name: name, group: [r.vendor === 'yerim' ? '예림' : '', r.series || r.finish || ''].filter(Boolean).join(' · ') || '기본' });
    });
    return out;
  }
  /** 저장 줄 — 단추와 결과 글 (위는 알림 줄, 아래는 같은 글을 눈으로만) */
  function barHtml(top) {
    return (
      '<div class="ps-bar"><button type="button" class="mk-btn mk-btn--solid" data-act="save">' +
      esc(TEXT.save) +
      '</button><p class="me-pt-msg ps-msg" data-ps="msg"' +
      (top ? ' role="status"' : ' aria-hidden="true"') +
      '></p></div>'
    );
  }
  function say(text) {
    var box = $('productionSettings');
    if (!box) return;
    box.querySelectorAll('[data-ps="msg"]').forEach(function (el) {
      el.textContent = text || '';
    });
  }
  /** 다담 공장 구성원은 업체 내용이 없다 — 이 칸을 그렸으면 업체 칸을 연다 */
  function showSection() {
    var section = $('partner');
    var box = $('productionSettings');
    if (section && box && !box.hidden) section.hidden = false;
  }
  function render() {
    var box = $('productionSettings');
    if (!box) return;
    box.innerHTML =
      '<h3 class="me-pt-sub" id="productionSettingsTitle">' +
      esc(TEXT.title) +
      '</h3><p class="mk-note">' +
      esc(TEXT.units + ' ' + (J.partner ? TEXT.partnerHelp : TEXT.hqHelp)) +
      '</p><p class="mk-note">' +
      esc(TEXT.quoteHelp) +
      '</p><p class="mk-note">' +
      esc(TEXT.emptyHelp) +
      '</p>' +
      barHtml(true) +
      GROUPS.map(groupHtml).join('') +
      bandHtml() +
      installHtml() +
      cutHtml() +
      colorsHtml() +
      barHtml(false) +
      '<div data-ps-pricelist></div>';
    box.hidden = false;
    showSection();
    mountPriceList(box);
  }
  /** 자재 가격표 (segan/price-list.js) — 아래 저장 줄 밑에. 「설정 저장」과 따로 올리는 칸이라 이 화면은 자리만 준다 */
  function mountPriceList(box) {
    var PL = window.SeganPriceList;
    var slot = box.querySelector('[data-ps-pricelist]');
    if (PL && typeof PL.mount === 'function' && slot) PL.mount(slot, { base: J.base, token: token });
  }

  // ── 누른 일 ─────────────────────────────────────────
  function inputs() {
    var box = $('productionSettings');
    return box ? box.querySelectorAll('input[data-g][data-k]') : [];
  }
  function colorAreas() {
    var box = $('productionSettings');
    return box ? box.querySelectorAll('textarea[data-colors]') : [];
  }
  function colorPicks() {
    var box = $('productionSettings');
    return box ? box.querySelectorAll('select[data-color-default]') : [];
  }
  function cutInputs() {
    var box = $('productionSettings');
    return box ? box.querySelectorAll('input[data-cut]') : [];
  }
  function installArea() {
    var box = $('productionSettings');
    return box ? box.querySelector('textarea[data-install]') : null;
  }
  function bandInputs() {
    var box = $('productionSettings');
    return box ? box.querySelectorAll('[data-band]') : [];
  }
  /** 짚은 칸의 표시와 그 아래 까닭 글을 지운다 (칸을 주지 않으면 모두) */
  function unflag(el) {
    var box = $('productionSettings');
    if (!box) return;
    var all = Array.prototype.slice
      .call(inputs())
      .concat(Array.prototype.slice.call(colorAreas()), Array.prototype.slice.call(cutInputs()), Array.prototype.slice.call(bandInputs()));
    Array.prototype.forEach.call(el ? [el] : all, function (i) {
      i.removeAttribute('aria-invalid');
      i.removeAttribute('aria-describedby');
    });
    (el ? el.parentNode : box).querySelectorAll('.ps-err').forEach(function (why) {
      why.remove();
    });
  }
  /** 서버가 짚은 칸에 표시하고 그리로 간다 — 단추 옆 글 앞에 칸 이름을 붙이고, 칸 아래에도 까닭을 적는다 (단추가 화면 밖일 수 있다) */
  function flag(message) {
    var f = fieldOf(message);
    var el = f ? $('ps-' + f.group + '-' + f.key) : null;
    if (!el) return message;
    var why = document.createElement('span');
    why.className = 'ps-err';
    why.id = 'ps-err';
    why.textContent = message;
    el.parentNode.appendChild(why);
    el.setAttribute('aria-invalid', 'true');
    el.setAttribute('aria-describedby', 'ps-err');
    if (el.focus) el.focus();
    return '「' + labelOf(f) + '」 — ' + message;
  }
  async function save() {
    if (J.busy || !J.ready) return;
    J.busy = true;
    var box = $('productionSettings');
    if (box) box.setAttribute('aria-busy', 'true');
    unflag();
    say(TEXT.working);
    try {
      var r = await call('POST', '/production/settings', bodyOf(inputs(), J.saved, colorAreas(), cutInputs(), bandInputs(), colorPicks(), installArea()));
      if (!r.ok) {
        say(flag(errText(r)));
        return;
      }
      if (take(r.body.data)) render();
      say(J.partner ? TEXT.partnerSaved : TEXT.hqSaved);
    } catch {
      say(TEXT.generic);
    } finally {
      J.busy = false;
      if (box) box.removeAttribute('aria-busy');
    }
  }

  function onClick(e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-act="save"]') : null;
    if (!btn || btn.disabled || J.busy) return;
    save();
  }
  /** 고치기 시작하면 그 칸의 표시를 지운다 */
  function onInput(e) {
    var el = e.target;
    if (el && el.getAttribute && el.getAttribute('aria-invalid')) unflag(el);
    // 색 목록을 고치면 그 묶음의 기본 고르기 칸도 그 목록으로 (고른 이름이 남아 있으면 그대로)
    var g = el && el.getAttribute ? el.getAttribute('data-colors') : null;
    var box = $('productionSettings');
    var pick = g && box ? box.querySelector('select[data-color-default="' + g + '"]') : null;
    if (pick) pick.innerHTML = colorDefaultOptions(namesOfText(el.value), pick.value);
    // 상판 재질 기본값을 바꾸면 상판 색 고르기를 그 재질의 색으로 (고른 색이 그 재질에 없으면 「정하지 않음」)
    if (el && el.getAttribute && el.getAttribute('data-color-default') === 'topMaterial' && box) {
      var top = box.querySelector('select[data-color-default="top"]');
      if (top) {
        var keep = (obj(J.catalog).top || []).some(function (r) {
          return r.code === top.value && (!r.material || !el.value || r.material === el.value);
        });
        top.innerHTML = codeOptions('top', keep ? top.value : '', el.value);
      }
    }
  }

  /**
   * 업체 칸을 읽은 뒤 부른다 (segan/me.js). 다담 공장 구성원 · 협력업체 대표 · 실장만 — 설정을 못 읽으면(403 · 오류) 칸째 감춘다.
   * 읽기만 한다 — 여는 것만으로는 아무것도 바꾸거나 보내지 않는다
   */
  async function load(sb, session, me) {
    var box = $('productionSettings');
    if (!box) return;
    var hide = function () {
      box.hidden = true;
      box.innerHTML = '';
      J.ready = false;
    };
    hide();
    var cfg = window.DADAM_CONFIG || {};
    J.base = (cfg.workflowApi && cfg.workflowApi.url) || '';
    J.sb = sb;
    J.session = session;
    J.me = me;
    J.settings = null;
    J.saved = null;
    J.partner = false;
    J.busy = false;
    if (!J.base || !session || !canSee(me)) return;
    try {
      await read();
      if (!J.settings) return;
      J.catalog = await readCatalog(sb);
      if (!box.getAttribute('data-bound')) {
        box.setAttribute('data-bound', '1');
        box.addEventListener('click', onClick);
        box.addEventListener('input', onInput);
      }
      J.ready = true;
      render();
    } catch {
      hide();
    }
  }

  window.SeganProductionSettings = {
    GROUPS: GROUPS,
    GROUP_TITLE: GROUP_TITLE,
    LABELS: LABELS,
    HW_KEYS: HW_KEYS,
    COLOR_GROUPS: COLOR_GROUPS,
    COLOR_LABELS: COLOR_LABELS,
    CUT_KEYS: CUT_KEYS,
    CUT_LABELS: CUT_LABELS,
    TEXT: TEXT,
    canSee: canSee,
    bodyOf: bodyOf,
    colorsOf: colorsOf,
    codeOptions: codeOptions,
    readCatalog: readCatalog,
    CODE_DEFAULT_KEYS: CODE_DEFAULT_KEYS,
    TOP_MATERIALS: TOP_MATERIALS,
    namesOfText: namesOfText,
    cutOf: cutOf,
    fieldOf: fieldOf,
    state: J,
    load: load,
  };
})();
