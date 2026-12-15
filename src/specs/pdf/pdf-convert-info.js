// PDF inspectors (FileTool specs): inspector, version, fonts, page sizes, page counter,
// colour spaces, attachments, structure and size. Read-only: nothing is changed.
import { formatBytes } from '../util.js'
import { formatCount, plural } from '../text/spec-utils.js'
import { openWithPdfjs, PdfReadError, plainMessage } from './pdf-convert-engines.js'
import {
  loadPdf, headerVersion, permissionsFromP, revisionCount, isLinearized, resolve, get, nameText, textOf, decodeStream,
  pagesOf, PDFName, PDFDict, PDFStream, PDFRef, StreamTooLargeError, scanBytes,
} from './pdf-convert-pdf.js'
import { PDFDocument } from 'pdf-lib'
import {
  documentFacts, versionFeatures, contentUsage, fontsFromUsage, describeFont, pageGeometry, paperName, orientationOf,
  formatSize, pageList, UNITS, colorReport, listAttachments, safeFileName, sizeReport, SIZE_CATEGORIES, describeStream,
  structureLines, objectTypeCounts, objectSummary, streamPreview,
} from './pdf-convert-inspect.js'

export const PDF_ACCEPT = '.pdf,application/pdf'

const READ_ONLY = 'Nothing in the file is changed, and it never leaves your device.'
const ENCRYPTED_NOTE = 'An encrypted PDF that opens without a password (one that only restricts printing or copying) is decrypted in memory so it can be read. PDFs that need a password must be unlocked first.'

// The last file read, so changing an option does not read (and decrypt) the whole file again.
// Only one is kept, and only when it is not huge: the cache outlives the tool's page, and a large
// file (its bytes, a decrypted copy and the parsed objects) would hold hundreds of megabytes.
// The inspectors never change the loaded document.
const CACHE_LIMIT = 64 * 1024 * 1024
let lastRead = { file: null, promise: null }

async function readFile(files, { requirePages = true } = {}) {
  const file = files[0]
  if (!file) throw new PdfReadError('Add a PDF file.')
  if (lastRead.file !== file) {
    const promise = (async () => {
      const original = new Uint8Array(await file.arrayBuffer())
      return { file, original, ...(await loadPdf(original)) }
    })()
    lastRead = file.size <= CACHE_LIMIT ? { file, promise } : { file: null, promise: null }
    promise.catch(() => { if (lastRead.promise === promise) lastRead = { file: null, promise: null } })
    if (file.size > CACHE_LIMIT) return checkPages(await promise, requirePages)
  }
  return checkPages(await lastRead.promise, requirePages)
}

function checkPages(result, requirePages) {
  // A badly damaged file can still be parsed into a few objects; without pages there is nothing to report.
  if (requirePages && !pagesOf(result.doc).length) throw new PdfReadError('No pages could be read from this PDF. It may be damaged.', 'invalid')
  return result
}

const failure = error => ({ error: plainMessage(error, 'This PDF could not be read. It may be damaged or use features this tool does not support.') })

const yesNo = v => (v ? 'Yes' : 'No')

/** The version a reader should assume: the header's, or the catalog's /Version when that is newer. */
export function effectiveVersion(doc, bytes) {
  const header = headerVersion(bytes)
  const catalog = nameText(get(doc, doc.catalog, 'Version'))
  const num = v => (v ? Number(v) : 0)
  const effective = num(catalog) > num(header) ? catalog : header
  return { header, catalog, effective: effective || 'unknown' }
}

function describePermissions(encryption) {
  if (!encryption) return 'None'
  const p = permissionsFromP(encryption.P, encryption.R)
  if (!p) return `${encryption.method}, opens without a password`
  const blocked = []
  if (p.print === 'none') blocked.push('printing')
  else if (p.print === 'low') blocked.push('high-quality printing')
  if (!p.copy) blocked.push('copying')
  if (!p.modify) blocked.push('editing')
  if (!p.annotate) blocked.push('comments')
  if (!p.fillForms) blocked.push('filling forms')
  if (!p.assemble) blocked.push('page changes')
  return `${encryption.method}, opens without a password; ${blocked.length ? `blocks ${blocked.join(', ')}` : 'no restrictions'}`
}

