// Sound for Video Speed. Both classes take audio in pieces (one Float32Array per channel,
// any length) and return what is ready, so a long video's sound never has to be held in
// memory at once. DOM-free and tested in Node with sine waves.
//
//   SpeedResampler  plays the sound faster or slower like a tape: pitch goes up or down.
//   TimeStretcher   keeps the pitch (WSOLA: waveform-similarity overlap-add). Short windows
//                   of the input are laid down at a new spacing, each one shifted by up to
//                   a few milliseconds to where its waveform best continues the last one,
//                   then cross-faded with a Hann window.

function appendPlanes(buffers, planes) {
  return buffers.map((buf, c) => {
    const add = planes[c] || new Float32Array(planes[0].length)
    const next = new Float32Array(buf.length + add.length)
    next.set(buf)
    next.set(add, buf.length)
    return next
  })
}

export class SpeedResampler {
  constructor(channels, speed) {
    this.channels = channels
    this.speed = speed
    this.position = 0 // next output sample, as a position in input samples since the start
    this.base = 0 // input index of buffers[c][0]
    this.buffers = Array.from({ length: channels }, () => new Float32Array(0))
  }

  push(planes) {
    this.buffers = appendPlanes(this.buffers, planes)
    const available = this.base + this.buffers[0].length
    const count = Math.max(0, Math.ceil((available - 1 - this.position) / this.speed))
    const out = Array.from({ length: this.channels }, () => new Float32Array(count))
    for (let k = 0; k < count; k++) {
      const p = this.position + k * this.speed
      const i = Math.floor(p)
      const frac = p - i
      const j = i - this.base
      for (let c = 0; c < this.channels; c++) {
        const b = this.buffers[c]
        out[c][k] = b[j] * (1 - frac) + b[j + 1] * frac
      }
    }
    this.position += count * this.speed
    const drop = Math.max(0, Math.floor(this.position) - this.base)
    if (drop > 0) {
      this.buffers = this.buffers.map(b => b.slice(drop))
      this.base += drop
    }
    return out
  }
}

export class TimeStretcher {
  /**
   * @param channels number of channels
   * @param sampleRate in hertz (sets the window and search sizes)
   * @param speed 2 plays twice as fast, 0.5 half as fast
   */
  constructor(channels, sampleRate, speed) {
    this.channels = channels
    this.speed = speed
    const frame = Math.max(64, 2 * Math.round(sampleRate * 0.02)) // 40 ms windows
    this.frame = frame
    this.hop = frame / 2 // output spacing: 50% overlap
    this.analysisHop = this.hop * speed
    this.search = Math.max(4, Math.round(sampleRate * 0.012)) // look up to 12 ms either way
    this.window = Float32Array.from({ length: frame }, (_, n) => 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / frame))
    this.buffers = Array.from({ length: channels }, () => new Float32Array(0))
    this.mono = new Float32Array(0)
    this.base = 0
    this.index = 0 // frames written
    this.previous = null // input position of the last frame laid down
    this.overlap = Array.from({ length: channels }, () => new Float32Array(frame))
  }

  push(planes) {
    this.buffers = appendPlanes(this.buffers, planes)
    const mono = new Float32Array(planes[0].length)
    for (let c = 0; c < this.channels; c++) {
      const p = planes[c] || planes[0]
      for (let i = 0; i < mono.length; i++) mono[i] += p[i]
    }
    const merged = new Float32Array(this.mono.length + mono.length)
    merged.set(this.mono)
    merged.set(mono, this.mono.length)
    this.mono = merged

    const chunks = []
    const end = this.base + this.buffers[0].length
    for (;;) {
      const nominal = Math.round(this.index * this.analysisHop)
      const needed = this.index === 0 ? this.frame : Math.max(nominal + this.search + this.frame, this.previous + this.hop + this.hop)
      if (needed > end) break
      const position = this.index === 0 ? 0 : this.bestPosition(nominal)
      chunks.push(this.layDown(position))
      this.previous = position
      this.index++
    }
    this.trim()
    return this.join(chunks)
  }

  /** What is still in the overlap buffer: the last half window, faded out. */
  flush() {
    const out = this.overlap.map(o => o.slice(0, this.hop))
    this.overlap = this.overlap.map(() => new Float32Array(this.frame))
    return out
  }

  /** The start within ±search of `nominal` whose waveform best continues the last frame. */
  bestPosition(nominal) {
    const target = this.previous + this.hop - this.base
    const m = this.mono
    const length = this.hop
    const lo = Math.max(this.base, nominal - this.search) - this.base
    const hi = nominal + this.search - this.base
    const score = (start, step) => {
      let sum = 0
      for (let n = 0; n < length; n += step) sum += m[target + n] * m[start + n]
      return sum
    }
    // Coarse search every 4 samples, then the neighbours of the best one. Offsets are tried
    // nearest first and only a strictly better score wins, so ties (a pure tone repeats
    // every period) keep the shift small, and normal speed passes the sound through.
    const centre = Math.min(hi, Math.max(lo, nominal - this.base))
    const nearestFirst = function* (from, radius, step) {
      yield from
      for (let d = step; d <= radius; d += step) { yield from + d; yield from - d }
    }
    let best = centre
    let bestScore = -Infinity
    for (const s of nearestFirst(centre, this.search, 4)) {
      if (s < lo || s > hi) continue
      const v = score(s, 4)
      if (v > bestScore) { bestScore = v; best = s }
    }
    const coarse = best
    bestScore = -Infinity
    for (const s of nearestFirst(coarse, 3, 1)) {
      if (s < lo || s > hi) continue
      const v = score(s, 1)
      if (v > bestScore) { bestScore = v; best = s }
    }
    return best + this.base
  }

  layDown(position) {
    const start = position - this.base
    const out = []
    for (let c = 0; c < this.channels; c++) {
      const o = this.overlap[c]
      const b = this.buffers[c]
      for (let n = 0; n < this.frame; n++) {
        // The very first half window has nothing to cross-fade with, so it is not faded in.
        const w = this.index === 0 && n < this.hop ? 1 : this.window[n]
        o[n] += b[start + n] * w
      }
      out.push(o.slice(0, this.hop))
      o.copyWithin(0, this.hop)
      o.fill(0, this.frame - this.hop)
    }
    return out
  }

  trim() {
    const nextNominal = Math.round(this.index * this.analysisHop)
    const keepFrom = Math.min(nextNominal - this.search, this.previous === null ? 0 : this.previous + this.hop)
    const drop = Math.max(0, keepFrom - this.base)
    if (drop > 0) {
      this.buffers = this.buffers.map(b => b.slice(drop))
      this.mono = this.mono.slice(drop)
      this.base += drop
    }
  }

  join(chunks) {
    const total = chunks.length * this.hop
    return Array.from({ length: this.channels }, (_, c) => {
      const out = new Float32Array(total)
      chunks.forEach((chunk, i) => out.set(chunk[c], i * this.hop))
      return out
    })
  }
}
