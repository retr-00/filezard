// File-tool specs (FileTool shell) for simple audio edits: volume, fades, reverse,
// stereo to mono and silence removal. The work is in media-audio-dsp.js; reading
// and saving in media-audio-io.js. Each run() works in Node tests on WAV files.
import { numberOption } from '../util.js'
import { dbToGain, gainToDb, formatDb, formatDuration } from './media-audio-common.js'
import {
  peak, applyGain, applyFades, reverseChannels, mixdown, limitPeaks, removeSilence as cutSilence,
  correlation, FADE_CURVES,
} from './media-audio-dsp.js'
import { AUDIO_ACCEPT, OUTPUT_OPTIONS, processAudioFiles, durationChange, resolveBitDepth } from './media-audio-io.js'
import { measureLoudness, formatLufs } from './media-audio-loudness.js'

/** Notes shared by the audio file tools. */
export const AUDIO_NOTES = [
  'Opens MP3, WAV, M4A, AAC, OGG, Opus, FLAC and the sound track of video files, as far as your browser can play them.',
  'Files are processed on this device and never uploaded. Up to about 30 minutes of stereo audio (an hour of mono) can be processed at a time.',
]

const base = {
  accept: AUDIO_ACCEPT,
  multiple: true,
  dropLabel: 'Drop audio files here',
}

const peakText = channels => formatDb(gainToDb(peak(channels)))

// ── Volume ──────────────────────────────────────────────────────────────

const LIMIT_CEILING_DB = -1

export async function changeVolume(audio, options) {
  const gainDb = numberOption(options.gain, 6, -40, 40)
  const before = peakText(audio.channels)
  applyGain(audio.channels, dbToGain(gainDb))
  const notes = []
  if (options.limit && peak(audio.channels) > dbToGain(LIMIT_CEILING_DB)) {
    const { reductionDb, limitedSeconds } = limitPeaks(audio.channels, audio.sampleRate, { ceilingDb: LIMIT_CEILING_DB })
    if (reductionDb > 0.05) notes.push(`The limiter turned the loudest moments down by up to ${reductionDb.toFixed(1)} dB (about ${limitedSeconds.toFixed(1)} s in all) so they do not distort.`)
  } else if (!options.limit && peak(audio.channels) > 1 && !((options.format || 'wav') === 'wav' && resolveBitDepth(options.bitDepth, audio) === 32)) {
    notes.push('Some peaks are now above full scale and will be clipped (distorted). Turn on “Stop peaks from distorting”, use a smaller change, or save as 32-bit float WAV.')
  }
  const change = formatDb(gainDb, { sign: true })
  return {
    audio,
    suffix: gainDb > 0 ? 'louder' : gainDb < 0 ? 'quieter' : 'volume',
    stats: [
      { label: 'Change', value: change },
      { label: 'Peak before', value: before },
      { label: 'Peak after', value: peakText(audio.channels) },
    ],
    row: [change, peakText(audio.channels)],
    note: notes.join(' '),
  }
}

export const audioVolume = {
  ...base,
  actionLabel: 'Change volume',
  options: [
    {
      key: 'gain', label: 'Volume change', type: 'number', default: 6, min: -40, max: 40, step: 0.5, unit: 'dB',
      help: 'Positive makes it louder, negative quieter. +6 dB doubles the signal level; about +10 dB sounds twice as loud.',
    },
    {
      key: 'limit', label: 'Stop peaks from distorting', type: 'toggle', default: true,
      help: 'A limiter holds the loudest moments just under full scale (−1 dB) instead of letting them clip.',
    },
    ...OUTPUT_OPTIONS,
  ],
  notes: AUDIO_NOTES,
  run: (files, options, context) => processAudioFiles(files, options, context, changeVolume, { columns: ['Change', 'Peak after'] }),
}

// ── Fade in and out ─────────────────────────────────────────────────────

