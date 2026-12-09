/**
 * @jest-environment node
 *
 * 학습 사용 동의 — 받는 곳(업로드)과 바꾸는 곳(목록)이 둘 다 있어야 한다.
 * (연출컷은 2026-12-07 부터 연출컷마다 묻지 않는다 — 회원 동의(설정 · 가입 동의 창) 하나로 정해진다. 아래 「연출컷」.)
 *
 * 왜 테스트하나: 동의가 없으면 수집 워커가 한 건도 넣지 않는다(설계 의도). 그래서
 * 체크박스 하나가 빠지면 파이프라인 전체가 조용히 0건이 된다 — 에러도 안 난다.
 * 그 침묵을 여기서 막는다.
 */

const fs = require('fs');
const path = require('path');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const MYPAGE = read('mypage.html');
const DESIGNS = read('my-designs.html');
const SQL = read('database/dataset-schema.sql');

describe('시공사례 업로드 (mypage.html)', () => {
  test('업로드 폼에 동의 체크박스가 있다', () => {
    expect(MYPAGE).toMatch(/id="caseConsent"/);
    expect(MYPAGE).toMatch(/type="checkbox"/);
  });

  test('체크 상태를 consent_training 으로 저장한다', () => {
    const insert = MYPAGE.slice(MYPAGE.indexOf("from('collection_posts').insert("));
    expect(insert.slice(0, 700)).toMatch(/consent_training:\s*document\.getElementById\('caseConsent'\)\.checked/);
  });

  test('기본값은 해제 — checked 를 미리 박아두지 않는다', () => {
    const el = MYPAGE.match(/<input[^>]*id="caseConsent"[^>]*>/)[0];
    expect(el).not.toMatch(/\bchecked\b/);
  });

  test('목록에서 동의 상태를 읽고 바꾼다', () => {
    // 컬럼 목록은 늘어난다(design_id 등) — consent_training 이 들어 있는지만 본다
    expect(MYPAGE).toMatch(/\.select\('id, image_url[^']*consent_training[^']*'\)/);
    expect(MYPAGE).toMatch(/from\('collection_posts'\)\s*\n?\s*\.update\(\{ consent_training: next \}\)/);
    expect(MYPAGE).toMatch(/function toggleCaseConsent/);
  });
});

// 2026-12-07 대표님 — 연출컷마다 켜고 끄는 「AI 학습」 단추를 뺐다 (SEGAN 결과 화면 · 옛 사이트 내 연출컷 둘 다).
// 연출컷의 consent_training 은 만들 때 회원 동의에 따라 서버가 정하고(workers/generate-api),
// 끄는 곳은 설정 「사진 AI 학습 · 품질 검증」 하나다 (segan/settings.js — 동의를 끄면 지난 연출컷도 같이, 「모두 끄기」).
describe('연출컷 — 연출컷마다 묻지 않는다', () => {
  test('옛 사이트 내 연출컷(my-designs.html)에 동의 단추 · 동작 · 스타일이 없다', () => {
    expect(DESIGNS).not.toMatch(/data-act="consent"/);
    expect(DESIGNS).not.toMatch(/toggleConsent|paintConsent|mg-consent/);
    expect(DESIGNS).not.toMatch(/AI 학습|학습 동의|학습에/);
  });

  test('my-designs.html 은 generations.consent_training 을 읽지도 고치지도 않는다', () => {
    expect(DESIGNS).not.toMatch(/consent_training/);
  });

  test('SEGAN 결과 화면(segan/make.js) · 내 연출컷 목록(segan/renders.js)도 고치지 않는다', () => {
    for (const f of ['segan/make.js', 'segan/renders.js']) expect([f, /consent_training\s*:/.test(read(f))]).toEqual([f, false]);
  });

  test('끄는 곳은 설정 하나 — 내 것 · 켜진 것만 false 로 (true 일 때만 켜진 것으로 본다)', () => {
    const SETTINGS = read('segan/settings.js');
    expect(SETTINGS.match(/\.update\(\{ consent_training: false \}\)/g)).toHaveLength(1);
    expect(SETTINGS).toMatch(/\.eq\('user_id', S\.user\.id\)\s*\.eq\('consent_training', true\)/);
    expect(SETTINGS).not.toMatch(/consent_training: true \}\)/);
  });

  test('만들 때 — 회원 동의가 있을 때만 켠 채로 만든다 (workers/generate-api)', () => {
    const WORKER = read('workers/generate-api/src/worker.js');
    expect(WORKER).toMatch(/\.\.\.\(learn \? \{ consent_training: true \} : \{\}\)/);
    expect(WORKER).toMatch(/photoLearnAgreed\(env, user\.id\)/);
  });
});

describe('스키마', () => {
  test('collection_posts 에 updated_at 자동 갱신이 붙는다', () => {
    // 없으면 동의를 켜도 updated_at 이 그대로라 워터마크가 영영 그 행을 못 본다
    expect(SQL).toMatch(/CREATE TRIGGER trg_collection_posts_updated_at/);
    expect(SQL).toMatch(/BEFORE UPDATE ON collection_posts/);
  });

  test('동의 컬럼은 NULL 을 허용한다 — 아직 묻지 않은 옛 글', () => {
    expect(SQL).toMatch(/ALTER TABLE collection_posts ADD COLUMN IF NOT EXISTS consent_training BOOLEAN;/);
    expect(SQL).toMatch(/ALTER TABLE generations\s+ADD COLUMN IF NOT EXISTS consent_training BOOLEAN;/);
  });
});

describe('수집 워커가 동의를 실제로 본다', () => {
  const INGEST = read('workers/dataset-api/src/ingest.js');

  test('true 인 행만 넣는다', () => {
    expect(INGEST).toMatch(/consent_training === true/);
  });

  test('동의를 내린 행은 이미 넣은 샘플을 지운다', () => {
    expect(INGEST).toMatch(/consent_training !== true/);
    // 2026-12-09: 줄마다 한 번이 아니라 id 를 묶어 지운다 (같은 시각 묶음이 클 때 — dataset-ingest-paging.test.js)
    expect(INGEST).toMatch(/const ids = drop\.slice\(i, i \+ ID_CHUNK\)\.map\(\(r\) => r\.id\);/);
    expect(INGEST).toMatch(/remove\(env, `dataset_samples\?src_table=eq\.\$\{table\}&src_id=in\.\(\$\{ids\.join\(','\)\}\)`\)/);
  });
});
