import {
  LocalRepository,
  emptyState,
  STORAGE_KEY,
  restoreDatasetFromBackup,
} from "./services/storage.js";
import { readImport, download } from "./services/files.js";
import { sampleDataset } from "./data/sample.js";
import { filterEpisodes, editMetadata } from "./domain/episodes.js";
import { runChecks, checkEpisode, markIssuePending } from "./domain/quality.js";
import { toManifest, reattachDataset } from "./domain/import.js";
import {
  createTask,
  planOutput,
  buildOutput,
  transitionTask,
  outputJSONL,
} from "./domain/tasks.js";
import { catalogView } from "./ui/catalog.js";
import { episodeView } from "./ui/episode.js";
import { reportView } from "./ui/report.js";
import { tasksView } from "./ui/tasks.js";
import { dialogView } from "./ui/dialogs.js";
import { mountPlayer } from "./ui/player.js";
import { layoutView } from "./ui/layout.js";

const root = document.querySelector("#app");
const now = () => new Date().toISOString();
let repository,
  state,
  storageError = "",
  playerCleanup = null,
  inventory = new Map(),
  busyTask = null;
const blankFilters = () => ({
  query: "",
  robot: "",
  taskType: "",
  scene: "",
  from: "",
  to: "",
  quality: "",
  sort: "id",
  excluded: false,
});
const ui = {
  pageName: "catalog",
  episodeId: "",
  reportId: "",
  taskId: "",
  taskTab: "result",
  selected: new Set(),
  filters: blankFilters(),
  page: 1,
  pageSize: 8,
  modal: null,
  time: 12.4,
  issueRule: "",
  issueSeverity: "",
  issueHandling: "",
  issueLimit: 40,
  resultLimit: 40,
  toast: "",
  error: false,
  pendingImport: null,
  importMode: "replace",
};

try {
  repository = new LocalRepository(window.localStorage);
  state = repository.open(now());
} catch (error) {
  state = emptyState();
  storageError = `存储不可用或存档异常：${error.message}。未覆盖旧存档，当前仅供查看。`;
}

function commit(next) {
  if (storageError)
    throw new Error(
      "当前工作区只读。请先下载存档备份，然后恢复示例或允许浏览器存储。",
    );
  state = repository.save(next, state.revision, now());
}
function notify(message, error = false) {
  ui.toast = message;
  ui.error = error;
}
function updateEpisode(id, updater) {
  commit({
    ...state,
    dataset: {
      ...state.dataset,
      episodes: state.dataset.episodes.map((e) =>
        e.id === id ? updater(e) : e,
      ),
    },
  });
}
function getTask(id) {
  const task = state.tasks.find((t) => t.id === id);
  if (!task) throw new Error("任务不存在。");
  return task;
}
function updateTask(id, updater) {
  commit({
    ...state,
    tasks: state.tasks.map((t) => (t.id === id ? updater(t) : t)),
  });
}
function openModal(kind, id = "") {
  ui.modal = { kind, id };
  render();
}
function closeModal() {
  ui.modal = null;
  ui.pendingImport = null;
  render();
}
function currentRows() {
  return filterEpisodes(state.dataset.episodes, ui.filters);
}
function reportIds() {
  return state.dataset.episodes
    .filter((e) => !ui.reportId || e.id === ui.reportId)
    .map((e) => e.id);
}
function check(ids) {
  if (!ids.length) throw new Error("请选择要检查的轨迹。");
  commit({
    ...state,
    dataset: {
      ...state.dataset,
      episodes: runChecks(state.dataset.episodes, ids, now()),
    },
  });
  notify(`已按当前证据检查 ${ids.length} 条轨迹。未变更的数据将得到相同结论。`);
  render();
}

