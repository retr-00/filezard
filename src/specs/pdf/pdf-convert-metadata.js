// Remove PDF Metadata (FileTool spec): document properties, XMP packets, application data,
// comment authors, dates on links and form fields, digital signatures with the signer's details,
// camera details in photos, and the leftovers of earlier saves. DOM-free; pdf-lib does the rewriting.
import { PDFDocument, PDFName, PDFDict, PDFRawStream, PDFStream, PDFHexString } from 'pdf-lib'
import { formatBytes } from '../util.js'
import { formatCount, plural } from '../text/spec-utils.js'
import { stripJpeg } from '../security/metadata.js'
import { PdfReadError } from './pdf-convert-engines.js'
import {
  readEncryptionInfo, resolve, get, nameText, textOf, formatPdfDate, removeUnreachable, reachableRefs, revisionCount, arrayItems, scanBytes, decodeStream, pageContent, pagesOf,
  MAX_READ_BYTES, TOO_LARGE_MESSAGE,
} from './pdf-convert-pdf.js'
import { cleanPhotoStream, photoKind, isPhotoFilter } from './pdf-convert-photos.js'
import { scanContent, nameOf } from './pdf-convert-content.js'

/** True when the file holds a digital signature (its /ByteRange says which bytes it covers). */
export const isSigned = bytes => scanBytes(bytes, /\/ByteRange\s*\[/g).length > 0

const FIELD_LABELS = {
  Title: 'Title', Author: 'Author', Subject: 'Subject', Keywords: 'Keywords', Creator: 'Created with',
  Producer: 'Made into PDF by', CreationDate: 'Created', ModDate: 'Modified', Trapped: 'Trapped',
}

// Annotation types whose /T holds the name of the person who wrote them (form fields use /T for their name).
const MARKUP = new Set(['Text', 'FreeText', 'Line', 'Square', 'Circle', 'Polygon', 'PolyLine', 'Highlight', 'Underline', 'Squiggly', 'StrikeOut', 'Stamp', 'Caret', 'Ink', 'FileAttachment', 'Sound', 'Redact', 'Popup'])

/**
 * A JPEG without its metadata (see src/specs/pdf/pdf-convert-photos.js for what goes).
 * Returns { bytes, removed (byte count) }, or null when nothing needed removing or the data
 * is not a JPEG that can be read (it is then left alone).
 */
export function stripJpegMetadata(bytes) {
  try {
    const result = stripJpeg(bytes, { keepOrientation: false, keepColorProfile: true })
    if (!result.removed.length) return null
    return { bytes: result.bytes, removed: result.removed.reduce((n, r) => n + r.bytes, 0) }
  } catch {
    return null
  }
}

/** True for the dictionary of an image (or a thumbnail, which may leave out its type). */
const isImage = (doc, stream) => nameText(get(doc, stream, 'Subtype')) === 'Image' || (get(doc, stream, 'Width') !== undefined && get(doc, stream, 'Height') !== undefined)

/** How many photos are stored inside drawing instructions (inline images), which are not cleaned. */
async function inlinePhotoCount(doc, live) {
  const streams = []
  for (const page of pagesOf(doc)) {
    try {
      const content = await pageContent(doc, page, { limit: 64 * 1024 * 1024 })
      streams.push(content.bytes)
    } catch { /* unreadable: nothing to count */ }
  }
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!live.has(ref.toString()) || !(obj instanceof PDFRawStream) || nameText(get(doc, obj, 'Subtype')) !== 'Form') continue
    try { streams.push(await decodeStream(doc, obj, { limit: 64 * 1024 * 1024 })) } catch { /* not readable */ }
  }
  let count = 0
  for (const bytes of streams) {
    scanContent(bytes, (op, args) => {
      if (op !== 'BI') return true
      const filter = args[0]?.F ?? args[0]?.Filter
      const names = Array.isArray(filter) ? filter.map(nameOf) : [nameOf(filter)]
      if (names.some(name => name && isPhotoFilter(name))) count++
      return true
    })
  }
  return count
}

/** The terminal value of an inheritable field key (/FT, /V) for a field dictionary. */
function fieldKey(doc, field, key) {
  let node = field
  for (let depth = 0; node instanceof PDFDict && depth < 32; depth++) {
    const value = get(doc, node, key)
    if (value !== undefined) return value
    node = get(doc, node, 'Parent')
  }
  return undefined
}

