import { test } from 'node:test'
import assert from 'node:assert/strict'
import { searchItems } from './dev-web-reference.js'
import { reference as statusRef } from './dev-web-http-status.js'
import { reference as mimeRef, MIME_TYPES, mimeForName, sniffMime } from './dev-web-mime.js'
import { reference as headerRef, headerInfo } from './dev-web-http-headers.js'
import { reference as gitRef } from './dev-web-git-commands.js'
import { reference as asciiRef, ASCII_ROWS, asciiRow, charName, exactCodes } from './dev-web-ascii.js'

const search = (ref, query, group = '') => searchItems(ref.items, query, { key: ref.key, title: ref.primary === ref.key ? ref.secondary || ref.primary : ref.primary, fields: ref.fields, group, exact: ref.exact })
const keys = (ref, query, group) => search(ref, query, group).map(item => item[ref.key])

test('every dataset is well formed, with unique keys and known groups', () => {
  for (const ref of [statusRef, mimeRef, headerRef, gitRef, asciiRef]) {
    assert.ok(ref.items.length > 20, ref.title)
    const seen = new Set()
    const groups = new Set(ref.groups.map(g => g.value))
    for (const item of ref.items) {
      assert.ok(item[ref.key] !== undefined && item[ref.key] !== '', `${ref.title}: key`)
      assert.ok(!seen.has(item[ref.key]), `${ref.title}: duplicate ${item[ref.key]}`)
      seen.add(item[ref.key])
      assert.ok(groups.has(item.group), `${ref.title}: group ${item.group}`)
      for (const field of ref.fields) assert.ok(field in item, `${ref.title}: ${field}`)
    }
    assert.ok(ref.note)
  }
})

test('search ranks exact keys first, then prefixes and words', () => {
  assert.deepEqual(keys(statusRef, '404'), ['404'])
  assert.deepEqual(keys(statusRef, '40').slice(0, 3), ['400', '401', '402'])
  assert.equal(keys(statusRef, 'not found')[0], '404')
  assert.ok(keys(statusRef, 'rate limit').includes('429'))
  assert.deepEqual(keys(statusRef, '', '1'), ['100', '101', '102', '103'])
  assert.deepEqual(keys(statusRef, 'teapot'), ['418'])
  assert.ok(keys(statusRef, 'redirect').includes('307'))
  assert.equal(search(statusRef, 'zzzz-nothing').length, 0)
  assert.equal(search(statusRef, '').length, statusRef.items.length)
})

test('HTTP status codes', () => {
  const codes = statusRef.items.map(i => Number(i.code))
  assert.deepEqual(codes, [...codes].sort((a, b) => a - b))
  for (const code of [100, 101, 200, 201, 204, 206, 301, 302, 303, 304, 307, 308, 400, 401, 403, 404, 405, 409, 410, 413, 415, 422, 429, 500, 502, 503, 504]) assert.ok(codes.includes(code), code)
  assert.equal(statusRef.items.find(i => i.code === '499').unofficial, true)
  assert.equal(statusRef.items.find(i => i.code === '404').unofficial, undefined)
})

