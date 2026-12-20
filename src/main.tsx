import { useState, useRef, useEffect, useCallback } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowUp,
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
  demoTeam,
  demoAgents,
  teamFor,
  download,
  type Task,
  type Snapshot,
  type Mode,
  type View,
  type Agent,
  type Log,
  type Attachment,
} from './model'
import { example } from './example'
import { Modal, Logo, getError, Wait, Tick, ErrorBox } from './ui'
import { ActivityPanel, CopyButton, Rich, EventItem, type Tab } from './Activity'
import { TeamPanel, ModePanel, RoundsPanel } from './Team'
import { Accounts, Library, Remove } from './Connections'
import NetworkView from './Network'
import LocalScan from './LocalScan'
import Devices from './Devices'
import Nearby, { CallPanel, NearbyEntry } from './Nearby'
import { useNearby } from './useNearby'
import { Recorder, readFiles, validateAttachments } from './Media'
import './style.css'

const blank: Snapshot = { endpoints: [], skills: [], session: { active: false }, history: [], task: null }
const nav = [
  ['home', '工作台', LayoutDashboard],
  ['accounts', '智能体', Bot],
  ['library', '工具库', Blocks],
  ['devices', '设备', MonitorSmartphone],
  ['history', '历史', History],
] as const
// Older history entries use a fixed-length excerpt. Prefer a complete
// sentence, otherwise mark the cut instead of showing a partial value.
function shortTitle(title: string) {
  if (title.length < 36) return title
  const first = title.split(/[。！？]/, 1)[0]
  return first.length >= 8 && first.length < 36 ? first : title.replace(/[0-9.]+$/, '') + '…'
}
const exampleHead = { ...example, createdAt: 0 }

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
  const [still, setStill] = useState(localStorage.getItem('still') === '1')
  const [tab, setTab] = useState<Tab>('feed')
  const [agentId, setAgent] = useState('')
  const [detail, setDetail] = useState<Log>()
  const [replay, setReplay] = useState<number | null>(null)
  const [draft, setDraft] = useState('')
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [skills, setSkills] = useState<string[]>([])
  const [rounds, setRounds] = useState(2)
  const [custom, customize] = useState<Agent[] | null>(null)
  const [linkParent, setParent] = useState(false)
  const [mcp, setMcp] = useState(false)
  const [pending, setPending] = useState(false)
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
  const recipients = data.endpoints.filter((e) =>
    draftTeam.some((a) => a.id === e.id || a.auditorId === e.id),
  )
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
      return
    }
    const state = await api<Snapshot>('state?id=' + encodeURIComponent(id))
    if (!state.task) return
    ++request.current
    setData(state)
    choose(id)
    setMode(state.task.mode)
    setRounds(state.task.maxRounds)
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
    setPending(true)
    await action(async () => {
      const res = await api<{ id: string }>('tasks', {
        mode,
        participants: draftTeam,
        prompt: draft,
        attachments,
        skillIds: skills,
        maxRounds: rounds,
        parentId: linkParent ? task?.id : undefined,
      })
      choose(res.id)
      setDraft('')
      setAttachments([])
      collapse(false)
      await refresh()
    })
    setPending(false)
  }
  const toggleReplay = () => {
    setReplay(replay === null ? 0 : null)
    setTab('feed')
  }
  const switchTeam = (next: Agent[]) => {
    customize(next)
    reset(false)
    setNotice('已更新团队编排')
  }
  const connect = () => openAccounts()
  const assistantEvents = task?.events.filter((e) => e.agentId === agentId) || []
  const onDrop = (files: File[]) => {
    if (!running && !pending) load(files)
  }
  const firstAction = () => {
    if (running && data.runningId !== which) void action(() => show(data.runningId!))
    else if (running) setNotice('当前正在协作，可在输入区停止任务')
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
        <button className="task-title" onClick={() => setView('history')} title="打开任务历史">
          <span>{task ? shortTitle(task.title) : '新任务'}</span>
          <ChevronDown />
        </button>
        <div className="top-actions">
          <button
            className={'icon near-open' + (data.nearby?.active ? ' online' : '')}
            title="附近通话"
            aria-label="附近通话"
            onClick={() => setView('nearby')}
          >
            <PhoneCall />
          </button>
          <button className="machine" title="设备互联" onClick={() => setView('devices')}>
            <MonitorSmartphone />
            <span>{data.session.active ? (data.session.clients || 0) + ' 个页面在线' : '本机'}</span>
            <i className={'lamp ' + (error ? 'offline' : '')} />
          </button>
          <span className="top-divider" />
          <button className={'mode ' + mode} disabled={running} onClick={() => setView('mode')}>
            <span />
            {mode === 'demo' ? '演示模式' : '实时模式'}
            <ChevronDown />
          </button>
          <button
            className="primary new-task"
            title={running ? '当前任务' : '新建任务'}
            onClick={firstAction}
          >
            {running ? <Radio /> : <Plus />}
            <span>{running ? '当前任务' : '新建任务'}</span>
          </button>
        </div>
      </header>
      <nav className="rail" aria-label="主导航">
        {nav.map(([id, title, Icon]) => (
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
        <button className="settings-btn" title="设置" onClick={() => setView('settings')}>
          <Settings />
          <span>设置</span>
        </button>
        <button className="me" title="本地工作区" onClick={() => setView('settings')}>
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
          configure={() => (running ? setNotice('任务运行中，结束后可更换成员') : setView('team'))}
          focus={focus}
          toggleFocus={() => setFocus(!focus)}
          still={still}
        />
        {!focus && (
          <div className="composer-area">
            {(warning || error) && (
              <div className="error inline-error">
                {warning || error}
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
            <div className="composer">
              {(attachments.length > 0 || skills.length > 0 || linkParent) && (
                <div className="chips">
                  {linkParent && (
                    <button onClick={() => setParent(false)}>
                      引用上次成果 <X />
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
                aria-label="任务内容"
                placeholder={
                  running
                    ? '正在协作，结束后可继续提问…'
                    : mode === 'demo'
                      ? '描述你的任务，让多个智能体一起协作…'
                      : '输入任务，发送至已配置的智能体和审计员…'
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
                <button className="icon" title="添加图片、音视频或文本" onClick={() => file.current?.click()}>
                  <Paperclip />
                </button>
                <span className="spacer" />
                <button
                  className="input-option"
                  disabled={running}
                  onClick={() => setView('team')}
                  title="选择智能体"
                >
                  <Users />
                  <span>{draftTeam.length} 个智能体</span>
                  <ChevronDown />
                </button>
                <button
                  className="input-option"
                  disabled={running}
                  onClick={() => setView('rounds')}
                  title="设置审计上限"
                >
                  <ShieldCheck />
                  <span>{rounds} 轮审计</span>
                  <ChevronDown />
                </button>
                <button
                  className="input-option tools-btn"
                  onClick={() => setView('library')}
                  title="MCP 工具与技能"
                >
                  <Boxes />
                  <span>工具</span>
                </button>
                <div className="rail-space" />
                <button className="icon" title="录制语音" onClick={() => setView('mic')}>
                  <Mic />
                </button>
                {running ? (
                  <button
                    className="send stop"
                    title={data.runningId === which ? '停止任务' : '查看运行中的任务'}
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
                    title="发送任务 (Enter)"
                    aria-label="发送任务"
                    onClick={() => {
                      if (!draft.trim()) {
                        input.current?.focus()
                        setNotice('请输入任务内容')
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
          />
          <button
            className="open-feed soft"
            title="打开协作动态"
            onClick={() => {
              collapse(false)
              setMobileFeed(true)
            }}
          >
            <PanelRightOpen />
            <span>动态</span>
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
          wide={['activity', 'team', 'detail', 'local'].includes(view)}
        >
          {view === 'mode' && (
            <ModePanel mode={mode} count={liveEndpoints.length} change={changeMode} connect={connect} />
          )}
          {view === 'rounds' && (
            <RoundsPanel
              rounds={rounds}
              change={(n) => {
                setRounds(n)
                close()
              }}
            />
          )}
          {view === 'team' && (
            <TeamPanel team={draftTeam} pool={pool} mode={mode} connect={connect} save={switchTeam} />
          )}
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
                  warn('请先结束正在进行的任务')
                  return
                }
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
                  {member.auditorName} 审计
                </span>
              </div>
              {!running && (
                <button className="soft" onClick={() => setView('team')}>
                  调整成员与分工
                </button>
              )}
              {assistantEvents.map((e, i) => (
                <EventItem key={i} member={member} event={e} />
              ))}
              {!assistantEvents.length && <p className="muted">这位成员尚未发言。</p>}
            </div>
          )}
          {view === 'detail' && detail && (
            <EventItem member={team.find((a) => a.id === detail.agentId)} event={detail} />
          )}
          {view === 'activity' && task && (
            <div className="stack">
              <Rich text={task.result} />
              <div className="row">
                <CopyButton text={task.result} />
                <button className="soft" onClick={() => download(task.result, task.title)}>
                  <Download />
                  导出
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
                          ? '内置示例'
                          : new Date(t.createdAt).toLocaleDateString() + ' ' + clock(t.createdAt)}{' '}
                        · {t.mode === 'demo' ? '演示' : '实时'} · {statuses[t.status]}
                      </p>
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
                <small>v0.4.0 · 本地工作区</small>
              </div>
              <button
                className="choice"
                onClick={() => {
                  localStorage.setItem('still', still ? '0' : '1')
                  setStill(!still)
                }}
              >
                <div className="flex">
                  <b>减少动态效果</b>
                  <p>暂停万花筒自转和连线动画。</p>
                </div>
                <Tick on={still} />
              </button>
              <button className="choice" onClick={() => setView('mode')}>
                <Radio />
                <b className="flex">运行模式</b>
                {mode === 'demo' ? '演示' : '实时'}
                <ArrowRight />
              </button>
              <h3>使用提示</h3>
              <p className="muted">
                按 / 聚焦输入框，Enter 发送，Shift + Enter 换行。可拖放或粘贴图片，文本附件共限 60000
                字符，媒体共限 9 MiB。支持媒体的模型才会收到原文件。
              </p>
              <p className="muted">
                连接和密钥随本地服务退出而清除。任务内容、成果、技能和评论保存在本机 .aihook
                目录，可从历史和工具库中删除。演示采用脚本，不读取附件或执行技能。
              </p>
            </div>
          )}
          {view === 'confirm' && (
            <div className="stack">
              <p>
                任务、所选技能、可用附件及协作内容将发往下列连接。审计上限 {rounds} 轮，整个流程最多发起{' '}
                {(draftTeam.length * 4 + 1) * rounds} 次智能体调用，可能产生费用。
              </p>
              {recipients.map((e) => (
                <div key={e.id} className="entry">
                  <Logo name={e.name} />
                  <div className="flex">
                    <b>{e.name}</b>
                    <p>
                      {e.url || '本地 CLI'} · {e.model}
                    </p>
                  </div>
                </div>
              ))}
              {task?.mode === 'live' && task.result && (
                <button className="choice" onClick={() => setParent(!linkParent)}>
                  <Tick on={linkParent} />
                  附上当前任务和成果作为上下文
                </button>
              )}
              {!!attachments.some((a) => a.dataUrl) && (
                <p className="warn">
                  图片发送至支持图片的 API 接口，音视频仅发送至 Gemini API。其他连接只收到文件名和类型。
                </p>
              )}
              {!!unsupported.length && (
                <p className="warn">
                  当前团队无法读取这些媒体的原始数据，请补充文字说明或更换连接。
                  {unsupported.map((a) => a.name).join('、')}
                </p>
              )}
              <p className="muted">
                任一连接提示余额或可用 token 耗尽时停止任务，不切换账号。已经发出的请求仍可能计费。
              </p>
              <button className="primary" disabled={pending} onClick={() => send(true)}>
                {pending ? <Wait /> : <ArrowUp />}确认并开始协作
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
