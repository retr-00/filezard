// Screenshot Beautifier and its frame pages (ImageOpTool specs).
// One engine puts a screenshot in a plain window, browser, phone or laptop frame drawn
// from simple shapes (no real operating-system or device artwork), on a background with
// padding and a shadow. Sizes are shares of the screenshot, so the preview (a smaller
// copy) matches the download. frameLayout() is plain numbers, tested in Node; drawFrame()
// paints it.
import { preset } from '../util.js'
import { clampNumber, roundedRect, paintBackground, formatOption, qualityOption, mimeOf, qualityOf } from './image-make-draw.js'
import { MAX_SIDE, MAX_PIXELS } from './image-make-raster.js'

export const FRAMES = ['none', 'mac', 'windows', 'browser', 'phone', 'laptop']

const FRAME_LABELS = {
  none: 'No frame (rounded corners only)',
  mac: 'Mac-style window',
  windows: 'Windows-style window',
  browser: 'Browser window',
  phone: 'Phone',
  laptop: 'Laptop',
}

const THEMES = {
  light: { bar: '#eceef1', line: '#d3d6db', title: '#3a3f47', field: '#ffffff', fieldText: '#4b5058', glyph: '#5d636c', window: '#ffffff' },
  dark: { bar: '#2b2d31', line: '#1b1c1f', title: '#dcdee3', field: '#1b1c1f', fieldText: '#c7cad0', glyph: '#b5b9c0', window: '#1b1c1f' },
}

// Warm red, amber and green dots, as most window mockups show them.
export const DOT_COLOURS = ['#f2625a', '#f5b942', '#4fc256']

const DEVICE_COLOURS = {
  light: { body: '#d7d9dd', edge: '#b4b7bd', bezel: '#0c0c0e', base: '#d2d4d8', baseEdge: '#a7aab0', notch: '#b9bcc2', camera: '#1f2024' },
  dark: { body: '#2c2d31', edge: '#4a4c52', bezel: '#09090b', base: '#3b3c41', baseEdge: '#1f2023', notch: '#2b2c30', camera: '#141417' },
}

export const BACKGROUNDS = {
  none: { label: 'Transparent' },
  solid: { label: 'One colour' },
  sunset: { label: 'Sunset gradient', from: '#ff9a62', to: '#e0457b' },
  ocean: { label: 'Ocean gradient', from: '#2dd4bf', to: '#3b82f6' },
  grape: { label: 'Grape gradient', from: '#8b5cf6', to: '#ec4899' },
  meadow: { label: 'Meadow gradient', from: '#a3e635', to: '#10b981' },
  dusk: { label: 'Dusk gradient', from: '#475569', to: '#0f172a' },
  custom: { label: 'Gradient of your own colours' },
}

/** Background fill for paintBackground(). */
export function backgroundFor(o) {
  const key = BACKGROUNDS[o.background] ? o.background : 'none'
  if (key === 'none') return { type: 'none' }
  if (key === 'solid') return { type: 'solid', color: o.color1 || '#ffffff' }
  if (key === 'custom') return { type: 'gradient', from: o.color1 || '#ffffff', to: o.color2 || '#000000', angle: 135 }
  return { type: 'gradient', from: BACKGROUNDS[key].from, to: BACKGROUNDS[key].to, angle: 135 }
}

// Shadow sizes in units of 1 % of the screenshot width.
const SHADOWS = {
  none: null,
  soft: { blur: 2.2, y: 0.8, alpha: 0.22 },
  medium: { blur: 3.6, y: 1.4, alpha: 0.32 },
  strong: { blur: 5, y: 2.2, alpha: 0.45 },
}

export const CANVAS_RATIOS = { auto: null, '16:9': 16 / 9, '4:3': 4 / 3, '1:1': 1, '4:5': 4 / 5, '9:16': 9 / 16 }

