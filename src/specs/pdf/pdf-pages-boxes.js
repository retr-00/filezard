// Page-box tools (FileTool specs): crop, resize and add margins.
// Sizes and margins are measured on the page as displayed, so "top" is the top the reader
// sees even when a page is rotated. Content that moves or scales is transformed as vectors
// (text stays sharp and selectable), and links and comments move with it.
import {
  pushGraphicsState, popGraphicsState, concatTransformationMatrix, rectangle, clip, endPath,
} from 'pdf-lib'
import {
  PDF_ACCEPT, readPdfFile, pdfOutput, pdfFileName, guard, formatCount, plural, scopeOptions, scopePages, UNIT_CHOICES,
  toPoints, fromPoints, PAPER_SIZES, paperChoices, pageFrame, marginsToPdf, wrapPageContent, transformAnnotations,
  dropProductionBoxes, stopIfAborted, PdfToolError,
} from './pdf-pages-util.js'

const MIN_SIDE = 18 // points (a quarter inch): smaller pages are refused
const MAX_SIDE = 14400 // points: the largest page PDF readers accept (200 inches)
const UNIT_SHORT = { mm: 'mm', in: 'in', pt: 'pt' }

// Number fields measured in the unit chosen in the Unit option show that unit ('mm', 'in' or 'pt').
const chosenUnit = values => UNIT_SHORT[values?.unit] || 'mm'

const sideFields = (value, label) => ['top', 'bottom', 'left', 'right'].map(side => ({
  key: side, label: label(side), type: 'number', default: value, min: 0, max: 5000, step: 1, unit: chosenUnit,
}))

const unitOption = { key: 'unit', label: 'Unit', type: 'select', default: 'mm', choices: UNIT_CHOICES }

function marginsIn(options, mirror = false) {
  const unit = options.unit || 'mm'
  const margins = {
    top: toPoints(options.top, unit), bottom: toPoints(options.bottom, unit),
    left: toPoints(options.left, unit), right: toPoints(options.right, unit),
  }
  return mirror ? { ...margins, left: margins.right, right: margins.left } : margins
}

const sizeText = (frame, unit) => `${fromPoints(frame.displayWidth, unit)} × ${fromPoints(frame.displayHeight, unit)} ${UNIT_SHORT[unit] || 'mm'}`

/** Clips the page's old visible area and moves its content: (x, y) -> (s*x + tx, s*y + ty). */
function moveContent(page, frame, s = 1, tx = 0, ty = 0) {
  wrapPageContent(page, [
    pushGraphicsState(),
    concatTransformationMatrix(s, 0, 0, s, tx, ty),
    rectangle(frame.x0, frame.y0, frame.width, frame.height),
    clip(),
    endPath(),
  ], [popGraphicsState()])
  if (s !== 1 || tx || ty) transformAnnotations(page, s, tx, ty)
}

function setBoxes(page, x, y, width, height) {
  page.setMediaBox(x, y, width, height)
  page.setCropBox(x, y, width, height)
  dropProductionBoxes(page)
}

// ── Crop ───────────────────────────────────────────────────────────────────

/** The new CropBox { x, y, width, height } after taking display margins (points) off a page. */
export function croppedBox(frame, margins) {
  const m = marginsToPdf(margins, frame.rotation)
  return { x: frame.x0 + m.left, y: frame.y0 + m.bottom, width: frame.width - m.left - m.right, height: frame.height - m.top - m.bottom }
}

export const cropPdf = {
  accept: PDF_ACCEPT,
  dropLabel: 'Drop a PDF to crop',
  actionLabel: 'Crop pages',
  options: [
    ...sideFields(10, side => `Cut from the ${side}`),
    unitOption,
    ...scopeOptions({ label: 'Pages to crop', scopes: ['all', 'odd', 'even', 'first', 'skip-first', 'custom'] }),
  ],
  notes: [
    'Cropping hides the edges of the pages. The hidden part is still inside the file, so do not use cropping to remove private information.',
    'Measured on the page as you see it, even when a page is rotated.',
  ],
  async run(files, options, { progress, signal } = {}) {
    return guard(async () => {
      progress?.(0.1, 'Reading the PDF')
      const { doc, name } = await readPdfFile(files[0])
      const pages = doc.getPages()
      const chosen = scopePages(options.scope, options.pageList, pages.length)
      if (chosen.error) return { error: chosen.error }
      const margins = marginsIn(options)
      if (!Object.values(margins).some(v => v > 0)) return { error: 'Enter how much to cut from at least one side.' }
      let firstFrame = null
      for (const index of chosen.pages) {
        stopIfAborted(signal)
        const page = pages[index]
        const frame = pageFrame(page)
        const box = croppedBox(frame, margins)
        if (box.width < MIN_SIDE || box.height < MIN_SIDE) {
          throw new PdfToolError(`That cuts away all of page ${index + 1}, which is ${sizeText(frame, options.unit)}. Use smaller numbers.`)
        }
        page.setCropBox(box.x, box.y, box.width, box.height)
        firstFrame ||= pageFrame(page)
      }
      progress?.(0.6, 'Saving')
      const data = await doc.save()
      return {
        outputs: [pdfOutput(pdfFileName(name, 'cropped'), data)],
        stats: [
          { label: 'Pages cropped', value: formatCount(chosen.pages.length) },
          { label: 'New size', value: sizeText(firstFrame, options.unit), hint: chosen.pages.length > 1 ? `page ${chosen.pages[0] + 1}` : undefined },
        ],
      }
    })
  },
}

