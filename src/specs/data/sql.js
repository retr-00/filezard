// Rows to SQL: CREATE TABLE and INSERT statements for MySQL, PostgreSQL,
// SQLite and SQL Server. One engine serves three tools: CSV to SQL (a file
// tool that reads the file twice, once to choose column types and once to
// write the INSERTs, so large files never sit in memory), JSON to SQL and the
// SQL INSERT generator (text tools that accept JSON or CSV).
import { preset, formatNumber } from '../util.js'
import {
  CSV_ACCEPT, delimiterOption, headerOption, scanCsv, firstFile, readAllRows, valueType, mergeTypes, uniqueNames,
  createOutput, outputName, previewParts, joinNotes, readingNotes, formatBytes,
} from './csv-core.js'
import { parseJson, unsafeNote } from './json-core.js'
import { snakeName } from './csv-clean.js'
import { isPlainObject } from './objects.js'

const count = n => formatNumber(n, 0)

export const DIALECTS = {
  mysql: { label: 'MySQL / MariaDB', quote: name => `\`${name.replace(/`/g, '``')}\``, bool: v => (v ? 'TRUE' : 'FALSE'), begin: 'START TRANSACTION;' },
  postgres: { label: 'PostgreSQL', quote: name => `"${name.replace(/"/g, '""')}"`, bool: v => (v ? 'TRUE' : 'FALSE'), begin: 'BEGIN;' },
  sqlite: { label: 'SQLite', quote: name => `"${name.replace(/"/g, '""')}"`, bool: v => (v ? '1' : '0'), begin: 'BEGIN TRANSACTION;' },
  sqlserver: { label: 'SQL Server', quote: name => `[${name.replace(/]/g, ']]')}]`, bool: v => (v ? '1' : '0'), begin: 'BEGIN TRANSACTION;' },
}

// Words that are reserved in at least one of the dialects and common as column names.
const RESERVED = new Set(`add all alter and any as asc between by case check column comment constraint create cross current current_date
current_time current_timestamp database default delete desc distinct drop else end exists false fetch for foreign from full grant group
having if in index inner insert interval into is join key left like limit match natural not null number offset on option or order
outer over partition percent primary range rank references right row rows select set size table then to top trigger true union
unique update user using values view when where window with year month day hour minute second date time timestamp level type
status`.split(/\s+/))

/** An identifier, quoted when it has to be (or always). */
export function quoteName(name, dialect = 'mysql', always = false) {
  const d = DIALECTS[dialect] || DIALECTS.mysql
  const plain = /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !RESERVED.has(name.toLowerCase()) && !(dialect === 'postgres' && /[A-Z]/.test(name))
  return always || !plain ? d.quote(name) : name
}

/** A table name; "schema.table" keeps its parts. */
export function quoteTable(name, dialect, always) {
  return name.split('.').map(part => quoteName(part, dialect, always)).join('.')
}

