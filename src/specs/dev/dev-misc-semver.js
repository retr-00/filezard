// Semantic Versioning 2.0.0 (semver.org): parsing with reasons, precedence,
// npm-style ranges (^, ~, x-ranges, hyphen ranges, ||), bumps, comparison and
// sorting. Version numbers are BigInt, so very long numbers still compare correctly.
// One TextTool spec with a mode option; the SemVer Parser page is a preset.
import { preset } from '../util.js'

/** An input problem, with a message that can be shown to the user as is. */
export class SemverError extends Error {}

const NUMERIC = /^(0|[1-9]\d*)$/
const IDENTIFIER = /^[0-9A-Za-z-]+$/

function identifiers(text, what) {
  const parts = text.split('.')
  for (const part of parts) {
    if (part === '') throw new SemverError(`The ${what} "${text}" has an empty part (two dots in a row, or a dot at an end).`)
    if (!IDENTIFIER.test(part)) throw new SemverError(`"${part}" in the ${what} may only use letters A-Z, digits and hyphens.`)
  }
  return parts
}

/**
 * Parses a version: strict SemVer 2.0.0, plus an optional leading "v" or "="
 * and surrounding spaces (npm accepts those). Returns
 * { major, minor, patch, prerelease, build, prefixed } where the numbers and
 * numeric pre-release identifiers are BigInt. Throws SemverError with the reason.
 */
export function parseVersion(input) {
  let s = String(input ?? '').trim()
  if (!s) throw new SemverError('Enter a version such as 1.4.2.')
  const prefix = s.match(/^=?\s*v?/i)[0]
  s = s.slice(prefix.length)
  if (!s) throw new SemverError(`"${input}" has no version numbers.`)

  let build = []
  const plus = s.indexOf('+')
  if (plus !== -1) {
    const text = s.slice(plus + 1)
    if (!text) throw new SemverError('Build metadata after "+" is empty.')
    build = identifiers(text, 'build metadata')
    s = s.slice(0, plus)
  }
  let prerelease = []
  const dash = s.indexOf('-')
  if (dash !== -1) {
    const text = s.slice(dash + 1)
    if (!text) throw new SemverError('The pre-release after "-" is empty.')
    prerelease = identifiers(text, 'pre-release').map(part => {
      if (/^\d+$/.test(part)) {
        if (!NUMERIC.test(part)) throw new SemverError(`The numeric pre-release identifier "${part}" has a leading zero.`)
        return BigInt(part)
      }
      return part
    })
    s = s.slice(0, dash)
  }

  const core = s.split('.')
  if (core.length < 3 || core.some(part => part === '')) {
    if (core.length < 3 && core.every(part => NUMERIC.test(part))) {
      throw new SemverError(`SemVer needs three numbers, MAJOR.MINOR.PATCH: write ${[...core, '0', '0'].slice(0, 3).join('.')}.`)
    }
    if (core.some(part => part === '')) throw new SemverError(`"${String(input).trim()}" has an empty number (two dots in a row, or a dot at an end).`)
  }
  if (core.length > 3) throw new SemverError(`"${String(input).trim()}" has ${core.length} numbers; SemVer has exactly three (MAJOR.MINOR.PATCH).`)
  const names = ['major', 'minor', 'patch']
  const numbers = core.map((part, i) => {
    if (!/^\d+$/.test(part)) throw new SemverError(`The ${names[i]} version "${part}" is not a whole number.`)
    if (!NUMERIC.test(part)) throw new SemverError(`The ${names[i]} version "${part}" has a leading zero.`)
    return BigInt(part)
  })
  if (numbers.length < 3) throw new SemverError('SemVer needs three numbers, MAJOR.MINOR.PATCH.')
  const [major, minor, patch] = numbers
  return { major, minor, patch, prerelease, build, prefixed: prefix.trim() !== '' }
}

