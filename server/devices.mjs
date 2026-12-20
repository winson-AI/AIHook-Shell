import { execFile } from 'node:child_process'
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { networkInterfaces } from 'node:os'
import { promisify } from 'node:util'

const lifetime = 15 * 60_000
const execute = promisify(execFile)
async function runCommand(command, args) {
  const { stdout } = await execute(command, args, {
    timeout: 5000,
    maxBuffer: 128 * 1024,
    windowsHide: true,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, SystemRoot: process.env.SystemRoot },
  })
  return stdout
}

function privateAddress() {
  const preferred = /^(en\d|eth|wl|wi-fi|ethernet)/i
  const interfaces = Object.entries(networkInterfaces())
    .filter(([name]) => !/^(utun|tun|tap|docker|bridge|vmnet|veth|wg|tailscale)/i.test(name))
    .sort(([a], [b]) => Number(preferred.test(b)) - Number(preferred.test(a)))
  return interfaces
    .flatMap(([, info]) => info || [])
    .find(
      ({ internal, family, address }) =>
        !internal && family === 'IPv4' && /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/.test(address),
    )?.address
}

async function androidDevices(run, deviceId) {
  const list = await run('adb', ['devices', '-l']).catch(() => '')
  return list.split('\n').flatMap((line) => {
    const match = line.match(
      /^([A-Za-z0-9][\w.-]{0,127})\s+(device|unauthorized|offline|no permissions)\b(.*)$/,
    )
    // Skip IP:port, emulator and wireless debugging transports.
    if (!match || /^emulator-|_adb(?:-tls)?[.-]/i.test(match[1])) return []
    const [, serial, status, info] = match
    const transportId = info.match(/\btransport_id:(\d+)\b/)?.[1]
    const name = info.match(/\bmodel:([\w.-]{1,60})\b/)?.[1]?.replaceAll('_', ' ') || 'Android'
    return [
      {
        id: deviceId('android', serial),
        name,
        kind: 'android',
        status: status.replace(' ', '_'),
        selector: transportId ? ['-t', transportId] : ['-s', serial],
      },
    ]
  })
}

async function appleDevices(run, deviceId) {
  let ids
  try {
    const list = await run('idevice_id', ['--list'])
    ids = list
      .trim()
      .split(/\s+/)
      .filter((id) => /^[\da-f-]{16,48}$/i.test(id))
  } catch {
    // macOS fallback reads the USB tree without dumping serial-number properties.
    if (process.platform !== 'darwin') return []
    const list = await run('/usr/sbin/ioreg', ['-p', 'IOUSB', '-w', '0']).catch(() => '')
    ids = [...list.matchAll(/\b(?:iPhone|iPad|iPod)@[\da-f]+/gi)].map((match) => match[0])
  }
  return ids.map((id, i) => ({
    id: deviceId('ios', id),
    name: 'iPhone / iPad' + (ids.length > 1 ? ' ' + (i + 1) : ''),
    kind: 'ios',
    status: 'detected',
  }))
}

function clean(value, max) {
  if (typeof value !== 'string') return ''
  return value
    .slice(0, max + 256)
    .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(
      /(?:bearer\s+|(?:api[_-]?key|password|secret|token|密钥|密码)\s*["']?\s*[:=：]\s*["']?)\S+|\b(?:sk-|AIza|ghp_|github_pat_)[\w.-]+|https?:\/\/\S+/gi,
      '[隐藏]',
    )
    .trim()
    .slice(0, max)
}

// Only pass task status snippets here, never raw prompts or arbitrary task objects.
function publicSnapshot(data) {
  return {
    title: clean(data.title, 80),
    mode: ['live', 'demo'].includes(data.mode) ? data.mode : undefined,
    status: clean(data.status, 24),
    stage: clean(data.stage, 24),
    progress: Math.min(100, Math.max(0, Math.round(Number(data.progress) || 0))),
    events: (Array.isArray(data.events) ? data.events : []).slice(-4).map((event) => ({
      agent: clean(event?.agent, 32),
      text: clean(event?.text, 100),
    })),
  }
}

function authorized(request, token) {
  const input = Buffer.from(request.headers.authorization || '')
  return input.length === token.length && timingSafeEqual(input, token)
}

function send(response, status, data) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify(data))
}

