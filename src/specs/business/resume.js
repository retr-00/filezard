// Résumé and cover letter data (DOM-free): starting state, helpers shared by the form
// and the PDF, sample content and JSON save/load.

export const RESUME_FORMAT = 'filezard.resume'
export const LETTER_FORMAT = 'filezard.cover-letter'
export const FILE_VERSION = 1

export const TEMPLATES = [
  { value: 'modern', label: 'Modern: sans-serif with coloured headings' },
  { value: 'classic', label: 'Classic: serif with a centred name' },
  { value: 'compact', label: 'Compact: smaller type to fit more on a page' },
]
export const DEFAULT_ACCENT = '#2b579a'
const PAGE_SIZE_NAMES = ['A4', 'Letter']

export const LIMITS = { experience: 30, education: 20, skills: 30, sections: 10, entries: 30 }

export const emptyExperience = () => ({ role: '', company: '', location: '', start: '', end: '', details: '' })
export const emptyEducation = () => ({ degree: '', school: '', location: '', start: '', end: '', details: '' })
export const emptySkill = () => ({ group: '', items: '' })
export const emptyEntry = () => ({ title: '', subtitle: '', date: '', details: '' })
export const emptySection = (title = '') => ({ title, entries: [emptyEntry()] })

/** Section titles offered when adding a section (any title can be typed). */
export const SECTION_SUGGESTIONS = ['Projects', 'Certifications', 'Languages', 'Awards', 'Volunteering', 'Publications', 'Interests']

const defaultStyle = (pageSize = 'A4') => ({ template: 'modern', accent: DEFAULT_ACCENT, pageSize, educationFirst: false })

export function newResume({ pageSize = 'A4' } = {}) {
  return {
    name: '', headline: '', email: '', phone: '', location: '', links: '',
    summary: '',
    experience: [emptyExperience()],
    education: [emptyEducation()],
    skills: [emptySkill()],
    sections: [],
    style: defaultStyle(pageSize),
  }
}

/** "8 December 2026" style date for the letter, in the reader's language where possible. */
export function letterDate(today = new Date(), locale = 'en-US') {
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: 'long', numberingSystem: 'latn' }).format(today)
  } catch {
    return today.toISOString().slice(0, 10)
  }
}

export function newLetter({ today = new Date(), locale = 'en-US', pageSize = 'A4' } = {}) {
  return {
    name: '', headline: '', email: '', phone: '', location: '', links: '',
    date: letterDate(today, locale),
    recipientName: '', recipientTitle: '', company: '', address: '',
    subject: '',
    salutation: 'Dear Hiring Manager,',
    body: '',
    closing: 'Kind regards,',
    signature: '',
    style: defaultStyle(pageSize),
  }
}

// ── Helpers shared by the form and the PDF ──────────────────────────────────────

const clean = value => String(value ?? '').trim()

/** Contact details in display order: email, phone, location, then one link per line. */
export function contactParts(person) {
  return [person.email, person.phone, person.location, ...String(person.links ?? '').split('\n')].map(clean).filter(Boolean)
}

/** "Jan 2022 – Present", "2019", or "" from free-text start and end. */
export function dateRange(start, end) {
  const a = clean(start)
  const b = clean(end)
  if (a && b) return `${a} – ${b}`
  return a || b
}

const MARKER = /^\s*(?:[-*•‣◦⁃–—]|\d+[.)])\s+/

/**
 * Lines of a details box. With bullets 'all' every line is a bullet point (list markers
 * are removed); with 'marked' only lines that start with "-", "*", "•" or "1." are.
 * Returns [{ text, bullet }], without blank lines.
 */
export function detailLines(text, bullets = 'marked') {
  return String(text ?? '').split('\n').map(line => line.trimEnd()).filter(line => line.trim()).map(line => {
    const marked = MARKER.test(line)
    return { text: line.replace(MARKER, '').trim(), bullet: bullets === 'all' || marked }
  })
}

/** Paragraphs of a letter: blocks separated by blank lines (single line breaks are kept inside). */
export function paragraphs(text) {
  return String(text ?? '').replace(/\r\n?/g, '\n').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean)
}

const hasText = obj => Object.values(obj).some(v => typeof v === 'string' && v.trim())

/** The résumé sections that have content, in the order they print. */
export function resumeSections(resume) {
  const list = []
  if (clean(resume.summary)) list.push({ kind: 'summary', title: 'Summary' })
  const experience = (resume.experience || []).filter(hasText)
  const education = (resume.education || []).filter(hasText)
  const work = experience.length ? { kind: 'experience', title: 'Experience', items: experience } : null
  const study = education.length ? { kind: 'education', title: 'Education', items: education } : null
  if (resume.style?.educationFirst) list.push(study, work)
  else list.push(work, study)
  const skills = (resume.skills || []).filter(s => clean(s.items))
  if (skills.length) list.push({ kind: 'skills', title: 'Skills', items: skills })
  for (const section of resume.sections || []) {
    const entries = (section.entries || []).filter(hasText)
    if (clean(section.title) || entries.length) list.push({ kind: 'custom', title: clean(section.title) || 'More', items: entries })
  }
  return list.filter(Boolean)
}

