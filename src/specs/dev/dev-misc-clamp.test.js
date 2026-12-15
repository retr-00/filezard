import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fluidClamp, typeScale, chartSvg, clampGenerator, responsiveFontSize } from './dev-misc-clamp.js'
import { specValues, visibleOptions } from '../util.js'

// Evaluates "Arem + Bvw" (or with px / a minus sign) at a viewport width, in px.
function evaluate(preferred, width, root = 16) {
  const m = preferred.match(/^(-?[\d.]+)(rem|px) ([+-]) ([\d.]+)vw$/)
  assert.ok(m, preferred)
  const base = Number(m[1]) * (m[2] === 'rem' ? root : 1)
  const vw = Number(m[4]) * (m[3] === '-' ? -1 : 1)
  return base + (vw * width) / 100
}

test('hand-checked clamp() values', () => {
  // 16 → 24px between 320 and 1280px wide: slope 8/960, intercept 13.333px
  assert.equal(fluidClamp({ minSize: 16, maxSize: 24, minViewport: 320, maxViewport: 1280 }).css, 'clamp(1rem, 0.8333rem + 0.8333vw, 1.5rem)')
  assert.equal(fluidClamp({ minSize: 16, maxSize: 24, minViewport: 320, maxViewport: 1280, unit: 'px' }).css, 'clamp(16px, 13.3333px + 0.8333vw, 24px)')
  assert.equal(fluidClamp({ minSize: 16, maxSize: 32, minViewport: 360, maxViewport: 1280 }).css, 'clamp(1rem, 0.6087rem + 1.7391vw, 2rem)')
  assert.equal(fluidClamp({ minSize: 16, maxSize: 24, minViewport: 320, maxViewport: 1280, root: 10 }).css, 'clamp(1.6rem, 1.3333rem + 0.8333vw, 2.4rem)')
})

test('the preferred value hits both end points', () => {
  for (const [minSize, maxSize, minViewport, maxViewport] of [[16, 24, 320, 1280], [16, 32, 360, 1280], [14, 18, 400, 1600], [24, 64, 375, 1440], [32, 16, 360, 1280]]) {
    const c = fluidClamp({ minSize, maxSize, minViewport, maxViewport })
    assert.ok(Math.abs(evaluate(c.preferred, minViewport) - minSize) < 0.01, `${minSize} at ${minViewport}`)
    assert.ok(Math.abs(evaluate(c.preferred, maxViewport) - maxSize) < 0.01, `${maxSize} at ${maxViewport}`)
    assert.equal(c.sizeAt(minViewport), minSize)
    assert.ok(Math.abs(c.sizeAt(maxViewport) - maxSize) < 1e-9)
    assert.equal(c.sizeAt(0), Math.max(Math.min(minSize, maxSize), Math.min(Math.max(minSize, maxSize), c.intercept)))
    assert.equal(c.sizeAt(100000), maxSize, 'very wide screens get the large-screen size, growing or shrinking')
  }
  assert.equal(fluidClamp({ minSize: 16, maxSize: 24, minViewport: 320, maxViewport: 1280 }).sizeAt(800), 20)
})

test('shrinking values, flat values, zero and negative intercepts', () => {
  assert.equal(fluidClamp({ minSize: 32, maxSize: 16, minViewport: 360, maxViewport: 1280 }).css, 'clamp(1rem, 2.3913rem - 1.7391vw, 2rem)')
  assert.equal(fluidClamp({ minSize: 20, maxSize: 20, minViewport: 360, maxViewport: 1280 }).css, '1.25rem')
  assert.equal(fluidClamp({ minSize: 3.2, maxSize: 12.8, minViewport: 320, maxViewport: 1280 }).css, 'clamp(0.2rem, 1vw, 0.8rem)')
  assert.equal(fluidClamp({ minSize: 10, maxSize: 30, minViewport: 1000, maxViewport: 1500 }).css, 'clamp(0.625rem, -1.875rem + 4vw, 1.875rem)')
  assert.throws(() => fluidClamp({ minSize: 16, maxSize: 24, minViewport: 1280, maxViewport: 1280 }), /bigger than the smaller/)
  assert.throws(() => fluidClamp({ minSize: 16, maxSize: 24, minViewport: 1400, maxViewport: 1280 }), /bigger than the smaller/)
})

test('fluid type scale steps', () => {
  const steps = typeScale({ minSize: 16, maxSize: 20, minViewport: 360, maxViewport: 1280, unit: 'rem', root: 16, minRatio: 1.2, maxRatio: 1.25, stepsUp: 2, stepsDown: 1 })
  assert.deepEqual(steps.map(s => s.step), [-1, 0, 1, 2])
  assert.ok(Math.abs(steps[2].minSize - 19.2) < 1e-9)
  assert.ok(Math.abs(steps[2].maxSize - 25) < 1e-9)
  assert.ok(Math.abs(steps[0].minSize - 16 / 1.2) < 1e-9)
  assert.equal(steps[1].clamp.css, fluidClamp({ minSize: 16, maxSize: 20, minViewport: 360, maxViewport: 1280 }).css)
})

