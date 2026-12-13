/** Usage decisions do not change source facts or turn failed checks into passes. */
export function setUsageDecision(episode, { excluded, reason }, at) {
  if (typeof excluded !== "boolean" || typeof reason !== "string")
    throw new Error("排除决定或依据类型无效");
  reason = reason.trim();
  if (!reason || reason.length > 500)
    throw new Error("请填写 1–500 字的操作依据");
  const before = episode.excludedReason || "";
  const after = excluded ? reason : "";
  if (before === after) return episode;
  return {
    ...episode,
    excludedReason: after,
    decisionAudit: [
      ...(episode.decisionAudit || []),
      { at, action: excluded ? "exclude" : "restore", reason, before, after },
    ],
  };
}
