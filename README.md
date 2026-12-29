# AIHook Shell · 通用多智能体协作工作台

[English](README.en.md) · **[下载 v0.19.0 · GitHub Release](https://github.com/winson-AI/AIHook-Shell/releases/tag/v0.19.0)** · [工作流程](#工作流程) · [安装说明](#下载与安装) · [切换语言](#切换语言)

让 **2 到 6 个智能体** 共同完成一项任务。不同服务商、不同账号的智能体可以和本地模型一起提案、讨论和修订。每位成员都有独立审计员，最终方案和审计记录均可导出。

## 观看两分钟宣传片

用户拒绝定位后，旅行助手还能规划路线吗？看六个智能体如何发现并补上设计漏洞。**普通话旁白 · 中文字幕 · 720p**

https://github.com/user-attachments/assets/40b6d4c6-1f78-44b3-b9c6-60689da8b923

[下载 1080p 原片](https://github.com/winson-AI/AIHook-Shell/raw/refs/heads/main/video/AIHook-Shell.mp4) · [下载英文字幕](https://github.com/winson-AI/AIHook-Shell/raw/refs/heads/main/video/AIHook-Shell.en.srt) · [下载中文字幕](https://github.com/winson-AI/AIHook-Shell/raw/refs/heads/main/video/AIHook-Shell.zh-CN.srt) · [章节导览](video/README.md)

## 工作流程

[![输入、协作过程与输出。2 至 6 位智能体协作，审计员交叉复核同一稿件。工程模式下，本地 Qwen4 拟稿并预审 Codex 补丁，编译和测试通过后按需由 Gemini 复核。已解决的审计意见可供下一次任务参考。](docs/workflow.svg)](docs/workflow.svg)

**团队协作**需要所有审计员通过同一份合稿。下次拟稿时，可以选用已解决的审计意见和修订经验。新稿仍须独立审核。

**工程协作**由本地 Qwen4 拟稿、预审和按需纠错，减少云端返工。你确认补丁后，工作台在独立副本中编译和测试。修改多个生产文件、本地预审提出异议或你指定强制复核时，还需 Gemini 交叉审计。[工程配置与用量实测](docs/connectors.md)

## 下载与安装

在电脑上启动工作台即可组织协作。手机端「AIHook 附近」可加入电脑主持的语音通话，也能向电脑上共享的本地模型提问。桌面和手机均支持简体中文与英文。

**升级提示**　v0.19.0 更新桌面工作台。下方五个移动端文件沿用 v0.5.0 的原始文件名和内容，已有该版客户端的用户无需重装。

| 平台 | 下载 v0.19.0 | 安装与启动 |
| --- | --- | --- |
| macOS | [Apple 芯片](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.19.0/AIHook-Shell-0.19.0-macOS-arm64.zip) · [Intel](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.19.0/AIHook-Shell-0.19.0-macOS-x64.zip) | 完整解压，双击 `AIHook.command`。 |
| Windows | [x64](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.19.0/AIHook-Shell-0.19.0-Windows-x64.zip) · [ARM64](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.19.0/AIHook-Shell-0.19.0-Windows-arm64.zip) | 选择「全部解压」，在解压目录双击 `AIHook.cmd`。 |
| Linux（glibc） | [x64](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.19.0/AIHook-Shell-0.19.0-Linux-x64.tar.gz) · [ARM64](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.19.0/AIHook-Shell-0.19.0-Linux-arm64.tar.gz) | 解压后在目录中打开终端，运行 `./AIHook.sh`。 |
| Android 8.0+ | [正式签名通用 APK](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.19.0/AIHook-Nearby-0.5.0-Android.apk) | 在手机打开 APK，按提示安装「AIHook 附近」。旧调试版签名不同，如遇冲突先备份再卸载旧版。[安装与升级](mobile/android/README.md) |
| HarmonyOS 6.0.1+ | [DevEco 工程 ZIP](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.19.0/AIHook-Nearby-0.5.0-HarmonyOS-Project.zip) · [未签名 HAP](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.19.0/AIHook-Nearby-0.5.0-HarmonyOS-unsigned.hap) | **需要签名，无法直接安装。** 解压工程，用 DevEco Studio 为目标手机配置签名并运行。HAP 仅供已有签名环境的开发者使用。[签名与安装](mobile/harmony/README.md) |
| iOS / iPadOS 17+ | [Xcode 工程](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.19.0/AIHook-Nearby-0.5.0-iOS-Project.zip) · [模拟器应用](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.19.0/AIHook-Nearby-0.5.0-iOS-Simulator.zip) | 真机需在 Xcode 签名。模拟器包只适用于 Mac 上的 iOS 模拟器。[安装指南](mobile/ios/README.md) |

[SHA-256 校验清单](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.19.0/SHA256SUMS.txt) · [所有版本与更新说明](https://github.com/winson-AI/AIHook-Shell/releases)

桌面启动器未经 Apple 公证或 Windows 代码签名。首次打开前可用 `shasum -a 256 文件名`（macOS）、`Get-FileHash 文件名`（PowerShell）或 `sha256sum 文件名`（Linux）与校验清单比对。若受系统限制，请参阅 [Apple 的打开应用说明](https://support.apple.com/zh-cn/102445) 或[从源码启动](#从源码启动)。

### 切换语言

首次启动时，桌面工作台跟随浏览器的首选语言，手机端跟随系统语言。中文地区设置显示简体中文，其他语言显示英文。选择会保存在当前浏览器或设备。选择「跟随系统」即可恢复自动切换。

| 客户端 | 语言入口 |
| --- | --- |
| 桌面 | 顶栏的翻译图标，或「设置 → 语言」 |
| Android | 右上角的「中」或「EN」菜单 |
| iPhone / iPad | 右上角的地球图标 |
| HarmonyOS | 页面顶部的语言选项 |

切换语言会立即更新界面，并保留草稿、设备名和消息原文。新任务按提交时的语言生成演示内容和协作指令。已保存的成果和审计记录保留原文。中英文听写与朗读取决于设备上的语音服务和语言包。

### 第一次使用

1. **先启动桌面端。** 便携包自带 Node.js 和已构建的工作台，无需安装开发工具。选择上表中与你的处理器匹配的文件。GitHub 自动生成的 Source code 压缩包需要从源码构建。
2. **打开浏览器。** 启动器会尝试打开[本机工作台](http://127.0.0.1:4387/)。保留终端窗口。点击「回放」即可[体验内置示例](#回放内置示例)，无需账号。
3. **按需连接手机。** 安装「AIHook 附近」可在电脑主持的房间中通话。只想查看进度或留言时，直接通过「设备 → 局域网」扫码打开[浏览器共享页](docs/devices.md)，鸿蒙也可使用。
4. **停止或升级。** 在终端按 Ctrl+C 停止服务。升级时解压到新目录再启动。便携版把记录保存在用户主目录的 `.aihook-shell/`，可用 `AIHOOK_DATA` 指定其他位置。避免两个进程同时使用同一数据目录。

### 按平台选择功能

- 跨平台可用在线 API、A2A、MCP、Skills 和本机 Ollama。直接调用已登录的 CLI 适用于 macOS 和 Linux，已安装桌面应用检测适用于 macOS。
- 附近通话使用临时证书。macOS 使用系统 OpenSSL 和 Bonjour 广播，其他平台请用邀请链接加入。Linux 需在 `/usr/bin/openssl` 提供 OpenSSL 3 或更高版本。Windows 需先把 `AIHOOK_OPENSSL` 设置为受信任的 OpenSSL 3 或更高版本可执行文件的绝对路径。
- 本版在 Apple 芯片 Mac、Android 模拟器、iOS 模拟器及鸿蒙真机上验证了语言切换。Windows、Linux 和 Intel Mac 包尚未在对应系统实机运行。鸿蒙工程已验证可构建，调试签名仅对授权设备生效，详见[华为分发说明](https://developer.huawei.com/consumer/cn/doc/App/agc-help-releasefaq-0000001110342644/)。

## 回放内置示例

出发前突然下雨，旅行助手该怎么改行程？在内置案例里，六个示例成员讨论了备选路线、用户确认和一键撤销。审计员又追问了一句，“如果用户拒绝定位，怎么选出发点？”设计方案由此补上了手动选址。

在工作台点击「回放」查看协作顺序。悬停或聚焦成员可查看谁负责审计，点击成员可阅读提案和审计意见。移动端点击「动态」展开记录。演示使用离线脚本，不调用账号、不分析附件，也不执行技能。工具库中主动发起的 MCP 请求会实际访问指定服务。

<details>
<summary>查看桌面工作台截图</summary>

![AIHook Shell 工作台](docs/workspace.png)

</details>

## 附近通话

在电脑右上角点击电话图标，或打开「设备 → 附近通话」。输入这台电脑的名称，按需选择一个本机 Ollama 模型，点击「开启附近发现」。默认只允许设备通话。

**鸿蒙手机也可以通过 USB 通话。** 用 DevEco Studio 签名安装[原生客户端](mobile/harmony/README.md)，通过数据线连接一台已授权的华为手机。在电脑选「鸿蒙 USB」，点击「开启 USB 发现」。手机点「查找 USB 主机」，核对指纹并输入桌面配对码。此模式无需 Wi-Fi。

1. 让手机与电脑接入同一可信 Wi-Fi。Android 可[安装已签名的通用 APK](mobile/android/README.md)。iPhone、iPad 需用 Xcode 打开 [iOS 工程](mobile/ios/AIHook.xcodeproj)并签名安装。
2. 在手机上打开 AIHook 附近，搜索房间，核对电脑显示的 8 位指纹尾码，输入 6 位配对码。也可以使用邀请链接，iOS 客户端还可直接扫码。可从系统分享菜单经隔空投送或快速分享把邀请交给可信伙伴。
3. 呼叫已加入的设备，对方接听后可双向语音通话。选中智能体后可听写、发送问题和朗读回答。通话由电脑中转，开启后 15 分钟自动断开，也可提前关闭。

[安装、配对和测试说明](docs/nearby.md) · [界面预览](docs/nearby.png)

## 扫描本机并报到

在「智能体 → 扫描本机智能体」点击「扫描并报到」。它按白名单运行已安装命令的版本检查，在 macOS 读取桌面应用版本和运行状态，并从本机 11434 端口读取 Ollama 模型列表。扫描不发推理请求，不自动打开桌面窗口，也不会修复全局安装。

- 「启动成功」说明版本命令正常退出，不表示账号已登录。有直接适配器的 CLI 可点「添加」。被标为「仅检测」的 CLI 若要加入团队，需另接兼容的 API 或 A2A。
- 「本地模型」只列出具有本机权重的候选项，并跳过云端标签及重复运行器。展开一项再点击「报到」，会实际加载模型并请求固定口令。收到约定的回复后才标为「已响应」。大模型可能需要大量内存，请按需选择。
- 在检测结果中添加模型后，以本机 Ollama 原生接口执行协作。选择两个模型即可在不配置云端账号的情况下体验提案和互审。Ollama 扫描结果和连接仅保留在本次服务进程中。
- 按需启动本机服务可运行 `OLLAMA_HOST=127.0.0.1:11434 OLLAMA_NO_CLOUD=1 ollama serve`。如果默认端口已有服务，请勿重复启动。

## 发起一次真实协作

### v0.19.0 实时工作流程

点击顶部「工作流程」。**团队**显示成员分工、审计员、轮次和通过票数。**工程**跟踪本机拟稿、CLI 修改、预审与自动纠错、人工确认、编译测试和交叉审计。**全图**可放大查看完整流程。右上角可切换中英文，任务原文与模型回复保持原语言。

[分工与模型配置](docs/connectors.md#v0190-工作流程配置) · [实测逐次用量](docs/engineering-v0.19.0.csv)

### v0.18.0 从测试提取接口契约

在工程配置中启用 `"autoContracts": true`，工作台从指定的 Node 和浏览器测试中提取相关断言、表格用例、字段与提示文案。发送前可预览来源和行号。Qwen4 在本机预审，发现不一致时最多做一轮受限替换与复查。运行补丁仍须人工确认，编译、测试和按需交叉审计保持生效。

同三题工程首轮通过从 2/3 提至 3/3，已知故障检出均为 7/7。Codex 从 4 次减至 3 次。Gemini 一次请求失败后重试，云端 CLI 共启动 5 次，与上版相同。已计云端用量从 27,229 降至 20,774 token，失败请求用量未知。

在 macOS 或 Linux 源码目录完成依赖安装与构建，启动已安装 `qwen4:latest` 的 Ollama，登录 Codex 和 Gemini CLI 后执行下方命令。打开「智能体 → 扫描本机智能体 → 工程协作」。

```sh
AIHOOK_ENGINEERING_SPEC="$PWD/docs/engineering.example.json" npm start
```

[Engineering guide / 工程接入与实测](docs/connectors.md) · [CSV](docs/engineering-v0.18.0.csv)

### 团队与审计设置

**分级路由。** 工作台进一步精简 Codex 的固定上下文。可在启动工作台的主机上设置 `AIHOOK_CODEX_LIGHT_MODEL` 或 `AIHOOK_GEMINI_LIGHT_MODEL`。启用「分级路由」后，只有初始提案使用对应的轻量模型。未配置的连接使用标准模型。汇总和审计始终使用标准模型。

**增量审计。** 同一审计员连续复核时，若改动可以完整还原且比全文更短，工作台可只传送差异。审计员仍须独立核对整份新稿，重新表决。

**跨重启恢复。** 仅限 Codex 与 Gemini CLI 各一人的纯文本任务，不能含附件或技能。进度以明文保存在本机，断点不保存登录凭据。重启后请核对两个 CLI 的登录账号和原模型配置，再点击「恢复任务」并手动确认。遇到临时限流时须等限制解除。余额或 token 耗尽仍会终止任务。[CLI 上下文与限流恢复](docs/connectors.md#精简-cli-上下文和限流恢复)

**默认按需审计。** 未启用本地预审时，成员独立提案，首位成员汇总。每位审计员在同一次终审中交叉检查提案和合并稿。所有审计员都通过同一稿件，任务才算完成。有异议时只修改合并稿，再交全体复核。若稿件未变，工作台停止重复复核并保留待办意见。

需要逐轮辩论时，可选择完整审计，在「团队编排 → 讨论方式」中安排全员或定向讨论。「首轮回应安排」可预览每份提案由谁回应。

**跨 CLI 增量交接。** 打开历史任务，在确认新任务时附上上次成果，写清这次要改什么。未决意见会单独编号，便于接手的智能体逐项处理。所有终审员对同一稿件逐项确认通过后，这批意见才会结清。

**复核退回的合并稿。** 纯文本实时任务未用附件或技能、且合并稿被终审退回时，打开「审计 → 复核原稿」，可直接复核或选择「按意见修订后复核」。连接按原团队名称匹配，提交前请核对实际接收者。复核另存记录，原历史保留。[协作机制与验证方法](docs/connectors.md#定向讨论与审计)

1. 在「智能体」添加两个或更多连接。可选本机已登录的 Codex、Claude Code、Gemini CLI，或填写 OpenAI 兼容、Anthropic、Gemini API、A2A 连接。保存不产生模型调用。CLI 检测只验证命令能否启动。
2. 选择「配置实时团队」，分配角色，为每位成员指定另一个连接作为审计员。可以使用不参与提案的单独账号审计。建议选择不同服务商以降低同源偏差。首位成员负责汇总。
3. 选择 1 至 3 轮审计，写清目标、边界和验收条件。按 Enter 提交，Shift + Enter 换行。确认接收方、审计方式和预算后才会发出实时请求。
4. 打开「审计」查看每次判定、原文依据和修改意见，点击下载按钮导出审计记录。「成果」支持复制、展开及 Markdown 导出。若达到轮次上限仍有异议，请查看待复核的草稿并核实相关事实。

**控制单次任务的费用**　可分别设置智能体调用次数上限和 token 预算。发送前，工作台根据可见文本估算所需 token，预算不足就停止派发。CLI 内部上下文、生成的回复和并发请求都可能让实际用量超过预算。即使只调用一次，也无法保证费用上限。

一次只运行一个任务，可随时点击停止。任一连接返回可识别的余额或 token 耗尽信号时，工作台会停止该任务、取消本地并行请求，不自动重试或切换账号。它不预查余额，供应商已收到的请求仍可能执行或计费。重要结论仍需人工核实并在真实环境中测试。

## 接入范围

| 能力 | 适用范围 |
| --- | --- |
| 多账号与协议 | 同一服务可添加不同模型或账号。DeepSeek 可走 OpenAI 兼容接口。OpenClaw、Hermes、OpenCode、Pi、OpenHands 等需要自行提供兼容接口或 A2A JSON-RPC 服务。 |
| Skills | 从「工具库」导入 SKILL.md 或填写指令，勾选后作为文本交给实时成员和审计员。最多 6 项，不执行附带脚本。 |
| MCP | 连接 Streamable HTTP，列出工具、查看参数格式、明确批准单次调用，再选择是否将文本结果附加到任务。 |
| 附件与语音 | 支持拖放、粘贴图片、文件选择和录音。最多 6 个附件、总计 9 MiB，文本共限 60000 字符。图片可发至三类模型 API，音视频仅发至 Gemini API。CLI 和 A2A 仅接收文本和媒体元数据。成果以文本输出。 |
| 附近通话 | 鸿蒙、iOS 与 Android 原生客户端发现兼容房间，支持设备间语音及本机智能体问答。 |
| 进度共享 | 可信局域网二维码或 Android USB 转发，浏览器查看进度并留言。iOS 数据线仅支持发现。设备页不提供账号管理或远程执行权限。 |

详细步骤见 [连接器与协议](docs/connectors.md)、[附近通话](docs/nearby.md)、[设备互联](docs/devices.md) 和 [手机布局](docs/mobile.png)。

## 数据与权限

- 桌面工作台只监听本机回环地址。局域网任务进度共享使用独立的明文 HTTP 端口，限时 15 分钟，只在可信网络启用。持有配对链接的人可看到最新任务标题（提示词前 36 字）、成员名及阶段摘要。新任务也会切换到共享页。设备留言仅进入记录，不自动作为模型指令。
- API 密钥仅驻留当前服务进程。已保存的有效审计凭证可在启动时还原 CLI 名称、标识和模型绑定。断点恢复仍需确认。其他连接需在重启后重新添加。本机 CLI 可以读取自己的登录状态和配置，请只使用可信程序。
- 便携版默认使用主目录下的 `.aihook-shell/`，源码启动默认使用项目下的 `.aihook/`，可通过环境变量 `AIHOOK_DATA` 指定。任务、消息、技能及审计记录为本机明文 JSON。附件原文件不单独保存，但文件名及模型引用的内容可能进入记录。用「历史」和「工具库」分别删除记录和技能。
- 真实任务会将输入、选定技能与协作材料发送至所选连接。请勿在任务中粘贴密钥。不同团队可使用不同数据目录。

## 从源码启动

安装 Node.js 22.14 或更高版本后，在终端运行以下命令。

```sh
git clone https://github.com/winson-AI/AIHook-Shell.git
cd AIHook-Shell
npm ci
npm run build
npm start
```

打开[本机工作台](http://127.0.0.1:4387/)。端口冲突时可用 `PORT=4389 npm start`（macOS / Linux）。移动端请查看 [Android](mobile/android/README.md)、[iOS](mobile/ios/README.md) 和 [HarmonyOS](mobile/harmony/README.md) 的构建与签名说明。

### 开发与测试

用 `npm run dev` 启动开发模式。修改前端后用 `npm run build` 重新生成 dist，重启 `npm start` 即可使用。生产模式启动不需 Vite。

- `npm test` 运行服务端单元和集成测试。测试使用临时目录、回环服务和 CLI 替身。
- `npm run build && npm run test:ui` 使用已安装的 Chrome 运行 Playwright 浏览器测试，默认测试端口为 4388。测试使用临时数据目录，不会使用真实模型账号或设备。
- 在 macOS 或 Linux 用 `npm run build && python3 scripts/package-desktop.py` 生成桌面便携包。脚本从 Node.js 官网下载六种运行时并校验 SHA-256，产物位于 `.aihook/release-v0.19.0/assets/`。
- 如需包含源码的本地开发包，先准备 Android 调试 APK，再运行 `npm run build && python3 scripts/package.py`。脚本只收录项目源代码、说明、静态页面、移动端项目、调试 APK 和桌面生产依赖。鸿蒙工程仅附未配置签名的模板，本机调试 HAP、开发证书和自检音频不随包分发。

界面图标包含 [Lobe Icons](https://github.com/lobehub/lobe-icons) 和 [Lucide](https://lucide.dev/)。第三方开源许可见 [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt)。
