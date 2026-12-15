// Image Splitter (FileTool spec): cuts pictures into a grid of tiles or tiles of a fixed
// size. The tile maths (tileGrid) is plain numbers, tested in Node; run() decodes and
// encodes in the browser.
import { clampNumber, baseName, mimeOf, qualityOf, EXTENSION, formatOption, qualityOption } from './image-make-draw.js'
import { decodeImageFile, createCanvas, canvasToBlob } from './image-make-raster.js'

export const MAX_TILES = 400

/** Cut positions that split `total` pixels into `parts` near-equal pieces (spare pixels spread out). */
export function gridCuts(total, parts) {
  const n = Math.max(1, Math.min(Math.floor(parts), total))
  return Array.from({ length: n + 1 }, (_, i) => Math.round((i * total) / n))
}

/** Cut positions for pieces of `piece` pixels; the last piece is whatever is left. */
export function sizeCuts(total, piece) {
  const step = Math.max(1, Math.floor(piece))
  const cuts = []
  for (let x = 0; x < total; x += step) cuts.push(x)
  cuts.push(total)
  return cuts
}

/** Cut positions across ({ xs }) and down ({ ys }) a width × height picture. */
export function tileCuts(width, height, o) {
  return {
    xs: o.mode === 'size' ? sizeCuts(width, clampNumber(o.tileWidth, 1, 16384, 512)) : gridCuts(width, clampNumber(o.columns, 1, 50, 3)),
    ys: o.mode === 'size' ? sizeCuts(height, clampNumber(o.tileHeight, 1, 16384, 512)) : gridCuts(height, clampNumber(o.rows, 1, 50, 3)),
  }
}

/** How many tiles the options make, without listing them (for the limit check). */
export function tileCount(width, height, o) {
  const { xs, ys } = tileCuts(width, height, o)
  return (xs.length - 1) * (ys.length - 1)
}

/** Tiles in reading order: [{ row, col, x, y, w, h }]. */
export function tileGrid(width, height, o) {
  const { xs, ys } = tileCuts(width, height, o)
  const tiles = []
  for (let r = 0; r < ys.length - 1; r++) {
    for (let c = 0; c < xs.length - 1; c++) {
      tiles.push({ row: r + 1, col: c + 1, x: xs[c], y: ys[r], w: xs[c + 1] - xs[c], h: ys[r + 1] - ys[r] })
    }
  }
  return tiles
}

const pad = (n, total) => String(n).padStart(String(total).length, '0')

/** File name of a tile: by grid position, in reading order, or numbered backwards. */
export function tileName(base, tile, index, count, numbering, ext) {
  if (numbering === 'sequence') return `${base}_${pad(index + 1, count)}.${ext}`
  if (numbering === 'reverse') return `${base}_${pad(count - index, count)}.${ext}`
  return `${base}_row${tile.row}_col${tile.col}.${ext}`
}

/** The MIME type to save tiles of a file in. */
export function tileType(format, fileType) {
  if (format !== 'keep') return mimeOf(format)
  return ['image/png', 'image/jpeg', 'image/webp'].includes(fileType) ? fileType : 'image/png'
}

export const imageSplitter = {
  accept: 'image/*',
  multiple: true,
  dropLabel: 'Drop the pictures to cut into tiles',
  actionLabel: 'Split into tiles',
  zipName: 'tiles.zip',
  options: [
    { key: 'mode', label: 'Cut into', type: 'select', default: 'grid', choices: [{ value: 'grid', label: 'A grid of rows and columns' }, { value: 'size', label: 'Tiles of a fixed size' }] },
    { key: 'columns', label: 'Columns', type: 'number', default: 3, min: 1, max: 50, step: 1, show: v => v.mode !== 'size' },
    { key: 'rows', label: 'Rows', type: 'number', default: 3, min: 1, max: 50, step: 1, show: v => v.mode !== 'size' },
    { key: 'tileWidth', label: 'Tile width', type: 'number', default: 512, min: 1, max: 16384, step: 1, unit: 'px', show: v => v.mode === 'size' },
    { key: 'tileHeight', label: 'Tile height', type: 'number', default: 512, min: 1, max: 16384, step: 1, unit: 'px', show: v => v.mode === 'size' },
    {
      key: 'numbering', label: 'File names', type: 'select', default: 'grid',
      choices: [
        { value: 'grid', label: 'By position (row1_col2)' },
        { value: 'sequence', label: 'Numbered in reading order' },
        { value: 'reverse', label: 'Numbered backwards (post grids last tile first)' },
      ],
    },
    formatOption(),
    qualityOption,
  ],
  notes: [
    'Tiles are counted row by row from the top left. When a picture does not divide evenly, the spare pixels are shared out, so tiles differ by at most one pixel.',
    'With fixed-size tiles, the last row and column hold whatever is left over.',
  ],
  async run(files, o, { progress, signal } = {}) {
    const outputs = []
    const notes = []
    for (let f = 0; f < files.length; f++) {
      signal?.throwIfAborted?.()
      const file = files[f]
      progress?.(f / files.length, `Cutting ${file.name}`)
      let decoded
      try {
        decoded = await decodeImageFile(file)
      } catch {
        // One picture that does not open is reported; the others are still cut.
        notes.push(`${file.name} could not be read as a picture, so it was skipped.`)
        continue
      }
      try {
        const count = tileCount(decoded.width, decoded.height, o)
        if (count > MAX_TILES) {
          notes.push(`${file.name} would make ${count} tiles; the limit is ${MAX_TILES}, so it was skipped. Choose bigger tiles.`)
          continue
        }
        const tiles = tileGrid(decoded.width, decoded.height, o)
        const type = tileType(o.format, file.type)
        const base = baseName(file.name)
        for (let i = 0; i < tiles.length; i++) {
          signal?.throwIfAborted?.()
          const t = tiles[i]
          const canvas = createCanvas(t.w, t.h)
          const ctx = canvas.getContext('2d')
          if (type === 'image/jpeg') {
            ctx.fillStyle = '#ffffff'
            ctx.fillRect(0, 0, t.w, t.h)
          }
          ctx.drawImage(decoded.image, t.x, t.y, t.w, t.h, 0, 0, t.w, t.h)
          const blob = await canvasToBlob(canvas, type, qualityOf(o))
          const actual = EXTENSION[blob.type] ? blob.type : type
          outputs.push({ name: tileName(base, t, i, tiles.length, o.numbering, EXTENSION[actual]), data: blob, type: actual })
          progress?.((f + (i + 1) / tiles.length) / files.length, `Cutting ${file.name}`)
        }
      } finally {
        decoded.close()
      }
    }
    if (!outputs.length) return { error: notes.join(' ') || 'No tiles were made.' }
    return {
      outputs,
      stats: [
        { label: 'Pictures', value: String(files.length) },
        { label: 'Tiles', value: String(outputs.length) },
      ],
      note: notes.join(' ') || undefined,
    }
  },
}
