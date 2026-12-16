import { MODALITIES } from './quality.js';

/** Summarize freshly parsed directory evidence, deduplicating shared paths. */
export function summarizeFiles(dataset) {
  const paths = new Map(), unassigned = [];
  for (const episode of dataset.episodes) {
    for (const key of MODALITIES) {
      const file = episode.files[key], reference = { episodeId:episode.id, key };
      if (!file?.path) {
        unassigned.push({ path:'', status:'unassigned', references:[reference] });
        continue;
      }
      if (!paths.has(file.path)) paths.set(file.path, { path:file.path,
        status:file.evidence !== 'local' ? 'unverified' : file.exists ? 'found' : file.size === 0 ? 'empty' : 'missing',
        references:[] });
      paths.get(file.path).references.push(reference);
    }
  }
  const files = [...paths.values()];
  const problems = [...files.filter(f => f.status !== 'found'), ...unassigned];
  return { referenced:files.length, found:files.filter(f => f.status === 'found').length,
    missing:files.filter(f => ['missing', 'empty'].includes(f.status)).length,
    unverified:files.filter(f => f.status === 'unverified').length, unassigned:unassigned.length,
    affectedIds:[...new Set(problems.flatMap(f => f.references.map(r => r.episodeId)))], problems };
}

/** Reattachment changes revisions only when source facts or file evidence changed. */
export function attachmentResult(before, after) {
  const revisions = new Map(before.episodes.map(e => [e.id, e.revision]));
  return { datasetId:after.id, total:after.episodes.length, files:summarizeFiles(after),
    changed:after.episodes.filter(e => e.revision !== revisions.get(e.id)).map(e => ({ id:e.id, before:revisions.get(e.id), after:e.revision })) };
}