/** Version text without any "v" prefix: 1.2.3-beta.1+build.5 */
export function formatVersion(v, { build = true } = {}) {
  let text = `${v.major}.${v.minor}.${v.patch}`
  if (v.prerelease.length) text += `-${v.prerelease.join('.')}`
  if (build && v.build.length) text += `+${v.build.join('.')}`
  return text
}

function compareIdentifiers(a, b) {
  const aNum = typeof a === 'bigint'
  const bNum = typeof b === 'bigint'
  if (aNum && bNum) return a < b ? -1 : a > b ? 1 : 0
  if (aNum) return -1
  if (bNum) return 1
  return a < b ? -1 : a > b ? 1 : 0
}

/** SemVer precedence: -1, 0 or 1. Build metadata is ignored. */
export function compareVersions(a, b) {
  for (const key of ['major', 'minor', 'patch']) {
    if (a[key] !== b[key]) return a[key] < b[key] ? -1 : 1
  }
  if (!a.prerelease.length || !b.prerelease.length) {
    return a.prerelease.length === b.prerelease.length ? 0 : a.prerelease.length ? -1 : 1
  }
  const n = Math.max(a.prerelease.length, b.prerelease.length)
  for (let i = 0; i < n; i++) {
    if (i >= a.prerelease.length) return -1
    if (i >= b.prerelease.length) return 1
    const c = compareIdentifiers(a.prerelease[i], b.prerelease[i])
    if (c) return c
  }
  return 0
}

/** The kind of change from a to b: major, minor, patch, pre-release, build metadata or none. */
export function versionDiff(a, b) {
  if (a.major !== b.major) return 'major'
  if (a.minor !== b.minor) return 'minor'
  if (a.patch !== b.patch) return 'patch'
  if (compareVersions(a, b) !== 0) return 'pre-release'
  return a.build.join('.') !== b.build.join('.') ? 'build metadata' : 'none'
}

/** Finds the first X, X.Y or X.Y.Z in any text: "v1.2" → 1.2.0, "release 3" → 3.0.0. Null if none. */
export function coerceVersion(text) {
  const m = String(text ?? '').match(/(?:^|[^\d])(\d+)(?:\.(\d+))?(?:\.(\d+))?/)
  if (!m) return null
  return `${BigInt(m[1])}.${BigInt(m[2] ?? 0)}.${BigInt(m[3] ?? 0)}`
}

// ── Releases ────────────────────────────────────────────────────────────────

export const RELEASES = [
  { value: 'major', label: 'Major (breaking change)' },
  { value: 'minor', label: 'Minor (new feature)' },
  { value: 'patch', label: 'Patch (bug fix)' },
  { value: 'premajor', label: 'Pre-major (next major, pre-release)' },
  { value: 'preminor', label: 'Pre-minor (next minor, pre-release)' },
  { value: 'prepatch', label: 'Pre-patch (next patch, pre-release)' },
  { value: 'prerelease', label: 'Pre-release (next pre-release number)' },
]

function startPrerelease(preid) {
  return preid ? [preid, 0n] : [0n]
}

/** A pre-release name must itself be valid pre-release text ("beta", "rc", not "01" or "a..b"). */
function checkPreid(id) {
  try {
    parseVersion(`0.0.0-${id}`)
  } catch (e) {
    throw new SemverError(`"${id}" cannot be a pre-release name: ${e.message.charAt(0).toLowerCase()}${e.message.slice(1)}`)
  }
}

/**
 * The next version for a release type, the way npm version does it:
 * a pre-release of 1.3.0 bumps "minor" to 1.3.0; "prerelease" counts up
 * the last number (1.3.0-beta.1 → 1.3.0-beta.2) or starts one.
 */
