// Combine Images and the two Screenshot Stitch pages (FileTool specs).
// combineLayout() places pictures in a row, a column or a grid; findJoin() finds the
// fixed header and footer and the scrolled overlap between two screenshots from row
// "signatures" (block averages of brightness), so a scrolling capture becomes one long
// picture. Both are plain numbers, tested in Node; run() draws in the browser.
import { preset } from '../util.js'
import { clampNumber, mimeOf, qualityOf, EXTENSION, formatOption, qualityOption } from './image-make-draw.js'
import { decodeImageFile, createCanvas, canvasToBlob, drawScaled, sizeProblem, MAX_SIDE, MAX_PIXELS } from './image-make-raster.js'

export const MAX_IMAGES = 60

/** Scale for each picture so they share a height (rows) or width (columns). */
export function matchScales(sizes, direction, match) {
  if (match !== 'smallest' && match !== 'largest') return sizes.map(() => 1)
  const side = direction === 'vertical' ? 'width' : 'height'
  const values = sizes.map(s => s[side])
  const target = match === 'smallest' ? Math.min(...values) : Math.max(...values)
  return sizes.map(s => target / s[side])
}

const offset = (space, align) => (align === 'start' ? 0 : align === 'end' ? space : space / 2)

/**
 * Layout of pictures (sizes: [{ width, height }]) after any cropping (crops: [{ start, end }]
 * along the joining direction, in scaled pixels). Returns { width, height, items } where each
 * item is { index, x, y, w, h, scale, crop }.
 */
export function combineLayout(sizes, o, crops = null) {
  const direction = ['horizontal', 'vertical', 'grid'].includes(o.direction) ? o.direction : 'horizontal'
  const gap = Math.round(clampNumber(o.spacing, 0, 1000, 0))
  const margin = Math.round(clampNumber(o.margin, 0, 1000, 0))
  const scales = matchScales(sizes, direction, o.match)
  const scaled = sizes.map((s, i) => ({ w: Math.max(1, Math.round(s.width * scales[i])), h: Math.max(1, Math.round(s.height * scales[i])) }))
  const items = []
  if (direction === 'grid') {
    const cols = Math.max(1, Math.min(sizes.length, Math.round(clampNumber(o.columns, 1, 50, 2))))
    const rows = Math.ceil(sizes.length / cols)
    const cellW = Math.max(...scaled.map(s => s.w))
    const cellH = Math.max(...scaled.map(s => s.h))
    scaled.forEach((s, i) => {
      const col = i % cols
      const row = Math.floor(i / cols)
      items.push({
        index: i, w: s.w, h: s.h, scale: scales[i], crop: null,
        x: margin + col * (cellW + gap) + offset(cellW - s.w, o.align),
        y: margin + row * (cellH + gap) + offset(cellH - s.h, o.align),
      })
    })
    return { width: 2 * margin + cols * cellW + (cols - 1) * gap, height: 2 * margin + rows * cellH + (rows - 1) * gap, items }
  }
  const vertical = direction === 'vertical'
  const cross = Math.max(...scaled.map(s => (vertical ? s.w : s.h)))
  let pos = margin
  scaled.forEach((s, i) => {
    const crop = crops?.[i] || { start: 0, end: vertical ? s.h : s.w }
    const length = crop.end - crop.start
    if (length <= 0) return
    const across = margin + offset(cross - (vertical ? s.w : s.h), o.align)
    items.push(vertical
      ? { index: i, x: across, y: pos, w: s.w, h: length, scale: scales[i], crop }
      : { index: i, x: pos, y: across, w: length, h: s.h, scale: scales[i], crop })
    pos += length + gap
  })
  const along = pos - (items.length ? gap : 0) + margin
  return vertical ? { width: 2 * margin + cross, height: along, items } : { width: along, height: 2 * margin + cross, items }
}

// ── Finding where screenshots join ───────────────────────────────────────

export const SIGNATURE_BLOCKS = 128

/**
 * The widest stretch of a line that one block averages. On a wide screenshot 128 blocks are
 * 15 pixels or more each, and a small digit that changes (a line number, a row number) hardly
 * moves the average of a block that wide, so rows of a list would all look the same.
 */
