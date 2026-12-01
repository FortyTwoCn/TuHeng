import { describe, it, expect, vi } from 'vitest';
import { OrganizationCommand } from '@tuheng/contracts';
import {
  organizationRequiresProof,
  planStudentAdmissions,
  requireRemainingClassTeacher,
  type Actor,
} from '@tuheng/domain';
import { parseStudentPaste } from '../../apps/web/components/organization/parse-students';
import { schoolContextTarget } from '../../apps/web/lib/admin-school';
import { reauthKey } from '../../apps/web/components/identity/reauth-cache';
const schools = vi.hoisted(() => new Set<string>());
vi.mock('@tuheng/database', () => ({
  prisma: {
    school: {
      findFirst: async ({ where }: { where: { id: string; active: boolean } }) =>
        where.active && schools.has(where.id) ? { id: where.id } : null,
      findMany: async () => [...schools].slice(0, 2).map((id) => ({ id })),
    },
  },
}));
import { resolveAdminSchool } from '../../packages/infrastructure/src/admin-school-context';
describe('M16 organization contracts and scope', () => {
  it('preserves numbers and reports conflicting or malformed pasted lines', () => {
    expect(
      parseStudentPaste('001 王明\n002\t李华\r\n003,张平\n004，林芳').rows.map(
        (r) => r.studentNumber,
      ),
    ).toEqual(['001', '002', '003', '004']);
    expect(parseStudentPaste('001 王明\n001 林芳\n002').errors).toHaveLength(2);
    expect(
      OrganizationCommand.safeParse({
        operation: 'paste-class-members',
        schoolId: 's',
        classId: 'c',
        rows: [
          { studentNumber: '001', name: '张' },
          { studentNumber: '001', name: '王' },
        ],
      }).success,
    ).toBe(false);
  });
  it('plans new and reused accounts in input order and rejects disabled or mismatched identities', () => {
    const existing = { id: 's', name: '林芳', studentNumber: '001', active: true, kind: 'STUDENT' };
    const rows = [
      { studentNumber: '002', name: '王明' },
      { studentNumber: '001', name: '林芳' },
    ];
    expect(planStudentAdmissions(rows, [existing]).map((r) => r.accountId)).toEqual([
      undefined,
      's',
    ]);
    for (const change of [{ active: false }, { name: '其他姓名' }, { kind: 'TEACHER' }])
      expect(() => planStudentAdmissions(rows, [{ ...existing, ...change }])).toThrow(
        'STUDENT_IDENTITY_CONFLICT',
      );
  });
  it('requires proof for every sensitive field, including false values', () => {
    for (const op of ['update-account', 'update-class'])
      expect(organizationRequiresProof(op, { name: '改名' })).toBe(false);
    for (const key of ['active', 'studentNumber'])
      expect(organizationRequiresProof('update-account', { name: '改名', [key]: false })).toBe(
        true,
      );
    for (const key of ['teacherId', 'removeTeacherId', 'fromTeacherId', 'archived'])
      expect(organizationRequiresProof('update-class', { name: '班', [key]: false })).toBe(true);
    expect(() => requireRemainingClassTeacher(0)).toThrow('LAST_CLASS_TEACHER');
    expect(reauthKey('STAFF', 'a')).not.toBe(reauthKey('STUDENT', 'a'));
    expect(reauthKey('STAFF', 'a')).not.toBe(reauthKey('STAFF', 'b'));
  });
  it('resolves only enabled schools, honors explicit choice, and isolates admin preferences', async () => {
    const admin = { kind: 'SITE_ADMIN' } as Actor;
    schools.clear();
    expect(await resolveAdminSchool(admin, undefined, false, 'stale')).toEqual({
      cookie: undefined,
      schoolId: undefined,
    });
    expect(await resolveAdminSchool(admin, 'disabled', false, 'stale')).toEqual({
      cookie: undefined,
      schoolId: undefined,
    });
    schools.add('a');
    expect(await resolveAdminSchool(admin, undefined, false, 'stale')).toEqual({
      cookie: 'a',
      schoolId: 'a',
    });
    expect(await resolveAdminSchool(admin, undefined, true, 'stale')).toEqual({
      cookie: undefined,
      schoolId: undefined,
    });
    schools.add('b');
    expect((await resolveAdminSchool(admin, undefined, false)).schoolId).toBeUndefined();
    expect((await resolveAdminSchool(admin, undefined, false, 'a')).schoolId).toBe('a');
    expect(await resolveAdminSchool(admin, 'b', false, 'a')).toEqual({
      cookie: 'b',
      schoolId: 'b',
    });
    expect((await resolveAdminSchool(admin, 'b', true, 'a')).schoolId).toBeUndefined();
    await expect(resolveAdminSchool(admin, 'stale', false, 'a')).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      resolveAdminSchool({ ...admin, kind: 'SCHOOL_ADMIN' }, 'b', false),
    ).rejects.toMatchObject({ status: 403 });
    expect(schoolContextTarget('//other.example/admin/users')).toBeNull();
    expect(schoolContextTarget('/admin/../login')).toBeNull();
  });
});
