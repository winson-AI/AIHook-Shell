import { receiptStore } from './receipt-store.mjs'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, symlink, writeFile, stat, cp } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { createApi } from './api.mjs'
import { locateCommand } from './local.mjs'

const cliTest = process.platform === 'win32' ? test.skip : test
const draft = 'Run the test on a clean build and compare the result with the expected output.'
const reviewer =
  '#!/usr/bin/env node\n' +
  String.raw`
const fs = require('node:fs')
const { join, basename } = require('node:path')
const name = basename(process.argv[1])
const file = key => join(process.env.HOME, key)
const { stage, final, candidate, checkIds, excerpts,scope } =
  JSON.parse(fs.readFileSync(0, 'utf8').split('\n\n').at(-1))
fs.appendFileSync(file('calls'), name + ':' + stage + '\n')
if(scope==='D1')fs.writeFileSync(file('delta'),JSON.stringify({candidate,checkIds}))
if (stage==='synthesis' && name==='codex') {
  console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'Corrected test plan after review.'}}))
  console.log(JSON.stringify({type:'turn.completed',usage:{input_tokens:80,output_tokens:12}}))
  process.exitCode=0
} else if (stage !== 'audit' || !final || !candidate || !Array.isArray(checkIds)) process.exit(2)
else
if (name === 'gemini' && fs.existsSync(file('limit'))) {
  fs.unlinkSync(file('limit'))
  console.log(JSON.stringify({error: {code: 429, message: 'Too many requests'}}))
  process.exitCode = 1
} else {
  const suggest=name==='codex' && fs.existsSync(file('suggest'))
  if(suggest) fs.unlinkSync(file('suggest'))
  const bad=fs.existsSync(file('bad'))
  const reject=name==='gemini' && fs.existsSync(file('reject'))
  if(reject) fs.unlinkSync(file('reject'))
  const text = JSON.stringify({
    verdict: (suggest||reject)?'revise':'pass',
    ...(suggest && {revision:'New test plan with a mandatory second check.'}),
    evidence: bad?candidate.slice(0,5):excerpts?.[1] ?? candidate.slice(0, 24),
    checked: checkIds,
    feedback: 'The clean build test checks the expected output.'
  })
  if (name === 'codex') {
    console.log(JSON.stringify({type:'item.completed', item:{type:'agent_message', text}}))
    console.log(JSON.stringify({type:'turn.completed', usage:{input_tokens:80,output_tokens:12}}))
  } else {
    console.log(JSON.stringify({response:text, stats:{models:{'gemini-test':{tokens:{prompt:80,candidates:12}}}}}))
  }
}
`

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'aihook-preflight-'))
  const directory = join(root, 'history')
  const original = process.env
  let api, server, origin
  async function stop() {
    if (server) await new Promise((resolve) => server.close(resolve))
    await api?.close()
  }
  t.after(async () => {
    try {
      await stop()
    } finally {
      process.env = original
      await rm(root, { recursive: true, force: true })
    }
  })
  process.env = {
    PATH: root,
    HOME: root,
    TMPDIR: root,
    AIHOOK_PREFLIGHT_MODEL: 'small:local',
    AIHOOK_CODEX_MODEL: 'codex-test',
    AIHOOK_GEMINI_MODEL: 'gemini-test',
  }
  await symlink(process.execPath, join(root, 'node'))
  await writeFile(join(root, 'calls'), '')
  for (const name of ['codex', 'gemini']) {
    const path = join(root, name)
    await writeFile(path, reviewer, { mode: 0o700 })
    // The production resolver checks system directories as well as PATH.
    assert.equal(locateCommand(name).path, path)
  }
  const local = []
  const responses = []
  const weights = { digest: 'test-digest' }
  async function restart() {
    await stop()
    api = createApi({
      directory,
      discovery: {
        busy: () => false,
        preflightBinding: async (model) => ({ model, digest: weights.digest }),
        async preflight(binding, { prompt, system, signal, checkIds, onUsage, shape }) {
          local.push(binding)
          signal.throwIfAborted()
          assert.ok(prompt && system)
          onUsage({ inputTokens: 100, outputTokens: 50 })
          if (responses.length) return responses.shift()({ payload: JSON.parse(prompt), shape, checkIds })
          return JSON.stringify({ draft, checked: checkIds })
        },
      },
    })
    server = createServer(api.handle)
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    origin = 'http://127.0.0.1:' + server.address().port
  }
  async function request(path, body, status = 200) {
    const response = await fetch(origin + '/api/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', 'X-AIHook': '1', Origin: origin },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
      redirect: 'error',
    })
    const result = await response.json()
    assert.equal(response.status, status, path + ' ' + (result.error ?? ''))
    return result
  }
  async function finished({ id }) {
    for (let i = 0; i < 240; i++) {
      const { task } = await request('state?id=' + id)
      if (task?.id === id && task.status !== 'running') return task
      await delay(25)
    }
    assert.fail('Task did not finish')
  }
  await restart()
  const pair = []
  for (const name of ['Codex', 'Gemini'])
    pair.push(await request('endpoints', { name, model: name.toLowerCase(), kind: 'cli' }))
  const input = {
    participants: pair.map(({ id }, i) => ({ id, auditorId: pair[1 - i].id })),
    mode: 'live',
    language: 'en',
    prompt: 'Give a test plan to verify the build output.',
    compactCli: true,
    auditMode: 'adaptive',
    preflight: true,
    sharedCache: true,
    rules: { required: ['test'] },
  }
  return {
    input,
    local,
    responses,
    request,
    restart,
    finished,
    run: async (options) => finished(await request('tasks', { ...input, ...options })),
    root,
    stop,
    directory,
    weights,
    suggestOnce: () => writeFile(join(root, 'suggest'), ''),
    rejectOnce: () => writeFile(join(root, 'reject'), ''),
    limitOnce: () => writeFile(join(root, 'limit'), ''),
    calls: async () => (await readFile(join(root, 'calls'), 'utf8')).split('\n').filter(Boolean),
  }
}

