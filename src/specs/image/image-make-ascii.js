// Image to ASCII Art (FileTool spec): a picture becomes rows of characters whose ink
// matches its brightness. The conversion (asciiFromPixels) works on plain pixel arrays
// and is tested in Node; run() shrinks the picture on a canvas and draws a PNG of the
// result in the browser.
import { clampNumber, baseName } from './image-make-draw.js'
import { decodeImageFile, createCanvas, canvasToBlob, drawScaled } from './image-make-raster.js'

/** Character sets from no ink to the most ink. */
export const CHARSETS = {
  standard: ' .:-=+*#%@',
  detailed: ' .`,:;-~+=<icvzxoaeXZUOQ#%&@',
  blocks: ' ░▒▓█',
  simple: ' .oO@',
}

const CHARSET_LABELS = {
  standard: 'Standard (10 shades)',
  detailed: 'Detailed (28 shades)',
  blocks: 'Shade blocks',
  simple: 'Simple (5 shades)',
  custom: 'My own characters',
}

export const MAX_COLUMNS = 300
/** Lines at most: keeps the text, and its PNG (about 16 px a line), a size every browser can draw. */
export const MAX_ROWS = 400

/** The characters to use, from light to dark, for the options. */
export function rampFor(o) {
  if (o.charset === 'custom') {
    const chars = Array.from(String(o.custom ?? '')).filter(c => c !== '\n' && c !== '\r' && c !== '\t')
    return chars.length >= 2 ? chars : Array.from(CHARSETS.standard)
  }
  return Array.from(CHARSETS[o.charset] || CHARSETS.standard)
}

/** Rows for a picture shown `columns` characters wide (characters are taller than wide). */
export function rowsFor(width, height, columns, shape = 0.5) {
  return Math.max(1, Math.round((columns * height * clampNumber(shape, 0.2, 1.5, 0.5)) / width))
}

/**
 * Characters across and lines down for a picture. A very tall picture gets fewer columns
 * than asked for, so the art stays within MAX_ROWS lines ({ narrowed: true } then).
 */
export function artSize(width, height, o) {
  const asked = Math.round(clampNumber(o.columns, 20, MAX_COLUMNS, 80))
  const rows = rowsFor(width, height, asked, o.shape)
  if (rows <= MAX_ROWS) return { columns: asked, rows, narrowed: false }
  const columns = Math.max(1, Math.floor((asked * MAX_ROWS) / rows))
  return { columns, rows: Math.min(MAX_ROWS, rowsFor(width, height, columns, o.shape)), narrowed: true }
}

/**
 * Characters for each pixel of an already shrunk picture ({ data, width, height }, one
 * pixel per character). Dark ink on light paper by default; `invert` is light ink on a
 * dark screen. `stretch` spreads the picture's own darkest to lightest over every shade.
 * Returns { lines, colours } (colours: [r, g, b] per character, row by row).
 */
export function asciiFromPixels({ data, width, height }, o, ramp = rampFor(o)) {
  const n = ramp.length
  const paper = o.invert ? 0 : 255
  const lum = new Float32Array(width * height)
  let min = 255
  let max = 0
  for (let p = 0; p < width * height; p++) {
    const i = p * 4
    const a = data[i + 3] / 255
    const v = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) * a + paper * (1 - a)
    lum[p] = v
    if (v < min) min = v
    if (v > max) max = v
  }
  const stretch = o.stretch && max - min > 8
  const lines = []
  const colours = []
  for (let y = 0; y < height; y++) {
    let line = ''
    for (let x = 0; x < width; x++) {
      const p = y * width + x
      let v = lum[p]
      if (stretch) v = ((v - min) / (max - min)) * 255
      const ink = o.invert ? v / 255 : 1 - v / 255
      line += ramp[Math.min(n - 1, Math.max(0, Math.round(ink * (n - 1))))]
      colours.push([data[p * 4], data[p * 4 + 1], data[p * 4 + 2]])
    }
    lines.push(line.replace(/\s+$/u, ''))
  }
  return { lines, colours }
}

const escapeHtml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const hex = ([r, g, b]) => `#${[r, g, b].map(v => v.toString(16).padStart(2, '0')).join('')}`

