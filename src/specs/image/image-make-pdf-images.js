// Extract Images from PDF (FileTool spec).
// pdf.js reads every page's drawing instructions; each picture drawn on a page (not the
// page itself, not vector drawings) is decoded by pdf.js, whatever its compression,
// colours or transparency mask, and saved as a PNG or JPEG. extractPdfImages() takes the
// pdf.js module as an argument, so Node tests run it with pdf.js's Node build; the
// browser loads pdf.js with its worker only when a file is processed. JPEG 2000 pictures
// (common in scanned PDFs) need pdf.js's WebAssembly decoder, which BundledWasmFactory
// serves from the app's own files. Pictures pdf.js still cannot decode are counted and
// reported, never dropped silently.
import { clampNumber, baseName, mimeOf, qualityOf, EXTENSION, formatOption, qualityOption } from './image-make-draw.js'
import { createCanvas, canvasToBlob, canvasFromPixels, pixelsOf } from './image-make-raster.js'
import { crc32 } from '../files/files-util.js'
import { pdfjsAssetParams } from '../../utils/pdfUtils.js'

export const MAX_PDF_IMAGES = 2000

// pdf.js pixel layouts (ImageKind): 1 bit per pixel grey, RGB, RGBA.
const GRAYSCALE_1BPP = 1
const RGB_24BPP = 2
const RGBA_32BPP = 3

/** RGBA pixels from a pdf.js image object ({ width, height, kind, data }). */
export function toRgba(img) {
  const { width, height, kind, data } = img
  const pixels = width * height
  if (kind === RGBA_32BPP || data.length === pixels * 4) return new Uint8ClampedArray(data.buffer, data.byteOffset, pixels * 4)
  const out = new Uint8ClampedArray(pixels * 4)
  if (kind === RGB_24BPP || data.length === pixels * 3) {
    for (let p = 0, s = 0, d = 0; p < pixels; p++, s += 3, d += 4) {
      out[d] = data[s]
      out[d + 1] = data[s + 1]
      out[d + 2] = data[s + 2]
      out[d + 3] = 255
    }
    return out
  }
  if (kind === GRAYSCALE_1BPP) {
    // Rows start on a byte; a set bit is white.
    const rowBytes = (width + 7) >> 3
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const on = (data[y * rowBytes + (x >> 3)] >> (7 - (x & 7))) & 1
        const d = (y * width + x) * 4
        out[d] = out[d + 1] = out[d + 2] = on ? 255 : 0
        out[d + 3] = 255
      }
    }
    return out
  }
  throw new Error('An image in this PDF is stored in a way that could not be read.')
}

const IMAGE_OPS = ['paintImageXObject', 'paintImageXObjectRepeat', 'paintInlineImageXObject']

/**
 * A decoded picture from pdf.js. Resolves null when pdf.js could not decode it (it sends
 * null for those) or gives no answer in time; rejects only when the run is stopped.
 */
function getObject(store, id, { signal, timeoutMs = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    let timer = null
    const onAbort = () => finish(null, signal.reason ?? new Error('Stopped.'))
    function finish(value, error) {
      clearTimeout(timer)
      signal?.removeEventListener?.('abort', onAbort)
      if (error) reject(error)
      else resolve(value ?? null)
    }
    if (signal?.aborted) { onAbort(); return }
    timer = setTimeout(() => finish(null), timeoutMs)
    signal?.addEventListener?.('abort', onAbort, { once: true })
    store.get(id, value => finish(value))
  })
}

/** Where the bundler put pdf.js's WebAssembly decoders (written out so each file is copied into the build). */
function bundledWasmUrl(filename) {
  if (filename === 'openjpeg.wasm') return new URL('pdfjs-dist/wasm/openjpeg.wasm', import.meta.url).href
  return null
}

/**
 * pdf.js asks for its JPEG 2000 decoder by file name through this class (the WasmFactory
 * option of getDocument). It loads the copy that ships with the app from the same site;
 * nothing is fetched from anywhere else. Other decoders are refused, and pdf.js then uses
 * its built-in JavaScript ones.
 */
export class BundledWasmFactory {
  async fetch({ filename } = {}) {
    const url = bundledWasmUrl(filename)
    if (!url) throw new Error(`No bundled decoder called ${filename}.`)
    const response = await fetch(url)
    if (!response.ok) throw new Error(`The decoder ${filename} could not be loaded.`)
    return new Uint8Array(await response.arrayBuffer())
  }
}

