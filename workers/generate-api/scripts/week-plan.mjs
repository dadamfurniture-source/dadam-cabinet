/**
 * 2026-12-02: SNS 주간 편성을 파일로 낸다 (src/week-plan.js).
 *
 *   node scripts/week-plan.mjs --out <폴더> [--week 2026-12-07] [--source instagram]
 *
 *   --week    그 주의 아무 날짜. 생략하면 다음 월요일(한국 시간)
 *   --source  게시 글 링크의 utm_source (carousel.mjs 로 넘어간다)
 *
 * 내는 것:
 *   <폴더>/plan.json                  한 주 일곱 날 (캐러셀 날은 사진마다 프롬프트)
 *   <폴더>/<날짜>-<구조>/spec.json     캐러셀 날마다 — 사진(01.jpg ~ 05.jpg)을 이 폴더에 넣고
 *                                     node scripts/carousel.mjs --spec <그 spec.json> --out <그 폴더>/out
 * 사진은 찍지 않는다. 키도 필요 없다.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { planWeek, nextMonday, carouselSpec } from '../src/week-plan.js';

function args(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (!key.startsWith('--')) continue;
    const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    a[key.slice(2)] = v;
  }
  return a;
}

async function main() {
  const a = args(process.argv.slice(2));
  if (!a.out || a.out === true) throw new Error('--out <폴더> 가 필요합니다');
  const week = a.week && a.week !== true ? a.week : nextMonday();
  const plan = planWeek(week);
  await mkdir(a.out, { recursive: true });
  for (const day of plan.days) {
    if (day.kind !== 'carousel') continue;
    day.folder = `${day.date}-${day.layout.key}`;
    const dir = path.join(a.out, day.folder);
    await mkdir(dir, { recursive: true });
    const spec = carouselSpec(day, {
      source: a.source && a.source !== true ? a.source : undefined,
    });
    await writeFile(path.join(dir, 'spec.json'), JSON.stringify(spec, null, 2));
  }
  await writeFile(path.join(a.out, 'plan.json'), JSON.stringify(plan, null, 2));
  console.log(`편성 ${path.join(a.out, 'plan.json')} · ${plan.week} 주`);
  for (const d of plan.days) {
    const what =
      d.kind === 'carousel'
        ? `${d.title} · ${d.layout.label} · ${d.photos.length}장`
        : d.kind === 'video'
          ? `짧은 영상 (${d.from} 사진에서)`
          : d.kind === 'biz'
            ? `업체 대상 카드 · ${d.topic.label}`
            : `매거진 요약 카드 · ${d.article.label}`;
    console.log(`  ${d.date} ${d.dow}  ${what}${d.ready ? '' : '  (틀 없음 — 자리만)'}`);
  }
}

main().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
