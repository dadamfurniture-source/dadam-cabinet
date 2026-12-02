/**
 * 2026-12-02: 글 카드의 HTML — 매거진 요약 카드(토요일)와 업체 대상 카드(목요일).
 * week-bake.mjs 가 이 HTML 을 크롬으로 찍어 1080 × 1350 JPEG 로 만든다 (chrome-bake.mjs).
 *
 *   parseArticle    segan/blog-*.html 한 편에서 제목 · 요약 · 소제목 · 「고객이 확인할 것」을 꺼낸다
 *   magazineCards   그 글을 여섯 장으로 — 표지 · 소제목 넷 · 확인할 것
 *   bizCards        업체 대상 카드 넷 — 머리 · 세 가지 · 등급과 값 · 시작하는 법
 *
 * 규칙:
 *   - 글은 매거진 · 구독 화면에 이미 있는 말만 쓴다. 새 사실을 지어내지 않는다.
 *   - 업체 카드의 값 · 첫 달 무료 조건은 구독 화면(segan/plans.html) · 결제 워커 설정과 같아야 한다 — 시험이 맞춰 본다.
 *   - 모양은 캐러셀 마지막 장과 같은 다담 v5: 흰 바탕 · 가는 글자 · 각진 선. 글꼴은 PC 에 있는 것만.
 */
import { CAROUSEL_SIZE, esc } from './carousel-html.mjs';

const FONT = "'Malgun Gothic','Apple SD Gothic Neo','Noto Sans KR',sans-serif";
const SITE = 'dadamfurniture.com/segan';

const page = (body, css = '') => `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:${CAROUSEL_SIZE.width}px;height:${CAROUSEL_SIZE.height}px;overflow:hidden;font-family:${FONT};-webkit-font-smoothing:antialiased}
body{background:#ffffff;color:#2d2a26;position:relative}
.brand{position:absolute;left:72px;top:72px;font-size:30px;font-weight:300;letter-spacing:.34em}
.count{position:absolute;right:72px;top:78px;font-size:24px;letter-spacing:.08em;color:#756e66;font-variant-numeric:tabular-nums}
.kick{font-size:26px;letter-spacing:.2em;color:#8a7457}
.foot{position:absolute;left:72px;right:72px;bottom:64px;display:flex;justify-content:space-between;align-items:baseline;font-size:24px;color:#756e66}
.foot b{font-weight:400;color:#0b2545}
${css}
</style></head><body>${body}</body></html>`;

/* ───────────────────────── 매거진 ───────────────────────── */

