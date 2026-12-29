import { useState } from 'react'
import { locale, language, tr } from './i18n'
import { describeRules } from '../server/acceptance.mjs'
import {
  stageNames,
  type AuditMode,
  type Discussion,
  type RecordHead,
  type Task,
  type Usage,
  type RequestUsage,
  type Stage,
} from './model'
import { Tick } from './ui'
import './budget.css'

const format = (value: number) => value.toLocaleString(locale())
const compactLabel = () => tr('精简 CLI 上下文', 'Compact CLI context')

export function CompactCli({ enabled, change }: { enabled: boolean; change: (on: boolean) => void }) {
  return (
    <button
      className={'choice ' + (enabled ? 'on' : '')}
      aria-label={compactLabel()}
      aria-pressed={enabled}
      onClick={() => change(!enabled)}
    >
      <div>
        <b>{compactLabel()}</b>
        <p>
          {tr(
            '精简 Codex 和 Gemini CLI 的内置说明并复用上下文，审计保持独立。CLI 可能在本机保留原生会话，可关闭此选项。实际用量以 CLI 回报为准。',
            'Shorten built-in instructions and reuse context for Codex and Gemini CLI. Reviews stay isolated. The CLI may keep native sessions locally. You can turn this option off. Actual usage depends on CLI reports.',
          )}
        </p>
      </div>
      <Tick on={enabled} />
    </button>
  )
}

export function TieredRouting({
  enabled,
  change,
  routes,
}: {
  enabled: boolean
  change: (on: boolean) => void
  routes: string[]
}) {
  const label = tr('分级路由', 'Tiered routing')
  return (
    <button
      className={'choice ' + (enabled ? 'on' : '')}
      aria-label={label}
      aria-pressed={enabled}
      onClick={() => change(!enabled)}
    >
      <div>
        <b>{label}</b>
        <p>
          {enabled
            ? tr(
                '已配置的连接用轻量模型提案，汇总和审计始终用标准模型。',
                'Use light models for proposals where configured. Synthesis and reviews always use standard models.',
              )
            : tr(
                '已关闭，提案、汇总和审计均使用标准模型。',
                'Off. Proposals, synthesis and reviews use standard models.',
              )}
        </p>
        {enabled && (
          <p>
            {routes.length
              ? routes.join(' · ')
              : tr(
                  '本次提案未配置轻量模型，将使用标准模型。',
                  'No light model is configured for these proposals. Standard models will be used.',
                )}
          </p>
        )}
      </div>
      <Tick on={enabled} />
    </button>
  )
}
const modeLabel = (mode: AuditMode) =>
  mode === 'adaptive' ? tr('按需审计', 'Adaptive review') : tr('完整审计', 'Full review')
const estimateNote = () =>
  tr(
    '发起前按工作台可见文本估算，收到 CLI 用量后按回报扣账。单次或并发请求可能超出 token 预算，实际费用以服务商为准。',
    'The workspace checks visible text estimates before sending and uses CLI totals when reported. Single or concurrent calls can exceed the token budget. Provider charges may differ.',
  )

export function callLimit(
  mode: AuditMode,
  members: number,
  rounds: number,
  preflight = false,
  autoRepair = false,
) {
  if (preflight && mode === 'adaptive') return 3 * rounds + Number(autoRepair)
  return mode === 'adaptive' ? 2 * members + 1 + (rounds - 1) * (members + 1) : (4 * members + 1) * rounds
}

