// JSON to CSV (TextTool spec). Accepts a list of objects, a list of lists, one
// object, an object holding one list of records, or JSON Lines. Columns are the
// union of every record's keys, in the order they first appear.
import { formatNumber } from '../util.js'
import { csvLine, quoteOption } from './csv-core.js'
import { parseJson, unsafeNote, guardDepth } from './json-core.js'
import { flattenValue } from './json-tools.js'
import { isPlainObject } from './objects.js'

const count = n => formatNumber(n, 0)
const DELIMITERS = { comma: ',', semicolon: ';', tab: '\t', pipe: '|' }

/** Text for one CSV cell. */
export function cellText(value, arrays = 'json') {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value) && arrays === 'join') return value.map(v => (v !== null && typeof v === 'object' ? JSON.stringify(v) : cellText(v))).join('; ')
  return JSON.stringify(value)
}

/** Records from parsed JSON: { records, kind, picked }. */
export function recordsFrom(value) {
  if (isPlainObject(value)) {
    const lists = Object.keys(value).filter(key => Array.isArray(value[key]) && value[key].length && value[key].every(isPlainObject))
    if (lists.length === 1) return { records: value[lists[0]], kind: 'objects', picked: lists[0] }
    return { records: [value], kind: 'objects', picked: '' }
  }
  if (!Array.isArray(value)) return { records: [{ value }], kind: 'objects', picked: '' }
  if (value.length && value.every(Array.isArray)) return { records: value, kind: 'arrays', picked: '' }
  if (value.every(isPlainObject)) return { records: value, kind: 'objects', picked: '' }
  return { records: value.map(item => (isPlainObject(item) ? item : { value: item })), kind: 'objects', picked: '' }
}

/** Converts records to { header, rows } of cell text. */
export function tabulate(records, kind, { flatten = true, arrays = 'json' } = {}) {
  if (kind === 'arrays') return { header: null, rows: records.map(row => row.map(v => cellText(v, arrays))) }
  const flat = records.map(record => (flatten ? flattenValue(record, { arrays: arrays === 'columns' ? 'index' : 'keep' }) : record))
  const header = []
  const seen = new Set()
  for (const row of flat) for (const key of Object.keys(row)) if (!seen.has(key)) { seen.add(key); header.push(key) }
  const rows = flat.map(row => header.map(key => cellText(Object.prototype.hasOwnProperty.call(row, key) ? row[key] : undefined, arrays)))
  return { header, rows }
}

const SAMPLE = `[
  { "id": 1, "name": "Ada Lovelace", "address": { "city": "London", "zip": "N1 9GU" }, "tags": ["math", "poetry"], "active": true },
  { "id": 2, "name": "Grace, \\"Amazing\\" Hopper", "address": { "city": "New York" }, "tags": [], "active": false },
  { "id": 3, "name": "Alan Turing", "email": "alan@example.com", "active": null }
]`

export const jsonToCsv = {
  input: {
    label: 'JSON',
    placeholder: 'Paste a JSON list of objects, or JSON Lines…',
    sample: SAMPLE,
    accept: '.json,.jsonl,.ndjson,.txt,application/json',
  },
  options: [
    { key: 'flatten', label: 'Spread nested objects into columns (address.city)', type: 'toggle', default: true },
    {
      key: 'arrays', label: 'Lists inside values', type: 'select', default: 'json',
      choices: [
        { value: 'json', label: 'Keep as JSON text (["a","b"])' },
        { value: 'join', label: 'Join with semicolons (a; b)' },
        { value: 'columns', label: 'One column per item (tags.0, tags.1)' },
      ],
    },
    { key: 'delimiter', label: 'Delimiter', type: 'select', default: 'comma', choices: [{ value: 'comma', label: 'Comma (,)' }, { value: 'semicolon', label: 'Semicolon (;)' }, { value: 'tab', label: 'Tab' }, { value: 'pipe', label: 'Pipe (|)' }] },
    { key: 'header', label: 'Include a header row', type: 'toggle', default: true },
    quoteOption,
    { key: 'lineEnding', label: 'Line endings', type: 'select', default: 'lf', choices: [{ value: 'lf', label: 'Unix and macOS (LF)' }, { value: 'crlf', label: 'Windows (CRLF)' }] },
    { key: 'formulaSafe', label: 'Protect against spreadsheet formulas', type: 'toggle', default: false, help: "Text that starts with = + - @ gets a ' in front, so spreadsheets do not run it." },
  ],
  monospace: true,
  output: { label: 'CSV', filename: 'data.csv', type: 'text/csv' },
  run(input, options) {
    const parsed = parseJson(input, { lines: true })
    if (parsed.error) return { error: parsed.error }
    return guardDepth(() => {
      const { records, kind, picked } = recordsFrom(parsed.value)
      if (!records.length) return { output: '', note: 'The list is empty, so there are no rows.' }
      const { header, rows } = tabulate(records, kind, options)
      const delimiter = DELIMITERS[options.delimiter] || ','
      const eol = options.lineEnding === 'crlf' ? '\r\n' : '\n'
      const lineOptions = { delimiter, quoting: options.quoting, formulaSafe: options.formulaSafe }
      let output = ''
      if (header && options.header !== false) output += csvLine(header, lineOptions) + eol
      for (const row of rows) output += csvLine(row, lineOptions) + eol
      return {
        output,
        // Tab-separated text is a TSV file: spreadsheets read a .tsv by its tabs, but a .csv by commas.
        ...(delimiter === '\t' ? { filename: 'data.tsv', type: 'text/tab-separated-values' } : { filename: 'data.csv', type: 'text/csv' }),
        stats: [{ label: 'Rows', value: count(rows.length) }, { label: 'Columns', value: count(header ? header.length : rows.reduce((most, r) => Math.max(most, r.length), 0)) }],
        note: [
          picked ? `Used the list under “${picked}”.` : '',
          parsed.jsonLines ? 'Read as JSON Lines (one record per line).' : '',
          unsafeNote(parsed.unsafe),
        ].filter(Boolean).join(' '),
      }
    })
  },
}
