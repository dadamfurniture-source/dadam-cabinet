/**
 * 고객 확인서 — 화면 열람 + 인쇄 겸용.
 *
 * 작업지시서와 달리 금액을 표시하고, 고객이 [확인] 을 눌러 승인할 수 있다.
 * 공유 링크로 열리므로 고객명은 마스킹본만 싣는다 (연락처·상세주소는 미포함).
 *
 * 외관 도면 (2026-12-07 대표님): 품목마다 플래너 입체도(작업지시서와 같은 ISO 그림)만 — 「탑뷰는 필요 없음」 · 「정면도는 빼자」.
 *   플래너 입체도가 없는 품목만 서버 그림(정면도 · 코너 아이소)으로 대신한다.
 * 설비 · 철물 (2026-12-07 대표님 「싱크볼 경첩 등 부자재 품목도 같이」): 설계에서 고른 설비 상품 + 철물 수량 — 금액 없이.
 *   (예전 — 사장님 결정 D6, 2026-10-19): 작업지시서와 같은 정면도(elevation.js)·코너 아이소(isometric.js)를
 * 싣는다. 두 그림은 모듈 겉모양(몸통·다리·상판·몰딩·도어 나눔)만 그린다 — 뒷판·처짐방지목·따내기·밴드·보링 같은
 * 내부 구조는 원래 그리지 않는다. 빨간 검증 경고는 공장용이라 뺀다. 3D 는 나중.
 */

import { esc, krw, num, ymd, ymdhm, tr, thead, documentShell } from './html.js';
import { PRINT_CSS, PRINT_TOOLBAR } from './print-css.js';
import { elevationSvg } from './elevation.js';
import { isCornerItem, isoSvg } from './isometric.js';
import { hardwareOf, materialsOf } from '../work-order-data.js';
import { moduleDoorCount } from '../module-doors.js';
import { unitNameOf } from '../hardware-units.js';
import { fixturePartsOfItem, fixturePartText } from '../fixture-parts.js';

export const CATEGORY_NAMES = {
  sink: '싱크대',
  island: '아일랜드',
  wardrobe: '붙박이장',
  fridge: '냉장고장',
  shoerack: '신발장',
  vanity: '화장대',
  storage: '수납장',
  warehouse: '창고장',
  tvcabinet: 'TV장',
  door: '도어교체',
  custom: '비규격장',
};

/**
 * 품목의 도어 마감 · 색 글 — 하부 · 상부 (간편 플래너가 색상 탭 값의 이름을 보낸다 — 2026-12-03 견적 정확도 4단계). 상부가 다르면 둘 다.
 *   없으면 ''. 제작의뢰서(templates/make-order.js)도 같이 쓴다.
 */
export function doorFinishOfItem(item) {
  const specs = (item && item.specs) || {};
  const lower = [specs.doorFinishLower, specs.doorColorLower].filter(Boolean).join(' · ');
  const upper = [specs.doorFinishUpper, specs.doorColorUpper].filter(Boolean).join(' · ');
  return upper && lower && upper !== lower ? `하부 ${lower} / 상부 ${upper}` : lower || upper;
}

/** 고객이 이해할 수 있는 수준의 사양 요약 — 부재 목록은 넣지 않는다. */
function specSheet(doc, snapshot) {
  const design = snapshot.design_payload || {};
  const items = Array.isArray(design.items) ? design.items : [];

  const rows = items
    .map((item, i) => {
      const finish = doorFinishOfItem(item);
      return tr(
        [
          esc(item.labelName || CATEGORY_NAMES[item.categoryId] || `품목 ${i + 1}`),
          esc(CATEGORY_NAMES[item.categoryId || item.category] || item.categoryId || '-'),
          `${num(item.w)} × ${num(item.h)} × ${num(item.d)}`,
          esc(finish || '-'),
        ],
        ['', '', 'num', ''],
      );
    })
    .join('');

  return `
  <div class="section-title">설계 사양</div>
  <table>
    ${thead(['품목', '분류', 'W × H × D (mm)', '도어 마감 · 색상'], ['', '', 'num', ''])}
    <tbody>${rows || tr(['품목 없음', '', '', ''])}</tbody>
  </table>`;
}

