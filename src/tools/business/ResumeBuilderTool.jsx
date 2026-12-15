// Résumé builder (mode 'resume') and cover letter writer (mode 'cover-letter'):
// a form, a live preview of the exact PDF, PDF download and JSON save/load.
// Data helpers are in src/specs/business/resume.js, the layout in resume-pdf.js.
import React, { useMemo, useRef, useState } from 'react'
import { Box, Typography, Button, Switch, FormControlLabel, Chip } from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import { downloadData } from '../shells/common'
import {
  newResume, newLetter, exampleResume, exampleLetter, emptyExperience, emptyEducation, emptySkill, emptyEntry, emptySection,
  resumeToJson, resumeFromJson, letterToJson, letterFromJson, personFileName, paragraphs, TEMPLATES, LIMITS, SECTION_SUGGESTIONS,
} from '../../specs/business/resume.js'
import { buildResumePdf, buildLetterPdf } from '../../specs/business/resume-pdf.js'
import { matchLocale, localeInfo } from '../../specs/business/money.js'
import PdfPreview from './PdfPreview'
import {
  Section, Grid, Wide, Field, Choice, ColorField, RowActions, listOps, usePdfBuild, useUndoableReplace, useJsonFile,
  FileActions, ReplacedNotice, Warnings,
} from './business-ui'

const PAGE_OPTIONS = [{ value: 'A4', label: 'A4 (210 × 297 mm)' }, { value: 'Letter', label: 'US Letter (8.5 × 11 in)' }]

function startOptions() {
  const locale = matchLocale(typeof navigator !== 'undefined' ? navigator.language : 'en-US')
  return { today: new Date(), locale, pageSize: localeInfo(locale).paper }
}

/** A list of entries, each in its own box with move and remove buttons. */
function EntryList({ items, onChange, make, limit, noun, render }) {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      {items.map((item, i) => (
        <Box key={i} sx={{ border: '1px solid #e5e7eb', borderRadius: 2, p: { xs: 1.5, sm: 2 } }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.5 }}>
            <Typography variant="caption" fontWeight={700} color="text.secondary">{noun} {i + 1}</Typography>
            <RowActions
              index={i}
              count={items.length}
              name={`${noun.toLowerCase()} ${i + 1}`}
              onMove={(index, step) => onChange(listOps.move(items, index, step))}
              onRemove={index => onChange(listOps.remove(items, index))}
            />
          </Box>
          {render(item, patch => onChange(listOps.patch(items, i, patch)), i)}
        </Box>
      ))}
      <Box>
        <Button size="small" variant="outlined" startIcon={<AddIcon />} onClick={() => onChange([...items, make()])} disabled={items.length >= limit} sx={{ textTransform: 'none' }}>
          Add {noun.toLowerCase()}
        </Button>
      </Box>
    </Box>
  )
}

/** Name, headline and contact fields, the same on the résumé and the letter. */
function ContactFields({ value, onChange }) {
  const set = key => v => onChange({ [key]: v })
  return (
    <Grid columns={2}>
      <Field label="Full name" value={value.name} onChange={set('name')} maxLength={120} />
      <Field label="Headline" value={value.headline} onChange={set('headline')} placeholder="e.g. Data Analyst" maxLength={160} />
      <Field label="Email" value={value.email} onChange={set('email')} inputMode="email" maxLength={160} />
      <Field label="Phone" value={value.phone} onChange={set('phone')} inputMode="tel" maxLength={60} />
      <Field label="Location" value={value.location} onChange={set('location')} placeholder="City, region" maxLength={120} />
      <Field label="Links" value={value.links} onChange={set('links')} multiline rows={2} placeholder="linkedin.com/in/you" help="Website, portfolio or profiles, one per line" maxLength={600} />
    </Grid>
  )
}

function DesignFields({ style, onChange, resume }) {
  const set = key => v => onChange({ ...style, [key]: v })
  return (
    <Grid columns={2}>
      <Choice label="Template" value={style.template} options={TEMPLATES} onChange={set('template')} />
      <Choice label="Paper size" value={style.pageSize} options={PAGE_OPTIONS} onChange={set('pageSize')} />
      <ColorField label="Accent colour" value={style.accent} onChange={set('accent')} />
      {resume && (
        <FormControlLabel
          control={<Switch checked={!!style.educationFirst} onChange={e => set('educationFirst')(e.target.checked)} />}
          label={<Typography variant="body2">Education before experience</Typography>}
        />
      )}
    </Grid>
  )
}

