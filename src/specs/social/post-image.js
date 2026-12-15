// Social Post Image Maker and Open Graph Image Maker (VisualTool canvas specs).
// Headline and quote cards in social sizes. Text wraps and shrinks to fit, using the
// fonts already on the device (nothing is downloaded). The Open Graph page also writes
// the <meta> tags that point to the finished image.
// The layout maths (wrapText, fitText) takes a measure function, so it is tested in
// Node with a fake one; paintCard() is tested with a recording context.
import { graphemes } from '../text/spec-utils.js'
import { preset } from '../util.js'

export const CARD_SIZES = [
  { value: 'square', label: 'Square post (1080 × 1080)', width: 1080, height: 1080 },
  { value: 'portrait', label: 'Portrait post, 4:5 (1080 × 1350)', width: 1080, height: 1350 },
  { value: 'story', label: 'Story or reel, 9:16 (1080 × 1920)', width: 1080, height: 1920 },
  { value: 'landscape', label: 'Landscape post, 16:9 (1600 × 900)', width: 1600, height: 900 },
  { value: 'og', label: 'Link preview / Open Graph (1200 × 630)', width: 1200, height: 630 },
  { value: 'pin', label: 'Pin, 2:3 (1000 × 1500)', width: 1000, height: 1500 },
]

// System font stacks only: no web fonts are fetched.
export const FONTS = {
  sans: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  serif: 'Georgia, Cambria, "Times New Roman", Times, serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
}

export const MAX_TITLE = 280
export const MAX_SECOND = 300

const clamp = (n, lo, hi, fallback = lo) => {
  const x = n === '' || n === null || typeof n === 'boolean' ? NaN : Number(n)
  return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : fallback
}

/** Shortens text to `max` characters, ending with "…". */
export function limitText(text, max) {
  const chars = graphemes(String(text || '').trim())
  return chars.length > max ? `${chars.slice(0, max - 1).join('').trimEnd()}…` : chars.join('')
}

/**
 * Wraps text into lines no wider than maxWidth. Lines break at spaces; a word wider
 * than a line breaks between characters. Line breaks in the text are kept.
 */
export function wrapText(text, maxWidth, measure) {
  const lines = []
  for (const paragraph of String(text).replace(/\r\n?/g, '\n').split('\n')) {
    const words = paragraph.split(/\s+/u).filter(Boolean)
    if (!words.length) { lines.push(''); continue }
    let line = ''
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word
      if (measure(candidate) <= maxWidth) { line = candidate; continue }
      if (line) lines.push(line)
      line = ''
      if (measure(word) <= maxWidth) { line = word; continue }
      for (const ch of graphemes(word)) {
        if (line && measure(line + ch) > maxWidth) { lines.push(line); line = ch } else line += ch
      }
    }
    if (line) lines.push(line)
  }
  // Blank lines at the start or end only take up room.
  while (lines.length && lines[0] === '') lines.shift()
  while (lines.length && lines[lines.length - 1] === '') lines.pop()
  return lines
}

function ellipsize(line, maxWidth, measure) {
  const chars = graphemes(line)
  while (chars.length && measure(`${chars.join('')}…`) > maxWidth) chars.pop()
  return `${chars.join('').trimEnd()}…`
}

/**
 * The largest font size (from maxSize down to minSize) at which text fits in maxLines
 * lines and maxHeight pixels. If nothing fits, the smallest size is used and the last
 * line ends with "…". measureAt(size, text) returns the width of text at that size.
 */
