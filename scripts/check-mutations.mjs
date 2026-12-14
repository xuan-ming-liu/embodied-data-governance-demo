import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

// Targeted fault injections test our assertions, not the number of test cases.
// Each mutation runs in a disposable copy; working source is never modified.
const mutations = [
  {
    name: "version snapshot aliases mutable dataset",
    file: "src/domain/versions.js",
    before: "const version = structuredClone({ id, number, createdAt: at, author: workspace.profile.displayName, kind, restoredFrom, dataset, fingerprints });",
    after: "const version = { id, number, createdAt: at, author: workspace.profile.displayName, kind, restoredFrom, dataset, fingerprints };",
    tests: ["tests/versions.test.js"],
  },
  {
    name: "historical package skips content verification",
    file: "src/services/version-files.js",
    before: "if (await digest(bytes) !== fingerprint.sha256)",
    after: "if (false)",
    tests: ["tests/versions.test.js"],
  },
  {
    name: "missing revision invalidation",
    file: "src/domain/quality.js",
    before: "episode.report.revision !== episode.revision ||",
    after: "false ||",
  },
  {
    name: "allow failed records into output",
    file: "src/domain/tasks.js",
    before: 'if (status === "fail")',
    after: "if (false)",
  },
  {
    name: "ignore manual exclusions",
    file: "src/domain/tasks.js",
    before: "if (episode.excludedReason)",
    after: "if (false)",
    tests: ["tests/server/service.test.mjs"],
  },
  {
    name: "resume pending tasks after restore without confirmation",
    file: "server/backup.mjs",
    before: 'if (!["queued", "running"].includes(task.status)) continue;',
    after: "if (true) continue;",
    tests: ["tests/server/backup.test.mjs"],
  },
];
const directory = await mkdtemp(join(tmpdir(), "workbench-mutations-"));
try {
  for (const path of [
    "package.json",
    "src",
    "tests",
    "server",
    "web-service",
  ]) {
    await cp(path, join(directory, path), { recursive: true });
  }
  const run = (targets) =>
    spawnSync(process.execPath, ["--test", ...targets], {
      cwd: directory,
      encoding: "utf8",
      timeout: 15_000,
    });
  for (const mutation of mutations) {
    const targets = mutation.tests || ["tests/acceptance.test.js"];
    const baseline = run(targets);
    assert.equal(
      baseline.status,
      0,
      `Unmodified fixture must pass first:\n${baseline.stdout}\n${baseline.stderr}`,
    );
    const file = join(directory, mutation.file);
    const original = await readFile(file, "utf8");
    assert.equal(
      original.split(mutation.before).length,
      2,
      "Mutation target must match exactly once.",
    );
    await writeFile(file, original.replace(mutation.before, mutation.after));
    const result = run(targets);
    await writeFile(file, original);
    assert.equal(
      result.error,
      undefined,
      "Timeout or launch failure does not count as detection.",
    );
    assert.equal(result.status, 1, `Mutation survived: ${mutation.name}`);
    assert.match(
      result.stdout + result.stderr,
      /ERR_ASSERTION|AssertionError/,
      "A syntax error does not count as detection.",
    );
    console.log(`Detected: ${mutation.name}`);
  }
} finally {
  await rm(directory, { recursive: true, force: true });
}
