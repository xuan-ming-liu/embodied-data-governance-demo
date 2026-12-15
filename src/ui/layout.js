import { icon } from "./icons.js";
import { esc, button } from "./components.js";

/** Application chrome stays independent of page routing and mutations. */
export function layoutView(state, ui, storageError, content, dialog, readOnly = false) {
  const group = ui.pageName === "episode" ? "catalog" : ui.pageName;
  return `<a class="skip-link" href="#main-content" data-action="focus-main">跳到主要内容</a><div class="app-layout">
    <aside class="sidebar"><a class="brand" href="#/datasets"><span class="brand-symbol">E</span><div>具身数据治理<small>EMBODIED DATA</small></div></a>
    <div class="workspace-label">工作空间 <span>网页演示</span></div>
    <nav aria-label="主导航">${[
      ["datasets", "数据集"],
      ["catalog", "数据目录"],
      ["report", "质量检查"],
      ["tasks", "任务中心"],
      ["images", "镜像仓库"],
      ["user", "用户中心"],
    ]
      .map(
        ([page, title]) =>
          `<a href="#/${page}" class="nav-item ${group === page ? "active" : ""}" ${group === page ? 'aria-current="page"' : ""}><span class="nav-symbol" aria-hidden="true">${icon(page === "datasets" ? "dataset" : page === "user" ? "user" : page)}</span>${title}${page === "tasks" && state.tasks.length ? `<span class="nav-count">${state.tasks.length}</span>` : ""}</a>`,
      )
      .join("")}</nav>
    <div class="sidebar-bottom"><div class="local-card"><strong>工作区保存在浏览器</strong><p>编辑与任务自动保存<br>文件不会上传至服务器</p></div>${button("导出工作区备份", "backup", { subtle: true })}${button("恢复备份元数据", "restore", { subtle: true })}${button("恢复示例数据", "reset", { subtle: true })}<small class="version-label">工作台 v0.3 · 浏览器处理</small></div></aside>
    <div class="workspace">
    <header class="topbar"><div class="breadcrumbs">工作空间 <span>/</span> ${{ datasets: "数据集", catalog: "数据目录", episode: "轨迹详情", report: "质量检查", tasks: "任务中心", user: "用户中心", images: "镜像仓库" }[ui.pageName]}</div><div class="topbar-actions"><span class="active-dataset-name" title="${esc(state.dataset.name)}">${esc(state.dataset.name)}</span><span class="save-status ${storageError ? "danger-text" : ""}">${storageError ? (readOnly ? "只读模式" : "存储异常") : "✓ 已保存到浏览器"}</span><button class="user-entry" type="button" data-action="user"><span aria-hidden="true">${esc(state.profile.displayName.slice(0, 1))}</span>${esc(state.profile.displayName)}</button></div></header>
    <main tabindex="-1" id="main-content" class="${ui.pageName}-page">${storageError ? `<div class="notice ${readOnly ? "" : "red"}" role="alert">${esc(storageError)} ${button("下载原始存档", "backup")} ${readOnly ? button("刷新本页", "reload-workspace") : button("恢复示例", "reset")}</div>` : ""}${ui.toast ? `<div class="toast ${ui.error ? "error" : ""}" role="status">${esc(ui.toast)}${button("关闭", "dismiss", { subtle: true })}</div>` : ""}${content}
    <footer class="workspace-footer"><span>元数据治理与清单处理</span><span>文件存在性、元数据检查与训练适用性分别判断</span></footer></main></div></div>${dialog}`;
}
