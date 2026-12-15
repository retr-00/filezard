import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isWav, parseWav, encodeWav, writeWav, arrayReader, wavByteLength, mulawToLinear, alawToLinear } from './media-audio-wav.js'
import { AudioToolError } from './media-audio-common.js'

/** Builds a WAV file by hand from chunks: [['fmt ', bytes], ['data', bytes], …]. */
function riff(chunks) {
  const parts = []
  for (const [id, body] of chunks) {
    const head = new Uint8Array(8)
    for (let i = 0; i < 4; i++) head[i] = id.charCodeAt(i)
    new DataView(head.buffer).setUint32(4, body.length, true)
    parts.push(head, body)
    if (body.length & 1) parts.push(new Uint8Array(1))
  }
  const size = 4 + parts.reduce((n, p) => n + p.length, 0)
  const out = new Uint8Array(8 + size)
  out.set([82, 73, 70, 70], 0) // RIFF
  new DataView(out.buffer).setUint32(4, size, true)
  out.set([87, 65, 86, 69], 8) // WAVE
  let o = 12
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}

function fmtChunk({ tag = 1, channels = 1, rate = 8000, bits = 16, blockAlign, extra } = {}) {
  const align = blockAlign ?? channels * Math.ceil(bits / 8)
  const body = new Uint8Array(extra ? 16 + extra.length : 16)
  const v = new DataView(body.buffer)
  v.setUint16(0, tag, true)
  v.setUint16(2, channels, true)
  v.setUint32(4, rate, true)
  v.setUint32(8, rate * align, true)
  v.setUint16(12, align, true)
  v.setUint16(14, bits, true)
  if (extra) body.set(extra, 16)
  return body
}

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a}`)

test('recognises WAV files', () => {
  assert.equal(isWav(riff([['fmt ', fmtChunk()], ['data', new Uint8Array(2)]])), true)
  assert.equal(isWav(new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, 0, 0])), false) // ID3 (MP3)
  assert.equal(isWav(new Uint8Array(4)), false)
  assert.throws(() => parseWav(new Uint8Array(20)), AudioToolError)
})

test('reads a hand-written 24-bit mono file', () => {
  const data = new Uint8Array([0x00, 0x00, 0x00, 0xff, 0xff, 0x7f, 0x00, 0x00, 0x80, 0x00, 0x00, 0x40])
  const wav = parseWav(riff([['fmt ', fmtChunk({ bits: 24, rate: 44100 })], ['data', data]]))
  assert.equal(wav.sampleRate, 44100)
  assert.equal(wav.channels.length, 1)
  assert.equal(wav.frames, 4)
  assert.equal(wav.bitDepth, 24)
  assert.equal(wav.codec, 'pcm-s24')
  assert.equal(wav.codecLabel, 'PCM 24-bit')
  assert.equal(wav.channels[0][0], 0)
  close(wav.channels[0][1], 8388607 / 8388608, 1e-7)
  assert.equal(wav.channels[0][2], -1)
  assert.equal(wav.channels[0][3], 0.5)
})

test('reads WAVE_FORMAT_EXTENSIBLE (20 bits in 24-bit containers, stereo)', () => {
  // cbSize 22, valid bits 20, channel mask 3, PCM sub-format GUID.
  const extra = new Uint8Array([22, 0, 20, 0, 3, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0x10, 0, 0x80, 0, 0, 0xaa, 0, 0x38, 0x9b, 0x71])
  const fmt = fmtChunk({ tag: 0xfffe, channels: 2, rate: 48000, bits: 24, extra })
  // Two frames: L = +0.5, R = -0.25, then L = 0, R = -1.
  const data = new Uint8Array([0, 0, 0x40, 0, 0, 0xe0, 0, 0, 0, 0, 0, 0x80])
  const wav = parseWav(riff([['fmt ', fmt], ['data', data]]))
  assert.equal(wav.channels.length, 2)
  assert.equal(wav.bitDepth, 20)
  assert.equal(wav.codecLabel, 'PCM 20-bit')
  assert.deepEqual([...wav.channels[0]], [0.5, 0])
  assert.deepEqual([...wav.channels[1]], [-0.25, -1])
})

test('reads 8-bit, 32-bit integer, 64-bit float, A-law and μ-law', () => {
  const u8 = parseWav(riff([['fmt ', fmtChunk({ bits: 8 })], ['data', new Uint8Array([128, 255, 0])]]))
  assert.deepEqual([...u8.channels[0]], [0, 127 / 128, -1])
  assert.equal(u8.codec, 'pcm-u8')

  const i32 = new Uint8Array(8)
  new DataView(i32.buffer).setInt32(0, 0x40000000, true)
  new DataView(i32.buffer).setInt32(4, -0x80000000, true)
  assert.deepEqual([...parseWav(riff([['fmt ', fmtChunk({ bits: 32 })], ['data', i32]])).channels[0]], [0.5, -1])

  const f64 = new Uint8Array(16)
  new DataView(f64.buffer).setFloat64(0, 0.125, true)
  new DataView(f64.buffer).setFloat64(8, NaN, true)
  const float = parseWav(riff([['fmt ', fmtChunk({ tag: 3, bits: 64 })], ['data', f64]]))
  assert.deepEqual([...float.channels[0]], [0.125, 0], 'NaN samples become silence')
  assert.equal(float.codecLabel, '64-bit float')

  // G.711 reference points: silence, and the largest positive and negative codes.
  assert.equal(mulawToLinear(0xff), 0)
  assert.equal(mulawToLinear(0x80), 32124)
  assert.equal(mulawToLinear(0x00), -32124)
  assert.equal(alawToLinear(0xd5), 8)
  assert.equal(alawToLinear(0x55), -8)
  assert.equal(alawToLinear(0xaa), 32256)
  const law = parseWav(riff([['fmt ', fmtChunk({ tag: 7, bits: 8 })], ['data', new Uint8Array([0xff, 0x80])]]))
  assert.deepEqual([...law.channels[0]], [0, 32124 / 32768])
  assert.equal(law.codecLabel, 'μ-law (8-bit)')
})

test('skips other chunks, handles pad bytes, data before fmt, streaming sizes and cut-off files', () => {
  const list = new Uint8Array([1, 2, 3]) // odd size: followed by a pad byte
  const data = new Uint8Array([0, 0x40, 0, 0xc0])
  const wav = parseWav(riff([['LIST', list], ['fmt ', fmtChunk()], ['data', data]]))
  assert.deepEqual([...wav.channels[0]], [0.5, -0.5])

  const dataFirst = parseWav(riff([['data', data], ['fmt ', fmtChunk()]]))
  assert.deepEqual([...dataFirst.channels[0]], [0.5, -0.5])

  const streaming = riff([['fmt ', fmtChunk()], ['data', data]])
  new DataView(streaming.buffer).setUint32(40, 0xffffffff, true)
  assert.deepEqual([...parseWav(streaming).channels[0]], [0.5, -0.5])

  const cut = riff([['fmt ', fmtChunk()], ['data', new Uint8Array([0, 0x40, 0, 0xc0, 0x12])]]).slice(0, 44 + 3)
  assert.equal(parseWav(cut).frames, 1, 'only whole frames are read')
})

test('rejects broken or unsupported files in plain words', () => {
  assert.throws(() => parseWav(riff([['data', new Uint8Array(4)]])), /no format block/)
  assert.throws(() => parseWav(riff([['fmt ', fmtChunk()]])), /no audio data/)
  assert.throws(() => parseWav(riff([['fmt ', fmtChunk({ tag: 2, bits: 4 })], ['data', new Uint8Array(4)]])), /cannot read/)
  assert.throws(() => parseWav(riff([['fmt ', fmtChunk({ rate: 0 })], ['data', new Uint8Array(4)]])), /damaged/)
})

test('writes 16-bit, 24-bit and float files that read back exactly', () => {
  const left = new Float32Array([0, 0.5, -0.5, 1, -1, 0.25])
  const right = new Float32Array([0.125, -0.125, 0, 0.75, -0.75, 0])
  for (const bitDepth of [16, 24, 32]) {
    const bytes = encodeWav([left, right], 22050, { bitDepth })
    assert.equal(bytes.length, wavByteLength(6, 2, bitDepth))
    const wav = parseWav(bytes)
    assert.equal(wav.sampleRate, 22050)
    assert.equal(wav.bitDepth, bitDepth)
    const tol = bitDepth === 16 ? 1 / 32768 : bitDepth === 24 ? 1 / 8388608 : 0
    left.forEach((v, i) => close(wav.channels[0][i], v, tol, `${bitDepth}-bit L[${i}]`))
    right.forEach((v, i) => close(wav.channels[1][i], v, tol, `${bitDepth}-bit R[${i}]`))
  }
  assert.equal(parseWav(encodeWav([left], 8000, { bitDepth: 32 })).codecLabel, '32-bit float')
})

test('the header has the standard layout', () => {
  const bytes = encodeWav([new Float32Array(3)], 48000)
  const v = new DataView(bytes.buffer)
  assert.equal(bytes.length, 44 + 6)
  assert.equal(v.getUint32(4, true), bytes.length - 8)
  assert.equal(v.getUint16(20, true), 1) // PCM
  assert.equal(v.getUint32(24, true), 48000)
  assert.equal(v.getUint32(28, true), 96000) // byte rate
  assert.equal(v.getUint16(32, true), 2) // block align
  assert.equal(v.getUint32(40, true), 6) // data size
  // 24-bit mono with an odd number of frames gets a pad byte after the data.
  const odd = encodeWav([new Float32Array(3)], 8000, { bitDepth: 24 })
  assert.equal(odd.length, 44 + 9 + 1)
  assert.equal(parseWav(odd).frames, 3)
})

test('integer formats clamp and count clipped samples; float keeps them', () => {
  const loud = new Float32Array([1.5, -2, 0.5, 1])
  const result = writeWav(arrayReader([loud], 8000), { bitDepth: 16 })
  assert.equal(result.clipped, 2)
  assert.deepEqual([...parseWav(result.bytes).channels[0]], [32767 / 32768, -1, 0.5, 32767 / 32768])
  const float = writeWav(arrayReader([loud], 8000), { bitDepth: 32 })
  assert.equal(float.clipped, 0)
  assert.deepEqual([...parseWav(float.bytes).channels[0]], [1.5, -2, 0.5, 1])
  assert.throws(() => encodeWav([loud], 8000, { bitDepth: 12 }), /16-bit, 24-bit or 32-bit/)
})

test('a reader can produce the sound piece by piece', () => {
  const frames = 200000
  const reader = {
    sampleRate: 8000,
    numberOfChannels: 1,
    length: frames,
    read: (start, count) => [Float32Array.from({ length: count }, (_, i) => ((start + i) % 100) / 200)],
  }
  const wav = parseWav(writeWav(reader).bytes)
  assert.equal(wav.frames, frames)
  close(wav.channels[0][150123], 23 / 200, 1 / 32768)
})

// Independent checks against mediabunny's own WAV reader and writer.
test('mediabunny reads the files this module writes', async () => {
  const { Input, BufferSource, ALL_FORMATS, AudioSampleSink } = await import('mediabunny')
  const rate = 44100
  const n = 4410
  const left = Float32Array.from({ length: n }, (_, i) => 0.6 * Math.sin(2 * Math.PI * 440 * i / rate))
  const right = Float32Array.from({ length: n }, (_, i) => 0.3 * Math.sin(2 * Math.PI * 1000 * i / rate))
  for (const [bitDepth, codec] of [[16, 'pcm-s16'], [24, 'pcm-s24'], [32, 'pcm-f32']]) {
    const input = new Input({ source: new BufferSource(encodeWav([left, right], rate, { bitDepth })), formats: ALL_FORMATS })
    const track = await input.getPrimaryAudioTrack()
    assert.equal((await input.getFormat()).name, 'WAVE')
    assert.equal(track.codec, codec)
    assert.equal(track.sampleRate, rate)
    assert.equal(track.numberOfChannels, 2)
    close(await input.computeDuration(), 0.1, 1e-6)
    let offset = 0
    let worst = 0
    for await (const sample of new AudioSampleSink(track).samples()) {
      const l = new Float32Array(sample.numberOfFrames)
      const r = new Float32Array(sample.numberOfFrames)
      sample.copyTo(l, { planeIndex: 0, format: 'f32-planar' })
      sample.copyTo(r, { planeIndex: 1, format: 'f32-planar' })
      for (let i = 0; i < l.length; i++) worst = Math.max(worst, Math.abs(l[i] - left[offset + i]), Math.abs(r[i] - right[offset + i]))
      offset += sample.numberOfFrames
      sample.close()
    }
    assert.equal(offset, n)
    assert.ok(worst <= (bitDepth === 16 ? 2 / 32768 : 2 / 8388608), `${bitDepth}-bit error ${worst}`)
  }
})

test('this module reads WAV files that mediabunny writes', async () => {
  const { Output, BufferTarget, WavOutputFormat, AudioSampleSource, AudioSample } = await import('mediabunny')
  const rate = 16000
  const n = 1600
  const mono = Float32Array.from({ length: n }, (_, i) => 0.5 * Math.sin(2 * Math.PI * 250 * i / rate))
  for (const [codec, bits, tol] of [['pcm-s16', 16, 2 / 32768], ['pcm-s24', 24, 2 / 8388608], ['pcm-f32', 32, 0], ['pcm-u8', 8, 2 / 128]]) {
    const output = new Output({ format: new WavOutputFormat(), target: new BufferTarget() })
    const source = new AudioSampleSource({ codec })
    output.addAudioTrack(source)
    await output.start()
    const sample = new AudioSample({ data: mono, format: 'f32-planar', numberOfChannels: 1, sampleRate: rate, timestamp: 0 })
    await source.add(sample)
    sample.close()
    source.close()
    await output.finalize()
    const wav = parseWav(new Uint8Array(output.target.buffer))
    assert.equal(wav.sampleRate, rate)
    assert.equal(wav.frames, n)
    assert.equal(wav.bitDepth, bits)
    let worst = 0
    for (let i = 0; i < n; i++) worst = Math.max(worst, Math.abs(wav.channels[0][i] - mono[i]))
    assert.ok(worst <= tol, `${codec} error ${worst}`)
  }
})

test('the async writer gives the same file, reports progress and can be stopped', async () => {
  const { writeWavAsync } = await import('./media-audio-wav.js')
  const left = Float32Array.from({ length: 150000 }, (_, i) => Math.sin(i / 10) * 0.5)
  const reader = arrayReader([left, left], 44100)
  const seen = []
  const asyncResult = await writeWavAsync(reader, { bitDepth: 24, progress: f => seen.push(f) })
  assert.deepEqual(asyncResult.bytes, writeWav(reader, { bitDepth: 24 }).bytes)
  assert.equal(seen.at(-1), 1)
  assert.ok(seen.length >= 3)
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(writeWavAsync(reader, { signal: controller.signal }), { name: 'AbortError' })
})