const strip = (s) =>
  String(s || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const first = (html, re) => {
  const m = re.exec(html);
  return m ? strip(m[1]) : '';
};

/** 첫 문장부터 max 글자 안에서 문장 단위로 자른다. 한 문장이 더 길면 그 문장만 낱말 단위로 줄인다. */
export function clip(text, max = 130) {
  const t = strip(text);
  if (t.length <= max) return t;
  const parts = t.match(/[^.!?]+[.!?]+(\s|$)/g) || [t];
  let out = '';
  for (const p of parts) {
    if ((out + p).trim().length > max) break;
    out += p;
  }
  if (out.trim()) return out.trim();
  const cut = t.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 20)).trim()}…`;
}

/**
 * 매거진 글 한 편을 읽는다.
 * @param {string} html  segan/blog-*.html
 * @returns {{slug:string, category:string, title:string, dek:string, cover:string,
 *            sections:{title:string, text:string, image:string|null}[], checks:string[]}}
 */
export function parseArticle(html) {
  const art = /<article class="ma-article"[^>]*data-slug="([^"]+)"[^>]*>([\s\S]*?)<\/article>/.exec(
    html
  );
  if (!art) throw new Error('매거진 글이 아닙니다 (ma-article 없음)');
  const slug = art[1];
  const body = art[2];
  const sections = [];
  const re = /<h2(\s[^>]*)?>([\s\S]*?)<\/h2>([\s\S]*?)(?=<h2[\s>]|$)/g;
  let m;
  while ((m = re.exec(body))) {
    if (/maCheckTitle/.test(m[1] || '')) continue;
    const title = strip(m[2].replace(/<span class="ma-n">[\s\S]*?<\/span>/, ''));
    const p = /<p(\s[^>]*)?>([\s\S]*?)<\/p>/.exec(m[3]);
    const img = /<img[^>]*src="(magazine\/art\/[^"]+)"/.exec(m[3]);
    if (!title || !p) continue;
    sections.push({ title, text: strip(p[2]), image: img ? img[1] : null });
  }
  const list = /<ul class="ma-check">([\s\S]*?)<\/ul>/.exec(body);
  const checks = list ? [...list[1].matchAll(/<li>([\s\S]*?)<\/li>/g)].map((x) => strip(x[1])) : [];
  return {
    slug,
    category: first(body, /<p class="ma-cat">([\s\S]*?)<\/p>/),
    title: first(body, /<h1[^>]*class="[^"]*ma-title[^"]*"[^>]*>([\s\S]*?)<\/h1>/),
    dek: first(body, /<p class="ma-dek">([\s\S]*?)<\/p>/),
    cover: `magazine/cover-${slug}.jpg`,
    sections,
    checks,
  };
}

/** 카드에 싣는 소제목 넷 — 브랜드 표는 뺀다(로고 · 상표 이야기는 카드에 옮기지 않는다). */
export function pickSections(article, n = 4) {
  return article.sections.filter((s) => !/브랜드/.test(s.title)).slice(0, n);
}

/** 카드에 옮길 글 — 「아래는 … 표입니다」처럼 글 속의 표 · 그림을 가리키는 문장은 뺀다(카드에는 그 표가 없다). */
export function cardText(text) {
  return String(text || '')
    .replace(/(^|[.!?]\s+)(아래|위)[는의에]\s[^.!?]*[.!?]\s*/g, '$1')
    .trim();
}

/**
 * 매거진 요약 카드 여섯 장.
 * @param {object} article  parseArticle 결과
 * @param {(rel:string)=>string} src  글 안의 그림 경로(magazine/…)를 찍을 주소(file:// · data:)로 바꾼다
 * @returns {{name:string, html:string}[]}
 */
export function magazineCards(article, src = (rel) => rel) {
  const picks = pickSections(article);
  const total = picks.length + 2;
  const url = `${SITE}/blog-${article.slug}`;
  const pages = [];

  pages.push({
    name: '01',
    html: page(
      `<div class="brand">SEGAN</div><div class="count">1 / ${total}</div>
<div class="cover"><img src="${esc(src(article.cover))}" alt=""></div>
<div class="txt"><p class="kick">매거진 · ${esc(article.category)}</p>
<h1>${esc(article.title)}</h1><p class="dek">${esc(clip(article.dek, 110))}</p></div>
<div class="foot"><span>옆으로 넘겨 보세요</span><b>${esc(url)}</b></div>`,
      `.cover{position:absolute;left:72px;top:170px;width:372px;height:496px;background:#efebe3;border:1px solid rgba(45,42,38,.18)}
.cover img{width:100%;height:100%;object-fit:cover;display:block}
.txt{position:absolute;left:72px;right:72px;top:716px}
h1{font-size:68px;font-weight:300;letter-spacing:-.03em;line-height:1.24;margin:22px 0 26px;word-break:keep-all}
.dek{font-size:33px;line-height:1.6;color:#55504a;word-break:keep-all}`
    ),
  });

  picks.forEach((s, i) => {
    const img = s.image
      ? `<div class="ph"><img src="${esc(src(s.image))}" alt=""></div>`
      : `<div class="num">${i + 1}</div>`;
    pages.push({
      name: String(i + 2).padStart(2, '0'),
      html: page(
        `<div class="brand">SEGAN</div><div class="count">${i + 2} / ${total}</div>
${img}
<div class="txt${s.image ? ' low' : ''}"><p class="kick">${esc(article.category)} · ${i + 1}</p>
<h2>${esc(s.title)}</h2><p class="body">${esc(clip(cardText(s.text), s.image ? 110 : 150))}</p></div>
<div class="foot"><span>${esc(article.title)}</span></div>`,
        `.ph{position:absolute;left:0;right:0;top:150px;height:520px;background:#efebe3}
.ph img{width:100%;height:100%;object-fit:cover;display:block}
.num{position:absolute;left:66px;top:190px;font-size:230px;font-weight:300;line-height:1;color:#d9d2c6;font-variant-numeric:tabular-nums}
.txt{position:absolute;left:72px;right:72px;top:500px}
.txt.low{top:730px}
h2{font-size:60px;font-weight:300;letter-spacing:-.03em;line-height:1.26;margin:20px 0 28px;word-break:keep-all}
.body{font-size:36px;line-height:1.68;color:#55504a;word-break:keep-all}
.foot span{max-width:900px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}`
      ),
    });
  });

  const rows = article.checks
    .slice(0, 6)
    .map((c) => `<li>${esc(c)}</li>`)
    .join('');
  pages.push({
    name: `${String(total).padStart(2, '0')}-check`,
    html: page(
      `<div class="brand">SEGAN</div><div class="count">${total} / ${total}</div>
<div class="txt"><p class="kick">견적 받기 전에</p><h2>고객이 확인할 것</h2><ul>${rows}</ul></div>
<div class="site">${esc(url)}</div>
<div class="note">전체 글은 SEGAN 매거진에 있습니다 · 사진은 설명을 위해 AI 로 만든 이미지입니다 · 다담가구</div>`,
      `.txt{position:absolute;left:72px;right:72px;top:200px}
h2{font-size:76px;font-weight:300;letter-spacing:-.03em;line-height:1.2;margin:20px 0 40px}
ul{list-style:none;border-top:1px solid rgba(45,42,38,.28)}
li{font-size:33px;line-height:1.45;padding:21px 0 21px 44px;border-bottom:1px solid rgba(45,42,38,.14);position:relative;word-break:keep-all}
li::before{content:"";position:absolute;left:4px;top:34px;width:18px;height:18px;border:1.5px solid #8a7457}
.site{position:absolute;left:72px;bottom:118px;font-size:42px;letter-spacing:-.01em;color:#0b2545;border-bottom:2px solid #0b2545;padding-bottom:6px}
.note{position:absolute;left:76px;bottom:62px;font-size:22px;color:#756e66}`
    ),
  });
  return pages;
}

