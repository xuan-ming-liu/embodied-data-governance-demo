import { createDraftProtection } from "./drafts.js";
import { mountPlayer } from "../src/ui/player.js";
const view = document.querySelector("#content"),
  title = document.querySelector("h1"),
  notice = document.querySelector("#notice");
const esc = (x) =>
  String(x ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const enc = encodeURIComponent;
let data = null,
  page = 1,
  query = "",
  selected = new Set(),
  mode = "datasets";
const labels = {
  pass: "规则通过",
  fail: "发现问题",
  stale: "待复查",
  unchecked: "待检查",
  unverified: "未完全核验",
  queued: "待执行",
  running: "执行中",
  completed: "已完成",
  failed: "失败",
};
// Display the server report; the browser does not run a second set of quality rules.
const status = (e) => e.quality;
let disposePlayer = () => {};
let busy = false;
const drafts = createDraftProtection(view, () => busy);
async function navigate(fn) {
  if (await drafts.allowLeave()) await fn();
}

function enter(nextMode) {
  disposePlayer();
  disposePlayer = () => {};
  mode = nextMode;
  drafts.reset();
}
async function api(path, body, key) {
  const response = await fetch("/api" + path, {
    method: body ? "POST" : "GET",
    headers: body
      ? {
          "Content-Type": "application/json",
          "X-EDG-Client": "workbench",
          ...(key ? { "Idempotency-Key": key } : {}),
        }
      : {},
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    const error = await response.json();
    throw Error(error.error);
  }
  return response.json();
}
async function action(fn) {
  if (busy) return;
  busy = true;
  notice.textContent = "";
  try {
    await fn();
  } catch (e) {
    notice.textContent = e.message;
  } finally {
    busy = false;
  }
}
function on(id, fn) {
  document
    .getElementById(id)
    ?.addEventListener("click", () => action(() => navigate(fn)));
}
async function datasets() {
  enter("datasets");
  data = null;
  selected.clear();
  title.textContent = "数据资产";
  const [sets, roots] = await Promise.all([api("/datasets"), api("/roots")]);
  view.innerHTML = `<h2>登记受控目录</h2><p>选择管理员配置的数据源与相对目录。原始文件只读；不会复制视频。</p><form id="register"><label>数据源<select name="rootId">${roots.map((r) => `<option>${esc(r)}</option>`).join("")}</select></label><label>相对目录（根目录留空）<input name="directory" placeholder="例如 batch-01"></label><button class="primary">登记并检查</button></form><h2>已登记 ${sets.length} 个数据集</h2>${sets.map((d) => `<div class="card"><b>${esc(d.name)}</b><p>${d.count} 条 · 版本 ${d.version} · 数据源 ${esc(d.source.rootId)}</p><button data-open="${esc(d.id)}">打开目录</button></div>`).join("")}`;
  drafts.track();
  document.querySelector("#register").onsubmit = (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    action(async () => {
      await api("/datasets", Object.fromEntries(f));
      await datasets();
    });
  };
  view.querySelectorAll("[data-open]").forEach(
    (b) =>
      (b.onclick = () =>
        action(() =>
          navigate(async () => {
            data = await api("/datasets/" + enc(b.dataset.open));
            selected.clear();
            page = 1;
            query = "";
            await catalog();
          }),
        )),
  );
}
async function catalog() {
  enter("catalog");
  title.textContent = data.name;
  data = await api("/datasets/" + enc(data.id));
  const result = await api(
    `/datasets/${enc(data.id)}/catalog?query=${enc(query)}&page=${page}&size=20`,
  );
  view.innerHTML = `<div class="row"><input id="query" aria-label="搜索轨迹" placeholder="任务、机器人、场景或标签" value="${esc(query)}"><button id="search">查询</button><button id="check">重新检查目录</button><button class="primary" id="create">整理选中 ${selected.size} 条</button></div><p>${result.summary.total} 条 · ${result.summary.duration.toFixed(1)} 秒 · 通过 ${result.summary.pass} · 问题 ${result.summary.fail}</p><table><thead><tr><th>选择</th><th>轨迹</th><th>机器人 / 场景</th><th>状态</th></tr></thead><tbody>${result.rows.map((e) => `<tr><td><input type="checkbox" aria-label="选择 ${esc(e.id)}" data-select="${esc(e.id)}" ${selected.has(e.id) ? "checked" : ""}></td><td><button data-episode="${esc(e.id)}">${esc(e.id)}</button><br>${esc(e.description)}</td><td>${esc(e.robot)} / ${esc(e.scene)}</td><td class="${status(e)}">${labels[status(e)]}${e.excludedReason ? `<p class="fail">人工排除：${esc(e.excludedReason)}</p>` : ""}</td></tr>`).join("")}</tbody></table><div class="row"><button id="prev" ${page === 1 ? "disabled" : ""}>上一页</button><span>第 ${page} 页</span><button id="next" ${page * 20 >= result.summary.total ? "disabled" : ""}>下一页</button></div>`;
  on("search", async () => {
    query = document.querySelector("#query").value;
    page = 1;
    await catalog();
  });
  on("prev", async () => {
    page--;
    await catalog();
  });
  on("next", async () => {
    page++;
    await catalog();
  });
  on("check", async () => {
    await api(`/datasets/${enc(data.id)}/check`, { version: data.version });
    await catalog();
  });
  on("create", taskForm);
  view.querySelectorAll("[data-select]").forEach(
    (b) =>
      (b.onchange = () => {
        b.checked
          ? selected.add(b.dataset.select)
          : selected.delete(b.dataset.select);
        document.querySelector("#create").textContent =
          `整理选中 ${selected.size} 条`;
      }),
  );
  view
    .querySelectorAll("[data-episode]")
    .forEach(
      (b) =>
        (b.onclick = () =>
          action(() => navigate(() => episode(b.dataset.episode)))),
    );
}
async function episode(id) {
  enter("episode");
  const e = data.episodes.find((e) => e.id === id);
  title.textContent = id;
  view.innerHTML = `<button id="back">返回目录</button><h2>多模态预览</h2><label>相机视角<select id="camera-view"><option value="both">双视角</option><option value="front">正面相机</option><option value="wrist">腕部相机</option></select></label><div id="cameras"></div><div class="row"><button id="play-toggle">播放</button><span id="time-display"></span><label>定位秒数<input id="time-input" type="number" min="0" max="${e.duration}" step="0.1"></label><button id="seek-button">定位</button></div><input id="timeline" type="range" min="0" max="${e.duration}" step="0.01" aria-label="轨迹时间轴"><p id="media-status">只读媒体；以主视角校时，不承诺逐帧同步。</p><h2>${esc(e.signal?.title || "关节状态")}</h2><div id="joint-chart"></div><p id="joint-value"></p><h2>说明与标签 · m${e.revision}</h2><form id="edit"><label>任务说明<textarea name="description" required>${esc(e.description)}</textarea></label><label>标签（逗号分隔）<input name="tags" value="${esc(e.tags.join(","))}"></label><label>修改依据<input name="reason" required maxlength="500"></label><button class="primary">保存修改</button></form><h2>使用决定 · ${e.excludedReason ? "已人工排除" : "未人工排除"}</h2><p>${esc(e.excludedReason || "仍需满足规则检查才可进入整理产出。")}</p><p>决定影响此后创建的整理任务；已提交任务保持原快照。撤销排除不会修复质量问题。</p><form id="decision"><label>操作依据<input name="reason" required maxlength="500"></label><button>${e.excludedReason ? "撤销人工排除" : "排除此轨迹"}</button></form><details><summary>使用决定记录</summary><pre>${esc(JSON.stringify(e.decisionAudit || [], null, 2))}</pre></details><h2>检查证据 · ${labels[status(e)]}</h2><small>Q03 检查清单时间戳，Q04 检查声明帧数；不是训练适用性判断。</small><table><tr><th>规则</th><th>位置</th><th>说明</th></tr>${(
    e.report?.items || []
  )
    .filter((i) => i.status !== "pass")
    .map(
      (i) =>
        `<tr><td>${i.rule}</td><td>${esc(i.position)}</td><td>${esc(i.message)} ${Number.isFinite(i.time) ? `<button data-time="${i.time}">定位 ${i.time.toFixed(2)} s</button>` : ""}</td></tr>`,
    )
    .join(
      "",
    )}</table><details><summary>元数据修改记录</summary><pre>${esc(JSON.stringify(e.audit, null, 2))}</pre></details>`;
  drafts.track();
  document.querySelector("#decision").onsubmit = (event) => {
    event.preventDefault();
    const form = event.target;
    action(async () => {
      if (!(await drafts.preserveOthers(form))) return;
      data = await api(
        `/datasets/${enc(data.id)}/episodes/${enc(id)}/decision`,
        {
          version: data.version,
          excluded: !e.excludedReason,
          reason: new FormData(form).get("reason"),
        },
      );
      await episode(id);
    });
  };
  disposePlayer = mountPlayer(
    view,
    e,
    new Map(),
    0,
    () => {},
    (key) => `/api/media/${enc(data.id)}/${enc(id)}/${key}`,
  );
  view.querySelectorAll("[data-time]").forEach(
    (button) =>
      (button.onclick = () => {
        document.querySelector("#time-input").value = button.dataset.time;
        document.querySelector("#seek-button").click();
      }),
  );
  on("back", catalog);
  document.querySelector("#edit").onsubmit = (ev) => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target));
    action(async () => {
      if (!(await drafts.preserveOthers(ev.target))) return;
      data = await api(`/datasets/${enc(data.id)}/episodes/${enc(id)}`, {
        ...f,
        tags: f.tags.split(","),
        version: data.version,
      });
      await episode(id);
    });
  };
}
async function taskForm() {
  if (!selected.size) throw Error("请先选择轨迹");
  const plan = await api(`/datasets/${enc(data.id)}/plan`, {
    ids: [...selected],
    version: data.version,
  });
  enter("create");
  title.textContent = "创建整理任务";
  const key = crypto.randomUUID();
  view.innerHTML = `<button id="back">返回目录</button><p>输入 ${selected.size} 条。服务端冻结元数据与内容哈希，异常记录按规则排除。原始视频不转码。</p><p>预计保留 ${plan.keptIds.length} 条 / 排除 ${plan.excluded.length} 条</p><details><summary>排除依据</summary><pre>${esc(JSON.stringify(plan.excluded, null, 2))}</pre></details><form id="task"><label>名称<input name="name" required maxlength="100"></label><label>产出标识<input name="slug" required pattern="[a-z0-9][a-z0-9-]{0,60}" value="curated"></label><label>处理预设<select name="preset"><option value="standardize">规范字段并生成清单</option><option value="manifest">筛选并生成清单</option></select></label><button class="primary" ${plan.keptIds.length ? "" : "disabled"}>提交后台任务</button></form>`;
  on("back", catalog);
  drafts.track();
  document.querySelector("#task").onsubmit = (ev) => {
    ev.preventDefault();
    const b = ev.target.querySelector("button");
    b.disabled = true;
    action(async () => {
      try {
        const task = await api(
          "/tasks",
          {
            ...Object.fromEntries(new FormData(ev.target)),
            datasetId: data.id,
            version: data.version,
            ids: [...selected],
          },
          key,
        );
        await taskDetail(task.id);
      } finally {
        b.disabled = false;
      }
    });
  };
}
async function tasks() {
  enter("tasks");
  title.textContent = "处理任务";
  const rows = await api("/tasks");
  view.innerHTML = `<p>任务由服务端 worker 执行，关闭页面不影响执行。中断后标记失败，可保留原输入重试。</p><button id="refresh">刷新</button><table><tr><th>任务</th><th>状态</th><th>执行次数</th></tr>${rows.map((t) => `<tr><td><button data-task="${t.id}">${esc(t.name)}</button></td><td>${labels[t.status]}</td><td>${t.attempts}</td></tr>`).join("")}</table>`;
  on("refresh", tasks);
  view
    .querySelectorAll("[data-task]")
    .forEach(
      (b) => (b.onclick = () => action(() => taskDetail(b.dataset.task))),
    );
}
async function taskDetail(id) {
  enter("task");
  title.textContent = "任务详情";
  const t = await api("/tasks/" + id);
  view.innerHTML = `<button id="refresh">刷新状态</button><h2>${esc(t.name)} <span class="tag">${labels[t.status]}</span></h2><p>冻结输入 ${t.input.length} 条 · 第 ${t.attempts} 次执行</p><p>${esc(t.error)}</p>${t.status === "failed" ? '<button id="retry">按原输入重试</button>' : ""}${t.output ? `<p>保留 ${t.output.episodes.length} 条 / 排除 ${t.output.excluded.length} 条 · ${t.output.duration} 秒</p><a class="button" href="/api/tasks/${id}/output">下载 JSONL</a><h2>来源及排除原因</h2><pre>${esc(JSON.stringify({ sources: t.output.episodes.map((e) => ({ id: e.episode_id, ...e.source })), excluded: t.output.excluded }, null, 2))}</pre>` : ""}<h2>执行日志</h2><pre>${esc(t.logs.map((l) => `${l.at} ${l.message}`).join("\n"))}</pre>`;
  on("refresh", () => taskDetail(id));
  on("retry", async () => {
    await api("/tasks/" + id + "/retry", {});
    await taskDetail(id);
  });
}
on("datasets", datasets);
on("tasks", tasks);
action(datasets);
