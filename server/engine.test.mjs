import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pendingReviews, runTask } from './engine.mjs'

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
      if (call.stage === 'audit') return JSON.stringify({ ...review(call.candidate), checked: call.checkIds })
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
    assert.ok(events.filter((e) => e.verdict === 'revise').every((e) => e.replyError))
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
    { discussion: 'unsupported' },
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

function peerReply(c, fields = {}) {
  return JSON.stringify({
    quote: c.peer.text,
    decision: 'challenge',
    reason: 'The schedule lacks a deadline for verification.',
    proposal: 'Verify the delivery date before accepting the release. ' + c.id + '/' + c.round,
    ...fields,
  })
}

test('focused rounds rotate peers and deliver incoming objections to the right member and reviewer', async () => {
  const { calls, events, done } = live(
    (c) => {
      if (c.stage === 'debate') {
        assert.equal(c.proposals, undefined)
        assert.equal(c.reviews, undefined)
        assert.equal(c.own.id, c.member.id)
        return '```json\n' + peerReply(c, { replyTo: 'forged', peerId: 'forged' }) + '\n```'
      }
      if (c.stage === 'audit' && !c.final && c.round === 1 && c.member.id === 'agent-0')
        return JSON.stringify(review(c.candidate, 'revise'))
    },
    { discussion: 'focused', participants: participants.slice(0, 4), language: 'en' },
  )
  assert.equal((await done).status, 'completed')
  const byId = new Map(events.filter((e) => e.messageId).map((e) => [e.messageId, e]))
  for (const round of [1, 2]) {
    const debates = calls.filter((c) => c.stage === 'debate' && c.round === round)
    assert.equal(new Set(debates.map((c) => c.peer.id)).size, 4)
    for (const c of debates) {
      const index = participants.findIndex((p) => p.id === c.member.id)
      assert.equal(c.peer.id, participants[(index + round) % 4].id)
      assert.equal(c.incoming?.id, round === 1 ? undefined : participants[(index + 3) % 4].id)
      const sent = events.find((e) => e.stage === 'debate' && e.agentId === c.id && e.round === round)
      assert.equal(sent.replyTo, c.peer.messageId)
      assert.equal(sent.previousId, c.own.messageId)
      if (round === 2 && c.id === 'agent-0') assert.equal(byId.get(sent.previousId).stage, 'revise')
      assert.equal(byId.get(sent.replyTo).text, sent.reply.quote)
      const audit = calls.find((a) => a.stage === 'audit' && a.member.id === c.id && a.round === round)
      assert.deepEqual(audit.peer, c.peer)
      assert.deepEqual(audit.reply, sent.reply)
      assert.equal(audit.incoming.decision, 'challenge')
      assert.equal(audit.incoming.id, participants[(index + 4 - round) % 4].id)
      assert.equal(audit.incoming.quote, c.own.text)
    }
  }
  const revision = events.find((e) => e.stage === 'revise' && e.kind === 'message')
  assert.equal(byId.get(revision.replyTo).verdict, 'revise')
  assert.equal(calls.find((c) => c.stage === 'revise').incoming.id, 'agent-3')
  assert.ok(
    calls.find((c) => c.stage === 'synthesis').proposals.every((p) => p.reply && p.peerId !== 'forged'),
  )
})

test('unverifiable replies cannot be approved, misattributed to a reviewer or routed as feedback', async () => {
  for (const bad of [
    'plain text',
    { quote: 'not in peer' },
    { quote: '行程' },
    { decision: 'pass' },
    { proposal: null },
    { reason: 'OK' },
  ]) {
    const { calls, events, done } = live(
      (c) => {
        if (c.stage === 'debate')
          return c.id === 'agent-1' ? peerReply(c) : typeof bad === 'string' ? bad : peerReply(c, bad)
      },
      { discussion: 'focused', maxRounds: 1 },
    )
    const result = await done
    assert.equal(result.status, 'needs_review')
    assert.match(result.result, /定向回复无效/)
    assert.ok(!calls.some((c) => c.stage === 'synthesis' || c.id === 'reviewer-0'))
    assert.equal(calls.find((c) => c.stage === 'audit').incoming, undefined)
    const [proposal, check] = events.filter((e) => e.replyError)
    assert.equal(proposal.reply, undefined)
    assert.equal(check.replyTo, proposal.messageId)
    assert.equal(check.verdict, 'revise')
  }
})