const ACTION_WARNINGS = {
  Launch: 'Opens other files or programs (Launch action)',
  SubmitForm: 'Sends form data to an address (SubmitForm action)',
  ImportData: 'Imports data from another file',
  GoToR: 'Opens another PDF (remote link)',
  GoToE: 'Opens an embedded PDF',
  Sound: 'Plays sounds',
  Movie: 'Plays movies',
  Rendition: 'Plays media (Rendition action)',
  RichMediaExecute: 'Runs rich media (Flash or 3D)',
}

/** Every font dictionary in the file, described once (fast: no page content is read). */
function fontInventory(doc) {
  const fonts = []
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFDict) || nameText(get(doc, obj, 'Type')) !== 'Font') continue
    const subtype = nameText(get(doc, obj, 'Subtype'))
    if (subtype === 'CIDFontType0' || subtype === 'CIDFontType2') continue
    fonts.push(describeFont(doc, obj))
  }
  return fonts
}

// ── PDF Inspector ───────────────────────────────────────────────────────────

export const pdfInspector = {
  accept: PDF_ACCEPT,
  auto: true,
  dropLabel: 'Drop a PDF to inspect',
  notes: [READ_ONLY, ENCRYPTED_NOTE],
  async run(files) {
    try {
      const { original, doc, bytes, encryption } = await readFile(files)
      const facts = await documentFacts(doc, bytes)
      const version = effectiveVersion(doc, original)
      const fonts = fontInventory(doc)
      const notEmbedded = fonts.filter(f => f.embedded === 'no' && !f.standard).length
      const rows = []
      const labels = { CreationDate: 'Created', ModDate: 'Modified', Creator: 'Created with', Producer: 'Made into PDF by' }
      for (const [key, value] of facts.info) rows.push([labels[key] || key, value])
      if (!facts.info.length) rows.push(['Document properties', 'None (no title, author or dates)'])
      rows.push(['XMP metadata', facts.xmp ? `Yes (${formatBytes(new TextEncoder().encode(facts.xmp).length)})` : 'No'])
      rows.push(['Standards claimed', facts.standards.length ? facts.standards.join(', ') : 'None'])
      rows.push(['Page sizes', [...facts.sizes.entries()].map(([size, n]) => `${size} (${plural(n, 'page')})`).join('; ') || '—'])
      rows.push(['Encryption', describePermissions(encryption)])
      rows.push(['Tagged for accessibility', facts.tagged ? `Yes${facts.lang ? `, language ${facts.lang}` : ''}` : `No${facts.lang ? ` (language ${facts.lang})` : ''}`])
      rows.push(['Fast web view (linearized)', yesNo(isLinearized(original))])
      const revisions = revisionCount(original)
      if (revisions > 1) rows.push(['Saved on top of itself', `${formatCount(revisions)} times (older versions of changed parts are still inside)`])
      rows.push(['Bookmarks', formatCount(facts.bookmarks)])
      const annots = [...facts.annotations.entries()].sort((a, b) => b[1] - a[1])
      rows.push(['Comments, links and fields', annots.length ? `${formatCount(annots.reduce((n, [, c]) => n + c, 0))} (${annots.map(([t, c]) => `${t} ${formatCount(c)}`).join(', ')})` : 'None'])
      if (facts.links) {
        const hosts = new Set(facts.uris.map(u => { try { return new URL(u).hostname } catch { return '' } }).filter(Boolean))
        rows.push(['Web links', `${formatCount(facts.uris.length)}${hosts.size ? ` to ${plural(hosts.size, 'site')}: ${[...hosts].slice(0, 5).join(', ')}${hosts.size > 5 ? ', …' : ''}` : ''}`])
      }
      rows.push(['Form fields', facts.fields.count ? `${formatCount(facts.fields.count)}${facts.xfa ? ' (also an XFA form)' : ''}` : (facts.xfa ? 'XFA form only' : 'None')])
      if (facts.fields.signatures) rows.push(['Signature fields', `${formatCount(facts.fields.signatures)} (${formatCount(facts.fields.signed)} signed)`])
      const js = facts.javascript
      // Every place a script was found, with how many: "runs when the file opens; in bookmarks (2)".
      const scripts = js.places.map(([label, n]) => (label === 'document script' ? plural(n, 'document script') : n > 1 ? `${label} (${formatCount(n)})` : label))
      const xfaNote = js.xfa === 'unread' ? ' (the XFA form’s scripts could not be read)' : ''
      rows.push(['JavaScript', scripts.length ? `Yes: ${scripts.join('; ')}${xfaNote}` : `None found${xfaNote}`])
      for (const [action, text] of Object.entries(ACTION_WARNINGS)) if (facts.actions.has(action)) rows.push(['Action', text])
      rows.push(['Attached files', formatCount(facts.attachments)])
      rows.push(['Layers', formatCount(facts.layers)])
      rows.push(['Images', formatCount(facts.images)])
      rows.push(['Fonts', fonts.length ? `${formatCount(fonts.length)}${notEmbedded ? ` (${formatCount(notEmbedded)} not embedded)` : ', all embedded or standard'}` : 'None'])
      rows.push(['Page labels', yesNo(facts.pageLabels)])
      rows.push(['Objects', formatCount(facts.objects)])
      if (facts.id) rows.push(['Document ID', facts.id])
      const stats = [
        { label: 'Pages', value: formatCount(facts.pages) },
        { label: 'PDF version', value: version.effective },
        { label: 'File size', value: formatBytes(original.length) },
        { label: 'Encrypted', value: encryption ? 'Yes' : 'No' },
        { label: 'Images', value: formatCount(facts.images) },
        { label: 'Fonts', value: formatCount(fonts.length) },
      ]
      const warnings = []
      if (scripts.length) warnings.push('This PDF contains JavaScript (the JavaScript row says where). Some PDF readers, such as Adobe Acrobat and Reader, run it when the file is opened or used; Filezard never runs it.')
      if (facts.actions.has('Launch')) warnings.push('It can ask your viewer to open other files or programs.')
      return {
        stats,
        table: { columns: ['Property', 'Value'], rows },
        note: warnings.join(' ') || undefined,
      }
    } catch (error) {
      return failure(error)
    }
  },
}

