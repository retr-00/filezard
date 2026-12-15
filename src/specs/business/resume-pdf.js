// PDF layout for the résumé and the cover letter (pdf-lib, DOM-free).
// One column of real text, so applicant tracking systems and screen readers can read it.
import { PDFDocument } from 'pdf-lib'
import { contactParts, dateRange, detailLines, paragraphs, resumeSections } from './resume.js'
import { PAGE_SIZES, embedFonts, createKit, Flow, accentColors, INK, MUTED, RULE, clampLines } from './pdf-kit.js'

/** Type sizes and spacing of each template. */
const STYLES = {
  modern: { family: 'helvetica', center: false, margin: 50, name: 24, headline: 12, base: 10, heading: 10.5, accentHeadings: true, gap: 1 },
  classic: { family: 'times', center: true, margin: 56, name: 24, headline: 12.5, base: 11, heading: 11.5, accentHeadings: false, gap: 1 },
  compact: { family: 'helvetica', center: false, margin: 40, name: 20, headline: 10.5, base: 9, heading: 9.5, accentHeadings: true, gap: 0.8 },
}

const styleOf = template => STYLES[template] || STYLES.modern

async function setup(person, kind, now) {
  const s = styleOf(person.style?.template)
  const pdf = await PDFDocument.create()
  const name = String(person.name || '').trim()
  pdf.setTitle(name ? `${name} – ${kind}` : kind)
  if (name) pdf.setAuthor(name)
  pdf.setSubject(kind)
  pdf.setCreator('Filezard')
  pdf.setProducer('Filezard (pdf-lib)')
  pdf.setCreationDate(now)
  pdf.setModificationDate(now)
  const fonts = await embedFonts(pdf, s.family)
  const kit = createKit(fonts)
  const colors = accentColors(person.style?.accent)
  const flow = new Flow(pdf, { size: PAGE_SIZES[person.style?.pageSize] || PAGE_SIZES.A4, margin: s.margin, top: s.margin - 6, bottom: s.margin + 6 })
  return { s, pdf, fonts, kit, colors, flow }
}

/** Draws wrapped lines, moving to a new page between lines when needed. */
function lines(ctx, list, { x, size, font, color = INK, lineHeight, align = 'left', width }) {
  const { flow, kit } = ctx
  for (const line of list) {
    flow.ensure(lineHeight)
    if (line) {
      const at = align === 'center' ? x + width / 2 : align === 'right' ? x + width : x
      kit.draw(flow.page, line, { x: at, y: flow.y - size * 0.82, size, font, color, align })
    }
    flow.y -= lineHeight
  }
}

/** Name, headline and contact line, shared by the résumé and the letter. */
function header(ctx, person) {
  const { s, flow, kit, fonts, colors } = ctx
  const align = s.center ? 'center' : 'left'
  const at = { x: flow.left, width: flow.width, align }
  const name = String(person.name || '').trim() || 'Your Name'
  lines(ctx, clampLines(kit.wrap(name, flow.width, s.name, fonts.bold), 2).lines, { ...at, size: s.name, font: fonts.bold, lineHeight: s.name * 1.18 })
  const headline = String(person.headline || '').trim()
  if (headline) {
    flow.y -= 1
    lines(ctx, kit.wrap(headline, flow.width, s.headline), { ...at, size: s.headline, color: s.accentHeadings ? colors.accent : MUTED, lineHeight: s.headline * 1.35 })
  }
  const contact = contactParts(person)
  if (contact.length) {
    flow.y -= 3
    const size = s.base - 0.5
    lines(ctx, kit.wrap(contact.join('  ·  '), flow.width, size), { ...at, size, color: MUTED, lineHeight: size * 1.4 })
  }
  flow.y -= 7
  flow.page.drawLine({ start: { x: flow.left, y: flow.y }, end: { x: flow.right, y: flow.y }, thickness: 1, color: s.accentHeadings ? colors.accent : INK })
  flow.y -= 12 * s.gap
}

function footer(ctx, person) {
  const { pdf, kit, s } = ctx
  const pages = pdf.getPages()
  if (pages.length < 2) return
  const name = String(person.name || '').trim()
  pages.forEach((page, i) => {
    const label = `${name ? `${name}  ·  ` : ''}Page ${i + 1} of ${pages.length}`
    kit.draw(page, label, { x: page.getWidth() - s.margin, y: s.margin / 2, size: 8, color: MUTED, align: 'right' })
  })
}

