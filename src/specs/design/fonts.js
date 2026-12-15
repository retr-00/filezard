// Font pairing (logic for FontPairingTool): heading and body font stacks built
// only from fonts that are already on people's devices (they come with an
// operating system or are often installed on it), so nothing is downloaded.
// Each stack lists close alternatives for Windows, macOS, iOS, Android and
// Linux, then a generic family; visitors see the first one they have, and the
// generic family's default font when they have none (see pairingOnDevice).
// Inter is left out: Filezard's own pages load it as their interface font, so a
// stack with Inter would preview (and be detected) as Inter on every device.
export const PAGE_FONTS = ['Inter']

export const FONT_STACKS = {
  system: { label: 'System UI sans', fonts: ['system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'Helvetica Neue', 'Noto Sans', 'Liberation Sans', 'Arial'], generic: 'sans-serif' },
  grotesque: { label: 'Neo-grotesque sans', fonts: ['Helvetica Neue', 'Helvetica', 'Arial Nova', 'Nimbus Sans', 'Roboto', 'Arial'], generic: 'sans-serif' },
  humanist: { label: 'Humanist sans', fonts: ['Seravek', 'Gill Sans Nova', 'Gill Sans', 'Ubuntu', 'Calibri', 'Source Sans Pro', 'DejaVu Sans'], generic: 'sans-serif' },
  geometric: { label: 'Geometric sans', fonts: ['Avenir Next', 'Avenir', 'Montserrat', 'Century Gothic', 'Corbel', 'URW Gothic', 'Futura'], generic: 'sans-serif' },
  rounded: { label: 'Rounded sans', fonts: ['ui-rounded', 'SF Pro Rounded', 'Hiragino Maru Gothic ProN', 'Arial Rounded MT Bold', 'Nunito', 'Quicksand', 'Comfortaa'], generic: 'sans-serif' },
  // DIN Condensed comes before DIN Alternate: Apple devices have both, and only the first is narrow.
  condensed: { label: 'Condensed (industrial)', fonts: ['Bahnschrift', 'DIN Condensed', 'DIN Alternate', 'Roboto Condensed', 'Franklin Gothic Medium', 'Arial Narrow', 'Nimbus Sans Narrow'], generic: 'sans-serif' },
  classic: { label: 'Classic serif', fonts: ['Georgia', 'Cambria', 'Times New Roman', 'Times', 'Liberation Serif', 'Noto Serif'], generic: 'serif' },
  transitional: { label: 'Transitional serif', fonts: ['Charter', 'Bitstream Charter', 'Sitka Text', 'Cambria', 'Georgia'], generic: 'serif' },
  oldstyle: { label: 'Old-style serif', fonts: ['Iowan Old Style', 'Palatino Linotype', 'Palatino', 'URW Palladio L', 'P052', 'Book Antiqua'], generic: 'serif' },
  didone: { label: 'Didone (high contrast serif)', fonts: ['Didot', 'Bodoni 72', 'Bodoni MT', 'Noto Serif Display', 'Times New Roman'], generic: 'serif' },
  slab: { label: 'Slab serif', fonts: ['Rockwell', 'Rockwell Nova', 'Roboto Slab', 'DejaVu Serif', 'Sitka Small'], generic: 'serif' },
  mono: { label: 'Monospace', fonts: ['ui-monospace', 'SF Mono', 'Cascadia Code', 'Consolas', 'Menlo', 'DejaVu Sans Mono', 'Liberation Mono'], generic: 'monospace' },
  handwritten: { label: 'Handwritten', fonts: ['Segoe Print', 'Bradley Hand', 'Chalkboard SE', 'Comic Neue', 'Comic Sans MS'], generic: 'cursive' },
}

export const PAIRINGS = [
  { value: 'editorial', label: 'Editorial: old-style serif + humanist sans', heading: 'oldstyle', body: 'humanist', weight: 700, note: 'A bookish serif for headlines with a calm, open sans for reading on screens.' },
  { value: 'modern', label: 'Modern product: grotesque + system sans', heading: 'grotesque', body: 'system', weight: 800, note: 'Heavy neutral sans headings over the device interface font: clean and quick to read in apps.' },
  { value: 'classic', label: 'Classic: transitional serif throughout', heading: 'transitional', body: 'transitional', weight: 700, note: 'A sturdy serif for both, as in printed books and long articles.' },
  { value: 'contrast', label: 'High contrast: didone + grotesque', heading: 'didone', body: 'grotesque', weight: 700, note: 'Fashion-magazine headlines over a plain sans; keep headings large.' },
  { value: 'friendly', label: 'Friendly: rounded sans + humanist sans', heading: 'rounded', body: 'humanist', weight: 800, note: 'Soft, approachable headings for apps, children’s content and casual brands.' },
  { value: 'technical', label: 'Technical: monospace + grotesque', heading: 'mono', body: 'grotesque', weight: 700, note: 'Code-like headings for developer tools and documentation.' },
  { value: 'sturdy', label: 'Sturdy: slab serif + system sans', heading: 'slab', body: 'system', weight: 700, note: 'Strong, blocky headlines with an easy-going body font.' },
  { value: 'geometric', label: 'Geometric sans + transitional serif', heading: 'geometric', body: 'transitional', weight: 700, note: 'Crisp geometric headings with a readable serif for longer text.' },
  { value: 'industrial', label: 'Industrial: condensed + system sans', heading: 'condensed', body: 'system', weight: 700, note: 'Tall, narrow headings in capitals save space on dashboards and posters.', uppercase: true },
  { value: 'handmade', label: 'Handmade: handwritten + old-style serif', heading: 'handwritten', body: 'oldstyle', weight: 400, note: 'A personal, informal touch for invitations, menus and craft brands.' },
  { value: 'custom', label: 'Choose my own' },
]

// Family names that are keywords, written without quotes.
const KEYWORDS = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'math', 'emoji', '-apple-system', 'BlinkMacSystemFont'])

