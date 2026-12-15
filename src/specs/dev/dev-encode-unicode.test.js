import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  escapeCodePoint, escapeText, unescapeText, unicodeConverter, textToCodePoints, codePointsToText, codePointConverter,
  categoryOf, scriptOf, isHidden, noteFor, inspectText, unicodeInspector,
} from './dev-encode-unicode.js'
import { specValues, visibleOptions } from '../util.js'

const raw = String.raw

test('one code point in every escape style', () => {
  const cases = {
    js: [raw`\u00E9`, raw`\uD83D\uDE00`],
    es6: [raw`\u{E9}`, raw`\u{1F600}`],
    python: [raw`\u00E9`, raw`\U0001F600`],
    perl: [raw`\x{E9}`, raw`\x{1F600}`],
    css: [raw`\0000E9`, raw`\01F600`],
    'html-hex': ['&#xE9;', '&#x1F600;'],
    'html-dec': ['&#233;', '&#128512;'],
  }
  for (const [format, [e, smile]] of Object.entries(cases)) {
    assert.equal(escapeCodePoint(0xe9, format), e, format)
    assert.equal(escapeCodePoint(0x1f600, format), smile, format)
  }
  assert.equal(escapeCodePoint(0xe9, 'js', false), raw`\u00e9`)
  assert.throws(() => escapeCodePoint(1, 'nope'), /Unknown escape format/)
})

test('escaping text keeps ASCII unless asked', () => {
  assert.equal(escapeText('Café 😀\n').text, raw`Caf\u00E9 \uD83D\uDE00` + '\n')
  assert.equal(escapeText('a\u0007b\u007F').text, raw`a\u0007b\u007F`, 'control characters are escaped')
  assert.equal(escapeText('Hi\n', { scope: 'all' }).text, raw`\u0048\u0069` + '\n')
  assert.equal(escapeText('Hi\n', { scope: 'all', keepBreaks: false }).text, raw`\u0048\u0069\u000A`)
  assert.equal(escapeText(raw`C:\new é`, { backslashes: true }).text, raw`C:\\new \u00E9`)
  assert.equal(escapeText('a&é', { format: 'html-dec', backslashes: true }).text, 'a&#38;&#233;')
  assert.equal(escapeText('Café').count, 1)
})

test('decoding every escape form', () => {
  const input = raw`Caf\u00E9 \uD83D\uDE00 \u{1F44B} \U0001F600 \x{E9} \xE9 &#xE9; &#233; U+00E9 \n\t\\ \"q\" \/`
  assert.equal(unescapeText(input).text, 'Café 😀 👋 😀 é é é é é \n\t\\ "q" /')
  assert.equal(unescapeText(raw`a\nb`, { common: false }).text, raw`a\nb`)
  assert.equal(unescapeText(raw`\\u0041`).text, raw`\u0041`, 'an escaped backslash is not the start of an escape')
  assert.equal(unescapeText(raw`\0`).text, '\0')
  assert.equal(unescapeText(raw`\u00E`).text, raw`\u00E`, 'incomplete escapes stay')
  assert.equal(unescapeText(raw`\uD83D`).text, '\uD83D', 'a lone surrogate escape stays a lone surrogate')
  const big = unescapeText(raw`\u{110000} \U00110000`)
  assert.equal(big.text, raw`\u{110000} \U00110000`)
  assert.equal(big.invalid, 2)
  assert.equal(unescapeText('U+00E9abc').text, 'U+00E9abc', 'U+ needs a clean end')
})

test('CSS escapes', () => {
  assert.equal(unescapeText(raw`\E9 t\0000E9 \26 \"x\"`, { syntax: 'css' }).text, 'été&"x"', 'the space after a hex escape belongs to it')
  assert.equal(unescapeText(raw`\1F600`, { syntax: 'css' }).text, '😀')
  assert.equal(unescapeText(raw`\0 \110000 \D800`, { syntax: 'css' }).text, '\uFFFD\uFFFD\uFFFD')
  assert.equal(unescapeText(escapeText('Grüße 😀', { format: 'css' }).text, { syntax: 'css' }).text, 'Grüße 😀')
})

