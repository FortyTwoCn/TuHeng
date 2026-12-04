import { readFile } from 'node:fs/promises';
import { expect, type Page } from '@playwright/test';
import { GeometryDocument } from '@tuheng/contracts';
import { completeLineProjections } from '../question-bank-fixture';
import { choose } from './editor-controls';

export async function readSheet(page: Page) {
  const download = page.waitForEvent('download');
  await choose(page, '导出 JSON');
  return GeometryDocument.parse(
    JSON.parse(await readFile((await (await download).path())!, 'utf8')),
  );
}

export async function loadSheet(page: Page, doc: GeometryDocument) {
  await page.getByLabel('加载几何 JSON', { exact: true }).setInputFiles({
    name: '投影图纸.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(doc)),
  });
  await expect(page.locator('.geometry-editor')).toContainText('图纸已载入');
}

export async function finishLineReference(page: Page) {
  await page.getByRole('button', { name: /① 题目图形/ }).click();
  const stem = await readSheet(page);
  await page.getByRole('button', { name: /② 参考答案图形/ }).click();
  await loadSheet(page, completeLineProjections(stem));
  await expect(
    page.getByRole('region', { name: '参考答案格式审查' }).getByRole('status'),
  ).toHaveText('通过');
}
