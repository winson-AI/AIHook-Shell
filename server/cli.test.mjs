import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { invokeCli, probeCli } from './cli.mjs'
import { runTask } from './engine.mjs'

const cliTest = process.platform === 'win32' ? test.skip : test
const endpoint = (model) => ({ kind: 'cli', model })

// Only these executables appear on PATH during tests. No real CLI may receive a prompt.
async function fakeCommands(t) {
  const dir = await mkdtemp(join(tmpdir(), 'aihook-commands-'))
  const previous = process.env
  process.env = {
    PATH: dir,
    HOME: dir,
    OTHER_SECRET: 'sensitive',
    OPENAI_API_KEY: 'fake-codex-key',
    GEMINI_API_KEY: 'fake-gemini-key',
    ANTHROPIC_API_KEY: 'fake-claude-key',
  }
  t.after(async () => {
    process.env = previous
    await rm(dir, { recursive: true, force: true })
  })
  // A packaged runtime can live in a folder containing spaces. A shebang
  // cannot quote the interpreter path. Resolve only our test runtime via PATH.
  await symlink(process.execPath, join(dir, 'node'))
  for (const name of ['codex', 'gemini', 'claude']) {
    const source =
      '#!/usr/bin/env node\n' +
      String.raw`
      const fs = require('node:fs')
      const name = require('node:path').basename(process.argv[1])
      const args = process.argv.slice(2)
      const input = fs.readFileSync(0, 'utf8')
      if (args.length === 1 && args[0] === '--version' && !input) {
        if (name === 'claude') process.exit(1)
        console.log('v1.2.3')
      } else if (input.includes('large-output')) {
        process.stdout.write('x'.repeat(1024 * 1024 + 1))
      } else if (input.includes('echo-key')) {
        console.log(process.env.OPENAI_API_KEY)
      } else if (input.includes('bad-exit')) {
        console.error('private diagnostic')
        process.exit(1)
      } else if (input.includes('session-expired')) {
        console.log(JSON.stringify({is_error:true,result:'Failed to authenticate: this login reached its time limit and cannot be renewed. private diagnostic'}))
        process.exitCode = 1
      } else if (input.includes('bad-json')) {
        console.log('{"error":"private diagnostic","response":"do not use"}')
      } else if (input.includes('billing-stderr')) {
        process.stderr.write('ERROR: Your credit balance is too ')
        setTimeout(() => console.error('low to access the Anthropic API. Please go to Plans & Billing to upgrade.'), 15)
        setTimeout(() => {}, 8000)
      } else if (input.includes('billing-structured')) {
        console.log('{"error":{"code":"insufficient_quota","message":"private diagnostic"}}')
        setTimeout(() => {}, 8000)
      } else if (input.includes('billing-claude')) {
        console.log('{"is_error":true,"result":"账户余额不足，请充值。"}')
        process.exitCode = 1
      } else if (input.includes('billing-limit')) {
        console.log(JSON.stringify({is_error:true,result:"You've hit your limit · resets tomorrow"}))
      } else if (input.includes('billing-zero')) {
        console.error('Warning: Remaining token balance: 0')
      } else if (input.includes('billing-direct')) {
        console.log("You’re out of tokens.")
      } else if (input.includes('token-discussion')) {
        console.log('在 UI 中展示“余额不足”和 insufficient_quota，并解释 out of tokens。')
      } else if (input.includes('cross-cli-fixture')) {
        const turn = JSON.parse(input.split('\n\n').at(-1))
        const {stage, member, peer, candidate} = turn
        if (name !== (stage === 'audit' ? member.auditorId : member.id)) process.exit(1)
        const text = stage === 'brainstorm' ? 'Proposal from ' + name :
          stage === 'debate' ? JSON.stringify({
            decision: 'accept', quote: peer.text, reason: 'This adds a reproducible verification step.',
            proposal: name + ' addressed ' + peer.name,
          }) :
          stage === 'audit' ? JSON.stringify({
            verdict:'pass', evidence: candidate.slice(0, 12), feedback:'The scope includes a verification step.',
          }) : turn.proposals.map(p => p.text).join(', ')
        console.log(name === 'codex' ? text : JSON.stringify({[name === 'claude' ? 'result' : 'response']:text}))
      } else if (input.includes('spawn-worker')) {
        const worker = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(()=>{}, 8000)'], { stdio: 'inherit' })
        fs.writeFileSync(process.env.HOME + '/started', process.cwd())
        setTimeout(()=>{}, 8000)
      } else {
        const result = JSON.stringify({
          name, args, input, cwd: process.cwd(),
          env: Object.keys(process.env).filter(k => /KEY|SECRET/.test(k)),
          hooks: name === 'gemini' && JSON.parse(fs.readFileSync('.gemini/settings.json')).hooksConfig.enabled,
          policy: name === 'gemini' && fs.readFileSync('.gemini/deny.toml', 'utf8'),
        })
        console.error('private diagnostic')
        console.log(name === 'codex' ? result : JSON.stringify({ result, response: result }))
      }
    `
    await writeFile(join(dir, name), source, { mode: 0o700 })
  }
  return dir
}

cliTest('version check only reports runnable commands', async (t) => {
  await fakeCommands(t)
  assert.deepEqual(await probeCli(), { codex: true, claude: false, gemini: true })
})

