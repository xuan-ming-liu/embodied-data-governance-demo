import { versionDownloadView } from './version-download.js';
import { datasetDiffView } from './version-diff.js';
import { datasetVersions, versionPaths } from '../domain/versions.js';
import { heading, button, link, esc, tag, date, duration, empty, qualityTag } from './components.js';

function versionDetail(version, ui, registered, state) {
  const d = version.dataset;
  const candidates = datasetVersions(state, d.id).filter(v => v.id !== version.id);
  const current = state.datasets.find(x => x.id === d.id);
  const baseline = candidates.find(v => v.id === ui.compareVersionId)?.dataset || current || candidates[0]?.dataset;
  const comparison = baseline ? `<form id="version-compare-form" class="pad actions"><label>比较基准<select name="baseline">${current ? '<option value="">当前数据</option>' : ''}${candidates.map(v => `<option value="${esc(v.id)}" ${ui.compareVersionId === v.id ? 'selected' : ''}>v${v.number} ${esc(v.title || '')}</option>`).join('')}</select></label><button class="button" type="submit">比较版本</button></form>${datasetDiffView(baseline, d, ui.versionLimit)}` : '<p class="pad muted">没有同数据集的其他版本可比较。</p>';
  return `<section class="panel version-detail"><div class="panel-heading"><div><h2>v${version.number} · ${esc(version.title || "历史快照")}</h2><p class="muted">${esc(d.name)} · ${date(version.createdAt)} · ${esc(version.author)}</p></div>${button('返回版本列表', 'close-version')}</div>
    <div class="version-summary"><strong>${d.episodes.length} 条轨迹</strong><span>${duration(d.episodes.reduce((n, e) => n + e.duration, 0))}</span><span>人工排除 ${d.episodes.filter(e => e.excludedReason).length} 条</span>${tag('只读快照', 'blue')}</div>
    <p class="pad">${esc(version.note || "暂无版本备注")}</p><div class="version-actions actions">${button("名称与备注", "version-annotation", { id: version.id })}${button('恢复为当前数据', 'restore-version', { id: version.id, disabled: !registered || ui.versionBusy })}</div>
    <p class="version-help">报告展示保存时的结论。恢复会自动保存恢复前状态，并将恢复的数据标为待检查。完整数据包需要原文件与保存时的 SHA-256 指纹一致；本页不会改写历史版本。</p>
    ${versionDownloadView(version, ui.versionBusy)}
    ${comparison}<div class="table-scroll"><table><thead><tr><th>轨迹 / 元数据版本</th><th>任务说明与标签</th><th>历史质量</th><th>使用决定</th></tr></thead><tbody>${d.episodes.slice(0, ui.versionLimit).map(e => `<tr><td>${esc(e.id)}<small>m${e.revision}</small></td><td class="version-description">${esc(e.description || '未填写')}<small>${esc(e.tags.join(' · ') || '无标签')}</small><details><summary>文件引用</summary>${Object.entries(e.files).map(([key, file]) => `<small>${esc(key)}：${esc(file.path || '未填写')}</small>`).join('')}</details></td><td>${qualityTag(e)}</td><td>${e.excludedReason ? esc(e.excludedReason) : '未人工排除'}</td></tr>`).join('')}</tbody></table></div>
    <div class="table-footer"><span>显示 ${Math.min(ui.versionLimit, d.episodes.length)} / ${d.episodes.length} 条</span>${d.episodes.length > ui.versionLimit ? button('加载更多', 'more-version-records') : ''}</div></section>`;
}