const BLOCK_PIXELS = 8

/** Blocks for a line `across` pixels long: 128, or more so that none is over 8 pixels. */
export const signatureBlocks = across => Math.max(SIGNATURE_BLOCKS, Math.ceil(across / BLOCK_PIXELS))

/**
 * Brightness signature of every row (axis 'y') or column (axis 'x') of RGBA pixels:
 * `blocks` averages across the line (signatureBlocks() of its length when not given).
 * Returns { lines, blocks, data: Uint8Array }.
 */
export function lineSignatures({ data, width, height }, axis = 'y', blocks = 0) {
  const lines = axis === 'y' ? height : width
  const across = axis === 'y' ? width : height
  const k = Math.max(1, Math.min(blocks || signatureBlocks(across), across))
  const out = new Uint8Array(lines * k)
  const sums = new Float64Array(k)
  const counts = new Uint32Array(k)
  for (let line = 0; line < lines; line++) {
    sums.fill(0)
    counts.fill(0)
    for (let a = 0; a < across; a++) {
      const x = axis === 'y' ? a : line
      const y = axis === 'y' ? line : a
      const i = (y * width + x) * 4
      const b = Math.floor((a * k) / across)
      // Brightness over white, so transparent pixels count as white (as they look on a page).
      const alpha = data[i + 3] / 255
      sums[b] += (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) * alpha + 255 * (1 - alpha)
      counts[b]++
    }
    for (let b = 0; b < k; b++) out[line * k + b] = Math.round(sums[b] / counts[b])
  }
  return { lines, blocks: k, data: out }
}

const TOLERANCE = 3

/**
 * Tolerance for pictures stored without loss and not resized (PNG screenshots): the same part
 * of a page gives the same numbers, so a line only matches a line that is the same but for
 * rounding. With the wide tolerance that JPEG noise needs, lines of a list that differ in one
 * small number match each other, and whole stretches of a page were taken for repeats.
 */
const EXACT_TOLERANCE = 1
const EXACT_PEAK = 2

/**
 * Blocks at the end of each line that are not compared: about 3 % of the line, where a
 * scroll bar sits (right edge of rows, bottom of columns). Its thumb moves between
 * screenshots. None on narrow pictures.
 */
export const edgeBlocks = k => Math.floor(k / 32)

/**
 * Whether line i of signature a matches line j of signature b (scroll bar edge left out):
 * no block differs by more than `peak`, and the blocks by no more than `tolerance` on average.
 */
export function linesMatch(a, i, b, j, tolerance = TOLERANCE, peak = tolerance * 8) {
  if (a.blocks !== b.blocks) return false
  const k = a.blocks
  const compared = k - edgeBlocks(k)
  let total = 0
  for (let n = 0; n < compared; n++) {
    const d = Math.abs(a.data[i * k + n] - b.data[j * k + n])
    if (d > peak) return false
    total += d
  }
  return total <= tolerance * compared
}

/**
 * A line with (almost) one brightness all the way across: blank space, not content. The
 * scroll bar edge is left out here too, or every line beside a scroll bar would be content.
 */
export function lineIsPlain(sig, i) {
  const k = sig.blocks
  const compared = k - edgeBlocks(k)
  let min = 255
  let max = 0
  for (let n = 0; n < compared; n++) {
    const v = sig.data[i * k + n]
    if (v < min) min = v
    if (v > max) max = v
  }
  return max - min <= 6
}

/**
 * Lines at each end of an overlap that may differ a little: JPEG stores pictures in 8 × 8
 * blocks, so noise from a bar spreads into the content lines next to it.
 */
const SLACK = 8

/**
 * Lines with content on them, in both pictures, that an overlap must rest on. Blank lines
 * match any other blank lines, and a faint line (the first row of a letter) is within the
 * tolerance of a blank one, so they are no proof that two pictures show the same part.
 */
const MIN_INK = 4
/** The same, for an overlap that starts below a bar at the top of the second picture. */
const LOOSE_INK = 8
/**
 * Such an overlap must also be at least this share of the second picture (one twelfth). A
 * line or two of text that a page shows in two places (a log, a list) is no proof either.
 */
