import { expect, test, type Download, type Page } from '@playwright/test';
import ExcelJS from 'exceljs';
import { prisma } from '@tuheng/database';
import { classLesson, organizationScenario } from '../organization-m17-fixture';
import { prepareLogin, selectOrganizationOption } from './identity-login';

const evidence = 'docs/evidence/org-ux-polish';
test.use({ trace: 'off', screenshot: 'off', viewport: { width: 1440, height: 900 } });

async function screenshot(page: Page, name: string) {
  if (process.env.CAPTURE_ORG_M17 === '1')
    await page.screenshot({ path: `${evidence}/m17-${name}.png` });
}
async function login(page: Page, who: 'admin' | 'teacher' | 'student', identifier: string) {
  const field = await prepareLogin(page, who);
  await field.fill(identifier);
  await page.getByLabel('密码', { exact: true }).fill(process.env.SEED_PASSWORD!);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page).toHaveURL(`/${who}/dashboard`);
}
async function confirm(page: Page, name: string) {
  const prompt = page.getByRole('dialog', { name, exact: true });
  await prompt.getByRole('button', { name: '确认继续' }).click();
}
async function reauthenticate(page: Page) {
  const identity = page.getByRole('dialog', { name: '验证身份', exact: true });
  await identity.getByLabel('当前密码', { exact: true }).fill(process.env.SEED_PASSWORD!);
  await identity.getByRole('button', { name: '验证并继续' }).click();
}
async function workbook(download: Download) {
  const file = new ExcelJS.Workbook();
  await file.xlsx.readFile((await download.path())!);
  return file.worksheets[0];
}
function toolbar(page: Page) {
  return page.getByRole('region', { name: '批量操作', exact: true });
}
function checkbox(page: Page, name: string) {
  return page.getByRole('checkbox', { name: '选择 ' + name, exact: true });
}

test('M17 管理员通过状态筛选管理人员、批量入班和启停并核查审计', async ({ page }) => {
  const f = await organizationScenario();
  await login(page, 'admin', 'admin');
  await page.goto('/admin/users?schoolId=' + f.school.id + '&kind=STUDENT');
  const sidebar = page.getByRole('navigation', { name: '主导航', exact: true });
  await expect(sidebar.getByRole('link', { name: '教学组织', exact: true })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: '名单与凭据', exact: true })).toBeVisible();
  await expect(
    sidebar.getByRole('link', { name: /^(教师管理|学生管理|教学班及成员|凭据交付)$/ }),
  ).toHaveCount(0);
  await page.getByRole('searchbox', { name: '搜索学生', exact: true }).fill('00');
  await page.getByRole('button', { name: '查询', exact: true }).click();
  const pills = page.getByRole('navigation', { name: '账号状态快捷筛选' });
  await pills.getByRole('link', { name: '待首次改密 1', exact: true }).click();
  await expect(page.getByRole('searchbox', { name: '搜索学生' })).toHaveValue('00');
  await expect(checkbox(page, f.zhou.name)).toBeVisible();
  await expect(checkbox(page, f.li.name)).toHaveCount(0);
  const listDownload = page.waitForEvent('download');
  await page.getByRole('link', { name: '导出当前名单 (.xlsx)' }).click();
  const list = await workbook(await listDownload);
  expect(list.rowCount).toBe(2);
  expect(list.getCell('D2').value).toBe('0002');
  expect(JSON.stringify(list.getSheetValues())).not.toContain(f.zhou.email);

  await pills.getByRole('link', { name: '全部 4', exact: true }).click();
  await expect(checkbox(page, f.li.name)).toBeVisible();
  await page.getByRole('checkbox', { name: '全选当前页', exact: true }).check();
  await expect(toolbar(page)).toContainText('已选 4 人');
  await toolbar(page).getByRole('button', { name: '取消全选' }).click();
  await expect(toolbar(page)).toHaveCount(0);
  await checkbox(page, f.wang.name).check();
  await checkbox(page, f.li.name).check();
  await screenshot(page, 'people-batch');
  await toolbar(page).getByRole('button', { name: '批量加入班级' }).click();
  const join = page.getByRole('dialog', { name: '批量加入班级', exact: true });
  await selectOrganizationOption(join, '目标班级', f.second.name);
  await join.getByRole('button', { name: '确认加入' }).click();
  await expect(page.getByText('已加入 2 位学生。', { exact: true })).toBeVisible();

  await checkbox(page, f.wang.name).check();
  await checkbox(page, f.zhou.name).check();
  await toolbar(page).getByRole('button', { name: '批量停用' }).click();
  await confirm(page, '批量停用');
  await reauthenticate(page);
  await expect(page.getByText(/已停用 2 位账号/)).toBeVisible();
  const disabled = pills.getByRole('link', { name: '账号已停用 3', exact: true });
  await disabled.click();
  await expect(disabled).toHaveAttribute('aria-current', 'page');
  await expect(checkbox(page, f.li.name)).toHaveCount(0);
  await checkbox(page, f.wang.name).check();
  await checkbox(page, f.zhou.name).check();
  await expect(toolbar(page)).toContainText('已选 2 人');
  await toolbar(page).getByRole('button', { name: '批量启用' }).click();
  await confirm(page, '批量启用');
  await expect(page.getByText(/已启用 2 位账号/)).toBeVisible();
  await expect(pills.getByRole('link', { name: '账号已停用 1' })).toBeVisible();

  await sidebar.getByRole('link', { name: '操作审计', exact: true }).click();
  const identityCategory = page.getByRole('link', { name: '账号与凭据', exact: true });
  await identityCategory.click();
  await expect(identityCategory).toHaveAttribute('aria-current', 'page');
  await page
    .getByRole('searchbox', { name: '搜索操作人、动作或业务对象' })
    .fill(f.wang.studentNumber!);
  await page.getByRole('button', { name: '查询', exact: true }).click();
  await expect(page.getByRole('row').filter({ hasText: '批量启用账号' }).first()).toContainText(
    '机械设计学院',
  );
  await expect(page.getByRole('row').filter({ hasText: '批量停用账号' }).first()).toContainText(
    '站点管理员',
  );
  await expect(page.locator('main')).not.toContainText('ACCOUNTS_DISABLED');
  await screenshot(page, 'audit');
});

