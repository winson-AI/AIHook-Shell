import { common } from '@kit.AbilityKit'
import { mdns } from '@kit.NetworkKit'

// NetworkKit accepts the service type without the trailing DNS root label.
const SERVICE_TYPE: string = '_aihook._tcp'
const PREFIX: string = 'aihook://join?'
const USB_PREFIX: string = 'aihook://usb?'
const MAX_SERVICES: number = 24

function privateIPv4(host: string): boolean {
  const parts = host.split('.')
  if (parts.length !== 4) {
    return false
  }
  for (const part of parts) {
    if (!/^(0|[1-9][0-9]{0,2})$/.test(part) || Number(part) > 255) {
      return false
    }
  }
  const a = Number(parts[0])
  const b = Number(parts[1])
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

function validEndpoint(host: string, port: number, fp: string, usb: boolean = false): boolean {
  const allowed = usb ? host === '127.0.0.1' : privateIPv4(host)
  return allowed && Number.isInteger(port) && port > 0 && port <= 65535 && /^[0-9a-fA-F]{64}$/.test(fp)
}

export class Invite {
  readonly host: string
  readonly port: number
  readonly fp: string
  readonly suffix: string
  readonly name: string
  readonly usb: boolean
  pin: string

  constructor(host: string, port: number, fp: string, pin: string = '', usb: boolean = false) {
    if (!validEndpoint(host, port, fp, usb) || (pin !== '' && !/^[0-9]{6}$/.test(pin))) {
      throw new Error('房间地址、证书指纹或配对码无效')
    }
    this.host = host
    this.port = port
    this.fp = fp.toLowerCase()
    this.pin = pin
    this.usb = usb
    // Never take the displayed verification code from a broadcaster's service name.
    this.suffix = this.fp.slice(-8).toUpperCase()
    this.name = 'AIHook-' + this.suffix
  }

  link(): string {
    if (!/^[0-9]{6}$/.test(this.pin)) {
      return ''
    }
    const prefix = this.usb ? USB_PREFIX : PREFIX
    return prefix + 'host=' + this.host + '&port=' + this.port + '&fp=' + this.fp + '&pin=' + this.pin
  }
}

export function parseInvite(text: string): Invite | undefined {
  if (text.length > 320) {
    return undefined
  }
  const input = text.trim()
  const usb = input.startsWith(USB_PREFIX)
  if (!usb && !input.startsWith(PREFIX)) {
    return undefined
  }
  const fields = input.slice(usb ? USB_PREFIX.length : PREFIX.length).split('&')
  if (fields.length !== 4) {
    return undefined
  }
  const values = new Map<string, string>()
  for (const field of fields) {
    const pair = field.split('=')
    if (pair.length !== 2 || values.has(pair[0])) {
      return undefined
    }
    values.set(pair[0], pair[1])
  }
  const host = values.get('host') ?? ''
  const port = values.get('port') ?? ''
  const fp = values.get('fp') ?? ''
  const pin = values.get('pin') ?? ''
  if (!/^[1-9][0-9]{0,4}$/.test(port) || !/^[0-9]{6}$/.test(pin) || !validEndpoint(host, Number(port), fp, usb)) {
    return undefined
  }
  return new Invite(host, Number(port), fp, pin, usb)
}

function txt(attributes: mdns.ServiceAttribute[], key: string): string {
  let value = ''
  for (const attribute of attributes) {
    if (attribute.key.toLowerCase() !== key) {
      continue
    }
    const bytes = attribute.value
    if (value.length > 0 || bytes.length === 0 || bytes.length > 64) {
      return ''
    }
    for (const byte of bytes) {
      if (byte < 0x21 || byte > 0x7e || !Number.isInteger(byte)) {
        return ''
      }
      value += String.fromCharCode(byte)
    }
  }
  return value
}

function fromService(info: mdns.LocalServiceInfo): Invite | undefined {
  const attributes = info.serviceAttribute
  if (!attributes || attributes.length > 32) {
    return undefined
  }
  const host = txt(attributes, 'addr')
  const port = info.port ?? 0
  const fp = txt(attributes, 'fp')
  // A peer must enter the PIN independently. Ignore any PIN in mDNS.
  return validEndpoint(host, port, fp) ? new Invite(host, port, fp) : undefined
}

type RoomsChanged = (rooms: Invite[]) => void
type SearchDone = (message: string) => void

export class Discovery {
  private browser?: mdns.DiscoveryService
  private timer: number = -1
  private resolving: Map<string, mdns.LocalServiceInfo> = new Map<string, mdns.LocalServiceInfo>()
  private rooms: Map<string, Invite> = new Map<string, Invite>()

  start(context: common.UIAbilityContext, onRooms: RoomsChanged, onDone: SearchDone): void {
    this.stop()
    onRooms([])
    try {
      const browser = mdns.createDiscoveryService(context, SERVICE_TYPE)
      this.browser = browser
      browser.on('serviceFound', (service: mdns.LocalServiceInfo) => {
        const key = service.serviceName
        if (this.browser !== browser || !key || this.resolving.has(key) ||
          this.rooms.has(key) || this.rooms.size + this.resolving.size >= MAX_SERVICES) {
          return
        }
        this.resolving.set(key, service)
        this.resolve(context, browser, service, onRooms)
      })
      browser.on('serviceLost', (service: mdns.LocalServiceInfo) => {
        if (this.browser !== browser) {
          return
        }
        this.resolving.delete(service.serviceName)
        if (this.rooms.delete(service.serviceName)) {
          this.publish(onRooms)
        }
      })
      browser.startSearchingMDNS()
      this.timer = setTimeout(() => {
        if (this.browser !== browser) {
          return
        }
        const found = this.rooms.size > 0
        this.stop()
        onDone(found ? '请选择房间并核对指纹' : '未发现主机，请确认接入同一 Wi-Fi，或粘贴邀请加入')
      }, 15000)
    } catch (_) {
      this.stop()
      onDone('无法启动附近发现，请检查网络，或粘贴邀请加入')
    }
  }

  private async resolve(context: common.UIAbilityContext, browser: mdns.DiscoveryService,
    service: mdns.LocalServiceInfo, onRooms: RoomsChanged): Promise<void> {
    const key = service.serviceName
    try {
      const info = await mdns.resolveLocalService(context, service)
      // An old resolution can complete after a new search or a service removal.
      if (this.browser !== browser || this.resolving.get(key) !== service) {
        return
      }
      const invite = fromService(info)
      if (invite) {
        this.rooms.set(key, invite)
        this.publish(onRooms)
      }
    } catch (_) {
      // Ignore malformed / unavailable announcements. Other rooms can still resolve.
    } finally {
      if (this.browser === browser && this.resolving.get(key) === service) {
        this.resolving.delete(key)
      }
    }
  }

  private publish(onRooms: RoomsChanged): void {
    const rooms: Invite[] = []
    const seen = new Set<string>()
    this.rooms.forEach((room: Invite) => {
      const id = room.host + ':' + room.port + '/' + room.fp
      if (!seen.has(id)) {
        seen.add(id)
        rooms.push(room)
      }
    })
    onRooms(rooms)
  }

  stop(): void {
    const browser = this.browser
    this.browser = undefined
    clearTimeout(this.timer)
    this.timer = -1
    this.resolving.clear()
    this.rooms.clear()
    if (browser) {
      try {
        browser.off('serviceFound')
        browser.off('serviceLost')
      } catch (_) {
        // A partially initialized search may not have registered both handlers.
      }
      try {
        browser.stopSearchingMDNS()
      } catch (_) {
        // The service may already be stopped by the OS.
      }
    }
  }
}