/**
 * Removes the values of signature fields (the signature dictionaries with the signer's name,
 * place, contact details, reason, signing time and certificate), the document's signature
 * permissions and its validation data. The fields and any visible stamp they draw stay.
 * Returns [[label, summary]] for the table.
 */
function removeSignatures(doc) {
  const rows = []
  const done = new Set()
  const take = dict => {
    if (!(dict instanceof PDFDict) || done.has(dict)) return
    done.add(dict)
    if (nameText(fieldKey(doc, dict, 'FT')) !== 'Sig') return
    const value = get(doc, dict, 'V')
    if (!(value instanceof PDFDict)) return
    const name = textOf(get(doc, value, 'Name'))
    const when = textOf(get(doc, value, 'M'))
    const details = [name || 'signer not named', when ? `signed ${formatPdfDate(when)}` : '', textOf(get(doc, value, 'Location')) || ''].filter(Boolean)
    rows.push(['Digital signature', `${details.join(', ')} (with the certificate and any reason or contact details)`])
    dict.delete(PDFName.of('V'))
  }
  // Fields in the form's field tree, and any other dictionary that is a signature field.
  const acro = get(doc, doc.catalog, 'AcroForm')
  const stack = arrayItems(doc, get(doc, acro, 'Fields'))
  for (let guard = 0; stack.length && guard < 200000; guard++) {
    const field = stack.pop()
    if (!(field instanceof PDFDict)) continue
    const before = done.size
    take(field)
    if (done.size > before) stack.push(...arrayItems(doc, get(doc, field, 'Kids')))
  }
  for (const [, obj] of doc.context.enumerateIndirectObjects()) if (obj instanceof PDFDict && obj.has(PDFName.of('V'))) take(obj)
  if (acro instanceof PDFDict && rows.length) acro.delete(PDFName.of('SigFlags'))
  // DocMDP and usage-rights signatures, and long-term validation data (certificates, revocation answers).
  for (const key of ['Perms', 'DSS']) {
    if (doc.catalog.has(PDFName.of(key))) {
      doc.catalog.delete(PDFName.of(key))
      rows.push([key === 'Perms' ? 'Signature permissions' : 'Signature validation data', key === 'Perms' ? 'certification and usage-rights signatures' : 'certificates and revocation checks kept for later validation'])
    }
  }
  return rows
}

function randomId() {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return PDFHexString.of(Array.from(bytes, b => b.toString(16).padStart(2, '0')).join(''))
}

const display = (key, value) => {
  if (value === null || value === undefined) return '(not text)'
  const text = /Date$/.test(key) ? formatPdfDate(value) : value
  return text.length > 200 ? `${text.slice(0, 199)}…` : text
}

/**
 * Removes metadata from an unencrypted PDF.
 *   signatures  also remove digital signatures with the signer's details (any change breaks them anyway)
 * Returns { bytes, removed: [[field, value]], counts, kept: [[what, why]], revisions, signed }.
 */
