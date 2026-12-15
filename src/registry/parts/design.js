// Registry entries for the "design" group. See ../index.js and docs/adding-tools.md.
import {
  SquareRoundCorner, Blend, ImagePlus, Wallpaper, Cloudy, Grid3x3, Sparkles, LayoutGrid, AudioWaveform,
  SwatchBook, Layers, BoxSelect, Type, GlassWater, CircleDot, Square, MousePointerClick, Shell,
  Pipette, Droplets, Contrast, ScanEye, Shrink, SearchCode, Heading1, BookType, FileType, Printer,
} from 'lucide-react'
import { bindSpec } from '../bind.js'

// Spec modules, loaded on first use.
const radiusSpecs = () => import('../../specs/design/border-radius.js')
const gradientSpecs = () => import('../../specs/design/gradient.js')
const placeholderSpecs = () => import('../../specs/design/placeholder.js')
const meshSpecs = () => import('../../specs/design/mesh-gradient.js')
const backgroundSpecs = () => import('../../specs/design/backgrounds.js')
const patternSpecs = () => import('../../specs/design/patterns.js')
const cssPatternSpecs = () => import('../../specs/design/css-patterns.js')
const noiseSpecs = () => import('../../specs/design/noise.js')
const paletteSpecs = () => import('../../specs/design/palette.js')
const shadowSpecs = () => import('../../specs/design/shadows.js')
const effectSpecs = () => import('../../specs/design/effects.js')
const buttonSpecs = () => import('../../specs/design/button.js')
const blobSpecs = () => import('../../specs/design/blob.js')
const contrastSpecs = () => import('../../specs/design/contrast.js')
const dpiSpecs = () => import('../../specs/design/dpi.js')
const svgInspectSpecs = () => import('../../specs/design/svg-inspect.js')
const svgOptimizeSpecs = () => import('../../specs/design/svg-optimize.js')
const fontInspectSpecs = () => import('../../specs/design/font-inspect.js')

// Bespoke components.
const colorTool = () => import('../../tools/design/ColorTool.jsx')
const svgViewerTool = () => import('../../tools/design/SvgViewerTool.jsx')
const typeScaleTool = () => import('../../tools/design/TypeScaleTool.jsx')
const fontPairingTool = () => import('../../tools/design/FontPairingTool.jsx')

const cssKeywords = ['css generator', 'css code', 'web design']
const colorKeywords = ['colour', 'color', 'hex', 'rgb', 'hsl']

