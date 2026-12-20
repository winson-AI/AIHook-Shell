import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  AudioLines,
  Check,
  Copy,
  Mic,
  MicOff,
  Phone,
  PhoneCall,
  PhoneOff,
  Radio,
  Send,
  Share2,
  ShieldCheck,
  Smartphone,
  Square,
  Usb,
  Volume2,
  Wifi,
  WifiOff,
} from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { api, type NearbyState, type Snapshot } from './model'
import { Countdown } from './Devices'
import { ErrorBox, Logo, Wait, getError } from './ui'
import type { Phone as Handset } from './useNearby'
import './nearby.css'

type Room = Extract<NearbyState, { active: true }>

export function NearbyEntry({ room, open }: { room?: NearbyState; open: () => void }) {
  return (
    <button className="choice nearby-entry" onClick={open}>
      <span className="near-icon">
        <PhoneCall />
      </span>
      <div className="flex">
        <b>附近通话</b>
        <p>
          {room?.active
            ? room.clients + ' 台移动设备在线 · 查看通话'
            : '通过 Wi-Fi 或鸿蒙 USB 连接手机与智能体'}
        </p>
      </div>
      <ArrowRight />
    </button>
  )
}

function Invite({ room }: { room: Room }) {
  const [copied, setCopied] = useState('')
  const code = room.fp.slice(-8).toUpperCase()
  async function copy() {
    try {
      await navigator.clipboard.writeText(room.url)
      setCopied('ok')
    } catch {
      setCopied('manual')
    }
  }
  async function share() {
    try {
      await navigator.share({ text: room.url })
    } catch (err) {
      if ((err as Error).name !== 'AbortError') setCopied('manual')
    }
  }
  return (
    <div className="near-invite">
      <div className="row spread">
        <span className="row">
          {room.harmonyUsb ? <Usb /> : room.advertising ? <Wifi /> : <WifiOff />}
          {room.harmonyUsb ? '鸿蒙 USB · 已开启' : room.advertising ? '可被发现' : '使用邀请加入'}
        </span>
        <Countdown expiresAt={room.expiresAt} />
      </div>
      <div className="near-code">
        {room.harmonyUsb ? (
          <span className="near-usb">
            <Usb size={48} />
            <b>USB</b>
          </span>
        ) : (
          <QRCodeSVG
            value={room.url}
            size={156}
            marginSize={4}
            level="M"
            fgColor="#10111a"
            title="附近通话邀请二维码"
          />
        )}
        <div>
          <small>房间名 · 核对指纹后 8 位</small>
          <b>AIHook-{code}</b>
          <small>配对码</small>
          <strong>
            {room.pin.slice(0, 3)} {room.pin.slice(3)}
          </strong>
          <div className="row">
            <button className="link" onClick={copy}>
              {copied === 'ok' ? <Check /> : <Copy />}
              {copied === 'ok' ? '已复制' : '复制邀请'}
            </button>
            {!room.harmonyUsb && typeof navigator.share === 'function' && (
              <button className="link" onClick={share}>
                <Share2 />
                分享
              </button>
            )}
          </div>
        </div>
      </div>
      {copied === 'manual' && (
        <input
          autoFocus
          readOnly
          aria-label="手动复制邀请"
          value={room.url}
          onFocus={(e) => e.currentTarget.select()}
        />
      )}
      <p>
        {room.harmonyUsb ? (
          '在鸿蒙手机上点「查找 USB 主机」，核对指纹并输入配对码。请保持数据线连接。'
        ) : (
          <>
            {room.advertising ? '在手机上选择此房间并输入配对码。' : '当前未发布 Wi-Fi 广播。'}
            可粘贴邀请加入，iPhone 也可扫码。邀请含配对码，请勿公开。
          </>
        )}
      </p>
    </div>
  )
}

