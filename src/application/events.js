import { attachVersionFiles } from './controllers/versions.js';
import { submitForm } from './forms.js';
import { importFiles } from './controllers/datasets.js';
import { WORKSPACE_KEY } from '../services/workspace-repository.js';

export function installEvents(ctx, actions) {
  ctx.root.addEventListener('click', async event => {
    const target = event.target.closest('[data-action]');
    if (!target || target.disabled) {
      return;
    }
    const action = actions[target.dataset.action];
    if (!action) {
      return;
    }
    if (target.tagName === 'A') {
      event.preventDefault();
    }
    try {
      await action(target.dataset.id, target);
    } catch (error) {
      ctx.showError(error);
    }
  });
  ctx.root.addEventListener('input', event => {
    const form = event.target.closest('form') || (event.target.tagName === 'FORM'?event.target: null);
    if (form && ['metadata-form', 'exclude-form', 'task-form', 'profile-form', 'image-config-form', 'version-annotation-form'].includes(form.id)) {
      ctx.ui.draft = Object.fromEntries(new FormData(form));
      ctx.ui.dirty = JSON.stringify(ctx.ui.draft) !== ctx.ui.formInitial;
    }
  });
  ctx.root.addEventListener('change', event => {
    const el = event.target, {ui} = ctx;
    if (el.id === 'sort') {
      ui.filters.sort = el.value;
      ui.page = 1;
      ctx.render();
    }
    if (el.id === 'page-size') {
      ui.pageSize = Number(el.value);
      ui.page = 1;
      ctx.render();
    }
    const issueFilters = {
      'issue-rule': 'issueRule',
      'issue-handling': 'issueHandling',
      'issue-severity': 'issueSeverity'
    };
    if (issueFilters[el.id]) {
      ui[issueFilters[el.id]] = el.value;
      ui.issueLimit = 40;
      ctx.render();
    }
  });
  ctx.root.addEventListener('submit', event => {
    event.preventDefault();
    try {
      submitForm(ctx, event.target);
    } catch (error) {
      ctx.showError(error);
    }
  });
  document.querySelector('#version-directory-picker').addEventListener('change', e => attachVersionFiles(ctx, e));
  document.querySelector('#manifest-picker').addEventListener('change', e => importFiles(ctx, e, false));
  document.querySelector('#directory-picker').addEventListener('change', e => importFiles(ctx, e, true));
  window.addEventListener('storage', event => {
    if (event.key === WORKSPACE_KEY) {
      ctx.storageError = '另一个标签页已更新工作区。请刷新载入最新数据；未保存表单仍保留。';
      ctx.render();
    }
  });
  // beforeunload can be cancelled; dispose only when the page actually leaves.
  window.addEventListener('pagehide', () => ctx.playerCleanup?.());
  window.addEventListener('beforeunload', event => {
    if (ctx.ui.dirty || ctx.busyTask || ctx.ui.versionBusy) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
}
