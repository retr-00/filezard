import { test } from 'node:test'
import assert from 'node:assert/strict'
import { matchScales, combineLayout, lineSignatures, linesMatch, lineIsPlain, findJoin, findJoins, stitchCrops, overlapsFound, barsOnlyJoins, stitchNote, combineImages, stitchVertical, stitchHorizontal, edgeBlocks, signatureBlocks, isLossless } from './image-make-combine.js'
import { gridCuts, sizeCuts, tileGrid, tileCount, tileName, tileType, imageSplitter, MAX_TILES } from './image-make-split.js'
import { specValues } from '../util.js'
import { grainAt } from './image-make-photo.js'

// ── Splitting ────────────────────────────────────────────────────────────

test('grid cuts share out spare pixels; size cuts leave the rest last', () => {
  assert.deepEqual(gridCuts(10, 3), [0, 3, 7, 10])
  assert.deepEqual(gridCuts(7, 2), [0, 4, 7])
  assert.deepEqual(gridCuts(3, 10), [0, 1, 2, 3])
  assert.deepEqual(sizeCuts(10, 4), [0, 4, 8, 10])
  assert.deepEqual(sizeCuts(8, 4), [0, 4, 8])
})

test('tiles cover the picture in reading order', () => {
  const tiles = tileGrid(10, 7, specValues(imageSplitter, { columns: 3, rows: 2 }))
  assert.equal(tiles.length, 6)
  assert.deepEqual(tiles[0], { row: 1, col: 1, x: 0, y: 0, w: 3, h: 4 })
  assert.deepEqual(tiles[5], { row: 2, col: 3, x: 7, y: 4, w: 3, h: 3 })
  assert.equal(tiles.reduce((sum, t) => sum + t.w * t.h, 0), 70)
  const fixed = tileGrid(10, 7, specValues(imageSplitter, { mode: 'size', tileWidth: 4, tileHeight: 4 }))
  assert.equal(fixed.length, 6)
  assert.deepEqual(fixed.at(-1), { row: 2, col: 3, x: 8, y: 4, w: 2, h: 3 })
})

test('tiles are counted from the cuts before any are listed', () => {
  assert.equal(tileCount(10, 7, specValues(imageSplitter, { columns: 3, rows: 2 })), 6)
  // One-pixel tiles of a 12-megapixel photo: counted, never built (the limit refuses them).
  assert.equal(tileCount(4000, 3000, specValues(imageSplitter, { mode: 'size', tileWidth: 1, tileHeight: 1 })), 12_000_000)
  assert.ok(tileCount(4000, 3000, specValues(imageSplitter, { mode: 'size', tileWidth: 1, tileHeight: 1 })) > MAX_TILES)
})

test('tile names and formats', () => {
  const t = { row: 2, col: 3 }
  assert.equal(tileName('cat', t, 5, 9, 'grid', 'png'), 'cat_row2_col3.png')
  assert.equal(tileName('cat', t, 5, 12, 'sequence', 'jpg'), 'cat_06.jpg')
  assert.equal(tileName('cat', t, 0, 9, 'reverse', 'png'), 'cat_9.png')
  assert.equal(tileType('keep', 'image/jpeg'), 'image/jpeg')
  assert.equal(tileType('keep', 'image/gif'), 'image/png')
  assert.equal(tileType('webp', 'image/png'), 'image/webp')
})

test('a picture that does not open is skipped and named; the rest of the batch goes on', async () => {
  // Node has no image decoder, so neither file opens here: both are reported, not just the first.
  const result = await imageSplitter.run([new File(['x'], 'a.png'), new File(['y'], 'b.png')], specValues(imageSplitter), {})
  assert.equal(result.error, 'a.png could not be read as a picture, so it was skipped. b.png could not be read as a picture, so it was skipped.')
})

// ── Combining ────────────────────────────────────────────────────────────

test('pictures are scaled to share a height or a width', () => {
  const sizes = [{ width: 100, height: 50 }, { width: 40, height: 100 }]
  assert.deepEqual(matchScales(sizes, 'horizontal', 'smallest'), [1, 0.5])
  assert.deepEqual(matchScales(sizes, 'horizontal', 'largest'), [2, 1])
  assert.deepEqual(matchScales(sizes, 'vertical', 'smallest'), [0.4, 1])
  assert.deepEqual(matchScales(sizes, 'grid', 'none'), [1, 1])
})

test('side by side with spacing and margin', () => {
  const sizes = [{ width: 100, height: 50 }, { width: 40, height: 100 }]
  const L = combineLayout(sizes, specValues(combineImages, { spacing: 10, margin: 5 }))
  assert.equal(L.width, 5 + 100 + 10 + 20 + 5)
  assert.equal(L.height, 60)
  assert.deepEqual(L.items.map(i => [i.x, i.y, i.w, i.h]), [[5, 5, 100, 50], [115, 5, 20, 50]])
  const kept = combineLayout(sizes, specValues(combineImages, { match: 'none', align: 'end' }))
  assert.equal(kept.height, 100)
  assert.deepEqual(kept.items[0], { index: 0, x: 0, y: 50, w: 100, h: 50, scale: 1, crop: { start: 0, end: 100 } })
})

