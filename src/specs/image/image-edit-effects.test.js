import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EFFECTS, imageEffects, effectValues, optionKey } from './image-edit-effects.js'
import { specValues, visibleOptions } from '../util.js'
import { paint } from './image-edit-fixtures.js'

const sample = () => paint(16, 12, (x, y) => [(x * 16) % 256, (y * 21) % 256, (x * y * 3) % 256, x === 2 ? 0 : 255])

test('every effect is an apply-only spec with a unique value', () => {
  assert.equal(new Set(EFFECTS.map(e => e.value)).size, EFFECTS.length)
  for (const effect of EFFECTS) {
    assert.equal(typeof effect.spec.apply, 'function', effect.value)
    assert.equal(effect.spec.transform, undefined, `${effect.value} must not change the size`)
  }
  const keys = imageEffects.options.map(o => o.key)
  assert.equal(new Set(keys).size, keys.length)
})

test('the hub gives each effect exactly what its own page would', () => {
  for (const effect of EFFECTS) {
    for (const scale of [1, 0.3]) {
      const own = sample()
      effect.spec.apply(own, specValues(effect.spec), { scale, preview: scale < 1 })
      const viaHub = sample()
      imageEffects.apply(viaHub, specValues(imageEffects, { effect: effect.value }), { scale, preview: scale < 1 })
      assert.deepEqual([...viaHub.data], [...own.data], effect.value)
    }
    assert.equal(imageEffects.output.suffix(specValues(imageEffects, { effect: effect.value })), effect.spec.output.suffix)
  }
})

test('only the chosen effect’s options show, with their own show() rules', () => {
  const keys = values => visibleOptions(imageEffects, specValues(imageEffects, values)).map(o => o.key)
  assert.deepEqual(keys({ effect: 'posterize' }), ['effect', 'posterize_levels'])
  assert.deepEqual(keys({ effect: 'duotone' }), ['effect', 'duotone_palette', 'duotone_contrast'])
  assert.deepEqual(keys({ effect: 'duotone', duotone_palette: 'custom' }), ['effect', 'duotone_palette', 'duotone_dark', 'duotone_light', 'duotone_contrast'])
  assert.deepEqual(keys({ effect: 'threshold', threshold_auto: true }), ['effect', 'threshold_auto', 'threshold_dark', 'threshold_light'])
})

test('changed settings reach the effect', () => {
  const effect = EFFECTS.find(e => e.value === 'posterize')
  const values = specValues(imageEffects, { effect: 'posterize', [optionKey('posterize', 'levels')]: 2 })
  assert.deepEqual(effectValues(effect, values), { levels: 2 })
  const img = paint(2, 1, x => (x ? [200, 200, 200, 255] : [100, 100, 100, 255]))
  imageEffects.apply(img, values, { scale: 1 })
  assert.deepEqual([...img.data], [0, 0, 0, 255, 255, 255, 255, 255])
})
