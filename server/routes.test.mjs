import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lightModels, modelsFor, routeFor } from './routes.mjs'

function install(t, values = {}) {
  const original = process.env
  process.env = { ...values }
  t.after(() => {
    process.env = original
  })
}

test('no routing settings keep provider defaults and unsupported CLIs have no routes', (t) => {
  install(t, { AIHOOK_CLAUDE_MODEL: 'ignored' })
  assert.deepEqual(lightModels(), {})
  for (const provider of ['codex', 'gemini']) {
    const models = modelsFor(provider)
    assert.deepEqual(models, { standard: undefined, light: undefined })
    assert.deepEqual(routeFor(models, 'brainstorm', true), { tier: 'standard', model: undefined })
  }
  for (const provider of ['claude', 'openai', 'unsupported']) {
    assert.equal(modelsFor(provider), undefined)
    assert.equal(routeFor(modelsFor(provider), 'brainstorm', true), undefined)
  }
})

test('only opted-in brainstorming can use a light model, including configurations without a standard override', (t) => {
  install(t, {
    AIHOOK_CODEX_MODEL: 'full-1.2',
    AIHOOK_CODEX_LIGHT_MODEL: 'quick_v1',
    AIHOOK_GEMINI_LIGHT_MODEL: 'gemini-3.1-flash-lite',
  })
  assert.deepEqual(lightModels(), { codex: 'quick_v1', gemini: 'gemini-3.1-flash-lite' })
  for (const provider of ['codex', 'gemini']) {
    const models = modelsFor(provider)
    assert.deepEqual(routeFor(models, 'brainstorm', true), { tier: 'light', model: lightModels()[provider] })
    const standard = { tier: 'standard', model: provider === 'codex' ? 'full-1.2' : undefined }
    assert.deepEqual(routeFor(models, 'brainstorm', false), standard)
    for (const stage of ['audit', 'synthesis', 'debate', 'revise', 'unknown', undefined])
      assert.deepEqual(routeFor(models, stage, true), standard)
  }
})

test('invalid host model IDs fail locally without exposing the value or disabling other CLI choices', (t) => {
  install(t, { AIHOOK_GEMINI_LIGHT_MODEL: 'gemini-slim' })
  for (const provider of ['codex', 'gemini']) {
    const peer = provider === 'codex' ? 'gemini' : 'codex'
    const prefix = 'AIHOOK_' + provider.toUpperCase()
    const valid = peer === 'gemini' ? 'gemini-slim' : 'tiny'
    process.env['AIHOOK_' + peer.toUpperCase() + '_LIGHT_MODEL'] = valid
    for (const suffix of ['_MODEL', '_LIGHT_MODEL']) {
      const key = prefix + suffix
      for (const value of [
        '--unsafe',
        '../file',
        'gemini-model --flag',
        'gemini-x\n--add',
        'gemini-blue;cmd',
        'gemini-' + 'x'.repeat(100),
        ...(provider === 'gemini' ? ['other', 'gemini-', 'gemini-UPPER'] : []),
      ]) {
        process.env[key] = value
        assert.throws(() => modelsFor(provider), {
          message: (provider === 'gemini' ? 'Gemini' : 'Codex') + ' CLI 模型名称无效',
        })
        assert.deepEqual(lightModels(), { [peer]: valid })
      }
      delete process.env[key]
    }
  }
})
