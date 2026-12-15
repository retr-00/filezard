import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  rotate, rot13Spec, MORSE, textToMorse, morseToText, normalizeMorse, looksLikeMorse, morseTiming, morseDuration,
  morseToWav, translateMorse, formatSeconds, MAX_AUDIO_SECONDS,
} from './dev-encode-ciphers.js'
import { specValues, visibleOptions } from '../util.js'

test('ROT13 and its relatives', () => {
  assert.equal(rotate('Hello, World!'), 'Uryyb, Jbeyq!')
  assert.equal(rotate('The quick brown fox jumps over the lazy dog'), 'Gur dhvpx oebja sbk whzcf bire gur ynml qbt')
  assert.equal(rotate('abc 123', { variant: 'rot5' }), 'abc 678')
  assert.equal(rotate('abc 123', { variant: 'rot18' }), 'nop 678')
  assert.equal(rotate('Hello, World!', { variant: 'rot47' }), 'w6==@[ (@C=5P')
  assert.equal(rotate('abc xyz ABC', { variant: 'caesar', shift: 3 }), 'def abc DEF')
  assert.equal(rotate('def abc DEF', { variant: 'caesar', shift: 3, back: true }), 'abc xyz ABC')
  assert.equal(rotate('Grüße 👋'), 'Teüßr 👋', 'non-ASCII characters stay')
})

test('the self-inverse ciphers undo themselves', () => {
  const text = 'Mixed CASE text, digits 0123456789 and symbols !@#$%^&*() ~ with émoji 👋🏽'
  for (const variant of ['rot13', 'rot5', 'rot18', 'rot47']) assert.equal(rotate(rotate(text, { variant }), { variant }), text, variant)
  for (let shift = 1; shift <= 25; shift++) {
    assert.equal(rotate(rotate(text, { variant: 'caesar', shift }), { variant: 'caesar', shift, back: true }), text)
  }
})

test('the ROT13 tool decodes its example and shows the shift only for Caesar', () => {
  assert.equal(rot13Spec.run(rot13Spec.input.sample, specValues(rot13Spec)), 'Why did the chicken cross the road? To get to the other side!')
  assert.deepEqual(visibleOptions(rot13Spec).map(o => o.key), ['variant'])
  assert.deepEqual(visibleOptions(rot13Spec, specValues(rot13Spec, { variant: 'caesar' })).map(o => o.key), ['variant', 'shift', 'back'])
})

test('text to Morse', () => {
  assert.equal(textToMorse('SOS').morse, '... --- ...')
  assert.equal(textToMorse('Hello, World!').morse, '.... . .-.. .-.. --- --..-- / .-- --- .-. .-.. -.. -.-.--')
  assert.equal(textToMorse('a\nb').morse, '.-\n-...')
  assert.equal(textToMorse('  two   spaces ').morse, '- .-- --- / ... .--. .- -.-. . ...')
  assert.equal(textToMorse('Éa').morse, '..-.. .-')
  assert.equal(textToMorse('ê ß').morse, '. / ... ...', 'letters without a code are spelled plainly')
  assert.equal(textToMorse('“hi”').morse, '.-..-. .... .. .-..-.')
  assert.equal(textToMorse('SOS', { dot: '·', dash: '−' }).morse, '··· −−− ···')
  const odd = textToMorse('ok ✓ #')
  assert.equal(odd.morse, '--- -.-')
  assert.deepEqual(odd.unknown, ['✓', '#'])
  assert.equal(textToMorse('').morse, '')
})

test('Morse to text, with look-alike symbols and separators', () => {
  assert.equal(morseToText('... --- ...').text, 'SOS')
  assert.equal(morseToText('.... .. / - .... . .-. .').text, 'HI THERE')
  assert.equal(morseToText('.... ..|- .... . .-. .').text, 'HI THERE')
  assert.equal(morseToText('.... ..   - .... . .-. .').text, 'HI THERE', 'three spaces between words')
  assert.equal(morseToText('··· −−− ···').text, 'SOS')
  assert.equal(morseToText('•••  ___  •••').text, 'SOS', 'two spaces still separate letters')
  assert.equal(morseToText('.-\n-...').text, 'A\nB')
  const bad = morseToText('... ........ ...')
  assert.equal(bad.text, 'S#S')
  assert.deepEqual(bad.unknown, ['........'])
  assert.equal(normalizeMorse('·−•–—_'), '.-.---')
})

