import { Lessons, type Selection } from './Lessons'
import { EditReview } from './Receipt'
import { diagnostic } from './diagnostics'
import { LanguagePicker } from './LanguagePicker'
import { tr, useLanguage, locale } from './i18n'
import { useMemo, useState, useRef, useEffect, useCallback } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowUp,
  Workflow as FlowIcon,
  Blocks,
  Boxes,
  ChevronDown,
  Check,
  Download,
  History,
  LayoutDashboard,
  Mic,
  MonitorSmartphone,
  Plus,
  Settings,
  Paperclip,
  PanelRightOpen,
  PhoneCall,
  Radio,
  ShieldCheck,
  Square,
  Users,
  X,
  ArrowRight,
  Bot,
} from 'lucide-react'
import {
  api,
  clock,
  statuses,
  demoAgents,
  teamFor,
  download,
  type Task,
  type Snapshot,
  type Discussion,
  type Mode,
  type AuditMode,
  type View,
  type Agent,
  type Log,
  type Attachment,
} from './model'
import { makeExample } from './example'
import { Modal, Logo, getError, Wait, Tick, ErrorBox } from './ui'
import { ActivityPanel, CopyButton, Rich, EventItem, ReviewIssues, type Tab } from './Activity'
import { TeamPanel, ModePanel, RoundsPanel } from './Team'
import {
  AuditOptions,
  BudgetInputs,
  CompactCli,
  TieredRouting,
  callLimit,
  stopReason,
  usageSummary,
  useBudget,
} from './Budget'
import { CheckpointNotice, ResumeNotice, ResumeConfirmation } from './Resume'
import { PreflightOptions, usePreflight } from './Preflight'
import { Accounts, Library, Remove } from './Connections'
import NetworkView from './Network'
import LocalScan from './LocalScan'
import Engineering from './Engineering'
import { Workflow } from './Workflow'
import Devices from './Devices'
import Nearby, { CallPanel, NearbyEntry } from './Nearby'
import { useNearby } from './useNearby'
import { Recorder, readFiles, validateAttachments } from './Media'
import './style.css'

const blank: Snapshot = { endpoints: [], skills: [], session: { active: false }, history: [], task: null }
const supportsCompactCli = (e?: Snapshot['endpoints'][number]) =>
  e?.kind === 'cli' && ['codex', 'gemini'].includes(e.model.toLowerCase())
const nav = () =>
  [
    ['home', tr('工作台', 'Home'), LayoutDashboard],
    ['accounts', tr('智能体', 'Agents'), Bot],
    ['library', tr('工具库', 'Library'), Blocks],
    ['devices', tr('设备', 'Devices'), MonitorSmartphone],
    ['history', tr('历史', 'History'), History],
  ] as const
// Older history entries use a fixed-length excerpt. Prefer a complete
// sentence, otherwise mark the cut instead of showing a partial value.
function shortTitle(title: string) {
  if (title.length < 36) return title
  const first = title.split(/[。！？]/, 1)[0]
  return first.length >= 8 && first.length < 36 ? first : title.replace(/[0-9.]+$/, '') + '…'
}

// Session connection IDs change on restart. A local model can be identified by
// its exact tag. Never substitute another account based on its display name.
function restoreTeam(members: Agent[], endpoints: Snapshot['endpoints']) {
  const resolve = (id: string, name: string) =>
    endpoints.find((e) => e.id === id || (e.kind === 'ollama' && e.model === name && e.name === name))?.id
  return members.map((m) => ({
    ...m,
    id: resolve(m.id, m.name) ?? m.id,
    auditorId: resolve(m.auditorId, m.auditorName) ?? m.auditorId,
  }))
}

