#!/usr/bin/env node
// ============================================================
// 팩토리에 넘긴 A/S 의 옛 방문 일정을 받은 팩토리 쪽으로 옮기기 (2026-12-11, 점검 결정 r5 뒤 q2).
//
//   r5(#2075)부터 팩토리에 넘긴 A/S 의 방문일은 받은 팩토리만 넣는다. 그 앞에 수주한 업체가 넣어 둔 방문 일정은
//   수주한 업체의 설계에 걸려 있다 — 일정은 설계의 업체 것이라(업무 달력 · 작업자 배정이 designs.company_id 로 거른다)
//   받은 팩토리 달력 · 작업자 배정에 뜨지 않는다. 그 일정 줄의 설계(design_schedules.design_id)를
//   받은 팩토리 쪽 프로젝트의 설계로 바꾼다. 고르는 차례는 서버가 새로 넣을 때와 같다
//   (workers/workflow-api/src/company-sites.js takenDesignOf — 가장 새 수주(취소 뺌)의 설계, 없으면 먼저 만든 설계).
//   일정 줄의 그 밖 칸(날짜 · 담당 글 · 상태)과 접수의 일정 연결(as_requests.visit_schedule_id)은 그대로다 —
//   같은 줄이라 A/S 지도에서 수주한 업체도 방문일을 그대로 본다.
//
// 옮기는 것 — 팩토리에 넘긴 접수(handler_company_id 가 있다)의 방문 일정 가운데, 일정의 설계가 받은 팩토리 것이 아닌 줄:
//   - 열린 접수(requested · received)이고 받은 팩토리 쪽 프로젝트에 설계가 있으면 옮긴다
//   - 끝났거나 거둔 접수는 그대로 둔다 (지난 방문 — 수주한 업체 달력의 기록으로 남는다)
//   - 수주한 업체가 그 방문에 작업자를 배정해 둔 줄(살아 있는 작업 — work_jobs.schedule_id)은 옮기지 않는다:
//     작업 · 작업자는 수주한 업체 것이라, 옮기면 받은 팩토리는 새 작업을 만들 수 없다 (일정 하나에 살아 있는 작업 하나, DB 0064)
//   - 받은 팩토리 쪽 프로젝트에 설계가 없으면 옮기지 못한다 (서버의 409 no_design 과 같다)
//
// 쓰는 법 (저장소 루트에서, 또는 경로째로):
//   node scripts/as-visit-handover.mjs          세기만 — 읽기 전용, 갈래마다 건수만 찍는다
//   node scripts/as-visit-handover.mjs --go     한 트랜잭션 안에서 잠그고 다시 센 뒤 옮긴다 → 끝에 다시 센다
//
// 지키는 것:
//   - 개인 정보 · id 는 찍지 않는다. 건수만.
//   - --go 는 BEGIN 뒤 접수 · 일정 줄을 잠그고(FOR UPDATE) 다시 센 것으로 옮긴다. UPDATE 는 문장 안에서 일정의 설계가
//     센 때 그대로인지 한 번 더 본다. 하나라도 실패하면 ROLLBACK — 아무것도 바뀌지 않는다.
// 접속값: SUPABASE_URL · SUPABASE_DB_PASSWORD (scripts/db-connect.mjs 와 같다 — 서울 풀러). 환경 변수가 먼저,
//         없으면 mcp-server/.env. 비밀값은 어디에도 찍지 않는다. 드라이버 pg 는 db-connect.mjs 가 싣는다.
// ============================================================

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { connect } from './db-connect.mjs';

/** 열린 접수 — 서버가 방문일을 받는 상태 (company-sites.js setAsVisit) */
export const OPEN_STATES = Object.freeze(['requested', 'received']);

/**
 * 옮길 후보 — 팩토리에 넘긴 접수의 방문 일정 가운데 일정의 설계가 받은 팩토리 것이 아닌 줄.
 * to_design 은 takenDesignOf 와 같은 차례 (가장 새 수주(취소 뺌)의 설계 → 없으면 먼저 만든 설계).
 */
export const CANDIDATES_SQL = `SELECT a.id::text AS as_id, a.state,
       s.id::text AS schedule_id, s.design_id::text AS from_design,
       EXISTS (SELECT 1 FROM public.work_jobs j WHERE j.schedule_id = s.id AND j.status <> 'cancelled') AS has_job,
       COALESCE(
         (SELECT o.design_id FROM public.orders o
            JOIN public.designs od ON od.id = o.design_id
                                  AND od.project_id = a.handler_project_id AND od.company_id = a.handler_company_id
           WHERE o.project_id = a.handler_project_id AND o.company_id = a.handler_company_id AND o.status <> 'cancelled'
           ORDER BY o.created_at DESC LIMIT 1),
         (SELECT fd.id FROM public.designs fd
           WHERE fd.project_id = a.handler_project_id AND fd.company_id = a.handler_company_id
           ORDER BY fd.created_at ASC LIMIT 1)
       )::text AS to_design
  FROM public.as_requests a
  JOIN public.design_schedules s ON s.id = a.visit_schedule_id
  JOIN public.designs d ON d.id = s.design_id
 WHERE a.handler_company_id IS NOT NULL
   AND d.company_id IS DISTINCT FROM a.handler_company_id`;

