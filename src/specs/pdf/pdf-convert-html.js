// PDF to HTML: reads positioned text with pdf.js and writes either
//   'layout'  every page as a box with its text placed where it was (optionally over a picture
//             of the page, so it looks the same and the text stays selectable), or
//   'flow'    readable HTML: headings, paragraphs and lists that reflow on any screen.
// The text is escaped; the only markup is our own. DOM-free: measuring text widths and drawing
// page pictures are passed in by the caller (the browser component), so Node tests can run it.
import { describeFont, cssFontStack } from '../../utils/pdfFonts.js'
import { openWithPdfjs, loadPdfjs } from './pdf-convert-engines.js'
import { groupParagraphs, joinsHyphen, BULLET } from './pdf-convert-text.js'

export const escapeHtml = text => String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

const round = (n, d = 2) => {
  const v = Number(n.toFixed(d))
  return Object.is(v, -0) ? 0 : v
}

/**
 * Reads each page's text runs and size with pdf.js.
 *   render(page, viewport) optional: resolves to a picture of the page (a data: URL).
 * Returns pages: [{ number, width, height, image, runs: [{ text, left, top, baseline, size, angle, width, font, eol }] }]
 * in points, with the origin at the top left of the page as it is shown (rotation applied).
 */
export async function readPdfLayout(bytes, { pages: numbers, signal, progress, render } = {}) {
  const pdfjs = await loadPdfjs()
  const doc = await openWithPdfjs(bytes)
  try {
    const list = numbers || Array.from({ length: doc.numPages }, (_, i) => i + 1)
    const out = []
    for (let i = 0; i < list.length; i++) {
      if (signal?.aborted) throw new DOMException('Stopped', 'AbortError')
      progress?.(i / list.length, `Reading page ${list[i]} of ${doc.numPages}`)
      const page = await doc.getPage(list[i])
      const viewport = page.getViewport({ scale: 1 })
      const content = await page.getTextContent()
      // Fonts are only named once the page's drawing instructions have been read.
      await page.getOperatorList()
      const runs = []
      for (const item of content.items) {
        if (typeof item.str !== 'string') continue
        const tx = pdfjs.Util.transform(viewport.transform, item.transform)
        const size = Math.hypot(tx[2], tx[3])
        let angle = Math.atan2(tx[1], tx[0])
        const style = content.styles[item.fontName] || {}
        if (style.vertical) angle += Math.PI / 2
        // pdf.js gives NaN metrics for fonts it knows nothing about (Symbol and ZapfDingbats when
        // not embedded); a NaN here would write left:NaNpt and the text would land at the corner.
        const ascent = Number.isFinite(style.ascent) ? style.ascent : Number.isFinite(style.descent) ? 1 + style.descent : 0.8
        const rise = size * ascent
        runs.push({
          text: item.str,
          left: tx[4] + rise * Math.sin(angle),
          top: tx[5] - rise * Math.cos(angle),
          baseline: tx[5],
          size,
          angle,
          width: style.vertical ? item.height : item.width,
          font: describeFont(page, item.fontName, content.styles),
          eol: !!item.hasEOL,
          // Where the run sits on the unturned page (y grows upwards), for the reading flow.
          pdfX: item.transform[4],
          pdfY: item.transform[5],
          pdfAngle: Math.atan2(item.transform[1], item.transform[0]),
        })
      }
      const image = render ? await render(page, viewport) : null
      out.push({ number: list[i], width: viewport.width, height: viewport.height, runs, image })
      page.cleanup()
    }
    return { total: doc.numPages, pages: out }
  } finally {
    await doc.destroy()
  }
}

const fontCss = font => `font-family:${cssFontStack(font.generic)};${font.bold ? 'font-weight:bold;' : ''}${font.italic ? 'font-style:italic;' : ''}`

