// Letter-shifting ciphers (ROT13 and friends) and Morse code, including a WAV
// writer so the Morse tool can play and save the code as sound. DOM-free.
import { removeAccents } from '../text/case.js'
import { formatCount, plural } from '../text/spec-utils.js'

// ── ROT13, ROT5, ROT18, ROT47 and Caesar shifts ───────────────────────────

const shiftIn = (code, start, size, by) => start + ((((code - start + by) % size) + size) % size)

/**
 * Rotates characters.
 *   variant 'rot13' letters by 13 · 'rot5' digits by 5 · 'rot18' both · 'rot47' every visible
 *           ASCII character by 47 · 'caesar' letters by `shift` (backwards when `back`)
 * Only ASCII letters, digits and symbols move; everything else stays as it is.
 */
export function rotate(text, { variant = 'rot13', shift = 3, back = false } = {}) {
  const letters = variant === 'rot13' || variant === 'rot18' ? 13 : variant === 'caesar' ? (back ? -1 : 1) * Math.trunc(Number(shift) || 0) : 0
  const digits = variant === 'rot5' || variant === 'rot18' ? 5 : 0
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (variant === 'rot47') out += String.fromCharCode(c >= 33 && c <= 126 ? shiftIn(c, 33, 94, 47) : c)
    else if (letters && c >= 65 && c <= 90) out += String.fromCharCode(shiftIn(c, 65, 26, letters))
    else if (letters && c >= 97 && c <= 122) out += String.fromCharCode(shiftIn(c, 97, 26, letters))
    else if (digits && c >= 48 && c <= 57) out += String.fromCharCode(shiftIn(c, 48, 10, digits))
    else out += text[i]
  }
  return out
}

export const rot13Spec = {
  input: { label: 'Text', placeholder: 'Type or paste text to rotate…', sample: 'Jul qvq gur puvpxra pebff gur ebnq? Gb trg gb gur bgure fvqr!' },
  options: [
    {
      key: 'variant', label: 'Cipher', type: 'select', default: 'rot13', wide: true,
      choices: [
        { value: 'rot13', label: 'ROT13 (letters)' },
        { value: 'rot5', label: 'ROT5 (digits)' },
        { value: 'rot18', label: 'ROT18 (letters and digits)' },
        { value: 'rot47', label: 'ROT47 (letters, digits and symbols)' },
        { value: 'caesar', label: 'Caesar shift (choose how far)' },
      ],
      help: 'ROT13, ROT5, ROT18 and ROT47 undo themselves: run the result through again to get the original. None of these is encryption; they only hide text from a quick glance.',
    },
    { key: 'shift', label: 'Shift letters by', type: 'number', default: 3, min: 1, max: 25, step: 1, show: v => v.variant === 'caesar' },
    { key: 'back', label: 'Shift backwards (to decode)', type: 'toggle', default: false, show: v => v.variant === 'caesar' },
  ],
  output: { label: 'Result', filename: 'rotated.txt' },
  run(input, o) {
    return rotate(input, o)
  },
}

// ── Morse code ────────────────────────────────────────────────────────────

// International Morse code (ITU-R M.1677-1) plus the common extras (! & ; _ $ and accented letters).
export const MORSE = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-',
  L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-',
  W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.',
  '.': '.-.-.-', ',': '--..--', '?': '..--..', "'": '.----.', '!': '-.-.--', '/': '-..-.', '(': '-.--.', ')': '-.--.-',
  '&': '.-...', ':': '---...', ';': '-.-.-.', '=': '-...-', '+': '.-.-.', '-': '-....-', _: '..--.-', '"': '.-..-.',
  $: '...-..-', '@': '.--.-.',
  À: '.--.-', Ä: '.-.-', Ç: '-.-..', È: '.-..-', É: '..-..', Ñ: '--.--', Ö: '---.', Ü: '..--',
}
const FROM_MORSE = new Map(Object.entries(MORSE).map(([ch, code]) => [code, ch]))
const QUOTES = { '“': '"', '”': '"', '„': '"', '‘': "'", '’': "'" }

/**
 * Text to Morse: letters separated by spaces, words by " / ", lines kept.
 * Returns { morse, unknown } where unknown lists characters Morse has no code for (left out).
 */
export function textToMorse(text, { dot = '.', dash = '-' } = {}) {
  const unknown = new Set()
  const codeFor = ch => {
    const upper = (QUOTES[ch] || ch).toUpperCase()
    if (MORSE[upper] !== undefined) return MORSE[upper]
    // ê → E, ß → SS, Æ → AE: letters without their own code are spelled with plain ones.
    const plain = removeAccents(upper)
    const codes = Array.from(plain, c => MORSE[c])
    if (plain && codes.every(code => code !== undefined)) return codes.join(' ')
    unknown.add(ch)
    return undefined
  }
  const morse = text.split(/\r\n|\r|\n/).map(line => line
    .split(/\s+/)
    .filter(Boolean)
    .map(word => Array.from(word, codeFor).filter(Boolean).join(' '))
    .filter(Boolean)
    .join(' / ')).join('\n')
  const styled = dot === '.' && dash === '-' ? morse : morse.replace(/[.-]/g, s => (s === '.' ? dot : dash))
  return { morse: styled, unknown: [...unknown] }
}

const DOTS = /[.·•∙⋅]/g
const DASHES = /[-−–—_]/g

/** Turns dot and dash look-alikes (· • − – — _) into . and -. */
export function normalizeMorse(text) {
  return text.replace(DOTS, '.').replace(DASHES, '-')
}

/** True when the text holds only Morse symbols and separators. */
export function looksLikeMorse(text) {
  return /[.·•∙⋅\-−–—_]/.test(text) && /^[\s.·•∙⋅\-−–—_/|]+$/.test(text)
}

