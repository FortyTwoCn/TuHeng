import type { Prisma } from '@prisma/client';
import { prisma } from '@tuheng/database';
import { studentRows, type StudentRow } from '@tuheng/contracts';
import { ensure, planStudentAdmissions, requireIdentityManager, type Actor } from '@tuheng/domain';
import { lockOrganization } from './teaching-catalog';
import {
  organizationBatchIds,
  requireManagedAccount,
  requireManagedClass,
} from './organization-access';
import { createAccountInTransaction, createDeliveryBatch } from './organization-provisioning';

type Tx = Prisma.TransactionClient;
async function lockClasses(tx: Tx, actor: Actor, schoolId: string, classIds: string[]) {
  requireIdentityManager(actor, schoolId, 'STUDENT');
  await lockOrganization(tx, actor, schoolId);
  for (const id of classIds)
    ensure((await requireManagedClass(actor, id, tx)).schoolId === schoolId, 'SCOPE_MISMATCH', 403);
}
async function recordChange(
  tx: Tx,
  actor: Actor,
  schoolId: string,
  action: string,
  resourceId: string,
  details: Prisma.InputJsonObject,
) {
  await tx.school.update({ where: { id: schoolId }, data: { rosterVersion: { increment: 1 } } });
  await tx.auditLog.create({ data: { actorId: actor.id, action, resourceId, details } });
}
async function provisionMembers(
  actor: Actor,
  schoolId: string,
  classIds: string[],
  rows: StudentRow[],
  paste: boolean,
) {
  ensure(actor.kind !== 'TEACHER' || classIds.length, 'CLASS_REQUIRED');
  const members = studentRows.parse(rows);
  return prisma.$transaction(
    async (tx) => {
      await lockClasses(tx, actor, schoolId, classIds);
      const existing = await tx.user.findMany({
        where: { schoolId, studentNumber: { in: members.map((r) => r.studentNumber) } },
        select: { id: true, name: true, kind: true, active: true, studentNumber: true },
      });
      const admissions = planStudentAdmissions(members, existing);
      const created = admissions.filter((member) => !member.accountId).length;
      const batch = created
        ? await createDeliveryBatch(tx, actor, schoolId, paste ? 'CLASS_PASTE' : 'ACCOUNT_CREATED')
        : null;
      const studentIds: string[] = [];
      for (const { row, accountId } of admissions) {
        studentIds.push(
          accountId ??
            (await createAccountInTransaction(tx, { ...row, schoolId, kind: 'STUDENT' }, batch!.id))
              .id,
        );
      }
      const joined = await tx.enrollment.createMany({
        data: classIds.flatMap((classId) => studentIds.map((userId) => ({ classId, userId }))),
        skipDuplicates: true,
      });
      if (created || joined.count)
        await recordChange(
          tx,
          actor,
          schoolId,
          paste ? 'CLASS_MEMBERS_PASTED' : 'STUDENT_MEMBERSHIP_UPSERTED',
          paste ? classIds[0] : studentIds[0],
          { classIds, studentIds, created: paste ? created : !!created, joined: joined.count },
        );
      return {
        id: studentIds[0],
        reused: !created,
        created,
        joined: joined.count,
        credentialBatchId: batch?.id,
        credentialKind: 'STUDENT' as const,
      };
    },
    { timeout: 60000 },
  );
}
export function upsertStudentMembership(
  actor: Actor,
  input: StudentRow & { schoolId: string; classIds: string[] },
) {
  return provisionMembers(actor, input.schoolId, [...new Set(input.classIds)], [input], false);
}
export function pasteClassMembers(
  actor: Actor,
  input: { schoolId: string; classId: string; rows: StudentRow[] },
) {
  return provisionMembers(actor, input.schoolId, [input.classId], input.rows, true);
}
export async function batchClassMembership(
  actor: Actor,
  { schoolId, classId, studentIds }: { schoolId: string; classId: string; studentIds: string[] },
) {
  const ids = organizationBatchIds(studentIds);
  return prisma.$transaction(async (tx) => {
    await lockClasses(tx, actor, schoolId, [classId]);
    const count = await tx.user.count({
      where: { id: { in: ids }, schoolId, kind: 'STUDENT', active: true },
    });
    ensure(count === ids.length, 'SCOPE_MISMATCH', 403);
    if (actor.kind === 'TEACHER')
      for (const id of ids) await requireManagedAccount(actor, id, tx, schoolId);
    const joined = await tx.enrollment.createMany({
      data: ids.map((userId) => ({ userId, classId })),
      skipDuplicates: true,
    });
    if (joined.count)
      await recordChange(tx, actor, schoolId, 'CLASS_MEMBERS_JOINED', classId, {
        studentIds: ids,
        joined: joined.count,
      });
    return { joined: joined.count };
  });
}
export async function transferStudent(
  actor: Actor,
  {
    schoolId,
    studentId,
    classId,
    targetClassId,
  }: { schoolId: string; studentId: string; classId: string; targetClassId: string },
) {
  await batchChangeClassMembers(
    actor,
    { schoolId, classId, targetClassId, studentIds: [studentId] },
    true,
  );
  return { studentId, classId: targetClassId };
}

