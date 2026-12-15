// WAV (RIFF WAVE) reading and writing for the media-audio tools. DOM-free.
// Reads PCM (8, 16, 24 and 32-bit), IEEE float (32 and 64-bit), A-law and μ-law,
// including WAVE_FORMAT_EXTENSIBLE files. Writes 16-bit or 24-bit PCM, or 32-bit float.
//
// Audio is passed around as one Float32Array per channel (samples from -1 to 1).
// Writers take a "reader": { sampleRate, numberOfChannels, length, read(start, count) }
// where read() returns one Float32Array per channel; arrayReader() wraps plain arrays,
// and generators can produce their sound piece by piece without holding all of it.
import { AudioToolError, tooLongError, createPacer } from './media-audio-common.js'

export const WAVE_FORMAT = { PCM: 1, FLOAT: 3, ALAW: 6, MULAW: 7, EXTENSIBLE: 0xfffe }

/** Bit depths the writer supports: 16 and 24-bit PCM, or 32-bit float. */
export const WAV_BIT_DEPTHS = [16, 24, 32]

function ascii(bytes, offset, length) {
  let text = ''
  for (let i = 0; i < length; i++) text += String.fromCharCode(bytes[offset + i])
  return text
}

const asBytes = input => (input instanceof Uint8Array ? input : new Uint8Array(input))

/** True when the bytes start like a WAV file ("RIFF" … "WAVE"). */
export function isWav(input) {
  const bytes = asBytes(input)
  return bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WAVE'
}

/** G.711 μ-law byte to a 16-bit sample value. */
export function mulawToLinear(byte) {
  const u = ~byte & 0xff
  const exponent = (u >> 4) & 0x07
  const sample = ((((u & 0x0f) << 3) + 0x84) << exponent) - 0x84
  return u & 0x80 ? -sample : sample
}

/** G.711 A-law byte to a 16-bit sample value. */
export function alawToLinear(byte) {
  const a = byte ^ 0x55
  const exponent = (a >> 4) & 0x07
  const mantissa = a & 0x0f
  const sample = exponent ? ((mantissa << 4) + 0x108) << (exponent - 1) : (mantissa << 4) + 8
  return a & 0x80 ? sample : -sample
}

function readFmt(view, offset, size) {
  if (size < 16) throw new AudioToolError('This WAV file is damaged: its format block is too short.')
  const fmt = {
    formatTag: view.getUint16(offset, true),
    channels: view.getUint16(offset + 2, true),
    sampleRate: view.getUint32(offset + 4, true),
    blockAlign: view.getUint16(offset + 12, true),
    bitsPerSample: view.getUint16(offset + 14, true),
    validBits: 0,
  }
  fmt.code = fmt.formatTag
  if (fmt.formatTag === WAVE_FORMAT.EXTENSIBLE && size >= 40) {
    fmt.validBits = view.getUint16(offset + 18, true)
    fmt.code = view.getUint16(offset + 24, true)
  }
  return fmt
}

/** Short codec name and a label people understand, e.g. { codec: 'pcm-s24', label: 'PCM 24-bit' }. */
export function describeWavFormat(code, bits) {
  if (code === WAVE_FORMAT.PCM) return { codec: bits <= 8 ? 'pcm-u8' : `pcm-s${Math.ceil(bits / 8) * 8}`, label: `PCM ${bits}-bit` }
  if (code === WAVE_FORMAT.FLOAT) return { codec: `pcm-f${bits}`, label: `${bits}-bit float` }
  if (code === WAVE_FORMAT.ALAW) return { codec: 'alaw', label: 'A-law (8-bit)' }
  if (code === WAVE_FORMAT.MULAW) return { codec: 'ulaw', label: 'μ-law (8-bit)' }
  return { codec: `wav-${code}`, label: `WAV format ${code}` }
}

/**
 * Reads a WAV file into Float32 channels.
 * Returns { sampleRate, channels, bitDepth, formatCode, codec, codecLabel, frames }.
 * Throws AudioToolError (plain words) for damaged or unsupported files, and before
 * allocating anything when frames × channels would exceed `maxSamples`.
 */
