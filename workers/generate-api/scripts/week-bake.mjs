#!/usr/bin/env node
/**
 * 2026-12-02: 한 주 폴더를 통째로 굽는다 — week-plan.mjs 가 낸 plan.json 을 읽어 날마다 올릴 것을 만든다.
 *
 *   node scripts/week-bake.mjs --dir <주 폴더> [--site <segan 폴더>] [--source instagram] [--only carousel,magazine]
 *
 *   색 조합 캐러셀  <폴더>/01.jpg ~ 05.jpg 가 있으면 굽는다 (사진이 없으면 건너뛰고 그렇게 알린다)
 *   매거진 카드     매거진 글(segan/blog-*.html)을 여섯 장으로 — 사진을 새로 찍지 않는다
 *   업체 대상 카드  구독 화면의 말로 넉 장 — 사진을 쓰지 않는다
 *   짧은 영상       그 주 캐러셀 하루의 구운 장들을 흐려 넘긴다 — 그래서 캐러셀 뒤에 돈다
 *
 * 날마다 <폴더>/out/ 에 그림(또는 영상)과 caption.txt 를 낸다. 그 뒤 week-review.mjs 로 검토 페이지를 만든다.
 * 필요한 것은 크롬뿐이다 (chrome-bake.mjs). 크레딧을 쓰지 않는다.
 */
import { readFile, readdir, writeFile, copyFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CAROUSEL_SIZE } from './carousel-html.mjs';
import { bakeCarousel } from './carousel.mjs';
import { bakePages } from './chrome-bake.mjs';
import {
  parseArticle,
  magazineCards,
  magazineCaption,
  bizCards,
  bizCaption,
} from './cards-html.mjs';
import { makeToneVideo } from './tone-video.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ORDER = ['carousel', 'magazine', 'biz', 'video'];

function args(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue;
    const k = argv[i].slice(2);
    o[k] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
  }
  return o;
}

const str = (v) => (typeof v === 'string' && v ? v : undefined);

async function bakeDay(day, dir, { site, source }) {
  const folder = path.join(dir, day.folder);
  const out = path.join(folder, 'out');
  if (day.kind === 'carousel') {
    const missing = day.photos.filter((p) => !existsSync(path.join(folder, p.file)));
    if (missing.length) return `건너뜀 — 사진 없음 (${missing.map((p) => p.file).join(', ')})`;
    const r = await bakeCarousel(path.join(folder, 'spec.json'), out, { source, quiet: true });
    return `${r.files.length}장`;
  }
  if (day.kind === 'magazine') {
    const file = path.join(site, `${day.article.slug}.html`);
    if (!existsSync(file)) return `건너뜀 — 글이 없음 (${file})`;
    const article = parseArticle(await readFile(file, 'utf8'));
    const pages = magazineCards(article, (rel) => pathToFileURL(path.join(site, rel)).href);
    const files = await bakePages(pages, out, CAROUSEL_SIZE, { quiet: true });
    await writeFile(
      path.join(out, 'caption.txt'),
      magazineCaption(article, { source, campaign: day.campaign })
    );
    return `${files.length}장 · ${article.title}`;
  }
  if (day.kind === 'biz') {
    const files = await bakePages(bizCards(day.topic.key), out, CAROUSEL_SIZE, { quiet: true });
    await writeFile(
      path.join(out, 'caption.txt'),
      bizCaption(day.topic.key, { source, campaign: day.campaign })
    );
    return `${files.length}장`;
  }
  if (day.kind === 'video') {
    const from = path.join(dir, day.fromFolder, 'out');
    const names = existsSync(from)
      ? (await readdir(from)).filter((n) => /^\d\d(-cta)?\.jpe?g$/i.test(n)).sort()
      : [];
    if (names.length < 2) return `건너뜀 — ${day.from} 캐러셀을 아직 굽지 않음`;
    await mkdir(out, { recursive: true });
    const r = await makeToneVideo(
      names.map((n) => path.join(from, n)),
      path.join(out, 'video.mp4')
    );
    await copyFile(path.join(from, names[0]), path.join(out, 'poster.jpg'));
    // 글은 그 날 캐러셀의 것을 쓰되, 어느 게시물에서 왔는지 가르도록 꼬리표만 영상 것으로 바꾼다
    const srcCaption = path.join(from, 'caption.txt');
    if (existsSync(srcCaption)) {
      const text = await readFile(srcCaption, 'utf8');
      await writeFile(
        path.join(out, 'caption.txt'),
        text.replace(/utm_campaign=[^&\s]+/, `utm_campaign=${encodeURIComponent(day.campaign)}`)
      );
    }
    return `${r.seconds}초 · ${Math.round(r.size / 1024)}KB · ${path.basename(r.file)}`;
  }
  return '건너뜀 — 모르는 꼴';
}

async function main() {
  const a = args(process.argv.slice(2));
  const dir = str(a.dir);
  if (!dir) throw new Error('--dir <주 폴더> 가 필요합니다');
  const site = path.resolve(str(a.site) || path.join(HERE, '..', '..', '..', 'segan'));
  const only = str(a.only) ? a.only.split(',').map((s) => s.trim()) : ORDER;
  const plan = JSON.parse(await readFile(path.join(dir, 'plan.json'), 'utf8'));
  console.log(`굽기 ${plan.week} 주 · ${dir}`);
  let failed = 0;
  for (const kind of ORDER) {
    if (!only.includes(kind)) continue;
    for (const day of plan.days.filter((d) => d.kind === kind)) {
      try {
        const note = await bakeDay(day, dir, { site, source: str(a.source) });
        console.log(`  ${day.date} ${day.dow}  ${day.title}  →  ${note}`);
      } catch (e) {
        failed++;
        console.log(`  ${day.date} ${day.dow}  ${day.title}  →  실패: ${e.message || e}`);
      }
    }
  }
  if (failed) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
