import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { callTool, invokeAgent, listTools, validateEndpointUrl } from './gateway.mjs'

const apiKey = 'private-test-token'
const input = {
  system: '任务规则与技能',
  prompt: '检验方案',
  attachments: [
    { type: 'image/png', dataUrl: 'data:image/png;base64,YWJj' },
    { type: 'video/mp4', dataUrl: 'data:video/mp4;base64,ZA==' },
    { type: 'text/plain', text: '由编排器拼入提示' },
  ],
}
const rpc = (id, result) => ({ jsonrpc: '2.0', id, result })

async function mockServer(t, respond) {
  const calls = []
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : {}
    const call = { method: req.method, url: req.url, headers: req.headers, body }
    calls.push(call)
    const json = respond(call, res)
    if (json !== undefined) {
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(json))
    }
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  function endpoint(kind, model = 'model-name') {
    return { kind, model, url: 'http://127.0.0.1:' + server.address().port + '/v1/', apiKey }
  }
  return { calls, endpoint }
}

test('keys stay in provider headers, images use native message formats, thoughts are omitted', async (t) => {
  const { calls, endpoint } = await mockServer(t, ({ url }) => {
    if (url.endsWith('/messages')) return { content: [{ type: 'text', text: '乙' }] }
    if (url.endsWith(':generateContent'))
      return {
        candidates: [{ content: { parts: [{ thought: true, text: 'omit' }, { text: '丙' }] } }],
      }
    return { choices: [{ message: { content: '甲' } }] }
  })
  assert.equal(await invokeAgent(endpoint('openai'), input), '甲')
  assert.equal(await invokeAgent(endpoint('anthropic'), input), '乙')
  assert.equal(await invokeAgent(endpoint('gemini', 'models/gemini-test'), input), '丙')
  const [chat, messages, gemini] = calls
  for (const call of calls) {
    assert.ok(!JSON.stringify(call.body).includes(apiKey))
    assert.ok(!call.url.includes(apiKey))
    assert.ok(JSON.stringify(call.body).includes(input.system))
    assert.ok(JSON.stringify(call.body).includes(input.prompt))
  }
  assert.equal(chat.url, '/v1/chat/completions')
  assert.equal(chat.headers.authorization, 'Bearer ' + apiKey)
  assert.deepEqual(chat.body.messages[1].content, [
    { type: 'image_url', image_url: { url: input.attachments[0].dataUrl } },
    { type: 'text', text: input.prompt },
  ])
  assert.equal(messages.url, '/v1/messages')
  assert.equal(messages.headers['x-api-key'], apiKey)
  assert.ok(messages.headers['anthropic-version'])
  assert.equal(messages.body.messages[0].content[0].source.data, 'YWJj')
  assert.equal(gemini.url, '/v1/models/gemini-test:generateContent')
  assert.equal(gemini.headers['x-goog-api-key'], apiKey)
  assert.equal(gemini.body.contents[0].parts[1].inlineData.mimeType, 'video/mp4')
})

test('A2A 0.3 direct message and 1.0 task polling use different JSON-RPC formats', async (t) => {
  const { endpoint, calls } = await mockServer(t, ({ body }) => {
    const { id, method } = body
    if (method === 'message/send')
      return rpc(id, { kind: 'message', role: 'agent', parts: [{ kind: 'text', text: '甲' }] })
    if (method === 'SendMessage')
      return rpc(id, { task: { id: 'task-id', status: { state: 'TASK_STATE_WORKING' } } })
    return rpc(id, {
      id: 'task-id',
      status: { state: 'TASK_STATE_COMPLETED' },
      artifacts: [{ parts: [{ text: '乙' }] }],
    })
  })
  assert.equal(await invokeAgent(endpoint('a2a', ''), input), '甲')
  assert.equal(await invokeAgent(endpoint('a2a', '1.0'), input), '乙')
  assert.deepEqual(
    calls.map((c) => c.body.method),
    ['message/send', 'SendMessage', 'GetTask'],
  )
  assert.deepEqual(
    calls.map((c) => c.headers['a2a-version']),
    ['0.3', '1.0', '1.0'],
  )
  assert.equal(calls[0].body.params.configuration.blocking, true)
  assert.equal(calls[0].body.params.message.parts[0].text, input.system + '\n\n' + input.prompt)
  assert.equal(calls[1].body.params.message.role, 'ROLE_USER')
  assert.equal(calls[1].body.params.message.parts[0].kind, undefined)
  assert.deepEqual(calls[2].body.params, { id: 'task-id' })
})

