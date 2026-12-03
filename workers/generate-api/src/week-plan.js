/**
 * 2026-12-02: SNS 주간 편성 — 하루에 하나, 날마다 다른 품목 (대표님 「주방 말고, 다른 품목도 날마다 다르게」).
 *
 * 월 주방 · 화 붙박이장/드레스룸 · 수 짧은 영상 · 목 업체 대상 카드 · 금 냉장고장/홈카페장 ·
 * 토 매거진 요약 카드 · 일 수납장/작은방. 주방은 주 1회만.
 *
 * 같은 주(월요일 날짜)를 주면 늘 같은 편성이 나온다 — 예약 작업이 다시 돌아도 같은 것을 만든다.
 * 구조 · 평형 · 촬영 · 빛 · 자재 · 색 조합은 주마다 한 칸씩 밀려 돈다.
 *
 * 캐러셀 날은 찍을 것(바탕 한 장 + 색만 바꾼 넷)의 프롬프트까지 낸다. 영상 · 업체 카드 · 매거진 카드는
 * 무엇을 다룰지와 폴더만 정한다 — 사진을 새로 찍지 않고 scripts/week-bake.mjs 가 굽는다
 * (영상 = 그 주 캐러셀의 구운 장들, 업체 카드 = 구독 화면의 말, 매거진 카드 = 매거진 글).
 */
import {
  SHOOT_SUBJECTS,
  SHOOT_HOMES,
  SHOOT_SHOTS,
  SHOOT_LIGHTS,
  SHOOT_PROPS,
  SHOOT_SURFACES,
  SHOOT_FLOORS,
  SHOOT_TABLES,
  SHOOT_SOFT,
  SHOOT_TONES,
  buildShootPrompt,
  buildShootRecolourPrompt,
} from './shoot-prompts.js';

const DAY_MS = 86_400_000;
/** 주 번호의 기준 월요일 (이 날이 0주). */
const EPOCH_MONDAY = Date.UTC(2026, 0, 5);
export const WEEK_DOW = ['월', '화', '수', '목', '금', '토', '일'];
/** 캐러셀 한 세트의 사진 수 (바탕 1 + 색만 바꾼 4). 마지막 안내 장은 캐러셀 굽기가 붙인다. */
export const SET_PHOTOS = 5;

/** 요일(월 = 0)마다 돌리는 품목 · 구조. */
const CAROUSEL_DAYS = {
  0: [
    ['kitchen', 'one-wall'],
    ['kitchen', 'l-shape'],
    ['kitchen', 'u-shape'],
    ['kitchen', 'peninsula'],
    ['kitchen', 'island'],
  ],
  1: [
    ['wardrobe', 'bedroom-wall'],
    ['wardrobe', 'dress-l'],
    ['wardrobe', 'dress-parallel'],
  ],
  4: [
    ['storage', 'fridge-wall'],
    ['storage', 'home-cafe'],
    ['storage', 'shoe-entry'],
  ],
  6: [
    ['storage', 'dining-storage'],
    ['wardrobe', 'desk-niche'],
    ['wardrobe', 'vanity'],
    ['storage', 'study-wall'],
  ],
};

/** 사진 · 글에 찍는 품목 이름 — 「같은 ○○, 다른 색」. */
const TITLE_WORD = {
  'one-wall': '주방',
  'l-shape': '주방',
  'u-shape': '주방',
  peninsula: '주방',
  island: '주방',
  'bedroom-wall': '붙박이장',
  'dress-l': '드레스룸',
  'dress-parallel': '드레스룸',
  'desk-niche': '붙박이장',
  'fridge-wall': '냉장고장',
  'home-cafe': '홈카페장',
  'dining-storage': '수납장',
  'shoe-entry': '신발장',
  vanity: '화장대',
  'study-wall': '서재',
};

/** 매거진 글 — 토요일 요약 카드가 차례로 다룬다 (segan/blog-*.html). */
export const WEEK_MAGAZINE = [
  { slug: 'blog-materials', label: '자재' },
  { slug: 'blog-edge-finish', label: '설치 · 마감' },
  { slug: 'blog-hardware', label: '하드웨어' },
  { slug: 'blog-kitchen-appliances', label: '주방기기' },
  { slug: 'blog-drawer-rails', label: '서랍 레일' },
  { slug: 'blog-hinges', label: '경첩' },
];

