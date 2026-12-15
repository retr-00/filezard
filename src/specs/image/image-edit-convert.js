// Image format conversion (ImageOpTool specs): Batch Image Converter and one page per
// common pair (JPG to PNG, WebP to JPG, AVIF to PNG...). The picture is redrawn unchanged
// and saved by the browser's own encoder in the chosen format; for JPG, transparent areas
// are painted with a background colour first, both in the preview and in the file.
// Opening AVIF, WebP, BMP and GIF relies on the browser's built-in decoders.
import { preset } from '../util.js'
import { num, hexColor } from './image-edit-pixels.js'

export const FORMATS = {
  png: { type: 'image/png', label: 'PNG' },
  jpeg: { type: 'image/jpeg', label: 'JPG' },
  webp: { type: 'image/webp', label: 'WebP' },
}

const formatOf = o => (FORMATS[o.format] ? o.format : 'png')

// Browsers decode only the first frame of an animation, and canvases hold one picture.
const ANIMATION_NOTE = 'Animated GIF, PNG (APNG), WebP and AVIF files are saved as their first frame.'

export const formatConverter = {
  options: [
    {
      key: 'format', label: 'Convert to', type: 'select', default: 'png',
      choices: [
        { value: 'png', label: 'PNG (lossless, keeps transparency)' },
        { value: 'jpeg', label: 'JPG (small files for photos, no transparency)' },
        { value: 'webp', label: 'WebP (small files, keeps transparency)' },
      ],
    },
    { key: 'quality', label: 'Quality', type: 'range', min: 10, max: 100, default: 90, unit: '%', show: v => v.format !== 'png', help: 'Lower is smaller and softer. 80–90% looks the same as the original for most photos.' },
    { key: 'background', label: 'Fill transparent areas with', type: 'color', default: '#ffffff', show: v => v.format === 'jpeg', help: 'JPG cannot store transparency.' },
  ],
  notes: [
    'Converting does not change the picture’s size. Metadata such as camera details and GPS location is not copied into the new file.',
    'Browsers that cannot write WebP (some older Safari versions) save a PNG instead, and the file name says so.',
    ANIMATION_NOTE,
  ],
  transform(size, o) {
    const jpeg = formatOf(o) === 'jpeg'
    return {
      width: size.width,
      height: size.height,
      draw(ctx, source) {
        if (jpeg) {
          ctx.fillStyle = hexColor(o.background)
          ctx.fillRect(0, 0, size.width, size.height)
        }
        ctx.drawImage(source, 0, 0)
      },
    }
  },
  output: {
    type: o => FORMATS[formatOf(o)].type,
    quality: o => num(o.quality, 90, 10, 100) / 100,
    background: o => hexColor(o.background),
    suffix: '',
  },
}

const JPG = '.jpg,.jpeg,image/jpeg'
const PNG = '.png,image/png'
const WEBP = '.webp,image/webp'
const AVIF = '.avif,image/avif'
const AVIF_NOTE = 'AVIF opens in current Chrome, Edge and Firefox, which decode it natively. Browsers without AVIF support show an error instead.'
const GIF_NOTE = 'Animated GIFs are saved as their first frame.'
const firstFrame = kind => `An animated ${kind} file is saved as its first frame.`
const PAIR_NOTES = formatConverter.notes.filter(note => note !== ANIMATION_NOTE)

/** A page for one source format and one target format. */
function pair(format, accept, extraNotes = []) {
  return preset(formatConverter, { fixed: { format }, accept, notes: [...extraNotes, ...PAIR_NOTES] })
}

export const jpgToPng = pair('png', JPG)
export const pngToJpg = pair('jpeg', PNG, [firstFrame('PNG (APNG)')])
export const jpgToWebp = pair('webp', JPG)
export const pngToWebp = pair('webp', PNG, [firstFrame('PNG (APNG)')])
export const webpToJpg = pair('jpeg', WEBP, [firstFrame('WebP')])
export const webpToPng = pair('png', WEBP, [firstFrame('WebP')])
export const avifToJpg = pair('jpeg', AVIF, [AVIF_NOTE, firstFrame('AVIF')])
export const avifToPng = pair('png', AVIF, [AVIF_NOTE, firstFrame('AVIF')])
export const bmpToPng = pair('png', '.bmp,image/bmp')
export const gifToPng = pair('png', '.gif,image/gif', [GIF_NOTE])
