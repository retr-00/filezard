import { test } from 'node:test'
import assert from 'node:assert/strict'
import { specValues, visibleOptions } from '../util.js'
import { fromBase64, fromBase32, fromHex } from './encoding.js'
import {
  randomString, randomHex, secretKey, randomBase64Key, pinGenerator, passwordGenerator,
  stringAlphabet, uniqueCharacters, randomHexString, encodeKey, weakPins, isWeakPin, pinCount, generatePin,
  passwordGroups, countPasswords, generatePassword, SAFE_SYMBOLS, LOOK_ALIKES,
} from './generators.js'

const run = (spec, overrides = {}) => spec.run('', specValues(spec, overrides))
const stat = (result, label) => result.stats.find(s => s.label === label)?.value

// Hands out the given bytes, then zeros.
function fixedSource(values) {
  let i = 0
  return bytes => {
    for (let k = 0; k < bytes.length; k++) bytes[k] = i < values.length ? values[i++] : 0
    return bytes
  }
}

test('random strings use only the chosen characters', () => {
  const out = run(randomString)
  const lines = out.output.split('\n')
  assert.equal(lines.length, 5)
  for (const line of lines) assert.match(line, /^[A-Za-z0-9]{16}$/)
  assert.equal(stat(out, 'Characters to choose from'), '62')
  assert.equal(stat(out, 'Entropy'), '95.3 bits')

  assert.match(run(randomString, { charset: 'digits', length: 30, count: 1 }).output, /^[0-9]{30}$/)
  assert.match(run(randomString, { charset: 'urlSafe', length: 200, count: 1 }).output, /^[A-Za-z0-9_-]{200}$/)
  const clean = run(randomString, { charset: 'printable', noLookAlikes: true, length: 500, count: 2 }).output
  for (const ch of LOOK_ALIKES) assert.ok(!clean.includes(ch), `no ${ch}`)
  assert.ok(!/\s/.test(clean.replace(/\n/g, '')))
})

test('custom characters: duplicates count once, emoji stay whole, too few is an error', () => {
  assert.deepEqual(uniqueCharacters('aab b\tc'), ['a', 'b', 'c'])
  assert.deepEqual(stringAlphabet({ charset: 'custom', custom: '\u{1F44D}\u{1F3FD}x' }), ['\u{1F44D}\u{1F3FD}', 'x'])
  const out = run(randomString, { charset: 'custom', custom: 'xy', length: 40, count: 1 })
  assert.match(out.output, /^[xy]{40}$/)
  assert.equal(stat(out, 'Entropy'), '40 bits')
  assert.equal(run(randomString, { charset: 'custom', custom: 'aaaa' }).error, 'Enter at least two different characters to choose from.')
  assert.equal(run(randomString, { charset: 'custom', custom: '' }).error, 'Enter at least two different characters to choose from.')
})

test('random strings at the largest length and count', () => {
  const lines = run(randomString, { length: 1024, count: 100, charset: 'printable' }).output.split('\n')
  assert.equal(lines.length, 100)
  assert.ok(lines.every(l => l.length === 1024))
  assert.equal(new Set(lines).size, 100)
})

test('random hex: odd lengths, case and prefix', () => {
  assert.equal(randomHexString(7, {}, fixedSource([0xab, 0xcd, 0xef, 0x12])), 'abcdef1')
  assert.equal(randomHexString(4, { uppercase: true, prefix: true }, fixedSource([0xab, 0xcd])), '0xABCD')
  const out = run(randomHex)
  assert.equal(out.output.split('\n').length, 5)
  for (const line of out.output.split('\n')) assert.match(line, /^[0-9a-f]{32}$/)
  assert.equal(stat(out, 'Entropy'), '128 bits')
  const big = run(randomHex, { digits: 1024, count: 100, uppercase: true, prefix: true }).output.split('\n')
  assert.equal(big.length, 100)
  assert.ok(big.every(l => /^0x[0-9A-F]{1024}$/.test(l)))
})

