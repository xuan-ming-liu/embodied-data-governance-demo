import { imagesView } from '../ui/images.js';
import { userView } from '../ui/user.js';
import { catalogView } from '../ui/catalog.js';
import { datasetsView } from '../ui/datasets.js';
import { episodeView } from '../ui/episode.js';
import { reportView } from '../ui/report.js';
import { tasksView } from '../ui/tasks.js';
import { dialogView } from '../ui/dialogs.js';
import { layoutView } from '../ui/layout.js';
import { mountPlayer } from '../ui/player.js';
import { empty, button } from '../ui/components.js';
const views = {
  datasets: datasetsView,
  catalog: catalogView,
  episode: episodeView,
  report: reportView,
  tasks: tasksView,
  user: userView,
  images: imagesView
};

export function installRenderer(ctx) {
  ctx.render = () => {
    ctx.playerCleanup?.();
    ctx.playerCleanup = null;
    const {state, ui} = ctx;
    const content = ui.routeMismatch
    ? empty('此链接属于另一个数据集', '请先切换到链接对应的数据集，再查看轨迹或报告。', button('前往数据集', 'datasets'))
    : views[ui.pageName](state, ui);
    ctx.root.innerHTML = layoutView(state, ui, ctx.storageError, content, dialogView(state, ui), !ctx.writable);
    if (!ctx.writable) {
      const mutations = new Set(['version-annotation', 'image-create', 'image-edit', 'image-delete', 'image-confirm-delete', 'save-version', 'restore-version', 'delete-version', 'import', 'restore', 'reset', 'clear-tasks', 'create-task', 'check-selected', 'check-report', 'check-episode', 'create-from-report', 'remove-dataset', 'unexclude', 'mark-pending', 'exclude', 'edit', 'run-task', 'retry-task', 'reattach']);
      for (const control of ctx.root.querySelectorAll('[data-action]')) {
        if (mutations.has(control.dataset.action)) {
          control.disabled = true;
          control.title = '此标签页只读';
        }
      }
    }
    if (ui.pageName === 'episode' && !ui.routeMismatch) {
      const episode = state.dataset.episodes.find(e => e.id === ui.episodeId);
      if (episode) {
        ctx.playerCleanup = mountPlayer(ctx.root, episode, ctx.inventory, ui.time, time => {
          ui.time = time;
        });
      }
    }
    if (ui.versionBusy) {
      for (const el of ctx.root.querySelectorAll('[data-action]')) {
        if (['save-version', 'confirm-restore-version', 'download-version-package', 'attach-version-directory', 'confirm-delete-version'].includes(el.dataset.action)) el.disabled = true;
      }
    }
    const profileForm = ctx.root.querySelector('#profile-form');
    if (profileForm) {
      if (!ctx.writable) for (const el of profileForm.elements) el.disabled = true;
      if (ui.formInitial == null) ui.formInitial = JSON.stringify(Object.fromEntries(new FormData(profileForm)));
      if (ui.draft) for (const [name, value] of Object.entries(ui.draft)) {
        const input = profileForm.elements.namedItem(name);
        if (input) input.value = value;
      }
    }
    if (ui.modal) {
      const dialog = ctx.root.querySelector('#dialog');
      dialog.showModal();
      const form = dialog.querySelector('form');
      if (['image-config-form', 'version-annotation-form'].includes(form?.id) && !ctx.writable) {
        for (const el of form.elements) if (el.type !== 'button') el.disabled = true;
      }
      if (form && ui.formInitial == null) {
        ui.formInitial = JSON.stringify(Object.fromEntries(new FormData(form)));
      }
      if (ui.draft) {
        for (const [name, value] of Object.entries(ui.draft)) {
          for (const el of dialog.querySelectorAll(`[name="${name}"]`)) {
            if (el.type === 'checkbox') {
              el.checked = Boolean(value);
            } else if (el.type === 'radio') {
              el.checked = el.value === value;
            } else {
              el.value = value;
            }
          }
        }
      }
      dialog.addEventListener('cancel', event => {
        event.preventDefault();
        ctx.closeModal();
      });
      dialog.addEventListener('click', event => {
        if (event.target === dialog) {
          ctx.closeModal();
        }
      });
    }
  };
}