const votes = ['codex:audit', 'gemini:audit']
function approved(task, count) {
  assert.equal(task.status, 'completed', task.error)
  assert.equal(task.result, draft)
  assert.equal(task.usage.calls, count)
  assert.equal(task.requests.length, count)
  const checks = task.events.filter((e) => e.final && e.verdict === 'pass')
  assert.deepEqual(checks.map((e) => e.agentId).sort(), task.participants.map((m) => m.id).sort())
}

cliTest('turning receipt reuse off saves one local inference but requires two fresh CLI votes', async (t) => {
  const { run, local, calls } = await fixture(t)
  const first = await run()
  approved(first, 3)
  assert.deepEqual(
    first.requests.map((r) => r.stage),
    ['preflight', 'audit', 'audit'],
  )
  assert.deepEqual(local, [{ model: 'small:local', digest: 'test-digest' }])
  assert.deepEqual((await calls()).sort(), votes)
  const second = await run({ reuseAudits: false })
  approved(second, 2)
  assert.notEqual(second.id, first.id)
  assert.deepEqual(
    second.requests.map((r) => r.stage),
    ['audit', 'audit'],
  )
  assert.ok(second.events.some((e) => e.localDraft === 'small:local' && e.cacheHit))
  assert.equal(first.usage.inputTokens - second.usage.inputTokens, 100)
  assert.equal(first.usage.outputTokens - second.usage.outputTokens, 50)
  assert.equal(local.length, 1)
  assert.deepEqual((await calls()).slice(2).sort(), votes)
})

cliTest('deleting the source or changing rules, input, team or model forces a fresh draft', async (t) => {
  const { run, input, local, request } = await fixture(t)
  const source = await run()
  approved(source, 3)
  await request('delete', { id: source.id })
  approved(await run(), 3)
  approved(await run({ rules: { required: ['test', 'output'] } }), 3)
  approved(await run({ prompt: 'Give a second build test plan.' }), 3)
  approved(await run({ participants: [...input.participants].reverse() }), 3)
  process.env.AIHOOK_CODEX_MODEL = 'codex-other'
  approved(await run(), 3)
  assert.equal(local.length, 6)
})

cliTest('blocked drafts stay unapproved and attachments cannot enter preflight', async (t) => {
  const { run, input, local, calls, request } = await fixture(t)
  await request('tasks', { ...input, attachments: [{ name: 'note.txt', text: 'sample' }] }, 400)
  assert.equal(local.length, 0)
  for (let i = 0; i < 2; i++) {
    const task = await run({ rules: { required: ['missing phrase'] } })
    assert.equal(task.status, 'needs_review', task.error)
    assert.equal(task.usage.stop, 'rules')
    assert.equal(task.usage.calls, 1)
    assert.equal(local.length, i + 1)
  }
  assert.deepEqual(await calls(), [])
})

