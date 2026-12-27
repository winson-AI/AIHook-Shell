import { useEffect, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { locale, tr } from './i18n'
import { usageSummary } from './Budget'
import type { Task } from './model'
import { Wait } from './ui'

export function CheckpointNotice() {
  return (
    <p className="muted">
      {tr(
        '纯文本任务的断点以明文保存在本机，不保存登录凭据。可跨重启恢复，直到任务完成、取消或删除。',
        'This text-only task saves a plain-text checkpoint locally without login credentials. It survives restarts until the task finishes, is cancelled or is deleted.',
      )}
    </p>
  )
}

function Progress({ task }: { task: Task }) {
  if (!task.resume) return null
  const { saved, failed, restarted } = task.resume
  return (
    <div className="flex retry-progress">
      <b>{tr(`已保留 ${saved} 份响应`, `${saved} ${saved === 1 ? 'response' : 'responses'} saved`)}</b>
      <p>
        {failed.length
          ? (restarted ? tr('待补发', 'Pending') : tr('待重试', 'To retry')) +
            ' · ' +
            failed.join(tr('、', ', '))
          : tr('从下一步继续', 'Continue from the next step')}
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
  const { persistent, restarted } = task.resume
  const connections = [...new Set(task.participants.flatMap((p) => [p.name, p.auditorName]))]
  return (
    <div className="stack">
      <h3>{task.title}</h3>
      <Progress task={task} />
      <p>
        {tr(
          '复用已保留的响应，仅补发失败或未完成的请求，再继续余下步骤。调用次数和 token 用量计入原任务预算。后续请求可能产生费用。',
          'Reuse saved responses, retry only failed or unfinished requests and continue the remaining steps. Calls and tokens count toward the original task budget. Further requests may incur charges.',
        )}
      </p>
      {task.reviewAction === 'delta' ? (
        <p className="warn">
          {tr(
            '增量复核只能在原凭证有效期内继续。重启工作台或移除连接后，需重新提交。',
            'Resume this change review before the original receipt expires. Restarting or removing a connection requires resubmission.',
          )}
        </p>
      ) : persistent || restarted ? (
        <>
          {restarted && connections.length > 0 && (
            <p>
              {tr('将还原的连接', 'Connections to restore')} · {connections.join(tr('、', ', '))}
            </p>
          )}
          {task.preflightModel && (
            <p>
              {tr('请保持原本地预审模型', 'Keep the original local preflight model')} · Ollama ·{' '}
              {task.preflightModel}
            </p>
          )}
          {restarted && (
            <p className="warn">
              {tr(
                '服务已重启，请核对本机 CLI 登录账号。确认后按原模型绑定自动还原连接，无需手动重连。同名连接冲突或轻量模型配置已更改时无法恢复。',
                'The service restarted. Check the accounts signed in to your local CLIs. Confirmation restores the original CLI connections and model choices automatically. Conflicting connection names or changed light models can prevent recovery.',
              )}
            </p>
          )}
          <CheckpointNotice />
        </>
      ) : (
        <p className="muted">
          {tr(
            '请在限流暂停后 30 分钟内手动恢复。重启本地服务会清除恢复会话。',
            'Resume manually within 30 minutes of the rate limit. Restarting the local service clears this recovery session.',
          )}
        </p>
      )}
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
        {restarted || !task.resume.failed.length
          ? tr('确认恢复', 'Confirm recovery')
          : tr('确认重试', 'Confirm retry')}
      </button>
    </div>
  )
}
