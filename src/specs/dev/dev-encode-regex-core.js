// Regular-expression work for the regex tools: compiling with plain-words
// errors, matching, replacing, splitting and extracting. Pure functions with no
// imports, so the Web Worker (dev-encode-regex.worker.js) can load this file on
// its own. The tools call it through dev-encode-regex-run.js, which stops a
// pattern that runs too long.

export const FLAGS = 'dgimsuvy'
export const MATCH_LIMIT = 1000
export const COUNT_LIMIT = 100000

/** "/ab+c/gi" → { source: 'ab+c', flags: 'gi' }; anything else is the source itself. */
export function parsePatternInput(text) {
  const m = /^\/([\s\S]+)\/([dgimsuvy]*)$/.exec(String(text).trim())
  return m ? { source: m[1], flags: m[2], literal: true } : { source: String(text), flags: '', literal: false }
}

/** Flags from the tools' toggles plus any flags typed in a /…/flags literal, deduplicated in a fixed order. */
export function combineFlags(...lists) {
  const set = new Set(lists.join(''))
  return [...FLAGS].filter(f => set.has(f)).join('')
}

/** Turns an engine's message into one plain sentence. */
export function friendlyError(message) {
  const m = /Invalid regular expression: \/[\s\S]*\/[a-z]*: ([\s\S]*)$/.exec(message)
  let reason = (m ? m[1] : message).replace(/^SyntaxError:\s*/, '').trim()
  reason = reason.charAt(0).toLowerCase() + reason.slice(1)
  return `The pattern is not valid: ${reason}${/[.!?]$/.test(reason) ? '' : '.'}`
}

/** Compiles a pattern. Returns { regex } or { error } in plain words. */
export function compile(source, flags = '') {
  const unknown = [...flags].find(f => !FLAGS.includes(f))
  if (unknown) return { error: `“${unknown}” is not a flag. The flags are d, g, i, m, s, u, v and y.` }
  if (flags.includes('u') && flags.includes('v')) return { error: 'Use the u flag or the v flag, not both.' }
  if (source === '') return { error: 'Type a pattern first.' }
  try {
    return { regex: new RegExp(source, combineFlags(flags)) }
  } catch (e) {
    return { error: friendlyError(e?.message || String(e)) }
  }
}

/** Position after an empty match: one code point on in u/v mode, else one code unit. */
function advance(text, index, unicode) {
  if (!unicode || index >= text.length) return index + 1
  const code = text.charCodeAt(index)
  return code >= 0xd800 && code <= 0xdbff && index + 1 < text.length ? index + 2 : index + 1
}

function describe(m, names) {
  const groups = []
  for (let i = 1; i < m.length; i++) {
    const span = m.indices?.[i]
    groups.push({ number: i, name: names[i - 1] || '', text: m[i], start: span ? span[0] : null, end: span ? span[1] : null })
  }
  return { index: m.index, end: m.index + m[0].length, text: m[0], groups }
}

/**
 * Capture group names in order of their opening parenthesis ('' for unnamed groups).
 * The groups are found by reading the source (skipping escapes and character
 * classes) and checked against the engine's own count; if they disagree, the
 * groups are returned unnamed.
 */
