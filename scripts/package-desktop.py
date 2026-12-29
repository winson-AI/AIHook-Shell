"""Run after npm ci && npm run build on macOS or Linux. Only bundle production files."""
import hashlib
import json
import os
import shutil
import tarfile
import tempfile
import urllib.request
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

os.chdir(Path(__file__).resolve().parent.parent)
version = json.loads(Path("package.json").read_text())["version"]
release = Path(".aihook") / f"release-v{version}"
cache, output = release / "node", release / "assets"
node = "v24.24.0"
# https://nodejs.org/dist/v24.24.0/SHASUMS256.txt
checksums = {
    "darwin-arm64": "a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14",
    "darwin-x64": "584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272",
    "win-x64": "97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc",
    "win-arm64": "e182bd1026a6811c5ef22d8380dcc0bbb78006f752ee911f830f9b418e0da22f",
    "linux-x64": "e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17",
    "linux-arm64": "1d72b6c0f94bed300f455af7a57c373b1b899cf6768c51176b336a200db5de31",
}
platforms = {
    "darwin": ("macOS", ".tar.gz", "AIHook.command"),
    "win": ("Windows", ".zip", "AIHook.cmd"),
    "linux": ("Linux", ".tar.xz", "AIHook.sh"),
}
unix = """#!/bin/sh
set -eu
cd "$(dirname "$0")"
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
exec ./runtime/node server/start.mjs --desktop
"""
windows = r"""@echo off
setlocal
cd /d "%~dp0" || exit /b 1
".\runtime\node.exe" server\start.mjs --desktop
if errorlevel 1 pause
""".replace("\n", "\r\n")


def runtime(target, ext, dest):
    base = f"node-{node}-{target}"
    path = cache / (base + ext)
    if not path.exists():
        temp = path.with_name(path.name + ".tmp")
        with urllib.request.urlopen(f"https://nodejs.org/dist/{node}/{path.name}", timeout=120) as res:
            with temp.open("wb") as out:
                shutil.copyfileobj(res, out)
        if hashlib.sha256(temp.read_bytes()).hexdigest() != checksums[target]:
            raise ValueError(f"Invalid download: {temp}")
        temp.replace(path)
    if hashlib.sha256(path.read_bytes()).hexdigest() != checksums[target]:
        raise ValueError(f"Invalid cache entry: {path}")
    dest.mkdir()
    # Extract only these two files, never npm, installers, headers or links.
    if ext == ".zip":
        with ZipFile(path) as archive:
            for name in ("node.exe", "LICENSE"):
                with archive.open(f"{base}/{name}") as src, (dest / name).open("wb") as out:
                    shutil.copyfileobj(src, out)
    else:
        with tarfile.open(path, "r|*") as archive:
            for entry in archive:
                if entry.name in (base + "/bin/node", base + "/LICENSE") and entry.isfile():
                    with (dest / Path(entry.name).name).open("wb") as out:
                        shutil.copyfileobj(archive.extractfile(entry), out)
        (dest / "node").chmod(0o755)
    if not (dest / "LICENSE").is_file():
        raise ValueError("Missing Node.js license")


def copy_app(root):
    files = [Path("THIRD_PARTY_NOTICES.txt"), Path("dist/index.html"),
             Path("dist/nearby-audio.js"), Path("dist/logo.svg")]
    files.extend(p for p in Path("dist/assets").iterdir() if p.suffix in {".js", ".css", ".svg", ".png"})
    modules = "acceptance api budget cli context contracts delta devices engine engineering gateway harmony-usb lessons local nearby preflight quota rate receipts receipt-store routes recovery start"
    files.extend(Path("server", name + ".mjs") for name in modules.split())
    ws = Path("node_modules/ws")
    files.extend(ws / name for name in ("package.json", "index.js", "wrapper.mjs", "browser.js", "LICENSE"))
    files.extend((ws / "lib").glob("*.js"))
    for file in files:
        if not file.is_file() or file.is_symlink():
            raise ValueError(file)
        dest = root / file
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(file, dest)


def pack(target):
    system, arch = target.split("-")
    label, ext, launcher = platforms[system]
    name = f"AIHook-Shell-{version}-{label}-{arch}"
    suffix = ".tar.gz" if system == "linux" else ".zip"
    with tempfile.TemporaryDirectory(dir=release) as folder:
        root = Path(folder) / name
        copy_app(root)
        runtime(target, ext, root / "runtime")
        start = root / launcher
        start.write_bytes((windows if system == "win" else unix).encode())
        start.chmod(0o755)
        guide = "https://github.com/winson-AI/AIHook-Shell/blob/v" + version + "/README"
        action = "./" + launcher if system == "linux" else launcher
        (root / "START.txt").write_text(f"""AIHook Shell {version}   |   {label} {arch}   |   Node.js {node}

Extract the entire archive, then run {action} from this folder.
Keep the terminal open. Open http://127.0.0.1:4387/ if needed.
The first launch follows your browser language. Choose Settings → Language to change it.
Click Replay (回放) for the offline example. No account required.
Press Ctrl+C in the terminal to stop. Data lives in .aihook-shell in your home folder.
{guide}.en.md

完整解压，在本目录运行 {action}。保持终端开启。
如浏览器没有打开，请访问 http://127.0.0.1:4387/ 。
默认跟随浏览器语言。在「设置 → 语言」选择简体中文或 English。
点击「回放」体验离线示例，无需账号。按 Ctrl+C 停止服务。
数据默认保存在用户主目录下的 .aihook-shell 文件夹。
{guide}.md
""", encoding="utf-8")
        path = Path(folder) / (name + suffix)
        if system == "linux":
            with tarfile.open(path, "w:gz", compresslevel=6) as archive:
                archive.add(root, arcname=name)
        else:
            with ZipFile(path, "w", ZIP_DEFLATED, compresslevel=6) as archive:
                for file in sorted(root.rglob("*")):
                    if file.is_file():
                        archive.write(file, file.relative_to(folder))
        print(path.name, path.stat().st_size, flush=True)
        path.replace(output / path.name)


if __name__ == "__main__":
    cache.mkdir(parents=True, exist_ok=True)
    output.mkdir(parents=True, exist_ok=True)
    for platform in checksums:
        pack(platform)
