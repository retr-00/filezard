// A small reader for PDF content streams (the drawing instructions of a page).
// It yields each operator with its operands, skipping strings, comments and the
// binary data of inline images, so callers can see which fonts, images and
// colours a page really uses. DOM-free.
//
// Operand values: numbers, names as { n: 'Name' }, strings as Uint8Array,
// arrays as JS arrays, dictionaries as plain objects keyed by name (without "/"),
// true, false and null.

const WS = new Uint8Array(256)
for (const c of [0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20]) WS[c] = 1
const DELIM = new Uint8Array(256)
for (const c of '()<>[]{}/%') DELIM[c.charCodeAt(0)] = 1

const isRegular = c => !WS[c] && !DELIM[c]
const HEX = c => (c >= 0x30 && c <= 0x39 ? c - 0x30 : c >= 0x41 && c <= 0x46 ? c - 0x37 : c >= 0x61 && c <= 0x66 ? c - 0x57 : -1)

/** A name operand. */
export const nameOf = value => (value && typeof value === 'object' && typeof value.n === 'string' ? value.n : null)

/** Reads malformed numbers the way viewers do: "--5" is -5, "1.2.3" is 1.2, "." is 0. */
function lenientNumber(word) {
  const negative = word.startsWith('-')
  const digits = word.replace(/^[+-]+/, '')
  const [whole, fraction = ''] = digits.split('.')
  const value = Number(`${whole || '0'}.${fraction || '0'}`)
  return Number.isFinite(value) ? (negative ? -value : value) : 0
}

class Reader {
  constructor(bytes) {
    this.b = bytes
    this.i = 0
  }

  skipSpace() {
    const b = this.b
    while (this.i < b.length) {
      const c = b[this.i]
      if (WS[c]) this.i++
      else if (c === 0x25) { // % comment to end of line
        while (this.i < b.length && b[this.i] !== 0x0a && b[this.i] !== 0x0d) this.i++
      } else break
    }
  }

