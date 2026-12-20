import { useEffect, useState } from 'react'
import {
  ArrowRight,
  Check,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  CircleAlert,
  Cpu,
  Monitor,
  Plus,
  Radio,
  ScanLine,
  Terminal,
} from 'lucide-react'
import { api } from './model'
import { ErrorBox, getError, Logo, Wait } from './ui'
import './local-scan.css'

export type LocalItem = {
  id: string
  name: string
  kind: 'cli' | 'app' | 'model'
  status: 'ready' | 'failed' | 'missing' | 'installed' | 'running'
  version?: string
  detail: string
  adapter: boolean
  path?: string
}
export type Scan = { time: number; items: LocalItem[] }
type Props = {
  existing: string[]
  register: (item: LocalItem) => Promise<void>
  open: () => void
  ping?: (item: LocalItem) => Promise<void>
}

const groups = [
  ['cli', '命令行', Terminal],
  ['model', '本地模型', Cpu],
  ['app', '桌面应用', Monitor],
  ['missing', '未发现', CircleDashed],
] as const
type Group = (typeof groups)[number][0]
const statuses = {
  ready: '启动成功',
  failed: '启动失败',
  missing: '未发现',
  installed: '已安装',
  running: '运行中',
}

function resultGroup(item: LocalItem): Group {
  return item.status === 'missing' ? 'missing' : item.kind
}

