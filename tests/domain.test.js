import test from "node:test";
import assert from "node:assert/strict";
import { sampleDataset } from "../src/data/sample.js";
import {
  checkEpisode,
  qualityStatus,
  runChecks,
  summarize,
  markIssuePending,
  issueHandling,
} from "../src/domain/quality.js";
import { editMetadata, filterEpisodes } from "../src/domain/episodes.js";
import {
  parseManifest,
  toManifest,
  safePath,
  reattachDataset,
} from "../src/domain/import.js";
import {
  createTask,
  planOutput,
  buildOutput,
  transitionTask,
  recoverTasks,
  outputJSONL,
} from "../src/domain/tasks.js";
import {
  LocalRepository,
  emptyState,
  STORAGE_KEY,
  restoreDatasetFromBackup,
} from "../src/services/storage.js";
const at = "2026-12-10T03:00:00.000Z";
const checked = (e) => ({ ...e, report: checkEpisode(e, at) });
const create = (dataset, ids = dataset.episodes.map((e) => e.id)) =>
  createTask({
    id: "T-test",
    name: "测试任务",
    slug: "test-data",
    dataset,
    ids,
    createdAt: at,
  });

test('检查范围拒绝失效或重复 ID，不报告虚假的检查成功', () => {
  const episodes = sampleDataset().episodes;
  const before = structuredClone(episodes);
  assert.throws(() => runChecks(episodes, ['missing'], at), /不存在|变化/);
  assert.throws(() => runChecks(episodes, ['EP-101', 'EP-101'], at), /重复/);
  assert.deepEqual(episodes, before);
});

test('损坏任务配置不能静默退回默认预设或忽略未知映射', () => {
  for (const patch of [{ preset: 'unknown' }, { mapping: 'unknown' }, { onlyChecked: false }]) {
    const task = create(sampleDataset(), ['EP-101']);
    task.config = { ...task.config, ...patch };
    assert.throws(() => buildOutput(task), /配置|预设|映射/);
  }
  const legacy = create(sampleDataset(), ['EP-101']);
  delete legacy.config.preset;
  assert.equal(buildOutput(legacy).episodes.length, 1);
});

