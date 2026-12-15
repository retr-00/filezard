// CSV clean-up tools (FileTool specs): cleaner, duplicate remover, missing
// values, split column, merge columns, sort and filter. All of them stream the
// file with scanCsv(); the ones that need every row before writing (sorting,
// "keep the last copy", filling with a column average…) hold the rows in memory.
import { formatNumber } from '../util.js'
import {
  CSV_ACCEPT, delimiterOption, headerOption, outDelimiterOption, lineEndingOption, bomOption,
  scanCsv, firstFile, createOutput, csvLine, lineEndingFor, outDelimiterFor, uniqueNames, resolveColumns,
  splitList, valueType, outputName, previewParts, joinNotes, readingNotes, isBlankRow, cooperative,
} from './csv-core.js'

const count = n => formatNumber(n, 0)
const percent = (part, whole) => (whole ? `${formatNumber((part / whole) * 100, 1)}%` : '0%')
const plural = (n, one, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`
const ROW_NOTE = 'Row numbers count the column names as row 1, as a spreadsheet does.'

/** Writes CSV rows with the file's own delimiter and line ending unless options choose others. */
function csvWriter(options = {}) {
  const out = createOutput()
  let delimiter = ','
  let eol = '\n'
  let rows = 0
  if (options.bom) out.write('\uFEFF')
  return {
    out,
    start(info) {
      delimiter = outDelimiterFor(options.outDelimiter ?? 'same', info.delimiter)
      eol = lineEndingFor(options.lineEnding ?? 'same', info.linebreak)
    },
    write(fields) {
      out.write(csvLine(fields, { delimiter, quoting: options.quoting || 'minimal' }) + eol)
      rows++
    },
    get rows() { return rows },
    get delimiter() { return delimiter },
  }
}

function csvResult(file, writer, { suffix, stats, table, notes = [] }) {
  const preview = previewParts(writer.out, 'file')
  const tab = writer.delimiter === '\t'
  const type = tab ? 'text/tab-separated-values' : 'text/csv'
  return {
    outputs: [{ name: outputName(file.name, { suffix, ext: tab ? '.tsv' : undefined }), data: writer.out.blob(type), type }],
    stats,
    table,
    text: preview.text,
    textLabel: preview.textLabel,
    note: joinNotes(notes, preview.previewNote),
  }
}

/** Shows a list of row numbers: "4, 9, 12 and 3 more". */
function rowList(rows, total) {
  if (!rows.length) return '—'
  const more = total - rows.length
  return rows.map(count).join(', ') + (more > 0 ? ` and ${count(more)} more` : '')
}

// ── Cleaner ────────────────────────────────────────────────────────────────

const INVISIBLE = /[\u00AD\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g
const ODD_SPACES = /[\u00A0\u2007\u202F\u3000]/g

/** snake_case for a column name, keeping letters of any alphabet. */
export function snakeName(name) {
  return String(name)
    .normalize('NFKD')
    .replace(/[\u0300-\u036F]/g, '')
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1_$2')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '_')
    .replace(/^_+|_+$/g, '')
}

/** Cleans one value with the cleaner's options. */
export function cleanValue(value, { invisible = true, lineBreaks = false, collapse = false, trim = true } = {}) {
  let v = value
  if (invisible) v = v.replace(INVISIBLE, '').replace(ODD_SPACES, ' ')
  if (lineBreaks) v = v.replace(/[ \t]*\n[ \t]*/g, ' ')
  if (collapse) v = v.replace(/[ \t]{2,}/g, ' ')
  if (trim) v = v.trim()
  return v
}

/** Column names after the "Column names" choice. */
export function cleanHeader(fields, style, valueOptions) {
  if (style === 'keep') return fields
  const base = fields.map(f => cleanValue(f, { ...valueOptions, trim: true }))
  if (style === 'snake') return uniqueNames(base.map(snakeName)).names
  if (style === 'lower') return uniqueNames(base.map(f => f.toLowerCase())).names
  return uniqueNames(base).names
}

export const csvCleaner = {
  accept: CSV_ACCEPT,
  dropLabel: 'Drop a CSV or TSV file to clean',
  actionLabel: 'Clean file',
  options: [
    delimiterOption,
    headerOption,
    { key: 'trim', label: 'Trim spaces around values', type: 'toggle', default: true },
    { key: 'collapse', label: 'Squeeze repeated spaces inside values', type: 'toggle', default: false },
    { key: 'lineBreaks', label: 'Replace line breaks inside values with a space', type: 'toggle', default: false },
    { key: 'invisible', label: 'Remove invisible characters (zero-width spaces, soft hyphens)', type: 'toggle', default: true, help: 'Non-breaking spaces become ordinary spaces.' },
    { key: 'emptyRows', label: 'Remove empty rows', type: 'toggle', default: true },
    { key: 'emptyColumns', label: 'Remove empty columns', type: 'toggle', default: false },
    { key: 'padRows', label: 'Give every row the same number of values', type: 'toggle', default: true, help: 'Short rows get empty values; empty values past the last column are dropped.' },
    { key: 'dedupe', label: 'Remove duplicate rows', type: 'toggle', default: false },
    {
      key: 'headers', label: 'Column names', type: 'select', default: 'tidy', show: v => v.header,
      choices: [
        { value: 'tidy', label: 'Tidy (trim, name blanks, number repeats)' },
        { value: 'snake', label: 'snake_case' },
        { value: 'lower', label: 'lowercase' },
        { value: 'keep', label: 'Leave as they are' },
      ],
    },
    outDelimiterOption,
    lineEndingOption,
    bomOption,
  ],
  async run(files, options, { progress } = {}) {
    const { file, error } = firstFile(files)
    if (error) return { error }
    const writer = csvWriter(options)
    const valueOptions = { invisible: options.invisible, lineBreaks: options.lineBreaks, collapse: options.collapse, trim: options.trim }
    const buffer = options.emptyColumns ? [] : null
    const seen = options.dedupe ? new Set() : null
    let header = null
    let width = 0
    let changed = 0
    let emptyRows = 0
    let duplicates = 0
    let padded = 0
    let long = 0
    let rowsIn = 0
    const filled = []

    const emit = fields => (buffer ? buffer.push(fields) : writer.write(fields))
    const info = await scanCsv(file, options, { progress, share: buffer ? 0.8 : 0.95 }, {
      start: found => writer.start(found),
      header(fields, { hasHeader }) {
        width = fields.length
        if (hasHeader) {
          header = cleanHeader(fields, options.headers, valueOptions)
          if (!buffer) writer.write(header)
        }
      },
      row(fields) {
        rowsIn++
        let row = fields.map(f => {
          const v = cleanValue(f, valueOptions)
          if (v !== f) changed++
          return v
        })
        if (options.emptyRows && row.every(v => v === '')) { emptyRows++; return }
        if (options.padRows) {
          if (row.length < width) { padded++; while (row.length < width) row.push('') } else if (row.length > width) {
            let end = row.length
            while (end > width && row[end - 1] === '') end--
            if (end < row.length) row = row.slice(0, end)
            if (row.length > width) long++
          }
        }
        if (seen) {
          let end = row.length
          while (end > 0 && row[end - 1] === '') end--
          const key = row.slice(0, end).join('\u0001')
          if (seen.has(key)) { duplicates++; return }
          seen.add(key)
        }
        row.forEach((v, c) => { if (v !== '') filled[c] = true })
        emit(row)
      },
    })

    let removedColumns = 0
    if (buffer) {
      progress?.(0.85, 'Removing empty columns')
      const columns = buffer.reduce((most, r) => Math.max(most, r.length), header?.length || 0)
      const keep = Array.from({ length: columns }, (_, c) => !!filled[c])
      removedColumns = keep.filter(k => !k).length
      const pick = row => row.filter((_, c) => keep[c] ?? true)
      if (header) writer.write(pick(header))
      const tick = cooperative()
      for (const row of buffer) { writer.write(pick(row)); await tick() }
    }

    progress?.(1, 'Done')
    const notes = [...readingNotes(info)]
    if (long) notes.push(`${plural(long, 'row')} still ${long === 1 ? 'has' : 'have'} more values than there are columns; ${long === 1 ? 'it was' : 'they were'} kept as ${long === 1 ? 'it is' : 'they are'}.`)
    return csvResult(file, writer, {
      suffix: '-clean',
      stats: [
        { label: 'Rows in', value: count(rowsIn) },
        { label: 'Rows out', value: count(writer.rows - (header ? 1 : 0)) },
        { label: 'Values changed', value: count(changed) },
        { label: 'Empty rows removed', value: count(emptyRows) },
        ...(options.dedupe ? [{ label: 'Duplicates removed', value: count(duplicates) }] : []),
        ...(options.emptyColumns ? [{ label: 'Empty columns removed', value: count(removedColumns) }] : []),
        ...(options.padRows ? [{ label: 'Short rows filled', value: count(padded) }] : []),
      ],
      notes,
    })
  },
}

// ── Duplicate rows ─────────────────────────────────────────────────────────

export const csvDuplicateRemover = {
  accept: CSV_ACCEPT,
  dropLabel: 'Drop a CSV or TSV file',
  actionLabel: 'Remove duplicates',
  options: [
    delimiterOption,
    headerOption,
    { key: 'columns', label: 'Compare only these columns', type: 'text', default: '', placeholder: 'All columns', help: 'Column names or numbers, separated by commas. Leave empty to compare whole rows.', wide: true },
    {
      key: 'keep', label: 'Keep', type: 'select', default: 'first',
      choices: [
        { value: 'first', label: 'The first copy of each row' },
        { value: 'last', label: 'The last copy of each row' },
        { value: 'unique', label: 'Only rows that have no copies' },
        { value: 'repeats', label: 'Only rows that have copies (to review them)' },
      ],
    },
    { key: 'ignoreCase', label: 'Ignore upper and lower case', type: 'toggle', default: false },
    { key: 'trim', label: 'Ignore spaces at the start and end of values', type: 'toggle', default: true },
  ],
  async run(files, options, { progress } = {}) {
    const { file, error } = firstFile(files)
    if (error) return { error }
    const writer = csvWriter()
    const mode = options.keep || 'first'
    const buffered = mode !== 'first' ? [] : null
    const groups = new Map()
    let indexes = null
    let failure = ''
    let header = null
    let rowsIn = 0

    const keyOf = fields => {
      const values = (indexes || fields.map((_, i) => i)).map(i => {
        let v = fields[i] ?? ''
        if (options.trim) v = v.trim()
        if (options.ignoreCase) v = v.toLocaleLowerCase()
        return v
      })
      if (!indexes) while (values.length && values[values.length - 1] === '') values.pop()
      return values.join('\u0001')
    }

    const info = await scanCsv(file, options, { progress, share: buffered ? 0.8 : 0.95 }, {
      start: found => writer.start(found),
      header(fields, { hasHeader }) {
        if (options.columns?.trim()) {
          const found = resolveColumns(options.columns, fields)
          if (found.error) { failure = found.error; return }
          indexes = found.indexes
        }
        if (hasHeader) {
          header = fields
          writer.write(fields)
        }
      },
      row(fields, rowNumber) {
        if (failure) return false
        rowsIn++
        const key = keyOf(fields)
        const group = groups.get(key)
        if (group) group.count++
        else groups.set(key, { count: 1, first: rowNumber })
        if (buffered) buffered.push({ fields, key })
        else if (!group) writer.write(fields)
      },
    })
    if (failure) return { error: failure }

    if (buffered) {
      progress?.(0.85, 'Writing the result')
      const tick = cooperative()
      const remaining = new Map()
      if (mode === 'last') for (const [key, g] of groups) remaining.set(key, g.count)
      for (const { fields, key } of buffered) {
        const total = groups.get(key).count
        let keep
        if (mode === 'last') {
          const left = remaining.get(key) - 1
          remaining.set(key, left)
          keep = left === 0
        } else if (mode === 'unique') keep = total === 1
        else keep = total > 1
        if (keep) writer.write(fields)
        await tick()
      }
    }

    const repeated = []
    for (const [key, g] of groups) if (g.count > 1) repeated.push({ ...g, key })
    repeated.sort((a, b) => b.count - a.count || a.first - b.first)
    const copies = repeated.reduce((sum, g) => sum + g.count - 1, 0)
    const shown = repeated.slice(0, 20)
    // The key holds the compared values as they were compared (trimmed, lowercased when case is ignored).
    const describe = key => {
      const text = key.split('\u0001').join(' | ')
      return text.length > 80 ? `${text.slice(0, 79)}…` : text
    }
    progress?.(1, 'Done')
    return csvResult(file, writer, {
      suffix: mode === 'repeats' ? '-duplicates' : '-unique',
      stats: [
        { label: 'Rows checked', value: count(rowsIn) },
        { label: 'Extra copies', value: count(copies) },
        { label: 'Rows that repeat', value: count(repeated.length) },
        { label: 'Rows in result', value: count(writer.rows - (header ? 1 : 0)) },
      ],
      table: shown.length ? {
        columns: ['Copies', 'First row', indexes ? 'Compared values' : 'Values'],
        rows: shown.map(g => [count(g.count), count(g.first), describe(g.key)]),
      } : undefined,
      notes: [
        ...readingNotes(info),
        copies ? (repeated.length > shown.length ? `The table lists the ${shown.length} most repeated rows. ${ROW_NOTE}` : ROW_NOTE) : 'No duplicate rows were found.',
      ],
    })
  },
}

// ── Missing values ─────────────────────────────────────────────────────────

const DEFAULT_MARKERS = 'NA, N/A, null, NaN, none, -'

function numericValue(text) {
  const type = valueType(text)
  return type === 'integer' || type === 'decimal' ? Number(text.trim()) : null
}

/** Median of a sorted copy. */
function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

const fillNumber = n => String(Math.round(n * 1e6) / 1e6)

export const csvMissingValues = {
  accept: CSV_ACCEPT,
  dropLabel: 'Drop a CSV or TSV file',
  actionLabel: 'Check for missing values',
  auto: true,
  options: [
    delimiterOption,
    headerOption,
    { key: 'markers', label: 'Also count these as missing', type: 'text', default: DEFAULT_MARKERS, help: 'Separated by commas; not case-sensitive. Empty cells always count.', wide: true },
    {
      key: 'action', label: 'Then', type: 'select', default: 'report',
      choices: [
        { value: 'report', label: 'Only report the gaps' },
        { value: 'drop', label: 'Remove rows with a missing value' },
        { value: 'fill', label: 'Fill gaps with a value' },
        { value: 'previous', label: 'Fill gaps with the value above' },
        { value: 'mean', label: 'Fill number columns with their average' },
        { value: 'median', label: 'Fill number columns with their median' },
        { value: 'mode', label: 'Fill gaps with the most common value' },
        { value: 'clear', label: 'Make every gap an empty cell' },
      ],
    },
    { key: 'fillValue', label: 'Fill with', type: 'text', default: '', placeholder: 'e.g. 0 or Unknown', show: v => v.action === 'fill' },
    { key: 'columns', label: 'Only check these columns', type: 'text', default: '', placeholder: 'All columns', help: 'Column names or numbers, separated by commas.', wide: true },
  ],
  async run(files, options, { progress } = {}) {
    const { file, error } = firstFile(files)
    if (error) return { error }
    const action = options.action || 'report'
    if (action === 'fill' && options.fillValue === '') return { error: 'Type the value to fill the gaps with.' }
    const markers = new Set(splitList(options.markers ?? DEFAULT_MARKERS).map(m => m.toLowerCase()))
    const isMissing = v => v.trim() === '' || markers.has(v.trim().toLowerCase())
    const writer = csvWriter()
    const needsStats = action === 'mean' || action === 'median' || action === 'mode'
    const buffered = needsStats ? [] : null
    let names = []
    let checked = null
    let failure = ''
    let width = 0
    let rowsIn = 0
    let rowsWithGaps = 0
    let missingTotal = 0
    let dropped = 0
    let unfilled = 0
    const perColumn = []
    const previous = []
    const numbers = []
    const notNumeric = []
    const frequencies = []

    const info = await scanCsv(file, options, { progress, share: buffered ? 0.8 : 0.95 }, {
      start: found => writer.start(found),
      header(fields, { hasHeader }) {
        names = [...fields]
        width = fields.length
        if (options.columns?.trim()) {
          const found = resolveColumns(options.columns, fields)
          if (found.error) { failure = found.error; return }
          checked = found.indexes
        }
        if (hasHeader && action !== 'report') writer.write(fields)
      },
      row(fields, rowNumber) {
        if (failure) return false
        rowsIn++
        const row = fields.length < width ? [...fields, ...Array(width - fields.length).fill('')] : [...fields]
        const columns = checked || row.map((_, i) => i)
        let gaps = 0
        for (const c of columns) {
          const value = row[c] ?? ''
          const stat = (perColumn[c] ||= { missing: 0, rows: [] })
          if (isMissing(value)) {
            gaps++
            stat.missing++
            if (stat.rows.length < 5) stat.rows.push(rowNumber)
            if (action === 'fill') row[c] = options.fillValue
            else if (action === 'clear') row[c] = ''
            else if (action === 'previous') {
              if (previous[c] !== undefined) row[c] = previous[c]
              else unfilled++
            }
          } else {
            previous[c] = value
            if (needsStats) {
              if (action === 'mode') {
                const freq = (frequencies[c] ||= new Map())
                if (freq.size < 100000 || freq.has(value)) freq.set(value, (freq.get(value) || 0) + 1)
              } else {
                const n = numericValue(value)
                if (n === null) notNumeric[c] = true
                else (numbers[c] ||= []).push(n)
              }
            }
          }
        }
        missingTotal += gaps
        if (gaps) rowsWithGaps++
        if (action === 'report') return
        if (action === 'drop' && gaps) { dropped++; return }
        if (buffered) buffered.push(row)
        else writer.write(row)
      },
    })
    if (failure) return { error: failure }

    const columns = checked || Array.from({ length: Math.max(width, perColumn.length) }, (_, i) => i)
    const skipped = []
    if (buffered) {
      progress?.(0.85, 'Filling gaps')
      const fill = []
      for (const c of columns) {
        if (action === 'mode') {
          let best = null
          let most = 0
          for (const [value, n] of frequencies[c] || []) if (n > most) { best = value; most = n }
          fill[c] = best
        } else if (notNumeric[c] || !numbers[c]?.length) {
          fill[c] = null
          if (perColumn[c]?.missing) skipped.push(names[c] ?? `Column ${c + 1}`)
        } else {
          const values = numbers[c]
          fill[c] = fillNumber(action === 'mean' ? values.reduce((s, n) => s + n, 0) / values.length : median(values))
        }
      }
      const tick = cooperative()
      for (const row of buffered) {
        for (const c of columns) {
          if (fill[c] !== null && fill[c] !== undefined && isMissing(row[c] ?? '')) row[c] = fill[c]
          else if (isMissing(row[c] ?? '') && fill[c] === null && action === 'mode') unfilled++
        }
        writer.write(row)
        await tick()
      }
    }

    progress?.(1, 'Done')
    const cells = rowsIn * columns.length
    const table = {
      columns: ['Column', 'Missing', 'Share', 'First rows with a gap'],
      rows: columns.map(c => {
        const stat = perColumn[c] || { missing: 0, rows: [] }
        return [names[c] ?? `Column ${c + 1}`, count(stat.missing), percent(stat.missing, rowsIn), rowList(stat.rows, stat.missing)]
      }),
    }
    const stats = [
      { label: 'Rows', value: count(rowsIn) },
      { label: 'Missing values', value: `${count(missingTotal)} (${percent(missingTotal, cells)})` },
      { label: 'Rows with a gap', value: count(rowsWithGaps) },
      { label: 'Complete rows', value: count(rowsIn - rowsWithGaps) },
    ]
    const notes = [
      ...readingNotes(info),
      missingTotal ? ROW_NOTE : 'No missing values were found.',
      action === 'drop' && dropped ? `${plural(dropped, 'row')} with gaps ${dropped === 1 ? 'was' : 'were'} removed.` : '',
      unfilled ? `${plural(unfilled, 'gap')} had no value to copy and ${unfilled === 1 ? 'was' : 'were'} left as ${unfilled === 1 ? 'it is' : 'they are'}.` : '',
      skipped.length ? `Not filled, because they are not number columns: ${skipped.slice(0, 10).join(', ')}${skipped.length > 10 ? '…' : ''}.` : '',
    ]
    if (action === 'report') return { stats, table, note: joinNotes(notes) }
    return csvResult(file, writer, { suffix: action === 'drop' ? '-complete' : '-filled', stats, table, notes })
  },
}

// ── Split a column ─────────────────────────────────────────────────────────

const SEPARATORS = {
  space: { label: 'Spaces', value: ' ' },
  comma: { label: 'Comma (,)', value: ',' },
  semicolon: { label: 'Semicolon (;)', value: ';' },
  dash: { label: 'Hyphen (-)', value: '-' },
  slash: { label: 'Slash (/)', value: '/' },
  pipe: { label: 'Pipe (|)', value: '|' },
  underscore: { label: 'Underscore (_)', value: '_' },
  at: { label: 'At sign (@), for emails', value: '@' },
}

/**
 * Splits text on a separator into at most `limit` parts (the rest stays in the last part).
 * The separator ' ' splits on runs of spaces and ignores spaces at the ends.
 */
export function splitValue(text, separator, limit = Infinity, trim = true) {
  const source = separator === ' ' ? text.trim() : text
  if (source === '') return ['']
  const parts = []
  let start = 0
  if (separator === ' ') {
    const re = /\s+/g
    let m
    while (parts.length < limit - 1 && (m = re.exec(source))) {
      parts.push(source.slice(start, m.index))
      start = m.index + m[0].length
    }
  } else if (separator) {
    let i
    while (parts.length < limit - 1 && (i = source.indexOf(separator, start)) !== -1) {
      parts.push(source.slice(start, i))
      start = i + separator.length
    }
  }
  parts.push(source.slice(start))
  return trim ? parts.map(p => p.trim()) : parts
}

export const csvSplitColumn = {
  accept: CSV_ACCEPT,
  dropLabel: 'Drop a CSV or TSV file',
  actionLabel: 'Split column',
  options: [
    delimiterOption,
    headerOption,
    { key: 'column', label: 'Column to split', type: 'text', default: '', placeholder: 'Name or number, e.g. Full Name or 2' },
    {
      key: 'separator', label: 'Split at', type: 'select', default: 'space',
      choices: [...Object.entries(SEPARATORS).map(([value, s]) => ({ value, label: s.label })), { value: 'custom', label: 'Other text…' }],
    },
    { key: 'custom', label: 'Split at this text', type: 'text', default: '', show: v => v.separator === 'custom' },
    { key: 'parts', label: 'Split into at most', type: 'number', default: '', min: 2, max: 100, step: 1, unit: 'parts', help: 'Leave empty for as many as needed. The rest stays in the last part.' },
    { key: 'names', label: 'Names for the new columns', type: 'text', default: '', placeholder: 'e.g. First Name, Last Name', wide: true },
    { key: 'keep', label: 'Keep the original column', type: 'toggle', default: false },
    { key: 'trim', label: 'Trim spaces around the parts', type: 'toggle', default: true },
  ],
  async run(files, options, { progress } = {}) {
    const { file, error } = firstFile(files)
    if (error) return { error }
    if (!String(options.column ?? '').trim()) return { error: 'Type the name or number of the column to split.' }
    const separator = options.separator === 'custom' ? options.custom : SEPARATORS[options.separator]?.value ?? ' '
    if (!separator) return { error: 'Type the text to split at.' }
    const limit = Number.isFinite(options.parts) && options.parts >= 2 ? Math.floor(options.parts) : Infinity
    const writer = csvWriter()
    const rows = []
    let index = -1
    let header = null
    let failure = ''
    let widest = 1
    let rowsIn = 0

    const info = await scanCsv(file, options, { progress, share: 0.8 }, {
      start: found => writer.start(found),
      header(fields, { hasHeader }) {
        const found = resolveColumns(options.column, fields)
        if (found.error) { failure = found.error; return }
        if (found.indexes.length !== 1) { failure = 'Choose one column to split.'; return }
        index = found.indexes[0]
        if (hasHeader) header = fields
      },
      row(fields) {
        if (failure) return false
        rowsIn++
        const parts = splitValue(fields[index] ?? '', separator, limit, options.trim)
        if (parts.length > widest) widest = parts.length
        rows.push({ fields, parts })
      },
    })
    if (failure) return { error: failure }

    const width = limit === Infinity ? widest : limit
    const given = splitList(options.names)
    const base = header ? header[index] : `Column ${index + 1}`
    const newNames = Array.from({ length: width }, (_, i) => given[i] || `${base} ${i + 1}`)
    const assemble = (fields, parts) => {
      const before = fields.slice(0, index)
      while (before.length < index) before.push('')
      return [...before, ...(options.keep ? [fields[index] ?? ''] : []), ...parts, ...fields.slice(index + 1)]
    }
    if (header) writer.write(assemble(header, newNames))
    progress?.(0.85, 'Writing the result')
    const tick = cooperative()
    for (const { fields, parts } of rows) {
      while (parts.length < width) parts.push('')
      writer.write(assemble(fields, parts))
      await tick()
    }
    progress?.(1, 'Done')
    return csvResult(file, writer, {
      suffix: '-split',
      stats: [
        { label: 'Rows', value: count(rowsIn) },
        { label: 'New columns', value: count(width) },
        { label: 'Split column', value: base },
      ],
      notes: [...readingNotes(info), given.length > width ? `Only ${width} names were needed; the rest were ignored.` : ''],
    })
  },
}

// ── Merge columns ──────────────────────────────────────────────────────────

const JOINERS = {
  space: { label: 'Space', value: ' ' },
  comma: { label: 'Comma and space (, )', value: ', ' },
  dash: { label: 'Spaced hyphen ( - )', value: ' - ' },
  slash: { label: 'Slash (/)', value: '/' },
  underscore: { label: 'Underscore (_)', value: '_' },
  none: { label: 'Nothing (join directly)', value: '' },
}

export const csvMergeColumns = {
  accept: CSV_ACCEPT,
  dropLabel: 'Drop a CSV or TSV file',
  actionLabel: 'Merge columns',
  options: [
    delimiterOption,
    headerOption,
    { key: 'columns', label: 'Columns to merge, in order', type: 'text', default: '', placeholder: 'e.g. First Name, Last Name', help: 'Column names or numbers, separated by commas.', wide: true },
    {
      key: 'separator', label: 'Put between values', type: 'select', default: 'space',
      choices: [...Object.entries(JOINERS).map(([value, s]) => ({ value, label: s.label })), { value: 'custom', label: 'Other text…' }],
    },
    { key: 'custom', label: 'Text between values', type: 'text', default: '', show: v => v.separator === 'custom' },
    { key: 'name', label: 'Name of the new column', type: 'text', default: '', placeholder: 'Leave empty to join the names' },
    { key: 'skipEmpty', label: 'Skip empty values (no doubled separators)', type: 'toggle', default: true },
    { key: 'keep', label: 'Keep the original columns', type: 'toggle', default: false },
  ],
  async run(files, options, { progress } = {}) {
    const { file, error } = firstFile(files)
    if (error) return { error }
    if (!String(options.columns ?? '').trim()) return { error: 'Type the names or numbers of the columns to merge.' }
    const separator = options.separator === 'custom' ? (options.custom ?? '') : JOINERS[options.separator]?.value ?? ' '
    const writer = csvWriter()
    let indexes = []
    let failure = ''
    let rowsIn = 0
    let at = 0
    let mergedName = ''

    const assemble = (fields, merged) => {
      const width = Math.max(fields.length, ...indexes.map(i => i + 1))
      const row = Array.from({ length: width }, (_, i) => fields[i] ?? '')
      if (options.keep) return [...row.slice(0, at), merged, ...row.slice(at)]
      const selected = new Set(indexes)
      const out = []
      row.forEach((value, i) => {
        if (i === at) out.push(merged)
        if (!selected.has(i)) out.push(value)
      })
      return out
    }

    const info = await scanCsv(file, options, { progress, share: 0.95 }, {
      start: found => writer.start(found),
      header(fields, { hasHeader }) {
        const found = resolveColumns(options.columns, fields)
        if (found.error) { failure = found.error; return }
        indexes = found.indexes
        if (new Set(indexes).size < 2) { failure = 'Choose at least two different columns to merge.'; return }
        at = options.keep ? Math.max(...indexes) + 1 : Math.min(...indexes)
        mergedName = String(options.name ?? '').trim() || indexes.map(i => fields[i]).join(separator.trim() ? separator : ' ')
        if (hasHeader) writer.write(assemble(fields, mergedName))
      },
      row(fields) {
        if (failure) return false
        rowsIn++
        let values = indexes.map(i => fields[i] ?? '')
        if (options.skipEmpty) values = values.filter(v => v.trim() !== '')
        writer.write(assemble(fields, values.join(separator)))
      },
    })
    if (failure) return { error: failure }
    progress?.(1, 'Done')
    return csvResult(file, writer, {
      suffix: '-merged',
      stats: [
        { label: 'Rows', value: count(rowsIn) },
        { label: 'Columns merged', value: count(indexes.length) },
        { label: 'New column', value: mergedName },
      ],
      notes: readingNotes(info),
    })
  },
}

// ── Sort and filter ────────────────────────────────────────────────────────

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** A number from "12", "-3.5", "1,234.5" or "1e3"; null otherwise. */
export function toNumber(text) {
  const t = text.trim()
  if (/^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(t)) return Number(t.replace(/,/g, ''))
  const type = valueType(t)
  return type === 'integer' || type === 'decimal' || type === 'bigint' ? Number(t) : null
}

/**
 * What a value sorts by, worked out once per value so sorting many rows does
 * not re-read numbers on every comparison: { empty } or { text, number? }.
 */
export function sortKey(value, mode = 'auto') {
  const text = value.trim()
  if (text === '') return { empty: true, text }
  if (mode === 'text') return { empty: false, text }
  const number = toNumber(text)
  return number === null ? { empty: false, text } : { empty: false, text, number }
}

/**
 * Compares two sort keys. Empty values always go last, whatever the order; in
 * number mode text goes after the numbers.
 */
export function compareKeys(a, b, { mode = 'auto', descending = false } = {}) {
  if (a.empty || b.empty) return a.empty === b.empty ? 0 : a.empty ? 1 : -1
  const na = a.number !== undefined
  const nb = b.number !== undefined
  if (mode === 'number' && na !== nb) return na ? -1 : 1
  const result = mode !== 'text' && na && nb ? a.number - b.number : collator.compare(a.text, b.text)
  return descending ? -result : result
}

/** Compares two values (see compareKeys). */
export function compareCells(a, b, { mode = 'auto', descending = false } = {}) {
  return compareKeys(sortKey(a, mode), sortKey(b, mode), { mode, descending })
}

const NEEDS_VALUE = new Set(['contains', 'notContains', 'equals', 'notEquals', 'startsWith', 'endsWith', 'gt', 'gte', 'lt', 'lte'])

/** Whether one value passes a filter condition. */
export function matchesFilter(value, op, target, { matchCase = false } = {}) {
  const v = matchCase ? value : value.toLocaleLowerCase()
  const t = matchCase ? target : target.toLocaleLowerCase()
  switch (op) {
    case 'contains': return v.includes(t)
    case 'notContains': return !v.includes(t)
    case 'equals': return v.trim() === t.trim()
    case 'notEquals': return v.trim() !== t.trim()
    case 'startsWith': return v.trimStart().startsWith(t.trim())
    case 'endsWith': return v.trimEnd().endsWith(t.trim())
    case 'empty': return value.trim() === ''
    case 'notEmpty': return value.trim() !== ''
    case 'gt': case 'gte': case 'lt': case 'lte': {
      if (value.trim() === '') return false
      const a = toNumber(value)
      const b = toNumber(target)
      // A number compares with numbers only: "N/A" is neither greater nor less than 10.
      if (b !== null && a === null) return false
      const diff = a !== null && b !== null ? a - b : collator.compare(value.trim(), target.trim())
      return op === 'gt' ? diff > 0 : op === 'gte' ? diff >= 0 : op === 'lt' ? diff < 0 : diff <= 0
    }
    default: return true
  }
}

export const csvSortFilter = {
  accept: CSV_ACCEPT,
  dropLabel: 'Drop a CSV or TSV file',
  actionLabel: 'Sort and filter',
  options: [
    delimiterOption,
    headerOption,
    { key: 'sortBy', label: 'Sort by column', type: 'text', default: '', placeholder: 'Leave empty to keep the order' },
    {
      key: 'order', label: 'Order', type: 'select', default: 'asc', show: v => !!v.sortBy?.trim(),
      choices: [{ value: 'asc', label: 'A to Z, smallest first' }, { value: 'desc', label: 'Z to A, largest first' }],
    },
    {
      key: 'compare', label: 'Compare as', type: 'select', default: 'auto', show: v => !!v.sortBy?.trim(),
      choices: [{ value: 'auto', label: 'Automatic (numbers by value, then text)' }, { value: 'text', label: 'Text only' }, { value: 'number', label: 'Numbers only (text goes last)' }],
    },
    { key: 'thenBy', label: 'Then by column', type: 'text', default: '', placeholder: 'Optional', show: v => !!v.sortBy?.trim() },
    {
      key: 'thenOrder', label: 'Then order', type: 'select', default: 'asc', show: v => !!v.sortBy?.trim() && !!v.thenBy?.trim(),
      choices: [{ value: 'asc', label: 'A to Z, smallest first' }, { value: 'desc', label: 'Z to A, largest first' }],
    },
    {
      key: 'filterOp', label: 'Keep rows where', type: 'select', default: 'none',
      choices: [
        { value: 'none', label: 'All rows (no filter)' },
        { value: 'contains', label: 'Value contains' },
        { value: 'notContains', label: 'Value does not contain' },
        { value: 'equals', label: 'Value is' },
        { value: 'notEquals', label: 'Value is not' },
        { value: 'startsWith', label: 'Value starts with' },
        { value: 'endsWith', label: 'Value ends with' },
        { value: 'gt', label: 'Value is greater than' },
        { value: 'gte', label: 'Value is at least' },
        { value: 'lt', label: 'Value is less than' },
        { value: 'lte', label: 'Value is at most' },
        { value: 'empty', label: 'Value is empty' },
        { value: 'notEmpty', label: 'Value is not empty' },
      ],
    },
    { key: 'filterColumn', label: 'In column', type: 'text', default: '', placeholder: 'Any column (contains only)', show: v => v.filterOp && v.filterOp !== 'none' },
    { key: 'filterValue', label: 'Value', type: 'text', default: '', show: v => NEEDS_VALUE.has(v.filterOp) },
    { key: 'matchCase', label: 'Match upper and lower case', type: 'toggle', default: false, show: v => NEEDS_VALUE.has(v.filterOp) },
    { key: 'limit', label: 'Keep only the first', type: 'number', default: '', min: 1, step: 1, unit: 'rows', help: 'Leave empty to keep every row.' },
  ],
  async run(files, options, { progress } = {}) {
    const { file, error } = firstFile(files)
    if (error) return { error }
    const op = options.filterOp || 'none'
    const sorting = !!String(options.sortBy ?? '').trim()
    const limit = Number.isFinite(options.limit) && options.limit >= 1 ? Math.floor(options.limit) : Infinity
    if (NEEDS_VALUE.has(op) && options.filterValue === '' && !['notContains', 'notEquals'].includes(op)) return { error: 'Type the value to filter by.' }
    const anyColumn = !String(options.filterColumn ?? '').trim()
    if (op !== 'none' && anyColumn && op !== 'contains' && op !== 'notContains') return { error: 'Choose the column to filter on (only “contains” can search every column).' }
    const writer = csvWriter()
    const kept = sorting ? [] : null
    let sortKeys = []
    let filterIndex = -1
    let failure = ''
    let header = null
    let rowsIn = 0
    let passed = 0

    const passes = fields => {
      if (op === 'none') return true
      if (anyColumn) {
        const hit = fields.some(v => matchesFilter(v, 'contains', options.filterValue, options))
        return op === 'contains' ? hit : !hit
      }
      return matchesFilter(fields[filterIndex] ?? '', op, options.filterValue ?? '', options)
    }

    const info = await scanCsv(file, options, { progress, share: sorting ? 0.75 : 0.95 }, {
      start: found => writer.start(found),
      header(fields, { hasHeader }) {
        if (sorting) {
          for (const [key, orderKey] of [['sortBy', 'order'], ['thenBy', 'thenOrder']]) {
            if (!String(options[key] ?? '').trim()) continue
            const found = resolveColumns(options[key], fields)
            if (found.error) { failure = found.error; return }
            sortKeys.push({ index: found.indexes[0], descending: options[orderKey] === 'desc' })
          }
        }
        if (op !== 'none' && !anyColumn) {
          const found = resolveColumns(options.filterColumn, fields)
          if (found.error) { failure = found.error; return }
          filterIndex = found.indexes[0]
        }
        if (hasHeader) {
          header = fields
          writer.write(fields)
        }
      },
      row(fields) {
        if (failure) return false
        rowsIn++
        if (!passes(fields)) return
        passed++
        if (kept) kept.push(fields)
        else {
          writer.write(fields)
          // Without sorting, the first `limit` matches are the answer: stop reading there.
          if (passed >= limit) return false
        }
      },
    })
    if (failure) return { error: failure }
    const stoppedEarly = !sorting && info.stopped

    if (kept) {
      progress?.(0.78, 'Sorting')
      // Work out each row's sort keys once, then sort on those.
      const tick = cooperative()
      const decorated = []
      for (let i = 0; i < kept.length; i++) {
        decorated.push({ i, keys: sortKeys.map(({ index }) => sortKey(kept[i][index] ?? '', options.compare)) })
        await tick()
      }
      decorated.sort((a, b) => {
        for (let k = 0; k < sortKeys.length; k++) {
          const diff = compareKeys(a.keys[k], b.keys[k], { mode: options.compare, descending: sortKeys[k].descending })
          if (diff) return diff
        }
        return a.i - b.i
      })
      progress?.(0.9, 'Writing the result')
      const end = Math.min(limit, decorated.length)
      for (let k = 0; k < end; k++) { writer.write(kept[decorated[k].i]); await tick() }
    }
    const written = writer.rows - (header ? 1 : 0)
    progress?.(1, 'Done')
    return csvResult(file, writer, {
      suffix: sorting && op === 'none' ? '-sorted' : '-filtered',
      stats: [
        { label: 'Rows read', value: count(rowsIn) },
        { label: 'Rows matching', value: stoppedEarly ? `${count(passed)} or more` : count(passed) },
        { label: 'Rows in result', value: count(written) },
      ],
      notes: [
        ...readingNotes(info),
        stoppedEarly ? `Reading stopped after the first ${count(limit)} matching rows.` : '',
        sorting ? 'Empty values are placed last in either order.' : '',
      ],
    })
  },
}

export { isBlankRow }
