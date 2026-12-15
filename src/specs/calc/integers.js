// Whole-number tools with exact BigInt arithmetic: prime checking and factoring,
// GCD and LCM, factorials and modulo. Typed numbers are read as text so that
// numbers beyond 2^53 stay exact.
import { formatNumber, groupDigits } from './format.js'

const SUPERSCRIPT = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' }
const superscript = n => String(n).replace(/\d/g, d => SUPERSCRIPT[d])

/** Reads a whole number typed as text ("1,234,567", "-42"); returns a BigInt or null. */
export function parseBigInt(text) {
  const t = String(text ?? '').trim().replace(/[\s,_]/g, '').replace(/^−/, '-')
  if (!/^[+-]?\d+$/.test(t)) return null
  return BigInt(t)
}

/** Reads a decimal exactly: "-12.345" → { int: -12345n, scale: 3 } (value = int ÷ 10^scale). */
export function parseExactDecimal(text) {
  const t = String(text ?? '').trim().replace(/[\s,_]/g, '').replace(/^−/, '-')
  const match = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(t)
  if (!match || (!match[2] && !match[3])) return null
  const fraction = match[3] || ''
  return { int: BigInt(`${match[1] === '-' ? '-' : ''}${match[2] || '0'}${fraction}`), scale: fraction.length }
}

/** Writes int ÷ 10^scale as a decimal string without trailing zeros. */
export function formatExactDecimal(int, scale) {
  const negative = int < 0n
  let digits = (negative ? -int : int).toString()
  if (scale > 0) {
    digits = digits.padStart(scale + 1, '0')
    digits = `${digits.slice(0, -scale)}.${digits.slice(-scale)}`.replace(/\.?0+$/, '')
  }
  return `${negative && digits !== '0' ? '-' : ''}${digits}`
}

export const absBig = n => (n < 0n ? -n : n)

export function gcd(a, b) {
  let x = absBig(a)
  let y = absBig(b)
  while (y) [x, y] = [y, x % y]
  return x
}

export function lcm(a, b) {
  if (a === 0n || b === 0n) return 0n
  return absBig((a / gcd(a, b)) * b)
}

export function modPow(base, exponent, modulus) {
  let result = 1n
  let b = ((base % modulus) + modulus) % modulus
  let e = exponent
  while (e > 0n) {
    if (e & 1n) result = (result * b) % modulus
    b = (b * b) % modulus
    e >>= 1n
  }
  return result
}

function primesBelow(limit) {
  const sieve = new Uint8Array(limit)
  const primes = []
  for (let i = 2; i < limit; i++) {
    if (sieve[i]) continue
    primes.push(BigInt(i))
    for (let j = i * i; j < limit; j += i) sieve[j] = 1
  }
  return primes
}

const TRIAL_PRIMES = primesBelow(10000)
const SMALL_PRIMES = TRIAL_PRIMES.slice(0, 168) // the primes below 1,000
const MR_BASES = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n, 41n]
/** Below this, Miller–Rabin with the first 13 primes as bases is proven exact (Sorenson & Webster, 2015). */
export const DETERMINISTIC_LIMIT = 3317044064679887385961981n

/** Miller–Rabin. Exact below DETERMINISTIC_LIMIT; above it a "probable prime" test. */
export function isPrime(n) {
  if (n < 2n) return false
  for (const p of SMALL_PRIMES) {
    if (n === p) return true
    if (n % p === 0n) return false
  }
  if (n < 1000000n) return true // no prime factor below 1,000 and below 1,000²
  let d = n - 1n
  let s = 0
  while ((d & 1n) === 0n) { d >>= 1n; s++ }
  next: for (const a of MR_BASES) {
    let x = modPow(a, d, n)
    if (x === 1n || x === n - 1n) continue
    for (let r = 1; r < s; r++) {
      x = (x * x) % n
      if (x === n - 1n) continue next
    }
    return false
  }
  return true
}

