import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { prepare, preflightModel, sharedContexts, failures } from './preflight.mjs'
import {
  checkBinding,
  digest,
  receiptDurations,
  receiptLifetime,
  validEntry,
  variantKey,
} from './receipts.mjs'
import { restorePool } from './recovery.mjs'

// Bind the vault to this data directory and the implementation that issued
// approvals. A display copy in task history is never a cache seed.
const policy = digest(
  [
    'receipt-store',
    'lessons',
    'receipts',
    'engine',
    'preflight',
    'acceptance',
    'routes',
    'local',
    'cli',
    'context',
    'delta',
    'quota',
    'budget',
    'recovery',
    'api',
  ]
    .map((name) => digest(readFileSync(new URL('./' + name + '.mjs', import.meta.url))))
    .join('/'),
)
const version = 1
const limit = 64
const cap = 32 * 1024 * 1024
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const failure = '本机凭证存储不可用，已停用跨重启复用。'
const invalid = '已忽略失效或损坏的本机凭证。'

function privatePath(path, directory = false) {
  const s = lstatSync(path)
  if (
    (directory ? !s.isDirectory() : !s.isFile()) ||
    s.isSymbolicLink() ||
    (!directory && s.nlink !== 1) ||
    (process.getuid && (s.uid !== process.getuid() || (s.mode & 0o077) !== 0))
  )
    throw Error(failure)
  return s
}
function remove(path) {
  try {
    unlinkSync(path)
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
}

export function receiptStore({ directory, endpoints, taskPath, now = Date.now }) {
  const home = join(directory, '.receipts')
  const keyPath = join(home, 'local.key')
  const index = join(home, 'approvals.bin')
  const restored = new Set()
  let loading = true,
    disabled = false,
    notice = '',
    last = ''
  function key(create) {
    if (create) mkdirSync(home, { recursive: true, mode: 0o700 })
    privatePath(home, true)
    if (create && !existsSync(keyPath)) {
      writeFileSync(keyPath, randomBytes(32), { flag: 'wx', mode: 0o600, flush: true })
    }
    if (privatePath(keyPath).size !== 32) throw Error(failure)
    return readFileSync(keyPath)
  }
  function aad() {
    return Buffer.from(JSON.stringify(['AIHook receipts', version, realpathSync(directory), policy]))
  }
  // Bind to explicit credentials without storing their values or emitting
  // identifiers to clients. Login file changes are checked by validEntry.
  function environment(k) {
    const names = [
      'CODEX_API_KEY',
      'OPENAI_API_KEY',
      'GEMINI_API_KEY',
      'GOOGLE_API_KEY',
      'GOOGLE_CLOUD_PROJECT',
    ]
    return createHmac('sha256', k)
      .update(JSON.stringify(names.map((n) => process.env[n] ?? null)))
      .digest('hex')
  }
  function historyHash(id) {
    if (!uuid.test(id)) throw Error(invalid)
    const path = taskPath(id)
    const s = lstatSync(path)
    if (!s.isFile() || s.size > cap) throw Error(invalid)
    return digest(readFileSync(path))
  }
  function sourceHashes(entry) {
    const ids = [
      entry.proof.sourceId,
      entry.root.sourceId,
      entry.recipe.sourceTaskId,
      entry.recipe.lesson?.id,
    ].filter(Boolean)
    return [...new Set(ids)].map((id) => [id, historyHash(id)])
  }
  function acceptable(entry) {
    try {
      if (
        !validEntry(entry, entry.scope, now()) ||
        entry.binding.model !== preflightModel() ||
        !receiptDurations.includes(entry.recipe.receiptDays) ||
        entry.proof.expiresAt > entry.root.issuedAt + receiptLifetime(entry.recipe.receiptDays) ||
        entry.proof.issuedAt > now() + 60000 ||
        entry.proof.expiresAt !== entry.root.expiresAt
      )
        return false
      if (entry.sources && entry.sources.some(([id, hash]) => historyHash(id) !== hash)) return false
      if (entry.env && environment(key(false)) !== entry.env) return false
      return true
    } catch {
      return false
    }
  }
  function recover(entry) {
    if (!entry.recipe.receiptDays || !entry.sources || !entry.env || !acceptable(entry)) throw Error(invalid)
    const { recipe, connections, reference, binding, proof } = entry
    const seed = { ...recipe, checkpoint: { endpoints: connections } }
    if (JSON.stringify(sourceHashes(entry)) !== JSON.stringify(entry.sources)) throw Error(invalid)
    const packet = prepare(seed, reference, binding)
    if (
      packet.key !== entry.scope ||
      packet.brief !== entry.brief ||
      (entry.slot !== entry.scope && entry.slot !== variantKey(entry.scope, entry.text)) ||
      failures(entry.text, recipe.rules, recipe.language === 'en', recipe.acceptance).length
    )
      throw Error(invalid)
    const pool = restorePool(seed, endpoints)
    checkBinding(entry, pool, preflightModel())
    if (pool.some((p) => endpoints.some((e) => e.model === p.model && e.id !== p.id))) throw Error(invalid)
    for (const e of pool) if (!endpoints.some((p) => p.id === e.id)) endpoints.push({ ...e, restored: true })
    restored.add(proof.id)
    cache.set(entry.slot, entry)
  }
  function save() {
    if (loading || disabled) return
    const records = cache.values().filter((e) => e.recipe.receiptDays > 0 && e.sources && e.env)
    try {
      if (!records.length) {
        if (existsSync(home)) {
          privatePath(home, true)
          remove(index)
        }
        last = ''
        return
      }
      const k = key(true)
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', k, iv)
      cipher.setAAD(aad())
      const encrypted = Buffer.concat([cipher.update(JSON.stringify(records), 'utf8'), cipher.final()])
      const blob = Buffer.concat([iv, cipher.getAuthTag(), encrypted])
      if (blob.length > cap) throw Error(failure)
      const tmp = join(home, randomUUID() + '.tmp')
      try {
        writeFileSync(tmp, blob, { flag: 'wx', mode: 0o600, flush: true })
        renameSync(tmp, index)
      } finally {
        remove(tmp)
      }
      last = digest(blob)
    } catch {
      notice = failure
      disabled = true
      try {
        privatePath(home, true)
        remove(index)
      } catch {}
    }
  }
  function current() {
    if (!last || disabled) return
    try {
      privatePath(home, true)
      if (privatePath(index).size <= cap && digest(readFileSync(index)) === last) return
    } catch {}
    notice = invalid
    last = ''
    cache.clear(false)
  }
  const cache = sharedContexts(now, { valid: acceptable, changed: save, limit })
  if (existsSync(index)) {
    try {
      const k = key(false)
      if (privatePath(index).size > cap) throw Error(invalid)
      const blob = readFileSync(index)
      const cipher = createDecipheriv('aes-256-gcm', k, blob.subarray(0, 12))
      cipher.setAAD(aad())
      cipher.setAuthTag(blob.subarray(12, 28))
      const records = JSON.parse(Buffer.concat([cipher.update(blob.subarray(28)), cipher.final()]).toString())
      if (!Array.isArray(records) || records.length > limit) throw Error(invalid)
      last = digest(blob)
      for (const entry of records) {
        try {
          recover(entry)
        } catch {
          notice = invalid
        }
      }
    } catch {
      notice = invalid
    }
  }
  loading = false
  if (notice) save()
  return {
    get(slot) {
      current()
      return cache.get(slot)
    },
    find(filter) {
      current()
      return cache.find(filter)
    },
    set(slot, entry) {
      current()
      if (!entry.recipe.receiptDays || disabled) {
        cache.set(slot, entry)
        return
      }
      try {
        const sources = sourceHashes(entry)
        const env = environment(key(true))
        cache.set(slot, { ...entry, sources, env })
      } catch {
        notice = failure
        cache.remove(slot)
      }
    },
    revoke(filter) {
      cache.revoke(filter)
    },
    invalidateWeights(binding) {
      cache.revoke((e) => e.binding.model !== binding.model || e.binding.digest !== binding.digest)
    },
    clear() {
      current()
      cache.clear()
      restored.clear()
    },
    wasRestored(entry) {
      return restored.has(entry.proof.id)
    },
    state() {
      current()
      const records = cache.values().filter((e) => e.env)
      return {
        count: disabled ? 0 : records.length,
        restored: records.filter((e) => restored.has(e.proof.id)).length,
        notice,
      }
    },
    close() {
      cache.clear(false)
    },
  }
}