// ── PDF Version ─────────────────────────────────────────────────────────────

export const pdfVersionChecker = {
  accept: PDF_ACCEPT,
  auto: true,
  dropLabel: 'Drop a PDF to check its version',
  notes: [READ_ONLY, ENCRYPTED_NOTE],
  async run(files) {
    try {
      const { original, doc, bytes, encryption } = await readFile(files)
      const version = effectiveVersion(doc, original)
      const facts = await documentFacts(doc, bytes)
      const features = versionFeatures(doc, original, { encryption })
      const needed = features.reduce((max, f) => {
        const v = Number.parseFloat(f.since)
        return v > max ? v : max
      }, 1.0)
      const stats = [
        { label: 'PDF version', value: version.effective },
        { label: 'File header says', value: version.header || 'missing' },
        { label: 'Standards claimed', value: facts.standards.join(', ') || 'None' },
        { label: 'Fast web view', value: yesNo(isLinearized(original)) },
      ]
      if (version.catalog) stats.splice(2, 0, { label: 'Catalog says', value: version.catalog })
      const producer = facts.info.find(([k]) => k === 'Producer')?.[1]
      const creator = facts.info.find(([k]) => k === 'Creator')?.[1]
      if (creator) stats.push({ label: 'Created with', value: creator })
      if (producer) stats.push({ label: 'Made into PDF by', value: producer })
      const declared = Number.parseFloat(version.effective) || 0
      let note
      if (declared && needed > declared + 0.001) note = `This file says it is PDF ${version.effective} but uses features from PDF ${needed.toFixed(1)}. Old readers may not show everything.`
      return {
        stats,
        table: features.length ? { columns: ['Feature used', 'Needs PDF version'], rows: features.map(f => [f.feature, f.since]) } : undefined,
        note: note || (features.length ? undefined : 'No features newer than PDF 1.3 were found.'),
      }
    } catch (error) {
      return failure(error)
    }
  },
}

// ── Fonts ───────────────────────────────────────────────────────────────────

