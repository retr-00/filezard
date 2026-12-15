// MediaRecorder state for the screen and webcam recorders: start, pause, resume, stop,
// a running timer and size, and a tidied file at the end. Browser-only (MediaRecorder).
import { useCallback, useEffect, useRef, useState } from 'react'
import { pickRecorderType, recordedMs, tidyRecording } from '../../../specs/media/media-video-recorder.js'

export const BITRATES = {
  standard: 2_500_000,
  high: 5_000_000,
  max: 8_000_000,
}

export const QUALITY_CHOICES = [
  { value: 'standard', label: 'Standard (up to about 19 MB a minute)' },
  { value: 'high', label: 'High (up to about 38 MB a minute)' },
  { value: 'max', label: 'Very high (up to about 60 MB a minute)' },
]

export const FORMAT_CHOICES = [
  { value: 'mp4', label: 'MP4 if this browser can record it, otherwise WebM' },
  { value: 'webm', label: 'WebM if this browser can record it, otherwise MP4' },
]

/**
 * phase: 'idle' | 'recording' | 'paused' | 'saving' | 'done'
 * start(stream, { preference, videoBitsPerSecond, name, onCleanup }) begins recording and
 * returns true, or sets `error`, runs onCleanup and returns false when the browser refuses;
 * onCleanup runs when recording ends (stop the screen or microphone tracks there).
 */
const START_FAILED = 'This browser could not start recording. Try again, or use an up-to-date Chrome, Edge, Firefox or Safari.'
export function useRecorder() {
  const [phase, setPhase] = useState('idle')
  const [elapsed, setElapsed] = useState(0)
  const [bytes, setBytes] = useState(0)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const recorder = useRef(null)
  const chunks = useRef([])
  const segments = useRef([])
  const cleanup = useRef(null)
  const name = useRef('recording')
  const alive = useRef(true)

  useEffect(() => {
    if (phase !== 'recording') return undefined
    const id = setInterval(() => setElapsed(recordedMs(segments.current, Date.now())), 250)
    return () => clearInterval(id)
  }, [phase])

  const runCleanup = () => {
    const fn = cleanup.current
    cleanup.current = null
    try { fn?.() } catch { /* tracks may already be stopped */ }
  }

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      const rec = recorder.current
      if (rec && rec.state !== 'inactive') {
        rec.onstop = null
        try { rec.stop() } catch { /* already stopped */ }
      }
      runCleanup()
    }
  }, [])

  const start = useCallback((stream, { preference = 'mp4', videoBitsPerSecond, name: baseName, onCleanup } = {}) => {
    cleanup.current = onCleanup || null
    // MediaRecorder throws (instead of failing quietly) for streams it cannot record, for
    // example when the camera was unplugged; show that in plain words.
    const fail = () => {
      runCleanup()
      setError(START_FAILED)
      setPhase('idle')
      return false
    }
    let rec
    try {
      const hasAudio = stream.getAudioTracks().length > 0
      const type = pickRecorderType(preference, hasAudio, t => MediaRecorder.isTypeSupported(t))
      try {
        rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond, ...(hasAudio ? { audioBitsPerSecond: 128000 } : {}) })
      } catch {
        rec = new MediaRecorder(stream)
      }
    } catch {
      return fail()
    }
    chunks.current = []
    segments.current = [{ start: Date.now(), end: null }]
    name.current = baseName || 'recording'
    rec.ondataavailable = (e) => {
      if (e.data && e.data.size) {
        chunks.current.push(e.data)
        if (alive.current) setBytes(b => b + e.data.size)
      }
    }
    rec.onerror = () => {
      if (alive.current) setError('The recording stopped because of an error in the browser. What was recorded so far is kept.')
    }
    rec.onstop = async () => {
      const last = segments.current[segments.current.length - 1]
      if (last && last.end === null) last.end = Date.now()
      runCleanup()
      if (!alive.current) return
      setElapsed(recordedMs(segments.current, Date.now()))
      setPhase('saving')
      const blob = new Blob(chunks.current, { type: rec.mimeType || chunks.current[0]?.type || 'video/webm' })
      chunks.current = []
      if (!blob.size) {
        setError('Nothing was recorded. Try again, and record for at least a second.')
        setPhase('idle')
        return
      }
      const out = await tidyRecording(blob, name.current)
      if (!alive.current) return
      setResult(out)
      setPhase('done')
    }
    try {
      rec.start(1000)
    } catch {
      rec.ondataavailable = null
      rec.onstop = null
      rec.onerror = null
      return fail()
    }
    recorder.current = rec
    setError('')
    setResult(null)
    setElapsed(0)
    setBytes(0)
    setPhase('recording')
    return true
  }, [])

  const pause = useCallback(() => {
    const rec = recorder.current
    if (!rec || rec.state !== 'recording') return
    rec.pause()
    const last = segments.current[segments.current.length - 1]
    if (last) last.end = Date.now()
    setElapsed(recordedMs(segments.current, Date.now()))
    setPhase('paused')
  }, [])

  const resume = useCallback(() => {
    const rec = recorder.current
    if (!rec || rec.state !== 'paused') return
    rec.resume()
    segments.current.push({ start: Date.now(), end: null })
    setPhase('recording')
  }, [])

  const stop = useCallback(() => {
    const rec = recorder.current
    if (rec && rec.state !== 'inactive') rec.stop()
  }, [])

  const discard = useCallback(() => {
    setResult(null)
    setError('')
    setElapsed(0)
    setBytes(0)
    setPhase('idle')
  }, [])

  return { phase, elapsed, bytes, result, error, setError, start, pause, resume, stop, discard }
}
