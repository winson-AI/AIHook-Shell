import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createServer } from 'node:net'
import { posix, win32 } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'

const cleanupWarning = '通话已停止，未能确认 USB 转发已全部撤销。请拔下数据线并检查 HDC 状态。'
const connectionFailure = /\bconnect (?:to )?(?:hdc )?server failed\b/i

export class HarmonyUsbError extends Error {}
class HdcUnavailable extends HarmonyUsbError {
  constructor() {
    super('本机 HDC 服务暂时无法连接，请检查 DevEco Studio 后重试。')
  }
}

// Resolve a single SDK for the entire session, including cleanup. Do not inherit
// HDC remote server overrides or credentials from the desktop process.
export function localHdc({
  platform = process.platform,
  env = process.env,
  exists = existsSync,
  execute = promisify(execFile),
} = {}) {
  const windows = platform === 'win32'
  const path = windows ? win32 : posix
  const binary = windows ? 'hdc.exe' : 'hdc'
  const roots = [env.DEVECO_SDK_HOME, env.OHOS_SDK_HOME]
  if (platform === 'darwin') {
    for (const base of ['/Applications', env.HOME && path.join(env.HOME, 'Applications')]) {
      if (base) roots.push(path.join(base, 'DevEco-Studio.app', 'Contents', 'sdk'))
    }
  }
  if (windows) {
    for (const base of [env.ProgramFiles, env.LOCALAPPDATA])
      if (base) roots.push(path.join(base, 'Huawei', 'DevEco Studio', 'sdk'))
  }
  const paths = [env.HDC_PATH]
  for (const root of roots.filter(Boolean)) {
    for (const sub of ['default/openharmony', 'openharmony', ''])
      paths.push(path.join(root, sub, 'toolchains', binary))
  }
  for (const dir of (env.PATH || env.Path || '').split(path.delimiter)) paths.push(path.join(dir, binary))
  const executable = paths.find((p) => p && path.isAbsolute(p) && exists(p))
  const childEnv = Object.fromEntries(
    Object.entries(env).filter(([key]) =>
      /^(PATH|HOME|TMPDIR|TEMP|TMP|USERPROFILE|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|SystemRoot|SystemDrive|WinDir)$/i.test(
        key,
      ),
    ),
  )
  return async (args) => {
    if (!executable) throw new HarmonyUsbError('未找到 HDC，请安装 DevEco Studio 或配置 HDC 路径。')
    const { stdout, stderr } = await execute(executable, args, {
      env: childEnv,
      timeout: 30_000,
      maxBuffer: 64 * 1024,
      windowsHide: true,
    })
    if (connectionFailure.test(stderr)) throw new HdcUnavailable()
    return stdout
  }
}

// HDC diagnostics, selectors and even execFile errors can contain the device serial.
// Only static messages from this module may reach the API.
export async function openHarmonyUsb({ port, fp, stop, hdc, usbPort = hdc ? 0 : 4399 }) {
  const run = hdc ?? localHdc()
  async function command(args, readOnly) {
    for (let attempt = 0; ; attempt++) {
      try {
        const output = (await run(args)).trim()
        if (!connectionFailure.test(output)) return output
      } catch (err) {
        if (
          !(err instanceof HdcUnavailable) &&
          ![err?.message, err?.stdout, err?.stderr].some((s) => connectionFailure.test(s))
        ) {
          if (err instanceof HarmonyUsbError) throw err
          throw new HarmonyUsbError('无法调用 HDC，请检查 DevEco Studio 和 USB 调试授权。')
        }
      }
      if (!readOnly || attempt > 0) throw new HdcUnavailable()
      await delay(300)
    }
  }
  const targets = (await command(['list', 'targets', '-v'], true))
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/))
    .filter(([, type, status]) => type === 'USB' && status === 'Connected')
  if (targets.length !== 1 || !/^[A-Za-z0-9][\w.-]{0,127}$/.test(targets[0][0]))
    throw new HarmonyUsbError('请只连接一台已允许 USB 调试的华为设备。')

  const id = targets[0][0]
  const device = (...args) => command(['-t', id, ...args], args[0] === 'shell' || args[1] === 'ls')
  const brand = await device('shell', 'param', 'get', 'const.product.brand')
  if (!/^HUAWEI$/i.test(brand)) throw new HarmonyUsbError('未能确认已连接的华为设备，请检查 USB 调试授权。')

  const listener = createServer((socket) => {
    socket.on('error', () => socket.destroy())
    socket.setTimeout(1000, () => socket.destroy())
    socket.end('AIHOOK/1 ' + port + ' ' + fp + '\n', () => socket.destroy())
  })
  listener.maxConnections = 8

  async function mappings() {
    const output = await device('fport', 'ls')
    if (output === '[Empty]') return []
    if (!output) throw new HarmonyUsbError('无法确认现有 USB 转发规则，已停止。')
    return output
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        const match = line.trim().match(/^(?:(\S+)\s+)?(\S+:\S+)\s+(\S+:\S+)\s+\[(Forward|Reverse)\]$/i)
        if (!match) throw new HarmonyUsbError('无法确认现有 USB 转发规则，已停止。')
        const [, target, from, to, direction] = match
        return { target, from, to, reverse: direction.toLowerCase() === 'reverse' }
      })
  }

  // Remember only acknowledged additions. Recheck the device, direction and both
  // endpoints before removal because another app can replace a rule mid-session.
  const owned = new Set()
  async function close() {
    await new Promise((resolve) => listener.close(resolve))
    for (let attempt = 0; attempt < 2 && owned.size; attempt++) {
      for (const node of [...owned].reverse()) {
        const current = await mappings().catch(() => null)
        if (!current) throw new HarmonyUsbError(cleanupWarning)
        const same = current.filter((r) => r.from === node && r.to === node)
        if (!same.some((r) => r.reverse && (!r.target || r.target === id))) {
          owned.delete(node)
          continue
        }
        if (same.length > 1) continue
        const reply = await device('fport', 'rm', node, node).catch(() => '')
        if (/^Remove forward ruler success\b/i.test(reply)) owned.delete(node)
      }
    }
    if (owned.size) throw new HarmonyUsbError(cleanupWarning)
  }

  try {
    await new Promise((resolve, reject) => {
      listener.once('error', reject)
      listener.listen(usbPort, '127.0.0.1', resolve)
    }).catch(() => {
      throw new HarmonyUsbError('USB 发现端口已被占用，请先关闭其他 USB 通话。')
    })
    listener.on('error', stop)
    const nodes = ['tcp:' + port, 'tcp:' + listener.address().port]
    const existing = await mappings()
    if (existing.some((r) => nodes.includes(r.from) || nodes.includes(r.to)))
      throw new HarmonyUsbError('已有 USB 转发使用该端口，未修改原有规则。')
    // Publish discovery last, after the pinned WSS endpoint is reachable.
    for (const node of nodes) {
      const result = await device('rport', node, node).catch(async (err) => {
        if (!(err instanceof HdcUnavailable)) throw err
        // A lost acknowledgement must never cause a duplicate or destructive retry.
        const current = await mappings()
        if (current.some((r) => r.from === node || r.to === node)) throw new HarmonyUsbError(cleanupWarning)
        return device('rport', node, node)
      })
      if (!/^Forwardport result:\s*OK\.?$/i.test(result))
        throw new HarmonyUsbError('无法建立 USB 转发，请检查数据线和端口占用。')
      owned.add(node)
    }
    return { close }
  } catch (err) {
    await close()
    throw err
  }
}
