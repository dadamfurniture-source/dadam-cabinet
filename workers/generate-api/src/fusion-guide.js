/**
 * 퓨전 — 다시 그리게 된 까닭과 고객이 할 일 (2026-12-02 대표님).
 *
 * 대표님: 「다시 그려야 하는 상황이 발생하면 비서를 통해서 사진을 멀리서 똑바로 찍으라 던지 원인을 얘기 해주고
 * 사용자가 조치 할 수 있게 알려줘.」
 *
 * 서버가 본 것(구조 검수 코드 · 원본 지문)을 까닭 한 줄과 할 일 목록으로 바꾼다. 계산만 한다 (모델을 부르지 않는다) —
 * 정해 둔 글이라 비서의 하루 질문 수를 쓰지 않고, 같은 일에는 늘 같은 말이 나간다.
 * 화면(비서 창)은 이 값을 그대로 보여 준다: generations.wall_analysis.fusion.guidance (끝내 못 만든 때) ·
 * images[base].guidance (관문 행에서 통과하지 못한 장을 내보낸 때).
 *
 * 문구는 초안이다 (2026-12-02 보완 페이지로 대표님께 보임). 고치면 test/fusion-guide.test.js 도 같이 본다.
 */

export const FUSION_GUIDE_VERSION = 1;

/** 고객이 할 일 — key 는 화면이 단추(사진 다시 찍기 · 참고 사진 바꾸기 · 요청 글 고치기)를 고를 때 쓴다 */
export const FUSION_ACTIONS = Object.freeze({
  step_back: '한두 걸음 물러나 창문과 문이 사진 안에 다 들어오게 찍어 주세요.',
  face_wall: '가구를 놓을 벽을 정면에서 똑바로, 바닥과 천장이 함께 보이게 찍어 주세요.',
  say_cover: '창문을 가려도 되면 요청 글에 「창문을 가려 주세요」라고 적어 주세요.',
  other_wall: '창문을 가리면 안 되면 가구를 놓을 다른 벽 사진으로 시도해 주세요.',
  brighter: '너무 가깝거나 어두운 사진일 수 있습니다. 불을 켜고 밝을 때 벽 전체가 보이게 찍어 주세요.',
  new_reference: '가구가 크게, 또렷하게 보이는 참고 사진으로 바꿔 주세요.',
  retry_same: '사진은 그대로 두고 다시 시도해 주세요.',
  retry_later: '사진은 그대로 두고 잠시 뒤 다시 시도해 주세요.',
});

/** 까닭 — cause = 고객에게 보일 한 줄, actions = 할 일(차례대로), redraw = 자동으로 다시 그리는 동안의 진행 글 */
export const FUSION_CAUSES = Object.freeze({
  covered: {
    cause: '가구가 창문이나 문을 가렸습니다.',
    actions: ['say_cover', 'other_wall'],
    redraw: '창문을 가리지 않게 다시 그리는 중',
  },
  openings: {
    cause: '결과에서 창문이나 문의 자리 · 크기가 원본과 달라졌습니다.',
    actions: ['step_back'],
    redraw: '창문 · 문 자리를 맞춰 다시 그리는 중',
  },
  angle: {
    cause: '결과가 원본과 다른 각도의 방처럼 그려졌습니다.',
    actions: ['face_wall'],
    redraw: '방 각도를 맞춰 다시 그리는 중',
  },
  rules: {
    cause: '가구의 문과 손잡이를 정해 둔 모양대로 그리지 못했습니다.',
    actions: ['retry_same'],
    redraw: '가구 모양을 고쳐 다시 그리는 중',
  },
  unreadable_room: {
    cause: '사진에서 벽과 창문의 위치를 읽지 못했습니다.',
    actions: ['brighter', 'face_wall'],
    redraw: null,
  },
  no_reference: {
    cause: '참고 사진에서 가구의 색을 읽지 못했습니다.',
    actions: ['new_reference'],
    redraw: null,
  },
  check_unavailable: {
    cause: '방 구조를 확인하는 서버가 답하지 않아 연출컷을 내보내지 않았습니다.',
    actions: ['retry_later'],
    redraw: null,
  },
  busy: {
    cause: '지금 그림 서버가 붐벼 시간 안에 만들지 못했습니다.',
    actions: ['retry_later'],
    redraw: null,
  },
});

