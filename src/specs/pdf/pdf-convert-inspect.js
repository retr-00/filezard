// What a PDF contains: pages and their sizes, fonts, colour spaces, images, attachments,
// where the bytes go, and the object structure. Used by the pdf-convert inspector specs.
// DOM-free (pdf-lib plus the content-stream reader), so it runs in Node tests.
import {
  PDFName, PDFDict, PDFArray, PDFRef, PDFString, PDFHexString, PDFNumber, PDFBool, PDFNull, PDFStream, PDFRawStream,
  resolve, get, dictOf, nameText, textOf, numberOf, arrayItems, rectOf, keyOf, decodeStream, filtersOf, pagesOf,
  pageContent, formatPdfDate, StreamTooLargeError, scanBytes, reachableRefs,
} from './pdf-convert-pdf.js'
import { scanContent, nameOf, INLINE_COLOR_SPACES } from './pdf-convert-content.js'

// ── Pages and paper sizes ───────────────────────────────────────────────────

export const PAPER_SIZES = [
  ['A0', 2383.94, 3370.39], ['A1', 1683.78, 2383.94], ['A2', 1190.55, 1683.78], ['A3', 841.89, 1190.55],
  ['A4', 595.28, 841.89], ['A5', 419.53, 595.28], ['A6', 297.64, 419.53], ['A7', 209.76, 297.64],
  ['B4', 708.66, 1000.63], ['B5', 498.9, 708.66], ['JIS B4', 728.5, 1031.81], ['JIS B5', 515.91, 728.5],
  ['Letter', 612, 792], ['Legal', 612, 1008], ['Tabloid', 792, 1224], ['Executive', 522, 756],
  ['Statement', 396, 612], ['ANSI C', 1224, 1584], ['ANSI D', 1584, 2448],
  ['C5 envelope', 459.21, 649.13], ['DL envelope', 311.81, 623.62], ['#10 envelope', 296.95, 684],
  ['Index card 3×5', 216, 360], ['Index card 4×6', 288, 432], ['16:9 slide', 720, 405], ['4:3 slide', 720, 540],
]

/** The paper name for a size in points ("A4"), allowing 3 pt (about 1 mm) of slack; '' when none fits. */
export function paperName(width, height, tolerance = 3) {
  const [short, long] = width <= height ? [width, height] : [height, width]
  for (const [name, w, h] of PAPER_SIZES) {
    const [ps, pl] = w <= h ? [w, h] : [h, w]
    if (Math.abs(short - ps) <= tolerance && Math.abs(long - pl) <= tolerance) return name
  }
  return ''
}

export const orientationOf = (width, height) => (Math.abs(width - height) < 0.5 ? 'Square' : width > height ? 'Landscape' : 'Portrait')

const box = (doc, node, key) => rectOf(doc, node.get(PDFName.of(key)))

function inherited(doc, node, key) {
  for (let n = node, depth = 0; n instanceof PDFDict && depth < 64; depth++) {
    const v = n.get(PDFName.of(key))
    if (v !== undefined) return resolve(doc, v)
    n = resolve(doc, n.get(PDFName.of('Parent')))
  }
  return undefined
}

function intersect(a, b) {
  const r = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]
  return r[2] > r[0] && r[3] > r[1] ? r : a
}

/**
 * Page geometry in PDF points: the boxes (as [x1 y1 x2 y2]), rotation and UserUnit, and the
 * visible size (the CropBox clipped to the MediaBox, scaled by UserUnit and turned by the rotation).
 */
export function pageGeometry(doc, page) {
  const node = page.node
  const media = rectOf(doc, inherited(doc, node, 'MediaBox')) || [0, 0, 612, 792]
  const cropRaw = rectOf(doc, inherited(doc, node, 'CropBox'))
  const crop = cropRaw ? intersect(cropRaw, media) : media
  const bleed = box(doc, node, 'BleedBox')
  const trim = box(doc, node, 'TrimBox')
  const art = box(doc, node, 'ArtBox')
  const rawRotate = numberOf(inherited(doc, node, 'Rotate')) || 0
  const rotate = ((Math.round(rawRotate / 90) * 90) % 360 + 360) % 360
  const unit = numberOf(resolve(doc, node.get(PDFName.of('UserUnit')))) || 1
  const w = (crop[2] - crop[0]) * unit
  const h = (crop[3] - crop[1]) * unit
  const [width, height] = rotate % 180 === 0 ? [w, h] : [h, w]
  return { media, crop, cropSet: !!cropRaw, bleed, trim, art, rotate, userUnit: unit, width, height }
}

export const UNITS = {
  mm: { label: 'mm', factor: 25.4 / 72, decimals: 1 },
  cm: { label: 'cm', factor: 2.54 / 72, decimals: 2 },
  in: { label: 'in', factor: 1 / 72, decimals: 2 },
  pt: { label: 'pt', factor: 1, decimals: 1 },
  px: { label: 'px (96 dpi)', factor: 96 / 72, decimals: 0 },
}

/** "210 × 297 mm" */
export function formatSize(width, height, unit = 'mm') {
  const u = UNITS[unit] || UNITS.mm
  const f = v => {
    const n = Number((v * u.factor).toFixed(u.decimals))
    return String(Object.is(n, -0) ? 0 : n)
  }
  return `${f(width)} × ${f(height)} ${u.label.split(' ')[0]}`
}

/** "1–3, 5, 7–9" from 0-based page indexes. */
export function pageList(indexes) {
  const sorted = [...new Set(indexes)].sort((a, b) => a - b).map(i => i + 1)
  const parts = []
  for (let i = 0; i < sorted.length; i++) {
    let j = i
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++
    parts.push(j > i ? `${sorted[i]}–${sorted[j]}` : String(sorted[i]))
    i = j
  }
  return parts.join(', ')
}

// ── Content: which fonts, images and colours each page really uses ─────────

function emptyUsage() {
  return {
    fonts: new Map(), // key → { ref, dict }
    images: new Map(), // key → { ref, stream }
    forms: new Map(), // key → { key, stream, resources }
    colorSpaces: new Map(), // key → colour space object (name or array)
    device: new Set(), // 'DeviceRGB' | 'DeviceCMYK' | 'DeviceGray' set by operators
    implicitGray: false, // painted without choosing a colour (default black)
    shadings: new Map(),
    inline: [], // inline image colour spaces
    complete: true,
  }
}

function mergeUsage(into, from) {
  for (const k of ['fonts', 'images', 'colorSpaces', 'shadings']) for (const [key, v] of from[k]) if (!into[k].has(key)) into[k].set(key, v)
  for (const d of from.device) into.device.add(d)
  into.implicitGray ||= from.implicitGray
  into.inline.push(...from.inline)
  into.complete &&= from.complete
}

function resourceEntry(doc, resources, category, name) {
  const group = get(doc, resources, category)
  if (!(group instanceof PDFDict)) return { ref: undefined, obj: undefined }
  const raw = group.get(PDFName.of(name))
  return { ref: raw, obj: resolve(doc, raw) }
}

const DEVICE_NAMES = { DeviceRGB: 'DeviceRGB', DeviceCMYK: 'DeviceCMYK', DeviceGray: 'DeviceGray', RGB: 'DeviceRGB', CMYK: 'DeviceCMYK', G: 'DeviceGray' }
const PAINT_OPS = new Set(['Tj', 'TJ', "'", '"', 'f', 'F', 'f*', 'S', 's', 'B', 'B*', 'b', 'b*'])

