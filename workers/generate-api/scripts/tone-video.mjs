#!/usr/bin/env node
/**
 * 2026-12-02: 색이 넘어가는 짧은 세로 영상 — 구운 캐러셀 장들을 차례로 흐려 넘긴다 (수요일).
 *
 *   node scripts/tone-video.mjs --dir <캐러셀 out 폴더> --out <파일.mp4> [--hold 1.5] [--fade 0.6]
 *
 * 영상 생성 모델을 쓰지 않는다. 같은 방의 색만 바꾼 사진들이라 그대로 흐려 넘기면 「색이 바뀌는」 영상이 되고,
 * 방이 일그러지지 않으며 크레딧이 들지 않는다. 장마다 「AI 연출 이미지」 표시와 색 이름이 이미 찍혀 있다.
 *
 * 크롬 안에서 1080 × 1920 캔버스에 그리며 MediaRecorder 로 녹화한다 (필요한 것은 크롬뿐 — chrome-bake.mjs).
 * mp4(H.264)를 먼저 쓰고, 그 크롬이 못 하면 webm 으로 낸다 — 그때는 파일 이름의 확장자를 webm 으로 바꿔 적는다.
 * 녹화는 실제 시간만큼 걸린다 (11초 영상 = 11초).
 */
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { withPage } from './chrome-bake.mjs';

export const VIDEO_SIZE = { width: 1080, height: 1920 };

function args(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue;
    const k = argv[i].slice(2);
    o[k] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
  }
  return o;
}

/** 장마다 머무는 시간과 넘어가는 시간으로 장면 표를 짠다 — 시험이 본다. */
export function timeline(count, { hold = 1.5, fade = 0.6, last = 2.4 } = {}) {
  if (!(count >= 2)) throw new Error('장이 둘은 있어야 합니다');
  const scenes = [];
  let t = 0;
  for (let i = 0; i < count; i++) {
    const stay = i === count - 1 ? last : hold;
    scenes.push({ index: i, from: t, to: t + stay });
    t += stay + (i === count - 1 ? 0 : fade);
  }
  return { scenes, fade, total: Number(t.toFixed(3)) };
}

/** 녹화하는 쪽의 HTML. 사진은 data: 주소로 싣는다(파일 주소로 그리면 캔버스 녹화가 막힌다). */
export function videoHtml(dataUrls, tl) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;background:#2d2a26}canvas{display:block}</style></head><body>
<canvas id="c" width="${VIDEO_SIZE.width}" height="${VIDEO_SIZE.height}"></canvas>
<script>
const SRC = ${JSON.stringify(dataUrls)};
const TL = ${JSON.stringify(tl)};
const W = ${VIDEO_SIZE.width}, H = ${VIDEO_SIZE.height};
function load(u){return new Promise((ok,no)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=()=>no(new Error('사진을 읽지 못했습니다'));i.src=u;});}
function alphaAt(t, i){
  const s = TL.scenes[i], prev = TL.scenes[i-1], next = TL.scenes[i+1];
  if (t >= s.from && t <= s.to) return 1;
  if (prev && t > prev.to && t < s.from) return (t - prev.to) / TL.fade;
  if (next && t > s.to && t < next.from) return 1;   // 아래 장은 그대로 두고 위 장이 덮으며 들어온다
  return 0;
}
window.record = async function(){
  const imgs = await Promise.all(SRC.map(load));
  const c = document.getElementById('c'), g = c.getContext('2d');
  const ih = Math.round(W * imgs[0].height / imgs[0].width), y = Math.round((H - ih) / 2);
  function draw(t){
    g.fillStyle = '#2d2a26'; g.fillRect(0,0,W,H);
    for (let i = 0; i < imgs.length; i++){
      const a = alphaAt(t, i); if (a <= 0) continue;
      g.globalAlpha = Math.min(1, a); g.drawImage(imgs[i], 0, y, W, ih);
    }
    g.globalAlpha = 1;
  }
  draw(0);
  const types = ['video/mp4;codecs=avc1.640028','video/mp4;codecs=avc1.42E01E','video/mp4','video/webm;codecs=vp9','video/webm'];
  const type = types.find((x) => MediaRecorder.isTypeSupported(x));
  if (!type) throw new Error('이 크롬은 영상 녹화를 못 합니다');
  const stream = c.captureStream(30);
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6000000 });
  const chunks = []; rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const done = new Promise((ok) => { rec.onstop = ok; });
  rec.start(200);
  const t0 = performance.now();
  await new Promise((ok) => {
    const tick = () => { const t = (performance.now() - t0) / 1000; draw(Math.min(t, TL.total));
      if (t >= TL.total + 0.15) ok(); else setTimeout(tick, 1000 / 30); };
    tick();
  });
  rec.stop(); await done;
  const blob = new Blob(chunks, { type });
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = ''; for (let i = 0; i < buf.length; i += 32768) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 32768));
  return { type, size: buf.length, b64: btoa(bin) };
};
</script></body></html>`;
}

/**
 * 구운 장들로 영상 하나를 만든다.
 * @param {string[]} files  JPEG 경로들 (차례대로)
 * @param {string} outFile  .mp4 로 적는다 — webm 으로 나오면 확장자를 바꿔 쓴다
 * @returns {Promise<{file:string, type:string, size:number, seconds:number}>}
 */
export async function makeToneVideo(files, outFile, opts = {}) {
  const tl = timeline(files.length, opts);
  const urls = [];
  for (const f of files)
    urls.push(`data:image/jpeg;base64,${(await readFile(f)).toString('base64')}`);
  const r = await withPage(
    VIDEO_SIZE,
    async (page) => {
      await page.open(videoHtml(urls, tl), 'video');
      return page.evaluate('window.record()');
    },
    { tag: 'tone-video', extra: ['--autoplay-policy=no-user-gesture-required'] }
  );
  const isMp4 = /mp4/.test(r.type);
  const file = isMp4 ? outFile : outFile.replace(/\.mp4$/i, '.webm');
  await mkdir(path.dirname(path.resolve(file)), { recursive: true });
  await writeFile(file, Buffer.from(r.b64, 'base64'));
  return { file, type: r.type, size: r.size, seconds: tl.total };
}

async function main() {
  const a = args(process.argv.slice(2));
  if (!a.dir || !a.out) throw new Error('--dir <캐러셀 out 폴더> --out <파일.mp4> 가 필요합니다');
  const names = (await readdir(a.dir)).filter((n) => /^\d\d(-cta)?\.jpe?g$/i.test(n)).sort();
  if (names.length < 2) throw new Error(`구운 장이 없습니다: ${a.dir}`);
  const r = await makeToneVideo(
    names.map((n) => path.join(a.dir, n)),
    a.out,
    {
      ...(a.hold ? { hold: Number(a.hold) } : {}),
      ...(a.fade ? { fade: Number(a.fade) } : {}),
    }
  );
  console.log(`영상 ${r.file} · ${r.seconds}초 · ${Math.round(r.size / 1024)}KB · ${r.type}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  });
}
