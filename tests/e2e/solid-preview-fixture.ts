import { expect, type Locator, type Page } from '@playwright/test';
import type { GeometryDocument } from '@tuheng/contracts';
import { prepareLogin } from './identity-login';
import { choose } from './editor-controls';

export const drawing = (page: Page) => page.getByLabel('统一展开图绘图区');
const preview = (page: Page) => page.getByRole('region', { name: '立体图三维预览' });
export async function openDrawing(page: Page, doc: GeometryDocument) {
  const email = await prepareLogin(page, 'student', '/geometry');
  await email.fill('student@tuheng.local');
  await page.getByLabel('密码', { exact: true }).fill(process.env.SEED_PASSWORD!);
  await choose(page, '登录');
  await expect(page.locator('.geometry-editor')).toHaveAttribute('data-workspace-ready', 'true');
  await page.getByLabel('加载几何 JSON').setInputFiles({
    name: '投影.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(doc)),
  });
  await expect(drawing(page).locator('[data-entity-id]').first()).toBeAttached();
}
export async function showDraftPreview(page: Page) {
  await choose(page, '展开立体图 3D');
  await preview(page).getByRole('button', { name: '生成三维模型' }).click();
  await expect(page.locator('.geometry-editor')).toHaveAttribute('data-workspace-mode', 'drafting');
  return preview(page).locator('canvas');
}
export const size = (canvas: Locator) =>
  canvas.evaluate((c: HTMLCanvasElement) => ({ width: c.clientWidth, height: c.clientHeight }));