cliTest('preflight respects token admission and reserves both votes as one batch', async (t) => {
  const { run, local, calls } = await fixture(t)
  const small = await run({ tokenBudget: 1 })
  assert.equal(small.status, 'needs_review')
  assert.equal(small.usage.stop, 'tokens')
  assert.equal(small.usage.calls, 0)
  assert.equal(local.length, 0)
  const partial = await run({ callBudget: 2 })
  assert.equal(partial.status, 'needs_review')
  assert.equal(partial.usage.stop, 'calls')
  assert.equal(partial.usage.calls, 1)
  assert.equal(local.length, 1)
  assert.deepEqual(await calls(), [])
  approved(await run(), 3)
  assert.equal(local.length, 2)
})

cliTest('restart after a final 429 reuses the local draft and retries only the missing vote', async (t) => {
  const { run, limitOnce, request, restart, finished, local, calls } = await fixture(t)
  await limitOnce()
  const paused = await run({ callBudget: 4, tokenBudget: 50000 })
  assert.equal(paused.status, 'failed')
  assert.equal(paused.resume?.persistent, true)
  assert.deepEqual(paused.resume.failed, ['Gemini'])
  assert.equal(paused.usage.calls, 3)
  const before = await calls()
  assert.deepEqual([...before].sort(), votes)
  assert.equal(local.length, 1)
  await restart()
  const { task } = await request('state')
  assert.equal(task.resume?.restarted, true)
  assert.deepEqual(task.usage, paused.usage)
  const done = await finished(await request('resume', { id: paused.id }))
  approved(done, 4)
  assert.equal(done.id, paused.id)
  assert.deepEqual(done.requests.slice(0, 3), paused.requests)
  assert.equal(done.usage.estimatedCalls, 1)
  assert.deepEqual(await calls(), [...before, 'gemini:audit'])
  assert.equal(local.length, 1)
})

cliTest('only the approved revision enters the cache, even when the cached vote must resume', async (t) => {
  const { run, local, request, restart, rejectOnce, limitOnce, finished, calls } = await fixture(t)
  await rejectOnce()
  const first = await run()
  assert.equal(first.status, 'completed')
  assert.equal(first.usage.calls, 6)
  assert.equal(first.result, 'Corrected test plan after review.')
  assert.notEqual(first.result, draft)
  await limitOnce()
  const second = await run({ reuseAudits: false })
  assert.equal(second.resume.saved, 1)
  assert.equal(second.cacheHit, true)
  await restart()
  const done = await finished(await request('resume', { id: second.id }))
  assert.equal(done.status, 'completed')
  assert.equal(done.result, first.result)
  assert.equal(done.usage.calls, 3)
  const message = done.events.find((e) => e.kind === 'message')
  assert.equal(message.cacheAuthor, 'Codex')
  assert.equal(message.localDraft, undefined)
  assert.equal(local.length, 1)
  assert.deepEqual((await calls()).slice(-3).sort(), ['codex:audit', 'gemini:audit', 'gemini:audit'])
})