const LOOSE_SHARE = 12
/** Lines with content that a bar needs when no scrolled overlap confirms it. */
const MIN_BAR_INK = 6

/** 1 for every line of a signature that is blank (see lineIsPlain). */
function plainLines(sig) {
  const out = new Uint8Array(sig.lines)
  for (let i = 0; i < sig.lines; i++) out[i] = lineIsPlain(sig, i) ? 1 : 0
  return out
}

/**
 * Whether the first `zone` lines of b are a bar that a shows too: at the same place, or
 * further down (g lines) when something above it scrolled away. The last SLACK lines are
 * left out: a bar's shadow falls on what is below it. Of the others, the lowest with content
 * must match, MIN_INK lines with content in both pictures, and at the same place half of
 * all (the rest may have changed: a clock). A bar found further down must be the same bar,
 * nine lines in ten: the rows of a list are half alike at many places. The lines are
 * compared as the overlap was (same).
 */
function barSeen(a, b, plainA, plainB, same, zone, spend) {
  const body = zone - SLACK
  const tail = []
  for (let j = body - 1; j >= 0 && tail.length < MIN_INK; j--) if (!plainB[j]) tail.push(j)
  if (tail.length < MIN_INK) return false
  const furthest = Math.min(a.lines - zone, Math.floor(a.lines / 4))
  for (let g = 0; g <= furthest; g++) {
    if (!spend(tail.length)) return false
    if (!tail.every(j => same(g + j, j))) continue
    if (!spend(body)) return false
    let match = 0
    let ink = 0
    for (let j = 0; j < body; j++) {
      if (!same(g + j, j)) continue
      match++
      if (!plainA[g + j] && !plainB[j]) ink++
    }
    if (ink >= MIN_INK && (g === 0 ? match * 2 >= body : match * 10 >= body * 9)) return true
  }
  return false
}

/** Whether two lines of one signature are alike but for a few blocks (a number that changed). */
function linesNearlyMatch(sig, i, j) {
  const k = sig.blocks
  const compared = k - edgeBlocks(k)
  let spare = Math.max(2, Math.floor(compared / 25))
  for (let n = 0; n < compared; n++) {
    if (Math.abs(sig.data[i * k + n] - sig.data[j * k + n]) > TOLERANCE * 8 && --spare < 0) return false
  }
  return true
}

/**
 * Whether lines [from, to) of a picture look like the lines some way further down or up it,
 * within its lines [lo, hi): rows of a list, a table, a log, code with line numbers, which
 * differ in one small number. The wide tolerance cannot always tell such rows apart, so what
 * it finds in a part like this proves nothing. Only lines where something starts or ends are
 * looked at (those that differ from the line before): flat parts and smooth pictures are
 * like themselves a line further on and say nothing. Four such lines in five must have a
 * twin, the same number of lines away, where something starts or ends as well. Too few of
 * them to judge, or no work left: treated as repeating, the careful answer.
 */
function repeatsItself(sig, plain, from, to, lo, hi, spend) {
  if (!spend(hi - lo)) return true
  const edge = new Uint8Array(sig.lines)
  for (let j = Math.max(1, lo); j < hi; j++) edge[j] = !plain[j] && !linesMatch(sig, j, sig, j - 1) ? 1 : 0
  const marks = []
  for (let j = from; j < to; j++) if (edge[j]) marks.push(j)
  if (marks.length < MIN_INK) return true
  const allowed = Math.floor(marks.length / 5)
  for (let shift = 2; shift < hi - lo; shift++) {
    let seen = 0
    let differ = 0
    for (const j of marks) {
      const other = j + shift < hi ? j + shift : j - shift
      if (other < lo) continue
      seen++
      if (!(edge[other] && linesNearlyMatch(sig, j, other)) && ++differ > allowed) break
    }
    if (!spend(seen)) return true
    if (seen * 2 >= marks.length && differ * 5 <= seen) return true
  }
  return false
}