/** What one content stream uses, given its resources. */
function usageOfStream(doc, bytes, resources) {
  const usage = emptyUsage()
  let fillSet = false
  let strokeSet = false
  const addSpace = (ref, obj) => {
    if (obj === undefined) return
    const n = obj instanceof PDFName ? nameText(obj) : null
    if (n && DEVICE_NAMES[n]) { usage.device.add(DEVICE_NAMES[n]); return }
    if (n === 'Pattern') return
    usage.colorSpaces.set(keyOf(ref, obj), obj)
  }
  const nameSpace = name => {
    if (DEVICE_NAMES[name]) { usage.device.add(DEVICE_NAMES[name]); return }
    if (name === 'Pattern') return
    const { ref, obj } = resourceEntry(doc, resources, 'ColorSpace', name)
    addSpace(ref, obj)
  }
  const result = scanContent(bytes, (op, args) => {
    switch (op) {
      case 'Tf': {
        const name = nameOf(args[0])
        if (!name) break
        const { ref, obj } = resourceEntry(doc, resources, 'Font', name)
        if (obj instanceof PDFDict) usage.fonts.set(keyOf(ref, obj), { ref, dict: obj })
        break
      }
      case 'Do': {
        const name = nameOf(args[0])
        if (!name) break
        const { ref, obj } = resourceEntry(doc, resources, 'XObject', name)
        if (!(obj instanceof PDFStream)) break
        const subtype = nameText(get(doc, obj, 'Subtype'))
        const key = keyOf(ref, obj)
        if (subtype === 'Image') usage.images.set(key, { ref, stream: obj })
        else if (subtype === 'Form') {
          const own = get(doc, obj, 'Resources')
          const res = own instanceof PDFDict ? own : resources
          usage.forms.set(own instanceof PDFDict ? key : `${key}|${keyOf(undefined, resources)}`, { key, stream: obj, resources: res })
        }
        break
      }
      case 'rg': usage.device.add('DeviceRGB'); fillSet = true; break
      case 'RG': usage.device.add('DeviceRGB'); strokeSet = true; break
      case 'k': usage.device.add('DeviceCMYK'); fillSet = true; break
      case 'K': usage.device.add('DeviceCMYK'); strokeSet = true; break
      case 'g': usage.device.add('DeviceGray'); fillSet = true; break
      case 'G': usage.device.add('DeviceGray'); strokeSet = true; break
      case 'cs': { const n = nameOf(args[0]); if (n) nameSpace(n); fillSet = true; break }
      case 'CS': { const n = nameOf(args[0]); if (n) nameSpace(n); strokeSet = true; break }
      case 'scn': case 'SCN': {
        const pattern = nameOf(args[args.length - 1])
        if (!pattern) break
        const { ref, obj } = resourceEntry(doc, resources, 'Pattern', pattern)
        const type = numberOf(get(doc, obj, 'PatternType'))
        if (type === 2) {
          const raw = dictOf(obj)?.get(PDFName.of('Shading'))
          const shading = resolve(doc, raw)
          if (shading) usage.shadings.set(keyOf(raw, shading), shading)
        } else if (type === 1 && obj instanceof PDFStream) {
          const own = get(doc, obj, 'Resources')
          usage.forms.set(keyOf(ref, obj), { key: keyOf(ref, obj), stream: obj, resources: own instanceof PDFDict ? own : resources })
        }
        break
      }
      case 'sh': {
        const n = nameOf(args[0])
        if (!n) break
        const { ref, obj } = resourceEntry(doc, resources, 'Shading', n)
        if (obj) usage.shadings.set(keyOf(ref, obj), obj)
        break
      }
      case 'gs': {
        const n = nameOf(args[0])
        if (!n) break
        const { obj } = resourceEntry(doc, resources, 'ExtGState', n)
        const smask = get(doc, obj, 'SMask')
        const group = smask instanceof PDFDict ? smask.get(PDFName.of('G')) : undefined
        const form = resolve(doc, group)
        if (form instanceof PDFStream) {
          const own = get(doc, form, 'Resources')
          usage.forms.set(keyOf(group, form), { key: keyOf(group, form), stream: form, resources: own instanceof PDFDict ? own : resources })
        }
        break
      }
      case 'BI': {
        const dict = args[0] || {}
        const mask = dict.IM === true || dict.ImageMask === true
        const cs = dict.CS ?? dict.ColorSpace
        let label = mask ? 'Stencil mask' : 'Unknown'
        const n = nameOf(cs)
        if (n) {
          if (INLINE_COLOR_SPACES[n] && n !== 'I') label = INLINE_COLOR_SPACES[n]
          else if (DEVICE_NAMES[n]) label = DEVICE_NAMES[n]
          else {
            const { ref, obj } = resourceEntry(doc, resources, 'ColorSpace', n)
            if (obj) { addSpace(ref, obj); label = describeColorSpace(doc, obj).label }
          }
        } else if (Array.isArray(cs)) {
          const base = nameOf(cs[1])
          label = `Indexed on ${INLINE_COLOR_SPACES[base] || DEVICE_NAMES[base] || base || 'unknown'}`
        }
        usage.inline.push(label)
        if (label in { DeviceRGB: 1, DeviceCMYK: 1, DeviceGray: 1 }) usage.device.add(label)
        break
      }
      default:
        if (PAINT_OPS.has(op)) {
          // Text and filled paths use the fill colour; stroked paths the stroke colour.
          const stroke = op === 'S' || op === 's'
          const both = op === 'B' || op === 'B*' || op === 'b' || op === 'b*'
          if ((!stroke && !fillSet) || ((stroke || both) && !strokeSet)) usage.implicitGray = true
        }
    }
    return true
  })
  usage.complete = result.complete
  return usage
}

/**
 * What every page uses: fonts set with Tf, images and forms drawn with Do, colour spaces
 * chosen by operators, shadings and inline images, following forms, tiling patterns and
 * soft masks. Each form is read once however many pages use it.
 * Returns { pages: usage[], unreadable } where unreadable counts pages whose content could not be decoded.
 */
export async function contentUsage(doc, { signal, progress, limit = 64 * 1024 * 1024, maxForms = 20000 } = {}) {
  const cache = new Map()
  const pages = pagesOf(doc)
  const out = []
  let unreadable = 0
  let formsRead = 0
  for (let i = 0; i < pages.length; i++) {
    if (signal?.aborted) throw new DOMException('Stopped', 'AbortError')
    progress?.(i / Math.max(1, pages.length), `Reading page ${i + 1} of ${pages.length}`)
    const page = pages[i]
    // Not page.node.Resources(): pdf-lib throws when a /Parent link is not a page tree node, and
    // the page would then look as if it drew nothing (no fonts, no colours).
    const found = inherited(doc, page.node, 'Resources')
    const resources = found instanceof PDFDict ? found : undefined
    const { bytes, complete } = await pageContent(doc, page, { limit })
    const own = usageOfStream(doc, bytes, resources)
    if (!complete) { unreadable++; own.complete = false }
    const merged = emptyUsage()
    mergeUsage(merged, own)
    const queue = [...own.forms.entries()]
    const seen = new Set()
    while (queue.length) {
      const [cacheKey, form] = queue.pop()
      if (seen.has(cacheKey)) continue
      seen.add(cacheKey)
      let usage = cache.get(cacheKey)
      if (!usage) {
        if (formsRead++ > maxForms) { merged.complete = false; continue }
        let data = new Uint8Array()
        let ok = true
        try { data = await decodeStream(doc, form.stream, { limit }) } catch { ok = false }
        usage = usageOfStream(doc, data, form.resources)
        if (!ok) usage.complete = false
        cache.set(cacheKey, usage)
      }
      mergeUsage(merged, usage)
      for (const entry of usage.forms.entries()) queue.push(entry)
    }
    out.push(merged)
  }
  progress?.(1, 'Done')
  return { pages: out, unreadable }
}

// ── Fonts ───────────────────────────────────────────────────────────────────

export const STANDARD_14 = new Set([
  'Times-Roman', 'Times-Bold', 'Times-Italic', 'Times-BoldItalic', 'Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique',
  'Helvetica-BoldOblique', 'Courier', 'Courier-Bold', 'Courier-Oblique', 'Courier-BoldOblique', 'Symbol', 'ZapfDingbats',
  // Common aliases readers map to the same fonts.
  'Arial', 'Arial,Bold', 'Arial,Italic', 'Arial,BoldItalic', 'TimesNewRoman', 'TimesNewRoman,Bold', 'TimesNewRoman,Italic',
  'TimesNewRoman,BoldItalic', 'CourierNew', 'CourierNew,Bold', 'CourierNew,Italic', 'CourierNew,BoldItalic',
])

