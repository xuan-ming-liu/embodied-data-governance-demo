import { mkdtemp, cp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";

/** Each process gets a new database and two isolated, explicitly artificial datasets. */
export async function startServiceFixture(port = 0) {
  const dir = await mkdtemp(join(tmpdir(), "edg-browser-"));
  let child;
  try {
    for (const run of [1, 2]) {
      const path = join(dir, "source", `run-${run}`);
      await cp("tests/fixtures/acceptance", path, { recursive: true });
      const manifest = JSON.parse(
        await readFile(join(path, "manifest.json"), "utf8"),
      );
      manifest.id = `service-e2e-${run}`;
      manifest.name = `服务自动化验收 ${run}（人工夹具）`;
      await writeFile(join(path, "manifest.json"), JSON.stringify(manifest));
    }
    const config = join(dir, "config.json");
    await writeFile(
      config,
      JSON.stringify({
        port,
        database: join(dir, "workbench.sqlite"),
        roots: { e2e: join(dir, "source") },
      }),
    );
    child = spawn(process.execPath, [resolve("server/main.mjs")], {
      env: { ...process.env, EDG_CONFIG: config },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let log = "";
    child.stdout.on("data", (chunk) => {
      log += chunk;
    });
    child.stderr.on("data", (chunk) => {
      log += chunk;
    });
    const base = await new Promise((done, fail) => {
      const timer = setTimeout(
        () => fail(Error(`测试服务启动超时：${log}`)),
        10000,
      );
      const exited = (code) => {
        clearTimeout(timer);
        fail(Error(`测试服务退出 ${code}：${log}`));
      };
      child.once("exit", exited);
      child.once("error", (error) => {
        clearTimeout(timer);
        fail(error);
      });
      child.stdout.on("data", () => {
        const match = log.match(/http:\/\/127\.0\.0\.1:\d+\//);
        if (match) {
          clearTimeout(timer);
          child.removeListener("exit", exited);
          done(match[0]);
        }
      });
    });
    return {
      base,
      dir,
      log: () => log,
      async close() {
        if (child.exitCode === null && child.signalCode === null) {
          const exited = new Promise((r) => child.once("exit", r));
          child.kill("SIGTERM");
          const kill = setTimeout(() => child.kill("SIGKILL"), 5000);
          await exited;
          clearTimeout(kill);
        }
        await rm(dir, { recursive: true, force: true });
      },
    };
  } catch (error) {
    child?.kill("SIGTERM");
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
}
