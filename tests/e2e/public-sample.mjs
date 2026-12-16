import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { withWorkbench } from './support/workbench.mjs';

// Opt-in only: the pinned public sample is never downloaded by CI or shipped in dist.
if (!process.argv[2] || !process.argv[3]) {
  throw new Error('Usage: npm run test:e2e:public -- <raw directory> <import-ready directory>');
}
const rawRoot = resolve(process.argv[2]), directory = resolve(process.argv[3]);
const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const lock = await readJson('scripts/adapters/berkeley-ur5-source.json');
const manifest = await readJson(join(directory, 'manifest.json'));
const provenance = await readJson(join(directory, 'provenance.json'));
const expectedIds = ['UR5-000000', 'UR5-000001', 'UR5-000002'];
assert.equal(provenance.revision, lock.revision);
assert.deepEqual(manifest.episodes.map(e => e.id), expectedIds);
async function verifySource() {
  for (const entry of lock.files) {
    const bytes = await readFile(join(rawRoot, entry.path));
    assert.equal(bytes.length, entry.bytes, entry.path);
    assert.equal(sha(bytes), entry.sha256, entry.path);
  }
}
await verifySource();
const sourceTasks = (await readFile(join(rawRoot, 'meta/tasks.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
for (const e of manifest.episodes) {
  assert.ok(sourceTasks.some(t => t.task === e.description));
  const origin = provenance.episodes.find(p => p.episode_id === e.id);
  for (const key of ['front', 'wrist']) {
    const lockedVideo = lock.files.find(f => f.path === origin.videos[key].source_path);
    assert.equal(sha(await readFile(join(directory, e.files[key].path))), lockedVideo.sha256);
  }
}
// Fingerprint all imported files before and after the browser workflow, including JSON.
const importedPaths = ['manifest.json', 'provenance.json', 'SOURCE_README.md',
  ...manifest.episodes.flatMap(e => Object.values(e.files).map(f => f.path))];
const initialHashes = await Promise.all(importedPaths.map(async p => sha(await readFile(join(directory, p)))));
const unpacked = await mkdtemp(join(tmpdir(), 'edg-public-zip-'));
try {
  await withWorkbench('public-sample', async ({ page, context, base, button, nav, choose, archive, importDirectory, download, jsonDownload }) => {
    await importDirectory(directory);
    assert.equal(await page.locator('tbody tr').count(), 3);
    assert.equal(await page.locator('tbody').getByText('规则通过', { exact: true }).count(), 3);
    await page.locator('select[name="taskType"]').selectOption('抓取搬运');
    await button('查询').click();
    assert.equal(await page.locator('tbody tr').count(), 1);
    await button('UR5-000002').click();
    await page.waitForFunction(() => document.querySelectorAll('video').length === 2 &&
      [...document.querySelectorAll('video')].every(v => v.readyState >= 2 && !v.error));
    const durations = await page.locator('video').evaluateAll(videos => videos.map(v => v.duration));
    assert.ok(durations.every(d => Math.abs(d - 16.2) < 0.01));
    await page.getByRole('spinbutton', { name: '定位秒数' }).fill('6');
    await button('定位').click();
    await page.waitForFunction(() => [...document.querySelectorAll('video')].every(v => !v.seeking && Math.abs(v.currentTime - 6) < 0.05));
    assert.match(await page.locator('#joint-value').textContent(), /state\[0\] 0\.37983 · state\[1\] 0\.24995/);
    await button('播放').click();
    await page.waitForFunction(() => [...document.querySelectorAll('video')].every(v => !v.paused && v.currentTime > 6.1));
    await button('暂停').click();
    assert.ok((await page.locator('video').evaluateAll(vs => vs.map(v => v.paused))).every(Boolean));
    await page.locator('#camera-view').selectOption('wrist');
    await page.waitForFunction(() => document.querySelectorAll('video').length === 1 && document.querySelector('video').readyState >= 2);
    await nav('数据目录'); await button('重置').click();
    await button('选择筛选结果').click(); await button('检查所选数据').click();
    await button('保存当前版本').click();
    await page.getByRole('status').filter({ hasText: '已保存 v1' }).waitFor();
    const saved = (await archive()).versions.find(v => v.dataset.id === manifest.id && v.number === 1);
    assert.equal(saved.fingerprints.length, 12);
    await button('创建整理任务').click();
    assert.deepEqual(await page.locator('.task-preview strong').allTextContents(), ['3 条', '3 条', '0 条']);
    await page.getByRole('checkbox', { name: '确认输入范围及排除决定，提交后冻结快照。' }).check();
    await button('创建任务').click(); await button('开始执行').click();
    await button('下载 JSONL').waitFor();
    const rows = (await readFile(await download('下载 JSONL'), 'utf8')).trim().split('\n').map(JSON.parse);
    assert.deepEqual(rows.map(r => r.episode_id), expectedIds);
    assert.ok(Math.abs(rows.reduce((n, r) => n + r.duration_seconds, 0) - 45.6) < 1e-9);
    for (const [i, row] of rows.entries()) {
      assert.deepEqual(row.source, { dataset_id: manifest.id, revision: 1 });
      assert.equal(row.task.description, manifest.episodes[i].description);
      assert.equal(row.captured_at, null);
      for (const [key, file] of Object.entries(manifest.episodes[i].files)) assert.equal(row.modalities[key].uri, file.path);
    }
    const task = (await archive()).tasks.at(-1);
    assert.deepEqual(task.output.excluded, []);

    await nav('数据目录'); await button('UR5-000002').click(); await button('编辑').click();
    const amended = manifest.episodes[2].description + ' [仅测试版本恢复的人工备注]';
    await page.getByRole('textbox', { name: '任务说明', exact: true }).fill(amended);
    await page.getByRole('textbox', { name: '修改依据', exact: true }).fill('验收测试备注；不改变源数据事实');
    await button('保存修改').click(); await page.getByText('待复查', { exact: true }).waitFor();
    await nav('任务中心'); await button('数据集版本').click(); await button('v1').click();
    await button('恢复为当前数据').click(); await button('保存当前状态并恢复').click();
    await page.getByRole('status').filter({ hasText: '已恢复历史元数据' }).waitFor();
    const restored = await archive();
    assert.deepEqual(restored.tasks.at(-1), task, 'Restoring metadata must not rewrite completed tasks');
    assert.deepEqual(restored.versions.find(v => v.id === saved.id), saved, 'Historical snapshot stays immutable');
    assert.equal(restored.versions.find(v => v.dataset.id === manifest.id && v.number === 2).dataset.episodes[2].description, amended);
    assert.equal(restored.datasets.find(d => d.id === manifest.id).episodes[2].description, manifest.episodes[2].description);
    assert.ok(restored.datasets.find(d => d.id === manifest.id).episodes.every(e => e.report === null));
    await nav('数据目录'); await button('UR5-000002').click();
    assert.equal(await button('播放').isEnabled(), false, 'Restore requires current files to be reattached');
    await nav('任务中心');
    await button('v1').click();
    const downloadedManifest = await jsonDownload('仅下载版本清单');
    assert.deepEqual(downloadedManifest.episodes.map(e => e.description), manifest.episodes.map(e => e.description));
    await choose(button('关联此版本原目录'), directory);
    await page.getByRole('status').filter({ hasText: '原目录内容与此版本一致' }).waitFor();
    const zip = await download('下载数据集 ZIP');
    // Independent standard-library ZIP reader verifies bytes, paths and source metadata.
    execFileSync('python3', ['-c', `import sys,zipfile,json,pathlib,hashlib
z=zipfile.ZipFile(sys.argv[1]); root=pathlib.Path(sys.argv[2]); assert z.testzip() is None
m=json.loads(z.read('manifest.json')); v=json.loads(z.read('version.json'))
assert v['sourceDatasetId']=='berkeley-ur5-public' and v['number']==1
assert [e['id'] for e in m['episodes']]==['UR5-000000','UR5-000001','UR5-000002']
assert len(z.namelist())==14
for e in m['episodes']:
 for f in e['files'].values():
  p=f['path']; assert p.startswith('files/') and '..' not in p.split('/')
  assert z.read(p)==(root/p.removeprefix('files/')).read_bytes()
for f in v['fingerprints']:
 assert hashlib.sha256(z.read('files/'+f['path'])).hexdigest()==f['sha256']
z.extractall(sys.argv[3])`, zip, directory, unpacked]);
    // Re-import the actual downloaded ZIP in fresh storage. No ID edits or mocked files.
    const fresh = await context.browser().newContext({ viewport: { width: 1440, height: 1000 } });
    try {
      const tab = await fresh.newPage();
      const errors = [];
      tab.on('pageerror', error => errors.push(error.message));
      await tab.goto(base + '#/datasets');
      await tab.getByRole('button', { name: '登记数据集', exact: true }).click();
      const [chooser] = await Promise.all([tab.waitForEvent('filechooser'), tab.getByRole('button', { name: /^选择本地目录/ }).click()]);
      await chooser.setFiles(unpacked);
      await tab.getByRole('button', { name: '确认导入并检查', exact: true }).click();
      await tab.getByRole('heading', { name: '数据目录', exact: true }).waitFor();
      assert.equal(await tab.locator('tbody tr').count(), 3);
      assert.equal(await tab.locator('tbody').getByText('规则通过', { exact: true }).count(), 3);
      await tab.getByRole('button', { name: 'UR5-000002', exact: true }).click();
      await tab.waitForFunction(() => document.querySelectorAll('video').length === 2 && [...document.querySelectorAll('video')].every(v => v.readyState >= 2 && !v.error));
      assert.deepEqual(errors, []);
    } finally { await fresh.close(); }
    console.log('Public sample: 13 source hashes; 3 episodes / 45.6 s; real dual-video playback; 3 kept / 0 excluded; restore checkpoint; 12 ZIP file bytes; re-imported ZIP videos.');
  });
  await verifySource();
  assert.deepEqual(await Promise.all(importedPaths.map(async p => sha(await readFile(join(directory, p))))), initialHashes);
} finally {
  await rm(unpacked, { recursive: true, force: true });
}