test("示例批次独立统计：12 条、540 秒、8 通过、4 异常；其他 4 条未检查", () => {
  const dataset = sampleDataset();
  const rows = filterEpisodes(dataset.episodes, {
    robot: "UR5e",
    taskType: "抓取",
  });
  assert.deepEqual(summarize(rows), {
    total: 12,
    duration: 540,
    pass: 8,
    fail: 4,
    unverified: 0,
    unchecked: 0,
    stale: 0,
    excluded: 0,
  });
  assert.equal(summarize(dataset.episodes).unchecked, 4);
});
test("缺失相机不会被重新检查或人工排除变为通过", () => {
  let e = sampleDataset().episodes[2];
  const before = checkEpisode(e, at).items;
  e = checked({ ...e, excludedReason: "当前不可恢复" });
  assert.equal(qualityStatus(e), "fail");
  assert.deepEqual(e.report.items, before);
  assert.equal(
    e.report.items.find((i) => i.rule === "Q04" && i.position === "wrist")
      .status,
    "skip",
  );
});
test("元数据变更使报告失效；重复保存不增加版本；复查才确认通过", () => {
  const old = sampleDataset().episodes[5];
  const edit = {
    description: "已核对抓取任务",
    tags: ["抓取", "抓取"],
    reason: "采集计划",
  };
  let e = editMetadata(old, edit, at);
  assert.equal(qualityStatus(e), "stale");
  assert.equal(old.description, "");
  assert.equal(e.audit.length, 1);
  assert.deepEqual(e.tags, ["抓取"]);
  assert.equal(editMetadata(e, edit, at), e);
  e = checked(e);
  assert.equal(qualityStatus(e), "pass");
  assert.throws(() => editMetadata(e, { ...edit, reason: "" }, at));
});
test("Q03 检出倒退、重复、空值、负值与越界，并提供时间定位", () => {
  for (const values of [
    [0, 2, 1],
    [0, 1, 1],
    [0, null, 1],
    [-1, 1],
    [0, 50],
  ]) {
    const e = sampleDataset().episodes[0];
    e.timestamps.state = values;
    assert.ok(
      checkEpisode(e, at).items.some(
        (i) => i.rule === "Q03" && i.status === "fail",
      ),
    );
  }
  const e = sampleDataset().episodes[0];
  e.timestamps.state = [0, 2, 1];
  assert.equal(
    checkEpisode(e, at).items.find(
      (i) => i.rule === "Q03" && i.status === "fail",
    ).time,
    1,
  );
});
test("Q04 帧数异常、缺少时间戳分别为失败与未核验", () => {
  let e = sampleDataset().episodes[0];
  e.cameras.front.frames = 100;
  assert.equal(qualityStatus(checked(e)), "fail");
  e = sampleDataset().episodes[0];
  e.timestamps = {};
  assert.equal(qualityStatus(checked(e)), "unverified");
});
test("仅 JSON 清单不能伪造文件存在证据", () => {
  const raw = toManifest(sampleDataset());
  raw.episodes[0].files.front.exists = true;
  raw.episodes[0].files.front.evidence = "local";
  const imported = parseManifest(raw);
  assert.equal(imported.episodes[0].files.front.exists, null);
  assert.equal(qualityStatus(checked(imported.episodes[0])), "unverified");
});
test("本地目录核验非空文件；缺文件与空文件失败", () => {
  const raw = toManifest(sampleDataset());
  raw.episodes = raw.episodes.slice(0, 1);
  const inventory = new Map(
    Object.values(raw.episodes[0].files).map((f) => [f.path, { size: 100 }]),
  );
  assert.equal(
    qualityStatus(checked(parseManifest(raw, inventory).episodes[0])),
    "pass",
  );
  inventory.set(raw.episodes[0].files.wrist.path, { size: 0 });
  assert.equal(
    qualityStatus(checked(parseManifest(raw, inventory).episodes[0])),
    "fail",
  );
});
test("导入拒绝重复 ID、非法路径和异常结构，不信任清单执行内容", () => {
  const raw = toManifest(sampleDataset());
  assert.throws(
    () =>
      parseManifest({ ...raw, episodes: [raw.episodes[0], raw.episodes[0]] }),
    /重复/,
  );
  for (const path of [
    "../x",
    "/tmp/file",
    "https://example.com/x",
    "a/../x",
    "a//x",
  ])
    assert.throws(() => safePath(path));
  assert.throws(() => parseManifest({ schemaVersion: 7, episodes: [] }));
  assert.throws(() =>
    parseManifest({ ...raw, episodes: [{ ...raw.episodes[0], duration: 0 }] }),
  );
  assert.equal(safePath("EP-101\\front.mp4"), "EP-101/front.mp4");
});
test("完整整理闭环：12 输入、10 输出、2 排除；输出来源、版本、时长一致", () => {
  const dataset = sampleDataset();
  dataset.episodes = dataset.episodes.slice(0, 12);
  for (const id of ["EP-106", "EP-111"]) {
    const index = dataset.episodes.findIndex((e) => e.id === id);
    dataset.episodes[index] = editMetadata(
      dataset.episodes[index],
      { description: "经核对的抓取说明", tags: ["抓取"], reason: "采集计划" },
      at,
    );
  }
  dataset.episodes = runChecks(dataset.episodes, ["EP-106", "EP-111"], at);
  for (const e of dataset.episodes)
    if (["EP-103", "EP-109"].includes(e.id)) e.excludedReason = "缺少腕部视频";
  const task = create(dataset);
  const output = buildOutput(task);
  assert.equal(output.episodes.length, 10);
  assert.equal(output.excluded.length, 2);
  assert.equal(output.duration, 450);
  assert.deepEqual(
    output.excluded.map((e) => e.id),
    ["EP-103", "EP-109"],
  );
  assert.equal(
    output.episodes.find((e) => e.episode_id === "EP-106").source.revision,
    2,
  );
  const complete = {
    ...transitionTask(transitionTask(task, "running", at), "completed", at),
    output,
  };
  const jsonl = outputJSONL(complete).trim().split("\n").map(JSON.parse);
  assert.equal(jsonl.length, 10);
  assert.ok(jsonl.every((e) => e.modalities.front.uri.endsWith("front.mp4")));
});
test("提交后修改数据不会改变任务输入，来源路径与手动排除原因可追溯", () => {
  const dataset = sampleDataset(),
    task = create(dataset);
  const before = JSON.stringify(task.input);
  dataset.episodes[0].description = "新说明";
  dataset.episodes[0].files.front.path = "changed";
  assert.equal(JSON.stringify(task.input), before);
  assert.throws(() => outputJSONL(task), /尚未完成/);
});
test("全排除、重复选择、失效 ID 与非法产出标识不能创建任务", () => {
  const dataset = sampleDataset();
  assert.throws(() => create(dataset, ["EP-103", "EP-109"]), /没有符合/);
  assert.throws(() => create(dataset, ["EP-101", "EP-101"]), /重复/);
  assert.throws(() => create(dataset, ["unknown"]), /已经变化/);
  assert.throws(() =>
    createTask({
      id: "x",
      name: "x",
      slug: "../x",
      dataset,
      ids: ["EP-101"],
      createdAt: at,
    }),
  );
});
test("任务状态限制；刷新中断失败；重试保留输入并增加尝试次数", () => {
  const task = create(sampleDataset());
  assert.throws(() => transitionTask(task, "completed", at));
  const running = transitionTask(task, "running", at);
  const failed = recoverTasks([running], at)[0];
  assert.equal(failed.status, "failed");
  const queued = transitionTask(failed, "queued", at);
  assert.equal(queued.attempts, 2);
  assert.deepEqual(queued.input, task.input);
  assert.equal(queued.output, null);
});
test("持久化重载、跨标签页冲突及损坏存档不被覆盖", () => {
  const data = new Map();
  const storage = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: (k) => data.delete(k),
  };
  const repo = new LocalRepository(storage);
  const state = repo.save(emptyState(), 0, at);
  assert.equal(repo.load(at).dataset.episodes.length, 16);
  assert.throws(() => repo.save(state, 0, at), /标签页/);
  storage.setItem(STORAGE_KEY, "broken");
  assert.throws(() => repo.load(at));
  assert.throws(() => repo.save(state, 1, at));
  assert.equal(storage.getItem(STORAGE_KEY), "broken");
});
test("存储配额异常向上传播，调用者不能假定保存成功", () => {
  const repo = new LocalRepository({
    getItem: () => null,
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
  });
  assert.throws(() => repo.save(emptyState(), 0, at), /QuotaExceeded/);
});
test("组合筛选与排序不会修改原始顺序", () => {
  const episodes = sampleDataset().episodes,
    before = episodes.map((e) => e.id);
  assert.equal(
    filterEpisodes(episodes, { robot: "UR5e", quality: "fail" }).length,
    4,
  );
  assert.equal(filterEpisodes(episodes, { query: "EP-102" })[0].id, "EP-102");
  assert.equal(filterEpisodes(episodes, { from: "2027-01-01" }).length, 0);
  filterEpisodes(episodes, { sort: "duration" });
  assert.deepEqual(
    episodes.map((e) => e.id),
    before,
  );
});

