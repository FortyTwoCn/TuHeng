import { z } from 'zod';
import type { Actor, DataPort } from './entities';
import { audit, ensure } from './policy';
import { questionBankScope } from './question-access';

const name = z.string().trim().min(1).max(200);
export const TaxonomyCommand = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('chapter'),
    title: name,
    sortOrder: z.number().int().min(0).max(100000).default(0),
    schoolId: name.nullish(),
  }),
  z
    .strictObject({
      kind: z.literal('knowledge'),
      title: name,
      chapterId: name.optional(),
      chapter: name.optional(),
      schoolId: name.nullish(),
    })
    .refine((v) => !!v.chapterId || !!v.chapter, '知识点需要关联章节'),
]);
export async function scopedKnowledge(db: DataPort, schoolId: string | null) {
  const global = await db.list('knowledgePoint', { schoolId: null }, { take: null });
  return schoolId
    ? global.concat(await db.list('knowledgePoint', { schoolId }, { take: null }))
    : global;
}
async function scopedChapters(db: DataPort, schoolId: string | null) {
  const global = await db.list('questionChapter', { schoolId: null }, { take: null });
  const rows = schoolId
    ? global.concat(await db.list('questionChapter', { schoolId }, { take: null }))
    : global;
  return rows.sort((a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title));
}
export async function listQuestionTaxonomy(
  db: DataPort,
  a: Actor,
  selectedSchoolId?: string | null,
) {
  const schoolId = await questionBankScope(db, a, selectedSchoolId);
  const [chapters, points] = await Promise.all([
    scopedChapters(db, schoolId),
    scopedKnowledge(db, schoolId),
  ]);
  const byId = new Map(chapters.map((c) => [c.id, c]));
  return {
    chapters,
    knowledgePoints: points.map((p) => ({
      ...p,
      questionChapter: p.chapterId ? (byId.get(p.chapterId) ?? null) : null,
    })),
  };
}
export async function createQuestionTaxonomy(db: DataPort, a: Actor, input: unknown) {
  const cmd = TaxonomyCommand.parse(input);
  return db.transaction(async (tx) => {
    const schoolId = await questionBankScope(tx, a, cmd.schoolId);
    ensure(schoolId || a.kind === 'SITE_ADMIN', 'SCHOOL_REQUIRED', 403);
    const chapters = await scopedChapters(tx, schoolId);
    if (cmd.kind === 'chapter') {
      ensure(!chapters.some((c) => c.title === cmd.title), 'CHAPTER_ALREADY_EXISTS', 409);
      const c = await tx.create('questionChapter', {
        title: cmd.title,
        sortOrder: cmd.sortOrder,
        schoolId,
        createdById: a.id,
      });
      await audit(tx, a, 'QUESTION_CHAPTER_CREATED', c.id, { schoolId });
      return c;
    }
    const chapter = chapters.find((c) =>
      cmd.chapterId ? c.id === cmd.chapterId : c.title === cmd.chapter,
    );
    ensure(chapter && (!cmd.chapter || chapter.title === cmd.chapter), 'CHAPTER_UNAVAILABLE', 403);
    const points = await scopedKnowledge(tx, schoolId);
    ensure(
      !points.some(
        (p) =>
          p.title === cmd.title &&
          (p.chapterId === chapter.id || (!p.chapterId && p.chapter === chapter.title)),
      ),
      'KNOWLEDGE_ALREADY_EXISTS',
      409,
    );
    const p = await tx.create('knowledgePoint', {
      title: cmd.title,
      chapter: chapter.title,
      chapterId: chapter.id,
      schoolId,
      createdById: a.id,
    });
    await audit(tx, a, 'QUESTION_KNOWLEDGE_CREATED', p.id, { schoolId, chapterId: chapter.id });
    return p;
  });
}