/**
 * An overlap that does not start at the top of b: the end of a is repeated in b below a bar
 * that a shows elsewhere or with other content (a bar that sticks to the top once a banner
 * above it has scrolled away, a status bar whose clock moved on), or below the first `bar`
 * lines of b when those are known to be a bar. Returns the join or null.
 * This search has more freedom than the one from the top of b, so it asks for more: the end
 * of a must fit b in one place only (on a page that repeats itself it fits in many), the
 * overlap must be a fair share of the picture (LOOSE_SHARE), and with the wide tolerance
 * (wide) the page must not repeat itself. Out of work: nothing is known, so no join.
 */
function looseJoin(a, b, plainA, plainB, same, { header, footer, minOverlap, bar, wide, spend }) {
  const aEnd = a.lines - footer
  const bEnd = b.lines - footer
  const places = []
  for (let d = Math.max(1, aEnd - bEnd); d <= aEnd - minOverlap; d++) {
    // Upwards from the end of a: line i of a against line i - d of b.
    let i = aEnd
    let ink = 0
    while (i > d && same(i - 1, i - 1 - d)) {
      i--
      if (!plainA[i] && !plainB[i - d]) ink++
    }
    if (!spend(aEnd - i + 1)) return null
    if (aEnd - i >= minOverlap && ink >= LOOSE_INK) places.push({ d, zone: i - d, overlap: aEnd - i })
  }
  if (!places.length) return null
  let best = 0
  places.forEach((place, n) => { if (place.overlap > places[best].overlap) best = n })
  // The same place a line up or down (smooth content) is not another place.
  let first = best
  let last = best
  while (first > 0 && places[first - 1].d === places[first].d - 1) first--
  while (last < places.length - 1 && places[last + 1].d === places[last].d + 1) last++
  if (first > 0 || last < places.length - 1) return null
  const { zone, overlap } = places[best]
  if (zone * 3 > b.lines) return null
  // Right below the lines that stay put the overlap is where the search from the top looks
  // (which misses one that is shorter than the way to b's first line with content).
  if (zone > header) {
    if (overlap * LOOSE_SHARE < b.lines) return null
    if (!(bar && zone <= bar + SLACK) && !barSeen(a, b, plainA, plainB, same, zone, spend)) return null
  }
  if (wide && repeatsItself(b, plainB, zone, zone + overlap, zone, bEnd, spend)) return null
  return { header: zone, footer, overlap }
}

/**
 * Bars for a join without a scrolled overlap. Lines that are the same at the same place in
 * two pictures may be a bar or a coincidence (two lines of text that start alike, the rule
 * under a list row), so a bar that would be cut through content on both sides is taken back
 * to its last blank line, and a bar needs MIN_BAR_INK lines with content.
 */
function plainBars(a, b, plainA, plainB, header, footer) {
  const ink = (from, to) => { let n = 0; for (let i = from; i < to; i++) if (!plainA[i]) n++; return n }
  if (header > 0 && !plainA[header - 1] && !plainA[header] && !plainB[header]) {
    while (header > 0 && !plainA[header - 1]) header--
  }
  if (ink(0, header) < MIN_BAR_INK) header = 0
  const aboveA = a.lines - footer - 1
  const aboveB = b.lines - footer - 1
  if (footer > 0 && aboveA >= 0 && aboveB >= 0 && !plainA[aboveA + 1] && !plainA[aboveA] && !plainB[aboveB]) {
    while (footer > 0 && !plainA[a.lines - footer]) footer--
  }
  if (ink(a.lines - footer, a.lines) < MIN_BAR_INK) footer = 0
  return { header, footer }
}

/**
 * How screenshot b continues screenshot a: { header, footer, overlap }.
 * header/footer: lines that stay put at the top and bottom of both (bars that do not scroll);
 * overlap: content lines at the end of a that are repeated in b, below its first `header`
 * lines. a is then cut at a.lines - footer and b starts at header + overlap.
 * An overlap needs lines with content in both pictures (MIN_INK); it is looked for at the
 * top of b first, then below a bar that a shows elsewhere or with other content (looseJoin).
 * exact: both pictures are lossless and not resized, so lines must be the same, not just
 * alike. Only when that finds nothing (a wallpaper that stays put behind the page, a tint, a
 * re-saved JPEG) is the wide tolerance tried, and believed where the page does not repeat
 * itself (repeatsItself); on a page that does, the pictures are joined edge to edge.
 * bar: lines at the top of b known to be a bar (from the join after this one).
 * budget: line comparisons of 128 blocks the search may make before it gives up and the
 * pictures are just joined; a line of a wide picture has more blocks and costs as much more.
 */
