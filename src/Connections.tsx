import { tr } from './i18n'
import { useState, type FormEvent } from 'react'
import {
  Plus,
  ScanLine,
  ChevronLeft,
  FileUp,
  Trash2,
  Terminal,
  Cable,
  PackagePlus,
  Check,
  Link,
  Play,
} from 'lucide-react'
import { type Provider, type Snapshot, type Endpoint, type Tool, api, kinds } from './model'
import { ErrorBox, getError, Logo, Tick, Wait } from './ui'
import { CopyButton } from './Activity'
type Props = { data: Snapshot; refresh: () => Promise<void> }
const defaults: Record<Provider, string> = {
  ollama: 'http://127.0.0.1:11434/api/chat',
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
  a2a: '',
  mcp: '',
  cli: '',
}
const commands = { codex: 'Codex', claude: 'Claude Code', gemini: 'Gemini CLI' }
const presets = () =>
  [
    ['Codex', 'cli', 'codex'],
    ['Claude Code', 'cli', 'claude'],
    ['Gemini CLI', 'cli', 'gemini'],
    ['OpenAI', 'openai', ''],
    ['Claude', 'anthropic', ''],
    ['Gemini', 'gemini', ''],
    ['DeepSeek', 'openai', '', 'https://api.deepseek.com'],
    ['Ollama', 'openai', '', 'http://127.0.0.1:11434/v1'],
    ['A2A', 'a2a', '0.3'],
    ['MCP', 'mcp', ''],
    [tr('OpenAI 兼容', 'OpenAI-compatible'), 'openai', '', ''],
  ] as const