const rect = (x, y, w, h, r = 0) => ({ x, y, w, h, r })
const transpose = b => ({ ...b, x: b.y, y: b.x, w: b.h, h: b.w })

/** Phone: body, bezel, screen, camera and buttons; buttons stand out on the long sides. */
function phoneParts(w, h) {
  const landscape = w > h
  const short = Math.min(w, h)
  const long = Math.max(w, h)
  const d = short / 100
  const edge = 1.1 * d
  const bezel = 3.2 * d
  const button = 0.7 * d
  const rs = 8 * d
  // Laid out upright (x across the short side), then turned for landscape screenshots.
  const bodyW = short + 2 * (bezel + edge)
  const bodyH = long + 2 * (bezel + edge)
  let parts = {
    body: rect(button, 0, bodyW, bodyH, rs + bezel + edge),
    bezel: rect(button + edge, edge, short + 2 * bezel, long + 2 * bezel, rs + bezel),
    screen: rect(button + edge + bezel, edge + bezel, short, long, rs),
    camera: { x: button + edge + bezel + short / 2, y: edge + bezel + 3.4 * d, r: 1.35 * d },
    buttons: [
      rect(button + bodyW, bodyH * 0.22, button, 9 * d, button / 2),
      rect(0, bodyH * 0.17, button, 6.5 * d, button / 2),
      rect(0, bodyH * 0.17 + 8 * d, button, 6.5 * d, button / 2),
    ],
  }
  let width = bodyW + 2 * button
  let height = bodyH
  if (landscape) {
    parts = {
      body: transpose(parts.body), bezel: transpose(parts.bezel), screen: transpose(parts.screen),
      camera: { x: parts.camera.y, y: parts.camera.x, r: parts.camera.r },
      buttons: parts.buttons.map(transpose),
    };
    [width, height] = [height, width]
  }
  return { width, height, ...parts }
}

/** Laptop: lid with bezel and camera, and a wider base with a thumb notch. */
function laptopParts(w, h) {
  const d = w / 100
  const rim = 0.45 * d
  const side = 2.2 * d
  const top = 3 * d
  const bottom = 3 * d
  const lidW = w + 2 * (side + rim)
  const lidH = h + top + bottom + 2 * rim
  const baseW = lidW * 1.16
  const baseH = 2.2 * d
  const lidX = (baseW - lidW) / 2
  return {
    width: baseW,
    height: lidH + baseH,
    lid: { ...rect(lidX, 0, lidW, lidH), radii: [2 * d, 2 * d, 0.6 * d, 0.6 * d] },
    bezel: { ...rect(lidX + rim, rim, lidW - 2 * rim, lidH - 2 * rim), radii: [2 * d - rim, 2 * d - rim, 0.3 * d, 0.3 * d] },
    screen: rect(lidX + rim + side, rim + top, w, h),
    camera: { x: baseW / 2, y: rim + top / 2, r: 0.35 * d },
    base: { ...rect(0, lidH, baseW, baseH), radii: [0.4 * d, 0.4 * d, 1.6 * d, 1.6 * d] },
    baseEdge: rect(0, lidH + baseH * 0.6, baseW, baseH * 0.4),
    notch: { ...rect((baseW - 14 * d) / 2, lidH, 14 * d, 0.8 * d), radii: [0, 0, 0.8 * d, 0.8 * d] },
  }
}

/**
 * The whole picture: canvas size, background, where the device sits (origin) and its parts
 * in device coordinates. scale is the preview scale (minimum sizes follow it).
 */
