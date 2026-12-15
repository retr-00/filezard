// Shared helpers for the media-audio tools: plain-language errors, decibels,
// time formatting, output file names, and a pacer that lets long loops yield to
// the page so it stays responsive and the Stop button works. DOM-free.
import { formatNumber } from '../util.js'

/** An error whose message is written for people; the tools show it as it is. */
export class AudioToolError extends Error {
  constructor(message) {
    super(message)
    this.name = 'AudioToolError'
  }
}

// The size limit (MAX_SAMPLES in media-audio-io.js: 180 million samples) in words.
// At 44.1 or 48 kHz that is 31 to 34 minutes of stereo, or 62 to 68 minutes of mono.
const LIMIT_WORDS = 'about 30 minutes of stereo audio at 44.1 or 48 kHz (an hour of mono)'

/** The error for audio longer than the tools can hold in memory. */
export function tooLongError(seconds) {
  const minutes = Math.max(1, Math.round(seconds / 60))
  return new AudioToolError(`This recording is too long to work on in the browser (about ${minutes} minutes). Up to ${LIMIT_WORDS} can be processed at a time; split longer files first.`)
}

/** The error for a result that would be longer than the tools can hold in memory. */
export function resultTooLongError(seconds, hint = 'Choose a smaller change, or split the file first.') {
  const minutes = Math.max(1, Math.round(seconds / 60))
  return new AudioToolError(`The result would be about ${minutes} minutes long, more than can be made in the browser (up to ${LIMIT_WORDS}). ${hint}`)
}

/** Thrown when the user stops a job (or starts another one). */
export function abortError() {
  const error = new Error('Stopped')
  error.name = 'AbortError'
  return error
}

export function throwIfAborted(signal) {
  if (signal?.aborted) throw abortError()
}

export const dbToGain = db => 10 ** (db / 20)
export const gainToDb = gain => (gain > 0 ? 20 * Math.log10(gain) : -Infinity)

/** "-6.0 dB", "+3.5 dB" (with sign: true), "silent" for no signal at all. */
export function formatDb(db, { unit = 'dB', decimals = 1, sign = false } = {}) {
  if (typeof db !== 'number' || Number.isNaN(db)) return '—'
  if (db === -Infinity) return 'silent'
  const zero = (0).toFixed(decimals)
  let text = db.toFixed(decimals)
  if (text === `-${zero}`) text = zero
  const plus = sign && text !== zero && db > 0 ? '+' : ''
  return `${plus}${text} ${unit}`.trim()
}

/** 83.456 → "1:23.5" (one decimal by default), 3723 → "1:02:03.0". */
export function formatDuration(seconds, decimals = 1) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return '—'
  const factor = 10 ** decimals
  const total = Math.round(seconds * factor) / factor
  const h = Math.floor(total / 3600)
  const m = Math.floor((total - h * 3600) / 60)
  const s = total - h * 3600 - m * 60
  const width = decimals > 0 ? decimals + 3 : 2
  const sText = s.toFixed(decimals).padStart(width, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sText}` : `${m}:${sText}`
}

/**
 * Reads a time typed by a person: "83.5", "1:23.5", "1:02:03", "0:05,25" (comma decimals).
 * Returns seconds, or null when the text is not a time.
 */
export function parseTime(text) {
  const clean = String(text ?? '').trim().replace(',', '.')
  if (!clean) return null
  const parts = clean.split(':')
  if (parts.length > 3) return null
  let total = 0
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i].trim()
    const last = i === parts.length - 1
    if (!(last ? /^\d+(\.\d*)?$|^\.\d+$/ : /^\d+$/).test(part)) return null
    const value = Number(part)
    if (!last && i > 0 && value >= 60) return null
    if (last && parts.length > 1 && value >= 60) return null
    total = total * 60 + value
  }
  return total
}

/** "44,100 Hz" */
export const formatRate = rate => (rate > 0 ? `${formatNumber(rate, 0)} Hz` : 'unknown')

/** "Mono", "Stereo", "6 channels (5.1)". */
export function channelLabel(count) {
  if (count === 1) return 'Mono'
  if (count === 2) return 'Stereo'
  if (count === 6) return '6 channels (5.1)'
  if (count === 8) return '8 channels (7.1)'
  return count > 0 ? `${count} channels` : 'unknown'
}

const UNSAFE_NAME = /[\\/:*?"<>|\u0000-\u001F]/g

/** File name without its extension, safe to reuse: "My song.mp3" → "My song". */
export function fileStem(name) {
  const base = String(name || '').split(/[\\/]/).pop()
  const dot = base.lastIndexOf('.')
  const stem = (dot > 0 ? base.slice(0, dot) : base).replace(UNSAFE_NAME, '-').replace(/^[\s.]+|[\s.]+$/g, '')
  return stem || 'audio'
}

/** Name for a processed file: outputName('song.mp3', 'louder', 'wav') → "song-louder.wav". */
export function outputName(name, suffix, ext) {
  const tail = suffix ? `-${String(suffix).replace(UNSAFE_NAME, '-')}` : ''
  return `${fileStem(name)}${tail}.${ext}`
}

const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now())

function yieldToPage() {
  return new Promise(resolve => setTimeout(resolve, 0))
}

/**
 * Lets a long loop give the page a moment every `budgetMs` of work, and stops it
 * when `signal` is aborted:
 *   const pacer = createPacer(signal)
 *   for (...) { ...; if (i % 4096 === 0) await pacer.tick() }
 */
export function createPacer(signal, budgetMs = 30) {
  let last = now()
  return {
    async tick() {
      throwIfAborted(signal)
      if (now() - last < budgetMs) return
      await yieldToPage()
      throwIfAborted(signal)
      last = now()
    },
  }
}

/** Maps a sub-task's progress (0–1) into a slice [from, to] of the whole job. */
export function progressSlice(progress, from, to, label) {
  if (typeof progress !== 'function') return () => {}
  return (fraction, text) => progress(from + (to - from) * Math.min(1, Math.max(0, fraction || 0)), text || label)
}

/** A deterministic random source for tests and repeatable noise (mulberry32). */
export function seededRandom(seed = 1) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
