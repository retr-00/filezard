// CSV reading and writing shared by the data tools.
//
// readCsv() streams a File, Blob or string through papaparse in chunks: bytes are
// decoded with one streaming TextDecoder (so a multi-byte character split between
// chunks stays intact), line endings are normalised to \n, and the delimiter is
// detected once from the start of the file. It yields to the event loop between
// chunks so the page keeps painting while a large file is read.
import Papa from 'papaparse'
import { formatBytes } from '../util.js'

export const DELIMITERS = { comma: ',', semicolon: ';', tab: '\t', pipe: '|' }
export const DELIMITER_NAMES = { ',': 'comma', ';': 'semicolon', '\t': 'tab', '|': 'pipe' }

// Quote character used when quotes should be read as ordinary text.
const NO_QUOTE = '\u0000'
const SAMPLE_CHARS = 64 * 1024
// Half a megabyte per chunk: small enough that heavy per-row work (JSON, SQL)
// still lets the page repaint several times a second.
export const DEFAULT_CHUNK = 512 * 1024

export const CSV_ACCEPT = '.csv,.tsv,.tab,.txt,.psv,text/csv,text/tab-separated-values,text/plain'

// ── Shared options ─────────────────────────────────────────────────────────

export const delimiterOption = {
  key: 'delimiter', label: 'Delimiter in the file', type: 'select', default: 'auto',
  choices: [
    { value: 'auto', label: 'Detect automatically' },
    { value: 'comma', label: 'Comma (,)' },
    { value: 'semicolon', label: 'Semicolon (;)' },
    { value: 'tab', label: 'Tab' },
    { value: 'pipe', label: 'Pipe (|)' },
  ],
}

export const headerOption = { key: 'header', label: 'First row has column names', type: 'toggle', default: true }

export const outDelimiterOption = {
  key: 'outDelimiter', label: 'Delimiter in the result', type: 'select', default: 'same',
  choices: [
    { value: 'same', label: 'Same as the file' },
    { value: 'comma', label: 'Comma (,)' },
    { value: 'semicolon', label: 'Semicolon (;)' },
    { value: 'tab', label: 'Tab' },
    { value: 'pipe', label: 'Pipe (|)' },
  ],
}

export const lineEndingOption = {
  key: 'lineEnding', label: 'Line endings', type: 'select', default: 'same',
  choices: [
    { value: 'same', label: 'Same as the file' },
    { value: 'crlf', label: 'Windows (CRLF)' },
    { value: 'lf', label: 'Unix and macOS (LF)' },
  ],
}

export const quoteOption = {
  key: 'quoting', label: 'Quotes around values', type: 'select', default: 'minimal',
  choices: [
    { value: 'minimal', label: 'Only where needed' },
    { value: 'all', label: 'Around every value' },
    { value: 'text', label: 'Around every non-number' },
  ],
}

export const bomOption = {
  key: 'bom', label: 'Add a byte order mark (BOM)', type: 'toggle', default: false,
  help: 'Helps Excel open accented and non-Latin characters correctly.',
}

/** The character for a delimiter option value ('auto' and unknown values give null). */
export function delimiterChar(value) {
  if (value in DELIMITERS) return DELIMITERS[value]
  return null
}

/** "comma", "tab"… or the character itself in quotes. */
export function delimiterName(char) {
  return DELIMITER_NAMES[char] || `“${char}”`
}

// ── Reading ────────────────────────────────────────────────────────────────

const pause = () => new Promise(resolve => setTimeout(resolve, 0))

/** Encoding from a byte order mark, or UTF-8 unless the bytes are not valid UTF-8 (then Windows-1252). */
export function sniffEncoding(bytes) {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return { encoding: 'utf-8', bom: true }
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return { encoding: 'utf-16le', bom: true }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return { encoding: 'utf-16be', bom: true }
  try {
    // stream: true so a character cut off at the end of the sample is not an error.
    new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: true })
    return { encoding: 'utf-8', bom: false }
  } catch {
    return { encoding: 'windows-1252', bom: false }
  }
}

/**
 * Detects the delimiter and line ending from the start of a file.
 * Returns { delimiter, linebreak, detected } where detected is false when the
 * delimiter was chosen by the user or could not be found (comma is used then).
 */
