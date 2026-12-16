import { filterEpisodes } from '../domain/episodes.js';
import { planOutput, PRESETS } from '../domain/tasks.js';
import { esc, button, duration, tag } from './components.js';

/** Present the same selection and plan consumed by createTask, without changing either. */
export function taskCreationDialog(state, ui) {
  const input = state.dataset.episodes.filter(e => ui.selected.has(e.id));
  const plan = planOutput(input);
  const excluded = new Map(plan.excluded.map(e => [e.id, e.reasons]));
  const visible = new Set(filterEpisodes(state.dataset.episodes, ui.filters).map(e => e.id));
  const hidden = input.filter(e => !visible.has(e.id)).length;
  return {
    title: '创建整理任务', form: 'task-form',
    content: `<p class="workflow-intro">将选中轨迹整理为使用清单，保留每条记录的来源和排除依据。</p>
      <h3 class="form-section-title">1. 确认数据范围</h3>
      <p class="task-scope"><strong>${esc(state.dataset.name)}</strong><small>${esc(state.dataset.id)} · 输入总时长 ${duration(input.reduce((sum, e) => sum + e.duration, 0))}</small></p>
      <div class="task-preview"><div><small>输入快照</small><strong>${input.length} 条</strong></div><div><small>预计保留</small><strong>${plan.kept.length} 条</strong></div><div><small>预计排除</small><strong>${plan.excluded.length} 条</strong></div></div>
      ${hidden ? `<div class="notice amber" role="note">其中 ${hidden} 条不在目录当前筛选结果中，也会进入本任务。若只处理筛选结果，请取消后清空勾选，再选择筛选结果。</div>` : ''}
      <details class="input-review"><summary>核对输入记录与排除原因（${input.length} 条）</summary><div class="table-scroll review-table" tabindex="0" role="region" aria-label="任务输入明细"><table><thead><tr><th>轨迹 / 版本</th><th>预计处理</th><th>依据</th></tr></thead><tbody>${input.map(e => `<tr><td>${esc(e.id)}<small>m${e.revision}</small></td><td>${tag(excluded.has(e.id) ? '排除' : '保留', excluded.has(e.id) ? 'amber' : 'green')}</td><td>${esc(excluded.has(e.id) ? excluded.get(e.id).join('；') : '当前规则通过，未人工排除')}</td></tr>`).join('')}</tbody></table></div></details>
      <h3 class="form-section-title">2. 选择整理方式</h3>
      <fieldset class="preset-options"><legend>选择处理方式</legend>${Object.entries(PRESETS).map(([key, preset]) => `<label class="preset-option"><input type="radio" name="preset" value="${key}" ${key === 'standardize' ? 'checked' : ''}><span><strong>${esc(preset.name)}</strong><small>${esc(preset.description)}</small></span></label>`).join('')}</fieldset>
      <div class="notice">生成 Episode Manifest v1（JSONL）清单、排除清单和来源记录。输出引用原文件，不复制或转码视频；原数据集仍保留全部记录。规则通过不等于适合训练。</div>
      <h3 class="form-section-title">3. 设置任务</h3>
      <label>任务名称<input name="name" required maxlength="100" value="${esc(state.dataset.name)}整理"></label><label>产出标识<input name="slug" required pattern="[a-z0-9][a-z0-9-]{0,60}" value="grasp-clean" maxlength="61"></label>
      <p class="muted">创建后先进入待执行状态，点击“开始执行”才生成结果。保存数据集版本可在任务中心单独完成。</p>
      ${!plan.kept.length ? '<div class="notice red">没有可保留的记录，请先完成检查与必要处理。</div>' : ''}
      <label class="check-label"><input type="checkbox" name="confirmed" required>确认输入范围及排除决定，提交后冻结快照。</label>`,
    footer: button('取消', 'close-modal') + `<button type="submit" class="button primary" ${!plan.kept.length ? 'disabled' : ''}>创建任务</button>`
  };
}