export function AuditOptions({
  mode,
  change,
  members,
  rounds,
  lead,
  discussion,
  preflight,
  autoRepair,
  sharedCache,
  reuseAudits,
}: {
  mode: AuditMode
  change: (mode: AuditMode) => void
  members: number
  rounds: number
  lead: string
  discussion: Discussion
  preflight: boolean
  autoRepair: boolean
  sharedCache: boolean
  reuseAudits: boolean
}) {
  return (
    <div className="budget-options">
      <div className="row" role="group" aria-label={tr('审计方式', 'Review mode')}>
        {(['adaptive', 'full'] as const).map((key) => (
          <button
            key={key}
            aria-label={modeLabel(key)}
            aria-pressed={mode === key}
            onClick={() => change(key)}
            className={'choice flex ' + (mode === key ? 'on' : '')}
          >
            <div>
              <b>{modeLabel(key)}</b>
              <p>
                {tr('最多 ', 'Up to ')}
                {callLimit(key, members, rounds, preflight, autoRepair)}
                {tr(' 次调用', ' calls')}
              </p>
            </div>
            <Tick on={mode === key} />
          </button>
        ))}
      </div>
      <p className="muted">
        {preflight
          ? tr(
              `本地拟稿，省去两份云端提案。两位终审员须独立引用同一稿件并通过。${autoRepair && rounds > 1 ? `未命中缓存时先由 ${lead} 审核，若退回可同时提交修订稿，跳过旧稿另一票。新稿需重新双审。` : `有异议时由 ${lead} 修订后再次终审。`}首轮通常 3 次（含本地 1 次）${autoRepair ? '，本地纠错最多另加 1 次' : ''}${sharedCache ? (reuseAudits ? '，凭证命中时 0 次' : '，缓存命中时 2 次') : ''}，后续每轮最多 3 次。`,
              `One local draft replaces both cloud proposals. Both reviewers must independently quote and approve the same draft. ${autoRepair && rounds > 1 ? `On a cache miss ${lead} reviews first. Rejection skips the other vote on the old draft and can include a revision. Both must review the new text.` : `If either objects, ${lead} revises it for another vote.`} The first round normally uses 3 calls including 1 local${autoRepair ? ', plus at most one local correction' : ''}${sharedCache ? (reuseAudits ? ', or 0 with a valid receipt' : ', or 2 on a cache hit') : ''}. Up to 3 calls per revision.`,
            )
          : mode === 'adaptive'
            ? tr(
                `各自提案，${lead} 汇总。首轮交叉核对提案和合并稿，后续增量审计重点复查改动和未决意见。每版新稿都需全体通过。首轮最多 ${2 * members + 1} 次，后续每轮最多 ${members + 1} 次，修订无变化即停止。`,
                `Each member proposes. ${lead} merges. Reviewers check proposals and the merged draft together. Incremental reviews focus on changes and open issues. Every new draft needs unanimous approval. Up to ${2 * members + 1} calls initially and ${members + 1} per revision. Unchanged revisions stop the task.`,
              )
            : tr(
                '每轮逐人讨论、交叉审计各份提案，再汇总并由全体终审。',
                'Each round includes individual replies, cross-review of proposals, synthesis and final review by everyone.',
              )}
      </p>
      {!preflight && discussion === 'focused' && (
        <p className="muted">
          {mode === 'adaptive'
            ? tr(
                '定向讨论仅由汇总者对比各提案，跳过逐人回复。需要逐字引用时请选择完整审计。',
                'In focused discussion only the lead compares proposals. Choose full review for individual replies with exact quotes.',
              )
            : tr(
                '定向讨论要求逐字引用指定同伴的提案。引用无效将要求修订。审计员和汇总者也会看到相关内容。',
                'Focused discussion requires an exact quote from the assigned peer. Invalid replies require revision. Reviewers and the lead also receive the relevant material.',
              )}
        </p>
      )}
    </div>
  )
}

function validLimit(text: string, max: number) {
  return text === '' || (/^\d+$/.test(text) && Number(text) >= 1 && Number(text) <= max)
}

export function useBudget(suggestedCalls: number) {
  const [tokens, setTokens] = useState('100000')
  // Follow team size and review mode only until the user sets or clears the limit.
  const [custom, setCalls] = useState<string>()
  const calls = custom ?? String(suggestedCalls)
  const invalidTokens = !validLimit(tokens, 10_000_000)
  const invalidCalls = !validLimit(calls, 100)
  return {
    tokens,
    setTokens,
    calls,
    setCalls,
    invalidTokens,
    invalidCalls,
    invalid: invalidTokens || invalidCalls,
    reset() {
      setTokens('100000')
      setCalls(undefined)
    },
    limits: {
      tokenBudget: tokens ? Number(tokens) : undefined,
      callBudget: calls ? Number(calls) : undefined,
    },
  }
}

export function BudgetInputs({
  budget,
  firstRound,
}: {
  budget: ReturnType<typeof useBudget>
  firstRound: number
}) {
  const placeholder = tr('不限', 'No limit')
  return (
    <div className="budget-options">
      <div className="budget-fields">
        <label>
          {tr('Token 预算', 'Token budget')}
          <input
            inputMode="numeric"
            placeholder={placeholder}
            value={budget.tokens}
            aria-invalid={budget.invalidTokens}
            onChange={(e) => budget.setTokens(e.target.value)}
          />
        </label>
        <label>
          {tr('调用次数上限', 'Call limit')}
          <input
            inputMode="numeric"
            placeholder={placeholder}
            value={budget.calls}
            aria-invalid={budget.invalidCalls}
            onChange={(e) => budget.setCalls(e.target.value)}
          />
        </label>
      </div>
      {budget.invalid && (
        <p role="alert" className="warn">
          {tr(
            '请输入整数，token 范围 1–10,000,000，调用次数 1–100，留空不限。',
            'Enter whole numbers from 1–10,000,000 tokens and 1–100 calls, or leave blank for no limit.',
          )}
        </p>
      )}
      {!budget.invalid && budget.limits.callBudget !== undefined && budget.limits.callBudget < firstRound && (
        <p className="warn" role="status">
          {tr(
            `首轮最多需要 ${firstRound} 次调用，当前上限可能中断终审。`,
            `The first round may need up to ${firstRound} calls. This limit could interrupt final review.`,
          )}
        </p>
      )}
      <p className="muted">
        {tr('留空不限。', 'Leave blank for no limit. ')}
        {estimateNote()}
      </p>
    </div>
  )
}

