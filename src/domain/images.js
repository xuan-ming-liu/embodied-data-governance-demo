/** Image configurations only. No registry state or build results are inferred here. */
export const IMAGE_STAGES = Object.freeze(['数据处理', '模型开发', '仿真调试']);
export const MAX_IMAGE_CONFIGS = 100;
export const IMAGE_PRESETS = Object.freeze([
  Object.freeze({ id: 'data', name: '数据处理环境', stage: '数据处理', baseImage: 'registry.example.com/embodied/data:demo', description: '用于配置数据读取、校验与清单整理环境。', architecture: 'linux/amd64', packages: '' }),
  Object.freeze({ id: 'model', name: '模型开发环境', stage: '模型开发', baseImage: 'registry.example.com/embodied/model:demo', description: '用于登记模型开发所需的基础环境与 Python 依赖。', architecture: 'linux/amd64', packages: '' }),
  Object.freeze({ id: 'simulation', name: '仿真调试环境', stage: '仿真调试', baseImage: 'registry.example.com/embodied/simulation:demo', description: '用于规划仿真与调试环境；驱动、GPU 和许可证兼容性需另行核验。', architecture: 'linux/amd64', packages: '' }),
]);

function text(value, name, max, optional = false) {
  if (typeof value !== 'string' || (!optional && !value.trim()) || value.trim().length > max || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(value)) {
    throw new Error(`${name}需为${optional ? '不超过' : '1–'}${max}字文本。`);
  }
  return value.trim();
}

// An intentionally small reference subset: explicit tag or SHA-256 digest, no credentials or URL.
export function imageReference(value) {
  const ref = text(value, '镜像引用', 255);
  if (!/^(?:[a-z0-9.-]+(?::[0-9]{1,5})?\/)?[a-z0-9]+(?:[._-][a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)*(?::[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}|@sha256:[a-f0-9]{64})$/.test(ref)) {
    throw new Error('镜像引用需包含明确标签或 sha256 摘要，例如 team/data:v1；不支持 URL、账号密码或空格。');
  }
  return ref;
}

export function normalizeImageConfig(input) {
  const name = text(input.name, '配置名称', 80);
  const reference = imageReference(input.reference);
  if (reference.includes('@')) throw new Error('计划产出的镜像请使用标签，构建前不能填写内容摘要。');
  const baseImage = imageReference(input.baseImage);
  if (baseImage === reference) throw new Error('产出引用不能与基础镜像相同，避免覆盖来源标签。');
  if (!IMAGE_STAGES.includes(input.stage)) throw new Error('请选择有效的用途。');
  if (!['linux/amd64', 'linux/arm64'].includes(input.architecture)) throw new Error('请选择有效的目标架构。');
  const lines = text(input.packages, 'Python 依赖', 3000, true).split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  if (lines.length > 30 || lines.some(x => !/^[A-Za-z0-9][A-Za-z0-9._-]*(?:==[A-Za-z0-9][A-Za-z0-9.!+_-]*)?$/.test(x))) {
    throw new Error('依赖每行一个包名或包名==版本，最多30项；不接受命令、URL或安装参数。');
  }
  const names = lines.map(x => x.split('==')[0].toLowerCase().replace(/[._-]+/g, '-'));
  if (new Set(names).size !== names.length) throw new Error('同一个 Python 包不能重复配置。');
  return { name, reference, baseImage, stage: input.stage, architecture: input.architecture,
    description: text(input.description, '说明', 1000, true), packages: lines.join('\n') };
}

export function getImageConfig(workspace, id) {
  const record = workspace.imageConfigs.find(x => x.id === id);
  if (!record) throw new Error('镜像配置不存在，请刷新列表。');
  return record;
}

export function saveImageConfig(workspace, input, { id, at, editing = false, presetId = '' }) {
  const previous = editing ? getImageConfig(workspace, id) : null;
  if (!editing && workspace.imageConfigs.some(x => x.id === id)) throw new Error('镜像配置 ID 已存在。');
  const fields = normalizeImageConfig(input);
  if (workspace.imageConfigs.some(x => x.id !== id && x.reference === fields.reference)) throw new Error('这个镜像引用已有配置，请编辑原配置或使用新标签。');
  const record = { ...fields, id, presetId: previous?.presetId ?? presetId,
    createdAt: previous?.createdAt ?? at, updatedAt: at, revision: (previous?.revision ?? 0) + 1 };
  const next = { ...workspace, imageConfigs: editing ? workspace.imageConfigs.map(x => x.id === id ? record : x) : [...workspace.imageConfigs, record] };
  validateImageConfigs(next.imageConfigs);
  return next;
}

export function deleteImageConfig(workspace, id) {
  getImageConfig(workspace, id);
  return { ...workspace, imageConfigs: workspace.imageConfigs.filter(x => x.id !== id) };
}

export function validateImageConfigs(records) {
  if (!Array.isArray(records) || records.length > MAX_IMAGE_CONFIGS) throw new Error('镜像配置存档无效，最多保存100项。');
  const ids = new Set(), refs = new Set();
  for (const r of records) {
    if (!r || typeof r.id !== 'string' || !/^IMG-[A-Za-z0-9-]{1,64}$/.test(r.id) || ids.has(r.id) ||
      !Number.isSafeInteger(r.revision) || r.revision < 1 ||
      !['createdAt', 'updatedAt'].every(k => typeof r[k] === 'string' && /^\d{4}-\d\d-\d\dT/.test(r[k]) && Number.isFinite(Date.parse(r[k]))) ||
      Date.parse(r.updatedAt) < Date.parse(r.createdAt) ||
      (r.presetId !== '' && !IMAGE_PRESETS.some(p => p.id === r.presetId))) throw new Error('镜像配置记录结构无效。');
    const normalized = normalizeImageConfig(r);
    if (Object.keys(normalized).some(k => normalized[k] !== r[k]) || refs.has(r.reference)) throw new Error('镜像配置字段不规范或引用重复。');
    ids.add(r.id); refs.add(r.reference);
  }
  return records;
}

export function filterImageConfigs(records, { query = '', stage = '', source = '' } = {}) {
  const term = query.trim().toLocaleLowerCase();
  return records.filter(r => (!stage || r.stage === stage) &&
    (!source || (source === 'preset' ? Boolean(r.presetId) : !r.presetId)) &&
    (!term || [r.name, r.reference, r.baseImage, r.description].some(x => x.toLocaleLowerCase().includes(term))))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
}

export function dockerfileDraft(record) {
  const config = normalizeImageConfig(record);
  const packages = config.packages.split('\n').filter(Boolean);
  return [
    '# Configuration draft only: not built, tested, pushed or checked for compatibility.',
    '# Replace registry.example.com references with an accessible base image before use.',
    '# If dependencies are configured, the base image must provide python and pip.',
    `# Target architecture (unverified): ${config.architecture}`,
    `FROM ${config.baseImage}`,
    'WORKDIR /workspace',
    ...(packages.length ? [`RUN ${JSON.stringify(['python', '-m', 'pip', 'install', '--no-cache-dir', ...packages])}`] : []),
    ''
  ].join('\n');
}

export function exportImageConfig(record) {
  validateImageConfigs([record]);
  return { schemaVersion: 1, kind: 'image-configuration', executionStatus: 'not-executed',
    configuration: { ...record }, dockerfile: dockerfileDraft(record) };
}
