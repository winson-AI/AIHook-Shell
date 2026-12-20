import { useEffect, useState } from 'react'
import {
  Cable,
  Check,
  Clock3,
  Copy,
  Laptop,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  Smartphone,
  Square,
  Watch,
  Wifi,
} from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { api, type Equipment, type Session } from './model'
import { ErrorBox, getError, Wait } from './ui'
import './devices.css'

const statusNames: Record<string, string> = {
  device: '可连接',
  unauthorized: '请在设备上授权 USB 调试',
  offline: '设备离线，请重新连接',
  no_permissions: '没有 USB 访问权限',
  detected: '已识别，请使用局域网共享',
}

export function Countdown({ expiresAt }: { expiresAt: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const left = Math.max(0, Math.ceil((expiresAt - now) / 1000))
  return (
    <span>
      <Clock3 size={14} />
      {left ? '剩余 ' + Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') : '已到期'}
    </span>
  )
}

function Pairing({ session }: { session: Session }) {
  const [copy, setCopy] = useState<'ready' | 'copied' | 'manual'>('ready')
  const wireless = session.transport === 'lan'
  useEffect(() => {
    if (copy !== 'copied') return
    const timer = setTimeout(() => setCopy('ready'), 2200)
    return () => clearTimeout(timer)
  }, [copy])
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(session.url!)
      setCopy('copied')
    } catch {
      setCopy('manual')
    }
  }
  return (
    <div className="device-pairing">
      <div className="device-live">
        <span>
          <i />
          {wireless ? '局域网' : 'USB'}共享中 · {session.clients ?? 0} 个页面在线
        </span>
        {session.expiresAt && <Countdown expiresAt={session.expiresAt} />}
      </div>
      <QRCodeSVG
        className="device-code"
        value={session.url!}
        size={190}
        marginSize={4}
        level="M"
        fgColor="#131424"
        title="进度页配对二维码"
      />
      <h3>{wireless ? '用同一局域网内的设备扫码' : '用已连接的 Android 设备扫码'}</h3>
      <p>{wireless ? '请在浏览器中打开链接，勿向他人转发。' : '请保持数据线连接，用手机浏览器打开链接。'}</p>
      {copy === 'manual' ? (
        <input
          readOnly
          autoFocus
          aria-label="请手动复制配对链接"
          value={session.url}
          onFocus={(e) => e.currentTarget.select()}
        />
      ) : (
        <button className="soft" type="button" onClick={copyLink}>
          {copy === 'copied' ? <Check size={15} /> : <Copy size={15} />}
          {copy === 'copied' ? '已复制' : '复制配对链接'}
        </button>
      )}
    </div>
  )
}

export default function Devices({ session, refresh }: { session: Session; refresh: () => Promise<void> }) {
  const [tab, setTab] = useState(session.transport ?? 'lan')
  const [list, setList] = useState<Equipment[] | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const active = session.active && !!session.url
  const wireless = (active ? session.transport : tab) === 'lan'
  async function perform(action: 'scan' | 'start' | 'stop', serial?: string) {
    setBusy(serial ?? action)
    setError('')
    try {
      if (action === 'scan') setList(await api<Equipment[]>('devices/scan', {}))
      else {
        await api<Session>('devices/' + action, action === 'start' ? { transport: tab, serial } : {})
        await refresh()
      }
    } catch (err) {
      setError(getError(err))
    } finally {
      setBusy('')
    }
  }
  return (
    <div className="device-panel">
      {active ? (
        <Pairing key={session.url} session={session} />
      ) : (
        <>
          <div className="device-tabs" role="group" aria-label="连接方式">
            {(['lan', 'usb'] as const).map((type) => (
              <button
                key={type}
                type="button"
                aria-pressed={tab === type}
                disabled={!!busy}
                onClick={() => {
                  setTab(type)
                  setError('')
                }}
              >
                {type === 'lan' ? (
                  <>
                    <Wifi size={16} />
                    局域网
                  </>
                ) : (
                  <>
                    <Cable size={16} />
                    USB 数据线
                  </>
                )}
              </button>
            ))}
          </div>
          <div className="device-intro">
            <div className="device-diagram" aria-hidden="true">
              <Laptop />
              <i />
              {wireless ? <Wifi /> : <Cable />}
              <i />
              <Smartphone />
              {wireless && <Watch />}
            </div>
            <h3>{wireless ? '扫码，在其他设备上跟进任务' : '用数据线连接手机和电脑'}</h3>
            <p>
              {wireless
                ? '在同一可信网络下使用手机、平板或电脑浏览器。'
                : 'Android 需授权 USB 调试，电脑需安装 adb。iOS 仅支持识别。'}
            </p>
          </div>
          {!wireless && list && (
            <div className="device-results" aria-live="polite">
              {!list.length && <p>未发现 USB 设备。请检查数据线、设备授权和连接工具。</p>}
              {list.map((item) => {
                const ready = item.kind === 'android' && item.status === 'device'
                return (
                  <div key={item.id} className="device-item">
                    <Smartphone size={20} />
                    <div>
                      <b>
                        {item.name}
                        {list.filter((d) => d.name === item.name).length > 1 ? ' · ' + item.id.slice(-4) : ''}
                      </b>
                      <p>{statusNames[item.status] || '暂不可用'}</p>
                    </div>
                    {ready && (
                      <button
                        className="primary"
                        type="button"
                        disabled={!!busy}
                        onClick={() => perform('start', item.id)}
                      >
                        {busy === item.id ? <Wait /> : <Cable size={15} />}连接
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}
      <div className="device-note">
        <ShieldCheck size={17} />
        <p>
          仅共享最近提交任务的标题（取自提示词前 36
          字）、成员名和状态。接收端可留言。首页示例、其余提示词、日志和附件不会共享。
          {wireless ? ' 局域网使用明文 HTTP。' : ''} 链接 15 分钟有效。
        </p>
      </div>
      <ErrorBox error={error} />
      {active ? (
        <button
          type="button"
          className="soft device-action"
          disabled={!!busy}
          onClick={() => perform('stop')}
        >
          {busy ? <Wait /> : <Square size={14} />}停止共享
        </button>
      ) : wireless ? (
        <button
          type="button"
          className="primary device-action"
          disabled={!!busy}
          onClick={() => perform('start')}
        >
          {busy ? <Wait /> : <Wifi size={16} />}开启局域网共享
        </button>
      ) : (
        <button
          type="button"
          className={(list ? 'soft' : 'primary') + ' device-action'}
          disabled={!!busy}
          onClick={() => perform('scan')}
        >
          {busy === 'scan' ? <Wait /> : list ? <RefreshCw size={16} /> : <ScanLine size={16} />}
          {list ? '重新扫描' : '扫描 USB 设备'}
        </button>
      )}
    </div>
  )
}
