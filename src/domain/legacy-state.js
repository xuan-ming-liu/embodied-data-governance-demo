export function validateState(value) {
  if (
    !value ||
    value.schemaVersion !== 2 ||
    !Number.isInteger(value.revision) ||
    !value.dataset ||
    !Array.isArray(value.dataset.episodes) ||
    !value.dataset.episodes.length ||
    !Array.isArray(value.tasks)
  )
    throw new Error("浏览器存档格式不兼容，请先下载备份，再恢复示例。");
  for (const e of value.dataset.episodes) {
    if (
      !e ||
      typeof e.id !== "string" ||
      !Number.isFinite(e.duration) ||
      e.duration <= 0 ||
      !Number.isSafeInteger(e.revision) ||
      e.revision < 1 ||
      !e.files ||
      !Array.isArray(e.audit) ||
      !Array.isArray(e.tags) ||
      !Array.isArray(e.joints)
    )
      throw new Error("浏览器存档包含无效轨迹，请先备份后恢复。");
    if (
      e.report &&
      (!Array.isArray(e.report.items) ||
        e.report.items.some(
          (i) => !i || !["pass", "fail", "warn", "skip"].includes(i.status),
        ))
    )
      throw new Error("浏览器存档包含无效检查报告。");
  }
  for (const t of value.tasks)
    if (
      !t ||
      !["queued", "running", "completed", "failed"].includes(t.status) ||
      !Array.isArray(t.input) ||
      !Array.isArray(t.logs)
    )
      throw new Error("浏览器存档包含无效任务。");
  return value;
}