/** A file name such as "Jordan-Lee-resume.pdf". */
export function personFileName(name, suffix, extension = 'pdf') {
  const slug = clean(name).replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60)
  return `${slug ? `${slug}-` : ''}${suffix}.${extension}`
}

// ── Save and load ───────────────────────────────────────────────────────────────

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const text = (value, max) => (typeof value === 'string' ? value.slice(0, max) : typeof value === 'number' && Number.isFinite(value) ? String(value).slice(0, max) : '')
const pick = (raw, template, max) => {
  const out = {}
  for (const key of Object.keys(template)) out[key] = text(isObject(raw) ? raw[key] : undefined, max[key] ?? 300)
  return out
}
const list = (raw, limit, make) => (Array.isArray(raw) ? raw.slice(0, limit).map(make) : null)

function normalizeStyle(raw, fallback) {
  const s = isObject(raw) ? raw : {}
  return {
    template: TEMPLATES.some(t => t.value === s.template) ? s.template : fallback.template,
    accent: typeof s.accent === 'string' && /^#[0-9a-f]{6}$/i.test(s.accent) ? s.accent : fallback.accent,
    pageSize: PAGE_SIZE_NAMES.includes(s.pageSize) ? s.pageSize : fallback.pageSize,
    educationFirst: s.educationFirst === true,
  }
}

const CONTACT_MAX = { name: 120, headline: 160, email: 160, phone: 60, location: 120, links: 600 }

function normalizeContact(raw) {
  return pick(raw, { name: '', headline: '', email: '', phone: '', location: '', links: '' }, CONTACT_MAX)
}

/** A clean résumé from parsed JSON: known fields only, text capped, lists limited. */
export function normalizeResume(raw) {
  const base = newResume()
  const r = isObject(raw) ? raw : {}
  const details = { details: 3000 }
  return {
    ...normalizeContact(r),
    summary: text(r.summary, 3000),
    experience: list(r.experience, LIMITS.experience, e => pick(e, emptyExperience(), { role: 160, company: 160, location: 120, start: 40, end: 40, ...details })) || base.experience,
    education: list(r.education, LIMITS.education, e => pick(e, emptyEducation(), { degree: 160, school: 160, location: 120, start: 40, end: 40, ...details })) || base.education,
    skills: list(r.skills, LIMITS.skills, s => pick(s, emptySkill(), { group: 80, items: 1000 })) || base.skills,
    sections: list(r.sections, LIMITS.sections, s => ({
      title: text(isObject(s) ? s.title : '', 80),
      entries: list(isObject(s) ? s.entries : null, LIMITS.entries, e => pick(e, emptyEntry(), { title: 160, subtitle: 160, date: 60, ...details })) || [emptyEntry()],
    })) || [],
    style: normalizeStyle(r.style, base.style),
  }
}

/** A clean cover letter from parsed JSON. */
export function normalizeLetter(raw, options) {
  const base = newLetter(options)
  const r = isObject(raw) ? raw : {}
  return {
    ...normalizeContact(r),
    ...pick(r, { date: '', recipientName: '', recipientTitle: '', company: '', address: '', subject: '', salutation: '', body: '', closing: '', signature: '' },
      { date: 60, recipientName: 120, recipientTitle: 120, company: 160, address: 600, subject: 200, salutation: 120, body: 12000, closing: 80, signature: 120 }),
    style: normalizeStyle(r.style, base.style),
  }
}

export function resumeToJson(resume, { now = new Date() } = {}) {
  return JSON.stringify({ format: RESUME_FORMAT, version: FILE_VERSION, savedAt: now.toISOString(), resume }, null, 2)
}

export function letterToJson(letter, { now = new Date() } = {}) {
  return JSON.stringify({ format: LETTER_FORMAT, version: FILE_VERSION, savedAt: now.toISOString(), letter }, null, 2)
}

function parse(json) {
  try {
    const data = JSON.parse(json)
    if (!isObject(data)) return { error: 'This file does not hold a saved résumé or letter.' }
    if (typeof data.version === 'number' && data.version > FILE_VERSION) return { error: 'This file was saved by a newer version of the tool and cannot be read here.' }
    return { data }
  } catch {
    return { error: 'This file is not valid JSON, so it could not be loaded.' }
  }
}

/** Reads a saved résumé. Returns { resume } or { error }. */
export function resumeFromJson(json) {
  const { data, error } = parse(json)
  if (error) return { error }
  if (data.format !== RESUME_FORMAT || !isObject(data.resume)) {
    return { error: data.format === LETTER_FORMAT ? 'This is a saved cover letter. Open it in the Cover Letter tool.' : 'This is not a résumé saved by this tool. Choose a .json file you saved here.' }
  }
  return { resume: normalizeResume(data.resume) }
}

