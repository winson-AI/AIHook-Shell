# AIHook Shell · A general-purpose workbench for AI agents

[简体中文](README.md) · **[Download v0.12.0 on GitHub Releases](https://github.com/winson-AI/AIHook-Shell/releases/tag/v0.12.0)** · [Installation](#download-and-install) · [Choose a language](#choose-a-language)

Give **two to six agents** the same task. Combine local models with agents from different providers and accounts. Each agent gets its own reviewer. Compare proposals, follow revisions and export the final plan with its review history.

## Watch the two-minute demo

Can a travel assistant plan a route without location access? Watch six agents find and fix a gap in their design. **Mandarin audio · English captions · 720p**

https://github.com/user-attachments/assets/ef8fe38a-5a9c-4bd9-b8c1-151d3a7fa395

[Download the 1080p MP4](https://github.com/winson-AI/AIHook-Shell/raw/refs/heads/main/video/AIHook-Shell.mp4) · [Download English subtitles](https://github.com/winson-AI/AIHook-Shell/raw/refs/heads/main/video/AIHook-Shell.en.srt) · [Chinese subtitles](https://github.com/winson-AI/AIHook-Shell/raw/refs/heads/main/video/AIHook-Shell.zh-CN.srt) · [Chapters](video/README.en.md)

The 1080p download includes a selectable English subtitle track.

## Download and install

Run the workbench on your computer to manage the team. Use AIHook Nearby on your phone to join voice calls or chat with a local model shared by the host. Both desktop and mobile support English and Simplified Chinese.

**Upgrading to v0.12.0?** This release updates the desktop workbench. All five mobile downloads keep their original v0.5.0 filenames and contents. If you already have that mobile release, you can keep using it.

| Platform | Download v0.12.0 | Get started |
| --- | --- | --- |
| macOS | [Apple silicon](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.12.0/AIHook-Shell-0.12.0-macOS-arm64.zip) · [Intel](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.12.0/AIHook-Shell-0.12.0-macOS-x64.zip) | Extract the ZIP and double-click `AIHook.command`. |
| Windows | [x64](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.12.0/AIHook-Shell-0.12.0-Windows-x64.zip) · [ARM64](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.12.0/AIHook-Shell-0.12.0-Windows-arm64.zip) | Select **Extract All**, then double-click `AIHook.cmd` in the extracted folder. |
| Linux with glibc | [x64](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.12.0/AIHook-Shell-0.12.0-Linux-x64.tar.gz) · [ARM64](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.12.0/AIHook-Shell-0.12.0-Linux-arm64.tar.gz) | Extract the archive and run `./AIHook.sh` from the extracted folder. |
| Android 8.0+ | [Signed universal APK](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.12.0/AIHook-Nearby-0.5.0-Android.apk) | Open the APK on your phone to install AIHook Nearby. If an older debug build conflicts, save any data you need before uninstalling it. [Install and upgrade](mobile/android/README.en.md) |
| HarmonyOS 6.0.1+ | [DevEco project ZIP](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.12.0/AIHook-Nearby-0.5.0-HarmonyOS-Project.zip) · [Unsigned HAP](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.12.0/AIHook-Nearby-0.5.0-HarmonyOS-unsigned.hap) | **Requires signing before installation.** Open the project in DevEco Studio, configure signing for your device and run it. The HAP is for developers with a signing setup. [Signing guide](mobile/harmony/README.en.md) |
| iOS / iPadOS 17+ | [Xcode project](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.12.0/AIHook-Nearby-0.5.0-iOS-Project.zip) · [Simulator app](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.12.0/AIHook-Nearby-0.5.0-iOS-Simulator.zip) | Sign with Xcode for a physical device. The simulator app runs only in iOS Simulator on a Mac. [iOS guide](mobile/ios/README.en.md) |

[SHA-256 checksums](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.12.0/SHA256SUMS.txt) · [All releases and notes](https://github.com/winson-AI/AIHook-Shell/releases)

The launchers have no Apple notarization or Windows code signature. Compare the download with the published checksum using `shasum -a 256 FILE` on macOS, `Get-FileHash FILE` in PowerShell or `sha256sum FILE` on Linux. If your system blocks the launcher, see [Apple’s guidance](https://support.apple.com/en-us/102445) or [build from source](#build-from-source-and-test).

### Choose a language

The desktop follows the browser’s preferred language and mobile clients follow the system language by default. Chinese locales use Simplified Chinese. Other locales use English. Choose **简体中文** or **English** to override this on your device. Return to the system option to follow later changes.

| Client | Language control |
| --- | --- |
| Desktop | Translation icon on the top bar or **Settings → Language** |
| Android | **EN** or **中** in the upper-right corner |
| iPhone / iPad | Globe in the upper-right corner |
| HarmonyOS | Language options at the top of the screen |

Changes apply immediately and persist on this browser or device. Names, drafts and messages keep their original text. Each task uses the language selected at submission for its demo and collaboration instructions. Saved results and reviews stay in their original language. Dictation and read-aloud depend on the installed languages and device capabilities.

### First launch

1. **Start the desktop host.** Choose the archive for your processor. It includes Node.js and the built workbench. The separate GitHub source archives require a build.
2. **Keep the terminal open.** If your browser does not open automatically, go to the [local workbench](http://127.0.0.1:4387/). This guide includes Chinese labels for users switching between languages.
3. **Click Replay (回放)** to [try the built-in example](#replay-the-built-in-example) offline without an account.
4. **Connect a phone if you like.** Install AIHook Nearby for voice calls. To follow progress and leave a note from a browser, choose **设备 → 局域网** (Devices → Local network) and scan the QR code. This also works on HarmonyOS without installing the native client.
5. **Press Ctrl+C to stop.** To upgrade, stop the old process, extract the update into a new folder and use the new launcher. Desktop archives share a data folder called `.aihook-shell` in your home directory. Run only one service per data folder.

### Platform differences

- Model APIs, A2A, MCP, Skills and local Ollama are available across platforms. Direct CLI adapters support macOS and Linux. Desktop app detection is macOS-only.
- Nearby calls use temporary certificates. macOS uses the system OpenSSL and advertises rooms through Bonjour. On other systems, share an invitation link. Linux needs OpenSSL 3+ at `/usr/bin/openssl`. On Windows, set `AIHOOK_OPENSSL` to the absolute path of a trusted OpenSSL 3+ executable before starting the desktop host.
- We tested language switching on Apple silicon, Android and iOS simulators, and a physical HarmonyOS device. The Intel Mac, Windows and Linux builds have not yet been run on those systems. The HarmonyOS project builds successfully. A debug profile authorizes specific devices only. See [Huawei’s distribution FAQ](https://developer.huawei.com/consumer/cn/doc/App/agc-help-releasefaq-0000001110342644/).

## Replay the built-in example

Rain changes a traveler’s plans. Six sample agents suggest alternate routes, confirmation and undo. One reviewer asks what happens when the traveler denies location access. The revised design lets the traveler enter a starting point by hand.

Click **Replay** to follow the team's work. Hover over a member to see their reviewer. Click the member to read their proposal and review. The example uses an offline script. It does not analyze files or execute skills. Manually approved MCP requests contact the configured server.

<details>
<summary>Desktop preview</summary>

![Desktop workbench](docs/workspace.en.png)

</details>

## Connect agents

Open **智能体 → 扫描本机智能体** (Agents → Scan local agents), then click **扫描并报到** (Scan). The scan checks supported CLI versions, lists installed desktop apps on macOS and reads local Ollama models on port 11434. It does not run inference.

- **启动成功** means the version check succeeded. Verify that the CLI is signed in before using it. Choose **添加** (Add) for a supported adapter. Agents marked **仅检测** (Detection only) need a compatible API or A2A endpoint.
- **本地模型** (Local models) lists candidates with local weights. Clicking **报到** (Check in) on one model loads it and asks for a fixed response. Large models may use substantial memory. Add two local models to try a live team without a cloud account.
- You can also add OpenAI-compatible, Anthropic, Gemini or A2A endpoints directly. DeepSeek can use the OpenAI-compatible adapter. Provide a compatible endpoint for tools such as OpenClaw, Hermes, OpenCode, Pi or OpenHands. Saving a connection does not start a model call.

## Run a task and review the result

### v0.12.0 Audit receipts and incremental review

On macOS or Linux, pair signed-in Codex and Gemini CLI connections. Check local weights with `ollama list`. Set `AIHOOK_PREFLIGHT_MODEL` before launching the workbench. For example, run `AIHOOK_PREFLIGHT_MODEL=gemma4:latest npm start` from source if those weights are installed.

1. Submit a text task without attachments or skills. Choose **Adaptive review**, **Compact CLI context** and **Local preflight**. Check the detected criteria and enable **Shared context cache** and **Reuse audit receipts**.
2. After both reviewers approve a draft, the process retains a receipt for up to 15 minutes. Matching tasks, drafts, rules, teams and settings can finish with **zero model calls** after local validation. Open Audit or Results to see the source task, reviewers, evidence and expiry.
3. Select **Edit or review again** to preview the number of calls. One reviewer can check a small wording change on a single line. Original approvals cover unchanged content. Cross-line changes or changes to cited evidence or key constraints require full review. Select **Force full review** for changes of fact or meaning.

**Live comparison with Codex and Gemini CLI.** Calls are CLI calls plus local drafting calls. Token totals include provider cache reads, local inference and reported reasoning tokens.

| Scenario | v0.11.0 calls | v0.12.0 calls | v0.11.0 tokens | v0.12.0 tokens |
| --- | ---: | ---: | ---: | ---: |
| Cold start | 3 + 1 | 3 + 1 | 14,948 | 15,025 |
| Identical draft | 2 + 0 | 0 + 0 | 8,038 | **0** |
| Local edit | 2 + 0 | 1 + 0 | 8,030 | **1,538** |
| **One of each** | **7 + 1** | **4 + 1** | **31,016** | **16,563** |

The identical draft triggered no CLI or local inference. Reviewing the changed line reduced total usage by 80.85%. Cold usage rose by 77 tokens. The combined decrease was 46.60%. The first two older runs were archived. The old version had no editor for approved drafts, so its original review engine received the identical edited text for two live full reviews. One comparison cannot establish billing savings.

[Receipt scope, review API and measured usage](docs/connectors.en.md)

### Team and review settings

**Tiered routing.** AIHook trims the fixed context sent to Codex. Set `AIHOOK_CODEX_LIGHT_MODEL` or `AIHOOK_GEMINI_LIGHT_MODEL` on the host that runs the workbench. With **Tiered routing** enabled, only initial proposals use the configured light model. Unconfigured connections use their standard model. Synthesis and review always use standard models.

**Incremental review.** When the same reviewer checks consecutive drafts, AIHook can send a shorter set of changes if it reconstructs the new draft exactly. The reviewer must still check the entire new draft independently and vote again.

**Resume after a restart.** Recovery across restarts requires a two-member team of Codex and Gemini CLI, with text input only and no attachments or skills. The workbench saves progress locally in plain text without login credentials. After a restart, verify both CLI accounts and the original model settings, then select **Resume task** and confirm manually. Wait for any temporary rate limit to clear. An exhausted balance or token quota still ends the task. [CLI context and rate-limit recovery](docs/connectors.en.md#compact-cli-context-and-rate-limit-recovery)

**Adaptive review is the default.** With local preflight off, members propose solutions independently and the first member merges them. Each reviewer checks a peer’s proposal and the merged draft in a single final review. Everyone must approve the same draft. If a reviewer requests changes, only the merged draft is revised and sent back to all reviewers. An unchanged draft stops the loop and keeps unresolved issues open.

For round-by-round debate, choose full review and select open or focused discussion under **Team → Discussion**. Expand **First-round assignments** to see who will respond to each proposal.

**Incremental cross-CLI handoffs.** Open a past task, include its result when confirming the new task and describe what should change. AIHook numbers outstanding issues separately so the next agent can address them individually. The list clears only when every reviewer approves every item on the same draft.

**Review a returned draft.** If a text-only live task used no attachments or skills and the merged draft failed final review, open **Audit → Review original draft**. Submit it unchanged or choose **Edit before review**. AIHook matches connections by name, so verify the actual recipients before confirming. The new review keeps the original history intact. [How it works](docs/connectors.en.md#focused-discussion-and-review)

1. Select **配置实时团队** (Configure live team). Choose at least two connections, assign roles and pick a different connection to audit each member. Reviewers can be dedicated accounts. For a wider range of views, try different providers. The first member merges the proposals.
2. Choose one to three review rounds. Describe your goal, constraints and acceptance criteria. Press Enter to submit or Shift+Enter for a new line. Check the recipients, review mode and budgets before confirming.
3. Open **Audit** for verdicts, evidence and revision requests. Use the download button to export the review history or open **Result** to copy or export Markdown. If the team reaches its round limit with outstanding objections, inspect the returned draft and check the disputed facts.

**Control costs per task.** Set a limit on agent calls and a separate token budget. Before sending a request, AIHook estimates tokens from visible text. It stops dispatching requests when the budget cannot cover the estimate. A single call can exceed the estimate because of internal CLI context and generated replies. Concurrent requests can also push usage over budget. The budget cannot guarantee a billing limit.

The workbench runs one task at a time. Use the stop button to cancel. A recognized balance or token exhaustion response stops the task and cancels local parallel requests without automatic retries or account switching. AIHook does not check balances in advance. Providers may still process or charge for requests they already received. Verify important facts and test results independently.

## Tools and media

| Feature | Behavior |
| --- | --- |
| Skills | Import a SKILL.md file or type instructions in **工具库** (Library). Select up to six skills to send as text to live agents and reviewers. Bundled scripts do not run. |
| MCP | Connect over Streamable HTTP, list tools, inspect parameters and approve each invocation separately. Choose whether to attach text results to the task. |
| Attachments | Drop or select files, paste images or record audio. Limits are six attachments, 9 MiB total and 60,000 characters of text. Model APIs accept images. Only the Gemini API receives audio and video. CLI and A2A connections receive text and media metadata. Results are text. |
| Task sharing | Share a browser view over a trusted LAN or Android USB forwarding. iOS cable support is limited to detection. Viewers can leave notes without managing accounts or running commands. |

[Connectors and protocols](docs/connectors.en.md) · [Device connections](docs/devices.en.md) · [Mobile layout](docs/mobile.png)

## Nearby calls

On the desktop, choose **设备 → 附近通话** (Devices → Nearby calls). Name the computer, optionally select a local Ollama model and click **开启附近发现** (Start nearby discovery). By default the room allows device calls only.

1. Connect the phone and computer to the same trusted Wi-Fi. Find the room in AIHook Nearby or paste the invitation. Check the last eight characters of the fingerprint and enter the six-digit code if prompted. A full invitation includes that code. Share it privately.
2. Tap **呼叫** (Call). The other participant accepts and grants microphone access. For a shared model, dictate a question, review the transcript, send it and play the answer. The desktop relays the audio. Rooms close after 15 minutes or when the host stops sharing.
3. For HarmonyOS over USB, connect one authorized device to a Mac with DevEco Studio. Select **鸿蒙 USB → 开启 USB 发现** on the desktop and **查找 USB 主机** (Find USB host) on the phone. Verify the fingerprint and enter the pairing code. Wi-Fi is optional in this mode.

[Pairing, calls and troubleshooting](docs/nearby.en.md) · [Call preview](docs/nearby.png)

## Data and privacy

- The workbench listens on loopback. LAN progress sharing uses a separate plain HTTP port for 15 minutes. Use a trusted network. Anyone with the link can see the latest task title (the first 36 characters), member names and stage summaries. New tasks replace older ones on the shared page. Notes stay in the log and are never automatically treated as instructions.
- API keys stay in memory until the service exits. Eligible checkpoints retain CLI connection names, IDs and model settings to restore the original connections when you confirm recovery. Add other connections again after a restart. Local CLIs can access their own login and configuration. Use trusted programs only.
- The source build stores plain JSON under `.aihook/` in the project. Desktop archives use `.aihook-shell/` under your home directory. Override either with `AIHOOK_DATA`. Use **历史** (History) and **工具库** (Library) to delete tasks and skills. Original attachments are not stored separately, but names and quoted content may appear in history.
- Live tasks send your inputs, selected skills and collaboration materials to the connections you choose. Keep secrets out of prompts.

## Build from source and test

Install Node.js 22.14 or newer, then run the following commands.

```sh
git clone https://github.com/winson-AI/AIHook-Shell.git
cd AIHook-Shell
npm ci
npm run build
npm start
```

Open [the local workbench](http://127.0.0.1:4387/). On macOS or Linux, use `PORT=4389 npm start` to change the port. Use `npm run dev` for development.

- `npm test` runs server tests with temporary storage, loopback services and CLI fixtures.
- `npm run build && npm run test:ui` runs Playwright in an installed Chrome browser on port 4388.
- On macOS or Linux, `npm run build && python3 scripts/package-desktop.py` downloads six official Node.js runtimes, verifies the pinned hashes and writes portable archives to `.aihook/release-v0.12.0/assets/`.
- To make a local development archive with sources, build the Android debug APK first and run `npm run build && python3 scripts/package.py`. The HarmonyOS project uses an unsigned template. The archive excludes local HAPs, developer certificates and test recordings.

Icons include [Lobe Icons](https://github.com/lobehub/lobe-icons) and [Lucide](https://lucide.dev/). See [third-party notices](THIRD_PARTY_NOTICES.txt).