export const pdfFontChecker = {
  accept: PDF_ACCEPT,
  auto: true,
  dropLabel: 'Drop a PDF to list its fonts',
  notes: [
    'Lists the fonts the pages use and whether each is embedded. A font that is not embedded is replaced by a similar one on computers and printers that do not have it.',
    READ_ONLY,
  ],
  async run(files, options, { signal, progress } = {}) {
    try {
      const { doc } = await readFile(files)
      const usage = await contentUsage(doc, { signal, progress })
      const fonts = fontsFromUsage(doc, usage)
      const embedded = fonts.filter(f => f.embedded !== 'no').length
      const missing = fonts.filter(f => f.embedded === 'no' && !f.standard)
      const standard = fonts.filter(f => f.embedded === 'no' && f.standard)
      const rows = fonts.map(f => [
        f.name,
        f.type,
        f.embedded === 'subset' ? 'Yes (subset)' : f.embedded === 'yes' ? 'Yes' : f.standard ? 'No (standard font)' : 'No',
        f.toUnicode || ['WinAnsiEncoding', 'MacRomanEncoding', 'StandardEncoding'].includes(f.encoding) || f.standard ? 'Yes' : 'Maybe not',
        f.encoding || '—',
        pageList(f.pages),
      ])
      const notes = []
      if (missing.length) notes.push(`${plural(missing.length, 'font is', 'fonts are')} not embedded: ${missing.map(f => f.name).join(', ')}. Embed ${missing.length === 1 ? 'it' : 'them'} when you make the PDF (for example "PDF/A" or "embed all fonts" in the save options).`)
      if (standard.length) notes.push(`${plural(standard.length, 'standard font')} (${standard.map(f => f.name).join(', ')}) ${standard.length === 1 ? 'is' : 'are'} not embedded; every PDF reader has ${standard.length === 1 ? 'it' : 'them'}.`)
      if (usage.unreadable) notes.push(`${plural(usage.unreadable, 'page')} could not be read completely, so the list may be incomplete.`)
      if (!fonts.length) notes.push('No text is drawn with fonts on any page. The pages may be scans or pictures of text.')
      return {
        stats: [
          { label: 'Fonts used', value: formatCount(fonts.length) },
          { label: 'Embedded', value: formatCount(embedded) },
          { label: 'Not embedded', value: formatCount(missing.length + standard.length) },
          { label: 'Pages', value: formatCount(usage.pages.length) },
        ],
        table: rows.length ? { columns: ['Font', 'Type', 'Embedded', 'Text can be copied', 'Encoding', 'Pages'], rows } : undefined,
        note: notes.join(' ') || undefined,
      }
    } catch (error) {
      if (error?.name === 'AbortError') return {}
      return failure(error)
    }
  },
}

// ── Page sizes ──────────────────────────────────────────────────────────────

const unitChoices = Object.entries(UNITS).map(([value, u]) => ({ value, label: u.label === 'mm' ? 'Millimetres' : u.label === 'cm' ? 'Centimetres' : u.label === 'in' ? 'Inches' : u.label === 'pt' ? 'Points (1/72 inch)' : 'Pixels at 96 dpi' }))

