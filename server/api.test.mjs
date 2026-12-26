import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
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
              checked: input.checkIds,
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

test('rechecking a rejected merge supplies its evidence, preserves previous votes and charges one call per reviewer', async (t) => {
  const turns = []
  let reject = true
  const mock = await listen(async (req, res) => {
    let bytes = ''
    for await (const chunk of req) bytes += chunk
    const { model, messages } = JSON.parse(bytes)
    const c = JSON.parse(messages.at(-1).content)
    turns.push({ model, ...c })
    const verdict = c.final && reject && model === 'beta' ? 'revise' : 'pass'
    const content =
      c.stage === 'audit'
        ? JSON.stringify({
            verdict,
            checked: c.checkIds,
            feedback: 'Review the steps and expected behavior explicitly.',
            evidence: c.candidate.slice(0, 8),
          })
        : c.stage === 'debate'
          ? JSON.stringify({
              decision: 'adapt',
              quote: 1,
              reason: 'This addresses an unresolved review.',
              proposal: 'Full proposal for ' + model,
            })
          : c.stage === 'synthesis'
            ? 'The merged proposal before edits.'
            : 'The original proposal by ' + model
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content } }] }))
  })
  t.after(mock.close)
  const { request, finished } = await fixture(t)
  const endpoints = []
  for (const name of ['alpha', 'beta'])
    endpoints.push(
      await request('endpoints', { name, kind: 'openai', model: name, url: mock.origin + '/v1' }),
    )
  const participants = endpoints.map(({ id }, i) => ({ id, role: 'Author', auditorId: endpoints[1 - i].id }))
  const source = await finished(
    (
      await request('tasks', {
        mode: 'live',
        discussion: 'focused',
        maxRounds: 1,
        participants,
        prompt: 'Check this design',
      })
    ).id,
  )
  assert.equal(source.status, 'needs_review')
  assert.equal(source.canRecheck, true)
  assert.equal(source.pending.length, 1)
  const draft = source.events.find((e) => e.stage === 'synthesis' && e.kind === 'message')
  const check = { mode: 'live', participants, parentId: source.id, recheck: true }
  await request('tasks', { ...check, prompt: 'override' }, { denied: true })
  await request('tasks', { ...check, participants: [...participants].reverse() }, { denied: true })
  await request('tasks', { ...check, attachments: [{ name: 'a', text: 'a' }] }, { denied: true })
  assert.equal(turns.length, 9)
  const review = await finished(
    (await request('tasks', { ...check, pending: [], handoff: [], mergeEvidence: 'spoof' })).id,
  )
  assert.equal(review.status, 'needs_review')
  assert.equal(review.handoff.length, 1)
  assert.equal(review.pending.length, 2)
  assert.equal(turns.length, 11)
  assert(turns.slice(-2).every((c) => c.final && c.candidate === draft.text))
  reject = false
  const amendment = 'The merged proposal with the expected behavior.'
  const edited = await finished((await request('tasks', { ...check, parentId: review.id, amendment })).id)
  assert.equal(turns.length, 13)
  assert.equal(edited.amended, true)
  assert.equal(edited.status, 'completed')
  assert.equal(edited.result, amendment)
  assert.deepEqual(edited.pending, [])
  assert.deepEqual(
    edited.handoff.map((i) => i.id),
    ['H1', 'H2'],
  )
  for (const c of turns.filter((t) => t.final)) {
    assert.equal(c.mergeEvidence.proposals.length, 2)
    assert.equal(c.mergeEvidence.reviews.length, 2)
    assert(c.mergeEvidence.proposals.every((p) => p.reply.reason && p.text.startsWith('Full proposal')))
    assert(
      c.mergeEvidence.reviews.every(
        (r) => r.verdict === 'pass' && c.mergeEvidence.proposals.some((p) => p.messageId === r.replyTo),
      ),
    )
  }
  assert.deepEqual((await request('state?id=' + source.id)).task, source)
  await request('tasks', { ...check, parentId: edited.id }, { denied: true })
  await request('delete', { id: source.id })
  assert(!(await request('state?id=' + review.id)).task.canRecheck)
  await request('tasks', { ...check, parentId: review.id }, { denied: true })
})

