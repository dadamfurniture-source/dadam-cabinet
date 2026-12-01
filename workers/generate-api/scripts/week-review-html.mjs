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
  .strip img { display: block; width: 100%; height: auto; aspect-ratio: 4 / 5; background: var(--well); }
  details { padding-right: 16px; font-size: 13.5px; }
  summary { cursor: pointer; color: var(--ink-60); }
  summary:focus-visible { outline: 1px solid var(--tan); outline-offset: 2px; }
  pre { white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; margin: 8px 0 0; padding: 12px 14px; background: var(--well); }
  footer { font-size: 13px; color: var(--ink-45); border-top: 1px solid var(--line-strong); padding-top: 14px; }
`;

function dayHtml(day, set) {
  const lane =
    day.lane === 'business'
      ? '<span class="tag biz">업체</span>'
      : '<span class="tag cust">고객</span>';
  const head = `<div class="head"><span class="dow">${esc(day.dow)}</span><span class="date">${esc(day.date)}</span><span class="tag">${esc(KIND[day.kind] || day.kind)}</span>${lane}`;
  if (day.kind !== 'carousel') {
    const what =
      day.kind === 'video'
        ? `${esc(day.from)} 캐러셀의 사진에서 색이 바뀌는 10초 세로 영상`
        : day.kind === 'biz'
          ? `주제 — ${esc(day.topic && day.topic.label)}`
          : `매거진 — ${esc(day.article && day.article.label)}`;
    return `<li class="day off">${head}<span class="tag wait">아직 만드는 틀이 없습니다</span></div><p class="meta">${what}</p></li>`;
  }
  const c = day.conditions || {};
  const cond = [day.layout && day.layout.label, c.home, c.shot, c.light, c.surface, c.floor]
    .filter(Boolean)
    .map(esc)
    .join(' · ');
  if (!set || !set.files || !set.files.length)
    return `<li class="day off">${head}<span class="tag wait">사진이 아직 없습니다</span></div><h2>${esc(day.title)}</h2><p class="meta">${cond}</p></li>`;
  const slides = set.files
    .map(
      (f, i) =>
        `<li><img src="${esc(f)}" alt="${esc(day.title)} ${i + 1}번째 장${day.photos[i] ? ' — ' + esc(day.photos[i].tone) : ' — 안내 장'}" loading="lazy" width="1080" height="1350"></li>`
    )
    .join('');
  const caption = set.caption
    ? `<details><summary>게시 글 보기</summary><pre>${esc(set.caption)}</pre></details>`
    : '';
  return `<li class="day">${head}</div><h2>${esc(day.title)}</h2><p class="meta">${cond}</p><ol class="strip">${slides}</ol>${caption}</li>`;
}

/**
 * @param {object} plan  planWeek() 결과
 * @param {Record<string, {files:string[], caption?:string}>} sets  날짜 → 구운 장(페이지 기준 상대 경로)과 게시 글
 */
export function buildReviewHtml(plan, sets = {}) {
  const ready = plan.days.filter((d) => d.kind === 'carousel' && sets[d.date]?.files?.length);
  const last = plan.days[plan.days.length - 1].date;
  return `<title>SEGAN 주간 검토 ${esc(plan.week)}</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@300;400;500&display=swap">
<style>${STYLE}</style>
<div class="wrap">
  <header>
    <p class="eyebrow">SEGAN · 주간 검토</p>
    <h1>${esc(plan.week)} ~ ${esc(last)} 주에 올릴 것</h1>
    <p class="lede">하루에 하나씩 올립니다. 이번 주는 ${ready.length}개가 준비됐고, 나머지 ${plan.days.length - ready.length}개는 아직 자리만 있습니다.</p>
  </header>
  <p class="how"><strong>빼실 것만 요일로 말씀해 주세요.</strong> 말씀이 없는 것은 그대로 올릴 것으로 둡니다. 사진을 옆으로 밀면 그 날의 여섯 장이 차례로 보입니다. 아직 어디에도 올리지 않았습니다.</p>
  <ol class="days">${plan.days.map((d) => dayHtml(d, sets[d.date])).join('')}</ol>
  <footer>사진은 모두 AI 로 연출한 이미지이며 실제 시공 사진이 아닙니다. 색 이름은 화면과 실제 자재가 다를 수 있습니다.</footer>
</div>
`;
}