export function detectFormat(sample, { delimiter = 'auto', quotes = true, truncated = sample.length >= SAMPLE_CHARS - 4 } = {}) {
  const chosen = delimiterChar(delimiter)
  const quoteChar = quotes ? '"' : NO_QUOTE
  const crlf = (sample.match(/\r\n/g) || []).length
  const lf = (sample.match(/(?<!\r)\n/g) || []).length
  const cr = (sample.match(/\r(?!\n)/g) || []).length
  const linebreak = crlf && crlf >= lf && crlf >= cr ? '\r\n' : cr > lf ? '\r' : '\n'
  if (chosen) return { delimiter: chosen, linebreak, detected: false }
  const normalised = sample.replace(/\r\n?/g, '\n')
  // The delimiter that splits the most rows into the same number (2 or more) of
  // values wins; ties go to the earlier candidate.
  let best = null
  for (const candidate of [',', '\t', ';', '|']) {
    let rows = Papa.parse(normalised, { delimiter: candidate, newline: '\n', quoteChar, preview: 40, skipEmptyLines: true }).data
    if (truncated && rows.length > 1) rows = rows.slice(0, -1)
    if (!rows.length) continue
    const counts = new Map()
    for (const row of rows) counts.set(row.length, (counts.get(row.length) || 0) + 1)
    let fields = 0
    let hits = 0
    for (const [length, n] of counts) if (n > hits || (n === hits && length > fields)) { fields = length; hits = n }
    if (fields < 2) continue
    const score = hits / rows.length
    if (!best || score > best.score || (score === best.score && fields > best.fields)) best = { delimiter: candidate, score, fields }
  }
  return best ? { delimiter: best.delimiter, linebreak, detected: true } : { delimiter: ',', linebreak, detected: false }
}

function duplexLike() {
  const listeners = {}
  return {
    // papaparse treats an object with readable, read() and on() as a readable stream.
    readable: true,
    read() {},
    pause() {},
    resume() {},
    on(event, fn) { (listeners[event] ||= []).push(fn) },
    removeListener(event, fn) { listeners[event] = (listeners[event] || []).filter(f => f !== fn) },
    emit(event, arg) { for (const fn of [...(listeners[event] || [])]) fn(arg) },
  }
}

function countReplacements(text) {
  let n = 0
  for (let i = text.indexOf('\uFFFD'); i !== -1; i = text.indexOf('\uFFFD', i + 1)) n++
  return n
}

/**
 * Streams CSV records to onRow(fields, rowNumber) (rowNumber counts from 1, header included).
 * onRow may return false to stop early. source: File, Blob or string.
 * Options: delimiter ('auto' | 'comma' | …), quotes (false reads " as text),
 * skipEmptyLines (default true), progress(fraction), chunkSize, onText(rawChunk).
 * Resolves to { delimiter, linebreak, detected, encoding, bom, replaced, rows,
 *   stopped, errors: [{ row, code, message }], errorCount, bytes }.
 */
export async function readCsv(source, {
  delimiter = 'auto', quotes = true, skipEmptyLines = true, onRow, progress, chunkSize = DEFAULT_CHUNK, onText, onStart,
} = {}) {
  const blob = typeof source === 'string' ? new Blob([source]) : source
  if (!blob || typeof blob.slice !== 'function') throw new Error('Nothing to read.')
  const size = blob.size
  const head = new Uint8Array(await blob.slice(0, Math.min(size, SAMPLE_CHARS)).arrayBuffer())
  const { encoding, bom } = sniffEncoding(head)
  const format = detectFormat(new TextDecoder(encoding).decode(head, { stream: true }), { delimiter, quotes, truncated: size > head.length })
  const decoder = new TextDecoder(encoding)
  const info = {
    delimiter: format.delimiter, linebreak: format.linebreak, detected: format.detected,
    encoding, bom, replaced: 0, rows: 0, stopped: false, errors: [], errorCount: 0, bytes: size,
  }
  onStart?.(info)

  const stream = duplexLike()
  let failure = null
  let carryCR = false
  const done = new Promise((resolve, reject) => {
    Papa.parse(stream, {
      delimiter: format.delimiter,
      newline: '\n',
      quoteChar: quotes ? '"' : NO_QUOTE,
      skipEmptyLines,
      step(results, parser) {
        if (info.stopped || failure) return
        info.rows++
        for (const e of results.errors) {
          info.errorCount++
          if (info.errors.length < 1000) info.errors.push({ row: info.rows, code: e.code, message: e.message })
        }
        try {
          if (onRow && onRow(results.data, info.rows) === false) {
            info.stopped = true
            parser.abort()
          }
        } catch (e) {
          failure = e
          parser.abort()
        }
      },
      complete: () => resolve(),
      error: e => {
        const error = e instanceof Error ? e : new Error(String(e?.message || e))
        failure = failure || error
        reject(error)
      },
    })
  })
  // Awaited below; this only stops an early rejection from being reported as unhandled.
  done.catch(() => {})

  // Sends decoded text to the parser with \r\n and \r turned into \n. A \r at the
  // very end of a chunk is held back in case the next chunk starts with \n.
  const feed = (text, last) => {
    if (onText) onText(text)
    info.replaced += countReplacements(text)
    let t = (carryCR ? '\r' : '') + text
    carryCR = !last && t.endsWith('\r')
    if (carryCR) t = t.slice(0, -1)
    t = t.replace(/\r\n?/g, '\n')
    if (t) stream.emit('data', t)
  }

  const step = Math.max(1, Math.floor(chunkSize))
  let position = 0
  while (position < size && !info.stopped && !failure) {
    const end = Math.min(size, position + step)
    const bytes = new Uint8Array(await blob.slice(position, end).arrayBuffer())
    position = end
    feed(decoder.decode(bytes, { stream: position < size }), position >= size)
    progress?.(position / size)
    if (position < size) await pause()
  }
  if (!info.stopped && !failure) {
    const tail = decoder.decode()
    if (tail || carryCR) feed(tail, true)
    stream.emit('end')
  }
  await done
  if (failure) throw failure
  return info
}

