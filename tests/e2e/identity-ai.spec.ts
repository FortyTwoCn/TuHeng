import { test, expect, type Page } from '@playwright/test';
import ExcelJS from 'exceljs';
import { readFileSync } from 'node:fs';
import { hash } from 'bcryptjs';
import { SMTPServer } from 'smtp-server';
import { prisma } from '@tuheng/database';
import { selectOrganizationOption, prepareLogin, verifyIdentity } from './identity-login';
import { verifyOnboardedTeaching } from './onboarded-teaching';
import { activeTermRange } from '../fixtures';

const origin = process.env.TEST_APP_ORIGIN ?? 'http://localhost:3000';
const password = 'Browser-Identity-2026!new';
const mail: string[] = [];
let smtp: SMTPServer;
const cert = process.env.TEST_SMTP_CERT,
  key = process.env.TEST_SMTP_KEY;
const smtpPort = Number(process.env.TEST_SMTP_PORT ?? '1026');
const smtpMode = cert && key ? 'STARTTLS' : 'LOCAL_TEST';
test.beforeAll(async () => {
  smtp = new SMTPServer({
    ...(cert && key ? { cert: readFileSync(cert), key: readFileSync(key) } : {}),
    disabledCommands: cert && key ? ['AUTH'] : ['AUTH', 'STARTTLS'],
    onData(stream, _session, done) {
      let body = '';
      stream.on('data', (c) => (body += c.toString()));
      stream.on('end', () => {
        mail.push(body);
        done();
      });
    },
  });
  await new Promise<void>((resolve) => smtp.listen(smtpPort, '127.0.0.1', resolve));
});
test.afterAll(async () => {
  await new Promise<void>((resolve) => smtp.close(resolve));
  await prisma.$disconnect();
});
async function api(page: Page, path: string, data: object, realm = 'STAFF') {
  const response = await page.request.post(path, {
    headers: { Origin: origin, 'x-tuheng-realm': realm },
    data,
  });
  expect(response.status(), await response.text()).toBe(200);
  return (await response.json()).data;
}
async function rootLogin(page: Page) {
  const identifier = await prepareLogin(page, 'admin');
  await identifier.fill('admin@tuheng.local');
  await page.getByLabel('密码', { exact: true }).fill(process.env.SEED_PASSWORD!);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page).toHaveURL('/admin/dashboard');
}
async function loginId(
  page: Page,
  id: string,
  temporary: string,
  realm = 'STAFF',
  school?: { id: string; name: string },
) {
  await page.goto('/login/' + realm.toLowerCase());
  if (school) {
    await page.getByRole('combobox', { name: '学校', exact: true }).fill(school.name);
    await page.getByRole('option').filter({ hasText: school.name }).click();
  }
  await page
    .getByLabel(realm === 'STAFF' ? '登录 ID / 已绑定邮箱' : '学号', { exact: true })
    .fill(id);
  await page.getByLabel('密码', { exact: true }).fill(temporary);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page).toHaveURL('/onboarding/' + realm.toLowerCase());
}
function lastCode() {
  const message = mail.at(-1)!;
  const part = message.match(
    /Content-Type: text\/html[\s\S]*?Content-Transfer-Encoding: (\S+)\r\n\r\n([\s\S]*?)(?=\r\n--)/i,
  )!;
  const body =
    part[1].toLowerCase() === 'base64'
      ? Buffer.from(part[2], 'base64').toString('utf8')
      : part[2]
          .replace(/=\r?\n/g, '')
          .replace(/=([A-F0-9]{2})/gi, (_m, h) => String.fromCharCode(parseInt(h, 16)));
  return body.match(/<strong>(\d{6})<\/strong>/)![1];
}
async function credentials(page: Page, batchId: string, kind: string, proof: string) {
  const { token } = await api(page, '/api/credentials', {
    operation: 'prepare',
    batchId,
    kind,
    proof,
  });
  const r = await page.request.post('/api/credentials', {
    headers: { Origin: origin },
    data: { token },
  });
  expect(r.status()).toBe(200);
  expect(r.headers()['cache-control']).toContain('no-store');
  const book = new ExcelJS.Workbook();
  await book.xlsx.load((await r.body()) as unknown as ExcelJS.Buffer);
  const row = book.worksheets[0].getRow(3);
  // Consumed download tickets cannot be replayed.
  expect(
    (
      await page.request.post('/api/credentials', { headers: { Origin: origin }, data: { token } })
    ).status(),
  ).toBe(410);
  return {
    id: String(row.getCell(kind === 'STUDENT' ? 4 : 3).value),
    password: String(row.getCell(kind === 'STUDENT' ? 6 : 4).value),
  };
}
async function changePassword(page: Page, temporary: string) {
  await page.getByLabel('当前密码', { exact: true }).fill(temporary);
  await page.getByLabel('新密码', { exact: true }).fill(password);
  await page.getByLabel('确认新密码', { exact: true }).fill(password);
  await page.getByRole('button', { name: '确认修改', exact: true }).click();
  await expect(page.getByText('✓ 密码已更新', { exact: true })).toBeVisible();
}
async function bind(page: Page, email: string) {
  const before = mail.length;
  await page.getByLabel('邮箱', { exact: true }).fill(email);
  await page.getByRole('button', { name: '发送验证码', exact: true }).click();
  await expect.poll(() => mail.length).toBeGreaterThan(before);
  await page.getByLabel('六位验证码', { exact: true }).fill(lastCode());
  await page.getByRole('button', { name: '验证并绑定', exact: true }).click();
  await expect(page.getByText('✓ 邮箱已验证', { exact: true })).toBeVisible();
}
test('password identifiers: staff ID and verified email authenticate through the same entry', async ({
  browser,
}) => {
  for (const value of ['admin', 'admin@tuheng.local']) {
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      const identifier = await prepareLogin(page, 'admin');
      await expect(page.locator('.login-method-tabs').getByRole('button')).toHaveCount(2);
      await expect(page.getByRole('button', { name: '账号密码', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await identifier.fill(value);
      await page.getByLabel('密码', { exact: true }).fill(process.env.SEED_PASSWORD!);
      await page.getByRole('button', { name: '登录', exact: true }).click();
      await expect(page).toHaveURL('/admin/dashboard');
      const response = await page.request.get('/api/identity/status?realm=STAFF');
      expect(response.status()).toBe(200);
      expect((await response.json()).data).toMatchObject({
        id: 'admin',
        kind: 'SITE_ADMIN',
        onboarding: false,
      });
      expect((await page.request.get('/api/identity/status?realm=STUDENT')).status()).toBe(401);
    } finally {
      await context.close();
    }
  }
});

test('identity: real SMTP setup, school and teacher onboarding, one-use delivery, dual sessions and student ID', async ({
  browser,
}) => {
  test.setTimeout(150000);
  const root = await browser.newPage(),
    staff = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await rootLogin(root);
  await root.goto('/admin/mail');
  await verifyIdentity(root, process.env.SEED_PASSWORD!);
  await expect(root.getByText(/敏感操作已授权至/)).toBeVisible();
  const enabledBefore = await prisma.sMTPConfigurationVersion.findMany({
    where: { enabled: true },
    select: { id: true },
  });
  const mailBeforeSave = mail.length;
  await root.getByLabel('配置名称').fill('Browser local SMTP ' + Date.now());
  await root.getByLabel('SMTP 主机').fill('127.0.0.1');
  await root.getByLabel('端口', { exact: true }).fill(String(smtpPort));
  await root.getByLabel('传输安全').selectOption(smtpMode);
  await root.getByLabel('发件邮箱').fill('browser@tuheng.invalid');
  await root.getByRole('button', { name: '保存为新版本', exact: true }).click();
  const v = root.getByRole('region', { name: '已保存版本测试与启用' });
  await expect(v.getByRole('combobox')).toContainText('Browser local SMTP');
  await expect(root.getByText('已保存新版本，尚未启用。', { exact: true })).toBeVisible();
  expect(
    await prisma.sMTPConfigurationVersion.findMany({
      where: { enabled: true },
      select: { id: true },
    }),
  ).toEqual(enabledBefore);
  expect(mail.length).toBe(mailBeforeSave);
  await expect(root.getByRole('button', { name: '保存为新版本', exact: true })).toBeEnabled();
  const savedId = await v.getByRole('combobox').inputValue();
  expect(await root.getByRole('combobox', { name: '正在编辑版本', exact: true }).inputValue()).toBe(
    savedId,
  );
  await v.getByRole('button', { name: '测试连接', exact: true }).click();
  await expect(
    root.getByText('连接与认证通过，尚未证明邮件已送达。', { exact: true }),
  ).toBeVisible();
  await v.getByLabel('测试收件邮箱').fill('explicit-test@browser.invalid');
  await v.getByRole('button', { name: '发送测试邮件', exact: true }).click();
  await expect(root.getByText('已提交 SMTP，请实际检查收件箱。', { exact: true })).toBeVisible();
  await expect.poll(() => mail.length).toBe(mailBeforeSave + 1);
  await root.getByLabel('配置名称').fill('未保存邮件草稿');
  await expect(v.getByText(/下面的操作仅针对明确选择的已保存版本/)).toBeVisible();
  await root.getByRole('button', { name: '新建邮件配置', exact: true }).click();
  const leaveMail = root.getByRole('dialog', { name: '未保存的配置', exact: true });
  await leaveMail.getByRole('button', { name: '继续编辑', exact: true }).click();
  await root.getByRole('button', { name: '刷新邮件配置', exact: true }).click();
  await leaveMail.getByRole('button', { name: '丢弃修改并切换', exact: true }).click();
  await expect(root.getByLabel('配置名称')).not.toHaveValue('未保存邮件草稿');
  for (const width of [1366, 390]) {
    await root.setViewportSize({ width, height: width === 390 ? 844 : 768 });
    await root.screenshot({
      path: '.runtime/ui-redesign/evidence/mail-' + width + '.png',
      fullPage: true,
    });
    expect(await root.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
      true,
    );
  }
  await root.setViewportSize({ width: 1366, height: 768 });
  await v.getByRole('button', { name: '启用此版本', exact: true }).click();
  await root
    .getByRole('dialog', { name: '确认操作' })
    .getByRole('button', { name: '确认继续' })
    .click();
  await expect(v.getByRole('button', { name: '停用此版本', exact: true })).toBeVisible();
  const { proof } = await api(root, '/api/identity/reauthenticate', {
    realm: 'STAFF',
    password: process.env.SEED_PASSWORD,
  });
  const tag = Date.now();
  const school = await api(root, '/api/organization/create-school', {
    name: 'Browser学校' + tag,
    administratorName: '学校管理员',
    proof,
  });
  const initial = await credentials(root, school.credentialBatchId, 'SCHOOL_ADMIN', proof);
  await root.goto('/admin/delivery?schoolId=' + school.school.id);
  const delivery = root
    .locator('section')
    .filter({ has: root.getByRole('heading', { name: '初始凭据交付', exact: true }) })
    .first();
  await verifyIdentity(delivery, process.env.SEED_PASSWORD!);
  await root.getByRole('button', { name: '查看/复制凭据卡', exact: true }).first().click();
  const card = root.getByRole('dialog', { name: '初始凭据交付卡' });
  await expect(card.getByLabel('登录 ID', { exact: true })).toHaveValue(initial.id);
  // Compare without recording a cleartext credential in screenshots or assertions.
  expect(
    (await card.getByLabel('临时密码', { exact: true }).inputValue()) === initial.password,
  ).toBe(true);
  await card.getByRole('button', { name: '关闭并清除卡片' }).click();
  await expect(card).toHaveCount(0);
  await loginId(staff, initial.id, initial.password);
  await expect(staff.getByRole('contentinfo', { name: '网站信息' })).toHaveCount(1);
  expect((await staff.request.get('/api/organization/accounts')).status()).toBe(403);
  expect((await staff.request.get('/api/ai')).status()).toBe(403);
  await changePassword(staff, initial.password);
  expect((await staff.request.get('/api/organization/accounts')).status()).toBe(403);
  await bind(staff, 'school' + tag + '@browser.invalid');
  await staff.getByRole('link', { name: '进入工作空间', exact: true }).click();
  await expect(staff).toHaveURL('/school/dashboard');
  await expect(staff.getByRole('contentinfo', { name: '网站信息' })).toHaveCount(1);
  expect(
    (
      await staff.request.post('/api/settings/site', {
        headers: { Origin: origin },
        data: { filingNumber: '学校不能修改全站备案号', expectedVersion: 0 },
      })
    ).status(),
  ).toBe(403);
  expect((await staff.request.get('/api/ai')).status()).toBe(403);
  const teacher = await api(staff, '/api/organization/create-teacher', {
    schoolId: school.school.id,
    name: 'Browser教师',
  });
  const schoolProof = (
    await api(staff, '/api/identity/reauthenticate', { realm: 'STAFF', password })
  ).proof;
  const teacherInitial = await credentials(
    staff,
    teacher.credentialBatchId,
    'TEACHER',
    schoolProof,
  );
  const dualContext = await browser.newContext();
  const teacherPage = await dualContext.newPage();
  await loginId(teacherPage, teacherInitial.id, teacherInitial.password);
  await changePassword(teacherPage, teacherInitial.password);
  await bind(teacherPage, 'teacher' + tag + '@browser.invalid');
  await teacherPage.getByRole('link', { name: '进入工作空间', exact: true }).click();
  await expect(teacherPage).toHaveURL('/teacher/dashboard');
  const courseInput = { schoolId: school.school.id, title: '测试课程', code: 'browser' };
  expect(
    (
      await teacherPage.request.post('/api/organization/create-course', {
        headers: { Origin: origin },
        data: courseInput,
      })
    ).status(),
  ).toBe(403);
  const course = await api(staff, '/api/organization/create-course', courseInput);
  const dates = activeTermRange();
  const offering = await api(staff, '/api/organization/create-offering', {
    schoolId: school.school.id,
    courseId: course.id,
    term: '2026',
    startsAt: dates.startsAt.toISOString(),
    endsAt: dates.endsAt.toISOString(),
  });
  const cls = await api(teacherPage, '/api/organization/create-class', {
    schoolId: school.school.id,
    offeringId: offering.id,
    name: 'Browser班级',
    teacherId: teacher.id,
  });
  const student = await api(teacherPage, '/api/organization/upsert-student', {
    schoolId: school.school.id,
    name: 'Browser学生',
    studentNumber: '0000123',
    classIds: [cls.id],
  });
  const teacherProof = (
    await api(teacherPage, '/api/identity/reauthenticate', { realm: 'STAFF', password })
  ).proof;
  const studentInitial = await credentials(
    teacherPage,
    student.credentialBatchId,
    'STUDENT',
    teacherProof,
  );
  expect(studentInitial.id).toBe('0000123');
  // Same context now carries two isolated authenticated identities.
  const studentPage = await teacherPage.context().newPage();
  await loginId(studentPage, studentInitial.id, studentInitial.password, 'STUDENT', school.school);
  expect((await studentPage.request.get('/api/notifications')).status()).toBe(401);
  expect(
    (
      await studentPage.request.get('/api/notifications', {
        headers: { 'x-tuheng-realm': 'STUDENT' },
      })
    ).status(),
  ).toBe(403);
  await changePassword(studentPage, studentInitial.password);
  await studentPage.getByRole('link', { name: '暂不绑定邮箱，进入学习空间', exact: true }).click();
  await expect(studentPage).toHaveURL('/student/dashboard');
  const cookies = await studentPage.context().cookies();
  for (const realm of ['student', 'staff'])
    expect(cookies.find((c) => c.name === 'tuheng.' + realm + '.session-token')?.httpOnly).toBe(
      true,
    );
  expect((await studentPage.request.get('/api/identity/status?realm=STAFF')).status()).toBe(200);
  expect((await studentPage.request.get('/api/identity/status?realm=STUDENT')).status()).toBe(200);
  await studentPage.goto('/geometry?realm=STUDENT');
  await studentPage.reload();
  await expect(
    studentPage.getByRole('main', { name: '独立几何作图' }).getByLabel('统一展开图绘图区'),
  ).toBeVisible();
  await studentPage.goto('/student/dashboard');
  await studentPage.getByRole('button', { name: '退出登录', exact: true }).click();
  await expect(studentPage).toHaveURL('/login');
  expect((await studentPage.request.get('/api/identity/status?realm=STUDENT')).status()).toBe(401);
  expect((await studentPage.request.get('/api/identity/status?realm=STAFF')).status()).toBe(200);
  const response = await teacherPage.request.get('/api/organization/accounts?schoolId=school-demo');
  expect(response.status()).toBe(403);

  let importedStudent: { id: string; password: string } | undefined;
  for (const [manager, kind] of [
    [teacherPage, 'TEACHER'],
    [staff, 'SCHOOL'],
  ] as const) {
    await manager.goto(kind === 'TEACHER' ? '/teacher/imports' : '/school/imports');
    await selectOrganizationOption(manager, '课程 / 学期', '测试课程');
    const workbook = new ExcelJS.Workbook(),
      sheet = workbook.addWorksheet('名单');
    sheet.addRow(
      kind === 'TEACHER' ? ['班级', '学号', '学生姓名'] : ['教师名', '班级', '学号', '学生姓名'],
    );
    sheet.addRow(
      kind === 'TEACHER'
        ? ['导入班级', '000078', '导入学生']
        : ['四列导入教师', '四列班级', '000079', '四列学生'],
    );
    const bytes = Buffer.from(await workbook.xlsx.writeBuffer());
    await manager.getByLabel('上传 XLSX（最多 5 MB、5000 行）', { exact: true }).setInputFiles({
      name: 'browser-' + kind + '.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: bytes,
    });
    await expect(manager.getByText('预计新增教师', { exact: false })).toBeVisible();
    // Changing the source scope must invalidate the old preflight without creating accounts.
    await manager.getByRole('button', { name: '清空课程 / 学期', exact: true }).click();
    await expect(manager.getByRole('button', { name: '确认执行导入', exact: true })).toHaveCount(0);
    await selectOrganizationOption(manager, '课程 / 学期', '测试课程');
    await manager.getByLabel('上传 XLSX（最多 5 MB、5000 行）', { exact: true }).setInputFiles({
      name: 'browser-' + kind + '.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: bytes,
    });
    await expect(manager.getByText('预计新增教师', { exact: false })).toBeVisible();
    if (kind === 'SCHOOL') {
      await manager.getByLabel('确认该组对应同一位教师').check();
      await manager.getByRole('button', { name: '仅重新预检', exact: true }).click();
    }
    await manager.getByRole('button', { name: '确认执行导入', exact: true }).click();
    await expect(manager.getByText('状态：SUCCEEDED', { exact: false })).toBeVisible({
      timeout: 45000,
    });
    const delivery = manager
      .locator('section')
      .filter({ has: manager.getByRole('heading', { name: '初始凭据交付', exact: true }) })
      .last();
    await verifyIdentity(delivery, password);
    await expect(delivery.getByText(/敏感操作已授权至/)).toBeVisible();
    for (const label of kind === 'SCHOOL'
      ? ['下载教师初始凭据', '下载学生初始凭据']
      : ['下载学生初始凭据']) {
      const download = manager.waitForEvent('download');
      await delivery
        .locator('.credential-kind')
        .filter({ hasText: label.includes('教师') ? '教师' : '学生' })
        .getByRole('button', { name: '下载 Excel', exact: true })
        .first()
        .click();
      const file = await download;
      expect(file.suggestedFilename()).toContain(label.includes('教师') ? '教师' : '学生');
      expect(await file.failure()).toBeNull();
      if (kind === 'TEACHER') {
        const delivered = new ExcelJS.Workbook();
        await delivered.xlsx.readFile((await file.path())!);
        const row = delivered.worksheets[0].getRow(3);
        importedStudent = {
          id: String(row.getCell(4).value),
          password: String(row.getCell(6).value),
        };
      }
    }
    await manager.setViewportSize({ width: 390, height: 844 });
    expect(
      await manager.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    ).toBe(true);
    await manager.screenshot({
      path: '.runtime/identity-evidence/import-' + kind + '.png',
      fullPage: true,
    });
  }
  if (!importedStudent) throw new Error('IMPORTED_STUDENT_DELIVERY_REQUIRED');
  await loginId(
    studentPage,
    importedStudent.id,
    importedStudent.password,
    'STUDENT',
    school.school,
  );
  await changePassword(studentPage, importedStudent.password);
  await studentPage.getByRole('link', { name: '暂不绑定邮箱，进入学习空间', exact: true }).click();
  await expect(studentPage).toHaveURL('/student/dashboard');
  await verifyOnboardedTeaching(teacherPage, studentPage, importedStudent.id);
  await root.close();
  await staff.close();
  await teacherPage.close();
  await studentPage.close();
  await dualContext.close();
});

test('AI: browser provider versions mask keys, model and module forms; responsive management', async ({
  page,
}) => {
  await rootLogin(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: '更多导航', exact: true }).click();
  await page
    .getByRole('navigation', { name: '移动端更多导航' })
    .getByRole('link', { name: 'AI 中心', exact: true })
    .click();
  await expect(page).toHaveURL('/admin/models');
  await expect(page.getByRole('dialog', { name: '更多工作空间导航' })).not.toBeVisible();
  await verifyIdentity(page, process.env.SEED_PASSWORD!);
  await expect(page.getByText(/敏感操作已授权至/)).toBeVisible();
  const name = 'Browser provider ' + Date.now();
  await page.getByRole('button', { name: '新增供应商', exact: true }).click();
  await page.getByLabel('显示名称', { exact: true }).fill(name);
  if (process.env.TEST_AI_BASE_URL)
    await page.getByLabel('Base URL（包含 API 前缀，如 /v1）').fill(process.env.TEST_AI_BASE_URL);
  await page
    .getByLabel('API Key（留空保持原值）', { exact: true })
    .fill('test-protocol-placeholder-no-network-secret');
  await page.getByRole('button', { name: '保存供应商版本', exact: true }).click();
  await expect(page.getByText('已保存，新版本立即生效。已有调用保留原快照。')).toBeVisible();
  await expect(page.getByLabel('API Key（留空保持原值）', { exact: true })).toHaveValue('');
  const r = await page.request.get('/api/ai');
  const json = await r.text();
  expect(json).not.toContain('test-protocol-placeholder-no-network-secret');
  expect(json).not.toContain('ciphertext');
  await page.getByRole('button', { name: '模型目录', exact: true }).click();
  await page.getByRole('button', { name: '手动添加模型', exact: true }).click();
  await expect(page.getByRole('button', { name: '保存模型版本', exact: true })).toBeVisible();

  await page.getByRole('combobox', { name: '供应商', exact: true }).selectOption({ label: name });
  await page.getByLabel('模型显示名', { exact: true }).fill(name + ' model');
  await page.getByLabel('供应商实际 model ID', { exact: true }).fill('browser-test-model');
  await page.getByLabel('声明支持图片输入（不代表已测试）').uncheck();
  await page.getByRole('button', { name: '保存模型版本', exact: true }).click();
  await expect(page.getByRole('heading', { name: name + ' model', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '任务绑定', exact: true }).click();
  await expect(page.locator('.configuration-list [data-record-id]')).toHaveCount(7);
  await page.locator('.configuration-list [data-record-id="question.image_to_svg"]').click();
  await expect(
    page.getByRole('heading', { name: '题库 · 题目插图转 SVG', exact: true }),
  ).toBeVisible();
  const eligibleModels = page.getByRole('combobox', { name: '调用模型' }).locator('option');
  await expect(eligibleModels.filter({ hasText: name + ' model' })).toHaveCount(0);
  await page.getByRole('button', { name: '返回列表', exact: true }).click();
  await page.locator('.configuration-list [data-record-id="grading.assignment"]').click();
  await expect(
    page.locator('.configuration-detail').getByText('grading.assignment', { exact: false }),
  ).toBeVisible();
  const rule = page.locator('form').filter({ hasText: 'grading.assignment' });
  await rule
    .getByRole('combobox', { name: '调用模型', exact: true })
    .selectOption({ label: name + ' model（不可用）' });
  await rule.getByLabel('启用此规则', { exact: true }).uncheck();
  await rule.getByRole('combobox', { name: '输出模式', exact: true }).selectOption('prompt_json');
  await rule.getByLabel('temperature（空白不发送）', { exact: true }).fill('');
  await rule.getByRole('button', { name: '保存任务绑定', exact: true }).click();
  await expect
    .poll(async () => {
      const data = await (await page.request.get('/api/ai')).json();
      const model = data.models.find((m: { name: string }) => m.name === name + ' model');
      return data.bindings.some(
        (b: { taskKey: string; modelId: string; enabled: boolean }) =>
          b.taskKey === 'grading.assignment' && b.modelId === model?.id && !b.enabled,
      );
    })
    .toBe(true);
  await page.reload();
  await page.getByRole('button', { name: '任务绑定', exact: true }).click();
  await page.locator('.configuration-list [data-record-id="grading.assignment"]').click();
  await expect(rule.getByRole('combobox', { name: '调用模型', exact: true })).toHaveValue(/.+/);
  for (const [width, height] of [
    [360, 800],
    [390, 844],
    [768, 1024],
    [1024, 768],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
      true,
    );
    await page.screenshot({
      path: '.runtime/identity-evidence/ai-' + width + '.png',
      fullPage: true,
    });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: '更多导航', exact: true }).click();
  await page
    .getByRole('navigation', { name: '移动端更多导航' })
    .getByRole('link', { name: '系统设置', exact: true })
    .click();
  await expect(page.getByRole('heading', { name: '网站信息', exact: true })).toBeVisible();
  await page
    .getByRole('navigation', { name: '系统设置分类' })
    .getByRole('link', { name: '邮件服务', exact: true })
    .click();
  await expect(page.getByRole('heading', { name: '邮件服务', exact: true })).toBeVisible();
  await page.goto('/admin/users');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
  await page.screenshot({
    path: '.runtime/identity-evidence/organization-mobile.png',
    fullPage: true,
  });
});

test('first admin: password change opens the dashboard without SMTP or email binding; backend mail remains available', async ({
  page,
}) => {
  expect(process.env.SEED_TEST_ACCOUNTS).toBe('1');
  expect(new URL(process.env.DATABASE_URL!).pathname).toBe('/tuheng_test');
  const before = await prisma.user.findUniqueOrThrow({ where: { id: 'admin' } });
  const enabledMail = await prisma.sMTPConfigurationVersion.findMany({
    where: { enabled: true },
    select: { id: true },
  });
  try {
    await prisma.sMTPConfigurationVersion.updateMany({
      where: { enabled: true },
      data: { enabled: false },
    });
    await prisma.user.update({
      where: { id: before.id },
      data: {
        mustChangePassword: true,
        installationComplete: false,
        email: '',
        emailNormalized: null,
        emailVerifiedAt: null,
        passwordExpiresAt: new Date(Date.now() + 86400000),
        tokenVersion: { increment: 1 },
      },
    });
    await prepareLogin(page, 'admin');
    // Root's fixed ID remains available without binding an email.
    await page.getByLabel('登录 ID / 已绑定邮箱').fill('admin');
    await page.getByLabel('密码', { exact: true }).fill(process.env.SEED_PASSWORD!);
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await expect(page).toHaveURL('/onboarding/staff');
    expect((await page.request.get('/api/ai')).status()).toBe(403);
    await expect(page.getByRole('heading', { name: '邮件服务', exact: true })).toHaveCount(0);
    await expect(page.getByText('验证绑定邮箱', { exact: false })).toHaveCount(0);
    expect(
      (
        await page.request.post('/api/organization/create-school', {
          headers: { Origin: origin },
          data: { name: 'must-not-create', administratorName: 'forbidden', proof: '' },
        })
      ).status(),
    ).toBe(403);
    const mailBefore = mail.length;
    await page.getByLabel('当前密码', { exact: true }).fill(process.env.SEED_PASSWORD!);
    await page.getByLabel('新密码', { exact: true }).fill(password);
    await page.getByLabel('确认新密码', { exact: true }).fill(password);
    await page.getByRole('button', { name: '确认修改', exact: true }).click();
    await expect(page).toHaveURL('/admin/dashboard');
    expect((await page.request.get('/api/ai')).status()).toBe(200);
    expect(
      (await (await page.request.get('/api/identity/status?realm=STAFF')).json()).data,
    ).toMatchObject({
      kind: 'SITE_ADMIN',
      emailVerified: false,
      emailBindingRequired: false,
      onboarding: false,
      installationComplete: true,
      smtpConfigured: false,
    });
    expect(mail).toHaveLength(mailBefore);
    // Old bookmarks must not bring an initialized root back into the removed email setup.
    await page.goto('/onboarding/staff');
    await expect(page).toHaveURL('/admin/dashboard');
    await page.goto('/admin/mail');
    const mailPanel = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: '邮件服务', exact: true }) })
      .first();
    await verifyIdentity(mailPanel, password);
    await mailPanel.getByLabel('配置名称').fill('Optional backend SMTP');
    await mailPanel.getByLabel('SMTP 主机').fill('127.0.0.1');
    await mailPanel.getByLabel('端口', { exact: true }).fill(String(smtpPort));
    await mailPanel.getByLabel('传输安全').selectOption(smtpMode);
    await mailPanel.getByLabel('发件邮箱').fill('install@tuheng.invalid');
    await mailPanel.getByRole('button', { name: '保存为新版本', exact: true }).click();
    const newest = mailPanel.getByRole('region', { name: '已保存版本测试与启用' });
    await expect(newest.getByRole('combobox')).toContainText('Optional backend SMTP');
    await newest.getByRole('button', { name: '启用此版本', exact: true }).click();
    await page
      .getByRole('dialog', { name: '确认操作' })
      .getByRole('button', { name: '确认继续' })
      .click();
    await expect(newest.getByRole('button', { name: '停用此版本', exact: true })).toBeVisible();
    const retired = await page.goto('/admin/security');
    expect(retired?.status()).toBe(404);
    await page.goto('/admin/profile');
    await expect(page.getByRole('heading', { name: '用户中心', exact: true })).toBeVisible();
    await expect(page.getByText('绑定邮箱', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '退出当前身份', exact: true }).click();
    await prepareLogin(page, 'admin');
    await page.getByLabel('登录 ID / 已绑定邮箱').fill('admin');
    await page.getByLabel('密码', { exact: true }).fill(password);
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await expect(page).toHaveURL('/admin/dashboard');
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { id: 'admin' } })).installationComplete,
    ).toBe(true);
  } finally {
    await prisma.$transaction([
      prisma.sMTPConfigurationVersion.updateMany({ data: { enabled: false } }),
      prisma.sMTPConfigurationVersion.updateMany({
        where: { id: { in: enabledMail.map((config) => config.id) } },
        data: { enabled: true },
      }),
    ]);
    await prisma.user.update({
      where: { id: 'admin' },
      data: {
        passwordHash: before.passwordHash,
        mustChangePassword: before.mustChangePassword,
        installationComplete: before.installationComplete,
        email: before.email,
        emailNormalized: before.emailNormalized,
        emailVerifiedAt: before.emailVerifiedAt,
        passwordExpiresAt: before.passwordExpiresAt,
        tokenVersion: { increment: 1 },
      },
    });
  }
});

