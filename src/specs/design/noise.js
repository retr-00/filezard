// Noise generators (VisualTool specs):
//   noiseTexture  a seamless noise image drawn pixel by pixel: fine grain or
//                 smooth, cloudy value noise, as a PNG (canvas)
//   cssNoise      a grain overlay in pure CSS: an SVG feTurbulence filter
//                 embedded as a data URI, layered over a colour or gradient
import { readColor, cssColor } from './color.js'
import { fmt, seededRandom, newSeed, svgDataUri, cssRule, reactStyle } from './shared.js'

export const MAX_NOISE_SIZE = 1024

const smoothstep = t => t * t * (3 - 2 * t)

/**
 * A tileable value-noise field: `octaves` layers of random lattices, each twice
 * as fine as the last at half the strength, smoothly interpolated. The lattice
 * wraps at the image edges, so the image tiles without seams. A lattice is never
 * finer than the pixels (finer octaves would be invisible), which also bounds
 * the memory and time a large image with a small feature size can take.
 * Returns a Float32Array of width × height values scaled to fill 0–1.
 */
export function valueNoise(width, height, { scale = 64, octaves = 4, random }) {
  const field = new Float32Array(width * height)
  let amplitude = 1
  for (let k = 0; k < octaves; k++) {
    const cellsX = Math.min(width, Math.max(1, Math.round(width / scale)) * 2 ** k)
    const cellsY = Math.min(height, Math.max(1, Math.round(height / scale)) * 2 ** k)
    const lattice = new Float32Array(cellsX * cellsY)
    for (let i = 0; i < lattice.length; i++) lattice[i] = random()
    for (let y = 0; y < height; y++) {
      const v = (y / height) * cellsY
      const j0 = Math.floor(v)
      const ty = smoothstep(v - j0)
      const r0 = (j0 % cellsY) * cellsX
      const r1 = ((j0 + 1) % cellsY) * cellsX
      for (let x = 0; x < width; x++) {
        const u = (x / width) * cellsX
        const i0 = Math.floor(u)
        const tx = smoothstep(u - i0)
        const c0 = i0 % cellsX
        const c1 = (i0 + 1) % cellsX
        const top = lattice[r0 + c0] + (lattice[r0 + c1] - lattice[r0 + c0]) * tx
        const bottom = lattice[r1 + c0] + (lattice[r1 + c1] - lattice[r1 + c0]) * tx
        field[y * width + x] += (top + (bottom - top) * ty) * amplitude
      }
    }
    amplitude /= 2
    if (cellsX >= width && cellsY >= height) break // one value per pixel: finer octaves add nothing
  }
  let min = Infinity
  let max = -Infinity
  for (const v of field) { if (v < min) min = v; if (v > max) max = v }
  const range = max - min || 1
  for (let i = 0; i < field.length; i++) field[i] = (field[i] - min) / range
  return field
}

/** Independent random values per pixel (grain). */
function grainField(width, height, random) {
  const field = new Float32Array(width * height)
  for (let i = 0; i < field.length; i++) field[i] = random()
  return field
}

const noiseSize = o => ({
  width: Math.max(1, Math.min(MAX_NOISE_SIZE, Math.round(Number(o.width) || 1))),
  height: Math.max(1, Math.min(MAX_NOISE_SIZE, Math.round(Number(o.height) || 1))),
})

