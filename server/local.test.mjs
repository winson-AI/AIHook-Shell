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