export function frameLayout(size, o, { scale = 1 } = {}) {
  const w = size.width
  const h = size.height
  const u = Math.max(w, 320 * scale) / 100
  const frame = FRAMES.includes(o.frame) ? o.frame : 'none'
  const theme = o.theme === 'dark' ? 'dark' : 'light'
  const radius = clampNumber(o.radius, 0, 10, 1.2) * u
  let device
  if (frame === 'phone') device = { type: 'phone', ...phoneParts(w, h) }
  else if (frame === 'laptop') device = { type: 'laptop', ...laptopParts(w, h) }
  else {
    const bar = frame === 'none' ? 0 : Math.round((frame === 'browser' ? 5 : frame === 'windows' ? 2.9 : 2.6) * u)
    device = { type: frame, width: w, height: h + bar, bar, radius: Math.min(radius, w / 2, (h + bar) / 2), screen: rect(0, bar, w, h), u }
  }
  const pad = (w * clampNumber(o.padding, 0, 40, 8)) / 100
  let width = device.width + 2 * pad
  let height = device.height + 2 * pad
  const ratio = CANVAS_RATIOS[o.aspect] ?? null
  if (ratio) {
    if (width / height > ratio) height = width / ratio
    else width = height * ratio
  }
  width = Math.max(1, Math.round(width))
  height = Math.max(1, Math.round(height))
  const s = SHADOWS[o.shadow] || null
  return {
    width, height, frame, theme, u,
    origin: { x: (width - device.width) / 2, y: (height - device.height) / 2 },
    device,
    background: backgroundFor(o),
    shadow: s && { blur: s.blur * u, offsetY: s.y * u, color: `rgba(0, 0, 0, ${s.alpha})` },
    title: String(frame === 'browser' ? (o.url ?? '') : (o.title ?? '')).trim(),
  }
}

/** Shrink factor that keeps a w × h result inside what browsers can draw (1 when it fits). */
export function fitFactor(width, height) {
  return Math.min(1, MAX_SIDE / Math.max(width, height), Math.sqrt(MAX_PIXELS / (width * height)))
}

// ── Drawing ──────────────────────────────────────────────────────────────

function ellipsize(ctx, text, maxWidth) {
  if (!text || maxWidth <= 0) return ''
  if (ctx.measureText(text).width <= maxWidth) return text
  const chars = Array.from(text)
  while (chars.length && ctx.measureText(`${chars.join('')}…`).width > maxWidth) chars.pop()
  return chars.length ? `${chars.join('')}…` : ''
}

/** The device outline, used for its shadow. */
function silhouette(ctx, L) {
  const d = L.device
  if (d.type === 'phone') {
    roundedRect(ctx, d.body.x, d.body.y, d.body.w, d.body.h, d.body.r)
  } else if (d.type === 'laptop') {
    roundedRect(ctx, d.lid.x, d.lid.y, d.lid.w, d.lid.h, d.lid.radii)
    roundedRect(ctx, d.base.x, d.base.y, d.base.w, d.base.h, d.base.radii)
  } else {
    roundedRect(ctx, 0, 0, d.width, d.height, d.radius)
  }
}

/**
 * Draws only the shadow of the device: the shape itself is drawn far to the left, off the
 * canvas, and the shadow is moved back under the device. Shadow sizes ignore the canvas
 * transform, so they are multiplied by drawScale.
 */
function castShadow(ctx, L, drawScale) {
  const away = 2 * (L.width + L.height)
  ctx.save()
  ctx.shadowColor = L.shadow.color
  ctx.shadowBlur = L.shadow.blur * drawScale
  ctx.shadowOffsetX = away * drawScale
  ctx.shadowOffsetY = L.shadow.offsetY * drawScale
  ctx.translate(-away, 0)
  ctx.beginPath()
  silhouette(ctx, L)
  ctx.fillStyle = '#000000'
  ctx.fill()
  ctx.restore()
}

function circle(ctx, x, y, r, color) {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fillStyle = color
  ctx.fill()
}

function drawDots(ctx, u, bar) {
  DOT_COLOURS.forEach((color, i) => circle(ctx, 1.7 * u + i * 1.9 * u, bar / 2, 0.56 * u, color))
}

