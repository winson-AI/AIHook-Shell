import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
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
const { stage, final, candidate, checkIds, excerpts } =
  JSON.parse(fs.readFileSync(0, 'utf8').split('\n\n').at(-1))
fs.appendFileSync(file('calls'), name + ':' + stage + '\n')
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
  const reject=name==='gemini' && fs.existsSync(file('reject'))
  if(reject) fs.unlinkSync(file('reject'))
  const text = JSON.stringify({
    verdict: (suggest||reject)?'revise':'pass',
    ...(suggest && {revision:'New test plan with a mandatory second check.'}),
    evidence: excerpts?.[1] ?? candidate.slice(0, 24),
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
  async function restart() {
    await stop()
    api = createApi({
      directory,
      discovery: {
        busy: () => false,
        preflightBinding: async (model) => ({ model, digest: 'test-digest' }),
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

cliTest('a shared draft saves one local inference but requires two fresh CLI votes', async (t) => {
  const { run, local, calls } = await fixture(t)
  const first = await run()
  approved(first, 3)
  assert.deepEqual(
    first.requests.map((r) => r.stage),
    ['preflight', 'audit', 'audit'],
  )
  assert.deepEqual(local, [{ model: 'small:local', digest: 'test-digest' }])
  assert.deepEqual((await calls()).sort(), votes)
  const second = await run()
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
  const second = await run()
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
  const cached = await run({ ...autoTask, callBudget: 2 })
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
    const warm = await run({ ...options, callBudget: 2 })
    assert.equal(warm.cacheHit, true)
    assert.equal(warm.result, done.result)
    assert.equal(warm.usage.calls, 2)
    assert.equal(local.length, 1)
  },
)
