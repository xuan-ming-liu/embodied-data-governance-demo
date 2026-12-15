import { compareDatasets } from '../domain/version-diff.js';
import { esc } from './components.js';
const names = { description: '任务说明', tags: '标签', excludedReason: '排除决定', files: '文件引用', taskType: '任务类型', robot: '机器人', scene: '场景', capturedAt: '采集时间', duration: '时长', timestamps: '时间戳', cameras: '相机声明', joints: '状态采样', signal: '采样定义' };
const value = x => esc(typeof x === 'string' ? x || '（空）' : JSON.stringify(x) ?? '未声明');
export function datasetDiffView(before, after, limit = 30) {
  const d = compareDatasets(before, after);
  return `<section class="pad"><h3>变化摘要</h3><p>新增 ${d.added.length} 条 · 移除 ${d.removed.length} 条 · 修改 ${d.changed.length} 条${d.nameChanged ? ' · 数据集名称变化' : ''}</p><p class="muted">方向：比较基准 → 目标版本。仅比较声明的元数据与文件引用，不判断媒体字节是否变化；检查报告和修订计数不计入差异。</p>
    ${d.nameChanged ? `<p>数据集名称：${esc(before.name)} → ${esc(after.name)}</p>` : ''}
    ${d.added.length ? `<details><summary>新增轨迹（${d.added.length}）</summary><p>${d.added.map(esc).join('、')}</p></details>` : ''}
    ${d.removed.length ? `<details><summary>移除轨迹（${d.removed.length}）</summary><p>${d.removed.map(esc).join('、')}</p></details>` : ''}
    ${d.changed.slice(0, limit).map(r => `<details><summary>${esc(r.id)} · ${r.fields.map(k => names[k] || esc(k)).join('、')}</summary>${r.fields.map(k => `<h4>${names[k] || esc(k)}</h4><div class="diff-values"><div><strong>比较基准</strong><pre>${value(r.before[k])}</pre></div><div><strong>目标版本</strong><pre>${value(r.after[k])}</pre></div></div>`).join('')}</details>`).join('')}
    ${d.changed.length > limit ? `<p class="muted">此处预览前${limit}条修改；在版本详情下方“加载更多”可展开更多。</p>` : ''}</section>`;
}
