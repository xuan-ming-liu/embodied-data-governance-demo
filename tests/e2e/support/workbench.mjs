import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';

/** Isolated browser storage; all mutations still go through visible controls. */
export async function withWorkbench(name, scenario) {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch({ headless: true,
    ...(process.env.E2E_BROWSER_PATH ? { executablePath: process.env.E2E_BROWSER_PATH } : {}) });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  const page = await context.newPage(), errors = [];
  const base = process.env.E2E_BASE_URL || 'http://127.0.0.1:8000/';
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => errors.push(error.message));
  const button = label => page.getByRole('button', { name: label, exact: true });
  const nav = async label => {
    // The task link includes its visible count in the accessible name.
    await page.getByRole('navigation', { name: '主导航' }).getByRole('link', {
      name: label === '任务中心' ? /^任务中心(?:\s*\d+)?$/ : label, exact: true
    }).click();
    await page.getByRole('heading', { name: label, exact: true }).waitFor();
  };
  const choose = async (locator, path) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), locator.click()]);
    await chooser.setFiles(path);
  };
  const download = async label => {
    const [file] = await Promise.all([page.waitForEvent('download'), button(label).click()]);
    assert.equal(await file.failure(), null);
    return file.path();
  };
  const jsonDownload = async label => JSON.parse(await readFile(await download(label), 'utf8'));
  const archive = () => page.evaluate(() => JSON.parse(localStorage.getItem('embodied-workbench:v3')));
  const importDirectory = async directory => {
    await nav('数据集');
    await button('登记数据集').click();
    await choose(page.getByRole('button', { name: /^选择本地目录/ }), directory);
    await button('确认导入并检查').click();
    await page.getByRole('heading', { name: '数据目录', exact: true }).waitFor();
  };
  try {
    await page.goto(base + '#/datasets');
    await page.getByRole('heading', { name: '数据集', exact: true }).waitFor();
    await scenario({ page, context, base, button, nav, choose, download, jsonDownload, archive, importDirectory });
    assert.deepEqual(errors, [], 'No uncaught page errors');
    console.log(`PASS: ${name}`);
  } catch (error) {
    await mkdir('test-results', { recursive: true });
    await page.screenshot({ path: `test-results/${name}-failure.png`, fullPage: true });
    throw error;
  } finally {
    await context.close();
    await browser.close();
  }
}
