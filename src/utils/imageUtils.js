export function loadImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = URL.createObjectURL(file)
  })
}

export function canvasToBlob(canvas, format = 'image/png', quality = 0.92) {
  return new Promise((resolve) => {
    canvas.toBlob(blob => resolve(blob), format, quality)
  })
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export function downloadDataURL(dataURL, filename) {
  const a = document.createElement('a')
  a.href = dataURL
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
}

export function getFormatMime(format) {
  const map = {
    'jpg': 'image/jpeg',
    'jpeg': 'image/jpeg',
    'png': 'image/png',
    'webp': 'image/webp',
    'gif': 'image/gif',
    'bmp': 'image/bmp',
  }
  return map[format] || 'image/png'
}

export function getFormatExt(mime) {
  const map = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/bmp': 'bmp',
  }
  return map[mime] || 'png'
}

export function applyFilters(ctx, canvas, filters) {
  const filterParts = []
  if (filters.blur) filterParts.push(`blur(${filters.blur}px)`)
  if (filters.brightness !== undefined) filterParts.push(`brightness(${filters.brightness}%)`)
  if (filters.contrast !== undefined) filterParts.push(`contrast(${filters.contrast}%)`)
  if (filters.saturation !== undefined) filterParts.push(`saturate(${filters.saturation}%)`)
  if (filters.sharpen) {
    // Sharpen via unsharp mask - apply slight blur then blend
    filterParts.push(`contrast(${100 + filters.sharpen}%)`)
  }
  ctx.filter = filterParts.join(' ') || 'none'
}
