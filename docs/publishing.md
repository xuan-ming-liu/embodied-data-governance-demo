# 源码同步与公开演示发布

源码仓库：`xuan-ming-liu/embodied-data-governance-demo`。2026-12-13 用户在私有化后推送被 GitHub 拒绝时，明确允许恢复公开；公开仓库内的源码、文档和历史可被下载。

独立演示仓库：`xuan-ming-liu/embodied-data-governance-preview`，只包含通过白名单和哈希校验的 `dist/`。其中包含网页运行文件，以及明确允许公开的 README 和四张界面截图；测试、内部文档、备份和用户数据不进入该仓库。

发布首页的可维护源文件是 `docs/pages-readme.md`，构建输出为 `dist/README.md`；四张截图从 `docs/images/` 的指定文件复制到 `dist/assets/readme/`。构建检查 README 是否存在、图片链接是否已打包，并验证内容哈希。每次发布重新包含这些文件，不再因清理旧产物而丢失仓库首页。

在能使用 `gh` 已登录凭据的终端，先运行 `npm run verify`，检查并提交修改，再运行：

```bash
npm run build
python3 scripts/publish_github.py --source-visibility public
python3 scripts/publish_github.py --publish --source-visibility public
```

不带 `--publish` 只做本地检查，不访问 GitHub。`--source-visibility public` 明确允许公开源码；省略此参数仍使用保守的 private 目标，不自动将源码公开。

发布先核验账号、仓库身份及演示仓库归属，恢复所选可见性并重新读取确认，再拉取远端并验证分支祖先关系、推送。恢复公开必须在 fetch 之前，以免已禁用的私有仓库在恢复之前就阻断流程。如果恢复后 API 仍报告 disabled 或 archived，则停止并提示查看仓库页面。不会自行解除归档、绕过 GitHub 限制、强制推送或自动合并。随后创建独立演示仓库，推送运行文件并配置 Pages。

脚本同时验证 Pages 构建提交、线上 `build-info.json` 版本/文件清单和入口页面。只有这些检查通过才打印“发布成功”。这不代替浏览器交互验收，也不代表远端 CI 已通过。当前只发布这一个网页入口。GitHub Pages 不运行 SQLite 或 worker；未来部署服务器时接入同一套界面，不交付本地安装版。

发布目标地址：<https://xuan-ming-liu.github.io/embodied-data-governance-preview/>。

失败后可重新执行；已完成步骤不会自动回滚。如果同名演示仓库已存在，而本地缺少匹配的 `.pages-preview-owner.json`，脚本停止，避免覆盖无关仓库。此文件只保存仓库名与 ID，不保存凭据且不提交；应保留它用于后续发布。身份、状态、可见性或网络检查失败时先处理具体错误。

离线安全回归：`npm run test:publish`，覆盖发布文件篡改、目录越界、额外文件、符号链接、仓库归属、可见性变更失败阻断，以及先恢复公开再 fetch 的顺序。测试不会访问 GitHub。
