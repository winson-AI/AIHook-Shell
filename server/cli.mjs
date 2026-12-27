import { modelsFor, routeFor } from './routes.mjs'
import { rateLimit } from './rate.mjs'
import { codexTurn, sessionFor, transfer, remember, textRole } from './context.mjs'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { commandDirectories, locateCommand } from './local.mjs'
import { quotaDiagnostic, quotaError, quotaMessage, quotaNotice } from './quota.mjs'

// No request data becomes an executable, command-line option, path or shell script.
const programs = {
  codex: {
    env: ['CODEX_HOME', 'CODEX_API_KEY', 'OPENAI_API_KEY'],
    args: [
      'exec',
      '--ephemeral',
      '--skip-git-repo-check',
      '--sandbox',
      'read-only',
      '--ignore-user-config',
      '--no-subagents',
      '--disable',
      'shell_tool',
      '--disable',
      'apps',
      '--disable',
      'hooks',
      '--disable',
      'view_image',
      '-c',
      'web_search="disabled"',
      '--color',
      'never',
      '-',
    ],
  },
  claude: {
    env: ['CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY'],
    args: [
      '-p',
      '--tools',
      '',
      '--disallowedTools',
      'mcp__*',
      '--strict-mcp-config',
      '--setting-sources',
      '',
      '--settings',
      '{"disableAllHooks":true}',
      '--disable-slash-commands',
      '--no-session-persistence',
      '--output-format',
      'json',
    ],
  },
  gemini: {
    env: [
      'GEMINI_CLI_HOME',
      'GEMINI_API_KEY',
      'GOOGLE_API_KEY',
      'GOOGLE_CLOUD_PROJECT',
      'GEMINI_CLI_SYSTEM_SETTINGS_PATH',
      'GEMINI_CLI_SYSTEM_DEFAULTS_PATH',
    ],
    args: [
      '--approval-mode',
      'plan',
      '--extensions',
      'none',
      '--allowed-mcp-server-names',
      'aihook-disabled',
      '--admin-policy',
      '.gemini/deny.toml',
      '--output-format',
      'json',
      '-p',
      '仅依据标准输入的任务与资料直接回答，不调用工具，不访问文件。',
    ],
  },
}

function environment(name, probe) {
  const allowed = [
    'HOME',
    'USER',
    'LOGNAME',
    'LANG',
    'LC_ALL',
    'TMPDIR',
    'XDG_CONFIG_HOME',
    'XDG_DATA_HOME',
    'SSL_CERT_FILE',
    'NODE_EXTRA_CA_CERTS',
    'HTTPS_PROXY',
    'HTTP_PROXY',
    'NO_PROXY',
    ...programs[name].env,
  ]
  const env = { NO_COLOR: '1', TERM: 'dumb' }
  for (const key of allowed) {
    if (probe && /_KEY$|_TOKEN$/.test(key)) continue
    if (process.env[key]) env[key] = process.env[key]
  }
  // In npm scripts, project-local executables precede installed CLIs on PATH.
  env.PATH = commandDirectories().join(delimiter)
  if (name === 'gemini' && !probe) env.GEMINI_CLI_TRUST_WORKSPACE = 'true'
  return env
}

async function prepareGemini(cwd, compact) {
  // Only this newly created directory receives transient workspace settings.
  // Keep the existing account and any managed settings in place.
  const config = join(cwd, '.gemini')
  await mkdir(config, { recursive: true })
  const off = { enabled: false }
  await writeFile(
    join(config, 'settings.json'),
    JSON.stringify({
      ...(compact && {
        context: { includeDirectoryTree: false },
        model: { maxSessionTurns: 1, skipNextSpeakerCheck: true },
        general: { maxAttempts: 1, retryFetchErrors: false },
        experimental: { autoMemory: false },
      }),
      hooksConfig: off,
      tools: { core: [] },
      admin: { extensions: off, skills: off, mcp: off },
    }),
  )
  await writeFile(join(config, 'deny.toml'), '[[rule]]\ntoolName = "*"\ndecision = "deny"\npriority = 999\n')
}

const cancelled = () => new DOMException('CLI 请求已取消', 'AbortError')
const claudeLogin = 'Claude Code 登录已失效，请在终端运行 claude auth login 完成授权后重试'
const needsLogin = (text) =>
  /(?:failed to authenticate: this login reached its time limit|not logged in|please (?:run|use) (?:claude auth login|\/login))/i.test(
    text,
  )