cliTest('three CLI output formats take turns on the same focused task via stdin', async (t) => {
  await fakeCommands(t)
  const names = ['codex', 'claude', 'gemini']
  const events = []
  const result = await runTask({
    prompt: 'cross-cli-fixture',
    mode: 'live',
    discussion: 'focused',
    maxRounds: 1,
    participants: names.map((id, i) => ({ id, name: id, auditorId: names[(i + 2) % 3] })),
    invoke: (call) => invokeCli(endpoint(call.id), call),
    emit: (event) => events.push(event),
  })
  assert.equal(result.status, 'completed')
  assert.equal(result.result, 'codex addressed claude, claude addressed gemini, gemini addressed codex')
  assert.equal(events.filter((e) => e.reply).length, 3)
  assert.equal(events.filter((e) => e.final && e.verdict === 'pass').length, 3)
})

cliTest(
  'explicit CLI billing failures stop hanging processes and never leak remote diagnostics',
  { timeout: 3500 },
  async (t) => {
    await fakeCommands(t)
    for (const [model, prompt] of [
      ['codex', 'billing-stderr'],
      ['gemini', 'billing-structured'],
      ['claude', 'billing-claude'],
      ['claude', 'billing-limit'],
      ['gemini', 'billing-zero'],
      ['codex', 'billing-direct'],
    ]) {
      await assert.rejects(invokeCli(endpoint(model), { prompt }), {
        message: '账号余额或可用 token 已耗尽，任务已停止',
      })
    }
    const discussion = await invokeCli(endpoint('codex'), { prompt: 'token-discussion' })
    assert.match(discussion, /insufficient_quota/)
  },
)

cliTest('fixed commands receive stdin in temporary directories and only their own credentials', async (t) => {
  await fakeCommands(t)
  const payload = { system: '审计约束', prompt: '$(exit 1); --version && @secret' }
  for (const model of ['codex', 'claude', 'gemini']) {
    const output = await invokeCli({ ...endpoint(model), url: '/usr/bin/false', args: ['--unsafe'] }, payload)
    const info = JSON.parse(output)
    assert.equal(info.name, model)
    assert.ok(!info.args.includes('--unsafe'))
    assert.ok(!info.args.join(' ').includes('审计约束'))
    assert.ok(!info.args.join(' ').includes('$(exit 1)'))
    assert.ok(info.input.includes(payload.system))
    assert.ok(info.input.includes('$(exit 1); --version &&'))
    assert.notEqual(info.cwd, process.cwd())
    assert.equal(existsSync(info.cwd), false)
    assert.deepEqual(info.env, [
      { codex: 'OPENAI_API_KEY', claude: 'ANTHROPIC_API_KEY', gemini: 'GEMINI_API_KEY' }[model],
    ])
    if (model === 'codex') {
      for (const flag of ['read-only', '--ephemeral', '--ignore-user-config', 'shell_tool', 'hooks']) {
        assert.ok(info.args.includes(flag))
      }
    } else if (model === 'claude') {
      assert.equal(info.args[info.args.indexOf('--tools') + 1], '')
      assert.ok(info.args.includes('--strict-mcp-config'))
      assert.ok(info.args.includes('--no-session-persistence'))
    } else {
      assert.equal(info.hooks, false)
      assert.match(info.policy, /decision = "deny"/)
      assert.equal(info.args[info.args.indexOf('--approval-mode') + 1], 'plan')
      assert.ok(!info.input.includes('@secret'))
    }
  }
})

cliTest('invalid programs, input limits, child errors and sensitive output are rejected', async (t) => {
  await fakeCommands(t)
  for (const model of ['/bin/sh', 'constructor', '__proto__', 'codex exec', ['codex']]) {
    await assert.rejects(invokeCli(endpoint(model), { prompt: 'test' }), /不支持/)
  }
  await assert.rejects(invokeCli(endpoint('codex'), { prompt: 'a'.repeat(1024 * 1024) }), /输入超过/)
  await assert.rejects(invokeCli(endpoint('codex'), { prompt: 'large-output' }), /输出超过/)
  await assert.rejects(invokeCli(endpoint('codex'), { prompt: 'echo-key' }), /凭据/)
  await assert.rejects(
    invokeCli(endpoint('claude'), { prompt: 'session-expired' }),
    (e) => e.message.includes('claude auth login') && !e.message.includes('private'),
  )
  for (const [model, prompt] of [
    ['claude', 'bad-exit'],
    ['gemini', 'bad-json'],
  ]) {
    await assert.rejects(invokeCli(endpoint(model), { prompt }), (e) => !/private|diagnostic/.test(e.message))
  }
})

cliTest(
  'abort also terminates a worker inheriting the CLI pipes, then cleans up',
  { timeout: 3000 },
  async (t) => {
    const dir = await fakeCommands(t)
    const controller = new AbortController()
    const task = invokeCli(endpoint('codex'), { prompt: 'spawn-worker', signal: controller.signal })
    const marker = join(dir, 'started')
    while (!existsSync(marker)) await wait(10, undefined, { signal: t.signal })
    const cwd = await readFile(marker, 'utf8')
    controller.abort()
    await assert.rejects(task, { name: 'AbortError' })
    assert.equal(existsSync(cwd), false)
    await assert.rejects(invokeCli(endpoint('codex'), { prompt: 'ignored', signal: controller.signal }), {
      name: 'AbortError',
    })
  },
)
