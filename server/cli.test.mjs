import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { codexTurn, transfer, remember } from './context.mjs'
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
      } else if (input.includes('minute-limit')) {
        console.log(JSON.stringify({error:{message:'Generate content requests per minute limit exceeded. private diagnostic'}}))
        process.exitCode=1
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
      } else if (input.includes('meter-fixture')) {
        const missing = input.includes('missing')
        const invalid = input.includes('invalid')
        if (name === 'gemini') {
          console.log(JSON.stringify({response:'final', stats:missing?undefined:{models:{
            main:{tokens:{input:70,prompt:100,cached:30,candidates:10,thoughts:8,tool:4,total:122}},
            router:{tokens:{input:9,cached:3,candidates:invalid?-1:5}},
          }}}))
        } else if (name === 'claude') {
          console.log(JSON.stringify({result:'final',usage:missing?undefined:{
            input_tokens:10,cache_creation_input_tokens:7,cache_read_input_tokens:invalid?'12':12,output_tokens:4,
          }}))
        } else {
          if (args[1]!=='--json'||args.at(-1)!=='-')process.exit(1)
          console.log(JSON.stringify({type:'thread.started',thread_id:'private thread'}))
          console.log(JSON.stringify({type:'turn.started'}))
          console.log(JSON.stringify({type:'item.completed',item:{type:'reasoning',text:'private '+process.env.OPENAI_API_KEY}}))
          console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'earlier update'}}))
          if(input.includes('malformed'))console.log('private diagnostic')
          else if(input.includes('no-message'))console.log(JSON.stringify({type:'turn.failed',error:{message:'private diagnostic'}}))
          else if(input.includes('cancelled'))console.log(JSON.stringify({type:'turn.aborted'}))
          else if(input.includes('credit-warning')) {
            process.stdout.write('{"type":"turn.failed","error":{"code":"insuff')
            setTimeout(()=>process.stdout.write('icient_quota"}}'),10)
            setTimeout(()=>{},8000)
          } else if(input.includes('credit-answer')) {
            process.stdout.write(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'账户余额不足，请充值'}}))
            setTimeout(()=>{},8000)
          } else if(input.includes('credit-error')) {
            console.log(JSON.stringify({type:'error',message:'API error: 402 private diagnostic'}))
            setTimeout(()=>{},8000)
          } else if(!input.includes('incomplete')) {
            process.stdout.write('{"type":"item.completed","item":{"type":"agent_message","text":"fi')
            setTimeout(()=>{
              process.stdout.write('nal"}}\r\n')
              process.stdout.write(JSON.stringify({type:'turn.completed',usage:missing?undefined:{
                input_tokens:100,cached_input_tokens:invalid?120:80,output_tokens:25,
              }}))
            },10)
          }
        }
      } else if (input.includes('session-test')) {
        const session = '12345678-1234-4321-a321-123456789abc'
        const resume = args.includes('resume') || args.includes('--resume')
        if (resume && !args.includes(session)) process.exit(4)
        const info={cwd:process.cwd(),input,args,role:process.env.GEMINI_SYSTEM_MD&&fs.readFileSync(process.env.GEMINI_SYSTEM_MD,'utf8')}
        const text=JSON.stringify(info)
        if(name==='codex'){
          if(resume && (args.includes('--no-subagents')||args.includes('--no-read-memories'))) process.exit(1)
          if(!args.includes('--ignore-user-config')||!args.includes('read-only')||!args.includes('shell_tool'))process.exit(1)
          console.log(JSON.stringify({type:'thread.started',thread_id:session}))
          console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text}}))
          console.log(JSON.stringify({type:'turn.completed',usage:resume?
          {input_tokens:19249,output_tokens:578,cached_input_tokens:12078}:
          {input_tokens:9137,output_tokens:277,cached_input_tokens:2944}}))
        }else{
          if(!args.includes('--admin-policy')||!args.includes('plan'))process.exit(1)
          console.log(JSON.stringify({session_id:session,response:text,stats:{models:{m:{tokens:{prompt:2049,candidates:280,thoughts:1695}}}}}))
        }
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
        if (name === 'codex' && args.includes('--json')) {
          console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text}}))
          console.log(JSON.stringify({type:'turn.completed',usage:{input_tokens:10,output_tokens:5}}))
        } else console.log(name === 'codex' ? text : JSON.stringify({[name === 'claude' ? 'result' : 'response']:text}))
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

