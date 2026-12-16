import test from 'node:test';
import assert from 'node:assert/strict';
import { newWorkspace } from '../src/domain/workspace.js';
import { createUiState } from '../src/application/ui-state.js';
import { taskCreationDialog } from '../src/ui/task-creation.js';
import { taskResultView } from '../src/ui/task-result.js';
import { taskCenterView } from '../src/ui/version-center.js';
import { versionDownloadView } from '../src/ui/version-download.js';
import { versionPackageIssue } from '../src/domain/versions.js';
import { buildVersionPackage } from '../src/services/version-files.js';

test('创建前展示完整选择、隐藏范围与排除原因，展示不修改输入且转义外部字段', () => {
  const workspace = newWorkspace(), dataset = workspace.datasets[0], ui = createUiState();
  dataset.name = '<img src=x onerror=alert(1)>';
  ui.filters.robot = 'UR5e';
  ui.selected = new Set(['EP-101', 'EP-103', 'EP-106', 'EP-201']);
  const state = { ...workspace, dataset }, before = structuredClone(state);
  const dialog = taskCreationDialog(state, ui);
  assert.match(dialog.content, /输入快照<\/small><strong>4 条/);
  assert.match(dialog.content, /预计保留<\/small><strong>1 条/);
  assert.match(dialog.content, /预计排除<\/small><strong>3 条/);
  assert.match(dialog.content, /其中 1 条不在目录当前筛选结果中/);
  for (const id of ['EP-101', 'EP-103', 'EP-106', 'EP-201']) assert.match(dialog.content, new RegExp(`<td>${id}`));
  assert.match(dialog.content, /Q01/); assert.match(dialog.content, /Q02/);
  assert.match(dialog.content, /尚未检查/);
  assert.doesNotMatch(dialog.content, /<img/); assert.match(dialog.content, /&lt;img/);
  assert.deepEqual(state, before);
  ui.selected = new Set(['EP-103']);
  assert.match(taskCreationDialog(state, ui).footer, /disabled/);
  assert.deepEqual([...ui.selected], ['EP-103']);
});

test('整理下载仅展示已提交的完成结果，不根据当前数据重算，也不提供失效的数据集入口', () => {
  const state = newWorkspace();
  const task = { id:'T-guide', dataset:{ id:state.activeDatasetId }, input:[{ id:'A' }, { id:'B' }], status:'completed',
    output:{ version:'<unsafe>', episodes:[{ episode_id:'A' }], excluded:[{ id:'B' }], duration:12 } };
  const before = structuredClone(task);
  const html = taskResultView(task, state);
  assert.match(html, /输入 2 条 → 保留 1 条 \/ 排除 1 条/);
  assert.match(html, /0 分 12 秒/);
  assert.match(html, /&lt;unsafe&gt;/); assert.doesNotMatch(html, /<unsafe>/);
  assert.equal((html.match(/data-action="download-output"/g) || []).length, 1);
  assert.match(html, /未自动保存数据集版本/);
  assert.equal(taskResultView({ ...task, status:'running', output:null }, state), '');
  assert.doesNotMatch(taskResultView(task, { datasets:[] }), /data-action="dataset-versions"/);
  assert.deepEqual(task, before);
});

test('版本页的当前数据入口按所选数据集定位，两种下载不混淆范围', () => {
  const state = newWorkspace(), ui = createUiState();
  const other = { ...structuredClone(state.datasets[0]), id:'other-dataset', name:'另一个数据集', episodes:state.datasets[0].episodes.slice(0, 1) };
  state.datasets.push(other); ui.versionDatasetId = other.id;
  const before = structuredClone(state);
  const html = taskCenterView(state, ui, '');
  assert.match(html, /当前数据 · 1 条/);
  assert.match(html, /data-action="switch-dataset" data-id="other-dataset"/);
  assert.equal(state.activeDatasetId, 'robot-grasp-sample');
  assert.deepEqual(state, before);
  const download = versionDownloadView({ id:'V-test', dataset:other, fingerprints:[] });
  assert.match(download, /不含视频、状态或动作文件/);
  assert.match(download, /包含已标记排除的记录与文件/);
  assert.match(download, /已记录 0 \/ 4 个文件指纹/);
  assert.match(download, /上限 128 MB/);
});

test('下载预检按路径核对指纹，缺路径时阻止ZIP，预检通过仍需真实文件核验', async () => {
  const dataset = newWorkspace().datasets[0];
  dataset.episodes = dataset.episodes.slice(0, 1);
  const paths = ['EP-101/front.mp4', 'EP-101/wrist.mp4', 'EP-101/state.parquet', 'EP-101/action.parquet'];
  const version = { id:'V-test', dataset, fingerprints:paths.map(path => ({ path, size:1, sha256:'a'.repeat(64) })) };
  assert.equal(versionPackageIssue(version), '');
  await assert.rejects(buildVersionPackage(version, new Map()), /需要关联此版本的原目录/);
  const wrongPath = structuredClone(version); wrongPath.fingerprints[3].path = 'unrelated.json';
  assert.match(versionPackageIssue(wrongPath), /缺少文件指纹/);
  await assert.rejects(buildVersionPackage(wrongPath, new Map()), /缺少文件指纹/);
  const absentPath = structuredClone(version); absentPath.dataset.episodes[0].files.action.path = '';
  assert.match(versionPackageIssue(absentPath), /未填写的文件路径/);
  const html = versionDownloadView(absentPath);
  assert.match(html, /data-action="download-version-package"[^>]*disabled/);
  assert.doesNotMatch(html, /data-action="download-version-manifest"[^>]*disabled/);
});
