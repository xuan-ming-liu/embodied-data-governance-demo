import { sampleDataset } from '../data/sample.js';
import { parseManifest, toManifest } from './import.js';
import { validateState } from './legacy-state.js';
export const WORKSPACE_SCHEMA = 3;
export const MAX_DATASETS = 20;

export function newWorkspace() {
  const dataset = sampleDataset();
  return {
    schemaVersion: WORKSPACE_SCHEMA,
    revision: 0,
    activeDatasetId: dataset.id,
    datasets: [dataset],
    tasks: [],
    savedAt: null
  };
}
/** A view projection, never a second persisted copy of the active dataset. */
export function activeDataset(workspace) {
  const dataset = workspace.datasets.find(d => d.id === workspace.activeDatasetId);
  if (!dataset) {
    throw new Error('当前数据集不存在，请恢复有效备份。');
  }
  return dataset;
}

export function replaceActiveDataset(workspace, dataset) {
  if (dataset.id !== workspace.activeDatasetId) {
    throw new Error('不能将其他数据集写入当前范围。');
  }
  return {
    ...workspace,
    datasets: workspace.datasets.map(d => d.id === dataset.id ? dataset : d)
  };
}

export function addDataset(workspace, dataset) {
  if (workspace.datasets.some(d => d.id === dataset.id)) {
    throw new Error(`数据集 ID ${dataset.id} 已存在。请使用新的 ID，或对已有数据集重新关联目录。`);
  }
  if (workspace.datasets.length >= MAX_DATASETS) {
    throw new Error(`最多保留 ${MAX_DATASETS} 个数据集，请先备份并移除不再使用的数据集。`);
  }
  return {
    ...workspace,
    activeDatasetId: dataset.id,
    datasets: [...workspace.datasets, dataset]
  };
}

export function switchDataset(workspace, id) {
  if (!workspace.datasets.some(d => d.id === id)) {
    throw new Error('数据集不存在。');
  }
  return {
    ...workspace,
    activeDatasetId: id
  };
}

export function removeDataset(workspace, id) {
  if (workspace.datasets.length <= 1) {
    throw new Error('至少保留一个数据集。');
  }
  if (workspace.tasks.some(t => t.dataset.id === id && ['queued', 'running'].includes(t.status))) {
    throw new Error('该数据集有未完成任务，请先执行或处理失败状态后再移除。');
  }
  const datasets = workspace.datasets.filter(d => d.id !== id);
  if (datasets.length === workspace.datasets.length) {
    throw new Error('数据集不存在。');
  }
  return {
    ...workspace,
    datasets,
    activeDatasetId: workspace.activeDatasetId === id ? datasets[0].id : workspace.activeDatasetId
  };
}
/** Parse an external backup as metadata. Never restore file evidence or execution authority. */
export function restoreWorkspaceMetadata(raw, current) {
  const backup = migrateWorkspace(raw);
  const datasets = backup.datasets.map(source => {
    const dataset = parseManifest(toManifest(source));
    return {
      ...dataset,
      episodes: dataset.episodes.map((e, i) => ({
        ...e,
        revision: source.episodes[i].revision + 1,
        excludedReason: source.episodes[i].excludedReason || '',
      }))
    };
  });
  return {
    ...current,
    datasets,
    activeDatasetId: backup.activeDatasetId
  };
}
/** Validate persisted shapes before any UI can consume them. */
export function validateWorkspace(value) {
  if (!value || value.schemaVersion !== WORKSPACE_SCHEMA || !Number.isSafeInteger(value.revision) || value.revision < 0 ||
  !Array.isArray(value.datasets) || !value.datasets.length || value.datasets.length > MAX_DATASETS ||
  !Array.isArray(value.tasks) || value.tasks.length > 30) {
    throw new Error('工作区存档无效或版本不兼容，请先下载原始存档。');
  }
  const ids = new Set();
  for (const dataset of value.datasets) {
    if (!dataset || typeof dataset.id !== 'string' || !dataset.id.trim() || ids.has(dataset.id) || typeof dataset.name !== 'string') {
      throw new Error('工作区包含无效或重复的数据集。');
    }
    ids.add(dataset.id);
    // Existing metadata parser is the single validation boundary for episode content.
    parseManifest(toManifest(dataset));
    validateState({
      schemaVersion: 2,
      revision: value.revision,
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
  }
  if (!ids.has(value.activeDatasetId)) {
    throw new Error('当前数据集引用无效。');
  }
  const taskIds = new Set();
  for (const task of value.tasks) {
    if (!task || typeof task.id !== 'string' || taskIds.has(task.id) || !task.dataset || typeof task.dataset.id !== 'string' ||
    typeof task.name !== 'string' || typeof task.slug !== 'string' || !task.config || !Array.isArray(task.input) || !task.input.length ||
    !Array.isArray(task.logs) || !['queued', 'running', 'completed', 'failed'].includes(task.status)) {
      throw new Error('任务存档结构无效。');
    }
    taskIds.add(task.id);
    parseManifest(toManifest({
      ...task.dataset,
      episodes: task.input
    }));
    validateState({ schemaVersion: 2, revision: value.revision, dataset: { episodes: task.input }, tasks: [] });
    if (task.input.some(e => ['description', 'robot', 'scene', 'taskType'].some(key => typeof e[key] !== 'string')) ||
      typeof task.config.ruleVersion !== 'string' ||
      !Number.isInteger(task.attempts) || task.attempts < 1 ||
      !Number.isInteger(task.step) || task.step < 0 || task.step > 4 ||
      task.logs.some(log => !log || typeof log.at !== 'string' || typeof log.message !== 'string')) {
      throw new Error('任务快照或执行记录无效。');
    }
    if (task.status === 'completed' && (!task.output || !Array.isArray(task.output.episodes) || !Array.isArray(task.output.excluded))) {
      throw new Error('已完成任务的产物缺失。');
    }
  }
  return value;
}

export function migrateWorkspace(raw) {
  if (raw?.schemaVersion === WORKSPACE_SCHEMA) {
    return validateWorkspace(raw);
  }
  const old = validateState(raw);
  return validateWorkspace({
    schemaVersion: WORKSPACE_SCHEMA,
    revision: old.revision,
    activeDatasetId: old.dataset.id,
    datasets: [old.dataset],
    tasks: old.tasks,
    savedAt: old.savedAt
  });
}