function ResumeForm({ resume, update }) {
  const setList = key => list => update({ [key]: list })
  return (
    <>
      <Section title="About you">
        <ContactFields value={resume} onChange={update} />
      </Section>

      <Section title="Summary" subtitle="Two or three sentences on what you do and what you are looking for. Leave it empty to skip it.">
        <Field label="Summary" value={resume.summary} onChange={v => update({ summary: v })} multiline rows={3} maxLength={3000} />
      </Section>

      <Section title="Experience" subtitle="Most recent first. Each line of the achievements box becomes a bullet point.">
        <EntryList
          items={resume.experience}
          onChange={setList('experience')}
          make={emptyExperience}
          limit={LIMITS.experience}
          noun="Job"
          render={(job, patch, i) => (
            <Grid columns={2}>
              <Field label="Job title" value={job.role} onChange={v => patch({ role: v })} ariaLabel={`Job ${i + 1}: job title`} maxLength={160} />
              <Field label="Employer" value={job.company} onChange={v => patch({ company: v })} ariaLabel={`Job ${i + 1}: employer`} maxLength={160} />
              <Field label="Location" value={job.location} onChange={v => patch({ location: v })} ariaLabel={`Job ${i + 1}: location`} maxLength={120} />
              <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 1 }}>
                <Field label="Start" value={job.start} onChange={v => patch({ start: v })} placeholder="Mar 2022" ariaLabel={`Job ${i + 1}: start`} maxLength={40} />
                <Field label="End" value={job.end} onChange={v => patch({ end: v })} placeholder="Present" ariaLabel={`Job ${i + 1}: end`} maxLength={40} />
              </Box>
              <Wide>
                <Field label="Achievements" value={job.details} onChange={v => patch({ details: v })} multiline rows={3} placeholder="Grew newsletter sign-ups by 40% in six months" ariaLabel={`Job ${i + 1}: achievements`} help="One per line" maxLength={3000} />
              </Wide>
            </Grid>
          )}
        />
      </Section>

      <Section title="Education">
        <EntryList
          items={resume.education}
          onChange={setList('education')}
          make={emptyEducation}
          limit={LIMITS.education}
          noun="Course"
          render={(study, patch, i) => (
            <Grid columns={2}>
              <Field label="Degree or course" value={study.degree} onChange={v => patch({ degree: v })} ariaLabel={`Course ${i + 1}: degree`} maxLength={160} />
              <Field label="School" value={study.school} onChange={v => patch({ school: v })} ariaLabel={`Course ${i + 1}: school`} maxLength={160} />
              <Field label="Location" value={study.location} onChange={v => patch({ location: v })} ariaLabel={`Course ${i + 1}: location`} maxLength={120} />
              <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 1 }}>
                <Field label="Start" value={study.start} onChange={v => patch({ start: v })} ariaLabel={`Course ${i + 1}: start`} maxLength={40} />
                <Field label="End" value={study.end} onChange={v => patch({ end: v })} ariaLabel={`Course ${i + 1}: end`} maxLength={40} />
              </Box>
              <Wide>
                <Field label="Details" value={study.details} onChange={v => patch({ details: v })} multiline rows={2} help="Start a line with - for a bullet point" ariaLabel={`Course ${i + 1}: details`} maxLength={3000} />
              </Wide>
            </Grid>
          )}
        />
      </Section>

      <Section title="Skills" subtitle="Group them if you like (Tools, Languages), or leave the group empty for a plain list.">
        <EntryList
          items={resume.skills}
          onChange={setList('skills')}
          make={emptySkill}
          limit={LIMITS.skills}
          noun="Skill group"
          render={(skill, patch, i) => (
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'minmax(0, 1fr) minmax(0, 2.5fr)' }, gap: 1.5 }}>
              <Field label="Group (optional)" value={skill.group} onChange={v => patch({ group: v })} placeholder="Tools" ariaLabel={`Skill group ${i + 1}: name`} maxLength={80} />
              <Field label="Skills" value={skill.items} onChange={v => patch({ items: v })} placeholder="SQL, Python, Tableau" ariaLabel={`Skill group ${i + 1}: skills`} maxLength={1000} />
            </Box>
          )}
        />
      </Section>

      <Section title="More sections" subtitle="Projects, certifications, languages, awards or anything else.">
        {resume.sections.map((section, s) => (
          <Box key={s} sx={{ border: '1px solid #d9dde3', borderRadius: 2, p: { xs: 1.5, sm: 2 }, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
              <Field label="Section title" value={section.title} onChange={v => update({ sections: listOps.patch(resume.sections, s, { title: v }) })} maxLength={80} />
              <RowActions
                index={s}
                count={resume.sections.length}
                name={`section ${section.title || s + 1}`}
                onMove={(index, step) => update({ sections: listOps.move(resume.sections, index, step) })}
                onRemove={index => update({ sections: listOps.remove(resume.sections, index) })}
                removeLabel="Remove section"
              />
            </Box>
            <EntryList
              items={section.entries}
              onChange={entries => update({ sections: listOps.patch(resume.sections, s, { entries }) })}
              make={emptyEntry}
              limit={LIMITS.entries}
              noun="Entry"
              render={(entry, patch, i) => (
                <Grid columns={3}>
                  <Field label="Title" value={entry.title} onChange={v => patch({ title: v })} ariaLabel={`${section.title || 'Section'} entry ${i + 1}: title`} maxLength={160} />
                  <Field label="Subtitle" value={entry.subtitle} onChange={v => patch({ subtitle: v })} ariaLabel={`${section.title || 'Section'} entry ${i + 1}: subtitle`} maxLength={160} />
                  <Field label="Date" value={entry.date} onChange={v => patch({ date: v })} ariaLabel={`${section.title || 'Section'} entry ${i + 1}: date`} maxLength={60} />
                  <Wide>
                    <Field label="Details" value={entry.details} onChange={v => patch({ details: v })} multiline rows={2} help="Start a line with - for a bullet point" ariaLabel={`${section.title || 'Section'} entry ${i + 1}: details`} maxLength={3000} />
                  </Wide>
                </Grid>
              )}
            />
          </Box>
        ))}
        {resume.sections.length < LIMITS.sections && (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
            <Typography variant="body2" color="text.secondary">Add a section:</Typography>
            {[...SECTION_SUGGESTIONS.filter(title => !resume.sections.some(s => s.title.trim().toLowerCase() === title.toLowerCase())), 'Other'].map(title => (
              <Chip key={title} label={title} variant="outlined" onClick={() => update({ sections: [...resume.sections, emptySection(title === 'Other' ? '' : title)] })} />
            ))}
          </Box>
        )}
      </Section>
    </>
  )
}

