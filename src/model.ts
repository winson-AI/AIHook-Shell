export type Mode = 'live' | 'demo'
export type View =
  | 'team'
  | 'accounts'
  | 'local'
  | 'library'
  | 'devices'
  | 'nearby'
  | 'history'
  | 'settings'
  | 'agent'
  | 'detail'
  | 'mode'
  | 'rounds'
  | 'activity'
  | 'mic'
  | 'confirm'
export type Provider = 'ollama' | 'openai' | 'anthropic' | 'gemini' | 'a2a' | 'mcp' | 'cli'
export type Endpoint = {
  id: string
  name: string
  kind: Provider
  model: string
  url: string
  hasKey?: boolean
}
export type Skill = { id: string; name: string; text: string }
export type Tool = { name: string; description: string; inputSchema: unknown }
export type Agent = { id: string; name: string; role: string; auditorId: string; auditorName: string }
export type Equipment = { id: string; name: string; kind: 'android' | 'ios' | 'usb'; status: string }
export type Session = {
  active: boolean
  transport?: string
  url?: string
  expiresAt?: number
  clients?: number
}
export type Attachment = { name: string; type: string; text?: string; dataUrl?: string }
export type Stage = 'brief' | 'brainstorm' | 'debate' | 'audit' | 'revise' | 'synthesis' | 'complete'
export type Log = {
  stage: Stage
  kind: 'status' | 'message' | 'review' | 'result' | 'feedback'
  agentId?: string
  round: number
  text: string
  verdict?: 'pass' | 'revise'
  time: number
}
export type Status = 'completed' | 'needs_review' | 'running' | 'cancelled' | 'failed'
export type RecordHead = { id: string; title: string; status: Status; mode: Mode; createdAt: number }
export type Task = RecordHead & {
  prompt: string
  participants: Agent[]
  events: Log[]
  result: string
  maxRounds: number
  files: string[]
  skills: string[]
  error?: string
  parentTitle?: string
}
export type NearbyState =
  | { active: false }
  | {
      active: true
      name: string
      url: string
      pin: string
      fp: string
      expiresAt: number
      clients: number
      advertising: boolean
      harmonyUsb?: boolean
      desktopUrl: string
      desktopToken: string
      agent?: { id: string; name: string }
    }
export type Snapshot = {
  nearby?: NearbyState
  endpoints: Endpoint[]
  skills: Skill[]
  session: Session
  history: RecordHead[]
  task: Task | null
  runningId?: string
  storageError?: string
}
export const stageNames: Record<Stage, string> = {
  brief: '任务拆解',
  brainstorm: '独立提案',
  debate: '交叉讨论',
  audit: '交叉审计',
  revise: '修改方案',
  synthesis: '汇总方案',
  complete: '最终结果',
}
export const statuses: Record<Status, string> = {
  completed: '已完成',
  needs_review: '待复核',
  running: '协作中',
  cancelled: '已停止',
  failed: '执行失败',
}
export const kinds: Record<Provider, string> = {
  cli: '本地 CLI',
  ollama: '本机 Ollama',
  openai: 'OpenAI 兼容',
  anthropic: 'Anthropic',
  gemini: 'Gemini',
  a2a: 'A2A',
  mcp: 'MCP',
}
export const roles = ['产品策略', '技术架构', '体验设计', '数据分析', '自动化', '风险评估']
export const teamFor = (endpoints: { id: string; name: string }[]): Agent[] =>
  endpoints.map(({ id, name }, index) => {
    const auditor = endpoints[(index + 1) % endpoints.length]
    return { id, name, role: roles[index], auditorId: auditor.id, auditorName: auditor.name }
  })
export const demoAgents = ['Claude Code', 'Codex', 'Gemini', 'DeepSeek', 'OpenClaw', 'Hermes'].map(
  (name, i) => ({ id: 'demo-' + i, name }),
)
export const demoTeam = teamFor(demoAgents)
export const clock = (time: number) =>
  new Date(time).toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
export async function api<T>(path: string, data?: unknown, signal?: AbortSignal): Promise<T> {
  const result = await fetch('/api/' + path, {
    method: data ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', 'X-AIHook': '1' },
    body: data ? JSON.stringify(data) : undefined,
    signal,
  })
  if (!result.headers.get('Content-Type')?.includes('application/json'))
    throw Error('本地服务未就绪，请通过 npm run dev 或 npm start 启动。')
  const value = await result.json()
  if (!result.ok) throw Error(value.error || '请求失败')
  return value
}
export function download(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name + '.md'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}
