import { sampleDataset } from "../data/sample.js";
import { recoverTasks } from "../domain/tasks.js";
import { parseManifest, toManifest } from "../domain/import.js";
export const STORAGE_KEY = "embodied-workbench:v2";
export const emptyState = () => ({
  schemaVersion: 2,
  revision: 0,
  dataset: sampleDataset(),
  tasks: [],
  savedAt: null,
});

/** Restore metadata, not stale execution authority. Files must be associated again. */
export function restoreDatasetFromBackup(raw) {
  const backup = validateState(raw);
  const dataset = parseManifest(toManifest(backup.dataset));
  dataset.episodes = dataset.episodes.map((e, i) => ({
    ...e,
    revision: backup.dataset.episodes[i].revision + 1,
    excludedReason: String(
      backup.dataset.episodes[i].excludedReason || "",
    ).slice(0, 500),
    audit: [],
    report: null,
  }));
  return dataset;
}

export function validateState(value) {
  if (
    !value ||
    value.schemaVersion !== 2 ||
    !Number.isInteger(value.revision) ||
    !value.dataset ||
    !Array.isArray(value.dataset.episodes) ||
    !value.dataset.episodes.length ||
    !Array.isArray(value.tasks)
  )
    throw new Error("浏览器存档格式不兼容，请先下载备份，再恢复示例。");
  for (const e of value.dataset.episodes) {
    if (
      !e ||
      typeof e.id !== "string" ||
      !Number.isFinite(e.duration) ||
      e.duration <= 0 ||
      !Number.isSafeInteger(e.revision) ||
      e.revision < 1 ||
      !e.files ||
      !Array.isArray(e.audit) ||
      !Array.isArray(e.tags) ||
      !Array.isArray(e.joints)
    )
      throw new Error("浏览器存档包含无效轨迹，请先备份后恢复。");
    if (
      e.report &&
      (!Array.isArray(e.report.items) ||
        e.report.items.some(
          (i) => !i || !["pass", "fail", "warn", "skip"].includes(i.status),
        ))
    )
      throw new Error("浏览器存档包含无效检查报告。");
  }
  for (const t of value.tasks)
    if (
      !t ||
      !["queued", "running", "completed", "failed"].includes(t.status) ||
      !Array.isArray(t.input) ||
      !Array.isArray(t.logs)
    )
      throw new Error("浏览器存档包含无效任务。");
  return value;
}

/** Replace this adapter for a backend; domain modules never call localStorage. */
export class LocalRepository {
  constructor(storage) {
    this.storage = storage;
  }
  open(at) {
    const raw = this.storage.getItem(STORAGE_KEY);
    const interrupted = raw
      ? validateState(JSON.parse(raw)).tasks.some((t) => t.status === "running")
      : false;
    const state = this.load(at);
    return !raw || interrupted ? this.save(state, state.revision, at) : state;
  }
  load(at) {
    const raw = this.storage.getItem(STORAGE_KEY);
    const state = raw ? validateState(JSON.parse(raw)) : emptyState();
    return { ...state, tasks: recoverTasks(state.tasks, at) };
  }
  save(next, expectedRevision, at) {
    const raw = this.storage.getItem(STORAGE_KEY);
    if (raw && validateState(JSON.parse(raw)).revision !== expectedRevision)
      throw new Error(
        "另一个标签页已经更新数据。请刷新此页面后再操作，避免覆盖。",
      );
    const value = { ...next, revision: expectedRevision + 1, savedAt: at };
    const json = JSON.stringify(value);
    if (json.length * 2 > 4 * 1024 * 1024)
      throw new Error("浏览器存储预算不足。请导出清单并清理已完成的任务历史。");
    this.storage.setItem(STORAGE_KEY, json);
    return value;
  }
  raw() {
    return this.storage.getItem(STORAGE_KEY) || "{}";
  }
  reset() {
    this.storage.removeItem(STORAGE_KEY);
  }
}
