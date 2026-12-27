import { ReceiptPanel, receiptReport } from './Receipt'
import { diagnostic } from './diagnostics'
import { tr } from './i18n'
import { TaskUsage, usageReport } from './Budget'
import { useState, useRef, useEffect } from 'react'
import {
  Activity,
  ArrowDown,
  ArrowRight,
  Check,
  ChevronRight,
  CornerDownRight,
  Copy,
  Download,
  FileText,
  MessageCircle,
  MessagesSquare,
  PanelRightClose,
  Play,
  RotateCcw,
  ShieldCheck,
  ShieldAlert,
  Smartphone,
} from 'lucide-react'
import { lazy, Suspense } from 'react'
import { clock, download, stageNames, statuses, type Agent, type Blocker, type Task, type Log } from './model'
import { Logo, tone, Wait } from './ui'
import './threads.css'

const RichText = lazy(() => import('./RichText'))
export function Rich({ text }: { text: string }) {
  return (
    <Suspense fallback={<Wait />}>
      <RichText text={text} />
    </Suspense>
  )
}
function speaker(event: Log, member?: Agent) {
  if (event.localDraft) return 'Ollama · ' + event.localDraft
  if (event.cacheAuthor) return event.cacheAuthor
  if (event.amended) return tr('提交的修订稿', 'Submitted revision')
  if (event.kind !== 'review') return member?.name
  return event.replyError ? tr('本地校验', 'Local check') : member?.auditorName
}

const verdict = (event: Log) =>
  event.verdict === 'pass'
    ? tr('通过', 'Pass')
    : tr('需修订', 'Revise') + (event.issueId ? ' · ' + event.issueId : '')

function stageLabel(event: Log) {
  if (event.deltaOnly) return tr('改动复核', 'Change review')
  if (event.reviewCorrection) return tr('首审修订稿', 'First reviewer’s revision')
  if (event.cacheHit)
    return event.cacheAuthor ? tr('缓存修订稿', 'Cached revision') : tr('缓存初稿', 'Cached draft')
  if (event.localDraft) return tr('本地预审', 'Local preflight')
  if (event.kind === 'feedback') return tr('外部反馈', 'Device feedback')
  if (event.stage === 'debate' && (event.reply || event.replyError))
    return tr('定向讨论', 'Focused discussion')
  if (event.kind === 'review' && event.replyError) return tr('本地校验', 'Local check')
  if (event.final) return tr('终审', 'Final review')
  return stageNames()[event.stage]
}

function replyLabel(event: Log) {
  if (event.cacheHit) return tr('共享缓存命中', 'Shared cache hit')
  if (event.localDraft) return ''
  if (event.reused) return tr('提案一致，直接采用', 'Identical proposals reused')
  if (event.replyError) return tr('回复未通过校验', 'Invalid reply')
  if (event.reply?.adopted) return tr('原文采纳', 'Adopted in full')
  if (event.stage === 'revise' && event.replyTo) return tr('回应审计', 'Addressing review')
  if (event.reply) {
    return {
      accept: tr('采纳', 'Accept'),
      adapt: tr('调整后采纳', 'Adapt'),
      challenge: tr('提出异议', 'Challenge'),
    }[event.reply.decision]
  }
  return ''
}

function describeEvent(task: Task, event: Log) {
  const member = task.participants.find((m) => m.id === event.agentId)
  const author = speaker(event, member)
  return [
    tr('第 ', 'Round ') + event.round + tr(' 轮', ''),
    event.kind === 'review' && event.replyError ? '' : stageLabel(event),
    event.kind === 'review'
      ? author + ' → ' + (task.preflightModel ? tr('候选稿', 'Draft') : member?.name)
      : author,
    event.kind === 'review' ? verdict(event) : replyLabel(event),
  ]
    .filter(Boolean)
    .join(' · ')
}

function checkedLabel(event: Log) {
  if (event.kind !== 'review' || event.verdict !== 'pass' || event.replyError || !event.checked?.length)
    return ''
  return tr('已核对', 'Checked') + ' · ' + event.checked.join(tr('、', ', '))
}

function issueCount(items: Blocker[], carried: boolean) {
  const title = carried ? tr('上次带入', 'Carried over') : tr('未决意见', 'Open issues')
  return title + ' · ' + items.length + tr(' 项', '')
}

function issueSource(item: Blocker) {
  return [
    item.id,
    item.name,
    tr('第 ', 'Round ') + item.round + tr(' 轮', ''),
    item.final ? tr('终审', 'Final review') : tr('提案审计', 'Proposal review'),
  ].join(' · ')
}