function Conversation({ phone }: { phone: Handset }) {
  const [draft, setDraft] = useState('')
  const [speaking, setSpeaking] = useState('')
  const messages = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = messages.current
    if (box) box.scrollTop = box.scrollHeight
  }, [phone.lines])
  function speak(text: string) {
    const synth = window.speechSynthesis
    const voice = synth?.getVoices().find((v) => v.localService && /^zh/i.test(v.lang))
    if (!voice) {
      setSpeaking('未找到本机中文语音，请在系统设置中安装。')
      return
    }
    synth.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.voice = voice
    utterance.lang = voice.lang
    utterance.onerror = (e) => {
      if (e.error !== 'canceled' && e.error !== 'interrupted') setSpeaking('朗读失败，请检查本机语音设置。')
    }
    synth.speak(utterance)
    setSpeaking('')
  }
  return (
    <>
      <div className="near-thread" ref={messages} aria-live="polite">
        {phone.lines.map(({ question, answer }, i) => (
          <div key={i}>
            <p>{question}</p>
            {answer && (
              <div>
                {answer}{' '}
                <button className="link" onClick={() => speak(answer)}>
                  <Volume2 />
                  朗读
                </button>
              </div>
            )}
          </div>
        ))}
        {phone.waiting && (
          <span className="row muted">
            <Wait />
            正在回答…
          </span>
        )}
      </div>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          if (!phone.waiting && draft.trim()) {
            phone.client?.ask(draft.trim())
            setDraft('')
          }
        }}
      >
        <input
          aria-label="向智能体提问"
          placeholder="输入问题或使用系统听写"
          maxLength={1200}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button className="primary" disabled={!draft.trim() || phone.waiting}>
          <Send />
          提问
        </button>
      </form>
      <small>{speaking || '单次问答不带上文。听写由系统处理，朗读使用本机语音。'}</small>
    </>
  )
}

export function CallPanel({ phone }: { phone: Handset }) {
  const { call, client, muted, ready } = phone
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  if (!call) return null
  const { peer, phase } = call
  const incoming = phase === 'incoming'
  const agent = peer.kind === 'agent'
  const duration = Math.max(0, Math.floor((now - call.since) / 1000))
  const time =
    String(Math.floor(duration / 60)).padStart(2, '0') + ':' + String(duration % 60).padStart(2, '0')
  return (
    <div className="stack near-panel">
      <div className="near-talk" role="status">
        <span className="near-avatar">
          {agent ? (
            <Logo name={peer.name} size={32} />
          ) : incoming ? (
            <PhoneCall />
          ) : muted ? (
            <MicOff />
          ) : (
            <AudioLines />
          )}
        </span>
        <h2>{peer.name}</h2>
        <p>
          {incoming
            ? '邀请你语音通话'
            : phase === 'ringing'
              ? '正在呼叫…'
              : agent
                ? '本机智能体 · 已接通'
                : ready
                  ? (muted ? '已静音' : '语音通话中') + ' · ' + time
                  : '等待麦克风授权…'}
        </p>
      </div>
      {agent && phase === 'connected' && <Conversation phone={phone} />}
      <ErrorBox error={phone.error || ''} />
      <div className="row near-controls">
        {incoming && (
          <button className="primary" onClick={client?.accept}>
            <Phone />
            接听
          </button>
        )}
        {!agent && phase === 'connected' && (
          <button className="soft" disabled={!ready} onClick={client?.mute}>
            {muted ? <MicOff /> : <Mic />}
            {muted ? '取消静音' : '静音'}
          </button>
        )}
        <button className="soft hangup" onClick={client?.end}>
          <PhoneOff />
          {incoming ? '拒绝' : '挂断'}
        </button>
      </div>
      <small>{incoming ? '接听后会使用麦克风。请确认对方身份。' : '关闭此窗口将结束本次通话。'}</small>
    </div>
  )
}