export async function removeMetadata(bytes, { keepTitle = false, comments = true, photos = true, signatures = true, newId = true } = {}) {
  if (bytes.length > MAX_READ_BYTES) throw new PdfReadError(TOO_LARGE_MESSAGE, 'other')
  const encrypted = new PdfReadError('This PDF is encrypted. Unlock it with the Unlock PDF tool first, remove the metadata from the unlocked copy, then protect it again if you need to.', 'encrypted')
  // The byte scan can also see the encryption of an older, replaced version; pdf-lib reads the current trailer.
  const scanned = readEncryptionInfo(bytes)
  let doc
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false, ignoreEncryption: true })
  } catch {
    if (scanned) throw encrypted
    throw new PdfReadError('This file could not be read as a PDF. It may be damaged.', 'invalid')
  }
  if (doc.isEncrypted) throw encrypted
  if (!(doc.catalog instanceof PDFDict)) throw new PdfReadError('This file could not be read as a PDF. It may be damaged.', 'invalid')
  const removed = []
  const kept = []
  const counts = { fields: 0, xmp: 0, xmpBytes: 0, appData: 0, authors: 0, dates: 0, signatures: 0, photos: 0, photoBytes: 0, photosFailed: 0, inlinePhotos: 0, leftovers: 0 }

  // 1. The document information dictionary.
  const info = resolve(doc, doc.context.trailerInfo.Info)
  let title
  if (info instanceof PDFDict) {
    for (const [k, v] of info.entries()) {
      const key = k.decodeText()
      if (keepTitle && key === 'Title') { title = resolve(doc, v); continue }
      const value = textOf(resolve(doc, v))
      if (value === '') continue
      removed.push([FIELD_LABELS[key] || `${key} (custom field)`, display(key, value)])
      counts.fields++
    }
  }
  doc.context.trailerInfo.Info = title ? doc.context.register(doc.context.obj({ Title: title })) : undefined

  // 2. XMP packets and application data on every object.
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    const dict = obj instanceof PDFRawStream ? obj.dict : obj instanceof PDFDict ? obj : null
    if (!dict) continue
    const xmp = resolve(doc, dict.get(PDFName.of('Metadata')))
    if (dict.has(PDFName.of('Metadata'))) {
      dict.delete(PDFName.of('Metadata'))
      counts.xmp++
      if (xmp instanceof PDFRawStream) counts.xmpBytes += xmp.contents.length
    }
    for (const key of ['PieceInfo', 'LastModified']) {
      if (dict.has(PDFName.of(key))) { dict.delete(PDFName.of(key)); counts.appData++ }
    }
  }
  // 3. Annotations, whether or not they carry /Type: comments lose their authors and dates (when
  // asked), and links, form fields and other annotations lose their modification dates.
  const annotations = new Set()
  for (const page of pagesOf(doc)) for (const annot of arrayItems(doc, page.node.get(PDFName.of('Annots')))) if (annot instanceof PDFDict) annotations.add(annot)
  for (const [, obj] of doc.context.enumerateIndirectObjects()) if (obj instanceof PDFDict && nameText(get(doc, obj, 'Type')) === 'Annot') annotations.add(obj)
  for (const annot of annotations) {
    const markup = MARKUP.has(nameText(get(doc, annot, 'Subtype')))
    if (markup && !comments) continue
    let touched = false
    for (const key of markup ? ['T', 'M', 'CreationDate'] : ['M', 'CreationDate']) {
      if (annot.has(PDFName.of(key))) { annot.delete(PDFName.of(key)); touched = true }
    }
    if (touched) counts[markup ? 'authors' : 'dates']++
  }
  if (counts.xmp) removed.push(['XMP metadata', `${plural(counts.xmp, 'packet')} (${formatBytes(counts.xmpBytes)})`])
  if (counts.appData) removed.push(['Application data', `${plural(counts.appData, 'entry', 'entries')} left by the programs that edited the file`])
  if (counts.authors) removed.push(['Comment authors and dates', `${plural(counts.authors, 'comment')}`])
  if (counts.dates) removed.push(['Dates on links, form fields and other annotations', `${plural(counts.dates, 'annotation')}`])

  // 4. Digital signatures: the signer's name, place, contact details, reason, signing time and certificate.
  if (signatures) {
    const rows = removeSignatures(doc)
    counts.signatures = rows.filter(([label]) => label === 'Digital signature').length
    removed.push(...rows)
  }

  // 5. Camera details inside photos (JPEG and JPEG 2000) the file still uses. (Photos left over
  // from earlier saves go with the other leftovers in step 7.)
  if (photos) {
    const live = reachableRefs(doc)
    for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
      if (!live.has(ref.toString()) || !(obj instanceof PDFStream) || !photoKind(doc, obj) || !isImage(doc, obj)) continue
      const result = await cleanPhotoStream(doc, obj)
      if (result?.status === 'cleaned') {
        counts.photos++
        counts.photoBytes += result.removed
      } else if (result?.status === 'failed') counts.photosFailed++
    }
    if (counts.photos) removed.push(['Photo details (EXIF, GPS, camera)', `${plural(counts.photos, 'photo')} (${formatBytes(counts.photoBytes)})`])
    if (counts.photosFailed) kept.push(`${plural(counts.photosFailed, 'photo')} could not be read, so ${counts.photosFailed === 1 ? 'it was' : 'they were'} left as ${counts.photosFailed === 1 ? 'it was' : 'they were'} and may still hold camera details.`)
    counts.inlinePhotos = await inlinePhotoCount(doc, live)
    if (counts.inlinePhotos) kept.push(`${plural(counts.inlinePhotos, 'small picture')} stored inside the page drawing (inline ${counts.inlinePhotos === 1 ? 'image' : 'images'}) ${counts.inlinePhotos === 1 ? 'was' : 'were'} not checked for camera details.`)
  }

  // 6. A fresh document ID, so the copy cannot be matched to the original by it.
  if (newId) {
    const id = randomId()
    doc.context.trailerInfo.ID = doc.context.obj([id, id])
  }

  // 7. Leftovers: the old information dictionary, XMP streams, signatures, and objects from earlier saves.
  counts.leftovers = removeUnreachable(doc)
  const out = await doc.save({ useObjectStreams: true, updateFieldAppearances: false })
  return { bytes: out, removed, kept, counts, revisions: revisionCount(bytes), signed: isSigned(bytes) }
}

