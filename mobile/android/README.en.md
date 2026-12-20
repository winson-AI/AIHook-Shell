# AIHook Nearby for Android

[简体中文](README.md) · [AIHook Shell](../../README.en.md) · [v0.4.0 release](https://github.com/winson-AI/AIHook-Shell/releases/tag/v0.4.0)

**[Download the universal Android APK](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.4.0/AIHook-Nearby-0.4.0-Android.apk)** for Android 8.0 or later. Use your phone to join an AIHook Shell session on a computer, call another participant or talk to a shared agent. The app currently uses Chinese labels. The instructions below include the labels to look for.

<img src="./screenshots/home.png" width="210" alt="Join a session"> <img src="./screenshots/call.png" width="210" alt="Device call"> <img src="./screenshots/agent.png" width="210" alt="Offline agent test">

## Install or upgrade

1. Open the APK link on your phone and tap the downloaded file. You can install it without Android Studio or USB debugging.
2. If prompted, [allow installation from this source](https://support.google.com/android/answer/9457058?hl=en) for the browser or file manager that opened the APK. Tap **Install** and revoke that permission afterwards.
3. Open **AIHook 附近**. A locally built debug APK uses a different signing key. If Android reports a conflict, save any data you need, then uninstall the previous build and install this release. Uninstalling deletes local app data.

The release uses a dedicated signing key and the package name `io.aihook.nearby`. Future versions signed with the same key can update this installation in place.

## Join a session

1. Connect the phone and computer to the same trusted Wi-Fi network. Start a Nearby session in AIHook Shell on the computer.
2. Enter a display name on the phone and tap **查找附近的主机** (Find nearby hosts). The scan runs for up to 15 seconds. Select the host and compare all eight characters of the displayed fingerprint with the computer. Only enter the six-digit pairing code if they match.
3. If discovery fails, paste the entire `aihook://join?…` invitation or share it as plain text to AIHook Nearby. Check the fingerprint before joining. Guest Wi-Fi, network isolation and firewalls can block connections.
4. Tap **分享邀请** (Share invite) to open the Android share sheet. Choose Quick Share if available. Invitations contain a session secret. Share only with trusted participants. The session expires 15 minutes after it starts, even if you forward an invitation.

[Android Network Service Discovery](https://developer.android.com/develop/connectivity/wifi/use-nsd) finds AIHook hosts advertising a session on your local network. Quick Share carries the invitation. Calls use the LAN and are limited to participants in the session.

## Calls, agents and privacy

- **Device calls** — Tap **呼叫** (Call) or accept an incoming call. Grant microphone access when prompted. Audio starts on connection. You can reject, mute or end calls. Keep the app in the foreground since switching away ends a call. Headphones help reduce echo.
- **Agents** — Type a question or use [on-device Chinese dictation](https://developer.android.com/reference/android/speech/SpeechRecognizer#createOnDeviceSpeechRecognizer(android.content.Context)) where supported on Android 12 or later. Review the transcript before sending. If the language pack is missing, type instead. Keyboard dictation follows your keyboard provider's data policy. Read-aloud uses an offline Chinese voice where available. Send one question at a time, up to 1,200 UTF-16 code units. The bundled desktop host shares local Ollama models. Check how other hosts handle your data before connecting.
- **Network** — The app connects to the private IPv4 address and port in the invitation. It validates the TLS leaf certificate's dates and full DER SHA-256 fingerprint and rejects redirects. The desktop host relays audio and can read session content. Calls use 16 kHz mono PCM16LE with 40 ms outgoing frames and 20–80 ms incoming frames. Echo cancellation depends on the device.
- **Invitations** — The app does not save invitations or conversations. Clipboard history, the sharing app or recipients can retain copies. Ending the session on the computer invalidates its invitations.

## Build and verify

Use JDK 17, Android SDK 35 and Build Tools 35.0.0. Run these commands from `mobile/android`.

```sh
./gradlew :app:assembleDebug
./checks/run.sh
"$ANDROID_HOME"/build-tools/35.0.0/apksigner verify --verbose app/build/outputs/apk/debug/app-debug.apk
```

This project uses Gradle 8.13 and Android Gradle Plugin 8.11.1. With the dependencies already cached, use `./checks/build-offline.sh` for a debug build. The script uses Python 3 to map cached dependencies into a temporary directory. The [third-party notices](THIRD_PARTY_NOTICES.txt) are bundled in the APK.

`./gradlew :app:assembleRelease` or `./checks/build-offline.sh release` produces `app/build/outputs/apk/release/app-release-unsigned.apk`. To distribute your own build, [sign it with your own key](https://developer.android.com/studio/publish/app-signing) and verify it with [apksigner](https://developer.android.com/tools/apksigner). The release download above is already signed.

The JVM suite runs 36 checks covering private addresses, duplicate parameters, malformed ports, secrets, fingerprints and certificate validation. It generates temporary test certificates and deletes them after the run.

### Local emulator test

Install the repository's Node dependencies and start a test Android emulator with `-no-audio -read-only -no-snapshot`. Replace the example serial with your emulator's serial. The test host listens on loopback and disables discovery broadcasts.

```sh
"$ANDROID_HOME"/platform-tools/adb -s emulator-5578 install -r app/build/outputs/apk/debug/app-debug.apk
node checks/emulator.mjs emulator-5578
```

Confirm the test invitation. Select **离线测试伙伴** to try a fixed echo response. Call **离线设备** to exchange silent audio frames. Use `frames` to inspect the received count, `call` to simulate an incoming call, `hangup` to disconnect, `invite` to reopen the invitation and `exit` to stop the test. This fixture makes no model calls and closes automatically after ten minutes. Real Wi-Fi discovery, Quick Share, speech recognition and acoustic quality require physical-device testing.
