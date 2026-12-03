/**
 * 2026-12-02: 주간 검토 페이지를 만든다 — week-plan.mjs 가 낸 폴더를 읽는다.
 *
 *   node scripts/week-review.mjs --dir <주 폴더>
 *
 * 읽는 것:  <주 폴더>/plan.json, 날마다 <폴더>/out/ 의 그림 · 영상 · caption.txt (week-bake.mjs 가 구운 것)
 * 내는 것:  <주 폴더>/review.html        조각 — 받아서 스스로 문서로 감싸는 게시 도구용 (사진은 상대 경로)
 *           <주 폴더>/review-full.html   완전한 HTML 문서 — index.html 로 올리는 게시 도구용
 *           <주 폴더>/review-files.json  게시할 때 같이 올릴 파일 목록 { "게시 경로": "원본 경로" }
 * 굽지 않은 날은 그렇게 적혀 나온다. 업체 카드는 문구 확인 전이면 「올리지 않습니다」가 붙는다.
 */
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildReviewHtml, asDocument } from './week-review-html.mjs';
import { bizApproved } from './marketing-copy.mjs';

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
    const folder = day.folder || (day.layout ? `${day.date}-${day.layout.key}` : null);
    if (!folder) continue;
    const out = path.join(a.dir, folder, 'out');
    let names = [];
    try {
      names = (await readdir(out)).sort();
    } catch {
      continue; // 아직 굽지 않은 날
    }
    const set = {};
    const put = (n) => {
      files[`${folder}/${n}`] = path.join(out, n);
      return `${folder}/${n}`;
    };
    const video = names.find((n) => /\.(mp4|webm)$/i.test(n));
    if (video) {
      set.video = put(video);
      if (names.includes('poster.jpg')) set.poster = put('poster.jpg');
    } else {
      set.files = names.filter((n) => /\.jpe?g$/i.test(n)).map(put);
    }
    if (!set.video && !set.files.length) continue;
    try {
      set.caption = (await readFile(path.join(out, 'caption.txt'), 'utf8')).trim();
    } catch {
      /* 글 없이도 페이지는 만든다 */
    }
    if (day.kind === 'biz' && !bizApproved(day.topic.key))
      set.hold = '문구 확인 전 — 올리지 않습니다';
    sets[day.date] = set;
  }
  const html = buildReviewHtml(plan, sets);
  await writeFile(path.join(a.dir, 'review.html'), html);
  await writeFile(path.join(a.dir, 'review-full.html'), asDocument(html));
  await writeFile(path.join(a.dir, 'review-files.json'), JSON.stringify(files, null, 2));
  console.log(
    `검토 페이지 ${path.join(a.dir, 'review.html')} · 준비된 날 ${Object.keys(sets).length} · 파일 ${Object.keys(files).length}개`
  );
}

main().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
