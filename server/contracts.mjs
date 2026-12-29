// Read only explicitly selected test files. No evaluation, imports or test execution.
// Table-driven assertions are kept with their inputs and the adjacent UI actions.
const identifiers = (s) => s.match(/[A-Za-z_$][\w$]{2,}/g) ?? []
const allowed = (s) =>
  s.length <= 200 &&
  !/password|secret|api[_-]?key|bearer |authorization|access[_-]?token|private.key/i.test(s)
const assertion = /^(?:await\s+)?(?:assert(?:\.\w+)?|expect)\(/
export function extractContracts(goal, context, tests) {
  const focus = new Set(identifiers(goal))
  const names = new Set(identifiers(context))
  const hints = [],
    rules = [],
    candidates = []
  let budget = 1600
  function add(file, n, rows) {
    const text = file + ':' + n + ' ' + rows.join(' ')
    if (!rows.every(allowed) || text.length > budget) return false
    hints.push(text)
    budget -= text.length
    return true
  }
  for (const [file, lines] of tests) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim()
      if (!allowed(line)) continue
      const table = /^for\s*\(const\s+\[([\w$, ]+)\]\s+of\s+\[$/.exec(line)
      if (table) {
        const cols = identifiers(table[1])
        const block = lines.slice(i, i + 30).map((s) => s.trim())
        const end = block.findIndex((s) => /^\]\s*\)/.test(s))
        if (end < 2 || end > 10 || !cols.some((c) => focus.has(c) || names.has(c))) continue
        const body = block.slice(end + 1)
        const stop = body.findIndex((s) => s === '}')
        const actions = body
          .slice(0, stop < 0 ? body.length : stop)
          .filter((s) => assertion.test(s) || /^await (?:click|\w+\(.*\{)/.test(s))
        if (!actions.some((s) => assertion.test(s))) continue
        const rows = block.slice(1, end)
        if (!add(file, i + 1, [table[1], ...rows, ...actions])) continue
        const fields = cols.filter((c) =>
          actions.some((a) => a.includes('{') && a.includes(c) && !assertion.test(a)),
        )
        const matches = rows.flatMap((r) => [...r.matchAll(/\/([\p{L}\p{N} _-]{2,60})\//gu)].map((m) => m[1]))
        if (cols.some((c) => focus.has(c)))
          rules.push({
            file,
            fields,
            matches,
            states: Object.fromEntries(
              rows.flatMap((r) => {
                const key = r.match(/^\[\s*['"]([\w-]+)['"]/)
                const label = r.match(/\/([\p{L}\p{N} _-]{2,60})\//u)
                return key && label ? [[label[1], key[1]]] : []
              }),
            ),
            values: rows.flatMap((r) => [...r.matchAll(/['"]([A-Za-z][\w-]{1,48})['"]/g)].map((m) => m[1])),
          })
        continue
      }
      if (!assertion.test(line) || !line.endsWith(')') || context.includes(line)) continue
      const tokens = new Set(
        identifiers(line).filter(
          (t) =>
            ![
              'assert',
              'expect',
              'equal',
              'deepEqual',
              'await',
              'false',
              'true',
              'undefined',
              'length',
              'page',
              'test',
            ].includes(t),
        ),
      )
      let score = 0
      for (const token of tokens) score += focus.has(token) ? 6 : names.has(token) ? 1 : 0
      if (score >= 2) candidates.push({ score, file, n: i + 1, line })
    }
  }
  const seen = new Set()
  for (const c of candidates.sort((a, b) => b.score - a.score)) {
    if (seen.size === (rules.length ? 1 : 3)) break
    if (!seen.has(c.line) && add(c.file, c.n, [c.line])) seen.add(c.line)
  }
  return { hints, rules }
}

// Presence checks are pre-review signals, never a substitute for the test runner.
export function contractGaps(contracts, changes) {
  const production = [...changes].filter(([p]) => !/[.](test|spec)[.]/.test(p))
  if (!production.length) return []
  const gaps = []
  for (const { fields, matches } of contracts.rules) {
    const participants = production.filter(([, s]) => fields.some((f) => identifiers(s).includes(f)))
    for (const [file, s] of participants.length ? participants : production) {
      const names = new Set(identifiers(s))
      for (const f of fields) if (!names.has(f)) gaps.push(file + ' missing field ' + f)
    }
    const ui = production.filter(([file]) => /\.[jt]sx$/.test(file))
    for (const literal of matches)
      if (!(ui.length ? ui : production).some(([, s]) => s.includes(literal)))
        gaps.push('missing text ' + literal)
  }
  return [...new Set(gaps)]
}

// Exact substitutions within proposed hunks only. Never apply a repair to
// the existing project or allow a model to change file names or ranges.
export function repairEdits(edits, fixes) {
  if (!Array.isArray(fixes) || !fixes.length || fixes.length > 12) throw Error('Invalid local correction')
  const result = edits.map((e) => ({ ...e }))
  for (const { before, after } of fixes) {
    if (
      typeof before !== 'string' ||
      typeof after !== 'string' ||
      !before.trim() ||
      !after.trim() ||
      before === after ||
      before.length > 300 ||
      after.length > 400 ||
      /[\r\n]/.test(before + after)
    )
      throw Error('Invalid local correction')
    let changed = false
    for (const edit of result) {
      if (!edit.text.includes(before)) continue
      const replaceWord = /^[A-Za-z_$][\w$]*$/.test(before)
      if (/\.(test|spec)\./.test(edit.file) && (!replaceWord || !/^\w+$/.test(after))) continue
      const next = replaceWord
        ? edit.text.replace(/[\w$]+/g, (w) => (w === before ? after : w))
        : edit.text.replaceAll(before, () => after)
      if (next !== edit.text) changed = true
      edit.text = next
    }
    if (!changed) throw Error('Local correction target missing')
  }
  return result
}

// Derive a bounded menu from existing identifiers, enum strings and UI
// messages. The model may select a menu entry or abstain, never invent code.
export function repairMenu(contracts, edits) {
  const body = edits
    .filter((e) => !/[.](test|spec)[.]/.test(e.file))
    .map((e) => e.text)
    .join('\n')
  const words = new Set(identifiers(body))
  const literals = [...body.matchAll(/['"]([^'"\n]{2,140})['"]/g)].map((m) => m[1])
  const options = []
  function offer(target, choices) {
    if (options.length >= 8 || options.some((o) => o.target === target)) return
    const list = [...new Set(choices)].filter((s) => s !== target).slice(0, 10)
    if (list.length) options.push({ target, choices: list })
  }
  for (const { fields, matches, values, states } of contracts.rules) {
    for (const field of fields)
      if (!words.has(field))
        offer(
          field,
          [...words].filter(
            (w) =>
              !fields.includes(w) && w.length >= 4 && w.slice(0, 3) === field.slice(0, 3) && /[A-Z_]/.test(w),
          ),
        )
    for (const value of values)
      if (!literals.includes(value))
        offer(
          value,
          literals.filter((s) => /^[a-z]\w+$/i.test(s) && s.slice(0, 3) === value.slice(0, 3)),
        )
    for (const text of matches)
      if (!body.includes(text)) {
        const ui = edits
          .filter((e) => /\.[jt]sx$/.test(e.file))
          .map((e) => e.text)
          .join('\n')
        // Only offer text from the matching state, excluding siblings with
        // an already satisfied expectation. Ambiguous branches require review.
        const anchors = [...ui.matchAll(/\bif\s*\([^\n]+/g)].filter(
          (m) => fields[0] && m[0].includes(fields[0]),
        )
        const branches = anchors.map((m, i) => ui.slice(m.index, anchors[i + 1]?.index))
        const branch = branches.find(
          (b) => b.includes("'" + states[text] + "'") || b.includes('"' + states[text] + '"'),
        )
        const scope = branch?.split(/\n\s*}\s*\n/)[0] || ui
        const parts = literals
          .filter(
            (l) => (!scope || scope.includes(l)) && !matches.some((m) => l.includes(m)) && /[^\w-]/.test(l),
          )
          .flatMap((s) => s.split(/[。，！？；]/, /^\d+$/.test(text) ? 1 : undefined))
          .filter((s) => s.length >= 3 && s.length < 90 && /[\p{L}]/u.test(s))
        const han = /\p{Script=Han}/u
        const preferHan = han.test(text) || (/^\d+$/.test(text) && matches.some((m) => han.test(m)))
        const similar = parts.filter((s) => han.test(s) === preferHan)
        const overlap = (s) => [...new Set(text)].filter((c) => s.includes(c)).length
        const best = Math.max(0, ...similar.map(overlap))
        offer(
          text,
          similar.filter((s) => best < 3 || overlap(s) === best),
        )
      }
  }
  return options
}

export function selectedFixes(menu, selected) {
  const fixes = []
  for (const [i, { target, choices }] of menu.entries()) {
    const before = selected['replace' + i]
    if (before === 'SKIP') continue
    if (!choices.includes(before)) throw Error('Invalid local selection')
    const after = /^\d+$/.test(target) ? before + ' ' + target : target
    fixes.push({ before, after })
  }
  return fixes
}
