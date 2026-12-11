import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.E2E_BASE_URL || 'http://127.0.0.1:8000/';
const browser = await chromium.launch({
  headless: true,
  ...(process.env.E2E_BROWSER_PATH?{
    executablePath: process.env.E2E_BROWSER_PATH
  }: {})
});
const context = await browser.newContext({
  viewport: {
    width: 1440,
    height: 1000
  },
  acceptDownloads: true
});
const page = await context.newPage(), errors = [];
page.on('pageerror', error => errors.push(error.message));
const expected = JSON.parse(await readFile(new URL('../fixtures/acceptance.expected.json', import.meta.url)));
const go = async(name) => {
  await page.getByRole('link', {
    name,
    exact: true
  }).click();
  await page.getByRole('heading', {
    name,
    exact: true
  }).waitFor();
};
try {
  await page.goto(base + '#/datasets');
  await page.getByRole('heading', {
    name: '数据集',
    exact: true
  }).waitFor();
  await page.getByRole('button', {
    name: '登记数据集',
    exact: true
  }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', {
    name: /^选择本地目录/
  }).click();
  await (await chooser).setFiles(resolve('tests/fixtures/acceptance'));
  await page.getByRole('button', {
    name: '确认导入并检查',
    exact: true
  }).click();
  await page.getByRole('heading', {
    name: '数据目录',
    exact: true
  }).waitFor();
  assert.equal(await page.locator('tbody tr').count(), 4);
  await page.getByRole('button', {
    name: 'G-001',
    exact: true
  }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('video')].length === 2 && [...document.querySelectorAll('video')].every(v => v.readyState >= 2));
  await page.getByRole('spinbutton', {
    name: '定位秒数'
  }).fill('1');
  await page.getByRole('button', {
    name: '定位',
    exact: true
  }).click();
  assert.deepEqual(await page.locator('video').evaluateAll(videos => videos.map(v => Math.round(v.currentTime * 10))), [10, 10]);
  await page.getByRole('button', {
    name: '播放',
    exact: true
  }).click();
  await page.getByRole('button', {
    name: '暂停',
    exact: true
  }).waitFor();
  await go('数据目录');
  await page.getByRole('button', {
    name: 'G-002',
    exact: true
  }).click();
  await page.getByRole('button', {
    name: '编辑',
    exact: true
  }).click();
  await page.getByRole('textbox', {
    name: '任务说明',
    exact: true
  }).fill('人工核对测试夹具任务');
  await page.getByRole('textbox', {
    name: '修改依据',
    exact: true
  }).fill('独立夹具验收');
  await page.getByRole('button', {
    name: '保存修改',
    exact: true
  }).click();
  await page.getByText('待复查', {
    exact: true
  }).waitFor();
  await page.getByRole('button', {
    name: '检查此轨迹',
    exact: true
  }).click();
  await page.getByText('规则通过', {
    exact: true
  }).waitFor();
  await go('质量检查');
  await page.getByRole('row').filter({
    hasText: 'G-004'
  }).getByRole('button', {
    name: '证据',
    exact: true
  }).click();
  await page.getByRole('button', {
    name: '定位到 0.50 s',
    exact: true
  }).click();
  await page.getByRole('heading', {
    name: 'G-004',
    exact: true
  }).waitFor();
  assert.equal(await page.getByRole('spinbutton', {
    name: '定位秒数'
  }).inputValue(), '0.5');
  await go('质量检查');
  await page.getByRole('button', {
    name: '选择当前范围并整理',
    exact: true
  }).click();
  await page.getByRole('textbox', {
    name: '任务名称',
    exact: true
  }).fill('端到端验收');
  await page.getByRole('checkbox', {
    name: '确认输入范围及排除决定，提交后冻结快照。'
  }).check();
  await page.getByRole('button', {
    name: '创建任务',
    exact: true
  }).click();
  await page.getByRole('button', {
    name: '开始执行',
    exact: true
  }).click();
  await page.getByRole('button', {
    name: '下载 JSONL',
    exact: true
  }).waitFor();
  const download = page.waitForEvent('download');
  await page.getByRole('button', {
    name: '下载 JSONL',
    exact: true
  }).click();
  const output = await readFile(await (await download).path(), 'utf8'), rows = output.trim().split('\n').map(JSON.parse);
  assert.deepEqual(rows.map(r => r.episode_id), expected.afterDescriptionEdit.keptIds);
  assert.equal(rows.reduce((s, r) => s + r.duration_seconds, 0), expected.afterDescriptionEdit.durationSeconds);
  assert.equal(rows[1].source.revision, 2);
  await go('数据集');
  assert.equal(await page.getByRole('article').count(), 2);
  await page.getByRole('article').filter({
    hasText: 'robot-grasp-sample'
  }).getByRole('button', {
    name: '打开目录',
    exact: true
  }).click();
  await page.getByText('已选择 0 条', {
    exact: true
  }).waitFor();
  await page.getByRole('button', {
    name: 'EP-101',
    exact: true
  }).click();
  assert.equal(await page.getByRole('button', {
    name: '播放',
    exact: true
  }).isEnabled(), false);
  const readonly = await context.newPage();
  await readonly.goto(base + '#/datasets');
  await readonly.getByText('只读模式', {
    exact: true
  }).waitFor();
  assert.equal(await readonly.getByRole('button', {
    name: '登记数据集',
    exact: true
  }).isEnabled(), false);
  await readonly.close();
  await go('数据集');
  await page.getByRole('article').filter({
    hasText: 'acceptance-fixture'
  }).getByRole('button', {
    name: '打开目录',
    exact: true
  }).click();
  await page.getByRole('button', {
    name: 'G-002',
    exact: true
  }).click();
  await page.reload();
  await page.getByText('人工核对测试夹具任务', {
    exact: true
  }).waitFor();
  assert.equal(await page.getByRole('button', {
    name: '播放',
    exact: true
  }).isEnabled(), false);
  assert.deepEqual(errors, []);
  await mkdir('test-results', {
    recursive: true
  });
  await page.screenshot({
    path: 'test-results/episode.png',
    fullPage: true
  });
  console.log('PASS: import, media, edit/recheck, evidence location, task, download, scope isolation, read-only tab, persistence.');
} catch (error) {
  await mkdir('test-results', {
    recursive: true
  });
  await page.screenshot({
    path: 'test-results/failure.png',
    fullPage: true
  });
  throw error;
} finally {
  await context.close();
  await browser.close();
}
