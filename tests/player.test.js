import test from "node:test";
import assert from "node:assert/strict";
import { mountPlayer } from "../src/ui/player.js";

// These media doubles check coordination/lifecycle, not actual browser decoding.
function harness(t) {
  const previous = Object.fromEntries(
    ["document", "requestAnimationFrame", "cancelAnimationFrame"].map((k) => [
      k,
      Object.getOwnPropertyDescriptor(globalThis, k),
    ]),
  );
  let frames = 0;
  globalThis.document = { activeElement: null };
  globalThis.requestAnimationFrame = () => ++frames;
  globalThis.cancelAnimationFrame = () => {};
  t.after(() => {
    for (const [k, v] of Object.entries(previous)) {
      if (v) Object.defineProperty(globalThis, k, v);
      else delete globalThis[k];
    }
  });
  function element() {
    return {
      handlers: {},
      value: "",
      textContent: "",
      addEventListener(k, fn) {
        this.handlers[k] = fn;
      },
      setAttribute() {},
      querySelector() {
        return element();
      },
      classList: { toggle() {} },
    };
  }
  const elements = Object.fromEntries(
    [
      "cameras",
      "joint-chart",
      "timeline",
      "play-toggle",
      "media-status",
      "time-display",
      "time-input",
      "joint-value",
      "seek-button",
      "camera-view",
    ].map((k) => [k, element()]),
  );
  let videos = [];
  Object.defineProperty(elements.cameras, "innerHTML", {
    set(html) {
      videos = [...html.matchAll(/<video/g)].map(() => ({
        ...element(),
        currentTime: 0,
        duration: 2,
        readyState: 4,
        paused: true,
        play() {
          this.paused = false;
          return Promise.resolve();
        },
        pause() {
          this.paused = true;
        },
        removeAttribute() {},
        load() {},
      }));
    },
  });
  elements.cameras.querySelectorAll = () => videos;
  const episode = {
    duration: 2,
    joints: [
      { t: 0, j1: 0, j2: 10 },
      { t: 1, j1: 2, j2: 12 },
    ],
    files: {
      front: { path: "f", exists: true },
      wrist: { path: "w", exists: true },
    },
    sourceKind: "local",
  };
  const dispose = mountPlayer(
    { querySelector: (s) => elements[s.slice(1)] },
    episode,
    new Map(),
    0,
    () => {},
    (k) => `/api/media/d/e/${k}`,
  );
  return {
    elements,
    get videos() {
      return videos;
    },
    dispose,
    get frames() {
      return frames;
    },
  };
}
test("HTTP 媒体定位关联双视频和最近采样，切换视角释放旧资源", async (t) => {
  const h = harness(t);
  h.elements["time-input"].value = "1";
  h.elements["seek-button"].handlers.click();
  assert.deepEqual(
    h.videos.map((v) => v.currentTime),
    [1, 1],
  );
  assert.match(h.elements["joint-value"].textContent, /J1 2.00/);
  const old = h.videos;
  h.elements["camera-view"].handlers.change({ target: { value: "front" } });
  assert.equal(h.videos.length, 1);
  assert.ok(old.every((v) => v.paused));
  h.dispose();
  assert.ok(h.videos.every((v) => v.paused));
});
test("离开页面后才完成的 play Promise 不得启动播放循环", async (t) => {
  const h = harness(t),
    resolvers = [];
  h.videos.forEach(
    (v) => (v.play = () => new Promise((r) => resolvers.push(r))),
  );
  const pending = h.elements["play-toggle"].handlers.click();
  h.dispose();
  resolvers.forEach((r) => r());
  await pending;
  assert.equal(h.frames, 0);
  assert.equal(h.elements["play-toggle"].textContent, "播放");
  assert.ok(h.videos.every((v) => v.paused));
});

test('切换视角后旧视频的错误和播放Promise不影响新视角', async t => {
  const h = harness(t), old = h.videos, resolvers = [];
  old.forEach(v => { v.play = () => new Promise(resolve => resolvers.push(resolve)); });
  const pending = h.elements['play-toggle'].handlers.click();
  h.elements['camera-view'].handlers.change({ target:{ value:'wrist' } });
  const message = h.elements['media-status'].textContent;
  old[0].error = { code:4 }; old[0].handlers.error();
  resolvers.forEach(resolve => resolve()); await pending;
  assert.equal(h.frames, 0); assert.equal(h.elements['media-status'].textContent, message);
  assert.equal(h.elements['play-toggle'].disabled, false);
  h.videos[0].error = { code:3 }; h.videos[0].handlers.error();
  assert.match(h.elements['media-status'].textContent, /解码失败/);
  assert.equal(h.elements['play-toggle'].disabled, true);
  h.dispose();
});
