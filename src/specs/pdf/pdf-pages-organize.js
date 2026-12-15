// Page-list tools (FileTool specs): delete, extract, extract odd or even, reverse, duplicate
// and interleave pages. Each tool works out its page order with a small pure function (tested
// on its own), then rebuilds the PDF with assemblePages, which keeps bookmarks, links and form
// fields for the pages that stay and removes everything that belonged only to dropped pages.
import {
  PDF_ACCEPT, readPdfFile, loadPdf, parsePageList, assemblePages, finishPdf, pdfOutput, pdfFileName, stemOf, guard,
  formatPageList, plural, formatCount, newDocumentLike, scopeOptions, scopePages, stopIfAborted,
} from './pdf-pages-util.js'
import { formatBytes } from '../util.js'

const indexes = n => Array.from({ length: n }, (_, i) => i)
const fromSource = (pages, source = 0) => pages.map(page => ({ source, page }))
const PAGE_LIST_HELP = 'Commas between pages. Ranges like 4-9 and 10- (to the end), and the words first, last, odd and even, work too.'
const KEEPS = 'Bookmarks, links and form fields of the pages you keep still work.'

const sizeStats = (before, after) => [
  { label: 'Original size', value: formatBytes(before) },
  { label: 'New size', value: formatBytes(after) },
]

// ── Pure page orders ───────────────────────────────────────────────────────

/** Pages left after deleting `remove` (a list of 0-based indexes). */
export function keptPages(count, remove) {
  const gone = new Set(remove)
  return indexes(count).filter(i => !gone.has(i))
}

/** Odd pages are 1, 3, 5… (indexes 0, 2, 4…); even pages are 2, 4, 6… */
export function oddEvenPages(count, which) {
  return indexes(count).filter(i => (which === 'even' ? i % 2 === 1 : i % 2 === 0))
}

export const reversedPages = count => indexes(count).reverse()

/**
 * Page order with copies: 'after' repeats each chosen page straight after itself
 * (1, 1, 2, 2); 'set' keeps the document and then adds the chosen pages again as whole sets
 * (1, 2, 3, 1, 2, 3).
 */
export function duplicatedPages(count, chosen, copies, arrange = 'after') {
  const pick = new Set(chosen)
  const extra = Math.max(0, Math.round(copies) - 1)
  if (arrange === 'set') {
    const set = indexes(count).filter(i => pick.has(i))
    const out = indexes(count)
    for (let k = 0; k < extra; k++) out.push(...set)
    return out
  }
  const out = []
  for (let i = 0; i < count; i++) {
    out.push(i)
    if (pick.has(i)) for (let k = 0; k < extra; k++) out.push(i)
  }
  return out
}

/**
 * Alternates two sets of pages, `chunk` pages from each in turn; leftover pages of the longer
 * set go at the end. With reverseSecond the second set is taken last page first (the backs of
 * a stack that was flipped before scanning). Returns [{ set: 0 | 1, page }].
 */
export function interleavedPages(firstCount, secondCount, { chunk = 1, reverseSecond = false } = {}) {
  const step = Math.max(1, Math.round(chunk) || 1)
  const a = indexes(firstCount)
  const b = indexes(secondCount)
  if (reverseSecond) b.reverse()
  const out = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    for (let k = 0; k < step && i < a.length; k++) out.push({ set: 0, page: a[i++] })
    for (let k = 0; k < step && j < b.length; k++) out.push({ set: 1, page: b[j++] })
  }
  return out
}

/** A file name for a group of pages: page-7, pages-4-9 or part-2. */
function groupSuffix(group, n) {
  if (group.length === 1) return `page-${group[0] + 1}`
  const ascending = group.every((p, i) => i === 0 || p === group[i - 1] + 1)
  return ascending ? `pages-${group[0] + 1}-${group[group.length - 1] + 1}` : `part-${n}`
}

// ── Delete ─────────────────────────────────────────────────────────────────