const count = (value) => Number.isSafeInteger(value) && value >= 0

// Return no reading for missing/invalid counters so the caller can estimate.
// Keep cached tokens inside the input count, regardless of the CLI's convention.
function usageFor(name, data) {
  let inputTokens = 0,
    outputTokens = 0,
    cachedTokens = 0
  if (name === 'gemini') {
    for (const model of Object.values(data?.stats?.models ?? {})) {
      const tokens = model?.tokens
      if (!tokens) return
      const { cached = 0, tool = 0, thoughts = 0, candidates, total = 0 } = tokens
      const prompt =
        tokens.prompt ?? (count(tokens.input) && count(cached) ? tokens.input + cached : undefined)
      if (![prompt, cached, candidates, thoughts, tool, total].every(count) || cached > prompt) return
      inputTokens += prompt + tool
      outputTokens += Math.max(candidates + thoughts, total - prompt - tool)
      cachedTokens += cached
    }
  } else {
    const usage = data?.usage
    const creation = name === 'claude' ? (usage?.cache_creation_input_tokens ?? 0) : 0
    cachedTokens = (name === 'claude' ? usage?.cache_read_input_tokens : usage?.cached_input_tokens) ?? 0
    if (![usage?.input_tokens, usage?.output_tokens, creation, cachedTokens].every(count)) return
    inputTokens = usage.input_tokens + (name === 'claude' ? creation + cachedTokens : 0)
    outputTokens = usage.output_tokens
  }
  if (!count(inputTokens + outputTokens) || !inputTokens || !outputTokens || cachedTokens > inputTokens)
    return
  return { inputTokens, outputTokens, cachedTokens }
}

// Discard all non-answer events (including reasoning and diagnostics) as they
// arrive. A partial stream is never an answer, even if an agent message arrived.
function codexStream() {
  let answer,
    sessionId,
    usage,
    complete = false
  const fail = () => {
    throw new Error('codex 未成功完成请求')
  }
  return {
    read(line, partial = false) {
      if (!line.trim()) return true
      let event
      try {
        event = JSON.parse(line)
      } catch {
        if (quotaDiagnostic(line)) throw new Error(quotaMessage)
        if (partial) return false
        fail()
      }
      if (event?.type === 'thread.started') sessionId = event.thread_id
      const diagnostic = event?.error?.message ?? event?.error ?? event?.message
      if (quotaError(event) || (typeof diagnostic === 'string' && quotaDiagnostic(diagnostic)))
        throw new Error(quotaMessage)
      if (
        [
          'turn.failed',
          'turn.aborted',
          'turn.cancelled',
          'turn.canceled',
          'turn.interrupted',
          'error',
        ].includes(event?.type)
      ) {
        const temporary = rateLimit(event, 'codex') ?? rateLimit(diagnostic, 'codex')
        if (temporary) throw temporary
        fail()
      }
      if (event?.type === 'item.completed' && event.item?.type === 'agent_message') {
        if (quotaNotice(event.item.text)) throw new Error(quotaMessage)
        answer = event.item.text
      }
      if (event?.type === 'turn.completed') {
        if (complete) fail()
        usage = usageFor('codex', event)
        complete = true
      }
      return true
    },
    finish() {
      if (!complete) fail()
      return { output: answer, usage, sessionId }
    },
  }
}

