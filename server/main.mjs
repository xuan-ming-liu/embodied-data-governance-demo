import { mkdir, readFile, realpath } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { spawn } from "node:child_process";
import { Store } from "./store.mjs";
import { createServer } from "./http.mjs";
const config = JSON.parse(
  await readFile(process.env.EDG_CONFIG || "server.config.json", "utf8"),
);
if (!config.roots || !Object.keys(config.roots).length)
  throw new Error("请配置至少一个只读数据根目录");
const roots = {};
for (const [id, path] of Object.entries(config.roots))
  roots[id] = await realpath(path);
const db = resolve(config.database || ".local-data/workbench.sqlite");
await mkdir(dirname(db), { recursive: true, mode: 0o700 });
const store = new Store(db),
  server = createServer(store, roots);
let worker,
  stopping = false;
function startWorker() {
  worker = spawn(
    process.execPath,
    [new URL("./worker.mjs", import.meta.url).pathname],
    {
      env: { ...process.env, EDG_DB: db, EDG_ROOTS: JSON.stringify(roots) },
      stdio: "inherit",
    },
  );
  worker.on("exit", () => {
    if (!stopping) setTimeout(startWorker, 1000);
  });
}
server.on("error", (error) => {
  console.error(error.message);
  store.close();
  process.exitCode = 1;
});
server.listen(config.port ?? 8010, "127.0.0.1", () => {
  startWorker();
  console.log(
    `本地服务 http://127.0.0.1:${server.address().port}/ · SQLite 已启用`,
  );
});
process.on("SIGTERM", () => {
  stopping = true;
  worker?.kill("SIGTERM");
  server.close(() => store.close());
});
process.on("SIGINT", () => process.kill(process.pid, "SIGTERM"));
