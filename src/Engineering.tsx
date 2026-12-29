import { useEffect, useState } from 'react'
import { api } from './model'
import { tr } from './i18n'
type Review = { verdict: string; reason: string }
type Job = {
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
  usage: { provider: string; stage: string; inputTokens: number; outputTokens: number }[]
}
export default function Engineering() {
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
        if (!['ready', 'approval', 'blocked', 'accepted'].includes(data.phase))
          timer = window.setTimeout(load, 1500)
      } catch (e) {
        if (!stopped) fail((e as Error).message)
      }
    }
    void load()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [busy])
  async function submit(action: string) {
    working(true)
    fail('')
    try {
      set(await api<Job>('engineering', { action, id: job?.id, approved: true }))
    } catch (e) {
      fail((e as Error).message)
    } finally {
      working(false)
    }
  }
  if (!job) return <p>{error}</p>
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
      .reduce((n, u) => n + u.inputTokens + u.outputTokens, 0)
  return (
    <section className="lesson-choice stack" style={{ overflowWrap: 'anywhere' }}>
      <h3>
        {tr('工程协作', 'Engineering')} · {labels[job.phase]}
      </h3>
      <div>{job.goal}</div>
      <small>{job.project}</small>
      <p>
        {tr(
          '本机 Qwen4 拟稿并预审。Codex 修改，Gemini 按需审计。选定源码和建议会发送至云端。',
          'Local Qwen4 drafts and prechecks. Codex edits. Gemini audits on demand. Selected code and suggestions go to cloud providers.',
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
      {job.draft && <p>Qwen4 · {job.draft}</p>}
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
          Qwen4 · {job.review.verdict} · {job.review.reason}
        </p>
      )}
      {job.cross && (
        <p>
          Gemini · {job.cross.verdict} · {job.cross.reason}
        </p>
      )}
      <small>
        {tr('本地', 'Local')} {tokens(true)} · {tr('云端', 'Cloud')} {tokens(false)} tokens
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
            {job.audit ? ' + Gemini' : ''}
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
  )
}
