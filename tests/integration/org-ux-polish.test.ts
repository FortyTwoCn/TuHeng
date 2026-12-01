import { beforeAll, describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { prisma } from '@tuheng/database';
import type { Actor } from '@tuheng/domain';
import { loadIdentity } from '../../packages/infrastructure/src/identity-auth';
import {
  reauthenticate,
  lockRecentAuthentication,
} from '../../packages/infrastructure/src/identity-security';
import {
  batchClassMembership,
  pasteClassMembers,
  transferStudent,
  changeClassMembership,
  createClass,
  createTeacher,
  updateClass,
  updateAccount,
  upsertStudentMembership,
  resetAccountPassword,
} from '../../packages/infrastructure/src/organization';
import { createCourse, createOffering } from '../../packages/infrastructure/src/teaching-catalog';
import { classCandidates } from '../../packages/infrastructure/src/organization-queries';
import {
  downloadCredentials,
  prepareCredentialDownload,
  listCredentialDeliveries,
} from '../../packages/infrastructure/src/credential-delivery';
import { pendingCredentialCount } from '../../packages/infrastructure/src/credential-queries';
import { resolveAdminSchool } from '../../packages/infrastructure/src/admin-school-context';
import { activeTermRange } from '../fixtures';
import { resetIdentityFixtureThrottle } from '../identity-fixture';
let root: Actor,
  admin: Actor,
  teacher: Actor,
  schoolId: string,
  peer: string,
  first: string,
  second: string,
  proof: string,
  studentId: string;
const password = process.env.SEED_PASSWORD!;
beforeAll(async () => {
  await resetIdentityFixtureThrottle();
  const seed = await prisma.user.findUniqueOrThrow({ where: { id: 'admin' } });
  root = await loadIdentity(seed.id, 'STAFF', seed.tokenVersion, false);
  schoolId = (await prisma.school.create({ data: { name: '凭据验收学校', code: randomUUID() } }))
    .id;
  async function account(kind: 'SCHOOL_ADMIN' | 'TEACHER', name: string) {
    const email = randomUUID() + '@example.invalid';
    const u = await prisma.user.create({
      data: {
        schoolId,
        kind,
        name,
        roles: [kind],
        realm: 'STAFF',
        email,
        emailNormalized: email,
        emailVerifiedAt: new Date(),
        loginId: randomUUID(),
        mustChangePassword: false,
        passwordHash: seed.passwordHash,
      },
    });
    return loadIdentity(u.id, 'STAFF', u.tokenVersion, false);
  }
  admin = await account('SCHOOL_ADMIN', '校管');
  teacher = await account('TEACHER', '教师甲');
  peer = (await account('TEACHER', '教师乙')).id;
  proof = (await reauthenticate(admin, password)).proof;
  const course = await createCourse(admin, { schoolId, title: '图学', code: 'G' });
  const offering = await createOffering(admin, {
    schoolId,
    courseId: course.id,
    term: '秋',
    ...activeTermRange(),
  });
  [first, second] = await Promise.all(
    ['甲班', '乙班'].map(
      async (name) =>
        (
          await createClass(admin, {
            schoolId,
            name,
            teacherId: teacher.id,
            offeringId: offering.id,
          })
        ).id,
    ),
  );
});
describe.sequential('M16 scoped membership, assignment and delivery', () => {
  it('serializes concurrent co-teacher removal and requires proof for all grant changes', async () => {
    await updateClass(admin, first, { name: '一班' });
    for (const fields of [
      { teacherId: peer },
      { fromTeacherId: teacher.id, teacherId: peer },
      { removeTeacherId: peer },
      { archived: false },
    ])
      await expect(updateClass(admin, first, { name: '一班', ...fields })).rejects.toThrow(
        'RECENT_AUTH_REQUIRED',
      );
    await updateClass(admin, first, { teacherId: peer }, proof);
    const tproof = (await reauthenticate(teacher, password)).proof;
    await expect(
      updateClass(teacher, first, { removeTeacherId: peer }, tproof),
    ).rejects.toMatchObject({ status: 403 });
    const ops = await Promise.allSettled(
      [peer, teacher.id].map((removeTeacherId) =>
        updateClass(admin, first, { removeTeacherId }, proof),
      ),
    );
    expect(ops.filter((r) => r.status === 'rejected')).toMatchObject([
      { reason: { status: 409, message: 'LAST_CLASS_TEACHER' } },
    ]);
    expect(await prisma.teachingGrant.count({ where: { classId: first } })).toBe(1);
    await updateClass(admin, first, { teacherId: teacher.id }, proof);
  });
  it('reuses school numbers, rolls back bad rows, and creates one batch on concurrent paste', async () => {
    const existing = await upsertStudentMembership(admin, {
      schoolId,
      classIds: [],
      name: '已有',
      studentNumber: '0001',
    });
    studentId = existing.id;
    const rows = [
        { name: '新生', studentNumber: '0002' },
        { name: '已有', studentNumber: '0001' },
      ],
      op = { schoolId, classId: first, rows };
    const before = await prisma.credentialDeliveryBatch.count({ where: { schoolId } });
    await expect(
      pasteClassMembers(admin, { ...op, rows: [rows[0], { ...rows[1], name: '错名' }] }),
    ).rejects.toThrow('STUDENT_IDENTITY_CONFLICT');
    expect(await prisma.user.count({ where: { schoolId, studentNumber: '0002' } })).toBe(0);
    const results = await Promise.all([pasteClassMembers(admin, op), pasteClassMembers(admin, op)]);
    expect(results.map((r) => r.created).sort()).toEqual([0, 1]);
    expect(await prisma.credentialDeliveryBatch.count({ where: { schoolId } })).toBe(before + 1);
    expect(await prisma.enrollment.count({ where: { classId: first } })).toBe(2);
    expect((await classCandidates(admin, schoolId, { classId: first })).total).toBe(0);
    const candidates = await classCandidates(admin, schoolId, { classId: second, q: '0001' });
    expect(candidates.items.map((s) => s.id)).toEqual([studentId]);
    expect(
      (await classCandidates(admin, schoolId, { classId: second, unassigned: '1' })).total,
    ).toBe(0);
    await expect(
      batchClassMembership(admin, {
        schoolId,
        classId: second,
        studentIds: [studentId, 'student'],
      }),
    ).rejects.toMatchObject({ status: 403 });
    expect(await prisma.enrollment.count({ where: { classId: second } })).toBe(0);
    const inactive = await upsertStudentMembership(admin, {
      schoolId,
      classIds: [],
      name: '停用',
      studentNumber: '0099',
    });
    await updateAccount(admin, inactive.id, { active: false }, proof, schoolId);
    await expect(
      batchClassMembership(admin, {
        schoolId,
        classId: second,
        studentIds: [studentId, inactive.id],
      }),
    ).rejects.toMatchObject({ status: 403 });
    const others = await prisma.user.findMany({
      where: { schoolId, studentNumber: { in: ['0001', '0002'] } },
      select: { id: true },
    });
    expect(
      (
        await batchClassMembership(admin, {
          schoolId,
          classId: second,
          studentIds: others.map((u) => u.id),
        })
      ).joined,
    ).toBe(2);
  });
  it('transfers atomically without dropping other enrollments or allowing foreign targets', async () => {
    await expect(
      transferStudent(admin, { schoolId, studentId, classId: first, targetClassId: 'class-demo' }),
    ).rejects.toMatchObject({ status: 403 });
    expect(await prisma.enrollment.count({ where: { userId: studentId } })).toBe(2);
    await transferStudent(admin, { schoolId, studentId, classId: first, targetClassId: second });
    expect(
      await prisma.enrollment.findMany({ where: { userId: studentId }, select: { classId: true } }),
    ).toEqual([{ classId: second }]);
    await expect(
      transferStudent(admin, { schoolId, studentId, classId: first, targetClassId: second }),
    ).rejects.toThrow('MEMBERSHIP_CHANGED');
    expect(
      await prisma.auditLog.count({
        where: { resourceId: studentId, action: 'STUDENT_TRANSFERRED' },
      }),
    ).toBe(1);
    await updateAccount(admin, studentId, { name: '更名' }, undefined, schoolId);
    for (const change of [{ studentNumber: '011' }, { active: true }])
      await expect(
        updateAccount(admin, studentId, { name: '更名', ...change }, undefined, schoolId),
      ).rejects.toThrow('RECENT_AUTH_REQUIRED');
  });
  it('issues scoped one-use cards, counts only unclaimed credentials and retains Excel replenishment', async () => {
    const t = await createTeacher(admin, { schoolId, name: '张华' }),
      id = t.credentialBatchId;
    const batch = (await listCredentialDeliveries(admin, schoolId, 0, id)).items[0];
    expect(batch).toMatchObject({
      title: '新建教师 · 张华（' + t.loginId + '）',
      subtitle: '首次登录需修改密码并验证邮箱。',
      creator: '校管',
      available: 1,
    });
    const before = await pendingCredentialCount(admin, schoolId);
    await expect(prepareCredentialDownload(admin, id, 'TEACHER', '')).rejects.toThrow(
      'RECENT_AUTH_REQUIRED',
    );
    const legacy = await prepareCredentialDownload(admin, id, 'TEACHER', proof);
    await expect(downloadCredentials(admin, legacy.token, 'card')).rejects.toThrow(
      'CARD_KIND_FORBIDDEN',
    );
    const { token } = await prepareCredentialDownload(admin, id, 'TEACHER', proof);
    await expect(downloadCredentials(teacher, token, 'cards')).rejects.toThrow('DOWNLOAD_EXPIRED');
    const cards = await downloadCredentials(admin, token, 'cards');
    expect(cards.map((c) => [c.name, c.loginId, c.school])).toEqual([
      ['张华', t.loginId, '凭据验收学校'],
    ]);
    expect(cards[0].password.length > 12).toBe(true);
    await expect(downloadCredentials(admin, token, 'cards')).rejects.toThrow('DOWNLOAD_EXPIRED');
    expect(await pendingCredentialCount(admin, schoolId)).toEqual({
      batches: before.batches - 1,
      people: before.people - 1,
    });
    const excel = await prepareCredentialDownload(admin, id, 'TEACHER', proof);
    expect((await downloadCredentials(admin, excel.token)).bytes.length).toBeGreaterThan(0);
    const reset = await resetAccountPassword(admin, t.id, proof, schoolId);
    expect(
      (await listCredentialDeliveries(admin, schoolId, 0, reset.credentialBatchId)).items[0].title,
    ).toContain('重置密码 · 张华');
    const logs = await prisma.auditLog.findMany({
      where: { action: 'INITIAL_CREDENTIALS_DOWNLOADED', resourceId: id },
    });
    expect(logs).toHaveLength(2);
    expect(JSON.stringify(logs).includes(cards[0].password)).toBe(false);
    const bulk = await pasteClassMembers(admin, {
      schoolId,
      classId: first,
      rows: Array.from({ length: 6 }, (_, i) => ({ name: '学生' + i, studentNumber: 'B' + i })),
    });
    const ticket = await prepareCredentialDownload(
      admin,
      bulk.credentialBatchId!,
      'STUDENT',
      proof,
    );
    await expect(downloadCredentials(admin, ticket.token, 'cards')).rejects.toMatchObject({
      message: 'CARD_BATCH_TOO_LARGE',
      status: 409,
    });
    await expect(downloadCredentials(admin, ticket.token)).rejects.toThrow('DOWNLOAD_EXPIRED');
  });
  it('rechecks teacher ownership and current class grants when a prepared ticket is used', async () => {
    const owned = await upsertStudentMembership(teacher, {
      schoolId,
      classIds: [first],
      name: '范围学生',
      studentNumber: 'SCOPE',
    });
    const unassigned = await upsertStudentMembership(admin, {
      schoolId,
      classIds: [],
      name: '未分班',
      studentNumber: 'SCOPE0',
    });
    await expect(changeClassMembership(teacher, first, unassigned.id, true)).rejects.toThrow(
      'ACCOUNT_FORBIDDEN',
    );
    await expect(
      batchClassMembership(teacher, { schoolId, classId: first, studentIds: [unassigned.id] }),
    ).rejects.toThrow('ACCOUNT_FORBIDDEN');
    const tproof = (await reauthenticate(teacher, password)).proof;
    await expect(
      prepareCredentialDownload(teacher, owned.credentialBatchId!, 'TEACHER', tproof),
    ).rejects.toThrow('IDENTITY_FORBIDDEN');
    const ticket = await prepareCredentialDownload(
      teacher,
      owned.credentialBatchId!,
      'STUDENT',
      tproof,
    );
    await prisma.enrollment.delete({
      where: { userId_classId: { userId: owned.id, classId: first } },
    });
    await expect(downloadCredentials(teacher, ticket.token, 'cards')).rejects.toThrow(
      'ACCOUNT_FORBIDDEN',
    );
    const foreign = await upsertStudentMembership(admin, {
      schoolId,
      classIds: [first],
      name: '校管创建',
      studentNumber: 'SCOPE2',
    });
    await expect(
      prepareCredentialDownload(teacher, foreign.credentialBatchId!, 'STUDENT', tproof),
    ).rejects.toMatchObject({ status: 403 });
  });
  it('rejects foreign or disabled context, and invalidates server proof on manual lock', async () => {
    expect((await resolveAdminSchool(root, schoolId, false, 'school-demo')).schoolId).toBe(
      schoolId,
    );
    await expect(resolveAdminSchool(admin, 'school-demo', false)).rejects.toMatchObject({
      status: 403,
    });
    const disabled = await prisma.school.create({
      data: { name: '已停用', code: randomUUID(), active: false },
    });
    expect((await resolveAdminSchool(root, undefined, false, disabled.id)).cookie).toBeUndefined();
    await expect(resolveAdminSchool(root, disabled.id, false, schoolId)).rejects.toThrow(
      'SCHOOL_DISABLED',
    );
    const t = await createTeacher(admin, { schoolId, name: '锁定前签发' });
    const ticket = await prepareCredentialDownload(admin, t.credentialBatchId, 'TEACHER', proof);
    await lockRecentAuthentication(admin, proof);
    await expect(downloadCredentials(admin, ticket.token, 'cards')).rejects.toThrow(
      'RECENT_AUTH_REQUIRED',
    );
    await expect(downloadCredentials(admin, ticket.token, 'cards')).rejects.toThrow(
      'DOWNLOAD_EXPIRED',
    );
    await expect(updateClass(admin, first, { archived: true }, proof)).rejects.toThrow(
      'RECENT_AUTH_REQUIRED',
    );
  });
});
