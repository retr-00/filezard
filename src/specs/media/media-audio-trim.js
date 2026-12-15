// Selection, zoom and cutting for the audio trimmer. DOM-free.
import { joinClips } from './media-audio-dsp.js'

export const MIN_SELECTION = 0.01 // seconds
export const MIN_VIEW = 0.02 // seconds shown when zoomed in all the way

/** Keeps a selection inside the audio, in order, and at least `minLength` long. */
export function clampSelection({ start, end }, duration, minLength = MIN_SELECTION) {
  let s = Math.max(0, Math.min(duration, Number.isFinite(start) ? start : 0))
  let e = Math.max(0, Math.min(duration, Number.isFinite(end) ? end : duration))
  if (e < s) [s, e] = [e, s]
  const min = Math.min(minLength, duration)
  if (e - s < min) {
    e = Math.min(duration, s + min)
    s = Math.max(0, e - min)
  }
  return { start: s, end: e }
}

/** Pixel position of a time in a view { start, end } drawn `width` pixels wide, and back. */
export const timeToX = (t, view, width) => ((t - view.start) / (view.end - view.start)) * width
export const xToTime = (x, view, width) => view.start + (Math.min(width, Math.max(0, x)) / width) * (view.end - view.start)

function fitView({ start, end }, duration) {
  const length = Math.min(duration, Math.max(Math.min(MIN_VIEW, duration), end - start))
  const s = Math.max(0, Math.min(start, duration - length))
  return { start: s, end: s + length }
}

/** A view that shows the selection with a little room on each side. */
export function zoomToSelection(selection, duration, padding = 0.1) {
  const pad = Math.max((selection.end - selection.start) * padding, 0.005)
  return fitView({ start: selection.start - pad, end: selection.end + pad }, duration)
}

/** Zooms a view by `factor` (below 1 zooms in) around the time `centre`. */
export function zoomView(view, factor, centre, duration) {
  const length = (view.end - view.start) * factor
  return fitView({ start: centre - length / 2, end: centre + length / 2 }, duration)
}

/**
 * Keyboard control for a selection handle: arrows move 10 ms (100 ms with Shift),
 * Page Up and Page Down 1 s, Home and End jump to the limits.
 * Returns the new time, or null for keys it does not handle.
 */
export function keyStep(key, shiftKey, value, { min, max }) {
  const steps = { ArrowLeft: -0.01, ArrowDown: -0.01, ArrowRight: 0.01, ArrowUp: 0.01, PageDown: -1, PageUp: 1 }
  let next
  if (key === 'Home') next = min
  else if (key === 'End') next = max
  else if (key in steps) next = value + steps[key] * (shiftKey && key.startsWith('Arrow') ? 10 : 1)
  else return null
  return Math.min(max, Math.max(min, Math.round(next * 1000) / 1000))
}

/**
 * How many frames trimAudio() returns for these settings, without cutting anything (for the
 * "new file will be … long" line). In 'remove' mode the crossfade overlaps the two sides.
 */
export function trimmedFrames(frames, sampleRate, { start, end, mode = 'keep', fadeMs = 10 }) {
  const a = Math.max(0, Math.min(frames, Math.round(start * sampleRate)))
  const b = Math.max(a, Math.min(frames, Math.round(end * sampleRate)))
  if (mode !== 'remove') return b - a
  if (!a || b >= frames) return frames - (b - a)
  const fade = Math.max(0, Math.round((fadeMs / 1000) * sampleRate))
  return frames - (b - a) - (fade ? Math.min(fade, Math.floor(a / 2), Math.floor((frames - b) / 2)) : 0)
}

/**
 * Cuts the audio (new arrays). mode 'keep' keeps [start, end); mode 'remove' takes
 * it out and joins the two sides. Cut points get `fadeMs` of fade (or a crossfade
 * where the two sides meet) so they do not click; the file's own start and end are left alone.
 */
export function trimAudio(channels, sampleRate, { start, end, mode = 'keep', fadeMs = 10 }) {
  const n = channels[0].length
  const a = Math.max(0, Math.min(n, Math.round(start * sampleRate)))
  const b = Math.max(a, Math.min(n, Math.round(end * sampleRate)))
  const fade = Math.max(0, Math.round((fadeMs / 1000) * sampleRate))
  const fadeIn = (list, len) => { const f = Math.min(fade, Math.floor(len / 2)); for (const c of list) for (let i = 0; i < f; i++) c[i] *= i / f }
  const fadeOut = (list, len) => { const f = Math.min(fade, Math.floor(len / 2)); for (const c of list) for (let i = 0; i < f; i++) c[len - 1 - i] *= i / f }
  if (mode === 'remove') {
    const head = channels.map(c => c.slice(0, a))
    const tail = channels.map(c => c.slice(b))
    if (!a) { fadeIn(tail, n - b); return tail }
    if (b >= n) { fadeOut(head, a); return head }
    return joinClips([head, tail], { transition: fade ? 'crossfade' : 'none', seconds: fadeMs / 1000, sampleRate }).channels
  }
  const out = channels.map(c => c.slice(a, b))
  if (a > 0) fadeIn(out, b - a)
  if (b < n) fadeOut(out, b - a)
  return out
}
