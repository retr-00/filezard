// Algebra calculators: powers and roots, logarithms, and quadratic equations.
import { formatSig, formatNumber, groupDigits } from './format.js'
import { power, nthRoot, CalcError } from './expression.js'
import { gcd, absBig } from './integers.js'

const num = value => (typeof value === 'number' && Number.isFinite(value) ? value : NaN)
const show = value => formatSig(value, 12)
const SUB = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '.': '.', '-': '₋' }
const subscript = text => String(text).replace(/[\d.-]/g, c => SUB[c])

function safely(fn) {
  try {
    return { value: fn() }
  } catch (e) {
    if (e instanceof CalcError) return { error: e.message }
    throw e
  }
}

// ── Powers and roots ─────────────────────────────────────────────────────────

/** "1st", "2nd", "4th", "22nd", "0.5th" */
export function ordinal(n) {
  if (!Number.isInteger(n)) return `${formatNumber(n)}th`
  const tens = Math.abs(n) % 100
  const suffix = tens >= 11 && tens <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][Math.abs(n) % 10] || 'th'
  return `${formatNumber(n)}${suffix}`
}

/** Exact integer power as a digit string, or null when it is not a whole number or too long. */
export function exactPower(base, exponent, maxDigits = 1000) {
  if (!Number.isInteger(base) || !Number.isInteger(exponent) || exponent < 0 || !Number.isSafeInteger(base)) return null
  if (base !== 0 && Math.abs(base) !== 1 && exponent * Math.log10(Math.abs(base)) > maxDigits) return null
  return (BigInt(base) ** BigInt(exponent)).toString()
}

export const exponentCalculator = {
  inputs: [
    { key: 'mode', label: 'Work out', type: 'select', default: 'power', choices: [{ value: 'power', label: 'A power (xʸ)' }, { value: 'root', label: 'A root (ʸ√x)' }], wide: true },
    { key: 'base', label: 'Base (x)', type: 'number', default: 2, show: v => v.mode !== 'root' },
    { key: 'exponent', label: 'Exponent (y)', type: 'number', default: 10, show: v => v.mode !== 'root' },
    { key: 'radicand', label: 'Number (x)', type: 'number', default: 27, show: v => v.mode === 'root' },
    { key: 'degree', label: 'Root (y)', type: 'number', default: 3, help: '2 = square root, 3 = cube root', show: v => v.mode === 'root' },
  ],
  compute(v) {
    if (v.mode === 'root') {
      const x = num(v.radicand)
      const n = num(v.degree)
      if (Number.isNaN(x) || Number.isNaN(n)) return { error: 'Enter the number and the root.' }
      const out = safely(() => nthRoot(x, n))
      if (out.error) return { error: out.error }
      if (!Number.isFinite(out.value)) return { error: 'The result is too large to show.' }
      const name = n === 2 ? 'Square root' : n === 3 ? 'Cube root' : `${ordinal(n)} root`
      const check = safely(() => power(out.value, n))
      const exact = Number.isInteger(out.value) && Number.isInteger(n) && n > 0 && exactPower(out.value, n) === String(x)
      return {
        results: [
          { label: `${name} of ${show(x)}`, value: show(out.value), primary: true, hint: exact ? 'Exact' : undefined },
          { label: 'Check', value: `${show(out.value)}^${formatNumber(n)} = ${check.error ? '—' : show(check.value)}` },
          { label: 'As a power', value: `${show(x)}^(1/${formatNumber(n)})` },
        ],
      }
    }
    const x = num(v.base)
    const y = num(v.exponent)
    if (Number.isNaN(x) || Number.isNaN(y)) return { error: 'Enter the base and the exponent.' }
    const out = safely(() => power(x, y))
    if (out.error) return { error: out.error }
    if (!Number.isFinite(out.value)) return { error: 'The result is too large to show (above about 1.8 × 10³⁰⁸).' }
    const results = [{ label: `${show(x)}^${show(y)}`, value: show(out.value), primary: true }]
    const exact = exactPower(x, y)
    if (exact && exact.length > 12) results.push({ label: `Exact value (${formatNumber(exact.replace('-', '').length)} digits)`, value: exact.length > 400 ? `${exact.slice(0, 40)}… (copy from the scientific form)` : groupDigits(exact) })
    if (Number.isInteger(x) && Number.isInteger(y) && y < 0 && x !== 0) {
      const positive = exactPower(x, -y)
      if (positive && positive.length <= 30) results.push({ label: 'As a fraction', value: `1/${groupDigits(positive.replace('-', ''))}${positive.startsWith('-') ? ' (negative)' : ''}` })
    }
    if (out.value !== 0) results.push({ label: 'Scientific notation', value: out.value.toExponential(10).replace(/\.?0+e/, 'e') })
    return { results }
  },
  notes: 'x^y multiplies x by itself y times; a negative exponent means 1 ÷ x^|y|, and a fraction such as 1/3 means a root. 0^0 is taken as 1. Negative numbers have real odd roots (∛−8 = −2) but no real even roots.',
}

