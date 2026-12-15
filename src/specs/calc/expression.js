// Expression evaluator for the scientific calculator. No eval or Function: a
// tokenizer and a recursive-descent parser that evaluates while it parses.
//
// Precedence, lowest first:
//   + −                     left to right
//   × ÷ mod, implied ×      left to right (2π, 3(4+5), 2 sin(30) are products; 1/2π = (1/2)·π)
//   unary + −               −2^2 = −4
//   ^                       right to left: 2^3^2 = 2^9; the exponent may carry a sign: 2^−1
//   postfix ! % ² ³         3! = 6, 50% = 0.5
// Functions take brackets: sin(30), log(8, 2), nCr(5, 2). One-argument functions also
// take the value that follows: sin 30, √2, sin −30 (sin 30^2 is sin(900)).
// A missing ")" at the very end is added.
import { formatNumber } from '../util.js'

export class CalcError extends Error {}

const MAX_LENGTH = 1000
const MAX_DEPTH = 64
const FACTORIAL_LIMIT = 170 // 171! is beyond the largest double

const LANCZOS = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
  12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
]

/** Gamma function (Lanczos approximation, about 15 correct digits). */
export function gamma(x) {
  if (x < 0.5) return Math.PI / (Math.sin(Math.PI * x) * gamma(1 - x))
  const z = x - 1
  let a = LANCZOS[0]
  const t = z + 7.5
  for (let i = 1; i < LANCZOS.length; i++) a += LANCZOS[i] / (z + i)
  return Math.sqrt(2 * Math.PI) * Math.pow(t, z + 0.5) * Math.exp(-t) * a
}

/** n! for whole numbers (exact up to 22!, the nearest double after that); Γ(n + 1) otherwise. */
export function factorial(n) {
  if (!Number.isFinite(n)) throw new CalcError('Factorial needs a finite number.')
  if (Number.isInteger(n)) {
    if (n < 0) throw new CalcError('Factorial is not defined for negative whole numbers.')
    if (n > FACTORIAL_LIMIT) throw new CalcError(`${formatNumber(n)}! is too large to show (the limit is 170!).`)
    let result = 1
    for (let i = 2; i <= n; i++) result *= i
    return result
  }
  const value = gamma(n + 1)
  if (!Number.isFinite(value)) throw new CalcError('That factorial is too large to show.')
  return value
}

function wholeArgs(name, ...values) {
  for (const v of values) {
    if (!Number.isInteger(v) || v < 0) throw new CalcError(`${name} needs whole numbers of 0 or more.`)
  }
}

/** Combinations: n choose r. */
export function nCr(n, r) {
  wholeArgs('nCr', n, r)
  if (r > n) return 0
  const k = Math.min(r, n - r)
  if (k > 100000) throw new CalcError('nCr is too large to work out here.')
  // Each step is C(n − k + i, i), a whole number, so this stays exact below 2^53.
  let result = 1
  for (let i = 1; i <= k; i++) result = (result * (n - k + i)) / i
  return result <= 2 ** 53 ? Math.round(result) : result
}

/** Permutations: n!/(n − r)!. */
export function nPr(n, r) {
  wholeArgs('nPr', n, r)
  if (r > n) return 0
  if (r > 100000) throw new CalcError('nPr is too large to work out here.')
  let result = 1
  for (let i = 0; i < r; i++) result *= n - i
  return result
}

const DEG = Math.PI / 180

// Exact values at multiples of a right angle, so sin(180°) is 0 and tan(90°) is an error.
function quarterTurns(x, angle) {
  const k = angle === 'deg' ? x / 90 : x / (Math.PI / 2)
  const r = Math.round(k)
  if (Math.abs(k - r) < 1e-12 * Math.max(1, Math.abs(k))) return ((r % 4) + 4) % 4
  return null
}

function trig(name, angle) {
  return x => {
    const q = quarterTurns(x, angle)
    if (q !== null) {
      if (name === 'sin') return [0, 1, 0, -1][q]
      if (name === 'cos') return [1, 0, -1, 0][q]
      if (q % 2 === 1) throw new CalcError(`tan is undefined at ${angle === 'deg' ? '90° plus any multiple of 180°' : 'π/2 plus any multiple of π'}.`)
      return 0
    }
    const rad = angle === 'deg' ? x * DEG : x
    return Math[name](rad)
  }
}

function inverseTrig(name, angle) {
  return x => {
    if ((name === 'asin' || name === 'acos') && (x < -1 || x > 1)) throw new CalcError(`${name} needs a value from −1 to 1.`)
    const rad = Math[name](x)
    return angle === 'deg' ? rad / DEG : rad
  }
}

