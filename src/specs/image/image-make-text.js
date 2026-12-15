// Add Caption to Image and Add Text to Image (ImageOpTool specs).
// Sizes are percentages of the picture, so the preview (a smaller copy) matches the
// download. Text is wrapped with the social group's wrapText(), which takes a measure
// function: the layout is tested in Node with a fake one and measured on a canvas in the
// browser. Only system fonts are used; nothing is downloaded.
import { wrapText, FONTS } from '../social/post-image.js'
import { clampNumber, roundedRect, rgba } from './image-make-draw.js'
import { measureText } from './image-make-raster.js'

export const FONT_STACKS = {
  ...FONTS,
  display: 'Impact, Haettenschweiler, "Arial Narrow Bold", "Arial Black", sans-serif',
}

export const FONT_CHOICES = [
  { value: 'sans', label: 'Sans serif (clean)' },
  { value: 'serif', label: 'Serif (classic)' },
  { value: 'display', label: 'Poster (tall and bold)' },
  { value: 'mono', label: 'Monospace (typewriter)' },
]

/** CSS font for canvas text. */
export function fontFor(o, sizePx) {
  return `${o.italic ? 'italic ' : ''}${o.bold ? 700 : 400} ${Math.round(sizePx * 100) / 100}px ${FONT_STACKS[o.font] || FONT_STACKS.sans}`
}

const defaultMeasure = (text, font, sizePx) => measureText(text, font, sizePx)

// ── Add caption ──────────────────────────────────────────────────────────

/**
 * Caption layout: output size, where the picture goes and the band with its lines.
 * Below or above adds a band to the picture; "over" places it on the picture.
 */
export function captionPlan(size, o, measure = defaultMeasure) {
  const W = size.width
  const fontPx = Math.max(1, (W * clampNumber(o.size, 1, 20, 5)) / 100)
  const pad = (fontPx * clampNumber(o.padding, 0, 300, 60)) / 100
  const lineHeight = fontPx * 1.3
  const font = fontFor(o, fontPx)
  const text = String(o.text ?? '').trim()
  const lines = text ? wrapText(text, Math.max(1, W - 2 * pad), s => measure(s, font, fontPx)) : []
  if (!lines.length) return { width: W, height: size.height, imageY: 0, band: null, lines: [] }
  const overlay = o.position === 'over-bottom' || o.position === 'over-top'
  const bottom = o.position === 'below' || o.position === 'over-bottom'
  const bandHeight = Math.round(lines.length * lineHeight + 2 * pad)
  const height = overlay ? size.height : size.height + bandHeight
  const band = { y: bottom ? height - Math.min(bandHeight, height) : 0, height: Math.min(bandHeight, height), overlay }
  const x = o.align === 'left' ? pad : o.align === 'right' ? W - pad : W / 2
  return {
    width: W,
    height,
    imageY: overlay || bottom ? 0 : bandHeight,
    band,
    lines: lines.map((line, i) => ({ text: line, x, y: band.y + pad + lineHeight * (i + 0.5) })),
    font,
    align: o.align === 'left' || o.align === 'right' ? o.align : 'center',
  }
}

export function drawCaption(ctx, source, size, plan, o) {
  ctx.drawImage(source, 0, plan.imageY, size.width, size.height)
  if (!plan.band) return
  ctx.fillStyle = rgba(o.background || '#ffffff', plan.band.overlay ? clampNumber(o.opacity, 0, 100, 70) / 100 : 1)
  ctx.fillRect(0, plan.band.y, plan.width, plan.band.height)
  ctx.fillStyle = o.color || '#111111'
  ctx.font = plan.font
  ctx.textAlign = plan.align
  ctx.textBaseline = 'middle'
  for (const line of plan.lines) ctx.fillText(line.text, line.x, line.y)
}

