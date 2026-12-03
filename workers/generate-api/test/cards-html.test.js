/**
 * 2026-12-02: 글 카드 (scripts/cards-html.mjs) — 매거진 요약 카드 · 업체 대상 카드.
 *
 * 고정하는 것:
 *   1) 매거진 글 여섯 편이 모두 읽힌다 — 제목 · 분류 · 요약 · 소제목 · 「고객이 확인할 것」 · 표지 파일
 *   2) 카드는 표지 + 소제목 넷 + 확인할 것. 브랜드 표는 카드에 옮기지 않는다. 표를 가리키는 문장은 뺀다
 *   3) 마지막 장에 글 주소와 「AI 로 만든 이미지」 고지가 있다. 게시 글의 링크는 그 글로 가고 꼬리표가 붙는다
 *   4) 업체 카드의 값은 결제 워커 설정과, 첫 달 무료 조건 · 도구 이름은 구독 화면과 같다
 *   5) 주간 편성이 돌리는 업체 주제마다 카드가 있다. 넉 장, 링크는 구독 화면
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { WEEK_MAGAZINE, WEEK_BIZ_TOPICS } from '../src/week-plan.js';
import {
  parseArticle,
  pickSections,
  magazineCards,
  magazineCaption,
  cardText,
  clip,
  BIZ_PRICES,
  BIZ_TRIAL,
  BIZ_SETS,
  bizCards,
  bizCaption,
} from '../scripts/cards-html.mjs';

const SEGAN = new URL('../../../segan/', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, SEGAN), 'utf8');
const flat = (s) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('매거진 글 여섯 편이 모두 읽힌다', () => {
  assert.equal(WEEK_MAGAZINE.length, 6);
  for (const { slug } of WEEK_MAGAZINE) {
    const a = parseArticle(read(`${slug}.html`));
    assert.equal(`blog-${a.slug}`, slug);
    assert.ok(a.title.length > 5, `${slug} 제목`);
    assert.ok(a.category, `${slug} 분류`);
    assert.ok(a.dek.length > 20, `${slug} 요약`);
    assert.ok(pickSections(a).length >= 3, `${slug} 소제목`);
    assert.ok(a.checks.length >= 3, `${slug} 확인할 것`);
    assert.ok(existsSync(new URL(a.cover, SEGAN)), `${slug} 표지 ${a.cover}`);
    for (const s of a.sections) {
      assert.equal(/[<>]/.test(s.title + s.text), false, `${slug} 태그가 남음`);
      if (s.image) assert.ok(existsSync(new URL(s.image, SEGAN)), `${slug} 그림 ${s.image}`);
    }
    assert.equal(
      a.sections.some((s) => s.title === '고객이 확인할 것'),
      false
    );
  }
  assert.throws(() => parseArticle('<p>글이 아님</p>'), /매거진 글이 아닙니다/);
});

test('카드 = 표지 + 소제목 넷 + 확인할 것, 브랜드 표는 옮기지 않는다', () => {
  for (const { slug } of WEEK_MAGAZINE) {
    const a = parseArticle(read(`${slug}.html`));
    const picks = pickSections(a);
    const pages = magazineCards(a, (rel) => `X/${rel}`);
    assert.equal(pages.length, picks.length + 2);
    assert.equal(pages[0].name, '01');
    assert.match(pages[pages.length - 1].name, /^\d\d-check$/);
    assert.ok(picks.length <= 4);
    assert.equal(
      picks.some((s) => /브랜드/.test(s.title)),
      false
    );
    assert.ok(pages[0].html.includes(`X/magazine/cover-${a.slug}.jpg`));
    const last = pages[pages.length - 1].html;
    assert.ok(last.includes(`dadamfurniture.com/segan/blog-${a.slug}`));
    assert.ok(last.includes('사진은 설명을 위해 AI 로 만든 이미지입니다'));
    assert.ok(last.includes('고객이 확인할 것'));
    // 쪽 번호가 1 / n 부터 n / n 까지
    pages.forEach((p, i) => assert.ok(p.html.includes(`${i + 1} / ${pages.length}`)));
  }
});

test('표를 가리키는 문장은 빼고, 글은 문장 단위로 자른다', () => {
  assert.equal(
    cardText('경첩은 여러 가지로 나뉩니다. 아래는 제조사 표를 정리한 것입니다. 회사마다 다릅니다.'),
    '경첩은 여러 가지로 나뉩니다. 회사마다 다릅니다.'
  );
  assert.equal(cardText('아래의 표를 보세요. 다음 문장.'), '다음 문장.');
  assert.equal(cardText('아래쪽 문은 그대로 둡니다.'), '아래쪽 문은 그대로 둡니다.');
  assert.equal(clip('짧은 글.', 50), '짧은 글.');
  assert.equal(clip('첫 문장입니다. 둘째 문장은 조금 더 깁니다. 셋째.', 12), '첫 문장입니다.');
  const long = clip('가'.repeat(40) + ' ' + '나'.repeat(40), 50);
  assert.ok(long.endsWith('…') && long.length <= 51);
});

test('매거진 게시 글 — 링크는 그 글로, 꼬리표가 붙는다', () => {
  const a = parseArticle(read('blog-hinges.html'));
  const text = magazineCaption(a, { source: 'threads', campaign: 'magazine-hinges_2026-12-12' });
  assert.ok(
    text.includes(
      'https://dadamfurniture.com/segan/blog-hinges?utm_source=threads&utm_medium=social&utm_campaign=magazine-hinges_2026-12-12'
    )
  );
  assert.ok(text.startsWith(a.title));
  assert.match(text, /AI 로 만든 이미지/);
  assert.match(
    magazineCaption(a),
    /utm_source=instagram&utm_medium=social&utm_campaign=magazine-hinges/
  );
});

test('업체 카드의 값 = 결제 워커 설정', () => {
  const toml = readFileSync(new URL('../../payments-api/wrangler.toml', import.meta.url), 'utf8');
  for (const p of BIZ_PRICES) {
    const m = new RegExp(`TOSS_PRICE_${p.tier.toUpperCase()}_KRW\\s*=\\s*"(\\d+)"`).exec(toml);
    assert.ok(m, `${p.tier} 값이 설정에 없음`);
    assert.equal(Number(m[1]), p.krw, `${p.tier} 값`);
  }
});

test('첫 달 무료 조건 · 도구 이름 = 구독 화면의 말', () => {
  const plans = read('plans.html');
  const text = flat(plans);
  for (const line of BIZ_TRIAL) assert.ok(text.includes(line), `구독 화면에 없는 말: ${line}`);
  for (const p of BIZ_PRICES) {
    const tier = new RegExp(
      `data-tier="${p.tier.toLowerCase()}"[\\s\\S]*?<ul class="pl-feats">([\\s\\S]*?)</ul>`
    ).exec(plans);
    assert.ok(tier, `${p.tier} 칸`);
    const feats = flat(tier[1]);
    for (const item of p.feats) assert.ok(feats.includes(item), `${p.tier} 에 없는 도구: ${item}`);
  }
  assert.ok(text.includes('Manager · Expert · Agent 는 팩토리(업체) 구독입니다'));
});

test('업체 카드 — 편성이 돌리는 주제마다 넉 장, 링크는 구독 화면', () => {
  for (const { key } of WEEK_BIZ_TOPICS) {
    assert.ok(BIZ_SETS[key], `카드가 없는 주제: ${key}`);
    assert.equal(BIZ_SETS[key].points.length, 3);
    assert.ok(BIZ_SETS[key].points.every((p) => p.title && p.desc));
    const pages = bizCards(key);
    assert.deepEqual(
      pages.map((p) => p.name),
      ['01', '02', '03', '04-cta']
    );
    assert.ok(pages[0].html.includes('가구 · 인테리어 업체'));
    assert.ok(pages[2].html.includes('월 99,000원') && pages[2].html.includes('월 299,000원'));
    assert.ok(pages[3].html.includes('dadamfurniture.com/segan/plans'));
    for (const line of BIZ_TRIAL) assert.ok(pages[3].html.includes(line));
    const text = bizCaption(key, { campaign: `biz-${key}_2026-12-10` });
    assert.ok(
      text.includes(
        `https://dadamfurniture.com/segan/plans?utm_source=instagram&utm_medium=social&utm_campaign=biz-${key}_2026-12-10`
      )
    );
  }
  assert.throws(() => bizCards('nope'), /모르는 업체 카드 주제/);
});
