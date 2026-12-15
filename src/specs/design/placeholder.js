// Placeholder image generator (VisualTool spec): a box of any size with its
// dimensions or a label, as SVG, PNG or a data URI for mock-ups and wireframes.
// Text uses system fonts, so nothing is downloaded.
import { readColor, cssColor } from './color.js'
import { fmt, escapeXml, svgDataUri, SYSTEM_FONTS, FONT_CHOICES } from './shared.js'

// Average glyph width as a share of the font size, used to fit the label.
const CHAR_WIDTH = { sans: 0.58, serif: 0.55, mono: 0.62, rounded: 0.6, display: 0.48 }

/** Text size that fits `text` inside a width × height box (when no size is given). */
export function fitFontSize(text, width, height, font = 'sans') {
  const chars = Math.max(1, [...text].length)
  const byWidth = (width * 0.82) / (chars * (CHAR_WIDTH[font] || 0.58))
  const byHeight = height * 0.3
  return Math.max(1, Math.floor(Math.min(byWidth, byHeight)))
}

/** The SVG markup for a set of options. */
export function placeholderSvg(o) {
  const width = Math.round(o.width)
  const height = Math.round(o.height)
  const bg = cssColor(readColor(o.background, 'Background colour'))
  const fg = cssColor(readColor(o.color, 'Text colour'))
  const label = String(o.text ?? '').trim() || `${width} × ${height}`
  const size = Number(o.fontSize) > 0 ? Number(o.fontSize) : fitFontSize(label, width, height, o.font)
  const family = SYSTEM_FONTS[o.font] || SYSTEM_FONTS.sans
  const cross = o.cross
    ? `<path d="M0 0L${width} ${height}M${width} 0L0 ${height}" stroke="${fg}" stroke-opacity="0.25" stroke-width="${fmt(Math.max(1, Math.min(width, height) / 200), 1)}"/>`
    : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<rect width="${width}" height="${height}" fill="${bg}"/>${cross}` +
    `<text x="50%" y="50%" dy=".35em" text-anchor="middle" fill="${fg}" font-family="${escapeXml(family)}" font-size="${fmt(size, 1)}" font-weight="600">${escapeXml(label)}</text>` +
    '</svg>'
}

export const placeholderImage = {
  options: [
    { key: 'width', label: 'Width', type: 'number', min: 1, max: 4000, default: 1200, unit: 'px' },
    { key: 'height', label: 'Height', type: 'number', min: 1, max: 4000, default: 630, unit: 'px' },
    { key: 'background', label: 'Background colour', type: 'color', default: '#cbd5e1' },
    { key: 'color', label: 'Text colour', type: 'color', default: '#475569' },
    { key: 'text', label: 'Label', type: 'text', default: '', placeholder: 'Leave blank to show the size', wide: true },
    { key: 'fontSize', label: 'Text size', type: 'number', min: 0, max: 2000, default: 0, unit: 'px', help: '0 picks a size that fits.' },
    { key: 'font', label: 'Font', type: 'select', default: 'sans', choices: FONT_CHOICES },
    { key: 'cross', label: 'Draw diagonal lines (wireframe style)', type: 'toggle', default: false },
  ],
  render(o) {
    const svg = placeholderSvg(o)
    const uri = svgDataUri(svg)
    const alt = escapeXml(String(o.text ?? '').trim() || 'Placeholder image')
    return {
      svg,
      code: [
        { label: 'SVG', text: svg, filename: 'placeholder.svg', type: 'image/svg+xml' },
        { label: 'Data URI (paste into src or url())', text: uri },
        { label: 'HTML', text: `<img src="${uri}" width="${Math.round(o.width)}" height="${Math.round(o.height)}" alt="${alt}">` },
      ],
    }
  },
  filename: 'placeholder',
}
