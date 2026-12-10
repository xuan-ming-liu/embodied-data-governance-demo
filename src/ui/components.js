import { qualityStatus } from "../domain/quality.js";
export const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
export const qualityNames = {
  pass: "规则通过",
  fail: "发现问题",
  unverified: "未完全核验",
  unchecked: "待检查",
  stale: "待复查",
};
export const taskNames = {
  queued: "待执行",
  running: "执行中",
  completed: "已完成",
  failed: "失败",
};
export const tag = (text, tone = "") =>
  `<span class="tag ${tone}">${esc(text)}</span>`;
export const qualityTag = (e) =>
  tag(
    qualityNames[qualityStatus(e)],
    { pass: "green", fail: "red", stale: "amber", unverified: "amber" }[
      qualityStatus(e)
    ] || "gray",
  );
export const button = (
  text,
  action,
  {
    primary = false,
    id = "",
    disabled = false,
    danger = false,
    subtle = false,
  } = {},
) =>
  `<button type="button" class="button ${primary ? "primary" : ""} ${danger ? "danger" : ""} ${subtle ? "subtle" : ""}" data-action="${action}" ${id ? `data-id="${esc(id)}"` : ""} ${disabled ? "disabled" : ""}>${esc(text)}</button>`;
export const link = (text, action, id = "") =>
  `<button type="button" class="text-button" data-action="${action}" data-id="${esc(id)}">${esc(text)}</button>`;
export const duration = (seconds) =>
  `${Math.floor(seconds / 60)} 分 ${Math.round(seconds % 60)} 秒`;
export const date = (value) =>
  value ? new Date(value).toLocaleString("zh-CN", { hour12: false }) : "—";
export const heading = (eyebrow, title, description, actions = "") =>
  `<header class="page-heading"><div><div class="eyebrow">${esc(eyebrow)}</div><h1>${esc(title)}</h1><p>${esc(description)}</p></div><div class="actions">${actions}</div></header>`;
export const empty = (title, text, actions = "") =>
  `<div class="empty"><div class="empty-symbol">◇</div><h3>${esc(title)}</h3><p>${esc(text)}</p><div class="actions">${actions}</div></div>`;
export const stat = (name, value, caption, action = "", id = "") =>
  `<${action ? 'button type="button"' : "div"} class="stat" ${action ? `data-action="${action}" data-id="${id}"` : ""}><span>${esc(name)}</span><strong>${esc(value)}</strong><small>${esc(caption)}</small></${action ? "button" : "div"}>`;
export const options = (values, selected, all = "全部") =>
  `<option value="">${all}</option>${values.map((v) => `<option value="${esc(v)}" ${v === selected ? "selected" : ""}>${esc(v)}</option>`).join("")}`;
export const metadata = (pairs) =>
  `<dl class="metadata">${pairs.map(([label, value]) => `<dt>${esc(label)}</dt><dd>${value}</dd>`).join("")}</dl>`;
export function selectionInfo(selected, rows) {
  const visible = new Set(rows.map((e) => e.id));
  const hidden = [...selected].filter((id) => !visible.has(id)).length;
  return hidden ? `其中 ${hidden} 条不在当前筛选结果中` : "跨页保留选择";
}
