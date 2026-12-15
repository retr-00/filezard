import {
  Maximize, Minimize2, Crop, RefreshCw, RotateCw, Droplets, Paintbrush, Type, Smile, Code2, Layers,
} from 'lucide-react'

// Entries: { id, name, desc, icon, load, props?, color?, keywords?, kind?, privacy?, guide? }
// See src/registry/index.js for the field meanings.
import part0 from './parts/image-edit.js'
import part1 from './parts/image-make.js'

// The original tools first, then the newer groups.
const existing = [
  { id: 'resize', name: 'Resize Image', icon: Maximize, color: '#4a90d9', desc: 'Resize by pixels, percentage, or presets', load: () => import('../tools/image/ResizeTool'), keywords: ['scale', 'dimensions'] },
  { id: 'compress', name: 'Compress Image', icon: Minimize2, color: '#e5322d', desc: 'Optimize quality with lossy/lossless', load: () => import('../tools/image/CompressTool'), keywords: ['reduce size', 'optimize', 'shrink'] },
  { id: 'crop', name: 'Crop Image', icon: Crop, color: '#27ae60', desc: 'Freeform or aspect-ratio locked crop', load: () => import('../tools/image/CropTool') },
  {
    id: 'convert', name: 'Convert Format', icon: RefreshCw, color: '#f39c12', desc: 'JPG, PNG, WebP, GIF, BMP conversion', load: () => import('../tools/image/ConvertTool'), keywords: ['jpg', 'png', 'webp', 'gif', 'bmp', 'format'],
    guide: {
      steps: [
        'Upload a picture: JPG, PNG, WebP, GIF, BMP or another format your browser can open.',
        'Choose PNG, JPG, WebP, GIF or BMP. The converted size shows straight away.',
        'Download the picture in its new format.',
      ],
      features: ['Real GIF and BMP files, not renamed PNGs', 'Tells you if the browser saves another format', 'Keeps transparency in PNG, WebP and GIF', 'Converted on your device'],
    },
  },
  { id: 'rotate', name: 'Rotate & Flip', icon: RotateCw, color: '#8e44ad', desc: 'Rotate 90°, 180°, custom, mirror', load: () => import('../tools/image/RotateTool'), keywords: ['mirror', 'flip'] },
  { id: 'watermark', name: 'Add Watermark', icon: Droplets, color: '#2980b9', desc: 'Text or image overlay with opacity', load: () => import('../tools/image/WatermarkTool') },
  { id: 'filters', name: 'Filters & Adjust', icon: Paintbrush, color: '#e67e22', desc: 'Blur, sharpen, brightness, contrast', load: () => import('../tools/image/FiltersTool') },
  { id: 'annotate', name: 'Annotate Image', icon: Type, color: '#c0392b', desc: 'Add text and shapes on canvas', load: () => import('../tools/image/AnnotateTool'), keywords: ['draw', 'arrow', 'highlight'] },
  { id: 'meme', name: 'Meme Generator', icon: Smile, color: '#f1c40f', desc: 'Add top/bottom text to images', load: () => import('../tools/image/MemeTool') },
  { id: 'base64', name: 'Image to Base64', icon: Code2, color: '#34495e', desc: 'Convert image to Base64 string', load: () => import('../tools/image/Base64Tool'), keywords: ['data uri'] },
  { id: 'bulk', name: 'Bulk Process', icon: Layers, color: '#2c3e50', desc: 'Batch resize and compress images', load: () => import('../tools/image/BulkTool'), keywords: ['batch'] },
]

export default [...existing, ...part0, ...part1]