export default function LocalScan({ existing, register, open, ping }: Props) {
  const [scan, setScan] = useState<Scan | null>(null)
  const [group, choose] = useState<Group>('cli')
  const [busy, setBusy] = useState<'load' | 'scan' | 'add' | 'ping' | null>('load')
  const [activeId, setActiveId] = useState('')
  const [error, setError] = useState('')

  const items = scan?.items ?? []
  const cli = items.filter((item) => resultGroup(item) === 'cli')
  const apps = items.filter((item) => resultGroup(item) === 'app')
  const failed = cli.filter((item) => item.status === 'failed').length
  const ready = cli.filter((item) => item.status === 'ready').length
  const running = apps.filter((item) => item.status === 'running').length
  const visible = items.filter((item) => resultGroup(item) === group)

  function show(result: Scan | null) {
    setScan(result)
    const found = result?.items ?? []
    choose(groups.find(([key]) => found.some((item) => resultGroup(item) === key))?.[0] ?? 'cli')
  }

  useEffect(() => {
    const controller = new AbortController()
    api<Scan | null>('local', undefined, controller.signal)
      .then(show)
      .catch((err) => {
        if (!controller.signal.aborted) setError(getError(err))
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(null)
      })
    return () => controller.abort()
  }, [])

  async function refresh() {
    setError('')
    setBusy('scan')
    try {
      show(await api<Scan>('local/scan', {}))
    } catch (err) {
      setError(getError(err))
    } finally {
      setBusy(null)
    }
  }

  async function perform(action: 'add' | 'ping', item: LocalItem) {
    setError('')
    setBusy(action)
    setActiveId(item.id)
    try {
      if (action === 'add') await register(item)
      else if (ping) {
        try {
          await ping(item)
        } finally {
          setScan(await api<Scan | null>('local'))
        }
      }
    } catch (err) {
      setError(getError(err))
    } finally {
      setActiveId('')
      setBusy(null)
    }
  }

  return (
    <div className="local-scan stack">
      <div className="local-top">
        <div aria-live="polite">
          <h3>
            {busy === 'load'
              ? '正在读取上次扫描'
              : busy === 'scan'
                ? '正在扫描本机'
                : scan
                  ? '上次扫描'
                  : '发现本机智能体'}
          </h3>
          {scan && <small>{new Date(scan.time).toLocaleString('zh-CN', { hour12: false })}</small>}
        </div>
        <button className="primary" disabled={!!busy} onClick={refresh}>
          {busy === 'scan' || busy === 'load' ? <Wait /> : <ScanLine />}
          扫描并报到
        </button>
      </div>
      <p className="muted">
        检查 CLI 版本、Ollama 本地模型列表和桌面应用状态。扫描不调用模型，也不验证登录或余额。
      </p>
      <ErrorBox error={error} />
      {scan && (
        <>
          <div className="segments local-tabs" role="group" aria-label="扫描类别">
            {groups.map(([key, name, Icon]) => (
              <button
                key={key}
                className={group === key ? 'active' : ''}
                aria-pressed={group === key}
                onClick={() => choose(key)}
              >
                <Icon />
                {name} {items.filter((item) => resultGroup(item) === key).length}
              </button>
            ))}
          </div>
          <p className="local-summary" aria-live="polite">
            {group === 'cli' && (
              <>
                <span className="ok">{ready} 个启动成功</span>
                <span className={failed ? 'warn' : ''}>{failed} 个启动失败</span>
                <span>展开条目查看详情</span>
              </>
            )}
            {group === 'app' && (
              <span>{running} 个运行中。桌面应用仅展示状态，参与协作需另接 CLI、API 或 A2A。</span>
            )}
            {group === 'model' && (
              <span>扫描仅读取本机 Ollama 列表，跳过云端标签。{ping && '展开模型可单独请求报到。'}</span>
            )}
            {group === 'missing' && <span>扫描范围内没有找到这些程序。安装或更新命令路径后可重新扫描。</span>}
          </p>
          <div className="local-results" key={group}>
            {!visible.length && <p className="muted">该类别暂无记录。</p>}
            {visible.map((item) => {
              const model = item.kind === 'model'
              const registered = item.kind !== 'app' && existing.includes(item.id)
              const eligible =
                item.kind !== 'app' &&
                item.adapter &&
                (item.status === 'ready' || (model && item.status === 'installed'))
              const responding = busy === 'ping' && activeId === item.id
              const status =
                model && item.status === 'ready'
                  ? '已响应'
                  : model && item.status === 'failed'
                    ? '未响应'
                    : statuses[item.status]
              return (
                <div className="local-row" key={item.kind + item.id}>
                  <details>
                    <summary>
                      <ChevronRight className="local-chevron" />
                      <Logo name={model ? 'Ollama' : item.name} size={26} />
                      <span className="local-name">
                        <b>{item.name}</b>
                        {item.version && <small>{item.version}</small>}
                        {item.status === 'missing' && (
                          <small>{model ? '本地模型' : item.kind === 'cli' ? 'CLI' : '桌面应用'}</small>
                        )}
                      </span>
                      <span className={'local-status ' + item.status}>
                        {item.status === 'failed' ? (
                          <CircleAlert />
                        ) : (
                          (item.status === 'ready' || item.status === 'running') && <CircleCheck />
                        )}
                        {responding ? '等待响应' : status}
                      </span>
                    </summary>
                    <div className="local-detail">
                      <p>{item.detail}</p>
                      {item.path && <code>{item.path}</code>}
                      {model && ping && item.status !== 'missing' && (
                        <div className="local-ping">
                          <span>将发送一条简短请求，加载模型可能占用较多本机内存和算力。</span>
                          <button className="soft" onClick={() => perform('ping', item)} disabled={!!busy}>
                            {responding ? <Wait /> : <Radio />}报到
                          </button>
                        </div>
                      )}
                    </div>
                  </details>
                  {registered ? (
                    <span className="local-added">
                      <Check />
                      已添加
                    </span>
                  ) : eligible ? (
                    <button
                      className="soft"
                      aria-label={'添加 ' + item.name}
                      onClick={() => perform('add', item)}
                      disabled={!!busy}
                    >
                      {busy === 'add' && activeId === item.id ? <Wait /> : <Plus />}添加
                    </button>
                  ) : item.status === 'ready' && !item.adapter ? (
                    <small>仅检测</small>
                  ) : null}
                </div>
              )
            })}
          </div>
        </>
      )}
      <div className="local-foot">
        <small>添加后可编排实时团队。</small>
        <button className="link" onClick={open} disabled={!!busy}>
          管理连接 <ArrowRight />
        </button>
      </div>
    </div>
  )
}
