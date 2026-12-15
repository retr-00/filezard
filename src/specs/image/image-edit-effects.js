// Image Effects (ImageOpTool spec): every one-click effect of the image-edit group on one
// page. One "Effect" select picks a spec; that spec's own options appear under it (their
// keys are prefixed with the effect, e.g. "sepia_amount", and gated with show()), and
// apply() hands the spec exactly the values its own page would give it.
import { grayscale } from './image-edit-grayscale.js'
import {
  sepiaFilter, invertImage, posterizeImage, thresholdImage, solarizeImage, gammaCorrection, hueShift, colorizeImage, duotoneGenerator,
} from './image-edit-color.js'
import { blurImage, sharpenImage, embossImage, edgeDetection, photoToSketch } from './image-edit-filters.js'
import { pixelateImage, pixelArtMaker, halftoneGenerator, vignetteEffect, filmGrainEffect } from './image-edit-stylize.js'

export const EFFECTS = [
  { value: 'grayscale', label: 'Black and white', spec: grayscale },
  { value: 'sepia', label: 'Sepia', spec: sepiaFilter },
  { value: 'duotone', label: 'Duotone', spec: duotoneGenerator },
  { value: 'tint', label: 'Tint (one colour)', spec: colorizeImage },
  { value: 'invert', label: 'Invert', spec: invertImage },
  { value: 'hue', label: 'Hue shift', spec: hueShift },
  { value: 'gamma', label: 'Gamma (midtones)', spec: gammaCorrection },
  { value: 'posterize', label: 'Posterize', spec: posterizeImage },
  { value: 'threshold', label: 'Threshold (two colours)', spec: thresholdImage },
  { value: 'solarize', label: 'Solarize', spec: solarizeImage },
  { value: 'blur', label: 'Blur', spec: blurImage },
  { value: 'sharpen', label: 'Sharpen', spec: sharpenImage },
  { value: 'emboss', label: 'Emboss', spec: embossImage },
  { value: 'edges', label: 'Edge detection', spec: edgeDetection },
  { value: 'sketch', label: 'Pencil sketch', spec: photoToSketch },
  { value: 'pixelate', label: 'Pixelate', spec: pixelateImage },
  { value: 'pixel-art', label: 'Pixel art', spec: pixelArtMaker },
  { value: 'halftone', label: 'Halftone dots', spec: halftoneGenerator },
  { value: 'vignette', label: 'Vignette', spec: vignetteEffect },
  { value: 'grain', label: 'Film grain', spec: filmGrainEffect },
]

const effectOf = value => EFFECTS.find(e => e.value === value) || EFFECTS[0]

/** The hub's key for one of an effect's options. */
export const optionKey = (effect, key) => `${effect}_${key}`

/** An effect's own option values, read from the hub's values. */
export function effectValues(effect, values) {
  const out = { ...(effect.spec.fixed || {}) }
  for (const option of effect.spec.options || []) out[option.key] = values[optionKey(effect.value, option.key)]
  return out
}

export const imageEffects = {
  options: [
    {
      key: 'effect', label: 'Effect', type: 'select', default: 'sepia', wide: true,
      choices: EFFECTS.map(({ value, label }) => ({ value, label })),
    },
    ...EFFECTS.flatMap(effect => (effect.spec.options || []).map(option => ({
      ...option,
      key: optionKey(effect.value, option.key),
      show: v => v.effect === effect.value && (!option.show || option.show(effectValues(effect, v))),
    }))),
  ],
  notes: 'Each effect also has its own page with the same settings. The download is processed at full size.',
  apply(imageData, o, info) {
    const effect = effectOf(o.effect)
    return effect.spec.apply(imageData, effectValues(effect, o), info)
  },
  output: { type: 'keep', suffix: o => effectOf(o.effect).spec.output?.suffix || '_effect' },
}
