import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { database as db, prisma } from '@tuheng/database';
import {
  AIModelConfig,
  AISnapshot,
  AITaskParameters,
  QuestionDrawingPair,
  PhotoAnalysis,
  QuestionExplanation,
  SvgResponse,
  questionAITask,
  checkConstructionAnimationReferences,
  type QuestionAICommand,
} from '@tuheng/contracts';
import { createQuestion, questionAIReadiness, type Actor } from '@tuheng/domain';
import { uploadAsset, runQuestionAI } from '@tuheng/infrastructure';
import { saveAIConfiguration } from '../../packages/infrastructure/src/ai-admin';
import { reauthenticate } from '../../packages/infrastructure/src/identity-security';
import { loadIdentity } from '../../packages/infrastructure/src/identity-auth';
import { aiFixture } from '../ai-fixture';
import { resetIdentityFixtureThrottle } from '../identity-fixture';
import { organizationActor, organizationScenario } from '../organization-m17-fixture';
import { choice, questionFields } from '../question-bank-fixture';
import { z } from 'zod';

const tasks = Object.values(questionAITask);
const ids = new Map<string, string>(),
  calls: { model: string; images: number; prompt: string }[] = [];
const line = {
  kind: 'polyline',
  fitStatus: 'UNFITTED',
  points: [
    { x: 0, y: 0 },
    { x: 5, y: 8 },
  ],
};
const responses: Record<string, unknown> = {
  'question.analyze': {
    title: '确定俯视图',
    content: '选择对应的投影视图。',
    questionFormat: 'CHOICE',
    objectivePayload: choice,
    chapter: '第一章',
    knowledgeIds: ['point', 'unknown-school-point'],
    suggestedKnowledge: [],
    hasIllustration: true,
    editorType: null,
    studentEditorType: null,
    continueOnProblem: null,
  },
  'question.image_to_svg': {
    svg: '<svg viewBox="0 0 10 20" onload="unused"><path d="M0 0L5 8"/></svg>',
  },
  'question.explain': {
    summary: '依据投影方向辨别俯视图',
    steps: ['定位正面', '向水平面投影'],
    keyPoints: null,
    commonMistakes: ['观察方向颠倒'],
  },
  'question.animation': {
    summary: '按投影对应关系补线',
    steps: ['定位', '作线'],
    constructionAnimation: {
      schemaVersion: 'tuheng.construction-animation/1.0.0',
      title: '补线',
      description: '',
      phases: [],
      steps: [
        {
          id: 'draw',
          order: 0,
          title: '作线',
          narration: '补画可见线',
          kind: 'DRAW',
          entityIds: ['invented-id'],
        },
      ],
    },
  },
};
let server: Server,
  root: Actor,
  teacher: Actor,
  student: Actor,
  other: Actor,
  proof: string,
  stem: string,
  reference: string;
let fixture: Awaited<ReturnType<typeof aiFixture>>;
const params = AITaskParameters.parse({ outputMode: 'prompt_json' });
const version = async (taskKey: string) =>
  (
    await prisma.aITaskBindingVersion.findFirst({
      where: { taskKey },
      orderBy: { version: 'desc' },
    })
  )?.version ?? 0;
