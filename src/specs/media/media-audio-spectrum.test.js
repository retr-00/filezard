import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  createFFT, hannWindow, computeSpectrogram, frequencyAt, yForFrequency, axisRange, frequencyTicks, formatHzShort,
  timeTicks, colorRamp, COLOR_MAPS, renderSpectrogram, levelAt,
} from './media-audio-spectrum.js'

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a}`)

test('FFT: a cosine lands in its bin, and energy is kept (Parseval)', () => {
  const n = 64
  const fft = createFFT(n)
  const re = Float64Array.from({ length: n }, (_, i) => Math.cos(2 * Math.PI * 5 * i / n))
  const im = new Float64Array(n)
  let timeEnergy = 0
  for (const v of re) timeEnergy += v * v
  fft.transform(re, im)
  close(re[5], n / 2, 1e-9)
  close(re[n - 5], n / 2, 1e-9)
  let freqEnergy = 0
  for (let k = 0; k < n; k++) {
    freqEnergy += re[k] * re[k] + im[k] * im[k]
    if (k !== 5 && k !== n - 5) close(Math.hypot(re[k], im[k]), 0, 1e-9, `bin ${k}`)
  }
  close(freqEnergy / n, timeEnergy, 1e-9)
  assert.throws(() => createFFT(100), /power of two/)
  close(hannWindow(4)[2], 1, 1e-12)
})

test('a −6 dBFS sine reads −6 dB in its bin; far bins are dark', async () => {
  const rate = 8000
  const s = Float32Array.from({ length: rate }, (_, i) => 0.5 * Math.sin(2 * Math.PI * 1000 * i / rate))
  const spec = await computeSpectrogram([s], rate, { fftSize: 1024, columns: 20 })
  assert.equal(spec.bins, 513)
  const bin = 128 // 1000 Hz ÷ (8000 / 1024)
  for (const col of [5, 10, 15]) {
    close(spec.data[col * spec.bins + bin], -6.02, 0.1, `column ${col}`)
    assert.ok(spec.data[col * spec.bins + 400] < -60)
  }
  close(levelAt(spec, 10, 1000), -6.02, 0.1)
  assert.equal(levelAt(spec, 99, 1000), null)
})

test('stereo power is averaged, so opposite channels do not cancel', async () => {
  const rate = 8000
  const s = Float32Array.from({ length: rate }, (_, i) => 0.5 * Math.sin(2 * Math.PI * 1000 * i / rate))
  const spec = await computeSpectrogram([s, s.map(v => -v)], rate, { fftSize: 1024, columns: 4 })
  close(spec.data[2 * spec.bins + 128], -6.02, 0.1)
})

test('frequency axes: linear and logarithmic, and their ticks', () => {
  const log = { scale: 'log', minFreq: 20, maxFreq: 20000 }
  close(frequencyAt(-0.5, 100, log), 20000, 1e-6)
  close(frequencyAt(99.5, 100, log), 20, 1e-6)
  close(frequencyAt(49.5, 100, log), Math.sqrt(20 * 20000), 1e-6)
  close(yForFrequency(632.455532, 100, log), 50, 1e-6)
  const lin = { scale: 'linear', minFreq: 0, maxFreq: 8000 }
  close(frequencyAt(49.5, 100, lin), 4000, 1e-9)
  close(yForFrequency(2000, 100, lin), 75, 1e-9)
  assert.deepEqual(axisRange('log', 44100, 2048, null), { minFreq: 21.533203125, maxFreq: 22050 })
  assert.deepEqual(axisRange('linear', 44100, 2048, 8000), { minFreq: 0, maxFreq: 8000 })
  assert.deepEqual(frequencyTicks(20, 20000, 'log'), [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000])
  assert.deepEqual(frequencyTicks(0, 8000, 'linear'), [0, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000])
  assert.deepEqual([formatHzShort(500), formatHzShort(1000), formatHzShort(2500), formatHzShort(20000)], ['500', '1k', '2.5k', '20k'])
  assert.deepEqual(timeTicks(3.2), [0, 0.5, 1, 1.5, 2, 2.5, 3])
  assert.deepEqual(timeTicks(600).slice(0, 3), [0, 120, 240])
})

test('colour ramps run from the first stop to the last', () => {
  for (const name of Object.keys(COLOR_MAPS)) {
    const ramp = colorRamp(name, 256)
    const { stops } = COLOR_MAPS[name]
    assert.deepEqual([...ramp.subarray(0, 3)], stops[0], name)
    assert.deepEqual([...ramp.subarray(765, 768)], stops.at(-1), name)
  }
  assert.deepEqual([...colorRamp('gray', 3)], [0, 0, 0, 128, 128, 128, 255, 255, 255])
})

test('rendering: the tone row is bright, empty rows are dark', async () => {
  const rate = 8000
  const s = Float32Array.from({ length: rate }, (_, i) => Math.sin(2 * Math.PI * 1000 * i / rate))
  const spec = await computeSpectrogram([s], rate, { fftSize: 1024, columns: 8 })
  const axis = { scale: 'linear', minFreq: 0, maxFreq: 4000 }
  const image = renderSpectrogram(spec, { height: 100, ...axis, rangeDb: 90, colorMap: 'gray' })
  assert.equal(image.pixels.length, 8 * 100 * 4)
  const rowOf = f => Math.floor(yForFrequency(f, 100, axis))
  const pixel = (row, col) => image.pixels[(row * 8 + col) * 4]
  assert.ok(pixel(rowOf(1000), 4) > 240, `tone row brightness ${pixel(rowOf(1000), 4)}`)
  assert.ok(pixel(rowOf(3000), 4) < 40, `empty row brightness ${pixel(rowOf(3000), 4)}`)
  assert.equal(image.pixels[3], 255)
})

test('spectrograms report progress and can be stopped', async () => {
  const s = new Float32Array(48000)
  const seen = []
  await computeSpectrogram([s], 48000, { fftSize: 512, columns: 64, progress: f => seen.push(f) })
  assert.equal(seen.at(-1), 1)
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(computeSpectrogram([s], 48000, { columns: 64, signal: controller.signal }), { name: 'AbortError' })
})

test('columns longer than one slice average several slices, so short sounds are not missed', async () => {
  const rate = 8000
  const n = rate * 2 // 10 columns of 1,600 samples: room for 3 slices of 512
  const s = new Float32Array(n)
  // A 50 ms beep at 2 kHz near the start of column 3, away from the column centre.
  const at = 3 * 1600 + 80
  for (let i = 0; i < 400; i++) s[at + i] = 0.5 * Math.sin(2 * Math.PI * 2000 * i / rate)
  const one = await computeSpectrogram([s], rate, { fftSize: 512, columns: 10, framesPerColumn: 1 })
  const many = await computeSpectrogram([s], rate, { fftSize: 512, columns: 10, framesPerColumn: 8 })
  const bin = 128 // 2000 Hz ÷ (8000 / 512)
  assert.ok(one.data[3 * one.bins + bin] < -100, 'a single slice at the column centre misses it')
  assert.ok(many.data[3 * many.bins + bin] > -20, `averaged slices catch it (${many.data[3 * many.bins + bin]} dB)`)
})

test('the option schema and the legend gradient', async () => {
  const { SPECTROGRAM_OPTIONS, colorMapCss } = await import('./media-audio-spectrum.js')
  assert.deepEqual(SPECTROGRAM_OPTIONS.map(o => o.key), ['fftSize', 'scale', 'maxFreq', 'range', 'colors', 'channel'])
  assert.ok(SPECTROGRAM_OPTIONS.find(o => o.key === 'fftSize').choices.every(c => FFT_SIZES_OK(Number(c.value))))
  assert.equal(colorMapCss('gray'), 'linear-gradient(to right, rgb(0,0,0) 0%, rgb(255,255,255) 100%)')
})

function FFT_SIZES_OK(n) { return n >= 256 && (n & (n - 1)) === 0 }