test('top to bottom and grids', () => {
  const sizes = [{ width: 100, height: 50 }, { width: 200, height: 50 }, { width: 100, height: 100 }]
  const col = combineLayout(sizes, specValues(combineImages, { direction: 'vertical' }))
  assert.equal(col.width, 100)
  assert.equal(col.height, 50 + 25 + 100)
  const grid = combineLayout(sizes, specValues(combineImages, { direction: 'grid', columns: 2, spacing: 4 }))
  // Shared height 50: sizes 100×50, 200×50, 50×50 in 200 × 50 cells.
  assert.equal(grid.width, 200 + 4 + 200)
  assert.equal(grid.height, 50 + 4 + 50)
  assert.deepEqual(grid.items.map(i => [i.x, i.y]), [[50, 0], [204, 0], [75, 54]])
})

test('crops shorten pictures along the join and empty ones are left out', () => {
  const sizes = [{ width: 10, height: 100 }, { width: 10, height: 100 }, { width: 10, height: 100 }]
  const L = combineLayout(sizes, specValues(combineImages, { direction: 'vertical' }), [{ start: 0, end: 90 }, { start: 100, end: 100 }, { start: 30, end: 100 }])
  assert.equal(L.height, 160)
  assert.deepEqual(L.items.map(i => [i.index, i.y, i.h]), [[0, 0, 90], [2, 90, 70]])
})

// ── Stitching ────────────────────────────────────────────────────────────

const W = 64
/** A "page" of n lines of busy content, each line different. */
const pageLine = (y, x) => Math.floor(grainAt(x, y + 1000) * 200) + 20
const bar = (seed) => (y, x) => ((x * 7 + y * 13 + seed) % 5) * 40

/** RGBA screenshot from line functions: header lines, page lines [from, to), footer lines. */
function screenshot(header, from, to, footer) {
  const rows = []
  for (let y = 0; y < header; y++) rows.push(x => bar(1)(y, x))
  for (let y = from; y < to; y++) rows.push(x => pageLine(y, x))
  for (let y = 0; y < footer; y++) rows.push(x => bar(2)(y, x))
  const data = new Uint8ClampedArray(W * rows.length * 4)
  rows.forEach((row, y) => {
    for (let x = 0; x < W; x++) {
      const v = row(x)
      data.set([v, v, v, 255], (y * W + x) * 4)
    }
  })
  return { data, width: W, height: rows.length }
}

test('signatures average blocks of each line; plain lines are spotted', () => {
  const img = { data: new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255, 255, 255, 255, 0, 255, 255, 255, 0]), width: 2, height: 2 }
  const rows = lineSignatures(img, 'y')
  assert.equal(rows.blocks, 2)
  assert.deepEqual([...rows.data], [0, 255, 255, 255])
  assert.ok(!lineIsPlain(rows, 0))
  assert.ok(lineIsPlain(rows, 1))
  const cols = lineSignatures(img, 'x')
  assert.deepEqual([...cols.data], [0, 255, 255, 255])
  assert.ok(linesMatch(rows, 1, cols, 1))
  assert.ok(!linesMatch(rows, 0, rows, 1))
})

test('a scrolled screenshot is found below the first: header, footer and overlap', () => {
  const a = lineSignatures(screenshot(6, 0, 80, 5), 'y')
  const b = lineSignatures(screenshot(6, 50, 130, 5), 'y')
  assert.deepEqual(findJoin(a, b), { header: 6, footer: 5, overlap: 30 })
  const crops = stitchCrops([a.lines, b.lines], [findJoin(a, b)])
  assert.deepEqual(crops, [{ start: 0, end: 86 }, { start: 36, end: 91 }])
})

test('stitching three screenshots rebuilds the page exactly once', () => {
  const shots = [screenshot(4, 0, 60, 3), screenshot(4, 40, 100, 3), screenshot(4, 75, 135, 3)]
  const sigs = shots.map(s => lineSignatures(s, 'y'))
  const joins = sigs.slice(1).map((sig, i) => findJoin(sigs[i], sig))
  const crops = stitchCrops(sigs.map(s => s.lines), joins)
  const rows = []
  shots.forEach((shot, i) => {
    for (let y = crops[i].start; y < crops[i].end; y++) rows.push(shot.data.slice(y * W * 4, (y + 1) * W * 4).join(','))
  })
  const expected = screenshot(4, 0, 135, 3)
  const want = []
  for (let y = 0; y < expected.height; y++) want.push(expected.data.slice(y * W * 4, (y + 1) * W * 4).join(','))
  assert.equal(rows.length, want.length)
  assert.deepEqual(rows, want)
})

test('no overlap, no shared bars: the pictures are simply joined', () => {
  const a = lineSignatures(screenshot(0, 0, 40, 0), 'y')
  const b = lineSignatures(screenshot(0, 500, 540, 0), 'y')
  assert.deepEqual(findJoin(a, b), { header: 0, footer: 0, overlap: 0 })
})

