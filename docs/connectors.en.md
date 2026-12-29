# Connect models, agents and MCP tools

[简体中文](connectors.md) · [AIHook Shell](../README.en.md) · [Nearby calls](nearby.en.md)

Open **智能体** (Agents) and pick a preset under **添加智能体或工具** (Add an agent or tool). Give each connection a unique name that identifies the account or its purpose. Enter the service address, model or protocol version, and credentials, then click **保存连接** (Save connection). Saving a connection does not call the service. Credentials stay in memory until the desktop service exits. Eligible CLI checkpoints retain connection names and model settings locally.

For a live team, add at least two independent agent connections and choose **配置实时团队** (Configure live team). MCP tools are available separately under **工具库** (Library).

## Service addresses

Use the base URL supplied by your provider for model APIs. For instance, a local Chat Completions proxy might use `http://127.0.0.1:11434/v1` with the ID of a model you have installed. A2A and MCP need the full service endpoint.

| Connection | Example address | Model or protocol | Request and authentication |
| --- | --- | --- | --- |
| [OpenAI-compatible](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) | `https://api.openai.com/v1` | Chat Completions model ID available to your account | Appends `/chat/completions` and uses a bearer token |
| [Anthropic](https://platform.claude.com/docs/en/api/messages/create) | `https://api.anthropic.com/v1` | Claude model ID | Appends `/messages` and uses `x-api-key` with [API version 2023-06-01](https://platform.claude.com/docs/en/api/versioning) |
| [Gemini](https://ai.google.dev/api/generate-content) | `https://generativelanguage.googleapis.com/v1beta` | Gemini model ID with an optional `models/` prefix | Appends `/models/{id}:generateContent` and uses `x-goog-api-key` |
| A2A | Agent's JSON-RPC endpoint | `0.3` (default) or `1.0` | Direct POST with optional bearer token |
| MCP | Streamable HTTP endpoint such as `http://127.0.0.1:3000/mcp` | No model required | Direct POST with optional bearer token |

Use HTTPS for remote connections. HTTP is limited to `localhost`, `127.0.0.1` and `[::1]`. URLs cannot contain credentials, query strings or fragments. The gateway rejects redirects. Check the destination domain before saving or making a call. Credentials travel in request headers.

## What each participant receives

During a live task, participants and auditors may receive the goal, selected Skills, text attachments, proposals and reviews from other members. Keep credentials, private account data and material you lack permission to share out of prompts, Skills, attachments and tool arguments.

In **工具库 → Skills 技能**, choose **添加技能** (Add Skill) and **导入 SKILL.md** (Import SKILL.md) to load instructions. Review them and click **保存技能** (Save Skill). The workbench stores Skills locally. Select up to six per task. The gateway passes them as text and does not execute scripts from the file. For A2A it combines role instructions and task text into a single user message. How the remote agent follows those instructions depends on its implementation.

Media support depends on the model and the upload limits in the workbench.

- [OpenAI-compatible](https://developers.openai.com/api/docs/guides/images-vision), [Anthropic](https://platform.claude.com/docs/en/build-with-claude/vision) and [Gemini](https://ai.google.dev/gemini-api/docs/image-understanding) connections accept inline PNG, JPEG and WebP images.
- Gemini also accepts [audio](https://ai.google.dev/gemini-api/docs/audio) and [video](https://ai.google.dev/gemini-api/docs/video-understanding). The gateway recognizes MP3, WAV, OGG, FLAC, AAC, MP4, WebM and QuickTime.
- A2A receives text only. A connection without support for an attachment format may receive just its name and type. Include a transcript or description when reviewers need to check the media.
- Model connections return text only. The gateway ignores function calls, requests to execute code and generated media in model responses.

## Focused discussion and review

### Adaptive review and budgets

Live desktop tasks default to **Adaptive review**. Members propose independently and the lead resolves disagreements in a merged draft. Identical proposals skip the merge call. In one call each assigned reviewer checks a peer's contribution and the same draft against the original goal and open issues. Missing evidence or acknowledgments block approval.

- Only substantive objections trigger a revision. The lead receives the last draft and open blockers. Every reviewer must check the new draft. The task stops in **Needs review** if the draft repeats an earlier rejection after whitespace normalization, or the only errors concern review formatting.
- History is opt-in. **Incremental handoff** sends the earlier goal and the latest draft or last proposal per member, omits the duplicate issue summary and rebuilds the open list from local records. Turning it off sends the original result. Both modes clip the body to 16,000 characters and send the issue list separately.
- Two members need up to five calls initially and three per revision. Two rounds allow eight calls in adaptive mode and eighteen in full mode. Review only uses one call per member under review. The hard limit counts workspace requests, including failures. Internal CLI requests can be higher.
- The confirmation screen suggests 100,000 tokens and a call limit based on team size. Change or clear either field. If the next concurrent batch cannot fit, none of it is sent. History and audit exports show usage. Each new task or manual review has its own budget.
- For admission, the workspace rounds visible input bytes in UTF-8 divided by three up to the next integer. It adds the highest observed extra input for that connection in this task and reserves 512 output tokens per request (1,024 for synthesis). Reported usage replaces estimates when available. Input includes cached tokens. Without a report the workspace estimates from visible text. Hidden prompts, media, reasoning and concurrent responses can exceed the budget. Consult the provider for actual charges.

Clients calling `/api/tasks` may set `auditMode` to `"adaptive"` or `"full"`, `incremental` to a boolean, and integer limits `callBudget` (1–100) and `tokenBudget` (1–10,000,000). Omitting the mode preserves full review for older clients. Omitted limits are unset. Offline demos use no model calls.

### Compact CLI context and rate-limit recovery

The desktop confirmation screen enables **Compact CLI context** and **Tiered routing** by default. In compact mode, read-only Codex text assignments omit the automatic skills catalog, project documents and requests for elevated command permissions. Tool restrictions stay in place. AIHook still includes skills you explicitly selected as reference text. Turn off compact mode to use the earlier invocation. These settings apply only to child processes started by the workbench.

#### Choose lightweight models

Before starting the workbench, set the model IDs available to your accounts in the same terminal. All four variables are optional. An unset standard model uses the CLI default. An unset light model uses the standard model for all stages.

| Connection | Standard model | Light model |
| --- | --- | --- |
| Codex | `AIHOOK_CODEX_MODEL` | `AIHOOK_CODEX_LIGHT_MODEL` |
| Gemini CLI | `AIHOOK_GEMINI_MODEL` | `AIHOOK_GEMINI_LIGHT_MODEL` |

With both switches enabled, configured members use a light model only for their independent proposals. Codex uses low reasoning effort for this stage. Discussion, synthesis, revisions and reviews use the standard model. Confirmation shows the selected light models. Usage by call and audit exports show the requested model and tier. AIHook does not switch models or accounts on failure. API clients opt in with `compactCli: true` and `tiered: true`. Only the host sets model IDs.

#### Incremental review and recovery

- **Session scope** — Each author and review assignment uses a separate session ID from the CLI. A model change or restart requires a fresh session and full context for the first request. CLIs may keep local history. AIHook omits native IDs from task records and exports.
- **Changes between drafts** — The same session may reuse unchanged goals, roles, references, contributions and issues. For consecutive final reviews, AIHook checks that a replacement span, anchors and new text can reproduce the entire candidate locally. It sends a patch only when reconstruction is exact and the message is shorter. Otherwise it sends the full candidate. Every request includes the current check IDs and evidence choices. Each reviewer votes again. AIHook checks evidence against the entire new draft. Providers may still process history.
- **Temporary limits** — Other members in the same batch can finish. Once any required wait ends, select **Resume task**, check the affected connections and cumulative usage, then confirm manually. Only missing responses are requested before proceeding. Existing replies and budget usage carry over. An exhausted balance or token quota ends the run without a retry option.
- **After a restart** — Only live text tasks with one Codex member and one Gemini CLI member, without attachments or skills, qualify. Before and after calls, AIHook saves progress, replies, necessary parent material, connection names, model settings and budgets as plain text in the local task JSON. It saves no login credentials. Reopen the same data directory, select the task in History and check both CLI accounts and model settings before confirming recovery. AIHook restores the original connections and refuses conflicts. A request interrupted before its reply was saved may already have incurred charges. Recovery sends that request again. Completed, cancelled and deleted tasks cannot resume.
- **Other tasks** — Up to four rate-limit checkpoints stay in memory for up to 30 minutes per pause. Restarting, deleting the task, removing a related connection or exceeding the wait window clears recovery. API clients can inspect `task.resume.persistent` and `task.resume.restarted`. Wait until `retryAt` if present (Unix milliseconds), then POST only `{"id":"task-id"}` to `/api/resume`. The team, prompt and budget remain fixed.

### Local preflight, automatic correction and shared context

This option supports one Codex and one Gemini CLI connection on macOS or Linux, with text only and no attachments or skills. Keep the default workflow if you need two independent proposals. Preflight uses local Ollama for drafting. Both CLIs review with their standard models.

1. Check installed weights with `ollama list` and set `AIHOOK_PREFLIGHT_MODEL` in the terminal used to start the workbench. For example, run `AIHOOK_PREFLIGHT_MODEL=gemma4:latest npm start` from source if those weights are installed. Preflight connects only to `127.0.0.1:11434`. It rejects cloud tags, ambiguous digests and changed weights. It never downloads models.
2. On the confirmation screen enable **Adaptive review**, **Compact CLI context** and **Local preflight**. Check the acceptance preview. Extraction uses only the current task instruction, takes no model call and runs independently on the server. You can disable it and keep manual checks.
3. With an incremental handoff from a rejected task with open issues, AIHook keeps the rejected body on the desktop. For structured drafting, the local model may receive defect descriptions without old samples, code or suggestions. Reviewers still receive the original open issues and evidence. Turn off incremental handoff to include the old text. The history body limit is 16,000 characters. Preflight instructions and input together are limited to 12,000 UTF-8 bytes.
4. Each candidate must pass local checks before review. Automatic correction can remove Markdown fences around valid JSON. If the initial draft still fails, the workbench can spend one additional budgeted local call and check it again. It never silently truncates a draft or deletes excess cases. A second failure leaves the task in **Needs review**.
5. With correction enabled, a revision round available and no cache hit, the lead reviews first. Rejection skips the obsolete second vote. The reviewer can include a complete revision in the rejection. Only grounded feedback with changed text that passes the rules can skip separate synthesis. Otherwise the usual revision or pending-review path applies. The session that wrote the revision is not reused to approve it. An initial full review needs two votes. See below for edits backed by valid receipts.

#### Supported acceptance criteria

| Wording in the current task | Local check |
| --- | --- |
| Exactly two acceptance cases, each with steps and expected results | Generate a fixed-size array and numbered headings, require both nonempty fields, and flag duplicate numbers or misplaced fields. |
| Use the ledger as the source of truth | Check for the specified source in the body. Common Chinese word orders are supported. Use required phrases for strict literal matching. |
| 列出入库与复核规则，明确缺货、在途、到货的处理方式 | Selected Chinese patterns produce named operations and scenarios. Each entry needs a name and content. Two explicit delivery targets can also be checked. |
| At most 600 characters. Must include “receipt”. Do not use “shipped”. | Merge with manual constraints, taking the smaller limit. Conflicts stop before inference. |
| “Steps” must appear exactly two times. Return JSON only. | Support one literal occurrence count and validation of the entire JSON document. Literal matches are case-sensitive and non-overlapping. |

Supported patterns vary by language. Exact case counts range from 1 to 10, including English number words. Ambiguous or conflicting quantities may be skipped. Checks for multiple markers and execution claims cover common forms only. Format checks cannot establish correctness. Both reviewers still assess meaning, omissions and feasibility. If the preview is wrong, turn off extraction and specify rules manually.

#### Budgets, cache and recovery

The first round typically uses one local draft and two review calls. Correction can add one local call. Each revision can add up to three requests. All calls use the same call and token budgets. The workbench checks the budget for both initial votes before starting a staged review, then counts only requests actually sent. Provider usage can exceed estimates.

API clients add the fields below to `/api/tasks`. For preflight requests, `autoRules` defaults on. API clients must explicitly enable `autoRepair` to allow an extra local call and a first-review revision. Both options can be toggled in the desktop confirmation dialog. Manual rules are optional. Each phrase list allows eight entries, with 100 Unicode code points per phrase. Counts range from 1 to 100 and character limits from 1 to 65,536.

```json
{
  "auditMode": "adaptive",
  "compactCli": true,
  "preflight": true,
  "sharedCache": true,
  "reuseAudits": true,
  "receiptDays": 7,
  "autoRules": true,
  "autoRepair": true,
  "rules": {
    "required": ["Expected"],
    "forbidden": ["Tests executed"],
    "count": { "phrase": "Steps", "exact": 2 },
    "maxChars": 1200,
    "json": false
  }
}
```

#### Audit receipts and edited drafts

The desktop confirmation screen enables shared caching and receipt reuse by default when you select local preflight. On full approval, AIHook checks two distinct reviewers' actual calls, citations on the same text and required issue IDs. The receipt records source task and message IDs, timestamps, evidence and a SHA-256 digest of the draft. This is a local audit record. It cannot authenticate an external identity or serve as a provider signature.

| Action | New model calls | Checks |
| --- | ---: | --- |
| Submit an identical task and draft, or confirm an already reviewed edit again | 0 | Verify the receipt, draft, citations and rules. Keep the original review time. No new votes. |
| Small wording change on one line | 1 | The lead's assigned reviewer receives the goal, rules, old and new lines, and an adjacent heading when available. The reviewer must acknowledge `D1` and cite the changed passage. |
| Multiple lines, broad edits, changed evidence, key constraints or forced review | 2 | Both reviewers check the entire submitted text. The original record stays in history. AIHook does not rewrite the edit. |
| Failed local checks | 0 | Keep the original draft and display errors for correction. |

Select **Edit or review again** in Audit or Results. Preview runs locally. Cumulative changes are always compared against the last fully approved base. Eligibility requires one changed span on a single line. The longer side of the span must be at most 96 Unicode code points and at most 25% of the shorter draft. The line limit is 640 UTF-16 code units. Numbers, common negations, sensitive wording about permissions or payments, code, structure and lines containing prior citations can trigger full review. Text rules cannot detect every change in meaning. Select **Force full review** when facts, business logic or time-sensitive requirements change. An objection, inadequate context or missing evidence leaves the edited draft unapproved.

#### Retention and automatic invalidation

Choose **Receipt lifetime** on the confirmation screen when shared caching is on. API clients set `receiptDays`. The cache retains up to 64 records and evicts the earliest insertion when full. Lifetime starts at the original full approval. Hits, restarts and local edits cannot extend it. The original request still returns its original draft.

| receiptDays | Retention |
| --- | --- |
| `0` | Memory only, for up to 15 minutes or until the service exits |
| `1`, `7`, `30` | Days in the current local data directory, default 7 |

- **Recovery** — Restart with the same data directory. Valid receipts restore Codex and Gemini CLI aliases, IDs and model bindings. Startup performs no inference and restores no API connections or login credentials. View counts or clear the cache under **Settings → Local audit receipts**. Clearing preserves task history.
- **Matching and invalidation** — The task, parent material, unresolved issues, roles, model choices, rules, lifetime and review settings must match. Checks cover the local weight digest, common CLI login and configuration file metadata, executable metadata, a local check of relevant environment values, review implementation version, source task and base draft files. Mismatches prevent reuse. Edits are classified against the full-review base. Deleting the source removes dependent approvals. Deleting unrelated tasks does not clear the entire cache. Removing a connection clears the cache.
- **Local storage** — Reusable records live under `.receipts/` in the data directory. The workbench authenticates and encrypts records with AES-256-GCM, writes a temporary file and replaces the index atomically. A separate random key lives in the same private directory. Plain history JSON, an exported report or a copy in another data directory cannot authorize reuse by itself. Task history remains in plain text. Anyone with access to both the local key and data can still read them. Protect the entire directory.
- **Limitations** — AIHook cannot detect every external account change or change in business facts. After switching accounts or for time-sensitive decisions, turn off reuse or force full review. Weight verification still needs the local Ollama inventory. Inventory reads do not count as inference. Ordinary tasks and full reviews retain checkpoint recovery. An interrupted incremental review can resume after restart only while its base receipt remains valid. Expiry never silently triggers full review.

#### API

- With `sharedCache` enabled on `/api/tasks`, `reuseAudits` defaults to true. Set it to `false` to reuse the draft with two fresh votes. Disable `sharedCache` to bypass cache reads and writes. Clients cannot supply receipts, votes or their own scope decision.
- When `task.canReviewDraft` is true, POST `{"id":"approved-task-id","text":"complete proposed draft","force":false}` to `/api/review-plan`. Its `mode` is `reuse`, `delta`, `full` or `blocked`. The `calls` field gives the expected call count. Refresh the preview after edits.
- Send the same ID and text with `expectedMode` and optional `force`, `callBudget` and `tokenBudget` to `/api/review-draft`. The server recomputes the plan and refuses scope changes. Inspect the new task's `reviewAction`, `receipt`, `requests` and `usage`. For a composite receipt, `votes` belong to the original review and `change.vote` covers only the edit.

### v0.19.0 Workflow settings

Open Workflow and choose Team, Engineering or Overview. Team and Overview work without an engineering spec. Start with the [example](engineering.example.json), then choose a local model, editor and reviewer under Engineering → Roles and models. Inspect the source and assignments before submitting. Routes lock on submission.

| Scope | Available settings |
|---|---|
| Devices | Pair viewers for status and notes. Nearby lets you select a shared model. Engineering execution and approval stay on the desktop. |
| Team | Connections and Roles manage members, roles, independent reviewers, CLIs and provider connections. |
| Engineering | The host sets allowed models in routing. Set editor to codex or gemini. The other CLI handles cross-review. The ollama list requires local weights. Omitted codex and gemini lists use host standard and light settings or CLI defaults. Host-required review cannot be disabled. |

Optional host configuration fragment. Select models installed locally or available to your account.

```json
{
  "routing": {
    "editor": "codex",
    "ollama": ["qwen4:latest", "gemma4:latest"],
    "codex": ["gpt-6.3-astra", "gpt-6-luna"],
    "gemini": ["gemini-3.1-flash-lite"]
  }
}
```

**Live GUI run**　A test appended to `server/rate.test.mjs` covered leap days, date normalization and time boundaries. Build, Node tests and required Gemini cross-review passed in the project copy. Two Qwen4 calls used 7,915 tokens. Codex used 6,569 and Gemini 5,848, totaling 12,417 cloud tokens including cached input. Correction was skipped. A separate replay used the four corrections from v0.18.0. Role reversal used offline test doubles.

This panel replays the recorded run. Counters update after each response. Team estimates show ≈ and incomplete engineering totals show ≥. Ollama is counted locally and other providers under cloud.

![AIHook Shell](live-workflow.en.png)

[Token CSV](engineering-v0.19.0.csv)

### v0.18.0 Extract interface contracts from tests

Enable `"autoContracts": true` in an engineering spec to preview relevant assertions, table-driven examples, fields and UI copy from selected Node and browser tests with source lines. Local Qwen4 prechecks the patch and can select one bounded correction pass followed by another review. Human approval, builds, tests and conditional cross-review still apply.

First-patch engineering acceptance rose from 2/3 to 3/3. Both versions detected 7/7 known faults. Codex calls fell from four to three. One failed Gemini request required a retry, keeping total cloud CLI starts at five. Reported cloud usage fell from 27,229 to 20,774 tokens. Usage for the failed request is unknown.

| Task / 任务 | v0.17 cloud | v0.18 cloud | v0.17 local | v0.18 local |
|---|---:|---:|---:|---:|
| A · Scan UI / 跨文件 | 16,759 | 10,055 + ? | ≥10,426 | 5,485 |
| B · Cache / 缓存修复 | 5,106 | 5,226 | 3,801 | 3,956 |
| C · Tests / 限流测试 | 5,364 | 5,493 | 4,422 | 4,551 |
| Total / 合计 | 27,229 | ≥20,774 | ≥18,649 | 13,992 |

**Scope and consent**　The [example spec](engineering.example.json) enables extraction. Existing specs default to off. When enabled, excerpts from `tests` and `ui` may extend beyond the ranges listed in `files`. These excerpts are shared with Codex and, when invoked, Gemini. Review Extracted test contracts before sending. Remove sensitive material. Extraction is limited to 1,600 characters. Static patterns cover some single-line assert and expect calls and array-driven for-of tests. Dynamic or multiline expressions can be missed.

Missing fields and visible text signal potential inconsistencies. For matching test tables, Qwen4 chooses from candidate identifiers, enum strings and state-specific labels in the new patch, or abstains. Existing tests stay unchanged. Unresolved concerns escalate to review. Check test assumptions against current product requirements.

**Method**　The baseline uses saved v0.17.0 runs on `46a9aa2`. Each new task ran once with the same goals, selected ranges, tests and models. No manual A assertion supplement. First-pass counts use the first patch's build and tests. None required local repair. A hit a generic Gemini CLI error and passed review after rerunning the checks and retrying the identical patch. Requiring zero retries including cloud review yields 2/3. Old A includes one full revision. Both versions caught a tab isolation fault, three stale-cache cases and three rate-limit mutations. Detection measures executable checks, not model accuracy.

**Usage and replay**　Successful cloud calls fell from five to four. Reported totals fell by 6,455 (23.71%). Excluding reported cached inputs gives 18,013 → 16,166. One truncated local request in the baseline and one failed cloud audit in this version lack counters. Separate replay reused the old failed Codex patch. Qwen4 corrected a field, an enum and two labels in four local calls (10,772 tokens). Build, Node and browser checks passed. Replay stopped before cloud review. Development used a separate 14 local calls (36,961 tokens), including truncation, malformed substitutions and copy issues. Both sets are excluded from the primary comparison.

[CLI + Ollama usage / 逐次用量](engineering-v0.18.0.csv)

### v0.17.0 Local drafting and mandatory engineering checks

Ollama Qwen4 drafts a plan and prechecks the Codex patch. After you inspect the edits, AIHook builds and tests a separate project copy. A failed check blocks acceptance. Gemini must also approve after green checks if multiple production files changed, local review requested changes or mandatory audit is enabled.

First-patch acceptance fell from 3/3 to 2/3 on the previous three no-history tasks. Including revision, cloud calls fell from 6 to 5 and cloud tokens from 28,452 to 27,229 (−4.30%). Local inference added at least 18,649 tokens. Both versions detected 7/7 known faults on replay.

On macOS or Linux, install dependencies and build from source. Start Ollama with `qwen4:latest` installed and sign in to Codex and Gemini CLI. Run the command below, then open Agents → local scan → Engineering.

```sh
AIHOOK_ENGINEERING_SPEC="$PWD/docs/engineering.example.json" npm start
```

**Scope**　Disabled by default. Use a trusted local npm project. The [example spec](engineering.example.json) sets the project, goal, permitted source ranges (inclusive, one-based), editable files and mandatory Node tests. Relative paths resolve from the server working directory. Include test contracts in `files` to send them as context. Tests allow appends only. JSX/TSX requires read-only `ui` tests. Set `alwaysAudit` to true to require Gemini.

Remove secrets before sending. Codex receives the selected source and plan. Gemini receives source, edits and passed check names when needed. The second confirmation creates `.aihook-work-*` inside the project, copying src, server, tests, public, package files and common TypeScript, Vite and Playwright configs. Parent dependencies are reused. AIHook runs `npm run build`, `node --test` and configured `npm run test:ui` checks. Scripts run with your user privileges. Trust the project and inspect every edit. There is no automatic merge. One spec per launch. Restart clears in-memory state and leaves the copy on disk.

**Comparison**　The baseline is the recorded v0.16.0 A0/B0/C0 first round on commit `46a9aa2`. The new module ran each goal once with the same CLI models, expanded source excerpts and original checks. Old cloud calls were not repeated. The live benchmark used the module directly. UI approval was tested separately using fixtures. First-pass acceptance counts engineering checks independently of reviewer votes.

| Task / 任务 | Before cloud / 原云端 | First cloud / 首轮云端 | First local / 首轮本地 | First checks / 首轮验收 |
|---|---:|---:|---:|---|
| A · Scan UI / 跨文件 | 9,003 | 6,057 | ≥4,866 | UI ❌ |
| B · Stale check-in / 缓存修复 | 9,081 | 5,106 | 3,801 | ✅ |
| C · Rate limit tests / 测试补全 | 10,368 | 5,364 | 4,422 | ✅ |
| Total / 小计 | 28,452 | 16,527 | ≥13,089 | 2/3 |
| R · A revision / A 修订 | — | 10,702 | 5,560 | ✅ + Gemini |

Qwen4 passed all three first drafts. Browser checks blocked A because the error field and copy diverged from the existing contract. A new run with read-only assertions passed all checks and Gemini review. B and C skipped Gemini. Three initial Codex calls plus one Codex and one Gemini call for revision. Nine local requests included a truncated initial plan with no retained counters. Eight were measured. Combined measured usage was at least 45,878 tokens including revision. Token counts across models do not represent a monetary cost.

Faults included A1 leaking model feedback to a different tab, three stale readiness cases (missing model, changed digest, failed read) and three mutations (rounding, weekday and time limit). Three UI assertions count as one fault. Detection reflects executable checks, not independent model accuracy. One trial per task limits generalization.

[CLI + Ollama usage / 逐次用量](engineering-v0.17.0.csv)

### v0.16.0 On-demand lessons and engineering regression

Cross-task suggestions skip covered, excluded and code-only topics. Select at most one generic check. Nothing is added by default. The model tab distinguishes empty results from service failures. Failed check-ins clear stale readiness.

Each cell represents one Codex patch and one Gemini CLI review. Engineering acceptance requires a build and relevant tests. Only A received a check. On-demand usage was 7.29% higher in this small sample.

| Task / 任务 | No history / 无历史 | On demand / 按需复用 | Checks / 工程验收 |
|---|---:|---:|---|
| A · Ollama scan / 跨文件扫描反馈 | 9,003 | 10,826 | ✅ / ❌ |
| B · Stale check-in / 报到缓存失效 | 9,081 | 10,758 | ✅ / ✅ |
| C · Rate limit tests / 限流测试补全 | 10,368 | 8,941 | ✅ / ✅ |
| **Total / 首轮总量** | **28,452** | **30,525** | **3/3 · 2/3** |

**Review and engineering acceptance are separate.** Gemini's written decisions passed 2/3 in each arm. Requiring valid JSON and engineering acceptance gives 1/3 without history and 2/3 on demand. A0 contained a stray `<EOF>`. The C0 review lacked date-validation context. Rechecks are excluded from the table.

Base commit `46a9aa2`. Each patch ran in a separate source copy. Arm 0 had no history. Arm 1 checked one resolved CLI handoff record. The harness used the project's `transferLesson` and `invokeCli` interfaces. Codex `gpt-6.3-astra` returned edits from numbered source excerpts. After isolated application, TypeScript, Vite and relevant Node tests ran. Gemini `gemini-3.1-flash-lite` reviewed the task, excerpts, first patch and verification summary. Neither CLI wrote directly to the workspace. This exercise bypassed GUI local drafting and two-vote receipts.

- A changed the scan service and React view to distinguish filtered empty lists, connection failures and malformed responses while preserving other tabs. A1 received an empty-result check and leaked model feedback into the Missing tab. Chromium passed 5/5 for A0 and 2/5 for A1. Both new server test sets caught the original behavior.
- B invalidated stale readiness on missing models, changed digests and failed reads, with no extra chat, no revived status and successful recovery. Both prompts already covered empty and failed reads. No hint was added. Both sets failed on the original and passed on the patch.
- C added rate-limit tests without matching history. Both passed seven tests and caught three mutations involving rounding, weekday validation and timestamp limits. The initial excerpt stopped at line 26, omitting the date round-trip on line 27. Gemini rejected C0. Both unchanged drafts passed full-source rechecks costing 4,104 and 4,281 tokens. One failed C1 recheck before retry returned no usage.

15 CLI starts, 14 measured calls, 67,362 known tokens including 2,304 cached inputs per Codex call. The first six drafts and six reviews used 58,977 tokens. On-demand inputs increased by 160 and outputs by 1,913. B and C received no hint, so differences cannot be attributed to transfer. One trial per condition. The release combines A0, B0 and C0 with copy and formatting updates and a full regression run.

[CLI usage / 逐次调用明细](engineering-v0.16.0.csv)

### v0.15.0 Fresh tasks and cross-task checks

**Both reviewers passed all three new tasks on the first draft**, averaging 5,717 tokens. Each ran once in its own empty workspace with one local draft, one Codex review and one Gemini CLI review. Totals include local inference and 2,304 cached input tokens reported by Codex on each run.

| Task / 任务 | CLI | Local / 本地 | Input / 输入 | Output / 输出 | Total / 总计 | Pass / 首轮通过 |
|---|---:|---:|---:|---:|---:|---:|
| A · Search tests / 搜索验收 | 2 | 1 | 4,504 | 1,354 | 5,858 | 2/2 |
| B · Inventory math / 图书分配 | 2 | 1 | 4,024 | 1,456 | 5,480 | 2/2 |
| C · English notice / 英文维护公告 | 2 | 1 | 4,032 | 1,780 | 5,812 | 2/2 |
| X · A + cross-task check / A 加跨任务检查点 | 2 | 1 | 4,551 | 1,453 | 6,004 | 2/2 |

Control X used only a generic empty-result check from an unrelated CLI handoff task. It used 146 more tokens than A with the same votes. This small sample shows no savings or pass-rate improvement from transfer.

Search reads up to 64 completed live records, prioritizing matching titles. It returns up to three suggestions. Only resolved rejections followed by two evidenced approvals qualify. Same-task guidance retains its strict matching rules. For other prompts a fixed bilingual catalog checks for shared topics in the current prompt and a recorded defect. It covers empty results, retry, duplicates, units and approval evidence. Keywords can misclassify context. Check the preview before selection. Only the selected generic guidance reaches local drafting. No old text or votes are sent to reviewers through this feature.

A–C used independent server processes, no parent, no lessons and empty receipt stores. X repeated A in another workspace with only the unrelated source record. Local model weights and provider caches could be warm. Each run used `gemma4:latest`, `gpt-6.3-astra` and `gemini-3.1-flash-lite`, one round, automatic rules, no repair and budgets of 3 calls and 10,000 tokens. Admission uses estimates and cannot cap hidden CLI overhead. Counts below come from provider counters and process/HTTP traces. No estimated calls. The previous 8,477-token run used a different task with same-task history and is not a baseline.

A covered the empty search response and timeout. B gave 112 books and 28 per class. C contained 257 Unicode characters. Each passed both reviews. These are short text tasks, with no repository execution or device testing.

| ID | Ollama (in/out) | Codex (in/out) | Gemini (in/out) |
|---|---:|---:|---:|
| A | 200 / 219 | 3602 / 60 | 702 / 1075 |
| B | 149 / 63 | 3367 / 87 | 508 / 1306 |
| C | 158 / 75 | 3357 / 43 | 517 / 1662 |
| X | 234 / 225 | 3612 / 99 | 705 / 1129 |

**A**　设计商品搜索页的验收测试。请求成功但商品列表为空时界面显示“暂无匹配商品”并提供清除筛选操作；网络超时时显示“加载失败”并提供重试。请给出恰好两条测试用例，各有步骤和预期，分别覆盖上述情形。仅给测试方案，不要声称已执行。

**B**　一批图书共 120 本，其中 8 本破损报废，余下的书平均分给 4 个班。请写出可分配总数、每班所得和两步算式。用简短中文回答，不补充采购建议。

**C**　Write a short English service notice for a photo app. Photo uploads will pause on Saturday from 02:00 to 02:30 UTC for maintenance. Viewing existing photos stays available. Ask users to retry uploads afterward. Use at most 300 characters. Return only the notice.

### v0.14.0 Revision lessons and first-pass review

Enable **Local preflight**, select the same parent and handoff mode if applicable, then click **Find revision lessons**. Inspect the rejection and correction. Only **Use for draft** selects the material. Preview uses no inference. Tasks without a match can proceed normally.

- **Eligibility** — The workbench looks through the latest 64 completed live records with the same title and returns up to three matches. The prompt, language, parent, issues, roles, reviewer names, discussion mode and validation settings must match. It requires local drafting, a substantive rejection, two independent approvals of the same revision and acknowledgment of the original defect. Replays, review-only runs, unapproved tasks and tasks with attachments are excluded.
- **Scope** — Up to two findings of 150 characters each and one corrected passage of up to 270 characters and 60% of the approved answer are eligible. A recognizable review precondition may supply one related step. Only the local model receives these notes as extra input. Reviewers still see the new draft, which may retain corrected wording, and the complete relevant issue list. The old votes, full transcript and complete set of examples stay out of the draft request.
- **Checks** — Tasks with explicit case counts can combine operations, recipients and scenarios in one paragraph and generate numbered examples separately. When a prior correction required verification, a local check can flag cases that remove, clear or mark items complete without mentioning the required evidence. Both reviewers still judge meaning and expected outcomes. The usage panel and export identify the source and first-pass result.
- **Receipts** — A lesson supplies reference material only. Selecting it changes the cache key. Future identical runs can reuse the newly issued receipt. Removing the source revokes dependent receipts. Turn off receipt reuse for a new judgment or shared caching for a fresh draft. Upgrades may invalidate earlier receipts when review logic changes, while history remains available.

#### API and verification

1. POST the proposed `/api/tasks` payload to `/api/lessons`, including `mode: "live"`, `auditMode: "adaptive"`, `compactCli: true` and `preflight: true`. Preview creates no task and starts no inference.
2. Select one item in `matches`. Add its `id` and `fingerprint` to the original request as `lessonId` and `lessonFingerprint`, then submit to `/api/tasks`. Do not send a `lesson` body. The server checks again and rejects stale or deleted material.
3. Inspect `task.lesson` and `task.events`. First-pass approval requires two different reviewers to cite the same local draft, approve it and acknowledge all required checks. Cache hits create no new first-pass approvals.

#### Measurement

Both runs started with an empty receipt store, using the same Chinese design request, H1/H2 parent issues, team and budgets. The baseline is a live archive. The new run selected the archive's resolved feedback and correction for drafting without seeding a draft cache. Both used local `gemma4:latest`, Codex `gpt-6.3-astra` and Gemini CLI. Gemini was asked for `gemini-3.1-flash-lite` and logged `gemini-3.5-flash-lite` locally.

| Source | v0.13.0 calls | v0.13.0 total | v0.14.0 calls | v0.14.0 input | v0.14.0 output | v0.14.0 total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Local preflight | 1 | 1,292 | 1 | 861 | 511 | 1,372 |
| Codex | 2 | 9,411 | 1 | 4,259 | 87 | 4,346 |
| Gemini CLI | 1 | 2,811 | 1 | 1,163 | 1,596 | 2,759 |
| **Total** | **4** | **13,514** | **3** | **6,283** | **2,194** | **8,477** |

Both reviewers approved the first draft in the final run. Process tracing confirmed one local inference and two CLI launches. Total usage dropped by 5,037 tokens (37.27%). Reported provider cache reads fell from 4,608 to 2,304. Excluding those reads, input plus output fell from 8,906 to 6,173 (30.69%). Output includes reported thinking tokens. A single comparison cannot establish long-term costs or first-pass rates for unrelated tasks.

New validation used 27,425 tokens. Four local trials used 5,593. The first end-to-end development run used 13,355 after an example omitted explicit verification evidence. The final run used 8,477. One of these two end-to-end runs passed at the first review. The archived baseline is excluded from this spending total.

### v0.13.0 cold start, restart reuse and local edits

The same Chinese handoff task used the same parent, two open issues, team assignments, two rounds and budgets. The comparison used local `gemma4:latest`, Codex `gpt-6.3-astra` and Gemini CLI. Gemini received `gemini-3.1-flash-lite` and logged `gemini-3.5-flash-lite` locally. Cold start means an empty workbench receipt store. Provider caches are independent.

| Version and scenario | CLI + local calls | Input | Provider cache | Uncached input | Output | Total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| v0.12.0 cold | 3 + 1 | 12,069 | 0 | 12,069 | 2,956 | 15,025 |
| v0.13.0 cold | 3 + 1 | 10,677 | 4,608 | 6,069 | 2,837 | 13,514 |
| v0.12.0 after restart | 3 + 1 | 12,037 | 0 | 12,037 | 2,848 | 14,885 |
| v0.13.0 after restart | 0 + 0 | 0 | 0 | 0 | 0 | 0 |
| v0.12.0 local edit | 1 + 0 | 561 | 0 | 561 | 977 | 1,538 |
| v0.13.0 local edit | 1 + 0 | 648 | 0 | 648 | 876 | 1,524 |

- The new draft format assigns fixed fields to operations, scenarios and recipients. It binds the requested source, shortens drafting instructions and disables unnecessary tools for compact Codex text requests. Combined input across the two Codex turns fell from 10,119 to 8,788. Cold usage fell 10.06% and still needed one revision. Provider cache hits contributed to the 49.71% fall in uncached input. These results cannot isolate the effect of prompt changes or establish billing savings.
- The previous cold and edit runs are archived measurements. The previous restart used the original release and saved task, reconnected both CLIs and submitted the same prompt. The new service exited and restarted with a new process ID and received a byte-identical request. Only one inventory read occurred. No CLI process or local inference was needed. The first test case was then clarified, and Gemini reviewed one line. The intent matched the older edit, but the underlying drafts differed. The same edit also needed zero calls after a second restart.
- One of each scenario reduced total tokens from 31,448 to 15,038 (52.18%). New validation used 17 calls and 42,166 tokens. This includes 15,038 for the new comparison, 14,885 for the previous restart, 9,278 across six local trials and 2,965 for an earlier two-step draft stopped by local validation. Output includes reported reasoning tokens. Archived baselines are excluded from new spending.

### v0.12.0 cold start, identical draft and local edit

The same Chinese design task used the same parent, H1/H2, roles, two-round limit and budgets. Local preflight used `gemma4:latest`. Codex used `gpt-6.3-astra`. Gemini CLI received `gemini-3.1-flash-lite` and reported `gemini-3.5-flash-lite` locally.

| Version and scenario | CLI + local calls | Input | Cache reads | Uncached input | Output | Total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| v0.11.0 cold | 3 + 1 | 12,227 | 2,944 | 9,283 | 2,721 | 14,948 |
| v0.12.0 cold | 3 + 1 | 12,069 | 0 | 12,069 | 2,956 | 15,025 |
| v0.11.0 identical | 2 + 0 | 6,162 | 0 | 6,162 | 1,876 | 8,038 |
| v0.12.0 identical | 0 + 0 | 0 | 0 | 0 | 0 | 0 |
| v0.11.0 full review of edit | 2 + 0 | 6,027 | 0 | 6,027 | 2,003 | 8,030 |
| v0.12.0 incremental review | 1 + 0 | 561 | 0 | 561 | 977 | 1,538 |

The older cold and identical runs came from live archives. The old version had no approved-draft editor. We verified the relevant modules against the v0.11.0 Git tag and supplied the identical edited text to the original full-review engine, without redrafting. The new version started in a separate directory and received the exact same request twice. Both usage records and process tracing confirmed that a hit read only the local inventory and started no CLI or inference.

The edit clarified one step of the first test case, asking the reader to open the task prompt and check its audit list. Both versions reviewed the same SHA-256 digest. Gemini CLI independently checked and cited the change on line 10. Original approvals cover unchanged passages. Submitting the same edit a second time also used zero calls. That repeat is excluded from the table.

One of each scenario reduced CLI calls from seven to four. Total usage including local inference fell from 31,016 to 16,563 (46.60%). Uncached input fell from 21,472 to 12,630. Cold usage rose by 77 tokens and uncached cold input increased by 2,786. The edited draft used 80.85% fewer tokens. Totals include reported reasoning tokens and cannot establish billing savings. New live validation used seven calls and 24,593 tokens including the old full-review comparison of 8,030 tokens. The other two older runs were not repeated.

### v0.11.0 cold and warm measurements

Both versions used the same Chinese design prompt, parent task, two issues H1/H2, roles, reviewer assignments and budgets of two rounds, eight calls and 100,000 tokens. The new version used automatic extraction with no manual constraints. Models were local `gemma4:latest` and Codex `gpt-6.3-astra`. Gemini CLI received `gemini-3.1-flash-lite` and recorded `gemini-3.5-flash-lite` locally in both versions.

| Version and scenario | CLI + local calls | Input | Cached reads | Uncached input | Output | Excluding cache | Total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| v0.10.0 cold | 5 + 1 | 23,675 | 8,355 | 15,320 | 5,165 | 20,485 | 28,840 |
| v0.11.0 cold | 3 + 1 | 12,227 | 2,944 | 9,283 | 2,721 | 12,004 | 14,948 |
| v0.10.0 cache hit | 2 + 0 | 6,655 | 2,944 | 3,711 | 1,534 | 5,245 | 8,189 |
| v0.11.0 cache hit | 2 + 0 | 6,162 | 0 | 6,162 | 1,876 | 8,038 | 8,038 |

- The v0.10.0 cold run came from a live archive. To fill the missing warm baseline we primed the original v0.10.0 cache with its approved text and ran two fresh live votes through that version's engine. The new workbench received identical requests twice in one process, starting empty. Cold and warm refer to workbench draft reuse. Provider cache reads are separate.
- On the new cold run, the local draft contained two complete cases but still conflated handoff with closure. Codex rejected the draft and supplied a revision in the same call. Both reviewers quoted and approved the revised text. Skipping one obsolete vote and separate synthesis reduced CLI calls by 40%, uncached input by 39.41% and total usage by 48.17%.
- A cache hit required two votes in both versions. Total usage fell by 151 tokens. With 2,944 fewer provider cache reads, uncached input rose by 2,451 and usage excluding cache rose 53.25%. One comparison cannot establish billing savings or long-run cache behavior. Output includes reported thinking tokens. Ollama input is counted as uncached.
- The two new comparison runs consumed 22,986 tokens. The earlier version's new warm measurement consumed 8,189, three standalone local checks consumed 4,820, and two development runs consumed 25,907 and 12,868. The second was stopped by a false rejection of a source wording variant, now covered by regression tests. All new validation totaled 20 calls and 74,770 tokens, excluding the archived cold run.

### v0.10.0 measured uncached input

The recorded v0.9.0 baseline and this cold run used the same Chinese handoff design task, parent record, issues H1/H2, roles, two-round limit and budgets. The standard Codex model was `gpt-6.3-astra`. Both runs requested `gemini-3.1-flash-lite` and the local CLI logged `gemini-3.5-flash-lite`. Local preflight used `gemma4:latest`. The initial draft included an extra test case and incorrect closure criteria. Both reviewers rejected it. After Codex revised the draft, both cited the same revision and acknowledged the required issues. None remained open.

| Step | Input | Cached input | Uncached input | Output |
| --- | ---: | ---: | ---: | ---: |
| Local Gemma 4 preflight | 615 | 0 | 615 | 1,070 |
| Gemini CLI first review | 1,869 | 0 | 1,869 | 1,634 |
| Codex first review | 5,414 | 2,944 | 2,470 | 177 |
| Codex revision | 5,690 | 0 | 5,690 | 480 |
| Gemini CLI final review | 3,139 | 0 | 3,139 | 1,630 |
| Codex final review | 6,948 | 5,411 | 1,537 | 174 |
| **v0.10.0 total** | **23,675** | **8,355** | **15,320** | **5,165** |
| **v0.9.0 total** | **24,088** | **2,688** | **21,400** | **4,363** |

Uncached input subtracts reported cache reads. Ollama did not break out cache reads, so all local input counts as uncached. Output includes reported thinking tokens. Uncached input plus output fell from 25,763 to 20,485 (20.49%). The two CLIs accounted for 14,705 uncached input tokens. Including cached input, total usage rose from 28,451 to 28,840. Both runs made five CLI calls. This run added one local inference. Provider cache hits varied and these counts do not establish billing savings.

Two development runs used 11,610 and 28,724 tokens, bringing the three-run total to 69,174. Literal counting was added after the live test. In offline replay, requiring two occurrences of “步骤” blocked the original three-case draft before any CLI call and accepted the corrected text. Fixtures also verified two fresh reviews on a cache hit and retrying just the missing response after restart. These tests are excluded from measured savings.

### v0.9.0 measured usage

The same Chinese handoff design task used the same parent material, issues H1 and H2, roles, cross-review assignments, two-round limit and budgets. The v0.8.0 baseline uses previously recorded live CLI counters to avoid repeat spending. Both reviewers approved the same draft on the first round, quoted its text and acknowledged both issues. No issues remained. Separate local CLI fixtures tested rate limits, forced interruption, restart recovery and successive incremental reviews.

| Successful call | v0.8.0 total | v0.9.0 input | v0.9.0 output | v0.9.0 total |
| --- | ---: | ---: | ---: | ---: |
| Codex proposal | 9,414 | 5,477 | 271 | 5,748 |
| Gemini CLI proposal | 4,024 | 2,047 | 1,275 | 3,322 |
| Codex synthesis | 10,413 | 6,311 | 491 | 6,802 |
| Gemini CLI review | 4,973 | 3,266 | 2,154 | 5,420 |
| Codex review | 10,437 | 6,987 | 172 | 7,159 |
| **Total** | **39,261** | **24,088** | **4,363** | **28,451** |

- Codex fell from 30,264 to 19,709 tokens (34.88%). The proposal switched from `gpt-6.3-astra` to `gpt-6-luna`. Synthesis and review kept `gpt-6.3-astra`. The model switch required a new synthesis session. Developer instruction text in the two Codex review logs shrank from 12,990 to 674 characters. Measured review input fell from 10,277 to 6,987 tokens. The character counts help identify fixed overhead.
- Both runs requested `gemini-3.1-flash-lite`. Gemini CLI logged `gemini-3.5-flash-lite` in both. Its total fell from 8,997 to 8,742 tokens, with an increase of 447 for the final review.
- Each run contributed five successful calls. Codex resumptions use the difference between cumulative counters. Output includes reported thinking tokens. One failed v0.8.0 launch without a usage report is excluded (2,977 estimated tokens). v0.9.0 had no failures or estimates. Including cached input, the decrease was 10,810 tokens (27.53%). Subtracting the respective 12,078 and 2,688 cache reads gives 27,183 and 25,763 tokens (5.22% lower). Model choice, cache hits and output length all changed. One comparison cannot establish billing savings.

### v0.8.0 measured usage

The same handoff design task used the same parent material, two issues, roles, cross-review assignments, two-round limit and budgets. Both runs received five successful responses and both final approvals. The baseline uses saved live v0.7.0 readings to avoid spending twice. Both runs requested `gemini-3.1-flash-lite` and Gemini CLI recorded `gemini-3.5-flash-lite` in both local session logs.

| Successful call | v0.7.0 | v0.8.0 |
| --- | ---: | ---: |
| Codex proposal | 13,925 | 9,414 |
| Gemini CLI proposal | 12,793 | 4,024 |
| Codex synthesis | 14,900 | 10,413 |
| Gemini CLI review | 13,672 | 4,973 |
| Codex review | 15,213 | 10,437 |
| **Total** | **70,503** | **39,261** |

Input dropped from 69,115 to 34,657. Output including reported thinking tokens rose from 1,388 to 4,604. Total usage fell by 31,242 tokens (44.3%). Cached inputs were 19,584 and 12,078 respectively. Codex synthesis resumed the author session and saved 6,528 bytes of repeated input. Both final reviewers had independent sessions.

Three baseline rate limits and one local startup error in the new run lacked provider counters and are excluded. After correcting the incompatible resume arguments, the test harness continued with the two saved proposals. The workspace still reserved an estimated 2,977 input tokens for the failed launch. Temporary limits were tested with local fixtures. Differences in context, caching and output length affect this single result. It does not establish a billing reduction.

### v0.7.0 review modes

The task called for a revised cross-CLI handoff rule and two acceptance cases. Both runs used the same prompt, parent record, two open issues, roles, cross-review assignments and two-round limit. The baseline comes from a saved live run. The previous 54 successful responses covered four collaborations and two review-only runs. This table compares just the matching task.

| Metric | v0.6.0 full | v0.7.0 adaptive |
| --- | ---: | ---: |
| Successful responses | 11 | 5 |
| Estimated visible input tokens for successful requests | 40,939 | 15,188 |
| Open issues at the end | 4 | 0 |
| Result | Needs review | Both reviewers approved |

The test harness kept the first Codex proposal. After three per-minute request limits on Gemini 3 Flash, it resumed on the same account with Gemini CLI set to Gemini 3.1 Flash Lite. The eight attempts include those three failures. Both reviewers quoted the same draft and acknowledged H1 and H2. The app does not automatically retry or switch models.

The five successful calls reported 70,503 tokens, including 69,115 input (19,584 cached) and 1,388 output. Failed requests lacked usage reports and added an estimated 6,627 input tokens. The visible input estimate uses each engine's system instructions and task text, replaying saved responses on the older engine. Each request rounds UTF-8 bytes divided by three up to the nearest integer. Incomplete baseline usage and the change in Gemini model prevent a direct billing comparison. Results on other tasks may vary.

Optionally set `AIHOOK_GEMINI_MODEL=gemini-3.1-flash-lite` before launching the workspace to choose a model available to your account. Leave it unset to use your local Gemini CLI default.

### Discussion in full review

Choose a discussion mode in **Team** for full review. A team can mix CLI, model API, local Ollama and A2A connections.

| Mode | When to use it | Proposals sent to each member during discussion |
| --- | --- | --- |
| Open discussion (default) | Compare the full set and let each member choose what to address | All current proposals |
| Focused discussion | Assign one respondent to every proposal and trace their decision | The member's own proposal and one assigned peer's proposal |

With three members, A responds to B, B to C and C to A. If another round is needed, A responds to C, B to A and C to B. Two members always respond to each other. Assignments use the same snapshot for everyone, regardless of response order.

1. Each member quotes their peer, explains why they accept, adapt or challenge the idea and supplies a complete revision. A model can also select a numbered excerpt. The workbench retrieves the original passage and verifies it against the assigned source. Reviewers still need to judge whether the response makes sense.
2. Invalid replies trigger a **Local check** requesting revision. Reviewers and the lead see the relevant replies. Each author receives incoming feedback if another round runs. Focused discussion routes proposals by round. It is not a private channel. Several participants may see the task, files, skills, merged draft and reviews.
3. Open a reply in **Activity** to inspect its sources and follow-up. **Audit** shows how many final reviewers approved the current draft. After a rejection, the next merge and final review include the previous draft and its blockers. A task with unresolved issues ends in **Needs review**. The audit export includes proposals, quotes and revisions. Check its contents before sharing.

**Design references** include cross-CLI threads in [Agent Relay](https://github.com/AgentWorkforce/relay#messaging), linked replies in [Agent Mail](https://github.com/Dicklesworthstone/mcp_agent_mail_rust) and context handoffs in [PAL's clink](https://github.com/BeehiveInnovations/pal-mcp-server/blob/main/docs/tools/clink.md). AIHook links messages in the local task record and keeps the existing call limit. No additional service is required.

Run `node --test server/engine.test.mjs server/budget.test.mjs server/cli.test.mjs server/interop.test.mjs server/gateway.test.mjs` to check routing, reviews and transports. These tests use temporary CLI substitutes and loopback services. Verify interoperability with your own providers separately.

### Carry open issues into a new task

1. Open a live task with a result in **History** and enter the next task. On the confirmation screen, select **Include the current task and result as context**. This option is off by default. Expand **Open issues** and check the recipients. The current team and reviewers will receive the previous task, up to 16,000 characters of its result and a separate list of open issues. Even if the result is cut short, the list comes from the full review record.
2. AIHook assigns IDs such as `H1` and `H2` to the carried items. Each entry retains the original member under review, round, review stage and feedback. AIHook reconstructs the list from review events. An agent writing “resolved” in a proposal cannot clear an item.
3. Every final reviewer must check the same merged draft, explain how each issue was resolved or why it no longer applies, and return all required IDs. Missing, duplicate or incorrect IDs trigger revision. Even if the team changes, the carried list stays open until all final reviewers approve. Check **Carried over**, **Checked** and **Open issues** in **Audit** or export the review log.

### Repeat only the final review

A text-only live task qualifies when it used no attachments or skills and the merged draft failed final review. Adaptive tasks also qualify when a budget stopped all final votes after the draft was created. Keep the original task and its complete proposal, response and review history. If there is no merged draft or the record is incomplete, carry the issues into a new task instead.

1. Open **Audit → Review original draft**. Choose **Confirm and review** to keep the text unchanged. To make changes, choose **Edit before review**, edit the text and select **Confirm and review revision**.
2. Before confirming, verify each recipient. AIHook matches current connections by the names of the original members and reviewers. Add any missing connections under the same names. A matching name can point to a different account. Check the service URL and model or the active login for a local CLI.
3. Each reviewer receives the original task, draft under review, relevant proposals, replies, review history and open issues. AIHook makes up to one review call per member under review. Charges may apply. The review creates a separate record and leaves the original unchanged. Remaining objections keep the new record in **Needs review**.

## A2A agents

Enter the JSON-RPC endpoint for the version your agent supports. An Agent Card URL points to a description and cannot receive tasks.

| Version | Send | Poll when needed |
| --- | --- | --- |
| [A2A 0.3](https://a2a-protocol.org/v0.3.0/specification/) | `message/send` | `tasks/get` |
| [A2A 1.0](https://a2a-protocol.org/latest/specification/) | `SendMessage` | `GetTask` |

Each round starts a new message. The gateway reads a direct reply or a completed task's text artifacts, falling back to the completion status message. A task that failed, was canceled or is waiting for input or authentication cannot count as complete.

Within one run, v0.6.0 reuses the server's [`contextId`](https://a2a-protocol.org/latest/topics/life-of-a-task/) if provided. Without it, requests are stateless. Each author has a separate conversation from their reviewer. A reviewer checking two members gets a distinct context for each. The workbench keeps remote context IDs out of task history and starts fresh for each new run. Remote retention depends on the service.

The workbench stops the run if a conversation changes ID or the same connection assigns one ID to different roles. If you see “Invalid or mismatched A2A conversation ID”, check that the service gives each new conversation a distinct ID and preserves it on follow-up messages.

Agent Card discovery, tenant parameters, push subscriptions and remote cancellation are currently unavailable. Check the previous task on the remote service before changing versions and resubmitting.

## MCP tools

1. Under **工具库 → MCP 工具**, select the service and click **获取工具** (List tools). This contacts the service even if you are viewing a demo.
2. Choose a tool, expand **参数格式** (Argument schema) and enter a JSON object matching its `inputSchema`.
3. Review the source, permissions, arguments and possible writes. Check the box to authorize one call, then click **执行工具** (Run tool). The gateway never automatically replays a failed tool call.
4. Treat both text and structured results as external input. Review the output before choosing **附加到任务** (Attach to task) to include it as a text attachment.

Each list or call starts a fresh [MCP initialization](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle). The client requests `2025-11-25` and accepts `2025-06-18` or `2025-03-26` if negotiated. It handles JSON and SSE responses over [Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports), retains the session ID and attempts to close the session when done. The [tool methods](https://modelcontextprotocol.io/specification/2025-11-25/server/tools) are `tools/list` (up to 20 pages) and `tools/call`.

The client does not support stdio, legacy standalone SSE endpoints, OAuth sign-in, server-initiated calls, resource browsing or displaying binary tool results.

## Local command-line agents

On macOS or Linux, configure and sign in to `codex`, `claude` or `gemini` in a terminal, then start the workbench in the same environment. Choose your program's **本地 CLI** (Local CLI) preset and click **检测本机 CLI** (Check local CLI). Each program uses the active login and environment. To use different accounts for the same provider, create a separate API connection for each.

The version check runs only `--version` in a temporary directory with a five-second timeout. Success confirms the program printed a version. Sign-in, credit, model access and support for the options below still need separate verification.

| Program | Non-interactive mode | Restrictions requested by AIHook Shell |
| --- | --- | --- |
| [Codex](https://developers.openai.com/codex/noninteractive/) | Read-only `exec` session, ephemeral for single calls | Skips user configuration and disables subagents, the shell, apps, hooks, local image viewing and web search. See the [configuration reference](https://developers.openai.com/codex/config-reference/). |
| [Claude Code](https://code.claude.com/docs/en/cli-reference) | `-p` with JSON output | Disables built-in tools, MCP, slash commands, hooks and session saving. Passes an empty set of settings sources and leaves [bare mode](https://code.claude.com/docs/en/headless) off to use the existing login. |
| [Gemini CLI](https://geminicli.com/docs/cli/headless/) | `--approval-mode plan` with JSON output | Trusts a new private working directory for this run only. Uses [temporary settings](https://geminicli.com/docs/reference/configuration/) to disable hooks, extensions, MCP and Skills and loads a [policy](https://geminicli.com/docs/reference/policy-engine/) that denies tool calls. |

The workbench searches the system `PATH` for fixed executable names, excluding relative directories and npm project `.bin` directories. It accepts no custom executable paths or extra flags. Task and Skill text go through standard input without shell interpretation or raw binary attachments. In Gemini input, `@` becomes `\u0040` to avoid local file references.

The CLI runs in a temporary directory outside your project. Cancellation or timeout terminates the process group. AIHook cleans up the directory after the call or reusable session ends and leaves CLI diagnostics out of the task record. A policy conflict may cause the call to fail. AIHook will not relax restrictions and retry.

These options do not provide OS-level isolation. Use only trusted programs and configurations. The CLI runs as your user and may use personal credentials, global context or administrator policies, write its own logs or caches and send text to its provider.

## Local discovery and Ollama

Open **智能体 → 扫描本机智能体** (Scan local agents). The scanner checks a fixed set of commands with `--version`. If Claude Code or OpenCode has a placeholder npm launcher, it looks for the matching native executable in the same installation, checking its declared version and platform. Broken launchers, such as a stale Pi link, appear as launch failures. Raw probe logs stay out of the browser. Scan results disappear when the service exits.

The scan reads the [Ollama model list](https://docs.ollama.com/api/tags) at `127.0.0.1:11434`. Models added here use the [native chat API](https://docs.ollama.com/api/chat) and AIHook checks the model name and digest on each request. During audits it asks for a structured verdict and applies the usual evidence checks. The default [thinking controls](https://docs.ollama.com/capabilities/thinking) are `low` for GPT-OSS and `think: false` for other models. A manually configured **Ollama** preset with `/v1` uses the OpenAI-compatible API.

## Quotas, limits and troubleshooting

**A recognized credit or token exhaustion signal stops the live run.** This includes HTTP 402, explicit billing codes such as `insufficient_quota` or `insufficient_balance` and recognized standalone exhaustion notices. The workbench cancels local parallel requests and terminates the CLI process group for that call. It does not retry, switch accounts or fall back to a demo.

AIHook relies on service responses and does not poll account balances. A discussion of token usage, context truncation or HTTP 429 on its own does not establish depletion. Other request errors follow the normal failure path and stop the task. Work already received by a remote service may continue and incur charges after local cancellation. Check remote status before repeating any operation, especially a tool that writes data.

| Scope | Limit |
| --- | --- |
| Model API, A2A or local CLI call | 120 seconds |
| MCP operation | 60 seconds |
| HTTP traffic | 20 MiB request body, 1 MiB of response bodies in total per operation |
| CLI traffic | 1 MiB of standard input and 1 MiB of combined output |
| Individual text result | 65,536 UTF-16 code units |

For HTTP 401 or 403, check the key, account permissions and destination. For HTTP 404, check the base path, API type and whether you supplied a suffix the client already appends. For JSON-RPC errors, check the A2A version or MCP tool name and arguments. The gateway withholds raw remote error bodies from the UI to limit accidental exposure of credentials or task content.

Run the following from the repository root to check request construction, parsing, error handling, CLI arguments and environment, cancellation and cleanup.

```sh
node --test server/gateway.test.mjs server/cli.test.mjs
```

These tests use temporary loopback services and stand-in executables. They do not contact real accounts or installed agents. To verify a deployment separately, use an authorized account and a small task with a known answer.
