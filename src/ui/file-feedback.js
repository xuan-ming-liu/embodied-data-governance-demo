import { summarizeFiles } from '../domain/file-summary.js';
import { button, esc, stat } from './components.js';
const labels = { missing:'目录中未找到', empty:'空文件（0 字节）', unverified:'未关联目录，尚未核验', unassigned:'未填写路径' };

export function fileSummaryView(dataset) {
  const summary = summarizeFiles(dataset);
  return `<div class="file-summary" aria-label="文件核验摘要">${stat('已找到文件', summary.found, '非空文件，仅确认存在')}${stat('缺失 / 空文件', summary.missing, '按清单引用路径核对')}${stat('未核验文件', summary.unverified, '需关联原目录')}</div>
    <p class="muted">引用 ${summary.referenced} 个不同文件路径 · 未填写路径 ${summary.unassigned} 项 · 需关注 ${summary.affectedIds.length} 条轨迹。共享文件按路径去重，未引用文件不计入。</p>
    ${summary.problems.length ? `<details class="file-problems"><summary>查看文件问题与所属轨迹（${summary.problems.length} 项）</summary><div class="table-scroll review-table" tabindex="0" role="region" aria-label="文件问题明细"><table><thead><tr><th>路径 / 状态</th><th>轨迹 / 字段</th></tr></thead><tbody>${summary.problems.map(f => `<tr><td>${esc(f.path || '未填写路径')}<small>${labels[f.status]}</small></td><td>${f.references.map(r => `${esc(r.episodeId)} · files.${r.key}.path`).join('<br>')}</td></tr>`).join('')}</tbody></table></div></details>` : ''}
    <div class="notice">时长、时间戳、帧数和状态采样来自清单声明；文件存在不代表可解码，也不代表动作正确。当前网页不解析状态／动作文件内部内容。</div>`;
}

export function attachmentFeedbackView(dataset, ui) {
  const result = ui.attachmentResult;
  if (!result || result.datasetId !== dataset.id) return '';
  return `<section class="notice attachment-feedback" aria-label="最近一次目录关联"><div><strong>最近一次目录关联：来源信息更新 ${result.changed.length} / ${result.total} 条</strong><p>找到 ${result.files.found} 个文件，缺失或为空 ${result.files.missing} 个，未填写路径 ${result.files.unassigned} 项。人工说明、标签与排除决定已保留。</p><details><summary>查看关联变化</summary><p>来源变化后原检查结论需要复查。按路径、大小、修改时间和清单字段比较，不进行媒体内容比对；历史版本和任务快照不改写。</p>${result.changed.length ? `<div class="attachment-records">${result.changed.map(e => `<span>${esc(e.id)} · m${e.before} → m${e.after}</span>`).join('')}</div>` : '<p>来源信息与上次关联一致；已有待复查或未检查状态仍需检查。</p>'}</details></div>${button('收起关联结果', 'dismiss-attachment', { subtle:true })}</section>`;
}
