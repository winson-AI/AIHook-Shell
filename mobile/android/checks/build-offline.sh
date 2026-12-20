#!/usr/bin/env bash
# For machines with Gradle 8.13, AGP 8.11.1 and all runtime dependencies already cached.
set -euo pipefail
case "${1:-debug}" in
    debug) task=:app:assembleDebug ;;
    release) task=:app:assembleRelease ;;
    *) echo "Usage: $0 [debug|release]" >&2; exit 2 ;;
esac
cd "$(dirname "$0")/.."
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export GRADLE_USER_HOME="${GRADLE_USER_HOME:-$HOME/.gradle}"
aapt="$ANDROID_HOME/build-tools/35.0.0/aapt2"
if [[ ! -x "$aapt" ]]; then echo "Missing $aapt" >&2; exit 1; fi
mkdir -p build
tmp=$(mktemp -d "$PWD/build/local-repo.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
# A cache populated from a mirror may have no metadata entry for Maven Central.
python3 - "$tmp" <<'PY'
import os, sys
from pathlib import Path
cache = Path(os.environ['GRADLE_USER_HOME']).resolve() / 'caches/modules-2/files-2.1'
for group, modules, version in [
    ('com.squareup.okhttp3', ['okhttp'], '4.10.0'),
    ('com.squareup.okio', ['okio', 'okio-jvm'], '3.0.0'),
    ('org.jetbrains.kotlin', ['kotlin-stdlib' + s for s in ('', '-jdk7', '-jdk8', '-common')], '1.7.10'),
    ('org.jetbrains', ['annotations'], '13.0'),
]:
    for module in modules:
        out = Path(sys.argv[1]) / 'repo' / group.replace('.', '/') / module / version
        out.mkdir(parents=True, exist_ok=True)
        for file in (cache / group / module / version).glob('*/*'):
            if file.suffix in ('.jar', '.module', '.pom'):
                (out / file.name).symlink_to(file)
PY
cat > "$tmp/local.init.gradle" <<'GRADLE'
settingsEvaluated { settings ->
    settings.dependencyResolutionManagement.repositories.maven {
        url = new File(System.getenv('NEARBY_CACHE')).toURI()
    }
}
GRADLE
NEARBY_CACHE="$tmp/repo" ./gradlew --offline -I "$tmp/local.init.gradle" \
    -Pandroid.aapt2FromMavenOverride="$aapt" "$task"
