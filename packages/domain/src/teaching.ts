import { Rubric, type AudienceSelection } from '@tuheng/contracts';
import { resolveAudience, freezeAssignmentAudience, teachingScope } from './audience';
import { questionBankScope, visibleQuestion } from './question-access';
import type { Actor, DataPort } from './entities';
import { ensure, requireRole, requireClass, requireAssignmentManager, audit } from './policy';
export { createQuestion, copyQuestion, disableQuestion } from './questions';

async function requireAssignableVersions(
  tx: DataPort,
  a: Actor,
  schoolId: string | null,
  ids: string[],
) {
  for (const id of ids) {
    const v = await tx.get('questionVersion', id);
    ensure(v, 'QUESTION_NOT_FOUND');
    const q = await tx.get('question', v.questionId);
    ensure(q && visibleQuestion(a, q, schoolId), 'QUESTION_FORBIDDEN', 403);
    Rubric.parse(v.rubric);
    ensure(v.confirmed && v.reference.verified, 'QUESTION_NOT_CONFIRMED');
  }
}
export async function createAssignment(
  db: DataPort,
  a: Actor,
  input: {
    title: string;
    classId?: string;
    audience?: AudienceSelection;
    rosterVersion?: number;
    reviewerIds?: string[];
    reviewerAssignments?: import('@tuheng/contracts').ReviewerAssignment[];
    questionVersionIds: string[];
    startsAt: Date;
    dueAt: Date;
    allowLate: boolean;
    maxAttempts: number;
    releaseAnswers: boolean;
  },
) {
  requireRole(a, 'TEACHER', 'SCHOOL_ADMIN', 'ADMIN');
  let audience = input.audience;
  if (!audience && a.schoolId && input.classId)
    audience = {
      version: 1,
      schoolId: a.schoolId,
      include: { allEligibleInScope: false, classIds: [input.classId], studentIds: [] },
      exclude: { studentIds: [] },
    };
  const resolved = audience ? await resolveAudience(db, a, audience) : null;
  if (resolved && input.classId) {
    const { classes } = await teachingScope(db, a, resolved.selection.schoolId);
    ensure(
      classes.some((c) => c.id === input.classId),
      'CLASS_FORBIDDEN',
      403,
    );
  }
  if (!resolved) {
    ensure(input.classId, 'AUDIENCE_REQUIRED');
    await requireClass(db, a, input.classId, true);
  }
  if (resolved && input.rosterVersion !== undefined)
    ensure(resolved.rosterVersion === input.rosterVersion, 'AUDIENCE_PREVIEW_STALE', 409);
  ensure(input.dueAt > input.startsAt, 'INVALID_DATES');
  ensure(input.questionVersionIds.length > 0, 'EMPTY_ASSIGNMENT');
  return db.transaction(async (tx) => {
    const schoolId = await questionBankScope(tx, a, resolved?.selection.schoolId ?? a.schoolId);
    await requireAssignableVersions(tx, a, schoolId, input.questionVersionIds);
    const { questionVersionIds, reviewerIds } = input;
    const data = {
      title: input.title,
      classId: input.classId ?? null,
      startsAt: input.startsAt,
      dueAt: input.dueAt,
      allowLate: input.allowLate,
      maxAttempts: input.maxAttempts,
      releaseAnswers: input.releaseAnswers,
    };
    const assignment = await tx.create('assignment', {
      ...data,
      creatorId: a.id,
      status: 'DRAFT',
      ...(resolved
        ? {
            schoolId: resolved.selection.schoolId,
            audience: {
              ...resolved.selection,
              reviewerIds: a.kind === 'TEACHER' ? [a.id] : (reviewerIds ?? []),
              reviewerAssignments: input.reviewerAssignments ?? [],
              rosterVersion: resolved.rosterVersion,
            },
          }
        : {}),
    });
    for (const [position, id] of questionVersionIds.entries())
      await tx.create('assignmentItem', {
        assignmentId: assignment.id,
        questionVersionId: id,
        position,
      });
    await audit(tx, a, 'ASSIGNMENT_CREATED', assignment.id);
    return assignment;
  });
}
export async function publishAssignment(
  db: DataPort,
  a: Actor,
  id: string,
  rosterVersion?: number,
) {
  requireRole(a, 'TEACHER', 'SCHOOL_ADMIN', 'ADMIN');
  return db.transaction(async (tx) => {
    const ass = await tx.get('assignment', id);
    ensure(ass, 'NOT_FOUND', 404);
    await requireAssignmentManager(tx, a, ass);
    ensure(ass.status === 'DRAFT', 'ALREADY_PUBLISHED');
    const items = await tx.list('assignmentItem', { assignmentId: id });
    ensure(items.length, 'EMPTY_ASSIGNMENT');
    const creator = ass.creatorId === a.id ? a : await tx.get('user', ass.creatorId);
    ensure(
      creator && (!('active' in creator) || creator.active),
      'ASSIGNMENT_CREATOR_DISABLED',
      403,
    );
    const schoolId = await questionBankScope(tx, creator, ass.schoolId ?? creator.schoolId);
    await requireAssignableVersions(
      tx,
      creator,
      schoolId,
      items.map((i) => i.questionVersionId),
    );
    if (ass.audience) await freezeAssignmentAudience(tx, a, ass, rosterVersion);
    if (ass.classId) {
      const cls = await tx.get('teachingClass', ass.classId);
      const offering = cls && (await tx.get('courseOffering', cls.offeringId));
      const course = offering && (await tx.get('course', offering.courseId));
      ensure(
        cls && !cls.archived && !offering?.archived && !course?.archived,
        'CATALOG_ARCHIVED',
        409,
      );
    }
    await tx.update('assignment', id, { status: 'PUBLISHED' });
    await audit(tx, a, 'ASSIGNMENT_PUBLISHED', id);
    return { id };
  });
}