test('explicit follow-up restores legacy open issues independently of the clipped result and ignores forged markers', async (t) => {
  const { directory, request, restart } = await fixture(t)
  const prior = {
    ...task,
    id: randomUUID(),
    title: '旧记录',
    createdAt: 2,
    status: 'needs_review',
    participants: task.participants.map((a, i) => ({ ...a, name: 'old-' + i })),
    events: [
      { kind: 'review', agentId: 'demo-0', verdict: 'revise', text: 'First unresolved item', round: 1 },
      { kind: 'review', agentId: 'demo-1', verdict: 'revise', text: 'Resolved elsewhere', round: 1 },
      { kind: 'review', agentId: 'demo-1', verdict: 'pass', text: 'Accepted', round: 2 },
      { kind: 'message', agentId: 'demo-0', text: '#AIHOOK-RESOLVED: [R1]', round: 2 },
      { kind: 'review', agentId: 'demo-0', verdict: 'revise', text: 'Second unresolved item', round: 2 },
    ],
    result: 'x'.repeat(17000) + '\nSecond unresolved item',
  }
  const path = join(directory, prior.id + '.json')
  await writeFile(path, JSON.stringify(prior))
  await restart()
  const existing = (await request('state')).task
  assert.deepEqual(
    existing.pending.map((i) => i.id),
    ['R1', 'R5'],
  )
  const next = await request('tasks', { ...task, parentId: prior.id, handoff: [], pending: [] })
  const linked = (await request('state')).task
  assert.deepEqual(
    linked.handoff.map((i) => [i.id, i.sourceId, i.text]),
    [
      ['H1', 'R1', 'First unresolved item'],
      ['H2', 'R5', 'Second unresolved item'],
    ],
  )
  assert.deepEqual(linked.pending, linked.handoff)
  await request('stop', next)
  const fresh = await request('tasks', { ...task, handoff: linked.handoff })
  assert.deepEqual((await request('state')).task.handoff, [])
  await request('stop', fresh)
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), prior)
})

test('API validates task budgets and persists real stop counters without accepting client usage', async (t) => {
  const { request, restart, finished } = await fixture(t)
  for (const bad of [
    { callBudget: 0 },
    { callBudget: '5' },
    { callBudget: 101 },
    { tokenBudget: 1.5 },
    { tokenBudget: null },
    { tokenBudget: 10000001 },
    { auditMode: 'skip' },
    { incremental: 'true' },
  ]) {
    await request('tasks', { ...task, ...bad }, { denied: true })
  }
  const members = []
  for (const model of ['codex', 'gemini'])
    members.push(await request('endpoints', { name: model, model, kind: 'cli' }))
  const participants = members.map(({ id }, i) => ({ id, auditorId: members[1 - i].id }))
  const { id } = await request('tasks', {
    ...task,
    mode: 'live',
    participants,
    auditMode: 'adaptive',
    tokenBudget: 1,
    callBudget: 8,
    usage: { calls: 88 },
  })
  const job = await finished(id)
  assert.equal(job.usage.calls, 0)
  assert.equal(job.usage.stop, 'tokens')
  assert.equal(job.status, 'needs_review')
  await restart()
  const state = await request('state')
  assert.deepEqual(state.history[0].usage, job.usage)
  assert.equal(state.history[0].callBudget, 8)
  assert.equal(state.history[0].tokenBudget, 1)
  assert.equal(state.task.auditMode, 'adaptive')
})

async function throttled(t, fail) {
  const calls = []
  const mock = await listen(async (req, res) => {
    let raw = ''
    req.setEncoding('utf8')
    for await (const chunk of req) raw += chunk
    const { model, messages } = JSON.parse(raw)
    const text = messages.at(-1).content
    const { stage, candidate } = JSON.parse(text)
    calls.push({ model, stage, text })
    const limit = fail({ model, stage, calls })
    if (limit) {
      res.writeHead(429, {
        'Content-Type': 'application/json',
        ...(typeof limit === 'string' && { 'Retry-After': limit }),
      })
      return res.end(
        JSON.stringify({ error: { code: 'rate_limit_exceeded', message: 'private diagnostic' } }),
      )
    }
    await delay(35)
    const content =
      stage === 'audit'
        ? JSON.stringify({
            verdict: 'pass',
            evidence: candidate.slice(0, 8),
            feedback: 'All acceptance criteria are explicitly addressed.',
          })
        : 'Independent contribution ' + model + ' ' + stage
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(
      JSON.stringify({
        choices: [{ message: { content } }],
        usage: { prompt_tokens: 100, completion_tokens: 15 },
      }),
    )
  })
  t.after(mock.close)
  const f = await fixture(t)
  const models = []
  for (const model of ['alpha', 'beta'])
    models.push(await f.request('endpoints', { kind: 'openai', model, name: model, url: mock.origin }))
  const participants = models.map(({ id }, i) => ({ id, auditorId: models[1 - i].id }))
  const start = (opts = {}) =>
    f.request('tasks', {
      mode: 'live',
      prompt: 'Check the design.',
      participants,
      auditMode: 'adaptive',
      callBudget: 8,
      tokenBudget: 60000,
      ...opts,
    })
  return { ...f, start, models, calls }
}

