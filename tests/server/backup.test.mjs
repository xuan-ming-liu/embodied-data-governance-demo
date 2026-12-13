import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, cp, rm, readFile, writeFile, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../../server/store.mjs";
import { Service } from "../../server/service.mjs";
import { createBackup, restoreBackup } from "../../server/backup.mjs";
import { claim, execute } from "../../server/worker.mjs";

test("在线 WAL 备份 → 新库恢复 → 真实执行；保留元数据、审计、产出与幂等键，暂停未完成任务", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "edg-backup-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, "source");
  await cp("tests/fixtures/acceptance", root, { recursive: true });
  const db = join(dir, "live.sqlite"),
    store = new Store(db);
  t.after(() => store.close());
  const roots = { test: root },
    service = new Service(store, roots);
  let d = await service.register({ rootId: "test" });
  d = service.edit(d.id, "G-002", {
    version: d.version,
    description: "核对夹具说明",
    tags: ["验收"],
    reason: "独立审阅",
  });
  d = await service.check(d.id, d.version);
  d = service.decide(d.id, "G-003", {
    version: d.version,
    excluded: true,
    reason: "腕部文件无法恢复",
  });
  const request = {
    datasetId: d.id,
    version: d.version,
    ids: ["G-001", "G-002", "G-003", "G-004"],
    name: "备份恢复",
    slug: "backup",
    preset: "standardize",
  };
  const done = service.submit(request, "done");
  await execute(store, roots, claim(store));
  const running = service.submit(request, "running");
  claim(store);
  const queued = service.submit(request, "queued");
  const originalTasks = store.tasks(),
    originalData = store.dataset(d.id);
  const backup = join(dir, "backup");
  const meta = await createBackup(db, backup);
  assert.equal(meta.datasets, 1);
  assert.equal(meta.tasks, 3);
  assert.equal(meta.includesMedia, false);
  // The live connection and WAL stay open throughout backup and restore.
  d = service.edit(d.id, "G-002", {
    version: d.version,
    description: "备份之后的修改",
    tags: [],
    reason: "用于验证快照隔离",
  });
  const restoredPath = join(dir, "restored.sqlite");
  assert.equal((await restoreBackup(backup, restoredPath)).pausedTasks, 2);
  const restored = new Store(restoredPath);
  t.after(() => restored.close());
  const restoredService = new Service(restored, roots);
  assert.deepEqual(restored.dataset(d.id), originalData);
  assert.deepEqual(
    restored.task(done.id),
    originalTasks.find((x) => x.id === done.id),
  );
  assert.deepEqual(
    restored.task(done.id).output.episodes.map((x) => x.episode_id),
    ["G-001", "G-002"],
  );
  assert.equal(restored.task(done.id).output.duration, 4);
  assert.equal(restoredService.submit(request, "done").id, done.id);
  for (const task of [running, queued]) {
    assert.equal(restored.task(task.id).status, "failed");
    assert.equal(restored.task(task.id).output, null);
    assert.deepEqual(restored.task(task.id).input, task.input);
  }
  assert.equal(claim(restored), null);
  restoredService.retry(running.id);
  await execute(restored, roots, claim(restored));
  assert.equal(restored.task(running.id).status, "completed");
  assert.equal(restored.task(running.id).attempts, 2);
  assert.deepEqual(store.tasks(), originalTasks);
  assert.equal(store.dataset(d.id).episodes[1].description, "备份之后的修改");
  await assert.rejects(restoreBackup(backup, db), { code: "EEXIST" });
  await assert.rejects(createBackup(db, backup), /EEXIST/);
  assert.equal(store.dataset(d.id).version, d.version);
  const snapshot = join(backup, "database.sqlite"),
    bytes = await readFile(snapshot);
  bytes[100] ^= 1;
  await writeFile(snapshot, bytes);
  const badTarget = join(dir, "bad.sqlite");
  await assert.rejects(restoreBackup(backup, badTarget), /校验和/);
  await assert.rejects(access(badTarget), /ENOENT/);
  const metadata = JSON.parse(
    await readFile(join(backup, "backup.json"), "utf8"),
  );
  metadata.version = 99;
  await writeFile(join(backup, "backup.json"), JSON.stringify(metadata));
  await assert.rejects(restoreBackup(backup, badTarget), /版本/);
});

test("拒绝不一致记录、未来数据库版本、残留 WAL 和缺失备份，不留下可启动的半成品", async (t) => {
  const { DatabaseSync } = await import("node:sqlite");
  const { createHash } = await import("node:crypto");
  const dir = await mkdtemp(join(tmpdir(), "edg-backup-invalid-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "source.sqlite"),
    store = new Store(path);
  store.close();
  const backup = join(dir, "backup");
  await createBackup(path, backup);
  const target = join(dir, "target.sqlite");
  await writeFile(target + "-wal", "existing");
  await assert.rejects(restoreBackup(backup, target), { code: "EEXIST" });
  await assert.rejects(access(target), /ENOENT/);
  await rm(target + "-wal");
  const snapshot = join(backup, "database.sqlite");
  const db = new DatabaseSync(snapshot);
  db.exec("PRAGMA user_version=99");
  db.close();
  const meta = JSON.parse(await readFile(join(backup, "backup.json"), "utf8"));
  meta.sha256 = createHash("sha256")
    .update(await readFile(snapshot))
    .digest("hex");
  await writeFile(join(backup, "backup.json"), JSON.stringify(meta));
  await assert.rejects(restoreBackup(backup, target), /版本/);
  await assert.rejects(access(target), /ENOENT/);
  const malformed = new Store(path);
  malformed.db
    .prepare("INSERT INTO datasets VALUES(?,?,?)")
    .run("x", 1, '{"id":"wrong"}');
  malformed.close();
  const invalid = join(dir, "invalid");
  await assert.rejects(createBackup(path, invalid), /不一致/);
  await assert.rejects(access(invalid), /ENOENT/);
  await assert.rejects(restoreBackup(join(dir, "missing"), target), /ENOENT/);
});