  /** The next token as { kind, value }, or null at the end. */
  next() {
    const b = this.b
    // Stray delimiters are skipped in a loop (not by calling next() again), so a long run of
    // them in a damaged stream cannot overflow the call stack.
    this.skipSpace()
    while (this.i < b.length && (b[this.i] === 0x7b || b[this.i] === 0x7d || b[this.i] === 0x29)) {
      this.i++
      this.skipSpace()
    }
    if (this.i >= b.length) return null
    const c = b[this.i]
    if (c === 0x2f) return { kind: 'value', value: { n: this.readName() } }
    if (c === 0x28) return { kind: 'value', value: this.readLiteral() }
    if (c === 0x3c) {
      if (b[this.i + 1] === 0x3c) { this.i += 2; return { kind: 'dict-start' } }
      return { kind: 'value', value: this.readHex() }
    }
    if (c === 0x3e) {
      this.i += b[this.i + 1] === 0x3e ? 2 : 1
      return { kind: 'dict-end' }
    }
    if (c === 0x5b) { this.i++; return { kind: 'array-start' } }
    if (c === 0x5d) { this.i++; return { kind: 'array-end' } }
    const start = this.i
    while (this.i < b.length && isRegular(b[this.i])) this.i++
    const word = String.fromCharCode(...b.subarray(start, Math.min(this.i, start + 64)))
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(word)) return { kind: 'value', value: Number(word) }
    if (/^[+-]*[\d.]+$/.test(word)) return { kind: 'value', value: lenientNumber(word) }
    if (word === 'true') return { kind: 'value', value: true }
    if (word === 'false') return { kind: 'value', value: false }
    if (word === 'null') return { kind: 'value', value: null }
    return { kind: 'op', value: word }
  }

  readName() {
    const b = this.b
    this.i++ // "/"
    let out = ''
    while (this.i < b.length && isRegular(b[this.i])) {
      const c = b[this.i]
      if (c === 0x23 && HEX(b[this.i + 1]) >= 0 && HEX(b[this.i + 2]) >= 0) {
        out += String.fromCharCode(HEX(b[this.i + 1]) * 16 + HEX(b[this.i + 2]))
        this.i += 3
      } else {
        out += String.fromCharCode(c)
        this.i++
      }
    }
    return out
  }

  readLiteral() {
    const b = this.b
    this.i++ // "("
    const out = []
    let depth = 1
    while (this.i < b.length) {
      let c = b[this.i++]
      if (c === 0x5c) { // backslash
        if (this.i >= b.length) break
        c = b[this.i++]
        const simple = { 0x6e: 0x0a, 0x72: 0x0d, 0x74: 0x09, 0x62: 0x08, 0x66: 0x0c, 0x28: 0x28, 0x29: 0x29, 0x5c: 0x5c }[c]
        if (simple !== undefined) out.push(simple)
        else if (c >= 0x30 && c <= 0x37) {
          let v = c - 0x30
          for (let k = 0; k < 2 && b[this.i] >= 0x30 && b[this.i] <= 0x37; k++) v = v * 8 + (b[this.i++] - 0x30)
          out.push(v & 0xff)
        } else if (c === 0x0d) { if (b[this.i] === 0x0a) this.i++ } // line continuation
        else if (c !== 0x0a) out.push(c)
        continue
      }
      if (c === 0x28) depth++
      else if (c === 0x29 && --depth === 0) break
      out.push(c)
    }
    return Uint8Array.from(out)
  }

  readHex() {
    const b = this.b
    this.i++ // "<"
    const out = []
    let high = -1
    while (this.i < b.length && b[this.i] !== 0x3e) {
      const v = HEX(b[this.i++])
      if (v < 0) continue
      if (high < 0) high = v
      else { out.push(high * 16 + v); high = -1 }
    }
    if (high >= 0) out.push(high * 16)
    this.i++ // ">"
    return Uint8Array.from(out)
  }

  /** Reads a value that starts with `token` (arrays and dictionaries nest). */
  value(token, depth = 0) {
    if (!token) return undefined
    if (token.kind === 'value') return token.value
    if (depth > 64) return null
    if (token.kind === 'array-start') {
      const list = []
      for (let t = this.next(); t && t.kind !== 'array-end'; t = this.next()) {
        if (t.kind === 'dict-end') continue
        if (t.kind === 'op') { list.push({ op: t.value }); continue }
        list.push(this.value(t, depth + 1))
        if (list.length > 100000) break
      }
      return list
    }
    if (token.kind === 'dict-start') {
      const dict = {}
      let key = null
      for (let t = this.next(); t && t.kind !== 'dict-end'; t = this.next()) {
        if (t.kind === 'array-end') continue
        if (key === null) {
          const k = t.kind === 'value' ? nameOf(t.value) : null
          if (k !== null) key = k
          else if (t.kind !== 'op') this.value(t, depth + 1)
          continue
        }
        dict[key] = t.kind === 'op' ? { op: t.value } : this.value(t, depth + 1)
        key = null
      }
      return dict
    }
    return null
  }

  /** Skips the binary data of an inline image (after "ID"); returns false if no "EI" was found. */
  skipInlineData(length) {
    const b = this.b
    // One whitespace character follows ID.
    if (WS[b[this.i]]) this.i++
    if (Number.isInteger(length) && length >= 0 && length <= b.length - this.i) {
      const end = this.i + length
      this.i = end
      this.skipSpace()
      if (b[this.i] === 0x45 && b[this.i + 1] === 0x49) { this.i += 2; return true }
      this.i = end - length // fall back to searching
    }
    for (let k = this.i; k < b.length - 1; k++) {
      if (b[k] === 0x45 && b[k + 1] === 0x49 && (k === 0 || WS[b[k - 1]]) && (k + 2 >= b.length || WS[b[k + 2]] || DELIM[b[k + 2]])) {
        this.i = k + 2
        return true
      }
    }
    this.i = b.length
    return false
  }
}

