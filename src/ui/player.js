import { DEFAULT_SIGNAL } from "../domain/manifest-fields.js";
import { esc } from "./components.js";

export function chartMarkup(episode, time) {
  const signal = episode.signal || DEFAULT_SIGNAL;
  if (!episode.joints.length)
    return '<div class="empty"><p>未提供采样点，不生成虚构曲线。</p></div>';
  const values = episode.joints.flatMap((p) => [p.j1, p.j2]);
  const low = Math.min(...values),
    high = Math.max(...values),
    pad = Math.max((high - low) * 0.15, episode.signal ? 0.001 : 1);
  const min = low - pad,
    max = high + pad;
  const x = (t) => 52 + (t / episode.duration) * 594,
    y = (v) => 154 - ((v - min) / (max - min)) * 125;
  return `<svg viewBox="0 0 670 190" role="img" aria-label="${esc(signal.channels.join(" 与 "))} 的采样变化，竖线表示当前时间位置"><text x="10" y="17" class="axis">${esc(signal.unit)}</text>${[min, (min + max) / 2, max].map((v) => `<path d="M52 ${y(v)}H646" class="gridline"/><text x="42" y="${y(v) + 4}" text-anchor="end" class="axis">${v.toFixed(episode.signal ? 3 : 0)}</text>`).join("")}${["j1", "j2"].map((key, i) => `<path d="${episode.joints.map((p, index) => `${index ? "L" : "M"}${x(p.t).toFixed(2)} ${y(p[key]).toFixed(2)}`).join(" ")}" fill="none" stroke="${i ? "#159b91" : "#4678ec"}" stroke-width="2.4"/>`).join("")}<path id="chart-cursor" d="M${x(time)} 22V154" stroke="#8794a9" stroke-dasharray="4 4"/>${[0, episode.duration / 2, episode.duration].map((v) => `<text x="${x(v)}" y="177" text-anchor="${v === episode.duration ? "end" : "middle"}" class="axis">${v.toFixed(1)} s</text>`).join("")}</svg>`;
}

