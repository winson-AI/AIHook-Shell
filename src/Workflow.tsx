import { useState } from 'react'
import { language, tr } from './i18n'
import { LanguagePicker } from './LanguagePicker'
import Engineering from './Engineering'
import { TeamFlow } from './FlowPanel'
import type { Agent, Task, View } from './model'

export function Workflow({
  task,
  team,
  engineering,
  navigate,
}: {
  navigate: (v: View) => void
  task: Task | null
  team: Agent[]
  engineering: boolean
}) {
  const [panel, select] = useState(engineering ? 'project' : 'team')
  const overview =
    language() === 'zh'
      ? new URL('../docs/workflow.svg', import.meta.url).href
      : new URL('../docs/workflow.en.svg', import.meta.url).href
  return (
    <div className="wf-window">
      <div className="wf-switch">
        <div className="segments">
          {Object.entries({
            team: tr('团队', 'Team'),
            project: tr('工程', 'Engineering'),
            map: tr('全图', 'Overview'),
          }).map(([id, label]) => (
            <button
              key={id}
              aria-pressed={panel === id}
              className={panel === id ? 'active' : ''}
              onClick={() => select(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="wf-links">
          <button onClick={() => navigate('team')}>{tr('团队编排', 'Roles')}</button>
          <button onClick={() => navigate('accounts')}>{tr('连接', 'Connections')}</button>
          <button onClick={() => navigate('devices')}>{tr('设备互联', 'Devices')}</button>
          <button onClick={() => navigate('nearby')}>{tr('附近通话', 'Nearby')}</button>
        </div>
        <div className="top-actions">
          <LanguagePicker compact />
        </div>
      </div>
      {panel === 'map' ? (
        <a href={overview} target="_blank" rel="noreferrer">
          <img
            className="wf-map"
            src={overview}
            alt={tr('输入、协作、验收与经验闭环', 'Input, collaboration, checks and feedback loop')}
          />
        </a>
      ) : panel === 'team' ? (
        <TeamFlow task={task} team={team} />
      ) : engineering ? (
        <Engineering diagram />
      ) : (
        <div className="wf-panel">
          <h3>{tr('启用工程协作', 'Enable engineering')}</h3>
          <p>
            {tr(
              '在可信项目中设置 AIHOOK_ENGINEERING_SPEC 并重启服务，指定源码范围和测试。',
              'Set AIHOOK_ENGINEERING_SPEC and restart the service to select source and tests in a trusted project.',
            )}
          </p>
          <a
            href={
              language() === 'zh'
                ? 'https://github.com/winson-AI/AIHook-Shell/blob/main/docs/connectors.md'
                : 'https://github.com/winson-AI/AIHook-Shell/blob/main/docs/connectors.en.md'
            }
            target="_blank"
            rel="noreferrer"
          >
            {tr('查看配置说明', 'Setup guide')}
          </a>
        </div>
      )}
    </div>
  )
}