export function stopReason(stop: Usage['stop']) {
  if (stop === 'rules')
    return tr(
      '本地校验未通过，未调用本轮终审',
      'Local validation failed. No final review was sent for this draft.',
    )
  if (stop === 'tokens') return tr('token 预算不足，已停止', 'Stopped at token budget')
  if (stop === 'calls') return tr('调用次数不足，已停止', 'Stopped at call limit')
  if (stop === 'unchanged') return tr('修订无变化，已停止', 'Stopped on unchanged revision')
}

export function usageSummary({ usage, tokenBudget, callBudget }: RecordHead) {
  if (!usage) return ''
  const amount = (n: number, budget?: number) => format(n) + (budget ? ' / ' + format(budget) : '')
  const calls = amount(usage.calls, callBudget)
  const tokens = amount(usage.inputTokens + usage.outputTokens, tokenBudget)
  return calls + tr(' 次调用 · ', ' calls · ') + (usage.estimatedCalls ? '≈' : '') + tokens + ' tokens'
}

function tokens({
  inputTokens,
  cachedTokens,
  outputTokens,
}: Pick<Usage, 'inputTokens' | 'cachedTokens' | 'outputTokens'>) {
  const uncached = format(inputTokens - cachedTokens)
  return tr(
    `输入 ${format(inputTokens)}（含缓存 ${format(cachedTokens)}）· 输出 ${format(outputTokens)} · 非缓存输入 ${uncached}`,
    `Input ${format(inputTokens)} (cached ${format(cachedTokens)}) · Output ${format(outputTokens)} · Uncached input ${uncached}`,
  )
}

const isLocal = (row: RequestUsage) => row.tier === 'local' || row.stage === 'preflight'

function subtotals(rows: RequestUsage[], label: string) {
  const total = rows.reduce(
    (sum, row) => ({
      inputTokens: sum.inputTokens + row.inputTokens,
      cachedTokens: sum.cachedTokens + row.cachedTokens,
      outputTokens: sum.outputTokens + row.outputTokens,
    }),
    { inputTokens: 0, cachedTokens: 0, outputTokens: 0 },
  )
  const calls = format(rows.length) + tr(' 次调用', rows.length === 1 ? ' call' : ' calls')
  return [
    label,
    calls,
    rows.some((row) => row.estimated) && tr('含估算', 'Includes estimates'),
    tokens(total),
  ]
    .filter(Boolean)
    .join(' · ')
}

function requestLine(request: RequestUsage) {
  const stages = stageNames()
  const stage =
    request.stage === 'repair'
      ? tr('本地纠错', 'Local correction')
      : isLocal(request)
        ? tr('本地预审', 'Local preflight')
        : Object.hasOwn(stages, request.stage)
          ? stages[request.stage as Stage]
          : request.stage
  return [
    request.name,
    stage,
    request.tier === 'light'
      ? tr('轻量', 'Light')
      : request.tier === 'standard'
        ? tr('标准', 'Standard')
        : '',
    request.model,
    request.deltaReview && tr('仅复核改动', 'Change only'),
    request.incrementalAudit && tr('增量审计', 'Incremental review'),
    request.inFlight
      ? tr('调用中', 'In progress')
      : request.failed
        ? tr('失败', 'Failed')
        : request.reused
          ? tr('复用成功', 'Reused')
          : '',
    request.estimated && tr('估算', 'Estimated'),
    tokens(request),
  ]
    .filter(Boolean)
    .join(' · ')
}

function reuseSummary(requests?: RequestUsage[]) {
  if (!requests?.length) return ''
  const count = requests.filter((r) => r.reused && !r.failed).length
  const bytes = format(requests.reduce((n, r) => n + (r.failed ? 0 : (r.savedBytes ?? 0)), 0))
  return tr(
    `成功复用 ${count} 次 · 少传输 ${bytes} 字节`,
    `Context reused ${count} ${count === 1 ? 'time' : 'times'} · ${bytes} fewer bytes sent`,
  )
}

