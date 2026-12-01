import { Prisma } from '@prisma/client';
import { prisma } from '@tuheng/database';
import type { Actor } from '@tuheng/domain';

const assignmentColumns = {
  id: true,
  title: true,
  status: true,
  dueAt: true,
} satisfies Prisma.AssignmentSelect;
const publishedLegacy = (schoolId: string, classId: string): Prisma.AssignmentWhereInput => ({
  classId,
  audienceRevision: 0,
  OR: [{ schoolId }, { schoolId: null }],
});
function publishedForClass(
  schoolId: string,
  classId: string,
  recipientIds: string[],
): Prisma.AssignmentWhereInput {
  return {
    schoolId,
    audienceRevision: { gt: 0 },
    id: { in: recipientIds },
    OR: [
      { classId },
      { audience: { path: ['include', 'classIds'], array_contains: [classId] } },
      { audience: { path: ['include', 'allEligibleInScope'], equals: true } },
    ],
  };
}
const latestAttempt = {
  where: { source: 'ASSIGNMENT' },
  orderBy: { version: 'desc' },
  take: 1,
  select: { id: true, ownerId: true, publishedDecisionId: true, submittedAt: true },
} satisfies Prisma.Submission$attemptsArgs;

export async function staffClassAssignments(actor: Actor, schoolId: string, classId: string) {
  const [roster, recipients] = await Promise.all([
    prisma.enrollment.findMany({
      where: { classId, user: { schoolId, kind: 'STUDENT' } },
      select: { userId: true },
    }),
    prisma.assignmentRecipient.findMany({
      where: { schoolId, active: true, classIds: { has: classId } },
      select: { assignmentId: true, studentId: true, reviewerIds: true },
    }),
  ]);
  const reviewer = actor.kind === 'TEACHER';
  const relevantIds = [...new Set(recipients.map((row) => row.assignmentId))];
  const reviewableIds = [
    ...new Set(
      recipients.filter((row) => row.reviewerIds.includes(actor.id)).map((row) => row.assignmentId),
    ),
  ];
  const assignments = await prisma.assignment.findMany({
    where: {
      status: 'PUBLISHED',
      OR: [
        publishedLegacy(schoolId, classId),
        {
          ...publishedForClass(schoolId, classId, relevantIds),
          ...(reviewer
            ? { AND: [{ OR: [{ creatorId: actor.id }, { id: { in: reviewableIds } }] }] }
            : {}),
        },
      ],
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 6,
    select: {
      ...assignmentColumns,
      audienceRevision: true,
      items: {
        select: {
          submissions: {
            where: { userId: { in: roster.map((row) => row.userId) } },
            select: { attempts: latestAttempt },
          },
        },
      },
    },
  });
  return assignments.map(({ items, audienceRevision, ...assignment }) => {
    const recipientsByStudent = new Map(
      recipients
        .filter((row) => row.assignmentId === assignment.id)
        .map((row) => [row.studentId, row]),
    );
    const attempts = items
      .flatMap((item) => item.submissions.flatMap((submission) => submission.attempts))
      .filter((attempt) => !audienceRevision || recipientsByStudent.has(attempt.ownerId));
    const pending = attempts.filter(
      (attempt) =>
        !attempt.publishedDecisionId &&
        (!reviewer ||
          !audienceRevision ||
          recipientsByStudent.get(attempt.ownerId)?.reviewerIds.includes(actor.id)),
    );
    return {
      ...assignment,
      submitted: new Set(attempts.map((attempt) => attempt.ownerId)).size,
      classSize: roster.length,
      pending: pending.length,
      reviewId: reviewer ? pending[0]?.id : undefined,
    };
  });
}

export async function studentClassAssignments(actor: Actor, schoolId: string, classId: string) {
  const now = new Date();
  const recipients = await prisma.assignmentRecipient.findMany({
    where: { studentId: actor.id, schoolId, active: true, classIds: { has: classId } },
    select: { assignmentId: true },
  });
  const assignments = await prisma.assignment.findMany({
    where: {
      status: 'PUBLISHED',
      startsAt: { lte: now },
      OR: [
        publishedLegacy(schoolId, classId),
        publishedForClass(
          schoolId,
          classId,
          recipients.map((row) => row.assignmentId),
        ),
      ],
    },
    orderBy: [{ dueAt: 'desc' }, { id: 'desc' }],
    select: {
      ...assignmentColumns,
      allowLate: true,
      maxAttempts: true,
      items: {
        select: {
          submissions: {
            where: { userId: actor.id },
            select: { attempts: { ...latestAttempt, take: undefined } },
          },
        },
      },
    },
  });
  return assignments.map(({ items, allowLate, maxAttempts, ...assignment }) => {
    const perItem = items.map((item) => item.submissions[0]?.attempts ?? []);
    const graded = perItem
      .flatMap((attempts) => attempts.find((attempt) => attempt.publishedDecisionId) ?? [])
      .sort((a, b) => b.submittedAt.getTime() - a.submittedAt.getTime());
    return {
      ...assignment,
      questions: items.length,
      submitted: perItem.filter((attempts) => attempts.length > 0).length,
      graded: graded.length,
      resultId: graded[0]?.id,
      canSubmit:
        (allowLate || assignment.dueAt >= now) &&
        perItem.some((attempts) => attempts.length < maxAttempts),
    };
  });
}

export function studentClassAnnouncements(actor: Actor, schoolId: string, classId: string) {
  return prisma.$queryRaw<{ id: string; title: string; publishedAt: Date }[]>`
    SELECT a.id, a.title, a."publishedAt"
    FROM "AnnouncementRecipient" r
    JOIN "Announcement" a ON r."announcementId" = a.id AND r.revision = a.revision
    WHERE r."userId" = ${actor.id} AND r."schoolId" = ${schoolId} AND a."schoolId" = ${schoolId}
      AND a."publishedAt" <= NOW()
      AND (
        a.audience->'allStudents' = 'true'::jsonb
        OR a.audience->'studentClassIds' ? ${classId}
        OR (a.audience->'studentClassIds' = '[]'::jsonb AND a.audience->'personIds' ? ${actor.id})
      )
    ORDER BY a."publishedAt" DESC, a.id DESC
    LIMIT 5
  `;
}
