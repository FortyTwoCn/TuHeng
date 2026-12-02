import { randomUUID } from 'node:crypto';
import { database, prisma } from '@tuheng/database';
import {
  createAssignment,
  createQuestion,
  previewAnnouncement,
  publishAnnouncement,
  publishAssignment,
  saveAnnouncement,
  type Actor,
} from '@tuheng/domain';
import { activeTermRange, requestFixture } from './fixtures';
import { drawingPair } from './question-bank-fixture';

export async function organizationScenario() {
  if (!new URL(process.env.DATABASE_URL!).pathname.endsWith('_test'))
    throw Error('ISOLATED_TEST_DATABASE_REQUIRED');
  const code = randomUUID().slice(0, 8);
  const seed = await prisma.user.findUniqueOrThrow({ where: { id: 'admin' } });
  const school = await prisma.school.create({
    data: { code: 'M17-' + code, name: '机械设计学院' },
  });
  const other = await prisma.school.create({ data: { code: '外校-' + code, name: '另一学院' } });
  async function account(
    kind: 'SCHOOL_ADMIN' | 'TEACHER' | 'STUDENT',
    name: string,
    number: string,
    props: { schoolId?: string; pending?: boolean; active?: boolean; unverified?: boolean } = {},
  ) {
    const email = number + '-' + kind.toLowerCase() + '-' + code + '@example.invalid';
    return prisma.user.create({
      data: {
        name,
        kind,
        roles: [kind],
        email,
        emailNormalized: props.unverified ? null : email,
        emailVerifiedAt: props.unverified ? null : new Date(),
        loginId: kind === 'STUDENT' ? null : kind[0] + code + number,
        studentNumber: kind === 'STUDENT' ? number : null,
        passwordHash: seed.passwordHash,
        schoolId: props.schoolId ?? school.id,
        realm: kind === 'STUDENT' ? 'STUDENT' : 'STAFF',
        mustChangePassword: !!props.pending,
        active: props.active ?? true,
        lastLoginAt: new Date('2026-12-01T01:02:03Z'),
      },
    });
  }
  const [admin, backup, teacher, peer, unassignedTeacher, li, zhou, wang, disabled, outsider] =
    await Promise.all([
      account('SCHOOL_ADMIN', '教务管理员', '1'),
      account('SCHOOL_ADMIN', '备用管理员', '2'),
      account('TEACHER', '张老师', '1'),
      account('TEACHER', '周老师', '2'),
      account('TEACHER', '待分班教师', '3'),
      account('STUDENT', '李明', '0001'),
      account('STUDENT', '周妍', '0002', { pending: true, unverified: true }),
      account('STUDENT', '王宁', '0003'),
      account('STUDENT', '林敏', '0004', { active: false }),
      account('STUDENT', '外校学生', '0001', { schoolId: other.id, unverified: true }),
    ]);
  const course = await prisma.course.create({
    data: { schoolId: school.id, title: '工程图学', code: 'M17-' + code },
  });
  const offering = await prisma.courseOffering.create({
    data: { courseId: course.id, term: '2026 秋', ...activeTermRange() },
  });
  const [first, second, privateClass, archived] = await Promise.all(
    ['机械2401班', '机械2402班', '另一教师班', '已归档班'].map((name, i) =>
      prisma.teachingClass.create({
        data: {
          schoolId: school.id,
          name,
          offeringId: offering.id,
          archived: i === 3,
          grants: { create: { userId: i === 2 ? peer.id : teacher.id } },
        },
      }),
    ),
  );
  await prisma.enrollment.createMany({
    data: [
      { classId: first.id, userId: li.id },
      { classId: first.id, userId: zhou.id },
      { classId: archived.id, userId: wang.id },
    ],
  });
  return {
    school,
    other,
    seed,
    admin,
    backup,
    teacher,
    peer,
    unassignedTeacher,
    li,
    zhou,
    wang,
    disabled,
    outsider,
    course,
    offering,
    first,
    second,
    privateClass,
    archived,
  };
}

export function organizationActor(
  account: Awaited<ReturnType<typeof organizationScenario>>['li'],
): Actor {
  return {
    id: account.id,
    name: account.name,
    kind: account.kind as Actor['kind'],
    roles: account.roles as Actor['roles'],
    schoolId: account.schoolId,
    realm: account.realm as Actor['realm'],
    tokenVersion: account.tokenVersion,
    onboarding: false,
  };
}

export async function classLesson(
  fixture: Awaited<ReturnType<typeof organizationScenario>>,
  classId: string,
  title: string,
  options: { startsAt?: Date; draft?: boolean; exclude?: string[] } = {},
) {
  const a = organizationActor(fixture.teacher);
  const f = requestFixture();
  const question = await createQuestion(database, a, {
    ...drawingPair(),
    title: '三面投影视图',
    content: f.question.content,
    type: f.question.type,
    chapter: '',
    knowledgeIds: [],
    assetIds: [],
    reference: f.reference,
    rubric: { ...f.rubric, items: f.rubric.items.map((item) => ({ ...item, knowledgeIds: [] })) },
    confirmed: true,
  });
  const assignment = await createAssignment(database, a, {
    title,
    classId,
    questionVersionIds: [question.id],
    audience: {
      version: 1,
      schoolId: fixture.school.id,
      include: { classIds: [classId], studentIds: [], allEligibleInScope: false },
      exclude: { studentIds: options.exclude ?? [] },
    },
    startsAt: options.startsAt ?? new Date(Date.now() - 90_000),
    dueAt: new Date(Date.now() + 6 * 3600000),
    allowLate: false,
    maxAttempts: 2,
    releaseAnswers: false,
  });
  if (!options.draft) await publishAssignment(database, a, assignment.id);
  return { assignment, question };
}

export async function classNotice(
  fixture: Awaited<ReturnType<typeof organizationScenario>>,
  title: string,
  classId?: string,
  options: { draft?: boolean; exclude?: string[] } = {},
) {
  const a = organizationActor(fixture.admin);
  const input = {
    title,
    body: '请在下次课前完成课程练习。',
    audience: {
      scope: { kind: 'SCHOOL' as const, schoolId: fixture.school.id },
      allStudents: !classId,
      allTeachers: false,
      studentClassIds: classId ? [classId] : [],
      teacherClassIds: [],
      personIds: [],
      excludeIds: options.exclude ?? [],
    },
  };
  const saved = await saveAnnouncement(database, a, input);
  if (!options.draft) {
    const { fingerprint } = await previewAnnouncement(database, a, input);
    await publishAnnouncement(database, a, { id: saved.id, revision: saved.revision, fingerprint });
  }
  return saved;
}
