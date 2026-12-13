#!/usr/bin/env python3
"""Publish a source repository and a separate, dist-only Pages site.

Uses the invoking user's gh/keyring session; never reads or prints tokens.
Without --publish this performs local release validation only.
"""
import argparse
import hashlib
import json
import shutil
import subprocess
import tempfile
import time
from pathlib import Path
from urllib.error import URLError
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
OWNER = "xuan-ming-liu"
SOURCE = f"{OWNER}/embodied-data-governance-demo"
SOURCE_ID = 1490754165
PREVIEW = f"{OWNER}/embodied-data-governance-preview"
SITE = f"https://{OWNER}.github.io/embodied-data-governance-preview/"
MARKER = ROOT / ".pages-preview-owner.json"
PUBLIC_DOCUMENTATION = {
    "README.md",
    "assets/readme/catalog.jpg",
    "assets/readme/episode.jpg",
    "assets/readme/quality.jpg",
    "assets/readme/processing.jpg",
}


def run(args, *, cwd=ROOT, data=None, check=True):
    result = subprocess.run(args, cwd=cwd, input=data, text=True,
                            capture_output=True, timeout=180)
    if check and result.returncode:
        raise RuntimeError(result.stderr.strip() or result.stdout.strip())
    return result


def api(endpoint, method="GET", body=None, allow404=False):
    args = ["gh", "api", endpoint, "--method", method]
    if body is not None:
        args += ["--input", "-"]
    result = run(args, data=json.dumps(body) if body is not None else None,
                 check=False)
    if result.returncode:
        if allow404 and "(HTTP 404)" in result.stderr:
            return None
        raise RuntimeError(result.stderr.strip() or result.stdout.strip())
    return json.loads(result.stdout) if result.stdout.strip() else {}


def validate_release(directory, revision):
    """Reject stale, dirty, unexpected, linked or modified release files."""
    actual = set()
    for path in directory.rglob("*"):
        if path.is_symlink():
            raise RuntimeError("发布目录不能包含符号链接。")
        if path.is_file():
            actual.add(path.relative_to(directory).as_posix())
    info = json.loads((directory / "build-info.json").read_text())
    if info.get("sourceRevision") != revision or info.get("sourceDirty") is not False:
        raise RuntimeError("构建版本不匹配或包含未提交修改，请先提交再构建。")
    records = info["files"]
    expected = {"build-info.json", ".nojekyll"}
    for item in records:
        name = item["path"]
        parts = Path(name).parts
        allowed = name == "index.html" or name in PUBLIC_DOCUMENTATION or (
            name.startswith("src/") and Path(name).suffix in {".js", ".css"})
        if not allowed or ".." in parts or Path(name).is_absolute() or name in expected:
            raise RuntimeError(f"不允许的发布文件：{name}")
        expected.add(name)
        path = directory / name
        if hashlib.sha256(path.read_bytes()).hexdigest() != item["sha256"]:
            raise RuntimeError(f"发布文件哈希不匹配：{name}")
    if actual != expected or not {"index.html", "src/app.js"} <= expected:
        raise RuntimeError("发布目录含额外文件或缺少运行文件。")
    return info


def require_source(repo, visibility):
    expected_private = visibility == "private"
    if (repo.get("id") != SOURCE_ID or repo.get("full_name") != SOURCE
            or repo.get("private") is not expected_private):
        raise RuntimeError(f"尚未确认目标源码仓库可见性为 {visibility}，禁止推送源码。")
    if repo.get("disabled") or repo.get("archived"):
        raise RuntimeError("GitHub 仍将源码仓库标记为禁用或归档，禁止推送。"
                           f"请查看 https://github.com/{SOURCE} 的具体提示。")


def configure_source(source, visibility):
    """Restore the requested visibility before fetching a disabled private repo."""
    if visibility not in {"private", "public"}:
        raise ValueError("源码可见性只支持 private 或 public。")
    if source.get("id") != SOURCE_ID or source.get("full_name") != SOURCE:
        raise RuntimeError("源码仓库身份不匹配，未更改可见性。")
    expected_private = visibility == "private"
    if source.get("private") is not expected_private:
        api("repos/" + SOURCE, "PATCH", {"private": expected_private})
    require_source(api("repos/" + SOURCE), visibility)


def validate_preview(repo, marker):
    if repo is None:
        return
    if (repo.get("full_name") != PREVIEW or repo.get("private") is not False
            or marker.get("repo_id") != repo.get("id")
            or marker.get("repo") != PREVIEW):
        raise RuntimeError("同名演示仓库已有内容且未确认归属；已停止，未覆盖。")


