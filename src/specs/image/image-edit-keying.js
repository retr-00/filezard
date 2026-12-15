// Background keying (ImageOpTool specs): Remove White Background and Green Screen Remover.
// Both decide by colour, not by recognising objects: they suit logos, scans, product shots
// on plain white, and footage stills shot on a studio green or blue screen. Results are
// saved as PNG so the transparency survives.
import { clamp, luma, num, hexToRgb } from './image-edit-pixels.js'

// ── Remove white background ────────────────────────────────────────────────

/** How far a colour is from white: 0 for white, 1 when any channel is 0. */
export const whiteDistance = (r, g, b) => Math.max(255 - r, 255 - g, 255 - b) / 255

/** Opacity from a distance: 0 up to `from`, rising evenly to 1 at `to` (a hard cut if they meet). */
export const ramp = (d, from, to) => (to > from ? clamp((d - from) / (to - from), 0, 1) : d > from ? 1 : 0)

/**
 * Background pixels reachable from the picture's border: flood fill through 4-neighbours that
 * are close to white (distance at most `limit`) or already transparent. Returns a Uint8Array
 * mask with 1 for every such pixel.
 */
export function edgeConnected(imageData, limit) {
  const { data, width: w, height: h } = imageData
  const n = w * h
  const mask = new Uint8Array(n)
  const stack = new Int32Array(n)
  const max = limit * 255
  let top = 0
  const push = p => {
    if (mask[p]) return
    const i = p * 4
    if (data[i + 3] !== 0 && Math.max(255 - data[i], 255 - data[i + 1], 255 - data[i + 2]) > max) return
    mask[p] = 1
    stack[top++] = p
  }
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x) }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1) }
  while (top) {
    const p = stack[--top]
    const x = p % w
    if (x > 0) push(p - 1)
    if (x < w - 1) push(p + 1)
    if (p >= w) push(p - w)
    if (p < n - w) push(p + w)
  }
  return mask
}

/**
 * White to transparent. Pixels within `tolerance` of white vanish, those past
 * tolerance + softness stay, and the ones between turn partly transparent. With cleanEdges
 * their colour is "un-mixed" from white (colour = 255 − (255 − c) ÷ opacity), so soft edges
 * keep their true colour and show no white halo on dark backgrounds. With `connected`, only
 * white that touches the picture's border is removed.
 */
export function removeWhite(imageData, { tolerance = 0.12, softness = 0.2, connected = false, cleanEdges = true } = {}) {
  const { data, width, height } = imageData
  const from = clamp(tolerance, 0, 1)
  const to = from + Math.max(0, softness)
  const mask = connected ? edgeConnected(imageData, to) : null
  for (let p = 0, i = 0; p < width * height; p++, i += 4) {
    if (mask && !mask[p]) continue
    const f = ramp(whiteDistance(data[i], data[i + 1], data[i + 2]), from, to)
    if (f >= 1) continue
    if (cleanEdges && f > 0) {
      data[i] = 255 - (255 - data[i]) / f
      data[i + 1] = 255 - (255 - data[i + 1]) / f
      data[i + 2] = 255 - (255 - data[i + 2]) / f
    }
    data[i + 3] *= f
  }
  return imageData
}

export const removeWhiteBackground = {
  options: [
    { key: 'tolerance', label: 'How close to white', type: 'range', min: 0, max: 60, default: 10, unit: '%', help: 'Raise it to also remove off-white, paper texture and light shadows.' },
    { key: 'softness', label: 'Edge softness', type: 'range', min: 0, max: 60, default: 20, unit: '%', help: 'Colours just past the limit fade out gradually, for smooth outlines.' },
    { key: 'connected', label: 'Only white that touches the edges', type: 'toggle', default: false, help: 'Keeps white inside the subject, such as white text in a logo or a white shirt.' },
    { key: 'cleanEdges', label: 'Remove the white fringe', type: 'toggle', default: true, help: 'Restores the true colour of soft edges so they look right on dark backgrounds.' },
  ],
  notes: 'This removes white by colour; it does not recognise objects. It works best on logos, drawings, scans and product photos on plain white. The result is a PNG with a transparent background.',
  apply: (imageData, o) => removeWhite(imageData, {
    tolerance: num(o.tolerance, 10, 0, 60) / 100,
    softness: num(o.softness, 20, 0, 60) / 100,
    connected: !!o.connected,
    cleanEdges: o.cleanEdges !== false,
  }),
  output: { type: 'image/png', suffix: '_transparent' },
}

