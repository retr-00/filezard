// Contact Sheet Maker and Sprite Sheet Generator (FileTool specs).
// contactLayout() and spriteLayout() are plain numbers, and the CSS and JSON for sprites
// are plain text, all tested in Node; run() draws in the browser.
import { clampNumber, baseName, mimeOf, qualityOf, EXTENSION, formatOption, qualityOption } from './image-make-draw.js'
import { decodeImageFile, createCanvas, canvasToBlob, drawScaled, sizeProblem, MAX_SIDE, MAX_PIXELS } from './image-make-raster.js'
import { formatBytes } from '../util.js'

// ── Contact sheet ────────────────────────────────────────────────────────

export const MAX_SHEET_IMAGES = 500
const CELL_RATIOS = { square: 1, landscape: 3 / 4, portrait: 4 / 3 }

/**
 * Sheets of thumbnails: [{ width, height, cells: [{ index, x, y, w, h, labelY }] }] plus the
 * font sizes. rowsPerSheet 0 puts everything on one sheet unless it would be too tall.
 */
export function contactLayout(count, o) {
  const cols = Math.round(clampNumber(o.columns, 1, 20, 4))
  const cellW = Math.round(clampNumber(o.cellSize, 60, 2000, 300))
  const cellH = Math.round(cellW * (CELL_RATIOS[o.cell] || 1))
  const gap = Math.round(clampNumber(o.gap, 0, 200, 16))
  const fontPx = Math.max(10, Math.round(cellW * 0.06))
  const labelLines = o.labels === 'none' ? 0 : o.labels === 'details' ? 2 : 1
  const labelH = labelLines ? Math.round(labelLines * fontPx * 1.35 + fontPx * 0.4) : 0
  const titleFont = Math.max(14, Math.round(cellW * 0.1))
  const titleH = String(o.title ?? '').trim() ? Math.round(titleFont * 1.8) : 0
  const rowH = cellH + labelH + gap
  const width = cols * cellW + (cols + 1) * gap
  // A sheet may be neither taller than a browser canvas nor bigger in area than it can draw.
  const maxHeight = Math.min(MAX_SIDE, Math.floor(MAX_PIXELS / width))
  const fitRows = Math.max(1, Math.floor((maxHeight - gap - titleH) / rowH))
  const wanted = Math.round(clampNumber(o.rowsPerSheet, 0, 100, 0))
  const rowsPerSheet = Math.min(wanted || Infinity, fitRows)
  const perSheet = Number.isFinite(rowsPerSheet) ? rowsPerSheet * cols : count
  const sheets = []
  for (let start = 0; start < count; start += perSheet) {
    const n = Math.min(perSheet, count - start)
    const rows = Math.ceil(n / cols)
    const cells = []
    for (let i = 0; i < n; i++) {
      const x = gap + (i % cols) * (cellW + gap)
      const y = gap + titleH + Math.floor(i / cols) * rowH
      cells.push({ index: start + i, x, y, w: cellW, h: cellH, labelY: y + cellH + fontPx * 0.4 })
    }
    sheets.push({ width, height: gap + titleH + rows * rowH, cells })
  }
  // autoSplit: the size limit, not the rows asked for, decided how many sheets there are.
  return { sheets, fontPx, titleFont, titleH, gap, labelLines, fitRows, autoSplit: fitRows < (wanted || Infinity) && sheets.length > 1 }
}

/** Where a w × h picture goes inside a cell: the whole picture, or cropped to fill. */
export function fitInCell(w, h, cell, fit) {
  const s = fit === 'cover' ? Math.max(cell.w / w, cell.h / h) : Math.min(cell.w / w, cell.h / h)
  if (fit === 'cover') {
    const sw = cell.w / s
    const sh = cell.h / s
    return { src: { x: (w - sw) / 2, y: (h - sh) / 2, w: sw, h: sh }, dst: { x: cell.x, y: cell.y, w: cell.w, h: cell.h } }
  }
  const dw = w * s
  const dh = h * s
  return { src: { x: 0, y: 0, w, h }, dst: { x: cell.x + (cell.w - dw) / 2, y: cell.y + (cell.h - dh) / 2, w: dw, h: dh } }
}

function ellipsize(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text
  const chars = Array.from(text)
  while (chars.length > 1 && ctx.measureText(`${chars.join('')}…`).width > maxWidth) chars.pop()
  return `${chars.join('')}…`
}

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'