export async function fadeAudio(audio, options) {
  const fadeIn = numberOption(options.fadeIn, 3, 0, 600)
  const fadeOut = numberOption(options.fadeOut, 3, 0, 600)
  const used = applyFades(audio.channels, audio.sampleRate, { fadeIn, fadeOut, curve: options.curve })
  const inSec = used.fadeIn / audio.sampleRate
  const outSec = used.fadeOut / audio.sampleRate
  const shortened = Math.abs(inSec - fadeIn) > 1e-3 || Math.abs(outSec - fadeOut) > 1e-3
  return {
    audio,
    suffix: 'faded',
    stats: [
      { label: 'Fade in', value: `${inSec.toFixed(1)} s` },
      { label: 'Fade out', value: `${outSec.toFixed(1)} s` },
      { label: 'Length', value: formatDuration(audio.duration) },
    ],
    row: [`${inSec.toFixed(1)} s`, `${outSec.toFixed(1)} s`],
    note: shortened ? 'The fades were longer than the audio, so both were shortened in proportion.' : '',
  }
}

export const audioFade = {
  ...base,
  actionLabel: 'Apply fades',
  options: [
    { key: 'fadeIn', label: 'Fade in', type: 'number', default: 3, min: 0, max: 600, step: 0.5, unit: 's', help: '0 for no fade-in.' },
    { key: 'fadeOut', label: 'Fade out', type: 'number', default: 3, min: 0, max: 600, step: 0.5, unit: 's', help: '0 for no fade-out.' },
    {
      key: 'curve', label: 'Fade shape', type: 'select', default: 'linear', choices: FADE_CURVES,
      help: 'Exponential fades change the loudness evenly to the ear; S-curves start and end gently.',
    },
    ...OUTPUT_OPTIONS,
  ],
  notes: AUDIO_NOTES,
  run: (files, options, context) => processAudioFiles(files, options, context, fadeAudio, { columns: ['Fade in', 'Fade out'] }),
}

// ── Reverse ─────────────────────────────────────────────────────────────

export async function reverseAudioData(audio) {
  reverseChannels(audio.channels)
  return {
    audio,
    suffix: 'reversed',
    stats: [{ label: 'Length', value: formatDuration(audio.duration) }],
    row: [formatDuration(audio.duration)],
  }
}

export const reverseAudio = {
  ...base,
  actionLabel: 'Reverse',
  options: [...OUTPUT_OPTIONS],
  notes: AUDIO_NOTES,
  run: (files, options, context) => processAudioFiles(files, options, context, reverseAudioData, { columns: ['Length'] }),
}

// ── Stereo to mono ──────────────────────────────────────────────────────

export const MONO_MODES = [
  { value: 'mix', label: 'Mix both channels together' },
  { value: 'left', label: 'Keep the left channel only' },
  { value: 'right', label: 'Keep the right channel only' },
  { value: 'split', label: 'Save left and right as two mono files' },
]

export async function toMono(audio, options) {
  const { channels, sampleRate } = audio
  const mode = options.mode || 'mix'
  const out = list => ({ sampleRate, channels: list })
  if (channels.length === 1) {
    return {
      audio: out(channels), suffix: 'mono',
      stats: [{ label: 'Channels', value: 'Mono (unchanged)' }], row: ['already mono'],
      note: 'This file is already mono, so the sound is unchanged.',
    }
  }
  const notes = []
  if (mode === 'split') {
    return {
      parts: [{ audio: out([channels[0]]), suffix: 'left' }, { audio: out([channels[1]]), suffix: 'right' }],
      stats: [{ label: 'Channels', value: `${channels.length} → two mono files` }],
      row: ['left and right files'],
      note: channels.length > 2 ? `Only the first two of the ${channels.length} channels (front left and right) were saved.` : '',
    }
  }
  let mono
  if (mode === 'left') mono = channels[0]
  else if (mode === 'right') mono = channels[1]
  else {
    const r = correlation(channels[0], channels[1])
    if (r < -0.3) notes.push('The two channels are partly opposite in phase, so mixing them cancels some of the sound. Try keeping only the left or the right channel.')
    mono = mixdown(channels)
  }
  return {
    audio: out([mono]),
    suffix: 'mono',
    stats: [
      { label: 'Channels', value: `${channels.length} → 1` },
      { label: 'Peak', value: formatDb(gainToDb(peak([mono]))) },
    ],
    row: [MONO_MODES.find(m => m.value === mode)?.label || mode],
    note: notes.join(' '),
  }
}

