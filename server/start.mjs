import { execFile } from 'node:child_process'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { extname, join, resolve, sep } from 'node:path'
import { createApi } from './api.mjs'

const dev = process.argv.includes('--dev')
const port = Number(process.env.PORT || 4387)
let api
let vite
const root = resolve('dist')
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
}
const server = createServer(async (req, res) => {
  res.setHeader('X-AIHook-Service', 'AIHook-Shell')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'no-referrer')
  if (req.url.startsWith('/api/')) return api.handle(req, res)
  if (vite) return vite.middlewares(req, res)
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://127.0.0.1:*; media-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  )
  try {
    const path = new URL(req.url, 'http://localhost').pathname
    const file = resolve(root, '.' + (path === '/' ? '/index.html' : path))
    const type = mime[extname(file)]
    if (!file.startsWith(root + sep) || !type) throw Error()
    const body = await readFile(file)
    res.writeHead(200, { 'Content-Type': type })
    res.end(body)
  } catch {
    res.writeHead(404)
    res.end('Not found. Run npm run build first.')
  }
})
if (dev) {
  const { createServer: localVite } = await import('vite')
  vite = await localVite({ server: { middlewareMode: true, hmr: { server } } })
}
const desktop = process.argv.includes('--desktop')
const openWindow = (desktop || process.argv.includes('--open')) && process.env.AIHOOK_NO_OPEN !== '1'
function show(port) {
  const url = 'http://127.0.0.1:' + port + '/'
  console.log('AIHook Shell  ' + url)
  if (!openWindow) return
  const browser = {
    darwin: '/usr/bin/open',
    linux: '/usr/bin/xdg-open',
    win32: join(process.env.SystemRoot || 'C:\\Windows', 'explorer.exe'),
  }[process.platform]
  const fallback = () => console.log('Open the URL above in a browser. 请在浏览器打开上面的地址。')
  if (!browser) return fallback()
  execFile(browser, [url], { windowsHide: true }, (err) => {
    if (err) fallback()
  })
}
server.once('error', async (error) => {
  if (error.code !== 'EADDRINUSE') throw error
  if (openWindow) {
    const probe = await fetch('http://127.0.0.1:' + port + '/', {
      method: 'HEAD',
      redirect: 'error',
      signal: AbortSignal.timeout(1500),
    }).catch(() => undefined)
    if (probe?.headers.get('X-AIHook-Service') === 'AIHook-Shell') return show(port)
  }
  console.error('Port ' + port + ' is in use. Set PORT to another port. 端口已占用，请使用 PORT 指定其他端口。')
  process.exit(1)
})
server.listen(port, '127.0.0.1', () => {
  const defaultData = desktop ? join(homedir(), '.aihook-shell') : '.aihook'
  api = createApi({ directory: process.env.AIHOOK_DATA || defaultData })
  if (desktop) console.log('Keep this window open. Press Ctrl+C to stop. 保留此窗口，按 Ctrl+C 停止。')
  show(server.address().port)
})
async function shutdown() {
  server.close()
  await Promise.all([api?.close(), vite?.close()])
  server.closeAllConnections()
  process.exit(0)
}
process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
