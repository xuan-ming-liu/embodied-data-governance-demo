import test from 'node:test';
import assert from 'node:assert/strict';
import { parseManifest, reattachDataset } from '../src/domain/import.js';
import { checkEpisode, qualityStatus } from '../src/domain/quality.js';
import { readImport } from '../src/services/files.js';

const at = '2026-12-11T12:00:00.000Z';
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
