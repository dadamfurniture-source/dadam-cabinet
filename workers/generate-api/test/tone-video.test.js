/**
 * 2026-12-02: 색이 넘어가는 짧은 영상 (scripts/tone-video.mjs) — 크롬을 띄우지 않고 볼 수 있는 것만.
 *
 * 고정하는 것:
 *   1) 장면 표 — 장마다 머무는 시간 · 넘어가는 시간이 겹치지 않고, 마지막 장(안내)은 더 오래 머문다
 *   2) 여섯 장(색 다섯 + 안내)이면 릴스 · 쇼츠에 맞는 길이(15초 안)
 *   3) 녹화하는 쪽은 1080 × 1920 캔버스에 data: 주소의 사진만 그린다 (파일 주소로 그리면 녹화가 막힌다)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { timeline, videoHtml, VIDEO_SIZE } from '../scripts/tone-video.mjs';

test('장면 표 — 겹치지 않고 차례대로, 마지막 장은 더 오래', () => {
  const tl = timeline(6);
  assert.equal(tl.scenes.length, 6);
  assert.equal(tl.scenes[0].from, 0);
  for (let i = 1; i < tl.scenes.length; i++) {
    const gap = tl.scenes[i].from - tl.scenes[i - 1].to;
    assert.ok(Math.abs(gap - tl.fade) < 1e-9, `넘어가는 시간 ${gap}`);
  }
  const stay = (s) => s.to - s.from;
  assert.ok(stay(tl.scenes[5]) > stay(tl.scenes[0]));
  assert.ok(Math.abs(tl.total - tl.scenes[5].to) < 1e-3);
});

test('여섯 장이면 15초 안, 값을 바꾸면 그대로 따른다', () => {
  assert.ok(timeline(6).total <= 15);
  const tl = timeline(3, { hold: 1, fade: 0.5, last: 2 });
  assert.equal(tl.total, 1 + 0.5 + 1 + 0.5 + 2);
  assert.throws(() => timeline(1), /둘은 있어야/);
});

test('녹화 쪽 — 세로 캔버스, data: 사진만', () => {
  assert.deepEqual(VIDEO_SIZE, { width: 1080, height: 1920 });
  const html = videoHtml(
    ['data:image/jpeg;base64,AAAA', 'data:image/jpeg;base64,BBBB'],
    timeline(2)
  );
  assert.ok(html.includes('width="1080" height="1920"'));
  assert.ok(html.includes('data:image/jpeg;base64,AAAA'));
  assert.equal(/file:\/\//.test(html), false);
  assert.ok(html.includes('MediaRecorder') && html.includes('video/mp4'));
});
