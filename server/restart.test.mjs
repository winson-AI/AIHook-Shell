import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { commandDirectories, locateCommand } from './local.mjs'

const cliTest = process.platform === 'win32' ? test.skip : test
const serverPath = fileURLToPath(new URL('./start.mjs', import.meta.url))
const fakeCommand =
  '#!/usr/bin/env node\n' +
  String.raw`
const fs = require('node:fs')
const { join, basename } = require('node:path')
const name = basename(process.argv[1])
const { stage, candidate } = JSON.parse(fs.readFileSync(0, 'utf8').split('\n\n').at(-1))
const model = process.argv[process.argv.indexOf('--model') + 1]
const home = process.env.HOME
const once = marker => {
  const file = join(home, marker)
  if (!fs.existsSync(file)) return false
  fs.unlinkSync(file)
  return true
}
const host = process.ppid
const hold = stage === 'synthesis' && once('hold')
fs.appendFileSync(join(home, 'calls'), name + ':' + stage + ':' + model + '\n')
if (stage === 'synthesis' && once('terminal')) {
  console.log(JSON.stringify({type:'error',message:'insufficient_quota'}))
  process.exitCode=1
} else if (stage === 'synthesis' && once('longWait')) {
  console.error('429 Too many requests, retry in 3600s')
  process.exitCode=1
} else if (name === 'gemini' && stage === 'audit' && once('limit')) {
  console.log(JSON.stringify({ error: {code: 429, message: 'Too many requests'} }))
  process.exitCode = 1
} else if (hold) {
  // The host will be killed mid-call. This detached stub must exit too.
  setInterval(() => { if (process.ppid !== host) process.exit(0) }, 20)
  setTimeout(() => process.exit(1), 5000)
} else {
  const text = stage === 'brainstorm' ? 'Proposal from ' + name :
    stage === 'synthesis' ? 'Combine both proposals and test the result.' :
    JSON.stringify({ verdict:'pass', evidence:candidate.slice(0, 12), feedback:'The plan includes verification.' })
  if (name === 'codex') {
    console.log(JSON.stringify({type:'item.completed', item:{type:'agent_message', text}}))
    console.log(JSON.stringify({type:'turn.completed', usage:{input_tokens:100,output_tokens:12}}))
  } else {
    console.log(JSON.stringify({response:text, stats:{models:{[model]:{tokens:{prompt:100,candidates:12}}}}}))
  }
}
`

