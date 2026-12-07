/**
 * 고객 확인서 「연출 사진」 (2026-12-02 대표님 「확인서에 연출사진 칸을 두고 넣어줘. 플래너에서 고른 사진만 넣어줘.」 — DB 0086)
 *   플래너가 고른 AI 연출 사진을 kind photo 로 보낸다 (planner-handoff — 한 번 보낸 그림 묶음에 camera.batch) → 확인서를 발행할 때
 *   그 판(contentHash)의 가장 최근 보내기 묶음의 사진만 고정 (render_payload.photo_renders) → 인쇄 때 서명 주소로 「연출 사진」 칸. 없으면 칸째 없다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectPhotos } from '../src/work-order-data.js';
import { docPayloadOf, resolvePrintAssets } from '../src/documents.js';
import { renderCustomerConfirmation, partsRowsOf } from '../src/templates/customer-confirmation.js';
import * as ef from './fixtures/elevation.js';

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

/** 최근 것부터 (created_at desc) — 묶음 2 (이 판 H1 의 마지막 보내기) · 묶음 1 (그 전 보내기 — 같은 판) · 다른 판 H0 */
const ROWS = [
  { kind: 'iso', path: 'D1/1/iso-2-0.svg', camera: { snapshot: 'H1', batch: 2 }, created_at: '2026-12-02T02:00:00Z' },
  { kind: 'photo', path: 'D1/1/photo-2-10.jpg', width: 1920, height: 1440, camera: { snapshot: 'H1', batch: 2 }, created_at: '2026-12-02T02:00:01Z' },
  { kind: 'photo', path: 'D1/1/photo-2-2.jpg', width: 1440, height: 1920, camera: { snapshot: 'H1', batch: 2 }, created_at: '2026-12-02T02:00:01Z' },
  { kind: 'photo', path: 'D1/1/photo-1-0.jpg', width: 1440, height: 1920, camera: { snapshot: 'H1', batch: 1 }, created_at: '2026-12-02T01:00:00Z' },
  { kind: 'photo', path: 'D1/1/photo-0-0.jpg', width: 1440, height: 1920, camera: { snapshot: 'H0', batch: 0 }, created_at: '2026-12-01T01:00:00Z' },
];

test('collectPhotos — 그 판의 가장 최근 보내기 묶음의 사진만, 보낸 차례대로 (다시 보내도 겹치지 않는다) · 마지막 보내기에 사진이 없으면 없음', async () => {
  await withFetch((u) => {
    if (/\/design_renders\?/.test(u)) {
      assert.match(u, /design_id=eq\.D1/);
      assert.doesNotMatch(u, /kind=eq\./, '묶음을 가리려고 종류 없이 읽는다');
      return json(ROWS);
    }
    return null;
  }, async () => {
    assert.deepEqual((await collectPhotos(ENV, 'D1', { contentHash: 'H1' })).map((r) => [r.path, r.width]), [['D1/1/photo-2-2.jpg', 1440], ['D1/1/photo-2-10.jpg', 1920]]);
    assert.deepEqual((await collectPhotos(ENV, 'D1', { contentHash: 'H0' })).map((r) => r.path), ['D1/1/photo-0-0.jpg'], '다른 판 — 그 판의 사진');
  });
  // 사진을 다 빼고 다시 보냈다 — 가장 최근 묶음(3)에 사진이 없다
  const again = [{ kind: 'iso', path: 'D1/1/iso-3-0.svg', camera: { snapshot: 'H1', batch: 3 }, created_at: '2026-12-02T03:00:00Z' }, ...ROWS];
  await withFetch((u) => (/\/design_renders\?/.test(u) ? json(again) : null), async () => {
    assert.deepEqual(await collectPhotos(ENV, 'D1', { contentHash: 'H1' }), []);
  });
  assert.deepEqual(await collectPhotos(ENV, null), []);
});

