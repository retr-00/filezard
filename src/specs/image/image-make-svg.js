// SVG to PNG Converter (FileTool spec): many SVG files at once, each drawn by the browser
// at the chosen size, so lines stay sharp at any scale (a picture is not enlarged).
// The SVG is shown to the browser only as an image from a data: URL, where scripts never
// run and outside files are never loaded. Sizes and the SVG rewriting are plain text and
// numbers, tested in Node.
import { parseSvg, svgSize, setSvgSize, parseViewBox } from '../design/svg-tools.js'
import { svgDataUri } from '../design/shared.js'
import { clampNumber, baseName } from './image-make-draw.js'
import { createCanvas, canvasToBlob, sizeProblem } from './image-make-raster.js'

/** Output size in whole pixels for an SVG of natural size { width, height }. */
export function svgTargetSize(natural, o) {
  const ratio = natural.width / natural.height
  let width
  let height
  if (o.sizeBy === 'width') {
    width = clampNumber(o.width, 1, 16384, 1024)
    height = width / ratio
  } else if (o.sizeBy === 'height') {
    height = clampNumber(o.height, 1, 16384, 1024)
    width = height * ratio
  } else {
    const scale = clampNumber(o.scale, 0.1, 32, 2)
    width = natural.width * scale
    height = natural.height * scale
  }
  return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) }
}

/**
 * The SVG with a viewBox (so it scales instead of being cut off when its size changes)
 * and an explicit pixel size, ready to be drawn at exactly that size.
 */
export function svgForSize(text, attrs, natural, target) {
  let source = String(text).replace(/^\uFEFF/, '')
  if (!parseViewBox(attrs.viewBox)) {
    const m = /<svg(?=[\s>/])([^>]*)>/i.exec(source)
    if (m) {
      let inner = m[1]
      const selfClosing = inner.endsWith('/')
      if (selfClosing) inner = inner.slice(0, -1)
      inner = inner.replace(/\sviewBox\s*=\s*(?:"[^"]*"|'[^']*')/i, '')
      inner += ` viewBox="0 0 ${Math.round(natural.width * 1000) / 1000} ${Math.round(natural.height * 1000) / 1000}"`
      source = `${source.slice(0, m.index)}<svg${inner}${selfClosing ? '/' : ''}>${source.slice(m.index + m[0].length)}`
    }
  }
  return setSvgSize(source, target.width, target.height)
}

async function drawSvg(markup, target, background) {
  const img = new Image()
  img.decoding = 'async'
  img.src = svgDataUri(markup, { compact: false })
  await img.decode()
  const canvas = createCanvas(target.width, target.height)
  const ctx = canvas.getContext('2d')
  if (background) {
    ctx.fillStyle = background
    ctx.fillRect(0, 0, target.width, target.height)
  }
  ctx.drawImage(img, 0, 0, target.width, target.height)
  return canvasToBlob(canvas, 'image/png')
}

export const svgToPng = {
  accept: '.svg,image/svg+xml',
  multiple: true,
  dropLabel: 'Drop SVG files',
  actionLabel: 'Convert to PNG',
  zipName: 'png-images.zip',
  options: [
    {
      key: 'sizeBy', label: 'Size', type: 'select', default: 'scale',
      choices: [{ value: 'scale', label: 'Scale the SVG’s own size' }, { value: 'width', label: 'Set the width' }, { value: 'height', label: 'Set the height' }],
    },
    {
      key: 'scale', label: 'Scale', type: 'select', default: 2, show: v => v.sizeBy === 'scale',
      choices: [0.5, 1, 2, 3, 4, 8].map(n => ({ value: n, label: `${n}×` })),
      help: '2× is sharp on most phone and laptop screens.',
    },
    { key: 'width', label: 'Width', type: 'number', default: 1024, min: 1, max: 16384, step: 1, unit: 'px', show: v => v.sizeBy === 'width' },
    { key: 'height', label: 'Height', type: 'number', default: 1024, min: 1, max: 16384, step: 1, unit: 'px', show: v => v.sizeBy === 'height' },
    { key: 'transparent', label: 'Transparent background', type: 'toggle', default: true },
    { key: 'background', label: 'Background colour', type: 'color', default: '#ffffff', show: v => !v.transparent },
  ],
  notes: [
    'Each SVG is drawn at the size you choose, so edges stay crisp. The shape of each file is kept.',
    'For safety the SVGs are drawn as images: scripts do not run and linked pictures or web fonts are not loaded, so embed them in the SVG.',
  ],
  async run(files, o, { progress, signal } = {}) {
    const outputs = []
    const rows = []
    const failed = []
    for (let i = 0; i < files.length; i++) {
      signal?.throwIfAborted?.()
      const file = files[i]
      progress?.(i / files.length, `Drawing ${file.name}`)
      const text = await file.text()
      const parsed = parseSvg(text)
      if (parsed.error) { failed.push(`${file.name}: ${parsed.error}`); continue }
      const natural = svgSize(parsed.root.attrs)
      const target = svgTargetSize(natural, o)
      const problem = sizeProblem(target.width, target.height)
      if (problem) { failed.push(`${file.name}: ${problem}`); continue }
      try {
        const blob = await drawSvg(svgForSize(text, parsed.root.attrs, natural, target), target, o.transparent ? null : o.background || '#ffffff')
        outputs.push({ name: `${baseName(file.name)}.png`, data: blob, type: 'image/png' })
        rows.push([file.name, `${Math.round(natural.width)} × ${Math.round(natural.height)}`, `${target.width} × ${target.height}`])
      } catch {
        failed.push(`${file.name}: the browser could not draw it (SVGs that contain HTML cannot be drawn by some browsers).`)
      }
    }
    if (!outputs.length) return { error: failed.join(' ') || 'Nothing could be converted.' }
    return {
      outputs,
      table: { columns: ['File', 'SVG size', 'PNG size (px)'], rows },
      note: failed.length ? `Not converted: ${failed.join(' ')}` : undefined,
    }
  },
}
