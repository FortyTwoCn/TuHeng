import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { database as db } from '@tuheng/database';
import * as bank from '@tuheng/domain';
import {
  GradingRequest,
  GradingResult,
  QuestionInput,
  QuestionVisibility,
} from '@tuheng/contracts';
import { uploadAsset } from '@tuheng/infrastructure';
import { organizationActor as asActor, organizationScenario } from '../organization-m17-fixture';
import { choice, fill, drawingPair, questionFields } from '../question-bank-fixture';

let home: Awaited<ReturnType<typeof organizationScenario>>, away: typeof home;
beforeAll(async () => {
  home = await organizationScenario();
  away = await organizationScenario();
  await db.create('enrollment', { userId: home.li.id, classId: home.privateClass.id });
});
const assignment = (classId: string, version: string) => ({
  classId,
  title: '题库作业',
  questionVersionIds: [version],
  startsAt: new Date(0),
  dueAt: new Date(Date.now() + 86400000),
  maxAttempts: 3,
  releaseAnswers: true,
  allowLate: false,
});
describe.sequential('题库作用域、不可变作答与确定性复核', () => {
  it('checks visibility, edit, disable, assignment selection and stem attachment for each role and school', async () => {
    const owner = asActor(home.teacher),
      root = asActor(home.seed);
    const actors = [
      { actor: owner, local: true, own: true, admin: false, site: false },
      { actor: asActor(home.peer), local: true, own: false, admin: false, site: false },
      { actor: asActor(home.admin), local: true, own: false, admin: true, site: false },
      { actor: asActor(away.teacher), local: false, own: false, admin: false, site: false },
      { actor: asActor(away.admin), local: false, own: false, admin: true, site: false },
      { actor: root, local: true, own: false, admin: false, site: true },
      { actor: root, local: false, own: false, admin: false, site: true },
    ];
    const file = { name: 'stem.png', bytes: await readFile('tests/samples/projection.png') };
    for (const visibility of QuestionVisibility.options) {
      const asset = await uploadAsset(owner, { file, target: { kind: 'QUESTION' } });
      const q = await bank.createQuestion(
        db,
        owner,
        questionFields({ ...drawingPair(), visibility, assetIds: [asset.id] }),
      );
      for (const { actor, local, own, admin, site } of actors) {
        const schoolId = local ? home.school.id : away.school.id;
        const visible = own || visibility === 'PUBLIC' || (visibility === 'SCHOOL' && local);
        const editable =
          own ||
          (visibility === 'SCHOOL' && local && (admin || site)) ||
          (visibility === 'PUBLIC' && site);
        const classId = local
          ? actor.id === home.peer.id
            ? home.privateClass.id
            : home.first.id
          : away.first.id;
        const args = {
          ...assignment(classId, q.id),
          audience: {
            version: 1 as const,
            schoolId,
            include: { allEligibleInScope: false, classIds: [classId], studentIds: [] },
            exclude: { studentIds: [] },
          },
        };
        expect((await bank.listQuestions(db, actor, schoolId)).some((v) => v.id === q.id)).toBe(
          visible,
        );
        if (visible) {
          await expect(bank.createAssignment(db, actor, args)).resolves.toHaveProperty('id');
          await expect(bank.canReadAsset(db, actor, asset.id, schoolId)).resolves.toHaveProperty(
            'id',
            asset.id,
          );
          if (!own) {
            const copy = await bank.copyQuestion(db, actor, q.id, 'PRIVATE', schoolId);
            expect(copy.assetIds).toEqual([asset.id]);
            expect(await db.get('question', copy.questionId)).toMatchObject({
              ownerId: actor.id,
              schoolId,
              visibility: 'PRIVATE',
            });
          }
        } else {
          await expect(bank.createAssignment(db, actor, args)).rejects.toMatchObject({
            status: 403,
          });
          await expect(
            bank.copyQuestion(db, actor, q.id, 'PRIVATE', schoolId),
          ).rejects.toMatchObject({ status: 403 });
        }
        if (!visible)
          await expect(bank.canReadAsset(db, actor, asset.id, schoolId)).rejects.toMatchObject({
            status: 403,
          });
        const fresh = await bank.createQuestion(
          db,
          owner,
          questionFields({ ...drawingPair(), visibility }),
        );
        const edit = bank.createQuestion(
          db,
          actor,
          { ...q, title: '新版本' },
          false,
          q.questionId,
          schoolId,
        );
        if (editable) {
          await expect(edit).resolves.toHaveProperty('questionId', q.questionId);
          await expect(
            bank.disableQuestion(db, actor, fresh.questionId, schoolId),
          ).resolves.toMatchObject({ active: false });
        } else {
          await expect(edit).rejects.toMatchObject({ status: 403 });
          await expect(
            bank.disableQuestion(db, actor, fresh.questionId, schoolId),
          ).rejects.toMatchObject({ status: 403 });
        }
      }
      await expect(bank.listQuestions(db, asActor(home.li))).rejects.toMatchObject({ status: 403 });
      await expect(bank.canReadAsset(db, asActor(home.li), asset.id)).rejects.toMatchObject({
        status: 403,
      });
    }
    const sharedStem = await uploadAsset(owner, { file, target: { kind: 'QUESTION' } });
    const shared = await bank.createQuestion(
      db,
      owner,
      questionFields({ ...drawingPair(), visibility: 'SCHOOL', assetIds: [sharedStem.id] }),
    );
    const pending = await bank.createAssignment(
      db,
      asActor(home.peer),
      assignment(home.privateClass.id, shared.id),
    );
    await bank.createQuestion(
      db,
      owner,
      { ...shared, visibility: 'PRIVATE' },
      false,
      shared.questionId,
    );
    await expect(bank.assignmentDetails(db, asActor(home.peer), pending.id)).rejects.toMatchObject({
      status: 403,
    });
    await expect(bank.publishAssignment(db, asActor(home.peer), pending.id)).rejects.toMatchObject({
      status: 403,
    });
    await expect(bank.canReadAsset(db, asActor(home.peer), sharedStem.id)).rejects.toMatchObject({
      status: 403,
    });
    const unconfirmed = questionFields({ confirmed: false });
    await expect(bank.createQuestion(db, owner, unconfirmed)).rejects.toThrow();
    const draft = await bank.createQuestion(db, owner, { ...unconfirmed, draft: true });
    await expect(
      bank.createAssignment(db, owner, assignment(home.first.id, draft.id)),
    ).rejects.toThrow('QUESTION_NOT_CONFIRMED');
    await db.update('school', away.school.id, { active: false });
    try {
      await expect(bank.listQuestions(db, asActor(away.teacher))).rejects.toMatchObject({
        status: 403,
      });
    } finally {
      await db.update('school', away.school.id, { active: true });
    }
  });
  it('creates scoped taxonomy by ID or title, serializes duplicates, validates knowledge on versions and audits changes', async () => {
    const teacher = asActor(home.teacher),
      root = asActor(home.seed);
    const title = crypto.randomUUID(),
      global = await bank.createQuestionTaxonomy(db, root, { kind: 'chapter', title });
    const chapter = await bank.createQuestionTaxonomy(db, teacher, {
      kind: 'chapter',
      title: '本校章节',
    });
    const kw = { kind: 'knowledge', title: '形体', chapterId: chapter.id };
    const results = await Promise.allSettled([
      bank.createQuestionTaxonomy(db, teacher, kw),
      bank.createQuestionTaxonomy(db, asActor(home.admin), kw),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((r) => r.status === 'rejected')?.reason).toMatchObject({ status: 409 });
    const knowledge = await bank.createQuestionTaxonomy(db, teacher, {
      kind: 'knowledge',
      title: '曲线',
      chapter: title,
    });
    await expect(
      bank.createQuestionTaxonomy(db, root, { kind: 'chapter', title: ' ' + title + ' ' }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(bank.createQuestionTaxonomy(db, asActor(away.teacher), kw)).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      bank.createQuestionTaxonomy(db, teacher, { kind: 'chapter', title: '全站', schoolId: null }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      bank.createQuestionTaxonomy(db, teacher, { kind: 'chapter', title: ' ' }),
    ).rejects.toThrow();
    const ours = await bank.listQuestionTaxonomy(db, teacher),
      theirs = await bank.listQuestionTaxonomy(db, asActor(away.teacher));
    expect(ours.knowledgePoints.find((p) => p.id === knowledge.id)?.questionChapter?.id).toBe(
      global.id,
    );
    expect(theirs.chapters.some((c) => c.id === chapter.id)).toBe(false);
    expect(theirs.chapters.some((c) => c.id === global.id)).toBe(true);
    expect(theirs.knowledgePoints.some((p) => p.id === knowledge.id)).toBe(false);
    await expect(
      bank.createQuestion(
        db,
        asActor(away.teacher),
        questionFields({ ...drawingPair(), knowledgeIds: ['point', knowledge.id] }),
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(
      await db.list('auditLog', { resourceId: knowledge.id, action: 'QUESTION_KNOWLEDGE_CREATED' }),
    ).toHaveLength(1);
  });
  it.each([
    ['CHOICE', choice, ['B']],
    ['FILL_BLANK', fill, { width: '0.31', view: 'H', axis: 'x' }],
  ] as const)(
    'keeps %s suggestions isolated until human review and answer release',
    async (format, payload, answer) => {
      const owner = asActor(home.teacher),
        student = asActor(home.li);
      const q = await bank.createQuestion(
        db,
        owner,
        questionFields({
          questionFormat: format,
          objectivePayload: payload,
          explanation: { summary: '解析文本', steps: [] },
        }),
      );
      const ass = await bank.createAssignment(db, owner, assignment(home.first.id, q.id));
      await bank.publishAssignment(db, owner, ass.id);
      const [item] = await db.list('assignmentItem', { assignmentId: ass.id });
      const draft = await bank.saveDraft(db, student, item.id, [], undefined, answer);
      expect(draft.draftObjectiveAnswer).toEqual(answer);
      expect(
        JSON.stringify((await bank.assignmentDetails(db, student, ass.id)).items[0].question),
      ).not.toMatch(/correctKeys|acceptedAnswers|解析文本/);
      const input = {
        itemId: item.id,
        assetIds: [],
        objectiveAnswer: answer,
        idempotencyKey: crypto.randomUUID(),
      };
      const [at, retry] = await Promise.all([
        bank.submitAnswer(db, student, input),
        bank.submitAnswer(db, student, input),
      ]);
      expect(at.id).toBe(retry.id);
      expect(at.objectiveAnswer).toEqual(answer);
      expect(at.publishedDecisionId).toBeNull();
      const [run] = await db.list('gradingRun', { attemptId: at.id });
      expect(await db.list('aIInvocation', { runId: run.id })).toHaveLength(0);
      expect(await db.list('outboxEvent', { runId: run.id })).toHaveLength(0);
      const review = await bank.viewAttempt(db, owner, at.id),
        suggestion = GradingResult.parse(review.suggestions[0].result);
      expect(suggestion.totalPoints).toBe(format === 'CHOICE' ? 100 : 67);
      expect(suggestion.objectiveDetails?.length).toBe(format === 'CHOICE' ? 2 : 3);
      const pending = await bank.viewAttempt(db, student, at.id);
      expect(pending.suggestions).toHaveLength(0);
      expect(pending.objectiveComparison).toBeUndefined();
      expect(await db.list('gradeDecision', { attemptId: at.id })).toHaveLength(0);
      const entry = await bank.collectError(db, student, at.id);
      const practice = await bank.submitAnswer(db, student, {
        ...input,
        itemId: undefined,
        reviewEntryId: entry.id,
        idempotencyKey: crypto.randomUUID(),
      });
      expect((await bank.viewAttempt(db, student, practice.id)).suggestions).toHaveLength(0);
      const decision = await bank.reviewGrade(db, owner, {
        attemptId: at.id,
        items: suggestion.items,
        feedback: '已核验',
        annotations: [],
      });
      await bank.publishGrade(db, owner, decision.id);
      const released = await bank.viewAttempt(db, student, at.id);
      expect(released.question.objectivePayload).toEqual(payload);
      expect(released.objectiveComparison).toEqual(suggestion.objectiveDetails);
      await db.update('assignment', ass.id, { releaseAnswers: false });
      const withheld = await bank.viewAttempt(db, student, at.id);
      expect(withheld.objectiveComparison).toBeUndefined();
      expect(withheld.question.explanation).toBeNull();
    },
  );
  it('queues a separate-editor geometry answer with both versioned reference and original stem', async () => {
    const owner = asActor(home.teacher),
      student = asActor(home.li),
      pair = drawingPair(true);
    const explanation = { summary: '核对轴测投影比例', steps: ['先确定轴向'] };
    const q = await bank.createQuestion(db, owner, questionFields({ ...pair, explanation }));
    const ass = await bank.createAssignment(db, owner, assignment(home.first.id, q.id));
    await bank.publishAssignment(db, owner, ass.id);
    const [item] = await db.list('assignmentItem', { assignmentId: ass.id });
    const at = await bank.submitAnswer(db, student, {
      assetIds: [],
      itemId: item.id,
      idempotencyKey: crypto.randomUUID(),
      geometry: pair.answerGeometryDocument,
    });
    const [run] = await db.list('gradingRun', { attemptId: at.id });
    const req = GradingRequest.parse(run.request);
    expect(req.geometryEvidence?.problemDocument?.editorType).toBe('THREE_VIEW');
    expect(req.geometryEvidence?.answerDocument.editorType).toBe('ISOMETRIC');
    expect(req.reference.geometryDocument).toEqual(pair.answerGeometryDocument);
    expect(req.geometryEvidence?.referenceDocument).toEqual(pair.answerGeometryDocument);
    expect(req.promptVersion).toBe('geometry-review/1.7.0');
    async function checkRelease(released: boolean) {
      const expected = {
        answerGeometryDocument: released ? pair.answerGeometryDocument : null,
        explanation: released ? explanation : null,
      };
      expect((await bank.viewAttempt(db, student, at.id)).question).toMatchObject(expected);
      expect((await bank.assignmentDetails(db, student, ass.id)).items[0].question).toMatchObject(
        expected,
      );
    }
    await checkRelease(false);
    expect((await bank.viewAttempt(db, owner, at.id)).question).toMatchObject({
      ...pair,
      explanation,
    });
    const decision = await bank.reviewGrade(db, owner, {
      attemptId: at.id,
      annotations: [],
      feedback: '已复核',
      items: q.rubric.items.map((r) => ({
        criterionId: r.id,
        points: r.maxPoints,
        evidence: '教师核对图纸',
      })),
    });
    await checkRelease(false);
    await bank.publishGrade(db, owner, decision.id);
    await checkRelease(true);
    await db.update('assignment', ass.id, { releaseAnswers: false });
    await checkRelease(false);
    expect(await db.list('outboxEvent', { runId: run.id })).toHaveLength(1);
  });
  it('keeps incomplete school versions owner-only and unassignable until a new confirmed version', async () => {
    const owner = asActor(home.teacher),
      peer = asActor(home.peer);
    const data = questionFields({
      questionFormat: 'CHOICE',
      visibility: 'SCHOOL',
      confirmed: false,
      content: '',
      objectivePayload: { ...choice, correctKeys: [] },
    });
    const pending = await bank.createQuestion(db, owner, { ...data, draft: true });
    expect(pending.reference.verified).toBe(false);
    expect((await bank.listQuestions(db, peer)).some((q) => q.id === pending.id)).toBe(false);
    await expect(
      bank.createAssignment(db, owner, assignment(home.first.id, pending.id)),
    ).rejects.toThrow('QUESTION_NOT_CONFIRMED');
    const confirmed = await bank.createQuestion(
      db,
      owner,
      { ...data, content: '选择视图', confirmed: true, objectivePayload: choice },
      false,
      pending.questionId,
    );
    expect(confirmed.version).toBe(2);
    expect((await bank.listQuestions(db, peer)).some((q) => q.id === confirmed.id)).toBe(true);
    expect((await db.get('questionVersion', pending.id))?.confirmed).toBe(false);
  });
  it('requires standard CAD for all new formal drawing versions, including requests without a format discriminator', async () => {
    const owner = asActor(home.teacher);
    await expect(bank.createQuestion(db, owner, questionFields())).rejects.toThrow('标准编辑器');
    const pending = await bank.createQuestion(db, owner, questionFields({ draft: true }));
    await expect(
      bank.createQuestion(db, owner, questionFields(), false, pending.questionId),
    ).rejects.toThrow('标准编辑器');
    const upgraded = await bank.createQuestion(
      db,
      owner,
      questionFields(drawingPair()),
      false,
      pending.questionId,
    );
    expect(upgraded.answerGeometryDocument?.schemaVersion).toBe('tuheng.geometry/3.0.0');
  });
  it('keeps a historical image assignment usable while copies and new versions require CAD confirmation', async () => {
    const teacher = asActor(home.teacher),
      student = asActor(home.li);
    const { visibility, ...historical } = QuestionInput.parse(
      questionFields({ visibility: 'SCHOOL' }),
    );
    const parent = await db.create('question', {
      ownerId: teacher.id,
      schoolId: home.school.id,
      visibility,
      selfTest: false,
    });
    const old = await db.create('questionVersion', {
      ...historical,
      questionId: parent.id,
      version: 1,
      maxPoints: historical.rubric.maxPoints,
    });
    const assigned = await bank.createAssignment(db, teacher, assignment(home.first.id, old.id));
    await bank.publishAssignment(db, teacher, assigned.id);
    const [item] = await db.list('assignmentItem', { assignmentId: assigned.id });
    const photo = await uploadAsset(student, {
      file: { name: '作答.png', bytes: await readFile('tests/samples/projection.png') },
      target: { kind: 'ASSIGNMENT_ANSWER', itemId: item.id },
    });
    const attempt = await bank.submitAnswer(db, student, {
      itemId: item.id,
      assetIds: [photo.id],
      idempotencyKey: crypto.randomUUID(),
    });
    expect((await bank.viewAttempt(db, teacher, attempt.id)).requiresCadAnswer).toBe(false);
    expect(await bank.copyQuestion(db, asActor(home.peer), old.id)).toMatchObject({
      confirmed: false,
      reference: { verified: false },
    });
    await expect(bank.createQuestion(db, teacher, old, false, parent.id)).rejects.toThrow(
      '标准编辑器',
    );
    const upgraded = await bank.createQuestion(
      db,
      teacher,
      { ...old, ...drawingPair() },
      false,
      parent.id,
    );
    expect(upgraded.version).toBe(2);
    expect((await db.get('assignmentItem', item.id))?.questionVersionId).toBe(old.id);
  });
  it('archives private SVG source images for editing and excludes them from released teaching materials and peer copies', async () => {
    const owner = asActor(home.teacher),
      student = asActor(home.li),
      peer = asActor(home.peer);
    const asset = await uploadAsset(owner, {
      file: { name: '草图.png', bytes: await readFile('tests/samples/projection.png') },
      target: { kind: 'QUESTION' },
    });
    const base = questionFields({
      questionFormat: 'CHOICE',
      objectivePayload: choice,
      visibility: 'SCHOOL',
    });
    const q = await bank.createQuestion(db, owner, {
      ...base,
      stemSvg: '<svg viewBox="0 0 2 2"><path d="M0 0L1 1"/></svg>',
      reference: { ...base.reference, privateStemAssetIds: [asset.id] },
    });
    expect(q.assetIds).toEqual([]);
    expect(q.reference.privateStemAssetIds).toEqual([asset.id]);
    await expect(bank.canReadAsset(db, owner, asset.id)).resolves.toMatchObject({ id: asset.id });
    await expect(bank.canReadAsset(db, peer, asset.id)).rejects.toMatchObject({ status: 403 });
    expect((await bank.copyQuestion(db, peer, q.id)).reference.privateStemAssetIds).toBeUndefined();
    const ass = await bank.createAssignment(db, owner, assignment(home.first.id, q.id));
    await bank.publishAssignment(db, owner, ass.id);
    const [item] = await db.list('assignmentItem', { assignmentId: ass.id });
    const at = await bank.submitAnswer(db, student, {
      itemId: item.id,
      assetIds: [],
      objectiveAnswer: ['B'],
      idempotencyKey: crypto.randomUUID(),
    });
    const decision = await bank.reviewGrade(db, owner, {
      attemptId: at.id,
      annotations: [],
      feedback: '核验完成',
      items: q.rubric.items.map((r) => ({
        criterionId: r.id,
        points: r.maxPoints,
        evidence: '已核对',
      })),
    });
    await bank.publishGrade(db, owner, decision.id);
    expect(
      JSON.stringify((await bank.assignmentDetails(db, student, ass.id)).items[0].question),
    ).not.toContain(asset.id);
    expect(JSON.stringify((await bank.viewAttempt(db, student, at.id)).question)).not.toContain(
      asset.id,
    );
    await expect(bank.canReadAsset(db, student, asset.id)).rejects.toMatchObject({ status: 403 });
  });
});
