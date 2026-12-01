/**
 * 2026-12-02: 주간 검토 페이지를 만든다 — week-plan.mjs 가 낸 폴더를 읽는다.
 *
 *   node scripts/week-review.mjs --dir <주 폴더>
 *
 * 읽는 것:  <주 폴더>/plan.json, 날마다 <날짜>-<구조>/out/*.jpg · caption.txt (carousel.mjs 가 구운 것)
 * 내는 것:  <주 폴더>/review.html        아티팩트로 게시하는 꼴 (사진은 상대 경로)
 *           <주 폴더>/review-files.json  게시할 때 같이 올릴 파일 목록 { "게시 경로": "원본 경로" }
 * 굽지 않은 날은 「사진이 아직 없습니다」로 나온다.
 */
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildReviewHtml } from './week-review-html.mjs';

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
  if (!a.dir || a.dir === true) throw new Error('--dir <주 폴더> 가 필요합니다');
  const plan = JSON.parse(await readFile(path.join(a.dir, 'plan.json'), 'utf8'));
  const sets = {};
  const files = {};
  for (const day of plan.days) {
    if (day.kind !== 'carousel') continue;
    const folder = day.folder || `${day.date}-${day.layout.key}`;
    const out = path.join(a.dir, folder, 'out');
    let names = [];
    try {
      names = (await readdir(out)).filter((n) => /\.jpe?g$/i.test(n)).sort();
    } catch {
      continue; // 아직 굽지 않은 날
    }
    if (!names.length) continue;
    const rel = names.map((n) => `${folder}/${n}`);
    for (const n of names) files[`${folder}/${n}`] = path.join(out, n);
    let caption = '';
    try {
      caption = (await readFile(path.join(out, 'caption.txt'), 'utf8')).trim();
    } catch {
      /* 글 없이도 페이지는 만든다 */
    }
    sets[day.date] = { files: rel, caption };
  }
  await writeFile(path.join(a.dir, 'review.html'), buildReviewHtml(plan, sets));
  await writeFile(path.join(a.dir, 'review-files.json'), JSON.stringify(files, null, 2));
  console.log(
    `검토 페이지 ${path.join(a.dir, 'review.html')} · 준비된 날 ${Object.keys(sets).length} · 사진 ${Object.keys(files).length}장`
  );
}

main().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