export function findJoin(a, b, { minOverlap = 10, budget = 4_000_000, exact = false, bar = 0 } = {}) {
  const none = { header: 0, footer: 0, overlap: 0 }
  if (a.blocks !== b.blocks || !a.lines || !b.lines) return none
  const shortest = Math.min(a.lines, b.lines)
  const plainA = plainLines(a)
  const plainB = plainLines(b)
  // Pictures with many identical lines (long lists) could need a lot of comparing.
  const cost = Math.max(1, a.blocks / SIGNATURE_BLOCKS)
  let work = 0
  const spend = lines => (work += lines * cost) <= budget

  /**
   * One search with one way of comparing lines: { header, footer, join }, join null when no
   * overlap was found. whole: every line of b repeats a. wide: `same` is the wide tolerance.
   * doubt: the pictures should have matched exactly and did not, so an overlap from the top
   * of b is only believed where the page does not repeat itself.
   */
  const search = (same, wide, doubt) => {
    let header = 0
    while (header < shortest && same(header, header)) header++
    if (header === shortest) return { header, footer: 0, whole: true, join: { header, footer: 0, overlap: 0 } } // b repeats a's start: nothing new
    let footer = 0
    while (footer < shortest - header && same(a.lines - 1 - footer, b.lines - 1 - footer)) footer++
    // Runs of blank lines are not bars: they may be content that only looks the same.
    const hasContent = (from, to) => { for (let i = from; i < to; i++) if (!plainA[i]) return true; return false }
    if (!hasContent(0, header)) header = 0
    if (!hasContent(a.lines - footer, a.lines)) footer = 0
    const lenA = a.lines - footer - header
    const lenB = b.lines - footer - header
    // The first line of b's content with something on it anchors the search; it is taken
    // past the SLACK lines below the header when it can be, as those may carry JPEG noise.
    let anchor = -1
    for (let j = Math.min(SLACK, lenB); j < lenB; j++) if (!plainB[header + j]) { anchor = j; break }
    for (let j = 0; anchor < 0 && j < Math.min(SLACK, lenB); j++) if (!plainB[header + j]) anchor = j
    if (anchor < 0) return { header, footer, join: null }
    for (let p = anchor; p < lenA; p++) {
      const k = lenA - p + anchor
      if (k > lenB || k < minOverlap) continue
      work += cost
      if (!same(header + p, header + anchor)) continue
      const from = header + p - anchor // the line of a beside the first line of the overlap
      // Lines [first, last) of the overlap: how many have content in both pictures, -1 if one differs.
      const inked = (first, last) => {
        let ink = 0
        for (let j = first; j < last; j++) {
          work += cost
          if (!same(from + j, header + j)) return -1
          if (!plainA[from + j] && !plainB[header + j]) ink++
        }
        return ink
      }
      // A long overlap may differ in the SLACK lines at each end (next to b's header and a's
      // footer); at least minOverlap lines in between must still match, MIN_INK of them
      // with content.
      const slack = k - 2 * SLACK >= minOverlap ? SLACK : 0
      let ink = inked(slack, k - slack)
      // Too little content in between: the lines at the ends count too, if they all match.
      if (slack && ink >= 0 && ink < MIN_INK) {
        const top = inked(0, slack)
        const end = top < 0 ? -1 : inked(k - slack, k)
        ink = end < 0 ? -1 : ink + top + end
      }
      if (ink >= MIN_INK) {
        const believed = !doubt || (work <= budget && !repeatsItself(b, plainB, header, header + k, header, b.lines - footer, spend))
        return { header, footer, join: believed ? { header, footer, overlap: k } : null }
      }
      if (work > budget) return { header, footer, join: null }
    }
    return { header, footer, join: looseJoin(a, b, plainA, plainB, same, { header, footer, minOverlap, bar, wide, spend }) }
  }
  const edge = found => ({ ...plainBars(a, b, plainA, plainB, found.header, found.footer), overlap: 0 })

  const alike = (i, j) => linesMatch(a, i, b, j)
  if (!exact) {
    const found = search(alike, true, false)
    return found.join || edge(found)
  }
  const strict = search((i, j) => linesMatch(a, i, b, j, EXACT_TOLERANCE, EXACT_PEAK), false, false)
  if (strict.join || work > budget) return strict.join || edge(strict)
  const wide = search(alike, true, true)
  // Every line alike is what the rows of a list look like too, so that is not taken for a
  // repeat. Bars stay those that are the same in both pictures: lines that are only alike at
  // the same place are often rows of a list, and cutting them would lose content.
  return wide.join && !wide.whole ? wide.join : edge(strict)
}

