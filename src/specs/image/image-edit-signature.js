// Signature Extractor (FileTool spec): lifts a handwritten signature off a photo or scan of
// paper into a transparent PNG trimmed to the ink.
//   1. Paper brightness is estimated around every pixel: a sliding maximum and then a sliding
//      minimum over a window wider than a pen stroke. Strokes are stepped over, while anything
//      wider than the window (a shadow) and every gradient keeps its own brightness right up
//      to its edge, so shadows and uneven light do not count as ink. A second, wider window
//      finds the marks that are too wide for the first one yet have paper on both sides (a
//      bold marker stroke): those are ink as far in from their edges as a softer estimate
//      has them.
//   2. Each pixel's ink opacity comes from how much darker it is than that paper.
//   3. Optional clean-up drops specks, dark strips lying along the photo's edges and the faint
//      pixels that are not part of a stroke (they would stop the picture being trimmed).
//   4. The ink keeps its own colour (un-mixed from the paper) or takes a chosen colour.
// All of this is DOM-free and tested in Node; only decoding and encoding use the browser.
import { clamp, num, hexToRgb, lumaMap, boxBlurLine, smoothstep } from './image-edit-pixels.js'
import { browserCodec, outputName } from './image-edit-codec.js'
import { formatNumber } from '../util.js'

/** Photos are worked on at most this many pixels on their longest side (plenty for a signature). */
export const SIGNATURE_MAX_SIDE = 3000

/** Sliding maximum over [i − r, i + r] (clipped to the line), in linear time with a deque of indexes. */
export function maxLine(src, dst, n, r, deque) {
  let head = 0
  let tail = 0
  let next = 0
  for (let i = 0; i < n; i++) {
    const hi = Math.min(n - 1, i + r)
    while (next <= hi) {
      while (tail > head && src[deque[tail - 1]] <= src[next]) tail--
      deque[tail++] = next++
    }
    while (deque[head] < i - r) head++
    dst[i] = src[deque[head]]
  }
}

/** Sliding minimum over [i − r, i + r] (clipped to the line): the mirror of maxLine. */
export function minLine(src, dst, n, r, deque) {
  let head = 0
  let tail = 0
  let next = 0
  for (let i = 0; i < n; i++) {
    const hi = Math.min(n - 1, i + r)
    while (next <= hi) {
      while (tail > head && src[deque[tail - 1]] >= src[next]) tail--
      deque[tail++] = next++
    }
    while (deque[head] < i - r) head++
    dst[i] = src[deque[head]]
  }
}

/**
 * The radius of the paper estimate for a picture: 2.5% of its long side, at most a tenth of
 * its short side (a picture cropped to a long, low signature), at least 4 pixels. Shadows
 * wider than about twice this are told apart from thin strokes.
 */
export function paperRadius(width, height) {
  return Math.max(4, Math.round(Math.min(0.1 * Math.min(width, height), 0.025 * Math.max(width, height))))
}

/** The wider window of the paper estimate, as a multiple of paperRadius(): marks up to twice this wide are told apart from shadows. */
const WIDE = 2.5

/** A mark between the two windows that is not even this much darker than the paper around it is left alone (noise, texture). */
const FAINT = 0.1

/**
 * Paper brightness around each pixel of a luma map: what the photo would show there without
 * the ink. The map is smoothed over 3 × 3 pixels (so one bright noise pixel is not taken for
 * paper), then a sliding maximum of `radius` and a sliding minimum of `radius` + 1 are taken
 * (a morphological closing; the extra pixel takes back what the smoothing spread across a
 * hard edge). Dark marks narrower than the 2 × radius + 1 window are filled with the paper
 * around them; wider dark areas and gradients keep their own brightness, edges included.
 *
 * With `wide` larger than `radius`, the same closing is taken with that radius too. Where it
 * is brighter, the pixel is in a mark wider than the first window that still has paper on
 * both sides within the second: a bold stroke rather than a shadow, which is larger. When
 * such a mark is over 10% darker than that paper it gets the softer estimate this tool used
 * before (a sliding maximum of `soft`, then a box blur of `soft`, on the unsmoothed map),
 * never above the wide closing: it is ink as far in from its edges as it was then, instead
 * of coming out as an outline only. `soft` 0 leaves this out.
 * A shadow or a desk wider than the second window is not touched, so it leaves no band.
 *
 * Such a mark is not made ink all the way across, however dark it is. A strip of desk along
 * an edge that the second window still steps over looks the same to the closing (the
 * picture's border stands in for paper), and as one solid piece it would join a stroke that
 * touches it and take the whole signature with it in clean-up. With the softer estimate the
 * strip leaves the band it always did, and the signature stays.
 */