/**
 * Calls visit(op, operands) for every operator in a content stream.
 * Inline images arrive as op 'BI' with their dictionary as the only operand
 * (their image data is skipped). Stops early when visit returns false or after
 * `maxOperators`; returns { operators, complete }.
 * @param {Uint8Array} bytes  decoded content
 */
export function scanContent(bytes, visit, { maxOperators = 5_000_000 } = {}) {
  const r = new Reader(bytes)
  let operands = []
  let operators = 0
  for (let t = r.next(); t; t = r.next()) {
    if (t.kind === 'op') {
      const op = t.value
      operators++
      if (op === 'BI') {
        const dict = {}
        let key = null
        for (let u = r.next(); u; u = r.next()) {
          if (u.kind === 'op' && u.value === 'ID') break
          if (u.kind === 'op') continue
          const v = r.value(u)
          if (key === null) { key = nameOf(v); continue }
          dict[key] = v
          key = null
        }
        const length = typeof dict.L === 'number' ? dict.L : typeof dict.Length === 'number' ? dict.Length : undefined
        r.skipInlineData(length)
        if (visit('BI', [dict]) === false) return { operators, complete: false }
      } else if (visit(op, operands) === false) return { operators, complete: false }
      operands = []
      if (operators >= maxOperators) return { operators, complete: false }
      continue
    }
    if (t.kind === 'array-end' || t.kind === 'dict-end') continue
    operands.push(r.value(t))
    if (operands.length > 10000) operands = [] // not a real content stream
  }
  return { operators, complete: true }
}

/** Abbreviations allowed in inline image dictionaries and their full names. */
export const INLINE_COLOR_SPACES = { G: 'DeviceGray', RGB: 'DeviceRGB', CMYK: 'DeviceCMYK', I: 'Indexed' }

/**
 * Resource names a content stream uses, by resource category:
 * { Font, XObject, ExtGState, ColorSpace, Pattern, Shading, Properties } as Sets.
 * Device colour spaces and inline abbreviations are not resource names and are left out.
 */
export function usedResourceNames(bytes) {
  const used = { Font: new Set(), XObject: new Set(), ExtGState: new Set(), ColorSpace: new Set(), Pattern: new Set(), Shading: new Set(), Properties: new Set() }
  const device = new Set(['DeviceGray', 'DeviceRGB', 'DeviceCMYK', 'Pattern'])
  const result = scanContent(bytes, (op, args) => {
    const last = args.length ? nameOf(args[args.length - 1]) : null
    const first = args.length ? nameOf(args[0]) : null
    switch (op) {
      case 'Tf': if (first) used.Font.add(first); break
      case 'Do': if (first) used.XObject.add(first); break
      case 'gs': if (first) used.ExtGState.add(first); break
      case 'sh': if (first) used.Shading.add(first); break
      case 'cs': case 'CS': if (first && !device.has(first)) used.ColorSpace.add(first); break
      case 'scn': case 'SCN': if (last) used.Pattern.add(last); break
      case 'BDC': case 'DP': {
        const props = args.length > 1 ? nameOf(args[1]) : null
        if (props) used.Properties.add(props)
        break
      }
      case 'BI': {
        const cs = args[0]?.ColorSpace ?? args[0]?.CS
        const csName = nameOf(cs)
        if (csName && !INLINE_COLOR_SPACES[csName] && !device.has(csName)) used.ColorSpace.add(csName)
        // An indexed inline image names its base space inside an array.
        if (Array.isArray(cs)) for (const part of cs) { const n = nameOf(part); if (n && !INLINE_COLOR_SPACES[n] && !device.has(n) && n !== 'Indexed') used.ColorSpace.add(n) }
        break
      }
      default:
    }
    return true
  })
  return { used, complete: result.complete }
}
