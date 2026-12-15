import { test } from 'node:test'
import assert from 'node:assert/strict'
import { scanContent, usedResourceNames, nameOf } from './pdf-convert-content.js'

const enc = s => new TextEncoder().encode(s)
const latin = s => Uint8Array.from(Array.from(s, c => c.charCodeAt(0)))
const ops = text => {
  const list = []
  scanContent(typeof text === 'string' ? enc(text) : text, (op, args) => { list.push([op, args]) })
  return list
}

test('operators arrive with their operands', () => {
  const list = ops('q 1 0 0 1 72 720 cm BT /F1 12 Tf (Hello) Tj ET Q')
  assert.deepEqual(list.map(([op]) => op), ['q', 'cm', 'BT', 'Tf', 'Tj', 'ET', 'Q'])
  assert.deepEqual(list[1][1], [1, 0, 0, 1, 72, 720])
  assert.equal(nameOf(list[3][1][0]), 'F1')
  assert.equal(list[3][1][1], 12)
  assert.deepEqual([...list[4][1][0]], [...enc('Hello')])
})

test('strings may hold delimiters, nested brackets and escapes without confusing the reader', () => {
  const list = ops('BT (a (nested) \\) Tj [fake] /F2 1 Tf\\n \\101) Tj <48 65 6c6C 6f> Tj ET')
  assert.deepEqual(list.map(([op]) => op), ['BT', 'Tj', 'Tj', 'ET'])
  assert.equal(new TextDecoder().decode(list[1][1][0]), 'a (nested) ) Tj [fake] /F2 1 Tf\n A')
  assert.equal(new TextDecoder().decode(list[2][1][0]), 'Hello')
})

test('odd hex strings are padded and line continuations are dropped', () => {
  const list = ops('<414> Tj (ab\\\ncd) Tj')
  assert.deepEqual([...list[0][1][0]], [0x41, 0x40])
  assert.equal(new TextDecoder().decode(list[1][1][0]), 'abcd')
})

test('arrays, dictionaries and names with #-escapes', () => {
  const list = ops('[(A) -120 (B)] TJ /OC /My#20Layer BDC /Span <</MCID 3 /Alt (x)>> BDC EMC')
  assert.equal(list[0][0], 'TJ')
  assert.equal(list[0][1][0].length, 3)
  assert.equal(list[0][1][0][1], -120)
  assert.equal(nameOf(list[1][1][1]), 'My Layer')
  assert.equal(list[2][1][1].MCID, 3)
})

test('comments are skipped, numbers are read leniently', () => {
  const list = ops('% a comment with Tj and (\n1 .5 -.25 --3 4. 5.5.5 re')
  assert.equal(list.length, 1)
  assert.deepEqual(list[0][1], [1, 0.5, -0.25, -3, 4, 5.5])
})

test('inline image data is skipped, even when it contains operator-like bytes', () => {
  const data = latin('xx EI not-the-end ÿ\u0000 Tj (')
  const before = enc('q BI /W 4 /H 4 /CS /RGB /BPC 8 /F /AHx ID ')
  const after = enc(' EI Q /Im1 Do')
  // Real data rarely contains " EI " — but when /L gives the length the reader trusts it.
  const withLength = new Uint8Array([...enc('BI /W 1 /H 1 /CS /G /BPC 8 /L ' + data.length + ' ID '), ...data, ...enc(' EI /Im2 Do')])
  const list = ops(withLength)
  assert.deepEqual(list.map(([op]) => op), ['BI', 'Do'])
  assert.equal(nameOf(list[0][1][0].CS), 'G')
  assert.equal(nameOf(list[1][1][0]), 'Im2')
  const plain = new Uint8Array([...before, ...latin('\u0001\u0002ABC'), ...after])
  assert.deepEqual(ops(plain).map(([op]) => op), ['q', 'BI', 'Q', 'Do'])
})

test('a stream that ends early does not throw', () => {
  assert.doesNotThrow(() => ops('BT (unterminated Tj'))
  assert.doesNotThrow(() => ops('<</A [1 2'))
  assert.doesNotThrow(() => ops('BI /W 1 ID abc'))
  assert.deepEqual(ops(''), [])
})

test('scanning stops when asked and after the operator limit', () => {
  let seen = 0
  const r = scanContent(enc('q Q q Q q Q'), () => { seen++; return seen < 2 })
  assert.equal(seen, 2)
  assert.equal(r.complete, false)
  const limited = scanContent(enc('q Q q Q'), () => true, { maxOperators: 3 })
  assert.equal(limited.complete, false)
  assert.equal(limited.operators, 3)
})

test('resource names used by a page', () => {
  const { used, complete } = usedResourceNames(enc([
    'q /GS1 gs /CS0 cs 0.5 sc /DeviceRGB CS 1 0 0 SC /Pattern cs /P1 scn',
    'BT /F1 9 Tf (x) Tj /F2 10 Tf ET /Im0 Do /Sh1 sh',
    '/OC /L1 BDC EMC /Span <</MCID 0>> BDC EMC',
    'BI /CS /CS2 /W 1 /H 1 /BPC 8 ID \u0000 EI',
    'BI /CS [/I /CS3 1 <00ff00ff00ff>] /W 1 /H 1 /BPC 8 ID \u0000 EI Q',
  ].join('\n')))
  assert.equal(complete, true)
  assert.deepEqual([...used.Font], ['F1', 'F2'])
  assert.deepEqual([...used.XObject], ['Im0'])
  assert.deepEqual([...used.ExtGState], ['GS1'])
  assert.deepEqual([...used.ColorSpace].sort(), ['CS0', 'CS2', 'CS3'])
  assert.deepEqual([...used.Pattern], ['P1'])
  assert.deepEqual([...used.Shading], ['Sh1'])
  assert.deepEqual([...used.Properties], ['L1'])
})

test('a long stream is read in reasonable time', () => {
  const chunk = 'BT /F1 12 Tf 72 700 Td (Some text in a line) Tj ET 0 0 1 rg 10 10 100 100 re f\n'
  const big = enc(chunk.repeat(20000))
  const started = Date.now()
  let count = 0
  scanContent(big, () => { count++ })
  assert.equal(count, 20000 * 8)
  assert.ok(Date.now() - started < 4000)
})

test('a long run of stray delimiters in a damaged stream is skipped without overflowing the stack', () => {
  const damaged = enc(`q ${')'.repeat(300000)} ${'}{'.repeat(100000)} /F1 12 Tf Q`)
  const ops = []
  const result = scanContent(damaged, op => { ops.push(op) })
  assert.equal(result.complete, true)
  assert.deepEqual(ops, ['q', 'Tf', 'Q'])
  assert.deepEqual([...usedResourceNames(damaged).used.Font], ['F1'])
})
