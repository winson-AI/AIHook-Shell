import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { commandDirectories, locateCommand } from './local.mjs'
import { quotaDiagnostic, quotaMessage, quotaNotice } from './quota.mjs'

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

async function prepareGemini(cwd) {
  // Only this newly created directory receives transient workspace settings.
  // Keep the existing account and any managed settings in place.
  const config = join(cwd, '.gemini')
  await mkdir(config)
  const off = { enabled: false }
  await writeFile(
    join(config, 'settings.json'),
    JSON.stringify({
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

function execute(name, options, input, signal, probe) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(cancelled())
    const failure = new Error(name + ' 调用失败，请检查 CLI 版本、登录及权限')
    const args = probe ? ['--version'] : programs[name].args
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
        // Never include potentially sensitive diagnostic output in task logs.
        if (stream === child.stdout) chunks.push(chunk)
        if (probe || error) return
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
      if (error || code !== 0) return reject(error || failure)
      resolve(output)
    })
    child.stdin.end(input)
  })
}

async function run(name, input, signal, probe = false) {
  if (process.platform === 'win32') throw new Error('本地 CLI 连接目前仅支持 macOS 和 Linux')
  if (signal?.aborted) throw cancelled()
  const cwd = await mkdtemp(join(tmpdir(), 'aihook-cli-'))
  try {
    const env = environment(name, probe)
    if (name === 'gemini' && !probe) await prepareGemini(cwd)
    const output = await execute(name, { cwd, env }, input, signal, probe)
    if (probe) return /\d+\.\d+\.\d+/.test(output)
    let text = output
    if (name !== 'codex') {
      let parsed
      try {
        parsed = JSON.parse(output)
      } catch {
        /* Only accept the final response. */
      }
      text = name === 'gemini' ? parsed?.response : parsed?.result
      if (name === 'claude' && parsed?.is_error && needsLogin(text)) throw new Error(claudeLogin)
      if (parsed?.error || parsed?.is_error) throw new Error(name + ' 未成功完成请求')
    }
    if (typeof text !== 'string' || !text.trim()) throw new Error(name + ' 未返回可用文本')
    if (quotaNotice(text)) throw new Error(quotaMessage)
    if (text.length > 65536) throw new Error(name + ' 返回文本过长，请缩小任务范围')
    if (Object.entries(env).some(([key, value]) => /_KEY$|_TOKEN$/.test(key) && text.includes(value))) {
      throw new Error(name + ' 响应中包含连接凭据，内容已拦截')
    }
    return text.trim()
  } finally {
    await rm(cwd, { recursive: true, force: true })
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

export async function invokeCli(endpoint, { system = '', prompt, signal }) {
  const name = endpoint.model
  if (endpoint.kind !== 'cli' || typeof name !== 'string' || !Object.hasOwn(programs, name)) {
    throw new Error('不支持的本地 CLI')
  }
  if (typeof system !== 'string' || typeof prompt !== 'string' || !prompt.trim())
    throw new Error('请提供任务文本')
  const input = '仅作文本协作，不使用工具或读取本地文件。\n' + system + '\n\n' + prompt
  if (Buffer.byteLength(input) > 1024 * 1024) throw new Error('CLI 输入超过 1 MiB')
  // In Gemini CLI, an @ reference may be interpreted as a local file request.
  return run(name, name === 'gemini' ? input.replaceAll('@', '\\u0040') : input, signal)
}
