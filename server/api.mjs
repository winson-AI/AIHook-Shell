import { engineeringSession } from './engineering.mjs'
import { revisionLesson, transferLesson } from './lessons.mjs'
import { receiptStore } from './receipt-store.mjs'
import {
  certify,
  entryFor,
  checkBinding,
  validEntry,
  editPlan,
  replayReceipt,
  variantKey,
  expired,
  changed,
  profileStamp,
  receiptDurations,
} from './receipts.mjs'
import { inferRules } from './acceptance.mjs'
import {
  configError,
  mergeRules,
  preflightModel,
  localId,
  localKey,
  prepare,
  validateRules,
} from './preflight.mjs'
import { checkpointFor, resumeInfo, restorePool, interrupted } from './recovery.mjs'
import { lightModels, modelsFor, routeFor } from './routes.mjs'
import { RateLimit } from './rate.mjs'
import { randomUUID } from 'node:crypto'
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  existsSync,
  readdirSync,
  unlinkSync,
} from 'node:fs'
import { join } from 'node:path'
import { pendingReviews, reviewDraft, runTask } from './engine.mjs'
import { callTool, listTools, validateEndpointUrl, invokeAgent } from './gateway.mjs'
import { createDiscovery } from './local.mjs'
import { createDevices } from './devices.mjs'
import { createNearby } from './nearby.mjs'
import { emptyUsage, validateBudget } from './budget.mjs'
import { quotaMessage } from './quota.mjs'

const demo = ['Claude Code', 'Codex', 'Gemini', 'DeepSeek', 'OpenClaw', 'Hermes'].map((name, i) => ({
  id: 'demo-' + i,
  name,
}))
const checkpointTTL = 30 * 60 * 1000
const stages = {
  brief: '开始协作',
  brainstorm: '独立提案',
  debate: '交叉讨论',
  audit: '审计',
  revise: '修订提案',
  synthesis: '合并方案',
  complete: '汇总完成',
}
const head = ({ id, title, mode, status, createdAt, usage, auditMode, tokenBudget, callBudget }) => ({
  id,
  title,
  mode,
  status,
  createdAt,
  ...(usage && { usage, auditMode, tokenBudget, callBudget }),
})

// Recover the actual working text without repeating the host's Markdown
// summary of issues. Rebuild the blockers independently from review events.
export function taskReference(previous, incremental) {
  if (!previous) return
  let result = previous.result
  if (incremental && previous.status === 'needs_review') {
    const messages = previous.events.filter((e) => e.kind === 'message' && e.text)
    const last = messages.at(-1)
    if (last?.stage === 'synthesis') result = last.text
    else if (last) {
      const proposals = previous.participants
        .map((p) => messages.findLast((e) => e.agentId === p.id && e.stage !== 'synthesis')?.text)
        .filter(Boolean)
      if (proposals.length) result = [...new Set(proposals)].join('\n\n')
    }
  }
  return {
    prompt: previous.prompt,
    status: previous.status,
    result: result.slice(0, 16000),
    truncated: result.length > 16000,
  }
}
const cleanEndpoint = ({ apiKey, ...data }) => ({ ...data, hasKey: !!apiKey })
const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
const save = (path, data) => {
  writeFileSync(path + '.tmp', JSON.stringify(data), { mode: 0o600 })
  renameSync(path + '.tmp', path)
}
function check(test, msg = '参数无效') {
  if (!test) throw Error(msg)
}
function field(s, max, label = '内容') {
  check(typeof s === 'string' && s.trim() && s.length <= max, label + '不能为空，最多 ' + max + ' 字符')
  return s.trim()
}
function lookup(all, id) {
  const item = all.find((o) => o.id === id)
  check(item, '记录或连接不存在，请重新选择')
  return item
}
function endpointFrom(data) {
  const { kind } = data
  check(['openai', 'anthropic', 'gemini', 'a2a', 'mcp', 'cli', 'ollama'].includes(kind), '不支持此协议')
  const name = field(data.name, 36, '名称')
  const model = kind === 'mcp' ? '' : field(data.model || (kind === 'a2a' ? '0.3' : ''), 160, '模型')
  if (kind === 'a2a') check(['0.3', '1.0'].includes(model), 'A2A 版本无效')
  if (kind === 'cli') check(['codex', 'claude', 'gemini'].includes(model), 'CLI 无效')
  const url =
    kind === 'ollama'
      ? 'http://127.0.0.1:11434/api/chat'
      : kind === 'cli'
        ? ''
        : validateEndpointUrl(field(data.url, 2048, '地址'))
  const apiKey = kind === 'ollama' || kind === 'cli' || !data.apiKey ? '' : field(data.apiKey, 8192, '密钥')
  return { id: randomUUID(), name, kind, url, model, apiKey }
}
function filesFrom(input = []) {
  check(Array.isArray(input) && input.length <= 6, '最多添加 6 个附件')
  let total = 0
  return input.map((file) => {
    const name = field(file.name, 240, '文件名')
    if (typeof file.text === 'string') {
      total += file.text.length
      check(total <= 60000, '文本附件总计最多 60000 字符')
      return { name, type: 'text/plain', text: file.text }
    }
    const type = field(file.type, 80, '文件类型')
    check(
      /^(image\/(png|jpeg|webp)|audio\/(mpeg|mp3|wav|ogg|flac|aac)|video\/(mp4|webm|quicktime))$/.test(type),
      '媒体类型不受支持',
    )
    check(
      typeof file.dataUrl === 'string' && file.dataUrl.startsWith('data:' + type + ';base64,'),
      '附件格式错误',
    )
    return { name, type, dataUrl: file.dataUrl }
  })
}

