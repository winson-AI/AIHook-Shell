import { test } from 'node:test'
import assert from 'node:assert/strict'
import { extractContracts, contractGaps, repairMenu, selectedFixes, repairEdits } from './contracts.mjs'

const table = [
  'for (const [syncState, syncIssue, label] of [',
  "  ['empty', undefined, /没有可用记录/],",
  "  ['failed', 'offline', /无法连接/],",
  "  ['failed', undefined, /8080/],",
  ']) {',
  '  await setup(page, { syncState, syncIssue })',
  '  await expect(page.locator("p")).toContainText(label)',
  '}',
]
const contracts = extractContracts('syncState', '', new Map([['tests/sync.spec.js', table]]))
const edits = [
  { file: 'server/x.mjs', text: "return {syncState, syncError:'offlineNow'}" },
  {
    file: 'src/x.tsx',
    text: "if(syncState === 'empty') return '暂无可用记录'\nif(syncState === 'failed') return syncError==='offlineNow' ? '无法连接' : '服务端口'",
  },
  { file: 'server/x.test.mjs', text: "assert.equal(x.syncError,'offlineNow')" },
]
test('table contracts retain source and pair fields across JS and TSX, even when a model passes', () => {
  assert.match(contracts.hints[0], /tests\/sync.spec.js:1/)
  const changes = (items) => new Map(items.map((e) => [e.file, e.text]))
  const gaps = contractGaps(contracts, changes(edits))
  assert(gaps.includes('server/x.mjs missing field syncIssue'))
  assert(gaps.includes('src/x.tsx missing field syncIssue'))
  assert(gaps.includes('missing text 8080'))
  const menu = repairMenu(contracts, edits)
  assert.deepEqual(
    menu.map((m) => m.choices),
    [['syncError'], ['offlineNow'], ['暂无可用记录'], ['服务端口']],
  )
  const fixes = selectedFixes(menu, {
    replace0: 'syncError',
    replace1: 'offlineNow',
    replace2: '暂无可用记录',
    replace3: '服务端口',
  })
  const repaired = repairEdits(edits, fixes)
  assert.deepEqual(contractGaps(contracts, changes(repaired)), [])
  assert.equal(repaired[2].text, "assert.equal(x.syncIssue,'offline')")
  assert.match(repaired[1].text, /服务端口 8080/)
  assert.match(edits[0].text, /syncError/)
  assert.throws(() => selectedFixes(menu, { replace0: 'syncState' }))
  assert.throws(() => repairEdits(edits, [{ before: 'unknown', after: 'x' }]))
  assert.throws(() => repairEdits(edits, [{ before: 'syncError', after: 'x\ny' }]))
})
test('ignore unrelated, sensitive, duplicated and excessively long assertions', () => {
  const lines = [
    'assert.equal(loadUser(id), value)',
    "assert.equal(loadUser(id), 'password')",
    'assert.equal(other(), false)',
    'assert.equal(loadUser(id), value)',
    'assert.equal(loadUser(id), ' + 'x'.repeat(300) + ')',
  ]
  const data = extractContracts('loadUser', '', new Map([['tests/x.test.js', lines]]))
  assert.deepEqual(data.hints, ['tests/x.test.js:1 ' + lines[0]])
  assert.deepEqual(extractContracts('unrelated', '', new Map([['tests/x.test.js', table]])).hints, [])
})
