import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  iconPlacement, paintIcon, icoSizes, webManifest, faviconHtml, faviconFiles, FAVICON_PNGS, appIconFiles,
  iconText, textIconSvg, paintTextIcon, imageToIco, faviconGenerator, appIconGenerator, textFaviconOptions,
} from './image-make-icons.js'
import { readIco, PNG_SIGNATURE } from './image-make-ico.js'
import { recordingContext } from './image-make-draw.js'
import { specValues, visibleOptions } from '../util.js'

/** Just enough of a PNG for the ICO writer: signature and IHDR size. */
function fakePng(width, height) {
  const b = new Uint8Array(33)
  b.set(PNG_SIGNATURE)
  const v = new DataView(b.buffer)
  v.setUint32(8, 13)
  b.set([73, 72, 68, 82], 12)
  v.setUint32(16, width)
  v.setUint32(20, height)
  return b
}

test('a picture is placed whole, cropped or stretched in a square', () => {
  assert.deepEqual(iconPlacement(200, 100, 100, { fit: 'contain' }), { src: { x: 0, y: 0, w: 200, h: 100 }, dst: { x: 0, y: 25, w: 100, h: 50 } })
  assert.deepEqual(iconPlacement(200, 100, 100, { fit: 'cover' }), { src: { x: 50, y: 0, w: 100, h: 100 }, dst: { x: 0, y: 0, w: 100, h: 100 } })
  assert.deepEqual(iconPlacement(200, 100, 100, { fit: 'stretch', padding: 10 }), { src: { x: 0, y: 0, w: 200, h: 100 }, dst: { x: 10, y: 10, w: 80, h: 80 } })
  assert.deepEqual(iconPlacement(100, 100, 50, { fit: 'contain', padding: 20 }).dst, { x: 10, y: 10, w: 30, h: 30 })
})

test('icons are clipped to their shape and filled only when asked', () => {
  const o = { fit: 'contain', shape: 'circle', transparent: true, background: '#ff0000' }
  const ctx = recordingContext()
  paintIcon(ctx, 'SRC', 10, 10, 32, o)
  assert.ok(ctx.calls.some(c => c[0] === 'arc'))
  assert.ok(ctx.calls.some(c => c[0] === 'clip'))
  assert.ok(!ctx.calls.some(c => c[0] === 'fillRect'))
  // The variant faviconFiles asks for (see below) draws a filled square despite the circle.
  const apple = recordingContext()
  paintIcon(apple, 'SRC', 10, 10, 180, o, FAVICON_PNGS.find(f => f.size === 180))
  assert.ok(!apple.calls.some(c => c[0] === 'clip'))
  assert.deepEqual(apple.calls.find(c => c[0] === 'fillRect'), ['fillRect', 0, 0, 180, 180])
})

test('ICO size sets', () => {
  assert.deepEqual(icoSizes(specValues(imageToIco)), [16, 32, 48])
  assert.deepEqual(icoSizes(specValues(imageToIco, { sizes: 'windows' })), [16, 24, 32, 48, 64, 128, 256])
  assert.deepEqual(icoSizes(specValues(imageToIco, { sizes: 'single', size: 128 })), [128])
})

test('manifest and HTML tags', () => {
  const m = JSON.parse(webManifest({ appName: 'A very long app name', themeColor: '#112233', background: 'nope' }))
  assert.equal(m.name, 'A very long app name')
  assert.equal(m.short_name, 'A very long')
  assert.equal(m.theme_color, '#112233')
  assert.equal(m.background_color, '#ffffff')
  assert.equal(m.icons.length, 2)
  assert.equal(JSON.parse(webManifest({}, { maskable: true })).icons[2].purpose, 'maskable')
  const html = faviconHtml({ themeColor: '#ABCDEF' }).split('\n')
  assert.equal(html[0], '<link rel="icon" href="/favicon.ico" sizes="48x48">')
  assert.ok(html.includes('<meta name="theme-color" content="#abcdef">'))
  assert.equal(faviconHtml({}, { svg: true }).split('\n')[0], '<link rel="icon" href="/favicon.svg" type="image/svg+xml">')
})

test('the theme and background colours take any colour the colour field sends', () => {
  const m = JSON.parse(webManifest({ themeColor: 'red', background: 'rgb(0 128 255)' }))
  assert.equal(m.theme_color, '#ff0000')
  assert.equal(m.background_color, '#0080ff')
  assert.ok(faviconHtml({ themeColor: 'hsl(120, 100%, 25%)' }).includes('<meta name="theme-color" content="#008000">'))
  // Text that is not a colour never reaches the HTML, so it cannot break the attribute.
  assert.ok(faviconHtml({ themeColor: '"><script>x</script>' }).includes('<meta name="theme-color" content="#ffffff">'))
})

test('a favicon package has every file, and an ICO of 16, 32 and 48', async () => {
  const calls = []
  const files = await faviconFiles(async (size, variant) => { calls.push([size, variant]); return fakePng(size, size) }, { appName: 'Shop' })
  assert.deepEqual(files.map(f => f.name), ['favicon.ico', ...FAVICON_PNGS.map(f => f.name), 'site.webmanifest'])
  assert.deepEqual(readIco(files[0].data).entries.map(e => e.width), [16, 32, 48])
  // The Apple icon is asked for as a filled square; the others keep the chosen look.
  assert.deepEqual(calls.find(([size]) => size === 180)[1], { opaque: true, shape: 'square' })
  assert.deepEqual(calls.find(([size]) => size === 192)[1], {})
  assert.equal(JSON.parse(files.at(-1).data).name, 'Shop')
})