test('A2A unresolved task, mismatched IDs and remote errors cannot pass as proposals', async (t) => {
  const responses = [
    (id) => rpc(id, { id: 't', status: { state: 'input-required', message: { parts: [{ text: 'ok' }] } } }),
    () => rpc('wrong', { kind: 'message', parts: [{ text: 'ok' }] }),
    (id) => ({ id, jsonrpc: '2.0', error: { code: -32602, message: apiKey } }),
  ]
  const { endpoint } = await mockServer(t, ({ body }) => responses.shift()(body.id))
  for (const pattern of [/外部输入/, /标识无效/, /-32602/]) {
    await assert.rejects(
      invokeAgent(endpoint('a2a', '0.3'), input),
      (e) => pattern.test(e.message) && !e.message.includes(apiKey),
    )
  }
})

function mcpSession(call, res, handler) {
  if (call.method === 'DELETE' || call.body.method === 'notifications/initialized') {
    res.writeHead(202).end()
    return
  }
  if (call.body.method === 'initialize') {
    res.setHeader('Mcp-Session-Id', 'session-42')
    return rpc(call.body.id, { protocolVersion: '2025-06-18', capabilities: { tools: {} } })
  }
  return handler(call.body, res)
}

test(
  'MCP negotiates version, preserves session, follows cursors, reads SSE without waiting for close',
  { timeout: 3000 },
  async (t) => {
    const tool = { name: 'lookup', description: '查找', inputSchema: { type: 'object' } }
    const { calls, endpoint } = await mockServer(t, (call, res) =>
      mcpSession(call, res, ({ id, params }) => {
        if (params.cursor) return rpc(id, { tools: [{ ...tool, name: 'search' }] })
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' })
        res.write(':ping\r\n\r\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\n\n')
        res.write('data: ' + JSON.stringify(rpc(id, { tools: [tool], nextCursor: 'next-page' })) + '\r\n\r\n')
      }),
    )
    assert.deepEqual(await listTools(endpoint('mcp')), [tool, { ...tool, name: 'search' }])
    assert.deepEqual(
      calls.map((c) => c.body.method || c.method),
      ['initialize', 'notifications/initialized', 'tools/list', 'tools/list', 'DELETE'],
    )
    assert.equal(calls[1].body.id, undefined)
    assert.equal(calls[3].body.params.cursor, 'next-page')
    for (const call of calls.slice(1)) {
      assert.equal(call.headers.authorization, 'Bearer ' + apiKey)
      assert.equal(call.headers['mcp-session-id'], 'session-42')
      assert.equal(call.headers['mcp-protocol-version'], '2025-06-18')
    }
  },
)

test('MCP forwards explicit arguments, surfaces text or structured data and does not replay errors', async (t) => {
  const outputs = [
    { content: [{ type: 'text', text: '结果' }] },
    { content: [], structuredContent: { hits: 3 } },
    { content: [{ type: 'text', text: apiKey }], isError: true },
  ]
  const { calls, endpoint } = await mockServer(t, (c, res) =>
    mcpSession(c, res, ({ id }) => rpc(id, outputs.shift())),
  )
  const params = { name: 'search', arguments: { keyword: '测试' } }
  const invoke = () => callTool(endpoint('mcp'), params)
  assert.equal(await invoke(), '结果')
  assert.equal(await invoke(), '{"hits":3}')
  await assert.rejects(invoke(), (e) => e.message.includes('执行失败') && !e.message.includes(apiKey))
  const toolCalls = calls.filter((c) => c.body.method === 'tools/call')
  assert.equal(toolCalls.length, 3)
  assert.deepEqual(toolCalls[0].body.params, params)
  assert.equal(calls.at(-1).method, 'DELETE')
})

