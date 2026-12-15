import assert from 'node:assert/strict';
import { mkdtemp, mkdir, cp, readFile, writeFile, rm, truncate } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ headless: true, ...(process.env.E2E_BROWSER_PATH ? { executablePath: process.env.E2E_BROWSER_PATH } : {}) });
const base = process.env.E2E_BASE_URL || 'http://127.0.0.1:8000/';
const root = await mkdtemp(join(tmpdir(), 'edg-boundaries-'));
const contexts = [], errors = [];
const b = (page, name) => page.getByRole('button', { name, exact: true });
async function open(route = 'datasets', init) {
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 1000 } });
  contexts.push(context);
  if (init) await context.addInitScript(init);
  const page = await context.newPage(); page.setDefaultTimeout(10000);
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '#/' + route); await page.locator('h1').waitFor();
  return { context, page };
}
async function nav(page, name) {
  await page.getByRole('link', { name, exact: true }).click();
  await page.getByRole('heading', { name, exact: true }).waitFor();
}
async function backup(page) {
  const [d] = await Promise.all([page.waitForEvent('download'), b(page.locator('.sidebar'), '导出工作区备份').click()]);
  return JSON.parse(await readFile(await d.path(), 'utf8'));
}
async function choose(page, label, directory) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: label }).click()]);
  await chooser.setFiles(directory);
}
async function importFixture(page, directory) {
  await nav(page, '数据集'); await b(page, '登记数据集').click();
  await choose(page, /^选择本地目录/, directory); await b(page, '确认导入并检查').click();
  await page.getByRole('heading', { name: '数据目录', exact: true }).waitFor();
}
async function saveVersion(page) {
  await b(page, '保存当前版本').click(); await page.getByRole('status').filter({ hasText: /已保存 v/ }).waitFor();
}
async function createTask(page) {
  await nav(page, '质量检查'); await b(page, '选择当前范围并整理').click();
  await page.getByRole('checkbox').check(); await b(page, '创建任务').dblclick(); await b(page, '开始执行').waitFor();
}
async function removal(directory) {
  const { context, page } = await open();
  await importFixture(page, directory); await saveVersion(page);
  const before = await backup(page); await nav(page, '数据集');
  const card = page.getByRole('article').filter({ hasText: 'boundary-data' });
  await b(card, '移除登记').click(); await b(page, '取消').click(); assert.deepEqual(await backup(page), before);
  await b(card, '打开目录').click(); await createTask(page);
  const queued = await backup(page), taskUrl = page.url();
  assert.equal(queued.tasks.length, 1); assert.equal(queued.tasks[0].status, 'queued');
  await nav(page, '数据集'); await b(card, '移除登记').click(); await b(page, '确认移除登记').click();
  await page.locator('#dialog-error').filter({ hasText: '未完成任务' }).waitFor();
  await b(page, '取消').click(); assert.deepEqual(await backup(page), queued);
  await page.goto(taskUrl); await b(page, '开始执行').click(); await b(page, '下载 JSONL').waitFor();
  const completed = await backup(page); await nav(page, '数据集');
  await b(card, '移除登记').click(); await b(page, '确认移除登记').click(); await card.waitFor({ state: 'detached' });
  const removed = await backup(page);
  assert.deepEqual(removed.datasets.map(d => d.id), ['robot-grasp-sample']);
  assert.deepEqual(removed.datasets[0], completed.datasets[0]);
  assert.deepEqual(removed.versions, completed.versions); assert.deepEqual(removed.tasks, completed.tasks);
  assert.equal(await b(page, '移除登记').isDisabled(), true);
  await page.reload(); assert.deepEqual(await backup(page), removed); await context.close();
  console.log('PASS removal: cancel, pending task rejection, snapshots/history retained, last dataset guard, reload.');
}
async function quota(directory) {
  const { context, page } = await open('user', () => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === 'embodied-workbench:v3' && window.testQuota) throw new DOMException('Quota fixture', 'QuotaExceededError');
      return original.call(this, key, value);
    };
    const read = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = async function() {
      while (window.testHoldRead) await new Promise(resolve => setTimeout(resolve, 10));
      return read.call(this);
    };
  });
  const original = await backup(page); await page.evaluate(() => { window.testQuota = true; });
  await page.getByLabel('显示名称', { exact: true }).fill('未保存的名称'); await b(page, '保存资料').click();
  await page.getByRole('status').filter({ hasText: 'Quota fixture' }).waitFor();
  assert.equal(await page.getByLabel('显示名称', { exact: true }).inputValue(), '未保存的名称'); assert.deepEqual(await backup(page), original);
  await page.evaluate(() => { window.testQuota = false; }); await b(page, '保存资料').click();
  await importFixture(page, directory); const beforeVersion = await backup(page);
  await page.evaluate(() => { window.testQuota = true; }); await b(page, '保存当前版本').click();
  await page.getByRole('status').filter({ hasText: 'Quota fixture' }).waitFor(); assert.deepEqual(await backup(page), beforeVersion);
  await page.evaluate(() => { window.testQuota = false; window.testHoldRead = true; }); await b(page, '保存当前版本').click();
  assert.equal(await page.locator('[data-action="save-version"]').isDisabled(), true);
  assert.deepEqual((await backup(page)).versions, []);
  await page.evaluate(() => { window.testHoldRead = false; });
  await page.getByRole('status').filter({ hasText: '已保存 v1' }).waitFor(); assert.equal((await backup(page)).versions.length, 1);
  await nav(page, '质量检查'); await b(page, '选择当前范围并整理').click();
  await page.getByRole('checkbox').check();
  const beforeTask = await page.evaluate(() => localStorage.getItem('embodied-workbench:v3'));
  await page.evaluate(() => { window.testQuota = true; }); await b(page, '创建任务').click();
  await page.locator('#dialog-error').filter({ hasText: 'Quota fixture' }).waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem('embodied-workbench:v3')), beforeTask);
  assert.equal(await page.getByRole('checkbox').isChecked(), true);
  await page.evaluate(() => { window.testQuota = false; }); await b(page, '创建任务').dblclick();
  await b(page, '开始执行').waitFor(); assert.equal((await backup(page)).tasks.length, 1);
  await page.reload(); assert.equal((await backup(page)).versions.length, 1); await context.close();
  console.log('PASS quota/repetition: draft and archive preserved, failed version not saved, pending save disabled, one version.');
}
async function locks() {
  const { context, page } = await open('report', () => {
    const schedule = window.setTimeout;
    window.setTimeout = (fn, delay, ...args) => schedule(fn, window.testHoldTask && delay === 0 ? 3000 : delay, ...args);
  });
  await createTask(page); const queued = (await backup(page)).tasks[0];
  await page.evaluate(() => { window.testHoldTask = true; }); await b(page, '开始执行').click();
  const reader = await context.newPage(); reader.setDefaultTimeout(10000); reader.on('pageerror', e => errors.push(e.message));
  await reader.goto(base + '#/catalog'); await reader.getByText('只读模式', { exact: true }).waitFor();
  assert.equal(await b(reader, '保存当前版本').isDisabled(), true);
  const running = (await backup(reader)).tasks[0]; assert.equal(running.status, 'running'); assert.deepEqual(running.input, queued.input);
  await page.reload(); await page.getByRole('button', { name: /重试/ }).waitFor();
  const interrupted = (await backup(page)).tasks[0]; assert.equal(interrupted.status, 'failed'); assert.equal(interrupted.output, null); assert.deepEqual(interrupted.input, queued.input);
  await page.close(); await reader.reload(); assert.equal(await b(reader, '保存当前版本').isEnabled(), true);
  await reader.goto(base + '#/tasks/' + queued.id); await reader.getByRole('button', { name: /重试/ }).click(); await b(reader, '下载 JSONL').waitFor();
  const retried = (await backup(reader)).tasks[0]; assert.equal(retried.status, 'completed'); assert.equal(retried.attempts, 2);
  assert.deepEqual(retried.input, queued.input); assert.equal(retried.output.episodes.length, 8); await context.close();
  console.log('PASS locks/interruption: readonly preserves active task, reload failure, writer takeover, unchanged-input retry.');
}
async function downloads(directory, manifest) {
  const { context, page } = await open(); let zipDownloads = 0;
  page.on('download', d => { if (d.suggestedFilename().endsWith('.zip')) zipDownloads++; });
  await importFixture(page, directory); await saveVersion(page); await nav(page, '任务中心'); await b(page, 'v1').click();
  const original = await backup(page); await page.reload(); await b(page, 'v1').click(); await b(page, '下载数据集 ZIP').click();
  await page.getByRole('status').filter({ hasText: '需要关联' }).waitFor();
  const path = manifest.episodes[0].files.state.path;
  for (const kind of ['missing', 'changed', 'oversize']) {
    const target = join(root, kind); await cp(directory, target, { recursive: true });
    if (kind === 'missing') await rm(join(target, path));
    if (kind === 'changed') { const bytes = await readFile(join(target, path)); bytes[0] ^= 1; await writeFile(join(target, path), bytes); }
    if (kind === 'oversize') await truncate(join(target, path), 128 * 1024 * 1024 + 1);
    // Clear the previous failure so a stale toast cannot satisfy the next assertion.
    await page.locator('.toast [data-action="dismiss"]').click();
    await choose(page, '关联此版本原目录', target);
    await page.getByRole('status').filter({ hasText: { missing: '需要关联', changed: '文件内容与保存版本时不一致', oversize: '128 MB' }[kind] }).waitFor();
    assert.deepEqual(await backup(page), original); assert.equal(zipDownloads, 0, kind + ' must not create a ZIP');
  }
  const [clearManifest] = await Promise.all([page.waitForEvent('download'), b(page, '仅下载版本清单').click()]);
  assert.equal(JSON.parse(await readFile(await clearManifest.path(), 'utf8')).episodes[0].id, 'G-001');
  await choose(page, '关联此版本原目录', directory); await page.getByRole('status').filter({ hasText: '原目录内容与此版本一致' }).waitFor();
  const [zip] = await Promise.all([page.waitForEvent('download'), b(page, '下载数据集 ZIP').click()]);
  assert.ok((await readFile(await zip.path())).length > 0); assert.equal(zipDownloads, 1); await context.close();
  console.log('PASS download: missing/changed/oversized rejection, no ZIP, unchanged archive, manifest fallback, valid reattach.');
}
try {
  await mkdir('test-results', { recursive: true });
  const directory = join(root, 'complete'); await mkdir(directory);
  const manifest = JSON.parse(await readFile('tests/fixtures/acceptance/manifest.json', 'utf8'));
  manifest.id = 'boundary-data'; manifest.name = '边界验收'; manifest.episodes = manifest.episodes.filter(e => e.id === 'G-001');
  await cp('tests/fixtures/acceptance/G-001', join(directory, 'G-001'), { recursive: true });
  await writeFile(join(directory, 'manifest.json'), JSON.stringify(manifest));
  await removal(directory); await quota(directory); await locks(); await downloads(directory, manifest); assert.deepEqual(errors, []);
} catch (error) {
  for (const context of contexts) for (const page of context.pages()) await page.screenshot({ path: 'test-results/boundaries-failure.png', fullPage: true }).catch(() => {});
  throw error;
} finally { await browser.close(); await rm(root, { recursive: true, force: true }); }