/** RGBA pixels for a set of options: { data: Uint8ClampedArray, width, height }. */
export function noisePixels(o) {
  const { width, height } = noiseSize(o)
  const random = seededRandom(o.seed)
  const makeField = () => (o.type === 'smooth'
    ? valueNoise(width, height, { scale: Number(o.scale) || 64, octaves: Math.round(Number(o.octaves) || 1), random })
    : grainField(width, height, random))
  const channels = o.colorMode === 'color' ? [makeField(), makeField(), makeField()] : [makeField()]
  const contrast = (Number(o.contrast) || 0) / 100
  const opacity = Number.isFinite(Number(o.opacity)) ? Number(o.opacity) : 100
  const alpha = Math.round((Math.max(0, Math.min(100, opacity)) / 100) * 255)
  const tint = o.colorMode === 'tint' ? readColor(o.tint, 'Tint colour') : null
  const base = tint ? [tint.r, tint.g, tint.b].map(v => Math.max(0, Math.min(1, v)) * 255) : null
  const data = new Uint8ClampedArray(width * height * 4)
  for (let p = 0, i = 0; p < width * height; p++, i += 4) {
    const shade = c => 0.5 + (channels[c][p] - 0.5) * contrast
    if (base) {
      const offset = (shade(0) - 0.5) * 255
      data[i] = base[0] + offset
      data[i + 1] = base[1] + offset
      data[i + 2] = base[2] + offset
    } else if (channels.length === 3) {
      data[i] = shade(0) * 255
      data[i + 1] = shade(1) * 255
      data[i + 2] = shade(2) * 255
    } else {
      const v = shade(0) * 255
      data[i] = v
      data[i + 1] = v
      data[i + 2] = v
    }
    data[i + 3] = alpha
  }
  return { data, width, height }
}

export const noiseTexture = {
  options: [
    { key: 'type', label: 'Noise', type: 'select', default: 'grain', choices: [{ value: 'grain', label: 'Fine grain (pixel noise)' }, { value: 'smooth', label: 'Smooth (cloudy value noise)' }] },
    {
      key: 'colorMode', label: 'Colours', type: 'select', default: 'mono',
      choices: [{ value: 'mono', label: 'Black and white' }, { value: 'color', label: 'Coloured (RGB)' }, { value: 'tint', label: 'Tinted (one colour)' }],
    },
    { key: 'tint', label: 'Tint colour', type: 'color', default: '#7c3aed', show: o => o.colorMode === 'tint' },
    { key: 'contrast', label: 'Contrast', type: 'range', min: 0, max: 100, default: 70, unit: '%' },
    { key: 'opacity', label: 'Opacity', type: 'range', min: 1, max: 100, default: 100, unit: '%', help: 'Lower it for a transparent PNG to lay over other images.' },
    { key: 'scale', label: 'Feature size', type: 'range', min: 4, max: 256, default: 64, unit: 'px', show: o => o.type === 'smooth' },
    { key: 'octaves', label: 'Detail', type: 'range', min: 1, max: 6, default: 4, show: o => o.type === 'smooth' },
    { key: 'width', label: 'Width', type: 'number', min: 16, max: MAX_NOISE_SIZE, default: 512, unit: 'px' },
    { key: 'height', label: 'Height', type: 'number', min: 16, max: MAX_NOISE_SIZE, default: 512, unit: 'px' },
    { key: 'seed', label: 'Noise number', type: 'number', min: 1, max: 999999, default: 1, help: 'Each number gives different noise; Shuffle picks a new one.' },
  ],
  canvas: {
    size: noiseSize,
    paint(ctx, o, { width, height }) {
      const image = ctx.createImageData(width, height)
      image.data.set(noisePixels(o).data)
      ctx.putImageData(image, 0, 0)
    },
  },
  render() {
    return {
      background: 'repeating-conic-gradient(#e5e7eb 0 25%, #ffffff 0 50%) 0 0 / 20px 20px',
      code: [{
        label: 'CSS (after saving the PNG as noise.png)',
        text: `${cssRule('.noise', [['background-image', 'url("noise.png")'], ['background-repeat', 'repeat']])}\n\n/* The image tiles without seams. Over a colour: */\n${cssRule('.noisy-panel', [['background', '#7c3aed url("noise.png") repeat']])}`,
        filename: 'noise.css',
        type: 'text/css',
      }],
    }
  },
  randomize(o) {
    return { ...o, seed: newSeed() }
  },
  filename: 'noise',
}

// ── CSS noise (SVG feTurbulence) ───────────────────────────────────────────