/** Facts about one font dictionary. */
export function describeFont(doc, dict) {
  const subtype = nameText(get(doc, dict, 'Subtype')) || 'Unknown'
  const baseFont = nameText(get(doc, dict, 'BaseFont')) || textOf(get(doc, dict, 'Name')) || ''
  let descendant = null
  if (subtype === 'Type0') descendant = arrayItems(doc, get(doc, dict, 'DescendantFonts'))[0] || null
  const descriptor = get(doc, descendant || dict, 'FontDescriptor')
  let program = null
  let programKey = null
  for (const key of ['FontFile', 'FontFile2', 'FontFile3']) {
    const raw = dictOf(descriptor)?.get(PDFName.of(key))
    const file = resolve(doc, raw)
    if (file instanceof PDFStream) { program = { key, stream: file, ref: raw }; programKey = key; break }
  }
  const programSubtype = program ? nameText(get(doc, program.stream, 'Subtype')) : null
  const descendantType = descendant ? nameText(get(doc, descendant, 'Subtype')) : null
  let type
  if (subtype === 'Type3') type = 'Type 3'
  else if (subtype === 'TrueType') type = 'TrueType'
  else if (subtype === 'MMType1') type = 'Multiple Master'
  else if (subtype === 'Type1') type = programSubtype === 'Type1C' ? 'Type 1 (CFF)' : programSubtype === 'OpenType' ? 'OpenType' : 'Type 1'
  else if (subtype === 'Type0') {
    if (programSubtype === 'OpenType') type = 'OpenType (CID)'
    else if (descendantType === 'CIDFontType2' || programKey === 'FontFile2') type = 'TrueType (CID)'
    else type = 'Type 1 (CID, CFF)'
  } else type = subtype
  const cleanName = baseFont.replace(/^[A-Z]{6}\+/, '')
  const subset = /^[A-Z]{6}\+/.test(baseFont)
  const standard = !program && subtype !== 'Type3' && STANDARD_14.has(cleanName)
  const embedded = subtype === 'Type3' ? 'yes' : program ? (subset ? 'subset' : 'yes') : 'no'
  const enc = get(doc, dict, 'Encoding')
  let encoding = ''
  if (enc instanceof PDFName) encoding = nameText(enc)
  else if (enc instanceof PDFDict) encoding = `Custom${nameText(get(doc, enc, 'BaseEncoding')) ? ` (${nameText(get(doc, enc, 'BaseEncoding'))})` : ''}`
  else if (enc instanceof PDFStream) encoding = `Embedded CMap${nameText(get(doc, enc, 'CMapName')) ? ` (${nameText(get(doc, enc, 'CMapName'))})` : ''}`
  else encoding = subtype === 'Type0' ? '' : 'Built-in'
  const toUnicode = !!get(doc, dict, 'ToUnicode')
  return {
    name: cleanName || '(unnamed)', fullName: baseFont, type, subtype, embedded, subset, standard, encoding, toUnicode,
    program: program ? { stream: program.stream, ref: program.ref } : null,
  }
}

/**
 * Fonts the pages use (from Tf operators), merged by name, type and embedding.
 * Returns [{ name, type, embedded, standard, encoding, toUnicode, pages: [index] }].
 */
export function fontsFromUsage(doc, usage) {
  const rows = new Map()
  usage.pages.forEach((page, index) => {
    for (const { dict } of page.fonts.values()) {
      const f = describeFont(doc, dict)
      const key = `${f.fullName}|${f.type}|${f.embedded}`
      if (!rows.has(key)) rows.set(key, { ...f, pages: [] })
      const row = rows.get(key)
      if (!row.pages.includes(index)) row.pages.push(index)
    }
  })
  return [...rows.values()].sort((a, b) => a.pages[0] - b.pages[0] || a.name.localeCompare(b.name))
}

// ── Colour spaces ───────────────────────────────────────────────────────────

const PROCESS_COLORANTS = new Set(['Cyan', 'Magenta', 'Yellow', 'Black'])

function readAscii(bytes, from, length) {
  let s = ''
  for (let i = from; i < Math.min(bytes.length, from + length); i++) {
    if (bytes[i] === 0) break
    s += String.fromCharCode(bytes[i])
  }
  return s.trim()
}

/** Header facts and description of an ICC profile: { space, deviceClass, version, description }. */
export function iccInfo(bytes) {
  if (!bytes || bytes.length < 132) return null
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const sig = at => String.fromCharCode(...bytes.subarray(at, at + 4))
  if (sig(36) !== 'acsp') return null
  const spaces = { 'RGB ': 'RGB', CMYK: 'CMYK', GRAY: 'Gray', 'Lab ': 'Lab', 'XYZ ': 'XYZ' }
  const classes = { mntr: 'display', prtr: 'printer', scnr: 'input', spac: 'colour space', link: 'device link', abst: 'abstract', nmcl: 'named colour' }
  const info = {
    space: spaces[sig(16)] || sig(16).trim(),
    deviceClass: classes[sig(12)] || sig(12),
    version: `${bytes[8]}.${bytes[9] >> 4}`,
    description: '',
  }
  const count = dv.getUint32(128)
  for (let i = 0; i < Math.min(count, 256); i++) {
    const at = 132 + i * 12
    if (at + 12 > bytes.length) break
    if (sig(at) !== 'desc') continue
    const offset = dv.getUint32(at + 4)
    if (offset + 12 > bytes.length) break
    const type = sig(offset)
    if (type === 'desc') {
      info.description = readAscii(bytes, offset + 12, dv.getUint32(offset + 8))
    } else if (type === 'mluc') {
      const records = dv.getUint32(offset + 8)
      const size = dv.getUint32(offset + 12)
      let chosen = null
      for (let r = 0; r < Math.min(records, 64); r++) {
        const rec = offset + 16 + r * size
        if (rec + 12 > bytes.length) break
        const lang = String.fromCharCode(bytes[rec], bytes[rec + 1])
        const entry = { length: dv.getUint32(rec + 4), offset: dv.getUint32(rec + 8) }
        if (!chosen || lang === 'en') chosen = entry
        if (lang === 'en') break
      }
      if (chosen) {
        let s = ''
        const start = offset + chosen.offset
        for (let k = start; k + 1 < Math.min(bytes.length, start + chosen.length); k += 2) s += String.fromCharCode((bytes[k] << 8) | bytes[k + 1])
        info.description = s.replace(/\u0000+$/, '').trim()
      }
    }
    break
  }
  return info
}

const iccCache = new WeakMap()

/**
 * A colour space in words: { family, model, label, spots: [names] }.
 * model is RGB, CMYK, Gray, Lab, Spot, DeviceN or Unknown.
 * `profile` reads ICC descriptions (async data is read beforehand into iccCache).
 */
export function describeColorSpace(doc, cs, depth = 0) {
  const obj = resolve(doc, cs)
  if (obj instanceof PDFName) {
    const n = nameText(obj)
    const device = DEVICE_NAMES[n]
    if (device === 'DeviceRGB') return { family: 'DeviceRGB', model: 'RGB', label: 'RGB', spots: [] }
    if (device === 'DeviceCMYK') return { family: 'DeviceCMYK', model: 'CMYK', label: 'CMYK', spots: [] }
    if (device === 'DeviceGray') return { family: 'DeviceGray', model: 'Gray', label: 'Grayscale', spots: [] }
    if (n === 'Pattern') return { family: 'Pattern', model: 'Pattern', label: 'Pattern', spots: [] }
    return { family: n || 'Unknown', model: 'Unknown', label: n || 'Unknown', spots: [] }
  }
  if (!(obj instanceof PDFArray) || depth > 8) return { family: 'Unknown', model: 'Unknown', label: 'Unknown', spots: [] }
  const items = arrayItems(doc, obj)
  const family = nameText(items[0]) || 'Unknown'
  switch (family) {
    case 'ICCBased': {
      const stream = items[1]
      const n = numberOf(get(doc, stream, 'N'))
      const model = n === 4 ? 'CMYK' : n === 1 ? 'Gray' : n === 3 ? 'RGB' : 'Unknown'
      const profile = stream && iccCache.get(stream)
      const name = profile?.description ? `: ${profile.description}` : ''
      return { family, model, label: `ICC ${model === 'Gray' ? 'grayscale' : model}${name}`, spots: [], profile }
    }
    case 'CalRGB': return { family, model: 'RGB', label: 'Calibrated RGB', spots: [] }
    case 'CalGray': return { family, model: 'Gray', label: 'Calibrated gray', spots: [] }
    case 'Lab': return { family, model: 'Lab', label: 'Lab', spots: [] }
    case 'Indexed': case 'I': {
      const base = describeColorSpace(doc, items[1], depth + 1)
      const colours = (numberOf(items[2]) ?? -1) + 1
      return { family: 'Indexed', model: base.model, label: `Indexed (${colours > 0 ? `${colours} colours` : 'palette'}) on ${base.label}`, spots: base.spots }
    }
    case 'Separation': {
      const name = nameText(items[1]) || '?'
      if (name === 'All') return { family, model: 'Registration', label: 'Registration (all plates)', spots: [] }
      if (name === 'None') return { family, model: 'None', label: 'Separation "None" (never printed)', spots: [] }
      if (PROCESS_COLORANTS.has(name)) return { family, model: 'CMYK', label: `Process plate: ${name}`, spots: [] }
      return { family, model: 'Spot', label: `Spot colour: ${name}`, spots: [name] }
    }
    case 'DeviceN': {
      const names = arrayItems(doc, items[1]).map(nameText).filter(Boolean)
      const spots = names.filter(n => !PROCESS_COLORANTS.has(n) && n !== 'None' && n !== 'All')
      return { family, model: spots.length ? 'Spot' : 'CMYK', label: `DeviceN: ${names.join(', ') || 'no colorants'}`, spots }
    }
    case 'Pattern': return { family, model: 'Pattern', label: 'Pattern', spots: [] }
    default: return describeColorSpace(doc, items[0], depth + 1)
  }
}

