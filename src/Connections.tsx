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
const presets = [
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
  ['OpenAI 兼容', 'openai', '', ''],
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
      确认删除
    </button>
  ) : (
    <button type="button" className="icon" title={'删除 ' + label} onClick={() => setConfirm(true)}>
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
            所有连接
          </button>
          <div className="row">
            <Logo name={name} size={30} />
            <h3>添加 {kinds[kind]} 连接</h3>
          </div>
          <label>
            连接名称
            <input
              required
              maxLength={36}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="为每个账号起一个名称"
            />
          </label>
          {kind === 'cli' ? (
            <>
              <label>
                命令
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
                  检测本机 CLI
                </button>
                {model in found && (
                  <span className={found[model] ? 'ok' : 'warn'}>
                    {found[model] ? '命令可启动，未验证登录' : '未找到可用命令'}
                  </span>
                )}
              </div>
              <p className="muted">
                使用本机已有登录。任务文本通过标准输入传递，在临时目录启动受限命令。请仅使用可信的 CLI
                和本机配置，检测只检查程序能否启动。
              </p>
            </>
          ) : (
            <>
              <label>
                {kind === 'a2a' ? 'JSON-RPC 接口' : kind === 'mcp' ? 'Streamable HTTP 接口' : 'API 基础地址'}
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
                  协议版本
                  <select value={model} onChange={(e) => setModel(e.target.value)}>
                    <option>0.3</option>
                    <option>1.0</option>
                  </select>
                </label>
              ) : (
                kind !== 'mcp' && (
                  <label>
                    模型 ID
                    <input
                      required
                      maxLength={160}
                      placeholder="填写服务商提供的模型名称"
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                    />
                  </label>
                )
              )}
              <label>
                API 密钥或令牌
                <input
                  autoComplete="off"
                  type="password"
                  placeholder="无认证的本地服务可留空"
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                />
              </label>
              <p className="muted">
                只连接可信地址。远程服务需要 HTTPS。连接和密钥仅保存在本次服务进程内，保存时不发送请求。
              </p>
            </>
          )}
          <button className="primary" disabled={pending}>
            {pending ? <Wait /> : <Plus />}保存连接
          </button>
        </form>
      ) : (
        <>
          <button onClick={scan} className="soft">
            <ScanLine />
            扫描本机智能体
          </button>
          {!!data.endpoints.length && (
            <>
              <h3>本次会话 · {data.endpoints.length} 个连接</h3>
              {data.endpoints.map((e) => (
                <div className="entry" key={e.id}>
                  <Logo name={e.kind === 'mcp' ? 'MCP' : e.name} size={26} />
                  <div className="flex">
                    <b>{e.name}</b>
                    <p>
                      {kinds[e.kind]} · {e.model || e.url}
                    </p>
                  </div>
                  {e.kind === 'mcp' && (
                    <button className="link" onClick={library}>
                      工具库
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
                  配置实时团队
                </button>
              )}
            </>
          )}
          <h3>添加智能体或工具</h3>
          <div className="preset-grid">
            {presets.map(([label, k, m, address]) => (
              <button key={label + k} className="choice" onClick={() => load(k, label, m, address)}>
                <Logo name={label} />
                <div>
                  <b>{label}</b>
                  <p>{k === 'cli' ? '本地 CLI' : k === 'mcp' ? 'HTTP' : k === 'a2a' ? 'JSON-RPC' : 'API'}</p>
                </div>
              </button>
            ))}
          </div>
          <p className="muted">
            可添加同一服务的多个账号。OpenClaw、Hermes、OpenCode、Pi 或 OpenHands 等需提供兼容的 API 或 A2A
            接口。实时协作至少需要两个独立连接。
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
    if (file.size > 96000) throw Error('技能最多 24000 字符')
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
          Skills 技能
        </button>
        <button
          className={mcp ? 'active' : ''}
          onClick={() => {
            setMcp(true)
            setError('')
          }}
        >
          MCP 工具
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
            导入 SKILL.md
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
            技能名称
            <input required maxLength={64} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            技能说明
            <textarea
              rows={8}
              required
              maxLength={24000}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="填写角色、步骤或验收标准…"
            />
          </label>
          <div className="row">
            <button type="button" className="soft flex" onClick={() => edit(false)}>
              返回
            </button>
            <button className="primary flex" disabled={pending}>
              保存技能
            </button>
          </div>
        </form>
      ) : (
        <>
          <p className="muted">
            勾选的技能以文本指令发给实时成员和审计员，最多 6 项。技能保存在本机，不执行附带脚本。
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
            添加技能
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
          throw Error('参数需要使用 JSON 对象格式')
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
          添加 MCP 服务
        </button>
      </div>
      {endpoints.length ? (
        <div className="row">
          <select
            className="flex"
            aria-label="MCP 服务"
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
            {pending ? <Wait /> : <Cable />}获取工具
          </button>
        </div>
      ) : (
        <p className="muted">连接服务后可以查看工具、检查参数并调用。可把返回的文本添加为任务附件。</p>
      )}
      {list && !list.length && <p>该服务暂无工具。</p>}
      {tool && (
        <>
          <select
            disabled={pending}
            aria-label="工具"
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
            <summary>参数格式</summary>
            <pre>{JSON.stringify(tool.inputSchema, null, 2)}</pre>
          </details>
          <label>
            调用参数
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
            已核对服务、参数及潜在写入操作，同意执行一次
          </label>
          <button className="primary" disabled={!approved || pending} onClick={() => run(true)}>
            <Play />
            执行工具
          </button>
        </>
      )}
      {result && (
        <>
          <pre>{result}</pre>
          <div className="row">
            <CopyButton text={result} />
            <button className="soft" onClick={() => attach(name + '.txt', result)}>
              附加到任务
            </button>
          </div>
        </>
      )}
      <ErrorBox error={error} />
    </>
  )
}