const autoTask = {
  prompt: 'Give exactly two test cases, each with steps and expected results.',
  autoRules: true,
  autoRepair: true,
}
const localPlan = {
  principle: 'A test plan for the build.',
  cases: [
    { steps: 'Start a clean build.', expected: 'The bundle matches.' },
    { steps: 'Try a missing config.', expected: 'An error appears.' },
  ],
  checked: [],
}
cliTest('a single local correction precedes both votes, the repaired text alone can be cached', async (t) => {
  const { run, local, calls, responses } = await fixture(t)
  responses.push(
    ({ shape }) => {
      assert.equal(shape.cases.minItems, 2)
      return JSON.stringify({ ...localPlan, cases: [...localPlan.cases, localPlan.cases[0]] })
    },
    ({ payload, shape }) => {
      assert.equal(shape.cases.maxItems, 2)
      assert.ok(payload.errors.length)
      return JSON.stringify(localPlan)
    },
  )
  const result = await run({ ...autoTask, callBudget: 4, acceptance: { cases: 3 } })
  assert.equal(result.status, 'completed', result.error)
  assert.deepEqual(result.acceptance, { cases: 2, steps: true })
  assert.deepEqual(
    result.requests.map((r) => r.stage),
    ['preflight', 'repair', 'audit', 'audit'],
  )
  assert.equal(result.usage.inputTokens, 360)
  assert.equal(result.usage.outputTokens, 124)
  assert.equal(result.requests[1].tier, 'local')
  assert.equal(result.events.filter((e) => e.ruleErrors?.length).length, 1)
  assert.equal(result.result.match(/Test case/g).length, 2)
  assert.deepEqual((await calls()).sort(), votes)
  const cached = await run({ ...autoTask, callBudget: 2, reuseAudits: false })
  assert.equal(cached.cacheHit, true)
  assert.equal(cached.result, result.result)
  assert.equal(cached.usage.calls, 2)
  assert.equal(local.length, 2)
  const next = await run({ ...autoTask, autoRules: false, autoRepair: false })
  assert(!next.cacheHit)
  assert.equal(next.status, 'completed')
})
cliTest(
  'a second local defect, invalid settings or insufficient review budget never reach a CLI',
  async (t) => {
    const { run, input, local, calls, request } = await fixture(t)
    for (const bad of [
      { autoRules: 'true' },
      { autoRepair: 1 },
      { preflight: false, autoRules: true },
      { prompt: 'Must include "test".', rules: { forbidden: ['test'] } },
    ]) {
      await request('tasks', { ...input, ...bad }, 400)
    }
    assert.equal(local.length, 0)
    for (const [options, stop, n] of [
      [{ autoRepair: false }, 'rules', 1],
      [{ callBudget: 3 }, 'calls', 1],
      [{ callBudget: 4 }, 'rules', 2],
    ]) {
      const result = await run({ ...autoTask, ...options })
      assert.equal(result.status, 'needs_review')
      assert.equal(result.usage.stop, stop)
      assert.equal(result.usage.calls, n)
      assert.ok(result.ruleErrors.length)
      assert(!result.resume)
    }
    assert.deepEqual(await calls(), [])
  },
)
cliTest('a local correction followed by a 429 keeps its charge and draft across a restart', async (t) => {
  const { run, local, calls, responses, request, restart, limitOnce, finished } = await fixture(t)
  responses.push(
    () => '{',
    () => JSON.stringify(localPlan),
  )
  await limitOnce()
  const first = await run({ ...autoTask, callBudget: 5 })
  assert.equal(first.status, 'failed')
  assert.equal(first.resume.saved, 3)
  assert.equal(first.usage.calls, 4)
  const before = await calls()
  await restart()
  const result = await finished(await request('resume', { id: first.id }))
  assert.equal(result.status, 'completed', result.error)
  assert.deepEqual(result.requests.slice(0, 4), first.requests)
  assert.equal(result.events.filter((e) => e.ruleErrors?.length).length, 1)
  assert.equal(result.usage.calls, 5)
  assert.deepEqual(await calls(), [...before, 'gemini:audit'])
  assert.equal(local.length, 2)
})
cliTest('no automatic retry for a terminal diagnostic during local preflight', async (t) => {
  const { run, local, calls, responses } = await fixture(t)
  responses.push(() => JSON.stringify({ principle: 'insufficient credits', checked: [] }))
  const result = await run(autoTask)
  assert.equal(result.status, 'failed')
  assert(!result.resume)
  assert.equal(result.usage.calls, 1)
  assert.equal(local.length, 1)
  assert.deepEqual(await calls(), [])
})

cliTest(
  'staged rejection survives interruption without synthesizing, replaying votes or caching the wrong draft',
  async (t) => {
    const { run, suggestOnce, limitOnce, local, calls, request, restart, finished } = await fixture(t)
    await suggestOnce()
    await limitOnce()
    const options = { autoRules: true, autoRepair: true, callBudget: 5 }
    const paused = await run(options)
    assert.equal(paused.resume.saved, 3)
    assert.deepEqual(paused.resume.failed, ['Gemini'])
    assert.equal(paused.events.filter((e) => e.reviewCorrection).length, 1)
    assert.deepEqual(
      paused.requests.map((r) => r.stage),
      ['preflight', 'audit', 'audit', 'audit'],
    )
    assert.equal(paused.events.filter((e) => e.round === 1 && e.final).length, 1)
    const before = await calls()
    assert.equal(before[0], 'codex:audit')
    await restart()
    const done = await finished(await request('resume', { id: paused.id }))
    assert.equal(done.status, 'completed', done.error)
    assert.deepEqual(await calls(), [...before, 'gemini:audit'])
    assert.equal(done.usage.calls, 5)
    assert.equal(done.events.filter((e) => e.reviewCorrection).length, 1)
    assert.equal(done.events.filter((e) => e.final && e.round === 2 && e.verdict === 'pass').length, 2)
    assert.equal(done.result, 'New test plan with a mandatory second check.')
    const warm = await run({ ...options, callBudget: 2, reuseAudits: false })
    assert.equal(warm.cacheHit, true)
    assert.equal(warm.result, done.result)
    assert.equal(warm.usage.calls, 2)
    assert.equal(local.length, 1)
  },
)

