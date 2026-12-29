import {
  ArrowRight,
  Check,
  Circle,
  CircleX,
  LoaderCircle,
  Minus,
  RefreshCcw,
  ShieldCheck,
} from 'lucide-react'
import type { Job } from './Engineering'
import { locale, tr } from './i18n'
import { stageNames, statuses, type Agent, type Task } from './model'
import './workflow.css'

type State = 'active' | 'done' | 'wait' | 'blocked' | 'skip' | 'approval'
type Node = { title: string; sub: string; state: State }
type Count = {
  inputTokens?: number
  outputTokens?: number
  cachedTokens?: number
  estimated?: boolean
  unreported?: boolean
}
const fmt = (n: number) => n.toLocaleString(locale())
const sum = (rows: Count[]) => rows.reduce((n, r) => n + (r.inputTokens ?? 0) + (r.outputTokens ?? 0), 0)
function Meter({ rows, local }: { rows: Count[]; local: boolean }) {
  const missing = rows.some((r) => r.unreported)
  const known = rows.filter((r) => !r.unreported)
  const input = known.reduce((n, r) => n + (r.inputTokens ?? 0), 0)
  const cached = known.reduce((n, r) => n + (r.cachedTokens ?? 0), 0)
  return (
    <div className={local ? 'wf-local' : 'wf-cloud'}>
      <span>{local ? tr('本地', 'Local') : tr('云端', 'Cloud')} tokens</span>
      <strong>
        {missing ? '≥ ' : known.some((r) => r.estimated) ? '≈ ' : ''}
        {fmt(sum(known))}
      </strong>
      <small>
        {missing
          ? tr('部分用量未回报', 'Some counters missing')
          : tr('输入', 'In') + ' ' + fmt(input) + ' · ' + tr('输出', 'Out') + ' ' + fmt(sum(known) - input)}
        {cached > 0 && ' · ' + tr('缓存', 'Cached') + ' ' + fmt(cached)}
      </small>
    </div>
  )
}
function Track({ nodes }: { nodes: Node[] }) {
  const labels = {
    active: tr('进行中', 'Running'),
    done: tr('完成', 'Done'),
    wait: tr('等待', 'Pending'),
    blocked: tr('未通过', 'Blocked'),
    skip: tr('跳过', 'Skipped'),
    approval: tr('待确认', 'Approval'),
  }
  return (
    <ol className="wf-track">
      {nodes.map(({ title, sub, state }, i) => {
        const Icon = {
          active: LoaderCircle,
          done: Check,
          wait: Circle,
          blocked: CircleX,
          skip: Minus,
          approval: ShieldCheck,
        }[state]
        return (
          <li key={i} data-state={state} aria-current={state === 'active' ? 'step' : undefined}>
            <span>
              <Icon size={15} className={state === 'active' ? 'spin' : ''} />
              {labels[state]}
            </span>
            <b>{title}</b>
            <small>{sub}</small>
            {i < nodes.length - 1 && <ArrowRight size={15} className="wf-edge" />}
          </li>
        )
      })}
    </ol>
  )
}
function Summary({
  title,
  label,
  local,
  cloud,
  demo = false,
}: {
  title: string
  label: string
  local: Count[]
  cloud: Count[]
  demo?: boolean
}) {
  return (
    <>
      <div className="wf-brief">
        <span role="status">{label}</span>
        <b>{title}</b>
      </div>
      {demo ? (
        <small>{tr('演示数据 · 不调用模型', 'Demo · No model calls')}</small>
      ) : (
        <div className="wf-meters">
          <Meter rows={local} local />
          <Meter rows={cloud} local={false} />
        </div>
      )}
    </>
  )
}
const verdict = (v?: string) =>
  v === 'pass' ? tr('通过', 'Pass') : v === 'revise' ? tr('退回', 'Revise') : tr('等待', 'Pending')