test('every character round-trips through Morse', () => {
  const all = Object.keys(MORSE).join('')
  assert.equal(morseToText(textToMorse(all).morse).text, all)
  const text = 'THE QUICK BROWN FOX JUMPS OVER THE LAZY DOG 0123456789\nSECOND LINE: (A+B)=C?'
  assert.equal(morseToText(textToMorse(text).morse).text, text)
  assert.equal(morseToText(textToMorse(text, { dot: '·', dash: '−' }).morse).text, text)
})

test('detecting Morse and translating in auto mode', () => {
  assert.equal(looksLikeMorse('... --- ...'), true)
  assert.equal(looksLikeMorse('··· / −−−'), true)
  assert.equal(looksLikeMorse('SOS'), false)
  assert.equal(looksLikeMorse(' / '), false)
  assert.equal(looksLikeMorse('-'), true)
  assert.deepEqual(translateMorse('... --- ...'), { output: 'SOS', direction: 'decode', note: '' })
  assert.equal(translateMorse('SOS').output, '... --- ...')
  assert.equal(translateMorse('SOS', { symbols: 'pretty' }).output, '··· −−− ···')
  assert.equal(translateMorse('-', { mode: 'encode' }).output, '-....-')
  assert.match(translateMorse('ok ✓').note, /no signal for “✓”, so it was left out/)
  assert.match(translateMorse('... ........').note, /1 code is not in the Morse alphabet and is shown as #/)
})

test('timing follows the PARIS standard', () => {
  // S = 5 units, gap 3, O = 11 units, gap 3, S = 5 units.
  assert.equal(morseTiming('... --- ...').reduce((sum, [, units]) => sum + units, 0), 27)
  // "PARIS " is 50 units, so 20 words per minute is 1,000 units per minute.
  const paris = textToMorse('PARIS').morse
  assert.equal(morseTiming(`${paris} / `).reduce((sum, [, u]) => sum + u, 0), 43)
  assert.ok(Math.abs(morseDuration('... --- ...', 20) - 1.62) < 1e-9)
  assert.deepEqual(morseTiming('. / .'), [[true, 1], [false, 7], [true, 1]])
  assert.deepEqual(morseTiming(''), [])
})

test('the WAV file has a valid header and the expected length', () => {
  const wav = morseToWav('... --- ...', { wpm: 20, sampleRate: 8000 })
  const view = new DataView(wav.buffer)
  const text = (from, to) => String.fromCharCode(...wav.slice(from, to))
  assert.equal(text(0, 4), 'RIFF')
  assert.equal(text(8, 12), 'WAVE')
  assert.equal(text(12, 16), 'fmt ')
  assert.equal(text(36, 40), 'data')
  assert.equal(view.getUint16(20, true), 1, 'PCM')
  assert.equal(view.getUint16(22, true), 1, 'mono')
  assert.equal(view.getUint32(24, true), 8000)
  assert.equal(view.getUint16(34, true), 16)
  const samples = 27 * 480 + 2 * 4000
  assert.equal(view.getUint32(40, true), samples * 2)
  assert.equal(view.getUint32(4, true), wav.length - 8)
  assert.equal(wav.length, 44 + samples * 2)
  // Silence before the first tone, sound during it.
  assert.equal(view.getInt16(44, true), 0)
  let loudest = 0
  for (let i = 4000; i < 4480; i++) loudest = Math.max(loudest, Math.abs(view.getInt16(44 + i * 2, true)))
  assert.ok(loudest > 15000)
})

test('very long sound is refused in plain words', () => {
  const long = '-----'.repeat(3000)
  assert.ok(morseDuration(long, 5) > MAX_AUDIO_SECONDS)
  assert.throws(() => morseToWav(long, { wpm: 5 }), /more than 10 minutes/)
})

test('formatSeconds', () => {
  assert.equal(formatSeconds(1.62), '1.6 s')
  assert.equal(formatSeconds(65), '1 min 05 s')
})
