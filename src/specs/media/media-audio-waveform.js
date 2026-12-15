// Waveform data for drawing, and waveform images (SVG, and the shapes a canvas draws).
// DOM-free. A peak index summarises every 256 samples (min, max and sum of squares over
// the chosen channels), so any zoom level can be drawn without reading every sample.

export const PEAK_BLOCK = 256

/**
 * Summary of the channels for fast drawing.
 * Returns { blockSize, length, channelCount, min, max, sumSq } (one entry per block).
 */
export function buildPeakIndex(channels, blockSize = PEAK_BLOCK) {
  const length = channels.length ? channels[0].length : 0
  const blocks = Math.ceil(length / blockSize)
  const min = new Float32Array(blocks)
  const max = new Float32Array(blocks)
  const sumSq = new Float64Array(blocks)
  for (let b = 0; b < blocks; b++) {
    const start = b * blockSize
    const end = Math.min(length, start + blockSize)
    let lo = Infinity
    let hi = -Infinity
    let sq = 0
    for (const channel of channels) {
      for (let i = start; i < end; i++) {
        const v = channel[i]
        if (v < lo) lo = v
        if (v > hi) hi = v
        sq += v * v
      }
    }
    min[b] = lo
    max[b] = hi
    sumSq[b] = sq
  }
  return { blockSize, length, channelCount: channels.length, min, max, sumSq }
}

/** Min, max and sum of squares of samples [a, b) using whole blocks where possible. */
function rangeSummary(index, channels, a, b) {
  let lo = Infinity
  let hi = -Infinity
  let sq = 0
  const raw = (from, to) => {
    for (const channel of channels) {
      for (let i = from; i < to; i++) {
        const v = channel[i]
        if (v < lo) lo = v
        if (v > hi) hi = v
        sq += v * v
      }
    }
  }
  const bs = index.blockSize
  const firstBlock = Math.ceil(a / bs)
  const endBlock = Math.floor(b / bs)
  if (endBlock - firstBlock >= 1) {
    raw(a, firstBlock * bs)
    for (let k = firstBlock; k < endBlock; k++) {
      if (index.min[k] < lo) lo = index.min[k]
      if (index.max[k] > hi) hi = index.max[k]
      sq += index.sumSq[k]
    }
    raw(endBlock * bs, b)
  } else {
    raw(a, b)
  }
  return { lo, hi, sq }
}

/** Sample range covered by column x of `columns` spread over [start, end). */
function columnRange(x, columns, start, end, length) {
  const per = (end - start) / columns
  const a = Math.max(0, Math.min(length, Math.floor(start + x * per)))
  const b = Math.max(a, Math.min(length, Math.floor(start + (x + 1) * per)))
  return [a, b === a && a < length ? a + 1 : b]
}

/**
 * Min and max per column for samples [start, end) drawn across `columns` columns:
 * Float32Array [min0, max0, min1, max1, …]. Columns past the end are 0.
 */
export function peaksForRange(index, channels, start, end, columns) {
  const out = new Float32Array(columns * 2)
  for (let x = 0; x < columns; x++) {
    const [a, b] = columnRange(x, columns, start, end, index.length)
    if (b <= a) continue
    const { lo, hi } = rangeSummary(index, channels, a, b)
    out[2 * x] = lo
    out[2 * x + 1] = hi
  }
  return out
}

/**
 * One level (0 and up) per bar over the whole audio: the loudest point ('peak') or
 * the average level ('rms') of each slice. normalise: scale so the highest bar is 1.
 */
export function barLevels(index, channels, bars, { measure = 'peak', normalise = true } = {}) {
  const levels = new Float32Array(bars)
  for (let x = 0; x < bars; x++) {
    const [a, b] = columnRange(x, bars, 0, index.length, index.length)
    if (b <= a) continue
    const { lo, hi, sq } = rangeSummary(index, channels, a, b)
    levels[x] = measure === 'rms' ? Math.sqrt(sq / ((b - a) * index.channelCount)) : Math.max(Math.abs(lo), Math.abs(hi))
  }
  if (normalise) {
    let top = 0
    for (const v of levels) if (v > top) top = v
    if (top > 0) for (let x = 0; x < bars; x++) levels[x] /= top
  }
  return levels
}

// ── Waveform images ─────────────────────────────────────────────────────

export const WAVEFORM_STYLES = [
  { value: 'bars', label: 'Bars, mirrored' },
  { value: 'bottom', label: 'Bars from the bottom' },
  { value: 'classic', label: 'Classic waveform' },
]

