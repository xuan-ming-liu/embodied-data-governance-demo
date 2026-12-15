import { imageActions } from './application/controllers/images.js';
import { versionActions } from './application/controllers/versions.js';
import { WorkspaceRepository } from './services/workspace-repository.js';
import { createContext } from './application/context.js';
import { installRenderer } from './application/renderer.js';
import { installRouter } from './application/router.js';
import { installEvents } from './application/events.js';
import { catalogActions } from './application/controllers/catalog.js';
import { datasetActions } from './application/controllers/datasets.js';
import { episodeActions } from './application/controllers/episodes.js';
import { taskActions } from './application/controllers/tasks.js';
/** Composition root only: dependencies, lifecycle and command registration. */
function start(writable) {
  const root = document.querySelector('#app');
  const ctx = createContext(root, new WorkspaceRepository(window.localStorage), writable);
  installRenderer(ctx);
  const applyRoute = installRouter(ctx);
  const actions = {
    ...catalogActions(ctx),
    ...datasetActions(ctx),
    ...episodeActions(ctx),
    ...taskActions(ctx),
    ...versionActions(ctx),
    ...imageActions(ctx),
    user: () => ctx.navigate('user'),
    'discard-profile': () => { ctx.ui.dirty = false; ctx.ui.draft = null; ctx.ui.formInitial = null; ctx.render(); },
    'focus-main': () => root.querySelector('main')?.focus(),
    'reload-workspace': () => {
      if (ctx.confirmDiscard()) {
        location.reload();
      }
    },
    'close-modal': () => ctx.closeModal(),
    dismiss: () => {
      ctx.ui.toast = '';
      ctx.render();
    }
  };
  for (const kind of ['version-annotation', 'restore-version', 'delete-version', 'version-download', 'import', 'import-help', 'rules', 'edit', 'evidence', 'exclude', 'files', 'audit', 'snapshot', 'reset', 'clear-tasks', 'restore', 'remove-dataset']) {
    actions[kind] = id => ctx.openModal(kind, id);
  }
  installEvents(ctx, actions);
  applyRoute();
}
// Holding a named browser lock prevents live tasks in one tab being recovered by another.
// Without Web Locks the conservative fallback is read-only rather than unsafe concurrent writes.
if (navigator.locks) {
  navigator.locks.request('embodied-workbench-writer', {
    ifAvailable: true
  }, async lock => {
    start(Boolean(lock));
    if (lock) {
      await new Promise(() => {});
    }
  }).catch(error => {
    document.querySelector('#app').textContent = `无法打开工作区：${error.message}`;
  });
} else {
  start(false);
}
