// Browser and device info: what this browser reports about itself, the system,
// the screen, preferences, network and storage, and which web features it
// supports. Everything is read on this page; nothing is sent anywhere. The page
// updates when the window is resized, rotated, goes on or offline, or when a
// display preference changes. Formatting and feature checks, with tests:
// src/specs/dev/dev-misc-browser-info.js.
import React, { useEffect, useMemo, useState } from 'react'
import { Paper, Box, Typography, Chip } from '@mui/material'
import { CopyButton, DownloadTextButton, StatGrid, panelSx } from '../../shells/common'
import { browserReport, reportText, detectFeatures } from '../../../specs/dev/dev-misc-browser-info.js'

const HIGH_ENTROPY_HINTS = ['architecture', 'bitness', 'model', 'platformVersion', 'fullVersionList', 'wow64']
const DATE_SAMPLE = new Date(2026, 11, 31, 17, 45)
const WATCHED_QUERIES = [
  '(prefers-color-scheme: dark)', '(prefers-reduced-motion: reduce)', '(prefers-contrast: more)', '(forced-colors: active)',
  '(pointer: fine)', '(hover: hover)', '(dynamic-range: high)', '(color-gamut: p3)',
]

const attempt = (read, fallback = undefined) => {
  try {
    return read()
  } catch {
    return fallback
  }
}

function matches(query) {
  return attempt(() => (window.matchMedia ? window.matchMedia(query).matches : undefined))
}

const plainBrands = list => (Array.isArray(list) ? list.map(b => ({ brand: b.brand, version: b.version })) : undefined)

function collectSnapshot() {
  const nav = window.navigator
  const screen = window.screen || {}
  const resolved = attempt(() => Intl.DateTimeFormat().resolvedOptions(), {})
  const connection = nav.connection || nav.mozConnection || nav.webkitConnection
  const uaData = nav.userAgentData
  return {
    userAgent: nav.userAgent,
    uaData: uaData ? { brands: plainBrands(uaData.brands), mobile: uaData.mobile, platform: uaData.platform } : null,
    language: nav.language,
    languages: nav.languages ? [...nav.languages] : [],
    timeZone: resolved.timeZone,
    utcOffsetMinutes: -new Date().getTimezoneOffset(),
    locale: {
      name: resolved.locale,
      calendar: resolved.calendar,
      hourCycle: attempt(() => new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle),
      numberSample: attempt(() => new Intl.NumberFormat().format(1234567.89)),
      dateSample: attempt(() => new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeStyle: 'short' }).format(DATE_SAMPLE)),
    },
    screen: {
      width: screen.width, height: screen.height, availWidth: screen.availWidth, availHeight: screen.availHeight, colorDepth: screen.colorDepth,
      orientation: screen.orientation?.type,
    },
    dpr: window.devicePixelRatio,
    viewport: { width: window.innerWidth, height: window.innerHeight },
    media: {
      colorScheme: matches('(prefers-color-scheme: dark)') ? 'dark' : matches('(prefers-color-scheme: light)') ? 'light' : undefined,
      reducedMotion: matches('(prefers-reduced-motion: reduce)'),
      contrast: matches('(prefers-contrast: more)') ? 'more' : matches('(prefers-contrast: less)') ? 'less' : 'no preference',
      forcedColors: matches('(forced-colors: active)'),
      colorGamut: matches('(color-gamut: rec2020)') ? 'rec2020' : matches('(color-gamut: p3)') ? 'p3' : matches('(color-gamut: srgb)') ? 'srgb' : undefined,
      hdr: matches('(dynamic-range: high)'),
      pointer: matches('(pointer: fine)') ? 'fine' : matches('(pointer: coarse)') ? 'coarse' : matches('(pointer: none)') ? 'none' : undefined,
      hover: matches('(hover: hover)'),
    },
    hardware: { cores: nav.hardwareConcurrency, memoryGB: nav.deviceMemory, touchPoints: nav.maxTouchPoints },
    network: {
      online: nav.onLine, type: connection?.type, effectiveType: connection?.effectiveType, downlink: connection?.downlink, rtt: connection?.rtt,
      saveData: connection?.saveData,
    },
    privacy: { cookies: nav.cookieEnabled, doNotTrack: nav.doNotTrack ?? window.doNotTrack ?? null, gpc: nav.globalPrivacyControl },
  }
}

/** WebGL support and the graphics card name the browser shares (some browsers give a generic name on purpose). */
function probeWebGL() {
  const out = { webgl: false, webgl2: false, renderer: undefined, vendor: undefined }
  attempt(() => {
    const gl2 = document.createElement('canvas').getContext('webgl2')
    out.webgl2 = !!gl2
    gl2?.getExtension('WEBGL_lose_context')?.loseContext()
  })
  attempt(() => {
    const gl = document.createElement('canvas').getContext('webgl')
    out.webgl = !!gl
    if (!gl) return
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    out.renderer = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '') || undefined
    out.vendor = String(gl.getParameter(info ? info.UNMASKED_VENDOR_WEBGL : gl.VENDOR) || '') || undefined
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  })
  return out
}

