# 历史后端技术验证：契约与维护

> 2026-12-13 范围调整：此文仅供开发者复现历史后端验证。它不是当前产品的第二个交付版本，演示用户无需执行下列命令。当前统一使用 GitHub Pages 网页；后续服务器能力接入同一套界面，见 [ADR 003](decisions/003-single-web-delivery.md)。

2026-12-12 · 第一条服务端闭环。此版本仅限本机单用户，不是多人生产部署。原浏览器工作台继续由 `npm run dev` 启动，两种模式的数据独立；没有静默迁移 localStorage。

## 启动

已在 Node.js 24.21.0 验证；服务使用该运行时的内置 node:sqlite，不依赖额外数据库安装。前端原有 Node >=20 要求不代表服务端支持 Node 20。

```bash
cp server.config.example.json server.config.json  # 仅首次配置，勿覆盖已有配置
npm run start:service
```

打开 http://127.0.0.1:8010/ 。必须使用这个地址，Host/Origin 校验不接受任意域名。服务只监听 127.0.0.1；没有修改主机防火墙、代理或权限。浏览器关闭不停止后台进程。停止服务使用 Ctrl+C，再次运行同一命令可继续读取数据库。

默认配置只包含人工 acceptance 夹具。配置中的 roots 将逻辑数据源名映射到管理员选择的本地根目录；浏览器只能提交逻辑名和根目录下的相对目录。目录根部需 manifest.json，格式见 manifest.md。文件使用只读句柄，不复制、转码或补全视频。缺失文件记录为检查失败，符号链接直接拒绝。

`server.config.json`、`.local-data/` 被 Git 忽略。不要把含客户路径的配置、SQLite、媒体或备份加入公开仓库。GitHub Pages 只能运行旧静态工作台，无法运行此服务。

## 操作闭环

1. 数据资产：选择数据源、相对目录（夹具根目录留空），登记并检查。
2. 打开目录：搜索、分页、选择轨迹；打开记录查看真实媒体、质量证据。
3. 在 G-002 补充说明与修改依据；返回目录重新检查，使编辑后的报告更新。
4. 选择 G-001～G-004，填写任务名和产出标识，提交后台任务。
5. 处理任务中刷新状态，查看日志、保留／排除及来源，下载 JSONL。预期 2 保留／2 排除，4 秒。
6. 刷新页面或重启服务，已有登记、编辑、报告、任务和产物仍在数据库中。

服务界面是首条接入切片：已复用原播放器接入双视角校时、时间轴、采样曲线和问题定位；已补齐人工排除/撤销、独立操作记录和表单离开保护；服务数据库备份恢复由维护命令提供，不设浏览器上传恢复入口。不能把两种模式的能力相加后宣称统一平台全部完成。

## 模块与数据边界