export function paperMap(L, width, height, radius, { wide = radius, soft = 0 } = {}) {
  const r = Math.max(1, Math.round(radius))
  const R = Math.max(r, Math.round(wide))
  const size = Math.max(width, height)
  const line = new Float32Array(size)
  const tmp = new Float32Array(size)
  const deque = new Int32Array(size)
  const pass = (map, filter) => {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) line[x] = map[y * width + x]
      filter(line, tmp, width)
      for (let x = 0; x < width; x++) map[y * width + x] = tmp[x]
    }
    for (let x = 0; x < width; x++) {
      for (let y = 0; y < height; y++) line[y] = map[y * width + x]
      filter(line, tmp, height)
      for (let y = 0; y < height; y++) map[y * width + x] = tmp[y]
    }
  }
  const out = L.slice()
  pass(out, (src, dst, n) => boxBlurLine(src, dst, n, 1))
  pass(out, (src, dst, n) => maxLine(src, dst, n, r, deque))
  // A maximum of r and then of R − r is a maximum of R.
  const far = R > r ? out.slice() : null
  if (far) {
    pass(far, (src, dst, n) => maxLine(src, dst, n, R - r, deque))
    pass(far, (src, dst, n) => minLine(src, dst, n, R + 1, deque))
  }
  pass(out, (src, dst, n) => minLine(src, dst, n, r + 1, deque))
  if (!far) return out
  const s = Math.round(soft)
  let before = null // worked out only when a mark calls for it: most photos have none
  for (let p = 0; p < out.length; p++) {
    const around = far[p]
    const darker = around - out[p]
    if (s > 0 && darker > FAINT * around) {
      if (!before) {
        before = L.slice()
        pass(before, (src, dst, n) => maxLine(src, dst, n, s, deque))
        pass(before, (src, dst, n) => boxBlurLine(src, dst, n, s))
      }
      out[p] = Math.max(out[p], Math.min(before[p], around))
    }
  }
  return out
}

/**
 * Ink opacity (0-1): darkness relative to the paper, (paper − pixel) ÷ paper, mapped through
 * a smooth step. Higher sensitivity starts the step lower (faint pencil counts); higher
 * smoothness makes the step wider (softer edges).
 */
export function inkAlpha(L, paper, { sensitivity = 0.5, smoothness = 0.4 } = {}) {
  const from = 0.32 - 0.26 * clamp(sensitivity, 0, 1)
  const to = from + 0.04 + 0.3 * clamp(smoothness, 0, 1)
  const alpha = new Float32Array(L.length)
  for (let p = 0; p < L.length; p++) {
    const P = paper[p]
    alpha[p] = smoothstep(from, to, (P - L[p]) / Math.max(P, 16))
  }
  return alpha
}

/**
 * Clears what is not signature from an opacity map, in place. Ink areas are 8-connected
 * pixels with opacity above 0.1. An area is cleared when
 *   - it has fewer than `dotArea` pixels (dust, noise);
 *   - it has fewer than `minArea` pixels, unless it is a pen mark beside a larger area that
 *     stays: the dot of an "i" or a full stop is kept, the same dot alone on the page is a
 *     speck. "Beside" means no further from the rectangle around one of the larger areas than
 *     half the short side of the rectangle around all of them; a pen mark is at least half
 *     opaque on average (paper texture that just passes for ink is much fainter);
 *   - with `edges`, it lies along the border: at least 80% of it is within `edgeDepth` pixels
 *     of the border (by default 5% of the short side, at least 4), and it touches at least 5%
 *     of the border's length, either by itself (a sliver of desk, a shadow at the rim) or
 *     together with the other such areas on the same side of the picture (the dark streaks
 *     of a desk's grain). A signature cut off by a tight crop touches the border too, but
 *     most of it is further in, so it is kept, and so are a few stroke ends cut off on
 *     another side than the desk.
 * Fainter pixels (opacity up to 0.1) stay only where they touch an area that stays: they are
 * the soft rim of a stroke there, and stray noise anywhere else.
 * Returns how many pixels were cleared.
 */
