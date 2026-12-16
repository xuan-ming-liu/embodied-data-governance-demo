import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, cp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withWorkbench } from './support/workbench.mjs';

// Artificial metadata reuses a tiny media fixture. This tests scope, not media scale.
const root = await mkdtemp(join(tmpdir(), 'edg-catalog-'));
const fixture = JSON.parse(await readFile('tests/fixtures/acceptance/manifest.json', 'utf8'));
const id = n => `P-${String(n).padStart(3, '0')}`;
const ids = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => id(from + i));
const manifest = { schemaVersion: 1, id: 'pagination-fixture', name: '分页人工夹具',
  episodes: Array.from({ length: 47 }, (_, index) => {
    const n = index + 1, e = structuredClone(fixture.episodes[0]);
    return { ...e, id: id(n), robot: n <= 35 ? 'UR5e' : 'Franka',
      taskType: n <= 27 ? '抓取' : '放置', scene: n <= 20 ? '工作台 A' : '工作台 B',
      capturedAt: n === 47 ? null : n <= 20 ? '2026-12-01T08:00:00Z' : '2026-12-02T08:00:00Z',
      duration: n + 10, description: [5, 21, 42].includes(n) ? '' : `人工分页验收记录 ${n}`,
      cameras: { front: { fps: 10, frames: (n + 10) * 10 }, wrist: { fps: 10, frames: (n + 10) * 10 } } };
  }) };
