// Page thumbnails for the page organizer. Pages are drawn with pdf.js only when their card comes
// near the screen, two at a time so the page stays responsive, and kept as small image URLs.
// Browser only (needs a canvas).
const MAX_ACTIVE = 2
const queue = []
let active = 0

function pump() {
  while (active < MAX_ACTIVE && queue.length) {
    const job = queue.shift()
    if (job.cancelled()) { job.reject(new Error('cancelled')); continue }
    active++
    job.run().then(job.resolve, job.reject).finally(() => { active--; pump() })
  }
}

const schedule = (run, cancelled) => new Promise((resolve, reject) => {
  queue.push({ run, resolve, reject, cancelled })
  pump()
})

/** Object URL of a thumbnail of page `index` (0-based) of a PDF source opened with pdf.js. */
export function pageThumbnail(source, index, longSide = 260) {
  source.thumbs ||= new Map()
  if (!source.thumbs.has(index)) {
    const promise = schedule(async () => {
      const page = await source.jsDoc.getPage(index + 1)
      const base = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: longSide / Math.max(base.width, base.height, 1) })
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(viewport.width))
      canvas.height = Math.max(1, Math.round(viewport.height))
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvasContext: ctx, viewport }).promise
      page.cleanup()
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
      canvas.width = 0
      canvas.height = 0
      if (!blob) throw new Error('The thumbnail could not be made')
      if (source.closed) return ''
      return URL.createObjectURL(blob)
    }, () => !!source.closed)
    // A failed thumbnail can be tried again the next time the card asks for it.
    promise.catch(() => { if (source.thumbs?.get(index) === promise) source.thumbs.delete(index) })
    source.thumbs.set(index, promise)
  }
  return source.thumbs.get(index)
}

/** Frees a source's thumbnails, picture URL and pdf.js document. */
export function closeSource(source) {
  if (!source || source.closed) return
  source.closed = true
  for (const promise of source.thumbs?.values() || []) promise.then(url => url && URL.revokeObjectURL(url), () => {})
  source.thumbs?.clear()
  source.jsDoc?.destroy?.()
  if (source.url) URL.revokeObjectURL(source.url)
}