export function taskCenterView(state, ui, history) {
  const groups = new Map(state.datasets.map(d => [d.id, { id: d.id, name: d.name, registered: true }]));
  for (const v of [...state.versions].reverse()) if (!groups.has(v.dataset.id)) groups.set(v.dataset.id, { ...v.dataset, registered: false });
  const selectedId = groups.has(ui.versionDatasetId) ? ui.versionDatasetId : state.activeDatasetId;
  const selected = groups.get(selectedId), versions = datasetVersions(state, selectedId);
  const focused = versions.find(v => v.id === ui.versionId);
  const current = state.datasets.find(d => d.id === selectedId);
  return heading('TASK CENTER', '任务中心', '直接保存整个数据集；按数据集独立查看、恢复和下载历史版本。',
    ui.centerTab === 'versions' ? button(ui.versionBusy ? '正在处理…' : '保存当前版本', 'save-version', { primary: true, id: selectedId, disabled: ui.versionBusy || !selected.registered }) : '') +
    `<div class="center-tabs tabs">${[['versions', '数据集版本'], ['history', '处理记录']].map(([key, label]) => `<button type="button" class="tab ${ui.centerTab === key ? 'active' : ''}" data-action="center-tab" data-id="${key}" aria-pressed="${ui.centerTab === key}">${label}</button>`).join('')}</div>` +
    (ui.centerTab === 'history' ? '<p class="center-caption">处理记录保存每次整理的输入、配置和结果。整理输出只包含符合条件的记录，不会自动替换当前数据或保存整个数据集版本。</p>' + history : `<div class="version-layout"><aside class="panel version-groups"><h2>按数据集查看</h2>${[...groups.values()].map(d => `<button type="button" class="version-group ${selectedId === d.id ? 'active' : ''}" data-action="version-dataset" data-id="${esc(d.id)}" aria-pressed="${selectedId === d.id}"><strong>${esc(d.name)}</strong><span>${datasetVersions(state, d.id).length} 个版本${d.registered ? '' : ' · 已移除登记'}</span></button>`).join('')}</aside><div class="version-main">
      <div class="version-heading"><h2>${esc(selected.name)}</h2><p>保存整个数据集，包含说明、标签、排除决定与文件引用，不受目录筛选和勾选影响。</p></div>
      ${current ? `<section class="panel current-dataset"><div><span class="eyebrow">CURRENT DATA</span><h3>当前数据 · ${current.episodes.length} 条</h3><p>目录中的可编辑数据。保存当前版本会留存全部记录，不受筛选、勾选或整理任务结果影响。</p><small>下方历史版本为保存时的只读快照；视频文件本体不保存在浏览器存档中。</small></div>${button('打开当前数据', 'switch-dataset', { id: selectedId })}</section>` : '<div class="notice amber">此数据集已移除登记，只保留历史版本。可下载版本清单或完整包后重新登记。</div>'}
      ${focused ? versionDetail(focused, ui, selected.registered, state) : versions.length ? `<section class="panel"><div class="panel-heading"><h2>版本历史 <span class="count">${versions.length}</span></h2><span class="muted">每个数据集独立编号</span></div><div class="table-scroll"><table><thead><tr><th>版本</th><th>保存时间 / 署名</th><th>范围</th><th>操作</th></tr></thead><tbody>${versions.map(v => `<tr><td>${link('v' + v.number, 'view-version', v.id)}<strong>${esc(v.title || '')}</strong><small>${v.kind === 'before-restore' ? '恢复前自动保存' : '手动保存'}</small></td><td>${date(v.createdAt)}<small>${esc(v.author)}</small></td><td>${v.dataset.episodes.length} 条<small>文件指纹 ${v.fingerprints.length} / ${versionPaths(v.dataset).length}</small></td><td><div class="version-row-actions">${link('查看 / 回溯', 'view-version', v.id)}${link('下载', 'version-download', v.id)}${link('删除', 'delete-version', v.id)}</div></td></tr>`).join('')}</tbody></table></div></section>` : `<section class="panel">${empty('还没有保存的版本', '点击“保存当前版本”即可留存这一刻的数据，无需创建整理任务。', button('保存当前版本', 'save-version', { primary: true, id: selectedId, disabled: ui.versionBusy || !selected.registered }))}</section>`}
      <div class="notice">版本保存在当前浏览器。清单随时可下载；完整数据包需关联原目录并校验文件，前端打包上限 128 MB。视频不保存到服务器，建议定期导出备份。</div>
    </div></div>`);
}
