# 私有源码与公开演示发布

源码仓库：`xuan-ming-liu/embodied-data-governance-demo`（发布前必须确认私有）。公开站点：`xuan-ming-liu/embodied-data-governance-preview`，只包含通过白名单和哈希校验的 `dist/`。浏览器必须下载前端 JavaScript，因此公开网页的前端代码仍然可读；服务端、测试、文档和用户数据不进入公开仓库。

在能使用 `gh` 已登录凭据的终端，先运行 `npm run verify`，检查并提交修改，再运行：

```bash
npm run build
python3 scripts/publish_github.py             # 仅本地核验，不访问 GitHub
python3 scripts/publish_github.py --publish   # 执行发布
```

发布会先核验账号、远端仓库身份和分支祖先关系，再将原仓库改为私有。只有 API 确认私有后才推送源码；不会强制推送或自动合并。随后创建独立公开演示仓库，推送运行文件并配置 Pages。旧 GitHub Free Pages 地址可能随原仓库私有化停止服务。

脚本同时验证 Pages 构建提交、线上 `build-info.json` 版本/文件清单和入口页面。只有这些检查通过才打印“发布成功”。这不代替浏览器交互验收，也不代表私有仓库 CI 已通过。GitHub Pages 不运行 SQLite 或 worker，完整服务需要另行部署。

发布目标地址：<https://xuan-ming-liu.github.io/embodied-data-governance-preview/>。

失败后可重新执行；已完成步骤不会自动回滚。如果同名演示仓库已存在，而本地缺少匹配的 `.pages-preview-owner.json`，脚本停止，避免覆盖无关仓库。此文件只保存仓库名与 ID，不保存凭据且不提交；应保留它用于后续发布。身份校验、可见性更改或网络失败时，先处理具体错误，不能绕过私有化检查。

离线安全回归：`npm run test:publish`，覆盖发布文件篡改、目录越界、额外文件、符号链接、同名仓库归属及私有化失败禁止推送。测试不会访问 GitHub。
