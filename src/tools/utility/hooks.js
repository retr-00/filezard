// Browser helpers shared by the utility tools (timers, clocks, audio and camera pages).
// Not a spec: these use window, document, Web Audio and other browser APIs.
import { useCallback, useEffect, useRef, useState } from 'react'
import { cameraErrorMessage, cameraUnavailableReason } from '../../specs/utility/camera.js'
import { loadStored, saveStored } from '../../specs/utility/stored-state.js'

/**
 * Re-renders every `interval` ms while active (or every animation frame when interval is 'frame').
 * Returns a fresh clock reading while active, so the first render after Start is not one tick stale.
 */
export function useNow(active, interval = 250, clock = () => Date.now()) {
  const [now, setNow] = useState(clock)
  useEffect(() => {
    if (!active) return undefined
    setNow(clock())
    if (interval === 'frame') {
      let id = requestAnimationFrame(function step() {
        setNow(clock())
        id = requestAnimationFrame(step)
      })
      // Animation frames stop in background tabs; a slow timer keeps state (e.g. "done") moving.
      const backup = setInterval(() => setNow(clock()), 1000)
      return () => { cancelAnimationFrame(id); clearInterval(backup) }
    }
    const id = setInterval(() => setNow(clock()), interval)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, interval])
  return active ? clock() : now
}

/**
 * Shows `title` in the browser tab while it is a string, and puts the page's own
 * title back afterwards. The page title is read at the moment it is first replaced
 * (or again if something else changed it since), so it is always the current page's.
 */
export function useDocumentTitle(title) {
  const state = useRef({ base: null, written: null })
  useEffect(() => {
    const s = state.current
    if (typeof title === 'string' && title) {
      if (s.written === null || document.title !== s.written) s.base = document.title
      document.title = title
      s.written = title
    } else if (s.written !== null) {
      if (document.title === s.written && s.base !== null) document.title = s.base
      s.written = null
    }
  }, [title])
  useEffect(() => () => {
    const s = state.current
    if (s.written !== null && document.title === s.written && s.base !== null) document.title = s.base
  }, [])
}

/** Keeps the screen awake while `active` (Screen Wake Lock API, where supported). Returns whether it is supported. */
export function useWakeLock(active) {
  const supported = typeof navigator !== 'undefined' && 'wakeLock' in navigator
  useEffect(() => {
    if (!active || !supported) return undefined
    let lock = null
    let cancelled = false
    const request = async () => {
      try {
        lock = await navigator.wakeLock.request('screen')
        if (cancelled) lock.release().catch(() => {})
      } catch {
        // Denied (battery saver, hidden tab): the page simply works without it.
      }
    }
    const onVisible = () => { if (document.visibilityState === 'visible' && !cancelled) request() }
    request()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisible)
      lock?.release().catch(() => {})
    }
  }, [active, supported])
  return supported
}

// Called inside the helpers' try: reading localStorage throws in some browsers when storage is blocked.
const browserStorage = () => localStorage

/**
 * JSON value kept in localStorage (this browser only). Nothing is written until the value
 * changes from what was loaded (or the default), so opening a tool leaves nothing behind.
 * Falls back to memory if storage is blocked. Logic: src/specs/utility/stored-state.js.
 */
export function useStoredState(key, initial) {
  const [loaded] = useState(() => loadStored(browserStorage, key, initial))
  const [value, setValue] = useState(loaded.value)
  // JSON of what storage holds (or the default while nothing is saved).
  const savedText = useRef(loaded.text)
  useEffect(() => {
    savedText.current = saveStored(browserStorage, key, value, savedText.current)
  }, [key, value])
  return [value, setValue]
}

/**
 * One AudioContext per page, created on the first user action (browsers block
 * sound until then) and closed when the page goes away.
 */
export function useAudioContext() {
  const ref = useRef(null)
  const get = useCallback(() => {
    if (!ref.current) {
      const Ctx = window.AudioContext || window.webkitAudioContext
      if (!Ctx) throw new Error('This browser cannot play generated sound.')
      ref.current = new Ctx()
    }
    if (ref.current.state === 'suspended') ref.current.resume().catch(() => {})
    return ref.current
  }, [])
  useEffect(() => () => { ref.current?.close().catch(() => {}); ref.current = null }, [])
  return get
}

/** Schedules one short beep on the audio clock; returns the oscillator so it can be stopped early. */
export function scheduleBeep(ctx, when, { frequency = 880, duration = 0.15, volume = 0.3, type = 'sine' } = {}) {
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = type
  osc.frequency.value = frequency
  const start = Math.max(when, ctx.currentTime)
  // Short ramps avoid clicks at the start and end of the beep.
  gain.gain.setValueAtTime(0, start)
  gain.gain.linearRampToValueAtTime(volume, start + 0.01)
  gain.gain.setValueAtTime(volume, start + duration - 0.02)
  gain.gain.linearRampToValueAtTime(0, start + duration)
  osc.connect(gain).connect(ctx.destination)
  osc.start(start)
  osc.stop(start + duration + 0.02)
  return osc
}

/**
 * An alarm: `groups` bursts of four beeps, starting at `when` on the audio clock.
 * Scheduled ahead on the audio clock, it rings on time even when the tab is in the background.
 * Returns { stop(), endsAt }.
 */
