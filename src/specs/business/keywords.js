// Job keyword matcher (TextTool spec, kind "stats").
// Pulls the words and two-word phrases a job ad repeats, then checks which of them
// appear in a résumé. It measures plain keyword overlap; it is not an applicant
// tracking system score, and it only knows English filler words.
import { formatNumber } from '../util.js'

export const MAX_CHARS = 100000

// English function words plus words that fill most job ads without saying what the job needs.
const STOPWORDS = new Set(`
a about above across after again against all almost along already also although always am among an and another any anyone anything are
around as at be became because become becomes been before being below best better between beyond both but by can cannot could did do does
doing done down during each either else enough etc even ever every few for from further get gets getting give given go goes going had has
have having he her here hers herself him himself his how however i if in into is it its itself just least less let like likely made make
makes making many may me might more most much must my myself near need needed needs neither never no nor not now of off often on once one
only onto or other others otherwise our ours ourselves out over own per perhaps please quite rather really same see seem seems several shall
she should since so some something sometimes such than that the their theirs them themselves then there these they this those though through
throughout thus to together too toward towards under until up upon us use used uses using very via want wants was way ways we well were what
whatever when where whether which while who whom whose why will with within without would yet you your yours yourself yourselves
dont doesnt isnt arent wont cant youll youre were weve theyll theyre its ive id e.g i.e eg ie
ability able applicant applicants application apply benefit benefits candidate candidates career company competitive day days description
duties duty employee employees employer environment equal excellent exciting experience experienced fast full great help highly hire hiring
ideal include included includes including job join key level looking love main minimum new offer opportunity opportunities paced part passion
passionate plus position preferred primary proven range regardless related relevant required requirement requirements responsibilities
responsibility responsible role roles salary seeking skill skills status strong successful team teams time track understanding various
wide work working year years
advanced basic build building built clear comfortable create creating daily deep deliver delivering demonstrated drive driving ensure
ensuring expert expertise familiar familiarity findings good handson have know knowledge monthly nice proficiency proficient provide
providing review reviewed solid weekly write writing written
`.trim().split(/\s+/))