export const pdfPageSize = {
  accept: PDF_ACCEPT,
  auto: true,
  dropLabel: 'Drop a PDF to measure its pages',
  options: [
    { key: 'unit', label: 'Units', type: 'select', default: 'mm', choices: unitChoices },
    { key: 'list', label: 'List', type: 'select', default: 'pages', choices: [{ value: 'pages', label: 'Every page' }, { value: 'sizes', label: 'Each size once' }] },
    { key: 'boxes', label: 'Show the media, trim and bleed boxes', type: 'toggle', default: false, help: 'Printers use these to know where to cut.' },
  ],
  notes: ['Sizes are what a viewer shows: the visible area (crop box), turned when the page is rotated.', READ_ONLY],
  async run(files, options) {
    try {
      const { doc } = await readFile(files)
      const unit = UNITS[options.unit] ? options.unit : 'mm'
      const pages = pagesOf(doc).map((page, index) => ({ index, ...pageGeometry(doc, page) }))
      if (!pages.length) return { error: 'No pages were found in this PDF.' }
      const size = (w, h) => formatSize(w, h, unit)
      const rectSize = r => (r ? size(r[2] - r[0], r[3] - r[1]) : '—')
      const groups = new Map()
      for (const p of pages) {
        const key = `${size(p.width, p.height)}|${p.rotate}`
        if (!groups.has(key)) groups.set(key, { ...p, pages: [] })
        groups.get(key).pages.push(p.index)
      }
      const columns = [options.list === 'sizes' ? 'Pages' : 'Page', 'Size', 'Paper', 'Orientation', 'Rotation']
      if (options.boxes) columns.push('Media box', 'Trim box', 'Bleed box')
      const rowOf = (p, label) => {
        const row = [label, size(p.width, p.height), paperName(p.width, p.height) || 'Custom', orientationOf(p.width, p.height), p.rotate ? `${p.rotate}°` : 'None']
        if (options.boxes) row.push(rectSize(p.media), p.trim ? rectSize(p.trim) : 'Not set', p.bleed ? rectSize(p.bleed) : 'Not set')
        return row
      }
      const rows = options.list === 'sizes'
        ? [...groups.values()].map(g => rowOf(g, pageList(g.pages)))
        : pages.map(p => rowOf(p, String(p.index + 1)))
      const common = [...groups.values()].sort((a, b) => b.pages.length - a.pages.length)[0]
      const commonName = paperName(common.width, common.height)
      const units = new Set(pages.map(p => p.userUnit))
      return {
        stats: [
          { label: 'Pages', value: formatCount(pages.length) },
          { label: 'Different sizes', value: formatCount(new Set(pages.map(p => size(p.width, p.height))).size) },
          { label: 'Most common', value: `${commonName ? `${commonName} ` : ''}${orientationOf(common.width, common.height).toLowerCase()}`, hint: size(common.width, common.height) },
        ],
        table: { columns, rows },
        note: units.size > 1 || [...units][0] !== 1 ? 'Some pages set a UserUnit, so their sizes are scaled by it.' : undefined,
      }
    } catch (error) {
      return failure(error)
    }
  },
}

// ── Page counter ────────────────────────────────────────────────────────────

/** Pages in a file: pdf.js first; for password-protected files the page tree is often still readable. */
export async function countPages(bytes) {
  try {
    const doc = await openWithPdfjs(bytes)
    const n = doc.numPages
    await doc.destroy()
    return { pages: n }
  } catch (error) {
    if (error?.reason === 'password') {
      try {
        const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })
        const n = doc.getPageCount()
        if (n > 0) return { pages: n, note: 'Has a password (counted without opening it)' }
      } catch { /* fall through */ }
      return { pages: null, note: 'Has a password; the pages could not be counted' }
    }
    return { pages: null, note: error?.reason === 'invalid' ? 'Not a readable PDF' : plainMessage(error, 'Could not be read') }
  }
}

export const pdfPageCounter = {
  accept: PDF_ACCEPT,
  multiple: true,
  auto: true,
  dropLabel: 'Drop one or more PDFs to count their pages',
  notes: ['Add as many PDFs as you like; the total is shown at the top.', READ_ONLY],
  async run(files, options, { signal, progress } = {}) {
    if (!files.length) return { error: 'Add at least one PDF.' }
    const rows = []
    let total = 0
    let counted = 0
    for (let i = 0; i < files.length; i++) {
      if (signal?.aborted) return {}
      progress?.(i / files.length, `Counting ${files[i].name}`)
      const bytes = new Uint8Array(await files[i].arrayBuffer())
      const result = await countPages(bytes)
      if (result.pages !== null) { total += result.pages; counted++ }
      rows.push([files[i].name, result.pages === null ? '—' : formatCount(result.pages), formatBytes(bytes.length), result.note || ''])
    }
    const failed = files.length - counted
    return {
      stats: [
        { label: 'Total pages', value: formatCount(total) },
        { label: 'Files', value: formatCount(files.length) },
        ...(counted > 1 ? [{ label: 'Average per file', value: formatCount(Math.round(total / counted)) }] : []),
      ],
      table: { columns: ['File', 'Pages', 'Size', 'Note'], rows },
      note: failed ? `${plural(failed, 'file')} could not be counted and ${failed === 1 ? 'is' : 'are'} left out of the total.` : undefined,
    }
  },
}

// ── Colour spaces ───────────────────────────────────────────────────────────