/** Pollard–Brent: a non-trivial factor of the composite n, or null when the step budget runs out. */
function pollardBrent(n, budget) {
  if ((n & 1n) === 0n) return 2n
  for (let c = 1n; c < 50n; c++) {
    const f = v => (v * v + c) % n
    let y = 2n
    let r = 1
    let q = 1n
    let g = 1n
    let x = y
    let ys = y
    const m = 64
    while (g === 1n) {
      x = y
      for (let i = 0; i < r; i++) y = f(y)
      budget.steps += r
      let k = 0
      while (k < r && g === 1n) {
        ys = y
        const steps = Math.min(m, r - k)
        for (let i = 0; i < steps; i++) {
          y = f(y)
          q = (q * absBig(x - y)) % n
        }
        budget.steps += steps
        if (budget.steps > budget.max) return null
        g = gcd(q, n)
        k += m
      }
      r *= 2
    }
    if (g === n) {
      do {
        ys = f(ys)
        g = gcd(absBig(x - ys), n)
        budget.steps++
      } while (g === 1n && budget.steps <= budget.max)
    }
    if (g !== n && g !== 1n) return g
  }
  return null
}

/**
 * Prime factors of |n| as [[prime, exponent], …] in ascending order. Trial division to
 * 10,000, then Pollard–Brent within a step budget; parts it cannot split in time are
 * returned in `unfactored`.
 */
export function factorize(n, { maxSteps = 60000 } = {}) {
  const counts = new Map()
  const add = p => counts.set(p, (counts.get(p) || 0) + 1)
  let rest = absBig(n)
  const unfactored = []
  if (rest < 2n) return { factors: [], unfactored, complete: true }
  for (const p of TRIAL_PRIMES) {
    if (p * p > rest) break
    while (rest % p === 0n) { add(p); rest /= p }
  }
  const budget = { steps: 0, max: maxSteps }
  const stack = rest > 1n ? [rest] : []
  while (stack.length) {
    const m = stack.pop()
    if (m === 1n) continue
    if (m < 100000000n || isPrime(m)) { add(m); continue } // below 10,000² a trial-divided rest is prime
    const d = pollardBrent(m, budget)
    if (d === null) unfactored.push(m)
    else stack.push(d, m / d)
  }
  const factors = [...counts.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))
  return { factors, unfactored, complete: unfactored.length === 0 }
}

export const formatFactors = factors => factors.map(([p, e]) => `${groupDigits(p.toString())}${e > 1 ? superscript(e) : ''}`).join(' × ')

function nextPrime(n, step) {
  let candidate = n + BigInt(step)
  for (let i = 0; i < 100000; i++, candidate += BigInt(step)) {
    if (candidate < 2n) return null
    if (isPrime(candidate)) return candidate
  }
  return null
}

const describeDigits = s => `${groupDigits(s)}`

export const primeChecker = {
  inputs: [
    { key: 'number', label: 'Whole number', type: 'text', default: '1001', wide: true, placeholder: 'e.g. 97 or 1000000007', help: 'Up to 100 digits' },
  ],
  required: ['number'],
  compute(v) {
    const n = parseBigInt(v.number)
    if (n === null) return { error: 'Enter a whole number, such as 97.' }
    const digits = absBig(n).toString().length
    if (digits > 100) return { error: 'Enter a number with at most 100 digits.' }
    if (n < 2n) {
      return {
        results: [
          { label: describeDigits(n.toString()), value: 'Not prime', primary: true, hint: 'Prime numbers start at 2' },
          { label: 'Next prime', value: '2' },
        ],
      }
    }
    const prime = isPrime(n)
    const exact = n < DETERMINISTIC_LIMIT
    const results = [
      {
        label: describeDigits(n.toString()),
        value: prime ? (exact ? 'Prime' : 'Probably prime') : 'Not prime',
        primary: true,
        hint: prime && !exact ? 'Passed a strong probable-prime test; numbers this large are not proven prime here' : undefined,
      },
    ]
    let note
    if (!prime) {
      const { factors, unfactored, complete } = factorize(n)
      const shown = formatFactors(factors)
      const leftover = unfactored.map(m => `(a ${formatNumber(m.toString().length)}-digit number)`).join(' × ')
      results.push({ label: 'Prime factors', value: [shown, leftover].filter(Boolean).join(' × ') })
      if (factors.length) results.push({ label: 'Smallest prime factor', value: groupDigits(factors[0][0].toString()) })
      if (complete) {
        const divisors = factors.reduce((count, [, e]) => count * BigInt(e + 1), 1n)
        results.push({ label: 'Number of divisors', value: groupDigits(divisors.toString()) })
      } else {
        note = 'Part of this number has only large prime factors, which take too long to find in the browser; that part is shown by its length. It is still certainly not prime.'
      }
    }
    const before = nextPrime(n, -1)
    const after = nextPrime(n, 1)
    if (before !== null) results.push({ label: 'Previous prime', value: groupDigits(before.toString()) })
    if (after !== null) results.push({ label: 'Next prime', value: groupDigits(after.toString()) })
    return { results, note }
  },
  notes: 'Uses the Miller–Rabin test, which is exact for numbers below 3.3 × 10²⁴ with the bases used here. Factors are found by trial division and Pollard’s rho method.',
}

