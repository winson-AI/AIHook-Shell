import { useState } from 'react'
import { History, Check } from 'lucide-react'
import { api } from './model'
import { tr, locale } from './i18n'
import { diagnostic } from './diagnostics'

export type Lesson = {
  id: string
  time: number
  transfer?: boolean
  fingerprint: string
  findings: string[]
  correction: string
  constraint?: { guard: string; gate: string; step?: string }
}
export type Selection = { context: string; lesson: Lesson }

export function Lessons({
  context,
  selected,
  select,
  disabled,
}: {
  context: string
  selected?: Lesson
  select: (choice?: Selection) => void
  disabled: boolean
}) {
  const [items, setItems] = useState<Lesson[]>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const find = async () => {
    setBusy(true)
    setError('')
    try {
      const { matches } = await api<{ matches: Lesson[] }>('lessons', JSON.parse(context))
      setItems(matches)
    } catch (err) {
      setError(diagnostic((err as Error).message))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="lesson-choice">
      <div className="row spread">
        <b>
          <History size={15} />
          {tr('历史修订经验', 'Revision lessons')}
        </b>
        <button className="link" onClick={find} disabled={busy || disabled}>
          {busy ? tr('查找中…', 'Searching…') : tr('查找修订经验', 'Find revision lessons')}
        </button>
      </div>
      <p>
        {tr(
          '只查本机，选中后用于拟稿。同题可参考修订片段，跨任务最多补一条检查点，跳过已覆盖的要求。两位审计员重新投票。',
          'Search locally and select guidance for drafting. Exact matches can supply corrections. Other tasks can suggest one generic check for a gap. Both reviewers vote again.',
        )}
      </p>
      {error && (
        <p className="warn" role="alert">
          {error}
        </p>
      )}
      {items?.length === 0 && (
        <p role="status">
          {tr(
            '未找到适用的修订经验，可以直接拟稿。',
            'No applicable lessons. You can draft without history.',
          )}
        </p>
      )}
      {(items ?? (selected ? [selected] : [])).map((item) => {
        const active = selected?.fingerprint === item.fingerprint
        return (
          <article key={item.id}>
            <div className="row spread">
              <small>
                {new Date(item.time).toLocaleString(locale())} · {item.id.slice(0, 8)}
              </small>
              <button
                className="soft"
                aria-pressed={active}
                onClick={() => select(active ? undefined : { context, lesson: item })}
              >
                {active && <Check size={14} />}
                {active ? tr('已选择', 'Selected') : tr('用于拟稿', 'Use for draft')}
              </button>
            </div>
            <b>
              {item.transfer
                ? tr('跨任务 · 仅通用检查点', 'Cross-task · Generic checks only')
                : tr('同题修订', 'Same-task correction')}
            </b>
            {item.findings.map((f, i) => (
              <p key={i}>{f}</p>
            ))}
            {!item.transfer && (
              <details>
                <summary>{tr('查看修正片段', 'Show correction')}</summary>
                <p>{item.correction}</p>
                {item.constraint?.step && (
                  <p>
                    {tr('复核示例 · ', 'Example step · ')}
                    {item.constraint.step}
                  </p>
                )}
              </details>
            )}
          </article>
        )
      })}
    </section>
  )
}
