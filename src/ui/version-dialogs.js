import { versionDownloadView } from './version-download.js';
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
    content: `<h3>${label}</h3><p>${v.dataset.episodes.length} 条轨迹 · ${date(v.createdAt)}</p>${versionDownloadView(v, false, true)}`,
    footer: button('关闭', 'close-modal')
  };
  if (modal.kind === 'restore-version') return {
    title: '恢复历史版本',
    content: `<h3>${label}</h3>${current ? datasetDiffView(current, v.dataset) : ""}<ol class="restore-steps"><li><strong>先保留当前状态</strong><span>自动另存恢复前版本，方便撤回这次恢复。</span></li><li><strong>将当前数据恢复到 v${v.number}</strong><span>替换此数据集的说明、标签、排除决定和文件引用；其他数据集与已完成任务保持不变。</span></li><li><strong>重新关联文件并检查</strong><span>当前检查结论清空，重新核验后再用于整理。</span></li></ol><div class="notice amber">恢复的是元数据，不会恢复丢失的视频或改写原文件。该数据集有待执行或执行中的任务时，需先完成任务。</div>`,
    footer: button('取消', 'close-modal') + button('保存当前状态并恢复', 'confirm-restore-version', { primary: true })
  };
  return {
    title: '删除保存的版本',
    content: `<p>删除 ${label} 的快照。不会删除当前数据或原始文件。请先导出工作区备份；删除后可通过备份恢复。</p>`,
    footer: button('取消', 'close-modal') + button('导出工作区备份', 'backup') + button('确认删除版本', 'confirm-delete-version', { danger: true })
  };
}
