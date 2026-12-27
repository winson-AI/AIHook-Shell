// Shared by the preview and server. Only the current user instruction is
// inspected. Never compile text from a model into a regular expression.
const digits = {
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
}
const num = (s) => digits[s?.toLowerCase()] ?? Number(s)
const unique = (values) => [...new Set(values)]
const quoted =
  /(?:必须包含|须包含|必须包括|必须出现|必须写明|禁止出现|禁止包含|不得包含|不得出现|不能出现|不能包含|不得使用|禁止使用|\bmust (?:include|contain|not include|not contain|not use)|\bdo not (?:include|use)|\bexclude)\s*[:：]?\s*(?:「([^」\n]{1,100})」|“([^”\n]{1,100})”|"([^"\n]{1,100})"|\x60([^\x60\n]{1,100})\x60)/giu
const caseQuantity =
  /(?:恰好|正好|严格限定为|有且仅有|只(?:给出|列出|提供|写)|仅(?:给出|列出|提供))\s*([1-9]|10|[一二两三四五六七八九十])\s*(?:条|个|组|项|份)?(?:可手工核对的|可手动核验的|可验证的|手工|手动|独立的|可执行的|完整的)?(?:验收|测试)?用例|\bexactly\s+(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:(?:manual|acceptance|test|independent|executable)\s+){0,4}cases?\b/giu
