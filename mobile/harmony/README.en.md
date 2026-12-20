# AIHook Nearby for HarmonyOS

[简体中文](README.md) · English · [AIHook Shell v0.5.0](https://github.com/winson-AI/AIHook-Shell/releases/tag/v0.5.0)

[Download the HarmonyOS project ZIP](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.5.0/AIHook-Nearby-0.5.0-HarmonyOS-Project.zip). **Installation requires DevEco Studio and a signing profile for your device.** The ZIP contains the native project with an empty signing configuration. It includes no certificate or pre-signed HAP. A debug build runs only on devices authorized by its profile. See [Huawei’s distribution FAQ](https://developer.huawei.com/consumer/cn/doc/App/agc-help-releasefaq-0000001110342644/).

The ArkTS and ArkUI client bundled with AIHook Shell v0.5.0 has its own version, 1.1.0 (2), and bundle name, `io.aihook.nearby`. It targets phones and tablets with HarmonyOS 6.0.1 (API 21) or newer. The desktop hosts the room and optional local model. Keep the mobile app in the foreground. Leaving the app disconnects the call and releases the microphone.

## Choose your language

Use **System / 简体中文 / English** at the top of any screen. The default, System, uses Simplified Chinese for all Chinese locales and English for other locales. Changes take effect immediately and persist after relaunch. Switching languages stops any active dictation or read-aloud session. Calls stay connected. Custom names, invitations, drafts and model replies stay in their original form. System labels such as the app name or microphone permission explanation can refresh on the next launch.

The app requests offline English (`en-US`) or Mandarin (`zh-CN`) for dictation and read-aloud according to the selected language. Voice availability depends on the device and OS. If a voice pack is unavailable, type a question and read the reply on screen. The app never downloads a voice pack automatically or switches to a cloud speech service.

## Install on your device

1. Install DevEco Studio 6.0.1 with HarmonyOS SDK API 21. Extract the ZIP and open the folder containing both `AppScope` and `entry`. The ZIP includes `build-profile.json5`. If you cloned the repository, work in `mobile/harmony` and copy `build-profile.template.json5` to `build-profile.json5` only if the latter is missing.
2. Enable developer mode and USB debugging on your phone or tablet. Connect it by USB and approve the computer. In DevEco Studio, open **File → Project Structure → Signing Configs**, sign in with your developer account and configure a [debug profile](https://developer.huawei.com/consumer/cn/doc/app/agc-help-add-debugprofile-0000001914423102/) for that device. If your account cannot use the default bundle name, change `bundleName` in `AppScope/app.json5` to one you control. Use that same name in the launch command below. Keep the signing configuration, certificates and keys private.
3. Select the `entry` module, choose your device and click **Run**. Once the app opens, follow the connection steps below.

If your shell already has the DevEco tools on its path and signing is configured, you can also run these commands from the project directory. Replace `DEVICE` with the authorized target and confirm that the signed HAP exists before installing it.

```sh
hvigorw --mode module -p product=default -p module=entry@default -p buildMode=debug assembleHap --no-daemon
hdc list targets -v
hdc -t DEVICE install -r entry/build/default/outputs/default/entry-default-signed.hap
hdc -t DEVICE shell aa start -b io.aihook.nearby -a EntryAbility
```

## Connect and call

Start AIHook Shell on the desktop and open Nearby Calls (附近通话). To talk to a model, first scan for and add a local Ollama model, then select it before opening the room.

- **USB on a Mac** — Connect one authorized device. Choose HarmonyOS USB (鸿蒙 USB) on the desktop and start USB discovery (开启 USB 发现). Once the room and pairing code appear, tap Find USB host (查找 USB 主机) on the device. HDC uses loopback port 4399 to share the call endpoint and certificate fingerprint. You enter the code separately. Existing forwarding rules stay in place. If HDC cannot be found, set `HDC_PATH` to its executable path before starting AIHook Shell.
- **Wi-Fi** — Join the same trusted network. Start nearby discovery (开启附近发现) on the desktop. On the device, tap Find nearby hosts (查找附近的主机) and choose the room. NetworkKit searches for `_aihook._tcp` for 15 seconds. If the network blocks multicast, paste the invitation from the desktop.
- **Pair** — Check the room name and compare the last eight characters of the certificate fingerprint on both screens. Enter the six-digit code from the desktop and tap Join (指纹一致，加入房间). A full invitation already contains this code. Share it privately and accept invitations only from trusted hosts.
- **Call a device** — Tap Call (呼叫), wait for the other person to answer and grant microphone access when prompted. AudioKit uses 16 kHz mono PCM. Muting stops transmission while incoming audio continues. Either party can hang up. The trusted desktop relays audio and can access it. Calls have no end-to-end encryption.
- **Ask the local model** — Tap Chat and then Dictate in English. In Simplified Chinese, use 对话 and 普通话听写. Review the transcript and tap Send (确认发送). Core Speech Kit handles speech recognition and synthesis locally. The desktop receives the confirmed text and treats each question independently. If the device is muted, increase media volume and tap Read reply aloud (朗读回答). If offline speech is unavailable, type your question instead.
- **Disconnect** — Leave the room on the device and stop discovery on the desktop. Room lifetime is limited to 15 minutes. If you unplug the cable or force-quit the desktop during cleanup, check [HDC forwarding rules](https://gitee.com/openharmony/docs/blob/master/zh-cn/application-dev/dfx/hdc.md) with `hdc -t DEVICE fport ls`.

## Verify the connection

From the full repository root, run `node --test mobile/harmony/checks/language.test.mjs` with Node.js 22.14+ to check language selection, label coverage, dynamic errors and system resources. On the phone, switch between English and Simplified Chinese. Check the device name, discovery buttons and invitation text before and after relaunch. Return to System. Custom names and pasted invitations should survive language changes.

1. Try Wi-Fi and USB independently. After pairing, check that the desktop and any selected model appear. Close the room and open another. The previous invitation should expire.
2. Call from each endpoint. Check decline, answer, duration, mute and hang-up. Watch the playback and transmission frame counts, then speak in both directions to check clarity, echo and latency.
3. In a quiet room, dictate “What is seventeen plus twenty-eight?”, check the draft and send it. Verify that the model answers 45 and the phone reads it aloud.
4. For optional audio tests, use the [full source checkout](https://github.com/winson-AI/AIHook-Shell/tree/v0.5.0/mobile/harmony/checks) on a Mac. Run `python3 checks/make-sample.py` from `mobile/harmony`, then rebuild in debug mode. The script synthesizes `question.pcm` locally and leaves any existing file intact. With an empty draft in Simplified Chinese, Test audio (测试音频) feeds the Mandarin file to offline recognition. Speaker test (扬声器与听写自检) uses the speaker and microphone. Both produce a draft for review. Remove the file and rebuild to hide these controls. The project ZIP excludes the script and test audio.
