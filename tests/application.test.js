import test from 'node:test';
import assert from 'node:assert/strict';
import { createContext } from '../src/application/context.js';
import { clearDatasetScope, createUiState } from '../src/application/ui-state.js';
import { WorkspaceRepository } from '../src/services/workspace-repository.js';
import { createTask } from '../src/domain/tasks.js';
import { runTask } from '../src/application/task-runner.js';
import { importFiles } from '../src/application/controllers/datasets.js';
import { toManifest } from '../src/domain/import.js';

function setup() {
  const values = new Map();
  const storage = {
    getItem: k => values.get(k) || null,
    setItem: (k, v) => values.set(k, v)
  };
  const repository = new WorkspaceRepository(storage);
  const ctx = createContext(null, repository, true);
  ctx.render = () => {};
  const task = createTask({
    id: 'T-app',
    name: '执行验收',
    slug: 'app-check',
    dataset: ctx.state.dataset,
    ids: ['EP-101', 'EP-103'],
    createdAt: ctx.now()
  });
  ctx.commitWorkspace({
    ...ctx.data,
    tasks: [task]
  });
  return {
    ctx,
    repository
  };
}

test('应用任务执行一次提交完成状态与输出；保留／排除与快照一致', async() => {
  const {ctx, repository} = setup();
  const save = repository.save.bind(repository);
  let completed = 0;
  repository.save = (next, ...args) => {
    const t = next.tasks[0];
    if (t.output) {
      assert.equal(t.status, 'completed');
    }
    if (t.status === 'completed') {
      completed++;
    }
    return save(next, ...args);
  };
  await runTask(ctx, 'T-app');
  const t = ctx.getTask('T-app');
  assert.equal(t.status, 'completed');
  assert.equal(completed, 1);
  assert.equal(ctx.busyTask, null);
  assert.deepEqual(t.output.episodes.map(e => e.episode_id), ['EP-101']);
  assert.deepEqual(t.output.excluded.map(e => e.id), ['EP-103']);
});

test('执行期间保存失败不会显示完成或发布半成品', async() => {
  const {ctx, repository} = setup();
  const save = repository.save.bind(repository);
  let calls = 0;
  repository.save = (...args) => {
    if (++calls === 2) {
      throw new Error('模拟配额写入失败');
    }
    return save(...args);
  };
  await runTask(ctx, 'T-app');
  assert.equal(ctx.getTask('T-app').status, 'failed');
  assert.equal(ctx.getTask('T-app').output, null);
  assert.match(ctx.getTask('T-app').error, /配额/);
  assert.equal(ctx.busyTask, null);
});

test('只读或存储错误下拒绝业务写入，不修改内存工作区', () => {
  const {ctx} = setup();
  const previous = ctx.data;
  ctx.storageError = '只读冲突';
  assert.throws(() => ctx.updateEpisode('EP-101', e => ({
    ...e,
    description: '不得写入'
  })), /只读/);
  assert.equal(ctx.data, previous);
});

test('切换范围清空选择与旧轨迹位置，防止同 ID 的跨数据集操作', () => {
  const ui = createUiState();
  ui.selected.add('EP-101');
  ui.filters.robot = 'UR5e';
  ui.episodeId = 'EP-101';
  ui.time = 33;
  clearDatasetScope(ui);
  assert.equal(ui.selected.size, 0);
  assert.equal(ui.filters.robot, '');
  assert.equal(ui.episodeId, '');
  assert.equal(ui.time, 0);
});

test('旧规则任务不能被当前引擎悄悄重新解释', async() => {
  const {ctx} = setup();
  ctx.updateTask('T-app', t => ({
    ...t,
    config: {
      ...t.config,
      ruleVersion: 'unsupported'
    }
  }));
  await runTask(ctx, 'T-app');
  assert.equal(ctx.getTask('T-app').status, 'failed');
  assert.match(ctx.getTask('T-app').error, /规则版本/);
  assert.equal(ctx.getTask('T-app').output, null);
});

test('重复导入请求不能提前释放首个请求的占用状态，读取失败不改工作区', async () => {
  const { ctx } = setup();
  const before = structuredClone(ctx.data);
  const errors = [];
  ctx.showError = error => errors.push(error.message);
  let rejectRead;
  const pending = new Promise((_, reject) => { rejectRead = reject; });
  const event = { target: { files: [{ size: 10, text: () => pending }], value: 'first' } };
  const first = importFiles(ctx, event, false);
  assert.equal(ctx.ui.importing, true);
  let secondReads = 0;
  await importFiles(ctx, { target: { files: [{ size: 10, text: async () => { secondReads++; return JSON.stringify(toManifest(ctx.state.dataset)); } }], value: 'second' } }, false);
  assert.equal(ctx.ui.importing, true);
  assert.equal(secondReads, 0);
  rejectRead(new Error('读取失败'));
  await first;
  assert.equal(ctx.ui.importing, false);
  assert.deepEqual(ctx.data, before);
  assert.match(errors[0], /正在读取/);
  assert.equal(event.target.value, '');
});
