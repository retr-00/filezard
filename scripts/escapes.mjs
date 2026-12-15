// Characters that must be written as \u escapes in source files (rule 12 in docs/adding-tools.md).
// They end lines inside JavaScript, reorder text (bidi controls), join or change glyphs without
// being seen, or look like ordinary spaces. scripts/fix-escapes.mjs rewrites them in .js files;
// scripts/check-part.mjs reports them in every source file.
export const SPECIAL_RANGES = [
  [0x00a0, 0x00a0], [0x00ad, 0x00ad], [0x0300, 0x036f], [0x061c, 0x061c], [0x115f, 0x1160], [0x1680, 0x1680],
  [0x180e, 0x180e], [0x2000, 0x200f], [0x2028, 0x202f], [0x205f, 0x206f], [0x20d0, 0x20ff], [0x2800, 0x2800],
  [0x3000, 0x3000], [0x3164, 0x3164], [0xfe00, 0xfe0f], [0xfeff, 0xfeff], [0xffa0, 0xffa0], [0xfffd, 0xfffd],
  [0xe0000, 0xe007f],
]

export const isSpecial = cp => SPECIAL_RANGES.some(([a, b]) => cp >= a && cp <= b)

const PICTOGRAPHIC = /\p{Extended_Pictographic}/u
const MODIFIER = /\p{Emoji_Modifier}/u

/**
 * Emoji are allowed as typed: U+FE0F after an emoji or keycap base, U+20E3 in keycaps
 * (1\uFE0F\u20E3) and U+200D joining two emoji (👩\u200D💻). These do not hide anything in code.
 */
function partOfEmoji(chars, i) {
  const cp = chars[i].codePointAt(0)
  const prev = chars[i - 1] || ''
  const next = chars[i + 1] || ''
  if (cp === 0xfe0f) return PICTOGRAPHIC.test(prev) || /^[0-9#*]$/.test(prev)
  if (cp === 0x20e3) return prev === '\uFE0F' || /^[0-9#*]$/.test(prev)
  if (cp === 0x200d) return (PICTOGRAPHIC.test(prev) || MODIFIER.test(prev) || prev === '\uFE0F') && PICTOGRAPHIC.test(next)
  return false
}

/** First special character in a source text, or null: { line, column, cp }. */
export function findSpecial(src) {
  const chars = Array.from(src)
  let line = 1
  let column = 0
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]
    column++
    if (ch === '\n') { line++; column = 0; continue }
    const cp = ch.codePointAt(0)
    if (isSpecial(cp) && !partOfEmoji(chars, i)) return { line, column, cp }
  }
  return null
}

const hex = cp => cp.toString(16).toUpperCase()

/** The text with every special character written as a \u escape, and how many were changed. */
export function escapeSpecial(src) {
  let out = ''
  let changed = 0
  for (const ch of src) {
    const cp = ch.codePointAt(0)
    if (isSpecial(cp)) {
      out += cp > 0xffff ? `\\u{${hex(cp)}}` : `\\u${hex(cp).padStart(4, '0')}`
      changed++
    } else out += ch
  }
  return { text: out, changed }
}
