import { RateLimit } from './rate.mjs'
// Estimate visible text only. Hidden CLI prompts, media, internal retries and
// reasoning can make provider usage exceed the reservation.
export const estimate = (text) => Math.ceil(Buffer.byteLength(text, 'utf8') / 3)

export function emptyUsage() {
  return { calls: 0, inputTokens: 0, outputTokens: 0, cachedTokens: 0, estimatedCalls: 0 }
}

export class BudgetStop extends Error {}

export function validateBudget({ tokenBudget, callBudget }) {
  for (const [amount, max] of [
    [tokenBudget, 10000000],
    [callBudget, 100],
  ]) {
    if (amount !== undefined && (!Number.isSafeInteger(amount) || amount < 1 || amount > max))
      throw new Error('无效的任务预算')
  }
}

// A phase calls all its members synchronously before awaiting Promise.all.
// Admit that batch as a unit. Never spend one vote when the others cannot run.
export function metered(invoke, usage, limits) {
  validateBudget(limits)
  let queue = []
  const overhead = new Map(Object.entries(limits.recovery?.overhead ?? {}))
  function flush() {
    const batch = queue
    queue = []
    send(batch)
  }
  function stopReason(batch) {
    const needed = batch.reduce(
      (sum, { input, request }) =>
        sum +
        input +
        (overhead.get(request.id) ?? 0) +
        (request.outputReserve ?? (request.stage === 'synthesis' ? 1024 : 512)),
      0,
    )
    const { tokenBudget, callBudget } = limits
    if (usage.calls + batch.length > callBudget) return 'calls'
    if (usage.inputTokens + usage.outputTokens + needed > tokenBudget) return 'tokens'
  }
  function send(batch) {
    const reason = stopReason(batch)
    if (reason) {
      usage.stop = reason
      for (const item of batch) item.reject(new BudgetStop(usage.stop))
      return
    }
    // Keep each pending continuation intact. Successful siblings complete
    // normally, even if a rate limit arrives before their replies.
    const retry = []
    let fatal = false
    const attempts = batch.map(async (item) => {
      try {
        item.resolve(await dispatch(item))
      } catch (error) {
        if (limits.pause && error instanceof RateLimit) retry.push({ ...item, error })
        else {
          fatal = true
          item.reject(error)
        }
      }
    })
    Promise.all(attempts).then(async () => {
      if (!retry.length) return
      try {
        if (fatal) throw retry[0].error
        const signal = retry[0].request.signal
        signal.throwIfAborted()
        if (!stopReason(retry)) {
          await limits.pause(
            retry.map(({ request, error }) => ({ id: request.id, retryAt: error.retryAt })),
            signal,
          )
        }
        signal.throwIfAborted()
        send(retry)
      } catch (error) {
        for (const item of retry) item.reject(error)
      }
    })
  }
  async function dispatch({ request, input }) {
    request.signal.throwIfAborted()
    usage.calls++
    usage.inputTokens += input
    usage.estimatedCalls++
    const row = {
      id: request.id,
      stage: request.stage,
      ...(request.scoped && { deltaReview: true }),
      ...request.route,
      inputTokens: input,
      outputTokens: 0,
      cachedTokens: 0,
      estimated: true,
      reused: false,
      savedBytes: 0,
      failed: true,
    }
    limits.recovery?.start(request, row)
    let text
    let reported = false
    function onUsage({ inputTokens, outputTokens, cachedTokens = 0 } = {}) {
      if (
        reported ||
        ![inputTokens, outputTokens, cachedTokens].every((n) => Number.isSafeInteger(n) && n >= 0) ||
        cachedTokens > inputTokens ||
        !inputTokens
      )
        return
      reported = true
      Object.assign(row, { inputTokens, outputTokens, cachedTokens, estimated: false })
      usage.inputTokens += inputTokens - input
      usage.outputTokens += outputTokens
      usage.cachedTokens += cachedTokens
      usage.estimatedCalls--
      overhead.set(request.id, Math.max(overhead.get(request.id) ?? 0, inputTokens - input))
      if (limits.recovery) limits.recovery.overhead[request.id] = overhead.get(request.id)
    }
    try {
      text = await invoke({
        ...request,
        onUsage,
        onTransfer: ({ reused, savedBytes, incrementalAudit }) => {
          if (incrementalAudit) row.incrementalAudit = true
          row.reused = reused
          row.savedBytes = savedBytes
        },
      })
      if (!reported && typeof text === 'string') {
        row.outputTokens = estimate(text)
        usage.outputTokens += row.outputTokens
      }
      row.failed = false
      return text
    } finally {
      limits.record?.(row, request, text)
    }
  }
  const submit = (request) =>
    new Promise((resolve, reject) => {
      if (limits.recovery && Object.hasOwn(limits.recovery.done, request.key))
        return resolve(limits.recovery.done[request.key])
      const input = estimate(request.system + '\n' + request.prompt)
      if (!limits.callBudget && !limits.tokenBudget && !limits.pause)
        return resolve(dispatch({ request, input }))
      if (!queue.length) queueMicrotask(flush)
      queue.push({ request, input, resolve, reject })
    })
  // Check a staged pair before paying for its first vote. Normal per-call
  // admission still applies after the first reply supplies actual usage.
  submit.admitPair = (plans) => {
    if (limits.recovery && Object.hasOwn(limits.recovery.done, plans[0].key)) return
    const reason = stopReason(
      plans.map((request) => ({ request, input: estimate(request.system + '\n' + request.prompt) })),
    )
    if (reason) {
      usage.stop = reason
      throw new BudgetStop(reason)
    }
  }
  return submit
}
