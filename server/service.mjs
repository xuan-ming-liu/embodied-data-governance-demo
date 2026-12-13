import { randomUUID } from "node:crypto";
import { setUsageDecision } from "../src/domain/usage-decision.js";
import { scan } from "./source.mjs";
import { reattachDataset } from "../src/domain/import.js";
import { editMetadata, filterEpisodes } from "../src/domain/episodes.js";
import { runChecks, summarize } from "../src/domain/quality.js";
import { createTask, transitionTask, planOutput } from "../src/domain/tasks.js";
const now = () => new Date().toISOString();
export class Service {
  constructor(store, roots) {
    this.store = store;
    this.roots = roots;
  }
  root(id) {
    if (!Object.hasOwn(this.roots, id)) throw new Error("未配置的数据源");
    return this.roots[id];
  }
  async register({ rootId, directory = "" }) {
    if (typeof directory !== "string") throw new Error("目录应为相对路径");
    const { dataset, hashes } = await scan(this.root(rootId), directory);
    const data = {
      ...dataset,
      version: 1,
      source: { rootId, directory },
      hashes,
    };
    data.episodes = runChecks(
      data.episodes,
      data.episodes.map((e) => e.id),
      now(),
    );
    this.store.transaction(() => {
      if (
        this.store
          .datasets()
          .some(
            (d) =>
              d.id === data.id ||
              JSON.stringify(d.source) === JSON.stringify(data.source),
          )
      )
        throw Object.assign(new Error("数据集或目录已登记"), { status: 409 });
      this.store.insertDataset(data);
    });
    return data;
  }
  catalog(id, filters) {
    const data = this.store.dataset(id),
      rows = filterEpisodes(data.episodes, filters);
    const page = Number(filters.page || 1),
      size = Number(filters.size || 20);
    if (
      !Number.isInteger(page) ||
      page < 1 ||
      !Number.isInteger(size) ||
      size < 1 ||
      size > 100
    )
      throw new Error("分页参数无效");
    return {
      version: data.version,
      summary: summarize(rows),
      rows: rows.slice((page - 1) * size, page * size),
    };
  }
  edit(id, episodeId, body) {
    if (
      typeof body.description !== "string" ||
      typeof body.reason !== "string" ||
      !Array.isArray(body.tags) ||
      body.tags.some((t) => typeof t !== "string")
    )
      throw new Error("说明、标签或修改依据类型无效");
    const data = this.store.dataset(id);
    const index = data.episodes.findIndex((e) => e.id === episodeId);
    if (index < 0) throw new Error("轨迹不存在");
    data.episodes[index] = editMetadata(data.episodes[index], body, now());
    data.version++;
    return this.store.saveDataset(data, body.version);
  }
  async check(id, version) {
    const current = this.store.dataset(id);
    const { dataset, hashes } = await scan(
      this.root(current.source.rootId),
      current.source.directory,
    );
    const next = reattachDataset(current, dataset);
    // Content hashes also invalidate evidence when size and mtime happen to match.
    next.episodes = next.episodes.map((e) =>
      Object.values(e.files).some(
        (f) => hashes[f.path] !== current.hashes[f.path],
      )
        ? { ...e, revision: e.revision + 1 }
        : e,
    );
    next.episodes = runChecks(
      next.episodes,
      next.episodes.map((e) => e.id),
      now(),
    );
    next.hashes = hashes;
    next.version = current.version + 1;
    return this.store.saveDataset(next, version);
  }
  decide(id, episodeId, body) {
    const data = this.store.dataset(id);
    const index = data.episodes.findIndex((e) => e.id === episodeId);
    if (index < 0)
      throw Object.assign(new Error("轨迹不存在"), { status: 404 });
    data.episodes[index] = setUsageDecision(data.episodes[index], body, now());
    data.version++;
    return this.store.saveDataset(data, body.version);
  }
  preview(id, { ids, version }) {
    const dataset = this.store.dataset(id);
    if (dataset.version !== version)
      throw Object.assign(new Error("数据已变化，请刷新"), { status: 409 });
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      new Set(ids).size !== ids.length ||
      ids.some((id) => typeof id !== "string")
    )
      throw new Error("请选择不重复的轨迹");
    const input = dataset.episodes.filter((e) => ids.includes(e.id));
    if (input.length !== ids.length) throw new Error("所选轨迹不存在");
    const plan = planOutput(input);
    return {
      version,
      inputCount: input.length,
      keptIds: plan.kept.map((e) => e.id),
      excluded: plan.excluded,
    };
  }
  submit(body, key) {
    if (typeof key !== "string" || !key.length || key.length > 100)
      throw new Error("需要1–100字符幂等键");
    if (
      typeof body.name !== "string" ||
      typeof body.slug !== "string" ||
      !Array.isArray(body.ids) ||
      body.ids.some((id) => typeof id !== "string")
    )
      throw new Error("任务参数无效");
    const request = JSON.stringify(body);
    return this.store.transaction(() => {
      const previous = this.store.byKey(key, request);
      if (previous) return previous;
      const dataset = this.store.dataset(body.datasetId);
      if (dataset.version !== body.version)
        throw Object.assign(new Error("数据已变化，请刷新后提交"), {
          status: 409,
        });
      const task = createTask({
        ...body,
        id: randomUUID(),
        dataset,
        createdAt: now(),
      });
      const paths = new Set(
        task.input
          .flatMap((e) => Object.values(e.files).map((f) => f.path))
          .filter(Boolean),
      );
      task.source = dataset.source;
      task.hashes = Object.fromEntries(
        [...paths].map((p) => [p, dataset.hashes[p] ?? null]),
      );
      this.store.insertTask(task, key, request);
      return task;
    });
  }
  retry(id) {
    return this.store.transaction(() => {
      const task = transitionTask(
        this.store.task(id),
        "queued",
        now(),
        "按原输入快照重试",
      );
      this.store.saveTask(task);
      return task;
    });
  }
}