const baseName = name => String(name || 'document').replace(/\.pdf$/i, '') || 'document'

export const removePdfMetadata = {
  accept: '.pdf,application/pdf',
  dropLabel: 'Drop a PDF to clean',
  actionLabel: 'Remove metadata',
  options: [
    { key: 'comments', label: 'Remove the names of people who wrote comments', type: 'toggle', default: true, help: 'The comments stay; only their author names and dates go.' },
    { key: 'photos', label: 'Remove camera details from photos (EXIF, GPS)', type: 'toggle', default: true, help: 'JPEG photos keep only the picture, its colour profile and colour settings. JPEG 2000 photos lose their XML and UUID boxes (XMP, EXIF, GeoJP2 locations).' },
    { key: 'signatures', label: 'Remove digital signatures and the signer’s details', type: 'toggle', default: true, help: 'The signer’s name, certificate, signing time, place and contact details. Changing a signed file breaks its signature anyway; a visible signature stamp stays on the page.' },
    { key: 'keepTitle', label: 'Keep the title', type: 'toggle', default: false, help: 'Some viewers show the title instead of the file name.' },
  ],
  notes: [
    'Removes the title, author, dates and other properties, XMP metadata, data left by editing programs, modification dates on links and form fields, and earlier versions of the file. The pages look exactly the same.',
    'Kept: attached files, the text on the pages, comments and form field names and values. A PDF/A file loses its PDF/A label, which is stored in the metadata. Nothing is uploaded.',
  ],
  async run(files, options) {
    try {
      const file = files[0]
      const bytes = new Uint8Array(await file.arrayBuffer())
      const result = await removeMetadata(bytes, { keepTitle: !!options.keepTitle, comments: options.comments !== false, photos: options.photos !== false, signatures: options.signatures !== false })
      const { counts } = result
      const nothing = !result.removed.length && counts.leftovers === 0
      const notes = []
      if (nothing) notes.push('This PDF had no metadata to remove. The copy still gets a new document ID.')
      else if (result.revisions > 1) notes.push(`The original was saved ${formatCount(result.revisions)} times on top of itself; the copy keeps only the latest version.`)
      if (result.signed && counts.signatures) notes.push('This PDF was digitally signed. The signatures were removed with the signer’s details, because any change breaks them anyway; a visible signature stamp stays on the page. Keep the original if the signature matters.')
      else if (result.signed && options.signatures === false) notes.push('This PDF is digitally signed and its signatures were kept: they still hold the signer’s name, certificate and signing time, and any place, reason or contact details given. Readers will show them as invalid, because any change breaks a signature.')
      else if (result.signed) notes.push('This PDF is digitally signed. Any change to a signed file breaks its signature, so readers will show the signature on the copy as invalid. Keep the original if the signature matters.')
      if (result.kept.length) notes.push(`Not removed: ${result.kept.join(' ')}`)
      return {
        outputs: [{ name: `${baseName(file.name)}-no-metadata.pdf`, data: result.bytes, type: 'application/pdf' }],
        stats: [
          { label: 'Properties removed', value: formatCount(counts.fields) },
          { label: 'XMP packets removed', value: formatCount(counts.xmp) },
          { label: 'Leftover objects removed', value: formatCount(counts.leftovers) },
          { label: 'New size', value: formatBytes(result.bytes.length), hint: `was ${formatBytes(bytes.length)}` },
        ],
        table: result.removed.length ? { columns: ['Removed', 'What it said'], rows: result.removed } : undefined,
        note: notes.join(' ') || undefined,
      }
    } catch (error) {
      return { error: error instanceof PdfReadError ? error.message : 'The metadata could not be removed from this PDF. It may be damaged.' }
    }
  },
}