function execute(name, options, input, signal, probe, metered, compact, session, resumeId, route) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(cancelled())
    const failure = new Error(name + ' 调用失败，请检查 CLI 版本、登录及权限')
    const args = probe ? ['--version'] : [...programs[name].args]
    if (route?.model) {
      if (name === 'gemini') args.unshift('--model', route.model)
      if (name === 'codex') args.splice(-1, 0, '--model', route.model)
    }
    if (name === 'codex' && route?.tier === 'light') args.splice(-1, 0, '--effort', 'low')
    const streamAnswer = metered && name === 'codex' && !probe ? codexStream() : null
    if (streamAnswer) args.splice(1, 0, '--json')
    if (compact && name === 'codex') {
      args.unshift('-a', 'never')
      if (session) args.splice(args.indexOf('--ephemeral'), 1)
      args.splice(
        -1,
        0,
        '--disable',
        'plugins',
        // Use the lean text-only CLI path. No incremental tool catalog,
        // code executor, image generator or sleep tool is needed for votes.
        '--disable',
        'incremental_tools',
        '--disable',
        'code_mode_host',
        '--disable',
        'unified_exec',
        '--disable',
        'image_generation',
        '--disable',
        'sleep_tool',
        // No shell or interactive escalation in a read-only text role.
        '--disable',
        'goals',
        '-c',
        'approval_policy="never"',
        '-c',
        'skills.include_instructions=false',
        '-c',
        'skills.max_context_tokens=1',
        '-c',
        'project_doc_max_bytes=0',
        '--enable',
        'skip_host_skill_discovery',
        '-c',
        'model_instructions_file=' + JSON.stringify(join(options.cwd, 'role.md')),
      )
      if (resumeId) {
        // Fresh-only preferences are inherited by the thread. Codex rejects
        // --no-subagents and --no-read-memories on an explicit resume.
        args.splice(args.indexOf('--no-subagents'), 1)
        args.splice(-1, 0, 'resume', resumeId)
      } else args.splice(-1, 0, '--no-read-memories')
    }
    if (resumeId && name === 'gemini') args.unshift('--resume', resumeId)
    let child
    try {
      const { path } = locateCommand(name, options.env.PATH.split(delimiter))
      if (!path) return reject(failure)
      child = spawn(path, args, { ...options, detached: true, shell: false, stdio: 'pipe' })
    } catch {
      return reject(failure)
    }

    const chunks = []
    let total = 0
    let error
    let authError = false
    let rateLimited
    function stop(reason) {
      if (error) return
      error = reason
      if (!child.pid) return
      // Detached POSIX children have their own process group. Terminate the
      // entire group, including any CLI worker still holding its pipes open.
      try {
        process.kill(-child.pid, 'SIGKILL')
      } catch {
        /* Already exited. */
      }
    }
    const abort = () => stop(cancelled())
    const timer = setTimeout(() => stop(new Error(name + ' 请求超时')), probe ? 5000 : 120_000)
    signal?.addEventListener('abort', abort, { once: true })
    child.once('error', () => stop(failure))
    for (const stream of [child.stdout, child.stderr]) {
      let pending = ''
      stream.setEncoding('utf8')
      stream.on('error', () => stop(failure))
      stream.on('data', (chunk) => {
        total += Buffer.byteLength(chunk)
        if (total > 1024 * 1024) return stop(new Error(name + ' 输出超过 1 MiB'))
        if (streamAnswer && stream === child.stdout) {
          if (error) return
          const lines = (pending + chunk).split(/\r?\n/)
          pending = lines.pop()
          try {
            for (const line of lines) streamAnswer.read(line)
            if ((pending.length <= 2048 || pending.endsWith('}')) && streamAnswer.read(pending, true))
              pending = ''
          } catch (e) {
            stop(e)
          }
          return
        }
        // Never include potentially sensitive diagnostic output in task logs.
        if (stream === child.stdout) chunks.push(chunk)
        if (probe || error) return
        if (stream === child.stderr) rateLimited = rateLimit(pending + chunk, name) ?? rateLimited
        if (name === 'claude' && stream === child.stderr && needsLogin(pending + chunk)) authError = true
        // A CLI may wait or retry after a billing error. End its process group
        // on the first complete diagnostic, including fragmented UTF-8 lines.
        if (stream === child.stdout && name === 'codex') {
          if (total <= 2048 && chunk.endsWith('\n') && quotaNotice(chunks.join('')))
            stop(new Error(quotaMessage))
          return
        }
        const lines = (pending + chunk).split(/\r?\n/)
        pending = lines.pop()
        if (
          lines.some(quotaDiagnostic) ||
          ((pending.length <= 2048 || pending.endsWith('}')) && quotaDiagnostic(pending))
        ) {
          stop(new Error(quotaMessage))
        }
      })
      stream.on('end', () => {
        if (streamAnswer && stream === child.stdout && !error) {
          try {
            streamAnswer.read(pending)
          } catch (e) {
            stop(e)
          }
        }
        if (!probe && stream === child.stderr && quotaDiagnostic(pending)) stop(new Error(quotaMessage))
      })
    }
    child.stdin.on('error', () => stop(failure))
    child.once('close', (code) => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      const output = chunks.join('').trim()
      if (
        !error &&
        !probe &&
        (code !== 0 || name !== 'codex' ? quotaDiagnostic(output) : quotaNotice(output))
      ) {
        return reject(new Error(quotaMessage))
      }
      if (!error && !probe && code !== 0 && name === 'claude' && (authError || needsLogin(output)))
        return reject(new Error(claudeLogin))
      if (!error && code !== 0) return reject(rateLimit(output, name) ?? rateLimited ?? failure)
      if (error || code !== 0) return reject(error || failure)
      try {
        resolve(streamAnswer ? streamAnswer.finish() : { output })
      } catch (e) {
        reject(e)
      }
    })
    child.stdin.end(input)
  })
}

