import { newWorkspace, migrateWorkspace, validateWorkspace } from '../domain/workspace.js';
import { recoverTasks } from '../domain/tasks.js';
export const WORKSPACE_KEY = 'embodied-workbench:v3';
export const LEGACY_KEY = 'embodied-workbench:v2';
export const STORAGE_BUDGET = 4 * 1024 * 1024;
/** Synchronous local adapter. Commits are atomic per key; cross-tab writes require an application lock. */
export class WorkspaceRepository {
  constructor(storage) {
    this.storage = storage;
  }
  read() {
    return migrateWorkspace(JSON.parse(this.raw()));
  }
  open(at) {
    const raw = this.storage.getItem(WORKSPACE_KEY);
    const legacy = raw ? null : this.storage.getItem(LEGACY_KEY);
    const value = raw || legacy;
    const state = value ? migrateWorkspace(JSON.parse(value)) : newWorkspace();
    if (raw) {
      return JSON.parse(raw).schemaVersion === state.schemaVersion ? state : this.save(state, state.revision, at);
    }
    // Keep the original v2 key as a rollback backup; migration writes only after validation.
    return this.save(state, null, at);
  }
  save(next, expectedRevision, at) {
    const raw = this.storage.getItem(WORKSPACE_KEY);
    const actual = raw ? migrateWorkspace(JSON.parse(raw)).revision : null;
    if (actual !== expectedRevision) {
      throw new Error('另一个标签页已经更新工作区，请刷新后操作，未覆盖已有数据。');
    }
    const value = validateWorkspace({
      ...next,
      revision: (actual ?? next.revision) + 1,
      savedAt: at
    });
    const json = JSON.stringify(value);
    if (json.length * 2 > STORAGE_BUDGET) {
      throw new Error('本地存储预算不足（4 MB）。请导出备份，并在任务中心删除不再需要的版本或已完成任务。');
    }
    this.storage.setItem(WORKSPACE_KEY, json);
    return value;
  }
  recover(state, at) {
    if (!state.tasks.some(t => t.status === 'running')) {
      return state;
    }
    return this.save({
      ...state,
      tasks: recoverTasks(state.tasks, at)
    }, state.revision, at);
  }
  raw() {
    return this.storage.getItem(WORKSPACE_KEY) || this.storage.getItem(LEGACY_KEY) || '{}';
  }
  reset(at) {
    // Never remove old data before a successful replacement write.
    const value = {
      ...newWorkspace(),
      revision: 1,
      savedAt: at
    };
    this.storage.setItem(WORKSPACE_KEY, JSON.stringify(value));
    return value;
  }
}
