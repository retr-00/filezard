// CSV inspectors (FileTool specs): a column profiler and a structure validator.
// Both read the file in one streaming pass and keep only per-column summaries,
// so large files do not need to fit in memory as rows.
import { formatNumber } from '../util.js'
import {
  CSV_ACCEPT, delimiterOption, headerOption, scanCsv, firstFile, createOutput, csvLine, valueType, mergeTypes,
  delimiterName, outputName, joinNotes, readingNotes, formatBytes,
} from './csv-core.js'

const count = n => formatNumber(n, 0)
const plural = (n, one, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`
const percent = (part, whole) => (whole ? `${formatNumber((part / whole) * 100, 1)}%` : '0%')
const ROW_NOTE = 'Row numbers count the column names as row 1, as a spreadsheet does.'

// ── Column profiler ────────────────────────────────────────────────────────

const SAMPLE_CAP = 50000
const DISTINCT_CAP = 10000

const TYPE_LABELS = {
  integer: 'Whole number', bigint: 'Large whole number', decimal: 'Decimal number', boolean: 'True/false',
  date: 'Date', datetime: 'Date and time', text: 'Text',
}
const NUMERIC = new Set(['integer', 'bigint', 'decimal'])

/** A fresh accumulator for one column. random() is used only to sample values for the median of very long columns. */
export function columnProfile(random = Math.random) {
  return {
    filled: 0, empty: 0, type: undefined, numbers: 0, mean: 0, m2: 0, sum: 0, min: Infinity, max: -Infinity,
    sample: [], minLength: Infinity, maxLength: 0, minDate: null, maxDate: null, trues: 0, freq: new Map(), capped: false,
    add(value) {
      const t = value.trim()
      if (t === '') { this.empty++; return }
      this.filled++
      const type = valueType(t)
      this.type = mergeTypes(this.type, type)
      if (t.length < this.minLength) this.minLength = t.length
      if (t.length > this.maxLength) this.maxLength = t.length
      if (NUMERIC.has(type)) {
        const x = Number(t)
        this.numbers++
        const delta = x - this.mean
        this.mean += delta / this.numbers
        this.m2 += delta * (x - this.mean)
        this.sum += x
        if (x < this.min) this.min = x
        if (x > this.max) this.max = x
        if (this.sample.length < SAMPLE_CAP) this.sample.push(x)
        else {
          const j = Math.floor(random() * this.numbers)
          if (j < SAMPLE_CAP) this.sample[j] = x
        }
      } else if (type === 'date' || type === 'datetime') {
        if (this.minDate === null || t < this.minDate) this.minDate = t
        if (this.maxDate === null || t > this.maxDate) this.maxDate = t
      } else if (type === 'boolean' && t.toLowerCase() === 'true') this.trues++
      if (this.freq.has(t)) this.freq.set(t, this.freq.get(t) + 1)
      else if (this.freq.size < DISTINCT_CAP) this.freq.set(t, 1)
      else this.capped = true
    },
  }
}

function median(values) {
  if (!values.length) return NaN
  const sorted = Float64Array.from(values).sort()
  const mid = sorted.length >> 1
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

const short = (text, n = 30) => (text.length > n ? `${text.slice(0, n - 1)}…` : text)

/** A readable summary of one column (strings for the table, numbers for the CSV report). */
export function summarizeColumn(name, p, { top = 3 } = {}) {
  const type = p.type === undefined ? 'empty' : p.type
  const isNumber = NUMERIC.has(type)
  const mostlyNumbers = type === 'text' && p.numbers / Math.max(1, p.filled) >= 0.8
  const exactMedian = p.numbers <= SAMPLE_CAP
  const med = isNumber ? median(p.sample) : NaN
  const sd = p.numbers > 1 ? Math.sqrt(p.m2 / (p.numbers - 1)) : NaN
  const ranked = [...p.freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, top).filter(([, n]) => n > 1)
  let min = '—'
  let max = '—'
  let average = '—'
  if (isNumber) { min = formatNumber(p.min, 4); max = formatNumber(p.max, 4); average = formatNumber(p.mean, 4) } else if (type === 'date' || type === 'datetime') { min = p.minDate; max = p.maxDate } else if (type === 'boolean') average = `${formatNumber((p.trues / p.filled) * 100, 1)}% true`
  else if (p.filled) { min = plural(p.minLength, 'char'); max = plural(p.maxLength, 'char') }
  return {
    cells: [
      name,
      type === 'empty' ? 'Empty' : mostlyNumbers ? 'Mixed (mostly numbers)' : TYPE_LABELS[type],
      count(p.filled),
      count(p.empty),
      `${count(p.freq.size)}${p.capped ? '+' : ''}`,
      min,
      max,
      average,
      isNumber ? `${exactMedian ? '' : '≈ '}${formatNumber(med, 4)}` : '—',
      ranked.length ? ranked.map(([v, n]) => `${short(v)} (${count(n)})`).join('; ') : '—',
    ],
    report: [
      name, type, p.filled, p.empty, p.freq.size + (p.capped ? '+' : ''),
      isNumber ? p.min : (type === 'date' || type === 'datetime') ? p.minDate : '',
      isNumber ? p.max : (type === 'date' || type === 'datetime') ? p.maxDate : '',
      isNumber ? round(p.mean) : '', isNumber ? round(med) : '', isNumber && !Number.isNaN(sd) ? round(sd) : '', isNumber ? round(p.sum) : '',
      ranked.map(([v, n]) => `${v} (${n})`).join('; '),
    ],
    sampled: isNumber && !exactMedian,
  }
}

const round = n => (Number.isFinite(n) ? Math.round(n * 1e6) / 1e6 : '')

export const csvAnalyzer = {
  accept: CSV_ACCEPT,
  dropLabel: 'Drop a CSV or TSV file to analyze',
  actionLabel: 'Analyze',
  auto: true,
  options: [
    delimiterOption,
    headerOption,
    { key: 'top', label: 'Most common values to list', type: 'number', default: 3, min: 0, max: 10, step: 1 },
  ],
  async run(files, options, { progress } = {}) {
    const { file, error } = firstFile(files)
    if (error) return { error }
    let names = []
    const profiles = []
    let rows = 0
    const info = await scanCsv(file, options, { progress, share: 0.95, label: 'Reading and measuring' }, {
      header(fields) { names = [...fields] },
      row(fields) {
        rows++
        const width = Math.max(fields.length, names.length)
        for (let c = 0; c < width; c++) (profiles[c] ||= columnProfile()).add(fields[c] ?? '')
      },
    })
    if (!rows) return { error: info.rows ? 'The file has column names but no rows of data.' : 'The file is empty.' }
    while (names.length < profiles.length) names.push(`Column ${names.length + 1}`)
    const top = Number.isFinite(options.top) ? options.top : 3
    const summaries = profiles.map((p, c) => summarizeColumn(names[c], p, { top }))
    const emptyCells = profiles.reduce((sum, p) => sum + p.empty, 0)
    const report = createOutput()
    const headerRow = ['column', 'type', 'filled', 'empty', 'distinct', 'min', 'max', 'mean', 'median', 'std_dev', 'sum', 'most_common']
    report.write(`${csvLine(headerRow)}\n`)
    for (const s of summaries) report.write(`${csvLine(s.report)}\n`)
    progress?.(1, 'Done')
    const numberColumns = summaries.filter(s => NUMERIC.has(s.report[1])).length
    return {
      stats: [
        { label: 'Rows', value: count(rows) },
        { label: 'Columns', value: count(names.length) },
        { label: 'Number columns', value: count(numberColumns) },
        { label: 'Empty cells', value: `${count(emptyCells)} (${percent(emptyCells, rows * names.length)})` },
        { label: 'Delimiter', value: delimiterName(info.delimiter) },
        { label: 'File size', value: formatBytes(info.bytes) },
      ],
      table: {
        columns: ['Column', 'Type', 'Filled', 'Empty', 'Distinct', 'Min', 'Max', 'Average', 'Median', 'Most common'],
        rows: summaries.map(s => s.cells),
      },
      outputs: [{ name: outputName(file.name, { suffix: '-profile', ext: '.csv' }), data: report.blob('text/csv'), type: 'text/csv' }],
      note: joinNotes(
        readingNotes(info),
        summaries.some(s => s.sampled) ? `Medians marked ≈ are estimated from a random sample of ${count(SAMPLE_CAP)} values; the other figures use every value.` : '',
        profiles.some(p => p.capped) ? `Distinct counts stop at ${count(DISTINCT_CAP)} (shown with +).` : '',
        'Spaces around values are ignored.',
      ),
    }
  },
}

// ── Validator ──────────────────────────────────────────────────────────────

const MAX_LISTED = 500

/** Counts line breaks that end rows (outside quoted values), across chunks. */
export function lineEndingCounter() {
  let quoted = false
  let pendingCR = false
  const counts = { crlf: 0, lf: 0, cr: 0 }
  return {
    counts,
    feed(text) {
      for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i)
        if (pendingCR) {
          pendingCR = false
          if (c === 10) { counts.crlf++; continue }
          counts.cr++
        }
        if (c === 34) quoted = !quoted
        else if (!quoted) {
          if (c === 13) pendingCR = true
          else if (c === 10) counts.lf++
        }
      }
    },
    finish() {
      if (pendingCR) { counts.cr++; pendingCR = false }
      return counts
    },
  }
}

export function describeLineEndings({ crlf, lf, cr }) {
  const kinds = [[crlf, 'Windows (CRLF)'], [lf, 'Unix (LF)'], [cr, 'old Mac (CR)']].filter(([n]) => n > 0)
  if (!kinds.length) return 'None (one line)'
  if (kinds.length === 1) return kinds[0][1]
  return 'Mixed'
}

export const csvValidator = {
  accept: CSV_ACCEPT,
  dropLabel: 'Drop a CSV or TSV file to check',
  actionLabel: 'Check file',
  auto: true,
  options: [
    delimiterOption,
    headerOption,
    { key: 'expected', label: 'Expected number of columns', type: 'number', default: '', min: 1, step: 1, help: 'Leave empty to use the first row.' },
    { key: 'spaces', label: 'Warn about spaces around values', type: 'toggle', default: true },
  ],
  async run(files, options, { progress } = {}) {
    const { file, error } = firstFile(files)
    if (error) return { error }
    if (!file.size) return { error: 'The file is empty.' }
    const issues = []
    let errors = 0
    let warnings = 0
    // weight: how many problems one listed line stands for (a summary line can stand for many).
    const add = (level, row, text, weight = 1) => {
      if (level === 'Error') errors += weight
      else warnings += weight
      if (issues.length < MAX_LISTED) issues.push([level, row === null ? '—' : count(row), text])
    }
    const endings = lineEndingCounter()
    let expected = Number.isFinite(options.expected) && options.expected >= 1 ? Math.floor(options.expected) : 0
    let header = []
    let rows = 0
    let wide = 0
    let narrow = 0
    let blank = 0
    let spaced = 0
    let pendingBlank = []

    const info = await scanCsv(file, options, { progress, share: 0.95, label: 'Checking rows' }, {
      skipEmptyLines: false,
      onText: text => endings.feed(text),
      header(fields, { hasHeader }) {
        if (!expected) expected = fields.length
        if (!hasHeader) return
        header = fields
        const seen = new Map()
        fields.forEach((name, i) => {
          const key = name.trim().toLowerCase()
          if (!key) add('Warning', 1, `Column ${i + 1} has no name.`)
          else if (seen.has(key)) add('Warning', 1, `The name “${name.trim()}” is used by columns ${seen.get(key) + 1} and ${i + 1}.`)
          else seen.set(key, i)
        })
        if (fields.length !== expected) add('Error', 1, `The header has ${plural(fields.length, 'name')}; expected ${count(expected)}.`)
      },
      row(fields, rowNumber) {
        if (fields.length === 1 && fields[0].trim() === '') {
          pendingBlank.push(rowNumber)
          return
        }
        // Blank lines followed by more data are worth a warning; trailing ones are not.
        for (const r of pendingBlank) { blank++; add('Warning', r, 'This row is blank.') }
        pendingBlank = []
        rows++
        if (fields.length > expected) { wide++; add('Error', rowNumber, `This row has ${plural(fields.length, 'value')}; expected ${count(expected)}.`) } else if (fields.length < expected) { narrow++; add('Error', rowNumber, `This row has ${plural(fields.length, 'value')}; expected ${count(expected)}.`) }
        if (options.spaces) {
          const c = fields.findIndex(v => v !== v.trim() && v.trim() !== '')
          if (c !== -1 && ++spaced <= 50) add('Warning', rowNumber, `The value in ${header[c] ? `“${header[c]}”` : `column ${c + 1}`} starts or ends with spaces.`)
        }
      },
    })
    for (const e of info.errors) {
      const text = e.code === 'MissingQuotes'
        ? 'A quoted value starts here but its closing quote is missing, so the rest of the file became part of that value.'
        : e.code === 'InvalidQuotes' ? 'There is text right after a closing quote; quotes inside a value must be doubled ("").' : e.message
      add('Error', e.row, text)
    }
    if (info.errorCount > info.errors.length) errors += info.errorCount - info.errors.length
    const ends = endings.finish()
    const style = describeLineEndings(ends)
    if (style === 'Mixed') add('Warning', null, `The file mixes line endings (${count(ends.crlf)} CRLF, ${count(ends.lf)} LF, ${count(ends.cr)} CR). Most programs cope, but some read it as one long line.`)
    if (info.encoding === 'windows-1252') add('Warning', null, 'The file is not UTF-8; it was read as Windows-1252 (Western European). Save it as UTF-8 to be safe.')
    if (info.replaced) add('Warning', null, `${plural(info.replaced, 'character')} could not be decoded.`)
    if (options.delimiter === 'auto' && !info.detected && expected <= 1) add('Warning', null, 'No delimiter was found, so every row is a single value. If that is wrong, choose the delimiter above.')
    if (spaced > 50) add('Warning', null, `${plural(spaced - 50, 'more row')} ${spaced - 50 === 1 ? 'has' : 'have'} values with spaces at the start or end.`, spaced - 50)
    progress?.(1, 'Done')

    issues.sort((a, b) => (a[1] === '—') - (b[1] === '—') || Number(String(a[1]).replace(/,/g, '')) - Number(String(b[1]).replace(/,/g, '')))
    const ok = !errors && !warnings
    const report = createOutput()
    report.write(`${csvLine(['type', 'row', 'problem'])}\n`)
    for (const [level, row, text] of issues) report.write(`${csvLine([level, row.replace(/,/g, ''), text])}\n`)
    return {
      stats: [
        { label: 'Rows of data', value: count(rows) },
        { label: 'Columns', value: count(expected) },
        { label: 'Errors', value: count(errors) },
        { label: 'Warnings', value: count(warnings) },
        { label: 'Delimiter', value: delimiterName(info.delimiter) },
        { label: 'Line endings', value: style },
        { label: 'Encoding', value: `${info.encoding === 'windows-1252' ? 'Windows-1252' : info.encoding.toUpperCase()}${info.bom ? ' with BOM' : ''}` },
      ],
      table: issues.length ? { columns: ['Type', 'Row', 'Problem'], rows: issues } : undefined,
      outputs: issues.length ? [{ name: outputName(file.name, { suffix: '-problems', ext: '.csv' }), data: report.blob('text/csv'), type: 'text/csv' }] : undefined,
      note: ok
        ? `No problems found: every row has ${plural(expected, 'value')} and every quote is closed.`
        : joinNotes(
          `Found ${plural(errors, 'error')} and ${plural(warnings, 'warning')}.`,
          wide || narrow ? `${plural(wide + narrow, 'row')} ${wide + narrow === 1 ? 'has' : 'have'} the wrong number of values.` : '',
          blank ? `${plural(blank, 'blank row')} ${blank === 1 ? 'sits' : 'sit'} between rows of data.` : '',
          errors + warnings > issues.length ? `The table lists the first ${count(issues.length)}.` : '',
          ROW_NOTE,
        ),
    }
  },
}

export { readingNotes }