test('M17 教师从班级布置作业、发公告和批量管理成员，学生从班级进入学习', async ({
  page,
  browser,
}) => {
  const f = await organizationScenario();
  const { assignment } = await classLesson(f, f.first.id, '机械2401班 · 投影作业');
  await login(page, 'teacher', f.teacher.email);
  const classPath = '/teacher/classes/' + f.first.id;
  await page.goto(classPath);
  await expect(page.getByRole('heading', { name: '本班近期作业' })).toBeVisible();
  await expect(page.getByRole('link', { name: assignment.title })).toHaveAttribute(
    'href',
    '/teacher/assignments/' + assignment.id,
  );
  await expect(page.getByText('已提交 0 / 2 人', { exact: true })).toBeVisible();
  await screenshot(page, 'teacher-class');
  const rosterDownload = page.waitForEvent('download');
  await page.getByRole('link', { name: '导出本班花名册 (.xlsx)' }).click();
  const roster = await workbook(await rosterDownload);
  expect(roster.getCell('D2').value).toBe('0001');
  expect(roster.getCell('A2').value).toBe(f.first.name);
  await page.getByRole('link', { name: '布置本班作业' }).click();
  await expect(page.getByRole('heading', { name: '创建课程作业' })).toBeVisible();
  await expect(page.getByText(/已选 2 人 · 显式排除 0 人/)).toBeVisible();
  await page.goto(classPath);
  await page.getByRole('link', { name: '发本班公告' }).click();
  await expect(page.getByText(/学生班级 1 · 教师班级 0/)).toBeVisible();
  await page.getByLabel('标题', { exact: true }).fill('机械2401班 · 课前提醒');
  await page.getByLabel('正文', { exact: true }).fill('请在课前完成三面投影练习。');
  await page.getByRole('button', { name: '预览接收人' }).click();
  const publication = page.getByRole('dialog', { name: '确认发布公告' });
  await expect(publication).toContainText('共 2 位接收人');
  await publication.getByRole('button', { name: '确认发布', exact: true }).click();
  await expect(page.getByRole('heading', { name: '机械2401班 · 课前提醒' })).toBeVisible();

  const student = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await login(student, 'student', f.li.email);
    await student.goto('/student/classes');
    await student.getByRole('link').filter({ hasText: f.first.name }).click();
    await expect(student.getByText(f.teacher.name, { exact: true })).toBeVisible();
    await expect(student.locator('main')).not.toContainText(f.teacher.loginId!);
    await expect(student.getByText('未提交', { exact: true })).toBeVisible();
    await screenshot(student, 'student-class-mobile');
    await student.getByRole('link', { name: '前往作答', exact: true }).click();
    await expect(student.getByRole('heading', { name: assignment.title })).toBeVisible();
    await student.goto('/student/classes/' + f.first.id);
    await student.getByRole('link', { name: /机械2401班 · 课前提醒/ }).click();
    await expect(student.getByText('请在课前完成三面投影练习。')).toBeVisible();
  } finally {
    await student.close();
  }

  await page.goto(classPath);
  await page.getByRole('checkbox', { name: '全选当前页' }).check();
  await toolbar(page).getByRole('button', { name: '批量重置临时密码' }).click();
  await confirm(page, '批量重置临时密码');
  await reauthenticate(page);
  const delivered = page.getByRole('dialog', { name: '批量重置完成' });
  await expect(delivered).toContainText('已重置 2 位账号');
  await screenshot(page, 'batch-credential');
  const excel = page.waitForEvent('download');
  await delivered.getByRole('button', { name: '下载凭据 Excel' }).click();
  const credentialSheet = await workbook(await excel);
  expect(credentialSheet.rowCount).toBe(4);
  expect([credentialSheet.getCell('D3').value, credentialSheet.getCell('D4').value].sort()).toEqual(
    ['0001', '0002'],
  );
  await delivered.getByRole('button', { name: '立即查看交付卡' }).click();
  const cards = page.getByRole('dialog', { name: '初始凭据交付卡' });
  await expect(cards.getByLabel('临时密码', { exact: true })).toHaveCount(2);
  await cards.getByRole('button', { name: '关闭并清除卡片' }).click();

  await page.getByRole('checkbox', { name: '全选当前页' }).check();
  await toolbar(page).getByRole('button', { name: '批量转班' }).click();
  const move = page.getByRole('dialog', { name: '批量转班', exact: true });
  await selectOrganizationOption(move, '目标班级', f.second.name);
  await move.getByRole('button', { name: '确认转班' }).click();
  await expect(page.getByText('已转班 2 位学生。', { exact: true })).toBeVisible();
  await page.goto('/teacher/classes/' + f.second.id);
  await page.getByRole('checkbox', { name: '全选当前页' }).check();
  await toolbar(page).getByRole('button', { name: '批量移出本班' }).click();
  await confirm(page, '批量移出本班');
  await expect(page.getByText('已移出 2 位学生。', { exact: true })).toBeVisible();
  await expect(checkbox(page, f.li.name)).toHaveCount(0);
  await page.goto('/teacher/dashboard');
  await expect(page.getByText(/张老师 · 批量移出班级/)).toBeVisible();
});

