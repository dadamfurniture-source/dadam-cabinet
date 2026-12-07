/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect, __dirname */
/**
 * 정책 글 — 2026-12-07 대표님 승인 14곳 가운데 다른 시험이 붙들지 않는 곳 (처리방침 · 약관 · 설정 안내 글).
 *   상담 신청서 수집 · 제공 글과 동의 판 v4 는 segan-consult.test.js, 가입 동의 창 안내 글은 segan-consent.test.js,
 *   설정의 「끄지 못했습니다」 글은 segan-settings.test.js 가 본다.
 * 여기 적힌 글은 승인받은 글 그대로다 — 고치려면 다시 승인을 받는다.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
/** 태그 · 주석을 빼고 빈칸을 하나로 — 화면에 보이는 글 */
const visible = (html) =>
  html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const count = (hay, needle) => hay.split(needle).length - 1;

describe('처리방침 (privacy.html)', () => {
  const text = visible(read('privacy.html'));

  test('사진 AI 학습 동의 — 받는 곳은 가입 창과 마이페이지 설정, 끄는 곳은 마이페이지 설정 (연출컷마다 받거나 끄지 않는다)', () => {
    expect(count(text, '사진의 AI 학습·품질 검증 동의는 가입할 때 선택 항목으로 받거나 마이페이지 설정에서 받습니다.')).toBe(1);
    expect(count(text, '사진의 AI 학습·품질 검증 동의도 마이페이지 설정에서 끌 수 있습니다.')).toBe(1);
    expect(text).not.toContain('연출컷마다');
    expect(text).not.toContain('내 연출컷에서 끌 수');
  });

  test('보유 기간 — 고객 링크 줄이 확인서 링크 줄 바로 위에, 확인서는 고객 링크로 계속 보고 답은 14일 안에만', () => {
    expect(
      count(
        text,
        '고객 링크 (프로젝트마다 하나) 업체가 닫을 때까지. 잔금을 받은 날부터 1년까지 ' +
          '확인서 링크 14일 (승인·수정 요청도 이 기간 안에만 받습니다). 고객 링크로 연 확인서는 그 링크가 열려 있는 동안 계속 볼 수 있습니다 ' +
          '상담 신청 상담이 끝난 뒤 3년'
      )
    ).toBe(1);
    // 연출컷 공유 링크 줄은 그대로다 (이미 보낸 링크에는 지금도 맞는 글)
    expect(text).toContain('공유 링크 기본 30일(최대 365일), 회원이 끄면 바로');
  });
});

describe('약관 (terms.html) 제6조', () => {
  const text = visible(read('terms.html'));

  test('상담 신청 — 전화로 바로 잇는다는 말이 없다', () => {
    expect(count(text, '상담 신청: 다담 본사 또는 가까운 협력업체와 상담합니다.')).toBe(1);
    expect(text).not.toContain('전화로 바로 연결');
  });

  test('공유 — 새 링크는 만들 수 없고, 이미 보낸 링크는 끌 수 있다', () => {
    expect(
      count(
        text,
        '공유: 새 공유 링크는 만들 수 없습니다. 이미 보낸 연출컷·예상 견적 링크는 기간이 끝날 때까지 열리고, 언제든 끌 수 있습니다.'
      )
    ).toBe(1);
    expect(text).not.toContain('링크로 보냅니다');
  });
});

describe('마이페이지 설정 「사진 AI 학습 · 품질 검증」 안내 글', () => {
  test('체크 칸 아래 글 — 연출컷마다 끈다는 말이 없다', () => {
    const text = visible(read('segan/settings.html'));
    expect(text).toContain('품질 검증에서는 본사 담당자가 사진과 결과를 직접 확인합니다.');
    expect(text).not.toContain('연출컷마다');
  });

  test('켠 뒤 상태 글 — 결과 화면에서 뺀 단추 이름(「AI 학습 허용」)을 가리키지 않는다', () => {
    const code = read('segan/settings.js');
    expect(code).toContain("photoLearnOn: '{d} 동의했습니다. 새로 만드는 연출컷부터 학습 허용이 켜진 채로 만들어집니다.',");
    expect(code).not.toContain('「AI 학습 허용」');
  });
});