export const pdfColorSpace = {
  accept: PDF_ACCEPT,
  auto: true,
  dropLabel: 'Drop a PDF to check its colours',
  notes: [
    'Reads the drawing instructions of every page to find the colour spaces really used by text, graphics, images and gradients.',
    READ_ONLY,
  ],
  async run(files, options, { signal, progress } = {}) {
    try {
      const { doc } = await readFile(files)
      const usage = await contentUsage(doc, { signal, progress })
      const report = await colorReport(doc, usage)
      const has = m => report.models.has(m)
      const pagesWith = m => report.perPage.filter(set => set.has(m)).length
      const models = ['CMYK', 'RGB', 'Gray', 'Spot', 'Lab'].filter(has)
      const notes = []
      if (has('RGB') && !has('CMYK') && !has('Spot')) notes.push('All colour is RGB: right for screens. A print shop that needs CMYK will convert it, which can shift some colours.')
      else if (has('RGB') && (has('CMYK') || has('Spot'))) notes.push(`RGB is mixed with print colours (on ${plural(pagesWith('RGB'), 'page')}). For professional printing, convert RGB to CMYK or check with your printer.`)
      else if (has('CMYK') && !has('RGB')) notes.push('Colour is CMYK (print colours) throughout.')
      if (report.spots.length) notes.push(`Spot colours print as separate inks: ${report.spots.join(', ')}.`)
      if (report.intents.length) notes.push(`Print condition: ${report.intents.map(i => [i.condition, i.profile?.description].filter(Boolean).join(' – ') || i.subtype).join('; ')}.`)
      if (usage.unreadable) notes.push(`${plural(usage.unreadable, 'page')} could not be read completely, so the list may be incomplete.`)
      return {
        stats: [
          { label: 'Colour models', value: models.join(', ') || 'None found' },
          { label: 'Pages with RGB', value: formatCount(pagesWith('RGB')) },
          { label: 'Pages with CMYK', value: formatCount(pagesWith('CMYK')) },
          { label: 'Spot colours', value: formatCount(report.spots.length) },
          { label: 'Pages', value: formatCount(usage.pages.length) },
        ],
        table: report.rows.length ? { columns: ['Colour space', 'Used for', 'Pages'], rows: report.rows.map(r => [r.label, r.use, pageList(r.pages)]) } : undefined,
        note: notes.join(' ') || undefined,
      }
    } catch (error) {
      if (error?.name === 'AbortError') return {}
      return failure(error)
    }
  },
}

// ── Attachments ─────────────────────────────────────────────────────────────

const ATTACHMENT_LIMIT = 300 * 1024 * 1024
const TOTAL_LIMIT = 1024 * 1024 * 1024

function uniqueNames(names) {
  const used = new Set()
  return names.map(name => {
    let candidate = name
    const dot = name.lastIndexOf('.')
    const stem = dot > 0 ? name.slice(0, dot) : name
    const ext = dot > 0 ? name.slice(dot) : ''
    for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = `${stem} (${n})${ext}`
    used.add(candidate.toLowerCase())
    return candidate
  })
}

export const pdfAttachments = {
  accept: PDF_ACCEPT,
  auto: true,
  dropLabel: 'Drop a PDF to find its attached files',
  zipName: 'attachments.zip',
  previews: false,
  notes: [
    'Finds files attached to the document or to comments on its pages, and lets you save them.',
    'Attached files can be anything, including programs. Only open ones you trust.',
    READ_ONLY,
  ],
  async run(files, options, { signal, progress } = {}) {
    try {
      const { doc } = await readFile(files)
      const found = listAttachments(doc)
      if (!found.length) return { stats: [{ label: 'Attached files', value: '0' }], note: 'This PDF has no attached files.' }
      const names = uniqueNames(found.map(a => safeFileName(a.name)))
      const outputs = []
      const rows = []
      const problems = []
      let total = 0
      for (let i = 0; i < found.length; i++) {
        if (signal?.aborted) return {}
        const a = found[i]
        progress?.(i / found.length, `Reading ${names[i]}`)
        let data = null
        try {
          data = await decodeStream(doc, a.stream, { limit: Math.min(ATTACHMENT_LIMIT, TOTAL_LIMIT - total) })
          total += data.length
        } catch (error) {
          problems.push(`${names[i]}: ${error instanceof StreamTooLargeError ? 'too large to unpack here' : 'could not be unpacked'}`)
        }
        if (data) outputs.push({ name: names[i], data, type: a.mime || 'application/octet-stream' })
        rows.push([names[i], data ? formatBytes(data.length) : (a.size ? formatBytes(a.size) : '—'), a.mime || '—', a.modified || a.created || '—', a.description || '—', a.where])
      }
      const renamed = names.filter((n, i) => n !== found[i].name).length
      const notes = []
      if (renamed) notes.push(`${plural(renamed, 'name was', 'names were')} made safe to save (folders and unusual characters removed, or a number added).`)
      if (problems.length) notes.push(`Not saved: ${problems.join('; ')}.`)
      return {
        outputs,
        stats: [
          { label: 'Attached files', value: formatCount(found.length) },
          { label: 'Total size', value: formatBytes(total) },
        ],
        table: { columns: ['File', 'Size', 'Type', 'Date', 'Description', 'Attached to'], rows },
        note: notes.join(' ') || undefined,
      }
    } catch (error) {
      if (error?.name === 'AbortError') return {}
      return failure(error)
    }
  },
}

