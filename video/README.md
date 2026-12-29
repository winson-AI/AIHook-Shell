# AIHook Shell · 一个任务，六种视角

[English](README.en.md) · [AIHook Shell 首页](../README.md) · **[下载 v0.17.0](https://github.com/winson-AI/AIHook-Shell/releases/tag/v0.17.0)**

**播放两分钟宣传片** · 普通话旁白 · 中文字幕 · 720p

https://github.com/user-attachments/assets/40b6d4c6-1f78-44b3-b9c6-60689da8b923

[下载 1080p 原片](https://github.com/winson-AI/AIHook-Shell/raw/refs/heads/main/video/AIHook-Shell.mp4) · [中文字幕](AIHook-Shell.zh-CN.srt) · [English subtitles](AIHook-Shell.en.srt)

原片采用 1080p 横屏、普通话合成旁白和原创电子配乐。画面自带简体中文字幕。可选英文字幕轨，也可以单独下载 SRT 文件。支持章节的播放器可以直接跳转到各个片段。

| 时间 | 看点 |
| --- | --- |
| 00:00 | 六个智能体接到同一个旅行助手设计任务 |
| 00:10 | 打开旅行助手演示，明确可随时调整行程的目标 |
| 00:20 | 在团队编排中指定角色和审计员 |
| 00:30 | 下雨后如何改行程，如何撤销 |
| 00:40 | 审计员发现拒绝定位后无法继续规划 |
| 00:50 | 补上手动选址，提交复核 |
| 01:00 | 查看完整方案，导出审计记录 |
| 01:10 | 连接本机命令行、模型服务和 Ollama |
| 01:20 | 使用 Skills、MCP 和 A2A |
| 01:30 | 手机加入附近通话，鸿蒙通过 USB 配对 |
| 01:40 | 华为手机离线识别合成测试语音，本地 Qwen 回答 |
| 01:50 | 获取项目并回放示例 |

## 怎样复现

从[项目首页](../README.md)的启动步骤开始，点击工作台上的「回放」。旅行助手使用内置演示脚本。片中地图和改线流程是对提案的可视化说明。演示成员的名称不代表已经登录相应服务。

手机一段根据真实 USB 配对和本地问答结果制作。鸿蒙客户端离线识别预制的普通话音频，确认后将文字发给本地 Qwen3.5 9B。片中对话图形展示的是测试结果。真机自检方法见[鸿蒙客户端说明](../mobile/harmony/README.md)。

## 制作

工作台画面取自 AIHook Shell，手机界面使用项目内的 Android 示例图。旁白用 MeloTTS 在本地合成，配乐由程序原创合成。图标来源与授权见[第三方声明](../THIRD_PARTY_NOTICES.txt)。