const MAG_TAGS = [
  '맞춤가구',
  '주방인테리어',
  '붙박이장',
  '인테리어견적',
  '아파트인테리어',
  '다담가구',
  'SEGAN',
];

/** 매거진 카드의 게시 글. 링크는 그 글로 간다. */
export function magazineCaption(article, { source = 'instagram', campaign } = {}) {
  const camp = campaign || `magazine-${article.slug}`;
  const link = `https://dadamfurniture.com/segan/blog-${article.slug}?utm_source=${encodeURIComponent(source)}&utm_medium=social&utm_campaign=${encodeURIComponent(camp)}`;
  return [
    `${article.title}`,
    clip(article.dek, 140),
    '',
    '견적 받기 전에 확인할 것',
    ...article.checks.slice(0, 4).map((c) => `· ${c}`),
    '',
    '전체 글은 SEGAN 매거진에서 읽을 수 있습니다.',
    link,
    '',
    '※ 사진은 설명을 위해 AI 로 만든 이미지입니다.',
    MAG_TAGS.map((t) => `#${t}`).join(' '),
  ].join('\n');
}

/* ───────────────────────── 업체 대상 ───────────────────────── */

/**
 * 등급과 값 — 값은 결제 워커 설정(workers/payments-api/wrangler.toml), 도구 이름(feats)은
 * 구독 화면(segan/plans.html)의 그 등급 목록에 있는 말 그대로여야 한다. 월, VAT 포함.
 */
export const BIZ_PRICES = [
  {
    tier: 'Manager',
    krw: 99000,
    feats: ['플래너 (설계 · 저장)', '철물 · 부속 카탈로그', '프로젝트 관리', '상세 견적'],
  },
  {
    tier: 'Expert',
    krw: 199000,
    feats: ['BOM 산출', '발주서', '작업지시서', '재고 관리', '고객 상담 배분'],
  },
  {
    tier: 'Agent',
    krw: 299000,
    feats: ['업무 일정 AI', '작업자 분배 AI', '회계 관리', '인력 관리'],
  },
];

/** 첫 달 무료 조건 — 구독 화면(segan/plans.html #plTrial)의 말 그대로. */
export const BIZ_TRIAL = [
  '팩토리를 처음 시작할 때 사업자등록증을 등록하면 첫 달은 무료입니다.',
  '카드를 등록해도 30일 동안 결제되지 않고, 그 전에 해지하면 결제되지 않습니다.',
  '사업자등록번호마다 한 번, 계속사업자만 받을 수 있습니다.',
];

