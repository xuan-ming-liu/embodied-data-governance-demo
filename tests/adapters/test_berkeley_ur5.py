"""Artificial contract cases, not a substitute for the public-data acceptance run."""
import importlib.util
from pathlib import Path
import unittest
import tempfile
import hashlib

spec = importlib.util.spec_from_file_location("adapter", Path(__file__).resolve().parents[2] / "scripts/adapters/berkeley_ur5.py")
adapter = importlib.util.module_from_spec(spec)
spec.loader.exec_module(adapter)


class BerkeleyMappingTest(unittest.TestCase):
    def test_source_lock_rejects_changed_bytes_even_at_same_size(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory)
            names = ['README.md', 'meta/info.json', 'meta/tasks.jsonl', 'meta/episodes.jsonl']
            lock = {'repo': adapter.REPO, 'revision': adapter.REVISION, 'files': []}
            for name in names:
                path = source / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(b'original')
                lock['files'].append({'path':name, 'bytes':8, 'sha256':hashlib.sha256(b'original').hexdigest()})
            adapter.validate_source(source, [], lock)
            (source / 'meta/info.json').write_bytes(b'modified')
            with self.assertRaisesRegex(ValueError, 'pinned sample'):
                adapter.validate_source(source, [], lock)

    def fixture(self):
        rows = [{"episode_index": 2, "frame_index": i, "timestamp": i / 5,
                 "observation.state": [0.25, -0.5, 0, 0, 0, 0, 1, 0],
                 "action": [0.01, 0, 0, 0, 0, 0, 1], "task_index": 1} for i in range(3)]
        return {"codebase_version": "v2.1", "fps": 5}, {"episode_index": 2, "length": 3, "tasks": ["put the bottle into the pot"]}, rows, {1: "put the bottle into the pot"}

    def test_preserve_source_values_and_unknowns(self):
        args = self.fixture()
        episode, state, action = adapter.map_episode(*args)
        self.assertEqual(episode["duration"], 0.6)
        self.assertIsNone(episode["capturedAt"])
        self.assertEqual(episode["joints"][1], {"t": 0.2, "j1": 0.25, "j2": -0.5})
        self.assertEqual(episode["signal"]["unit"], "源单位未声明")
        self.assertEqual(state[0]["values"], [0.25, -0.5, 0, 0, 0, 0, 1, 0])
        self.assertEqual(action[0]["values"], [0.01, 0, 0, 0, 0, 0, 1])
        self.assertEqual(episode["taskType"], "抓取搬运")

    def test_reject_wrong_dimensions_nonfinite_times_and_mixed_episodes(self):
        for field, value in [("observation.state", [1, 2]), ("action", [float("nan")] * 7), ("timestamp", -1), ("timestamp", 0), ("episode_index", 3), ("frame_index", 7), ("task_index", 9)]:
            with self.subTest(field=field, value=value):
                args = self.fixture()
                args[2][1][field] = value
                with self.assertRaises(ValueError):
                    adapter.map_episode(*args)

    def test_reject_metadata_length_rate_and_task_mismatch(self):
        for scope, key, value in [(0, "fps", 30), (0, "codebase_version", "v3.0"), (1, "length", 9), (1, "tasks", ["different task"])]:
            with self.subTest(key=key):
                args = self.fixture()
                args[scope][key] = value
                with self.assertRaises(ValueError):
                    adapter.map_episode(*args)


if __name__ == "__main__":
    unittest.main()