test('M17 向导定位异常、导出原列并自动复检后执行真实导入', async ({ page }) => {
  const f = await organizationScenario();
  await login(page, 'admin', 'admin');
  await page.goto('/admin/imports?schoolId=' + f.school.id + '&offeringId=' + f.offering.id);
  const source = new ExcelJS.Workbook();
  const sheet = source.addWorksheet('名单');
  sheet.addRows([
    ['教师名', '班级', '学号', '学生姓名', '原始备注'],
    [f.teacher.name, f.first.name, 1234, '冲突姓名', '保留此列'],
    [f.teacher.name, f.first.name, '0008', '新同学', '正常行'],
  ]);
  async function upload() {
    await page.getByLabel('上传 XLSX（最多 5 MB、5000 行）', { exact: true }).setInputFiles({
      name: '机械名单.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: Buffer.from(await source.xlsx.writeBuffer()),
    });
  }
  await upload();
  const preview = page.getByRole('region', { name: '预检明细' });
  await preview.getByRole('button', { name: '仅看异常行 (1)' }).click();
  await expect(preview.getByRole('row').filter({ hasText: '1234' })).toContainText(
    '学号必须是文本',
  );
  await expect(preview.getByText('新同学', { exact: true })).toHaveCount(0);
  const exportIssue = page.waitForEvent('download');
  await preview.getByRole('button', { name: '导出异常行清单 (.xlsx)' }).click();
  const invalid = await workbook(await exportIssue);
  expect(invalid.getCell('E2').value).toBe('保留此列');
  expect(invalid.getCell('F1').value).toBe('错误列');
  expect(invalid.getCell('G1').value).toBe('错误原因');
  expect(invalid.getCell('C2').value).toBe(1234);

  sheet.getCell('C2').value = '0001';
  await upload();
  await page.getByRole('button', { name: '一键确认全部已有匹配 / 无歧义教师' }).click();
  await expect(page.getByLabel('全部确认', { exact: true })).toBeChecked();
  await expect(page.getByText('映射已修改，点击下方按钮将先保存并复检。')).toBeVisible();
  await page.getByRole('button', { name: '保存映射并确认导入', exact: true }).click();
  await expect(preview).toBeFocused();
  await expect(preview.getByRole('button', { name: '仅看异常行 (1)' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(preview.getByText(/同校学号对应姓名冲突/)).toBeVisible();
  await screenshot(page, 'import-errors');
  expect(await prisma.user.count({ where: { schoolId: f.school.id, studentNumber: '0008' } })).toBe(
    0,
  );

  sheet.getCell('D2').value = f.li.name;
  await upload();
  await page.getByLabel('全部确认', { exact: true }).check();
  await page.getByRole('button', { name: '保存映射并确认导入', exact: true }).click();
  await expect(page.getByText(/状态：SUCCEEDED · 已处理 2\/2 行/)).toBeVisible({ timeout: 45000 });
  const member = await prisma.user.findFirstOrThrow({
    where: { schoolId: f.school.id, studentNumber: '0008' },
  });
  expect(await prisma.enrollment.count({ where: { classId: f.first.id, userId: member.id } })).toBe(
    1,
  );
});
