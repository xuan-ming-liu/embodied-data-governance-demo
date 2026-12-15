import test from 'node:test';
import assert from 'node:assert/strict';
import { IMAGE_PRESETS, saveImageConfig, deleteImageConfig, filterImageConfigs, dockerfileDraft, normalizeImageConfig, exportImageConfig } from '../src/domain/images.js';
import { newWorkspace, migrateWorkspace, restoreWorkspaceMetadata, validateWorkspace } from '../src/domain/workspace.js';
import { saveDatasetVersion } from '../src/domain/versions.js';
import { createTask } from '../src/domain/tasks.js';
import { createContext } from '../src/application/context.js';
import { WorkspaceRepository, WORKSPACE_KEY } from '../src/services/workspace-repository.js';
import { submitImageConfig, imageActions } from '../src/application/controllers/images.js';
import { imagesView } from '../src/ui/images.js';
import { imageDialog } from '../src/ui/image-dialogs.js';
import { createUiState } from '../src/application/ui-state.js';

const at = '2026-12-15T01:00:00Z';
const fields = () => ({ name: '抓取数据环境', reference: 'team/grasp:v1', baseImage: 'registry.example.com/base/python:demo',
  stage: '数据处理', architecture: 'linux/amd64', packages: 'numpy==1.26.4\npillow', description: '人工测试配置，未验证依赖。' });
const save = (workspace, input = fields(), options = {}) => saveImageConfig(workspace, input, { id: 'IMG-test', at, ...options });
function memory() {
  const values = new Map();
  return { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) };
}

test('镜像配置增改删为不可变操作；保留来源、创建时间及其他业务数据', () => {
  const before = newWorkspace(), templates = structuredClone(IMAGE_PRESETS);
  const created = save(before, fields(), { presetId: 'data' });
  assert.equal(before.imageConfigs.length, 0);
  assert.equal(created.imageConfigs[0].revision, 1);
  const edited = save(created, { ...fields(), name: '修改后', packages: '' }, { editing: true, at: '2026-12-15T02:00:00Z' });
  assert.equal(edited.imageConfigs[0].revision, 2);
  assert.equal(edited.imageConfigs[0].createdAt, at);
  assert.equal(edited.imageConfigs[0].presetId, 'data');
  assert.equal(created.imageConfigs[0].name, '抓取数据环境');
  const deleted = deleteImageConfig(edited, 'IMG-test');
  assert.deepEqual(deleted.imageConfigs, []);
  for (const key of ['datasets', 'versions', 'tasks', 'profile']) assert.deepEqual(deleted[key], before[key]);
  assert.deepEqual(IMAGE_PRESETS, templates);
  assert.throws(() => deleteImageConfig(deleted, 'IMG-test'), /不存在/);
  assert.throws(() => save(deleted, fields(), { editing: true }), /不存在/);
});

test('边界校验拒绝重复引用、超量、坏记录和不安全的构建参数', () => {
  const w = save(newWorkspace());
  assert.throws(() => save(w, fields(), { id: 'IMG-other' }), /已有配置/);
  assert.throws(() => save(w), /ID 已存在/);
  for (const [field, value] of [
    ['reference', 'team/no-tag'], ['baseImage', 'https://user:password@example.com/base:v1'],
    ['baseImage', 'base:v1\nRUN echo injected'], ['packages', 'numpy; curl bad'],
    ['packages', '--index-url https://example.com'], ['packages', 'numpy\nNumPy==2'],
    ['packages', 'my_package\nmy-package'], ['packages', 'https://example.com/pkg.whl'],
    ['architecture', 'auto'], ['stage', 'unknown'], ['name', ' '], ['description', null],
    ['reference', 'team/grasp@sha256:' + 'a'.repeat(64)], ['baseImage', 'team/grasp:v1'],
  ]) assert.throws(() => normalizeImageConfig({ ...fields(), [field]: value }), undefined, field + ': ' + value);
  assert.equal(normalizeImageConfig({ ...fields(), baseImage: 'localhost:5000/team/base:v1' }).baseImage, 'localhost:5000/team/base:v1');
  assert.equal(normalizeImageConfig({ ...fields(), baseImage: 'team/base@sha256:' + 'a'.repeat(64) }).baseImage.length, 81);
  let full = newWorkspace();
  for (let i = 0; i < 100; i++) full = save(full, { ...fields(), reference: `team/grasp:v${i}` }, { id: `IMG-${i}` });
  assert.throws(() => save(full, { ...fields(), reference: 'team/grasp:v101' }), /最多保存100项/);
  const bad = structuredClone(w); bad.imageConfigs[0].revision = 0;
  assert.throws(() => validateWorkspace(bad), /结构无效/);
});

