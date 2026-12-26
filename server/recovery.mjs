import { localId } from './preflight.mjs'
import { modelsFor } from './routes.mjs'

export const interrupted = '本地服务已中断，可从断点继续。'
const changed = '断点连接或模型配置已变化，请恢复原配置'

export function checkpointFor(task, pool, models, reference, recheck) {
  if (
    task.mode !== 'live' ||
    task.skills.length ||
    task.files.length ||
    !pool.every((e) => e.kind === 'cli' && models.has(e.id) && models.get(e.id))
  )
    return
  return {
    version: 1,
    endpoints: pool.map(({ id, name, model }) => ({ id, name, model, models: models.get(id) })),
    reference,
    recheck,
    done: {},
    inflight: {},
    overhead: {},
  }
}

export function resumeInfo({ status, checkpoint: c }) {
  if (status !== 'failed' || c?.version !== 1 || !Array.isArray(c.endpoints) || !c.done || !c.inflight) return
  const pending = new Set(Object.values(c.inflight))
  return {
    persistent: true,
    restarted: true,
    saved: Object.keys(c.done).length,
    failed: [
      ...(pending.has(localId) ? ['Ollama'] : []),
      ...c.endpoints.filter((e) => pending.has(e.id)).map((e) => e.name),
    ],
    retryAt: c.retryAt,
  }
}

// Bind only to the original CLI pair on explicit resume. Never load a
// command, credential, endpoint URL or native thread handle from a checkpoint.
export function restorePool(task, current) {
  const saved = task.checkpoint.endpoints
  if (
    task.mode !== 'live' ||
    task.files.length ||
    task.skills.length ||
    saved.length !== 2 ||
    new Set(saved.map((e) => e.model)).size !== 2 ||
    new Set(saved.map((e) => e.name)).size !== 2 ||
    new Set(saved.map((e) => e.id)).size !== 2
  )
    throw new Error(changed)
  const pool = saved.map(({ id, name, model, models }) => {
    const expected = modelsFor(model)
    if (
      !expected ||
      !models ||
      expected.standard !== models.standard ||
      expected.light !== models.light ||
      !/^[0-9a-f-]{36}$/.test(id) ||
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 36 ||
      current.some(
        (e) =>
          (e.id === id || e.name === name || (e.kind === 'cli' && e.model === model)) &&
          (e.kind !== 'cli' || e.model !== model || e.name !== name),
      )
    )
      throw new Error(changed)
    return { id, name, model, kind: 'cli', url: '', apiKey: '' }
  })
  for (const p of task.participants) {
    if (
      !pool.some((e) => e.id === p.id && e.name === p.name) ||
      !pool.some((e) => e.id === p.auditorId && e.name === p.auditorName)
    )
      throw new Error(changed)
  }
  return pool
}