/** Option schema for the waveform image tool (rendered with OptionsForm). */
export const WAVEFORM_OPTIONS = [
  { key: 'style', label: 'Style', type: 'select', default: 'bars', choices: WAVEFORM_STYLES },
  { key: 'width', label: 'Width', type: 'number', default: 1200, min: 100, max: 4000, step: 10, unit: 'px' },
  { key: 'height', label: 'Height', type: 'number', default: 300, min: 40, max: 2000, step: 10, unit: 'px' },
  { key: 'barWidth', label: 'Bar width', type: 'number', default: 4, min: 1, max: 60, step: 1, unit: 'px', show: v => v.style !== 'classic' },
  { key: 'gap', label: 'Gap between bars', type: 'number', default: 2, min: 0, max: 40, step: 1, unit: 'px', show: v => v.style !== 'classic' },
  { key: 'rounded', label: 'Rounded bars', type: 'toggle', default: true, show: v => v.style !== 'classic' },
  {
    key: 'measure', label: 'Bar height shows', type: 'select', default: 'peak',
    choices: [{ value: 'peak', label: 'The loudest point' }, { value: 'rms', label: 'The average level (smoother)' }],
    show: v => v.style !== 'classic',
  },
  { key: 'channel', label: 'Channels', type: 'select', default: 'mix', choices: [{ value: 'mix', label: 'All channels' }, { value: 'left', label: 'Left (or mono)' }, { value: 'right', label: 'Right' }] },
  { key: 'normalise', label: 'Fill the height (normalise)', type: 'toggle', default: true },
  { key: 'color', label: 'Wave colour', type: 'color', default: '#e5322d' },
  { key: 'gradient', label: 'Fade to a second colour', type: 'toggle', default: false },
  { key: 'color2', label: 'Second colour', type: 'color', default: '#7c3aed', show: v => v.gradient },
  { key: 'background', label: 'Background', type: 'select', default: 'transparent', choices: [{ value: 'transparent', label: 'Transparent' }, { value: 'color', label: 'Colour' }] },
  { key: 'backgroundColor', label: 'Background colour', type: 'color', default: '#ffffff', show: v => v.background === 'color' },
]

const round2 = v => Math.round(v * 100) / 100

/** How many bars fit, and the left offset that centres them. */
export function barLayout(width, barWidth, gap) {
  const step = barWidth + gap
  const count = Math.max(1, Math.floor((width + gap) / step))
  const used = count * step - gap
  return { count, offset: Math.max(0, (width - used) / 2), step }
}

/**
 * Shapes to draw: { rects: [{ x, y, w, h, r }] } for bar styles, or { path } (SVG path
 * data, also usable with Path2D) for the classic style.
 * `levels` are bar levels (0–1) for bar styles; `peaks` are [min, max] pairs per pixel
 * column for the classic style.
 */
export function waveformShapes({ style = 'bars', width, height, barWidth = 4, gap = 2, rounded = true, levels, peaks, scale = 1 }) {
  if (style === 'classic') {
    const mid = height / 2
    const columns = peaks.length / 2
    const top = []
    const bottom = []
    for (let x = 0; x < columns; x++) {
      const hi = Math.min(1, Math.max(-1, peaks[2 * x + 1] * scale))
      const lo = Math.min(1, Math.max(-1, peaks[2 * x] * scale))
      // At least half a pixel each way, so silence still shows a thin line.
      top.push(`${round2(x + 0.5)} ${round2(Math.min(mid - 0.5, mid - hi * mid))}`)
      bottom.push(`${round2(x + 0.5)} ${round2(Math.max(mid + 0.5, mid - lo * mid))}`)
    }
    const path = `M0 ${round2(mid)} L${top.join(' L')} L${width} ${round2(mid)} L${bottom.reverse().join(' L')} Z`
    return { path }
  }
  const { offset, step } = barLayout(width, barWidth, gap)
  const radius = rounded ? Math.min(barWidth / 2, 12) : 0
  const rects = []
  for (let i = 0; i < levels.length; i++) {
    const level = Math.min(1, Math.max(0, levels[i]))
    const h = Math.max(Math.min(height, 2), level * height)
    const y = style === 'bottom' ? height - h : (height - h) / 2
    rects.push({ x: round2(offset + i * step), y: round2(y), w: barWidth, h: round2(h), r: Math.min(radius, h / 2) })
  }
  return { rects }
}

// Keeps what CSS colours use, including the "/" before an alpha value (rgb(0 0 0 / 50%)).
const escapeAttr = value => String(value).replace(/[^#0-9a-zA-Z(),.%/ -]/g, '')

/** A complete SVG document for the shapes. */
export function waveformSvg({ width, height, shapes, color = '#e5322d', color2, background }) {
  const fill = color2 ? 'url(#wave)' : escapeAttr(color)
  // The fade runs across the whole picture, as on the canvas. In the default (bounding box)
  // units every bar would get the whole fade within its own few pixels.
  const defs = color2
    ? `<defs><linearGradient id="wave" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${width}" y2="0"><stop offset="0" stop-color="${escapeAttr(color)}"/><stop offset="1" stop-color="${escapeAttr(color2)}"/></linearGradient></defs>`
    : ''
  const back = background ? `<rect width="${width}" height="${height}" fill="${escapeAttr(background)}"/>` : ''
  const body = shapes.path
    ? `<path d="${shapes.path}" fill="${fill}"/>`
    : shapes.rects.map(r => `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}"${r.r ? ` rx="${round2(r.r)}"` : ''}/>`).join('')
  const group = shapes.path ? body : `<g fill="${fill}">${body}</g>`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${defs}${back}${group}</svg>`
}

/** The channels the image is drawn from. */
export function pickChannels(channels, choice) {
  if (choice === 'left' || channels.length === 1) return [channels[0]]
  if (choice === 'right') return [channels[1] || channels[0]]
  return channels
}