/**
 * Reads CSV records into memory: { rows, info }. At most `limit` rows are kept;
 * with stopAtLimit the reading stops there, otherwise the rest is still counted
 * in info.rows (and checked for errors).
 */
export async function readAllRows(source, { limit = Infinity, stopAtLimit = false, ...options } = {}) {
  const rows = []
  const info = await readCsv(source, {
    ...options,
    onRow(fields) {
      if (rows.length < limit) { rows.push(fields); return true }
      return !stopAtLimit
    },
  })
  return { rows, info }
}

/**
 * Reads a CSV file and hands its records to a job:
 *   job.header(names, { hasHeader })   once, before the first data row; generic
 *                                      names ("Column 1"…) when the file has no header row
 *   job.row(fields, rowNumber)          every data row; rowNumber counts the header as row 1,
 *                                      like a spreadsheet. Return false to stop.
 *   job.start(info)                     before reading, with the detected delimiter and line ending
 *   job.skipEmptyLines, job.onText      passed to readCsv
 * options: the tool's options (delimiter, header, quotes).
 * Resolves to the readCsv info plus { header, hasHeader, dataRows }.
 */
export async function scanCsv(source, options, { progress, label = 'Reading the file', share = 0.9 } = {}, job = {}) {
  const hasHeader = options.header !== false
  let header = null
  let dataRows = 0
  const info = await readCsv(source, {
    delimiter: options.delimiter,
    quotes: options.quotes !== false,
    skipEmptyLines: job.skipEmptyLines ?? true,
    onText: job.onText,
    onStart: job.start,
    progress: f => progress?.(f * share, label),
    onRow(fields, rowNumber) {
      if (!header) {
        if (hasHeader) {
          header = fields
          job.header?.(header, { hasHeader })
          return true
        }
        header = genericNames(fields.length)
        job.header?.(header, { hasHeader })
      }
      dataRows++
      return job.row?.(fields, rowNumber)
    },
  })
  return { ...info, header: header || [], hasHeader, dataRows }
}

/** The first file, or an error result for the shell. */
export function firstFile(files, what = 'a CSV file') {
  const file = files?.[0]
  return file ? { file } : { error: `Add ${what} first.` }
}

/** Plain-words description of papaparse problems for a note. */
export function describeParseErrors(info) {
  if (!info.errorCount) return ''
  const first = info.errors[0]
  const quotes = info.errors.find(e => e.code === 'MissingQuotes')
  if (quotes) return `Row ${quotes.row} has a quote that is never closed, so the rest of the file was read as part of one value. Check that row in a text editor.`
  if (first.code === 'InvalidQuotes') return `Row ${first.row} has a stray quote after a quoted value; it was kept as text.`
  return `${info.errorCount} row${info.errorCount === 1 ? ' has' : 's have'} formatting problems (first: row ${first.row}).`
}

/** Notes about how the file was read (encoding fallback, undecodable bytes). */
export function readingNotes(info) {
  const notes = []
  if (info.encoding === 'windows-1252') notes.push('The file is not UTF-8, so it was read as Windows-1252 (Western European).')
  if (info.replaced) notes.push(`${info.replaced} character${info.replaced === 1 ? '' : 's'} could not be decoded and became “\uFFFD”.`)
  const parse = describeParseErrors(info)
  if (parse) notes.push(parse)
  return notes
}

// ── Headers and columns ────────────────────────────────────────────────────

