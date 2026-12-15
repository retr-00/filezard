// Safe display of HTML that came from the user (rendered Markdown, pasted HTML,
// converted documents). Use this instead of dangerouslySetInnerHTML.
//
// 1. sanitizeHtml(): DOMPurify removes scripts, event handlers and javascript: links.
// 2. prepareForFrame(): remote images become labelled placeholders, web links open
//    in a new tab, relative links are disabled.
// 3. <SafeHtmlFrame>: an <iframe sandbox> without allow-scripts or allow-same-origin,
//    so nothing in it can run or reach the page, plus a Content-Security-Policy that
//    blocks every network request (only data: and blob: images are shown), so a
//    preview never tells another site that someone is reading the text.
//
// This frame runs no scripts at all. Code playgrounds that must run user scripts need
// their own frame with sandbox="allow-scripts" (never with allow-same-origin).
import React from 'react'
import { Box } from '@mui/material'
import DOMPurify from 'dompurify'

export const DOCUMENT_CSS = `
:root { color-scheme: light; }
body { margin: 0; padding: 16px 20px; font: 15px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif; color: #1f2328; background: #fff; overflow-wrap: break-word; }
h1, h2 { border-bottom: 1px solid #eaecef; padding-bottom: .3em; }
h1 { font-size: 1.8em; } h2 { font-size: 1.45em; } h3 { font-size: 1.2em; }
a { color: #0969da; }
code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: .88em; }
code { background: #f3f4f6; padding: .15em .35em; border-radius: 4px; }
pre { background: #f6f8fa; padding: 12px 14px; border-radius: 6px; overflow: auto; }
pre code { background: none; padding: 0; }
blockquote { margin: 0 0 1em; padding: 0 1em; color: #57606a; border-left: 4px solid #d0d7de; }
table { border-collapse: collapse; display: block; overflow: auto; max-width: 100%; }
th, td { border: 1px solid #d0d7de; padding: 6px 12px; }
th { background: #f6f8fa; }
img { max-width: 100%; }
hr { border: 0; border-top: 1px solid #d0d7de; margin: 1.5em 0; }
li > input[type=checkbox] { margin-right: .4em; }
.blocked-image { display: inline-block; padding: 2px 8px; border: 1px dashed #b8bec6; border-radius: 4px; color: #57606a; font-size: .85em; }
`

/**
 * Sanitises HTML (scripts, event handlers, javascript: URLs and other active
 * content are removed). SANITIZE_DOM is off so heading ids such as "title" or
 * "images" survive and in-page #links keep working: those ids could only
 * "clobber" globals for scripts on the page that displays the HTML, and the
 * frame below runs none. HTML exported for use elsewhere (copy/download) is the
 * user's own document; it gets the same treatment as a Markdown converter's output.
 */
export function sanitizeHtml(html) {
  return DOMPurify.sanitize(html, { USE_PROFILES: { html: true }, SANITIZE_DOM: false })
}

/**
 * Prepares sanitised HTML for the frame: images other than embedded data: and
 * blob: ones become a labelled placeholder (loading them would contact their
 * site), web links open in a new tab, and relative links (which point nowhere in
 * a preview) are disabled. Runs on an inert DOMParser document, which never loads images.
 * Returns { html, blocked } where blocked is the number of images replaced.
 */
export function prepareForFrame(cleanHtml) {
  const doc = new DOMParser().parseFromString(`<!DOCTYPE html><body>${cleanHtml}</body>`, 'text/html')
  let blocked = 0
  for (const img of Array.from(doc.querySelectorAll('img'))) {
    img.removeAttribute('srcset')
    const src = img.getAttribute('src') || ''
    if (/^(?:data:image\/|blob:)/i.test(src)) continue
    blocked++
    const label = doc.createElement('span')
    label.className = 'blocked-image'
    const alt = img.getAttribute('alt')
    label.textContent = alt ? `Image: ${alt}` : 'Image'
    if (src) label.title = src
    img.replaceWith(label)
  }
  for (const a of Array.from(doc.querySelectorAll('a[href]'))) {
    const href = a.getAttribute('href')
    if (href.startsWith('#')) continue
    if (/^(?:https?:|mailto:|tel:)/i.test(href)) {
      a.setAttribute('target', '_blank')
      a.setAttribute('rel', 'noopener noreferrer')
    } else {
      a.removeAttribute('href')
      a.setAttribute('title', `${href} (relative links do not open from the preview)`)
    }
  }
  return { html: doc.body.innerHTML, blocked }
}

/** Sanitise and prepare in one step. */
export function safeFrameHtml(html) {
  return prepareForFrame(sanitizeHtml(html))
}

function srcDocFor(html, css) {
  // <base href="about:srcdoc"> keeps #section links inside the frame instead of resolving against the app's URL.
  return `<!DOCTYPE html><html><head><meta charset="utf-8">` +
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:">` +
    `<base href="about:srcdoc"><style>${css}</style></head><body>${html}</body></html>`
}

/**
 * The sandboxed frame. `html` must already have gone through sanitizeHtml and
 * prepareForFrame (or safeFrameHtml). `css` replaces the default document styles.
 */
export default function SafeHtmlFrame({ html, height = 480, title = 'Rendered preview', css = DOCUMENT_CSS }) {
  return (
    <Box
      component="iframe"
      title={title}
      sandbox="allow-popups allow-popups-to-escape-sandbox"
      referrerPolicy="no-referrer"
      srcDoc={srcDocFor(html, css)}
      sx={{ width: '100%', height, border: '1px solid #e5e7eb', borderRadius: 2, bgcolor: '#fff', display: 'block' }}
    />
  )
}
