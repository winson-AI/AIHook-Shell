import { tr, locale } from './i18n'
export type Mode = 'live' | 'demo'
export type Discussion = 'shared' | 'focused'
export type AuditMode = 'adaptive' | 'full'
export type View =
  | 'workflow'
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
  | 'recheck'
  | 'resume'
  | 'editReview'
export type Provider = 'ollama' | 'openai' | 'anthropic' | 'gemini' | 'a2a' | 'mcp' | 'cli'
export type Endpoint = {
  id: string
  name: string
  kind: Provider
  model: string
  url: string
  hasKey?: boolean
  restored?: boolean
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
export type Blocker = { id: string; name: string; round: number; final: boolean; text: string }
export type Log = {
  stage: Stage
  kind: 'status' | 'message' | 'review' | 'result' | 'feedback'
  agentId?: string
  messageId?: string
  previousId?: string
  replyTo?: string
  reply?: { decision: 'accept' | 'adapt' | 'challenge'; quote: string; reason: string; adopted?: boolean }
  replyError?: boolean
  amended?: boolean
  reused?: boolean
  localDraft?: string
  reviewCorrection?: boolean
  deltaOnly?: boolean
  evidence?: string
  cacheHit?: boolean
  cacheAuthor?: string
  ruleErrors?: string[]
  final?: boolean
  round: number
  text: string
  verdict?: 'pass' | 'revise'
  checked?: string[]
  issueId?: string
  time: number
}
export type Status = 'completed' | 'needs_review' | 'running' | 'cancelled' | 'failed'
export type Usage = {
  calls: number
  inputTokens: number
  outputTokens: number
  cachedTokens: number
  estimatedCalls: number
  stop?: 'tokens' | 'calls' | 'unchanged' | 'rules'
}
export type RequestUsage = {
  name: string
  stage: string
  tier?: 'light' | 'standard' | 'local'
  incrementalAudit?: boolean
  deltaReview?: boolean
  inFlight?: boolean
  model?: string
  inputTokens: number
  outputTokens: number
  cachedTokens: number
  estimated: boolean
  reused: boolean
  savedBytes: number
  failed: boolean
}
export type RecordHead = {
  id: string
  title: string
  status: Status
  mode: Mode
  createdAt: number
  usage?: Usage
  tokenBudget?: number
  callBudget?: number
  auditMode?: AuditMode
  incremental?: boolean
}
export type Task = RecordHead & {
  discussion?: Discussion
  compactCli?: boolean
  preflightModel?: string
  autoRepair?: boolean
  autoRules?: boolean
  acceptance?: ReturnType<typeof import('../server/acceptance.mjs').inferRules>
  sharedCache?: boolean
  cacheHit?: boolean
  ruleErrors?: string[]
  requests?: RequestUsage[]
  resume?: {
    failed: string[]
    saved: number
    retryAt?: number
    persistent?: boolean
    restarted?: boolean
  }
  prompt: string
  participants: Agent[]
  events: Log[]
  result: string
  maxRounds: number
  files: string[]
  skills: string[]
  error?: string
  parentTitle?: string
  handoff?: Blocker[]
  pending?: Blocker[]
  canRecheck?: boolean
  canReviewDraft?: boolean
  editOf?: string
  reviewAction?: 'reuse' | 'issued' | 'delta' | 'full'
  reuseAudits?: boolean
  receiptDays?: number
  restoredReceipt?: boolean
  lesson?: import('./Lessons').Lesson
  receipt?: import('./Receipt').Receipt
  recheckOf?: string
  amended?: boolean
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
  engineeringEnabled?: boolean
  nearby?: NearbyState
  lightModels?: { codex?: string; gemini?: string }
  preflightModel?: string
  endpoints: Endpoint[]
  skills: Skill[]
  session: Session
  history: RecordHead[]
  task: Task | null
  runningId?: string
  receiptStore?: { count: number; restored: number; notice?: string }
  storageError?: string
}
export const stageNames = (): Record<Stage, string> => ({
  brief: tr('任务拆解', 'Task overview'),
  brainstorm: tr('独立提案', 'Proposals'),
  debate: tr('交叉讨论', 'Discussion'),
  audit: tr('交叉审计', 'Peer review'),
  revise: tr('修改方案', 'Revisions'),
  synthesis: tr('汇总方案', 'Synthesis'),
  complete: tr('最终结果', 'Final result'),
})
export const statuses = (): Record<Status, string> => ({
  completed: tr('已完成', 'Completed'),
  needs_review: tr('待复核', 'Needs review'),
  running: tr('协作中', 'In progress'),
  cancelled: tr('已停止', 'Stopped'),
  failed: tr('执行失败', 'Failed'),
})
export const kinds = (): Record<Provider, string> => ({
  cli: tr('本地 CLI', 'Local CLI'),
  ollama: tr('本机 Ollama', 'Local Ollama'),
  openai: tr('OpenAI 兼容', 'OpenAI-compatible'),
  anthropic: 'Anthropic',
  gemini: 'Gemini',
  a2a: 'A2A',
  mcp: 'MCP',
})
export const roles = () => [
  tr('产品策略', 'Strategy'),
  tr('技术架构', 'Architecture'),
  tr('体验设计', 'Design'),
  tr('数据分析', 'Analytics'),
  tr('自动化', 'Automation'),
  tr('风险评估', 'Risk'),
]
export const teamFor = (endpoints: { id: string; name: string }[]): Agent[] =>
  endpoints.map(({ id, name }, index) => {
    const auditor = endpoints[(index + 1) % endpoints.length]
    return { id, name, role: roles()[index], auditorId: auditor.id, auditorName: auditor.name }
  })
export const demoAgents = ['Claude Code', 'Codex', 'Gemini', 'DeepSeek', 'OpenClaw', 'Hermes'].map(
  (name, i) => ({ id: 'demo-' + i, name }),
)

export const clock = (time: number) =>
  new Date(time).toLocaleTimeString(locale(), {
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
    throw Error(
      tr(
        '本地服务未就绪，请通过 npm run dev 或 npm start 启动。',
        'Local service unavailable. Start the launcher or run npm start.',
      ),
    )
  const value = await result.json()
  if (!result.ok) throw Error(value.error || tr('请求失败', 'Request failed'))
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
