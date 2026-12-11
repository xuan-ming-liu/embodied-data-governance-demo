import { qualityStatus, RULE_VERSION } from "./quality.js";

export const PRESETS = {
  standardize: {
    name: "规范字段并生成清单",
    description: "统一输出字段，将 ur5e 规范为 UR5e，保留来源版本。",
  },
  manifest: {
    name: "筛选并生成清单",
    description: "映射为相同输出结构，保留机器人型号原值。",
  },
};

export function planOutput(episodes) {
  const kept = [],
    excluded = [];
  for (const episode of episodes) {
    const status = qualityStatus(episode);
    const reasons = [];
    if (episode.excludedReason)
      reasons.push(`人工排除：${episode.excludedReason}`);
    if (status === "unchecked") reasons.push("尚未检查");
    if (status === "stale") reasons.push("数据或规则已变更，需要复查");
    if (status === "unverified") reasons.push("存在未核验项目");
    if (status === "fail")
      reasons.push(
        ...episode.report.items
          .filter((i) => i.status === "fail")
          .map((i) => `${i.rule} · ${i.position}：${i.message}`),
      );
    if (reasons.length)
      excluded.push({ id: episode.id, revision: episode.revision, reasons });
    else kept.push(episode);
  }
  return { kept, excluded };
}

export function createTask({
  id,
  name,
  slug,
  dataset,
  ids,
  createdAt,
  preset = "standardize",
}) {
  if (!Object.hasOwn(PRESETS, preset)) throw new Error("不支持的处理预设。");
  name = name.trim();
  slug = slug.trim();
  if (!name || name.length > 100)
    throw new Error("任务名称为必填，最多 100 字。");
  if (!/^[a-z0-9][a-z0-9-]{0,60}$/.test(slug))
    throw new Error("产出标识仅支持小写字母、数字和短横线，最多 61 字。");
  const chosen = new Set(ids);
  if (!chosen.size || chosen.size !== ids.length)
    throw new Error("请选择不重复的输入轨迹。");
  const input = dataset.episodes.filter((e) => chosen.has(e.id));
  if (input.length !== chosen.size)
    throw new Error("所选轨迹已经变化，请重新选择。");
  const plan = planOutput(input);
  if (!plan.kept.length)
    throw new Error("没有符合条件的轨迹。请先检查并处理问题，至少保留 1 条。");
  return {
    id,
    name,
    slug,
    dataset: { id: dataset.id, name: dataset.name },
    createdAt,
    input: structuredClone(input),
    config: {
      preset,
      ruleVersion: RULE_VERSION,
      mapping: "manifest-v1",
      onlyChecked: true,
    },
    status: "queued",
    step: 0,
    attempts: 1,
    logs: [{ at: createdAt, message: `已冻结 ${input.length} 条输入轨迹。` }],
    output: null,
    error: "",
  };
}

export function buildOutput(task) {
  if (task.config.ruleVersion !== RULE_VERSION) throw new Error("任务规则版本与当前实现不一致，请重新检查并创建新任务，原快照保留。");
  // Only a missing preset uses the documented legacy default.
  const preset = task.config.preset === undefined ? 'standardize' : task.config.preset;
  if (!Object.hasOwn(PRESETS, preset)) throw new Error('任务处理预设不受支持，请重新创建任务。');
  if (task.config.mapping !== 'manifest-v1' || task.config.onlyChecked !== true) {
    throw new Error('任务映射或筛选配置不受支持，请重新创建任务。');
  }
  const plan = planOutput(task.input);
  if (!plan.kept.length) throw new Error("当前输入快照没有可保留的轨迹。");
  const episodes = plan.kept.map((e) => ({
    episode_id: e.id,
    source: { dataset_id: task.dataset.id, revision: e.revision },
    task: { type: e.taskType, description: e.description },
    robot: {
      model:
        preset === "manifest"
          ? e.robot
          : e.robot.trim().toLowerCase() === "ur5e"
            ? "UR5e"
            : e.robot.trim(),
    },
    scene: e.scene,
    captured_at: e.capturedAt || null,
    duration_seconds: e.duration,
    tags: [...e.tags],
    modalities: Object.fromEntries(
      Object.entries(e.files).map(([key, file]) => [key, { uri: file.path }]),
    ),
    evidence_kind: e.sourceKind,
  }));
  return {
    version: `${task.slug}-${task.id}`,
    schema: "Episode Manifest v1",
    episodes,
    excluded: plan.excluded,
    duration: plan.kept.reduce((sum, e) => sum + e.duration, 0),
    mapping: [
      "id → episode_id",
      "description → task.description",
      preset === "manifest"
        ? "robot → robot.model（保留原值）"
        : "robot → robot.model（ur5e 统一为 UR5e）",
      "files.*.path → modalities.*.uri",
    ],
  };
}

const transitions = {
  queued: ["running"],
  running: ["completed", "failed"],
  failed: ["queued"],
  completed: [],
};
export function transitionTask(task, status, at, message = "") {
  if (!transitions[task.status]?.includes(status))
    throw new Error(`不允许的任务状态转换：${task.status} → ${status}`);
  return {
    ...task,
    status,
    attempts: task.attempts + (status === "queued" ? 1 : 0),
    step: status === "queued" ? 0 : task.step,
    error: status === "queued" ? "" : task.error,
    logs: [...task.logs, { at, message: message || status }],
  };
}

export function recoverTasks(tasks, at) {
  return tasks.map((t) =>
    t.status === "running"
      ? {
          ...transitionTask(
            t,
            "failed",
            at,
            "页面关闭或刷新，任务执行中断。可按原快照重试。",
          ),
          error: "执行被中断",
          output: null,
        }
      : t,
  );
}

export function outputJSONL(task) {
  if (task.status !== "completed" || !task.output)
    throw new Error("任务尚未完成，无法下载产出。");
  return task.output.episodes.map((e) => JSON.stringify(e)).join("\n") + "\n";
}
