import { createServer } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { type Browser, type Page, expect } from '@playwright/test';
import { AIModelConfig, AIProviderConfig, questionAITask } from '@tuheng/contracts';
import { deriveDefaultConstructionAnimation } from '@tuheng/geometry-core';
import { prisma } from '@tuheng/database';
import { boxDrawing, unjoinedBox } from '../drawing-projection-fixtures';
import { choice, drawingPair } from '../question-bank-fixture';
import { prepareLogin, verifyIdentity } from './identity-login';

export const sample = 'tests/samples/projection.png';
export const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
export async function shot(p: Page, name: string) {
  if (process.env.CAPTURE_QUESTION_BANK !== '1') return;
  const dir = 'docs/evidence/question-bank-v2';
  await mkdir(dir, { recursive: true });
  await p.screenshot({
    path: dir + '/' + name + '.png',
    animations: 'disabled',
    fullPage: name === 'choice-review' || name === 'independent-answer',
  });
}
export async function login(
  page: Page,
  realm: 'student' | 'teacher' | 'admin',
  identifier = realm + '@tuheng.local',
) {
  const input = await prepareLogin(page, realm);
  await input.fill(identifier);
  await page.getByLabel('密码', { exact: true }).fill(process.env.SEED_PASSWORD!);
  await button(page, '登录').click();
  await expect(page).toHaveURL(new RegExp('/' + realm + '/dashboard'));
}
export async function post(page: Page, path: string, data: unknown) {
  const response = await page.request.post(path, {
    headers: { Origin: process.env.TEST_APP_ORIGIN!, 'x-tuheng-realm': 'STAFF' },
    data,
  });
  expect(response.status(), path + ' ' + response.status()).toBe(200);
  return (await response.json()).data;
}
export async function assign(page: Page, versionId: string, releaseAnswers = true) {
  const assignment = await post(page, '/api/actions/assignment', {
    title: '课堂练习 ' + Date.now(),
    classId: 'class-demo',
    questionVersionIds: [versionId],
    startsAt: new Date(0),
    dueAt: new Date(Date.now() + 86400000),
    allowLate: false,
    maxAttempts: 2,
    releaseAnswers,
  });
  await post(page, '/api/actions/assignment-publish', { id: assignment.id });
  return '/student/assignments/' + assignment.id;
}
export async function confirmQuestion(page: Page) {
  const saved = page.waitForResponse(
    (r) => r.url().endsWith('/api/actions/question') && r.request().method() === 'POST',
  );
  await button(page, '确认无误，正式提交至题库').click();
  const response = await saved;
  expect(response.status()).toBe(200);
  const version = (await response.json()).data;
  expect(version.confirmed).toBe(true);
  expect(version.reference.verified).toBe(true);
  await expect(page).toHaveURL(/\/teacher\/questions(?:\?|$)/);
  return version.id as string;
}
export async function submit(page: Page, name = '正式提交作答') {
  await button(page, name).click();
  await page
    .getByRole('dialog', { name: '确认操作' })
    .getByRole('button', { name: '确认继续' })
    .click();
  await expect(page).toHaveURL(/\/student\/results\//);
}
export const tasks = Object.values(questionAITask);
export const actualModel = (task: string) => 'm21-' + task.slice(9).replaceAll('_', '-');
export function mockQuestionModels() {
  if (
    process.env.SEED_TEST_ACCOUNTS !== '1' ||
    !new URL(process.env.DATABASE_URL!).pathname.endsWith('_test')
  )
    throw Error('题库 E2E 需要隔离测试数据库');
  const base = new URL(process.env.TEST_AI_BASE_URL ?? 'http://127.0.0.1:34123/v1');
  if (base.hostname !== '127.0.0.1') throw Error('题库测试模型只允许使用隔离的本地 HTTP 服务');
  const calls: string[] = [],
    state = {
      drawing: false,
      failSvg: false,
      invalidDrawing: null as 'open-contour' | 'broken-reference' | null,
      missing: null as 'choice' | 'fill' | 'drawing' | null,
      chapter: '视图与投影',
    };
  const summary = {
    summary: '按投影方向判断视图。',
    steps: ['找出投影方向', '核对可见轮廓'],
    keyPoints: ['投影对应'],
    commonMistakes: ['观察方向颠倒'],
  };
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const request = JSON.parse(raw),
      model = request.model;
    calls.push(model);
    let result: unknown;
    if (model === actualModel('question.analyze'))
      result = {
        title: state.drawing ? '由三视图重建立体' : '从图中识别俯视方向',
        content: '观察给出的投影并完成作答。',
        questionFormat: state.drawing
          ? 'DRAWING'
          : state.missing === 'fill'
            ? 'FILL_BLANK'
            : 'CHOICE',
        objectivePayload: state.drawing
          ? null
          : state.missing === 'fill'
            ? { blanks: [{ id: 'view', acceptedAnswers: [''] }] }
            : { ...choice, correctKeys: state.missing === 'choice' ? [] : choice.correctKeys },
        chapter: state.chapter,
        knowledgeIds: [],
        suggestedKnowledge: ['投影方向'],
        hasIllustration: true,
        editorType: state.drawing ? 'THREE_VIEW' : null,
        continueOnProblem: state.drawing ? false : null,
        studentEditorType: state.drawing ? 'THREE_VIEW' : null,
      };
    else if (model === actualModel('question.image_to_svg')) {
      result = state.failSvg
        ? { svg: '无效矢量图' }
        : {
            svg: '<svg viewBox="0 0 180 80"><path d="M20 60L20 20L90 20L90 60Z M110 60L110 20L160 20L160 60Z" fill="none" stroke="navy" stroke-width="2"/></svg>',
          };
      state.failSvg = false;
    } else if (model === actualModel('question.extract_geometry'))
      result = {
        geometryDocument: drawingPair().geometryDocument,
        answerGeometryDocument:
          state.missing === 'drawing'
            ? null
            : state.invalidDrawing === 'broken-reference'
              ? { entities: [{ kind: 'segment', startPoint: 'missing', endPoint: 'absent' }] }
              : state.invalidDrawing === 'open-contour'
                ? unjoinedBox().doc
                : boxDrawing(),
      };
    else if (model === actualModel('question.animation'))
      result = {
        ...summary,
        constructionAnimation: deriveDefaultConstructionAnimation(boxDrawing()),
      };
    else if (model === actualModel('question.explain')) result = summary;
    else {
      res.writeHead(400);
      res.end();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        model,
        choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(result) } }],
        usage: { prompt_tokens: 10, completion_tokens: 10 },
      }),
    );
  });
  return {
    base: base.href,
    calls,
    state,
    listen: () =>
      new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(Number(base.port), '127.0.0.1', resolve);
      }),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
