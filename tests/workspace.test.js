import test from 'node:test';
import assert from 'node:assert/strict';
import { newWorkspace, addDataset, switchDataset, replaceActiveDataset, removeDataset, restoreWorkspaceMetadata, validateWorkspace } from '../src/domain/workspace.js';
import { WorkspaceRepository, WORKSPACE_KEY, LEGACY_KEY } from '../src/services/workspace-repository.js';
import { emptyState } from '../src/services/storage.js';
import { createTask } from '../src/domain/tasks.js';
const at = '2026-12-11T12:00:00Z';

function memory() {
  const values = new Map();
  return {
    getItem: k => values.get(k) ?? null,
    setItem: (k, v) => values.set(k, v)
  };
}

test('多数据集允许相同轨迹 ID，但编辑与切换范围互相隔离', () => {
  let w = newWorkspace();
  const first = w.activeDatasetId;
  const second = {
    ...structuredClone(w.datasets[0]),
    id: 'second',
    name: '第二批'
  };
  w = addDataset(w, second);
  const changed = {
    ...second,
    episodes: second.episodes.map((e, i) => i === 0 ? {
      ...e,
      description: '独立修改'
    } : e)
  };
  w = replaceActiveDataset(w, changed);
  assert.equal(w.datasets[0].episodes[0].description, '抓取工作台上的红色方块，放入右侧料盒。');
  assert.equal(w.datasets[1].episodes[0].description, '独立修改');
  assert.equal(switchDataset(w, first).activeDatasetId, first);
  assert.throws(() => addDataset(w, second), /已存在/);
  assert.throws(() => replaceActiveDataset(w, w.datasets[0]), /其他数据集/);
});

test('v2 迁移保留原存档、人工修改和任务；再次打开不制造写入', () => {
  const storage = memory(), old = emptyState();
  old.dataset.episodes[0].description = '已有修改';
  old.tasks = [createTask({ id: 'migration-task', name: '旧任务', slug: 'old-task', dataset: old.dataset, ids: [old.dataset.episodes[0].id], createdAt: at })];
  storage.setItem(LEGACY_KEY, JSON.stringify(old));
  const original = storage.getItem(LEGACY_KEY);
  const repo = new WorkspaceRepository(storage), first = repo.open(at), second = repo.open(at);
  assert.equal(first.schemaVersion, 4);
  assert.equal(first.datasets[0].episodes[0].description, '已有修改');
  assert.deepEqual(first.tasks, old.tasks);
  assert.equal(storage.getItem(LEGACY_KEY), original);
  assert.equal(first.revision, second.revision);
});

test('损坏存档不覆盖；存储写入失败不删除原数据；过期写入被拒绝', () => {
  const storage = memory(), repo = new WorkspaceRepository(storage);
  let w = repo.open(at);
  const old = repo.raw();
  const next = repo.save(w, w.revision, at);
  assert.throws(() => repo.save(w, w.revision, at), /另一个标签页/);
  assert.equal(repo.open(at).revision, next.revision);
  storage.setItem = () => {
    throw new Error('quota');
  };
  assert.throws(() => repo.reset(at), /quota/);
  assert.notEqual(repo.raw(), old);
  const before = repo.raw();
  assert.throws(() => repo.save(next, next.revision, at), /quota/);
  assert.equal(repo.raw(), before);
  const broken = memory();
  broken.setItem(WORKSPACE_KEY, '{"bad":true}');
  assert.throws(() => new WorkspaceRepository(broken).open(at));
  assert.equal(broken.getItem(WORKSPACE_KEY), '{"bad":true}');
});

test('备份恢复只恢复元数据，不恢复文件证据和旧通过状态', () => {
  const source = newWorkspace();
  source.datasets[0].episodes[0].excludedReason = '核对后排除';
  const restored = restoreWorkspaceMetadata(source, newWorkspace());
  assert.equal(restored.datasets[0].episodes[0].excludedReason, '核对后排除');
  assert.equal(restored.datasets[0].episodes[0].report, null);
  assert.equal(restored.datasets[0].episodes[0].files.front.exists, null);
  assert.equal(restored.datasets[0].episodes[0].sourceKind, 'manifest');
});

test('移除只删登记，不允许移除最后数据集或带未执行任务的数据集', () => {
  const w = newWorkspace();
  assert.throws(() => removeDataset(w, w.activeDatasetId), /至少保留/);
  const next = addDataset(w, {
    ...structuredClone(w.datasets[0]),
    id: 'second'
  });
  assert.equal(removeDataset(next, 'second').activeDatasetId, w.activeDatasetId);
  assert.throws(() => removeDataset({
    ...next,
    tasks: [{
        dataset: {
          id: 'second'
        },
        status: 'queued'
    }]
  }, 'second'), /未完成/);
});

test('存档拒绝重复数据集、无效活动引用及损坏轨迹', () => {
  const w = newWorkspace();
  assert.throws(() => validateWorkspace({
    ...w,
    datasets: [w.datasets[0], w.datasets[0]]
  }));
  assert.throws(() => validateWorkspace({
    ...w,
    activeDatasetId: 'missing'
  }));
  w.datasets[0].episodes[0].description = null;
  assert.throws(() => validateWorkspace(w), /字段类型/);
  w.datasets[0].episodes[0].description = '';
  w.datasets[0].episodes[0].sourceKind = 'unknown';
  assert.throws(() => validateWorkspace(w));
});

test('恢复后重新检查必须重新获取文件证据，不能沿用旧目录存在性', async() => {
  const {parseManifest, toManifest, refreshFileEvidence} = await import('../src/domain/import.js');
  const {checkEpisode, qualityStatus} = await import('../src/domain/quality.js');
  const raw = toManifest(newWorkspace().datasets[0]);
  raw.episodes = raw.episodes.slice(0, 1);
  const files = new Map(Object.values(raw.episodes[0].files).map(f => [f.path, {
      size: 100,
      lastModified: 1
  }]));
  let e = parseManifest(raw, files).episodes[0];
  e.report = checkEpisode(e, at);
  assert.equal(qualityStatus(e), 'pass');
  e = refreshFileEvidence(e, new Map());
  assert.equal(e.files.front.exists, null);
  assert.equal(qualityStatus(e), 'stale');
  e.report = checkEpisode(e, at);
  assert.equal(qualityStatus(e), 'unverified');
  e = refreshFileEvidence(e, files);
  e.report = checkEpisode(e, at);
  assert.equal(qualityStatus(e), 'pass');
});
