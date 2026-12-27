import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  classifyEdit,
  coversEdit,
  digest,
  validEntry,
  certify,
  profileStamp,
  changeInput,
} from './receipts.mjs'
import { sharedContexts } from './preflight.mjs'

const text =
  'Test the setup and record the outcome.\n# Notes\nThe system is enabled for 7 accounts.\nRead the original file and check the result.\nKeep the previous reference as evidence.'
const votes = [
  { name: 'A', reviewer: 'a', quotes: ['Test the setup'] },
  { name: 'B', reviewer: 'b', quotes: ['previous reference'] },
]
const delta = text.replace('original', 'source')
const decide = (after) => classifyEdit(text, after, votes)
test('classify exact text, bounded edits, constraints, structural edits and old evidence separately', () => {
  assert.equal(decide(text).mode, 'reuse')
  const change = decide(delta)
  assert.equal(change.mode, 'delta')
  assert.equal(change.line, 4)
  assert(coversEdit(change.focus, change))
  for (const [before, after] of [
    ['7', '8'],
    ['enabled', 'disabled'],
    ['enabled', 'not enabled'],
    ['7', '七'],
    ['original', 'original\nnew'],
    ['original', 'https://elsewhere.test/address'],
    ['original', 'an entirely new text '.repeat(7)],
    ['original', '**original**'],
    ['Test the setup', 'Test the build'],
    ['the setup', 'the result'],
    ['# Notes', '# Notes for now'],
    ['previous reference', 'next reference'],
  ])
    assert.equal(decide(text.replace(before, after)).mode, 'full', after)
  assert.equal(decide(delta.replace('system', 'service')).mode, 'full')
  const short = text.replace('original ', '')
  const code = text.replace('original', '`original`')
  assert.equal(classifyEdit(code, code.replace('original', 'source'), votes).mode, 'full')
  const cut = decide(short)
  assert.equal(cut.mode, 'delta')
  assert.equal(coversEdit('and check the result', cut), false)
  assert.equal(coversEdit('the file', cut), true)
  const uni = decide(text.replace('original', '📚source'))
  assert.equal(uni.mode, 'delta')
  assert(uni.focus.isWellFormed() && coversEdit(uni.focus, uni))
  const request = changeInput(
    {
      brief: JSON.stringify({ task: { prompt: 'Verify text' }, reference: { result: 'Private context' } }),
      plan: change,
    },
    true,
  )
  assert(
    !request.prompt.includes('private context') &&
      !request.prompt.includes('Test the setup') &&
      !request.prompt.includes('accounts'),
  )
  const payload = JSON.parse(request.prompt)
  assert.equal(payload.before, change.oldLine)
  assert.equal(payload.candidate, change.newLine)
  assert.deepEqual(payload.checkIds, ['D1'])
})
test('receipt issuance rejects missing votes, failed requests, wrong assignments and stale or ungrounded evidence', () => {
  const task = {
    id: 'live',
    result: text,
    status: 'completed',
    pending: [],
    handoff: [{ id: 'H1' }],
    usage: {},
    participants: [
      { id: 'a', name: 'A', auditorId: 'b', auditorName: 'B' },
      { id: 'b', name: 'B', auditorId: 'a', auditorName: 'A' },
    ],
    requests: votes.map((v) => ({ name: v.name, stage: 'audit', failed: false })),
    events: [
      { kind: 'message', stage: 'synthesis', round: 2, messageId: 'm1', text },
      ...votes.map((v, i) => ({
        kind: 'review',
        agentId: i ? 'a' : 'b',
        messageId: 'm' + (2 + i),
        time: 1,
        round: 2,
        final: true,
        verdict: 'pass',
        replyTo: 'm1',
        checked: ['H1'],
        evidence: v.quotes[0],
      })),
    ],
  }
  const proof = certify(task)
  assert.equal(proof.hash, digest(text))
  for (const mutate of [
    (t) => t.events.pop(),
    (t) => (t.events[1].replyTo = 'm0'),
    (t) => (t.events[2].agentId = 'b'),
    (t) => (t.events[1].evidence = 'forged'),
    (t) => (t.events[1].checked = []),
    (t) => (t.events[1].replyError = true),
    (t) => (t.requests[1].failed = true),
    (t) => (t.events[2].verdict = 'revise'),
    (t) => (t.events[0].text = 'edited'),
    (t) => t.pending.push('open'),
  ]) {
    const bad = structuredClone(task)
    mutate(bad)
    assert.equal(certify(bad), undefined)
  }
  const entry = { scope: 'same', proof, text, stamp: profileStamp(), root: proof, rootText: text }
  assert.equal(validEntry(entry, 'same'), true)
  assert.equal(validEntry(entry, 'same', proof.expiresAt), false)
  for (const update of [
    { text: delta },
    { rootText: delta },
    { scope: 'other' },
    { stamp: 'another-account' },
  ])
    assert(!validEntry({ ...entry, ...update }, 'same'))
})
test('reading a receipt never extends its deadline and invalidation removes dependent entries', () => {
  let now = Date.now()
  const cache = sharedContexts(() => now)
  try {
    const entry = { scope: 'scope', proof: { id: 'r', expiresAt: now + 50 }, root: { id: 'r' } }
    cache.set('base', entry)
    now += 25
    cache.set('edited', { ...entry, proof: { id: 'd', expiresAt: entry.proof.expiresAt } })
    assert(cache.find((e) => e.proof.id === 'd'))
    now += 25
    assert(!cache.get('base') && !cache.get('edited'))
    cache.set('new', { ...entry, proof: { id: 'x', expiresAt: now + 1000 } })
    cache.revoke((e) => e.root.id === 'r')
    assert(!cache.get('new'))
  } finally {
    cache.clear()
  }
})
