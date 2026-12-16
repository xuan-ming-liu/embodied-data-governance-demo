export const blankFilters = () => ({
  query: '',
  robot: '',
  taskType: '',
  scene: '',
  from: '',
  to: '',
  quality: '',
  sort: 'id',
  excluded: false
});

export function createUiState() {
  return {
    pageName: 'datasets',
    episodeId: '',
    reportId: '',
    taskId: '',
    taskTab: 'result',
    centerTab: 'versions',
    versionDatasetId: '',
    versionId: '',
    versionLimit: 30,
    versionBusy: false,
    attachVersionId: '',
    selected: new Set(),
    filters: blankFilters(),
    page: 1,
    pageSize: 8,
    modal: null,
    time: 0,
    issueRule: '',
    issueSeverity: '',
    issueHandling: '',
    issueLimit: 40,
    resultLimit: 40,
    toast: '',
    error: false,
    pendingImport: null,
    attachmentResult: null,
    importMode: 'register',
    importing: false,
    dirty: false,
    draft: null,
    lastHash: '',
    datasetQuery: '',
    imageFilters: { query: '', stage: '', source: '' },
    imageLimit: 20
  };
}
/** Selection is scoped to a dataset, not to coincidentally equal episode IDs. */
export function clearDatasetScope(ui) {
  ui.selected.clear();
  ui.filters = blankFilters();
  ui.page = 1;
  ui.episodeId = '';
  ui.reportId = '';
  ui.issueRule = '';
  ui.issueSeverity = '';
  ui.issueHandling = '';
  ui.time = 0;
  ui.pendingImport = null;
  ui.attachmentResult = null;
}
