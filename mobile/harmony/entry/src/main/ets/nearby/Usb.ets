import { socket } from '@kit.NetworkKit'
import { Invite } from './Discovery'

const LOOPBACK: string = '127.0.0.1'
const TIMEOUT_MS: number = 2800
const BAD_LINE: string = 'USB 主机信息无效，请在电脑重新开启 USB 通话。'
const UNAVAILABLE: string = '未连接到 USB 主机，请检查数据线及电脑上的 USB 转发。'

// The HDC reverse port only announces an endpoint. No PIN or request is sent.
export async function findUsb(): Promise<Invite> {
  const tcp: socket.TCPSocket = socket.constructTCPSocketInstance()
  return new Promise<Invite>((resolve, reject) => {
    let done = false
    let line = ''
    let timer: number = -1
    const finish = (message: string, invite?: Invite): void => {
      if (done) {
        return
      }
      done = true
      clearTimeout(timer)
      tcp.close().catch(() => {})
      if (invite) {
        resolve(invite)
      } else {
        reject(new Error(message))
      }
    }

    timer = setTimeout(() => finish('USB 发现超时，请确认电脑已开启 USB 通话。'), TIMEOUT_MS)
    tcp.bind({ address: LOOPBACK, family: 1, port: 0 }).then(() => {
      if (done) {
        tcp.close().catch(() => {})
        return
      }
      tcp.on('error', () => finish(UNAVAILABLE))
      tcp.on('close', () => finish(line.length > 0 ? BAD_LINE : UNAVAILABLE))
      tcp.on('message', (info: socket.SocketMessageInfo) => {
        if (done) {
          return
        }
        // TCP may split the one ASCII line over multiple reads. Maximum is
        // 8 bytes of version, 2 spaces, 5 port digits, 64 hex digits and LF.
        const bytes = new Uint8Array(info.message)
        if (line.length + bytes.length > 80) {
          finish(BAD_LINE)
          return
        }
        for (let i = 0; i < bytes.length; ++i) {
          const byte = bytes[i]
          if (byte === 10) {
            if (i !== bytes.length - 1 || !/^AIHOOK\/1 [1-9][0-9]{0,4} [0-9a-f]{64}$/.test(line)) {
              finish(BAD_LINE)
              return
            }
            const parts = line.split(' ')
            const port = Number(parts[1])
            if (port > 65535) {
              finish(BAD_LINE)
              return
            }
            finish('', new Invite(LOOPBACK, port, parts[2], '', true))
            return
          }
          if (byte < 32 || byte > 126) {
            finish(BAD_LINE)
            return
          }
          line += String.fromCharCode(byte)
        }
      })
      tcp.connect({ address: { address: LOOPBACK, family: 1, port: 4399 }, timeout: TIMEOUT_MS })
        .catch(() => finish(UNAVAILABLE))
    }).catch(() => finish(UNAVAILABLE))
  })
}