test('检索组合用途与来源；Dockerfile导出为明确未执行的安全文本草稿', () => {
  let w = save(newWorkspace(), fields(), { presetId: 'data' });
  w = save(w, { ...fields(), name: '仿真环境', stage: '仿真调试', reference: 'team/sim:v1' }, { id: 'IMG-sim' });
  assert.deepEqual(filterImageConfigs(w.imageConfigs, { query: 'TEAM/GRASP', stage: '数据处理', source: 'preset' }).map(r => r.id), ['IMG-test']);
  assert.deepEqual(filterImageConfigs(w.imageConfigs, { source: 'custom' }).map(r => r.id), ['IMG-sim']);
  assert.equal(filterImageConfigs(w.imageConfigs, { query: '不存在' }).length, 0);
  const draft = dockerfileDraft(w.imageConfigs[0]);
  assert.match(draft, /^FROM registry\.example\.com\/base\/python:demo$/m);
  assert.deepEqual(JSON.parse(draft.split('\n').find(x => x.startsWith('RUN ')).slice(4)), ['python', '-m', 'pip', 'install', '--no-cache-dir', 'numpy==1.26.4', 'pillow']);
  assert.doesNotMatch(dockerfileDraft({ ...fields(), packages: '' }), /^RUN /m);
  const exported = exportImageConfig(w.imageConfigs[0]);
  assert.equal(exported.kind, 'image-configuration');
  assert.equal(exported.executionStatus, 'not-executed');
  assert.equal(exported.configuration.reference, 'team/grasp:v1');
  exported.configuration.name = '外部修改';
  assert.equal(w.imageConfigs[0].name, '抓取数据环境');
});

test('v4升级保留数据、任务、版本与资料；配置随备份恢复；损坏或保存失败不覆盖旧存档', () => {
  let old = saveDatasetVersion(newWorkspace(), { id: 'V-existing', datasetId: newWorkspace().activeDatasetId, at });
  old.profile.displayName = '已有用户';
  old.tasks = [createTask({ id: 'old-task', name: '已有任务', slug: 'old-task', dataset: old.datasets[0], ids: ['EP-101'], createdAt: at })];
  old.schemaVersion = 4; delete old.imageConfigs;
  const storage = memory(); storage.setItem(WORKSPACE_KEY, JSON.stringify(old));
  const repo = new WorkspaceRepository(storage), migrated = repo.open(at);
  assert.equal(migrated.schemaVersion, 5);
  assert.deepEqual(migrated.imageConfigs, []);
  for (const key of ['datasets', 'tasks', 'versions', 'profile']) assert.deepEqual(migrated[key], old[key]);
  const saved = repo.save(save(migrated), migrated.revision, at);
  assert.deepEqual(repo.open(at), saved);
  assert.deepEqual(restoreWorkspaceMetadata(saved, newWorkspace()).imageConfigs, saved.imageConfigs);
  const restoredOld = restoreWorkspaceMetadata(old, saved);
  assert.deepEqual(restoredOld.imageConfigs, []);
  const bad = structuredClone(saved); bad.imageConfigs[0].packages = '--unsafe';
  assert.throws(() => migrateWorkspace(bad), /依赖/);
  const failing = memory(); failing.setItem(WORKSPACE_KEY, JSON.stringify(old));
  failing.setItem = () => { throw new Error('quota'); };
  assert.throws(() => new WorkspaceRepository(failing).open(at), /quota/);
  assert.equal(JSON.parse(failing.getItem(WORKSPACE_KEY)).schemaVersion, 4);
});

test('应用保存失败保留表单及原状态；只读入口拒绝新建编辑和删除', () => {
  const storage = memory(), repo = new WorkspaceRepository(storage), ctx = createContext(null, repo, true);
  ctx.now = () => at;
  ctx.ui.modal = { kind: 'image-create', id: 'data' };
  ctx.ui.dirty = true; ctx.ui.draft = fields();
  const old = ctx.data, raw = repo.raw(), setter = storage.setItem;
  storage.setItem = () => { throw new Error('quota'); };
  assert.throws(() => submitImageConfig(ctx, fields()), /quota/);
  assert.equal(ctx.data, old); assert.equal(repo.raw(), raw);
  assert.equal(ctx.ui.dirty, true); assert.deepEqual(ctx.ui.draft, fields());
  storage.setItem = setter;
  submitImageConfig(ctx, fields());
  assert.equal(ctx.data.imageConfigs.length, 1); assert.equal(ctx.ui.modal, null);
  assert.equal(ctx.ui.dirty, false);
  const saved = ctx.data;
  ctx.writable = false;
  const actions = imageActions(ctx), id = saved.imageConfigs[0].id;
  for (const action of ['image-create', 'image-edit', 'image-delete']) assert.throws(() => actions[action](id), /只读/);
  ctx.ui.modal = { kind: 'image-delete', id };
  assert.throws(() => actions['image-confirm-delete'](), /只读/);
  assert.equal(ctx.data, saved);
});

test('列表与弹窗转义用户内容，预置配置不伪装为可拉取镜像', () => {
  const w = save(newWorkspace(), { ...fields(), name: '<img src=x onerror=alert(1)>', description: '<script>bad()</script>' });
  const html = imagesView(w, createUiState()) + imageDialog(w, { kind: 'image-detail', id: 'IMG-test' }).content + imageDialog(w, { kind: 'image-edit', id: 'IMG-test' }).content;
  assert.doesNotMatch(html, /<img src=x|<script>/);
  assert.match(html, /&lt;img/); assert.match(html, /尚无可拉取的镜像/);
  assert.match(html, /未构建、未推送、未验证/);
  assert.match(html, /disabled title="需要接入构建服务"/);
});
