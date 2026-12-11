import test from 'node:test';
import assert from 'node:assert/strict';
import { parseManifest, reattachDataset, toManifest } from '../src/domain/import.js';
import { filterEpisodes } from '../src/domain/episodes.js';
import { createTask, buildOutput } from '../src/domain/tasks.js';
import { chartMarkup } from '../src/ui/player.js';
import { episodeView } from '../src/ui/episode.js';
import { checkEpisode, qualityStatus } from '../src/domain/quality.js';
import { readImport } from '../src/services/files.js';

const at = '2026-12-11T12:00:00.000Z';

test('真实来源未提供采集日期时保留未知，日期筛选不误选，产出不伪造时间', () => {
  const raw = manifest();
  raw.episodes[0].capturedAt = null;
  const inventory = new Map(Object.values(raw.episodes[0].files).map(f => [f.path, {size: 10}]));
  const dataset = parseManifest(raw, inventory);
  const e = dataset.episodes[0];
  assert.equal(e.capturedAt, '');
  assert.equal(filterEpisodes([e], {}).length, 1);
  assert.equal(filterEpisodes([e], {to: '2026-12-31'}).length, 0);
  assert.equal(filterEpisodes([e], {from: '2026-01-01'}).length, 0);
  e.report = checkEpisode(e, at);
  const task = createTask({id:'T-public', name:'公开样本', slug:'public', dataset, ids:[e.id], createdAt:at});
  assert.equal(buildOutput(task).episodes[0].captured_at, null);
  assert.equal(parseManifest(toManifest(dataset)).episodes[0].capturedAt, '');
});

test('源状态曲线保留名称和未知单位，重关联变更单位使旧报告失效', () => {
  const raw = manifest();
  raw.episodes[0].signal = {title:'状态采样', channels:['state[0]', 'state[1]'], unit:'源单位未声明'};
  const dataset = parseManifest(raw);
  const e = dataset.episodes[0];
  assert.deepEqual(e.signal, raw.episodes[0].signal);
  assert.deepEqual(parseManifest(toManifest(dataset)).episodes[0].signal, e.signal);
  e.report = checkEpisode(e, at);
  raw.episodes[0].signal.unit = 'm';
  assert.equal(qualityStatus(reattachDataset(dataset, parseManifest(raw)).episodes[0]), 'stale');
  for (const signal of [{channels:['one'],title:'状态',unit:'m'}, {channels:[1,2],title:'状态',unit:'m'}, {channels:['a','b'],title:'x'.repeat(81),unit:'m'}]) {
    raw.episodes[0].signal = signal;
    assert.throws(() => parseManifest(raw), /signal|字段|字符串/);
  }
});

test('状态曲线按源标签显示并转义，不把未知单位显示为角度', () => {
  const raw = manifest();
  raw.episodes[0].capturedAt = null;
  raw.episodes[0].signal = {title:'状态采样',channels:['state[0]', '<img onerror=x>'],unit:'源单位未声明'};
  const dataset = parseManifest(raw);
  const chart = chartMarkup(dataset.episodes[0], 0);
  const detail = episodeView({dataset}, {episodeId:'E-1',time:0});
  assert.ok(chart.includes('源单位未声明'));
  assert.ok(chart.includes('&lt;img onerror=x&gt;'));
  assert.ok(!chart.includes('角度 °'));
  assert.ok(detail.includes('来源未提供'));
  assert.ok(!detail.includes('<img onerror=x>'));
  assert.ok(chartMarkup(parseManifest(manifest()).episodes[0], 0).includes('°'));
});
function manifest() {
  return {
    schemaVersion: 1, id: 'contract-fixture', name: '导入契约测试',
    episodes: [{
      id: 'E-1', duration: 2, capturedAt: at,
      taskType: '抓取', robot: 'UR5e', scene: '测试台', description: '来源说明', tags: ['来源标签'],
      files: Object.fromEntries(['front', 'wrist', 'state', 'action'].map(key => [key, { path: `E-1/${key}.bin` }])),
      timestamps: { state: [0, 1, 2], action: [0, 1, 2] },
      cameras: { front: { fps: 10, frames: 20 }, wrist: { fps: 10, frames: 20 } },
      joints: [{ t: 0, j1: 0, j2: 1 }],
    }],
  };
}

