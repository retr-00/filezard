// Shape inference for JSON samples, shared by the TypeScript and JSON Schema
// generators. A shape records which kinds of value were seen at a position;
// objects keep each key with how many samples had it (to tell required keys
// from optional ones), and list items are merged into one item shape.
import { isPlainObject } from './objects.js'

export function emptyShape() {
  return { count: 0, kinds: new Set(), objects: 0, props: null, arrays: 0, items: null, strings: 0, formats: null }
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/
const FORMATS = [
  ['date-time', s => /^\d{4}-\d{2}-\d{2}[Tt]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[Zz]|[+-]\d{2}:\d{2})$/.test(s)],
  ['date', s => {
    const m = DATE.exec(s)
    if (!m) return false
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
    return d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3])
  }],
  ['email', s => s.length <= 254 && /^[^\s@"]+@[^\s@]+\.[^\s@.]{2,}$/.test(s)],
  ['uuid', s => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)],
  ['uri', s => /^[a-z][a-z0-9+.-]*:\/\/[^\s]+$/i.test(s)],
  ['ipv4', s => /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/.test(s)],
]

/** The common format of a string (date-time, date, email, uuid, uri, ipv4) or ''. */
export function stringFormat(text) {
  for (const [name, test] of FORMATS) if (test(text)) return name
  return ''
}

/** Adds one sample value to a shape (iteratively, so deep data cannot overflow the stack). */
export function addSample(shape, value) {
  const stack = [[shape, value]]
  while (stack.length) {
    const [s, v] = stack.pop()
    s.count++
    if (v === null || v === undefined) s.kinds.add('null')
    else if (Array.isArray(v)) {
      s.kinds.add('array')
      s.arrays++
      s.items ||= emptyShape()
      for (let i = v.length - 1; i >= 0; i--) stack.push([s.items, v[i]])
    } else if (isPlainObject(v)) {
      s.kinds.add('object')
      s.objects++
      s.props ||= new Map()
      const keys = Object.keys(v)
      for (const key of keys) {
        let prop = s.props.get(key)
        if (!prop) { prop = { shape: emptyShape(), count: 0 }; s.props.set(key, prop) }
        prop.count++
      }
      for (let i = keys.length - 1; i >= 0; i--) stack.push([s.props.get(keys[i]).shape, v[keys[i]]])
    } else if (typeof v === 'string') {
      s.kinds.add('string')
      s.strings++
      const format = stringFormat(v)
      s.formats ||= new Map()
      s.formats.set(format, (s.formats.get(format) || 0) + 1)
    } else if (typeof v === 'number') s.kinds.add(Number.isInteger(v) ? 'integer' : 'number')
    else if (typeof v === 'boolean') s.kinds.add('boolean')
  }
  return shape
}

export function shapeOf(value) {
  return addSample(emptyShape(), value)
}

/** The one format every string in the shape shares, or ''. */
export function sharedFormat(shape) {
  if (!shape.formats || shape.formats.size !== 1) return ''
  return [...shape.formats.keys()][0]
}

/** "line_items" → "LineItems", "2fa" → "T2fa". */
export function pascalName(text) {
  const words = String(text).replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).filter(Boolean)
  const name = words.map(w => w.charAt(0).toUpperCase() + w.slice(1)).join('')
  if (!name) return ''
  return /^\d/.test(name) ? `T${name}` : name
}

/** A rough singular for list item names: "products" → "Product", "categories" → "Category". */
export function singular(name) {
  if (/ies$/i.test(name) && name.length > 4) return name.replace(/ies$/i, 'y')
  if (/(?:ss|us|is|ch|sh|x)es$/i.test(name)) return name.replace(/es$/i, '')
  if (/[^s]s$/i.test(name) && !/(?:us|is|ss)$/i.test(name)) return name.slice(0, -1)
  return `${name}Item`
}