// ── Logarithms ───────────────────────────────────────────────────────────────

export function logBase(x, base) {
  if (base === 10) return Math.log10(x)
  if (base === 2) return Math.log2(x)
  if (base === Math.E) return Math.log(x)
  return Math.log(x) / Math.log(base)
}

export const logarithmCalculator = {
  inputs: [
    { key: 'x', label: 'Number (x)', type: 'number', default: 1000 },
    { key: 'base', label: 'Base', type: 'select', default: '10', choices: [{ value: '10', label: '10 (common log)' }, { value: 'e', label: 'e (natural log, ln)' }, { value: '2', label: '2 (binary log)' }, { value: 'custom', label: 'Other base' }] },
    { key: 'customBase', label: 'Base (b)', type: 'number', default: 3, show: v => v.base === 'custom' },
  ],
  compute(v) {
    const x = num(v.x)
    if (Number.isNaN(x)) return { error: 'Enter a number.' }
    if (x <= 0) return { error: 'Logarithms are only defined for numbers greater than 0.' }
    const base = v.base === 'e' ? Math.E : v.base === 'custom' ? num(v.customBase) : Number(v.base)
    if (Number.isNaN(base)) return { error: 'Enter the base.' }
    if (base <= 0 || base === 1) return { error: 'The base must be greater than 0 and not 1.' }
    const value = logBase(x, base)
    const label = v.base === 'e' ? `ln(${show(x)})` : `log${subscript(v.base === 'custom' ? show(base) : v.base)}(${show(x)})`
    return {
      results: [
        { label, value: show(value), primary: true },
        { label: 'Check', value: `${v.base === 'e' ? 'e' : show(base)}^${show(value)} = ${show(Math.pow(base, value))}` },
        { label: 'Natural log, ln(x)', value: show(Math.log(x)) },
        { label: 'Common log, log₁₀(x)', value: show(Math.log10(x)) },
        { label: 'Binary log, log₂(x)', value: show(Math.log2(x)) },
      ],
    }
  },
  notes: 'log_b(x) is the power you raise b to in order to get x: log₁₀(1000) = 3 because 10³ = 1000. Any base works through ln(x) ÷ ln(b).',
}

// ── Quadratic equations ──────────────────────────────────────────────────────

export function isqrt(n) {
  if (n < 0n) throw new Error('negative')
  if (n < 2n) return n
  let x = BigInt(Math.floor(Math.sqrt(Number(n))))
  while (x * x > n) x--
  while ((x + 1n) * (x + 1n) <= n) x++
  return x
}

/**
 * Writes √d as k√m with m square-free. d is at most 10^12, so plain Number arithmetic
 * is exact; dividing out each prime completely keeps the loop short.
 */
export function simplifyRoot(d) {
  let rest = Number(d)
  let k = 1
  let m = 1
  for (let p = 2; p * p <= rest; p += p === 2 ? 1 : 2) {
    let e = 0
    while (rest % p === 0) { rest /= p; e++ }
    if (e) {
      k *= p ** Math.floor(e / 2)
      if (e % 2) m *= p
    }
  }
  return { k: BigInt(k), m: BigInt(m * rest) } // what is left of rest is 1 or a prime
}

const minus = text => String(text).replace(/^-/, '−')

/**
 * Exact roots for whole-number coefficients: rational ("1/2"), surds ("(3 ± √17)/4")
 * or complex ("(−1 ± i√2)/3"). Returns null when the numbers are too large.
 */
export function exactRoots(a, b, c) {
  if (![a, b, c].every(Number.isSafeInteger) || a === 0) return null
  const A = BigInt(a)
  const B = BigInt(b)
  const C = BigInt(c)
  const D = B * B - 4n * A * C
  if (absBig(D) > 10n ** 12n) return null
  const twoA = 2n * A
  const reduce = (n, d) => {
    const g = gcd(n, d) || 1n
    let [rn, rd] = [n / g, d / g]
    if (rd < 0n) { rn = -rn; rd = -rd }
    return rd === 1n ? minus(rn) : `${minus(rn)}/${rd}`
  }
  if (D >= 0n) {
    const s = isqrt(D)
    if (s * s === D) {
      const r1 = reduce(-B + s, twoA)
      const r2 = reduce(-B - s, twoA)
      return r1 === r2 ? `x = ${r1}` : `x = ${r1} or x = ${r2}`
    }
  }
  // x = (−B ± k√m) / 2A, divided through by the common factor g of B, k and 2A.
  const { k, m } = simplifyRoot(D < 0n ? -D : D)
  let g = gcd(gcd(B, k), twoA) || 1n
  if (twoA < 0n) g = -g // keeps the denominator positive
  const p = -B / g
  const q = absBig(k / g)
  const den = twoA / g
  const coefficient = q === 1n ? '' : String(q)
  const rootText = D < 0n ? (m === 1n ? `${coefficient}i` : `${coefficient}i√${m}`) : `${coefficient}√${m}`
  const top = p === 0n ? `±${rootText}` : `${minus(p)} ± ${rootText}`
  return den === 1n ? `x = ${top}` : p === 0n ? `x = ${top}/${den}` : `x = (${top})/${den}`
}

