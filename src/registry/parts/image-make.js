// Registry entries for the "image-make" group. See ../index.js and docs/adding-tools.md.
import {
  Aperture, Frame, SquareRoundCorner, CircleDashed, PanelBottom, LetterText,
  WandSparkles, PanelsTopLeft, AppWindowMac, AppWindow, Smartphone, Laptop,
  Grid3x3, Combine, GalleryVertical, GalleryHorizontalEnd, LayoutGrid, Grid2x2,
  ImageDown, Star, Blocks, Film, Clapperboard, Ruler, SquareTerminal, FileImage, Images,
  SquareSplitHorizontal, Eye, SmilePlus,
} from 'lucide-react'
import { bindSpec } from '../bind.js'

// Spec modules, loaded on first use.
const photoSpecs = () => import('../../specs/image/image-make-photo.js')
const borderSpecs = () => import('../../specs/image/image-make-border.js')
const circleSpecs = () => import('../../specs/image/image-make-circle.js')
const textSpecs = () => import('../../specs/image/image-make-text.js')
const frameSpecs = () => import('../../specs/image/image-make-frames.js')
const splitSpecs = () => import('../../specs/image/image-make-split.js')
const combineSpecs = () => import('../../specs/image/image-make-combine.js')
const sheetSpecs = () => import('../../specs/image/image-make-sheets.js')
const iconSpecs = () => import('../../specs/image/image-make-icons.js')
const gifSpecs = () => import('../../specs/image/image-make-gif.js')
const dimensionSpecs = () => import('../../specs/image/image-make-dimensions.js')
const asciiSpecs = () => import('../../specs/image/image-make-ascii.js')
const svgSpecs = () => import('../../specs/image/image-make-svg.js')
const pdfImageSpecs = () => import('../../specs/image/image-make-pdf-images.js')

// Bespoke components.
const compareTool = () => import('../../tools/image/image-make/ImageCompareTool.jsx')
const viewerTool = () => import('../../tools/image/image-make/ImageViewerTool.jsx')
const textFaviconTool = () => import('../../tools/image/image-make/TextFaviconTool.jsx')

const frame = name => bindSpec('image', frameSpecs, name)
const mockupKeywords = ['mockup', 'screenshot frame', 'device frame', 'transparent png']

