// Image to ICO, Favicon Generator and App Icon Generator (FileTool specs), plus the
// letter and emoji favicon drawing used by the Text & Emoji Favicon page.
// What goes where (sizes, file names, HTML, manifest, Contents.json, Android XML) is plain
// data, tested in Node; the pictures themselves are drawn on canvases in the browser.
import { clampNumber, baseName, fitRadii, roundedRect, hexOf } from './image-make-draw.js'
import { decodeImageFile, createCanvas, canvasToBlob, drawScaled } from './image-make-raster.js'
import { buildIco } from './image-make-ico.js'
import { escapeXml } from '../design/shared.js'

// ── Placing a picture in a square ────────────────────────────────────────

/**
 * Source and target rectangles for drawing a srcW × srcH picture into a size × size square:
 * 'contain' shows all of it, 'cover' crops the middle square, 'stretch' squeezes it.
 * padding is a percentage of the side kept empty on each edge.
 */
export function iconPlacement(srcW, srcH, size, { fit = 'contain', padding = 0 } = {}) {
  const inner = size * (1 - (2 * clampNumber(padding, 0, 40, 0)) / 100)
  const offset = (size - inner) / 2
  if (fit === 'cover') {
    const side = Math.min(srcW, srcH)
    return { src: { x: (srcW - side) / 2, y: (srcH - side) / 2, w: side, h: side }, dst: { x: offset, y: offset, w: inner, h: inner } }
  }
  if (fit === 'stretch') return { src: { x: 0, y: 0, w: srcW, h: srcH }, dst: { x: offset, y: offset, w: inner, h: inner } }
  const s = Math.min(inner / srcW, inner / srcH)
  const w = srcW * s
  const h = srcH * s
  return { src: { x: 0, y: 0, w: srcW, h: srcH }, dst: { x: (size - w) / 2, y: (size - h) / 2, w, h } }
}

/** Path of an icon shape: square, rounded square or circle. */
export function iconShape(ctx, size, shape) {
  ctx.beginPath()
  if (shape === 'circle') ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2)
  else roundedRect(ctx, 0, 0, size, size, shape === 'rounded' ? fitRadii(size * 0.22, size, size) : 0)
}

/**
 * Draws a picture as a size × size icon. variant overrides options for special files:
 * { opaque: true } fills the background even when transparency was chosen (Apple icons),
 * { shape, padding } replace the chosen shape and padding.
 */
export function paintIcon(ctx, source, srcW, srcH, size, o, variant = {}) {
  const shape = variant.shape ?? o.shape ?? 'square'
  const filled = variant.opaque || !o.transparent
  ctx.save()
  if (shape !== 'square') {
    iconShape(ctx, size, shape)
    ctx.clip()
  }
  if (filled) {
    ctx.fillStyle = o.background || '#ffffff'
    ctx.fillRect(0, 0, size, size)
  }
  const { src, dst } = iconPlacement(srcW, srcH, size, { fit: o.fit, padding: variant.padding ?? o.padding })
  drawScaled(ctx, source, src, dst)
  ctx.restore()
}

async function pngBytes(canvas) {
  return new Uint8Array(await (await canvasToBlob(canvas, 'image/png')).arrayBuffer())
}

/** Renders one PNG of a decoded picture. */
async function renderPng(decoded, size, o, variant) {
  const canvas = createCanvas(size, size)
  paintIcon(canvas.getContext('2d'), decoded.image, decoded.width, decoded.height, size, o, variant)
  return pngBytes(canvas)
}

const fitOption = {
  key: 'fit', label: 'Fit', type: 'select', default: 'contain',
  choices: [{ value: 'contain', label: 'Show the whole picture' }, { value: 'cover', label: 'Crop the middle square' }, { value: 'stretch', label: 'Stretch to a square' }],
}
const transparentOption = { key: 'transparent', label: 'Transparent background', type: 'toggle', default: true }
const backgroundOption = { key: 'background', label: 'Background colour', type: 'color', default: '#ffffff', show: v => !v.transparent }
const paddingOption = { key: 'padding', label: 'Empty space around', type: 'range', min: 0, max: 30, default: 0, unit: '%' }
const shapeOption = {
  key: 'shape', label: 'Shape', type: 'select', default: 'square',
  choices: [{ value: 'square', label: 'Square' }, { value: 'rounded', label: 'Rounded square' }, { value: 'circle', label: 'Circle' }],
}