test('email methods: same verified address stays isolated across domains, codes and recovery work on phone', async ({
  browser,
}) => {
  test.setTimeout(90000);
  const root = await browser.newPage();
  await rootLogin(root);
  const proof = (
    await api(root, '/api/identity/reauthenticate', {
      realm: 'STAFF',
      password: process.env.SEED_PASSWORD,
    })
  ).proof;
  const mailVersions = (await (await root.request.get('/api/settings/mail')).json()).data;
  const smtpConfig = await api(root, '/api/settings/mail', {
    action: 'SAVE',
    sourceId: null,
    expectedVersion: mailVersions[0]?.version ?? 0,
    proof,
    password: '',
    config: {
      name: 'Email methods local SMTP',
      host: '127.0.0.1',
      port: smtpPort,
      tls: smtpMode,
      username: '',
      fromName: '测试',
      fromEmail: 'email-methods@test.invalid',
    },
  });
  await api(root, '/api/settings/mail', {
    action: 'ENABLE',
    id: smtpConfig.id,
    proof,
    expectedActiveId: mailVersions.find((v: { enabled: boolean }) => v.enabled)?.id ?? null,
  });
  const tag = Date.now(),
    email = 'shared-' + tag + '@browser.invalid';
  const school = await prisma.school.create({
    data: { code: 'METHODS-' + tag, name: '邮箱方法测试学校' },
  });
  const studentPassword = 'Student-Method-2026!',
    staffPassword = 'Staff-Method-2026!';
  const student = await prisma.user.create({
    data: {
      schoolId: school.id,
      name: '邮箱学生',
      email,
      emailNormalized: email,
      emailVerifiedAt: new Date(),
      passwordHash: await hash(studentPassword, 4),
      roles: ['STUDENT'],
      kind: 'STUDENT',
      realm: 'STUDENT',
      studentNumber: '00001',
      mustChangePassword: false,
    },
  });
  const teacher = await prisma.user.create({
    data: {
      schoolId: school.id,
      name: '邮箱教师',
      email,
      emailNormalized: email,
      emailVerifiedAt: new Date(),
      passwordHash: await hash(staffPassword, 4),
      roles: ['TEACHER'],
      kind: 'TEACHER',
      realm: 'STAFF',
      loginId: 'T-METHODS-' + tag,
      mustChangePassword: false,
    },
  });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  const page = await context.newPage();
  const logout = async () => {
    await page.getByRole('banner').getByRole('link', { name: '用户中心', exact: true }).tap();
    await page.getByRole('button', { name: '退出当前身份', exact: true }).tap();
    await expect(page).toHaveURL('/login');
  };
  for (const realm of ['STUDENT', 'STAFF'] as const) {
    await page.goto('/login/' + realm.toLowerCase());
    if (realm === 'STUDENT')
      await page.getByRole('button', { name: '邮箱密码', exact: true }).tap();
    await page
      .getByLabel(realm === 'STAFF' ? '登录 ID / 已绑定邮箱' : '已绑定邮箱', { exact: true })
      .fill(email);
    // The password of the other identity cannot log in even when the address is identical.
    await page
      .getByLabel('密码', { exact: true })
      .fill(realm === 'STUDENT' ? staffPassword : studentPassword);
    await page.getByRole('button', { name: '登录', exact: true }).tap();
    await expect(page.getByRole('alert').filter({ hasText: '账号或凭据不正确' })).toBeVisible();
    await page
      .getByLabel('密码', { exact: true })
      .fill(realm === 'STUDENT' ? studentPassword : staffPassword);
    await page.getByRole('button', { name: '登录', exact: true }).tap();
    await expect(page).toHaveURL(realm === 'STUDENT' ? '/student/dashboard' : '/teacher/dashboard');
    let identity = (await (await page.request.get('/api/identity/status?realm=' + realm)).json())
      .data;
    expect(identity.id).toBe(realm === 'STUDENT' ? student.id : teacher.id);
    await logout();
    await page.goto('/login/' + realm.toLowerCase());
    await page.getByRole('button', { name: '邮箱验证码', exact: true }).tap();
    await page.getByLabel('已绑定邮箱', { exact: true }).fill(email);
    const count = mail.length;
    await page.getByRole('button', { name: '获取验证码', exact: true }).tap();
    await expect.poll(() => mail.length).toBeGreaterThan(count);
    await page.getByLabel('六位验证码').fill(lastCode());
    await page.getByRole('button', { name: '登录', exact: true }).tap();
    await expect(page).toHaveURL(realm === 'STUDENT' ? '/student/dashboard' : '/teacher/dashboard');
    identity = (await (await page.request.get('/api/identity/status?realm=' + realm)).json()).data;
    expect(identity.id).toBe(realm === 'STUDENT' ? student.id : teacher.id);
    await page.screenshot({
      path: '.runtime/identity-evidence/mail-login-' + realm + '.png',
      fullPage: true,
    });
    await logout();
  }
  await page.goto('/login/student');
  await page.getByRole('button', { name: '邮箱密码', exact: true }).tap();
  await page.getByLabel('已绑定邮箱', { exact: true }).fill(email);
  await page.getByLabel('密码', { exact: true }).fill(studentPassword);
  await page.getByRole('button', { name: '登录', exact: true }).tap();
  await expect(page).toHaveURL('/student/dashboard');
  await page.getByRole('banner').getByRole('link', { name: '用户中心', exact: true }).tap();
  await page.getByText('更换邮箱', { exact: true }).tap();
  const firstTarget = `discard-${tag}@browser.invalid`;
  const finalTarget = `new-binding-${tag}@browser.invalid`;
  const emailInput = page.getByLabel('邮箱', { exact: true });
  const codeInput = page.getByLabel('六位验证码', { exact: true });
  await emailInput.fill(firstTarget);
  const countBeforeChange = mail.length;
  await page.getByRole('button', { name: '发送验证码', exact: true }).tap();
  const prompt = page.getByRole('dialog', { name: '验证身份', exact: true });
  await prompt.getByLabel('当前密码', { exact: true }).fill(studentPassword);
  await prompt.getByRole('button', { name: '验证并继续', exact: true }).tap();
  await expect.poll(() => mail.length).toBeGreaterThan(countBeforeChange);
  await expect(page.getByText(firstTarget, { exact: true })).toBeVisible();
  await codeInput.fill(lastCode());
  await emailInput.fill(finalTarget);
  await expect(codeInput).toHaveValue('');
  await expect(codeInput).toBeDisabled();
  const currentEmail = () =>
    prisma.user.findUniqueOrThrow({ where: { id: student.id } }).then((u) => u.emailNormalized);
  expect(await currentEmail()).toBe(email);
  const countBeforeNew = mail.length;
  await page.getByRole('button', { name: '发送验证码', exact: true }).tap();
  await expect.poll(() => mail.length).toBeGreaterThan(countBeforeNew);
  await expect(page.getByText(finalTarget, { exact: true })).toBeVisible();
  await codeInput.fill(lastCode());
  await page.getByRole('button', { name: '验证并绑定', exact: true }).tap();
  await expect(page.getByText('绑定邮箱已更换。', { exact: true })).toBeVisible();
  await expect.poll(currentEmail).toBe(finalTarget);
  expect((await prisma.user.findUniqueOrThrow({ where: { id: teacher.id } })).emailNormalized).toBe(
    email,
  );
  await logout();
  await page.goto('/login/staff');
  await page.getByRole('button', { name: '忘记密码', exact: true }).tap();
  await page.getByLabel('已绑定邮箱', { exact: true }).fill(email);
  const count = mail.length;
  await page.getByRole('button', { name: '获取验证码', exact: true }).tap();
  await expect.poll(() => mail.length).toBeGreaterThan(count);
  await page.getByLabel('六位验证码').fill(lastCode());
  await page.getByLabel('新密码', { exact: true }).fill('Recovered-Staff-2026!');
  await page.getByLabel('确认新密码', { exact: true }).fill('Recovered-Staff-2026!');
  await page.getByRole('button', { name: '更新密码', exact: true }).tap();
  await expect(page.getByText('密码已更新，请使用新密码登录。')).toBeVisible();
  await expect(page.getByRole('button', { name: '账号密码', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByLabel('登录 ID / 已绑定邮箱', { exact: true }).fill(email);
  await page.getByLabel('密码', { exact: true }).fill('Recovered-Staff-2026!');
  await page.getByRole('button', { name: '登录', exact: true }).tap();
  await expect(page).toHaveURL('/teacher/dashboard');
  const studentCookie = (await context.cookies()).find(
    (c) => c.name === 'tuheng.student.session-token',
  );
  expect(studentCookie).toBeUndefined();
  await context.close();
  await root.close();
});
