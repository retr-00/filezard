import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  frameLayout, drawFrame, fitFactor, backgroundFor,
  screenshotBeautifier, browserMockup, macWindowFrame, windowsWindowFrame, phoneMockup, laptopMockup,
} from './image-make-frames.js'
import { recordingContext } from './image-make-draw.js'
import { specValues, visibleOptions } from '../util.js'

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`)
const size = { width: 1000, height: 500 }

test('no frame: padding all round, centred', () => {
  const L = frameLayout(size, specValues(screenshotBeautifier, { frame: 'none', padding: 8 }))
  assert.equal(L.width, 1160)
  assert.equal(L.height, 660)
  assert.deepEqual(L.origin, { x: 80, y: 80 })
  assert.equal(L.device.bar, 0)
  near(L.device.radius, 12)
})

test('window bars scale with the screenshot width', () => {
  const v = specValues(screenshotBeautifier, { padding: 0 })
  assert.equal(frameLayout(size, { ...v, frame: 'mac' }).device.bar, 26)
  assert.equal(frameLayout(size, { ...v, frame: 'windows' }).device.bar, 29)
  const browser = frameLayout(size, { ...v, frame: 'browser' })
  assert.equal(browser.device.bar, 50)
  assert.equal(browser.height, 550)
  assert.deepEqual(browser.device.screen, { x: 0, y: 50, w: 1000, h: 500, r: 0 })
  assert.equal(browser.title, 'example.com')
  // A preview drawn at a quarter size gets a quarter-size bar.
  assert.equal(frameLayout({ width: 250, height: 125 }, { ...v, frame: 'browser' }, { scale: 0.25 }).device.bar, 13)
})

test('the canvas shape grows one side to the chosen ratio', () => {
  const v = specValues(screenshotBeautifier, { frame: 'none', padding: 0 })
  const square = frameLayout(size, { ...v, aspect: '1:1' })
  assert.equal(square.width, 1000)
  assert.equal(square.height, 1000)
  assert.equal(square.origin.y, 250)
  const tall = frameLayout(size, { ...v, aspect: '9:16' })
  assert.equal(tall.width, 1000)
  assert.equal(tall.height, Math.round(1000 * 16 / 9))
})

test('phone: the screen is the screenshot; landscape turns the phone', () => {
  const v = specValues(phoneMockup, { padding: 0 })
  const up = frameLayout({ width: 300, height: 600 }, v)
  near(up.device.width, 330)
  near(up.device.height, 625.8)
  near(up.device.screen.x, 15)
  near(up.device.screen.y, 12.9)
  assert.equal(up.device.screen.w, 300)
  near(up.device.camera.x, 15 + 150)
  near(up.device.camera.y, 23.1)
  const side = frameLayout({ width: 600, height: 300 }, v)
  near(side.device.width, 625.8)
  near(side.device.height, 330)
  assert.equal(side.device.screen.w, 600)
  assert.equal(side.device.screen.h, 300)
  near(side.device.camera.x, 23.1)
  near(side.device.camera.y, 165)
  assert.equal(side.device.buttons.length, 3)
})

test('laptop: lid around the screen, wider base below', () => {
  const L = frameLayout({ width: 1000, height: 600 }, specValues(laptopMockup, { padding: 0 }))
  const d = L.device
  near(d.lid.w, 1053)
  near(d.lid.h, 669)
  near(d.width, 1053 * 1.16)
  near(d.height, 691)
  near(d.screen.x, (1053 * 1.16 - 1053) / 2 + 26.5)
  near(d.screen.y, 34.5)
  near(d.camera.x, d.width / 2)
})

test('backgrounds: presets, own colours and transparent', () => {
  assert.deepEqual(backgroundFor({ background: 'none' }), { type: 'none' })
  assert.deepEqual(backgroundFor({ background: 'solid', color1: '#123456' }), { type: 'solid', color: '#123456' })
  assert.equal(backgroundFor({ background: 'ocean' }).type, 'gradient')
  assert.deepEqual(backgroundFor({ background: 'custom', color1: '#000000', color2: '#ffffff' }), { type: 'gradient', from: '#000000', to: '#ffffff', angle: 135 })
  assert.deepEqual(backgroundFor({ background: 'nonsense' }), { type: 'none' })
})

test('drawing: shadow cast from off the canvas, then the screenshot in place', () => {
  const v = specValues(screenshotBeautifier, { frame: 'browser', shadow: 'medium' })
  const L = frameLayout(size, v)
  const ctx = recordingContext()
  drawFrame(ctx, 'SRC', size, L, 0.5)
  const offset = ctx.calls.find(c => c[0] === 'set' && c[1] === 'shadowOffsetX')[2]
  assert.equal(offset, 2 * (L.width + L.height) * 0.5)
  const blur = ctx.calls.find(c => c[0] === 'set' && c[1] === 'shadowBlur')[2]
  near(blur, 3.6 * 10 * 0.5)
  assert.deepEqual(ctx.calls.find(c => c[0] === 'drawImage'), ['drawImage', 'SRC', 0, 50, 1000, 500])
  assert.ok(ctx.calls.some(c => c[0] === 'fillText' && c[1] === 'example.com'))
  for (const frame of ['none', 'mac', 'windows', 'phone', 'laptop']) {
    const other = recordingContext()
    drawFrame(other, 'SRC', size, frameLayout(size, { ...v, frame, title: 'Notes' }), 1)
    assert.equal(other.calls.filter(c => c[0] === 'drawImage').length, 1, frame)
  }
})

test('results too large for a browser are shrunk to fit', () => {
  assert.equal(fitFactor(1000, 1000), 1)
  near(fitFactor(20000, 1000), 16384 / 20000)
  near(fitFactor(12000, 12000), Math.sqrt(100_000_000 / 144_000_000))
  const plan = screenshotBeautifier.transform({ width: 16000, height: 9000 }, specValues(screenshotBeautifier), { scale: 1 })
  assert.ok(plan.width <= 16384 && plan.height <= 16384)
  assert.ok(plan.width * plan.height <= 100_000_000)
})

test('frame pages fix the frame and hide what does not apply', () => {
  for (const [spec, frame] of [[browserMockup, 'browser'], [macWindowFrame, 'mac'], [windowsWindowFrame, 'windows'], [phoneMockup, 'phone'], [laptopMockup, 'laptop']]) {
    const values = specValues(spec)
    assert.equal(values.frame, frame)
    assert.equal(values.background, 'none')
    assert.ok(!spec.options.some(o => o.key === 'frame'))
    const plan = spec.transform({ width: 64, height: 48 }, values, { scale: 1 })
    assert.ok(plan.width > 64 && plan.height > 48)
  }
  const keys = spec => visibleOptions(spec).map(o => o.key)
  assert.ok(keys(browserMockup).includes('url') && !keys(browserMockup).includes('title'))
  assert.ok(keys(macWindowFrame).includes('title') && !keys(macWindowFrame).includes('url'))
  assert.ok(!keys(phoneMockup).includes('radius') && !keys(phoneMockup).includes('title'))
  assert.equal(phoneMockup.output.suffix, '_phone')
  assert.equal(screenshotBeautifier.output.type(specValues(screenshotBeautifier)), 'image/png')
})
