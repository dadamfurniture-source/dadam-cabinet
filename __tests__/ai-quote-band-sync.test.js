/**
 * AI 예상 견적 띠 — 비율은 한 곳 (2026-12-03 견적 정확도 계획).
 *   서버(workers/generate-api/src/quote.js QUOTE_MIN_RATE · QUOTE_MAX_RATE)와 연출컷 결과 화면(segan/make.js)이 같은 값이어야 한다.
 *   화면은 예전 행도 같은 식으로 보이려고 늘 합계에서 센다 — 그래서 값을 두 곳에 적고, 이 시험이 어긋남을 막는다.
 */
const fs = require('fs');
const path = require('path');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const num = (src, re) => {
  const m = src.match(re);
  return m ? Number(m[1]) : NaN;
};

test('연출컷 화면 띠 비율 = 서버 quote.js 비율 (최저 −10 % · 최고 +50 %)', () => {
  const server = read('workers/generate-api/src/quote.js');
  const screen = read('segan/make.js');
  const sMin = num(server, /export const QUOTE_MIN_RATE = ([0-9.]+);/);
  const sMax = num(server, /export const QUOTE_MAX_RATE = ([0-9.]+);/);
  expect([sMin, sMax]).toEqual([0.9, 1.5]);
  expect(num(screen, /var QUOTE_MIN_RATE = ([0-9.]+);/)).toBe(sMin);
  expect(num(screen, /var QUOTE_MAX_RATE = ([0-9.]+);/)).toBe(sMax);
});

test('AI 예상 견적에 기존 철거 줄이 없다 (2026-12-03 대표님 「철거를 고려하지 않음」)', () => {
  const server = read('workers/generate-api/src/quote.js');
  expect(server).not.toMatch(/name: '기존 철거'/);
  expect(server).not.toMatch(/\* 0\.95|\* 1\.3/); // 예전에 따로 적던 띠 식
});