/** A CSS font-family value: names with spaces or digits are quoted, keywords are not. */
export function fontFamilyCss(fonts, generic) {
  const list = [...fonts, generic].filter(Boolean)
  return [...new Set(list)].map(name => (KEYWORDS.has(name) || /^[A-Za-z-]+$/.test(name) ? name : `"${name.replace(/"/g, '')}"`)).join(', ')
}

/** The heading and body stacks for a set of options. */
export function resolvePairing(o) {
  const pairing = PAIRINGS.find(p => p.value === o.pairing) || PAIRINGS[0]
  const custom = pairing.value === 'custom'
  const headingId = custom ? o.headingStack : pairing.heading
  const bodyId = custom ? o.bodyStack : pairing.body
  const heading = FONT_STACKS[headingId] || FONT_STACKS.system
  const body = FONT_STACKS[bodyId] || FONT_STACKS.system
  return {
    heading: { id: headingId, ...heading, css: fontFamilyCss(heading.fonts, heading.generic) },
    body: { id: bodyId, ...body, css: fontFamilyCss(body.fonts, body.generic) },
    weight: custom ? Number(o.headingWeight) : pairing.weight,
    uppercase: custom ? !!o.uppercase : !!pairing.uppercase,
    note: custom ? '' : pairing.note,
  }
}

/** Size in px of the second, smaller heading: used by the preview and for h2 in the CSS. */
export function smallHeadingSize(headingSize) {
  return Math.max(16, Math.round(Number(headingSize) * 0.55))
}

/**
 * Size in px for h3 in the CSS. The heading rules cover h1, h2 and h3, so h3 needs a size too:
 * left alone it takes the browser's 1.17em of the body size and can come out larger than h2.
 * It sits halfway between the body text and h2, and is never larger than h2.
 */
export function thirdHeadingSize(headingSize, bodySize) {
  const h2 = smallHeadingSize(headingSize)
  const body = Math.round(Number(bodySize))
  return Math.min(h2, Math.max(body, Math.round((h2 + body) / 2)))
}

/** CSS for headings and body text, with the sizes the preview shows. */
export function pairingCss(o) {
  const p = resolvePairing(o)
  const headingRules = [
    `  font-family: ${p.heading.css};`,
    `  font-weight: ${p.weight};`,
    '  line-height: 1.2;',
  ]
  if (p.uppercase) headingRules.push('  text-transform: uppercase;', '  letter-spacing: 0.04em;')
  return [
    `h1, h2, h3 {\n${headingRules.join('\n')}\n}`,
    `h1 {\n  font-size: ${Math.round(o.headingSize)}px;\n}`,
    `h2 {\n  font-size: ${smallHeadingSize(o.headingSize)}px;\n}`,
    `h3 {\n  font-size: ${thirdHeadingSize(o.headingSize, o.bodySize)}px;\n}`,
    `body {\n  font-family: ${p.body.css};\n  font-size: ${Math.round(o.bodySize)}px;\n  line-height: ${Number(o.lineHeight)};\n}`,
  ].join('\n\n')
}