function navigate(page, id = "") {
  ui.modal = null;
  ui.toast = "";
  ui.time = page === "episode" ? ui.time : 12.4;
  const hash = `#/${page}${id ? "/" + encodeURIComponent(id) : ""}`;
  if (location.hash === hash) applyRoute();
  else location.hash = hash;
}
function applyRoute() {
  const parts = location.hash.slice(2).split("/");
  ui.pageName = ["catalog", "episode", "report", "tasks"].includes(parts[0])
    ? parts[0]
    : "catalog";
  let id = "";
  try {
    id = decodeURIComponent(parts[1] || "");
  } catch {
    /* Invalid deep link falls back to list. */
  }
  ui.episodeId = ui.pageName === "episode" ? id : ui.episodeId;
  ui.reportId = ui.pageName === "report" ? id : "";
  ui.taskId = ui.pageName === "tasks" ? id : "";
  ui.modal = null;
  ui.pendingImport = null;
  window.scrollTo(0, 0);
  render();
}

function render() {
  playerCleanup?.();
  playerCleanup = null;
  const view =
    ui.pageName === "episode"
      ? episodeView
      : ui.pageName === "report"
        ? reportView
        : ui.pageName === "tasks"
          ? tasksView
          : catalogView;
  root.innerHTML = layoutView(
    state,
    ui,
    storageError,
    view(state, ui),
    dialogView(state, ui),
  );
  if (ui.pageName === "episode") {
    const e = state.dataset.episodes.find((e) => e.id === ui.episodeId);
    if (e)
      playerCleanup = mountPlayer(root, e, inventory, ui.time, (time) => {
        ui.time = time;
      });
  }
  if (ui.modal) {
    const dialog = root.querySelector("#dialog");
    dialog.showModal();
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      closeModal();
    });
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) closeModal();
    });
  }
}

async function runTask(id) {
  if (busyTask) throw new Error("已有任务在本标签页执行，请等待完成。");
  busyTask = id;
  try {
    updateTask(id, (t) =>
      transitionTask(t, "running", now(), "开始本地处理。"),
    );
    render();
    const steps = [
      () => {
        const t = getTask(id);
        if (!t.input.length) throw new Error("输入快照为空。");
        return `输入校验完成：${t.input.length} 条。`;
      },
      () => {
        const plan = planOutput(getTask(id).input);
        return `筛选完成：保留 ${plan.kept.length} 条，排除 ${plan.excluded.length} 条。`;
      },
      () => {
        const out = buildOutput(getTask(id));
        return `完成 ${out.episodes.length} 条记录的字段映射（manifest-v1）。`;
      },
      () => {
        const output = buildOutput(getTask(id));
        updateTask(id, (t) => ({ ...t, output }));
        return "已生成 JSONL 内容、排除清单与来源记录，可下载。";
      },
    ];
    for (let i = 0; i < steps.length; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      const message = steps[i]();
      updateTask(id, (t) => ({
        ...t,
        step: i + 1,
        logs: [...t.logs, { at: now(), message }],
      }));
      render();
    }
    updateTask(id, (t) => transitionTask(t, "completed", now(), "任务完成。"));
    notify("处理完成。产出已保存到本机，可下载。");
  } catch (error) {
    try {
      updateTask(id, (t) => ({
        ...transitionTask(t, "failed", now(), error.message),
        error: error.message,
        output: null,
      }));
    } catch {
      storageError =
        "无法保存任务状态。请下载备份，检查浏览器空间，刷新后恢复。";
    }
    notify(error.message, true);
  } finally {
    busyTask = null;
    render();
  }
}