function unambiguous(matches, max) {
  const values = unique([...matches].map((m) => num(m[1] ?? m[2])))
  if (values.length === 1 && values[0] > 0 && values[0] <= max) return values[0]
}
export function inferRules(prompt) {
  const result = {}
  if (typeof prompt !== 'string' || prompt.length > 16000) return result
  const plain = prompt
    .replace(/\x60\x60\x60[\s\S]*?(?:\x60\x60\x60|$)/g, '\n')
    .split('\n')
    .filter((l) => !/^\s*(?:>|示例[：:]|例如[：:]|example:|for example:)/i.test(l))
    .join('\n')
  const quantities = []
  for (const match of plain.matchAll(
    /(?:「([^」\n]{1,100})」|“([^”\n]{1,100})”|"([^"\n]{1,100})")\s*(?:(?:必须)?(?:恰好|正好|严格)?出现(?:恰好|正好)?\s*(\d{1,3}|[一二两三四五六七八九十])\s*次|(?:must )?(?:appear|occur)s? exactly (\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten) times?\b)/giu,
  )) {
    const phrase = (match[1] || match[2] || match[3]).trim(),
      exact = num(match[4] ?? match[5])
    if (
      phrase &&
      exact >= 1 &&
      exact <= 100 &&
      !/(?:不要|无需|不得|不能|不必|请勿|避免|not |shouldn't )\s*$/i.test(
        plain.slice(Math.max(0, match.index - 12), match.index),
      )
    )
      quantities.push({ phrase, exact })
  }
  if (quantities.length === 1) result.count = quantities[0]
  const required = [],
    forbidden = []
  for (const m of plain.matchAll(quoted)) {
    const word = m.slice(1).find(Boolean)?.trim()
    if (
      !word ||
      /(?:不|并非|无需|不要|not |don't )\s*$/i.test(plain.slice(Math.max(0, m.index - 10), m.index))
    )
      continue
    const list = /^(?:禁止|不得|不能|must not|do not|exclude)/i.test(m[0]) ? forbidden : required
    if (!list.includes(word) && list.length < 8) list.push(word)
  }
  if (required.length) result.required = required
  if (forbidden.length) result.forbidden = forbidden
  // Exclude quoted examples, negated instructions and optional alternatives.
  const direct = plain
    .replace(/「[^」\n]*」|“[^”\n]*”|"[^"\n]*"|\x60[^\x60\n]*\x60/g, ' ')
    .split(/[。！？；;\n]|\.\s/)
    .filter(
      (s) =>
        !/(?:不必|无需|不要求|不要|不需要|并非|并不|例如|比如|如果|假如|或(?:者)?改为|\b(?:optional|unless|if|instead of|not exactly|for example|do not require)\b)/i.test(
          s,
        ),
    )
  const text = direct.join('\n')
  const max = unambiguous(
    text.matchAll(
      /(?:不超过|至多|最多|上限为?|限)\s*(\d{1,5})\s*(?:个字符|字符|字)(?!节)|(?:at most|no more than|maximum(?: of)?|limit(?: of)?)\s+(\d{1,5})\s+characters?\b/gi,
    ),
    65536,
  )
  if (max) result.maxChars = max
  if (
    /(?:只|仅)(?:能)?(?:返回|输出|提交)(?:一个|合法的?|有效的?|完整的?|纯|\s){0,12}JSON(?!\s*(?:示例|或))|\b(?:return|output|respond with) (?:only (?:valid )?json|(?:valid )?json only)\b/i.test(
      text,
    )
  )
    result.json = true
  if (
    /(?:避免|禁止|不得|不要)(?:使用|引入|增加|新增|定义)?多(?:种|个|套)(?:不同的?)?(?:文本)?(?:状态)?(?:标记|标签|状态码)|\b(?:avoid|do not (?:use|introduce)) multiple (?:text )?(?:status )?(?:markers|tags|flags)\b/i.test(
      plain,
    )
  )
    result.singleTag = true
  if (!result.json) {
    const exact = unambiguous(text.matchAll(caseQuantity), 10)
    if (exact) {
      result.cases = exact
      const clause = direct.find((line) => line.match(caseQuantity))
      if (
        /(?:各|每(?:个|条|项|例|一条|一个)?(?:用例)?|均|都)[^。；\n]{0,15}步骤[^。；\n]{0,10}预期|\b(?:each|with)\b.{0,35}\bsteps?\b.{0,25}\bexpected\b/i.test(
          clause,
        )
      )
        result.steps = true
    }
    const basis = unique(
      [
        ...text.matchAll(
          /(?:^|[，,、：:\s]|请|应|须)以([^，。；、\n,!？]{2,40}?)为准|\buse ([a-zA-Z0-9_ .-]{2,48}?) as (?:the )?(?:single |only )?source of truth\b/gi,
        ),
      ].map((m) => (m[1] || m[2]).trim()),
    )
    if (basis.length === 1 && basis[0]) result.basis = basis[0]
    // Explicit paired operations and delivery targets are drafting hints.
    // The CLI reviewers still assess their meaning, including paraphrases.
    const pair = text.match(
      /(?:的|制定|列出|说明|明确)((?:(?!的)\p{Script=Han}){2,6}?)(?:与|和)([\p{Script=Han}]{2,6}?)(?:规则|流程|条件)/u,
    )
    if (pair && pair[1] !== pair[2]) result.operations = pair.slice(1)
    const recipients = plain
      .replace(/「[^」\n]*」|“[^”\n]*”|"[^"\n]*"|\x60[^\x60\n]*\x60/g, ' ')
      .split(/[，。；,;\n]/)
      .filter((s) => !/(?:避免|不用|不必|不要|无需|禁止|不得|请勿|例如|比如)/u.test(s))
      .join('\n')
      .match(
        /(?:转交给?|(?:传递|分发|发送|推送|提交|提供)给)([\p{L}\p{N}]{2,15}?)(?:或|和|以及)([\p{L}\p{N}]{2,18})(?=[，。；,;\n]|$)/u,
      )
    if (recipients && recipients[1] !== recipients[2]) result.recipients = recipients.slice(1)
    const topics = text
      .match(
        /(?:明确|分别说明|列明|逐一说明)([\p{L}\p{N}、]{3,64})的(?:处理方式|处理办法|处理规则|应对措施)/u,
      )?.[1]
      .split('、')
    if (topics && topics.length >= 2 && topics.length <= 6 && topics.every((t) => t && t.length <= 16))
      result.topics = unique(topics)
  }
  if (
    /(?:勿|禁止|不得|不要|不能|不可)(?:假称|声称|宣称|假设)[^，。；\n]{0,24}(?:已|执行|测试|验证)|\b(?:do not|never|must not) claim\b.{0,48}\b(?:tested|executed|implemented|verified|ran|tested it)\b/i.test(
      plain,
    )
  )
    result.noClaims = true
  return result
}