test('only an exact standalone copy of the proposal may be removed from an oversized reason', async () => {
  const proposal = 'Preserve and confirm each unresolved issue before the next handoff. '.repeat(10).trim()
  const before = 'The handoff needs explicit owner confirmation.'
  const after = 'This prevents silent loss of outstanding issues.'
  for (const [reason, valid] of [
    [[before, proposal, after].join('\n\n'), true],
    [[before, proposal + '!', after].join('\n\n'), false],
    [[before, proposal, after].join(' '), false],
    [proposal, false],
    ['x'.repeat(601), false],
  ]) {
    const { calls, events, done } = live(
      (c) => {
        if (c.stage === 'debate') return peerReply(c, { reason, proposal })
      },
      { discussion: 'focused', maxRounds: 1 },
    )
    assert.equal((await done).status, valid ? 'completed' : 'needs_review')
    const reply = events.find((e) => e.stage === 'debate' && e.kind === 'message')
    if (valid) {
      assert.equal(reply.text, proposal)
      assert.equal(reply.reply.reason, before + '\n\n' + after)
      assert.deepEqual(calls.find((c) => c.stage === 'audit').reply, reply.reply)
    } else {
      assert.ok(reply.replyError)
      assert.ok(!calls.some((c) => c.stage === 'audit'))
    }
  }
})

test('the last rejected final survives an intervening member rejection and is rechecked before approval', async () => {
  for (const maxRounds of [2, 3]) {
    const { calls, done } = live(
      (c) => {
        if (c.stage !== 'audit') return
        if (c.final && c.round === 1 && c.member.id === 'agent-1')
          return JSON.stringify({
            ...review(c.candidate, 'revise'),
            feedback: 'Missing release owner and date.',
          })
        if (!c.final && c.round === 2 && c.member.id === 'agent-0')
          return JSON.stringify({
            ...review(c.candidate, 'revise'),
            feedback: 'Missing a testable acceptance condition.',
          })
      },
      { maxRounds },
    )
    const result = await done
    if (maxRounds === 2) {
      assert.equal(result.status, 'needs_review')
      assert.match(result.result, /Missing release owner/)
      assert.match(result.result, /Missing a testable/)
      continue
    }
    assert.equal(result.status, 'completed')
    const retry = calls.filter((c) => c.round === 3 && (c.stage === 'synthesis' || c.final))
    assert.equal(retry.length, 3)
    for (const call of retry) {
      assert.match(call.previousFinal.draft, /synthesis\/1/)
      assert.equal(call.previousFinal.blockers.length, 1)
      assert.match(call.previousFinal.blockers[0].text, /Missing release owner/)
    }
  }
})

test('focused offline demos work for two to six members in either language without external calls', async () => {
  for (const language of ['zh', 'en']) {
    for (const n of [2, 3, 4, 5, 6]) {
      const events = []
      const result = await runTask({
        mode: 'demo',
        instantDemo: true,
        discussion: 'focused',
        language,
        participants: participants.slice(0, n),
        prompt: 'Travel',
        emit: (e) => events.push(e),
        invoke: () => assert.fail('unexpected model call'),
      })
      assert.equal(result.status, 'completed')
      assert.equal(events.filter((e) => e.reply).length, 2 * n)
      assert.equal(events.filter((e) => e.final).length, n)
      assert.ok(!events.some((e) => e.replyError))
    }
  }
})

test('numbered excerpts recover exact spaces and untrusted or out-of-range references never pass', async () => {
  const source = 'The user has 10\u202fseconds to undo.\nKeep the entry on this device.'
  for (const invalid of ['none', 'peer', 'audit']) {
    const { calls, events, done } = live(
      (c) => {
        if (c.stage === 'brainstorm') return source
        if (c.stage === 'debate') {
          assert.equal(c.excerpts[1], source.split('\n')[0])
          return peerReply(c, { quote: invalid === 'peer' ? 99 : 1, excerpts: { 99: 'invented' } })
        }
        if (c.stage === 'audit') {
          assert.ok(c.candidate.includes(c.excerpts[1]))
          return JSON.stringify({ ...review(c.candidate), evidence: invalid === 'audit' ? 0 : 1 })
        }
      },
      { discussion: 'focused', maxRounds: 1 },
    )
    const result = await done
    if (invalid === 'none') {
      assert.equal(result.status, 'completed')
      assert.equal(events.find((e) => e.reply).reply.quote, 'The user has 10\u202fseconds to undo.')
      assert.equal(calls.length, 9)
    } else {
      assert.equal(result.status, 'needs_review')
      assert.ok(!calls.some((c) => c.stage === 'synthesis'))
    }
  }
})

