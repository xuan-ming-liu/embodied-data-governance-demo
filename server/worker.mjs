import { Store } from "./store.mjs";
import { buildOutput, transitionTask } from "../src/domain/tasks.js";
import { verifyFrozen } from "./source.mjs";
const now = () => new Date().toISOString();
export function recoverExpired(store, time = Date.now()) {
  return store.transaction(() => {
    const rows = store.db
      .prepare("SELECT payload FROM tasks WHERE status='running' AND lease<?")
      .all(time);
    for (const row of rows) {
      const task = JSON.parse(row.payload);
      store.saveTask({
        ...transitionTask(
          task,
          "failed",
          now(),
          "工作进程中断或租约过期，可按原快照重试",
        ),
        error: "工作进程中断或租约过期",
        output: null,
      });
    }
    return rows.length;
  });
}
export function claim(store, time = Date.now()) {
  return store.transaction(() => {
    const row = store.db
      .prepare(
        "SELECT payload FROM tasks WHERE status='queued' ORDER BY rowid LIMIT 1",
      )
      .get();
    if (!row) return null;
    const task = transitionTask(
      JSON.parse(row.payload),
      "running",
      now(),
      "服务端开始执行",
    );
    store.saveTask(task, time + 30000);
    return task;
  });
}
export async function execute(store, roots, task) {
  const heartbeat = setInterval(() => {
    if (store.task(task.id).attempts === task.attempts)
      store.db
        .prepare("UPDATE tasks SET lease=? WHERE id=? AND status='running'")
        .run(Date.now() + 30000, task.id);
  }, 5000);
  try {
    const root = roots[task.source.rootId];
    if (!root) throw new Error("任务数据源已取消配置");
    await verifyFrozen(root, task.source.directory, task.hashes);
    const output = buildOutput(task);
    store.transaction(() => {
      if (
        store.task(task.id).status !== "running" ||
        store.task(task.id).attempts !== task.attempts
      )
        throw new Error("任务租约已失效");
      store.saveTask({
        ...transitionTask(
          task,
          "completed",
          now(),
          "输入内容已校验，产出与完成状态原子保存",
        ),
        step: 4,
        output,
      });
    });
  } catch (error) {
    store.transaction(() => {
      if (
        store.task(task.id).status === "running" &&
        store.task(task.id).attempts === task.attempts
      )
        store.saveTask({
          ...transitionTask(task, "failed", now(), error.message),
          error: error.message,
          output: null,
        });
    });
  } finally {
    clearInterval(heartbeat);
  }
}
if (process.argv[1] === new URL(import.meta.url).pathname) {
  const store = new Store(process.env.EDG_DB),
    roots = JSON.parse(process.env.EDG_ROOTS);
  let stopping = false;
  process.on("SIGTERM", () => {
    stopping = true;
  });
  while (!stopping) {
    recoverExpired(store);
    const task = claim(store);
    if (task) await execute(store, roots, task);
    else await new Promise((r) => setTimeout(r, 250));
  }
  store.close();
}
