import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runTask } from './engine.mjs'

const participants = ['Claude Code', 'Codex', 'Gemini', 'DeepSeek', 'OpenClaw', 'Hermes'].map((name, i) => ({
  name,
  id: 'agent-' + i,
  auditorId: 'reviewer-' + i,
  auditorName: '审计员' + i,
}))

function review(candidate, verdict = 'pass') {
  return {
    verdict,
    evidence: candidate.slice(0, 8),
    feedback:
      verdict === 'pass'
        ? '给出的更新步骤能保留原有锁定项和费用限制。'
        : '需要明确超过预算时的确认和撤销步骤。',
  }
}

function live(override, options = {}) {
  const calls = []
  const events = []
  const done = runTask({
    title: '旅行助手',
    prompt: '设计一款 AI 旅行助手',
    mode: 'live',
    participants: participants.slice(0, 2),
    emit: (e) => events.push(e),
    invoke: async ({ id, system, prompt, signal }) => {
      const call = { id, system, signal, ...JSON.parse(prompt) }
      calls.push(call)
      const response = override?.(call)
      if (response !== undefined) return response
      if (call.stage === 'audit') return JSON.stringify(review(call.candidate))
      return '行程需保留已锁定项目并计算总费用。' + call.id + '/' + call.stage + '/' + call.round
    },
    ...options,
  })
  return { calls, events, done }
}

test('six-person demo is isolated, varied across rounds, and labeled as a simulation', async () => {
  const events = []
  const { status, result } = await runTask({
    mode: 'demo',
    instantDemo: true,
    title: '设计一款 AI 旅行助手',
    participants,
    invoke: () => assert.fail('demo must be offline'),
    emit: (e) => events.push(e),
  })
  assert.equal(status, 'completed')
  assert.match(result, /离线演示/)
  assert.match(result, /备选行程/)
  assert.match(result, /超出预算/)
  assert.deepEqual(
    events.filter((e) => e.verdict === 'revise').map((e) => e.agentId),
    ['agent-0'],
  )
  assert.equal(events.filter((e) => e.kind === 'review').length, 18)
  const turns = events.filter((e) => e.kind === 'message' || e.kind === 'review')
  assert.equal(new Set(turns.map((e) => e.text)).size, turns.length)
  assert.deepEqual(events.at(-1), { stage: 'complete', kind: 'result', round: 2, text: result })
})

test('single-round demo stays contextual for a non-travel task', async () => {
  const { status, result } = await runTask({
    mode: 'demo',
    instantDemo: true,
    maxRounds: 1,
    title: '制定团队招聘计划',
    participants,
    emit: () => {},
  })
  assert.equal(status, 'completed')
  assert.match(result, /团队招聘计划/)
  assert.doesNotMatch(result, /旅行|景点/)
})

test('live debate sees the same independent proposals, then each reviewer checks their member and the final draft', async () => {
  const text = { name: '约束.txt', type: 'text/plain', text: '预算不超过 2000' }
  const members = [{ ...participants[0], role: '行程规划师', apiKey: 'do-not-forward' }, participants[1]]
  const { calls, events, done } = live(
    (call) => {
      if (call.stage === 'audit') return '```json\n' + JSON.stringify(review(call.candidate)) + '\n```'
    },
    { participants: members, attachments: [{ ...text, data: 'do-not-forward' }] },
  )
  assert.equal(calls.length, 2, 'both initial calls are in flight before either returns')
  const result = await done
  assert.equal(result.status, 'completed')
  assert.match(calls[0].system, /行程规划师/)
  for (const call of calls) {
    assert.deepEqual(call.task.attachments, [text])
    assert.equal(call.member.apiKey, undefined)
    if (call.stage === 'brainstorm') assert.equal(call.proposals, undefined)
    if (call.stage === 'debate') {
      assert.deepEqual(
        call.proposals.map((p) => p.id),
        ['agent-0', 'agent-1'],
      )
      assert.ok(call.proposals.every((p) => p.text.includes('brainstorm')))
    }
    if (call.stage === 'audit') {
      assert.equal(call.id, call.member.auditorId)
      if (call.final) assert.equal(call.candidate, result.result)
      else assert.ok(call.candidate.includes(call.member.id + '/debate'))
    }
  }
  assert.equal(calls.filter((c) => c.stage === 'audit').length, 4)
  assert.deepEqual(
    events.filter((e) => e.kind === 'review').map((e) => e.agentId),
    ['agent-0', 'agent-1', 'agent-0', 'agent-1'],
  )
  assert.equal(events.at(-1).text, result.result)
})

