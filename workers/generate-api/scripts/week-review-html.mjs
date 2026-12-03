/**
 * 2026-12-02: 주간 검토 페이지의 HTML (week-review.mjs 가 쓴다).
 *
 * 대표님이 주 1회 폰으로 훑어보고 뺄 것만 고르는 페이지다. 아티팩트로 게시하는 꼴이라
 * doctype · head · body 를 쓰지 않고, 사진은 페이지 옆 파일(상대 경로)로 싣는다.
 * 색은 다담 v5 — 각진 모서리 · 그림자 없음 · 가는 선. 밝음 · 어두움 둘 다.
 */

const KIND = {
  carousel: '색 조합 캐러셀',
  video: '짧은 영상',
  biz: '업체 대상 카드',
  magazine: '매거진 요약 카드',
};

export const esc = (s) =>
  String(s == null ? '' : s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );

const STYLE = `
  :root {
    --paper: #f6f4ef; --card: #fffefb; --well: #efebe3;
    --ink: #2d2a26; --ink-60: #6b655d; --ink-45: #8d867c;
    --line: rgba(45, 42, 38, 0.14); --line-strong: rgba(45, 42, 38, 0.32);
    --tan: #8a7457; --tan-soft: rgba(138, 116, 87, 0.14);
    --biz: #3f5d6b; --biz-soft: rgba(63, 93, 107, 0.13);
    --warn: #a2542f;
  }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) {
      --paper: #1c1a18; --card: #24221f; --well: #2b2825;
      --ink: #ece7df; --ink-60: #b3aca1; --ink-45: #8c857b;
      --line: rgba(236, 231, 223, 0.15); --line-strong: rgba(236, 231, 223, 0.34);
      --tan: #c7ae8a; --tan-soft: rgba(199, 174, 138, 0.16);
      --biz: #8fb5c6; --biz-soft: rgba(143, 181, 198, 0.15);
      --warn: #e09a74; color-scheme: dark;
    }
  }
  :root[data-theme="dark"] {
    --paper: #1c1a18; --card: #24221f; --well: #2b2825;
    --ink: #ece7df; --ink-60: #b3aca1; --ink-45: #8c857b;
    --line: rgba(236, 231, 223, 0.15); --line-strong: rgba(236, 231, 223, 0.34);
    --tan: #c7ae8a; --tan-soft: rgba(199, 174, 138, 0.16);
    --biz: #8fb5c6; --biz-soft: rgba(143, 181, 198, 0.15);
    --warn: #e09a74; color-scheme: dark;
  }
  * { box-sizing: border-box; }
  body {
    background: var(--paper); color: var(--ink);
    font-family: 'Noto Sans KR', system-ui, -apple-system, 'Malgun Gothic', sans-serif;
    font-weight: 300; font-size: 15px; line-height: 1.7;
    padding-block: 32px 64px;
    padding-left: max(16px, env(safe-area-inset-left, 0px));
    padding-right: max(16px, env(safe-area-inset-right, 0px));
  }
  .wrap { max-width: 980px; margin: 0 auto; display: grid; grid-template-columns: minmax(0, 1fr); gap: 28px; }
  h1, h2, p, ol, ul { margin: 0; } ol, ul { padding: 0; list-style: none; }
  h1 { font-weight: 300; font-size: clamp(24px, 5vw, 32px); line-height: 1.3; text-wrap: balance; }
  h2 { font-weight: 500; font-size: 17px; line-height: 1.4; }
  .eyebrow { font-size: 12px; letter-spacing: 0.24em; color: var(--tan); }
  .lede { color: var(--ink-60); max-width: 60ch; }
  .how { border: 1px solid var(--line-strong); background: var(--card); padding: 14px 16px; }
  .how strong, .day strong { font-weight: 500; }
  .days { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; }
  .day { background: var(--card); border: 1px solid var(--line); display: grid; gap: 12px; padding: 16px 0 16px 16px; min-width: 0; }
  .day.off { padding-right: 16px; border-style: dashed; }
  .head { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: baseline; padding-right: 16px; }
  .dow { font-size: 22px; font-weight: 400; line-height: 1; }
  .date { font-size: 13px; color: var(--ink-45); font-variant-numeric: tabular-nums; }
  .tag { font-size: 11.5px; font-weight: 400; padding: 1px 8px; border: 1px solid var(--line-strong); color: var(--ink-60); white-space: nowrap; }
  .tag.cust { border-color: var(--tan); color: var(--tan); background: var(--tan-soft); }
  .tag.biz { border-color: var(--biz); color: var(--biz); background: var(--biz-soft); }
  .tag.wait { border-color: var(--warn); color: var(--warn); }
  .meta { font-size: 13px; color: var(--ink-60); padding-right: 16px; }
  .strip { display: flex; gap: 8px; overflow-x: auto; padding: 0 16px 6px 0; scroll-snap-type: x proximity; }
  .strip li { flex: 0 0 auto; width: min(62vw, 230px); scroll-snap-align: start; }
  .clip { display: block; width: min(62vw, 230px); height: auto; aspect-ratio: 9 / 16; background: var(--well); margin-right: 16px; }
  .strip img { display: block; width: 100%; height: auto; aspect-ratio: 4 / 5; background: var(--well); }
  .strip a { color: inherit; }
  .file { font-size: 13px; color: var(--ink-60); padding-right: 16px; }
  .post { padding-right: 16px; font-size: 13.5px; display: grid; gap: 6px; }
  .post-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; color: var(--ink-60); }
  .copy { font: inherit; font-weight: 400; color: var(--ink); background: transparent; border: 1px solid var(--line-strong); border-radius: 0; padding: 4px 12px; cursor: pointer; }
  .copy:hover { background: var(--well); }
  .copy:focus-visible { outline: 1px solid var(--tan); outline-offset: 2px; }
  .done { font-size: 12.5px; color: var(--tan); }
  .steps { display: grid; gap: 4px; list-style: decimal inside; font-size: 14px; }
  pre { white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; margin: 0; padding: 12px 14px; background: var(--well); }
  footer { font-size: 13px; color: var(--ink-45); border-top: 1px solid var(--line-strong); padding-top: 14px; }
`;