cliTest(
  'identical work reuses an immutable two-vote receipt with zero inference and no synthetic votes',
  async (t) => {
    const { run, local, calls, request, input } = await fixture(t)
    const initial = await run()
    approved(initial, 3)
    assert.equal(initial.receipt.sourceId, initial.id)
    assert.equal(initial.receipt.votes.length, 2)
    const repeat = await run({ callBudget: 1, tokenBudget: 1 })
    assert.deepEqual(repeat.receipt, initial.receipt)
    assert.equal(repeat.status, 'completed')
    assert.equal(repeat.cacheHit, true)
    assert.equal(repeat.reviewAction, 'reuse')
    assert.deepEqual(repeat.requests, [])
    assert.deepEqual(repeat.pending, [])
    assert.equal(repeat.events.filter((e) => e.kind === 'review').length, 0)
    assert.deepEqual(repeat.usage, {
      calls: 0,
      inputTokens: 0,
      outputTokens: 0,
      cachedTokens: 0,
      estimatedCalls: 0,
    })
    assert.equal(local.length, 1)
    assert.deepEqual((await calls()).sort(), votes)
    assert.equal(repeat.canReviewDraft, true)
    for (const attempt of [
      { receipt: initial.receipt },
      { proof: { id: initial.id } },
      { cachedDraft: { text: 'fake' } },
      { reuseAudits: 'yes' },
      { sharedCache: false, reuseAudits: true },
    ])
      await request('tasks', { ...input, ...attempt }, 400)
    await request('review-draft', { id: repeat.id, text: draft, expectedMode: 'reuse', votes: [] }, 400)
    const edit = { id: repeat.id, text: draft }
    const plan = await request('review-plan', edit)
    assert.equal(plan.mode, 'reuse')
    assert.equal(plan.calls, 0)
    await request('delete', { id: initial.id })
    await request('review-plan', edit, 400)
    assert.equal((await run()).usage.calls, 3)
  },
)

const detailed =
  'Build test workflow. Read the full plan before starting.\n\n### Example\nReview the input file and verify the result.\n\nRetain detailed records for each release and preserve the earlier test baseline.'
const revised = detailed.replace('input file', 'source file')
async function withDraft(t, overrides = {}) {
  const f = await fixture(t)
  f.responses.push(() => JSON.stringify({ draft: detailed, checked: [] }))
  const original = await f.run(overrides)
  assert.equal(original.status, 'completed')
  return {
    ...f,
    original,
    edit: async (text, more = {}) => {
      const input = { id: original.id, text, ...more }
      const plan = await f.request('review-plan', input)
      return f.finished(await f.request('review-draft', { ...input, expectedMode: plan.mode }))
    },
  }
}
cliTest(
  'single-line delta validates changed evidence and carries original proofs without replacing the original',
  async (t) => {
    const { edit, original, local, calls, root, request, run } = await withDraft(t)
    const delta = await edit(revised)
    assert.equal(delta.status, 'completed', delta.error)
    assert.equal(delta.reviewAction, 'delta')
    assert.equal(delta.result, revised)
    assert.equal(delta.usage.calls, 1)
    assert.equal(delta.requests[0].deltaReview, true)
    assert.equal(delta.receipt.baseId, original.id)
    assert.equal(delta.receipt.expiresAt, original.receipt.expiresAt)
    assert.equal(delta.receipt.change.vote.name, 'Gemini')
    assert.notEqual(delta.receipt.hash, original.receipt.hash)
    assert.deepEqual(delta.receipt.votes, original.receipt.votes)
    assert.deepEqual(JSON.parse(await readFile(join(root, 'delta'), 'utf8')), {
      candidate: 'Review the source file and verify the result.',
      checkIds: ['D1'],
    })
    const repeat = await edit(revised)
    assert.equal(repeat.usage.calls, 0)
    assert.equal(repeat.receipt.id, delta.receipt.id)
    assert.equal((await run()).result, detailed)
    const second = { id: delta.id, text: revised.replace('earlier test', 'prior test') }
    assert.equal((await request('review-plan', second)).mode, 'full')
    await request('review-draft', { ...second, expectedMode: 'delta' }, 400)
    assert.equal(local.length, 1)
    assert.equal((await calls()).length, 3)
    const force = await edit(revised, { force: true })
    assert.equal(force.usage.calls, 2)
    assert.equal(force.reviewAction, 'full')
    assert.equal(force.result, revised)
  },
)
cliTest(
  'invalid local checks, broad edits, forged flags and rejected deltas do not silently inherit approvals',
  async (t) => {
    const { edit, original, request, root, calls, rejectOnce } = await withDraft(t)
    const invalid = { id: original.id, text: detailed.replaceAll('test', 'build') }
    assert.equal((await request('review-plan', invalid)).mode, 'blocked')
    await request('review-draft', { ...invalid, expectedMode: 'blocked' }, 400)
    await request('review-draft', { id: original.id, text: revised, expectedMode: 'reuse' }, 400)
    assert.equal((await calls()).length, 2)
    const changed = detailed.replace('Build test workflow', 'A replacement test workflow')
    const fresh = await edit(changed)
    assert.equal(fresh.usage.calls, 2)
    assert.equal(fresh.result, changed)
    await rejectOnce()
    const rejected = await edit(revised)
    assert.equal(rejected.status, 'needs_review')
    assert.ok(!rejected.receipt)
    await writeFile(join(root, 'bad'), '1')
    const invalidReceipt = await edit(revised)
    assert.equal(invalidReceipt.status, 'needs_review')
    assert.ok(!invalidReceipt.receipt && invalidReceipt.events.some((e) => e.replyError))
  },
)