/**
 * Morse to text. Letters are separated by spaces; words by "/", "|" or three
 * or more spaces. Returns { text, unknown } where unknown lists codes that are not
 * Morse letters (shown as #).
 */
export function morseToText(morse) {
  const unknown = new Set()
  const text = normalizeMorse(morse).split(/\r\n|\r|\n/).map(line => line
    .trim()
    .split(/\s*[/|]\s*|\s{3,}/)
    .map(word => word.split(/\s+/).filter(Boolean).map(code => {
      const ch = FROM_MORSE.get(code)
      if (ch === undefined) { unknown.add(code); return '#' }
      return ch
    }).join(''))
    .filter(Boolean)
    .join(' ')).join('\n')
  return { text, unknown: [...unknown] }
}

/**
 * Timing of Morse code in dot units: [isTone, units][]. A dot is 1 unit, a dash 3,
 * the gap inside a letter 1, between letters 3 and between words (or lines) 7.
 */
export function morseTiming(morse) {
  const segments = []
  const push = (on, units) => {
    const last = segments[segments.length - 1]
    if (last && !last[0] && !on) last[1] = Math.max(last[1], units)
    else segments.push([on, units])
  }
  const words = normalizeMorse(morse).split(/\s*[/|\n\r]\s*|\s{3,}/).map(w => w.trim()).filter(Boolean)
  words.forEach((word, w) => {
    if (w) push(false, 7)
    word.split(/\s+/).forEach((letter, l) => {
      if (l) push(false, 3)
      Array.from(letter.replace(/[^.-]/g, '')).forEach((element, e) => {
        if (e) push(false, 1)
        push(true, element === '.' ? 1 : 3)
      })
    })
  })
  return segments
}

/** Length of Morse code in seconds at a speed in words per minute (PARIS timing: one unit is 1.2 / wpm s). */
export function morseDuration(morse, wpm = 20) {
  return (morseTiming(morse).reduce((sum, [, units]) => sum + units, 0) * 1.2) / wpm
}

export const MAX_AUDIO_SECONDS = 600

/**
 * Morse code as a mono 16-bit PCM WAV file (Uint8Array): a sine tone with short
 * fades so it does not click, and half a second of silence at each end.
 */
export function morseToWav(morse, { wpm = 20, frequency = 600, sampleRate = 8000, volume = 0.6 } = {}) {
  const timing = morseTiming(morse)
  const unitSamples = Math.round((sampleRate * 1.2) / wpm)
  const margin = Math.round(sampleRate / 2)
  const units = timing.reduce((sum, [, u]) => sum + u, 0)
  if ((units * 1.2) / wpm > MAX_AUDIO_SECONDS) {
    throw new Error(`That would be more than ${MAX_AUDIO_SECONDS / 60} minutes of sound. Play a shorter piece, or raise the speed.`)
  }
  const count = units * unitSamples + 2 * margin
  const samples = new Int16Array(count)
  const ramp = Math.max(1, Math.round(sampleRate * 0.004))
  const amplitude = Math.round(32767 * Math.min(1, Math.max(0, volume)))
  let at = margin
  for (const [on, u] of timing) {
    const length = u * unitSamples
    if (on) {
      for (let i = 0; i < length; i++) {
        const edge = Math.min(i, length - 1 - i)
        const fade = edge < ramp ? 0.5 - 0.5 * Math.cos((Math.PI * edge) / ramp) : 1
        samples[at + i] = Math.round(amplitude * fade * Math.sin((2 * Math.PI * frequency * i) / sampleRate))
      }
    }
    at += length
  }
  const dataBytes = samples.length * 2
  const out = new Uint8Array(44 + dataBytes)
  const view = new DataView(out.buffer)
  const ascii = (offset, s) => { for (let i = 0; i < s.length; i++) out[offset + i] = s.charCodeAt(i) }
  ascii(0, 'RIFF')
  view.setUint32(4, 36 + dataBytes, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  ascii(36, 'data')
  view.setUint32(40, dataBytes, true)
  for (let i = 0; i < samples.length; i++) view.setInt16(44 + i * 2, samples[i], true)
  return out
}

/**
 * The Morse tool's conversion: mode 'auto' decodes text that is only dots,
 * dashes and separators, and encodes anything else.
 * Returns { output, direction, note }.
 */
export function translateMorse(input, { mode = 'auto', symbols = 'ascii' } = {}) {
  const direction = mode === 'auto' ? (looksLikeMorse(input) ? 'decode' : 'encode') : mode
  if (direction === 'decode') {
    const { text, unknown } = morseToText(input)
    return {
      output: text,
      direction,
      note: unknown.length ? `${plural(unknown.length, 'code')} ${unknown.length === 1 ? 'is' : 'are'} not in the Morse alphabet and ${unknown.length === 1 ? 'is' : 'are'} shown as #: ${unknown.slice(0, 6).join('  ')}` : '',
    }
  }
  const { morse, unknown } = textToMorse(input, symbols === 'pretty' ? { dot: '·', dash: '−' } : undefined)
  return {
    output: morse,
    direction,
    note: unknown.length ? `Morse code has no signal for ${unknown.slice(0, 10).map(c => `“${c}”`).join(' ')}${unknown.length > 10 ? ' …' : ''}, so ${unknown.length === 1 ? 'it was' : 'they were'} left out.` : '',
  }
}

/** Seconds as "1 min 05 s" / "12.4 s". */
export function formatSeconds(seconds) {
  if (seconds < 60) return `${seconds.toFixed(1)} s`
  return `${formatCount(Math.floor(seconds / 60))} min ${String(Math.round(seconds % 60)).padStart(2, '0')} s`
}