/** 업체 대상 카드가 차례로 다루는 것 (문구는 대표님 확인 뒤 — 여기는 주제만). */
export const WEEK_BIZ_TOPICS = [
  { key: 'leads', label: '고객 상담 배분' },
  { key: 'free-month', label: '사업자등록증 첫 달 무료' },
  { key: 'planner', label: '간편 플래너' },
  { key: 'work-orders', label: '작업지시서 · BOM' },
];

/**
 * 캐러셀 바탕 사진의 구도 — 가구 전체가 보이는 것만.
 * 「한쪽 끝 반 장면」 · 「두 색이 만나는 곳」은 색만 바꾼 넷을 나란히 봤을 때 무엇이 달라졌는지 읽히지 않는다.
 */
const SET_SHOT_KEYS = ['wide-straight', 'three-quarter', 'doorway', 'across-table'];
const SET_SHOTS = SHOOT_SHOTS.filter((s) => SET_SHOT_KEYS.includes(s.key));

/** 영상이 바탕으로 삼는 그 주의 캐러셀 요일 (월 · 화 · 금 · 일을 주마다 돌린다). */
const VIDEO_FROM = [0, 1, 4, 6];

const pick = (list, n) => list[((n % list.length) + list.length) % list.length];
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);

/** 'YYYY-MM-DD' → 그 날이 든 주의 월요일 (UTC 자정 ms). 날짜가 아니면 던진다. */
export function mondayOf(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
  if (!m) throw new Error(`날짜는 YYYY-MM-DD 로 적습니다: ${dateStr}`);
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  if (iso(ms) !== dateStr) throw new Error(`없는 날짜입니다: ${dateStr}`);
  const dow = (new Date(ms).getUTCDay() + 6) % 7; // 월 = 0
  return ms - dow * DAY_MS;
}

/** 오늘(now) 다음에 오는 월요일 — 금요일 밤에 돌면 사흘 뒤 월요일. 한국 시간 기준. */
export function nextMonday(now = Date.now()) {
  const kst = now + 9 * 3_600_000;
  const today = Date.UTC(
    new Date(kst).getUTCFullYear(),
    new Date(kst).getUTCMonth(),
    new Date(kst).getUTCDate()
  );
  const dow = (new Date(today).getUTCDay() + 6) % 7;
  return iso(today + (7 - dow) * DAY_MS);
}

function carouselDay(week, day, date) {
  const [subject, layoutKey] = pick(CAROUSEL_DAYS[day], week);
  const subj = SHOOT_SUBJECTS[subject];
  const layout = subj.layouts.find((l) => l.key === layoutKey);
  if (!layout) throw new Error(`모르는 구조: ${subject}/${layoutKey}`);
  const n = week * 7 + day; // 주 · 요일마다 다른 칸
  const isRoom = subject === 'wardrobe';
  // 색 조합 — 여덟 가운데 다섯을 잇달아. 한 주의 네 세트는 시작이 둘씩 밀려 첫 장 색이 서로 다르다
  const slot = Object.keys(CAROUSEL_DAYS).map(Number).indexOf(day);
  const start = week * 3 + slot * 2;
  const tones = Array.from({ length: SET_PHOTOS }, (_, i) => pick(SHOOT_TONES, start + i));
  const shot = {
    subject,
    layout,
    home: pick(SHOOT_HOMES, n),
    shot: pick(SET_SHOTS, week + slot),
    light: pick(SHOOT_LIGHTS, week * 3 + day),
    props: pick(layout.props || SHOOT_PROPS[subject], n),
    tone: tones[0],
    surface: isRoom || layout.noSurface ? null : pick(SHOOT_SURFACES, n),
    floor: pick(SHOOT_FLOORS, week + day),
    table: isRoom ? pick(SHOOT_SOFT, n) : pick(SHOOT_TABLES, n),
  };
  const word = TITLE_WORD[layoutKey];
  return {
    date,
    dow: WEEK_DOW[day],
    kind: 'carousel',
    lane: 'customer',
    ready: true,
    folder: `${date}-${layoutKey}`,
    subject,
    layout: { key: layout.key, label: layout.label },
    title: `같은 ${word}, 다른 색`,
    campaign: `${layoutKey}-tones_${date}`,
    conditions: {
      home: shot.home.label,
      shot: shot.shot.label,
      light: shot.light.label,
      surface: shot.surface ? shot.surface.label : null,
      floor: shot.floor.label,
      table: shot.table.label,
    },
    photos: tones.map((tone, i) => ({
      file: `${String(i + 1).padStart(2, '0')}.jpg`,
      tone: tone.tone,
      // 첫 장은 새로 찍고, 나머지는 첫 장을 참고 이미지로 넣어 가구 색만 바꾼다
      mode: i === 0 ? 'shoot' : 'recolour',
      prompt: i === 0 ? buildShootPrompt(shot) : buildShootRecolourPrompt(shot, tone),
    })),
  };
}

