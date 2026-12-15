import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.E2E_BASE_URL || 'http://127.0.0.1:8000/';
const browser = await chromium.launch({ headless: true, ...(process.env.E2E_BROWSER_PATH ? { executablePath: process.env.E2E_BROWSER_PATH } : {}) });
const context = await browser.newContext({ viewport: { width: 1440, height: 1080 }, acceptDownloads: true });
const page = await context.newPage(), errors = [], remoteRequests = [];
page.on('pageerror', e => errors.push(e.message));
page.on('request', req => { if (!req.url().startsWith(base) && !req.url().startsWith('blob:')) remoteRequests.push(req.url()); });
page.setDefaultTimeout(10000);
const button = (name, scope = page) => scope.getByRole('button', { name, exact: true });
const field = name => page.getByRole('textbox', { name, exact: false });
async function download(name) {
  const pending = page.waitForEvent('download');
  await button(name).click();
  const file = await pending;
  return { name: file.suggestedFilename(), text: await readFile(await file.path(), 'utf8') };
}
await mkdir('test-results', { recursive: true });
try {
  await page.goto(base + '#/images');
  await page.getByRole('heading', { name: '镜像仓库', exact: true }).waitFor();
  assert.equal(await button('基于此模板配置').count(), 3);
  await page.getByText('服务器能力 · 已记录，当前不实现', { exact: true }).click();
  assert.equal(await button('构建镜像（待接入）').isDisabled(), true);
  await button('基于此模板配置').first().click();
  await field('配置名称').fill('抓取数据环境');
  await field('计划产出镜像引用').fill('team/grasp:v1');
  await field('基础镜像引用').fill('registry.example.com/team/base:v1');
  await field('Python 依赖（可选）').fill('numpy==1.26.4\npillow');
  await field('配置说明').fill('浏览器验收夹具，不是已构建镜像。');
  await button('保存配置').click();
  await page.getByRole('row').filter({ hasText: 'team/grasp:v1' }).waitFor();
  await page.reload();
  let row = page.getByRole('row').filter({ hasText: 'team/grasp:v1' });
  await row.waitFor();
  assert.equal(await page.getByText('配置草稿', { exact: true }).count(), 1);

  await button('新建镜像配置').click();
  await field('配置名称').fill('重复引用');
  await field('计划产出镜像引用').fill('team/grasp:v1');
  await field('基础镜像引用').fill('registry.example.com/team/base:v1');
  await button('保存配置').click();
  await page.getByRole('alert').filter({ hasText: '已有配置' }).waitFor();
  page.once('dialog', dialog => dialog.accept());
  await button('取消').click();
  assert.equal(await page.getByRole('row').filter({ hasText: 'team/grasp:v1' }).count(), 1);

  await button('编辑', row).click();
  await field('配置名称').fill('未保存修改');
  page.once('dialog', dialog => dialog.dismiss());
  await button('取消').click();
  assert.equal(await field('配置名称').inputValue(), '未保存修改');
  await field('配置名称').fill('抓取数据环境 · 校订');
  await button('保存配置').click();
  await row.filter({ hasText: 'r2' }).waitFor();
  await field('搜索配置').fill('不存在'); await button('查询').click();
  await page.getByText('没有匹配的镜像配置', { exact: true }).waitFor();
  await button('重置筛选').click();
  await page.locator('#image-filters select[name="stage"]').selectOption('仿真调试'); await button('查询').click();
  await page.getByText('没有匹配的镜像配置', { exact: true }).waitFor();
  await button('重置筛选').click();
  await page.screenshot({ path: 'test-results/image-registry.png', fullPage: true });

  await button('详情', row).click();
  const json = JSON.parse((await download('导出配置 JSON')).text);
  assert.equal(json.executionStatus, 'not-executed');
  assert.equal(json.configuration.name, '抓取数据环境 · 校订');
  assert.equal(json.configuration.revision, 2);
  const dockerfile = await download('下载 Dockerfile 草稿');
  assert.equal(dockerfile.name, 'Dockerfile');
  assert.match(dockerfile.text, /^FROM registry\.example\.com\/team\/base:v1$/m);
  assert.deepEqual(JSON.parse(dockerfile.text.split('\n').find(x => x.startsWith('RUN ')).slice(4)), ['python', '-m', 'pip', 'install', '--no-cache-dir', 'numpy==1.26.4', 'pillow']);
  await page.screenshot({ path: 'test-results/image-detail.png', fullPage: true });
  await button('关闭', page.locator('.dialog-footer')).click();
  const backup = JSON.parse((await download('导出工作区备份')).text);
  assert.equal(backup.imageConfigs.length, 1);
  assert.equal(backup.imageConfigs[0].reference, 'team/grasp:v1');
  assert.equal(backup.datasets[0].episodes.length, 16);

  const readonly = await context.newPage(); await readonly.goto(base + '#/images');
  await readonly.getByText('只读模式', { exact: true }).waitFor();
  assert.equal(await button('新建镜像配置', readonly).isDisabled(), true);
  assert.equal(await button('编辑', readonly).isDisabled(), true);
  assert.equal(await button('删除配置', readonly).isDisabled(), true);
  assert.equal(await button('详情', readonly).isEnabled(), true);
  await readonly.close();

  await button('删除配置', row).click(); await button('取消').click();
  await row.waitFor();
  await button('删除配置', row).click(); await button('确认删除配置').click();
  await page.getByText('还没有自定义镜像配置', { exact: true }).waitFor();
  await page.reload(); await page.getByText('还没有自定义镜像配置', { exact: true }).waitFor();
  assert.equal(await button('基于此模板配置').count(), 3);
  assert.deepEqual(remoteRequests, []);
  assert.deepEqual(errors, []);
  console.log('PASS: image template, create, reload, duplicate rejection, edit draft guard, filters, real downloads, backup, read-only guard, delete persistence, no external requests.');
} catch (error) {
  await page.screenshot({ path: 'test-results/images-failure.png', fullPage: true });
  throw error;
} finally { await context.close(); await browser.close(); }
