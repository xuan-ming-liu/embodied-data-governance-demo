import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

// Two targeted fault injections test our assertions, not the number of test cases.
// Each mutation runs in a disposable copy; working source is never modified.
const mutations = [
  {
    name: 'missing revision invalidation',
    file: 'src/domain/quality.js',
    before: 'episode.report.revision !== episode.revision ||',
    after: 'false ||',
  },
  {
    name: 'allow failed records into output',
    file: 'src/domain/tasks.js',
    before: 'if (status === "fail")',
    after: 'if (false)',
  },
];
const directory = await mkdtemp(join(tmpdir(), 'workbench-mutations-'));
try {
  for (const path of ['package.json', 'src', 'tests']) {
    await cp(path, join(directory, path), { recursive: true });
  }
  const run = () => spawnSync(process.execPath, ['--test', 'tests/acceptance.test.js'], {
    cwd: directory,
    encoding: 'utf8',
    timeout: 15_000,
  });
  const baseline = run();
  assert.equal(baseline.status, 0, `Unmodified fixture must pass first:\n${baseline.stdout}\n${baseline.stderr}`);
  for (const mutation of mutations) {
    const file = join(directory, mutation.file);
    const original = await readFile(file, 'utf8');
    assert.equal(original.split(mutation.before).length, 2, 'Mutation target must match exactly once.');
    await writeFile(file, original.replace(mutation.before, mutation.after));
    const result = run();
    await writeFile(file, original);
    assert.equal(result.error, undefined, 'Timeout or launch failure does not count as detection.');
    assert.equal(result.status, 1, `Mutation survived: ${mutation.name}`);
    assert.match(result.stdout + result.stderr, /ERR_ASSERTION|AssertionError/, 'A syntax error does not count as detection.');
    console.log(`Detected: ${mutation.name}`);
  }
} finally {
  await rm(directory, { recursive: true, force: true });
}
