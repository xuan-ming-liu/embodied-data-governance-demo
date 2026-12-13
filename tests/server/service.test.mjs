import test from "node:test";
import http from "node:http";
import assert from "node:assert/strict";
import {
  mkdtemp,
  cp,
  rm,
  writeFile,
  readFile,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { Store } from "../../server/store.mjs";
import { Service } from "../../server/service.mjs";
import { createServer } from "../../server/http.mjs";
import { claim, execute, recoverExpired } from "../../server/worker.mjs";
import { openSource } from "../../server/source.mjs";
import { qualityStatus } from "../../src/domain/quality.js";
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "edg-service-"));
  const root = join(dir, "data");
  await cp("tests/fixtures/acceptance", root, { recursive: true });
  const db = join(dir, "db.sqlite"),
    store = new Store(db),
    roots = { test: root },
    service = new Service(store, roots);
  t.after(async () => {
    store.close();
    await rm(dir, { recursive: true, force: true });
  });
  return { dir, root, db, store, roots, service };
}
const request = (d) => ({
  datasetId: d.id,
  version: d.version,
  ids: ["G-001", "G-002", "G-003", "G-004"],
  name: "服务端验收",
  slug: "acceptance",
  preset: "standardize",
});
async function ready(f) {
  let d = await f.service.register({ rootId: "test" });
  d = f.service.edit(d.id, "G-002", {
    version: d.version,
    description: "经人工核对的夹具任务",
    tags: ["测试"],
    reason: "独立夹具预期",
  });
  return f.service.check(d.id, d.version);
}

test("真实 SQLite + HTTP：登记、冲突、编辑复查、后台结果与下载，原始文件不变", async (t) => {
  const f = await fixture(t),
    before = await readFile(join(f.root, "manifest.json"));
  const server = createServer(f.store, f.roots);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body, key) =>
    fetch(base + "/api" + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-EDG-Client": "workbench",
        ...(key ? { "Idempotency-Key": key } : {}),
      },
      body: JSON.stringify(body),
    });
  let response = await post("/datasets", { rootId: "test" });
  assert.equal(response.status, 201);
  let d = await response.json();
  assert.equal(d.episodes[0].quality, "pass");
  assert.equal((await post("/datasets", { rootId: "test" })).status, 409);
  response = await post(`/datasets/${d.id}/episodes/G-002`, {
    version: 1,
    description: "人工核对",
    tags: [],
    reason: "夹具",
  });
  d = await response.json();
  assert.equal(d.episodes[1].quality, "stale");
  assert.equal(
    (await post(`/datasets/${d.id}/check`, { version: 1 })).status,
    409,
  );
  response = await post(`/datasets/${d.id}/check`, { version: d.version });
  d = await response.json();
  assert.equal(d.episodes[1].quality, "pass");
  const payload = request(d);
  response = await post("/tasks", payload, "repeat");
  const task = await response.json();
  assert.equal(response.status, 201);
  assert.equal(
    (await (await post("/tasks", payload, "repeat")).json()).id,
    task.id,
  );
  assert.equal(
    (await post("/tasks", { ...payload, name: "changed" }, "repeat")).status,
    409,
  );
  await execute(f.store, f.roots, claim(f.store));
  const output = await fetch(base + `/api/tasks/${task.id}/output`);
  assert.equal(output.status, 200);
  const rows = (await output.text()).trim().split("\n").map(JSON.parse);
  assert.deepEqual(
    rows.map((r) => r.episode_id),
    ["G-001", "G-002"],
  );
  assert.equal(
    rows.reduce((s, r) => s + r.duration_seconds, 0),
    4,
  );
  assert.equal(rows[1].source.revision, 2);
  assert.deepEqual(
    f.store.task(task.id).output.excluded.map((e) => e.id),
    ["G-003", "G-004"],
  );
  assert.deepEqual(await readFile(join(f.root, "manifest.json")), before);
  const range = await fetch(base + `/api/media/${d.id}/G-001/front`, {
    headers: { Range: "bytes=0-9" },
  });
  assert.equal(range.status, 206);
  assert.equal((await range.arrayBuffer()).byteLength, 10);
  assert.equal(
    (
      await fetch(base + `/api/media/${d.id}/G-001/front`, {
        headers: { Range: "bytes=999999999-" },
      })
    ).status,
    416,
  );
  assert.equal(
    (
      await fetch(base + "/api/datasets", {
        headers: { Origin: "https://untrusted.invalid" },
      })
    ).status,
    403,
  );
  assert.equal(
    (await fetch(base + "/api/datasets", { method: "POST", body: "{}" }))
      .status,
    403,
  );
  assert.equal((await fetch(base + "/.local-data/db.sqlite")).status, 404);
});