const TOKEN = /(?<![\p{L}\p{N}])\.?[\p{L}\p{N}](?:[\p{L}\p{N}]|[.&'’/-](?=[\p{L}\p{N}])|[+#])*/gu

/** Splits "testing/QA" into two words but keeps short pairs such as "A/B", "CI/CD" and "UI/UX" whole. */
function splitSlashes(raw, index) {
  if (!raw.includes('/')) return [{ raw, index }]
  const parts = raw.split('/')
  if (parts.every(p => p.length <= 2)) return [{ raw, index }]
  const out = []
  let offset = index
  for (const part of parts) {
    if (part) out.push({ raw: part, index: offset })
    offset += part.length + 1
  }
  return out
}

/** "runn" → "run", "plann" → "plan"; "skill" and "pass" keep their double letter. */
const undouble = w => (/([b-df-hj-km-rtv-z])\1$/.test(w) ? w.slice(0, -1) : w)

/**
 * Normalised form used for matching, the same for the job ad and the résumé:
 * lower case, no possessive 's, apostrophes, hyphens or slashes ("front-end" =
 * "frontend", "A/B" = "ab"), plurals ("companies" = "company", "business" keeps its
 * s) and a light stem for verb forms ("testing" = "tests", "managed" = "manage").
 * Stems are only compared, never shown.
 */
export function normalizeWord(word) {
  // "APIs", "KPIs": the plural of an abbreviation.
  if (/^[A-Z0-9]{2,}s$/.test(word)) return word.slice(0, -1).toLowerCase()
  let w = word.toLowerCase().replace(/['’]s$/, '').replace(/['’/-]/g, '')
  if (/[+#.&]/.test(w)) return w
  if (w.length > 4 && w.endsWith('ies')) w = `${w.slice(0, -3)}y`
  else if (/(ss|us|is)$/.test(w)) return w
  else if (w.length > 4 && /(sses|ches|shes|xes|zes)$/.test(w)) w = w.slice(0, -2)
  else if (w.length > 3 && w.endsWith('s')) w = w.slice(0, -1)
  if (w.length > 5 && w.endsWith('ing')) w = undouble(w.slice(0, -3))
  else if (w.length > 4 && w.endsWith('ed')) w = undouble(w.endsWith('ied') ? `${w.slice(0, -3)}y` : w.slice(0, -2))
  if (w.length > 3 && w.endsWith('e')) w = w.slice(0, -1)
  return w
}

/** Words of a text with their position: [{ raw, norm, index, end }]. Numbers and single letters are skipped. */
export function tokenize(text) {
  const tokens = []
  for (const m of text.matchAll(TOKEN)) {
    for (const { raw, index } of splitSlashes(m[0], m.index)) {
      if (!/\p{L}/u.test(raw)) continue
      if (raw.replace(/[^\p{L}\p{N}+#]/gu, '').length < 2) continue
      tokens.push({ raw, norm: normalizeWord(raw), index, end: index + raw.length })
    }
  }
  return tokens
}

const isStopword = (token, extra) => STOPWORDS.has(token.raw.toLowerCase()) || STOPWORDS.has(token.norm) || extra.has(token.norm)

/** True when only spaces or tabs separate two tokens (no punctuation or line break). */
const adjacent = (text, a, b) => /^[ \t]+$/.test(text.slice(a.end, b.index))

function countInto(map, key, display, position) {
  const entry = map.get(key)
  if (entry) {
    entry.count++
    entry.forms.set(display, (entry.forms.get(display) || 0) + 1)
  } else {
    map.set(key, { count: 1, first: position, forms: new Map([[display, 1]]) })
  }
}

/** The way a keyword is written most often in the ad (keeps "JavaScript" and "AWS"). */
const bestForm = forms => [...forms.entries()].sort((a, b) => b[1] - a[1])[0][0]

const capitalised = raw => /^\.?\p{Lu}/u.test(raw)

/** True when a token starts a line, a sentence or a list item (where capitals say nothing). */
function startsSentence(text, token) {
  const before = text.slice(Math.max(0, token.index - 40), token.index).replace(/[ \t]+$/, '')
  return !before || /[.!?:;\n•*–—(-]$/.test(before)
}

/**
 * Keywords of a job ad, most important first: [{ key, label, count, phrase }].
 * Phrases are two neighbouring keywords that appear together at least twice, or once
 * as a capitalised name in the middle of a sentence ("Power BI", "Google Analytics").
 * Words that only ever appear inside a listed phrase are not listed on their own.
 */
export function extractKeywords(text, { limit = 40, phrases = true, ignore = [] } = {}) {
  const extra = new Set(ignore.map(normalizeWord))
  const tokens = tokenize(text)
  const words = new Map()
  const pairs = new Map()
  const names = new Set()
  tokens.forEach((token, i) => {
    if (isStopword(token, extra)) return
    countInto(words, token.norm, token.raw, i)
    const next = tokens[i + 1]
    if (phrases && next && !isStopword(next, extra) && adjacent(text, token, next)) {
      const key = `${token.norm} ${next.norm}`
      countInto(pairs, key, `${token.raw} ${next.raw}`, i)
      if (capitalised(token.raw) && capitalised(next.raw) && !startsSentence(text, token)) names.add(key)
    }
  })
  const keywords = []
  const covered = new Map()
  for (const [key, entry] of pairs) {
    if (entry.count < 2 && !names.has(key)) continue
    keywords.push({ key, label: bestForm(entry.forms), count: entry.count, phrase: true, weight: entry.count * 1.5, first: entry.first })
    for (const part of key.split(' ')) covered.set(part, (covered.get(part) || 0) + entry.count)
  }
  for (const [key, entry] of words) {
    if ((covered.get(key) || 0) >= entry.count) continue
    keywords.push({ key, label: bestForm(entry.forms), count: entry.count, phrase: false, weight: entry.count, first: entry.first })
  }
  keywords.sort((a, b) => b.weight - a.weight || a.first - b.first)
  return { keywords: keywords.slice(0, limit), words: tokens.length }
}

/** Counts of single words, phrases and joined phrases ("front end" also counts as "frontend") in a text. */
export function indexText(text) {
  const tokens = tokenize(text)
  const words = new Map()
  const pairs = new Map()
  const bump = (map, key) => map.set(key, (map.get(key) || 0) + 1)
  tokens.forEach((token, i) => {
    bump(words, token.norm)
    const next = tokens[i + 1]
    if (next && adjacent(text, token, next)) {
      bump(pairs, `${token.norm} ${next.norm}`)
      bump(words, `${token.norm}${next.norm}`)
    }
  })
  return { words, pairs, count: tokens.length }
}

/** How often a keyword appears in an indexed text. */
export function occurrences(keyword, index) {
  if (keyword.phrase) return (index.pairs.get(keyword.key) || 0) + (index.words.get(keyword.key.replace(' ', '')) || 0)
  return index.words.get(keyword.key) || 0
}

/** Compares a résumé with a job ad. */
export function matchKeywords(resume, jobAd, options = {}) {
  const { keywords, words } = extractKeywords(jobAd, options)
  const index = indexText(resume)
  const rows = keywords.map(k => ({ ...k, inResume: occurrences(k, index) }))
  const found = rows.filter(r => r.inResume > 0)
  const totalWeight = rows.reduce((s, r) => s + r.weight, 0)
  const foundWeight = found.reduce((s, r) => s + r.weight, 0)
  return {
    rows,
    found: found.length,
    missing: rows.length - found.length,
    overlap: rows.length ? (found.length / rows.length) * 100 : 0,
    weighted: totalWeight ? (foundWeight / totalWeight) * 100 : 0,
    jobWords: words,
    resumeWords: index.count,
  }
}

const parseIgnore = text => String(text || '').split(/[,;\n]+/).map(s => s.trim()).filter(Boolean)

const SAMPLE_JOB = `Data Analyst, Retail Insights

We are looking for a data analyst to join our insights team. You will build dashboards in Tableau or Power BI, write SQL queries against our data warehouse and present findings to store managers and other stakeholders.

What you will need:
- 3+ years of data analysis in retail or e-commerce
- Advanced SQL and Excel
- Python (pandas) for data cleaning and automation
- A/B testing and statistical analysis
- Clear communication with non-technical stakeholders

Nice to have: dbt, Snowflake, Google Analytics. SQL queries are reviewed weekly with the data analyst team.`

const SAMPLE_RESUME = `Jordan Lee, Data Analyst

Analyst with four years of experience turning retail sales data into decisions.

Experience
- Built weekly sales dashboards in Tableau used by 40 store managers
- Wrote SQL queries and Python scripts to clean and join data from three systems
- Ran A/B tests on email campaigns and presented the results to stakeholders

Skills: SQL, Python, Excel, Tableau, statistics, ecommerce reporting`

export const jobKeywordMatcher = {
  input: {
    label: 'Your résumé (paste the text)',
    placeholder: 'Paste the text of your résumé or cover letter…',
    rows: 10,
    accept: '.txt,.md,text/plain',
    sample: SAMPLE_RESUME,
    sampleOptions: { jobDescription: SAMPLE_JOB },
  },
  options: [
    { key: 'jobDescription', label: 'Job description', type: 'textarea', rows: 8, default: '', placeholder: 'Paste the job ad here…' },
    { key: 'show', label: 'Show', type: 'select', default: 'all', choices: [{ value: 'all', label: 'All keywords' }, { value: 'missing', label: 'Missing from my résumé' }, { value: 'found', label: 'Already in my résumé' }] },
    { key: 'limit', label: 'Keywords to check', type: 'number', default: 40, min: 5, max: 200, step: 5 },
    { key: 'phrases', label: 'Include two-word phrases', type: 'toggle', default: true },
    { key: 'ignore', label: 'Words to ignore', type: 'text', default: '', placeholder: 'e.g. company name, city', help: 'Separate with commas' },
  ],
  runOnEmpty: true,
  output: false,
  run(input, options) {
    const job = String(options.jobDescription || '')
    if (!job.trim()) return { note: 'Paste the job description into the box below to see which of its keywords your résumé uses.' }
    const cut = job.length > MAX_CHARS || input.length > MAX_CHARS
    const result = matchKeywords(input.slice(0, MAX_CHARS), job.slice(0, MAX_CHARS), {
      limit: options.limit, phrases: options.phrases, ignore: parseIgnore(options.ignore),
    })
    if (!result.rows.length) return { note: 'No keywords were found in the job description. It may be too short, or not in English.' }
    const hasResume = input.trim().length > 0
    const status = r => (!hasResume ? '—' : r.inResume > 0 ? 'Found' : 'Missing')
    const shown = result.rows.filter(r => !hasResume || options.show === 'all' || (options.show === 'found') === (r.inResume > 0))
    const table = {
      columns: ['Keyword', 'Times in job ad', 'Times in résumé', 'Status'],
      rows: shown.map(r => [r.label, String(r.count), hasResume ? String(r.inResume) : '—', status(r)]),
    }
    const notes = []
    if (cut) notes.push(`Only the first ${formatNumber(MAX_CHARS)} characters of each text were compared.`)
    if (!hasResume) {
      return {
        stats: [{ label: 'Keywords in the job ad', value: result.rows.length }, { label: 'Words in the job ad', value: formatNumber(result.jobWords) }],
        table,
        note: ['Paste your résumé in the first box to see which of these keywords it already uses.', ...notes].join(' '),
      }
    }
    const missing = result.rows.filter(r => r.inResume === 0).slice(0, 10).map(r => r.label)
    if (missing.length) notes.unshift(`Most repeated keywords you do not use yet: ${missing.join(', ')}. Add them only where they are true for you.`)
    else notes.unshift('Your résumé uses every keyword in this list.')
    return {
      stats: [
        { label: 'Keyword overlap', value: `${formatNumber(result.overlap, 0)}%`, hint: 'Share of the listed keywords found' },
        { label: 'Found', value: `${result.found} of ${result.rows.length}` },
        { label: 'Missing', value: result.missing },
        { label: 'Weighted overlap', value: `${formatNumber(result.weighted, 0)}%`, hint: 'Counts repeated keywords more' },
        { label: 'Words in the job ad', value: formatNumber(result.jobWords) },
        { label: 'Words in your résumé', value: formatNumber(result.resumeWords) },
      ],
      table: shown.length ? table : null,
      note: notes.join(' '),
    }
  },
}