export function ReviewIssues({ items, carried = false }: { items: Blocker[]; carried?: boolean }) {
  const title = issueCount(items, carried)
  if (!items.length) return <p className="review-issues">{title}</p>
  return (
    <details className={'review-issues' + (carried ? '' : ' unresolved')}>
      <summary>
        <ChevronRight />
        {title}
      </summary>
      {items.map((item) => (
        <section key={item.id}>
          <b>{issueSource(item)}</b>
          <p>{item.text}</p>
        </section>
      ))}
    </details>
  )
}

function carriedIssues(task: Task) {
  return task.parentTitle || task.handoff?.length ? task.handoff : undefined
}

function previousLabel(event: Log) {
  if (event.cacheHit) return tr('缓存稿', 'Cached draft')
  return tr(event.localDraft ? '本地初稿' : '本人上一稿', 'Previous draft')
}

function auditReport(task: Task) {
  // Number the actual messages once so all reviewers can refer to the same draft.
  const linked = task.events.some((e) => e.replyTo)
  const entries = task.events.filter(
    (e) => e.kind === 'review' || ((linked || e.localDraft || e.cacheHit) && e.kind === 'message'),
  )
  const rows = entries.map((e, index) => {
    const source = e.replyTo ? entries.findIndex((item) => item.messageId === e.replyTo) : -1
    const previous = e.previousId ? entries.findIndex((item) => item.messageId === e.previousId) : -1
    return [
      '## #' + (index + 1) + ' · ' + describeEvent(task, e) + ' · ' + clock(e.time),
      previous >= 0 && previousLabel(entries[previous]) + ' #' + (previous + 1),
      source >= 0 && tr('原文 #', 'Source #') + (source + 1),
      checkedLabel(e),
      e.reply && !e.replyError && '> ' + e.reply.quote.replace(/\n/g, '\n> '),
      e.reply && !e.replyError && tr('**理由** ', '**Reason** ') + e.reply.reason,
      e.text,
    ]
      .filter(Boolean)
      .join('\n\n')
  })
  const issueRows = (items?: Blocker[], carried = false) =>
    items
      ? [
          '## ' + issueCount(items, carried),
          ...items.map((item) => '### ' + issueSource(item) + '\n\n> ' + item.text.replace(/\n/g, '\n> ')),
        ]
      : []
  return [
    '# ' + task.title + tr(' · 审计记录', ' · Audit log'),
    (task.mode === 'demo' ? tr('脚本演示', 'Scripted demo') : tr('实时协作', 'Live task')) +
      ' · ' +
      statuses()[task.status],
    task.prompt,
    ...(task.parentTitle ? [tr('接续自', 'Continued from') + ' · ' + task.parentTitle] : []),
    ...usageReport(task),
    ...receiptReport(task),
    ...issueRows(carriedIssues(task), true),
    ...issueRows(task.pending),
    ...rows,
  ].join('\n\n')
}
export function CopyButton({ text }: { text: string }) {
  const [copy, setCopy] = useState('ready')
  const label =
    copy === 'ready'
      ? tr('复制', 'Copy')
      : copy === 'copied'
        ? tr('已复制', 'Copied')
        : tr('请手动复制', 'Copy manually')
  return (
    <button
      className="soft"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setCopy('copied')
        } catch {
          setCopy('manual')
        }
        setTimeout(() => setCopy('ready'), 2000)
      }}
    >
      {copy === 'copied' ? <Check /> : <Copy />}
      {label}
    </button>
  )
}
function ReplyEvidence({ event }: { event: Log }) {
  if (!event.reply || event.replyError) return null
  return (
    <div className="reply-evidence">
      <blockquote>{event.reply.quote}</blockquote>
      <p>
        <b>{tr('理由', 'Reason')}</b> {event.reply.reason}
      </p>
    </div>
  )
}

