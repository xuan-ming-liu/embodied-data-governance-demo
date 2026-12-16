import { sampleDataset } from '../../data/sample.js';
import { addDataset, switchDataset, removeDataset, restoreWorkspaceMetadata } from '../../domain/workspace.js';
import { toManifest, reattachDataset } from '../../domain/import.js';
import { checkEpisode } from '../../domain/quality.js';
import { readImport, download } from '../../services/files.js';
import { clearDatasetScope } from '../ui-state.js';
import { currentRows } from './catalog.js';
import { attachmentResult } from '../../domain/file-summary.js';

export function datasetActions(ctx) {
  const {ui} = ctx;
  return {
    'dismiss-attachment': () => { ui.attachmentResult = null; ctx.render(); },
    datasets: () => ctx.navigate('datasets'),
    'switch-dataset': id => {
      if (ctx.writable) {
        ctx.commitWorkspace(switchDataset(ctx.data, id));
      } else {
        ctx.data = switchDataset(ctx.data, id);
      }
      clearDatasetScope(ui);
      ctx.navigate('catalog');
    },
    'confirm-remove-dataset': () => {
      const id = ui.modal.id;
      ctx.commitWorkspace(removeDataset(ctx.data, id));
      ctx.inventories.delete(id);
      clearDatasetScope(ui);
      ctx.closeModal(true);
      ctx.navigate('datasets');
      ctx.notify('已移除本机登记，原始文件与已完成任务快照保留。');
      ctx.render();
    },
    'pick-manifest': () => {
      ui.importMode = 'register';
      document.querySelector('#manifest-picker').click();
    },
    'pick-directory': () => {
      ui.importMode = 'register';
      document.querySelector('#directory-picker').click();
    },
    'reattach': () => {
      ui.importMode = 'attach';
      document.querySelector('#directory-picker').click();
    },
    'pick-backup': () => {
      ui.importMode = 'restore';
      document.querySelector('#manifest-picker').click();
    },
    'confirm-import': () => {
      const pending = ui.pendingImport;
      if (!pending) {
        throw new Error('没有待登记的数据。');
      }
      const dataset = {
        ...pending.dataset,
        episodes: pending.dataset.episodes.map(e => ({
          ...e,
          report: checkEpisode(e, ctx.now())
        }))
      };
      ctx.commitWorkspace(addDataset(ctx.data, dataset));
      ctx.inventories.set(dataset.id, pending.inventory);
      clearDatasetScope(ui);
      ctx.closeModal(true);
      ctx.navigate('catalog');
      ctx.notify(`已新增数据集，登记 ${dataset.episodes.length} 条轨迹。其他数据集保留。`);
      ctx.render();
    },
    'download-template': () => {
      const d = sampleDataset();
      download('manifest.json', JSON.stringify(toManifest({
        ...d,
        id: 'my-dataset',
        name: '我的抓取数据',
        episodes: [d.episodes[0]]
      }), null, 2));
    },
    'export-dataset': () => download('manifest.json', JSON.stringify(toManifest(ctx.state.dataset), null, 2)),
    'export-filtered': () => download('manifest.json', JSON.stringify(toManifest({
      ...ctx.state.dataset,
      episodes: currentRows(ctx)
    }), null, 2)),
    backup: () => download('workspace-backup.json', ctx.repository.raw()),
    'confirm-reset': () => {
      if (!ctx.writable || ctx.busyTask) {
        throw new Error('只读标签页或任务执行中不能重置。');
      }
      ctx.data = ctx.repository.reset(ctx.now());
      ctx.storageError = '';
      ctx.inventories.clear();
      ctx.versionInventories.clear();
      clearDatasetScope(ui);
      ctx.closeModal(true);
      ctx.navigate('datasets');
    },
  };
}
/** Capture the selected dataset before asynchronous file I/O, then revalidate before committing. */
export async function importFiles(ctx, event, isDirectory) {
  const files = [...event.target.files];
  if (!files.length) {
    return;
  }
  // A rejected concurrent request must not clear the first request's in-flight flag.
  if (ctx.ui.importing) {
    ctx.showError(new Error('已有文件正在读取。'));
    event.target.value = '';
    return;
  }
  const mode = ctx.ui.importMode, datasetId = ctx.data.activeDatasetId;
  try {
    ctx.assertWritable();
    ctx.ui.importing = true;
    if (mode === 'restore') {
      const file = files[0];
      if (file.size > 4 * 1024 * 1024) {
        throw new Error('备份超过 4 MB。');
      }
      const raw = JSON.parse(await file.text());
      if (ctx.busyTask) {
        throw new Error('任务执行中不能恢复备份。');
      }
      ctx.commitWorkspace(restoreWorkspaceMetadata(raw, ctx.data));
      ctx.inventories.clear();
      ctx.versionInventories.clear();
      clearDatasetScope(ctx.ui);
      ctx.closeModal(true);
      ctx.navigate('datasets');
      ctx.notify('已恢复备份中的数据集元数据，当前任务历史保留。文件需重新关联并检查。');
      ctx.render();
      return;
    }
    const pending = await readImport(files, isDirectory);
    if (mode === 'attach') {
      if (ctx.data.activeDatasetId !== datasetId) {
        throw new Error('读取期间数据集已切换，请重新选择目录。');
      }
      const before = ctx.state.dataset;
      const dataset = reattachDataset(before, pending.dataset);
      const result = attachmentResult(before, dataset);
      ctx.commit({ ...ctx.state, dataset });
      ctx.inventories.set(datasetId, pending.inventory);
      ctx.ui.attachmentResult = result;
      ctx.closeModal(true);
      ctx.notify(`目录已关联：来源信息更新 ${result.changed.length} / ${result.total} 条。请复查变化的轨迹，人工修改已保留。`);
      ctx.render();
    } else {
      ctx.ui.pendingImport = pending;
      ctx.openModal('confirm-import');
    }
  } catch (error) {
    ctx.showError(error);
  } finally {
    ctx.ui.importing = false;
    event.target.value = '';
  }
}
