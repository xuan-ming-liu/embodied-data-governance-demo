# Berkeley UR5 公开真实样本验收

2026-12-16：在当前单一网页重新完成真实双视频、检查整理、版本保存／恢复、ZIP字节核验及解压重新登记的独立headless验收。测试前后原始13个文件哈希一致。新报告与复现入口见 [公开样本闭环与目录范围验收](testing/public-catalog-2026-12-16.md)。以下为首次适配与验收的历史记录；未覆盖项以新报告为准。

状态：本文记录固定版本的3条真实轨迹在浏览器工作台的原验收。2026-12-13又对当前SQLite服务和独立worker完成真实样本测试，见 [服务版验收](testing/public-service-2026-12-13.md)。两者均不等于全平台、全数据集、全LeRobot版本或生产性能验收。

## 来源与选择

- 原作者：[Berkeley UR5 Demonstration Dataset](https://sites.google.com/view/berkeley-ur5/home)，Lawrence Yunliang Chen、Simeon Adebola、Ken Goldberg。
- 下载版本：[lerobot/berkeley_autolab_ur5](https://huggingface.co/datasets/lerobot/berkeley_autolab_ur5)，数据卡标注 CC BY 4.0。保留原作者署名、数据卡和修改说明；没有重新分发媒体到 GitHub。
- 固定 commit：`6306aa91c00b9b0de28831b7fceaa42b8096bb4f`。实际 `meta/info.json` 为 LeRobot v2.1、5 fps；不能按 main 分支的新版目录结构解析。
- 选择 episode 0、1、2：前两条擦拭，第三条将瓶子放入锅中。共下载 13 个文件、4,829,774 字节，包括原始 Parquet、两路 RGB MP4 和来源说明。第三路 image_with_depth 未下载、不在本次范围。
- 逐文件 URL、大小与 SHA-256 见 [固定来源清单](../scripts/adapters/berkeley-ur5-source.json)。全部原始文件在测试后的哈希仍相同。

| 源 episode | 平台轨迹 | 状态/动作记录数 | 每路视频实际解码帧数 | 时长 |
| --- | --- | ---: | ---: | ---: |
| 0 | UR5-000000 | 71 | 71 | 14.2 秒 |
| 1 | UR5-000001 | 76 | 76 | 15.2 秒 |
| 2 | UR5-000002 | 81 | 81 | 16.2 秒 |
| 合计 | 3 条 | 228 | 两路合计 456 帧 | 45.6 秒 |

## 适配与明确未知项

[离线适配器](../scripts/adapters/berkeley_ur5.py) 只支持上述固定样本。适配前核对来源哈希；读取实际 Parquet，校验轨迹/帧编号、状态 8 维、动作 7 维、任务索引和时间基准；用 PyAV 逐帧解码验证视频与记录数量、5 fps 一致。视频原样复制；完整状态/动作向量分别写入 JSON，供后续工具消费；网页显示前两个状态分量，未生成或补全任何采集数据。

- 原文件不提供绝对采集日期。界面显示「来源未提供」，产出为 `captured_at: null`，日期筛选不把它当作已知日期。
- 不将 state[0]、state[1] 冒称关节角。图例显示源字段名称和「源单位未声明」，数值不转换。
- `robot=UR5` 来自原作者数据集身份（info.json 的 robot_type 是 unknown）。场景是按数据集归类的工作台；任务类型是按任务文本制定的人工分类。任务说明来自 tasks.jsonl。
- `duration=记录数/5`，源相对时间戳原样保留；末帧时间比视频结束早一个采样周期。
- 产出目录附 `provenance.json`，记录每条轨迹的源 Parquet、视频路径、哈希、解码帧数及适配说明，并附原数据卡。
- 网页本身仍不解析任意 Parquet，也不在 Q04 中解码视频。此处逐帧验证由离线适配器完成，不代表网页已经具有通用视频质量检测。

## 实际验证

1. 页面登记 3 条轨迹，初始规则检查均通过；按「抓取搬运」筛选只得到 UR5-000002。
2. 抓取轨迹双视频 readyState=4、无媒体错误，时长均为 16.2 秒；播放按钮进入暂停状态。
3. 定位 6 秒，两路 currentTime 均为 6；图中 state[0]=0.37983、state[1]=0.24995，与源 Parquet 第 30 帧独立核对一致。
4. 页面创建并执行整理任务，3 输入 → 3 保留／0 排除。实际下载 JSONL 独立读取，ID、revision=1、原任务说明、未知日期与总时长 45.6 秒一致；页面错误／警告日志为空。
5. 命令行验收仅在内存副本中注入故障：第 0 条移除腕部文件证据，第 1 条清空说明并让 state[2] 时间戳倒退至 0.1 秒。Q01/Q02/Q03 分别检出；整理保留第 2 条，排除第 0、1 条，产出 16.2 秒。这些是人工测试缺陷，不能归因于公开数据集。原始文件和已登记正常数据未被破坏。
6. 新增未知日期、源曲线标签与转义、适配维度/时间/任务错误及来源哈希变化回归测试。完整检查结果见 [验证记录](validation.md)。

![真实瓶子抓取轨迹，6 秒定位](images/public-ur5-preview.png)

## 本地位置与复现

当前原始文件：`test-results/public-data/berkeley-ur5/raw`；可在网页选择的目录：`test-results/public-data/berkeley-ur5/import-ready`。均被 Git 忽略，不进入 dist。网页刷新后需重新关联 import-ready 目录，视频 File 不会永久保存在浏览器中。

若需要重新下载，在项目根目录执行以下 Python 代码。仅使用固定来源清单，下载后核对哈希；已有不同内容的文件会报错，不覆盖。

```python
import hashlib, json, pathlib, urllib.request
root = pathlib.Path('test-results/public-data/berkeley-ur5/raw')
lock = json.loads(pathlib.Path('scripts/adapters/berkeley-ur5-source.json').read_text())
for entry in lock['files']:
    target = root / entry['path']
    target.parent.mkdir(parents=True, exist_ok=True)
    if not target.exists():
        with urllib.request.urlopen(entry['url'], timeout=60) as response:
            content = response.read(entry['bytes'] + 1)
        assert len(content) == entry['bytes']
        assert hashlib.sha256(content).hexdigest() == entry['sha256']
        target.write_bytes(content)
    assert hashlib.sha256(target.read_bytes()).hexdigest() == entry['sha256']
```

Python 3.10+；离线解析依赖与前端运行依赖分离。可在独立虚拟环境安装：

```bash
python3 -m pip install -r scripts/adapters/requirements.txt
python3 scripts/adapters/berkeley_ur5.py \
  test-results/public-data/berkeley-ur5/raw \
  test-results/public-data/berkeley-ur5/import-ready \
  --episodes 0 1 2
npm run test:public -- test-results/public-data/berkeley-ur5/import-ready
npm run verify
npm run test:mutations
```

适配器拒绝覆盖既有输出；复跑可指定新的输出目录。失败时只留下 `.partial` 目录，不发布完成目录。日常 `verify` 中的适配契约测试只依赖 Python 标准库；真实文件下载/解码不放入日常离线 CI。

## 本轮仍未验证

独立 headless E2E 与远端 CI 没有运行；真实数据在现有 Chromium 中通过可见控件验证。没有进行大规模/跨浏览器/服务端任务/权限验收，也没有验证动作正确性或训练收益。日期与单位未知不会因当前规则通过而自动变为已核实。

之前的下载阻塞已经解除：Hugging Face API 和固定版本文件下载成功。此前尝试的 Stanford lift_real_ph.hdf5 地址恢复连接后返回 404，本轮没有使用该数据。
