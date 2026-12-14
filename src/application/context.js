import { newWorkspace, activeDataset, replaceActiveDataset } from '../domain/workspace.js';
import { createUiState } from './ui-state.js';
/** Shared application state; all durable mutations go through save-before-publish. */
export function createContext(root, repository, writable) {
  const ctx = {
    root,
    repository,
    ui: createUiState(),
    data: newWorkspace(),
    inventories: new Map(),
    versionInventories: new Map(),
    storageError: '',
    writable,
    busyTask: null,
    playerCleanup: null,
    now: () => new Date().toISOString(),
    render: () => {},
    navigate: () => {},
    get state() {
      return {
        ...this.data,
        dataset: activeDataset(this.data)
      };
    },
    get inventory() {
      return this.inventories.get(this.data.activeDatasetId) || new Map();
    },
    notify(message, error = false) {
      this.ui.toast = message;
      this.ui.error = error;
    },
    assertWritable() {
      if (!this.writable || this.storageError) {
        throw new Error(this.storageError || '当前为只读标签页，请关闭其他工作区标签页后刷新。');
      }
    },
    commitWorkspace(next) {
      this.assertWritable();
      this.data = this.repository.save(next, this.data.revision, this.now());
    },
    commit(next) {
      const { dataset, ...workspace } = next;
      this.commitWorkspace(dataset ? replaceActiveDataset(workspace, dataset) : workspace);
    },
    updateEpisode(id, updater) {
      const state = this.state;
      if (!state.dataset.episodes.some(e => e.id === id)) {
        throw new Error('轨迹不存在。');
      }
      this.commit({
        ...state,
        dataset: {
          ...state.dataset,
          episodes: state.dataset.episodes.map(e => e.id === id ? updater(e) : e)
        }
      });
    },
    getTask(id) {
      const task = this.data.tasks.find(t => t.id === id);
      if (!task) {
        throw new Error('任务不存在。');
      }
      return task;
    },
    updateTask(id, updater) {
      this.getTask(id);
      this.commitWorkspace({
        ...this.data,
        tasks: this.data.tasks.map(t => t.id === id ? updater(t) : t)
      });
    },
    openModal(kind, id = '') {
      if (this.ui.dirty && !this.confirmDiscard()) {
        return;
      }
      this.ui.modal = {
        kind,
        id
      };
      this.ui.dirty = false;
      this.ui.draft = null;
      this.ui.formInitial = null;
      this.render();
    },
    confirmDiscard() {
      return !this.ui.dirty || window.confirm('有未保存的修改，确定放弃吗？');
    },
    closeModal(force = false) {
      if (!force && !this.confirmDiscard()) {
        return;
      }
      this.ui.modal = null;
      this.ui.pendingImport = null;
      this.ui.dirty = false;
      this.ui.draft = null;
      this.ui.formInitial = null;
      this.render();
    },
    showError(error) {
      const message = error instanceof Error ? error.message : '操作失败，请重试。';
      const field = this.root.querySelector('#dialog-error');
      if (field) {
        field.textContent = message;
      } else {
        this.notify(message, true);
        this.render();
      }
    },
  };
  try {
    if (writable) {
      ctx.data = repository.open(ctx.now());
      ctx.data = repository.recover(ctx.data, ctx.now());
    } else {
      const raw = repository.raw();
      // A read-only tab must not migrate or recover another tab's live task.
      ctx.data = raw !== '{}' ? repository.read() : newWorkspace();
      ctx.storageError = '此标签页只读：另一工作区正在使用写入权限。关闭它后刷新以继续编辑。';
    }
  } catch (error) {
    ctx.storageError = error.message;
  }
  return ctx;
}
