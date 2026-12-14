import { taskCenterView } from './version-center.js';
import { planOutput, PRESETS } from "../domain/tasks.js";
import {
  esc,
  heading,
  button,
  link,
  tag,
  date,
  duration,
  empty,
  metadata,
  taskNames,
} from "./components.js";

function processingTasksView(state, ui) {
  const task = state.tasks.find((t) => t.id === ui.taskId);
  if (!task)
    return (
      `<section class="panel"><div class="panel-heading"><h2>任务历史 <span class="count">${state.tasks.length}</span></h2>${button("清理已完成历史", "clear-tasks", { disabled: !state.tasks.some((t) => t.status === "completed") })}</div>${
        state.tasks.length
          ? `<div class="table-scroll"><table><thead><tr><th>任务</th><th>创建时间</th><th>输入</th><th>状态</th><th>操作</th></tr></thead><tbody>${[
              ...state.tasks,
            ]
              .reverse()
              .map(
                (t) =>
                  `<tr><td>${link(t.name, "task", t.id)}<small>${esc(t.id)}</small></td><td>${date(t.createdAt)}</td><td>${t.input.length} 条<small>${esc(t.dataset.name)}</small></td><td>${tag(taskNames[t.status], t.status === "completed" ? "green" : t.status === "failed" ? "red" : "blue")}</td><td>${link("详情", "task", t.id)}</td></tr>`,
              )
              .join("")}</tbody></table></div>`
          : empty(
              "还没有整理任务",
              "在数据目录选择轨迹，检查后即可创建。整理结果会实际生成并支持下载。",
              button("前往数据目录", "catalog", { primary: true }),
            )
      }</section>`
    );
  const plan = task.output || planOutput(task.input);
  const keptCount = task.output
    ? task.output.episodes.length
    : plan.kept.length;
  const done = task.status === "completed";
  return (
    heading(
      "TASK DETAIL",
      task.name,
      `${task.id} · ${date(task.createdAt)} · 第 ${task.attempts} 次执行`,
      button("返回任务中心", "tasks") +
        tag(
          taskNames[task.status],
          done ? "green" : task.status === "failed" ? "red" : "blue",
        ) +
        (task.status === "queued"
          ? button("开始执行", "run-task", { primary: true, id: task.id })
          : task.status === "failed"
            ? button("按原快照重试", "retry-task", {
                primary: true,
                id: task.id,
              })
            : ""),
    ) +
    (task.input.some((e) => e.sourceKind === "sample")
      ? `<div class="notice sample-notice">${tag("示例数据", "amber")} 本任务包含模拟轨迹；整理在浏览器实际执行，输出不包含真实采集视频。</div>`
      : "") +
    (task.error
      ? `<div class="notice red">${esc(task.error)}。历史日志与输入快照已保留。</div>`
      : "") +
    `<section class="panel"><div class="panel-heading"><h2>执行状态</h2><span>浏览器本地处理 · ${task.step} / 4 步</span></div><ol class="steps">${["校验输入快照", "按规则筛选", "统一字段", "生成产出"].map((s, i) => `<li class="${task.step > i ? "done" : ""}"><span>${task.step > i ? "✓" : i + 1}</span>${s}</li>`).join("")}</ol></section>
    <div class="two-column"><section class="panel pad"><h2>输入与配置</h2>${metadata(
      [
        ["数据集", esc(task.dataset.name)],
        [
          "输入范围",
          `${task.input.length} 条 · ${duration(task.input.reduce((s, e) => s + e.duration, 0))}`,
        ],
        [
          "预设",
          esc(PRESETS[task.config.preset || "standardize"]?.name || "未知预设"),
        ],
        ["筛选规则", "只保留当前规则通过且未人工排除的轨迹"],
        ["规则版本", esc(task.config.ruleVersion)],
        ["产出标识", `<code>${esc(task.slug)}</code>`],
      ],
    )}</section><section class="panel pad"><h2>执行日志</h2><pre class="log">${task.logs.map((l) => `${date(l.at)}  ${esc(l.message)}`).join("\n")}</pre></section></div>
    <section class="panel"><div class="tabs">${[
      ["result", "结果与来源"],
      ["input", "输入快照"],
      ["mapping", "字段变化"],
    ]
      .map(
        ([id, label]) =>
          `<button type="button" class="tab ${ui.taskTab === id ? "active" : ""}" data-action="task-tab" data-id="${id}">${label}</button>`,
      )
      .join("")}</div>
    ${
      ui.taskTab === "mapping"
        ? `<div class="pad"><h3>映射版本：manifest-v1</h3><table><thead><tr><th>输入</th><th>输出</th><th>说明</th></tr></thead><tbody><tr><td>id</td><td>episode_id</td><td>轨迹标识保留</td></tr><tr><td>description</td><td>task.description</td><td>使用输入快照中的说明</td></tr><tr><td>robot</td><td>robot.model</td><td>${task.config.preset === "manifest" ? "保留输入型号原值" : "ur5e 规范为 UR5e；其他型号保留"}</td></tr><tr><td>files.*.path</td><td>modalities.*.uri</td><td>原始文件引用，不转码或复制</td></tr><tr><td>revision</td><td>source.revision</td><td>保留元数据来源版本</td></tr></tbody></table></div>`
        : ui.taskTab === "result" && !done
          ? empty(
              "产出尚未生成",
              `预计保留 ${keptCount} 条，排除 ${plan.excluded.length} 条。开始执行后将生成实际文件内容。`,
            )
          : `<div class="result-banner"><div><span>${ui.taskTab === "input" ? "提交时冻结的输入快照" : esc(task.output.version)}</span><strong>保留 ${keptCount} 条 <em>/</em> 排除 ${plan.excluded.length} 条</strong></div>${done ? `<div class="actions">${button("下载 JSONL", "download-output", { primary: true, id: task.id })}${button("下载排除清单", "download-exclusions", { id: task.id })}${button("下载来源记录", "download-provenance", { id: task.id })}</div>` : ""}</div>
    <div class="table-scroll"><table><thead><tr><th>来源轨迹</th><th>元数据版本</th><th>处理决定</th><th>输出位置 / 原因</th></tr></thead><tbody>${task.input
      .slice(0, ui.resultLimit)
      .map((e) => {
        const removed = plan.excluded.find((x) => x.id === e.id);
        const outIndex = task.output?.episodes.findIndex(
          (x) => x.episode_id === e.id,
        );
        return `<tr><td>${link(e.id, "snapshot", e.id)}</td><td>m${e.revision}</td><td>${tag(removed ? "排除" : "保留", removed ? "gray" : "green")}</td><td>${removed ? esc(removed.reasons.join("；")) : done ? `episodes.jsonl · 第 ${outIndex + 1} 行` : "通过筛选，等待执行"}</td></tr>`;
      })
      .join(
        "",
      )}</tbody></table></div><div class="table-footer"><span>显示 ${Math.min(ui.resultLimit, task.input.length)} / ${task.input.length} 条</span>${task.input.length > ui.resultLimit ? button("加载更多", "more-results") : ""}</div>`
    }</section>`
  );
}

export function tasksView(state, ui) {
  if (ui.taskId) {
    if (!state.tasks.some(t => t.id === ui.taskId)) return empty('任务不存在', '任务可能已被清理。', button('返回任务中心', 'tasks'));
    return processingTasksView(state, ui);
  }
  return taskCenterView(state, ui, ui.centerTab === 'history' ? processingTasksView(state, ui) : '');
}
