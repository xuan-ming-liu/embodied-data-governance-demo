import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { newWorkspace, addDataset, validateWorkspace, restoreWorkspaceMetadata } from '../src/domain/workspace.js';
import { saveDatasetVersion, restoreDatasetVersion, deleteVersion, datasetVersions, versionManifest } from '../src/domain/versions.js';
import { updateProfile } from '../src/domain/profile.js';
import { parseManifest, toManifest } from '../src/domain/import.js';
import { fingerprintFiles, buildVersionPackage, MAX_PACKAGE_BYTES } from '../src/services/version-files.js';
import { WorkspaceRepository, WORKSPACE_KEY } from '../src/services/workspace-repository.js';
import { createContext } from '../src/application/context.js';
import { persistVersion } from '../src/application/controllers/versions.js';
import { userView } from '../src/ui/user.js';
import { taskCenterView } from '../src/ui/version-center.js';
import { createUiState } from '../src/application/ui-state.js';
const at = '2026-12-14T12:00:00Z';
const save = (w, id, datasetId = w.activeDatasetId) => saveDatasetVersion(w, { id, datasetId, at });
function memory() {
  const values = new Map();
  return { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) };
}
function setup() {
  const storage = memory(), repo = new WorkspaceRepository(storage), ctx = createContext(null, repo, true);
  ctx.now = () => at;
  return { storage, repo, ctx };
}
function actualFiles() {
  const manifest = toManifest(newWorkspace().datasets[0]);
  manifest.id = 'actual-files'; manifest.name = '小型文件测试'; manifest.episodes = manifest.episodes.slice(0, 1);
  manifest.episodes[0].excludedReason = '人工核对后排除';
  const inventory = new Map(Object.values(manifest.episodes[0].files).map(f => [f.path, new File(['original bytes'], f.path.split('/').at(-1), { lastModified: 1000 })]));
  const dataset = parseManifest(manifest, inventory);
  const workspace = addDataset(newWorkspace(), dataset);
  return { inventory, dataset, workspace };
}

test('版本按数据集独立编号，完整保存16条且不可被后续编辑或删除操作改写', () => {
  let w = newWorkspace(); const first = w.activeDatasetId;
  w = save(w, 'V-one');
  w.datasets[0].episodes[0].description = '新说明';
  w = save(w, 'V-two');
  w = addDataset(w, { ...structuredClone(w.datasets[0]), id: 'other', versionSequence: 0 });
  w = save(w, 'V-other');
  assert.deepEqual(datasetVersions(w, first).map(v => v.number), [2, 1]);
  assert.deepEqual(datasetVersions(w, 'other').map(v => v.number), [1]);
  assert.equal(w.versions[0].dataset.episodes.length, 16);
  assert.equal(w.versions[0].dataset.episodes[0].description, '抓取工作台上的红色方块，放入右侧料盒。');
  assert.equal(w.versions[1].dataset.episodes[0].description, '新说明');
  w = deleteVersion(w, 'V-two');
  w = save(w, 'V-three', first);
  assert.equal(w.versions.at(-1).number, 3);
  assert.equal(w.datasets[1].episodes[0].description, '新说明');
  validateWorkspace(w);
});

test('恢复自动保留当前状态，仅还原目标数据集；历史报告不冒充新的核验', () => {
  let w = save(newWorkspace(), 'V-one'); const first = w.activeDatasetId;
  w.datasets[0].episodes[0].description = '恢复前的人工修改';
  w.datasets[0].episodes[0].excludedReason = '新排除理由';
  w = addDataset(w, { ...structuredClone(w.datasets[0]), id: 'other' });
  const other = structuredClone(w.datasets[1]);
  const result = restoreDatasetVersion(w, { id: 'V-one', checkpointId: 'V-checkpoint', at });
  assert.equal(result.versions.at(-1).kind, 'before-restore');
  assert.equal(result.versions.at(-1).dataset.episodes[0].description, '恢复前的人工修改');
  assert.equal(result.versions.at(-1).dataset.episodes[0].excludedReason, '新排除理由');
  assert.equal(result.activeDatasetId, first);
  assert.equal(result.datasets[0].episodes[0].description, '抓取工作台上的红色方块，放入右侧料盒。');
  assert.equal(result.datasets[0].episodes[0].revision, 2);
  assert.equal(result.datasets[0].episodes[0].report, null);
  assert.equal(result.datasets[0].episodes[0].files.front.exists, null);
  assert.deepEqual(result.datasets[1], other);
  assert.deepEqual(result.tasks, w.tasks);
  assert.equal(w.datasets[0].episodes[0].description, '恢复前的人工修改');
});

