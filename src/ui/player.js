import { esc } from "./components.js";

function sampleFrame(time, duration, angle) {
  const x = 140 + 38 * Math.sin((time / duration) * Math.PI);
  const y = 85 - 24 * Math.sin((time / duration) * Math.PI);
  return `<svg viewBox="0 0 360 220" role="img" aria-label="机械臂抓取示意画面"><rect width="360" height="220" fill="#182c40"/><path d="M0 135L360 120V220H0Z" fill="#9bafb7"/><path d="M0 166L360 151M0 197L360 181M60 133L35 220M145 130L150 220M260 124L290 220" fill="none" stroke="#7d969e"/><rect x="269" y="139" width="62" height="31" rx="3" fill="#456b82"/><path d="M269 139L281 129H343L331 139Z" fill="#adc7d1"/>
  ${angle === "front" ? `<ellipse cx="85" cy="174" rx="40" ry="10" fill="#4a6774" opacity=".5"/><rect x="62" y="151" width="45" height="20" rx="3" fill="#577b92"/><path d="M85 154V112L125 57L${x} ${y}" fill="none" stroke="#b9d3df" stroke-width="23" stroke-linejoin="round"/><circle cx="85" cy="112" r="12" fill="#4a9bbc"/><circle cx="125" cy="57" r="12" fill="#4a9bbc"/><circle cx="${x}" cy="${y}" r="10" fill="#4a9bbc"/><path d="M${x} ${y + 10}v20m-9-3v14m18-14v14" stroke="#233f55" stroke-width="5"/><rect x="${x - 10}" y="${y + 40}" width="23" height="22" rx="2" fill="#ef7a57"/>` : `<path d="M95 0L126 65L147 92M260 0L231 65L209 92" fill="none" stroke="#bed7e1" stroke-width="27"/><path d="M147 88v43h13m49-43v43h-13" fill="none" stroke="#34536a" stroke-width="8"/><rect x="${162 + (time / duration) * 15}" y="139" width="36" height="32" rx="3" fill="#ef7a57"/><path d="M145 116h66m-33-33v66" stroke="#bcf1ed" stroke-dasharray="4 4"/>`}
  <text x="14" y="204" fill="#1e394a" font-size="12">${time.toFixed(1)} s · 示例动画</text></svg>`;
}

function chartMarkup(episode, time) {
  if (!episode.joints.length)
    return '<div class="empty"><p>未提供关节采样点，不生成虚构曲线。</p></div>';
  const values = episode.joints.flatMap((p) => [p.j1, p.j2]);
  const low = Math.min(...values),
    high = Math.max(...values),
    pad = Math.max((high - low) * 0.15, 1);
  const min = low - pad,
    max = high + pad;
  const x = (t) => 52 + (t / episode.duration) * 594,
    y = (v) => 154 - ((v - min) / (max - min)) * 125;
  return `<svg viewBox="0 0 670 190" role="img" aria-label="J1 与 J2 的角度变化，竖线表示当前播放位置"><text x="10" y="17" class="axis">角度 °</text>${[min, (min + max) / 2, max].map((v) => `<path d="M52 ${y(v)}H646" class="gridline"/><text x="42" y="${y(v) + 4}" text-anchor="end" class="axis">${v.toFixed(0)}</text>`).join("")}${["j1", "j2"].map((key, i) => `<path d="${episode.joints.map((p, index) => `${index ? "L" : "M"}${x(p.t).toFixed(2)} ${y(p[key]).toFixed(2)}`).join(" ")}" fill="none" stroke="${i ? "#159b91" : "#4678ec"}" stroke-width="2.4"/>`).join("")}<path id="chart-cursor" d="M${x(time)} 22V154" stroke="#8794a9" stroke-dasharray="4 4"/>${[0, episode.duration / 2, episode.duration].map((v) => `<text x="${x(v)}" y="177" text-anchor="${v === episode.duration ? "end" : "middle"}" class="axis">${v.toFixed(1)} s</text>`).join("")}</svg>`;
}

/** Owns media resources and animation; disposal is mandatory before changing pages. */
export function mountPlayer(root, episode, inventory, initialTime, onTime) {
  let time = Math.min(episode.duration, initialTime),
    playing = false,
    frame = 0,
    previous = 0,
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
          actual = inventory.get(file?.path);
        let inner;
        if (file?.exists === false || !file?.path)
          inner =
            '<div class="camera-empty"><strong>文件缺失</strong><span>影响整段轨迹</span></div>';
        else if (episode.sourceKind === "sample")
          inner = `<div data-sample="${key}">${sampleFrame(time, episode.duration, key)}</div>`;
        else if (actual) {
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
    playButton.disabled = episode.sourceKind !== "sample" && !videos.length;
  }
  function update() {
    slider.value = String(time);
    root.querySelector("#time-display").textContent =
      `${time.toFixed(1)} / ${episode.duration.toFixed(1)} s`;
    if (document.activeElement !== root.querySelector("#time-input"))
      root.querySelector("#time-input").value = time.toFixed(1);
    cameras.querySelectorAll("[data-sample]").forEach((el) => {
      el.innerHTML = sampleFrame(time, episode.duration, el.dataset.sample);
    });
    chart
      .querySelector("#chart-cursor")
      ?.setAttribute("d", `M${52 + (time / episode.duration) * 594} 22V154`);
    const point = episode.joints.reduce(
      (best, p) =>
        !best || Math.abs(p.t - time) < Math.abs(best.t - time) ? p : best,
      null,
    );
    root.querySelector("#joint-value").textContent = point
      ? `最近采样 t=${point.t.toFixed(2)} s · J1 ${point.j1.toFixed(2)}° · J2 ${point.j2.toFixed(2)}°`
      : "只展示清单提供的关节采样。";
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
  function tick(now) {
    if (!playing) return;
    if (videos.length) {
      time = Math.min(videos[0].currentTime, episode.duration);
      videos.slice(1).forEach((v) => {
        if (v.readyState && Math.abs(v.currentTime - time) > 0.15)
          v.currentTime = Math.min(time, v.duration);
      });
    } else time = Math.min(time + (now - previous) / 1000, episode.duration);
    previous = now;
    update();
    if (time >= episode.duration || videos[0]?.ended) stop();
    else frame = requestAnimationFrame(tick);
  }
  playButton.addEventListener("click", async () => {
    if (playing) {
      stop();
      return;
    }
    if (time >= episode.duration) seek(0);
    const results = await Promise.allSettled(videos.map((v) => v.play()));
    if (results.some((r) => r.status === "rejected")) {
      status.textContent = "视频播放失败，请检查文件或浏览器支持。";
      stop();
      return;
    }
    playing = true;
    previous = performance.now();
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
    stop();
    videos.forEach((v) => {
      v.removeAttribute("src");
      v.load();
    });
    urls.forEach(URL.revokeObjectURL);
  };
}
