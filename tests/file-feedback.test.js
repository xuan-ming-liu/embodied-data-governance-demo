import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { summarizeFiles, attachmentResult } from '../src/domain/file-summary.js';
import { parseManifest, reattachDataset } from '../src/domain/import.js';
import { cameraAvailability, mediaErrorText } from '../src/ui/media-feedback.js';
import { fileSummaryView } from '../src/ui/file-feedback.js';
import { createContext } from '../src/application/context.js';
import { WorkspaceRepository } from '../src/services/workspace-repository.js';
import { importFiles } from '../src/application/controllers/datasets.js';
import { readImport } from '../src/services/files.js';
const fixture = JSON.parse(await readFile(new URL('./fixtures/acceptance/manifest.json', import.meta.url)));

test('无法读取清单与JSON语法错误分别提示，不将文件访问失败误报为格式错误', async () => {
  await assert.rejects(readImport([{ size:1, text:async () => { throw new Error('file disappeared'); } }], false), /无法读取所选清单/);
  await assert.rejects(readImport([new File(['{bad'], 'manifest.json')], false), /不是有效的 JSON/);
});

test('导入摘要区分存在、缺失、空文件、未核验及空路径，并按共享路径去重', () => {
  const raw = structuredClone(fixture); raw.episodes = raw.episodes.slice(0, 2);
  raw.episodes[1].files.front.path = raw.episodes[0].files.front.path;
  raw.episodes[1].files.action.path = '';
  const inventory = new Map([
    ['G-001/front.webm',{ size:10 }], ['G-001/wrist.webm',{ size:0 }],
    ['G-001/state.json',{ size:1 }], ['G-001/action.json',{ size:1 }], ['G-002/state.json',{ size:1 }]
  ]);
  const dataset = parseManifest(raw, inventory), before = structuredClone(dataset);
  const summary = summarizeFiles(dataset);
  assert.equal(summary.referenced, 6); assert.equal(summary.found, 4);
  assert.equal(summary.missing, 2); assert.equal(summary.unassigned, 1);
  assert.equal(summary.unverified, 0);
  assert.deepEqual(summary.affectedIds, ['G-001','G-002']);
  assert.deepEqual(summary.problems.map(f => f.status), ['empty','missing','unassigned']);
  const unchecked = summarizeFiles(parseManifest(raw));
  assert.equal(unchecked.unverified, 6); assert.equal(unchecked.missing, 0);
  assert.equal(unchecked.unassigned, 1); assert.equal(unchecked.found, 0);
  assert.deepEqual(dataset, before);
  dataset.episodes[0].files.wrist.path = '<img onerror=x>';
  assert.doesNotMatch(fileSummaryView(dataset), /<img/);
  assert.match(fileSummaryView(dataset), /&lt;img/);
});

test('当前未关联与已核验缺失分开，空文件和格式错误有对应说明', () => {
  const episode = parseManifest(fixture).episodes[0];
  episode.files.front.exists = false; // Historical evidence must not pretend we inspected today's directory.
  assert.equal(cameraAvailability(episode, 'front', new Map()).title, '尚未关联视频');
  assert.equal(cameraAvailability(episode, 'front', new Map([['manifest.json',{}]])).title, '文件缺失');
  assert.equal(cameraAvailability(episode, 'front', new Map([['G-001/front.webm',{ size:0 }]])).title, '相机文件为空');
  assert.equal(cameraAvailability(episode, 'front', new Map([['G-001/front.webm',{ size:1 }]])), null);
  episode.files.front.path = '';
  assert.equal(cameraAvailability(episode, 'front', new Map()).title, '未填写文件路径');
  assert.match(mediaErrorText(2), /读取失败/); assert.match(mediaErrorText(3), /解码失败/);
  assert.match(mediaErrorText(4), /格式或编码.*也可能损坏/);
});

test('重新关联结果与修订变化一致，不改人工字段；路径不匹配能定位具体轨迹与字段', () => {
  const raw = structuredClone(fixture); raw.episodes = raw.episodes.slice(0, 1);
  const inventory = new Map(Object.values(raw.episodes[0].files).map(f => [f.path, { size:1, lastModified:1 }]));
  const current = parseManifest(raw, inventory);
  current.episodes[0].description = '人工确认'; current.episodes[0].tags = ['人工标签']; current.episodes[0].excludedReason = '暂不使用';
  assert.equal(attachmentResult(current, reattachDataset(current, parseManifest(raw, inventory))).changed.length, 0);
  raw.episodes[0].timestamps.state[2] = 0.5;
  const after = reattachDataset(current, parseManifest(raw, inventory));
  assert.deepEqual(attachmentResult(current, after).changed, [{ id:'G-001', before:1, after:2 }]);
  for (const key of ['description','tags','excludedReason']) assert.deepEqual(after.episodes[0][key], current.episodes[0][key]);
  raw.episodes[0].files.front.path = 'wrong/front.webm';
  assert.throws(() => reattachDataset(current, parseManifest(raw, inventory)), /G-001.*files.front.path.*不匹配/);
});

test('关联保存失败不发布新File引用、结果提示或内存状态', async () => {
  const raw = structuredClone(fixture); raw.episodes = raw.episodes.slice(0, 1);
  const values = new Map();
  const repository = new WorkspaceRepository({ getItem:k => values.get(k) || null, setItem:(k,v) => values.set(k,v) });
  const ctx = createContext(null, repository, true), dataset = parseManifest(raw);
  ctx.commitWorkspace({ ...ctx.data, datasets:[dataset], activeDatasetId:dataset.id });
  const original = ctx.data, stored = repository.raw(), inventory = new Map();
  ctx.inventories.set(dataset.id, inventory); ctx.ui.importMode = 'attach';
  let error = ''; ctx.showError = e => { error = e.message; };
  repository.save = () => { throw new Error('模拟配额不足'); };
  const file = new File([JSON.stringify(raw)], 'manifest.json');
  Object.defineProperty(file, 'webkitRelativePath', { value:'root/manifest.json' });
  await importFiles(ctx, { target:{ files:[file], value:'x' } }, true);
  assert.match(error, /配额/); assert.equal(ctx.data, original); assert.equal(repository.raw(), stored);
  assert.equal(ctx.inventories.get(dataset.id), inventory); assert.equal(ctx.ui.attachmentResult, null);
  assert.equal(ctx.ui.importing, false);
});