// 「글 복사」 — 대표님이 직접 올린다(12-03). 클립보드가 막힌 곳(일부 앱 속 창)에서는 글을 골라 두고 길게 눌러 복사하라고 알린다
const COPY_SCRIPT = `
document.addEventListener('click', async (e) => {
  const b = e.target.closest('.copy');
  if (!b) return;
  const box = b.closest('.post');
  const pre = box.querySelector('pre');
  const say = box.querySelector('.done');
  try {
    await navigator.clipboard.writeText(pre.textContent);
    say.textContent = '복사했습니다';
  } catch {
    const r = document.createRange();
    r.selectNodeContents(pre);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
    say.textContent = '글을 골라 두었습니다 — 길게 눌러 복사하세요';
  }
});
`;

/** 그 날에 무엇을 다루는지 한 줄. */
function metaOf(day) {
  if (day.kind === 'carousel') {
    const c = day.conditions || {};
    return [day.layout && day.layout.label, c.home, c.shot, c.light, c.surface, c.floor]
      .filter(Boolean)
      .map(esc)
      .join(' · ');
  }
  if (day.kind === 'video')
    return `${esc(day.from)} 캐러셀의 구운 장들을 차례로 흐려 넘기는 세로 영상`;
  if (day.kind === 'biz')
    return `주제 — ${esc(day.topic && day.topic.label)} · 구독 화면의 말로 만든 넉 장`;
  return `${esc(day.article && day.article.label)} 글을 여섯 장으로 줄인 것 — 글로 이끕니다`;
}

const titleOf = (day) =>
  day.title ||
  (day.kind === 'video'
    ? '색이 넘어가는 짧은 영상'
    : day.kind === 'biz'
      ? `업체 대상 — ${day.topic && day.topic.label}`
      : `매거진 — ${day.article && day.article.label}`);

