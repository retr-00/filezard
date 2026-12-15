// Colour picker and colour converter in one component.
//   mode 'picker'   choose with the system colour picker, the screen eyedropper
//                   (browsers that have one) or by clicking a pixel of an image;
//                   shows every notation plus tints and shades
//   mode 'convert'  type a colour in any CSS notation and get all the others
// All colour maths is in src/specs/design/color.js. Images are read on this
// device only and never uploaded.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Paper, Box, TextField, Button, Typography, Alert, Chip } from '@mui/material'
import ColorizeIcon from '@mui/icons-material/Colorize'
import ImageIcon from '@mui/icons-material/Image'
import { CopyIconButton, panelSx } from '../shells/common'
import { CHECKERBOARD } from './DesignParts'
import {
  parseColor, toHex, colorFormats, nearestNamedColor, inGamut, mix, contrastRatio, formatRatio, cssColor,
} from '../../specs/design/color.js'

const EXAMPLES = ['#3b82f6', 'rgb(255 99 71)', 'hsl(160 84% 39%)', 'oklch(70% 0.15 200)', 'rebeccapurple', 'lab(54.29% 80.8 69.89)', '#ff000080']
const WHITE = { r: 1, g: 1, b: 1, alpha: 1 }
const BLACK = { r: 0, g: 0, b: 0, alpha: 1 }
const MONO = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '0.85rem' }
const MAX_PICK_SIDE = 1600

function Swatch({ color, size = 112 }) {
  return (
    <Box sx={{ width: size, height: size, flexShrink: 0, borderRadius: 3, border: '1px solid #e5e7eb', background: CHECKERBOARD, overflow: 'hidden' }}>
      <Box sx={{ width: '100%', height: '100%', bgcolor: color ? cssColor(color) : 'transparent' }} />
    </Box>
  )
}

function FormatList({ color }) {
  const formats = useMemo(() => colorFormats(color), [color])
  return (
    <Box sx={{ border: '1px solid #eee', borderRadius: 2, overflow: 'hidden', bgcolor: '#fff' }}>
      {formats.map((f, i) => (
        <Box key={f.key} sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1.5, py: 0.5, borderTop: i ? '1px solid #f3f4f6' : 'none' }}>
          <Typography variant="caption" color="text.secondary" sx={{ width: { xs: 96, sm: 190 }, flexShrink: 0 }}>{f.label}</Typography>
          <Typography sx={{ ...MONO, flex: 1, minWidth: 0, wordBreak: 'break-all' }}>{f.value}</Typography>
          <CopyIconButton text={f.value} title={`Copy ${f.label}`} />
        </Box>
      ))}
    </Box>
  )
}

function SwatchRow({ title, colors, onPick }) {
  return (
    <Box>
      <Typography variant="caption" color="text.secondary">{title}</Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: `repeat(${colors.length}, minmax(0, 1fr))`, gap: 0.5, mt: 0.5 }}>
        {colors.map((c, i) => {
          const hex = toHex(c, { alpha: false })
          return (
            <Box
              key={i}
              component="button"
              type="button"
              onClick={() => onPick(hex)}
              aria-label={`Use ${hex}`}
              title={hex}
              sx={{ height: 36, border: '1px solid rgba(0,0,0,0.08)', borderRadius: 1, bgcolor: hex, cursor: 'pointer', p: 0, '&:focus-visible': { outline: '2px solid #1d4ed8', outlineOffset: 2 } }}
            />
          )
        })}
      </Box>
    </Box>
  )
}

/** Decodes an image file into a canvas no larger than MAX_PICK_SIDE. */
async function drawImageFile(file, canvas) {
  let source
  let cleanup = () => {}
  try {
    source = await createImageBitmap(file)
    cleanup = () => source.close?.()
  } catch {
    // Some formats (SVG, for example) only decode through an <img>.
    const url = URL.createObjectURL(file)
    cleanup = () => URL.revokeObjectURL(url)
    const img = new Image()
    img.src = url
    await img.decode()
    source = img
  }
  try {
    const width = source.width || source.naturalWidth
    const height = source.height || source.naturalHeight
    const scale = Math.min(1, MAX_PICK_SIDE / Math.max(width, height))
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  } finally {
    cleanup()
  }
}