test('导入拒绝超长和错误类型，不能静默截断 ID、说明或标签', () => {
  const invalid = [
    raw => { raw.id = 'd'.repeat(101); },
    raw => { raw.episodes[0].id = 'e'.repeat(101); },
    raw => { raw.episodes[0].description = '字'.repeat(2001); },
    raw => { raw.episodes[0].robot = 42; },
    raw => { raw.episodes[0].tags = ['t'.repeat(41)]; },
    raw => { raw.episodes[0].tags = ['正常', 42]; },
    raw => { raw.episodes[0].tags = Array.from({ length: 21 }, (_, n) => `标签${n}`); },
  ];
  for (const mutate of invalid) {
    const raw = manifest();
    mutate(raw);
    const before = structuredClone(raw);
    assert.throws(() => parseManifest(raw), /字段|最多|字符串|标签/);
    assert.deepEqual(raw, before);
  }
  const raw = manifest();
  raw.episodes[0].tags = [' 抓取 ', '', '抓取'];
  assert.deepEqual(parseManifest(raw).episodes[0].tags, ['抓取']);
});

test('采集时间必须是存在的日期并携带时区，避免自动滚日和本机时区歧义', () => {
  for (const value of ['2026-02-30T12:00:00Z', '2025-02-29T12:00:00Z', '2026-12-11T12:00:00', '2026-12-11T24:00:00Z']) {
    const raw = manifest();
    raw.episodes[0].capturedAt = value;
    assert.throws(() => parseManifest(raw), /capturedAt/);
  }
  const raw = manifest();
  raw.episodes[0].capturedAt = '2024-02-29T08:30:00+08:00';
  assert.equal(parseManifest(raw).episodes[0].capturedAt, '2024-02-29T00:30:00.000Z');
});

test('重新关联刷新来源采样并使报告失效，同时保留人工说明、标签、排除与审计', () => {
  const raw = manifest();
  const inventory = new Map(Object.values(raw.episodes[0].files).map(file => [file.path, { size: 10, lastModified: 1 }]));
  const current = parseManifest(raw, inventory);
  const episode = current.episodes[0];
  episode.description = '人工核实说明';
  episode.tags = ['人工标签'];
  episode.excludedReason = '本次不用';
  episode.audit = [{ reason: '已核实', before: {}, after: {} }];
  episode.report = checkEpisode(episode, at);
  const original = structuredClone(current);
  raw.episodes[0].timestamps.state = [0, 1, 0.5];
  raw.episodes[0].joints = [{ t: 0, j1: 20, j2: 10 }];
  const updated = reattachDataset(current, parseManifest(raw, inventory));
  const next = updated.episodes[0];
  assert.deepEqual(current, original);
  assert.deepEqual(next.timestamps.state, [0, 1, 0.5]);
  assert.equal(next.joints[0].j1, 20);
  assert.equal(next.revision, episode.revision + 1);
  assert.equal(qualityStatus(next), 'stale');
  for (const key of ['description', 'tags', 'excludedReason', 'audit']) assert.deepEqual(next[key], episode[key]);
  assert.equal(reattachDataset(updated, parseManifest(raw, inventory)).episodes[0].revision, next.revision);
  assert.equal(qualityStatus({ ...next, report: checkEpisode(next, at) }), 'fail');
});

test('目录导入拒绝重复路径或多个根目录，不能将不同文件拼成同一份证据', async () => {
  const file = (path, data = '') => ({ webkitRelativePath: path, size: data.length || 1, text: async () => data });
  const valid = file('root/manifest.json', JSON.stringify(manifest()));
  await assert.rejects(readImport([valid, file('root/E-1/front.bin'), file('root/E-1/front.bin')], true), /重复/);
  await assert.rejects(readImport([valid, file('other/E-1/front.bin')], true), /根目录/);
  await assert.rejects(readImport([valid, valid], false), /一个/);
});