/** The SVG tile: turbulence noise, optionally grey, at the chosen opacity. */
export function turbulenceSvg(o) {
  const size = Math.round(o.tile)
  const mono = o.mono ? "<feColorMatrix type='saturate' values='0'/>" : ''
  return `<svg xmlns='http://www.w3.org/2000/svg' width='${size}' height='${size}' viewBox='0 0 ${size} ${size}'>` +
    // The filter region is exactly the tile, so stitchTiles makes the edges meet.
    `<filter id='n' x='0' y='0' width='100%' height='100%'><feTurbulence type='${o.noiseType === 'turbulence' ? 'turbulence' : 'fractalNoise'}' baseFrequency='${fmt(o.frequency, 3)}' numOctaves='${Math.round(o.octaves)}' seed='${Math.round(o.seed)}' stitchTiles='stitch'/>${mono}</filter>` +
    `<rect width='100%' height='100%' filter='url(#n)' opacity='${fmt(o.opacity / 100, 2)}'/></svg>`
}

/** The background declarations. */
export function cssNoiseDeclarations(o) {
  const c1 = readColor(o.color1, 'Colour')
  const gradient = o.fill === 'gradient' ? `linear-gradient(${Math.round(o.angle)}deg, ${cssColor(c1)}, ${cssColor(readColor(o.color2, 'Second colour'))})` : null
  const noise = `url("${svgDataUri(turbulenceSvg(o))}")`
  const blend = o.blend && o.blend !== 'normal'
  return [
    ['background-color', cssColor(c1)],
    ['background-image', gradient ? [noise, gradient] : [noise]],
    ['background-size', `${Math.round(o.tile)}px ${Math.round(o.tile)}px${gradient ? ', 100% 100%' : ''}`],
    ['background-blend-mode', blend ? (gradient ? `${o.blend}, normal` : o.blend) : ''],
  ]
}

export const cssNoise = {
  options: [
    { key: 'fill', label: 'Under the noise', type: 'select', default: 'gradient', choices: [{ value: 'solid', label: 'Solid colour' }, { value: 'gradient', label: 'Gradient' }] },
    { key: 'color1', label: 'Colour', type: 'color', default: '#6366f1' },
    { key: 'color2', label: 'Second colour', type: 'color', default: '#ec4899', show: o => o.fill === 'gradient' },
    { key: 'angle', label: 'Gradient angle', type: 'range', min: 0, max: 360, default: 135, unit: '°', show: o => o.fill === 'gradient' },
    { key: 'opacity', label: 'Noise strength', type: 'range', min: 0, max: 100, default: 40, unit: '%' },
    { key: 'frequency', label: 'Grain fineness', type: 'range', min: 0.05, max: 2, step: 0.05, default: 0.8, help: 'Higher values give finer grain.' },
    { key: 'octaves', label: 'Detail', type: 'range', min: 1, max: 6, default: 3 },
    { key: 'noiseType', label: 'Noise type', type: 'select', default: 'fractalNoise', choices: [{ value: 'fractalNoise', label: 'Soft (fractal noise)' }, { value: 'turbulence', label: 'Swirly (turbulence)' }] },
    { key: 'mono', label: 'Grey grain (no colour speckles)', type: 'toggle', default: true },
    {
      key: 'blend', label: 'Blend mode', type: 'select', default: 'normal',
      choices: [{ value: 'normal', label: 'Normal' }, { value: 'overlay', label: 'Overlay' }, { value: 'soft-light', label: 'Soft light' }, { value: 'multiply', label: 'Multiply' }, { value: 'screen', label: 'Screen' }],
    },
    { key: 'tile', label: 'Tile size', type: 'range', min: 50, max: 400, default: 200, unit: 'px' },
    { key: 'seed', label: 'Noise number', type: 'number', min: 0, max: 99999, default: 0 },
  ],
  render(o) {
    const declarations = cssNoiseDeclarations(o)
    return {
      previewStyle: { ...reactStyle(declarations), width: '100%', height: 280, borderRadius: 12 },
      code: [
        { label: 'CSS', text: cssRule('.grain', declarations), filename: 'noise.css', type: 'text/css' },
        { label: 'SVG noise tile', text: turbulenceSvg(o).replace(/'/g, '"'), filename: 'noise.svg', type: 'image/svg+xml' },
      ],
    }
  },
  randomize(o) {
    return { ...o, seed: Math.floor(Math.random() * 99999) }
  },
  filename: 'css-noise',
}