cliTest(
  'expired edit scope cannot silently bill after restart but a full review can finish the missing vote',
  async (t) => {
    const { original, request, finished, limitOnce, restart, calls } = await withDraft(t, { receiptDays: 0 })
    await limitOnce()
    const full = await finished(
      await request('review-draft', {
        id: original.id,
        text: revised,
        force: true,
        expectedMode: 'full',
        callBudget: 3,
      }),
    )
    assert.deepEqual(full.resume.failed, ['Gemini'])
    const before = await calls()
    await restart()
    const done = await finished(await request('resume', { id: full.id }))
    assert.equal(done.status, 'completed', done.error)
    assert.equal(done.result, revised)
    assert.deepEqual(await calls(), [...before, 'gemini:audit'])
    assert.equal(done.receipt.votes.length, 2)
    await limitOnce()
    const delta = await finished(
      await request('review-draft', { id: done.id, text: detailed, expectedMode: 'delta', callBudget: 2 }),
    )
    assert.equal(delta.resume.failed[0], 'Gemini')
    assert(!delta.resume.persistent)
    const spent = await calls()
    await restart()
    const { task } = await request('state?id=' + delta.id)
    assert(!task.resume)
    assert.match(task.error, /凭证/)
    await request('resume', { id: delta.id }, 400)
    assert.deepEqual(await calls(), spent)
  },
)
cliTest(
  'an account configuration change invalidates receipt and edit planning, with no silent fallback',
  async (t) => {
    const { root, original, run, request, calls } = await withDraft(t)
    await writeFile(join(root, 'profile'), '')
    const before = await calls()
    process.env.CODEX_HOME = join(root, 'profile')
    await request('review-plan', { id: original.id, text: revised }, 400)
    assert.deepEqual(await calls(), before)
    const fresh = await run()
    assert(!fresh.cacheHit)
    assert.equal(fresh.usage.calls, 3)
  },
)

