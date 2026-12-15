// CSV conversions (FileTool specs): CSV to JSON, delimiter changes (with the
// TSV presets) and the CSV formatter. Every spec streams the file through
// readCsv(), so 50 MB files are read in chunks while the page keeps painting.
import { preset, formatNumber } from '../util.js'
import {
  CSV_ACCEPT, delimiterOption, headerOption, lineEndingOption, quoteOption, bomOption, outDelimiterOption,
  scanCsv, firstFile, createOutput, csvLine, csvField, lineEndingFor, outDelimiterFor, delimiterName, uniqueNames,
  valueType, outputName, previewParts, joinNotes, readingNotes, isBlankRow, cooperative, formatBytes,
} from './csv-core.js'
import { setOwn, setPath } from './objects.js'

const count = n => formatNumber(n, 0)

// ── CSV to JSON ────────────────────────────────────────────────────────────

const OMIT = Symbol('omit')

/** JSON value for one CSV value. Returns OMIT when the key should be left out. */
export function jsonCell(text, { types = true, empty = 'empty', trim = false } = {}, counters = {}) {
  const value = trim ? text.trim() : text
  if (value.trim() === '' && (trim || value === '')) {
    if (empty === 'null') return null
    if (empty === 'omit') return OMIT
    return ''
  }
  if (!types) return value
  const t = value.trim()
  switch (valueType(value)) {
    case 'integer':
    case 'decimal': return Number(t)
    case 'bigint': counters.big = (counters.big || 0) + 1; return value
    case 'boolean': return t.toLowerCase() === 'true'
    default: return t === 'null' ? null : value
  }
}

/**
 * Decides, once per file, which column names become nested paths: "address.city"
 * nests unless another column is called "address" (or the name has empty parts).
 */
export function nestedPaths(names) {
  const split = names.map(name => (/^[^.]+(?:\.[^.]+)+$/.test(name) ? name.split('.') : null))
  const all = new Set(names)
  return split.map((path, i) => {
    if (!path) return [names[i]]
    for (let k = 1; k < path.length; k++) if (all.has(path.slice(0, k).join('.'))) return [names[i]]
    return path
  })
}

function indentJson(json, unit) {
  return unit + json.replace(/\n/g, `\n${unit}`)
}

const INDENTS = { 2: '  ', 4: '    ', tab: '\t', none: '' }

