# 附近通话

[English](nearby.en.md) · [项目首页](../README.md) · [v0.14.0 发布页](https://github.com/winson-AI/AIHook-Shell/releases/tag/v0.14.0)

![桌面开启附近发现](nearby.png)

附近通话让鸿蒙手机、iPhone、iPad、Android 手机、桌面和兼容设备在同一局域网里建立联系。电脑上的 AIHook Shell 主持房间、转发语音，可选接入一个本机智能体。两台手机也可互相呼叫，通话期间需保持电脑服务运行。

## 安装与第一次通话

桌面工作台 v0.14.0 沿用 v0.5.0 的移动端文件。已安装该版客户端的用户无需重装。

1. **在手机上安装客户端。** Android 8.0 及以上可[下载 APK](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.14.0/AIHook-Nearby-0.5.0-Android.apk)，按 [Android 安装指南](../mobile/android/README.md)安装。iOS / iPadOS 17 及以上需用 Xcode 打开 [AIHook.xcodeproj](../mobile/ios/AIHook.xcodeproj)，在 Signing & Capabilities 选择自己的开发团队，选中设备后运行。鸿蒙 6.0.1 及以上需按[原生客户端安装指南](../mobile/harmony/README.md)在 DevEco Studio 中为目标设备签名安装。请仅安装来自可信来源的包。
2. **在电脑上开启房间。** 按[桌面端安装说明](../README.md)启动工作台。点击右上角电话图标，设置设备名。想与本机模型问答时，先从「智能体」扫描并添加 Ollama 模型，再在这里选择它。点击「开启附近发现」，在系统询问时允许本地网络访问。
3. **发现与配对。** 手机与电脑连接同一可信 Wi-Fi，在手机端开始搜索。选择与电脑上同名的 AIHook 房间，核对证书指纹末 8 位，输入桌面的 6 位配对码。发现阶段不会列出成员，配对完成才显示可呼叫对象。每个浏览器标签页是独立成员。
4. **邀请同伴。** 可以复制邀请链接，iOS 还支持应用内扫码。分享时从系统菜单选用可用的 [AirDrop](https://support.apple.com/en-us/119857) 或 [Quick Share](https://support.google.com/android/answer/9286773)。接收端若没有自动唤起应用，请复制完整的 `aihook://join?…` 并在客户端粘贴。邀请包含配对码和证书指纹，收到链接的同网设备可以加入和转发，请保护剪贴板和截图。系统分享不会提供通讯录或 AirDrop 附近人员名单。
5. **发起通话。** 点击设备旁的呼叫，对方接听并授权麦克风后可双向说话。可以静音或挂断。30 秒无人接听将取消。手机通话期间保持应用前台。桌面关闭正在通话的弹窗会挂断，关闭待机窗口仍可接听。
6. **结束共享。** 电脑点击「关闭附近发现」，所有成员断开，旧邀请失效。每个房间从开启算起最多 15 分钟，到时会结束进行中的通话。再次开启会生成新的邀请。

[Android 界面与安装](../mobile/android/README.md) · [iOS 签名与运行](../mobile/ios/README.md) · [鸿蒙签名与运行](../mobile/harmony/README.md)

## 用 USB 连接鸿蒙真机

![桌面开启鸿蒙 USB 发现](harmony-usb.png)

1. 在 Mac 上安装 DevEco Studio。用数据线连接一台已允许这台电脑调试的华为手机。在「附近通话」选「鸿蒙 USB」，按需选择本机模型，再点「开启 USB 发现」。首次建立 HDC 连接可能需要数十秒。
2. 打开手机上的「AIHook 附近」，点「查找 USB 主机」。核对指纹末 8 位，填写 6 位配对码。也可在手机上粘贴桌面端复制的 USB 邀请。每次重开房间都要重新配对。
3. 退出时在电脑点「关闭 USB 发现」。电脑只监听回环地址，通过 HDC 反向转发发现端口和本场加密通话端口。USB 模式不发布局域网广播，也不会开启工作台管理端口的转发。

## 与模型说话

房间默认不开放任何模型。选择一个本机 Ollama 模型后，配对成员可以呼叫它，用文字或听写提问，核对文字后发送，再用朗读功能听回复。智能体采用逐次问答，每次只接收本条问题，没有任务记录、附件、工具或账户访问权限。手机与智能体通过语音转文字和语音合成交互，设备之间则传输实时语音。在装有对应中英文语音包且支持设备端识别的手机上，使用应用内语音输入即可生成可编辑的草稿。鸿蒙客户端使用 Core Speech Kit 的本机中英文听写和朗读。iOS 检查[本机识别能力](https://developer.apple.com/documentation/speech/sfspeechrecognizer/supportsondevicerecognition)，Android 12 及以上检查[本机语音识别服务](https://developer.android.com/reference/android/speech/SpeechRecognizer#createOnDeviceSpeechRecognizer(android.content.Context))。服务不可用时，仍可直接打字或使用键盘听写。系统键盘听写的处理方式取决于输入法设置。

同一房间共限 30 个问题，每题最多 1200 字。模型同时服务一通对话。工作台有协作任务、扫描或报到正在运行时，请稍后提问。首次加载大型模型可能需要等待。出现可识别的余额或 token 耗尽提示时停止调用，不自动换账号。

## 连接范围和排错

- **发现列表为空。** 在 macOS 开启后通过 Bonjour 发布 `_aihook._tcp.`，iOS 使用 [NetServiceBrowser](https://developer.apple.com/documentation/foundation/netservicebrowser)，Android 使用[网络服务发现](https://developer.android.com/develop/connectivity/wifi/use-nsd)。检查本地网络权限、防火墙和 Wi-Fi 的访客隔离。若组播受限，尝试扫码或粘贴邀请。Wi-Fi 模式需要私有 IPv4 网卡。macOS 使用系统 `/usr/bin/openssl`，Linux 默认使用同路径下的 OpenSSL 3 或更高版本。Windows 需在启动前将 `AIHOOK_OPENSSL` 设置为受信任的 OpenSSL 3 或更高版本可执行文件的本地绝对路径。无 Bonjour 发布时仍可使用链接加入。
- **看到邀请但无法连接。** 确认双方在同一子网、电脑服务保持运行、邀请仍有效。换网后重新建房。指纹不符时停止加入，直接从可信桌面重新获取邀请。系统分享只负责传递邀请，通话仍需同网可达。
- **没有声音。** 检查输入输出设备、静音、手机麦克风权限和系统语音包。桌面请从 `http://127.0.0.1:4387/` 打开，浏览器[麦克风访问](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)需要安全上下文。任务进度页不提供语音通话。
- **支持的设备。** 设备或智能音箱需要实现下面的协议，或运行配套客户端。该功能不会枚举任意蓝牙外设、扫描未知网络服务或调用普通电话号码。

## 数据流与兼容协议

Wi-Fi 模式在选中的局域网接口上开启临时 WSS 端口，鸿蒙 USB 模式将其限制在回环地址。电脑另在回环地址上打开桌面通话端口。手机通过临时 TLS 证书的 SHA-256 指纹校验电脑。通话由电脑解密并转发，不提供端到端加密。AIHook 服务不保存录音或问答记录，配对成员能看到其他成员自行填写的名字，名字无法证明身份。建议仅在可信网络与可信设备使用。

- DNS-SD TXT 包含 `addr` 和 `fp`。邀请内的 host、port、fp 与 pin 分别表示私网 IPv4、端口、叶证书 DER 的 SHA-256 十六进制指纹与配对码。先从独立可信渠道确认指纹，再发送配对码。每房间最多 10 个成员，包括桌面与可选智能体。
- 连接 `wss://<host>:<port>/nearby`，7 秒内发送 `{"type":"join","name":"手机","pin":"六位数字"}`。服务器返回 welcome 和 peers，成员包含 id、name、kind。配对码失败次数受到限制。
- 发送 `{"type":"call","to":"成员 ID"}`。呼叫方收到 ringing，接收方收到 incoming，可发送 accept 或 reject。双方收到 connected 后方可双向发送二进制音频。任一端发送 hangup 结束，收到 ended 或断开时释放麦克风。
- 音频为 16 kHz 单声道有符号 16 位小端 PCM，每帧 20 至 80 ms，推荐 640 字节。智能体会自动接通，只接收 `{"type":"ask","text":"问题"}`，返回 answer 的 text。错误通过 error 的 message 返回。

## 回归

运行 `npm test` 和 `npm run build && npm run test:ui`。前者覆盖证书、配对限制、拒接、接听、双向音频、问答、断线和过期，后者在两个 Chrome 页面使用合成音频检查授权时序、静音与挂断释放。macOS 可执行 `AIHOOK_TEST_BONJOUR=local node --test server/nearby.test.mjs` 验证仅本机可见的服务发现。移动端的验证步骤见各自项目。