export function fitText(text, { maxWidth, maxHeight, maxLines, maxSize, minSize = 12, lineHeight = 1.2, measureAt }) {
  const top = Math.max(minSize, Math.floor(maxSize))
  if (!String(text).trim()) return { size: top, lines: [] }
  const step = Math.max(1, Math.round(top / 40))
  for (let size = top; size >= minSize; size -= step) {
    const lines = wrapText(text, maxWidth, s => measureAt(size, s))
    if (lines.length <= maxLines && lines.length * size * lineHeight <= maxHeight) return { size, lines }
  }
  const size = minSize
  const measure = s => measureAt(size, s)
  const all = wrapText(text, maxWidth, measure)
  const room = Math.max(1, Math.min(maxLines, Math.floor(maxHeight / (size * lineHeight))))
  if (all.length <= room) return { size, lines: all }
  const lines = all.slice(0, room)
  lines[room - 1] = ellipsize(lines[room - 1], maxWidth, measure)
  return { size, lines, truncated: true }
}

export function cardSize(o) {
  const size = CARD_SIZES.find(s => s.value === o.size) || CARD_SIZES[0]
  return { width: size.width, height: size.height }
}

/** Paints the card. ctx is a 2D canvas context already sized to cardSize(o). */
export function paintCard(ctx, o, { width: W, height: H }) {
  const base = Math.min(W, H)
  const pad = Math.round((base * clamp(o.padding, 4, 16, 8)) / 100)
  const scale = clamp(o.textSize, 50, 150, 100) / 100
  const family = FONTS[o.font] || FONTS.sans
  const quote = o.layout === 'quote'
  const left = o.layout === 'left'

  // Background
  if (o.background === 'gradient') {
    const gradient = ctx.createLinearGradient(0, 0, W, H)
    try {
      gradient.addColorStop(0, o.color1)
      gradient.addColorStop(1, o.color2)
      ctx.fillStyle = gradient
    } catch {
      // A colour the browser cannot read, such as a half-typed "#12", throws here: paint one colour
      // instead (an unreadable fillStyle is ignored), so the card stays visible while someone types.
      ctx.fillStyle = o.color1
    }
  } else ctx.fillStyle = o.color1
  ctx.fillRect(0, 0, W, H)

  // Measurements
  const titleFont = size => `${quote ? 'italic 600' : '700'} ${size}px ${family}`
  const bodyFont = size => `400 ${size}px ${family}`
  const footFont = size => `600 ${size}px ${family}`
  const measureWith = font => (size, text) => {
    ctx.font = font(size)
    return ctx.measureText(text).width
  }
  const bar = left && o.accentBar ? Math.max(4, Math.round(base * 0.014)) : 0
  const textLeft = pad + (bar ? bar + Math.round(base * 0.045) : 0)
  const maxWidth = left ? W - textLeft - pad : W - 2 * pad
  const footer = limitText(o.footer, 80)
  const footSize = Math.max(12, Math.round(base * 0.034))
  const footRoom = footer ? Math.round(footSize * 2.4) : 0
  const markSize = quote ? Math.round(base * 0.22) : 0
  const markRoom = quote ? Math.round(markSize * 0.55) : 0
  const ruleRoom = !left && !quote && o.accentBar ? Math.round(base * 0.06) : 0
  const areaTop = pad + markRoom + ruleRoom
  const areaHeight = Math.max(1, H - areaTop - pad - footRoom)

  const titleText = limitText(o.title, MAX_TITLE)
  let secondText = limitText(quote ? o.author : o.subtitle, MAX_SECOND)
  if (quote && secondText && !/^[—–-]/.test(secondText)) secondText = `— ${secondText}`

  const titleLine = 1.15
  const bodyLine = 1.3
  const title = fitText(titleText, {
    maxWidth,
    maxHeight: areaHeight * (secondText ? 0.72 : 1),
    maxLines: 8,
    maxSize: base * 0.1 * scale,
    minSize: Math.max(12, Math.round(base * 0.028)),
    lineHeight: titleLine,
    measureAt: measureWith(titleFont),
  })
  const titleHeight = title.lines.length * title.size * titleLine
  const gap = secondText && title.lines.length ? Math.round(title.size * 0.55) : 0
  const second = secondText
    ? fitText(secondText, {
        maxWidth,
        maxHeight: Math.max(12, areaHeight - titleHeight - gap),
        maxLines: 4,
        maxSize: Math.max(12, Math.min(title.size * 0.55, base * 0.05 * scale)),
        minSize: 12,
        lineHeight: bodyLine,
        measureAt: measureWith(bodyFont),
      })
    : { size: 0, lines: [] }
  const blockHeight = titleHeight + gap + second.lines.length * second.size * bodyLine
  const top = areaTop + Math.max(0, (areaHeight - blockHeight) / 2)
  const x = left ? textLeft : W / 2

  ctx.textBaseline = 'top'
  ctx.textAlign = left ? 'left' : 'center'

  // Accent: a bar beside left-aligned text, a short rule above centred text, or a quote mark.
  ctx.fillStyle = o.accent
  if (bar && blockHeight > 0) ctx.fillRect(pad, top, bar, blockHeight)
  if (ruleRoom && blockHeight > 0) {
    const ruleWidth = Math.round(base * 0.12)
    ctx.fillRect(W / 2 - ruleWidth / 2, top - ruleRoom + Math.round(ruleRoom * 0.3), ruleWidth, Math.max(3, Math.round(base * 0.01)))
  }
  if (quote) {
    ctx.font = `700 ${markSize}px ${FONTS.serif}`
    ctx.fillText('“', W / 2, top - markRoom)
  }

  // Text
  ctx.fillStyle = o.textColor
  ctx.font = titleFont(title.size)
  title.lines.forEach((line, i) => ctx.fillText(line, x, top + i * title.size * titleLine))
  if (second.lines.length) {
    ctx.save()
    ctx.globalAlpha = 0.85
    ctx.font = bodyFont(second.size)
    const secondTop = top + titleHeight + gap
    second.lines.forEach((line, i) => ctx.fillText(line, x, secondTop + i * second.size * bodyLine))
    ctx.restore()
  }
  if (footer) {
    ctx.save()
    ctx.globalAlpha = 0.75
    const measureFooter = text => measureWith(footFont)(footSize, text)
    const shown = measureFooter(footer) <= maxWidth ? footer : ellipsize(footer, maxWidth, measureFooter)
    ctx.font = footFont(footSize)
    ctx.fillText(shown, left ? textLeft : W / 2, H - pad - footSize)
    ctx.restore()
  }
  return { title, second }
}