// ── Resize ─────────────────────────────────────────────────────────────────

/** Target size as displayed [width, height] for a page, honouring the orientation choice. */
export function targetSize([w, h], orientation, frame) {
  const long = Math.max(w, h)
  const short = Math.min(w, h)
  const landscape = orientation === 'landscape' || (orientation === 'match' && frame.displayWidth > frame.displayHeight)
  return landscape ? [long, short] : [short, long]
}

/**
 * How to resize a page to `target` (as displayed): the new MediaBox size in PDF units and the
 * content transform. With fit, content is scaled to fit and centred; otherwise it keeps its
 * size and is centred.
 */
export function resizePlan(frame, target, fit = true) {
  const turned = frame.rotation % 180 !== 0
  const width = turned ? target[1] : target[0]
  const height = turned ? target[0] : target[1]
  const s = fit ? Math.min(width / frame.width, height / frame.height) : 1
  return { width, height, s, tx: (width - s * frame.width) / 2 - s * frame.x0, ty: (height - s * frame.height) / 2 - s * frame.y0 }
}

export const resizePdf = {
  accept: PDF_ACCEPT,
  dropLabel: 'Drop a PDF to change its page size',
  actionLabel: 'Resize pages',
  options: [
    { key: 'size', label: 'New page size', type: 'select', default: 'a4', wide: true, choices: [...paperChoices(['a4', 'letter', 'legal', 'a3', 'a5', 'b5', 'tabloid']), { value: 'custom', label: 'Custom size' }] },
    { key: 'width', label: 'Width', type: 'number', default: 210, min: 1, max: 20000, step: 1, unit: chosenUnit, show: v => v.size === 'custom' },
    { key: 'height', label: 'Height', type: 'number', default: 297, min: 1, max: 20000, step: 1, unit: chosenUnit, show: v => v.size === 'custom' },
    { ...unitOption, show: v => v.size === 'custom' },
    {
      key: 'orientation', label: 'Orientation', type: 'select', default: 'match',
      choices: [
        { value: 'match', label: 'Same as each page' },
        { value: 'portrait', label: 'Portrait' },
        { value: 'landscape', label: 'Landscape' },
      ],
    },
    {
      key: 'scaling', label: 'Content', type: 'select', default: 'fit',
      choices: [
        { value: 'fit', label: 'Scale to fit the new size' },
        { value: 'none', label: 'Keep its size, centred (edges may be cut off)' },
      ],
    },
  ],
  notes: ['Pages keep their proportions, so a little white space can appear at two edges. Text stays sharp and selectable, and links move with the content.'],
  async run(files, options, { progress, signal } = {}) {
    return guard(async () => {
      let size
      if (options.size === 'custom') {
        size = [toPoints(options.width, options.unit), toPoints(options.height, options.unit)]
        if (size.some(v => !(v >= MIN_SIDE))) return { error: 'The custom size is too small. Pages must be at least a quarter of an inch (6.4 mm) on each side.' }
        if (size.some(v => v > MAX_SIDE)) return { error: 'The custom size is too large. PDF pages can be at most 200 inches (5,080 mm) on each side.' }
      } else {
        size = (PAPER_SIZES[options.size] || PAPER_SIZES.a4).size
      }
      progress?.(0.1, 'Reading the PDF')
      const { doc, name } = await readPdfFile(files[0])
      const pages = doc.getPages()
      for (const page of pages) {
        stopIfAborted(signal)
        const frame = pageFrame(page)
        const plan = resizePlan(frame, targetSize(size, options.orientation, frame), options.scaling !== 'none')
        moveContent(page, frame, plan.s, plan.tx, plan.ty)
        setBoxes(page, 0, 0, plan.width, plan.height)
      }
      progress?.(0.6, 'Saving')
      const data = await doc.save()
      const label = options.size === 'custom'
        ? `${fromPoints(Math.min(...size), options.unit)} × ${fromPoints(Math.max(...size), options.unit)} ${UNIT_SHORT[options.unit] || 'mm'}`
        : PAPER_SIZES[options.size].label
      return {
        outputs: [pdfOutput(pdfFileName(name, 'resized'), data)],
        stats: [
          { label: 'Pages resized', value: formatCount(pages.length) },
          { label: 'New size', value: label },
        ],
      }
    })
  },
}

