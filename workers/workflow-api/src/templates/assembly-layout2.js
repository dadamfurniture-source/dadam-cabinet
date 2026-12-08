/**
 * 조립 지시서 새 틀 (sheet_layout 2) — 모듈마다 3D 제작도 + 모듈 내용
 *   (2026-11-20 사장님 「3.조립 : 치수 숫자 더 크고 굵게 다른 그림에 겹치지 않게 구분이 확실히 되도, 모듈 명세 필요없음. 모듈 제작도 3d 도면으로
 *    크게 표시, 정면, 측면도는 없음, 모듈 내용 추가(색상, 부재정보, 목찬넬 따내기 지점, 다리발 또는 좌대, 철물, 가전정보 등) 조립순서 체크 필요없음」 ·
 *    질문 창 「모듈마다 앱이 조립 명세로 그림」)
 *
 * 제작도는 동결본의 조립 명세(bom_payload.assembly)를 3면도(정면 · 우측면 · 평면) + 등각으로 그린다 — cad-views.js moduleCadSvg
 *   (2026-11-21 사장님 「조립 도면 … 캐드 스킬 등을 사용해서 정확하게」 · 질문 창 「3D 등각 + 3면도」). 판 자리 · 치수를 새로 만들지 않는다.
 * 모듈 내용은 그 모듈의 자재 행 · 철물 행 · 명세의 따내기(features)에서 센다. 명세가 없는 모듈은 카드에 「조립 명세 없음」.
 * 그림 크기 · 선 · 글자 크기 · 칠은 그림용 값이다.
 */
import { esc, num } from './html.js';
import { unitNameOf } from '../hardware-units.js';
import { moduleCadSvg } from './cad-views.js';
import { hardwareShownOf } from '../hardware-names.js';
import { hasDoorOption, hasMergedDoor, isDoorRow, mergedHingeOf, hingeEndsText } from '../module-doors.js';

const FRONT_RE = /^(도어|서랍도어)$/;

// ── 모듈 내용 ─────────────────────────────────────────────────────

