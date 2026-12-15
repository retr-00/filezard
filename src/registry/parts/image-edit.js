// Registry entries for the "image-edit" group. See ../index.js and docs/adding-tools.md.
import {
  Contrast, Coffee, SunMoon, Layers, SquareSplitHorizontal, Sun, SunDim, Rainbow, PaintBucket, Blend,
  CloudFog, Focus, Mountain, ScanLine, PencilLine, Grid2x2, Gamepad2, Grip, Aperture, Film, WandSparkles, Glasses,
  Move3d, RotateCwSquare, Crop, ArrowRightLeft, FileImage, ImageDown, Shrink, Eraser, Clapperboard,
  Gauge, Pipette, Palette, Signature, EyeOff,
} from 'lucide-react'
import { bindSpec } from '../bind.js'

// Spec modules, loaded on first use.
const graySpecs = () => import('../../specs/image/image-edit-grayscale.js')
const colorSpecs = () => import('../../specs/image/image-edit-color.js')
const filterSpecs = () => import('../../specs/image/image-edit-filters.js')
const stylizeSpecs = () => import('../../specs/image/image-edit-stylize.js')
const visionSpecs = () => import('../../specs/image/image-edit-vision.js')
const effectSpecs = () => import('../../specs/image/image-edit-effects.js')
const geometrySpecs = () => import('../../specs/image/image-edit-geometry.js')
const convertSpecs = () => import('../../specs/image/image-edit-convert.js')
const keyingSpecs = () => import('../../specs/image/image-edit-keying.js')
const optimizeSpecs = () => import('../../specs/image/image-edit-optimize.js')
const colorListSpecs = () => import('../../specs/image/image-edit-colors.js')
const signatureSpecs = () => import('../../specs/image/image-edit-signature.js')

// Bespoke components (their logic is in src/specs/image/image-edit-*.js).
const redactTool = () => import('../../tools/image/image-edit/RedactTool.jsx')

const image = (module, name) => bindSpec('image', module, name)
const effectKeywords = ['photo effect', 'image filter', 'online photo editor']
const convertKeywords = ['image converter', 'change image format', 'convert image', 'batch convert']

// How-to copy for pages where the default for their kind would be wrong.
const OPTIMIZER_GUIDE = {
  steps: [
    'Add one or more images by dragging them into the area above or clicking to browse.',
    'Set a largest width or height if you like, and pick a format or let the tool find the smallest file.',
    'Press Optimise images, compare the sizes in the table, then download the files one by one or as a ZIP.',
  ],
  features: ['Tries WebP, JPG and PNG', 'Keeps originals that are already small', 'Batch with ZIP download', 'Images never leave your device'],
}
const COLORS_GUIDE = {
  steps: [
    'Add an image by dragging it into the area above or clicking to browse.',
    'Choose how many colours you want and whether to group similar shades or count exact colours.',
    'Copy the codes in the format you need, or download the swatches as a PNG.',
  ],
  features: ['Main or exact colours', 'HEX, RGB, HSL and colour names', 'CSS, SCSS, Tailwind, JSON and GIMP palettes', 'The image stays on your device'],
}
const PALETTE_GUIDE = {
  steps: [
    'Add a photo or artwork by dragging it into the area above or clicking to browse.',
    'Pick how many colours the palette should have and how to order them.',
    'Copy the palette as CSS variables, SCSS, Tailwind, JSON or a GIMP palette, or download the swatch strip.',
  ],
  features: ['Perceptual colour grouping', 'Ready-to-paste code', 'Swatch PNG download', 'The image stays on your device'],
}
const REDACT_GUIDE = {
  steps: [
    'Add the picture by dragging it into the area above or clicking to browse.',
    'Drag across every face, name, number or address you want hidden, or use Add a box and type its position.',
    'Choose solid boxes or pixelation, check the preview, and download the redacted copy.',
  ],
  features: ['Covered pixels are replaced, not hidden', 'Metadata is not copied', 'Works with touch and keyboard', 'The picture never leaves your device'],
}
const SIGNATURE_GUIDE = {
  steps: [
    'Photograph or scan the signature on plain paper and add the picture above.',
    'Adjust the ink sensitivity until the strokes are complete and the paper is clear, and choose the ink colour.',
    'Download the transparent PNG and place it on your documents.',
  ],
  features: ['Transparent PNG', 'Copes with shadows and uneven light', 'Trims to the signature', 'Photos never leave your device'],
}