export function describeRules(r, english) {
  const lines = []
  const tr = (zh, en) => (english ? en : zh)
  if (r.cases)
    lines.push(
      tr(`恰好 ${r.cases} 条用例`, `Exactly ${r.cases} test cases`) +
        (r.steps ? tr('，每条有步骤和预期', ' with steps and expected results in each') : ''),
    )
  if (r.count)
    lines.push(
      tr(
        '「' + r.count.phrase + '」恰好出现 ' + r.count.exact + ' 次',
        'Exactly ' + r.count.exact + ' occurrences of “' + r.count.phrase + '”',
      ),
    )
  if (r.basis)
    lines.push(tr('正文写明依据「' + r.basis + '」', 'Name the source “' + r.basis + '” in the body'))
  if (r.operations)
    lines.push(tr('起草要点 · ' + r.operations.join('、'), 'Drafting focus · ' + r.operations.join(', ')))
  if (r.recipients)
    lines.push(tr('接收方 · ' + r.recipients.join('、'), 'Recipients · ' + r.recipients.join(', ')))
  if (r.topics) lines.push(tr('逐项说明 ' + r.topics.join('、'), 'Cover ' + r.topics.join(', ')))
  if (r.singleTag) lines.push(tr('不混用多种状态标记', 'Do not mix different status markers'))
  if (r.noClaims)
    lines.push(tr('检查已执行或已验证的肯定表述', 'Check for claims of completed work or tests'))
  if (r.maxChars) lines.push(tr('最多 ' + r.maxChars + ' 个字符', 'At most ' + r.maxChars + ' characters'))
  if (r.json) lines.push(tr('完整合法的 JSON', 'Valid JSON only'))
  for (const word of r.required ?? []) lines.push(tr('必含「' + word + '」', 'Must contain “' + word + '”'))
  for (const word of r.forbidden ?? []) lines.push(tr('禁用「' + word + '」', 'Must exclude “' + word + '”'))
  return lines
}