/** "Column 1", "Column 2"… */
export function genericNames(count) {
  return Array.from({ length: count }, (_, i) => `Column ${i + 1}`)
}

/**
 * Column names that can be used as keys: trimmed, blanks named "column_N",
 * repeats numbered ("name", "name_2"). Returns { names, changed }.
 */
export function uniqueNames(fields) {
  const used = new Set()
  let changed = 0
  const names = fields.map((field, i) => {
    let base = String(field ?? '').trim()
    if (!base) base = `column_${i + 1}`
    let name = base
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base}_${n}`
    used.add(name.toLowerCase())
    if (name !== field) changed++
    return name
  })
  return { names, changed }
}

/**
 * Splits a list typed by the user on commas: Name, "City, State", 3.
 * Double quotes keep a comma inside a name; spaces around items are ignored.
 */
export function splitList(text) {
  const items = []
  let current = ''
  let quoted = false
  let wasQuoted = false
  const source = String(text ?? '')
  for (let i = 0; i < source.length; i++) {
    const ch = source[i]
    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') { current += '"'; i++ }
      else if (ch === '"') quoted = false
      else current += ch
    } else if (ch === '"' && current.trim() === '' && !wasQuoted) {
      current = ''
      quoted = true
      wasQuoted = true
    } else if (ch === ',') {
      items.push(wasQuoted ? current : current.trim())
      current = ''
      wasQuoted = false
    } else if (!(wasQuoted && /\s/.test(ch))) current += ch
  }
  items.push(wasQuoted ? current : current.trim())
  return items.filter(item => item !== '')
}

/**
 * Finds columns from names or 1-based numbers typed by the user.
 * header: the column names (generic names when the file has no header row).
 * Returns { indexes } or { error } in plain words.
 */
export function resolveColumns(text, header) {
  const tokens = splitList(text)
  const indexes = []
  for (const token of tokens) {
    let index = header.indexOf(token)
    if (index === -1) {
      const lower = token.toLowerCase()
      index = header.findIndex(name => String(name).trim().toLowerCase() === lower)
    }
    if (index === -1 && /^\d+$/.test(token)) {
      const n = Number(token)
      if (n >= 1 && n <= header.length) index = n - 1
    }
    if (index === -1) {
      const list = header.slice(0, 20).map(name => `“${name}”`).join(', ')
      return { error: `There is no column called “${token}”. The columns are ${list}${header.length > 20 ? '…' : ''} (you can also use numbers, starting at 1).` }
    }
    indexes.push(index)
  }
  return { indexes }
}

export const isBlankRow = fields => fields.every(f => f.trim() === '')

// ── Writing ────────────────────────────────────────────────────────────────

const NUMBER_TEXT = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/
const FORMULA_START = /^[=+\-@\t\r]/

/**
 * One CSV value. quoting: minimal | all | text (quote everything that is not a number).
 * formulaSafe prefixes values that start with = + - @ with ' so spreadsheets do not run them.
 */
export function csvField(value, { delimiter = ',', quoting = 'minimal', formulaSafe = false } = {}) {
  let text = value === null || value === undefined ? '' : String(value)
  let mustQuote = false
  if (formulaSafe && FORMULA_START.test(text) && !NUMBER_TEXT.test(text)) {
    text = `'${text}`
    mustQuote = true
  }
  const needs = mustQuote || text.includes('"') || text.includes(delimiter) || text.includes('\n') || text.includes('\r') ||
    /^[ \t]|[ \t]$/.test(text)
  const quote = quoting === 'all' || needs || (quoting === 'text' && text !== '' && !NUMBER_TEXT.test(text))
  return quote ? `"${text.replace(/"/g, '""')}"` : text
}

/** A CSV line (without the line ending). */
export function csvLine(fields, options) {
  let line = ''
  for (let i = 0; i < fields.length; i++) line += (i ? options?.delimiter ?? ',' : '') + csvField(fields[i], options)
  return line
}

/** The line ending to write for a lineEnding option and the file's own ending. */
export function lineEndingFor(choice, detected = '\n') {
  if (choice === 'crlf') return '\r\n'
  if (choice === 'lf') return '\n'
  return detected === '\r\n' ? '\r\n' : '\n'
}

/** The output delimiter for an outDelimiter option and the file's own delimiter. */
export function outDelimiterFor(choice, detected = ',') {
  return delimiterChar(choice) ?? detected
}

/**
 * Collects output text in large parts (for a Blob) and keeps a short preview.
 *   write(text)  append
 *   blob(type)   the whole output
 *   text()       the whole output as a string (tests and small outputs)
 *   preview      the first previewLines lines (at most previewChars characters)
 *   truncated    whether the preview is shorter than the output
 */
