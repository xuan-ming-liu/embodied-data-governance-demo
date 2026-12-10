import { RULES, summarize, qualityStatus } from "../domain/quality.js";
import {
  heading,
  button,
  esc,
  link,
  tag,
  stat,
  empty,
  date,
} from "./components.js";

export function reportView(state, ui) {
  const records = state.dataset.episodes.filter(
    (e) => !ui.reportId || e.id === ui.reportId,
  );
  const summary = summarize(records);
  const issues = records.flatMap((e) =>
    (e.report?.items || [])
      .filter((i) => i.status !== "pass")
      .map((i) => ({ ...i, episode: e })),
  );
  const visible = issues.filter(
    (i) =>
      (!ui.issueRule || i.rule === ui.issueRule) &&
      (!ui.issueSeverity || i.status === ui.issueSeverity),
  );
  const reportTimes = records
    .map((e) => e.report?.checkedAt)
    .filter(Boolean)
    .sort();
  return (
    heading(
      "QUALITY CONTROL",
      "质量检查",
      "每个结论都有依据。未核验、检查失败和本次排除分别记录。",
      button("查看规则", "rules") +
        button("检查当前范围", "check-report", { primary: true }),
    ) +
    `<div class="info-bar"><span>范围：${ui.reportId ? esc(ui.reportId) : esc(state.dataset.name)} · ${records.length} 条</span><span>最近检查：${date(reportTimes.at(-1))}</span>${ui.reportId ? link("查看整个数据集", "all-reports") : ""}</div>
    <div class="stats">${stat("规则通过", summary.pass, "仅限当前规则与证据")}${stat("发现问题", summary.fail, "按轨迹去重统计")}${stat("待检查 / 复查", summary.unchecked + summary.stale, "元数据修改后需重新检查")}${stat("未完全核验", summary.unverified, "部分项目缺少证据")}</div>
    ${summary.stale ? `<div class="notice amber">${summary.stale} 条轨迹已修改，下面保留的是旧报告。重新检查后才会更新结论。</div>` : ""}
    <section class="panel rule-grid">${RULES.map((rule) => {
      const group = issues.filter((i) => i.rule === rule.id);
      return `<div class="rule-card"><span class="eyebrow">${rule.id}</span><h3>${rule.name}</h3><div>${tag(new Set(group.filter((i) => i.status === "fail").map((i) => i.episode.id)).size + " 条异常", group.some((i) => i.status === "fail") ? "red" : "gray")}${tag(new Set(group.filter((i) => i.status === "warn").map((i) => i.episode.id)).size + " 条未核验", "amber")}</div></div>`;
    }).join("")}</section>
    <section class="panel"><div class="panel-heading"><h2>问题与未核验项 <span class="count">${visible.length}</span></h2><div class="actions"><select id="issue-rule" aria-label="检查项筛选"><option value="">全部检查项</option>${RULES.map((r) => `<option value="${r.id}" ${ui.issueRule === r.id ? "selected" : ""}>${r.id} ${r.name}</option>`).join("")}</select><select id="issue-severity" aria-label="问题状态筛选"><option value="">全部状态</option>${[
      ["fail", "异常"],
      ["warn", "未核验"],
      ["skip", "跳过"],
    ]
      .map(
        ([k, v]) =>
          `<option value="${k}" ${ui.issueSeverity === k ? "selected" : ""}>${v}</option>`,
      )
      .join("")}</select></div></div>
    ${
      visible.length
        ? `<div class="table-scroll"><table><thead><tr><th>检查项</th><th>轨迹</th><th>位置 / 检查结果</th><th>使用决定</th><th>操作</th></tr></thead><tbody>${visible
            .slice(0, ui.issueLimit)
            .map(
              (i) =>
                `<tr><td>${tag(i.rule, "blue")} ${tag({ fail: "异常", warn: "未核验", skip: "跳过" }[i.status], { fail: "red", warn: "amber" }[i.status])}</td><td>${link(i.episode.id, "episode", i.episode.id)}${qualityStatus(i.episode) === "stale" ? "<small>报告待更新</small>" : ""}</td><td><code>${esc(i.position)}</code><small>${esc(i.message)}</small></td><td>${i.episode.excludedReason ? tag("已排除", "gray") : tag("未排除", "gray")}</td><td>${link("证据", "evidence", i.id)}</td></tr>`,
            )
            .join(
              "",
            )}</tbody></table></div><div class="table-footer"><span>显示 ${Math.min(ui.issueLimit, visible.length)} / ${visible.length} 项</span>${visible.length > ui.issueLimit ? button("加载更多", "more-issues") : ""}</div>`
        : empty(
            "当前范围没有问题明细",
            summary.unchecked
              ? "先运行检查；没有问题记录不代表已经通过。"
              : "当前报告未发现异常。规则检查不判断训练适用性。",
          )
    }
    </section><div class="selection-bar"><span>已人工排除 ${summary.excluded} 条；原始记录与问题证据保留。</span>${button("选择当前范围并整理", "create-from-report", { primary: true })}</div>`
  );
}