// ── Structure ───────────────────────────────────────────────────────────────

/** Finds an object by number ("12", "12 0", "12 0 R"); returns its ref or null. */
export function findObject(doc, query) {
  const m = String(query || '').trim().match(/^(\d+)(?:\s+(\d+))?(?:\s*R)?$/i)
  if (!m) return null
  const num = Number(m[1])
  const gen = m[2] === undefined ? null : Number(m[2])
  for (const [ref] of doc.context.enumerateIndirectObjects()) {
    if (ref.objectNumber === num && (gen === null || ref.generationNumber === gen)) return ref
  }
  return null
}

export const pdfStructure = {
  accept: PDF_ACCEPT,
  auto: true,
  monospace: true,
  dropLabel: 'Drop a PDF to see its structure',
  options: [
    {
      key: 'view', label: 'Show', type: 'select', default: 'tree', choices: [
        { value: 'tree', label: 'Object tree (from the trailer)' },
        { value: 'types', label: 'Objects by type' },
        { value: 'object', label: 'One object by number' },
      ],
    },
    { key: 'depth', label: 'Levels to open', type: 'number', default: 3, min: 1, max: 8, step: 1, show: v => v.view === 'tree' },
    { key: 'object', label: 'Object number', type: 'text', default: '1', placeholder: 'e.g. 12 or 12 0', show: v => v.view === 'object' },
  ],
  notes: ['Shows how the file is built: its catalog, page tree, resources and other objects. Each object is opened once; later mentions point back to it.', READ_ONLY],
  async run(files, options) {
    try {
      // The structure of a damaged file without pages can still be worth a look.
      const { original, doc, encryption } = await readFile(files, { requirePages: false })
      if (!doc.context.enumerateIndirectObjects().length) throw new PdfReadError('No objects could be read from this PDF. It may be damaged.', 'invalid')
      const types = objectTypeCounts(doc)
      const xref = [scanBytes(original, /\/Type\s*\/XRef\b/g).length && 'stream (compressed)', scanBytes(original, /[\r\n]xref\s/g).length && 'table'].filter(Boolean)
      const stats = [
        { label: 'Objects', value: formatCount(doc.context.enumerateIndirectObjects().length) },
        { label: 'Streams', value: formatCount(types.streams) },
        { label: 'PDF version', value: effectiveVersion(doc, original).effective },
        { label: 'Cross-reference', value: xref.length ? xref.join(' and ').replace(/^./, c => c.toUpperCase()) : 'Not found' },
        { label: 'Saved', value: plural(revisionCount(original), 'time') },
        { label: 'Fast web view', value: yesNo(isLinearized(original)) },
      ]
      const note = encryption ? 'This PDF is encrypted, so it was decrypted in memory first. Object numbers can differ from those in the original file.' : undefined
      if (options.view === 'types') {
        return { stats, table: { columns: ['Object type', 'Count'], rows: types.counts.map(([t, n]) => [t, formatCount(n)]) }, note }
      }
      if (options.view === 'object') {
        const ref = findObject(doc, options.object)
        if (!ref) return { stats, error: `There is no object ${String(options.object || '').trim() || '(blank)'} in this file. Object numbers go up to ${formatCount(doc.context.largestObjectNumber)}.` }
        const obj = resolve(doc, ref)
        const { lines } = structureLines(doc, { depth: 1, root: { label: ref.toString(), value: ref } })
        let out = lines.join('\n')
        if (obj instanceof PDFStream) {
          try {
            const data = await decodeStream(doc, obj, { limit: 32 * 1024 * 1024 })
            out += `\n\nStream data (${formatCount(data.length)} bytes unpacked):\n${streamPreview(data)}`
          } catch (error) {
            out += `\n\nStream data: ${plainMessage(error, 'could not be unpacked')}`
          }
        }
        return { stats, text: out, textLabel: `Object ${ref.toString()}`, textFilename: `object-${ref.objectNumber}.txt`, monospace: true, note }
      }
      const depth = Math.min(8, Math.max(1, Math.round(Number(options.depth) || 3)))
      const { lines, cut } = structureLines(doc, { depth: depth + 1 })
      return {
        stats,
        text: lines.join('\n') + (cut ? '\n… (cut here: the tree is very large; open fewer levels or look up one object)' : ''),
        textLabel: 'Object tree',
        textFilename: 'pdf-structure.txt',
        monospace: true,
        note,
      }
    } catch (error) {
      return failure(error)
    }
  },
}

