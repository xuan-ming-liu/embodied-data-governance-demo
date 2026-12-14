import { versionPaths, versionManifest } from '../domain/versions.js';
import { zipBlob } from './zip.js';
export const MAX_PACKAGE_BYTES = 128 * 1024 * 1024;
const encode = value => new TextEncoder().encode(JSON.stringify(value, null, 2));
const digest = async bytes => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(n => n.toString(16).padStart(2, '0')).join('');

/** Missing media never blocks metadata snapshots. Only fingerprint bytes actually read. */
export async function fingerprintFiles(dataset, inventory) {
  const files = versionPaths(dataset).map(path => ({ path, file: inventory?.get(path) })).filter(x => x.file?.size > 0);
  if (files.reduce((n, x) => n + x.file.size, 0) > MAX_PACKAGE_BYTES) return [];
  const result = [];
  for (const { path, file } of files) {
    result.push({ path, size: file.size, sha256: await digest(await file.arrayBuffer()) });
  }
  return result;
}

/** Verify content, not timestamps, before exporting bytes under a historical version label. */
export async function buildVersionPackage(version, inventory) {
  const paths = versionPaths(version.dataset), fingerprints = new Map(version.fingerprints.map(f => [f.path, f]));
  if (version.dataset.episodes.some(e => Object.values(e.files).some(f => !f.path)) || !paths.length) {
    throw new Error('该版本有未填写的文件路径，不能下载完整数据集。可以下载版本清单。');
  }
  if (paths.some(path => !fingerprints.has(path))) {
    throw new Error('保存此版本时部分文件未关联或超过 128 MB，缺少文件指纹。可下载版本清单；关联完整目录后另存当前版本。');
  }
  const missing = paths.filter(path => !inventory?.has(path));
  if (missing.length) throw new Error(`需要关联此版本的原目录：缺少 ${missing.length} 个文件（${missing[0]}）。`);
  if (paths.reduce((n, p) => n + inventory.get(p).size, 0) > MAX_PACKAGE_BYTES) throw new Error('当前前端完整数据包上限为 128 MB，可改为下载版本清单。');
  const entries = [];
  for (const path of paths) {
    const file = inventory.get(path), fingerprint = fingerprints.get(path);
    if (file.size !== fingerprint.size) throw new Error(`文件与保存版本时不一致：${path}。未生成数据包。`);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (await digest(bytes) !== fingerprint.sha256) throw new Error(`文件内容与保存版本时不一致：${path}。未生成数据包。`);
    entries.push({ name: `files/${path}`, bytes });
  }
  const manifest = versionManifest(version);
  for (const e of manifest.episodes) {
    for (const file of Object.values(e.files)) file.path = `files/${file.path}`;
  }
  entries.unshift({ name: 'manifest.json', bytes: encode(manifest) }, { name: 'version.json', bytes: encode({
    versionId: version.id, number: version.number, savedAt: version.createdAt, author: version.author,
    sourceDatasetId: version.dataset.id, fingerprints: version.fingerprints,
    episodes: version.dataset.episodes.map(e => ({ id: e.id, revision: e.revision, excludedReason: e.excludedReason }))
  }) });
  return zipBlob(entries);
}
