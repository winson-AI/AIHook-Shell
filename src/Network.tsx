import { tr } from './i18n'
import { useState, type CSSProperties } from 'react'
import {
  CircleCheck,
  CircleDashed,
  List,
  Maximize,
  Minimize,
  Network,
  Pause,
  Play,
  ShieldCheck,
  ShieldAlert,
  SlidersHorizontal,
  UserPlus,
} from 'lucide-react'
import { type Agent, type Task, stageNames, statuses } from './model'
import { Logo, tone, Wait } from './ui'
import Prism from './Prism'

function positions(n: number) {
  if (n === 1) return [[16, 50]]
  if (n === 2)
    return [
      [16, 50],
      [84, 50],
    ]
  if (n === 3)
    return [
      [24, 20],
      [76, 20],
      [50, 84],
    ]
  if (n === 4)
    return [
      [23, 23],
      [77, 23],
      [23, 77],
      [77, 77],
    ]
  if (n === 5)
    return [
      [24, 17],
      [76, 17],
      [15, 60],
      [85, 60],
      [50, 86],
    ]
  return [
    [28, 16],
    [72, 16],
    [15, 50],
    [85, 50],
    [28, 84],
    [72, 84],
  ]
}
function Wires({ team, coords, selected }: { team: Agent[]; coords: number[][]; selected?: Agent }) {
  const start = coords[team.findIndex((a) => a.id === selected?.id)]
  const end = coords[team.findIndex((a) => a.id === selected?.auditorId)]
  // Bow the audit path away from the hub so it remains legible beside the task links.
  const curve =
    start && end
      ? 'M ' +
        [start[0] * 10, start[1] * 6.2].join(' ') +
        ' Q ' +
        [
          500 + ((start[0] + end[0]) / 2 - 50) * 15,
          310 + ((start[1] + end[1]) / 2 - 50) * 8.8,
          end[0] * 10,
          end[1] * 6.2,
        ].join(' ')
      : ''
  return (
    <svg className="wires" viewBox="0 0 1000 620" preserveAspectRatio="none" aria-hidden="true">
      {team.map(({ id, name }, i) => {
        const [x, y] = coords[i].map((p, k) => (k === 0 ? p * 10 : p * 6.2))
        const dx = x - 500,
          dy = y - 310,
          dir = dx > 0 ? 1 : -1
        const path = (skew: number) =>
          'M 500 310 C ' +
          [
            500 + dx * 0.62 - skew * (dy / 220),
            310 + dy * 0.23 + skew,
            500 + dx * 0.47 + skew * (dy / 165),
            310 + dy * 0.95 - skew,
            x,
            y,
          ].join(' ')
        const end = dy === 0 ? 0 : dy > 0 ? -1 : 1
        return (
          <g key={id} fill="none" style={tone(name)}>
            {[-18, -9, 0, 9, 18].map((s) => (
              <path
                key={s}
                d={path(s)}
                stroke="var(--tone)"
                opacity={s === 0 ? 0.86 : 0.15}
                strokeWidth={s === 0 ? 1.45 : 1}
                vectorEffect="non-scaling-stroke"
              />
            ))}
            <path d={path(0)} stroke="var(--tone)" opacity=".32" strokeWidth="8" filter="blur(5px)" />
            <path
              d={path(0)}
              stroke="#fff"
              strokeDasharray="2 52"
              strokeLinecap="round"
              strokeWidth="2.5"
              opacity=".88"
              className="stream"
              style={{ animationDelay: -i * 1.2 + 's' }}
            />
            <circle
              cx={500 + dx * 0.62}
              cy={310 + dy * 0.57 + (dy === 0 ? 0 : 4 * -end)}
              r="2.5"
              fill="var(--tone)"
            />
            <circle cx={500 + dx * 0.66} cy={310 + dy * 0.56 + dir * 22} r="1.5" fill="var(--tone)" />
          </g>
        )
      })}
      {curve && (
        <path
          className="stream"
          d={curve}
          stroke="#d5c7ff"
          strokeWidth={1.5}
          strokeDasharray="5 7"
          fill="none"
          opacity=".9"
        />
      )}
    </svg>
  )
}
export default function NetworkView({
  team,
  task,
  openAgent,
  configure,
  focus,
  toggleFocus,
  still,
}: {
  team: Agent[]
  task: Task | null
  openAgent: (id: string) => void
  configure: () => void
  focus: boolean
  toggleFocus: () => void
  still: boolean
}) {
  const [layout, setLayout] = useState<'map' | 'list'>('map')
  const [paused, setPaused] = useState(false)
  const coords = positions(team.length)
  const [tracking, track] = useState('')
  const selected = team.find((m) => m.id === tracking)
  const curr = task?.events.findLast((e) => e.kind !== 'feedback')
  const busy = task?.status === 'running'
  const preparingDraft = task?.preflightModel && curr?.stage === 'synthesis' && curr.round === 1
  const state = task
    ? busy
      ? preparingDraft
        ? task.cacheHit
          ? tr('复用已通过终审的候选稿', 'Reusing an approved draft')
          : tr('本地预审', 'Local preflight')
        : stageNames()[curr?.stage || 'brief']
      : statuses()[task.status]
    : tr('等待任务', 'Ready')
  return (
    <div className={'network' + (paused || still ? ' still' : '')}>
      <div className="view-tools">
        <div className="segments views">
          <button
            className={layout === 'map' ? 'active' : ''}
            onClick={() => setLayout('map')}
            title={tr('网络视图', 'Network view')}
          >
            <Network />
            {tr('网络', 'Network')}
          </button>
          <button
            className={layout === 'list' ? 'active' : ''}
            onClick={() => setLayout('list')}
            title={tr('列表视图', 'List view')}
          >
            <List />
            {tr('列表', 'List')}
          </button>
        </div>
        <div className="row">
          <button className="quiet configure" onClick={configure}>
            <SlidersHorizontal />
            {tr('团队编排', 'Team')}
          </button>
          {layout === 'map' && !still && (
            <button
              className="icon motion-button"
              title={paused ? tr('恢复动画', 'Resume motion') : tr('暂停动画', 'Pause motion')}
              onClick={() => setPaused(!paused)}
            >
              {paused ? <Play /> : <Pause />}
            </button>
          )}
          <button
            className="icon focus-button"
            title={focus ? tr('退出专注视图', 'Exit focus view') : tr('专注视图', 'Focus view')}
            onClick={toggleFocus}
          >
            {focus ? <Minimize /> : <Maximize />}
          </button>
        </div>
      </div>
      <div className={'constellation ' + layout}>
        {layout === 'map' && (
          <>
            <Wires team={team} coords={coords} selected={selected} />
            <div className="core">
              <div className="orbit orbit-main" />
              <div className="orbit orbit-outer" />
              <div className="orbit orbit-inner" />
              <Prism />
            </div>
          </>
        )}
        {layout === 'list' && (
          <h3>
            {tr('团队成员', 'Team members')}{' '}
            <span>
              {team.length} {tr('个智能体', 'agents')}
            </span>
          </h3>
        )}
        {team.map((a, i) => {
          const [x, y] = coords[i]
          const event = task?.events.findLast((e) => e.agentId === a.id && e.kind === 'review')
          const passed = event?.verdict === 'pass'
          const flagged = event && !passed
          const active = busy && !preparingDraft && a.id === curr?.agentId
          return (
            <button
              key={a.id}
              className={
                'node' + (active ? ' working' : '') + (selected?.auditorId === a.id ? ' reviewer' : '')
              }
              onMouseEnter={() => track(a.id)}
              onMouseLeave={() => track('')}
              onFocus={() => track(a.id)}
              onBlur={() => track('')}
              onClick={() => openAgent(a.id)}
              style={{ ...tone(a.name), '--x': x + '%', '--y': y + '%' } as CSSProperties}
            >
              <div className="node-heading">
                <Logo name={a.name} size={32} />
                <div>
                  <strong>{a.name}</strong>
                  <small>{a.role}</small>
                </div>
                <span
                  className={
                    'node-indicator ' + (busy ? 'busy' : flagged ? 'flagged' : passed ? 'passed' : '')
                  }
                />
              </div>
              <div
                className={'node-audit ' + (flagged ? 'flagged' : '')}
                title={tr('审计员 · ', 'Reviewer · ') + a.auditorName}
              >
                {flagged ? <ShieldAlert /> : <ShieldCheck />}
                <span>{tr('审计', 'Reviewer')}</span>
                <b>{a.auditorName}</b>
              </div>
              {layout === 'list' && (
                <span className="list-state">
                  {active ? <Wait /> : passed ? <CircleCheck /> : <CircleDashed />}
                  {passed ? tr('审计通过', 'Approved') : flagged ? tr('待修订', 'Revise') : state}
                </span>
              )}
            </button>
          )
        })}
        {!team.length && (
          <button className="empty-team soft" onClick={configure}>
            <UserPlus />
            {tr('添加智能体', 'Add agent')}
          </button>
        )}
      </div>
      <div className={'network-summary ' + task?.status} aria-live="polite">
        <span className="state-dot" />
        <span>{state}</span>
        <i />
        {selected ? (
          <span className="audit-link">
            {selected.name} {tr('由', 'reviewed by')} {selected.auditorName}
            {tr(' 审计', '')}
          </span>
        ) : (
          <>
            <span>
              {team.length} {tr('个智能体', 'agents')}
            </span>
            <i />
            <span>
              {new Set(team.map((agent) => agent.auditorId)).size} {tr('位审计员', 'reviewers')}
            </span>
          </>
        )}
      </div>
    </div>
  )
}