function drawWindow(ctx, source, size, L) {
  const d = L.device
  const t = THEMES[L.theme]
  const { u, bar } = d
  ctx.save()
  ctx.beginPath()
  roundedRect(ctx, 0, 0, d.width, d.height, d.radius)
  ctx.clip()
  ctx.fillStyle = t.window
  ctx.fillRect(0, 0, d.width, d.height)
  if (bar) {
    ctx.fillStyle = t.bar
    ctx.fillRect(0, 0, d.width, bar)
    ctx.fillStyle = t.line
    ctx.fillRect(0, bar - Math.max(1, 0.08 * u), d.width, Math.max(1, 0.08 * u))
  }
  ctx.textBaseline = 'middle'
  if (d.type === 'mac') {
    drawDots(ctx, u, bar)
    if (L.title) {
      ctx.font = `600 ${1.05 * u}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`
      ctx.fillStyle = t.title
      ctx.textAlign = 'center'
      ctx.fillText(ellipsize(ctx, L.title, d.width - 16 * u), d.width / 2, bar / 2)
    }
  } else if (d.type === 'windows') {
    if (L.title) {
      ctx.font = `400 ${1.0 * u}px "Segoe UI", system-ui, Roboto, sans-serif`
      ctx.fillStyle = t.title
      ctx.textAlign = 'left'
      ctx.fillText(ellipsize(ctx, L.title, d.width - 16 * u), 1.4 * u, bar / 2)
    }
    // Minimise, maximise and close: a line, a square and a cross.
    const cell = 4.4 * u
    const g = 0.48 * u
    ctx.strokeStyle = t.glyph
    ctx.lineWidth = Math.max(1, 0.09 * u)
    const cy = bar / 2
    let cx = d.width - cell * 2.5
    ctx.beginPath()
    ctx.moveTo(cx - g, cy)
    ctx.lineTo(cx + g, cy)
    cx += cell
    ctx.rect(cx - g, cy - g, 2 * g, 2 * g)
    cx += cell
    ctx.moveTo(cx - g, cy - g)
    ctx.lineTo(cx + g, cy + g)
    ctx.moveTo(cx + g, cy - g)
    ctx.lineTo(cx - g, cy + g)
    ctx.stroke()
  } else if (d.type === 'browser') {
    drawDots(ctx, u, bar)
    // Back and forward arrows.
    ctx.strokeStyle = t.glyph
    ctx.lineWidth = Math.max(1, 0.14 * u)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    const cy = bar / 2
    const a = 0.45 * u
    for (const [x, dir] of [[7.6 * u, -1], [9.6 * u, 1]]) {
      ctx.beginPath()
      ctx.moveTo(x - dir * a / 2, cy - a)
      ctx.lineTo(x + dir * a / 2, cy)
      ctx.lineTo(x - dir * a / 2, cy + a)
      ctx.stroke()
    }
    // Address field with a padlock and the address.
    const fx = 11.5 * u
    const fw = Math.max(4 * u, d.width - fx - 2.5 * u)
    const fh = 2.8 * u
    ctx.beginPath()
    roundedRect(ctx, fx, cy - fh / 2, fw, fh, fh / 2)
    ctx.fillStyle = t.field
    ctx.fill()
    const lx = fx + 1.3 * u
    ctx.fillStyle = t.glyph
    ctx.fillRect(lx - 0.42 * u, cy - 0.1 * u, 0.84 * u, 0.66 * u)
    ctx.beginPath()
    ctx.arc(lx, cy - 0.12 * u, 0.28 * u, Math.PI, 0)
    ctx.lineWidth = Math.max(1, 0.12 * u)
    ctx.stroke()
    if (L.title) {
      ctx.font = `400 ${1.1 * u}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`
      ctx.fillStyle = t.fieldText
      ctx.textAlign = 'left'
      ctx.fillText(ellipsize(ctx, L.title, fw - 3.4 * u), lx + 1.2 * u, cy)
    }
  }
  ctx.drawImage(source, 0, bar, size.width, size.height)
  ctx.restore()
}

