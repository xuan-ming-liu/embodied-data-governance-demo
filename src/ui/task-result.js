import { button, duration, esc } from './components.js';

/** Downloads describe the committed output, never the live dataset or a prospective plan. */
export function taskResultView(task, state) {
  if (task.status !== 'completed' || !task.output) return '';
  const output = task.output;
  return `<section class="panel task-delivery" aria-labelledby="delivery-title">
    <div class="delivery-heading"><div><span class="eyebrow">RESULT READY</span><h2 id="delivery-title">整理完成，清单已生成</h2><p>输入 ${task.input.length} 条 → 保留 ${output.episodes.length} 条 / 排除 ${output.excluded.length} 条 · 保留时长 ${duration(output.duration)}</p></div>${button('下载 JSONL', 'download-output', { primary: true, id: task.id })}</div>
    <p class="muted">episodes.jsonl 只包含保留记录的元数据、原文件路径和来源版本，不含视频文件。JSONL 是整理输出；网页登记数据仍需 manifest.json。</p>
    <div class="delivery-files"><div><strong>排除清单</strong><p>核对未进入产出的轨迹与具体原因。</p>${button('下载排除清单', 'download-exclusions', { id: task.id })}</div><div><strong>来源记录</strong><p>核对输入版本、文件引用与处理配置。</p>${button('下载来源记录', 'download-provenance', { id: task.id })}</div></div>
    <div class="delivery-footnote"><span>产出标识：<code>${esc(output.version)}</code><br>此任务未替换当前数据，也未自动保存数据集版本。</span>${state.datasets.some(d => d.id === task.dataset.id) ? button('查看该数据集版本', 'dataset-versions', { id: task.dataset.id }) : ''}</div>
  </section>`;
}
