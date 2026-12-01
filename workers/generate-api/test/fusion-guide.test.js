/**
 * 퓨전 — 다시 그리게 된 까닭과 고객이 할 일 (src/fusion-guide.js, 2026-12-02 대표님).
 *
 * 대표님: 「다시 그려야 하는 상황이 발생하면 비서를 통해서 사진을 멀리서 똑바로 찍으라 던지 원인을 얘기 해주고
 * 사용자가 조치 할 수 있게 알려줘.」
 *
 * 지키는 것:
 *   1) 검수 코드마다 까닭이 하나로 정해진다 — 가림 → 창 · 문 → 각도 → 가구 모양 차례로, 더 많이 나온 것이 이긴다
 *   2) 사진을 다시 찍는 것이 답일 때만 원본 지문의 사진 쪽 문제(가장자리에 잘림 · 비스듬히 찍음)를 할 일에 더한다
 *   3) 까닭 · 할 일은 모두 한글이고, 고객에게 보일 한 줄(message) = 까닭 + 첫 할 일
 *   4) 구조 검수 코드에 까닭이 빠진 것이 없다
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FUSION_ACTIONS, FUSION_CAUSES, causeOfCodes, fusionGuidance, photoHints, redrawLabel } from '../src/fusion-guide.js';
import { STRUCTURE_FAIL_CODES } from '../src/fusion-structure.js';
import { FUSION_RULE_CODES } from '../src/fusion-prompts.js';

const HANGUL = /[가-힣]/;
const ASCII_WORD = /[A-Za-z]{3,}/;

test('검수 코드 → 까닭: 빠진 코드가 없고, 많이 나온 것이 이기며 같으면 가림 → 창 · 문 → 각도 → 가구 모양', () => {
  for (const code of [...STRUCTURE_FAIL_CODES, ...FUSION_RULE_CODES]) {
    assert.ok(causeOfCodes([code]), `${code} 에 까닭이 없다`);
  }
  assert.equal(causeOfCodes(['moved', 'resized', 'frame_shift']), 'openings');
  assert.equal(causeOfCodes(['frame_shift', 'wall_moved', 'moved']), 'angle');
  assert.equal(causeOfCodes(['moved', 'covered']), 'covered');
  assert.equal(causeOfCodes(['handles']), 'rules');
  assert.equal(causeOfCodes(['unknown']), null);
  assert.equal(causeOfCodes(null), null);
});

test('다시 그리는 동안의 진행 글 — 왜 다시 그리는지 한 줄', () => {
  assert.equal(redrawLabel(['covered']), '창문을 가리지 않게 다시 그리는 중');
  assert.equal(redrawLabel(['moved']), '창문 · 문 자리를 맞춰 다시 그리는 중');
  assert.equal(redrawLabel(['frame_shift']), '방 각도를 맞춰 다시 그리는 중');
  assert.equal(redrawLabel(['doors_open']), '가구 모양을 고쳐 다시 그리는 중');
  assert.equal(redrawLabel([]), '방 구조에 맞춰 다시 그리는 중');
});

test('사진 쪽 문제 — 창 · 문이 가장자리에 잘렸으면 물러나서, 비스듬히 찍었으면 정면에서', () => {
  assert.deepEqual(photoHints(null), []);
  assert.deepEqual(photoHints({ openings: [{ flag: 'visible' }], camera: 'center' }), []);
  assert.deepEqual(photoHints({ openings: [{ flag: 'clipped' }], camera: 'left' }), ['step_back', 'face_wall']);
});

test('끝내 못 만든 까닭과 할 일 — 창 자리가 달라졌을 때 (대표님 예: 멀리서 · 똑바로)', () => {
  const g = fusionGuidance({
    code: 'structure',
    attempts: [{ codes: ['moved'] }, { codes: ['moved', 'frame_shift'] }, { codes: ['resized'] }],
    fingerprint: { openings: [{ flag: 'clipped' }], camera: 'right' },
  });
  assert.equal(g.code, 'openings');
  assert.equal(g.cause, FUSION_CAUSES.openings.cause);
  assert.deepEqual(g.actions.map((a) => a.key), ['step_back', 'face_wall']);
  assert.ok(g.actions[0].text.includes('물러나'));
  assert.ok(g.actions[1].text.includes('정면에서 똑바로'));
  assert.equal(g.message, `${g.cause} ${g.actions[0].text}`);
});

test('가구가 창문을 가렸을 때 — 요청 글에 적거나 다른 벽으로 (사진 쪽 문제는 덧붙이지 않는다)', () => {
  const g = fusionGuidance({ code: 'structure', attempts: [{ codes: ['covered'] }, { codes: ['covered'] }], fingerprint: { openings: [{ flag: 'clipped' }], camera: 'left' } });
  assert.equal(g.code, 'covered');
  assert.deepEqual(g.actions.map((a) => a.key), ['say_cover', 'other_wall']);
  assert.ok(g.actions[0].text.includes('「창문을 가려 주세요」'));
});

test('그 밖의 끝 — 참고 사진 · 방을 못 읽음 · 검수 서버 · 붐빔', () => {
  assert.deepEqual(fusionGuidance({ code: 'no_reference' }).actions.map((a) => a.key), ['new_reference']);
  // 지문이 없어서 확인 못 했으면 사진 문제, 지문은 있는데 확인 못 했으면 서버 문제
  assert.equal(fusionGuidance({ code: 'unchecked', fingerprint: null }).code, 'unreadable_room');
  assert.equal(fusionGuidance({ code: 'unchecked', fingerprint: { openings: [], camera: 'center' } }).code, 'check_unavailable');
  assert.deepEqual(fusionGuidance({ code: 'busy' }).actions.map((a) => a.key), ['retry_later']);
  // 코드를 하나도 못 받은 구조 불통과는 창 · 문으로 본다
  assert.equal(fusionGuidance({ code: 'structure', attempts: [] }).code, 'openings');
});

test('고객에게 보일 글은 모두 한글이다 — 영어 낱말 · 코드가 섞이지 않는다', () => {
  for (const [k, c] of Object.entries(FUSION_CAUSES)) {
    assert.ok(HANGUL.test(c.cause) && !ASCII_WORD.test(c.cause), k);
    if (c.redraw) assert.ok(HANGUL.test(c.redraw) && !ASCII_WORD.test(c.redraw), k);
    assert.ok(c.actions.length && c.actions.every((a) => FUSION_ACTIONS[a]), `${k} 의 할 일`);
  }
  for (const [k, text] of Object.entries(FUSION_ACTIONS)) assert.ok(HANGUL.test(text) && !ASCII_WORD.test(text), k);
});