function drawPhone(ctx, source, size, L) {
  const d = L.device
  const c = DEVICE_COLOURS[L.theme]
  for (const b of d.buttons) {
    ctx.beginPath()
    roundedRect(ctx, b.x, b.y, b.w, b.h, b.r)
    ctx.fillStyle = c.edge
    ctx.fill()
  }
  ctx.beginPath()
  roundedRect(ctx, d.body.x, d.body.y, d.body.w, d.body.h, d.body.r)
  ctx.fillStyle = c.body
  ctx.fill()
  ctx.beginPath()
  roundedRect(ctx, d.bezel.x, d.bezel.y, d.bezel.w, d.bezel.h, d.bezel.r)
  ctx.fillStyle = c.bezel
  ctx.fill()
  ctx.save()
  ctx.beginPath()
  roundedRect(ctx, d.screen.x, d.screen.y, d.screen.w, d.screen.h, d.screen.r)
  ctx.clip()
  ctx.drawImage(source, d.screen.x, d.screen.y, size.width, size.height)
  ctx.restore()
  circle(ctx, d.camera.x, d.camera.y, d.camera.r, '#050506')
  circle(ctx, d.camera.x, d.camera.y, d.camera.r * 0.45, c.camera)
}

function drawLaptop(ctx, source, size, L) {
  const d = L.device
  const c = DEVICE_COLOURS[L.theme]
  ctx.beginPath()
  roundedRect(ctx, d.lid.x, d.lid.y, d.lid.w, d.lid.h, d.lid.radii)
  ctx.fillStyle = c.body
  ctx.fill()
  ctx.beginPath()
  roundedRect(ctx, d.bezel.x, d.bezel.y, d.bezel.w, d.bezel.h, d.bezel.radii)
  ctx.fillStyle = c.bezel
  ctx.fill()
  ctx.drawImage(source, d.screen.x, d.screen.y, size.width, size.height)
  circle(ctx, d.camera.x, d.camera.y, d.camera.r, c.camera)
  ctx.save()
  ctx.beginPath()
  roundedRect(ctx, d.base.x, d.base.y, d.base.w, d.base.h, d.base.radii)
  ctx.clip()
  ctx.fillStyle = c.base
  ctx.fillRect(d.base.x, d.base.y, d.base.w, d.base.h)
  ctx.fillStyle = c.baseEdge
  ctx.fillRect(d.baseEdge.x, d.baseEdge.y, d.baseEdge.w, d.baseEdge.h)
  ctx.restore()
  ctx.beginPath()
  roundedRect(ctx, d.notch.x, d.notch.y, d.notch.w, d.notch.h, d.notch.radii)
  ctx.fillStyle = c.notch
  ctx.fill()
}

export function drawFrame(ctx, source, size, L, drawScale = 1) {
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  paintBackground(ctx, L.width, L.height, L.background)
  ctx.save()
  ctx.translate(L.origin.x, L.origin.y)
  if (L.shadow) castShadow(ctx, L, drawScale)
  if (L.device.type === 'phone') drawPhone(ctx, source, size, L)
  else if (L.device.type === 'laptop') drawLaptop(ctx, source, size, L)
  else drawWindow(ctx, source, size, L)
  ctx.restore()
}

// ── Specs ────────────────────────────────────────────────────────────────

const windowFrames = ['none', 'mac', 'windows', 'browser']

