// Grayscale image (ImageOpTool spec).
// Maintainer exemplar for the image shell: a DOM-free pixel operation on
// { data, width, height } that is tested in Node with a hand-made ImageData.

// Rec. 709 weights on sRGB values: the same matrix as the CSS grayscale() filter.
const LUMA = [0.2126, 0.7152, 0.0722]

/** Gray level (0–255) for one pixel. */
export function grayOf(r, g, b, method = 'luma') {
  switch (method) {
    case 'average': return (r + g + b) / 3
    case 'lightness': return (Math.max(r, g, b) + Math.min(r, g, b)) / 2
    case 'red': return r
    case 'green': return g
    case 'blue': return b
    default: return LUMA[0] * r + LUMA[1] * g + LUMA[2] * b
  }
}

/** Converts imageData to gray in place. amount 0–100 blends with the original colours. */
export function toGrayscale(imageData, { method = 'luma', amount = 100 } = {}) {
  const d = imageData.data
  const t = Math.max(0, Math.min(100, Number(amount) || 0)) / 100
  if (t === 0) return imageData
  for (let i = 0; i < d.length; i += 4) {
    const gray = grayOf(d[i], d[i + 1], d[i + 2], method)
    d[i] = d[i] + (gray - d[i]) * t
    d[i + 1] = d[i + 1] + (gray - d[i + 1]) * t
    d[i + 2] = d[i + 2] + (gray - d[i + 2]) * t
    // Alpha (d[i + 3]) is left alone, so transparent areas stay transparent.
  }
  return imageData
}

export const grayscale = {
  options: [
    {
      key: 'method', label: 'Method', type: 'select', default: 'luma',
      choices: [
        { value: 'luma', label: 'Natural (perceived brightness)' },
        { value: 'average', label: 'Average of red, green and blue' },
        { value: 'lightness', label: 'Lightness (brightest + darkest ÷ 2)' },
        { value: 'red', label: 'Red channel only' },
        { value: 'green', label: 'Green channel only' },
        { value: 'blue', label: 'Blue channel only' },
      ],
      help: 'Natural matches how bright colours look to people. Single channels give strong, film-like contrast.',
    },
    { key: 'amount', label: 'Strength', type: 'range', min: 0, max: 100, default: 100, unit: '%' },
  ],
  apply: (imageData, options) => toGrayscale(imageData, options),
  output: { type: 'keep', suffix: '_grayscale' },
}