cliTest(
  'a sealed receipt survives restart without exposing text or credentials and retains its original deadline',
  async (t) => {
    const { original, request, run, restart, directory, local, calls, edit } = await withDraft(t)
    assert.equal(original.receiptDays, 7)
    assert.equal(original.receipt.expiresAt - original.receipt.issuedAt, 7 * 86400000)
    const dir = join(directory, '.receipts')
    for (const [filename, expected] of [
      ['', 0o700],
      ['local.key', 0o600],
      ['approvals.bin', 0o600],
    ]) {
      assert.equal((await stat(join(dir, filename))).mode & 0o777, expected)
    }
    const bytes = await readFile(join(dir, 'approvals.bin'))
    assert(!bytes.includes(original.result) && !bytes.includes(original.id))
    await restart()
    const state = await request('state')
    assert.equal(state.receiptStore.restored, 1)
    assert.deepEqual(state.endpoints.map((e) => e.id).sort(), original.participants.map((p) => p.id).sort())
    assert(state.endpoints.every((e) => e.kind === 'cli' && e.restored && !e.hasKey && !e.apiKey))
    assert(!JSON.stringify(state).includes('test-digest'))
    const warm = await run()
    assert.equal(warm.usage.calls, 0)
    assert.equal(warm.restoredReceipt, true)
    assert.deepEqual(warm.receipt, original.receipt)
    const delta = await edit(revised)
    assert.equal(delta.usage.calls, 1)
    assert.equal(delta.receipt.baseId, original.id)
    assert.equal(delta.receipt.expiresAt, original.receipt.expiresAt)
    await restart()
    const edited = await edit(revised)
    assert.equal(edited.restoredReceipt, true)
    assert.deepEqual(edited.receipt, delta.receipt)
    assert.equal(edited.usage.calls, 0)
    assert.equal(local.length, 1)
    assert.equal((await calls()).length, 3)
    await request('receipts/clear', {})
    await restart()
    assert.equal((await request('state')).receiptStore.count, 0)
    await request('review-plan', { id: original.id, text: original.result }, 400)
  },
)
cliTest('a key change or damaged vault never promotes the history copy to an approval', async (t) => {
  for (const name of ['approvals.bin', 'local.key']) {
    const { original, directory, restart, request } = await withDraft(t)
    const path = join(directory, '.receipts', name)
    const bytes = await readFile(path)
    bytes[bytes.length - 1] ^= 1
    await writeFile(path, bytes)
    await restart()
    const state = await request('state')
    assert.equal(state.receiptStore.restored, 0)
    assert.equal(state.task.result, original.result)
    assert.equal(state.endpoints.length, 0)
    assert(!state.task.canReviewDraft)
    await request('review-plan', { id: original.id, text: original.result }, 400)
  }
})
cliTest(
  'changed history, local weights, model configuration and session-only lifetime invalidate approvals',
  async (t) => {
    const { original, directory, run, request, restart, weights } = await withDraft(t)
    await writeFile(join(directory, original.id + '.json'), JSON.stringify({ ...original, result: revised }))
    const remade = await run()
    assert.equal(remade.usage.calls, 3)
    assert.notEqual(remade.receipt.id, original.receipt.id)
    weights.digest = 'replaced'
    const replacement = await run()
    assert.equal(replacement.usage.calls, 3)
    await request('review-plan', { id: remade.id, text: remade.result }, 400)
    process.env.AIHOOK_CODEX_MODEL = 'another-standard'
    await restart()
    const state = await request('state')
    assert.equal(state.endpoints.length, 0)
    assert.equal(state.receiptStore.count, 0)
  },
)
cliTest(
  '15 minute session mode never creates durable credentials or restores stale CLI aliases',
  async (t) => {
    const { run, request, input, restart, directory } = await fixture(t)
    for (const receiptDays of [2, 0.5, 31, '7', -1, null])
      await request('tasks', { ...input, receiptDays }, 400)
    const one = await run({ receiptDays: 0 })
    assert.equal(one.receipt.expiresAt - one.receipt.issuedAt, 15 * 60 * 1000)
    assert.equal((await run({ receiptDays: 0 })).usage.calls, 0)
    await assert.rejects(stat(join(directory, '.receipts')), (e) => e.code === 'ENOENT')
    await restart()
    assert.equal((await request('state')).endpoints.length, 0)
  },
)
cliTest(
  'removing unrelated history preserves approvals, deleting their source invalidates descendants',
  async (t) => {
    const { original, run, edit, request, restart } = await withDraft(t)
    const delta = await edit(revised)
    const other = await run({ prompt: 'different task' })
    await request('delete', { id: other.id })
    await restart()
    assert.equal((await run()).usage.calls, 0)
    await request('delete', { id: original.id })
    await restart()
    await request('review-plan', { id: delta.id, text: delta.result }, 400)
    assert.equal((await request('state')).receiptStore.count, 0)
  },
)
cliTest(
  'a throttled incremental review can resume after restart only with its verified parent receipt',
  async (t) => {
    const { original, request, finished, limitOnce, restart, calls } = await withDraft(t)
    await limitOnce()
    const delta = await finished(
      await request('review-draft', { id: original.id, text: revised, expectedMode: 'delta', callBudget: 2 }),
    )
    assert(delta.resume.persistent)
    const previous = await calls()
    await restart()
    const done = await finished(await request('resume', { id: delta.id }))
    assert.equal(done.status, 'completed', done.error)
    assert.deepEqual(await calls(), [...previous, 'gemini:audit'])
    assert.equal(done.receipt.baseId, original.id)
  },
)

