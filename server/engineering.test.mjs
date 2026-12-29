import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { engineeringSession, engineeringInput, applyEdits, auditNeeded } from './engineering.mjs'
import { quotaMessage } from './quota.mjs'

const file = 'server/example.mjs',
  suite = 'server/example.test.mjs'
const edit = { file, start: 1, end: 1, text: 'export const value=2' }
function fixture(t, { local = 'pass', cross = 'pass', build = 'true', fail = false, stop = false } = {}) {
  const project = mkdtempSync(join(tmpdir(), 'aihook-engineering-'))
  t.after(() => rmSync(project, { recursive: true, force: true }))
  mkdirSync(join(project, 'server'))
  const put = (p, s) => writeFileSync(join(project, p), s)
  put(file, 'export const value=1\n')
  put(
    suite,
    `import test from 'node:test'
 import {value} from './example.mjs'
 test('value',()=>{if(value!==${fail ? 3 : 2})throw Error('mismatch')})`,
  )
  put('package.json', JSON.stringify({ scripts: { build } }))
  const spec = {
    project,
    goal: 'update value',
    files: { [file]: [[1, 1]], [suite]: [[1, 3]] },
    editable: [file],
    tests: [suite],
  }
  put('task.json', JSON.stringify(spec))
  const calls = []
  const session = engineeringSession(join(project, 'task.json'), {
    discovery: { preflightBinding: async () => ({ digest: 'local' }) },
    request: async (_, signal, data) => {
      calls.push('ollama')
      if (stop) throw Error(quotaMessage)
      const result = data.format.properties.draft
        ? { draft: 'change value' }
        : { verdict: local, reason: 'review' }
      return {
        done: true,
        message: { content: JSON.stringify(result) },
        prompt_eval_count: 10,
        eval_count: 5,
      }
    },
    cli: async ({ model }, { onUsage }) => {
      calls.push(model)
      onUsage({ inputTokens: 100, outputTokens: 20, cachedTokens: 0 })
      return JSON.stringify(model === 'codex' ? [edit] : { verdict: cross, reason: 'audit' })
    },
  })
  const submit = (action, extra = {}) =>
    session.submit({ action, id: session.state().id, approved: true, ...extra }, new AbortController().signal)
  return { calls, session, spec, submit, put }
}
test('engineering approval binds a single patch and validates a copy, not the original', async (t) => {
  const { calls, spec, submit } = fixture(t)
  await assert.rejects(submit('propose', { approved: false }))
  await assert.rejects(submit('verify'))
  assert.deepEqual(calls, [])
  const candidate = await submit('propose')
  assert.equal(candidate.phase, 'approval')
  await assert.rejects(submit('verify', { id: 'old' }))
  const result = await submit('verify', { edits: [] })
  assert.equal(result.phase, 'accepted')
  assert.deepEqual(
    result.checks.map((c) => c.name),
    ['build', 'test'],
  )
  assert.deepEqual(calls, ['ollama', 'codex', 'ollama'])
  assert.equal(result.usage.length, 3)
  assert.match(readFileSync(join(spec.project, file), 'utf8'), /value=1/)
  assert.match(readFileSync(join(result.workspace, file), 'utf8'), /value=2/)
  await assert.rejects(submit('verify'))
})
for (const [name, options, steps] of [
  ['build', { build: 'exit 1' }, 1],
  ['test', { fail: true }, 2],
]) {
  test('failed ' + name + ' overrides model verdicts and avoids audit cost', async (t) => {
    const { submit, calls } = fixture(t, { ...options, local: 'revise' })
    await submit('propose')
    const result = await submit('verify')
    assert.equal(result.phase, 'blocked')
    assert.equal(result.checks.length, steps)
    assert.equal(result.checks.at(-1).ok, false)
    assert(!calls.includes('gemini'))
  })
}
test('cross-review on multi-file changes or dissent and veto after green tests', async (t) => {
  assert(auditNeeded(['src/a.ts', 'src/b.ts'], { verdict: 'pass' }))
  assert(!auditNeeded([file, suite], { verdict: 'pass' }))
  const { submit, calls } = fixture(t, { local: 'revise', cross: 'revise' })
  await submit('propose')
  const job = await submit('verify')
  assert.equal(job.phase, 'blocked')
  assert.deepEqual(calls, ['ollama', 'codex', 'ollama', 'gemini'])
})
test('reject stale code, missing tests, redirects, overlapping ranges and test replacement', async (t) => {
  const { spec, submit, put } = fixture(t)
  assert.throws(() => engineeringInput({ ...spec, tests: [] }))
  const input = engineeringInput({ ...spec, editable: [file, suite] })
  for (const edits of [
    [edit, edit],
    [{ ...edit, start: 2, end: 2 }],
    [{ ...edit, file: suite }],
    [{ ...edit, file: '../example.mjs' }],
  ])
    assert.throws(() => applyEdits(input, edits))
  symlinkSync(join(spec.project, file), join(spec.project, 'server/link.mjs'))
  assert.throws(() => engineeringInput({ ...spec, files: { ...spec.files, 'server/link.mjs': [[1, 1]] } }))
  await submit('propose')
  put(file, 'changed')
  await assert.rejects(submit('verify'))
})
test('local quota diagnostic ends engineering before any cloud request', async (t) => {
  const { submit, calls } = fixture(t, { stop: true })
  await assert.rejects(submit('propose'), { message: quotaMessage })
  assert.deepEqual(calls, ['ollama'])
})