test('secret keys decode back to the requested number of bytes', () => {
  assert.equal(fromBase64(run(secretKey).output).length, 32)
  assert.match(run(secretKey).output, /^[A-Za-z0-9+/]{43}=$/)
  const url = run(secretKey, { urlSafe: true }).output
  assert.match(url, /^[A-Za-z0-9_-]{43}$/)
  assert.equal(fromBase64(url).length, 32)
  const hex = run(secretKey, { encoding: 'hex', uppercase: true, bytes: 16 }).output
  assert.match(hex, /^[0-9A-F]{32}$/)
  assert.equal(fromHex(hex).length, 16)
  const b32 = run(secretKey, { encoding: 'base32', bytes: 20 })
  assert.match(b32.output, /^[A-Z2-7]{32}$/)
  assert.equal(fromBase32(b32.output).length, 20)
  assert.match(b32.note, /without = padding/)
  assert.equal(stat(run(secretKey), 'Key size'), '256 bits')
  const many = run(secretKey, { bytes: 1024, count: 50 }).output.split('\n')
  assert.equal(many.length, 50)
  assert.ok(many.every(k => fromBase64(k).length === 1024))
})

test('key format options appear only for their format', () => {
  const keys = encoding => visibleOptions(secretKey, specValues(secretKey, { encoding })).map(o => o.key)
  assert.deepEqual(keys('base64'), ['bytes', 'encoding', 'urlSafe', 'count'])
  assert.deepEqual(keys('hex'), ['bytes', 'encoding', 'uppercase', 'count'])
  assert.deepEqual(keys('base32'), ['bytes', 'encoding', 'count'])
  assert.equal(encodeKey(new Uint8Array([251, 255]), { encoding: 'base64' }), '+/8=')
  assert.equal(encodeKey(new Uint8Array([251, 255]), { encoding: 'base64', urlSafe: true }), '-_8')
})

test('the random Base64 key preset fixes the format and keeps the URL-safe switch', () => {
  assert.equal(randomBase64Key.options.some(o => o.key === 'encoding'), false)
  assert.deepEqual(visibleOptions(randomBase64Key).map(o => o.key), ['bytes', 'urlSafe', 'count'])
  const out = randomBase64Key.run('', specValues(randomBase64Key, { bytes: 48 }))
  assert.equal(fromBase64(out.output).length, 48)
  assert.match(out.output, /^[A-Za-z0-9+/]{64}$/)
  assert.equal(randomBase64Key.output.filename, 'base64-keys.txt')
})

test('weak PINs match an independent check of the rules', () => {
  const independent = pin => {
    const d = [...pin].map(Number)
    const repeats = [1, 2, 3].some(p => pin.length >= 2 * p && d.every((x, i) => x === d[i % p]))
    const up = d.every((x, i) => i === 0 || x === (d[i - 1] + 1) % 10)
    const down = d.every((x, i) => i === 0 || x === (d[i - 1] + 9) % 10)
    const year = pin.length === 4 && Number(pin) >= 1900 && Number(pin) <= 2099
    return repeats || up || down || year
  }
  for (const length of [3, 4, 5, 6]) {
    let count = 0
    for (let n = 0; n < 10 ** length; n++) {
      const pin = String(n).padStart(length, '0')
      const weak = independent(pin)
      if (weak) count++
      if (weak !== isWeakPin(pin)) assert.fail(`${pin}: expected weak=${weak}`)
    }
    assert.equal(weakPins(length).size, count, `length ${length}`)
  }
  // 10 repeated digits + 90 more repeated pairs + 20 runs + 200 years - 2 years that are pairs (1919, 2020).
  assert.equal(weakPins(4).size, 318)
  assert.equal(pinCount(4, true), 9682)
  assert.equal(pinCount(4, false), 10000)
  for (const pin of ['1111', '1212', '1234', '7890', '9876', '0987', '1984', '2020', '123123']) assert.ok(isWeakPin(pin), pin)
  for (const pin of ['5829', '3071', '1899', '2100', '123124']) assert.ok(!isWeakPin(pin), pin)
})

test('a weak PIN is drawn again', () => {
  // randomIndices asks for 13 bytes per call when picking 4 digits.
  const filler = new Array(9).fill(0)
  const source = fixedSource([1, 2, 3, 4, ...filler, 5, 8, 2, 9, ...filler])
  assert.equal(generatePin(4, true, source), '5829')
  assert.equal(generatePin(4, false, fixedSource([1, 2, 3, 4, ...filler])), '1234')
})