test('escaping then decoding gives back the text in every style', () => {
  const samples = ['Grüße 👋🏽 日本語 \u200B', raw`path\to\u0041 file`, 'tab\there & "quotes"', '']
  for (const text of samples) {
    for (const format of ['js', 'es6', 'python', 'perl', 'html-hex', 'html-dec']) {
      for (const scope of ['nonascii', 'all']) {
        const escaped = escapeText(text, { format, scope, backslashes: true }).text
        assert.equal(unescapeText(escaped).text, text, `${format} ${scope}: ${text}`)
      }
    }
  }
})

test('the Unicode converter tool', () => {
  const out = unicodeConverter.run(unicodeConverter.input.sample, specValues(unicodeConverter))
  assert.equal(out.output, raw`Caf\u00E9 \u201Ccr\u00E8me\u201D \u2014 5 \u20AC \uD83D\uDC4B`)
  const back = unicodeConverter.run(out.output, specValues(unicodeConverter, { mode: 'decode' }))
  assert.equal(back.output, unicodeConverter.input.sample)
  assert.match(unicodeConverter.run(raw`\u{110000}`, specValues(unicodeConverter, { mode: 'decode' })).note, /1 escape beyond/)
  assert.deepEqual(visibleOptions(unicodeConverter).map(o => o.key), ['mode', 'format', 'scope', 'uppercase', 'backslashes'])
  assert.deepEqual(visibleOptions(unicodeConverter, specValues(unicodeConverter, { mode: 'decode' })).map(o => o.key), ['mode', 'syntax', 'common'])
})

test('code points', () => {
  assert.equal(textToCodePoints('Hé😀'), 'U+0048 U+00E9 U+1F600')
  assert.equal(textToCodePoints('Hé😀', { notation: 'dec', separator: 'comma' }), '72, 233, 128512')
  assert.equal(textToCodePoints('Hé', { notation: 'hex0x', uppercase: false }), '0x48 0xe9')
  assert.equal(textToCodePoints('Hé', { notation: 'hex', separator: 'newline' }), '48\nE9')
  assert.equal(codePointsToText('U+0048U+00E9 u+1f600').text, 'Hé😀')
  assert.equal(codePointsToText('72, 233; 128512').text, 'Hé😀')
  assert.equal(codePointsToText('48 E9 1F600', { bare: 'hex' }).text, 'Hé😀')
  assert.equal(codePointsToText(raw`0x48 \u{E9} &#x1F600; &#33;`).text, 'Hé😀!')
  assert.throws(() => codePointsToText('E9'), /not a decimal number. Write it as U\+E9/)
  assert.throws(() => codePointsToText('hello'), /not a code point/)
  assert.throws(() => codePointsToText('U+110000'), /beyond the last Unicode code point/)
  const surrogate = codePointsToText('U+D800 U+41')
  assert.equal(surrogate.text, '\uFFFDA')
  assert.equal(surrogate.replaced, 1)
  assert.equal(codePointsToText('   ').text, '')
})

test('the code point tool round-trips and explains errors', () => {
  const text = 'Hi! é € 😀\n日本'
  for (const notation of ['uplus', 'hex0x', 'dec']) {
    const encoded = codePointConverter.run(text, specValues(codePointConverter, { notation })).output
    assert.equal(codePointConverter.run(encoded, specValues(codePointConverter, { mode: 'decode' })).output, text, notation)
  }
  const hex = codePointConverter.run(text, specValues(codePointConverter, { notation: 'hex' })).output
  assert.equal(codePointConverter.run(hex, specValues(codePointConverter, { mode: 'decode', bare: 'hex' })).output, text)
  assert.match(codePointConverter.run('Hello world 123', specValues(codePointConverter, { mode: 'decode' })).error, /not a code point/)
})