test('the same screenshot twice adds nothing; plain shared rows are not taken for bars', () => {
  const a = lineSignatures(screenshot(3, 0, 40, 3), 'y')
  const join = findJoin(a, a)
  assert.equal(join.header, a.lines)
  assert.deepEqual(stitchCrops([a.lines, a.lines], [join])[1], { start: a.lines, end: a.lines })
  // White space at the top of both is content, not a bar.
  const white = (from, n) => {
    const img = screenshot(0, from, from + n, 0)
    img.data.fill(255, 0, W * 4 * 10)
    return lineSignatures(img, 'y')
  }
  assert.equal(findJoin(white(0, 40), white(500, 30)).header, 0)
})

test('side by side stitching works on columns', () => {
  // Turn the screenshots sideways: rows become columns.
  const turn = ({ data, width, height }) => {
    const out = new Uint8ClampedArray(data.length)
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) out.set(data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4), (x * height + y) * 4)
    return { data: out, width: height, height: width }
  }
  const a = lineSignatures(turn(screenshot(0, 0, 70, 0)), 'x')
  const b = lineSignatures(turn(screenshot(0, 30, 100, 0)), 'x')
  assert.deepEqual(findJoin(a, b), { header: 0, footer: 0, overlap: 40 })
})

// Real captures: 256 px wide, so 128 blocks as on most screenshots (4 of them are the edge).
const WIDE = 256

/**
 * A wide screenshot with what real captures add: thumb = [first, last) lines where the
 * scroll bar in the last 6 pixels is dark (it is light elsewhere), noisy = lines lifted by
 * 5 levels all the way across (JPEG noise next to a bar).
 */
function wideShot(header, from, to, footer, { thumb = null, noisy = [] } = {}) {
  const rows = []
  for (let y = 0; y < header; y++) rows.push(x => bar(1)(y, x))
  for (let y = from; y < to; y++) rows.push(x => pageLine(y, x))
  for (let y = 0; y < footer; y++) rows.push(x => bar(2)(y, x))
  const data = new Uint8ClampedArray(WIDE * rows.length * 4)
  rows.forEach((row, y) => {
    for (let x = 0; x < WIDE; x++) {
      let v = x >= WIDE - 6 ? (thumb && y >= thumb[0] && y < thumb[1] ? 30 : 230) : row(x)
      if (noisy.includes(y)) v = Math.min(255, v + 5)
      data.set([v, v, v, 255], (y * WIDE + x) * 4)
    }
  })
  return lineSignatures({ data, width: WIDE, height: rows.length }, 'y')
}

test('a scroll bar thumb that moved between the screenshots does not stop the join', () => {
  assert.equal(edgeBlocks(128), 4)
  assert.equal(edgeBlocks(2), 0)
  // The thumb is near the top of the first picture and inside the overlap of the second.
  const a = wideShot(6, 0, 120, 5, { thumb: [6, 40] })
  const b = wideShot(6, 70, 190, 5, { thumb: [30, 70] })
  assert.deepEqual(findJoin(a, b), { header: 6, footer: 5, overlap: 50 })
})

test('JPEG noise on the lines next to the bars does not stop the join', () => {
  // b's first content lines (below its header) and a's last one (above its footer) are off by 5.
  const a = wideShot(6, 0, 120, 5, { noisy: [125] })
  const b = wideShot(6, 70, 190, 5, { noisy: [6, 7] })
  assert.equal(linesMatch(a, 76, b, 6), false)
  assert.deepEqual(findJoin(a, b), { header: 6, footer: 5, overlap: 50 })
  // A short overlap gets no such slack: every one of its lines must match.
  assert.deepEqual(findJoin(wideShot(6, 0, 40, 5), wideShot(6, 15, 55, 5)), { header: 6, footer: 5, overlap: 25 })
  assert.equal(findJoin(wideShot(6, 0, 40, 5), wideShot(6, 15, 55, 5, { noisy: [6] })).overlap, 0)
})

test('list rows that differ only in the middle are not taken for bars or repeats', () => {
  // Items 8 lines high: one text line whose blocks 60 and 61 hold the item number, blank lines
  // around it. The second picture is scrolled by exactly one item.
  const item = (n, line, x) => (line !== 3 ? 240 : (x >> 1) === 60 || (x >> 1) === 61 ? 150 + ((n * 37) % 100) : 60 + ((x * 13) % 80))
  const shot = (first, count) => {
    const height = count * 8
    const data = new Uint8ClampedArray(WIDE * height * 4)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < WIDE; x++) {
        const v = item(first + (y >> 3), y & 7, x)
        data.set([v, v, v, 255], (y * WIDE + x) * 4)
      }
    }
    return lineSignatures({ data, width: WIDE, height }, 'y')
  }
  const join = findJoin(shot(0, 20), shot(1, 20))
  assert.deepEqual(join, { header: 0, footer: 0, overlap: 152 })
})

test('overlaps are counted per join, a repeated picture included', () => {
  const shots = [screenshot(4, 0, 60, 3), screenshot(4, 40, 100, 3), screenshot(4, 500, 560, 3)].map(s => lineSignatures(s, 'y'))
  const joins = shots.slice(1).map((sig, i) => findJoin(shots[i], sig))
  // The first two overlap; the third continues far below (only the bars match).
  assert.equal(overlapsFound(joins, stitchCrops(shots.map(s => s.lines), joins)), 1)
  const same = lineSignatures(screenshot(3, 0, 40, 3), 'y')
  const twice = [findJoin(same, same)]
  assert.equal(overlapsFound(twice, stitchCrops([same.lines, same.lines], twice)), 1)
  // Pictures of different widths are not compared (null join).
  assert.equal(overlapsFound([null], [{ start: 0, end: 10 }, { start: 0, end: 10 }]), 0)
})

