import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  inferRules,
  describeRules,
  acceptanceErrors,
  shapeFor,
  assembleDraft,
  mergeRules,
} from './acceptance.mjs'
import { prepare, failures, readDraft, correctionRequest, repairKey } from './preflight.mjs'

const prompt =
  '制定物料的入库与复核规则。以仓库登记簿为准，资料发送给当班人员和下一班的主管。明确缺货、在途、到货的处理方式。给出恰好两条验收用例（各有步骤和预期）。请勿声称已经实施。'
const criteria = inferRules(prompt)
const complete = {
  principle: '以仓库登记簿为准，所有调整保留原记录。',
  operations: [
    { name: '入库', action: '核对到货编号。' },
    { name: '复核', action: '核对实物数量后签字。' },
  ],
  delivery: [
    { recipient: '当班人员', method: '交班时按编号提供变动表。' },
    { recipient: '下一班的主管', method: '值班开始时提供变动表。' },
  ],
  handling: ['缺货', '在途', '到货'].map((topic, i) => ({
    topic,
    action: ['登记缺货数。', '核对运单。', '复点到货。'][i],
  })),
  cases: [
    { steps: '登记缺货的物料。', expected: '登记簿显示缺货。' },
    { steps: '按实物入库。', expected: '实物与登记数量一致。' },
  ],
  checked: [],
}
test('extracts numbers, required fields, authority, processes and recipients from the current instruction', () => {
  assert.deepEqual(criteria, {
    cases: 2,
    steps: true,
    basis: '仓库登记簿',
    topics: ['缺货', '在途', '到货'],
    operations: ['入库', '复核'],
    recipients: ['当班人员', '下一班的主管'],
    noClaims: true,
  })
  assert.ok(describeRules(criteria, false).some((r) => r.includes('每条有步骤和预期')))
  const shape = shapeFor(criteria)
  assert.equal(shape.cases.minItems, 2)
  assert.deepEqual(shape.cases.items.required, ['steps', 'expected'])
  assert.equal(shape.handling.maxItems, 3)
  assert.deepEqual(shape.delivery.items.properties.recipient.enum, criteria.recipients)
  const text = assembleDraft(complete, criteria, false)
  assert.deepEqual(failures(text, {}, false, criteria), [])
  assert.deepEqual(readDraft(JSON.stringify(complete), [], {}, false, criteria, true), { text, errors: [] })
  for (const faulty of [
    { cases: complete.cases.slice(0, 1) },
    { cases: [...complete.cases, complete.cases[0]] },
    { cases: [{ steps: '', expected: 'x' }, complete.cases[1]] },
    { operations: [] },
    { delivery: [] },
    { handling: [complete.handling[0], complete.handling[0], complete.handling[1]] },
  ]) {
    assert(readDraft(JSON.stringify({ ...complete, ...faulty }), [], {}, false, criteria, true).errors.length)
  }
  for (const bad of [
    text.replace('仓库登记簿', '汇报'),
    text.replace('当班人员', '值班人'),
    text + '\n已实施。',
    text.replace('### 用例 2', '### 用例 1'),
    text.replace('按实物入库。', ''),
    text + '\n### 用例 3\n另外一条',
  ]) {
    assert(acceptanceErrors(bad, criteria, false).length, bad)
  }
  assert.deepEqual(acceptanceErrors(text + '\n未实施，未执行测试。', criteria, false), [])
})
test('English criteria enforce case structure and ignore fenced examples and prose references', () => {
  const r = inferRules(
    'Provide exactly three test cases, each with steps and expected results. At most 900 characters. Never claim you tested this.',
  )
  assert.deepEqual(r, { cases: 3, steps: true, maxChars: 900, noClaims: true })
  const text = assembleDraft(
    {
      principle: 'Check case 3 for details.',
      cases: Array.from({ length: 3 }, (_, i) => ({
        steps: 'Step ' + (i + 1),
        expected: 'Result ' + (i + 1),
      })),
    },
    r,
    true,
  )
  assert.deepEqual(acceptanceErrors(text + '\n```md\nTest case 4\n```', r, true), [])
  assert(acceptanceErrors(text.replace('Result 2', ''), r, true).length)
  assert(acceptanceErrors(text + '\nTests passed.', r, true).length)
})
test('ignores weak, contradictory, quoted and example-only quantities', () => {
  for (const s of [
    'At least two cases',
    '恰好两条用例或改为三条',
    '例如：恰好三条用例。',
    '"Exactly three cases"',
    '请不要给出恰好两条用例。',
    '```md\n恰好两条用例\n```',
    'Exactly two cases. Exactly four cases.',
    'Do not require exactly two cases.',
    '最多三个用例',
    'Repeat exactly 100 cases.',
  ])
    assert.equal(inferRules(s).cases, undefined, s)
  assert.deepEqual(inferRules('Discuss JSON formats.'), {})
})
test('literal counts and exact terms merge conservatively with manual rules', () => {
  const r = inferRules('必须包含「😀」。不得出现“审核完毕”。“步骤”必须出现两次。最多 300 字。')
  assert.deepEqual(r, {
    maxChars: 300,
    required: ['😀'],
    forbidden: ['审核完毕'],
    count: { phrase: '步骤', exact: 2 },
  })
  assert.deepEqual(
    inferRules('Must include "A.*". Do not use "done". "Run" must appear exactly 2 times. Return JSON only.'),
    { required: ['A.*'], forbidden: ['done'], count: { phrase: 'Run', exact: 2 }, json: true },
  )
  assert.equal(mergeRules({ maxChars: 80 }, r).maxChars, 80)
  for (const manual of [
    { forbidden: ['😀'] },
    { required: ['审核完毕'] },
    { count: { phrase: '步骤', exact: 3 } },
  ])
    assert.throws(() => mergeRules(manual, r), /校验/)
  assert.throws(() => mergeRules({ json: true }, criteria), /校验/)
  assert.throws(() => mergeRules({ forbidden: ['登记簿'] }, criteria), /校验/)
})
test('a safe JSON fence fix preserves the exact number, invalid JSON is never invented', () => {
  const json = '{"id":90071992547409931}'
  const wrap = (draft) => JSON.stringify({ draft, checked: [] })
  assert.deepEqual(readDraft(wrap('```json\n' + json + '\n```'), [], { json: true }, true, {}, true), {
    text: json,
    normalized: true,
    errors: [],
  })
  for (const draft of ['```json\n{\n```', 'note\n```json\n' + json + '\n```'])
    assert(readDraft(wrap(draft), [], { json: true }, true, {}, true).errors.length)
  assert(readDraft(wrap('```json\n' + json + '\n```'), [], { json: true }, true, {}, false).errors.length)
})
test('multiple machine markers and duplicate case fields are detectable independently', () => {
  const r = inferRules('避免引入多种文本状态标记。恰好两个用例，各含步骤和预期。')
  assert.equal(r.singleTag, true)
  const text = assembleDraft({ principle: 'Use this record.', cases: complete.cases }, r, false)
  assert.deepEqual(acceptanceErrors(text, r, false), [])
  assert(acceptanceErrors('步骤：已重复\n' + text, r, false).length)
  assert(acceptanceErrors('[PENDING] [CLEARED]\n' + text, r, false).length)
})
test('cache keys track auto settings and the complete record even if the local summary drops stale examples', () => {
  const binding = { model: 'local', digest: 'weights' }
  const task = {
    acceptance: criteria,
    prompt,
    language: 'zh',
    rules: {},
    autoRepair: true,
    autoRules: true,
    incremental: true,
    checkpoint: { endpoints: [] },
    handoff: [{ id: 'H1', text: '遗漏重要情况，需要使用 `OLD`。（依据「旧稿」）' }],
  }
  const prior = { status: 'needs_review', prompt: '旧目标', result: '正文' }
  const conf = prepare(task, prior, binding)
  assert(!conf.call.prompt.includes('OLD'))
  for (const override of [
    { autoRepair: false },
    { autoRules: false, acceptance: {} },
    { handoff: [{ id: 'H1', text: task.handoff[0].text.replace('OLD', 'OTHER') }] },
  ])
    assert.notEqual(prepare({ ...task, ...override }, prior, binding).key, conf.key)
  const repair = correctionRequest(conf.call, { text: 'x'.repeat(65536), errors: ['too long'] }, true)
  assert.equal(repair.key, repairKey)
  assert.equal(JSON.parse(repair.prompt).previousDraft, undefined)
  assert.deepEqual(repair.checkIds, ['H1'])
  assert.deepEqual(repair.shape, conf.call.shape)
})

test('source variants keep the named owner and record together, without weakening literal rules', () => {
  const r = inferRules('以财务部保存的凭证为准。')
  for (const text of [
    '以财务部保存的凭证为准',
    '财务部以其保存的凭证为准',
    '财务部以保存的凭证为准',
    '使用财务部的凭证。',
  ]) {
    assert.deepEqual(acceptanceErrors(text, r, false), [])
  }
  for (const text of [
    '以采购部保存的凭证为准',
    '财务部保存的表格。另附凭证。',
    '财务部不以保存的凭证为准',
    '财务部以保存的资料为准',
  ])
    assert.ok(acceptanceErrors(text, r, false).length)
  assert.equal(failures('财务部以保存的凭证为准', { required: [r.basis] }, false, r).length, 1)
})
