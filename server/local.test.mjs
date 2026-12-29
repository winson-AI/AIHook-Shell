import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, symlink, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createDiscovery, commandDirectories, locateCommand, inspectCli, localModels } from './local.mjs'
import { quotaMessage } from './quota.mjs'

const fixture = async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'aihook-path-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  return directory
}
const unix = process.platform === 'win32' ? test.skip : test
unix(
  'version probes distinguish missing, stale and usable launchers without retaining diagnostics',
  async (t) => {
    const dir = await fixture(t)
    const opts = { dirs: [dir] }
    await symlink(join(dir, 'missing'), join(dir, 'pi'))
    await writeFile(
      join(dir, 'codex'),
      '#!/bin/sh\n[ "$1" = --version ] || exit 42\necho "do-not-retain v2.1.353"\n',
      { mode: 0o700 },
    )
    assert.equal((await inspectCli('hermes', opts)).status, 'missing')
    assert.equal((await inspectCli('pi', opts)).status, 'failed')
    const match = await inspectCli('codex', opts)
    assert.equal(match.status, 'ready')
    assert.equal(match.version, '2.1.353')
    assert.ok(!JSON.stringify(match).includes('do-not-retain'))
    assert.throws(() => locateCommand('sh', [dir]), /不支持/)
    assert.throws(() => locateCommand('../pi', [dir]), /不支持/)
    const path = commandDirectories({ HOME: dir, PATH: './scripts:/tmp/repo/node_modules/.bin:' + dir })
    assert.ok(
      path.includes(dir) && !path.includes('./scripts') && !path.includes('/tmp/repo/node_modules/.bin'),
    )
  },
)

unix('native fallback must match the package optional dependency', async (t) => {
  const dir = await fixture(t)
  const root = join(dir, 'opencode-ai'),
    bin = join(root, 'bin', 'opencode.exe')
  const name = 'opencode-' + process.platform + '-' + process.arch
  const dependency = join(root, 'node_modules', name)
  await mkdir(join(root, 'bin'), { recursive: true })
  await mkdir(join(dependency, 'bin'), { recursive: true })
  await writeFile(bin, '#!/bin/sh\nexit 1\n', { mode: 0o700 })
  await symlink(bin, join(dir, 'opencode'))
  await writeFile(
    join(root, 'package.json'),
    JSON.stringify({ name: 'opencode-ai', optionalDependencies: { [name]: '3.5.1' } }),
  )
  const native = join(dependency, 'bin', 'opencode')
  await writeFile(native, '#!/bin/sh\necho 3.5.1\n', { mode: 0o700 })
  await writeFile(join(dependency, 'package.json'), JSON.stringify({ name, version: '0.1.2' }))
  assert.equal((await inspectCli('opencode', { dirs: [dir] })).status, 'failed')
  await writeFile(join(dependency, 'package.json'), JSON.stringify({ name, version: '3.5.1' }))
  const result = await inspectCli('opencode', { dirs: [dir] })
  assert.equal(result.status, 'ready')
  assert.match(result.detail, /原生/)
})

const found = { name: 'gemma3:27b', digest: 'abc', size: 2000000 }
const mock = (request) =>
  createDiscovery({
    request,
    inspect: async (id) => ({ kind: 'cli', id, status: 'missing' }),
    desktop: async () => [],
  })
