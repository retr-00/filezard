import { test } from 'node:test'
import assert from 'node:assert/strict'
import { convertServer, serverName, pdfToWordEntry } from './pdf-pages-convert-server.js'

test('the conversion server address: none, local, remote, unusable', () => {
  for (const value of [undefined, null, '', '   ']) assert.equal(convertServer(value), null)
  assert.deepEqual(convertServer('http://localhost:8000/'), { url: 'http://localhost:8000', host: 'localhost:8000', local: true })
  assert.deepEqual(convertServer('http://127.0.0.1:9000'), { url: 'http://127.0.0.1:9000', host: '127.0.0.1:9000', local: true })
  assert.deepEqual(convertServer('http://[::1]:8000'), { url: 'http://[::1]:8000', host: '[::1]:8000', local: true })
  assert.deepEqual(convertServer('https://convert.example.com/api//'), { url: 'https://convert.example.com/api', host: 'convert.example.com', local: false })
  assert.equal(convertServer('https://localhost.example.com').local, false, 'only real loopback names count as this computer')
  for (const bad of ['not a url', 'ftp://files.example.com', 'javascript:alert(1)', 'file:///tmp/x']) assert.equal(convertServer(bad), null, bad)
  assert.equal(serverName(convertServer('http://localhost:8000')), 'localhost:8000 (on this computer)')
  assert.equal(serverName(convertServer('https://convert.example.com')), 'convert.example.com')
})

test('PDF to Word claims local-only only when no server is configured', () => {
  const local = pdfToWordEntry('')
  assert.equal(local.privacy, 'local')
  assert.ok(local.guide.features.includes('Private, in-browser conversion'))
  const remote = pdfToWordEntry('https://convert.example.com')
  assert.equal(remote.privacy, 'network')
  assert.ok(remote.desc.length <= 140)
  assert.ok(remote.guide.features.includes('Server mode uploads to convert.example.com'))
  assert.ok(!remote.guide.features.some(f => /in-browser conversion/i.test(f)), 'no blanket local-only claim')
  assert.match(remote.guide.steps.join(' '), /uploads the PDF to convert\.example\.com/)
  assert.equal(pdfToWordEntry('http://localhost:8000').privacy, 'network', 'a local server is still an upload from the page')
  assert.match(pdfToWordEntry('http://localhost:8000').guide.steps[1], /localhost:8000 \(on this computer\)/)
})
