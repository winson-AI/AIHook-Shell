import { useState } from 'react'
import { Check, ChevronRight, CirclePlus, Link2, Radio, ShieldCheck, Users } from 'lucide-react'
import { type Agent, type Mode, roles, teamFor } from './model'
import { Logo, Tick } from './ui'
type Member = { id: string; name: string }
export function TeamPanel({
  pool,
  team,
  save,
  mode,
  connect,
}: {
  pool: Member[]
  team: Agent[]
  save: (t: Agent[]) => void
  mode: Mode
  connect: () => void
}) {
  const [members, setMembers] = useState(team)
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
        <h3>协作成员 · {members.length} / 6</h3>
        {mode === 'live' && (
          <button className="link" onClick={connect}>
            <CirclePlus />
            添加连接
          </button>
        )}
      </div>
      <p className="muted">
        {mode === 'demo'
          ? '正在使用模拟成员，切换到实时模式可使用自己的账号。'
          : '选择 2 至 6 个连接。第一位成员负责汇总，建议采用不同的服务商交叉审计。'}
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
          <h3 className="row">
            <ShieldCheck />
            角色与审计员
          </h3>
          <div className="member-table">
            {members.map((m, i) => (
              <div key={m.id}>
                <div className="row">
                  <Logo name={m.name} size={20} />
                  <b>{m.name}</b>
                </div>
                <input
                  aria-label={m.name + ' 分工'}
                  maxLength={40}
                  value={m.role}
                  placeholder={roles[i]}
                  onChange={(e) =>
                    setMembers(members.map((o, j) => (j === i ? { ...o, role: e.target.value } : o)))
                  }
                />
                <select
                  aria-label={m.name + ' 的审计员'}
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
                        {a.name} 审计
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
        onClick={() => save(members.map((m, i) => ({ ...m, role: m.role.trim() || roles[i] })))}
      >
        <Check />
        应用到下一次协作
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
          <b>演示模式</b>
          <p>使用内置脚本模拟协作，无需账号，不调用外部模型。</p>
        </div>
        <Tick on={mode === 'demo'} />
      </button>
      <button className={'choice ' + (mode === 'live' ? 'on' : '')} onClick={() => change('live')}>
        <Radio />
        <div>
          <b>实时模式 · {count} 个连接</b>
          <p>使用自己的 CLI 或 API 账号。提交后，多轮请求可能产生费用。</p>
        </div>
        <Tick on={mode === 'live'} />
      </button>
      <button className="soft" onClick={connect}>
        <Link2 />
        管理智能体连接 <ChevronRight />
      </button>
    </div>
  )
}
export function RoundsPanel({ rounds, change }: { rounds: number; change: (n: number) => void }) {
  return (
    <div className="stack">
      <h3>最多审计轮数</h3>
      <div className="row">
        {[1, 2, 3].map((n) => (
          <button key={n} className={'choice flex ' + (rounds === n ? 'on' : '')} onClick={() => change(n)}>
            {n} 轮<Tick on={rounds === n} />
          </button>
        ))}
      </div>
      <p className="muted">
        每轮先交叉讨论，再由指定审计员核对证据。汇总稿还会接受终审。任一项未通过会进入修订，达到上限后保留草稿并标记待复核。
      </p>
    </div>
  )
}
