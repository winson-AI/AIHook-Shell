"""Build the offline workspace zip. Keep all developer signing state on the build Mac."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import json
import os

os.chdir(Path(__file__).resolve().parent.parent)
version = json.loads(Path("package.json").read_text())["version"]
roots = """
    README.md README.en.md THIRD_PARTY_NOTICES.txt AIHook.command package.json package-lock.json
    index.html vite.config.js tsconfig.json playwright.config.js .prettierrc.json .gitignore
    dist public src server tests docs mobile scripts node_modules/ws
    video/cover.jpg video/README.md video/README.en.md video/AIHook-Shell.zh-CN.srt video/AIHook-Shell.en.srt
""".split()
apk = Path("mobile/android/AIHook-Nearby-debug.apk")
for file in (apk, Path("dist/index.html"), Path("node_modules/ws/package.json"), Path("node_modules/ws/LICENSE")):
    if not file.is_file():
        raise SystemExit(f"Missing build input: {file}")

def allowed(path):
    if path in (Path("mobile/harmony/build-profile.json5"), Path("mobile/harmony/entry/src/main/resources/rawfile/question.pcm")):
        return False
    if path == apk:
        return True
    if path.suffix in (".apk", ".ipa", ".hap", ".app", ".p7b", ".csr", ".jks", ".keystore", ".mobileprovision", ".log",
                       ".xcuserstate", ".pem", ".key", ".p12", ".cer", ".p8", ".iml", ".pyc",
                       ".pfx", ".provisionprofile", ".pcm"):
        return False
    if any(part.startswith(".") and part not in (".gitignore", ".prettierrc.json")
           for part in path.parts):
        return False
    if "node_modules" in path.parts and path.parts[:2] != ("node_modules", "ws"):
        return False
    return not set(path.parts).intersection({
        "build", "oh_modules", "DerivedData", "xcuserdata", "local.properties", "__pycache__",
        "signing.properties", "key.properties", "secrets.properties", "out", "Pods",
    })

target = Path(f"AIHook-Shell-{version}.zip")
with ZipFile(target.with_suffix(".zip.tmp"), "w", ZIP_DEFLATED, compresslevel=8) as out:
    for name in roots:
        root = Path(name)
        if not root.exists():
            raise SystemExit(f"Missing input: {root}")
        for path in sorted(root.rglob("*")) if root.is_dir() else [root]:
            if not allowed(path) or not path.is_file() or path.is_symlink():
                continue
            out.write(path)
    template = Path("mobile/harmony/build-profile.template.json5")
    if json.loads(template.read_text())["app"]["signingConfigs"]:
        raise SystemExit("The exported HarmonyOS template must be unsigned")
    out.write(template, "mobile/harmony/build-profile.json5")
target.with_suffix(".zip.tmp").replace(target)
print(target, target.stat().st_size)