export default [
  // ── Editing one picture at a time (batches welcome) ────────────────────
  {
    id: 'photo-editor', name: 'Photo Editor', icon: Aperture, kind: 'image',
    desc: 'Crop, straighten and rotate photos, fine-tune light and colour, and add a look, vignette or grain',
    keywords: ['edit photo', 'image editor', 'adjust brightness', 'contrast', 'saturation', 'straighten photo', 'photo filter', 'crop and rotate', 'warm photo', 'film grain'],
    load: bindSpec('image', photoSpecs, 'photoEditor'),
  },
  {
    id: 'add-image-border', name: 'Add Border to Image', icon: Frame, kind: 'image',
    desc: 'Put a coloured border or an instant-photo frame around pictures, with optional rounded corners',
    keywords: ['image border', 'photo frame', 'add frame to photo', 'white border', 'polaroid frame', 'picture border', 'padding around image'],
    load: bindSpec('image', borderSpecs, 'imageBorder'),
  },
  {
    id: 'round-image-corners', name: 'Round Image Corners', icon: SquareRoundCorner, kind: 'image',
    desc: 'Give pictures rounded corners with a transparent background, in pixels or percent',
    keywords: ['rounded corners', 'round corners', 'border radius image', 'rounded image', 'curved corners', 'transparent corners'],
    load: bindSpec('image', borderSpecs, 'roundCorners'),
  },
  {
    id: 'circle-crop', name: 'Crop Image to a Circle', icon: CircleDashed, kind: 'image',
    desc: 'Cut a photo into a circle with transparent corners, ready for avatars and profile pictures',
    keywords: ['circle crop', 'round crop', 'circular image', 'crop circle', 'round photo', 'avatar maker', 'transparent png circle'],
    load: bindSpec('image', circleSpecs, 'circleCrop'),
  },
  {
    id: 'add-caption-to-image', name: 'Add Caption to Image', icon: PanelBottom, kind: 'image',
    desc: 'Write a caption in a band below, above or over the bottom of a picture',
    keywords: ['caption photo', 'image caption', 'text under image', 'add title to picture', 'photo caption maker', 'label image'],
    load: bindSpec('image', textSpecs, 'addCaption'),
  },
  {
    id: 'add-text-to-image', name: 'Add Text to Image', icon: LetterText, kind: 'image',
    desc: 'Place styled text in a corner, along an edge or in the middle of a picture, with an outline, shadow, box and rotation',
    keywords: ['text on image', 'write on photo', 'put text on picture', 'text overlay', 'add words to image', 'image text editor'],
    load: bindSpec('image', textSpecs, 'addText'),
  },

  // ── Screenshots in frames ───────────────────────────────────────────────
  {
    id: 'screenshot-beautifier', name: 'Screenshot Beautifier', icon: WandSparkles, kind: 'image',
    desc: 'Put screenshots on a gradient with padding, rounded corners, a shadow and an optional window or device frame',
    keywords: [...mockupKeywords, 'beautify screenshot', 'screenshot background', 'pretty screenshot', 'screenshot editor', 'gradient background', 'code screenshot frame'],
    load: frame('screenshotBeautifier'),
  },
  {
    id: 'browser-mockup', name: 'Browser Window Mockup', icon: PanelsTopLeft, kind: 'image',
    desc: 'Show a screenshot inside a simple browser window with an address bar of your choice',
    keywords: [...mockupKeywords, 'browser frame', 'website mockup', 'browser screenshot', 'address bar', 'web page mockup'],
    load: frame('browserMockup'),
  },
  {
    id: 'mac-window-frame', name: 'Mac-Style Window Frame', icon: AppWindowMac, kind: 'image',
    desc: 'Wrap a screenshot in a window with three coloured dots and a title, light or dark',
    keywords: [...mockupKeywords, 'macos window frame', 'mac screenshot frame', 'traffic light buttons', 'window chrome', 'app window mockup'],
    load: frame('macWindowFrame'),
  },
  {
    id: 'windows-window-frame', name: 'Windows-Style Window Frame', icon: AppWindow, kind: 'image',
    desc: 'Wrap a screenshot in a window with a title bar and minimise, maximise and close signs',
    keywords: [...mockupKeywords, 'windows 11 window frame', 'windows screenshot frame', 'title bar', 'window chrome', 'app window mockup'],
    load: frame('windowsWindowFrame'),
  },
  {
    id: 'phone-mockup', name: 'Phone Mockup', icon: Smartphone, kind: 'image',
    desc: 'Show an app screenshot inside a simple phone frame, upright or sideways, on any background',
    keywords: [...mockupKeywords, 'mobile mockup', 'iphone mockup', 'android mockup', 'app screenshot mockup', 'smartphone frame'],
    load: frame('phoneMockup'),
  },
  {
    id: 'laptop-mockup', name: 'Laptop Mockup', icon: Laptop, kind: 'image',
    desc: 'Show a website or app screenshot on a simple laptop screen',
    keywords: [...mockupKeywords, 'macbook mockup', 'notebook mockup', 'website on laptop', 'desktop screenshot mockup', 'computer frame'],
    load: frame('laptopMockup'),
  },

  // ── Cutting up and putting together ────────────────────────────────────
  {
    id: 'image-splitter', name: 'Image Splitter', icon: Grid3x3, kind: 'file',
    desc: 'Cut a picture into a grid of tiles or tiles of a set size, and download them as a ZIP',
    keywords: ['split image', 'cut image into pieces', 'image grid maker', 'instagram grid', 'tile image', 'slice image', 'carousel split', 'divide picture'],
    load: bindSpec('file', splitSpecs, 'imageSplitter'),
  },
  {
    id: 'combine-images', name: 'Combine Images', icon: Combine, kind: 'file',
    desc: 'Put pictures side by side, top to bottom or in a grid, with spacing and a background',
    keywords: ['merge images', 'join images', 'photos side by side', 'image collage', 'put two pictures together', 'stack images', 'combine photos'],
    load: bindSpec('file', combineSpecs, 'combineImages'),
  },
  {
    id: 'stitch-screenshots-vertical', name: 'Stitch Screenshots Vertically', icon: GalleryVertical, kind: 'file',
    desc: 'Join scrolling screenshots into one long picture, keeping overlapping parts and fixed bars only once',
    keywords: ['long screenshot', 'scrolling screenshot', 'stitch screenshots', 'combine screenshots', 'full page screenshot', 'chat screenshot', 'merge screenshots vertically'],
    load: bindSpec('file', combineSpecs, 'stitchVertical'),
  },
  {
    id: 'stitch-screenshots-horizontal', name: 'Stitch Screenshots Side by Side', icon: GalleryHorizontalEnd, kind: 'file',
    desc: 'Join screenshots left to right into one wide picture, keeping parts that repeat exactly only once',
    keywords: ['stitch horizontally', 'wide screenshot', 'merge screenshots horizontally', 'join side by side', 'horizontal scroll screenshot', 'combine screenshots horizontally'],
    load: bindSpec('file', combineSpecs, 'stitchHorizontal'),
  },
  {
    id: 'contact-sheet-maker', name: 'Contact Sheet Maker', icon: LayoutGrid, kind: 'file',
    desc: 'Lay out many photos as labelled thumbnails on one sheet or on printable pages',
    keywords: ['contact sheet', 'photo index print', 'thumbnail sheet', 'image catalog', 'proof sheet', 'photo grid print', 'thumbnails with file names'],
    load: bindSpec('file', sheetSpecs, 'contactSheet'),
  },
  {
    id: 'sprite-sheet-generator', name: 'Sprite Sheet Generator', icon: Grid2x2, kind: 'file',
    desc: 'Pack icons or animation frames into one sprite sheet PNG with CSS classes and JSON frame data',
    keywords: ['css sprites', 'sprite sheet maker', 'texture atlas', 'spritesheet', 'game sprites', 'icon sprite', 'animation frames sheet', 'phaser pixi atlas'],
    load: bindSpec('file', sheetSpecs, 'spriteSheet'),
  },

  // ── Icons ───────────────────────────────────────────────────────────────
  {
    id: 'favicon-generator', name: 'Favicon Generator', icon: Star, kind: 'file',
    desc: 'Turn a logo into favicon.ico, PNG icons for phones and browsers, a web manifest and the HTML tags',
    keywords: ['favicon maker', 'favicon.ico', 'website icon', 'apple touch icon', 'site icon', 'browser tab icon', 'favicon from image', 'webmanifest'],
    load: bindSpec('file', iconSpecs, 'faviconGenerator'),
  },
  {
    id: 'text-favicon', name: 'Text & Emoji Favicon Maker', icon: SmilePlus, kind: 'visual',
    desc: 'Make a favicon from a letter or an emoji on a coloured shape, with ICO, PNG and SVG files',
    keywords: ['emoji favicon', 'letter favicon', 'favicon from text', 'initials icon', 'favicon generator text', 'svg favicon', 'monogram icon'],
    load: textFaviconTool,
  },
  {
    id: 'image-to-ico', name: 'Image to ICO Converter', icon: ImageDown, kind: 'file',
    desc: 'Convert PNG, JPG or other pictures to .ico icons with the sizes you need',
    keywords: ['png to ico', 'jpg to ico', 'ico converter', 'make ico file', 'windows icon', 'convert to icon', 'ico maker'],
    load: bindSpec('file', iconSpecs, 'imageToIco'),
  },
  {
    id: 'app-icon-generator', name: 'App Icon Generator', icon: Blocks, kind: 'file',
    desc: 'Make every icon size for iOS, Android and web apps from one picture, with Xcode and Android project files',
    keywords: ['ios app icon', 'android app icon', 'appiconset', 'mipmap icons', 'adaptive icon', 'pwa icons', 'maskable icon', 'icon sizes'],
    load: bindSpec('file', iconSpecs, 'appIconGenerator'),
  },

  // ── Animated GIFs ───────────────────────────────────────────────────────
  {
    id: 'gif-maker', name: 'GIF Maker', icon: Film, kind: 'file',
    desc: 'Turn a series of pictures into an animated GIF with your timing, size and looping',
    keywords: ['make gif', 'animated gif', 'images to gif', 'photos to gif', 'gif creator', 'slideshow gif', 'png to gif', 'gif animation'],
    load: bindSpec('file', gifSpecs, 'gifMaker'),
  },
  {
    id: 'gif-frame-extractor', name: 'GIF Frame Extractor', icon: Clapperboard, kind: 'file',
    desc: 'Split an animated GIF into its frames as PNG pictures, with each frame’s timing',
    keywords: ['gif to png', 'gif frames', 'split gif', 'extract frames from gif', 'gif to images', 'gif splitter', 'gif to jpg'],
    load: bindSpec('file', gifSpecs, 'gifFrameExtractor'),
  },

  // ── Converting and inspecting ───────────────────────────────────────────
  {
    id: 'image-viewer', name: 'Image Viewer', icon: Eye, kind: 'live',
    desc: 'Look at pictures closely: zoom, move, turn, see single pixels and their colours, and flick through many',
    keywords: ['photo viewer', 'view image online', 'open image', 'zoom image', 'pixel colour', 'svg viewer', 'picture viewer', 'image zoom'],
    guide: {
      steps: [
        'Drop one or more pictures in the box above, or click to choose them.',
        'Zoom with the wheel, the buttons or + and -, drag to move, and press R to turn the view.',
        'Point at any pixel to see its position and colour; use the arrow keys for the next picture.',
      ],
      features: ['Zoom up to 6400 %', 'Pixel colours', 'Full screen', 'Nothing is uploaded'],
    },
    load: viewerTool,
  },
  {
    id: 'compare-images', name: 'Compare Images', icon: SquareSplitHorizontal, kind: 'live',
    desc: 'Compare two pictures with a slider, side by side or faded, and highlight every pixel that changed',
    keywords: ['image diff', 'before and after', 'compare photos', 'image comparison slider', 'find differences', 'visual diff', 'spot the difference'],
    guide: {
      steps: [
        'Drop the two pictures to compare in the box above.',
        'Drag the divider, view them side by side or fade one into the other.',
        'Open Differences to see changed pixels in colour and how many changed, and download that picture.',
      ],
      features: ['Before-and-after slider', 'Pixel-exact differences', 'Tolerance for JPEG noise', 'Nothing is uploaded'],
    },
    load: compareTool,
  },
  {
    id: 'image-dimensions', name: 'Image Dimensions Checker', icon: Ruler, kind: 'file',
    desc: 'See the width, height, aspect ratio, megapixels and print size of many pictures at once',
    keywords: ['image size checker', 'check image resolution', 'photo dimensions', 'image width height', 'aspect ratio of image', 'dpi checker', 'pixel size', 'megapixels'],
    guide: {
      steps: [
        'Drop one or more pictures in the box above, or click to choose them.',
        'Read each picture’s size, shape, megapixels and resolution; one picture also shows its print size.',
        'For many pictures, copy the table or download it as a spreadsheet (CSV).',
      ],
      features: ['Reads file headers, so it is fast', 'Sideways phone photos shown as they appear', 'JPEG, PNG, WebP, GIF, HEIC, AVIF, SVG, ICO and more', 'Nothing is uploaded'],
    },
    load: bindSpec('file', dimensionSpecs, 'imageDimensions'),
  },
  {
    id: 'image-to-ascii', name: 'Image to ASCII Art', icon: SquareTerminal, kind: 'file',
    desc: 'Turn a picture into text art made of characters, plain or in colour',
    keywords: ['ascii art generator', 'picture to text', 'photo to ascii', 'text art', 'ascii converter image', 'character art'],
    load: bindSpec('file', asciiSpecs, 'imageToAscii'),
  },
  {
    id: 'svg-to-png', name: 'SVG to PNG Converter', icon: FileImage, kind: 'file',
    desc: 'Convert many SVG files to sharp PNG pictures at the scale or size you choose',
    keywords: ['svg to png', 'convert svg', 'svg converter', 'svg to image', 'batch svg to png', 'rasterize svg', 'svg export png'],
    load: bindSpec('file', svgSpecs, 'svgToPng'),
  },
  {
    id: 'extract-pdf-images', name: 'Extract Images from PDF', icon: Images, kind: 'file',
    desc: 'Save every picture inside a PDF as its own image file, page by page',
    keywords: ['pdf image extractor', 'get images from pdf', 'save pictures from pdf', 'pdf photos', 'extract pictures', 'pdf images'],
    load: bindSpec('file', pdfImageSpecs, 'extractPdfImagesSpec'),
  },
]