export function bumpVersion(v, release, preid = '') {
  const id = String(preid ?? '').trim()
  if (id) checkPreid(id)
  const next = { major: v.major, minor: v.minor, patch: v.patch, prerelease: [], build: [] }
  const pre = v.prerelease.length > 0
  switch (release) {
    case 'major':
      if (!(pre && v.minor === 0n && v.patch === 0n)) next.major += 1n
      next.minor = 0n
      next.patch = 0n
      break
    case 'minor':
      if (!(pre && v.patch === 0n)) next.minor += 1n
      next.patch = 0n
      break
    case 'patch':
      if (!pre) next.patch += 1n
      break
    case 'premajor':
      next.major += 1n; next.minor = 0n; next.patch = 0n
      next.prerelease = startPrerelease(id)
      break
    case 'preminor':
      next.minor += 1n; next.patch = 0n
      next.prerelease = startPrerelease(id)
      break
    case 'prepatch':
      next.patch += 1n
      next.prerelease = startPrerelease(id)
      break
    case 'prerelease': {
      if (!pre) {
        next.patch += 1n
        next.prerelease = startPrerelease(id)
        break
      }
      const parts = [...v.prerelease]
      const last = parts.map(p => typeof p === 'bigint').lastIndexOf(true)
      if (last === -1) parts.push(0n)
      else parts[last] += 1n
      // A new name, or an old name without a number, starts again at 0.
      if (id && (parts[0] !== id || typeof parts[1] !== 'bigint')) next.prerelease = [id, 0n]
      else next.prerelease = parts
      break
    }
    default:
      throw new SemverError(`Unknown release type "${release}".`)
  }
  return next
}

// ── Ranges ──────────────────────────────────────────────────────────────────