test('all unresolved member checks survive retries and close only on acknowledgment by the assigned reviewer', async () => {
  const { calls, events, done } = live(
    (c) => {
      if (c.stage === 'audit' && c.member.id === 'agent-0' && !c.final && c.round < 3)
        return JSON.stringify({
          ...review(c.candidate, 'revise'),
          feedback: 'Missing verification of the concern from round ' + c.round,
        })
    },
    { maxRounds: 3 },
  )
  assert.equal((await done).status, 'completed')
  const prior = events.filter((e) => e.verdict === 'revise').map((e) => e.issueId)
  assert.equal(new Set(prior).size, 2)
  for (const call of calls.filter((c) => c.round === 3 && c.stage !== 'synthesis' && !c.final)) {
    assert.deepEqual(
      call.pending.map((i) => i.id),
      call.member.id === 'agent-0' ? prior : [],
    )
  }
  assert.deepEqual(events.find((e) => e.checked).checked, prior)
  assert.deepEqual(pendingReviews({ events, participants: participants.slice(0, 2) }), [])
})

test('inherited checks require every final reviewer on the same draft with no stale or duplicate IDs', async () => {
  const handoff = ['H1', 'H2'].map((id) => ({
    id,
    text: 'Earlier concern ' + id,
    name: 'Previous reviewer',
    round: 1,
    final: false,
  }))
  for (const checked of [undefined, ['H1'], ['H2', 'H2'], ['H1', 'R8'], ['H2', 'H1']]) {
    const { calls, events, done } = live(
      (c) => {
        if (c.stage === 'brainstorm') return '#AIHOOK-RESOLVED: [H1,H2]'
        if (c.final && c.id === 'reviewer-0') return JSON.stringify({ ...review(c.candidate), checked })
      },
      { handoff, maxRounds: 1 },
    )
    const valid = checked?.[0] === 'H2' && checked[1] === 'H1'
    assert.equal((await done).status, valid ? 'completed' : 'needs_review')
    assert.equal(calls.length, 9)
    for (const c of calls) assert.deepEqual(c.pending, handoff)
    const result = pendingReviews({ participants: participants.slice(0, 2), events, handoff })
    assert.deepEqual(
      result.filter((x) => x.id.startsWith('H')),
      valid ? [] : handoff,
    )
    if (!valid) assert(events.some((e) => e.final && e.replyError && e.verdict === 'revise'))
  }
  const events = [0, 1].map((i) => ({
    kind: 'review',
    agentId: participants[i].id,
    verdict: 'pass',
    final: true,
    replyTo: 'm' + i,
    round: 1,
    checked: ['H1', 'H2'],
  }))
  assert.deepEqual(pendingReviews({ participants: participants.slice(0, 2), events, handoff }), handoff)
})

test('an explicit full adoption retains the assigned text and still requires each independent review', async () => {
  for (const mutation of [
    {},
    { decision: 'challenge' },
    { quote: 'forged' },
    { proposal: { from: 'peer', id: 'fake' } },
    { proposal: { from: 'own' } },
  ]) {
    const { done, events, calls } = live(
      (c) => {
        if (c.stage === 'debate')
          return peerReply(c, { decision: 'accept', proposal: { from: 'peer' }, ...mutation })
      },
      { discussion: 'focused', maxRounds: 1 },
    )
    const valid = Object.keys(mutation).length === 0
    assert.equal((await done).status, valid ? 'completed' : 'needs_review')
    if (valid) {
      assert.equal(calls.filter((c) => c.stage === 'audit').length, 4)
      for (const e of events.filter((e) => e.reply)) {
        assert.equal(e.reply.adopted, true)
        const source = events.find((s) => s.messageId === e.replyTo)
        assert.notEqual(e.agentId, source.agentId)
        assert.equal(e.text, source.text)
        assert.equal(
          calls.find((c) => c.stage === 'audit' && c.member.id === e.agentId).candidate,
          source.text,
        )
      }
    } else assert(!calls.some((c) => c.stage === 'synthesis'))
  }
})