test("路径边界：遍历、绝对路径、目录和文件符号链接被拒绝", async (t) => {
  const f = await fixture(t);
  await assert.rejects(openSource(f.root, "../db.sqlite"));
  await assert.rejects(openSource(f.root, "/etc/passwd"));
  await symlink("/etc/passwd", join(f.root, "escape"));
  await assert.rejects(openSource(f.root, "escape"), /符号链接/);
  await symlink("/etc", join(f.root, "linked"));
  await assert.rejects(openSource(f.root, "linked/passwd"), /符号链接/);
  await assert.rejects(f.service.register({ rootId: "unknown" }), /未配置/);
  assert.equal(f.store.datasets().length, 0);
});

test("SQLite CAS 冲突、重开持久化、事务回滚保留原记录", async (t) => {
  const f = await fixture(t);
  const d = await ready(f),
    second = new Store(f.db);
  t.after(() => second.close());
  assert.equal(
    second.dataset(d.id).episodes[1].description,
    "经人工核对的夹具任务",
  );
  assert.throws(
    () =>
      f.service.edit(d.id, "G-002", {
        version: 1,
        description: "错误覆盖",
        tags: [],
        reason: "旧版本",
      }),
    /已变化/,
  );
  assert.throws(() =>
    f.store.transaction(() => {
      f.store.saveDataset(
        { ...d, name: "不应保存", version: d.version + 1 },
        d.version,
      );
      throw Error("模拟提交前故障");
    }),
  );
  assert.equal(second.dataset(d.id).name, d.name);
});

test("同长度内容改变后任务失败且无产物，恢复原文件后原快照重试", async (t) => {
  const f = await fixture(t);
  const d = await ready(f);
  let task = f.service.submit(request(d), "content");
  const path = join(f.root, "G-001/state.json"),
    original = await readFile(path);
  const changed = Buffer.from(original);
  changed[0] ^= 1;
  await writeFile(path, changed);
  await execute(f.store, f.roots, claim(f.store));
  task = f.store.task(task.id);
  assert.equal(task.status, "failed");
  assert.equal(task.output, null);
  assert.match(task.error, /输入文件已变化/);
  await writeFile(path, original);
  const retried = f.service.retry(task.id);
  assert.deepEqual(retried.input, task.input);
  await execute(f.store, f.roots, claim(f.store));
  assert.equal(f.store.task(task.id).status, "completed");
  assert.equal(f.store.task(task.id).attempts, 2);
});

test("领取互斥、过期租约恢复、重试输入不变；过期执行器不能覆盖新尝试", async (t) => {
  const f = await fixture(t);
  const d = await ready(f);
  const task = f.service.submit(request(d), "crash");
  const old = claim(f.store, 0);
  assert.equal(claim(f.store), null);
  assert.equal(recoverExpired(f.store, 30001), 1);
  assert.equal(f.store.task(task.id).status, "failed");
  f.service.retry(task.id);
  const fresh = claim(f.store);
  await execute(f.store, f.roots, old);
  assert.equal(f.store.task(task.id).status, "running");
  await execute(f.store, f.roots, fresh);
  assert.equal(f.store.task(task.id).status, "completed");
  assert.deepEqual(f.store.task(task.id).input, task.input);
});