/** The HTML of one page in layout mode. measure(text, font, size) gives the width the browser will draw. */
function layoutPage(page, { images, measure }) {
  const parts = [`<div class="pdf-page${page.image && images ? ' with-picture' : ''}" style="${escapeHtml(`width:${round(page.width)}pt;height:${round(page.height)}pt`)}">`]
  if (page.image && images) parts.push(`<img class="pdf-picture" src="${escapeHtml(page.image)}" alt="Page ${page.number}">`)
  for (const run of page.runs) {
    if (!run.text.trim() || run.size < 0.5) continue
    const transforms = []
    if (Math.abs(run.angle) > 0.001) transforms.push(`rotate(${round((run.angle * 180) / Math.PI, 3)}deg)`)
    if (measure && run.width > 0) {
      const drawn = measure(run.text, run.font, run.size)
      const scale = drawn > 0 ? run.width / drawn : 1
      if (Number.isFinite(scale) && Math.abs(scale - 1) > 0.02) transforms.push(`scaleX(${round(Math.min(3, Math.max(0.3, scale)), 3)})`)
    }
    const style = `left:${round(run.left)}pt;top:${round(run.top)}pt;font-size:${round(run.size)}pt;${fontCss(run.font)}${transforms.length ? `transform:${transforms.join(' ')};` : ''}`
    // The serif and monospace font stacks hold double quotes ("Times New Roman"), so the
    // attribute is escaped; unescaped, the quote would end the attribute and drop the font,
    // the turn and the width scaling of every serif or monospace run.
    parts.push(`<span style="${escapeHtml(style)}">${escapeHtml(run.text)}</span>`)
  }
  parts.push('</div>')
  return parts.join('\n')
}

/**
 * Lines of runs in reading order, in the shape groupParagraphs() expects (y grows upwards).
 * Positions on the unturned page are used, so a page turned with /Rotate reads normally.
 */
function linesOf(page) {
  const lines = []
  let current = null
  for (const run of page.runs) {
    if (Math.abs(run.pdfAngle) > 0.01) continue // text drawn at an angle does not belong in the reading flow
    // pdf.js marks no line end at the edge of a drawing (a form XObject): text clearly on another line starts one.
    if (current && current.text.trim() && run.text.trim() && Math.abs(run.pdfY - current.y) > Math.max(run.size, current.size) * 0.5) {
      lines.push(current)
      current = null
    }
    if (!current) current = { runs: [], text: '', x: run.pdfX, y: run.pdfY, size: 0, right: run.pdfX }
    current.runs.push(run)
    current.text += run.text
    if (run.text.trim()) {
      current.size = Math.max(current.size, run.size)
      current.right = Math.max(current.right, run.pdfX + run.width)
      if (current.text.trim() === run.text.trim()) { current.x = run.pdfX; current.y = run.pdfY }
    }
    if (run.eol) { lines.push(current); current = null }
  }
  if (current) lines.push(current)
  return lines
}

function inlineHtml(group) {
  // Runs of the paragraph, with words split by a hyphen at a line end joined again.
  const pieces = []
  group.forEach((line, li) => {
    const runs = line.runs.filter(r => r.text.length)
    runs.forEach((run, ri) => {
      let text = run.text
      if (ri === 0) text = text.replace(/^\s+/, '')
      const lastOfLine = ri === runs.length - 1
      if (lastOfLine) text = text.replace(/\s+$/, '')
      if (lastOfLine && li < group.length - 1) {
        const next = group[li + 1].text.trim()
        if (joinsHyphen(line.text.trim(), next)) text = text.replace(/-$/, '')
        else text += ' '
      }
      if (text) pieces.push({ text, bold: run.font.bold, italic: run.font.italic })
    })
  })
  const merged = []
  for (const p of pieces) {
    const last = merged[merged.length - 1]
    if (last && last.bold === p.bold && last.italic === p.italic) last.text += p.text
    else merged.push({ ...p })
  }
  return merged.map(p => {
    let html = escapeHtml(p.text)
    if (p.italic) html = `<em>${html}</em>`
    if (p.bold) html = `<strong>${html}</strong>`
    return html
  }).join('')
}

/** A line without the bullet or number it starts with (the list shows its own). */
function withoutBullet(line) {
  const m = BULLET.exec(line.text)
  if (!m) return line
  let remove = m[0].length
  const runs = line.runs.map(r => ({ ...r }))
  for (const r of runs) {
    if (!remove) break
    const take = Math.min(remove, r.text.length)
    r.text = r.text.slice(take)
    remove -= take
  }
  return { ...line, runs, text: line.text.slice(m[0].length) }
}

