import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { withWorkbench } from './support/workbench.mjs';

const root = await mkdtemp(join(tmpdir(), 'edg-file-intake-'));
const source = join(root, 'source'), alternate = join(root, 'alternate');
const raw = JSON.parse(await readFile('tests/fixtures/acceptance/manifest.json', 'utf8'));
try {
  await cp('tests/fixtures/acceptance', source, { recursive:true });
  await cp(source, alternate, { recursive:true });
  const metadataPath = join(root, 'metadata.json');
  await writeFile(metadataPath, JSON.stringify({ ...raw, id:'metadata-only' }));
  await mkdir('test-results/file-intake', { recursive:true });
  await withWorkbench('file-intake', async ({ page, button, nav, choose, archive }) => {
    const summary = () => page.getByRole('dialog').locator('.file-summary strong').allTextContents();
    const selectDirectory = async directory => {
      await nav('数据集'); await button('登记数据集').click();
      await choose(page.getByRole('button', { name:/^选择本地目录/ }), directory);
    };
    const attach = directory => choose(button('重新关联目录'), directory);
    const active = data => data.datasets.find(d => d.id === 'acceptance-fixture');
    const mediaReady = () => page.waitForFunction(() => document.querySelectorAll('video').length === 2 &&
      [...document.querySelectorAll('video')].every(v => v.readyState >= 2 && !v.error));

    await button('登记数据集').click();
    await choose(page.getByRole('button', { name:/^导入 JSON 清单/ }), metadataPath);
    await button('确认导入并检查').waitFor();
    assert.deepEqual(await summary(), ['0','0','16']);
    await button('确认导入并检查').click(); await button('G-003').click();
    await page.getByText('尚未关联视频', { exact:true }).first().waitFor();
    assert.equal(await page.getByText('尚未关联视频', { exact:true }).count(), 2);
    assert.equal(await button('播放').isEnabled(), false);

    const beforeImport = await archive();
    await selectDirectory(source); await button('确认导入并检查').waitFor();
    assert.deepEqual(await summary(), ['15','1','0']);
    await page.locator('.file-problems summary').click();
    const missing = page.getByRole('dialog').locator('tbody tr');
    assert.equal(await missing.count(), 1);
    assert.match(await missing.textContent(), /G-003\/wrist.webm.*G-003.*files.wrist.path/);
    await page.getByRole('dialog').screenshot({ path:'test-results/file-intake/import-preview.png' });
    await button('取消').click(); assert.deepEqual(await archive(), beforeImport);
    await selectDirectory(source); await button('确认导入并检查').click();
    await page.getByRole('heading', { name:'数据目录', exact:true }).waitFor();
    await button('选择筛选结果').click(); await button('创建整理任务').click();
    await page.getByRole('checkbox', { name:'确认输入范围及排除决定，提交后冻结快照。' }).check();
    await button('创建任务').click(); await button('开始执行').click(); await button('下载 JSONL').waitFor();
    await nav('数据目录'); await button('保存当前版本').click();
    await page.getByRole('status').filter({ hasText:'已保存 v1' }).waitFor();
    const frozen = await archive();
    await button('G-002').click(); await button('编辑').click();
    await page.getByRole('textbox', { name:'任务说明', exact:true }).fill('人工核实的任务说明');
    await page.locator('#metadata-form input[name="tags"]').fill('人工标签');
    await page.getByRole('textbox', { name:'修改依据', exact:true }).fill('独立夹具验收');
    await button('保存修改').click(); await button('排除本次使用').click();
    await page.getByRole('textbox', { name:'排除原因', exact:true }).fill('本次验收暂不使用');
    await button('确认排除').click();
    const human = active(await archive()).episodes.find(e => e.id === 'G-002');
    await page.reload();
    await page.getByText('尚未关联视频', { exact:true }).first().waitFor();
    assert.equal(await button('播放').isEnabled(), false);
    await attach(source);
    await page.getByText('最近一次目录关联：来源信息更新 0 / 4 条', { exact:true }).waitFor();
    await mediaReady();
    assert.deepEqual(active(await archive()).episodes.find(e => e.id === 'G-002'), human);

    // Incompatible directory and changed paths must reject the whole update.
    const beforeRejection = await archive();
    await writeFile(join(alternate, 'manifest.json'), JSON.stringify({ ...raw, id:'wrong-dataset' }));
    await attach(alternate);
    await page.getByRole('status').filter({ hasText:'当前 acceptance-fixture（4 条），目录 wrong-dataset（4 条）' }).waitFor();
    assert.deepEqual(await archive(), beforeRejection);
    const wrongPath = structuredClone(raw); wrongPath.episodes[0].files.front.path = 'wrong/front.webm';
    await writeFile(join(alternate, 'manifest.json'), JSON.stringify(wrongPath));
    await attach(alternate);
    await page.getByRole('status').filter({ hasText:'轨迹 G-001 的 files.front.path 不匹配' }).waitFor();
    assert.deepEqual(await archive(), beforeRejection);
    await mediaReady();

    // Faults exist only in temporary copies, not in original fixtures or real data.
    const changed = structuredClone(raw); changed.episodes[0].timestamps.state = [0,1,0.5];
    await writeFile(join(source, 'manifest.json'), JSON.stringify(changed));
    await writeFile(join(source, 'G-001/front.webm'), 'not a video: artificial corruption');
    await attach(source);
    await page.getByText('最近一次目录关联：来源信息更新 1 / 4 条', { exact:true }).waitFor();
    const after = await archive();
    assert.deepEqual(after.tasks, frozen.tasks); assert.deepEqual(after.versions, frozen.versions);
    assert.deepEqual(active(after).episodes.find(e => e.id === 'G-002'), human);
    const updated = active(after).episodes[0];
    assert.equal(updated.revision, 2); assert.equal(updated.report.revision, 1);
    await nav('数据目录'); await button('G-001').click();
    await page.getByRole('heading', { name:'G-001', exact:true }).waitFor();
    await page.getByText('待复查', { exact:true }).waitFor();
    await page.locator('.camera-error:visible').filter({ hasText:'浏览器无法识别视频格式或编码' }).waitFor();
    assert.equal(await button('播放').isEnabled(), false);
    await page.screenshot({ path:'test-results/file-intake/media-error.png', fullPage:true });
    await page.locator('#camera-view').selectOption('wrist');
    await page.waitForFunction(() => document.querySelectorAll('video').length === 1 && document.querySelector('video').readyState >= 2);
    await button('播放').click();
    await page.waitForFunction(() => document.querySelector('video').currentTime > 0.1);
    await button('暂停').click();
    await button('检查此轨迹').click();
    const checked = active(await archive()).episodes[0];
    assert.ok(checked.report.items.some(i => i.rule === 'Q03' && i.status === 'fail' && i.position === 'state[2]'));
    assert.ok(checked.report.items.filter(i => i.rule === 'Q01').every(i => i.status === 'pass'), 'Decoder errors must not be relabelled as missing files');
    await attach(source);
    await page.getByText('最近一次目录关联：来源信息更新 0 / 4 条', { exact:true }).waitFor();
    assert.equal(active(await archive()).episodes[0].revision, 2);
    await writeFile(join(source, 'G-001/front.webm'), '');
    await attach(source);
    await page.getByText('相机文件为空', { exact:true }).waitFor();
    assert.equal(await page.locator('video').count(), 1);
    await nav('数据目录'); await button('G-003').click();
    await page.getByRole('heading', { name:'G-003', exact:true }).waitFor();
    await page.getByText('文件缺失', { exact:true }).waitFor();
    await page.reload();
    await page.getByText('尚未关联视频', { exact:true }).first().waitFor();
    assert.equal(await page.getByText('尚未关联视频', { exact:true }).count(), 2, 'Historical missing evidence is not current directory access');
    const final = await archive();
    assert.deepEqual(final.tasks, frozen.tasks); assert.deepEqual(final.versions, frozen.versions);
    assert.deepEqual(active(final).episodes.find(e => e.id === 'G-002'), human);
  });
} finally { await rm(root, { recursive:true, force:true }); }