/**
 * 설비 · 철물 (2026-12-07 대표님 「싱크볼 경첩 등 부자재 품목도 같이 들어가도록」) — 설계 동결본에서 모은다, 금액 없이.
 *   설비 = 설계에서 고른 싱크볼 · 수전 · 쿡탑 · 후드 (fixture-parts.js — 설치 지시서 「챙길 것」과 같은 글),
 *   철물 = 철물 목록(hardware_payload)을 분류 · 이름 · 규격 · 단위가 같으면 한 줄로 더한다 (설치 지시서 packRowsOf 와 같은 묶기, 빼는 분류 없음).
 *   둘 다 없으면 칸째 없다.
 */
export function partsRowsOf(snapshot) {
  const design = (snapshot && snapshot.design_payload) || {};
  const items = Array.isArray(design.items) ? design.items : [];
  const many = items.length > 1;
  const fixtures = [];
  items.forEach((item, i) => fixturePartsOfItem(item).forEach((p) => fixtures.push({
    kind: `${many ? `${item.labelName || CATEGORY_NAMES[item.categoryId] || `품목 ${i + 1}`} ` : ''}${p.label}`,
    text: fixturePartText(p),
    qty: '1',
  })));
  // 규격 칸이 줄표뿐이면(철물 목록이 빈 규격을 「-」로 적는다) 없는 것으로 — 「목찬넬 -」로 나오던 것 (2026-12-07 점검)
  const specOf = (v) => { const s = String(v == null ? '' : v).trim(); return /^[-–—]+$/.test(s) ? '' : s; };
  const hw = new Map();
  for (const h of hardwareOf(snapshot)) {
    const cat = String(h.category || '').trim();
    const spec = specOf(h.spec);
    const key = [cat, h.item || '', spec, h.unit || ''].join('|');
    const q = Number(h.qty) || 0;
    if (hw.has(key)) hw.get(key).q += q;
    else hw.set(key, { cat, item: h.item || '', spec, unit: h.unit, q });
  }
  const hardware = [...hw.values()].map((h) => ({ kind: h.cat || '-', text: [h.item, h.spec].filter(Boolean).join(' ') || '-', qty: `${num(h.q)} ${unitNameOf(h.unit)}`.trim() }));
  return { fixtures, hardware };
}

function partsSheet(snapshot) {
  const { fixtures, hardware } = partsRowsOf(snapshot);
  if (!fixtures.length && !hardware.length) return '';
  const group = (name, rows) => (rows.length
    ? `<tr><td colspan="3" style="background:#f2f2f2;font-weight:700">${esc(name)}</td></tr>${rows.map((r) => tr([esc(r.kind), esc(r.text), esc(r.qty)], ['', '', 'num'])).join('')}`
    : '');
  return `
  <div class="section-title">설비 · 철물</div>
  <table>
    ${thead(['구분', '내용', '수량'], ['', '', 'num'])}
    <tbody>${group('설비', fixtures)}${group('철물', hardware)}</tbody>
  </table>`;
}

/**
 * 품목마다 외관 그림 — 플래너가 보낸 입체도(ISO 도면, 발행 때 고정한 iso_renders)가 있으면 그것 (2026-12-02 대표님 「확인서 입체도로」),
 * 없으면 예전대로 정면도 · 코너 품목은 아이소메트릭. 그릴 것이 없는 품목은 건너뛴다.
 * renderUrls = 고정한 그림의 서명 주소 (documents.js resolvePrintAssets — 고객 확인서는 입체도만)
 */