test('chart SVG is a complete, script-free image', () => {
  const svg = chartSvg([{ clamp: fluidClamp({ minSize: 16, maxSize: 32, minViewport: 360, maxViewport: 1280 }), main: true }], { minViewport: 360, maxViewport: 1280 })
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="640" height="320"/)
  assert.ok(svg.endsWith('</svg>'))
  assert.doesNotMatch(svg, /<script|NaN|Infinity|undefined/)
  assert.match(svg, />360px</)
  assert.match(svg, />1280px</)
  assert.match(svg, />16px</)
  assert.match(svg, />32px</)
})

test('clamp generator render', () => {
  const out = clampGenerator.render(specValues(clampGenerator))
  assert.match(out.svg, /^<svg/)
  assert.equal(out.code[0].label, 'CSS')
  assert.equal(out.code[0].text, '/* 16px at 360px wide, growing to 32px at 1280px wide */\nfont-size: clamp(1rem, 0.6087rem + 1.7391vw, 2rem);')
  assert.equal(out.code[1].label, 'Size at common screen widths')
  assert.equal(out.code[1].text.split('\n')[0], ' 320px wide: 16px (1rem)')
  assert.equal(out.code[1].text.split('\n').at(-1), '1920px wide: 32px (2rem)')
  const bare = clampGenerator.render(specValues(clampGenerator, { property: '', unit: 'px' }))
  assert.equal(bare.code[0].text.split('\n')[1], 'clamp(16px, 9.7391px + 1.7391vw, 32px)')
  const big = clampGenerator.render(specValues(clampGenerator, { minSize: 16, maxSize: 48 }))
  assert.match(big.code[0].text, /WCAG 1\.4\.4/)
  const padding = clampGenerator.render(specValues(clampGenerator, { property: 'padding', minSize: 16, maxSize: 48 }))
  assert.doesNotMatch(padding.code[0].text, /WCAG/)
  assert.match(padding.code[0].text, /^\/\*.*\*\/\npadding: clamp\(/)
  assert.throws(() => clampGenerator.render(specValues(clampGenerator, { minViewport: 1300 })), /bigger than the smaller/)
})

test('type scale output and options', () => {
  const out = clampGenerator.render(specValues(clampGenerator, { scale: true }))
  assert.equal(out.code[1].label, 'Fluid type scale (CSS variables)')
  const lines = out.code[1].text.split('\n')
  assert.equal(lines[0], ':root {')
  assert.equal(lines.length, 2 + 8)
  assert.match(lines[1], /^ {2}--step--2: clamp\(/)
  assert.match(lines[3], /^ {2}--step-0: clamp\(1rem, 0\.6087rem \+ 1\.7391vw, 2rem\);/)
  assert.match(lines[8], /^ {2}--step-5: /)
  const keys = overrides => visibleOptions(clampGenerator, specValues(clampGenerator, overrides)).map(o => o.key)
  assert.deepEqual(keys({}), ['property', 'unit', 'minSize', 'maxSize', 'minViewport', 'maxViewport', 'root', 'scale'])
  assert.deepEqual(keys({ property: 'gap', unit: 'px' }), ['property', 'unit', 'minSize', 'maxSize', 'minViewport', 'maxViewport'])
  assert.deepEqual(keys({ scale: true }).slice(-5), ['scale', 'minRatio', 'maxRatio', 'stepsUp', 'stepsDown'])
})

test('responsive font size preset', () => {
  assert.equal(responsiveFontSize.options.some(o => o.key === 'property'), false)
  const values = specValues(responsiveFontSize)
  assert.equal(values.property, 'font-size')
  assert.equal(values.scale, true)
  const out = responsiveFontSize.render(values)
  // 16 → 20px between 360 and 1280px: slope 4/920, intercept 14.4348px
  assert.equal(out.code[0].text.split('\n')[1], 'font-size: clamp(1rem, 0.9022rem + 0.4348vw, 1.25rem);')
  assert.equal(out.code[1].label, 'Fluid type scale (CSS variables)')
  assert.equal(responsiveFontSize.filename, 'fluid-type')
  assert.ok(visibleOptions(responsiveFontSize).some(o => o.key === 'minRatio'))
})

test('CSS files download as text/css; the size table is copy-only', () => {
  const files = out => out.code.map(block => [block.label, block.filename, block.type])
  assert.deepEqual(files(clampGenerator.render(specValues(clampGenerator))), [
    ['CSS', 'clamp.css', 'text/css'],
    ['Size at common screen widths', undefined, undefined],
  ])
  assert.deepEqual(files(clampGenerator.render(specValues(clampGenerator, { scale: true }))), [
    ['CSS', 'clamp.css', 'text/css'],
    ['Fluid type scale (CSS variables)', 'type-scale.css', 'text/css'],
    ['Size at common screen widths', undefined, undefined],
  ])
  assert.deepEqual(files(responsiveFontSize.render(specValues(responsiveFontSize))).slice(0, 2), [
    ['CSS', 'clamp.css', 'text/css'],
    ['Fluid type scale (CSS variables)', 'type-scale.css', 'text/css'],
  ])
})