test('확인서 발행 — 외관 입체도와 함께 연출 사진을 고정 (photo_renders), 사진이 없으면 칸 없음', async () => {
  const snapshot = { content_hash: 'H1', design_payload: { items: [{ uniqueId: 1, categoryId: 'sink', name: '싱크대' }] }, bom_payload: { materials: [] } };
  await withFetch((u) => {
    if (/\/design_renders\?/.test(u) && !/kind=eq\./.test(u)) return json(ROWS);
    if (/\/design_renders\?/.test(u) && /kind=eq\.layout/.test(u)) return json([{ item_unique_id: 1, path: 'D1/1/layout.svg', width: 1200, height: 800, camera: { snapshot: 'H1' }, created_at: '2026-12-02T01:00:00Z' }]);
    if (/\/design_renders\?/.test(u)) return json([{ item_unique_id: 1, path: 'D1/1/iso.svg', width: 1400, height: 900, camera: { snapshot: 'H1' }, created_at: '2026-12-02T01:00:00Z' }]);
    return null;
  }, async () => {
    const out = await docPayloadOf(ENV, { docType: 'customer_confirmation', snapshot, designId: 'D1', prevRev: false });
    assert.deepEqual(Object.keys(out).sort(), ['iso_renders', 'photo_renders'], '배치 평면(탑뷰)은 싣지 않는다 (2026-12-07 「탑뷰는 필요 없음」)');
    // 2026-12-07 대표님 「플래너에서 고른 연출컷 1장 고른 것만」 — 보낸 차례로 첫 장만
    assert.deepEqual(out.photo_renders, [{ path: 'D1/1/photo-2-2.jpg', width: 1440, height: 1920 }]);
  });
  await withFetch((u) => (/\/design_renders\?/.test(u) ? json([]) : null), async () => {
    const out = await docPayloadOf(ENV, { docType: 'customer_confirmation', snapshot, designId: 'D1', prevRev: false });
    assert.equal('photo_renders' in out, false);
  });
});

test('확인서 인쇄 — 입체도 · 연출 사진 서명 주소, 「연출 사진」 칸에 두 칸씩 · AI 그림이라는 한 줄 · 주소가 없는 장은 건너뜀', async () => {
  const doc = {
    id: 'DOC1', doc_type: 'customer_confirmation', rev: 1, doc_no: 'CC-1', status: 'issued', created_at: '2026-12-02T01:00:00Z', customer_name_masked: '김*수',
    render_payload: { quote: { items: [] }, iso_renders: [{ item_index: 0, path: 'D1/1/iso.svg' }], photo_renders: [{ path: 'D1/1/photo-2-2.jpg' }, { path: 'D1/1/photo-2-10.jpg' }] },
  };
  const signed = await withFetch((u, init) => {
    if (/\/storage\/v1\/object\/sign\/renders/.test(u)) {
      const paths = JSON.parse(init.body).paths;
      return json(paths.map((p) => ({ path: p, signedURL: `/object/sign/renders/${p}?token=t` })));
    }
    return null;
  }, async (calls) => {
    const r = await resolvePrintAssets(ENV, doc);
    assert.deepEqual(calls[0].body.paths, ['D1/1/iso.svg', 'D1/1/photo-2-2.jpg', 'D1/1/photo-2-10.jpg']);
    return r;
  });
  const snapshot = { rev: 1, item_count: 1, design_payload: { items: [{ uniqueId: 1, categoryId: 'sink', name: '싱크대' }] }, bom_payload: { materials: [] } };
  const html = renderCustomerConfirmation(doc, snapshot, { toolbar: false, renderUrls: signed.renderUrls });
  assert.ok(html.includes('>연출 사진<'));
  assert.equal((html.match(/class="ph-box"/g) || []).length, 2);
  assert.match(html, /AI 로 만든 연출 사진입니다/);
  assert.ok(html.indexOf('외관 도면') < html.indexOf('>연출 사진<'), '외관 도면 다음');
  // 한 장만 서명됐으면 그 장만
  const one = renderCustomerConfirmation(doc, snapshot, { toolbar: false, renderUrls: new Map([['D1/1/photo-2-10.jpg', 'https://x/p.jpg']]) });
  assert.equal((one.match(/class="ph-box"/g) || []).length, 1);
  // 사진이 없는 확인서 — 칸째 없다
  const none = renderCustomerConfirmation({ ...doc, render_payload: { quote: { items: [] } } }, snapshot, { toolbar: false, renderUrls: new Map() });
  assert.equal(none.includes('>연출 사진<'), false);
});