/** A string literal. MySQL also needs backslashes doubled; SQL Server marks Unicode text with N. */
export function sqlString(text, dialect = 'mysql') {
  let s = String(text)
  if (dialect === 'mysql') s = s.replace(/\\/g, '\\\\').replace(/\0/g, '\\0')
  s = s.replace(/'/g, "''")
  return dialect === 'sqlserver' && /[^\x00-\x7f]/.test(s) ? `N'${s}'` : `'${s}'`
}

/** What kind of value a cell holds. CSV cells are text; JSON cells keep their JSON type. */
export function cellKind(cell, fromJson = false) {
  if (cell === null || cell === undefined) return 'empty'
  if (!fromJson || typeof cell === 'string') {
    const kind = valueType(String(cell))
    if (!fromJson) return kind
    return kind === 'empty' || kind === 'date' || kind === 'datetime' ? kind : 'text'
  }
  if (typeof cell === 'number') return Number.isSafeInteger(cell) ? 'integer' : 'decimal'
  if (typeof cell === 'boolean') return 'boolean'
  return 'json'
}

function mergeKinds(a, b) {
  if (b === 'empty') return a
  if (a === undefined || a === 'empty') return b
  if (a === 'json' || b === 'json') return a === b ? 'json' : 'text'
  return mergeTypes(a, b)
}

const textOf = (cell, fromJson) => (fromJson && cell !== null && typeof cell === 'object' ? JSON.stringify(cell) : String(cell))

/** Tracks what each column holds, to choose SQL types. */
export function columnTracker() {
  const columns = []
  return {
    columns,
    add(cells, fromJson = false) {
      cells.forEach((cell, c) => {
        const col = (columns[c] ||= { kind: undefined, length: 0, intDigits: 0, fracDigits: 0, exponent: false, zoned: false })
        const kind = cellKind(cell, fromJson)
        if (kind === 'empty') return
        col.kind = mergeKinds(col.kind, kind)
        const text = fromJson && typeof cell !== 'string' ? textOf(cell, true) : String(cell).trim()
        if (text.length > col.length) col.length = text.length
        if (kind === 'integer' || kind === 'bigint' || kind === 'decimal') {
          const [mantissa, exp] = text.replace(/^[+-]/, '').split(/[eE]/)
          if (exp !== undefined) col.exponent = true
          const [whole, fraction = ''] = mantissa.split('.')
          col.intDigits = Math.max(col.intDigits, whole.replace(/^0+(?=\d)/, '').length)
          col.fracDigits = Math.max(col.fracDigits, fraction.length)
        } else if (kind === 'datetime' && /(?:Z|[+-]\d{2}:?\d{2})$/.test(text)) col.zoned = true
      })
    },
  }
}

const TEXT_SIZES = [10, 20, 50, 100, 255, 500, 1000, 2000, 4000]

/** The SQL type for a tracked column. */
export function sqlType(col = {}, dialect = 'mysql', types = true) {
  const pick = map => map[dialect] ?? map.mysql
  const kind = types ? col.kind : (col.kind === undefined ? undefined : 'text')
  switch (kind) {
    case 'integer':
    case 'bigint': {
      if (col.intDigits <= 9) return pick({ mysql: 'INT', postgres: 'INTEGER', sqlite: 'INTEGER', sqlserver: 'INT' })
      if (col.intDigits <= 18) return pick({ mysql: 'BIGINT', postgres: 'BIGINT', sqlite: 'INTEGER', sqlserver: 'BIGINT' })
      const p = Math.min(38, col.intDigits)
      return pick({ mysql: `DECIMAL(${p},0)`, postgres: `NUMERIC(${col.intDigits},0)`, sqlite: 'NUMERIC', sqlserver: `DECIMAL(${p},0)` })
    }
    case 'decimal': {
      if (col.exponent) return pick({ mysql: 'DOUBLE', postgres: 'DOUBLE PRECISION', sqlite: 'REAL', sqlserver: 'FLOAT' })
      const scale = Math.min(col.fracDigits, 30)
      const precision = Math.min(38, Math.max(1, col.intDigits + scale))
      return pick({ mysql: `DECIMAL(${precision},${scale})`, postgres: `NUMERIC(${precision},${scale})`, sqlite: 'REAL', sqlserver: `DECIMAL(${precision},${scale})` })
    }
    case 'boolean': return pick({ mysql: 'BOOLEAN', postgres: 'BOOLEAN', sqlite: 'INTEGER', sqlserver: 'BIT' })
    case 'date': return pick({ mysql: 'DATE', postgres: 'DATE', sqlite: 'TEXT', sqlserver: 'DATE' })
    case 'datetime':
      return col.zoned
        ? pick({ mysql: 'VARCHAR(35)', postgres: 'TIMESTAMPTZ', sqlite: 'TEXT', sqlserver: 'DATETIMEOFFSET' })
        : pick({ mysql: 'DATETIME', postgres: 'TIMESTAMP', sqlite: 'TEXT', sqlserver: 'DATETIME2' })
    case 'json': return pick({ mysql: 'JSON', postgres: 'JSONB', sqlite: 'TEXT', sqlserver: 'NVARCHAR(MAX)' })
    default: {
      if (dialect === 'postgres' || dialect === 'sqlite') return 'TEXT'
      // A column with no values at all gets room for typical text.
      const size = TEXT_SIZES.find(n => n >= (kind === undefined ? 255 : Math.max(1, col.length || 0)))
      if (dialect === 'sqlserver') return size ? `NVARCHAR(${size})` : 'NVARCHAR(MAX)'
      return size ? `VARCHAR(${size})` : col.length > 65535 ? 'MEDIUMTEXT' : 'TEXT'
    }
  }
}

const NUMERIC = new Set(['integer', 'bigint', 'decimal'])
// Only plain text columns can hold ''; dates, JSON, numbers and true/false get NULL.
const TEXTUAL = new Set(['text', undefined])

/** One value as SQL. */
export function sqlLiteral(cell, col = {}, dialect = 'mysql', { types = true, emptyAs = 'null' } = {}, fromJson = false) {
  const kind = cellKind(cell, fromJson)
  if (kind === 'empty') {
    const isText = !types || TEXTUAL.has(col.kind)
    return emptyAs === 'text' && isText && cell !== null && cell !== undefined ? "''" : 'NULL'
  }
  if (!types) return sqlString(textOf(cell, fromJson), dialect)
  if (NUMERIC.has(col.kind)) return fromJson ? String(cell) : String(cell).trim().replace(/^\+/, '')
  if (col.kind === 'boolean') return DIALECTS[dialect].bool(fromJson ? cell === true : String(cell).trim().toLowerCase() === 'true')
  if (col.kind === 'json') return sqlString(JSON.stringify(cell), dialect)
  return sqlString(textOf(cell, fromJson), dialect)
}

/** Column names after the "Column names" choice, unique and never empty. */
export function sqlColumnNames(header, style = 'keep') {
  const base = header.map((name, i) => {
    const text = String(name ?? '').trim()
    const shaped = style === 'snake' ? snakeName(text) : text
    return shaped || `column_${i + 1}`
  })
  return uniqueNames(base).names
}

export const SQL_OPTIONS = [
  { key: 'table', label: 'Table name', type: 'text', default: '', placeholder: 'my_table' },
  {
    key: 'dialect', label: 'Database', type: 'select', default: 'mysql',
    choices: Object.entries(DIALECTS).map(([value, d]) => ({ value, label: d.label })),
  },
  { key: 'create', label: 'Include CREATE TABLE', type: 'toggle', default: true },
  { key: 'drop', label: 'Start with DROP TABLE IF EXISTS', type: 'toggle', default: false, show: v => v.create },
  { key: 'batch', label: 'Rows per INSERT statement', type: 'number', default: 100, min: 1, max: 1000, step: 1 },
  { key: 'types', label: 'Detect number, true/false and date columns', type: 'toggle', default: true, help: 'Off: every value is written as text.' },
  {
    key: 'emptyAs', label: 'Empty values become', type: 'select', default: 'null',
    choices: [{ value: 'null', label: 'NULL' }, { value: 'text', label: "Empty text ('')" }],
    help: 'Number, date, JSON and true/false columns always use NULL.',
  },
  { key: 'names', label: 'Column names', type: 'select', default: 'keep', choices: [{ value: 'keep', label: 'As they are' }, { value: 'snake', label: 'snake_case' }] },
  { key: 'quoteNames', label: 'Always quote names', type: 'toggle', default: false, help: 'Otherwise only names with spaces, capitals (PostgreSQL) or reserved words are quoted.' },
  { key: 'transaction', label: 'Wrap everything in a transaction', type: 'toggle', default: false },
]

/**
 * Writes SQL for a table: write(text) receives the pieces. Returns
 *   { start(), add(cells), finish() } — add() takes one row of cells.
 */
export function sqlWriter({ table, names, columns, dialect = 'mysql', options = {}, fromJson = false, write, source }) {
  const d = DIALECTS[dialect] || DIALECTS.mysql
  const always = !!options.quoteNames
  const tableName = quoteTable(table, dialect, always)
  const quoted = names.map(name => quoteName(name, dialect, always))
  const batch = Math.max(1, Math.min(1000, Math.floor(Number(options.batch) || 100)))
  const head = `INSERT INTO ${tableName} (${quoted.join(', ')}) VALUES`
  let pending = []
  let rows = 0
  const flush = () => {
    if (!pending.length) return
    write(batch === 1 ? `${head} ${pending[0]};\n` : `${head}\n  ${pending.join(',\n  ')};\n`)
    pending = []
  }
  return {
    start() {
      if (source) write(`-- ${source}\n`)
      if (options.transaction) write(`${d.begin}\n`)
      if (options.create) {
        if (options.drop) write(`DROP TABLE IF EXISTS ${tableName};\n`)
        const width = Math.max(...quoted.map(q => q.length))
        const lines = quoted.map((q, c) => `  ${q.padEnd(width)} ${sqlType(columns[c], dialect, options.types !== false)}`)
        write(`CREATE TABLE ${tableName} (\n${lines.join(',\n')}\n);\n\n`)
      }
    },
    add(cells) {
      const values = names.map((_, c) => sqlLiteral(cells[c], columns[c], dialect, { types: options.types !== false, emptyAs: options.emptyAs }, fromJson))
      pending.push(`(${values.join(', ')})`)
      rows++
      if (pending.length >= batch) flush()
    },
    finish() {
      flush()
      if (options.transaction) write('COMMIT;\n')
      return rows
    },
  }
}

function tableNameFrom(name) {
  const base = String(name || '').replace(/\.[^.]+$/, '')
  return snakeName(base) || 'my_table'
}

// ── CSV to SQL (file) ──────────────────────────────────────────────────────

export const csvToSql = {
  accept: CSV_ACCEPT,
  dropLabel: 'Drop a CSV or TSV file',
  actionLabel: 'Create SQL',
  options: [delimiterOption, headerOption, ...SQL_OPTIONS.map(o => (o.key === 'table' ? { ...o, placeholder: 'Taken from the file name' } : o))],
  async run(files, options, { progress } = {}) {
    const { file, error } = firstFile(files)
    if (error) return { error }
    const tracker = columnTracker()
    let header = []
    let extra = 0
    const first = await scanCsv(file, options, { progress, share: 0.45, label: 'Choosing column types' }, {
      header(fields) { header = [...fields] },
      row(fields) {
        if (fields.length > header.length) extra++
        tracker.add(fields.slice(0, header.length))
      },
    })
    if (!first.dataRows) return { error: first.rows ? 'The file has column names but no rows to insert.' : 'The file is empty.' }
    const names = sqlColumnNames(header, options.names)
    const table = String(options.table ?? '').trim() || tableNameFrom(file.name)
    const out = createOutput()
    const writer = sqlWriter({
      table, names, columns: tracker.columns, dialect: options.dialect, options, write: t => out.write(t),
      source: `${count(first.dataRows)} rows from ${file.name || 'a CSV file'}`,
    })
    writer.start()
    const second = await scanCsv(file, options, { progress: (f, label) => progress?.(0.45 + f, label), share: 0.5, label: 'Writing INSERT statements' }, {
      row(fields) { writer.add(fields) },
    })
    const rows = writer.finish()
    progress?.(1, 'Done')
    const preview = previewParts(out, 'SQL')
    return {
      outputs: [{ name: outputName(file.name, { ext: '.sql' }), data: out.blob('application/sql'), type: 'application/sql' }],
      stats: [
        { label: 'Rows', value: count(rows) },
        { label: 'Columns', value: count(names.length) },
        { label: 'Table', value: table },
        { label: 'SQL size', value: formatBytes(out.length) },
      ],
      text: preview.text,
      textLabel: preview.textLabel,
      note: joinNotes(
        readingNotes(second),
        extra ? `${count(extra)} row${extra === 1 ? ' has' : 's have'} more values than there are columns; the extra values were left out.` : '',
        preview.previewNote,
      ),
    }
  },
}

// ── JSON (or CSV) to SQL (text) ────────────────────────────────────────────

/** Rows from JSON: a list of objects, a list of lists, one object, or a list of plain values. */
export function rowsFromJson(value) {
  let list = value
  let picked = ''
  if (isPlainObject(value)) {
    const lists = Object.keys(value).filter(key => Array.isArray(value[key]) && value[key].length && value[key].every(isPlainObject))
    if (lists.length === 1) { list = value[lists[0]]; picked = lists[0] } else list = [value]
  }
  if (!Array.isArray(list)) list = [list]
  if (list.every(isPlainObject)) {
    const names = []
    const seen = new Set()
    for (const row of list) for (const key of Object.keys(row)) if (!seen.has(key)) { seen.add(key); names.push(key) }
    return { header: names, rows: list.map(row => names.map(name => (Object.prototype.hasOwnProperty.call(row, name) ? row[name] : undefined))), picked }
  }
  if (list.every(Array.isArray)) {
    const width = list.reduce((most, r) => Math.max(most, r.length), 0)
    return { header: Array.from({ length: width }, (_, i) => `column_${i + 1}`), rows: list, picked }
  }
  return { header: ['value'], rows: list.map(v => [v]), picked }
}

/** Reads pasted JSON, JSON Lines or CSV into { header, rows, fromJson } or { error }. */
export async function readRows(input, { header = true } = {}) {
  const trimmed = input.trim()
  if (!trimmed) return { error: 'The input is empty.' }
  if (/^[[{]/.test(trimmed)) {
    const parsed = parseJson(trimmed, { lines: true })
    if (parsed.error) return { error: parsed.error }
    return { ...rowsFromJson(parsed.value), fromJson: true, unsafe: parsed.unsafe }
  }
  const { rows, info } = await readAllRows(input)
  if (!rows.length) return { error: 'No rows were found.' }
  const names = header ? rows[0] : Array.from({ length: rows[0].length }, (_, i) => `column_${i + 1}`)
  return { header: names, rows: header ? rows.slice(1) : rows, fromJson: false, info }
}

const PEOPLE_JSON = `[
  { "id": 1, "name": "Ada Lovelace", "email": "ada@example.com", "born": "1815-12-10", "active": true, "score": 98.5 },
  { "id": 2, "name": "Grace O'Neil", "email": "grace@example.com", "born": "1906-12-09", "active": false, "score": 87 },
  { "id": 3, "name": "Alan Turing", "email": null, "born": "1912-06-23", "active": true, "score": null }
]`

export const jsonToSql = {
  input: {
    label: 'JSON (or CSV with a header row)',
    placeholder: 'Paste a JSON list of objects, JSON Lines or CSV…',
    sample: PEOPLE_JSON,
    accept: '.json,.jsonl,.csv,.tsv,.txt,application/json,text/csv',
  },
  options: [
    ...SQL_OPTIONS.map(o => (o.key === 'table' ? { ...o, default: 'my_table' } : o)),
    { key: 'header', label: 'CSV input: first row has column names', type: 'toggle', default: true },
  ],
  monospace: true,
  output: { label: 'SQL', filename: 'data.sql', type: 'application/sql' },
  async run(input, options) {
    const read = await readRows(input, { header: options.header !== false })
    if (read.error) return { error: read.error }
    if (!read.rows.length) return { error: 'There are column names but no rows to insert.' }
    const tracker = columnTracker()
    for (const row of read.rows) tracker.add(row.slice(0, read.header.length), read.fromJson)
    const names = sqlColumnNames(read.header, options.names)
    const table = String(options.table ?? '').trim() || 'my_table'
    let sql = ''
    const writer = sqlWriter({ table, names, columns: tracker.columns, dialect: options.dialect, options, fromJson: read.fromJson, write: t => { sql += t } })
    writer.start()
    for (const row of read.rows) writer.add(row)
    const rows = writer.finish()
    return {
      output: sql,
      stats: [{ label: 'Rows', value: count(rows) }, { label: 'Columns', value: count(names.length) }, { label: 'Read as', value: read.fromJson ? 'JSON' : 'CSV' }],
      note: [
        read.picked ? `Used the list under “${read.picked}”.` : '',
        read.unsafe ? unsafeNote(read.unsafe) : '',
        read.fromJson && read.rows.some(r => r.some(v => v !== null && typeof v === 'object')) ? 'Nested objects and lists are stored as JSON text.' : '',
      ].filter(Boolean).join(' '),
    }
  },
}

export const sqlInsertGenerator = preset(jsonToSql, {
  defaults: { create: false },
  input: {
    label: 'Rows (CSV with a header row, or JSON)',
    placeholder: 'Paste CSV or JSON rows…',
    sample: 'id,product,price,in_stock\n1,Desk lamp,24.99,true\n2,"Chair, oak",89,false\n3,Notebook,3.5,true\n',
    accept: '.csv,.tsv,.json,.jsonl,.txt,text/csv,application/json',
  },
})
