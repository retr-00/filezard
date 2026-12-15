// Spectrograms: how strong each frequency is over time. DOM-free.
// Each column is the spectrum of one Hann-windowed slice centred on that moment
// (a radix-2 FFT), in dB where a full-scale sine reads 0 dB. With several channels
// the power is averaged, so channels that are out of phase do not cancel.
import { createPacer } from './media-audio-common.js'

export const FFT_SIZES = [256, 512, 1024, 2048, 4096, 8192]

/** An in-place complex FFT of a power-of-two size. */
export function createFFT(size) {
  if (!(size >= 2) || (size & (size - 1))) throw new Error('FFT size must be a power of two')
  const levels = Math.round(Math.log2(size))
  const reverse = new Uint32Array(size)
  for (let i = 0; i < size; i++) {
    let r = 0
    for (let b = 0; b < levels; b++) r |= ((i >> b) & 1) << (levels - 1 - b)
    reverse[i] = r
  }
  const cos = new Float64Array(size / 2)
  const sin = new Float64Array(size / 2)
  for (let i = 0; i < size / 2; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / size)
    sin[i] = Math.sin((2 * Math.PI * i) / size)
  }
  return {
    size,
    /** Forward transform of (re, im), in place. */
    transform(re, im) {
      for (let i = 0; i < size; i++) {
        const j = reverse[i]
        if (j > i) {
          let t = re[i]; re[i] = re[j]; re[j] = t
          t = im[i]; im[i] = im[j]; im[j] = t
        }
      }
      for (let len = 2; len <= size; len <<= 1) {
        const half = len >> 1
        const step = size / len
        for (let i = 0; i < size; i += len) {
          for (let k = 0; k < half; k++) {
            const wr = cos[k * step]
            const wi = -sin[k * step]
            const a = i + k
            const b = a + half
            const tr = re[b] * wr - im[b] * wi
            const ti = re[b] * wi + im[b] * wr
            re[b] = re[a] - tr
            im[b] = im[a] - ti
            re[a] += tr
            im[a] += ti
          }
        }
      }
    },
  }
}

/** Periodic Hann window. */
export function hannWindow(size) {
  const w = new Float64Array(size)
  for (let i = 0; i < size; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size)
  return w
}

const FLOOR_DB = -200

/**
 * Spectrogram of the channels: `columns` spectra spread evenly over the audio. When a
 * column covers much more audio than one FFT (long recordings), up to `framesPerColumn`
 * slices spread across it are averaged, so short sounds between slices are not missed.
 * Returns { data: Float32Array(columns × bins) in dB, columns, bins, fftSize, sampleRate, duration }.
 */
export async function computeSpectrogram(channels, sampleRate, { fftSize = 2048, columns = 1000, framesPerColumn = 8, signal, progress } = {}) {
  const n = channels.length ? channels[0].length : 0
  const bins = fftSize / 2 + 1
  const data = new Float32Array(columns * bins).fill(FLOOR_DB)
  const fft = createFFT(fftSize)
  const window = hannWindow(fftSize)
  const scale = 2 / window.reduce((a, b) => a + b, 0) // so a full-scale sine reads 0 dB
  const re = new Float64Array(fftSize)
  const im = new Float64Array(fftSize)
  const power = new Float64Array(bins)
  const pacer = createPacer(signal)
  const span = n / columns
  const frames = Math.max(1, Math.min(framesPerColumn, Math.floor(span / fftSize)))
  for (let col = 0; col < columns; col++) {
    power.fill(0)
    for (let f = 0; f < frames; f++) {
      const centre = Math.round(col * span + ((f + 0.5) * span) / frames)
      const start = centre - fftSize / 2
      for (const channel of channels) {
        for (let i = 0; i < fftSize; i++) {
          const j = start + i
          re[i] = j >= 0 && j < n ? channel[j] * window[i] : 0
          im[i] = 0
        }
        fft.transform(re, im)
        for (let k = 0; k < bins; k++) power[k] += re[k] * re[k] + im[k] * im[k]
      }
    }
    const row = col * bins
    for (let k = 0; k < bins; k++) {
      const magnitude = Math.sqrt(power[k] / (channels.length * frames)) * scale
      data[row + k] = magnitude > 1e-10 ? 20 * Math.log10(magnitude) : FLOOR_DB
    }
    if ((col & 15) === 15) {
      progress?.(col / columns)
      await pacer.tick()
    }
  }
  progress?.(1)
  return { data, columns, bins, fftSize, sampleRate, duration: n / sampleRate }
}