export const contactSheet = {
  accept: 'image/*',
  multiple: true,
  ordered: true,
  dropLabel: 'Drop the pictures for the sheet',
  actionLabel: 'Make contact sheet',
  zipName: 'contact-sheets.zip',
  options: [
    { key: 'title', label: 'Title', type: 'text', default: '', placeholder: 'Optional, shown at the top' },
    { key: 'columns', label: 'Columns', type: 'number', default: 4, min: 1, max: 20, step: 1 },
    { key: 'cellSize', label: 'Thumbnail width', type: 'number', default: 300, min: 60, max: 2000, step: 10, unit: 'px' },
    { key: 'cell', label: 'Thumbnail shape', type: 'select', default: 'square', choices: [{ value: 'square', label: 'Square' }, { value: 'landscape', label: 'Landscape 4:3' }, { value: 'portrait', label: 'Portrait 3:4' }] },
    { key: 'fit', label: 'Fit', type: 'select', default: 'contain', choices: [{ value: 'contain', label: 'Show the whole picture' }, { value: 'cover', label: 'Crop to fill the thumbnail' }] },
    {
      key: 'labels', label: 'Labels', type: 'select', default: 'name',
      choices: [{ value: 'name', label: 'File name' }, { value: 'details', label: 'File name, size in pixels and file size' }, { value: 'none', label: 'No labels' }],
    },
    { key: 'gap', label: 'Space between', type: 'number', default: 16, min: 0, max: 200, step: 1, unit: 'px' },
    { key: 'rowsPerSheet', label: 'Rows per sheet', type: 'number', default: 0, min: 0, max: 100, step: 1, help: '0 puts everything on one sheet. Set a number to make printable pages.' },
    { key: 'background', label: 'Background colour', type: 'color', default: '#ffffff' },
    { key: 'textColor', label: 'Text colour', type: 'color', default: '#333333' },
    formatOption(['jpeg', 'png', 'webp']),
    qualityOption,
  ],
  notes: 'The pictures go on the sheet in the order of the list; use the arrows to change it.',
  async run(files, o, { progress, signal } = {}) {
    if (files.length > MAX_SHEET_IMAGES) return { error: `Up to ${MAX_SHEET_IMAGES} pictures fit on contact sheets at once.` }
    const layout = contactLayout(files.length, o)
    // Sheets share one width and the first is the tallest: if it fits, they all do.
    const problem = sizeProblem(layout.sheets[0].width, layout.sheets[0].height)
    if (problem) return { error: `${problem} Use fewer columns, smaller thumbnails or fewer rows per sheet.` }
    const type = mimeOf(o.format)
    const title = String(o.title ?? '').trim()
    const outputs = []
    const unreadable = []
    for (let s = 0; s < layout.sheets.length; s++) {
      const sheet = layout.sheets[s]
      const canvas = createCanvas(sheet.width, sheet.height)
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = o.background || '#ffffff'
      ctx.fillRect(0, 0, sheet.width, sheet.height)
      ctx.fillStyle = o.textColor || '#333333'
      ctx.textBaseline = 'top'
      if (title) {
        ctx.font = `700 ${layout.titleFont}px ${FONT}`
        ctx.textAlign = 'left'
        const label = layout.sheets.length > 1 ? `${title} (${s + 1}/${layout.sheets.length})` : title
        ctx.fillText(ellipsize(ctx, label, sheet.width - 2 * layout.gap), layout.gap, layout.gap + layout.titleFont * 0.3)
      }
      for (const cell of sheet.cells) {
        signal?.throwIfAborted?.()
        const file = files[cell.index]
        progress?.(cell.index / files.length, `Adding ${file.name}`)
        let decoded
        try {
          decoded = await decodeImageFile(file)
        } catch {
          unreadable.push(file.name)
          continue
        }
        try {
          const { src, dst } = fitInCell(decoded.width, decoded.height, cell, o.fit)
          drawScaled(ctx, decoded.image, src, dst)
          if (layout.labelLines) {
            ctx.fillStyle = o.textColor || '#333333'
            ctx.font = `400 ${layout.fontPx}px ${FONT}`
            ctx.textAlign = 'center'
            ctx.fillText(ellipsize(ctx, file.name, cell.w), cell.x + cell.w / 2, cell.labelY)
            if (layout.labelLines > 1) {
              const details = `${decoded.width} × ${decoded.height} · ${formatBytes(file.size)}`
              ctx.fillText(ellipsize(ctx, details, cell.w), cell.x + cell.w / 2, cell.labelY + layout.fontPx * 1.35)
            }
          }
        } finally {
          decoded.close()
        }
      }
      progress?.((s + 1) / layout.sheets.length, 'Saving')
      const blob = await canvasToBlob(canvas, type, qualityOf(o))
      const actual = EXTENSION[blob.type] ? blob.type : type
      const name = layout.sheets.length > 1 ? `contact-sheet-${String(s + 1).padStart(String(layout.sheets.length).length, '0')}` : 'contact-sheet'
      outputs.push({ name: `${name}.${EXTENSION[actual]}`, data: blob, type: actual })
    }
    const notes = []
    if (layout.autoSplit) notes.push(`A browser can make sheets of at most ${layout.fitRows} row${layout.fitRows === 1 ? '' : 's'} at this size, so there are ${layout.sheets.length} sheets.`)
    if (unreadable.length) notes.push(`Could not read ${unreadable.join(', ')}; ${unreadable.length === 1 ? 'its place was' : 'their places were'} left empty.`)
    return {
      outputs,
      stats: [
        { label: 'Pictures', value: String(files.length) },
        { label: 'Sheets', value: String(outputs.length) },
        { label: 'Sheet size', value: `${layout.sheets[0].width} × ${layout.sheets[0].height} px` },
      ],
      note: notes.join(' ') || undefined,
    }
  },
}

