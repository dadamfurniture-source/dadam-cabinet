/**
 * 고객 앱 「내 프로젝트」의 확인서 — 로그인한 고객이 링크 없이 연다 (2026-12-05 리허설 F17 「내 프로젝트를 눌러도 열리는 것이 없음」)
 *
 *   POST /me/confirmations/:id           { pin? }                                → 확인서 본문 (공개 확인서와 같은 본문 · PIN · 잠금 · 첫 열람 일지)
 *   POST /me/confirmations/:id/decide    { decision: 'approved', signer_name, pin? } → 답 (공개 확인서 답과 같은 확인 · 알림 · 일지)
 *
 * 그 확인서의 설계 → 프로젝트 → 고객 줄의 user_id 가 나일 때만 (아니면 404 — 있는지도 알리지 않는다).
 * 휴지통에 넣은 프로젝트(DB 0096)는 고객에게 없는 것이다. 「수정 요청」은 없다 — 고칠 것은 업체에 직접 (F13, 서버 422 change_by_contact).
 */
import { NotFoundError, selectOne } from './supabase.js';
import { liveProjects } from './project-live.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 내 확인서 한 장 — design_documents 줄 전체 (공개 확인서 길 openDocument 에 그대로 넘긴다) */
export async function myConfirmation(env, { user, params }) {
  const missing = () => new NotFoundError('확인서를 찾을 수 없습니다');
  const id = String((params && params.id) || '');
  if (!user || !user.id || !UUID_RE.test(id)) throw missing();
  const doc = await selectOne(env, 'design_documents', { id: `eq.${id}`, select: '*' });
  if (!doc || doc.doc_type !== 'customer_confirmation' || !UUID_RE.test(String(doc.design_id || ''))) throw missing();
  const design = await selectOne(env, 'designs', { id: `eq.${doc.design_id}`, select: 'id,company_id,project_id' });
  if (!design || !UUID_RE.test(String(design.project_id || ''))) throw missing();
  const project = await selectOne(env, 'projects', {
    id: `eq.${design.project_id}`,
    ...(await liveProjects(env)),
    select: 'id,company_id,customer_id',
  });
  if (!project || project.company_id !== design.company_id || !project.customer_id) throw missing();
  const customer = await selectOne(env, 'customers', { id: `eq.${project.customer_id}`, select: 'id,user_id' });
  if (!customer || customer.user_id !== user.id) throw missing();
  return doc;
}
