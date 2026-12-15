import { annotateVersion } from '../domain/versions.js';
import { submitImageConfig } from './controllers/images.js';
import { updateProfile } from '../domain/profile.js';
import { editMetadata } from '../domain/episodes.js';
import { createTask } from '../domain/tasks.js';

export function submitForm(ctx, form) {
  const data = new FormData(form), {ui} = ctx;
  if (form.id === 'version-annotation-form') {
    ctx.commitWorkspace(annotateVersion(ctx.data, ui.modal.id, Object.fromEntries(data)));
    ctx.notify('版本名称和备注已保存，历史数据快照未修改。');
    ctx.closeModal(true);
  } else if (form.id === 'version-compare-form') {
    ui.compareVersionId = String(data.get('baseline') || '');
    ctx.render();
  } else if (form.id === 'image-config-form') {
    submitImageConfig(ctx, Object.fromEntries(data));
  } else if (form.id === 'image-filters') {
    ui.imageFilters = Object.fromEntries(data);
    ui.imageLimit = 20;
    ctx.render();
  } else if (form.id === 'profile-form') {
    ctx.commitWorkspace({ ...ctx.data, profile: updateProfile(Object.fromEntries(data)) });
    ui.dirty = false; ui.draft = null; ui.formInitial = null;
    ctx.notify('个人资料已保存，新版本将使用新的显示名称署名。');
    ctx.render();
  } else if (form.id === 'filters') {
    if (data.get('from') && data.get('to') && data.get('from') > data.get('to')) {
      throw new Error('起始日期不能晚于结束日期。');
    }
    ui.filters = {
      ...ui.filters,
      ...Object.fromEntries(data),
      excluded: data.has('excluded')
    };
    ui.page = 1;
    ctx.render();
  } else
  if (form.id === 'dataset-search') {
    ui.datasetQuery = String(data.get('query') || '');
    ctx.render();
  } else
  if (form.id === 'metadata-form') {
    ctx.updateEpisode(ui.modal.id, e => editMetadata(e, {
      description: data.get('description'),
      tags: data.get('tags').split(/[,，]/),
      reason: data.get('reason')
    }, ctx.now()));
    ui.dirty = false;
    ui.draft = null;
    ui.modal = null;
    ctx.notify('元数据已保存，请复查更新质量结论。');
    ctx.render();
  } else
  if (form.id === 'exclude-form') {
    const reason = String(data.get('reason') || '').trim();
    if (!reason || reason.length > 500) {
      throw new Error('请填写 1–500 字排除原因。');
    }
    ctx.updateEpisode(ui.modal.id, e => ({
      ...e,
      excludedReason: reason
    }));
    ui.dirty = false;
    ui.draft = null;
    ui.modal = null;
    ctx.notify('已排除本次使用，原始记录和质量报告保留。');
    ctx.render();
  } else
  if (form.id === 'task-form') {
    // A second submit may arrive before the hashchange handler removes the old form.
    if (ui.modal?.kind !== 'create-task') return;
    if (!data.has('confirmed')) {
      throw new Error('请确认输入与排除决定。');
    }
    if (ctx.data.tasks.length >= 30) {
      throw new Error('最多保留 30 个任务，请先备份并清理已完成任务。');
    }
    const task = createTask({
      id: 'T-' + crypto.randomUUID(),
      name: data.get('name'),
      slug: data.get('slug'),
      preset: data.get('preset'),
      dataset: ctx.state.dataset,
      ids: [...ui.selected],
      createdAt: ctx.now()
    });
    ctx.commitWorkspace({
      ...ctx.data,
      tasks: [...ctx.data.tasks, task]
    });
    ui.dirty = false;
    ui.draft = null;
    ui.taskTab = 'result';
    // Consume this form only after persistence succeeds, before asynchronous navigation.
    ui.modal = null;
    ctx.navigate('tasks', task.id);
  }
}