test('app icon sets per platform', () => {
  const base = specValues(appIconGenerator)
  const all = appIconFiles(base)
  const ios = all.filter(f => f.path.startsWith('ios/'))
  assert.deepEqual(ios.map(f => f.path), ['ios/AppIcon.appiconset/AppIcon-1024.png', 'ios/AppIcon.appiconset/Contents.json'])
  assert.equal(JSON.parse(ios[1].text).images[0].size, '1024x1024')
  const android = all.filter(f => f.path.startsWith('android/'))
  assert.equal(android.length, 19)
  assert.equal(android.find(f => f.path === 'android/res/mipmap-xxxhdpi/ic_launcher.png').size, 192)
  assert.equal(android.find(f => f.path === 'android/res/mipmap-hdpi/ic_launcher_foreground.png').size, 162)
  assert.match(android.find(f => f.path.endsWith('values/ic_launcher_background.xml')).text, /<color name="ic_launcher_background">#FFFFFF<\/color>/)
  const web = all.filter(f => f.path.startsWith('web/'))
  assert.equal(web.length, 6)
  assert.equal(JSON.parse(web.find(f => f.path.endsWith('.webmanifest')).text).icons.length, 3)
  assert.deepEqual(web.find(f => f.path.endsWith('.ico')).ico, [16, 32, 48])
  assert.deepEqual(appIconFiles({ ...base, ios: false, android: false, web: false }), [])
})

test('older Xcode gets every iOS size once, listed in Contents.json', () => {
  const files = appIconFiles(specValues(appIconGenerator, { iosLegacy: true, android: false, web: false }))
  const pngs = files.filter(f => f.size)
  assert.equal(pngs.length, 13)
  assert.equal(new Set(pngs.map(f => f.path)).size, 13)
  const contents = JSON.parse(files.find(f => f.path.endsWith('Contents.json')).text)
  assert.equal(contents.images.length, 18)
  assert.deepEqual(contents.images.find(i => i.size === '83.5x83.5'), { filename: 'Icon-167.png', idiom: 'ipad', scale: '2x', size: '83.5x83.5' })
  for (const image of contents.images) assert.ok(pngs.some(p => p.path.endsWith(`/${image.filename}`)), image.filename)
})

test('letter and emoji icons: up to two characters, escaped in SVG', () => {
  assert.equal(iconText('  Hello '), 'He')
  assert.equal(iconText('👍🏽x'), '👍🏽x')
  assert.equal(iconText('A', 1), 'A')
  const svg = textIconSvg({ text: '<&', size: 70, shape: 'circle', background: '#000000', color: '#ffffff', font: 'serif', bold: true })
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 100 100"><circle/)
  assert.match(svg, />&lt;&amp;<\/text><\/svg>$/)
  assert.match(svg, /font-weight="700"/)
  assert.ok(!textIconSvg({ text: 'A', shape: 'none' }).includes('<rect'))
})

test('the letter icon is drawn centred on its shape', () => {
  const ctx = recordingContext()
  paintTextIcon(ctx, 64, { text: 'Z', shape: 'rounded', background: '#123456', color: '#ffffff', size: 50, bold: true, font: 'sans' })
  assert.ok(ctx.calls.some(c => c[0] === 'set' && c[1] === 'fillStyle' && c[2] === '#123456'))
  const text = ctx.calls.find(c => c[0] === 'fillText')
  assert.equal(text[1], 'Z')
  assert.equal(text[2], 32)
  // No ink measurements in the test context: the fallback baseline is used.
  assert.equal(text[3], 32 + 32 * 0.35)
})

test('the letter favicon page starts with a drawable icon', () => {
  const values = specValues({ options: textFaviconOptions })
  assert.equal(values.text, 'F')
  assert.equal(values.shape, 'rounded')
  assert.equal(values.size, 65)
  const ctx = recordingContext()
  paintTextIcon(ctx, 32, values)
  assert.ok(ctx.calls.some(c => c[0] === 'fillText' && c[1] === 'F'))
  assert.match(textIconSvg(values), /rx="22"/)
})

test('the file specs ask for images', () => {
  for (const spec of [imageToIco, faviconGenerator, appIconGenerator]) assert.equal(spec.accept, 'image/*')
  assert.equal(faviconGenerator.multiple, undefined)
})

test('the favicon background colour can be chosen even with see-through icons (it fills the Apple icon)', () => {
  const keys = spec => visibleOptions(spec, specValues(spec)).map(o => o.key)
  assert.equal(specValues(faviconGenerator).transparent, true)
  assert.ok(keys(faviconGenerator).includes('background'))
  // Image to ICO has no Apple icon: the colour only shows once transparency is off.
  assert.ok(!keys(imageToIco).includes('background'))
  assert.ok(visibleOptions(imageToIco, specValues(imageToIco, { transparent: false })).some(o => o.key === 'background'))
})
