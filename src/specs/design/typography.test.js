import { test } from 'node:test'
import assert from 'node:assert/strict'
import { typeScale, typeScaleCss, fluidClamp, stepName, typeScaleOptions } from './type-scale.js'
import {
  fontFamilyCss, resolvePairing, pairingCss, fontPairingOptions, FONT_STACKS, PAIRINGS, PAGE_FONTS,
  smallHeadingSize, thirdHeadingSize, firstAvailable, describeDeviceFont, pairingOnDevice,
} from './fonts.js'
import { optionDefaults, visibleOptions, specValues } from '../util.js'

const scaleValues = overrides => ({ ...optionDefaults(typeScaleOptions), ...overrides })
const pairValues = overrides => ({ ...optionDefaults(fontPairingOptions), ...overrides })

test('step names follow t-shirt sizes', () => {
  assert.deepEqual([4, 3, 2, 1, 0, -1, -2, -3].map(stepName), ['3xl', '2xl', 'xl', 'lg', 'base', 'sm', 'xs', '2xs'])
})

test('major third scale from 16px', () => {
  const steps = typeScale(scaleValues())
  assert.deepEqual(steps.map(s => s.name), ['4xl', '3xl', '2xl', 'xl', 'lg', 'base', 'sm', 'xs'])
  assert.deepEqual(steps.map(s => Math.round(s.px * 100) / 100), [48.83, 39.06, 31.25, 25, 20, 16, 12.8, 10.24])
  const golden = typeScale(scaleValues({ ratio: 1.618, stepsUp: 2, stepsDown: 0 }))
  assert.deepEqual(golden.map(s => Math.round(s.px * 1000) / 1000), [41.887, 25.888, 16])
  const custom = typeScale(scaleValues({ ratio: 'custom', customRatio: 1.1, stepsUp: 1, stepsDown: 0 }))
  assert.equal(Math.round(custom[0].px * 100) / 100, 17.6)
  assert.throws(() => typeScale(scaleValues({ ratio: 'custom', customRatio: 1 })), /more than 1/)
})

test('CSS variables in rem and px', () => {
  const { variables, headings } = typeScaleCss(scaleValues({ stepsUp: 2, stepsDown: 1 }))
  assert.equal(variables, ':root {\n  --font-size-xl: 1.5625rem; /* 25px */\n  --font-size-lg: 1.25rem; /* 20px */\n  --font-size-base: 1rem; /* 16px */\n  --font-size-sm: 0.8rem; /* 12.8px */\n}')
  assert.match(headings, /^h1 \{ font-size: var\(--font-size-xl\); \}\nh2 \{ font-size: var\(--font-size-lg\); \}\nh3 \{ font-size: var\(--font-size-base\); \}/)
  assert.match(headings, /small \{ font-size: var\(--font-size-sm\); \}$/)
  const px = typeScaleCss(scaleValues({ stepsUp: 1, stepsDown: 0, unit: 'px', prefix: 'Text Size' }))
  assert.equal(px.variables, ':root {\n  --text-size-lg: 20px;\n  --text-size-base: 16px;\n}')
  assert.ok(!px.headings.includes('small'))
})