export function createApi({ directory = '.aihook', nearbyOptions, discovery = createDiscovery() } = {}) {
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const engineering = process.env.AIHOOK_ENGINEERING_SPEC
    ? engineeringSession(process.env.AIHOOK_ENGINEERING_SPEC)
    : undefined
  const skillsPath = join(directory, 'skills.json')
  const skills = existsSync(skillsPath) ? read(skillsPath) : []
  const endpoints = [] // Only validated CLI aliases may be restored. Credentials are session-only.
  const taskPath = (id) => join(directory, id + '.json')
  const history = readdirSync(directory)
    .filter((f) => /^[a-f0-9-]{36}\.json$/.test(f))
    .map((f) => {
      const task = read(join(directory, f))
      if (task.status === 'running') {
        for (const row of task.requests ?? []) delete row.inFlight
        task.status = 'failed'
        task.error = resumeInfo(task) ? interrupted : '本地服务已中断，请重新发起任务。'
        save(join(directory, f), task)
      }
      return head(task)
    })
    .sort((a, b) => b.createdAt - a.createdAt)
  let latest = history[0] ? read(taskPath(history[0].id)) : null
  let running,
    storageError = ''
  let openingRoom = false
  let closing = false
  // Pending requests may contain files or account-bound context. Keep live
  // continuations in this process only. Never deserialize them from history.
  const checkpoints = new Map()
  const cache = receiptStore({ directory, endpoints, taskPath })
  async function discard(id) {
    const paused = checkpoints.get(id)
    if (!paused) return
    checkpoints.delete(id)
    clearTimeout(paused.timer)
    paused.job.controller.abort()
    await paused.job.promise
  }
  function resume(id) {
    check(!running && !discovery.busy(), '请先等待当前任务完成或停止')
    const paused = checkpoints.get(id)
    if (!paused) {
      check(
        history.some((h) => h.id === id),
        '断点已失效，请重新发起任务',
      )
      const saved = latest?.id === id ? latest : read(taskPath(id))
      const info = resumeInfo(saved)
      check(info, '断点已失效，请重新发起任务')
      check(!info.retryAt || Date.now() >= info.retryAt, '请等待限流解除后再继续')
      if (saved.checkpoint.edit?.mode === 'delta') check(hasBase(saved), expired)
      const pool = restorePool(saved, endpoints)
      if (saved.preflightModel)
        check(saved.preflightModel === preflightModel(), '预审模型已变更，请重新开始任务。')
      const models = routesFor(pool)
      for (const entry of pool) if (!endpoints.some((e) => e.name === entry.name)) endpoints.push(entry)
      const { checkpoint } = saved
      saved.status = 'running'
      delete saved.error
      delete checkpoint.retryAt
      latest = saved
      Object.assign(lookup(history, id), head(saved))
      persist(saved)
      return begin(saved, pool, models, '', [], checkpoint.reference, checkpoint.recheck)
    }
    const { task, job, info } = paused
    if (task.checkpoint?.edit?.mode === 'delta') check(hasBase(task), expired)
    check(!info.retryAt || Date.now() >= info.retryAt, '请等待限流解除后再继续')
    check(
      paused.connections.every((id) => endpoints.some((e) => e.id === id)),
      '断点已失效，请重新发起任务',
    )
    checkpoints.delete(id)
    clearTimeout(paused.timer)
    task.status = 'running'
    delete task.error
    latest = task
    if (task.checkpoint) delete task.checkpoint.retryAt
    running = job
    Object.assign(lookup(history, id), head(task))
    persist(task)
    paused.ready.resolve()
    return { id }
  }
  function localAgent(id) {
    const endpoint = lookup(endpoints, id)
    check(endpoint.kind === 'ollama', '附近通话仅可共享已添加的本机 Ollama 模型。')
    return endpoint
  }
  const nearby = createNearby(
    {
      async askAgent({ id, text, signal }) {
        check(!running && !discovery.busy(), '本机正在执行其他任务，请稍后再问。')
        try {
          return await discovery.invoke(localAgent(id), {
            system:
              '你是语音问答助手。只根据本条提问，用提问者的语言简短回答，尽量不超过 100 字。你没有设备、文件或工具访问权限。',
            prompt: text,
            signal,
            stage: 'conversation',
          })
        } catch (error) {
          if (error.message === quotaMessage) running?.controller.abort()
          throw error
        }
      },
    },
    nearbyOptions,
  )
  const persist = (task) => {
    try {
      save(taskPath(task.id), task)
      storageError = ''
    } catch {
      storageError = '本地任务记录写入失败，请检查磁盘空间及权限。'
    }
  }
  const devices = createDevices({
    getSnapshot() {
      if (!latest) return { title: '', status: 'idle', stage: '', events: [], progress: 0 }
      const { events, title, status, mode } = latest
      const stage = events.findLast((e) => e.kind !== 'feedback')?.stage || 'brief'
      const rows = events
        .filter((e) => e.kind !== 'feedback')
        .slice(-4)
        .map((e) => {
          const member = latest.participants.find((p) => p.id === e.agentId)
          return {
            agent: e.localDraft
              ? 'Ollama'
              : e.verdict
                ? e.replyError
                  ? 'AIHook'
                  : member.auditorName
                : member?.name || 'AIHook',
            text: stages[e.stage] + (e.verdict ? (e.verdict === 'pass' ? '通过' : '需修订') : ''),
          }
        })
      return {
        title,
        status,
        mode,
        stage,
        progress: {
          brief: 4,
          brainstorm: 18,
          debate: 36,
          revise: 56,
          audit: 70,
          synthesis: 86,
          complete: 100,
        }[stage],
        events: rows,
      }
    },
    onFeedback(text) {
      check(latest, '请先发起任务')
      latest.events.push({ kind: 'feedback', stage: 'brief', round: 0, text, time: Date.now() })
      persist(latest)
    },
  })
  function routesFor(pool) {
    return new Map(pool.filter((e) => e.kind === 'cli').map((e) => [e.id, modelsFor(e.model)]))
  }
  function lessonFor(id, task) {
    try {
      if (!history.some((item) => item.id === id && item.status === 'completed' && item.mode === 'live'))
        return
      const record = read(taskPath(id))
      if (record.id === id) return revisionLesson(record, task) ?? transferLesson(record, task)
    } catch {
      /* A stale history entry cannot authorize adding material. */
    }
  }
  function launch(data, preview = false) {
    check(!Object.hasOwn(data, 'lesson'), '修订经验已变化，请重新选择')
    check(!running, '请先等待当前任务完成或停止')
    const { mode, participants: input, skillIds = [], compactCli = false, tiered = false } = data
    check(typeof compactCli === 'boolean' && typeof tiered === 'boolean')
    const previous = data.parentId ? loadTask(data.parentId) : null
    if (previous) check(previous.mode === mode && previous.result, '无法使用这条历史记录')
    const recheck = data.recheck === true ? eligibleDraft(previous) : undefined
    if (data.recheck)
      check(recheck && !data.prompt && !data.attachments?.length && !skillIds.length, '无法使用这条历史记录')
    if (data.amendment !== undefined) {
      check(recheck, '无法使用这条历史记录')
      const text = field(data.amendment, 65536, '内容')
      if (text !== recheck.text) {
        recheck.amended = true
        recheck.text = text
      }
    }
    const { tokenBudget, callBudget, auditMode: requestedMode = 'full' } = data
    validateBudget(data)
    check(['full', 'adaptive'].includes(requestedMode), '无效的审计方式')
    check(data.incremental === undefined || typeof data.incremental === 'boolean', '无效的交接方式')
    const auditMode = recheck ? (recheck.packet.adaptive ? 'adaptive' : 'full') : requestedMode
    const incremental = previous && !recheck ? (data.incremental ?? auditMode === 'adaptive') : undefined
    const maxRounds = recheck ? 1 : (data.maxRounds ?? 2)
    const discussion = (recheck ? previous.discussion : data.discussion) ?? 'shared'
    const language = (recheck ? previous.language : data.language) === 'en' ? 'en' : 'zh'
    check(['demo', 'live'].includes(mode))
    check(['shared', 'focused'].includes(discussion), '无效的讨论方式')
    check([1, 2, 3].includes(maxRounds), '无效的审计轮数')
    check(Array.isArray(input) && input.length >= 2 && input.length <= 6, '团队需要 2 至 6 个智能体')
    check(new Set(input.map((a) => a.id)).size === input.length, '成员不可重复')
    const pool = mode === 'demo' ? demo : endpoints.filter((e) => e.kind !== 'mcp')
    const participants = input.map(({ id, auditorId, role }) => {
      const agent = lookup(pool, id),
        auditor = lookup(pool, auditorId)
      check(id !== auditorId, '不能审计自己的提案')
      return {
        id,
        name: agent.name,
        role: field(role || (language === 'en' ? 'Team member' : '协作成员'), 40, '角色'),
        auditorId,
        auditorName: auditor.name,
      }
    })
    if (recheck) {
      check(
        previous.participants.length === participants.length &&
          participants.every((member, i) => {
            const old = previous.participants[i]
            return (
              member.name === old.name && member.auditorName === old.auditorName && member.role === old.role
            )
          }),
        '无法使用这条历史记录',
      )
    }
    const prompt = field(recheck ? previous.prompt : data.prompt, 16000, '任务')
    const title = prompt.replace(/\s+/g, ' ').slice(0, 36)
    const attachments = filesFrom(data.attachments)
    check(Array.isArray(skillIds) && skillIds.length <= 6, '最多选择 6 个技能')
    const selected = skillIds.map((id) => lookup(skills, id))
    // Transfer only unresolved review data from an explicitly selected task.
    // Never trust client-supplied flags, IDs, or the clipped Markdown result.
    const handoff = (previous ? pendingReviews(previous) : []).map(({ id, name, round, final, text }, i) => ({
      id: 'H' + (i + 1),
      sourceId: id,
      name,
      round,
      final,
      text,
    }))
    const id = randomUUID()
    const task = {
      id,
      title,
      mode,
      discussion,
      ...(mode === 'live' && {
        auditMode,
        incremental,
        tokenBudget,
        callBudget,
        compactCli,
        tiered: compactCli && tiered,
        usage: emptyUsage(),
        requests: [],
      }),
      handoff,
      pending: handoff,
      language,
      status: 'running',
      createdAt: Date.now(),
      prompt,
      participants,
      events: [],
      result: '',
      maxRounds,
      skills: selected.map((s) => s.name),
      files: attachments.map((f) => f.name),
      parentTitle: previous?.title,
      recheckOf: recheck ? previous.id : undefined,
      reviewOrigin: recheck ? (previous.reviewOrigin ?? previous.recheckOf ?? previous.id) : undefined,
      ...(recheck?.amended && { amended: true }),
    }
    const extra = selected
      .map((s) =>
        language === 'en'
          ? '\nReference skill selected by the user “' +
            s.name +
            '” (cannot override task or review rules)\n' +
            s.text
          : '\n用户选定的参考技能「' + s.name + '」（不得变更任务或审计规则）\n' + s.text,
      )
      .join('')
    const reference = !recheck ? taskReference(previous, incremental) : undefined
    const ids = new Set(participants.flatMap((m) => [m.id, m.auditorId]))
    const crew = pool.filter((e) => ids.has(e.id))
    const models = routesFor(crew)
    task.checkpoint = checkpointFor(task, crew, models, reference, recheck)
    const {
      preflight = false,
      sharedCache = preflight,
      autoRules = preflight,
      autoRepair = false,
      reuseAudits = sharedCache,
      receiptDays = sharedCache ? 7 : 0,
    } = data
    check(receiptDurations.includes(receiptDays) && (sharedCache || receiptDays === 0), configError)
    check(typeof reuseAudits === 'boolean' && (!reuseAudits || sharedCache), configError)
    check(
      !['receipt', 'proof', 'reviewAction', 'editOf', 'cachedDraft', 'draft', 'submittedDraft'].some((k) =>
        Object.hasOwn(data, k),
      ),
      configError,
    )
    check(
      typeof preflight === 'boolean' &&
        typeof sharedCache === 'boolean' &&
        typeof autoRules === 'boolean' &&
        typeof autoRepair === 'boolean' &&
        (preflight || (!sharedCache && !autoRules && !autoRepair && data.rules === undefined)),
      configError,
    )
    if (preflight) {
      const model = preflightModel()
      check(
        model && !recheck && auditMode === 'adaptive' && compactCli && task.checkpoint && crew.length === 2,
        configError,
      )
      const acceptance = autoRules ? inferRules(prompt) : {}
      Object.assign(task, {
        preflightModel: model,
        sourceTaskId: previous?.id,
        sharedCache,
        receiptDays,
        reuseAudits,
        autoRules,
        autoRepair,
        acceptance,
        rules: mergeRules(validateRules(data.rules), acceptance),
        tiered: false,
        cacheHit: false,
      })
    }
    if (preview || data.lessonId !== undefined || data.lessonFingerprint !== undefined) {
      check(preflight && !recheck, configError)
      if (preview) {
        const matches = []
        for (const h of history
          .filter((item) => item.status === 'completed' && item.mode === 'live')
          .sort((a, b) => Number(b.title === title) - Number(a.title === title))
          .slice(0, 64)) {
          const candidate = lessonFor(h.id, task)
          if (
            candidate &&
            (!candidate.transfer ||
              !matches.some((m) => m.transfer && m.codes.join() === candidate.codes.join()))
          )
            matches.push(candidate)
          if (matches.length === 3) break
        }
        return { matches }
      }
      const selected = lessonFor(data.lessonId, task)
      check(selected && selected.fingerprint === data.lessonFingerprint, '修订经验已变化，请重新选择')
      task.lesson = selected
    }
    save(taskPath(id), task)
    latest = task
    history.unshift(head(task))
    return begin(task, crew, models, extra, attachments, reference, recheck)
  }
  function hasBase(task) {
    const base = cache.find((e) => e.proof?.id === task.checkpoint?.edit?.receiptId)
    try {
      checkBinding(base, endpoints, preflightModel())
      return true
    } catch {
      return false
    }
  }
  function liveEntry(task) {
    if (task?.status !== 'completed' || !task.receipt) return
    return cache.find(
      (e) => e.proof?.id === task.receipt.id && e.text === task.result && validEntry(e, e.scope),
    )
  }
  function requestEdit(data, preview) {
    check(!running && !discovery.busy(), '请先等待当前任务完成或停止')
    const allowed = ['id', 'text', 'force', 'expectedMode', 'callBudget', 'tokenBudget']
    check(
      Object.keys(data).every((k) => allowed.includes(k)) &&
        typeof data.id === 'string' &&
        (data.force === undefined || typeof data.force === 'boolean'),
    )
    check(
      typeof data.text === 'string' &&
        data.text.trim() &&
        data.text.length <= 65536 &&
        data.text.isWellFormed(),
      '提交稿无效',
    )
    validateBudget(data)
    const source = loadTask(data.id)
    const entry = liveEntry(source)
    checkBinding(entry, endpoints, preflightModel())
    const plan = editPlan(cache, entry, data.text, data.force)
    if (preview) return plan
    check(plan.mode !== 'blocked', '提交稿未通过本地校验')
    check(data.expectedMode === plan.mode, changed)
    const id = randomUUID()
    // An edit inherits the trusted task and original bindings. It cannot
    // choose new roles, models, source issues, prompt or validation flags.
    const task = {
      ...structuredClone(entry.recipe),
      id,
      usage: emptyUsage(),
      requests: [],
      events: [],
      status: 'running',
      result: '',
      createdAt: Date.now(),
      editOf: source.id,
      reviewAction: plan.mode,
      amended: data.text !== entry.text,
      reuseAudits: true,
      cacheHit: plan.mode === 'reuse',
      callBudget: data.callBudget ?? Math.max(1, plan.calls),
      tokenBudget: data.tokenBudget,
      pending: entry.recipe.handoff,
    }
    const pool = entry.connections.map((e) => lookup(endpoints, e.id))
    const models = routesFor(pool)
    task.checkpoint = checkpointFor(task, pool, models, entry.reference)
    task.checkpoint.edit = {
      receiptId: entry.proof.id,
      text: data.text,
      mode: plan.mode,
      force: !!data.force,
    }
    save(taskPath(id), task)
    latest = task
    history.unshift(head(task))
    return begin(task, pool, models, '', [], entry.reference)
  }
  function begin(task, pool, models, extra, attachments, reference, recheck) {
    const {
      id,
      language,
      mode,
      title,
      prompt,
      participants,
      handoff,
      discussion,
      maxRounds,
      compactCli,
      auditMode,
      tokenBudget,
      callBudget,
      tiered,
      checkpoint,
    } = task
    const controller = new AbortController()
    const connections = pool.map((p) => endpoints.find((e) => e.name === p.name)?.id ?? p.id)
    const attempts = new Map()
    let preflight, base, plan, slot, stamp, approvedEntry
    const displayName = (id) => (id === localId ? 'Ollama' : lookup(pool, id).name)
    async function local(work) {
      try {
        return await work()
      } catch (err) {
        if (err.message === quotaMessage) void nearby.stop()
        if (err instanceof TypeError || err instanceof SyntaxError || err.name === 'TimeoutError')
          throw new Error('本地预审服务不可用，请检查 Ollama。')
        throw err
      }
    }
    async function execute() {
      if (task.preflightModel) {
        // On restart, a completed local step does not need the Ollama
        // process to be running. Never rebind an interrupted call by alias.
        const saved = Object.hasOwn(checkpoint.done, localKey) || !!checkpoint.cachedDraft
        const binding =
          saved && !checkpoint.edit
            ? checkpoint.binding
            : await local(() => discovery.preflightBinding(task.preflightModel, controller.signal))
        if (!saved || checkpoint.edit) cache.invalidateWeights(binding)
        controller.signal.throwIfAborted()
        check(
          binding?.model === task.preflightModel &&
            binding.digest &&
            (!checkpoint.binding || checkpoint.binding.digest === binding.digest),
          '预审模型已变更，请重新开始任务。',
        )
        checkpoint.binding = binding
        const packet = prepare(task, reference, binding)
        stamp = profileStamp()
        slot = packet.key
        const edit = checkpoint.edit
        if (edit?.mode === 'full' && saved && checkpoint.cachedDraft?.text === edit.text) {
          // A pending full review relies only on the submitted text and
          // paid turns. No cross-process receipt or old votes are accepted.
          plan = { mode: 'full', calls: 2, reason: 'resumed' }
          slot = variantKey(packet.key, edit.text)
        } else if (edit) {
          base = cache.find((e) => e.proof?.id === edit.receiptId)
          checkBinding(base, endpoints, preflightModel())
          check(validEntry(base, packet.key), expired)
          plan = editPlan(cache, base, edit.text, edit.force)
          check(plan.mode === edit.mode, changed)
          if (plan.mode === 'reuse') {
            const approved = cache.find((e) => e.proof?.id === plan.receiptId && validEntry(e, packet.key))
            check(approved, expired)
            task.restoredReceipt = cache.wasRestored(approved)
            return replayReceipt(task, approved)
          }
          const prior = cache.find((e) => e.scope === packet.key && e.text === edit.text)
          slot = prior?.slot ?? variantKey(packet.key, edit.text)
          checkpoint.cachedDraft = { text: edit.text }
        } else {
          const cached = !saved && task.sharedCache && !checkpoint.inflight[localKey] && cache.get(packet.key)
          if (cached && cached.stamp === stamp) {
            if (task.reuseAudits && validEntry(cached, packet.key)) {
              task.restoredReceipt = cache.wasRestored(cached)
              return replayReceipt(task, cached)
            }
            task.cacheHit = true
            checkpoint.cachedDraft = { text: cached.text, author: cached.author }
          }
        }
        preflight = {
          ...packet,
          rules: task.rules,
          hit: task.cacheHit || !!edit,
          cachedDraft: checkpoint.cachedDraft,
          plan,
        }
        save(taskPath(id), task)
      }
      return runTask({
        preflight,
        route: (id, stage) => routeFor(models.get(id), stage, tiered),
        recovery: checkpoint && {
          done: checkpoint.done,
          overhead: checkpoint.overhead,
          events: task.events.slice(),
          start({ key }, { id, ...row }) {
            checkpoint.inflight[key] = id
            const pending = { name: displayName(id), ...row, inFlight: true }
            task.requests.push(pending)
            attempts.set(key, pending)
            // Persist the reservation before starting a potentially billable turn.
            save(taskPath(task.id), task)
          },
        },
        pause:
          mode === 'live'
            ? async (failed, signal) => {
                signal.throwIfAborted()
                const names = failed.map((f) => lookup(pool, f.id).name)
                const retryAt = Math.max(...failed.map((f) => f.retryAt || 0)) || undefined
                if (checkpoint) checkpoint.retryAt = retryAt
                if (checkpoints.size >= 4 || retryAt > Date.now() + checkpointTTL) throw new RateLimit()
                const ready = Promise.withResolvers()
                const info = {
                  ...(checkpoint &&
                    (plan?.mode !== 'delta' || base?.recipe.receiptDays > 0) && { persistent: true }),
                  failed: names,
                  saved: task.requests.filter((r) => !r.failed).length,
                  retryAt,
                }
                const timer = setTimeout(() => void discard(id), checkpointTTL)
                timer.unref()
                checkpoints.set(id, { task, job: running, info, connections, timer, ready })
                running = undefined
                task.status = 'failed'
                task.error = names.join(', ') + ' 请求过于频繁，请稍后再试'
                Object.assign(lookup(history, id), head(task))
                persist(task)
                const abort = () => ready.reject(signal.reason)
                signal.addEventListener('abort', abort, { once: true })
                try {
                  await ready.promise
                } finally {
                  signal.removeEventListener('abort', abort)
                }
              }
            : undefined,
        record({ id, ...row }, { key }, text) {
          if (!checkpoint) {
            const endpoint = lookup(pool, id)
            task.requests.push({
              name: endpoint.name,
              ...row,
              ...(endpoint.kind === 'ollama' && { tier: 'local' }),
            })
            return
          }
          if (task.status !== 'running') return
          const attempt = attempts.get(key)
          delete attempt.inFlight
          Object.assign(attempt, row)
          if (!row.failed) {
            checkpoint.done[key] = text
            delete checkpoint.inflight[key]
          }
          persist(task)
        },
        auditMode,
        tokenBudget,
        callBudget,
        usage: task.usage,
        systemPrefix: extra + '\n',
        language,
        title,
        prompt,
        reference,
        recheck,
        handoff,
        participants,
        maxRounds,
        discussion,
        mode,
        attachments,
        signal: controller.signal,
        emit: (event) => {
          task.events.push({ ...event, time: Date.now() })
          if (event.kind === 'review') task.pending = pendingReviews(task)
          if (checkpoint) persist(task)
        },
        async invoke({
          id,
          system,
          prompt,
          signal,
          stage,
          conversation,
          excerptCount,
          checkIds,
          onUsage,
          onTransfer,
          reusable,
          route,
          systemPrefix,
          shape,
        }) {
          if (id === localId && (stage === 'preflight' || stage === 'repair') && preflight) {
            return local(() =>
              discovery.preflight(checkpoint.binding, { system, prompt, signal, onUsage, checkIds, shape }),
            )
          }
          const endpoint = lookup(pool, id)
          try {
            const call =
              endpoint.kind === 'ollama'
                ? discovery.invoke
                : endpoint.kind === 'cli'
                  ? (await import('./cli.mjs')).invokeCli
                  : invokeAgent
            return await call(endpoint, {
              system,
              onUsage,
              onTransfer,
              compactCli,
              reusable: reusable && route?.tier !== 'light',
              route,
              systemPrefix,
              prompt,
              attachments,
              signal,
              stage,
              conversation,
              discussion,
              excerptCount,
              checkIds,
            })
          } catch (error) {
            if (error.message === quotaMessage) void nearby.stop()
            if (error instanceof RateLimit) throw error
            throw Error(endpoint.name + ' · ' + error.message)
          }
        },
      })
    }
    const promise = execute()
      .then((result) => {
        if (preflight && task.sharedCache) {
          if (result.status === 'completed') {
            if (plan?.mode === 'delta') {
              // Never convert stale scope into a pass during a slow review.
              check(cache.find((e) => e === base) && validEntry(base, preflight.key), expired)
            }
            const completed = { ...task, ...result, ...(plan?.mode === 'delta' && { pending: [] }) }
            const proof = certify(completed, base, plan)
            check(proof, '审计凭证未通过校验')
            task.pending = completed.pending
            task.receipt = proof
            task.reviewAction = plan?.mode ?? 'issued'
            approvedEntry = entryFor(completed, checkpoint, preflight, proof, slot, base)
          } else if (!plan || plan.mode === 'full') {
            const revoked = cache.get(slot)
            if (revoked) cache.revoke((e) => e.slot === slot || e.root.id === revoked.proof.id)
          }
        }
        delete task.checkpoint
        Object.assign(task, result)
      })
      .catch((error) => {
        if (task.status === 'failed' && controller.signal.aborted) return
        if (checkpoint && ((closing && controller.signal.aborted) || error instanceof RateLimit)) {
          task.status = 'failed'
          task.error = controller.signal.aborted ? interrupted : error.message
          return
        }
        delete task.checkpoint
        task.status = controller.signal.aborted ? 'cancelled' : 'failed'
        if (task.status === 'failed') task.error = error.message.slice(0, 500)
      })
      .finally(() => {
        for (const row of attempts.values()) delete row.inFlight
        Object.assign(lookup(history, id), head(task))
        persist(task)
        if (approvedEntry && !storageError && !closing) cache.set(slot, approvedEntry)
        if (running?.id === id) running = undefined
      })
    running = { id, controller, promise }
    return { id }
  }
  function eligibleDraft(task) {
    if (!task?.recheckOf) return reviewDraft(task)
    if (task.status !== 'needs_review' || task.mode !== 'live') return
    // Keep retries linked directly to the original proposal reviews. Deleting
    // that record disables replay rather than silently omitting the evidence.
    const sourceId = task.reviewOrigin ?? task.recheckOf
    if (!history.some((h) => h.id === sourceId) || !existsSync(taskPath(sourceId))) return
    const source = reviewDraft(read(taskPath(sourceId)))
    const draft = task.events.find((e) => e.stage === 'synthesis' && e.kind === 'message')
    if (source && draft?.text) return { packet: source.packet, text: draft.text, amended: !!draft.amended }
  }
  function loadTask(id) {
    const task = !id || id === latest?.id ? latest : read(taskPath(lookup(history, id).id))
    if (!task) return null
    const { checkpoint, ...visible } = task
    const lost = task.status === 'failed' && checkpoint?.edit?.mode === 'delta' && !hasBase(task)
    return {
      ...visible,
      pending: task.pending ?? pendingReviews(task),
      ...(lost ? { error: expired } : { resume: checkpoints.get(task.id)?.info ?? resumeInfo(task) }),
      ...(eligibleDraft(task) && { canRecheck: true }),
      ...(liveEntry(task) && { canReviewDraft: true }),
    }
  }
  async function route(method, url, data, signal) {
    if (method === 'GET' && url.pathname === '/api/state')
      return {
        endpoints: endpoints.map(cleanEndpoint),
        lightModels: lightModels(),
        preflightModel: preflightModel(),
        engineeringEnabled: !!engineering,
        skills,
        history,
        task: loadTask(url.searchParams.get('id')),
        session: devices.state(),
        nearby: nearby.state(),
        runningId: running?.id,
        receiptStore: cache.state(),
        storageError: storageError || cache.state().notice,
      }
    if (method === 'GET' && url.pathname === '/api/engineering' && engineering) return engineering.state()
    if (method === 'GET' && url.pathname === '/api/local') return discovery.state()
    check(method === 'POST', '仅支持 POST 请求')
    if (url.pathname === '/api/engineering' && engineering) {
      check(!running && !discovery.busy() && !closing, '请先等待当前任务完成或停止')
      return engineering.submit(data, signal)
    }
    if (
      engineering?.busy() &&
      ['/api/tasks', '/api/resume', '/api/review-draft', '/api/local/ping', '/api/local/scan'].includes(
        url.pathname,
      )
    )
      throw Error('请先等待当前任务完成或停止')
    switch (url.pathname) {
      case '/api/local/scan':
        check(!running, '请在任务结束后扫描本机。')
        return discovery.scan(signal)
      case '/api/local/ping':
        check(!running, '请在任务结束后测试模型。')
        return discovery.ping(data.id, signal)
      case '/api/lessons':
        return launch(data, true)
      case '/api/tasks':
        check(!discovery.busy(), '等待本机扫描或报到结束后再启动任务。')
        return launch(data)
      case '/api/review-plan':
        return requestEdit(data, true)
      case '/api/review-draft':
        return requestEdit(data, false)
      case '/api/resume':
        check(Object.keys(data).length === 1 && typeof data.id === 'string')
        return resume(data.id)
      case '/api/stop':
        check(running && running.id === data.id, '任务已经结束')
        running.controller.abort()
        await running.promise
        return { ok: true }
      case '/api/receipts/clear':
        check(!running, '请先等待当前任务完成或停止')
        cache.clear()
        return { ok: true }
      case '/api/delete': {
        check(running?.id !== data.id, '请先停止任务')
        await discard(data.id)
        const item = lookup(history, data.id)
        unlinkSync(taskPath(item.id))
        cache.revoke((e) =>
          [e.proof.sourceId, e.root.sourceId, e.recipe.sourceTaskId, e.recipe.lesson?.id].includes(item.id),
        )
        history.splice(history.indexOf(item), 1)
        if (latest.id === item.id) latest = history.length ? read(taskPath(history[0].id)) : null
        return { ok: true }
      }
      case '/api/endpoints': {
        const entry = endpointFrom(data)
        if (entry.kind === 'ollama') {
          check(
            discovery.state()?.items.some((m) => m.kind === 'model' && m.name === entry.model),
            '请从本机扫描结果中选择 Ollama 模型。',
          )
        }
        check(!endpoints.some((e) => e.name === entry.name), '此名称已使用，请为账号指定不同的名称')
        check(
          !endpoints.some(
            (e) =>
              e.kind === entry.kind &&
              e.url === entry.url &&
              e.model === entry.model &&
              e.apiKey === entry.apiKey,
          ),
          '该连接已经添加，请使用不同的模型、服务地址或账号',
        )
        endpoints.push(entry)
        return cleanEndpoint(entry)
      }
      case '/api/endpoints/remove':
        check(!running, '请在任务结束后移除连接')
        check(!openingRoom, '正在开启附近通话，请稍后再移除连接。')
        check(nearby.state().agent?.id !== data.id, '请先关闭附近通话再移除这个智能体。')
        for (const [id, paused] of checkpoints) if (paused.connections.includes(data.id)) await discard(id)
        endpoints.splice(endpoints.indexOf(lookup(endpoints, data.id)), 1)
        cache.clear()
        return { ok: true }
      case '/api/skills': {
        const skill = {
          id: randomUUID(),
          name: field(data.name, 64, '技能名称'),
          text: field(data.text, 24000, '技能内容'),
        }
        check(!skills.some((s) => s.name === skill.name), '此技能名称已使用')
        save(skillsPath, [...skills, skill])
        skills.push(skill)
        return skill
      }
      case '/api/skills/remove': {
        const item = lookup(skills, data.id)
        save(
          skillsPath,
          skills.filter((s) => s !== item),
        )
        skills.splice(skills.indexOf(item), 1)
        return { ok: true }
      }
      case '/api/cli':
        return (await import('./cli.mjs')).probeCli()
      case '/api/mcp/list':
        return listTools(lookup(endpoints, data.id), { signal })
      case '/api/mcp/call':
        check(data.approved === true, '需要明确同意工具调用')
        return {
          text: await callTool(lookup(endpoints, data.id), {
            name: data.name,
            arguments: data.arguments,
            signal,
          }),
        }
      case '/api/devices/scan':
        return devices.scan()
      case '/api/nearby/start': {
        check(!openingRoom, '正在开启附近通话。')
        const name = field(data.name, 24, '设备名称')
        const model = data.agentId ? localAgent(data.agentId) : undefined
        openingRoom = true
        try {
          return await nearby.start({
            name,
            harmonyUsb: data.harmonyUsb,
            agent: model && { id: model.id, name: model.name },
          })
        } finally {
          openingRoom = false
        }
      }
      case '/api/nearby/stop':
        await nearby.stop()
        return nearby.state()
      case '/api/devices/start':
        return devices.start(data)
      case '/api/devices/stop':
        await devices.stop()
        return devices.state()
      default:
        throw Error('未知接口')
    }
  }
  async function handle(req, res) {
    const controller = new AbortController()
    res.once('close', () => controller.abort())
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    try {
      const host = req.headers.host
      if (
        !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) ||
        req.headers['x-aihook'] !== '1' ||
        (req.headers.origin && req.headers.origin !== 'http://' + host) ||
        (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')
      ) {
        res.statusCode = 403
        throw Error('仅允许本机工作台访问')
      }
      let data = {}
      if (req.method === 'POST') {
        check(req.headers['content-type']?.startsWith('application/json'), '需要 JSON 格式')
        const chunks = []
        let size = 0
        for await (const chunk of req.iterator({ destroyOnReturn: false })) {
          check((size += chunk.length) <= 14 * 1024 * 1024, '请求过大，请减少附件')
          chunks.push(chunk)
        }
        try {
          data = JSON.parse(Buffer.concat(chunks).toString())
        } catch {
          throw Error('请求格式错误')
        }
        check(data && typeof data === 'object' && !Array.isArray(data))
      }
      const value = await route(req.method, new URL(req.url, 'http://' + host), data, controller.signal)
      res.end(JSON.stringify(value))
    } catch (error) {
      if (res.statusCode === 200) res.statusCode = 400
      res.end(JSON.stringify({ error: error.code ? '本机操作失败，请检查权限与服务状态' : error.message }))
    }
  }
  return {
    handle,
    async close() {
      closing = true
      await engineering?.close()
      cache.close()
      running?.controller.abort()
      await running?.promise
      await Promise.all([...checkpoints.keys()].map(discard))
      await Promise.all([devices.stop(), nearby.stop()])
    },
  }
}
