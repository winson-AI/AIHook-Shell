# 接入模型、Agent 和 MCP 工具

[English](connectors.en.md)

先选择可信的服务，按下表填写地址、模型和密钥。每个账号单独建一条连接，名称可写明所属团队或用途。兼容服务和本地代理使用各自文档给出的基础路径。例如，本机提供 Chat Completions 的代理可填写 `http://127.0.0.1:11434/v1`，模型填代理已安装的模型 ID。

| 连接 | 服务地址示例 | 模型或协议选项 | 实际请求 |
| --- | --- | --- | --- |
| [OpenAI 兼容](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) | `https://api.openai.com/v1` | 有使用权限的 Chat Completions 模型 ID | 在地址后追加 `/chat/completions`，使用 Bearer 密钥 |
| [Anthropic](https://platform.claude.com/docs/en/api/messages/create) | `https://api.anthropic.com/v1` | Claude 模型 ID | 追加 `/messages`，使用 `x-api-key` 和 [2023-06-01 API 版本](https://platform.claude.com/docs/en/api/versioning) |
| [Gemini](https://ai.google.dev/api/generate-content) | `https://generativelanguage.googleapis.com/v1beta` | Gemini 模型 ID，可带 `models/` 前缀 | 追加 `/models/{模型}:generateContent`，使用 `x-goog-api-key` |
| A2A | 目标 Agent 公布的 JSON-RPC 完整地址 | `0.3` 或 `1.0`，留空按 `0.3` 处理 | 直接 POST，可选 Bearer 密钥 |
| MCP | MCP 服务公布的 Streamable HTTP 完整地址，例如 `http://127.0.0.1:3000/mcp` | 无需模型 | 直接 POST，可选 Bearer 密钥 |

远程地址使用 HTTPS。HTTP 仅允许 `localhost`、`127.0.0.1` 和 `[::1]`。地址不得包含用户名、密码、查询参数或片段。网关拒绝重定向。密钥通过请求头传给目标服务，请在保存和调用前核对域名。避免将密钥、其他账号的私密信息或未授权资料放入任务、附件、技能和工具参数。

## 各方收到哪些资料

实时任务可把任务目标、所选技能、文本附件、其他成员的提案和审计意见发给参与者及审计员。技能以文本指令传入，网关不从技能文件执行脚本。A2A 将角色说明和任务文本合并为一条用户消息，目标 Agent 对这些指令的遵守程度取决于它的实现。

网关提供下列二进制输入能力，具体还取决于所选模型和界面的上传限制。

- OpenAI 兼容、Anthropic 和 Gemini 支持 PNG、JPEG、WebP 的内嵌数据。各自采用 [Chat 图片消息](https://developers.openai.com/api/docs/guides/images-vision)、[Claude 图片内容块](https://platform.claude.com/docs/en/build-with-claude/vision) 和 [Gemini 图片输入](https://ai.google.dev/gemini-api/docs/image-understanding)。
- Gemini 还可接收 [音频](https://ai.google.dev/gemini-api/docs/audio) 和 [视频](https://ai.google.dev/gemini-api/docs/video-understanding)。网关识别 MP3、WAV、OGG、FLAC、AAC、MP4、WebM、QuickTime 类型。
- A2A 仅接收文本。不支持某类二进制附件的连接会省略该附件的原始数据，可能仅看到文件名和类型。需要交叉审计媒体时，建议一并提供文字摘要或转录。
- 所有模型连接仅返回文本。网关不处理回复中的函数调用、代码执行请求或媒体生成结果。

## A2A 的适用范围

选择服务端支持的 JSON-RPC 版本，填写该版本的接口 URL。Agent Card 的 JSON 文件地址不能接收任务。

- [A2A 0.3](https://a2a-protocol.org/v0.3.0/specification/) 使用 `message/send`，必要时用 `tasks/get` 轮询。
- [A2A 1.0](https://a2a-protocol.org/latest/specification/) 使用 `SendMessage` 和 `GetTask`，按该版本的消息和任务封装解析。
- 每轮请求新建消息，优先读取直接回复或已完成任务中的文本产物，其次读取完成状态消息。等待输入、认证、失败或取消的任务均不能作为已完成结果。
- 当前未实现卡片发现、多租户参数、长上下文续接、推送订阅或远端撤销。切换协议前先检查上一次远端任务状态，以免重复创建任务。

## MCP 的适用范围

每次列举或调用工具均执行独立的 [MCP 初始化](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle)。客户端优先请求 `2025-11-25`，也接受服务端协商到 `2025-06-18` 或 `2025-03-26`。支持 [Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) 的 JSON 与 SSE 响应，保留会话标识，并在操作结束后尝试关闭会话。

- [工具列表和调用](https://modelcontextprotocol.io/specification/2025-11-25/server/tools) 使用 `tools/list` 和 `tools/call`。工具列表最多读取 20 页。参数需为 JSON 对象，按所选工具的 `inputSchema` 填写。
- 仅在确认工具来源、权限、参数和可能的写入操作后执行。工具返回的文本和结构化数据均应按外部资料处理。网关不自动重放失败的工具调用。
- 当前不支持 stdio、旧版独立 SSE 地址、OAuth 登录流程、服务端反向调用、资源浏览或二进制工具结果展示。

## 排错与验证

模型和 A2A 单次调用限时 120 秒，MCP 单次操作限时 60 秒。每个 HTTP 请求体最多 20 MiB，一次操作累计读取的响应体最多 1 MiB，单条文本最多 65,536 个 UTF-16 代码单元。系统收到取消指令后中止本地等待和传输。已抵达远端的任务仍可能执行或计费，尤其是具有写入效果的工具，重新执行前先在服务端确认状态。

- HTTP 401 或 403 通常需要核对密钥、账号权限和服务地址。HTTP 404 时检查基础路径和接口类型，特别是是否重复填写了模型接口后缀。
- JSON-RPC 错误时检查 A2A 协议版本、MCP 工具名和参数格式。网关不向界面转发远端错误正文，以降低凭据或任务内容泄露的风险。
- 本地运行 `node --test server/gateway.test.mjs` 可验证请求结构、响应解析、异常处理和取消。测试使用临时回环 HTTP 服务，不连接真实账号。验证某个真实部署仍需使用其授权账号和已知结果的小任务。

## 本地 CLI

macOS 和 Linux 上可使用已安装的 `codex`、`claude` 或 `gemini`。先在本机终端配置对应 CLI 并登录，再从同一环境启动工作台。选择本地 CLI 类型并指定程序。每种程序沿用其进程环境和现有账号，重复创建同一程序的连接不会隔离账号。需要为同一提供商切换不同账号时，可以建立多条独立 API 连接。

检测只在临时目录执行固定的 `--version`，最多等待 5 秒。检测成功表示程序能正常输出版本，无法证明登录、可用额度、模型权限或较新选项的兼容性。实际调用依赖以下非交互模式和选项。

| CLI | 使用的模式 | 约束 |
| --- | --- | --- |
| [Codex](https://developers.openai.com/codex/noninteractive/) | `exec` 的临时只读会话 | 跳过用户配置，关闭子 Agent、Shell、应用、钩子、本地图片查看和网页搜索。见 [Codex 配置参考](https://developers.openai.com/codex/config-reference/)。 |
| [Claude Code](https://code.claude.com/docs/en/cli-reference) | `-p` 的 JSON 输出 | 关闭内置工具、MCP、斜杠命令、钩子和会话保存，传入空设置来源。为复用既有登录，不启用 [bare 模式](https://code.claude.com/docs/en/headless)。 |
| [Gemini CLI](https://geminicli.com/docs/cli/headless/) | `--approval-mode plan` 的 JSON 输出 | 仅本次信任新建的私有临时工作目录，写入[临时配置](https://geminicli.com/docs/reference/configuration/)以关闭钩子、扩展、MCP 和技能，并加载[拒绝工具调用的策略](https://geminicli.com/docs/reference/policy-engine/)。 |

工作台通过系统 PATH 查找固定程序，排除相对路径和 npm 项目的 `.bin` 目录。它不启动 Shell 来解释任务，不接受用户提供的可执行路径或附加命令选项。技能和任务文本从标准输入传入，不传原始二进制附件。Gemini 输入中的 `@` 会转义为 `\u0040`，以免触发本地文件引用。每次调用限时 120 秒，标准输入与合计输出各限 1 MiB，最终文本最多 65,536 个 UTF-16 代码单元。取消或超时会终止这一调用所在的进程组。临时目录在调用结束后清理。

上述选项限制本地 CLI 的行为，无法提供完整的操作系统级隔离。只应接入自己信任的 CLI 和配置。程序仍以当前用户身份运行，可能使用个人登录、全局上下文或管理员策略，写入自身缓存或日志，并向提供商发送文本。命令模式或政策冲突可能导致请求失败，工作台不会自动放宽权限重试。用户工程不作为工作目录。CLI 的诊断输出不会写入任务记录。

运行 `node --test server/cli.test.mjs` 可用临时替身程序验证命令参数、凭据环境、输入传递、异常输出、取消和清理。该测试不会把任务发送给实际安装的 CLI。

## 余额或 token 耗尽时

工作台收到 HTTP 402、明确的计费错误码（如 `insufficient_quota`、`insufficient_balance`）或可识别的独立耗尽提示后，会停止本次协作并取消本地并行请求。不会自动重试、换账号或转入演示。命令行连接会终止本次调用的进程组。已提交到远端的工作仍可能继续执行。

工作台依据连接返回的信号判断，不主动查询账户余额。普通的 token 用量讨论、上下文截断和单独的 HTTP 429 不视作余额耗尽。其他请求错误仍按原有失败流程停止任务。

## 本机扫描与原生 Ollama

扫描服务检查固定的命令名称，运行参数只包含 `--version`。对 Claude Code 和 OpenCode 的 npm 启动占位文件，会尝试使用同一安装目录中、与声明版本及平台匹配的原生程序。版本探测不向浏览器发送原始日志，扫描结果随服务退出而清除。Pi 等失效的启动链接会显示为启动失败。

「扫描本机智能体」列出的模型来自固定地址 `127.0.0.1:11434` 的 [Ollama 模型列表](https://docs.ollama.com/api/tags)。通过扫描页添加的连接使用 [原生聊天接口](https://docs.ollama.com/api/chat)，每次请求核对模型名称与摘要。审计时请求结构化判定，仍须通过相同的证据检查。默认使用较短的推理设置，GPT-OSS 使用 low，其他模型设置 think 为 false。不同模型的可用选项见 [Ollama 推理控制](https://docs.ollama.com/capabilities/thinking)。通过原有「Ollama」预设手工输入 /v1 则继续使用 OpenAI 兼容协议。
