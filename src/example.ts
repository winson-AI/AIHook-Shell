import { tr } from './i18n'
import { demoAgents, teamFor, type Log, type Task } from './model'

const start = new Date().setHours(10, 24, 0, 0)
export function makeExample(): Task {
  const demoTeam = teamFor(demoAgents)
  const events: Log[] = []
  const add = (entry: Omit<Log, 'time' | 'round' | 'messageId'>, round = 1) => {
    const messageId = 'example-' + (events.length + 1)
    events.push({ ...entry, messageId, round, time: start + (events.length + 1) * 8000 })
    return messageId
  }
  const review = (feedback: string[], sources: string[] | string) =>
    feedback.map((text, i) =>
      add(
        {
          stage: 'audit',
          kind: 'review',
          agentId: demoTeam[i].id,
          replyTo: typeof sources === 'string' ? sources : sources[i],
          final: typeof sources === 'string',
          text,
          verdict: typeof sources !== 'string' && i === 2 ? 'revise' : 'pass',
        },
        typeof sources === 'string' ? 2 : 1,
      ),
    )
  const proposals = [
    tr(
      '建议聚焦自由行用户，先解决三个问题：去哪玩、怎么排、临时变化怎么办。',
      'Start with independent travelers. Help them decide where to go, plan their day and adapt when plans change.',
    ),
    tr(
      '把行程规划拆成路线优化和实时调整两个服务，统一接入地图、天气与交通数据。',
      'Separate route planning from live updates. Give both services access to maps, weather and transit data.',
    ),
    tr(
      '我会把地图和时间轴放在同一屏。拖动景点，路线、通勤时间和预算同步更新。',
      'Put the map and timeline side by side. Dragging a stop should update the route, travel time and budget.',
    ),
    tr(
      '建议用行程采纳率衡量规划质量，同时跟踪用户手动调整的次数。',
      'Measure how often travelers save a suggested trip and how many changes they make.',
    ),
    tr(
      '遇到降雨或航班延误时，自动准备备选行程，等用户确认后再替换。',
      'When rain or flight delays disrupt a trip, prepare a backup route. Ask before replacing the current one.',
    ),
    tr(
      '定位权限按需请求。没有网络时，用户仍能查看已保存的行程和紧急联系方式。',
      'Ask for location only when needed. Keep saved itineraries and emergency contacts available offline.',
    ),
  ]
  const origins = proposals.map((text, i) =>
    add({ stage: 'brainstorm', kind: 'message', agentId: demoTeam[i].id, text }),
  )
  const replies: [NonNullable<Log['reply']>['decision'], string, string][] = [
    [
      'adapt',
      tr('跨城市调度会增加首版的交通数据依赖。', 'Multi-city support needs additional transit data.'),
      tr(
        '保留路线规划和实时调整，先支持单城短途游。首版收集出行日期、预算和兴趣。',
        'Keep route planning and live updates. Start with short trips in one city and ask for dates, budget and interests.',
      ),
    ],
    [
      'accept',
      tr(
        '地图和时间轴需要共享同一份行程，避免两边不同步。',
        'A shared itinerary keeps the map and timeline in sync.',
      ),
      tr(
        '拖动景点时同步重算路线、时间和费用。离线时保留上次确认的行程，联网后再更新。',
        'Recalculate routes, time and cost when a stop moves. Cache the last confirmed plan offline and refresh after reconnection.',
      ),
    ],
    [
      'challenge',
      tr(
        '用户保存行程后仍可能反复修改，单看采纳率无法判断体验。',
        'Travelers may repeatedly change a saved plan. Saves alone can hide usability problems.',
      ),
      tr(
        '补充改线后的撤销次数。在时间轴对比新旧方案，允许一键撤销。',
        'Track how often travelers undo a reroute. Compare both plans on the timeline and offer one-click undo.',
      ),
    ],
    [
      'adapt',
      tr('自动生成的备选行程会抬高采纳数。', 'Counting automatic backups would inflate adoption.'),
      tr(
        '以用户主动保存行程的人数除以成功生成行程的人数。排除预览和自动草稿，另计撤销次数。',
        'Divide travelers who save by travelers who receive an itinerary. Exclude previews and automatic drafts. Count undos separately.',
      ),
    ],
    [
      'accept',
      tr('断网后无法及时取得新的天气信息。', 'Fresh weather updates require a connection.'),
      tr(
        '断网时保留已确认的行程。联网后仅检查已订阅的提醒，合并重复通知，等用户确认再改线。',
        'Keep the confirmed plan offline. When connected, check subscribed alerts, group duplicate notices and ask before rerouting.',
      ),
    ],
    [
      'adapt',
      tr('选目的地时无需收集精确位置。', 'Picking a destination does not require a precise location.'),
      tr(
        '先让用户手动选择城市。只在需要时请求定位，允许删除本地位置记录。',
        'Start with manual city search. Request location only when needed and allow users to delete local location history.',
      ),
    ],
  ]
  const responses = replies.map(([decision, reason, text], i) => {
    const peer = (i + 1) % demoTeam.length
    return add({
      stage: 'debate',
      kind: 'message',
      agentId: demoTeam[i].id,
      text,
      replyTo: origins[peer],
      previousId: origins[i],
      reply: { decision, reason, quote: proposals[peer] },
    })
  })
  const reviews = review(
    [
      tr(
        '目标人群和范围清楚，首版输入可行。',
        'The audience and scope are clear. The inputs are practical for a first release.',
      ),
      tr('离线和在线状态均有明确方案。', 'Both offline and online states are covered.'),
      tr(
        '缺少用户拒绝定位权限后的页面路径，请补齐。',
        'What happens when someone denies location access? Add the steps they can take.',
      ),
      tr('采纳率排除了自动创建，定义清楚。', 'The adoption metric clearly excludes automatic saves.'),
      tr('方案替换需要用户确认。', 'Changing the itinerary requires confirmation.'),
      tr('已覆盖手动选城和权限控制。', 'Manual city search and permission controls are covered.'),
    ],
    responses,
  )
  const revision = add(
    {
      stage: 'revise',
      kind: 'message',
      agentId: demoTeam[2].id,
      replyTo: reviews[2],
      text: tr(
        '拒绝定位后直接进入城市搜索，手动选择出发点，保留全部路线规划能力。',
        'If location access is denied, open city search. The traveler can choose a starting point and still use the full route planner.',
      ),
    },
    2,
  )
  add(
    {
      stage: 'audit',
      kind: 'review',
      agentId: demoTeam[2].id,
      verdict: 'pass',
      final: false,
      replyTo: revision,
      text: tr(
        '已补充拒绝定位后手动选择出发点的路径。',
        'The revision adds a manual starting point when location access is denied.',
      ),
    },
    2,
  )
  const result = tr(
    '## AI 旅行助手 · 首版方案\n\n面向单城自由行旅客，帮助用户快速制定一份可修改、可离线查看的行程。\n\n### 从计划到出发\n\n1. **设定偏好**　输入城市、日期、预算和兴趣。拒绝定位时手动搜索出发点。\n2. **生成行程**　按营业时间和交通距离排列景点。地图和时间轴联动，拖动景点即可重算路线和预算。\n3. **应对变化**　收到天气或航班提醒后对比备选路线。经用户确认再替换，支持撤销。\n\n### 交付与验收\n\n- 将地图、天气和交通数据接入路线优化与行程更新服务。离线保留最后一次确认的版本，允许手动删除。\n- 用拒绝定位、行程冲突、离线访问和暴雨改线四类场景做可用性测试。\n- 核心指标为主动保存行程的用户占成功生成行程用户的比例，辅以每份行程的手动调整次数。',
    '## AI travel assistant · First release\n\nHelp independent travelers build an editable, offline itinerary for a trip in one city.\n\n### From planning to departure\n\n1. **Set preferences.** Enter the city, dates, budget and interests. Search for the starting point manually if location access is off.\n2. **Build the trip.** Order stops by opening hours and travel distance. Drag a stop on the linked map and timeline to recalculate routes and costs.\n3. **Adapt to changes.** Compare alternatives after weather or flight alerts. Ask before replacing the plan and offer undo.\n\n### Delivery and acceptance\n\n- Connect maps, weather and transit to route planning and updates. Save the last confirmed plan offline and allow manual deletion.\n- Test denied location access, schedule conflicts, offline access and rerouting in heavy rain.\n- Measure the share of travelers who save a generated trip. Track manual edits per itinerary as a secondary metric.',
  )
  const merged = add(
    {
      stage: 'synthesis',
      kind: 'message',
      agentId: demoTeam[0].id,
      text: result,
    },
    2,
  )
  review(
    [
      tr('单城自由行的三项核心需求均已覆盖。', 'The plan covers three core needs for a trip in one city.'),
      tr('架构、外部依赖与离线方案一致。', 'The architecture, dependencies and offline behavior agree.'),
      tr(
        '手动选址路径已补齐，允许无定位规划。',
        'Travelers can now choose a starting point without location permission.',
      ),
      tr(
        '指标包含分子与分母，可用于验收。',
        'The adoption metric defines both the numerator and denominator.',
      ),
      tr('变更确认与撤销已纳入主流程。', 'Confirmation and undo are part of the main flow.'),
      tr('最小化授权，支持本地删除。', 'Permissions are limited and local data can be deleted.'),
    ],
    merged,
  )
  add({ kind: 'result', stage: 'complete', text: result }, 2)
  return {
    id: 'example',
    mode: 'demo',
    discussion: 'focused',
    status: 'completed',
    createdAt: start,
    title: tr('AI 旅行助手设计方案', 'AI travel assistant'),
    prompt: tr(
      '设计一款 AI 旅行助手，结合用户偏好生成个性化行程，并能根据实时情况动态调整。',
      'Design an AI travel assistant that builds personalized itineraries and adjusts them as conditions change.',
    ),
    participants: demoTeam,
    maxRounds: 2,
    files: [],
    skills: [],
    events,
    result,
  }
}