/** 옮기기 — 일정의 설계가 센 때 그대로일 때만 */
export const MOVE_SQL = `UPDATE public.design_schedules SET design_id = $2::uuid, updated_at = now()
 WHERE id = $1::uuid AND design_id = $3::uuid`;

// ── 순수 부분 (시험한다) ─────────────────────────────

/** 후보 한 줄의 갈래 — move · closed(끝났거나 거둔 접수) · has_job(수주한 업체의 작업자 배정) · no_design */
export function classify(row) {
  if (!OPEN_STATES.includes(row.state)) return 'closed';
  if (row.has_job) return 'has_job';
  if (!row.to_design) return 'no_design';
  return 'move';
}

/** 후보 줄들 → { move: [줄], counts: { move, closed, has_job, no_design } } */
export function planMoves(rows) {
  const counts = { move: 0, closed: 0, has_job: 0, no_design: 0 };
  const move = [];
  for (const r of rows || []) {
    const k = classify(r);
    counts[k] += 1;
    if (k === 'move') move.push(r);
  }
  return { move, counts };
}

/** 센 결과 → 찍을 줄들 (건수만) */
export function reportLines(counts) {
  return [
    `  옮길 것 — 열린 접수 · 받은 팩토리 쪽 설계 있음: ${counts.move}건`,
    `  그대로 둠 — 끝났거나 거둔 접수(지난 방문): ${counts.closed}건`,
    `  못 옮김 — 수주한 업체가 그 방문에 작업자를 배정해 둠: ${counts.has_job}건`,
    `  못 옮김 — 받은 팩토리 쪽 프로젝트에 설계가 없음: ${counts.no_design}건`,
  ];
}

// ── DB ─────────────────────────────

/** 지금 남은 것을 센다 — lock 이면 접수 · 일정 줄을 잠근다 (트랜잭션 안에서만) */
export async function countAll(client, { lock = false } = {}) {
  const r = await client.query(lock ? `${CANDIDATES_SQL}\n   FOR UPDATE OF a, s` : CANDIDATES_SQL);
  return planMoves(r.rows);
}

/** 한 트랜잭션 — 잠그고 다시 센 것으로 옮긴다. { before, moved } */
export async function moveAll(client) {
  await client.query('BEGIN');
  try {
    const before = await countAll(client, { lock: true });
    let moved = 0;
    for (const row of before.move) {
      const r = await client.query(MOVE_SQL, [row.schedule_id, row.to_design, row.from_design]);
      moved += r.rowCount || 0;
    }
    await client.query('COMMIT');
    return { before, moved };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  }
}

/**
 * @param {string[]} argv
 * @param {{client: object, log?: Function}} deps
 */
export async function run(argv, deps) {
  const log = deps.log || console.log;
  const go = argv.includes('--go');
  const { client } = deps;
  log(go ? '팩토리에 넘긴 A/S 의 옛 방문 일정 — 다시 센 뒤 옮긴다' : '팩토리에 넘긴 A/S 의 옛 방문 일정 세기 (읽기만 — 아무것도 바꾸지 않는다)');
  const first = await countAll(client);
  for (const l of reportLines(first.counts)) log(l);
  if (!go) {
    log('바꾼 것 없음. 옮기려면 끝에 --go');
    return { first };
  }

  const { before, moved } = await moveAll(client);
  log('잠근 뒤 다시 셈:');
  for (const l of reportLines(before.counts)) log(l);
  log(`옮김: 방문 일정 ${moved}건 (받은 팩토리 쪽 설계로)`);

  const after = await countAll(client);
  log('옮긴 뒤 다시 셈:');
  for (const l of reportLines(after.counts)) log(l);
  return { first, before, moved, after };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  (async () => {
    const client = await connect();
    try {
      await run(process.argv.slice(2), { client });
    } finally {
      await client.end();
    }
  })().catch((e) => {
    console.error(`멈춤: ${e.message}`);
    // process.exit 는 열린 요청이 남은 윈도에서 libuv 단언 실패를 낸다 — 코드만 적고 스스로 끝나게 둔다
    process.exitCode = 1;
  });
}