export async function requireClassMembers(
  tx: Tx,
  schoolId: string,
  classId: string,
  studentIds: string[],
  requireActive: boolean,
) {
  const count = await tx.enrollment.count({
    where: {
      classId,
      userId: { in: studentIds },
      user: { schoolId, kind: 'STUDENT', ...(requireActive ? { active: true } : {}) },
    },
  });
  ensure(count === studentIds.length, 'MEMBERSHIP_CHANGED', 409);
}

export async function batchChangeClassMembers(
  actor: Actor,
  {
    schoolId,
    classId,
    targetClassId,
    studentIds,
  }: {
    schoolId: string;
    classId: string;
    targetClassId?: string;
    studentIds: string[];
  },
  singleTransfer = false,
) {
  ensure(classId !== targetClassId, 'TRANSFER_SAME_CLASS');
  const ids = organizationBatchIds(studentIds);
  return prisma.$transaction(async (tx) => {
    await lockClasses(tx, actor, schoolId, targetClassId ? [classId, targetClassId] : [classId]);
    if (singleTransfer) {
      const student = await requireManagedAccount(actor, ids[0], tx, schoolId);
      ensure(student.kind === 'STUDENT' && student.active, 'ACCOUNT_FORBIDDEN', 403);
    }
    await requireClassMembers(tx, schoolId, classId, ids, !!targetClassId);
    const removed = await tx.enrollment.deleteMany({ where: { classId, userId: { in: ids } } });
    ensure(removed.count === ids.length, 'MEMBERSHIP_CHANGED', 409);
    if (targetClassId)
      await tx.enrollment.createMany({
        data: ids.map((userId) => ({ userId, classId: targetClassId })),
        skipDuplicates: true,
      });
    if (singleTransfer)
      await recordChange(tx, actor, schoolId, 'STUDENT_TRANSFERRED', ids[0], {
        classId,
        targetClassId,
      });
    else
      await recordChange(
        tx,
        actor,
        schoolId,
        targetClassId ? 'CLASS_MEMBERS_TRANSFERRED' : 'CLASS_MEMBERS_REMOVED',
        classId,
        {
          schoolId,
          studentIds: ids,
          count: ids.length,
          ...(targetClassId ? { targetClassId } : {}),
        },
      );
    return { count: ids.length };
  });
}
export async function changeClassMembership(
  actor: Actor,
  classId: string,
  studentId: string,
  joined: boolean,
) {
  const cls = await requireManagedClass(actor, classId);
  await prisma.$transaction(async (tx) => {
    await lockOrganization(tx, actor, cls.schoolId!);
    await requireManagedClass(actor, classId, tx);
    const student = await tx.user.findUnique({ where: { id: studentId } });
    ensure(
      student?.kind === 'STUDENT' &&
        student.schoolId === cls.schoolId &&
        (!joined || student.active),
      'SCOPE_MISMATCH',
      403,
    );
    if (joined && actor.kind === 'TEACHER')
      await requireManagedAccount(actor, studentId, tx, cls.schoolId!);
    if (joined)
      await tx.enrollment.upsert({
        where: { userId_classId: { userId: studentId, classId } },
        create: { userId: studentId, classId },
        update: {},
      });
    else await tx.enrollment.deleteMany({ where: { userId: studentId, classId } });
    await tx.school.update({
      where: { id: cls.schoolId! },
      data: { rosterVersion: { increment: 1 } },
    });
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: joined ? 'CLASS_MEMBER_JOINED' : 'CLASS_MEMBER_LEFT',
        resourceId: classId,
        details: { studentId },
      },
    });
  });
  return { classId, studentId };
}