const actions = {
  catalog: () => navigate("catalog"),
  tasks: () => navigate("tasks"),
  episode: (id) => {
    ui.time = 12.4;
    navigate("episode", id);
  },
  "episode-report": (id) => navigate("report", id),
  "all-reports": () => navigate("report"),
  task: (id) => {
    ui.taskTab = "result";
    ui.resultLimit = 40;
    navigate("tasks", id);
  },
  "task-tab": (id) => {
    ui.taskTab = id;
    render();
  },
  "focus-rule": (id) => {
    ui.issueRule = ui.issueRule === id ? "" : id;
    ui.issueSeverity = "";
    ui.issueLimit = 40;
    render();
  },
  "filter-status": (id) => {
    ui.filters.quality = id;
    ui.page = 1;
    render();
  },
  "clear-filters": () => {
    ui.filters = blankFilters();
    ui.page = 1;
    render();
  },
  prev: () => {
    ui.page = Math.max(1, ui.page - 1);
    render();
  },
  next: () => {
    ui.page++;
    render();
  },
  "select-episode": (id, target) => {
    target.checked ? ui.selected.add(id) : ui.selected.delete(id);
    render();
  },
  "select-page": (_, target) => {
    currentRows()
      .slice((ui.page - 1) * ui.pageSize, ui.page * ui.pageSize)
      .forEach((e) =>
        target.checked ? ui.selected.add(e.id) : ui.selected.delete(e.id),
      );
    render();
  },
  "select-filtered": () => {
    currentRows().forEach((e) => ui.selected.add(e.id));
    render();
  },
  "clear-selection": () => {
    ui.selected.clear();
    render();
  },
  "check-selected": () => check([...ui.selected]),
  "check-report": () => check(reportIds()),
  "more-issues": () => {
    ui.issueLimit += 40;
    render();
  },
  "more-results": () => {
    ui.resultLimit += 40;
    render();
  },
  "create-from-report": () => {
    ui.selected = new Set(reportIds());
    openModal("create-task");
  },
  "create-task": () => {
    if (!ui.selected.size) throw new Error("先在数据目录选择轨迹。");
    openModal("create-task");
  },
  "close-modal": closeModal,
  dismiss: () => {
    ui.toast = "";
    render();
  },
  "adopt-description": () => {
    root.querySelector('[name="description"]').value =
      "抓取工作台上的红色方块，放入右侧料盒。";
    root.querySelector('[name="reason"]').value =
      `已核对 ${ui.modal.id} 对应的示例采集计划`;
  },
  unexclude: (id) => {
    updateEpisode(id, (e) => ({ ...e, excludedReason: "" }));
    notify("已撤销本次排除。质量结果保持不变。");
    render();
  },
  "mark-pending": (id) => {
    const record = state.dataset.episodes.find((e) =>
      e.report?.items.some((i) => i.id === id),
    );
    if (!record) throw new Error("问题记录不存在。");
    updateEpisode(record.id, (e) => markIssuePending(e, id, now()));
    notify("已标记待处理，质量检查结论保持不变。");
    render();
  },
  "locate-issue": (id) => {
    const record = state.dataset.episodes.find((e) =>
      e.report?.items.some((i) => i.id === id),
    );
    ui.time = record.report.items.find((i) => i.id === id).time ?? 0;
    navigate("episode", record.id);
  },
  "pick-backup": () => {
    ui.importMode = "restore";
    document.querySelector("#manifest-picker").click();
  },
  "pick-manifest": () => {
    ui.importMode = "replace";
    document.querySelector("#manifest-picker").click();
  },
  "pick-directory": () => {
    ui.importMode = "replace";
    document.querySelector("#directory-picker").click();
  },
  reattach: () => {
    ui.importMode = "attach";
    document.querySelector("#directory-picker").click();
  },
  "confirm-import": () => {
    const pending = ui.pendingImport;
    if (!pending) throw new Error("没有待导入数据。");
    const dataset = {
      ...pending.dataset,
      episodes: pending.dataset.episodes.map((e) => ({
        ...e,
        report: checkEpisode(e, now()),
      })),
    };
    commit({ ...state, dataset });
    inventory = pending.inventory;
    ui.selected.clear();
    ui.filters = blankFilters();
    ui.page = 1;
    ui.pendingImport = null;
    navigate("catalog");
    notify(`已导入 ${dataset.episodes.length} 条轨迹并完成规则检查。`);
    render();
  },
  "download-template": () => {
    const d = sampleDataset();
    download(
      "manifest.json",
      JSON.stringify(
        toManifest({
          ...d,
          id: "my-dataset",
          name: "我的抓取数据",
          episodes: [d.episodes[0]],
        }),
        null,
        2,
      ),
    );
  },
  "export-dataset": () =>
    download(
      "manifest.json",
      JSON.stringify(toManifest(state.dataset), null, 2),
    ),
  "export-filtered": () =>
    download(
      "manifest.json",
      JSON.stringify(
        toManifest({ ...state.dataset, episodes: currentRows() }),
        null,
        2,
      ),
    ),
  backup: () =>
    download(
      "workspace-backup.json",
      repository?.raw() || JSON.stringify(state, null, 2),
    ),
  "confirm-reset": () => {
    if (busyTask) throw new Error("任务正在执行，请等待完成。");
    repository ||= new LocalRepository(window.localStorage);
    repository.reset();
    storageError = "";
    state = emptyState();
    commit(state);
    inventory = new Map();
    ui.selected.clear();
    ui.filters = blankFilters();
    ui.page = 1;
    navigate("catalog");
  },
  "confirm-clear-tasks": () => {
    commit({
      ...state,
      tasks: state.tasks.filter((t) => t.status !== "completed"),
    });
    closeModal();
  },
  "run-task": runTask,
  "retry-task": (id) => {
    if (busyTask) throw new Error("已有任务执行中，请等待完成。");
    updateTask(id, (t) =>
      transitionTask(t, "queued", now(), "按相同输入快照重试。"),
    );
    return runTask(id);
  },
  "download-output": (id) =>
    download(
      "episodes.jsonl",
      outputJSONL(getTask(id)),
      "application/x-ndjson",
    ),
  "download-exclusions": (id) => {
    const t = getTask(id);
    outputJSONL(t);
    download(
      "exclusions.json",
      JSON.stringify(
        {
          task_id: t.id,
          version: t.output.version,
          exclusions: t.output.excluded,
        },
        null,
        2,
      ),
    );
  },
  "download-provenance": (id) => {
    const t = getTask(id);
    outputJSONL(t);
    download(
      "provenance.json",
      JSON.stringify(
        {
          task_id: t.id,
          version: t.output.version,
          dataset: t.dataset,
          config: t.config,
          created_at: t.createdAt,
          mapping: t.output.mapping,
          input: t.input.map((e) => ({
            id: e.id,
            revision: e.revision,
            files: e.files,
            sourceKind: e.sourceKind,
          })),
        },
        null,
        2,
      ),
    );
  },
};
for (const kind of [
  "import",
  "import-help",
  "rules",
  "edit",
  "evidence",
  "exclude",
  "files",
  "audit",
  "snapshot",
  "reset",
  "clear-tasks",
  "restore",
])
  actions[kind] = (id) => openModal(kind, id);

