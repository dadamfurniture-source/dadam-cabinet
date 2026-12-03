#!/usr/bin/env node
/**
 * 2026-12-03: 「SEGAN 문구 고치기」 페이지에 저장된 문구를 marketing-copy.json 으로 옮긴다.
 *
 *   node scripts/apply-copy.mjs --from <내보낸 파일.json> [--dry]
 *
 * 내보낸 파일 = 페이지 저장소의 copy 모음 — 문서마다 { id, data } 한 줄씩(JSON Lines) 또는 그 배열.
 * id 는 biz-leads · biz-free-month · biz-planner · biz-work-orders · carousel.
 * 검사(marketing-copy.mjs checkCopy)에 걸리면 아무것도 쓰지 않고 까닭을 알린다. --dry 는 바뀌는 것만 보여 준다.
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BIZ_KEYS, checkCopy } from './marketing-copy.mjs';

const COPY_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'marketing-copy.json');

/** 저장소 문서들 → marketing-copy.json 의 꼴. 지금 파일(current)에서 빈 곳을 채우지 않는다 — 모두 저장소의 것. */
export function fromDocs(docs, current) {
  const byId = {};
  for (const d of docs) if (d && d.id) byId[d.id] = d.data || {};
  const clean = (s) =>
    String(s == null ? '' : s)
      .replace(/\r\n/g, '\n')
      .trim();
  const out = { _note: current && current._note, biz: {}, carousel: {} };
  for (const key of BIZ_KEYS) {
    const d = byId[`biz-${key}`];
    if (!d) continue;
    out.biz[key] = {
      head: clean(d.head),
      sub: clean(d.sub),
      points: (Array.isArray(d.points) ? d.points : []).map((p) => ({
        title: clean(p && p.title),
        desc: clean(p && p.desc),
      })),
      approved: d.approved === true,
      savedAt: clean(d.savedAt),
    };
  }
  const c = byId.carousel;
  if (c)
    out.carousel = {
      ctaSub: clean(c.ctaSub),
      captionConsult: clean(c.captionConsult),
      approved: c.approved === true,
      savedAt: clean(c.savedAt),
    };
  return out;
}

/** 무엇이 바뀌는지 사람이 읽는 줄로. */
export function diffCopy(before, after) {
  const lines = [];
  const show = (s) => JSON.stringify(s);
  for (const key of BIZ_KEYS) {
    const a = (before.biz || {})[key] || {};
    const b = (after.biz || {})[key] || {};
    for (const f of ['head', 'sub'])
      if (a[f] !== b[f]) lines.push(`업체 ${key} · ${f}: ${show(a[f])} → ${show(b[f])}`);
    (b.points || []).forEach((p, i) => {
      const q = (a.points || [])[i] || {};
      if (q.title !== p.title)
        lines.push(`업체 ${key} · ${i + 1} 제목: ${show(q.title)} → ${show(p.title)}`);
      if (q.desc !== p.desc)
        lines.push(`업체 ${key} · ${i + 1} 설명: ${show(q.desc)} → ${show(p.desc)}`);
    });
    if (!!a.approved !== !!b.approved)
      lines.push(
        `업체 ${key} · 승인: ${a.approved ? '예' : '아니오'} → ${b.approved ? '예' : '아니오'}`
      );
  }
  const a = before.carousel || {};
  const b = after.carousel || {};
  for (const f of ['ctaSub', 'captionConsult'])
    if (a[f] !== b[f]) lines.push(`캐러셀 · ${f}: ${show(a[f])} → ${show(b[f])}`);
  return lines;
}

function args(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue;
    const k = argv[i].slice(2);
    o[k] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
  }
  return o;
}

async function main() {
  const a = args(process.argv.slice(2));
  if (!a.from || a.from === true) throw new Error('--from <내보낸 파일.json> 이 필요합니다');
  const raw = (await readFile(a.from, 'utf8')).trim();
  const docs = raw.startsWith('[')
    ? JSON.parse(raw)
    : raw
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.startsWith('{'))
        .map((l) => JSON.parse(l));
  const current = JSON.parse(await readFile(COPY_FILE, 'utf8'));
  const next = fromDocs(docs, current);
  const bad = checkCopy(next);
  if (bad.length)
    throw new Error(`옮기지 않았습니다 — 문구에 고칠 곳이 있습니다:\n- ${bad.join('\n- ')}`);
  const changes = diffCopy(current, next);
  if (!changes.length) {
    console.log('바뀐 문구가 없습니다.');
    return;
  }
  console.log(changes.join('\n'));
  if (a.dry) return;
  await writeFile(COPY_FILE, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`옮김 ${COPY_FILE} · ${changes.length}곳`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  });
}
