import { useEffect, useState, useRef } from 'react'
import { EngineeringFlow } from './FlowPanel'
import { api } from './model'
import { tr } from './i18n'
type Review = { verdict: string; reason: string }
type CLI = 'codex' | 'gemini'
type Routing = {
  editor: CLI
  auditor: CLI
  ollama: string
  codex: string
  gemini: string
  alwaysAudit: boolean
}
export type Job = {
  routing?: Routing
  options?: Record<CLI | 'ollama', string[]>
  auditRequired?: boolean
  checking?: string
  failedPhase?: string
  id: string
  goal: string
  project: string
  context: string
  editable: string[]
  phase: string
  tests: string[]
  ui: string[]
  contracts?: string[]
  corrections?: { before: string; after: string }[]
  originalReview?: Review
  draft?: string
  workspace?: string
  error?: string
  review?: Review
  cross?: Review
  audit?: boolean
  edits?: { file: string; start: number; end: number; text: string }[]
  checks: { name: string; ok: boolean }[]
  usage: {
    provider: string
    stage: string
    model?: string
    unreported?: boolean
    inputTokens?: number
    outputTokens?: number
    cachedTokens?: number
  }[]
}
export default function Engineering({ diagram = false }: { diagram?: boolean }) {
  const [choice, choose] = useState<Routing>()
  const section = useRef<HTMLElement>(null)
  const [job, set] = useState<Job>()
  const [busy, working] = useState(false)
  const [error, fail] = useState('')
  useEffect(() => {
    let stopped = false,
      timer = 0
    async function load() {
      try {
        const data = await api<Job>('engineering')
        if (stopped) return
        set(data)
        if (busy || !['ready', 'approval', 'blocked', 'accepted'].includes(data.phase))
          timer = window.setTimeout(load, 500)
      } catch (e) {
        if (!stopped) {
          fail((e as Error).message)
          if (busy) timer = window.setTimeout(load, 1500)
        }
      }
    }
    void load()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [busy])
  async function submit(action: string) {
    if (diagram) section.current?.closest('.dialog-content')?.scrollTo(0, 0)
    working(true)
    fail('')
    try {
      set(
        await api<Job>('engineering', {
          action,
          id: job?.id,
          approved: true,
          ...(action === 'propose' && choice && { routing: choice }),
        }),
      )
    } catch (e) {
      fail((e as Error).message)
    } finally {
      working(false)
    }
  }
  if (!job) return <p>{error || tr('读取工程进度…', 'Loading engineering progress…')}</p>
  const route = job.phase === 'ready' && choice ? choice : job.routing
  const writer = route?.editor === 'gemini' ? 'Gemini' : 'Codex'
  const reviewer = writer === 'Codex' ? 'Gemini' : 'Codex'
  const labels: Record<string, string> = {
    ready: tr('待确认', 'Ready'),
    approval: tr('等待检查补丁', 'Review patch'),
    accepted: tr('验收通过', 'Accepted'),
    blocked: tr('未通过', 'Blocked'),
    draft: tr('拟稿', 'Drafting'),
    edit: tr('生成补丁', 'Editing'),
    precheck: tr('预审', 'Precheck'),
    repair: tr('本地纠错', 'Local correction'),
    recheck: tr('本地复查', 'Local recheck'),
    verifying: tr('编译与测试', 'Testing'),
    audit: tr('交叉审计', 'Cross-review'),
  }
  const tokens = (local: boolean) =>
    job.usage
      .filter((u) => (u.provider === 'ollama') === local)
      .reduce((n, u) => n + (u.inputTokens ?? 0) + (u.outputTokens ?? 0), 0)
  return (
    <>
      {diagram && <EngineeringFlow job={{ ...job, routing: route }} label={labels[job.phase]} />}
      <section ref={section} className="lesson-choice stack" style={{ overflowWrap: 'anywhere' }}>
        <h3>
          {tr('工程协作', 'Engineering')} · {labels[job.phase]}
        </h3>
        <div>{job.goal}</div>
        {route && job.options && (
          <details open={job.phase === 'ready'}>
            <summary>
              {tr('分工与模型', 'Roles and models')} · {route.ollama} → {writer} → {reviewer}
            </summary>
            <fieldset className="wf-config" disabled={busy || job.phase !== 'ready'}>
              <label>
                {tr('修改补丁', 'Editor')}
                <select
                  value={route.editor}
                  onChange={() => choose({ ...route, editor: route.auditor, auditor: route.editor })}
                >
                  <option value="codex">Codex</option>
                  <option value="gemini">Gemini</option>
                </select>
              </label>
              {(['ollama', 'codex', 'gemini'] as const).map((name) => (
                <label key={name}>
                  {name === 'ollama'
                    ? tr('本地拟稿与预审', 'Local plan and review')
                    : name === route.editor
                      ? writer + ' · ' + tr('修改', 'Edits')
                      : reviewer + ' · ' + tr('审计', 'Review')}
                  <select value={route[name]} onChange={(e) => choose({ ...route, [name]: e.target.value })}>
                    {job.options![name].map((id) => (
                      <option key={id} value={id}>
                        {id || tr('CLI 默认模型', 'CLI default')}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <label>
                <input
                  type="checkbox"
                  checked={route.alwaysAudit}
                  disabled={job.auditRequired}
                  onChange={(e) => choose({ ...route, alwaysAudit: e.target.checked })}
                />
                {tr('强制交叉审计', 'Require cross-review')}
              </label>
            </fieldset>
            <small>
              {tr(
                '可选模型由主机工程配置指定。提交后锁定分工。',
                'The host defines model options. Assignments lock on submission.',
              )}
            </small>
          </details>
        )}
        <small>{job.project}</small>
        <p>
          {tr(
            '本机模型拟稿并预审。' +
              writer +
              ' 修改，' +
              reviewer +
              ' 按需审计。选定源码和建议会发送至云端。',
            'Local drafting and precheck. ' +
              writer +
              ' edits. ' +
              reviewer +
              ' reviews on demand. Selected code and suggestions go to cloud providers.',
          )}
        </p>
        <details>
          <summary>{tr('查看发送范围', 'Preview source')}</summary>
          <pre style={{ whiteSpace: 'pre-wrap' }}>{job.context}</pre>
        </details>
        {job.contracts && (
          <details>
            <summary>
              {tr('自动提取的测试契约', 'Extracted test contracts')} · {job.contracts.length}
            </summary>
            <p>
              {tr(
                '以下测试片段会随选定源码一起发送，请先检查敏感信息。',
                'These excerpts will be sent with the selected source. Check them for sensitive data.',
              )}
            </p>
            {job.contracts.map((item) => (
              <pre style={{ whiteSpace: 'pre-wrap' }} key={item}>
                {item}
              </pre>
            ))}
          </details>
        )}
        {job.originalReview && (
          <details>
            <summary>
              {tr('本地纠错', 'Local corrections')} · {job.corrections?.length ?? 0}
            </summary>
            <p>{job.originalReview.reason}</p>
            {job.corrections?.map(({ before, after }, i) => (
              <p key={i}>
                <code>{before}</code> → <code>{after}</code>
              </p>
            ))}
          </details>
        )}
        {job.draft && (
          <p>
            {route?.ollama ?? 'Qwen4'} · {job.draft}
          </p>
        )}
        {job.edits?.map((e, i) => (
          <details key={i}>
            <summary>
              {e.file} · {e.start ? e.start + '–' + e.end : tr('追加', 'append')}
            </summary>
            <pre style={{ whiteSpace: 'pre-wrap' }}>{e.text}</pre>
          </details>
        ))}
        {job.review && (
          <p>
            {route?.ollama ?? 'Qwen4'} ·{' '}
            {job.review.verdict === 'pass' ? tr('通过', 'Pass') : tr('退回', 'Revise')} · {job.review.reason}
          </p>
        )}
        {job.cross && (
          <p>
            {reviewer} · {job.cross.verdict === 'pass' ? tr('通过', 'Pass') : tr('退回', 'Revise')} ·{' '}
            {job.cross.reason}
          </p>
        )}
        <small>
          {tr('本地', 'Local')} {tokens(true)} · {tr('云端', 'Cloud')} {tokens(false)} tokens{' '}
          {job.usage.some((u) => u.unreported) && tr('（部分未回报）', '(partial)')}
        </small>
        {job.phase === 'ready' && (
          <button className="soft" disabled={busy} onClick={() => submit('propose')}>
            {tr('发送选定代码并生成补丁', 'Send selected code and draft edits')}
          </button>
        )}
        {job.phase === 'approval' && (
          <>
            <p>
              {tr(
                '确认信任项目和补丁后再运行。构建和测试会在本机副本中执行代码，拥有当前用户权限。',
                'Review and trust the project and patch first. Build and tests execute in a local copy with your user permissions.',
              )}
            </p>
            <small>
              npm run build · {job.tests.join(', ') || 'npm test'} · {job.ui.join(', ')}{' '}
              {job.audit ? ' + ' + reviewer : ''}
            </small>
            <button className="soft" disabled={busy} onClick={() => submit('verify')}>
              {tr('确认补丁并运行验收', 'Approve edits and run checks')}
            </button>
          </>
        )}
        {job.checks.map((c) => (
          <b key={c.name}>
            {c.name} {c.ok ? '✓' : '✗'}
          </b>
        ))}
        {job.workspace && (
          <small>
            {tr('副本', 'Copy')} · {job.workspace}
          </small>
        )}
        {(error || job.error) && <p role="alert">{error || job.error}</p>}
      </section>
    </>
  )
}