/**
 * Finds the pictures drawn on each page. Calls onImage({ page, index, id, width, height,
 * image }) for each one, where image is pdf.js's object: { width, height, kind, data } or
 * { width, height, bitmap }. A picture used on several pages is reported once unless
 * `repeats` is set. WasmFactory is passed to pdf.js (see BundledWasmFactory).
 * Returns { pages, found, skipped, repeated, failed, capped }: failed counts pictures pdf.js
 * could not decode.
 */
export async function extractPdfImages(pdfjs, data, { minSize = 0, repeats = false, onImage, progress, signal, password, WasmFactory } = {}) {
  const ops = Object.fromEntries(IMAGE_OPS.map(name => [pdfjs.OPS[name], name]))
  const task = pdfjs.getDocument({
    data, verbosity: 0, isEvalSupported: false,
    // CMaps and standard fonts the site ships (empty in Node tests).
    ...pdfjsAssetParams(),
    ...(password ? { password } : {}),
    ...(WasmFactory ? { WasmFactory } : {}),
  })
  let pdf
  try {
    pdf = await task.promise
  } catch (e) {
    // A file that does not open still has a worker running: end it.
    await Promise.resolve(task.destroy?.()).catch(() => {})
    throw e
  }
  const seen = new Set()
  let found = 0
  let skipped = 0
  let repeated = 0
  let failed = 0
  try {
    for (let n = 1; n <= pdf.numPages; n++) {
      signal?.throwIfAborted?.()
      progress?.((n - 1) / pdf.numPages, `Page ${n} of ${pdf.numPages}`)
      const page = await pdf.getPage(n)
      const list = await page.getOperatorList()
      let index = 0
      for (let i = 0; i < list.fnArray.length; i++) {
        const op = ops[list.fnArray[i]]
        if (!op) continue
        const args = list.argsArray[i]
        let image
        let id = null
        if (op === 'paintInlineImageXObject') {
          image = args[0]
        } else {
          id = args[0]
          if (seen.has(id) && !repeats) { repeated++; continue }
          seen.add(id)
          const store = typeof id === 'string' && id.startsWith('g_') ? page.commonObjs : page.objs
          image = await getObject(store, id, { signal })
        }
        if (!image) { failed++; continue }
        if (!(image.width > 0) || !(image.height > 0)) continue
        if (image.width < minSize || image.height < minSize) { skipped++; continue }
        found++
        index++
        await onImage?.({ page: n, index, id, width: image.width, height: image.height, image })
        if (found >= MAX_PDF_IMAGES) return { pages: pdf.numPages, found, skipped, repeated, failed, capped: true }
      }
      page.cleanup()
    }
    return { pages: pdf.numPages, found, skipped, repeated, failed, capped: false }
  } finally {
    await pdf.destroy()
  }
}

let pdfjsPromise = null

/** pdf.js for the browser, with its worker. */
function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist').then((lib) => {
      if (!lib.GlobalWorkerOptions.workerSrc) {
        lib.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.mjs', import.meta.url).toString()
      }
      return lib
    }).catch((e) => {
      pdfjsPromise = null
      throw e
    })
  }
  return pdfjsPromise
}

/** A canvas holding a pdf.js image object: an ImageBitmap, or its pixels already made RGBA. */
function canvasOf(image, rgba) {
  if (image.bitmap) {
    const canvas = createCanvas(image.width, image.height)
    canvas.getContext('2d').drawImage(image.bitmap, 0, 0, image.width, image.height)
    return canvas
  }
  return canvasFromPixels({ data: rgba, width: image.width, height: image.height })
}

/** Plain words for pdf.js errors. */
export function pdfError(e) {
  const name = e?.name || ''
  if (name === 'PasswordException') return 'This PDF is protected with a password. Unlock it first, then try again.'
  if (name === 'InvalidPDFException') return 'This file is not a valid PDF, or it is damaged.'
  return e?.message ? `The PDF could not be read: ${e.message}` : 'The PDF could not be read.'
}