// ── Green screen ────────────────────────────────────────────────────────────

/** Chroma (blue and red difference) of a colour, ITU-R BT.601. Brightness is left out, so shadows on the screen still match. */
export const chromaB = (r, g, b) => -0.168736 * r - 0.331264 * g + 0.5 * b
export const chromaR = (r, g, b) => 0.5 * r - 0.418688 * g - 0.081312 * b

/** The screen colour: the median of each channel along a border band 2% of the picture thick. */
export function detectKeyColor(imageData) {
  const { data, width: w, height: h } = imageData
  const band = Math.max(1, Math.round(Math.min(w, h) * 0.02))
  const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)]
  let count = 0
  for (let y = 0; y < h; y++) {
    const edgeRow = y < band || y >= h - band
    for (let x = 0; x < w; x++) {
      if (!edgeRow && x >= band && x < w - band) { x = w - band - 1; continue }
      const i = (y * w + x) * 4
      if (data[i + 3] < 128) continue
      hist[0][data[i]]++
      hist[1][data[i + 1]]++
      hist[2][data[i + 2]]++
      count++
    }
  }
  if (!count) return [0, 177, 64]
  return hist.map(bins => {
    let seen = 0
    for (let v = 0; v < 256; v++) {
      seen += bins[v]
      if (seen * 2 >= count) return v
    }
    return 255
  })
}

/** The channel (0 red, 1 green, 2 blue) that clearly dominates a colour, or -1. */
export function dominantChannel([r, g, b]) {
  const sorted = [r, g, b].map((v, i) => [v, i]).sort((a, c) => c[0] - a[0])
  return sorted[0][0] - sorted[1][0] >= 30 ? sorted[0][1] : -1
}

/**
 * Whether a colour is strong enough to key: its chroma is at least 15 (of about 130 for pure
 * colours) and at least 18% of its brightness. Green, blue and any other vivid screen (cyan,
 * yellow) pass, dim ones included; white, greys, near-black, beige and pastels do not.
 */
export function isScreenColor(key) {
  const c = Math.hypot(chromaB(...key), chromaR(...key))
  return c >= 15 && c >= 0.18 * Math.max(20, luma(...key))
}

/**
 * The screen colour read from the picture's edges, or null when the edges are not a clearly
 * coloured screen. Keying a white, grey or muted colour would also remove every white, grey
 * and black part of the subject, so then nothing is removed (the option's help says so; the
 * image shell has no way to show a message without failing the preview).
 */
export function autoKeyColor(imageData) {
  const key = detectKeyColor(imageData)
  return isScreenColor(key) ? key : null
}

/**
 * How far a colour is from the screen colour, as a share of the screen's own chroma
 * (0 = the screen, about 1 = grey). Two measures, and the smaller one counts: the plain
 * chroma difference, which handles bright spots on the screen, and the chroma relative to
 * brightness, which handles shadows (a shadow has less chroma but the same hue and
 * saturation). Brightness below 35% of the screen's is treated as 35%, so the noisy chroma
 * of near-black pixels never matches by accident.
 */
export function keyDistance(key) {
  const kb = chromaB(...key)
  const kr = chromaR(...key)
  const scale = Math.max(40, Math.hypot(kb, kr))
  const ky = Math.max(20, luma(...key))
  const floor = ky * 0.35
  const nb = kb / ky
  const nr = kr / ky
  const nscale = Math.max(0.15, Math.hypot(nb, nr))
  return (r, g, b) => {
    const pb = chromaB(r, g, b)
    const pr = chromaR(r, g, b)
    const plain = Math.hypot(pb - kb, pr - kr) / scale
    const y = Math.max(floor, luma(r, g, b))
    const relative = Math.hypot(pb / y - nb, pr / y - nr) / nscale
    return plain < relative ? plain : relative
  }
}

