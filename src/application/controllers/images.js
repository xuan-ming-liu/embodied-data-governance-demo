import { IMAGE_PRESETS, MAX_IMAGE_CONFIGS, saveImageConfig, deleteImageConfig, getImageConfig, exportImageConfig, dockerfileDraft } from '../../domain/images.js';
import { download } from '../../services/files.js';

export function submitImageConfig(ctx, fields) {
  ctx.assertWritable();
  const modal = ctx.ui.modal;
  if (!modal || !['image-create', 'image-edit'].includes(modal.kind)) throw new Error('请重新打开配置表单。');
  const editing = modal.kind === 'image-edit';
  const next = saveImageConfig(ctx.data, fields, {
    id: editing ? modal.id : 'IMG-' + crypto.randomUUID(), at: ctx.now(), editing, presetId: editing ? '' : modal.id
  });
  ctx.commitWorkspace(next);
  // A saved record must be visible even when the previous filters would exclude it.
  ctx.ui.imageFilters = { query: '', stage: '', source: '' };
  ctx.ui.imageLimit = 20;
  ctx.notify('镜像配置已保存到本浏览器，尚未构建镜像。');
  ctx.closeModal(true);
}

export function imageActions(ctx) {
  return {
    'image-create': id => {
      ctx.assertWritable();
      if (ctx.data.imageConfigs.length >= MAX_IMAGE_CONFIGS) throw new Error('最多保存100项镜像配置，请先导出并清理不需要的配置。');
      if (id && !IMAGE_PRESETS.some(p => p.id === id)) throw new Error('预置模板不存在。');
      ctx.openModal('image-create', id);
    },
    'image-edit': id => { ctx.assertWritable(); getImageConfig(ctx.data, id); ctx.openModal('image-edit', id); },
    'image-detail': id => { getImageConfig(ctx.data, id); ctx.openModal('image-detail', id); },
    'image-delete': id => { ctx.assertWritable(); getImageConfig(ctx.data, id); ctx.openModal('image-delete', id); },
    'image-confirm-delete': () => {
      if (ctx.ui.modal?.kind !== 'image-delete') throw new Error('请先选择要删除的配置。');
      ctx.commitWorkspace(deleteImageConfig(ctx.data, ctx.ui.modal.id));
      ctx.notify('已删除本浏览器中的配置记录，未操作远端镜像。');
      ctx.closeModal(true);
    },
    'image-export': id => download('image-configuration.json', JSON.stringify(exportImageConfig(getImageConfig(ctx.data, id)), null, 2)),
    // Keep the extensionless Dockerfile name; text/plain can cause browsers to append .txt.
    'image-dockerfile': id => download('Dockerfile', dockerfileDraft(getImageConfig(ctx.data, id)), 'application/octet-stream'),
    'image-reset-filters': () => { ctx.ui.imageFilters = { query: '', stage: '', source: '' }; ctx.ui.imageLimit = 20; ctx.render(); },
    'image-more': () => { ctx.ui.imageLimit += 20; ctx.render(); }
  };
}