// ── Image to ICO ─────────────────────────────────────────────────────────

export const ICO_SETS = {
  favicon: [16, 32, 48],
  windows: [16, 24, 32, 48, 64, 128, 256],
}

/** The sizes to put in an .ico for the options. */
export function icoSizes(o) {
  if (o.sizes === 'single') return [Math.round(clampNumber(o.size, 16, 256, 32))]
  return ICO_SETS[o.sizes] || ICO_SETS.favicon
}

export const imageToIco = {
  accept: 'image/*',
  multiple: true,
  dropLabel: 'Drop the pictures to turn into icons',
  actionLabel: 'Make ICO',
  zipName: 'icons.zip',
  options: [
    {
      key: 'sizes', label: 'Sizes inside the icon', type: 'select', default: 'favicon',
      choices: [
        { value: 'favicon', label: 'Website favicon: 16, 32 and 48 px' },
        { value: 'windows', label: 'Windows app icon: 16 to 256 px (7 sizes)' },
        { value: 'single', label: 'One size' },
      ],
    },
    {
      key: 'size', label: 'Size', type: 'select', default: 32, show: v => v.sizes === 'single',
      choices: [16, 24, 32, 48, 64, 128, 256].map(n => ({ value: n, label: `${n} × ${n} px` })),
    },
    fitOption,
    paddingOption,
    shapeOption,
    transparentOption,
    backgroundOption,
  ],
  notes: 'Each size is stored as a PNG inside the .ico file, which browsers and Windows Vista or later read. Each picture becomes its own icon.',
  async run(files, o, { progress, signal } = {}) {
    const sizes = icoSizes(o)
    const outputs = []
    const failed = []
    for (let f = 0; f < files.length; f++) {
      signal?.throwIfAborted?.()
      progress?.(f / files.length, `Making ${files[f].name}`)
      let decoded
      try {
        decoded = await decodeImageFile(files[f])
      } catch {
        failed.push(files[f].name)
        continue
      }
      try {
        const images = []
        for (const size of sizes) images.push({ png: await renderPng(decoded, size, o) })
        outputs.push({ name: `${baseName(files[f].name)}.ico`, data: buildIco(images), type: 'image/x-icon' })
      } finally {
        decoded.close()
      }
    }
    if (!outputs.length) return { error: `Could not read ${failed.join(', ')} as ${failed.length === 1 ? 'a picture' : 'pictures'}.` }
    return {
      outputs,
      stats: [{ label: 'Icons', value: String(outputs.length) }, { label: 'Sizes in each', value: sizes.join(', ') }],
      note: failed.length ? `Could not read ${failed.join(', ')}.` : undefined,
    }
  },
}

// ── Favicon package ──────────────────────────────────────────────────────

/**
 * PNG files of a favicon package: [{ name, size, opaque?, shape? }]. Apple devices show
 * see-through corners as black and round the corners themselves, so their icon is a
 * filled square whatever shape was chosen.
 */
export const FAVICON_PNGS = [
  { name: 'favicon-16x16.png', size: 16 },
  { name: 'favicon-32x32.png', size: 32 },
  { name: 'apple-touch-icon.png', size: 180, opaque: true, shape: 'square' },
  { name: 'icon-192.png', size: 192 },
  { name: 'icon-512.png', size: 512 },
]

// Any colour the colour field sends ("red", rgb(), #abc …) as "#rrggbb"; other text gives the fallback.
// Only hex digits reach the manifest and the meta tag, so nothing typed can break their quoting.
const colourOr = (value, fallback) => hexOf(value, fallback)

