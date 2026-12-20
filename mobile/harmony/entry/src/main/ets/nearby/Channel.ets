import { buffer, util } from '@kit.ArkTS'
import { cryptoFramework } from '@kit.CryptoArchitectureKit'
import { cert } from '@kit.DeviceCertificateKit'
import { socket } from '@kit.NetworkKit'

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'

function privateIPv4(host: string): boolean {
  const parts = host.split('.')
  if (parts.length !== 4) return false
  const octets = parts.map((x: string): number => Number(x))
  if (octets.join('.') !== host || octets.some((v: number): boolean => !Number.isInteger(v) || v < 0 || v > 255)) {
    return false
  }
  return octets[0] === 10 || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31)
    || (octets[0] === 192 && octets[1] === 168)
}

function digest(algorithm: string, bytes: Uint8Array): Uint8Array {
  try {
    const md = cryptoFramework.createMd(algorithm)
    md.updateSync({ data: bytes })
    return md.digestSync().data
  } catch (_) {
    throw Error('本机不能计算证书或握手摘要。')
  }
}

// Verify the exact certificate presented on this socket. No reconnect or
// trust-store changes. Never send application data before this completes.
async function verifyLeaf(tls: socket.TLSSocket, fp: string): Promise<void> {
  try {
    const raw = await tls.getRemoteCertificate()
    const leaf = await cert.createX509Cert(raw)
    const der = await leaf.getEncoded()
    if (der.encodingFormat !== cert.EncodingFormat.FORMAT_DER ||
      buffer.from(digest('SHA256', der.data)).toString('hex').toLowerCase() !== fp.toLowerCase()) {
      throw Error('证书指纹不匹配，请重新核对邀请。')
    }
    // ASN.1 UTCTime in the format YYMMDDHHMMSSZ.
    const utc = new Date().toISOString().slice(2, 19).replace(/[-:T]/g, '') + 'Z'
    leaf.checkValidityWithDate(utc)
  } catch (_) {
    throw Error('证书验证失败，请检查邀请和本机时间。')
  }
}

function endOfHeaders(data: Uint8Array): number {
  for (let i = 3; i < data.length && i < 8192; i++) {
    if (data[i] === 10 && data[i - 1] === 13 && data[i - 2] === 10 && data[i - 3] === 13) return i + 1
  }
  return -1
}

function checkUpgrade(headers: string, expected: string): boolean {
  const lines = headers.split('\r\n')
  if (!/^HTTP\/1\.1 101( |$)/.test(lines[0])) return false
  let upgrade = false
  let connection = false
  let accepted = false
  for (let i = 1; i < lines.length; i++) {
    const sep = lines[i].indexOf(':')
    if (sep < 1) continue
    const name = lines[i].slice(0, sep).trim().toLowerCase()
    const value = lines[i].slice(sep + 1).trim()
    if (name === 'upgrade') upgrade = value.toLowerCase() === 'websocket'
    if (name === 'connection') connection = value.toLowerCase().split(',').some((s: string) => s.trim() === 'upgrade')
    if (name === 'sec-websocket-accept') {
      if (accepted || value !== expected) return false
      accepted = true
    }
    if (name === 'sec-websocket-extensions' || name === 'sec-websocket-protocol') return false
  }
  return upgrade && connection && accepted
}

// RFC 6455 transport for the AIHook hub's uncompressed, final frames. The
// platform WebSocket API does not expose the remote leaf for a same-socket pin.
export class Channel {
  private tls: socket.TLSSocket = socket.constructTLSSocketInstance()
  private random: cryptoFramework.Random = cryptoFramework.createRandom()
  private encoder: util.TextEncoder = util.TextEncoder.create('utf-8')
  private decoder: util.TextDecoder = util.TextDecoder.create('utf-8', { fatal: true })
  private onText: (text: string) => void
  private onAudio: (data: ArrayBuffer) => void
  private onClosed: (reason: string) => void
  private resolveOpen?: () => void
  private rejectOpen?: (error: Error) => void
  private timer: number = -1
  private heartbeat: number = -1
  private lastFrame: number = 0
  private connected: boolean = false
  private stopped: boolean = false
  private acceptKey: string = ''
  private incoming: Uint8Array = new Uint8Array(0)
  private outgoing: ArrayBuffer[] = []
  private writing: boolean = false
  private stage: string = '请检查 Wi-Fi、主机地址及邀请是否有效。'

