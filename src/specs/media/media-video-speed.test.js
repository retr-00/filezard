import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  CustomVideoDecoder, CustomVideoEncoder, VideoSample, EncodedPacket, registerDecoder, registerEncoder,
  Input, BlobSource, ALL_FORMATS, EncodedPacketSink,
} from 'mediabunny'
import { SpeedResampler, TimeStretcher } from './media-video-speed.js'
import { changeVideoSpeed } from './media-video-convert.js'
import { specValues } from '../util.js'
import { MP4_CLIP, clipFile } from './media-video-fixtures.js'

const RATE = 16000

function sine(seconds, frequency, amplitude = 0.5, rate = RATE) {
  return Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => amplitude * Math.sin((2 * Math.PI * frequency * i) / rate))
}

/** Frequency from upward zero crossings, ignoring the first and last 10 ms. */
function frequencyOf(signal, rate = RATE) {
  const skip = Math.round(rate * 0.01)
  let first = -1
  let last = -1
  let crossings = 0
  for (let i = skip + 1; i < signal.length - skip; i++) {
    if (signal[i - 1] < 0 && signal[i] >= 0) {
      if (first < 0) first = i
      last = i
      crossings++
    }
  }
  return (crossings - 1) / ((last - first) / rate)
}

const rms = s => Math.sqrt(s.reduce((sum, v) => sum + v * v, 0) / s.length)

/** Feeds a signal in uneven pieces and joins what comes out. */
function run(processor, planes, sizes = [1000]) {
  const outs = planes.map(() => [])
  let at = 0
  let n = 0
  while (at < planes[0].length) {
    const size = sizes[n++ % sizes.length]
    const piece = planes.map(p => p.subarray(at, at + size))
    processor.push(piece).forEach((o, c) => outs[c].push(o))
    at += size
  }
  if (processor.flush) processor.flush().forEach((o, c) => outs[c].push(o))
  return outs.map(list => {
    const total = list.reduce((s, a) => s + a.length, 0)
    const out = new Float32Array(total)
    let off = 0
    for (const a of list) { out.set(a, off); off += a.length }
    return out
  })
}

test('the resampler interpolates between samples', () => {
  const ramp = Float32Array.from({ length: 11 }, (_, i) => i)
  const [twice] = run(new SpeedResampler(1, 2), [ramp], [11])
  assert.deepEqual([...twice], [0, 2, 4, 6, 8])
  const [slow] = run(new SpeedResampler(1, 0.5), [ramp], [11])
  assert.deepEqual([...slow], [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5])
})

test('the resampler gives the same result in any piece sizes', () => {
  const tone = sine(0.5, 300)
  const [whole] = run(new SpeedResampler(1, 1.5), [tone], [tone.length])
  const [pieces] = run(new SpeedResampler(1, 1.5), [tone], [7, 333, 64, 1000, 1])
  assert.equal(pieces.length, whole.length)
  for (let i = 0; i < whole.length; i++) assert.ok(Math.abs(pieces[i] - whole[i]) < 1e-6)
})

test('the resampler changes the pitch with the speed (like a tape)', () => {
  const [out] = run(new SpeedResampler(1, 2), [sine(1, 440)])
  assert.ok(Math.abs(out.length - RATE / 2) <= 1, 'half as long')
  const f = frequencyOf(out)
  assert.ok(Math.abs(f - 880) / 880 < 0.01, `an octave up, got ${f}`)
})

test('the stretcher halves the length and keeps the pitch at double speed', () => {
  const input = sine(1, 440)
  const [out] = run(new TimeStretcher(1, RATE, 2), [input], [512])
  assert.ok(Math.abs(out.length - RATE / 2) < RATE * 0.05, `about 0.5 s, got ${out.length / RATE} s`)
  const f = frequencyOf(out)
  assert.ok(Math.abs(f - 440) / 440 < 0.03, `still 440 Hz, got ${f}`)
  const loudness = rms(out.subarray(400, out.length - 400)) / rms(input)
  assert.ok(loudness > 0.9 && loudness < 1.1, `same loudness, got ${loudness}`)
})

test('the stretcher doubles the length and keeps the pitch at half speed', () => {
  const input = sine(1, 300)
  const [out] = run(new TimeStretcher(1, RATE, 0.5), [input], [1000])
  assert.ok(Math.abs(out.length - RATE * 2) < RATE * 0.1, `about 2 s, got ${out.length / RATE} s`)
  const f = frequencyOf(out)
  assert.ok(Math.abs(f - 300) / 300 < 0.03, `still 300 Hz, got ${f}`)
})

