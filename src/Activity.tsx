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
        '## 第 ' + e.round + ' 轮 · ' + member?.name + ' · ' + (e.verdict === 'pass' ? '通过' : '需修订'),
        '审计员 ' + member?.auditorName + ' · ' + clock(e.time),
        e.text,
      ].join('\n\n')
    })
  return [
    '# ' + task.title + ' · 审计记录',
    (task.mode === 'demo' ? '脚本演示' : '实时协作') + ' · ' + statuses[task.status],
    task.prompt,
    ...rows,
  ].join('\n\n')
}
export function CopyButton({ text }: { text: string }) {
  const [label, setLabel] = useState('复制')
  return (
    <button
      className="soft"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setLabel('已复制')
        } catch {
          setLabel('请手动复制')
        }
        setTimeout(() => setLabel('复制'), 2000)
      }}
    >
      {label === '已复制' ? <Check /> : <Copy />}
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
          <strong>{feedback ? '设备留言' : name}</strong>
          {review ? (
            <small className={failed ? 'warn' : 'ok'}>{failed ? '需修订' : '通过'}</small>
          ) : (
            !feedback && <small>{member?.role}</small>
          )}
          <time>{clock(event.time)}</time>
        </div>
        {review && (
          <div className="review-sub">
            {failed ? <ShieldAlert /> : <ShieldCheck />}审计 {member?.name} · 第 {event.round} 轮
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
            {full ? '收起' : '展开全文'}
          </button>
        )}
      </div>
    </article>
  )
}
const tabs = [
  ['feed', '协作动态', Activity],
  ['audit', '审计', ShieldCheck],
  ['out', '成果', FileText],
] as const
export type Tab = (typeof tabs)[number][0]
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
        {tabs.map(([key, title, Icon]) => (
          <button key={key} onClick={() => changeTab(key)} className={key === tab ? 'selected' : ''}>
            <Icon />
            {title}
            {key === 'audit' && running && <i />}
          </button>
        ))}
        <button className="icon collapse" title="收起记录" onClick={collapse}>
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
            <strong>等待协作</strong>发起任务后，在这里查看讨论、审计和成果。
          </div>
        ) : (
          <>
            {tab === 'feed' && (
              <div className="brief">
                <div className="row">
                  <MessageCircle />
                  <b>任务目标</b>
                  {task.id === 'example' && (
                    <button className="link" onClick={replay}>
                      {replaying ? (
                        <>
                          <RotateCcw />
                          结束回放
                        </>
                      ) : (
                        <>
                          <Play />
                          回放
                        </>
                      )}
                    </button>
                  )}
                </div>
                <p>{task.prompt}</p>
                {task.parentTitle && <small>接续 · {task.parentTitle}</small>}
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
                      {statuses[task.status]}
                      {task.mode === 'demo' ? ' · 演示' : ''}
                    </span>
                    <button className="link" onClick={expand}>
                      展开阅读 <ChevronRight />
                    </button>
                  </div>
                  <Rich text={task.result} />
                  <div className="row">
                    <CopyButton text={task.result} />
                    <button
                      className="soft"
                      onClick={() =>
                        download(
                          (task.id === 'example' ? '> AIHook Shell · 内置演示示例\n\n' : '') + task.result,
                          task.title,
                        )
                      }
                    >
                      <Download />
                      导出 Markdown
                    </button>
                  </div>
                </div>
              ) : (
                <div className="empty">
                  <FileText /> {running ? '正在协作，成果将在审计后展示。' : '该任务尚未产生成果。'}
                </div>
              )
            ) : (
              <>
                {tab === 'audit' && (
                  <div className="audit-summary">
                    <ShieldCheck />
                    <div>
                      <b>
                        {filtered.filter((e) => e.verdict === 'pass').length} 次通过 ·{' '}
                        {filtered.filter((e) => e.verdict === 'revise').length} 次要求修订
                      </b>
                      <p>显示各轮审计与最终复核意见。</p>
                    </div>
                    {filtered.length > 0 && (
                      <button
                        className="icon"
                        title="导出审计记录"
                        style={{ marginLeft: 'auto' }}
                        onClick={() => download(auditReport(task), task.title + '-审计')}
                      >
                        <Download />
                      </button>
                    )}
                  </div>
                )}
                <div className="timeline">
                  {filtered.map((e, index) => {
                    const prev = filtered[index - 1],
                      label = e.kind === 'feedback' ? '外部反馈' : stageNames[e.stage]
                    return (
                      <div className="timeline-row" key={index}>
                        {(!prev || prev.stage !== e.stage || prev.round !== e.round) && (
                          <div className="stage">
                            <span /> {e.round ? '第 ' + e.round + ' 轮 · ' : ''}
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
                    {replaying ? '正在回放演示' : last?.text || '准备中'}
                  </p>
                )}
                {!running && task.result && (
                  <button className="soft wide-btn" onClick={() => changeTab('out')}>
                    查看成果 <ArrowRight />
                  </button>
                )}
                {task.status === 'cancelled' && <p className="muted">协作已停止。</p>}
              </>
            )}
            {task.error && (
              <div className="error" role="alert">
                {task.error}
              </div>
            )}
          </>
        )}
      </div>
      {tab !== 'out' && !bottom && (
        <button
          className="go-down"
          title="跳到最新动态"
          onClick={() => pane.current?.scrollTo({ top: pane.current.scrollHeight, behavior: 'smooth' })}
        >
          <ArrowDown />
        </button>
      )}
    </aside>
  )
}