// ── Size ────────────────────────────────────────────────────────────────────

export const pdfSizeAnalyzer = {
  accept: PDF_ACCEPT,
  auto: true,
  dropLabel: 'Drop a PDF to see what makes it large',
  notes: [
    'Each image, font and page is measured by the bytes it takes in the file. Dictionaries, text strings, the cross-reference table and older versions of edited parts make up the rest.',
    READ_ONLY,
  ],
  async run(files) {
    try {
      const { original, doc, encryption } = await readFile(files)
      const report = sizeReport(doc, original.length)
      const fontNames = new Map()
      for (const [, obj] of doc.context.enumerateIndirectObjects()) {
        if (!(obj instanceof PDFDict) || nameText(get(doc, obj, 'Type')) !== 'Font') continue
        const sub = nameText(get(doc, obj, 'Subtype'))
        if (sub === 'Type0') continue
        const f = describeFont(doc, obj)
        if (f.program) fontNames.set(f.program.stream, `${f.name} (${f.type}${f.subset ? ', subset' : ''})`)
      }
      const share = bytes => (original.length ? `${Math.round((bytes / original.length) * 1000) / 10}%` : '—')
      const stats = [{ label: 'File size', value: formatBytes(original.length), hint: `${formatCount(original.length)} bytes` }]
      const ranked = Object.entries(report.totals).filter(([, t]) => t.bytes > 0).sort((a, b) => b[1].bytes - a[1].bytes)
      for (const [key, t] of ranked) stats.push({ label: SIZE_CATEGORIES[key], value: formatBytes(t.bytes), hint: `${share(t.bytes)} · ${plural(t.count, 'item')}` })
      stats.push({ label: 'Structure and text', value: formatBytes(report.structure), hint: share(report.structure) })
      const top = report.items.slice(0, 20).map(item => [
        describeStream(doc, item, fontNames),
        SIZE_CATEGORIES[item.role],
        formatBytes(item.bytes),
        share(item.bytes),
        item.pages.length ? pageList(item.pages) : '—',
      ])
      const advice = []
      const biggest = ranked[0]
      if (biggest && biggest[1].bytes > original.length * 0.5) {
        const tips = {
          images: 'Images take most of the space. Compress PDF can shrink them.',
          fonts: 'Fonts take most of the space. Embedding only the characters used (a subset) when the PDF is made keeps fonts small.',
          attachments: 'Attached files take most of the space. Extract PDF Attachments shows them.',
          content: 'Drawing instructions take most of the space: the pages hold many vector shapes or uncompressed content.',
        }
        if (tips[biggest[0]]) advice.push(tips[biggest[0]])
      }
      const revisions = revisionCount(original)
      if (revisions > 1) advice.push(`The file was saved ${formatCount(revisions)} times on top of itself; older versions of changed parts still take space. Saving it as a new file removes them.`)
      if (encryption) advice.push('The file is encrypted; it was measured after decrypting it in memory, so sizes can differ slightly from the original.')
      return {
        stats,
        table: top.length ? { columns: ['Largest items', 'Kind', 'Size', 'Share', 'Pages'], rows: top } : undefined,
        note: advice.join(' ') || undefined,
      }
    } catch (error) {
      return failure(error)
    }
  },
}

export { PDFName, PDFRef, textOf, objectSummary }
