/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect, beforeEach, afterEach, __dirname, document, window, global, jest, setTimeout */
/**
 * PC 상세설계 — 고객확인서 발행 뒤 안내 (js/detaildesign/workflow-client.js issue)
 * 2026-12-07 대표님 「같은 주소를 언제든 다시 복사 · 확인서를 새로 내도 이 주소를 안내」.
 *
 * 발행 응답의 customer_link { status, url, reason? } (워커 customer-link.js customerLinkForIssue) 에 따라 가른다:
 *   created · live  그 주소(고객 링크)를 복사하고 「이 주소 하나만 · 다시 내도 같은 주소」
 *   legacy          주소 없이 「고객이 이미 가진 고객 링크에서 새 확인서가 보입니다」
 *   pending · 없음  예전처럼 그 판의 확인서 주소(share_url)
 * 주소(토큰)는 콘솔에 찍지 않는다. 시험 데이터는 모두 가짜다.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const WF_SRC = fs.readFileSync(path.join(ROOT, 'js/detaildesign/workflow-client.js'), 'utf8');

const API = 'https://api.test';
const LINK = 'https://dadamfurniture.com/segan/customer.html#t=' + 'b'.repeat(43);
const SHARE = 'https://dadamfurniture.com/confirm.html#t=' + 'a'.repeat(43);
const ONE = '고객에게는 이 주소 하나만 보내면 됩니다 — 확인서를 다시 내도 주소는 같습니다.';

const flush = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => {
  for (let i = 0; i < 12; i++) await flush();
};

/** 가짜 워커 — 확인서 발행 응답에 extra 를 얹는다 */
function fakeWorker(extra = {}) {
  const calls = [];
  const ok = (data) => ({ ok: true, status: 200, json: async () => ({ success: true, data }), text: async () => '' });
  const fetchFn = jest.fn(async (url, init = {}) => {
    const u = String(url).replace(API, '');
    const method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method, u, body });
    if (method === 'POST' && /\/designs\/D1\/snapshots$/.test(u))
      return ok({ snapshot_id: 'S1', rev: 2, reused: false, item_count: 1, panel_count: 10 });
    if (method === 'GET' && /\/designs\/D1\/documents$/.test(u)) return ok({ items: [] });
    if (method === 'GET' && /\/schedules$/.test(u)) return ok({ items: [] });
    if (method === 'GET' && /\/site-info$/.test(u)) return ok(null);
    if (method === 'POST' && /\/snapshots\/S1\/documents$/.test(u))
      return ok({
        document_id: 'CC1',
        doc_no: 'DD-CC-r1',
        doc_type: body.doc_type,
        rev: 1,
        superseded_count: 0,
        superseded_closed_count: 0,
        share_token: 'a'.repeat(43),
        share_url: SHARE,
        ...extra,
      });
    return { ok: false, status: 404, json: async () => ({ success: false, message: 'nope' }) };
  });
  return { fetchFn, calls };
}

/** 화면을 올리고 동결 → 「2. 고객확인서 발행」까지 누른다 → { status, writeText, prompts, logged } */
async function issueWith(extra, { clipboard = true } = {}) {
  const worker = fakeWorker(extra);
  document.body.innerHTML = '<div id="workflowPanel"></div><div id="step4-content"><div id="workOrderPanel"></div></div>';
  window.history.replaceState({}, '', '/detaildesign.html?id=D1');
  window.DADAM_CONFIG = { workflowApi: { url: API } };
  global.SupabaseUtils = { client: { auth: { getSession: async () => ({ data: { session: { access_token: 'T' } } }) } } };
  global.fetch = worker.fetchFn;
  window._reportData = {
    design: { items: [{ uniqueId: 1, modules: [] }] },
    materials: { materials: [{ part: '측판', w: 1, h: 1, qty: 1, material: 'PB' }] },
    hardware: { hardware: [] },
  };
  window.NestingEngine = undefined;
  const writeText = jest.fn(async () => {
    if (!clipboard) throw new Error('denied');
  });
  Object.defineProperty(window.navigator, 'clipboard', { value: { writeText }, configurable: true });
  const prompts = [];
  window.prompt = jest.fn((msg, value) => {
    prompts.push([msg, value]);
    return /성함/.test(msg) ? '김고객' : '';
  });
  const logs = ['log', 'info', 'warn', 'error', 'debug'].map((k) => jest.spyOn(console, k).mockImplementation(() => {}));
  (0, eval)(WF_SRC);
  await settle();
  document.getElementById('wfSnapshot').click();
  await settle();
  document.getElementById('wfIssueCC').click();
  await settle();
  const posted = worker.calls.filter((c) => c.method === 'POST' && /\/snapshots\/S1\/documents$/.test(c.u));
  return {
    status: document.getElementById('wfStatus').textContent,
    writeText,
    prompts,
    posted,
    logged: JSON.stringify(logs.map((s) => s.mock.calls)),
  };
}

beforeEach(() => {
  jest.restoreAllMocks();
});

afterEach(() => {
  jest.restoreAllMocks();
  document.body.innerHTML = '';
  delete window.DadamWorkflow;
});