function positive(name, fn, { allowZero = false } = {}) {
  return x => {
    if (x < 0 || (!allowZero && x === 0)) throw new CalcError(`${name} needs a number greater than 0.`)
    return fn(x)
  }
}

function functionsFor(angle) {
  const fns = new Map()
  const add = (names, arity, fn) => { for (const name of names) fns.set(name, { arity, fn, name: names[0] }) }
  add(['sin'], 1, trig('sin', angle))
  add(['cos'], 1, trig('cos', angle))
  add(['tan'], 1, trig('tan', angle))
  add(['asin', 'arcsin'], 1, inverseTrig('asin', angle))
  add(['acos', 'arccos'], 1, inverseTrig('acos', angle))
  add(['atan', 'arctan'], 1, inverseTrig('atan', angle))
  add(['sinh'], 1, Math.sinh)
  add(['cosh'], 1, Math.cosh)
  add(['tanh'], 1, Math.tanh)
  add(['asinh', 'arsinh'], 1, Math.asinh)
  add(['acosh', 'arcosh'], 1, x => { if (x < 1) throw new CalcError('acosh needs a value of 1 or more.'); return Math.acosh(x) })
  add(['atanh', 'artanh'], 1, x => { if (x <= -1 || x >= 1) throw new CalcError('atanh needs a value between −1 and 1.'); return Math.atanh(x) })
  add(['sqrt', '√'], 1, x => { if (x < 0) throw new CalcError('The square root of a negative number is not a real number.'); return Math.sqrt(x) })
  add(['cbrt', '∛'], 1, Math.cbrt)
  add(['ln'], 1, positive('ln', Math.log))
  add(['log2'], 1, positive('log2', Math.log2))
  add(['log10'], 1, positive('log10', Math.log10))
  add(['log'], [1, 2], (x, base) => {
    if (base === undefined) return positive('log', Math.log10)(x)
    if (base <= 0 || base === 1) throw new CalcError('The base of a logarithm must be greater than 0 and not 1.')
    return positive('log', v => Math.log(v) / Math.log(base))(x)
  })
  add(['exp'], 1, Math.exp)
  add(['abs'], 1, Math.abs)
  add(['floor'], 1, Math.floor)
  add(['ceil'], 1, Math.ceil)
  add(['round'], 1, x => Math.sign(x) * Math.round(Math.abs(x)))
  add(['root'], 2, (x, n) => nthRoot(x, n))
  add(['ncr'], 2, nCr)
  add(['npr'], 2, nPr)
  add(['min'], 'many', (...xs) => Math.min(...xs))
  add(['max'], 'many', (...xs) => Math.max(...xs))
  return fns
}

const FUNCTIONS = { deg: functionsFor('deg'), rad: functionsFor('rad') }

const CONSTANTS = new Map([
  ['pi', Math.PI],
  ['π', Math.PI],
  ['e', Math.E],
  ['tau', 2 * Math.PI],
  ['τ', 2 * Math.PI],
])

/** The real n-th root (odd roots of negative numbers are negative). */
export function nthRoot(x, n) {
  if (n === 0) throw new CalcError('A 0th root is not defined.')
  if (x < 0) {
    if (Number.isInteger(n) && Math.abs(n) % 2 === 1) return -Math.pow(-x, 1 / n)
    throw new CalcError('An even root of a negative number is not a real number.')
  }
  const root = Math.pow(x, 1 / n)
  // Snap to a whole number when it is exact (27^(1/3) gives 3.0000000000000004).
  const whole = Math.round(root)
  if (whole !== 0 && Math.abs(root - whole) < 1e-9 * Math.abs(whole) && Math.pow(whole, n) === x) return whole
  return root
}

/** x^y with real results: negative bases only with whole exponents or roots like 1/3. */
export function power(x, y) {
  if (x === 0 && y < 0) throw new CalcError('Cannot divide by zero (0 to a negative power).')
  if (x < 0 && !Number.isInteger(y)) {
    const inverse = 1 / y
    const odd = Math.round(inverse)
    if (Math.abs(inverse - odd) < 1e-9 && Math.abs(odd) % 2 === 1) return nthRoot(x, odd)
    throw new CalcError('A negative number to a fractional power is not a real number.')
  }
  return Math.pow(x, y)
}

// ── Tokenizer ────────────────────────────────────────────────────────────────

const NUMBER = /^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i
const NAME = /^(?:[a-z][a-z0-9]*|π|τ)/i

