# AIHook 附近 · Android

[English](README.en.md) · [项目首页](../../README.md) · [v0.5.0 发布页](https://github.com/winson-AI/AIHook-Shell/releases/tag/v0.5.0)

**[下载 Android 通用安装包（APK）](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.5.0/AIHook-Nearby-0.5.0-Android.apk)**　适用于 Android 8.0 及以上。手机端通过局域网连接运行 AIHook Shell 的电脑。

<img src="./screenshots/home.png" width="210" alt="连接首页"> <img src="./screenshots/call.png" width="210" alt="设备通话"> <img src="./screenshots/agent.png" width="210" alt="离线测试问答">

## 安装与升级

1. 用手机打开上面的 APK 下载链接，下载完成后点开文件。安装无需 Android Studio 或 USB 调试。
2. 若系统提示需要权限，仅为打开文件的浏览器或文件管理器[允许安装未知应用](https://support.google.com/android/answer/9457058?hl=zh-Hans)。点击「安装」，完成后可关闭该权限。
3. 打开「AIHook 附近」。若已有自行构建的调试版，签名不同会导致安装冲突。请先保留需要的本地数据，再卸载旧版并安装正式版。卸载会清除应用数据。

使用 v0.4.0 官方 APK 的用户可直接覆盖升级至 v0.5.0。正式版使用应用专用签名，包名为 `io.aihook.nearby`。同一签名的后续版本可直接覆盖升级。

## 切换语言

点击右上角「中 ▾」或「EN ▾」，选择「跟随系统」「简体中文」或「English」。默认跟随系统的首选语言，所有中文地区使用简体中文，其他语言使用英文。选择后立即生效，重启后仍然保留。Android 13 及以上还会同步到[系统应用语言设置](https://developer.android.com/guide/topics/resources/app-languages)。

切换语言时保留当前通话、名称、输入草稿和问答原文。听写和朗读随所选语言切换，需安装对应的离线语音包。

## 第一次连接

1. 让电脑和手机连入同一 Wi-Fi，在桌面端开启附近会话。仅在可信网络使用。
2. 打开手机应用，填入同伴能识别的名称，点击「查找附近的主机」。每次最多查找 15 秒。选择主机后，将 8 位指纹与桌面端逐位比对，再输入 6 位配对码。若不一致，直接返回。
3. 找不到主机时，粘贴完整的 `aihook://join?…` 邀请，或从其他应用打开、以纯文本分享给 AIHook 附近。仍要核对指纹并确认加入。访客 Wi-Fi、AP 隔离或防火墙可能阻止连接。
4. 「分享邀请」会打开系统分享面板。支持 Quick Share 的设备可在面板中选择它。邀请含会话口令，只发给可信同伴。会话自开启起 15 分钟到期，转发不会延长时限。

应用使用 [Android 网络服务发现](https://developer.android.com/develop/connectivity/wifi/use-nsd) 查找开启共享的 AIHook 主机。在线成员包括其他客户端及桌面端共享的 Agent。Quick Share 负责传递邀请，连接依赖局域网。应用不会直接呼叫普通蓝牙耳机、摄像头或电话联系人。

## 通话与隐私

- **设备通话** 点击「呼叫」，或收到来电后接听。应用按需申请麦克风权限，接通后开始传音。支持拒接、静音和挂断。请保持前台，切至后台会自动结束通话。建议佩戴耳机。
- **Agent 对话** 支持文字和 Android 12 及以上设备可用时的[本机听写](https://developer.android.com/reference/android/speech/SpeechRecognizer#createOnDeviceSpeechRecognizer(android.content.Context))。识别结果先写入输入框，确认后才发送。缺少本机语言包时可用键盘，输入法听写的数据处理取决于输入法。开启朗读会选择系统中标为无需网络且与当前语言匹配的语音。每次只发送一个问题，最多 1200 个 UTF-16 码元。随包的 AIHook Shell 仅允许共享本机 Ollama 模型。使用其他兼容主机时请先确认数据去向。
- **网络边界** 只连接邀请中的私网 IPv4 和端口。WebSocket 使用 TLS，验证邀请指定的叶证书有效期和完整 DER SHA-256 指纹，拒绝重定向。语音由桌面端转发，主机可以读取内容。音频帧为 16 kHz 单声道 PCM16LE，发送帧长 40 ms，接收 20–80 ms。回声消除依赖设备支持。
- **邀请** 应用不主动保存邀请和问答。剪贴板、分享来源、系统历史记录或接收人可能保留邀请副本。桌面端结束会话后旧邀请失效。

## 构建与验证

需要 JDK 17、Android SDK 35 和 Build Tools 35.0.0。在本目录运行下列命令。

```sh
./gradlew :app:assembleDebug
./checks/run.sh
"$ANDROID_HOME"/build-tools/35.0.0/apksigner verify --verbose app/build/outputs/apk/debug/app-debug.apk
```

Gradle 包装器为 8.13，AGP 为 8.11.1。若已有完整构建缓存，可用 `./checks/build-offline.sh` 离线构建。该脚本使用 Python 3 在项目构建目录中临时映射本机依赖缓存。许可和来源见 [第三方说明](THIRD_PARTY_NOTICES.txt)，APK 中也包含副本。

`./gradlew :app:assembleRelease` 或 `./checks/build-offline.sh release` 生成 `app/build/outputs/apk/release/app-release-unsigned.apk`。自行分发前请按 [Android 签名指南](https://developer.android.com/studio/publish/app-signing) 使用自己的密钥签名，并用 [apksigner](https://developer.android.com/tools/apksigner) 验证。下载发布页上的 APK 可直接安装。

`checks/run.sh` 运行 36 项 JVM 校验，覆盖私网地址、重复参数、畸形端口、口令、指纹、叶证书不匹配及证书有效期。测试证书在本机临时生成并删除。另验证 8 种系统语言下的 3 种语言偏好，以及中英文资源键和格式参数是否匹配。

### 仅本机的模拟器联调

先准备仓库根目录的 Node 依赖及 Android 模拟器。将示例编号替换为目标模拟器编号。服务仅监听主机回环，不广播。建议以 `-no-audio -read-only -no-snapshot` 启动测试模拟器。

```sh
"$ANDROID_HOME"/platform-tools/adb -s emulator-5578 install -r app/build/outputs/apk/debug/app-debug.apk
python3 checks/language-emulator.py emulator-5578
node checks/emulator.mjs emulator-5578
```

请使用独立测试模拟器。Python 脚本切换每种语言并重启应用验证，最后恢复「跟随系统」。Node 脚本会在模拟器打开测试邀请。确认后，点击「离线测试伙伴」可用固定回显验证问答。呼叫「离线设备」会自动接听并发回静音帧。在终端输入 `frames` 可查看已收帧数，`call` 模拟来电，`hangup` 挂断，`invite` 再次打开邀请，`exit` 退出。脚本不调用模型，十分钟后自动关闭。

v0.5.0 正式包已在 API 36 模拟器覆盖升级 v0.4.0，验证了呼入和呼出时切换语言不断线、草稿和离线回显原文保留。

此前已在临时 Android 36.1 模拟器使用真实本机服务测试深链、入群、Agent 回显、呼入、拒接、接听、静音停发与恢复、挂断、切到后台结束通话及本机听写失败后键盘回退。模拟器未使用真实麦克风。真机 Wi-Fi 发现、Quick Share 收发、中英文语音识别准确度、扬声器及回声表现有待实体设备验证。
