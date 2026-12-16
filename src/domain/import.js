import { MODALITIES } from "./quality.js";
import { manifestText, manifestTags, captureTime, manifestSignal } from "./manifest-fields.js";
export const MAX_EPISODES = 1000;
export const MAX_MANIFEST_BYTES = 2 * 1024 * 1024;

export function safePath(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  const path = value.trim().replaceAll("\\", "/");
  if (
    path.startsWith("/") ||
    path.includes(":") ||
    path.split("/").some((p) => ["..", ".", ""].includes(p)) ||
    /[\x00-\x1f]/.test(path)
  ) {
    throw new Error(`文件路径必须是清单目录下的相对路径：${path.slice(0, 80)}`);
  }
  return path;
}

/** Inventory is trusted only when built from File objects selected by the user. */
export function parseManifest(raw, inventory = null) {
  if (!raw || raw.schemaVersion !== 1 || !Array.isArray(raw.episodes))
    throw new Error("清单需要 schemaVersion: 1 和 episodes 数组。");
  if (!raw.episodes.length || raw.episodes.length > MAX_EPISODES)
    throw new Error(`每次导入 1–${MAX_EPISODES} 条轨迹。`);
  const ids = new Set();
  const episodes = raw.episodes.map((input, index) => {
    try {
      if (!input || typeof input !== "object")
        throw new Error(`第 ${index + 1} 条轨迹格式无效。`);
      const id = manifestText(input.id, `episodes[${index}].id`, 100);
      if (!/^[\p{L}\p{N}_-]+$/u.test(id) || ids.has(id))
        throw new Error(`轨迹 ID 无效或重复：${id || index + 1}`);
      ids.add(id);
      if (
        !Number.isFinite(input.duration) ||
        input.duration <= 0 ||
        input.duration > 86400
      )
        throw new Error(`${id} 的 duration 必须为 0–86400 之间的秒数。`);
      const capturedAt = captureTime(input.capturedAt, id);
      const files = Object.fromEntries(
        MODALITIES.map((key) => {
          let path;
          try { path = safePath(input.files?.[key]?.path); }
          catch (error) { throw new Error(`files.${key}.path：${error.message}`); }
          const file = inventory?.get(path);
          return [
            key,
            {
              path,
              exists: !path
                ? false
                : inventory
                  ? Boolean(file && file.size > 0)
                  : null,
              evidence: inventory ? "local" : "manifest",
              size: file?.size ?? null,
              modifiedAt: file?.lastModified ?? null,
            },
          ];
        }),
      );
      const timestamps = {};
      for (const key of ["state", "action"]) {
        const v = input.timestamps?.[key];
        if (
          v !== undefined &&
          (!Array.isArray(v) ||
            v.length > 5000 ||
            v.some((x) => x !== null && typeof x !== "number"))
        )
          throw new Error(
            `${id} 的 ${key} 时间戳应为最多 5000 项的数值或 null 数组。`,
          );
        if (v) timestamps[key] = [...v];
      }
      const joints = input.joints ?? [];
      if (
        !Array.isArray(joints) ||
        joints.length > 1000 ||
        joints.some(
          (p, i) =>
            !p ||
            ![p.t, p.j1, p.j2].every(Number.isFinite) ||
            p.t < 0 ||
            p.t > input.duration ||
            (i > 0 && p.t <= joints[i - 1].t),
        )
      )
        throw new Error(`${id} 的 joints 必须按 t 递增，最多 1000 项。`);
      const cameras = {};
      for (const key of ["front", "wrist"]) {
        const info = input.cameras?.[key];
        if (info) cameras[key] = { frames: info.frames, fps: info.fps };
      }
      return {
        id,
        taskType: manifestText(input.taskType, `${id}.taskType`, 80),
        robot: manifestText(input.robot, `${id}.robot`, 80),
        scene: manifestText(input.scene, `${id}.scene`, 120),
        capturedAt,
        duration: input.duration,
        description: manifestText(input.description, `${id}.description`, 2000),
        tags: manifestTags(input.tags, id),
        files,
        timestamps,
        cameras,
        joints: joints.map((p) => ({ t: p.t, j1: p.j1, j2: p.j2 })),
        ...(input.signal === undefined ? {} : { signal: manifestSignal(input.signal, id) }),
        sourceKind: inventory ? "local" : "manifest",
        revision: 1,
        report: null,
        excludedReason: manifestText(input.excludedReason, `${id}.excludedReason`, 500),
        audit: [],
      };
    } catch (error) {
      const label = typeof input?.id === 'string' ? input.id.slice(0, 100) : '未提供有效ID';
      throw new Error(`第 ${index + 1} 条轨迹（${label}），episodes[${index}]：${error.message} 请修正该记录后重新导入。`);
    }
  });
  return {
    id: manifestText(raw.id, 'id', 100) || "imported-dataset",
    name: manifestText(raw.name, 'name', 120) || "导入的数据集",
    episodes,
  };
}