function ImagePicker({ onPick }) {
  const canvasRef = useRef(null)
  const inputRef = useRef(null)
  const [loaded, setLoaded] = useState(false)
  const [hover, setHover] = useState(null)
  const [error, setError] = useState('')

  const open = async e => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setError('')
    try {
      await drawImageFile(file, canvasRef.current)
      setLoaded(true)
    } catch {
      setLoaded(false)
      setError('This image could not be opened. Try a JPG, PNG, WebP or GIF file.')
    }
  }

  const colorAt = e => {
    const canvas = canvasRef.current
    const rect = canvas.getBoundingClientRect()
    const x = Math.min(canvas.width - 1, Math.max(0, Math.floor(((e.clientX - rect.left) / rect.width) * canvas.width)))
    const y = Math.min(canvas.height - 1, Math.max(0, Math.floor(((e.clientY - rect.top) / rect.height) * canvas.height)))
    try {
      const [r, g, b, a] = canvas.getContext('2d', { willReadFrequently: true }).getImageData(x, y, 1, 1).data
      return toHex({ r: r / 255, g: g / 255, b: b / 255, alpha: a / 255 })
    } catch {
      setError('Colours cannot be read from this image in this browser.')
      return null
    }
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Button size="small" variant="outlined" startIcon={<ImageIcon />} onClick={() => inputRef.current?.click()} sx={{ textTransform: 'none' }}>
          {loaded ? 'Open another image' : 'Pick from an image'}
        </Button>
        <input ref={inputRef} type="file" hidden accept="image/*" onChange={open} />
        {loaded && (
          <Typography variant="caption" color="text.secondary">
            Click the image to pick a colour.{hover ? ` Under the pointer: ${hover}` : ''}
          </Typography>
        )}
      </Box>
      {error && <Alert severity="error" variant="outlined">{error}</Alert>}
      <Box sx={{ display: loaded ? 'block' : 'none', background: CHECKERBOARD, borderRadius: 2, overflow: 'hidden', border: '1px solid #e5e7eb', textAlign: 'center' }}>
        <canvas
          ref={canvasRef}
          aria-label="Image to pick colours from"
          onMouseMove={e => setHover(colorAt(e))}
          onMouseLeave={() => setHover(null)}
          onClick={e => { const hex = colorAt(e); if (hex) onPick(hex) }}
          style={{ maxWidth: '100%', maxHeight: 420, cursor: 'crosshair', display: 'block', margin: '0 auto' }}
        />
      </Box>
    </Box>
  )
}