export function groupNames(regex) {
  let count = 0
  try {
    // "(?:pattern)|" can match the empty string, so every group shows up in the result.
    count = new RegExp(`(?:${regex.source})|`, regex.flags.replace(/[gyd]/g, '')).exec('').length - 1
  } catch {
    return []
  }
  const source = regex.source
  const nested = regex.flags.includes('v')
  const names = []
  let depth = 0
  for (let i = 0; i < source.length; i++) {
    const ch = source[i]
    if (ch === '\\') { i++; continue }
    if (depth > 0) {
      if (ch === ']') depth--
      else if (ch === '[' && nested) depth++
      continue
    }
    if (ch === '[') { depth = 1; continue }
    if (ch !== '(') continue
    if (source[i + 1] !== '?') { names.push(''); continue }
    const named = /^\(\?<(?![=!])([^>]+)>/.exec(source.slice(i))
    if (named) names.push(named[1])
  }
  return names.length === count ? names : new Array(count).fill('')
}

/**
 * Matches a pattern. Without g (or y) only the first match is found.
 * Returns { matches (details for the first `limit`), total, capped, names } or { error }.
 */
export function findMatches(source, flags, text, { limit = MATCH_LIMIT, countLimit = COUNT_LIMIT } = {}) {
  const compiled = compile(source, combineFlags(flags, 'd'))
  if (compiled.error) return { error: compiled.error }
  const regex = compiled.regex
  const names = groupNames(regex)
  const matches = []
  let total = 0
  if (!regex.global) {
    const m = regex.exec(text)
    if (m) { matches.push(describe(m, names)); total = 1 }
    return { matches, total, capped: false, names }
  }
  const unicode = regex.unicode || regex.unicodeSets
  regex.lastIndex = 0
  for (;;) {
    const m = regex.exec(text)
    if (!m) break
    total++
    if (matches.length < limit) matches.push(describe(m, names))
    if (m[0] === '') regex.lastIndex = advance(text, regex.lastIndex, unicode)
    if (total >= countLimit) return { matches, total, capped: true, names }
  }
  return { matches, total, capped: false, names }
}

/** Replaces matches (all of them with g). Returns { output, count } or { error }. */
export function replaceMatches(source, flags, text, replacement) {
  const compiled = compile(source, flags)
  if (compiled.error) return { error: compiled.error }
  let count = 0
  // A function replacement does not expand $1, so expand it the standard way per match.
  const output = text.replace(compiled.regex, (...args) => {
    count++
    const hasGroups = typeof args[args.length - 1] === 'object'
    const groups = hasGroups ? args[args.length - 1] : undefined
    const offset = args[args.length - (hasGroups ? 3 : 2)]
    const captures = args.slice(1, args.length - (hasGroups ? 3 : 2))
    return expandReplacement(replacement, args[0], captures, offset, text, groups)
  })
  return { output, count }
}

/** The standard $-substitutions: $$ $& $` $' $1–$99 and $<name>. */
export function expandReplacement(template, match, captures, offset, text, groups) {
  return template.replace(/\$(\$|&|`|'|\d{1,2}|<([^>]*)>)/g, (token, what, name) => {
    if (what === '$') return '$'
    if (what === '&') return match
    if (what === '`') return text.slice(0, offset)
    if (what === "'") return text.slice(offset + match.length)
    if (name !== undefined) return groups ? (groups[name] ?? '') : token
    let n = Number(what)
    if (what.length === 2 && n > captures.length) {
      n = Number(what[0])
      if (n >= 1 && n <= captures.length) return (captures[n - 1] ?? '') + what[1]
      return token
    }
    return n >= 1 && n <= captures.length ? (captures[n - 1] ?? '') : token
  })
}

/**
 * Splits text where the pattern matches, the way String#split does (empty matches
 * at the start, at the end and right after another match do not split), but without
 * inserting capture groups. Returns { pieces, capped } or { error }.
 */
export function splitText(source, flags, text, { keepSeparators = false, trim = false, removeEmpty = false, limit = COUNT_LIMIT } = {}) {
  const compiled = compile(source, combineFlags(flags, 'g'))
  if (compiled.error) return { error: compiled.error }
  const regex = compiled.regex
  const unicode = regex.unicode || regex.unicodeSets
  if (text === '') {
    // As String#split: no pieces when the pattern matches the empty text, else one empty piece.
    regex.lastIndex = 0
    const whole = regex.test('') ? [] : ['']
    return { pieces: removeEmpty ? [] : whole, capped: false }
  }
  let pieces = []
  let last = 0
  let capped = false
  regex.lastIndex = 0
  for (;;) {
    const m = regex.exec(text)
    if (!m) break
    const end = m.index + m[0].length
    if (m[0] === '') {
      regex.lastIndex = advance(text, regex.lastIndex, unicode)
      if (m.index === 0 || m.index >= text.length || m.index === last) continue
    }
    pieces.push(text.slice(last, m.index))
    if (keepSeparators && m[0] !== '') pieces.push(m[0])
    last = end
    if (pieces.length >= limit) { capped = true; break }
  }
  pieces.push(text.slice(last))
  if (trim) pieces = pieces.map(p => p.trim())
  if (removeEmpty) pieces = pieces.filter(p => p !== '')
  return { pieces, capped }
}

/**
 * Extracts every match, or one capture group (a number such as "1" or a name such
 * as "year"). Returns { values, total, capped, rows, columns } or { error }.
 * rows holds the first `tableLimit` matches with every group, for a table.
 */
export function extractMatches(source, flags, text, { group = '', countLimit = COUNT_LIMIT, tableLimit = 200 } = {}) {
  const result = findMatches(source, combineFlags(flags, 'g'), text, { limit: countLimit, countLimit })
  if (result.error) return result
  const names = result.names
  const wanted = String(group ?? '').trim()
  let pick = m => m.text
  if (wanted) {
    if (/^\d+$/.test(wanted)) {
      const n = Number(wanted)
      if (n > names.length) return { error: `The pattern has ${names.length === 1 ? 'only 1 group' : `${names.length} groups`}, so there is no group ${n}.` }
      pick = n === 0 ? m => m.text : m => m.groups[n - 1].text ?? ''
    } else {
      const n = names.indexOf(wanted)
      if (n < 0) return { error: `The pattern has no group named “${wanted}”.${names.some(Boolean) ? ` Its named groups are: ${names.filter(Boolean).join(', ')}.` : ''}` }
      pick = m => m.groups[n].text ?? ''
    }
  }
  const columns = ['#', 'Position', 'Match', ...names.map((name, i) => name || `Group ${i + 1}`)]
  const rows = result.matches.slice(0, tableLimit).map((m, i) => [String(i + 1), String(m.index), m.text, ...m.groups.map(g => g.text ?? '')])
  return { values: result.matches.map(pick), total: result.total, capped: result.capped, rows, columns, names, matches: result.matches }
}

/**
 * Runs several patterns on one text and counts their matches (for the pattern library).
 * patterns: [{ id, source, flags, lines }]. With lines: true the pattern is tried on each
 * line on its own (for patterns that check a whole value), so a lookahead such as
 * (?=\D*\d) cannot borrow a digit from the next line.
 * Returns { counts: { id: number (-1 on error) }, samples: { id: [first matches] } }.
 */
export function countAll(patterns, text, { countLimit = 10000, samples = 0 } = {}) {
  const counts = {}
  const found = {}
  let lines = null
  for (const p of patterns) {
    if (p.lines) {
      const compiled = compile(p.source, p.flags.replace(/[gmy]/g, ''))
      if (compiled.error) { counts[p.id] = -1; continue }
      lines ||= text.split(/\r\n|\r|\n/)
      let total = 0
      const list = []
      for (const line of lines) {
        const m = compiled.regex.exec(line)
        if (!m) continue
        if (list.length < samples) list.push(m[0])
        if (++total >= countLimit) break
      }
      counts[p.id] = total
      found[p.id] = list
      continue
    }
    const r = findMatches(p.source, combineFlags(p.flags, 'g'), text, { limit: samples, countLimit })
    counts[p.id] = r.error ? -1 : r.total
    if (!r.error) found[p.id] = r.matches.map(m => m.text)
  }
  return { counts, samples: found }
}

/** One message in, one answer out: what the worker (or the inline fallback) runs. */
export function runRegexTask(task) {
  switch (task?.op) {
    case 'match': {
      const found = findMatches(task.source, task.flags, task.text, { limit: task.limit ?? MATCH_LIMIT })
      if (found.error || task.replacement === undefined || task.replacement === null) return found
      const replaced = replaceMatches(task.source, task.flags, task.text, task.replacement)
      return { ...found, replaced: replaced.output, replacedCount: replaced.count }
    }
    case 'split': return splitText(task.source, task.flags, task.text, task.options)
    case 'extract': return extractMatches(task.source, task.flags, task.text, task.options)
    case 'count': return countAll(task.patterns, task.text, task.options)
    default: return { error: 'Unknown regex task.' }
  }
}