export const csvToJson = {
  accept: CSV_ACCEPT,
  dropLabel: 'Drop a CSV or TSV file',
  actionLabel: 'Convert to JSON',
  options: [
    delimiterOption,
    { ...headerOption, show: v => v.shape !== 'arrays' },
    {
      key: 'shape', label: 'JSON layout', type: 'select', default: 'objects',
      choices: [
        { value: 'objects', label: 'List of objects (uses the column names)' },
        { value: 'arrays', label: 'List of lists (one per row)' },
        { value: 'lines', label: 'JSON Lines (one object per line)' },
      ],
    },
    { key: 'types', label: 'Turn numbers and true/false into JSON values', type: 'toggle', default: true, help: 'Values with leading zeros (007, ZIP codes) stay text.' },
    {
      key: 'empty', label: 'Empty cells become', type: 'select', default: 'empty',
      choices: [{ value: 'empty', label: 'Empty text ""' }, { value: 'null', label: 'null' }, { value: 'omit', label: 'Leave the key out' }],
      show: v => v.shape !== 'arrays',
    },
    { key: 'nested', label: 'Nest dotted column names (address.city → {"address": {"city": …}})', type: 'toggle', default: false, show: v => v.shape !== 'arrays' },
    { key: 'trim', label: 'Trim spaces around values', type: 'toggle', default: false },
    {
      key: 'indent', label: 'Indentation', type: 'select', default: '2',
      choices: [{ value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }, { value: 'tab', label: 'Tabs' }, { value: 'none', label: 'None (smallest file)' }],
      show: v => v.shape !== 'lines',
    },
  ],
  async run(files, options, { progress } = {}) {
    const { file, error } = firstFile(files)
    if (error) return { error }
    const out = createOutput()
    const shape = options.shape || 'objects'
    const unit = shape === 'lines' ? '' : (INDENTS[options.indent] ?? '  ')
    const cellOptions = { types: options.types !== false, empty: shape === 'arrays' ? 'empty' : options.empty, trim: !!options.trim }
    const counters = {}
    let names = []
    let paths = []
    let base = 0
    let renamed = 0
    let written = 0
    let extra = 0
    let short = 0

    const writeRecord = value => {
      if (shape === 'lines') { out.write(`${JSON.stringify(value)}\n`); written++; return }
      const json = unit ? indentJson(JSON.stringify(value, null, unit), unit) : JSON.stringify(value)
      out.write(written === 0 ? (unit ? `[\n${json}` : `[${json}`) : (unit ? `,\n${json}` : `,${json}`))
      written++
    }

    // A list of lists keeps every row of the file, the first one included.
    const scanOptions = shape === 'arrays' ? { ...options, header: false } : options
    const info = await scanCsv(file, scanOptions, { progress }, {
      header(fields) {
        const unique = uniqueNames(fields)
        names = unique.names
        base = names.length
        renamed = scanOptions.header !== false ? unique.changed : 0
        paths = options.nested ? nestedPaths(names) : names.map(name => [name])
      },
      row(fields) {
        if (shape === 'arrays') {
          writeRecord(fields.map(text => jsonCell(text, cellOptions, counters)))
          return
        }
        if (isBlankRow(fields) && fields.length === 1) return
        if (fields.length > base) extra++
        else if (fields.length < base) short++
        for (let i = names.length; i < fields.length; i++) {
          const name = uniqueNames([...names, `column_${i + 1}`]).names[i]
          names.push(name)
          paths.push([name])
        }
        const record = {}
        for (let i = 0; i < names.length; i++) {
          const value = jsonCell(i < fields.length ? fields[i] : '', cellOptions, counters)
          if (value === OMIT) continue
          if (paths[i].length > 1) setPath(record, paths[i], value)
          else setOwn(record, names[i], value)
        }
        writeRecord(record)
      },
    })

    if (shape !== 'lines') out.write(written === 0 ? '[]\n' : (unit ? '\n]\n' : ']\n'))
    progress?.(1, 'Done')
    const notes = [...readingNotes(info)]
    if (renamed) notes.push(`${renamed} column name${renamed === 1 ? ' was' : 's were'} empty or repeated, so ${renamed === 1 ? 'it was' : 'they were'} renamed (for example “column_3” or “name_2”).`)
    if (extra) notes.push(`${count(extra)} row${extra === 1 ? ' has' : 's have'} more values than there are column names; the extra values are under “column_N” keys.`)
    if (short) notes.push(`${count(short)} row${short === 1 ? ' has' : 's have'} fewer values than there are columns; the missing ones are treated as empty.`)
    if (counters.big) notes.push(`${count(counters.big)} whole number${counters.big === 1 ? ' is' : 's are'} too large for an exact JSON number, so ${counters.big === 1 ? 'it was' : 'they were'} kept as text.`)
    const preview = previewParts(out, 'JSON')
    return {
      outputs: [{ name: outputName(file.name, { ext: shape === 'lines' ? '.jsonl' : '.json' }), data: out.blob('application/json'), type: 'application/json' }],
      stats: [
        { label: 'Rows converted', value: count(written) },
        { label: 'Columns', value: count(shape === 'arrays' ? info.header.length : names.length) },
        { label: 'Delimiter', value: delimiterName(info.delimiter) },
        { label: 'JSON size', value: formatBytes(out.length) },
      ],
      text: preview.text,
      textLabel: preview.textLabel,
      note: joinNotes(notes, preview.previewNote),
    }
  },
}

// ── Delimiter converter ────────────────────────────────────────────────────

const OUTPUT_DELIMITERS = [
  { value: 'comma', label: 'Comma (,)' },
  { value: 'semicolon', label: 'Semicolon (;)' },
  { value: 'tab', label: 'Tab' },
  { value: 'pipe', label: 'Pipe (|)' },
]

function resultName(inputName, delimiter, suffix = '-converted') {
  const ext = delimiter === '\t' ? '.tsv' : '.csv'
  const name = outputName(inputName, { ext })
  return name.toLowerCase() === String(inputName || '').toLowerCase() ? outputName(inputName, { suffix, ext }) : name
}