test('joins without a found overlap are reported, never silent', () => {
  assert.equal(stitchNote(3, 3), '')
  assert.equal(stitchNote(0, 0), '')
  assert.match(stitchNote(1, 0), /^No overlapping part was found between the two pictures, so they were joined edge to edge\./)
  assert.match(stitchNote(4, 0), /^No overlapping parts were found between any of the pictures/)
  assert.match(stitchNote(4, 3), /^No overlapping part was found at 1 of the 4 joins; that one was made edge to edge\./)
  assert.match(stitchNote(5, 2), /at 3 of the 5 joins; those were made/)
})

test('the repeated-parts switch is offered only where it works', () => {
  const overlap = combineImages.options.find(o => o.key === 'overlap')
  assert.equal(overlap.show({ direction: 'grid' }), false)
  assert.equal(overlap.show({ direction: 'vertical' }), true)
})

test('stitch pages fix the direction and the overlap search', () => {
  assert.equal(specValues(stitchVertical).direction, 'vertical')
  assert.equal(specValues(stitchVertical).overlap, true)
  assert.equal(specValues(stitchHorizontal).direction, 'horizontal')
  assert.ok(!stitchVertical.options.some(o => o.key === 'direction' || o.key === 'overlap' || o.key === 'columns'))
  assert.equal(stitchVertical.actionLabel, 'Stitch')
  assert.equal(combineImages.minFiles, 2)
})

// ── Joins that need proof, bars that moved, lists ────────────────────────

/** RGBA picture W wide from line functions (x => grey level). */
function picture(rows, width = W) {
  const data = new Uint8ClampedArray(width * rows.length * 4)
  rows.forEach((row, y) => {
    for (let x = 0; x < width; x++) {
      const v = row(x)
      data.set([v, v, v, 255], (y * width + x) * 4)
    }
  })
  return { data, width, height: rows.length }
}
const white = () => 255
const barLines = (seed, n) => Array.from({ length: n }, (_, y) => x => bar(seed)(y, x))
const pageLines = (from, to) => Array.from({ length: to - from }, (_, i) => x => pageLine(from + i, x))
const sigOf = (rows, width = W) => lineSignatures(picture(rows, width), 'y')
/** The page lines a stitch keeps, as text, to compare with what was expected. */
const kept = (pictures, crops) => pictures.flatMap((rows, i) => rows.slice(crops[i].start, crops[i].end).map(row => Array.from({ length: W }, (_, x) => row(x)).join(',')))

test('wide pictures get more blocks, so that none averages more than 8 pixels', () => {
  assert.equal(signatureBlocks(64), 128)
  assert.equal(signatureBlocks(1024), 128)
  assert.equal(signatureBlocks(1170), 147)
  assert.equal(signatureBlocks(1920), 240)
  assert.equal(signatureBlocks(3840), 480)
  assert.equal(lineSignatures({ data: new Uint8ClampedArray(2000 * 4), width: 2000, height: 1 }, 'y').blocks, 250)
  assert.equal(lineSignatures({ data: new Uint8ClampedArray(2000 * 4), width: 1, height: 2000 }, 'x').blocks, 250)
  assert.equal(lineSignatures({ data: new Uint8ClampedArray(2000 * 4), width: 2000, height: 1 }, 'y', 16).blocks, 16)
})

test('a blank line beside a scroll bar is still blank', () => {
  // 256 px wide: the last 6 pixels are the scroll bar, dark where its thumb is.
  const sig = lineSignatures(picture([x => (x >= WIDE - 6 ? 30 : 255), x => (x >= WIDE - 6 ? 230 : 255), x => (x === 40 ? 0 : 255)], WIDE), 'y')
  assert.ok(lineIsPlain(sig, 0))
  assert.ok(lineIsPlain(sig, 1))
  assert.ok(!lineIsPlain(sig, 2))
})

test('blank lines and the faint first row of a letter are not an overlap', () => {
  // a ends in white space; b starts with white space, one faint line, then other content.
  // Twenty-nine lines of b "matched" the end of a before: the white, then the faint line,
  // which is within the tolerance of white, with b's own content hidden in the end slack.
  const faint = x => (x % 16 < 2 ? 238 : 255)
  const a = sigOf([...pageLines(0, 80), ...Array(40).fill(white)], WIDE)
  const b = sigOf([...Array(20).fill(white), faint, ...pageLines(300, 380)], WIDE)
  assert.ok(!lineIsPlain(b, 20))
  assert.ok(linesMatch(a, 100, b, 20))
  assert.deepEqual(findJoin(a, b), { header: 0, footer: 0, overlap: 0 })
  assert.deepEqual(findJoin(a, b, { exact: true }), { header: 0, footer: 0, overlap: 0 })
  // The same white space with the page really going on below it is an overlap.
  const real = sigOf([...pageLines(60, 80), ...Array(40).fill(white), ...pageLines(300, 340)], WIDE)
  const longer = sigOf([...pageLines(0, 80), ...Array(40).fill(white), ...pageLines(300, 310)], WIDE)
  assert.deepEqual(findJoin(longer, real, { exact: true }), { header: 0, footer: 0, overlap: 70 })
})

