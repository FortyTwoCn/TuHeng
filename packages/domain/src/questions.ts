import {
  BankQuestionInput,
  PendingQuestionInput,
  QuestionDraftInput,
  type QuestionVisibility,
} from '@tuheng/contracts';
import { auditDrawing, formatGeometryError } from '@tuheng/geometry-core';
import { editableQuestion, questionBankScope, visibleQuestion } from './question-access';
import type { Actor, DataPort } from './entities';
import { DomainError, ensure, requireRole, audit } from './policy';
import { bindUploadedAssets, questionScope } from './resource-context';
import { scopedKnowledge } from './question-taxonomy';

export async function createQuestion(
  db: DataPort,
  a: Actor,
  input: unknown,
  privateSelf = false,
  questionId?: string,
  schoolId?: string | null,
  sourceVersionId?: string,
) {
  const draft = !!input && typeof input === 'object' && 'draft' in input && input.draft === true;
  const contract = privateSelf
    ? QuestionDraftInput
    : draft
      ? PendingQuestionInput
      : BankQuestionInput;
  if (!privateSelf) requireRole(a, 'TEACHER', 'SCHOOL_ADMIN', 'ADMIN');
  const parsed = contract.safeParse(input);
  if (!parsed.success) {
    const issues = parsed.error.issues.filter((i) => i.path[0] === 'answerGeometryDocument');
    if (
      !privateSelf &&
      !draft &&
      issues.length &&
      input &&
      typeof input === 'object' &&
      'confirmed' in input &&
      input.confirmed === true
    )
      throw answerAuditFailure(issues.map((issue) => formatGeometryError({ issues: [issue] })));
    throw parsed.error;
  }
  const { visibility, ...data } = parsed.data;
  if (!privateSelf && data.questionFormat === 'DRAWING' && data.answerGeometryDocument)
    data.reference.content =
      data.explanation?.summary.trim() ||
      data.reference.content.trim() ||
      '以标准编辑器参考答案图形为准';
  if (privateSelf || draft) {
    ensure(privateSelf || visibility !== 'PUBLIC', 'DRAFT_SCOPE_UNAVAILABLE');
    data.confirmed = false;
    data.reference.verified = false;
    if (privateSelf) data.reference.source = 'STUDENT';
  }
  ensure(
    data.rubric.items.every((i) => i.knowledgeIds.every((k) => data.knowledgeIds.includes(k))),
    'RUBRIC_KNOWLEDGE_MISMATCH',
  );
  return db.transaction(async (tx) => {
    const scope = await questionScope(tx, a, { questionId, schoolId, selfTest: privateSelf });
    if (
      !privateSelf &&
      data.confirmed &&
      data.questionFormat === 'DRAWING' &&
      data.answerGeometryDocument
    ) {
      const report = auditDrawing(data.answerGeometryDocument, { requireAnswer: true });
      if (!report.ok)
        throw answerAuditFailure(
          report.checks.filter((c) => c.severity === 'ERROR').map((c) => c.title + '：' + c.detail),
        );
    }
    const priorVisibility = scope.existing?.visibility;
    const nextVisibility = privateSelf
      ? 'PRIVATE'
      : scope.existing && typeof input === 'object' && input && !('visibility' in input)
        ? scope.existing.visibility
        : visibility;
    ensure(nextVisibility !== 'SCHOOL' || scope.schoolId, 'SCHOOL_REQUIRED');
    ensure(!draft || nextVisibility !== 'PUBLIC', 'DRAFT_SCOPE_UNAVAILABLE');
    ensure(!draft || !scope.existing || scope.existing.ownerId === a.id, 'QUESTION_FORBIDDEN', 403);
    ensure(
      !draft || !priorVisibility || priorVisibility === nextVisibility,
      'DRAFT_SCOPE_UNAVAILABLE',
    );
    if (priorVisibility && priorVisibility !== nextVisibility) {
      ensure(
        scope.existing?.ownerId === a.id || a.kind === 'SITE_ADMIN',
        'QUESTION_FORBIDDEN',
        403,
      );
      await tx.update('question', scope.existing!.id, { visibility: nextVisibility });
    }
    const q =
      scope.existing ??
      (await tx.create('question', {
        ownerId: a.id,
        visibility: nextVisibility,
        courseId: null,
        schoolId: scope.schoolId,
        selfTest: privateSelf,
      }));
    ensure(
      new Set(data.assetIds).size === data.assetIds.length &&
        new Set(data.reference.assetIds).size === data.reference.assetIds.length,
      'DUPLICATE_ASSETS',
    );
    const sources = data.reference.privateStemAssetIds ?? [];
    ensure(
      data.assetIds.length + sources.length <= 10 &&
        new Set([...data.assetIds, ...sources]).size === data.assetIds.length + sources.length,
      'INVALID_STEM_ASSETS',
    );
    const previous = sourceVersionId ? await tx.get('questionVersion', sourceVersionId) : null;
    let canReuseSourceFiles = true;
    ensure(!sourceVersionId || (!questionId && !privateSelf), 'INVALID_COPY_TARGET');
    if (sourceVersionId) {
      const source = previous && (await tx.get('question', previous.questionId));
      canReuseSourceFiles = !!source && editableQuestion(a, source, q.schoolId);
      ensure(
        source &&
          visibleQuestion(a, source, q.schoolId) &&
          (source.ownerId === a.id || (previous!.confirmed && previous!.reference.verified)) &&
          (source.ownerId === a.id || nextVisibility !== 'PUBLIC'),
        'QUESTION_SCOPE_FORBIDDEN',
        403,
      );
    }
    for (const id of data.knowledgeIds) {
      const knowledge = await tx.get('knowledgePoint', id);
      ensure(knowledge, 'UNKNOWN_KNOWLEDGE');
      ensure(!knowledge.schoolId || knowledge.schoolId === q.schoolId, 'KNOWLEDGE_FORBIDDEN', 403);
    }
    const previousVersions = previous
      ? [previous]
      : scope.existing
        ? await tx.list('questionVersion', { questionId: q.id })
        : [];
    const reusable = new Set(
      previousVersions.flatMap((v) => [
        ...v.assetIds,
        ...v.reference.assetIds,
        ...(canReuseSourceFiles ? (v.reference.privateStemAssetIds ?? []) : []),
      ]),
    );
    await bindUploadedAssets(
      tx,
      a,
      [
        ...new Set([
          ...data.assetIds,
          ...data.reference.assetIds,
          ...(data.reference.privateStemAssetIds ?? []),
        ]),
      ],
      {
        kind: 'QUESTION',
        schoolId: q.schoolId,
        questionId: q.id,
        selfTest: q.selfTest,
      },
      reusable,
    );
    const versions = await tx.list(
      'questionVersion',
      { questionId: q.id },
      { orderBy: 'version', desc: true, take: 1 },
    );
    const version = await tx.create('questionVersion', {
      ...data,
      questionId: q.id,
      version: (versions[0]?.version ?? 0) + 1,
      maxPoints: data.rubric.maxPoints,
      analysis: null,
    });
    await audit(tx, a, 'QUESTION_VERSION_CREATED', version.id, {
      visibility: nextVisibility,
      sourceVersionId: sourceVersionId ?? null,
      confirmed: data.confirmed,
    });
    return { ...version, visibility: nextVisibility };
  });
}
function answerAuditFailure(details: string[]) {
  return new DomainError(
    'ANSWER_GEOMETRY_AUDIT_FAILED',
    422,
    '参考答案格式审查未通过。' + details.join('；'),
    details,
  );
}
export async function disableQuestion(
  db: DataPort,
  actor: Actor,
  questionId: string,
  selectedSchoolId?: string | null,
) {
  requireRole(actor, 'TEACHER', 'SCHOOL_ADMIN', 'ADMIN');
  return db.transaction(async (tx) => {
    const question = await tx.get('question', questionId);
    const scope = await questionBankScope(
      tx,
      actor,
      selectedSchoolId ??
        (actor.kind === 'SITE_ADMIN' && question?.ownerId === actor.id
          ? question.schoolId
          : undefined),
    );
    ensure(question && editableQuestion(actor, question, scope), 'FORBIDDEN', 403);
    const updated = await tx.update('question', questionId, { active: false });
    await audit(tx, actor, 'QUESTION_DISABLED', questionId);
    return updated;
  });
}

