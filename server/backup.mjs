import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  copyFile,
  readFile,
  writeFile,
  chmod,
  lstat,
  link,
  rm,
} from "node:fs/promises";
import { constants } from "node:fs";
import { resolve, join, dirname } from "node:path";
import { Store } from "./store.mjs";

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** Validate both SQLite integrity and the application's indexed payload invariants. */
export function inspectDatabase(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    if (db.prepare("PRAGMA user_version").get().user_version !== 1)
      throw new Error("备份数据库版本不受支持");
    const integrity = db.prepare("PRAGMA integrity_check").all();
    if (integrity.length !== 1 || integrity[0].integrity_check !== "ok")
      throw new Error("数据库完整性检查失败");
    const datasets = db.prepare("SELECT * FROM datasets").all();
    const tasks = db.prepare("SELECT * FROM tasks").all();
    for (const row of datasets) {
      const data = JSON.parse(row.payload);
      if (
        data.id !== row.id ||
        data.version !== row.revision ||
        !Number.isSafeInteger(data.version) ||
        data.version < 1 ||
        !Array.isArray(data.episodes) ||
        !data.source?.rootId ||
        !data.hashes
      )
        throw new Error("数据集记录不一致");
    }
    for (const row of tasks) {
      const task = JSON.parse(row.payload);
      JSON.parse(row.request);
      if (
        task.id !== row.id ||
        task.status !== row.status ||
        !["queued", "running", "completed", "failed"].includes(task.status) ||
        !Array.isArray(task.input) ||
        !Array.isArray(task.logs) ||
        !task.source?.rootId ||
        !task.hashes ||
        (task.status === "completed" && !task.output) ||
        (task.status !== "completed" && task.output !== null)
      )
        throw new Error("任务记录不一致");
    }
    return { datasets: datasets.length, tasks: tasks.length };
  } finally {
    db.close();
  }
}

/** VACUUM INTO captures a consistent database snapshot, including committed WAL data. */
export async function createBackup(database, directory) {
  directory = resolve(directory);
  await mkdir(directory, { mode: 0o700 }); // Existing destinations are never overwritten.
  try {
    const snapshot = join(directory, "database.sqlite");
    const source = new DatabaseSync(database, { readOnly: true });
    try {
      source.exec("PRAGMA busy_timeout=5000");
      source.prepare("VACUUM INTO ?").run(snapshot);
    } finally {
      source.close();
    }
    await chmod(snapshot, 0o600);
    const counts = inspectDatabase(snapshot);
    const metadata = {
      format: "edg-sqlite-backup",
      version: 1,
      createdAt: new Date().toISOString(),
      databaseVersion: 1,
      sha256: digest(await readFile(snapshot)),
      ...counts,
      includesMedia: false,
    };
    await writeFile(
      join(directory, "backup.json"),
      JSON.stringify(metadata, null, 2) + "\n",
      { flag: "wx", mode: 0o600 },
    );
    return metadata;
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}

/** Restore into a NEW path. Never replace a live database or resume pending work silently. */
export async function restoreBackup(directory, destination) {
  destination = resolve(destination);
  for (const suffix of ["", "-wal", "-shm", "-journal"]) {
    try {
      await lstat(destination + suffix);
    } catch (error) {
      if (error.code === "ENOENT") continue;
      throw error;
    }
    throw Object.assign(
      new Error("恢复目标或其 SQLite 辅助文件已存在，禁止覆盖"),
      { code: "EEXIST" },
    );
  }
  const metadata = JSON.parse(
    await readFile(join(directory, "backup.json"), "utf8"),
  );
  if (
    metadata.format !== "edg-sqlite-backup" ||
    metadata.version !== 1 ||
    metadata.databaseVersion !== 1
  )
    throw new Error("备份格式或版本不受支持");
  const staging = await mkdtemp(join(dirname(destination), ".edg-restore-"));
  const snapshot = join(staging, "database.sqlite");
  try {
    await copyFile(
      join(directory, "database.sqlite"),
      snapshot,
      constants.COPYFILE_EXCL,
    );
    await chmod(snapshot, 0o600);
    if (digest(await readFile(snapshot)) !== metadata.sha256)
      throw new Error("备份校验和不匹配");
    const counts = inspectDatabase(snapshot);
    if (
      counts.datasets !== metadata.datasets ||
      counts.tasks !== metadata.tasks
    )
      throw new Error("备份记录数量不匹配");
    const store = new Store(snapshot);
    let paused = 0;
    try {
      store.transaction(() => {
        for (const task of store.tasks()) {
          if (!["queued", "running"].includes(task.status)) continue;
          // Restore is an administrative recovery event, not an execution attempt.
          store.saveTask({
            ...task,
            status: "failed",
            output: null,
            error: "从备份恢复，待人工确认后按原快照重试",
            logs: [
              ...task.logs,
              {
                at: new Date().toISOString(),
                message: `备份恢复：原状态 ${task.status}，暂停执行，等待人工重试`,
              },
            ],
          });
          paused++;
        }
      });
      store.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    } finally {
      store.close();
    }
    inspectDatabase(snapshot);
    // Atomic publication on the same filesystem; link fails if ANY target already exists.
    await link(snapshot, destination);
    return { ...counts, pausedTasks: paused, destination };
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
