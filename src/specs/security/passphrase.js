// Passphrase generator (TextTool generator spec): random words from ./wordlist.js,
// picked with crypto.getRandomValues and rejection sampling (./random.js).
import { numberOption, formatNumber } from '../util.js'
import { randomIndices, randomInt, strengthLabel, formatBits } from './random.js'
import { WORDS } from './wordlist.js'

const SEPARATORS = { hyphen: '-', space: ' ', period: '.', underscore: '_', comma: ',', none: '' }

/**
 * Entropy in bits of a passphrase made with these options: each word is one of
 * `listSize`, each random-digit separator one of 10, and the extra digit one of 10
 * on one of the words.
 */
export function passphraseEntropy({ words = 6, separator = 'hyphen', number = false } = {}, listSize = WORDS.length) {
  let bits = words * Math.log2(listSize)
  if (separator === 'digit') bits += (words - 1) * Math.log2(10)
  if (number) bits += Math.log2(10) + Math.log2(words)
  return bits
}

/** One passphrase. `source` and `list` are for tests. */
export function makePassphrase({ words = 6, separator = 'hyphen', capitalize = 'lower', number = false } = {}, source, list = WORDS) {
  const parts = randomIndices(words, list.length, source).map(i => list[i])
  if (capitalize === 'title') parts.forEach((w, i) => { parts[i] = w[0].toUpperCase() + w.slice(1) })
  if (number) {
    const at = randomInt(parts.length, source)
    parts[at] += String(randomInt(10, source))
  }
  if (separator === 'digit') {
    const digits = randomIndices(parts.length - 1, 10, source)
    return parts.map((part, i) => (i === 0 ? part : digits[i - 1] + part)).join('')
  }
  return parts.join(SEPARATORS[separator] ?? '-')
}

export const passphraseGenerator = {
  input: false,
  regenerate: 'New passphrase',
  monospace: true,
  options: [
    { key: 'words', label: 'Words', type: 'range', min: 3, max: 12, step: 1, default: 6, wide: true },
    {
      key: 'separator', label: 'Between words', type: 'select', default: 'hyphen',
      choices: [
        { value: 'hyphen', label: 'Hyphen (-)' },
        { value: 'space', label: 'Space' },
        { value: 'period', label: 'Full stop (.)' },
        { value: 'underscore', label: 'Underscore (_)' },
        { value: 'comma', label: 'Comma (,)' },
        { value: 'digit', label: 'A random digit' },
        { value: 'none', label: 'Nothing' },
      ],
    },
    {
      key: 'capitalize', label: 'Letters', type: 'select', default: 'lower',
      choices: [{ value: 'lower', label: 'all lowercase' }, { value: 'title', label: 'Capitalize Each Word' }],
    },
    { key: 'number', label: 'Add a digit to one word', type: 'toggle', default: false, help: 'For sites that insist on a number.' },
    { key: 'count', label: 'How many', type: 'number', min: 1, max: 20, step: 1, default: 1 },
  ],
  output: { label: 'Passphrases', rows: 3, filename: 'passphrases.txt' },
  run(_input, o) {
    const words = Math.round(numberOption(o.words, 6, 3, 12))
    const count = Math.round(numberOption(o.count, 1, 1, 20))
    const settings = { ...o, words }
    const lines = Array.from({ length: count }, () => makePassphrase(settings))
    const bits = passphraseEntropy(settings)
    const runTogether = o.separator === 'none' && o.capitalize !== 'title'
    return {
      output: lines.join('\n'),
      stats: [
        { label: 'Entropy', value: formatBits(bits) },
        { label: 'Strength', value: strengthLabel(bits) },
        { label: 'Word list', value: `${formatNumber(WORDS.length)} words` },
      ],
      note: runTogether
        ? 'With nothing between lowercase words, two different picks can read the same, so the real strength is a little lower. Capitals or a separator avoid this.'
        : undefined,
    }
  },
}
