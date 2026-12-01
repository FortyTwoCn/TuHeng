import ExcelJS from 'exceljs';
import { afterAll, describe, expect, it } from 'vitest';
import { database, prisma } from '@tuheng/database';
import { assignmentDetails } from '@tuheng/domain';
import {
  batchChangeClassMembers,
  batchClassMembership,
  batchResetAccountPasswords,
  batchSetAccountActive,
  changeClassMembership,
} from '../../packages/infrastructure/src/organization';
import {
  classDetail,
  people,
  studentClassDetail,
} from '../../packages/infrastructure/src/organization-queries';
import {
  exportClassRoster,
  exportPeople,
} from '../../packages/infrastructure/src/organization-exports';
import { reauthenticate } from '../../packages/infrastructure/src/identity-security';
import {
  downloadCredentials,
  prepareCredentialDownload,
} from '../../packages/infrastructure/src/credential-delivery';
import {
  exportRosterIssues,
  mapRosterImport,
  previewRosterImport,
} from '../../packages/infrastructure/src/roster-import';
import { parseRosterXlsx } from '../../packages/infrastructure/src/roster-xlsx';
import { adminAudit, recentTeachingAudit } from '../../packages/infrastructure/src/audit-queries';
import {
  classLesson,
  classNotice,
  organizationActor,
  organizationScenario,
} from '../organization-m17-fixture';
import { resetIdentityFixtureThrottle } from '../identity-fixture';

async function sheetOf(bytes: Buffer) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes as unknown as ExcelJS.Buffer);
  return workbook.worksheets[0];
}
function values(sheet: ExcelJS.Worksheet, row: number) {
  return Array.from(sheet.getRow(row).values as ExcelJS.CellValue[]).slice(1);
}
async function proofFor(a: ReturnType<typeof organizationActor>) {
  if (a.id === 'admin') await resetIdentityFixtureThrottle();
  return (await reauthenticate(a, process.env.SEED_PASSWORD!)).proof;
}
afterAll(() => prisma.$disconnect());

