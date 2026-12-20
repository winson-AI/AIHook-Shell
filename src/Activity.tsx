import { diagnostic } from './diagnostics'
import { tr } from './i18n'
import { useState, useRef, useEffect } from 'react'
import {
  Activity,
  ArrowDown,
  ArrowRight,
  Check,
  ChevronRight,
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
import { clock, download, stageNames, statuses, type Agent, type Task, type Log } from './model'
import { Logo, tone, Wait } from './ui'

const RichText = lazy(() => import('./RichText'))
export function Rich({ text }: { text: string }) {
  return (
    <Suspense fallback={<Wait />}>
      <RichText text={text} />
    </Suspense>
  )
}
function auditReport(task: Task) {
  const rows = task.events
    .filter((e) => e.kind === 'review')
    .map((e) => {
      const member = task.participants.find((m) => m.id === e.agentId)
      return [
        tr('## 第 ', '## Round ') +
          e.round +
          tr(' 轮 · ', ' · ') +
          member?.name +
          ' · ' +
          (e.verdict === 'pass' ? tr('通过', 'Pass') : tr('需修订', 'Revise')),
        tr('审计员 ', 'Reviewer ') + member?.auditorName + ' · ' + clock(e.time),
        e.text,
      ].join('\n\n')
    })
  return [
    '# ' + task.title + tr(' · 审计记录', ' · Audit log'),
    (task.mode === 'demo' ? tr('脚本演示', 'Scripted demo') : tr('实时协作', 'Live task')) +
      ' · ' +
      statuses()[task.status],
    task.prompt,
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
export function EventItem({ member, event, detail }: { member?: Agent; event: Log; detail?: () => void }) {
  const review = event.kind === 'review',
    feedback = event.kind === 'feedback',
    failed = review && event.verdict === 'revise'
  const name = review ? member?.auditorName : member?.name
  const [full, setFull] = useState(false)
  return (
    <article className={'event' + (detail ? ' clickable' : '')} style={tone(name || '')}>
      <div className="avatar">
        {feedback ? <Smartphone size={18} /> : <Logo name={name || ''} size={33} tile />}
      </div>
      <div className="event-content">
        <div className="event-title">
          <strong>{feedback ? tr('设备留言', 'Device note') : name}</strong>
          {review ? (
            <small className={failed ? 'warn' : 'ok'}>
              {failed ? tr('需修订', 'Revise') : tr('通过', 'Pass')}
            </small>
          ) : (
            !feedback && <small>{member?.role}</small>
          )}
          <time>{clock(event.time)}</time>
        </div>
        {review && (
          <div className="review-sub">
            {failed ? <ShieldAlert /> : <ShieldCheck />}
            {tr('审计', 'Audit')} {member?.name} {tr('· 第', '· Round')} {event.round} {tr('轮', '')}
          </div>
        )}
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
}: {
  task: Task | null
  tab: Tab
  changeTab: (t: Tab) => void
  detail: (event: Log) => void
  replay: () => void
  collapse: () => void
  replaying: boolean
  expand: () => void
}) {
  const logs = task?.events || []
  const feed = logs.filter((e) => e.kind === 'message' || e.kind === 'feedback' || e.kind === 'review')
  const filtered = tab === 'audit' ? feed.filter((e) => e.kind === 'review') : feed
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
                      <b>
                        {filtered.filter((e) => e.verdict === 'pass').length} {tr('次通过 ·', 'passed ·')}{' '}
                        {filtered.filter((e) => e.verdict === 'revise').length}{' '}
                        {tr('次要求修订', 'requested changes')}
                      </b>
                      <p>
                        {tr(
                          '显示各轮审计与最终复核意见。',
                          'Includes each review round and the final check.',
                        )}
                      </p>
                    </div>
                    {filtered.length > 0 && (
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
                <div className="timeline">
                  {filtered.map((e, index) => {
                    const prev = filtered[index - 1],
                      label =
                        e.kind === 'feedback' ? tr('外部反馈', 'Device feedback') : stageNames()[e.stage]
                    return (
                      <div className="timeline-row" key={index}>
                        {(!prev || prev.stage !== e.stage || prev.round !== e.round) && (
                          <div className="stage">
                            <span /> {e.round ? tr('第 ', 'Round ') + e.round + tr(' 轮 · ', ' · ') : ''}
                            {label}
                          </div>
                        )}
                        <EventItem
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
