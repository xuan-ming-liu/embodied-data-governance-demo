"""Offline publication safety tests. No GitHub credentials or network required."""
import hashlib
import importlib.util
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

SPEC = importlib.util.spec_from_file_location(
    "publisher", Path(__file__).resolve().parents[2] / "scripts/publish_github.py")
publisher = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(publisher)


class PublishSafetyTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.dist = self.root / "dist"
        (self.dist / "src").mkdir(parents=True)
        files = {"index.html": '<script src="src/app.js"></script>',
                 "src/app.js": "export const ready = true;"}
        records = []
        for name, content in files.items():
            data = content.encode()
            (self.dist / name).write_bytes(data)
            records.append({"path": name, "sha256": hashlib.sha256(data).hexdigest()})
        self.info = {"sourceRevision": "abc1234", "sourceDirty": False, "files": records}
        self.write_info()
        (self.dist / ".nojekyll").touch()

    def write_info(self):
        (self.dist / "build-info.json").write_text(json.dumps(self.info))

    def test_accepts_exact_clean_runtime_package(self):
        self.assertEqual(publisher.validate_release(self.dist, "abc1234"), self.info)

    def test_rejects_stale_dirty_or_modified_package(self):
        with self.assertRaises(RuntimeError):
            publisher.validate_release(self.dist, "another")
        self.info["sourceDirty"] = True
        self.write_info()
        with self.assertRaises(RuntimeError):
            publisher.validate_release(self.dist, "abc1234")
        self.info["sourceDirty"] = False
        self.write_info()
        (self.dist / "src/app.js").write_text("modified")
        with self.assertRaisesRegex(RuntimeError, "哈希"):
            publisher.validate_release(self.dist, "abc1234")

    def test_rejects_extra_private_files(self):
        (self.dist / "server.config.json").write_text('{"secret":"fixture"}')
        with self.assertRaisesRegex(RuntimeError, "额外"):
            publisher.validate_release(self.dist, "abc1234")

    def test_allows_only_reviewed_public_documentation(self):
        public = {"README.md": "# Public workbench\n", "assets/readme/catalog.jpg": "test image"}
        for name, content in public.items():
            path = self.dist / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(content)
            self.info["files"].append({"path": name, "sha256": hashlib.sha256(path.read_bytes()).hexdigest()})
        self.write_info()
        publisher.validate_release(self.dist, "abc1234")
        (self.dist / "README.md").write_text("tampered")
        with self.assertRaisesRegex(RuntimeError, "哈希"):
            publisher.validate_release(self.dist, "abc1234")

    def test_manifest_cannot_authorize_arbitrary_documents_or_images(self):
        for name in ("docs/internal.md", "assets/readme/private.jpg", "backup.json"):
            with self.subTest(path=name):
                self.info["files"].append({"path": name, "sha256": "fake"})
                self.write_info()
                with self.assertRaisesRegex(RuntimeError, "不允许"):
                    publisher.validate_release(self.dist, "abc1234")
                self.info["files"].pop()

    def test_rejects_manifest_path_escape_and_symlinks(self):
        self.info["files"].append({"path": "src/../../private.js", "sha256": "fake"})
        self.write_info()
        with self.assertRaisesRegex(RuntimeError, "不允许"):
            publisher.validate_release(self.dist, "abc1234")
        self.info["files"].pop()
        self.write_info()
        app = self.dist / "src/app.js"
        app.unlink()
        app.symlink_to(self.root / "outside.js")
        with self.assertRaisesRegex(RuntimeError, "符号链接"):
            publisher.validate_release(self.dist, "abc1234")

    def test_refuses_existing_preview_without_matching_ownership(self):
        repo = {"id": 42, "full_name": publisher.PREVIEW, "private": False}
        with self.assertRaises(RuntimeError):
            publisher.validate_preview(repo, {})
        publisher.validate_preview(repo, {"repo_id": 42, "repo": publisher.PREVIEW})
        with self.assertRaises(RuntimeError):
            publisher.validate_preview(repo, {"repo_id": 43, "repo": publisher.PREVIEW})

    def fake_run(self, args, **kwargs):
        output = {("git", "rev-parse", "--short", "HEAD"): "abc1234\n",
                  ("git", "remote", "get-url", "origin"):
                      f"https://github.com/{publisher.SOURCE}.git\n"}.get(tuple(args), "")
        return subprocess.CompletedProcess(args, 0, output, "")

    def test_local_validation_never_calls_github(self):
        with patch.object(publisher, "ROOT", self.root), \
                patch.object(publisher, "run", side_effect=self.fake_run), \
                patch.object(publisher, "api") as api:
            publisher.main(False)
            api.assert_not_called()

    def test_failed_privacy_confirmation_blocks_source_push(self):
        source = {"id": publisher.SOURCE_ID, "full_name": publisher.SOURCE, "private": False}
        def fake_api(endpoint, method="GET", body=None, **kwargs):
            if endpoint == "user":
                return {"login": publisher.OWNER, "id": 1}
            if endpoint == "repos/" + publisher.PREVIEW:
                return None
            return source
        with patch.object(publisher, "ROOT", self.root), \
                patch.object(publisher, "MARKER", self.root / "marker.json"), \
                patch.object(publisher, "run", side_effect=self.fake_run) as run, \
                patch.object(publisher, "api", side_effect=fake_api):
            with self.assertRaisesRegex(RuntimeError, "禁止推送"):
                publisher.main(True)
            self.assertFalse(any(call.args[0][:2] == ["git", "push"]
                                 for call in run.call_args_list))


    def test_public_mode_restores_visibility_before_git_fetch(self):
        source = {"id": publisher.SOURCE_ID, "full_name": publisher.SOURCE,
                  "private": True, "disabled": True}
        events = []

        def fake_api(endpoint, method="GET", body=None, **kwargs):
            if endpoint == "user":
                return {"login": publisher.OWNER, "id": 1}
            if endpoint == "repos/" + publisher.PREVIEW:
                return None
            if method == "PATCH":
                self.assertEqual(body, {"private": False})
                events.append("restore_public")
                source.update(private=False, disabled=False)
            return source.copy()

        def fake_run(args, **kwargs):
            if args[:2] == ["git", "fetch"]:
                events.append("fetch")
                raise RuntimeError("test stops before network fetch")
            return self.fake_run(args, **kwargs)

        with patch.object(publisher, "ROOT", self.root), \
                patch.object(publisher, "MARKER", self.root / "marker.json"), \
                patch.object(publisher, "run", side_effect=fake_run), \
                patch.object(publisher, "api", side_effect=fake_api):
            with self.assertRaisesRegex(RuntimeError, "test stops"):
                publisher.main(True, "public")
        self.assertEqual(events, ["restore_public", "fetch"])

    def test_public_mode_rejects_failed_visibility_change(self):
        source = {"id": publisher.SOURCE_ID, "full_name": publisher.SOURCE, "private": True}
        with patch.object(publisher, "api", return_value=source):
            with self.assertRaisesRegex(RuntimeError, "禁止推送"):
                publisher.configure_source(source, "public")

    def test_disabled_or_archived_repo_is_never_ready_for_push(self):
        for flag in ("disabled", "archived"):
            with self.subTest(flag=flag):
                repo = {"id": publisher.SOURCE_ID, "full_name": publisher.SOURCE,
                        "private": False, flag: True}
                with self.assertRaisesRegex(RuntimeError, "禁用或归档"):
                    publisher.require_source(repo, "public")

    def test_wrong_repository_cannot_be_reconfigured(self):
        with patch.object(publisher, "api") as api:
            with self.assertRaisesRegex(RuntimeError, "身份不匹配"):
                publisher.configure_source({"id": 42, "full_name": publisher.SOURCE}, "public")
            api.assert_not_called()


if __name__ == "__main__":
    unittest.main()
