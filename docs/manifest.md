# 数据清单与输出契约

## 导入

示例见 [manifest.json](../examples/manifest.json)。选择整个目录时，其根部必须有 `manifest.json`，文件路径相对于该根目录。系统不上传目录，也不会遍历用户没有选择的位置。导入前显示确认；确认后新增独立数据集，其他数据集和任务保留。数据集 ID 已存在时拒绝覆盖；要更新文件证据请在已有数据集中重新关联目录。最多登记 20 个数据集。

| 字段 | 类型与约束 |
| --- | --- |
| schemaVersion | 固定为 1 |
| id / name | 数据集标识 / 名称 |
| episodes | 1–1,000 条记录 |
| episodes[].id | 唯一，字母、数字、下划线、短横线；最多 100 字 |
| taskType / robot / scene / description | 文本；空值可导入，但 Q02 不通过 |
| capturedAt | ISO 日期时间，例如 `2026-12-10T02:00:00Z` |
| duration | 秒，数值，0 < duration ≤ 86,400 |
| tags | 字符串数组，最多 20 个；每项最多 40 字，自动去重 |
| files.front / wrist / state / action | 各包含 `{ "path": "EP-001/front.mp4" }`；路径必须相对目录，不允许 URL、绝对路径或 `..` |
| timestamps.state / action | 秒数组，每组最多 5,000 项；null 作为缺失值保留供检查 |
| cameras.front / wrist | `{ "fps": 30, "frames": 1350 }`，用于核对声明的帧数 |
| joints | 最多 1,000 个 `{ "t": 0, "j1": 0, "j2": 0 }`；t 为秒，关节为度；t 严格递增且在时长内 |

说明文本最多 2,000 字。清单最多 2 MB，目录最多 20,000 个文件。时间戳无效、非递增或缺失会进入检查报告；关节图数据非数值、越界或乱序则在导入时拒绝，以避免绘制错误曲线。

**仅 JSON 清单**：不信任自带 `exists`、`evidence` 或检查状态。文件有引用但未通过目录核验时，Q01 显示未核验。

**目录导入**：以浏览器提供的 File 列表确认文件存在且非空；不会验证文件内容与扩展名相符。视频由浏览器解码预览；状态与动作文件不被解析，时间戳检查依赖清单提供的数组。相机完整性仅核对声明值，不读取实际帧数。

**重新关联**：数据集 ID、轨迹集合和文件路径必须匹配；保留人工说明、标签和排除原因。大小、修改时间或文件证据变化增加轨迹版本，使旧报告失效。没有计算哈希，因此同大小、同修改时间的内容变更可能无法发现。

## 整理输出

两个预设均只保留当前检查通过且未排除的轨迹，应用 `manifest-v1` 输出结构。`standardize`（规范字段并生成清单）将 ur5e 规范为 UR5e；`manifest`（筛选并生成清单）保留机器人型号原值。预设随任务配置一起冻结；已有未记录 preset 的任务沿用 standardize 语义。输出文件为 `episodes.jsonl`，每行一条 JSON：

```json
{"episode_id":"EP-001","source":{"dataset_id":"grasp-local","revision":1},"task":{"type":"抓取","description":"将红色方块放入料盒"},"robot":{"model":"UR5e"},"scene":"工作台 A","captured_at":"2026-12-10T02:00:00.000Z","duration_seconds":45,"tags":["抓取"],"modalities":{"front":{"uri":"EP-001/front.mp4"},"wrist":{"uri":"EP-001/wrist.mp4"},"state":{"uri":"EP-001/state.parquet"},"action":{"uri":"EP-001/action.parquet"}},"evidence_kind":"local"}
```

`evidence_kind` 区分内置 sample 与本地 local 来源。输出 uri 保留原相对路径，传递清单时需另行提供相应原始文件。此格式不是视频数据包，也不代表训练框架标准。

配套下载：

- `exclusions.json`：任务 ID、产出版本、每条被排除记录的 ID、来源版本和原因。
- `provenance.json`：来源数据集、处理配置、映射说明、输入记录版本和文件证据。
- 产出版本由用户填写的 slug 与任务 ID 组合生成；重试沿用同一版本和输入快照。

## 备份

工作区备份使用内部 schemaVersion 3（含 datasets 数组和 activeDatasetId），不是导入清单格式；也兼容恢复旧版 schemaVersion 2。使用「恢复备份元数据」恢复，不能使用普通清单导入。备份包含原任务快照供离线归档；界面恢复会用备份中的数据集元数据替换当前数据集集合，保留当前任务历史和恢复的人工排除原因，清除恢复记录的文件证据、旧报告与旧编辑审计。恢复前请先导出当前备份。备份不包含视频文件。

刷新后已存报告仅表示上次核验结果。重新检查会读取当前标签页的文件证据；未重新关联目录时，文件存在性变为未核验。任务快照内的历史证据不因此改写。
