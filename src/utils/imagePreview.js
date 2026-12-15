// Preview addresses for pictures that come from the user.
//
// An SVG can hold scripts. As a blob: URL it shares this site's origin, so "Open image in new
// tab" would run those scripts as Filezard. SVGs therefore get a data: URL instead: browsers
// refuse to open data: documents as top-level pages, and they never share the site's origin.
// Other pictures keep a blob: URL (cheap, and raster images cannot run code).

export const isSvg = blob => /svg/i.test(blob?.type || '') || /\.svg$/i.test(blob?.name || '')

/** Resolves to { url, revoke } for an <img src>. Call revoke() when the preview goes away. */
export async function previewUrl(blob) {
  if (isSvg(blob)) {
    const text = await blob.text()
    return { url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`, revoke: () => {} }
  }
  const url = URL.createObjectURL(blob)
  return { url, revoke: () => URL.revokeObjectURL(url) }
}