// ── Frequency axis ──────────────────────────────────────────────────────

/** Frequency (Hz) at the middle of pixel row `row` (0 = top) of `rows`. */
export function frequencyAt(row, rows, { scale = 'log', minFreq, maxFreq }) {
  const t = 1 - (row + 0.5) / rows
  return scale === 'linear' ? minFreq + t * (maxFreq - minFreq) : minFreq * (maxFreq / minFreq) ** t
}

/** Pixel position (0 = top) of a frequency on the axis. */
export function yForFrequency(freq, rows, { scale = 'log', minFreq, maxFreq }) {
  const t = scale === 'linear' ? (freq - minFreq) / (maxFreq - minFreq) : Math.log(freq / minFreq) / Math.log(maxFreq / minFreq)
  return (1 - t) * rows
}

/** The lowest frequency a scale shows: 0 Hz for linear, 20 Hz (or the first bin) for log. */
export function axisRange(scale, sampleRate, fftSize, maxFreq) {
  const nyquist = sampleRate / 2
  const top = Math.min(nyquist, maxFreq || nyquist)
  const minFreq = scale === 'linear' ? 0 : Math.min(top / 2, Math.max(20, sampleRate / fftSize))
  return { minFreq, maxFreq: top }
}

/** Ticks for the frequency axis. */
export function frequencyTicks(minFreq, maxFreq, scale = 'log') {
  if (scale === 'linear') {
    const steps = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]
    const step = steps.find(s => (maxFreq - minFreq) / s <= 8) || 50000
    const ticks = []
    for (let f = Math.ceil(minFreq / step) * step; f <= maxFreq + 1e-9; f += step) ticks.push(f)
    return ticks
  }
  const ticks = []
  for (let decade = 10; decade <= 100000; decade *= 10) {
    for (const m of [1, 2, 5]) {
      const f = decade * m
      if (f >= minFreq && f <= maxFreq) ticks.push(f)
    }
  }
  return ticks
}

/** "500", "1k", "2.5k" */
export function formatHzShort(freq) {
  if (freq >= 1000) return `${Number((freq / 1000).toFixed(1))}k`
  return String(Math.round(freq))
}

/** Ticks for a time axis of `duration` seconds: about `count` round values. */
export function timeTicks(duration, count = 8) {
  const steps = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600]
  const step = steps.find(s => duration / s <= count) || 7200
  const ticks = []
  for (let t = 0; t <= duration + 1e-9; t += step) ticks.push(Math.round(t * 1000) / 1000)
  return ticks
}

// ── Colours and rendering ───────────────────────────────────────────────

export const COLOR_MAPS = {
  heat: { label: 'Heat', stops: [[0, 0, 0], [38, 8, 72], [120, 20, 110], [200, 48, 72], [244, 120, 40], [252, 200, 80], [255, 255, 230]] },
  ocean: { label: 'Ocean', stops: [[0, 0, 0], [8, 24, 72], [18, 72, 150], [28, 140, 190], [90, 210, 210], [220, 250, 245]] },
  forest: { label: 'Forest', stops: [[0, 0, 0], [6, 40, 20], [20, 96, 52], [60, 160, 80], [170, 220, 120], [245, 255, 220]] },
  gray: { label: 'Greyscale', stops: [[0, 0, 0], [255, 255, 255]] },
}

/** `steps` RGB colours spread evenly along a colour map: Uint8Array [r, g, b, r, g, b, …]. */
export function colorRamp(name, steps = 256) {
  const stops = (COLOR_MAPS[name] || COLOR_MAPS.heat).stops
  const out = new Uint8Array(steps * 3)
  for (let i = 0; i < steps; i++) {
    const pos = (i / (steps - 1)) * (stops.length - 1)
    const k = Math.min(stops.length - 2, Math.floor(pos))
    const f = pos - k
    for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.round(stops[k][c] + (stops[k + 1][c] - stops[k][c]) * f)
  }
  return out
}

/**
 * Draws a spectrogram into RGBA pixels (one pixel column per spectrogram column).
 * Rows that span several FFT bins take the strongest; rows between bins interpolate.
 * Returns { width, height, pixels: Uint8ClampedArray }.
 */
