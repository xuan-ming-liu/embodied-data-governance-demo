import { imageDialog } from './image-dialogs.js';
import { versionDialog } from './version-dialogs.js';
import { RULES, qualityStatus, issueHandling } from "../domain/quality.js";
import { planOutput, PRESETS } from "../domain/tasks.js";
import {
  esc,
  button,
  tag,
  metadata,
  date,
  duration,
  qualityNames,
} from "./components.js";

export function dialogView(state, ui) {
  const m = ui.modal;
  if (!m) return "";
  const e = state.dataset.episodes.find((x) => x.id === m.id);
  let title = "",
    content = "",
    footer = button("关闭", "close-modal"),
    form = "";
  if (["image-create", "image-edit", "image-detail", "image-delete"].includes(m.kind)) {
    ({ title, content, footer, form } = imageDialog(state, m));
  } else if (["version-annotation", "restore-version", "delete-version", "version-download"].includes(m.kind)) {
    ({ title, content, footer, form = "" } = versionDialog(state, m));
  } else if (m.kind === "import") {
    title = "登记数据";
    content = `<p class="muted">登记已有目录或数据清单，不重新上传视频。清单路径相对于所选目录。</p><div class="import-options"><button type="button" class="import-choice" data-action="pick-directory"><strong>选择本地目录</strong><span>目录根部含 manifest.json，可核验文件是否存在并预览视频。</span></button><button type="button" class="import-choice" data-action="pick-manifest"><strong>导入 JSON 清单</strong><span>先整理元数据；未选择目录时，文件标为未核验。</span></button></div><div class="notice">最多 1000 条轨迹、2 MB 清单、20,000 个文件。视频只保存临时引用，不读入持久存储。</div>${button("下载清单模板", "download-template")} ${button("查看格式规范", "import-help")}<hr><h3>已有本地数据？</h3><p class="muted">刷新后可以重新关联同一目录。保留已编辑的说明、标签和排除标记。</p>${button("重新关联目录", "reattach")}`;
  } else if (m.kind === "restore") {
    title = "从备份恢复元数据";
    content =
      '<p>恢复备份中的数据集元数据、保存版本、个人资料和镜像配置。当前任务历史保持不变；备份中的历史任务仅供离线留档。</p><div class="notice amber">当前数据集、版本、资料和镜像配置将被备份替换；旧版备份不含镜像配置，恢复后此列表为空。旧文件核验结果不会沿用，需重新关联本地目录并检查。请先导出当前备份。</div>';
    footer =
      button("取消", "close-modal") +
      button("选择备份并恢复", "pick-backup", { primary: true });
  } else if (m.kind === "confirm-import") {
    title = "确认登记数据集";
    const dataset = ui.pendingImport.dataset;
    content =
      metadata([
        ["数据集", esc(dataset.name)],
        ["轨迹数量", dataset.episodes.length],
        [
          "时长",
          duration(dataset.episodes.reduce((s, e) => s + e.duration, 0)),
        ],
        [
          "文件核验",
          dataset.episodes[0].sourceKind === "local"
            ? "来自所选本地目录"
            : "仅元数据，文件未核验",
        ],
      ]) +
      '<div class="notice amber">将新增一个独立数据集，已有数据集及任务历史均保留。相同数据集 ID 不能重复登记。</div>';
    footer =
      button("取消", "close-modal") +
      button("导出当前清单", "export-dataset") +
      button("确认导入并检查", "confirm-import", { primary: true });
  } else if (m.kind === "import-help") {
    title = "数据清单格式";
    content = `<p>目录根部提供 <code>manifest.json</code>；<code>files.*.path</code> 使用相对路径。时间戳与关节采样的时间单位均为秒，关节值单位为度。</p><pre class="code-example">${esc(
      JSON.stringify(
        {
          schemaVersion: 1,
          id: "my-dataset",
          name: "抓取数据",
          episodes: [
            {
              id: "EP-001",
              taskType: "抓取",
              robot: "UR5e",
              scene: "工作台 A",
              capturedAt: "2026-12-08T09:00:00+08:00",
              duration: 45,
              description: "抓取红色方块放入料盒",
              tags: ["抓取"],
              files: {
                front: { path: "EP-001/front.mp4" },
                wrist: { path: "EP-001/wrist.mp4" },
                state: { path: "EP-001/state.parquet" },
                action: { path: "EP-001/action.parquet" },
              },
              timestamps: { state: [0, 15, 30, 45], action: [0, 15, 30, 45] },
              cameras: {
                front: { fps: 30, frames: 1350 },
                wrist: { fps: 30, frames: 1350 },
              },
              joints: [
                { t: 0, j1: 20, j2: 40 },
                { t: 45, j1: 25, j2: 42 },
              ],
            },
          ],
        },
        null,
        2,
      ),
    )}</pre><p class="muted">当前不解析 Parquet 内部数据；Q03 核验清单提供的时间戳，Q04 核对声明的帧数和帧率。缺少这类信息会显示未核验。</p>`;
    footer =
      button("关闭", "close-modal") +
      button("下载模板", "download-template", { primary: true });
  } else if (m.kind === "edit" && e) {
    title = `编辑元数据 · ${e.id}`;
    form = "metadata-form";
    content = `<div class="notice">更新目录元数据，不修改原始文件。保存后原报告变为待复查。</div><label>任务说明<textarea name="description" maxlength="2000" required rows="4">${esc(e.description)}</textarea></label><label>标签（逗号分隔）<input name="tags" value="${esc(e.tags.join("，"))}"></label><label>修改依据<input name="reason" maxlength="500" required placeholder="例如：已核对采集计划第 6 项"></label>${e.sourceKind === "sample" && ["EP-106", "EP-111"].includes(e.id) ? `<div class="reference"><strong>示例采集计划</strong><p>抓取工作台上的红色方块，放入右侧料盒。</p>${button("采用此说明与依据", "adopt-description")}</div>` : ""}`;
    footer =
      button("取消", "close-modal") +
      '<button type="submit" class="button primary">保存修改</button>';
  } else if (m.kind === "exclude" && e) {
    title = `排除本次使用 · ${e.id}`;
    form = "exclude-form";
    content =
      '<p>原始轨迹和质量报告保留，后续整理任务会记录排除原因。</p><label>排除原因<textarea name="reason" rows="3" maxlength="500" required placeholder="填写具体原因，方便后续追溯"></textarea></label>';
    footer =
      button("取消", "close-modal") +
      '<button type="submit" class="button danger">确认排除</button>';
  } else if (m.kind === "evidence") {
    const record = state.dataset.episodes.find((x) =>
      x.report?.items.some((i) => i.id === m.id),
    );
    const issue = record?.report.items.find((i) => i.id === m.id);
    title = "检查证据";
    if (issue) {
      content = metadata([
        ["轨迹", esc(record.id)],
        ["检查项", esc(issue.rule)],
        ["位置", `<code>${esc(issue.position)}</code>`],
        ["检查结果", esc(issue.message)],
        ["检查依据", esc(RULES.find((r) => r.id === issue.rule).basis)],
        ["报告时间", date(record.report.checkedAt)],
        [
          "报告版本",
          `元数据 m${record.report.revision} / 规则 ${record.report.ruleVersion}`,
        ],
        ["检查状态", qualityNames[qualityStatus(record)]],
        [
          "处理状态",
          { open: "未处理", pending: "待处理", excluded: "已排除" }[
            issueHandling(record, issue.id)
          ],
        ],
        [
          "证据来源",
          record.sourceKind === "sample"
            ? "内置模拟数据"
            : record.sourceKind === "local"
              ? "已选择目录的文件清单 + 提供的元数据"
              : "导入的元数据清单",
        ],
      ]);
      footer =
        button("关闭", "close-modal") +
        (issueHandling(record, issue.id) === "open" && issue.status !== "skip"
          ? button("标记待处理", "mark-pending", { id: issue.id })
          : "") +
        button(
          issue.time === null
            ? "进入轨迹"
            : `定位到 ${issue.time.toFixed(2)} s`,
          "locate-issue",
          { id: issue.id, primary: true },
        ) +
        (issue.rule === "Q02"
          ? button("编辑说明", "edit", { id: record.id })
          : button("排除本次使用", "exclude", { id: record.id }));
    }
  } else if (m.kind === "rules") {
    title = "质量规则 v2.0";
    content =
      RULES.map(
        (r) =>
          `<section class="rule-description"><h3>${r.id} · ${r.name}</h3><p>${esc(r.basis)}</p></section>`,
      ).join("") +
      '<div class="notice amber">规则通过不等于训练适用；相机帧数仅核对元数据，不进行视频解码与动作判断。</div>';
  } else if (m.kind === "files" && e) {
    title = `关联文件 · ${e.id}`;
    content = `<table><thead><tr><th>模态 / 路径</th><th>核验记录</th></tr></thead><tbody>${Object.entries(
      e.files,
    )
      .map(
        ([k, f]) =>
          `<tr><td>${k}<small>${esc(f.path || "未填写")}</small></td><td>${tag(f.exists === false ? "缺失 / 空文件" : f.exists === true ? (f.evidence === "sample" ? "模拟存在" : "已核验存在") : "未核验", f.exists === false ? "red" : f.exists === true ? "green" : "amber")}</td></tr>`,
      )
      .join(
        "",
      )}</tbody></table><p class="muted">本地核验结果保留登记时的状态。文件变动后，请重新关联目录并复查。刷新后的视频访问需要重新关联目录。</p>`;
    footer += button("重新关联目录", "reattach", { primary: true });
  } else if (m.kind === "audit" && e) {
    title = `元数据修改记录 · ${e.id}`;
    content = e.audit.length
      ? [...e.audit]
          .reverse()
          .map(
            (a) =>
              `<section class="rule-description"><h3>${date(a.at)}</h3><p>${esc(a.reason)}</p><small>修改前：${esc(a.before.description || "空")}</small><p>修改后：${esc(a.after.description)}</p><p class="muted">标签：${esc(a.after.tags.join("、"))}</p></section>`,
          )
          .join("")
      : '<p class="muted">暂无人工修改记录。</p>';
  } else if (m.kind === "create-task") {
    title = "创建整理任务";
    form = "task-form";
    const input = state.dataset.episodes.filter((e) => ui.selected.has(e.id));
    const plan = planOutput(input);
    content = `<div class="task-preview"><div><small>输入快照</small><strong>${input.length} 条</strong></div><div><small>预计保留</small><strong>${plan.kept.length} 条</strong></div><div><small>预计排除</small><strong>${plan.excluded.length} 条</strong></div></div><h3 class="form-section-title">处理配置</h3><fieldset class="preset-options"><legend>选择处理方式</legend>${Object.entries(
      PRESETS,
    )
      .map(
        ([key, preset]) =>
          `<label class="preset-option"><input type="radio" name="preset" value="${key}" ${key === "standardize" ? "checked" : ""}><span><strong>${preset.name}</strong><small>${preset.description}</small></span></label>`,
      )
      .join(
        "",
      )}</fieldset><label>任务名称<input name="name" required maxlength="100" value="${esc(state.dataset.name)}整理"></label><label>产出标识<input name="slug" required pattern="[a-z0-9][a-z0-9-]{0,60}" value="grasp-clean" maxlength="61"></label><div class="notice">输出格式：Episode Manifest v1（JSONL）。只保留当前规则通过且未人工排除的轨迹；输出引用原文件，不转码。</div><details ${plan.excluded.length ? "open" : ""}><summary>查看排除依据（${plan.excluded.length} 条）</summary><div class="compact-list">${plan.excluded
      .slice(0, 20)
      .map(
        (e) =>
          `<p><strong>${esc(e.id)}</strong> ${esc(e.reasons.join("；"))}</p>`,
      )
      .join(
        "",
      )}${plan.excluded.length > 20 ? "<p>其余原因会保存在任务记录和排除清单中。</p>" : ""}</div></details>${!plan.kept.length ? '<div class="notice red">没有可保留的记录，请先完成检查与必要处理。</div>' : ""}<label class="check-label"><input type="checkbox" name="confirmed" required>确认输入范围及排除决定，提交后冻结快照。</label>`;
    footer =
      button("取消", "close-modal") +
      `<button type="submit" class="button primary" ${!plan.kept.length ? "disabled" : ""}>创建任务</button>`;
  } else if (m.kind === "snapshot") {
    title = "输入快照 · " + m.id;
    const t = state.tasks.find((x) => x.id === ui.taskId),
      record = t?.input.find((x) => x.id === m.id);
    content = record
      ? metadata([
          ["所属数据集", esc(t.dataset.name)],
          ["轨迹版本", `${esc(record.id)}@m${record.revision}`],
          ["任务说明", esc(record.description)],
          ["标签", esc(record.tags.join("、"))],
          ["提交时状态", qualityNames[qualityStatus(record)]],
          ["排除原因", esc(record.excludedReason || "未人工排除")],
          [
            "输入文件",
            Object.values(record.files)
              .map((f) => `<code>${esc(f.path)}</code>`)
              .join("<br>"),
          ],
        ])
      : "<p>找不到快照。</p>";
  } else if (m.kind === "remove-dataset") {
    const dataset = state.datasets.find(d => d.id === m.id);
    title = "移除数据集登记";
    content = `<p>将从本机工作区移除 <strong>${esc(dataset?.name)}</strong> 的登记与人工元数据。原始文件不会删除，任务中的输入快照保留。</p><div class="notice amber">请先切换到该数据集并导出清单，或导出整个工作区备份。</div>`;
    footer = button("取消", "close-modal") + button("导出工作区备份", "backup") + button("确认移除登记", "confirm-remove-dataset", {danger: true});
  } else if (m.kind === "reset") {
    title = "恢复示例工作区";
    content =
      '<div class="notice amber">将清除本机已保存的元数据修改、数据集版本、个人资料、镜像配置和任务历史，并恢复内置示例。请先下载工作区备份。</div>';
    footer =
      button("取消", "close-modal") +
      button("下载备份", "backup") +
      button("确认恢复", "confirm-reset", { danger: true });
  } else if (m.kind === "clear-tasks") {
    title = "清理已完成任务";
    content =
      "<p>将移除已完成任务及其输入快照、日志、产出。请先下载需要保留的输出；未执行和失败任务会保留。</p>";
    footer =
      button("取消", "close-modal") +
      button("确认清理", "confirm-clear-tasks", { danger: true });
  }
  return `<dialog id="dialog" aria-labelledby="dialog-title"><${form ? `form id="${form}"` : "div"}><header class="dialog-heading"><h2 id="dialog-title">${esc(title)}</h2>${button("关闭", "close-modal", { subtle: true })}</header><div class="dialog-body">${content}<p id="dialog-error" role="alert" class="danger-text"></p></div><footer class="dialog-footer">${footer}</footer></${form ? "form" : "div"}></dialog>`;
}
