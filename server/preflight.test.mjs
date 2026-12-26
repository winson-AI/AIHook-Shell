import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runTask } from './engine.mjs'
import { emptyUsage } from './budget.mjs'
import { validateRules, failures, readDraft, prepare, sharedContexts, reviewerInput } from './preflight.mjs'

const binding = { model: 'small', digest: 'local-digest' }
const old = { prompt: 'Original task', result: 'An obsolete body', status: 'needs_review' }
const task = {
  mode: 'live',
  discussion: 'focused',
  language: 'en',
  auditMode: 'adaptive',
  prompt: 'Write a test plan',
  rules: { required: ['test'] },
  incremental: true,
  participants: ['A', 'B'].map((id, i) => ({
    id,
    name: id,
    auditorId: i ? 'A' : 'B',
    role: 'Reviewer ' + id,
  })),
  checkpoint: { endpoints: [] },
  handoff: [
    { id: 'H1', text: 'First defect' },
    { id: 'H2', text: 'Second defect' },
  ],
}
const ready = {
  checked: ['H1', 'H2'],
  corrections: 'Both fixes are reflected in the plan.',
  draft: 'A test plan. Independent verification.',
}
test('validation uses literal case-sensitive terms, Unicode characters and whole JSON documents', () => {
  for (const rules of [
    null,
    [],
    { extra: true },
    { required: Array(9).fill('a') },
    { forbidden: [''] },
    { required: ['a'.repeat(101)] },
    { maxChars: 0 },
    { maxChars: 1.1 },
    { json: 1 },
    { required: ['abc'], forbidden: ['bc'] },
    { required: ['aa'], maxChars: 1 },
  ])
    assert.throws(() => validateRules(rules), /校验/)
  const rules = validateRules({ required: ['   .*  ', '.*'], forbidden: ['X'], json: true, maxChars: 5 })
  assert.deepEqual(rules.required, ['.*'])
  assert.deepEqual(failures('"💡.*"', rules, true), [])
  assert.equal(failures('XxxxNEW', rules, true).length, 4)
  assert.equal(failures('x.*', rules, true).length, 1)
  for (const obj of [
    { checked: ['H1', 'H1'] },
    { checked: ['H2'] },
    { checked: ['H1', 'H2', 'H3'] },
    { draft: '   ' },
    { corrections: '' },
  ])
    assert.ok(readDraft(JSON.stringify({ ...ready, ...obj }), ready.checked, task.rules, true).errors.length)
  assert.ok(readDraft('truncated', [], {}, false).errors.length)
  assert.deepEqual(readDraft(JSON.stringify(ready), ready.checked, task.rules, true).errors, [])
})
test('bounded cache expires without extending on a read and never stores votes', () => {
  let time = 0
  const cache = sharedContexts(() => time)
  try {
    cache.set('a', { raw: 'local', brief: 'goal' })
    time = 899999
    assert.equal(cache.get('a').raw, 'local')
    time++
    assert.equal(cache.get('a'), undefined)
    for (let i = 0; i < 17; i++) cache.set(i, { raw: String(i) })
    assert.equal(cache.get(0), undefined)
    assert.equal(cache.get(1).raw, '1')
    assert.throws(() => (cache.get(1).raw = 'changed'))
  } finally {
    cache.clear()
  }
})
test('shared review context keeps pending issues, exact task and draft, with full history on request', () => {
  const packet = prepare(task, old, binding)
  assert.equal(JSON.parse(packet.call.prompt).reference.priorBodyOmitted, true)
  assert(!packet.call.prompt.includes(old.result))
  assert(!packet.brief.includes(old.result))
  const data = JSON.parse(
    reviewerInput(
      packet.brief,
      {
        member: task.participants[0],
        pending: task.handoff,
        candidate: ready.draft,
        checkIds: ready.checked,
      },
      true,
    ).prompt,
  )
  assert.deepEqual(data.pending, task.handoff)
  assert.deepEqual(data.checkIds, ready.checked)
  assert.equal(data.task.prompt, task.prompt)
  assert.equal(data.candidate, ready.draft)
  for (const [overrides, ref, b] of [
    [{ incremental: false }, old, binding],
    [{}, { ...old, result: 'new body' }, binding],
    [{}, old, { ...binding, digest: 'another' }],
    [{ language: 'zh' }, old, binding],
    [{ handoff: [] }, old, binding],
    [{}, { ...old, status: 'completed' }, binding],
  ]) {
    const other = prepare({ ...task, ...overrides }, ref, b)
    assert.notEqual(packet.key, other.key)
    if (overrides.incremental === false || overrides.handoff || ref.status === 'completed')
      assert.equal(JSON.parse(other.brief).reference.result, old.result)
  }
  assert.throws(() => prepare({ ...task, prompt: 'a'.repeat(12000) }, old, binding), /输入过长/)
})
async function review(replace) {
  const usage = emptyUsage(),
    events = [],
    stages = []
  const result = await runTask({
    ...task,
    reference: old,
    preflight: { ...prepare(task, old, binding), rules: task.rules, hit: false },
    emit: (event) => events.push(event),
    usage,
    async invoke({ stage, id, prompt }) {
      stages.push(stage)
      if (stage === 'preflight') return JSON.stringify(ready)
      const data = JSON.parse(prompt)
      if (stage === 'synthesis') return replace(stage, data, id)
      const vote = {
        verdict: 'pass',
        evidence: [1, '2', data.candidate.slice(0, 7)],
        checked: data.checkIds,
        feedback: 'Both defects have been corrected.',
      }
      return JSON.stringify({ ...vote, ...replace(stage, data, id) })
    },
  })
  return { ...result, usage, events, stages }
}
test('multiple citations must all resolve to exact passages on the same candidate', async () => {
  const pass = await review(() => ({}))
  assert.equal(pass.status, 'completed')
  assert.equal(pass.events.filter((e) => e.citations?.length === 3).length, 2)
  for (const evidence of [[], [1, 'invented quote'], ['9'], [1, {}], Array(9).fill(1)]) {
    const fail = await review(() => ({ evidence }))
    assert.equal(fail.status, 'needs_review')
    assert.equal(fail.events.filter((e) => e.replyError).length, 2)
    assert.equal(fail.usage.calls, 3)
  }
})
test('a genuine blocker gets a revision, fresh approval and another deterministic check first', async () => {
  const simulate = (draft) =>
    review((stage, data, id) => {
      if (stage === 'synthesis') {
        assert.equal(data.previousFinal, ready.draft)
        assert.equal(data.pending.length, 3)
        return draft
      }
      if (data.round === 1 && id === 'B')
        return { verdict: 'revise', feedback: 'Require independent verification.' }
    })
  const fail = await simulate('Revision missing the required phrase.')
  assert.equal(fail.status, 'needs_review')
  assert.equal(fail.usage.stop, 'rules')
  assert.equal(fail.usage.calls, 4)
  const fixed = await simulate('The test plan. Updated verification.')
  assert.equal(fixed.status, 'completed')
  assert.deepEqual(fixed.stages, ['preflight', 'audit', 'audit', 'synthesis', 'audit', 'audit'])
  assert.equal(fixed.events.filter((e) => e.round === 2 && e.verdict === 'pass').length, 2)
})

test('count rules reject ambiguous configurations and count non-overlapping literal text', () => {
  for (const count of [
    null,
    false,
    {},
    { phrase: '', exact: 1 },
    { phrase: 'word', exact: -1 },
    { phrase: 'x', exact: 101 },
    { phrase: 'test', exact: '1' },
    { phrase: 'x', exact: 2, regex: true },
  ]) {
    assert.throws(() => validateRules({ count }), /校验/)
  }
  const count = { phrase: '步骤', exact: 2 }
  assert.throws(() => validateRules({ count, maxChars: 3 }), /校验/)
  assert.throws(() => validateRules({ count, forbidden: ['步'] }), /校验/)
  const rules = validateRules({ count })
  assert.equal(failures('步骤 A 步骤 B 步骤 C', rules, false).length, 1)
  assert.deepEqual(failures('步骤 A 步骤 B', rules, false), [])
  assert.deepEqual(failures('aaa', validateRules({ count: { phrase: 'aa', exact: 1 } }), true), [])
  assert.deepEqual(failures('.*.*', validateRules({ count: { phrase: '.*', exact: 2 } }), true), [])
})