cliTest(
  'a seven day receipt survives the old 15-minute threshold, expires on time and never slides',
  async (t) => {
    const { original, stop, directory } = await withDraft(t)
    await stop()
    let clock = original.receipt.issuedAt + 16 * 60 * 1000
    const options = {
      directory,
      endpoints: [],
      now: () => clock,
      taskPath: (id) => join(directory, id + '.json'),
    }
    const store = receiptStore(options)
    try {
      assert.equal(store.state().restored, 1)
      assert.equal(store.find((e) => e.proof.id === original.receipt.id).text, original.result)
      clock = original.receipt.expiresAt - 1
      assert.equal(store.find(() => true).proof.expiresAt, original.receipt.expiresAt)
      clock++
      assert.equal(
        store.find(() => true),
        undefined,
      )
      assert.equal(store.state().count, 0)
    } finally {
      store.close()
    }
    const after = receiptStore({ ...options, endpoints: [] })
    assert.equal(after.state().restored, 0)
    after.close()
  },
)

cliTest('copies in another data root cannot restore the CLI pair or authorize an approval', async (t) => {
  const { original, root, directory, restart, request } = await withDraft(t)
  const other = join(root, 'copied')
  await cp(directory, other, { recursive: true })
  const endpoints = []
  const store = receiptStore({ directory: other, endpoints, taskPath: (id) => join(other, id + '.json') })
  assert.equal(store.state().count, 0)
  assert.deepEqual(endpoints, [])
  store.close()
  await restart()
  assert.equal((await request('state?id=' + original.id)).task.canReviewDraft, true)
})

cliTest('a changed credential binding cannot resurrect a stored review after restart', async (t) => {
  const { original, request, restart, directory } = await withDraft(t)
  process.env.GEMINI_API_KEY = 'fixture-changed-credential'
  await restart()
  assert.equal((await request('state')).endpoints.length, 0)
  delete process.env.GEMINI_API_KEY
  await restart()
  assert((await request('state')).task.receipt)
  assert.equal((await request('state')).receiptStore.count, 0)
  await request('review-plan', { id: original.id, text: original.result }, 400)
  await assert.rejects(stat(join(directory, '.receipts', 'approvals.bin')), (e) => e.code === 'ENOENT')
})

cliTest(
  'revision lesson preview is free, a new draft gets two independent adapter votes, and only that new receipt is reusable',
  async (t) => {
    const { run, request, input, local, calls, rejectOnce, restart, responses } = await fixture(t)
    await rejectOnce()
    const source = await run()
    assert.equal(source.status, 'completed')
    assert(source.events.some((e) => e.verdict === 'revise'))
    const originalCalls = await calls()
    const { matches } = await request('lessons', input)
    assert.equal(matches.length, 1)
    const [lesson] = matches
    assert.equal(lesson.id, source.id)
    assert(!JSON.stringify(lesson).includes(source.result))
    assert.deepEqual(await calls(), originalCalls)
    assert.equal(local.length, 1)
    const choice = { lessonId: source.id, lessonFingerprint: lesson.fingerprint }
    const other = { ...input, prompt: 'A different software review' }
    assert.deepEqual((await request('lessons', other)).matches, [])
    await request('tasks', { ...other, ...choice }, 400)
    await request('tasks', { ...input, ...choice, lessonFingerprint: 'edited' }, 400)
    await request('tasks', { ...input, lesson: { correction: 'invented' } }, 400)
    responses.push(({ payload, checkIds }) => {
      assert.deepEqual(payload.lesson.findings, lesson.findings)
      assert.equal(payload.lesson.correction, lesson.correction)
      assert(!Object.hasOwn(payload.lesson, 'votes'))
      return JSON.stringify({ draft: 'A new test plan covers both the input and output.', checked: checkIds })
    })
    const fresh = await run(choice)
    assert.equal(fresh.status, 'completed', fresh.error)
    assert.equal(fresh.cacheHit, false)
    assert.notEqual(fresh.result, source.result)
    assert.notEqual(fresh.receipt.id, source.receipt.id)
    assert.equal(fresh.usage.calls, 3)
    assert.deepEqual((await calls()).slice(-2).sort(), votes)
    await restart()
    const reused = await run(choice)
    assert.equal(reused.usage.calls, 0)
    assert(reused.restoredReceipt)
    await request('delete', { id: source.id })
    await request('tasks', { ...input, ...choice }, 400)
    await request('review-plan', { id: fresh.id, text: fresh.result }, 400)
  },
)
