import { finishLineReference } from './answer-sheet';
import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { prisma } from '@tuheng/database';
import { computeTermStatus } from '@tuheng/domain';
import { draw } from './editor-controls';
import { termStatusLabels } from '../../apps/web/components/organization/TermPresentation';
import { selectOrganizationOption, prepareLogin, verifyIdentity } from './identity-login';
test('school catalog, teacher class deep link, school question versions and reviewer publication', async ({
  browser,
}) => {
  test.setTimeout(150000);
  const tag = randomUUID().slice(0, 8);
  const schoolPage = await browser.newPage({ viewport: { width: 1366, height: 768 } }),
    teacherPage = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const evidence = 'test-results/teaching-organization';
  mkdirSync(evidence, { recursive: true });
  try {
    const seed = await prisma.user.findUniqueOrThrow({ where: { id: 'teacher' } }),
      school = await prisma.school.create({
        data: { name: '图衡教学验证学校', code: 'UX-' + tag },
      });
    const login = async (page: Page, kind: 'SCHOOL_ADMIN' | 'TEACHER', name: string) => {
      const loginId = (kind === 'TEACHER' ? 'T' : 'S') + tag,
        email = loginId.toLowerCase() + '@test.invalid';
      const account = await prisma.user.create({
        data: {
          loginId,
          name,
          kind,
          roles: [kind],
          realm: 'STAFF',
          email,
          emailNormalized: email,
          emailVerifiedAt: new Date(),
          passwordHash: seed.passwordHash,
          schoolId: school.id,
          mustChangePassword: false,
        },
      });
      const id = await prepareLogin(page, 'teacher');
      await id.fill(loginId);
      await page.getByLabel('密码', { exact: true }).fill(process.env.SEED_PASSWORD!);
      await page.getByRole('button', { name: '登录', exact: true }).click();
      await expect(page).toHaveURL(kind === 'TEACHER' ? '/teacher/dashboard' : '/school/dashboard');
      return account;
    };
    const admin = await login(schoolPage, 'SCHOOL_ADMIN', '学校管理员'),
      teacher = await login(teacherPage, 'TEACHER', '陈老师');
    await expect(schoolPage.getByRole('heading', { name: '学校概览', exact: true })).toBeVisible();
    await schoolPage.getByRole('link', { name: '教学组织', exact: true }).first().click();
    await schoolPage.getByRole('button', { name: '新增课程', exact: true }).click();
    const drawer = schoolPage.getByRole('dialog');
    await drawer.getByLabel('课程名称').fill('工程制图');
    await drawer.getByLabel('本校课程编号').fill('EG01');
    await drawer.getByRole('button', { name: '保存', exact: true }).click();
    const courseLink = schoolPage.getByRole('link', { name: /工程制图.*EG01/ });
    const courseHref = await courseLink.getAttribute('href');
    await courseLink.click();
    const year = new Date().getUTCFullYear();
    for (const [term, start, end, status] of [
      ['2026秋', `${year - 1}-09-01T08:00`, `${year + 1}-01-31T18:00`, '进行中'],
      ['2027春', `${year + 1}-03-01T08:00`, `${year + 1}-06-30T18:00`, '未开始'],
    ]) {
      await schoolPage.getByRole('button', { name: '新增开课学期' }).click();
      await drawer.getByLabel('学期', { exact: true }).fill(term);
      await drawer.getByLabel('开启时间', { exact: true }).fill(start);
      await drawer.getByLabel('截止时间', { exact: true }).fill(start);
      await expect(drawer.getByText('截止时间必须晚于开启时间。', { exact: true })).toBeVisible();
      await drawer.getByLabel('截止时间', { exact: true }).fill(end);
      await drawer.getByRole('button', { name: '保存', exact: true }).click();
      await expect(
        schoolPage
          .getByRole('link', { name: new RegExp('^' + term + ' .*查看教学班') })
          .getByText(status, { exact: true }),
      ).toBeVisible();
    }
    await schoolPage.getByLabel('按学期状态筛选').selectOption('ACTIVE');
    await schoolPage.getByRole('button', { name: '查询', exact: true }).click();
    await expect(schoolPage.getByRole('link', { name: /^2027春 .*查看教学班/ })).toHaveCount(0);
    await schoolPage.getByRole('link', { name: '清除筛选', exact: true }).click();
    await expect(schoolPage.getByRole('link', { name: /^2027春 .*查看教学班/ })).toBeVisible();
    await expect(schoolPage.getByLabel('按学期状态筛选')).toHaveValue('');
    await schoolPage.screenshot({ path: evidence + '/school-catalog.png' });
    await schoolPage.getByRole('link', { name: /^2026秋 .*查看教学班/ }).click();
    await expect(schoolPage).toHaveURL((url) => /\/offerings\/[\w-]+$/.test(url.pathname));
    await teacherPage.goto('/teacher/classes');
    await teacherPage.getByRole('button', { name: '新增教学班' }).click();
    const td = teacherPage.getByRole('dialog');
    await td.getByLabel('班级名称').fill('制图一班');
    await selectOrganizationOption(td, '课程 / 学期', '2026秋');
    await td.getByRole('button', { name: '保存', exact: true }).click();
    await teacherPage.getByRole('link', { name: /制图一班/ }).click();
    await expect(teacherPage).toHaveURL((url) => /\/teacher\/classes\/[\w-]+$/.test(url.pathname));
    const classPath = new URL(teacherPage.url()).pathname;
    await teacherPage.reload();
    await expect(teacherPage.getByRole('heading', { name: '制图一班', exact: true })).toBeVisible();
    await expect(teacherPage.getByText('进行中', { exact: true })).toBeVisible();
    await teacherPage.getByRole('button', { name: '加入学生' }).click();
    await td.getByRole('button', { name: '新建 / 粘贴' }).click();
    await td.getByLabel('学号', { exact: true }).fill('000715');
    await td.getByLabel('学生姓名').fill('李同学');
    await td.getByRole('button', { name: '保存', exact: true }).click();
    await expect(teacherPage.getByText('李同学', { exact: true })).toBeVisible();
    for (const [width, height] of [
      [360, 800],
      [390, 844],
      [768, 1024],
      [1024, 768],
      [1366, 768],
      [1440, 900],
    ]) {
      await teacherPage.setViewportSize({ width, height });
      expect(
        await teacherPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      ).toBe(true);
      await expect(teacherPage.getByRole('button', { name: '+ 新增联合授课' })).toHaveCount(0);
      if (width === 390 || width === 1366)
        await teacherPage.screenshot({ path: evidence + '/teacher-class-' + width + '.png' });
    }
    await schoolPage.goto(classPath.replace('/teacher/', '/school/'));
    await expect(schoolPage.getByRole('button', { name: '+ 新增联合授课' })).toBeVisible();
    await schoolPage.goto('/school/dashboard');
    await schoolPage.screenshot({ path: evidence + '/school-overview.png' });
    await schoolPage.goto('/school/questions/new');
    const title = '画出点的投影 ' + tag;
    await schoolPage.getByLabel('题目名称').fill(title);
    await expect(schoolPage.getByLabel('作答方式', { exact: true })).toHaveValue('THREE_VIEW');
    await schoolPage.getByLabel('题目要求').fill('请补充点的水平投影并说明作图步骤。');
    await schoolPage.getByLabel('点的投影规律', { exact: true }).check();
    await draw(schoolPage, '实线');
    await schoolPage.getByRole('button', { name: /② 参考答案图形/ }).click();
    await draw(schoolPage, '虚线', 108, 92);

    await finishLineReference(schoolPage);
    await schoolPage.getByRole('button', { name: /下一步：预览/ }).click();
    await schoolPage.getByRole('button', { name: '确认无误，正式提交至题库' }).click();
    await expect(schoolPage).toHaveURL('/school/questions');
    await schoolPage.getByRole('link', { name: '编辑新版本' }).click();
    await schoolPage.getByLabel('题目名称').fill(title + ' 第二版');
    await schoolPage.getByRole('button', { name: /下一步：预览/ }).click();
    await schoolPage.getByRole('button', { name: '确认无误，正式提交至题库' }).click();
    await expect(schoolPage).toHaveURL('/school/questions');
    await schoolPage.goto('/school/assignments');
    await schoolPage.getByRole('link', { name: /布置作业/ }).click();
    await expect(schoolPage).toHaveURL('/school/assignments/new');
    await schoolPage.getByLabel('作业标题').fill(title);
    await schoolPage.getByLabel('开始时间（当前设备时区）').fill('2026-01-01T08:00');
    await schoolPage.getByLabel('截止时间（当前设备时区）').fill('2027-12-31T23:59');
    const picker = schoolPage.locator('.audience-picker');
    await picker.getByRole('button', { name: '清空选择', exact: true }).click();
    await expect(picker.getByText(/已选 0 人/).first()).toBeVisible();
    const recipient = picker.getByRole('checkbox', { name: /000715/ });
    await recipient.click();
    await expect(recipient).toBeChecked();
    await expect(picker.getByText(/已选 1 人/).first()).toBeVisible();
    await schoolPage
      .getByRole('group', { name: '默认复核教师' })
      .getByRole('checkbox', { name: /陈老师/ })
      .first()
      .check();
    await schoolPage
      .locator('.question-choice')
      .filter({ hasText: title + ' 第二版' })
      .getByRole('checkbox')
      .check();
    await schoolPage.getByRole('button', { name: '保存作业草稿' }).click();
    await expect(schoolPage).toHaveURL((url) =>
      /\/school\/assignments\/[\w-]+$/.test(url.pathname),
    );
    await schoolPage.getByRole('button', { name: '确认名单并正式发布' }).click();
    await expect(schoolPage.getByText('已发布', { exact: true })).toBeVisible();
    const published = await prisma.assignment.findFirstOrThrow({
      where: { creatorId: admin.id, title, status: 'PUBLISHED' },
    });
    expect(
      (await prisma.assignmentRecipient.findFirstOrThrow({ where: { assignmentId: published.id } }))
        .reviewerIds,
    ).toEqual([teacher.id]);
    await expect(schoolPage.getByRole('heading', { name: '学生提交', exact: true })).toHaveCount(0);
    expect((await schoolPage.request.get('/school/unknown-management-page')).status()).toBe(404);
    await schoolPage.goto(courseHref!);
    await schoolPage.getByRole('button', { name: '编辑课程' }).click();
    await drawer.getByLabel('课程名称').fill('工程制图基础');
    await drawer.getByRole('button', { name: '保存' }).click();
    await expect(
      schoolPage.getByRole('heading', { name: '工程制图基础', exact: true }),
    ).toBeVisible();
    await schoolPage.getByRole('link', { name: /^2027春 .*查看教学班/ }).click();
    const change = await schoolPage.request.post('/api/organization/update-offering', {
      headers: { origin: new URL(schoolPage.url()).origin },
      data: {
        schoolId: school.id,
        offeringId: new URL(schoolPage.url()).pathname.split('/').at(-1),
        startsAt: '2027-03-01T00:00:00Z',
        endsAt: '2027-03-01T00:00:00Z',
      },
    });
    expect(change.status()).toBe(400);
    expect(await change.json()).toMatchObject({ error: 'INVALID_TERM_RANGE' });
    await schoolPage.getByRole('button', { name: '编辑开课' }).click();
    await drawer.getByLabel('学期', { exact: true }).fill('2027春季');
    await expect(drawer.getByLabel('开启时间', { exact: true })).toHaveValue(
      `${year + 1}-03-01T08:00`,
    );
    await drawer.getByLabel('开启时间', { exact: true }).fill(`${year - 1}-03-01T08:00`);
    await drawer.getByLabel('截止时间', { exact: true }).fill(`${year - 1}-06-30T18:00`);
    await drawer.getByRole('button', { name: '保存' }).click();
    await expect(schoolPage.getByRole('heading', { name: /2027春季/ })).toBeVisible();
    await expect(
      schoolPage.getByText('已结束', { exact: true }).filter({ visible: true }),
    ).toBeVisible();
    for (const [type, path] of [
      ['开课', schoolPage.url()],
      ['课程', courseHref!],
    ] as const) {
      await schoolPage.goto(path);
      for (const action of ['归档', '恢复']) {
        const label = action + type;
        await schoolPage.getByRole('button', { name: label, exact: true }).click();
        await drawer.getByRole('button', { name: '确认' + label, exact: true }).click();
        await expect(
          schoolPage.getByRole('button', {
            name: (action === '归档' ? '恢复' : '归档') + type,
            exact: true,
          }),
        ).toBeVisible();
      }
    }
  } finally {
    await Promise.all([schoolPage.close(), teacherPage.close()]);
  }
});

