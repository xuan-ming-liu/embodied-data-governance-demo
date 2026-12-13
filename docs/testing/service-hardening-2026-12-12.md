# 本地服务可靠性测试报告

日期：2026-12-12（Asia/Shanghai）。结论：本轮前三项已实现并在限定场景验证；规模测试和下游对接按用户要求暂缓。未推送、未部署，未改变现有服务的数据库配置。

## 版本与环境

- 基线提交：`7d29cf8ae4bba0df82bf98c11526db2ee7a5bfc2`；被测对象包含此基线之后的本地未提交更改。不能仅用该提交复现本轮结果；关键源码/测试的 SHA-256 见 [source-hashes.json](evidence/service-hardening/source-hashes.json)。
- Node.js 24.21.0，Python 3.12.3，Node 内置 SQLite；浏览器为实际连接的 Chromium 预览环境。
- 自动测试使用临时 SQLite、HTTP、原始文件和独立 worker 子进程。浏览器使用 `npm run test:service:host` 创建的 8011 隔离服务，不修改 8010 工作数据库中的业务记录。
- 数据：两套独立副本 `service-e2e-1`、`service-e2e-2`，每套 G-001～G-004；视频为文字/色块测试素材，不是真实机器人采集。预期由人工夹具事实确定，不通过生产规则生成。

## 交付与实际验证

| 需求 | 实现与通过条件 | 结果/证据 |
| --- | --- | --- |
| 在线备份 | SQLite 事务一致快照，含已提交 WAL；校验版本、完整性、索引与 JSON 记录的一致性、SHA-256 | 自动恢复场景通过；[verify.log](evidence/service-hardening/verify.log) |
| 恢复不覆盖现有库 | 新目标才允许发布；拒绝已有文件及 WAL/SHM/journal；无效备份不留下可启动半成品 | 覆盖拒绝、损坏、未来版本、缺失备份、坏记录测试通过 |
| 恢复后任务行为 | 完成任务及结果原样保留；queued/running 改失败并保留快照，人工重试后重新核验输入 | 真实执行恢复后的任务成功；幂等键、审计、输入与产出均核对 |
| 当前工作数据恢复演练 | 备份当前实际工作数据库，在独立新库恢复，不切换原配置 | 1 数据集、1 已完成任务；数据集及完成任务逐字段相等；[restore-drill.json](evidence/service-hardening/restore-drill.json) |
| 人工排除/撤销 | 原报告和元数据 revision 不变；数据集 version 递增；独立操作依据与历史；旧任务快照不变 | API/CAS/持久化/复查保留通过；界面预览由 2+2 变 1+3，撤销后恢复 2+2 |
| 未保存编辑保护 | 值相对基线发生变化才提示；取消保留；确认丢弃；恢复原值不误报；提交保护同页其他表单 | 两轮编辑与任务表单场景，以及额外同页草稿场景通过 |
| 可重复服务 E2E | 新数据库和独立夹具重复登记→搜索→媒体→编辑复查→排除撤销→问题定位→任务→下载→刷新 | 同一 `service-scenario.mjs` 经 CUA 执行两轮通过；[browser-checks.json](evidence/service-hardening/browser-checks.json) |
| 测试环境生命周期 | 随机端口、空数据库、隔离根目录，退出清理自身临时数据 | [e2e-host-smoke.json](evidence/service-hardening/e2e-host-smoke.json) |

备份不含媒体文件；它保存的报告是备份时的历史证据。恢复后需核对 roots、复查当前目录；外部媒体内容变化会使任务输入哈希校验失败，不会通过恢复备份修复文件。

## 浏览器独立预期及结果

