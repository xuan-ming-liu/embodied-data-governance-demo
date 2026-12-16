import { attachmentFeedbackView } from './file-feedback.js';
import { icon } from "./icons.js";
import { filterEpisodes } from "../domain/episodes.js";
import { summarize } from "../domain/quality.js";
import {
  esc,
  button,
  link,
  tag,
  qualityTag,
  options,
  heading,
  stat,
  empty,
  duration,
  selectionInfo,
  qualityNames,
  modalityBadges,
} from "./components.js";

export function catalogView(state, ui) {
  const all = state.dataset.episodes;
  const rows = filterEpisodes(all, ui.filters);
  const summary = summarize(rows);
  const pages = Math.max(1, Math.ceil(rows.length / ui.pageSize));
  ui.page = Math.min(ui.page, pages);
  const current = rows.slice(
    (ui.page - 1) * ui.pageSize,
    ui.page * ui.pageSize,
  );
  const values = (key) =>
    [...new Set(all.map((e) => e[key]).filter(Boolean))].sort();
  return (
    heading(
      "DATA CATALOG",
      "数据目录",
      "以完整任务轨迹组织数据，从筛选到整理都保留来源。",
      button("导出当前清单", "export-filtered", { disabled: !rows.length }) +
        button("登记数据", "import") + button(ui.versionBusy ? "正在保存…" : "保存当前版本", "save-version", { primary: true, disabled: ui.versionBusy }),
    ) +
    attachmentFeedbackView(state.dataset, ui) +
    `<div class="dataset-line"><div class="dataset-mark">${icon("dataset")}</div><div><strong>${esc(state.dataset.name)}</strong><span>${esc(state.dataset.id)} · ${all.length} 条轨迹</span></div>${tag(all.every((e) => e.sourceKind === "sample") ? "示例数据" : "浏览器工作区", "blue")}<div class="grow"></div>${button("版本历史", "dataset-versions", { id: state.dataset.id, subtle: true })}${button("切换数据集", "datasets", { subtle: true })}${button("查看清单规范", "import-help", { subtle: true })}</div>
    <div class="stats">${stat("当前筛选", summary.total, "完整任务记录")}${stat("总时长", (summary.duration / 60).toFixed(1) + " 分", "按轨迹元数据汇总")}${stat("规则通过", summary.pass, "通过当前规则 ≠ 适合训练", "filter-status", "pass")}${stat("发现问题", summary.fail, "点击查看受影响轨迹", "filter-status", "fail")}</div>
    <section class="panel"><form id="filters" class="filters"><label class="search-field">搜索轨迹<input name="query" value="${esc(ui.filters.query)}" placeholder="编号、任务说明或标签" autocomplete="off"></label><label>机器人<select name="robot">${options(values("robot"), ui.filters.robot, "全部机器人")}</select></label><label>任务类型<select name="taskType">${options(values("taskType"), ui.filters.taskType, "全部任务")}</select></label><label>质量状态<select name="quality"><option value="">全部质量状态</option>${Object.entries(
      qualityNames,
    )
      .map(
        ([k, v]) =>
          `<option value="${k}" ${ui.filters.quality === k ? "selected" : ""}>${v}</option>`,
      )
      .join(
        "",
      )}</select></label><details class="more-filters" ${ui.filters.scene || ui.filters.from || ui.filters.to || ui.filters.excluded ? "open" : ""}><summary>更多筛选</summary><div class="filter-extra"><label>场景<select name="scene">${options(values("scene"), ui.filters.scene)}</select></label><label>采集起始日期<input type="date" name="from" value="${esc(ui.filters.from)}"></label><label>采集结束日期<input type="date" name="to" value="${esc(ui.filters.to)}"></label><label class="check-label"><input type="checkbox" name="excluded" ${ui.filters.excluded ? "checked" : ""}>仅看人工排除</label></div></details><div class="filter-actions"><span>筛选后点击查询；选择不会随筛选丢失。</span>${button("重置", "clear-filters")}<button class="button primary" type="submit">查询</button></div></form></section>
    <section class="panel"><div class="panel-heading"><h2>轨迹列表 <span class="count">${rows.length}</span></h2><div class="actions">${link("选择筛选结果", "select-filtered")}<label class="inline-label">排序<select id="sort"><option value="id" ${ui.filters.sort === "id" ? "selected" : ""}>轨迹编号</option><option value="date" ${ui.filters.sort === "date" ? "selected" : ""}>最新采集</option><option value="duration" ${ui.filters.sort === "duration" ? "selected" : ""}>时长优先</option></select></label></div></div>
    ${rows.length ? `<div class="table-scroll"><table><thead><tr><th class="checkbox-cell"><input type="checkbox" data-action="select-page" aria-label="选择本页全部轨迹" ${current.every((e) => ui.selected.has(e.id)) ? "checked" : ""}></th><th>轨迹 / 任务</th><th>机器人 / 场景</th><th>采集时间</th><th>模态 / 时长</th><th>质量状态</th><th>操作</th></tr></thead><tbody>${current.map((e) => `<tr class="${ui.selected.has(e.id) ? "selected" : ""}"><td><input type="checkbox" data-action="select-episode" data-id="${esc(e.id)}" aria-label="选择 ${esc(e.id)}" ${ui.selected.has(e.id) ? "checked" : ""}></td><td>${link(e.id, "episode", e.id)}<small>${esc(e.taskType || "未填写任务")} · ${esc(e.tags[0] || "无标签")}</small></td><td>${esc(e.robot || "未填写")}<small>${esc(e.scene || "未填写场景")}</small></td><td>${esc(e.capturedAt ? e.capturedAt.slice(0, 10) : "来源未提供")}<small>${e.sourceKind === "sample" ? "示例记录" : e.sourceKind === "local" ? "已登记本地文件" : "导入元数据清单"}</small></td><td>${modalityBadges(e)}<small>${duration(e.duration)}</small></td><td>${qualityTag(e)}${e.excludedReason ? '<small class="danger-text">已排除本次使用</small>' : ""}</td><td>${link("查看", "episode", e.id)} ${link("报告", "episode-report", e.id)}</td></tr>`).join("")}</tbody></table></div>` : empty("没有匹配的轨迹", "调整筛选条件，或导入新的数据清单。", button("清空筛选", "clear-filters"))}
    <footer class="table-footer"><span>第 ${ui.page} / ${pages} 页 · 共 ${rows.length} 条</span><div class="actions"><label class="inline-label">每页<select id="page-size">${[8, 20, 50].map((n) => `<option ${n === ui.pageSize ? "selected" : ""}>${n}</option>`).join("")}</select></label>${button("上一页", "prev", { disabled: ui.page <= 1 })}${button("下一页", "next", { disabled: ui.page >= pages })}</div></footer></section>
    <div class="selection-bar ${ui.selected.size ? "has-selection" : ""}"><div><strong>已选择 ${ui.selected.size} 条</strong><span>${selectionInfo(ui.selected, rows)}</span></div><div class="actions">${link("清空", "clear-selection")}${button("检查所选数据", "check-selected", { disabled: !ui.selected.size })}${button("创建整理任务", "create-task", { primary: true, disabled: !ui.selected.size })}</div></div>`
  );
}