/** A format page, e.g. pair('jpgToPng', 'JPG', 'PNG'). */
const pair = (name, from, to) => ({
  kind: 'image',
  keywords: [...convertKeywords, `${from} to ${to}`.toLowerCase(), `convert ${from} to ${to}`.toLowerCase(), `${from.toLowerCase()} ${to.toLowerCase()}`],
  load: image(convertSpecs, name),
})

export default [
  // Maintainer exemplar for the image shell (keep as is; add entries below).
  {
    id: 'grayscale-image', name: 'Grayscale Image', icon: Contrast, kind: 'image',
    desc: 'Turn photos black and white, with a choice of method and strength',
    keywords: ['black and white', 'greyscale', 'desaturate', 'monochrome', 'b&w photo'],
    load: bindSpec('image', graySpecs, 'grayscale'),
  },

  // ── All effects on one page ─────────────────────────────────────────────
  {
    id: 'image-effects', name: 'Image Effects', icon: WandSparkles, kind: 'image',
    desc: 'Try twenty photo effects on one page, from sepia and duotone to sketch, halftone and pixel art',
    keywords: [...effectKeywords, 'photo effects', 'picture effects', 'apply filter to photo', 'image effects online', 'artistic effects'],
    load: image(effectSpecs, 'imageEffects'),
  },

  // ── Colour effects ──────────────────────────────────────────────────────
  {
    id: 'sepia-filter', name: 'Sepia Filter', icon: Coffee, kind: 'image',
    desc: 'Give photos the warm brown tone of an old print, with an optional faded look',
    keywords: [...effectKeywords, 'sepia', 'vintage photo', 'old photo effect', 'brown tone', 'antique', 'retro filter'],
    load: image(colorSpecs, 'sepiaFilter'),
  },
  {
    id: 'invert-image', name: 'Invert Image Colors', icon: SunMoon, kind: 'image',
    desc: 'Make a photo negative, or swap light and dark while every colour keeps its hue',
    keywords: [...effectKeywords, 'invert colors', 'negative', 'inverse image', 'dark mode screenshot', 'invert colours', 'reverse colors'],
    load: image(colorSpecs, 'invertImage'),
  },
  {
    id: 'posterize-image', name: 'Posterize Image', icon: Layers, kind: 'image',
    desc: 'Reduce a picture to a few flat levels of each colour for a screen-print poster look',
    keywords: [...effectKeywords, 'posterize', 'posterise', 'reduce colors', 'color levels', 'pop art', 'flat colours'],
    load: image(colorSpecs, 'posterizeImage'),
  },
  {
    id: 'threshold-image', name: 'Image Threshold', icon: SquareSplitHorizontal, kind: 'image',
    desc: 'Turn a picture into two colours, split at a brightness level you set or one found automatically',
    keywords: [...effectKeywords, 'threshold', 'black and white only', 'binarize', 'stencil', 'bitmap', 'otsu', 'two colour image'],
    load: image(colorSpecs, 'thresholdImage'),
  },
  {
    id: 'solarize-image', name: 'Solarize Image', icon: Sun, kind: 'image',
    desc: 'Invert the brightest tones of a photo for the surreal darkroom solarization look',
    keywords: [...effectKeywords, 'solarize', 'solarise', 'sabattier', 'solarization', 'darkroom effect', 'psychedelic'],
    load: image(colorSpecs, 'solarizeImage'),
  },
  {
    id: 'gamma-correction', name: 'Gamma Correction', icon: SunDim, kind: 'image',
    desc: 'Brighten or darken the midtones of a photo without clipping its blacks and whites',
    keywords: [...effectKeywords, 'gamma', 'midtones', 'brighten dark photo', 'fix underexposed', 'color cast', 'levels'],
    load: image(colorSpecs, 'gammaCorrection'),
  },
  {
    id: 'hue-shift', name: 'Hue Shift', icon: Rainbow, kind: 'image',
    desc: 'Turn every colour of a picture around the colour wheel and adjust the saturation',
    keywords: [...effectKeywords, 'hue', 'change colors', 'recolor image', 'color shift', 'saturation', 'hue rotate'],
    load: image(colorSpecs, 'hueShift'),
  },
  {
    id: 'colorize-image', name: 'Colorize Image (Tint)', icon: PaintBucket, kind: 'image',
    desc: 'Wash a whole photo in one colour you pick, like a toned print',
    keywords: [...effectKeywords, 'tint', 'colorize', 'colourise', 'color overlay', 'monotone', 'tone photo'],
    load: image(colorSpecs, 'colorizeImage'),
  },
  {
    id: 'duotone-generator', name: 'Duotone Generator', icon: Blend, kind: 'image',
    desc: 'Map a photo’s shadows and highlights to two colours for a bold duotone poster look',
    keywords: [...effectKeywords, 'duotone', 'two tone', 'gradient map', 'two colour photo', 'poster effect'],
    load: image(colorSpecs, 'duotoneGenerator'),
  },

  // ── Blur, sharpen and edges ─────────────────────────────────────────────
  {
    id: 'blur-image', name: 'Blur Image', icon: CloudFog, kind: 'image',
    desc: 'Soften a whole picture with a smooth Gaussian blur of any strength',
    keywords: [...effectKeywords, 'blur photo', 'gaussian blur', 'soften image', 'blur whole image', 'defocus', 'smooth image'],
    load: image(filterSpecs, 'blurImage'),
  },
  {
    id: 'sharpen-image', name: 'Sharpen Image', icon: Focus, kind: 'image',
    desc: 'Crisp up soft or slightly blurry photos with an unsharp mask that leaves smooth areas alone',
    keywords: [...effectKeywords, 'sharpen photo', 'unsharp mask', 'make image clearer', 'enhance details', 'deblur', 'crisp'],
    load: image(filterSpecs, 'sharpenImage'),
  },
  {
    id: 'emboss-image', name: 'Emboss Image', icon: Mountain, kind: 'image',
    desc: 'Turn a picture into a raised relief lit from the side, in grey stone or its own colours',
    keywords: [...effectKeywords, 'emboss', 'relief', 'stone effect', 'engrave', '3d effect', 'bevel'],
    load: image(filterSpecs, 'embossImage'),
  },
  {
    id: 'edge-detection', name: 'Edge Detection', icon: ScanLine, kind: 'image',
    desc: 'Find the outlines in a photo and draw them as white lines on black or as a line drawing',
    keywords: [...effectKeywords, 'edge detection', 'outline', 'find edges', 'sobel', 'line art', 'contour', 'trace image'],
    load: image(filterSpecs, 'edgeDetection'),
  },
  {
    id: 'photo-to-sketch', name: 'Photo to Sketch', icon: PencilLine, kind: 'image',
    desc: 'Turn a photo into a pencil drawing, in grey or coloured pencil',
    keywords: [...effectKeywords, 'pencil sketch', 'sketch effect', 'drawing from photo', 'image to sketch', 'pencil drawing', 'line drawing'],
    load: image(filterSpecs, 'photoToSketch'),
  },

  // ── Stylize ─────────────────────────────────────────────────────────────
  {
    id: 'pixelate-image', name: 'Pixelate Image', icon: Grid2x2, kind: 'image',
    desc: 'Turn a whole picture into large square blocks of colour',
    keywords: [...effectKeywords, 'pixelate', 'pixelated', 'mosaic', 'censor', 'blocky', 'low resolution effect'],
    load: image(stylizeSpecs, 'pixelateImage'),
  },
  {
    id: 'pixel-art-maker', name: 'Pixel Art Maker', icon: Gamepad2, kind: 'image',
    desc: 'Turn a photo into retro pixel art with big pixels and a small palette, with optional dithering',
    keywords: [...effectKeywords, 'pixel art', '8-bit', '8 bit', 'retro game', 'sprite', 'pixel art converter', 'dithering'],
    load: image(stylizeSpecs, 'pixelArtMaker'),
  },
  {
    id: 'halftone-generator', name: 'Halftone Generator', icon: Grip, kind: 'image',
    desc: 'Print a photo as halftone dots: newspaper black, the picture’s own colours or four-colour CMYK',
    keywords: [...effectKeywords, 'halftone', 'dots effect', 'comic dots', 'newspaper print', 'cmyk', 'pop art', 'ben day dots'],
    load: image(stylizeSpecs, 'halftoneGenerator'),
  },
  {
    id: 'vignette-effect', name: 'Vignette Effect', icon: Aperture, kind: 'image',
    desc: 'Darken or fade the edges of a photo to draw the eye to the middle',
    keywords: [...effectKeywords, 'vignette', 'dark corners', 'edge fade', 'soft edges', 'lens effect', 'vintage'],
    load: image(stylizeSpecs, 'vignetteEffect'),
  },
  {
    id: 'film-grain', name: 'Film Grain Effect', icon: Film, kind: 'image',
    desc: 'Add the fine grain of analogue film to a photo, in grey or colour',
    keywords: [...effectKeywords, 'film grain', 'add noise', 'grainy photo', 'analog look', 'film look', 'noise effect'],
    load: image(stylizeSpecs, 'filmGrainEffect'),
  },

  // ── Rotate, transform and crop ──────────────────────────────────────────
  {
    id: 'image-transform', name: 'Image Transform', icon: Move3d, kind: 'image',
    desc: 'Rotate by any angle, flip, scale and skew images, with transparent or coloured corners',
    keywords: ['skew image', 'shear image', 'rotate image by angle', 'straighten photo', 'flip image', 'mirror image', 'scale image', 'tilt'],
    load: image(geometrySpecs, 'imageTransform'),
  },
  {
    id: 'batch-rotate-images', name: 'Batch Rotate Images', icon: RotateCwSquare, kind: 'image',
    desc: 'Rotate or flip many images at once by 90°, 180° or any angle and download them as a ZIP',
    keywords: ['bulk rotate', 'rotate multiple images', 'rotate photos', 'turn images', 'batch flip', 'rotate 90 degrees'],
    load: image(geometrySpecs, 'batchRotateImages'),
  },
  {
    id: 'batch-crop-images', name: 'Batch Crop Images', icon: Crop, kind: 'image',
    desc: 'Crop many images the same way: to an aspect ratio, an exact size or by trimming the edges',
    keywords: ['bulk crop', 'crop multiple images', 'crop to square', 'crop to 16:9', 'trim edges', 'aspect ratio crop', 'center crop'],
    load: image(geometrySpecs, 'batchCropImages'),
  },

  // ── Format conversion ───────────────────────────────────────────────────
  {
    id: 'batch-image-converter', name: 'Batch Image Converter', icon: ArrowRightLeft, kind: 'image',
    desc: 'Convert many images at once to JPG, PNG or WebP and download them as a ZIP',
    keywords: [...convertKeywords, 'bulk image converter', 'convert multiple images', 'jpg', 'png', 'webp', 'avif', 'bmp'],
    load: image(convertSpecs, 'formatConverter'),
  },
  { id: 'jpg-to-png', name: 'JPG to PNG', icon: FileImage, desc: 'Convert JPG photos to lossless PNG files, one at a time or many at once', ...pair('jpgToPng', 'JPG', 'PNG') },
  { id: 'png-to-jpg', name: 'PNG to JPG', icon: ImageDown, desc: 'Turn PNG images into smaller JPG files, with a colour of your choice behind any transparency', ...pair('pngToJpg', 'PNG', 'JPG') },
  { id: 'jpg-to-webp', name: 'JPG to WebP', icon: Shrink, desc: 'Convert JPG photos to WebP for smaller files on the web, with adjustable quality', ...pair('jpgToWebp', 'JPG', 'WebP') },
  { id: 'png-to-webp', name: 'PNG to WebP', icon: Shrink, desc: 'Convert PNG images to WebP for lighter web graphics that keep their transparency', ...pair('pngToWebp', 'PNG', 'WebP') },
  { id: 'webp-to-jpg', name: 'WebP to JPG', icon: ImageDown, desc: 'Turn WebP images into JPG files that open in any app', ...pair('webpToJpg', 'WebP', 'JPG') },
  { id: 'webp-to-png', name: 'WebP to PNG', icon: FileImage, desc: 'Turn WebP images into PNG files, keeping any transparency', ...pair('webpToPng', 'WebP', 'PNG') },
  { id: 'avif-to-jpg', name: 'AVIF to JPG', icon: ImageDown, desc: 'Convert AVIF images to JPG in Chrome, Edge or Firefox, which open AVIF natively', ...pair('avifToJpg', 'AVIF', 'JPG') },
  { id: 'avif-to-png', name: 'AVIF to PNG', icon: FileImage, desc: 'Convert AVIF images to PNG in Chrome, Edge or Firefox, which open AVIF natively', ...pair('avifToPng', 'AVIF', 'PNG') },
  { id: 'bmp-to-png', name: 'BMP to PNG', icon: FileImage, desc: 'Convert BMP bitmaps into compact, lossless PNG files', ...pair('bmpToPng', 'BMP', 'PNG') },
  { id: 'gif-to-png', name: 'GIF to PNG', icon: FileImage, desc: 'Save GIF images as PNG files; an animated GIF gives its first frame', ...pair('gifToPng', 'GIF', 'PNG') },

  {
    id: 'redact-image', name: 'Redact Image', icon: EyeOff, kind: 'image', guide: REDACT_GUIDE,
    desc: 'Cover faces, names and numbers in a picture with solid boxes or pixelation and save a clean copy',
    keywords: ['redact', 'censor image', 'hide information in screenshot', 'black out text', 'blur face', 'pixelate face', 'hide license plate', 'anonymize photo'],
    load: redactTool,
  },
  {
    id: 'image-optimizer', name: 'Image Optimizer', icon: Gauge, kind: 'file', guide: OPTIMIZER_GUIDE,
    desc: 'Shrink images for the web: cap their size, try WebP, JPG and PNG, and keep whichever file is smallest',
    keywords: ['optimize images', 'reduce image size', 'compress images for web', 'smaller images', 'web images', 'bulk optimize', 'page speed'],
    load: bindSpec('file', optimizeSpecs, 'imageOptimizer'),
  },

  // ── Colours from images ─────────────────────────────────────────────────
  {
    id: 'image-color-extractor', name: 'Image Color Extractor', icon: Pipette, kind: 'file', guide: COLORS_GUIDE,
    desc: 'List the main or exact colours of an image with HEX, RGB and HSL codes and how much of it each covers',
    keywords: ['color extractor', 'extract colors from image', 'colors in image', 'dominant color', 'image colour picker', 'hex codes from image', 'logo colors'],
    load: bindSpec('file', colorListSpecs, 'colorExtractor'),
  },
  {
    id: 'image-color-palette', name: 'Image to Color Palette', icon: Palette, kind: 'file', guide: PALETTE_GUIDE,
    desc: 'Turn a photo into a palette of matching colours and copy it as CSS, SCSS, Tailwind, JSON or a GIMP palette',
    keywords: ['palette from image', 'photo to palette', 'color palette from photo', 'colour scheme from image', 'image palette generator', 'brand colors'],
    load: bindSpec('file', colorListSpecs, 'imagePalette'),
  },

  // ── Backgrounds ─────────────────────────────────────────────────────────
  {
    id: 'signature-extractor', name: 'Signature Extractor', icon: Signature, kind: 'file', guide: SIGNATURE_GUIDE,
    desc: 'Lift a handwritten signature off a photo or scan into a transparent PNG for your documents',
    keywords: ['transparent signature', 'signature png', 'extract signature', 'signature background remover', 'e-signature image', 'scan signature'],
    load: bindSpec('file', signatureSpecs, 'signatureExtractor'),
  },
  {
    id: 'remove-white-background', name: 'Remove White Background', icon: Eraser, kind: 'image',
    desc: 'Make the white background of logos, scans and product photos transparent, with clean soft edges',
    keywords: ['transparent background', 'white to transparent', 'remove background', 'logo transparent', 'png transparent', 'make background transparent'],
    load: image(keyingSpecs, 'removeWhiteBackground'),
  },
  {
    id: 'green-screen-remover', name: 'Green Screen Remover', icon: Clapperboard, kind: 'image',
    desc: 'Remove a green or blue screen from photos and stills, with spill removal and a new background',
    keywords: ['chroma key', 'green screen', 'blue screen', 'remove green background', 'keying', 'transparent background'],
    load: image(keyingSpecs, 'greenScreenRemover'),
  },

  // ── Accessibility ───────────────────────────────────────────────────────
  {
    id: 'color-blindness-simulator', name: 'Color Blindness Simulator', icon: Glasses, kind: 'image',
    desc: 'See a picture as people with red-green or blue-yellow colour blindness see it, or all types side by side',
    keywords: ['color blind', 'colour blindness', 'protanopia', 'deuteranopia', 'tritanopia', 'achromatopsia', 'cvd simulator', 'accessibility', 'a11y', 'daltonism'],
    load: image(visionSpecs, 'colorBlindnessSimulator'),
  },
]
