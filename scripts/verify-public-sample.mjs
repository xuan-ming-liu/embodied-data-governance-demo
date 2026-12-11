/** Explicit opt-in acceptance: real downloads are never committed or required by offline CI. */
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseManifest } from '../src/domain/import.js';
import { runChecks, qualityStatus } from '../src/domain/quality.js';
import { createTask, buildOutput } from '../src/domain/tasks.js';

if (!process.argv[2]) throw new Error('Usage: node scripts/verify-public-sample.mjs <import-ready directory>');
const root = resolve(process.argv[2]);
const raw = JSON.parse(await readFile(resolve(root, 'manifest.json'), 'utf8'));
const inventory = new Map();
for (const episode of raw.episodes) {
  for (const file of Object.values(episode.files)) {
    const metadata = await stat(resolve(root, file.path));
    inventory.set(file.path, {size: metadata.size, lastModified: metadata.mtimeMs});
  }
}
const ids = ['UR5-000000', 'UR5-000001', 'UR5-000002'];
const expectedCounts = [71, 76, 81];
const dataset = parseManifest(raw, inventory);
assert.deepEqual(dataset.episodes.map(e => e.id), ids);
for (const [index, e] of dataset.episodes.entries()) {
  const states = JSON.parse(await readFile(resolve(root, e.files.state.path)));
  const actions = JSON.parse(await readFile(resolve(root, e.files.action.path)));
  assert.equal(states.length, expectedCounts[index]);
  assert.equal(actions.length, expectedCounts[index]);
  assert.deepEqual(e.timestamps.state, states.map(s => s.t));
  assert.deepEqual(e.timestamps.action, actions.map(a => a.t));
  assert.deepEqual(e.joints, states.map(s => ({t: s.t, j1: s.values[0], j2: s.values[1]})));
  assert.equal(e.capturedAt, '');
  assert.equal(e.signal.unit, '源单位未声明');
  assert.ok(states.every(s => s.values.length === 8));
  assert.ok(actions.every(a => a.values.length === 7));
}
const at = new Date().toISOString();
dataset.episodes = runChecks(dataset.episodes, ids, at);
assert.deepEqual(dataset.episodes.map(qualityStatus), ['pass', 'pass', 'pass']);
const taskFor = d => createTask({id:'T-public-acceptance',name:'公开样本验收',slug:'public',dataset:d,ids,createdAt:at});
const output = buildOutput(taskFor(dataset));
assert.deepEqual(output.episodes.map(e => e.episode_id), ids);
assert.equal(output.excluded.length, 0);
assert.ok(Math.abs(output.duration - 45.6) < 1e-9);
assert.ok(output.episodes.every(e => e.captured_at === null));

// Artificial defects only in copies. They are not defects attributed to the source dataset.
const damagedRaw = structuredClone(raw);
const damagedInventory = new Map(inventory);
damagedInventory.delete(raw.episodes[0].files.wrist.path);
damagedRaw.episodes[1].description = '';
damagedRaw.episodes[1].timestamps.state[2] = 0.1;
const damaged = parseManifest(damagedRaw, damagedInventory);
damaged.episodes = runChecks(damaged.episodes, ids, at);
assert.deepEqual(damaged.episodes.map(qualityStatus), ['fail', 'fail', 'pass']);
assert.ok(damaged.episodes[0].report.items.some(i => i.rule === 'Q01' && i.status === 'fail' && i.position.endsWith('/wrist.mp4')));
assert.ok(damaged.episodes[1].report.items.some(i => i.rule === 'Q02' && i.position === 'description' && i.status === 'fail'));
assert.ok(damaged.episodes[1].report.items.some(i => i.rule === 'Q03' && i.time === 0.1 && i.status === 'fail'));
const cleaned = buildOutput(taskFor(damaged));
assert.deepEqual(cleaned.episodes.map(e => e.episode_id), ['UR5-000002']);
assert.deepEqual(cleaned.excluded.map(e => e.id), ['UR5-000000', 'UR5-000001']);
assert.equal(cleaned.duration, 16.2);
assert.equal(JSON.parse(await readFile(resolve(root, 'manifest.json'), 'utf8')).episodes[1].description, raw.episodes[1].description);
console.log('Public sample: 3 episodes, 228 samples, 45.6 s; 3 retained. Artificial defects: Q01/Q02/Q03 detected; 1 retained, 2 excluded.');