test('an overlap is found below a bar that sits lower in the first picture', () => {
  // A banner that scrolls away, then a bar that sticks to the top (as on this site).
  const first = [...barLines(3, 10), ...barLines(1, 12), ...pageLines(0, 100)]
  const second = [...barLines(1, 12), ...pageLines(70, 170)]
  for (const exact of [false, true]) {
    const join = findJoin(sigOf(first), sigOf(second), { exact })
    assert.deepEqual(join, { header: 12, footer: 0, overlap: 30 })
    const crops = stitchCrops([first.length, second.length], [join])
    assert.deepEqual(kept([first, second], crops), kept([[...barLines(3, 10), ...barLines(1, 12), ...pageLines(0, 170)]], [{ start: 0, end: 192 }]))
  }
})

test('an overlap is found below a bar in which something changed (a clock)', () => {
  const clock = Array.from({ length: 5 }, (_, y) => x => bar(4)(y, x))
  const top = barLines(1, 24)
  const changed = [...top.slice(0, 3), ...clock, ...top.slice(8)]
  const first = [...top, ...pageLines(0, 100), ...barLines(2, 6)]
  const second = [...changed, ...pageLines(60, 160), ...barLines(2, 6)]
  for (const exact of [false, true]) {
    assert.deepEqual(findJoin(sigOf(first), sigOf(second), { exact }), { header: 24, footer: 6, overlap: 40 })
  }
  // Before, the three lines above the clock were the only "bar" and nothing else was found.
})

test('lines above an overlap that are not a bar stop the join', () => {
  // The second picture has the bar, then twenty lines the first picture never shows, then
  // lines that repeat the end of the first: cutting those twenty lines would lose them.
  const first = [...barLines(1, 12), ...pageLines(0, 100)]
  const second = [...barLines(1, 12), ...pageLines(500, 520), ...pageLines(70, 150)]
  for (const exact of [false, true]) assert.equal(findJoin(sigOf(first), sigOf(second), { exact }).overlap, 0)
})

test('a bar that first shows in the second picture is known from the join after it', () => {
  const one = pageLines(0, 100)
  const two = [...barLines(1, 12), ...pageLines(60, 148)]
  const three = [...barLines(1, 12), ...pageLines(120, 208)]
  const sigs = [one, two, three].map(rows => sigOf(rows))
  // Two pictures alone: nothing says the twelve lines are a bar, so they are not cut.
  assert.equal(findJoin(sigs[0], sigs[1]).overlap, 0)
  assert.equal(findJoins(sigs.slice(0, 2), [true, true])[0].overlap, 0)
  const joins = findJoins(sigs, [true, true, true])
  assert.deepEqual(joins, [{ header: 12, footer: 0, overlap: 40 }, { header: 12, footer: 0, overlap: 28 }])
  const crops = stitchCrops(sigs.map(s => s.lines), joins)
  assert.deepEqual(kept([one, two, three], crops), kept([pageLines(0, 208)], [{ start: 0, end: 208 }]))
  // Pictures of different widths are not compared.
  assert.deepEqual(findJoins([{ ...sigs[0], across: 64 }, { ...sigs[1], across: 60 }]), [null])
})

test('without an overlap, only real bars are cut: not lines that happen to start alike', () => {
  const other = (from, n) => pageLines(from, from + n)
  const inkTop = Array.from({ length: 3 }, (_, y) => x => bar(5)(y, x))
  // White margin, three rows of ink that are the same (the tops of the same letters), then
  // different content: before, the 13 lines were cut from the second picture as a "bar".
  const a = sigOf([...Array(10).fill(white), ...inkTop, ...other(0, 60)])
  const b = sigOf([...Array(10).fill(white), ...inkTop, ...other(200, 60)])
  for (const exact of [false, true]) assert.deepEqual(findJoin(a, b, { exact }), { header: 0, footer: 0, overlap: 0 })
  // The same at the bottom (the tails of the same letters above a white margin).
  const c = sigOf([...other(0, 60), ...inkTop, ...Array(10).fill(white)])
  const d = sigOf([...other(200, 60), ...inkTop, ...Array(10).fill(white)])
  assert.deepEqual(findJoin(c, d), { header: 0, footer: 0, overlap: 0 })
  // A bar ends in blank lines (its padding): it is kept once, though nothing overlaps.
  const top = [...barLines(1, 8), white, white]
  const bottom = [white, white, ...barLines(2, 7)]
  const e = sigOf([...top, ...other(0, 60), ...bottom])
  const f = sigOf([...top, ...other(200, 60), ...bottom])
  assert.deepEqual(findJoin(e, f), { header: 10, footer: 9, overlap: 0 })
  // One line with content (the rule under a list row) between blank lines is not a bar.
  const rule = [...Array(5).fill(white), x => (x > 4 && x < 60 ? 200 : 255), ...Array(5).fill(white)]
  assert.deepEqual(findJoin(sigOf([...rule, ...other(0, 60)]), sigOf([...rule, ...other(200, 60)])), { header: 0, footer: 0, overlap: 0 })
})