/**
 * Crops ({ start, end } along the join axis) for a sequence of screenshots from the joins
 * between neighbours. A picture whose crop is empty adds nothing and is left out.
 */
export function stitchCrops(lengths, joins) {
  const crops = lengths.map(length => ({ start: 0, end: length }))
  joins.forEach((join, i) => {
    if (!join) return
    crops[i].end = Math.min(crops[i].end, lengths[i] - join.footer)
    crops[i + 1].start = Math.max(crops[i + 1].start, join.header + join.overlap)
  })
  return crops
}

/** How many joins found a scrolled overlap, or a next picture that only repeated this one. */
export function overlapsFound(joins, crops) {
  return joins.filter((j, i) => j && (j.overlap > 0 || crops[i + 1].end <= crops[i + 1].start)).length
}

/** How many joins without a scrolled overlap still had a bar taken out (kept once). */
export function barsOnlyJoins(joins, crops) {
  return joins.filter((j, i) => j && j.overlap === 0 && (j.header > 0 || j.footer > 0) && crops[i].end > crops[i].start && crops[i + 1].end > crops[i + 1].start).length
}

/**
 * Plain words for joins where no scrolled overlap was found ('' when every join had one), so
 * a stitch that fell back to joining edge to edge is never silent. barsOnly: how many of
 * those joins still dropped a bar that both pictures share.
 */
export function stitchNote(joinCount, joined, barsOnly = 0) {
  const unmatched = joinCount - joined
  if (unmatched <= 0) return ''
  const where = joinCount === 1
    ? 'No overlapping part was found between the two pictures, so they were joined edge to edge.'
    : unmatched === joinCount
      ? 'No overlapping parts were found between any of the pictures, so they were joined edge to edge.'
      : `No overlapping part was found at ${unmatched} of the ${joinCount} joins; ${unmatched === 1 ? 'that one was' : 'those were'} made edge to edge.`
  const bars = barsOnly > 0 ? ' Bars that are the same in both pictures were still kept only once.' : ''
  return `${where} This happens when screenshots do not overlap, or differ slightly (another zoom level, something on the page that moved).${bars}`
}

// ── Spec ─────────────────────────────────────────────────────────────────

/** Whether a file stores its pixels without loss (PNG or BMP), judged by its first bytes. */
export async function isLossless(file) {
  try {
    const b = new Uint8Array(await file.slice(0, 8).arrayBuffer())
    const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)
    return png || (b[0] === 0x42 && b[1] === 0x4d)
  } catch {
    return false
  }
}

/**
 * Joins between neighbouring signatures (null where the pictures differ in width, so cannot
 * be compared). exact[i]: picture i is lossless and not resized. A picture whose top bar the
 * picture before it does not show (a bar that appears once the page is scrolled) is tried
 * again with the height of that bar, which the join after it gives.
 */
export function findJoins(sigs, exact = []) {
  const comparable = i => sigs[i].blocks === sigs[i + 1].blocks && sigs[i].across === sigs[i + 1].across
  const options = i => ({ exact: !!(exact[i] && exact[i + 1]) })
  const joins = sigs.slice(1).map((_, i) => (comparable(i) ? findJoin(sigs[i], sigs[i + 1], options(i)) : null))
  joins.forEach((join, i) => {
    const next = joins[i + 1]
    if (join && join.overlap === 0 && next && next.overlap > 0 && next.header > 0) {
      joins[i] = findJoin(sigs[i], sigs[i + 1], { ...options(i), bar: next.header })
    }
  })
  return joins
}