export function EngineeringFlow({ job: j, label }: { job: Job; label: string }) {
  const phases = [
    'ready',
    'draft',
    'edit',
    'precheck',
    'repair',
    'recheck',
    'approval',
    'verifying',
    'audit',
    'accepted',
  ]
  const current = j.failedPhase ?? j.phase
  const pos = phases.indexOf(current)
  const state = (phase: string, skip = false): State => {
    const idx = phases.indexOf(phase)
    if (skip) return 'skip'
    if (j.phase === 'blocked' && current === phase) return 'blocked'
    if (idx < pos || j.phase === 'accepted') return 'done'
    if (idx > pos || idx < 1) return 'wait'
    return current === 'approval' ? 'approval' : 'active'
  }
  const local = j.usage.filter((u) => u.provider === 'ollama')
  const cloud = j.usage.filter((u) => u.provider !== 'ollama')
  const fixes = j.corrections?.length ?? 0
  const ollama = j.routing?.ollama?.split(':')[0] || 'Qwen4'
  const localName = ollama === 'qwen4' ? 'Qwen4' : ollama
  const writer = j.routing?.editor === 'gemini' ? 'Gemini' : 'Codex'
  const files = new Set(j.edits?.map((e) => e.file)).size
  const nodes: Node[] = [
    { title: localName, sub: tr('本地拟稿', 'Local plan'), state: state('draft') },
    {
      title: writer,
      sub: j.edits ? files + tr(' 个文件', files === 1 ? ' file' : ' files') : tr('生成补丁', 'Code patch'),
      state: state('edit'),
    },
    {
      title: localName,
      sub: j.review ? tr('预审 · ', 'Review · ') + verdict(j.review.verdict) : tr('本地预审', 'Precheck'),
      state: state('precheck'),
    },
    {
      title: tr('自动纠错', 'Auto-fix'),
      sub: fixes ? fixes + tr(' 处替换', fixes === 1 ? ' fix' : ' fixes') : tr('按需处理', 'As needed'),
      state: state(current === 'recheck' ? 'recheck' : 'repair', pos >= 6 && !fixes),
    },
    { title: tr('人工确认', 'Approval'), sub: tr('核对补丁', 'Inspect edits'), state: state('approval') },
    {
      title: tr('强制验收', 'Checks'),
      sub: j.checks.filter((c) => c.ok).length + '/' + (j.ui.length ? 3 : 2) + tr(' 通过', ' passed'),
      state: state('verifying'),
    },
    {
      title: writer === 'Gemini' ? 'Codex' : 'Gemini',
      sub: j.cross ? verdict(j.cross.verdict) : tr('交叉审计', 'Cross-review'),
      state: state('audit', j.audit === false),
    },
  ]
  const stages: Record<string, string> = {
    draft: tr('拟稿', 'Planning'),
    synthesis: tr('修改', 'Editing'),
    precheck: tr('预审', 'Precheck'),
    repair: tr('纠错', 'Correction'),
    recheck: tr('复查', 'Recheck'),
    audit: tr('交叉审计', 'Cross-review'),
  }
  const checks: Record<string, string> = {
    build: tr('编译', 'Build'),
    test: tr('测试', 'Tests'),
    ui: tr('界面', 'UI'),
  }
  return (
    <section className="wf-panel" data-phase={j.phase}>
      <Summary title={j.goal} label={label} local={local} cloud={cloud} />
      <Track nodes={nodes} />
      <div className="wf-gates">
        {['build', 'test', ...(j.ui.length ? ['ui'] : [])].map((name) => {
          const c = j.checks.find((c) => c.name === name)
          return (
            <span key={name}>
              {checks[name]} ·{' '}
              {c
                ? c.ok
                  ? tr('通过', 'Passed')
                  : tr('失败', 'Failed')
                : j.phase === 'verifying' && name === j.checking
                  ? tr('进行中', 'Running')
                  : tr('等待', 'Pending')}
            </span>
          )
        })}
        <b>
          {j.phase === 'accepted'
            ? tr('输出 · 工程副本', 'Output · Project copy')
            : j.phase === 'blocked'
              ? tr('已拦截交付', 'Delivery blocked')
              : j.phase === 'audit'
                ? tr('等待审计', 'Awaiting review')
                : tr('等待验收', 'Awaiting checks')}
        </b>
      </div>
      {j.usage.length > 0 && (
        <details className="wf-records">
          <summary>
            {tr('逐次用量', 'Usage by call')} · {j.usage.length}
          </summary>
          {j.usage.map((r, i) => (
            <div key={i}>
              <span>
                {r.model ?? r.provider} · {stages[r.stage] ?? r.stage}
              </span>
              <b>{r.unreported ? tr('未知', 'Unknown') : fmt(sum([r])) + ' tokens'}</b>
            </div>
          ))}
        </details>
      )}
      {j.originalReview && (
        <div className="wf-loop">
          <RefreshCcw size={16} />
          {tr('本地预审提出问题', 'Local review flagged issues')} →{' '}
          {fixes
            ? fmt(fixes) +
              tr(' 处替换', fixes === 1 ? ' fix' : ' fixes') +
              ' → ' +
              (j.phase === 'recheck' ? tr('复查中', 'Rechecking') : verdict(j.review?.verdict))
            : tr('未应用替换', 'No changes applied')}
        </div>
      )}
    </section>
  )
}
export function TeamFlow({ task: t, team }: { task: Task | null; team: Agent[] }) {
  const events = t?.events ?? []
  const requests = t?.requests ?? []
  const last = events.at(-1)
  const round = events.findLast((e) => e.round > 0)?.round ?? 1
  const final = events.filter((e) => e.round === round && e.kind === 'review' && e.final)
  const votes = team.map((a) => final.findLast((e) => e.agentId === a.id))
  const reused = t?.reviewAction === 'reuse'
  const ok = t?.status === 'completed'
  const stopped = t && t.status !== 'running' && !ok
  const local = (r: (typeof requests)[number]) =>
    r.tier === 'local' || r.stage === 'preflight' || r.stage === 'repair'
  const current = last?.stage
  const step = ok
    ? 4
    : !t
      ? 0
      : final.length ||
          (current === 'audit' && events.some((e) => e.stage === 'synthesis' && e.round === round))
        ? 3
        : current === 'synthesis' || current === 'revise'
          ? 2
          : 1
  const state = (i: number): State =>
    reused && i > 0 && i < 4
      ? 'skip'
      : ok || step > i
        ? 'done'
        : step < i || !t
          ? 'wait'
          : stopped
            ? 'blocked'
            : 'active'
  const passed = votes.filter((v) => v?.verdict === 'pass' && !v.replyError).length
  const count = tr('第 ', 'Round ') + round + tr(' 轮', '')
  const flow: Node[] = [
    { title: tr('输入', 'Input'), sub: team.length + tr(' 位成员', ' agents'), state: state(0) },
    { title: tr('分工协作', 'Collaborate'), sub: count, state: state(1) },
    {
      title: tr('汇总与修订', 'Synthesize'),
      sub: t?.preflightModel ?? tr('合并提案', 'Merge drafts'),
      state: state(2),
    },
    {
      title: tr('交叉审计', 'Cross-review'),
      sub: reused ? tr('复用凭证', 'Receipt reused') : passed + '/' + team.length + tr(' 通过', ' passed'),
      state: state(3),
    },
    {
      title: tr('输出', 'Output'),
      sub: t ? statuses()[t.status] : tr('未开始', 'Not started'),
      state: state(4),
    },
  ]
  return (
    <section className="wf-panel">
      <Summary
        title={t?.title || tr('新任务', 'New task')}
        label={t ? statuses()[t.status] : tr('准备中', 'Ready')}
        demo={!t || t.mode === 'demo'}
        local={requests.filter(local)}
        cloud={requests.filter((r) => !local(r))}
      />
      <Track nodes={flow} />
      <div className="wf-agents">
        <div className="wf-columns">
          <span>{tr('成员与职责', 'Agent & role')}</span>
          <span>{tr('最近活动', 'Latest activity')}</span>
          <span>{tr('审计员', 'Reviewer')}</span>
        </div>
        {team.map((a, i) => {
          const vote = votes[i]
          const own = events.findLast((e) => e.agentId === a.id && e.kind === 'message')
          const rows = requests.filter((r) => r.name === a.name)
          return (
            <div key={a.id}>
              <div>
                <b>{a.name}</b>
                <small>{a.role}</small>
              </div>
              <div>
                <span>
                  {rows.some((r) => r.inFlight)
                    ? tr('调用中', 'Running')
                    : own
                      ? stageNames()[own.stage]
                      : tr('已分配', 'Assigned')}
                </span>
                <small>
                  {rows.length
                    ? (rows.some((r) => r.estimated) ? '≈ ' : '') + fmt(sum(rows)) + ' tokens'
                    : '—'}
                </small>
              </div>
              <div>
                <b>{a.auditorName}</b>
                <small>
                  {tr('终审', 'Reviewer')} ·{' '}
                  {reused
                    ? tr('凭证复用', 'Reused')
                    : vote?.replyError
                      ? tr('无效', 'Invalid')
                      : verdict(vote?.verdict)}
                </small>
              </div>
            </div>
          )
        })}
      </div>
      <div className="wf-loop">
        <RefreshCcw size={16} />
        {t?.lesson ? tr('已采用修订经验', 'Lessons applied') : tr('经验闭环', 'Learning loop')} ·{' '}
        {tr('退回', 'Revisions')} {events.filter((e) => e.verdict === 'revise').length} ·{' '}
        {tr('自动纠错', 'Auto-fix')} {requests.filter((r) => r.stage === 'repair' && !r.failed).length} ·{' '}
        {tr('待办', 'Open')} {t?.pending?.length ?? 0}
      </div>
    </section>
  )
}