export function renderSpectrogram(spec, { height = 400, scale = 'log', minFreq, maxFreq, rangeDb = 90, colorMap = 'heat' } = {}) {
  const { data, columns, bins, fftSize, sampleRate } = spec
  const ramp = colorRamp(colorMap, 256)
  const binHz = sampleRate / fftSize
  const axis = { scale, minFreq, maxFreq }
  // For every row: the bins it covers, or the two bins it falls between.
  const lo = new Int32Array(height)
  const hi = new Int32Array(height)
  const frac = new Float32Array(height)
  for (let row = 0; row < height; row++) {
    const top = frequencyAt(row - 0.5, height, axis) / binHz
    const bottom = frequencyAt(row + 0.5, height, axis) / binHz
    const centre = frequencyAt(row, height, axis) / binHz
    if (top - bottom >= 1) {
      lo[row] = Math.max(0, Math.ceil(bottom))
      hi[row] = Math.min(bins - 1, Math.floor(top))
      frac[row] = -1 // take the strongest bin in [lo, hi]
    } else {
      lo[row] = Math.max(0, Math.min(bins - 1, Math.floor(centre)))
      hi[row] = Math.min(bins - 1, lo[row] + 1)
      frac[row] = centre - lo[row]
    }
  }
  const pixels = new Uint8ClampedArray(columns * height * 4)
  for (let col = 0; col < columns; col++) {
    const base = col * bins
    for (let row = 0; row < height; row++) {
      let db
      if (frac[row] < 0) {
        db = -Infinity
        for (let k = lo[row]; k <= hi[row]; k++) if (data[base + k] > db) db = data[base + k]
      } else {
        db = data[base + lo[row]] * (1 - frac[row]) + data[base + hi[row]] * frac[row]
      }
      const t = Math.min(1, Math.max(0, (db + rangeDb) / rangeDb))
      const c = Math.round(t * 255) * 3
      const p = (row * columns + col) * 4
      pixels[p] = ramp[c]
      pixels[p + 1] = ramp[c + 1]
      pixels[p + 2] = ramp[c + 2]
      pixels[p + 3] = 255
    }
  }
  return { width: columns, height, pixels }
}

/** The level (dB) shown at a column and frequency, for a hover read-out. */
export function levelAt(spec, column, freq) {
  const k = Math.round(freq / (spec.sampleRate / spec.fftSize))
  if (column < 0 || column >= spec.columns || k < 0 || k >= spec.bins) return null
  return spec.data[column * spec.bins + k]
}

/** Option schema for the spectrogram tool (rendered with OptionsForm). */
export const SPECTROGRAM_OPTIONS = [
  {
    key: 'fftSize', label: 'Frequency detail', type: 'select', default: '2048',
    choices: [
      { value: '512', label: 'Low (sharpest timing)' },
      { value: '1024', label: 'Medium-low' },
      { value: '2048', label: 'Medium' },
      { value: '4096', label: 'High' },
      { value: '8192', label: 'Very high (blurrier timing)' },
    ],
    help: 'More frequency detail separates close notes but smears quick sounds over time.',
  },
  { key: 'scale', label: 'Frequency scale', type: 'select', default: 'log', choices: [{ value: 'log', label: 'Logarithmic (like hearing)' }, { value: 'linear', label: 'Linear' }] },
  {
    key: 'maxFreq', label: 'Highest frequency', type: 'select', default: 'all',
    choices: [
      { value: 'all', label: 'Everything in the file' },
      { value: '16000', label: '16 kHz' },
      { value: '8000', label: '8 kHz (speech)' },
      { value: '4000', label: '4 kHz' },
      { value: '2000', label: '2 kHz' },
    ],
  },
  {
    key: 'range', label: 'Quietest level shown', type: 'select', default: '90',
    choices: [{ value: '60', label: '−60 dB' }, { value: '80', label: '−80 dB' }, { value: '90', label: '−90 dB' }, { value: '120', label: '−120 dB' }],
  },
  { key: 'colors', label: 'Colours', type: 'select', default: 'heat', choices: Object.entries(COLOR_MAPS).map(([value, map]) => ({ value, label: map.label })) },
  {
    key: 'channel', label: 'Channels', type: 'select', default: 'mix',
    choices: [{ value: 'mix', label: 'All channels' }, { value: 'left', label: 'Left (or mono)' }, { value: 'right', label: 'Right' }],
  },
]

/** CSS gradient of a colour map, for a legend. */
export function colorMapCss(name) {
  const { stops } = COLOR_MAPS[name] || COLOR_MAPS.heat
  return `linear-gradient(to right, ${stops.map((s, i) => `rgb(${s.join(',')}) ${Math.round((i / (stops.length - 1)) * 100)}%`).join(', ')})`
}
