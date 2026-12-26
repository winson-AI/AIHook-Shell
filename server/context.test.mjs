import assert from 'node:assert/strict'
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { invokeCli } from './cli.mjs'
import { remember, transfer } from './context.mjs'
import { locateCommand } from './local.mjs'

const cliTest = process.platform === 'win32' ? test.skip : test
const id = '12345678-1234-4321-a321-123456789abc'
const systemPrefix = 'Shared assignment. '
const system = systemPrefix + 'Review the current draft.'
const draft = (word) => '第一节 📖\n'.repeat(50) + word + '\nKeep the complete conclusion.'.repeat(24)
const review = (round, word) => ({
  task: { prompt: 'Unchanged goal. '.repeat(40) },
  member: { id: 'author', auditorId: 'reviewer' },
  stage: 'audit',
  final: true,
  round,
  candidate: draft(word),
  checkIds: ['H' + round],
  pending: [{ id: 'H' + round, note: word }],
  excerpts: { 1: word },
})

test('a final patch requires the same review assignment and consecutive final rounds', () => {
  const first = review(1, '旧原文')
  const second = review(2, '更新后')
  for (const [before, after] of [
    [{ stage: 'brainstorm' }, {}],
    [{}, { stage: 'synthesis' }],
    [{ final: false }, {}],
    [{}, { final: false }],
    [{}, { round: 3 }],
    [{ member: undefined }, { member: undefined }],
    [{}, { member: { id: 'other', auditorId: 'reviewer' } }],
    [{}, { member: { id: 'author', auditorId: 'different' } }],
    [{}, { candidate: first.candidate }],
    [{}, { candidate: 'small' }],
    [{}, { candidate: 'A completely different answer. '.repeat(50) }],
  ]) {
    const session = {}
    remember(session, id, JSON.stringify({ ...first, ...before }), 'old vote', systemPrefix)
    const current = { ...second, ...after }
    let details
    const { message } = transfer(session, {
      system,
      systemPrefix,
      prompt: JSON.stringify(current),
      onTransfer: (x) => (details = x),
    })
    const data = JSON.parse(message.split('\n\n').at(-1))
    assert.equal(data.candidate, current.candidate)
    assert(!data.candidatePatch && !details.incrementalAudit)
  }
})

test('missing, stale and unprofitable context carries the full request without a resume ID', () => {
  const session = {}
  const current = { system, systemPrefix, prompt: JSON.stringify(review(2, '修订')) }
  function assertFull(request) {
    let report
    const sent = transfer(session, { ...request, onTransfer: (x) => (report = x) })
    assert.deepEqual(sent, { id: undefined, message: request.system + '\n\n' + request.prompt })
    assert.deepEqual(report, { reused: false, savedBytes: 0 })
  }
  for (const invalid of [undefined, 'latest', '../../file', '--last']) {
    remember(session, invalid, JSON.stringify(review(1, '初稿')), 'old', systemPrefix)
    assertFull(current)
  }
  remember(session, id, JSON.stringify(review(1, '初稿')), 'old', systemPrefix)
  assertFull({ ...current, prompt: 'plain text' })
  assertFull({ ...current, system: 'Different instructions' })
  assertFull({ ...current, systemPrefix: 'New role', system: 'New role. Review.' })
  assertFull({ ...current, prompt: '{"stage":"audit","candidate":"new"}' })
})

