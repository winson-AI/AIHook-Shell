import { RateLimit, retryAt } from './rate.mjs'
import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { quotaDiagnostic, quotaError, quotaMessage, quotaNotice } from './quota.mjs'

const RESPONSE_LIMIT = 1024 * 1024
const TOOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26']
const isRecord = (value) => !!value && typeof value === 'object' && !Array.isArray(value)
class GatewayError extends Error {}

export function validateEndpointUrl(value) {
  let url
  try {
    url = new URL(value)
  } catch {
    throw new GatewayError('请填写有效的服务地址')
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
    throw new GatewayError('远程服务需使用 HTTPS，仅本机地址可用 HTTP')
  }
  if (url.username || url.password || /[?#]/.test(url.href)) {
    throw new GatewayError('服务地址请勿包含凭据、查询参数或片段')
  }
  return url.href
}

// Only errors authored here may reach the UI. A provider can echo headers,
// request bodies, prompts or tokens in an HTTP or JSON-RPC error.
async function operation(endpoint, outerSignal, timeoutMs, run) {
  const url = validateEndpointUrl(endpoint.url)
  const signal = AbortSignal.timeout(timeoutMs)
  const combined = outerSignal ? AbortSignal.any([outerSignal, signal]) : signal
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json' }
  const key = endpoint.apiKey
  if (key) {
    if (endpoint.kind === 'anthropic') headers['x-api-key'] = key
    else if (endpoint.kind === 'gemini') headers['x-goog-api-key'] = key
    else headers.Authorization = 'Bearer ' + key
  }
  try {
    combined.throwIfAborted()
    const output = await run({ url, headers, signal: combined, remaining: RESPONSE_LIMIT })
    combined.throwIfAborted()
    if (endpoint.kind !== 'mcp' && quotaNotice(output)) throw new GatewayError(quotaMessage)
    if (key && JSON.stringify(output).includes(JSON.stringify(key).slice(1, -1))) {
      throw new GatewayError('响应中包含连接凭据，内容已拦截')
    }
    return output
  } catch (error) {
    if (outerSignal?.aborted) throw new DOMException('请求已取消', 'AbortError')
    if (signal.aborted) throw new GatewayError('请求超时，请检查服务状态')
    if (error instanceof GatewayError || error instanceof RateLimit) throw error
    throw new GatewayError('服务连接失败，请检查地址、证书和网络')
  }
}

function parseJSON(raw) {
  try {
    return JSON.parse(raw)
  } catch {
    if (quotaNotice(raw)) throw new GatewayError(quotaMessage)
    throw new GatewayError('服务返回的 JSON 无效')
  }
}

// Bound error-body inspection independently of the much longer model timeout.
async function billingFailure(response) {
  if (response.status === 402) {
    response.body?.cancel().catch(() => {})
    return true
  }
  if (!response.body) return false
  const reader = response.body.getReader()
  const timer = setTimeout(() => reader.cancel().catch(() => {}), 1000)
  const chunks = []
  let bytes = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return quotaDiagnostic(Buffer.concat(chunks).toString('utf8'))
      bytes += value.byteLength
      if (bytes > 16384) return false
      chunks.push(value)
    }
  } finally {
    clearTimeout(timer)
    reader.cancel().catch(() => {})
  }
}

// Streamable HTTP can send notifications and keep the socket open after
// returning the response. End the stream once the requested id arrives.
async function readResponse(response, ctx, id) {
  if (!response.body) throw new GatewayError('服务未返回内容')
  const isStream = response.headers.get('content-type')?.startsWith('text/event-stream')
  const decoder = new TextDecoder()
  let buffer = ''
  for await (const chunk of response.body) {
    ctx.remaining -= chunk.byteLength
    if (ctx.remaining < 0) throw new GatewayError('服务响应超过 1 MiB 上限')
    buffer += decoder.decode(chunk, { stream: true })
    if (!isStream) continue
    const events = buffer.split(/\r?\n\r?\n/)
    buffer = events.pop()
    for (const event of events) {
      const data = event
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n')
      if (!data) continue
      const message = parseJSON(data)
      if (message?.id === id && !message?.method) return message
    }
  }
  if (isStream) throw new GatewayError('服务响应流提前结束')
  return parseJSON(buffer + decoder.decode())
}