/**
 * Reads a saved cover letter, or takes the contact details and design from a saved
 * résumé so the letter matches it. Returns { letter, note } or { error }.
 */
export function letterFromJson(json, current, options) {
  const { data, error } = parse(json)
  if (error) return { error }
  if (data.format === LETTER_FORMAT && isObject(data.letter)) return { letter: normalizeLetter(data.letter, options), note: '' }
  if (data.format === RESUME_FORMAT && isObject(data.resume)) {
    const resume = normalizeResume(data.resume)
    const contact = normalizeContact(resume)
    return { letter: { ...current, ...contact, style: { ...resume.style } }, note: 'Your name, contact details and design were copied from the résumé file. The rest of the letter is unchanged.' }
  }
  return { error: 'This is not a cover letter or résumé saved by these tools. Choose a .json file you saved here.' }
}

// ── Sample content (a fictional person; .example addresses never resolve) ──────

export function exampleResume(options) {
  return {
    ...newResume(options),
    name: 'Jordan Lee',
    headline: 'Data Analyst',
    email: 'jordan.lee@mail.example',
    phone: '+1 555 0142',
    location: 'Portland, OR',
    links: 'linkedin.example/in/jordanlee\ngithub.example/jlee-data',
    summary: 'Analyst with four years of experience turning retail sales data into decisions. I build dashboards people actually use, automate the reports nobody wants to write by hand, and explain the numbers to people who do not live in spreadsheets.',
    experience: [
      {
        role: 'Data Analyst', company: 'Cedar & Vine Outfitters', location: 'Portland, OR', start: 'Mar 2022', end: 'Present',
        details: 'Built weekly sales dashboards in Tableau used by 40 store managers\nAutomated the monthly inventory report with SQL and Python, saving about 12 hours a month\nRan A/B tests on email campaigns that lifted repeat orders by 6%\nTrained six colleagues to write their own SQL queries',
      },
      {
        role: 'Junior Analyst', company: 'Northside Grocers', location: 'Seattle, WA', start: 'Jun 2020', end: 'Feb 2022',
        details: 'Cleaned and joined point-of-sale data from three systems into one weekly table\nForecast seasonal demand for 300 products with a model reviewed each quarter',
      },
    ],
    education: [
      { degree: 'BSc Statistics', school: 'University of Washington', location: 'Seattle, WA', start: '2016', end: '2020', details: 'Dean’s list, 2018 and 2019' },
    ],
    skills: [
      { group: 'Analysis', items: 'SQL, Python (pandas), Excel, statistics, A/B testing' },
      { group: 'Tools', items: 'Tableau, dbt, Git, Google Sheets' },
      { group: 'Languages', items: 'English (native), Spanish (conversational)' },
    ],
    sections: [
      {
        title: 'Projects',
        entries: [
          { title: 'Open city bike data', subtitle: 'Personal project', date: '2023', details: '- Mapped 2 million rides to show where new docks were needed\n- Wrote up the method in a public notebook' },
        ],
      },
      { title: 'Certifications', entries: [{ title: 'Tableau Desktop Specialist', subtitle: '', date: '2022', details: '' }] },
    ],
  }
}

export function exampleLetter(options) {
  return {
    ...newLetter(options),
    name: 'Jordan Lee',
    headline: 'Data Analyst',
    email: 'jordan.lee@mail.example',
    phone: '+1 555 0142',
    location: 'Portland, OR',
    links: 'linkedin.example/in/jordanlee',
    recipientName: 'Priya Natarajan',
    recipientTitle: 'Head of Insights',
    company: 'Harbor Street Markets',
    address: '200 Harbor Street\nPortland, OR 97204',
    subject: 'Application for Data Analyst, Retail Insights',
    salutation: 'Dear Ms Natarajan,',
    body: [
      'I am writing to apply for the Data Analyst role in your Retail Insights team. For the past four years I have turned store and sales data into dashboards and reports that managers rely on every week, and I would like to bring that work to Harbor Street Markets.',
      'At Cedar & Vine Outfitters I built the Tableau dashboards that 40 store managers use to plan their week, and I automated our monthly inventory report with SQL and Python, which saves the team about 12 hours a month. I also ran A/B tests on our email campaigns and presented the results to people outside the data team, which taught me to lead with the decision rather than the method.',
      'Your posting mentions Power BI and Snowflake. I have not used them at work yet, but I learned Tableau and dbt on the job and I am confident I can be productive quickly.',
      'Thank you for considering my application. I would welcome the chance to talk about how I could help your team.',
    ].join('\n\n'),
    closing: 'Kind regards,',
  }
}
