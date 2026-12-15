import { saveDatasetVersion, restoreDatasetVersion, getVersion, deleteVersion, versionManifest } from '../../domain/versions.js';
import { fingerprintFiles, buildVersionPackage } from '../../services/version-files.js';
import { readImport, download } from '../../services/files.js';
import { clearDatasetScope } from '../ui-state.js';

/** Reject duplicate operations and concurrent edits while asynchronous file fingerprints are read. */
export async function persistVersion(ctx, restoreId = '', targetDatasetId = '') {
  ctx.assertWritable();
  if (ctx.ui.versionBusy || ctx.ui.importing || ctx.busyTask) throw new Error('正在处理数据，请完成后再保存版本。');
  const before = ctx.data;
  const datasetId = restoreId ? getVersion(before, restoreId).dataset.id : (targetDatasetId || before.activeDatasetId);
  const dataset = before.datasets.find(d => d.id === datasetId);
  if (!dataset) throw new Error('数据集登记已移除，请下载版本清单重新登记。');
  ctx.ui.versionBusy = true;
  ctx.render();
  try {
    const fingerprints = await fingerprintFiles(dataset, ctx.inventories.get(datasetId));
    if (ctx.data !== before) throw new Error('读取文件期间工作区已变化，请重新保存，未写入旧状态。');
    const id = 'V-' + crypto.randomUUID(), at = ctx.now();
    const next = restoreId
      ? restoreDatasetVersion(before, { id: restoreId, checkpointId: id, at, fingerprints })
      : saveDatasetVersion(before, { datasetId, id, at, fingerprints });
    ctx.commitWorkspace(next);
    if (restoreId) {
      ctx.inventories.delete(datasetId);
      clearDatasetScope(ctx.ui);
      ctx.ui.modal = null;
      ctx.ui.versionId = '';
    }
    ctx.ui.versionDatasetId = datasetId;
    ctx.notify(restoreId ? '已恢复历史元数据，恢复前的状态已另存版本。请重新关联文件并检查。' : `已保存 v${getVersion(next, id).number}，在任务中心查看历史版本。`);
  } finally {
    ctx.ui.versionBusy = false;
    ctx.render();
  }
}

export function versionActions(ctx) {
  return {
    'save-version': id => persistVersion(ctx, '', id),
    'dataset-versions': id => {
      ctx.ui.versionDatasetId = id;
      ctx.ui.versionId = '';
      ctx.ui.centerTab = 'versions';
      ctx.navigate('tasks');
    },
    'version-dataset': id => {
      ctx.ui.versionDatasetId = id;
      ctx.ui.versionId = '';
      ctx.render();
    },
    'center-tab': id => { ctx.ui.centerTab = id; ctx.render(); },
    'view-version': id => { getVersion(ctx.data, id); ctx.ui.versionId = id; ctx.ui.compareVersionId = ''; ctx.ui.versionLimit = 30; ctx.render(); },
    'close-version': () => { ctx.ui.versionId = ''; ctx.render(); },
    'more-version-records': () => { ctx.ui.versionLimit += 30; ctx.render(); },
    'confirm-restore-version': () => persistVersion(ctx, ctx.ui.modal.id),
    'confirm-delete-version': () => {
      ctx.commitWorkspace(deleteVersion(ctx.data, ctx.ui.modal.id));
      ctx.versionInventories.delete(ctx.ui.modal.id);
      ctx.ui.versionId = '';
      ctx.closeModal(true);
    },
    'download-version-manifest': id => {
      const v = getVersion(ctx.data, id);
      download(`dataset-v${v.number}-manifest.json`, JSON.stringify(versionManifest(v), null, 2));
    },
    'download-version-package': id => downloadVersion(ctx, id),
    'attach-version-directory': id => {
      getVersion(ctx.data, id);
      ctx.ui.attachVersionId = id;
      document.querySelector('#version-directory-picker').click();
    },
  };
}
export async function downloadVersion(ctx, id) {
  if (ctx.ui.versionBusy) throw new Error('正在处理版本，请稍后。');
  const version = getVersion(ctx.data, id);
  ctx.ui.versionBusy = true; ctx.render();
  try {
    const blob = await buildVersionPackage(version, ctx.versionInventories.get(id) || ctx.inventories.get(version.dataset.id));
    download(`dataset-v${version.number}-${version.id.slice(-8)}.zip`, blob, 'application/zip');
    if (ctx.ui.modal?.kind === 'version-download') ctx.ui.modal = null;
    ctx.notify('已生成该版本的完整数据包，解压后可选择目录登记。');
  } finally { ctx.ui.versionBusy = false; ctx.render(); }
}
export async function attachVersionFiles(ctx, event) {
  const files = [...event.target.files];
  event.target.value = '';
  if (!files.length) return;
  if (ctx.ui.versionBusy) { ctx.showError(new Error('正在处理版本，请稍后。')); return; }
  const id = ctx.ui.attachVersionId;
  ctx.ui.versionBusy = true; ctx.render();
  try {
    const version = getVersion(ctx.data, id), pending = await readImport(files, true);
    // Use the historical snapshot for export; never merge the selected manifest into the live dataset.
    await buildVersionPackage(version, pending.inventory);
    getVersion(ctx.data, id);
    ctx.versionInventories.set(id, pending.inventory);
    if (ctx.ui.modal?.kind === 'version-download') ctx.ui.modal = null;
    ctx.notify('原目录内容与此版本一致，可以下载数据包。当前元数据未修改。');
  } catch (error) { ctx.notify(error.message, true); }
  finally { ctx.ui.versionBusy = false; ctx.render(); }
}