export const screenshotBeautifier = {
  options: [
    { key: 'frame', label: 'Frame', type: 'select', default: 'mac', choices: FRAMES.map(value => ({ value, label: FRAME_LABELS[value] })) },
    { key: 'theme', label: 'Frame colour', type: 'select', default: 'light', choices: [{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }], show: v => v.frame !== 'none' },
    { key: 'title', label: 'Window title', type: 'text', default: '', placeholder: 'Optional', show: v => v.frame === 'mac' || v.frame === 'windows' },
    { key: 'url', label: 'Address bar text', type: 'text', default: 'example.com', show: v => v.frame === 'browser' },
    { key: 'radius', label: 'Corner rounding', type: 'range', min: 0, max: 10, step: 0.2, default: 1.2, unit: '% of width', show: v => windowFrames.includes(v.frame) },
    { key: 'background', label: 'Background', type: 'select', default: 'grape', choices: Object.entries(BACKGROUNDS).map(([value, b]) => ({ value, label: b.label })) },
    { key: 'color1', label: 'Background colour', type: 'color', default: '#f1f5f9', show: v => v.background === 'solid' || v.background === 'custom' },
    { key: 'color2', label: 'Second colour', type: 'color', default: '#94a3b8', show: v => v.background === 'custom' },
    { key: 'padding', label: 'Space around', type: 'range', min: 0, max: 40, default: 8, unit: '% of width' },
    {
      key: 'shadow', label: 'Shadow', type: 'select', default: 'medium',
      choices: [{ value: 'none', label: 'None' }, { value: 'soft', label: 'Soft' }, { value: 'medium', label: 'Medium' }, { value: 'strong', label: 'Strong' }],
    },
    {
      key: 'aspect', label: 'Canvas shape', type: 'select', default: 'auto',
      choices: [
        { value: 'auto', label: 'Fit the screenshot' },
        { value: '16:9', label: 'Wide 16:9 (slides, videos)' },
        { value: '4:3', label: 'Landscape 4:3' },
        { value: '1:1', label: 'Square 1:1' },
        { value: '4:5', label: 'Portrait 4:5 (feeds)' },
        { value: '9:16', label: 'Tall 9:16 (stories)' },
      ],
    },
    formatOption(['png', 'jpeg', 'webp']),
    qualityOption,
  ],
  notes: [
    'Frames are drawn from simple shapes; they suggest a window or device without copying any real one.',
    'A transparent background needs PNG or WebP. Results too large for a browser are scaled down to fit.',
  ],
  transform(size, o, { scale = 1 } = {}) {
    const layout = frameLayout(size, o, { scale })
    const k = fitFactor(layout.width, layout.height)
    return {
      width: Math.max(1, Math.floor(layout.width * k)),
      height: Math.max(1, Math.floor(layout.height * k)),
      draw(ctx, source, info) {
        if (k < 1) ctx.scale(k, k)
        drawFrame(ctx, source, size, layout, (info?.scale ?? 1) * k)
      },
    }
  },
  output: {
    type: o => mimeOf(o.format),
    quality: o => qualityOf(o),
    background: o => (o.background === 'solid' ? o.color1 : '#ffffff'),
    suffix: '_framed',
  },
}

const page = (frame, suffix, defaults, notes) => preset(screenshotBeautifier, {
  fixed: { frame },
  defaults: { background: 'none', padding: 5, shadow: 'soft', ...defaults },
  output: { ...screenshotBeautifier.output, suffix },
  notes: [notes, 'The transparent background and soft shadow look right on any page; pick a background to fill it.'],
})

export const browserMockup = page('browser', '_browser', {}, 'A plain browser window with an address bar, drawn from simple shapes.')
export const macWindowFrame = page('mac', '_window', {}, 'A window with three coloured dots and an optional title, in the style of a Mac, drawn from simple shapes.')
export const windowsWindowFrame = page('windows', '_window', {}, 'A window with a title and minimise, maximise and close signs, in the style of Windows, drawn from simple shapes.')
export const phoneMockup = page('phone', '_phone', { theme: 'dark', padding: 8 }, 'A generic phone drawn around your screenshot at its full size, so it is not cropped; only the rounded screen corners and a small camera dot cover its edges. Landscape screenshots get a sideways phone.')
export const laptopMockup = page('laptop', '_laptop', { theme: 'light', padding: 6 }, 'A generic laptop drawn around your screenshot, so nothing is cut off.')