test('Ollama catalog drops remote-only, duplicate runner, small placeholders and internal aliases', () => {
  const models = [
    { ...found, digest: 'xyz' },
    { ...found, details: { runner: 'ggml' } },
    { ...found, name: 'llamacpp:' + 'd'.repeat(64) },
    { ...found, name: 'gemini:latest', remote_host: 'untrusted' },
    { ...found, name: 'a:latest', remote_model: 'b' },
    { ...found, name: 'b:cloud' },
    { ...found, name: 'tiny', size: 266 },
  ]
  assert.deepEqual(
    localModels({ models }).map((m) => m.digest),
    ['abc'],
  )
})
test('discovery does not generate until explicit ping, checks digest and exact proof, retains status only for same model', async () => {
  const calls = []
  let digest = 'abc'
  let result = 'AIHOOK_READY'
  const discovery = mock(async (path, _, payload) => {
    calls.push(path)
    if (path === 'tags') return { models: [{ ...found, digest }] }
    assert.equal(payload.model, found.name)
    return { done: true, message: { content: result } }
  })
  const id = 'ollama:' + found.name
  assert.equal(discovery.state(), null)
  await assert.rejects(discovery.ping(id), /扫描/)
  await discovery.scan()
  assert.deepEqual(calls, ['tags'])
  await assert.rejects(discovery.ping('ollama:remote'), /扫描/)
  assert.equal((await discovery.ping(id)).status, 'ready')
  const getStatus = () => discovery.state().items.find((m) => m.id === id).status
  await discovery.scan()
  assert.equal(getStatus(), 'ready')
  digest = 'def'
  await assert.rejects(discovery.ping(id), /变更/)
  await discovery.scan()
  assert.equal(getStatus(), 'installed')
  result = 'unknown response'
  await assert.rejects(discovery.ping(id), /约定/)
  assert.equal(getStatus(), 'installed')
  assert.ok(!JSON.stringify(discovery.state()).includes(result))
})
test('a billing error stops scan immediately and does not start model calls', async () => {
  let count = 0
  const discovery = mock(async () => {
    count++
    throw Error(quotaMessage)
  })
  await assert.rejects(discovery.scan(), { message: quotaMessage })
  assert.equal(count, 1)
  assert.equal(discovery.busy(), false)
  assert.equal(discovery.state(), null)
})

test('preflight checks tags twice without discovery and sends only the text and required checks', async () => {
  const signal = new AbortController().signal
  const calls = [],
    readings = []
  const raw = '  {"draft":"改稿","checked":["H1","H3"]}\n'
  const discovery = createDiscovery({
    inspect: () => assert.fail('unrelated CLI'),
    desktop: () => assert.fail('desktop scan'),
    request: async (path, forwarded, data) => {
      assert.equal(forwarded, signal)
      calls.push({ path, data })
      if (path === 'tags')
        return { models: [found, { ...found, model: found.name, details: { runner: 'ggml' } }] }
      return { done: true, message: { content: raw }, prompt_eval_count: 321, eval_count: 47 }
    },
  })
  const binding = await discovery.preflightBinding(found.name, signal)
  assert.deepEqual(binding, { model: found.name, digest: found.digest })
  assert.equal(calls.length, 1)
  const result = await discovery.preflight(binding, {
    system: '规则',
    prompt: '待复核正文',
    checkIds: ['H1', 'H3'],
    signal,
    onUsage: (u) => readings.push(u),
    tools: [{ name: 'ignore' }],
    attachments: [{ type: 'image/png', dataUrl: 'data:image/png;base64,AQ==' }],
  })
  assert.equal(result, raw)
  assert.deepEqual(readings, [{ inputTokens: 321, outputTokens: 47, cachedTokens: 0 }])
  assert.deepEqual(
    calls.map((c) => c.path),
    ['tags', 'tags', 'chat'],
  )
  const { data } = calls.at(-1)
  assert.equal(data.model, found.name)
  assert.equal(data.stream, false)
  assert.equal(data.think, false)
  assert.deepEqual(data.tools, [])
  assert.deepEqual(data.messages, [
    { role: 'system', content: '规则' },
    { role: 'user', content: '待复核正文' },
  ])
  assert.equal(data.options.num_predict, 1800)
  assert(data.options.num_ctx >= 8192)
  assert.equal(data.options.temperature, 0)
  assert.deepEqual(data.format, {
    type: 'object',
    required: ['draft', 'checked', 'corrections'],
    additionalProperties: false,
    properties: {
      draft: { type: 'string' },
      corrections: { type: 'string' },
      checked: {
        type: 'array',
        items: { type: 'string', enum: ['H1', 'H3'] },
        uniqueItems: true,
        minItems: 2,
        maxItems: 2,
      },
    },
  })
  assert.equal(discovery.state(), null)
  await assert.rejects(discovery.invoke(binding, { prompt: 'unverified', signal }), /扫描/)
})

