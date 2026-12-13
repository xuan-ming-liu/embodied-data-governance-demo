import { readdir, readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
async function walk(path) {
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const file = `${path}/${entry.name}`;
    if (entry.isDirectory()) await walk(file);
    else if (/\.(js|mjs)$/.test(file)) {
      const result = spawnSync(process.execPath, ["--check", file], {
        encoding: "utf8",
      });
      if (result.status) throw new Error(result.stderr);
      const source = await readFile(file, "utf8");
      for (const match of source.matchAll(/from\s+['"]([^'"]+)['"]/g))
        if (match[1].startsWith(".")) {
          await readFile(
            new URL(match[1], new URL(file, `file://${process.cwd()}/`)),
          );
        }
    }
  }
}
await walk("src");
await walk("server");
await walk("web-service");
await walk("scripts");
await walk("tests");
console.log("Syntax and module imports OK");
