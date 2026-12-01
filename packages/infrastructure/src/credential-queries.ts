import type { Prisma } from '@prisma/client';
import { prisma } from '@tuheng/database';
import type { DeliveryKind } from '@tuheng/contracts';
import {
  ensure,
  initialCredentialIsAvailable,
  requireIdentityManager,
  requiresVerifiedEmail,
  requireSchoolScope,
  type Actor,
} from '@tuheng/domain';

export function deliveryKinds(actor: Actor): DeliveryKind[] {
  if (actor.kind === 'SITE_ADMIN') return ['SCHOOL_ADMIN', 'TEACHER', 'STUDENT'];
  return actor.kind === 'SCHOOL_ADMIN' ? ['TEACHER', 'STUDENT'] : ['STUDENT'];
}
type Batch = {
  id: string;
  schoolId: string | null;
  expiresAt: Date;
  items: {
    id: string;
    accountId: string;
    secretId: string;
    credentialVersion: number;
    expiresAt: Date;
    deliveredAt: Date | null;
  }[];
};
export async function deliveryItems(
  actor: Actor,
  batches: Batch[],
  db: Prisma.TransactionClient = prisma,
  filterTeacherScope = true,
) {
  const items = batches.flatMap((b) => b.items);
  const [accounts, secrets] = await Promise.all([
    db.user.findMany({
      where: {
        id: { in: items.map((i) => i.accountId) },
        kind: { in: deliveryKinds(actor) },
        ...(filterTeacherScope && actor.kind === 'TEACHER'
          ? {
              enrollments: {
                some: {
                  teachingClass: {
                    schoolId: actor.schoolId,
                    archived: false,
                    grants: { some: { userId: actor.id } },
                    offering: {
                      archived: false,
                      course: { archived: false, schoolId: actor.schoolId },
                    },
                  },
                },
              },
            }
          : {}),
      },
      select: {
        id: true,
        schoolId: true,
        kind: true,
        realm: true,
        name: true,
        loginId: true,
        studentNumber: true,
        active: true,
        mustChangePassword: true,
        credentialVersion: true,
        passwordExpiresAt: true,
      },
    }),
    db.secretRecord.findMany({
      where: { id: { in: items.map((i) => i.secretId) } },
      select: { id: true, purpose: true, revokedAt: true, expiresAt: true },
    }),
  ]);
  const byAccount = new Map(accounts.map((u) => [u.id, u])),
    bySecret = new Map(secrets.map((s) => [s.id, s])),
    now = new Date();
  return new Map(
    batches.map((b) => [
      b.id,
      b.items.flatMap((item) => {
        const account = byAccount.get(item.accountId);
        if (!account || account.schoolId !== b.schoolId) return [];
        return [
          {
            item,
            account,
            available: initialCredentialIsAvailable(
              account,
              item,
              bySecret.get(item.secretId),
              b.expiresAt,
              now,
            ),
          },
        ];
      }),
    ]),
  );
}
const kindNames: Record<string, string> = {
  SCHOOL_ADMIN: '学校管理员',
  TEACHER: '教师',
  STUDENT: '学生',
};
function offeringId(scope: Prisma.JsonValue | undefined) {
  if (
    scope &&
    typeof scope === 'object' &&
    !Array.isArray(scope) &&
    typeof scope.offeringId === 'string'
  )
    return scope.offeringId;
}
export async function listCredentialDeliveries(
  actor: Actor,
  schoolId: string,
  page = 0,
  batchId?: string,
) {
  requireIdentityManager(actor, schoolId, 'STUDENT');
  const where = {
    schoolId,
    id: batchId,
    ...(actor.kind === 'TEACHER' ? { creatorId: actor.id } : {}),
  };
  const [batches, total] = await Promise.all([
    prisma.credentialDeliveryBatch.findMany({
      where,
      include: { items: true, rosterImport: { select: { scope: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: Math.max(0, page) * 10,
      take: 10,
    }),
    prisma.credentialDeliveryBatch.count({ where }),
  ]);
  const [items, creators, offerings] = await Promise.all([
    deliveryItems(actor, batches),
    prisma.user.findMany({
      where: { id: { in: batches.map((b) => b.creatorId) } },
      select: { id: true, name: true },
    }),
    prisma.courseOffering.findMany({
      where: {
        id: { in: batches.flatMap((b) => offeringId(b.rosterImport?.scope) ?? []) },
        course: { schoolId },
      },
      select: { id: true, term: true, course: { select: { title: true } } },
    }),
  ]);
  return {
    page,
    total,
    items: batches.map((b) => {
      const visible = items.get(b.id)!;
      const first = visible[0]?.account;
      const offering = offerings.find((o) => o.id === offeringId(b.rosterImport?.scope));
      let title = '凭据交付记录';
      let subtitle = '此批次没有当前权限范围内可见的账号。';
      if (first) {
        const who = first.name + '（' + (first.studentNumber ?? first.loginId) + '）';
        if (b.source === 'ROSTER_IMPORT' || b.source === 'CLASS_PASTE') {
          title =
            b.source === 'CLASS_PASTE'
              ? '粘贴入班 · 新建学生（' + visible.length + ' 人）'
              : ['名单导入', offering?.course.title, offering?.term].filter(Boolean).join(' · ') +
                '（新增 ' +
                visible.length +
                ' 人）';
          const names = visible
            .slice(0, 3)
            .map(({ account }) => account.name)
            .join('、');
          subtitle =
            '批次成员：' + names + (visible.length > 3 ? '等 ' + visible.length + ' 人' : '');
        } else if (b.source === 'PASSWORD_RESET') {
          title = '重置密码 · ' + who;
          subtitle = '此账号的旧临时密码和原有会话已撤销。';
        } else {
          title = '新建' + kindNames[first.kind] + ' · ' + who;
          subtitle = requiresVerifiedEmail(first)
            ? '首次登录需修改密码并验证邮箱。'
            : '首次登录需修改密码，可按需绑定邮箱。';
        }
      }
      return {
        id: b.id,
        title,
        subtitle,
        creator: first ? (creators.find((c) => c.id === b.creatorId)?.name ?? '历史账号') : '—',
        createdAt: b.createdAt,
        expiresAt: b.expiresAt,
        expired: b.expiresAt <= new Date(),
        available: visible.filter((v) => v.available).length,
        kinds: deliveryKinds(actor).map((kind) => {
          const rows = visible.filter((v) => v.account.kind === kind),
            available = rows.filter((v) => v.available).length;
          return { kind, total: rows.length, available, unavailable: rows.length - available };
        }),
      };
    }),
  };
}
export async function pendingCredentialCount(actor: Actor, schoolId?: string) {
  ensure(
    !actor.onboarding && (actor.kind === 'SITE_ADMIN' || actor.kind === 'SCHOOL_ADMIN'),
    'FORBIDDEN',
    403,
  );
  if (schoolId) requireSchoolScope(actor, schoolId);
  else ensure(actor.kind === 'SITE_ADMIN', 'SELECT_SCHOOL_REQUIRED');
  const schools = await prisma.school.findMany({
    where: { id: schoolId, active: true },
    select: { id: true },
  });
  const open = await prisma.credentialDeliveryBatch.findMany({
    where: {
      schoolId: { in: schools.map((s) => s.id) },
      expiresAt: { gt: new Date() },
      items: { some: { deliveredAt: null } },
    },
    include: { items: { where: { deliveredAt: null } } },
  });
  const available = await deliveryItems(actor, open);
  let batches = 0,
    people = 0;
  for (const rows of available.values()) {
    const n = rows.filter((r) => r.available).length;
    if (n) {
      batches++;
      people += n;
    }
  }
  return { batches, people };
}
