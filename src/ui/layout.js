import { icon } from "./icons.js";
import { esc, button } from "./components.js";

/** Application chrome stays independent of page routing and mutations. */
export function layoutView(state, ui, storageError, content, dialog) {
  const group = ui.pageName === "episode" ? "catalog" : ui.pageName;
  return `<div class="app-layout">
    <aside class="sidebar"><a class="brand" href="#/catalog"><span class="brand-symbol">E</span><div>具身数据治理<small>EMBODIED DATA</small></div></a>
    <div class="workspace-label">工作空间 <span>本地版</span></div>
    <nav aria-label="主导航">${[
      ["catalog", "数据目录"],
      ["report", "质量检查"],
      ["tasks", "处理任务"],
    ]
      .map(
        ([page, title]) =>
          `<a href="#/${page}" class="nav-item ${group === page ? "active" : ""}" ${group === page ? 'aria-current="page"' : ""}><span class="nav-symbol" aria-hidden="true">${icon(page)}</span>${title}${page === "tasks" && state.tasks.length ? `<span class="nav-count">${state.tasks.length}</span>` : ""}</a>`,
      )
      .join("")}</nav>
    <div class="sidebar-bottom"><div class="local-card"><strong>数据保留在本机</strong><p>编辑与任务自动保存<br>文件不会上传至服务器</p></div>${button("导出工作区备份", "backup", { subtle: true })}${button("恢复备份元数据", "restore", { subtle: true })}${button("恢复示例数据", "reset", { subtle: true })}<small class="version-label">工作台 v0.2 · 本地处理</small></div></aside>
    <div class="workspace">
    <header class="topbar"><div class="breadcrumbs">工作空间 <span>/</span> ${{ catalog: "数据目录", episode: "轨迹详情", report: "质量检查", tasks: "处理任务" }[ui.pageName]}</div><div class="topbar-actions"><span class="save-status ${storageError ? "danger-text" : ""}">${storageError ? "存储异常" : "✓ 已保存到本机"}</span><span class="workspace-mode">本地工作区</span></div></header>
    <main id="main-content" class="${ui.pageName}-page">${storageError ? `<div class="notice red" role="alert">${esc(storageError)} ${button("下载原始存档", "backup")} ${button("恢复示例", "reset")}</div>` : ""}${ui.toast ? `<div class="toast ${ui.error ? "error" : ""}" role="status">${esc(ui.toast)}${button("关闭", "dismiss", { subtle: true })}</div>` : ""}${content}
    <footer class="workspace-footer"><span>本地元数据治理与清单处理</span><span>文件存在性、元数据检查与训练适用性分别判断</span></footer></main></div></div>${dialog}`;
}