/** A coloured HTML page of the art; neighbouring characters of one colour share a span. */
export function asciiHtml(lines, colours, width, { invert = false, title = 'ASCII art' } = {}) {
  const rows = lines.map((line, y) => {
    const chars = Array.from(line.padEnd(width, ' '))
    let out = ''
    let run = ''
    let colour = null
    chars.forEach((ch, x) => {
      const c = hex(colours[y * width + x] || [0, 0, 0])
      if (c !== colour && run) { out += `<span style="color:${colour}">${escapeHtml(run)}</span>`; run = '' }
      colour = c
      run += ch
    })
    if (run) out += `<span style="color:${colour}">${escapeHtml(run)}</span>`
    return out
  })
  return `<!DOCTYPE html>\n<html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head>\n<body style="margin:0;background:${invert ? '#000' : '#fff'}"><pre style="margin:16px;font:10px/1.1 ui-monospace,Menlo,Consolas,monospace">\n${rows.join('\n')}\n</pre></body></html>\n`
}

const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace'

function renderPng(lines, colours, columns, o) {
  const size = 14
  const measure = createCanvas(8, 8).getContext('2d')
  measure.font = `${size}px ${MONO}`
  const cw = measure.measureText('M').width || size * 0.6
  const lh = Math.round(size * 1.15)
  const pad = 16
  const canvas = createCanvas(Math.ceil(columns * cw + 2 * pad), lines.length * lh + 2 * pad)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = o.invert ? '#000000' : '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.font = `${size}px ${MONO}`
  ctx.textBaseline = 'top'
  lines.forEach((line, y) => {
    if (!o.colour) {
      ctx.fillStyle = o.invert ? '#e8e8e8' : '#111111'
      ctx.fillText(line, pad, pad + y * lh)
      return
    }
    Array.from(line).forEach((ch, x) => {
      if (ch === ' ') return
      ctx.fillStyle = hex(colours[y * columns + x])
      ctx.fillText(ch, pad + x * cw, pad + y * lh)
    })
  })
  return canvasToBlob(canvas, 'image/png')
}

export const imageToAscii = {
  accept: 'image/*',
  auto: true,
  monospace: true,
  dropLabel: 'Drop a picture to turn into ASCII art',
  options: [
    { key: 'columns', label: 'Width in characters', type: 'range', min: 20, max: MAX_COLUMNS, step: 2, default: 80 },
    { key: 'charset', label: 'Characters', type: 'select', default: 'standard', choices: Object.keys(CHARSET_LABELS).map(value => ({ value, label: CHARSET_LABELS[value] })) },
    { key: 'custom', label: 'Your characters, lightest first', type: 'text', default: ' .:oO@', show: v => v.charset === 'custom', help: 'At least two; start with a space for the lightest parts.' },
    { key: 'invert', label: 'Light characters on a dark background', type: 'toggle', default: false },
    { key: 'stretch', label: 'Use the full range of shades', type: 'toggle', default: true, help: 'Spreads the picture’s darkest to lightest parts over all the characters.' },
    { key: 'colour', label: 'Coloured image and web page too', type: 'toggle', default: false },
    { key: 'shape', label: 'Row squash', type: 'range', min: 0.3, max: 1, step: 0.05, default: 0.5, help: 'Characters are taller than wide; 0.5 suits most fonts.' },
  ],
  notes: 'The art is made from your picture in the browser. Copy the text, or download it as a text file or a picture. It looks right only in a monospaced font.',
  async run(files, o) {
    const file = files[0]
    const decoded = await decodeImageFile(file)
    let pixels
    const { columns, rows, narrowed } = artSize(decoded.width, decoded.height, o)
    try {
      const canvas = createCanvas(columns, rows)
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      drawScaled(ctx, decoded.image, { x: 0, y: 0, w: decoded.width, h: decoded.height }, { x: 0, y: 0, w: columns, h: rows })
      pixels = ctx.getImageData(0, 0, columns, rows)
    } finally {
      decoded.close()
    }
    const { lines, colours } = asciiFromPixels(pixels, o)
    const text = `${lines.join('\n')}\n`
    const base = `${baseName(file.name)}-ascii`
    const notes = []
    if (narrowed) notes.push(`At the width you chose the art would be longer than ${MAX_ROWS} lines, so it is ${columns} characters wide instead.`)
    const outputs = []
    try {
      outputs.push({ name: `${base}.png`, data: await renderPng(lines, colours, columns, o), type: 'image/png' })
    } catch {
      notes.push('The picture version could not be made on this device; the text is complete.')
    }
    if (o.colour) outputs.push({ name: `${base}.html`, data: asciiHtml(lines, colours, columns, { invert: o.invert, title: file.name }), type: 'text/html' })
    return {
      text,
      textLabel: `ASCII art (${columns} × ${rows} characters)`,
      textFilename: `${base}.txt`,
      outputs,
      note: notes.join(' ') || undefined,
    }
  },
}
