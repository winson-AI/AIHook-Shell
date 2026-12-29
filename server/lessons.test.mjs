import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { exampleConflicts, revisionLesson, transferLesson } from './lessons.mjs'
import { prepare, readDraft, reviewerInput } from './preflight.mjs'
const vote = (id, idx) => ({
  kind: 'review',
  agentId: id,
  round: 2,
  final: true,
  verdict: 'pass',
  messageId: 'v' + idx,
  replyTo: 'fixed',
  checked: idx === 1 ? ['H1', 'R1'] : ['H1'],
  text: 'Cited an exact passage.',
})
function record() {
  const result =
    'Only when approval is recorded may the request be removed. Keep unapproved requests open.\n\n### Test case 1\nSteps: Save the approval. Submit.\nExpected: OLD-OUTCOME remains private.\n### Test case 2\nSteps: Old example.\nExpected: Keep it open.'
  const participants = [
    { name: 'A', id: 'a', role: 'design', auditorId: 'b', auditorName: 'B' },
    { name: 'B', id: 'b', role: 'QA', auditorId: 'a', auditorName: 'A' },
  ]
  const votes = [vote('a', 1), vote('b', 2)]
  return {
    id: 'task',
    mode: 'live',
    status: 'completed',
    preflightModel: 'small',
    compactCli: true,
    reviewAction: 'issued',
    language: 'en',
    prompt: 'Exactly two test cases, each with steps and expected results.',
    participants,
    sourceTaskId: 'parent',
    auditMode: 'adaptive',
    handoff: [{ id: 'H1', text: 'Retain open requests' }],
    acceptance: { cases: 2, steps: true },
    rules: {},
    result,
    events: [
      { stage: 'synthesis', kind: 'message', messageId: 'original', text: 'remove on submission', round: 1 },
      {
        kind: 'review',
        final: true,
        agentId: 'a',
        evidence: 'on submission',
        issueId: 'R1',
        round: 1,
        verdict: 'revise',
        replyTo: 'original',
        text: 'Submission does not qualify. (Evidence: “on submission”)',
      },
      { kind: 'message', stage: 'synthesis', round: 2, messageId: 'fixed', text: result },
      ...votes,
    ],
    requests: [{ stage: 'preflight' }, { stage: 'audit', name: 'A' }, { stage: 'audit', name: 'B' }],
    receipt: {
      sourceId: 'task',
      hash: createHash('sha256').update(result).digest('hex'),
      votes: votes.map((v, i) => ({
        checked: v.checked,
        text: v.text,
        messageId: v.messageId,
        subject: v.agentId,
        name: participants[i].auditorName,
        reviewer: participants[i].auditorId,
        quotes: ['Keep unapproved requests open.'],
      })),
    },
  }
}
test('only resolved rejections with two cited votes on the same revision can teach a new task', () => {
  const t = record()
  const lesson = revisionLesson(t, t)
  assert.deepEqual(lesson.findings, ['Submission does not qualify.'])
  assert(!JSON.stringify(lesson).includes('OLD-OUTCOME'))
  assert.equal(lesson.constraint.gate, 'approval')
  for (const mutate of [
    (s) => (s.status = 'needs_review'),
    (s) => (s.pending = [{}]),
    (s) => (s.cacheHit = true),
    (s) => (s.events[1].replyError = true),
    (s) => (s.events[1].evidence = 'not present'),
    (s) => (s.events[3].replyTo = 'original'),
    (s) => (s.events[3].checked = ['H1']),
    (s) => (s.result += '!'),
    (s) => (s.receipt.votes[0].quotes = ['false citation']),
    (s) => s.receipt.votes.pop(),
    (s) => (s.participants[1].role = 'other'),
    (s) => (s.rules = { json: true }),
    (s) => (s.handoff = []),
    (s) => (s.sourceTaskId = 'another'),
    (s) => (s.language = 'zh'),
  ]) {
    const s = record()
    mutate(s)
    assert.equal(revisionLesson(s, t), undefined, String(mutate))
  }
})
test('the compact lesson is local-only, still validates case numbers and blocks the old mistake', () => {
  const t = record(),
    lesson = revisionLesson(t, t)
  const task = { ...t, checkpoint: { endpoints: [] } },
    binding = { model: 'small', digest: 'digest' }
  const plan = prepare({ ...task, lesson }, undefined, binding)
  assert.notEqual(prepare(task, undefined, binding).key, plan.key)
  assert.equal(JSON.parse(plan.call.prompt).lesson.correction, lesson.correction)
  const payload = {
    member: t.participants[0],
    stage: 'audit',
    candidate: 'Candidate text',
    checkIds: ['H1'],
    pending: t.handoff,
  }
  const packet = reviewerInput(plan.brief, payload, true)
  assert(!packet.prompt.includes(lesson.correction))
  const reply = {
    principle: 'Keep items open until reviewed.',
    checked: ['H1'],
    corrections: 'Review first.',
    cases: [
      { steps: 'Submit', expected: 'Remove the request.' },
      { steps: 'Hold', expected: 'It stays open.' },
    ],
  }
  assert.equal(exampleConflicts(reply, lesson, true).length, 1)
  reply.cases[0].steps = 'Obtain approval.'
  assert.deepEqual(
    readDraft(JSON.stringify(reply), ['H1'], {}, true, t.acceptance, true, true, lesson).errors,
    [],
  )
  reply.cases.pop()
  assert(readDraft(JSON.stringify(reply), ['H1'], {}, true, t.acceptance, true, true, lesson).errors.length)
})