function dayHtml(day, set) {
  const lane =
    day.lane === 'business'
      ? '<span class="tag biz">업체</span>'
      : '<span class="tag cust">고객</span>';
  const head = `<div class="head"><span class="dow">${esc(day.dow)}</span><span class="date">${esc(day.date)}</span><span class="tag">${esc(KIND[day.kind] || day.kind)}</span>${lane}`;
  const title = titleOf(day);
  const meta = metaOf(day);
  const has = set && ((set.files && set.files.length) || set.video);
  if (!has) {
    const why = day.kind === 'carousel' ? '사진이 아직 없습니다' : '아직 굽지 않았습니다';
    return `<li class="day off">${head}<span class="tag wait">${why}</span></div><h2>${esc(title)}</h2><p class="meta">${meta}</p></li>`;
  }
  // 문구 확인 전인 것(업체 카드)은 올리지 않는다고 그 자리에 적는다
  const hold = set.hold ? `<span class="tag wait">${esc(set.hold)}</span>` : '';
  const video = set.video
    ? `<video class="clip" controls playsinline preload="metadata"${set.poster ? ` poster="${esc(set.poster)}"` : ''} src="${esc(set.video)}"></video><a class="file" href="${esc(set.video)}" target="_blank" rel="noopener">영상 파일 열기 — 열린 화면에서 저장</a>`
    : '';
  const slides = (set.files || [])
    .map((f, i) => {
      const tone = day.kind === 'carousel' && day.photos && day.photos[i] ? day.photos[i].tone : '';
      const what = tone ? ` — ${esc(tone)}` : day.kind === 'carousel' ? ' — 안내 장' : '';
      return `<li><a href="${esc(f)}" target="_blank" rel="noopener"><img src="${esc(f)}" alt="${esc(title)} ${i + 1}번째 장${what}" loading="lazy" width="1080" height="1350"></a></li>`;
    })
    .join('');
  const strip = slides ? `<ol class="strip">${slides}</ol>` : '';
  const caption = set.caption
    ? `<div class="post"><div class="post-bar"><span>게시 글</span><button type="button" class="copy">글 복사</button><span class="done" aria-live="polite"></span></div><pre>${esc(set.caption)}</pre></div>`
    : '';
  return `<li class="day">${head}${hold}</div><h2>${esc(title)}</h2><p class="meta">${meta}</p>${video}${strip}${caption}</li>`;
}

/**
 * @param {object} plan  planWeek() 결과
 * @param {Record<string, {files?:string[], video?:string, poster?:string, caption?:string, hold?:string}>} sets
 *        날짜 → 구운 장 · 영상(페이지 기준 상대 경로) · 게시 글 · 올리지 않는 까닭(hold)
 */
export function buildReviewHtml(plan, sets = {}) {
  const ready = plan.days.filter((d) => sets[d.date]?.files?.length || sets[d.date]?.video);
  const last = plan.days[plan.days.length - 1].date;
  return `<title>SEGAN 주간 검토 ${esc(plan.week)}</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@300;400;500&display=swap">
<style>${STYLE}</style>
<div class="wrap">
  <header>
    <p class="eyebrow">SEGAN · 주간 검토</p>
    <h1>${esc(plan.week)} ~ ${esc(last)} 주에 올릴 것</h1>
    <p class="lede">하루에 하나씩 올립니다. 이번 주는 ${ready.length}개가 준비됐습니다. ${plan.days.length - ready.length ? `나머지 ${plan.days.length - ready.length}개는 아직 만들지 않았습니다.` : '일곱 날이 모두 찼습니다.'}</p>
  </header>
  <p class="how"><strong>빼실 것만 요일로 말씀해 주세요.</strong> 말씀이 없는 것은 그대로 올릴 것으로 둡니다. 사진을 옆으로 밀면 그 날의 장들이 차례로 보입니다. 아직 어디에도 올리지 않았습니다.</p>
  <ol class="how steps"><li><strong>올리는 날</strong> — 그 날 사진을 눌러 크게 연 뒤 길게 눌러 저장합니다 (영상은 「영상 파일 열기」).</li><li>「글 복사」를 누르고, 인스타그램 새 게시물에 사진을 차례로 고른 뒤 글을 붙여 넣습니다.</li></ol>
  <ol class="days">${plan.days.map((d) => dayHtml(d, sets[d.date])).join('')}</ol>
  <footer>가구 사진은 모두 AI 로 연출한 이미지이며 실제 시공 사진이 아닙니다. 색 이름은 화면과 실제 자재가 다를 수 있습니다.</footer>
</div>
<script>${COPY_SCRIPT}</script>
`;
}

/**
 * 조각(buildReviewHtml)을 완전한 HTML 문서로 감싼다 — 파일로 게시하는 도구는 <!DOCTYPE html> 로 시작하는 문서만 받는다.
 * 조각을 받아 스스로 감싸는 도구에는 조각(review.html)을 그대로 준다.
 */
export function asDocument(fragment) {
  const end = fragment.indexOf('</style>');
  if (end < 0) throw new Error('검토 페이지 조각이 아닙니다');
  const head = fragment.slice(0, end + '</style>'.length);
  const body = fragment.slice(end + '</style>'.length);
  return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
${head}
<style>:root{padding-block:env(safe-area-inset-top,0px) env(safe-area-inset-bottom,0px)}body{margin:0}img{max-width:100%}</style>
</head>
<body>${body}</body>
</html>
`;
}
