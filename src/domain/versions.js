import { parseManifest, toManifest } from './import.js';
import { validateDataset } from './dataset-validation.js';

export const MAX_VERSIONS = 100;
export function datasetVersions(workspace, datasetId) {
  return workspace.versions.filter(v => v.dataset.id === datasetId).sort((a, b) => b.number - a.number);
}
export function getVersion(workspace, id) {
  const version = workspace.versions.find(v => v.id === id);
  if (!version) throw new Error('版本不存在或已删除。');
  return version;
}
export function versionPaths(dataset) {
  return [...new Set(dataset.episodes.flatMap(e => Object.values(e.files).map(f => f.path)).filter(Boolean))].sort();
}
/** Static blockers only.
 * Actual availability, size and file bytes still require verification.
 */
export function versionPackageIssue(version) {
  const paths = versionPaths(version.dataset);
  if (version.dataset.episodes.some(e => Object.values(e.files).some(f => !f.path)) || !paths.length) {
    return '该版本有未填写的文件路径，不能下载完整数据集。可以下载版本清单。';
  }
  const fingerprints = new Set(version.fingerprints.map(f => f.path));
  if (paths.some(path => !fingerprints.has(path))) {
    return '保存此版本时部分文件未关联或超过 128 MB，缺少文件指纹。可下载版本清单；关联完整目录后另存当前版本。';
  }
  return '';
}
export function validateVersions(versions) {
  if (!Array.isArray(versions) || versions.length > MAX_VERSIONS) throw new Error('版本存档无效或超过 100 个版本。');
  const ids = new Set(), numbers = new Set();
  for (const v of versions) {
    if (!v || typeof v.id !== 'string' || !/^V-[\w-]+$/.test(v.id) || ids.has(v.id) ||
      !Number.isSafeInteger(v.number) || v.number < 1 || typeof v.createdAt !== 'string' || !Number.isFinite(Date.parse(v.createdAt)) ||
      typeof v.author !== 'string' || !v.author || v.author.length > 40 ||
      !['manual', 'before-restore'].includes(v.kind) || typeof v.restoredFrom !== 'string' ||
      !Array.isArray(v.fingerprints)) throw new Error('版本记录结构无效。');
    validateVersionAnnotation(v.title ?? '', v.note ?? '');
    validateDataset(v.dataset);
    const key = JSON.stringify([v.dataset.id, v.number]);
    if (numbers.has(key)) throw new Error('同一数据集存在重复版本号。');
    numbers.add(key); ids.add(v.id);
    const paths = new Set(versionPaths(v.dataset)), seen = new Set();
    for (const f of v.fingerprints) {
      if (!f || !paths.has(f.path) || seen.has(f.path) || !Number.isSafeInteger(f.size) || f.size <= 0 ||
        !/^[a-f0-9]{64}$/.test(f.sha256)) throw new Error('版本文件指纹无效。');
      seen.add(f.path);
    }
  }
  return versions;
}
/** Snapshot the entire dataset; selection and quality filters never change the saved scope. */
export function saveDatasetVersion(workspace, { datasetId, id, at, fingerprints = [], kind = 'manual', restoredFrom = '' }) {
  if (workspace.versions.length >= MAX_VERSIONS) throw new Error('最多保留 100 个版本，请先下载备份并删除不再需要的版本。');
  const dataset = workspace.datasets.find(d => d.id === datasetId);
  if (!dataset) throw new Error('数据集不存在。');
  const number = Math.max(dataset.versionSequence || 0, ...datasetVersions(workspace, datasetId).map(v => v.number)) + 1;
  const version = structuredClone({ id, number, createdAt: at, author: workspace.profile.displayName, kind, restoredFrom, dataset, fingerprints });
  const versions = [...workspace.versions, version];
  validateVersions(versions);
  return { ...workspace, versions, datasets: workspace.datasets.map(d => d.id === datasetId ? { ...d, versionSequence: number } : d) };
}
/** The checkpoint and restoration must be persisted in one atomic workspace commit. */
export function restoreDatasetVersion(workspace, { id, checkpointId, at, fingerprints = [] }) {
  const version = getVersion(workspace, id), datasetId = version.dataset.id;
  const current = workspace.datasets.find(d => d.id === datasetId);
  if (!current) throw new Error('此数据集登记已移除，请下载版本清单后重新登记。');
  if (workspace.tasks.some(t => t.dataset.id === datasetId && ['queued', 'running'].includes(t.status))) {
    throw new Error('该数据集有待执行或执行中的整理任务，请先完成任务再恢复。');
  }
  const next = saveDatasetVersion(workspace, { datasetId, id: checkpointId, at, fingerprints, kind: 'before-restore', restoredFrom: id });
  const parsed = parseManifest(toManifest(version.dataset));
  const episodes = parsed.episodes.map((e, i) => {
    const old = version.dataset.episodes[i], live = current.episodes.find(x => x.id === e.id);
    return { ...e, revision: Math.max(old.revision, live?.revision || 0) + 1,
      audit: [...(live?.audit || []), { at, reason: `恢复数据集 v${version.number}`, before: { description: live?.description || '', tags: live?.tags || [] }, after: { description: e.description, tags: e.tags } }].slice(-20) };
  });
  return { ...next, activeDatasetId: datasetId, datasets: next.datasets.map(d => d.id === datasetId ? { ...parsed, episodes, versionSequence: d.versionSequence } : d) };
}
export function deleteVersion(workspace, id) {
  getVersion(workspace, id);
  return { ...workspace, versions: workspace.versions.filter(v => v.id !== id) };
}
export function versionManifest(version) {
  const manifest = toManifest(version.dataset);
  // A downloaded snapshot can be registered alongside its original dataset.
  return { ...manifest, id: `${manifest.id.slice(0, 55)}-v${version.number}-${version.id.slice(-12)}`, name: `${manifest.name.slice(0, 100)} · v${version.number}` };
}

export function validateVersionAnnotation(title, note) {
  if (typeof title !== 'string' || title.length > 80 || typeof note !== 'string' || note.length > 1000) {
    throw new Error('版本名称最多80字，备注最多1000字。');
  }
}
/** Labels are editable; frozen dataset content and creation identity remain unchanged. */
export function annotateVersion(workspace, id, { title, note }) {
  getVersion(workspace, id);
  validateVersionAnnotation(title, note);
  return { ...workspace, versions: workspace.versions.map(v => v.id === id ? { ...v, title: title.trim(), note: note.trim() } : v) };
}