export function parseWav(input, { maxSamples = Infinity } = {}) {
  const bytes = asBytes(input)
  if (!isWav(bytes)) throw new AudioToolError('This is not a WAV file.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let fmt = null
  let dataStart = -1
  let dataSize = 0
  let offset = 12
  while (offset + 8 <= bytes.length) {
    const id = ascii(bytes, offset, 4)
    const size = view.getUint32(offset + 4, true)
    const body = offset + 8
    const available = bytes.length - body
    if (id === 'fmt ') {
      fmt = readFmt(view, body, Math.min(size, available))
    } else if (id === 'data' && dataStart < 0) {
      dataStart = body
      // 0 and 0xFFFFFFFF mean "until the end" (files written while streaming).
      dataSize = size === 0 || size === 0xffffffff || size > available ? available : size
      if (fmt) break
      offset = body + dataSize + (dataSize & 1)
      continue
    }
    offset = body + size + (size & 1)
  }
  if (!fmt) throw new AudioToolError('This WAV file is damaged: it has no format block.')
  if (dataStart < 0) throw new AudioToolError('This WAV file has no audio data.')
  const { code, channels: channelCount, sampleRate, bitsPerSample } = fmt
  if (!channelCount || !sampleRate) throw new AudioToolError('This WAV file is damaged: it gives no channels or sample rate.')

  const pcmOk = code === WAVE_FORMAT.PCM && bitsPerSample >= 1 && bitsPerSample <= 32
  const floatOk = code === WAVE_FORMAT.FLOAT && (bitsPerSample === 32 || bitsPerSample === 64)
  const lawOk = (code === WAVE_FORMAT.ALAW || code === WAVE_FORMAT.MULAW) && bitsPerSample === 8
  if (!pcmOk && !floatOk && !lawOk) {
    const { label } = describeWavFormat(code, bitsPerSample)
    throw new AudioToolError(`This WAV file uses an encoding this tool cannot read (${label}, ${bitsPerSample}-bit).`)
  }

  const bytesPerSample = Math.ceil(bitsPerSample / 8)
  const frameSize = fmt.blockAlign >= channelCount * bytesPerSample ? fmt.blockAlign : channelCount * bytesPerSample
  const frames = Math.floor(dataSize / frameSize)
  if (frames * channelCount > maxSamples) throw tooLongError(frames / sampleRate)
  const channels = Array.from({ length: channelCount }, () => new Float32Array(frames))

  for (let c = 0; c < channelCount; c++) {
    const out = channels[c]
    let p = dataStart + c * bytesPerSample
    if (code === WAVE_FORMAT.FLOAT) {
      for (let i = 0; i < frames; i++, p += frameSize) {
        const v = bitsPerSample === 32 ? view.getFloat32(p, true) : view.getFloat64(p, true)
        out[i] = Number.isFinite(v) ? v : 0
      }
    } else if (code === WAVE_FORMAT.ALAW || code === WAVE_FORMAT.MULAW) {
      const decode = code === WAVE_FORMAT.ALAW ? alawToLinear : mulawToLinear
      for (let i = 0; i < frames; i++, p += frameSize) out[i] = decode(bytes[p]) / 32768
    } else if (bytesPerSample === 1) {
      for (let i = 0; i < frames; i++, p += frameSize) out[i] = (bytes[p] - 128) / 128
    } else if (bytesPerSample === 2) {
      for (let i = 0; i < frames; i++, p += frameSize) out[i] = view.getInt16(p, true) / 32768
    } else if (bytesPerSample === 3) {
      for (let i = 0; i < frames; i++, p += frameSize) {
        let v = bytes[p] | (bytes[p + 1] << 8) | (bytes[p + 2] << 16)
        if (v & 0x800000) v -= 0x1000000
        out[i] = v / 8388608
      }
    } else {
      for (let i = 0; i < frames; i++, p += frameSize) out[i] = view.getInt32(p, true) / 2147483648
    }
  }

  const bitDepth = fmt.validBits && fmt.validBits <= bitsPerSample ? fmt.validBits : bitsPerSample
  const { codec, label } = describeWavFormat(code, bitDepth)
  return { sampleRate, channels, bitDepth, formatCode: code, codec, codecLabel: label, frames }
}

/** A reader over plain Float32 channel arrays (see the header comment). */
export function arrayReader(channels, sampleRate) {
  return {
    sampleRate,
    numberOfChannels: channels.length,
    length: channels.length ? channels[0].length : 0,
    read: (start, count) => channels.map(channel => channel.subarray(start, start + count)),
  }
}

function normaliseDepth(bitDepth) {
  const depth = Number(bitDepth) || 16
  if (!WAV_BIT_DEPTHS.includes(depth)) throw new AudioToolError(`WAV files can be saved as 16-bit, 24-bit or 32-bit float, not ${bitDepth}-bit.`)
  return depth
}

/** Size in bytes of the WAV file writeWav() makes. */
export function wavByteLength(frames, numberOfChannels, bitDepth = 16) {
  const depth = normaliseDepth(bitDepth)
  const dataSize = frames * numberOfChannels * (depth / 8)
  const header = depth === 32 ? 58 : 44
  return header + dataSize + (dataSize & 1)
}

const WAV_CHUNK = 65536

/**
 * Writes a WAV file from a reader. Integer formats clamp samples to the range
 * −1…1; `clipped` counts the samples that were beyond it.
 * Returns { bytes: Uint8Array, clipped }.
 */
export function writeWav(reader, { bitDepth = 16 } = {}) {
  const { bytes, frames, writeChunk } = prepareWav(reader, bitDepth)
  let clipped = 0
  for (let start = 0; start < frames; start += WAV_CHUNK) clipped += writeChunk(start, Math.min(WAV_CHUNK, frames - start))
  return { bytes, clipped }
}

/**
 * writeWav() for long audio: gives the page a moment between pieces, reports
 * progress(fraction) and stops when `signal` is aborted.
 */
export async function writeWavAsync(reader, { bitDepth = 16, signal, progress } = {}) {
  const { bytes, frames, writeChunk } = prepareWav(reader, bitDepth)
  const pacer = createPacer(signal)
  let clipped = 0
  for (let start = 0; start < frames; start += WAV_CHUNK) {
    clipped += writeChunk(start, Math.min(WAV_CHUNK, frames - start))
    progress?.(Math.min(1, (start + WAV_CHUNK) / frames))
    await pacer.tick()
  }
  return { bytes, clipped }
}

/**
 * Allocates a WAV file for a reader, writes its header and returns writeChunk(start, count),
 * which converts that many frames and returns how many samples had to be clipped.
 */
function prepareWav(reader, bitDepth) {
  const depth = normaliseDepth(bitDepth)
  const channelCount = reader.numberOfChannels
  const frames = reader.length
  if (!channelCount) throw new AudioToolError('There is no audio to save.')
  const bytesPerSample = depth / 8
  const blockAlign = channelCount * bytesPerSample
  const dataSize = frames * blockAlign
  const total = wavByteLength(frames, channelCount, depth)
  if (total > 0xfffffff0) throw new AudioToolError('The result is too large for a WAV file (over 4 GB). Try a shorter selection or a smaller format.')
  let bytes
  try {
    bytes = new Uint8Array(total)
  } catch {
    const mb = Math.round(total / 1024 / 1024)
    throw new AudioToolError(`This browser does not have enough memory for a ${mb.toLocaleString('en-US')} MB WAV file. Choose M4A or Opus, which are much smaller, or make it shorter.`)
  }
  const view = new DataView(bytes.buffer)
  const text = (offset, value) => { for (let i = 0; i < value.length; i++) bytes[offset + i] = value.charCodeAt(i) }

  text(0, 'RIFF')
  view.setUint32(4, total - 8, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  let offset
  if (depth === 32) {
    view.setUint32(16, 18, true)
    view.setUint16(20, WAVE_FORMAT.FLOAT, true)
    offset = 38
  } else {
    view.setUint32(16, 16, true)
    view.setUint16(20, WAVE_FORMAT.PCM, true)
    offset = 36
  }
  view.setUint16(22, channelCount, true)
  view.setUint32(24, reader.sampleRate, true)
  view.setUint32(28, reader.sampleRate * blockAlign, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, depth, true)
  if (depth === 32) {
    view.setUint16(36, 0, true) // cbSize
    text(offset, 'fact')
    view.setUint32(offset + 4, 4, true)
    view.setUint32(offset + 8, frames, true)
    offset += 12
  }
  text(offset, 'data')
  view.setUint32(offset + 4, dataSize, true)
  const dataStart = offset + 8

  function writeChunk(start, count) {
    let clipped = 0
    const block = reader.read(start, count)
    for (let c = 0; c < channelCount; c++) {
      const src = block[c]
      let p = dataStart + start * blockAlign + c * bytesPerSample
      if (depth === 32) {
        for (let i = 0; i < count; i++, p += blockAlign) {
          const v = src[i]
          view.setFloat32(p, Number.isFinite(v) ? v : 0, true)
        }
      } else if (depth === 16) {
        for (let i = 0; i < count; i++, p += blockAlign) {
          let v = src[i]
          if (!(v >= -1 && v <= 1)) { if (v > 1 || v < -1) clipped++; v = v > 1 ? 1 : v < -1 ? -1 : 0 }
          let s = Math.round(v * 32768)
          if (s > 32767) s = 32767
          view.setInt16(p, s, true)
        }
      } else {
        for (let i = 0; i < count; i++, p += blockAlign) {
          let v = src[i]
          if (!(v >= -1 && v <= 1)) { if (v > 1 || v < -1) clipped++; v = v > 1 ? 1 : v < -1 ? -1 : 0 }
          let s = Math.round(v * 8388608)
          if (s > 8388607) s = 8388607
          bytes[p] = s & 0xff
          bytes[p + 1] = (s >> 8) & 0xff
          bytes[p + 2] = (s >> 16) & 0xff
        }
      }
    }
    return clipped
  }
  return { bytes, frames, writeChunk }
}

/** Float32 channels to WAV bytes (16-bit unless bitDepth says 24 or 32 for float). */
export function encodeWav(channels, sampleRate, { bitDepth = 16 } = {}) {
  return writeWav(arrayReader(channels, sampleRate), { bitDepth }).bytes
}
