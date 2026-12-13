import http from "node:http";
import { readFile } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { qualityStatus } from "../src/domain/quality.js";
import { Service } from "./service.mjs";
import { openSource } from "./source.mjs";
import { outputJSONL } from "../src/domain/tasks.js";
const base = new URL("../", import.meta.url);
const json = (res, status, data) => {
  if (data?.episodes && data?.source && data?.version)
    data = {
      ...data,
      episodes: data.episodes.map((e) => ({ ...e, quality: qualityStatus(e) })),
    };
  if (data?.rows)
    data = {
      ...data,
      rows: data.rows.map((e) => ({ ...e, quality: qualityStatus(e) })),
    };
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(JSON.stringify(data));
};
async function body(req) {
  let size = 0,
    text = "";
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 65536)
      throw Object.assign(new Error("请求超过64KB"), { status: 413 });
    text += chunk;
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("无效JSON");
  }
}
export function createServer(store, roots) {
  const service = new Service(store, roots);
  return http.createServer(async (req, res) => {
    try {
      const expected = `127.0.0.1:${req.socket.localPort}`;
      if (
        req.headers.host !== expected ||
        (req.headers.origin && req.headers.origin !== `http://${expected}`)
      )
        return json(res, 403, { error: "仅允许本机同源访问" });
      const url = new URL(req.url, `http://${expected}`),
        parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
      if (parts[0] !== "api") {
        if (req.method !== "GET")
          return json(res, 405, { error: "不支持的方法" });
        const assets = {
          "/": "web-service/index.html",
          "/app.js": "web-service/app.js",
          "/edit-guard.js": "web-service/edit-guard.js",
          "/drafts.js": "web-service/drafts.js",
          "/style.css": "web-service/style.css",
          "/src/ui/player.js": "src/ui/player.js",
          "/src/ui/components.js": "src/ui/components.js",
          "/src/domain/quality.js": "src/domain/quality.js",
          "/src/domain/manifest-fields.js": "src/domain/manifest-fields.js",
        };
        const path = Object.hasOwn(assets, url.pathname)
          ? assets[url.pathname]
          : null;
        if (!path) return json(res, 404, { error: "不存在" });
        res.writeHead(200, {
          "Content-Type": path.endsWith(".html")
            ? "text/html; charset=utf-8"
            : path.endsWith(".css")
              ? "text/css"
              : "text/javascript",
          "Content-Security-Policy":
            "default-src 'self'; object-src 'none'; frame-ancestors 'none'",
          "X-Content-Type-Options": "nosniff",
        });
        return res.end(await readFile(new URL(path, base)));
      }
      if (req.method === "GET") {
        if (parts.length === 2 && parts[1] === "roots")
          return json(res, 200, Object.keys(roots));
        if (parts.length === 2 && parts[1] === "datasets")
          return json(
            res,
            200,
            store.datasets().map(({ episodes, hashes, ...d }) => ({
              ...d,
              count: episodes.length,
            })),
          );
        if (parts.length === 3 && parts[1] === "datasets")
          return json(res, 200, store.dataset(parts[2]));
        if (
          parts.length === 4 &&
          parts[1] === "datasets" &&
          parts[3] === "catalog"
        )
          return json(
            res,
            200,
            service.catalog(parts[2], Object.fromEntries(url.searchParams)),
          );
        if (parts.length === 2 && parts[1] === "tasks")
          return json(res, 200, store.tasks());
        if (parts.length === 3 && parts[1] === "tasks")
          return json(res, 200, store.task(parts[2]));
        if (
          parts.length === 4 &&
          parts[1] === "tasks" &&
          parts[3] === "output"
        ) {
          const output = outputJSONL(store.task(parts[2]));
          res.writeHead(200, {
            "Content-Type": "application/x-ndjson",
            "Content-Disposition": 'attachment; filename="episodes.jsonl"',
            "Cache-Control": "no-store",
          });
          return res.end(output);
        }
        if (parts.length === 5 && parts[1] === "media") {
          const data = store.dataset(parts[2]),
            episode = data.episodes.find((e) => e.id === parts[3]),
            entry = episode?.files[parts[4]];
          if (!entry || !["front", "wrist"].includes(parts[4]))
            throw new Error("媒体引用不存在");
          const path = data.source.directory
            ? `${data.source.directory}/${entry.path}`
            : entry.path;
          const file = await openSource(service.root(data.source.rootId), path);
          try {
            const { size } = await file.stat();
            if (!size) return json(res, 404, { error: "媒体文件为空" });
            let start = 0,
              end = size - 1,
              status = 200;
            if (req.headers.range) {
              const match = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range);
              if (!match) {
                res.writeHead(416, { "Content-Range": `bytes */${size}` });
                return res.end();
              }
              start = Number(match[1]);
              end = match[2] ? Math.min(Number(match[2]), end) : end;
              status = 206;
              if (start > end || start >= size) {
                res.writeHead(416, { "Content-Range": `bytes */${size}` });
                return res.end();
              }
            }
            res.writeHead(status, {
              "Content-Type": entry.path.endsWith(".webm")
                ? "video/webm"
                : "video/mp4",
              "Accept-Ranges": "bytes",
              "Content-Length": end - start + 1,
              "X-Content-Type-Options": "nosniff",
              ...(status === 206
                ? { "Content-Range": `bytes ${start}-${end}/${size}` }
                : {}),
            });
            await pipeline(
              file.createReadStream({ start, end, autoClose: false }),
              res,
            );
          } finally {
            await file.close();
          }
          return;
        }
      } else if (req.method === "POST") {
        if (
          req.headers["x-edg-client"] !== "workbench" ||
          !req.headers["content-type"]?.startsWith("application/json")
        )
          return json(res, 403, { error: "请求缺少同源JSON标识" });
        const input = await body(req);
        if (!input || Array.isArray(input) || typeof input !== "object")
          throw new Error("请求应为对象");
        if (
          parts.length === 6 &&
          parts[1] === "datasets" &&
          parts[3] === "episodes" &&
          parts[5] === "decision"
        )
          return json(res, 200, service.decide(parts[2], parts[4], input));
        if (parts.length === 2 && parts[1] === "datasets")
          return json(res, 201, await service.register(input));
        if (
          parts.length === 4 &&
          parts[1] === "datasets" &&
          parts[3] === "check"
        )
          return json(res, 200, await service.check(parts[2], input.version));
        if (
          parts.length === 5 &&
          parts[1] === "datasets" &&
          parts[3] === "episodes"
        )
          return json(res, 200, service.edit(parts[2], parts[4], input));
        if (
          parts.length === 4 &&
          parts[1] === "datasets" &&
          parts[3] === "plan"
        )
          return json(res, 200, service.preview(parts[2], input));
        if (parts.length === 2 && parts[1] === "tasks")
          return json(
            res,
            201,
            service.submit(input, req.headers["idempotency-key"]),
          );
        if (parts.length === 4 && parts[1] === "tasks" && parts[3] === "retry")
          return json(res, 200, service.retry(parts[2]));
      }
      json(res, 404, { error: "接口不存在" });
    } catch (error) {
      if (!res.headersSent)
        json(res, error.status || 400, {
          error: error.code?.startsWith("SQLITE")
            ? "数据库写入失败"
            : error.message,
        });
      else res.destroy();
    }
  });
}
