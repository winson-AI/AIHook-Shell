import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { createApi } from './api.mjs'

const idea = (name) => name + ' recommends a unique acceptance test.'
const revised = (name) => name + ' adds a manual check before publishing.'

function answer({ stage, member, peer, candidate, proposals }) {
  switch (stage) {
    case 'brainstorm':
      return idea(member.name)
    case 'debate':
      assert.ok(peer && member.id !== peer.id, 'focused debate needs a designated peer')
      return JSON.stringify({
        quote: peer.text,
        decision: 'adapt',
        reason: 'A manual check covers gaps in automated testing.',
        proposal: revised(member.name),
      })
    case 'audit':
      return JSON.stringify({
        verdict: 'pass',
        evidence: candidate.slice(0, 16),
        feedback: 'The plan includes a manual check before publishing.',
      })
    case 'synthesis':
      return proposals.map((p) => p.text).join('\n')
    default:
      assert.fail('Unexpected stage ' + stage)
  }
}

test('focused discussion links A2A 0.3, A2A 1.0 and OpenAI with isolated reviewer sessions', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'aihook-interop-'))
  const api = createApi({ directory })
  const sessions = new Map()
  const messageIds = new Set()
  const calls = []
  let providerError
  const server = createServer(async (req, res) => {
    if (req.url.startsWith('/api/')) return api.handle(req, res)
    try {
      let raw = ''
      req.setEncoding('utf8')
      for await (const part of req) raw += part
      const body = JSON.parse(raw)
      const openAI = req.url === '/v1/chat/completions'
      const message = body.params?.message
      const prompt = openAI ? body.messages.at(-1).content : message.parts[0].text
      assert.doesNotMatch(prompt, /remote-|contextId/)
      const input = JSON.parse(prompt.split('\n\n').at(-1))
      const { stage, task, member } = input
      calls.push(input)
      const agent = stage === 'audit' ? member.auditorName : member.name
      res.setHeader('Content-Type', 'application/json')
      const text = answer(input)
      if (openAI) {
        assert.equal(agent, 'Chat')
        return res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: text } }] }))
      }
      const v1 = agent === 'Modern'
      assert.equal(req.url, v1 ? '/modern' : '/legacy')
      assert.equal(req.headers['a2a-version'], v1 ? '1.0' : '0.3')
      assert.equal(body.method, v1 ? 'SendMessage' : 'message/send')
      assert.ok(message.messageId && !messageIds.has(message.messageId))
      messageIds.add(message.messageId)
      assert.equal(message.taskId, undefined)
      const role = stage === 'audit' ? 'review-' + member.id : 'author'
      const key = [task.prompt, agent, role].join('/')
      assert.equal(message.contextId, sessions.get(key), key)
      if (!sessions.has(key)) sessions.set(key, 'remote-' + randomUUID())
      const contextId = sessions.get(key)
      const result = v1
        ? {
            task: {
              id: randomUUID(),
              contextId,
              status: { state: 'TASK_STATE_COMPLETED' },
              artifacts: [{ artifactId: randomUUID(), parts: [{ text }] }],
            },
          }
        : {
            kind: 'message',
            role: 'agent',
            messageId: randomUUID(),
            contextId,
            parts: [{ kind: 'text', text }],
          }
      res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result }))
    } catch (error) {
      providerError ??= error
      res.writeHead(400).end()
    }
  })
  t.after(async () => {
    server.close()
    server.closeAllConnections()
    await api.close()
    await rm(directory, { recursive: true, force: true })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const origin = 'http://127.0.0.1:' + server.address().port
  async function request(path, data) {
    const response = await fetch(origin + '/api/' + path, {
      method: data ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', 'X-AIHook': '1', Origin: origin },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(5000),
    })
    const result = await response.json()
    assert.ok(response.ok, result.error)
    return result
  }
  const team = await Promise.all([
    request('endpoints', { kind: 'a2a', name: 'Legacy', model: '0.3', url: origin + '/legacy' }),
    request('endpoints', { kind: 'a2a', name: 'Modern', model: '1.0', url: origin + '/modern' }),
    request('endpoints', { kind: 'openai', name: 'Chat', model: 'chat', url: origin + '/v1' }),
  ])
  // Legacy authors and merges, and independently reviews two other agents.
  const participants = team.map(({ id, name }, i) => ({ id, role: name, auditorId: team[i ? 0 : 1].id }))
  for (const prompt of ['Check release A', 'Check release B']) {
    calls.length = 0
    const { id } = await request('tasks', {
      mode: 'live',
      language: 'en',
      discussion: 'focused',
      prompt,
      participants,
      maxRounds: 1,
    })
    let { task } = await request('state')
    for (let i = 0; i < 150 && task.status === 'running'; i++) {
      await delay(20)
      task = (await request('state')).task
    }
    if (providerError) throw providerError
    assert.equal(task.status, 'completed', task.error || task.result)
    assert.equal(task.discussion, 'focused')
    assert.equal(calls.length, 13)
    assert.equal(task.result, team.map((a) => revised(a.name)).join('\n'))
    const events = task.events.filter((e) => e.kind === 'message' || e.kind === 'review')
    const byId = new Map(events.map((e) => [e.messageId, e]))
    assert.equal(byId.size, 13)
    assert.ok(!byId.has(undefined))
    for (const [i, agent] of team.entries()) {
      const peer = team[(i + 1) % team.length]
      const input = calls.find((c) => c.stage === 'debate' && c.member.id === agent.id)
      for (const [record, source] of [
        [input.own, agent],
        [input.peer, peer],
      ]) {
        assert.equal(record.id, source.id)
        assert.equal(record.text, idea(source.name))
        assert.equal(byId.get(record.messageId).agentId, source.id)
      }
      assert.ok(!JSON.stringify(input).includes(idea(team[(i + 2) % team.length].name)))
      const reply = events.find((e) => e.stage === 'debate' && e.agentId === agent.id)
      assert.equal(reply.replyTo, input.peer.messageId)
      assert.equal(byId.get(reply.replyTo).agentId, peer.id)
      assert.equal(reply.reply.quote, byId.get(reply.replyTo).text)
      assert.equal(reply.reply.decision, 'adapt')
      const reviews = events.filter((e) => e.kind === 'review' && e.agentId === agent.id)
      assert.equal(reviews.length, 2)
      assert.equal(reviews[0].replyTo, reply.messageId)
      assert.equal(reviews[1].final, true)
      assert.equal(byId.get(reviews[1].replyTo).stage, 'synthesis')
    }
    const saved = await readFile(join(directory, id + '.json'), 'utf8')
    assert.deepEqual(JSON.parse(saved), task)
    assert.doesNotMatch(saved, /remote-|contextId/)
  }
})