/** Reads the ICC profiles of the colour spaces seen, so describeColorSpace can name them. */
async function loadProfiles(doc, spaces) {
  const visit = async (cs, depth = 0) => {
    const obj = resolve(doc, cs)
    if (!(obj instanceof PDFArray) || depth > 8) return
    const items = arrayItems(doc, obj)
    const family = nameText(items[0])
    if (family === 'ICCBased' && items[1] instanceof PDFStream && !iccCache.has(items[1])) {
      let info = null
      try { info = iccInfo(await decodeStream(doc, items[1], { limit: 8 * 1024 * 1024 })) } catch { info = null }
      iccCache.set(items[1], info)
    }
    if (family === 'Indexed' || family === 'I') await visit(items[1], depth + 1)
  }
  for (const cs of spaces) await visit(cs)
}

function imageColorLabel(doc, stream) {
  if (get(doc, stream, 'ImageMask') instanceof PDFBool && get(doc, stream, 'ImageMask').asBoolean()) return { model: 'Mask', label: 'Stencil mask (uses the fill colour)' }
  const cs = dictOf(stream)?.get(PDFName.of('ColorSpace'))
  if (cs === undefined) {
    if (filtersOf(doc, stream).includes('JPXDecode')) return { model: 'Embedded', label: 'JPEG 2000 (colour space inside the image)' }
    return { model: 'Unknown', label: 'Not given' }
  }
  const d = describeColorSpace(doc, cs)
  return { model: d.model, label: d.label, spots: d.spots }
}

/**
 * Colour spaces per page: what text and graphics use, what images and shadings use,
 * spot colour names, and the document's output intents (print conditions).
 */
export async function colorReport(doc, usage) {
  const spaces = []
  for (const page of usage.pages) {
    for (const cs of page.colorSpaces.values()) spaces.push(cs)
    for (const { stream } of page.images.values()) { const cs = dictOf(stream)?.get(PDFName.of('ColorSpace')); if (cs) spaces.push(cs) }
    for (const sh of page.shadings.values()) { const cs = get(doc, sh, 'ColorSpace'); if (cs) spaces.push(cs) }
  }
  await loadProfiles(doc, spaces)

  const rows = new Map() // label|use → { label, model, use, pages }
  const add = (label, model, use, index) => {
    const key = `${label}|${use}`
    if (!rows.has(key)) rows.set(key, { label, model, use, pages: [] })
    const row = rows.get(key)
    if (!row.pages.includes(index)) row.pages.push(index)
  }
  const spots = new Set()
  const models = new Set()
  const perPage = []
  usage.pages.forEach((page, index) => {
    const pageModels = new Set()
    for (const d of page.device) {
      const label = d === 'DeviceRGB' ? 'RGB' : d === 'DeviceCMYK' ? 'CMYK' : 'Grayscale'
      const model = d === 'DeviceRGB' ? 'RGB' : d === 'DeviceCMYK' ? 'CMYK' : 'Gray'
      add(label, model, 'Text and graphics', index); pageModels.add(model)
    }
    if (page.implicitGray && !page.device.has('DeviceGray')) { add('Grayscale (default black)', 'Gray', 'Text and graphics', index); pageModels.add('Gray') }
    for (const cs of page.colorSpaces.values()) {
      const d = describeColorSpace(doc, cs)
      add(d.label, d.model, 'Text and graphics', index); pageModels.add(d.model)
      d.spots.forEach(s => spots.add(s))
    }
    for (const { stream } of page.images.values()) {
      const d = imageColorLabel(doc, stream)
      add(d.label, d.model, 'Images', index); pageModels.add(d.model)
      ;(d.spots || []).forEach(s => spots.add(s))
    }
    for (const label of page.inline) { add(label, /RGB/.test(label) ? 'RGB' : /CMYK/.test(label) ? 'CMYK' : /Gray/.test(label) ? 'Gray' : 'Unknown', 'Images', index) }
    for (const sh of page.shadings.values()) {
      const d = describeColorSpace(doc, get(doc, sh, 'ColorSpace'))
      add(d.label, d.model, 'Gradients', index); pageModels.add(d.model)
      d.spots.forEach(s => spots.add(s))
    }
    pageModels.forEach(m => models.add(m))
    perPage.push(pageModels)
  })

  const intents = []
  for (const intent of arrayItems(doc, get(doc, doc.catalog, 'OutputIntents'))) {
    const condition = textOf(get(doc, intent, 'OutputConditionIdentifier')) || textOf(get(doc, intent, 'OutputCondition')) || ''
    const subtype = nameText(get(doc, intent, 'S')) || ''
    const profileStream = get(doc, intent, 'DestOutputProfile')
    let profile = null
    if (profileStream instanceof PDFStream) {
      try { profile = iccInfo(await decodeStream(doc, profileStream, { limit: 8 * 1024 * 1024 })) } catch { profile = null }
    }
    intents.push({ subtype: subtype.replace(/^GTS_/, ''), condition, profile })
  }
  const order = { CMYK: 0, Spot: 1, DeviceN: 2, RGB: 3, Gray: 4, Lab: 5 }
  return {
    rows: [...rows.values()].sort((a, b) => (order[a.model] ?? 9) - (order[b.model] ?? 9) || a.label.localeCompare(b.label)),
    spots: [...spots],
    models,
    perPage,
    intents,
  }
}

// ── Attachments ─────────────────────────────────────────────────────────────

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i

/** A file name that is safe to save: no folders, no control or reserved characters. */
export function safeFileName(name, fallback = 'attachment') {
  let base = String(name || '').split(/[\\/]/).pop() || ''
  base = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_').replace(/[\u202A-\u202E\u2066-\u2069\u200E\u200F]/g, '').replace(/^[\s.]+|[\s.]+$/g, '')
  if (!base) base = fallback
  if (WINDOWS_RESERVED.test(base)) base = `_${base}`
  if (base.length > 150) {
    const dot = base.lastIndexOf('.')
    const ext = dot > 0 && base.length - dot <= 10 ? base.slice(dot) : ''
    base = base.slice(0, 150 - ext.length) + ext
  }
  return base
}

function nameTreeLeaves(doc, node, out = [], depth = 0, seen = new Set()) {
  const dict = resolve(doc, node)
  if (!(dict instanceof PDFDict) || depth > 32 || seen.has(dict)) return out
  seen.add(dict)
  const names = arrayItems(doc, get(doc, dict, 'Names'))
  const raw = resolve(doc, dict.get(PDFName.of('Names')))
  for (let i = 0; i + 1 < names.length; i += 2) {
    out.push({ key: textOf(names[i]) || '', value: names[i + 1], ref: raw instanceof PDFArray ? raw.get(i + 1) : undefined })
  }
  for (const kid of arrayItems(doc, get(doc, dict, 'Kids'))) nameTreeLeaves(doc, kid, out, depth + 1, seen)
  return out
}

