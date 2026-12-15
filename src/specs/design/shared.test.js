import { test } from 'node:test'
import assert from 'node:assert/strict'
import { seededRandom, randomInt, fmt, px, escapeXml, svgDataUri, cssRule, smoothPath, clamp, lerp } from './shared.js'

test('seeded random numbers repeat for the same seed and stay in [0, 1)', () => {
  const a = seededRandom(42)
  const b = seededRandom(42)
  const first = Array.from({ length: 1000 }, () => a())
  assert.deepEqual(first, Array.from({ length: 1000 }, () => b()))
  assert.ok(first.every(v => v >= 0 && v < 1))
  assert.notDeepEqual(first.slice(0, 5), Array.from({ length: 5 }, seededRandom(43)))
  const mean = first.reduce((s, v) => s + v, 0) / first.length
  assert.ok(mean > 0.45 && mean < 0.55, `mean ${mean}`)
  const r = seededRandom(7)
  for (let i = 0; i < 200; i++) {
    const n = randomInt(r, 3, 5)
    assert.ok(Number.isInteger(n) && n >= 3 && n <= 5)
  }
  assert.equal(typeof seededRandom('not a number')(), 'number')
})

test('number formatting for CSS and SVG', () => {
  assert.equal(fmt(1.23456), '1.23')
  assert.equal(fmt(2), '2')
  assert.equal(fmt(-0.0001), '0')
  assert.equal(fmt(0.5, 0), '1')
  assert.equal(fmt(NaN), '0')
  assert.equal(px(12), '12px')
  assert.equal(px(0), '0')
  assert.equal(px(-3.333), '-3.33px')
  assert.equal(clamp(5, 0, 3), 3)
  assert.equal(lerp(10, 20, 0.25), 12.5)
})

test('XML escaping', () => {
  assert.equal(escapeXml(`<a href="x">Tom & Jerry's</a>`), '&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&apos;s&lt;/a&gt;')
})

test('SVG data URIs are compact and safe in CSS url("…")', () => {
  const uri = svgDataUri('<svg xmlns="http://www.w3.org/2000/svg" width="10">\n  <rect fill="#f00" width="100%"/>\n</svg>')
  assert.equal(uri, "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10'%3E%3Crect fill='%23f00' width='100%25'/%3E%3C/svg%3E")
  assert.ok(!uri.includes('"'))
  // Markup with single quotes keeps its double quotes, encoded.
  const mixed = svgDataUri(`<svg font-family="'Segoe UI'"/>`)
  assert.ok(mixed.includes('%22') && mixed.includes("'Segoe UI'"))
  // Non-ASCII text is percent-encoded as UTF-8.
  assert.ok(svgDataUri('<svg><text>×é</text></svg>').includes('%C3%97%C3%A9'))
  // Entities survive being placed in an HTML attribute.
  assert.ok(svgDataUri('<svg><text>Tom &amp; Jerry</text></svg>').includes('Tom %26amp; Jerry'))
  // compact: false keeps the markup exactly: spaces between text spans and double quotes.
  const exact = '<svg a="1"><tspan>a</tspan> <tspan>"b"</tspan></svg>'
  assert.ok(svgDataUri(exact, { compact: false }).includes('%3E %3C'))
  assert.equal(decodeURIComponent(svgDataUri(exact, { compact: false }).slice('data:image/svg+xml,'.length)), exact)
  // Decoding gives back the markup (with quotes swapped).
  const original = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0L10 10"/></svg>'
  assert.equal(decodeURIComponent(svgDataUri(original).slice('data:image/svg+xml,'.length)), original.replace(/"/g, "'"))
})

test('CSS rules skip empty values and print lists one per line', () => {
  assert.equal(cssRule('.box', [['color', '#000'], ['margin', ''], ['padding', null], ['opacity', false]]), '.box {\n  color: #000;\n}')
  assert.equal(
    cssRule('.box', [['box-shadow', ['0 1px 2px #000', '0 2px 4px #000']]]),
    '.box {\n  box-shadow:\n    0 1px 2px #000,\n    0 2px 4px #000;\n}',
  )
  assert.equal(cssRule('.box', [['box-shadow', ['none']]]), '.box {\n  box-shadow: none;\n}')
})

test('smooth paths pass through every point', () => {
  const open = smoothPath([[0, 0], [10, 10], [20, 0]])
  assert.match(open, /^M0 0C/)
  assert.ok(open.endsWith(' 20 0'))
  assert.equal((open.match(/C/g) || []).length, 2)
  const closed = smoothPath([[0, 0], [10, 0], [10, 10], [0, 10]], { closed: true })
  assert.equal((closed.match(/C/g) || []).length, 4)
  assert.ok(closed.endsWith(' 0 0Z'))
  assert.equal(smoothPath([[1, 1]]), '')
})