function LetterForm({ letter, update }) {
  const set = key => v => update({ [key]: v })
  const count = paragraphs(letter.body).length
  const words = (letter.body.match(/\S+/g) || []).length
  return (
    <>
      <Section title="About you" subtitle="Tip: open your saved résumé file with “Open saved file” to copy these details and its design.">
        <ContactFields value={letter} onChange={update} />
      </Section>

      <Section title="Recipient">
        <Grid columns={2}>
          <Field label="Date" value={letter.date} onChange={set('date')} maxLength={60} />
          <Field label="Recipient’s name" value={letter.recipientName} onChange={set('recipientName')} placeholder="e.g. Priya Natarajan" maxLength={120} />
          <Field label="Their job title" value={letter.recipientTitle} onChange={set('recipientTitle')} maxLength={120} />
          <Field label="Company" value={letter.company} onChange={set('company')} maxLength={160} />
          <Wide>
            <Field label="Company address" value={letter.address} onChange={set('address')} multiline rows={2} help="Optional, one line per row" maxLength={600} />
          </Wide>
        </Grid>
      </Section>

      <Section title="Letter">
        <Grid columns={2}>
          <Wide>
            <Field label="Subject line" value={letter.subject} onChange={set('subject')} placeholder="Application for Data Analyst (ref. 2291)" maxLength={200} />
          </Wide>
          <Field label="Greeting" value={letter.salutation} onChange={set('salutation')} maxLength={120} />
          <Box />
          <Wide>
            <Field
              label="Letter text"
              value={letter.body}
              onChange={set('body')}
              multiline
              rows={12}
              placeholder={'Why this job, at this company.\n\nWhat you have done that fits what they need, with one or two results.\n\nA short close.'}
              help={`Leave an empty line between paragraphs. ${count} ${count === 1 ? 'paragraph' : 'paragraphs'}, ${words} ${words === 1 ? 'word' : 'words'}.`}
              maxLength={12000}
            />
          </Wide>
          <Field label="Closing" value={letter.closing} onChange={set('closing')} placeholder="Kind regards," maxLength={80} />
          <Field label="Name under the signature" value={letter.signature} onChange={set('signature')} placeholder={letter.name || 'Your name'} help="Leave empty to use your full name" maxLength={120} />
        </Grid>
      </Section>
    </>
  )
}