const ANY = { any: true }
const NONE = { none: true }
const PARTIAL = /^v?(\d+|[xX*])(?:\.(\d+|[xX*])(?:\.(\d+|[xX*])(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?)?)?$/

function partialVersion(text, token) {
  const m = text.match(PARTIAL)
  if (!m) throw new SemverError(`"${token}" is not a valid version or range part.`)
  const num = part => {
    if (part === undefined || /^[xX*]$/.test(part)) return null
    if (!NUMERIC.test(part)) throw new SemverError(`"${part}" in "${token}" has a leading zero.`)
    return BigInt(part)
  }
  let [major, minor, patch] = [num(m[1]), num(m[2]), num(m[3])]
  if (major === null) { minor = null; patch = null }
  if (minor === null) patch = null
  if ((m[4] || m[5]) && patch === null) throw new SemverError(`"${token}" has a pre-release or build part but no full version.`)
  let prerelease = []
  if (m[4]) prerelease = parseVersion(`0.0.0-${m[4]}`).prerelease
  return { major, minor, patch, prerelease }
}

const ver = (major, minor, patch, prerelease = []) => ({ major, minor, patch, prerelease, build: [] })
const ZERO_PRE = [0n] // X.Y.Z-0 is the lowest possible version of X.Y.Z
const cmp = (op, version) => ({ op, version })

/**
 * Turns range parts into comparators. Upper bounds use X.Y.Z-0 so that, for
 * example, ^1.2.3 stops before 2.0.0-beta. With includePrerelease, a lower bound
 * that comes from a partial version (2.x, ~1, >=1.2) also starts at -0, so
 * 2.0.0-beta counts as a 2.x version; a full version (^2.0.0) keeps its exact start.
 */
function expander({ includePrerelease = false } = {}) {
  const floor = includePrerelease ? ZERO_PRE : []
  const lowPartial = (major, minor) => cmp('>=', ver(major, minor, 0n, floor))
  const below = (major, minor, patch) => cmp('<', ver(major, minor, patch, ZERO_PRE))

  function tilde(p) {
    if (p.major === null) return [ANY]
    if (p.minor === null) return [lowPartial(p.major, 0n), below(p.major + 1n, 0n, 0n)]
    if (p.patch === null) return [lowPartial(p.major, p.minor), below(p.major, p.minor + 1n, 0n)]
    return [cmp('>=', ver(p.major, p.minor, p.patch, p.prerelease)), below(p.major, p.minor + 1n, 0n)]
  }

  function caret(p) {
    if (p.major === null) return [ANY]
    if (p.minor === null) return [lowPartial(p.major, 0n), below(p.major + 1n, 0n, 0n)]
    if (p.patch === null) {
      if (p.major === 0n) return [lowPartial(0n, p.minor), below(0n, p.minor + 1n, 0n)]
      return [lowPartial(p.major, p.minor), below(p.major + 1n, 0n, 0n)]
    }
    const low = cmp('>=', ver(p.major, p.minor, p.patch, p.prerelease))
    if (p.major > 0n) return [low, below(p.major + 1n, 0n, 0n)]
    if (p.minor > 0n) return [low, below(0n, p.minor + 1n, 0n)]
    return [low, below(0n, 0n, p.patch + 1n)]
  }

  function primitive(op, p) {
    if (p.patch !== null) return [cmp(op || '=', ver(p.major, p.minor, p.patch, p.prerelease))]
    if (p.major === null) return op === '<' || op === '>' ? [NONE] : [ANY]
    const xMinor = p.minor === null
    switch (op) {
      case '>': // >1 means 2.0.0 or later, >1.2 means 1.3.0 or later
        return [xMinor ? lowPartial(p.major + 1n, 0n) : lowPartial(p.major, p.minor + 1n)]
      case '>=':
        return [lowPartial(p.major, xMinor ? 0n : p.minor)]
      case '<':
        return [below(p.major, xMinor ? 0n : p.minor, 0n)]
      case '<=': // <=1.2 means below 1.3.0
        return [xMinor ? below(p.major + 1n, 0n, 0n) : below(p.major, p.minor + 1n, 0n)]
      default: // '' or '=': an x-range
        return xMinor
          ? [lowPartial(p.major, 0n), below(p.major + 1n, 0n, 0n)]
          : [lowPartial(p.major, p.minor), below(p.major, p.minor + 1n, 0n)]
    }
  }

  function hyphen(from, to) {
    let low = ANY
    if (from.major !== null) {
      low = from.patch === null
        ? lowPartial(from.major, from.minor ?? 0n)
        : cmp('>=', ver(from.major, from.minor, from.patch, from.prerelease))
    }
    let high
    if (to.major === null) high = ANY
    else if (to.minor === null) high = below(to.major + 1n, 0n, 0n)
    else if (to.patch === null) high = below(to.major, to.minor + 1n, 0n)
    else high = cmp('<=', ver(to.major, to.minor, to.patch, to.prerelease))
    return [low, high]
  }

  return { tilde, caret, primitive, hyphen }
}

function parseComparatorSet(text, expand) {
  const s = text.trim().replace(/\s+/g, ' ')
  if (s === '') return [ANY]
  const hyphen = s.match(/^(\S+) - (\S+)$/)
  if (hyphen) return expand.hyphen(partialVersion(hyphen[1], hyphen[1]), partialVersion(hyphen[2], hyphen[2]))
  const joined = s.replace(/(~>|~|\^|<=|>=|<|>|=)\s+/g, '$1')
  const out = []
  for (const token of joined.split(' ')) {
    const m = token.match(/^(~>|~|\^|<=|>=|<|>|=)?(.*)$/)
    const op = m[1] || ''
    if (!m[2]) throw new SemverError(`"${token}" needs a version after it.`)
    if (/^[<>=~^]/.test(m[2])) throw new SemverError(`"${token}" has an operator the range syntax does not know.`)
    const partial = partialVersion(m[2], token)
    if (op === '~' || op === '~>') out.push(...expand.tilde(partial))
    else if (op === '^') out.push(...expand.caret(partial))
    else out.push(...expand.primitive(op, partial))
  }
  return out
}

/** Parses an npm-style range into comparator sets (an OR of ANDs). */
export function parseRange(input, options = {}) {
  const text = String(input ?? '').trim()
  if (/(^|[^|])\|([^|]|$)/.test(text)) throw new SemverError('Use "||" (two bars) between alternative ranges.')
  const expand = expander(options)
  return text.split('||').map(set => parseComparatorSet(set, expand))
}

function testComparator(c, v) {
  if (c.any) return true
  if (c.none) return false
  const r = compareVersions(v, c.version)
  switch (c.op) {
    case '<': return r < 0
    case '<=': return r <= 0
    case '>': return r > 0
    case '>=': return r >= 0
    default: return r === 0
  }
}

const formatComparator = c => (c.any ? '*' : c.none ? '<0.0.0-0' : `${c.op === '=' ? '' : c.op}${formatVersion(c.version)}`)

/** The comparator sets written out: ">=1.2.3 <2.0.0-0 || >=3.0.0". */
export function rangeText(sets) {
  return sets.map(set => (set.every(c => c.any) ? '*' : set.filter(c => !c.any).map(formatComparator).join(' '))).join(' || ')
}

/**
 * Whether a version is in a range, and why not. Pre-release versions only match
 * a set that names a pre-release of the same MAJOR.MINOR.PATCH, unless
 * includePrerelease is set (npm's rule).
 */
export function checkRange(v, sets, { includePrerelease = false } = {}) {
  const reasons = []
  for (const set of sets) {
    const failing = set.find(c => !testComparator(c, v))
    if (failing) {
      reasons.push(failing.none ? 'the range matches nothing' : `not ${formatComparator(failing)}`)
      continue
    }
    if (v.prerelease.length && !includePrerelease) {
      const allowed = set.some(c => c.version && c.version.prerelease.length && c.version.major === v.major && c.version.minor === v.minor && c.version.patch === v.patch)
      if (!allowed) {
        reasons.push(`a pre-release, and the range names no pre-release of ${v.major}.${v.minor}.${v.patch}`)
        continue
      }
    }
    return { matches: true, reason: '' }
  }
  return { matches: false, reason: [...new Set(reasons)].join('; ') }
}

function describeBound(c) {
  const v = c.version
  const isFloor = v.prerelease.length === 1 && v.prerelease[0] === 0n
  const name = isFloor ? `${v.major}.${v.minor}.${v.patch}` : formatVersion(v)
  switch (c.op) {
    case '>=': return `${name} or later`
    case '>': return `later than ${name}`
    case '<': return isFloor ? `below ${name} (no ${name} pre-releases)` : `below ${name}`
    case '<=': return `up to ${name}`
    default: return `exactly ${name}`
  }
}

/** Plain-English reading of comparator sets. */
export function describeRange(sets) {
  return sets.map(set => {
    if (set.some(c => c.none)) return 'no version'
    const real = set.filter(c => !c.any)
    if (!real.length) return 'any version'
    return real.map(describeBound).join(' and ')
  }).join(', or ')
}

// ── The tool ────────────────────────────────────────────────────────────────

const MODES = [
  { value: 'range', label: 'Check versions against a range' },
  { value: 'sort', label: 'Sort versions' },
  { value: 'bump', label: 'Bump versions (next major, minor, patch…)' },
  { value: 'compare', label: 'Compare with another version' },
  { value: 'parse', label: 'Parse and validate versions' },
]

export const MAX_VERSIONS = 20000
export const MAX_TABLE_ROWS = 2000

function readLines(input) {
  const entries = []
  for (const raw of String(input ?? '').split(/\r\n|\r|\n/)) {
    const text = raw.trim()
    if (!text || text.startsWith('#')) continue
    if (entries.length >= MAX_VERSIONS) { entries.capped = true; break }
    try {
      entries.push({ text, version: parseVersion(text) })
    } catch (e) {
      entries.push({ text, error: e instanceof SemverError ? e.message : 'Not a valid version.' })
    }
  }
  return entries
}

/** Keeps the table small enough to show, and says so in the note when it had to cut. */
function limitResult(result, entries) {
  if (!result.table) return result
  const notes = [result.note]
  if (entries.capped) notes.push(`Only the first ${MAX_VERSIONS.toLocaleString('en-US')} versions were read.`)
  if (result.table.rows.length > MAX_TABLE_ROWS) {
    notes.push(`The table shows the first ${MAX_TABLE_ROWS.toLocaleString('en-US')} rows; the text result has them all.`)
    result.table = { ...result.table, rows: result.table.rows.slice(0, MAX_TABLE_ROWS) }
  }
  const note = notes.filter(Boolean).join(' ')
  return note ? { ...result, note } : result
}

const jsonNumber = n => (n <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(n) : n.toString())

function toJson(entry) {
  if (entry.error) return { input: entry.text, valid: false, error: entry.error, closest: coerceVersion(entry.text) }
  const v = entry.version
  return {
    input: entry.text,
    valid: true,
    version: formatVersion(v),
    major: jsonNumber(v.major),
    minor: jsonNumber(v.minor),
    patch: jsonNumber(v.patch),
    prerelease: v.prerelease.map(p => (typeof p === 'bigint' ? jsonNumber(p) : p)),
    build: v.build,
    stable: v.major > 0n && !v.prerelease.length,
  }
}

function invalidNote(entries) {
  const bad = entries.filter(e => e.error)
  if (!bad.length) return ''
  return `${bad.length === 1 ? 'One line is' : `${bad.length} lines are`} not valid SemVer and ${bad.length === 1 ? 'was' : 'were'} left out: "${bad[0].text}" (${bad[0].error.replace(/\.$/, '')}).`
}

function runRange(entries, o) {
  let sets
  try {
    sets = parseRange(o.range, { includePrerelease: !!o.prerelease })
  } catch (e) {
    return { error: `The range could not be read: ${e instanceof SemverError ? e.message : 'check its syntax.'}` }
  }
  const checked = entries.map(e => (e.version ? { ...e, ...checkRange(e.version, sets, { includePrerelease: !!o.prerelease }) } : e))
  const valid = checked.filter(e => e.version)
  const matching = valid.filter(e => e.matches)
  const sorted = [...matching].sort((a, b) => compareVersions(a.version, b.version))
  const stats = [
    { label: 'Matching', value: `${matching.length} of ${valid.length}` },
    { label: 'Highest match', value: sorted.length ? formatVersion(sorted[sorted.length - 1].version) : 'none' },
    { label: 'Lowest match', value: sorted.length ? formatVersion(sorted[0].version) : 'none' },
    { label: 'Range means', value: rangeText(sets) || '*' },
  ]
  const table = {
    columns: ['Version', 'Matches', 'Why'],
    rows: checked.map(e => (e.error ? [e.text, 'Invalid', e.error] : [e.text, e.matches ? 'Yes' : 'No', e.matches ? '' : e.reason])),
  }
  return {
    output: matching.map(e => e.text).join('\n'),
    stats,
    table,
    note: [`${o.range ? `"${String(o.range).trim()}"` : 'An empty range'} means: ${describeRange(sets)}.`, invalidNote(entries)].filter(Boolean).join(' '),
  }
}

function runSort(entries, o) {
  const valid = entries.filter(e => e.version)
  let list = [...valid].sort((a, b) => compareVersions(a.version, b.version) || (formatVersion(a.version) < formatVersion(b.version) ? -1 : formatVersion(a.version) > formatVersion(b.version) ? 1 : 0))
  if (o.order === 'desc') list.reverse()
  if (o.unique) {
    const seen = new Set()
    list = list.filter(e => {
      const key = formatVersion(e.version)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }
  const ascending = [...valid].sort((a, b) => compareVersions(a.version, b.version))
  return {
    output: list.map(e => formatVersion(e.version)).join('\n'),
    stats: [
      { label: 'Versions', value: list.length },
      { label: 'Oldest', value: ascending.length ? formatVersion(ascending[0].version) : 'none' },
      { label: 'Newest', value: ascending.length ? formatVersion(ascending[ascending.length - 1].version) : 'none' },
    ],
    table: { columns: ['#', 'Version'], rows: list.map((e, i) => [String(i + 1), formatVersion(e.version)]) },
    note: invalidNote(entries) || undefined,
  }
}

function runBump(entries, o) {
  const valid = entries.filter(e => e.version)
  const preid = String(o.preid ?? '').trim()
  try {
    if (preid) checkPreid(preid)
  } catch (e) {
    return { error: e.message }
  }
  const release = o.release || 'minor'
  const bumped = valid.map(e => ({ ...e, next: formatVersion(bumpVersion(e.version, release, preid)) }))
  if (valid.length === 1) {
    const v = valid[0].version
    return {
      output: bumped[0].next,
      stats: [{ label: `Next ${release}`, value: bumped[0].next }],
      table: {
        columns: ['Release', 'Next version'],
        rows: RELEASES.map(r => [r.label, formatVersion(bumpVersion(v, r.value, preid))]),
      },
      note: invalidNote(entries) || undefined,
    }
  }
  return {
    output: bumped.map(e => e.next).join('\n'),
    stats: [{ label: 'Versions bumped', value: bumped.length }],
    table: { columns: ['Version', `Next ${release}`], rows: bumped.map(e => [e.text, e.next]) },
    note: invalidNote(entries) || undefined,
  }
}

function runCompare(entries, o) {
  let other
  try {
    other = parseVersion(o.other)
  } catch (e) {
    return { error: `"Compare with" is not a valid version: ${e instanceof SemverError ? e.message : ''}`.trim() }
  }
  const otherText = formatVersion(other)
  const valid = entries.filter(e => e.version)
  const rows = valid.map(e => {
    const c = compareVersions(e.version, other)
    const sign = c < 0 ? '<' : c > 0 ? '>' : '='
    const words = c < 0 ? `older than ${otherText}` : c > 0 ? `newer than ${otherText}` : `same precedence as ${otherText}`
    return { e, c, line: `${formatVersion(e.version)} ${sign} ${otherText}`, words, diff: versionDiff(e.version, other) }
  })
  const stats = []
  if (rows.length === 1) {
    const r = rows[0]
    stats.push({ label: 'Result', value: r.line })
    stats.push({ label: 'Difference', value: r.diff })
    stats.push({ label: 'Newer', value: r.c === 0 ? 'neither' : r.c > 0 ? formatVersion(r.e.version) : otherText })
  } else {
    stats.push({ label: 'Older', value: rows.filter(r => r.c < 0).length })
    stats.push({ label: 'Same', value: rows.filter(r => r.c === 0).length })
    stats.push({ label: 'Newer', value: rows.filter(r => r.c > 0).length })
  }
  return {
    output: rows.map(r => r.line).join('\n'),
    stats,
    table: { columns: ['Version', `Compared with ${otherText}`, 'Difference'], rows: rows.map(r => [r.e.text, r.words, r.diff]) },
    note: [rows.some(r => r.c === 0 && r.diff === 'build metadata') ? 'Build metadata (after "+") does not count when comparing.' : '', invalidNote(entries)].filter(Boolean).join(' ') || undefined,
  }
}

function runParse(entries) {
  const json = entries.map(toJson)
  const table = {
    columns: ['Input', 'Valid', 'Major', 'Minor', 'Patch', 'Pre-release', 'Build', 'Notes'],
    rows: entries.map(e => {
      if (e.error) {
        const closest = coerceVersion(e.text)
        return [e.text, 'No', '', '', '', '', '', `${e.error}${closest ? ` Closest valid version: ${closest}.` : ''}`]
      }
      const v = e.version
      return [e.text, 'Yes', String(v.major), String(v.minor), String(v.patch), v.prerelease.join('.') || '—', v.build.join('.') || '—',
        v.prefixed ? 'The "v" or "=" prefix is not part of SemVer; tools strip it.' : '']
    }),
  }
  const out = { output: JSON.stringify(json.length === 1 ? json[0] : json, null, 2), table }
  if (entries.length === 1 && entries[0].version) {
    const v = entries[0].version
    out.stats = [
      { label: 'Major', value: String(v.major) },
      { label: 'Minor', value: String(v.minor) },
      { label: 'Patch', value: String(v.patch) },
      { label: 'Pre-release', value: v.prerelease.join('.') || 'none' },
      { label: 'Build', value: v.build.join('.') || 'none' },
      { label: 'Stable release', value: v.major > 0n && !v.prerelease.length ? 'Yes' : 'No' },
    ]
  } else {
    out.stats = [
      { label: 'Valid', value: entries.filter(e => e.version).length },
      { label: 'Invalid', value: entries.filter(e => e.error).length },
    ]
  }
  if (entries.length === 1 && entries[0].error) out.error = entries[0].error
  return out
}

export const semverCalculator = {
  input: {
    label: 'Versions',
    placeholder: 'One version per line, for example 1.4.2',
    sample: '1.0.0\n1.2.0\n1.2.3\n1.4.0-beta.2\n1.4.0\n1.10.1\n2.0.0-rc.1\n2.0.0\nv2.1.0\n1.2',
    rows: 8,
  },
  options: [
    { key: 'mode', label: 'What to do', type: 'select', default: 'range', choices: MODES, wide: true },
    {
      key: 'range', label: 'Range (npm syntax)', type: 'text', default: '^1.2.0', placeholder: '^1.2.0, ~2.3, >=1.0.0 <2.0.0, 1.x || 2.x', wide: true,
      help: '^ allows minor and patch updates, ~ allows patch updates, || means "or".', show: v => v.mode === 'range',
    },
    { key: 'prerelease', label: 'Let pre-releases match', type: 'toggle', default: false, help: 'Normally 1.4.0-beta only matches a range that names a 1.4.0 pre-release.', show: v => v.mode === 'range' },
    { key: 'order', label: 'Order', type: 'select', default: 'asc', choices: [{ value: 'asc', label: 'Oldest first' }, { value: 'desc', label: 'Newest first' }], show: v => v.mode === 'sort' },
    { key: 'unique', label: 'Remove duplicates', type: 'toggle', default: true, show: v => v.mode === 'sort' },
    { key: 'release', label: 'Bump', type: 'select', default: 'minor', choices: RELEASES, show: v => v.mode === 'bump' },
    { key: 'preid', label: 'Pre-release name', type: 'text', default: 'beta', placeholder: 'alpha, beta, rc', show: v => v.mode === 'bump' && String(v.release).startsWith('pre') },
    { key: 'other', label: 'Compare with', type: 'text', default: '2.0.0', show: v => v.mode === 'compare' },
  ],
  monospace: true,
  output: { label: 'Result', filename: 'versions.txt' },
  run(input, o) {
    const entries = readLines(input)
    if (!entries.length) return { error: 'Enter one or more versions, one per line.' }
    // Parsing writes JSON, so its download is a .json file; the other modes write text.
    if (o.mode === 'parse') return { ...limitResult(runParse(entries), entries), filename: 'versions.json', type: 'application/json' }
    if (!entries.some(e => e.version)) {
      return limitResult({
        error: `No valid versions found. "${entries[0].text}": ${entries[0].error}`,
        table: { columns: ['Input', 'Problem'], rows: entries.map(e => [e.text, e.error]) },
      }, entries)
    }
    switch (o.mode) {
      case 'sort': return limitResult(runSort(entries, o), entries)
      case 'bump': return limitResult(runBump(entries, o), entries)
      case 'compare': return limitResult(runCompare(entries, o), entries)
      default: return limitResult(runRange(entries, o), entries)
    }
  },
}

export const semverParser = preset(semverCalculator, {
  fixed: { mode: 'parse' },
  input: {
    label: 'Versions',
    placeholder: 'A version such as 2.1.0-rc.1+build.42, or several, one per line',
    sample: '2.1.0-rc.1+build.42\nv1.4.2\n1.2\n01.2.3\n1.0.0-alpha..1',
    rows: 5,
  },
  output: { label: 'Parsed (JSON)', filename: 'versions.json', type: 'application/json' },
})
