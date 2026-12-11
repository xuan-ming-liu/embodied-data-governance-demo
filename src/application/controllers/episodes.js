import { markIssuePending } from '../../domain/quality.js';

export function episodeActions(ctx) {
  const findIssue = id => {
    const record = ctx.state.dataset.episodes.find(e => e.report?.items.some(i => i.id === id));
    if (!record) {
      throw new Error('问题记录不存在。');
    }
    return {
      record,
      issue: record.report.items.find(i => i.id === id)
    };
  };
  return {
    episode: id => {
      ctx.ui.time = 0;
      ctx.navigate('episode', id);
    },
    'adopt-description': () => {
      const form = ctx.root.querySelector('#metadata-form');
      form.elements.description.value = '抓取工作台上的红色方块，放入右侧料盒。';
      form.elements.reason.value = `已核对 ${ctx.ui.modal.id} 对应的示例采集计划`;
      form.dispatchEvent(new Event('input', {
        bubbles: true
      }));
    },
    unexclude: id => {
      ctx.updateEpisode(id, e => ({
        ...e,
        excludedReason: ''
      }));
      ctx.notify('已撤销排除，质量结果保持不变。');
      ctx.render();
    },
    'mark-pending': id => {
      const {record} = findIssue(id);
      ctx.updateEpisode(record.id, e => markIssuePending(e, id, ctx.now()));
      ctx.notify('已标记待处理，不改变检查结论。');
      ctx.render();
    },
    'locate-issue': id => {
      const {record, issue} = findIssue(id);
      ctx.ui.time = issue.time ?? 0;
      ctx.navigate('episode', record.id);
    },
  };
}
