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
  const overhead = new Map()
  function flush() {
    const batch = queue
    queue = []
    const needed = batch.reduce(
      (sum, { input, request }) =>
        sum + input + (overhead.get(request.id) ?? 0) + (request.stage === 'synthesis' ? 1024 : 512),
      0,
    )
    const { tokenBudget, callBudget } = limits
    if (usage.calls + batch.length > callBudget) usage.stop = 'calls'
    else if (usage.inputTokens + usage.outputTokens + needed > tokenBudget) usage.stop = 'tokens'
    for (const item of batch) {
      if (usage.stop) item.reject(new BudgetStop(usage.stop))
      else item.resolve(dispatch(item))
    }
  }
  async function dispatch({ request, input }) {
    request.signal.throwIfAborted()
    usage.calls++
    usage.inputTokens += input
    usage.estimatedCalls++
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
      usage.inputTokens += inputTokens - input
      usage.outputTokens += outputTokens
      usage.cachedTokens += cachedTokens
      usage.estimatedCalls--
      overhead.set(request.id, Math.max(overhead.get(request.id) ?? 0, inputTokens - input))
    }
    const text = await invoke({ ...request, onUsage })
    if (!reported && typeof text === 'string') usage.outputTokens += estimate(text)
    return text
  }
  return (request) =>
    new Promise((resolve, reject) => {
      const input = estimate(request.system + '\n' + request.prompt)
      if (!limits.callBudget && !limits.tokenBudget) return resolve(dispatch({ request, input }))
      if (!queue.length) queueMicrotask(flush)
      queue.push({ request, input, resolve, reject })
    })
}
