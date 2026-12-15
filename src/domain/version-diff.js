import { toManifest } from './import.js';

/** Compare declared data, excluding transient evidence, reports and revision counters. */
export function compareDatasets(before, after) {
  if (!before || !after || before.id !== after.id) throw new Error('只能比较同一数据集。');
  const old = new Map(toManifest(before).episodes.map(e => [e.id, e]));
  const next = new Map(toManifest(after).episodes.map(e => [e.id, e]));
  const added = [], removed = [], changed = [];
  for (const [id, record] of next) {
    if (!old.has(id)) { added.push(id); continue; }
    const previous = old.get(id);
    const fields = Object.keys(record).filter(k => k !== 'id' && JSON.stringify(previous[k]) !== JSON.stringify(record[k]));
    if (fields.length) changed.push({ id, fields, before: previous, after: record });
  }
  for (const id of old.keys()) if (!next.has(id)) removed.push(id);
  return { added, removed, changed, nameChanged: before.name !== after.name };
}
