import { open, realpath, lstat } from "node:fs/promises";
import { resolve, relative, sep } from "node:path";
import { constants } from "node:fs";
import { createHash } from "node:crypto";
import {
  safePath,
  parseManifest,
  MAX_MANIFEST_BYTES,
} from "../src/domain/import.js";

// Roots are operator-controlled. Reject every symlink component, not only the leaf.
export async function openSource(root, path) {
  const clean = safePath(path);
  if (!clean) throw new Error("文件路径不能为空");
  const base = await realpath(root),
    target = resolve(base, clean);
  if (relative(base, target).startsWith(".." + sep) || target === base)
    throw new Error("路径越界");
  let cursor = base;
  for (const part of clean.split("/")) {
    cursor = resolve(cursor, part);
    if ((await lstat(cursor)).isSymbolicLink())
      throw new Error("数据源禁止符号链接");
  }
  const resolved = await realpath(target);
  if (resolved !== target) throw new Error("数据源路径发生变化");
  const file = await open(target, constants.O_RDONLY | constants.O_NOFOLLOW);
  if (!(await file.stat()).isFile()) {
    await file.close();
    throw new Error("只允许普通文件");
  }
  return file;
}
export async function fingerprint(root, path) {
  if (!path) return null;
  let file;
  try {
    file = await openSource(root, path);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  try {
    const before = await file.stat();
    const hash = createHash("sha256");
    for await (const chunk of file.createReadStream({ autoClose: false }))
      hash.update(chunk);
    const after = await file.stat();
    if (
      before.size !== after.size ||
      before.mtimeMs !== after.mtimeMs ||
      before.ctimeMs !== after.ctimeMs
    )
      throw new Error("读取时文件已变化，请稍后重试");
    return {
      size: after.size,
      lastModified: after.mtimeMs,
      sha256: hash.digest("hex"),
    };
  } finally {
    await file.close();
  }
}
export async function scan(root, directory) {
  const dir = safePath(directory);
  const manifestPath = dir ? `${dir}/manifest.json` : "manifest.json";
  const file = await openSource(root, manifestPath);
  let raw;
  try {
    if ((await file.stat()).size > MAX_MANIFEST_BYTES)
      throw new Error("清单超过2MB");
    raw = JSON.parse(await file.readFile("utf8"));
  } finally {
    await file.close();
  }
  const parsed = parseManifest(raw),
    inventory = new Map(),
    hashes = {};
  for (const episode of parsed.episodes)
    for (const entry of Object.values(episode.files)) {
      if (!entry.path || Object.hasOwn(hashes, entry.path)) continue;
      const evidence = await fingerprint(
        root,
        dir ? `${dir}/${entry.path}` : entry.path,
      );
      hashes[entry.path] = evidence?.sha256 ?? null;
      if (evidence) inventory.set(entry.path, evidence);
    }
  return { dataset: parseManifest(raw, inventory), hashes };
}
export async function verifyFrozen(root, directory, hashes) {
  for (const [path, expected] of Object.entries(hashes)) {
    const actual = await fingerprint(
      root,
      directory ? `${directory}/${path}` : path,
    );
    if ((actual?.sha256 ?? null) !== expected)
      throw new Error(
        `输入文件已变化：${path}。重新检查并创建任务；原快照不变。`,
      );
  }
}