export default [
  // Maintainer exemplar for the visual shell (keep as is; add entries below).
  {
    id: 'border-radius-generator', name: 'Border Radius Generator', icon: SquareRoundCorner, kind: 'visual',
    desc: 'Round the corners of a box with a live preview and copy the CSS',
    keywords: ['border radius', 'rounded corners', 'css corners', 'css generator'],
    load: bindSpec('visual', radiusSpecs, 'borderRadius'),
  },

  // ── Colour ──────────────────────────────────────────────────────────────
  {
    id: 'color-picker', name: 'Color Picker', icon: Pipette, kind: 'live', props: { mode: 'picker' },
    desc: 'Pick a colour from the screen, an image or a palette and copy it as HEX, RGB, HSL or OKLCH',
    keywords: [...colorKeywords, 'colour picker', 'eyedropper', 'pick colour from image', 'colour from image', 'tints and shades'],
    guide: {
      steps: [
        'Click the colour square to open your system picker, type a colour code, or open an image and click it.',
        'In Chrome or Edge on a computer, Pick from screen grabs any colour you can see.',
        'Copy the colour as HEX, RGB, HSL, OKLCH and more, or choose one of its tints or shades.',
      ],
      features: ['Pick from images and the screen', 'Ten colour formats', 'Tints and shades', 'Images stay on your device'],
    },
    load: colorTool,
  },
  {
    id: 'color-converter', name: 'Color Converter', icon: Droplets, kind: 'calc', props: { mode: 'convert' },
    desc: 'Convert colours between HEX, RGB, HSL, HWB, LAB, LCH, OKLAB, OKLCH and CMYK',
    keywords: [...colorKeywords, 'colour converter', 'hex to rgb', 'rgb to hex', 'hex to hsl', 'rgb to hsl', 'oklch converter', 'lab color', 'cmyk'],
    guide: {
      steps: [
        'Type or paste a colour in any CSS format: HEX, RGB, HSL, HWB, LAB, LCH, OKLAB, OKLCH or a colour name.',
        'Every other format appears straight away.',
        'Copy the one you need with its copy button.',
      ],
      features: ['Modern CSS colour formats', 'Wide-gamut colours handled', 'Closest CSS colour name', 'Nothing is sent anywhere'],
    },
    load: colorTool,
  },
  {
    id: 'color-contrast-checker', name: 'Color Contrast Checker', icon: Contrast, kind: 'calc',
    desc: 'Check text and background colours against WCAG AA and AAA and get colours that pass',
    keywords: [...colorKeywords, 'contrast checker', 'wcag', 'accessibility', 'a11y', 'contrast ratio', 'colour contrast', 'aa', 'aaa'],
    guide: {
      steps: [
        'Enter the text colour and the background colour (any CSS colour, transparent ones too).',
        'Read the contrast ratio and the WCAG 2.2 levels it passes.',
        'If it fails, use a suggested colour: it keeps your hue and changes only the lightness.',
      ],
      features: ['WCAG 2.2 AA and AAA', 'Suggestions that keep your hue', 'Handles transparency', 'Nothing is sent anywhere'],
    },
    load: bindSpec('calc', contrastSpecs, 'contrastChecker'),
  },
  {
    id: 'color-palette-generator', name: 'Color Palette Generator', icon: SwatchBook, kind: 'visual',
    desc: 'Make harmonious palettes or a 50–950 shade scale from one colour, with CSS, Tailwind and JSON code',
    keywords: [...colorKeywords, 'colour palette', 'color scheme', 'colour scheme', 'complementary colors', 'analogous', 'triadic', 'tailwind colors', 'shades', 'tints'],
    load: bindSpec('visual', paletteSpecs, 'paletteGenerator'),
  },

  // ── CSS generators ──────────────────────────────────────────────────────
  {
    id: 'css-gradient-generator', name: 'CSS Gradient Generator', icon: Blend, kind: 'visual',
    desc: 'Build linear, radial and conic gradients with up to five colours and copy the CSS',
    keywords: [...cssKeywords, 'gradient', 'linear gradient', 'radial gradient', 'conic gradient', 'background gradient', 'colour gradient', 'color gradient'],
    load: bindSpec('visual', gradientSpecs, 'gradientGenerator'),
  },
  {
    id: 'mesh-gradient-generator', name: 'Mesh Gradient Generator', icon: Cloudy, kind: 'visual',
    desc: 'Blend soft colour blobs into a mesh gradient and get the CSS, SVG or PNG',
    keywords: [...cssKeywords, 'mesh gradient', 'gradient background', 'blurry gradient', 'aurora gradient', 'wallpaper'],
    load: bindSpec('visual', meshSpecs, 'meshGradient'),
  },
  {
    id: 'box-shadow-generator', name: 'Box Shadow Generator', icon: Layers, kind: 'visual',
    desc: 'Design CSS box shadows, including inner and layered shadows, with a live preview',
    keywords: [...cssKeywords, 'box shadow', 'css shadow', 'drop shadow', 'inset shadow', 'shadow generator'],
    load: bindSpec('visual', shadowSpecs, 'boxShadow'),
  },
  {
    id: 'smooth-shadow-generator', name: 'Smooth Shadow Generator', icon: BoxSelect, kind: 'visual',
    desc: 'Stack several soft box shadows into one smooth, natural-looking CSS shadow',
    keywords: [...cssKeywords, 'layered shadow', 'smooth shadow', 'realistic shadow', 'css shadow', 'soft shadow'],
    load: bindSpec('visual', shadowSpecs, 'smoothShadow'),
  },
  {
    id: 'text-shadow-generator', name: 'Text Shadow Generator', icon: Type, kind: 'visual',
    desc: 'Add drop shadows, neon glows, outlines and 3D effects to text and copy the CSS',
    keywords: [...cssKeywords, 'text shadow', 'neon text', 'glow text', 'text outline', '3d text', 'css text effect'],
    load: bindSpec('visual', shadowSpecs, 'textShadow'),
  },
  {
    id: 'glassmorphism-generator', name: 'Glassmorphism Generator', icon: GlassWater, kind: 'visual',
    desc: 'Make frosted-glass panels with backdrop blur and copy the CSS',
    keywords: [...cssKeywords, 'glassmorphism', 'frosted glass', 'glass effect', 'backdrop filter', 'blur background'],
    load: bindSpec('visual', effectSpecs, 'glassmorphism'),
  },
  {
    id: 'neumorphism-generator', name: 'Neumorphism Generator', icon: CircleDot, kind: 'visual',
    desc: 'Create soft, extruded "soft UI" surfaces from one colour and copy the CSS',
    keywords: [...cssKeywords, 'neumorphism', 'soft ui', 'neumorphic', 'soft shadow', 'embossed'],
    load: bindSpec('visual', effectSpecs, 'neumorphism'),
  },
  {
    id: 'neo-brutalism-generator', name: 'Neo-Brutalism Generator', icon: Square, kind: 'visual',
    desc: 'Style bold buttons and cards with thick borders and hard offset shadows',
    keywords: [...cssKeywords, 'neo brutalism', 'neubrutalism', 'brutalist', 'hard shadow', 'bold button'],
    load: bindSpec('visual', effectSpecs, 'neoBrutalism'),
  },
  {
    id: 'css-button-generator', name: 'CSS Button Generator', icon: MousePointerClick, kind: 'visual',
    desc: 'Design a button with hover, pressed and focus styles and copy the HTML and CSS',
    keywords: [...cssKeywords, 'button', 'css button', 'button style', 'hover effect', 'gradient button'],
    load: bindSpec('visual', buttonSpecs, 'cssButton'),
  },
  {
    id: 'css-blob-generator', name: 'CSS Blob Generator', icon: Shell, kind: 'visual',
    desc: 'Shape organic blobs with border-radius, with an optional morphing animation',
    keywords: [...cssKeywords, 'blob', 'organic shape', 'fancy border radius', 'blob shape', 'morphing blob'],
    load: bindSpec('visual', blobSpecs, 'cssBlob'),
  },
  {
    id: 'css-pattern-generator', name: 'CSS Pattern Generator', icon: LayoutGrid, kind: 'visual',
    desc: 'Make dot, stripe, check, grid and zigzag background patterns from pure CSS gradients',
    keywords: [...cssKeywords, 'css pattern', 'background pattern', 'polka dots', 'stripes', 'checkerboard', 'css background'],
    load: bindSpec('visual', cssPatternSpecs, 'cssPattern'),
  },
  {
    id: 'css-noise-generator', name: 'CSS Noise Generator', icon: AudioWaveform, kind: 'visual',
    desc: 'Add film grain to colours and gradients with pure CSS, no image file needed',
    keywords: [...cssKeywords, 'grain', 'grainy gradient', 'noise background', 'feturbulence', 'texture'],
    load: bindSpec('visual', noiseSpecs, 'cssNoise'),
  },

  // ── Images and backgrounds ──────────────────────────────────────────────
  {
    id: 'placeholder-image-generator', name: 'Placeholder Image Generator', icon: ImagePlus, kind: 'visual',
    desc: 'Make placeholder images of any size and colour as PNG, SVG or a data URI',
    keywords: ['dummy image', 'placeholder', 'mockup image', 'image placeholder', 'wireframe image', 'fake image', 'data uri'],
    load: bindSpec('visual', placeholderSpecs, 'placeholderImage'),
  },
  {
    id: 'svg-background-generator', name: 'SVG Background Generator', icon: Wallpaper, kind: 'visual',
    desc: 'Generate layered waves, peaks, blobs, circles and low-poly backgrounds as SVG or PNG',
    keywords: ['background generator', 'wave background', 'svg waves', 'low poly', 'hero background', 'wallpaper', 'blob background'],
    load: bindSpec('visual', backgroundSpecs, 'svgBackground'),
  },
  {
    id: 'svg-pattern-generator', name: 'SVG Pattern Generator', icon: Grid3x3, kind: 'visual',
    desc: 'Make seamless pattern tiles (dots, stripes, zigzags, hexagons) as SVG, PNG or CSS',
    keywords: ['pattern generator', 'seamless pattern', 'repeating pattern', 'background pattern', 'tile', 'honeycomb'],
    load: bindSpec('visual', patternSpecs, 'svgPattern'),
  },
  {
    id: 'noise-texture-generator', name: 'Noise Texture Generator', icon: Sparkles, kind: 'visual',
    desc: 'Generate seamless grain or cloudy noise textures as PNG images',
    keywords: ['noise texture', 'grain texture', 'film grain', 'perlin noise', 'value noise', 'seamless texture', 'noise png'],
    load: bindSpec('visual', noiseSpecs, 'noiseTexture'),
  },

  // ── SVG files ───────────────────────────────────────────────────────────
  {
    id: 'svg-viewer', name: 'SVG Viewer', icon: ScanEye, kind: 'file',
    desc: 'Open or paste an SVG to see it on any background, then save it as PNG or copy it as a data URI',
    keywords: ['view svg', 'svg preview', 'open svg', 'svg to png', 'svg data uri', 'svg base64'],
    guide: {
      steps: [
        'Paste SVG code, or open or drop an .svg file.',
        'Check it on a transparent, white or dark background and zoom in.',
        'Download it as a PNG at up to 8× size, or copy it as a data URI.',
      ],
      features: ['Scripts in the SVG never run', 'PNG export at any scale', 'Data URI and Base64', 'Files stay on your device'],
    },
    load: svgViewerTool,
  },
  {
    id: 'svg-optimizer', name: 'SVG Optimizer', icon: Shrink, kind: 'text',
    desc: 'Shrink SVG files by removing editor data, comments and extra decimals with SVGO',
    keywords: ['svg minify', 'compress svg', 'svgo', 'optimize svg', 'svg cleaner', 'reduce svg size'],
    guide: {
      steps: [
        'Paste SVG code or open an .svg file.',
        'Choose how many decimals to keep and what to remove, then press Optimize SVG.',
        'Copy or download the smaller SVG, and check it in the SVG Viewer.',
      ],
      features: ['Powered by SVGO', 'Removes editor leftovers and scripts', 'Keeps titles for screen readers', 'Nothing is uploaded'],
    },
    load: bindSpec('text', svgOptimizeSpecs, 'svgOptimizer'),
  },
  {
    id: 'svg-inspector', name: 'SVG Inspector', icon: SearchCode, kind: 'stats',
    desc: 'See an SVG’s size, elements, colours, fonts and IDs, and spot scripts or linked files',
    keywords: ['svg analyzer', 'svg info', 'svg colors', 'svg elements', 'inspect svg', 'svg security'],
    guide: {
      steps: [
        'Paste SVG code or open an .svg file.',
        'Read its display size, colours, fonts, IDs and element counts.',
        'Check the warnings for scripts, linked images and leftovers from drawing apps.',
      ],
      features: ['Colours and fonts used', 'Unused and duplicate IDs', 'Script and link warnings', 'The SVG is never run'],
    },
    load: bindSpec('text', svgInspectSpecs, 'svgInspector'),
  },

  // ── Typography ──────────────────────────────────────────────────────────
  {
    id: 'type-scale-generator', name: 'Type Scale Generator', icon: Heading1, kind: 'visual',
    desc: 'Build a modular type scale from a base size and ratio, with rem or fluid clamp() CSS',
    keywords: ['type scale', 'modular scale', 'font size scale', 'typography', 'fluid typography', 'clamp', 'golden ratio'],
    guide: {
      steps: [
        'Set the base size and pick a ratio.',
        'Watch every step of the scale update, using your own preview text.',
        'Copy the CSS custom properties in rem, px or fluid clamp() sizes.',
      ],
      features: ['Classic and custom ratios', 'Fluid clamp() sizes', 'rem or px', 'Uses system fonts only'],
    },
    load: typeScaleTool,
  },
  {
    id: 'font-pairing-generator', name: 'Font Pairing Generator', icon: BookType, kind: 'visual',
    desc: 'Pair heading and body fonts from system font stacks and copy the CSS, with no web fonts to load',
    keywords: ['font pairing', 'font combinations', 'typography', 'font stack', 'system fonts', 'heading font', 'body font'],
    guide: {
      steps: [
        'Pick a pairing, or choose your own heading and body fonts.',
        'Adjust the sizes and line height, and type your own text.',
        'Check which fonts this device shows, then copy the CSS.',
      ],
      features: ['No web fonts to download', 'Only fonts already on the device', 'Shows the font your device uses', 'Copy-ready CSS'],
    },
    load: fontPairingTool,
  },
  {
    id: 'font-inspector', name: 'Font Inspector', icon: FileType, kind: 'file',
    desc: 'Open a TTF, OTF, WOFF or WOFF2 font to see its names, licence, metrics, features and characters',
    keywords: ['font viewer', 'font info', 'ttf viewer', 'otf viewer', 'woff', 'font metadata', 'font license', 'opentype features', 'variable font'],
    guide: {
      steps: [
        'Drop a TTF, OTF, TTC, WOFF or WOFF2 font file.',
        'Read its names, licence, embedding rights, metrics, OpenType features and supported scripts.',
        'Copy the list of characters it contains to try them out.',
      ],
      features: ['Licence and embedding rights', 'Features and variable axes', 'Character coverage', 'The font stays on your device'],
    },
    load: bindSpec('file', fontInspectSpecs, 'fontInspector'),
  },

  // ── Print ───────────────────────────────────────────────────────────────
  {
    id: 'dpi-calculator', name: 'DPI & Print Size Calculator', icon: Printer, kind: 'calc',
    desc: 'Work out how large an image prints at a DPI, or how many pixels a print size needs',
    keywords: ['dpi', 'ppi', 'print size', 'pixels to inches', 'pixels to cm', 'image resolution', '300 dpi', 'a4 pixels'],
    load: bindSpec('calc', dpiSpecs, 'dpiCalculator'),
  },
]
