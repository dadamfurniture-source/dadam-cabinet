/**
 * 2026-12-03: SNS 카드 문구 — marketing-copy.json 을 읽고 검사한다.
 *
 * 대표님이 「SEGAN 문구 고치기」 페이지에서 고쳐 저장한 문구를 Claude 가 이 파일로 옮긴다(apply-copy.mjs).
 * 카드 · 캐러셀 · 검토 페이지는 모두 여기서 읽는다 — 문구가 코드 여러 곳에 흩어지지 않게.
 *
 * 지키는 것 (checkCopy):
 *   - 업체 카드 주제 넷이 모두 있고, 주제마다 머리(두 줄까지) · 아래 줄 · 세 가지(제목 · 설명)
 *   - 캐러셀 두 줄이 있고, 상담 화면에 없는 말(「무료」)을 쓰지 않는다
 *   - 글자에 꺾쇠(< >)를 넣지 않는다 (카드 HTML 은 esc 로 막지만, 게시 글은 그대로 나간다)
 */
import { readFileSync } from 'node:fs';

export const BIZ_KEYS = ['leads', 'free-month', 'planner', 'work-orders'];
const COPY_URL = new URL('./marketing-copy.json', import.meta.url);

const text = (v) => (typeof v === 'string' ? v.trim() : '');

/**
 * 문구 묶음을 검사한다. 문제가 있으면 무엇이 틀렸는지 적은 문장들을 돌려준다(없으면 빈 배열).
 * @param {object} copy  marketing-copy.json 의 꼴
 */
export function checkCopy(copy) {
  const bad = [];
  const biz = (copy && copy.biz) || {};
  for (const key of BIZ_KEYS) {
    const s = biz[key];
    if (!s) {
      bad.push(`업체 카드 「${key}」가 없습니다`);
      continue;
    }
    if (!text(s.head)) bad.push(`업체 카드 「${key}」 첫 장 큰 글씨가 비었습니다`);
    if (text(s.head).split('\n').length > 2)
      bad.push(`업체 카드 「${key}」 첫 장 큰 글씨는 두 줄까지입니다`);
    if (!text(s.sub)) bad.push(`업체 카드 「${key}」 첫 장 아래 줄이 비었습니다`);
    if (!Array.isArray(s.points) || s.points.length !== 3)
      bad.push(`업체 카드 「${key}」 둘째 장은 세 가지여야 합니다`);
    else
      s.points.forEach((p, i) => {
        if (!text(p && p.title)) bad.push(`업체 카드 「${key}」 ${i + 1}번째 제목이 비었습니다`);
        if (!text(p && p.desc)) bad.push(`업체 카드 「${key}」 ${i + 1}번째 설명이 비었습니다`);
      });
    if (typeof s.approved !== 'boolean') bad.push(`업체 카드 「${key}」 승인 표시가 없습니다`);
  }
  const extra = Object.keys(biz).filter((k) => !BIZ_KEYS.includes(k));
  if (extra.length) bad.push(`모르는 업체 카드 주제: ${extra.join(', ')}`);
  const c = (copy && copy.carousel) || {};
  if (!text(c.ctaSub)) bad.push('캐러셀 마지막 장 안내 문장이 비었습니다');
  if (!text(c.captionConsult)) bad.push('캐러셀 게시 글 상담 한 줄이 비었습니다');
  if (/무료/.test(`${c.ctaSub || ''}${c.captionConsult || ''}`))
    bad.push('캐러셀 문구에 「무료」를 쓰지 않습니다 (상담 화면에 없는 말)');
  const all = JSON.stringify(copy || {});
  if (/[<>]/.test(all)) bad.push('문구에 꺾쇠(< >)를 넣지 않습니다');
  return bad;
}

let cached = null;
/** marketing-copy.json 을 읽는다. 검사에 걸리면 던진다 — 틀린 문구로 카드를 굽지 않게. */
export function loadCopy() {
  if (cached) return cached;
  const copy = JSON.parse(readFileSync(COPY_URL, 'utf8'));
  const bad = checkCopy(copy);
  if (bad.length) throw new Error(`marketing-copy.json 을 쓸 수 없습니다:\n- ${bad.join('\n- ')}`);
  cached = copy;
  return copy;
}

/** 업체 카드 주제의 문구가 대표님 승인을 받았는지. */
export function bizApproved(key) {
  const s = loadCopy().biz[key];
  return !!(s && s.approved === true);
}