export function Remove({ label, remove }: { label: string; remove: () => Promise<void> }) {
  const [confirm, setConfirm] = useState(false)
  return confirm ? (
    <button
      className="link danger"
      onBlur={() => setConfirm(false)}
      onClick={() => {
        setConfirm(false)
        void remove()
      }}
    >
      {tr('确认删除', 'Confirm removal')}
    </button>
  ) : (
    <button
      type="button"
      className="icon"
      title={tr('删除 ', 'Remove ') + label}
      onClick={() => setConfirm(true)}
    >
      <Trash2 />
    </button>
  )
}
export function Accounts({
  data,
  refresh,
  start,
  library,
  scan,
  initialMcp = false,
}: Props & { scan: () => void; start: () => void; library: () => void; initialMcp?: boolean }) {
  const [kind, setKind] = useState<Provider>(initialMcp ? 'mcp' : 'openai')
  const [edit, setEdit] = useState(initialMcp)
  const [name, setName] = useState(initialMcp ? 'MCP' : '')
  const [model, setModel] = useState('')
  const [url, setUrl] = useState('')
  const [key, setKey] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [found, setFound] = useState<Record<string, boolean>>({})
  const providers = data.endpoints.filter((e) => e.kind !== 'mcp')
  const load = (provider: Provider, service: string, model: string, address?: string) => {
    setKind(provider)
    setName(service)
    setUrl(address ?? defaults[provider])
    setModel(model)
    setKey('')
    setEdit(true)
    setError('')
  }
  const run = async (f: () => Promise<void>) => {
    setPending(true)
    setError('')
    try {
      await f()
    } catch (err) {
      setError(getError(err))
    } finally {
      setPending(false)
    }
  }
  function save(e: FormEvent) {
    e.preventDefault()
    void run(async () => {
      await api('endpoints', { kind, name, url, apiKey: key, model })
      setKey('')
      await refresh()
      setEdit(false)
    })
  }
  return (
    <div className="stack">
      {edit ? (
        <form className="stack" onSubmit={save}>
          <button
            type="button"
            className="link back"
            onClick={() => {
              setEdit(false)
              setKey('')
              setError('')
            }}
          >
            <ChevronLeft />
            {tr('所有连接', 'All connections')}
          </button>
          <div className="row">
            <Logo name={name} size={30} />
            <h3>
              {tr('添加', 'Add')} {kinds()[kind]} {tr('连接', 'connection')}
            </h3>
          </div>
          <label>
            {tr('连接名称', 'Connection name')}
            <input
              required
              maxLength={36}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={tr('为每个账号起一个名称', 'Give each account a unique name')}
            />
          </label>
          {kind === 'cli' ? (
            <>
              <label>
                {tr('命令', 'Command')}
                <select value={model} onChange={(e) => setModel(e.target.value)}>
                  {Object.entries(commands).map(([v, n]) => (
                    <option key={v} value={v}>
                      {n} · {v}
                    </option>
                  ))}
                </select>
              </label>
              <div className="row">
                <button
                  type="button"
                  className="soft"
                  disabled={pending}
                  onClick={() => run(async () => setFound(await api('cli', {})))}
                >
                  <Terminal />
                  {tr('检测本机 CLI', 'Check local CLI')}
                </button>
                {model in found && (
                  <span className={found[model] ? 'ok' : 'warn'}>
                    {found[model]
                      ? tr('命令可启动，未验证登录', 'Command started. Sign-in not verified.')
                      : tr('未找到可用命令', 'Command unavailable')}
                  </span>
                )}
              </div>
              <p className="muted">
                {tr(
                  '使用本机已有登录。任务文本通过标准输入传递，在临时目录启动受限命令。请仅使用可信的 CLI 和本机配置，检测只检查程序能否启动。',
                  'Uses your existing sign-in. A restricted command runs in a temporary folder and reads the task from standard input. Use a trusted CLI and configuration. This check only verifies startup.',
                )}
              </p>
            </>
          ) : (
            <>
              <label>
                {kind === 'a2a'
                  ? tr('JSON-RPC 接口', 'JSON-RPC endpoint')
                  : kind === 'mcp'
                    ? tr('Streamable HTTP 接口', 'Streamable HTTP endpoint')
                    : tr('API 基础地址', 'API base URL')}
                <input
                  type="url"
                  required
                  placeholder="https://…"
                  value={url}
                  onChange={(e) => {
                    setUrl(e.target.value)
                    if (key) setKey('')
                  }}
                />
              </label>
              {kind === 'a2a' ? (
                <label>
                  {tr('协议版本', 'Protocol version')}
                  <select value={model} onChange={(e) => setModel(e.target.value)}>
                    <option>0.3</option>
                    <option>1.0</option>
                  </select>
                </label>
              ) : (
                kind !== 'mcp' && (
                  <label>
                    {tr('模型 ID', 'Model ID')}
                    <input
                      required
                      maxLength={160}
                      placeholder={tr('填写服务商提供的模型名称', 'Enter the model name from your provider')}
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                    />
                  </label>
                )
              )}
              <label>
                {tr('API 密钥或令牌', 'API key or token')}
                <input
                  autoComplete="off"
                  type="password"
                  placeholder={tr(
                    '无认证的本地服务可留空',
                    'Optional for local services without authentication',
                  )}
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                />
              </label>
              <p className="muted">
                {tr(
                  '只连接可信地址。远程服务需要 HTTPS。连接和密钥仅保存在本次服务进程内，保存时不发送请求。',
                  'Use trusted endpoints. Remote services require HTTPS. Connections and keys stay in memory until the server exits. Saving sends no requests.',
                )}
              </p>
            </>
          )}
          <button className="primary" disabled={pending}>
            {pending ? <Wait /> : <Plus />}
            {tr('保存连接', 'Save connection')}
          </button>
        </form>
      ) : (
        <>
          <button onClick={scan} className="soft">
            <ScanLine />
            {tr('扫描本机智能体', 'Scan local agents')}
          </button>
          {!!data.endpoints.length && (
            <>
              <h3>
                {tr('本次会话 ·', 'This session ·')} {data.endpoints.length} {tr('个连接', 'connections')}
              </h3>
              {data.endpoints.map((e) => (
                <div className="entry" key={e.id}>
                  <Logo name={e.kind === 'mcp' ? 'MCP' : e.name} size={26} />
                  <div className="flex">
                    <b>{e.name}</b>
                    <p>
                      {kinds()[e.kind]} · {e.model || e.url}
                    </p>
                  </div>
                  {e.kind === 'mcp' && (
                    <button className="link" onClick={library}>
                      {tr('工具库', 'Library')}
                    </button>
                  )}
                  <Remove
                    label={e.name}
                    remove={() =>
                      run(async () => {
                        await api('endpoints/remove', { id: e.id })
                        await refresh()
                      })
                    }
                  />
                </div>
              ))}
              {providers.length >= 2 && (
                <button className="primary" onClick={start}>
                  <Check />
                  {tr('配置实时团队', 'Configure live team')}
                </button>
              )}
            </>
          )}
          <h3>{tr('添加智能体或工具', 'Add an agent or tool')}</h3>
          <div className="preset-grid">
            {presets().map(([label, k, m, address]) => (
              <button key={label + k} className="choice" onClick={() => load(k, label, m, address)}>
                <Logo name={label} />
                <div>
                  <b>{label}</b>
                  <p>
                    {k === 'cli'
                      ? tr('本地 CLI', 'Local CLI')
                      : k === 'mcp'
                        ? 'HTTP'
                        : k === 'a2a'
                          ? 'JSON-RPC'
                          : 'API'}
                  </p>
                </div>
              </button>
            ))}
          </div>
          <p className="muted">
            {tr(
              '可添加同一服务的多个账号。OpenClaw、Hermes、OpenCode、Pi 或 OpenHands 等需提供兼容的 API 或 A2A 接口。实时协作至少需要两个独立连接。',
              'You can add multiple accounts for one service. OpenClaw, Hermes, OpenCode, Pi and OpenHands require a compatible API or A2A endpoint. Live tasks need at least two connections.',
            )}
          </p>
        </>
      )}
      <ErrorBox error={error} />
    </div>
  )
}
export function Library({
  data,
  refresh,
  selected,
  select,
  attach,
  connect,
}: Props & {
  selected: string[]
  select: (s: string[]) => void
  attach: (name: string, text: string) => void
  connect: () => void
}) {
  const [mcp, setMcp] = useState(false)
  const [editing, edit] = useState(false)
  const [name, setName] = useState(''),
    [text, setText] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  async function run(f: () => Promise<void>) {
    setPending(true)
    setError('')
    try {
      await f()
    } catch (e) {
      setError(getError(e))
    } finally {
      setPending(false)
    }
  }
  async function importSkill(file: File) {
    if (file.size > 96000) throw Error(tr('技能最多 24000 字符', 'Skills are limited to 24,000 characters.'))
    const content = await file.text()
    setText(content)
    setName(content.match(/^name:\s*["']?([^"'\n]+)/m)?.[1] || file.name.replace(/\.md$/i, ''))
  }
  return (
    <div className="stack">
      <div className="segments">
        <button
          className={!mcp ? 'active' : ''}
          onClick={() => {
            setMcp(false)
            setError('')
          }}
        >
          {tr('Skills 技能', 'Skills')}
        </button>
        <button
          className={mcp ? 'active' : ''}
          onClick={() => {
            setMcp(true)
            setError('')
          }}
        >
          {tr('MCP 工具', 'MCP tools')}
        </button>
      </div>
      {mcp ? (
        <McpPanel
          endpoints={data.endpoints.filter((e) => e.kind === 'mcp')}
          attach={attach}
          connect={connect}
        />
      ) : editing ? (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            void run(async () => {
              const result = await api<{ id: string }>('skills', { name, text })
              await refresh()
              if (selected.length < 6) select([...selected, result.id])
              edit(false)
              setText('')
              setName('')
            })
          }}
        >
          <label className="soft file-input">
            <FileUp />
            {tr('导入 SKILL.md', 'Import SKILL.md')}
            <input
              hidden
              type="file"
              accept=".md,.txt"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void run(() => importSkill(file))
              }}
            />
          </label>
          <label>
            {tr('技能名称', 'Skill name')}
            <input required maxLength={64} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            {tr('技能说明', 'Instructions')}
            <textarea
              rows={8}
              required
              maxLength={24000}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={tr('填写角色、步骤或验收标准…', 'Describe roles, steps or acceptance criteria…')}
            />
          </label>
          <div className="row">
            <button type="button" className="soft flex" onClick={() => edit(false)}>
              {tr('返回', 'Back')}
            </button>
            <button className="primary flex" disabled={pending}>
              {tr('保存技能', 'Save skill')}
            </button>
          </div>
        </form>
      ) : (
        <>
          <p className="muted">
            {tr(
              '勾选的技能以文本指令发给实时成员和审计员，最多 6 项。技能保存在本机，不执行附带脚本。',
              'Select up to six skills. Live agents and reviewers receive the instructions as text. Skills stay local and bundled scripts never run.',
            )}
          </p>
          {data.skills.map((s) => {
            const on = selected.includes(s.id)
            return (
              <div className="row" key={s.id}>
                <button
                  className={'choice flex ' + (on ? 'on' : '')}
                  disabled={!on && selected.length >= 6}
                  onClick={() => select(on ? selected.filter((id) => id !== s.id) : [...selected, s.id])}
                >
                  <Tick on={on} />
                  <div>
                    <b>{s.name}</b>
                    <p>{s.text.slice(0, 75)}</p>
                  </div>
                </button>
                <Remove
                  label={s.name}
                  remove={() =>
                    run(async () => {
                      await api('skills/remove', { id: s.id })
                      select(selected.filter((id) => id !== s.id))
                      await refresh()
                    })
                  }
                />
              </div>
            )
          })}
          <button className="soft" onClick={() => edit(true)}>
            <PackagePlus />
            {tr('添加技能', 'Add skill')}
          </button>
        </>
      )}
      <ErrorBox error={error} />
    </div>
  )
}
function McpPanel({
  endpoints,
  attach,
  connect,
}: {
  endpoints: Endpoint[]
  attach: (name: string, text: string) => void
  connect: () => void
}) {
  const [id, setId] = useState(endpoints[0]?.id || '')
  const [list, setList] = useState<Tool[]>(),
    [name, setName] = useState('')
  const [args, setArgs] = useState('{}'),
    [result, setResult] = useState('')
  const [error, setError] = useState(''),
    [pending, setPending] = useState(false),
    [approved, setApproved] = useState(false)
  const tool = list?.find((t) => t.name === name)
  const run = async (call = false) => {
    setError('')
    setPending(true)
    setResult('')
    setApproved(false)
    try {
      if (!call) {
        const tools = await api<Tool[]>('mcp/list', { id })
        setList(tools)
        setName(tools[0]?.name || '')
      } else {
        let data
        try {
          data = JSON.parse(args)
        } catch {
          throw Error(tr('参数需要使用 JSON 对象格式', 'Arguments must be a JSON object.'))
        }
        setResult((await api<{ text: string }>('mcp/call', { id, name, arguments: data, approved })).text)
      }
    } catch (e) {
      setError(getError(e))
    } finally {
      setPending(false)
    }
  }
  return (
    <>
      <div className="row spread">
        <h3>Streamable HTTP</h3>
        <button className="link" onClick={connect}>
          <Link />
          {tr('添加 MCP 服务', 'Add MCP server')}
        </button>
      </div>
      {endpoints.length ? (
        <div className="row">
          <select
            className="flex"
            aria-label={tr('MCP 服务', 'MCP server')}
            disabled={pending}
            value={id}
            onChange={(e) => {
              setId(e.target.value)
              setList(undefined)
              setApproved(false)
              setResult('')
            }}
          >
            {endpoints.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
          <button className="soft" disabled={pending} onClick={() => run()}>
            {pending ? <Wait /> : <Cable />}
            {tr('获取工具', 'List tools')}
          </button>
        </div>
      ) : (
        <p className="muted">
          {tr(
            '连接服务后可以查看工具、检查参数并调用。可把返回的文本添加为任务附件。',
            'Connect a server to inspect and run tools. You can attach text results to your task.',
          )}
        </p>
      )}
      {list && !list.length && <p>{tr('该服务暂无工具。', 'This server has no tools.')}</p>}
      {tool && (
        <>
          <select
            disabled={pending}
            aria-label={tr('工具', 'Tools')}
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              setApproved(false)
              setResult('')
              setArgs('{}')
            }}
          >
            {list?.map((t) => (
              <option key={t.name}>{t.name}</option>
            ))}
          </select>
          <p className="muted">{tool.description}</p>
          <details>
            <summary>{tr('参数格式', 'Parameter schema')}</summary>
            <pre>{JSON.stringify(tool.inputSchema, null, 2)}</pre>
          </details>
          <label>
            {tr('调用参数', 'Arguments')}
            <textarea
              disabled={pending}
              rows={3}
              value={args}
              onChange={(e) => {
                setArgs(e.target.value)
                setApproved(false)
              }}
            />
          </label>
          <label className="row">
            <input
              type="checkbox"
              disabled={pending}
              checked={approved}
              onChange={(e) => setApproved(e.target.checked)}
            />
            {tr(
              '已核对服务、参数及潜在写入操作，同意执行一次',
              'I reviewed the server, arguments and possible changes. Run this tool once.',
            )}
          </label>
          <button className="primary" disabled={!approved || pending} onClick={() => run(true)}>
            <Play />
            {tr('执行工具', 'Run tool')}
          </button>
        </>
      )}
      {result && (
        <>
          <pre>{result}</pre>
          <div className="row">
            <CopyButton text={result} />
            <button className="soft" onClick={() => attach(name + '.txt', result)}>
              {tr('附加到任务', 'Attach to task')}
            </button>
          </div>
        </>
      )}
      <ErrorBox error={error} />
    </>
  )
}