export function cleanUp(alpha, width, height, { minArea = 8, dotArea = minArea, edges = true, edgeDepth } = {}) {
  const n = width * height
  const seen = new Uint8Array(n)
  const queue = new Int32Array(n) // every area's pixels, one area after another
  const alongEdge = Math.max(8, 0.05 * 2 * (width + height))
  const depth = edgeDepth ?? Math.max(4, Math.round(0.05 * Math.min(width, height)))
  const rims = [] // areas along the border: from, to, opacity, x0, y0, x1, y1, then border pixels on the top, bottom, left, right
  const sides = [0, 0, 0, 0] // border pixels of those areas on each side: top, bottom, left, right
  const boxes = [] // rectangles around the larger areas that stay: x0, y0, x1, y1
  const dots = [] // pen marks between dotArea and minArea: from, to, centre x, centre y
  let cleared = 0
  let tail = 0
  const clear = (from, to) => {
    for (let k = from; k < to; k++) alpha[queue[k]] = 0
    cleared += to - from
  }
  const settle = (from, to, opacity, x0, y0, x1, y1) => {
    const size = to - from
    if (size >= minArea) boxes.push(x0, y0, x1, y1)
    else if (size >= dotArea && opacity >= 0.5 * size) dots.push(from, to, (x0 + x1) / 2, (y0 + y1) / 2)
    else clear(from, to)
  }
  for (let start = 0; start < n; start++) {
    if (seen[start] || alpha[start] <= 0.1) continue
    const from = tail
    let head = tail
    let border = 0
    let top = 0
    let bottom = 0
    let left = 0
    let right = 0
    let rim = 0
    let opacity = 0
    let x0 = width
    let y0 = height
    let x1 = -1
    let y1 = -1
    seen[start] = 1
    queue[tail++] = start
    while (head < tail) {
      const p = queue[head++]
      const x = p % width
      const y = (p - x) / width
      const toBorder = Math.min(x, y, width - 1 - x, height - 1 - y)
      if (toBorder === 0) {
        border++
        if (y === 0) top++
        if (y === height - 1) bottom++
        if (x === 0) left++
        if (x === width - 1) right++
      }
      if (toBorder < depth) rim++
      opacity += alpha[p]
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy
        if (yy < 0 || yy >= height) continue
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx
          if (xx < 0 || xx >= width) continue
          const q = yy * width + xx
          if (seen[q] || alpha[q] <= 0.1) continue
          seen[q] = 1
          queue[tail++] = q
        }
      }
    }
    if (!edges || border === 0 || rim < 0.8 * (tail - from)) settle(from, tail, opacity, x0, y0, x1, y1)
    else if (border >= alongEdge) clear(from, tail)
    else {
      rims.push(from, tail, opacity, x0, y0, x1, y1, top, bottom, left, right)
      sides[0] += top
      sides[1] += bottom
      sides[2] += left
      sides[3] += right
    }
  }
  // Smaller areas along the border are added up side by side: the many streaks of a grainy desk
  // go together, a few stroke ends cut off by the crop stay.
  for (let k = 0; k < rims.length; k += 11) {
    let clutter = false
    for (let side = 0; side < 4; side++) if (rims[k + 7 + side] > 0 && sides[side] >= alongEdge) clutter = true
    if (clutter) clear(rims[k], rims[k + 1])
    else settle(rims[k], rims[k + 1], rims[k + 2], rims[k + 3], rims[k + 4], rims[k + 5], rims[k + 6])
  }
  let short = 0 // the short side of the rectangle around all the larger areas
  if (boxes.length) {
    let x0 = width
    let y0 = height
    let x1 = -1
    let y1 = -1
    for (let b = 0; b < boxes.length; b += 4) {
      x0 = Math.min(x0, boxes[b])
      y0 = Math.min(y0, boxes[b + 1])
      x1 = Math.max(x1, boxes[b + 2])
      y1 = Math.max(y1, boxes[b + 3])
    }
    short = Math.min(x1 - x0 + 1, y1 - y0 + 1)
  }
  const reach = Math.max(4, Math.round(0.5 * short))
  for (let k = 0; k < dots.length; k += 4) {
    const x = dots[k + 2]
    const y = dots[k + 3]
    let beside = false
    for (let b = 0; b < boxes.length && !beside; b += 4) {
      beside = x >= boxes[b] - reach && x <= boxes[b + 2] + reach && y >= boxes[b + 1] - reach && y <= boxes[b + 3] + reach
    }
    if (!beside) clear(dots[k], dots[k + 1])
  }
  // Only areas that stay are above 0.1 now, so a faint pixel is kept when one of its neighbours is.
  for (let p = 0; p < n; p++) {
    if (alpha[p] <= 0 || alpha[p] > 0.1) continue
    const x = p % width
    const y = (p - x) / width
    let kept = false
    for (let dy = -1; dy <= 1 && !kept; dy++) {
      const yy = y + dy
      if (yy < 0 || yy >= height) continue
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx
        if (xx >= 0 && xx < width && alpha[yy * width + xx] > 0.1) { kept = true; break }
      }
    }
    if (!kept) {
      alpha[p] = 0
      cleared++
    }
  }
  return cleared
}

