/**
 * 예상 견적 범위 (2026-12-02 대표님 「상세 품목별로 보여주지 말고 최종 견적만 기준 견적에서 30 % ± 범위견적으로」).
 *
 * 고정하는 것:
 *   1) quoteBand: 합계(VAT 포함)의 0.9배(최소) ~ 1.5배(최대) — 2026-12-02 대표님 「최소는 -10% 최대는 +50%」. 합계가 없으면 null
 *   2) buildQuote: band 가 붙고, 예전 칸(items · subtotal · vat · total · range · grade)은 그대로
 *   3) sharedQuote · GET /api/share: 공유받은 사람에게는 품목 줄 없이 합계 · 범위만 (예전 행도 합계로 띠를 센다)
 */
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { QUOTE_MAX_RATE, QUOTE_MIN_RATE, buildQuote, quoteBand, sharedQuote } from '../src/quote.js';

test('quoteBand: 최소 = 합계 −10 %, 최대 = 합계 +50 % — 원 단위 반올림, 합계가 없으면 null', () => {
  assert.deepEqual([QUOTE_MIN_RATE, QUOTE_MAX_RATE], [0.9, 1.5]);
  assert.deepEqual(quoteBand(1738000), { min: 1564200, max: 2607000 });
  assert.deepEqual(quoteBand('2000000'), { min: 1800000, max: 3000000 });
  for (const v of [0, -1, null, undefined, 'x', NaN]) assert.equal(quoteBand(v), null);
});

test('buildQuote: band 가 붙고 예전 칸은 그대로', () => {
  const q = buildQuote('wardrobe', 3000);
  assert.deepEqual(Object.keys(q), ['items', 'subtotal', 'vat', 'total', 'range', 'band', 'grade']);
  assert.deepEqual(q.band, { min: Math.round(q.total * 0.9), max: Math.round(q.total * 1.5) });
  // 예전 범위(0.95 ~ 1.3)는 기록으로 남긴다 — 화면은 band 를 쓴다
  assert.deepEqual(q.range, { min: Math.round(q.total * 0.95), max: Math.round(q.total * 1.3) });
  assert.ok(q.items.length > 0 && q.total === q.subtotal + q.vat);
});

test('sharedQuote: 합계 · 범위만 — 품목 줄 · 소계는 싣지 않는다, 예전 행은 합계로 띠를 센다', () => {
  const full = buildQuote('sink', 3200);
  assert.deepEqual(sharedQuote(full), { total: full.total, band: full.band });
  // band 가 없던 예전 행
  assert.deepEqual(sharedQuote({ items: [{ name: '하부장 캐비닛', total: 1280000 }], total: 1738000 }), {
    total: 1738000,
    band: { min: 1564200, max: 2607000 },
  });
  // 예전 비율(±30 %)로 저장된 띠가 있어도 지금 비율로 다시 센다
  assert.deepEqual(sharedQuote({ total: 2000000, band: { min: 1400000, max: 2600000 } }), { total: 2000000, band: { min: 1800000, max: 3000000 } });
  for (const v of [null, undefined, {}, { total: 0 }, 'x']) assert.equal(sharedQuote(v), null);
});

// ─── GET /api/share ───

const SB = 'https://example.supabase.co';
const ENV = {
  SUPABASE_URL: SB,
  SUPABASE_ANON_KEY: 'anon',
  SUPABASE_SERVICE_ROLE_KEY: 'service',
  GENERATIONS_BUCKET: 'generations',
  SHARE_TOKEN_PEPPER: 'pepper',
  CORS_ORIGINS: 'https://dadamfurniture.com',
};
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

test('GET /api/share: 견적은 합계 · 범위만 나간다 — 품목 이름 · 줄 금액이 응답에 없다', async () => {
  const quote = buildQuote('sink', 3000);
  const row = {
    id: '22222222-2222-4222-8222-222222222222',
    user_id: '11111111-1111-4111-8111-111111111111',
    status: 'done',
    category: 'sink',
    title: null,
    options: { design_style: 'modern-minimal' },
    images: [],
    quote,
    created_at: '2026-12-01T00:00:00Z',
    share_expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    share_revoked_at: null,
  };
  globalThis.fetch = async (url) => {
    const u = new URL(String(url));
    if (u.pathname.startsWith('/rest/v1/generations')) {
      return new Response(JSON.stringify([row]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    throw new Error(`unexpected fetch ${u}`);
  };
  const res = await worker.fetch(new Request('https://api.test/api/share', { headers: { 'X-Share-Token': 'tok' } }), {
    ...ENV,
  });
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.deepEqual(JSON.parse(text).generation.quote, { total: quote.total, band: quote.band });
  assert.ok(!text.includes('하부장'), '품목 이름 없음');
  assert.ok(!text.includes('unit_price') && !text.includes('subtotal'), '줄 금액 · 소계 없음');
});