test("真实独立进程无需客户端连接即可处理任务，数据库保存结果", async (t) => {
  const f = await fixture(t),
    d = await ready(f),
    task = f.service.submit(request(d), "process");
  const child = spawn(process.execPath, ["server/worker.mjs"], {
    env: { ...process.env, EDG_DB: f.db, EDG_ROOTS: JSON.stringify(f.roots) },
    stdio: "ignore",
  });
  t.after(() => child.kill("SIGKILL"));
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline && f.store.task(task.id).status !== "completed")
    await new Promise((r) => setTimeout(r, 40));
  assert.equal(f.store.task(task.id).status, "completed");
  child.kill("SIGTERM");
  await new Promise((r) => child.once("exit", r));
});

test("真实进程崩溃后：租约到期标失败，重试由新进程完成", async (t) => {
  const f = await fixture(t),
    d = await ready(f),
    task = f.service.submit(request(d), "killed");
  const script = `const {Store}=await import(${JSON.stringify(new URL("../../server/store.mjs", import.meta.url).href)}); const {claim}=await import(${JSON.stringify(new URL("../../server/worker.mjs", import.meta.url).href)}); const s=new Store(process.env.EDG_DB); claim(s,0); console.log('claimed'); setInterval(()=>{},1000);`;
  const child = spawn(process.execPath, ["--input-type=module", "-e", script], {
    env: { ...process.env, EDG_DB: f.db },
    stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(() => child.kill("SIGKILL"));
  await new Promise((resolve, reject) => {
    child.stdout.once("data", resolve);
    child.once("error", reject);
    child.once("exit", () => reject(Error("claim worker exited early")));
  });
  const exited = new Promise((r) => child.once("exit", r));
  child.kill("SIGKILL");
  await exited;
  assert.equal(f.store.task(task.id).status, "running");
  assert.equal(recoverExpired(f.store), 1);
  assert.equal(f.store.task(task.id).output, null);
  f.service.retry(task.id);
  await execute(f.store, f.roots, claim(f.store));
  assert.equal(f.store.task(task.id).status, "completed");
  assert.deepEqual(f.store.task(task.id).input, task.input);
});

test("越界来源与恶意请求不改变数据库；媒体登记后换成链接也被拒绝", async (t) => {
  const f = await fixture(t);
  const d = await ready(f);
  const server = createServer(f.store, f.roots);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const headers = {
    "Content-Type": "application/json",
    "X-EDG-Client": "workbench",
  };
  assert.equal(
    (
      await fetch(base + "/api/datasets", {
        method: "POST",
        headers,
        body: '{"rootId":"test","directory":"../"}',
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await fetch(base + "/api/datasets", {
        method: "POST",
        headers,
        body: "not-json",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await fetch(base + "/api/datasets", {
        method: "POST",
        headers,
        body: JSON.stringify({ x: "x".repeat(66000) }),
      })
    ).status,
    413,
  );
  const wrongHost = await new Promise((resolve, reject) => {
    const req = http.get(
      base + "/api/datasets",
      { headers: { Host: "attacker.invalid" } },
      (res) => {
        res.resume();
        resolve(res.statusCode);
      },
    );
    req.on("error", reject);
  });
  assert.equal(wrongHost, 403);
  const path = join(f.root, "G-001/front.webm");
  await rm(path);
  await symlink("/etc/passwd", path);
  assert.equal(
    (await fetch(base + `/api/media/${d.id}/G-001/front`)).status,
    400,
  );
  assert.equal(f.store.dataset(d.id).version, d.version);
  assert.equal(f.store.datasets().length, 1);
});

test("处理预览来自服务端规则，拒绝旧版本和错误范围；静态资源明确白名单", async (t) => {
  const f = await fixture(t),
    d = await ready(f),
    server = createServer(f.store, f.roots);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const preview = async (body) =>
    fetch(base + `/api/datasets/${d.id}/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-EDG-Client": "workbench",
      },
      body: JSON.stringify(body),
    });
  let response = await preview({
    version: d.version,
    ids: ["G-001", "G-002", "G-003", "G-004"],
  });
  assert.equal(response.status, 200);
  const plan = await response.json();
  assert.deepEqual(plan.keptIds, ["G-001", "G-002"]);
  assert.deepEqual(
    plan.excluded.map((e) => e.id),
    ["G-003", "G-004"],
  );
  assert.equal(f.store.tasks().length, 0);
  assert.equal((await preview({ version: 1, ids: ["G-001"] })).status, 409);
  for (const ids of [[], ["G-001", "G-001"], ["missing"]])
    assert.equal((await preview({ version: d.version, ids })).status, 400);
  for (const path of [
    "/src/ui/player.js",
    "/src/ui/components.js",
    "/src/domain/manifest-fields.js",
    "/src/domain/quality.js",
  ])
    assert.equal((await fetch(base + path)).status, 200);
  for (const path of [
    "/constructor",
    "/server/store.mjs",
    "/server.config.json",
  ])
    assert.equal((await fetch(base + path)).status, 404);
  await writeFile(join(f.root, "G-001/front.webm"), "");
  assert.equal(
    (await fetch(base + `/api/media/${d.id}/G-001/front`)).status,
    404,
  );
});

test("人工排除接口：持久化/CAS/审计/复查保留/撤销不改变质量，已建任务快照不变", async (t) => {
  const f = await fixture(t);
  let d = await ready(f);
  const original = f.service.submit(request(d), "before-decision");
  const server = createServer(f.store, f.roots);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const decide = (id, body) =>
    fetch(`${base}/api/datasets/${d.id}/episodes/${id}/decision`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-EDG-Client": "workbench",
      },
      body: JSON.stringify(body),
    });
  const initialVersion = d.version;
  let response = await decide("G-001", {
    version: d.version,
    excluded: true,
    reason: "暂不用于本批次",
  });
  assert.equal(response.status, 200);
  d = await response.json();
  assert.equal(d.episodes[0].quality, "pass");
  assert.deepEqual(
    f.service.preview(d.id, { version: d.version, ids: request(d).ids })
      .keptIds,
    ["G-002"],
  );
  assert.equal(
    (
      await decide("G-001", {
        version: initialVersion,
        excluded: false,
        reason: "旧请求",
      })
    ).status,
    409,
  );
  assert.equal(
    (await decide("G-001", { version: d.version, excluded: false, reason: "" }))
      .status,
    400,
  );
  d = await f.service.check(d.id, d.version);
  assert.equal(d.episodes[0].excludedReason, "暂不用于本批次");
  response = await decide("G-001", {
    version: d.version,
    excluded: false,
    reason: "确认撤销",
  });
  d = await response.json();
  assert.equal(d.episodes[0].quality, "pass");
  assert.equal(d.episodes[0].decisionAudit.length, 2);
  for (const excluded of [true, false]) {
    response = await decide("G-003", {
      version: d.version,
      excluded,
      reason: excluded ? "文件缺失" : "撤销决定保留原缺陷",
    });
    d = await response.json();
    assert.equal(d.episodes[2].quality, "fail");
  }
  assert.deepEqual(
    f.service.preview(d.id, { version: d.version, ids: request(d).ids })
      .keptIds,
    ["G-001", "G-002"],
  );
  assert.deepEqual(f.store.task(original.id).input, original.input);
  const reopened = new Store(f.db);
  try {
    assert.equal(reopened.dataset(d.id).episodes[2].decisionAudit.length, 2);
  } finally {
    reopened.close();
  }
  assert.equal((await fetch(`${base}/api/datasets/${d.id}/plan`)).status, 404);
});
