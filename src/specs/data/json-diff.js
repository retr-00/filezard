// Structural JSON comparison for the JSON Diff page.
// diffJson() lists what was added, removed or changed, path by path; key order
// never matters. Lists are aligned with a longest-common-subsequence match, so
// inserting one item reports one addition instead of every later item changing
// (lists longer than LCS_LIMIT² cells fall back to position by position), or
// can be compared ignoring order. toJsonPatch() writes an RFC 6902 patch that
// turns the first document into the second; when a list changes length in the
// middle it replaces that whole list, so the patch is always correct to apply.
import { hasOwn, isPlainObject } from './objects.js'

const LCS_LIMIT = 2000

/** Equality that ignores key order. */
export function deepEqual(a, b) {
  if (a === b) return true
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a)) return a.length === b.length && a.every((v, i) => deepEqual(v, b[i]))
  const ka = Object.keys(a)
  if (ka.length !== Object.keys(b).length) return false
  return ka.every(k => hasOwn(b, k) && deepEqual(a[k], b[k]))
}

/** A string that is the same for equal values (keys sorted). */
export function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`
}

const isContainer = v => v !== null && typeof v === 'object'

/** Alignment of two lists: ops 'same' | 'remove' | 'add' with indexes into a and b. */
export function alignLists(a, b) {
  const n = a.length
  const m = b.length
  const ka = a.map(canonical)
  const kb = b.map(canonical)
  if (n > LCS_LIMIT || m > LCS_LIMIT) {
    const ops = []
    for (let i = 0; i < Math.max(n, m); i++) {
      if (i < n && i < m) ops.push(ka[i] === kb[i] ? { op: 'same', i, j: i } : { op: 'remove', i }, ...(ka[i] === kb[i] ? [] : [{ op: 'add', j: i }]))
      else if (i < n) ops.push({ op: 'remove', i })
      else ops.push({ op: 'add', j: i })
    }
    return ops
  }
  // lengths[i][j] = LCS length of a[i..] and b[j..]
  const width = m + 1
  const lengths = new Uint32Array((n + 1) * width)
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lengths[i * width + j] = ka[i] === kb[j] ? lengths[(i + 1) * width + j + 1] + 1 : Math.max(lengths[(i + 1) * width + j], lengths[i * width + j + 1])
    }
  }
  const ops = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (ka[i] === kb[j]) { ops.push({ op: 'same', i, j }); i++; j++ } else if (lengths[(i + 1) * width + j] >= lengths[i * width + j + 1]) { ops.push({ op: 'remove', i }); i++ } else { ops.push({ op: 'add', j }); j++ }
  }
  while (i < n) ops.push({ op: 'remove', i: i++ })
  while (j < m) ops.push({ op: 'add', j: j++ })
  return ops
}

/**
 * Differences between two JSON values:
 * [{ type: 'added' | 'removed' | 'changed', path: (string|number)[], before?, after? }]
 * arrays: 'ordered' (default) or 'unordered' (lists compared as collections).
 */
export function diffJson(a, b, { arrays = 'ordered' } = {}) {
  const out = []
  const walk = (x, y, path) => {
    if (deepEqual(x, y)) return
    if (isPlainObject(x) && isPlainObject(y)) {
      for (const key of Object.keys(x)) {
        if (!hasOwn(y, key)) out.push({ type: 'removed', path: [...path, key], before: x[key] })
        else walk(x[key], y[key], [...path, key])
      }
      for (const key of Object.keys(y)) if (!hasOwn(x, key)) out.push({ type: 'added', path: [...path, key], after: y[key] })
      return
    }
    if (Array.isArray(x) && Array.isArray(y)) {
      if (arrays === 'unordered') {
        const pool = new Map()
        y.forEach((item, j) => {
          const k = canonical(item)
          if (!pool.has(k)) pool.set(k, [])
          pool.get(k).push(j)
        })
        x.forEach((item, i) => {
          const matches = pool.get(canonical(item))
          if (matches?.length) matches.shift()
          else out.push({ type: 'removed', path: [...path, i], before: item })
        })
        const left = [...pool.values()].flat().sort((p, q) => p - q)
        for (const j of left) out.push({ type: 'added', path: [...path, j], after: y[j] })
        return
      }
      // Removed and added items between two matches are paired up when both are
      // objects or lists, so an edited record shows its inner changes.
      const ops = alignLists(x, y)
      let removed = []
      let added = []
      const flush = () => {
        const pairs = Math.min(removed.length, added.length)
        for (let k = 0; k < pairs; k++) {
          const i = removed[k]
          const j = added[k]
          if (isContainer(x[i]) && isContainer(y[j]) && Array.isArray(x[i]) === Array.isArray(y[j])) walk(x[i], y[j], [...path, j])
          else out.push({ type: 'changed', path: [...path, j], before: x[i], after: y[j] })
        }
        for (const i of removed.slice(pairs)) out.push({ type: 'removed', path: [...path, i], before: x[i] })
        for (const j of added.slice(pairs)) out.push({ type: 'added', path: [...path, j], after: y[j] })
        removed = []
        added = []
      }
      for (const op of ops) {
        if (op.op === 'same') flush()
        else if (op.op === 'remove') removed.push(op.i)
        else added.push(op.j)
      }
      flush()
      return
    }
    out.push({ type: 'changed', path, before: x, after: y })
  }
  walk(a, b, [])
  return out
}

/** $.items[2]['odd key'] */
export function displayPath(path) {
  let text = '$'
  for (const step of path) {
    if (typeof step === 'number') text += `[${step}]`
    else if (/^[A-Za-z_$][\w$]*$/.test(step)) text += `.${step}`
    else text += `[${JSON.stringify(step)}]`
  }
  return text
}

/** RFC 6901 pointer: /items/2/odd~1key */
export function jsonPointer(path) {
  return path.map(step => `/${String(step).replace(/~/g, '~0').replace(/\//g, '~1')}`).join('')
}

/** RFC 6902 operations that turn a into b. */
export function toJsonPatch(a, b, { arrays = 'ordered' } = {}) {
  const ops = []
  const walk = (x, y, path) => {
    if (deepEqual(x, y)) return
    if (isPlainObject(x) && isPlainObject(y)) {
      for (const key of Object.keys(x)) if (!hasOwn(y, key)) ops.push({ op: 'remove', path: jsonPointer([...path, key]) })
      for (const key of Object.keys(y)) {
        if (!hasOwn(x, key)) ops.push({ op: 'add', path: jsonPointer([...path, key]), value: y[key] })
        else walk(x[key], y[key], [...path, key])
      }
      return
    }
    if (Array.isArray(x) && Array.isArray(y) && arrays === 'ordered') {
      const common = Math.min(x.length, y.length)
      const prefixSame = x.length === y.length || x.slice(0, common).every((v, i) => deepEqual(v, y[i]))
      if (x.length === y.length) {
        for (let i = 0; i < x.length; i++) walk(x[i], y[i], [...path, i])
        return
      }
      if (prefixSame && y.length > x.length) {
        for (let j = x.length; j < y.length; j++) ops.push({ op: 'add', path: jsonPointer([...path, j]), value: y[j] })
        return
      }
      if (prefixSame && x.length > y.length) {
        for (let i = x.length - 1; i >= y.length; i--) ops.push({ op: 'remove', path: jsonPointer([...path, i]) })
        return
      }
    }
    ops.push({ op: 'replace', path: jsonPointer(path), value: y })
  }
  walk(a, b, [])
  return ops
}

/** Applies RFC 6902 add/remove/replace operations (used to check generated patches). */
export function applyJsonPatch(document, ops) {
  let doc = structuredClone(document)
  for (const { op, path, value } of ops) {
    const steps = path === '' ? [] : path.slice(1).split('/').map(s => s.replace(/~1/g, '/').replace(/~0/g, '~'))
    if (!steps.length) {
      if (op === 'remove') doc = undefined
      else doc = structuredClone(value)
      continue
    }
    let parent = doc
    for (const step of steps.slice(0, -1)) parent = parent[Array.isArray(parent) ? Number(step) : step]
    const last = steps[steps.length - 1]
    if (Array.isArray(parent)) {
      const index = last === '-' ? parent.length : Number(last)
      if (op === 'add') parent.splice(index, 0, structuredClone(value))
      else if (op === 'remove') parent.splice(index, 1)
      else parent[index] = structuredClone(value)
    } else if (op === 'remove') delete parent[last]
    else Object.defineProperty(parent, last, { value: structuredClone(value), enumerable: true, writable: true, configurable: true })
  }
  return doc
}

/** Counts by change type. */
export function summarize(changes) {
  const counts = { added: 0, removed: 0, changed: 0 }
  for (const c of changes) counts[c.type]++
  return counts
}