const escapeAttr = text => String(text).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** The <meta> tags for an Open Graph image. */
export function ogTags(o) {
  const title = String(o.title || '').trim().replace(/\s+/g, ' ')
  const description = String((o.layout === 'quote' ? o.author : o.subtitle) || '').trim().replace(/\s+/g, ' ')
  const image = String(o.imageUrl || '').trim() || 'https://example.com/og-image.png'
  const { width, height } = cardSize(o)
  return [
    title && `<meta property="og:title" content="${escapeAttr(title)}">`,
    description && `<meta property="og:description" content="${escapeAttr(description)}">`,
    `<meta property="og:image" content="${escapeAttr(image)}">`,
    `<meta property="og:image:width" content="${width}">`,
    `<meta property="og:image:height" content="${height}">`,
    title && `<meta property="og:image:alt" content="${escapeAttr(title)}">`,
    '<meta name="twitter:card" content="summary_large_image">',
  ].filter(Boolean).join('\n')
}

// Colour sets for Shuffle: [background, second colour, text, accent]. Decoration only.
export const PALETTES = [
  ['#0f172a', '#334155', '#f8fafc', '#f59e0b'],
  ['#fef3c7', '#fde68a', '#1f2937', '#b45309'],
  ['#134e4a', '#0f766e', '#f0fdfa', '#fca5a5'],
  ['#3b0764', '#6b21a8', '#faf5ff', '#f0abfc'],
  ['#fafafa', '#e5e7eb', '#111827', '#d6336c'],
  ['#1c1917', '#44403c', '#fafaf9', '#fb923c'],
  ['#ecfeff', '#cffafe', '#083344', '#0e7490'],
  ['#fff1f2', '#ffe4e6', '#4c0519', '#e11d48'],
  ['#052e16', '#166534', '#f0fdf4', '#facc15'],
  ['#1e1b4b', '#4338ca', '#eef2ff', '#a5b4fc'],
]

