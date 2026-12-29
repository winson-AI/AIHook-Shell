import { diagnostic } from './diagnostics'
import { tr, locale } from './i18n'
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
export type Scan = {
  time: number
  items: LocalItem[]
  modelState?: 'ready' | 'empty' | 'unavailable'
  modelIssue?: 'port' | 'invalid'
}
type Props = {
  existing: string[]
  register: (item: LocalItem) => Promise<void>
  open: () => void
  ping?: (item: LocalItem) => Promise<void>
}

const groups = () =>
  [
    ['cli', tr('命令行', 'CLI'), Terminal],
    ['model', tr('本地模型', 'Local models'), Cpu],
    ['app', tr('桌面应用', 'Desktop apps'), Monitor],
    ['missing', tr('未发现', 'Missing'), CircleDashed],
  ] as const
type Group = ReturnType<typeof groups>[number][0]
const statuses = () => ({
  ready: tr('启动成功', 'Ready'),
  failed: tr('启动失败', 'Failed'),
  missing: tr('未发现', 'Missing'),
  installed: tr('已安装', 'Installed'),
  running: tr('运行中', 'Running'),
})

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
    choose(groups().find(([key]) => found.some((item) => resultGroup(item) === key))?.[0] ?? 'cli')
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
              ? tr('正在读取上次扫描', 'Loading last scan')
              : busy === 'scan'
                ? tr('正在扫描本机', 'Scanning this computer')
                : scan
                  ? tr('上次扫描', 'Last scan')
                  : tr('发现本机智能体', 'Discover local agents')}
          </h3>
          {scan && <small>{new Date(scan.time).toLocaleString(locale(), { hour12: false })}</small>}
        </div>
        <button className="primary" disabled={!!busy} onClick={refresh}>
          {busy === 'scan' || busy === 'load' ? <Wait /> : <ScanLine />}
          {tr('扫描并报到', 'Scan')}
        </button>
      </div>
      <p className="muted">
        {tr(
          '检查 CLI 版本、Ollama 本地模型列表和桌面应用状态。扫描不调用模型，也不验证登录或余额。',
          'Checks CLI versions, local Ollama models and desktop apps. This scan uses no inference and does not check sign-in or account balance.',
        )}
      </p>
      <ErrorBox error={error} />
      {scan && (
        <>
          <div className="segments local-tabs" role="group" aria-label={tr('扫描类别', 'Scan categories')}>
            {groups().map(([key, name, Icon]) => (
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
                <span className="ok">
                  {ready} {tr('个启动成功', 'started')}
                </span>
                <span className={failed ? 'warn' : ''}>
                  {failed} {tr('个启动失败', 'failed')}
                </span>
                <span>{tr('展开条目查看详情', 'Expand an item for details')}</span>
              </>
            )}
            {group === 'app' && (
              <span>
                {running}{' '}
                {tr(
                  '个运行中。桌面应用仅展示状态，参与协作需另接 CLI、API 或 A2A。',
                  'running. Desktop apps show status only. To collaborate, use a CLI, API or A2A connection.',
                )}
              </span>
            )}
            {group === 'model' && (
              <span>
                {tr(
                  '扫描仅读取本机 Ollama 列表，跳过云端标签。',
                  'Lists local Ollama models and skips cloud tags.',
                )}
                {ping && tr('展开模型可单独请求报到。', 'Expand a model to check it in.')}
              </span>
            )}
            {group === 'missing' && (
              <span>
                {tr(
                  '扫描范围内没有找到这些程序。安装或更新命令路径后可重新扫描。',
                  'No matching programs found. Install them or update your command path, then rescan.',
                )}
              </span>
            )}
          </p>
          <div className="local-results" key={group}>
            {!visible.length && (
              <p className="muted">
                {group === 'model' && scan?.modelState === 'empty'
                  ? tr(
                      'Ollama 可用，但没有可用的本机模型。请下载本机模型后重新扫描。',
                      'Ollama is available, but no usable local models were found. Download a local model, then scan again.',
                    )
                  : group === 'model' && scan?.modelState === 'unavailable'
                    ? scan.modelIssue === 'invalid'
                      ? tr(
                          'Ollama 返回的模型列表格式不合法。请检查或更新 Ollama 后重新扫描。',
                          'Ollama returned an invalid model list. Check or update Ollama, then scan again.',
                        )
                      : tr(
                          '无法连接到 Ollama 本机默认端口。请启动 Ollama 并检查端口 11434 后重新扫描。',
                          'Cannot reach Ollama on its default local port. Start Ollama and check port 11434, then scan again.',
                        )
                    : tr('该类别暂无记录。', 'Nothing in this category yet.')}
              </p>
            )}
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
                  ? tr('已响应', 'Responded')
                  : model && item.status === 'failed'
                    ? tr('未响应', 'No response')
                    : statuses()[item.status]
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
                          <small>
                            {model
                              ? tr('本地模型', 'Local models')
                              : item.kind === 'cli'
                                ? 'CLI'
                                : tr('桌面应用', 'Desktop apps')}
                          </small>
                        )}
                      </span>
                      <span className={'local-status ' + item.status}>
                        {item.status === 'failed' ? (
                          <CircleAlert />
                        ) : (
                          (item.status === 'ready' || item.status === 'running') && <CircleCheck />
                        )}
                        {responding ? tr('等待响应', 'Waiting') : status}
                      </span>
                    </summary>
                    <div className="local-detail">
                      <p>{diagnostic(item.detail)}</p>
                      {item.path && <code>{item.path}</code>}
                      {model && ping && item.status !== 'missing' && (
                        <div className="local-ping">
                          <span>
                            {tr(
                              '将发送一条简短请求，加载模型可能占用较多本机内存和算力。',
                              'Sends a short prompt. Loading the model can use substantial memory and processing power.',
                            )}
                          </span>
                          <button className="soft" onClick={() => perform('ping', item)} disabled={!!busy}>
                            {responding ? <Wait /> : <Radio />}
                            {tr('报到', 'Check in')}
                          </button>
                        </div>
                      )}
                    </div>
                  </details>
                  {registered ? (
                    <span className="local-added">
                      <Check />
                      {tr('已添加', 'Added')}
                    </span>
                  ) : eligible ? (
                    <button
                      className="soft"
                      aria-label={tr('添加 ', 'Add ') + item.name}
                      onClick={() => perform('add', item)}
                      disabled={!!busy}
                    >
                      {busy === 'add' && activeId === item.id ? <Wait /> : <Plus />}
                      {tr('添加', 'Add')}
                    </button>
                  ) : item.status === 'ready' && !item.adapter ? (
                    <small>{tr('仅检测', 'Detection only')}</small>
                  ) : null}
                </div>
              )
            })}
          </div>
        </>
      )}
      <div className="local-foot">
        <small>{tr('添加后可编排实时团队。', 'Add agents to configure a live team.')}</small>
        <button className="link" onClick={open} disabled={!!busy}>
          {tr('管理连接', 'Manage connections')} <ArrowRight />
        </button>
      </div>
    </div>
  )
}