/** The body size: the text size used by most characters. */
function bodySize(pages) {
  const counts = new Map()
  for (const page of pages) for (const run of page.runs) {
    const key = Math.round(run.size * 2) / 2
    counts.set(key, (counts.get(key) || 0) + run.text.trim().length)
  }
  let best = 12
  let most = -1
  for (const [size, n] of counts) if (n > most) { most = n; best = size }
  return best
}

/** The HTML of one page in flow mode. */
function flowPage(page, body) {
  const out = []
  let list = null
  const closeList = () => { if (list) { out.push(`</${list}>`); list = null } }
  for (const group of groupParagraphs(linesOf(page))) {
    const size = Math.max(...group.map(l => l.size))
    const text = group.map(l => l.text.trim()).join(' ')
    const ratio = size / body
    const allBold = group.every(l => l.runs.filter(r => r.text.trim()).every(r => r.font.bold))
    let tag = 'p'
    if (ratio >= 1.6) tag = 'h1'
    else if (ratio >= 1.3) tag = 'h2'
    else if (ratio >= 1.12 || (allBold && text.length < 90 && !/[.:;,]$/.test(text))) tag = 'h3'
    const bullet = tag === 'p' && BULLET.exec(text)
    if (bullet) {
      const kind = /\d/.test(bullet[0]) ? 'ol' : 'ul'
      if (list !== kind) { closeList(); out.push(`<${kind}>`); list = kind }
      out.push(`<li>${inlineHtml([withoutBullet(group[0]), ...group.slice(1)])}</li>`)
      continue
    }
    closeList()
    out.push(`<${tag}>${tag === 'p' ? inlineHtml(group) : escapeHtml(text)}</${tag}>`)
  }
  closeList()
  return out.join('\n')
}

const LAYOUT_CSS = `
body { margin: 0; padding: 16px; background: #eef1f5; font: 12pt Helvetica, Arial, sans-serif; color: #111; }
.pdf-page { position: relative; margin: 0 auto 16px; background: #fff; box-shadow: 0 1px 3px rgba(15, 23, 42, .2); overflow: hidden; }
.pdf-page span { position: absolute; white-space: pre; line-height: 1; transform-origin: 0 0; color: #111; }
.pdf-page .pdf-picture { position: absolute; left: 0; top: 0; width: 100%; height: 100%; }
.pdf-page.with-picture span { color: transparent; }
.pdf-page.with-picture span::selection { background: rgba(0, 100, 255, .3); }
`

const FLOW_CSS = `
body { margin: 0 auto; padding: 24px 20px; max-width: 46em; font: 16px/1.6 Georgia, "Times New Roman", serif; color: #1f2328; background: #fff; }
h1, h2, h3 { font-family: Helvetica, Arial, sans-serif; line-height: 1.25; }
hr.pdf-page-break { border: 0; border-top: 1px dashed #c4c9d0; margin: 2em 0; }
`

/**
 * Builds the HTML.
 *   mode 'layout' | 'flow'; images: include page pictures (layout); measure(text, font, size) optional.
 *   previewPages: how many pages `preview` holds (the body of the first pages, made exactly as in
 *   the full body), so a preview of a long document stays small.
 * Returns { html (a whole document), body, css, preview }.
 */
export function buildHtml(pages, { mode = 'flow', images = true, title = 'Document', measure, previewPages = Infinity } = {}) {
  const css = mode === 'layout' ? LAYOUT_CSS : FLOW_CSS
  const size = mode === 'layout' ? 0 : bodySize(pages)
  const parts = pages.map(page => (mode === 'layout' ? layoutPage(page, { images, measure }) : flowPage(page, size)))
  const join = list => (mode === 'layout' ? list.join('\n') : list.filter(Boolean).join('\n<hr class="pdf-page-break">\n'))
  const body = join(parts)
  const preview = parts.length > previewPages ? join(parts.slice(0, Math.max(0, previewPages))) : body
  const html = `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${escapeHtml(title)}</title>\n<style>${css}</style>\n</head>\n<body>\n${body}\n</body>\n</html>\n`
  return { html, body, css, preview }
}