test('the stretcher handles stereo and any piece sizes the same way', () => {
  const left = sine(0.6, 500, 0.4)
  const right = sine(0.6, 500, 0.2)
  const [l1, r1] = run(new TimeStretcher(2, RATE, 1.5), [left, right], [left.length])
  const [l2, r2] = run(new TimeStretcher(2, RATE, 1.5), [left, right], [100, 37, 2048, 5])
  assert.equal(l1.length, l2.length)
  for (let i = 0; i < l1.length; i++) assert.ok(Math.abs(l1[i] - l2[i]) < 1e-6 && Math.abs(r1[i] - r2[i]) < 1e-6)
  const ratio = rms(r1.subarray(400, r1.length - 400)) / rms(l1.subarray(400, l1.length - 400))
  assert.ok(Math.abs(ratio - 0.5) < 0.02, 'channels keep their own levels')
})

test('at normal speed the stretcher passes the sound through', () => {
  const input = sine(0.3, 250)
  // Without flush(): the flushed tail is the last window fading out.
  const [out] = new TimeStretcher(1, RATE, 1).push([input])
  assert.ok(out.length > input.length * 0.7)
  let worst = 0
  for (let i = 0; i < out.length; i++) worst = Math.max(worst, Math.abs(out[i] - input[i]))
  assert.ok(worst < 1e-5, `identical where both exist, worst difference ${worst}`)
})

// Stand-in coders, so the whole Video Speed pipeline (mediabunny decoding, our frame
// retiming, encoding and muxing) runs in Node, which has no WebCodecs. The decoder turns each
// H.264 packet of the fixture into a blank frame with that packet's timing; the encoder writes
// a 4-byte "VP8" packet per frame. Only the timing is checked. They are registered in this
// test file's own process only (node --test runs each file separately).
class StandInDecoder extends CustomVideoDecoder {
  static supports(codec) { return codec === 'avc' }
  init() {}
  decode(packet) {
    const { codedWidth, codedHeight } = this.config
    this.onSample(new VideoSample(new Uint8Array(codedWidth * codedHeight * 4), {
      format: 'RGBA', codedWidth, codedHeight, timestamp: packet.timestamp, duration: packet.duration,
    }))
  }
  flush() {}
  close() {}
}
class StandInEncoder extends CustomVideoEncoder {
  static supports(codec) { return codec === 'vp8' }
  init() { this.first = true }
  encode(sample, options) {
    const meta = this.first ? { decoderConfig: { codec: 'vp8', codedWidth: sample.codedWidth, codedHeight: sample.codedHeight } } : undefined
    this.first = false
    this.onPacket(new EncodedPacket(new Uint8Array([1, 2, 3, 4]), options?.keyFrame ? 'key' : 'delta', sample.timestamp, sample.duration), meta)
  }
  flush() {}
  close() {}
}

async function frameTimes(bytes) {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(new Blob([bytes])) })
  const sink = new EncodedPacketSink(await input.getPrimaryVideoTrack())
  const times = []
  for await (const packet of sink.packets(undefined, undefined, { metadataOnly: true })) times.push(packet.timestamp)
  input.dispose()
  return times
}

test('Video Speed end to end: above 60 fps frames are dropped, never stacked on one time', async () => {
  registerDecoder(StandInDecoder)
  registerEncoder(StandInEncoder)
  const run = speed => changeVideoSpeed.run(
    [clipFile(MP4_CLIP, 'clip.mp4', 'video/mp4')],
    specValues(changeVideoSpeed, { speed: 'custom', customSpeed: speed, audio: 'remove', format: 'webm' }),
    {},
  )
  // The fixture is 10 frames at 10 fps; at 8× that would be 80 fps for 0.128 s.
  const fast = await run(8)
  assert.equal(fast.error, undefined)
  assert.equal(fast.outputs[0].name, 'clip-8x.webm')
  assert.equal(fast.stats.find(s => s.label === 'Frame rate').value, '60 fps')
  const times = await frameTimes(fast.outputs[0].data)
  assert.equal(times.length, 7, '7 of the 10 frames fit at 60 fps')
  assert.equal(new Set(times).size, times.length, 'every frame has its own time')
  for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] > 0.015, `frames ${i - 1} and ${i} are about 1/60 s apart`)
  // Below the cap every frame is kept, twice as close together.
  const double = await frameTimes((await run(2)).outputs[0].data)
  assert.deepEqual(double.map(t => Math.round(t * 1000)), [0, 50, 100, 150, 200, 250, 300, 350, 400, 450])
})

test('the stretcher works on speech-like sound with changing pitch', () => {
  // A glide from 200 Hz to 400 Hz: the output must glide over the same range, twice as fast.
  const seconds = 1
  const input = Float32Array.from({ length: RATE * seconds }, (_, i) => {
    const t = i / RATE
    return 0.5 * Math.sin(2 * Math.PI * (200 * t + 100 * t * t))
  })
  const [out] = run(new TimeStretcher(1, RATE, 2), [input], [800])
  const quarter = Math.floor(out.length / 4)
  const early = frequencyOf(out.subarray(0, quarter))
  const late = frequencyOf(out.subarray(out.length - quarter))
  assert.ok(early > 190 && early < 260, `starts low, got ${early}`)
  assert.ok(late > 330 && late < 410, `ends high, got ${late}`)
})
