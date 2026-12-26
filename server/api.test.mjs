import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { createApi } from './api.mjs'

async function listen(handler) {
  const server = http.createServer(handler)
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  return {
    origin: 'http://127.0.0.1:' + server.address().port,
    close: () => new Promise((resolve) => server.close(resolve)),
  }
}

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'aihook-test-'))
  let server, api
  async function stop() {
    await server?.close()
    await api?.close()
  }
  t.after(async () => {
    await stop()
    await rm(directory, { recursive: true, force: true })
  })
  async function restart() {
    await stop()
    api = createApi({ directory })
    server = await listen(api.handle)
  }
  await restart()

  async function request(path, body, { denied = false, header = true, origin } = {}) {
    const response = await fetch(server.origin + '/api/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      body: JSON.stringify(body),
      headers: {
        'Content-Type': 'application/json',
        ...(header && { 'X-AIHook': '1' }),
        Origin: origin || server.origin,
      },
      signal: AbortSignal.timeout(5000),
    })
    const data = await response.json()
    if (denied) {
      assert.ok(
        response.status >= 400 && response.status < 500,
        'expected request rejection, got ' + response.status,
      )
      assert.ok(data.error)
    } else {
      assert.ok(response.ok, path + ' failed (' + response.status + ') ' + data.error)
    }
    return data
  }
  async function finished(id) {
    for (let i = 0; i < 150; i++) {
      const { task } = await request('state')
      if (task?.id === id && task.status !== 'running') return task
      await delay(20)
    }
    assert.fail('task did not reach a terminal state')
  }
  return { request, directory, finished, restart }
}

const task = {
  mode: 'demo',
  prompt: '设计一款 AI 旅行助手',
  maxRounds: 2,
  attachments: [],
  skillIds: [],
  participants: [
    { id: 'demo-0', role: '产品策略', auditorId: 'demo-1' },
    { id: 'demo-1', role: '技术架构', auditorId: 'demo-0' },
  ],
}

test('API denies missing client headers and cross-origin writes before changing state', async (t) => {
  const { request } = await fixture(t)
  await request('state', undefined, { denied: true, header: false })
  await request(
    'skills',
    { name: '禁止创建', text: '不应保存' },
    { denied: true, origin: 'https://untrusted.invalid' },
  )
  const state = await request('state')
  assert.equal(state.task, null)
  assert.deepEqual(state.skills, [])
  assert.deepEqual(state.history, [])
})

test('API rejects self-auditing before starting, and a cancelled demo never publishes a result', async (t) => {
  const { request, finished } = await fixture(t)
  const invalid = structuredClone(task)
  invalid.participants[0].auditorId = invalid.participants[0].id
  await request('tasks', invalid, { denied: true })
  await request('tasks', { ...task, discussion: 'unknown' }, { denied: true })
  assert.equal((await request('state')).task, null)

  const { id } = await request('tasks', task)
  assert.equal((await request('state')).runningId, id)
  await request('tasks', task, { denied: true })
  await request('stop', { id })
  const cancelled = await finished(id)
  assert.equal(cancelled.status, 'cancelled')
  assert.ok(!cancelled.events.some((e) => e.kind === 'result'))
  assert.ok(!(await request('state')).runningId)
})

test('an MCP connection cannot act as a reviewer or perform an unapproved tool call', async (t) => {
  let received = 0
  const mock = await listen((_req, res) => {
    received++
    res.writeHead(400).end()
  })
  t.after(mock.close)
  const { request } = await fixture(t)
  const mcp = await request('endpoints', { kind: 'mcp', name: 'tools', url: mock.origin + '/mcp' })
  const denied = await request('mcp/call', { id: mcp.id, name: 'write', arguments: {} }, { denied: true })
  assert.match(denied.error, /同意|确认|授权/)
  const participants = []
  for (const name of ['first', 'second']) {
    const { id } = await request('endpoints', { kind: 'openai', model: name, name, url: mock.origin + '/v1' })
    participants.push({ id, auditorId: mcp.id, role: '分析师' })
  }
  await request('tasks', { ...task, mode: 'live', participants }, { denied: true })
  await request(
    'tasks',
    { ...task, mode: 'live', participants: participants.map((p) => ({ ...p, auditorId: p.id })) },
    { denied: true },
  )
  assert.equal(received, 0)
})

test('a simulated HTTP 402 stops the task, cancels the other request and never exposes provider details', async (t) => {
  const calls = []
  const started = Promise.withResolvers()
  const cancelled = Promise.withResolvers()
  const apiKey = randomUUID()
  const mock = await listen(async (req, res) => {
    calls.push(req.url)
    req.resume()
    if (req.url === '/slow/v1/chat/completions') {
      const fallback = setTimeout(() => res.writeHead(500).end(), 2000)
      res.once('close', () => {
        clearTimeout(fallback)
        cancelled.resolve(!res.writableEnded)
      })
      started.resolve()
      return
    }
    // Hold the simulated billing failure until both requests are in flight.
    await Promise.race([started.promise, delay(1000, null, { ref: false })])
    res.writeHead(402, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: { message: 'private-mock-diagnostic ' + req.headers.authorization } }))
  })
  t.after(mock.close)
  const { request, finished } = await fixture(t)
  const endpoints = []
  for (const model of ['blocked', 'slow']) {
    endpoints.push(
      await request('endpoints', {
        name: model,
        kind: 'openai',
        model,
        apiKey,
        url: mock.origin + '/' + model + '/v1',
      }),
    )
  }
  const participants = task.participants.map(({ role }, i) => ({
    role,
    id: endpoints[i].id,
    auditorId: endpoints[1 - i].id,
  }))
  const { id } = await request('tasks', { ...task, mode: 'live', participants })
  const failed = await finished(id)
  assert.equal(failed.status, 'failed')
  assert.equal(failed.error, 'blocked · 账号余额或可用 token 已耗尽，任务已停止')
  assert.equal(failed.result, '')
  assert.deepEqual(
    failed.events.map((e) => e.stage),
    ['brief', 'brainstorm'],
  )
  assert.equal(await Promise.race([cancelled.promise, delay(2500, false, { ref: false })]), true)
  assert.deepEqual(calls.sort(), ['/blocked/v1/chat/completions', '/slow/v1/chat/completions'])
  const state = await request('state')
  assert.ok(!state.runningId)
  assert.ok(!JSON.stringify(state).includes(apiKey))
  assert.doesNotMatch(JSON.stringify(state), /private-mock-diagnostic/)
})