// ── Sprite sheet ─────────────────────────────────────────────────────────

export const MAX_SPRITES = 1000

const nextPow2 = n => 2 ** Math.ceil(Math.log2(Math.max(1, n)))

/** Positions of sprites (sizes: [{ width, height }]) on one sheet, in input order. */
export function spriteLayout(sizes, o) {
  const pad = Math.round(clampNumber(o.padding, 0, 64, 2))
  const n = sizes.length
  const frames = sizes.map((s, index) => ({ index, x: 0, y: 0, w: s.width, h: s.height }))
  let width = 0
  let height = 0
  if (o.layout === 'row' || o.layout === 'column') {
    let pos = 0
    for (const f of frames) {
      if (o.layout === 'row') { f.x = pos; pos += f.w + pad } else { f.y = pos; pos += f.h + pad }
    }
    width = o.layout === 'row' ? pos - pad : Math.max(...frames.map(f => f.w))
    height = o.layout === 'row' ? Math.max(...frames.map(f => f.h)) : pos - pad
  } else if (o.layout === 'packed') {
    // Shelf packing: tallest first, rows about as wide as the square root of the total area.
    const order = [...frames].sort((a, b) => b.h - a.h || b.w - a.w || a.index - b.index)
    const area = frames.reduce((sum, f) => sum + (f.w + pad) * (f.h + pad), 0)
    const binW = Math.max(Math.max(...frames.map(f => f.w)), Math.ceil(Math.sqrt(area)))
    let x = 0
    let y = 0
    let shelf = 0
    for (const f of order) {
      if (x > 0 && x + f.w > binW) { y += shelf + pad; x = 0; shelf = 0 }
      f.x = x
      f.y = y
      x += f.w + pad
      shelf = Math.max(shelf, f.h)
    }
    width = Math.max(...frames.map(f => f.x + f.w))
    height = y + shelf
  } else {
    const cols = Math.max(1, Math.min(n, Math.round(clampNumber(o.columns, 0, 100, 0)) || Math.ceil(Math.sqrt(n))))
    const cellW = Math.max(...frames.map(f => f.w))
    const cellH = Math.max(...frames.map(f => f.h))
    frames.forEach((f, i) => {
      f.x = (i % cols) * (cellW + pad)
      f.y = Math.floor(i / cols) * (cellH + pad)
    })
    width = cols * cellW + (cols - 1) * pad
    height = Math.ceil(n / cols) * cellH + (Math.ceil(n / cols) - 1) * pad
  }
  if (o.powerOfTwo) { width = nextPow2(width); height = nextPow2(height) }
  return { width, height, frames }
}

/** CSS-safe, unique names from file names ("Run 01.png" → "run-01"). */
export function spriteNames(fileNames) {
  const used = new Set()
  return fileNames.map(name => {
    let base = baseName(name).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036F]/g, '')
      .replace(/[^a-z0-9_-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'sprite'
    if (/^[0-9]/.test(base)) base = `n${base}`
    let candidate = base
    for (let i = 2; used.has(candidate); i++) candidate = `${base}-${i}`
    used.add(candidate)
    return candidate
  })
}