test('不存在、重复、损坏版本和未完成任务禁止恢复，不静默使用错误范围', () => {
  const w = save(newWorkspace(), 'V-one');
  assert.throws(() => save(w, 'V-one'), /结构/);
  assert.throws(() => restoreDatasetVersion(w, { id: 'V-missing', checkpointId: 'V-c', at }), /不存在/);
  for (const status of ['queued', 'running']) {
    assert.throws(() => restoreDatasetVersion({ ...w, tasks: [{ dataset: { id: w.activeDatasetId }, status }] }, { id: 'V-one', checkpointId: 'V-c', at }), /先完成任务/);
  }
  const broken = structuredClone(w); broken.versions[0].dataset.episodes[0].description = null;
  assert.throws(() => validateWorkspace(broken));
  const corrupt = structuredClone(w); corrupt.versions[0].fingerprints = [{ path: '../bad', size: 1, sha256: 'x' }];
  assert.throws(() => validateWorkspace(corrupt), /指纹/);
});

test('v3自动迁移、刷新和备份恢复保留版本及个人资料；迁移写入失败不覆盖旧数据', () => {
  const storage = memory(), old = newWorkspace();
  old.schemaVersion = 3; delete old.versions; delete old.profile;
  old.datasets[0].episodes[0].description = '旧存档说明';
  storage.setItem(WORKSPACE_KEY, JSON.stringify(old));
  const repo = new WorkspaceRepository(storage); let w = repo.open(at);
  assert.equal(w.schemaVersion, 5); assert.equal(w.profile.displayName, '演示用户');
  assert.equal(w.datasets[0].episodes[0].description, '旧存档说明');
  w.profile = updateProfile({ displayName: '测试用户', organization: '研究组', email: '' });
  w = repo.save(save(w, 'V-one'), w.revision, at);
  assert.deepEqual(repo.open(at), w);
  const restored = restoreWorkspaceMetadata(w, newWorkspace());
  assert.deepEqual(restored.versions, w.versions); assert.deepEqual(restored.profile, w.profile);
  assert.equal(restored.datasets[0].episodes[0].report, null);
  const failed = memory(); failed.setItem(WORKSPACE_KEY, JSON.stringify(old));
  failed.setItem = () => { throw new Error('quota'); };
  assert.throws(() => new WorkspaceRepository(failed).open(at), /quota/);
  assert.equal(JSON.parse(failed.getItem(WORKSPACE_KEY)).schemaVersion, 3);
});

test('保存或恢复发生配额失败，当前数据与版本列表保持原样；只读拒绝写入', async () => {
  const { ctx, storage } = setup(); await persistVersion(ctx);
  const before = ctx.data, original = storage.getItem(WORKSPACE_KEY);
  storage.setItem = () => { throw new Error('quota'); };
  await assert.rejects(persistVersion(ctx), /quota/);
  await assert.rejects(persistVersion(ctx, ctx.data.versions[0].id), /quota/);
  assert.equal(ctx.data, before); assert.equal(storage.getItem(WORKSPACE_KEY), original);
  assert.equal(ctx.ui.versionBusy, false);
  ctx.writable = false;
  await assert.rejects(persistVersion(ctx), /只读/);
});

test('指纹读取期间的并发编辑和重复点击不会覆盖新数据或创建重复版本', async () => {
  const { ctx } = setup(); let release;
  const pending = new Promise(resolve => { release = resolve; });
  const path = ctx.state.dataset.episodes[0].files.front.path;
  ctx.inventories.set(ctx.data.activeDatasetId, new Map([[path, { size: 1, arrayBuffer: () => pending }]]));
  const first = persistVersion(ctx);
  await assert.rejects(persistVersion(ctx), /正在处理/);
  ctx.updateEpisode('EP-101', e => ({ ...e, description: '异步期间修改' }));
  release(new Uint8Array([1]).buffer);
  await assert.rejects(first, /工作区已变化/);
  assert.equal(ctx.data.versions.length, 0);
  assert.equal(ctx.state.dataset.episodes[0].description, '异步期间修改');
});

