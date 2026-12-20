# AIHook 附近 · iPhone / iPad

[English](README.en.md) · [项目首页](../../README.md) · [附近通话](../../docs/nearby.md)

独立 SwiftUI 客户端，支持 iOS / iPadOS 17 及以上。项目已生成，使用系统框架，无需安装手机端依赖。

## 0.5.0 的语言与安装包

点击右上角的地球图标，可以选择「跟随系统」「简体中文」或「English」。首次启动跟随系统。系统首选语言为中文时使用简体中文，其他语言使用英文。更改后立即生效，重启后保留。界面、已有状态提示、语音输入和朗读会一起切换。自定义设备名、来电方名称、草稿和智能体回复保留原文。录音时切换语言会停止识别，已识别的草稿保留。

iOS 根据系统或系统设置中的应用语言显示权限说明。应用内的语言选择不会改动 iOS 设置、系统分享面板或键盘。

- **AIHook-Nearby-0.5.0-iOS-Project.zip** 包含可用 Xcode 打开的完整工程。解压后打开 `AIHook.xcodeproj`，真机安装需自行签名。
- **AIHook-Nearby-0.5.0-iOS-Simulator.zip** 仅适用于 Mac 上的 iOS 模拟器，无法安装到 iPhone 或 iPad 真机。启动一个 iOS 17 或以上模拟器，从解压后含 `AIHook.app` 的目录运行下方命令。也可以将 `AIHook.app` 拖入模拟器窗口。

```sh
xcrun simctl install booted AIHook.app
xcrun simctl launch booted local.aihook.nearby
```

## 安装和首次连接

1. 用 Xcode 打开 `mobile/ios/AIHook.xcodeproj`，选择 AIHook。装到真机时，在 Signing & Capabilities 选择自己的团队，必要时修改 Bundle Identifier。选择已配对的设备，运行应用。
2. 手机上连接桌面所在的同一 Wi-Fi，在桌面 AIHook 开启附近通话。手机点「搜索 Wi-Fi」并允许本地网络访问，选择已发现的主机，输入六位配对码。也可以点「扫码」扫描桌面二维码、粘贴完整邀请或打开隔空投送收到的邀请。
3. 核对手机与电脑显示的证书指纹末 8 位。确认一致后，填写联系人可以看到的设备名并加入。对不上请取消。请勿把包含配对码的链接或截图发给陌生人。
4. 点击联系人拨出电话，来电可接听或拒绝。设备通话会请求麦克风权限，接通后才传音，支持静音、挂断。通话时请保持前台，进入后台会离开房间。
5. 已加入者可点「隔空投送或分享邀请」，从系统分享面板选择收件人。原始邀请含配对码，自桌面开启时起有效 15 分钟，转发不会延长。接收方需要安装客户端。隔空投送负责传递邀请，联系人来自同一主机。手机不会枚举其他 AirDrop 用户或任意蓝牙设备。
6. 桌面明确共享智能体后，点击智能体即可输入文字。「语音输入」支持普通话和美式英语，只在用户点击后申请麦克风和语音识别权限。再次点击停止，最长 45 秒。结果留在草稿框，核对或编辑后点发送。未启用设备端识别时仍可打字或选择系统键盘听写。系统听写的处理方式取决于自身设置。发送的文字由桌面主机处理。随包的 AIHook Shell 仅允许共享手动选定的本机 Ollama 模型。回答可在本机朗读。

若发现列表为空，可检查是否允许「设置 › 隐私与安全性 › 本地网络」，以及路由器是否允许同网设备互通。若网络屏蔽 Bonjour 多播但允许设备互联，可用二维码或完整链接加入。相机扫码需要设备支持 VisionKit 扫描功能。配对码或指纹失效时请从当前桌面重新获取邀请。

## 数据与权限

- 仅主动搜索时通过 Bonjour 浏览 `_aihook._tcp.`，15 秒结束。只有从邀请或服务 TXT 解析出的 RFC 1918 私网 IPv4 地址可用。主机提供的证书指纹需用户独立核对。
- 每次连接创建独立的临时 URLSession，拒绝重定向，验证目标 IP、端口和叶证书 DER 的完整 SHA-256 后才通过 WSS 加入。不修改系统信任设置。不在本地保存配对码或问答历史。
- 设备音频为单声道 16 kHz PCM S16LE，发送 20 ms 一帧，接收支持 20–80 ms。通过桌面主机中转，主机可接触音频内容。静音暂停发送，挂断、系统音频中断、断开连接或退至后台释放麦克风。
- 应用内语音识别同时检查设备支持并要求本机处理，无法满足时不调用在线识别。语音不会作为音频发送给智能体。每次提问最多 1200 个 UTF-16 单元，整场共享最多 30 次，以桌面策略为准。
- 相关平台说明见 [Apple 本地网络隐私](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy)、[服务器证书校验](https://developer.apple.com/documentation/foundation/performing-manual-server-trust-authentication) 和 [本机语音识别](https://developer.apple.com/documentation/speech/sfspeechrecognitionrequest/requiresondevicerecognition)。

## 回归验证

完整仓库包含桌面主机。请从仓库根目录启动本机回环测试，需先安装本项目的 Node 依赖并有 Xcode 命令行工具。

```sh
node mobile/ios/Regression/run.mjs
```

脚本在 Mac 上用 Swift 编译生产网络、重采样和音频分帧代码，验证 8、16、44.1 和 48 kHz 合成输入转为 16 kHz 的帧长与音量，再启动仅监听 127.0.0.1 且不广播的临时主机。两个 Swift 客户端验证邀请解析、错误指纹拒绝、WSS 加入、联系人、拒绝与接听、双向合成音频帧、挂断及模拟智能体问答。它不访问真实模型或打开麦克风。测试专用地址构造器仅在 macOS 且带 LOCAL_REGRESSION 标志时编译。

独立工程可在 Xcode 中选择 iPhone 模拟器，执行 Product › Test。测试会检查中英权限资源、语音语言、邀请校验、用户输入不被更改，并通过界面操作验证三种语言选项、动态错误提示和重启记忆。可从工程目录运行以下未签名构建检查。

```sh
xcodebuild -project AIHook.xcodeproj -scheme AIHook -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build-for-testing
xcodebuild -project AIHook.xcodeproj -scheme AIHook -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO build
```

设备验收还应使用同网的两台真机，分别核对邀请接收、拒绝错误指纹、双向通话、静音、挂断后麦克风指示消失，以及中英文语音草稿在确认前不会发送。若更改文件列表，可用 XcodeGen 依据 `project.yml` 再生成工程。
