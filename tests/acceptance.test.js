import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { parseManifest } from '../src/domain/import.js';
import { runChecks, qualityStatus } from '../src/domain/quality.js';
import { editMetadata } from '../src/domain/episodes.js';
import { createTask, buildOutput } from '../src/domain/tasks.js';
const root = new URL('./fixtures/acceptance/', import.meta.url);
const expected = JSON.parse(await readFile(new URL('./fixtures/acceptance.expected.json', import.meta.url)));
const raw = JSON.parse(await readFile(new URL('manifest.json', root)));
const at = '2026-12-11T12:00:00Z';

test('独立验收夹具：实际文件清单、人工缺陷预期和最终产出一致', async() => {
  const inventory = new Map();
  for (const e of raw.episodes) {
    for (const f of Object.values(e.files)) {
      try {
        const s = await stat(new URL(f.path, root));
        inventory.set(f.path, {
          size: s.size,
          lastModified: 0
        });
      } catch (error) {
        if (error.code !== 'ENOENT') {
          throw error;
        }
      }
    }
  }
  const dataset = parseManifest(raw, inventory);
  dataset.episodes = runChecks(dataset.episodes, expected.inputIds, at);
  assert.deepEqual(dataset.episodes.filter(e => qualityStatus(e) === 'pass').map(e => e.id), expected.initialPassedIds);
  assert.ok(dataset.episodes[1].report.items.some(i => i.rule === 'Q02' && i.position === 'description' && i.status === 'fail'));
  assert.ok(dataset.episodes[2].report.items.some(i => i.rule === 'Q01' && i.position === 'G-003/wrist.webm' && i.status === 'fail'));
  assert.ok(dataset.episodes[3].report.items.some(i => i.rule === 'Q03' && i.position === 'state[2]' && i.time === 0.5));
  dataset.episodes[1] = editMetadata(dataset.episodes[1], {
    description: '人工核对测试夹具任务',
    tags: ['测试夹具'],
    reason: '验收说明，不是真实采集记录'
  }, at);
  assert.equal(qualityStatus(dataset.episodes[1]), 'stale');
  dataset.episodes = runChecks(dataset.episodes, expected.inputIds, at);
  const task = createTask({
    id: 'T-golden',
    name: '独立验收',
    slug: 'golden',
    dataset,
    ids: expected.inputIds,
    createdAt: at
  });
  const out = buildOutput(task);
  assert.deepEqual(out.episodes.map(e => e.episode_id), expected.afterDescriptionEdit.keptIds);
  assert.deepEqual(out.excluded.map(e => e.id), expected.afterDescriptionEdit.excludedIds);
  assert.equal(out.duration, expected.afterDescriptionEdit.durationSeconds);
});
