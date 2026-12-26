import { tr } from './i18n'
import { useState } from 'react'
import { Check, ChevronRight, CirclePlus, Link2, Radio, ShieldCheck, Users } from 'lucide-react'
import { type Agent, type Discussion, type Mode, roles, teamFor } from './model'
import { Logo, Tick } from './ui'
type Member = { id: string; name: string }
export function TeamPanel({
  pool,
  team,
  discussion,
  save,
  mode,
  connect,
}: {
  pool: Member[]
  team: Agent[]
  discussion: Discussion
  save: (t: Agent[], strategy: Discussion) => void
  mode: Mode
  connect: () => void
}) {
  const [members, setMembers] = useState(team)
  const [strategy, setStrategy] = useState(discussion)
  const toggle = (user: Member) => {
    const remaining = members.filter((m) => m.id !== user.id)
    const updated = remaining.length === members.length ? [...remaining, user] : remaining
    const next = teamFor(updated).map((m) => {
      const old = members.find((o) => o.id === m.id)
      return old ? { ...m, role: old.role } : m
    })
    setMembers(next)
  }
  return (
    <div className="stack">
      <div className="row spread">
        <h3>
          {tr('协作成员 ·', 'Team ·')} {members.length} / 6
        </h3>
        {mode === 'live' && (
          <button className="link" onClick={connect}>
            <CirclePlus />
            {tr('添加连接', 'Add connection')}
          </button>
        )}
      </div>
      <p className="muted">
        {mode === 'demo'
          ? tr(
              '正在使用模拟成员，切换到实时模式可使用自己的账号。',
              'These are demo agents. Switch to live mode to use your accounts.',
            )
          : tr(
              '选择 2 至 6 个连接。第一位成员负责汇总，建议采用不同的服务商交叉审计。',
              'Choose 2–6 connections. The first agent merges proposals. Use different providers for independent reviews.',
            )}
      </p>
      <div className="members">
        {pool.map((a) => {
          const on = members.some((m) => m.id === a.id)
          return (
            <button
              key={a.id}
              className={'choice ' + (on ? 'on' : '')}
              disabled={!on && members.length === 6}
              onClick={() => toggle(a)}
            >
              <Logo name={a.name} />
              <b>{a.name}</b>
              <Tick on={on} />
            </button>
          )
        })}
      </div>
      {members.length >= 2 && (
        <>
          <div className="discussion-picker">
            <h3>{tr('讨论方式', 'Discussion')}</h3>
            <div className="row" role="group" aria-label={tr('讨论方式', 'Discussion')}>
              {(['shared', 'focused'] as const).map((key) => (
                <button
                  key={key}
                  aria-pressed={strategy === key}
                  className={'choice flex ' + (strategy === key ? 'on' : '')}
                  onClick={() => setStrategy(key)}
                >
                  <b>
                    {key === 'shared'
                      ? tr('全员讨论', 'Open discussion')
                      : tr('定向讨论', 'Focused discussion')}
                  </b>
                  <Tick on={strategy === key} />
                </button>
              ))}
            </div>
            <p className="muted">
              {mode === 'live' &&
                tr(
                  '按需审计由汇总者对比各提案。以下回应方式仅用于完整审计。',
                  'In adaptive review the lead compares proposals. These replies apply to full review only. ',
                )}
              {strategy === 'shared'
                ? tr(
                    '每位成员阅读全部提案，自选同伴回应。',
                    'Each member reads all proposals and chooses which ideas to address.',
                  )
                : tr(
                    '每轮回应一位同伴，逐字引用对方提案，说明采纳、调整或质疑的理由。引用无效需修订。',
                    'Each member quotes one assigned peer per round and explains why they accept, adapt or challenge the idea. Invalid quotes require revision.',
                  )}
            </p>
            {strategy === 'focused' && (
              <details>
                <summary>{tr('首轮回应安排', 'First-round assignments')}</summary>
                <ul>
                  {members.map((m, i) => (
                    <li key={m.id}>
                      {m.name} {tr('回应', 'responds to')} <b>{members[(i + 1) % members.length].name}</b>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
          <h3 className="row">
            <ShieldCheck />
            {tr('角色与审计员', 'Roles and reviewers')}
          </h3>
          <div className="member-table">
            {members.map((m, i) => (
              <div key={m.id}>
                <div className="row">
                  <Logo name={m.name} size={20} />
                  <b>{m.name}</b>
                </div>
                <input
                  aria-label={m.name + tr(' 分工', ' role')}
                  maxLength={40}
                  value={m.role}
                  placeholder={roles()[i]}
                  onChange={(e) =>
                    setMembers(members.map((o, j) => (j === i ? { ...o, role: e.target.value } : o)))
                  }
                />
                <select
                  aria-label={m.name + tr(' 的审计员', ' reviewer')}
                  value={m.auditorId}
                  onChange={(e) =>
                    setMembers(
                      members.map((o, j) =>
                        j === i
                          ? {
                              ...o,
                              auditorId: e.target.value,
                              auditorName: pool.find((a) => a.id === e.target.value)!.name,
                            }
                          : o,
                      ),
                    )
                  }
                >
                  {pool
                    .filter((a) => a.id !== m.id)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} {tr('审计', '· Reviewer')}
                      </option>
                    ))}
                </select>
              </div>
            ))}
          </div>
        </>
      )}
      <button
        className="primary"
        disabled={members.length < 2}
        onClick={() =>
          save(
            members.map((m, i) => ({ ...m, role: m.role.trim() || roles()[i] })),
            strategy,
          )
        }
      >
        <Check />
        {tr('应用到下一次协作', 'Apply to next task')}
      </button>
    </div>
  )
}
export function ModePanel({
  mode,
  change,
  connect,
  count,
}: {
  mode: Mode
  change: (m: Mode) => void
  connect: () => void
  count: number
}) {
  return (
    <div className="stack">
      <button className={'choice ' + (mode === 'demo' ? 'on' : '')} onClick={() => change('demo')}>
        <Users />
        <div>
          <b>{tr('演示模式', 'Demo')}</b>
          <p>
            {tr(
              '使用内置脚本模拟协作，无需账号，不调用外部模型。',
              'Try a scripted session offline. No account or external model required.',
            )}
          </p>
        </div>
        <Tick on={mode === 'demo'} />
      </button>
      <button className={'choice ' + (mode === 'live' ? 'on' : '')} onClick={() => change('live')}>
        <Radio />
        <div>
          <b>
            {tr('实时模式 ·', 'Live ·')} {count} {tr('个连接', 'connections')}
          </b>
          <p>
            {tr(
              '使用自己的 CLI 或 API 账号。提交后，多轮请求可能产生费用。',
              'Use your own CLI or API accounts. Multiple rounds may incur charges.',
            )}
          </p>
        </div>
        <Tick on={mode === 'live'} />
      </button>
      <button className="soft" onClick={connect}>
        <Link2 />
        {tr('管理智能体连接', 'Manage agents')} <ChevronRight />
      </button>
    </div>
  )
}
export function RoundsPanel({
  rounds,
  change,
  mode,
}: {
  rounds: number
  change: (n: number) => void
  mode: Mode
}) {
  return (
    <div className="stack">
      <h3>{tr('最多审计轮数', 'Review limit')}</h3>
      <div className="row">
        {[1, 2, 3].map((n) => (
          <button key={n} className={'choice flex ' + (rounds === n ? 'on' : '')} onClick={() => change(n)}>
            {n} {tr('轮', n === 1 ? 'round' : 'rounds')}
            <Tick on={rounds === n} />
          </button>
        ))}
      </div>
      <p className="muted">
        {mode === 'live'
          ? tr(
              '提交时可设置预算和审计方式。按需审计默认对修订稿做增量复查，重点核对改动和未决意见。完整审计保留逐人讨论和分轮复核。每版新稿都需全体终审通过。',
              'Set budgets and review mode before sending. Adaptive review focuses subsequent checks on changes and open issues. Full review keeps individual replies and separate checks. Every new draft needs unanimous final approval.',
            )
          : tr(
              '每轮先交叉讨论，再由指定审计员核对证据。汇总稿还会接受终审。任一项未通过会进入修订，达到上限后保留草稿并标记待复核。',
              'Each round includes a discussion and an independent review. The merged result gets a final check. Failed reviews trigger revisions. At the limit, unresolved drafts are flagged for review.',
            )}
      </p>
    </div>
  )
}