export default function BrowserInfoTool() {
  const [tick, setTick] = useState(0)
  const [hints, setHints] = useState(null)
  const [storage, setStorage] = useState(null)
  const [persisted, setPersisted] = useState(undefined)
  const gl = useMemo(() => probeWebGL(), [])

  // Refresh when the window, network or display preferences change.
  useEffect(() => {
    let frame = 0
    const refresh = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => setTick(t => t + 1))
    }
    const events = ['resize', 'online', 'offline', 'languagechange']
    events.forEach(name => window.addEventListener(name, refresh))
    const lists = WATCHED_QUERIES.map(q => attempt(() => window.matchMedia(q))).filter(Boolean)
    lists.forEach(list => list.addEventListener?.('change', refresh))
    const orientation = window.screen?.orientation
    orientation?.addEventListener?.('change', refresh)
    const connection = navigator.connection
    connection?.addEventListener?.('change', refresh)
    return () => {
      cancelAnimationFrame(frame)
      events.forEach(name => window.removeEventListener(name, refresh))
      lists.forEach(list => list.removeEventListener?.('change', refresh))
      orientation?.removeEventListener?.('change', refresh)
      connection?.removeEventListener?.('change', refresh)
    }
  }, [])

  // Details the browser shares only when asked: Client Hints and the storage estimate.
  useEffect(() => {
    let live = true
    const nav = navigator
    attempt(() => nav.userAgentData?.getHighEntropyValues?.(HIGH_ENTROPY_HINTS)?.then(values => {
      if (live) setHints({ ...values, brands: plainBrands(values.brands), fullVersionList: plainBrands(values.fullVersionList) })
    }).catch(() => {}))
    attempt(() => nav.storage?.estimate?.()?.then(e => { if (live) setStorage({ usage: e.usage, quota: e.quota }) }).catch(() => {}))
    attempt(() => nav.storage?.persisted?.()?.then(p => { if (live) setPersisted(p) }).catch(() => {}))
    return () => { live = false }
  }, [])

  const snapshot = useMemo(() => {
    const base = collectSnapshot()
    return {
      ...base,
      uaData: base.uaData ? { ...base.uaData, ...(hints || {}) } : null,
      privacy: { ...base.privacy, storage: storage || undefined, persisted },
      gpu: { renderer: gl.renderer, vendor: gl.vendor },
    }
    // tick re-reads the live values after a change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, hints, storage, persisted, gl])
  const sections = useMemo(() => browserReport(snapshot), [snapshot])
  const features = useMemo(() => detectFeatures(window, gl), [gl])
  const text = useMemo(() => reportText(sections, features), [sections, features])
  const value = label => sections.flatMap(s => s.rows).find(r => r.label === label)?.value || 'Not reported'
  const supported = features.filter(f => f.supported).length

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <StatGrid
        color="#34495e"
        stats={[
          { label: 'Browser', value: value('Browser') },
          { label: 'Operating system', value: value('Operating system') },
          { label: 'Screen', value: value('Screen size'), hint: `Device pixel ratio ${value('Device pixel ratio')}` },
          { label: 'Browser window', value: value('Browser window (viewport)') },
        ]}
      />

      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        <CopyButton text={text} label="Copy everything" />
        <DownloadTextButton text={text} filename="browser-info.txt" label="Download as text" />
      </Box>

      {sections.map(section => (
        <Paper key={section.title} variant="outlined" sx={panelSx}>
          <Typography variant="subtitle1" component="h2" fontWeight={700}>{section.title}</Typography>
          <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'minmax(170px, 1fr) 2fr' }, columnGap: 2, rowGap: { xs: 0.25, sm: 1 }, m: 0 }}>
            {section.rows.map(row => (
              <React.Fragment key={row.label}>
                <Box component="dt" sx={{ color: 'text.secondary', fontSize: '0.85rem', mt: { xs: 1, sm: 0 } }}>{row.label}</Box>
                <Box component="dd" sx={{ m: 0, fontSize: '0.9rem', fontWeight: 500, wordBreak: 'break-word' }}>
                  {row.value}
                  {row.hint && <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>{row.hint}</Typography>}
                </Box>
              </React.Fragment>
            ))}
          </Box>
        </Paper>
      ))}

      <Paper variant="outlined" sx={panelSx}>
        <Typography variant="subtitle1" component="h2" fontWeight={700}>Web features ({supported} of {features.length} supported)</Typography>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          {features.map(f => (
            <Chip
              key={f.name}
              size="small"
              variant="outlined"
              color={f.supported ? 'success' : 'default'}
              label={`${f.supported ? '✓' : '✗'} ${f.name}`}
              aria-label={`${f.name}: ${f.supported ? 'supported' : 'not supported'}`}
              sx={{ opacity: f.supported ? 1 : 0.7 }}
            />
          ))}
        </Box>
        <Typography variant="caption" color="text.secondary">
          Supported means the browser offers the feature; some still ask your permission before a site can use it.
        </Typography>
      </Paper>

      <Typography variant="caption" color="text.secondary">
        Everything above is read by your browser on this page and is not sent anywhere. Any website can read most of it too, which is why
        browsers now round or hide some details, such as the exact system version or the amount of memory.
      </Typography>
    </Box>
  )
}