/**
 * A list 256 px wide: items 8 lines high, one line of text that is the same in every item
 * but for a small number: two blocks (a line number, a row number), each 3 to 18 grey levels
 * from that of another item. skip and drop cut lines off the top and bottom of the picture.
 */
function listShot(first, count, { skip = 0, drop = 0, lift = 0 } = {}) {
  const rows = []
  for (let n = first; n < first + count; n++) {
    for (let line = 0; line < 8; line++) {
      rows.push(x => lift + (line !== 3 ? 240 : (x >> 1) === 60 ? 150 + 3 * (n % 7) : (x >> 1) === 61 ? 150 + 3 * (Math.floor(n / 7) % 7) : 60 + ((x * 13) % 80)))
    }
  }
  return sigOf(rows.slice(skip, rows.length - drop), WIDE)
}

test('rows that differ in one small number are told apart in lossless pictures', () => {
  const first = listShot(0, 20)
  // Items 20 to 39 follow items 0 to 19: nothing is shown twice.
  const next = listShot(20, 20)
  assert.ok(linesMatch(first, 3, next, 3)) // alike within the tolerance JPEG noise needs
  assert.ok(!linesMatch(first, 3, next, 3, 1, 2))
  assert.deepEqual(findJoin(first, next, { exact: true }), { header: 0, footer: 0, overlap: 0 })
  // With the wide tolerance every line "repeats" the first picture and the second is dropped:
  // that is all that can be done for JPEGs, and what happened to PNG screenshots before.
  assert.deepEqual(findJoin(first, next), { header: 160, footer: 0, overlap: 0 })
  // Items 10 to 29: the ten items shown twice are found, exactly.
  const scrolled = listShot(10, 20)
  assert.deepEqual(findJoin(first, scrolled, { exact: true }), { header: 0, footer: 0, overlap: 80 })
})

test('lossless pictures that do not match exactly get the wide tolerance, but not in a list', () => {
  // The second picture is two grey levels lighter all over (a wallpaper behind the page, a
  // re-saved JPEG): not the same, but alike, and the page does not repeat itself.
  const lifted = (rows) => rows.map(row => x => Math.min(255, row(x) + 2))
  const a = sigOf([...barLines(1, 6), ...pageLines(0, 120), ...barLines(2, 5)], WIDE)
  const b = sigOf(lifted([...barLines(1, 6), ...pageLines(70, 190), ...barLines(2, 5)]), WIDE)
  assert.ok(!linesMatch(a, 80, b, 10, 1, 2))
  assert.deepEqual(findJoin(a, b, { exact: true }), { header: 6, footer: 5, overlap: 50 })
  // In a list the wide tolerance finds "overlaps" between any two rows, so it is not believed.
  const first = listShot(0, 20)
  // The right answer is the 77 lines of items 10 to 19; the wide tolerance says 149.
  const lighter = listShot(10, 20, { skip: 3, drop: 2, lift: 2 })
  assert.deepEqual(findJoin(first, lighter), { header: 0, footer: 0, overlap: 149 })
  assert.deepEqual(findJoin(first, lighter, { exact: true }), { header: 0, footer: 0, overlap: 0 })
  assert.deepEqual(findJoin(first, listShot(10, 20, { skip: 3, drop: 2 }), { exact: true }), { header: 0, footer: 0, overlap: 77 })
})

test('PNG and BMP files are lossless, by their first bytes', async () => {
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]
  assert.equal(await isLossless(new File([new Uint8Array(png)], 'shot.jpg', { type: 'image/jpeg' })), true)
  assert.equal(await isLossless(new File([new Uint8Array([0x42, 0x4d, 1, 2, 3, 4, 5, 6])], 'shot.bmp')), true)
  assert.equal(await isLossless(new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70])], 'shot.png', { type: 'image/png' })), false)
  assert.equal(await isLossless(new File([new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0])], 'shot.webp')), false)
  assert.equal(await isLossless(new File([], 'empty.png')), false)
})

test('a join that only dropped a bar says so', () => {
  const joins = [{ header: 12, footer: 0, overlap: 30 }, { header: 12, footer: 4, overlap: 0 }, { header: 0, footer: 0, overlap: 0 }, null]
  const crops = stitchCrops([100, 100, 100, 100, 100], joins)
  assert.equal(barsOnlyJoins(joins, crops), 1)
  assert.equal(overlapsFound(joins, crops), 1)
  assert.match(stitchNote(4, 1, 1), /made edge to edge\. This happens when .*\. Bars that are the same in both pictures were still kept only once\.$/)
  assert.doesNotMatch(stitchNote(4, 1, 0), /Bars/)
  assert.equal(stitchNote(2, 2, 0), '')
  // A picture that only repeats the one before it is not a bar join.
  const same = lineSignatures(screenshot(3, 0, 40, 3), 'y')
  const twice = [findJoin(same, same)]
  assert.equal(barsOnlyJoins(twice, stitchCrops([same.lines, same.lines], twice)), 0)
})

