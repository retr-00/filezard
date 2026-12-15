// File-tool generators (FileTool shell with files: false): DTMF keypad tones and
// binaural beats. They make audio files from options alone; the page plays them inline.
import { formatBytes, numberOption } from '../util.js'
import { formatDuration, formatRate } from './media-audio-common.js'
import { writeWav, arrayReader } from './media-audio-wav.js'
import { parseDialString, dtmfPlan, renderDtmf, binauralReader, binauralFrequencies, NOISE_CHOICES } from './media-audio-synth.js'
import { OUTPUT_OPTIONS, encodeAudio, encoderProblem, describeOutput, errorResult } from './media-audio-io.js'

// ── DTMF ────────────────────────────────────────────────────────────────

const MAX_KEYS = 500
const MAX_DTMF_SECONDS = 600 // 10 minutes: at most 28.8 million samples at 48 kHz

export const DTMF_RATES = [
  { value: '8000', label: '8,000 Hz (telephone systems)' },
  { value: '16000', label: '16,000 Hz' },
  { value: '44100', label: '44,100 Hz' },
  { value: '48000', label: '48,000 Hz' },
]

/** File name from the keys: "dtmf-5550123.wav" (* and # are left out of names). */
export function dtmfFileName(keys) {
  const safe = keys.filter(k => /[0-9A-D]/.test(k)).join('').slice(0, 24)
  return `dtmf-${safe || 'tones'}.wav`
}

export const dtmfGenerator = {
  files: false,
  actionLabel: 'Make tones',
  options: [
    {
      key: 'digits', label: 'Keys to dial', type: 'text', default: '1234567890*#', placeholder: '555 0123', wide: true,
      help: 'Digits 0–9, * and #, and the letters A to D. A comma adds a pause; spaces, dashes and brackets are skipped.',
    },
    { key: 'toneMs', label: 'Tone length', type: 'number', default: 100, min: 40, max: 2000, step: 10, unit: 'ms' },
    { key: 'gapMs', label: 'Silence between tones', type: 'number', default: 100, min: 40, max: 2000, step: 10, unit: 'ms' },
    { key: 'pauseMs', label: 'Pause for each comma', type: 'number', default: 1000, min: 100, max: 10000, step: 100, unit: 'ms' },
    { key: 'level', label: 'Level', type: 'number', default: -6, min: -40, max: -1, step: 1, unit: 'dB', help: 'Peak level of each tone pair.' },
    { key: 'sampleRate', label: 'Sample rate', type: 'select', default: '8000', choices: DTMF_RATES },
  ],
  notes: [
    'Each key is two sine tones played together, the frequencies used by telephone keypads (ITU-T Q.23). Tones of at least 40 ms with 40 ms gaps are long enough for phone systems to recognise.',
    'Saved as a 16-bit mono WAV file, made on this device.',
  ],
  async run(_files, options) {
    const { keys, invalid } = parseDialString(options.digits)
    if (invalid.length) return { error: `These characters are not telephone keys: ${invalid.join(' ')}. Use 0–9, *, #, A–D and commas for pauses.` }
    const tones = keys.filter(k => k !== ',')
    if (!tones.length) return { error: 'Type at least one key to dial, such as 0–9, * or #.' }
    if (keys.length > MAX_KEYS) return { error: `That is ${keys.length} keys and pauses; up to ${MAX_KEYS} can be made at once.` }
    const plan = dtmfPlan(keys, {
      toneMs: numberOption(options.toneMs, 100, 40, 2000),
      gapMs: numberOption(options.gapMs, 100, 40, 2000),
      pauseMs: numberOption(options.pauseMs, 1000, 100, 10000),
    })
    if (plan.duration > MAX_DTMF_SECONDS) {
      return { error: `These tones would last ${formatDuration(plan.duration, 0)}; up to ${MAX_DTMF_SECONDS / 60} minutes can be made at once. Use fewer keys, shorter tones or shorter pauses.` }
    }
    const sampleRate = Number(options.sampleRate) || 8000
    const samples = renderDtmf(plan, sampleRate, { levelDb: numberOption(options.level, -6, -40, -1) })
    const { bytes } = writeWav(arrayReader([samples], sampleRate), { bitDepth: 16 })
    return {
      outputs: [{ name: dtmfFileName(keys), data: bytes, type: 'audio/wav' }],
      stats: [
        { label: 'Keys', value: String(tones.length) },
        { label: 'Length', value: formatDuration(plan.duration, 2) },
        { label: 'Sample rate', value: formatRate(sampleRate) },
        { label: 'File size', value: formatBytes(bytes.length) },
      ],
      table: {
        columns: ['Key', 'Low tone', 'High tone', 'Starts at'],
        rows: plan.tones.map(t => [t.key, `${t.low} Hz`, `${t.high} Hz`, `${t.start.toFixed(2)} s`]),
      },
    }
  },
}

