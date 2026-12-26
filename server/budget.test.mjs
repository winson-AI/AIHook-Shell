import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emptyUsage, estimate } from './budget.mjs'
import { runTask, reviewDraft, pendingReviews } from './engine.mjs'
import { taskReference } from './api.mjs'

const participants = ['A', 'B'].map((id, i) => ({
  id,
  name: id,
  auditorId: i ? 'A' : 'B',
  role: 'role ' + id,
}))
const handoff = [{ id: 'H1', text: 'Verify the edge case', name: 'old' }]

async function run(options = {}, answer) {
  const events = [],
    calls = [],
    usage = emptyUsage()
  const args = {
    mode: 'live',
    prompt: 'Check a test design',
    language: 'en',
    discussion: 'focused',
    auditMode: 'adaptive',
    participants,
    handoff,
    ...options,
  }
  const result = await runTask({
    ...args,
    usage,
    emit: (e) => events.push(e),
    invoke: async (req) => {
      const data = JSON.parse(req.prompt)
      calls.push({ ...data, id: req.id, visible: estimate(req.system + '\n' + req.prompt) })
      const custom = answer?.(data, req)
      if (custom !== undefined) return custom
      if (data.stage === 'audit') return receipt(data)
      return data.stage === 'brainstorm'
        ? 'Independent idea ' + req.id
        : 'Complete answer for round ' + data.round
    },
  })
  const task = { ...args, ...result, usage, events }
  return { ...task, calls, pending: pendingReviews(task) }
}

function receipt(data, verdict = 'pass', checked = data.checkIds) {
  return JSON.stringify({
    verdict,
    checked,
    evidence: 1,
    feedback: 'Feedback for the test design and edge cases.',
  })
}

test('adaptive review checks both proposals and the same draft in five calls and measures reported usage', async () => {
  const t = await run({ callBudget: 5 }, (data, req) => {
    req.onUsage({ inputTokens: 100, outputTokens: 20, cachedTokens: 40 })
    req.onUsage({ inputTokens: 200, outputTokens: 40 })
  })
  assert.equal(t.status, 'completed')
  assert.deepEqual(t.usage, {
    calls: 5,
    estimatedCalls: 0,
    inputTokens: 500,
    outputTokens: 100,
    cachedTokens: 200,
  })
  assert.deepEqual(
    t.calls.map((c) => c.stage),
    ['brainstorm', 'brainstorm', 'synthesis', 'audit', 'audit'],
  )
  assert.deepEqual(
    t.calls.slice(-2).map((c) => c.id),
    ['B', 'A'],
  )
  for (const c of t.calls.slice(-2)) {
    assert.equal(c.candidate, t.result)
    assert.equal(c.contribution, 'Independent idea ' + c.member.id)
    assert.deepEqual(c.checkIds, ['H1'])
    assert(!c.mergeEvidence)
  }
  assert.deepEqual(t.pending, [])
})

test('only the lead revises blockers, then even a prior pass needs a new vote', async () => {
  const t = await run({ callBudget: 8, reference: { prompt: 'goal', result: 'old material' } }, (data) => {
    if (data.stage === 'audit' && data.round === 1 && data.member.id === 'A') return receipt(data, 'revise')
  })
  assert.equal(t.status, 'completed')
  assert.equal(t.usage.calls, 8)
  assert.equal(t.usage.estimatedCalls, 8)
  assert.equal(
    t.usage.inputTokens,
    t.calls.reduce((n, c) => n + c.visible, 0),
  )
  assert(t.usage.outputTokens > 0)
  const change = t.calls[5]
  assert.equal(change.previousFinal, 'Complete answer for round 1')
  assert.equal(change.reference.result, undefined)
  assert(!change.proposals && !change.reviews)
  assert.deepEqual(
    change.pending.map((p) => p.id),
    ['H1', 'R4'],
  )
  assert.deepEqual(
    t.calls.slice(-2).map((c) => c.checkIds),
    [['H1', 'R4'], ['H1']],
  )
  assert.deepEqual(t.pending, [])
})

test('identical proposals reuse the text but never bypass final votes', async () => {
  const t = await run({ callBudget: 4 }, (d) =>
    d.stage === 'brainstorm' ? 'Identical complete text' : undefined,
  )
  assert.equal(t.status, 'completed')
  assert.equal(t.usage.calls, 4)
  assert.equal(t.events.find((e) => e.reused).text, t.result)
})