beforeAll(async () => {
  await resetIdentityFixtureThrottle();
  server = createServer((req, res) => {
    let data = '';
    req.on('data', (b) => {
      data += b;
    });
    req.on('end', () => {
      const body = JSON.parse(data),
        content = body.messages[1].content;
      calls.push({
        model: body.model,
        images: content.filter((c: { type: string }) => c.type === 'image_url').length,
        prompt: content[0].text,
      });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          model: body.model,
          choices: [
            { finish_reason: 'stop', message: { content: JSON.stringify(responses[body.model]) } },
          ],
          usage: { prompt_tokens: 2, completion_tokens: 3 },
        }),
      );
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  process.env.TUHENG_OUTBOUND_ALLOWLIST = '127.0.0.1:' + port;
  fixture = await aiFixture('http://127.0.0.1:' + port + '/v1');
  const s = await organizationScenario();
  root = await loadIdentity(s.seed.id, 'STAFF', s.seed.tokenVersion, false);
  proof = (await reauthenticate(root, process.env.SEED_PASSWORD!)).proof;
  teacher = organizationActor(s.teacher);
  student = organizationActor(s.li);
  other = organizationActor(s.peer);
  const file = { name: '图.png', bytes: await readFile('tests/samples/projection.png') };
  stem = (await uploadAsset(teacher, { file, target: { kind: 'QUESTION' } })).id;
  reference = (await uploadAsset(teacher, { file, target: { kind: 'REFERENCE' } })).id;
  const secondProvider = await aiFixture('http://127.0.0.1:' + port + '/v1');
  for (const key of tasks) {
    const model = await saveAIConfiguration(root, {
      operation: 'model',
      proof,
      expectedVersion: 0,
      name: key,
      enabled: true,
      archived: false,
      providerId:
        key === 'question.animation' || key === 'question.explain'
          ? secondProvider.provider.id
          : fixture.provider.id,
      config: AIModelConfig.parse({
        model: key,
        images: !['question.animation', 'question.explain'].includes(key),
        outputModes: ['prompt_json', 'json_schema'],
      }),
    });
    if (!('id' in model)) throw Error('model ID required');
    ids.set(key, model.id);
  }
});
afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});
describe.sequential('题库 AI 网关和五个独立绑定', () => {
  it('reports an unbound visual task in Chinese, rejects text-only bindings, then binds five independent models', async () => {
    for (const enabled of [false, true]) {
      for (const key of tasks) {
        await saveAIConfiguration(root, {
          operation: 'binding',
          proof,
          expectedVersion: await version(key),
          taskKey: key,
          modelId: ids.get(key)!,
          enabled,
          parameters: {
            ...params,
            outputMode:
              key === 'question.explain' || key === 'question.extract_geometry'
                ? 'json_schema'
                : 'prompt_json',
            maxOutputTokens: 2048 + tasks.indexOf(key),
          },
        });
      }
      if (!enabled) {
        await expect(
          runQuestionAI(teacher, { action: 'image-to-svg', questionAssetId: stem }),
        ).rejects.toMatchObject({
          code: 'AI_BINDING_NOT_CONFIGURED',
          message: expect.stringContaining('题目插图转 SVG'),
        });
        await expect(
          saveAIConfiguration(root, {
            operation: 'binding',
            proof,
            expectedVersion: await version('question.analyze'),
            taskKey: 'question.analyze',
            modelId: ids.get('question.explain')!,
            enabled: true,
            parameters: params,
          }),
        ).rejects.toThrow('AI_CAPABILITY_MISMATCH');
        expect(calls).toHaveLength(0);
      }
    }
  });
  it('runs photo analysis → vectorization → explanation → teacher confirmation, recording each model snapshot', async () => {
    const initial = await runQuestionAI(teacher, {
      action: 'photo-analyze',
      questionAssetId: stem,
      answerAssetId: reference,
    });
    const analysis = PhotoAnalysis.parse(
      Object.fromEntries(Object.entries(initial).filter(([k]) => k in PhotoAnalysis.shape)),
    );
    expect(analysis.knowledgeIds).toEqual(['point']);
    const svg = await runQuestionAI(teacher, { action: 'image-to-svg', questionAssetId: stem });
    const stemSvg = SvgResponse.parse({ svg: 'stemSvg' in svg ? svg.stemSvg : null }).svg;
    expect(stemSvg).not.toContain('onload');
    expect(svg.warnings.length).toBeGreaterThan(0);
    const exp = await runQuestionAI(teacher, {
      action: 'explain',
      title: analysis.title,
      content: analysis.content,
      questionFormat: analysis.questionFormat,
      objectivePayload: analysis.objectivePayload,
    });
    const explanation = QuestionExplanation.parse('explanation' in exp && exp.explanation);
    const candidate = questionFields({
      ...analysis,
      stemSvg,
      explanation,
      confirmed: initial.confirmed,
    });
    const before = await prisma.question.count({ where: { ownerId: teacher.id } });
    await expect(createQuestion(db, teacher, candidate)).rejects.toThrow();
    expect(await prisma.question.count({ where: { ownerId: teacher.id } })).toBe(before);
    await expect(
      createQuestion(db, teacher, { ...candidate, confirmed: true }),
    ).resolves.toMatchObject({ questionFormat: 'CHOICE', stemSvg, explanation });
    expect(calls.map((c) => [c.model, c.images])).toEqual([
      ['question.analyze', 2],
      ['question.image_to_svg', 1],
      ['question.explain', 0],
    ]);
    expect(calls[0].prompt).toContain('点的投影规律');
  });
  it('runs drawing identification → CAD repair → playable animation → confirmed geometry version', async () => {
    responses['question.analyze'] = {
      ...(responses['question.analyze'] as object),
      questionFormat: 'DRAWING',
      objectivePayload: null,
      editorType: 'THREE_VIEW',
      continueOnProblem: true,
    };
    const analyzed = await runQuestionAI(teacher, {
      action: 'photo-analyze',
      questionAssetId: stem,
      answerAssetId: reference,
    });
    const classify = z
      .object({ title: z.string(), content: z.string(), editorType: z.literal('THREE_VIEW') })
      .parse(analyzed);
    for (const independent of [false, true]) {
      responses['question.extract_geometry'] = {
        geometryDocument: { entities: [line] },
        answerGeometryDocument: {
          layers: [{ role: 'ANSWER' }],
          entities: independent
            ? [
                {
                  ...line,
                  id: 'solution',
                  points: [...line.points, { x: 8, y: 0 }, line.points[0]],
                },
              ]
            : [
                {
                  ...line,
                  id: 'solution',
                  viewId: 'view-1',
                  points: [
                    { x: 0, y: -2 },
                    { x: 5, y: -9 },
                  ],
                },
                {
                  ...line,
                  id: 'side',
                  viewId: 'view-2',
                  points: [
                    { x: 2, y: 0 },
                    { x: 9, y: 8 },
                  ],
                },
              ],
        },
      };
      const modes = {
        continueOnProblem: !independent,
        studentEditorType: independent ? ('ISOMETRIC' as const) : null,
      };
      const geometry = await runQuestionAI(teacher, {
        action: 'photo-geometry',
        questionAssetId: stem,
        answerAssetId: reference,
        editorType: classify.editorType,
        ...modes,
      });
      const pair = QuestionDrawingPair.parse({
        geometryDocument: 'geometryDocument' in geometry && geometry.geometryDocument,
        answerGeometryDocument:
          'answerGeometryDocument' in geometry && geometry.answerGeometryDocument,
      });
      expect(pair.geometryDocument.entities[0].id).toBeTruthy();
      expect(pair.answerGeometryDocument.entities.length).toBe(independent ? 1 : 3);
      const exp = await runQuestionAI(teacher, {
        action: 'animation',
        title: classify.title,
        content: classify.content,
        ...modes,
        ...pair,
      });
      const explanation = QuestionExplanation.parse('explanation' in exp && exp.explanation);
      const animation = explanation.constructionAnimation!,
        issues: string[] = [];
      checkConstructionAnimationReferences(animation, pair.answerGeometryDocument, (_, m) =>
        issues.push(m),
      );
      expect(issues).toEqual([]);
      expect(animation.steps.flatMap((s) => s.entityIds)).toContain('solution');
      expect(exp.warnings.join('')).toContain('重新编排');
      await expect(
        createQuestion(db, teacher, questionFields({ ...modes, ...pair, explanation })),
      ).resolves.toMatchObject({ questionFormat: 'DRAWING' });
    }
    const rows = await prisma.aIInvocation.findMany({
      where: { actorId: teacher.id, status: 'SUCCEEDED' },
      include: { callAttempts: true },
    });
    expect(new Set(rows.map((r) => r.taskKey))).toEqual(new Set(tasks));
    for (const row of rows) {
      const snapshot = AISnapshot.parse(row.snapshot);
      expect(snapshot.modelId).toBe(ids.get(row.taskKey));
      expect(snapshot.parameters.maxOutputTokens).toBe(
        2048 + tasks.indexOf(snapshot.taskKey as (typeof tasks)[number]),
      );
      expect(row.callAttempts.map((a) => a.modelId)).toEqual([ids.get(row.taskKey)]);
      expect(row.inputTokens).toBe(2);
      expect(JSON.stringify(row)).not.toMatch(
        /data:image|invented-id|test-credential-not-for-real-provider/,
      );
    }
  });
  it('preserves recognized options and blanks when the reference photo is absent', async () => {
    const callsBefore = calls.length;
    const readiness = await questionAIReadiness(db, teacher);
    expect(readiness).toHaveLength(5);
    for (const row of readiness) {
      expect(row.ready).toBe(true);
      expect(row.modelName).toBe(row.key);
      expect(Object.keys(row).sort()).toEqual(['key', 'modelName', 'name', 'ready']);
    }
    expect(calls).toHaveLength(callsBefore);
    await expect(questionAIReadiness(db, student)).rejects.toMatchObject({ status: 403 });
    const original = responses['question.analyze'] as object;
    for (const [questionFormat, objectivePayload] of [
      ['CHOICE', { ...choice, correctKeys: null }],
      ['FILL_BLANK', { blanks: [{ id: 'view', label: '投影视图', acceptedAnswers: null }] }],
    ] as const) {
      responses['question.analyze'] = {
        ...original,
        questionFormat,
        objectivePayload,
        editorType: null,
        continueOnProblem: null,
      };
      const pending = await runQuestionAI(teacher, {
        action: 'photo-analyze',
        questionAssetId: stem,
      });
      expect(pending).toMatchObject({ questionFormat, objectivePayload, confirmed: false });
      await expect(
        createQuestion(db, teacher, questionFields({ ...pending, confirmed: true })),
      ).rejects.toThrow();
    }
    responses['question.analyze'] = original;
  });
  it('denies unauthorized photos before billing and audits invalid output independently of a later retry', async () => {
    const cmd: QuestionAICommand = { action: 'image-to-svg', questionAssetId: stem },
      before = calls.length;
    for (const a of [student, other])
      await expect(runQuestionAI(a, cmd)).rejects.toMatchObject({ status: 403 });
    expect(calls).toHaveLength(before);
    const original = responses['question.image_to_svg'];
    responses['question.image_to_svg'] = { svg: '<svg/>' };
    await expect(runQuestionAI(teacher, cmd)).rejects.toMatchObject({
      code: 'MODEL_SCHEMA_INVALID',
    });
    responses['question.image_to_svg'] = original;
    await expect(runQuestionAI(teacher, cmd)).resolves.toHaveProperty('stemSvg');
    const bad = await prisma.aIInvocation.findFirstOrThrow({
      where: { actorId: teacher.id, status: 'FAILED', taskKey: 'question.image_to_svg' },
    });
    expect(bad.errorCode).toBe('MODEL_SCHEMA_INVALID');
    expect(calls.length - before).toBe(2);
    responses['question.extract_geometry'] = {
      geometryDocument: {
        entities: [{ kind: 'segment', startPoint: 'missing', endPoint: 'none' }],
      },
      answerGeometryDocument: {},
    };
    await expect(
      runQuestionAI(teacher, {
        action: 'photo-geometry',
        questionAssetId: stem,
        editorType: 'THREE_VIEW',
      }),
    ).rejects.toMatchObject({ code: 'MODEL_SCHEMA_INVALID' });
  });
});
