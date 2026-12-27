import { useState } from 'react'
import { History, Check } from 'lucide-react'
import { api } from './model'
import { tr, locale } from './i18n'
import { diagnostic } from './diagnostics'

export type Lesson = {
  id: string
  time: number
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
          {busy ? tr('查找中…', 'Searching…') : tr('查找同题记录', 'Find matching tasks')}
        </button>
      </div>
      <p>
        {tr(
          '只查本机，不调用模型。选择后，本机拟稿会参考退回意见和修正片段。不会沿用旧票。',
          'Search this computer without calling a model. Select feedback and corrections to guide local drafting. This does not transfer prior votes.',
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
            '没有匹配记录。请核对任务原文、上游任务和团队设置。',
            'No matches. Check the exact prompt, parent task and team.',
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
            {item.findings.map((f, i) => (
              <p key={i}>{f}</p>
            ))}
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
          </article>
        )
      })}
    </section>
  )
}