export const deletePages = {
  accept: PDF_ACCEPT,
  dropLabel: 'Drop a PDF to delete pages from',
  actionLabel: 'Delete pages',
  options: [
    { key: 'pages', label: 'Pages to delete', type: 'text', default: '', placeholder: 'e.g. 2, 5-7, last', wide: true, help: PAGE_LIST_HELP },
  ],
  notes: [
    'Deleted pages are removed from the file itself, not just hidden, along with the bookmarks, links, form fields and accessibility tags that belonged only to them.',
    KEEPS,
  ],
  async run(files, options, { progress, signal } = {}) {
    return guard(async () => {
      progress?.(0.1, 'Reading the PDF')
      const { doc, bytes, name } = await readPdfFile(files[0])
      const count = doc.getPageCount()
      const parsed = parsePageList(options.pages, count)
      if (parsed.error) return { error: parsed.error }
      const remove = new Set(parsed.pages)
      if (remove.size >= count) return { error: `That would delete all ${plural(count, 'page')}. Keep at least one page.` }
      stopIfAborted(signal)
      assemblePages(doc, [doc], fromSource(keptPages(count, remove)), { signal })
      progress?.(0.6, 'Saving')
      const data = await finishPdf(doc)
      return {
        outputs: [pdfOutput(pdfFileName(name, 'pages-deleted'), data)],
        stats: [
          { label: 'Pages before', value: formatCount(count) },
          { label: 'Deleted', value: formatCount(remove.size) },
          { label: 'Pages left', value: formatCount(count - remove.size) },
          ...sizeStats(bytes.length, data.length),
        ],
        note: `Deleted ${remove.size === 1 ? 'page' : 'pages'} ${formatPageList([...remove])}.`,
      }
    })
  },
}

// ── Extract ────────────────────────────────────────────────────────────────

export const extractPages = {
  accept: PDF_ACCEPT,
  dropLabel: 'Drop a PDF to take pages from',
  actionLabel: 'Extract pages',
  options: [
    {
      key: 'pages', label: 'Pages to extract', type: 'text', default: '', placeholder: 'e.g. 1-3, 7, 10-', wide: true,
      help: `Pages are saved in the order you type them. ${PAGE_LIST_HELP}`,
    },
    {
      key: 'split', label: 'Save as', type: 'select', default: 'one',
      choices: [
        { value: 'one', label: 'One PDF with all of them' },
        { value: 'groups', label: 'One PDF for each comma-separated part' },
        { value: 'each', label: 'One PDF for every page' },
      ],
    },
  ],
  notes: [
    'Your original file is not changed: the pages are copied into a new PDF.',
    'When pages are saved as separate PDFs, bookmarks and form fields stay behind; links between pages of the same file keep working.',
  ],
  async run(files, options, { progress, signal } = {}) {
    return guard(async () => {
      progress?.(0.05, 'Reading the PDF')
      const { doc, name } = await readPdfFile(files[0])
      const count = doc.getPageCount()
      const parsed = parsePageList(options.pages, count)
      if (parsed.error) return { error: parsed.error }
      if (options.split === 'one') {
        assemblePages(doc, [doc], fromSource(parsed.pages), { signal })
        progress?.(0.6, 'Saving')
        const data = await finishPdf(doc)
        return {
          outputs: [pdfOutput(pdfFileName(name, 'extracted'), data)],
          stats: [
            { label: 'Pages in the original', value: formatCount(count) },
            { label: 'Pages extracted', value: formatCount(parsed.pages.length) },
          ],
        }
      }
      const groups = options.split === 'each' ? [...new Set(parsed.pages)].map(p => [p]) : parsed.groups
      if (groups.length > 1000) return { error: `That would make ${formatCount(groups.length)} files; the limit is 1,000 at a time.` }
      const outputs = []
      for (let n = 0; n < groups.length; n++) {
        stopIfAborted(signal)
        progress?.(0.05 + (n / groups.length) * 0.95, `Saving file ${n + 1} of ${groups.length}`)
        const out = await newDocumentLike(doc)
        assemblePages(out, [doc], fromSource(groups[n]), { signal })
        outputs.push(pdfOutput(`${stemOf(name)}-${groupSuffix(groups[n], n + 1)}.pdf`, await finishPdf(out)))
      }
      return {
        outputs,
        stats: [
          { label: 'Pages in the original', value: formatCount(count) },
          { label: 'Files made', value: formatCount(outputs.length) },
        ],
      }
    })
  },
}

