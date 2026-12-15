import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  wrapText, fitText, limitText, cardSize, paintCard, ogTags, socialPostImage, openGraphImage, CARD_SIZES, PALETTES, MAX_TITLE,
} from './post-image.js'
import { specValues, visibleOptions } from '../util.js'
import { graphemes } from '../text/spec-utils.js'

const WAVE = String.fromCodePoint(0x1f44b)
const length = s => graphemes(s).length

/** A fake 2D context: text is 0.55 × font size wide per character; drawing is recorded. */
function fakeContext() {
  const calls = []
  let font = '10px sans-serif'
  const sizeOf = () => Number(/(\d+(?:\.\d+)?)px/.exec(font)[1])
  return {
    calls,
    get font() { return font },
    set font(value) { font = value },
    measureText: text => ({ width: length(text) * sizeOf() * 0.55 }),
    fillText(text, x, y) { calls.push({ op: 'text', text, x, y, size: sizeOf(), font }) },
    fillRect(x, y, w, h) { calls.push({ op: 'rect', x, y, w, h }) },
    createLinearGradient(...args) { calls.push({ op: 'gradient', args }); return { addColorStop: (at, color) => calls.push({ op: 'stop', at, color }) } },
    save() {},
    restore() {},
    set fillStyle(value) { calls.push({ op: 'fill', value }) },
    set textAlign(value) { calls.push({ op: 'align', value }) },
    set textBaseline(value) {},
    set globalAlpha(value) {},
  }
}

test('text wraps at spaces, breaks long words and keeps line breaks', () => {
  assert.deepEqual(wrapText('one two three four', 10, length), ['one two', 'three four'])
  assert.deepEqual(wrapText('abcdefghij', 4, length), ['abcd', 'efgh', 'ij'])
  assert.deepEqual(wrapText('a\n\nb', 10, length), ['a', '', 'b'])
  assert.deepEqual(wrapText('\n a \n', 10, length), ['a'])
  assert.deepEqual(wrapText(WAVE.repeat(3), 2, length), [WAVE.repeat(2), WAVE]) // never half an emoji
  assert.deepEqual(wrapText('', 10, length), [])
})

test('text takes the largest size that fits', () => {
  const measureAt = (size, s) => length(s) * size * 0.5
  const one = fitText('one two three four', { maxWidth: 100, maxHeight: 1000, maxLines: 1, maxSize: 20, minSize: 8, measureAt })
  assert.deepEqual(one, { size: 11, lines: ['one two three four'] }) // 18 × 11 × 0.5 = 99
  const two = fitText('one two three four', { maxWidth: 100, maxHeight: 1000, maxLines: 2, maxSize: 20, minSize: 8, measureAt })
  assert.deepEqual(two, { size: 20, lines: ['one two', 'three four'] }) // "three four" is 10 × 20 × 0.5 = 100
  const short = fitText('one two three four', { maxWidth: 100, maxHeight: 40, maxLines: 2, maxSize: 20, minSize: 8, lineHeight: 1.2, measureAt })
  assert.equal(short.size, 16) // two lines must fit in 40 px: 2 × 16 × 1.2 = 38.4
  assert.deepEqual(fitText('', { maxWidth: 100, maxHeight: 100, maxLines: 2, maxSize: 20, measureAt }), { size: 20, lines: [] })
})

test('text that never fits is cut with an ellipsis at the smallest size', () => {
  const measureAt = (size, s) => length(s) * size * 0.5
  const out = fitText('word '.repeat(100), { maxWidth: 60, maxHeight: 40, maxLines: 3, maxSize: 20, minSize: 10, lineHeight: 1.2, measureAt })
  assert.equal(out.size, 10)
  assert.equal(out.truncated, true)
  assert.equal(out.lines.length, 3) // 40 / (10 × 1.2) = 3 lines
  assert.ok(out.lines[2].endsWith('…'))
  for (const line of out.lines) assert.ok(measureAt(10, line) <= 60)
})

test('limitText shortens by characters, not code units', () => {
  assert.equal(limitText('abc', 2), 'a…')
  assert.equal(limitText(`  ${WAVE.repeat(3)}  `, 5), WAVE.repeat(3))
  assert.equal(limitText(WAVE.repeat(5), 3), `${WAVE.repeat(2)}…`)
  assert.equal(limitText(undefined, 3), '')
})

test('every size and layout paints inside the canvas', () => {
  for (const size of CARD_SIZES) {
    for (const layout of ['left', 'center', 'quote']) {
      const o = specValues(socialPostImage, { size: size.value, layout, author: 'Ada Lovelace' })
      const ctx = fakeContext()
      const { width, height } = cardSize(o)
      assert.deepEqual({ width, height }, { width: size.width, height: size.height })
      const { title } = paintCard(ctx, o, { width, height })
      const texts = ctx.calls.filter(c => c.op === 'text')
      assert.ok(title.lines.length > 0)
      assert.ok(texts.length >= 3, `${size.value} ${layout}`)
      for (const t of texts) {
        assert.ok(t.x >= 0 && t.x <= width && t.y >= 0 && t.y <= height, `${size.value} ${layout}: ${t.text} at ${t.x},${t.y}`)
        const half = layout === 'left' ? 0 : (length(t.text) * t.size * 0.55) / 2
        const textLeft = layout === 'left' ? t.x : t.x - half
        const textRight = layout === 'left' ? t.x + length(t.text) * t.size * 0.55 : t.x + half
        if (t.text !== '“') assert.ok(textLeft >= 0 && textRight <= width + 1e-6, `${size.value} ${layout}: "${t.text}" is too wide`)
      }
    }
  }
})

