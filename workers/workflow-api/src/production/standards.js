/**
 * 생산 표준시간 · 인력 · 단가 기본값.
 *
 * 2026-10-13 대표 확정값 (재단·엣지·조립 평균, 서랍 = 통 1개, 도어 1분, 포장 5분/통)과
 * 소규모 공장 추정값을 섞었다. 운영 중 실측으로 바꿀 수 있게 전부 한 객체에 모은다 —
 * planner 는 이 값을 인자로 받기만 하고 상수를 직접 읽지 않는다.
 *
 * 단위: 시간은 초, 금액은 원(부가세 별도).
 */

export const DEFAULT_STANDARDS = Object.freeze({
  /** 재단 기사 — 원판 1장(몸통 PB·뒷판, 밴드·처짐방지목 포함, 자기 검수 포함) */
  cutPerSheet: 420,
  /** 재단 기사 — 현장마다 작업지시 확인·자재 피킹 */
  cutPerJob: 1200,
  /** 엣지 — 부재 1면 (대표 2026-10-18: 1면에 최대 10~20초 → 20초). 뒷판은 엣지 없음 */
  edgePerFace: 20,
  /** 조립 기사 — 통 1개 */
  asmPerBox: 720,
  /** 조립 기사 — 서랍 1개 (통 1개와 같게) */
  asmPerDrawer: 720,
  /** 조립 기사 — 도어 1짝 입고 검수 + 달기 */
  asmPerDoor: 45 + 60,
  asmPerShelf: 25,
  asmPerLeg: 40,
  asmPerRod: 180,
  /** 조립 기사 — 완성 검수·포장, 통 1개 */
  packPerBox: 300,
});

export const DEFAULT_CREW = Object.freeze({
  /** 하루 근무시간 */
  hoursPerDay: 8,
  /** 쉬는 시간·준비 시간을 뺀 실작업 비율 */
  util: 0.85,
  /** 재단 기사 상시 인원 */
  cutters: 1,
  /** 엣지밴더 대수 — 알바가 2명이어도 엣지는 기계 대수만큼만 동시에 된다 */
  edgeMachines: 1,
  /** 알바 하루 연장 근무 최대 시간 */
  edgeMaxOvertimeHours: 2,
  /** 조립 기사 기본 인원 (일당 — 일이 있는 날만 부른다) */
  assemblers: 1,
  /** 하루 추가로 부를 수 있는 조립 인원 최대 */
  assemblersMaxExtra: 1,
});

export const DEFAULT_COSTS = Object.freeze({
  assemblerDay: 200000,
  partTimeHourly: 12000,
  /** 일성합판 재단+엣지 외주, PB 1장 (거래명세서 실적 10,000~13,000) */
  outsourceCutEdgePerSheet: 13000,
});

/** 외주 업체 기본값 — Step 4 [발주 처리] 에서 비워 두면 이 이름 (work-reports-archive.plan.md §2.1) */
export const DEFAULT_VENDORS = Object.freeze({
  door: '상일',
  cutEdge: '일성합판',
  // 상판은 재질마다 업체가 다르다 (2026-10-18 사장님 Q7) — 이름은 설정에서 넣는다. 비면 요청서에 [확인 필요]
  topMarble: '',
  topStone: '',
  topCeramic: '',
  topPt: '',   // PT 상판 (2026-12-03)
});

/**
 * 상판 발주 요청서 기본값 (2026-10-18 사장님 — 조사해 정하고 바꿀 수 있게).
 * 업계 공식 표준치는 없다 — 국내 시공에서 흔한 값: 뒷턱(백가드) 50 · 앞턱(등뜨기) 40 (12T 를 앞에서 40 으로 보이게, 50T 는 해당 없음).
 * 있음/없음은 1/0. 품목 사양(topBacksplash · topFrontLip · topDrip, 'on'/'off')이 덮어쓴다.
 */
export const DEFAULT_COUNTERTOP = Object.freeze({
  backsplash: 1,
  backsplashH: 50,
  frontLip: 1,
  frontLipH: 40,
  drip: 1,
});

