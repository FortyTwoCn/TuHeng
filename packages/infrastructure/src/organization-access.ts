import type { Prisma } from '@prisma/client';
import { prisma } from '@tuheng/database';
import { AccountKind, batchAccountIds } from '@tuheng/contracts';
import { ensure, requireIdentityManager, requireSchoolScope, type Actor } from '@tuheng/domain';
import { requireOpenOffering } from './teaching-catalog';

export function organizationBatchIds(ids: string[]) {
  const parsed = batchAccountIds.safeParse(ids);
  ensure(parsed.success, 'INVALID_BATCH_SIZE');
  return [...new Set(parsed.data)];
}
export async function requireActiveSchool(actor: Actor, schoolId: string) {
  requireSchoolScope(actor, schoolId);
  ensure(
    (await prisma.school.findUnique({ where: { id: schoolId } }))?.active,
    'SCHOOL_DISABLED',
    403,
  );
}
export async function requireManagedClass(
  actor: Actor,
  classId: string,
  tx: Prisma.TransactionClient = prisma,
  allowArchived = false,
) {
  const cls = await tx.teachingClass.findUnique({
    where: { id: classId },
    include: { offering: { include: { course: true } } },
  });
  ensure(cls?.schoolId && (allowArchived || !cls.archived), 'CLASS_UNAVAILABLE', 403);
  requireSchoolScope(actor, cls.schoolId);
  ensure(cls.offering.course.schoolId === cls.schoolId, 'SCOPE_MISMATCH', 403);
  ensure(
    (await tx.school.findUnique({ where: { id: cls.schoolId } }))?.active,
    'SCHOOL_DISABLED',
    403,
  );
  if (!allowArchived) requireOpenOffering(cls.offering);
  ensure(['SITE_ADMIN', 'SCHOOL_ADMIN', 'TEACHER'].includes(actor.kind ?? ''), 'FORBIDDEN', 403);
  if (actor.kind === 'TEACHER')
    ensure(
      await tx.teachingGrant.findUnique({
        where: { userId_classId: { userId: actor.id, classId } },
      }),
      'CLASS_FORBIDDEN',
      403,
    );
  return cls;
}
export async function requireManagedAccount(
  actor: Actor,
  id: string,
  tx: Prisma.TransactionClient = prisma,
  schoolId?: string,
) {
  const target = await tx.user.findUniqueOrThrow({ where: { id } });
  ensure(!schoolId || target.schoolId === schoolId, 'SCOPE_MISMATCH', 403);
  ensure(target.schoolId && target.id !== actor.id, 'ACCOUNT_FORBIDDEN', 403);
  requireIdentityManager(actor, target.schoolId, AccountKind.parse(target.kind));
  if (actor.kind === 'TEACHER')
    ensure(
      await tx.enrollment.findFirst({
        where: {
          userId: id,
          teachingClass: {
            schoolId: actor.schoolId,
            grants: { some: { userId: actor.id } },
            archived: false,
            offering: { archived: false, course: { schoolId: actor.schoolId, archived: false } },
          },
        },
      }),
      'ACCOUNT_FORBIDDEN',
      403,
    );
  return target;
}
