import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseSvg, lengthToPx, parseViewBox, svgSize, ensureSvgNamespaces, setSvgSize, base64Utf8, MAX_SVG_CHARS } from './svg-tools.js'
import { inspectSvg, svgInspector, gzipSize } from './svg-inspect.js'
import { optimizeSvg, svgOptimizer, svgoConfig } from './svg-optimize.js'
import { specValues } from '../util.js'

const ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M2 2h20v20H2z" fill="#ff0000"/></svg>'

test('lengths and viewBox', () => {
  assert.equal(lengthToPx('24'), 24)
  assert.equal(lengthToPx('12pt'), 16)
  assert.equal(lengthToPx('1in'), 96)
  assert.ok(Math.abs(lengthToPx('10mm') - 37.795) < 0.001)
  assert.equal(lengthToPx('100%'), null)
  assert.equal(lengthToPx('2em'), null)
  assert.equal(lengthToPx('-5'), null)
  assert.equal(lengthToPx(undefined), null)
  assert.deepEqual(parseViewBox('0 0 24 24'), { minX: 0, minY: 0, width: 24, height: 24 })
  assert.deepEqual(parseViewBox('-10,-5,100,50'), { minX: -10, minY: -5, width: 100, height: 50 })
  assert.equal(parseViewBox('0 0 0 10'), null)
  assert.equal(parseViewBox('0 0 10'), null)
})

test('display size: attributes, then viewBox, then the browser default', () => {
  assert.deepEqual(svgSize({ width: '24', height: '24' }), { width: 24, height: 24, source: 'width and height' })
  assert.deepEqual(svgSize({ viewBox: '0 0 200 100' }), { width: 200, height: 100, source: 'viewBox' })
  assert.deepEqual(svgSize({ width: '50', viewBox: '0 0 200 100' }), { width: 50, height: 25, source: 'width and viewBox' })
  assert.deepEqual(svgSize({ width: '100%', height: '100%', viewBox: '0 0 10 20' }), { width: 10, height: 20, source: 'viewBox' })
  assert.deepEqual(svgSize({}), { width: 300, height: 150, source: 'browser default' })
})