export const socialPostImage = {
  options: [
    { key: 'size', label: 'Size', type: 'select', default: 'square', wide: true, choices: CARD_SIZES.map(s => ({ value: s.value, label: s.label })) },
    {
      key: 'layout', label: 'Layout', type: 'select', default: 'left', choices: [
        { value: 'left', label: 'Headline, left-aligned' },
        { value: 'center', label: 'Headline, centred' },
        { value: 'quote', label: 'Quote' },
      ],
    },
    {
      key: 'font', label: 'Font', type: 'select', default: 'sans', choices: [
        { value: 'sans', label: 'Sans serif' },
        { value: 'serif', label: 'Serif' },
        { value: 'mono', label: 'Monospace' },
      ],
      help: 'Uses this device’s fonts, so nothing is downloaded.',
    },
    { key: 'title', label: 'Headline or quote', type: 'textarea', rows: 2, default: 'Five small habits that make busy mornings easier', help: 'The text shrinks to fit. Press Enter for a new line.' },
    { key: 'subtitle', label: 'Smaller text (optional)', type: 'textarea', rows: 2, default: 'A practical guide for people who press snooze', show: v => v.layout !== 'quote' },
    { key: 'author', label: 'Who said it (optional)', type: 'text', default: '', show: v => v.layout === 'quote' },
    { key: 'footer', label: 'Name, handle or website (optional)', type: 'text', default: '@yourname' },
    { key: 'background', label: 'Background', type: 'select', default: 'gradient', choices: [{ value: 'solid', label: 'One colour' }, { value: 'gradient', label: 'Gradient' }] },
    { key: 'color1', label: 'Background colour', type: 'color', default: PALETTES[0][0] },
    { key: 'color2', label: 'Second colour', type: 'color', default: PALETTES[0][1], show: v => v.background === 'gradient' },
    { key: 'textColor', label: 'Text colour', type: 'color', default: PALETTES[0][2] },
    { key: 'accent', label: 'Accent colour', type: 'color', default: PALETTES[0][3] },
    { key: 'accentBar', label: 'Accent line', type: 'toggle', default: true, show: v => v.layout !== 'quote' },
    { key: 'textSize', label: 'Text size', type: 'range', min: 50, max: 150, default: 100, unit: '%' },
    { key: 'padding', label: 'Margin', type: 'range', min: 4, max: 16, default: 8, unit: '%' },
    {
      key: 'imageUrl', label: 'Where the image will live', type: 'text', default: '', placeholder: 'https://example.com/og-image.png', wide: true,
      show: v => v.size === 'og', help: 'After you upload the PNG to your site, put its full address here to complete the tags below.',
    },
  ],
  canvas: { size: cardSize, paint: paintCard },
  render(o) {
    if (o.size !== 'og') return {}
    return { code: [{ label: 'Tags for your page’s <head>', text: ogTags(o), filename: 'og-tags.html', type: 'text/html' }] }
  },
  // Decoration only, so Math.random is fine here.
  randomize(o) {
    const [color1, color2, textColor, accent] = PALETTES[Math.floor(Math.random() * PALETTES.length)]
    return { ...o, color1, color2, textColor, accent, background: Math.random() < 0.7 ? 'gradient' : 'solid' }
  },
  filename: 'social-post',
}

export const openGraphImage = preset(socialPostImage, {
  fixed: { size: 'og' },
  defaults: {
    title: 'How we cut our page load time in half',
    subtitle: 'Lessons from a year of performance work',
    footer: 'example.com',
  },
  filename: 'og-image',
})
