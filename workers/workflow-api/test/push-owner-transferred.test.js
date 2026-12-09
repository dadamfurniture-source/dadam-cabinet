/**
 * 대표 넘겨받음 알림 owner_transferred (DB 0111, 2026-12-10 대표님 r9 「바로 넘어가되 받는 분에게 알림」).
 *
 * 고정하는 것:
 *   - 글: 넘긴 사람 · 팩토리 이름 없이, 열 곳은 내 팩토리 칸. account-api push-outbox.js 의 글과 같다 (__tests__/account-partner.test.js)
 *   - 보낼 때 판정: 받는 사람이 아직 그 팩토리의 대표일 때만 (그사이 다시 넘겼으면 보내지 않는다). 정지된 팩토리도 간다 · 해지된 팩토리는 아니다
 *   - 받을 기기: 그 사람의 그 팩토리 기기 (다른 팩토리 알림과 같은 길 — 푸시)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMessage, isValidMessage, NOTIFICATION_KINDS } from '../src/push/messages.js';
import { isEligible, targetsFor, OWNER_KINDS } from '../src/push/sender.js';

const U = '11111111-1111-4111-8111-111111111111';
const C1 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const C2 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const row = { kind: 'owner_transferred', user_id: U, company_id: C1 };
const member = (role, status) => [{ user_id: U, company_id: C1, role, company: { status } }];

test('종류 · 글 — 넘긴 사람 · 팩토리 이름 없음, 내 팩토리 칸 (account-api 의 같은 글은 루트 시험 account-partner 가 본다)', () => {
  assert.ok(NOTIFICATION_KINDS.includes('owner_transferred'));
  assert.ok(OWNER_KINDS.includes('owner_transferred'));
  const m = buildMessage('owner_transferred', { name: '홍길동', company: '좋은가구' });
  assert.deepEqual(m, {
    title: '팩토리 대표',
    body: '팩토리 대표를 넘겨받았습니다. 이제 구성원 · 등급 · 결제 관리를 맡습니다. 내 팩토리에서 확인해 주세요.',
    url: '/segan/me.html#partner',
  });
  assert.ok(isValidMessage(m));
});

test('보낼 때 판정 — 아직 그 팩토리의 대표일 때만 (이용 중 · 정지), 해지 · 실장 · 다른 팩토리는 아니다', () => {
  assert.equal(isEligible(row, member('owner', 'active')), true);
  assert.equal(isEligible(row, member('owner', 'suspended')), true);
  assert.equal(isEligible(row, member('owner', 'closed')), false);
  assert.equal(isEligible(row, member('manager', 'active')), false); // 그사이 다시 넘겼다
  assert.equal(isEligible({ ...row, company_id: C2 }, member('owner', 'active')), false);
});

test('받을 기기 — 그 사람의 그 팩토리 기기만', () => {
  const subs = [
    { id: 'a', user_id: U, company_id: C1 },
    { id: 'b', user_id: U, company_id: C2 },
    { id: 'c', user_id: U, company_id: null },
    { id: 'd', user_id: '22222222-2222-4222-8222-222222222222', company_id: C1 },
  ];
  assert.deepEqual(
    targetsFor(row, subs).map((s) => s.id),
    ['a']
  );
});