test('namespaces are added so the SVG shows through <img>', () => {
  assert.equal(ensureSvgNamespaces('<svg width="1"><rect/></svg>'), '<svg width="1" xmlns="http://www.w3.org/2000/svg"><rect/></svg>')
  assert.equal(ensureSvgNamespaces(ICON), ICON, 'already fine')
  assert.equal(ensureSvgNamespaces('<svg/>'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
  assert.match(ensureSvgNamespaces('<svg xmlns="http://www.w3.org/2000/svg"><use xlink:href="#a"/></svg>'), /xmlns:xlink="http:\/\/www\.w3\.org\/1999\/xlink"/)
  assert.match(ensureSvgNamespaces('<?xml version="1.0"?>\n<svg><g/></svg>'), /^<\?xml version="1\.0"\?>\n<svg xmlns=/)
})

test('explicit pixel size for canvas export', () => {
  assert.equal(setSvgSize('<svg viewBox="0 0 10 20" width="100%" stroke-width="2"><g/></svg>', 10, 20),
    '<svg viewBox="0 0 10 20" stroke-width="2" xmlns="http://www.w3.org/2000/svg" width="10" height="20"><g/></svg>')
  assert.equal(setSvgSize(`<svg xmlns="http://www.w3.org/2000/svg" width='10mm' height="5mm"/>`, 37.7952756, 18.8976378),
    '<svg xmlns="http://www.w3.org/2000/svg" width="37.795" height="18.898"/>')
})

test('base64 of UTF-8 text', () => {
  assert.equal(base64Utf8('<svg/>'), 'PHN2Zy8+')
  assert.equal(Buffer.from(base64Utf8('<text>×é</text>'), 'base64').toString('utf8'), '<text>×é</text>')
})

test('parse errors are explained', () => {
  assert.match(parseSvg('').error, /Paste SVG code/)
  assert.match(parseSvg('Hello world 123').error, /does not look like SVG/)
  assert.match(parseSvg('<svg><g></svg>').error, /not well-formed XML \(line 1, column \d+\)/)
  assert.match(parseSvg('<html><svg></svg></html>').error, /starts with <html>, not <svg>/)
  assert.match(parseSvg(`<svg>${' '.repeat(MAX_SVG_CHARS)}</svg>`).error, /too large/)
  assert.equal(parseSvg('\uFEFF<svg xmlns="http://www.w3.org/2000/svg"/>').root.tag, 'svg', 'a byte-order mark is ignored')
})

test('inspector counts elements, colours, fonts, IDs and risks', () => {
  const svg = `<?xml version="1.0"?>
<!DOCTYPE svg>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" viewBox="0 0 100 50" inkscape:version="1">
  <!-- note -->
  <style><![CDATA[ .a { fill: #00F; font-family: "Fira Sans", sans-serif } ]]></style>
  <defs><linearGradient id="g"><stop stop-color="red"/></linearGradient><clipPath id="spare"/></defs>
  <g id="g"><rect class="a" width="10.12345" height="5" fill="url(#g)" onclick="go()"/><circle r="3" style="stroke: rgb(0, 128, 0)"/></g>
  <path d="M0 0L10 10"/><path d="M1 1"/>
  <text font-family="Georgia">Hi <tspan>there</tspan></text>
  <image href="https://example.com/a.png"/><image xlink:href="data:image/png;base64,AAAA"/>
  <a href="javascript:alert(1)"><use href="#g"/></a>
  <script>alert(1)</script>
</svg>`
  const r = inspectSvg(svg)
  assert.equal(r.error, undefined)
  assert.equal(r.byTag.get('path'), 2)
  assert.equal(r.paths, 2)
  assert.equal(r.shapes, 2)
  assert.equal(r.texts, 2)
  assert.equal(r.scripts, 1)
  assert.deepEqual([...r.handlers], ['onclick'])
  assert.equal(r.jsLinks, 1)
  assert.deepEqual(r.externalImages, ['https://example.com/a.png'])
  assert.equal(r.embeddedImages, 1)
  assert.deepEqual([...r.colors.keys()].sort(), ['#0000ff', '#008000', '#ff0000'])
  assert.deepEqual([...r.fonts].sort(), ['Fira Sans', 'Georgia', 'sans-serif'])
  assert.equal(r.ids.get('g'), 2, 'duplicate id')
  assert.ok(r.references.has('g') && !r.references.has('spare'))
  assert.equal(r.comments, 1)
  assert.equal(r.decimals, 5)
  assert.ok(r.editorData.has('inkscape: data'))
  assert.deepEqual(r.size, { width: 100, height: 50, source: 'viewBox' })
  assert.equal(r.tree[0], '<svg>')
  assert.ok(r.tree.includes('    <rect .a>'))
})

test('inspector report through the text shell', async () => {
  const out = await svgInspector.run(svgInspector.input.sample, specValues(svgInspector))
  assert.equal(out.error, undefined)
  const stats = Object.fromEntries(out.stats.map(s => [s.label, s.value]))
  assert.equal(stats.Paths, '1')
  assert.equal(stats.Colours, '4')
  assert.equal(stats['Text elements'], '1')
  assert.match(stats.Gzipped, / B$|KB$/)
  const rows = Object.fromEntries(out.table.rows)
  assert.equal(rows['Display size'], '120 × 120 px (from width and height)')
  assert.match(rows.IDs, /^2, 1 not referenced inside the file \(unused-clip\)$/)
  assert.equal(rows['Number precision'], 'Up to 6 decimal places')
  assert.equal(rows['Editor leftovers'], 'inkscape: data')
  assert.match(out.output, /^<svg>\n  <defs>\n    <linearGradient #sky>/)
  assert.match(out.note, /SVG Optimizer/)
  assert.deepEqual(await svgInspector.run('Hello world 123', {}), { error: 'This does not look like SVG: SVG code starts with <svg …>.' })
})

test('gzip size is smaller for repetitive text', async () => {
  const size = await gzipSize('<rect/>'.repeat(1000))
  assert.ok(size > 0 && size < 200)
})

test('optimizer shrinks the sample and keeps it valid SVG', () => {
  const o = specValues(svgOptimizer)
  const out = svgOptimizer.run(svgOptimizer.input.sample, o)
  assert.equal(out.error, undefined)
  assert.ok(out.output.startsWith('<svg'))
  assert.ok(!out.output.includes('inkscape'), 'editor data removed')
  assert.ok(!out.output.includes('<!--'), 'comments removed')
  assert.ok(out.output.includes('<title>Leaf icon</title>'), 'titles kept for screen readers')
  assert.ok(out.output.length < svgOptimizer.input.sample.length / 2)
  assert.equal(parseSvg(out.output).error, undefined)
  assert.match(out.stats[2].value, /\(\d+%\)$/)
})

test('optimizer options', () => {
  const base = specValues(svgOptimizer)
  const rounded = optimizeSvg('<svg xmlns="http://www.w3.org/2000/svg"><path d="M1.23456 1.23456L9.87654 9.87654"/></svg>', { ...base, precision: 1 })
  assert.match(rounded.output, /d="M1\.2 1\.2/)
  assert.ok(!/\d\.\d{2}/.test(rounded.output), `one decimal at most: ${rounded.output}`)
  const scripted = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect width="5" height="5" onclick="x()"/></svg>'
  assert.ok(!optimizeSvg(scripted, base).output.includes('script'))
  assert.ok(!optimizeSvg(scripted, base).output.includes('onclick'))
  assert.ok(optimizeSvg(scripted, { ...base, removeScripts: false }).output.includes('<script>'))
  const ids = '<svg xmlns="http://www.w3.org/2000/svg"><rect id="hero" width="5" height="5"/></svg>'
  assert.ok(!optimizeSvg(ids, base).output.includes('hero'))
  assert.ok(optimizeSvg(ids, { ...base, keepIds: true }).output.includes('id="hero"'))
  const sized = optimizeSvg(ICON, { ...base, responsive: true }).output
  assert.ok(!/\swidth=/.test(sized) && sized.includes('viewBox="0 0 24 24"'))
  assert.ok(optimizeSvg(ICON, { ...base, pretty: true }).output.includes('\n  <path'))
  assert.deepEqual(svgoConfig({ precision: 2, multipass: true }).plugins, [{ name: 'preset-default', params: { floatPrecision: 2, overrides: {} } }])
})

test('optimizer errors are plain', () => {
  const o = specValues(svgOptimizer)
  assert.deepEqual(svgOptimizer.run('Hello world 123', o), { error: 'This does not look like SVG: SVG code starts with <svg …>.' })
  assert.match(svgOptimizer.run('<svg><g></svg>', o).error, /^The SVG is not well-formed XML \(line 1, column \d+\): /)
})
