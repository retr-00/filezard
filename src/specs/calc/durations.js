// Reads and adds durations written the way people type them:
// "2h 45m + 1:30:15 - 20m", "45m * 4", "(1:30 + 50m) / 2", "1 day 2 hours".
// Used by the time calculator and the running pace calculator.
import { formatSig } from './format.js'

export class TimeError extends Error {}

const MAX_LENGTH = 1000

const UNIT_SECONDS = new Map([
  ['w', 604800], ['wk', 604800], ['wks', 604800], ['week', 604800], ['weeks', 604800],
  ['d', 86400], ['day', 86400], ['days', 86400],
  ['h', 3600], ['hr', 3600], ['hrs', 3600], ['hour', 3600], ['hours', 3600],
  ['m', 60], ['min', 60], ['mins', 60], ['minute', 60], ['minutes', 60],
  ['s', 1], ['sec', 1], ['secs', 1], ['second', 1], ['seconds', 1],
  ['ms', 0.001], ['millisecond', 0.001], ['milliseconds', 0.001],
])

function tokenizeTimes(source, twoPart) {
  const text = String(source).replace(/[−–]/g, '-').replace(/×/g, '*').replace(/÷/g, '/')
  const tokens = []
  let i = 0
  while (i < text.length) {
    const rest = text.slice(i)
    const space = /^\s+/.exec(rest)
    if (space) { i += space[0].length; continue }
    const clockMatch = /^(\d+)(?::(\d+))(?::(\d+))?(\.\d+)?/.exec(rest)
    if (clockMatch) {
      const [all, a, b, c, fraction = ''] = clockMatch
      const numbers = [a, b, c].filter(x => x !== undefined).map(Number)
      for (let k = 1; k < numbers.length; k++) {
        if (numbers[k] >= 60) throw new TimeError(`In ${all}, minutes and seconds must be below 60.`)
      }
      let seconds
      if (numbers.length === 3) seconds = numbers[0] * 3600 + numbers[1] * 60 + numbers[2]
      else seconds = twoPart === 'ms' ? numbers[0] * 60 + numbers[1] : numbers[0] * 3600 + numbers[1] * 60
      seconds += fraction ? Number(fraction) : 0
      tokens.push({ type: 'duration', seconds, text: all })
      i += all.length
      continue
    }
    const number = /^(\d+(?:\.\d*)?|\.\d+)/.exec(rest)
    if (number) {
      tokens.push({ type: 'number', value: Number(number[0]), text: number[0] })
      i += number[0].length
      continue
    }
    const word = /^[a-z]+/i.exec(rest)
    if (word) {
      const seconds = UNIT_SECONDS.get(word[0].toLowerCase())
      if (seconds === undefined) throw new TimeError(`"${word[0]}" is not a time unit. Use d, h, m or s (or days, hours, minutes, seconds).`)
      tokens.push({ type: 'unit', seconds, text: word[0] })
      i += word[0].length
      continue
    }
    if ('+-*/()'.includes(text[i])) {
      tokens.push({ type: 'op', value: text[i], text: text[i] })
      i++
      continue
    }
    throw new TimeError(`The character "${text[i]}" is not understood.`)
  }
  return tokens
}

/**
 * Evaluates durations joined with + and −, multiplied or divided by plain numbers.
 * h:mm and h:mm:ss are clock-style durations; twoPart: 'ms' reads a:b as minutes:seconds
 * (race times and paces). Returns { seconds } or { ratio } (a time divided by a time).
 * Throws TimeError with a plain-language message.
 */
export function evaluateTimes(source, { twoPart = 'hm' } = {}) {
  if (String(source).length > MAX_LENGTH) throw new TimeError(`Keep it under ${MAX_LENGTH} characters.`)
  const tokens = tokenizeTimes(source, twoPart)
  if (!tokens.length) throw new TimeError('Enter some times, for example 1h 30m + 45m.')
  let pos = 0
  const peek = () => tokens[pos]
  const isOp = value => peek()?.type === 'op' && peek().value === value

  function quantity() {
    const token = tokens[pos++]
    if (!token) throw new TimeError('The calculation ends too early.')
    if (token.type === 'duration') return { kind: 'time', value: token.seconds }
    if (token.type === 'number') {
      if (peek()?.type !== 'unit') {
        if (peek()?.type === 'number') throw new TimeError(`Add a unit to ${token.text}, for example ${token.text}m.`)
        return { kind: 'number', value: token.value }
      }
      let seconds = 0
      let current = token
      for (;;) {
        const unit = tokens[pos++]
        seconds += current.value * unit.seconds
        if (peek()?.type === 'number' && tokens[pos + 1]?.type === 'unit') { current = tokens[pos++]; continue }
        if (peek()?.type === 'number') throw new TimeError(`Add a unit to ${peek().text}.`)
        return { kind: 'time', value: seconds }
      }
    }
    if (token.type === 'unit') throw new TimeError(`Put a number before "${token.text}".`)
    if (token.value === '(') {
      const inner = expression()
      if (!isOp(')')) throw new TimeError('A closing bracket ")" is missing.')
      pos++
      return inner
    }
    if (token.value === '-') { const inner = quantity(); return { ...inner, value: -inner.value } }
    if (token.value === '+') return quantity()
    throw new TimeError(`Unexpected "${token.text}".`)
  }

  function term() {
    let left = quantity()
    while (isOp('*') || isOp('/')) {
      const op = tokens[pos++].value
      const right = quantity()
      if (op === '*') {
        if (left.kind === 'time' && right.kind === 'time') throw new TimeError('Two times cannot be multiplied; multiply a time by a plain number.')
        left = { kind: left.kind === 'time' || right.kind === 'time' ? 'time' : 'number', value: left.value * right.value }
      } else {
        if (right.value === 0) throw new TimeError('Cannot divide by zero.')
        if (left.kind === 'number' && right.kind === 'time') throw new TimeError('A number cannot be divided by a time.')
        left = { kind: left.kind === 'time' && right.kind === 'number' ? 'time' : 'number', value: left.value / right.value, ratio: left.kind === 'time' && right.kind === 'time' }
      }
    }
    return left
  }

  function expression() {
    let left = term()
    while (isOp('+') || isOp('-')) {
      const op = tokens[pos++].value
      const right = term()
      if (left.kind !== right.kind) {
        const plain = left.kind === 'number' ? left : right
        throw new TimeError(`Add a unit to ${formatSig(Math.abs(plain.value), 10)}, for example ${formatSig(Math.abs(plain.value), 10)}m.`)
      }
      left = { kind: left.kind, value: op === '+' ? left.value + right.value : left.value - right.value, ratio: left.ratio && right.ratio }
    }
    return left
  }

  const result = expression()
  if (pos < tokens.length) throw new TimeError(peek().value === ')' ? 'There is a ")" without a matching "(".' : `Unexpected "${peek().text}".`)
  if (result.kind === 'time') return { seconds: result.value }
  if (result.ratio) return { ratio: result.value }
  throw new TimeError('Add units to the numbers, for example 90m or 1:30.')
}

/** Reads one duration (race time or pace); returns seconds or { error }. */
export function readDuration(text, { twoPart = 'hm', label = 'time' } = {}) {
  try {
    const out = evaluateTimes(text, { twoPart })
    if (out.seconds === undefined) return { error: `Enter the ${label} as a time, for example ${twoPart === 'ms' ? '25:30' : '1:30'}.` }
    return { seconds: out.seconds }
  } catch (e) {
    if (e instanceof TimeError) return { error: e.message }
    throw e
  }
}