cliTest(
  'opt-in CLI counters include cache reads once and expose only the answer and normalized totals',
  async (t) => {
    await fakeCommands(t)
    for (const [model, expected] of [
      ['codex', { inputTokens: 100, outputTokens: 25, cachedTokens: 80 }],
      ['claude', { inputTokens: 29, outputTokens: 4, cachedTokens: 12 }],
      ['gemini', { inputTokens: 116, outputTokens: 23, cachedTokens: 33 }],
    ]) {
      const readings = []
      for (const suffix of ['', 'missing', 'invalid']) {
        const result = await invokeCli(endpoint(model), {
          prompt: 'meter-fixture ' + suffix,
          onUsage: (usage) => readings.push(usage),
        })
        assert.equal(result, 'final')
      }
      assert.deepEqual(readings, [expected])
    }
    const plain = JSON.parse(await invokeCli(endpoint('codex'), { prompt: 'normal' }))
    assert(!plain.args.includes('--json'))
  },
)

cliTest(
  'metered Codex stops immediately on quota signals and rejects failed or incomplete answers',
  { timeout: 4000 },
  async (t) => {
    await fakeCommands(t)
    for (const suffix of [
      'malformed',
      'incomplete',
      'cancelled',
      'no-message',
      'credit-warning',
      'credit-answer',
      'credit-error',
    ]) {
      await assert.rejects(
        invokeCli(endpoint('codex'), {
          prompt: 'meter-fixture ' + suffix,
          onUsage: () => assert.fail('invalid run'),
        }),
        {
          message: suffix.startsWith('credit-')
            ? '账号余额或可用 token 已耗尽，任务已停止'
            : 'codex 未成功完成请求',
        },
      )
    }
  },
)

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

cliTest(
  'Gemini temporary request rate limits are distinct from balance errors and never leak diagnostics',
  async (t) => {
    await fakeCommands(t)
    await assert.rejects(invokeCli(endpoint('gemini'), { prompt: 'minute-limit' }), {
      message: 'gemini 请求过于频繁，请稍后再试',
    })
  },
)

cliTest('only the host can select a specific Gemini model and it cannot inject new flags', async (t) => {
  await fakeCommands(t)
  process.env.AIHOOK_GEMINI_MODEL = 'gemini-3.1-flash-lite'
  const info = JSON.parse(
    await invokeCli({ ...endpoint('gemini'), args: ['--danger'] }, { prompt: 'Text --model other' }),
  )
  assert.deepEqual(info.args.slice(0, 2), ['--model', 'gemini-3.1-flash-lite'])
  assert(!info.args.includes('--danger'))
  process.env.AIHOOK_GEMINI_MODEL = 'gemini-any --extra'
  await assert.rejects(invokeCli(endpoint('gemini'), { prompt: 'text' }), /模型名称无效/)
})