test('categories, scripts and hidden characters', () => {
  assert.equal(categoryOf(0x41), 'Lu')
  assert.equal(categoryOf(0x301), 'Mn')
  assert.equal(categoryOf(0x200b), 'Cf')
  assert.equal(categoryOf(0xa0), 'Zs')
  assert.equal(categoryOf(0xe000), 'Co')
  assert.equal(scriptOf(0x41), 'Latin')
  assert.equal(scriptOf(0x430), 'Cyrillic')
  assert.equal(scriptOf(0x3b1), 'Greek')
  assert.equal(scriptOf(0x4e2d), 'Han')
  assert.equal(scriptOf(0x31), 'Common')
  assert.equal(scriptOf(0x301), 'Inherited')
  for (const cp of [0x200b, 0x200d, 0x202e, 0xfeff, 0x2060, 0xfe0f, 0xe0041, 0x3164, 0x0, 0xad]) assert.equal(isHidden(cp), true, cp.toString(16))
  for (const cp of [0x41, 0x20, 0x0a, 0x09, 0xe9, 0x1f600]) assert.equal(isHidden(cp), false, cp.toString(16))
})

test('notes name special characters', () => {
  assert.equal(noteFor(0x200b), 'Zero-width space (invisible)')
  assert.equal(noteFor(0x202e), 'Right-to-left override (direction control; can disguise text)')
  assert.equal(noteFor(0xfe0f), 'Variation selector-16 (emoji style)')
  assert.equal(noteFor(0xfe01), 'Variation selector-2 (invisible)')
  assert.equal(noteFor(0xe0100), 'Variation selector-17 (invisible)')
  assert.equal(noteFor(0x430), 'Looks like Latin “a”')
  assert.equal(noteFor(0xff21), 'Styled form of “A”')
  assert.equal(noteFor(0x1d400), 'Styled form of “A”')
  assert.equal(noteFor(0x1f1fa), 'Regional indicator “U” (pairs make flags)')
  assert.equal(noteFor(0x1f600), 'Emoji')
  assert.equal(noteFor(0xfffe), 'Noncharacter')
  assert.equal(noteFor(0x41), '')
})

test('inspecting text', () => {
  const result = inspectText('e\u0301 👍🏽\u200B')
  const stat = label => result.stats.find(s => s.label === label).value
  assert.equal(stat('Characters you see'), '4')
  assert.equal(stat('Code points'), '6')
  assert.equal(stat('UTF-16 units (JavaScript length)'), '8')
  assert.equal(stat('UTF-8 bytes'), '15')
  assert.equal(stat('Hidden characters'), '1')
  assert.equal(stat('Normalization'), 'NFD')
  assert.deepEqual(result.rows.map(r => r[0]), ['1', '1', '2', '3', '3', '4'], 'grapheme numbers')
  assert.deepEqual(result.rows[1].slice(1, 5), ['\u25CC\u0301', 'U+0301', '769', 'Combining mark'])
  assert.deepEqual(result.rows[2].slice(1, 3), ['\u2420', 'U+0020'])
  assert.deepEqual(result.rows[3].slice(6, 8), ['F0 9F 91 8D', 'D83D DC4D'])
  assert.equal(result.rows[5][1], '(invisible)')
  assert.equal(result.table.columns.length, result.rows[0].length)
  assert.equal(inspectText('\t')[`rows`][0][1], '\u2409', 'control picture for tab')
  assert.equal(inspectText('a\u00A0b').stats.find(s => s.label === 'Unusual spaces').value, '1')
  assert.equal(inspectText('Cafe\u0301').stats.find(s => s.label === 'Normalization').value, 'NFD')
  assert.equal(inspectText('Caf\u00e9 e\u0301').stats.find(s => s.label === 'Normalization').value, 'Mixed')
})

test('the inspector warns about mixed alphabets and caps its table', () => {
  const sample = unicodeInspector.run(unicodeInspector.input.sample, specValues(unicodeInspector))
  assert.match(sample.note, /p\u0430ypal \(Latin \+ Cyrillic\)/)
  const long = unicodeInspector.run('x'.repeat(2000), specValues(unicodeInspector, { limit: 100 }))
  assert.equal(long.table.rows.length, 100)
  assert.match(long.note, /first 100 code points/)
  assert.equal(long.stats[1].value, '2,000')
  assert.equal(unicodeInspector.run('', specValues(unicodeInspector)).table.rows.length, 0)
})