export const csvDelimiterConverter = {
  accept: CSV_ACCEPT,
  dropLabel: 'Drop a CSV, TSV or other delimited text file',
  actionLabel: 'Convert',
  options: [
    delimiterOption,
    { key: 'outDelimiter', label: 'Delimiter in the result', type: 'select', default: 'semicolon', choices: OUTPUT_DELIMITERS },
    { ...quoteOption, help: 'Values containing the delimiter, quotes or line breaks are always quoted.' },
    { key: 'quotes', label: 'Values in the file may be wrapped in double quotes', type: 'toggle', default: true, help: 'Turn off for plain tab-separated files where " is an ordinary character.' },
    lineEndingOption,
    bomOption,
  ],
  async run(files, options, { progress } = {}) {
    const { file, error } = firstFile(files, 'a delimited text file')
    if (error) return { error }
    const out = createOutput()
    const delimiter = outDelimiterFor(options.outDelimiter, ',')
    let eol = '\n'
    let rows = 0
    let widest = 0
    if (options.bom) out.write('\uFEFF')
    const info = await scanCsv(file, { ...options, header: false }, { progress }, {
      start(found) { eol = lineEndingFor(options.lineEnding, found.linebreak) },
      row(fields) {
        out.write(csvLine(fields, { delimiter, quoting: options.quoting }) + eol)
        rows++
        if (fields.length > widest) widest = fields.length
      },
    })
    const preview = previewParts(out, 'file')
    const same = info.delimiter === delimiter
    return {
      outputs: rows ? [{ name: resultName(file.name, delimiter), data: out.blob(delimiter === '\t' ? 'text/tab-separated-values' : 'text/csv'), type: delimiter === '\t' ? 'text/tab-separated-values' : 'text/csv' }] : [],
      stats: [
        { label: 'Rows', value: count(rows) },
        { label: 'Columns', value: count(widest) },
        { label: 'From', value: delimiterName(info.delimiter) },
        { label: 'To', value: delimiterName(delimiter) },
      ],
      text: preview.text,
      textLabel: preview.textLabel,
      note: joinNotes(
        readingNotes(info),
        !rows ? 'The file has no rows.' : '',
        same && rows ? `The file already uses ${delimiterName(delimiter)}s; only quoting and line endings were changed.` : '',
        info.delimiter === ',' && !info.detected && options.delimiter === 'auto' && widest === 1 ? 'No delimiter was found, so each line is one value. Choose the delimiter above if that is wrong.' : '',
        preview.previewNote,
      ),
    }
  },
}

export const tsvToCsv = preset(csvDelimiterConverter, {
  fixed: { delimiter: 'tab', outDelimiter: 'comma' },
  dropLabel: 'Drop a TSV (tab-separated) file',
})

export const csvToTsv = preset(csvDelimiterConverter, {
  fixed: { outDelimiter: 'tab' },
  dropLabel: 'Drop a CSV file',
  actionLabel: 'Convert to TSV',
})

// ── Formatter ──────────────────────────────────────────────────────────────

const width = text => {
  let n = 0
  for (const ch of text) n += ch === '\t' ? 4 : 1
  return n
}

function markdownCell(text) {
  return text.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>')
}

/** Formats rows (header first) in one of the styles. Returns the text. */
export async function formatRows(rows, { style = 'csv', delimiter = ',', quoting = 'minimal', eol = '\n', numericColumns = [] } = {}) {
  const tick = cooperative(5000)
  if (style === 'csv') {
    let text = ''
    for (const row of rows) { text += csvLine(row, { delimiter, quoting }) + eol; await tick() }
    return text
  }
  const cells = style === 'markdown' ? rows.map(row => row.map(markdownCell)) : rows.map(row => row.map(v => csvField(v, { delimiter, quoting })))
  // Loops rather than Math.max(...cells): spreading 125,000+ rows overflows the stack.
  const columns = cells.reduce((most, r) => Math.max(most, r.length), 0)
  const widths = Array.from({ length: columns }, (_, c) => cells.reduce((most, r) => Math.max(most, width(r[c] ?? '')), style === 'markdown' ? 3 : 1))
  const pad = (text, c, right = false) => {
    const gap = ' '.repeat(Math.max(0, widths[c] - width(text)))
    return right ? gap + text : text + gap
  }
  let text = ''
  if (style === 'markdown') {
    cells.forEach((row, r) => {
      const full = Array.from({ length: columns }, (_, c) => row[c] ?? '')
      text += `| ${full.map((v, c) => pad(v, c, r > 0 && numericColumns[c])).join(' | ')} |${eol}`
      if (r === 0) text += `| ${widths.map((w, c) => (numericColumns[c] ? `${'-'.repeat(w - 1)}:` : '-'.repeat(w))).join(' | ')} |${eol}`
    })
    return text
  }
  // Aligned CSV: each delimiter stays next to its value and spaces fill the
  // column ("1,  Ada Lovelace, London"); with tabs the padding goes before the tab.
  for (const row of cells) {
    let line = ''
    row.forEach((v, c) => {
      if (c === row.length - 1) line += v
      else if (delimiter === '\t') line += `${pad(v, c)}\t`
      else line += v + delimiter + ' '.repeat(Math.max(1, widths[c] + 1 - width(v)))
    })
    text += line.replace(/ +$/, '') + eol
    await tick()
  }
  return text
}

