import { diagnostic } from './diagnostics'
import { tr } from './i18n'
import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import {
  X,
  Bot,
  ShieldCheck,
  CircleAlert,
  Check,
  LoaderCircle,
  Users,
  Cable,
  BookOpen,
  Network,
  Settings2,
  History,
  Bolt,
  Radio,
  ScanLine,
  Mic,
  MessageCircle,
  PhoneCall,
  RotateCcw,
} from 'lucide-react'
import claude from '@lobehub/icons-static-svg/icons/claude-color.svg'
import openai from '@lobehub/icons-static-svg/icons/openai.svg'
import gemini from '@lobehub/icons-static-svg/icons/gemini-color.svg'
import deepseek from '@lobehub/icons-static-svg/icons/deepseek-color.svg'
import openclaw from '@lobehub/icons-static-svg/icons/openclaw-color.svg'
import hermes from '@lobehub/icons-static-svg/icons/hermesagent.svg'
import opencode from '@lobehub/icons-static-svg/icons/opencode.svg'
import ollama from '@lobehub/icons-static-svg/icons/ollama.svg'
import mcp from '@lobehub/icons-static-svg/icons/mcp.svg'
import openhands from '@lobehub/icons-static-svg/icons/openhands-color.svg'
import cursor from '@lobehub/icons-static-svg/icons/cursor.svg'
import qoder from '@lobehub/icons-static-svg/icons/qoder-color.svg'
import trae from '@lobehub/icons-static-svg/icons/trae-color.svg'
import gemma from '@lobehub/icons-static-svg/icons/gemma-color.svg'
import qwen from '@lobehub/icons-static-svg/icons/qwen-color.svg'
import kiro from '@lobehub/icons-static-svg/icons/kiro-color.svg'
import antigravity from '@lobehub/icons-static-svg/icons/antigravity-color.svg'
import devin from '@lobehub/icons-static-svg/icons/devin-color.svg'
import type { View } from './model'
const brands: [RegExp, string, string, boolean?][] = [
  [/cursor/i, cursor, '#a4c9ff', true],
  [/qoder/i, qoder, '#a4c9ff'],
  [/trae/i, trae, '#a4c9ff'],
  [/gemma/i, gemma, '#a4c9ff'],
  [/qwen/i, qwen, '#a4c9ff'],
  [/kiro/i, kiro, '#a4c9ff'],
  [/antigravity/i, antigravity, '#a4c9ff'],
  [/devin/i, devin, '#a4c9ff'],
  [/claude|anthropic/i, claude, '#fb916b'],
  [/codex|openai|gpt/i, openai, '#5de5bf', true],
  [/gemini/i, gemini, '#a88cff'],
  [/deepseek/i, deepseek, '#6096ff'],
  [/openclaw/i, openclaw, '#ff707f'],
  [/hermes/i, hermes, '#edbd67', true],
  [/opencode/i, opencode, '#dadfff', true],
  [/ollama/i, ollama, '#e2eeff', true],
  [/mcp/i, mcp, '#dedbff', true],
  [/openhands/i, openhands, '#f1ba5e'],
]
const brand = (name: string) => brands.find(([pattern]) => pattern.test(name))
export const tone = (name: string) => ({ '--tone': brand(name)?.[2] || '#a29afa' }) as CSSProperties
export function Logo({ name, size = 24, tile = false }: { name: string; size?: number; tile?: boolean }) {
  const info = brand(name)
  return (
    <span className={'brand' + (tile ? ' tile' : '')} style={{ ...tone(name), width: size, height: size }}>
      {info ? (
        info[3] ? (
          <i style={{ maskImage: 'url("' + info[1] + '")' }} />
        ) : (
          <img src={info[1]} alt="" />
        )
      ) : (
        <Bot size={size * 0.72} />
      )}
    </span>
  )
}
const panels = () =>
  ({
    workflow: [Network, tr('工作流程', 'Workflow')],
    team: [Users, tr('团队编排', 'Team')],
    local: [ScanLine, tr('本机智能体', 'Local agents')],
    accounts: [Bot, tr('智能体连接', 'Agent connections')],
    devices: [Cable, tr('设备互联', 'Device connections')],
    nearby: [PhoneCall, tr('附近通话', 'Nearby calls')],
    history: [History, tr('任务历史', 'Task history')],
    library: [BookOpen, tr('工具与技能', 'Tools and skills')],
    settings: [Settings2, tr('工作台设置', 'Workspace settings')],
    agent: [Network, tr('智能体详情', 'Agent details')],
    detail: [MessageCircle, tr('协作详情', 'Discussion details')],
    mode: [Radio, tr('运行模式', 'Run mode')],
    rounds: [ShieldCheck, tr('审计设置', 'Review settings')],
    activity: [Bolt, tr('协作记录', 'Activity log')],
    mic: [Mic, tr('语音输入', 'Voice input')],
    confirm: [Radio, tr('确认实时协作', 'Confirm live task')],
    editReview: [ShieldCheck, tr('修改或重新复核', 'Edit or review again')],
    recheck: [ShieldCheck, tr('确认复核', 'Confirm draft review')],
    resume: [RotateCcw, tr('确认恢复任务', 'Confirm task recovery')],
  }) as const
export function Modal({
  view,
  close,
  children,
  wide = false,
}: {
  view: View
  close: () => void
  children: ReactNode
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [Icon, label] = panels()[view]
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      data-view={view}
      className={wide ? 'dialog wide' : 'dialog'}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="dialog-body">
        <header>
          <Icon size={19} />
          <h2>{label}</h2>
          <button className="icon" aria-label={tr('关闭', 'Close')} onClick={close}>
            <X />
          </button>
        </header>
        <section className="dialog-content">{children}</section>
      </div>
    </dialog>
  )
}
export function ErrorBox({ error }: { error: string }) {
  return error ? (
    <div role="alert" className="error">
      <CircleAlert size={16} />
      {diagnostic(error)}
    </div>
  ) : null
}
export function Wait() {
  return <LoaderCircle size={16} className="spin" />
}
export function Tick({ on }: { on: boolean }) {
  return <span className={'tick ' + (on ? 'on' : '')}>{on && <Check size={14} />}</span>
}
export const getError = (err: unknown) =>
  err instanceof Error
    ? err.message
    : tr('无法完成操作，请重试。', 'Could not complete the action. Try again.')