export async function copyQuestion(
  db: DataPort,
  actor: Actor,
  versionId: string,
  visibility: Exclude<QuestionVisibility, 'PUBLIC'> = 'PRIVATE',
  selectedSchoolId?: string | null,
) {
  return db.transaction(async (tx) => {
    const schoolId = await questionBankScope(tx, actor, selectedSchoolId);
    const version = await tx.get('questionVersion', versionId);
    const source = version && (await tx.get('question', version.questionId));
    ensure(
      source &&
        visibleQuestion(actor, source, schoolId) &&
        version.confirmed &&
        version.reference.verified,
      'QUESTION_SCOPE_FORBIDDEN',
      403,
    );
    const allowed = new Set((await scopedKnowledge(tx, schoolId)).map((p) => p.id));
    const knowledgeIds = version.knowledgeIds.filter((id) => allowed.has(id));
    const rubric = {
      ...version.rubric,
      items: version.rubric.items.map((i) => ({
        ...i,
        knowledgeIds: i.knowledgeIds.filter((id) => allowed.has(id)),
      })),
    };
    return createQuestion(
      tx,
      actor,
      {
        ...version,
        ...(version.questionFormat === 'DRAWING' && !version.answerGeometryDocument
          ? { draft: true }
          : {}),
        reference: {
          ...version.reference,
          privateStemAssetIds: editableQuestion(actor, source, schoolId)
            ? version.reference.privateStemAssetIds
            : undefined,
        },
        title: version.title.slice(0, 196) + '（副本）',
        rubric,
        knowledgeIds,
        visibility,
      },
      false,
      undefined,
      schoolId,
      versionId,
    );
  });
}