/**
 * Chroma key: pixels within `tolerance` of the screen colour (see keyDistance) turn
 * transparent, with a soft ramp of `softness`. `despill` (0-1) pulls the screen's dominant
 * channel down towards the others, removing the green (or blue) tint that bounces onto hair
 * and edges. With `background` ([r, g, b]) the result is placed on that colour instead of
 * being left transparent.
 */
export function chromaKey(imageData, { key = [0, 177, 64], tolerance = 0.4, softness = 0.15, despill = 0.7, background = null } = {}) {
  const { data } = imageData
  const distance = keyDistance(key)
  const from = clamp(tolerance, 0, 2)
  const to = from + Math.max(0, softness)
  const dom = dominantChannel(key)
  const pull = clamp(despill, 0, 1)
  for (let i = 0; i < data.length; i += 4) {
    let r = data[i]
    let g = data[i + 1]
    let b = data[i + 2]
    const f = ramp(distance(r, g, b), from, to)
    if (dom >= 0 && pull > 0) {
      if (dom === 1) { const limit = Math.max(r, b); if (g > limit) g -= pull * (g - limit) }
      else if (dom === 2) { const limit = Math.max(r, g); if (b > limit) b -= pull * (b - limit) }
      else { const limit = Math.max(g, b); if (r > limit) r -= pull * (r - limit) }
    }
    if (background) {
      data[i] = r * f + background[0] * (1 - f)
      data[i + 1] = g * f + background[1] * (1 - f)
      data[i + 2] = b * f + background[2] * (1 - f)
    } else {
      data[i] = r
      data[i + 1] = g
      data[i + 2] = b
      data[i + 3] *= f
    }
  }
  return imageData
}

export const SCREENS = { green: '#00b140', blue: '#0047bb' }

export const greenScreenRemover = {
  options: [
    {
      key: 'screen', label: 'Screen colour', type: 'select', default: 'auto',
      choices: [
        { value: 'auto', label: 'Detect from the picture’s edges' },
        { value: 'green', label: 'Green screen' },
        { value: 'blue', label: 'Blue screen' },
        { value: 'custom', label: 'Pick the colour' },
      ],
      help: 'Detecting reads the screen colour along the picture’s edges. If the edges are white, grey or a muted colour, nothing is removed; choose the screen colour instead.',
    },
    { key: 'keyColor', label: 'Screen colour', type: 'color', default: '#00b140', show: v => v.screen === 'custom', help: 'Strong, saturated colours key best; greys and whites cannot be keyed this way.' },
    { key: 'tolerance', label: 'Tolerance', type: 'range', min: 0, max: 100, default: 40, unit: '%', help: 'Raise it if patches or shadows of the screen remain; lower it if parts of the subject vanish.' },
    { key: 'softness', label: 'Edge softness', type: 'range', min: 0, max: 100, default: 15, unit: '%' },
    { key: 'despill', label: 'Remove colour spill', type: 'range', min: 0, max: 100, default: 70, unit: '%', help: 'Takes the green (or blue) tint off hair and edges. Lower it if the subject itself has that colour.' },
    {
      key: 'background', label: 'New background', type: 'select', default: 'transparent',
      choices: [{ value: 'transparent', label: 'Transparent (PNG)' }, { value: 'color', label: 'A colour' }],
    },
    { key: 'bgColor', label: 'Background colour', type: 'color', default: '#ffffff', show: v => v.background === 'color' },
  ],
  notes: 'Made for photos and video stills shot on an evenly lit green or blue screen. It removes a colour; it does not recognise people or objects.',
  apply: (imageData, o) => {
    const key = o.screen === 'auto' ? autoKeyColor(imageData) : hexToRgb(o.screen === 'custom' ? o.keyColor : SCREENS[o.screen] || SCREENS.green, [0, 177, 64])
    if (!key) return imageData // the edges are not a coloured screen: leave the picture as it is
    return chromaKey(imageData, {
      key,
      tolerance: num(o.tolerance, 40, 0, 100) / 100,
      softness: num(o.softness, 15, 0, 100) / 100,
      despill: num(o.despill, 70, 0, 100) / 100,
      background: o.background === 'color' ? hexToRgb(o.bgColor, [255, 255, 255]) : null,
    })
  },
  output: { type: o => (o.background === 'color' ? 'keep' : 'image/png'), suffix: '_keyed' },
}
