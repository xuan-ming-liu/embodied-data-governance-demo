import { heading, esc, stat, button, tag } from './components.js';

export function userView(state) {
  const p = state.profile;
  return heading('PERSONAL WORKSPACE', '用户中心', '管理个人展示资料，查看当前浏览器中的数据与版本。') + `
    <section class="profile-banner panel"><div class="profile-avatar" aria-hidden="true">${esc(p.displayName.slice(0, 1))}</div>
      <div><h2>${esc(p.displayName)}</h2><p>${esc(p.organization || '尚未填写所属团队')}</p>${tag('前端个人资料', 'blue')}</div>
      <div class="profile-mode"><strong>当前浏览器工作区</strong><p>资料仅用于显示和版本署名，不代表登录身份或权限。</p></div></section>
    <div class="stats">${stat('数据集', state.datasets.length, '当前登记')}${stat('保存版本', state.versions.length, '按数据集分别管理')}${stat('处理任务', state.tasks.length, '保留现有整理记录')}${stat('已完成', state.tasks.filter(t => t.status === 'completed').length, '处理任务完成数')}</div>
    <div class="profile-grid"><section class="panel pad"><h2>个人资料</h2><form id="profile-form" class="profile-form">
      <label>显示名称<input name="displayName" value="${esc(p.displayName)}" maxlength="40" required autocomplete="nickname"></label>
      <label>所属团队<input name="organization" value="${esc(p.organization)}" maxlength="100" placeholder="选填，例如：数据研究组" autocomplete="organization"></label>
      <label>联系邮箱<input name="email" type="email" value="${esc(p.email)}" maxlength="120" placeholder="选填" autocomplete="email"></label>
      <p class="muted">新保存的版本会使用此显示名称署名，历史署名保持不变。</p>
      <div class="actions"><button type="submit" class="button primary">保存资料</button>${button('撤销修改', 'discard-profile')}</div>
    </form></section><section class="panel pad"><h2>我的工作区</h2><p class="muted">数据集版本、任务记录、个人资料和镜像配置保存在当前浏览器中。换电脑后不会自动同步。</p>
      <div class="workspace-shortcuts">${button('查看数据集版本', 'dataset-versions', { primary: true, id: state.activeDatasetId })}${button('导出工作区备份', 'backup')}${button('恢复备份元数据', 'restore')}</div>
      <div class="notice">当前暂不接入账号服务；登录认证、团队权限和云端同步将在有服务器后接入。</div></section></div>`;
}