test('a repeated draft or an A-B-A cycle stops before sending another audit', async () => {
  for (const cycle of [false, true]) {
    const t = await run({ maxRounds: 3 }, (d) => {
      if (d.stage === 'audit') return receipt(d, 'revise')
      if (d.stage === 'synthesis')
        return cycle && d.round === 2
          ? 'Some other answer'
          : d.round === 1
            ? 'The first draft'
            : 'The   first draft'
    })
    assert.equal(t.usage.calls, cycle ? 9 : 6)
    assert.equal(t.usage.stop, 'unchanged')
    assert.equal(t.status, 'needs_review')
    assert.equal(t.pending[0].id, 'H1')
    assert.equal(reviewDraft(t).text, cycle ? 'Some other answer' : 'The first draft')
  }
})

test('a missing acknowledgment does not trigger an automatic rewrite or clear the inherited issue', async () => {
  const t = await run({}, (d) => (d.stage === 'audit' ? receipt(d, 'pass', []) : undefined))
  assert.equal(t.usage.calls, 5)
  assert.equal(t.status, 'needs_review')
  assert.equal(t.pending[0].id, 'H1')
  const packet = reviewDraft(t)
  assert.equal(packet.packet.proposals.length, 2)
  const replay = await run({ recheck: packet, callBudget: 2 })
  assert.equal(replay.usage.calls, 2)
  assert.equal(replay.status, 'completed')
  assert.equal(replay.result, packet.text)
  assert(!reviewDraft({ ...t, files: ['missing'] }))
  assert(!reviewDraft({ ...t, events: t.events.filter((e) => e.messageId !== 'm2') }))
  assert(!reviewDraft({ ...t, events: t.events.map((e) => (e.final ? { ...e, replyTo: 'wrong' } : e)) }))
})

test('budget admission is atomic before brainstorm and before final review, including skills', async () => {
  for (const options of [
    { callBudget: 1 },
    { tokenBudget: 1 },
    { tokenBudget: 9000, systemPrefix: '大'.repeat(5000) },
  ]) {
    const t = await run(options)
    assert.equal(t.usage.calls, 0)
    assert.equal(t.usage.stop, options.callBudget ? 'calls' : 'tokens')
    assert.equal(t.status, 'needs_review')
    assert.deepEqual(t.pending, handoff)
    assert(!reviewDraft(t))
  }
  const t = await run({ callBudget: 4 })
  assert.equal(t.usage.calls, 3)
  assert.equal(t.usage.stop, 'calls')
  assert.equal(reviewDraft(t).text, 'Complete answer for round 1')
  assert(!t.events.some((e) => e.final))
  const full = await run({ callBudget: 3, auditMode: 'full' })
  assert.equal(full.usage.calls, 2)
  assert.equal(full.status, 'needs_review')
})

test('provider counters and learned per-endpoint overhead determine the next admission', async () => {
  const t = await run({ tokenBudget: 12000 }, (_, req) =>
    req.onUsage({ inputTokens: 4000, outputTokens: 200, cachedTokens: 1800 }),
  )
  assert.equal(t.usage.calls, 2)
  assert.equal(t.usage.inputTokens, 8000)
  assert.equal(t.usage.stop, 'tokens')
  const invalid = await run({}, (_, req) =>
    req.onUsage({ inputTokens: 20, outputTokens: 200, cachedTokens: 25 }),
  )
  assert.equal(invalid.usage.estimatedCalls, 5)
  assert.equal(invalid.usage.cachedTokens, 0)
})

test('incremental history carries the latest working text only and never trusts embedded approvals', async () => {
  const t = await run({ maxRounds: 1 }, (d) => (d.stage === 'audit' ? receipt(d, 'revise') : undefined))
  assert.equal(taskReference(t, false).result, t.result)
  assert.equal(taskReference(t, true).result, 'Complete answer for round 1')
  const interrupted = await run({ callBudget: 2 })
  assert.equal(taskReference(interrupted, true).result, 'Independent idea A\n\nIndependent idea B')
  const long = taskReference({ ...t, status: 'completed', result: 'A'.repeat(16001) }, true)
  assert.equal(long.result.length, 16000)
  assert(long.truncated)
})
