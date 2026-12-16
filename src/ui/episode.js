import { attachmentFeedbackView } from './file-feedback.js';
import {
  esc,
  heading,
  button,
  link,
  tag,
  qualityTag,
  metadata,
  date,
  empty,
} from "./components.js";
import { DEFAULT_SIGNAL } from "../domain/manifest-fields.js";
import { qualityStatus } from "../domain/quality.js";

export function episodeView(state, ui) {
  const e = state.dataset.episodes.find((x) => x.id === ui.episodeId);
  if (!e)
    return empty(
      "没有找到轨迹",
      "数据集可能已经切换。",
      button("返回目录", "catalog"),
    );
  const signal = e.signal || DEFAULT_SIGNAL;
  const issues =
    e.report?.items.filter((i) => i.status === "fail" || i.status === "warn") ||
    [];
  return (
    heading(
      "EPISODE EXPLORER",
      e.id,
      `${e.robot || "未填写机器人"} · ${e.scene || "未填写场景"} · ${e.duration} 秒`,
      button("返回目录", "catalog") +
        button("检查此轨迹", "check-episode", { id: e.id }) +
        button("质量报告", "episode-report", { id: e.id }),
    ) +
    attachmentFeedbackView(state.dataset, ui) +
    (qualityStatus(e) === "stale"
      ? '<div class="notice amber">元数据已修改。下方问题保留自旧报告，请重新检查以更新结论。</div>'
      : "") +
    `<div class="episode-grid"><div><section class="panel"><div class="panel-heading"><h2>多模态预览</h2><div class="actions">${e.sourceKind !== "sample" ? button("重新关联目录", "reattach") : ""}${tag(e.sourceKind === "sample" ? "示例数据 · 无视频" : "本地文件", e.sourceKind === "sample" ? "amber" : "blue")}<select id="camera-view" aria-label="相机视角"><option value="both">双视角</option><option value="front">正面相机</option><option value="wrist">腕部相机</option></select></div></div><div id="cameras" class="cameras"></div><div class="player"><div class="actions"><button class="button primary" id="play-toggle" type="button">播放</button><span id="time-display" class="mono">0.0 / ${e.duration.toFixed(1)} s</span><span class="grow"></span><label class="inline-label">定位秒数<input id="time-input" type="number" min="0" max="${e.duration}" step="0.1" value="${ui.time}" style="width:90px"></label><button class="button" id="seek-button" type="button">定位</button></div><input id="timeline" type="range" min="0" max="${e.duration}" step="0.1" value="${ui.time}" aria-label="轨迹时间轴"><div class="time-ticks"><span>0 s</span><span>共用相对时间轴</span><span>${e.duration} s</span></div><p id="media-status" class="muted" aria-live="polite">${e.sourceKind === "sample" ? "此示例未附带视频，不能播放。时间定位仅联动下方模拟采样曲线。" : "本地文件只在当前标签页可用，刷新后需重新关联目录。"}</p></div></section><section class="panel"><div class="panel-heading"><h2>${esc(signal.title)}${e.sourceKind === "sample" ? " · 模拟采样" : ""}</h2><span class="legend"><i class="blue-line"></i>${esc(signal.channels[0])} <i class="teal-line"></i>${esc(signal.channels[1])} · ${esc(signal.unit)}</span></div><div id="joint-chart" class="joint-chart"></div><div id="joint-value" class="chart-footer muted"></div></section></div>
    <aside><section class="panel pad"><div class="panel-heading compact"><h2>任务信息</h2>${link("编辑", "edit", e.id)}</div><p class="description ${e.description ? "" : "warning-text"}">${esc(e.description || "任务说明缺失，请核对采集记录。")}</p><div class="tags">${e.tags.map((t) => tag(t, "gray")).join("") || '<span class="muted">暂无标签</span>'}</div>${metadata(
      [
        ["质量状态", qualityTag(e)],
        ["采集时间", e.capturedAt ? date(e.capturedAt) : "来源未提供"],
        ["元数据版本", `m${e.revision}`],
        [
          "数据来源",
          e.sourceKind === "sample"
            ? "内置示例"
            : e.sourceKind === "local"
              ? "选择的本地目录"
              : "元数据清单",
        ],
        ["使用决定", e.excludedReason ? tag("已排除", "gray") : "未排除"],
      ],
    )}${button("关联文件", "files", { id: e.id })} ${button("修改记录", "audit", { id: e.id })}</section>
    <section class="panel pad"><h2>质量与使用</h2>${
      issues.length
        ? issues
            .slice(0, 4)
            .map(
              (i) =>
                `<div class="issue-card ${i.status}"><strong>${esc(i.rule)} · ${esc(i.position)}</strong><p>${esc(i.message)}</p>${link("查看证据", "evidence", i.id)}</div>`,
            )
            .join("")
        : `<p class="muted spaced">${e.report ? "当前报告未发现问题。" : "尚未运行检查。"}</p>`
    }${issues.length > 4 ? `<p class="muted">另有 ${issues.length - 4} 项，请查看完整报告。</p>` : ""}<div class="divider"></div>${button(e.excludedReason ? "撤销本次排除" : "排除本次使用", e.excludedReason ? "unexclude" : "exclude", { id: e.id, danger: !e.excludedReason })}<p class="muted spaced">排除不删除数据；规则通过不代表动作正确或适合训练。</p></section></aside></div>`
  );
}
