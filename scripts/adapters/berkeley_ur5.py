"""Offline adapter for the pinned LeRobot v2.1 Berkeley UR5 sample.

Never downloads or mutates source files. This is not a general LeRobot reader.
The caller supplies the directory and explicit episode indices.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import shutil

REPO = "lerobot/berkeley_autolab_ur5"
REVISION = "6306aa91c00b9b0de28831b7fceaa42b8096bb4f"
CAMERAS = {"front": "observation.images.image", "wrist": "observation.images.hand_image"}


def finite(value):
    return type(value) in (int, float) and math.isfinite(value)


def map_episode(info, metadata, rows, tasks):
    """Map source facts only; labels are explicit adapter annotations, not observations."""
    if info.get("codebase_version") != "v2.1" or info.get("fps") != 5:
        raise ValueError("Only the documented Berkeley UR5 v2.1 / 5 fps sample is supported")
    if not rows or len(rows) != metadata["length"] or len(rows) > 1000:
        raise ValueError("Episode row count differs from metadata or exceeds the supported sample budget")
    index = metadata["episode_index"]
    times, state, action = [], [], []
    task_ids = set()
    for frame, row in enumerate(rows):
        if row.get("episode_index") != index or row.get("frame_index") != frame:
            raise ValueError("Episode/frame index mismatch")
        timestamp = row.get("timestamp")
        if not finite(timestamp) or timestamp < 0 or (times and timestamp <= times[-1]):
            raise ValueError("Source timestamp must be finite, nonnegative and strictly increasing")
        if abs(timestamp - frame / info["fps"]) > 0.001:
            raise ValueError("Source time base differs from the supported zero-based fixed rate")
        for key, width, output in [("observation.state", 8, state), ("action", 7, action)]:
            values = row.get(key)
            if not isinstance(values, list) or len(values) != width or not all(map(finite, values)):
                raise ValueError(f"Invalid {key}: expected {width} finite values")
            output.append({"t": timestamp, "values": values[:]})
        times.append(timestamp)
        task_ids.add(row.get("task_index"))
    if len(task_ids) != 1 or next(iter(task_ids)) not in tasks:
        raise ValueError("Unknown or mixed task index")
    instruction = tasks[next(iter(task_ids))]
    if not isinstance(instruction, str) or not instruction.strip() or metadata.get("tasks") != [instruction]:
        raise ValueError("Task instruction differs from episode metadata")
    episode_id = f"UR5-{index:06d}"
    episode = {
        "id": episode_id, "capturedAt": None,
        "robot": "UR5",  # Dataset identity from the original Berkeley project, not robot_type=unknown.
        "scene": "Berkeley UR5 工作台（按数据集归类）",
        "taskType": "抓取搬运" if "bottle" in instruction else "擦拭" if "cloth" in instruction else "操作任务",
        "description": instruction.strip(), "tags": ["公开真实数据", "Berkeley UR5"],
        "duration": len(rows) / info["fps"],
        "files": {key: {"path": f"{episode_id}/{key}.mp4"} for key in CAMERAS},
        "timestamps": {"state": times, "action": times[:]},
        "cameras": {key: {"fps": info["fps"], "frames": len(rows)} for key in CAMERAS},
        "joints": [{"t": t, "j1": s["values"][0], "j2": s["values"][1]} for t, s in zip(times, state)],
        "signal": {"title": "状态采样", "channels": ["state[0]", "state[1]"], "unit": "源单位未声明"},
    }
    episode["files"].update({key: {"path": f"{episode_id}/{key}.json"} for key in ["state", "action"]})
    return episode, state, action


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def validate_source(source, indices, lock):
    """Require the previously downloaded bytes, not just a matching directory name."""
    if lock.get("repo") != REPO or lock.get("revision") != REVISION:
        raise ValueError("Source revision mismatch")
    expected = {entry["path"]: entry for entry in lock["files"]}
    needed = ["README.md", "meta/info.json", "meta/episodes.jsonl", "meta/tasks.jsonl"]
    for index in indices:
        needed.append(f"data/chunk-000/episode_{index:06d}.parquet")
        needed.extend(f"videos/chunk-000/{key}/episode_{index:06d}.mp4" for key in CAMERAS.values())
    for name in needed:
        path = source / name
        if name not in expected or path.stat().st_size != expected[name]["bytes"] or digest(path) != expected[name]["sha256"]:
            raise ValueError(f"Source does not match the pinned sample: {name}")


def convert(source, output, indices):
    import pyarrow.parquet as pq  # Optional offline tooling; never imported by the web app.
    import av

    source, output = Path(source).resolve(), Path(output).resolve()
    if output.exists() or output.is_relative_to(source) or source.is_relative_to(output):
        raise ValueError("Use a new output directory outside the source directory")
    if not indices or len(set(indices)) != len(indices) or any(type(i) is not int or i < 0 or i >= 1000 for i in indices):
        raise ValueError("Choose distinct episode indices in 0..999")
    lock = json.loads(Path(__file__).with_name("berkeley-ur5-source.json").read_text())
    validate_source(source, indices, lock)
    info = json.loads((source / "meta/info.json").read_text())
    tasks = {row["task_index"]: row["task"] for row in map(json.loads, (source / "meta/tasks.jsonl").read_text().splitlines())}
    metadata = {row["episode_index"]: row for row in map(json.loads, (source / "meta/episodes.jsonl").read_text().splitlines())}
    staged = output.with_name(output.name + ".partial")
    staged.mkdir(parents=True, exist_ok=False)
    manifest = {"schemaVersion": 1, "id": "berkeley-ur5-public", "name": "Berkeley UR5 · 公开真实样本", "episodes": []}
    provenance = {"repo": REPO, "revision": REVISION, "license": "CC-BY-4.0", "episodes": [], "notes": [
        "采集绝对日期未提供；未使用下载时间替代。", "状态维度含义与单位未确认；曲线仅显示原始 state[0:2] 数值，全部维度保存在 state.json。",
        "robot 与场景是按原作者项目说明归类，taskType 由任务文本人工制定映射。", "duration=记录数/5，时间戳保持源 Parquet 值。",
        "只选工作空间 RGB 与手部 RGB；未下载 image_with_depth。视频原样复制，不转码。", "本工具实际解码检查帧数；网页 Q04 仍仅核对清单声明。"]}
    # On failure keep the clearly named .partial directory for diagnosis; never publish manifest.json.
    for index in indices:
        relative = f"data/chunk-000/episode_{index:06d}.parquet"
        rows = pq.read_table(source / relative).to_pylist()
        episode, state, action = map_episode(info, metadata[index], rows, tasks)
        folder = staged / episode["id"]
        folder.mkdir()
        evidence = {"episode_id": episode["id"], "source_episode_index": index, "parquet": relative, "parquet_sha256": digest(source / relative), "rows": len(rows), "videos": {}}
        for key, camera in CAMERAS.items():
            video_path = f"videos/chunk-000/{camera}/episode_{index:06d}.mp4"
            video = source / video_path
            with av.open(str(video)) as container:
                stream = container.streams.video[0]
                count = sum(1 for _ in container.decode(stream))
                fps = float(stream.average_rate)
                codec = stream.codec_context.name
            if count != len(rows) or fps != info["fps"]:
                raise ValueError(f"Decoded video does not match source rows/rate: {video_path}")
            shutil.copy2(video, folder / f"{key}.mp4")
            evidence["videos"][key] = {"source_path": video_path, "sha256": digest(video), "frames_decoded": count, "fps": fps, "codec": codec}
        for key, values in [("state", state), ("action", action)]:
            (folder / f"{key}.json").write_text(json.dumps(values, allow_nan=False))
        manifest["episodes"].append(episode)
        provenance["episodes"].append(evidence)
    for name, value in [("provenance.json", provenance), ("manifest.json", manifest)]:
        (staged / name).write_text(json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False))
    shutil.copy2(source / "README.md", staged / "SOURCE_README.md")
    staged.rename(output)
    return provenance


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--episodes", type=int, nargs="+", default=[0, 1, 2])
    args = parser.parse_args()
    result = convert(args.source, args.output, args.episodes)
    print(json.dumps(result, ensure_ascii=False, indent=2))