  constructor(onText: (text: string) => void, onAudio: (data: ArrayBuffer) => void,
    onClosed: (reason: string) => void) {
    this.onText = onText
    this.onAudio = onAudio
    this.onClosed = onClosed
  }

  open(host: string, port: number, fp: string, usb: boolean = false): Promise<void> {
    if (this.stopped || this.connected || this.resolveOpen !== undefined) {
      return Promise.reject(new Error('请重新创建连接。'))
    }
    // USB is an explicit HDC reverse tunnel to the hub. The certificate pin
    // and WebSocket protocol stay identical, only the address policy changes.
    const validHost = usb ? host === '127.0.0.1' : privateIPv4(host)
    if (!validHost || !Number.isInteger(port) || port < 1 || port > 65535 || !/^[a-fA-F0-9]{64}$/.test(fp)) {
      return Promise.reject(new Error('无效的连接地址、端口或证书指纹。'))
    }
    return new Promise<void>((resolve, reject) => {
      this.resolveOpen = () => resolve()
      this.rejectOpen = (err: Error) => reject(err)
      this.timer = setTimeout(() => this.finish(usb ? '连接超时，请检查 USB 转发与主机状态。' : '连接超时，请检查手机与电脑是否在同一 Wi-Fi。'), 9000)
      this.begin(host, port, fp)
    })
  }

  private async begin(host: string, port: number, fp: string): Promise<void> {
    try {
      // The native TLS monitor is allocated by bind. Handlers registered
      // before bind are silently ignored on HarmonyOS 6.0.1 hardware.
      await this.tls.bind({ address: '0.0.0.0', family: 1, port: 0 })
      if (this.stopped) return
      this.tls.on('error', () => this.finish(this.stage))
      this.tls.on('close', () => this.finish('连接已关闭，请检查房间是否仍在共享。'))
      this.tls.on('message', (info: socket.SocketMessageInfo) => {
        if (this.stopped) return
        try {
          this.receive(new Uint8Array(info.message))
        } catch {
          this.finish('主机返回了不兼容的通话数据。')
        }
      })
      // Self-signed room certificate. Replace system CA validation ONLY on this
      // socket with the invitation's SHA-256 pin and current validity check below.
      await this.tls.connect({
        address: { address: host, family: 1, port: port },
        secureOptions: { protocols: [socket.Protocol.TLSv12, socket.Protocol.TLSv13] },
        skipRemoteValidation: true
      })
      if (this.stopped) {
        await this.tls.close()
        return
      }
      this.stage = '证书校验失败，请重新核对指纹、邀请及系统时间。'
      await verifyLeaf(this.tls, fp)
      if (this.stopped) return
      this.stage = '连接握手失败，请检查 AIHook 版本和房间状态。'
      const base64 = new util.Base64Helper()
      const key = base64.encodeToStringSync(this.random.generateRandomSync(16).data)
      // SHA-1 here is the WebSocket Upgrade challenge defined by RFC 6455 §4.2.
      this.acceptKey = base64.encodeToStringSync(digest('SHA1', this.encoder.encodeInto(key + GUID)))
      const upgrade = 'GET /nearby HTTP/1.1\r\nHost: ' + host + ':' + port +
        '\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ' +
        key + '\r\n\r\n'
      await this.tls.send(upgrade)
    } catch (_) {
      this.finish(this.stage)
    }
  }