/** The smallest rectangle holding every pixel more opaque than `min`, or null. */
export function inkBounds(alpha, width, height, min = 0.04) {
  let x0 = width
  let y0 = height
  let x1 = -1
  let y1 = -1
  for (let y = 0, p = 0; y < height; y++) {
    for (let x = 0; x < width; x++, p++) {
      if (alpha[p] <= min) continue
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

/** A rectangle grown by `margin` on every side, kept inside width × height. */
export function expandRect(rect, margin, width, height) {
  const x = Math.max(0, rect.x - margin)
  const y = Math.max(0, rect.y - margin)
  return { x, y, w: Math.min(width, rect.x + rect.w + margin) - x, h: Math.min(height, rect.y + rect.h + margin) - y }
}

/** A cropped copy of RGBA pixels. */
export function cropPixels({ data, width }, rect) {
  const out = new Uint8ClampedArray(rect.w * rect.h * 4)
  for (let y = 0; y < rect.h; y++) {
    const from = ((rect.y + y) * width + rect.x) * 4
    out.set(data.subarray(from, from + rect.w * 4), y * rect.w * 4)
  }
  return { data: out, width: rect.w, height: rect.h }
}

export const INKS = { black: '#111111', blue: '#1b3a8c' }

/**
 * Turns the paper transparent and keeps the ink, in place. Returns { imageData, bounds }
 * (bounds: the ink's rectangle, or null when no ink is left).
 */
export function extractSignature(imageData, o = {}) {
  const { data, width: w, height: h } = imageData
  // A picture that already has a transparent background is read as if it lay on white paper.
  for (let i = 0; i < data.length; i += 4) {
    const opacity = data[i + 3]
    if (opacity === 255) continue
    const white = 255 - opacity
    data[i] = (data[i] * opacity) / 255 + white
    data[i + 1] = (data[i + 1] * opacity) / 255 + white
    data[i + 2] = (data[i + 2] * opacity) / 255 + white
    data[i + 3] = 255
  }
  const L = lumaMap(imageData)
  const radius = paperRadius(w, h)
  const wide = Math.round(WIDE * radius)
  // `soft` is the radius this tool's first paper estimate used: 2.5% of the short side.
  const paper = paperMap(L, w, h, radius, { wide, soft: Math.max(4, Math.round(0.025 * Math.min(w, h))) })
  const alpha = inkAlpha(L, paper, { sensitivity: num(o.sensitivity, 50, 0, 100) / 100, smoothness: num(o.smoothness, 40, 0, 100) / 100 })
  if (o.cleanup !== false) {
    const before = Float32Array.from(alpha)
    // A strip of desk along an edge is read as ink in one piece when it is up to `radius` thick
    // (see paperMap); a deeper one with dark grain can be, so the rim is 15% of the short side.
    const edgeDepth = Math.max(radius + 2, Math.round(0.15 * Math.min(w, h)))
    cleanUp(alpha, w, h, { minArea: Math.max(8, Math.round(w * h * 0.00002)), dotArea: 8, edges: true, edgeDepth })
    // If clean-up would leave nothing, the "specks" were the signature: keep them.
    if (!inkBounds(alpha, w, h)) alpha.set(before)
  }
  const ink = o.ink === 'original' || !o.ink ? null : hexToRgb(o.ink === 'custom' ? o.inkColor : INKS[o.ink], [17, 17, 17])
  for (let p = 0, i = 0; p < alpha.length; p++, i += 4) {
    const a = alpha[p]
    if (a <= 0) {
      data[i] = 0
      data[i + 1] = 0
      data[i + 2] = 0
      data[i + 3] = 0
      continue
    }
    if (ink) {
      data[i] = ink[0]
      data[i + 1] = ink[1]
      data[i + 2] = ink[2]
    } else {
      // Un-mix the paper: the colour that, laid over this paper at this opacity, looks like the photo.
      const P = paper[p] * (1 - a)
      data[i] = clamp((data[i] - P) / a, 0, 255)
      data[i + 1] = clamp((data[i + 1] - P) / a, 0, 255)
      data[i + 2] = clamp((data[i + 2] - P) / a, 0, 255)
    }
    data[i + 3] = a * 255
  }
  return { imageData, bounds: inkBounds(alpha, w, h) }
}

/** FileTool run(): decode, extract, trim and save as PNG. */
export async function extractSignatures(files, o, { codec = browserCodec, signal } = {}) {
  const file = files[0]
  if (!file) return { error: 'Add a photo or scan of a signature.' }
  const decoded = await codec.decode(file, { maxSide: SIGNATURE_MAX_SIDE })
  if (signal?.aborted) return {}
  const pixels = codec.pixels(decoded)
  const { bounds } = extractSignature(pixels, o)
  if (!bounds) return { error: 'No ink was found. Raise the ink sensitivity, or use a photo where the signature is clearly darker than the paper.' }
  const rect = o.trim === false
    ? { x: 0, y: 0, w: pixels.width, h: pixels.height }
    : expandRect(bounds, Math.round(num(o.margin, 12, 0, 500)), pixels.width, pixels.height)
  const out = cropPixels(pixels, rect)
  const blob = await codec.encode(codec.fromPixels(out), 'image/png')
  const scaled = decoded.width < decoded.originalWidth || decoded.height < decoded.originalHeight
  return {
    outputs: [{ name: outputName(file.name, 'png', '_signature'), data: blob, type: 'image/png' }],
    stats: [
      { label: 'Size', value: `${formatNumber(out.width)} × ${formatNumber(out.height)} px` },
      { label: 'Background', value: 'Transparent' },
    ],
    note: scaled ? `The photo was worked on at ${formatNumber(decoded.width)} × ${formatNumber(decoded.height)} pixels to keep this quick, which is plenty for a signature.` : undefined,
  }
}

export const signatureExtractor = {
  accept: 'image/*',
  auto: true,
  dropLabel: 'Drop a photo or scan of a signature',
  options: [
    { key: 'sensitivity', label: 'Ink sensitivity', type: 'range', min: 0, max: 100, default: 50, unit: '%', help: 'Raise it to keep faint pen or pencil strokes; lower it to drop smudges and paper texture.' },
    { key: 'smoothness', label: 'Edge smoothness', type: 'range', min: 0, max: 100, default: 40, unit: '%' },
    {
      key: 'ink', label: 'Ink colour', type: 'select', default: 'original',
      choices: [
        { value: 'original', label: 'As written' },
        { value: 'black', label: 'Black' },
        { value: 'blue', label: 'Dark blue' },
        { value: 'custom', label: 'Choose a colour' },
      ],
    },
    { key: 'inkColor', label: 'Custom ink colour', type: 'color', default: '#1b3a8c', show: v => v.ink === 'custom' },
    { key: 'cleanup', label: 'Clean up specks and edge shadows', type: 'toggle', default: true, help: 'Removes dust dots and dark strips lying along the photo’s edges, such as a sliver of desk. A dot right beside the signature is kept, as it may belong to it. A wider band of desk can stay as a dark stripe: crop it off first.' },
    { key: 'trim', label: 'Trim to the signature', type: 'toggle', default: true },
    { key: 'margin', label: 'Margin around it', type: 'number', min: 0, max: 500, step: 1, default: 12, unit: 'px', show: v => v.trim !== false },
  ],
  notes: [
    'Works best with dark ink on plain, evenly lit paper. If a desk or the paper’s edge shows, crop the photo first.',
    'The result is a transparent PNG for documents and e-mails. Only use signatures you are allowed to use.',
  ],
  run: (files, options, context) => extractSignatures(files, options, context),
}