export const stereoToMono = {
  ...base,
  actionLabel: 'Convert to mono',
  options: [
    {
      key: 'mode', label: 'How to make mono', type: 'select', default: 'mix', choices: MONO_MODES,
      help: 'Mixing averages the channels. Keeping one channel helps when the other is noisy, silent or out of phase.',
    },
    ...OUTPUT_OPTIONS,
  ],
  notes: AUDIO_NOTES,
  run: (files, options, context) => processAudioFiles(files, options, context, toMono, { columns: ['Result'] }),
}

// ── Remove silence ──────────────────────────────────────────────────────

export const SILENCE_MODES = [
  { value: 'all', label: 'Shorten every long pause, and trim the ends' },
  { value: 'edges', label: 'Trim the start and end only' },
]

export async function removeSilenceFromAudio(audio, options) {
  const thresholdDb = numberOption(options.threshold, -40, -90, -10)
  const minSilence = numberOption(options.minSilence, 0.5, 0.05, 60)
  const keep = numberOption(options.keep, 0.2, 0, 10)
  const result = cutSilence(audio.channels, audio.sampleRate, { mode: options.mode || 'all', thresholdDb, minSilence, keep })
  if (result.allSilent) {
    return { error: `Everything in this file is quieter than ${formatDb(thresholdDb)}, so it would all count as silence. Lower the threshold (for example to −60 dB).` }
  }
  const before = audio.duration
  const after = result.channels[0].length / audio.sampleRate
  const removed = before - after
  const share = before > 0 ? Math.round((removed / before) * 100) : 0
  return {
    audio: { sampleRate: audio.sampleRate, channels: result.channels },
    suffix: 'trimmed',
    stats: [
      { label: 'Length', value: durationChange(before, after) },
      { label: 'Removed', value: `${removed.toFixed(1)} s (${share}%)` },
      ...(options.mode === 'edges' ? [] : [{ label: 'Pauses shortened', value: String(result.pauses) }]),
    ],
    row: [durationChange(before, after), `${removed.toFixed(1)} s`],
    note: result.removed === 0 ? 'No silence long enough to remove was found, so the audio is unchanged.' : '',
  }
}

export const removeSilence = {
  ...base,
  actionLabel: 'Remove silence',
  options: [
    { key: 'mode', label: 'What to remove', type: 'select', default: 'all', choices: SILENCE_MODES },
    {
      key: 'threshold', label: 'Silence is quieter than', type: 'number', default: -40, min: -90, max: -10, step: 1, unit: 'dB',
      help: 'Raise it (towards −30 dB) for noisy recordings; lower it (towards −60 dB) if quiet words are being cut.',
    },
    {
      key: 'minSilence', label: 'Shortest pause to shorten', type: 'number', default: 0.5, min: 0.05, max: 60, step: 0.1, unit: 's',
      show: values => values.mode !== 'edges',
    },
    {
      key: 'keep', label: 'Silence to keep', type: 'number', default: 0.2, min: 0, max: 10, step: 0.05, unit: 's',
      help: 'Left at the start and end, and the length each long pause is cut down to, so speech still breathes.',
    },
    ...OUTPUT_OPTIONS,
  ],
  notes: [...AUDIO_NOTES, 'Silence is judged on the loudest channel in 10 ms steps; cuts get a short fade so they do not click.'],
  run: (files, options, context) => processAudioFiles(files, options, context, removeSilenceFromAudio, { columns: ['Length', 'Removed'] }),
}

// ── Normalize ───────────────────────────────────────────────────────────