// ── GCD and LCM ──────────────────────────────────────────────────────────────

/** Reads integers separated by commas, spaces or new lines. Returns { values } or { error }. */
export function parseIntegerList(text, { max = 1000 } = {}) {
  const tokens = String(text ?? '').split(/[\s,;]+/).filter(Boolean)
  if (!tokens.length) return { error: 'Enter some whole numbers.' }
  if (tokens.length > max) return { error: `Enter at most ${formatNumber(max)} numbers.` }
  const values = []
  for (const token of tokens) {
    const n = parseBigInt(token)
    if (n === null) return { error: `"${token.slice(0, 30)}" is not a whole number. GCD and LCM work with whole numbers.` }
    if (absBig(n).toString().length > 1000) return { error: 'Numbers are limited to 1,000 digits.' }
    values.push(n)
  }
  return { values }
}

const LCM_LIMIT = 10n ** 20000n

const showBig = n => {
  const s = n.toString()
  return s.length > 400 ? `${s.slice(0, 12)}… (${formatNumber(s.length)} digits)` : groupDigits(s)
}

export const gcdLcmCalculator = {
  inputs: [
    { key: 'numbers', label: 'Whole numbers', type: 'text', default: '12, 18, 30', wide: true, placeholder: '12, 18, 30', help: 'Two or more, separated by commas or spaces' },
  ],
  required: ['numbers'],
  compute(v) {
    const parsed = parseIntegerList(v.numbers)
    if (parsed.error) return { error: parsed.error }
    const { values } = parsed
    if (values.length < 2) return { error: 'Enter at least two numbers.' }
    const g = values.reduce((acc, n) => gcd(acc, n), 0n)
    let l = 1n
    for (const n of values) {
      l = lcm(l, n)
      if (l >= LCM_LIMIT) return { error: 'The LCM has more than 20,000 digits, which is too large to show.' }
    }
    const results = [
      { label: 'Greatest common divisor (GCD)', value: g === 0n ? '0' : showBig(g), primary: true },
      { label: 'Least common multiple (LCM)', value: showBig(l), primary: true },
      { label: 'Coprime (GCD is 1)', value: g === 1n ? 'Yes' : 'No' },
    ]
    let table
    if (values.length === 2 && values.every(n => absBig(n).toString().length <= 40)) {
      let [a, b] = values.map(absBig).sort((x, y) => (x < y ? 1 : x > y ? -1 : 0))
      const rows = []
      while (b !== 0n && rows.length < 200) {
        rows.push([`${groupDigits(a.toString())} = ${groupDigits((a / b).toString())} × ${groupDigits(b.toString())} + ${groupDigits((a % b).toString())}`])
        ;[a, b] = [b, a % b]
      }
      if (rows.length) table = { columns: ['Euclid’s algorithm'], rows }
    }
    return { results, table }
  },
  notes: 'GCD by Euclid’s algorithm; LCM(a, b) = |a × b| ÷ GCD(a, b), applied across the list. Exact for numbers of any size.',
}

// ── Factorial (text shell: the result can have thousands of digits) ─────────

export const FACTORIAL_MAX = 10000

export function bigFactorial(n) {
  let result = 1n
  for (let i = 2n; i <= BigInt(n); i++) result *= i
  return result
}

/** Trailing zeros of n! (Legendre): ⌊n/5⌋ + ⌊n/25⌋ + … */
export function factorialTrailingZeros(n) {
  let zeros = 0
  for (let p = 5; p <= n; p *= 5) zeros += Math.floor(n / p)
  return zeros
}

