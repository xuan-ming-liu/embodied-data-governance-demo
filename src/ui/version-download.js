import { versionPaths, versionPackageIssue } from '../domain/versions.js';
import { button, esc } from './components.js';

/** Shared wording keeps detail and download dialog aligned with the package contract. */
export function versionDownloadView(version, busy = false, compact = false) {
  const total = versionPaths(version.dataset).length;
  const issue = versionPackageIssue(version);
  return `<div class="version-downloads ${compact ? 'compact' : ''}">
    <section><h3>元数据清单</h3><p>说明、标签、排除决定和原文件路径。不含视频、状态或动作文件。</p><small>可单独登记；预览原媒体需要关联文件。</small>${button('仅下载版本清单', 'download-version-manifest', { id: version.id })}</section>
    <section><h3>完整数据包 ZIP</h3><p>版本清单、来源记录及全部引用文件，解压后可重新登记使用。包含已标记排除的记录与文件。</p><small>已记录 ${version.fingerprints.length} / ${total} 个文件指纹；下载时重新核验原文件，上限 128 MB。</small>${issue ? `<p class="notice amber" role="note">${esc(issue)}</p>` : ''}<div class="actions">${button('下载数据集 ZIP', 'download-version-package', { primary: true, id: version.id, disabled: busy || Boolean(issue) })}${button(compact ? '关联原目录' : '关联此版本原目录', 'attach-version-directory', { id: version.id, disabled: busy || Boolean(issue) })}</div></section>
  </div>`;
}
