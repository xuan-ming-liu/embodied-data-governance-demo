/** Opt-in real-data acceptance. No downloads or changes to working databases/source data. */
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  cp,
  readFile,
  writeFile,
  rm,
  readdir,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { Store } from "../server/store.mjs";
import { createServer } from "../server/http.mjs";

if (process.argv.length !== 4)
  throw Error(
    "Usage: node scripts/verify-public-service.mjs <fresh import-ready directory> <new results directory>",
  );
const source = resolve(process.argv[2]),
  evidence = resolve(process.argv[3]);
await mkdir(evidence, { recursive: false });
const temporary = await mkdtemp(join(tmpdir(), "edg-public-service-"));
const ids = ["UR5-000000", "UR5-000001", "UR5-000002"];
const sampleCounts = [71, 76, 81];
const instructions = [
  "sweep the green cloth to the left side of the table",
  "sweep the green cloth to the left side of the table",
  "put the ranch bottle into the pot",
];
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
async function hashes(root) {
  const result = {};
  async function walk(dir, prefix = "") {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = prefix + entry.name;
      if (entry.isDirectory()) await walk(join(dir, entry.name), path + "/");
      else result[path] = sha(await readFile(join(dir, entry.name)));
    }
  }
  await walk(root);
  return result;
}
const report = {
  sample: "Berkeley UR5 pinned LeRobot v2.1, episodes 0/1/2",
  startedAt: new Date().toISOString(),
  passed: false,
  checks: [],
};
let store,
  server,
  worker,
  workerLog = "";