// ── Odd or even ────────────────────────────────────────────────────────────

export const extractOddEven = {
  accept: PDF_ACCEPT,
  dropLabel: 'Drop a PDF to split into odd and even pages',
  actionLabel: 'Extract pages',
  options: [
    {
      key: 'which', label: 'Pages to keep', type: 'select', default: 'odd',
      choices: [
        { value: 'odd', label: 'Odd pages (1, 3, 5…)' },
        { value: 'even', label: 'Even pages (2, 4, 6…)' },
        { value: 'both', label: 'Both, as two separate PDFs' },
      ],
    },
  ],
  notes: [
    'Handy for printing double-sided by hand: print the odd pages, put the stack back in the printer, then print the even pages.',
    'Your original file is not changed. ' + KEEPS,
  ],
  async run(files, options, { progress, signal } = {}) {
    return guard(async () => {
      progress?.(0.1, 'Reading the PDF')
      const { doc, bytes, name } = await readPdfFile(files[0])
      const count = doc.getPageCount()
      const wanted = options.which === 'both' ? ['odd', 'even'] : [options.which === 'even' ? 'even' : 'odd']
      if (wanted.includes('even') && count < 2) return { error: 'This PDF has only one page, so it has no even pages.' }
      const outputs = []
      for (const which of wanted) {
        stopIfAborted(signal)
        const target = outputs.length ? await loadPdf(bytes, name) : doc
        assemblePages(target, [target], fromSource(oddEvenPages(count, which)), { signal })
        progress?.(0.3 + outputs.length * 0.35, `Saving the ${which} pages`)
        outputs.push(pdfOutput(pdfFileName(name, `${which}-pages`), await finishPdf(target)))
      }
      return {
        outputs,
        stats: [
          { label: 'Pages in the original', value: formatCount(count) },
          { label: 'Odd pages', value: formatCount(Math.ceil(count / 2)) },
          { label: 'Even pages', value: formatCount(Math.floor(count / 2)) },
        ],
      }
    })
  },
}

// ── Reverse ────────────────────────────────────────────────────────────────

export const reversePages = {
  accept: PDF_ACCEPT,
  dropLabel: 'Drop a PDF to reverse its page order',
  actionLabel: 'Reverse pages',
  notes: [
    'The last page becomes the first. Useful for scans fed in the wrong way round, or printers that stack pages face up.',
    KEEPS,
  ],
  async run(files, options, { progress, signal } = {}) {
    return guard(async () => {
      progress?.(0.1, 'Reading the PDF')
      const { doc, name } = await readPdfFile(files[0])
      const count = doc.getPageCount()
      assemblePages(doc, [doc], fromSource(reversedPages(count)), { signal })
      progress?.(0.6, 'Saving')
      const data = await finishPdf(doc)
      return {
        outputs: [pdfOutput(pdfFileName(name, 'reversed'), data)],
        stats: [{ label: 'Pages', value: formatCount(count) }],
        note: count === 1 ? 'This PDF has only one page, so its order stays the same.' : undefined,
      }
    })
  },
}

// ── Duplicate ──────────────────────────────────────────────────────────────

export const duplicatePages = {
  accept: PDF_ACCEPT,
  dropLabel: 'Drop a PDF to duplicate pages in',
  actionLabel: 'Duplicate pages',
  options: [
    { key: 'copies', label: 'Copies of each page', type: 'number', default: 2, min: 2, max: 100, step: 1, help: 'How many times each page appears, the original included.' },
    {
      key: 'arrange', label: 'Where the copies go', type: 'select', default: 'after',
      choices: [
        { value: 'after', label: 'Right after each page (1, 1, 2, 2)' },
        { value: 'set', label: 'As whole sets at the end (1, 2, 1, 2)' },
      ],
    },
    ...scopeOptions({ label: 'Pages to copy', scopes: ['all', 'odd', 'even', 'first', 'last', 'custom'] }),
  ],
  notes: [
    'Copies share the original page’s images and fonts, so the file grows only a little.',
    KEEPS,
  ],
  async run(files, options, { progress, signal } = {}) {
    return guard(async () => {
      progress?.(0.1, 'Reading the PDF')
      const { doc, name } = await readPdfFile(files[0])
      const count = doc.getPageCount()
      const chosen = scopePages(options.scope, options.pageList, count)
      if (chosen.error) return { error: chosen.error }
      const order = duplicatedPages(count, chosen.pages, options.copies, options.arrange)
      assemblePages(doc, [doc], fromSource(order), { signal })
      progress?.(0.6, 'Saving')
      const data = await finishPdf(doc)
      return {
        outputs: [pdfOutput(pdfFileName(name, 'duplicated'), data)],
        stats: [
          { label: 'Pages before', value: formatCount(count) },
          { label: 'Pages after', value: formatCount(order.length) },
        ],
      }
    })
  },
}