export const addCaption = {
  options: [
    { key: 'text', label: 'Caption', type: 'textarea', rows: 2, default: 'Your caption goes here', wide: true, help: 'Long captions wrap onto more lines. Press Enter for a new line.' },
    {
      key: 'position', label: 'Where', type: 'select', default: 'below',
      choices: [
        { value: 'below', label: 'In a band below the picture' },
        { value: 'above', label: 'In a band above the picture' },
        { value: 'over-bottom', label: 'Over the bottom of the picture' },
        { value: 'over-top', label: 'Over the top of the picture' },
      ],
    },
    { key: 'align', label: 'Alignment', type: 'select', default: 'center', choices: [{ value: 'left', label: 'Left' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Right' }] },
    { key: 'font', label: 'Font', type: 'select', default: 'sans', choices: FONT_CHOICES },
    { key: 'size', label: 'Text size', type: 'range', min: 1, max: 20, step: 0.5, default: 5, unit: '% of width' },
    { key: 'bold', label: 'Bold', type: 'toggle', default: false },
    { key: 'italic', label: 'Italic', type: 'toggle', default: false },
    { key: 'color', label: 'Text colour', type: 'color', default: '#111111' },
    { key: 'background', label: 'Band colour', type: 'color', default: '#ffffff' },
    { key: 'opacity', label: 'Band opacity', type: 'range', min: 0, max: 100, default: 70, unit: '%', show: v => v.position === 'over-bottom' || v.position === 'over-top' },
    { key: 'padding', label: 'Space around the text', type: 'range', min: 0, max: 300, step: 10, default: 60, unit: '% of text size' },
  ],
  notes: 'Text sizes are a share of the picture width, so every picture in a batch gets the same look. Fonts come from your device.',
  transform(size, o) {
    const plan = captionPlan(size, o)
    return { width: plan.width, height: plan.height, draw: (ctx, source) => drawCaption(ctx, source, size, plan, o) }
  },
  output: { type: 'keep', suffix: '_caption' },
}

// ── Add text ─────────────────────────────────────────────────────────────

const POSITIONS = [
  ['top-left', 'Top left'], ['top', 'Top centre'], ['top-right', 'Top right'],
  ['left', 'Middle left'], ['center', 'Centre'], ['right', 'Middle right'],
  ['bottom-left', 'Bottom left'], ['bottom', 'Bottom centre'], ['bottom-right', 'Bottom right'],
]

/** Top-left corner of a w × h block placed in a W × H picture at a named position. */
export function placeBlock(W, H, w, h, position, margin) {
  const p = String(position || 'center')
  const x = p.endsWith('left') ? margin : p.endsWith('right') ? W - margin - w : (W - w) / 2
  const y = p.startsWith('top') ? margin : p.startsWith('bottom') ? H - margin - h : (H - h) / 2
  return { x, y }
}

/** Text block layout for Add Text to Image. */
export function textPlan(size, o, measure = defaultMeasure) {
  const W = size.width
  const H = size.height
  const fontPx = Math.max(1, (W * clampNumber(o.size, 1, 40, 8)) / 100)
  const lineHeight = fontPx * 1.2
  const margin = (Math.min(W, H) * clampNumber(o.margin, 0, 40, 5)) / 100
  const boxPad = o.box ? fontPx * 0.35 : 0
  const font = fontFor(o, fontPx)
  const width = s => measure(s, font, fontPx)
  const text = String(o.text ?? '').replace(/^\s*\n+|\n+\s*$/g, '')
  const lines = text.trim() ? wrapText(text, Math.max(fontPx, W - 2 * margin - 2 * boxPad), width) : []
  if (!lines.length) return { lines: [], font, fontPx }
  const textWidth = Math.max(...lines.map(width))
  const blockW = textWidth + 2 * boxPad
  const blockH = lines.length * lineHeight + 2 * boxPad
  const { x, y } = placeBlock(W, H, blockW, blockH, o.position, margin)
  const p = String(o.position || 'center')
  const align = p.endsWith('left') ? 'left' : p.endsWith('right') ? 'right' : 'center'
  const textX = align === 'left' ? x + boxPad : align === 'right' ? x + blockW - boxPad : x + blockW / 2
  return {
    font, fontPx, align,
    block: { x, y, w: blockW, h: blockH, radius: fontPx * 0.25 },
    lines: lines.map((line, i) => ({ text: line, x: textX, y: y + boxPad + lineHeight * (i + 0.5) })),
    angle: (clampNumber(o.rotate, -180, 180, 0) * Math.PI) / 180,
  }
}

const OUTLINE = { none: 0, thin: 0.06, thick: 0.12 }

export function drawText(ctx, source, size, plan, o, drawScale = 1) {
  ctx.drawImage(source, 0, 0, size.width, size.height)
  if (!plan.lines.length) return
  const { block } = plan
  ctx.save()
  ctx.translate(block.x + block.w / 2, block.y + block.h / 2)
  ctx.rotate(plan.angle)
  ctx.translate(-(block.x + block.w / 2), -(block.y + block.h / 2))
  if (o.box) {
    ctx.fillStyle = rgba(o.boxColor || '#000000', clampNumber(o.boxOpacity, 0, 100, 60) / 100)
    ctx.beginPath()
    roundedRect(ctx, block.x, block.y, block.w, block.h, block.radius)
    ctx.fill()
  }
  ctx.globalAlpha = clampNumber(o.opacity, 0, 100, 100) / 100
  ctx.font = plan.font
  ctx.textAlign = plan.align
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  const outline = OUTLINE[o.outline] || 0
  if (o.shadow) {
    // Shadows ignore the canvas scale, so they are sized for what is drawn now.
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)'
    ctx.shadowBlur = plan.fontPx * 0.15 * drawScale
    ctx.shadowOffsetX = plan.fontPx * 0.04 * drawScale
    ctx.shadowOffsetY = plan.fontPx * 0.06 * drawScale
  }
  if (outline) {
    ctx.strokeStyle = o.outlineColor || '#000000'
    ctx.lineWidth = plan.fontPx * outline * 2
    for (const line of plan.lines) ctx.strokeText(line.text, line.x, line.y)
    ctx.shadowColor = 'rgba(0, 0, 0, 0)'
  }
  ctx.fillStyle = o.color || '#ffffff'
  for (const line of plan.lines) ctx.fillText(line.text, line.x, line.y)
  ctx.restore()
}

export const addText = {
  options: [
    { key: 'text', label: 'Text', type: 'textarea', rows: 2, default: 'Your text here', wide: true, help: 'Press Enter for a new line. Long lines wrap to fit the picture.' },
    { key: 'position', label: 'Position', type: 'select', default: 'bottom', choices: POSITIONS.map(([value, label]) => ({ value, label })) },
    { key: 'margin', label: 'Distance from the edge', type: 'range', min: 0, max: 40, default: 5, unit: '%' },
    { key: 'font', label: 'Font', type: 'select', default: 'sans', choices: FONT_CHOICES },
    { key: 'size', label: 'Text size', type: 'range', min: 1, max: 40, step: 0.5, default: 8, unit: '% of width' },
    { key: 'bold', label: 'Bold', type: 'toggle', default: true },
    { key: 'italic', label: 'Italic', type: 'toggle', default: false },
    { key: 'color', label: 'Text colour', type: 'color', default: '#ffffff' },
    { key: 'opacity', label: 'Text opacity', type: 'range', min: 10, max: 100, default: 100, unit: '%' },
    {
      key: 'outline', label: 'Outline', type: 'select', default: 'thin',
      choices: [{ value: 'none', label: 'None' }, { value: 'thin', label: 'Thin' }, { value: 'thick', label: 'Thick' }],
      help: 'An outline keeps light text readable on busy photos.',
    },
    { key: 'outlineColor', label: 'Outline colour', type: 'color', default: '#000000', show: v => v.outline !== 'none' },
    { key: 'shadow', label: 'Drop shadow', type: 'toggle', default: false },
    { key: 'box', label: 'Box behind the text', type: 'toggle', default: false },
    { key: 'boxColor', label: 'Box colour', type: 'color', default: '#000000', show: v => v.box },
    { key: 'boxOpacity', label: 'Box opacity', type: 'range', min: 0, max: 100, default: 60, unit: '%', show: v => v.box },
    { key: 'rotate', label: 'Rotation', type: 'range', min: -90, max: 90, default: 0, unit: '°' },
  ],
  notes: 'Sizes are a share of the picture, so a batch of photos gets matching text. Fonts come from your device; nothing is downloaded.',
  transform(size, o) {
    const plan = textPlan(size, o)
    return { width: size.width, height: size.height, draw: (ctx, source, info) => drawText(ctx, source, size, plan, o, info?.scale ?? 1) }
  },
  output: { type: 'keep', suffix: '_text' },
}