function App() {
  const language = useLanguage()
  useEffect(() => {
    document.documentElement.lang = locale()
    document.title = tr('AIHook Shell · 多智能体工作台', 'AIHook Shell · Multi-agent workspace')
  }, [language])
  const example = useMemo(makeExample, [language])
  const exampleHead = { ...example, createdAt: 0 }
  const demoTeam = example.participants
  const [data, setData] = useState<Snapshot>(blank)
  const phone = useNearby(data.nearby)
  const [which, setWhich] = useState('example')
  const selection = useRef('example'),
    request = useRef(0)
  const [mode, setMode] = useState<Mode>('demo')
  const [view, setView] = useState<View | null>(null)
  const [collapsed, collapse] = useState(false),
    [mobileFeed, setMobileFeed] = useState(false)
  const [focus, setFocus] = useState(false)
  const [still, setStill] = useState(() => {
    try {
      return localStorage.getItem('still') === '1'
    } catch {
      return false
    }
  })
  const [tab, setTab] = useState<Tab>('feed')
  const [agentId, setAgent] = useState('')
  const [detail, setDetail] = useState<Log>()
  const [replay, setReplay] = useState<number | null>(null)
  const [draft, setDraft] = useState('')
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [skills, setSkills] = useState<string[]>([])
  const [rounds, setRounds] = useState(2)
  const [discussion, setDiscussion] = useState<Discussion>('shared')
  const [custom, customize] = useState<Agent[] | null>(null)
  const [linkParent, setParent] = useState(false)
  const [incremental, setIncremental] = useState(true)
  const [auditMode, setAuditMode] = useState<AuditMode>('adaptive')
  const [compactCli, setCompactCli] = useState(true)
  const [tiered, setTiered] = useState(true)
  const [compactReview, setCompactReview] = useState(true)
  const [amendment, setAmendment] = useState<string>()
  const [mcp, setMcp] = useState(false)
  const [pending, setPending] = useState(false)
  const [confirmPurge, setConfirmPurge] = useState(false)
  const [warning, warn] = useState(''),
    [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const input = useRef<HTMLTextAreaElement>(null),
    file = useRef<HTMLInputElement>(null)
  const pool = mode === 'live' ? data.endpoints.filter((e) => e.kind !== 'mcp') : demoAgents
  const defaultTeam = mode === 'live' ? (pool.length >= 2 ? teamFor(pool.slice(0, 6)) : []) : demoTeam
  const draftTeam = custom?.every(
    (a) => pool.some((p) => p.id === a.id) && pool.some((p) => p.id === a.auditorId),
  )
    ? custom
    : defaultTeam
  const task: Task | null =
    which === 'example'
      ? replay === null
        ? example
        : { ...example, status: 'running', result: '', events: example.events.slice(0, replay) }
      : which === 'draft'
        ? null
        : data.task
  const team = task?.participants || draftTeam
  const member = team.find((a) => a.id === agentId)
  const running = !!data.runningId
  const liveEndpoints = data.endpoints.filter((e) => e.kind !== 'mcp')
  const canRecheck =
    task?.canRecheck === true && task.mode === 'live' && task.status !== 'running' && !running
  const matching = (name: string) => liveEndpoints.find((e) => e.name === name)
  const reviewers = canRecheck
    ? task.participants.map(({ name, role, auditorName }) => ({
        name,
        role,
        auditorName,
        author: matching(name),
        reviewer: matching(auditorName),
      }))
    : []
  const missing = [...new Set(reviewers.flatMap(({ name, auditorName }) => [name, auditorName]))].filter(
    (name) => !matching(name),
  )
  const recipients = data.endpoints.filter((e) =>
    draftTeam.some((a) => a.id === e.id || a.auditorId === e.id),
  )
  const hasCli = recipients.some(supportsCompactCli)
  const hasReviewCli = reviewers.some(({ reviewer }) => supportsCompactCli(reviewer))
  // A CLI assigned only to reviews never receives a proposal request.
  const lightRoutes = recipients.flatMap((e) => {
    if (!supportsCompactCli(e) || !draftTeam.some((a) => a.id === e.id)) return []
    const model = e.model.toLowerCase() === 'codex' ? data.lightModels?.codex : data.lightModels?.gemini
    return model ? [e.name + ' → ' + model] : []
  })
  const preflight = usePreflight(draft)
  const [selectionLesson, setLesson] = useState<Selection>()
  const canPreflight =
    mode === 'live' &&
    compactCli &&
    auditMode === 'adaptive' &&
    !skills.length &&
    !attachments.length &&
    draftTeam.length === 2 &&
    recipients.length === 2 &&
    recipients.every(supportsCompactCli) &&
    new Set(recipients.map((e) => e.model.toLowerCase())).size === 2
  const local = canPreflight && !!data.preflightModel && preflight.options.enabled
  const budget = useBudget(
    callLimit(auditMode, draftTeam.length, rounds, local, preflight.options.autoRepair),
  )
  const invalidOptions = budget.invalid || (local && preflight.invalid)
  const reviewBudget = useBudget(reviewers.length)
  const unsupported = attachments.filter(
    (a) =>
      a.dataUrl &&
      !recipients.some(
        (e) =>
          e.kind === 'gemini' ||
          (a.type.startsWith('image/') && ['openai', 'anthropic', 'ollama'].includes(e.kind)),
      ),
  )
  const refresh = useCallback(async (initial = false) => {
    const seq = ++request.current
    const id = selection.current
    const state = await api<Snapshot>(
      'state' + (!['draft', 'example'].includes(id) ? '?id=' + encodeURIComponent(id) : ''),
    )
    if (seq !== request.current) return
    setData(state)
    setSkills((ids) => ids.filter((id) => state.skills.some((s) => s.id === id)))
    setError(state.storageError || '')
    if (initial && state.task && selection.current === 'example') {
      const t = state.task
      selection.current = t.id
      setWhich(t.id)
      setMode(t.mode)
      setRounds(t.maxRounds)
      setDiscussion(t.discussion ?? 'shared')
      customize(restoreTeam(t.participants, state.endpoints))
    }
  }, [])
  useEffect(() => {
    void refresh(true).catch((err) => setError(getError(err)))
  }, [refresh])
  useEffect(() => {
    const sync = () => {
      void refresh().catch((err) => setError(getError(err)))
    }
    const interval = setInterval(
      sync,
      running ? 450 : data.session.active || data.nearby?.active ? 2000 : 10000,
    )
    window.addEventListener('focus', sync)
    return () => {
      clearInterval(interval)
      window.removeEventListener('focus', sync)
    }
  }, [running, data.session.active, data.nearby?.active, refresh])
  useEffect(() => {
    if (replay === null) return
    const id = setTimeout(() => setReplay(replay + 1 >= example.events.length ? null : replay + 1), 620)
    return () => clearTimeout(id)
  }, [replay])
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(''), 3600)
    return () => clearTimeout(t)
  }, [notice])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !view) {
        setFocus(false)
        setMobileFeed(false)
      }
      if (e.key === '/' && !view && !(e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault()
        input.current?.focus()
      }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [view])
  const close = () => {
    setView(null)
    setConfirmPurge(false)
    setMcp(false)
  }
  const openAccounts = (tools = false) => {
    setMcp(tools)
    setView('accounts')
  }
  const action = async (f: () => Promise<void>) => {
    warn('')
    try {
      await f()
    } catch (e) {
      warn(getError(e))
    }
  }
  function choose(id: string) {
    selection.current = id
    setWhich(id)
    setReplay(null)
    setTab('feed')
    setParent(false)
    setIncremental(true)
    setAuditMode('adaptive')
    setCompactCli(true)
    setTiered(true)
    preflight.reset()
    setLesson(undefined)
    setCompactReview(true)
    budget.reset()
    reviewBudget.reset()
    warn('')
    close()
  }
  function reset(clear = true) {
    choose('draft')
    setMobileFeed(false)
    setFocus(false)
    if (clear) {
      setDraft('')
      setAttachments([])
      setSkills([])
    }
    setTimeout(() => input.current?.focus(), 60)
  }
  function changeMode(m: Mode) {
    if (m !== mode) {
      reset(false)
      customize(null)
      setDiscussion('shared')
      setMode(m)
      if (m === 'live' && liveEndpoints.length < 2) openAccounts()
    } else close()
  }
  async function show(id: string) {
    if (id === 'example') {
      choose('example')
      setMode('demo')
      customize(null)
      setRounds(2)
      setDiscussion('shared')
      return
    }
    const state = await api<Snapshot>('state?id=' + encodeURIComponent(id))
    if (!state.task) return
    ++request.current
    setData(state)
    choose(id)
    setMode(state.task.mode)
    setRounds(state.task.maxRounds)
    setDiscussion(state.task.discussion ?? 'shared')
    customize(restoreTeam(state.task.participants, state.endpoints))
  }
  const viewAgent = (id: string) => {
    setAgent(id)
    setView('agent')
  }
  function attach(all: Attachment[]) {
    const next = [...attachments, ...all]
    try {
      validateAttachments(next)
    } catch (e) {
      warn(getError(e))
      close()
      return
    }
    setAttachments(next)
    close()
    warn('')
  }
  const load = (files: File[]) =>
    void action(async () => {
      if (files.length) attach(await readFiles(files))
    })
  const taskRequest = {
    mode,
    language,
    participants: draftTeam,
    prompt: draft,
    attachments,
    skillIds: skills,
    maxRounds: rounds,
    discussion,
    parentId: linkParent ? task?.id : undefined,
    ...(mode === 'live' && {
      auditMode,
      compactCli: hasCli ? compactCli : undefined,
      tiered: hasCli ? compactCli && !local && tiered : undefined,
      ...(local && {
        preflight: true,
        autoRules: preflight.options.autoRules,
        autoRepair: preflight.options.autoRepair,
        sharedCache: preflight.options.sharedCache,
        reuseAudits: preflight.options.sharedCache && preflight.options.reuseAudits,
        receiptDays: preflight.options.sharedCache ? preflight.options.receiptDays : 0,
        rules: preflight.rules,
      }),
      ...budget.limits,
      incremental: linkParent && task?.mode === 'live' ? incremental : undefined,
    }),
  }
  const lessonContext = local && view === 'confirm' ? JSON.stringify(taskRequest) : ''
  const lesson = local && selectionLesson?.context === lessonContext ? selectionLesson.lesson : undefined
  const send = async (confirmed = false) => {
    if (!draft.trim() || pending || running) return
    if (draftTeam.length < 2) {
      openAccounts()
      return
    }
    if (mode === 'live' && !confirmed) {
      setView('confirm')
      return
    }
    if (mode === 'live' && invalidOptions) return
    setPending(true)
    await action(async () => {
      const res = await api<{ id: string }>('tasks', {
        ...taskRequest,
        ...(lesson && { lessonId: lesson.id, lessonFingerprint: lesson.fingerprint }),
      })
      choose(res.id)
      setDraft('')
      setAttachments([])
      collapse(false)
      await refresh()
    })
    setPending(false)
  }
  const recheck = async () => {
    if (!canRecheck || pending || missing.length || reviewBudget.invalid) return
    setPending(true)
    await action(async () => {
      const { id } = await api<{ id: string }>('tasks', {
        mode: 'live',
        parentId: task.id,
        recheck: true,
        compactCli: hasReviewCli ? compactReview : undefined,
        ...reviewBudget.limits,
        amendment,
        participants: reviewers.map(({ author, role, reviewer }) => ({
          id: author!.id,
          role,
          auditorId: reviewer!.id,
        })),
      })
      choose(id)
      setTab('audit')
      await refresh()
    })
    setPending(false)
  }
  const openResume = () => {
    warn('')
    setView('resume')
  }
  const resume = async () => {
    if (!task?.resume || running || pending || (task.resume.retryAt ?? 0) > Date.now()) return
    setPending(true)
    await action(async () => {
      await api<{ id: string }>('resume', { id: task.id })
      // Recovery continues the existing task. Preserve any unsent follow-up.
      setData((state) =>
        state.task?.id === task.id ? { ...state, task: { ...state.task, resume: undefined } } : state,
      )
      close()
      setTab('feed')
    })
    // A concurrent restart or expiry can invalidate a previously visible action.
    await refresh().catch((err) => setError(getError(err)))
    setPending(false)
  }
  const toggleReplay = () => {
    setReplay(replay === null ? 0 : null)
    setTab('feed')
  }
  const switchTeam = (next: Agent[], strategy: Discussion) => {
    customize(next)
    setDiscussion(strategy)
    reset(false)
    setNotice(tr('已更新团队编排', 'Team updated'))
  }
  const connect = () => openAccounts()
  const assistantEvents =
    task?.events.filter((e) => !e.localDraft && !e.cacheHit && e.agentId === agentId) || []
  const onDrop = (files: File[]) => {
    if (!running && !pending) load(files)
  }
  const firstAction = () => {
    if (running && data.runningId !== which) void action(() => show(data.runningId!))
    else if (running)
      setNotice(tr('当前正在协作，可在输入区停止任务', 'A task is running. Stop it from the input area.'))
    else reset()
  }
  return (
    <div
      className={
        'app' + (focus ? ' focus' : '') + (collapsed ? ' collapsed' : '') + (mobileFeed ? ' show-feed' : '')
      }
    >
      <header className="topbar">
        <div className="wordmark">
          <img src="/logo.svg" alt="" />
          <strong>AIHook</strong>
          <span>Shell</span>
        </div>
        <span className="top-divider" />
        <button
          className="task-title"
          onClick={() => setView('history')}
          title={tr('打开任务历史', 'Open task history')}
        >
          <span>{task ? shortTitle(task.title) : tr('新任务', 'New task')}</span>
          <ChevronDown />
        </button>
        <div className="top-actions">
          <button
            className="flow-open"
            onClick={() => setView('workflow')}
            aria-label={tr('工作流程', 'Workflow')}
            title={tr('工作流程', 'Workflow')}
          >
            <FlowIcon size={17} />
            <span>{tr('工作流程', 'Workflow')}</span>
          </button>
          <LanguagePicker compact />
          <button
            className={'icon near-open' + (data.nearby?.active ? ' online' : '')}
            title={tr('附近通话', 'Nearby calls')}
            aria-label={tr('附近通话', 'Nearby calls')}
            onClick={() => setView('nearby')}
          >
            <PhoneCall />
          </button>
          <button
            className="machine"
            title={tr('设备互联', 'Device connections')}
            onClick={() => setView('devices')}
          >
            <MonitorSmartphone />
            <span>
              {data.session.active
                ? (data.session.clients || 0) + tr(' 个页面在线', ' pages online')
                : tr('本机', 'Local')}
            </span>
            <i className={'lamp ' + (error ? 'offline' : '')} />
          </button>
          <span className="top-divider" />
          <button className={'mode ' + mode} disabled={running} onClick={() => setView('mode')}>
            <span />
            {mode === 'demo' ? tr('演示模式', 'Demo') : tr('实时模式', 'Live')}
            <ChevronDown />
          </button>
          <button
            className="primary new-task"
            title={running ? tr('当前任务', 'Current task') : tr('新建任务', 'New task')}
            onClick={firstAction}
          >
            {running ? <Radio /> : <Plus />}
            <span>{running ? tr('当前任务', 'Current task') : tr('新建任务', 'New task')}</span>
          </button>
        </div>
      </header>
      <nav className="rail" aria-label={tr('主导航', 'Main navigation')}>
        {nav().map(([id, title, Icon]) => (
          <button
            className={(id === 'home' && !view) || id === view ? 'current' : ''}
            key={id}
            onClick={() => {
              if (id === 'home') {
                setMobileFeed(false)
                setFocus(false)
                collapse(false)
              } else setView(id)
            }}
            title={title}
          >
            <Icon />
            <span>{title}</span>
            {id === 'devices' && (data.session.active || data.nearby?.active) && <i className="lamp" />}
          </button>
        ))}
        <div className="rail-space" />
        <button className="settings-btn" title={tr('设置', 'Settings')} onClick={() => setView('settings')}>
          <Settings />
          <span>{tr('设置', 'Settings')}</span>
        </button>
        <button
          className="me"
          title={tr('本地工作区', 'Local workspace')}
          onClick={() => setView('settings')}
        >
          <span>W</span>
        </button>
      </nav>
      <main
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          onDrop(Array.from(e.dataTransfer.files))
        }}
      >
        <NetworkView
          team={team}
          task={task}
          openAgent={viewAgent}
          configure={() =>
            running
              ? setNotice(tr('任务运行中，结束后可更换成员', 'You can change members when this task ends.'))
              : setView('team')
          }
          focus={focus}
          toggleFocus={() => setFocus(!focus)}
          still={still}
        />
        {!focus && (
          <div className="composer-area">
            {(warning || error) && (
              <div className="error inline-error">
                {diagnostic(warning || error)}
                <button
                  className="icon"
                  onClick={() => {
                    warn('')
                    setError('')
                  }}
                >
                  <X />
                </button>
              </div>
            )}
            {task?.resume && <ResumeNotice task={task} open={openResume} disabled={pending || running} />}
            <div className="composer">
              {(attachments.length > 0 || skills.length > 0 || linkParent) && (
                <div className="chips">
                  {linkParent && (
                    <button onClick={() => setParent(false)}>
                      {tr('引用上次成果', 'Include previous result')} <X />
                    </button>
                  )}
                  {attachments.map((a, i) => (
                    <button key={i} onClick={() => setAttachments(attachments.filter((_, j) => j !== i))}>
                      {a.name}
                      <X />
                    </button>
                  ))}
                  {skills.map((id) => (
                    <button key={id} onClick={() => setSkills(skills.filter((s) => s !== id))}>
                      {data.skills.find((s) => s.id === id)?.name}
                      <X />
                    </button>
                  ))}
                </div>
              )}
              <textarea
                ref={input}
                rows={2}
                aria-label={tr('任务内容', 'Task prompt')}
                placeholder={
                  running
                    ? tr(
                        '正在协作，结束后可继续提问…',
                        'Working on your task. Ask a follow-up when it finishes…',
                      )
                    : mode === 'demo'
                      ? tr(
                          '描述你的任务，让多个智能体一起协作…',
                          'Describe a task for your agents to tackle together…',
                        )
                      : tr(
                          '输入任务，发送至已配置的智能体和审计员…',
                          'Enter a task for the selected agents and reviewers…',
                        )
                }
                value={draft}
                maxLength={16000}
                onChange={(e) => setDraft(e.target.value)}
                onPaste={(e) => {
                  if (e.clipboardData.files.length) {
                    e.preventDefault()
                    onDrop(Array.from(e.clipboardData.files))
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    void send()
                  }
                }}
              />
              <div className="compose-actions">
                <input
                  type="file"
                  multiple
                  hidden
                  ref={file}
                  accept="text/*,.txt,.md,.csv,.json,.yaml,.yml,.toml,.xml,.js,.ts,.jsx,.tsx,.py,.java,.kt,.rs,.go,.swift,.sql,.sh,.log,.srt,.vtt,image/png,image/jpeg,image/webp,audio/mpeg,audio/wav,audio/ogg,audio/flac,audio/aac,video/mp4,video/webm,video/quicktime"
                  onChange={(e) => {
                    load(Array.from(e.currentTarget.files || []))
                    e.currentTarget.value = ''
                  }}
                />
                <button
                  className="icon"
                  title={tr('添加图片、音视频或文本', 'Attach images, audio, video or text')}
                  onClick={() => file.current?.click()}
                >
                  <Paperclip />
                </button>
                <span className="spacer" />
                <button
                  className="input-option"
                  disabled={running}
                  onClick={() => setView('team')}
                  title={tr('选择智能体', 'Select agents')}
                >
                  <Users />
                  <span>
                    {draftTeam.length} {tr('个智能体', 'agents')}
                  </span>
                  <ChevronDown />
                </button>
                <button
                  className="input-option"
                  disabled={running}
                  onClick={() => setView('rounds')}
                  title={tr('设置审计上限', 'Set review limit')}
                >
                  <ShieldCheck />
                  <span>
                    {rounds} {tr('轮审计', rounds === 1 ? 'review' : 'reviews')}
                  </span>
                  <ChevronDown />
                </button>
                <button
                  className="input-option tools-btn"
                  onClick={() => setView('library')}
                  title={tr('MCP 工具与技能', 'MCP tools and skills')}
                >
                  <Boxes />
                  <span>{tr('工具', 'Tools')}</span>
                </button>
                <div className="rail-space" />
                <button
                  className="icon"
                  title={tr('录制语音', 'Record audio')}
                  onClick={() => setView('mic')}
                >
                  <Mic />
                </button>
                {running ? (
                  <button
                    className="send stop"
                    title={
                      data.runningId === which
                        ? tr('停止任务', 'Stop task')
                        : tr('查看运行中的任务', 'View running task')
                    }
                    onClick={() =>
                      void action(async () => {
                        if (data.runningId !== which) {
                          await show(data.runningId!)
                          return
                        }
                        await api('stop', { id: data.runningId })
                        await refresh()
                      })
                    }
                  >
                    {data.runningId === which ? <Square fill="currentColor" /> : <ArrowRight />}
                  </button>
                ) : (
                  <button
                    className="send"
                    title={tr('发送任务 (Enter)', 'Send task (Enter)')}
                    aria-label={tr('发送任务', 'Send task')}
                    onClick={() => {
                      if (!draft.trim()) {
                        input.current?.focus()
                        setNotice(tr('请输入任务内容', 'Enter a task'))
                      } else void send()
                    }}
                    disabled={pending}
                  >
                    {pending ? <Wait /> : <ArrowUp />}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
      {!focus && (
        <>
          <ActivityPanel
            task={task}
            tab={tab}
            changeTab={setTab}
            detail={(event) => {
              setDetail(event)
              setView('detail')
            }}
            replay={toggleReplay}
            replaying={replay !== null}
            collapse={() => {
              collapse(true)
              setMobileFeed(false)
            }}
            expand={() => setView('activity')}
            resume={mobileFeed && task?.resume && !pending && !running ? openResume : undefined}
            editReview={
              task?.canReviewDraft && !running && !pending
                ? () => {
                    warn('')
                    setView('editReview')
                  }
                : undefined
            }
            recheck={
              canRecheck && !pending
                ? () => {
                    setAmendment(undefined)
                    setView('recheck')
                  }
                : undefined
            }
          />
          <button
            className="open-feed soft"
            title={tr('打开协作动态', 'Open activity')}
            onClick={() => {
              collapse(false)
              setMobileFeed(true)
            }}
          >
            <PanelRightOpen />
            <span>{tr('动态', 'Activity')}</span>
          </button>
        </>
      )}
      {view && (
        <Modal
          key={view}
          view={view}
          close={() => {
            if (view === 'nearby') phone.client?.end()
            close()
          }}
          wide={['workflow', 'activity', 'team', 'detail', 'local', 'editReview'].includes(view)}
        >
          {view === 'workflow' && (
            <Workflow navigate={setView} task={task} team={team} engineering={!!data.engineeringEnabled} />
          )}
          {view === 'mode' && (
            <ModePanel mode={mode} count={liveEndpoints.length} change={changeMode} connect={connect} />
          )}
          {view === 'rounds' && (
            <RoundsPanel
              mode={mode}
              rounds={rounds}
              change={(n) => {
                setRounds(n)
                close()
              }}
            />
          )}
          {view === 'team' && (
            <TeamPanel
              team={draftTeam}
              pool={pool}
              mode={mode}
              discussion={discussion}
              connect={connect}
              save={switchTeam}
            />
          )}
          {view === 'local' && data.engineeringEnabled && <Engineering />}
          {view === 'local' && (
            <LocalScan
              open={connect}
              existing={data.endpoints.flatMap((e) =>
                e.kind === 'cli' ? [e.model] : e.kind === 'ollama' ? ['ollama:' + e.model] : [],
              )}
              register={async (item) => {
                if (item.kind === 'model') {
                  await api('endpoints', { kind: 'ollama', name: item.name.slice(0, 36), model: item.name })
                } else {
                  await api('endpoints', { kind: 'cli', name: item.name, model: item.id })
                }
                await refresh()
              }}
              ping={async (item) => {
                await api('local/ping', { id: item.id })
              }}
            />
          )}
          {view === 'accounts' && (
            <Accounts
              data={data}
              refresh={refresh}
              initialMcp={mcp}
              scan={() => setView('local')}
              library={() => setView('library')}
              start={() => {
                if (running) {
                  warn(tr('请先结束正在进行的任务', 'Stop the current task first'))
                  return
                }
                if (mode !== 'live') setDiscussion('shared')
                setMode('live')
                customize(null)
                reset(false)
                setView('team')
              }}
            />
          )}
          {view === 'devices' && (
            <div className="stack">
              <NearbyEntry room={data.nearby} open={() => setView('nearby')} />
              <Devices session={data.session} refresh={refresh} />
            </div>
          )}
          {view === 'nearby' && (
            <Nearby data={data} phone={phone} refresh={refresh} scan={() => setView('local')} />
          )}
          {view === 'library' && (
            <Library
              data={data}
              refresh={refresh}
              selected={skills}
              select={setSkills}
              connect={() => openAccounts(true)}
              attach={(name, text) => attach([{ name, text, type: 'text/plain' }])}
            />
          )}
          {view === 'mic' && <Recorder attach={(a) => attach([a])} />}
          {view === 'agent' && member && (
            <div className="stack">
              <div className="entry">
                <Logo name={member.name} size={36} />
                <div className="flex">
                  <h3>{member.name}</h3>
                  <p>{member.role}</p>
                </div>
                <span className="row">
                  <ShieldCheck size={16} />
                  {member.auditorName} {tr('审计', 'Audit')}
                </span>
              </div>
              {!running && (
                <button className="soft" onClick={() => setView('team')}>
                  {tr('调整成员与分工', 'Edit members and roles')}
                </button>
              )}
              {assistantEvents.map((e, i) => (
                <EventItem key={i} member={member} event={e} task={task} />
              ))}
              {!assistantEvents.length && (
                <p className="muted">{tr('这位成员尚未发言。', 'This member has not contributed yet.')}</p>
              )}
            </div>
          )}
          {view === 'detail' && detail && (
            <EventItem member={team.find((a) => a.id === detail.agentId)} event={detail} task={task} />
          )}
          {view === 'activity' && task && (
            <div className="stack">
              <Rich text={task.result} />
              <div className="row">
                <CopyButton text={task.result} />
                <button className="soft" onClick={() => download(task.result, task.title)}>
                  <Download />
                  {tr('导出', 'Export')}
                </button>
              </div>
            </div>
          )}
          {view === 'history' && (
            <div className="stack">
              {[...data.history, exampleHead].map((t) => (
                <div key={t.id} className="row">
                  <button
                    className={'choice flex ' + (which === t.id ? 'on' : '')}
                    onClick={() => action(() => show(t.id))}
                  >
                    <div className="flex">
                      <b>{shortTitle(t.title)}</b>
                      <p>
                        {t.id === 'example'
                          ? tr('内置示例', 'Built-in example')
                          : new Date(t.createdAt).toLocaleDateString(locale()) +
                            ' ' +
                            clock(t.createdAt)}{' '}
                        · {t.mode === 'demo' ? tr('演示', 'Demo') : tr('实时', 'Live')} ·{' '}
                        {statuses()[t.status]}
                      </p>
                      {t.usage && <p>{usageSummary(t)}</p>}
                      {t.usage?.stop && <small className="warn">{stopReason(t.usage.stop)}</small>}
                    </div>
                    {which === t.id && <Check />}
                  </button>
                  {t.id !== 'example' && t.status !== 'running' && (
                    <Remove
                      label={t.title}
                      remove={() =>
                        action(async () => {
                          await api('delete', { id: t.id })
                          if (t.id === which) reset(false)
                          await refresh()
                        })
                      }
                    />
                  )}
                </div>
              ))}
            </div>
          )}
          {view === 'settings' && (
            <div className="stack">
              <div className="row">
                <img src="/logo.svg" width="34" alt="" />
                <h3>AIHook Shell</h3>
                <small>{tr('v0.10.0 · 本地工作区', 'v0.10.0 · Local workspace')}</small>
              </div>
              <LanguagePicker />
              <button
                className="choice"
                onClick={() => {
                  try {
                    localStorage.setItem('still', still ? '0' : '1')
                  } catch {
                    /* Session only. */
                  }
                  setStill(!still)
                }}
              >
                <div className="flex">
                  <b>{tr('减少动态效果', 'Reduce motion')}</b>
                  <p>
                    {tr('暂停万花筒自转和连线动画。', 'Pause the kaleidoscope and connection animations.')}
                  </p>
                </div>
                <Tick on={still} />
              </button>
              <button className="choice" onClick={() => setView('mode')}>
                <Radio />
                <b className="flex">{tr('运行模式', 'Run mode')}</b>
                {mode === 'demo' ? tr('演示', 'Demo') : tr('实时', 'Live')}
                <ArrowRight />
              </button>
              <h3>{tr('使用提示', 'Tips')}</h3>
              <p className="muted">
                {tr(
                  '按 / 聚焦输入框，Enter 发送，Shift + Enter 换行。可拖放或粘贴图片，文本附件共限 60000 字符，媒体共限 9 MiB。支持媒体的模型才会收到原文件。',
                  'Press / to focus the prompt, Enter to send and Shift + Enter for a new line. Drop or paste images. Text is limited to 60,000 characters and media to 9 MiB. Only compatible models receive the original files.',
                )}
              </p>
              <p className="muted">
                {tr(
                  '本地服务退出时清除临时连接和 API 密钥。已保存的有效凭证可恢复对应 CLI 名称和模型绑定。仅用 Codex 和 Gemini CLI 的纯文本任务，未附带技能或附件时可跨重启恢复。恢复时会自动还原原有 CLI 连接。任务、成果、技能和评论保存在本机，可从历史和工具库删除。演示不读取附件或执行技能。',
                  'Temporary connections and keys are cleared on exit. Valid saved receipts restore CLI aliases and model bindings. Text-only Codex and Gemini CLI tasks without skills or attachments can resume across restarts. Recovery restores the original CLI connections. Tasks, results, skills and comments stay on this computer. Remove them in History or Library. Demos ignore attachments and skills.',
                )}
              </p>
              {data.receiptStore && (
                <div className="receipt-box">
                  <b>{tr('本机审计凭证', 'Local audit receipts')}</b>
                  <p>
                    {tr(
                      `已保存 ${data.receiptStore.count} 份 · 本次启动恢复 ${data.receiptStore.restored} 份`,
                      `${data.receiptStore.count} saved · ${data.receiptStore.restored} restored at startup`,
                    )}
                  </p>
                  <p className="muted">
                    {tr(
                      '清除后将不再复用已保存或本次会话的凭证，未完成的局部复核也会失去依据。任务历史保留。',
                      'Clearing removes saved and in-memory approvals. Pending change reviews will lose their base receipts. History stays available.',
                    )}
                  </p>
                  <button
                    className="soft"
                    disabled={pending || running}
                    onClick={async () => {
                      if (!confirmPurge) {
                        setConfirmPurge(true)
                        return
                      }
                      setPending(true)
                      await action(async () => {
                        await api('receipts/clear', {})
                        setConfirmPurge(false)
                        await refresh()
                      })
                      setPending(false)
                    }}
                  >
                    {confirmPurge
                      ? tr('确认清除', 'Confirm clearing')
                      : tr('清除审计凭证', 'Clear audit receipts')}
                  </button>
                  {confirmPurge && (
                    <button className="link" onClick={() => setConfirmPurge(false)}>
                      {tr('取消', 'Cancel')}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
          {view === 'resume' && (
            <ResumeConfirmation task={task} busy={running} pending={pending} submit={resume} />
          )}
          {view === 'editReview' && task && (
            <EditReview
              task={task}
              pending={pending || running}
              send={async (body) => {
                if (running || pending) return
                setPending(true)
                await action(async () => {
                  const res = await api<{ id: string }>('review-draft', body)
                  choose(res.id)
                  setTab('audit')
                  await refresh()
                })
                setPending(false)
              }}
            />
          )}
          {view === 'recheck' && (
            <div className="stack">
              {!canRecheck ? (
                <p>
                  {tr(
                    '当前暂时无法复核，请检查任务状态。',
                    'Check the task status before starting another review.',
                  )}
                </p>
              ) : missing.length ? (
                <>
                  <p>
                    {tr('请先添加与原团队同名的连接', 'Add connections matching the original team')} ·{' '}
                    {missing.join(tr('、', ', '))}
                  </p>
                  <button className="primary" onClick={() => openAccounts()}>
                    {tr('添加连接', 'Add connection')}
                  </button>
                </>
              ) : (
                <>
                  <b>{task.title}</b>
                  <p>
                    {amendment !== undefined
                      ? tr(
                          '每位审计员会收到修订稿、原任务、提案、回复、审计记录及未决意见。原记录保持不变。',
                          'Reviewers receive the revision, original task, proposals, replies, reviews and open issues. The original record stays unchanged.',
                        )
                      : tr(
                          '仅复核原合并稿，不改写正文。每位审计员会收到上次任务、原合并稿、相关提案、回复、审计记录和未决意见。',
                          'The original draft will stay unchanged. Each reviewer receives the previous task, merged draft, relevant proposals, replies, audit history and open issues.',
                        )}
                  </p>
                  {task.pending && <ReviewIssues items={task.pending} />}
                  {amendment === undefined ? (
                    <button
                      className="soft"
                      onClick={() =>
                        setAmendment(
                          task.events.findLast((e) => e.stage === 'synthesis' && e.kind === 'message')
                            ?.text ?? '',
                        )
                      }
                    >
                      {tr('按意见修订后复核', 'Edit before review')}
                    </button>
                  ) : (
                    <>
                      <textarea
                        aria-label={tr('修订稿', 'Revised draft')}
                        value={amendment}
                        rows={9}
                        maxLength={65536}
                        onChange={(e) => setAmendment(e.target.value)}
                      />
                      <button className="soft" onClick={() => setAmendment(undefined)}>
                        {tr('放弃修改，复核原稿', 'Discard edits and review original')}
                      </button>
                    </>
                  )}
                  <p className="muted">
                    {tr(
                      '按原团队名称匹配，请核对实际接收连接。最多调用 ',
                      'Connections are matched by name. Verify each recipient. Up to ',
                    )}
                    {reviewers.length}
                    {tr(' 次，可能产生费用。', ' calls. Charges may apply.')}
                  </p>
                  {reviewers.map(
                    ({ name, reviewer }) =>
                      reviewer && (
                        <div key={name} className="entry">
                          <Logo name={reviewer.name} />
                          <div className="flex">
                            <b>
                              {reviewer.name} {tr('审计', 'reviews')} {name}
                            </b>
                            <p>
                              {reviewer.url || tr('本地 CLI', 'Local CLI')} · {reviewer.model}
                            </p>
                          </div>
                        </div>
                      ),
                  )}
                  <BudgetInputs budget={reviewBudget} firstRound={reviewers.length} />
                  {hasReviewCli && <CompactCli enabled={compactReview} change={setCompactReview} />}
                  {reviewers.every(
                    ({ author, reviewer }) => supportsCompactCli(author) && supportsCompactCli(reviewer),
                  ) && <CheckpointNotice />}
                  <button
                    className="primary"
                    disabled={pending || reviewBudget.invalid || amendment?.trim() === ''}
                    onClick={recheck}
                  >
                    {pending ? <Wait /> : <ShieldCheck />}{' '}
                    {amendment !== undefined
                      ? tr('确认并复核修订稿', 'Confirm and review revision')
                      : tr('确认并复核原稿', 'Confirm and review')}
                  </button>
                </>
              )}
            </div>
          )}
          {view === 'confirm' && (
            <div className="stack">
              <p>
                {tr(
                  '任务、所选技能、可用附件及协作内容将发往下列连接。审计上限',
                  'The following connections will receive the task, selected skills, supported files and discussion. Limit of',
                )}{' '}
                {rounds}{' '}
                {tr(
                  '轮，可能产生费用。',
                  rounds === 1 ? 'review round. Charges may apply.' : 'review rounds. Charges may apply.',
                )}
              </p>
              <AuditOptions
                mode={auditMode}
                change={setAuditMode}
                members={draftTeam.length}
                rounds={rounds}
                lead={draftTeam[0]?.name}
                discussion={discussion}
                preflight={local}
                autoRepair={preflight.options.autoRepair}
                sharedCache={preflight.options.sharedCache}
                reuseAudits={preflight.options.reuseAudits}
              />
              {hasCli && <CompactCli enabled={compactCli} change={setCompactCli} />}
              {canPreflight && <PreflightOptions model={data.preflightModel} state={preflight} />}
              {local && (
                <Lessons
                  key={lessonContext}
                  context={lessonContext}
                  disabled={!!invalidOptions || pending}
                  selected={lesson}
                  select={setLesson}
                />
              )}
              {hasCli && compactCli && !local && (
                <TieredRouting enabled={tiered} change={setTiered} routes={lightRoutes} />
              )}
              <BudgetInputs budget={budget} firstRound={callLimit(auditMode, draftTeam.length, 1, local)} />
              {hasCli && recipients.every(supportsCompactCli) && !skills.length && !attachments.length && (
                <CheckpointNotice />
              )}
              {recipients.map((e) => (
                <div key={e.id} className="entry">
                  <Logo name={e.name} />
                  <div className="flex">
                    <b>{e.name}</b>
                    <p>
                      {e.url || tr('本地 CLI', 'Local CLI')} · {e.model}
                    </p>
                  </div>
                </div>
              ))}
              {task?.mode === 'live' && task.result && (
                <>
                  <button className="choice" aria-pressed={linkParent} onClick={() => setParent(!linkParent)}>
                    {tr('附上当前任务和成果作为上下文', 'Include the current task and result as context')}
                    <Tick on={linkParent} />
                  </button>
                  {linkParent && (
                    <div className="budget-options">
                      <button
                        className="choice"
                        aria-pressed={incremental}
                        onClick={() => setIncremental(!incremental)}
                      >
                        {tr('增量交接', 'Incremental handoff')}
                        <Tick on={incremental} />
                      </button>
                      <p className="muted">
                        {local && incremental && task.status === 'needs_review' && task.pending?.length
                          ? tr(
                              '本机拟稿可省略旧示例和建议，CLI 终审会收到新稿和完整未决意见（含证据）。关闭增量交接可带入旧稿正文。',
                              'Local drafting can omit old examples and suggestions. Reviewers receive the new draft and the full open issues with their evidence. Turn off incremental handoff to include the old draft.',
                            )
                          : incremental
                            ? tr(
                                '仅带入上次目标、相关正文和未决意见，省去重复历史。',
                                'Include only the previous goal, relevant draft text and open issues. Skip repeated history.',
                              )
                            : tr('带入原有上下文。', 'Include the original context.')}
                      </p>
                      <p className="muted">
                        {tr(
                          '未决意见清单也将发给以上连接。所有终审员核对通过后，带入的意见才会结清。',
                          'These connections will also receive the open issues. Carried items remain open until all final reviewers approve.',
                        )}
                      </p>
                      {task.pending && <ReviewIssues items={task.pending} />}
                    </div>
                  )}
                </>
              )}
              {!!attachments.some((a) => a.dataUrl) && (
                <p className="warn">
                  {tr(
                    '图片发送至支持图片的 API 接口，音视频仅发送至 Gemini API。其他连接只收到文件名和类型。',
                    'Compatible APIs receive images. Only the Gemini API receives audio and video. Other connections see file names and types.',
                  )}
                </p>
              )}
              {!!unsupported.length && (
                <p className="warn">
                  {tr(
                    '当前团队无法读取这些媒体的原始数据，请补充文字说明或更换连接。',
                    'These files need a compatible connection or a text description. ',
                  )}
                  {unsupported.map((a) => a.name).join(tr('、', ', '))}
                </p>
              )}
              <p className="muted">
                {tr(
                  '任一连接提示余额或可用 token 耗尽时停止任务，不切换账号。已经发出的请求仍可能计费。',
                  'The task stops if a connection reports exhausted credits or tokens. Accounts never switch automatically. Requests already sent may still incur charges.',
                )}
              </p>
              <button className="primary" disabled={pending || invalidOptions} onClick={() => send(true)}>
                {pending ? <Wait /> : <ArrowUp />}
                {tr('确认并开始协作', 'Confirm and start')}
              </button>
            </div>
          )}
          <ErrorBox error={warning} />
        </Modal>
      )}
      {phone.call && view !== 'nearby' && (
        <Modal view="nearby" close={() => phone.client?.end()}>
          <CallPanel phone={phone} />
        </Modal>
      )}
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
