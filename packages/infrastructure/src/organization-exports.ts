import type { Prisma } from '@prisma/client';
import type { PeopleExportQuery } from '@tuheng/contracts';
import { prisma } from '@tuheng/database';
import { ensure, type Actor } from '@tuheng/domain';
import type { z } from 'zod';
import { requireManagedClass } from './organization-access';
import { peopleOrder, peopleScope, personColumns } from './organization-queries';
import { xlsxList } from './xlsx-list';

const statusColumns = ['账号状态', '是否改密', '邮箱绑定状态', '最近登录时间'];
const loginDate = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  dateStyle: 'short',
  timeStyle: 'medium',
  hourCycle: 'h23',
});
function statusValues(row: Prisma.UserGetPayload<{ select: typeof personColumns }>) {
  return [
    row.active ? '启用' : '停用',
    row.mustChangePassword ? '待首次改密' : '已改密',
    row.emailVerifiedAt ? '已绑定' : '未绑定',
    row.lastLoginAt ? loginDate.format(row.lastLoginAt) : '',
  ];
}

export async function exportClassRoster(actor: Actor, schoolId: string, classId: string) {
  const cls = await requireManagedClass(actor, classId, prisma, true);
  ensure(cls.schoolId === schoolId, 'SCOPE_MISMATCH', 403);
  const accounts = await prisma.user.findMany({
    where: { schoolId, kind: 'STUDENT', enrollments: { some: { classId } } },
    select: personColumns,
    orderBy: [{ studentNumber: 'asc' }, { id: 'asc' }],
  });
  const workbook = await xlsxList(
    '班级花名册',
    ['班级', '课程', '学期', '学号', '姓名', ...statusColumns],
    accounts.map((row) => [
      cls.name,
      cls.offering.course.title,
      cls.offering.term,
      row.studentNumber,
      row.name,
      ...statusValues(row),
    ]),
    [24, 24, 20, 18, 18, 14, 16, 16, 26],
  );
  await prisma.auditLog.create({
    data: {
      actorId: actor.id,
      action: 'CLASS_ROSTER_EXPORTED',
      resourceId: classId,
      details: { schoolId, count: accounts.length },
    },
  });
  return workbook;
}

export async function exportPeople(
  actor: Actor,
  schoolId: string,
  search: z.input<typeof PeopleExportQuery>,
) {
  ensure(actor.kind === 'SITE_ADMIN' || actor.kind === 'SCHOOL_ADMIN', 'FORBIDDEN', 403);
  const { where, scopedClass, statusFilter } = await peopleScope(actor, schoolId, search);
  const school = await prisma.school.findUniqueOrThrow({
    where: { id: schoolId },
    select: { name: true },
  });
  const relation = {
    where: { teachingClass: scopedClass },
    select: { teachingClass: { select: { name: true } } },
  } as const;
  const accounts = await prisma.user.findMany({
    where,
    select: { ...personColumns, enrollments: relation, grants: relation },
    orderBy: peopleOrder,
  });
  const role =
    search.kind === 'TEACHER' ? '教师' : search.kind === 'SCHOOL_ADMIN' ? '学校管理员' : '学生';
  const workbook = await xlsxList(
    '人员名单',
    ['学校', '身份', '姓名', role === '学生' ? '学号' : '登录 ID', '教学班', ...statusColumns],
    accounts.map((row) => [
      school.name,
      role,
      row.name,
      row.studentNumber ?? row.loginId,
      (row.kind === 'STUDENT' ? row.enrollments : row.grants)
        .map(({ teachingClass }) => teachingClass.name)
        .join('、'),
      ...statusValues(row),
    ]),
    [24, 16, 18, 18, 30, 14, 16, 16, 26],
  );
  await prisma.auditLog.create({
    data: {
      actorId: actor.id,
      action: 'PEOPLE_EXPORTED',
      resourceId: schoolId,
      details: { schoolId, kind: search.kind ?? 'STUDENT', statusFilter, count: accounts.length },
    },
  });
  return workbook;
}