// ── Interleave ─────────────────────────────────────────────────────────────

export const interleavePages = {
  accept: PDF_ACCEPT,
  multiple: true,
  maxFiles: 2,
  ordered: true,
  dropLabel: 'Drop two PDFs, or one scan with all fronts first and then all backs',
  actionLabel: 'Interleave pages',
  options: [
    {
      key: 'mode', label: 'Pages come from', type: 'select', default: 'files',
      choices: [
        { value: 'files', label: 'Two PDFs: a page from each in turn' },
        { value: 'halves', label: 'One PDF: its first half, then its second half' },
      ],
    },
    {
      key: 'reverseSecond', label: 'Reverse the second set', type: 'toggle', default: false,
      help: 'Turn on when the backs were scanned from the last page to the first (a flipped stack).',
    },
    { key: 'chunk', label: 'Pages taken from each set in turn', type: 'number', default: 1, min: 1, max: 100, step: 1 },
  ],
  notes: [
    'Scanned a double-sided document on a one-sided scanner? Scan the fronts, flip the stack, scan the backs, then interleave the two scans with “Reverse the second set” on.',
    'When one set is longer, its extra pages go at the end.',
  ],
  async run(files, options, { progress, signal } = {}) {
    return guard(async () => {
      progress?.(0.05, 'Reading the PDFs')
      if (options.mode === 'halves') {
        const { doc, name } = await readPdfFile(files[0])
        const count = doc.getPageCount()
        if (count < 2) return { error: 'This PDF has only one page, so there is nothing to interleave.' }
        const first = Math.ceil(count / 2)
        const order = interleavedPages(first, count - first, options).map(({ set, page }) => (set === 0 ? page : first + page))
        assemblePages(doc, [doc], fromSource(order), { signal })
        progress?.(0.6, 'Saving')
        const data = await finishPdf(doc)
        const notes = []
        if (files.length > 1) notes.push('Only the first PDF was used. Choose “Two PDFs” to interleave two files.')
        if (count % 2) notes.push('The PDF has an odd number of pages, so the first half has one page more.')
        return {
          outputs: [pdfOutput(pdfFileName(name, 'interleaved'), data)],
          stats: [
            { label: 'First half', value: plural(first, 'page') },
            { label: 'Second half', value: plural(count - first, 'page') },
          ],
          note: notes.join(' ') || undefined,
        }
      }
      if (files.length < 2) return { error: 'Add a second PDF to interleave with, or choose “One PDF: its first half, then its second half”.' }
      const a = await readPdfFile(files[0])
      const b = await readPdfFile(files[1])
      stopIfAborted(signal)
      const countA = a.doc.getPageCount()
      const countB = b.doc.getPageCount()
      const order = interleavedPages(countA, countB, options)
      assemblePages(a.doc, [a.doc, b.doc], order.map(({ set, page }) => ({ source: set, page })), { signal })
      progress?.(0.6, 'Saving')
      const data = await finishPdf(a.doc)
      const [long, short] = countA > countB ? [a, b] : [b, a]
      const longer = countA === countB ? '' : `${long.name} has ${plural(Math.abs(countA - countB), 'more page')} than ${short.name}; its leftover pages go at the end.`
      return {
        outputs: [pdfOutput(pdfFileName(a.name, 'interleaved'), data)],
        stats: [
          { label: 'First PDF', value: plural(countA, 'page') },
          { label: 'Second PDF', value: plural(countB, 'page') },
          { label: 'Result', value: plural(order.length, 'page') },
        ],
        note: longer || undefined,
      }
    })
  },
}