test('mobile students can view their class term and only enrolled class details', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const fixture = await prisma.teachingClass.findUniqueOrThrow({
    where: { id: 'class-demo' },
    include: { offering: true },
  });
  const ownStatus = computeTermStatus(fixture.offering.startsAt, fixture.offering.endsAt);
  const input = await prepareLogin(page, 'student');
  await input.fill('student@tuheng.local');
  await page.getByLabel('密码', { exact: true }).fill(process.env.SEED_PASSWORD!);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page).toHaveURL('/student/dashboard');
  await page.goto('/student/classes');
  await page.getByLabel('按学期状态筛选').selectOption(ownStatus);
  await page.getByRole('button', { name: '查询', exact: true }).click();
  const cls = page.getByRole('link', { name: /机械工程 2601.*查看班级/ });
  await expect(cls.getByText(termStatusLabels[ownStatus], { exact: true })).toBeVisible();
  await cls.click();
  await expect(page.getByRole('heading', { name: fixture.name })).toBeVisible();
  await expect(page.locator('time').first()).toHaveAttribute(
    'datetime',
    fixture.offering.startsAt.toISOString(),
  );
  await expect(page.getByRole('link', { name: '查看班级作业' })).toBeVisible();
  expect(await page.getByRole('heading', { name: '班级成员' }).count()).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
  const unrelated = await prisma.teachingClass.create({
    data: { name: '未加入的班级', schoolId: fixture.schoolId, offeringId: fixture.offeringId },
  });
  expect((await page.request.get('/student/classes/' + unrelated.id)).status()).toBe(404);
});

