import { diagnostic } from './diagnostics'
import { tr, locale } from './i18n'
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
        <b>{tr('附近通话', 'Nearby calls')}</b>
        <p>
          {room?.active
            ? room.clients + tr(' 台移动设备在线 · 查看通话', ' mobile devices online · View room')
            : tr(
                '通过 Wi-Fi 或鸿蒙 USB 连接手机与智能体',
                'Connect phones and agents via Wi-Fi or HarmonyOS USB',
              )}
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
          {room.harmonyUsb
            ? tr('鸿蒙 USB · 已开启', 'HarmonyOS USB · On')
            : room.advertising
              ? tr('可被发现', 'Discoverable')
              : tr('使用邀请加入', 'Join by invitation')}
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
            title={tr('附近通话邀请二维码', 'Nearby call invitation QR code')}
          />
        )}
        <div>
          <small>{tr('房间名 · 核对指纹后 8 位', 'Room · Check the last 8 fingerprint characters')}</small>
          <b>AIHook-{code}</b>
          <small>{tr('配对码', 'Pairing code')}</small>
          <strong>
            {room.pin.slice(0, 3)} {room.pin.slice(3)}
          </strong>
          <div className="row">
            <button className="link" onClick={copy}>
              {copied === 'ok' ? <Check /> : <Copy />}
              {copied === 'ok' ? tr('已复制', 'Copied') : tr('复制邀请', 'Copy invitation')}
            </button>
            {!room.harmonyUsb && typeof navigator.share === 'function' && (
              <button className="link" onClick={share}>
                <Share2 />
                {tr('分享', 'Share')}
              </button>
            )}
          </div>
        </div>
      </div>
      {copied === 'manual' && (
        <input
          autoFocus
          readOnly
          aria-label={tr('手动复制邀请', 'Copy the invitation manually')}
          value={room.url}
          onFocus={(e) => e.currentTarget.select()}
        />
      )}
      <p>
        {room.harmonyUsb ? (
          tr(
            '在鸿蒙手机上点「查找 USB 主机」，核对指纹并输入配对码。请保持数据线连接。',
            'Tap Find USB host on HarmonyOS. Verify the fingerprint and enter the code. Keep the cable connected.',
          )
        ) : (
          <>
            {room.advertising
              ? tr('在手机上选择此房间并输入配对码。', 'Choose this room on your phone and enter the code.')
              : tr('当前未发布 Wi-Fi 广播。', 'Wi-Fi discovery is unavailable.')}
            {tr(
              '可粘贴邀请加入，iPhone 也可扫码。邀请含配对码，请勿公开。',
              'Paste the invitation to join or scan it on iPhone. Keep the included code private.',
            )}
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
    const voice = synth
      ?.getVoices()
      .find((v) => v.localService && v.lang.toLowerCase().startsWith(locale().slice(0, 2)))
    if (!voice) {
      setSpeaking(
        tr('未找到本机中文语音，请在系统设置中安装。', 'Install a local English voice in system settings.'),
      )
      return
    }
    synth.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.voice = voice
    utterance.lang = voice.lang
    utterance.onerror = (e) => {
      if (e.error !== 'canceled' && e.error !== 'interrupted')
        setSpeaking(
          tr('朗读失败，请检查本机语音设置。', 'Playback failed. Check your system voice settings.'),
        )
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
                  {tr('朗读', 'Read aloud')}
                </button>
              </div>
            )}
          </div>
        ))}
        {phone.waiting && (
          <span className="row muted">
            <Wait />
            {tr('正在回答…', 'Answering…')}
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
          aria-label={tr('向智能体提问', 'Ask the agent')}
          placeholder={tr('输入问题或使用系统听写', 'Type a question or use system dictation')}
          maxLength={1200}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button className="primary" disabled={!draft.trim() || phone.waiting}>
          <Send />
          {tr('提问', 'Ask')}
        </button>
      </form>
      <small>
        {speaking ||
          tr(
            '单次问答不带上文。听写由系统处理，朗读使用本机语音。',
            'Each question is independent. Your system handles dictation and uses a local voice for playback.',
          )}
      </small>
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
            ? tr('邀请你语音通话', 'Incoming voice call')
            : phase === 'ringing'
              ? tr('正在呼叫…', 'Calling…')
              : agent
                ? tr('本机智能体 · 已接通', 'Local agent connected')
                : ready
                  ? (muted ? tr('已静音', 'Muted') : tr('语音通话中', 'Voice call')) + ' · ' + time
                  : tr('等待麦克风授权…', 'Waiting for microphone access…')}
        </p>
      </div>
      {agent && phase === 'connected' && <Conversation phone={phone} />}
      <ErrorBox error={phone.error || ''} />
      <div className="row near-controls">
        {incoming && (
          <button className="primary" onClick={client?.accept}>
            <Phone />
            {tr('接听', 'Answer')}
          </button>
        )}
        {!agent && phase === 'connected' && (
          <button className="soft" disabled={!ready} onClick={client?.mute}>
            {muted ? <MicOff /> : <Mic />}
            {muted ? tr('取消静音', 'Unmute') : tr('静音', 'Mute')}
          </button>
        )}
        <button className="soft hangup" onClick={client?.end}>
          <PhoneOff />
          {incoming ? tr('拒绝', 'Decline') : tr('挂断', 'Hang up')}
        </button>
      </div>
      <small>
        {incoming
          ? tr(
              '接听后会使用麦克风。请确认对方身份。',
              'Answering uses your microphone. Verify the caller first.',
            )
          : tr('关闭此窗口将结束本次通话。', 'Closing this window ends the call.')}
      </small>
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
  const [customName, setName] = useState<string>()
  const name = customName ?? tr('AIHook 桌面', 'AIHook Desktop')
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
          <h2>{tr('发现附近的伙伴', 'Find nearby devices')}</h2>
          <p>
            {harmonyUsb
              ? tr('用数据线连接一台已授权的华为设备。', 'Connect one authorized Huawei device by USB.')
              : tr(
                  '同一 Wi-Fi 下，连接手机、电脑与本机智能体。',
                  'Connect phones, computers and local agents on the same Wi-Fi.',
                )}
          </p>
        </div>
        <div role="group" aria-label={tr('连接方式', 'Connection method')} className="near-method">
          <button disabled={busy} aria-pressed={!harmonyUsb} onClick={() => setHarmonyUsb(false)}>
            <Wifi /> Wi-Fi
          </button>
          <button disabled={busy} aria-pressed={harmonyUsb} onClick={() => setHarmonyUsb(true)}>
            <Usb /> {tr('鸿蒙 USB', 'HarmonyOS USB')}
          </button>
        </div>
        <label>
          {tr('这台电脑的名称', 'Computer name')}
          <input value={name} maxLength={24} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          {tr('允许配对设备呼叫', 'Allow paired devices to call')}
          <select value={agentId} onChange={(e) => setAgent(e.target.value)}>
            <option value="">{tr('仅设备间语音通话', 'Device calls only')}</option>
            {models.map((m) => (
              <option value={m.id} key={m.id}>
                {tr('设备 +', 'Devices +')} {m.name}
              </option>
            ))}
          </select>
        </label>
        {!models.length && (
          <button className="link near-add" onClick={scan}>
            {tr('去添加本机 Ollama 智能体', 'Add a local Ollama agent')} <ArrowRight />
          </button>
        )}
        <div className="near-note">
          <ShieldCheck />
          <div>
            {harmonyUsb
              ? tr(
                  '手机需安装「AIHook 附近」并授权本机 USB 调试。电脑需有 HDC，仅通过数据线共享，15 分钟后自动断开。',
                  'Install AIHook Nearby on your phone and authorize USB debugging. This computer needs HDC. The USB-only room closes after 15 minutes.',
                )
              : tr(
                  '仅在可信网络开启。手机需安装「AIHook 附近」，可通过隔空投送或快速分享传递邀请。15 分钟后自动断开。',
                  'Use a trusted network. Install AIHook Nearby on your phone and share an invitation with AirDrop or Quick Share. The room closes after 15 minutes.',
                )}
            {agentId &&
              tr(
                '已配对成员可向所选模型提问，合计最多 30 次。',
                'Paired members can ask this model up to 30 questions in total.',
              )}
          </div>
        </div>
        <ErrorBox error={error} />
        <button className="primary" disabled={busy || !name.trim()} onClick={toggle}>
          {busy ? <Wait /> : harmonyUsb ? <Usb /> : <Radio />}
          {harmonyUsb
            ? busy
              ? tr('正在连接 USB 设备…', 'Connecting USB device…')
              : tr('开启 USB 发现', 'Start USB discovery')
            : tr('开启附近发现', 'Start nearby discovery')}
        </button>
      </div>
    )
  return (
    <div className="stack near-panel">
      <Invite key={room.fp} room={room} />
      <div className="row spread">
        <h3>
          {tr('可呼叫对象 ·', 'Available to call ·')} {phone.peers.length}
        </h3>
        <small className="row">
          {phone.online && <i className="lamp" />}
          {phone.online
            ? room.name + tr(' 已连接', ' Connected')
            : phone.error
              ? tr('已断开', 'Disconnected')
              : tr('连接中…', 'Connecting…')}
        </small>
      </div>
      {!phone.online && phone.error && (
        <button className="link" onClick={phone.reconnect}>
          {tr('重新连接', 'Reconnect')}
        </button>
      )}
      {phone.online && !phone.peers.length && (
        <div className="near-empty">
          <Smartphone />
          {tr('等待手机加入…', 'Waiting for a phone to join…')}
        </div>
      )}
      {phone.peers.map((peer) => (
        <div className="entry" key={peer.id}>
          <span className="near-icon">
            {peer.kind === 'agent' ? <Logo name={peer.name} size={22} /> : <Smartphone />}
          </span>
          <div className="flex">
            <b>{peer.name}</b>
            <small>
              {peer.kind === 'agent'
                ? tr('本机智能体 · 听写与朗读', 'Local agent · Dictation and playback')
                : tr('已配对设备 · 语音通话', 'Paired device · Voice call')}
            </small>
          </div>
          <button
            className="soft"
            aria-label={tr('呼叫 ', 'Call ') + peer.name}
            onClick={() => phone.client?.dial(peer)}
          >
            <Phone />
            {tr('呼叫', 'Call')}
          </button>
        </div>
      ))}
      {phone.info && (
        <span role="status" className="muted">
          {diagnostic(phone.info)}
        </span>
      )}
      <ErrorBox error={error || phone.error || ''} />
      <div className="near-note">
        <ShieldCheck />
        <div>
          {tr(
            '通话由这台电脑中转，不录音。关闭窗口后仍可来电。关闭附近发现会断开所有成员。',
            'This computer relays calls without recording. Calls can still come in after you close this window. Stopping discovery disconnects everyone.',
          )}
        </div>
      </div>
      <button className="soft" disabled={busy} onClick={toggle}>
        {busy ? <Wait /> : <Square />}
        {room.harmonyUsb
          ? tr('关闭 USB 发现', 'Stop USB discovery')
          : tr('关闭附近发现', 'Stop nearby discovery')}
      </button>
    </div>
  )
}