// Only our two fake launchers are selected. Their session file lives in
// the temporary CLI workspace, so using the wrong ID or cwd fails the test.
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'aihook-review-fixture-'))
  const original = process.env
  const controller = new AbortController()
  t.after(async () => {
    controller.abort()
    process.env = original
    await rm(dir, { force: true, recursive: true })
  })
  process.env = {
    PATH: dir,
    HOME: dir,
    AIHOOK_CODEX_MODEL: 'standard-test',
    AIHOOK_CODEX_LIGHT_MODEL: 'tiny-test',
    AIHOOK_GEMINI_MODEL: 'gemini-standard-test',
    AIHOOK_GEMINI_LIGHT_MODEL: 'gemini-tiny-test',
  }
  await symlink(process.execPath, join(dir, 'node'))
  const source =
    '#!/usr/bin/env node\n' +
    String.raw`
    const fs = require('node:fs')
    const uuid = require('node:crypto').randomUUID
    const args = process.argv.slice(2)
    const codex = require('node:path').basename(process.argv[1]) === 'codex'
    const input = fs.readFileSync(0,'utf8')
    const payload = JSON.parse(input.split('\n\n').at(-1))
    const index = args.indexOf(codex ? 'resume' : '--resume')
    const previous = index < 0 ? undefined : JSON.parse(fs.readFileSync('fake-session','utf8'))
    if (previous && args[index+1] !== previous.id) process.exit(2)
    const id = previous && !payload.mismatch ? previous.id : uuid()
    const turn = (previous?.turn ?? 0) + 1
    const patch = payload.candidatePatch
    const candidate = patch
      ? previous.candidate.slice(0,patch.start)+patch.text+previous.candidate.slice(patch.end)
      : payload.candidate
    fs.writeFileSync('fake-session',JSON.stringify({id,turn,candidate}))
    const answer = JSON.stringify({args,cwd:process.cwd(),id,turn,payload,candidate,verdict:turn===1?'revise':'pass'})
    if (codex) {
      console.log(JSON.stringify({type:'thread.started',thread_id:id}))
      console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:answer}}))
      console.log(JSON.stringify({type:'turn.completed',usage:{input_tokens:turn*100,output_tokens:turn*20}}))
    } else console.log(JSON.stringify({session_id:id,response:answer}))
  `
  for (const provider of ['codex', 'gemini']) {
    const file = join(dir, provider)
    await writeFile(file, source, { mode: 0o700 })
    assert.equal(locateCommand(provider).path, file)
  }
  return async (provider, conversation, payload, options = {}) => {
    let report
    const result = await invokeCli(
      { kind: 'cli', model: provider },
      {
        signal: controller.signal,
        conversation,
        system,
        systemPrefix,
        stage: payload.stage,
        compactCli: true,
        reusable: true,
        tiered: true,
        prompt: JSON.stringify(payload),
        onUsage: () => {},
        onTransfer: (x) => (report = x),
        ...options,
      },
    )
    return { ...JSON.parse(result), report }
  }
}

cliTest(
  'both CLI sessions re-review successive deltas and recover from a rejected resume with the full candidate',
  async (t) => {
    const invoke = await fixture(t)
    for (const provider of ['codex', 'gemini']) {
      const role = {}
      const original = await invoke(provider, role, review(1, '第一稿'))
      assert.equal(original.verdict, 'revise')
      assert.equal(original.payload.candidate, draft('第一稿'))
      for (const round of [2, 3]) {
        const request = review(round, '第' + round + '稿 📚')
        const result = await invoke(provider, role, request, { reusable: round < 3 })
        assert.equal(result.id, original.id)
        assert.equal(result.turn, round)
        assert.equal(result.verdict, 'pass')
        assert(result.report.reused && result.report.incrementalAudit && result.report.savedBytes > 0)
        assert.equal(result.payload.candidate, undefined)
        assert(result.payload.candidatePatch)
        assert.equal(result.candidate, request.candidate)
        for (const field of ['pending', 'checkIds', 'excerpts'])
          assert.deepEqual(result.payload[field], request[field])
      }
      const independent = await invoke(provider, {}, review(3, '第3稿 📚'), { reusable: false })
      assert.notEqual(independent.id, original.id)
      assert(!independent.report.reused)
      assert.equal(independent.payload.candidate, draft('第3稿 📚'))
      const replacement = review(4, '另行复核')
      await assert.rejects(invoke(provider, role, { ...replacement, mismatch: true }), /未成功完成请求/)
      const retried = await invoke(provider, role, replacement)
      assert.notEqual(retried.id, original.id)
      assert.deepEqual(retried.payload, replacement)
      assert(!retried.report.reused)
    }
  },
)

cliTest('light and standard routes select fixed arguments and never resume a different model', async (t) => {
  const invoke = await fixture(t)
  for (const provider of ['codex', 'gemini']) {
    const role = {}
    const brainstorm = { stage: 'brainstorm', task: { prompt: '--model injected --effort high '.repeat(30) } }
    const light = await invoke(provider, role, brainstorm)
    const standard = await invoke(provider, role, { ...brainstorm, stage: 'synthesis' })
    assert.notEqual(light.cwd, standard.cwd)
    assert.notEqual(light.id, standard.id)
    assert.deepEqual(standard.payload.task, brainstorm.task)
    assert(!standard.report.reused)
    const prefix = provider === 'gemini' ? 'gemini-' : ''
    for (const [result, model] of [
      [light, 'tiny-test'],
      [standard, 'standard-test'],
    ]) {
      const { args } = result
      assert.equal(args.filter((x) => x === '--model').length, 1)
      assert.equal(args[args.indexOf('--model') + 1], prefix + model)
      assert(!args.includes('injected') && !args.includes('high'))
      if (provider === 'codex') {
        assert.equal(args.at(-1), '-')
        assert.equal(args.includes('--effort'), result === light)
        if (result === light) assert.equal(args[args.indexOf('--effort') + 1], 'low')
      } else {
        assert(!args.includes('--effort'))
        assert.equal(args[args.indexOf('--approval-mode') + 1], 'plan')
      }
    }
  }
})