test('rejects invalid endpoints and malformed image data before a request', async (t) => {
  for (const url of [
    'http://example.org',
    'https://user:password@example.org',
    'https://example.org?token=123',
    'ftp://localhost',
    'file:///tmp/data',
  ]) {
    assert.throws(() => validateEndpointUrl(url))
  }
  assert.equal(validateEndpointUrl('https://example.org/v1'), 'https://example.org/v1')
  const { endpoint, calls } = await mockServer(t, () => ({}))
  await assert.rejects(
    invokeAgent(endpoint('openai'), {
      ...input,
      attachments: [{ type: 'image/png', dataUrl: 'http://other.test/' }],
    }),
    /附件/,
  )
  assert.equal(calls.length, 0)
})

test('HTTP errors, redirects, malformed JSON, secrets, oversized data and truncated outputs fail closed', async (t) => {
  const responses = [
    (res) => {
      res.writeHead(401).end(apiKey)
    },
    (res) => {
      res.writeHead(307, { Location: '/redirect' }).end()
    },
    (res) => {
      res.end(apiKey)
    },
    () => ({ choices: [{ message: { content: 'echo ' + apiKey } }] }),
    () => ({ long: 'a'.repeat(1024 * 1024) }),
    () => ({ choices: [{ message: { content: 'part' }, finish_reason: 'length' }] }),
  ]
  const { endpoint, calls } = await mockServer(t, (_, res) => responses.shift()(res))
  for (const pattern of [/401/, /连接失败/, /JSON/, /拦截/, /上限/, /截断/]) {
    await assert.rejects(
      invokeAgent(endpoint('openai'), input),
      (e) => pattern.test(e.message) && !e.message.includes(apiKey),
    )
  }
  assert.equal(calls.length, 6)
})

test('an in-flight HTTP request can be canceled', async (t) => {
  const abort = new AbortController()
  const { endpoint } = await mockServer(t, () => {
    abort.abort()
  })
  await assert.rejects(invokeAgent(endpoint('openai'), { ...input, signal: abort.signal }), {
    name: 'AbortError',
  })
})

test(
  'billing exhaustion stops immediately without retry or exposure of private data',
  { timeout: 2500 },
  async (t) => {
    const cases = [
      (res) => {
        res.writeHead(402)
        res.flushHeaders()
      }, // deliberately never sends a body
      (res) => {
        res.statusCode = 429
        return { error: { code: 'insufficient_quota', message: apiKey } }
      },
      (res) => {
        res.statusCode = 400
        return { error: { type: 'insufficient_balance', message: apiKey } }
      },
      (res) => {
        res.statusCode = 400
        res.end('账户余额不足，请充值')
      },
      () => ({ error: { code: 'billing_hard_limit_reached', message: apiKey } }),
      () => ({ choices: [{ message: { content: '可用 token 已耗尽。' } }] }),
      () => ({ choices: [{ message: { content: '没 token 了！' } }] }),
      () => ({ choices: [{ message: { content: '本账号 没有tokens余额' } }] }),
      () => ({
        error: { message: 'You exceeded your current quota, please check your plan and billing details.' },
      }),
      () => ({
        choices: [{ message: { content: 'Your credit balance is too low to access the Anthropic API.' } }],
      }),
    ]
    const count = cases.length
    const { endpoint, calls } = await mockServer(t, (_, res) => cases.shift()(res))
    for (let index = 0; index < count; index++) {
      await assert.rejects(invokeAgent(endpoint('openai'), input), {
        message: '账号余额或可用 token 已耗尽，任务已停止',
      })
      assert.equal(calls.length, index + 1)
    }
  },
)

test('token discussions, context limits and rate limits are not billing notices', async (t) => {
  const responses = [
    '文档应说明“余额不足，请充值”的错误提示。',
    'The user asked about insufficient_quota and out of tokens.',
    'Token count: 402',
    'No tokens are needed for local use.',
    '{"error":{"code":"insufficient_balance"}}',
  ]
  let index = 0
  const { endpoint } = await mockServer(t, (_, res) => {
    if (index < responses.length) return { choices: [{ message: { content: responses[index++] } }] }
    if (index++ === responses.length) return { choices: [{ finish_reason: 'length' }] }
    res.statusCode = 429
    return { error: { code: 'rate_limit_exceeded', message: 'Too many tokens per minute' } }
  })
  for (const answer of responses) assert.equal(await invokeAgent(endpoint('openai'), input), answer)
  await assert.rejects(invokeAgent(endpoint('openai'), input), /截断/)
  await assert.rejects(invokeAgent(endpoint('openai'), input), /HTTP 429/)
})