/** A CSS class prefix: letters, digits, - and _, starting with a letter. */
export function cssPrefix(text) {
  const p = String(text ?? '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^[^a-z]+/, '').replace(/-+$/, '')
  return p || 'sprite'
}

export function spriteCss(layout, names, { prefix = 'sprite', image = 'sprite.png' } = {}) {
  const p = cssPrefix(prefix)
  const lines = [
    `.${p} {`,
    '  display: inline-block;',
    `  background-image: url("${image}");`,
    '  background-repeat: no-repeat;',
    '}',
  ]
  layout.frames.forEach((f, i) => {
    lines.push('', `.${p}-${names[i]} {`, `  width: ${f.w}px;`, `  height: ${f.h}px;`, `  background-position: ${f.x ? `-${f.x}px` : '0'} ${f.y ? `-${f.y}px` : '0'};`, '}')
  })
  return `${lines.join('\n')}\n`
}

/** Frame data in the common "JSON hash" layout that game frameworks read. */
export function spriteJson(layout, fileNames, { image = 'sprite.png' } = {}) {
  const frames = {}
  const keys = new Set()
  layout.frames.forEach((f, i) => {
    let key = fileNames[i] || `sprite-${i + 1}`
    for (let n = 2; keys.has(key); n++) key = `${fileNames[i]} (${n})`
    keys.add(key)
    frames[key] = {
      frame: { x: f.x, y: f.y, w: f.w, h: f.h },
      rotated: false,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: f.w, h: f.h },
      sourceSize: { w: f.w, h: f.h },
    }
  })
  return `${JSON.stringify({ frames, meta: { app: 'Filezard Sprite Sheet Generator', image, format: 'RGBA8888', size: { w: layout.width, h: layout.height }, scale: '1' } }, null, 2)}\n`
}

export const spriteSheet = {
  accept: 'image/*',
  multiple: true,
  ordered: true,
  dropLabel: 'Drop the sprites or animation frames',
  actionLabel: 'Make sprite sheet',
  zipName: 'sprite-sheet.zip',
  options: [
    {
      key: 'layout', label: 'Layout', type: 'select', default: 'grid',
      choices: [
        { value: 'grid', label: 'Grid of equal cells (animation frames)' },
        { value: 'packed', label: 'Packed tightly (icons of different sizes)' },
        { value: 'row', label: 'One row' },
        { value: 'column', label: 'One column' },
      ],
    },
    { key: 'columns', label: 'Columns', type: 'number', default: 0, min: 0, max: 100, step: 1, show: v => v.layout === 'grid', help: '0 picks a near-square grid.' },
    { key: 'padding', label: 'Space between sprites', type: 'number', default: 2, min: 0, max: 64, step: 1, unit: 'px', help: 'A little space stops neighbours bleeding in when scaled.' },
    { key: 'powerOfTwo', label: 'Power-of-two sheet size (older game engines)', type: 'toggle', default: false },
    { key: 'name', label: 'Sheet name and CSS class', type: 'text', default: 'sprite', help: 'Each sprite gets a class like .sprite-icon-name.' },
  ],
  notes: 'You get the sheet as a PNG, CSS with a class per sprite, and JSON with every frame’s position. Sprites keep their names from the files.',
  async run(files, o, { progress, signal } = {}) {
    if (files.length > MAX_SPRITES) return { error: `Up to ${MAX_SPRITES} sprites fit on one sheet here.` }
    const decoded = []
    try {
      for (let i = 0; i < files.length; i++) {
        signal?.throwIfAborted?.()
        progress?.(i / files.length * 0.6, `Reading ${files[i].name}`)
        decoded.push(await decodeImageFile(files[i]))
      }
      const layout = spriteLayout(decoded.map(d => ({ width: d.width, height: d.height })), o)
      const problem = sizeProblem(layout.width, layout.height)
      if (problem) return { error: `${problem} Use fewer or smaller sprites, or another layout.` }
      const canvas = createCanvas(layout.width, layout.height)
      const ctx = canvas.getContext('2d')
      layout.frames.forEach(f => ctx.drawImage(decoded[f.index].image, f.x, f.y, f.w, f.h))
      progress?.(0.8, 'Saving')
      const blob = await canvasToBlob(canvas, 'image/png')
      const prefix = cssPrefix(o.name)
      const image = `${prefix}.png`
      const names = spriteNames(files.map(f => f.name))
      const css = spriteCss(layout, names, { prefix, image })
      return {
        outputs: [
          { name: image, data: blob, type: 'image/png' },
          { name: `${prefix}.css`, data: css, type: 'text/css' },
          { name: `${prefix}.json`, data: spriteJson(layout, files.map(f => f.name), { image }), type: 'application/json' },
        ],
        stats: [
          { label: 'Sprites', value: String(files.length) },
          { label: 'Sheet size', value: `${layout.width} × ${layout.height} px` },
        ],
        text: css,
        textLabel: 'CSS',
        textFilename: `${prefix}.css`,
      }
    } finally {
      for (const d of decoded) d.close()
    }
  },
}