// Two local OpenAI-compatible models review each other. The second one rejects
// the first merged draft, so the author's vote alone must not publish it.
test('live API shares skills and attachments, revises the draft, and persists history without keys', async (t) => {
  const calls = []
  const mock = await listen(async (req, res) => {
    try {
      let body = ''
      req.setEncoding('utf8')
      for await (const chunk of req) body += chunk
      const { model, messages } = JSON.parse(body)
      const input = JSON.parse(messages.at(-1).content)
      const { stage, final, round, member, candidate } = input
      calls.push({ path: req.url, auth: req.headers.authorization, model, stage, final, member, round, body })
      const rejected = final && round === 1 && model === 'beta'
      const content =
        stage === 'audit'
          ? JSON.stringify({
              verdict: rejected ? 'revise' : 'pass',
              evidence: candidate.slice(0, 8),
              feedback: rejected
                ? '请明确酒店价格超出预算时的处理步骤。'
                : '修订方案保留了用户确认和预算检查步骤。',
            })
          : '酒店价格超出预算时，先请用户确认。' + model + '/' + stage + '/' + round
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({ choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }] }),
      )
    } catch (error) {
      res.writeHead(400).end(error.message)
    }
  })
  t.after(mock.close)
  const { request, finished, restart, directory } = await fixture(t)
  const keys = { alpha: randomUUID(), beta: randomUUID() }
  const endpoints = []
  for (const [model, apiKey] of Object.entries(keys)) {
    const endpoint = await request('endpoints', {
      name: model,
      kind: 'openai',
      model,
      apiKey,
      url: mock.origin + '/' + model + '/v1',
    })
    assert.ok(endpoint.id && endpoint.hasKey)
    assert.ok(!JSON.stringify(endpoint).includes(apiKey))
    endpoints.push(endpoint)
  }
  const skill = await request('skills', { name: '成本控制', text: '按支付币种分组核算预算' })
  const attachment = { name: 'preferences.txt', type: 'text/plain', text: '住宿优先考虑近地铁的酒店' }
  const participants = task.participants.map(({ role }, i) => ({
    role,
    id: endpoints[i].id,
    auditorId: endpoints[1 - i].id,
  }))
  const { id } = await request('tasks', {
    ...task,
    mode: 'live',
    participants,
    skillIds: [skill.id],
    attachments: [attachment],
  })
  const completed = await finished(id)
  assert.equal(completed.status, 'completed', completed.error)
  assert.match(completed.result, /alpha\/synthesis\/2/)
  assert.equal(completed.events.filter((e) => e.kind === 'result').length, 1)
  const rejected = completed.events.find((e) => e.kind === 'review' && e.verdict === 'revise')
  assert.equal(rejected?.agentId, endpoints[0].id)
  assert.equal(calls.filter((c) => c.final).length, 4)
  assert.ok(calls.some((c) => c.stage === 'revise' && c.model === 'alpha' && c.round === 2))
  for (const call of calls) {
    assert.equal(call.path, '/' + call.model + '/v1/chat/completions')
    assert.equal(call.auth, 'Bearer ' + keys[call.model])
    assert.equal(
      call.stage === 'audit' ? call.member.auditorId : call.member.id,
      endpoints.find((e) => e.model === call.model).id,
    )
    assert.ok(call.body.includes(skill.text))
    assert.ok(call.body.includes(attachment.text))
  }

  const inMemory = await request('state')
  await restart()
  const restored = await request('state')
  assert.ok(restored.history.some((item) => item.id === id && item.status === 'completed'))
  assert.equal(restored.task.result, completed.result)
  assert.deepEqual(restored.endpoints, [])
  assert.deepEqual(restored.skills, [skill])
  const later = await request('tasks', task)
  await request('stop', later)
  assert.equal((await request('state')).task.id, later.id)
  assert.deepEqual((await request('state?id=' + id)).task, completed)
  const files = await readdir(directory, { recursive: true, withFileTypes: true })
  const saved = await Promise.all(
    files
      .filter((entry) => entry.isFile())
      .map((entry) => readFile(join(entry.parentPath, entry.name), 'utf8')),
  )
  for (const key of Object.values(keys)) {
    assert.ok(
      !JSON.stringify([inMemory, restored, saved]).includes(key),
      'a key leaked into the state or a local file',
    )
  }
})