export const DEFAULT_LEADS = Object.freeze({
  /** 도어 외주(상일) 최소 납기, 근무일 */
  doorLeadDays: 3,
  /** 재단+엣지 외주 납기, 근무일 */
  outsourceLeadDays: 2,
  /** 상판 주문 마감 — 설치일 몇 근무일 전까지 (2026-10-18 사장님: 최소 4일 전, 근무일 기준) */
  topLeadDays: 4,
  /** 설치일이 없을 때 주문일부터 공장 완료까지 잡는 근무일 */
  defaultLeadDays: 7,
});

/**
 * 장당 견적 원가 기준 (원, 부가세 별도). 2026-10-13 대표 확정값 + 거래명세서 실적.
 * 고객 견적 = BOM 수량으로 계산한 실제 원가 × (1 + marginRate).
 */
/**
 * 재단기 설정 (2026-11-18 사장님 「CNC 설정 정보는 내가 넣는다」) — 간편 플래너가 재단 배치를 셈할 때 쓰는
 * 톱날 두께 · 원장 가장자리 여백 (mm). 팩토리마다 자기 재단기 값을 「생산 설정」에 적는다.
 * 기본값은 재단 엔진의 기본값과 같다 (js/detaildesign/nesting-engine.js DEFAULT_KERF · DEFAULT_TRIM) — 적지 않으면 지금과 같은 배치다.
 */
export const DEFAULT_CUT = Object.freeze({
  kerf: 4, // 톱날 두께
  trim: 10, // 원장 네 변의 가장자리 여백
});
/** 받는 범위 (mm) — 0.1 단위로 적는다 */
export const CUT_LIMITS = Object.freeze({ kerf: [0, 10], trim: [0, 100] });

/**
 * 소부품 · 밴드 재고 (2026-11-19 사장님 「소부품 더하기, 빼기로 구분해서 더하기는 2.밴드도 원장에 놓기 : 재단에 포함 시키고,
 *   빼기는 밴드 재고 운영, 60*2440의 밴드를 18개 기본 재고로 만들고 8개가 남으면 새로운 밴드재고 만들기로 요청.」 · 질문 창 「팩토리 설정 한 번」 ·
 *   「PB 15T · 몸통 색마다 따로」). 팩토리마다 하나 — 「생산 설정」에서 고른다.
 *   mode   place 더하기 = 소부품(한 변 70 이하)도 원장에 놓아 재단 · stock 빼기 = 재고 밴드에 맞는 부재는 밴드 재고에서, 나머지는 원장에
 *   width · length  재고 밴드 한 본 (mm) · material · thickness 재고 밴드 판 (PB 15T — 바꾸지 않는다)
 *   base   한 번 만드는 수 (원장 1장에서 18본) · reorder 남은 수가 이 이하가 되면 「밴드 만들기」 요청
 *   기본 mode 는 place (재단에 포함 — 재고를 따로 두지 않는 팩토리) — 내 판단, 사장님 확인 몫.
 */
/**
 * 설치 때 늘 챙길 것 (2026-12-04 대표님 「설치 지시서에 챙겨야할 품목 나와야함」 → 질문 페이지 답: 소모품은 생산 설정 칸, 내용만 표시).
 *   설계에 없는 소모품 — 설치 지시서 「챙길 것」 부자재 줄에 이름만 싣는다 (발행 때 고정). 처음 목록은 대표님이 적은 것
 */
export const DEFAULT_INSTALL = Object.freeze({ consumables: Object.freeze(['실리콘', '피스', '청소도구', '마대', '앙카', '우라칩', '쫄 여유']) });
export const INSTALL_CONSUMABLES_MAX = 40;
export const INSTALL_CONSUMABLE_LEN = 40;

export const DEFAULT_BAND = Object.freeze({ mode: 'place', width: 60, length: 2440, material: 'PB', thickness: 15, base: 18, reorder: 8 });
export const BAND_MODES = Object.freeze(['place', 'stock']);
/** 받는 범위 — 폭 · 길이 mm, 수는 본 */
export const BAND_LIMITS = Object.freeze({ width: [30, 100], length: [1000, 3000], base: [1, 100], reorder: [0, 99] });

