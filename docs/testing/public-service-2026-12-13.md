# 公开真实数据：本地服务验收

2026-12-13（Asia/Shanghai）。结论：当前服务版在 Berkeley UR5 的固定3条真实轨迹上通过接入、检索、媒体读取、后台整理、导出及故障保护测试。不是全数据集或大规模验收，未测试训练框架。本轮不改产品代码、不改工作库、不推送。

## 数据与来源

选择 [Berkeley UR5 Demonstration Dataset](https://sites.google.com/view/berkeley-ur5/home) 的 LeRobot v2.1 转换版本：[lerobot/berkeley_autolab_ur5](https://huggingface.co/datasets/lerobot/berkeley_autolab_ur5/tree/6306aa91c00b9b0de28831b7fceaa42b8096bb4f)。使用此前下载、本轮重新逐文件校验的固定 commit `6306aa91c00b9b0de28831b7fceaa42b8096bb4f`，没有声称重新下载整个数据集。

本轮13个原始文件（4,829,774字节）全部与固定 SHA-256 和大小相符。用既有离线适配器重新读取 Parquet、逐帧解码视频，生成全新目录，不复用旧报告当作本轮执行结果。Python离线依赖为 pyarrow 22.0.0、PyAV 16.0.1；服务为 Node.js 24.21.0/内置SQLite。

| 源轨迹 | 任务 | 状态/动作采样组数 | 每路解码帧数 | 持续时间 |
| --- | --- | ---: | ---: | ---: |
| 0 | 擦拭布料 | 71 | 71 | 14.2秒 |
| 1 | 擦拭布料 | 76 | 76 | 15.2秒 |
| 2 | 将瓶子放入锅中 | 81 | 81 | 16.2秒 |
| 合计 | 3条，6个视频文件 | 228 | 双视角合计456帧 | 45.6秒 |

当前转换版本状态8维、动作7维，均验证数值有限；不能将它的结构等同于原作者网站描述的原始 NumPy 格式。缺失的绝对采集日期仍为未知，状态曲线单位仍为“源单位未声明”。没有补造日期、单位或视频。

## 执行结果

测试使用独立临时SQLite和真实HTTP服务，整理由独立worker进程完成，退出后清理自身临时库。以下均有断言：

| 场景 | 实际结果 |
| --- | --- |
| 正常登记与规则检查 | 3条均通过当前Q01–Q04规则 |
| 机器人+抓取类型筛选 | 仅得到UR5-000002；按已知日期过滤不会误选未知日期记录 |
| 六个视频通过HTTP读取 | 全部字节哈希与源MP4一致；逐个验证Range请求206及返回字节 |
| 后台任务与下载 | 3输入→3保留、0排除；约45.6秒；实际JSONL的说明、来源ID、revision=1、captured_at=null一致 |
| 人工故障副本 | 第0条删除腕部视频；第1条清空说明，并同时把清单和状态JSON的第2项时间改为0.1秒；分别检出Q01/Q02/Q03及具体位置 |
| 未变更直接复查 | 问题仍存在，不会无条件变通过 |
| 补回可确认说明 | 从固定源tasks.jsonl取得原文，保存后待复查；复查只消除Q02，时间倒退仍失败 |
| 人工排除及整理 | 缺相机记录保持质量失败并人工排除；最终仅保留UR5-000002、16.2秒，另2条排除 |
| 提交后文件内容改变 | 仅改测试副本；任务失败、没有产出，下载被拒绝；恢复原字节后按原快照重试成功 |
| 持久化与原始数据保护 | 重开SQLite仍有说明和完成任务；正常适配目录15个文件哈希不变，13个原始文件仍匹配固定来源 |

**缺文件、缺说明、时间倒退和内容变化均由测试主动制造在副本中，不是发现了公开原始样本的这些缺陷。** 原始样本通过的是所测规则，不能据此判断动作正确或训练适用。

真实逐帧解码由离线适配器完成。服务Q03仍检查清单时间戳，Q04仍检查清单帧数声明。本轮验证媒体HTTP内容，没有重新做浏览器控件/播放解码验收；之前的真实样本浏览器证据见 [原验证记录](../public-dataset-validation.md)。

## 证据与复现

- [实际服务报告](evidence/public-service-2026-12-13/service-report.json)：七组检查、输出范围、源哈希与执行时间。
- [本轮重新适配/解码结果](evidence/public-service-2026-12-13/adapter-result.json)。
- [原始文件逐项校验](evidence/public-service-2026-12-13/original-source-check.json)。
- [完整自动回归日志](evidence/public-service-2026-12-13/verify.log)：47项Node、4项Python、12项服务集成测试通过，语法/依赖/构建白名单通过。
- [被测脚本版本](evidence/public-service-2026-12-13/test-source.json)：基线和本地未提交脚本SHA-256。

新目录保留在 `test-results/public-data/berkeley-ur5/service-20261213/import-ready`；下载结果在同级 `results/healthy-output.jsonl` 与 `results/defect-output.jsonl`。真实数据及导出不进Git和dist；现有服务配置与工作数据库不变。

在已安装离线适配依赖的环境中复现，每次使用不存在的新输出目录：

```bash
python3 scripts/adapters/berkeley_ur5.py \
  test-results/public-data/berkeley-ur5/raw \
  test-results/public-data/berkeley-ur5/service-run-01/import-ready \
  --episodes 0 1 2
npm run test:public:service -- \
  test-results/public-data/berkeley-ur5/service-run-01/import-ready \
  test-results/public-data/berkeley-ur5/service-run-01/results
```

新入口 `scripts/verify-public-service.mjs` 是显式运行的真实数据验收脚本，不让日常离线CI依赖网络或公开数据下载。规模测试与下游消费者对接仍按用户决定暂缓；本次结果只覆盖固定格式的3条小样本。
