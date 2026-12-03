/**
 * 2026-12-02: 주간 검토 페이지 (scripts/week-review-html.mjs).
 *
 * 고정하는 것:
 *   1) 일곱 날이 모두 나온다 — 구운 날은 사진 줄(또는 영상), 굽지 않은 캐러셀은 「사진이 아직 없습니다」, 나머지는 「아직 굽지 않았습니다」
 *   1-1) 영상은 video 로, 문구 확인 전인 업체 카드는 「올리지 않습니다」가 붙는다
 *   2) 사진은 상대 경로, 장마다 색 이름이 든 alt. 마지막 장은 안내 장
 *   3) 「AI 연출」 고지와 「아직 어디에도 올리지 않았습니다」가 있다
 *   4) 게시 글 · 이름의 꺾쇠는 글자로 나온다 (태그가 되지 않는다)
 *   5) 아티팩트 꼴 — title 이 있고 doctype · html · body 태그는 없다, 색은 밝음 · 어두움 둘 다
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planWeek } from '../src/week-plan.js';
import { buildReviewHtml, asDocument, esc } from '../scripts/week-review-html.mjs';

const plan = planWeek('2026-12-07');
const mon = plan.days[0];
const files = ['01', '02', '03', '04', '05', '06-cta'].map((n) => `2026-12-07-x/${n}.jpg`);

test('일곱 날 — 구운 날 · 굽지 않은 날', () => {
  const html = buildReviewHtml(plan, { [mon.date]: { files, caption: '글' } });
  assert.equal(html.match(/<li class="day/g).length, 7);
  assert.equal(html.match(/<ol class="strip">/g).length, 1);
  assert.equal(html.match(/사진이 아직 없습니다/g).length, 3);
  assert.equal(html.match(/아직 굽지 않았습니다/g).length, 3);
  assert.match(html, /이번 주는 1개가 준비됐습니다\. 나머지 6개는 아직 만들지 않았습니다/);
  for (const d of plan.days) assert.ok(html.includes(d.date));
});

test('영상 · 매거진 · 업체 — 영상은 video, 문구 확인 전인 카드는 올리지 않는다고 적는다', () => {
  const [video, biz, mag] = [plan.days[2], plan.days[3], plan.days[5]];
  const html = buildReviewHtml(plan, {
    [video.date]: { video: 'v/video.mp4', poster: 'v/poster.jpg', caption: '영상 글' },
    [biz.date]: { files: ['b/01.jpg', 'b/02.jpg'], hold: '문구 확인 전 — 올리지 않습니다' },
    [mag.date]: { files: ['m/01.jpg'] },
  });
  assert.ok(
    html.includes(
      '<video class="clip" controls playsinline preload="metadata" poster="v/poster.jpg" src="v/video.mp4"></video>'
    )
  );
  assert.equal(html.match(/<video /g).length, 1);
  assert.ok(html.includes('문구 확인 전 — 올리지 않습니다'));
  assert.ok(html.includes(`alt="${biz.title} 1번째 장"`));
  assert.ok(html.includes(`alt="${mag.title} 1번째 장"`));
  assert.match(html, /이번 주는 3개가 준비됐습니다/);
  const all = {};
  for (const d of plan.days)
    all[d.date] = d.kind === 'video' ? { video: 'x.mp4' } : { files: ['a.jpg'] };
  assert.match(buildReviewHtml(plan, all), /일곱 날이 모두 찼습니다/);
});

test('사진은 상대 경로, alt 에 색 이름 — 마지막은 안내 장', () => {
  const html = buildReviewHtml(plan, { [mon.date]: { files } });
  assert.equal(html.match(/<img /g).length, 6);
  assert.ok(html.includes(`src="2026-12-07-x/01.jpg"`));
  assert.ok(html.includes(`1번째 장 — ${mon.photos[0].tone}`));
  assert.ok(html.includes('6번째 장 — 안내 장'));
  assert.equal(/src="(https?:|\/|[A-Za-z]:)/.test(html), false);
  assert.equal(html.includes('게시 글 보기'), false);
});

test('고지 — AI 연출 · 아직 올리지 않음 · 빼실 것만', () => {
  const html = buildReviewHtml(plan, {});
  assert.match(html, /AI 로 연출한 이미지이며 실제 시공 사진이 아닙니다/);
  assert.match(html, /아직 어디에도 올리지 않았습니다/);
  assert.match(html, /빼실 것만 요일로 말씀해 주세요/);
});

test('글의 꺾쇠는 글자로', () => {
  assert.equal(esc(`<b>&"'`), '&lt;b&gt;&amp;&quot;&#39;');
  const html = buildReviewHtml(plan, {
    [mon.date]: { files, caption: '<script>alert(1)</script> #주방' },
  });
  assert.equal(html.includes('<script>alert'), false);
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt; #주방'));
});

test('직접 올리기 — 글 복사 단추 · 사진은 크게 여는 링크 · 영상 파일 링크', () => {
  const video = plan.days[2];
  const html = buildReviewHtml(plan, {
    [mon.date]: { files, caption: '월요일 글' },
    [video.date]: { video: 'v/video.mp4', caption: '영상 글' },
  });
  assert.equal(html.match(/<button type="button" class="copy">글 복사<\/button>/g).length, 2);
  assert.ok(html.includes('<pre>월요일 글</pre>'));
  assert.equal(
    html.match(/<a href="2026-12-07-x\/\d\d(-cta)?\.jpg" target="_blank" rel="noopener"><img /g)
      .length,
    6
  );
  assert.ok(
    html.includes(
      '<a class="file" href="v/video.mp4" target="_blank" rel="noopener">영상 파일 열기'
    )
  );
  assert.match(html, /navigator\.clipboard\.writeText/);
  assert.match(html, /길게 눌러 저장합니다/);
});

test('아티팩트 꼴 — title, 문서 태그 없음, 밝음 · 어두움', () => {
  const html = buildReviewHtml(plan, {});
  assert.match(html, /^<title>SEGAN 주간 검토 2026-12-07<\/title>/);
  assert.equal(/<!doctype|<html|<body|<head[\s>]/i.test(html), false);
  assert.match(html, /prefers-color-scheme: dark/);
  assert.match(html, /:root\[data-theme="dark"\]/);
  assert.match(html, /padding-left: max\(16px, env\(safe-area-inset-left, 0px\)\)/);
});

test('완전한 문서 — DOCTYPE 로 시작하고 조각의 머리 · 몸이 제자리에', () => {
  const frag = buildReviewHtml(plan, { [mon.date]: { files } });
  const doc = asDocument(frag);
  assert.ok(doc.startsWith('<!DOCTYPE html>'));
  assert.ok(doc.indexOf('<title>SEGAN 주간 검토 2026-12-07</title>') < doc.indexOf('</head>'));
  assert.ok(doc.indexOf('<div class="wrap">') > doc.indexOf('<body>'));
  assert.equal(doc.match(/<img /g).length, 6);
  assert.match(doc, /viewport-fit=cover/);
  assert.throws(() => asDocument('<p>아님</p>'), /조각이 아닙니다/);
});