function breakdown({
  usage,
  auditMode,
  incremental,
  recheckOf,
  compactCli,
  requests = [],
  preflightModel,
  autoRules,
  acceptance,
  events,
  cacheHit,
  reviewAction,
  restoredReceipt,
  lesson,
  sharedCache,
}: Task) {
  if (!usage) return []
  const firstDraft = events?.find((e) => e.localDraft && e.round === 1 && !e.cacheHit)
  const initial = firstDraft
    ? events.filter((e) => e.kind === 'review' && e.final && e.replyTo === firstDraft.messageId)
    : []
  const firstPass =
    initial.length === 2 &&
    new Set(initial.map((e) => e.agentId)).size === 2 &&
    initial.every((e) => e.verdict === 'pass' && !e.replyError)
  const style = recheckOf ? tr('仅复核', 'Review only') : auditMode && modeLabel(auditMode)
  const handoff =
    incremental === undefined
      ? ''
      : incremental
        ? tr('增量交接', 'Incremental handoff')
        : tr('完整交接', 'Full handoff')
  return [
    [style, handoff, compactCli && compactLabel()].filter(Boolean).join(' · '),
    tokens(usage),
    ...(preflightModel
      ? [
          restoredReceipt
            ? tr('重启后复用凭证 · 无新请求', 'Restored receipt · No new requests')
            : reviewAction === 'reuse'
              ? tr('已复用审计凭证 · 本次未请求模型', 'Audit receipt reused · No model requested')
              : reviewAction === 'delta'
                ? tr('增量复核 · 原双审覆盖未改内容', 'Change review · Prior votes cover unchanged text')
                : reviewAction === 'full'
                  ? tr('修改稿完整双审', 'Full review of submitted draft')
                  : cacheHit
                    ? tr('共享缓存命中 · 跳过本地拟稿', 'Shared cache hit · Local drafting skipped')
                    : [
                        tr('本地预审', 'Local preflight'),
                        preflightModel,
                        sharedCache
                          ? tr('共享缓存已启用', 'Shared cache on')
                          : tr('共享缓存已关闭', 'Shared cache off'),
                      ].join(' · '),
          subtotals(requests.filter(isLocal), tr('本地 Ollama', 'Local Ollama')),
          subtotals(
            requests.filter((row) => !isLocal(row)),
            'CLI',
          ),
        ]
      : []),
    ...(autoRules && acceptance
      ? describeRules(acceptance, language() === 'en').map((s: string) => tr('验收 · ', 'Acceptance · ') + s)
      : []),
    ...(events ?? []).flatMap(
      (e) => e.ruleErrors?.map((line) => tr('纠错原因 · ', 'Correction · ') + line) ?? [],
    ),
    lesson &&
      (lesson.transfer
        ? tr('跨任务检查点 · ', 'Cross-task checks · ')
        : tr('历史修订经验 · ', 'Revision lesson · ')) + lesson.id,
    firstPass
      ? tr('本地初稿首轮双审通过', 'Local draft passed both first reviews')
      : initial.some((e) => e.verdict === 'revise')
        ? tr('本地初稿首轮被退回', 'Local draft returned on the first review')
        : '',
    reuseSummary(requests),
    usage.estimatedCalls
      ? tr(
          `${usage.estimatedCalls} 次调用使用估算值`,
          `${usage.estimatedCalls} ${usage.estimatedCalls === 1 ? 'call' : 'calls'} estimated`,
        )
      : usage.calls
        ? tr('用量来自服务商回报', 'Provider-reported usage')
        : '',
  ].filter(Boolean)
}

export function usageReport(task: Task) {
  if (!task.usage) return []
  return [
    '## ' + tr('调用与预算', 'Usage and limits'),
    usageSummary(task),
    stopReason(task.usage.stop),
    ...breakdown(task),
    estimateNote(),
    ...(task.requests?.length
      ? [
          '### ' + tr('逐次用量', 'Usage by call'),
          task.requests.map((request) => '- ' + requestLine(request)).join('\n'),
        ]
      : []),
  ].filter(Boolean)
}

export function TaskUsage({ task }: { task: Task }) {
  if (!task.usage) return null
  return (
    <details className="task-usage">
      <summary>
        {usageSummary(task)}
        {task.usage.stop && <span className="warn">{stopReason(task.usage.stop)}</span>}
      </summary>
      {breakdown(task).map((line) => (
        <p key={line}>{line}</p>
      ))}
      {task.lesson && (
        <details className="request-usage">
          <summary>{tr('本次采用的修订经验', 'Revision material used')}</summary>
          {task.lesson.findings.map((line, i) => (
            <p key={i}>{line}</p>
          ))}
          <p>{task.lesson.correction}</p>
          {task.lesson.constraint?.step && <p>{task.lesson.constraint.step}</p>}
        </details>
      )}
      {!!task.requests?.length && (
        <details className="request-usage">
          <summary>
            {tr('逐次用量', 'Usage by call')} · {task.requests.length}
          </summary>
          <ol>
            {task.requests.map((request, i) => (
              <li key={i} className={request.failed ? 'warn' : ''}>
                {requestLine(request)}
              </li>
            ))}
          </ol>
        </details>
      )}
      <p>{estimateNote()}</p>
    </details>
  )
}