test('preflight rejects aliases, missing, remote, ambiguous and changed models before sending a prompt', async () => {
  let models = [found]
  const discovery = mock(async (path) => {
    assert.equal(path, 'tags')
    return { models }
  })
  const binding = await discovery.preflightBinding(found.name)
  for (const entries of [
    [],
    [{ ...found, digest: '' }],
    [{ ...found, digest: ' ' }],
    [{ ...found, size: 1 }],
    [{ ...found, remote_host: 'remote' }],
    [{ ...found, remote_model: 'other' }],
    [{ ...found, model: 'other' }],
    [found, { ...found, remote_host: 'host' }],
    [found, { ...found, digest: 'other', details: { runner: 'ggml' } }],
  ]) {
    models = entries
    await assert.rejects(discovery.preflight(binding, { prompt: 'secret' }), /预审需要名称和摘要唯一/)
  }
  for (const name of ['llamacpp:' + '0'.repeat(64), 'x:cloud']) {
    models = [{ ...found, name }]
    await assert.rejects(discovery.preflightBinding(name), /预审需要名称和摘要唯一/)
  }
  models = [{ ...found, digest: 'other' }]
  await assert.rejects(discovery.preflight(binding, { prompt: 'secret' }), /预审模型已变更/)
})

test('gpt-oss preflight uses low thinking and leaves answer parsing to the engine', async () => {
  const model = { ...found, name: 'gpt-oss:20b' }
  const discovery = mock(async (path, signal, data) => {
    if (path === 'tags') return { models: [model] }
    assert.equal(data.think, 'low')
    const checked = data.format.properties.checked
    assert.equal(checked.maxItems, 0)
    assert.equal(checked.items.enum, undefined)
    return { done: true, message: { content: 'not JSON' } }
  })
  const binding = await discovery.preflightBinding(model.name)
  assert.equal(
    await discovery.preflight(binding, { prompt: 'task', onUsage: () => assert.fail('unavailable usage') }),
    'not JSON',
  )
})

test('preflight propagates billing, truncation, timeouts and cancellation without retry or false readings', async () => {
  let result,
    attempts = 0
  const discovery = mock(async (path, signal) => {
    if (path === 'tags') return { models: [found] }
    attempts++
    if (result instanceof Error) throw result
    return { done: true, prompt_eval_count: 1, eval_count: 2, ...result }
  })
  const binding = await discovery.preflightBinding(found.name)
  const ask = (signal) =>
    discovery.preflight(binding, { signal, prompt: 'task', onUsage: () => assert.fail('failed response') })
  for (const [response, reason] of [
    [{ message: { content: '账户余额不足，请充值。' } }, { message: quotaMessage }],
    [Error(quotaMessage), { message: quotaMessage }],
    [{ done_reason: 'length', message: { content: 'truncated' } }, /已截断/],
    [{ done: false, message: { content: 'partial' } }, /未返回有效文本/],
    [new DOMException('timed out', 'TimeoutError'), { name: 'TimeoutError' }],
  ]) {
    result = response
    await assert.rejects(ask(), reason)
  }
  await assert.rejects(ask(AbortSignal.abort()), { name: 'AbortError' })
  assert.equal(attempts, 5)
  const stop = new AbortController()
  const cancelled = mock(async (path) => {
    assert.equal(path, 'tags')
    stop.abort()
    return { models: [found] }
  })
  await assert.rejects(cancelled.preflight(binding, { signal: stop.signal, prompt: 'task' }), {
    name: 'AbortError',
  })
})

