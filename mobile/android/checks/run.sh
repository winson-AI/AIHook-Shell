#!/usr/bin/env bash
# Run after assembleDebug. Uses throwaway test certificates, no network or phone.
set -euo pipefail
cd "$(dirname "$0")/.."
cache="${GRADLE_USER_HOME:-$HOME/.gradle}/caches/modules-2/files-2.1"
cp=""
for lib in "$cache"/com.squareup.okhttp3/okhttp/4.10.0/*/*.jar \
           "$cache"/com.squareup.okio/okio-jvm/3.0.0/*/*.jar \
           "$cache"/org.jetbrains.kotlin/kotlin-stdlib*/1.7.10/*/*.jar; do
    cp="$cp:$lib"
done
mkdir -p build
tmp=$(mktemp -d build/trust.XXXXXX)
trap 'rm -rf "$tmp"' EXIT
for kind in valid expired; do
    offset=-1d
    if [[ "$kind" == expired ]]; then offset=-7d; fi
    keytool -genkeypair -alias "$kind" -keyalg EC -keystore "$tmp/test.p12" -storepass fixture-test \
        -dname CN=AIHook-Test -startdate "$offset" -validity 3 >/dev/null
    keytool -exportcert -alias "$kind" -keystore "$tmp/test.p12" -storepass fixture-test > "$tmp/$kind.der"
done
src=app/src/main/java/io/aihook/nearby
javac -encoding UTF-8 -classpath "$cp" -d "$tmp" "$src/Invite.java" "$src/Channel.java" checks/TrustChecks.java
java -classpath "$tmp$cp" io.aihook.nearby.TrustChecks "$tmp/valid.der" "$tmp/expired.der"
javac -encoding UTF-8 -d "$tmp" "$src/AppLanguage.java" checks/LanguageChecks.java
java -classpath "$tmp" io.aihook.nearby.LanguageChecks