async function post(ctx, payload, { url = ctx.url, notify = false } = {}) {
  const body = JSON.stringify(payload)
  if (Buffer.byteLength(body) > 20 * 1024 * 1024) throw new GatewayError('请求超过 20 MiB，请缩小附件')
  const response = await fetch(url, {
    method: 'POST',
    headers: ctx.headers,
    body,
    signal: ctx.signal,
    redirect: 'error',
  })
  if (!response.ok) {
    if (await billingFailure(response)) throw new GatewayError(quotaMessage)
    if (response.status === 429)
      throw new RateLimit('服务请求失败 (HTTP 429)', retryAt(response.headers.get('retry-after')))
    throw new GatewayError('服务请求失败 (HTTP ' + response.status + ')')
  }
  if (notify) {
    await response.body?.cancel()
    return
  }
  if (payload.method === 'initialize') {
    const session = response.headers.get('MCP-Session-Id')
    if (session) ctx.headers['MCP-Session-Id'] = session
  }
  const data = await readResponse(response, ctx, payload.id)
  if (quotaError(data)) throw new GatewayError(quotaMessage)
  return data
}

async function rpc(ctx, method, params) {
  const id = randomUUID()
  const data = await post(ctx, { jsonrpc: '2.0', id, method, params })
  if (data?.jsonrpc !== '2.0' || data.id !== id) throw new GatewayError('JSON-RPC 响应标识无效')
  if (data.error) {
    const code = Number.isInteger(data.error.code) ? ' (' + data.error.code + ')' : ''
    throw new GatewayError('远端拒绝了 ' + method + code)
  }
  if (!isRecord(data.result)) throw new GatewayError('JSON-RPC 响应缺少结果')
  return data.result
}

function checkedText(output) {
  if (typeof output !== 'string' || !output.trim()) throw new GatewayError('服务没有返回可用文本')
  if (output.length > 65536) throw new GatewayError('返回文本过长，请缩小任务范围')
  return output.trim()
}

function partsText(parts) {
  if (!Array.isArray(parts)) return ''
  return parts
    .filter((p) => !p?.thought && typeof p?.text === 'string')
    .map((p) => p.text)
    .join('\n')
}

// The engine owns one opaque handle per task and identity. Keep remote IDs out
// of serializable events, prompts, history and the handle itself.
const a2aContexts = new WeakMap()
const a2aOwners = new WeakMap()
const invalidContext = 'A2A 会话标识无效或不匹配'

function validA2AId(value, key) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 1024 &&
    value.trim() === value &&
    !/\p{Cc}/u.test(value) &&
    !(key && value.includes(key))
  )
}

function a2aParts(parts) {
  const text = partsText(parts)
  if (quotaNotice(text) || (Array.isArray(parts) && parts.some((p) => !p?.thought && quotaNotice(p?.text))))
    throw new GatewayError(quotaMessage)
  return text
}

async function invokeA2A(ctx, version, text, session) {
  if (version && !['0.3', '1.0'].includes(version)) throw new GatewayError('请选择 A2A 0.3 或 1.0')
  const v1 = version === '1.0'
  ctx.headers['A2A-Version'] = v1 ? '1.0' : '0.3'
  function observe(contextId) {
    if (contextId === undefined) return
    if (!validA2AId(contextId, session.apiKey) || (session.contextId && session.contextId !== contextId))
      throw new GatewayError(invalidContext)
    session.contextId = contextId
  }
  function readMessage(message) {
    if (quotaNotice(message)) throw new GatewayError(quotaMessage)
    const answer = a2aParts(message?.parts)
    if (message?.role !== undefined && message.role !== (v1 ? 'ROLE_AGENT' : 'agent'))
      throw new GatewayError('A2A 返回的消息并非来自智能体')
    observe(message?.contextId)
    return answer
  }
  // A new turn starts a new task in the same context. A completed taskId
  // cannot receive another message.
  const identifiers = { messageId: randomUUID(), contextId: session.contextId }
  const response = await rpc(ctx, v1 ? 'SendMessage' : 'message/send', {
    message: v1
      ? { ...identifiers, role: 'ROLE_USER', parts: [{ text }] }
      : { ...identifiers, role: 'user', kind: 'message', parts: [{ kind: 'text', text }] },
    configuration: v1 ? { returnImmediately: false } : { blocking: true },
  })
  const direct = v1 ? response.message : response.kind === 'message' ? response : null
  if (direct) return checkedText(readMessage(direct))

  let task = v1 ? response.task : response
  const id = task?.id
  // Non-blocking servers may return a pending task despite our preference.
  const waiting = v1 ? ['TASK_STATE_SUBMITTED', 'TASK_STATE_WORKING'] : ['submitted', 'working']
  let statusText, artifacts
  for (;;) {
    // Check every update before polling again or trusting a final artifact.
    statusText = readMessage(task?.status?.message)
    artifacts = task?.artifacts
      ?.map((item) => a2aParts(item.parts))
      .filter(Boolean)
      .join('\n')
    if (!validA2AId(id, session.apiKey)) throw new GatewayError('A2A 未返回消息或任务标识')
    const messageTaskId = task.status?.message?.taskId
    if (task.id !== id || (messageTaskId !== undefined && messageTaskId !== id))
      throw new GatewayError('A2A 返回了其他任务的结果')
    observe(task.contextId)
    if (!waiting.includes(task.status?.state)) break
    await wait(1000, undefined, { signal: ctx.signal })
    task = await rpc(ctx, v1 ? 'GetTask' : 'tasks/get', { id })
  }
  if (task.status?.state !== (v1 ? 'TASK_STATE_COMPLETED' : 'completed')) {
    throw new GatewayError('A2A 任务失败或需要外部输入，请检查远端任务')
  }
  return checkedText(artifacts || statusText)
}