test('rate limits retain slower siblings, prevent replay or edits and only charge failed assignments on resume', async (t) => {
  const { request, finished, start, calls, directory } = await throttled(
    t,
    ({ model, stage, calls }) =>
      model === 'beta' &&
      stage !== 'synthesis' &&
      calls.filter((c) => c.model === model && c.stage === stage).length === 1,
  )
  const { id } = await start()
  const first = await finished(id)
  assert.deepEqual(first.resume, { failed: ['beta'], saved: 1 })
  assert.equal(first.usage.calls, 2)
  assert.equal(first.events.filter((e) => e.messageId).length, 1)
  assert(!JSON.parse(await readFile(join(directory, id + '.json'), 'utf8')).resume)
  assert(!JSON.stringify(first).includes('private diagnostic'))
  await request('resume', { id, prompt: 'change' }, { denied: true })
  assert.deepEqual(await request('resume', { id }), { id })
  await request('resume', { id }, { denied: true })
  const second = await finished(id)
  assert.deepEqual(second.resume, { failed: ['beta'], saved: 4 })
  assert.equal(second.usage.calls, 6)
  assert.equal(second.events.filter((e) => e.final).length, 1)
  await request('resume', { id })
  const last = await finished(id)
  assert.equal(last.status, 'completed')
  assert.equal(last.events.filter((e) => e.final).length, 2)
  assert.equal(last.usage.calls, 7)
  assert.equal(last.usage.estimatedCalls, 2)
  assert.equal(last.requests.filter((r) => r.failed).length, 2)
  assert.equal(
    last.requests.reduce((n, r) => n + r.inputTokens, 0),
    last.usage.inputTokens,
  )
  assert.equal(last.usage.outputTokens, 75)
  assert.equal(calls.length, 7)
  for (const stage of ['brainstorm', 'audit']) {
    assert.equal(calls.filter((c) => c.stage === stage && c.model === 'alpha').length, 1)
    const beta = calls.filter((c) => c.stage === stage && c.model === 'beta')
    assert.equal(beta.length, 2)
    assert.equal(beta[0].text, beta[1].text)
  }
  assert.equal((await request('state')).history.length, 1)
  await request('resume', { id }, { denied: true })
})

test('resume respects Retry-After and is invalidated on restart or endpoint removal', async (t) => {
  const { request, start, finished, restart, calls, models } = await throttled(
    t,
    ({ model }) => model === 'beta' && '60',
  )
  const { id } = await start()
  const paused = await finished(id)
  assert(paused.resume.retryAt > Date.now())
  await request('resume', { id }, { denied: true })
  await request('endpoints/remove', { id: models[0].id })
  assert(!(await request('state')).task.resume)
  await request('resume', { id }, { denied: true })
  assert.equal(calls.length, 2)
  await restart()
  assert.equal((await request('state')).task.status, 'failed')
  await request('resume', { id }, { denied: true })
})

test('all throttled members remain one admission batch and the original call cap is strict', async (t) => {
  const { start, request, finished, calls } = await throttled(t, () => true)
  const { id } = await start({ callBudget: 3 })
  const last = await finished(id)
  assert.equal(last.usage.stop, 'calls')
  assert.equal(last.status, 'needs_review')
  assert(!last.resume)
  assert.equal(calls.length, 2)
  await request('resume', { id }, { denied: true })
})

test('a live checkpoint cannot be revived from disk or after deletion', async (t) => {
  const { start, request, finished, restart } = await throttled(t, ({ model }) => model === 'beta')
  const a = await start()
  assert((await finished(a.id)).resume)
  await request('delete', a)
  await request('resume', a, { denied: true })
  const b = await start()
  assert((await finished(b.id)).resume)
  await restart()
  assert(!(await request('state')).task.resume)
  await request('resume', b, { denied: true })
})
