/**
 * 현장 정보의 엘리베이터 — 실측에서 적은 값이 먼저 (src/site-info.js, DB 0090).
 * 2026-12-03 대표님 「현장 엘리베이터는 실측 단계에서 설정할 수 있도록」. 시험 데이터는 모두 가짜다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getSiteInfo, visitElevatorOf, withVisitElevator } from '../src/site-info.js';
import { createFake, ENV } from './helpers/distribution-fake.js';

/** 가짜 Supabase 로 부른다 (전역 fetch 를 잠시 바꾼다) */
async function withFake(fake, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = fake.fetch;
  try {
    return await fn(ENV);
  } finally {
    globalThis.fetch = original;
  }
}

const id = (n) => `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const D1 = id(1); // 프로젝트에 이어진 설계 · 현장 정보 줄 있음
const D2 = id(2); // 프로젝트 없음
const D3 = id(3); // 프로젝트에 이어졌지만 현장 정보 줄 없음
const P = id(10);
const Q = id(11);

function fakeOf(visits) {
  return createFake({
    tables: {
      designs: [
        { id: D1, project_id: P },
        { id: D2, project_id: null },
        { id: D3, project_id: Q },
      ],
      design_site_info: [
        { design_id: D1, address: '예시 주소', has_elevator: false },
        { design_id: D2, address: '예시', has_elevator: true },
      ],
      ...(visits ? { project_visits: visits } : {}),
    },
  });
}

test('순수 — 실측 값이 있으면 그것, 없으면 줄 그대로 · 줄이 없으면 엘리베이터만 든 줄', () => {
  const info = { design_id: D1, address: '예시', has_elevator: false };
  assert.deepEqual(withVisitElevator(info, D1, true), { ...info, has_elevator: true });
  assert.equal(withVisitElevator(info, D1, null), info);
  assert.deepEqual(withVisitElevator(null, D3, false), { design_id: D3, has_elevator: false });
  assert.equal(withVisitElevator(null, D3, null), null);
});

test('가장 최근 실측 가운데 적힌 값 — 취소한 실측 · 미확인은 건너뛴다, 0090 전 · 0079 전이면 설계 값 그대로', async () => {
  const visits = [
    {
      id: id(21),
      project_id: P,
      status: 'done',
      has_elevator: true,
      created_at: '2026-11-01T00:00:00Z',
    },
    {
      id: id(22),
      project_id: P,
      status: 'cancelled',
      has_elevator: false,
      created_at: '2026-11-05T00:00:00Z',
    },
    {
      id: id(23),
      project_id: P,
      status: 'scheduled',
      has_elevator: null,
      created_at: '2026-11-10T00:00:00Z',
    },
    {
      id: id(24),
      project_id: Q,
      status: 'done',
      has_elevator: false,
      created_at: '2026-11-02T00:00:00Z',
    },
  ];
  await withFake(fakeOf(visits), async (env) => {
    assert.equal(await visitElevatorOf(env, D1), true);
    assert.equal(
      (await getSiteInfo(env, D1)).has_elevator,
      true,
      '설계 값(없음)보다 실측 값(있음)'
    );
    assert.equal((await getSiteInfo(env, D1)).address, '예시 주소');
    assert.equal((await getSiteInfo(env, D2)).has_elevator, true, '프로젝트 없는 설계는 설계 값');
    assert.deepEqual(await getSiteInfo(env, D3), { design_id: D3, has_elevator: false });
  });
  // 0079 전 (표 없음) — 설계 값 그대로
  await withFake(fakeOf(null), async (env) =>
    assert.equal((await getSiteInfo(env, D1)).has_elevator, false)
  );
});