export function tokenize(source) {
  const text = String(source)
    .replace(/[×·∙]/g, '*')
    .replace(/÷/g, '/')
    .replace(/[−–]/g, '-')
    .replace(/\*\*/g, '^')
  const tokens = []
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    if (/\s/.test(ch)) { i++; continue }
    const rest = text.slice(i)
    const number = NUMBER.exec(rest)
    if (number) {
      const value = Number(number[0])
      tokens.push({ type: 'num', value, text: number[0], at: i })
      i += number[0].length
      continue
    }
    const name = NAME.exec(rest)
    if (name) {
      tokens.push({ type: 'name', value: name[0].toLowerCase(), text: name[0], at: i })
      i += name[0].length
      continue
    }
    if ('+-*/^!%(),|√∛²³'.includes(ch)) {
      tokens.push({ type: 'op', value: ch, text: ch, at: i })
      i++
      continue
    }
    throw new CalcError(`The character "${ch}" is not understood.`)
  }
  return tokens
}

// ── Parser ───────────────────────────────────────────────────────────────────

class Parser {
  constructor(tokens, { angle, ans }) {
    this.tokens = tokens
    this.pos = 0
    this.depth = 0
    this.fns = FUNCTIONS[angle === 'rad' ? 'rad' : 'deg']
    this.ans = ans
  }

  peek() { return this.tokens[this.pos] }
  next() { return this.tokens[this.pos++] }
  isOp(value, token = this.peek()) { return token?.type === 'op' && token.value === value }

  enter() {
    if (++this.depth > MAX_DEPTH) throw new CalcError('Too many nested brackets.')
  }
  leave() { this.depth-- }

  expect(value) {
    if (this.isOp(value)) { this.pos++; return }
    if (value === ')' && !this.peek()) return // a missing ")" at the end is added
    const token = this.peek()
    throw new CalcError(token ? `Expected "${value}" before "${token.text}".` : `Missing "${value}".`)
  }

  parse() {
    if (!this.tokens.length) return null
    const value = this.expression()
    const token = this.peek()
    if (token) throw new CalcError(token.value === ')' ? 'There is a ")" without a matching "(".' : `Unexpected "${token.text}".`)
    return value
  }

  expression() {
    this.enter()
    let value = this.term()
    while (this.isOp('+') || this.isOp('-')) {
      const op = this.next().value
      const right = this.term()
      value = op === '+' ? value + right : value - right
    }
    this.leave()
    return value
  }

  // Can the next token start an implied multiplication? Not "|" (it may close |x|),
  // and a bare number only after ")" or a postfix operator: (2)3 is 6, but "2 3" is an error.
  impliedFactor(previous) {
    const token = this.peek()
    if (!token) return false
    if (token.type === 'name') return true
    if (token.type === 'op') return token.value === '(' || token.value === '√' || token.value === '∛'
    if (token.type === 'num') {
      if (previous?.type === 'op' && [')', '!', '%', '²', '³', '|'].includes(previous.value)) return true
      throw new CalcError(`Missing operator before ${token.text}.`)
    }
    return false
  }

  term() {
    let value = this.unary()
    for (;;) {
      const token = this.peek()
      if (this.isOp('*') || this.isOp('/')) {
        this.next()
        const right = this.unary()
        if (token.value === '/' && right === 0) throw new CalcError('Cannot divide by zero.')
        value = token.value === '*' ? value * right : value / right
      } else if (token?.type === 'name' && token.value === 'mod') {
        this.next()
        const right = this.unary()
        if (right === 0) throw new CalcError('Cannot take a number mod 0.')
        value = value - right * Math.floor(value / right)
      } else if (this.impliedFactor(this.tokens[this.pos - 1])) {
        value *= this.unary()
      } else {
        return value
      }
    }
  }

  unary() {
    if (this.isOp('-')) { this.next(); return -this.unary() }
    if (this.isOp('+')) { this.next(); return this.unary() }
    return this.power()
  }

  power() {
    const base = this.postfix()
    if (this.isOp('^')) {
      this.next()
      this.enter()
      const exponent = this.unary()
      this.leave()
      return power(base, exponent)
    }
    return base
  }

  postfix() {
    let value = this.primary()
    for (;;) {
      if (this.isOp('!')) { this.next(); value = factorial(value) } else if (this.isOp('%')) { this.next(); value /= 100 } else if (this.isOp('²')) { this.next(); value = power(value, 2) } else if (this.isOp('³')) { this.next(); value = power(value, 3) } else return value
    }
  }