// An authority can move before 以 in a sentence (e.g. 部门以登记的清单为准).
// Keep both the owner and record in the same clause. Literal manual rules
// still use exact matching, with no reordering or deletion.
function namesSource(body, source) {
  const clean = (s) =>
    s
      .replace(/[*~`]/g, '')
      .replace(/[ \t]+/g, ' ')
      .trim()
      .toLowerCase()
  const words = clean(source)
  const content = clean(body)
  if (content.includes(words)) return true
  const match = words.match(
    /^([\p{Script=Han}]{2,16}?)(保存|登记|提供|记录|发布|归档|维护|签发|出具|导出|确认|提交)的([\p{Script=Han}]{2,16})$/u,
  )
  if (!match) return false
  const [, owner, verb, record] = match
  const forms = [
    verb + '的',
    '所' + verb + '的',
    '以' + verb + '的',
    '以其' + verb + '的',
    '以所' + verb + '的',
    '以其所' + verb + '的',
    '的',
  ]
  return forms.some((join) => content.includes(owner + join + record))
}

// Only numbered headings count. A reference in prose or a fenced code
// example cannot serve as an additional test case.
export function acceptanceErrors(text, r, english) {
  const errors = []
  const tr = (zh, en) => (english ? en : zh)
  const plain = text
    .replace(/^[ \t]*\x60\x60\x60[^\n]*\n[\s\S]*?^[ \t]*\x60\x60\x60[ \t]*$/gm, '')
    .replace(/[*_]/g, '')
  const headings = [
    ...plain.matchAll(
      /^[ \t]*(?:#{1,6}[ \t]*)?(?:[-+•][ \t]*|\d+[.)、][ \t]*)?(?:(?:手工|手动)?(?:验收|测试)?用例|(?:acceptance |test )?case)[ \t]*#?[ \t]*(\d{1,3}|[一二两三四五六七八九十])(?=[ \t:：.、（(—\-\r\n]|$)/gim,
    ),
  ]
  const body = plain.slice(0, headings[0]?.index)
  if (r.basis && !namesSource(body, r.basis))
    errors.push(tr('正文未写明依据「' + r.basis + '」。', 'Missing source in the body “' + r.basis + '”.'))
  // Named topics guide structured drafting. A free-form revision can paraphrase them.
  // Only the independent reviewers can judge semantic coverage.
  for (const target of r.recipients ?? []) {
    const name = target.includes('的') ? target.split('的').at(-1) : target
    if (name && !body.includes(name))
      errors.push(tr('正文缺少接收方「' + target + '」。', 'Missing recipient “' + target + '”.'))
  }
  if (r.singleTag) {
    const tags = unique(
      [
        ...text.matchAll(
          /\[[A-Za-z_][A-Za-z0-9_: |\-]{1,60}\]|#[A-Z][A-Z_0-9-]{2,}|\b[A-Z]{2,}(?:_[A-Z0-9]+)+\b/g,
        ),
      ].map((m) => m[0]),
    )
    if (tags.length > 1)
      errors.push(
        tr(
          '存在多种状态标记，请用一个统一的数据表示方式。',
          'Multiple status markers detected. Use one consistent representation.',
        ),
      )
  }
  if (r.cases) {
    if (
      r.steps &&
      /(?:^|[\s;；、-])(?:步骤|steps?|预期(?:结果|效果)?|expected(?: results?| outcomes?)?)[ \t]*[：:]/im.test(
        body,
      )
    )
      errors.push(
        tr(
          '正文中重复列出用例字段，步骤与预期仅列在编号用例中。',
          'Put Steps and Expected fields only in numbered cases.',
        ),
      )
    if (headings.length !== r.cases)
      errors.push(
        tr(
          `应有 ${r.cases} 条编号用例，检测到 ${headings.length} 条。`,
          `Expected ${r.cases} numbered cases, found ${headings.length}.`,
        ),
      )
    else {
      if (new Set(headings.map((h) => num(h[1]))).size !== headings.length)
        errors.push(tr('用例编号重复。', 'Duplicate case numbers.'))
      for (const [i, h] of headings.entries()) {
        const block = plain.slice(h.index + h[0].length, headings[i + 1]?.index)
        if (!/[\p{N}\p{L}]/u.test(block)) errors.push(tr(`用例 ${i + 1} 为空。`, `Case ${i + 1} is empty.`))
        if (!r.steps) continue
        const fields = [
          ...block.matchAll(
            /(?:^|[\s;；、-])((?:操作|执行)?步骤|steps?|预期(?:结果|效果)?|expected(?: results?| outcomes?)?)[ \t]*[：:]/gi,
          ),
        ]
        const filled = fields.filter((m, j) =>
          /[\p{L}\p{N}]/u.test(block.slice(m.index + m[0].length, fields[j + 1]?.index)),
        )
        if (!filled.some((m) => /步骤|step/i.test(m[1])) || !filled.some((m) => /预期|expected/i.test(m[1])))
          errors.push(
            tr(
              `用例 ${i + 1} 缺少非空的步骤或预期。`,
              `Case ${i + 1} needs nonempty Steps and Expected fields.`,
            ),
          )
      }
    }
  }
  if (
    r.noClaims &&
    plain
      .split(/[。！？\n;；,，]/)
      .some(
        (s) =>
          !/(?:未|不|禁止|避免|没有|不可|\b(?:not|never|no)\b)/i.test(s) &&
          /(?:已(?:经)?(?:成功)?(?:实施|实现|部署|验证|实测|执行(?:了|过)?测试|完成测试|通过测试)|测试(?:已)?通过|\b(?:I|we) (?:have |successfully )?(?:tested|implemented|verified|ran|executed)\b|\btests (?:have )?passed\b)/i.test(
            s,
          ),
      )
  )
    errors.push(
      tr(
        '含有已执行或已验证的表述，请按要求核实并改写。',
        'Remove unsupported claims of execution or verification.',
      ),
    )
  return errors
}

// The model supplies all facts and actions. The workbench owns numbering,
// section labels and the exact array sizes. Never cut an extra case silently.
export function shapeFor(criteria) {
  const shape = {}
  const line = { type: 'string' }
  const collection = (n, properties) => ({
    type: 'array',
    minItems: n,
    maxItems: n,
    items: {
      type: 'object',
      properties,
      required: Object.keys(properties),
      additionalProperties: false,
    },
  })
  if (criteria.operations)
    shape.operations = collection(criteria.operations.length, {
      name: { type: 'string', enum: criteria.operations },
      action: line,
    })
  if (criteria.recipients)
    shape.delivery = collection(criteria.recipients.length, {
      recipient: { type: 'string', enum: criteria.recipients },
      method: line,
    })
  if (criteria.topics)
    shape.handling = collection(criteria.topics.length, {
      topic: { type: 'string', enum: criteria.topics },
      action: line,
    })
  if (criteria.cases)
    shape.cases = collection(
      criteria.cases,
      criteria.steps ? { steps: line, expected: line } : { content: line },
    )
  // Disambiguate the source name from the prose that explains how to
  // use it. A received source still has to match the user-provided text.
  if (criteria.basis && !criteria.json && Object.keys(shape).length)
    shape.basis = { type: 'string', enum: [criteria.basis] }
  return shape
}

export function assembleDraft(reply, criteria, english) {
  const blocks = []
  const body = reply?.principle ?? reply?.draft
  if (criteria.basis && reply?.basis !== undefined) {
    if (reply.basis !== criteria.basis) return ''
    if (typeof body === 'string' && !body.includes(reply.basis))
      blocks.push((english ? '**Source** · ' : '**依据**　') + reply.basis)
  }
  if (typeof body === 'string' && body.trim()) blocks.push(body.trim())
  else return ''
  const value = (s) => typeof s === 'string' && /[\p{L}\p{N}]/u.test(s)
  reply = { ...reply }
  for (const [group, label, field] of [
    ['operations', 'name', 'action'],
    ['delivery', 'recipient', 'method'],
    ['handling', 'topic', 'action'],
  ]) {
    const keyed = reply[group]
    if (keyed && typeof keyed === 'object' && !Array.isArray(keyed))
      reply[group] = Object.entries(keyed).map(([name, content]) => ({ [label]: name, [field]: content }))
  }
  if (criteria.operations) {
    if (!Array.isArray(reply.operations) || reply.operations.length !== criteria.operations.length) return ''
    for (const op of criteria.operations) {
      const row = reply.operations.find((r) => r?.name === op)
      if (!value(row?.action)) return ''
      blocks.push('**' + op + '**　' + row.action.trim())
    }
  }
  if (criteria.recipients) {
    const rows = reply.delivery
    if (!Array.isArray(rows) || rows.length !== criteria.recipients.length) return ''
    const methods = []
    for (const recipient of criteria.recipients) {
      const row = rows.find((r) => r?.recipient === recipient)
      if (!value(row?.method)) return ''
      methods.push('- **' + recipient + '**　' + row.method.trim())
    }
    blocks.push(methods.join('\n'))
  }
  if (criteria.topics) {
    const rows = reply.handling
    if (!Array.isArray(rows) || rows.length !== criteria.topics.length) return ''
    const sections = []
    for (const topic of criteria.topics) {
      const row = rows.find((r) => r?.topic === topic)
      if (!value(row?.action)) return ''
      sections.push('- **' + topic + '**' + (english ? ' — ' : '　') + row.action.trim())
    }
    blocks.push(sections.join('\n'))
  }
  if (criteria.cases) {
    const rows = reply.cases
    if (!Array.isArray(rows) || rows.length !== criteria.cases) return ''
    for (const [i, row] of rows.entries()) {
      const heading = '### ' + (english ? 'Test case ' : '用例 ') + (i + 1)
      if (criteria.steps) {
        if (!value(row?.steps) || !value(row?.expected)) return ''
        blocks.push(
          [
            heading,
            '- ' + (english ? 'Steps: ' : '步骤：') + row.steps.trim(),
            '- ' + (english ? 'Expected: ' : '预期：') + row.expected.trim(),
          ].join('\n'),
        )
      } else {
        if (!value(row?.content)) return ''
        blocks.push(heading + '\n' + row.content.trim())
      }
    }
  }
  return blocks.join('\n\n')
}

function invalid() {
  throw new Error('校验规则无效')
}

// Plain substring checks only. No user expressions or commands are evaluated.
export function validateRules(input = {}) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((k) => !['required', 'forbidden', 'maxChars', 'json', 'count'].includes(k))
  )
    invalid()
  const rules = {}
  for (const kind of ['required', 'forbidden']) {
    const words = input[kind]
    if (words === undefined) continue
    if (
      !Array.isArray(words) ||
      words.length > 8 ||
      words.some(
        (w) => typeof w !== 'string' || !w.trim() || Array.from(w).length > 100 || /[\r\n\0]/.test(w),
      )
    )
      invalid()
    if (words.length) rules[kind] = [...new Set(words.map((w) => w.trim()))].sort()
  }
  const { maxChars, json, count } = input
  if (maxChars !== undefined) {
    if (!Number.isSafeInteger(maxChars) || maxChars < 1 || maxChars > 65536) invalid()
    rules.maxChars = maxChars
  }
  if (json !== undefined && typeof json !== 'boolean') invalid()
  if (json) rules.json = true
  if (count !== undefined) {
    if (
      !count ||
      typeof count !== 'object' ||
      Array.isArray(count) ||
      Object.keys(count).length !== 2 ||
      typeof count.phrase !== 'string' ||
      !count.phrase.trim() ||
      Array.from(count.phrase).length > 100 ||
      /[\r\n\0]/.test(count.phrase) ||
      !Number.isSafeInteger(count.exact) ||
      count.exact < 1 ||
      count.exact > 100
    )
      invalid()
    const phrase = count.phrase.trim()
    if (
      Array.from(phrase).length * count.exact > maxChars ||
      rules.forbidden?.some((word) => phrase.includes(word))
    )
      invalid()
    rules.count = { phrase, exact: count.exact }
  }
  if (
    rules.required?.some(
      (word) =>
        Array.from(word).length > maxChars || rules.forbidden?.some((banned) => word.includes(banned)),
    )
  )
    invalid()
  return rules
}

export function mergeRules(rules, criteria) {
  const merged = { ...rules }
  for (const name of ['required', 'forbidden']) {
    if (criteria[name]) merged[name] = [...new Set([...(rules[name] ?? []), ...criteria[name]])].sort()
  }
  if (criteria.maxChars) merged.maxChars = Math.min(merged.maxChars ?? 65536, criteria.maxChars)
  if (criteria.json) merged.json = true
  if (criteria.count) {
    if (
      rules.count &&
      (criteria.count.phrase !== rules.count.phrase || criteria.count.exact !== rules.count.exact)
    )
      invalid()
    merged.count = criteria.count
  }
  if (
    criteria.basis &&
    (merged.forbidden?.some((w) => criteria.basis.includes(w)) ||
      Array.from(criteria.basis).length > merged.maxChars)
  )
    invalid()
  if (merged.json && (criteria.cases || criteria.topics || criteria.operations || criteria.recipients))
    invalid()
  return validateRules(merged)
}
