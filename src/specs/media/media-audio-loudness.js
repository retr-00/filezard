// Loudness in LUFS as defined by ITU-R BS.1770-4 (and used by EBU R 128):
// K-weighting (a high shelf and a high-pass filter), mean square over 400 ms
// blocks that overlap by 75%, an absolute gate at −70 LUFS and a relative gate
// 10 LU below the level of the blocks that pass the first gate. DOM-free.

/**
 * K-weighting filters for any sample rate, as biquads { b: [b0, b1, b2], a: [1, a1, a2] }.
 * The standard lists coefficients for 48 kHz only; these are derived from the analogue
 * shapes of its two filters, and reproduce the 48 kHz table.
 */
export function kWeighting(sampleRate) {
  let f0 = 1681.974450955533
  const gainDb = 3.999843853973347
  let q = 0.7071752369554196
  let k = Math.tan((Math.PI * f0) / sampleRate)
  const vh = 10 ** (gainDb / 20)
  const vb = vh ** 0.4996667741545416
  let a0 = 1 + k / q + k * k
  const shelf = {
    b: [(vh + (vb * k) / q + k * k) / a0, (2 * (k * k - vh)) / a0, (vh - (vb * k) / q + k * k) / a0],
    a: [1, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0],
  }
  f0 = 38.13547087602444
  q = 0.5003270373238773
  k = Math.tan((Math.PI * f0) / sampleRate)
  a0 = 1 + k / q + k * k
  const highpass = { b: [1, -2, 1], a: [1, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0] }
  return { shelf, highpass }
}

/** Channel weights: 1 for front channels, 1.41 for surrounds, 0 for LFE (5.1 order L R C LFE Ls Rs). */
export function channelWeights(count) {
  if (count === 6) return [1, 1, 1, 0, 1.41, 1.41]
  if (count === 5) return [1, 1, 1, 1.41, 1.41]
  return Array(count).fill(1)
}

const toLufs = meanSquare => (meanSquare > 0 ? -0.691 + 10 * Math.log10(meanSquare) : -Infinity)

/**
 * Integrated loudness of the channels.
 * Returns { integrated, momentaryMax, blocks } where integrated is in LUFS,
 * -Infinity when everything is below the −70 LUFS gate, or null when the audio is
 * shorter than one 400 ms block; momentaryMax is the loudest 400 ms block.
 */
export function measureLoudness(channels, sampleRate) {
  const n = channels.length ? channels[0].length : 0
  const step = Math.round(0.1 * sampleRate)
  const blockLength = 4 * step
  if (n < blockLength || !step) return { integrated: null, momentaryMax: null, blocks: 0 }
  const subCount = Math.floor(n / step)
  const weights = channelWeights(channels.length)
  const { shelf, highpass } = kWeighting(sampleRate)
  // Weighted sum of squares of the K-filtered signal in each 100 ms step.
  const sub = new Float64Array(subCount)
  for (let c = 0; c < channels.length; c++) {
    const weight = weights[c]
    if (!weight) continue
    const x = channels[c]
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0 // shelf state
    let z1 = 0, z2 = 0, w1 = 0, w2 = 0 // high-pass state
    const [sb0, sb1, sb2] = shelf.b
    const [, sa1, sa2] = shelf.a
    const [hb0, hb1, hb2] = highpass.b
    const [, ha1, ha2] = highpass.a
    const end = subCount * step
    for (let k = 0, i = 0; k < subCount; k++) {
      let sum = 0
      for (const stop = Math.min(end, i + step); i < stop; i++) {
        const xi = x[i]
        const y = sb0 * xi + sb1 * x1 + sb2 * x2 - sa1 * y1 - sa2 * y2
        x2 = x1; x1 = xi; y2 = y1; y1 = y
        const w = hb0 * y + hb1 * z1 + hb2 * z2 - ha1 * w1 - ha2 * w2
        z2 = z1; z1 = y; w2 = w1; w1 = w
        sum += w * w
      }
      sub[k] += weight * sum
    }
  }
  const blockCount = subCount - 3
  const energy = new Float64Array(blockCount)
  let momentary = 0
  for (let j = 0; j < blockCount; j++) {
    energy[j] = (sub[j] + sub[j + 1] + sub[j + 2] + sub[j + 3]) / blockLength
    if (energy[j] > momentary) momentary = energy[j]
  }
  const absoluteGate = 10 ** ((-70 + 0.691) / 10)
  let sum = 0
  let count = 0
  for (let j = 0; j < blockCount; j++) if (energy[j] > absoluteGate) { sum += energy[j]; count++ }
  if (!count) return { integrated: -Infinity, momentaryMax: toLufs(momentary), blocks: blockCount }
  const relativeGate = (sum / count) * 10 ** (-10 / 10)
  let gatedSum = 0
  let gated = 0
  for (let j = 0; j < blockCount; j++) {
    if (energy[j] > absoluteGate && energy[j] > relativeGate) { gatedSum += energy[j]; gated++ }
  }
  return { integrated: toLufs(gatedSum / gated), momentaryMax: toLufs(momentary), blocks: blockCount }
}

/** "−16.0 LUFS", "too quiet", "too short". */
export function formatLufs(value) {
  if (value === null || value === undefined) return 'too short to measure'
  if (value === -Infinity) return 'too quiet to measure'
  const text = value.toFixed(1)
  return `${text === '-0.0' ? '0.0' : text} LUFS`
}
