import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildPeakIndex, peaksForRange, barLevels, barLayout, waveformShapes, waveformSvg, pickChannels, WAVEFORM_OPTIONS,
} from './media-audio-waveform.js'
import { seededRandom } from './media-audio-common.js'
import { specValues, visibleOptions } from '../util.js'

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a}`)

function bruteForce(channels, start, end, columns) {
  const out = []
  const per = (end - start) / columns
  for (let x = 0; x < columns; x++) {
    const a = Math.floor(start + x * per)
    let b = Math.floor(start + (x + 1) * per)
    if (b === a) b = a + 1
    let lo = Infinity
    let hi = -Infinity
    for (const ch of channels) for (let i = a; i < b; i++) { lo = Math.min(lo, ch[i]); hi = Math.max(hi, ch[i]) }
    out.push(lo, hi)
  }
  return out
}

test('the peak index gives the same min and max as reading every sample, at any zoom', () => {
  const random = seededRandom(11)
  const left = Float32Array.from({ length: 100000 }, () => random() * 2 - 1)
  const right = Float32Array.from({ length: 100000 }, () => (random() * 2 - 1) * 0.5)
  const index = buildPeakIndex([left, right])
  assert.equal(index.min.length, Math.ceil(100000 / 256))
  for (const [start, end, columns] of [[0, 100000, 300], [0, 100000, 7], [12345, 13000, 400], [99000, 100000, 1000], [500, 900, 37]]) {
    const fast = peaksForRange(index, [left, right], start, end, columns)
    const slow = bruteForce([left, right], start, end, columns)
    for (let i = 0; i < slow.length; i++) assert.equal(fast[i], slow[i], `range ${start}-${end} / ${columns}, value ${i}`)
  }
  // Columns beyond the end of the audio stay at zero.
  const past = peaksForRange(index, [left, right], 99990, 100010, 20)
  assert.deepEqual([...past.subarray(30)], Array(10).fill(0))
})

test('bar levels: loudest point or average level, normalised or not', () => {
  const quiet = new Float32Array(1000).fill(0.25)
  const loud = new Float32Array(1000).fill(-0.5)
  const ch = new Float32Array(2000)
  ch.set(quiet, 0)
  ch.set(loud, 1000)
  const index = buildPeakIndex([ch])
  assert.deepEqual([...barLevels(index, [ch], 2, { normalise: false })], [0.25, 0.5])
  assert.deepEqual([...barLevels(index, [ch], 2)], [0.5, 1])
  const sine = Float32Array.from({ length: 4096 }, (_, i) => Math.sin(2 * Math.PI * i / 64))
  const rmsLevel = barLevels(buildPeakIndex([sine]), [sine], 1, { measure: 'rms', normalise: false })[0]
  close(rmsLevel, Math.SQRT1_2, 1e-6)
})

test('bars are laid out evenly and centred', () => {
  assert.deepEqual(barLayout(100, 4, 2), { count: 17, offset: 0, step: 6 })
  assert.deepEqual(barLayout(101, 4, 2), { count: 17, offset: 0.5, step: 6 })
  assert.equal(barLayout(3, 4, 2).count, 1)
})

test('shapes: mirrored bars, bars from the bottom, and the classic outline', () => {
  const mirrored = waveformShapes({ style: 'bars', width: 100, height: 100, barWidth: 4, gap: 2, levels: [0.5, 0, 1] })
  assert.deepEqual(mirrored.rects[0], { x: 0, y: 25, w: 4, h: 50, r: 2 })
  assert.equal(mirrored.rects[1].h, 2, 'silent bars keep a 2 px stub')
  assert.deepEqual(mirrored.rects[2], { x: 12, y: 0, w: 4, h: 100, r: 2 })
  const bottom = waveformShapes({ style: 'bottom', width: 100, height: 100, barWidth: 4, gap: 2, rounded: false, levels: [0.5] })
  assert.deepEqual(bottom.rects[0], { x: 0, y: 50, w: 4, h: 50, r: 0 })
  const classic = waveformShapes({ style: 'classic', width: 2, height: 100, peaks: new Float32Array([-0.5, 0.5, 0, 0]) })
  assert.equal(classic.path, 'M0 50 L0.5 25 L1.5 49.5 L2 50 L1.5 50.5 L0.5 75 Z')
})

test('SVG output is complete and safe', () => {
  const shapes = waveformShapes({ style: 'bars', width: 60, height: 40, barWidth: 4, gap: 2, levels: [1, 0.5] })
  const svg = waveformSvg({ width: 60, height: 40, shapes, color: '#112233', background: '#ffffff' })
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="60" height="40" viewBox="0 0 60 40">/)
  assert.equal((svg.match(/<rect /g) || []).length, 3, 'two bars and the background')
  assert.match(svg, /<g fill="#112233">/)
  const gradient = waveformSvg({ width: 60, height: 40, shapes, color: '#112233', color2: '#445566' })
  assert.match(gradient, /<linearGradient id="wave"/)
  assert.match(gradient, /fill="url\(#wave\)"/)
  // One fade across the whole picture, as the canvas preview draws it, not one inside every bar.
  assert.match(gradient, /<linearGradient id="wave" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="60" y2="0">/)
  const hostile = waveformSvg({ width: 60, height: 40, shapes, color: 'red"/><script>alert(1)</script>' })
  assert.doesNotMatch(hostile, /<script/)
  assert.ok(hostile.endsWith('</svg>'))
  // Colours with an alpha value after a slash keep the slash, so they stay valid.
  const alpha = waveformSvg({ width: 60, height: 40, shapes, color: 'rgb(0 0 0 / 50%)', color2: 'hsl(200 50% 50% / 0.5)', background: 'rgb(255 255 255 / 0.25)' })
  assert.match(alpha, /stop-color="rgb\(0 0 0 \/ 50%\)"/)
  assert.match(alpha, /stop-color="hsl\(200 50% 50% \/ 0\.5\)"/)
  assert.match(alpha, /<rect width="60" height="40" fill="rgb\(255 255 255 \/ 0\.25\)"\/>/)
})

test('channel choice and the option schema', () => {
  const l = new Float32Array(1)
  const r = new Float32Array(1)
  assert.deepEqual(pickChannels([l, r], 'right'), [r])
  assert.deepEqual(pickChannels([l], 'right'), [l])
  assert.deepEqual(pickChannels([l, r], 'mix'), [l, r])
  const spec = { options: WAVEFORM_OPTIONS }
  assert.ok(!visibleOptions(spec, specValues(spec, { style: 'classic' })).some(o => o.key === 'barWidth'))
  assert.ok(visibleOptions(spec, specValues(spec, { gradient: true })).some(o => o.key === 'color2'))
})