function showError(error) {
  const field = root.querySelector("#dialog-error");
  if (field) field.textContent = error.message;
  else {
    notify(error.message, true);
    render();
  }
}
root.addEventListener("click", async (event) => {
  const target = event.target.closest("[data-action]");
  if (!target || target.disabled) return;
  const action = actions[target.dataset.action];
  if (action)
    try {
      await action(target.dataset.id, target);
    } catch (error) {
      showError(error);
    }
});
root.addEventListener("change", (event) => {
  const el = event.target;
  if (el.id === "sort") {
    ui.filters.sort = el.value;
    ui.page = 1;
    render();
  }
  if (el.id === "page-size") {
    ui.pageSize = Number(el.value);
    ui.page = 1;
    render();
  }
  if (el.id === "issue-rule") {
    ui.issueRule = el.value;
    ui.issueLimit = 40;
    render();
  }
  if (el.id === "issue-handling") {
    ui.issueHandling = el.value;
    ui.issueLimit = 40;
    render();
  }
  if (el.id === "issue-severity") {
    ui.issueSeverity = el.value;
    ui.issueLimit = 40;
    render();
  }
});
root.addEventListener("submit", (event) => {
  event.preventDefault();
  const data = new FormData(event.target);
  try {
    if (event.target.id === "filters") {
      if (
        data.get("from") &&
        data.get("to") &&
        data.get("from") > data.get("to")
      )
        throw new Error("起始日期不能晚于结束日期。");
      ui.filters = {
        ...ui.filters,
        ...Object.fromEntries(data),
        excluded: data.has("excluded"),
      };
      ui.page = 1;
      render();
    } else if (event.target.id === "metadata-form") {
      updateEpisode(ui.modal.id, (e) =>
        editMetadata(
          e,
          {
            description: data.get("description"),
            tags: data.get("tags").split(/[,，]/),
            reason: data.get("reason"),
          },
          now(),
        ),
      );
      ui.modal = null;
      notify("元数据已保存。请重新检查以更新质量结果。");
      render();
    } else if (event.target.id === "exclude-form") {
      const reason = data.get("reason").trim();
      if (!reason) throw new Error("请填写排除原因。");
      updateEpisode(ui.modal.id, (e) => ({ ...e, excludedReason: reason }));
      ui.modal = null;
      notify("已排除本次使用，原始记录保留。");
      render();
    } else if (event.target.id === "task-form") {
      if (!data.has("confirmed")) throw new Error("请确认输入与排除决定。");
      if (state.tasks.length >= 30)
        throw new Error(
          "当前最多保留 30 个任务，请先导出产出并清理已完成历史。",
        );
      const task = createTask({
        id: "T-" + crypto.randomUUID().slice(0, 8),
        name: data.get("name"),
        slug: data.get("slug"),
        preset: data.get("preset"),
        dataset: state.dataset,
        ids: [...ui.selected],
        createdAt: now(),
      });
      commit({ ...state, tasks: [...state.tasks, task] });
      ui.taskTab = "result";
      navigate("tasks", task.id);
    }
  } catch (error) {
    showError(error);
  }
});