test('Ollama usage only reports valid native counters for finished replies', async () => {
  const messages = []
  let counters
  const discovery = mock(async (path) =>
    path === 'tags' ? { models: [found] } : { done: true, message: { content: 'ok' }, ...counters },
  )
  await discovery.scan()
  const ask = () =>
    discovery.invoke({ model: found.name }, { prompt: 'task', onUsage: (m) => messages.push(m) })
  const valid = { prompt_eval_count: 102, eval_count: 23 }
  for (counters of [
    valid,
    {},
    { ...valid, eval_count: 1.5 },
    { ...valid, prompt_eval_count: '10' },
    { ...valid, eval_count: -1 },
  ]) {
    assert.equal(await ask(), 'ok')
  }
  counters = { ...valid, done_reason: 'length' }
  await assert.rejects(ask(), /截断/)
  assert.deepEqual(messages, [{ inputTokens: 102, outputTokens: 23, cachedTokens: 0 }])
})

test('scanned models use local chat only, support image input and request structured audits', async () => {
  let tag = found,
    chat
  const discovery = mock(async (path, signal, input) => {
    if (path === 'tags') return { models: [tag] }
    assert.equal(path, 'chat')
    chat = input
    return { done: true, message: { content: '答复' } }
  })
  await discovery.scan()
  const options = {
    stage: 'audit',
    system: '角色',
    prompt: '任务',
    attachments: [{ type: 'image/png', dataUrl: 'data:image/png;base64,AQ==' }],
  }
  assert.equal(await discovery.invoke({ model: found.name }, options), '答复')
  assert.equal(chat.think, false)
  assert.deepEqual(chat.messages[1].images, ['AQ=='])
  assert.deepEqual(chat.format.required, ['verdict', 'evidence', 'feedback'])
  await discovery.invoke({ model: found.name }, { ...options, stage: 'debate', discussion: 'focused' })
  assert.deepEqual(chat.format.required, ['quote', 'decision', 'reason', 'proposal'])
  assert.deepEqual(chat.format.properties.decision.enum, ['accept', 'adapt', 'challenge'])
  await discovery.invoke(
    { model: found.name },
    { ...options, stage: 'debate', discussion: 'focused', excerptCount: 3 },
  )
  assert.deepEqual(chat.format.properties.quote, { type: 'integer', enum: [1, 2, 3] })
  await discovery.invoke({ model: found.name }, { ...options, discussion: 'focused', excerptCount: 2 })
  assert.deepEqual(chat.format.properties.evidence, { type: 'integer', enum: [1, 2] })
  await discovery.invoke({ model: found.name }, { ...options, checkIds: ['H1', 'H2'] })
  assert.ok(chat.format.required.includes('checked'))
  assert.deepEqual(chat.format.properties.checked.items.enum, ['H1', 'H2'])
  await discovery.invoke({ model: found.name }, { ...options, stage: 'debate', discussion: 'shared' })
  assert.equal(chat.format, undefined)
  tag = { ...found, remote_host: 'not-local' }
  await assert.rejects(discovery.invoke({ model: found.name }, options), /变更/)
})

test('local structured drafting uses a fixed property per named item and retains exact example counts', async () => {
  const discovery = mock(async (path, signal, data) => {
    if (path === 'tags') return { models: [found] }
    const shape = data.format.properties
    assert.equal(shape.operations.type, 'object')
    assert.deepEqual(shape.operations.required, ['Submit', 'Resolve'])
    assert.equal(shape.operations.additionalProperties, false)
    assert.deepEqual(Object.keys(shape.operations.properties), ['Submit', 'Resolve'])
    assert.equal(shape.cases.minItems, 2)
    assert.equal(shape.cases.maxItems, 2)
    return { done: true, message: { content: 'fixture' } }
  })
  const { shapeFor, assembleDraft } = await import('./acceptance.mjs')
  const criteria = { operations: ['Submit', 'Resolve'], basis: 'source book', cases: 2, steps: true }
  const binding = await discovery.preflightBinding(found.name)
  await discovery.preflight(binding, { shape: shapeFor(criteria), system: 'Review', prompt: 'test' })
  const reply = {
    basis: 'source book',
    principle: 'Use the authoritative record.',
    operations: { Submit: 'Transfer data.', Resolve: 'Verify first.' },
    cases: [
      { steps: 'Check one.', expected: 'A' },
      { steps: 'Check two.', expected: 'B' },
    ],
  }
  assert.match(assembleDraft(reply, criteria, true), /Submit/)
  assert.equal(assembleDraft({ ...reply, basis: 'other' }, criteria, true), '')
  assert.equal(assembleDraft({ ...reply, operations: { Submit: 'again' } }, criteria, true), '')
})