export const csvFormatter = {
  accept: CSV_ACCEPT,
  dropLabel: 'Drop a CSV or TSV file',
  actionLabel: 'Format',
  options: [
    delimiterOption,
    headerOption,
    {
      key: 'style', label: 'Format as', type: 'select', default: 'csv',
      choices: [
        { value: 'csv', label: 'Tidy CSV' },
        { value: 'aligned', label: 'Aligned columns (easy to read, adds spaces)' },
        { value: 'markdown', label: 'Markdown table' },
      ],
    },
    { key: 'trim', label: 'Trim spaces around values', type: 'toggle', default: true },
    { key: 'padRows', label: 'Give every row the same number of values', type: 'toggle', default: true },
    { ...outDelimiterOption, show: v => v.style !== 'markdown' },
    { ...quoteOption, show: v => v.style !== 'markdown' },
    { ...lineEndingOption, show: v => v.style !== 'markdown' },
  ],
  async run(files, options, { progress } = {}) {
    const { file, error } = firstFile(files)
    if (error) return { error }
    const rows = []
    let widest = 0
    const numeric = []
    const info = await scanCsv(file, { ...options, header: false }, { progress, share: 0.7 }, {
      header() {},
      row(fields) {
        const row = options.trim ? fields.map(f => f.trim()) : fields
        if (row.length > widest) widest = row.length
        if (rows.length > 0 || options.header === false) {
          row.forEach((v, c) => {
            const type = valueType(v)
            if (type === 'empty') return
            const isNumber = type === 'integer' || type === 'decimal' || type === 'bigint'
            numeric[c] = (numeric[c] ?? true) && isNumber
          })
        }
        rows.push(row)
      },
    })
    if (!rows.length) return { error: 'The file has no rows to format.' }
    if (options.padRows) for (const row of rows) while (row.length < widest) row.push('')
    let all = rows
    if (options.style === 'markdown' && options.header === false) all = [Array.from({ length: widest }, (_, i) => `Column ${i + 1}`), ...rows]
    progress?.(0.8, 'Formatting')
    const style = options.style || 'csv'
    const delimiter = outDelimiterFor(options.outDelimiter, info.delimiter)
    const eol = style === 'markdown' ? '\n' : lineEndingFor(options.lineEnding, info.linebreak)
    const text = await formatRows(all, { style, delimiter, quoting: options.quoting, eol, numericColumns: numeric })
    const out = createOutput()
    out.write(text)
    const ext = style === 'markdown' ? '.md' : delimiter === '\t' ? '.tsv' : '.csv'
    const type = style === 'markdown' ? 'text/markdown' : 'text/csv'
    const preview = previewParts(out, 'result')
    return {
      outputs: [{ name: outputName(file.name, { suffix: style === 'markdown' ? '' : '-formatted', ext }), data: out.blob(type), type }],
      stats: [
        { label: 'Rows', value: count(rows.length) },
        { label: 'Columns', value: count(widest) },
        { label: 'Delimiter', value: delimiterName(info.delimiter) },
      ],
      text: preview.text,
      textLabel: preview.textLabel,
      note: joinNotes(readingNotes(info), style === 'aligned' ? 'Aligned columns are for reading. Programs that import CSV usually need the tidy CSV, because the padding becomes part of the values.' : '', preview.previewNote),
    }
  },
}
