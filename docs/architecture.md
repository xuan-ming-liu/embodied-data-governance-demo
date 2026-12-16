# 开发与扩展

当前版本 0.3：GitHub Pages 上的单一网页工作台，数据集与任务保存在当前浏览器。使用原生 ES modules；运行不依赖第三方包。通过静态构建收集运行文件，不做转译。技术选择与暂缓事项见 [决策记录](decisions/001-workbench-foundation.md)。

## 阅读入口与职责

| 位置 | 职责 | 修改入口 |
| --- | --- | --- |
| `src/app.js` | 组装依赖、获取工作区写锁、注册命令 | 新的应用级适配器或生命周期 |
| `src/application/context.js` | 持久状态、临时界面状态和提交入口 | 保存策略；禁止绕过提交入口 |
| `src/application/controllers/` | 数据集、目录、轨迹、任务的操作协调 | 增加业务操作 |
| `src/application/forms.js` | 表单输入转为领域命令 | 表单校验和提交 |
| `src/application/router.js` | hash 路由、数据集范围与离开保护 | 新页面或深链接 |
| `src/application/renderer.js` | 组合页面、恢复表单、挂载／销毁播放器 | 页面生命周期 |
| `src/application/task-runner.js` | 浏览器任务步骤、错误恢复、结果提交 | 本地执行流程 |
| `src/domain/` | 导入契约、规则、筛选、元数据版本、快照、产出、工作区迁移 | 业务行为的唯一实现 |
| `src/services/` | 存储、文件选择结果读取、下载 | 接入外部能力 |
| `src/ui/` | HTML 模板、通用控件、媒体与曲线 | 布局和用户操作入口 |
| `src/data/sample.js` | 内置模拟数据 | 演示夹具，不用作真实数据解析器 |
| `tests/` | 风险驱动的业务回归、独立夹具及浏览器闭环 | 行为变更对应测试 |

依赖方向：应用层组合领域、适配器和界面；领域层只使用领域模块与内置数据；UI 可以读取纯领域派生值，但不得直接存储或请求服务。`npm run check` 检查边界及循环引用。`services/storage.js` 和 `domain/legacy-state.js` 保留 v2 兼容与旧回归，应用入口使用 `WorkspaceRepository`，不要再向旧单数据集适配器添加功能。

## 状态与提交

持久结构是 `{ schemaVersion: 5, revision, activeDatasetId, datasets, tasks, versions, profile, imageConfigs, savedAt }`。`state.dataset` 仅为当前数据集投影，不保存第二份副本。表格勾选、筛选、弹窗草稿和播放器位置在 `ui`；`File` 对象按数据集保存在内存 Map，不进 localStorage。

操作先调用领域函数得到候选状态，再由 `commitWorkspace` 写入存储，成功后才替换内存状态。适配器校验存档、检查预期 revision、核对 4 MB 预算，最后调用 `setItem`。保存失败不能显示“完成”，也不清空原存档。

同源工作区使用 Web Locks 保证只有一个写入标签页，其他标签页可浏览、切换数据集但不能提交。存储事件提示重新加载；不支持 Web Locks 时保守进入只读。这是前端防误写机制，不是服务器权限控制。刷新后的主标签页将中断的 running 任务变为 failed；只读标签页绝不能恢复另一标签页的活跃任务。

v2 → v3 迁移保留旧键 `embodied-workbench:v2`，成功验证并写入 `embodied-workbench:v3` 后才使用新结构。旧键不是持续备份，升级后的编辑仅保存在 v3；回退前应导出当前备份。

## 证据、版本与结果

1. 清单导入只接受元数据，不能携带可信“文件存在”结论。目录选择基于实际 File 路径、大小和修改时间建立证据。
2. 人工编辑、关联文件或来源采样变化会增加轨迹 revision，原报告显示待复查。重新检查前重新取当前文件证据；刷新导致 File 丢失时标记未核验，不沿用历史存在性。
3. 创建任务冻结数据集标识、轨迹版本、字段、文件引用、排除原因及规则配置。以后切换数据集或修改说明不会改变这份快照。
4. 状态只允许 queued → running → completed / failed，failed → queued。重试使用原快照；旧规则版本任务不由新规则悄悄重算，而是提示重新检查并建任务。
5. 字段映射只执行一次，使用同一结果记录进度并提交产出。输出与 completed 状态同一次存储提交。输入集合等于保留与排除集合的互斥并集；每条输出带来源数据集与轨迹版本。

快照冻结的是元数据及检查证据，不是视频内容。当前未计算内容哈希、未复制媒体，不能保证外部文件之后没有变化。

## 媒体与页面生命周期

仅关联实际视频后才创建 object URL 与 video；无视频时禁用播放并说明原因。曲线来自清单的 joints；内置曲线标注模拟采样。双视频以主视角校时，不承诺逐帧同步。每次重新渲染先销毁上一个播放器、解除事件并回收 object URL；真正离开页面时清理，取消离开提示不会破坏播放器。

表单草稿在重渲染后恢复，只有相对初始值发生变更才提示未保存。所有输入文本经过 `esc` 进入模板，不允许通过元数据注入 HTML。

## 如何增加能力

- 新质量规则：修改 `domain/quality.js` 并更新规则版本；补独立正常／异常／缺证据断言；证据格式沿用 rule、position、message、time。
- 新处理预设：修改 `domain/tasks.js`；预设配置必须冻结；检查输出内容而非只检查成功提示。
- 新外部格式：先做格式适配并落到 manifest 契约，不直接在页面解析；准备有明确预期的文件样本。
- 服务端接入：先定义异步 repository／任务接口与冲突语义，再迁移对应应用操作；不能直接把同步 localStorage 函数换成 fetch。规则以服务端为权威，原始文件只读。
- Vue/TypeScript 迁移：先迁移一条目录→详情切片，复用领域测试与契约；不能同时重写规则和更换视图以致无法区分回归来源。