describe('고객확인서 발행 뒤 안내 — customer_link', () => {
  test('live — 고객 링크를 복사하고 「이 주소 하나만 · 다시 내도 같은 주소」, 확인서 주소(share_url)는 쓰지 않는다 · 접근 번호 묻기는 그대로', async () => {
    const r = await issueWith({ customer_link: { status: 'live', url: LINK } });
    expect(r.posted).toHaveLength(1);
    expect(r.posted[0].body).toEqual({ doc_type: 'customer_confirmation', customer_name: '김고객' });
    expect(r.writeText.mock.calls).toEqual([[LINK]]);
    expect(r.status).toBe('DD-CC-r1 발행 완료 · 고객 링크를 클립보드에 복사했습니다. ' + ONE);
    // 성함 · 접근 번호 두 번만 묻는다 (주소를 보여 주는 창은 복사에 실패했을 때만)
    expect(r.prompts.map((p) => p[0])).toEqual([
      '고객 성함을 입력해 주세요 (문서에는 마스킹되어 표시됩니다)',
      '접근 번호를 설정하시겠습니까? (고객 연락처 뒤 4자리 권장, 비우면 생략)',
    ]);
    expect(r.logged).not.toContain('#t=');
  });

  test('created — 지금 만든 고객 링크: 「새로 만들어」 복사 · 다시 낸 확인서면 「옛 확인서 주소 n건 닫힘」(고객 링크는 그대로)', async () => {
    const r = await issueWith({
      customer_link: { status: 'created', url: LINK },
      superseded_count: 1,
      superseded_closed_count: 1,
    });
    expect(r.writeText.mock.calls).toEqual([[LINK]]);
    expect(r.status).toBe(
      'DD-CC-r1 발행 완료 · 이전 1건 대체 (옛 확인서 주소 1건 닫힘) · 고객 링크를 새로 만들어 클립보드에 복사했습니다. ' + ONE
    );
    expect(r.logged).not.toContain('#t=');
  });

  test('live · 복사 실패 — 고객 링크를 창에 보여 주고, 「고객 링크」 칸에서 언제든 다시 복사할 수 있다고 알린다 (「다시 볼 수 없습니다」 아님)', async () => {
    const r = await issueWith({ customer_link: { status: 'live', url: LINK } }, { clipboard: false });
    const shown = r.prompts[r.prompts.length - 1];
    expect(shown).toEqual(['아래 고객 링크를 복사해 고객에게 전달하세요. ' + ONE, LINK]);
    expect(r.prompts.map((p) => p[0]).join('\n')).not.toContain('다시 볼 수 없습니다');
    expect(r.status).toBe(
      'DD-CC-r1 발행 완료 · 고객 링크 주소는 SEGAN 앱 프로젝트의 「고객 링크」 칸에서 언제든 다시 복사할 수 있습니다.'
    );
    expect(r.logged).not.toContain('#t=');
  });

  test('legacy — 주소 없이 「고객이 이미 가진 고객 링크에서 새 확인서가 보입니다 · 다시 복사는 고객 링크 칸에서」, 아무것도 복사하지 않는다', async () => {
    const r = await issueWith({ customer_link: { status: 'legacy', url: null } });
    expect(r.writeText).not.toHaveBeenCalled();
    expect(r.prompts).toHaveLength(2);
    expect(r.status).toBe(
      'DD-CC-r1 발행 완료 · 고객이 이미 가진 고객 링크에서 새 확인서가 보입니다. 주소를 다시 복사하려면 SEGAN 앱 프로젝트의 「고객 링크」 칸에서 해 주세요.'
    );
    expect(r.status).not.toContain('#t=');
  });

  test('pending · 칸 없음 · 주소 꼴이 아님 — 예전처럼 그 판의 확인서 주소(share_url)를 복사한다', async () => {
    for (const extra of [
      { customer_link: { status: 'pending', url: null, reason: 'no_secret' } },
      { customer_link: { status: 'pending', url: null, reason: 'no_project' } },
      {},
      { customer_link: { status: 'live', url: 'javascript:alert(1)' } },
      { customer_link: { status: 'live', url: null } },
    ]) {
      const r = await issueWith(extra);
      expect([extra, r.writeText.mock.calls]).toEqual([extra, [[SHARE]]]);
      expect(r.status).toBe('DD-CC-r1 발행 완료 · 공유 링크를 클립보드에 복사했습니다.');
      delete window.DadamWorkflow;
    }
    // 복사 실패 · 다시 낸 확인서 — 글도 예전 그대로
    const r = await issueWith(
      { customer_link: { status: 'pending', url: null, reason: 'db_pending' }, superseded_count: 1, superseded_closed_count: 1 },
      { clipboard: false }
    );
    expect(r.prompts[r.prompts.length - 1]).toEqual(['아래 공유 링크를 복사해 고객에게 전달하세요 (다시 볼 수 없습니다)', SHARE]);
    expect(r.status).toBe('DD-CC-r1 발행 완료 · 이전 1건 대체 (옛 링크 1건 닫힘)');
  });
});
