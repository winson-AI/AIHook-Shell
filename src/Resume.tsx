import { useEffect, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { locale, tr } from './i18n'
import { usageSummary } from './Budget'
import type { Task } from './model'
import { Wait } from './ui'

function Progress({ task }: { task: Task }) {
  if (!task.resume) return null
  const { saved, failed } = task.resume
  return (
    <div className="flex retry-progress">
      <b>{tr(`已保留 ${saved} 份响应`, `${saved} ${saved === 1 ? 'response' : 'responses'} saved`)}</b>
      <p>
        {tr('待重试', 'To retry')} · {failed.join(tr('、', ', '))}
      </p>
      {task.usage && <p>{usageSummary(task)}</p>}
    </div>
  )
}

export function ResumeNotice({ task, open, disabled }: { task: Task; open: () => void; disabled: boolean }) {
  return (
    <div className="retry-notice row">
      <Progress task={task} />
      <button className="soft" onClick={open} disabled={disabled}>
        <RotateCcw />
        {tr('恢复任务', 'Resume task')}
      </button>
    </div>
  )
}

export function ResumeConfirmation({
  task,
  busy,
  pending,
  submit,
}: {
  task: Task | null
  busy: boolean
  pending: boolean
  submit: () => void
}) {
  const retryAt = task?.resume?.retryAt ?? 0
  // Only unlock the button. Sending a request always requires a user click.
  const [now, setNow] = useState(Date.now)
  const waiting = retryAt > now
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(
      () => setNow(Date.now()),
      Math.min(2_147_483_647, Math.max(0, retryAt - Date.now())),
    )
    return () => clearTimeout(timer)
  }, [waiting, retryAt, now])

  if (!task?.resume)
    return (
      <p>
        {tr(
          '恢复会话已失效。请回到任务查看最新状态。',
          'Recovery is no longer available. Check the current task status.',
        )}
      </p>
    )
  return (
    <div className="stack">
      <h3>{task.title}</h3>
      <Progress task={task} />
      <p>
        {tr(
          '仅重试本次受限的连接，复用已保留的响应，再继续余下步骤。调用次数和 token 用量计入原任务预算。后续请求可能产生费用。',
          'Retry only the rate-limited connections, reuse saved responses and continue the remaining steps. Calls and tokens count toward the original task budget. Further requests may incur charges.',
        )}
      </p>
      <p className="muted">
        {tr(
          '请在限流暂停后 30 分钟内手动恢复。重启本地服务会清除恢复会话。',
          'Resume manually within 30 minutes of the rate limit. Restarting the local service clears this recovery session.',
        )}
      </p>
      {waiting && (
        <p className="warn" role="status">
          {tr('可重试时间', 'Retry after')} · {new Date(retryAt).toLocaleString(locale())}{' '}
          {tr('到时请手动确认。', 'Confirm manually when ready.')}
        </p>
      )}
      {busy && !pending && (
        <p className="warn">
          {tr('请先等待当前任务完成或停止。', 'Wait for the running task to finish or stop it.')}
        </p>
      )}
      <button className="primary" disabled={waiting || busy || pending} onClick={submit}>
        {pending ? <Wait /> : <RotateCcw />}
        {tr('确认重试', 'Confirm retry')}
      </button>
    </div>
  )
}
