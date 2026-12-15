import { test } from 'node:test'
import assert from 'node:assert/strict'
import { specValues } from '../util.js'
import * as info from './pdf-convert-info.js'
import { pdfToText, pdfWordCounter } from './pdf-convert-text.js'
import { removePdfMetadata } from './pdf-convert-metadata.js'
import { buildRedactedPdf } from './pdf-convert-redact.js'
import { readPdfLayout } from './pdf-convert-html.js'
import { plainMessage, PdfReadError } from './pdf-convert-engines.js'
import { useNodeEngines, richPdf, fileOf } from './pdf-convert-fixtures.js'

useNodeEngines()

const latin = s => Uint8Array.from(Array.from(s, c => c.charCodeAt(0)))
const rich = await richPdf()
const BROKEN = {
  'header and junk': latin(`%PDF-1.7\n${'\u0001garbage)(<<>>[]/ '.repeat(200)}`),
  'cut off half way': rich.slice(0, Math.floor(rich.length / 2)),
  'objects but no catalog': latin('%PDF-1.4\n1 0 obj\n<< /Type /Font /Subtype /Type1 >>\nendobj\ntrailer\n<< /Size 2 >>\n%%EOF\n'),
  'empty': new Uint8Array(),
  'not a pdf': new TextEncoder().encode('Hello, I am a text file.'),
}

// Words that only appear in a program's own error messages.
const TECHNICAL = /undefined|null|cannot read|is not a function|instance of|expected|typeerror|referenceerror|of undefined|nan\b|stack|\bat \w+ \(/i

function assertPlain(result, where) {
  assert.ok(result && typeof result === 'object', `${where}: returns an object`)
  if (result.error !== undefined) {
    assert.equal(typeof result.error, 'string', `${where}: error is text`)
    assert.ok(!TECHNICAL.test(result.error), `${where}: "${result.error}" reads like a program error`)
  }
}

const SPECS = {
  pdfInspector: info.pdfInspector,
  pdfVersionChecker: info.pdfVersionChecker,
  pdfFontChecker: info.pdfFontChecker,
  pdfPageSize: info.pdfPageSize,
  pdfPageCounter: info.pdfPageCounter,
  pdfColorSpace: info.pdfColorSpace,
  pdfAttachments: info.pdfAttachments,
  pdfStructure: info.pdfStructure,
  pdfSizeAnalyzer: info.pdfSizeAnalyzer,
  pdfToText,
  pdfWordCounter,
  removePdfMetadata,
}

test('only our own messages are shown as they are', () => {
  assert.equal(plainMessage(new PdfReadError('Plain words.'), 'Fallback.'), 'Plain words.')
  assert.equal(plainMessage(new TypeError("Cannot read properties of undefined (reading 'Pages')"), 'Fallback.'), 'Fallback.')
  assert.equal(plainMessage(Object.assign(new Error('Too different.'), { name: 'TooDifferentError' }), 'Fallback.'), 'Too different.')
  assert.equal(plainMessage(null, 'Fallback.'), 'Fallback.')
  assert.equal(plainMessage(new PdfReadError(''), 'Fallback.'), 'Fallback.')
})

for (const [label, bytes] of Object.entries(BROKEN)) {
  test(`a damaged file (${label}) gets plain words from every tool`, async () => {
    for (const [name, spec] of Object.entries(SPECS)) {
      const extra = name === 'pdfStructure' ? [{}, { view: 'types' }, { view: 'object', object: '1' }] : [{}]
      for (const overrides of extra) {
        const result = await spec.run([fileOf(bytes, 'broken.pdf')], specValues(spec, overrides), { progress: () => {} })
        assertPlain(result, `${name} ${JSON.stringify(overrides)} on ${label}`)
      }
    }
    for (const run of [
      () => buildRedactedPdf(bytes, { pages: [0], rasterize: async () => { throw new Error('not reached') } }),
      () => readPdfLayout(bytes),
    ]) {
      try {
        await run()
      } catch (error) {
        assert.ok(error?.name === 'PdfReadError' || plainMessage(error, '') === '', `${label}: ${error?.name} ${error?.message}`)
        if (error?.name === 'PdfReadError') assert.ok(!TECHNICAL.test(error.message), error.message)
      }
    }
  })
}

test('files over the size limit are refused with a plain message', async () => {
  const { loadPdf, MAX_READ_BYTES } = await import('./pdf-convert-pdf.js')
  // A fake large file: only its length matters before anything is read.
  const big = new Uint8Array(MAX_READ_BYTES + 1)
  big.set(latin('%PDF-1.7\n'))
  await assert.rejects(loadPdf(big), error => error.name === 'PdfReadError' && /larger than 400 MB/.test(error.message))
  const { removeMetadata } = await import('./pdf-convert-metadata.js')
  await assert.rejects(removeMetadata(big), /larger than 400 MB/)
})