for (const failure of ['列表为空', 'digest 变化', '读取失败']) {
  test(`ready 模型复查 tags ${failure}后清除凭据，重新扫描后可再次报到`, async () => {
    const readError = Error('tags 读取失败')
    let failing = false
    let chats = 0
    const discovery = mock(async (path) => {
      if (path === 'chat') {
        chats++
        return { done: true, message: { content: 'AIHOOK_READY' } }
      }
      if (path === 'tags' && failing) {
        if (failure === '读取失败') throw readError
        return { models: failure === '列表为空' ? [] : [{ ...found, digest: 'changed' }] }
      }
      return { models: [found] }
    })
    const id = 'ollama:' + found.name
    const scanModel = async () => (await discovery.scan()).items.find((item) => item.id === id)
    const item = await scanModel()
    await discovery.ping(id)
    assert.equal(item.status, 'ready')
    assert.match(item.detail, /AIHOOK_READY/)
    failing = true
    await assert.rejects(
      discovery.ping(id),
      failure === '读取失败' ? (error) => error === readError : /本机模型已变更，请重新扫描。/,
    )
    assert.equal(item.status, 'installed')
    assert.doesNotMatch(item.detail, /AIHOOK_READY/)
    assert.equal(chats, 1)
    failing = false
    const rescanned = await scanModel()
    assert.equal(rescanned.status, 'installed')
    assert.doesNotMatch(rescanned.detail, /AIHOOK_READY/)
    await discovery.ping(id)
    assert.equal(rescanned.status, 'ready')
    assert.match(rescanned.detail, /AIHOOK_READY/)
    assert.equal(chats, 2)
  })
}

test('scan reports ready for usable Ollama models', async () => {
  const scan = await mock(async () => ({ models: [found] })).scan()
  assert.equal(scan.modelState, 'ready')
  assert.equal(scan.modelIssue, undefined)
  assert.ok(scan.items.some((item) => item.kind === 'model'))
})

test('scan reports empty for empty and fully filtered Ollama lists', async () => {
  for (const models of [[], [{ ...found, name: '' }]]) {
    const scan = await mock(async () => ({ models })).scan()
    assert.equal(scan.modelState, 'empty')
    assert.equal(scan.modelIssue, undefined)
    assert.ok(!scan.items.some((item) => item.kind === 'model'))
    assert.ok(scan.items.some((item) => item.kind === 'cli'))
  }
})

test('scan distinguishes malformed Ollama lists from an unreachable port', async () => {
  for (const tags of [null, {}, { models: {} }]) {
    const scan = await mock(async () => tags).scan()
    assert.equal(scan.modelState, 'unavailable')
    assert.equal(scan.modelIssue, 'invalid')
    assert.ok(!scan.items.some((item) => item.kind === 'model'))
    assert.ok(scan.items.some((item) => item.kind === 'cli'))
  }
  const scan = await mock(async () => {
    throw new Error('ECONNREFUSED')
  }).scan()
  assert.equal(scan.modelState, 'unavailable')
  assert.equal(scan.modelIssue, 'port')
  assert.ok(!scan.items.some((item) => item.kind === 'model'))
  assert.ok(scan.items.some((item) => item.kind === 'cli'))
})
