import { qualityStatus } from "./quality.js";

export function filterEpisodes(episodes, filters) {
  const query = (filters.query || "").trim().toLocaleLowerCase();
  const rows = episodes.filter(
    (e) =>
      (!query ||
        [e.id, e.description, e.taskType, e.robot, e.scene, ...e.tags]
          .join(" ")
          .toLocaleLowerCase()
          .includes(query)) &&
      (!filters.robot || e.robot === filters.robot) &&
      (!filters.taskType || e.taskType === filters.taskType) &&
      (!filters.scene || e.scene === filters.scene) &&
      (!filters.from || e.capturedAt.slice(0, 10) >= filters.from) &&
      (!filters.to || (Boolean(e.capturedAt) && e.capturedAt.slice(0, 10) <= filters.to)) &&
      (!filters.quality || qualityStatus(e) === filters.quality) &&
      (!filters.excluded || Boolean(e.excludedReason)),
  );
  const key = filters.sort || "id";
  return [...rows].sort((a, b) =>
    key === "duration"
      ? b.duration - a.duration || a.id.localeCompare(b.id)
      : key === "date"
        ? b.capturedAt.localeCompare(a.capturedAt) || a.id.localeCompare(b.id)
        : a.id.localeCompare(b.id, undefined, { numeric: true }),
  );
}

export function editMetadata(episode, { description, tags, reason }, at) {
  description = description.trim();
  reason = reason.trim();
  if (!description || !reason) throw new Error("请填写任务说明和修改依据。");
  if (description.length > 2000 || reason.length > 500)
    throw new Error("说明最多 2000 字，修改依据最多 500 字。");
  tags = [...new Set(tags.map((t) => t.trim()).filter(Boolean))];
  if (tags.length > 20 || tags.some((t) => t.length > 40))
    throw new Error("最多 20 个标签，每个标签最多 40 字。");
  if (
    episode.description === description &&
    JSON.stringify(episode.tags) === JSON.stringify(tags)
  )
    return episode;
  return {
    ...episode,
    description,
    tags,
    revision: episode.revision + 1,
    audit: [
      ...episode.audit,
      {
        at,
        reason,
        before: { description: episode.description, tags: episode.tags },
        after: { description, tags },
      },
    ].slice(-20),
  };
}
