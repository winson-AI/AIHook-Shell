import { createHash } from 'node:crypto'

const anchorLength = 16
const draft = (value) => typeof value === 'string' && value.length <= 65536 && value.isWellFormed()

// UTF-16 offsets follow String.slice, but never split a surrogate pair.
function split(text, offset) {
  const unit = text.charCodeAt(offset)
  return unit >= 0xdc00 && unit <= 0xdfff
}

function anchors(previous, start, end) {
  const left = Math.max(0, start - anchorLength)
  const right = Math.min(previous.length, end + anchorLength)
  return {
    before: previous.slice(split(previous, left) ? left - 1 : left, start),
    after: previous.slice(end, split(previous, right) ? right + 1 : right),
  }
}

// Detect stale drafts (even outside the anchors) and accidental patch damage.
// This is a local consistency check, not an assertion about an agent's vote.
function check(previous, current) {
  return createHash('sha256')
    .update(previous.length + ':')
    .update(previous)
    .update(current)
    .digest('base64url')
    .slice(0, 16)
}

// A single contiguous replacement keeps work linear, even for repeated text.
// If distant edits span most of the draft, send the full candidate instead.
export function buildPatch(previous, current) {
  if (!draft(previous) || !draft(current) || previous === current) return
  let start = 0
  const limit = Math.min(previous.length, current.length)
  while (start < limit && previous[start] === current[start]) start++
  if (split(previous, start)) start--
  let end = previous.length,
    next = current.length
  while (end > start && next > start && previous[end - 1] === current[next - 1]) {
    end--
    next--
  }
  if (split(previous, end)) {
    end++
    next++
  }
  const patch = {
    baseLength: previous.length,
    start,
    end,
    ...anchors(previous, start, end),
    text: current.slice(start, next),
    check: check(previous, current),
  }
  // Leave room for the instructions explaining the patch.
  const size = JSON.stringify(patch).length
  const full = JSON.stringify(current).length
  if (size * 3 <= full * 2 && size + 96 <= full) return patch
}

export function applyPatch(previous, patch) {
  if (!draft(previous) || !patch || typeof patch !== 'object' || Array.isArray(patch)) return
  const { baseLength, start, end, before, after, text } = patch
  if (
    baseLength !== previous.length ||
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    start > end ||
    end > baseLength ||
    split(previous, start) ||
    split(previous, end) ||
    !draft(text)
  )
    return
  const expected = anchors(previous, start, end)
  if (before !== expected.before || after !== expected.after) return
  const current = previous.slice(0, start) + text + previous.slice(end)
  if (draft(current) && current !== previous && patch.check === check(previous, current)) return current
}