test("备份恢复保留人工说明与排除原因，但不恢复旧文件证据或通过状态", () => {
  const backup = emptyState();
  backup.dataset.episodes[0].description = "已核对的人工说明";
  backup.dataset.episodes[0].excludedReason = "暂不使用";
  const original = JSON.stringify(backup);
  const restored = restoreDatasetFromBackup(backup);
  assert.equal(restored.episodes[0].description, "已核对的人工说明");
  assert.equal(restored.episodes[0].excludedReason, "暂不使用");
  assert.equal(restored.episodes[0].revision, 2);
  assert.equal(restored.episodes[0].files.front.exists, null);
  assert.equal(qualityStatus(restored.episodes[0]), "unchecked");
  assert.equal(qualityStatus(checked(restored.episodes[0])), "unverified");
  assert.equal(JSON.stringify(backup), original);
  backup.dataset.episodes[0].revision = "<invalid>";
  assert.throws(() => restoreDatasetFromBackup(backup), /无效轨迹/);
});

test("重新关联目录保留人工编辑；文件修改时间变化使报告失效；不匹配时原数据不变", () => {
  const raw = toManifest(sampleDataset());
  raw.episodes = raw.episodes.slice(0, 1);
  const inventory = new Map(
    Object.values(raw.episodes[0].files).map((f) => [
      f.path,
      { size: 100, lastModified: 1000 },
    ]),
  );
  const current = parseManifest(raw, inventory);
  current.episodes[0] = checked(
    editMetadata(
      current.episodes[0],
      { description: "人工确认", tags: ["确认"], reason: "核对采集日志" },
      at,
    ),
  );
  const same = reattachDataset(current, parseManifest(raw, inventory));
  assert.equal(same.episodes[0].description, "人工确认");
  assert.equal(qualityStatus(same.episodes[0]), "pass");
  inventory.set(raw.episodes[0].files.front.path, {
    size: 100,
    lastModified: 2000,
  });
  const changed = reattachDataset(current, parseManifest(raw, inventory));
  assert.equal(qualityStatus(changed.episodes[0]), "stale");
  assert.equal(changed.episodes[0].audit.length, 1);
  const before = JSON.stringify(current);
  raw.episodes[0].files.front.path = "different.mp4";
  assert.throws(
    () => reattachDataset(current, parseManifest(raw, inventory)),
    /不匹配/,
  );
  assert.equal(JSON.stringify(current), before);
});

