import { AssetArchiveContext, GradingRequest, GradingResult } from '@tuheng/contracts';
import { visibleQuestion, editableQuestion, questionBankScope } from './question-access';
import { scopedKnowledge } from './question-taxonomy';
export { visibleQuestionVersions as listQuestions } from './question-access';
import type { Actor, DataPort, Entities } from './entities';
import {
  ensure,
  hasRole,
  requireRole,
  attemptContext,
  requireAssignmentRecipient,
  requireAssignmentManager,
  isAssignmentReviewer,
} from './policy';
export async function visibleClasses(db: DataPort, a: Actor) {
  const grants = hasRole(a, 'TEACHER', 'TEACHING_ASSISTANT')
    ? await db.list('teachingGrant', { userId: a.id })
    : [];
  const enrollments = await db.list('enrollment', { userId: a.id });
  const ids = [...new Set([...grants, ...enrollments].map((g) => g.classId))];
  return db.list('teachingClass', { id: { in: ids } });
}
export async function listAssignments(db: DataPort, a: Actor, selectedSchoolId?: string) {
  const classes = await visibleClasses(db, a);
  const legacy = (
    await db.list(
      'assignment',
      { classId: { in: classes.map((c) => c.id) } },
      { orderBy: 'dueAt', desc: true },
    )
  ).filter(
    (v) =>
      !v.audience &&
      !v.audienceRevision &&
      (v.status === 'PUBLISHED' || hasRole(a, 'TEACHER', 'TEACHING_ASSISTANT')),
  );
  const recipientRows =
    a.kind === 'STUDENT'
      ? await db.list('assignmentRecipient', { studentId: a.id, active: true })
      : a.schoolId
        ? (await db.list('assignmentRecipient', { schoolId: a.schoolId, active: true })).filter(
            (r) => r.reviewerIds.includes(a.id),
          )
        : [];
  const assigned = recipientRows.length
    ? await db.list('assignment', {
        id: { in: [...new Set(recipientRows.map((r) => r.assignmentId))] },
      })
    : [];
  const created = hasRole(a, 'TEACHER', 'ADMIN', 'SCHOOL_ADMIN')
    ? await db.list('assignment', { creatorId: a.id })
    : [];
  const schoolId =
    a.kind === 'SCHOOL_ADMIN' ? a.schoolId : a.kind === 'SITE_ADMIN' ? selectedSchoolId : undefined;
  const managed = schoolId
    ? (await db.list('assignment', { schoolId })).filter((x) => !!x.audience)
    : [];
  return [
    ...new Map(
      [
        ...legacy,
        ...assigned,
        ...created.filter((x) => !schoolId || x.schoolId === schoolId),
        ...managed,
      ].map((v) => [v.id, v]),
    ).values(),
  ].sort((a, b) => b.dueAt.getTime() - a.dueAt.getTime());
}
function teachingQuestion(q: Entities['questionVersion']) {
  return { ...q, reference: { ...q.reference, privateStemAssetIds: undefined } };
}
function withheldReference(q: Entities['questionVersion']) {
  const payload = q.objectivePayload;
  return {
    ...q,
    reference: {
      ...q.reference,
      privateStemAssetIds: undefined,
      content: '成绩发布且教师开放后可见',
      assetIds: [],
    },
    analysis: null,
    answerGeometryDocument: null,
    explanation: null,
    objectivePayload:
      payload &&
      ('options' in payload
        ? { mode: payload.mode, options: payload.options }
        : { blanks: payload.blanks.map(({ id, label }) => ({ id, label })) }),
    geometryDocument: q.geometryDocument && {
      ...q.geometryDocument,
      constructionAnimation: undefined,
    },
  };
}
export async function assignmentDetails(
  db: DataPort,
  a: Actor,
  id: string,
  selectedSchool?: string,
) {
  const assignment = await db.get('assignment', id);
  ensure(assignment, 'NOT_FOUND', 404);
  if (a.kind === 'SITE_ADMIN' && selectedSchool) {
    const schoolId =
      assignment.schoolId ??
      (assignment.classId ? (await db.get('teachingClass', assignment.classId))?.schoolId : null);
    ensure(schoolId === selectedSchool, 'NOT_FOUND', 404);
  }
  const teacher = await isAssignmentReviewer(db, a, assignment);
  // Legacy published work has no audience object. Grant scoped school admins read access
  // to the assignment only, without reviewer permissions or authority to publish grades.
  const legacyClass =
    !assignment.audience &&
    !assignment.audienceRevision &&
    assignment.status === 'PUBLISHED' &&
    assignment.classId &&
    (a.kind === 'SCHOOL_ADMIN' || (a.kind === 'SITE_ADMIN' && selectedSchool))
      ? await db.get('teachingClass', assignment.classId)
      : null;
  const legacySchool = a.kind === 'SITE_ADMIN' ? selectedSchool : a.schoolId;
  const legacyViewer =
    legacyClass &&
    legacySchool &&
    legacyClass.schoolId === legacySchool &&
    (!assignment.schoolId || assignment.schoolId === legacySchool) &&
    (await db.get('school', legacySchool))?.active;
  const manager =
    (assignment.creatorId === a.id && hasRole(a, 'TEACHER', 'ADMIN', 'SCHOOL_ADMIN')) ||
    (!!assignment.audience &&
      !!assignment.schoolId &&
      (a.kind === 'SITE_ADMIN' ||
        (a.kind === 'SCHOOL_ADMIN' && a.schoolId === assignment.schoolId)));
  if (!teacher && !manager && !legacyViewer) await requireAssignmentRecipient(db, a, assignment);
  if (manager) await requireAssignmentManager(db, a, assignment);
  ensure(
    teacher ||
      manager ||
      legacyViewer ||
      (assignment.status === 'PUBLISHED' && new Date() >= assignment.startsAt),
    'NOT_AVAILABLE',
    403,
  );
  const draft = assignment.status === 'DRAFT';
  const draftScope = draft
    ? await questionBankScope(db, a, selectedSchool ?? assignment.schoolId ?? a.schoolId)
    : null;
  const items = await db.list('assignmentItem', { assignmentId: id }, { orderBy: 'position' });
  return {
    assignment: a.kind === 'STUDENT' ? { ...assignment, audience: undefined } : assignment,
    teacher,
    manager: manager || !!legacyViewer,
    items: await Promise.all(
      items.map(async (item) => {
        const q = await db.get('questionVersion', item.questionVersionId);
        ensure(q, 'NOT_FOUND');
        if (draft) {
          const parent = await db.get('question', q.questionId);
          ensure(parent && visibleQuestion(a, parent, draftScope), 'QUESTION_FORBIDDEN', 403);
        }
        const grantedRecipients = assignment.audienceRevision
          ? (await db.list('assignmentRecipient', { assignmentId: id, active: true }))
              .filter((r) => r.reviewerIds.includes(a.id))
              .map((r) => r.studentId)
          : null;
        const submissions = await db.list('submission', {
          itemId: item.id,
          ...(!teacher
            ? { userId: a.id }
            : grantedRecipients
              ? { userId: { in: grantedRecipients } }
              : {}),
        });
        const attempts = await db.list(
          'submissionAttempt',
          { submissionId: { in: submissions.map((s) => s.id) } },
          { orderBy: 'submittedAt', desc: true },
        );
        const allowedReference =
          teacher ||
          (manager && (await db.get('question', q.questionId))?.ownerId === a.id) ||
          (assignment.releaseAnswers &&
            attempts.some((at) => at.ownerId === a.id && at.publishedDecisionId));
        return {
          ...item,
          requiresCadAnswer: !!q.answerGeometryDocument,
          question: allowedReference ? teachingQuestion(q) : withheldReference(q),
          submissions,
          attempts,
        };
      }),
    ),
  };
}
// A practice retry inherits the original assignment's answer-release decision, even after another retry.
async function practiceReferenceReleased(
  db: DataPort,
  a: Actor,
  start: Entities['submissionAttempt'],
) {
  let attempt = start;
  const seen = new Set<string>();
  while (attempt.source === 'REVIEW' && !seen.has(attempt.id)) {
    seen.add(attempt.id);
    const link = (await db.list('reviewAttempt', { attemptId: attempt.id }))[0];
    const entry = link && (await db.get('errorBookEntry', link.entryId));
    const origin = entry?.ownerId === a.id && (await db.get('submissionAttempt', entry.attemptId));
    if (!origin || origin.ownerId !== a.id || origin.questionVersionId !== start.questionVersionId)
      return false;
    attempt = origin;
  }
  if (attempt.source === 'SELFTEST') return true;
  if (attempt.source !== 'ASSIGNMENT' || !attempt.publishedDecisionId) return false;
  const { assignment } = await attemptContext(db, a, attempt.id);
  return !!assignment?.releaseAnswers;
}
export async function viewAttempt(db: DataPort, a: Actor, id: string) {
  const { attempt, assignment } = await attemptContext(db, a, id);
  const q = await db.get('questionVersion', attempt.questionVersionId);
  ensure(q, 'NOT_FOUND');
  const teacher =
    attempt.source === 'ASSIGNMENT' && assignment
      ? await isAssignmentReviewer(db, a, assignment, attempt.ownerId)
      : false;
  const practiceReleased =
    attempt.source !== 'ASSIGNMENT' && (await practiceReferenceReleased(db, a, attempt));
  const showReference = !!(
    teacher ||
    practiceReleased ||
    (assignment?.releaseAnswers && attempt.publishedDecisionId)
  );
  const showSuggestions = teacher || practiceReleased;
  const runs = await db.list('gradingRun', { attemptId: id }, { orderBy: 'createdAt', desc: true });
  const suggestions =
    showSuggestions || (showReference && q.questionFormat !== 'DRAWING')
      ? await db.list('gradingSuggestion', { runId: { in: runs.map((r) => r.id) } })
      : [];
  const decisions = teacher
    ? await db.list('gradeDecision', { attemptId: id }, { orderBy: 'revision', desc: true })
    : attempt.publishedDecisionId
      ? [await db.get('gradeDecision', attempt.publishedDecisionId)]
      : [];
  const assets = await db.list('submissionAsset', { attemptId: id }, { orderBy: 'position' });
  return {
    attempt,
    assignment,
    teacher: !!teacher,
    showReference,
    requiresCadAnswer: !!q.answerGeometryDocument,
    question: showReference ? teachingQuestion(q) : withheldReference(q),
    assets: await db.list('storedAsset', { id: { in: assets.map((s) => s.assetId) } }),
    runs: runs.map((r) => ({
      id: r.id,
      status: r.status,
      errorCode: r.errorCode,
      createdAt: r.createdAt,
    })),
    objectiveComparison:
      showReference && q.questionFormat !== 'DRAWING'
        ? GradingResult.safeParse(suggestions.find((s) => s.runId === runs[0]?.id)?.result).data
            ?.objectiveDetails
        : undefined,
    suggestions: (showSuggestions ? suggestions : []).map((s) => {
      const result = GradingResult.parse(s.result);
      const annotations = result.geometryAnnotations ?? [];
      const cited = new Set(annotations.flatMap((annotation) => annotation.relationIds));
      // Resolve cited relations against the immutable request that produced this suggestion.
      const request = cited.size
        ? GradingRequest.safeParse(runs.find((r) => r.id === s.runId)?.request)
        : undefined;
      const relations = request?.success
        ? (request.data.geometryEvidence?.derivedRelations ?? [])
        : [];
      const members = new Map(
        relations.filter((r) => cited.has(r.id)).map((r) => [r.id, r.entityIds]),
      );
      const geometryHighlights = annotations.map((annotation) => [
        ...new Set([
          ...annotation.entityIds,
          ...annotation.relationIds.flatMap((id) => members.get(id) ?? []),
        ]),
      ]);
      return {
        id: s.id,
        runId: s.runId,
        result,
        processedAssets: s.processedAssets,
        geometryHighlights,
      };
    }),
    decisions,
    appeals: await db.list('appeal', { attemptId: id }),
  };
}
export async function listReviews(db: DataPort, a: Actor) {
  requireRole(a, 'TEACHER', 'TEACHING_ASSISTANT');
  const assignments = await listAssignments(db, a);
  const items = await db.list('assignmentItem', {
    assignmentId: { in: assignments.map((v) => v.id) },
  });
  const allSubmissions = await db.list('submission', { itemId: { in: items.map((v) => v.id) } });
  const submissions = [];
  for (const s of allSubmissions) {
    const ass = assignments.find(
      (v) => v.id === items.find((i) => i.id === s.itemId)?.assignmentId,
    );
    if (ass && (await isAssignmentReviewer(db, a, ass, s.userId))) submissions.push(s);
  }
  const attempts = await db.list(
    'submissionAttempt',
    { submissionId: { in: submissions.map((s) => s.id) } },
    { orderBy: 'submittedAt', desc: true, take: 200 },
  );
  return Promise.all(
    attempts.map(async (attempt) => {
      const question = await db.get('questionVersion', attempt.questionVersionId);
      return {
        attempt,
        question: question && teachingQuestion(question),
        owner: (await db.get('user', attempt.ownerId))?.name,
        run: (
          await db.list(
            'gradingRun',
            { attemptId: attempt.id },
            { orderBy: 'createdAt', desc: true, take: 1 },
          )
        )[0],
      };
    }),
  );
}
export async function listSelfTests(db: DataPort, a: Actor) {
  const sets = await db.list(
    'selfTestSet',
    { ownerId: a.id },
    { orderBy: 'createdAt', desc: true },
  );
  return Promise.all(
    sets.map(async (s) => ({
      ...s,
      items: await db.list('selfTestItem', { setId: s.id }, { orderBy: 'position' }),
    })),
  );
}
export async function listErrors(db: DataPort, a: Actor) {
  const entries = await db.list(
    'errorBookEntry',
    { ownerId: a.id, archived: false },
    { orderBy: 'createdAt', desc: true },
  );
  return Promise.all(
    entries.map(async (e) => {
      const q = await db.get('questionVersion', e.questionVersionId);
      return {
        ...e,
        question: q && withheldReference(q),
        attempt: await db.get('submissionAttempt', e.attemptId),
        reviews: await db.list('reviewAttempt', { entryId: e.id }),
      };
    }),
  );
}
export async function mastery(db: DataPort, a: Actor) {
  const evidence = await db.list('knowledgeEvidence', { ownerId: a.id });
  const attempts = await db.list('submissionAttempt', {
    ownerId: a.id,
    publishedDecisionId: { not: null },
  });
  const active = new Set(attempts.map((at) => at.publishedDecisionId));
  const current = evidence.filter((e) => active.has(e.decisionId));
  const knowledge = await scopedKnowledge(db, a.schoolId ?? null);
  return knowledge.map((k) => {
    const rows = current.filter((e) => e.knowledgeId === k.id);
    return {
      ...k,
      earned: rows.reduce((s, e) => s + e.earned, 0),
      possible: rows.reduce((s, e) => s + e.possible, 0),
      evidenceCount: rows.length,
    };
  });
}
export async function canReadAsset(
  db: DataPort,
  a: Actor,
  id: string,
  selectedSchoolId?: string | null,
): Promise<Entities['storedAsset']> {
  const asset = await db.get('storedAsset', id);
  ensure(asset, 'NOT_FOUND', 404);
  ensure(
    asset.purpose !== 'AVATAR' && ['STAGED', 'ARCHIVING', 'ARCHIVED'].includes(asset.state),
    'ASSET_FORBIDDEN',
    403,
  );
  const context = asset.storageContext ? AssetArchiveContext.parse(asset.storageContext) : null;
  if (context?.kind === 'GRADING_PROCESSED' && asset.parentId) {
    await attemptContext(db, a, context.attemptId);
    await canReadAsset(db, a, asset.parentId);
    return asset;
  }
  if (
    asset.ownerId === a.id &&
    (a.kind === 'SITE_ADMIN'
      ? selectedSchoolId === undefined ||
        !asset.storageSchoolId ||
        asset.storageSchoolId === selectedSchoolId
      : asset.storageSchoolId === (a.schoolId ?? null))
  ) {
    if (asset.state === 'STAGED') {
      const session =
        asset.uploadSessionId && (await db.get('assetUploadSession', asset.uploadSessionId));
      ensure(
        session && !session.cancelledAt && session.expiresAt > new Date(),
        'ASSET_UNAVAILABLE',
        409,
      );
    }
    return asset;
  }
  const submissionRefs = await db.list('submissionAsset', { assetId: id });
  for (const ref of submissionRefs) {
    try {
      await attemptContext(db, a, ref.attemptId, true);
      return asset;
    } catch {
      /* test other permitted references */
    }
  }
  const questions = context?.kind === 'QUESTION' ? await db.questionVersionsUsingAsset(id) : [];
  for (const q of questions) {
    const stem = q.assetIds.includes(id),
      reference = q.reference.assetIds.includes(id);
    const source = q.reference.privateStemAssetIds?.includes(id);
    if (!stem && !reference && !source) continue;
    const owner = await db.get('question', q.questionId);
    if (
      owner?.ownerId === a.id &&
      (a.kind === 'SITE_ADMIN'
        ? selectedSchoolId === undefined || !owner.schoolId || owner.schoolId === selectedSchoolId
        : owner.schoolId === (a.schoolId ?? null))
    )
      return asset;
    if (
      owner &&
      q.confirmed &&
      q.reference.verified &&
      hasRole(a, 'TEACHER', 'SCHOOL_ADMIN', 'ADMIN')
    ) {
      const schoolId = await questionBankScope(db, a, selectedSchoolId);
      if (
        (stem && visibleQuestion(a, owner, schoolId)) ||
        ((reference || source) && editableQuestion(a, owner, schoolId))
      )
        return asset;
    }
    if (!stem && !reference) continue;
    const items = await db.list('assignmentItem', { questionVersionId: q.id });
    for (const item of items) {
      const ass = await db.get('assignment', item.assignmentId);
      if (ass?.status !== 'PUBLISHED') continue;
      const grant = await isAssignmentReviewer(db, a, ass);
      if (grant) return asset;
      let enrolled = false;
      try {
        await requireAssignmentRecipient(db, a, ass);
        enrolled = true;
      } catch {
        /* other assigned references may authorize this asset */
      }
      if (enrolled && new Date() >= ass.startsAt) {
        if (stem) return asset;
        if (ass.releaseAnswers) {
          const s = (await db.list('submission', { userId: a.id, itemId: item.id }))[0];
          if (
            s &&
            (
              await db.list('submissionAttempt', {
                submissionId: s.id,
                publishedDecisionId: { not: null },
              })
            ).length
          )
            return asset;
        }
      }
    }
  }
  ensure(false, 'ASSET_FORBIDDEN', 403);
}
