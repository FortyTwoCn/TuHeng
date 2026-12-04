import { expect, it, vi } from 'vitest';
import { database } from '@tuheng/database';
import { POST } from '../../apps/web/app/api/actions/[action]/route';
import { questionFields } from '../question-bank-fixture';
import { boxDrawing, unjoinedBox } from '../drawing-projection-fixtures';
import { createDocument } from '@tuheng/geometry-core';

// Supply the authenticated test identity at the session boundary. The POST handler,
// origin check, domain transaction and database are the same ones used by Next.
vi.mock('../../apps/web/lib/auth', () => ({
  actor: async () => ({
    id: 'teacher',
    name: '测试教师',
    kind: 'TEACHER',
    realm: 'STAFF',
    schoolId: 'school-demo',
    roles: ['TEACHER'],
  }),
}));
it('直接 POST 作图题只保存通过审核的正式版本，拒绝时不写入题目或版本', async () => {
  const title = '接口审核 ' + crypto.randomUUID();
  const origin = process.env.TEST_APP_ORIGIN ?? process.env.NEXTAUTH_URL!;
  const question = questionFields({
    title,
    geometryDocument: createDocument('THREE_VIEW'),
    answerGeometryDocument: unjoinedBox().doc,
  });
  const submit = (body: unknown) =>
    POST(
      new Request(origin + '/api/actions/question', {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ action: 'question' }) },
    );
  const denied = await submit({ question });
  expect(denied.status).toBe(422);
  expect(await denied.json()).toMatchObject({
    error: 'ANSWER_GEOMETRY_AUDIT_FAILED',
    details: expect.arrayContaining([expect.stringContaining('悬空端点')]),
  });
  expect(await database.list('questionVersion', { title })).toEqual([]);
  const draft = await submit({ question: { ...question, draft: true, confirmed: false } });
  expect(draft.status).toBe(200);
  const prior = (await draft.json()).data;
  expect(prior.confirmed).toBe(false);
  const invalidRevision = await submit({ questionId: prior.questionId, question });
  expect(invalidRevision.status).toBe(422);
  const fixed = await submit({
    questionId: prior.questionId,
    question: { ...question, answerGeometryDocument: boxDrawing() },
  });
  expect(fixed.status).toBe(200);
  expect((await fixed.json()).data).toMatchObject({
    questionId: prior.questionId,
    confirmed: true,
    version: 2,
  });
  expect(await database.list('questionVersion', { questionId: prior.questionId })).toHaveLength(2);
});
