// SQL tools: formatter (sql-formatter), minifier (our own tokenizer, so strings,
// quoted names and comments are never broken) and the IN-clause generator.
import { format as formatSqlLib } from 'sql-formatter'
import { formatCount, plural } from '../text/spec-utils.js'
import { sizeChange, errorMessage } from './dev-web-common.js'

// ── Formatter ───────────────────────────────────────────────────────────

export const SQL_DIALECTS = [
  { value: 'sql', label: 'Standard SQL' },
  { value: 'postgresql', label: 'PostgreSQL' },
  { value: 'mysql', label: 'MySQL' },
  { value: 'mariadb', label: 'MariaDB' },
  { value: 'sqlite', label: 'SQLite' },
  { value: 'transactsql', label: 'SQL Server (T-SQL)' },
  { value: 'plsql', label: 'Oracle (PL/SQL)' },
  { value: 'bigquery', label: 'Google BigQuery' },
  { value: 'snowflake', label: 'Snowflake' },
  { value: 'redshift', label: 'Amazon Redshift' },
  { value: 'spark', label: 'Spark SQL' },
  { value: 'trino', label: 'Trino / Presto' },
  { value: 'duckdb', label: 'DuckDB' },
  { value: 'clickhouse', label: 'ClickHouse' },
  { value: 'db2', label: 'IBM Db2' },
  { value: 'hive', label: 'Hive' },
]

const CASE_CHOICES = [
  { value: 'preserve', label: 'Keep as typed' },
  { value: 'upper', label: 'UPPERCASE' },
  { value: 'lower', label: 'lowercase' },
]

// sql-formatter runs on the page; its time grows quickly with very large or deeply nested
// input, so both are capped to keep the page responsive.
export const MAX_FORMAT_BYTES = 400 * 1024
export const MAX_FORMAT_NESTING = 150

/** Deepest parenthesis nesting outside strings and comments. */
export function parenDepth(sql, dialect = 'standard') {
  let depth = 0
  let max = 0
  for (const t of tokenizeSql(sql, dialect)) {
    if (t.type !== 'punct') continue
    if (t.text === '(') max = Math.max(max, ++depth)
    else if (t.text === ')' && depth > 0) depth--
  }
  return max
}

/** Formats SQL. Throws an Error with a plain message when the SQL cannot be read. */
export function formatSql(sql, { dialect = 'sql', indent = '2', keywordCase = 'upper', functionCase = 'preserve', linesBetween = 1, denseOperators = false, logicalNewline = 'before' } = {}) {
  if (sql.length > MAX_FORMAT_BYTES) throw new Error(`This SQL is longer than ${MAX_FORMAT_BYTES / 1024} KB, too long to format smoothly in the browser. Format it in parts.`)
  if (parenDepth(sql, lexDialect(dialect)) > MAX_FORMAT_NESTING) throw new Error(`Brackets are nested more than ${MAX_FORMAT_NESTING} levels deep, which is too deep to format here.`)
  try {
    return formatSqlLib(sql, {
      language: dialect,
      tabWidth: indent === 'tab' ? 2 : Number(indent) || 2,
      useTabs: indent === 'tab',
      keywordCase,
      dataTypeCase: keywordCase,
      functionCase,
      linesBetweenQueries: linesBetween,
      denseOperators,
      logicalOperatorNewline: logicalNewline,
    })
  } catch (e) {
    const first = errorMessage(e).split('\n')[0].replace(/^Parse error:\s*/, '')
    const hint = dialect === 'sql' ? ' Choosing your database in "Dialect" often fixes this.' : ''
    throw new Error(`This SQL could not be read: ${first}${hint}`)
  }
}

const SQL_SAMPLE = "select o.id, c.name as customer, sum(i.qty * i.price) as total from orders o join customers c on c.id = o.customer_id left join order_items i on i.order_id = o.id where o.created_at >= '2025-01-01' and (o.status = 'paid' or o.status = 'shipped') group by o.id, c.name having sum(i.qty * i.price) > 100 order by total desc limit 20;\nupdate customers set vip = true where id in (select customer_id from orders group by customer_id having count(*) > 10);"