// ── Joins that must be refused, not guessed (second pass) ────────────────

/**
 * A numbered list, 64 px wide: items 20 lines high. Lines 2 to 6 hold the text with the
 * item's number (8 pixels that differ a lot from item to item), lines 7 to 13 the tails of
 * letters, the same in every item, line 16 the rule under the row; the rest is blank.
 */
const listLine = y => {
  const n = Math.floor(y / 20)
  const line = y % 20
  if (line >= 2 && line <= 6) return x => (x >= 8 && x < 16 ? 15 + 30 * ((n * 3) % 8) : x % 4 === 1 ? 70 : 255)
  if (line >= 7 && line <= 13) return x => (x % 8 === 3 ? 90 : 255)
  if (line === 16) return x => (x > 2 && x < 61 ? 200 : 255)
  return white
}
const listLines = (from, to) => Array.from({ length: to - from }, (_, i) => listLine(from + i))

test('rows of a list are not taken for a bar with an overlap below it', () => {
  // Page by page, at a place that is no multiple of the row height: each picture ends below
  // a rule. Its last ten lines (tails of letters, the rule) are in every row of the next
  // picture, and the rows above any of them are three quarters like the rows of the first
  // picture: before, 30 lines were taken for a bar and 10 for an overlap, 40 lines went
  // missing at each join and the count said every overlap had been found.
  const starts = [7, 137, 267]
  const sigs = starts.map(from => sigOf(listLines(from, from + 130)))
  for (const exact of [true, false]) {
    assert.deepEqual(findJoin(sigs[0], sigs[1], { exact }), { header: 0, footer: 0, overlap: 0 })
    const joins = findJoins(sigs, [exact, exact, exact])
    const crops = stitchCrops(sigs.map(s => s.lines), joins)
    const lines = starts.flatMap((from, i) => Array.from({ length: crops[i].end - crops[i].start }, (_, n) => from + crops[i].start + n))
    assert.deepEqual(lines, Array.from({ length: 390 }, (_, n) => 7 + n))
    assert.equal(overlapsFound(joins, crops), 0)
    assert.match(stitchNote(joins.length, 0, barsOnlyJoins(joins, crops)), /^No overlapping parts were found/)
  }
  // Eight lines shown twice are too few to be found: joined edge to edge, nothing lost.
  const next = sigOf(listLines(129, 259))
  for (const exact of [true, false]) assert.deepEqual(findJoin(sigs[0], next, { exact }), { header: 0, footer: 0, overlap: 0 })
  // A real overlap of five rows is still found, at the top of the next picture.
  for (const exact of [true, false]) assert.deepEqual(findJoin(sigs[0], sigOf(listLines(37, 167)), { exact }), { header: 0, footer: 0, overlap: 100 })
})

test('a few lines that a page shows twice are no overlap below a bar', () => {
  // The second picture: the bar, six new lines, fourteen lines that are also the end of the
  // first picture (a log line that comes twice), then other content. Before, the six lines
  // passed for the bar's shadow and the fourteen for an overlap: twenty lines were dropped.
  const first = [...barLines(3, 10), ...barLines(1, 12), ...pageLines(0, 160)]
  const second = [...barLines(1, 12), ...pageLines(300, 306), ...pageLines(146, 160), ...pageLines(500, 640)]
  for (const exact of [true, false]) assert.deepEqual(findJoin(sigOf(first), sigOf(second), { exact }), { header: 0, footer: 0, overlap: 0 })
  // A twelfth of the picture or more is believed (here 40 of 152 lines); fourteen of 172 is less.
  const scrolled = [...barLines(1, 12), ...pageLines(120, 260)]
  for (const exact of [true, false]) assert.deepEqual(findJoin(sigOf(first), sigOf(scrolled), { exact }), { header: 12, footer: 0, overlap: 40 })
})

test('a bar found at another place must be the same bar, not half of it', () => {
  const top = pageLines(800, 828)
  // Ten of its lines changed (2 to 11); the lowest lines are the same.
  const changed = [...top.slice(0, 2), ...pageLines(700, 710), ...top.slice(12)]
  const second = [...changed, ...pageLines(110, 260)]
  // Where the first picture has the bar at the same place, half of it may have changed.
  const inPlace = [...top, ...pageLines(0, 150)]
  // Further down (a banner above it scrolled away), half a bar is what rows of a list give.
  const moved = [...pageLines(900, 910), ...top, ...pageLines(0, 150)]
  for (const exact of [true, false]) {
    assert.deepEqual(findJoin(sigOf(inPlace), sigOf(second), { exact }), { header: 28, footer: 0, overlap: 40 })
    assert.deepEqual(findJoin(sigOf(moved), sigOf(second), { exact }), { header: 0, footer: 0, overlap: 0 })
    assert.deepEqual(findJoin(sigOf(moved), sigOf([...top, ...pageLines(110, 260)]), { exact }), { header: 28, footer: 0, overlap: 40 })
  }
})