test('확인서 외관 도면 (2026-12-07) — 탑뷰 · 정면도 없이 작업지시서와 같은 플래너 입체도만, 입체도가 없는 품목만 서버 그림 · 연출 사진 한 장은 한 칸 너비', () => {
  const doc = {
    id: 'DOC1', doc_type: 'customer_confirmation', rev: 1, doc_no: 'CC-1', status: 'issued', created_at: '2026-12-07T01:00:00Z',
    render_payload: {
      quote: { items: [] },
      iso_renders: [{ item_index: 0, path: 'D1/1/iso-0.svg' }, { item_index: 1, path: 'D1/1/iso-1.svg' }],
      layout_renders: [{ path: 'D1/1/layout.svg' }], // 오늘 낮에 낸 확인서에는 있을 수 있다 — 그려도 싣지 않는다
      photo_renders: [{ path: 'D1/1/photo.jpg' }],
    },
  };
  const item = { ...ef.sink3000(), labelName: '싱크대' };
  const corner = { ...ef.lShape(), labelName: 'ㄱ자' };
  const snapshot = { rev: 1, item_count: 2, design_payload: { items: [item, corner] }, bom_payload: { materials: [] } };
  const urls = new Map([['D1/1/iso-0.svg', 'https://x/iso.svg'], ['D1/1/iso-1.svg', 'https://x/iso-corner.svg'], ['D1/1/layout.svg', 'https://x/layout.svg'], ['D1/1/photo.jpg', 'https://x/p.jpg']]);
  const html = renderCustomerConfirmation(doc, snapshot, { toolbar: false, renderUrls: urls });
  const at = (s) => html.indexOf(s);
  assert.ok(!html.includes('배치 평면') && !html.includes('https://x/layout.svg'), '탑뷰는 싣지 않는다');
  assert.ok(at('싱크대 · 입체도 (작업지시서와 같은 그림 · mm)') > at('외관 도면'), '플래너 입체도');
  assert.ok(!html.includes('· 정면도 (mm)') && !/<svg[^>]*class="elev/.test(html) && html.includes('https://x/iso.svg'), '정면도는 빼자 (12-07)');
  assert.ok(html.includes('https://x/iso-corner.svg') && !html.includes('ㄱ자 · 정면도'), '코너 품목은 플래너 입체도만');
  assert.equal((html.match(/ㄱ자 · 입체도/g) || []).length, 1);
  assert.match(html, /grid-template-columns:repeat\(1,1fr\)/, '연출 사진 한 장은 한 칸');
  // 입체도가 없는 품목만 서버 그림 (예전과 같다)
  const bare = renderCustomerConfirmation(doc, snapshot, { toolbar: false, renderUrls: new Map() });
  assert.ok(bare.includes('싱크대 · 정면도 (mm)') && !bare.includes('싱크대 · 입체도'));
});

test('확인서 설비 · 철물 (2026-12-07 「싱크볼 경첩 등 부자재 품목도 같이」) — 고른 설비 상품 + 철물 수량을 같은 것끼리 더해 금액 없이, 없으면 칸 없음', () => {
  const doc = { id: 'DOC1', doc_type: 'customer_confirmation', rev: 1, doc_no: 'CC-1', status: 'issued', created_at: '2026-12-07T01:00:00Z', render_payload: { quote: { items: [] } } };
  const item = { ...ef.sink3000(), labelName: '싱크대', specs: { fixtureParts: [{ slot: 'sink', name: '백조 사각볼 SQ850', vendor: '백조씽크' }, { slot: 'faucet', name: '원홀 수전', option: '크롬' }, { slot: 'bogus', name: 'x' }] } };
  const snapshot = {
    rev: 1, item_count: 1, design_payload: { items: [item] }, bom_payload: { materials: [] },
    hardware_payload: { hardware: [
      { category: '경첩', item: '댐핑 경첩', spec: '110°', unit: 'ea', qty: 4, price: 3000 },
      { category: '경첩', item: '댐핑 경첩', spec: '110°', unit: 'ea', qty: 6, price: 3000 },
      { category: '레일', item: '문주 댐핑 언더레일', spec: '450', unit: 'set', qty: 3 },
      { category: '손잡이', item: '목찬넬', spec: '-', unit: 'ea', qty: 5 },
      { category: '손잡이', item: '목찬넬', spec: '', unit: 'ea', qty: 4 },
    ] },
  };
  const { fixtures, hardware } = partsRowsOf(snapshot);
  assert.deepEqual(fixtures.map((r) => [r.kind, r.text]), [['싱크볼', '백조 사각볼 SQ850'], ['수전', '원홀 수전 (크롬)']]);
  assert.deepEqual(hardware.map((r) => [r.kind, r.text]), [['경첩', '댐핑 경첩 110°'], ['레일', '문주 댐핑 언더레일 450'], ['손잡이', '목찬넬']]);
  assert.match(hardware[0].qty, /^10/);
  // 규격이 줄표뿐이면 없는 것 — 「목찬넬 -」로 나오지 않고, 빈 규격 줄과 한 줄로 더한다 (2026-12-07 점검)
  assert.match(hardware[2].qty, /^9/);
  const html = renderCustomerConfirmation(doc, snapshot, { toolbar: false, renderUrls: new Map() });
  assert.ok(html.indexOf('설비 · 철물') > html.indexOf('외관 도면'), '외관 도면 다음');
  assert.ok(html.includes('백조 사각볼 SQ850') && html.includes('댐핑 경첩 110°'));
  const part = html.slice(html.indexOf('설비 · 철물'), html.indexOf('</table>', html.indexOf('설비 · 철물')));
  assert.ok(!part.includes('3,000') && !/\d원/.test(part) && !html.includes('백조씽크'), '금액 · 공급 회사는 싣지 않는다');
  const none = renderCustomerConfirmation(doc, { ...snapshot, design_payload: { items: [ef.sink3000()] }, hardware_payload: null }, { toolbar: false, renderUrls: new Map() });
  assert.equal(none.includes('설비 · 철물'), false);
});
