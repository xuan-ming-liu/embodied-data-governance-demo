import { summarize } from '../domain/quality.js';
import { heading, button, esc, tag, stat, duration, empty } from './components.js';
import { icon } from './icons.js';

function datasetCard(dataset, active, canRemove) {
  const summary = summarize(dataset.episodes);
  const isSample = dataset.episodes.every(episode => episode.sourceKind === 'sample');
  const hasLocalEvidence = dataset.episodes.some(episode => episode.sourceKind === 'local');
  const source = isSample ? '模拟数据' : hasLocalEvidence ? '本地文件' : '元数据清单';
  const other = summary.total - summary.pass - summary.fail;
  return `<article class="dataset-card ${active ? 'is-active' : ''}" data-dataset-id="${esc(dataset.id)}">
    <div class="dataset-card-top">
      <span class="dataset-icon">${icon('dataset')}</span>
      ${tag(source, isSample ? 'amber' : 'blue')}
      ${active ? tag('当前数据集', 'green') : ''}
    </div>
    <h3>${esc(dataset.name)}</h3><p class="dataset-id">${esc(dataset.id)}</p>
    <div class="dataset-card-metrics">
      <span><strong>${summary.total}</strong> 条轨迹</span><span>${duration(summary.duration)}</span>
    </div>
    <div class="quality-bar" aria-label="通过 ${summary.pass} 条，异常 ${summary.fail} 条，其他 ${other} 条">
      <i class="pass" style="width:${summary.pass / summary.total * 100}%"></i>
      <i class="fail" style="width:${summary.fail / summary.total * 100}%"></i>
    </div>
    <div class="dataset-quality"><span>通过 ${summary.pass}</span><span>异常 ${summary.fail}</span><span>待检查 / 核验 ${other}</span></div>
    <p class="dataset-note">${isSample ? '内置元数据与采样，无真实相机视频。' : '文件只在当前页面关联；刷新后可重新选择目录。'}</p>
    <div class="dataset-card-actions">
      ${button('打开目录', 'switch-dataset', { id: dataset.id, primary: true })}
      ${button('版本历史', 'dataset-versions', { id: dataset.id, subtle: true })}
      ${button('移除登记', 'remove-dataset', { id: dataset.id, subtle: true, disabled: !canRemove })}
    </div>
  </article>`;
}

export function datasetsView(state, ui) {
  const query = ui.datasetQuery.trim().toLowerCase();
  const rows = state.datasets.filter(dataset => `${dataset.id} ${dataset.name}`.toLowerCase().includes(query));
  const episodes = state.datasets.flatMap(dataset => dataset.episodes);
  const summary = summarize(episodes);
  const cards = rows.map(dataset => datasetCard(dataset, dataset.id === state.activeDatasetId, state.datasets.length > 1));
  return heading('DATA WORKSPACE', '数据集', '登记已有数据，按批次组织资产。原始文件始终保留在你的设备上。', button('登记数据集', 'import', { primary: true })) + `
    <div class="workspace-intro">
      <div><span class="intro-kicker">从数据到可追溯的产出</span><h2>让每段轨迹，都有清晰的来源与状态</h2><p>登记数据集 → 核对轨迹与质量 → 整理清单与追溯来源</p></div>
      <div class="intro-badge">${icon('dataset')}<span>浏览器工作区<br><strong>数据不上传</strong></span></div>
    </div>
    <div class="stats">
      ${stat('数据集', state.datasets.length, '按独立来源组织')}
      ${stat('轨迹总数', episodes.length, '跨数据集汇总')}
      ${stat('发现问题', summary.fail, '当前报告中的异常轨迹')}
      ${stat('总时长', (summary.duration / 60).toFixed(1) + ' 分', '按元数据汇总')}
    </div>
    <section class="panel">
      <div class="panel-heading">
        <h2>我的数据集 <span class="count">${rows.length}</span></h2>
        <form id="dataset-search" class="compact-search">
          <input name="query" aria-label="搜索数据集" placeholder="搜索名称或数据集 ID" value="${esc(ui.datasetQuery)}">
          <button class="button" type="submit">搜索</button>
        </form>
      </div>
      <div class="dataset-grid">${cards.join('') || empty('没有匹配的数据集', '修改搜索条件后重试。')}</div>
    </section>
    <section class="boundary-note"><strong>清楚区分证据与结论</strong><span>文件存在、元数据规则通过与适合训练是不同判断。平台不生成缺失视频，不自动判定动作正确。</span></section>`;
}