执行 `npm run verify`、`npm run test:mutations`；具备 Playwright 的环境再执行 `npm run test:e2e`。发布和未覆盖项见 [验收记录](validation.md)。

## 导入边界

`domain/manifest-fields.js` 集中校验文本、标签和带时区的日历时间；`domain/import.js` 组装轨迹契约；`services/files.js` 校验单根目录与路径唯一性。重新关联刷新来源事实，保留人工字段及审计；来源变化必须使报告失效。应用层的导入占用状态只由实际持有它的请求释放，失败或重复请求不能发布部分状态。对应断言见 `tests/import.test.js` 和 `tests/application.test.js`。

静态检查覆盖 src、scripts 与 tests 的语法及相对导入；依赖边界检查覆盖运行模块。它们不替代类型检查或完整 lint。

## 历史后端验证切片（不属于当前网页交付）

server/ 与 web-service/ 是 2026-12-12 的后端验证资产，契约与历史复现说明见 [local-service.md](local-service.md)。2026-12-13 已确定只交付 src/ 的网页入口，停止扩展第二套产品界面。后续以这些经过测试的服务能力为参考，在 src/services 和 application 的边界接入异步 API、处理并发及迁移；共享 domain 规则，保留原有回归，不能直接将同步 localStorage 调用替换成 fetch。详见 [ADR 003](decisions/003-single-web-delivery.md)。


服务维护新增 `server/backup.mjs`（在线快照及只恢复到新库）和 `src/domain/usage-decision.js`（独立于质量的人工决定）。前端草稿生命周期在 `web-service/drafts.js`，纯比较逻辑在 `edit-guard.js`；API 协调仍由 app.js 负责。语法、相对引用、依赖环检查已覆盖 server 和 web-service。回归入口与测试证据见 [可靠性报告](testing/service-hardening-2026-12-12.md)。

## 前端用户中心与版本中心（2026-12-14）

见 [数据集版本设计](dataset-versions.md)。增加独立的 profile、versions 领域模块与版本文件适配器；普通整理任务语义不变。当前数据集和版本共享校验。数据集版本文件指纹在 services 层计算，不在 UI 实现业务规则。当前目录文件与历史版本下载文件使用不同内存 Map，防止回溯时污染当前媒体证据。schema 4 原子升级旧 v3 存档；同一存储键与 Web Lock 保留。

## 镜像配置管理（2026-12-15）

`domain/images.js` 集中配置校验、CRUD、检索及 Dockerfile 草稿生成；`application/controllers/images.js` 协调提交／下载；`ui/images.js` 和 `ui/image-dialogs.js` 只呈现配置。沿用同一个提交入口、草稿保护、只读锁与备份适配器。schema 5 从 v2/v3/v4 迁移，保留存储键；v4 增加空 imageConfigs，不改变数据集、历史版本、任务和资料。预置模板为只读常量，用户配置以独立记录保存；没有构建状态机或模拟日志。契约和后续接入边界见 [镜像配置管理](image-registry.md)。

版本深化：`version-diff.js`纯比较声明数据，不包含临时检查证据；界面复用于版本详情与恢复确认。版本title/note为兼容旧存档的可选展示字段，validateVersions负责边界校验，annotateVersion仅替换这两个字段。导入解析在轨迹边界附加记录序号／ID和路径字段位置，依旧完整解析成功后才提交。新增异常交互回归入口为 `npm run test:e2e:recovery`，与其余三条共同纳入CI。

## 整理与版本操作呈现（2026-12-16）

`ui/task-creation.js` 从既有dialog路由独立出来，使用 `planOutput` 呈现完整输入和排除依据，不复制筛选规则；`ui/task-result.js` 只读取已完成任务的冻结产出，置顶下载入口，不根据当前数据重算。`ui/version-download.js` 在详情与下载弹窗复用内容和操作。

`domain/versions.js` 的 `versionPackageIssue` 提供缺路径／缺指纹的静态预检，由UI和 `services/version-files.js`共用，避免两套判定。预检通过后，服务仍核对当前文件可用性、128 MB限制及实际内容哈希。工作区schema、处理预设和任务状态机均未改变。新增 `tests/task-guidance.test.js` 和 `test:e2e:usability`，与目录范围回归共同约束界面与实际下载一致。

## 文件接入反馈（2026-12-16）

`domain/file-summary.js` 计算清单引用的去重统计和重关联修订变化；`ui/file-feedback.js` 呈现导入明细与关联回执，`ui/media-feedback.js` 集中当前媒体可用性及错误解释。重关联由原数据集controller调用原有领域合并逻辑；只有commit成功后才发布新的File Map和临时回执。切换数据集清除回执，回执不加入存档，不改变schema。

播放器以当前File引用判断可访问性，不把历史存在性当作当前目录核验。每次切换视角递增generation，旧video事件及延迟完成的play请求不能覆盖新视角；仅暂停旧请求中的视频。解码错误按相机展示，切换到正常视角可恢复播放。相机可解码与Q01文件存在性是不同结论。

新增 `tests/file-feedback.test.js`、播放器延迟事件回归与 `test:e2e:intake`；覆盖保存失败不发布、统计去重、错误目录整批拒绝、人工修改及历史快照保留、损坏媒体与刷新关联状态。浏览器脚本纳入现有CI，远端运行结果需另行确认。
