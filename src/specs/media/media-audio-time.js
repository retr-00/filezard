// File-tool specs (FileTool shell) that change speed, tempo or pitch.
//   speed: faster or slower, with or without keeping the pitch
//   tempo: a new tempo (as a percentage or from one BPM to another), pitch kept
//   pitch: up or down in semitones and cents, length kept
import { numberOption } from '../util.js'
import { formatDuration, resultTooLongError } from './media-audio-common.js'
import { changeSpeed } from './media-audio-resample.js'
import { timeStretch, pitchShift } from './media-audio-stretch.js'
import { AUDIO_ACCEPT, OUTPUT_OPTIONS, MAX_SAMPLES, processAudioFiles, durationChange } from './media-audio-io.js'
import { AUDIO_NOTES } from './media-audio-edit.js'

const base = { accept: AUDIO_ACCEPT, multiple: true, dropLabel: 'Drop audio files here' }

const STRETCH_NOTE = 'Keeping the pitch works best on speech and solo instruments; big changes to full songs can sound a little phasey or echoey.'

/** "1.5×", "0.75×" */
const times = x => `${Number(x.toFixed(3))}×`

const lengthOf = audio => audio.channels[0].length / audio.sampleRate

/**
 * Slowing down makes the result longer (up to 4 times). Returns a plain error when it would
 * be longer than the tools can hold, checked before any memory is spent; else ''.
 */
export function resultTooLong(audio, speed) {
  const frames = Math.round(audio.channels[0].length / speed)
  return frames * audio.channels.length > MAX_SAMPLES ? resultTooLongError(frames / audio.sampleRate).message : ''
}

// ── Speed ───────────────────────────────────────────────────────────────

export async function speedUp(audio, options, { signal, progress } = {}) {
  const speed = numberOption(options.speed, 1.5, 0.25, 4)
  const keepPitch = options.keepPitch !== false
  const tooLong = resultTooLong(audio, speed)
  if (tooLong) return { error: tooLong }
  const channels = keepPitch
    ? await timeStretch(audio.channels, audio.sampleRate, speed, { signal, progress })
    : await changeSpeed(audio.channels, speed, { signal, progress })
  const result = { sampleRate: audio.sampleRate, channels }
  const notes = []
  if (keepPitch && (speed < 0.5 || speed > 2)) notes.push(STRETCH_NOTE)
  return {
    audio: result,
    suffix: `${Number(speed.toFixed(3))}x`,
    stats: [
      { label: 'Speed', value: `${times(speed)}${keepPitch ? ', pitch kept' : ', pitch changed'}` },
      { label: 'Length', value: durationChange(audio.duration, lengthOf(result)) },
    ],
    row: [times(speed), formatDuration(lengthOf(result))],
    note: notes.join(' '),
  }
}

export const audioSpeed = {
  ...base,
  actionLabel: 'Change speed',
  options: [
    {
      key: 'speed', label: 'Speed', type: 'number', default: 1.5, min: 0.25, max: 4, step: 0.05, unit: '×',
      help: '2 plays twice as fast, 0.5 at half speed.',
    },
    {
      key: 'keepPitch', label: 'Keep the original pitch', type: 'toggle', default: true,
      help: 'On: voices sound natural at the new speed. Off: the pitch rises and falls with the speed, like a record played too fast or slow.',
    },
    ...OUTPUT_OPTIONS,
  ],
  notes: [...AUDIO_NOTES, STRETCH_NOTE],
  run: (files, options, context) => processAudioFiles(files, options, context, speedUp, { columns: ['Speed', 'New length'] }),
}

// ── Tempo ───────────────────────────────────────────────────────────────

export const TEMPO_MODES = [
  { value: 'percent', label: 'By a percentage' },
  { value: 'bpm', label: 'From one BPM to another' },
]

/** The tempo factor the options ask for (1.2 = 20% faster). */
export function tempoFactor(options) {
  if (options.mode === 'bpm') {
    const from = numberOption(options.fromBpm, 120, 20, 400)
    const to = numberOption(options.toBpm, 128, 20, 400)
    return to / from
  }
  return numberOption(options.percent, 120, 25, 400) / 100
}