/** site.webmanifest text. maskable adds the icon that may be cropped to any shape. */
export function webManifest(o, { maskable = false } = {}) {
  const name = String(o.appName ?? '').trim() || 'My website'
  return `${JSON.stringify({
    name,
    short_name: name.length > 12 ? name.slice(0, 12).trim() : name,
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      ...(maskable ? [{ src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }] : []),
    ],
    theme_color: colourOr(o.themeColor, '#ffffff'),
    background_color: colourOr(o.background, '#ffffff'),
    display: 'standalone',
  }, null, 2)}\n`
}

/** The tags for the <head> of a page. svg adds the scalable icon first. */
export function faviconHtml(o, { svg = false } = {}) {
  return [
    ...(svg ? ['<link rel="icon" href="/favicon.svg" type="image/svg+xml">'] : []),
    '<link rel="icon" href="/favicon.ico" sizes="48x48">',
    '<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">',
    '<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">',
    '<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">',
    '<link rel="manifest" href="/site.webmanifest">',
    `<meta name="theme-color" content="${colourOr(o.themeColor, '#ffffff')}">`,
  ].join('\n') + '\n'
}

/**
 * Every file of a favicon package. render(size, variant) returns PNG bytes for one size;
 * extra files (an SVG) can be added by the caller.
 */
export async function faviconFiles(render, o) {
  const pngs = {}
  for (const file of FAVICON_PNGS) {
    const variant = {}
    if (file.opaque) variant.opaque = true
    if (file.shape) variant.shape = file.shape
    pngs[file.name] = await render(file.size, variant)
  }
  const ico48 = await render(48, {})
  return [
    { name: 'favicon.ico', data: buildIco([{ png: pngs['favicon-16x16.png'] }, { png: pngs['favicon-32x32.png'] }, { png: ico48 }]), type: 'image/x-icon' },
    ...FAVICON_PNGS.map(file => ({ name: file.name, data: pngs[file.name], type: 'image/png' })),
    { name: 'site.webmanifest', data: webManifest(o), type: 'application/manifest+json' },
  ]
}

const appNameOption = { key: 'appName', label: 'Site or app name', type: 'text', default: '', placeholder: 'For the web app manifest' }
const themeOption = { key: 'themeColor', label: 'Browser theme colour', type: 'color', default: '#ffffff', help: 'Some phones colour the address bar with it.' }

export const faviconGenerator = {
  accept: 'image/*',
  dropLabel: 'Drop your logo or picture',
  actionLabel: 'Make favicons',
  zipName: 'favicons.zip',
  options: [
    fitOption, paddingOption, shapeOption, transparentOption,
    // Always offered: the Apple icon is filled with it even when the others are see-through.
    { key: 'background', label: 'Background colour', type: 'color', default: '#ffffff', help: 'Fills the Apple touch icon, which cannot be see-through, and every icon when the background is not transparent.' },
    appNameOption, themeOption,
  ],
  notes: [
    'You get favicon.ico (16, 32 and 48 px), PNG icons for browsers, Apple devices and Android, a web app manifest and the HTML tags to paste into your page.',
    'Upload the files to the root of your site. A square picture of at least 512 × 512 pixels gives the sharpest results.',
  ],
  async run(files, o, { progress } = {}) {
    progress?.(0.1, 'Reading the picture')
    const decoded = await decodeImageFile(files[0])
    try {
      progress?.(0.3, 'Drawing the icons')
      const outputs = await faviconFiles((size, variant) => renderPng(decoded, size, o, variant), o)
      const small = Math.min(decoded.width, decoded.height)
      return {
        outputs,
        text: faviconHtml(o),
        textLabel: 'HTML for the <head> of your pages',
        textFilename: 'favicon-tags.html',
        note: small < 512 ? `The picture is ${decoded.width} × ${decoded.height} pixels, so the larger icons are enlarged and may look soft.` : undefined,
      }
    } finally {
      decoded.close()
    }
  },
}