export function scheduleAlarm(ctx, when, { groups = 5, volume = 0.35, frequency = 880 } = {}) {
  const nodes = []
  let t = Math.max(when, ctx.currentTime)
  for (let g = 0; g < groups; g++) {
    for (let b = 0; b < 4; b++) {
      nodes.push(scheduleBeep(ctx, t, { frequency, volume, duration: 0.12 }))
      t += 0.2
    }
    t += 0.6
  }
  return {
    endsAt: t,
    startsAt: Math.max(when, ctx.currentTime),
    stop() {
      for (const node of nodes) {
        try { node.stop() } catch { /* already stopped */ }
        node.disconnect()
      }
    },
  }
}

/** Stops every track of a camera, microphone or screen stream (null is fine). */
export function stopStream(stream) {
  try {
    stream?.getTracks().forEach((track) => {
      try { track.stop() } catch { /* already stopped */ }
    })
  } catch { /* not a stream */ }
}

/**
 * Keeps track of which camera, microphone or screen request is still wanted. A permission
 * prompt can be answered long after it was opened: after the tool was left, after Stop was
 * pressed, or after a newer request (a second change of camera or resolution). The stream
 * that then arrives must be switched off at once, or the camera or microphone stays on with
 * no way to stop it. DOM-free, so it is tested in Node.
 *   begin()       a new request; returns its id and makes every earlier one stale
 *   cancel()      Stop pressed: pending requests become stale
 *   close()       the tool closed: everything pending is stale, and so is anything begun later
 *   open()        the tool (re)opened (React runs effects twice in development)
 *   isCurrent(id) whether request `id` is still wanted
 *   keep(id, stream)  the stream when request `id` is still wanted; otherwise stops it and returns null
 */
export function captureGate() {
  let latest = 0
  let closed = false
  const gate = {
    begin: () => ++latest,
    cancel: () => { latest += 1 },
    close: () => { closed = true; latest += 1 },
    open: () => { closed = false },
    isCurrent: id => !closed && id === latest,
    keep(id, stream) {
      if (gate.isCurrent(id)) return stream
      stopStream(stream)
      return null
    },
  }
  return gate
}

/** A captureGate for the lifetime of a component: closed when it unmounts. */
export function useCaptureGate() {
  const gate = useRef(null)
  if (!gate.current) gate.current = captureGate()
  useEffect(() => {
    gate.current.open()
    return () => gate.current.close()
  }, [])
  return gate.current
}

/**
 * A camera stream started from a click, stopped on unmount.
 * start(constraints) resolves to the stream or null (the error is in `error`, in plain words).
 * A stream that arrives after the tool closed, after Stop, or after a newer start() is
 * switched off instead of kept.
 */
export function useCameraStream() {
  const [stream, setStream] = useState(null)
  const [error, setError] = useState('')
  const [devices, setDevices] = useState([])
  const [starting, setStarting] = useState(false)
  const current = useRef(null)
  const gate = useRef(null)
  if (!gate.current) gate.current = captureGate()

  const stop = useCallback(() => {
    gate.current.cancel()
    stopStream(current.current)
    current.current = null
    setStream(null)
    setStarting(false)
  }, [])

  const start = useCallback(async videoConstraints => {
    const reason = cameraUnavailableReason({ secure: window.isSecureContext !== false, hasMediaDevices: !!navigator.mediaDevices?.getUserMedia })
    if (reason) { setError(reason); return null }
    const id = gate.current.begin()
    setStarting(true)
    setError('')
    stopStream(current.current)
    current.current = null
    try {
      const next = gate.current.keep(id, await navigator.mediaDevices.getUserMedia({ video: videoConstraints, audio: false }))
      if (!next) return null
      current.current = next
      setStream(next)
      try {
        // Camera names are only available after permission is given.
        const all = await navigator.mediaDevices.enumerateDevices()
        if (gate.current.isCurrent(id)) setDevices(all.filter(d => d.kind === 'videoinput'))
      } catch { /* the list is optional */ }
      return gate.current.isCurrent(id) ? next : null
    } catch (e) {
      if (!gate.current.isCurrent(id)) return null
      setStream(null)
      setError(cameraErrorMessage(e))
      return null
    } finally {
      if (gate.current.isCurrent(id)) setStarting(false)
    }
  }, [])

  useEffect(() => {
    gate.current.open()
    return () => {
      gate.current.close()
      stopStream(current.current)
      current.current = null
    }
  }, [])
  return { stream, error, setError, devices, starting, start, stop }
}

/** Attaches a MediaStream to a <video> element and starts playback; detaches it again afterwards. */
export function useVideoStream(videoRef, stream) {
  useEffect(() => {
    const video = videoRef.current
    if (!video) return undefined
    video.srcObject = stream || null
    if (stream) video.play().catch(() => {})
    return () => {
      // The element keeps the stream (and its camera) referenced until told otherwise.
      if (video.srcObject === stream) video.srcObject = null
    }
  }, [videoRef, stream])
}

/** Shows a system notification if the user allowed them for this site. */
export function notify(title, body) {
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification(title, { body, silent: true })
  } catch {
    // Some mobile browsers only allow notifications from a service worker; the sound still plays.
  }
}

/** Asks for notification permission (must be called from a click). Resolves to true when allowed. */
export async function askNotificationPermission() {
  if (typeof Notification === 'undefined') return false
  if (Notification.permission === 'granted') return true
  if (Notification.permission === 'denied') return false
  try {
    return (await Notification.requestPermission()) === 'granted'
  } catch {
    return false
  }
}
