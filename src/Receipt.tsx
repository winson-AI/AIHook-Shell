import { useEffect, useState } from 'react'
import { FileCheck2, ShieldCheck, RotateCcw } from 'lucide-react'
import { BudgetInputs, useBudget } from './Budget'
import { api, type Task } from './model'
import { tr, locale } from './i18n'
import { diagnostic } from './diagnostics'
import './receipt.css'

export type Vote = {
  name: string
  messageId: string
  checked: string[]
  time: number
  quotes: string[]
  text: string
}
export type Receipt = {
  id: string
  hash: string
  issuedAt: number
  expiresAt: number
  sourceId: string
  baseId?: string
  baseHash?: string
  votes: Vote[]
  change?: { line: number; before: string; after: string; vote: Vote }
}

const stamp = (n: number) => new Date(n).toLocaleString(locale())
export function receiptTitle(task: Task) {
  if (task.restoredReceipt) return tr('重启后复用凭证 · 0 次调用', 'Receipt reused after restart · 0 calls')
  if (task.reviewAction === 'reuse') return tr('已复用审计凭证 · 0 次调用', 'Audit receipt reused · 0 calls')
  if (task.reviewAction === 'delta') return tr('局部复核 · 1 份新意见', 'Incremental review · 1 new decision')
  return tr('双审凭证', 'Two-reviewer receipt')
}

export function receiptReport(task: Task) {
  const r = task.receipt
  if (!r) return []
  const list = (votes: Vote[]) =>
    votes.map((v) =>
      [
        '### ' + v.name + ' · ' + stamp(v.time) + ' · ' + v.messageId,
        v.checked.length && tr('已核对 ', 'Checked ') + v.checked.join(', '),
        v.text,
        ...v.quotes.map((q) => '> ' + q.replace(/\n/g, '\n> ')),
      ]
        .filter(Boolean)
        .join('\n\n'),
    )
  return [
    '## ' + receiptTitle(task),
    tr('凭证编号 ', 'Receipt ID ') + r.id,
    'SHA-256 · ' + r.hash,
    tr('来源任务 ', 'Source task ') + r.sourceId,
    tr('有效期至 ', 'Valid until ') + stamp(r.expiresAt),
    ...(r.change
      ? [
          tr('未改内容沿用原双审 · ', 'Unchanged text retains original approval · ') + r.baseId,
          'SHA-256 · ' + r.baseHash,
        ]
      : []),
    ...list(r.votes),
    ...(r.change
      ? [
          '### ' + tr('本地比对 · 第 ', 'Compared line ') + r.change.line + tr(' 行', ''),
          tr('原文 · ', 'Before · ') + r.change.before,
          tr('现文 · ', 'After · ') + r.change.after,
          ...list([r.change.vote]),
        ]
      : []),
  ]
}
function VoteDetails({ vote }: { vote: Vote }) {
  return (
    <section>
      <b>
        {vote.name} · {vote.messageId}
      </b>
      <small>
        {stamp(vote.time)} {vote.checked.join(' · ')}
      </small>
      <p>{vote.text}</p>
    </section>
  )
}
export function ReceiptPanel({ task, edit }: { task: Task; edit?: () => void }) {
  const r = task.receipt
  if (!r) return null
  return (
    <div className="receipt-box">
      <div className="row">
        <FileCheck2 size={17} />
        <b>{receiptTitle(task)}</b>
      </div>
      {task.reviewAction === 'reuse' && (
        <p>
          {tr(
            '任务、稿件与审计条件一致。本次没有生成新票。',
            'The task, draft and review conditions match. No new votes were cast.',
          )}
        </p>
      )}
      {r.change && (
        <p>
          {tr(
            `第 ${r.change.line} 行由 ${r.change.vote.name} 复核。未改内容沿用原稿的两份审计意见。`,
            `${r.change.vote.name} reviewed line ${r.change.line}. The original two approvals cover unchanged text.`,
          )}
        </p>
      )}
      {task.receiptDays !== undefined && (
        <small>
          {task.receiptDays
            ? tr(`本机保存 · 最长 ${task.receiptDays} 天`, `Local retention · up to ${task.receiptDays} days`)
            : tr('仅本次运行 · 15 分钟', 'Session only · 15 minutes')}
        </small>
      )}
      {task.canReviewDraft && (
        <small>
          {tr('凭证最晚到期时间 ', 'Receipt expires by ')}
          {stamp(r.expiresAt)}
        </small>
      )}
      <details>
        <summary>
          {tr('查看来源与证据', 'Source and evidence')} · {r.hash.slice(0, 10)}
        </summary>
        <small>
          {tr('凭证 ', 'Receipt ')}
          {r.id}
        </small>
        <small>SHA-256 · {r.hash}</small>
        <small>
          {tr('来源任务 ', 'Source task ')}
          {r.sourceId}
        </small>
        <small>
          {tr('签发时间 ', 'Issued ')}
          {stamp(r.issuedAt)}
        </small>
        <small>
          {tr('最晚可复用至 ', 'Reusable until ')}
          {stamp(r.expiresAt)}
        </small>
        {r.baseId && (
          <small>
            {tr('原双审任务 ', 'Original review ')}
            {r.baseId}
          </small>
        )}
        {r.votes.map((v) => (
          <VoteDetails key={v.messageId} vote={v} />
        ))}
        {r.change && (
          <>
            <Changes oldLine={r.change.before} newLine={r.change.after} />
            <VoteDetails vote={r.change.vote} />
          </>
        )}
      </details>
      {edit ? (
        <button className="soft wide-btn" onClick={edit}>
          <ShieldCheck />
          {tr('修改或重新复核', 'Edit or review again')}
        </button>
      ) : (
        !task.canReviewDraft && (
          <small>
            {tr(
              '仅保留历史记录。凭证已失效或连接已变化。',
              'History only. The receipt expired or a connection changed.',
            )}
          </small>
        )
      )}
    </div>
  )
}