function mediaParts(kind, attachments) {
  const files = []
  for (const { type, dataUrl } of attachments) {
    if (!dataUrl) continue
    const image = /^image\/(png|jpeg|webp)$/.test(type)
    const other = /^(audio\/(mpeg|mp3|wav|ogg|flac|aac)|video\/(mp4|webm|quicktime))$/.test(type)
    if (!image && !(kind === 'gemini' && other)) continue
    const prefix = 'data:' + type + ';base64,'
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith(prefix)) throw new GatewayError('附件格式不匹配')
    const data = dataUrl.slice(prefix.length)
    if (!/^[a-zA-Z0-9+/]+={0,2}$/.test(data)) throw new GatewayError('附件数据无效')
    if (kind === 'openai') files.push({ type: 'image_url', image_url: { url: dataUrl } })
    if (kind === 'anthropic')
      files.push({ type: 'image', source: { type: 'base64', media_type: type, data } })
    if (kind === 'gemini') files.push({ inlineData: { mimeType: type, data } })
  }
  return files
}

// Chat Completions and Gemini include cache hits in the prompt. Anthropic
// accounts for ordinary inputs, cache writes and cache reads separately.
function providerUsage(kind, usage) {
  if (!isRecord(usage)) return
  let input,
    output,
    cached = 0,
    extraInput = 0,
    thoughts = 0
  if (kind === 'openai') {
    input = usage.prompt_tokens
    output = usage.completion_tokens
    cached = usage.prompt_tokens_details?.cached_tokens ?? 0
  } else if (kind === 'anthropic') {
    input = usage.input_tokens
    output = usage.output_tokens
    cached = usage.cache_read_input_tokens ?? 0
    extraInput = usage.cache_creation_input_tokens ?? 0
  } else if (kind === 'gemini') {
    input = usage.promptTokenCount
    output = usage.candidatesTokenCount
    cached = usage.cachedContentTokenCount ?? 0
    extraInput = usage.toolUsePromptTokenCount ?? 0
    thoughts = usage.thoughtsTokenCount ?? 0
  }
  if (![input, output, cached, extraInput, thoughts].every((n) => Number.isSafeInteger(n) && n >= 0)) return
  if (kind !== 'anthropic' && cached > input) return
  const inputTokens = input + extraInput + (kind === 'anthropic' ? cached : 0)
  const outputTokens = output + thoughts
  if (!inputTokens || !outputTokens || !Number.isSafeInteger(inputTokens + outputTokens)) return
  return { inputTokens, outputTokens, cachedTokens: cached }
}