/** The embedded files: [{ name, description, mime, size, created, modified, where, stream, ref }]. */
export function listAttachments(doc) {
  const found = []
  const seen = new Set()
  const addSpec = (spec, where, fallbackName) => {
    const fs = resolve(doc, spec)
    if (!(fs instanceof PDFDict)) return
    const ef = get(doc, fs, 'EF')
    const raw = ef instanceof PDFDict ? (ef.get(PDFName.of('UF')) || ef.get(PDFName.of('F'))) : undefined
    const stream = resolve(doc, raw)
    if (!(stream instanceof PDFStream)) return
    const key = keyOf(raw, stream)
    if (seen.has(key)) return
    seen.add(key)
    const params = get(doc, stream, 'Params')
    const name = textOf(get(doc, fs, 'UF')) || textOf(get(doc, fs, 'F')) || fallbackName || 'attachment'
    found.push({
      name,
      description: textOf(get(doc, fs, 'Desc')) || '',
      mime: (nameText(get(doc, stream, 'Subtype')) || '').replace(/#2F/gi, '/'),
      size: numberOf(get(doc, params, 'Size')),
      created: formatPdfDate(textOf(get(doc, params, 'CreationDate'))),
      modified: formatPdfDate(textOf(get(doc, params, 'ModDate'))),
      where,
      stream,
    })
  }
  const names = get(doc, doc.catalog, 'Names')
  for (const leaf of nameTreeLeaves(doc, get(doc, names, 'EmbeddedFiles'))) addSpec(leaf.value, 'Document', leaf.key)
  for (const spec of arrayItems(doc, get(doc, doc.catalog, 'AF'))) addSpec(spec, 'Document')
  pagesOf(doc).forEach((page, index) => {
    for (const annot of arrayItems(doc, page.node.get(PDFName.of('Annots')))) {
      if (nameText(get(doc, annot, 'Subtype')) === 'FileAttachment') addSpec(get(doc, annot, 'FS'), `Page ${index + 1} (comment)`)
    }
  })
  return found
}

// ── Where the bytes go ──────────────────────────────────────────────────────

export const SIZE_CATEGORIES = {
  images: 'Images',
  fonts: 'Fonts',
  content: 'Page content',
  annotations: 'Comments and form fields',
  attachments: 'Attachments',
  metadata: 'XMP metadata',
  profiles: 'Colour profiles',
  thumbnails: 'Page thumbnails',
  other: 'Other data',
}

function streamRoleBySelf(doc, stream) {
  const type = nameText(get(doc, stream, 'Type'))
  const subtype = nameText(get(doc, stream, 'Subtype'))
  if (subtype === 'Image') return 'images'
  if (type === 'Metadata' || subtype === 'XML') return 'metadata'
  if (type === 'EmbeddedFile') return 'attachments'
  if (['Type1C', 'CIDFontType0C', 'OpenType'].includes(subtype) || get(doc, stream, 'Length1') !== undefined) return 'fonts'
  if (type === 'CMap') return 'fonts'
  return null
}

/**
 * Splits the file size into categories and lists the largest streams.
 * Stream data is counted exactly (its bytes in the file); everything else (dictionaries,
 * text strings, cross-reference tables and older versions of edited objects) is the remainder.
 */
export function sizeReport(doc, fileSize) {
  const roles = new Map() // key → { role, where: Set(page indexes), label }
  const setRole = (raw, obj, role, pageIndex, label) => {
    if (!(obj instanceof PDFStream)) return
    const key = keyOf(raw, obj)
    if (!roles.has(key)) roles.set(key, { role: streamRoleBySelf(doc, obj) || role, pages: new Set(), label, stream: obj })
    const r = roles.get(key)
    if (pageIndex !== undefined) r.pages.add(pageIndex)
    if (!r.label && label) r.label = label
  }

  // Walk from each page with a role that depends on the path.
  const walk = (raw, role, pageIndex, depth, seen) => {
    const obj = resolve(doc, raw)
    if (obj === undefined || depth > 40) return
    const key = keyOf(raw, obj)
    if (seen.has(key)) return
    seen.add(key)
    if (obj instanceof PDFStream) setRole(raw, obj, role, pageIndex)
    const dict = dictOf(obj)
    if (dict) {
      for (const [k, v] of dict.entries()) {
        const name = k.decodeText()
        if (name === 'Parent' || name === 'P' || name === 'Dest' || name === 'D' || name === 'StructParent') continue
        let next = role
        if (name === 'Font' || name === 'FontDescriptor' || name === 'DescendantFonts' || name === 'ToUnicode' || /^FontFile/.test(name) || name === 'CharProcs') next = 'fonts'
        else if (name === 'Annots' || name === 'AP' || name === 'AcroForm') next = 'annotations'
        else if (name === 'Thumb') next = 'thumbnails'
        else if (name === 'Metadata') next = 'metadata'
        else if (name === 'EF' || name === 'EmbeddedFiles') next = 'attachments'
        else if (name === 'ColorSpace' && role !== 'images') next = 'profiles'
        else if (name === 'DestOutputProfile') next = 'profiles'
        else if (name === 'Contents' && role === 'content') next = 'content'
        else if (name === 'SMask' || name === 'Mask') next = role === 'images' ? 'images' : role
        walk(v, next, pageIndex, depth + 1, seen)
      }
    } else if (obj instanceof PDFArray) {
      for (let i = 0; i < obj.size(); i++) walk(obj.get(i), role, pageIndex, depth + 1, seen)
    }
  }
  pagesOf(doc).forEach((page, index) => {
    const node = page.node
    const contents = node.get(PDFName.of('Contents'))
    const target = resolve(doc, contents)
    const list = target instanceof PDFArray ? Array.from({ length: target.size() }, (_, i) => target.get(i)) : [contents]
    for (const raw of list) {
      const s = resolve(doc, raw)
      setRole(raw, s, 'content', index, `Page ${index + 1} drawing instructions`)
    }
    const found = inherited(doc, node, 'Resources')
    const resources = found instanceof PDFDict ? found : undefined
    const xobjects = get(doc, resources, 'XObject')
    if (xobjects instanceof PDFDict) {
      for (const [, raw] of xobjects.entries()) {
        const x = resolve(doc, raw)
        const subtype = nameText(get(doc, x, 'Subtype'))
        if (x instanceof PDFStream) setRole(raw, x, subtype === 'Image' ? 'images' : 'content', index)
      }
    }
    walk(resources, 'content', index, 0, new Set())
    for (const key of ['Annots', 'Thumb', 'Metadata']) walk(node.get(PDFName.of(key)), key === 'Annots' ? 'annotations' : key === 'Thumb' ? 'thumbnails' : 'metadata', index, 0, new Set())
  })
  walk(doc.catalog, 'other', undefined, 0, new Set())

  const totals = Object.fromEntries(Object.keys(SIZE_CATEGORIES).map(k => [k, { bytes: 0, count: 0 }]))
  const items = []
  let streamBytes = 0
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue
    const key = keyOf(ref, obj)
    const info = roles.get(key) || { role: streamRoleBySelf(doc, obj) || 'other', pages: new Set() }
    const role = SIZE_CATEGORIES[info.role] ? info.role : 'other'
    const bytes = obj.contents.length
    streamBytes += bytes
    totals[role].bytes += bytes
    totals[role].count++
    items.push({ ref: ref.toString(), role, bytes, pages: [...info.pages], label: info.label || '', stream: obj })
  }
  const structure = Math.max(0, fileSize - streamBytes)
  items.sort((a, b) => b.bytes - a.bytes)
  return { totals, structure, streamBytes, fileSize, items }
}

/** A one-line description of a stream for the "largest items" list. */
export function describeStream(doc, item, fonts) {
  const s = item.stream
  const filters = filtersOf(doc, s)
  const codec = filters.includes('DCTDecode') ? 'JPEG' : filters.includes('JPXDecode') ? 'JPEG 2000' : filters.includes('JBIG2Decode') ? 'JBIG2' : filters.includes('CCITTFaxDecode') ? 'fax (CCITT)' : filters.includes('FlateDecode') ? 'compressed' : filters.length ? filters.join(', ') : 'uncompressed'
  if (item.role === 'images') {
    const w = numberOf(get(doc, s, 'Width'))
    const h = numberOf(get(doc, s, 'Height'))
    const color = imageColorLabel(doc, s).label
    return `Image ${w ?? '?'}×${h ?? '?'} px, ${codec}, ${color}`
  }
  if (item.role === 'fonts') {
    const font = fonts?.get(item.stream)
    return font ? `Font file: ${font}` : 'Font data'
  }
  if (item.role === 'content') return item.label || `Drawing instructions (${codec})`
  if (item.role === 'metadata') return 'XMP metadata'
  if (item.role === 'attachments') return 'Attached file'
  if (item.role === 'profiles') return 'ICC colour profile'
  if (item.role === 'thumbnails') return 'Page thumbnail image'
  if (item.role === 'annotations') return 'Appearance of a comment or form field'
  return `Data stream (${codec})`
}