type Plan = {
  mode: 'reuse' | 'delta' | 'full' | 'blocked'
  calls: number
  reason: string
  line?: number
  reviewer?: string
  oldLine?: string
  newLine?: string
  errors?: string[]
}
function Changes({ oldLine, newLine }: { oldLine: string; newLine: string }) {
  return (
    <div className="receipt-diff">
      <del>{oldLine}</del>
      <ins>{newLine}</ins>
    </div>
  )
}
function explain(plan: Plan) {
  const reasons: Record<string, string> = {
    forced: tr('已选择两位审计员重新核验。', 'You requested two fresh reviews.'),
    multiple: tr('修改跨越多行。', 'The edit spans multiple lines.'),
    size: tr('修改范围较大。', 'The edit is extensive.'),
    citation: tr('修改触及原审计证据。', 'The edit touches original review evidence.'),
    constraint: tr(
      '修改可能改变数值、约束或关键结论。',
      'The edit may affect values, constraints or decisions.',
    ),
    structure: tr('修改影响文档结构或需更多上下文。', 'The structure changed or more context is needed.'),
    expired: tr('原凭证已失效。', 'Original receipt expired.'),
  }
  return reasons[plan.reason] ?? ''
}
export function EditReview({
  task,
  pending,
  send,
}: {
  task: Task
  pending: boolean
  send: (body: object) => void
}) {
  const [text, update] = useState(task.result)
  const [force, setForce] = useState(false)
  const [preview, setPreview] = useState<{ text: string; force: boolean; plan?: Plan; error?: string }>()
  const current = preview?.text === text && preview.force === force ? preview : undefined
  const plan = current?.plan
  const budget = useBudget(plan?.calls || 2)
  useEffect(() => {
    if (!text.trim() || !task.canReviewDraft) return
    const stop = new AbortController()
    const timer = setTimeout(() => {
      void api<Plan>('review-plan', { id: task.id, text, force }, stop.signal)
        .then((plan) => {
          if (!stop.signal.aborted) setPreview({ text, force, plan })
        })
        .catch((e) => {
          if (!stop.signal.aborted) setPreview({ text, force, error: diagnostic(e.message) })
        })
    }, 180)
    return () => {
      clearTimeout(timer)
      stop.abort()
    }
  }, [task.id, task.canReviewDraft, text, force])
  const expired = !task.canReviewDraft
  const blocked =
    !text.trim() ||
    expired ||
    pending ||
    !plan ||
    plan.mode === 'blocked' ||
    (plan.calls > 0 && (budget.invalid || (budget.limits.callBudget ?? Infinity) < plan.calls))
  return (
    <div className="stack receipt-edit">
      <p className="muted">
        {tr(
          '保留原记录，修改后另存。预览只在本机比对，不调用模型。',
          'The original stays in History. Changes create a new task. Preview runs locally without model calls.',
        )}
      </p>
      <label>
        {tr('待复核正文', 'Draft to review')}
        <textarea value={text} onChange={(e) => update(e.target.value)} maxLength={65536} rows={9} />
      </label>
      <div className="row spread">
        <button
          className="link"
          disabled={pending || text === task.result}
          onClick={() => update(task.result)}
        >
          <RotateCcw size={15} />
          {tr('还原原稿', 'Restore original')}
        </button>
        <label className="row">
          <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} />
          {tr('强制完整双审', 'Force full review')}
        </label>
      </div>
      <div className="receipt-box" role="status" aria-live="polite">
        {expired
          ? tr('凭证已失效，原稿仍可在历史中查看。', 'Receipt unavailable. The original remains in History.')
          : !text.trim()
            ? tr('请填写正文。', 'Enter a draft.')
            : (current?.error ??
              (!plan ? (
                tr('正在本机比对…', 'Comparing locally…')
              ) : (
                <>
                  <b>
                    {plan.mode === 'reuse'
                      ? tr('稿件一致 · 0 次调用', 'Identical draft · 0 calls')
                      : plan.mode === 'delta'
                        ? tr('增量复核 · 1 次调用', 'Incremental review · 1 call')
                        : plan.mode === 'full'
                          ? tr('完整双审 · 2 次调用', 'Full review · 2 calls')
                          : tr('规则未通过 · 0 次调用', 'Blocked by rules · 0 calls')}
                  </b>
                  {plan.mode === 'reuse' && (
                    <p>
                      {tr(
                        '直接复用该版本的凭证，不会生成新票。',
                        'Reuse the receipt for this version without new votes.',
                      )}
                    </p>
                  )}
                  {plan.mode === 'delta' && (
                    <>
                      <p>
                        {tr(
                          `只向 ${plan.reviewer} 发送任务、改动行及邻近标题。未改内容沿用原双审。涉及事实或含义变化时请选择完整双审。`,
                          `Only ${plan.reviewer} receives the task, changed line and nearby heading. Prior approvals cover unchanged text. Choose full review if facts or meaning change.`,
                        )}
                      </p>
                      <Changes oldLine={plan.oldLine!} newLine={plan.newLine!} />
                    </>
                  )}
                  {plan.mode === 'full' && (
                    <p>
                      {explain(plan)}{' '}
                      {tr('两位审计员将收到完整稿件。', 'Both reviewers receive the whole draft.')}
                    </p>
                  )}
                  {plan.errors?.map((e, i) => (
                    <p className="warn" key={i}>
                      {e}
                    </p>
                  ))}
                </>
              )))}
      </div>
      {plan && plan.calls > 0 && <BudgetInputs budget={budget} firstRound={plan.calls} />}
      <button
        disabled={blocked}
        className="primary"
        onClick={() => {
          if (!blocked && plan)
            send({ id: task.id, text, force, expectedMode: plan.mode, ...(plan.calls > 0 && budget.limits) })
        }}
      >
        <ShieldCheck />
        {plan?.mode === 'reuse' ? tr('确认复用凭证', 'Confirm reuse') : tr('确认复核', 'Confirm review')}
      </button>
    </div>
  )
}
