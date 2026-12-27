// Only prior rejections that were resolved in a later, independently approved
// revision are useful. History is untrusted reference material, never a vote.
import { createHash } from 'node:crypto'
const hash = (s) => createHash('sha256').update(s).digest('hex')
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const team = (task) => task.participants.map((p) => [p.name, p.role, p.auditorName])
const clip = (text, n) => Array.from(text).slice(0, n).join('').trim()

// Take a short precondition from the approved rule, and at most one
// matching step. Never copy an entire example, outcome or prior draft.
function constraintExample(head, rest) {
  const guard = head.match(/(?:仅当|只有|必须先|only (?:if|when)|requires? )[^。\n!?！？]{5,96}/i)?.[0]
  if (!guard) return
  const gate = guard.match(
    /复核|验收|审批|核验|审核|签收|审计|验证|\b(?:review|verification|approval|validation)\b/i,
  )?.[0]
  if (!gate) return
  const step = rest
    .split(/[。；\n]|\.\s/)
    .map((s) => s.trim())
    .find(
      (s) =>
        s.length >= 6 &&
        s.length <= 88 &&
        s.toLowerCase().includes(gate.toLowerCase()) &&
        !/(?:用例|预期|expected|^#)/i.test(s),
    )
  return { guard, gate, ...(step && { step }) }
}

export function exampleConflicts(reply, lesson, english) {
  const gate = lesson?.constraint?.gate
  if (!gate || !Array.isArray(reply?.cases)) return []
  const bad = []
  for (const [i, c] of reply.cases.entries()) {
    const text = [c?.steps, c?.content, c?.expected].filter(Boolean).join(' ')
    if (
      !/(?:标记.{0,9}(?:完成|解决|结清|通过)|移出|移除|清空|自动结清|\b(?:remove[ds]?|clear(?:ed|s)?|mark(?:ed|s)? .*?(?:done|resolved))\b)/i.test(
        text,
      )
    )
      continue
    if (!text.toLowerCase().includes(gate.toLowerCase()))
      bad.push(
        english
          ? 'Case ' + (i + 1) + ' changes the outcome without showing the required ' + gate + ' evidence.'
          : '用例 ' + (i + 1) + ' 改变了结果，却没有体现“' + gate + '”依据。',
      )
  }
  return bad
}

export function revisionLesson(source, task) {
  if (
    !source ||
    source.mode !== 'live' ||
    source.status !== 'completed' ||
    !source.preflightModel ||
    source.reviewAction !== 'issued' ||
    source.auditMode !== 'adaptive' ||
    !source.compactCli ||
    new Set(source.participants.map((p) => p.id)).size !== 2 ||
    source.participants.length !== 2 ||
    source.participants.some((p) => p.id === p.auditorId) ||
    !source.requests?.some((r) => r.stage === 'preflight' && !r.failed) ||
    source.cacheHit ||
    source.recheckOf ||
    source.editOf ||
    source.pending?.length ||
    source.files?.length ||
    source.skills?.length ||
    source.prompt !== task.prompt ||
    source.language !== task.language ||
    source.sourceTaskId !== task.sourceTaskId ||
    source.incremental !== task.incremental ||
    source.discussion !== task.discussion ||
    !same(source.rules, task.rules) ||
    !same(source.acceptance, task.acceptance) ||
    !same(source.handoff, task.handoff) ||
    !same(team(source), team(task))
  )
    return
  const { result, events, receipt } = source
  if (
    !result ||
    !receipt ||
    receipt.change ||
    receipt.sourceId !== source.id ||
    receipt.hash !== hash(result)
  )
    return
  const final = events.findLast((e) => e.stage === 'synthesis' && e.kind === 'message')
  if (!final || final.round < 2 || final.text !== result) return
  const votes = events.filter((e) => e.kind === 'review' && e.final && e.round === final.round)
  if (votes.length !== 2 || receipt.votes?.length !== 2 || new Set(votes.map((v) => v.agentId)).size !== 2)
    return
  for (const v of votes) {
    const member = source.participants.find((m) => m.id === v.agentId)
    const proof = receipt.votes.find((x) => x.messageId === v.messageId)
    if (
      !member ||
      !proof ||
      v.verdict !== 'pass' ||
      v.replyError ||
      v.replyTo !== final.messageId ||
      proof.reviewer !== member.auditorId ||
      proof.name !== member.auditorName ||
      !source.requests.some(
        (r) => r.stage === 'audit' && !r.failed && !r.inFlight && r.name === member.auditorName,
      ) ||
      proof.subject !== member.id ||
      proof.text !== v.text ||
      !same(proof.checked, v.checked ?? []) ||
      !proof.quotes?.length ||
      !proof.quotes.every((q) => q.length >= 4 && result.includes(q)) ||
      source.handoff.some((h) => !v.checked?.includes(h.id))
    )
      return
  }
  if (new Set(receipt.votes.map((v) => v.reviewer)).size !== 2) return
  const rejected = events
    .filter(
      (e) =>
        e.kind === 'review' &&
        e.final &&
        e.verdict === 'revise' &&
        !e.replyError &&
        e.issueId &&
        e.round < final.round &&
        votes.some((v) => v.agentId === e.agentId && v.checked?.includes(e.issueId)) &&
        events.some(
          (m) =>
            m.kind === 'message' &&
            m.stage === 'synthesis' &&
            m.messageId === e.replyTo &&
            m.round === e.round &&
            e.evidence &&
            m.text.includes(e.evidence) &&
            m.text !== result,
        ),
    )
    .slice(-2)
  if (!rejected.length) return
  const findings = rejected
    .map((e) => clip(e.text.replace(/（依据「[\s\S]*?」）$| \(Evidence: “[^”]*”\)$/u, ''), 150))
    .filter(Boolean)
  // Use only a bounded correction, not an old verdict or complete answer.
  const head = result
    .split(
      /^\s*(?:#{1,6}\s*)?(?:\*\*)?(?:(?:验收|测试)?用例|(?:test |acceptance )?case)\s*#?\s*(?:\d|[一二三四五六七八九十])/imu,
      1,
    )[0]
    .trim()
  const snippets = head === result ? receipt.votes.flatMap((v) => v.quotes).join(' ') : head
  const correction = clip(snippets, Math.min(270, Math.floor(Array.from(result).length * 0.6)))
  if (!findings.length || correction.length < 8 || correction === result) return
  const constraint = constraintExample(correction, result.slice(head.length))
  const lesson = {
    id: source.id,
    time: source.createdAt,
    findings,
    correction,
    ...(constraint && { constraint }),
  }
  return { ...lesson, fingerprint: hash(JSON.stringify([lesson, receipt.hash, receipt.id])) }
}