export const DEFAULT_QUOTE = Object.freeze({
  pbSheet: 32000, // 몸통 PB 15T
  backSheet: 19500, // 뒷판 MDF 2.7T PVC
  edgeRoll: 16500, // 0.6T PVC 엣지 1롤
  // 1롤 길이 (m) — 100m (2026-11-18 대표 확정). 예전 기본 200 은 mergeSettings 가 바꿔 읽는다
  edgeRollMeters: 100,
  // 1T 엣지 (2026-12-07 대표님 「1T 단가 칸 생산설정에 만들어」) — 0 = 아직 안 적음 → 견적에 「단가 없음」 (price-resolve.js resolveEdgePrice).
  //   1롤 길이는 0.6T 와 따로 적는다 (처음 값은 0.6T 와 같은 100m — 팩토리가 쓰는 롤에 맞게 고친다)
  edgeRoll1T: 0,
  edgeRoll1TMeters: 100,
  doorSheet: 100000, // 도어 외주 원장 1장 (실적 평균 91,654)
  hinge: 460,
  rail: 8600,
  leg: 600,
  shelfPin: 20,
  rod: 1700,
  // 나머지 엔진 철물 분류 (2026-12-03 대표님 「견적에 쓸 철물은 모두 쓸거고, 생산 설정에 기본값 입력 할 수 있게 해주면 됨」).
  //   단위는 엔진 BOM 줄 그대로 · 0 = 아직 안 적음 → 견적에 「단가 없음」 (price-resolve.js resolveHardwarePrice).
  //   슬라이딩은 엔진이 레일(조)과 부속(EA)을 따로 내므로 두 칸.
  handle: 0, // 손잡이 1개
  spiceBasket: 0, // 양념망 (풀아웃) 1세트
  liftUp: 0, // 리프트업 철물 1세트
  gasStay: 0, // 가스쇼바 1개
  kickCover: 0, // 걸레받이카바 1개
  slidingRail: 0, // 슬라이딩 상·하레일 1조
  slidingFitting: 0, // 슬라이딩 상부속 · 하부속 1개
  benchPipe: 0, // 벤치 받침 각파이프 1개
  // C찬넬 (2026-12-08 대표님 「막대 1개 단가 칸을 생산 설정에 만들어 붙임」 · 2026-12-09 「3000mm 당 실버 · 흑니켈 · 골드 · 화이트, 꺽쇠 1개, 마감캡」)
  //   막대 줄(「C찬넬 막대」 · 「C찬넬(중간) 막대」, 규격 '3000mm · <색>') 수량 × 그 색 칸 (모르는 색 · 색 없음 = 실버 칸) · 꺽쇠 · 마감캡 줄 수량 × 칸.
  //   조각 줄은 값을 매기지 않는다 — 막대로 한 번만 센다 (quote-sheet.js hardwarePriceKeyOf). 0 = 아직 안 적음 → 「단가 없음」
  cChannelBar: 0, // C찬넬 막대 (3000mm) — 실버
  cChannelBarBlackNickel: 0, // C찬넬 막대 (3000mm) — 흑니켈
  cChannelBarGold: 0, // C찬넬 막대 (3000mm) — 골드
  cChannelBarWhite: 0, // C찬넬 막대 (3000mm) — 화이트
  cChannelBracket: 0, // C찬넬 꺽쇠 1개
  cChannelCap: 0, // C찬넬 마감캡 1개
  fastenerPerBox: 1800, // 미니픽스·피스
  cutterMonthly: 3500000, // 재단 기사 월급 (4대보험 포함)
  workDays: 22,
  // 간접비(월세·전기·차량·광고 등)는 매출 전체에서 충당하고 품목 원가에는 넣지 않는다 (2026-10-13 대표).
  // 품목에 배분하고 싶으면 공장 작업 1시간당 금액을 넣는다 (예: 월 380만 ÷ 월 20건 × 5.7h ≈ 33,000).
  overheadPerHour: 0,
  installPerMeter: 40000, // 시공 외주, 시공 길이 m당
  // 상판·설비·철거도 원가 × (1 + 마진) — 견적 전체가 "최종 지출비용 × 1.2" 가 되게 (2026-10-13 대표)
  // 인조대리석 상판 매입+시공, m당 — 고객가 m당 16만 ÷ 1.2 (2026-10-19 대표 확정). 예전 기본 125,000 은 mergeSettings 가 바꿔 읽는다
  countertopPerMeter: 133333,
  // 다른 상판 재질 원가 (2026-12-03 대표님 「세라믹은 1장당 가격으로 책정하고 나머지 상판은 m당 책정」) — 공급처에서 받은 매입(+가공 · 시공) 값.
  //   0 = 아직 안 적음 → 조사 참고가(DB 0092)로 셈한다 (price-resolve.js resolveTopPrice)
  stoneTopPerMeter: 0, // 엔지니어드 스톤 (m당)
  ptTopPerMeter: 0, // PT (m당)
  mdfTopPerMeter: 0, // MDF (m당)
  pbTopPerMeter: 0, // PB (m당)
  ceramicSlab: 0, // 세라믹 원장 1장
  // 세라믹 원장 크기 (mm) — 상판 조각을 원장에 놓아 장수를 센다 (top-sheets.js). 기본 3200 × 1600 (2026-12-03 대표님 질문 창)
  ceramicSlabLength: 3200,
  ceramicSlabWidth: 1600,
  sinkBowl: 55000, // 싱크볼 (거래명세서 DS850)
  faucet: 30000, // 수전 (거래명세서 KF-7)
  hood: 59000, // 후드 (거래명세서 하이드 IB60S)
  // 기존 철거, 철거할 가구 길이 m당 — 고객가 m당 3만 ÷ 1.2 (2026-10-19 대표 확정).
  //   길이는 실측에서 확정한 상부 · 하부 · 키큰장 · 붙박이장 길이의 합 (2026-12-03 대표 「철거는 실측 때 확정」 — quote-sheet.js extraCostLines)
  demolitionPerMeter: 25000,
  // 실측 허용 차이 (mm) — 벽 길이 · 천장 높이가 실측과 이보다 더 어긋나면 고객 확인서를 내지 않는다 (2026-12-03 대표 「10mm」 — documents.js)
  measureTolerance: 10,
  // 원판 장수 계산 (2026-10-13 대표): 자투리를 재사용하므로 현장마다 정수 장수가 아니라 면적 기준.
  //   PB·뒷판 = 부재 면적 ÷ (원판 면적 × pbYield), 0.1장 단위 올림
  //   도어    = 부재 면적 ÷ (원판 면적 × doorYield), 0.5장 단위 올림 (상일이 반 장 단위로 청구)
  // sheetBasis 를 'nested' 로 두면 예전처럼 재단 배치의 정수 장수를 쓴다.
  sheetBasis: 'area',
  pbYield: 0.8,
  doorYield: 0.8,
  // 고정비 회수 — 몸통 PB 1장마다 원가에 더하는 금액 (2026-10-29 대표 확정).
  //   소비자 가격을 캐비닛 · 시공 m당 20만 원(부가세 포함)에 맞춘 값 — 시험용 표준 싱크대(sink15)에서 m당 199,928원.
  //   이력: 예전 54,500 은 기준 월 60건 고정비(간접비 · 대표 급여 · 대출 · 놀고 있는 인건비)를 330장으로 나눈 값 (2026-10-21).
  //         32,800 은 엣지 1롤을 200m 로 셈하던 때의 값 — 100m 로 고치면서 표준 싱크대 견적이 그대로이게 31,500 으로 (2026-11-18 대표 확정).
  //         예전 기본 32,800 은 mergeSettings 가 바꿔 읽는다.
  //   손익 요약에서는 지출이 아니라 매출로 본다.
  fixedPerPbSheet: 31500,
  // 월 고정비 — 품목 원가 밖에서 매출 전체로 덮는 돈. 월 손익 요약에서만 뺀다.
  //   월세 130만 + 운영비 250만 + 4명 식대 54만 + 동력 전기 25만 + 4대보험·퇴직(상시 인원분) 약 160만 (대표 급여는 별도)
  overheadMonthly: 6190000,
  marginRate: 0.2, // 고객 금액 = 최종 지출비용 × (1 + 이 값)
  // 업체(거래처) 금액 = 최종 지출비용 × (1 + 이 값) = 소비자 금액 × 0.9 = 원가 × 1.2 × 0.9 (2026-10-29 대표 확정)
  partnerMarginRate: 0.08,
  // 서랍 박스 1개당 원가 (서랍 1개 = 모듈 1개) — 소비자 50,000 · 업체 45,000 이 되는 값 (2026-10-29 대표 확정).
  //   서랍 자재 · 레일 · 조립 노무는 몸통 줄에 그대로 있다 — 이 값은 「서랍 박스」 줄로 따로 더한다
  drawerBox: 41667,
});