export const factorialCalculator = {
  input: false,
  options: [
    { key: 'n', label: `n (0 to ${formatNumber(FACTORIAL_MAX)})`, type: 'number', default: 20, min: 0, max: FACTORIAL_MAX, step: 1 },
    { key: 'group', label: 'Group digits with commas', type: 'toggle', default: false },
  ],
  run(_, options) {
    const n = options.n
    if (!Number.isInteger(n)) return { error: 'Factorials are for whole numbers: enter 0, 1, 2, …' }
    const digits = bigFactorial(n).toString()
    return {
      output: options.group ? groupDigits(digits) : digits,
      stats: [
        { label: `${formatNumber(n)}! has`, value: `${formatNumber(digits.length)} ${digits.length === 1 ? 'digit' : 'digits'}` },
        { label: 'Trailing zeros', value: formatNumber(factorialTrailingZeros(n)) },
        { label: 'Approximately', value: digits.length > 12 ? `${digits[0]}.${digits.slice(1, 10)} × 10^${digits.length - 1}` : groupDigits(digits) },
      ],
    }
  },
  output: { label: 'n!', filename: 'factorial.txt' },
  monospace: true,
  notes: 'n! = 1 × 2 × 3 × … × n, worked out exactly.',
}

// ── Modulo ───────────────────────────────────────────────────────────────────

/** Euclidean, floored and truncated remainders of a ÷ n (BigInt, n ≠ 0). */
export function remainders(a, n) {
  const truncatedQ = a / n // BigInt division truncates toward zero
  const truncatedR = a - truncatedQ * n
  const flooredQ = truncatedR !== 0n && (truncatedR < 0n) !== (n < 0n) ? truncatedQ - 1n : truncatedQ
  const flooredR = a - flooredQ * n
  const euclidR = truncatedR < 0n ? truncatedR + absBig(n) : truncatedR
  const euclidQ = (a - euclidR) / n
  return { euclid: [euclidQ, euclidR], floored: [flooredQ, flooredR], truncated: [truncatedQ, truncatedR] }
}

export const moduloCalculator = {
  inputs: [
    { key: 'a', label: 'Number (dividend)', type: 'text', default: '17' },
    { key: 'n', label: 'Modulus (divisor)', type: 'text', default: '5' },
  ],
  required: ['a', 'n'],
  compute(v) {
    const a = parseExactDecimal(v.a)
    const n = parseExactDecimal(v.n)
    if (!a) return { error: 'Enter the number to divide, such as 17 or -7.5.' }
    if (!n) return { error: 'Enter the modulus, such as 5.' }
    if (a.int.toString().length > 1000 || n.int.toString().length > 1000) return { error: 'Numbers are limited to 1,000 digits.' }
    if (n.int === 0n) return { error: 'The modulus cannot be 0.' }
    // Bring both to the same number of decimal places so the arithmetic stays exact.
    const scale = Math.max(a.scale, n.scale)
    const A = a.int * 10n ** BigInt(scale - a.scale)
    const N = n.int * 10n ** BigInt(scale - n.scale)
    const r = remainders(A, N)
    const show = x => groupDigits(formatExactDecimal(x, scale))
    const showQ = q => groupDigits(q.toString())
    const aText = formatExactDecimal(A, scale)
    const nText = formatExactDecimal(N, scale)
    return {
      results: [
        { label: `${groupDigits(aText)} mod ${groupDigits(nText)}`, value: show(r.euclid[1]), primary: true, hint: 'Always 0 or more' },
        { label: 'Quotient', value: showQ(r.euclid[0]) },
        { label: 'Check', value: `${showQ(r.euclid[0])} × ${groupDigits(nText)} + ${show(r.euclid[1])} = ${groupDigits(aText)}` },
      ],
      table: {
        columns: ['Convention', 'Remainder', 'Quotient', 'Used by'],
        rows: [
          ['Euclidean (never negative)', show(r.euclid[1]), showQ(r.euclid[0]), 'Number theory, modular arithmetic'],
          ['Floored (sign of the divisor)', show(r.floored[1]), showQ(r.floored[0]), 'Python %, Excel MOD, Ruby'],
          ['Truncated (sign of the number)', show(r.truncated[1]), showQ(r.truncated[0]), 'JavaScript %, C, C++, Java, C#, Go'],
        ],
      },
    }
  },
  notes: 'a mod n is the remainder after dividing a by n. For negative numbers, languages disagree on the sign, so all three conventions are shown. Decimals are worked out exactly.',
}