export default function ResumeBuilderTool({ mode = 'resume' }) {
  const isResume = mode !== 'cover-letter'
  const [value, setValue] = useState(() => (isResume ? newResume(startOptions()) : newLetter(startOptions())))
  const [downloading, setDownloading] = useState(false)
  const previewRef = useRef(null)
  const build = isResume ? buildResumePdf : buildLetterPdf
  const pdf = usePdfBuild(build, value)
  const { replace, show, element: notice } = useUndoableReplace(value, setValue)
  const saved = useJsonFile(text => {
    if (isResume) {
      const out = resumeFromJson(text)
      if (out.error) show(out.error)
      else replace(out.resume, 'Your saved résumé was opened.')
    } else {
      const out = letterFromJson(text, value, startOptions())
      if (out.error) show(out.error)
      else replace(out.letter, out.note || 'Your saved letter was opened.', out.note ? 'info' : 'success')
    }
  }, show)
  const update = patch => setValue(v => ({ ...v, ...patch }))
  const fileName = useMemo(() => personFileName(value.name, isResume ? 'resume' : 'cover-letter'), [value.name, isResume])

  const download = async () => {
    setDownloading(true)
    try {
      const out = await build(value)
      downloadData(out.bytes, fileName, 'application/pdf')
    } catch {
      show('The PDF could not be created from these details. Try removing unusual characters.')
    } finally {
      setDownloading(false)
    }
  }

  const actions = (
    <FileActions
      onDownload={download}
      downloading={downloading}
      onSave={() => downloadData(isResume ? resumeToJson(value) : letterToJson(value), personFileName(value.name, isResume ? 'resume' : 'cover-letter', 'json'), 'application/json')}
      onOpen={saved.open}
      onExample={() => replace(isResume ? exampleResume(startOptions()) : exampleLetter(startOptions()), 'Example filled in. Replace it with your own details.')}
      onClear={() => replace(isResume ? newResume(startOptions()) : newLetter(startOptions()), 'The form was cleared.')}
      saveHint={isResume ? 'Saves your résumé as a .json file on your device, to open here later or in the Cover Letter tool.' : 'Saves your letter as a .json file on your device to open here later.'}
    />
  )

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        {actions}
        <Box>
          <Button size="small" onClick={() => previewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })} sx={{ textTransform: 'none', px: 0 }}>
            Jump to the preview
          </Button>
        </Box>
        {saved.element}
        {notice}
      </Box>

      {isResume ? <ResumeForm resume={value} update={update} /> : <LetterForm letter={value} update={update} />}

      <Section title="Design" subtitle="Every template is a single column of real text, which applicant tracking systems read reliably.">
        <DesignFields style={value.style} onChange={style => update({ style })} resume={isResume} />
      </Section>

      <Box ref={previewRef} sx={{ display: 'flex', flexDirection: 'column', gap: 2, scrollMarginTop: '16px' }}>
        <Typography variant="subtitle1" component="h2" fontWeight={700}>Preview</Typography>
        {pdf.error && <Warnings list={[pdf.error]} />}
        <ReplacedNotice chars={pdf.replaced} />
        <Warnings list={pdf.warnings} />
        <PdfPreview bytes={pdf.bytes} busy={pdf.busy} label={isResume ? 'Preview of the résumé' : 'Preview of the cover letter'} />
        {actions}
        <Typography variant="caption" color="text.secondary">
          Nothing you type leaves your device. Save as file keeps a copy you can open here later; closing the page without saving loses your changes.
        </Typography>
      </Box>
    </Box>
  )
}