/** Owns media resources and playback updates; disposal is mandatory before changing pages. */
export function mountPlayer(
  root,
  episode,
  inventory,
  initialTime,
  onTime,
  resolveMedia = null,
) {
  const signal = episode.signal || DEFAULT_SIGNAL;
  let time = Math.min(episode.duration, initialTime),
    playing = false,
    disposed = false,
    frame = 0,
    view = "both";
  const urls = [],
    videos = [];
  const cameras = root.querySelector("#cameras"),
    chart = root.querySelector("#joint-chart");
  const slider = root.querySelector("#timeline"),
    playButton = root.querySelector("#play-toggle");
  const status = root.querySelector("#media-status");
  chart.innerHTML = chartMarkup(episode, time);
  function stop() {
    playing = false;
    cancelAnimationFrame(frame);
    videos.forEach((v) => v.pause());
    playButton.textContent = "播放";
  }
  function drawCameras() {
    videos.forEach((v) => {
      v.pause();
      v.removeAttribute("src");
      v.load();
    });
    videos.length = 0;
    urls.splice(0).forEach(URL.revokeObjectURL);
    cameras.classList.toggle("single", view !== "both");
    cameras.innerHTML = (view === "both" ? ["front", "wrist"] : [view])
      .map((key) => {
        const file = episode.files[key],
          actual = inventory.get(file?.path),
          remote = resolveMedia?.(key, file);
        let inner;
        if (file?.exists === false || !file?.path)
          inner =
            '<div class="camera-empty"><strong>文件缺失</strong><span>影响整段轨迹</span></div>';
        else if (episode.sourceKind === "sample")
          inner =
            '<div class="camera-empty"><strong>未提供相机视频</strong><span>内置示例仅包含元数据与模拟采样</span></div>';
        else if (remote) {
          inner = `<video data-angle="${key}" src="${esc(remote)}" preload="metadata" muted playsinline></video>`;
        } else if (actual) {
          const url = URL.createObjectURL(actual);
          urls.push(url);
          inner = `<video data-angle="${key}" src="${url}" preload="metadata" muted playsinline></video>`;
        } else
          inner =
            '<div class="camera-empty"><strong>尚未关联视频</strong><span>选择本地目录后可预览</span></div>';
        return `<div class="camera"><div class="camera-heading"><span>${key === "front" ? "正面相机" : "腕部相机"}</span><span>${key.toUpperCase()}</span></div>${inner}<div class="camera-file">${esc(file?.path || "未填写路径")}</div></div>`;
      })
      .join("");
    cameras.querySelectorAll("video").forEach((v) => {
      videos.push(v);
      v.addEventListener("loadedmetadata", () => {
        v.currentTime = Math.min(
          time,
          Number.isFinite(v.duration) ? v.duration : time,
        );
      });
      v.addEventListener("error", () => {
        status.textContent =
          "视频无法解码或读取，请确认格式与文件内容。质量检查不检查编码兼容性。";
        stop();
      });
    });
    playButton.disabled = !videos.length;
    playButton.title = videos.length
      ? "播放已关联的视频"
      : "未关联视频，无法播放";
  }
  function update() {
    slider.value = String(time);
    root.querySelector("#time-display").textContent =
      `${time.toFixed(1)} / ${episode.duration.toFixed(1)} s`;
    if (document.activeElement !== root.querySelector("#time-input"))
      root.querySelector("#time-input").value = time.toFixed(1);
    chart
      .querySelector("#chart-cursor")
      ?.setAttribute("d", `M${52 + (time / episode.duration) * 594} 22V154`);
    const point = episode.joints.reduce(
      (best, p) =>
        !best || Math.abs(p.t - time) < Math.abs(best.t - time) ? p : best,
      null,
    );
    root.querySelector("#joint-value").textContent = point
      ? `最近采样 t=${point.t.toFixed(2)} s · ${signal.channels[0]} ${point.j1.toFixed(episode.signal ? 5 : 2)} · ${signal.channels[1]} ${point.j2.toFixed(episode.signal ? 5 : 2)} · ${signal.unit}`
      : "只展示清单提供的采样；不推测字段含义或单位。";
    onTime(time);
  }
  function seek(value) {
    if (!Number.isFinite(value)) return;
    time = Math.max(0, Math.min(episode.duration, value));
    videos.forEach((v) => {
      if (v.readyState) v.currentTime = Math.min(time, v.duration || time);
    });
    update();
  }
  function tick() {
    if (!playing || !videos.length) return;
    if (videos.length) {
      time = Math.min(videos[0].currentTime, episode.duration);
      videos.slice(1).forEach((v) => {
        if (v.readyState && Math.abs(v.currentTime - time) > 0.15)
          v.currentTime = Math.min(time, v.duration);
      });
    }
    update();
    if (time >= episode.duration || videos[0]?.ended) stop();
    else frame = requestAnimationFrame(tick);
  }
  playButton.addEventListener("click", async () => {
    if (!videos.length) return;
    if (playing) {
      stop();
      return;
    }
    if (time >= episode.duration) seek(0);
    const results = await Promise.allSettled(videos.map((v) => v.play()));
    if (disposed) {
      stop();
      return;
    }
    if (results.some((r) => r.status === "rejected")) {
      status.textContent = "视频播放失败，请检查文件或浏览器支持。";
      stop();
      return;
    }
    playing = true;
    playButton.textContent = "暂停";
    frame = requestAnimationFrame(tick);
  });
  slider.addEventListener("input", (e) => seek(Number(e.target.value)));
  root
    .querySelector("#seek-button")
    .addEventListener("click", () =>
      seek(Number(root.querySelector("#time-input").value)),
    );
  root.querySelector("#camera-view").addEventListener("change", (e) => {
    stop();
    view = e.target.value;
    drawCameras();
    update();
  });
  drawCameras();
  update();
  return () => {
    disposed = true;
    stop();
    videos.forEach((v) => {
      v.removeAttribute("src");
      v.load();
    });
    urls.forEach(URL.revokeObjectURL);
  };
}
