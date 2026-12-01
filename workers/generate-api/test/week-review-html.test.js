/**
 * 2026-12-02: 주간 검토 페이지 (scripts/week-review-html.mjs).
 *
 * 고정하는 것:
 *   1) 일곱 날이 모두 나온다 — 구운 날은 사진 줄, 굽지 않은 캐러셀은 「사진이 아직 없습니다」, 영상 · 업체 · 매거진은 「아직 만드는 틀이 없습니다」
 *   2) 사진은 상대 경로, 장마다 색 이름이 든 alt. 마지막 장은 안내 장
 *   3) 「AI 연출」 고지와 「아직 어디에도 올리지 않았습니다」가 있다
 *   4) 게시 글 · 이름의 꺾쇠는 글자로 나온다 (태그가 되지 않는다)
 *   5) 아티팩트 꼴 — title 이 있고 doctype · html · body 태그는 없다, 색은 밝음 · 어두움 둘 다
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planWeek } from '../src/week-plan.js';
import { buildReviewHtml, esc } from '../scripts/week-review-html.mjs';

const plan = planWeek('2026-12-07');
const mon = plan.days[0];
const files = ['01', '02', '03', '04', '05', '06-cta'].map((n) => `2026-12-07-x/${n}.jpg`);

test('일곱 날 — 구운 날 · 굽지 않은 날 · 틀 없는 날', () => {
  const html = buildReviewHtml(plan, { [mon.date]: { files, caption: '글' } });
  assert.equal(html.match(/<li class="day/g).length, 7);
  assert.equal(html.match(/<ol class="strip">/g).length, 1);
  assert.equal(html.match(/사진이 아직 없습니다/g).length, 3);
  assert.equal(html.match(/아직 만드는 틀이 없습니다/g).length, 3);
  assert.match(html, /이번 주는 1개가 준비됐고, 나머지 6개는 아직 자리만 있습니다/);
  for (const d of plan.days) assert.ok(html.includes(d.date));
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
  assert.equal(html.includes('<script>'), false);
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt; #주방'));
});

test('아티팩트 꼴 — title, 문서 태그 없음, 밝음 · 어두움', () => {
  const html = buildReviewHtml(plan, {});
  assert.match(html, /^<title>SEGAN 주간 검토 2026-12-07<\/title>/);
  assert.equal(/<!doctype|<html|<body|<head[\s>]/i.test(html), false);
  assert.match(html, /prefers-color-scheme: dark/);
  assert.match(html, /:root\[data-theme="dark"\]/);
  assert.match(html, /padding-left: max\(16px, env\(safe-area-inset-left, 0px\)\)/);
});