export default function Nearby({
  data,
  phone,
  refresh,
  scan,
}: {
  data: Snapshot
  phone: Handset
  refresh: () => Promise<void>
  scan: () => void
}) {
  const [name, setName] = useState('AIHook 桌面')
  const [agentId, setAgent] = useState('')
  const [harmonyUsb, setHarmonyUsb] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const models = data.endpoints.filter((e) => e.kind === 'ollama')
  const room = data.nearby
  async function toggle() {
    setBusy(true)
    setError('')
    try {
      if (room?.active) await api('nearby/stop', {})
      else await api('nearby/start', { name, agentId, harmonyUsb })
      await refresh()
    } catch (e) {
      setError(getError(e))
    } finally {
      setBusy(false)
    }
  }
  if (phone.call) return <CallPanel phone={phone} />
  if (!room?.active)
    return (
      <div className="stack near-panel">
        <div className="near-hero">
          <div className="near-orbit" aria-hidden="true">
            <i />
            <i />
            <i />
            <span>{harmonyUsb ? <Usb /> : <Radio />}</span>
          </div>
          <h2>发现附近的伙伴</h2>
          <p>
            {harmonyUsb
              ? '用数据线连接一台已授权的华为设备。'
              : '同一 Wi-Fi 下，连接手机、电脑与本机智能体。'}
          </p>
        </div>
        <div role="group" aria-label="连接方式" className="near-method">
          <button disabled={busy} aria-pressed={!harmonyUsb} onClick={() => setHarmonyUsb(false)}>
            <Wifi /> Wi-Fi
          </button>
          <button disabled={busy} aria-pressed={harmonyUsb} onClick={() => setHarmonyUsb(true)}>
            <Usb /> 鸿蒙 USB
          </button>
        </div>
        <label>
          这台电脑的名称
          <input value={name} maxLength={24} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          允许配对设备呼叫
          <select value={agentId} onChange={(e) => setAgent(e.target.value)}>
            <option value="">仅设备间语音通话</option>
            {models.map((m) => (
              <option value={m.id} key={m.id}>
                设备 + {m.name}
              </option>
            ))}
          </select>
        </label>
        {!models.length && (
          <button className="link near-add" onClick={scan}>
            去添加本机 Ollama 智能体 <ArrowRight />
          </button>
        )}
        <div className="near-note">
          <ShieldCheck />
          <div>
            {harmonyUsb
              ? '手机需安装「AIHook 附近」并授权本机 USB 调试。电脑需有 HDC，仅通过数据线共享，15 分钟后自动断开。'
              : '仅在可信网络开启。手机需安装「AIHook 附近」，可通过隔空投送或快速分享传递邀请。15 分钟后自动断开。'}
            {agentId && '已配对成员可向所选模型提问，合计最多 30 次。'}
          </div>
        </div>
        <ErrorBox error={error} />
        <button className="primary" disabled={busy || !name.trim()} onClick={toggle}>
          {busy ? <Wait /> : harmonyUsb ? <Usb /> : <Radio />}
          {harmonyUsb ? (busy ? '正在连接 USB 设备…' : '开启 USB 发现') : '开启附近发现'}
        </button>
      </div>
    )
  return (
    <div className="stack near-panel">
      <Invite key={room.fp} room={room} />
      <div className="row spread">
        <h3>可呼叫对象 · {phone.peers.length}</h3>
        <small className="row">
          {phone.online && <i className="lamp" />}
          {phone.online ? room.name + ' 已连接' : phone.error ? '已断开' : '连接中…'}
        </small>
      </div>
      {!phone.online && phone.error && (
        <button className="link" onClick={phone.reconnect}>
          重新连接
        </button>
      )}
      {phone.online && !phone.peers.length && (
        <div className="near-empty">
          <Smartphone />
          等待手机加入…
        </div>
      )}
      {phone.peers.map((peer) => (
        <div className="entry" key={peer.id}>
          <span className="near-icon">
            {peer.kind === 'agent' ? <Logo name={peer.name} size={22} /> : <Smartphone />}
          </span>
          <div className="flex">
            <b>{peer.name}</b>
            <small>{peer.kind === 'agent' ? '本机智能体 · 听写与朗读' : '已配对设备 · 语音通话'}</small>
          </div>
          <button className="soft" aria-label={'呼叫 ' + peer.name} onClick={() => phone.client?.dial(peer)}>
            <Phone />
            呼叫
          </button>
        </div>
      ))}
      {phone.info && (
        <span role="status" className="muted">
          {phone.info}
        </span>
      )}
      <ErrorBox error={error || phone.error || ''} />
      <div className="near-note">
        <ShieldCheck />
        <div>通话由这台电脑中转，不录音。关闭窗口后仍可来电。关闭附近发现会断开所有成员。</div>
      </div>
      <button className="soft" disabled={busy} onClick={toggle}>
        {busy ? <Wait /> : <Square />}
        {room.harmonyUsb ? '关闭 USB 发现' : '关闭附近发现'}
      </button>
    </div>
  )
}