test("待处理标记独立于质量；排除优先显示，重新检查不抹掉人工标记", () => {
  const e = sampleDataset().episodes.find((e) => e.id === "EP-103");
  const id = e.report.items.find((i) => i.status === "fail").id;
  const pending = markIssuePending(e, id, at);
  assert.equal(issueHandling(pending, id), "pending");
  assert.equal(qualityStatus(pending), "fail");
  assert.equal(pending.revision, e.revision);
  assert.equal(issueHandling(checked(pending), id), "pending");
  assert.equal(
    issueHandling({ ...pending, excludedReason: "文件不可恢复" }, id),
    "excluded",
  );
  assert.equal(issueHandling(e, id), "open");
  assert.throws(() => markIssuePending(e, "missing", at));
  assert.throws(() =>
    markIssuePending(e, e.report.items.find((i) => i.status === "pass").id, at),
  );
});

test("处理预设确实影响输出；配置冻结，非法预设被拒绝，旧任务保持原语义", () => {
  const dataset = sampleDataset();
  dataset.episodes[0].robot = "ur5e";
  const args = {
    id: "T-preset",
    name: "预设测试",
    slug: "preset",
    dataset,
    ids: ["EP-101"],
    createdAt: at,
  };
  const normalized = createTask({ ...args, preset: "standardize" });
  const preserved = createTask({ ...args, preset: "manifest" });
  assert.equal(buildOutput(normalized).episodes[0].robot.model, "UR5e");
  assert.equal(buildOutput(preserved).episodes[0].robot.model, "ur5e");
  assert.equal(preserved.config.preset, "manifest");
  delete normalized.config.preset;
  assert.equal(buildOutput(normalized).episodes[0].robot.model, "UR5e");
  assert.throws(() => createTask({ ...args, preset: "unsupported" }), /不支持/);
  assert.deepEqual(
    buildOutput(preserved).excluded,
    buildOutput(normalized).excluded,
  );
});

test("只读打开不会制造存档变更；真实写入仍检测冲突", () => {
  let raw = null,
    writes = 0;
  const repo = new LocalRepository({
    getItem: () => raw,
    setItem: (_, value) => {
      raw = value;
      writes++;
    },
  });
  const initial = repo.open(at);
  assert.equal(writes, 1);
  const reopened = repo.open(at);
  assert.equal(writes, 1);
  assert.equal(initial.revision, reopened.revision);
  repo.save(reopened, reopened.revision, at);
  assert.throws(() => repo.save(initial, initial.revision, at), /标签页/);
});
