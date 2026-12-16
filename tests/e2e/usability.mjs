import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { withWorkbench } from './support/workbench.mjs';

await mkdir('test-results/usability', { recursive:true });
await withWorkbench('usability', async ({ page, button, nav, importDirectory, archive, jsonDownload, download }) => {
  await page.setViewportSize({ width:1280, height:900 });
  await importDirectory(resolve('tests/fixtures/acceptance'));
  await button('选择筛选结果').click();
  // Narrowing the query must not silently remove three already selected inputs.
  await page.getByRole('textbox', { name:'搜索轨迹' }).fill('G-001'); await button('查询').click();
  await button('创建整理任务').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('其中 3 条不在目录当前筛选结果中，也会进入本任务。若只处理筛选结果，请取消后清空勾选，再选择筛选结果。', { exact:true }).waitFor();
  assert.deepEqual(await dialog.locator('.task-preview strong').allTextContents(), ['4 条','1 条','3 条']);
  await dialog.locator('.input-review summary').click();
  const rows = dialog.locator('tbody tr');
  assert.equal(await rows.count(), 4);
  for (const [id, evidence] of [['G-002','Q02'],['G-003','wrist.webm'],['G-004','state[2]']]) {
    assert.ok((await rows.filter({ hasText:id }).textContent()).includes(evidence));
  }
  await dialog.screenshot({ path:'test-results/usability/create-task.png' });
  await page.getByRole('checkbox', { name:'确认输入范围及排除决定，提交后冻结快照。' }).check();
  await button('创建任务').click(); await button('开始执行').waitFor();
  assert.equal(await button('下载 JSONL').count(), 0, 'Queued task has no output download');
  await button('开始执行').click(); await button('下载 JSONL').waitFor();
  await page.getByRole('heading', { name:'整理完成，清单已生成', exact:true }).waitFor();
  await page.screenshot({ path:'test-results/usability/task-result.png', fullPage:true });
  assert.ok(await button('下载 JSONL').evaluate(el => el.getBoundingClientRect().bottom < innerHeight), 'Primary result download is in the first viewport');
  const output = (await readFile(await download('下载 JSONL'), 'utf8')).trim().split('\n').map(JSON.parse);
  assert.deepEqual(output.map(e => e.episode_id), ['G-001']);
  const exclusions = await jsonDownload('下载排除清单'), provenance = await jsonDownload('下载来源记录');
  assert.deepEqual(exclusions.exclusions.map(e => e.id), ['G-002','G-003','G-004']);
  assert.deepEqual(provenance.input.map(e => e.id), ['G-001','G-002','G-003','G-004']);
  const data = await archive();
  assert.equal(data.datasets.find(d => d.id === 'acceptance-fixture').episodes.length, 4);
  assert.equal(data.versions.length, 0, 'Processing must not silently save a dataset version');
  await button('查看该数据集版本').click();
  await page.getByRole('heading', { name:'当前数据 · 4 条', exact:true }).waitFor();
  await page.locator('.page-heading').getByRole('button', { name:'保存当前版本', exact:true }).click();
  await page.getByRole('status').filter({ hasText:'已保存 v1' }).waitFor();
  await button('v1').click();
  await page.getByRole('heading', { name:'元数据清单', exact:true }).waitFor();
  await page.getByRole('heading', { name:'完整数据包 ZIP', exact:true }).waitFor();
  assert.equal(await button('下载数据集 ZIP').isEnabled(), false, 'Missing saved fingerprints cannot produce a full package');
  assert.equal(await button('仅下载版本清单').isEnabled(), true);
  const manifest = await jsonDownload('仅下载版本清单');
  assert.deepEqual(manifest.episodes.map(e => e.id), ['G-001','G-002','G-003','G-004'], 'Saved version contains the whole dataset, including failed records');
  await page.evaluate(() => { window.scrollTo(0, 0); document.activeElement?.blur(); });
  await page.screenshot({ path:'test-results/usability/version-detail.png', fullPage:true });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'No page-wide horizontal overflow at 1280px');
  // The same download choices must work from the list dialog, not just detail.
  await button('返回版本列表').click(); await button('下载').click();
  assert.equal(await page.getByRole('dialog').getByRole('button', { name:'下载数据集 ZIP', exact:true }).isEnabled(), false);
  assert.deepEqual((await jsonDownload('仅下载版本清单')).episodes, manifest.episodes);
  await page.getByRole('dialog').locator('.dialog-footer').getByRole('button', { name:'关闭', exact:true }).click();
  await button('v1').click(); await button('恢复为当前数据').click();
  assert.deepEqual(await page.locator('.restore-steps strong').allTextContents(), ['先保留当前状态','将当前数据恢复到 v1','重新关联文件并检查']);
  const beforeCancel = await archive();
  await button('取消').click(); assert.deepEqual(await archive(), beforeCancel);
  await button('打开当前数据').click();
  await page.getByRole('heading', { name:'数据目录', exact:true }).waitFor();
  assert.equal(await page.locator('tbody tr').count(), 4);
  await nav('任务中心'); await button('处理记录').click();
  await page.locator('.center-caption').waitFor();
  assert.equal((await archive()).tasks[0].output.episodes.length, 1);
});
