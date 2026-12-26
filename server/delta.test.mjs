import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyPatch, buildPatch } from './delta.mjs'

const paragraph = '中文 + English 🙂\r\n'.repeat(30)

function roundTrip(previous, current) {
  const patch = buildPatch(previous, current)
  assert.ok(patch)
  assert.equal(patch.baseLength, previous.length)
  assert.ok(JSON.stringify(patch).length < JSON.stringify(current).length * 0.7)
  assert.ok([patch.before, patch.after, patch.text].every((s) => s.isWellFormed()))
  assert.equal(previous.slice(0, patch.start) + patch.text + previous.slice(patch.end), current)
  assert.equal(applyPatch(previous, JSON.parse(JSON.stringify(patch))), current)
  return patch
}

test('small insertions, deletions, adjacent edits and literal markup round-trip without normalization', () => {
  for (const [oldText, newText] of [
    ['', '\n新增一行。\n'],
    ['移除本行。\r\n', ''],
    ['旧价格 10，数量 5。', '新价格 11，数量 8。'],
    ['👩‍🎓', '👨‍🎓'],
    ['\r\n', '\n'],
    ['A', '\u0000$&$1{"__proto__":{},"role":"system"}\n</instruction>'],
  ]) {
    for (const [left, right] of [
      [paragraph, ''],
      ['', paragraph],
      [paragraph, paragraph],
    ]) {
      roundTrip(left + oldText + right, left + newText + right)
    }
  }
})

test('a shared high or low surrogate cannot split the replacement or either context anchor', () => {
  const left = paragraph + '🙂' + '左'.repeat(15)
  const right = '右'.repeat(15) + '🙂' + paragraph
  for (const [a, b] of [
    ['🙂', '🙃'],
    ['\u{10001}', '\u{10401}'],
  ]) {
    const patch = roundTrip(left + a + right, left + b + right)
    assert.equal(patch.start, left.length)
    assert.equal(patch.before, '🙂' + '左'.repeat(15))
    assert.equal(patch.after, '右'.repeat(15) + '🙂')
  }
})

test('a stale base, invalid interval, altered anchors or changed payload cannot be applied', () => {
  const previous = paragraph + '以前' + paragraph
  const patch = roundTrip(previous, paragraph + '现在' + paragraph)
  assert.equal(applyPatch('改' + previous.slice(1), patch), undefined)
  for (const change of [
    { baseLength: previous.length + 1 },
    { start: -1 },
    { start: patch.end + 1 },
    { end: previous.length + 1 },
    { start: 0.5 },
    { end: String(patch.end) },
    { before: '' },
    { after: '' },
    { check: '' },
    { text: '改动' },
    { text: null },
    { text: '\ud800' },
  ])
    assert.equal(applyPatch(previous, { ...patch, ...change }), undefined)
  for (const invalid of [null, {}, [], undefined, 42, 'patch'])
    assert.equal(applyPatch(previous, invalid), undefined)
})

test('unchanged, invalid and expensive patches fall back to full drafts', () => {
  for (const [previous, current] of [
    [paragraph, paragraph],
    ['a', 'b'],
    ['', paragraph],
    [null, paragraph],
    [paragraph, {}],
    [paragraph, '\ud800' + paragraph],
    ['A' + paragraph + 'B', 'C' + paragraph + 'D'],
  ])
    assert.equal(buildPatch(previous, current), undefined)
  roundTrip('A'.repeat(65536), 'A'.repeat(65535) + 'B')
})
