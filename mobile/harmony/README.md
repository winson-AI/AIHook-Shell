# AIHook 附近 · HarmonyOS

简体中文 · [English](README.en.md) · [AIHook Shell v0.5.0](https://github.com/winson-AI/AIHook-Shell/releases/tag/v0.5.0)

[下载 HarmonyOS 工程 ZIP](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.5.0/AIHook-Nearby-0.5.0-HarmonyOS-Project.zip) 后，请在电脑上用 DevEco Studio 为目标设备签名安装。ZIP 中没有证书或可直接安装的 HAP。调试签名仅适用于对应 Profile 授权的设备。参见[华为应用分发说明](https://developer.huawei.com/consumer/cn/doc/App/agc-help-releasefaq-0000001110342644/)。

这是 AIHook Shell v0.5.0 的 ArkTS 和 ArkUI 原生客户端，独立版本为 1.1.0（2），应用包名为 `io.aihook.nearby`。手机或平板需运行 HarmonyOS 6.0.1（API 21）或更高版本。请保持应用在前台，离开应用或断开连接时会释放麦克风。房间服务和可选的本地模型运行在电脑上。

## 语言与语音

页面顶部可选 **跟随系统 / 简体中文 / English**。初次启动跟随系统，所有中文地区设置均显示简体中文，其他语言显示英文。选择后立即切换并保存，重启应用仍有效。应用会保留自定义设备名、邀请信息、提问草稿和模型原文。切换中英文时会停止当前听写或朗读，已有通话继续。桌面图标名称和系统权限说明由系统加载，可能需要重启应用才刷新。

普通话听写和英文听写分别使用本机的 `zh-CN` 和 `en-US` 离线能力。朗读使用同一语种，不会自动翻译回答。语音包可用性取决于设备和系统版本。缺少离线能力时可直接输入文字或阅读回答。应用不会自动下载语音包或改用云端语音服务。

## 构建和安装

1. 安装 DevEco Studio 6.0.1 和 HarmonyOS SDK API 21。解压 ZIP 后，打开同时包含 `AppScope` 和 `entry` 的目录。ZIP 已含空白签名配置。若从 Git 克隆工程，在 `mobile/harmony` 内将 `build-profile.template.json5` 复制为 `build-profile.json5`，保留已有的本机配置。
2. 在设备上启用开发者模式和 USB 调试，用数据线连接电脑并授权调试。进入 DevEco Studio 的 **File → Project Structure → Signing Configs**，登录开发者账号，为当前设备配置[调试 Profile](https://developer.huawei.com/consumer/cn/doc/app/agc-help-add-debugprofile-0000001914423102/)。如果账号无权使用默认包名，请将 `AppScope/app.json5` 的 `bundleName` 改成账号下可用的包名，并同步更新下方启动命令。证书、密钥和签名配置仅保留在本机。
3. 选择 `entry` 和目标设备，点击 **Run**。首次启动后，按下方步骤连接桌面工作台。

也可在已配置 DevEco 工具链和签名的终端中执行以下命令。将 `DEVICE` 替换为已授权的设备标识，确认生成了签名后的 HAP 再安装。

```sh
hvigorw --mode module -p product=default -p module=entry@default -p buildMode=debug assembleHap --no-daemon
hdc list targets -v
hdc -t DEVICE install -r entry/build/default/outputs/default/entry-default-signed.hap
hdc -t DEVICE shell aa start -b io.aihook.nearby -a EntryAbility
```

## 连接与通话

- **USB**　Mac 上启动 AIHook Shell，在「附近通话」选「鸿蒙 USB」。连接一台授权手机，点「开启 USB 发现」。等待电脑显示房间和配对码，再在手机点「查找 USB 主机」。HDC 通过回环端口 4399 提供加密通话端口号和证书指纹，配对码单独输入。已存在的转发会保留。若 HDC 未被找到，可将绝对路径配置到环境变量 `HDC_PATH` 后再启动工作台。
- **Wi-Fi**　手机和电脑连同一可信网络。电脑点「开启附近发现」，手机点「查找附近的主机」。NetworkKit 搜索 `_aihook._tcp`，15 秒内可选择房间。在禁止组播的网络上，可将桌面邀请粘贴到手机。
- **配对**　核对电脑上的证书指纹末 8 位和手机显示的房间名。输入桌面显示的 6 位数字后加入。通过完整邀请打开时配对码已填入。只接受已确认来源的邀请。
- **双向通话**　拨号后等待对端接听，首次使用时允许麦克风。AudioKit 使用 16 kHz 单声道 PCM。静音停止发送，播放仍继续。双方均可挂断。电脑作为受信任的音频中转，通话不具备端到端加密。
- **本机模型**　电脑先扫描并添加本机 Ollama 模型，在开启房间前选择它。手机点「对话 → 普通话听写」，核对可编辑的文本后点「确认发送」。Core Speech Kit 仅使用本机识别和合成，电脑收到确认后的文本，每次独立问答。手机媒体静音时，合成可能完成但没有外放声音，调高音量后点「朗读回答」。若没有离线语音包，仍可打字提问。
- **退出**　手机退出房间，桌面点「关闭 USB 发现」或「关闭附近发现」。房间最长保持 15 分钟。强制退出桌面进程或在清理时拔线可能使 HDC 来不及撤销规则，可用 `hdc -t DEVICE fport ls` 查看[转发状态](https://gitee.com/openharmony/docs/blob/master/zh-cn/application-dev/dfx/hdc.md)。

## 复测

在完整仓库根目录运行 `node --test mobile/harmony/checks/language.test.mjs`（Node.js 22.14+），检查语言选择、翻译覆盖、动态错误和系统文案。真机上分别选择 English 和简体中文，检查设备名、发现按钮、邀请提示及重启后的语言。最后选回「跟随系统」，确认自定义设备名和输入的邀请内容在切换过程中保持不变。

1. 分别检查同网搜索和 USB 发现。配对前核对指纹，配对后应看到桌面和选定模型。断开后重开房间，旧邀请不再有效。
2. 在两端分别拨号，验证拒接、接听、计时、静音和挂断。观察手机发送与播放帧数，再由两人对读短句，分别确认清晰度、回声与延迟。帧计数不能证明听感。
3. 在安静环境里，打开「普通话听写」说出「十七加二十八等于多少」，核对草稿、确认发送，检查本机模型回答和手机朗读。正常对话不需要测试文件。
4. 需要可重复的数字音频测试时，请使用[完整源码仓库](https://github.com/winson-AI/AIHook-Shell/tree/v0.5.0/mobile/harmony/checks)。在 Mac 上从 `mobile/harmony` 运行 `python3 checks/make-sample.py`，再构建调试包。脚本使用本地普通话声音生成 `question.pcm`，保留已有文件。此时空白输入框下会提供「测试音频」和「扬声器与听写自检」。前者把测试 PCM 交给手机的离线识别器，后者经外放与麦克风输入。两者都只填草稿。移除该文件并重建即可隐藏测试选项。工程 ZIP 不含测试音频和生成脚本。
