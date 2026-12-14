import { parseManifest, toManifest } from './import.js';
import { validateState } from './legacy-state.js';

export function validateDataset(dataset) {
  if (!dataset || typeof dataset.id !== 'string' || !dataset.id.trim() || typeof dataset.name !== 'string') {
    throw new Error('工作区包含无效或重复的数据集。');
  }
  if (dataset.versionSequence !== undefined && (!Number.isSafeInteger(dataset.versionSequence) || dataset.versionSequence < 0)) {
    throw new Error('数据集版本序号无效。');
  }
  // Existing metadata parser is the single validation boundary for episode content.
  parseManifest(toManifest(dataset));
  validateState({
    schemaVersion: 2,
    revision: 0,
    dataset,
    tasks: []
  });
  for (const episode of dataset.episodes) {
    if (['description', 'robot', 'scene', 'taskType', 'capturedAt'].some(key => typeof episode[key] !== 'string')) {
      throw new Error('轨迹元数据字段类型无效。');
    }
    if (!['sample', 'local', 'manifest'].includes(episode.sourceKind) || typeof episode.excludedReason !== 'string') {
      throw new Error('轨迹来源或使用决定无效。');
    }
    if (episode.report && (!Number.isInteger(episode.report.revision) || typeof episode.report.ruleVersion !== 'string' ||
    episode.report.items.some(i => typeof i.id !== 'string' || typeof i.position !== 'string' || typeof i.message !== 'string'))) {
      throw new Error('质量报告结构无效。');
    }
  }
  return dataset;
}