export function createOutput({ previewLines = 100, previewChars = 60000, flushAt = 1 << 20 } = {}) {
  const parts = []
  let buffer = ''
  let length = 0
  let preview = ''
  let lines = 0
  let full = false
  let skipped = 0
  return {
    write(text) {
      if (!text) return
      length += text.length
      buffer += text
      if (buffer.length >= flushAt) { parts.push(buffer); buffer = '' }
      let i = 0
      if (!preview && !lines && text.charCodeAt(0) === 0xfeff) { i = 1; skipped = 1 }
      while (!full && i < text.length) {
        const nl = text.indexOf('\n', i)
        const end = nl === -1 ? text.length : nl + 1
        const room = previewChars - preview.length
        if (end - i > room) { preview += text.slice(i, i + room); full = true; break }
        preview += text.slice(i, end)
        i = end
        if (nl !== -1 && ++lines >= previewLines) full = true
      }
    },
    blob(type = 'text/plain;charset=utf-8') {
      if (buffer) { parts.push(buffer); buffer = '' }
      return new Blob(parts, { type })
    },
    text() {
      return parts.join('') + buffer
    },
    get length() { return length },
    get preview() { return preview },
    get truncated() { return length - skipped > preview.length },
  }
}

/** File name for a result: "sales.csv" → "sales-clean.csv" / "sales.json". */
export function outputName(name, { suffix = '', ext } = {}) {
  const base = String(name || 'data').replace(/\.[^./\\]+$/, '') || 'data'
  const extension = ext ?? (String(name || '').match(/\.[^./\\]+$/)?.[0] || '.csv')
  return `${base}${suffix}${extension.startsWith('.') ? extension : `.${extension}`}`
}

/** Preview label and note for an output that may be longer than its preview. */
export function previewParts(out, what = 'result') {
  return {
    text: out.preview,
    textLabel: out.truncated ? `Preview (start of the ${what})` : `Result`,
    previewNote: out.truncated ? `The preview shows the start of the ${what}; the download has all of it (${formatBytes(out.length)}).` : '',
  }
}

/** Joins notes into one string (FileTool shows a single note). */
export function joinNotes(...notes) {
  return notes.flat().filter(Boolean).join(' ')
}

/** Yields to the event loop every `every` calls, so long loops let the page paint. */
export function cooperative(every = 20000) {
  let n = 0
  return async () => {
    if (++n % every === 0) await pause()
  }
}

// ── Values ─────────────────────────────────────────────────────────────────

const INTEGER = /^[+-]?(?:0|[1-9]\d*)$/
const DECIMAL = /^[+-]?(?:0|[1-9]\d*)?(?:\.\d+)?(?:[eE][+-]?\d+)?$/
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/
const ISO_DATETIME = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?$/

function validDate(y, m, d) {
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)))
  return date.getUTCFullYear() === Number(y) && date.getUTCMonth() === Number(m) - 1 && date.getUTCDate() === Number(d)
}

/**
 * What a CSV value looks like: empty, integer, decimal, boolean, date, datetime or text.
 * Numbers with leading zeros ("007", ZIP codes) are text. Integers beyond
 * ±2^53 are "bigint" (exact as text, not as a JavaScript number).
 */
export function valueType(text) {
  const t = text.trim()
  if (t === '') return 'empty'
  if (INTEGER.test(t)) return Number.isSafeInteger(Number(t)) ? 'integer' : 'bigint'
  if (t !== '.' && /\d/.test(t) && DECIMAL.test(t) && Number.isFinite(Number(t))) return 'decimal'
  if (/^(?:true|false)$/i.test(t)) return 'boolean'
  let m = t.match(ISO_DATE)
  if (m && validDate(m[1], m[2], m[3])) return 'date'
  m = t.match(ISO_DATETIME)
  if (m && validDate(m[1], m[2], m[3]) && Number(m[4]) < 24 && Number(m[5]) < 60 && (m[6] === undefined || Number(m[6]) < 60)) return 'datetime'
  return 'text'
}

/** Combines the types seen in a column into one type for the column. */
export function mergeTypes(a, b) {
  if (a === b || b === 'empty') return a
  if (a === 'empty' || a === undefined) return b
  const numeric = new Set(['integer', 'bigint', 'decimal'])
  if (numeric.has(a) && numeric.has(b)) return a === 'decimal' || b === 'decimal' ? 'decimal' : 'bigint'
  if ((a === 'date' && b === 'datetime') || (a === 'datetime' && b === 'date')) return 'datetime'
  return 'text'
}

export { formatBytes }