export function exteriorSheet(snapshot, doc, renderUrls, { note = true } = {}) {
  const design = snapshot.design_payload || {};
  const items = Array.isArray(design.items) ? design.items : [];
  const bomRows = materialsOf(snapshot);
  const rp = (doc && doc.render_payload) || {};
  const isoList = Array.isArray(rp.iso_renders) ? rp.iso_renders : [];
  const urls = renderUrls instanceof Map ? renderUrls : new Map(Object.entries(renderUrls || {}));
  const isoUrlOf = (i) => {
    const r = isoList.find((x) => x && x.item_index === i);
    return r && r.path ? urls.get(r.path) || null : null;
  };
  const boxes = items
    .map((item, i) => {
      const label = esc(item.labelName || CATEGORY_NAMES[item.categoryId] || `품목 ${i + 1}`);
      const iso = isoUrlOf(i);
      const isoBox = iso
        ? `<div class="elev-box"><img src="${esc(iso)}" alt="${label} 입체도" style="width:100%;height:auto"><div class="elev-cap">${label} · 입체도 (작업지시서와 같은 그림 · mm)</div></div>`
        : '';
      // 플래너 입체도가 있으면 그것만 (2026-12-07 대표님 「정면도는 빼자」 — 낮에 잠깐 정면도를 같이 실었다).
      //   입체도가 없는 품목만 예전대로 서버 그림 (발행 답의 「도면 빠짐」이 알린다 — documents.js drawingMissingOf)
      if (iso) return isoBox;
      const corner = isCornerItem(item);
      const svg = corner ? isoSvg(item) : elevationSvg(item, { warnings: false, doors: (m) => moduleDoorCount(m, i, bomRows) });
      if (!svg) return '';
      return `<div class="elev-box">${svg}<div class="elev-cap">${label} · ${corner ? '입체도' : '정면도'} (mm)</div></div>`;
    })
    .filter(Boolean)
    .join('');
  if (!boxes) return '';
  return `
  <div class="section-title">외관 도면</div>
  ${boxes}
  ${note ? '<p class="note">동그라미 번호는 모듈 순서입니다. 수정을 요청하실 때 번호로 알려 주세요.</p>' : ''}`;
}

/**
 * 연출 사진 (2026-12-02 대표님 「확인서에 연출사진 칸을 두고 넣어줘. 플래너에서 고른 사진만 넣어줘」) — 발행 때 고정한 photo_renders 를
 *   두 칸씩. 사진을 못 읽으면(서명 주소 없음) 그 장은 건너뛰고, 한 장도 없으면 칸째 없다. AI 로 만든 그림이라 그 사실을 한 줄로 적는다.
 */
function photoSheet(doc, renderUrls) {
  const rp = (doc && doc.render_payload) || {};
  const list = Array.isArray(rp.photo_renders) ? rp.photo_renders : [];
  const urls = renderUrls instanceof Map ? renderUrls : new Map(Object.entries(renderUrls || {}));
  const imgs = list
    .map((r, i) => {
      const url = r && r.path ? urls.get(r.path) : null;
      return url ? `<figure class="ph-box" style="margin:0;border:0.4pt solid #000;padding:2pt;break-inside:avoid;page-break-inside:avoid"><img src="${esc(url)}" alt="연출 사진 ${i + 1}" style="display:block;width:100%;height:auto;max-height:110mm;object-fit:contain"></figure>` : '';
    })
    .filter(Boolean);
  if (!imgs.length) return '';
  return `
  <div class="section-title">연출 사진</div>
  <div class="ph-grid" style="display:grid;grid-template-columns:repeat(${imgs.length === 1 ? 1 : 2},1fr);gap:3mm;margin:2pt 0 6pt">${imgs.join('')}</div>
  <p class="note">AI 로 만든 연출 사진입니다. 실제 시공의 색 · 빛 · 주변은 다를 수 있습니다.</p>`;
}