def main(publish=False, visibility="private"):
    if run(["git", "status", "--porcelain"]).stdout.strip():
        raise RuntimeError("工作区存在未提交修改，请先检查并提交；脚本不会自动提交你的修改。")
    revision = run(["git", "rev-parse", "--short", "HEAD"]).stdout.strip()
    info = validate_release(ROOT / "dist", revision)
    print(f"发布包检查通过：{revision}，{len(info['files'])} 个发布文件。", flush=True)
    if not publish:
        print(f"尚未访问或更改 GitHub。源码可见性目标：{visibility}；使用 --publish 执行发布。")
        return
    user = api("user")
    if user.get("login") != OWNER:
        raise RuntimeError(f"必须使用 {OWNER} 登录，已停止。")
    expected_remote = f"https://github.com/{SOURCE}.git"
    if run(["git", "remote", "get-url", "origin"]).stdout.strip() != expected_remote:
        raise RuntimeError("origin 与已确认的源码仓库不一致。")
    source = api("repos/" + SOURCE)
    if source.get("id") != SOURCE_ID or source.get("full_name") != SOURCE:
        raise RuntimeError("源码仓库身份不匹配。")
    preview = api("repos/" + PREVIEW, allow404=True)
    marker = json.loads(MARKER.read_text()) if MARKER.exists() else {}
    validate_preview(preview, marker)
    if visibility == "public":
        print("将源码仓库恢复为公开；仓库内源码可被访问和下载。", flush=True)
    else:
        print("将源码仓库设为私有；原 GitHub Free Pages 地址可能停止服务。", flush=True)
    configure_source(source, visibility)
    run(["git", "fetch", "origin", "main"])
    run(["git", "merge-base", "--is-ancestor", "FETCH_HEAD", "HEAD"])
    require_source(api("repos/" + SOURCE), visibility)
    run(["git", "push", "origin", "HEAD:refs/heads/main"])
    print(f"源码已同步（{visibility}）。准备发布独立静态演示。", flush=True)
    if preview is None:
        preview = api("user/repos", "POST", {
            "name": PREVIEW.split("/")[1], "private": False, "auto_init": False,
            "description": "具身数据治理静态演示：仅网页运行产物，不含服务端源码或用户数据"})
        MARKER.write_text(json.dumps({"repo": PREVIEW, "repo_id": preview["id"]}))
        validate_preview(preview, json.loads(MARKER.read_text()))
    with tempfile.TemporaryDirectory(prefix="edg-pages-") as temp:
        site = Path(temp) / "site"
        run(["git", "clone", f"https://github.com/{PREVIEW}.git", str(site)])
        if run(["git", "rev-parse", "--verify", "HEAD"], cwd=site, check=False).returncode == 0:
            branch = run(["git", "branch", "--show-current"], cwd=site).stdout.strip()
            if branch != "main":
                raise RuntimeError("演示仓库默认分支不是 main，未覆盖。")
        else:
            run(["git", "symbolic-ref", "HEAD", "refs/heads/main"], cwd=site)
        for path in site.iterdir():
            if path.name != ".git":
                if path.is_dir() and not path.is_symlink():
                    shutil.rmtree(path)
                else:
                    path.unlink()
        shutil.copytree(ROOT / "dist", site, dirs_exist_ok=True)
        run(["git", "add", "--all"], cwd=site)
        if run(["git", "diff", "--cached", "--quiet"], cwd=site, check=False).returncode:
            run(["git", "-c", f"user.name={OWNER}", "-c",
                 f"user.email={user['id']}+{OWNER}@users.noreply.github.com",
                 "commit", "-m", f"Publish static workbench from {revision}"], cwd=site)
        run(["git", "push", "origin", "HEAD:refs/heads/main"], cwd=site)
        published = run(["git", "rev-parse", "HEAD"], cwd=site).stdout.strip()
    endpoint = "repos/" + PREVIEW + "/pages"
    pages = api(endpoint, allow404=True)
    config = {"build_type": "legacy", "source": {"branch": "main", "path": "/"}}
    if pages is None:
        api(endpoint, "POST", config)
    elif pages.get("source") != config["source"] or pages.get("build_type") != "legacy":
        api(endpoint, "PUT", config)
    print("正在验证 Pages 构建与线上文件版本…", flush=True)
    for attempt in range(60):
        build = api(endpoint + "/builds/latest", allow404=True)
        if build and build.get("commit") == published:
            if build.get("status") == "errored":
                raise RuntimeError("Pages 构建失败：" + str(build.get("error")))
            if build.get("status") == "built":
                try:
                    with urlopen(SITE + "build-info.json?revision=" + revision, timeout=15) as response:
                        live = json.load(response)
                    with urlopen(SITE, timeout=15) as response:
                        html = response.read().decode()
                    if (live.get("sourceRevision") == revision and live.get("files") == info["files"]
                            and 'src/app.js' in html):
                        require_source(api("repos/" + SOURCE), visibility)
                        print("\n发布成功：" + SITE)
                        print(f"源码仓库（{visibility}）：https://github.com/" + SOURCE)
                        print("当前唯一交付入口为此网页；数据和任务在浏览器处理，后台接入属于后续服务器阶段。")
                        return
                except (URLError, TimeoutError, ValueError):
                    pass
        if attempt % 6 == 0:
            print(f"等待发布确认（{attempt * 5} 秒）…", flush=True)
        time.sleep(5)
    raise RuntimeError("文件已上传，但线上版本尚未确认。请稍后重新运行；不要当作部署成功。")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--publish", action="store_true", help="同步源码并发布独立公开 Pages")
    parser.add_argument("--source-visibility", choices=("private", "public"), default="private",
                        help="源码仓库可见性；public 会公开仓库内源码")
    try:
        options = parser.parse_args()
        main(options.publish, options.source_visibility)
    except (RuntimeError, OSError, ValueError, subprocess.TimeoutExpired) as exc:
        parser.exit(1, f"已停止：{exc}\n未执行强制推送；已完成的远端步骤不会自动回滚。\n")