test.describe('school details on touch-capable screens', () => {
  test.use({ hasTouch: true });
  test('site admin adds multiple administrators and cannot disable the last enabled account in the UI or API', async ({
    page,
  }) => {
    const code = 'FIX-' + randomUUID();
    const password = process.env.SEED_PASSWORD!;
    const account = await prepareLogin(page, 'admin');
    await account.fill('admin');
    await page.getByLabel('密码', { exact: true }).fill(password);
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await expect(page).toHaveURL('/admin/dashboard');
    const school = await prisma.school.create({ data: { name: '待配置学校', code } });
    await page.goto('/admin/schools?q=' + code);
    await verifyIdentity(page, password);
    const row = page.locator('.organization-row').filter({ hasText: code });
    await row.getByRole('button', { name: '查看详情' }).click();
    const dialog = page.getByRole('dialog', { name: '学校详情', exact: true });
    await dialog.getByLabel('管理员姓名').fill('独立学校管理员');
    await dialog.getByRole('button', { name: '创建学校管理账号' }).click();
    await expect(dialog).not.toBeVisible();
    await row.getByRole('button', { name: '查看详情' }).click();
    await expect(dialog.getByText(/独立学校管理员.*待改密/)).toBeVisible();
    await expect(dialog.getByRole('button', { name: '创建学校管理账号' })).toBeEnabled();
    const admin = await prisma.user.findFirstOrThrow({
      where: { schoolId: school.id, kind: 'SCHOOL_ADMIN' },
    });
    await expect(dialog).toContainText(admin.loginId!);
    const first = dialog.locator(`[data-school-administrator="${admin.id}"]`);
    const resetButton = first.getByRole('button', { name: '重置临时密码', exact: true });
    expect((await resetButton.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expect(first.getByRole('button', { name: '停用管理账号', exact: true })).toBeDisabled();
    const origin = process.env.TEST_APP_ORIGIN ?? 'http://localhost:3000';
    const reauth = await page.request.post('/api/identity/reauthenticate', {
      headers: { Origin: origin },
      data: { realm: 'STAFF', password },
    });
    expect(reauth.status()).toBe(200);
    const {
      data: { proof },
    } = await reauth.json();
    const denied = await page.request.post('/api/organization/update-account', {
      headers: { Origin: origin, 'x-tuheng-realm': 'STAFF' },
      data: { id: admin.id, schoolId: school.id, active: false, proof },
    });
    expect(denied.status()).toBe(409);
    expect(await denied.json()).toEqual({ error: 'LAST_ACTIVE_SCHOOL_ADMIN' });
    await dialog.getByLabel('管理员姓名', { exact: true }).fill('第二位学校管理员');
    await dialog.getByRole('button', { name: '创建学校管理账号' }).click();
    await expect(dialog).not.toBeVisible();
    await row.getByRole('button', { name: '查看详情' }).click();
    await expect(dialog.getByText(/第二位学校管理员.*待改密/)).toBeVisible();
    const second = await prisma.user.findFirstOrThrow({
      where: { schoolId: school.id, kind: 'SCHOOL_ADMIN', id: { not: admin.id } },
    });
    expect(second.loginId).not.toBe(admin.loginId);
    const secondCard = dialog.locator(`[data-school-administrator="${second.id}"]`);
    await expect(first.getByRole('button', { name: '停用管理账号', exact: true })).toBeEnabled();
    for (const op of ['重置临时密码', '停用管理账号', '启用管理账号']) {
      await first.getByRole('button', { name: op, exact: true }).click();
      await page
        .getByRole('dialog', { name: '确认操作' })
        .getByRole('button', { name: '确认继续' })
        .click();
      if (op === '重置临时密码') {
        await expect
          .poll(
            async () =>
              (await prisma.user.findUniqueOrThrow({ where: { id: admin.id } })).credentialVersion,
          )
          .toBeGreaterThan(admin.credentialVersion);
        await expect(dialog.getByRole('link', { name: '领取初始凭据', exact: true })).toBeVisible();
      } else
        await expect(
          first.getByRole('button', {
            name: op === '停用管理账号' ? '启用管理账号' : '停用管理账号',
            exact: true,
          }),
        ).toBeVisible();
      if (op === '停用管理账号')
        await expect(
          secondCard.getByRole('button', { name: '停用管理账号', exact: true }),
        ).toBeDisabled();
    }
    for (const width of [1440, 1366, 1024, 768, 390, 360]) {
      await page.setViewportSize({ width, height: width === 768 ? 1024 : 844 });
      await dialog.getByRole('button', { name: '创建学校管理账号' }).scrollIntoViewIfNeeded();
      await expect(dialog.getByRole('button', { name: '创建学校管理账号' })).toBeEnabled();
      for (const button of await dialog.getByRole('button').all()) {
        expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      ).toBe(true);
      await page.screenshot({
        path: `.runtime/school-administrators/multiple-${width}.png`,
        fullPage: true,
      });
    }
    // A phone user can cancel a close without losing an input, then save the actual name.
    const name = dialog.getByLabel('学校名称', { exact: true });
    const renamed = '已调整学校-' + code;
    await name.fill(renamed);
    await dialog.getByRole('button', { name: '关闭对话框', exact: true }).tap();
    const unsaved = page.getByRole('dialog', { name: '未保存的修改', exact: true });
    await unsaved.getByRole('button', { name: '继续编辑', exact: true }).tap();
    await expect(name).toHaveValue(renamed);
    await dialog.getByRole('button', { name: '保存名称', exact: true }).tap();
    await expect(dialog).not.toBeVisible();
    await expect(row.getByRole('heading', { name: renamed, exact: true })).toBeVisible();
    expect((await prisma.school.findUniqueOrThrow({ where: { id: school.id } })).name).toBe(
      renamed,
    );
    await row.getByRole('button', { name: '查看详情' }).tap();
    // Add another account using the phone-sized form, rather than only checking its presence.
    await dialog.getByLabel('管理员姓名', { exact: true }).fill('第三位学校管理员');
    await dialog.getByRole('button', { name: '创建学校管理账号' }).tap();
    await expect(dialog).not.toBeVisible();
    expect(
      await prisma.user.count({
        where: { schoolId: school.id, kind: 'SCHOOL_ADMIN', active: true },
      }),
    ).toBe(3);
  });
});

test('creating a school also creates the first administrator and keeps the additional-account entry available', async ({
  page,
}) => {
  const schoolName = '建校附带账号-' + randomUUID();
  const account = await prepareLogin(page, 'admin');
  await account.fill('admin');
  await page.getByLabel('密码', { exact: true }).fill(process.env.SEED_PASSWORD!);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page).toHaveURL('/admin/dashboard');
  await page.goto('/admin/schools');
  await verifyIdentity(page, process.env.SEED_PASSWORD!);
  await page.getByRole('button', { name: '新增学校和管理账号', exact: true }).click();
  const form = page.getByRole('dialog', { name: '新增学校和管理账号', exact: true });
  await form.getByLabel('学校名称', { exact: true }).fill(schoolName);
  await form.getByLabel('学校管理员姓名', { exact: true }).fill('首任管理员');
  await form.getByRole('button', { name: '创建学校并生成独立凭据', exact: true }).click();
  await expect(form).not.toBeVisible();
  const school = await prisma.school.findFirstOrThrow({ where: { name: schoolName } });
  const admins = await prisma.user.findMany({
    where: { schoolId: school.id, kind: 'SCHOOL_ADMIN' },
  });
  expect(admins).toHaveLength(1);
  expect(admins[0]).toMatchObject({
    name: '首任管理员',
    active: true,
    mustChangePassword: true,
    emailVerifiedAt: null,
  });
  expect(await prisma.credentialDeliveryItem.count({ where: { accountId: admins[0].id } })).toBe(1);
  await page.goto('/admin/schools?q=' + school.code);
  await page
    .locator('.organization-row')
    .filter({ hasText: school.code })
    .getByRole('button', { name: '查看详情' })
    .click();
  const detail = page.getByRole('dialog');
  await expect(detail).toContainText(admins[0].loginId!);
  await expect(detail.getByRole('button', { name: '创建学校管理账号' })).toBeEnabled();
  await expect(detail.getByRole('button', { name: '停用管理账号', exact: true })).toBeDisabled();
});