| 检查点 | 独立预期 | 第1轮 / 第2轮 |
| --- | --- | --- |
| 初始目录 | 4 条、8 秒；仅 G-001 通过 | 通过 / 通过 |
| 搜索 G-002 | 仅一条、2 秒、缺任务说明 | 通过 / 通过 |
| G-001 媒体 | 两路实际解码、定位1秒、可播放暂停 | readyState=4，无错误；短片检查点两路时间一致 |
| G-002 修改 | 丢弃草稿未保存；保存后待复查；复查后通过 | 通过 / 通过 |
| G-001 人工排除 | 保留 G-002，其他3条排除；G-001质量仍通过 | 通过 / 通过 |
| 撤销决定 | 不修改已有质量结论；重新允许符合规则的 G-001 | 通过 / 通过 |
| G-004 证据定位 | `state[2]`，0.5秒 | 通过 / 通过 |
| 下载内容 | 仅 G-001、G-002；合计4秒；G-002来源revision=2 | [第1轮 JSONL](evidence/service-hardening/browser-output-1.jsonl) / [第2轮 JSONL](evidence/service-hardening/browser-output-2.jsonl) |
| 来源隔离 | 每轮输出只指向本轮数据集 | 通过 / 通过 |
| 页面刷新 | 已保存说明、报告与已完成任务保留 | 通过 / 通过 |

两轮共12个场景检查点，另验证1个同页草稿保护场景。捕获的浏览器警告/错误列表为空；不等价于已完成全部浏览器兼容性测试。媒体为短测试片，不据此承诺长视频同步精度或性能。

![第二轮任务结果](evidence/service-hardening/browser-result-2.png)

## 自动回归与测试有效性

`npm run verify` 通过：47 项 Node 业务/播放器/草稿测试、4 项 Python 适配测试、12 项服务集成测试；语法、相对导入、依赖边界/循环检查及构建白名单通过。`git diff --check` 通过。未引入 TypeScript 或完整 lint，不把语法检查称为类型检查。

`npm run test:mutations` 在独立副本中注入四个缺陷，均产生断言失败而被检出，原工作源码不改动：忽略报告版本失效、允许失败轨迹输出、忽略人工排除、恢复后不暂停未完成任务。每个变异测试先验证未修改基线通过；启动失败或语法错误不计为检出。[mutations.log](evidence/service-hardening/mutations.log)。

本轮同时修正了 HTTP 中误留的 GET `/api/datasets/:id/plan` 分支（引用未定义 input）；该接口契约为 POST，GET 现返回404，并有回归断言。校正人工夹具预期文件中腕部缺失文件的扩展名为 `.webm`，与真实夹具一致。

## 复现与维护

```bash
npm run verify
npm run test:mutations
# 具备 CI 配置所列 Playwright/Chromium 测试环境后：
npm run test:e2e:service
# 交互执行同一场景时使用隔离服务：
npm run test:service:host
```

无头入口 `tests/e2e/service.mjs` 自动启动/关闭临时服务、执行两轮、保留日志与下载；CI 已添加入口。**本轮实际执行了共享场景的 CUA 版本及服务启动/清理检查，没有执行无头 Playwright 启动器或远端 CI。**不能将两种适配器混称为都已通过。

职责：`server/backup.mjs` 负责快照和恢复；`src/domain/usage-decision.js` 负责人工决定；`web-service/drafts.js` 负责草稿生命周期，`edit-guard.js` 负责纯基线判断；`tests/e2e/service-scenario.mjs` 为唯一共享浏览器断言主体。运维命令、切换/回退步骤和数据边界见 [local-service.md](../local-service.md)。

## 未覆盖与暂缓

- 第4项规模/长轨迹测试、第5项下游消费者对接：用户明确暂缓，未执行。
- 无头启动器/远端 CI、不同浏览器的原生刷新/关闭提示、磁盘耗尽和断电、异地备份、备份调度与保留策略：未验收。页面内部离开保护已有实际浏览器证据。
- 多人鉴权/授权、原浏览器工作区自动迁移和全 UI 整合：不属于本轮前三项。当前仍仅限本机单用户。
- 备份未切换为工作库；真实业务数据没有替换或删除。新功能正式使用时需重启 8010 的旧 Node 进程并刷新页面。