export const extractPdfImagesSpec = {
  accept: '.pdf,application/pdf',
  dropLabel: 'Drop a PDF',
  actionLabel: 'Extract images',
  zipName: 'pdf-images.zip',
  options: [
    { key: 'minSize', label: 'Skip images smaller than', type: 'number', default: 32, min: 0, max: 2000, step: 1, unit: 'px', help: 'Leaves out tiny decorations such as bullets and lines.' },
    { key: 'repeats', label: 'Save repeated images on every page', type: 'toggle', default: false, help: 'A logo on every page is saved once unless this is on.' },
    formatOption(['png', 'jpeg', 'webp']),
    { key: 'background', label: 'Background colour', type: 'color', default: '#ffffff', show: v => v.format === 'jpeg', help: 'JPEG has no transparency.' },
    qualityOption,
  ],
  notes: [
    'Saves the pictures placed in the PDF at their stored pixel size (only a picture too large for a browser to draw is reduced). They are decoded and saved again as PNG (lossless), JPEG or WebP, so the files are not byte-for-byte the originals.',
    'Scanned pages are usually one picture per page. Text and vector drawings are not images; to save whole pages, use PDF to Image.',
  ],
  async run(files, o, { progress, signal } = {}) {
    const file = files[0]
    const data = new Uint8Array(await file.arrayBuffer())
    let pdfjs
    try {
      pdfjs = await loadPdfjs()
    } catch {
      return { error: 'The PDF reader could not be loaded. Reload the page and try again.' }
    }
    const type = mimeOf(o.format)
    const base = baseName(file.name)
    const outputs = []
    const rows = []
    // The same picture can be stored again for each page; identical pixels are saved once.
    const seen = new Set()
    let duplicates = 0
    let unreadable = 0
    let unsaved = 0
    let result
    try {
      result = await extractPdfImages(pdfjs, data, {
        minSize: clampNumber(o.minSize, 0, 2000, 32),
        repeats: Boolean(o.repeats),
        progress,
        signal,
        WasmFactory: BundledWasmFactory,
        onImage: async ({ page, index, width, height, image }) => {
          let rgba = null
          if (!image.bitmap) {
            try {
              rgba = toRgba(image)
            } catch {
              unreadable++ // pixels in a layout this tool does not know
              return
            }
          }
          // One picture this browser cannot hold or encode (a huge scan) is left out, not the rest.
          try {
            let canvas = canvasOf(image, rgba)
            if (!o.repeats) {
              const key = `${width}x${height}:${crc32(pixelsOf(canvas).data)}`
              if (seen.has(key)) { duplicates++; return }
              seen.add(key)
            }
            if (type === 'image/jpeg') {
              const flat = createCanvas(width, height)
              const ctx = flat.getContext('2d')
              ctx.fillStyle = o.background || '#ffffff'
              ctx.fillRect(0, 0, width, height)
              ctx.drawImage(canvas, 0, 0)
              canvas = flat
            }
            const blob = await canvasToBlob(canvas, type, qualityOf(o))
            const actual = EXTENSION[blob.type] ? blob.type : type
            const name = `${base}_page${page}_image${index}.${EXTENSION[actual]}`
            outputs.push({ name, data: blob, type: actual })
            rows.push([name, String(page), `${width} × ${height}`])
          } catch {
            unsaved++
          }
        },
      })
    } catch (e) {
      if (signal?.aborted) throw e
      return { error: pdfError(e) }
    }
    const failed = (result.failed || 0) + unreadable
    const problems = []
    if (failed) problems.push(`${failed} picture${failed === 1 ? '' : 's'} in this PDF could not be decoded, so ${failed === 1 ? 'it was' : 'they were'} left out. ${failed === 1 ? 'It may be' : 'They may be'} damaged or stored in a form this tool cannot read.`)
    if (unsaved) problems.push(`${unsaved} picture${unsaved === 1 ? '' : 's'} could not be saved, usually because ${unsaved === 1 ? 'it is' : 'they are'} too large for this browser.`)
    if (!outputs.length) {
      if (problems.length) {
        if (result.skipped) problems.push(`${result.skipped} smaller image${result.skipped === 1 ? ' was' : 's were'} skipped.`)
        return { error: problems.join(' ') }
      }
      return { note: result.skipped ? `No images of ${o.minSize} pixels or more were found; ${result.skipped} smaller one${result.skipped === 1 ? ' was' : 's were'} skipped. Lower the size limit to include them.` : 'No images were found in this PDF. Its pages may be made of text and vector drawings only.' }
    }
    const notes = [...problems]
    const repeated = result.repeated + duplicates
    if (repeated) notes.push(`${repeated} repeated use${repeated === 1 ? '' : 's'} of the same image ${repeated === 1 ? 'was' : 'were'} saved only once.`)
    if (result.skipped) notes.push(`${result.skipped} image${result.skipped === 1 ? '' : 's'} smaller than ${o.minSize} pixels ${result.skipped === 1 ? 'was' : 'were'} skipped.`)
    if (result.capped) notes.push(`Only the first ${MAX_PDF_IMAGES} images were saved.`)
    return {
      outputs,
      stats: [
        { label: 'Pages', value: String(result.pages) },
        { label: 'Images saved', value: String(outputs.length) },
      ],
      table: { columns: ['File', 'Page', 'Pixels'], rows },
      note: notes.join(' ') || undefined,
    }
  },
}
