import { prisma } from '@tuheng/database';
import { ensure, type Actor } from '@tuheng/domain';
export async function resolveAdminSchool(
  actor: Actor,
  explicit: string | undefined,
  choose: boolean,
  remembered?: string,
) {
  ensure(actor.kind === 'SITE_ADMIN' && !actor.onboarding, 'FORBIDDEN', 403);
  const preferred = explicit ?? remembered;
  const selected = preferred
    ? await prisma.school.findFirst({
        where: { id: preferred, active: true },
        select: { id: true },
      })
    : null;
  if (choose) {
    const valid =
      remembered &&
      (remembered === preferred
        ? selected
        : await prisma.school.findFirst({
            where: { id: remembered, active: true },
            select: { id: true },
          }));
    return { schoolId: undefined, cookie: valid ? remembered : undefined };
  }
  if (selected) return { schoolId: selected.id, cookie: selected.id };
  const enabled = await prisma.school.findMany({
    where: { active: true },
    select: { id: true },
    take: 2,
  });
  ensure(explicit === undefined || enabled.length === 0, 'SCHOOL_DISABLED', 403);
  const schoolId = enabled.length === 1 ? enabled[0].id : undefined;
  return { schoolId, cookie: schoolId };
}