try {
  await cp('tests/fixtures/acceptance/G-001', join(root, 'G-001'), { recursive: true });
  await writeFile(join(root, 'manifest.json'), JSON.stringify(manifest));
  await withWorkbench('catalog', async ({ page, button, nav, importDirectory, archive, download, jsonDownload }) => {
    await importDirectory(root);
    const rowIds = () => page.locator('tbody [data-action="episode"]').evaluateAll(nodes =>
      nodes.filter(n => n.textContent.startsWith('P-')).map(n => n.textContent));
    const selected = async n => page.getByText(`已选择 ${n} 条`, { exact: true }).waitFor();
    const footer = text => page.locator('.table-footer').getByText(text, { exact: true }).waitFor();
    const stat = async (name, value) => assert.equal(await page.locator('.stat').filter({ has: page.locator('span', { hasText: name }) }).locator('strong').textContent(), String(value));
    const query = async fields => {
      for (const [name, value] of Object.entries(fields)) {
        const input = page.locator(`#filters [name="${name}"]`);
        if (['scene', 'from', 'to'].includes(name) && !await input.isVisible()) await page.locator('.more-filters summary').click();
        if (['robot', 'taskType', 'scene', 'quality'].includes(name)) await input.selectOption(value);
        else await input.fill(value);
      }
      await button('查询').click();
    };
    await footer('第 1 / 6 页 · 共 47 条');
    assert.deepEqual(await rowIds(), ids(1, 8));
    await stat('当前筛选', 47); await stat('总时长', '26.6 分');
    await stat('规则通过', 44); await stat('发现问题', 3);
    const original = (await archive()).datasets.find(d => d.id === manifest.id);
    await page.getByRole('checkbox', { name: '选择本页全部轨迹', exact: true }).check();
    await button('下一页').click();
    await page.getByRole('checkbox', { name: '选择 P-009', exact: true }).check();
    await selected(9);
    await query({ query: 'P-047' });
    await page.getByText('其中 9 条不在当前筛选结果中', { exact: true }).waitFor();
    await button('选择筛选结果').click(); await selected(10);
    await button('重置').click(); await button('下一页').click();
    assert.equal(await page.getByRole('checkbox', { name: '选择 P-009', exact: true }).isChecked(), true);
    await button('上一页').click();
    await page.getByRole('checkbox', { name: '选择本页全部轨迹', exact: true }).uncheck();
    await selected(2);
    await button('清空').click(); await selected(0);

    await page.locator('#page-size').selectOption('20');
    await button('下一页').click(); assert.deepEqual(await rowIds(), ids(21, 40));
    await button('下一页').click(); assert.deepEqual(await rowIds(), ids(41, 47));
    assert.equal(await button('下一页').isEnabled(), false);
    await page.locator('#page-size').selectOption('50');
    await footer('第 1 / 1 页 · 共 47 条'); assert.deepEqual(await rowIds(), ids(1, 47));
    await page.locator('#sort').selectOption('duration');
    assert.deepEqual(await rowIds(), ids(1, 47).reverse());
    await page.locator('#sort').selectOption('date');
    assert.deepEqual(await rowIds(), [...ids(21, 46), ...ids(1, 20), id(47)]);
    await query({ from: '2026-12-01', to: '2026-12-01', scene: '工作台 A', quality: 'fail' });
    assert.deepEqual(await rowIds(), [id(5)]);
    await query({ from: '2026-12-03', to: '2026-12-01' });
    await page.getByRole('status').filter({ hasText: '起始日期不能晚于结束日期' }).waitFor();
    assert.deepEqual(await rowIds(), [id(5)], 'Invalid dates do not publish new filters');
    await button('重置').click();
    await query({ to: '2026-12-31' });
    assert.deepEqual(await rowIds(), ids(1, 46), 'Unknown capture dates are excluded even with only an upper date bound');
    await button('重置').click();
    await query({ query: '不存在的轨迹' });
    await footer('第 1 / 1 页 · 共 0 条'); await stat('当前筛选', 0);
    assert.equal(await button('导出当前清单').isEnabled(), false);
    await button('选择筛选结果').click(); await selected(0);
    await button('重置').click();

    // Selection is additive by contract; a hidden selection must not silently disappear.
    await page.getByRole('checkbox', { name: '选择 P-047', exact: true }).check();
    await query({ robot: 'UR5e', taskType: '抓取' });
    await stat('当前筛选', 27); await stat('总时长', '10.8 分');
    await stat('规则通过', 25); await stat('发现问题', 2);
    await button('选择筛选结果').click(); await selected(28);
    await page.getByText('其中 1 条不在当前筛选结果中', { exact: true }).waitFor();
    await button('创建整理任务').click();
    assert.deepEqual(await page.locator('.task-preview strong').allTextContents(), ['28 条', '26 条', '2 条']);
    await button('取消').click();
    await button('清空').click(); await button('选择筛选结果').click(); await selected(27);
    await page.locator('#page-size').selectOption('8');
    await footer('第 1 / 4 页 · 共 27 条');
    const exported = await jsonDownload('导出当前清单');
    assert.deepEqual(exported.episodes.map(e => e.id), ids(1, 27), 'Export includes all filtered pages');
    assert.deepEqual((await archive()).datasets.find(d => d.id === manifest.id), original, 'Browsing must not mutate dataset');
    await button('创建整理任务').click();
    assert.deepEqual(await page.locator('.task-preview strong').allTextContents(), ['27 条', '25 条', '2 条']);
    await page.locator('.input-review summary').click();
    assert.equal(await page.getByRole('dialog').locator('tbody tr').count(), 27, 'Input review must not truncate at the first page or 20 records');
    assert.ok((await page.getByRole('dialog').locator('tbody tr').last().textContent()).includes('P-027'));
    await page.getByRole('checkbox', { name: '确认输入范围及排除决定，提交后冻结快照。' }).check();
    await button('创建任务').click(); await button('开始执行').waitFor();
    let task = (await archive()).tasks.at(-1);
    assert.deepEqual(task.input.map(e => e.id), ids(1, 27));
    assert.equal(task.dataset.id, manifest.id);
    await button('开始执行').click(); await button('下载 JSONL').waitFor();
    const output = (await readFile(await download('下载 JSONL'), 'utf8')).trim().split('\n').map(JSON.parse);
    assert.deepEqual(output.map(e => e.episode_id), ids(1, 27).filter(x => ![id(5), id(21)].includes(x)));
    assert.equal(output.reduce((sum, e) => sum + e.duration_seconds, 0), 602);
    assert.ok(output.every(e => e.source.dataset_id === manifest.id && e.source.revision === 1));
    task = (await archive()).tasks.at(-1);
    assert.deepEqual(task.output.excluded.map(e => e.id), [id(5), id(21)]);
    assert.ok(task.output.excluded.every(e => e.reasons.some(r => r.includes('Q02'))));

    // A second dataset intentionally has the same episode ID; scopes must remain distinct.
    await writeFile(join(root, 'manifest.json'), JSON.stringify({ ...manifest, id: 'pagination-other', episodes: [manifest.episodes[0]] }));
    await importDirectory(root); await selected(0);
    assert.deepEqual(await rowIds(), [id(1)]);
    await page.getByRole('checkbox', { name: '选择 P-001', exact: true }).check();
    await nav('数据集');
    await page.getByRole('article').filter({ hasText: 'pagination-fixture' }).getByRole('button', { name: '打开目录', exact: true }).click();
    await selected(0); await footer('第 1 / 6 页 · 共 47 条');
    assert.deepEqual((await archive()).tasks.at(-1), task, 'Switching does not mutate frozen task');
  });
} finally {
  await rm(root, { recursive: true, force: true });
}