/**
 * 주제마다 머리와 세 가지. 도구 이름은 구독 화면의 목록에 있는 말만 쓴다.
 * 문구는 대표님 확인 전의 견본이다 — BIZ_COPY_APPROVED 가 true 가 되기 전에는 올리지 않는다.
 */
export const BIZ_COPY_APPROVED = false;
export const BIZ_SETS = {
  leads: {
    head: '고객 상담을\n받는 가구 업체',
    sub: 'SEGAN 에서 연출컷을 만든 고객이 상담을 신청합니다.',
    points: [
      ['고객이 먼저 봅니다', '방 사진으로 연출컷과 예상 견적을 본 고객이 상담을 신청합니다.'],
      ['가까운 업체에 배분', '들어온 상담을 지역에 맞는 팩토리에 배분합니다. Expert 등급부터.'],
      ['프로젝트로 이어집니다', '받은 상담이 앱의 프로젝트 관리로 이어집니다.'],
    ],
  },
  'free-month': {
    head: '사업자등록증을\n등록하면 첫 달 무료',
    sub: '가구 · 인테리어 업체가 SEGAN 을 써 보는 가장 쉬운 길입니다.',
    points: [
      ['30일 동안 결제 없음', '카드를 등록해도 30일 동안 결제되지 않습니다.'],
      ['그 전에 해지하면 0원', '30일 안에 해지하면 결제되지 않습니다.'],
      ['받을 수 있는 곳', '사업자등록번호마다 한 번, 계속사업자만 받을 수 있습니다.'],
    ],
  },
  planner: {
    head: '플래너로\n설계하고 저장',
    sub: '모듈을 놓아 설계하고, 그 설계로 견적까지 냅니다.',
    points: [
      ['플래너 (설계 · 저장)', 'Manager 등급부터 씁니다.'],
      ['철물 · 부속 카탈로그', '설계에 넣을 철물과 부속을 카탈로그에서 고릅니다.'],
      ['상세 견적 · 프로젝트 관리', '설계한 내용으로 견적을 내고 프로젝트로 관리합니다.'],
    ],
  },
  'work-orders': {
    head: '설계에서\n작업지시서까지',
    sub: '설계가 끝나면 만들 것들이 한 번에 나옵니다.',
    points: [
      ['BOM 산출', '설계에서 자재 목록을 뽑습니다. Expert 등급부터.'],
      ['발주서 · 작업지시서', '공장에 넘길 문서를 냅니다.'],
      ['재고 관리', '자재가 들어오고 나가는 것을 적습니다.'],
    ],
  },
};

const won = (n) => `${Number(n).toLocaleString('ko-KR')}원`;

/**
 * 업체 대상 카드 넷.
 * @param {string} key  BIZ_SETS 의 주제
 * @returns {{name:string, html:string}[]}
 */