test('fluid sizes interpolate between the two screen widths', () => {
  // 16px at 320px wide to 24px at 1280px wide: slope 8/960 per px.
  const value = fluidClamp(16, 24, 320, 1280)
  assert.equal(value, 'clamp(1rem, 0.8333rem + 0.8333vw, 1.5rem)')
  // Check: at 320px, 0.8333rem + 0.8333vw = 13.33 + 2.67 = 16px.
  assert.equal(fluidClamp(20, 20, 320, 1280), 'clamp(1.25rem, 1.25rem, 1.25rem)')
  assert.equal(fluidClamp(18, 14, 320, 1280), 'clamp(0.875rem, 1.2083rem - 0.4167vw, 1.125rem)', 'min and max stay in order')
  const { variables } = typeScaleCss(scaleValues({ fluid: true, stepsUp: 1, stepsDown: 0 }))
  assert.match(variables, /--font-size-base: clamp\(0\.9375rem, [^;]+, 1rem\); \/\* 15px → 16px \*\//)
})

test('fluid sizes need the large screen to be wider than the small one', () => {
  // Equal widths used to give clamp(…, 0rem, …), stuck at the small size; reversed ones shrank as screens grew.
  assert.throws(() => typeScaleCss(scaleValues({ fluid: true, minViewport: 1000, maxViewport: 1000 })), /large screen width must be more/)
  assert.throws(() => typeScaleCss(scaleValues({ fluid: true, minViewport: 1200, maxViewport: 600 })), /large screen width must be more/)
  // Fixed sizes ignore the widths.
  assert.equal(typeScale(scaleValues({ minViewport: 1000, maxViewport: 1000 })).length, 8)
})

test('unit options hide when the scale is fluid', () => {
  const keys = overrides => visibleOptions({ options: typeScaleOptions }, scaleValues(overrides)).map(o => o.key)
  assert.ok(keys({}).includes('unit'))
  assert.ok(!keys({ fluid: true }).includes('unit'))
  assert.ok(keys({ fluid: true }).includes('minViewport'))
})

test('font-family values quote names with spaces or digits', () => {
  assert.equal(fontFamilyCss(['system-ui', 'Segoe UI', 'Georgia', 'P052'], 'serif'), 'system-ui, "Segoe UI", Georgia, "P052", serif')
  for (const stack of Object.values(FONT_STACKS)) {
    const css = fontFamilyCss(stack.fonts, stack.generic)
    assert.ok(css.endsWith(stack.generic), 'ends with the generic family')
    assert.ok(!/https?:|url\(/.test(css), 'no web fonts')
  }
})

test('no stack uses a font the page itself loads, so previews show the visitor\'s own fonts', () => {
  for (const [id, stack] of Object.entries(FONT_STACKS)) {
    for (const font of PAGE_FONTS) assert.ok(!stack.fonts.includes(font), `${id} lists ${font}`)
  }
  assert.ok(FONT_STACKS.grotesque.fonts[0] === 'Helvetica Neue')
})

test('pairings resolve to heading and body stacks', () => {
  const p = resolvePairing(pairValues())
  assert.equal(p.heading.id, 'oldstyle')
  assert.equal(p.body.id, 'humanist')
  assert.equal(p.weight, 700)
  const custom = resolvePairing(pairValues({ pairing: 'custom', headingStack: 'slab', bodyStack: 'mono', headingWeight: 900, uppercase: true }))
  assert.deepEqual([custom.heading.id, custom.body.id, custom.weight, custom.uppercase], ['slab', 'mono', 900, true])
  for (const pairing of PAIRINGS.filter(x => x.value !== 'custom')) {
    assert.ok(FONT_STACKS[pairing.heading] && FONT_STACKS[pairing.body], pairing.value)
  }
})

test('pairing CSS', () => {
  assert.equal(pairingCss(pairValues()), [
    'h1, h2, h3 {',
    '  font-family: "Iowan Old Style", "Palatino Linotype", Palatino, "URW Palladio L", "P052", "Book Antiqua", serif;',
    '  font-weight: 700;',
    '  line-height: 1.2;',
    '}',
    '',
    'h1 {',
    '  font-size: 40px;',
    '}',
    '',
    'h2 {',
    '  font-size: 22px;',
    '}',
    '',
    'h3 {',
    '  font-size: 20px;',
    '}',
    '',
    'body {',
    '  font-family: Seravek, "Gill Sans Nova", "Gill Sans", Ubuntu, Calibri, "Source Sans Pro", "DejaVu Sans", sans-serif;',
    '  font-size: 17px;',
    '  line-height: 1.6;',
    '}',
  ].join('\n'))
  assert.match(pairingCss(pairValues({ pairing: 'industrial' })), /text-transform: uppercase;/)
})

test('the heading size slider reaches the CSS, as the body size does', () => {
  // The CSS used to be the same for every heading size: only the preview changed.
  const spec = { options: fontPairingOptions }
  const small = pairingCss(specValues(spec, { headingSize: 20 }))
  const large = pairingCss(specValues(spec, { headingSize: 72 }))
  assert.notEqual(small, large)
  assert.match(large, /\nh1 \{\n {2}font-size: 72px;\n\}\n\nh2 \{\n {2}font-size: 40px;\n\}\n/)
  // The smaller heading is 55% of the large one and never below 16px, in the preview and in the CSS.
  assert.match(small, /\nh1 \{\n {2}font-size: 20px;\n\}\n\nh2 \{\n {2}font-size: 16px;\n\}\n/)
  assert.deepEqual([20, 29, 30, 40, 72].map(smallHeadingSize), [16, 16, 17, 22, 40])
  // Out-of-range values are clamped by the shell before they get here (20 to 72).
  assert.match(pairingCss(specValues(spec, { headingSize: 500 })), /\nh1 \{\n {2}font-size: 72px;/)
  assert.match(pairingCss(specValues(spec, { headingSize: '' })), /\nh1 \{\n {2}font-size: 40px;/)
})

test('h3 gets a size in the CSS and is never larger than h2', () => {
  // The heading rules name h3, so without a size it took the browser's 1.17em of the body text
  // and came out larger than h2 for every heading size of 35 or less at the default body size.
  assert.equal(thirdHeadingSize(40, 17), 20) // halfway between h2 (22) and the body (17)
  assert.equal(thirdHeadingSize(72, 12), 26)
  assert.equal(thirdHeadingSize(31, 17), 17) // h2 is 17: h3 cannot be smaller than the body
  assert.equal(thirdHeadingSize(20, 24), 16) // h2 (16) is already below the body: h3 follows h2
  const spec = { options: fontPairingOptions }
  for (let headingSize = 20; headingSize <= 72; headingSize++) {
    for (let bodySize = 12; bodySize <= 24; bodySize++) {
      const css = pairingCss(specValues(spec, { headingSize, bodySize }))
      const size = tag => Number(css.match(new RegExp(`\\n${tag} \\{\\n {2}font-size: (\\d+)px;`))[1])
      assert.ok(size('h3') <= size('h2'), `h3 ${size('h3')} > h2 ${size('h2')} at ${headingSize}/${bodySize}`)
      assert.ok(size('h2') <= size('h1'))
      assert.ok(size('h3') >= Math.min(size('h2'), bodySize))
    }
  }
})

test('the condensed stack reaches a narrow font first on Apple devices', () => {
  // macOS and iOS have both: DIN Condensed is the narrow one (about 0.6 of Helvetica's width in
  // capitals), DIN Alternate is close to normal width and used to come first.
  const fonts = FONT_STACKS.condensed.fonts
  assert.ok(fonts.includes('DIN Condensed') && fonts.includes('DIN Alternate'))
  assert.ok(fonts.indexOf('DIN Condensed') < fonts.indexOf('DIN Alternate'))
  const mac = new Set(['DIN Alternate', 'DIN Condensed', 'Arial Narrow'])
  assert.equal(firstAvailable(fonts, name => mac.has(name)), 'DIN Condensed')
})

// A device, for pairingOnDevice: the fonts it has, and which names are the same face there.
const device = (fonts, faces = {}) => {
  const have = new Set(fonts)
  return { has: name => have.has(name), sameFace: (a, b) => (faces[a] || a) === (faces[b] || b) }
}
const onDevice = (overrides, fonts, faces) => pairingOnDevice(resolvePairing(pairValues(overrides)), device(fonts, faces))

test('the first font of a stack that a device has', () => {
  assert.equal(firstAvailable(['A', 'B', 'C'], name => name !== 'A'), 'B')
  assert.equal(firstAvailable(['A', 'B'], () => false), null)
  assert.equal(firstAvailable([], () => true), null)
  assert.equal(describeDeviceFont('Georgia', 'serif'), 'Georgia')
  assert.equal(describeDeviceFont('system-ui', 'sans-serif'), 'system-ui (this device\u2019s interface font)')
  assert.equal(describeDeviceFont(null, 'cursive'), 'your browser\u2019s default cursive font')
})

test('a device with the fonts shows the pairing without warnings', () => {
  const mac = ['system-ui', '-apple-system', 'Helvetica Neue', 'Helvetica', 'Arial', 'Iowan Old Style', 'Palatino', 'Seravek', 'Gill Sans', 'Rockwell', 'Charter', 'Georgia']
  assert.deepEqual(onDevice({}, mac), { heading: 'Iowan Old Style', body: 'Seravek', warnings: [] })
  assert.deepEqual(onDevice({ pairing: 'sturdy' }, mac), { heading: 'Rockwell', body: 'system-ui', warnings: [] })
  // One stack for both is meant to look the same.
  assert.deepEqual(onDevice({ pairing: 'classic' }, mac), { heading: 'Charter', body: 'Charter', warnings: [] })
})

test('a device without any font of a stack is told that it sees a default font', () => {
  // Plain Windows has no rounded sans and no font of the humanist list except Calibri.
  const windows = ['system-ui', 'Segoe UI', 'Arial', 'Calibri', 'Georgia', 'Times New Roman', 'Consolas']
  const friendly = onDevice({ pairing: 'friendly' }, windows)
  assert.equal(friendly.heading, null)
  assert.equal(friendly.body, 'Calibri')
  assert.deepEqual(friendly.warnings, ['This device has none of the Rounded sans fonts, so headings are shown in its default sans-serif font.'])
  const handmade = onDevice({ pairing: 'custom', headingStack: 'classic', bodyStack: 'handwritten' }, windows)
  assert.deepEqual(handmade.warnings, ['This device has none of the Handwritten fonts, so body text is shown in its default cursive font.'])
  // The same stack for both: one message, and no "look the same" warning.
  const both = onDevice({ pairing: 'custom', headingStack: 'rounded', bodyStack: 'rounded' }, windows)
  assert.deepEqual(both.warnings, ['This device has none of the Rounded sans fonts, so headings and body text are shown in its default sans-serif font.'])
})

test('a device where headings and body text come out the same is told so', () => {
  // A phone with one sans family: system-ui, Roboto and the default sans-serif are one face.
  const phone = ['system-ui', 'Roboto', 'Noto Serif']
  const faces = { 'system-ui': 'Roboto', 'sans-serif': 'Roboto', serif: 'Noto Serif' }
  const same = 'Headings and body text look the same on this device, so this pairing shows as a single font here.'
  // Rounded and humanist stacks both fall back to the default sans-serif.
  assert.deepEqual(onDevice({ pairing: 'friendly' }, phone, faces), {
    heading: null,
    body: null,
    warnings: [
      'This device has none of the Rounded sans fonts, so headings are shown in its default sans-serif font.',
      'This device has none of the Humanist sans fonts, so body text is shown in its default sans-serif font.',
      same,
    ],
  })
  // Found under two names (Roboto and system-ui) but one face.
  assert.deepEqual(onDevice({ pairing: 'modern' }, phone, faces), { heading: 'Roboto', body: 'system-ui', warnings: [same] })
  // A missing heading font whose default is the body font.
  assert.deepEqual(onDevice({ pairing: 'sturdy' }, ['system-ui'], { 'system-ui': 'X', serif: 'X' }).warnings, [
    'This device has none of the Slab serif fonts, so headings are shown in its default serif font.',
    same,
  ])
  // Different faces: no warning, also without a sameFace check (names are compared).
  assert.deepEqual(onDevice({ pairing: 'geometric' }, [...phone, 'Montserrat'], faces).warnings, [
    'This device has none of the Transitional serif fonts, so body text is shown in its default serif font.',
  ])
  const plain = pairingOnDevice(resolvePairing(pairValues({ pairing: 'friendly' })), { has: () => false })
  assert.equal(plain.warnings.length, 3)
  // A serif default and a sans-serif default are not the same name, so no "look the same" line.
  assert.deepEqual(pairingOnDevice(resolvePairing(pairValues({ pairing: 'sturdy' })), { has: () => false }).warnings, [
    'This device has none of the Slab serif fonts, so headings are shown in its default serif font.',
    'This device has none of the System UI sans fonts, so body text is shown in its default sans-serif font.',
  ])
})