describe('M17 组织管理和班级工作台', () => {
  it('combines keyword, status and pagination within the selected role and school', async () => {
    const f = await organizationScenario(),
      a = organizationActor(f.admin),
      schoolId = f.school.id;
    const response = await people(a, schoolId, { kind: 'STUDENT', statusFilter: 'UNASSIGNED' });
    expect(response.items.map(({ studentNumber }) => studentNumber).sort()).toEqual([
      '0003',
      '0004',
    ]);
    expect(response.counts).toEqual({
      ALL: 4,
      UNASSIGNED: 2,
      PENDING_PASSWORD: 1,
      UNVERIFIED_EMAIL: 1,
      DISABLED: 1,
    });
    expect(
      await people(a, schoolId, { kind: 'STUDENT', q: '0002', statusFilter: 'UNVERIFIED_EMAIL' }),
    ).toMatchObject({ total: 1, items: [{ id: f.zhou.id }] });
    expect(
      await people(a, schoolId, { kind: 'STUDENT', q: '0001', statusFilter: 'DISABLED' }),
    ).toMatchObject({ total: 0, counts: { ALL: 1, DISABLED: 0 } });
    expect(
      await people(a, schoolId, { kind: 'STUDENT', statusFilter: 'PENDING_PASSWORD', page: '1' }),
    ).toMatchObject({ total: 1, items: [], page: 1 });
    expect(
      await people(a, schoolId, { kind: 'TEACHER', statusFilter: 'UNASSIGNED' }),
    ).toMatchObject({ total: 1, items: [{ id: f.unassignedTeacher.id }] });
    await expect(people(a, schoolId, { statusFilter: 'unknown' })).rejects.toThrow(
      'INVALID_PEOPLE_STATUS',
    );
    await expect(people(a, f.other.id, {})).rejects.toThrow('SCHOOL_FORBIDDEN');
    expect((await people(organizationActor(f.peer), schoolId, { kind: 'STUDENT' })).total).toBe(0);
  });

  it('transfers or removes a whole batch atomically and checks teacher access to both classes', async () => {
    const f = await organizationScenario(),
      a = organizationActor(f.teacher),
      schoolId = f.school.id;
    const input = { schoolId, classId: f.first.id, studentIds: [f.li.id, f.zhou.id] };
    await expect(
      batchChangeClassMembers(a, { ...input, targetClassId: f.privateClass.id }),
    ).rejects.toThrow('CLASS_FORBIDDEN');
    await expect(
      batchChangeClassMembers(a, { ...input, targetClassId: f.archived.id }),
    ).rejects.toThrow('CLASS_UNAVAILABLE');
    await expect(
      batchChangeClassMembers(a, { ...input, studentIds: [f.li.id, f.outsider.id] }),
    ).rejects.toThrow('MEMBERSHIP_CHANGED');
    await expect(
      batchChangeClassMembers(a, { ...input, studentIds: Array(201).fill(f.li.id) }),
    ).rejects.toThrow('INVALID_BATCH_SIZE');
    expect(await prisma.enrollment.count({ where: { classId: f.first.id } })).toBe(2);
    const race = await Promise.allSettled([
      batchChangeClassMembers(a, { ...input, targetClassId: f.second.id }),
      batchChangeClassMembers(a, { ...input, targetClassId: f.second.id }),
    ]);
    expect(race.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(await prisma.enrollment.count({ where: { classId: f.first.id } })).toBe(0);
    expect(await prisma.enrollment.count({ where: { classId: f.second.id } })).toBe(2);
    await expect(
      batchChangeClassMembers(a, {
        ...input,
        classId: f.second.id,
        studentIds: [f.wang.id, f.li.id],
      }),
    ).rejects.toThrow('MEMBERSHIP_CHANGED');
    expect(await batchChangeClassMembers(a, { ...input, classId: f.second.id })).toEqual({
      count: 2,
    });
    expect(await prisma.enrollment.count({ where: { classId: f.second.id } })).toBe(0);
    const admin = organizationActor(f.admin);
    expect(
      await batchClassMembership(admin, { ...input, studentIds: [f.li.id, f.wang.id] }),
    ).toEqual({ joined: 2 });
    expect(
      await prisma.auditLog.findFirst({
        where: { action: 'CLASS_MEMBERS_TRANSFERRED', resourceId: f.first.id },
      }),
    ).toMatchObject({ details: { count: 2, targetClassId: f.second.id } });
  });

  it('resets credentials in one delivery and invalidates only the selected members', async () => {
    const f = await organizationScenario(),
      a = organizationActor(f.teacher),
      schoolId = f.school.id;
    const input = { schoolId, classId: f.first.id, accountIds: [f.li.id, f.zhou.id], proof: 'bad' };
    await expect(batchResetAccountPasswords(a, input)).rejects.toThrow('RECENT_AUTH_REQUIRED');
    const proof = await proofFor(a);
    await expect(
      batchResetAccountPasswords(a, { ...input, proof, accountIds: [f.li.id, f.wang.id] }),
    ).rejects.toThrow('MEMBERSHIP_CHANGED');
    await expect(
      batchResetAccountPasswords(a, { schoolId, accountIds: [f.li.id], proof }),
    ).rejects.toThrow('IDENTITY_FORBIDDEN');
    const result = await batchResetAccountPasswords(a, { ...input, proof });
    expect(result).toMatchObject({ count: 2, credentialKind: 'STUDENT' });
    expect(await prisma.credentialDeliveryBatch.count({ where: { schoolId } })).toBe(1);
    expect(
      await prisma.credentialDeliveryItem.count({ where: { batchId: result.credentialBatchId } }),
    ).toBe(2);
    expect(await prisma.user.findUnique({ where: { id: f.li.id } })).toMatchObject({
      mustChangePassword: true,
      credentialVersion: f.li.credentialVersion + 1,
      tokenVersion: f.li.tokenVersion + 1,
    });
    expect(await prisma.user.findUnique({ where: { id: f.wang.id } })).toMatchObject({
      tokenVersion: f.wang.tokenVersion,
    });
    const ticket = await prepareCredentialDownload(a, result.credentialBatchId, 'STUDENT', proof);
    const cards = await downloadCredentials(a, ticket.token, 'cards');
    expect(
      Array.isArray(cards) && cards.length === 2 && cards.every((card) => !!card.password),
    ).toBe(true);
    const admin = organizationActor(f.admin);
    await expect(
      batchResetAccountPasswords(admin, {
        schoolId,
        accountIds: [f.li.id, f.teacher.id],
        proof: await proofFor(admin),
      }),
    ).rejects.toThrow('BATCH_RESET_TARGETS_INVALID');
  });

  it('rejects missing or cross-school selections and protects self and the last administrator', async () => {
    const f = await organizationScenario(),
      a = organizationActor(f.admin),
      schoolId = f.school.id;
    const input = { schoolId, active: false, proof: await proofFor(a) };
    await expect(
      batchSetAccountActive(a, { ...input, accountIds: [a.id, f.li.id] }),
    ).rejects.toThrow('CANNOT_DISABLE_SELF');
    for (const invalid of [f.outsider.id, 'unknown-account']) {
      await expect(
        batchSetAccountActive(a, { ...input, accountIds: [f.li.id, invalid] }),
      ).rejects.toThrow('BATCH_ACCOUNTS_INVALID');
      expect((await prisma.user.findUniqueOrThrow({ where: { id: f.li.id } })).active).toBe(true);
    }
    await expect(
      batchSetAccountActive(a, { ...input, accountIds: [f.li.id], proof: 'bad' }),
    ).rejects.toThrow('RECENT_AUTH_REQUIRED');
    const accounts = { ...input, accountIds: [f.li.id, f.disabled.id] };
    expect(await batchSetAccountActive(a, accounts)).toEqual({ count: 1, unchanged: 1 });
    expect(await batchSetAccountActive(a, { ...accounts, active: true })).toEqual({
      count: 2,
      unchanged: 0,
    });
    expect(await prisma.user.findUnique({ where: { id: f.li.id } })).toMatchObject({
      active: true,
      tokenVersion: f.li.tokenVersion + 2,
    });
    const root = organizationActor(f.seed);
    const rootInput = { ...input, proof: await proofFor(root) };
    await expect(
      batchSetAccountActive(root, { ...rootInput, accountIds: [f.admin.id, f.backup.id] }),
    ).rejects.toThrow('LAST_ACTIVE_SCHOOL_ADMIN');
    const disabling = await Promise.allSettled(
      [f.admin.id, f.backup.id].map((id) =>
        batchSetAccountActive(root, { ...rootInput, accountIds: [id] }),
      ),
    );
    expect(disabling.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(
      await prisma.user.count({ where: { schoolId, kind: 'SCHOOL_ADMIN', active: true } }),
    ).toBe(1);
  });

  it('exports scoped XLSX data with text identifiers and no email or credential values', async () => {
    const f = await organizationScenario(),
      schoolId = f.school.id;
    const t = organizationActor(f.teacher),
      a = organizationActor(f.admin);
    await expect(
      exportClassRoster(organizationActor(f.peer), schoolId, f.first.id),
    ).rejects.toThrow('CLASS_FORBIDDEN');
    await expect(exportClassRoster(organizationActor(f.li), schoolId, f.first.id)).rejects.toThrow(
      'FORBIDDEN',
    );
    await expect(exportPeople(t, schoolId, {})).rejects.toThrow('FORBIDDEN');
    await expect(exportPeople(a, f.other.id, {})).rejects.toThrow('SCHOOL_FORBIDDEN');
    const roster = await sheetOf(await exportClassRoster(t, schoolId, f.first.id));
    expect(values(roster, 1)).toEqual([
      '班级',
      '课程',
      '学期',
      '学号',
      '姓名',
      '账号状态',
      '是否改密',
      '邮箱绑定状态',
      '最近登录时间',
    ]);
    expect(values(roster, 2)).toEqual([
      f.first.name,
      f.course.title,
      f.offering.term,
      '0001',
      '李明',
      '启用',
      '已改密',
      '已绑定',
      '2026/12/1 09:02:03',
    ]);
    const list = await sheetOf(
      await exportPeople(a, schoolId, {
        kind: 'STUDENT',
        q: '00',
        statusFilter: 'PENDING_PASSWORD',
      }),
    );
    expect(list.rowCount).toBe(2);
    expect(list.getRow(2).values).toEqual(
      expect.arrayContaining(['周妍', '0002', '待首次改密', '未绑定']),
    );
    for (const sheet of [roster, list]) {
      const values = JSON.stringify(sheet.getSheetValues());
      for (const forbidden of [
        f.li.email,
        f.li.passwordHash,
        f.zhou.email,
        f.zhou.passwordHash,
        f.outsider.name,
      ])
        expect(values).not.toContain(forbidden);
    }
  });

  it('exports original mapped columns for both format and preflight errors and checks batch ownership', async () => {
    const f = await organizationScenario(),
      a = organizationActor(f.admin),
      schoolId = f.school.id;
    const workbook = new ExcelJS.Workbook(),
      source = workbook.addWorksheet('原始名单');
    source.addRows([
      ['学生姓名', '学号', '辅助列', '班级', '教师名'],
      ['新同学', 312, '备注 A', f.first.name, f.teacher.name],
      ['王宁', '0003', '备注 B', f.first.name, f.teacher.name],
    ]);
    const input = {
      schoolId,
      offeringId: f.offering.id,
      kind: 'SCHOOL' as const,
      filename: '名单.xlsx',
      bytes: Buffer.from(await workbook.xlsx.writeBuffer()),
      columnMap: { 教师名: 5, 班级: 4, 学号: 2, 学生姓名: 1 },
    };
    const invalid = await previewRosterImport(a, input);
    expect(invalid).toMatchObject({
      rows: [
        { row: 2, studentNumber: '312' },
        { row: 3, studentNumber: '0003' },
      ],
      errors: [{ row: 2, column: '学号' }],
    });
    const issues = await sheetOf(await exportRosterIssues(a, input));
    expect(issues.rowCount).toBe(2);
    expect(values(issues, 1)).toEqual([
      '学生姓名',
      '学号',
      '辅助列',
      '班级',
      '教师名',
      '错误列',
      '错误原因',
    ]);
    expect(issues.getRow(2).values).toEqual(
      expect.arrayContaining([312, '备注 A', '学号', expect.stringContaining('学号必须是文本')]),
    );
    issues.getCell('B2').value = '000312';
    const fixed = Buffer.from(await issues.workbook.xlsx.writeBuffer());
    expect(
      (await parseRosterXlsx(fixed, input.filename, input.kind, input.columnMap)).errors,
    ).toEqual([]);
    source.getCell('B2').value = '0001';
    const valid = { ...input, bytes: Buffer.from(await workbook.xlsx.writeBuffer()) };
    const preview = await previewRosterImport(a, valid);
    if (!('id' in preview) || !preview.id) throw Error('Expected mapping preview');
    expect(preview.analysis?.teacherMatches).toEqual([
      { group: f.teacher.name, teacherId: f.teacher.id },
    ]);
    await expect(
      exportRosterIssues(organizationActor(f.backup), valid, preview.id),
    ).rejects.toThrow('IMPORT_FORBIDDEN');
    await expect(exportRosterIssues(a, input, preview.id)).rejects.toThrow(
      'IMPORT_FINGERPRINT_MISMATCH',
    );
    const mapped = await mapRosterImport(a, preview.id, {
      version: 2,
      teachers: { [f.teacher.name]: { teacherId: f.teacher.id, confirmed: true } },
    });
    expect(mapped.analysis?.errors).toMatchObject([{ row: 2, column: '学号' }]);
    const mappedIssues = await sheetOf(await exportRosterIssues(a, valid, preview.id));
    expect(mappedIssues.rowCount).toBe(2);
    expect(mappedIssues.getRow(2).values).toEqual(
      expect.arrayContaining(['0001', '备注 A', expect.stringContaining('姓名冲突')]),
    );
  });

  it('resolves student progress and notices using enrollment, publication and recipient scope', async () => {
    const f = await organizationScenario(),
      schoolId = f.school.id;
    const a = organizationActor(f.li),
      t = organizationActor(f.teacher);
    await prisma.enrollment.create({ data: { classId: f.second.id, userId: a.id } });
    const { assignment, question } = await classLesson(f, f.first.id, '机械班投影作业');
    await classLesson(f, f.second.id, '另一个班级作业');
    await classLesson(f, f.first.id, '排除当前学生', { exclude: [a.id] });
    await classLesson(f, f.first.id, '未到开放时间', { startsAt: new Date(Date.now() + 60000) });
    await classLesson(f, f.first.id, '尚未发布作业', { draft: true });
    const item = await prisma.assignmentItem.findFirstOrThrow({
      where: { assignmentId: assignment.id },
    });
    const submission = await prisma.submission.create({
      data: { userId: a.id, itemId: item.id, draftAssetIds: [] },
    });
    const attempt = await prisma.submissionAttempt.create({
      data: {
        ownerId: a.id,
        submissionId: submission.id,
        questionVersionId: question.id,
        version: 1,
        source: 'ASSIGNMENT',
        idempotencyKey: 'M17-' + submission.id,
      },
    });
    const status = await classDetail(t, schoolId, f.first.id);
    expect(status.assignments).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: assignment.id,
          submitted: 1,
          classSize: 2,
          pending: 1,
          reviewId: attempt.id,
        }),
      ]),
    );
    expect(status.assignments.map((row) => row.title)).not.toContain('另一个班级作业');
    const grade = await prisma.gradeDecision.create({
      data: {
        attemptId: attempt.id,
        teacherId: t.id,
        revision: 1,
        points: 85,
        items: [],
        feedback: '',
        annotations: [],
        publishedAt: new Date(),
      },
    });
    await prisma.submissionAttempt.update({
      where: { id: attempt.id },
      data: { publishedDecisionId: grade.id },
    });
    const ownClass = await classNotice(f, '本班通知', f.first.id);
    const wholeSchool = await classNotice(f, '学校通知');
    await classNotice(f, '另一个班的通知', f.second.id);
    await classNotice(f, '私有通知草稿', f.first.id, { draft: true });
    await classNotice(f, '排除当前学生的通知', f.first.id, { exclude: [a.id] });
    const detail = await studentClassDetail(a, schoolId, f.first.id);
    expect(detail.teachers).toEqual([{ name: '张老师' }]);
    expect(detail.announcements.map(({ id }) => id).sort()).toEqual(
      [ownClass.id, wholeSchool.id].sort(),
    );
    expect(detail.assignments).toMatchObject([
      { id: assignment.id, questions: 1, submitted: 1, graded: 1, resultId: attempt.id },
    ]);
    expect(
      (await studentClassDetail(organizationActor(f.zhou), schoolId, f.first.id)).assignments.find(
        (row) => row.id === assignment.id,
      ),
    ).toMatchObject({ submitted: 0, graded: 0 });
    await expect(
      studentClassDetail(organizationActor(f.outsider), schoolId, f.first.id),
    ).rejects.toThrow('SCHOOL_FORBIDDEN');
    await expect(studentClassDetail(a, schoolId, f.privateClass.id)).rejects.toThrow(
      'CLASS_NOT_FOUND',
    );
    await expect(classDetail(organizationActor(f.peer), schoolId, f.first.id)).rejects.toThrow(
      'CLASS_FORBIDDEN',
    );

    const legacy = await prisma.assignment.create({
      data: {
        classId: f.first.id,
        title: '历史班级作业',
        creatorId: t.id,
        status: 'PUBLISHED',
        startsAt: new Date(Date.now() - 1000),
        dueAt: new Date(Date.now() + 1000),
      },
    });
    const managementDetail = await assignmentDetails(
      database,
      organizationActor(f.admin),
      legacy.id,
    );
    expect(managementDetail).toMatchObject({ manager: true, teacher: false });
  });

  it('matches audit events by business names and category with stable pagination', async () => {
    const f = await organizationScenario(),
      a = organizationActor(f.teacher);
    await changeClassMembership(a, f.first.id, f.li.id, true);
    await changeClassMembership(a, f.first.id, f.zhou.id, true);
    const root = organizationActor(f.seed);
    const list = await adminAudit(root, { category: 'ORGANIZATION', q: f.first.name }, 1);
    expect(list.total).toBeGreaterThanOrEqual(2);
    expect(list.items[0].label).toBe('学生加入班级');
    const next = await adminAudit(
      root,
      { category: 'ORGANIZATION', q: f.first.name, page: '1' },
      1,
    );
    expect(next.items[0].id).not.toBe(list.items[0].id);
    const withName = await adminAudit(root, { category: 'ORGANIZATION', q: '0001' });
    expect(
      withName.items.some((row) => row.summary === '张老师 · 将 李明（0001） 加入 「机械2401班」'),
    ).toBe(true);
    expect(await adminAudit(root, { category: 'SYSTEM', q: f.first.name })).toMatchObject({
      total: 0,
    });
    expect(await recentTeachingAudit(a)).toHaveLength(2);
    expect(await recentTeachingAudit(organizationActor(f.peer))).toEqual([]);
    await expect(adminAudit(a, {})).rejects.toThrow('FORBIDDEN');
  });
});