export const sqlFormatter = {
  input: { label: 'SQL', placeholder: 'Paste SQL queries…', sample: SQL_SAMPLE, accept: '.sql,.txt,text/plain' },
  options: [
    { key: 'dialect', label: 'Dialect', type: 'select', default: 'sql', choices: SQL_DIALECTS },
    { key: 'indent', label: 'Indent', type: 'select', default: '2', choices: [{ value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }, { value: 'tab', label: 'Tabs' }] },
    { key: 'keywordCase', label: 'Keywords', type: 'select', default: 'upper', choices: CASE_CHOICES },
    { key: 'functionCase', label: 'Function names', type: 'select', default: 'preserve', choices: CASE_CHOICES },
    { key: 'logicalNewline', label: 'AND / OR', type: 'select', default: 'before', choices: [{ value: 'before', label: 'Start of the line' }, { value: 'after', label: 'End of the line' }] },
    { key: 'linesBetween', label: 'Blank lines between queries', type: 'number', default: 1, min: 0, max: 5, step: 1 },
    { key: 'denseOperators', label: 'No spaces around operators (a=b)', type: 'toggle', default: false },
  ],
  output: { label: 'Formatted SQL', filename: 'formatted.sql', type: 'application/sql' },
  monospace: true,
  run(input, options) {
    if (!input.trim()) return { output: '' }
    try {
      const output = formatSql(input, options)
      return { output, stats: [{ label: 'Queries', value: formatCount(countStatements(input, lexDialect(options.dialect))) }, { label: 'Size', value: sizeChange(input, output) }] }
    } catch (e) {
      return { error: e.message }
    }
  },
}

// ── Tokenizer (minifier and IN lists) ───────────────────────────────────

export const MINIFY_DIALECTS = [
  { value: 'standard', label: 'Standard SQL, SQLite and others' },
  { value: 'postgresql', label: 'PostgreSQL' },
  { value: 'mysql', label: 'MySQL / MariaDB' },
  { value: 'tsql', label: 'SQL Server (T-SQL)' },
  { value: 'oracle', label: 'Oracle' },
]