async function run(name, input, signal, probe = false, onUsage, compact = false, session, resumeId, request) {
  if (process.platform === 'win32') throw new Error('本地 CLI 连接目前仅支持 macOS 和 Linux')
  if (signal?.aborted) throw cancelled()
  const cwd = session?.cwd ?? (await mkdtemp(join(tmpdir(), 'aihook-cli-')))
  try {
    const env = environment(name, probe)
    if (name === 'gemini' && !probe) await prepareGemini(cwd, compact)
    if (compact) {
      const file = join(cwd, 'role.md')
      await writeFile(file, textRole, { mode: 0o600 })
      if (name === 'gemini') env.GEMINI_SYSTEM_MD = file
    }
    const metered = typeof onUsage === 'function'
    let { output, usage, sessionId } = await execute(
      name,
      { cwd, env },
      input,
      signal,
      probe,
      metered,
      compact,
      session,
      resumeId,
      request?.route,
    )
    if (probe) return /\d+\.\d+\.\d+/.test(output)
    let text = output
    let measured = usage
    if (name !== 'codex') {
      let parsed
      try {
        parsed = JSON.parse(output)
      } catch {
        /* Only accept the final response. */
      }
      text = name === 'gemini' ? parsed?.response : parsed?.result
      if (name === 'claude' && parsed?.is_error && needsLogin(text)) throw new Error(claudeLogin)
      if (parsed?.error || parsed?.is_error)
        throw rateLimit(parsed, name) ?? new Error(name + ' 未成功完成请求')
      if (name === 'gemini') sessionId = parsed?.session_id
      if (metered) measured = usageFor(name, parsed)
    }
    if (typeof text !== 'string' || !text.trim()) throw new Error(name + ' 未返回可用文本')
    if (quotaNotice(text)) throw new Error(quotaMessage)
    if (text.length > 65536) throw new Error(name + ' 返回文本过长，请缩小任务范围')
    if (Object.entries(env).some(([key, value]) => /_KEY$|_TOKEN$/.test(key) && text.includes(value))) {
      throw new Error(name + ' 响应中包含连接凭据，内容已拦截')
    }
    if (resumeId && sessionId !== resumeId) throw new Error(name + ' 未成功完成请求')
    if (name === 'codex' && resumeId) measured = codexTurn(session.last.totals, usage)
    if (measured) onUsage(measured)
    if (session) remember(session, sessionId, request.prompt, text.trim(), request.systemPrefix ?? '', usage)
    return text.trim()
  } catch (error) {
    // A failed turn may have changed the CLI's local history. Its retry
    // receives a full request in a new native conversation.
    if (session) session.last = undefined
    throw error
  } finally {
    if (!session || signal.aborted) await rm(cwd, { recursive: true, force: true })
  }
}

export async function probeCli() {
  const entries = await Promise.all(
    Object.keys(programs).map(async (name) => [
      name,
      await run(name, '', undefined, true).catch(() => false),
    ]),
  )
  return Object.fromEntries(entries)
}

export async function invokeCli(endpoint, request) {
  const { system = '', prompt, signal, onUsage } = request
  const name = endpoint.model
  if (endpoint.kind !== 'cli' || typeof name !== 'string' || !Object.hasOwn(programs, name)) {
    throw new Error('不支持的本地 CLI')
  }
  if (typeof system !== 'string' || typeof prompt !== 'string' || !prompt.trim())
    throw new Error('请提供任务文本')
  const compact = request.compactCli === true && (name === 'codex' || name === 'gemini')
  const route = request.route ?? routeFor(modelsFor(name), request.stage, compact && request.tiered)
  request = { ...request, route }
  const session = compact ? await sessionFor(name, request) : undefined
  const { message, id } = transfer(session, { ...request, system })
  const input = '仅作文本协作，不使用工具或读取本地文件。\n' + message
  if (Buffer.byteLength(input) > 1024 * 1024) throw new Error('CLI 输入超过 1 MiB')
  // In Gemini CLI, an @ reference may be interpreted as a local file request.
  return run(
    name,
    name === 'gemini' ? input.replaceAll('@', '\\u0040') : input,
    signal,
    false,
    onUsage,
    compact,
    session,
    id,
    request,
  )
}
