import { demoTeam, type Log, type Task } from './model'

const start = new Date().setHours(10, 24, 0, 0)
const events: Log[] = []
const add = (entry: Omit<Log, 'time' | 'round'>, round = 1) =>
  events.push({ ...entry, round, time: start + (events.length + 1) * 8000 })
const say = (stage: Log['stage'], messages: string[], round = 1) =>
  messages.forEach((text, i) => add({ stage, kind: 'message', agentId: demoTeam[i].id, text }, round))
const review = (feedback: string[], round: number) =>
  feedback.forEach((text, i) =>
    add(
      {
        stage: 'audit',
        kind: 'review',
        agentId: demoTeam[i].id,
        text,
        verdict: round === 1 && i === 2 ? 'revise' : 'pass',
      },
      round,
    ),
  )
say('brainstorm', [
  '建议聚焦自由行用户，先解决三个问题：去哪玩、怎么排、临时变化怎么办。',
  '把行程规划拆成路线优化和实时调整两个服务，统一接入地图、天气与交通数据。',
  '我会把地图和时间轴放在同一屏。拖动景点，路线、通勤时间和预算同步更新。',
  '建议用行程采纳率衡量规划质量，同时跟踪用户手动调整的次数。',
  '遇到降雨或航班延误时，自动准备备选行程，等用户确认后再替换。',
  '定位权限按需请求。没有网络时，用户仍能查看已保存的行程和紧急联系方式。',
])
say('debate', [
  '赞同 Gemini 的时间轴。先支持单城短途游，首版只需要出行日期、预算和兴趣。',
  '采纳 Hermes 的离线建议，缓存最后一次确认的行程，联网后再提示变化。',
  '结合 OpenClaw 的建议，在时间轴上直接对比新旧方案，支持一键撤销。',
  '行程采纳以用户主动保存为准，排除预览和自动创建的草稿。',
  '仅在已订阅提醒的时段检查天气，短时间内合并重复通知。',
  '建议保留手动选择城市入口，并允许用户删除本地位置记录。',
])
review(
  [
    '目标人群和范围清楚，首版输入可行。',
    '离线和在线状态均有明确方案。',
    '缺少用户拒绝定位权限后的页面路径，请补齐。',
    '采纳率排除了自动创建，定义清楚。',
    '方案替换需要用户确认。',
    '已覆盖离线缓存和权限控制。',
  ],
  1,
)
add(
  {
    stage: 'revise',
    kind: 'message',
    agentId: demoTeam[2].id,
    text: '拒绝定位后直接进入城市搜索，手动选择出发点，保留全部路线规划能力。',
  },
  2,
)
const result = `## AI 旅行助手 · 首版方案

面向单城自由行旅客，帮助用户快速制定一份可修改、可离线查看的行程。

### 从计划到出发

1. **设定偏好**　输入城市、日期、预算和兴趣。拒绝定位时手动搜索出发点。
2. **生成行程**　按营业时间和交通距离排列景点。地图和时间轴联动，拖动景点即可重算路线和预算。
3. **应对变化**　收到天气或航班提醒后对比备选路线。经用户确认再替换，支持撤销。

### 交付与验收

- 将地图、天气和交通数据接入路线优化与行程更新服务。离线保留最后一次确认的版本，允许手动删除。
- 用拒绝定位、行程冲突、离线访问和暴雨改线四类场景做可用性测试。
- 核心指标为主动保存行程的用户占成功生成行程用户的比例，辅以每份行程的手动调整次数。`
add(
  {
    stage: 'synthesis',
    kind: 'message',
    agentId: demoTeam[0].id,
    text: '已整合六份提案，补入手动选址、行程变更确认和四项可用性测试。',
  },
  2,
)
review(
  [
    '单城自由行的三项核心需求均已覆盖。',
    '架构、外部依赖与离线方案一致。',
    '手动选址路径已补齐，允许无定位规划。',
    '指标包含分子与分母，可用于验收。',
    '变更确认与撤销已纳入主流程。',
    '最小化授权，支持本地删除。',
  ].map((t) => '终审通过 · ' + t),
  2,
)
add({ kind: 'result', stage: 'complete', text: result }, 2)
export const example: Task = {
  id: 'example',
  mode: 'demo',
  status: 'completed',
  createdAt: start,
  title: 'AI 旅行助手设计方案',
  prompt: '设计一款 AI 旅行助手，结合用户偏好生成个性化行程，并能根据实时情况动态调整。',
  participants: demoTeam,
  maxRounds: 2,
  files: [],
  skills: [],
  events,
  result,
}