export function toManifest(dataset) {
  return {
    schemaVersion: 1,
    id: dataset.id,
    name: dataset.name,
    episodes: dataset.episodes.map(
      ({
        id,
        taskType,
        robot,
        scene,
        capturedAt,
        duration,
        description,
        tags,
        files,
        timestamps,
        cameras,
        joints,
        signal,
        excludedReason,
      }) => ({
        id,
        taskType,
        robot,
        scene,
        capturedAt,
        duration,
        description,
        tags,
        excludedReason: excludedReason || "",
        files: Object.fromEntries(
          MODALITIES.map((k) => [k, { path: files[k]?.path || "" }]),
        ),
        timestamps,
        cameras,
        joints,
        ...(signal === undefined ? {} : { signal }),
      }),
    ),
  };
}

/** Reattaching files must preserve human edits and invalidate changed evidence. */
export function reattachDataset(current, incoming) {
  if (
    incoming.id !== current.id ||
    incoming.episodes.length !== current.episodes.length
  ) {
    throw new Error(`目录清单与当前数据集不一致：当前 ${current.id}（${current.episodes.length} 条），目录 ${incoming.id}（${incoming.episodes.length} 条）。请选择原目录，或将新目录登记为独立数据集。`);
  }
  const records = new Map(incoming.episodes.map((e) => [e.id, e]));
  const episodes = current.episodes.map((e) => {
    const next = records.get(e.id);
    if (!next) throw new Error(`目录中的轨迹不匹配：缺少 ${e.id}，未更新数据。`);
    const mismatch = MODALITIES.find(k => e.files[k]?.path !== next.files[k]?.path);
    if (mismatch) throw new Error(`轨迹 ${e.id} 的 files.${mismatch}.path 不匹配：当前 ${e.files[mismatch]?.path || '未填写'}，目录 ${next.files[mismatch]?.path || '未填写'}。未更新数据；路径改变请作为新数据集登记。`);
    // Update source facts while preserving human-owned fields and decisions.
    const sourceFields = ['files', 'taskType', 'robot', 'scene', 'capturedAt', 'duration', 'timestamps', 'cameras', 'joints', 'signal'];
    const changed = sourceFields.some(key => JSON.stringify(e[key]) !== JSON.stringify(next[key]));
    const source = Object.fromEntries(sourceFields.map(key => [key, structuredClone(next[key])]));
    return {
      ...e,
      ...source,
      sourceKind: "local",
      revision: e.revision + (changed ? 1 : 0),
    };
  });
  return { ...current, episodes };
}

/** A new check cannot treat a previous tab's File evidence as a fresh directory inspection. */
export function refreshFileEvidence(episode, inventory) {
  if (episode.sourceKind === 'sample') return episode;
  const attached = Boolean(inventory?.size);
  const files = Object.fromEntries(MODALITIES.map(key => {
    const old = episode.files[key];
    const file = attached ? inventory.get(old.path) : null;
    return [key, {
      path: old.path,
      exists: !old.path ? false : attached ? Boolean(file && file.size > 0) : null,
      evidence: attached ? 'local' : 'manifest',
      size: file?.size ?? null,
      modifiedAt: file?.lastModified ?? null,
    }];
  }));
  const changed = JSON.stringify(files) !== JSON.stringify(episode.files);
  return { ...episode, files, sourceKind: attached ? 'local' : 'manifest', revision: episode.revision + (changed ? 1 : 0) };
}