test('PIN generator output and stats', () => {
  const out = run(pinGenerator, { count: 100 })
  const pins = out.output.split('\n')
  assert.equal(pins.length, 100)
  for (const pin of pins) {
    assert.match(pin, /^\d{4}$/)
    assert.ok(!isWeakPin(pin))
  }
  assert.equal(stat(out, 'Possible PINs'), '9,682')
  assert.equal(stat(out, 'Entropy'), '13.2 bits')
  assert.match(out.note, /only 9,682 possible PINs/)
  const long = run(pinGenerator, { length: 12, count: 3, avoidWeak: false })
  assert.match(long.output, /^\d{12}\n\d{12}\n\d{12}$/)
  assert.equal(long.note, undefined)
})

test('exact password counts match brute force', () => {
  const brute = (sizes, length) => {
    const pool = sizes.flatMap((size, g) => new Array(size).fill(g))
    let total = 0
    let valid = 0
    const walk = (depth, seen) => {
      if (depth === length) { total++; if (seen.size === sizes.length) valid++; return }
      for (const g of pool) walk(depth + 1, new Set([...seen, g]))
    }
    walk(0, new Set())
    return { total, valid }
  }
  for (const [sizes, length] of [[[2, 1], 3], [[2, 2, 1], 4], [[1, 1, 1, 1], 4], [[3, 2], 5]]) {
    const { total, valid } = brute(sizes, length)
    assert.equal(countPasswords(sizes, length, false), BigInt(total))
    assert.equal(countPasswords(sizes, length, true), BigInt(valid), `${sizes} x ${length}`)
  }
  assert.equal(countPasswords([2, 1], 3, true), 18n)
})

test('password groups drop duplicates and look-alikes', () => {
  const groups = passwordGroups({ upper: true, lower: false, digits: true, symbols: true, symbolSet: 'A1!!#', noLookAlikes: true })
  assert.deepEqual(groups.map(g => g.name), ['uppercase letters', 'digits', 'symbols'])
  assert.ok(!groups[0].chars.includes('O') && !groups[0].chars.includes('I'))
  assert.deepEqual(groups[1].chars, ['2', '3', '4', '5', '6', '7', '8', '9'])
  assert.deepEqual(groups[2].chars, ['!', '#'], 'letters and digits typed as symbols belong to their own group')
})

test('every generated password has each required type', () => {
  const groups = passwordGroups({})
  for (let i = 0; i < 2000; i++) {
    const p = generatePassword(groups, 4, true)
    assert.match(p, /[A-Z]/)
    assert.match(p, /[a-z]/)
    assert.match(p, /[0-9]/)
    assert.ok([...p].some(ch => SAFE_SYMBOLS.includes(ch)), p)
  }
})

test('password generator: defaults, limits and errors', () => {
  const out = run(passwordGenerator)
  assert.equal(out.output.length, 20)
  assert.equal(stat(out, 'Characters to choose from'), '90')
  // log2 of the exact count of 20-character passwords using all four types (about 129.4 bits).
  assert.equal(stat(out, 'Entropy'), `${countPasswordsBits(20)} bits`)
  assert.equal(stat(out, 'Strength'), 'Very strong')
  const many = run(passwordGenerator, { length: 128, count: 50 }).output.split('\n')
  assert.equal(many.length, 50)
  assert.ok(many.every(p => p.length === 128))
  assert.equal(run(passwordGenerator, { upper: false, lower: false, digits: false, symbols: false }).error, 'Turn on at least one type of character.')
  assert.equal(run(passwordGenerator, { symbolSet: '   ' }).error, 'Enter some symbols to use, or turn symbols off.')
  assert.match(run(passwordGenerator, { upper: false, lower: false, symbols: false, length: 6 }).output, /^\d{6}$/)
  const digitsOnly = run(passwordGenerator, { upper: false, lower: false, symbols: false, length: 6 })
  assert.equal(stat(digitsOnly, 'Strength'), 'Very weak')
  assert.equal(visibleOptions(passwordGenerator, specValues(passwordGenerator, { symbols: false })).some(o => o.key === 'symbolSet'), false)
})

function countPasswordsBits(length) {
  const bits = Math.log2(Number(countPasswords([26, 26, 10, SAFE_SYMBOLS.length], length, true)))
  return bits.toFixed(1)
}