// ── What one device shows ───────────────────────────────────────────────────

/** The first font of a list that the device has (has(name) says so), or null when it has none. */
export function firstAvailable(fonts, has) {
  return fonts.find(name => has(name)) ?? null
}

const GENERIC_NOTES = {
  'system-ui': 'this device’s interface font',
  '-apple-system': 'the Apple system font',
  'ui-monospace': 'the system monospace font',
  'ui-rounded': 'the system rounded font',
}

/** Words for the font a device uses from a stack: its name, or the default of the generic family. */
export function describeDeviceFont(font, generic) {
  if (!font) return `your browser’s default ${generic} font`
  return GENERIC_NOTES[font] ? `${font} (${GENERIC_NOTES[font]})` : font
}

/**
 * What one device shows for a pairing (from resolvePairing). Nothing is downloaded, so a
 * device that has no font of a stack shows the default font of the stack's generic family,
 * and the preview then does not look like the pairing's name. The component measures the
 * device's fonts and passes:
 *   has(name)       true when the device has that font
 *   sameFace(a, b)  true when two font-family values draw the same letters on the device
 *                   (optional; without it two values match only when they are the same name)
 * Returns the font used for headings and for body text (null: none of the stack) and
 * warnings in plain words for what the preview cannot show on this device.
 */
export function pairingOnDevice(pairing, { has, sameFace = (a, b) => a === b }) {
  const heading = firstAvailable(pairing.heading.fonts, has)
  const body = firstAvailable(pairing.body.fonts, has)
  const sameStack = pairing.heading.id === pairing.body.id
  const warnings = []
  const missing = (stack, what, verb) => `This device has none of the ${stack.label} fonts, so ${what} ${verb} shown in its default ${stack.generic} font.`
  if (sameStack) {
    if (!heading) warnings.push(missing(pairing.heading, 'headings and body text', 'are'))
  } else {
    if (!heading) warnings.push(missing(pairing.heading, 'headings', 'are'))
    if (!body) warnings.push(missing(pairing.body, 'body text', 'is'))
    if (sameFace(heading || pairing.heading.generic, body || pairing.body.generic)) {
      warnings.push('Headings and body text look the same on this device, so this pairing shows as a single font here.')
    }
  }
  return { heading, body, warnings }
}

const STACK_CHOICES = Object.entries(FONT_STACKS).map(([value, s]) => ({ value, label: s.label }))

export const fontPairingOptions = [
  { key: 'pairing', label: 'Pairing', type: 'select', default: 'editorial', choices: PAIRINGS.map(({ value, label }) => ({ value, label })), wide: true },
  { key: 'headingStack', label: 'Heading font', type: 'select', default: 'geometric', choices: STACK_CHOICES, show: o => o.pairing === 'custom' },
  { key: 'bodyStack', label: 'Body font', type: 'select', default: 'classic', choices: STACK_CHOICES, show: o => o.pairing === 'custom' },
  {
    key: 'headingWeight', label: 'Heading weight', type: 'select', default: 700, show: o => o.pairing === 'custom',
    choices: [{ value: 400, label: 'Regular (400)' }, { value: 600, label: 'Semibold (600)' }, { value: 700, label: 'Bold (700)' }, { value: 800, label: 'Extra bold (800)' }, { value: 900, label: 'Black (900)' }],
  },
  { key: 'uppercase', label: 'Headings in capitals', type: 'toggle', default: false, show: o => o.pairing === 'custom' },
  { key: 'headingSize', label: 'Heading size', type: 'range', min: 20, max: 72, default: 40, unit: 'px' },
  { key: 'bodySize', label: 'Body size', type: 'range', min: 12, max: 24, default: 17, unit: 'px' },
  { key: 'lineHeight', label: 'Body line height', type: 'range', min: 1.1, max: 2, step: 0.05, default: 1.6 },
  { key: 'headingText', label: 'Heading text', type: 'text', default: 'Quietly brilliant ideas', wide: true },
  { key: 'bodyText', label: 'Body text', type: 'textarea', rows: 3, default: 'Good typography is invisible: it lets the reader move through the words without noticing the letters. Pair a distinctive face for headings with a calm one for paragraphs, and keep lines between 50 and 75 characters long.' },
]