// ── Document facts ──────────────────────────────────────────────────────────

const INFO_FIELDS = ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer', 'CreationDate', 'ModDate', 'Trapped']

/** The document information dictionary as [key, text] pairs (dates formatted), custom keys included. */
export function infoEntries(doc) {
  const info = resolve(doc, doc.context.trailerInfo.Info)
  if (!(info instanceof PDFDict)) return []
  const out = []
  for (const [k, v] of info.entries()) {
    const key = k.decodeText()
    const raw = textOf(resolve(doc, v))
    if (raw === null || raw === '') continue
    out.push([key, /Date$/.test(key) ? formatPdfDate(raw) : raw])
  }
  out.sort((a, b) => {
    const ia = INFO_FIELDS.indexOf(a[0])
    const ib = INFO_FIELDS.indexOf(b[0])
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a[0].localeCompare(b[0])
  })
  return out
}

/** The XMP metadata packet of the catalog as text ('' when there is none or it cannot be read). */
export async function xmpText(doc) {
  const stream = get(doc, doc.catalog, 'Metadata')
  if (!(stream instanceof PDFStream)) return ''
  try {
    return new TextDecoder().decode(await decodeStream(doc, stream, { limit: 16 * 1024 * 1024 }))
  } catch {
    return ''
  }
}

/** PDF/A, PDF/UA and PDF/X claims found in XMP metadata and the information dictionary. */
export function standardsClaimed(xmp, info = []) {
  const out = []
  const attr = (ns, key) => xmp.match(new RegExp(`${ns}:${key}\\s*=\\s*["']([^"']+)["']`))?.[1] || xmp.match(new RegExp(`<${ns}:${key}>([^<]+)</${ns}:${key}>`))?.[1]
  const aPart = attr('pdfaid', 'part')
  if (aPart) out.push(`PDF/A-${aPart}${(attr('pdfaid', 'conformance') || '').toLowerCase()}`)
  const uaPart = attr('pdfuaid', 'part')
  if (uaPart) out.push(`PDF/UA-${uaPart}`)
  const x = attr('pdfxid', 'GTS_PDFXVersion') || info.find(([k]) => k === 'GTS_PDFXVersion')?.[1]
  if (x) out.push(x.trim())
  const e = attr('pdfe', 'ISO_PDFEVersion')
  if (e) out.push(e.trim())
  return out
}

function countOutline(doc, first) {
  let count = 0
  const stack = [first]
  const seen = new Set()
  while (stack.length && count < 100000) {
    let node = resolve(doc, stack.pop())
    while (node instanceof PDFDict && !seen.has(node)) {
      seen.add(node)
      count++
      const child = node.get(PDFName.of('First'))
      if (child) stack.push(child)
      node = resolve(doc, node.get(PDFName.of('Next')))
    }
  }
  return count
}

// The action types of PDF 32000 (plus Adobe's rich media one): a dictionary whose /S is one of
// these is an action, wherever it is stored.
const ACTION_TYPES = new Set([
  'GoTo', 'GoToR', 'GoToE', 'GoToDp', 'Launch', 'Thread', 'URI', 'Sound', 'Movie', 'Hide', 'Named', 'SubmitForm',
  'ResetForm', 'ImportData', 'JavaScript', 'SetOCGState', 'Rendition', 'Trans', 'GoTo3DView', 'RichMediaExecute',
])

/** A script: a JavaScript action, or any action that carries a /JS script (Rendition actions can). */
const isScript = (doc, d) => d instanceof PDFDict && (nameText(get(doc, d, 'S')) === 'JavaScript' || d.has(PDFName.of('JS')))

/** An action and every action that follows it through /Next (single or arrays, any depth, loops cut). */
function actionChain(doc, action, limit = 100000) {
  const out = []
  const seen = new Set()
  const stack = [action]
  while (stack.length && out.length < limit) {
    const a = resolve(doc, stack.pop())
    if (!(a instanceof PDFDict) || seen.has(a)) continue
    seen.add(a)
    out.push(a)
    const next = get(doc, a, 'Next')
    if (next instanceof PDFArray) for (let i = next.size() - 1; i >= 0; i--) stack.push(next.get(i))
    else if (next !== undefined) stack.push(next)
  }
  return out
}

/** Bookmarks: every outline item, following /First and /Next (loops cut). */
function outlineItems(doc, first, limit = 100000) {
  const out = []
  const seen = new Set()
  const stack = [first]
  while (stack.length && out.length < limit) {
    let node = resolve(doc, stack.pop())
    while (node instanceof PDFDict && !seen.has(node) && out.length < limit) {
      seen.add(node)
      out.push(node)
      const child = node.get(PDFName.of('First'))
      if (child) stack.push(child)
      node = resolve(doc, node.get(PDFName.of('Next')))
    }
  }
  return out
}

/**
 * Where a PDF can run JavaScript. Every object the file still uses is searched for scripts (any
 * dictionary with /S /JavaScript or a /JS entry, at any depth), and each script found is named by
 * where it runs: when the file opens, as a document script, on document or page events, in
 * bookmarks, links, form fields and buttons, other annotations, or elsewhere in the file. Scripts
 * in an XFA form's XML are looked for too.
 * Returns { places: [[label, count]], total, actions: Set of action types used anywhere, xfa: 'none' | 'checked' | 'unread' }.
 */
export async function javaScriptPlaces(doc) {
  const places = new Map()
  const counted = new Set()
  const actions = new Set()
  const add = (label, n = 1) => { if (n) places.set(label, (places.get(label) || 0) + n) }
  const walk = (label, action) => {
    let n = 0
    for (const a of actionChain(doc, action)) {
      const type = nameText(get(doc, a, 'S'))
      if (type && ACTION_TYPES.has(type)) actions.add(type)
      if (isScript(doc, a) && !counted.has(a)) { counted.add(a); n++ }
    }
    add(label, n)
  }
  const events = (label, aa) => { if (aa instanceof PDFDict) for (const [, v] of aa.entries()) walk(label, v) }
  const catalog = doc.catalog
  walk('runs when the file opens', get(doc, catalog, 'OpenAction'))
  for (const leaf of nameTreeLeaves(doc, get(doc, get(doc, catalog, 'Names'), 'JavaScript'))) walk('document script', leaf.value)
  events('runs on document events (closing, saving or printing)', get(doc, catalog, 'AA'))
  const outlines = get(doc, catalog, 'Outlines')
  if (outlines instanceof PDFDict) for (const item of outlineItems(doc, outlines.get(PDFName.of('First')))) walk('in bookmarks', get(doc, item, 'A'))
  // Form fields: scripts on fields themselves (calculate, format, validate, keystroke), which may
  // sit on a parent field that is not an annotation of any page.
  const acro = get(doc, catalog, 'AcroForm')
  const fields = arrayItems(doc, get(doc, acro, 'Fields'))
  const seenFields = new Set()
  while (fields.length && seenFields.size < 200000) {
    const field = fields.pop()
    if (!(field instanceof PDFDict) || seenFields.has(field)) continue
    seenFields.add(field)
    walk('in form fields and buttons', get(doc, field, 'A'))
    events('in form fields and buttons', get(doc, field, 'AA'))
    fields.push(...arrayItems(doc, get(doc, field, 'Kids')))
  }
  for (const page of pagesOf(doc)) {
    events('runs when a page opens or closes', get(doc, page.node, 'AA'))
    for (const annot of arrayItems(doc, page.node.get(PDFName.of('Annots')))) {
      const type = nameText(get(doc, annot, 'Subtype'))
      const label = type === 'Link' ? 'in links' : type === 'Widget' ? 'in form fields and buttons' : 'in other annotations'
      walk(label, get(doc, annot, 'A'))
      events(label, get(doc, annot, 'AA'))
    }
  }
  // Everything else the file uses: scripts in places not listed above (and in unusual actions).
  const live = reachableRefs(doc)
  let elsewhere = 0
  const visit = (obj, depth) => {
    if (depth > 64) return
    const dict = obj instanceof PDFStream ? obj.dict : obj
    if (dict instanceof PDFDict) {
      const type = nameText(dict.get(PDFName.of('S')))
      if (type && ACTION_TYPES.has(type)) actions.add(type)
      if (isScript(doc, dict) && !counted.has(dict)) { counted.add(dict); elsewhere++ }
      for (const [, v] of dict.entries()) if (v instanceof PDFDict || v instanceof PDFArray) visit(v, depth + 1)
    } else if (obj instanceof PDFArray) {
      for (let i = 0; i < obj.size(); i++) { const v = obj.get(i); if (v instanceof PDFDict || v instanceof PDFArray) visit(v, depth + 1) }
    }
  }
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) if (live.has(ref.toString())) visit(obj, 0)
  add('elsewhere in the file', elsewhere)
  // XFA forms keep their scripts in XML packets.
  let xfa = 'none'
  const xfaEntry = get(doc, acro, 'XFA')
  if (xfaEntry !== undefined) {
    xfa = 'checked'
    const streams = xfaEntry instanceof PDFStream ? [xfaEntry] : arrayItems(doc, xfaEntry).filter(v => v instanceof PDFStream)
    let scripts = 0
    for (const stream of streams) {
      try {
        const text = new TextDecoder('latin1').decode(await decodeStream(doc, stream, { limit: 64 * 1024 * 1024 }))
        scripts += (text.match(/<script\b/gi) || []).length
      } catch {
        xfa = 'unread'
      }
    }
    add('in the XFA form', scripts)
  }
  const list = [...places.entries()]
  return { places: list, total: list.reduce((n, [, c]) => n + c, 0), actions, xfa }
}