| 模块 | 职责 |
| --- | --- |
| server/main.mjs | 读配置、启动 HTTP 和 worker，退出管理 |
| server/http.mjs | HTTP 边界、同源保护、请求限额、只读媒体流 |
| server/store.mjs | SQLite 表、事务、版本冲突、任务持久化 |
| server/source.mjs | 受控路径、只读文件、流式 SHA-256、来源核验 |
| server/service.mjs | 登记、编辑、复查、幂等任务提交 |
| server/backup.mjs | 在线 SQLite 快照、校验及恢复到新文件 |
| web-service/drafts.js / edit-guard.js | 表单基线、离开确认、同页其他草稿保护 |
| server/worker.mjs | 原子领取、租约、执行、故障恢复 |
| src/domain/* | 复用的规则、编辑、任务快照和清单映射；不复制业务算法 |
| web-service/* | 单独的服务界面与 HTTP 调用；不访问 localStorage |

数据库 schema v1：datasets 保存数据集版本与有效载荷；tasks 保存幂等请求、状态、租约及冻结输入和产物。采用 SQLite WAL、busy timeout，写入版本通过 UPDATE 的 revision 条件比较。当前是完整数据集 JSON 存储，不是已优化的大规模索引数据库。

版本高于当前支持时拒绝打开。升级需要显式迁移与回归测试。备份使用下文在线快照命令，不要在运行中只复制主数据库文件。

## API 契约

POST 必须 application/json 和 X-EDG-Client: workbench；请求体最多 64KB。Host 必须匹配本机监听地址；提供 Origin 时必须同源。它们防止普通跨站浏览器请求，不是用户登录鉴权；同机进程仍可调用 API。

| 接口 | 行为 |
| --- | --- |
| GET /api/roots | 只返回逻辑数据源名 |
| GET /api/datasets | 数据集摘要 |
| POST /api/datasets | rootId、directory，登记与检查；重复返回409 |
| GET /api/datasets/:id | 数据集、来源和报告 |
| GET /api/datasets/:id/catalog | query、robot、taskType、scene、from、to、quality、page、size；size 1–100 |
| POST /api/datasets/:id/episodes/:episode | version、description、tags、reason；版本冲突409 |
| POST /api/datasets/:id/episodes/:episode/decision | version、excluded（布尔）、reason（1–500字）；CAS冲突409；保留独立decisionAudit |
| POST /api/datasets/:id/check | version；重读目录与内容后复查 |
| POST /api/datasets/:id/plan | version、ids；返回服务端保留ID及排除依据，不创建任务 |
| POST /api/tasks | datasetId、version、ids、name、slug、preset；Idempotency-Key 必填 |
| GET /api/tasks / :id | 任务状态、日志和结果 |
| POST /api/tasks/:id/retry | 仅失败任务，可按原输入重试 |
| GET /api/tasks/:id/output | 完成后下载自定义 Episode Manifest v1 JSONL |
| GET /api/media/:dataset/:episode/:modality | 仅 front/wrist 的已登记引用，支持单个 bytes 范围；越界416 |

同幂等键、相同请求返回同一任务；不同请求409。客户端必须刷新后处理冲突，不能静默覆盖。当前幂等请求按 JSON 序列化比较，字段顺序变化也会视为不同请求。

## 执行与恢复语义

任务在数据库中 queued→running→completed/failed；failed→queued 保留原快照并增加尝试次数。worker 每250ms领取，事务保证只领取一次；租约30秒，每5秒续约。worker 被杀后，下一 worker 在租约过期后将 running 标失败，不无条件标完成。用户可明确重试。旧尝试不能覆盖新尝试结果。

提交冻结元数据、来源版本、文件路径及登记/复查时的内容哈希。执行前重新读取文件核验 SHA-256（包括缺失状态）；内容变化则失败且不产生输出，恢复原文件才可重试，否则重新检查并创建新任务。任务只生成元数据清单，完成与完整产物在同一数据库事务中写入。

哈希是检查时的证据，不是媒体不可变快照；外部文件在验证之后仍可能改变，产出引用原文件而不保证未来字节不变。源目录必须由可信本机操作者管理；组件逐级拒绝符号链接不构成对恶意并发更换目录的完整沙箱。多人/不可信输入场景需重新设计文件访问隔离、认证及审计。

## 验证及限制

运行 `npm run verify`（含 test:server），质量或任务修改另运行 `npm run test:mutations`。服务测试使用临时目录、真实 SQLite、HTTP 和子进程，测试结束清理自己的临时数据。服务集成测试现为12项场景，另有播放器协调/生命周期、使用决定及编辑保护领域测试。场景覆盖：端到端接口与下载、路径、CAS/事务、同长度内容变化、租约/旧尝试隔离、独立进程执行、真实进程杀死及恢复、恶意请求与登记后链接替换。

进程崩溃测试通过时钟参数设置过期租约，避免等待30秒；真实创建并杀死子进程，不能解释为已测所有断电/磁盘故障。HTTP Host 测试使用原始 http 客户端，避免 fetch 的 Host 改写造成错误测试结论。

已完成服务界面核心闭环浏览器验收和在线备份恢复演练，最新记录见 [可靠性测试报告](testing/service-hardening-2026-12-12.md)。尚未验收：大规模目录扫描/哈希性能、多人权限、原工作区迁移、全界面交互矩阵、持续媒体同步精度和无头启动器/远端 CI。每个新格式必须有独立样本和消费者契约。当前 Q03/Q04 仍主要检查清单声明，未扩展为服务端视频内容质量分析。


## 人工决定与编辑保护

轨迹详情中的“排除此轨迹”“撤销人工排除”均要求填写操作依据。决定写入 SQLite，保留独立 `decisionAudit`；不增加元数据 revision、不修改检查报告，数据集 version 仍递增以保护并发提交。重新检查不会清空决定。已创建任务的 input 保持原状，撤销失败轨迹的排除仍然会被原质量规则拦截。

离开编辑页、登记表单或任务表单时，只有值相对于初始值发生变化才提示。取消后保留草稿与播放器；确认后丢弃未保存内容。提交某张表单前也会保护同页另一张表单的草稿。服务端保存失败不会清空草稿；版本冲突需要刷新后重新核对。刷新/关闭页签注册了浏览器原生 beforeunload 保护，其展示由浏览器决定，不能防止强制关闭进程。

## 在线备份与恢复

在项目根目录执行（目录名示例每次应更换）：

```bash
mkdir -p .local-data/backups
npm run service:backup -- create .local-data/workbench.sqlite .local-data/backups/manual-01
npm run service:backup -- restore .local-data/backups/manual-01 .local-data/restored-01.sqlite
```

`create` 在服务仍运行时使用 SQLite `VACUUM INTO` 创建事务一致快照，包含已提交 WAL 数据。备份目录包含 `database.sqlite` 与 `backup.json`（版本、时间、SHA-256、记录数）。命令校验 SQLite 完整性和应用记录一致性后才报告成功；已存在的备份目录拒绝覆盖。快照不包含复制开始后新提交的业务操作。

`restore` 校验格式、校验和、数据库版本、完整性和记录数，在私有临时目录准备新库，再原子发布到不存在的目标路径。已有目标或 WAL/SHM/journal 辅助文件均拒绝覆盖。完成任务及输出保留；queued/running 任务改为 failed 并追加恢复原因，不自动重复执行；确认数据源无误后可以按原快照重试。媒体缺失或内容变化仍由 worker 校验拒绝，不会恢复视频。

正式切换顺序：确认原始媒体根目录仍可用 → 停止旧服务（Ctrl+C）→ 将 `server.config.json` 的 `database` 改为新库路径并核对 roots → 重启服务 → 复查数据目录和任务后再人工决定重试。保留旧库及备份；回退时停服务、恢复旧路径再启动。不同数据库切换后的新操作不会自动合并。

备份是含任务与数据说明的本地敏感资产，只用于可信操作者自己的备份；SHA-256 检出损坏，不是签名或不可信备份的安全审查。数据库和媒体应分别保留副本；本轮不提供异地存储、自动备份周期、备份保留策略或断电耐久性承诺。

## 可重复浏览器测试

`npm run test:e2e:service` 使用现有测试环境的 Playwright/Chromium：自动创建临时根目录、两套独立人工夹具、空数据库和随机端口服务；连续运行两轮，再退出服务并清理自身临时数据。输出在 `test-results/service-e2e/`。它不使用 `server.config.json`、`.local-data/workbench.sqlite` 或真实样本；可与开发服务并行运行。

`npm run test:service:host` 用于交互验收同一套场景，在 8011 启动隔离测试服务，根目录下有 run-1/run-2。Ctrl+C 后停止并清理临时夹具，下次运行重新开始。`tests/e2e/service-scenario.mjs` 是两种运行方式共用的断言主体；维护场景时只改这一个文件，禁止用 API 跳过表单操作。无头 runner 已接入 CI 配置，但本轮实际执行的是 CUA 浏览器适配器，不将配置存在写成远端 CI 已通过。
