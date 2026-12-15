import { datasetDiffView } from './version-diff.js';
import { button, esc, date } from './components.js';
export function versionDialog(state, modal) {
  const v = state.versions.find(x => x.id === modal.id);
  if (!v) return { title: '版本不存在', content: '该版本可能已删除，请返回列表。', footer: button('关闭', 'close-modal') };
  const label = `${esc(v.dataset.name)} · v${v.number}`;
  if (modal.kind === 'version-annotation') return {
    title: '版本名称与备注', form: 'version-annotation-form',
    content: `<p>只修改版本的展示信息，不修改历史数据快照、编号或署名。</p><label>版本名称<input name="title" maxlength="80" value="${esc(v.title || '')}" placeholder="例如：抓取批次初次整理"></label><label>版本备注<textarea name="note" maxlength="1000" rows="4">${esc(v.note || '')}</textarea></label>`,
    footer: button('取消', 'close-modal') + '<button type="submit" class="button primary">保存版本说明</button>'
  };
  const current = state.datasets.find(d => d.id === v.dataset.id);
  if (modal.kind === 'version-download') return {
    title: '下载数据集版本',
    content: `<h3>${label}</h3><p>${v.dataset.episodes.length} 条轨迹 · ${date(v.createdAt)}</p><p>完整 ZIP 包含版本清单、来源记录及原视频/状态/动作文件，解压后可重新登记使用。需要关联保存时的原目录，文件内容必须与版本指纹一致。</p><div class="notice">只下载清单不包含媒体文件，适用于已有原数据、只需元数据的场景。</div>`,
    footer: button('关联原目录', 'attach-version-directory', { id: v.id }) + button('仅下载版本清单', 'download-version-manifest', { id: v.id }) + button('下载数据集 ZIP', 'download-version-package', { id: v.id, primary: true })
  };
  if (modal.kind === 'restore-version') return {
    title: '恢复历史版本',
    content: `<h3>${label}</h3>${current ? datasetDiffView(current, v.dataset) : ""}<p>将用这个版本的元数据替换此数据集的当前内容。系统会先自动保存当前状态，其他数据集和处理任务保持不变。</p><div class="notice amber">原始文件不修改。恢复后需重新关联目录并检查，历史通过结论不会直接成为当前结论。</div>`,
    footer: button('取消', 'close-modal') + button('保存当前状态并恢复', 'confirm-restore-version', { primary: true })
  };
  return {
    title: '删除保存的版本',
    content: `<p>删除 ${label} 的快照。不会删除当前数据或原始文件。请先导出工作区备份；删除后可通过备份恢复。</p>`,
    footer: button('取消', 'close-modal') + button('导出工作区备份', 'backup') + button('确认删除版本', 'confirm-delete-version', { danger: true })
  };
}