export function bizCards(key) {
  const set = BIZ_SETS[key];
  if (!set) throw new Error(`모르는 업체 카드 주제: ${key}`);
  const total = 4;
  const url = `${SITE}/plans`;
  const dark = `body{background:#2d2a26;color:#f6f3ee}.count{color:rgba(246,243,238,.6)}.kick{color:#c7ae8a}`;
  return [
    {
      name: '01',
      html: page(
        `<div class="brand">SEGAN</div><div class="count">1 / ${total}</div>
<div class="txt"><p class="kick">가구 · 인테리어 업체</p><h1>${esc(set.head)}</h1><p class="sub">${esc(set.sub)}</p></div>
<div class="foot"><span>옆으로 넘겨 보세요</span><b>${esc(url)}</b></div>`,
        `${dark}
.txt{position:absolute;left:72px;right:72px;top:330px}
h1{font-size:104px;font-weight:300;letter-spacing:-.04em;line-height:1.2;margin:28px 0 44px;white-space:pre-line}
.sub{font-size:36px;line-height:1.6;color:rgba(246,243,238,.82);word-break:keep-all}
.foot{color:rgba(246,243,238,.6)}.foot b{color:#f6f3ee}`
      ),
    },
    {
      name: '02',
      html: page(
        `<div class="brand">SEGAN</div><div class="count">2 / ${total}</div>
<div class="txt"><p class="kick">무엇이 달라지나</p><ol>${set.points
          .map(
            ([t, d], i) =>
              `<li><span class="n">${i + 1}</span><div><h2>${esc(t)}</h2><p>${esc(d)}</p></div></li>`
          )
          .join('')}</ol></div>`,
        `.txt{position:absolute;left:72px;right:72px;top:210px}
ol{list-style:none;margin-top:36px;border-top:1px solid rgba(45,42,38,.28)}
li{display:flex;gap:34px;padding:38px 0;border-bottom:1px solid rgba(45,42,38,.14)}
.n{font-size:74px;font-weight:300;line-height:1;color:#8a7457;width:62px;font-variant-numeric:tabular-nums}
h2{font-size:48px;font-weight:400;letter-spacing:-.02em;line-height:1.3;margin-bottom:14px;word-break:keep-all}
li p{font-size:33px;line-height:1.6;color:#55504a;word-break:keep-all}`
      ),
    },
    {
      name: '03',
      html: page(
        `<div class="brand">SEGAN</div><div class="count">3 / ${total}</div>
<div class="txt"><p class="kick">등급과 값</p><h2>필요한 만큼만</h2>
<div class="rows">${BIZ_PRICES.map(
          (p) =>
            `<div class="row"><div class="top"><b>${esc(p.tier)}</b><span>월 ${won(p.krw)}</span></div><p>${esc(p.feats.join(' · '))}</p></div>`
        ).join('')}</div></div>
<div class="note">월 구독료 · VAT 포함 · 위 등급은 아래 등급의 도구를 모두 포함합니다 · 해지는 언제든</div>`,
        `.txt{position:absolute;left:72px;right:72px;top:210px}
h2{font-size:76px;font-weight:300;letter-spacing:-.03em;line-height:1.2;margin:20px 0 36px}
.rows{border-top:1px solid rgba(45,42,38,.28)}
.row{padding:30px 0;border-bottom:1px solid rgba(45,42,38,.14)}
.top{display:flex;justify-content:space-between;align-items:baseline}
.top b{font-size:48px;font-weight:400;letter-spacing:-.01em}
.top span{font-size:40px;font-variant-numeric:tabular-nums;color:#0b2545}
.row p{font-size:29px;line-height:1.55;color:#55504a;margin-top:12px;word-break:keep-all}
.note{position:absolute;left:76px;right:72px;bottom:62px;font-size:22px;color:#756e66}`
      ),
    },
    {
      name: '04-cta',
      html: page(
        `<div class="brand">SEGAN</div><div class="count">4 / ${total}</div>
<div class="txt"><p class="kick">시작하는 법</p><h2>첫 달은 무료로</h2>
<ul>${BIZ_TRIAL.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>
<div class="site">${esc(url)}</div>
<div class="note">Manager · Expert · Agent 는 팩토리(업체) 구독입니다 · 다담가구</div>`,
        `.txt{position:absolute;left:72px;right:72px;top:210px}
h2{font-size:92px;font-weight:300;letter-spacing:-.03em;line-height:1.2;margin:20px 0 44px}
ul{list-style:none;border-top:1px solid rgba(45,42,38,.28)}
li{font-size:35px;line-height:1.6;padding:28px 0;border-bottom:1px solid rgba(45,42,38,.14);word-break:keep-all}
.site{position:absolute;left:72px;bottom:118px;font-size:46px;letter-spacing:-.01em;color:#0b2545;border-bottom:2px solid #0b2545;padding-bottom:6px}
.note{position:absolute;left:76px;bottom:62px;font-size:23px;color:#756e66}`
      ),
    },
  ];
}

const BIZ_TAGS = [
  '가구업체',
  '인테리어업체',
  '맞춤가구',
  '가구공장',
  '주방가구',
  '붙박이장',
  'SEGAN',
];

/** 업체 카드의 게시 글. 링크는 구독 화면으로 간다. */
export function bizCaption(key, { source = 'instagram', campaign } = {}) {
  const set = BIZ_SETS[key];
  if (!set) throw new Error(`모르는 업체 카드 주제: ${key}`);
  const camp = campaign || `biz-${key}`;
  const link = `https://dadamfurniture.com/segan/plans?utm_source=${encodeURIComponent(source)}&utm_medium=social&utm_campaign=${encodeURIComponent(camp)}`;
  return [
    `가구 · 인테리어 업체께 — ${set.head.replace(/\n/g, ' ')}`,
    set.sub,
    '',
    ...set.points.map(([t, d]) => `· ${t} — ${d}`),
    '',
    BIZ_TRIAL[0],
    link,
    '',
    BIZ_TAGS.map((t) => `#${t}`).join(' '),
  ].join('\n');
}
