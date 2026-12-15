// Unbiased random choices for the utility tools (pickers, dice, numbers, names).
// Every value comes from crypto.getRandomValues; ranges are mapped with rejection
// sampling, so no result is more likely than another (no modulo bias).
//
// A "source" is a function that returns one uniformly random unsigned 32-bit
// integer per call. Tests pass a scripted source to get known answers.

const TWO_32 = 2 ** 32
const TWO_53 = 2 ** 53

/** The largest span randomBelow() accepts (2^53, every integer a double can hold exactly). */
export const MAX_SPAN = TWO_53

/** A source backed by crypto.getRandomValues, refilled 256 values at a time. */
export function cryptoSource(poolSize = 256) {
  const pool = new Uint32Array(poolSize)
  let index = poolSize
  return () => {
    if (index >= poolSize) {
      globalThis.crypto.getRandomValues(pool)
      index = 0
    }
    return pool[index++]
  }
}

const sharedSource = cryptoSource()

/** The default source (crypto). Exported so callers can pass it on explicitly. */
export function defaultSource() {
  return sharedSource()
}

/**
 * Uniform integer in [0, n) for 1 ≤ n ≤ 2^53.
 * Draws that fall above the largest multiple of n are thrown away and drawn again.
 */
export function randomBelow(n, next = defaultSource) {
  if (!Number.isInteger(n) || n < 1 || n > TWO_53) throw new RangeError('The range must hold between 1 and 2^53 values.')
  if (n === 1) return 0
  if (n <= TWO_32) {
    const limit = TWO_32 - (TWO_32 % n)
    for (;;) {
      const x = next() >>> 0
      if (x < limit) return x % n
    }
  }
  const limit = TWO_53 - (TWO_53 % n)
  for (;;) {
    // 21 high bits and 32 low bits make one uniform 53-bit integer.
    const x = (next() & 0x1fffff) * TWO_32 + (next() >>> 0)
    if (x < limit) return x % n
  }
}

/** Uniform integer from min to max, both included. */
export function randomInt(min, max, next = defaultSource) {
  if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max)) throw new RangeError('The limits must be whole numbers.')
  if (min > max) throw new RangeError('The minimum must not be larger than the maximum.')
  return min + randomBelow(max - min + 1, next)
}

/** One item from a non-empty array. */
export function pickOne(items, next = defaultSource) {
  if (!items.length) throw new RangeError('There is nothing to pick from.')
  return items[randomBelow(items.length, next)]
}

/** Fisher–Yates shuffle into a new array. */
export function shuffle(items, next = defaultSource) {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomBelow(i + 1, next)
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/** k different items in random order (a partial Fisher–Yates shuffle). */
export function sample(items, k, next = defaultSource) {
  if (!Number.isInteger(k) || k < 0 || k > items.length) throw new RangeError('Cannot pick more items than the list holds.')
  const out = [...items]
  for (let i = 0; i < k; i++) {
    const j = i + randomBelow(out.length - i, next)
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out.slice(0, k)
}

/**
 * `count` different integers from [min, max], in the order they were drawn.
 * Works for huge ranges: a sparse Fisher–Yates shuffle only remembers swapped positions.
 */
export function uniqueInts(min, max, count, next = defaultSource) {
  const span = max - min + 1
  if (!Number.isInteger(count) || count < 0) throw new RangeError('The count must be a whole number.')
  if (count > span) throw new RangeError('The range does not hold that many different values.')
  const swapped = new Map()
  const out = []
  for (let i = 0; i < count; i++) {
    const j = i + randomBelow(span - i, next)
    const atJ = swapped.has(j) ? swapped.get(j) : j
    const atI = swapped.has(i) ? swapped.get(i) : i
    swapped.set(j, atI)
    out.push(min + atJ)
  }
  return out
}

/** A source that replays fixed values (for tests and examples). Throws when it runs out. */
export function scriptedSource(values) {
  let i = 0
  return () => {
    if (i >= values.length) throw new Error('The scripted source ran out of values.')
    return values[i++]
  }
}
