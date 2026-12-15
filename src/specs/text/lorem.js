// Lorem ipsum placeholder text, built from words of Cicero's "De finibus
// bonorum et malorum" (45 BC, public domain) as typesetters have done for
// centuries. Randomness here is decoration, so Math.random is fine; tests pass
// their own source of numbers.
import { numberOption, formatCount } from './spec-utils.js'
import { countWords } from './stats.js'

const OPENING = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit.'

export const WORDS = (
  'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua ' +
  'enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat duis aute irure in ' +
  'reprehenderit voluptate velit esse cillum fugiat nulla pariatur excepteur sint occaecat cupidatat non proident sunt culpa ' +
  'qui officia deserunt mollit anim id est laborum perspiciatis unde omnis iste natus error voluptatem accusantium doloremque ' +
  'laudantium totam rem aperiam eaque ipsa quae ab illo inventore veritatis quasi architecto beatae vitae dicta explicabo ' +
  'nemo ipsam quia voluptas aspernatur aut odit fugit consequuntur magni dolores eos ratione sequi nesciunt neque porro ' +
  'quisquam dolorem adipisci numquam eius modi tempora incidunt magnam quaerat'
).split(' ')

const pick = (list, random) => list[Math.floor(random() * list.length) % list.length]
const between = (lo, hi, random) => lo + (Math.floor(random() * (hi - lo + 1)) % (hi - lo + 1))
const capitalize = word => word.charAt(0).toUpperCase() + word.slice(1)

export function sentence(random = Math.random) {
  const length = between(6, 14, random)
  const words = []
  for (let i = 0; i < length; i++) words.push(pick(WORDS, random))
  // An occasional comma after the third to sixth word.
  if (length > 8 && random() < 0.5) {
    const at = between(2, 5, random)
    words[at] += ','
  }
  return `${capitalize(words.join(' '))}.`
}

export function paragraph(random = Math.random, sentences = between(4, 7, random)) {
  return Array.from({ length: sentences }, () => sentence(random)).join(' ')
}

/**
 * unit: paragraphs | sentences | words; count: how many; lorem: open with the classic sentence;
 * format: text | html. Returns the text.
 */
export function generateLorem({ unit = 'paragraphs', count = 3, lorem = true, format = 'text' } = {}, random = Math.random) {
  const n = Math.max(1, Math.trunc(count))
  let blocks
  if (unit === 'words') {
    const words = lorem ? OPENING.replace(/[.,]/g, '').toLowerCase().split(' ') : []
    while (words.length < n) words.push(pick(WORDS, random))
    const text = words.slice(0, n).join(' ')
    blocks = [`${capitalize(text)}.`]
  } else if (unit === 'sentences') {
    const sentences = Array.from({ length: n }, () => sentence(random))
    if (lorem) sentences[0] = OPENING
    blocks = [sentences.join(' ')]
  } else {
    blocks = Array.from({ length: n }, () => paragraph(random))
    if (lorem) blocks[0] = `${OPENING} ${blocks[0]}`
  }
  if (format === 'html') return blocks.map(b => `<p>${b}</p>`).join('\n')
  return blocks.join('\n\n')
}

const LIMITS = { paragraphs: 100, sentences: 500, words: 10000 }

export const loremIpsum = {
  input: false,
  regenerate: 'New text',
  options: [
    { key: 'unit', label: 'Generate', type: 'select', default: 'paragraphs', choices: [{ value: 'paragraphs', label: 'Paragraphs' }, { value: 'sentences', label: 'Sentences' }, { value: 'words', label: 'Words' }] },
    { key: 'count', label: 'How many', type: 'number', default: 3, min: 1, max: 10000, step: 1 },
    { key: 'lorem', label: 'Start with “Lorem ipsum dolor sit amet…”', type: 'toggle', default: true },
    { key: 'format', label: 'Format', type: 'select', default: 'text', choices: [{ value: 'text', label: 'Plain text' }, { value: 'html', label: 'HTML paragraphs (<p>)' }] },
  ],
  output: { label: 'Placeholder text', rows: 12, filename: 'lorem-ipsum.txt' },
  run(_input, options) {
    const limit = LIMITS[options.unit] || 100
    const requested = Math.trunc(numberOption(options.count, 3, 1))
    const count = Math.min(requested, limit)
    const output = generateLorem({ ...options, count })
    return {
      output,
      // HTML paragraphs download as an .html file.
      ...(options.format === 'html' ? { filename: 'lorem-ipsum.html', type: 'text/html' } : { filename: 'lorem-ipsum.txt', type: 'text/plain' }),
      stats: [{ label: 'Words', value: formatCount(countWords(output.replace(/<\/?p>/g, ' '))) }],
      note: requested > limit ? `Limited to ${formatCount(limit)} ${options.unit} at a time.` : undefined,
    }
  },
}
