# AIHook 附近 · Android

适用于 Android 8.0 及以上。按下文的「构建与验证」步骤生成调试 APK，用于本地试用。

<img src="./screenshots/home.png" width="210" alt="连接首页"> <img src="./screenshots/call.png" width="210" alt="设备通话"> <img src="./screenshots/agent.png" width="210" alt="离线测试问答">

## 第一次连接

1. 让电脑和手机连入同一 Wi-Fi，在桌面端开启附近会话。仅在可信网络使用。
2. 打开手机应用，填入同伴能识别的名称，点击「查找附近的主机」。每次最多查找 15 秒。选择主机后，将 8 位指纹与桌面端逐位比对，再输入 6 位配对码。若不一致，直接返回。
3. 找不到主机时，粘贴完整的 `aihook://join?…` 邀请，或从其他应用打开、以纯文本分享给 AIHook 附近。仍要核对指纹并确认加入。访客 Wi-Fi、AP 隔离或防火墙可能阻止连接。
4. 「分享邀请」会打开系统分享面板。支持 Quick Share 的设备可在面板中选择它。邀请含会话口令，只发给可信同伴。会话自开启起 15 分钟到期，转发不会延长时限。

应用使用 [Android 网络服务发现](https://developer.android.com/develop/connectivity/wifi/use-nsd) 查找开启共享的 AIHook 主机。在线成员包括其他客户端及桌面端共享的 Agent。Quick Share 负责传递邀请，连接依赖局域网。应用不会直接呼叫普通蓝牙耳机、摄像头或电话联系人。

## 通话与隐私

- **设备通话** 点击「呼叫」，或收到来电后接听。应用按需申请麦克风权限，接通后开始传音。支持拒接、静音和挂断。请保持前台，切至后台会自动结束通话。建议佩戴耳机。
- **Agent 对话** 支持文字和 Android 12 及以上设备可用时的[本机中文听写](https://developer.android.com/reference/android/speech/SpeechRecognizer#createOnDeviceSpeechRecognizer(android.content.Context))。识别结果先写入输入框，确认后才发送。缺少本机语言包时可用键盘，输入法听写的数据处理取决于输入法。开启朗读会选择系统中标为无需网络的中文语音。每次只发送一个问题，最多 1200 个 UTF-16 码元。随包的 AIHook Shell 仅允许共享本机 Ollama 模型。使用其他兼容主机时请先确认数据去向。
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

`checks/run.sh` 运行 36 项 JVM 校验，覆盖私网地址、重复参数、畸形端口、口令、指纹、叶证书不匹配及证书有效期。测试证书在本机临时生成并删除。

### 仅本机的模拟器联调

先准备仓库根目录的 Node 依赖及 Android 模拟器。将示例编号替换为目标模拟器编号。服务仅监听主机回环，不广播。建议以 `-no-audio -read-only -no-snapshot` 启动测试模拟器。

```sh
"$ANDROID_HOME"/platform-tools/adb -s emulator-5578 install -r app/build/outputs/apk/debug/app-debug.apk
node checks/emulator.mjs emulator-5578
```

脚本会在模拟器打开测试邀请。确认后，点击「离线测试伙伴」可用固定回显验证问答。呼叫「离线设备」会自动接听并发回静音帧。在终端输入 `frames` 可查看已收帧数，`call` 模拟来电，`hangup` 挂断，`invite` 再次打开邀请，`exit` 退出。脚本不调用模型，十分钟后自动关闭。

已在临时 Android 36.1 模拟器使用真实本机服务测试深链、入群、Agent 回显、呼入、拒接、接听、静音停发与恢复、挂断、切到后台结束通话及本机听写失败后键盘回退。模拟器未使用真实麦克风。真机 Wi-Fi 发现、Quick Share 收发、中文语音识别准确度、扬声器及回声表现有待实体设备验证。