test('the background is one colour or a gradient', () => {
  const solid = fakeContext()
  paintCard(solid, specValues(socialPostImage, { background: 'solid', color1: '#112233' }), { width: 1080, height: 1080 })
  assert.equal(solid.calls.find(c => c.op === 'fill').value, '#112233')
  assert.deepEqual(solid.calls.find(c => c.op === 'rect'), { op: 'rect', x: 0, y: 0, w: 1080, h: 1080 })
  const gradient = fakeContext()
  paintCard(gradient, specValues(socialPostImage, { color1: '#000000', color2: '#ffffff' }), { width: 1080, height: 1080 })
  assert.deepEqual(gradient.calls.filter(c => c.op === 'stop').map(c => c.color), ['#000000', '#ffffff'])
})

test('a colour the browser cannot read does not stop the card from painting', () => {
  // Browsers throw from addColorStop on a half-typed hex code, such as "#12".
  const strictGradient = () => ({ addColorStop: (at, color) => { if (!/^#[0-9a-f]{6}$/i.test(color)) throw new SyntaxError(`The value provided ('${color}') could not be parsed as a color.`) } })
  const ctx = fakeContext()
  ctx.createLinearGradient = strictGradient
  paintCard(ctx, specValues(socialPostImage, { color1: '#112233', color2: '#12' }), { width: 1080, height: 1080 })
  assert.equal(ctx.calls.find(c => c.op === 'fill').value, '#112233')
  assert.ok(ctx.calls.some(c => c.op === 'text' && c.text.startsWith('Five small')))
  const both = fakeContext()
  both.createLinearGradient = strictGradient
  assert.doesNotThrow(() => paintCard(both, specValues(socialPostImage, { color1: '', color2: '#12' }), { width: 1080, height: 1080 }))
  assert.ok(both.calls.some(c => c.op === 'text'))
})

test('quote cards get a quote mark and a dash before the author', () => {
  const ctx = fakeContext()
  paintCard(ctx, specValues(socialPostImage, { layout: 'quote', title: 'Simple is hard.', author: 'Someone' }), { width: 1080, height: 1080 })
  const texts = ctx.calls.filter(c => c.op === 'text').map(c => c.text)
  assert.equal(texts[0], '“')
  assert.ok(texts.includes('— Someone'))
})

test('empty text paints only the background, and very long text is shortened', () => {
  const empty = fakeContext()
  paintCard(empty, specValues(socialPostImage, { title: '', subtitle: '', footer: '' }), { width: 1080, height: 1080 })
  assert.equal(empty.calls.filter(c => c.op === 'text').length, 0)
  const long = fakeContext()
  const { title } = paintCard(long, specValues(socialPostImage, { title: 'lorem ipsum '.repeat(400) }), { width: 1080, height: 1080 })
  assert.ok(title.lines.length <= 8)
  assert.ok(title.lines.join(' ').length <= MAX_TITLE + 8)
})

test('Open Graph page: fixed size, its own text and the meta tags', () => {
  const values = specValues(openGraphImage)
  assert.equal(values.size, 'og')
  assert.deepEqual(openGraphImage.canvas.size(values), { width: 1200, height: 630 })
  assert.equal(openGraphImage.filename, 'og-image')
  assert.ok(visibleOptions(openGraphImage).some(o => o.key === 'imageUrl'))
  assert.ok(!visibleOptions(socialPostImage).some(o => o.key === 'imageUrl'))
  const code = openGraphImage.render(specValues(openGraphImage, { title: 'Tom & Jerry say "hi" <3', imageUrl: 'https://site.test/a.png' })).code[0]
  assert.equal(code.filename, 'og-tags.html')
  assert.equal(code.type, 'text/html')
  assert.equal(code.text, [
    '<meta property="og:title" content="Tom &amp; Jerry say &quot;hi&quot; &lt;3">',
    '<meta property="og:description" content="Lessons from a year of performance work">',
    '<meta property="og:image" content="https://site.test/a.png">',
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    '<meta property="og:image:alt" content="Tom &amp; Jerry say &quot;hi&quot; &lt;3">',
    '<meta name="twitter:card" content="summary_large_image">',
  ].join('\n'))
  assert.match(ogTags({ size: 'og', title: '', subtitle: '' }), /og:image" content="https:\/\/example\.com\/og-image\.png"/)
  assert.deepEqual(socialPostImage.render(specValues(socialPostImage)), {})
})

test('shuffle picks one of the colour sets', () => {
  for (let i = 0; i < 20; i++) {
    const next = socialPostImage.randomize(specValues(socialPostImage))
    assert.ok(PALETTES.some(p => p[0] === next.color1 && p[1] === next.color2 && p[2] === next.textColor && p[3] === next.accent))
    assert.ok(['gradient', 'solid'].includes(next.background))
    assert.equal(next.title, specValues(socialPostImage).title)
  }
  for (const palette of PALETTES) for (const colour of palette) assert.match(colour, /^#[0-9a-f]{6}$/)
})