function quoteSheet(quote) {
  if (!quote || !Array.isArray(quote.items) || quote.items.length === 0) {
    return '<div class="section-title">견적</div><p class="note">견적 항목이 없습니다.</p>';
  }

  const rows = quote.items
    .map((i) =>
      tr(
        [
          esc(i.name),
          esc(i.quantity || ''),
          i.unit_price === null || i.unit_price === undefined ? '-' : krw(i.unit_price),
          krw(i.total),
        ],
        ['', 'num', 'num', 'num'],
      ),
    )
    .join('');

  const skipped =
    Array.isArray(quote.skipped) && quote.skipped.length
      ? `<div class="warn">다음 품목은 별도 협의가 필요합니다: ${esc(
          quote.skipped.map((s) => s.label).join(', '),
        )}</div>`
      : '';

  const range = quote.range
    ? `<p class="note">시공 조건에 따라 최종 금액은 ${krw(quote.range.min)} ~ ${krw(
        quote.range.max,
      )} 범위에서 조정될 수 있습니다.</p>`
    : '';

  return `
  <div class="section-title">견적${quote.tier === 'partner' ? ' (거래처 공급가)' : ''}</div>
  <table>
    ${thead(['항목', '수량', '단가', '금액'], ['', 'num', 'num', 'num'])}
    <tbody>${rows}</tbody>
  </table>
  ${skipped}
  <table class="totals">
    <tbody>
      ${tr(['공급가액', krw(quote.subtotal)], ['', 'num'])}
      ${tr(['부가세 (10%)', krw(quote.vat)], ['', 'num'])}
      <tr class="grand"><td>합계</td><td class="num">${krw(quote.total)}</td></tr>
    </tbody>
  </table>
  ${range}`;
}

/**
 * 결정 스탬프. 이미 처리된 문서에만 나온다 — 인쇄물에도 남아야 하므로
 * no-print 를 붙이지 않는다.
 *
 * 승인 폼(입력/버튼)은 이 문서가 아니라 confirm.html 이 가진다.
 * 문서는 iframe srcdoc 으로 렌더되므로 폼을 안에 두면 부모와 통신해야 하는데,
 * 그 복잡도를 감수할 이유가 없다.
 */
function decisionStamp(doc) {
  if (doc.decision === 'approved') {
    return `<div class="stamp">${esc(ymdhm(doc.decided_at))} · ${esc(
      doc.signer_name || '고객',
    )} 님 확인 완료</div>`;
  }
  if (doc.decision === 'rejected') {
    return `<div class="warn">${esc(ymdhm(doc.decided_at))} · 수정 요청이 접수되었습니다.</div>`;
  }
  return '';
}

export function renderCustomerConfirmation(doc, snapshot, { toolbar = true, renderUrls = null } = {}) {
  const quote = doc.render_payload?.quote || snapshot.quote_payload;
  const validUntil = doc.expires_at ? ymd(doc.expires_at) : null;

  const body = `
${toolbar ? PRINT_TOOLBAR : ''}
<div class="sheet">
  <div class="doc-header">
    <div>
      <h1>설계 확인서</h1>
      <div>${esc(doc.title)}</div>
    </div>
    <div class="doc-meta">
      <div class="doc-no">${esc(doc.doc_no)}</div>
      <div>Rev. ${esc(doc.rev)}</div>
      <div>발행 ${esc(ymd(doc.created_at))}</div>
    </div>
  </div>

  <dl class="kv">
    <dt>고객</dt><dd>${esc(doc.customer_name_masked || '-')}</dd>
    <dt>품목 수</dt><dd>${num(snapshot.item_count)}</dd>
    <dt>설계 rev</dt><dd>${esc(snapshot.rev)}</dd>
    <dt>유효기간</dt><dd>${esc(validUntil || '-')}</dd>
  </dl>

  ${specSheet(doc, snapshot)}
  ${exteriorSheet(snapshot, doc, renderUrls)}${partsSheet(snapshot)}${photoSheet(doc, renderUrls)}
  ${quoteSheet(quote)}

  <div class="note">
    · 본 확인서는 설계 사양과 예상 금액을 확인하기 위한 문서이며, 계약서가 아닙니다.<br>
    · 실측 결과에 따라 치수와 금액이 조정될 수 있습니다.<br>
    · 유효기간이 지나면 링크가 만료되며, 다시 발급받으실 수 있습니다.
  </div>

  ${decisionStamp(doc)}
</div>`;

  return documentShell({
    title: `설계 확인서 ${doc.doc_no}`,
    css: PRINT_CSS,
    body,
  });
}
