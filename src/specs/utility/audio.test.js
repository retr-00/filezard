// Tests for the tone, noise and metronome maths.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  noteToFrequency, frequencyToNote, parseNote, sliderToFrequency, frequencyToSlider, clampFrequency, formatFrequency,
  describeNote, sweep, volumeToGain, MIN_FREQ, MAX_FREQ,
} from './tone.js'
import { whiteNoise, pinkNoise, brownNoise, rms, normalize, makeLoop, makeNoise } from './noise.js'
import {
  clampBpm, clickInterval, tempoMarking, createSchedule, nextClickTime, dueClicks, retime, clickPosition, tapTempo,
} from './metronome.js'

// Deterministic stand-in for Math.random.
function seeded(seed = 1) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

test('notes and frequencies (A4 = 440 Hz)', () => {
  assert.equal(noteToFrequency(69), 440)
  assert.equal(noteToFrequency(81), 880)
  assert.equal(noteToFrequency(57), 220)
  assert.equal(noteToFrequency(60).toFixed(2), '261.63')
  assert.deepEqual(frequencyToNote(440), { name: 'A', octave: 4, label: 'A4', midi: 69, cents: 0 })
  assert.equal(frequencyToNote(261.6256).label, 'C4')
  assert.equal(frequencyToNote(466.16).label, 'A#4')
  assert.equal(frequencyToNote(27.5).label, 'A0')
  assert.equal(frequencyToNote(4186.01).label, 'C8')
  assert.equal(frequencyToNote(16.35).label, 'C0')
  // 1200 × log2(445 / 440) = 19.56 cents; 1200 × log2(430 / 440) = −39.8 cents.
  assert.equal(frequencyToNote(445).cents, 20)
  assert.equal(frequencyToNote(430).cents, -40)
  assert.equal(frequencyToNote(0), null)
  assert.equal(describeNote(440), 'A4 (in tune)')
  assert.equal(describeNote(445), 'A4, 20 cents sharp')
  assert.equal(describeNote(430), 'A4, 40 cents flat')
})

test('note names parse to MIDI numbers', () => {
  assert.equal(parseNote('A4'), 69)
  assert.equal(parseNote('C#5'), 73)
  assert.equal(parseNote('Bb3'), 58)
  assert.equal(parseNote('c-1'), 0)
  assert.equal(parseNote('H2'), null)
})

test('the frequency slider is logarithmic', () => {
  assert.equal(sliderToFrequency(0), MIN_FREQ)
  assert.equal(Math.round(sliderToFrequency(1000)), MAX_FREQ)
  assert.equal(sliderToFrequency(500).toFixed(3), Math.sqrt(MIN_FREQ * MAX_FREQ).toFixed(3))
  for (const pos of [0, 123, 500, 999]) assert.ok(Math.abs(frequencyToSlider(sliderToFrequency(pos)) - pos) < 1e-9)
  assert.equal(clampFrequency(5), 20)
  assert.equal(clampFrequency(99999), 20000)
  assert.equal(clampFrequency('abc'), 20)
  assert.equal(formatFrequency(440), '440 Hz')
  assert.equal(formatFrequency(261.6256), '261.63 Hz')
  assert.equal(formatFrequency(12000), '12,000 Hz')
  assert.equal(formatFrequency(1000.4), '1,000 Hz')
})

test('volume slider to gain: squared, capped and quieter for buzzy waves', () => {
  assert.equal(volumeToGain(100), 0.5)
  assert.equal(volumeToGain(50), 0.125)
  assert.equal(volumeToGain(0), 0)
  assert.equal(volumeToGain(150), 0.5, 'clamped')
  assert.equal(volumeToGain(100, { waveform: 'square' }), 0.225)
  assert.equal(volumeToGain(100, { max: 1 }), 1)
})

test('sweeps rise exponentially', () => {
  const s = sweep(20, 20000, 10)
  assert.equal(s.frequencyAt(0), 20)
  assert.equal(Math.round(s.frequencyAt(10)), 20000)
  assert.equal(s.frequencyAt(5).toFixed(3), Math.sqrt(20 * 20000).toFixed(3))
  assert.equal(Math.round(s.frequencyAt(99)), 20000, 'clamped after the end')
  assert.equal(sweep(10, 50000, 0).seconds, 0.1)
  assert.equal(sweep(10, 50000, 1).from, 20)
})

// Mean squared step between samples relative to the variance: 2 for white noise,
// smaller the more the noise leans towards low frequencies.
function stepRatio(x) {
  let steps = 0
  for (let i = 1; i < x.length; i++) steps += (x[i] - x[i - 1]) ** 2
  return steps / (x.length - 1) / rms(x) ** 2
}

test('white, pink and brown noise have falling high-frequency energy', () => {
  const n = 200000
  const white = normalize(whiteNoise(n, seeded(1)))
  const pink = normalize(pinkNoise(n, seeded(2)))
  const brown = normalize(brownNoise(n, seeded(3)))
  const [w, p, b] = [white, pink, brown].map(stepRatio)
  assert.ok(Math.abs(w - 2) < 0.05, `white ${w}`)
  assert.ok(p < 0.5 && p > 0.05, `pink ${p}`)
  assert.ok(b < 0.01, `brown ${b}`)
  for (const x of [white, pink, brown]) {
    assert.ok(Math.abs(rms(x) - 0.18) < 1e-6, 'loudness matched')
    assert.ok(x.reduce((m, v) => Math.max(m, Math.abs(v)), 0) <= 0.98 + 1e-6, 'no clipping')
  }
})

