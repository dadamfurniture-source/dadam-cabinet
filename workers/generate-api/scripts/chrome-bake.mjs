/**
 * 2026-12-02: 크롬을 화면 없이 띄워 HTML 을 그림으로 굽는 공용 부분 (carousel.mjs 에서 꺼냈다).
 *
 * 필요한 것은 크롬(또는 엣지)뿐이다 — 환경 변수 CHROME_PATH 로 바꿀 수 있다. 개발자 도구 통로(CDP)로
 * 한 장씩 JPEG 로 찍는다. 다른 패키지는 쓰지 않는다 (Node 22 이상의 WebSocket).
 */
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function findChrome() {
  const list = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].filter(Boolean);
  const found = list.find((p) => existsSync(p));
  if (!found) throw new Error('크롬을 찾지 못했습니다 — CHROME_PATH 를 주세요');
  return found;
}

/** 크롬을 화면 없이 띄우고 개발자 도구 주소(ws://…)가 찍힐 때까지 기다린다. */
export function launch(chrome, profile, extra = []) {
  const child = spawn(
    chrome,
    [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--allow-file-access-from-files',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      ...extra,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  );
  const ready = new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error('크롬이 30초 안에 뜨지 않았습니다')), 30_000);
    child.stderr.on('data', (d) => {
      buf += d;
      const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    child.on('exit', (code) => reject(new Error(`크롬이 끝났습니다 (종료 ${code})`)));
  });
  return { child, ready };
}

/** 개발자 도구 통로 — 보낸 번호로 답을 짝짓고, 이벤트는 이름으로 한 번 기다린다. */
export function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let seq = 0;
  const waiting = new Map();
  const events = new Map();
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && waiting.has(msg.id)) {
      const { resolve, reject } = waiting.get(msg.id);
      waiting.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method) {
      const key = `${msg.sessionId || ''}:${msg.method}`;
      const list = events.get(key);
      if (list && list.length) list.shift()(msg.params);
    }
  });
  const open = new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', () => reject(new Error('개발자 도구에 붙지 못했습니다')));
  });
  return {
    open,
    send(method, params = {}, sessionId) {
      const id = ++seq;
      ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      return new Promise((resolve, reject) => waiting.set(id, { resolve, reject }));
    },
    once(method, sessionId) {
      const key = `${sessionId || ''}:${method}`;
      return new Promise((resolve) => {
        if (!events.has(key)) events.set(key, []);
        events.get(key).push(resolve);
      });
    },
    close() {
      ws.close();
    },
  };
}

/**
 * 크롬 한 번을 띄워 쪽 하나를 열고 fn 에게 넘긴다. 끝나면 크롬과 임시 폴더를 치운다.
 * @param {{width:number,height:number}} size
 * @param {(page:{cdp:object, sessionId:string, tmp:string, open:(html:string,name?:string)=>Promise<void>, evaluate:(expression:string)=>Promise<any>})=>Promise<any>} fn
 */
export async function withPage(size, fn, { tag = 'bake', extra = [] } = {}) {
  const tmp = path.join(os.tmpdir(), `${tag}-${process.pid}-${Date.now()}`);
  await mkdir(tmp, { recursive: true });
  const { child, ready } = launch(findChrome(), path.join(tmp, 'profile'), extra);
  try {
    const cdp = connect(await ready);
    await cdp.open;
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: false },
      sessionId
    );
    const page = {
      cdp,
      sessionId,
      tmp,
      async open(html, name = 'page') {
        const file = path.join(tmp, `${name}.html`);
        await writeFile(file, html);
        const loaded = cdp.once('Page.loadEventFired', sessionId);
        await cdp.send('Page.navigate', { url: pathToFileURL(file).href }, sessionId);
        await loaded;
      },
      async evaluate(expression) {
        const r = await cdp.send(
          'Runtime.evaluate',
          { expression, awaitPromise: true, returnByValue: true },
          sessionId
        );
        if (r.exceptionDetails)
          throw new Error(
            r.exceptionDetails.exception?.description || r.exceptionDetails.text || '쪽 안 오류'
          );
        return r.result?.value;
      },
    };
    const result = await fn(page);
    cdp.close();
    return result;
  } finally {
    child.removeAllListeners('exit');
    child.kill();
    await rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * HTML 여러 장을 JPEG 로 굽는다.
 * @param {{name:string, html:string}[]} pages  name 은 확장자 없는 파일 이름
 * @returns {Promise<string[]>} 구운 파일 이름들
 */
export async function bakePages(pages, outDir, size, { quiet = false } = {}) {
  await mkdir(outDir, { recursive: true });
  return withPage(size, async (page) => {
    const files = [];
    for (const p of pages) {
      await page.open(p.html, p.name);
      // 큰 사진이 다 풀릴 때까지 — 그림이 모두 complete 인지 쪽에 묻는다
      await page.evaluate(
        'Promise.all([...document.images].map((i) => (i.decode ? i.decode().catch(() => 0) : 0))).then(() => document.fonts.ready).then(() => 1)'
      );
      const shot = await page.cdp.send(
        'Page.captureScreenshot',
        { format: 'jpeg', quality: 92 },
        page.sessionId
      );
      const jpg = path.join(outDir, `${p.name}.jpg`);
      await writeFile(jpg, Buffer.from(shot.data, 'base64'));
      files.push(path.basename(jpg));
      if (!quiet) console.log(`만듦 ${jpg}`);
    }
    return files;
  });
}
