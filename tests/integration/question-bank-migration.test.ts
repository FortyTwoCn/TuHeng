import { readdir, readFile } from 'node:fs/promises';
import { Client } from 'pg';
import { expect, it } from 'vitest';

it('upgrades a populated pre-question-bank schema, retaining legacy knowledge IDs and versioned drawing attempts', async () => {
  const url = new URL(process.env.DATABASE_URL!);
  if (!url.pathname.endsWith('_test')) throw Error('ISOLATED_TEST_DATABASE_REQUIRED');
  const client = new Client({ connectionString: url.href });
  const dir = 'packages/database/prisma/migrations',
    schema = 'bank_' + crypto.randomUUID().replaceAll('-', '');
  const migration = '2026120201_question_bank';
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE SCHEMA ' + schema);
    await client.query('SET LOCAL search_path TO ' + schema);
    for (const m of (await readdir(dir)).filter((m) => /^\d/.test(m) && m < migration).sort())
      await client.query(await readFile(dir + '/' + m + '/migration.sql', 'utf8'));
    await client.query(`INSERT INTO "KnowledgePoint" ("id","title","chapter") VALUES ('old','投影','第一章'),('other','画法','第一章');
      INSERT INTO "User" ("id","email","name","passwordHash","roles") VALUES ('teacher','','教师','test','{TEACHER}');
      INSERT INTO "Question" ("id","ownerId") VALUES ('q','teacher');
      INSERT INTO "QuestionVersion" ("id","questionId","version","title","content","type","chapter","maxPoints","knowledgeIds","reference","rubric") VALUES
        ('v','q',1,'原题','作答','OTHER','第一章',100,'{old}','{"version":"ref-1"}','{"version":"rubric-1"}');
      INSERT INTO "SubmissionAttempt" ("id","ownerId","questionVersionId","version","idempotencyKey","source") VALUES ('a','teacher','v',1,'key','SELFTEST');`);
    await client.query(await readFile(dir + '/' + migration + '/migration.sql', 'utf8'));
    await client.query(
      await readFile(dir + '/2026120202_question_svg_sources/migration.sql', 'utf8'),
    );
    expect((await client.query('SELECT * FROM "QuestionVersion"')).rows[0]).toMatchObject({
      id: 'v',
      version: 1,
      knowledgeIds: ['old'],
      reference: { version: 'ref-1' },
      rubric: { version: 'rubric-1' },
      questionFormat: 'DRAWING',
      continueOnProblem: true,
      objectivePayload: null,
      answerGeometryDocument: null,
    });
    expect((await client.query('SELECT * FROM "SubmissionAttempt"')).rows[0]).toMatchObject({
      id: 'a',
      objectiveAnswer: null,
      questionVersionId: 'v',
    });
    expect((await client.query('SELECT "id","visibility" FROM "Question"')).rows).toEqual([
      { id: 'q', visibility: 'PRIVATE' },
    ]);
    expect(
      (
        await client.query(
          'SELECT k."id",c."title" FROM "KnowledgePoint" k JOIN "QuestionChapter" c ON c.id=k."chapterId" ORDER BY k.id',
        )
      ).rows,
    ).toEqual([
      { id: 'old', title: '第一章' },
      { id: 'other', title: '第一章' },
    ]);
  } finally {
    await client.query('ROLLBACK');
    await client.end();
  }
});