async function stopWorker() {
  if (!worker || worker.exitCode !== null || worker.signalCode !== null) return;
  const exited = new Promise((r) => worker.once("exit", r));
  worker.kill("SIGTERM");
  const timeout = setTimeout(() => worker.kill("SIGKILL"), 5000);
  await exited;
  clearTimeout(timeout);
}
try {
  const original = JSON.parse(
    await readFile(join(source, "manifest.json"), "utf8"),
  );
  const before = await hashes(source);
  const provenance = JSON.parse(
    await readFile(join(source, "provenance.json"), "utf8"),
  );
  assert.equal(provenance.revision, "6306aa91c00b9b0de28831b7fceaa42b8096bb4f");
  assert.deepEqual(
    original.episodes.map((e) => e.id),
    ids,
  );
  assert.deepEqual(
    original.episodes.map((e) => e.description),
    instructions,
  );
  assert.deepEqual(
    provenance.episodes.map((e) => e.rows),
    sampleCounts,
  );
  for (const [index, e] of original.episodes.entries()) {
    const states = JSON.parse(
      await readFile(join(source, e.files.state.path), "utf8"),
    );
    const actions = JSON.parse(
      await readFile(join(source, e.files.action.path), "utf8"),
    );
    assert.equal(states.length, sampleCounts[index]);
    assert.equal(actions.length, sampleCounts[index]);
    assert.ok(
      states.every(
        (row) => row.values.length === 8 && row.values.every(Number.isFinite),
      ),
    );
    assert.ok(
      actions.every(
        (row) => row.values.length === 7 && row.values.every(Number.isFinite),
      ),
    );
    assert.deepEqual(
      e.timestamps.state,
      states.map((row) => row.t),
    );
    assert.deepEqual(
      e.timestamps.action,
      actions.map((row) => row.t),
    );
    for (const camera of ["front", "wrist"]) {
      assert.equal(
        provenance.episodes[index].videos[camera].frames_decoded,
        sampleCounts[index],
      );
      assert.equal(
        before[e.files[camera].path],
        provenance.episodes[index].videos[camera].sha256,
      );
    }
  }
  report.checks.push({
    name: "真实样本结构及来源",
    episodes: 3,
    samples: 228,
    stateWidth: 8,
    actionWidth: 7,
    decodedFrames: 456,
  });
  const damaged = join(temporary, "damaged");
  await cp(source, damaged, { recursive: true });
  const broken = structuredClone(original);
  broken.id = "berkeley-ur5-artificial-defects";
  broken.name = "公开样本副本 · 人工注入故障";
  await rm(join(damaged, broken.episodes[0].files.wrist.path));
  broken.episodes[1].description = "";
  broken.episodes[1].timestamps.state[2] = 0.1;
  const statePath = join(damaged, broken.episodes[1].files.state.path);
  const stateRows = JSON.parse(await readFile(statePath, "utf8"));
  stateRows[2].t = 0.1;
  await writeFile(statePath, JSON.stringify(stateRows));
  await writeFile(join(damaged, "manifest.json"), JSON.stringify(broken));
  const roots = { public: source, defects: damaged },
    db = join(temporary, "workbench.sqlite");
  store = new Store(db);
  server = createServer(store, roots);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  async function request(path, body, status = 200, key) {
    const response = await fetch(
      base + path,
      body
        ? {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-EDG-Client": "workbench",
              ...(key ? { "Idempotency-Key": key } : {}),
            },
            body: JSON.stringify(body),
          }
        : {},
    );
    const value = await response.json();
    assert.equal(response.status, status, JSON.stringify(value));
    return value;
  }
  function startWorker() {
    worker = spawn(process.execPath, [resolve("server/worker.mjs")], {
      env: { ...process.env, EDG_DB: db, EDG_ROOTS: JSON.stringify(roots) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    worker.stdout.on("data", (chunk) => {
      workerLog += chunk;
    });
    worker.stderr.on("data", (chunk) => {
      workerLog += chunk;
    });
  }
  async function waitTask(id, expected) {
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      const task = await request("/tasks/" + id);
      if (task.status === expected) return task;
      if (task.status === "failed" && expected !== "failed")
        throw Error(task.error);
      await new Promise((r) => setTimeout(r, 30));
    }
    throw Error(`Task ${id} did not reach ${expected}`);
  }
  const submit = (d) =>
    request(
      "/tasks",
      {
        datasetId: d.id,
        version: d.version,
        ids,
        name: "公开真实数据服务验收",
        slug: "ur5-real",
        preset: "standardize",
      },
      201,
      randomUUID(),
    );
  const healthy = await request("/datasets", { rootId: "public" }, 201);
  assert.deepEqual(
    healthy.episodes.map((e) => e.quality),
    ["pass", "pass", "pass"],
  );
  const filtered = await request(
    `/datasets/${healthy.id}/catalog?taskType=${encodeURIComponent("抓取搬运")}&robot=UR5`,
  );
  assert.deepEqual(
    filtered.rows.map((e) => e.id),
    ["UR5-000002"],
  );
  const unknownDate = await request(
    `/datasets/${healthy.id}/catalog?from=2020-01-01`,
  );
  assert.equal(unknownDate.rows.length, 0);
  report.checks.push({
    name: "HTTP登记、检索及未知日期",
    statuses: ["pass", "pass", "pass"],
    graspIds: ["UR5-000002"],
    dateFilterIds: [],
  });
  let mediaBytes = 0;
  for (const e of healthy.episodes)
    for (const camera of ["front", "wrist"]) {
      const response = await fetch(
        `${base}/media/${healthy.id}/${e.id}/${camera}`,
      );
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("content-type"), "video/mp4");
      const bytes = Buffer.from(await response.arrayBuffer());
      mediaBytes += bytes.length;
      assert.equal(sha(bytes), before[e.files[camera].path]);
      const partial = await fetch(
        `${base}/media/${healthy.id}/${e.id}/${camera}`,
        { headers: { Range: "bytes=100-199" } },
      );
      assert.equal(partial.status, 206);
      assert.deepEqual(
        Buffer.from(await partial.arrayBuffer()),
        bytes.subarray(100, 200),
      );
    }
  report.checks.push({
    name: "六路真实媒体HTTP内容与Range",
    files: 6,
    bytes: mediaBytes,
    checksumsMatch: true,
  });
  const task = await submit(healthy);
  startWorker();
  const completed = await waitTask(task.id, "completed");
  assert.deepEqual(
    completed.output.episodes.map((e) => e.episode_id),
    ids,
  );
  assert.deepEqual(completed.output.excluded, []);
  assert.ok(Math.abs(completed.output.duration - 45.6) < 1e-9);
  const download = await fetch(`${base}/tasks/${task.id}/output`);
  assert.equal(download.status, 200);
  const jsonl = await download.text(),
    rows = jsonl.trim().split("\n").map(JSON.parse);
  assert.deepEqual(
    rows.map((r) => r.task.description),
    instructions,
  );
  assert.ok(
    rows.every(
      (r) =>
        r.source.dataset_id === healthy.id &&
        r.source.revision === 1 &&
        r.captured_at === null,
    ),
  );
  assert.deepEqual(
    rows.map((r) => r.episode_id),
    ids,
  );
  await writeFile(join(evidence, "healthy-output.jsonl"), jsonl);
  report.checks.push({
    name: "独立worker与实际JSONL下载",
    kept: ids,
    excluded: [],
    duration: completed.output.duration,
  });
  let bad = await request("/datasets", { rootId: "defects" }, 201);
  assert.deepEqual(
    bad.episodes.map((e) => e.quality),
    ["fail", "fail", "pass"],
  );
  const failures = bad.episodes.flatMap((e) =>
    e.report.items
      .filter((i) => i.status === "fail")
      .map((i) => ({
        episode: e.id,
        rule: i.rule,
        position: i.position,
        time: i.time,
      })),
  );
  assert.ok(
    failures.some(
      (i) =>
        i.episode === ids[0] &&
        i.rule === "Q01" &&
        i.position.endsWith("wrist.mp4"),
    ),
  );
  assert.ok(
    failures.some(
      (i) =>
        i.episode === ids[1] &&
        i.rule === "Q02" &&
        i.position === "description",
    ),
  );
  assert.ok(
    failures.some(
      (i) =>
        i.episode === ids[1] &&
        i.rule === "Q03" &&
        i.position === "state[2]" &&
        i.time === 0.1,
    ),
  );
  bad = await request(`/datasets/${bad.id}/check`, { version: bad.version });
  assert.deepEqual(
    bad.episodes.map((e) => e.quality),
    ["fail", "fail", "pass"],
  );
  bad = await request(`/datasets/${bad.id}/episodes/${ids[1]}`, {
    version: bad.version,
    description: instructions[1],
    tags: bad.episodes[1].tags,
    reason: "根据固定来源tasks.jsonl恢复测试副本中的已知说明",
  });
  assert.equal(bad.episodes[1].quality, "stale");
  bad = await request(`/datasets/${bad.id}/check`, { version: bad.version });
  assert.equal(bad.episodes[1].quality, "fail");
  assert.ok(
    !bad.episodes[1].report.items.some(
      (i) => i.rule === "Q02" && i.status === "fail",
    ),
  );
  bad = await request(`/datasets/${bad.id}/episodes/${ids[0]}/decision`, {
    version: bad.version,
    excluded: true,
    reason: "人工测试中删除腕部文件，本次排除，保留源数据",
  });
  assert.equal(bad.episodes[0].quality, "fail");
  const plan = await request(`/datasets/${bad.id}/plan`, {
    version: bad.version,
    ids,
  });
  assert.deepEqual(plan.keptIds, ["UR5-000002"]);
  assert.deepEqual(
    plan.excluded.map((e) => e.id),
    ["UR5-000000", "UR5-000001"],
  );
  const badTask = await submit(bad),
    badDone = await waitTask(badTask.id, "completed");
  assert.deepEqual(
    badDone.output.episodes.map((e) => e.episode_id),
    ["UR5-000002"],
  );
  assert.equal(badDone.output.duration, 16.2);
  await writeFile(
    join(evidence, "defect-output.jsonl"),
    await (await fetch(`${base}/tasks/${badTask.id}/output`)).text(),
  );
  report.checks.push({
    name: "仅副本人工注入故障、编辑、复查、排除",
    artificial: true,
    failures,
    kept: ["UR5-000002"],
    excluded: ["UR5-000000", "UR5-000001"],
    duration: 16.2,
  });
  await stopWorker();
  const frozen = await submit(bad);
  const changedPath = join(damaged, bad.episodes[2].files.action.path),
    originalBytes = await readFile(changedPath),
    changed = Buffer.from(originalBytes);
  changed[0] ^= 1;
  await writeFile(changedPath, changed);
  startWorker();
  const failed = await waitTask(frozen.id, "failed");
  assert.equal(failed.output, null);
  assert.match(failed.error, /输入文件已变化/);
  const denied = await fetch(`${base}/tasks/${frozen.id}/output`);
  assert.equal(denied.status, 400);
  await writeFile(changedPath, originalBytes);
  await request(`/tasks/${frozen.id}/retry`, {});
  const retried = await waitTask(frozen.id, "completed");
  assert.equal(retried.attempts, 2);
  assert.deepEqual(retried.input, frozen.input);
  report.checks.push({
    name: "人工改变副本内容后拒绝产出，恢复原字节重试",
    initialStatus: "failed",
    noPartialOutput: true,
    retryStatus: "completed",
    sameSnapshot: true,
  });
  await stopWorker();
  const reopened = new Store(db);
  try {
    assert.deepEqual(
      reopened.dataset(healthy.id).episodes.map((e) => e.description),
      instructions,
    );
    assert.equal(reopened.task(task.id).status, "completed");
  } finally {
    reopened.close();
  }
  assert.deepEqual(await hashes(source), before);
  report.checks.push({
    name: "SQLite重开与源文件保护",
    sourceFileCount: Object.keys(before).length,
    allSourceHashesUnchanged: true,
  });
  report.passed = true;
  report.sourceHashes = before;
  console.log(
    "PASS: Berkeley UR5 real sample → HTTP registration/media → independent worker → JSONL; artificial copy defects and retry verified.",
  );
} catch (error) {
  report.failure = error.stack || String(error);
  throw error;
} finally {
  report.finishedAt = new Date().toISOString();
  await stopWorker();
  if (server) await new Promise((r) => server.close(r));
  store?.close();
  await rm(temporary, { recursive: true, force: true });
  await writeFile(
    join(evidence, "report.json"),
    JSON.stringify(report, null, 2),
  );
  await writeFile(join(evidence, "worker.log"), workerLog);
}
