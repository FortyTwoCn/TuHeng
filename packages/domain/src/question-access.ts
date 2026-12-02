import type { Actor, DataPort, Entities } from './entities';
import { requireSchoolScope } from './identity';
import { ensure, hasRole, requireRole } from './policy';

export async function questionBankScope(db: DataPort, a: Actor, selectedSchoolId?: string | null) {
  requireRole(a, 'TEACHER', 'SCHOOL_ADMIN', 'ADMIN');
  ensure(
    !a.onboarding &&
      (!a.realm || a.realm === 'STAFF') &&
      (!a.kind || ['SITE_ADMIN', 'SCHOOL_ADMIN', 'TEACHER'].includes(a.kind)),
    'FORBIDDEN',
    403,
  );
  const schoolId = selectedSchoolId === undefined ? (a.schoolId ?? null) : selectedSchoolId;
  if (schoolId) {
    requireSchoolScope(a, schoolId);
    ensure((await db.get('school', schoolId))?.active, 'SCHOOL_DISABLED', 403);
  } else ensure(!a.schoolId, 'SCHOOL_FORBIDDEN', 403);
  return schoolId;
}

/** Call with an authorized, active school context (or platform context for a site admin). */
export function visibleQuestion(a: Actor, q: Entities['question'], schoolId: string | null) {
  if (!q.active || q.selfTest || !hasRole(a, 'TEACHER', 'SCHOOL_ADMIN', 'ADMIN')) return false;
  if (q.visibility === 'PRIVATE')
    return q.ownerId === a.id && (!q.schoolId || q.schoolId === schoolId);
  if (q.visibility === 'SCHOOL') return !!schoolId && q.schoolId === schoolId;
  return q.visibility === 'PUBLIC' && (!!schoolId || a.kind === 'SITE_ADMIN');
}
export function editableQuestion(a: Actor, q: Entities['question'], schoolId: string | null) {
  return (
    visibleQuestion(a, q, schoolId) &&
    (q.ownerId === a.id ||
      (q.visibility !== 'PRIVATE' && a.kind === 'SITE_ADMIN') ||
      (q.visibility === 'SCHOOL' && a.kind === 'SCHOOL_ADMIN'))
  );
}

export async function visibleQuestionVersions(
  db: DataPort,
  a: Actor,
  selectedSchoolId?: string | null,
) {
  const schoolId = await questionBankScope(db, a, selectedSchoolId);
  const base = { active: true, selfTest: false };
  const groups = await Promise.all([
    db.list('question', { ...base, visibility: 'PRIVATE', ownerId: a.id }, { take: null }),
    schoolId
      ? db.list('question', { ...base, visibility: 'SCHOOL', schoolId }, { take: null })
      : [],
    db.list('question', { ...base, visibility: 'PUBLIC' }, { take: null }),
  ]);
  const parents = new Map(
    groups
      .flat()
      .filter((q) => visibleQuestion(a, q, schoolId))
      .map((q) => [q.id, q]),
  );
  const versions = await db.list(
    'questionVersion',
    { questionId: { in: [...parents.keys()] } },
    { orderBy: 'createdAt', desc: true, take: null },
  );
  return versions.flatMap((v) => {
    const q = parents.get(v.questionId)!;
    if ((!v.confirmed || !v.reference.verified) && q.ownerId !== a.id) return [];
    const canEdit = editableQuestion(a, q, schoolId);
    return [
      {
        ...v,
        reference: canEdit ? v.reference : { ...v.reference, privateStemAssetIds: undefined },
        visibility: q.visibility,
        ownerId: q.ownerId,
        schoolId: q.schoolId,
        canEdit,
      },
    ];
  });
}
