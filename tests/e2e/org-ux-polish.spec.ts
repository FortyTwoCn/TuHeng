import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { prisma } from '@tuheng/database';
import { activeTermRange } from '../fixtures';
import { prepareLogin, selectOrganizationOption, verifyIdentity } from './identity-login';

const evidence = 'docs/evidence/org-ux-polish';
const key = 'tuheng:reauth:STAFF:admin';
test.use({ trace: 'off', screenshot: 'off', viewport: { width: 1440, height: 900 } });
async function login(page: Page) {
  const input = await prepareLogin(page, 'admin');
  await input.fill('admin');
  await page.getByLabel('密码', { exact: true }).fill(process.env.SEED_PASSWORD!);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page).toHaveURL('/admin/dashboard');
}
async function fixture() {
  const tag = randomUUID().slice(0, 8),
    school = await prisma.school.create({
      data: { name: '现代制图学院 ' + tag, code: 'M16-' + tag },
    });
  const seed = await prisma.user.findUniqueOrThrow({ where: { id: 'admin' } });
  async function user(kind: 'TEACHER' | 'STUDENT', name: string, num: string) {
    return prisma.user.create({
      data: {
        kind,
        roles: [kind],
        schoolId: school.id,
        name,
        email: '',
        passwordHash: seed.passwordHash,
        realm: kind === 'STUDENT' ? 'STUDENT' : 'STAFF',
        loginId: kind === 'TEACHER' ? 'T' + tag + num : null,
        studentNumber: kind === 'STUDENT' ? num : null,
      },
    });
  }
  const lead = await user('TEACHER', '姚老师', '1'),
    peer = await user('TEACHER', '许老师', '2');
  const course = await prisma.course.create({
    data: { schoolId: school.id, title: '工程图学', code: tag },
  });
  const offering = await prisma.courseOffering.create({
    data: { courseId: course.id, term: '2026秋', ...activeTermRange() },
  });
  const classes = await Promise.all(
    ['制图一班', '制图二班'].map((name) =>
      prisma.teachingClass.create({
        data: {
          name,
          schoolId: school.id,
          offeringId: offering.id,
          grants: { create: { userId: lead.id } },
        },
      }),
    ),
  );
  const students = await Promise.all(['001', '002'].map((n) => user('STUDENT', '学员' + n, n)));
  return { school, classes, lead, peer, students };
}
test('admin remembers enabled schools across workspaces and explicitly opens the full chooser', async ({
  page,
}) => {
  await login(page);
  await expect(page.getByRole('heading', { name: '快捷操作' })).toBeVisible();
  const { school } = await fixture();
  await page.goto('/admin/users?schoolId=school-demo');
  const scope = page.getByRole('navigation', { name: '当前管理范围' });
  const picker = scope.getByRole('combobox', { name: '快速切换学校' });
  await picker.fill(school.code);
  await expect(scope.getByRole('option', { name: new RegExp(school.name) })).toBeVisible();
  await page.screenshot({ path: evidence + '/school-switcher.png' });
  await picker.press('ArrowDown');
  await picker.press('Enter');
  await expect(scope).toContainText(school.name);
  await expect
    .poll(
      async () =>
        (await page.context().cookies()).find((c) => c.name === 'tuheng_admin_school')?.value,
    )
    .toBe(school.id);
  const pref = (await page.context().cookies()).find((c) => c.name === 'tuheng_admin_school');
  expect(pref).toMatchObject({ httpOnly: true, sameSite: 'Lax' });
  const preference =
    '/api/admin/school-context?' +
    new URLSearchParams({ returnTo: '/admin/users?schoolId=school-demo' });
  const denied = await page.request.post(preference, {
    headers: { Origin: 'https://unrelated.invalid' },
  });
  expect(denied.status()).toBe(403);
  expect(
    (
      await page.request.get(preference, {
        headers: { 'Sec-Fetch-Site': 'cross-site' },
        maxRedirects: 0,
      })
    ).status(),
  ).toBe(403);
  const invalid = await page.request.post(
    '/api/admin/school-context?returnTo=%2F%2Fexample.invalid',
    {
      headers: { Origin: new URL(page.url()).origin },
    },
  );
  expect(invalid.status()).toBe(400);
  expect(
    (await page.context().cookies()).find((c) => c.name === 'tuheng_admin_school')?.value,
  ).toBe(school.id);
  await page.goto('/admin/audit');
  await page
    .getByRole('navigation', { name: '主导航', exact: true })
    .getByRole('link', { name: '教学组织', exact: true })
    .click();
  await expect(scope).toContainText(school.name);
  await page
    .getByRole('navigation', { name: '教学组织', exact: true })
    .getByRole('link', { name: '教学班及成员' })
    .click();
  await expect(page.locator('.sidebar').getByRole('link', { name: '教学组织' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  for (const route of ['imports', 'delivery', 'questions', 'assignments', 'users']) {
    await page.goto('/admin/' + route);
    await expect(scope).toContainText(school.name);
    if (route === 'delivery')
      await expect(
        page.locator('.sidebar').getByRole('link', { name: '名单与凭据' }),
      ).toHaveAttribute('aria-current', 'page');
  }
  await scope.getByRole('link', { name: '全部学校列表' }).click();
  await expect(page.getByRole('heading', { name: '选择学校' })).toBeVisible();
  await prisma.school.update({ where: { id: school.id }, data: { active: false } });
  await page.goto('/admin/users?choose=1');
  await expect(page.getByRole('heading', { name: '选择学校' })).toBeVisible();
  expect((await page.context().cookies()).some((c) => c.name === 'tuheng_admin_school')).toBe(
    false,
  );
});
test('multi-select, paste, immediate cards, tab-scoped verification and atomic transfers', async ({
  page,
}) => {
  const { school, classes, students } = await fixture();
  await login(page);
  await page.goto('/admin/classes/' + classes[0].id + '?schoolId=' + school.id);
  const add = page.getByRole('button', { name: '加入学生', exact: true }),
    drawer = page.getByRole('dialog', { name: '加入学生', exact: true });
  await add.click();
  await drawer.getByLabel('仅看未分班学生').check();
  for (const s of students)
    await drawer.getByRole('checkbox', { name: new RegExp(s.name) }).check();
  await page.screenshot({ path: evidence + '/class-multiselect.png' });
  await drawer.getByRole('button', { name: '加入所选学生（2）' }).click();
  await expect(drawer).not.toBeVisible();
  await expect(page.locator('.org-member')).toHaveCount(2);
  await add.click();
  await drawer.getByRole('button', { name: '新建 / 粘贴' }).click();
  await drawer.getByRole('button', { name: '多行批量粘贴' }).click();
  const pasted = drawer.getByLabel('粘贴学号与姓名');
  await pasted.fill('003 张华\n坏行');
  await expect(drawer.getByRole('button', { name: '确认批量入班' })).toBeDisabled();
  await pasted.fill('003 张华\n004，王明');
  await expect(drawer.getByText('已解析 2 行 · 0 处错误')).toBeVisible();
  await page.screenshot({ path: evidence + '/class-paste.png' });
  await drawer.getByRole('button', { name: '确认批量入班' }).click();
  await page.getByRole('button', { name: '立即查看并复制初始凭据' }).click();
  const verify = page.getByRole('dialog', { name: '验证身份', exact: true });
  await verify.getByLabel('当前密码', { exact: true }).fill(process.env.SEED_PASSWORD!);
  await verify.getByRole('button', { name: '验证并继续' }).click();
  const cards = page.getByRole('dialog', { name: '初始凭据交付卡' });
  await expect(cards.getByLabel('临时密码')).toHaveCount(2);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await cards.getByRole('button', { name: '一键复制账号与密码' }).first().click();
  expect(
    await cards
      .getByLabel('临时密码')
      .first()
      .evaluate(async (el) =>
        (await navigator.clipboard.readText()).endsWith('\n' + (el as HTMLInputElement).value),
      ),
  ).toBe(true);
  await page.screenshot({
    path: evidence + '/credential-cards.png',
    mask: [cards.getByLabel('临时密码'), cards.getByLabel('学号')],
    maskColor: '#334155',
  });
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    Reflect.deleteProperty(document, 'hidden');
  });
  await expect(cards).toHaveCount(0);
  await page.getByRole('link', { name: '领取初始凭据' }).click();
  await expect(page.getByText(/敏感操作已授权至/)).toBeVisible();
  await expect(page.getByRole('heading', { name: '粘贴入班 · 新建学生（2 人）' })).toBeVisible();
  await expect(page.getByText(/^批次成员：/)).toContainText('张华');
  await page.screenshot({ path: evidence + '/credential-batch.png' });
  const otherTab = await page.context().newPage();
  await otherTab.goto('/admin/delivery');
  await expect(otherTab.getByText('敏感操作已锁定')).toBeVisible();
  expect(await otherTab.evaluate((k) => sessionStorage.getItem(k) === null, key)).toBe(true);
  await otherTab.close();
  await page.bringToFront();
  await page.clock.install();
  await page.getByRole('button', { name: '查看/复制凭据卡' }).click();
  await expect(cards).toBeVisible();
  await expect(verify).toHaveCount(0);
  await page.clock.fastForward(120001);
  await expect(cards).toHaveCount(0);
  await page.getByRole('button', { name: '立即锁定' }).click();
  expect(await page.evaluate((k) => sessionStorage.getItem(k) === null, key)).toBe(true);
  await page.getByRole('button', { name: '查看/复制凭据卡' }).click();
  await expect(verify).toBeVisible();
  await verify.getByRole('button', { name: '取消' }).click();
  await page.goto('/admin/users?kind=STUDENT');
  await page
    .locator('.organization-row')
    .filter({ hasText: students[0].name })
    .getByRole('button', { name: '查看详情' })
    .click();
  const person = page.getByRole('dialog', { name: '学生详情：' + students[0].name });
  await person.getByRole('button', { name: '转班', exact: true }).click();
  await selectOrganizationOption(person, '目标班级', classes[1].name);
  await page.setViewportSize({ width: 390, height: 844 });
  await person.getByRole('button', { name: '确认转班' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: evidence + '/student-transfer-mobile.png' });
  await person.getByRole('button', { name: '确认转班' }).click();
  await expect(person.locator('.org-relation')).toContainText(classes[1].name);
  expect(
    await prisma.enrollment.findMany({
      where: { userId: students[0].id },
      select: { classId: true },
    }),
  ).toEqual([{ classId: classes[1].id }]);
});
test('teachers and classes both manage co-teaching while the last teacher stays protected', async ({
  page,
}) => {
  const { school, classes, peer } = await fixture();
  await login(page);
  await page.goto('/admin/users?schoolId=' + school.id);
  await verifyIdentity(page, process.env.SEED_PASSWORD!);
  await page
    .locator('.organization-row')
    .filter({ hasText: peer.name })
    .getByRole('button', { name: '查看详情' })
    .click();
  const person = page.getByRole('dialog', { name: '教师详情：' + peer.name });
  await selectOrganizationOption(person, '分配联合授课班级', classes[0].name);
  await person.getByRole('button', { name: '+ 分配联合授课班级' }).click();
  await expect(person.locator('.org-relation')).toContainText(classes[0].name);
  await person.getByRole('button', { name: '移出联合授课' }).click();
  await page
    .getByRole('dialog', { name: '确认操作' })
    .getByRole('button', { name: '确认继续' })
    .click();
  await expect(person.locator('.org-relation')).toHaveCount(0);
  await page.goto('/admin/classes/' + classes[0].id);
  const teachers = page.locator('.org-teacher-list');
  await expect(teachers.getByRole('button', { name: '移除', exact: true })).toBeDisabled();
  await teachers.getByRole('button', { name: '+ 新增联合授课' }).click();
  const form = page.getByRole('dialog', { name: '+ 新增联合授课' });
  await selectOrganizationOption(form, '联合授课教师', peer.name);
  await form.getByRole('button', { name: '保存' }).click();
  await expect(teachers.locator('.org-relation')).toHaveCount(2);
  await page.screenshot({ path: evidence + '/co-teaching.png' });
  const row = teachers.locator('.org-relation').filter({ hasText: peer.name });
  await row.getByRole('button', { name: '移除', exact: true }).click();
  await page
    .getByRole('dialog', { name: '移除', exact: true })
    .getByRole('button', { name: '确认移除' })
    .click();
  await expect(teachers.locator('.org-relation')).toHaveCount(1);
  await expect(teachers.getByRole('button', { name: '移除', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '退出登录', exact: true }).click();
  await expect(page).toHaveURL(/login/);
  expect(await page.evaluate((k) => sessionStorage.getItem(k) === null, key)).toBe(true);
});