cliTest(
  'compact CLI transfers only unchanged role-local context by explicit ID and charges per-turn tokens',
  async (t) => {
    await fakeCommands(t)
    for (const model of ['codex', 'gemini']) {
      const usage = [],
        transfers = []
      const controller = new AbortController()
      const same = {
        signal: controller.signal,
        conversation: {},
        compactCli: true,
        reusable: true,
        system: 'session-test',
        onUsage: (u) => usage.push(u),
        onTransfer: (v) => transfers.push(v),
      }
      const body = {
        task: { prompt: 'Stable goal '.repeat(90) },
        member: { name: 'A' },
        pending: [{ id: 'H1' }],
      }
      const first = await invokeCli(endpoint(model), {
        ...same,
        prompt: JSON.stringify({ ...body, stage: 'brainstorm' }),
      })
      const merge = JSON.stringify({
        ...body,
        stage: 'synthesis',
        proposals: [{ text: first }, { text: 'New information' }],
      })
      const second = JSON.parse(await invokeCli(endpoint(model), { ...same, prompt: merge }))
      const initial = JSON.parse(first)
      assert.equal(initial.cwd, second.cwd)
      assert(!initial.args.includes('--resume') && !initial.args.includes('resume'))
      assert(!second.args.includes('--last'))
      assert(second.args.includes(model === 'codex' ? 'resume' : '--resume'))
      assert(!second.input.includes('Stable goal'))
      assert(second.input.includes('New information'))
      assert(second.input.includes('your previous reply'))
      assert(transfers[1].reused && transfers[1].savedBytes > 1000)
      if (model === 'codex') {
        assert.deepEqual(usage[1], { inputTokens: 10112, outputTokens: 301, cachedTokens: 9134 })
        assert(initial.args.includes('--no-subagents') && initial.args.includes('--no-read-memories'))
        assert(initial.args.some((x) => x.startsWith('model_instructions_file=')))
        for (const { args } of [initial, second]) {
          assert.equal(args[args.indexOf('--sandbox') + 1], 'read-only')
          assert.deepEqual(args.slice(0, 3), ['-a', 'never', 'exec'])
          for (const flag of [
            'skills.include_instructions=false',
            'incremental_tools',
            'code_mode_host',
            'unified_exec',
            'image_generation',
            'sleep_tool',
            'skills.max_context_tokens=1',
            'project_doc_max_bytes=0',
            'approval_policy="never"',
            'goals',
          ])
            assert(args.includes(flag))
        }
      } else {
        assert(initial.role?.includes('No tools'))
        assert.equal(usage[1].outputTokens, 1975)
      }
      const audit = JSON.parse(
        await invokeCli(endpoint(model), {
          ...same,
          conversation: {},
          prompt: JSON.stringify({ ...body, stage: 'audit', candidate: 'New draft' }),
        }),
      )
      assert.notEqual(audit.cwd, initial.cwd)
      assert(audit.input.includes('Stable goal') && !transfers[2].reused)
      controller.abort()
      for (let i = 0; i < 50 && [initial, audit].some((v) => existsSync(v.cwd)); i++) await wait(10)
      assert(!existsSync(initial.cwd) && !existsSync(audit.cwd))
    }
  },
)

test('session counters cannot regress and an invalid session cannot cause partial prompts', () => {
  const older = { inputTokens: 130, outputTokens: 30, cachedTokens: 60 }
  assert.equal(codexTurn(older, undefined), undefined)
  assert.equal(codexTurn(older, { ...older, outputTokens: 31, inputTokens: 129 }), undefined)
  assert.equal(codexTurn(older, { inputTokens: 131, outputTokens: 31, cachedTokens: 62 }), undefined)
  const session = {}
  const initial = {
    task: 'unchanged '.repeat(100),
    member: 'cli',
    candidate: 'version one',
    pending: [{ id: 'H1' }],
  }
  const updated = {
    ...initial,
    candidate: 'version two',
    pending: [],
    checkIds: ['H2'],
    excerpts: { 1: 'version two' },
  }
  const request = { prompt: JSON.stringify(updated), system: 'audit' }
  remember(session, '--last', JSON.stringify(initial), 'old', '')
  assert(!transfer(session, request).id)
  remember(session, '12345678-1234-4321-a321-123456789abc', JSON.stringify(initial), 'old', '')
  const { message, id } = transfer(session, request)
  assert(id)
  const payload = JSON.parse(message.split('\n\n').at(-1))
  assert.deepEqual(payload.reuse, ['task', 'member'])
  assert.deepEqual(payload.pending, [])
  assert.equal(payload.candidate, updated.candidate)
  assert.deepEqual(payload.checkIds, ['H2'])
  assert.deepEqual(payload.excerpts, updated.excerpts)
  assert(!transfer(session, { ...request, systemPrefix: 'changed' }).id)
})