export async function configureModels(browser: Browser, baseUrl: string, modelIds: string[]) {
  const root = await browser.newPage();
  try {
    await login(root, 'admin');
    await root.goto('/admin/models');
    const auth = root.waitForResponse((r) => r.url().endsWith('/api/identity/reauthenticate'));
    await verifyIdentity(root, process.env.SEED_PASSWORD!);
    const proof = (await (await auth).json()).data.proof;
    const provider = await post(root, '/api/ai', {
      operation: 'provider',
      proof,
      expectedVersion: 0,
      name: 'M21 本地协议测试',
      brand: 'TEST_ONLY',
      enabled: true,
      config: AIProviderConfig.parse({ baseUrl, protocol: 'OPENAI_CHAT_COMPLETIONS' }),
      apiKey: 'isolated-test-placeholder',
    });
    for (const key of tasks) {
      const model = await post(root, '/api/ai', {
        operation: 'model',
        proof,
        expectedVersion: 0,
        name: actualModel(key),
        enabled: true,
        providerId: provider.id,
        config: AIModelConfig.parse({
          model: actualModel(key),
          images: true,
          outputModes: ['prompt_json'],
        }),
      });
      modelIds.push(model.id);
    }
    await root.reload();
    await button(root, '任务绑定').click();
    for (const [i, key] of tasks.entries()) {
      await root.locator('[data-record-id="' + key + '"]').click();
      const form = root.locator('form[data-config-form]').filter({ hasText: key });
      await form.getByRole('combobox', { name: '调用模型', exact: true }).selectOption(modelIds[i]);
      await form.getByLabel('启用此规则', { exact: true }).check();
      await form
        .getByRole('combobox', { name: '输出模式', exact: true })
        .selectOption('prompt_json');
      const saving = root.waitForResponse(
        (r) => r.url().endsWith('/api/ai') && r.request().method() === 'POST',
      );
      await form.getByRole('button', { name: '保存任务绑定' }).click();
      expect((await saving).status()).toBe(200);
      await expect(root.getByText('已保存，新版本立即生效。已有调用保留原快照。')).toBeVisible();
    }
    await shot(root, 'ai-task-bindings');
  } finally {
    await root.close();
  }
}
export async function removeTestBindings(modelIds: string[]) {
  await prisma.aITaskBindingVersion.deleteMany({ where: { modelId: { in: modelIds } } });
}