test('host opts into contract preview; one constrained local correction before approval, no extra CLI', async (t) => {
  const { spec, put } = fixture(t)
  put(
    suite,
    [
      'for (const [syncState, syncIssue, label] of [',
      "  ['empty', undefined, /none/],",
      ']) {',
      '  await setup(page, { syncState, syncIssue })',
      '  await expect(page.locator("p")).toContainText(label)',
      '}',
    ].join('\n'),
  )
  spec.goal = 'return syncState'
  assert.equal(engineeringInput(spec).contracts, undefined)
  spec.autoContracts = true
  put('spec.json', JSON.stringify(spec))
  const calls = []
  const session = engineeringSession(join(spec.project, 'spec.json'), {
    discovery: { preflightBinding: async () => ({ digest: 'fixed' }) },
    request: async (_, signal, data) => {
      const shape = data.format.properties
      calls.push(Object.keys(shape)[0])
      const result = shape.draft
        ? { draft: 'plan' }
        : shape.replace0
          ? { replace0: 'syncError' }
          : { verdict: 'pass', reason: 'ok' }
      return {
        done: true,
        message: { content: JSON.stringify(result) },
        prompt_eval_count: 20,
        eval_count: 5,
      }
    },
    cli: async (_, req) => {
      assert.match(req.prompt, /syncIssue/)
      calls.push('codex')
      return JSON.stringify([{ ...edit, text: "export const result={syncState:'empty',syncError:'none'}" }])
    },
  })
  const job = await session.submit(
    { action: 'propose', approved: true, id: session.state().id },
    new AbortController().signal,
  )
  assert.deepEqual(calls, ['draft', 'codex', 'verdict', 'replace0', 'verdict'])
  assert.equal(job.phase, 'approval')
  assert.equal(job.originalReview.gaps.length, 1)
  assert.deepEqual(job.review.gaps, [])
  assert.match(job.edits[0].text, /syncIssue/)
  assert.equal(job.corrections.length, 1)
})

test('host model choices bind both CLI roles and local checks, missing metering stays unknown', async (t) => {
  const { spec, put } = fixture(t)
  spec.routing = {
    ollama: ['example:1', 'example:2'],
    codex: ['model-a', 'model-b'],
    gemini: ['gemini-example'],
  }
  spec.alwaysAudit = true
  put('route.json', JSON.stringify(spec))
  const calls = []
  const newSession = () =>
    engineeringSession(join(spec.project, 'route.json'), {
      discovery: { preflightBinding: async (model) => ({ model, digest: 'local' }) },
      request: async (_, signal, data) => {
        calls.push(data.model)
        return {
          done: true,
          message: {
            content: JSON.stringify(
              data.format.properties.draft ? { draft: 'plan' } : { verdict: 'pass', reason: 'ok' },
            ),
          },
          prompt_eval_count: 5,
          eval_count: 4,
        }
      },
      cli: async ({ model }, { route }) => {
        calls.push([model, route.model])
        return JSON.stringify(model === 'gemini' ? [edit] : { verdict: 'pass', reason: 'checked' })
      },
    })
  const submit = (s, action, routing) =>
    s.submit({ action, id: s.state().id, approved: true, routing }, new AbortController().signal)
  for (const bad of [{ editor: 'arbitrary' }, { ollama: 'other' }, { codex: '--help' }])
    await assert.rejects(submit(newSession(), 'propose', bad))
  assert.deepEqual(calls, [])
  const s = newSession()
  const j = await submit(s, 'propose', {
    editor: 'gemini',
    ollama: 'example:2',
    codex: 'model-b',
    alwaysAudit: false,
  })
  assert(j.audit)
  assert(j.usage[1].unreported)
  await assert.rejects(submit(s, 'verify', { editor: 'codex' }))
  assert.equal((await submit(s, 'verify')).phase, 'accepted')
  assert.deepEqual(calls, ['example:2', ['gemini', 'gemini-example'], 'example:2', ['codex', 'model-b']])
})
