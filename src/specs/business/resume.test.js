import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  newResume, newLetter, contactParts, dateRange, detailLines, paragraphs, resumeSections, personFileName,
  normalizeResume, normalizeLetter, resumeToJson, resumeFromJson, letterToJson, letterFromJson,
  exampleResume, exampleLetter, letterDate, LIMITS, emptyExperience,
} from './resume.js'

const TODAY = new Date(2026, 11, 8)

test('contact details, date ranges and detail lines', () => {
  assert.deepEqual(contactParts({ email: ' a@b.example ', phone: '', location: 'Lisbon', links: 'site.example\n\n  git.example/me ' }), ['a@b.example', 'Lisbon', 'site.example', 'git.example/me'])
  assert.equal(dateRange('Jan 2022', 'Present'), 'Jan 2022 – Present')
  assert.equal(dateRange('2019', ''), '2019')
  assert.equal(dateRange('', '2020'), '2020')
  assert.equal(dateRange(' ', undefined), '')
  assert.deepEqual(detailLines('Led a team\n- Cut costs\n\n• Shipped v2\n1. First', 'marked'), [
    { text: 'Led a team', bullet: false }, { text: 'Cut costs', bullet: true }, { text: 'Shipped v2', bullet: true }, { text: 'First', bullet: true },
  ])
  assert.deepEqual(detailLines('Led a team\n* Cut costs', 'all').map(l => l.bullet), [true, true])
  assert.deepEqual(detailLines('-5% churn', 'all'), [{ text: '-5% churn', bullet: true }], 'a minus sign without a space is text')
  assert.deepEqual(paragraphs('One\nstill one\n\n\nTwo\r\n\r\nThree'), ['One\nstill one', 'Two', 'Three'])
  assert.deepEqual(paragraphs('   '), [])
})

test('sections print in order and empty ones are skipped', () => {
  assert.deepEqual(resumeSections(newResume()).map(s => s.kind), [])
  const r = exampleResume()
  assert.deepEqual(resumeSections(r).map(s => s.title), ['Summary', 'Experience', 'Education', 'Skills', 'Projects', 'Certifications'])
  r.style.educationFirst = true
  assert.deepEqual(resumeSections(r).map(s => s.title).slice(1, 3), ['Education', 'Experience'])
  r.experience.push(emptyExperience())
  assert.equal(resumeSections(r).find(s => s.kind === 'experience').items.length, 2, 'blank entries are left out')
})

test('file names', () => {
  assert.equal(personFileName('Jordan Lee', 'resume'), 'Jordan-Lee-resume.pdf')
  assert.equal(personFileName('  José  Núñez ', 'cover-letter', 'json'), 'José-Núñez-cover-letter.json')
  assert.equal(personFileName('', 'resume'), 'resume.pdf')
})

test('letter date and starting letter', () => {
  assert.equal(letterDate(TODAY, 'en-US'), 'December 8, 2026')
  assert.equal(letterDate(TODAY, 'en-GB'), '8 December 2026')
  const letter = newLetter({ today: TODAY, locale: 'en-GB', pageSize: 'A4' })
  assert.equal(letter.date, '8 December 2026')
  assert.equal(letter.salutation, 'Dear Hiring Manager,')
})

test('résumé JSON round-trip and rejection of other files', () => {
  const resume = exampleResume()
  assert.deepEqual(resumeFromJson(resumeToJson(resume)).resume, resume)
  assert.match(resumeFromJson('not json').error, /not valid JSON/)
  assert.match(resumeFromJson('{"format":"other"}').error, /not a résumé/)
  assert.match(resumeFromJson(letterToJson(exampleLetter())).error, /Cover Letter tool/)
  assert.match(resumeFromJson('{"format":"filezard.resume","version":7,"resume":{}}').error, /newer version/)
})

test('normalizeResume keeps known fields, caps lengths and list sizes', () => {
  const raw = {
    name: 'N'.repeat(500), email: ['x'], links: 12,
    experience: Array.from({ length: 50 }, () => ({ role: 'R', details: 'd'.repeat(9000), extra: 'drop me' })),
    skills: 'SQL',
    sections: [{ title: 'Projects', entries: 'oops' }, null],
    style: { template: 'fancy', accent: 'blue', pageSize: 'Letter', educationFirst: 'yes' },
    __proto__: { polluted: true },
  }
  const r = normalizeResume(raw)
  assert.equal(r.name.length, 120)
  assert.equal(r.email, '')
  assert.equal(r.links, '12')
  assert.equal(r.experience.length, LIMITS.experience)
  assert.equal(r.experience[0].details.length, 3000)
  assert.equal(r.experience[0].extra, undefined)
  assert.deepEqual(r.skills, newResume().skills)
  assert.equal(r.sections.length, 2)
  assert.deepEqual(r.sections[0].entries, [{ title: '', subtitle: '', date: '', details: '' }])
  assert.equal(r.sections[1].title, '')
  assert.deepEqual(r.style, { template: 'modern', accent: '#2b579a', pageSize: 'Letter', educationFirst: false })
  assert.equal({}.polluted, undefined)
  assert.deepEqual(normalizeResume(null), newResume())
})

test('cover letter JSON, and contact details taken from a résumé file', () => {
  const letter = exampleLetter({ today: TODAY })
  const back = letterFromJson(letterToJson(letter), newLetter(), { today: TODAY })
  assert.deepEqual(back.letter, letter)
  assert.equal(back.note, '')
  const resume = { ...exampleResume(), style: { template: 'classic', accent: '#0f766e', pageSize: 'Letter', educationFirst: false } }
  const current = { ...newLetter({ today: TODAY }), body: 'My draft' }
  const merged = letterFromJson(resumeToJson(resume), current, { today: TODAY })
  assert.match(merged.note, /copied from the résumé/)
  assert.equal(merged.letter.name, 'Jordan Lee')
  assert.equal(merged.letter.email, 'jordan.lee@mail.example')
  assert.equal(merged.letter.body, 'My draft', 'the letter text is kept')
  assert.equal(merged.letter.style.template, 'classic')
  assert.match(letterFromJson('{"format":"filezard.business-document","document":{}}', current).error, /not a cover letter or résumé/)
  const capped = normalizeLetter({ body: 'b'.repeat(20000), salutation: { x: 1 } })
  assert.equal(capped.body.length, 12000)
  assert.equal(capped.salutation, '')
})