function formFieldCount(doc, fields) {
  let count = 0
  let signatures = 0
  let signed = 0
  const stack = arrayItems(doc, fields)
  const seen = new Set()
  while (stack.length && count < 100000) {
    const f = stack.pop()
    if (!(f instanceof PDFDict) || seen.has(f)) continue
    seen.add(f)
    const kids = arrayItems(doc, get(doc, f, 'Kids'))
    const named = get(doc, f, 'T') !== undefined
    if (named || !kids.length) {
      // A terminal field has no named kids.
      const namedKids = kids.filter(k => get(doc, k, 'T') !== undefined)
      if (!namedKids.length) {
        count++
        if (nameText(get(doc, f, 'FT')) === 'Sig') { signatures++; if (get(doc, f, 'V')) signed++ }
      }
    }
    stack.push(...kids)
  }
  return { count, signatures, signed }
}

/** Overall facts about the document for the inspector. */
export async function documentFacts(doc, bytes) {
  const catalog = doc.catalog
  const pages = pagesOf(doc)
  const info = infoEntries(doc)
  const xmp = await xmpText(doc)
  const annotations = new Map()
  let links = 0
  const uris = []
  pages.forEach(page => {
    for (const a of arrayItems(doc, page.node.get(PDFName.of('Annots')))) {
      const type = nameText(get(doc, a, 'Subtype')) || 'Unknown'
      annotations.set(type, (annotations.get(type) || 0) + 1)
      if (type === 'Link') {
        links++
        const uri = textOf(get(doc, get(doc, a, 'A'), 'URI'))
        if (uri && uris.length < 2000) uris.push(uri)
      }
    }
  })
  // Scripts and actions anywhere in the file (bookmarks, form fields, media actions included).
  const scripts = await javaScriptPlaces(doc)
  const actions = scripts.actions
  const count = label => scripts.places.find(([l]) => l === label)?.[1] || 0
  const acro = get(doc, catalog, 'AcroForm')
  const fields = acro instanceof PDFDict ? formFieldCount(doc, get(doc, acro, 'Fields')) : { count: 0, signatures: 0, signed: 0 }
  const xfa = acro instanceof PDFDict && get(doc, acro, 'XFA') !== undefined
  const outlines = get(doc, catalog, 'Outlines')
  const bookmarks = outlines instanceof PDFDict ? countOutline(doc, outlines.get(PDFName.of('First'))) : 0
  const markInfo = get(doc, catalog, 'MarkInfo')
  const tagged = (get(doc, markInfo, 'Marked') instanceof PDFBool && get(doc, markInfo, 'Marked').asBoolean()) || get(doc, catalog, 'StructTreeRoot') !== undefined
  const ocp = get(doc, catalog, 'OCProperties')
  const layers = arrayItems(doc, get(doc, ocp, 'OCGs')).length
  const pageLabels = get(doc, catalog, 'PageLabels') !== undefined
  const lang = textOf(get(doc, catalog, 'Lang')) || ''
  const attachments = listAttachments(doc).length
  const objects = doc.context.enumerateIndirectObjects()
  let images = 0
  let fontDicts = 0
  for (const [, obj] of objects) {
    if (obj instanceof PDFStream && nameText(get(doc, obj, 'Subtype')) === 'Image') images++
    else if (obj instanceof PDFDict && nameText(get(doc, obj, 'Type')) === 'Font' && nameText(get(doc, obj, 'Subtype')) !== 'CIDFontType0' && nameText(get(doc, obj, 'Subtype')) !== 'CIDFontType2') fontDicts++
  }
  const sizes = new Map()
  for (const page of pages) {
    const g = pageGeometry(doc, page)
    const label = `${paperName(g.width, g.height) || formatSize(g.width, g.height, 'mm')} ${orientationOf(g.width, g.height).toLowerCase()}`
    sizes.set(label, (sizes.get(label) || 0) + 1)
  }
  const idArr = arrayItems(doc, doc.context.trailerInfo.ID)
  const id = idArr[0] instanceof PDFHexString || idArr[0] instanceof PDFString
    ? Array.from(idArr[0].asBytes(), b => b.toString(16).padStart(2, '0')).join('')
    : ''
  return {
    pages: pages.length, info, xmp, standards: standardsClaimed(xmp, info), annotations, links, uris,
    javascript: {
      // The places as [label, count] pairs (see javaScriptPlaces), and the older yes/no summary.
      places: scripts.places, total: scripts.total, xfa: scripts.xfa,
      document: count('document script'), openAction: count('runs when the file opens') > 0,
      annotations: count('in links') + count('in form fields and buttons') + count('in other annotations') + count('runs when a page opens or closes') > 0,
      catalog: count('runs on document events (closing, saving or printing)') > 0,
    },
    actions, fields, xfa, bookmarks, tagged, layers, pageLabels, lang, attachments, images, fontDicts, sizes, id,
    objects: objects.length, bytes,
  }
}

// ── Version ─────────────────────────────────────────────────────────────────

/**
 * Features the file uses with the PDF version that introduced them:
 * [{ feature, since, found }]. `extra` holds facts found elsewhere (encryption).
 */