export function solveQuadratic(a, b, c) {
  if (a === 0) {
    if (b === 0) return { kind: c === 0 ? 'all' : 'none' }
    return { kind: 'linear', roots: [-c / b] }
  }
  const D = b * b - 4 * a * c
  if (D > 0) {
    // Avoids losing digits when b² is much larger than 4ac.
    const q = -(b + Math.sign(b || 1) * Math.sqrt(D)) / 2
    const r1 = q / a
    const r2 = c / q
    return { kind: 'real', D, roots: r1 >= r2 ? [r1, r2] : [r2, r1] }
  }
  if (D === 0) return { kind: 'double', D, roots: [-b / (2 * a)] }
  return { kind: 'complex', D, re: -b / (2 * a), im: Math.sqrt(-D) / (2 * Math.abs(a)) }
}

export const quadraticSolver = {
  inputs: [
    { key: 'a', label: 'a (x² term)', type: 'number', default: 1 },
    { key: 'b', label: 'b (x term)', type: 'number', default: -3 },
    { key: 'c', label: 'c (constant)', type: 'number', default: 2 },
  ],
  columns: 3,
  compute(v) {
    const [a, b, c] = [num(v.a), num(v.b), num(v.c)]
    if ([a, b, c].some(Number.isNaN)) return { error: 'Enter a, b and c.' }
    const equation = `${show(a)}x² ${b < 0 ? '−' : '+'} ${show(Math.abs(b))}x ${c < 0 ? '−' : '+'} ${show(Math.abs(c))} = 0`
    const s = solveQuadratic(a, b, c)
    if (s.kind === 'all') return { results: [{ label: equation, value: 'Every x is a solution', primary: true }], note: 'With a = b = c = 0 the equation is 0 = 0.' }
    if (s.kind === 'none') return { results: [{ label: equation, value: 'No solution', primary: true }], note: `With a = b = 0 the equation says ${show(c)} = 0, which is false.` }
    if (s.kind === 'linear') {
      return { results: [{ label: equation, value: `x = ${show(s.roots[0])}`, primary: true }], note: 'a is 0, so this is a linear equation with one solution: x = −c ÷ b.' }
    }
    const results = []
    if (s.kind === 'real') results.push({ label: 'Roots', value: `x₁ = ${show(s.roots[0])}, x₂ = ${show(s.roots[1])}`, primary: true })
    if (s.kind === 'double') results.push({ label: 'Root', value: `x = ${show(s.roots[0])}`, primary: true, hint: 'One repeated (double) root' })
    if (s.kind === 'complex') results.push({ label: 'Roots (complex)', value: `x = ${show(s.re)} ± ${show(s.im)}i`, primary: true })
    const exact = exactRoots(a, b, c)
    if (exact) results.push({ label: 'Exact form', value: exact })
    const nature = s.kind === 'real' ? 'positive: two real roots' : s.kind === 'double' ? 'zero: one double root' : 'negative: two complex roots'
    const h = -b / (2 * a)
    results.push(
      { label: 'Discriminant (b² − 4ac)', value: `${show(s.D)} (${nature})` },
      { label: 'Vertex', value: `(${show(h)}, ${show(c - (b * b) / (4 * a))})` },
      { label: 'Axis of symmetry', value: `x = ${show(h)}` },
      { label: 'y-intercept', value: `(0, ${show(c)})` },
      { label: 'Sum of roots (−b/a)', value: show(-b / a) },
      { label: 'Product of roots (c/a)', value: show(c / a) },
      { label: 'Parabola opens', value: a > 0 ? 'Upwards (minimum at the vertex)' : 'Downwards (maximum at the vertex)' },
    )
    return { results }
  },
  notes: 'x = (−b ± √(b² − 4ac)) ÷ 2a, computed in a form that keeps small roots accurate. Exact forms are shown for whole-number coefficients.',
}