async function importFiles(event, isDirectory) {
  if (!event.target.files.length) return;
  try {
    if (ui.importMode === "restore") {
      const file = event.target.files[0];
      if (file.size > 4 * 1024 * 1024)
        throw new Error("备份超过 4 MB，无法在当前浏览器预算下恢复。");
      const dataset = restoreDatasetFromBackup(JSON.parse(await file.text()));
      commit({ ...state, dataset });
      inventory = new Map();
      ui.selected.clear();
      ui.filters = blankFilters();
      ui.page = 1;
      navigate("catalog");
      notify("元数据已恢复。需要重新关联目录并检查文件。");
      render();
      return;
    }
    const pending = await readImport(event.target.files, isDirectory);
    if (ui.importMode === "attach") {
      commit({
        ...state,
        dataset: reattachDataset(state.dataset, pending.dataset),
      });
      inventory = pending.inventory;
      ui.modal = null;
      notify(
        "已重新关联目录。文件证据变化的轨迹已标记待复查，人工元数据保留。",
      );
      render();
    } else {
      ui.pendingImport = pending;
      openModal("confirm-import");
    }
  } catch (error) {
    showError(error);
  } finally {
    event.target.value = "";
  }
}
document
  .querySelector("#manifest-picker")
  .addEventListener("change", (e) => importFiles(e, false));
document
  .querySelector("#directory-picker")
  .addEventListener("change", (e) => importFiles(e, true));
window.addEventListener("hashchange", applyRoute);
window.addEventListener("storage", (event) => {
  if (event.key === STORAGE_KEY) {
    storageError = "另一个标签页已更新工作区，请刷新以载入最新数据。";
    render();
  }
});
window.addEventListener("beforeunload", () => playerCleanup?.());
applyRoute();