export async function changeTempo(audio, options, { signal, progress } = {}) {
  const factor = tempoFactor(options)
  if (Math.abs(factor - 1) < 1e-9) return { error: 'The new tempo is the same as the old one, so there is nothing to change.' }
  const tooLong = resultTooLong(audio, factor)
  if (tooLong) return { error: tooLong }
  const channels = await timeStretch(audio.channels, audio.sampleRate, factor, { signal, progress })
  const result = { sampleRate: audio.sampleRate, channels }
  const label = options.mode === 'bpm'
    ? `${numberOption(options.fromBpm, 120, 20, 400)} → ${numberOption(options.toBpm, 128, 20, 400)} BPM`
    : `${Number((factor * 100).toFixed(1))}%`
  return {
    audio: result,
    suffix: options.mode === 'bpm' ? `${numberOption(options.toBpm, 128, 20, 400)}bpm` : `tempo-${Number((factor * 100).toFixed(1))}`,
    stats: [
      { label: 'Tempo', value: `${label} (${times(factor)})` },
      { label: 'Length', value: durationChange(audio.duration, lengthOf(result)) },
      { label: 'Pitch', value: 'Unchanged' },
    ],
    row: [label, formatDuration(lengthOf(result))],
    note: factor < 0.5 || factor > 2 ? STRETCH_NOTE : '',
  }
}

export const audioTempo = {
  ...base,
  actionLabel: 'Change tempo',
  options: [
    { key: 'mode', label: 'Set the new tempo', type: 'select', default: 'percent', choices: TEMPO_MODES },
    {
      key: 'percent', label: 'New tempo', type: 'number', default: 120, min: 25, max: 400, step: 1, unit: '%',
      help: '100% is the original tempo; 120% is a fifth faster, 80% a fifth slower.',
      show: values => values.mode !== 'bpm',
    },
    { key: 'fromBpm', label: 'Original tempo', type: 'number', default: 120, min: 20, max: 400, step: 0.1, unit: 'BPM', show: values => values.mode === 'bpm' },
    { key: 'toBpm', label: 'New tempo', type: 'number', default: 128, min: 20, max: 400, step: 0.1, unit: 'BPM', show: values => values.mode === 'bpm' },
    ...OUTPUT_OPTIONS,
  ],
  notes: [...AUDIO_NOTES, 'The tempo is not detected for you: enter the original BPM if you know it, or use a percentage.', STRETCH_NOTE],
  run: (files, options, context) => processAudioFiles(files, options, context, changeTempo, { columns: ['Tempo', 'New length'] }),
}

// ── Pitch ───────────────────────────────────────────────────────────────

/** "+2 semitones", "-1 semitone 30 cents", "+50 cents" */
export function describeShift(semitones, cents) {
  const total = semitones * 100 + cents
  if (!total) return 'none'
  const sign = total > 0 ? '+' : '-'
  const abs = Math.abs(total)
  const whole = Math.floor(abs / 100)
  const rest = Math.round(abs - whole * 100)
  const parts = []
  if (whole) parts.push(`${whole} semitone${whole === 1 ? '' : 's'}`)
  if (rest) parts.push(`${rest} cent${rest === 1 ? '' : 's'}`)
  return `${sign}${parts.join(' ')}`
}

export async function shiftPitch(audio, options, { signal, progress } = {}) {
  const semitones = numberOption(options.semitones, 2, -24, 24)
  const cents = numberOption(options.cents, 0, -100, 100)
  const shift = semitones + cents / 100
  if (!shift) return { error: 'Choose a pitch change other than zero.' }
  const channels = await pitchShift(audio.channels, audio.sampleRate, shift, { signal, progress })
  const text = describeShift(semitones, cents)
  return {
    audio: { sampleRate: audio.sampleRate, channels },
    suffix: `pitch${shift > 0 ? '+' : ''}${Number(shift.toFixed(2))}`,
    stats: [
      { label: 'Pitch change', value: text },
      { label: 'Frequency ratio', value: times(2 ** (shift / 12)) },
      { label: 'Length', value: `${formatDuration(audio.duration)} (unchanged)` },
    ],
    row: [text],
    note: Math.abs(shift) > 7 ? STRETCH_NOTE : '',
  }
}

export const audioPitch = {
  ...base,
  actionLabel: 'Change pitch',
  options: [
    {
      key: 'semitones', label: 'Semitones', type: 'number', default: 2, min: -24, max: 24, step: 1,
      help: '12 semitones is one octave. Positive is higher, negative is lower.',
    },
    { key: 'cents', label: 'Fine tune', type: 'number', default: 0, min: -100, max: 100, step: 1, unit: 'cents', help: '100 cents is one semitone.' },
    ...OUTPUT_OPTIONS,
  ],
  notes: [...AUDIO_NOTES, 'The length and tempo stay the same.', STRETCH_NOTE],
  run: (files, options, context) => processAudioFiles(files, options, context, shiftPitch, { columns: ['Pitch change'] }),
}