function ThreadHistory({ task, event }: { task: Task; event: Log }) {
  if (!event.messageId) return null
  // Only follow recorded links in this task. During replay the future isn't visible yet.
  const current = task.events.findIndex((e) => e.messageId === event.messageId)
  if (current < 0) return null
  const earlier: Log[] = []
  const parents = new Set([event.replyTo, event.previousId])
  for (let index = current - 1; index >= 0; index--) {
    const item = task.events[index]
    if (item.messageId && parents.has(item.messageId)) {
      earlier.unshift(item)
      // Include a peer's cited text without following that peer's entire history.
      if (item.agentId === event.agentId) {
        parents.add(item.replyTo)
        parents.add(item.previousId)
      }
    }
  }
  const children = new Set([event.messageId])
  const later = task.events.slice(current + 1).filter((item) => {
    const direct = item.replyTo && children.has(item.replyTo)
    const revision = item.previousId && children.has(item.previousId)
    if (!direct && !revision) return false
    if (item.messageId && item.agentId === event.agentId) children.add(item.messageId)
    return true
  })
  if (!earlier.length && !later.length) return null
  return (
    <details className="reply-history">
      <summary>
        <ChevronRight />
        {earlier.length && later.length
          ? tr('查看原文与后续回应', 'View sources and replies')
          : earlier.length
            ? tr('查看原文', 'View sources')
            : tr('查看后续回应', 'View replies')}
        <span>{earlier.length + later.length}</span>
      </summary>
      {[...earlier, ...later].map((item) => (
        <section key={item.messageId}>
          <b>
            {item.messageId === event.previousId && previousLabel(item) + ' · '}
            {describeEvent(task, item)}
          </b>
          <ReplyEvidence event={item} />
          <div className="reply-source">{item.text}</div>
        </section>
      ))}
    </details>
  )
}

export function EventItem({
  member,
  event,
  detail,
  task,
}: {
  member?: Agent
  event: Log
  detail?: () => void
  task?: Task | null
}) {
  const review = event.kind === 'review',
    feedback = event.kind === 'feedback',
    failed = review && event.verdict === 'revise'
  const name = speaker(event, member)
  const source = event.replyTo && task?.events.find((item) => item.messageId === event.replyTo)
  const target =
    source &&
    speaker(
      source,
      task?.participants.find((m) => m.id === source.agentId),
    )
  const label = !review && replyLabel(event)
  const checked = checkedLabel(event)
  const [full, setFull] = useState(false)
  return (
    <article className={'event' + (detail ? ' clickable' : '')} style={tone(name || '')}>
      <div className="avatar">
        {feedback ? (
          <Smartphone size={18} />
        ) : review && event.replyError ? (
          <ShieldAlert className="reply-warning" />
        ) : (
          <Logo name={name || ''} size={33} tile />
        )}
      </div>
      <div className="event-content">
        <div className={'event-title' + (event.localDraft || event.cacheHit ? ' local-draft' : '')}>
          <strong>{feedback ? tr('设备留言', 'Device note') : name}</strong>
          {review ? (
            <small className={failed ? 'warn' : 'ok'}>{verdict(event)}</small>
          ) : (
            !feedback && !event.localDraft && !event.cacheHit && <small>{member?.role}</small>
          )}
          <time>{clock(event.time)}</time>
        </div>
        {review && (
          <div className="review-sub">
            {failed ? <ShieldAlert /> : <ShieldCheck />}
            {event.deltaOnly
              ? tr('仅核对改动', 'Change only')
              : event.final
                ? tr('终审', 'Final review')
                : event.replyError
                  ? tr('校验', 'Check')
                  : tr('审计', 'Audit')}{' '}
            {task?.preflightModel ? tr('候选稿', 'Draft') : member?.name} {tr('· 第', '· Round')}{' '}
            {event.round} {tr('轮', '')}
          </div>
        )}
        {label && (
          <div className="reply-label">
            <CornerDownRight aria-hidden="true" />
            {target && <span>{target}</span>}
            <b className={event.replyError ? 'invalid' : event.reply?.decision}>{label}</b>
          </div>
        )}
        {checked && <div className="review-checked">{checked}</div>}
        {!detail && <ReplyEvidence event={event} />}
        {detail ? (
          <button className="event-link" onClick={detail}>
            {event.text.length > 160 ? event.text.slice(0, 160) + '…' : event.text}
          </button>
        ) : (
          <Rich text={full || event.text.length <= 800 ? event.text : event.text.slice(0, 800) + '…'} />
        )}
        {!detail && event.text.length > 800 && (
          <button className="link" onClick={() => setFull(!full)}>
            {full ? tr('收起', 'Show less') : tr('展开全文', 'Read more')}
          </button>
        )}
        {!detail && task && <ThreadHistory task={task} event={event} />}
      </div>
    </article>
  )
}
const tabs = () =>
  [
    ['feed', tr('协作动态', 'Activity'), Activity],
    ['audit', tr('审计', 'Audit'), ShieldCheck],
    ['out', tr('成果', 'Result'), FileText],
  ] as const
