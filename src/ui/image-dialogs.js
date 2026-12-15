import { IMAGE_PRESETS, IMAGE_STAGES, getImageConfig, dockerfileDraft } from '../domain/images.js';
import { button, esc, metadata, date } from './components.js';

export function imageDialog(state, modal) {
  const close = button('取消', 'close-modal');
  if (modal.kind === 'image-create' || modal.kind === 'image-edit') {
    const editing = modal.kind === 'image-edit';
    const preset = IMAGE_PRESETS.find(x => x.id === modal.id);
    const r = editing ? getImageConfig(state, modal.id) : (preset || { name: '', reference: '', baseImage: '', stage: '数据处理', architecture: 'linux/amd64', packages: '', description: '' });
    return {
      title: editing ? '编辑镜像配置' : '新建镜像配置', form: 'image-config-form',
      content: `<div class="notice">仅保存配置，不执行构建。${preset ? '模板中的 registry.example.com 是虚构地址，请替换为有权访问的基础镜像。' : '基础镜像的存在性、依赖安装及兼容性尚未验证。'} 不要填写密码或访问令牌。</div>
      <div class="image-form-grid"><label>配置名称<input name="name" maxlength="80" required value="${esc(editing ? r.name : preset ? preset.name + ' · 自定义' : '')}" placeholder="例如：抓取数据整理环境"></label><label>用途<select name="stage">${IMAGE_STAGES.map(s => `<option ${s === r.stage ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
      <label class="image-form-wide">计划产出镜像引用<input name="reference" maxlength="255" required value="${esc(editing ? r.reference : '')}" placeholder="例如：team/grasp-data:v1"><small>包括仓库名称和标签，仅登记计划产出；相同引用不可重复。</small></label>
      <label class="image-form-wide">基础镜像引用<input name="baseImage" maxlength="255" required value="${esc(r.baseImage)}" placeholder="registry.example.com/team/base:v1"><small>填写明确标签或 sha256 摘要，不填网址、账号或密码。</small></label>
      <label>目标架构<select name="architecture">${['linux/amd64', 'linux/arm64'].map(a => `<option ${a === r.architecture ? 'selected' : ''}>${a}</option>`).join('')}</select><small>仅记录目标，未验证 CPU / GPU / 驱动兼容性。</small></label>
      <label>Python 依赖（可选）<textarea name="packages" rows="3" maxlength="3000" placeholder="每行一个包名或包名==版本">${esc(r.packages)}</textarea><small>最多30项；基础镜像需已有 python 和 pip。不执行安装。</small></label>
      <label class="image-form-wide">配置说明<textarea name="description" rows="3" maxlength="1000" placeholder="记录使用场景、环境要求和选择依据">${esc(r.description)}</textarea></label></div>`,
      footer: close + '<button type="submit" class="button primary">保存配置</button>'
    };
  }
  const record = getImageConfig(state, modal.id);
  if (modal.kind === 'image-delete') return {
    title: '删除镜像配置', form: '',
    content: `<p>删除本浏览器中的 <strong>${esc(record.name)}</strong>（<code>${esc(record.reference)}</code>）？</p><div class="notice amber">只删除配置记录，不删除任何服务器镜像，也不影响原始数据集。建议先导出配置留档。</div>`,
    footer: close + button('导出配置 JSON', 'image-export', { id: record.id }) + button('确认删除配置', 'image-confirm-delete', { danger: true })
  };
  return {
    title: '镜像配置详情', form: '',
    content: `<div class="notice">配置草稿 · 未构建、未推送、未验证。下载的 Dockerfile 是文本草稿，不是镜像文件。</div>${metadata([
      ['配置名称', esc(record.name)], ['计划产出引用', `<code>${esc(record.reference)}</code>`],
      ['基础镜像', `<code>${esc(record.baseImage)}</code>`], ['用途 / 目标架构', esc(record.stage + ' / ' + record.architecture)],
      ['配置来源', esc(IMAGE_PRESETS.find(p => p.id === record.presetId)?.name || '自行配置')],
      ['配置修订', `r${record.revision}（记录修订号，非镜像版本）`], ['创建时间', date(record.createdAt)], ['更新时间', date(record.updatedAt)],
      ['说明', esc(record.description || '未填写')]
    ])}<h3>Dockerfile 草稿</h3><pre class="code-example image-dockerfile">${esc(dockerfileDraft(record))}</pre><p class="muted">需在接入构建服务后验证基础镜像、依赖和运行环境。含 registry.example.com 的示例引用不能直接使用。</p>`,
    footer: button('关闭', 'close-modal') + button('编辑配置', 'image-edit', { id: record.id }) + button('导出配置 JSON', 'image-export', { id: record.id }) + button('下载 Dockerfile 草稿', 'image-dockerfile', { id: record.id, primary: true })
  };
}