/** 목찬넬 따내기 자리 — 명세 features(src 에 channel) 를 「측판 위 앞 40 × 70」 처럼 */
export function notchLinesOf(mod) {
  const out = [];
  const seen = new Set();
  for (const p of Array.isArray(mod && mod.parts) ? mod.parts : []) {
    const cut = p && p.cut;
    for (const f of Array.isArray(p && p.features) ? p.features : []) {
      if (!f || f.type !== 'notch') continue;
      const w = Math.round(Number(f.u1) - Number(f.u0));
      const h = Math.round(Number(f.v1) - Number(f.v0));
      if (!(w > 0) || !(h > 0)) continue;
      const vTop = cut && Math.abs(Number(f.v1) - Number(cut.h)) < 0.6;
      const vBot = Math.abs(Number(f.v0)) < 0.6;
      const uFront = cut && Math.abs(Number(f.u1) - Number(cut.w)) < 0.6;
      const where = `${vTop ? '위' : vBot ? '아래' : `밑에서 ${num(Math.round(Number(f.v0)))}`} ${uFront ? '앞' : Math.abs(Number(f.u0)) < 0.6 ? '뒤' : ''}`.trim();
      const what = /channel/.test(String(f.src || '')) ? '목찬넬 따내기' : '따내기';
      const key = `${p.part}|${what}|${where}|${w}|${h}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(`${what} — ${p.part} ${where} ${num(w)} × ${num(h)}`);
    }
  }
  return out;
}

/** 같은 것끼리 수량을 더해 「이름 × n단위」 (2026-11-21 단위 — 개 · 세트 · 조) */
function tally(list) {
  const map = new Map();
  for (const { key, qty, unit } of list) {
    const k = `${key}\u0000${unit || ''}`;
    map.set(k, (map.get(k) || 0) + qty);
  }
  return [...map.entries()].map(([k, n]) => {
    const [name, unit] = k.split('\u0000');
    return `${name} × ${num(n)}${unit ? esc(unitNameOf(unit)) : ''}`;
  });
}

/**
 * 합친 도어 (키큰장 단) · 나눈 도어 (붙박이장) 모듈의 「도어 · 경첩」 줄 (2026-12-07 대표님 — 엔진 extractors.js bomTallDoorMergeOf · bomWardrobeDoorSplitOf).
 *   새 틀 카드는 철물을 수량으로만 모아 적어 비고가 안 보인다 — 엔진이 도어 행 · 경첩 행 비고에 적은 것
 *   (「합친 도어 (2단) · 푸쉬」 · 「합친 도어 — 단 이음 자리 경첩 확인」 · 「나눈 도어 — 아래 도어」)을 그대로 옮긴다. 치수 · 자리는 새로 셈하지 않는다.
 *   합쳐져 도어가 없는 단(doorMerge.role 'none' · 그 모듈에 도어 행이 없다)은 그 사실 한 줄.
 *   값이 없는 모듈은 null — 줄이 생기지 않는다 (예전 카드 그대로).
 *   간편 플래너가 보낸 동결본 (2026-12-08 — 실서비스 조립 지시서에 「합친 도어 — 단 이음 자리 경첩 확인」 줄이 없었다): 설계 모듈에 doorMerge 가
 *   실려 오지 않아(카드와 짝지을 모듈 id 도 없다) 위 판정으로는 줄이 생기지 않는다. 그 카드의 경첩 행 비고에 엔진의 확인 글이 있으면
 *   (module-doors.js hasMergedDoorNote) 합친 도어를 낸 단이다 — 같은 줄을 적는다. 합쳐져 도어가 없는 위 단은 행만으로는 알 수 없어 적지 않는다.
 *   2026-12-08 대표님 「자동으로 경첩 자리를 표시 … 통일된 위아래 치수로」: 합친 도어인지는 도어 행 비고 「합친 도어 (N단)」 로도 안다
 *   (hasMergedDoor — 경첩 행의 확인 글은 엔진이 이음 자리를 다 피하면 사라진다). 합친 도어의 경첩 줄은 엔진 보링 값을
 *   「위에서 110 · 726 / 아래에서 110 · 726」 로 적고 (mergedHingeOf — 자리는 엔진 값, 적는 방식만), 비고의 나머지 글은 뒤에 그대로 붙인다.
 *   보링 값을 못 읽으면 예전 줄(엔진 비고 그대로). 나눈 도어 줄은 그대로다.
 * @param {object|null} designModule 동결 설계의 모듈 (doorMerge · doorSplit 을 실은 것 — 간편 플래너 동결본은 null)
 * @returns {string[]|null} 줄마다 HTML
 */
export function doorOptionLines({ rows, hardware, designModule }) {
  const merged = hasMergedDoor(rows, hardware);
  if (!hasDoorOption(designModule) && !merged) return null;
  const doors = rows.filter(isDoorRow);
  const lines = doors.map((m) => `도어 ${num(m.w)}×${num(m.h)} × ${num(m.qty)}${m.note ? ` — ${esc(m.note)}` : ''}`);
  // 합친 도어 카드 — 도어 높이가 하나일 때만 위 · 아래 끝 치수로 (그 높이로 아래 끝 치수를 센다)
  const doorHs = [...new Set(doors.map((m) => Number(m.h)))];
  const mergedH = merged && doorHs.length === 1 ? doorHs[0] : null;
  for (const h of hardware) {
    if (!h || h.category !== '경첩') continue;
    const at = mergedH ? mergedHingeOf(h, mergedH) : null;
    lines.push(at
      ? `경첩 ${esc(h.spec || '')} × ${num(h.qty)} — ${esc(hingeEndsText(at.ends, num))}${at.rest ? ` · ${esc(at.rest)}` : ''}`
      : `경첩 ${esc(h.spec || '')} × ${num(h.qty)}${h.note ? ` — ${esc(h.note)}` : ''}`);
  }
  const role = designModule && designModule.doorMerge && designModule.doorMerge.role;
  if (role === 'none' && rows.length && !doors.length) lines.push('합친 도어 — 이 단에는 도어 · 경첩을 달지 않는다 (구간 맨 아래 단의 도어가 이 단 앞까지 덮는다)');
  return lines.length ? lines : null;
}

/**
 * 모듈 카드 표 — 색상 · 부재 · 목찬넬 따내기 · 다리발 / 좌대 · 철물 · 전기 · 가전 (+ 합친 · 나눈 도어 모듈은 「도어 · 경첩」)
 * @param {{rows:object[], hardware:object[], mod:object|null, colorName:(code:string)=>string, suppliers?:object|null, designModule?:object|null}} o
 *   suppliers — 회사를 모르는 철물의 주문 거래처 (발행 때 고정, 2026-11-21) — 「거래처 품명」으로
 *   designModule — 동결 설계의 그 모듈 (합친 · 나눈 도어 값이 있거나, 경첩 행 비고에 엔진의 합친 도어 확인 글이 있을 때만 줄이 하나 더 생긴다 — doorOptionLines)
 */
export function moduleInfoRows({ rows, hardware, mod, colorName, suppliers = null, designModule = null }) {
  const body = [...new Set(rows.filter((m) => m.partClass === '본체' && m.color).map((m) => m.color))];
  const doorCodes = [...new Set(rows.filter((m) => FRONT_RE.test(String(m.part || '')) || m.partClass === '도어').map((m) => m.finishCode || m.color).filter(Boolean))];
  const back = [...new Set(rows.filter((m) => m.partClass === '뒷판' && m.color).map((m) => m.color))];
  const color = [
    body.length ? `몸통 ${body.map(esc).join(' · ')}` : '',
    doorCodes.length ? `도어 ${doorCodes.map((c) => esc(colorName(c))).join(' · ')}` : '',
    back.length ? `우라 ${back.map(esc).join(' · ')}` : '',
  ].filter(Boolean).join(' / ');
  const parts = rows.filter((m) => !/좌대/.test(String(m.part || ''))).map((m) => `${esc(m.part || '')} ${num(m.w)}×${num(m.h)} ${esc(m.material || '')}${num(m.thickness)}T × ${num(m.qty)}`);
  const notches = mod ? notchLinesOf(mod) : [];
  const legs = (mod && Array.isArray(mod.hardware) ? mod.hardware : []).filter((h) => h && h.kind === 'leg');
  const pedestal = rows.filter((m) => /좌대/.test(String(m.part || '')));
  const support = [
    // 다리발 — 주문 거래처가 있으면 「거래처 조절 다리발 150mm」 (2026-11-21), 없으면 예전 그대로
    legs.length ? (() => { const s = hardwareShownOf(legs[0], suppliers); return s.maker ? `${esc(s.item)} ${esc(legs[0].spec || '')} × ${num(legs.length)}` : `다리발 ${esc(legs[0].spec || legs[0].item || '')} × ${num(legs.length)}`; })() : '',
    pedestal.length ? `좌대 ${pedestal.map((m) => `${num(m.w)}×${num(m.h)} × ${num(m.qty)}`).join(' · ')}` : '',
  ].filter(Boolean).join(' · ');
  const isElec = (h) => h.category === '전기';
  const metal = tally(hardware.filter((h) => !isElec(h) && h.category !== '다리발').map((h) => ({ key: `${esc(h.category || '')} ${esc(hardwareShownOf(h, suppliers).item)}${h.spec && h.spec !== '-' ? ` ${esc(h.spec)}` : ''}`, qty: Number(h.qty) || 0, unit: h.unit })));
  const elec = tally(hardware.filter(isElec).map((h) => ({ key: `${esc(h.item || '')}${h.spec && h.spec !== '-' ? ` ${esc(h.spec)}` : ''}`, qty: Number(h.qty) || 0, unit: h.unit })));
  const doorLines = doorOptionLines({ rows, hardware, designModule });
  return [
    ['색상', color || '<span class="muted">—</span>'],
    ['부재', parts.length ? parts.join('<br>') : '<span class="muted">—</span>'],
    ...(doorLines ? [['도어 · 경첩', doorLines.join('<br>')]] : []),
    ['목찬넬 따내기', notches.length ? notches.map(esc).join('<br>') : '<span class="muted">없음</span>'],
    ['다리발 · 좌대', support || '<span class="muted">없음</span>'],
    ['철물', metal.length ? metal.join('<br>') : '<span class="muted">없음</span>'],
    ['전기 · 가전', elec.length ? elec.join('<br>') : '<span class="muted">없음</span>'],
  ];
}

const ASM_CSS = `<style>
.asm-card { border: 0.6pt solid #000; padding: 3mm; margin: 0 0 4mm; display: grid; grid-template-columns: 1fr; gap: 3mm; break-inside: avoid; page-break-inside: avoid; }
.asm-card h3 { grid-column: 1 / -1; margin: 0; font-size: 13pt; }
.asm-card h3 small { font-size: 9.5pt; font-weight: 400; color: #444; }
.asm-card .asm-3d svg { display: block; max-width: 100%; height: auto; margin: 0 auto; }
.asm-card .asm-3d .ph { height: 40mm; display: flex; align-items: center; justify-content: center; color: #888; border: 0.4pt dashed #999; }
.asm-card table { width: 100%; border-collapse: collapse; margin: 0; font-size: 9pt; }
.asm-card th { width: 22mm; text-align: left; background: #eee; vertical-align: top; }
.asm-card th, .asm-card td { border: 0.4pt solid #000; padding: 2pt 4pt; }
</style>`;

/**
 * 모듈 카드들 — 품목(벽) · 모듈 차례대로, 쪽에 두 장.
 * @param {object} ctx work-order.js buildContext
 */
export function assemblyCards(ctx) {
  const asm = ctx.snapshot && ctx.snapshot.bom_payload && ctx.snapshot.bom_payload.assembly;
  const specMods = new Map();
  for (const it of asm && Array.isArray(asm.items) ? asm.items : []) for (const m of Array.isArray(it.modules) ? it.modules : []) if (m && m.moduleKey) specMods.set(m.moduleKey, { mod: m, item: it.label || '' });
  // 모듈 차례 — 자재 행에 처음 나온 차례 (앱 정면도 번호 「#n」 차례)
  const keys = [];
  const labelOf = new Map();
  for (const m of ctx.materials) {
    if (m.siteBar) continue;   // 현장 재단 막대 — 모듈 카드가 아니라 현장 재단표 (installation-order.js siteCutBlock)
    const k = m.moduleKey || null;
    if (!k || labelOf.has(k)) continue;
    labelOf.set(k, { module: m.module || '', item: m.itemLabel || '' });
    keys.push(k);
  }
  for (const k of specMods.keys()) if (!labelOf.has(k)) { labelOf.set(k, { module: '', item: specMods.get(k).item }); keys.push(k); }
  // 동결 설계의 모듈 — 자재 행 moduleKey (품목 차례-모듈 id) 로 찾는다 (합친 · 나눈 도어 값을 읽는다)
  const designMods = new Map();
  (Array.isArray(ctx.items) ? ctx.items : []).forEach((item, i) => (Array.isArray(item && item.modules) ? item.modules : []).forEach((m) => {
    if (m && m.id !== undefined && m.id !== null && String(m.id) !== '') designMods.set(`${i}-${m.id}`, m);
  }));
  const colorName = (code) => {
    const s = ctx.swatchByCode && ctx.swatchByCode.get(code);
    return s && s.color_name && s.color_name !== code ? `${s.color_name} (${code})` : code;
  };
  const cards = keys.map((k) => {
    const rows = ctx.materials.filter((m) => m.moduleKey === k);
    const hardware = ctx.hardware.filter((h) => h.moduleKey === k);
    const spec = specMods.get(k);
    const mod = spec ? spec.mod : null;
    const svg = mod ? moduleCadSvg(mod) : '';
    const lab = labelOf.get(k);
    const size = mod && mod.box ? `몸통 ${num(mod.box.W)} × ${num(mod.box.H)} × ${num(mod.box.D)} · ${num(mod.box.T)}T` : '';
    const info = moduleInfoRows({ rows, hardware, mod, colorName, suppliers: ctx.hardwareSuppliers, designModule: designMods.get(k) || null }).map(([h, d]) => `<tr><th>${esc(h)}</th><td>${d}</td></tr>`).join('');
    return `<div class="asm-card"><h3>${esc(lab.module || k)} <small>${esc(lab.item)}${size ? ` · ${esc(size)}` : ''}</small></h3><div class="asm-3d">${svg || '<div class="ph">조립 명세 없음 — 플래너에서 다시 보내 주세요</div>'}</div><table>${info}</table></div>`;
  });
  if (!cards.length) return '';
  const pages = [];
  // 한 쪽에 한 모듈 — 3면도 + 등각이 축척대로 들어가게
  cards.forEach((c, i) => pages.push(`<div class="sheet">${i === 0 ? '<div class="section-title">모듈 제작도 <span class="muted">3면도 (3각법) + 등각 · 조립 명세 그대로 · mm</span></div>' : ''}${c}</div>`));
  return ASM_CSS + pages.join('');
}