export async function invokeAgent(
  endpoint,
  { system = '', prompt, signal, attachments = [], conversation, onUsage },
) {
  let session, usage
  const output = await operation(endpoint, signal, 120_000, async (ctx) => {
    const { kind, model } = endpoint
    if (kind === 'a2a') {
      const previous = a2aContexts.get(conversation)
      const { id, apiKey } = endpoint
      if (
        previous &&
        (previous.id !== id ||
          previous.apiKey !== apiKey ||
          previous.url !== ctx.url ||
          previous.model !== model)
      )
        throw new GatewayError(invalidContext)
      session = { id, apiKey, url: ctx.url, model, contextId: previous?.contextId }
      return invokeA2A(ctx, model, [system, prompt].filter(Boolean).join('\n\n'), session)
    }
    if (!['openai', 'anthropic', 'gemini'].includes(kind)) throw new GatewayError('请选择 Agent 连接')
    if (typeof model !== 'string' || !model.trim()) throw new GatewayError('请填写模型名称')
    const base = ctx.url.replace(/\/+$/, '')
    const files = mediaParts(kind, attachments)
    const content = files.length ? [...files, { type: 'text', text: prompt }] : prompt
    const user = { role: 'user', content }
    if (kind === 'openai') {
      const messages = system ? [{ role: 'system', content: system }, user] : [user]
      const data = await post(ctx, { model, messages }, { url: base + '/chat/completions' })
      const choice = data?.choices?.[0]
      if (choice?.finish_reason === 'length') throw new GatewayError('模型输出已截断')
      usage = data?.usage
      return checkedText(choice?.message?.content)
    }
    if (kind === 'anthropic') {
      ctx.headers['anthropic-version'] = '2023-06-01'
      const data = await post(
        ctx,
        { model, system, messages: [user], max_tokens: 4096 },
        { url: base + '/messages' },
      )
      if (data?.stop_reason === 'max_tokens') throw new GatewayError('模型输出已截断')
      usage = data?.usage
      return checkedText(partsText(data?.content))
    }
    const name = encodeURIComponent(model.replace(/^models\//, ''))
    const data = await post(
      ctx,
      {
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [...files, { text: prompt }] }],
      },
      { url: base + '/models/' + name + ':generateContent' },
    )
    const candidate = data?.candidates?.[0]
    if (candidate?.finishReason === 'MAX_TOKENS') throw new GatewayError('模型输出已截断')
    usage = data?.usageMetadata
    return checkedText(partsText(candidate?.content?.parts))
  })
  // Commit only after validation, including output secret and abort checks.
  if (conversation && session?.contextId) {
    // Reject a server that silently put two roles on the same conversation.
    // This synchronous claim also covers concurrent reviews on one endpoint.
    if (conversation.scope) {
      const owners = a2aOwners.get(conversation.scope) ?? new Map()
      const key = JSON.stringify([session.id, session.url, session.contextId])
      if (owners.has(key) && owners.get(key) !== conversation) throw new GatewayError(invalidContext)
      owners.set(key, conversation)
      a2aOwners.set(conversation.scope, owners)
    }
    a2aContexts.set(conversation, session)
  }
  if (typeof onUsage === 'function') {
    const reading = providerUsage(endpoint.kind, usage)
    if (reading) onUsage(reading)
  }
  return output
}

async function withMCP(endpoint, signal, work) {
  if (endpoint.kind !== 'mcp') throw new GatewayError('请选择 MCP 连接')
  return operation(endpoint, signal, 60_000, async (ctx) => {
    ctx.headers.Accept = 'application/json, text/event-stream'
    const init = await rpc(ctx, 'initialize', {
      protocolVersion: TOOL_VERSIONS[0],
      capabilities: {},
      clientInfo: { name: 'AIHook-Shell', version: '1.0.0' },
    })
    try {
      if (!TOOL_VERSIONS.includes(init.protocolVersion)) throw new GatewayError('不支持此 MCP 协议版本')
      ctx.headers['MCP-Protocol-Version'] = init.protocolVersion
      if (!isRecord(init.capabilities?.tools)) throw new GatewayError('MCP 服务未声明工具能力')
      await post(ctx, { jsonrpc: '2.0', method: 'notifications/initialized' }, { notify: true })
      return await work(ctx)
    } finally {
      // Session close is best effort. Never retry a tool with side effects.
      if (ctx.headers['MCP-Session-Id'] && !ctx.signal.aborted) {
        try {
          const res = await fetch(ctx.url, {
            method: 'DELETE',
            headers: ctx.headers,
            redirect: 'error',
            signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(1500)]),
          })
          await res.body?.cancel()
        } catch {
          /* Expired or already closed. */
        }
      }
    }
  })
}

export async function listTools(endpoint, { signal } = {}) {
  return withMCP(endpoint, signal, async (ctx) => {
    const all = []
    let cursor
    for (let page = 0; page < 20; page++) {
      const { tools, nextCursor } = await rpc(ctx, 'tools/list', cursor ? { cursor } : {})
      if (!Array.isArray(tools)) throw new GatewayError('MCP 工具列表格式无效')
      for (const tool of tools) {
        if (typeof tool?.name !== 'string' || !tool.name || !isRecord(tool.inputSchema)) {
          throw new GatewayError('MCP 工具描述无效')
        }
        const description = typeof tool.description === 'string' ? tool.description : ''
        all.push({ name: tool.name, description, inputSchema: tool.inputSchema })
      }
      if (!nextCursor) return all
      if (typeof nextCursor !== 'string') throw new GatewayError('MCP 分页标识无效')
      cursor = nextCursor
    }
    throw new GatewayError('MCP 工具列表超过 20 页')
  })
}

export async function callTool(endpoint, { name, arguments: args = {}, signal }) {
  if (typeof name !== 'string' || !name.trim() || !isRecord(args))
    throw new GatewayError('请填写工具名和 JSON 对象参数')
  return withMCP(endpoint, signal, async (ctx) => {
    const result = await rpc(ctx, 'tools/call', { name, arguments: args })
    if (result.isError) throw new GatewayError('MCP 工具执行失败，请检查参数和权限')
    const text = partsText(result.content)
    if (text.trim()) return checkedText(text)
    if (isRecord(result.structuredContent)) return checkedText(JSON.stringify(result.structuredContent))
    return checkedText('')
  })
}
