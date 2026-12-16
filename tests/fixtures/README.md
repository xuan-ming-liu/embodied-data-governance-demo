# 验收夹具

`acceptance/` 是明确标注的人造测试数据，不是真实机器人采集。

- `manifest.json`：4 条、每条声明 2 秒，预期结果在 `acceptance.expected.json` 人工列出。
- G-001 正常；G-002 缺任务说明；G-003 缺 wrist.webm；G-004 的 state[2] 时间戳倒退。
- WebM 是通过 `media-generator.html` 的 Canvas + MediaRecorder 生成的图案测试片，无外部素材。所有相机引用同一段图案，没有双相机物理同步含义。
- `state.json` 与 `action.json` 是非空测试文件；当前检查读取清单中的时间戳，不解析这些文件。
- 录制文件的实际时长约 1.8 秒，清单声明为 2 秒。此差异刻意保留，说明 Q04 仅核对声明，不是视频内容时长认证；播放验收定位到 1 秒。

重新生成：运行 `node scripts/generate-fixtures.mjs` 生成元数据；本地启动项目，打开 `/tests/fixtures/media-generator.html`，下载测试 WebM，复制到每条轨迹的 front.webm 和 wrist.webm，唯独 G-003 不放 wrist.webm。预期结果文件不得由生产检查函数生成。

这些夹具只用于测试，不进入 dist，也不能作为真实业务数据验收的替代。

`tests/e2e/catalog.mjs` 在临时目录生成47条分页元数据，复用G-001的四个文件。机器人、任务、日期、缺说明位置和时长按脚本中的独立规则定义；声明时长与帧数仅测试元数据筛选／统计，不代表复用视频的真实时长。脚本不导入生产筛选函数生成答案，结束后删除临时目录。公开机器人样本由 `public-sample.mjs` 单独验证，不与此夹具混用。