// ── Binaural beats ──────────────────────────────────────────────────────

export const binauralBeats = {
  files: false,
  actionLabel: 'Make binaural beats',
  options: [
    {
      key: 'beat', label: 'Beat frequency', type: 'number', default: 10, min: 0.5, max: 40, step: 0.5, unit: 'Hz',
      help: 'The difference between the two ears. Ranges are often called delta (under 4 Hz), theta (4–8), alpha (8–13), beta (13–30) and gamma (over 30).',
    },
    {
      key: 'carrier', label: 'Base tone', type: 'number', default: 200, min: 40, max: 1000, step: 1, unit: 'Hz',
      help: 'The beat is easiest to hear with a base tone between about 100 and 500 Hz.',
    },
    { key: 'minutes', label: 'Length', type: 'number', default: 5, min: 0.5, max: 60, step: 0.5, unit: 'min' },
    { key: 'noise', label: 'Background noise', type: 'select', default: 'none', choices: NOISE_CHOICES },
    {
      key: 'noiseLevel', label: 'Noise level', type: 'number', default: -24, min: -50, max: -10, step: 1, unit: 'dB',
      show: values => values.noise && values.noise !== 'none',
    },
    { key: 'fade', label: 'Fade in and out', type: 'number', default: 10, min: 0, max: 120, step: 1, unit: 's' },
    { key: 'level', label: 'Tone level', type: 'number', default: -12, min: -40, max: -3, step: 1, unit: 'dB' },
    ...OUTPUT_OPTIONS,
  ],
  notes: [
    'Listen with headphones: each ear gets a slightly different tone, and the beat is the difference you hear between them.',
    'Claims about what binaural beats do for sleep, focus or mood are not well established; this tool only makes the sound. Keep the volume low.',
    'WAV files take about 10 MB a minute; M4A and Opus are much smaller.',
  ],
  async run(_files, options, { signal, progress } = {}) {
    const problem = await encoderProblem(options)
    if (problem) return { error: problem }
    const beat = numberOption(options.beat, 10, 0.5, 40)
    const carrier = numberOption(options.carrier, 200, 40, 1000)
    if (carrier - beat / 2 <= 20) return { error: 'The base tone is too low for this beat: each ear needs a tone above 20 Hz. Raise the base tone.' }
    const minutes = numberOption(options.minutes, 5, 0.5, 60)
    // Opus and AAC files are made at 48 kHz directly, so nothing needs resampling.
    const sampleRate = options.format === 'm4a' || options.format === 'opus' ? 48000 : 44100
    const reader = binauralReader({
      sampleRate, seconds: minutes * 60, carrier, beat,
      levelDb: numberOption(options.level, -12, -40, -3),
      noise: options.noise, noiseDb: numberOption(options.noiseLevel, -24, -50, -10),
      fade: numberOption(options.fade, 10, 0, 120),
    })
    let encoded
    try {
      encoded = await encodeAudio(reader, { ...options, bitDepth: options.bitDepth === 'auto' ? '16' : options.bitDepth }, { signal, progress })
    } catch (error) {
      return errorResult(error, 'The file could not be made, probably because it needs more memory than this browser allows. Make it shorter, or choose M4A or Opus.')
    }
    const { left, right } = binauralFrequencies(carrier, beat)
    const notes = [encoded.note, encoded.clipped ? 'Some peaks were clipped; lower the tone or noise level.' : ''].filter(Boolean)
    return {
      outputs: [{ name: `binaural-${beat}hz-${carrier}hz.${encoded.ext}`, data: encoded.data, type: encoded.type }],
      stats: [
        { label: 'Left ear', value: `${Number(left.toFixed(2))} Hz` },
        { label: 'Right ear', value: `${Number(right.toFixed(2))} Hz` },
        { label: 'Beat', value: `${beat} Hz` },
        { label: 'Length', value: formatDuration(minutes * 60, 0) },
        { label: 'Saved as', value: describeOutput(encoded) },
        { label: 'File size', value: formatBytes(encoded.data.length) },
      ],
      note: notes.join(' ') || undefined,
    }
  },
}
