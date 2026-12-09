/**
 * Supabase REST · Storage 최소 헬퍼 (service_role).
 *
 * 이 워커는 RLS 를 지나친다. 그래서 **읽고 쓰는 표를 여기 한 곳으로 모은다** —
 * 어떤 권한으로 무엇을 건드리는지 한눈에 보이게.
 */

function headers(env, extra = {}) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

/** PostgREST 질의. path 는 'collection_posts?select=*&limit=10' 처럼 표 이름부터. */
export async function select(env, path) {
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, { headers: headers(env) });
  if (!res.ok) throw new Error(`select ${path.split('?')[0]} ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

/** 기본키 충돌은 합친다 (merge-duplicates). 빈 배열이면 아무것도 보내지 않는다. */
export async function upsert(env, table, rows, onConflict = '') {
  if (!rows.length) return 0;
  const q = onConflict ? `?on_conflict=${onConflict}` : '';
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/${table}${q}`, {
    method: 'POST',
    headers: headers(env, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify(rows),
  });
  if (!res.ok) throw new Error(`upsert ${table} ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return rows.length;
}

/** 조건에 맞는 행을 골라 몇 칸만 고친다 (PATCH). */
export async function patch(env, path, values) {
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    method: 'PATCH',
    headers: headers(env, { Prefer: 'return=minimal' }),
    body: JSON.stringify(values),
  });
  if (!res.ok) throw new Error(`patch ${path.split('?')[0]} ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

/** 조건에 맞는 행 수 — 본문 없이 (HEAD · count=exact). 표가 없으면(404) 메시지에 PGRST205 를 싣는다 */
export async function count(env, path) {
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, { method: 'HEAD', headers: headers(env, { Prefer: 'count=exact' }) });
  if (!res.ok) throw new Error(`count ${path.split('?')[0]} ${res.status}${res.status === 404 ? ' PGRST205' : ''}`);
  const m = /\/(\d+)$/.exec(res.headers.get('content-range') || '');
  return m ? Number(m[1]) : 0;
}

export async function remove(env, path) {
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    method: 'DELETE',
    headers: headers(env, { Prefer: 'return=minimal' }),
  });
  if (!res.ok) throw new Error(`delete ${path.split('?')[0]} ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

/** 조건에 맞는 행을 지우고 지운 행을 돌려준다 — 몇 줄 지웠는지 센다 (2026-12-10, 정리 단계 cleanup.js). path 에 select= 로 칸을 줄인다 */
export async function removeReturning(env, path) {
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    method: 'DELETE',
    headers: headers(env, { Prefer: 'return=representation' }),
  });
  if (!res.ok) throw new Error(`delete ${path.split('?')[0]} ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const rows = await res.json();
  return Array.isArray(rows) ? rows : [];
}

/** 비공개 버킷에 올린다. 같은 경로면 덮어쓴다 (x-upsert). */
export async function putObject(env, bucket, objectPath, body, contentType) {
  const res = await fetch(`${env.SUPABASE_URL}/storage/v1/object/${bucket}/${objectPath}`, {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': contentType,
      'x-upsert': 'true',
    },
    body,
  });
  if (!res.ok) throw new Error(`storage ${bucket}/${objectPath} ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return `${bucket}/${objectPath}`;
}

/** 비공개 버킷에서 여러 경로를 지운다 (2026-10-28, 간편 플래너에서 지운 사진 — planner.js). */
export async function removeObjects(env, bucket, paths) {
  const list = [...new Set((paths || []).filter((p) => typeof p === 'string' && p))];
  if (!list.length) return 0;
  const res = await fetch(`${env.SUPABASE_URL}/storage/v1/object/${bucket}`, {
    method: 'DELETE',
    headers: headers(env),
    body: JSON.stringify({ prefixes: list }),
  });
  if (!res.ok) throw new Error(`storage delete ${bucket} ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return list.length;
}

/**
 * 한 버킷의 경로 여러 개를 한 번에 서명한다 (2026-10-26, 내보내기 — storage-urls.js).
 * @returns {Promise<Map<string,string>>} path → 절대 URL. 그 경로만 실패하면 빠진다.
 */
export async function createSignedUrls(env, bucket, paths, expiresIn) {
  const unique = [...new Set((paths || []).filter((p) => typeof p === 'string' && p))];
  const out = new Map();
  if (!unique.length) return out;
  const res = await fetch(`${env.SUPABASE_URL}/storage/v1/object/sign/${bucket}`, {
    method: 'POST',
    headers: headers(env),
    body: JSON.stringify({ expiresIn, paths: unique }),
  });
  if (!res.ok) throw new Error(`sign ${bucket} ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const rows = await res.json();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || row.error || !row.signedURL) continue;
    // signedURL 은 storage/v1 기준 상대 경로 ('/object/sign/<bucket>/<path>?token=…')
    out.set(row.path, `${env.SUPABASE_URL}/storage/v1/${String(row.signedURL).replace(/^\/+/, '')}`);
  }
  return out;
}

/** 사용자 토큰 → 사용자. 관리자 확인은 is_admin() (RLS 우회 SECURITY DEFINER) 에 맡긴다. */
export async function verifyAdmin(request, env) {
  const m = (request.headers.get('Authorization') || '').match(/^Bearer\s+(.+)$/i);
  if (!m) return { ok: false, status: 401, error: '로그인이 필요합니다' };

  const who = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${m[1]}` },
  });
  if (!who.ok) return { ok: false, status: 401, error: '로그인이 만료되었습니다' };
  const user = await who.json();
  if (!user || !user.id) return { ok: false, status: 401, error: '로그인이 필요합니다' };

  // 관리자 판별은 사용자 토큰으로 묻는다 — service_role 로 물으면 누구나 관리자가 된다
  const rpc = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/is_admin`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${m[1]}`, 'Content-Type': 'application/json' },
    body: '{}',
  });
  const isAdmin = rpc.ok && (await rpc.json()) === true;
  if (!isAdmin) return { ok: false, status: 403, error: '관리자만 실행할 수 있습니다' };
  return { ok: true, user: { id: user.id, email: user.email } };
}