/**
 * 한 주 편성.
 * @param {string} monday  그 주 아무 날짜 'YYYY-MM-DD' (월요일로 맞춘다)
 * @returns {{week:string, index:number, days:object[]}}
 */
export function planWeek(monday) {
  const start = mondayOf(monday);
  const week = Math.round((start - EPOCH_MONDAY) / (7 * DAY_MS));
  const dateOf = (d) => iso(start + d * DAY_MS);
  const days = [];
  for (let d = 0; d < 7; d++) {
    const date = dateOf(d);
    const base = { date, dow: WEEK_DOW[d] };
    if (CAROUSEL_DAYS[d]) days.push(carouselDay(week, d, date));
    else if (d === 2) {
      const from = pick(VIDEO_FROM, week);
      days.push({
        ...base,
        kind: 'video',
        lane: 'customer',
        ready: true,
        folder: `${date}-video`,
        title: '색이 넘어가는 짧은 영상',
        from: dateOf(from),
        note: '그 날 캐러셀의 구운 장들을 차례로 흐려 넘기는 세로 영상',
      });
    } else if (d === 3) {
      days.push({
        ...base,
        kind: 'biz',
        lane: 'business',
        ready: true,
        topic: pick(WEEK_BIZ_TOPICS, week),
      });
      const biz = days[days.length - 1];
      biz.folder = `${date}-biz-${biz.topic.key}`;
      biz.title = `업체 대상 — ${biz.topic.label}`;
      biz.campaign = `biz-${biz.topic.key}_${date}`;
    } else {
      days.push({
        ...base,
        kind: 'magazine',
        lane: 'customer',
        ready: true,
        article: pick(WEEK_MAGAZINE, week),
      });
      const mag = days[days.length - 1];
      mag.folder = `${date}-magazine-${mag.article.slug.replace(/^blog-/, '')}`;
      mag.title = `매거진 — ${mag.article.label}`;
      mag.campaign = `${mag.article.slug.replace(/^blog-/, 'magazine-')}_${date}`;
    }
  }
  // 영상이 가리키는 날에 실제로 캐러셀이 있어야 한다 — 그 날의 폴더 · 꼬리표를 이어 받는다
  const video = days[2];
  const source = days.find((x) => x.kind === 'carousel' && x.date === video.from);
  if (!source) throw new Error('영상의 바탕 날에 캐러셀이 없습니다');
  video.fromFolder = source.folder;
  video.campaign = `${source.layout.key}-video_${video.date}`;
  return { week: iso(start), index: week, days };
}

/** 캐러셀 굽기(scripts/carousel.mjs)가 읽는 spec — 사진 파일은 spec 과 같은 폴더에 둔다. */
export function carouselSpec(day, { source } = {}) {
  if (!day || day.kind !== 'carousel') throw new Error('캐러셀 날이 아닙니다');
  return {
    title: day.title,
    subject: day.subject,
    campaign: day.campaign,
    ...(source ? { source } : {}),
    slides: day.photos.map((p) => ({ file: p.file, tone: p.tone })),
  };
}