test('MIME types: lookup by name and search by extension', () => {
  assert.equal(mimeForName('photo.JPG').type, 'image/jpeg')
  assert.equal(mimeForName('.webp').type, 'image/webp')
  assert.equal(mimeForName('archive.tar.gz').type, 'application/gzip')
  assert.equal(mimeForName('report.docx').type, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
  assert.equal(mimeForName('script.mjs').type, 'text/javascript')
  assert.equal(mimeForName('noextension'), null)
  assert.equal(mimeForName('file.unknownext'), null)
  assert.equal(keys(mimeRef, '.png')[0], 'image/png')
  assert.equal(keys(mimeRef, 'jpg')[0], 'image/jpeg')
  assert.equal(keys(mimeRef, '*.JPG')[0], 'image/jpeg', 'a wildcard with a capital extension')
  assert.equal(keys(mimeRef, 'application/json')[0], 'application/json')
  const extensions = MIME_TYPES.flatMap(t => t.extensions)
  assert.equal(new Set(extensions).size, extensions.length, 'each extension maps to one type')
  assert.equal(MIME_TYPES.find(t => t.type === 'video/x-matroska').unofficial, true)
  assert.equal(MIME_TYPES.find(t => t.type === 'image/png').unofficial, false)
})

test('MIME sniffing from the first bytes', () => {
  const bytes = (...parts) => {
    const out = []
    for (const p of parts) {
      if (typeof p === 'string') for (const ch of p) out.push(ch.charCodeAt(0))
      else out.push(...p)
    }
    return Uint8Array.from(out)
  }
  const at = (offset, ...parts) => {
    const tail = bytes(...parts)
    const b = new Uint8Array(offset + tail.length)
    b.set(tail, offset)
    return b
  }
  const cases = [
    [bytes([0x89], 'PNG\r\n', [0x1a, 0x0a, 0, 0]), 'image/png'],
    [bytes([0xff, 0xd8, 0xff, 0xe0]), 'image/jpeg'],
    [bytes('GIF89a'), 'image/gif'],
    [bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 '), 'image/webp'],
    [bytes('RIFF', [0, 0, 0, 0], 'WAVEfmt '), 'audio/wav'],
    [bytes('%PDF-1.7\n'), 'application/pdf'],
    [bytes([0x50, 0x4b, 3, 4], new Array(26).fill(0), 'mimetypeapplication/epub+zip'), 'application/epub+zip'],
    [bytes([0x50, 0x4b, 3, 4, 20, 0]), 'application/zip'],
    [bytes([0x1f, 0x8b, 8]), 'application/gzip'],
    [bytes([0, 0, 0, 0x20], 'ftypisom'), 'video/mp4'],
    [bytes([0, 0, 0, 0x18], 'ftypheic'), 'image/heic'],
    [bytes([0, 0, 0, 0x1c], 'ftypavif'), 'image/avif'],
    [bytes([0, 0, 0, 0x20], 'ftypM4A '), 'audio/mp4'],
    [bytes([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, 0x84], 'webm'), 'video/webm'],
    [bytes('ID3', [4, 0]), 'audio/mpeg'],
    [bytes([0xff, 0xfb, 0x90]), 'audio/mpeg'],
    [bytes('OggS'), 'audio/ogg'],
    [bytes('fLaC'), 'audio/flac'],
    [bytes('wOF2'), 'font/woff2'],
    [bytes([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]), 'application/wasm'],
    [bytes('MZ', [0x90, 0]), 'application/vnd.microsoft.portable-executable'],
    [at(257, 'ustar'), 'application/x-tar'],
    [bytes('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>'), 'image/svg+xml'],
    [bytes('<!DOCTYPE html><html>'), 'text/html'],
    [bytes('{"a": 1}'), 'application/json'],
    [bytes([0xef, 0xbb, 0xbf], 'hello'), 'text/plain'],
    [new TextEncoder().encode('Grüße, 世界'), 'text/plain'],
  ]
  for (const [input, type] of cases) assert.equal(sniffMime(input)?.type, type, type)
  assert.equal(sniffMime(bytes([0, 1, 2, 3, 0xfe, 0xff, 0x80])), null)
  assert.equal(sniffMime(new Uint8Array(0)), null)
})

test('HTTP headers', () => {
  assert.equal(headerInfo('content-type').name, 'Content-Type')
  assert.equal(headerInfo('COOKIE').forbidden, true)
  assert.equal(headerInfo('X-Unknown'), null)
  assert.equal(keys(headerRef, 'content-type')[0], 'content-type')
  assert.ok(keys(headerRef, 'cors').includes('access-control-allow-origin'))
  assert.ok(search(headerRef, '', 'request').every(h => h.group === 'request'))
})

test('git commands', () => {
  assert.ok(search(gitRef, 'undo commit').some(c => c.command === 'git reset --soft HEAD~1'))
  assert.equal(search(gitRef, 'rename branch')[0].command, 'git branch -m <new-name>')
  assert.ok(search(gitRef, 'stash').length >= 5)
  assert.ok(gitRef.items.every(c => c.command.startsWith('git ')))
})

test('ASCII table', () => {
  assert.equal(ASCII_ROWS.length, 256)
  assert.deepEqual(asciiRow(65), { code: 65, dec: '65', hex: '41', oct: '101', bin: '01000001', char: 'A', name: 'Latin capital letter A', html: '&#65;', escape: '', url: 'A', windows1252: '', group: 'printable' })
  assert.deepEqual([asciiRow(10).char, asciiRow(10).escape, asciiRow(10).name], ['LF', '\\n', 'Line feed (new line)'])
  assert.deepEqual([asciiRow(0).escape, asciiRow(27).escape, asciiRow(1).escape, asciiRow(127).escape], ['\\0', '\\e', '^A', '^?'])
  assert.equal(asciiRow(38).html, '&amp;')
  assert.equal(asciiRow(32).url, '%20')
  assert.equal(asciiRow(233).name, 'Latin small letter E with acute')
  assert.equal(asciiRow(233).html, '&eacute;')
  assert.equal(asciiRow(255).html, '&yuml;')
  assert.equal(asciiRow(199).name, 'Latin capital letter C with cedilla')
  assert.equal(asciiRow(160).char, 'NBSP')
  assert.equal(asciiRow(128).windows1252, '€')
  assert.equal(asciiRow(129).windows1252, '')
  assert.equal(asciiRow(150).windows1252, '–')
  assert.equal(charName(92), 'Backslash')
  for (const row of ASCII_ROWS) assert.ok(row.name && !row.name.includes('undefined'), String(row.code))
  assert.deepEqual(exactCodes('0x41'), ['65'])
  assert.deepEqual(exactCodes('41h'), ['65'])
  assert.deepEqual(exactCodes('%41'), ['65'], 'URL encoding')
  assert.deepEqual(exactCodes('€'), ['128'], 'Windows-1252 puts the euro sign at 128')
  assert.deepEqual(keys(asciiRef, '€')[0], '128')
  assert.deepEqual(keys(asciiRef, '%20')[0], '32')
  assert.ok(exactCodes('\\t').includes('9'))
  assert.ok(exactCodes('lf').includes('10'))
  assert.deepEqual(keys(asciiRef, 'A')[0], '65')
  assert.deepEqual(keys(asciiRef, '0x20')[0], '32')
  assert.ok(keys(asciiRef, 'tab').includes('9'))
  assert.deepEqual(keys(asciiRef, '', 'control').length, 33)
})