async function feedbackText(request) {
  const chunks = []
  let bytes = 0
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    if ((bytes += chunk.length) > 2048) return ''
    chunks.push(chunk)
  }
  try {
    const { text } = JSON.parse(Buffer.concat(chunks).toString())
    if (typeof text === 'string' && text.length <= 280) return clean(text, 280)
  } catch {
    /* Malformed JSON. */
  }
  return ''
}

function companion(session, getSnapshot, onFeedback, valid) {
  const token = Buffer.from('Bearer ' + session.token)
  return async (request, response) => {
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('Referrer-Policy', 'no-referrer')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('X-Frame-Options', 'DENY')
    const { headers, url, method } = request
    if (
      !valid() ||
      headers.host !== session.host ||
      (headers.origin && headers.origin !== 'http://' + session.host)
    )
      return send(response, 403)
    if (method === 'GET' && url === '/') {
      const nonce = randomBytes(16).toString('base64')
      response.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`,
      })
      return response.end(companionPage(nonce))
    }
    if (!authorized(request, token)) return send(response, 401)
    if (method === 'GET' && url === '/snapshot') {
      const client = headers['x-client']
      if (typeof client === 'string' && /^[a-f\d]{16}$/.test(client)) {
        if (session.clients.size >= 64) session.clients.delete(session.clients.keys().next().value)
        session.clients.set(client, Date.now())
      }
      const data = publicSnapshot(getSnapshot())
      return send(response, 200, {
        ...data,
        remaining: Math.max(0, session.expiresAt - Date.now()),
        canComment: !!onFeedback && data.status !== 'idle',
      })
    }
    if (onFeedback && method === 'POST' && url === '/feedback') {
      if (!/^application\/json(?:;|$)/i.test(headers['content-type'] || '')) return send(response, 415)
      if (Number(headers['content-length']) > 2048) return send(response, 413)
      const text = await feedbackText(request)
      if (!valid()) return send(response, 403)
      if (!text) return send(response, 400)
      if (getSnapshot().status === 'idle') return send(response, 409)
      if (Date.now() < session.nextNote) return send(response, 429)
      session.nextNote = Date.now() + 2000
      await onFeedback(text)
      return send(response, 204)
    }
    send(response, 404)
  }
}

/** One short-lived, opt-in companion server, completely separate from the local admin API. */
export function createDevices(
  { getSnapshot, onFeedback },
  { run = runCommand, getAddress = privateAddress } = {},
) {
  const salt = randomBytes(32)
  const deviceId = (kind, value) =>
    kind + '-' + createHmac('sha256', salt).update(value).digest('hex').slice(0, 16)
  let active
  let pending = Promise.resolve()
  function serialize(work) {
    const result = pending.then(work)
    pending = result.catch(() => {})
    return result
  }
  async function scan() {
    const [android, apple] = await Promise.all([androidDevices(run, deviceId), appleDevices(run, deviceId)])
    return [...android.map(({ selector, ...device }) => device), ...apple]
  }
  function state() {
    if (!active || active.expiresAt <= Date.now()) return { active: false }
    const { transport, host, token, expiresAt, clients } = active
    for (const [id, last] of clients) if (last < Date.now() - 12_000) clients.delete(id)
    return { active: true, transport, expiresAt, clients: clients.size, url: 'http://' + host + '/#' + token }
  }
  async function stop() {
    const session = active
    active = undefined
    if (!session) return
    clearTimeout(session.timer)
    session.server.close()
    session.server.closeAllConnections()
    if (session.selector) {
      // Never tear down a replacement mapping or another application's reverse ports.
      const args = [...session.selector, 'reverse']
      const lines = await run('adb', [...args, '--list']).catch(() => '')
      if (
        lines
          .trim()
          .split(/\r?\n/)
          .some((line) => line.trim().split(/\s+/).slice(-2).join(' ') === session.port + ' ' + session.port)
      )
        await run('adb', [...args, '--remove', session.port]).catch(() => {})
    }
  }
  async function start({ transport, serial } = {}) {
    if (!['lan', 'usb'].includes(transport)) throw new Error('请选择局域网或 USB 连接')
    const address = transport === 'lan' ? getAddress() : '127.0.0.1'
    if (!address) throw new Error('未找到局域网 IPv4 地址，请连接 Wi-Fi 或有线网络')
    let selector
    if (transport === 'usb') {
      const devices = await androidDevices(run, deviceId)
      selector = devices.find((device) => device.id === serial && device.status === 'device')?.selector
      if (!selector) throw new Error('请连接 Android 设备并授权 USB 调试，然后重新扫描')
    }
    await stop()
    const session = {
      transport,
      selector,
      token: randomBytes(32).toString('base64url'),
      clients: new Map(),
      nextNote: 0,
    }
    const valid = () => active === session && Date.now() < session.expiresAt
    const handle = companion(session, getSnapshot, onFeedback, valid)
    const server = createServer(
      { requestTimeout: 10_000, headersTimeout: 5000, maxHeaderSize: 8192 },
      (request, response) => {
        handle(request, response).catch(() => {
          if (!response.headersSent && !response.destroyed) send(response, 500)
        })
      },
    )
    server.maxConnections = 64
    server.setTimeout(10_000, (socket) => socket.destroy())
    try {
      await new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(0, address, resolve)
      })
      const port = server.address().port
      session.host = address + ':' + port
      session.port = 'tcp:' + port
      if (selector) await run('adb', [...selector, 'reverse', '--no-rebind', session.port, session.port])
      session.server = server
      session.expiresAt = Date.now() + lifetime
      session.timer = setTimeout(() => serialize(() => active === session && stop()), lifetime)
      session.timer.unref()
      active = session
      return state()
    } catch {
      server.close()
      server.closeAllConnections()
      throw new Error(
        selector ? 'USB 转发失败，请确认调试授权并重新连接' : '无法开启局域网共享，请检查网络连接',
      )
    }
  }
  return { scan, state, start: (options) => serialize(() => start(options)), stop: () => serialize(stop) }
}

// Self-contained so the companion works on a cable without Internet or desktop app assets.
function companionPage(nonce) {
  const petals = Array.from(
    { length: 12 },
    (_, i) =>
      `<path transform="rotate(${i * 30})" stroke="${['#b38bff', '#57dfdf', '#9487ff'][i % 3]}" d="M0 -9 Q-44 -30 0 -64 Q44 -30 0 -9Z"/>`,
  ).join('')
  return String.raw`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0d0d19"><title>AIHook · 任务进度</title>
<style nonce="${nonce}">
*{box-sizing:border-box}body{margin:0;color:#f4f4ff;background:radial-gradient(110% 60% at 82% 7%,#241d47 0%,transparent 75%),#0d0d19;min-height:100vh;font:15px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC",system-ui,sans-serif}
main{max-width:560px;margin:auto;padding:calc(24px + env(safe-area-inset-top)) 20px calc(28px + env(safe-area-inset-bottom))}
header,.row,label{display:flex;align-items:center;justify-content:space-between;gap:8px}header{margin-bottom:28px}
.brand{display:flex;align-items:center;gap:8px;font-size:22px;font-weight:710;letter-spacing:-.7px}
#live{color:#b7afde;font-size:13px;display:flex;align-items:center;gap:8px}#live:before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor;box-shadow:0 0 12px currentColor}
#live.ok{color:#62e0c7}
section{position:relative;overflow:hidden;background:linear-gradient(118deg,#252047de,#141932bc);border:1px solid #46416f;border-radius:24px;padding:22px;isolation:isolate}
.flower{position:absolute;width:45%;height:70%;right:0;bottom:12%;z-index:-1;opacity:.82;filter:drop-shadow(0 0 9px #8380f9)}
#state{color:#bbadee;font-weight:600;font-size:13px}
h1{font-size:22px;line-height:1.45;letter-spacing:-.5px;margin:7px 0 24px;overflow-wrap:anywhere;text-shadow:0 1px 6px #1b183f}
strong{font-size:46px;letter-spacing:-2px;line-height:1.2;font-weight:610}small{color:#c8c3dc;font-size:12px}
#stage{margin:2px 0 16px;color:#e1ddff;font-weight:550}
progress{appearance:none;display:block;width:100%;height:6px;border:0;border-radius:8px;background:#434262;overflow:hidden}
progress::-webkit-progress-bar{background:#434262}
progress::-webkit-progress-value{border-radius:8px;background:linear-gradient(90deg,#9b7dff,#6cebdc)}
progress::-moz-progress-bar{background:#6cebdc}
h2,label{font-size:16px;font-weight:600;margin:26px 0 14px;letter-spacing:.2px}
ol{list-style:none;margin:0;padding:0 0 0 5px}
li{position:relative;padding:0 0 18px 20px;color:#c3c1d6;overflow-wrap:anywhere;font-size:14px}
li:not(:last-child):after{content:"";position:absolute;left:0;top:14px;bottom:0;border-left:1px solid #36314b}
li:before{content:"";position:absolute;top:7px;left:-3px;width:7px;height:7px;border-radius:50%;background:#696784}
li:first-child:before{background:#7aeee0;box-shadow:0 0 12px #50e2bf88}
li:last-child{padding-bottom:0}b{display:block;color:#f0edff;font-weight:600;margin-bottom:3px}
form{border-top:1px solid #29283d;margin-top:26px}form small{font-weight:400;color:#a59fbf}
textarea{width:100%;resize:vertical;display:block;font:inherit;padding:12px 14px;color:inherit;background:#171727;border-radius:14px;border:1px solid #38374e}
textarea::placeholder{color:#9390aa}textarea:focus{outline:2px solid #9c8afb}
button{border:0;border-radius:12px;color:white;background:#6953df;padding:10px 16px;min-height:44px;font:inherit;font-weight:600;flex-shrink:0}
button:disabled{opacity:.5}button:enabled:active{background:#5840c9}
#notice{font-size:13px;color:#a9dedb}form .row{margin-top:12px}
footer{text-align:center;color:#9c99b5;font-size:12px;margin-top:28px;font-variant-numeric:tabular-nums}
@media(max-width:300px){main{padding:12px}header{margin-bottom:14px}.brand{font-size:16px}.brand svg{width:22px}section{padding:12px;border-radius:16px}h1{font-size:17px;margin-bottom:10px}strong{font-size:32px}.flower{opacity:.34}#live{font-size:11px}label,.row{flex-wrap:wrap}button{width:100%}}
</style></head><body><main>
<header><div class="brand"><svg width="34" height="34" viewBox="-72 -72 144 144" fill="none" stroke-width="7" aria-hidden="true">${petals}</svg>AIHook</div><span id="live" role="status">正在连接</span></header>
<section>
<svg class="flower" viewBox="-72 -72 144 144" aria-hidden="true" fill="none" stroke-width=".8">${petals}<g transform="rotate(15) scale(.64)">${petals}</g></svg>
<div id="state">任务进度</div><h1 id="title">等待同步</h1>
<strong id="percent">—</strong><div id="stage">正在读取进度</div>
<progress id="bar" value="0" max="100" aria-label="任务进度"></progress>
</section>
<h2>最新动态</h2><ol id="events"><li>暂无动态</li></ol>
<form hidden><label for="message">给桌面端留言 <small>最多 280 字</small></label>
<textarea id="message" maxlength="280" rows="2" placeholder="补充建议，或提醒需要复核的地方" required></textarea>
<div class="row"><span id="notice" role="status"></span><button type="submit" disabled>发送留言 ↗</button></div></form>
<footer id="time"></footer>
</main>
<script nonce="${nonce}">
const el=id=>document.getElementById(id)
const client=Array.from(crypto.getRandomValues(new Uint8Array(8)), x=>x.toString(16).padStart(2,'0')).join('')
const token=location.hash.slice(1)
const headers={ Authorization:'Bearer '+token,'X-Client':client }
const form=document.querySelector('form'), button=document.querySelector('button')
const statuses={idle:'等待任务',running:'协作中',completed:'已完成',needs_review:'待复核',failed:'执行失败',cancelled:'已停止',queued:'排队中'}
const stages={brief:'任务拆解',brainstorm:'独立提案',debate:'交叉讨论',audit:'交叉审计',revise:'修改方案',synthesis:'汇总方案',complete:'最终结果'}
let expires=0, online=false, sending=false
function connection(label,ok){
  online=ok
  el('live').textContent=label
  el('live').className=ok?'ok':''
  button.disabled=!ok||sending
}
function ended(){
  connection('已断开',false)
  el('time').textContent='请从桌面端重新配对'
  el('title').textContent='共享已结束'
  el('stage').textContent='等待新连接'
  el('percent').textContent='—'
  el('bar').value=0
  el('state').textContent='任务进度'
  el('events').replaceChildren()
  form.hidden=true
}
function render(data){
  expires=Date.now()+data.remaining
  connection('已连接',true)
  el('title').textContent=data.title||'等待桌面端创建任务'
  el('state').textContent=(data.mode==='demo'?'演示 · ':'')+(statuses[data.status]||'任务进度')
  el('stage').textContent=stages[data.stage]||'等待开始'
  el('percent').textContent=data.progress+'%'
  el('bar').value=data.progress
  const rows=data.events.reverse().map(event=>{
    const row=document.createElement('li'), name=document.createElement('b')
    name.textContent=event.agent||'AIHook'
    row.append(name,event.text)
    return row
  })
  if(!rows.length){
    const row=document.createElement('li')
    row.textContent='暂无动态'
    rows.push(row)
  }
  el('events').replaceChildren(...rows)
  form.hidden=!data.canComment
  el('time').textContent='本次共享剩余约 '+Math.ceil(data.remaining/60000)+' 分钟'
}
async function request(url,options){
  const controller=new AbortController()
  const timeout=setTimeout(()=>controller.abort(),6000)
  try{return await fetch(url,{...options,signal:controller.signal,credentials:'omit',redirect:'error'})}
  finally{clearTimeout(timeout)}
}
async function poll(){
  if(!token||(expires&&Date.now()>=expires))return ended()
  try{
    const response=await request('/snapshot',{headers})
    if(response.status===401||response.status===403)return ended()
    if(!response.ok)throw new Error()
    render(await response.json())
  }catch{
    connection('正在重连',false)
    el('time').textContent='连接中断，当前显示上次同步的数据'
    expires=Math.min(expires||Infinity,Date.now()+30000)
  }
  setTimeout(poll,2400)
}
form.onsubmit=async event=>{
  event.preventDefault()
  const text=el('message').value.trim()
  if(!online||sending||!text)return
  sending=true
  button.disabled=true
  el('notice').textContent='正在发送…'
  try{
    const response=await request('/feedback',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({text})})
    if(response.status===429){el('notice').textContent='请稍等两秒再发送';return}
    if(!response.ok)throw new Error()
    if(el('message').value.trim()===text)el('message').value=''
    el('notice').textContent='留言已发送'
  }catch{el('notice').textContent='发送失败，请检查连接'}
  finally{sending=false;button.disabled=!online}
}
poll()
</script></body></html>`
}