/** Rows of the 256 px list of listShot(): items first to first + count - 1. */
const wideListRows = (first, count) => {
  const rows = []
  for (let n = first; n < first + count; n++) {
    for (let line = 0; line < 8; line++) {
      rows.push(x => (line !== 3 ? 240 : (x >> 1) === 60 ? 150 + 3 * (n % 7) : (x >> 1) === 61 ? 150 + 3 * (Math.floor(n / 7) % 7) : 60 + ((x * 13) % 80)))
    }
  }
  return rows
}

test('below a bar that moved, rows that only the exact comparison tells apart are not joined by the wide one', () => {
  const banner = barLines(3, 10)
  const sticky = barLines(1, 12)
  const first = sigOf([...banner, ...sticky, ...wideListRows(0, 20)], WIDE)
  // (Three lines short at the end, or the two pictures would end on the same part of a row.)
  const second = sigOf([...sticky, ...wideListRows(8, 20).slice(0, -3)], WIDE)
  // Lossless pictures: items 8 to 19 are found below the bar, exactly.
  assert.deepEqual(findJoin(first, second, { exact: true }), { header: 12, footer: 0, overlap: 96 })
  // With the wide tolerance the end of the first picture fits every row of the second.
  assert.deepEqual(findJoin(first, second), { header: 0, footer: 0, overlap: 0 })
})

test('lossless pictures that are not the same line for line are still joined on an ordinary page', () => {
  // A page of blocks twelve lines high, each one flat from top to bottom (pictures, cards,
  // coloured boxes): every line is like the line after it, which passed for "this page
  // repeats itself" before, and the wide tolerance was refused on most real pages.
  const blocks = (from, to) => Array.from({ length: to - from }, (_, i) => x => pageLine(Math.floor((from + i) / 12) * 12, x))
  const lifted = rows => rows.map(row => x => Math.min(255, row(x) + 2))
  const a = sigOf([...barLines(1, 6), ...blocks(0, 144), ...barLines(2, 5)], WIDE)
  const b = sigOf(lifted([...barLines(1, 6), ...blocks(72, 216), ...barLines(2, 5)]), WIDE)
  assert.ok(!linesMatch(a, 100, b, 28, 1, 2))
  assert.deepEqual(findJoin(a, b, { exact: true }), { header: 6, footer: 5, overlap: 72 })
  assert.deepEqual(findJoin(a, b), { header: 6, footer: 5, overlap: 72 })
})

test('content at the two ends of an overlap counts when every line of it matches', () => {
  // Thirty lines shown twice: two lines of ink, white space, three lines of ink. The lines
  // in between (all that is compared when the ends are allowed to differ) are blank.
  const ink = seed => x => bar(seed)(0, x)
  const shared = [ink(1), ink(2), ...Array(25).fill(white), ink(3), ink(4), ink(0)]
  const a = sigOf([...pageLines(0, 60), ...shared], WIDE)
  const b = sigOf([...shared, ...pageLines(300, 360)], WIDE)
  for (const exact of [true, false]) assert.deepEqual(findJoin(a, b, { exact }), { header: 0, footer: 0, overlap: 30 })
  // If one of the end lines differs, the blank middle proves nothing.
  const other = sigOf([ink(1), pageLines(400, 401)[0], ...shared.slice(2), ...pageLines(300, 360)], WIDE)
  for (const exact of [true, false]) assert.deepEqual(findJoin(a, other, { exact }), { header: 0, footer: 0, overlap: 0 })
})

test('the work budget is in blocks compared, so a wide picture takes no longer than a narrow one', () => {
  // The first picture is one striped line over and over; its last forty lines, with one
  // other line among them, are the start of the second picture. Each of the 160 longer
  // overlaps is tried and fails at its twenty-first line: about 2,300 line comparisons
  // before the join is found.
  const pictures = blocks => {
    const lines = 200
    const make = line => {
      const data = new Uint8Array(lines * blocks)
      for (let i = 0; i < lines; i++) for (let n = 0; n < blocks; n++) data[i * blocks + n] = line(i, n)
      return { lines, blocks, data }
    }
    const stripe = n => (n % 4 ? 250 : 60)
    const other = (i, n) => (n * 17 + i * 31) % 200
    return [
      make((i, n) => (i === 0 ? other(500, n) : i === 180 ? other(400, n) : stripe(n))),
      make((i, n) => (i === 20 ? other(400, n) : i < 40 ? stripe(n) : other(i, n))),
    ]
  }
  const [a, b] = pictures(128)
  assert.deepEqual(findJoin(a, b, { budget: 2500 }), { header: 0, footer: 0, overlap: 40 })
  assert.deepEqual(findJoin(a, b, { budget: 2000 }), { header: 0, footer: 0, overlap: 0 })
  // 2048 pixels wide: 256 blocks to a line, so each line compared costs twice as much.
  const [wideA, wideB] = pictures(signatureBlocks(2048))
  assert.equal(wideA.blocks, 256)
  assert.deepEqual(findJoin(wideA, wideB, { budget: 2500 }), { header: 0, footer: 0, overlap: 0 })
  assert.deepEqual(findJoin(wideA, wideB, { budget: 5000 }), { header: 0, footer: 0, overlap: 40 })
  assert.deepEqual(findJoin(wideA, wideB), { header: 0, footer: 0, overlap: 40 })
})
