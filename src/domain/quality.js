/** Deterministic checks over evidence. No browser, clock, or storage dependencies. */
export const RULE_VERSION = "2.0";
export const MODALITIES = ["front", "wrist", "state", "action"];

/** Handling decisions are separate from evidence and never change a check result. */
export function issueHandling(episode, issueId) {
  if (episode.excludedReason) return "excluded";
  return episode.issueHandling?.[issueId]?.status === "pending"
    ? "pending"
    : "open";
}

export function markIssuePending(episode, issueId, at) {
  const issue = episode.report?.items.find((i) => i.id === issueId);
  if (!issue || !["fail", "warn"].includes(issue.status)) {
    throw new Error("只有异常或未核验项可以标记待处理。");
  }
  return {
    ...episode,
    issueHandling: {
      ...episode.issueHandling,
      [issueId]: { status: "pending", at },
    },
  };
}
export const RULES = [
  {
    id: "Q01",
    name: "必需文件",
    basis:
      "四项文件引用齐全；已选择目录中的文件存在且非空。仅清单声明不算文件核验。",
  },
  {
    id: "Q02",
    name: "必要字段",
    basis: "任务说明、机器人型号、场景和任务类型为非空文本。",
  },
  {
    id: "Q03",
    name: "时间戳",
    basis:
      "提供的状态与动作时间戳数组非空、有限、非负、严格递增，且不超过轨迹时长。未提供则未核验。",
  },
  {
    id: "Q04",
    name: "相机完整性",
    basis:
      "核对清单中的帧数与 duration × fps，相差不超过一帧；不解码视频，不判断画面与动作正确性。",
  },
];

export function checkEpisode(episode, checkedAt) {
  const items = [];
  const add = (rule, status, position, message, time = null) =>
    items.push({
      id: `${episode.id}:${rule}:${position}`,
      rule,
      status,
      position,
      message,
      time,
    });
  for (const key of MODALITIES) {
    const file = episode.files[key];
    if (!file?.path) add("Q01", "fail", key, `缺少 ${key} 文件路径。`);
    else if (file.exists === false)
      add("Q01", "fail", file.path, `${key} 文件未找到或为空，影响整段轨迹。`);
    else if (
      file.exists !== true ||
      !["local", "sample"].includes(file.evidence)
    ) {
      add("Q01", "warn", file.path, "只有文件引用，尚未选择目录核验文件。");
    } else
      add(
        "Q01",
        "pass",
        file.path,
        `${key} 文件${file.evidence === "sample" ? "模拟清单存在" : "已在本地目录确认非空"}。`,
      );
  }
  for (const field of ["description", "robot", "scene", "taskType"]) {
    add(
      "Q02",
      episode[field]?.trim() ? "pass" : "fail",
      field,
      episode[field]?.trim()
        ? "必填字段非空。"
        : `${field} 为空，需人工核对后补充。`,
    );
  }
  for (const key of ["state", "action"]) {
    const times = episode.timestamps?.[key];
    if (!times?.length) {
      add("Q03", "warn", key, "未提供时间戳数组，未核验。");
      continue;
    }
    const bad = times.findIndex(
      (v, i) =>
        !Number.isFinite(v) ||
        v < 0 ||
        v > episode.duration ||
        (i > 0 && v <= times[i - 1]),
    );
    if (bad >= 0)
      add(
        "Q03",
        "fail",
        `${key}[${bad}]`,
        "时间戳缺失、越界或未严格递增。",
        Number.isFinite(times[bad])
          ? Math.max(0, Math.min(episode.duration, times[bad]))
          : null,
      );
    else add("Q03", "pass", key, `已检查提供的 ${times.length} 个采样点。`);
  }
  for (const key of ["front", "wrist"]) {
    const file = episode.files[key];
    const info = episode.cameras?.[key];
    if (!file?.path || file.exists === false)
      add("Q04", "skip", key, "文件缺失，跳过相机完整性检查。");
    else if (
      !info ||
      !Number.isFinite(info.fps) ||
      info.fps <= 0 ||
      !Number.isInteger(info.frames) ||
      info.frames < 0
    )
      add("Q04", "warn", key, "帧数或帧率未提供，未核验。");
    else {
      const expected = episode.duration * info.fps;
      add(
        "Q04",
        Math.abs(info.frames - expected) <= 1 ? "pass" : "fail",
        key,
        `清单声明 ${info.frames} 帧；按 ${episode.duration}s × ${info.fps}fps 预期 ${Math.round(expected)} 帧。未解码视频。`,
      );
    }
  }
  return {
    revision: episode.revision,
    ruleVersion: RULE_VERSION,
    checkedAt,
    items,
  };
}

export function qualityStatus(episode) {
  if (!episode.report) return "unchecked";
  if (
    episode.report.revision !== episode.revision ||
    episode.report.ruleVersion !== RULE_VERSION
  )
    return "stale";
  if (episode.report.items.some((i) => i.status === "fail")) return "fail";
  if (episode.report.items.some((i) => i.status === "warn"))
    return "unverified";
  return "pass";
}

export function summarize(episodes) {
  const result = {
    total: episodes.length,
    duration: 0,
    pass: 0,
    fail: 0,
    unverified: 0,
    unchecked: 0,
    stale: 0,
    excluded: 0,
  };
  for (const e of episodes) {
    result.duration += e.duration;
    result[qualityStatus(e)]++;
    if (e.excludedReason) result.excluded++;
  }
  return result;
}

export function runChecks(episodes, ids, checkedAt) {
  const chosen = new Set(ids);
  if (!ids.length || chosen.size !== ids.length) throw new Error('检查范围不能为空或包含重复轨迹。');
  const available = new Set(episodes.map(episode => episode.id));
  if (ids.some(id => !available.has(id))) throw new Error('检查范围中的轨迹不存在，数据可能已变化。');
  return episodes.map((e) =>
    chosen.has(e.id) ? { ...e, report: checkEpisode(e, checkedAt) } : e,
  );
}
