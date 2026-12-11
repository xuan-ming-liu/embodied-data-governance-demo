import { filterEpisodes } from '../../domain/episodes.js';
import { runChecks } from '../../domain/quality.js';
import { refreshFileEvidence } from '../../domain/import.js';
import { blankFilters } from '../ui-state.js';
export const currentRows = ctx => filterEpisodes(ctx.state.dataset.episodes, ctx.ui.filters);
export const reportIds = ctx => ctx.state.dataset.episodes.filter(e => !ctx.ui.reportId || e.id === ctx.ui.reportId).map(e => e.id);

export function check(ctx, ids) {
  if (!ids.length) {
    throw new Error('请选择要检查的轨迹。');
  }
  const state = ctx.state;
  const chosen = new Set(ids);
  const inspected = state.dataset.episodes.map(e => chosen.has(e.id) ? refreshFileEvidence(e, ctx.inventory) : e);
  ctx.commit({
    ...state,
    dataset: {
      ...state.dataset,
      episodes: runChecks(inspected, ids, ctx.now())
    }
  });
  ctx.notify('已按当前证据检查所选轨迹。检查不会补全缺失数据。');
  ctx.render();
}

export function catalogActions(ctx) {
  const { ui } = ctx;
  return {
    catalog: () => ctx.navigate('catalog'),
    'filter-status': id => {
      ui.filters.quality = id;
      ui.page = 1;
      ctx.render();
    },
    'clear-filters': () => {
      ui.filters = blankFilters();
      ui.page = 1;
      ctx.render();
    },
    prev: () => {
      ui.page = Math.max(1, ui.page - 1);
      ctx.render();
    },
    next: () => {
      ui.page++;
      ctx.render();
    },
    'select-episode': (id, target) => {
      target.checked ? ui.selected.add(id) : ui.selected.delete(id);
      ctx.render();
    },
    'select-page': (_, target) => {
      currentRows(ctx).slice((ui.page - 1) * ui.pageSize, ui.page * ui.pageSize).forEach(e => target.checked ? ui.selected.add(e.id) : ui.selected.delete(e.id));
      ctx.render();
    },
    'select-filtered': () => {
      currentRows(ctx).forEach(e => ui.selected.add(e.id));
      ctx.render();
    },
    'clear-selection': () => {
      ui.selected.clear();
      ctx.render();
    },
    'check-selected': () => check(ctx, [...ui.selected]),
    'check-report': () => check(ctx, reportIds(ctx)),
    'check-episode': id => check(ctx, [id]),
    'all-reports': () => ctx.navigate('report'),
    'episode-report': id => ctx.navigate('report', id),
    'focus-rule': id => {
      ui.issueRule = ui.issueRule === id ? '' : id;
      ui.issueSeverity = '';
      ui.issueLimit = 40;
      ctx.render();
    },
    'more-issues': () => {
      ui.issueLimit += 40;
      ctx.render();
    },
    'create-from-report': () => {
      ui.selected = new Set(reportIds(ctx));
      ctx.openModal('create-task');
    },
    'create-task': () => {
      if (!ui.selected.size) {
        throw new Error('请先选择轨迹。');
      }
      ctx.openModal('create-task');
    },
  };
}
