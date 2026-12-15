// Colour palettes from pixels (DOM-free, tested in Node). Colours are first gathered in a
// 32,768-bin histogram (5 bits per channel) that keeps exact sums, so k-means runs on a few
// thousand weighted colours instead of millions of pixels. Clustering happens in OKLab,
// where equal distances look about equally different, and starts the same way every time
// (heaviest colour first, then k-means++ with a fixed seed): a preview and its download
// agree, and the same picture always gives the same palette.
import { rgbToOklab, oklabToRgb } from '../design/color.js'
import { clamp, seededRandom } from './image-edit-pixels.js'

const BINS = 32768

/** A histogram of colours. add(r, g, b, weight) takes 0-255 values (fractions allowed). */
export function colorHistogram() {
  const weights = new Float64Array(BINS)
  const sums = new Float64Array(BINS * 3)
  const bin = v => (v >= 255 ? 31 : v <= 0 ? 0 : Math.floor(v / 8))
  return {
    add(r, g, b, weight = 1) {
      if (!(weight > 0)) return
      const k = (bin(r) << 10) | (bin(g) << 5) | bin(b)
      weights[k] += weight
      sums[k * 3] += r * weight
      sums[k * 3 + 1] += g * weight
      sums[k * 3 + 2] += b * weight
    },
    /** Non-empty bins as their mean colour: [{ r, g, b, weight }]. */
    points() {
      const out = []
      for (let k = 0; k < BINS; k++) {
        const w = weights[k]
        if (w > 0) out.push({ r: sums[k * 3] / w, g: sums[k * 3 + 1] / w, b: sums[k * 3 + 2] / w, weight: w })
      }
      return out
    },
  }
}

/** OKLab [l, a, b] of a 0-255 colour. */
export function toLab(r, g, b) {
  const c = rgbToOklab({ r: r / 255, g: g / 255, b: b / 255 })
  return [c.l, c.a, c.b]
}

/** 0-255 [r, g, b] (clipped to the sRGB gamut) of an OKLab colour. */
export function fromLab(l, a, b) {
  const c = oklabToRgb(l, a, b)
  return [clamp(c.r, 0, 1) * 255, clamp(c.g, 0, 1) * 255, clamp(c.b, 0, 1) * 255]
}

const dist2 = (lab, i, centres, c) => {
  const dl = lab[i * 3] - centres[c * 3]
  const da = lab[i * 3 + 1] - centres[c * 3 + 1]
  const db = lab[i * 3 + 2] - centres[c * 3 + 2]
  return dl * dl + da * da + db * db
}

/**
 * Up to k representative colours of weighted points ({ r, g, b, weight }, 0-255).
 * Returns [{ r, g, b, weight, share }] with r, g, b rounded to whole numbers, heaviest
 * first. Fewer than k colours come back when the points hold fewer distinct colours.
 */
export function kmeansPalette(points, k, { seed = 7, iterations = 30 } = {}) {
  const n = points.length
  const total = points.reduce((sum, p) => sum + p.weight, 0)
  if (!n || !(total > 0)) return []
  const K = Math.max(1, Math.min(Math.round(k), n))
  const lab = new Float64Array(n * 3)
  const weight = new Float64Array(n)
  points.forEach((p, i) => {
    lab.set(toLab(p.r, p.g, p.b), i * 3)
    weight[i] = p.weight
  })

  // Seeding: the heaviest colour, then k-means++ (far, heavy colours are likelier picks).
  const centres = new Float64Array(K * 3)
  let heaviest = 0
  for (let i = 1; i < n; i++) if (weight[i] > weight[heaviest]) heaviest = i
  centres.set(lab.subarray(heaviest * 3, heaviest * 3 + 3), 0)
  const nearest = new Float64Array(n)
  for (let i = 0; i < n; i++) nearest[i] = dist2(lab, i, centres, 0)
  const random = seededRandom(seed)
  let count = 1
  while (count < K) {
    let sum = 0
    for (let i = 0; i < n; i++) sum += weight[i] * nearest[i]
    if (!(sum > 1e-12)) break // every remaining colour is already a centre
    let target = random() * sum
    let pick = -1
    for (let i = 0; i < n; i++) {
      if (!(nearest[i] > 0)) continue
      pick = i // rounding can leave target a hair above 0: then the last candidate is used
      target -= weight[i] * nearest[i]
      if (target <= 0) break
    }
    centres.set(lab.subarray(pick * 3, pick * 3 + 3), count * 3)
    for (let i = 0; i < n; i++) nearest[i] = Math.min(nearest[i], dist2(lab, i, centres, count))
    count++
  }

  // Lloyd iterations: assign to the nearest centre, move centres to the weighted means.
  const assign = new Int32Array(n).fill(-1)
  const sums = new Float64Array(count * 4)
  for (let round = 0; round < iterations; round++) {
    let changed = false
    sums.fill(0)
    for (let i = 0; i < n; i++) {
      let best = 0
      let bestD = Infinity
      for (let c = 0; c < count; c++) {
        const d = dist2(lab, i, centres, c)
        if (d < bestD) { bestD = d; best = c }
      }
      if (assign[i] !== best) { assign[i] = best; changed = true }
      const w = weight[i]
      sums[best * 4] += lab[i * 3] * w
      sums[best * 4 + 1] += lab[i * 3 + 1] * w
      sums[best * 4 + 2] += lab[i * 3 + 2] * w
      sums[best * 4 + 3] += w
    }
    for (let c = 0; c < count; c++) {
      const w = sums[c * 4 + 3]
      if (w > 0) for (let j = 0; j < 3; j++) centres[c * 3 + j] = sums[c * 4 + j] / w
    }
    if (!changed) break
  }

  const out = []
  for (let c = 0; c < count; c++) {
    const w = sums[c * 4 + 3]
    if (!(w > 0)) continue
    const [r, g, b] = fromLab(centres[c * 3], centres[c * 3 + 1], centres[c * 3 + 2])
    out.push({ r: Math.round(r), g: Math.round(g), b: Math.round(b), weight: w, share: w / total })
  }
  return out.sort((a, b) => b.weight - a.weight)
}

/** Nearest palette entry to a colour; `paletteLab` is a flat Float64Array of OKLab triples. */
export function nearestIndex(paletteLab, l, a, b) {
  let best = 0
  let bestD = Infinity
  for (let c = 0; c < paletteLab.length; c += 3) {
    const dl = l - paletteLab[c]
    const da = a - paletteLab[c + 1]
    const db = b - paletteLab[c + 2]
    const d = dl * dl + da * da + db * db
    if (d < bestD) { bestD = d; best = c / 3 }
  }
  return best
}

/** Flat OKLab triples for a list of [r, g, b] colours. */
export function paletteToLab(palette) {
  const out = new Float64Array(palette.length * 3)
  palette.forEach(([r, g, b], i) => out.set(toLab(r, g, b), i * 3))
  return out
}
