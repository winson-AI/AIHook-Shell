import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RateLimit, rateLimit, retryAt } from './rate.mjs'

const now = Date.UTC(2026, 11, 1)
const rpm =
  'You exceeded your current quota, please check your plan and billing details. For more information ... Generate content requests per minute limit exceeded on Free Tier. Please retry in 57.466s.'

test('Retry-After accepts positive HTTP delays and future HTTP dates only', (t) => {
  t.mock.method(Date, 'now', () => now)
  assert.equal(retryAt(' 15 '), now + 15000)
  assert.equal(retryAt(5), now + 5000)
  assert.equal(retryAt(new Date(now + 90000).toUTCString()), now + 90000)
  for (const bad of [
    null,
    undefined,
    '',
    0,
    '-1',
    '0.5',
    '15s',
    '1e9',
    '9'.repeat(100),
    '2027-01-01',
    new Date(now).toUTCString(),
    new Date(now - 1000).toUTCString(),
  ])
    assert.equal(retryAt(bad), undefined)
})

test('Gemini and Codex diagnostics expose only a safe message and optional retry time', (t) => {
  t.mock.method(Date, 'now', () => now)
  assert.equal(new RateLimit().message, '请求过于频繁，请稍后再试')
  for (const [name, diagnostic, delay] of [
    ['gemini', rpm, 57466],
    ['gemini', { error: { code: 429, message: rpm } }, 57466],
    [
      'gemini',
      '{"error":{"message":"Generate content requests per minute limit exceeded. private diagnostic"}}',
    ],
    [
      'gemini',
      {
        error: {
          details: [{ quotaId: 'RequestsPerMinutePerProjectPerModel' }, { retryDelay: '4.2s' }],
          code: 429,
        },
      },
      4200,
    ],
    ['gemini', 'RequestsPerMinutePerProjectPerModel: private diagnostic. Please retry in 12.5s.', 12500],
    ['codex', 'unexpected status 429 Too Many Requests: private diagnostic\nRetry-After: 30', 30000],
    ['codex', { type: 'turn.failed', error: { message: 'HTTP 429 private diagnostic' } }],
    ['codex', 'API Error: 429'],
    ['codex', { error: { code: 'rate_limit_exceeded', message: 'Please try again in 5 seconds.' } }, 5000],
    ['codex', '请求过于频繁，请在 10 秒后重试。private diagnostic', 10000],
  ]) {
    const error = rateLimit(diagnostic, name)
    assert.ok(error instanceof Error && error instanceof RateLimit)
    assert.equal(error.message, name + ' 请求过于频繁，请稍后再试')
    assert.equal(error.retryAt, delay ? now + delay : undefined)
    assert(!JSON.stringify(error).includes('private diagnostic'))
  }
})

test('billing, daily limits, unrelated failures and normal output do not become retryable', () => {
  for (const diagnostic of [
    rpm + ' RequestsPerDayPerProjectPerModel',
    rpm + ' No available tokens.',
    rpm + ' Remaining token balance: 0',
    rpm + ' 账号余额不足',
    { error: { code: 'insufficient_quota', message: rpm } },
    { error: { code: 'insufficient_quota', message: 'HTTP 429 Too Many Requests' } },
    'HTTP 429: You exceeded your current quota, please check your plan and billing details.',
    'HTTP 429: Out of tokens.',
    'HTTP 429: Quota exceeded.',
    'HTTP 429: 已无可用 token。',
    'HTTP 429: 请求过于频繁，账户余额不足，请充值。',
    'HTTP 429: Generate requests per day limit exceeded.',
    'HTTP 402 Payment Required',
    'HTTP 503 service unavailable. Retry-After: 5',
    'Token count: 429',
    'context_length_exceeded',
    'RESOURCE_EXHAUSTED',
    '请稍后再试',
    { response: 'Explain HTTP 429 Too Many Requests.' },
    '{"type":"item.completed","item":{"type":"agent_message","text":"HTTP 429"}}',
    null,
  ])
    assert.equal(rateLimit(diagnostic, 'gemini'), undefined)
})

test('Retry-After rejects mismatched weekdays, invalid dates and timestamp overflow', (t) => {
  t.mock.method(Date, 'now', () => now)
  assert.equal(retryAt('Wed, 02 Dec 2026 00:00:00 GMT'), now + 86400000)
  assert.equal(retryAt('Tue, 02 Dec 2026 00:00:00 GMT'), undefined)
  assert.equal(retryAt('Mon, 29 Feb 2027 00:00:00 GMT'), undefined)
  const maxSeconds = (8.64e15 - now) / 1000
  assert.equal(retryAt(String(maxSeconds)), 8.64e15)
  assert.equal(retryAt(String(maxSeconds + 1)), undefined)
})

test('HTTP 429 rounds fractional delays up to milliseconds and retains nonpositive limits', (t) => {
  t.mock.method(Date, 'now', () => now)
  for (const [delay, expected] of [
    ['1.2345', now + 1235],
    ['0', undefined],
    ['-1', undefined],
  ]) {
    const error = rateLimit(`HTTP 429 Too Many Requests; retry in ${delay}s`)
    assert.ok(error instanceof RateLimit)
    assert.equal(error.retryAt, expected)
  }
})

test('ANSI and nested JSON rate diagnostics never expose private markers', (t) => {
  t.mock.method(Date, 'now', () => now)
  const diagnostic = 'Too Many Requests; retry in 2s; PRIVATE_MARKER'
  for (const input of [
    `\x1b[31m${diagnostic}\x1b[0m`,
    JSON.stringify({ error: { type: 'rate_limit_error', message: diagnostic } }),
  ]) {
    const error = rateLimit(input, 'provider')
    assert.ok(error instanceof RateLimit)
    assert.equal(error.retryAt, now + 2000)
    assert.equal(error.message, 'provider 请求过于频繁，请稍后再试')
    assert.doesNotMatch(JSON.stringify(error), /PRIVATE_MARKER/)
  }
})

test('daily quota takes precedence over temporary rate limits', (t) => {
  t.mock.method(Date, 'now', () => now)
  const message = 'HTTP 429 Too Many Requests; daily quota exceeded; retry in 2s'
  assert.equal(rateLimit(message), undefined)
  assert.equal(rateLimit({ error: { type: 'rate_limit_error', message } }), undefined)
})

test('Retry-After validates leap days, weekdays and the exact future boundary', (t) => {
  t.mock.method(Date, 'now', () => now)
  assert.equal(retryAt('Tue, 01 Dec 2026 00:00:00 GMT'), undefined)
  assert.equal(retryAt('Tue, 01 Dec 2026 00:00:01 GMT'), now + 1000)
  assert.equal(retryAt('Tue, 29 Feb 2028 00:00:00 GMT'), Date.UTC(2028, 1, 29))
  assert.equal(retryAt('Wed, 29 Feb 2028 00:00:00 GMT'), undefined)
  // Date.parse normalizes this invalid leap day to Monday, 1 March 2027.
  assert.equal(retryAt('Mon, 29 Feb 2027 00:00:00 GMT'), undefined)
})