function signatureOf(decoded, w, h, axis) {
  const canvas = createCanvas(w, h)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(decoded.image, 0, 0, w, h)
  const sig = lineSignatures(ctx.getImageData(0, 0, w, h), axis)
  canvas.width = 1
  canvas.height = 1
  // Pictures are only compared when they are as wide (or, side by side, as high) as each other.
  return { ...sig, across: axis === 'y' ? w : h }
}

export const combineImages = {
  accept: 'image/*',
  multiple: true,
  ordered: true,
  minFiles: 2,
  dropLabel: 'Drop the pictures to put together',
  actionLabel: 'Combine',
  options: [
    {
      key: 'direction', label: 'Layout', type: 'select', default: 'horizontal',
      choices: [{ value: 'horizontal', label: 'Side by side' }, { value: 'vertical', label: 'Top to bottom' }, { value: 'grid', label: 'Grid' }],
    },
    { key: 'columns', label: 'Columns', type: 'number', default: 2, min: 1, max: 50, step: 1, show: v => v.direction === 'grid' },
    {
      key: 'match', label: 'Sizes', type: 'select', default: 'smallest',
      choices: [
        { value: 'smallest', label: 'Match the smallest (no enlarging)' },
        { value: 'largest', label: 'Match the largest' },
        { value: 'none', label: 'Keep each picture’s size' },
      ],
      help: 'Side by side and in a grid, pictures share a height; top to bottom, a width.',
    },
    {
      key: 'align', label: 'Alignment', type: 'select', default: 'center',
      choices: [{ value: 'start', label: 'Top or left' }, { value: 'center', label: 'Centre' }, { value: 'end', label: 'Bottom or right' }],
    },
    { key: 'overlap', label: 'Remove repeated parts of screenshots', type: 'toggle', default: false, show: v => v.direction !== 'grid', help: 'Finds bars that stay put and the part shown twice where you scrolled, and keeps one copy.' },
    { key: 'spacing', label: 'Space between', type: 'number', default: 0, min: 0, max: 1000, step: 1, unit: 'px' },
    { key: 'margin', label: 'Outer margin', type: 'number', default: 0, min: 0, max: 1000, step: 1, unit: 'px' },
    { key: 'transparent', label: 'Transparent background', type: 'toggle', default: false, show: v => v.format !== 'jpeg' },
    { key: 'background', label: 'Background colour', type: 'color', default: '#ffffff', show: v => v.format === 'jpeg' || !v.transparent },
    formatOption(['png', 'jpeg', 'webp']),
    qualityOption,
  ],
  notes: 'The pictures are joined in the order of the list; use the arrows to change it. A result too large for the browser is scaled down to fit.',
  async run(files, o, { progress, signal } = {}) {
    if (files.length < 2) return { error: 'Add at least two pictures.' }
    if (files.length > MAX_IMAGES) return { error: `Up to ${MAX_IMAGES} pictures can be combined at once.` }
    const decoded = []
    try {
      for (let i = 0; i < files.length; i++) {
        signal?.throwIfAborted?.()
        progress?.(i / files.length * 0.4, `Reading ${files[i].name}`)
        decoded.push(await decodeImageFile(files[i]))
      }
      const sizes = decoded.map(d => ({ width: d.width, height: d.height }))
      const direction = o.direction
      let crops = null
      let dropped = 0
      let joinCount = 0
      let joined = 0
      let barsOnly = 0
      if (o.overlap && direction !== 'grid') {
        const axis = direction === 'vertical' ? 'y' : 'x'
        const scales = matchScales(sizes, direction, o.match)
        const scaled = sizes.map((s, i) => ({ w: Math.max(1, Math.round(s.width * scales[i])), h: Math.max(1, Math.round(s.height * scales[i])) }))
        const sigs = []
        const exact = []
        for (let i = 0; i < decoded.length; i++) {
          signal?.throwIfAborted?.()
          progress?.(0.4 + (i / decoded.length) * 0.3, 'Looking for repeated parts')
          sigs.push(signatureOf(decoded[i], scaled[i].w, scaled[i].h, axis))
          exact.push(scales[i] === 1 && await isLossless(files[i]))
        }
        const joins = findJoins(sigs, exact)
        crops = stitchCrops(sigs.map(s => s.lines), joins)
        dropped = crops.filter(c => c.end <= c.start).length
        joinCount = joins.length
        joined = overlapsFound(joins, crops)
        barsOnly = barsOnlyJoins(joins, crops)
      }
      const layout = combineLayout(sizes, o, crops)
      const k = Math.min(1, MAX_SIDE / Math.max(layout.width, layout.height), Math.sqrt(MAX_PIXELS / (layout.width * layout.height)))
      const width = Math.max(1, Math.floor(layout.width * k))
      const height = Math.max(1, Math.floor(layout.height * k))
      const problem = sizeProblem(width, height)
      if (problem) return { error: problem }
      progress?.(0.75, 'Drawing')
      const canvas = createCanvas(width, height)
      const ctx = canvas.getContext('2d')
      const type = mimeOf(o.format)
      if (type === 'image/jpeg' || !o.transparent) {
        ctx.fillStyle = o.background || '#ffffff'
        ctx.fillRect(0, 0, width, height)
      }
      ctx.scale(k, k)
      for (const item of layout.items) {
        const d = decoded[item.index]
        const s = item.scale
        // The crop is in scaled pixels; the source rectangle is in the picture's own pixels.
        const src = direction === 'grid' || !item.crop
          ? { x: 0, y: 0, w: d.width, h: d.height }
          : direction === 'vertical'
            ? { x: 0, y: item.crop.start / s, w: d.width, h: (item.crop.end - item.crop.start) / s }
            : { x: item.crop.start / s, y: 0, w: (item.crop.end - item.crop.start) / s, h: d.height }
        drawScaled(ctx, d.image, src, { x: item.x, y: item.y, w: item.w, h: item.h })
      }
      signal?.throwIfAborted?.()
      progress?.(0.9, 'Saving')
      const blob = await canvasToBlob(canvas, type, qualityOf(o))
      const actual = EXTENSION[blob.type] ? blob.type : type
      const notes = []
      if (k < 1) notes.push(`The full result would be ${layout.width} × ${layout.height} pixels, too large for a browser, so it was scaled to ${width} × ${height}.`)
      if (dropped) notes.push(`${dropped} picture${dropped === 1 ? ' was' : 's were'} already fully covered by ${dropped === 1 ? 'its' : 'their'} neighbours and left out.`)
      const unmatchedNote = stitchNote(joinCount, joined, barsOnly)
      if (unmatchedNote) notes.push(unmatchedNote)
      const stats = [
        { label: 'Pictures', value: String(files.length) },
        { label: 'Result', value: `${width} × ${height} px` },
      ]
      if (joinCount) stats.push({ label: 'Overlaps found', value: `${joined} of ${joinCount}` })
      return {
        outputs: [{ name: `${crops ? 'stitched' : 'combined'}.${EXTENSION[actual]}`, data: blob, type: actual }],
        stats,
        note: notes.join(' ') || undefined,
      }
    } finally {
      for (const d of decoded) d.close()
    }
  },
}

const stitch = (direction, label) => preset(combineImages, {
  fixed: { direction, overlap: true },
  defaults: { match: 'smallest' },
  hide: ['columns'],
  dropLabel: 'Drop the screenshots in order',
  actionLabel: 'Stitch',
  notes: [
    `Screenshots are joined ${label} in the order of the list. Where they overlap, the repeated part is kept once, and bars that stay put (status bars, headers, menus) are kept only at the ${direction === 'vertical' ? 'top and bottom' : 'start and end'}.`,
    'Overlaps are found by comparing pixels, so the screenshots should come from the same screen at the same zoom. PNG screenshots are matched most reliably. Where no overlap is found, the pictures are placed next to each other and a note says so.',
  ],
})

export const stitchVertical = stitch('vertical', 'top to bottom')
export const stitchHorizontal = stitch('horizontal', 'left to right')