export type Tab = ReturnType<typeof tabs>[number][0]
export function ActivityPanel({
  task,
  tab,
  changeTab,
  detail,
  replay,
  collapse,
  replaying,
  expand,
  recheck,
  editReview,
  resume,
}: {
  task: Task | null
  tab: Tab
  changeTab: (t: Tab) => void
  detail: (event: Log) => void
  replay: () => void
  collapse: () => void
  replaying: boolean
  expand: () => void
  recheck?: () => void
  editReview?: () => void
  resume?: () => void
}) {
  const logs = task?.events || []
  const inherited = task && carriedIssues(task)
  const feed = logs.filter((e) => e.kind === 'message' || e.kind === 'feedback' || e.kind === 'review')
  const filtered = tab === 'audit' ? feed.filter((e) => e.kind === 'review') : feed
  const currentRound = logs.findLast((e) => e.round > 0)?.round
  const finalReviews = filtered.filter((e) => e.kind === 'review' && e.final && e.round === currentRound)
  const running = task?.status === 'running'
  const last = logs.findLast((e) => e.kind === 'status')
  const pane = useRef<HTMLDivElement>(null)
  const [bottom, setBottom] = useState(true)
  const follow = useRef(true)
  useEffect(() => {
    pane.current?.scrollTo(0, 0)
    follow.current = true
  }, [tab, task?.id])
  useEffect(() => {
    if (
      follow.current &&
      (running || replaying || (task?.id !== 'example' && logs.length)) &&
      pane.current &&
      tab !== 'out'
    )
      pane.current.scrollTop = pane.current.scrollHeight
  }, [logs.length, running, replaying])
  return (
    <aside className="activity-panel">
      <div className="side-head">
        {tabs().map(([key, title, Icon]) => (
          <button key={key} onClick={() => changeTab(key)} className={key === tab ? 'selected' : ''}>
            <Icon />
            {title}
            {key === 'audit' && running && <i />}
          </button>
        ))}
        <button className="icon collapse" title={tr('收起记录', 'Hide activity')} onClick={collapse}>
          <PanelRightClose />
        </button>
      </div>
      {task?.usage && <TaskUsage key={task.id} task={task} />}
      <div
        className="feed"
        ref={pane}
        onScroll={(e) => {
          const el = e.currentTarget
          const close = el.scrollTop + el.clientHeight > el.scrollHeight - 24
          follow.current = close
          setBottom(close)
        }}
      >
        {!task ? (
          <div className="empty">
            <MessagesSquare />
            <strong>{tr('等待协作', 'Ready to collaborate')}</strong>
            {tr(
              '发起任务后，在这里查看讨论、审计和成果。',
              'Start a task to see proposals, reviews and the final result.',
            )}
          </div>
        ) : (
          <>
            {tab === 'feed' && (
              <div className="brief">
                <div className="row">
                  <MessageCircle />
                  <b>{tr('任务目标', 'Task')}</b>
                  {task.id === 'example' && (
                    <button className="link" onClick={replay}>
                      {replaying ? (
                        <>
                          <RotateCcw />
                          {tr('结束回放', 'End replay')}
                        </>
                      ) : (
                        <>
                          <Play />
                          {tr('回放', 'Replay')}
                        </>
                      )}
                    </button>
                  )}
                </div>
                <p>{task.prompt}</p>
                {task.parentTitle && (
                  <small>
                    {tr('接续 ·', 'Continued from ·')} {task.parentTitle}
                  </small>
                )}
                {[...task.files, ...task.skills].map((f, i) => (
                  <span className="file-tag" key={i}>
                    {f}
                  </span>
                ))}
              </div>
            )}
            {task.receipt && (tab !== 'feed' || task.reviewAction === 'reuse') && (
              <ReceiptPanel task={task} edit={editReview} />
            )}
            {task.recheckOf && (
              <p className="muted">
                {task.amended
                  ? tr('本次复核使用提交的修订稿。', 'Final review of the submitted revision.')
                  : tr('仅复核原合并稿，未改写正文。', 'Final review of the unchanged original draft.')}
              </p>
            )}
            {tab !== 'feed' && recheck && (
              <button className="soft wide-btn" onClick={recheck}>
                <ShieldCheck /> {tr('复核原稿', 'Review original draft')}
              </button>
            )}
            {tab === 'out' ? (
              task.result ? (
                <div className="output">
                  <div className="row spread">
                    <span className={'outcome ' + task.status}>
                      {statuses()[task.status]}
                      {task.mode === 'demo' ? tr(' · 演示', ' · Demo') : ''}
                    </span>
                    <button className="link" onClick={expand}>
                      {tr('展开阅读', 'Expand')} <ChevronRight />
                    </button>
                  </div>
                  <Rich text={task.result} />
                  <div className="row">
                    <CopyButton text={task.result} />
                    <button
                      className="soft"
                      onClick={() =>
                        download(
                          (task.id === 'example'
                            ? tr('> AIHook Shell · 内置演示示例\n\n', '> AIHook Shell · Built-in example\n\n')
                            : '') + task.result,
                          task.title,
                        )
                      }
                    >
                      <Download />
                      {tr('导出 Markdown', 'Export Markdown')}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="empty">
                  <FileText />{' '}
                  {running
                    ? tr(
                        '正在协作，成果将在审计后展示。',
                        'The team is working. The result will appear after review.',
                      )
                    : tr('该任务尚未产生成果。', 'No result yet.')}
                </div>
              )
            ) : (
              <>
                {tab === 'audit' && (
                  <div className="audit-summary">
                    <ShieldCheck />
                    <div>
                      {task.reviewAction === 'reuse' || task.reviewAction === 'delta' ? (
                        <>
                          <b>
                            {task.receipt
                              ? task.receipt.change
                                ? tr('改动已通过 · 原稿双审有效', 'Change approved · prior review retained')
                                : tr('原稿双审已通过', 'Original draft approved by both')
                              : tr('改动复核', 'Change review')}
                          </b>
                          <p>
                            {tr('当前任务新增审计意见 ', 'New decisions in this task ')}
                            {filtered.length}
                          </p>
                        </>
                      ) : (
                        <>
                          <b>
                            {filtered.filter((e) => e.verdict === 'pass').length} {tr('次通过 ·', 'passed ·')}{' '}
                            {filtered.filter((e) => e.verdict === 'revise').length}{' '}
                            {tr('次要求修订', 'requested changes')}
                          </b>
                          <p>
                            {finalReviews.length
                              ? tr('合并稿终审通过 ', 'Final reviews passed ') +
                                finalReviews.filter((e) => e.verdict === 'pass').length +
                                ' / ' +
                                task.participants.length
                              : tr(
                                  '显示各轮审计与最终复核意见。',
                                  'Includes each review round and the final check.',
                                )}
                          </p>
                        </>
                      )}
                    </div>
                    {(filtered.length > 0 ||
                      !!task.handoff?.length ||
                      !!task.pending?.length ||
                      !!task.usage) && (
                      <button
                        className="icon"
                        title={tr('导出审计记录', 'Export audit log')}
                        style={{ marginLeft: 'auto' }}
                        onClick={() => download(auditReport(task), task.title + tr('-审计', '-audit'))}
                      >
                        <Download />
                      </button>
                    )}
                  </div>
                )}
                {tab === 'audit' && task.pending && <ReviewIssues items={task.pending} key={task.id} />}
                {tab === 'audit' && inherited && (
                  <ReviewIssues items={inherited} carried key={'handoff-' + task.id} />
                )}
                <div className="timeline">
                  {filtered.map((e, index) => {
                    const prev = filtered[index - 1],
                      label = stageLabel(e)
                    return (
                      <div className="timeline-row" key={index}>
                        {(!prev || stageLabel(prev) !== label || prev.round !== e.round) && (
                          <div className="stage">
                            <span /> {e.round ? tr('第 ', 'Round ') + e.round + tr(' 轮 · ', ' · ') : ''}
                            {label}
                          </div>
                        )}
                        <EventItem
                          task={task}
                          event={e}
                          member={task.participants.find((p) => p.id === e.agentId)}
                          detail={() => detail(e)}
                        />
                      </div>
                    )
                  })}
                </div>
                {running && (
                  <p className="working-note row">
                    <Wait />
                    {replaying
                      ? tr('正在回放演示', 'Replaying demo')
                      : last?.text || tr('准备中', 'Getting ready')}
                  </p>
                )}
                {!running && task.result && (
                  <button className="soft wide-btn" onClick={() => changeTab('out')}>
                    {tr('查看成果', 'View result')} <ArrowRight />
                  </button>
                )}
                {task.status === 'cancelled' && (
                  <p className="muted">{tr('协作已停止。', 'Task stopped.')}</p>
                )}
              </>
            )}
            {task.error && (
              <div className="error" role="alert">
                {diagnostic(task.error)}
              </div>
            )}
            {resume && (
              <button className="soft wide-btn" onClick={resume}>
                <RotateCcw />
                {tr('查看重试详情', 'Review retry details')}
              </button>
            )}
          </>
        )}
      </div>
      {tab !== 'out' && !bottom && (
        <button
          className="go-down"
          title={tr('跳到最新动态', 'Jump to latest')}
          onClick={() => pane.current?.scrollTo({ top: pane.current.scrollHeight, behavior: 'smooth' })}
        >
          <ArrowDown />
        </button>
      )}
    </aside>
  )
}