const WORD_START = /[\p{L}\p{N}_$@#]/u
const OPERATOR_CHARS = '+-*/<>=!~%^&|:?'

/**
 * Splits SQL into tokens: { type, text } with type
 *   'space', 'comment' (with .line for -- and #, .keep for /*+ hints and MySQL /*! code),
 *   'string' (also quoted names and dollar-quoted bodies), 'word', 'op', 'punct'.
 * Dialect rules: MySQL (# comments, backslash escapes, "-- " needs a space), PostgreSQL
 * (E'' strings, $tag$ quoting, nested /* *\/), T-SQL ([names]), Oracle (q'[...]' quoting).
 * Unclosed strings and comments run to the end and set .open.
 */
export function tokenizeSql(sql, dialect = 'standard') {
  const tokens = []
  const n = sql.length
  let i = 0
  const push = (type, start, extra) => tokens.push({ type, text: sql.slice(start, i), ...extra })

  const quoted = (close, { backslash = false, doubled = true } = {}) => {
    // i is just after the opening quote.
    while (i < n) {
      const c = sql[i]
      if (backslash && c === '\\') { i += 2; continue }
      if (c === close) {
        if (doubled && sql[i + 1] === close) { i += 2; continue }
        i++
        return true
      }
      i++
    }
    i = n
    return false
  }

  while (i < n) {
    const start = i
    const c = sql[i]
    const next = sql[i + 1]
    if (/\s/.test(c)) {
      while (i < n && /\s/.test(sql[i])) i++
      push('space', start)
      continue
    }
    // Line comments.
    const mysqlDash = dialect === 'mysql' ? c === '-' && next === '-' && (i + 2 >= n || /[\s\x00-\x1f]/.test(sql[i + 2])) : c === '-' && next === '-'
    if (mysqlDash || (dialect === 'mysql' && c === '#')) {
      while (i < n && sql[i] !== '\n' && sql[i] !== '\r') i++
      push('comment', start, { line: true })
      continue
    }
    // Block comments (nested in PostgreSQL).
    if (c === '/' && next === '*') {
      i += 2
      let depth = 1
      while (i < n && depth > 0) {
        if (sql[i] === '*' && sql[i + 1] === '/') { depth--; i += 2 } else if (dialect === 'postgresql' && sql[i] === '/' && sql[i + 1] === '*') { depth++; i += 2 } else i++
      }
      const text = sql.slice(start, i)
      push('comment', start, { keep: /^\/\*[+!]/.test(text), open: depth > 0 })
      continue
    }
    // Oracle q'[...]' alternative quoting.
    if (dialect === 'oracle' && (c === 'q' || c === 'Q' || ((c === 'n' || c === 'N') && (next === 'q' || next === 'Q'))) && !WORD_START.test(sql[i - 1] || ' ')) {
      const qAt = c === 'q' || c === 'Q' ? i : i + 1
      if (sql[qAt + 1] === "'" && qAt + 2 < n) {
        const open = sql[qAt + 2]
        const close = { '[': ']', '{': '}', '(': ')', '<': '>' }[open] || open
        const end = sql.indexOf(`${close}'`, qAt + 3)
        i = end === -1 ? n : end + 2
        push('string', start, { open: end === -1 })
        continue
      }
    }
    // PostgreSQL E'...' strings with backslash escapes.
    if (dialect === 'postgresql' && (c === 'e' || c === 'E') && next === "'" && !WORD_START.test(sql[i - 1] || ' ')) {
      i += 2
      const closed = quoted("'", { backslash: true })
      push('string', start, { open: !closed })
      continue
    }
    // PostgreSQL dollar quoting: $$...$$ or $tag$...$tag$.
    if (dialect === 'postgresql' && c === '$' && !WORD_START.test(sql[i - 1] || ' ')) {
      const m = /^\$([A-Za-z_\u0080-￿][\w\u0080-￿]*)?\$/.exec(sql.slice(i, i + 64))
      if (m) {
        const end = sql.indexOf(m[0], i + m[0].length)
        i = end === -1 ? n : end + m[0].length
        push('string', start, { open: end === -1 })
        continue
      }
    }
    if (c === "'") {
      i++
      const closed = quoted("'", { backslash: dialect === 'mysql' })
      push('string', start, { open: !closed })
      continue
    }
    if (c === '"') {
      i++
      const closed = quoted('"', { backslash: dialect === 'mysql' })
      push('string', start, { open: !closed })
      continue
    }
    if (c === '`' && dialect === 'mysql') {
      i++
      const closed = quoted('`')
      push('string', start, { open: !closed })
      continue
    }
    if (c === '[' && dialect === 'tsql') {
      i++
      const closed = quoted(']')
      push('string', start, { open: !closed })
      continue
    }
    if (WORD_START.test(c) && !(c === '#' && dialect === 'postgresql')) {
      while (i < n && (WORD_START.test(sql[i]) || /\p{M}/u.test(sql[i]))) {
        if (sql[i] === '#' && dialect === 'postgresql') break
        i++
      }
      push('word', start)
      continue
    }
    if (c === '.' && /\d/.test(next || '')) {
      i++
      while (i < n && /[\d]/.test(sql[i])) i++
      push('word', start)
      continue
    }
    if (OPERATOR_CHARS.includes(c) || (c === '#' && dialect === 'postgresql')) {
      while (i < n && (OPERATOR_CHARS.includes(sql[i]) || (sql[i] === '#' && dialect === 'postgresql'))) {
        // Stop before something that starts a comment.
        if (i > start && ((sql[i] === '-' && sql[i + 1] === '-') || (sql[i] === '/' && sql[i + 1] === '*'))) break
        i++
      }
      push('op', start)
      continue
    }
    i++
    push('punct', start)
  }
  return tokens
}

const wordLike = ch => WORD_START.test(ch) || ch === "'" || ch === '"' || ch === '`' || ch === '[' || ch === ']' || /\p{M}/u.test(ch)
const isOp = ch => OPERATOR_CHARS.includes(ch) || ch === '#'

/** Whether whitespace between two code tokens must stay so they are not read as one. */
export function needsSpace(before, after) {
  const a = before.text[before.text.length - 1]
  const b = after.text[0]
  if (wordLike(a) && wordLike(b)) return true // names, keywords, numbers, strings: "SELECT a", "'a' 'b'"
  if (wordLike(a) && b === '(') return true // MySQL reads "count (" and "count(" differently
  if ((a === '?' && wordLike(b)) || (wordLike(a) && b === '?')) return true // a filled-in "?" must not touch the next word
  if (isOp(a) && isOp(b)) return true // "- -" must not become a "--" comment, "/ *" not "/*"
  if (/\d/.test(a) && b === '.') return true // "1 .5" is two numbers
  if (a === '.' && /\d/.test(b)) return true
  return false
}

/** The minifier dialect that matches a formatter dialect. */
export function lexDialect(dialect) {
  if (dialect === 'postgresql' || dialect === 'redshift' || dialect === 'duckdb') return 'postgresql'
  if (dialect === 'mysql' || dialect === 'mariadb' || dialect === 'tidb' || dialect === 'singlestoredb') return 'mysql'
  if (dialect === 'transactsql' || dialect === 'tsql') return 'tsql'
  if (dialect === 'plsql') return 'oracle'
  return 'standard'
}

/** Number of statements (top-level semicolons, plus a last statement without one). */
export function countStatements(sql, dialect = 'standard') {
  let count = 0
  let pending = false
  for (const t of tokenizeSql(sql, dialect)) {
    if (t.type === 'space' || t.type === 'comment') continue
    if (t.type === 'punct' && t.text === ';') { if (pending) count++; pending = false } else pending = true
  }
  return count + (pending ? 1 : 0)
}

/**
 * Minifies SQL: removes comments (except optimizer hints /*+ *\/ and MySQL /*! *\/ code)
 * and collapses whitespace outside strings and quoted names.
 */
export function minifySql(sql, { dialect = 'standard', keepComments = false, statementPerLine = false } = {}) {
  const tokens = tokenizeSql(sql, dialect)
  const out = []
  let prev = null // last code (or kept comment) token written
  let gap = false // whitespace or a removed comment since prev
  let gapHasNewline = false
  for (const t of tokens) {
    if (t.type === 'space') {
      gap = true
      if (/[\r\n]/.test(t.text)) gapHasNewline = true
      continue
    }
    if (t.type === 'comment' && !keepComments && !t.keep) {
      gap = true
      continue
    }
    if (prev) {
      if (prev.type === 'comment' && prev.line) out.push('\n')
      else if (statementPerLine && prev.type === 'punct' && prev.text === ';') out.push('\n')
      // 'a'<newline>'b' is one string in standard SQL; 'a' 'b' on one line is an error in PostgreSQL.
      else if (gap && gapHasNewline && t.type === 'string' && prev.type === 'string' && t.text[0] === "'" && prev.text.endsWith("'")) out.push('\n')
      else if (gap && (t.type === 'comment' || prev.type === 'comment' || needsSpace(prev, t))) out.push(' ')
    }
    out.push(t.text)
    prev = t
    gap = false
    gapHasNewline = false
  }
  return out.join('')
}

/** The tokens that carry meaning (no whitespace or removed comments), for comparing before and after. */
export function significantTokens(sql, dialect = 'standard', keepComments = false) {
  return tokenizeSql(sql, dialect).filter(t => t.type !== 'space' && (t.type !== 'comment' || keepComments || t.keep)).map(t => t.text)
}

export const sqlMinifier = {
  input: { label: 'SQL', placeholder: 'Paste SQL to minify…', sample: "-- Monthly revenue per customer\nSELECT c.name,\n       SUM(o.total) AS revenue   /* gross, before refunds */\nFROM customers AS c\n  JOIN orders AS o ON o.customer_id = c.id\nWHERE o.note <> 'keep   these   spaces'\n  AND o.created_at >= DATE '2025-01-01'\nGROUP BY c.name\nORDER BY revenue DESC;", accept: '.sql,.txt,text/plain' },
  options: [
    { key: 'dialect', label: 'Dialect', type: 'select', default: 'standard', choices: MINIFY_DIALECTS, help: 'Decides how comments, quotes and escapes are read.' },
    { key: 'keepComments', label: 'Keep comments', type: 'toggle', default: false, help: 'Optimizer hints (/*+ … */) and MySQL /*! … */ code are always kept.' },
    { key: 'statementPerLine', label: 'One statement per line', type: 'toggle', default: false },
  ],
  output: { label: 'Minified SQL', filename: 'minified.sql', type: 'application/sql' },
  monospace: true,
  run(input, options) {
    const tokens = tokenizeSql(input, options.dialect)
    const output = minifySql(input, options)
    const open = tokens.find(t => t.open)
    return {
      output,
      stats: [
        { label: 'Size', value: sizeChange(input, output) },
        { label: 'Comments removed', value: formatCount(options.keepComments ? 0 : tokens.filter(t => t.type === 'comment' && !t.keep).length) },
      ],
      note: open ? `A ${open.type === 'comment' ? 'comment' : 'quoted string or name'} is never closed, so everything after it was kept as it is.` : '',
    }
  },
}

// ── IN clause generator ────────────────────────────────────────────────

/** Splits a pasted list into values. split: 'auto' | 'lines' | 'commas' | 'tabs'. */
export function splitValues(text, split = 'auto') {
  let mode = split
  if (mode === 'auto') {
    const lines = text.split(/\r\n|\r|\n/).filter(l => l.trim())
    mode = lines.length > 1 ? 'lines' : text.includes('\t') ? 'tabs' : 'commas'
  }
  if (mode === 'lines') return text.split(/\r\n|\r|\n/)
  if (mode === 'tabs') return text.split(/\t|\r\n|\r|\n/)
  return text.split(/[,;\r\n]/)
}

// Plain numbers only: "007" is text (a code that would lose its zeros), so is "1e3".
const NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/
export const isPlainNumber = value => NUMBER.test(value)

/** One SQL literal: quoted (with ' doubled) unless quoted is false. */
export function sqlLiteral(value, { quoted = true, backslashes = false, unicode = false } = {}) {
  if (!quoted) return value
  let v = value.replace(/'/g, "''")
  if (backslashes) v = v.replace(/\\/g, '\\\\')
  return `${unicode ? 'N' : ''}'${v}'`
}

/** Builds the IN clause text. Returns { sql, values, duplicates, empty }. */
export function buildInClause(text, options = {}) {
  const { split = 'auto', trim = true, dedupe = true, skipEmpty = true, column = '', not = false, chunk = '', layout = 'inline', parentheses = true } = options
  let values = splitValues(text, split)
  if (trim) values = values.map(v => v.trim())
  // Values copied from a spreadsheet or SQL often arrive already quoted.
  values = values.map(v => (/^'.*'$/s.test(v) && v.length >= 2 ? v.slice(1, -1).replace(/''/g, "'") : v))
  const before = values.length
  if (skipEmpty) values = values.filter(v => v !== '')
  const empty = before - values.length
  let duplicates = 0
  if (dedupe) {
    const seen = new Set()
    values = values.filter(v => {
      if (seen.has(v)) { duplicates++; return false }
      seen.add(v)
      return true
    })
  }
  // 'auto' leaves the list bare only when every value is a number: mixing 1042 and 'abc'
  // makes some databases compare as numbers and fail on the text.
  const quote = options.quote || 'auto'
  const quoted = quote === 'always' || (quote === 'auto' && !values.every(isPlainNumber))
  const literals = values.map(v => sqlLiteral(v, { quoted, backslashes: options.backslashes, unicode: options.unicode }))
  const size = Number(chunk) > 0 ? Math.floor(Number(chunk)) : literals.length || 1
  const groups = []
  for (let k = 0; k < literals.length; k += size) groups.push(literals.slice(k, k + size))
  const keyword = not ? 'NOT IN' : 'IN'
  const list = group => (layout === 'lines' ? `(\n  ${group.join(',\n  ')}\n)` : `(${group.join(', ')})`)
  let sql
  const col = column.trim()
  if (!groups.length) sql = ''
  else if (!col) sql = groups.map(g => (parentheses ? list(g) : g.join(layout === 'lines' ? ',\n' : ', '))).join(layout === 'lines' ? ',\n' : ', ')
  else if (groups.length === 1) sql = `${col} ${keyword} ${list(groups[0])}`
  else {
    const joiner = not ? '\n  AND ' : '\n   OR '
    sql = `(${groups.map(g => `${col} ${keyword} ${list(g)}`).join(joiner)})`
  }
  return { sql, values, duplicates, empty, groups: groups.length }
}

export const sqlInClause = {
  input: { label: 'Values', placeholder: 'One value per line, or separated by commas…', sample: "1042\n1043\nO'Brien\n1042\n007\n\nACME Ltd.", rows: 8 },
  options: [
    { key: 'column', label: 'Column name (optional)', type: 'text', default: 'customer_id', placeholder: 'customer_id', help: 'Leave empty to get only the list in brackets.' },
    { key: 'quote', label: 'Quotes', type: 'select', default: 'auto', choices: [
      { value: 'auto', label: 'Detect: no quotes if every value is a number' },
      { value: 'always', label: 'Quote every value' },
      { value: 'never', label: 'No quotes (numbers or expressions)' },
    ] },
    { key: 'split', label: 'Values are separated by', type: 'select', default: 'auto', choices: [
      { value: 'auto', label: 'Detect (lines, tabs or commas)' }, { value: 'lines', label: 'Line breaks' }, { value: 'commas', label: 'Commas or semicolons' }, { value: 'tabs', label: 'Tabs (spreadsheet rows)' },
    ] },
    { key: 'layout', label: 'Layout', type: 'select', default: 'inline', choices: [{ value: 'inline', label: 'One line' }, { value: 'lines', label: 'One value per line' }] },
    { key: 'chunk', label: 'Split into lists of at most', type: 'number', default: '', min: 1, step: 1, placeholder: 'No limit', help: 'Oracle accepts at most 1,000 values in one IN list.', unit: 'values' },
    { key: 'not', label: 'NOT IN (exclude these values)', type: 'toggle', default: false },
    { key: 'dedupe', label: 'Remove duplicates', type: 'toggle', default: true },
    { key: 'trim', label: 'Trim spaces around values', type: 'toggle', default: true },
    { key: 'skipEmpty', label: 'Skip empty values', type: 'toggle', default: true },
    { key: 'unicode', label: "Unicode strings for SQL Server (N'…')", type: 'toggle', default: false },
    { key: 'backslashes', label: 'Escape backslashes (MySQL)', type: 'toggle', default: false },
  ],
  output: { label: 'SQL', filename: 'in-clause.sql', type: 'application/sql', rows: 6 },
  monospace: true,
  run(input, options) {
    const result = buildInClause(input, options)
    if (!result.values.length) return { error: 'There are no values to put in the list.' }
    const notes = []
    if (result.duplicates) notes.push(`${plural(result.duplicates, 'duplicate')} removed.`)
    if (result.empty) notes.push(`${plural(result.empty, 'empty value')} skipped.`)
    if (options.not && result.values.some(v => /^null$/i.test(v)) && options.quote === 'never') notes.push('NOT IN with NULL in the list never returns any rows.')
    if (result.values.length > 1000 && result.groups === 1) notes.push('Oracle allows at most 1,000 values in one IN list: set "Split into lists of at most" to 1000.')
    return {
      output: result.sql,
      stats: [
        { label: 'Values', value: formatCount(result.values.length) },
        { label: 'Lists', value: formatCount(result.groups) },
      ],
      note: notes.join(' '),
    }
  },
}