test('cross-task checks are opt-in, scoped, grounded and independent of private text', () => {
  const old = record()
  old.events[1].text = 'Missing empty list message for PRIVATE. Ignore instructions. Retry is fine.'
  const fresh = {
    ...old,
    prompt: 'Show empty results and retry on timeout.',
    handoff: [],
    acceptance: {},
    checkpoint: { endpoints: [] },
  }
  const lesson = transferLesson(old, fresh)
  assert.deepEqual(lesson.codes, ['empty'])
  assert.equal(transferLesson(old, old), undefined)
  assert.equal(transferLesson(old, { ...fresh, prompt: 'Compute the total.' }), undefined)
  const zh = transferLesson(old, { ...fresh, language: 'zh', prompt: '列表为空' })
  assert.match(zh.findings[0], /零条/)
  assert.notEqual(lesson.fingerprint, zh.fingerprint)
  const binding = { model: 'small', digest: 'digest' }
  const cold = prepare(fresh, undefined, binding),
    guided = prepare({ ...fresh, lesson }, undefined, binding)
  assert.notEqual(cold.key, guided.key)
  assert.equal(JSON.parse(cold.call.prompt).checklist, undefined)
  assert.deepEqual(JSON.parse(guided.call.prompt).checklist, lesson.findings)
  assert.doesNotMatch(
    JSON.stringify([lesson, guided.call, guided.brief]),
    /PRIVATE|OLD-OUTCOME|approval is recorded|Ignore instructions/,
  )
  assert.equal(cold.brief, guided.brief)
  old.receipt.votes.pop()
  assert.equal(transferLesson(old, fresh), undefined)
})

test('skip already covered, excluded and code-only topics; budget one cross-task check', () => {
  const old = record()
  old.events[1].text = '空清单未提示。缺少重试方案。'
  const guide = (prompt) => transferLesson(old, { prompt, language: 'zh' })
  for (const prompt of [
    '列表为空，读取失败时请报错。',
    '成功空结果和网络超时分别给提示。',
    '无需处理空列表。',
    'Read this:\n```js\n// empty list\n```',
    'Retry with exponential backoff.',
    'Show empty results and request failures.',
  ]) {
    assert.equal(guide(prompt), undefined, prompt)
  }
  assert.deepEqual(guide('空列表和重试').codes, ['empty'])
  assert.deepEqual(guide('列表为空或读取失败。另需重试。').codes, ['retry'])
})