test('完整ZIP由Python标准库独立解包，校验文件字节、版本内容、来源和排除决定', async () => {
  const { dataset, workspace, inventory } = actualFiles();
  const fingerprints = await fingerprintFiles(dataset, inventory);
  assert.equal(fingerprints[0].sha256, createHash('sha256').update('original bytes').digest('hex'));
  const w = saveDatasetVersion(workspace, { datasetId: dataset.id, id: 'V-package', at, fingerprints });
  const v = w.versions[0];
  workspace.datasets.at(-1).episodes[0].description = '保存后修改';
  const blob = await buildVersionPackage(v, inventory);
  const script = `import sys,io,zipfile,json,base64
z=zipfile.ZipFile(io.BytesIO(base64.b64decode(sys.stdin.read())))
assert z.testzip() is None
assert len(z.namelist())==6
m=json.loads(z.read('manifest.json')); v=json.loads(z.read('version.json'))
assert len(m['episodes'])==1
assert m['episodes'][0]['id']=='EP-101'
assert m['episodes'][0]['description']=='抓取工作台上的红色方块，放入右侧料盒。'
assert m['episodes'][0]['excludedReason']=='人工核对后排除'
for f in m['episodes'][0]['files'].values(): assert z.read(f['path'])==b'original bytes'
assert v['sourceDatasetId']=='actual-files' and v['number']==1
print('independent unzip passed')`;
  assert.match(execFileSync('python3', ['-c', script], { input: Buffer.from(await blob.arrayBuffer()).toString('base64'), encoding: 'utf8' }), /passed/);
  assert.equal(parseManifest(versionManifest(v)).episodes[0].excludedReason, '人工核对后排除');
});

test('缺原文件、同大小同时间内容变化、无指纹和超限数据不生成伪完整包', async () => {
  const { dataset, workspace, inventory } = actualFiles();
  const fingerprints = await fingerprintFiles(dataset, inventory);
  const v = saveDatasetVersion(workspace, { datasetId: dataset.id, id: 'V-p', at, fingerprints }).versions[0];
  await assert.rejects(buildVersionPackage(v, new Map()), /关联/);
  const altered = new Map(inventory); altered.set(fingerprints[0].path, new File(['modified bytes'], 'changed', { lastModified: 1000 }));
  await assert.rejects(buildVersionPackage(v, altered), /内容与保存版本时不一致/);
  await assert.rejects(buildVersionPackage({ ...v, fingerprints: [] }, inventory), /缺少文件指纹/);
  const large = new Map([[fingerprints[0].path, { size: MAX_PACKAGE_BYTES + 1, arrayBuffer: () => { throw new Error('must not read'); } }]]);
  assert.deepEqual(await fingerprintFiles(dataset, large), []);
  await assert.rejects(buildVersionPackage(v, new Map([...inventory, ...large])), /128 MB/);
});

test('个人资料有校验与HTML转义，版本署名不因后来更名改变', () => {
  assert.throws(() => updateProfile({ displayName: ' ', organization: '', email: '' }), /名称/);
  assert.throws(() => updateProfile({ displayName: 'A', organization: '', email: 'wrong' }), /邮箱/);
  let w = newWorkspace(); w.profile = updateProfile({ displayName: '<img src=x>', organization: '团队', email: 'a@b.com' });
  w = save(w, 'V-author'); w.profile.displayName = '新姓名';
  assert.equal(w.versions[0].author, '<img src=x>');
  assert.doesNotMatch(taskCenterView(w, createUiState(), ''), /<img src=x>/);
  w.profile.displayName = '<script>alert(1)</script>';
  assert.match(userView(w), /&lt;script&gt;/);
});

test('重新关联历史版本文件不覆盖当前目录文件或当前质量证据', async () => {
  const { attachVersionFiles } = await import('../src/application/controllers/versions.js');
  const { dataset, workspace, inventory } = actualFiles();
  const { ctx } = setup();
  const fingerprints = await fingerprintFiles(dataset, inventory);
  ctx.commitWorkspace(saveDatasetVersion(workspace, { datasetId: dataset.id, id: 'V-attach', at, fingerprints }));
  const current = new Map([['unrelated', new File(['current'], 'current')]]);
  ctx.inventories.set(dataset.id, current);
  ctx.ui.attachVersionId = 'V-attach';
  const files = [...inventory].map(([path, file]) => { Object.defineProperty(file, 'webkitRelativePath', { value: `root/${path}` }); return file; });
  const manifest = new File([JSON.stringify(toManifest(dataset))], 'manifest.json');
  Object.defineProperty(manifest, 'webkitRelativePath', { value: 'root/manifest.json' });
  files.push(manifest);
  const before = ctx.data;
  await attachVersionFiles(ctx, { target: { files, value: 'directory' } });
  assert.equal(ctx.inventories.get(dataset.id), current);
  assert.equal(ctx.data, before);
  assert.equal(ctx.versionInventories.get('V-attach').get(fingerprints[0].path), inventory.get(fingerprints[0].path));
});
