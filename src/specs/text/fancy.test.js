import { test } from 'node:test'
import assert from 'node:assert/strict'
import { STYLES, STYLE_GROUPS, stylesFor, styleText, upsideDown, reversed, fancyToPlain, countFancy, fancyToPlainSpec } from './fancy.js'
import { optionDefaults } from './spec-utils.js'

const cps = (...codes) => String.fromCodePoint(...codes)
const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'

test('no style maps a letter or digit to an unassigned code point (the math block holes)', () => {
  for (const style of STYLES) {
    const out = style.convert(ALNUM)
    assert.ok(!/\p{Cn}/u.test(out), `${style.id} produced an unassigned character`)
    assert.ok(!/\p{Cs}/u.test(out), `${style.id} produced a lone surrogate`)
  }
})

test('math alphabets, including the letters that live in Letterlike Symbols', () => {
  assert.equal(styleText('Hello', 'bold'), cps(0x1d407, 0x1d41e, 0x1d425, 0x1d425, 0x1d428))
  assert.equal(styleText('09', 'bold'), cps(0x1d7ce, 0x1d7d7))
  assert.equal(styleText('h', 'italic'), cps(0x210e))
  assert.equal(styleText('BEe', 'script'), cps(0x212c, 0x2130, 0x212f))
  assert.equal(styleText('A', 'script'), cps(0x1d49c))
  assert.equal(styleText('CHz', 'fraktur'), cps(0x212d, 0x210c, 0x1d537))
  assert.equal(styleText('R1', 'doubleStruck'), cps(0x211d, 0x1d7d9))
  assert.equal(styleText('a', 'monospace'), cps(0x1d68a))
  assert.equal(styleText('é ß 漢', 'bold'), 'é ß 漢', 'characters without a styled version stay as they are')
})

test('other letter styles', () => {
  assert.equal(styleText('Hi! ', 'fullwidth'), cps(0xff28, 0xff49, 0xff01, 0x3000))
  assert.equal(styleText('a1 0Z', 'circled'), cps(0x24d0, 0x2460, 0x20, 0x24ea, 0x24cf))
  assert.equal(styleText('aB1', 'circledNegative'), cps(0x1f150, 0x1f151, 0x2776))
  assert.equal(styleText('ab', 'squaredNegative'), cps(0x1f170, 0x1f171))
  assert.equal(styleText('aA1', 'parenthesized'), cps(0x249c, 0x1f110, 0x2474))
  assert.equal(styleText('Hello', 'smallCaps'), cps(0x48, 0x1d07, 0x029f, 0x029f, 0x1d0f))
  assert.equal(styleText('Hello', 'allSmallCaps'), cps(0x029c, 0x1d07, 0x029f, 0x029f, 0x1d0f))
  assert.equal(styleText('qx', 'allSmallCaps'), cps(0xa7af, 0x78))
  assert.equal(styleText('abc 123', 'superscript'), cps(0x1d43, 0x1d47, 0x1d9c, 0x20, 0xb9, 0xb2, 0xb3))
})

test('combining styles mark every character but line breaks', () => {
  assert.equal(styleText('ab', 'strike'), 'a\u0336b\u0336')
  assert.equal(styleText('a b', 'underline'), 'a\u0332 \u0332b\u0332')
  assert.equal(styleText('a\nb', 'slash'), 'a\u0338\nb\u0338')
  assert.equal(styleText('a\r\nb', 'strike'), 'a\u0336\r\nb\u0336')
  assert.equal(styleText('👍🏽', 'strike'), '👍🏽\u0336', 'an emoji with a skin tone gets one mark')
})

test('upside down and backwards', () => {
  assert.equal(upsideDown('Hello!'), '¡ollǝH')
  assert.equal(upsideDown('pq db 69'), '69 qp bd')
  assert.equal(upsideDown('ab\ncd'), 'pɔ\nqɐ')
  assert.equal(reversed('abc 👋🏽'), '👋🏽 cba')
  assert.throws(() => styleText('x', 'nope'))
})

test('fancyToPlain undoes every style', () => {
  const text = 'The Quick Brown Fox 0123456789'
  const expected = {
    circledNegative: text.toUpperCase(), squared: text.toUpperCase(), squaredNegative: text.toUpperCase(),
    allSmallCaps: text.toLowerCase(), superscript: text.toLowerCase(), reversed: reversed(text),
  }
  for (const style of STYLES) {
    const plain = fancyToPlain(style.convert(text), { flip: style.id === 'upsideDown' })
    assert.equal(plain, expected[style.id] ?? text, style.id)
  }
})

test('fancyToPlain leaves ordinary symbols alone', () => {
  assert.equal(fancyToPlain('™ © ½ … café 漢字 😀'), '™ © ½ … café 漢字 😀')
  assert.equal(fancyToPlain('e\u0301'), 'e\u0301', 'accents are not style marks')
  assert.equal(fancyToPlain('ℎ ℓ'), 'h ℓ')
  assert.equal(fancyToPlain('qp', { flip: false }), 'qp')
  assert.equal(fancyToPlain('qp', { flip: true }), 'db')
})

test('countFancy and the spec', () => {
  assert.equal(countFancy('𝐀b\u0336c'), 2)
  assert.equal(countFancy('plain'), 0)
  // Upside-down text: the turned characters count once flip is on (p, d, M and W are ordinary letters).
  const turned = upsideDown('Hello World') // "plɹoM ollǝH"
  assert.equal(countFancy(turned), 0)
  assert.equal(countFancy(turned, { flip: true }), 2)
  assert.equal(countFancy(upsideDown('yes!'), { flip: true }), 3) // ¡ s ǝ ʎ: s is unchanged
  const spec = fancyToPlainSpec
  assert.equal(spec.run(turned, { flip: true }).stats[0].value, '2')
  assert.equal(spec.run(turned, { flip: true }).output, 'Hello World')
  assert.equal(spec.run('plain', optionDefaults(spec.options)).note, 'Nothing here needed converting.')
  assert.equal(spec.run(spec.input.sample, optionDefaults(spec.options)).output, 'Bold italic script bubbles BLACK small caps tiny Wide struck 123')
})

test('style groups', () => {
  for (const group of STYLE_GROUPS) assert.ok(stylesFor(group).length >= 2, group)
  assert.equal(stylesFor().length, STYLES.length)
  assert.equal(new Set(STYLES.map(s => s.id)).size, STYLES.length)
  assert.deepEqual(stylesFor('cursive').map(s => s.id), ['script', 'boldScript'])
})