/** 검수 코드 → 까닭. 같은 수면 앞의 것이 이긴다 (가림 → 창 · 문 → 각도 → 가구 모양) */
const CODE_CAUSE = Object.freeze({
  covered: 'covered',
  removed: 'openings',
  moved: 'openings',
  resized: 'openings',
  added_opening: 'openings',
  wall_moved: 'angle',
  frame_shift: 'angle',
  handles: 'rules',
  doors_open: 'rules',
  text: 'rules',
});
const CAUSE_ORDER = ['covered', 'openings', 'angle', 'rules'];

/** 한 시도의 코드 목록 (구조 불통과 코드 + 규칙 코드) 에서 까닭 하나. 아는 코드가 없으면 null */
export function causeOfCodes(codes) {
  const count = {};
  for (const c of Array.isArray(codes) ? codes : []) {
    const k = CODE_CAUSE[c];
    if (k) count[k] = (count[k] || 0) + 1;
  }
  let best = null;
  for (const k of CAUSE_ORDER) if (count[k] && (!best || count[k] > count[best])) best = k;
  return best;
}

/** 자동으로 다시 그리는 동안의 진행 글 — 고객이 할 일은 없고, 왜 다시 그리는지만 알린다 */
export function redrawLabel(codes) {
  const k = causeOfCodes(codes);
  return (k && FUSION_CAUSES[k].redraw) || '방 구조에 맞춰 다시 그리는 중';
}

/**
 * 원본 사진의 지문에서 읽히는 사진 쪽 문제 — 다시 찍을 때 무엇을 고칠지.
 *   창 · 문이 사진 가장자리에 잘림(clipped) → 물러나서 · 벽을 비스듬히 찍음(camera 가 가운데가 아님) → 정면에서
 */
export function photoHints(fingerprint) {
  const out = [];
  if (!fingerprint) return out;
  if ((fingerprint.openings || []).some((o) => o.flag === 'clipped')) out.push('step_back');
  if (fingerprint.camera === 'left' || fingerprint.camera === 'right') out.push('face_wall');
  return out;
}

/**
 * 끝내 통과하지 못한 까닭과 고객이 할 일.
 * @param {object} p
 * @param {'structure'|'unchecked'|'no_reference'|'busy'} p.code   fusion.js 가 닫은 사유
 * @param {{codes:string[]}[]} [p.attempts]                         시도마다의 코드 (attemptFixCodes)
 * @param {object|null} [p.fingerprint]                             원본 지문
 * @returns {{v:number, code:string, cause:string, actions:{key:string,text:string}[], message:string}}
 */
export function fusionGuidance({ code, attempts = [], fingerprint = null } = {}) {
  let key;
  if (code === 'no_reference') key = 'no_reference';
  else if (code === 'busy') key = 'busy';
  else if (code === 'unchecked') key = fingerprint ? 'check_unavailable' : 'unreadable_room';
  else key = causeOfCodes(attempts.flatMap((a) => (a && a.codes) || [])) || 'openings';
  const c = FUSION_CAUSES[key];
  // 사진을 다시 찍는 것이 답인 까닭에만 지문의 사진 쪽 문제를 덧붙인다
  const hints = key === 'openings' || key === 'angle' ? photoHints(fingerprint) : [];
  const keys = [...new Set([...c.actions, ...hints])];
  const actions = keys.map((k) => ({ key: k, text: FUSION_ACTIONS[k] }));
  return { v: FUSION_GUIDE_VERSION, code: key, cause: c.cause, actions, message: `${c.cause} ${actions[0].text}` };
}
