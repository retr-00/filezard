/**
 * Helpers for working out what font a piece of PDF text uses.
 * pdf.js only resolves fonts after a page's operator list has been built
 * (render() or getOperatorList()), so call these afterwards.
 */

const KNOWN_FAMILIES = [
  [/timesnewroman|times-?roman|^times/i, 'Times New Roman'],
  [/arial/i, 'Arial'],
  [/helvetica/i, 'Arial'],
  [/calibri/i, 'Calibri'],
  [/cambria/i, 'Cambria'],
  [/georgia/i, 'Georgia'],
  [/verdana/i, 'Verdana'],
  [/tahoma/i, 'Tahoma'],
  [/trebuchet/i, 'Trebuchet MS'],
  [/garamond/i, 'Garamond'],
  [/bookantiqua/i, 'Book Antiqua'],
  [/palatino/i, 'Palatino Linotype'],
  [/century ?gothic/i, 'Century Gothic'],
  [/couriernew|^courier/i, 'Courier New'],
  [/consolas/i, 'Consolas'],
  [/segoe ?ui/i, 'Segoe UI'],
  [/aptos/i, 'Aptos'],
  [/roboto/i, 'Roboto'],
  [/open ?sans/i, 'Open Sans'],
  [/lato/i, 'Lato'],
  [/montserrat/i, 'Montserrat'],
  [/source ?sans/i, 'Source Sans Pro'],
  [/noto ?sans/i, 'Noto Sans'],
  [/noto ?serif/i, 'Noto Serif'],
  [/dejavu ?sans ?mono/i, 'DejaVu Sans Mono'],
  [/dejavu ?serif/i, 'DejaVu Serif'],
  [/dejavu/i, 'DejaVu Sans'],
  [/liberation ?serif/i, 'Liberation Serif'],
  [/liberation ?mono/i, 'Liberation Mono'],
  [/liberation/i, 'Liberation Sans'],
  [/symbol/i, 'Symbol'],
]

/** Returns the resolved pdf.js font object for a text item's fontName, if available. */
function getFontObj(page, fontName) {
  try {
    if (page.commonObjs.has(fontName)) return page.commonObjs.get(fontName)
  } catch { /* not resolved */ }
  return null
}

/**
 * Describes the font of a text item.
 * @returns {{ rawName: string, wordFont: string, generic: 'sans'|'serif'|'mono', bold: boolean, italic: boolean }}
 */
export function describeFont(page, fontName, styles) {
  const obj = getFontObj(page, fontName)
  const raw = (obj?.name || '').replace(/^[A-Z]{6}\+/, '')
  const cssFamily = styles?.[fontName]?.fontFamily || ''

  const bold = !!(obj?.bold || obj?.black) || /bold|black|heavy|semibold|demi|,b$|-b$/i.test(raw)
  const italic = !!obj?.italic || /italic|oblique|-it$|,i$/i.test(raw)

  let wordFont = null
  for (const [re, name] of KNOWN_FAMILIES) {
    if (re.test(raw.replace(/[\s_]/g, ''))) { wordFont = name; break }
  }
  if (!wordFont && raw) {
    // "SomeFamilyName-BoldItalicMT" -> "Some Family Name"
    wordFont = raw
      .split(/[-,]/)[0]
      .replace(/(MT|PS|Std|Pro|LT)$/g, '')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .trim() || null
  }

  const names = `${raw} ${wordFont || ''}`
  let generic
  if (/mono|courier|consol|code/i.test(names) || cssFamily === 'monospace') generic = 'mono'
  else if (/sans|arial|helvet|calibri|verdana|tahoma|segoe|aptos|roboto|lato/i.test(names)) generic = 'sans'
  else if (/times|georgia|garamond|cambria|palatino|antiqua|minion|serif/i.test(names)) generic = 'serif'
  else generic = cssFamily === 'serif' ? 'serif' : 'sans'

  if (!wordFont) wordFont = generic === 'serif' ? 'Times New Roman' : generic === 'mono' ? 'Courier New' : 'Arial'
  return { rawName: raw, wordFont, generic, bold, italic }
}

/** CSS font-family stack for a generic family. */
export function cssFontStack(generic) {
  return generic === 'serif'
    ? '"Times New Roman", Times, serif'
    : generic === 'mono'
      ? '"Courier New", Courier, monospace'
      : 'Helvetica, Arial, sans-serif'
}

/**
 * Samples a rendered canvas region to find the background colour and the text colour.
 * Coordinates are in canvas pixels.
 * @returns {{ bg: string, fg: string }} hex colours
 */
export function sampleColors(ctx, x, y, w, h) {
  x = Math.max(0, Math.floor(x)); y = Math.max(0, Math.floor(y))
  w = Math.max(1, Math.min(ctx.canvas.width - x, Math.ceil(w)))
  h = Math.max(1, Math.min(ctx.canvas.height - y, Math.ceil(h)))
  let data
  try { data = ctx.getImageData(x, y, w, h).data } catch { return { bg: '#ffffff', fg: '#000000' } }

  // Background = most common colour (quantised); text = the colour furthest from it
  const counts = new Map()
  for (let i = 0; i < data.length; i += 4) {
    const k = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3)
    counts.set(k, (counts.get(k) || 0) + 1)
  }
  let bgKey = 0, best = -1
  for (const [k, c] of counts) if (c > best) { best = c; bgKey = k }
  const bg = [((bgKey >> 10) & 31) << 3, ((bgKey >> 5) & 31) << 3, (bgKey & 31) << 3]

  let far = 0, fg = [0, 0, 0]
  for (let i = 0; i < data.length; i += 4) {
    const d = Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2])
    if (d > far) { far = d; fg = [data[i], data[i + 1], data[i + 2]] }
  }
  const hex = c => '#' + c.map(v => Math.min(255, v + (v >= 248 ? 7 : 0)).toString(16).padStart(2, '0')).join('')
  // Snap near-black / near-white so anti-aliasing doesn't produce greys
  const snap = c => (c[0] + c[1] + c[2] < 90 ? [0, 0, 0] : c[0] + c[1] + c[2] > 740 ? [255, 255, 255] : c)
  return { bg: hex(snap(bg)), fg: far < 60 ? '#000000' : hex(snap(fg)) }
}
