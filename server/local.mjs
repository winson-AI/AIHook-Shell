import { accessSync, constants, lstatSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { homedir, tmpdir } from 'node:os'
import { basename, delimiter, dirname, isAbsolute, join } from 'node:path'
import { promisify, stripVTControlCharacters } from 'node:util'
import { quotaDiagnostic, quotaError, quotaMessage } from './quota.mjs'

const run = promisify(execFile)
const catalog = new Map([
  ['codex', 'Codex'],
  ['claude', 'Claude Code'],
  ['gemini', 'Gemini CLI'],
  ['opencode', 'OpenCode'],
  ['openclaw', 'OpenClaw'],
  ['hermes', 'Hermes'],
  ['cursor-agent', 'Cursor Agent'],
  ['prime-agent', 'Prime Agent'],
  ['ollama', 'Ollama'],
  ['pi', 'Pi'],
  ['happy', 'Happy'],
  ['paseo', 'Paseo'],
  ['openhands', 'OpenHands'],
  ['deepseek', 'DeepSeek CLI'],
  ['qwen', 'Qwen Code'],
  ['kimi', 'Kimi CLI'],
  ['copilot', 'Copilot CLI'],
  ['goose', 'Goose'],
  ['aider', 'Aider'],
  ['kiro-cli', 'Kiro CLI'],
  ['qodercli', 'Qoder CLI'],
  ['droid', 'Droid'],
])
const apps = [
  'ChatGPT',
  'ChatGPT (Classic)',
  'Claude',
  'Codex',
  'Gemini',
  'Cursor',
  'Kiro',
  'Ollama',
  'Trae',
  'Antigravity IDE',
  'Devin',
  'Qoder',
  'Qoder IDE',
  'Verdent',
  'WorkBuddy',
  'CatPawAI',
  'Wukong',
  'CodeGenie Toolbox',
  'Windsurf',
  'OpenCode',
  'OpenClaw',
  'CodeBuddy',
  'FreeChat',
  'LM Studio',
  'Cherry Studio',
  'DeepSeek',
]
const adapters = new Set(['codex', 'claude', 'gemini'])
const versionPattern = /\b(?:v)?(\d{1,5}\.\d{1,3}\.\d{1,5}(?:-[a-z0-9.]{1,20})?)\b/i
const filename = (id) => (id === 'opencode' ? 'opencode-ai' : '@anthropic-ai/claude-code')
const readJSON = (path) => JSON.parse(readFileSync(path, 'utf8'))
function executable(path) {
  try {
    accessSync(path, constants.X_OK)
    return statSync(path).isFile()
  } catch {
    return false
  }
}
// Some npm installations leave a small bootstrap file instead of linking the
// platform package. Only accept the exact optional dependency and version.
function nativePayload(id, entry) {
  if (!['opencode', 'claude'].includes(id)) return
  try {
    const script = realpathSync(entry)
    if (basename(script) !== id + '.exe' || statSync(script).size > 16384) return
    const root = dirname(dirname(script)),
      manifest = readJSON(join(root, 'package.json'))
    if (manifest.name !== filename(id)) return
    const suffix = process.platform + '-' + process.arch
    const name = (id === 'opencode' ? 'opencode-' : '@anthropic-ai/claude-code-') + suffix
    const directory = join(root, 'node_modules', name)
    const child = readJSON(join(directory, 'package.json'))
    if (child.name !== name || !child.version || manifest.optionalDependencies?.[name] !== child.version)
      return
    const path = join(directory, id === 'opencode' ? 'bin/opencode' : 'claude')
    if (executable(path)) return path
  } catch {
    /* absent or unrecognized native dependency */
  }
}
export function commandDirectories(env = process.env) {
  const home = env.HOME || homedir()
  const extra = ['.local/bin', '.npm-global/bin', 'Library/pnpm/bin', '.opencode/bin', '.bun/bin'].map((d) =>
    join(home, d),
  )
  return [
    ...new Set([
      ...(env.PATH || '').split(delimiter),
      ...extra,
      '/opt/homebrew/bin',
      '/usr/local/bin',
      '/usr/bin',
      '/bin',
    ]),
  ].filter(
    (dir) =>
      isAbsolute(dir) &&
      basename(dir) !== '.bin' &&
      !dir.split('/').includes('node_modules') &&
      dir !== process.cwd(),
  )
}
export function locateCommand(id, dirs = commandDirectories()) {
  if (!catalog.has(id)) throw Error('不支持此命令')
  let broken
  for (const dir of dirs) {
    const launcher = join(dir, id)
    if (!executable(launcher)) {
      try {
        if (lstatSync(launcher).isSymbolicLink()) broken ??= launcher
      } catch {}
      continue
    }
    const native = nativePayload(id, launcher)
    return { path: native || launcher, native: !!native }
  }
  return { broken }
}
const displayPath = (value) =>
  value?.startsWith(homedir() + '/') ? '~' + value.slice(homedir().length) : value
const probeEnv = (dirs) => ({
  HOME: process.env.HOME,
  USER: process.env.USER,
  TMPDIR: tmpdir(),
  PATH: dirs.join(delimiter),
  NO_COLOR: '1',
  TERM: 'dumb',
  DISABLE_AUTOUPDATER: '1',
  OPENCODE_DISABLE_AUTOUPDATE: '1',
  OLLAMA_HOST: '127.0.0.1:11434',
  OLLAMA_NO_CLOUD: '1',
})
export async function inspectCli(id, { dirs = commandDirectories(), signal } = {}) {
  const { path, native, broken } = locateCommand(id, dirs)
  const base = {
    id,
    name: catalog.get(id),
    kind: 'cli',
    adapter: adapters.has(id),
    path: displayPath(path || broken),
  }
  if (!path)
    return {
      ...base,
      status: broken ? 'failed' : 'missing',
      detail: broken ? '启动链接已失效，目标程序不存在。' : '未在命令搜索路径中找到 ' + id + '。',
    }
  const cwd = await mkdtemp(join(tmpdir(), 'aihook-version-'))
  try {
    const result = await run(path, ['--version'], {
      cwd,
      env: probeEnv(dirs),
      encoding: 'utf8',
      timeout: 12000,
      maxBuffer: 128 * 1024,
      signal,
      killSignal: 'SIGKILL',
    })
    const output = stripVTControlCharacters(result.stdout + '\n' + result.stderr)
    if (output.split('\n').some(quotaDiagnostic)) throw Error(quotaMessage)
    const version = output.match(versionPattern)?.[1]
    if (!version) throw Error('invalid version')
    return {
      ...base,
      status: 'ready',
      version,
      detail:
        (native ? '已从安装包中找到匹配的原生程序。' : '') +
        '已执行 ' +
        id +
        ' --version。' +
        (base.adapter ? '可添加为 CLI 连接。' : '仅验证程序启动，协作需另接 API 或 A2A。'),
    }
  } catch (error) {
    if (signal?.aborted) signal.throwIfAborted()
    if (
      error.message === quotaMessage ||
      [error.stdout, error.stderr].some((t) => t?.split('\n').some(quotaDiagnostic))
    )
      throw Error(quotaMessage)
    return {
      ...base,
      status: 'failed',
      detail: error.killed ? '启动检查超过 12 秒。' : '未能读取版本，请检查命令安装和运行环境。',
    }
  } finally {
    await rm(cwd, { force: true, recursive: true })
  }
}
async function desktopApps(signal) {
  if (process.platform !== 'darwin') return []
  const procs = await run('/bin/ps', ['-ax', '-o', 'comm='], { timeout: 3000, maxBuffer: 2 ** 20, signal })
    .then((p) => p.stdout.split('\n'))
    .catch(() => [])
  const items = []
  for (const name of apps) {
    const path = ['/Applications', join(homedir(), 'Applications')]
      .map((dir) => join(dir, name + '.app'))
      .find((dir) => safeFile(join(dir, 'Contents/Info.plist')))
    if (!path) continue
    const status = procs.some((p) => p.trim().startsWith(path + '/Contents/MacOS/')) ? 'running' : 'installed'
    const version = await run(
      '/usr/bin/plutil',
      ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', join(path, 'Contents/Info.plist')],
      { timeout: 1600, signal },
    )
      .then(({ stdout }) => stdout.trim().match(/^[\w.()+ -]{1,36}$/)?.[0])
      .catch(() => undefined)
    items.push({
      id: 'app:' + name,
      name,
      kind: 'app',
      status,
      version,
      adapter: false,
      path: displayPath(path),
      detail: '读取应用包版本与进程状态，未打开窗口或访问账号。',
    })
  }
  return items
}
function safeFile(path) {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

export async function ollama(resource, signal, data) {
  const abort = AbortSignal.timeout(data ? 120000 : 2500)
  const response = await fetch('http://127.0.0.1:11434/api/' + resource, {
    signal: signal ? AbortSignal.any([abort, signal]) : abort,
    redirect: 'error',
    method: data ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
  })
  if (response.status === 402) {
    await response.body?.cancel()
    throw Error(quotaMessage)
  }
  const parts = []
  let size = 0
  for await (const part of response.body) {
    if ((size += part.length) > 1024 * 1024) throw Error('本机模型响应过长')
    parts.push(part)
  }
  const value = JSON.parse(Buffer.concat(parts).toString())
  if (quotaError(value)) throw Error(quotaMessage)
  if (!response.ok) throw Error('本机 Ollama 请求未成功')
  return value
}
export function localModels(tags) {
  if (!Array.isArray(tags?.models)) return []
  const byName = new Map()
  // Ollama can publish two runners under one name and a synthetic llamacpp digest alias.
  for (const m of tags.models) {
    if (
      !m ||
      m.remote_host ||
      m.remote_model ||
      typeof m.name !== 'string' ||
      /cloud|^llamacpp:[0-9a-f]{64}$/i.test(m.name)
    )
      continue
    if (
      !/^[a-z0-9][a-z0-9._:/-]{0,158}$/i.test(m.name) ||
      !(m.size > 1024 * 1024) ||
      !m.digest ||
      typeof m.digest !== 'string'
    )
      continue
    if (!byName.has(m.name) || m.details?.runner === 'ggml') byName.set(m.name, m)
  }
  return [...byName.values()].sort((a, b) => a.size - b.size)
}
const modelInfo = (m) => ({
  kind: 'model',
  name: m.name,
  id: 'ollama:' + m.name,
  status: 'installed',
  adapter: true,
  version: (m.size / 2 ** 30).toFixed(1) + ' GiB',
  detail: 'Ollama · 127.0.0.1:11434 · ' + (m.details?.quantization_level || '本机权重'),
})
export function chatAnswer(data, onUsage) {
  const answer = data.message?.content
  if (typeof answer === 'string' && quotaDiagnostic(answer)) throw Error(quotaMessage)
  if (data.done_reason === 'length') throw Error('本机模型输出已截断')
  if (!data.done || typeof answer !== 'string' || !answer.trim()) throw Error('本机模型未返回有效文本。')
  const { prompt_eval_count: inputTokens, eval_count: outputTokens } = data
  if (
    typeof onUsage === 'function' &&
    [inputTokens, outputTokens].every((n) => Number.isSafeInteger(n) && n > 0) &&
    Number.isSafeInteger(inputTokens + outputTokens)
  )
    onUsage({ inputTokens, outputTokens, cachedTokens: 0 })
  return answer
}

export function createDiscovery({ request = ollama, inspect = inspectCli, desktop = desktopApps } = {}) {
  let snapshot = null,
    checking = false
  const verified = new Map()
  const exclusive = async (work) => {
    if (checking) throw Error('正在扫描或等待模型回复，请稍后再试。')
    checking = true
    try {
      return await work()
    } finally {
      checking = false
    }
  }
  async function scan(signal) {
    return exclusive(async () => {
      const internal = new AbortController()
      const combined = signal ? AbortSignal.any([internal.signal, signal]) : internal.signal
      const ids = [...catalog.keys()]
      const cli = []
      try {
        for (let i = 0; i < ids.length; i += 4) {
          combined.throwIfAborted()
          cli.push(...(await Promise.all(ids.slice(i, i + 4).map((id) => inspect(id, { signal: combined })))))
        }
        const installed = await desktop(combined)
        let modelState = 'unavailable'
        let modelIssue
        const models = await request('tags', combined)
          .then((tags) => {
            if (!Array.isArray(tags?.models)) {
              modelIssue = 'invalid'
              return []
            }
            const filtered = localModels(tags)
            modelState = filtered.length ? 'ready' : 'empty'
            return filtered
          })
          .catch((e) => {
            if (e.message === quotaMessage) throw e
            modelIssue = 'port'
            return []
          })
        combined.throwIfAborted()
        if (modelIssue) {
          const runtime = cli.find((c) => c.id === 'ollama')
          if (runtime?.status === 'ready')
            runtime.detail +=
              modelIssue === 'invalid'
                ? ' Ollama 返回的模型列表格式不合法，请检查服务后重新扫描。'
                : ' 本机默认端口未响应，请启动 Ollama 后重新扫描。'
        }
        const items = models.map((m) => {
          const record = verified.get(m.name)
          if (record?.detail && record.digest === m.digest)
            return { ...modelInfo(m), status: 'ready', detail: record.detail }
          const info = modelInfo(m)
          verified.set(m.name, { digest: m.digest })
          return info
        })
        snapshot = {
          time: Date.now(),
          items: [...cli, ...items, ...installed],
          modelState,
          ...(modelIssue && { modelIssue }),
        }
        return snapshot
      } finally {
        internal.abort()
      }
    })
  }
  async function ping(id, signal) {
    return exclusive(async () => {
      const item = snapshot?.items.find((e) => e.kind === 'model' && e.id === id)
      if (!item) throw Error('请先扫描，并选择已找到的本机模型。')
      const record = verified.get(item.name)
      let match
      try {
        const models = localModels(await request('tags', signal))
        match = record && models.find((m) => m.name === item.name && m.digest === record.digest)
        if (!match) throw Error('本机模型已变更，请重新扫描。')
      } catch (error) {
        verified.delete(item.name)
        item.status = 'installed'
        item.detail = '未能确认本机模型，请重新扫描。'
        throw error
      }
      item.status = 'installed'
      item.detail = modelInfo(match).detail
      verified.set(item.name, { digest: match.digest })
      const start = Date.now()
      const data = await request('chat', signal, {
        model: match.name,
        stream: false,
        think: match.name.startsWith('gpt-oss') ? 'low' : false,
        messages: [{ role: 'user', content: 'AIHook 本机连通测试。只回复 AIHOOK_READY，不要添加其他内容。' }],
        options: { num_predict: 120, temperature: 0 },
        keep_alive: '2m',
      })
      if (quotaDiagnostic(data.message?.content || '')) throw Error(quotaMessage)
      if (data.done !== true || !/^AIHOOK_READY[。.!！]?$/.test(data.message?.content?.trim() || '')) {
        item.status = 'installed'
        item.detail = '未收到约定的报到回复，请检查模型对指令的支持。'
        verified.set(item.name, { digest: match.digest })
        throw Error(item.detail)
      }
      const detail =
        'AIHOOK_READY · ' +
        ((Date.now() - start) / 1000).toFixed(1) +
        ' 秒 · ' +
        new Date().toLocaleString('zh-CN', { hour12: false }) +
        ' · 本机推理回复已验证。'
      verified.set(item.name, { digest: match.digest, detail })
      Object.assign(item, { status: 'ready', detail })
      return item
    })
  }
  async function preflightBinding(model, signal) {
    signal?.throwIfAborted()
    const tags = await request('tags', signal)
    signal?.throwIfAborted()
    // Discovery normally collapses duplicate runners by name. Here every
    // match must be local and point to the same immutable model digest.
    const entries = Array.isArray(tags?.models)
      ? tags.models.filter((entry) => entry?.name === model || entry?.model === model)
      : []
    const digest = entries[0]?.digest
    if (
      typeof model !== 'string' ||
      !model ||
      typeof digest !== 'string' ||
      !digest.trim() ||
      digest !== digest.trim() ||
      entries.some(
        (entry) =>
          entry?.name !== model ||
          (entry.model !== undefined && entry.model !== model) ||
          entry.digest !== digest ||
          !localModels({ models: [entry] }).length,
      )
    )
      throw Error('预审需要名称和摘要唯一的本机 Ollama 模型。')
    return { model, digest }
  }
  // Each named field appears once by construction. Preserve anonymous
  // lists (notably numbered examples) and accept legacy arrays on replay.
  function compactShape(shape) {
    const result = { ...shape }
    for (const [group, label, field] of [
      ['operations', 'name', 'action'],
      ['delivery', 'recipient', 'method'],
      ['handling', 'topic', 'action'],
    ]) {
      const names = shape[group]?.items?.properties?.[label]?.enum
      if (!names?.length) continue
      result[group] = {
        type: 'object',
        properties: Object.fromEntries(names.map((name) => [name, shape[group].items.properties[field]])),
        required: names,
        additionalProperties: false,
      }
    }
    return result
  }
  async function preflight(
    { model, digest },
    { system, prompt, signal, onUsage, checkIds = [], shape = {} },
  ) {
    const current = await preflightBinding(model, signal)
    if (current.digest !== digest) throw Error('预审模型已变更，请重新开始任务。')
    signal?.throwIfAborted()
    const document = Object.keys(shape).length
      ? { ...(shape.basis && { basis: shape.basis }), principle: { type: 'string' }, ...compactShape(shape) }
      : { draft: { type: 'string' } }
    const fields = {
      ...document,
      checked: {
        type: 'array',
        items: { type: 'string', ...(checkIds.length && { enum: checkIds }) },
        minItems: checkIds.length,
        maxItems: checkIds.length,
        uniqueItems: true,
      },
      ...(checkIds.length && { corrections: { type: 'string' } }),
    }
    const data = await request('chat', signal, {
      model,
      stream: false,
      think: model.startsWith('gpt-oss') ? 'low' : false,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: prompt },
      ],
      tools: [],
      options: { temperature: 0, num_predict: 1800, num_ctx: 16384 },
      keep_alive: '2m',
      format: {
        type: 'object',
        properties: fields,
        required: Object.keys(fields),
        additionalProperties: false,
      },
    })
    signal?.throwIfAborted()
    return chatAnswer(data, onUsage)
  }
  async function invoke(
    { model },
    { system, prompt, signal, attachments = [], stage, discussion, excerptCount, checkIds, onUsage },
  ) {
    const models = localModels(await request('tags', signal))
    if (!models.some((m) => m.name === model && m.digest === verified.get(model)?.digest))
      throw Error('本机模型已变更，请重新扫描。')
    const images = attachments
      .filter((a) => a.type?.startsWith('image/') && a.dataUrl)
      .map((a) => a.dataUrl.split(',')[1])
    const audit = stage === 'audit'
    const reply = stage === 'debate' && discussion === 'focused'
    const quote = excerptCount
      ? { type: 'integer', enum: Array.from({ length: excerptCount }, (_, i) => i + 1) }
      : { type: 'string' }
    const properties = audit
      ? {
          verdict: { type: 'string', enum: ['pass', 'revise'] },
          evidence: quote,
          feedback: { type: 'string' },
          ...(checkIds?.length && {
            checked: { type: 'array', items: { type: 'string', enum: checkIds }, maxItems: checkIds.length },
          }),
        }
      : {
          quote,
          decision: { type: 'string', enum: ['accept', 'adapt', 'challenge'] },
          reason: { type: 'string' },
          proposal: {
            anyOf: [
              { type: 'string' },
              {
                type: 'object',
                properties: { from: { type: 'string', enum: ['peer'] } },
                required: ['from'],
                additionalProperties: false,
              },
            ],
          },
        }
    const data = await request('chat', signal, {
      model,
      stream: false,
      think: model.startsWith('gpt-oss') ? 'low' : false,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: prompt, ...(images.length ? { images } : {}) },
      ],
      options: {
        num_predict: audit ? 650 : stage === 'synthesis' ? 3000 : 1300,
        temperature: audit ? 0 : 0.35,
      },
      keep_alive: '2m',
      ...(audit || reply
        ? { format: { type: 'object', properties, required: Object.keys(properties) } }
        : {}),
    })
    return chatAnswer(data, onUsage).trim()
  }
  return { scan, ping, invoke, preflightBinding, preflight, state: () => snapshot, busy: () => checking }
}
