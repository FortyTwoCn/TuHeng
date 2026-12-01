import { getOffering, lockOrganization, requireOpenOffering } from './teaching-catalog';
import { hash } from 'bcryptjs';
import { prisma } from '@tuheng/database';
import {
  ensure,
  requireIdentityManager,
  organizationRequiresProof,
  requireRemainingClassTeacher,
  schoolAdministratorPolicy,
  termLifecycle,
  type Actor,
} from '@tuheng/domain';
import { encryptSecret } from './secret-store';
import {
  invalidateCredentials,
  requireRecentAuthentication,
  temporaryPassword,
} from './identity-security';

import {
  createAccountInTransaction,
  createDeliveryBatch,
  nextLoginId,
} from './organization-provisioning';
import {
  requireActiveSchool,
  requireManagedAccount,
  requireManagedClass,
} from './organization-access';
export {
  createAccountInTransaction,
  createDeliveryBatch,
  nextLoginId,
} from './organization-provisioning';
export {
  requireActiveSchool,
  requireManagedAccount,
  requireManagedClass,
} from './organization-access';
export {
  changeClassMembership,
  upsertStudentMembership,
  batchClassMembership,
  pasteClassMembers,
  transferStudent,
} from './class-memberships';

export async function createSchoolWithAdmin(
  actor: Actor,
  input: { name: string; administratorName: string },
  proof: string,
) {
  ensure(actor.kind === 'SITE_ADMIN' && !actor.onboarding, 'FORBIDDEN', 403);
  await requireRecentAuthentication(actor, proof);
  return prisma.$transaction(async (tx) => {
    const code = await nextLoginId(tx, 'S');
    const school = await tx.school.create({ data: { code, name: input.name } });
    const batch = await createDeliveryBatch(tx, actor, school.id);
    const account = await createAccountInTransaction(
      tx,
      { name: input.administratorName, kind: 'SCHOOL_ADMIN', schoolId: school.id, loginId: code },
      batch.id,
    );
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: 'SCHOOL_CREATED',
        resourceId: school.id,
        details: { accountId: account.id },
      },
    });
    return {
      school,
      accountId: account.id,
      loginId: account.loginId,
      credentialBatchId: batch.id,
      credentialKind: account.kind,
    };
  });
}
export async function createTeacher(actor: Actor, input: { schoolId: string; name: string }) {
  requireIdentityManager(actor, input.schoolId, 'TEACHER');
  await requireActiveSchool(actor, input.schoolId);
  return prisma.$transaction(async (tx) => {
    await lockOrganization(tx, actor, input.schoolId);
    const batch = await createDeliveryBatch(tx, actor, input.schoolId);
    const user = await createAccountInTransaction(tx, { ...input, kind: 'TEACHER' }, batch.id);
    await tx.school.update({
      where: { id: input.schoolId },
      data: { rosterVersion: { increment: 1 } },
    });
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: 'TEACHER_CREATED',
        resourceId: user.id,
        details: { schoolId: input.schoolId },
      },
    });
    return {
      id: user.id,
      loginId: user.loginId,
      credentialBatchId: batch.id,
      credentialKind: user.kind,
    };
  });
}
export async function createSchoolAdministrator(
  actor: Actor,
  input: { schoolId: string; name: string },
  proof: string,
) {
  ensure(actor.kind === 'SITE_ADMIN', 'FORBIDDEN', 403);
  await requireRecentAuthentication(actor, proof);
  return prisma.$transaction(async (tx) => {
    await lockOrganization(tx, actor, input.schoolId, { allowDisabledSchool: true });
    const batch = await createDeliveryBatch(tx, actor, input.schoolId);
    const user = await createAccountInTransaction(
      tx,
      { ...input, kind: 'SCHOOL_ADMIN', loginId: await nextLoginId(tx, 'S') },
      batch.id,
    );
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: 'SCHOOL_ADMIN_CREATED',
        resourceId: user.id,
        details: { schoolId: input.schoolId },
      },
    });
    return {
      id: user.id,
      loginId: user.loginId,
      credentialBatchId: batch.id,
      credentialKind: user.kind,
    };
  });
}
export async function createClass(
  actor: Actor,
  input: { schoolId: string; offeringId: string; name: string; teacherId: string },
) {
  await requireActiveSchool(actor, input.schoolId);
  ensure(
    actor.kind !== 'STUDENT' && (actor.kind !== 'TEACHER' || input.teacherId === actor.id),
    'FORBIDDEN',
    403,
  );
  return prisma.$transaction(async (tx) => {
    await lockOrganization(tx, actor, input.schoolId);
    const teacher = await tx.user.findUnique({ where: { id: input.teacherId } });
    const offering = await getOffering(tx, input.schoolId, input.offeringId);
    requireOpenOffering(offering);
    ensure(
      !(await tx.teachingClass.findFirst({
        where: {
          offeringId: offering.id,
          name: input.name,
          grants: { some: { userId: input.teacherId } },
        },
      })),
      'CLASS_NAME_CONFLICT',
      409,
    );
    ensure(
      teacher?.kind === 'TEACHER' &&
        teacher.schoolId === input.schoolId &&
        teacher.active &&
        offering?.course.schoolId === input.schoolId,
      'SCOPE_MISMATCH',
      403,
    );
    const cls = await tx.teachingClass.create({
      data: {
        schoolId: input.schoolId,
        offeringId: input.offeringId,
        name: input.name,
        grants: { create: { userId: input.teacherId } },
      },
    });
    await tx.school.update({
      where: { id: input.schoolId },
      data: { rosterVersion: { increment: 1 } },
    });
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: 'CLASS_CREATED',
        resourceId: cls.id,
        details: { schoolId: input.schoolId },
      },
    });
    return { ...cls, ...termLifecycle(offering) };
  });
}
export async function resetAccountPassword(
  actor: Actor,
  id: string,
  proof: string,
  schoolId?: string,
) {
  const initial = await requireManagedAccount(actor, id, prisma, schoolId);
  await requireRecentAuthentication(actor, proof);
  const password = temporaryPassword(),
    expiresAt = new Date(Date.now() + 86400000);
  return prisma.$transaction(async (tx) => {
    await lockOrganization(tx, actor, initial.schoolId!);
    const target = await requireManagedAccount(actor, id, tx, schoolId);
    ensure(target.active, 'ACCOUNT_DISABLED', 403);
    await invalidateCredentials(tx, id);
    const user = await tx.user.update({
      where: { id },
      data: {
        passwordHash: await hash(password, 12),
        credentialVersion: { increment: 1 },
        tokenVersion: { increment: 1 },
        mustChangePassword: true,
        passwordExpiresAt: new Date(Date.now() + 7 * 86400000),
      },
    });
    const batch = await createDeliveryBatch(tx, actor, target.schoolId!, 'PASSWORD_RESET');
    const secret = await tx.secretRecord.create({
      data: { ...encryptSecret(password, 'TEMPORARY_PASSWORD'), expiresAt },
    });
    await tx.credentialDeliveryItem.create({
      data: {
        batchId: batch.id,
        accountId: id,
        credentialVersion: user.credentialVersion,
        secretId: secret.id,
        expiresAt,
      },
    });
    await tx.auditLog.create({
      data: { actorId: actor.id, action: 'ACCOUNT_PASSWORD_RESET', resourceId: id, details: {} },
    });
    return { credentialBatchId: batch.id, credentialKind: target.kind };
  });
}
export async function updateAccount(
  actor: Actor,
  id: string,
  input: { name?: string; studentNumber?: string; active?: boolean },
  proof?: string,
  schoolId?: string,
) {
  ensure(actor.kind === 'SITE_ADMIN' || actor.kind === 'SCHOOL_ADMIN', 'IDENTITY_FORBIDDEN', 403);
  const target = await requireManagedAccount(actor, id, prisma, schoolId);
  const sensitive =
    target.kind === 'SCHOOL_ADMIN' || organizationRequiresProof('update-account', input);
  if (sensitive) await requireRecentAuthentication(actor, proof);
  ensure(
    input.studentNumber === undefined || target.kind === 'STUDENT',
    'STUDENT_NUMBER_NOT_APPLICABLE',
  );
  await prisma.$transaction(async (tx) => {
    await lockOrganization(tx, actor, target.schoolId!, {
      allowDisabledSchool: target.kind === 'SCHOOL_ADMIN',
    });
    // Read again after locking the school: two concurrent disable requests must not
    // both count the same other administrator as the one that will remain enabled.
    const current = await requireManagedAccount(actor, id, tx, schoolId);
    if (current.kind === 'SCHOOL_ADMIN' && current.active && input.active === false) {
      const activeCount = await tx.user.count({
        where: { schoolId: current.schoolId, kind: 'SCHOOL_ADMIN', active: true },
      });
      ensure(schoolAdministratorPolicy(activeCount).canDisable, 'LAST_ACTIVE_SCHOOL_ADMIN', 409);
    }
    await tx.user.update({
      where: { id },
      data: {
        name: input.name,
        studentNumber: input.studentNumber,
        active: input.active,
        ...(sensitive ? { tokenVersion: { increment: 1 } } : {}),
      },
    });
    await tx.school.update({
      where: { id: target.schoolId! },
      data: { rosterVersion: { increment: 1 } },
    });
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: 'ACCOUNT_UPDATED',
        resourceId: id,
        details: { fields: Object.keys(input) },
      },
    });
  });
  return { id };
}
export async function setSchoolActive(actor: Actor, id: string, active: boolean, proof: string) {
  ensure(actor.kind === 'SITE_ADMIN', 'FORBIDDEN', 403);
  await requireRecentAuthentication(actor, proof);
  return prisma.$transaction(async (tx) => {
    await lockOrganization(tx, actor, id, { allowDisabledSchool: true });
    if (active) {
      const activeCount = await tx.user.count({
        where: { schoolId: id, kind: 'SCHOOL_ADMIN', active: true },
      });
      ensure(schoolAdministratorPolicy(activeCount).canEnableSchool, 'SCHOOL_ADMIN_REQUIRED', 409);
    }
    const affected = await tx.user.count({ where: { schoolId: id } });
    await tx.school.update({ where: { id }, data: { active, rosterVersion: { increment: 1 } } });
    await tx.user.updateMany({ where: { schoolId: id }, data: { tokenVersion: { increment: 1 } } });
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: active ? 'SCHOOL_ENABLED' : 'SCHOOL_DISABLED',
        resourceId: id,
        details: { affected },
      },
    });
    return { affected };
  });
}
export async function updateClass(
  actor: Actor,
  classId: string,
  input: {
    archived?: boolean;
    teacherId?: string;
    fromTeacherId?: string;
    removeTeacherId?: string;
    name?: string;
  },
  proof?: string,
) {
  const cls = await requireManagedClass(actor, classId, prisma, true);
  if (organizationRequiresProof('update-class', input))
    await requireRecentAuthentication(actor, proof);
  const adjustingGrants = !!(input.teacherId || input.fromTeacherId || input.removeTeacherId);
  ensure(actor.kind !== 'TEACHER' || !adjustingGrants, 'HANDOFF_REQUIRES_SCHOOL_ADMIN', 403);
  ensure(!input.fromTeacherId || input.teacherId, 'HANDOFF_TARGET_REQUIRED');
  ensure(
    !input.removeTeacherId || (!input.teacherId && !input.fromTeacherId),
    'CONFLICTING_GRANT_CHANGE',
  );
  await prisma.$transaction(async (tx) => {
    await lockOrganization(tx, actor, cls.schoolId!);
    const current = await requireManagedClass(actor, classId, tx, true);
    requireOpenOffering(current.offering);
    ensure(
      !current.archived || (input.archived === false && !adjustingGrants && !input.name),
      'CLASS_ARCHIVED',
      409,
    );
    if (input.name) {
      const grants = await tx.teachingGrant.findMany({ where: { classId } });
      ensure(
        !(await tx.teachingClass.findFirst({
          where: {
            id: { not: classId },
            offeringId: cls.offeringId,
            name: input.name,
            grants: { some: { userId: { in: grants.map((g) => g.userId) } } },
          },
        })),
        'CLASS_NAME_CONFLICT',
        409,
      );
      await tx.teachingClass.update({ where: { id: classId }, data: { name: input.name } });
    }
    if (input.removeTeacherId) {
      const removed = await tx.teachingGrant.deleteMany({
        where: { classId, userId: input.removeTeacherId },
      });
      ensure(removed.count === 1, 'GRANT_CHANGED', 409);
      requireRemainingClassTeacher(await tx.teachingGrant.count({ where: { classId } }));
    }
    if (input.teacherId) {
      const teacher = await tx.user.findUnique({ where: { id: input.teacherId } });
      ensure(
        teacher?.kind === 'TEACHER' && teacher.active && teacher.schoolId === cls.schoolId,
        'SCOPE_MISMATCH',
        403,
      );
      if (input.fromTeacherId) {
        ensure(input.fromTeacherId !== input.teacherId, 'HANDOFF_SAME_TEACHER');
        const removed = await tx.teachingGrant.deleteMany({
          where: { classId, userId: input.fromTeacherId },
        });
        ensure(removed.count === 1, 'GRANT_CHANGED', 409);
      }
      ensure(
        !(await tx.teachingClass.findFirst({
          where: {
            offeringId: cls.offeringId,
            name: input.name ?? current.name,
            id: { not: classId },
            grants: { some: { userId: teacher.id } },
          },
        })),
        'CLASS_NAME_CONFLICT',
        409,
      );
      await tx.teachingGrant.upsert({
        where: { userId_classId: { userId: teacher.id, classId } },
        create: { userId: teacher.id, classId },
        update: {},
      });
    }
    if (input.archived !== undefined)
      await tx.teachingClass.update({ where: { id: classId }, data: { archived: input.archived } });
    await tx.school.update({
      where: { id: cls.schoolId! },
      data: { rosterVersion: { increment: 1 } },
    });
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: 'CLASS_UPDATED',
        resourceId: classId,
        details: { ...input, publishedRecipientsUnchanged: true },
      },
    });
  });
  return { classId };
}

export async function renameSchool(actor: Actor, id: string, name: string, proof: string) {
  ensure(actor.kind === 'SITE_ADMIN', 'FORBIDDEN', 403);
  await requireRecentAuthentication(actor, proof);
  ensure(name.trim().length > 0 && name.trim().length <= 100, 'SCHOOL_NAME_INVALID');
  return prisma.$transaction(async (tx) => {
    const school = await tx.school.update({ where: { id }, data: { name: name.trim() } });
    await tx.auditLog.create({
      data: { actorId: actor.id, action: 'SCHOOL_RENAMED', resourceId: id, details: {} },
    });
    return school;
  });
}