test('normalize removes offset and limits peaks', () => {
  const x = normalize(new Float32Array([1, 1, 1, 3]))
  assert.ok(Math.abs(x.reduce((a, v) => a + v, 0)) < 1e-6, 'centred on zero')
  const spike = normalize(new Float32Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 1]), { target: 0.5, peak: 0.6 })
  assert.ok(Math.max(...spike.map(Math.abs)) <= 0.6 + 1e-6)
  assert.deepEqual([...normalize(new Float32Array(4))], [0, 0, 0, 0], 'silence stays silent')
})

test('loops crossfade the tail into the start', () => {
  const loop = makeLoop(new Float32Array([0, 1, 2, 3, 4, 5, 6, 7]), 6, 2)
  assert.equal(loop.length, 6)
  assert.equal(loop[0], 6, 'the first sample continues straight on from the last')
  assert.ok(Math.abs(loop[1] - 8 * Math.SQRT1_2) < 1e-6)
  assert.deepEqual([...loop.slice(2)], [2, 3, 4, 5])
  assert.throws(() => makeLoop(new Float32Array(5), 4, 2), RangeError)
  // A brown-noise loop has no jump at the seam: the step from the last sample to the first is an ordinary step.
  const sampleRate = 8000
  const noise = makeNoise('brown', 3, sampleRate, seeded(9))
  assert.equal(noise.length, 3 * sampleRate)
  let maxStep = 0
  for (let i = 1; i < noise.length; i++) maxStep = Math.max(maxStep, Math.abs(noise[i] - noise[i - 1]))
  assert.ok(Math.abs(noise[0] - noise[noise.length - 1]) <= maxStep)
})

test('tempo, intervals and markings', () => {
  assert.equal(clickInterval(120), 0.5)
  assert.equal(clickInterval(120, 2), 0.25)
  assert.equal(clickInterval(90, 3).toFixed(6), (60 / 90 / 3).toFixed(6))
  assert.equal(clampBpm(10), 20)
  assert.equal(clampBpm(999), 300)
  assert.equal(clampBpm('abc'), 120)
  assert.equal(clampBpm(99.6), 100)
  assert.equal(tempoMarking(40), 'Grave')
  assert.equal(tempoMarking(60), 'Larghetto')
  assert.equal(tempoMarking(100), 'Andante')
  assert.equal(tempoMarking(120), 'Allegro')
  assert.equal(tempoMarking(180), 'Presto')
  assert.equal(tempoMarking(200), 'Prestissimo')
})

test('clicks are scheduled from an anchor, so they never drift', () => {
  const { clicks, schedule } = dueClicks(createSchedule(10, 0.5), 11.2)
  assert.deepEqual(clicks, [{ index: 0, time: 10 }, { index: 1, time: 10.5 }, { index: 2, time: 11 }])
  assert.equal(schedule.index, 3)
  assert.equal(nextClickTime(schedule), 11.5)
  assert.deepEqual(dueClicks(schedule, 11.5).clicks, [], 'a click exactly at the horizon waits for the next call')
  // 100,000 clicks at 600 BPM land exactly on 10,000 s; adding 0.1 s each time would be 18.8 ns late.
  let fast = createSchedule(0, 0.1)
  for (let i = 0; i < 100; i++) fast = dueClicks(fast, (i + 1) * 100 + 0.05).schedule
  assert.equal(fast.index, 100001)
  assert.equal(nextClickTime({ ...fast, index: 100000 }), 10000)
  let naive = 0
  for (let i = 0; i < 100000; i++) naive += 0.1
  assert.notEqual(naive, 10000)
})

test('a tempo change keeps the next click in place', () => {
  const s = { anchor: 0, index: 4, interval: 0.5 }
  const faster = retime(s, 0.25)
  assert.equal(nextClickTime(faster), 2)
  assert.deepEqual(dueClicks(faster, 2.6).clicks.map(c => c.time), [2, 2.25, 2.5])
})

test('beats, subdivisions and the accented downbeat', () => {
  assert.deepEqual(clickPosition(0, 2, 4), { beat: 0, sub: 0, downbeat: true, onBeat: true })
  assert.deepEqual(clickPosition(1, 2, 4), { beat: 0, sub: 1, downbeat: false, onBeat: false })
  assert.deepEqual(clickPosition(2, 2, 4), { beat: 1, sub: 0, downbeat: false, onBeat: true })
  assert.deepEqual(clickPosition(8, 2, 4), { beat: 0, sub: 0, downbeat: true, onBeat: true })
  assert.deepEqual(clickPosition(5, 1, 3), { beat: 2, sub: 0, downbeat: false, onBeat: true })
})

test('tap tempo averages recent taps and restarts after a pause', () => {
  assert.deepEqual(tapTempo([0, 500, 1000, 1500]), { taps: [0, 500, 1000, 1500], bpm: 120 })
  assert.deepEqual(tapTempo([0, 600, 1200]).bpm, 100)
  assert.deepEqual(tapTempo([0, 500, 3000]), { taps: [3000], bpm: null })
  assert.deepEqual(tapTempo([1000]), { taps: [1000], bpm: null })
  const taps = Array.from({ length: 10 }, (_, i) => i * 500)
  taps.push(taps.at(-1) + 400)
  // The last 8 intervals: seven of 500 ms and one of 400 ms → 487.5 ms → 123 BPM.
  assert.equal(tapTempo(taps).bpm, 123)
  assert.equal(tapTempo(taps).taps.length, 9)
})
