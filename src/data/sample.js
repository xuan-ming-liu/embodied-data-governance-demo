import { checkEpisode } from "../domain/quality.js";

export function sampleDataset() {
  const episodes = Array.from({ length: 16 }, (_, i) => {
    const id = `EP-${i < 12 ? 101 + i : 201 + i - 12}`;
    const duration = i < 12 ? 45 : 60;
    const e = {
      id,
      taskType: i < 14 ? "抓取" : "搬运",
      robot: i < 12 ? "UR5e" : "FR3",
      scene: i < 14 ? "工作台 A" : "料架 B",
      capturedAt: `2026-12-08T01:${String(i + 1).padStart(2, "0")}:00.000Z`,
      duration,
      description: [5, 10].includes(i)
        ? ""
        : i < 14
          ? "抓取工作台上的红色方块，放入右侧料盒。"
          : "将料盒搬运至料架 B。",
      tags: i < 14 ? ["红色方块", "单物体"] : ["料盒"],
      revision: 1,
      sourceKind: "sample",
      excludedReason: "",
      audit: [],
      files: Object.fromEntries(
        ["front", "wrist", "state", "action"].map((key) => [
          key,
          {
            path: `${id}/${key}.${["front", "wrist"].includes(key) ? "mp4" : "parquet"}`,
            exists: !(key === "wrist" && [2, 8].includes(i)),
            evidence: "sample",
          },
        ]),
      ),
      cameras: {
        front: { frames: duration * 30, fps: 30 },
        wrist: { frames: duration * 30, fps: 30 },
      },
      timestamps: {
        state: [0, 10, 20, 30, duration],
        action: [0, 10, 20, 30, duration],
      },
      joints: Array.from({ length: 91 }, (_, j) => {
        const t = (j * duration) / 90;
        return {
          t,
          j1: 22 + 17 * Math.sin(t / 8),
          j2: 43 + 11 * Math.cos(t / 7),
        };
      }),
    };
    e.report = i < 12 ? checkEpisode(e, "2026-12-10T02:20:00.000Z") : null;
    return e;
  });
  return { id: "robot-grasp-sample", name: "机械臂抓取任务数据集", episodes };
}