export const NORMALIZE_MODES = [
  { value: 'peak', label: 'Peak level (loudest sample)' },
  { value: 'loudness', label: 'Loudness (LUFS, how loud it sounds)' },
]

export async function normalize(audio, options) {
  const { channels, sampleRate } = audio
  const peakBefore = peak(channels)
  if (peakBefore === 0) return { error: 'This file is completely silent, so there is nothing to normalize.' }
  const before = measureLoudness(channels, sampleRate).integrated
  const notes = []
  let gainDb
  if (options.mode === 'loudness') {
    const target = numberOption(options.lufsTarget, -16, -40, -5)
    if (before === null) return { error: 'This clip is too short to measure its loudness (it needs at least 0.4 seconds). Use peak normalization instead.' }
    if (before === -Infinity) return { error: 'This file is too quiet to measure its loudness. Use peak normalization instead.' }
    gainDb = target - before
    if (!options.limit) {
      const room = LIMIT_CEILING_DB - gainToDb(peakBefore)
      if (gainDb > room) {
        notes.push(`Reaching ${target} LUFS would push peaks past −1 dB, so the gain was held at ${formatDb(room, { sign: true })}. Turn on the limiter to reach the target.`)
        gainDb = room
      }
    }
  } else {
    gainDb = numberOption(options.peakTarget, -1, -30, 0) - gainToDb(peakBefore)
  }
  applyGain(channels, dbToGain(gainDb))
  if (options.mode === 'loudness' && options.limit && peak(channels) > dbToGain(LIMIT_CEILING_DB)) {
    const { reductionDb } = limitPeaks(channels, sampleRate, { ceilingDb: LIMIT_CEILING_DB })
    if (reductionDb > 0.05) notes.push(`The limiter held the loudest peaks at −1 dB (up to ${reductionDb.toFixed(1)} dB of reduction).`)
  }
  const after = measureLoudness(channels, sampleRate).integrated
  const change = formatDb(gainDb, { sign: true })
  return {
    audio,
    suffix: 'normalized',
    stats: [
      { label: 'Gain applied', value: change },
      { label: 'Peak', value: `${formatDb(gainToDb(peakBefore))} → ${peakText(channels)}` },
      { label: 'Loudness', value: `${formatLufs(before)} → ${formatLufs(after)}` },
    ],
    row: [change, peakText(channels), formatLufs(after)],
    note: notes.join(' '),
  }
}

export const normalizeAudio = {
  ...base,
  actionLabel: 'Normalize',
  options: [
    { key: 'mode', label: 'Normalize by', type: 'select', default: 'peak', choices: NORMALIZE_MODES },
    {
      key: 'peakTarget', label: 'Peak level', type: 'number', default: -1, min: -30, max: 0, step: 0.1, unit: 'dB',
      help: 'The loudest sample is set to this level. −1 dB leaves room for MP3 and AAC encoders.',
      show: values => values.mode !== 'loudness',
    },
    {
      key: 'lufsTarget', label: 'Target loudness', type: 'number', default: -16, min: -40, max: -5, step: 0.5, unit: 'LUFS',
      help: 'Streaming services play music at about −14 LUFS, podcasts aim for −16, European broadcast for −23.',
      show: values => values.mode === 'loudness',
    },
    {
      key: 'limit', label: 'Limit peaks to −1 dB', type: 'toggle', default: true,
      help: 'Turning quiet audio up to a loudness target can push peaks past full scale. Off: the gain stops short instead.',
      show: values => values.mode === 'loudness',
    },
    ...OUTPUT_OPTIONS,
  ],
  notes: [...AUDIO_NOTES, 'Several files are each normalized on their own. Peak level gives them the same loudest sample, which does not make them sound equally loud; Loudness (LUFS) does. Loudness is measured as in ITU-R BS.1770 (EBU R 128).'],
  run: (files, options, context) => processAudioFiles(files, options, context, normalize, { columns: ['Gain', 'Peak', 'Loudness'] }),
}