test('a final rejection returns the draft and feedback to that member, then requires a new consensus', async () => {
  const { calls, events, done } = live((c) => {
    if (c.final && c.round === 1 && c.id === 'reviewer-1')
      return JSON.stringify(review(c.candidate, 'revise'))
  })
  const result = await done
  assert.equal(result.status, 'completed')
  assert.match(result.result, /synthesis\/2/)
  const corrections = calls.filter((c) => c.stage === 'revise')
  assert.equal(corrections.length, 1)
  assert.equal(corrections[0].id, 'agent-1')
  assert.match(corrections[0].reviews[1].text, /撤销步骤/)
  assert.match(corrections[0].draft, /synthesis\/1/)
  assert.equal(calls.filter((c) => c.stage === 'audit' && c.round === 2).length, 4)
  assert.equal(events.filter((e) => e.kind === 'result').length, 1)
})

test('bad JSON, invalid verdicts, ungrounded quotes, and empty explanations cannot approve a task', async () => {
  for (const malformed of [
    'pass',
    '{',
    'null',
    { verdict: 'ok' },
    { evidence: '虚构不存在的内容' },
    { feedback: '好' },
  ]) {
    const { done, calls, events } = live(
      (c) => {
        if (c.stage === 'audit' && c.id === 'reviewer-0') {
          return typeof malformed === 'string'
            ? malformed
            : JSON.stringify({ ...review(c.candidate), ...malformed })
        }
      },
      { maxRounds: 3 },
    )
    const result = await done
    assert.equal(result.status, 'needs_review')
    assert.match(result.result, /重新核验/)
    assert.equal(events.at(-1).round, 3)
    assert.equal(calls.filter((c) => c.stage === 'synthesis').length, 0)
    assert.equal(calls.filter((c) => c.stage === 'revise').length, 2)
  }
})

test('unresolved final review keeps an explicitly unapproved draft', async () => {
  const { done } = live((c) => (c.final ? JSON.stringify(review(c.candidate, 'revise')) : undefined), {
    maxRounds: 1,
  })
  const result = await done
  assert.equal(result.status, 'needs_review')
  assert.match(result.result, /尚未通过审计/)
  assert.match(result.result, /synthesis\/1/)
  assert.match(result.result, /撤销步骤/)
})

test('preflight rejects invalid assignments, unknown modes and unbounded rounds before invoking', async () => {
  for (const options of [
    { participants: [participants[0]] },
    { participants: [participants[0], participants[0]] },
    { participants: [participants[0], { ...participants[1], auditorId: 'agent-1' }] },
    { mode: 'typo' },
    { maxRounds: 4 },
    { maxRounds: 0 },
  ]) {
    const { calls, done } = live(null, options)
    await assert.rejects(done)
    assert.equal(calls.length, 0)
  }
})

test(
  'cancellation returns promptly for an unresponsive adapter and suppresses late messages',
  { timeout: 1500 },
  async () => {
    const controller = new AbortController()
    const delayed = Promise.withResolvers()
    const { done, calls, events } = live(() => delayed.promise, { signal: controller.signal })
    controller.abort()
    await assert.rejects(done, { name: 'AbortError' })
    assert.ok(calls.every((c) => c.signal.aborted))
    delayed.resolve('late')
    await new Promise((resolve) => setImmediate(resolve))
    assert.ok(events.every((e) => e.kind === 'status'))
  },
)

test('a provider failure aborts siblings and never falls back to a demo', async () => {
  const { done, events, calls } = live((c) => {
    if (c.id === 'agent-1') throw new Error('endpoint unavailable')
    return new Promise(() => {})
  })
  await assert.rejects(done, /endpoint unavailable/)
  assert.equal(calls[0].signal.aborted, true)
  assert.ok(events.every((e) => e.kind === 'status'))
})

test('UI title cannot turn a truncated value into a conflicting model instruction', async () => {
  const { calls, done } = live(undefined, { title: '计算 12、15、1', prompt: '计算 12、15、18 的总和' })
  await done
  for (const { task } of calls) {
    assert.equal(task.title, undefined)
    assert.equal(task.prompt, '计算 12、15、18 的总和')
    assert.deepEqual(
      task.team.map((m) => m.name),
      ['Claude Code', 'Codex'],
    )
  }
})

test('English tasks use English roles, scripted evidence, review and synthesis', async () => {
  for (const prompt of ['Build a travel itinerary', 'Design a checklist']) {
    const events = []
    const { status, result } = await runTask({
      prompt,
      language: 'en',
      mode: 'demo',
      participants,
      instantDemo: true,
      emit: (e) => events.push(e),
    })
    assert.equal(status, 'completed')
    assert.ok(result.includes(prompt))
    assert.match(result, /Offline demo/)
    assert.ok(events.filter((e) => e.kind === 'review').every((e) => e.text.includes('Evidence:')))
    assert.ok(events.every((e) => !/\p{Script=Han}/u.test(e.text)))
  }
})

test('English live instructions keep the audit contract and preserve the user prompt', async () => {
  const prompt = 'Compare 甲 and 乙.'
  const { calls, done } = live(undefined, { language: 'en', prompt })
  assert.equal((await done).status, 'completed')
  assert.ok(calls.every((c) => c.task.prompt === prompt && c.system.includes('English')))
  assert.match(calls.find((c) => c.stage === 'audit').system, /exact contiguous quote/)
})
