const pages = new Set(['datasets', 'catalog', 'episode', 'report', 'tasks', 'user', 'images']);
/** Dataset-scoped deep links avoid opening an equal episode ID from another dataset. */
export function installRouter(ctx) {
  let reverting = false;
  const apply = () => {
    if (reverting) {
      reverting = false;
      return;
    }
    if (ctx.ui.dirty && !ctx.confirmDiscard()) {
      reverting = true;
      location.hash = ctx.ui.lastHash;
      return;
    }
    const [path, query = ''] = location.hash.slice(2).split('?');
    const [page, id = ''] = path.split('/');
    ctx.ui.pageName = pages.has(page)?page: 'datasets';
    let decoded = '';
    try {
      decoded = decodeURIComponent(id);
    } catch {
      /* Invalid IDs render a not-found view. */
    }
    const scope = new URLSearchParams(query).get('dataset');
    const mismatch = scope && scope !== ctx.data.activeDatasetId;
    ctx.ui.episodeId = ctx.ui.pageName === 'episode' && !mismatch?decoded: '';
    ctx.ui.reportId = ctx.ui.pageName === 'report'?decoded: '';
    ctx.ui.taskId = ctx.ui.pageName === 'tasks'?decoded: '';
    ctx.ui.routeMismatch = mismatch && ['episode', 'report'].includes(ctx.ui.pageName)?scope: '';
    ctx.ui.modal = null;
    ctx.ui.pendingImport = null;
    ctx.ui.dirty = false;
    ctx.ui.draft = null;
    ctx.ui.formInitial = null;
    ctx.ui.lastHash = location.hash;
    window.scrollTo(0, 0);
    ctx.render();
  };
  ctx.navigate = (page, id = '') => {
    if (ctx.ui.dirty && !ctx.confirmDiscard()) {
      return;
    }
    ctx.ui.dirty = false;
    ctx.ui.draft = null;
    ctx.ui.formInitial = null;
    ctx.ui.toast = '';
    const scope = ['episode', 'report'].includes(page)?`?dataset=${encodeURIComponent(ctx.data.activeDatasetId)}`: '';
    const hash = `#/${page}${id?'/'+encodeURIComponent(id):''}${scope}`;
    if (location.hash === hash) {
      apply();
    } else {
      location.hash = hash;
    }
  };
  window.addEventListener('hashchange', apply);
  return apply;
}
