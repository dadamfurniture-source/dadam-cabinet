#!/usr/bin/env node
/**
 * 홍보용 캐러셀 만들기 (2026-11-20). 찍어 둔 색 조합 사진에 색 이름 · 「AI 연출 이미지」 · 주소를 찍고,
 * 마지막에 사이트로 부르는 장을 붙여 1080 × 1350 JPEG 묶음으로 낸다. 게시 글도 같이 쓴다.
 *
 *   node scripts/carousel.mjs --spec <spec.json> --out <폴더> [--source threads]
 *
 * spec.json:
 *   {
 *     "title": "같은 주방, 다른 색",
 *     "subject": "kitchen",
 *     "campaign": "kitchen-tones_2026-11",
 *     "source": "instagram",          // 게시 글 링크의 utm_source — 채널마다 (없으면 instagram, --source 가 먼저)
 *     "slides": [ { "file": "사진 경로", "tone": "그레이 · 월넛" }, … ]   // 경로는 spec 파일 기준
 *   }
 *
 * 필요한 것은 크롬(또는 엣지)뿐이다 — 환경 변수 CHROME_PATH 로 바꿀 수 있다. 굽는 부분은 chrome-bake.mjs.
 * 인스타그램 게시 API 는 JPEG 만 받는다.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CAROUSEL_SIZE, slideHtml, ctaHtml, buildCaption } from './carousel-html.mjs';
import { bakePages } from './chrome-bake.mjs';

function args(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue;
    const k = argv[i].slice(2);
    o[k] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
  }
  return o;
}

/**
 * spec 파일 하나를 굽는다 — 다른 스크립트(week-bake.mjs)도 부른다.
 * @returns {Promise<{files:string[], tones:string[], caption:string}>}
 */
export async function bakeCarousel(specPath, outDir, { source, quiet = false } = {}) {
  const specFile = path.resolve(specPath);
  const spec = JSON.parse(await readFile(specFile, 'utf8'));
  const base = path.dirname(specFile);
  const out = path.resolve(outDir);

  const slides = spec.slides || [];
  for (const s of slides) {
    if (!existsSync(path.resolve(base, s.file))) throw new Error(`사진이 없습니다: ${s.file}`);
  }
  const tones = slides.map((s) => s.tone);
  const pages = slides.map((s, i) => ({
    name: `${String(i + 1).padStart(2, '0')}`,
    html: slideHtml({
      src: pathToFileURL(path.resolve(base, s.file)).href,
      tone: s.tone,
      index: i + 1,
      total: slides.length,
      title: i === 0 ? spec.title : undefined,
      subject: spec.subject || 'kitchen',
    }),
  }));
  pages.push({
    name: `${String(slides.length + 1).padStart(2, '0')}-cta`,
    html: ctaHtml({ tones, subject: spec.subject || 'kitchen', headline: spec.headline }),
  });

  const files = await bakePages(pages, out, CAROUSEL_SIZE, { quiet });

  const caption = buildCaption({
    title: spec.title,
    tones,
    source: (typeof source === 'string' && source) || spec.source || undefined,
    campaign: spec.campaign,
    subject: spec.subject || 'kitchen',
    tags: spec.tags,
  });
  await writeFile(path.join(out, 'caption.txt'), caption);
  await writeFile(
    path.join(out, 'manifest.json'),
    JSON.stringify(
      { title: spec.title, made_at: new Date().toISOString(), size: CAROUSEL_SIZE, files, tones },
      null,
      2
    )
  );
  if (!quiet) console.log(`글 ${path.join(out, 'caption.txt')}`);
  return { files, tones, caption };
}

async function main() {
  const a = args(process.argv.slice(2));
  if (!a.spec || !a.out) throw new Error('--spec <spec.json> --out <폴더> 가 필요합니다');
  await bakeCarousel(a.spec, a.out, { source: a.source });
}

// 바로 돌렸을 때만 — 다른 스크립트가 불러 쓸 때는 돌지 않는다
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  });
}