  primary() {
    const token = this.next()
    if (!token) throw new CalcError('The expression ends too early.')
    if (token.type === 'num') {
      if (!Number.isFinite(token.value)) throw new CalcError(`${token.text} is too large.`)
      return token.value
    }
    if (token.type === 'op') {
      if (token.value === '(') {
        const value = this.expression()
        this.expect(')')
        return value
      }
      if (token.value === '|') {
        const value = this.expression()
        this.expect('|')
        return Math.abs(value)
      }
      if (token.value === '√' || token.value === '∛') return this.callFunction(this.fns.get(token.value), token)
      throw new CalcError(token.value === ')' ? 'There is a ")" without a matching "(".' : `Unexpected "${token.text}".`)
    }
    // A name: Ans, a constant or a function.
    if (token.value === 'ans') return this.ans
    if (CONSTANTS.has(token.value)) return CONSTANTS.get(token.value)
    const fn = this.fns.get(token.value)
    if (!fn) throw new CalcError(`"${token.text}" is not a known function or constant.`)
    return this.callFunction(fn, token)
  }

  callFunction(fn, token) {
    let args
    if (this.isOp('(')) {
      this.next()
      args = []
      if (!this.isOp(')') && this.peek()) {
        args.push(this.expression())
        while (this.isOp(',')) { this.next(); args.push(this.expression()) }
      }
      this.expect(')')
    } else {
      if (fn.arity !== 1 && !(Array.isArray(fn.arity) && fn.arity.includes(1))) throw new CalcError(`Put brackets after ${token.text}, like ${token.text}(…, …).`)
      if (!this.peek()) throw new CalcError(`${token.text} needs a value.`)
      this.enter()
      args = [this.unary()]
      this.leave()
    }
    const counts = fn.arity === 'many' ? null : Array.isArray(fn.arity) ? fn.arity : [fn.arity]
    if (counts && !counts.includes(args.length)) {
      throw new CalcError(`${fn.name} takes ${counts.join(' or ')} value${counts.at(-1) === 1 ? '' : 's'}.`)
    }
    if (!counts && !args.length) throw new CalcError(`${fn.name} needs at least one value.`)
    return fn.fn(...args)
  }
}

/**
 * Evaluates an expression. Returns null for an empty expression; throws CalcError
 * with a plain-language message for anything it cannot work out.
 *   angle: 'deg' | 'rad'   for sin, cos, tan and their inverses
 *   ans:   value of "Ans"
 */
export function evaluate(expression, { angle = 'deg', ans = 0 } = {}) {
  const source = String(expression ?? '')
  if (source.length > MAX_LENGTH) throw new CalcError(`Expressions are limited to ${MAX_LENGTH} characters.`)
  const value = new Parser(tokenize(source), { angle, ans }).parse()
  if (value === null) return null
  if (Number.isNaN(value)) throw new CalcError('The result is not a real number.')
  if (!Number.isFinite(value)) throw new CalcError('The result is too large to show.')
  return Object.is(value, -0) ? 0 : value
}

/** Display form: 12 significant digits with grouping, e-notation outside 1e-9 … 1e15. */
export function formatResult(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
  const rounded = Number(value.toPrecision(12))
  if (rounded === 0) return '0'
  const abs = Math.abs(rounded)
  if (abs >= 1e15 || abs < 1e-9) return rounded.toExponential(11).replace(/\.?0+e/, 'e')
  return formatNumber(rounded, 12)
}

/**
 * The text a keypad key adds after `before` (the expression up to the caret), so keys read as
 * pressed. Euler's e stays apart from a following sign or digit (2, e, + is "2e +", not 2e+…
 * scientific notation); 10ˣ after a number or a name multiplies (5, 10ˣ, 2 is 5 × 10², not 510²);
 * and a name never runs into the next one (e, sin is "e sin(", not the unknown name "esin").
 */
export function keypadText(before, text) {
  if (text === '10^(' && /[\d.a-zπτ]$/i.test(before)) return `×${text}`
  if (/\de$/i.test(before) && /^[+\-−\d]/.test(text)) return ` ${text}`
  if (/[a-z]$/i.test(before) && /^[a-z]/i.test(text)) return ` ${text}`
  return text
}

/** Plain form for copying or reusing in another expression (no grouping commas). */
export function plainResult(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return ''
  const rounded = Number(value.toPrecision(12))
  if (rounded === 0) return '0'
  const abs = Math.abs(rounded)
  if (abs >= 1e15 || abs < 1e-9) return rounded.toExponential(11).replace(/\.?0+e/, 'e')
  return String(rounded)
}
