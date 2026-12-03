/**
 * 2026-12-03: SNS 카드 문구 파일 (scripts/marketing-copy.json · marketing-copy.mjs · apply-copy.mjs).
 *
 * 고정하는 것:
 *   1) 지금 파일이 검사를 통과한다 — 업체 주제 넷 · 세 가지 · 캐러셀 두 줄
 *   2) 검사가 막는 것: 빈 칸 · 세 줄 넘는 머리 · 세 가지가 아닌 둘째 장 · 캐러셀의 「무료」 · 꺾쇠
 *   3) 페이지 저장소 문서 → 파일 꼴로 옮기고, 바뀐 곳을 줄로 보여 준다
 *   4) 카드 · 캐러셀 · 검토 페이지가 이 파일의 말을 쓴다 (승인 전 주제는 「올리지 않습니다」)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BIZ_KEYS, checkCopy, loadCopy, bizApproved } from '../scripts/marketing-copy.mjs';
import { fromDocs, diffCopy } from '../scripts/apply-copy.mjs';
import { bizCards, bizCaption, BIZ_SETS } from '../scripts/cards-html.mjs';
import { ctaHtml, buildCaption } from '../scripts/carousel-html.mjs';
import { WEEK_BIZ_TOPICS } from '../src/week-plan.js';

const file = () =>
  JSON.parse(readFileSync(new URL('../scripts/marketing-copy.json', import.meta.url), 'utf8'));
const docsOf = (copy) => [
  ...BIZ_KEYS.map((k) => ({ id: `biz-${k}`, data: copy.biz[k] })),
  { id: 'carousel', data: copy.carousel },
];

test('지금 파일은 검사를 통과하고, 편성의 업체 주제와 같다', () => {
  assert.deepEqual(checkCopy(file()), []);
  assert.deepEqual(
    WEEK_BIZ_TOPICS.map((t) => t.key),
    BIZ_KEYS
  );
  assert.equal(loadCopy(), loadCopy());
  for (const k of BIZ_KEYS) assert.equal(typeof bizApproved(k), 'boolean');
  assert.equal(bizApproved('nope'), false);
});

test('검사가 막는 것', () => {
  const bad = (fn) => {
    const c = file();
    fn(c);
    return checkCopy(c);
  };
  assert.match(bad((c) => (c.biz.leads.head = ' ')).join(), /큰 글씨가 비었습니다/);
  assert.match(bad((c) => (c.biz.leads.head = '가\n나\n다')).join(), /두 줄까지/);
  assert.match(bad((c) => c.biz.planner.points.pop()).join(), /세 가지여야/);
  assert.match(bad((c) => (c.biz.planner.points[1].desc = '')).join(), /2번째 설명이 비었습니다/);
  assert.match(bad((c) => delete c.biz['work-orders']).join(), /work-orders」가 없습니다/);
  assert.match(bad((c) => (c.biz.extra = c.biz.leads)).join(), /모르는 업체 카드 주제: extra/);
  assert.match(bad((c) => (c.carousel.ctaSub = '무료 상담을 받아 보세요')).join(), /무료/);
  assert.match(bad((c) => (c.carousel.captionConsult = '<b>상담</b>')).join(), /꺾쇠/);
  // 업체 카드 「첫 달 무료」는 구독 화면에 있는 말이라 막지 않는다
  assert.equal(file().biz['free-month'].head.includes('무료'), true);
});

test('저장소 문서 → 파일 꼴, 바뀐 곳을 줄로', () => {
  const cur = file();
  const same = fromDocs(docsOf(cur), cur);
  assert.deepEqual(diffCopy(cur, same), []);
  const docs = docsOf(cur).map((d) => ({ id: d.id, data: JSON.parse(JSON.stringify(d.data)) }));
  docs[0].data.head = '  상담이 들어오는\r\n가구 업체 ';
  // 승인은 지금 파일 값의 반대로 — 파일이 바뀌어도 시험이 그대로 돈다
  const was = cur.biz.leads.approved;
  docs[0].data.approved = !was;
  docs[1].data.points[2].desc = '사업자등록번호마다 한 번만 받을 수 있습니다.';
  docs[4].data.ctaSub = '그 자리에서 상담을 신청하세요.';
  const next = fromDocs(docs, cur);
  assert.equal(next.biz.leads.head, '상담이 들어오는\n가구 업체');
  assert.equal(next.biz.leads.approved, !was);
  assert.deepEqual(checkCopy(next), []);
  const lines = diffCopy(cur, next);
  assert.equal(lines.length, 4);
  assert.match(lines.join('\n'), /업체 leads · head/);
  assert.match(
    lines.join('\n'),
    was ? /업체 leads · 승인: 예 → 아니오/ : /업체 leads · 승인: 아니오 → 예/
  );
  assert.match(lines.join('\n'), /업체 free-month · 3 설명/);
  assert.match(lines.join('\n'), /캐러셀 · ctaSub/);
  // 저장소에 없는 주제는 비어 검사에 걸린다 — 반쪽만 옮기지 않는다
  assert.match(checkCopy(fromDocs(docs.slice(1), cur)).join(), /leads」가 없습니다/);
});

test('카드 · 캐러셀이 파일의 말을 쓴다', () => {
  const c = file();
  assert.deepEqual(BIZ_SETS, c.biz);
  const pages = bizCards('leads');
  assert.ok(pages[0].html.includes(c.biz.leads.sub));
  for (const p of c.biz.leads.points) assert.ok(pages[1].html.includes(p.title));
  assert.ok(
    bizCaption('leads').includes(`· ${c.biz.leads.points[0].title} — ${c.biz.leads.points[0].desc}`)
  );
  assert.ok(ctaHtml({ tones: ['가 · 나'] }).includes(c.carousel.ctaSub));
  assert.ok(buildCaption({ title: 't', tones: ['가 · 나'] }).includes(c.carousel.captionConsult));
});

test('첫 장 큰 글씨 — 줄이 길면 한 단계씩 줄인다', async () => {
  const { headSize } = await import('../scripts/cards-html.mjs');
  assert.equal(headSize('고객 상담을\n받는 가구 업체'), 104);
  assert.equal(headSize('직접 만든 사진으로\n가구제작 의뢰하세요.'), 89);
  assert.equal(headSize('인테리어, 가구 업체 사장님!\n첫 달 무료'), 61);
  assert.equal(headSize('스무 글자가 넘는 아주 아주 긴 한 줄입니다'), 56);
  assert.equal(headSize(''), 104);
  const html = bizCards('leads')[0].html;
  assert.match(html, new RegExp(`<h1 style="font-size:${headSize(file().biz.leads.head)}px">`));
});