async function fixture(t, marker, options = {}) {
  const root = await mkdtemp(join(tmpdir(), 'aihook-restart-'))
  const directory = join(root, 'history')
  const env = {
    PATH: root,
    HOME: root,
    TMPDIR: root,
    PORT: '0',
    AIHOOK_DATA: directory,
    AIHOOK_CODEX_LIGHT_MODEL: 'cx-lite',
    AIHOOK_CODEX_MODEL: 'cx-standard',
    AIHOOK_GEMINI_LIGHT_MODEL: 'gemini-lite',
    AIHOOK_GEMINI_MODEL: 'gemini-standard',
  }
  let server, origin
  async function stop(signal = 'SIGTERM') {
    if (!server || server.exitCode !== null || server.signalCode !== null) return
    const exited = once(server, 'exit')
    server.kill(signal)
    await exited
  }
  t.after(async () => {
    await stop()
    await rm(root, { recursive: true, force: true })
  })

  // No user environment, credentials or CLI programs enter the host process.
  await symlink(process.execPath, join(root, 'node'))
  await writeFile(join(root, marker), '')
  for (const name of ['codex', 'gemini']) {
    const path = join(root, name)
    await writeFile(path, fakeCommand, { mode: 0o700 })
    // The resolver also searches system paths. Fail before any invocation
    // if either of the stubs would not win lookup.
    assert.equal(locateCommand(name, commandDirectories(env)).path, path)
  }

  async function restart(config = {}, signal) {
    await stop(signal)
    server = spawn(process.execPath, [serverPath], {
      env: { ...env, ...config },
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    for await (const line of createInterface({ input: server.stdout })) {
      const address = /^AIHook Shell\s+(http:\/\/127\.0\.0\.1:\d+)\/$/.exec(line)
      if (address) {
        origin = address[1]
        return
      }
    }
    assert.fail('Test host did not start')
  }
  async function request(path, body, denied = false) {
    const response = await fetch(origin + '/api/' + path, {
      method: body ? 'POST' : 'GET',
      body: JSON.stringify(body),
      headers: { 'X-AIHook': '1', 'Content-Type': 'application/json', Origin: origin },
      signal: AbortSignal.timeout(5000),
    })
    const data = await response.json()
    assert.equal(response.status, denied ? 400 : 200, path + ' ' + (data.error ?? ''))
    if (denied) assert.ok(data.error)
    if (data.task) assert.ok(!Object.hasOwn(data.task, 'checkpoint'))
    if (data.history) assert.ok(data.history.every((item) => !Object.hasOwn(item, 'checkpoint')))
    return data
  }
  async function finished(id) {
    for (let i = 0; i < 240; i++) {
      const { task } = await request('state?id=' + id)
      if (task?.id === id && task.status !== 'running') return task
      await delay(25)
    }
    assert.fail('Task never reached a terminal state')
  }
  await restart()
  const pair = []
  for (const name of ['Codex', 'Gemini'])
    pair.push(await request('endpoints', { name, kind: 'cli', model: name.toLowerCase() }))
  const participants = pair.map(({ id }, i) => ({ id, auditorId: pair[1 - i].id }))
  const { id } = await request('tasks', {
    mode: 'live',
    prompt: 'Give a short plan that includes verification.',
    language: 'en',
    participants,
    auditMode: 'adaptive',
    compactCli: true,
    tiered: true,
    callBudget: 6,
    tokenBudget: 50000,
    ...options,
  })
  const calls = async () => (await readFile(join(root, 'calls'), 'utf8')).trim().split('\n')
  const stored = async () => JSON.parse(await readFile(join(directory, id + '.json'), 'utf8'))
  return { id, request, restart, finished: () => finished(id), calls, stored }
}

cliTest(
  'restart after Gemini 429 restores the same budget and retries only the missing final vote',
  async (t) => {
    const { id, request, restart, finished, calls, stored } = await fixture(t, 'limit')
    const paused = await finished()
    assert.equal(paused.status, 'failed')
    assert.equal(paused.compactCli, true)
    assert.equal(paused.tiered, true)
    assert.equal(paused.resume?.persistent, true)
    assert.equal(paused.resume.saved, 4)
    assert.equal(paused.usage.calls, 5)
    assert.equal(paused.usage.outputTokens, 48)
    assert.equal(paused.usage.estimatedCalls, 1)
    assert.ok((await stored()).checkpoint)
    const first = await calls()
    assert.deepEqual(paused.requests.map((r) => r.tier).sort(), [
      'light',
      'light',
      'standard',
      'standard',
      'standard',
    ])
    assert.deepEqual(
      paused.requests.map((r) => [r.name.toLowerCase(), r.stage, r.model].join(':')).sort(),
      [...first].sort(),
    )
    assert.deepEqual([...first].sort(), [
      'codex:audit:cx-standard',
      'codex:brainstorm:cx-lite',
      'codex:synthesis:cx-standard',
      'gemini:audit:gemini-standard',
      'gemini:brainstorm:gemini-lite',
    ])
    await restart({ AIHOOK_CODEX_LIGHT_MODEL: 'changed-lite' })
    const state = await request('state')
    assert.deepEqual(state.endpoints, [])
    assert.deepEqual(state.task.resume, { persistent: true, restarted: true, saved: 4, failed: ['Gemini'] })
    assert.deepEqual(state.task.usage, paused.usage)
    assert.match((await request('resume', { id }, true)).error, /模型配置/)
    assert.deepEqual((await request('state')).endpoints, [])
    assert.deepEqual(await calls(), first)

    await restart()
    assert.deepEqual((await request('state')).task.resume, state.task.resume)
    assert.deepEqual(await request('resume', { id }), { id })
    const done = await finished()
    assert.equal(done.status, 'completed', done.error)
    assert.deepEqual(await calls(), [...first, 'gemini:audit:gemini-standard'])
    assert.equal(done.id, id)
    assert.equal(done.tokenBudget, 50000)
    assert.equal(done.callBudget, 6)
    assert.equal(done.usage.calls, 6)
    assert.equal(done.usage.inputTokens, paused.usage.inputTokens + 100)
    assert.equal(done.usage.outputTokens, paused.usage.outputTokens + 12)
    assert.equal(done.usage.estimatedCalls, 1)
    assert.equal(done.requests.length, 6)
    assert.equal(done.requests.filter((r) => r.failed).length, 1)
    assert.deepEqual(done.requests.slice(0, 5), paused.requests)
    assert.equal(done.events.filter((e) => e.final && e.verdict === 'pass').length, 2)
    assert.deepEqual((await request('state')).endpoints.map((e) => e.model).sort(), ['codex', 'gemini'])
    assert.ok(!done.resume)
    assert.ok(!(await stored()).checkpoint)
    await restart()
    assert.ok(!(await request('state')).task.resume)
    await request('resume', { id }, true)
  },
)

cliTest(
  'abrupt host exit preserves both independent proposals and the cost of the interrupted merge',
  async (t) => {
    const { id, request, restart, finished, calls, stored } = await fixture(t, 'hold')
    for (let i = 0; i < 240; i++) {
      if ((await stored()).usage.calls === 3 && (await calls()).length === 3) break
      await delay(20)
    }
    const before = await calls()
    assert.equal(before.length, 3)
    assert.equal(before[2], 'codex:synthesis:cx-standard')
    await restart({}, 'SIGKILL')
    const { task } = await request('state')
    assert.deepEqual(task.resume, { persistent: true, restarted: true, saved: 2, failed: ['Codex'] })
    assert.equal(task.usage.calls, 3)
    assert.deepEqual(await request('resume', { id }), { id })
    const done = await finished()
    assert.equal(done.status, 'completed', done.error)
    assert.equal(done.usage.calls, 6)
    assert.equal(done.usage.estimatedCalls, 1)
    assert.equal(done.usage.inputTokens, task.usage.inputTokens + 300)
    assert.deepEqual((await calls()).slice(3).sort(), [
      'codex:audit:cx-standard',
      'codex:synthesis:cx-standard',
      'gemini:audit:gemini-standard',
    ])
    assert.equal(done.events.filter((e) => e.stage === 'brainstorm' && e.kind === 'message').length, 2)
    assert.ok(!done.resume)
  },
)

cliTest('a long retry delay survives a restart and cannot be bypassed by the resume endpoint', async (t) => {
  const { id, request, finished, calls, restart } = await fixture(t, 'longWait')
  const paused = await finished()
  assert(paused.resume?.retryAt > Date.now() + 3500000)
  assert.equal(paused.resume.saved, 2)
  await restart()
  assert.deepEqual((await request('state')).task.resume, paused.resume)
  assert.match((await request('resume', { id }, true)).error, /限流/)
  assert.equal((await calls()).length, 3)
})

cliTest('a terminal billing error clears the checkpoint even after restart', async (t) => {
  const { id, request, finished, calls, restart, stored } = await fixture(t, 'terminal')
  const failed = await finished()
  assert.equal(failed.status, 'failed')
  assert.match(failed.error, /余额|额度|token/i)
  assert(!failed.resume && !(await stored()).checkpoint)
  await restart()
  await request('resume', { id }, true)
  assert.equal((await calls()).length, 3)
})

cliTest('text attachments keep the rate-limit continuation in memory only', async (t) => {
  const { id, request, finished, restart, stored } = await fixture(t, 'limit', {
    attachments: [{ name: 'demo.txt', text: 'local sample' }],
  })
  const paused = await finished()
  assert.equal(paused.resume.saved, 4)
  assert(!paused.resume.persistent && !(await stored()).checkpoint)
  await restart()
  assert(!(await request('state')).task.resume)
  await request('resume', { id }, true)
})