export function versionFeatures(doc, bytes, { encryption } = {}) {
  const catalog = doc.catalog
  const features = []
  const add = (feature, since, found) => { if (found) features.push({ feature, since }) }
  add('Compressed object streams', '1.5', scanBytes(bytes, /\/Type\s*\/ObjStm\b/g).length > 0)
  add('Cross-reference streams', '1.5', scanBytes(bytes, /\/Type\s*\/XRef\b/g).length > 0)
  let transparency = false
  let jpx = false
  let jbig2 = false
  let embeddedFiles = false
  let optional = get(doc, catalog, 'OCProperties') !== undefined
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    const dict = dictOf(obj)
    if (!dict) continue
    const group = get(doc, dict, 'Group')
    if (group instanceof PDFDict && nameText(get(doc, group, 'S')) === 'Transparency') transparency = true
    if (get(doc, dict, 'SMask') instanceof PDFStream || (get(doc, dict, 'SMask') instanceof PDFDict)) transparency = true
    const ca = numberOf(get(doc, dict, 'ca'))
    const CA = numberOf(get(doc, dict, 'CA'))
    if ((ca !== null && ca < 1) || (CA !== null && CA < 1)) transparency = true
    if (obj instanceof PDFStream) {
      const filters = filtersOf(doc, obj)
      if (filters.includes('JPXDecode')) jpx = true
      if (filters.includes('JBIG2Decode')) jbig2 = true
      if (nameText(get(doc, obj, 'Type')) === 'EmbeddedFile') embeddedFiles = true
    }
    if (get(doc, dict, 'OC') !== undefined) optional = true
  }
  add('Transparency', '1.4', transparency)
  add('JBIG2 images', '1.4', jbig2)
  add('JPEG 2000 images', '1.5', jpx)
  add('Layers (optional content)', '1.5', optional)
  add('Attached files', '1.3', embeddedFiles)
  const acro = get(doc, catalog, 'AcroForm')
  add('XFA forms', '1.5', acro instanceof PDFDict && get(doc, acro, 'XFA') !== undefined)
  if (encryption) {
    // AES-256 came with Adobe's extensions to PDF 1.7: level 3 (revision 5), then level 8
    // (revision 6, which PDF 2.0 adopted). qpdf, and so Filezard's password tools, write
    // revision 6 files as "PDF 1.7, extension level 8", which readers of 1.7 with it accept.
    const since = encryption.method === 'AES-256' ? (encryption.R === 5 ? '1.7 (Adobe extension level 3)' : '1.7 (Adobe extension level 8; standard in 2.0)') : encryption.method === 'AES-128' ? '1.6' : encryption.method.startsWith('RC4 128') ? '1.4' : '1.1'
    features.push({ feature: `${encryption.method} encryption`, since })
  }
  return features
}

// ── Structure ───────────────────────────────────────────────────────────────

const short = (s, n = 70) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

/** A one-line summary of a PDF object. */
export function objectSummary(doc, obj) {
  if (obj === undefined) return 'missing'
  if (obj instanceof PDFRef) return obj.toString()
  if (obj instanceof PDFName) return `/${nameText(obj)}`
  if (obj instanceof PDFString || obj instanceof PDFHexString) return JSON.stringify(short(textOf(obj) || ''))
  if (obj instanceof PDFNumber) return String(obj.asNumber())
  if (obj instanceof PDFBool) return String(obj.asBoolean())
  if (obj === PDFNull) return 'null'
  if (obj instanceof PDFArray) {
    const n = obj.size()
    if (n <= 6 && Array.from({ length: n }, (_, i) => obj.get(i)).every(v => v instanceof PDFNumber || v instanceof PDFName || v instanceof PDFRef)) {
      return `[${Array.from({ length: n }, (_, i) => objectSummary(doc, obj.get(i))).join(' ')}]`
    }
    return `array (${n} item${n === 1 ? '' : 's'})`
  }
  if (obj instanceof PDFStream) {
    const filters = filtersOf(doc, obj)
    const len = obj instanceof PDFRawStream ? obj.contents.length : 0
    const type = nameText(get(doc, obj, 'Type')) || nameText(get(doc, obj, 'Subtype'))
    return `stream${type ? ` /${type}` : ''} (${len.toLocaleString('en-US')} bytes${filters.length ? `, ${filters.join(' + ')}` : ''})`
  }
  if (obj instanceof PDFDict) {
    const type = nameText(get(doc, obj, 'Type'))
    const subtype = nameText(get(doc, obj, 'Subtype'))
    return `dictionary${type ? ` /${type}` : ''}${subtype ? ` /${subtype}` : ''} (${obj.keys().length} key${obj.keys().length === 1 ? '' : 's'})`
  }
  return obj?.constructor?.name || 'unknown'
}

/**
 * The object tree from the trailer as indented text lines. Each indirect object is expanded
 * once; later mentions say where it was shown. Long arrays are cut.
 */
export function structureLines(doc, { depth: maxDepth = 3, maxLines = 4000, root } = {}) {
  const lines = []
  const shown = new Set()
  let cut = false
  const push = line => {
    if (lines.length >= maxLines) { cut = true; return false }
    lines.push(line)
    return true
  }
  const visit = (label, raw, prefix, isLast, depth) => {
    if (cut) return
    const obj = resolve(doc, raw)
    const branch = depth === 0 ? '' : `${prefix}${isLast ? '└─ ' : '├─ '}`
    const childPrefix = depth === 0 ? '' : `${prefix}${isLast ? '   ' : '│  '}`
    const refText = raw instanceof PDFRef ? `${raw.toString()} → ` : ''
    if (raw instanceof PDFRef && shown.has(raw.toString())) {
      push(`${branch}${label}: ${raw.toString()} (shown above)`)
      return
    }
    if (raw instanceof PDFRef) shown.add(raw.toString())
    const expandable = obj instanceof PDFDict || obj instanceof PDFStream || obj instanceof PDFArray
    if (!push(`${branch}${label}: ${refText}${objectSummary(doc, obj)}`)) return
    if (!expandable) return
    if (depth >= maxDepth) {
      return
    }
    if (obj instanceof PDFArray) {
      const n = obj.size()
      const limit = Math.min(n, 12)
      for (let i = 0; i < limit; i++) visit(`[${i}]`, obj.get(i), childPrefix, i === limit - 1 && n <= limit, depth + 1)
      if (n > limit) push(`${childPrefix}└─ … ${n - limit} more`)
      return
    }
    const dict = dictOf(obj)
    const entries = dict.entries().filter(([k]) => k.decodeText() !== 'Parent')
    entries.forEach(([k, v], i) => visit(`/${k.decodeText()}`, v, childPrefix, i === entries.length - 1, depth + 1))
  }
  if (root) visit(root.label, root.value, '', true, 0)
  else {
    const trailer = doc.context.trailerInfo
    push('Trailer')
    const keys = [['Root', trailer.Root], ['Info', trailer.Info]].filter(([, v]) => v)
    keys.forEach(([k, v], i) => visit(`/${k}`, v, '', i === keys.length - 1, 1))
  }
  return { lines, cut }
}

/** Counts of objects by type ("Page", "Font /TrueType", "XObject /Image", "stream", …). */
export function objectTypeCounts(doc) {
  const counts = new Map()
  let streams = 0
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    let label
    if (obj instanceof PDFStream) {
      streams++
      const type = nameText(get(doc, obj, 'Type'))
      const subtype = nameText(get(doc, obj, 'Subtype'))
      label = type || subtype ? `${type || 'stream'}${subtype ? ` /${subtype}` : ''} (stream)` : 'Stream without a type'
    } else if (obj instanceof PDFDict) {
      const type = nameText(get(doc, obj, 'Type'))
      const subtype = nameText(get(doc, obj, 'Subtype'))
      label = type ? `${type}${subtype ? ` /${subtype}` : ''}` : subtype ? `(no type) /${subtype}` : 'Dictionary without a type'
    } else if (obj instanceof PDFArray) label = 'Array'
    else label = obj?.constructor?.name?.replace(/^PDF/, '') || 'Other'
    counts.set(label, (counts.get(label) || 0) + 1)
  }
  return { counts: [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])), streams }
}

/** A readable preview of decoded stream data: text when it looks like text, else a hex dump. */
export function streamPreview(data, { max = 4096 } = {}) {
  const part = data.subarray(0, max)
  let printable = 0
  for (const b of part) if ((b >= 0x20 && b < 0x7f) || b === 0x0a || b === 0x0d || b === 0x09) printable++
  const more = data.length > max ? `\n… ${(data.length - max).toLocaleString('en-US')} more bytes` : ''
  if (part.length && printable / part.length > 0.9) {
    return new TextDecoder('latin1').decode(part).replace(/[^\x09\x0a\x0d\x20-\x7e]/g, '.') + more
  }
  const rows = []
  for (let i = 0; i < Math.min(part.length, 1024); i += 16) {
    const slice = part.subarray(i, i + 16)
    const hex = Array.from(slice, b => b.toString(16).padStart(2, '0')).join(' ').padEnd(47)
    const ascii = Array.from(slice, b => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.')).join('')
    rows.push(`${i.toString(16).padStart(8, '0')}  ${hex}  ${ascii}`)
  }
  return rows.join('\n') + (data.length > 1024 ? `\n… ${(data.length - 1024).toLocaleString('en-US')} more bytes` : '')
}

export { StreamTooLargeError }