export default function ColorTool({ mode = 'picker' }) {
  const convert = mode === 'convert'
  const [text, setText] = useState('#3b82f6')
  const [recent, setRecent] = useState([])
  const [pickError, setPickError] = useState('')
  const [hasEyeDropper, setHasEyeDropper] = useState(false)
  const color = useMemo(() => parseColor(text), [text])

  useEffect(() => { setHasEyeDropper(typeof window !== 'undefined' && 'EyeDropper' in window) }, [])

  const pick = hex => {
    setText(hex)
    setRecent(list => [hex, ...list.filter(h => h !== hex)].slice(0, 10))
  }

  const pickFromScreen = async () => {
    setPickError('')
    try {
      const result = await new window.EyeDropper().open()
      pick(result.sRGBHex)
    } catch (e) {
      if (e?.name !== 'AbortError') setPickError('The screen picker could not be opened.')
    }
  }

  const details = useMemo(() => {
    if (!color) return null
    const opaque = { ...color, alpha: 1 }
    return {
      name: nearestNamedColor(color),
      wide: !inGamut(color),
      onWhite: contrastRatio(opaque, WHITE),
      onBlack: contrastRatio(opaque, BLACK),
      tints: Array.from({ length: 9 }, (_, i) => mix(opaque, WHITE, (i + 1) / 10)),
      shades: Array.from({ length: 9 }, (_, i) => mix(opaque, BLACK, (i + 1) / 10)),
    }
  }, [color])

  const input = (
    <TextField
      label={convert ? 'Colour in any format' : 'Colour code'}
      value={text}
      onChange={e => setText(e.target.value)}
      placeholder="#3b82f6, rgb(59 130 246), hsl(217 91% 60%), oklch(…), a name…"
      fullWidth
      error={!color && text.trim() !== ''}
      helperText={!color && text.trim() !== '' ? 'Not a colour this tool recognises. Try #3b82f6, rgb(59 130 246), hsl(217 91% 60%) or a CSS colour name.' : ' '}
      slotProps={{ htmlInput: { spellCheck: false, autoCapitalize: 'off', autoCorrect: 'off', style: MONO } }}
    />
  )

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <Box sx={{ display: 'flex', gap: 2, alignItems: 'flex-start', flexDirection: { xs: 'column', sm: 'row' } }}>
          <Swatch color={color} />
          <Box sx={{ flex: 1, minWidth: 0, width: '100%', display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            {input}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
              <input
                type="color"
                aria-label="Open the colour picker"
                value={color ? toHex(color, { alpha: false }) : '#000000'}
                onChange={e => setText(e.target.value)}
                style={{ width: 44, height: 36, border: '1px solid #ddd', borderRadius: 6, padding: 2, background: '#fff', cursor: 'pointer' }}
              />
              {!convert && hasEyeDropper && (
                <Button size="small" variant="outlined" startIcon={<ColorizeIcon />} onClick={pickFromScreen} sx={{ textTransform: 'none' }}>
                  Pick from screen
                </Button>
              )}
              {convert && EXAMPLES.map(example => (
                <Chip key={example} label={example} size="small" variant="outlined" onClick={() => setText(example)} sx={{ fontFamily: MONO.fontFamily }} />
              ))}
            </Box>
            {!convert && !hasEyeDropper && (
              <Typography variant="caption" color="text.secondary">
                Picking from anywhere on the screen needs a browser with the EyeDropper feature (such as Chrome or Edge on a computer). You can still pick from an image.
              </Typography>
            )}
          </Box>
        </Box>
        {pickError && <Alert severity="error" variant="outlined">{pickError}</Alert>}
        {!convert && <ImagePicker onPick={pick} />}
        {!convert && recent.length > 0 && (
          <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', alignItems: 'center' }}>
            <Typography variant="caption" color="text.secondary">Picked:</Typography>
            {recent.map(hex => (
              <Chip key={hex} label={hex} size="small" onClick={() => setText(hex)} sx={{ fontFamily: MONO.fontFamily, '& .MuiChip-label': { pl: 0.5 } }}
                icon={<Box component="span" sx={{ width: 14, height: 14, borderRadius: '50%', bgcolor: hex, border: '1px solid rgba(0,0,0,0.15)', ml: '6px !important' }} />} />
            ))}
          </Box>
        )}
      </Paper>

      {color && details && (
        <Paper variant="outlined" sx={panelSx}>
          <FormatList color={color} />
          <Typography variant="body2" color="text.secondary">
            {details.name.exact ? <>CSS name: <strong>{details.name.name}</strong>. </> : <>Closest CSS name: <strong>{details.name.name}</strong> ({details.name.hex}). </>}
            Contrast with white {formatRatio(details.onWhite)}, with black {formatRatio(details.onBlack)}.
          </Typography>
          {details.wide && (
            <Alert severity="info" variant="outlined">
              This colour is outside the sRGB range most screens show. HEX, RGB, HSL and HWB give the nearest colour inside it; LAB, LCH, OKLAB and OKLCH keep the exact colour.
            </Alert>
          )}
          {!convert && (
            <>
              <SwatchRow title="Tints (mixed with white)" colors={details.tints} onPick={pick} />
              <SwatchRow title="Shades (mixed with black)" colors={details.shades} onPick={pick} />
            </>
          )}
        </Paper>
      )}
    </Box>
  )
}
