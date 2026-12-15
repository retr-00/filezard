import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument } from 'pdf-lib'
import { buildResumePdf, buildLetterPdf } from './resume-pdf.js'
import { exampleResume, exampleLetter, newResume, newLetter, TEMPLATES } from './resume.js'

const NOW = new Date(Date.UTC(2026, 11, 8, 12))
const TODAY = new Date(2026, 11, 8)

async function pageTexts(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0, isEvalSupported: false }).promise
  const pages = []
  for (let i = 1; i <= doc.numPages; i++) {
    const content = await (await doc.getPage(i)).getTextContent()
    pages.push(content.items.map(item => item.str).join(' ').replace(/\s+/g, ' '))
  }
  await doc.destroy()
  return pages
}

test('the example résumé prints every section in order on one page', async () => {
  const out = await buildResumePdf(exampleResume(), { now: NOW })
  assert.equal(out.pageCount, 1)
  assert.deepEqual(out.replaced, [])
  const [text] = await pageTexts(out.bytes)
  const order = ['Jordan Lee', 'Data Analyst', 'jordan.lee@mail.example', 'SUMMARY', 'EXPERIENCE', 'Data Analyst', 'Mar 2022 – Present',
    'Cedar & Vine Outfitters, Portland, OR', 'Built weekly sales dashboards', 'EDUCATION', 'BSc Statistics', '2016 – 2020', 'SKILLS', 'Analysis',
    'SQL, Python (pandas)', 'PROJECTS', 'Open city bike data', '2023', 'CERTIFICATIONS']
  let at = -1
  for (const part of order) {
    const next = text.indexOf(part, at + 1)
    assert.ok(next > at, `"${part}" should come after the previous part in: ${text}`)
    at = next
  }
  assert.ok(text.includes('•'), 'bullet points')
  const pdf = await PDFDocument.load(out.bytes)
  assert.equal(pdf.getTitle(), 'Jordan Lee – Résumé')
})

test('every template builds; education can come first', async () => {
  for (const { value } of TEMPLATES) {
    const resume = exampleResume()
    resume.style = { ...resume.style, template: value, educationFirst: true, pageSize: 'Letter' }
    const out = await buildResumePdf(resume, { now: NOW })
    const [text] = await pageTexts(out.bytes)
    assert.ok(text.indexOf('EDUCATION') < text.indexOf('EXPERIENCE'), value)
    const pdf = await PDFDocument.load(out.bytes)
    assert.deepEqual(pdf.getPage(0).getSize(), { width: 612, height: 792 })
  }
})

test('a long résumé flows onto more pages with page numbers', async () => {
  const resume = exampleResume()
  resume.experience = Array.from({ length: 14 }, (_, i) => ({ role: `Role ${i + 1}`, company: 'Company', location: 'City', start: '2010', end: '2011', details: 'Did a thing that mattered a lot\nDid another thing\nAnd one more thing worth a bullet' }))
  const out = await buildResumePdf(resume, { now: NOW })
  assert.ok(out.pageCount >= 2)
  const pages = await pageTexts(out.bytes)
  pages.forEach((text, i) => assert.ok(text.includes(`Jordan Lee · Page ${i + 1} of ${pages.length}`), text))
  assert.ok(pages.join(' ').includes('Role 14'))
})

test('an empty résumé still builds and says so', async () => {
  const out = await buildResumePdf(newResume(), { now: NOW })
  assert.equal(out.pageCount, 1)
  assert.match(out.warnings[0], /empty/)
})

test('characters the fonts lack are reported', async () => {
  const resume = { ...exampleResume(), name: 'Zoë Kowalczyk-Wiśniewska', headline: 'Аналитик' }
  const out = await buildResumePdf(resume, { now: NOW })
  assert.deepEqual(out.replaced.sort(), ['ś', 'А', 'а', 'и', 'к', 'л', 'н', 'т'].sort())
  const [text] = await pageTexts(out.bytes)
  assert.ok(text.includes('Zoë Kowalczyk-Wisniewska'))
})

test('the example cover letter prints in letter order', async () => {
  const out = await buildLetterPdf(exampleLetter({ today: TODAY }), { now: NOW })
  assert.equal(out.pageCount, 1)
  assert.deepEqual(out.warnings, [])
  const [text] = await pageTexts(out.bytes)
  const order = ['Jordan Lee', 'December 8, 2026', 'Priya Natarajan', 'Head of Insights', 'Harbor Street Markets', '200 Harbor Street',
    'Application for Data Analyst, Retail Insights', 'Dear Ms Natarajan,', 'I am writing to apply', 'Thank you for considering', 'Kind regards,', 'Jordan Lee']
  let at = -1
  for (const part of order) {
    const next = text.indexOf(part, at + 1)
    assert.ok(next > at, `"${part}" out of order in: ${text}`)
    at = next
  }
})

test('an empty letter builds with a reminder; the signature falls back to the name', async () => {
  const empty = await buildLetterPdf(newLetter({ today: TODAY }), { now: NOW })
  assert.match(empty.warnings[0], /no body text/)
  const named = await buildLetterPdf({ ...newLetter({ today: TODAY }), name: 'Sam Rivera', body: 'Hello.' }, { now: NOW })
  const [text] = await pageTexts(named.bytes)
  assert.ok(text.trim().endsWith('Sam Rivera'))
})