// ── App icons ────────────────────────────────────────────────────────────

/** iOS sizes for older Xcode versions: [points, scale, idiom]. */
const IOS_LEGACY = [
  [20, 2, 'iphone'], [20, 3, 'iphone'], [29, 2, 'iphone'], [29, 3, 'iphone'], [40, 2, 'iphone'], [40, 3, 'iphone'], [60, 2, 'iphone'], [60, 3, 'iphone'],
  [20, 1, 'ipad'], [20, 2, 'ipad'], [29, 1, 'ipad'], [29, 2, 'ipad'], [40, 1, 'ipad'], [40, 2, 'ipad'], [76, 1, 'ipad'], [76, 2, 'ipad'], [83.5, 2, 'ipad'],
  [1024, 1, 'ios-marketing'],
]

const ANDROID_DENSITIES = [['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4]]

const IOS_DIR = 'ios/AppIcon.appiconset'

/**
 * Every file of an app icon set, as [{ path, size, variant }] for pictures and
 * [{ path, text }] for text files, for the chosen platforms.
 */
export function appIconFiles(o) {
  const files = []
  if (o.ios) {
    if (o.iosLegacy) {
      const images = []
      const seen = new Set()
      for (const [pt, scale, idiom] of IOS_LEGACY) {
        const px = Math.round(pt * scale)
        const name = `Icon-${px}.png`
        if (!seen.has(name)) { seen.add(name); files.push({ path: `${IOS_DIR}/${name}`, size: px, variant: { opaque: true, shape: 'square', padding: o.padding } }) }
        images.push({ filename: name, idiom, scale: `${scale}x`, size: `${pt}x${pt}` })
      }
      files.push({ path: `${IOS_DIR}/Contents.json`, text: `${JSON.stringify({ images, info: { author: 'xcode', version: 1 } }, null, 2)}\n` })
    } else {
      files.push({ path: `${IOS_DIR}/AppIcon-1024.png`, size: 1024, variant: { opaque: true, shape: 'square', padding: o.padding } })
      files.push({
        path: `${IOS_DIR}/Contents.json`,
        text: `${JSON.stringify({ images: [{ filename: 'AppIcon-1024.png', idiom: 'universal', platform: 'ios', size: '1024x1024' }], info: { author: 'xcode', version: 1 } }, null, 2)}\n`,
      })
    }
  }
  if (o.android) {
    for (const [density, k] of ANDROID_DENSITIES) {
      const dir = `android/res/mipmap-${density}`
      files.push({ path: `${dir}/ic_launcher.png`, size: Math.round(48 * k), variant: { opaque: true, shape: 'rounded', padding: o.padding } })
      files.push({ path: `${dir}/ic_launcher_round.png`, size: Math.round(48 * k), variant: { opaque: true, shape: 'circle', padding: o.padding } })
      // Adaptive icon layer: 108 dp, transparent, with the picture inside the 66 dp safe zone.
      files.push({ path: `${dir}/ic_launcher_foreground.png`, size: Math.round(108 * k), variant: { shape: 'square', padding: 19.5 } })
    }
    const adaptive = '<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n    <background android:drawable="@color/ic_launcher_background"/>\n    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n</adaptive-icon>\n'
    files.push({ path: 'android/res/mipmap-anydpi-v26/ic_launcher.xml', text: adaptive })
    files.push({ path: 'android/res/mipmap-anydpi-v26/ic_launcher_round.xml', text: adaptive })
    files.push({
      path: 'android/res/values/ic_launcher_background.xml',
      text: `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${colourOr(o.background, '#ffffff').toUpperCase()}</color>\n</resources>\n`,
    })
    files.push({ path: 'android/play-store-512.png', size: 512, variant: { opaque: true, shape: 'square', padding: o.padding } })
  }
  if (o.web) {
    files.push({ path: 'web/icon-192.png', size: 192, variant: { padding: o.padding } })
    files.push({ path: 'web/icon-512.png', size: 512, variant: { padding: o.padding } })
    // Maskable icons may be cropped to a circle: keep the picture in the middle 80 %.
    files.push({ path: 'web/icon-maskable-512.png', size: 512, variant: { opaque: true, shape: 'square', padding: Math.max(10, o.padding || 0) } })
    files.push({ path: 'web/apple-touch-icon.png', size: 180, variant: { opaque: true, shape: 'square', padding: o.padding } })
    files.push({ path: 'web/favicon.ico', ico: [16, 32, 48] })
    files.push({ path: 'web/site.webmanifest', text: webManifest({ ...o, themeColor: o.background }, { maskable: true }) })
  }
  return files
}

const TEXT_TYPES = { json: 'application/json', xml: 'application/xml', webmanifest: 'application/manifest+json' }

export const appIconGenerator = {
  accept: 'image/*',
  dropLabel: 'Drop your app icon artwork (square, 1024 px or larger is best)',
  actionLabel: 'Make app icons',
  zipName: 'app-icons.zip',
  options: [
    { key: 'ios', label: 'iPhone and iPad', type: 'toggle', default: true },
    { key: 'iosLegacy', label: 'Every iOS size (for Xcode 13 and older)', type: 'toggle', default: false, show: v => v.ios },
    { key: 'android', label: 'Android', type: 'toggle', default: true },
    { key: 'web', label: 'Web app (PWA)', type: 'toggle', default: true },
    { ...fitOption, default: 'cover' },
    { key: 'background', label: 'Background colour', type: 'color', default: '#ffffff', help: 'Fills transparent parts: app stores do not accept see-through icons, and Android uses it behind adaptive icons.' },
    paddingOption,
    appNameOption,
  ],
  notes: [
    'iOS icons are square and filled: the system rounds the corners. Android gets classic, round and adaptive icons for every screen density, and the web set includes a maskable icon.',
    'Download all as a ZIP to keep the folders: copy AppIcon.appiconset into Xcode’s asset catalogue and the res folders into your Android project.',
  ],
  async run(files, o, { progress, signal } = {}) {
    const plan = appIconFiles(o)
    if (!plan.length) return { error: 'Choose at least one platform.' }
    const decoded = await decodeImageFile(files[0])
    try {
      const outputs = []
      for (let i = 0; i < plan.length; i++) {
        signal?.throwIfAborted?.()
        const item = plan[i]
        progress?.(i / plan.length, `Making ${item.path.split('/').pop()}`)
        if (item.text !== undefined) {
          outputs.push({ name: item.path, data: item.text, type: TEXT_TYPES[item.path.split('.').pop()] || 'text/plain' })
        } else if (item.ico) {
          const images = []
          for (const size of item.ico) images.push({ png: await renderPng(decoded, size, { ...o, transparent: true, shape: 'square' }) })
          outputs.push({ name: item.path, data: buildIco(images), type: 'image/x-icon' })
        } else {
          const variant = item.variant || {}
          // Filled with the background colour where the platform needs it, transparent elsewhere.
          const options = { ...o, transparent: !variant.opaque, shape: variant.shape ?? 'square' }
          outputs.push({ name: item.path, data: await renderPng(decoded, item.size, options, variant), type: 'image/png' })
        }
      }
      const small = Math.min(decoded.width, decoded.height)
      return {
        outputs,
        stats: [{ label: 'Files', value: String(outputs.length) }],
        note: small < 1024 && o.ios ? `The picture is ${decoded.width} × ${decoded.height} pixels; the 1024 px store icon is enlarged and may look soft.` : undefined,
      }
    } finally {
      decoded.close()
    }
  },
}

// ── Letter and emoji favicons ────────────────────────────────────────────

export const TEXT_ICON_FONTS = {
  sans: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  serif: 'Georgia, Cambria, "Times New Roman", Times, serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  rounded: 'ui-rounded, "SF Pro Rounded", "Varela Round", "Arial Rounded MT Bold", system-ui, sans-serif',
}

/** Options of the Text & Emoji Favicon page (shown with OptionsForm). */
export const textFaviconOptions = [
  { key: 'text', label: 'Letters or emoji', type: 'text', default: 'F', help: 'One or two characters work best; only the first two are used.' },
  {
    key: 'shape', label: 'Shape', type: 'select', default: 'rounded',
    choices: [{ value: 'rounded', label: 'Rounded square' }, { value: 'circle', label: 'Circle' }, { value: 'square', label: 'Square' }, { value: 'none', label: 'No background' }],
  },
  { key: 'background', label: 'Background colour', type: 'color', default: '#2563eb', help: 'Also fills the Apple icon, which cannot be see-through.' },
  { key: 'color', label: 'Text colour', type: 'color', default: '#ffffff' },
  {
    key: 'font', label: 'Font', type: 'select', default: 'sans',
    choices: [{ value: 'sans', label: 'Sans serif' }, { value: 'serif', label: 'Serif' }, { value: 'rounded', label: 'Rounded' }, { value: 'mono', label: 'Monospace' }],
  },
  { key: 'bold', label: 'Bold', type: 'toggle', default: true },
  { key: 'size', label: 'Text size', type: 'range', min: 30, max: 100, default: 65, unit: '%' },
  { key: 'nudge', label: 'Move up or down', type: 'range', min: -20, max: 20, default: 0, unit: '%' },
  appNameOption,
  themeOption,
]

/** The first one or two characters people see (an emoji with a skin tone counts as one). */
export function iconText(text, max = 2) {
  const source = String(text ?? '').trim()
  const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null
  const chars = segmenter ? Array.from(segmenter.segment(source), s => s.segment) : Array.from(source)
  return chars.slice(0, max).join('')
}

/** A scalable favicon.svg; the text uses the visitor's fonts. */
export function textIconSvg(o) {
  const text = iconText(o.text)
  const size = clampNumber(o.size, 30, 100, 70)
  const shape = o.shape || 'rounded'
  const bg = shape === 'none' ? ''
    : shape === 'circle' ? `<circle cx="50" cy="50" r="50" fill="${escapeXml(o.background)}"/>`
      : `<rect width="100" height="100"${shape === 'rounded' ? ' rx="22"' : ''} fill="${escapeXml(o.background)}"/>`
  const family = escapeXml(TEXT_ICON_FONTS[o.font] || TEXT_ICON_FONTS.sans)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${bg}<text x="50" y="${50 + clampNumber(o.nudge, -30, 30, 0)}" dominant-baseline="central" text-anchor="middle" font-family="${family}" font-weight="${o.bold ? 700 : 400}" font-size="${size}" fill="${escapeXml(o.color)}">${escapeXml(text)}</text></svg>`
}

/** Draws the letter or emoji icon on a size × size canvas context. */
export function paintTextIcon(ctx, size, o) {
  const shape = o.shape || 'rounded'
  ctx.clearRect(0, 0, size, size)
  if (shape !== 'none') {
    iconShape(ctx, size, shape)
    ctx.fillStyle = o.background || '#2563eb'
    ctx.fill()
  }
  const text = iconText(o.text)
  if (!text) return
  const px = (size * clampNumber(o.size, 30, 100, 70)) / 100
  ctx.font = `${o.bold ? 700 : 400} ${px}px ${TEXT_ICON_FONTS[o.font] || TEXT_ICON_FONTS.sans}`
  ctx.fillStyle = o.color || '#ffffff'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  const m = ctx.measureText(text)
  const ascent = m.actualBoundingBoxAscent
  const descent = m.actualBoundingBoxDescent
  // Centre the ink, not the line box, so letters and emoji sit in the middle.
  const baseline = Number.isFinite(ascent) && Number.isFinite(descent) && ascent + descent > 0
    ? size / 2 + (ascent - descent) / 2
    : size / 2 + px * 0.35
  ctx.fillText(text, size / 2, baseline + (size * clampNumber(o.nudge, -30, 30, 0)) / 100)
}
