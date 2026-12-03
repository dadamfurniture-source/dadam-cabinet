/**
 * 2026-12-02: SNS 주간 편성 (src/week-plan.js).
 *
 * 고정하는 것:
 *   1) 하루에 하나, 일곱 날 — 월 주방 · 화 붙박이장/드레스룸 · 수 영상 · 목 업체 · 금 냉장고장/홈카페장 · 토 매거진 · 일 수납장/작은방
 *   2) 주방은 한 주에 한 번뿐이다 (대표님 「주방 말고, 다른 품목도 날마다 다르게」)
 *   3) 같은 주는 늘 같은 편성, 다음 주는 다른 구조 — 열다섯 구조가 모두 나온다 (12-02 화장대 · 현관 신발장 · 서재 더함)
 *   4) 캐러셀 한 세트 = 서로 다른 색 조합 다섯, 첫 장은 새로 찍고 나머지는 색만 바꾼다. 손잡이 문장이 들어 있다
 *   5) 영상은 그 주에 캐러셀이 있는 날을 가리킨다. 일곱 날 모두 폴더 · 제목 · 꼬리표가 있다
 *   6) 굽기 spec 은 carousel.mjs 가 읽는 꼴이다
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SHOOT_HANDLES_LINE, SHOOT_SUBJECTS, shootTone } from '../src/shoot-prompts.js';
import {
  planWeek,
  mondayOf,
  nextMonday,
  carouselSpec,
  WEEK_DOW,
  SET_PHOTOS,
  WEEK_MAGAZINE,
  WEEK_BIZ_TOPICS,
} from '../src/week-plan.js';

const kinds = (p) => p.days.map((d) => d.kind);
const weekAfter = (n) =>
  new Date(Date.UTC(2026, 11, 7) + n * 7 * 86_400_000).toISOString().slice(0, 10);

test('한 주 = 일곱 날, 요일마다 정해진 꼴', () => {
  const p = planWeek('2026-12-07');
  assert.equal(p.week, '2026-12-07');
  assert.deepEqual(
    p.days.map((d) => d.dow),
    WEEK_DOW
  );
  assert.deepEqual(kinds(p), [
    'carousel',
    'carousel',
    'video',
    'biz',
    'carousel',
    'magazine',
    'carousel',
  ]);
  assert.deepEqual(
    p.days.map((d) => d.date),
    [
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
      '2026-12-13',
    ]
  );
  assert.equal(p.days[3].lane, 'business');
  assert.ok(p.days.filter((d) => d.kind !== 'biz').every((d) => d.lane === 'customer'));
});

test('주 가운데 아무 날짜를 줘도 그 주 월요일로 맞춘다', () => {
  assert.deepEqual(planWeek('2026-12-10'), planWeek('2026-12-07'));
  assert.equal(new Date(mondayOf('2026-12-13')).toISOString().slice(0, 10), '2026-12-07');
  assert.throws(() => planWeek('12/07'), /YYYY-MM-DD/);
  assert.throws(() => planWeek('2026-02-30'), /없는 날짜/);
});

test('다음 월요일 — 금요일 밤(한국 시간)에 돌면 사흘 뒤, 월요일에 돌면 한 주 뒤', () => {
  // 2026-12-04 금 23:00 KST = 14:00 UTC
  assert.equal(nextMonday(Date.UTC(2026, 11, 4, 14)), '2026-12-07');
  // 2026-12-07 월 01:00 KST = 12-06 16:00 UTC
  assert.equal(nextMonday(Date.UTC(2026, 11, 6, 16)), '2026-12-14');
});

test('주방은 한 주에 한 번 — 월요일뿐', () => {
  for (let n = 0; n < 12; n++) {
    const p = planWeek(weekAfter(n));
    const kitchens = p.days.filter((d) => d.subject === 'kitchen');
    assert.equal(kitchens.length, 1);
    assert.equal(kitchens[0].dow, '월');
    assert.equal(p.days[1].subject, 'wardrobe');
    assert.equal(p.days[4].subject, 'storage');
  }
});

test('같은 주는 같은 편성, 열다섯 구조가 모두 돈다', () => {
  assert.deepEqual(planWeek('2026-12-07'), planWeek('2026-12-07'));
  assert.notDeepEqual(planWeek('2026-12-07').days[0].layout, planWeek('2026-12-14').days[0].layout);
  const seen = new Set();
  for (let n = 0; n < 30; n++)
    planWeek(weekAfter(n))
      .days.filter((d) => d.kind === 'carousel')
      .forEach((d) => seen.add(`${d.subject}/${d.layout.key}`));
  const all = Object.entries(SHOOT_SUBJECTS).flatMap(([k, s]) =>
    s.layouts.map((l) => `${k}/${l.key}`)
  );
  assert.equal(all.length, 15);
  assert.deepEqual([...seen].sort(), all.sort());
});

test('캐러셀 한 세트 — 서로 다른 색 다섯, 첫 장은 찍고 나머지는 색만 바꾼다', () => {
  const sets = planWeek('2026-12-07').days.filter((d) => d.kind === 'carousel');
  assert.equal(sets.length, 4);
  for (const d of sets) {
    assert.equal(d.ready, true);
    assert.equal(d.photos.length, SET_PHOTOS);
    assert.equal(new Set(d.photos.map((p) => p.tone)).size, SET_PHOTOS);
    assert.deepEqual(
      d.photos.map((p) => p.file),
      ['01.jpg', '02.jpg', '03.jpg', '04.jpg', '05.jpg']
    );
    assert.deepEqual(
      d.photos.map((p) => p.mode),
      ['shoot', 'recolour', 'recolour', 'recolour', 'recolour']
    );
    for (const p of d.photos) {
      assert.ok(shootTone(p.tone), `예림 색 이름이어야 한다: ${p.tone}`);
      assert.ok(p.prompt.includes(SHOOT_HANDLES_LINE));
    }
    assert.match(d.photos[0].prompt, /^An interior photograph of built-in furniture/);
    assert.match(d.photos[1].prompt, /^Recolour only the built-in furniture/);
    assert.match(d.title, /^같은 (주방|붙박이장|드레스룸|냉장고장|홈카페장|수납장), 다른 색$/);
    assert.equal(d.campaign, `${d.layout.key}-tones_${d.date}`);
  }
  // 바탕 사진은 가구 전체가 보이는 구도만 — 클로즈업 · 반 장면은 쓰지 않는다
  for (let n = 0; n < 12; n++)
    for (const d of planWeek(weekAfter(n)).days.filter((x) => x.kind === 'carousel'))
      assert.ok(
        ['정면 광각', '모서리에서 비스듬히', '문틀 너머', '가구 너머'].includes(d.conditions.shot),
        d.conditions.shot
      );
  // 한 주의 네 세트가 같은 색으로 시작하지 않는다
  assert.equal(new Set(sets.map((d) => d.photos[0].tone)).size, 4);
});

test('영상 · 업체 · 매거진 — 폴더 · 제목 · 꼬리표가 있고, 영상은 그 주 캐러셀 날을 가리킨다', () => {
  for (let n = 0; n < 8; n++) {
    const p = planWeek(weekAfter(n));
    const [video, biz, mag] = [p.days[2], p.days[3], p.days[5]];
    const source = p.days.find((d) => d.kind === 'carousel' && d.date === video.from);
    assert.ok(source);
    assert.equal(video.fromFolder, source.folder);
    assert.equal(video.folder, `${video.date}-video`);
    assert.equal(video.campaign, `${source.layout.key}-video_${video.date}`);
    assert.ok(WEEK_BIZ_TOPICS.includes(biz.topic));
    assert.equal(biz.folder, `${biz.date}-biz-${biz.topic.key}`);
    assert.equal(biz.campaign, `biz-${biz.topic.key}_${biz.date}`);
    assert.ok(WEEK_MAGAZINE.includes(mag.article));
    assert.match(mag.folder, new RegExp(`^${mag.date}-magazine-[a-z-]+$`));
    assert.match(mag.campaign, new RegExp(`^magazine-[a-z-]+_${mag.date}$`));
    // 일곱 날 모두: 만들 수 있고(ready), 폴더가 서로 다르고, 제목이 있다
    assert.ok(p.days.every((d) => d.ready === true && d.title && d.folder));
    assert.equal(new Set(p.days.map((d) => d.folder)).size, 7);
    for (const d of p.days.filter((x) => x.kind === 'carousel'))
      assert.equal(d.folder, `${d.date}-${d.layout.key}`);
  }
  // 매거진 여섯 편 · 업체 주제 넷이 차례로 돈다
  const mags = new Set(
    Array.from({ length: 6 }, (_, n) => planWeek(weekAfter(n)).days[5].article.slug)
  );
  assert.equal(mags.size, 6);
  const topics = new Set(
    Array.from({ length: 4 }, (_, n) => planWeek(weekAfter(n)).days[3].topic.key)
  );
  assert.equal(topics.size, 4);
});

test('굽기 spec — carousel.mjs 가 읽는 꼴', () => {
  const day = planWeek('2026-12-07').days[1];
  const spec = carouselSpec(day, { source: 'threads' });
  assert.deepEqual(Object.keys(spec), ['title', 'subject', 'campaign', 'source', 'slides']);
  assert.equal(spec.subject, 'wardrobe');
  assert.equal(spec.source, 'threads');
  assert.deepEqual(spec.slides[0], { file: '01.jpg', tone: day.photos[0].tone });
  assert.equal('source' in carouselSpec(day), false);
  assert.throws(() => carouselSpec(planWeek('2026-12-07').days[2]), /캐러셀 날이 아닙니다/);
});

test('새 구조(화장대 · 현관 신발장 · 서재) — 제목 · 색 나누기 · 소품이 그 구조의 것', () => {
  const found = {};
  for (let n = 0; n < 12; n++)
    for (const d of planWeek(weekAfter(n)).days.filter((x) => x.kind === 'carousel'))
      if (['vanity', 'shoe-entry', 'study-wall'].includes(d.layout.key)) found[d.layout.key] = d;
  assert.deepEqual(Object.keys(found).sort(), ['shoe-entry', 'study-wall', 'vanity']);
  assert.equal(found.vanity.title, '같은 화장대, 다른 색');
  assert.equal(found['shoe-entry'].title, '같은 신발장, 다른 색');
  assert.equal(found['study-wall'].title, '같은 서재, 다른 색');
  assert.match(found.vanity.photos[0].prompt, /FINISH: Drawer fronts and the tall cabinet:/);
  assert.match(
    found['study-wall'].photos[0].prompt,
    /FINISH: Closed low cabinets, the desk and its drawer:/
  );
  assert.match(
    found['study-wall'].photos[1].prompt,
    /FINISH: Closed low cabinets, the desk and its drawer:/
  );
  assert.match(found['shoe-entry'].photos[0].prompt, /FINISH: Tall door fronts:/);
  // 현관에 커피잔 · 식탁 소품이 오지 않는다 — 구조의 소품을 쓴다
  assert.match(
    found['shoe-entry'].photos[0].prompt,
    /STYLING: only a few everyday objects — [^\n]*(sneakers|loafers|slippers)/
  );
  for (const d of Object.values(found)) assert.ok(d.photos[0].prompt.includes(SHOOT_HANDLES_LINE));
});

test('현관 · 서재에는 상판 · 식탁 줄이 없고, 현관에는 창문 줄도 없다', () => {
  const seen = {};
  for (let n = 0; n < 12; n++)
    for (const d of planWeek(weekAfter(n)).days.filter((x) => x.kind === 'carousel'))
      if (['shoe-entry', 'study-wall'].includes(d.layout.key)) seen[d.layout.key] = d;
  for (const d of Object.values(seen)) {
    const p = d.photos[0].prompt;
    assert.equal(/SURFACES:|LOOSE FURNITURE:|dining table|sink/.test(p), false, d.layout.key);
    assert.equal(d.conditions.surface, null);
  }
  assert.equal(/sliding window/.test(seen['shoe-entry'].photos[0].prompt), false);
  assert.match(seen['shoe-entry'].photos[0].prompt, /ROOM: The hall is finished/);
});