  private receive(chunk: Uint8Array): void {
    if (!this.connected && !this.acceptKey) throw Error('early data')
    if (this.incoming.length + chunk.length > 131072) throw Error('buffer limit')
    const all = new Uint8Array(this.incoming.length + chunk.length)
    all.set(this.incoming)
    all.set(chunk, this.incoming.length)
    this.incoming = all
    let pos = 0
    if (!this.connected) {
      pos = endOfHeaders(all)
      if (pos === -1 && all.length < 8192) return
      if (pos === -1 || !checkUpgrade(this.decoder.decodeToString(all.slice(0, pos)), this.acceptKey)) {
        this.finish(this.stage)
        return
      }
      this.connected = true
      this.stage = '网络连接中断，请重新加入。'
      clearTimeout(this.timer)
      // The hub sends a ping every 15 seconds. Also notice silent Wi-Fi loss
      // locally so the call owner can release the microphone without waiting
      // for TCP retransmissions to exhaust their much longer timeout.
      this.lastFrame = Date.now()
      this.heartbeat = setInterval(() => {
        if (Date.now() - this.lastFrame >= 40000) this.finish('主机长时间未响应，通话已断开。')
      }, 5000)
      this.resolveOpen?.()
      this.resolveOpen = undefined
      this.rejectOpen = undefined
    }
    while (!this.stopped && all.length - pos >= 2) {
      const opcode = all[pos] & 15
      const marker = all[pos + 1]
      if ((all[pos] & 240) !== 128 || marker >= 127 || (opcode >= 8 && marker > 125)) {
        throw Error('unexpected frame')
      }
      const header = marker === 126 ? 4 : 2
      if (all.length < pos + header) break
      const size = header === 4 ? all[pos + 2] * 256 + all[pos + 3] : marker
      if (size > 32768 || (header === 4 && size < 126)) throw Error('frame length')
      if (all.length < pos + header + size) break
      const data = all.slice(pos + header, pos + header + size)
      pos += header + size
      this.lastFrame = Date.now()
      if (opcode === 1) this.onText(this.decoder.decodeToString(data))
      else if (opcode === 2 && size >= 640 && size <= 2560 && size % 2 === 0) this.onAudio(data.buffer as ArrayBuffer)
      else if (opcode === 8) this.finish('主机已结束连接。')
      else if (opcode === 9) this.enqueue(10, data)
      else if (opcode !== 10) throw Error('opcode')
    }
    this.incoming = all.slice(pos)
  }

  send(data: string | ArrayBuffer): void {
    if (!this.connected || this.stopped) return
    if (typeof data === 'string') this.enqueue(1, this.encoder.encodeInto(data))
    else if (this.outgoing.length < 4) this.enqueue(2, new Uint8Array(data))
  }

  private enqueue(opcode: number, payload: Uint8Array): void {
    if (payload.length > 8192 || this.outgoing.length >= 24) {
      this.finish('发送队列已满或消息过大。')
      return
    }
    const header = payload.length < 126 ? 2 : 4
    const frame = new Uint8Array(header + 4 + payload.length)
    frame[0] = 128 | opcode
    frame[1] = 128 | (header === 2 ? payload.length : 126)
    if (header === 4) {
      frame[2] = payload.length >> 8
      frame[3] = payload.length & 255
    }
    try {
      const mask = this.random.generateRandomSync(4).data
      frame.set(mask, header)
      for (let i = 0; i < payload.length; i++) frame[header + 4 + i] = payload[i] ^ mask[i & 3]
      this.outgoing.push(frame.buffer as ArrayBuffer)
      if (!this.writing) this.flush()
    } catch (_) {
      this.finish('无法生成语音帧掩码，已断开连接。')
    }
  }

  private async flush(): Promise<void> {
    this.writing = true
    try {
      while (!this.stopped && this.outgoing.length > 0) {
        const next = this.outgoing.shift()
        if (next !== undefined) await this.tls.send(next)
      }
    } catch (_) {
      this.finish('通话数据发送失败。')
    }
    this.writing = false
  }

  close(): void {
    this.finish('连接已取消。', true)
  }

  private finish(reason: string, manual: boolean = false): void {
    if (this.stopped) return
    this.stopped = true
    clearTimeout(this.timer)
    clearInterval(this.heartbeat)
    this.outgoing = []
    this.incoming = new Uint8Array(0)
    try { this.tls.close().catch(() => {}) } catch (_) {}
    this.rejectOpen?.(new Error(reason))
    this.resolveOpen = undefined
    this.rejectOpen = undefined
    if (this.connected && !manual) this.onClosed(reason)
  }
}
