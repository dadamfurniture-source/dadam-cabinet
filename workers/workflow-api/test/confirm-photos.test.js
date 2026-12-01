/**
 * 고객 확인서 「연출 사진」 (2026-12-02 대표님 「확인서에 연출사진 칸을 두고 넣어줘. 플래너에서 고른 사진만 넣어줘.」 — DB 0086)
 *   플래너가 고른 AI 연출 사진을 kind photo 로 보낸다 (planner-handoff) → 확인서를 발행할 때 그 판(contentHash)과 같이 온 사진만 고정
 *   (render_payload.photo_renders) → 인쇄 때 서명 주소로 「연출 사진」 칸. 없으면 칸째 없다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectPhotos } from '../src/work-order-data.js';
import { docPayloadOf, resolvePrintAssets } from '../src/documents.js';
import { renderCustomerConfirmation } from '../src/templates/customer-confirmation.js';

const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service' };
const json = (rows, status = 200) => ({ ok: true, status, headers: { get: () => 'application/json' }, json: async () => rows, text: async () => JSON.stringify(rows) });

async function withFetch(route, fn) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null });
    const res = route(u, init, calls);
    if (!res) throw new Error(`unexpected fetch ${init.method || 'GET'} ${u}`);
    return res;
  };
  try {
    return await fn(calls);
  } finally {
    globalThis.fetch = original;
  }
}

const PHOTO_ROWS = [
  { path: 'D1/1/photo-1-0.jpg', width: 1440, height: 1920, camera: { source: 'planner-lite', snapshot: 'H1' }, created_at: '2026-12-02T01:00:00Z' },
  { path: 'D1/1/photo-1-1.jpg', width: 1920, height: 1440, camera: { source: 'planner-lite', snapshot: 'H1' }, created_at: '2026-12-02T01:00:00Z' },
  { path: 'D1/1/photo-0-0.jpg', width: 1440, height: 1920, camera: { source: 'planner-lite', snapshot: 'H0' }, created_at: '2026-12-01T01:00:00Z' },
];

test('collectPhotos — 그 판과 같이 온 사진만, 보낸 차례대로 · 표가 없으면 빈 목록', async () => {
  await withFetch((u) => {
    if (/\/design_renders\?/.test(u)) {
      assert.match(u, /kind=eq\.photo/);
      assert.match(u, /design_id=eq\.D1/);
      return json(PHOTO_ROWS);
    }
    return null;
  }, async () => {
    const out = await collectPhotos(ENV, 'D1', { contentHash: 'H1' });
    assert.deepEqual(out.map((r) => [r.path, r.width]), [['D1/1/photo-1-0.jpg', 1440], ['D1/1/photo-1-1.jpg', 1920]]);
  });
  await withFetch((u) => (/\/design_renders\?/.test(u) ? json({ code: '42P01', message: 'relation "design_renders" does not exist' }, 404) : null), async () => {
    assert.deepEqual(await collectPhotos(ENV, 'D1', { contentHash: 'H1' }).catch(() => 'threw'), []);
  }).catch(() => {});
  assert.deepEqual(await collectPhotos(ENV, null), []);
});

test('확인서 발행 — 외관 입체도와 함께 연출 사진을 고정 (photo_renders), 사진이 없으면 칸 없음', async () => {
  const snapshot = { content_hash: 'H1', design_payload: { items: [{ uniqueId: 1, categoryId: 'sink', name: '싱크대' }] }, bom_payload: { materials: [] } };
  await withFetch((u) => {
    if (/\/design_renders\?/.test(u) && /kind=eq\.photo/.test(u)) return json(PHOTO_ROWS);
    if (/\/design_renders\?/.test(u)) return json([{ item_unique_id: 1, path: 'D1/1/iso.svg', width: 1400, height: 900, camera: { snapshot: 'H1' }, created_at: '2026-12-02T01:00:00Z' }]);
    return null;
  }, async () => {
    const out = await docPayloadOf(ENV, { docType: 'customer_confirmation', snapshot, designId: 'D1', prevRev: false });
    assert.deepEqual(Object.keys(out).sort(), ['iso_renders', 'photo_renders']);
    assert.deepEqual(out.photo_renders, [
      { path: 'D1/1/photo-1-0.jpg', width: 1440, height: 1920 },
      { path: 'D1/1/photo-1-1.jpg', width: 1920, height: 1440 },
    ]);
  });
  await withFetch((u) => (/\/design_renders\?/.test(u) ? json([]) : null), async () => {
    const out = await docPayloadOf(ENV, { docType: 'customer_confirmation', snapshot, designId: 'D1', prevRev: false });
    assert.equal('photo_renders' in out, false);
  });
});

test('확인서 인쇄 — 입체도 · 연출 사진 서명 주소, 「연출 사진」 칸에 두 칸씩 · AI 그림이라는 한 줄 · 주소가 없는 장은 건너뜀', async () => {
  const doc = {
    id: 'DOC1', doc_type: 'customer_confirmation', rev: 1, doc_no: 'CC-1', status: 'issued', created_at: '2026-12-02T01:00:00Z', customer_name_masked: '김*수',
    render_payload: { quote: { items: [] }, iso_renders: [{ item_index: 0, path: 'D1/1/iso.svg' }], photo_renders: [{ path: 'D1/1/photo-1-0.jpg' }, { path: 'D1/1/photo-1-1.jpg' }] },
  };
  const signed = await withFetch((u, init) => {
    if (/\/storage\/v1\/object\/sign\/renders/.test(u)) {
      const paths = JSON.parse(init.body).paths;
      return json(paths.map((p) => ({ path: p, signedURL: `/object/sign/renders/${p}?token=t` })));
    }
    return null;
  }, async (calls) => {
    const r = await resolvePrintAssets(ENV, doc);
    assert.deepEqual(calls[0].body.paths, ['D1/1/iso.svg', 'D1/1/photo-1-0.jpg', 'D1/1/photo-1-1.jpg']);
    return r;
  });
  const snapshot = { rev: 1, item_count: 1, design_payload: { items: [{ uniqueId: 1, categoryId: 'sink', name: '싱크대' }] }, bom_payload: { materials: [] } };
  const html = renderCustomerConfirmation(doc, snapshot, { toolbar: false, renderUrls: signed.renderUrls });
  assert.ok(html.includes('>연출 사진<'));
  assert.equal((html.match(/class="ph-box"/g) || []).length, 2);
  assert.match(html, /AI 로 만든 연출 사진입니다/);
  assert.ok(html.indexOf('외관 도면') < html.indexOf('>연출 사진<'), '외관 도면 다음');
  // 한 장만 서명됐으면 그 장만
  const one = renderCustomerConfirmation(doc, snapshot, { toolbar: false, renderUrls: new Map([['D1/1/photo-1-1.jpg', 'https://x/p.jpg']]) });
  assert.equal((one.match(/class="ph-box"/g) || []).length, 1);
  // 사진이 없는 확인서 — 칸째 없다
  const none = renderCustomerConfirmation({ ...doc, render_payload: { quote: { items: [] } } }, snapshot, { toolbar: false, renderUrls: new Map() });
  assert.equal(none.includes('>연출 사진<'), false);
});