function sectionHeading(ctx, title, firstBlockHeight) {
  const { s, flow, kit, fonts, colors } = ctx
  const size = s.heading
  flow.y -= 6 * s.gap
  flow.ensure(size * 1.6 + 6 + firstBlockHeight)
  kit.draw(flow.page, title.toUpperCase(), { x: flow.left, y: flow.y - size * 0.82, size, font: fonts.bold, color: s.accentHeadings ? colors.accent : INK })
  flow.y -= size * 1.35
  flow.page.drawLine({ start: { x: flow.left, y: flow.y }, end: { x: flow.right, y: flow.y }, thickness: 0.6, color: RULE })
  flow.y -= 6 * s.gap
}

/** Detail lines with hanging bullets. */
function details(ctx, list, { x, width }) {
  const { s, kit } = ctx
  const size = s.base
  const lh = size * 1.38
  for (const item of list) {
    if (item.bullet) {
      const wrapped = kit.wrap(item.text, width - 12, size)
      ctx.flow.ensure(lh)
      kit.draw(ctx.flow.page, '•', { x: x + 2, y: ctx.flow.y - size * 0.82, size, color: INK })
      lines(ctx, wrapped, { x: x + 12, size, lineHeight: lh })
    } else {
      lines(ctx, kit.wrap(item.text, width, size), { x, size, lineHeight: lh })
    }
  }
}

/** A heading line with dates on the right, an optional subtitle and details. */
function entry(ctx, { title, right, subtitle, list }) {
  const { s, flow, kit, fonts } = ctx
  const size = s.base + 0.5
  const lh = size * 1.35
  const rightW = right ? kit.measure(right, s.base - 0.5) + 14 : 0
  const titleLines = kit.wrap(title, flow.width - rightW, size, fonts.bold).filter(Boolean)
  const subtitleLines = subtitle ? kit.wrap(subtitle, flow.width, s.base, fonts.italic) : []
  // Keep the heading, subtitle and first detail line together.
  flow.ensure((titleLines.length || 1) * lh + subtitleLines.length * s.base * 1.35 + (list.length ? s.base * 1.38 : 0))
  // Written in reading order (title, dates, subtitle) so text extraction keeps it.
  const page = flow.page
  const firstLine = flow.y
  if (titleLines.length) lines(ctx, titleLines, { x: flow.left, size, font: fonts.bold, lineHeight: lh })
  else flow.y -= lh
  if (right) kit.draw(page, right, { x: flow.right, y: firstLine - size * 0.82, size: s.base - 0.5, color: MUTED, align: 'right' })
  if (subtitleLines.length) lines(ctx, subtitleLines, { x: flow.left, size: s.base, font: fonts.italic, color: MUTED, lineHeight: s.base * 1.35 })
  if (list.length) {
    flow.y -= 1.5
    details(ctx, list, { x: flow.left, width: flow.width })
  }
  flow.y -= 7 * s.gap
}

const joinParts = (...parts) => parts.map(p => String(p || '').trim()).filter(Boolean).join(', ')

/**
 * Builds the résumé PDF. Returns { bytes, pageCount, replaced, warnings }.
 * replaced lists characters the standard fonts could not print as typed.
 */