// ── Margins ────────────────────────────────────────────────────────────────

/**
 * Adding display margins (points) to a page. 'grow' makes the page bigger around the content;
 * 'shrink' keeps the page and scales the content into the space left. Returns the new box
 * (PDF units) and the content transform.
 */
export function marginPlan(frame, margins, mode = 'grow') {
  const m = marginsToPdf(margins, frame.rotation)
  if (mode === 'shrink') {
    const width = frame.width - m.left - m.right
    const height = frame.height - m.top - m.bottom
    if (!(width >= MIN_SIDE && height >= MIN_SIDE)) return null
    const s = Math.min(width / frame.width, height / frame.height)
    return {
      box: { x: frame.x0, y: frame.y0, width: frame.width, height: frame.height },
      s,
      tx: frame.x0 + m.left + (width - s * frame.width) / 2 - s * frame.x0,
      ty: frame.y0 + m.bottom + (height - s * frame.height) / 2 - s * frame.y0,
    }
  }
  const width = frame.width + m.left + m.right
  const height = frame.height + m.top + m.bottom
  if (width > MAX_SIDE || height > MAX_SIDE) return null
  return { box: { x: frame.x0 - m.left, y: frame.y0 - m.bottom, width, height }, s: 1, tx: 0, ty: 0 }
}

export const addMargins = {
  accept: PDF_ACCEPT,
  dropLabel: 'Drop a PDF to add margins to',
  actionLabel: 'Add margins',
  options: [
    {
      key: 'mode', label: 'Make room by', type: 'select', default: 'grow', wide: true,
      choices: [
        { value: 'grow', label: 'Making the pages bigger (content keeps its size)' },
        { value: 'shrink', label: 'Shrinking the content (pages keep their size)' },
      ],
    },
    ...sideFields(15, side => `${side[0].toUpperCase()}${side.slice(1)} margin`),
    unitOption,
    { key: 'mirror', label: 'Swap left and right on even pages', type: 'toggle', default: false, help: 'For double-sided printing and binding: the wider margin stays on the inside.' },
    ...scopeOptions({ label: 'Pages', scopes: ['all', 'odd', 'even', 'custom'] }),
  ],
  notes: ['Margins are white space measured on the page as you see it. Text stays sharp and selectable, and links move with the content.'],
  async run(files, options, { progress, signal } = {}) {
    return guard(async () => {
      progress?.(0.1, 'Reading the PDF')
      const { doc, name } = await readPdfFile(files[0])
      const pages = doc.getPages()
      const chosen = scopePages(options.scope, options.pageList, pages.length)
      if (chosen.error) return { error: chosen.error }
      if (!Object.values(marginsIn(options)).some(v => v > 0)) return { error: 'Enter a margin for at least one side.' }
      for (const index of chosen.pages) {
        stopIfAborted(signal)
        const page = pages[index]
        const frame = pageFrame(page)
        const plan = marginPlan(frame, marginsIn(options, options.mirror && index % 2 === 1), options.mode)
        if (!plan) {
          throw new PdfToolError(options.mode === 'shrink'
            ? `The margins leave no room on page ${index + 1}, which is ${sizeText(frame, options.unit)}. Use smaller numbers.`
            : `Page ${index + 1} would be larger than PDF readers allow (200 inches). Use smaller margins.`)
        }
        moveContent(page, frame, plan.s, plan.tx, plan.ty)
        setBoxes(page, plan.box.x, plan.box.y, plan.box.width, plan.box.height)
      }
      progress?.(0.6, 'Saving')
      const data = await doc.save()
      const sample = pageFrame(pages[chosen.pages[0]])
      return {
        outputs: [pdfOutput(pdfFileName(name, 'margins'), data)],
        stats: [
          { label: 'Pages changed', value: formatCount(chosen.pages.length) },
          { label: options.mode === 'shrink' ? 'Page size' : 'New page size', value: sizeText(sample, options.unit), hint: chosen.pages.length > 1 ? `page ${chosen.pages[0] + 1}` : undefined },
        ],
        note: chosen.pages.length < pages.length ? `${plural(pages.length - chosen.pages.length, 'page')} left as ${pages.length - chosen.pages.length === 1 ? 'it was' : 'they were'}.` : undefined,
      }
    })
  },
}
