import { test, expect, type Page } from '@playwright/test';
import { prepareLogin } from './identity-login';
import { choice, questionFields } from '../question-bank-fixture';

test('M20: teacher confirms a school choice question, student submits a draft and teacher publishes the reviewed grade', async ({
  browser,
}) => {
  const teacher = await browser.newPage(),
    student = await browser.newPage();
  const origin = process.env.TEST_APP_ORIGIN!;
  async function login(page: Page, who: 'teacher' | 'student') {
    const identifier = await prepareLogin(page, who);
    await identifier.fill(who + '@tuheng.local');
    await page.getByLabel('密码', { exact: true }).fill(process.env.SEED_PASSWORD!);
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await expect(page).toHaveURL(new RegExp('/' + who + '/dashboard'));
  }
  const post = (page: Page, path: string, data: object) =>
    page.request.post(path, {
      headers: { Origin: origin, 'x-tuheng-realm': page === teacher ? 'STAFF' : 'STUDENT' },
      data,
    });
  async function action(page: Page, name: string, data: object) {
    const response = await post(page, '/api/actions/' + name, data);
    expect(response.status(), await response.text()).toBe(200);
    return (await response.json()).data;
  }
  try {
    await login(teacher, 'teacher');
    await login(student, 'student');
    const title = 'M20 ' + crypto.randomUUID();
    const explain = {
      action: 'explain',
      title,
      content: '选择俯视图。',
      questionFormat: 'CHOICE',
      objectivePayload: choice,
    };
    expect((await post(student, '/api/questions/ai', explain)).ok()).toBe(false);
    const unbound = await post(teacher, '/api/questions/ai', explain);
    expect(unbound.status()).toBe(409);
    expect(await unbound.json()).toMatchObject({
      error: 'AI_BINDING_NOT_CONFIGURED',
      message: expect.stringContaining('题库 · 客观题讲解生成'),
    });
    const section = await post(teacher, '/api/questions/taxonomy', { kind: 'chapter', title });
    expect(section.status()).toBe(201);
    const point = await post(teacher, '/api/questions/taxonomy', {
      kind: 'knowledge',
      title,
      chapterId: (await section.json()).id,
    });
    expect(point.status()).toBe(201);
    expect(
      (await (await teacher.request.get('/api/questions/taxonomy')).json()).knowledgePoints,
    ).toContainEqual(expect.objectContaining({ id: (await point.json()).id }));
    const question = questionFields({
      title,
      chapter: title,
      visibility: 'SCHOOL',
      questionFormat: 'CHOICE',
      objectivePayload: choice,
    });
    expect(
      (
        await post(teacher, '/api/actions/question', {
          question: { ...question, confirmed: false },
        })
      ).status(),
    ).toBe(400);
    const version = await action(teacher, 'question', { question });
    expect((await (await teacher.request.get('/api/questions')).json()).versions).toContainEqual(
      expect.objectContaining({ id: version.id, visibility: 'SCHOOL' }),
    );
    expect((await student.request.get('/api/questions')).ok()).toBe(false);
    const ass = await action(teacher, 'assignment', {
      title,
      classId: 'class-demo',
      questionVersionIds: [version.id],
      startsAt: new Date(0),
      dueAt: new Date(Date.now() + 86400000),
      maxAttempts: 1,
      releaseAnswers: true,
      allowLate: false,
    });
    await action(teacher, 'assignment-publish', { id: ass.id });
    const { prisma } = await import('@tuheng/database');
    const { id: itemId } = await prisma.assignmentItem.findFirstOrThrow({
      where: { assignmentId: ass.id },
    });
    await action(student, 'draft', { itemId, objectiveAnswer: ['B'] });
    const at = await action(student, 'submit', {
      itemId,
      objectiveAnswer: ['B'],
      idempotencyKey: crypto.randomUUID(),
    });
    expect(at.publishedDecisionId).toBeNull();
    const draft = await action(teacher, 'review', {
      attemptId: at.id,
      items: question.rubric.items.map((i) => ({
        criterionId: i.id,
        points: i.maxPoints,
        evidence: '已核对选项',
      })),
      annotations: [],
      feedback: '投影方向正确',
    });
    const published = await action(teacher, 'grade-publish', { id: draft.id });
    expect(published.publishedAt).toBeTruthy();
    await student.goto('/student/results/' + at.id);
    await expect(student.getByText('投影方向正确', { exact: true })).toBeVisible();
  } finally {
    await teacher.close();
    await student.close();
  }
});