export async function buildResumePdf(resume, { now = new Date() } = {}) {
  const ctx = await setup(resume, 'Résumé', now)
  const { s, flow, kit, fonts } = ctx
  header(ctx, resume)
  const sections = resumeSections(resume)
  for (const section of sections) {
    if (section.kind === 'summary') {
      const text = kit.wrap(String(resume.summary).trim(), flow.width, s.base)
      sectionHeading(ctx, section.title, s.base * 1.4)
      lines(ctx, text, { x: flow.left, size: s.base, lineHeight: s.base * 1.4 })
      flow.y -= 4
    } else if (section.kind === 'experience') {
      sectionHeading(ctx, section.title, (s.base + 0.5) * 2.8)
      for (const job of section.items) {
        entry(ctx, { title: job.role.trim() || job.company.trim(), right: dateRange(job.start, job.end), subtitle: job.role.trim() ? joinParts(job.company, job.location) : job.location, list: detailLines(job.details, 'all') })
      }
    } else if (section.kind === 'education') {
      sectionHeading(ctx, section.title, (s.base + 0.5) * 2.8)
      for (const study of section.items) {
        entry(ctx, { title: study.degree.trim() || study.school.trim(), right: dateRange(study.start, study.end), subtitle: study.degree.trim() ? joinParts(study.school, study.location) : study.location, list: detailLines(study.details, 'marked') })
      }
    } else if (section.kind === 'skills') {
      sectionHeading(ctx, section.title, s.base * 1.4)
      const grouped = section.items.some(skill => skill.group.trim())
      const labelW = grouped ? Math.min(130, Math.max(...section.items.map(skill => kit.measure(skill.group.trim(), s.base, fonts.bold))) + 14) : 0
      for (const skill of section.items) {
        const wrapped = kit.wrap(skill.items.trim(), flow.width - labelW, s.base)
        flow.ensure(s.base * 1.4)
        if (skill.group.trim()) {
          const [label] = clampLines(kit.wrap(skill.group.trim(), labelW - 8, s.base, fonts.bold), 1).lines
          kit.draw(flow.page, label, { x: flow.left, y: flow.y - s.base * 0.82, size: s.base, font: fonts.bold })
        }
        lines(ctx, wrapped, { x: flow.left + labelW, size: s.base, lineHeight: s.base * 1.4 })
        flow.y -= 2
      }
      flow.y -= 4
    } else {
      sectionHeading(ctx, section.title, (s.base + 0.5) * 1.4)
      for (const item of section.items) {
        entry(ctx, { title: item.title.trim(), right: item.date.trim(), subtitle: item.subtitle.trim(), list: detailLines(item.details, 'marked') })
      }
    }
  }
  const warnings = []
  if (!sections.length && !String(resume.name || '').trim()) warnings.push('The résumé is empty. Fill in the form or load the example.')
  footer(ctx, resume)
  const bytes = await ctx.pdf.save()
  return { bytes, pageCount: ctx.pdf.getPageCount(), replaced: [...kit.replaced], warnings }
}

/** Builds the cover letter PDF. Returns { bytes, pageCount, replaced, warnings }. */
export async function buildLetterPdf(letter, { now = new Date() } = {}) {
  const ctx = await setup(letter, 'Cover letter', now)
  const { s, flow, kit, fonts } = ctx
  const size = s.base + 0.5
  const lh = size * 1.45
  const block = (text, font = fonts.regular) => lines(ctx, kit.wrap(text, flow.width, size, font), { x: flow.left, size, font, lineHeight: lh })
  header(ctx, letter)
  flow.y -= 6
  const date = String(letter.date || '').trim()
  if (date) { block(date); flow.y -= lh * 0.6 }
  const recipient = [letter.recipientName, letter.recipientTitle, letter.company, ...String(letter.address || '').split('\n')].map(x => String(x || '').trim()).filter(Boolean)
  if (recipient.length) {
    block(recipient.join('\n'))
    flow.y -= lh * 0.6
  }
  const subject = String(letter.subject || '').trim()
  if (subject) { block(subject, fonts.bold); flow.y -= lh * 0.4 }
  const salutation = String(letter.salutation || '').trim()
  if (salutation) { block(salutation); flow.y -= lh * 0.4 }
  for (const paragraph of paragraphs(letter.body)) {
    block(paragraph)
    flow.y -= lh * 0.55
  }
  const closing = String(letter.closing || '').trim()
  const signature = String(letter.signature || '').trim() || String(letter.name || '').trim()
  // Keep the closing and the signature together, with room to sign by hand.
  flow.ensure(lh * 4.2)
  if (closing) block(closing)
  flow.y -= lh * 2.2
  if (signature) block(signature, fonts.bold)
  const warnings = []
  if (!paragraphs(letter.body).length) warnings.push('The letter has no body text yet.')
  footer(ctx, letter)
  const bytes = await ctx.pdf.save()
  return { bytes, pageCount: ctx.pdf.getPageCount(), replaced: [...kit.replaced], warnings }
}
