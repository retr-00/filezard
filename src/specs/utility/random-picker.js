// Random picker (TextTool spec): pick winners from a list, shuffle it, or split
// it into teams. Every choice uses crypto.getRandomValues with rejection sampling.
import { formatNumber } from '../util.js'
import { randomBelow, sample, shuffle, defaultSource } from './random.js'

export const MAX_ENTRIES = 100000

/** Entries from the input: one per line, or split on commas too. Blank entries are dropped. */
export function parseEntries(input, { split = 'lines', dedupe = false } = {}) {
  const parts = String(input ?? '').split(split === 'commas' ? /\r\n|\r|\n|,/ : /\r\n|\r|\n/)
  const entries = parts.map(p => p.trim()).filter(Boolean)
  if (!dedupe) return entries
  const seen = new Set()
  return entries.filter(e => {
    const key = e.toLocaleLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** `count` winners in the order drawn; with repeats, an entry can win more than once. */
export function pickWinners(entries, count, { repeats = false } = {}, next = defaultSource) {
  if (repeats) return Array.from({ length: count }, () => entries[randomBelow(entries.length, next)])
  return sample(entries, count, next)
}

/** Shuffles, then deals entries round-robin so team sizes differ by at most one. */
export function makeTeams(entries, teamCount, next = defaultSource) {
  const teams = Array.from({ length: teamCount }, () => [])
  shuffle(entries, next).forEach((entry, i) => teams[i % teamCount].push(entry))
  return teams
}

const MODES = [
  { value: 'pick', label: 'Pick winners' },
  { value: 'shuffle', label: 'Shuffle the whole list' },
  { value: 'teams', label: 'Split into teams' },
]

const numbered = items => items.map((item, i) => `${i + 1}. ${item}`).join('\n')

export const randomPicker = {
  input: {
    label: 'Entries',
    placeholder: 'One name or item per line…',
    sample: 'Amara\nBen\nChloé\nDev\nEmma\nFinn\nGrace\nHiro\nIsla\nJonas',
    rows: 8,
  },
  options: [
    { key: 'mode', label: 'What to do', type: 'select', default: 'pick', choices: MODES },
    { key: 'count', label: 'How many to pick', type: 'number', min: 1, max: 1000, step: 1, default: 1, show: v => v.mode === 'pick' },
    { key: 'teams', label: 'Number of teams', type: 'number', min: 2, max: 100, step: 1, default: 2, show: v => v.mode === 'teams' },
    { key: 'repeats', label: 'An entry can be picked more than once', type: 'toggle', default: false, show: v => v.mode === 'pick' },
    { key: 'dedupe', label: 'Count repeated entries once', type: 'toggle', default: false, help: 'When off, an entry listed twice has twice the chance.' },
    {
      key: 'split', label: 'Entries are separated by', type: 'select', default: 'lines',
      choices: [{ value: 'lines', label: 'New lines' }, { value: 'commas', label: 'New lines or commas' }],
    },
  ],
  live: false,
  actionLabel: 'Pick at random',
  output: { label: 'Result', rows: 6, filename: 'random-pick.txt' },
  run(input, o) {
    const entries = parseEntries(input, o)
    if (!entries.length) return { output: '', note: 'Add some entries first, one per line.' }
    if (entries.length > MAX_ENTRIES) return { output: '', error: `That is more than ${formatNumber(MAX_ENTRIES)} entries. Split the list into smaller parts.` }
    const total = { label: 'Entries', value: formatNumber(entries.length) }
    if (o.mode === 'shuffle') {
      return { output: numbered(shuffle(entries)), stats: [total] }
    }
    if (o.mode === 'teams') {
      const teamCount = Math.round(Number(o.teams) || 2)
      if (teamCount > entries.length) return { output: '', error: `There are only ${formatNumber(entries.length)} entries, not enough for ${teamCount} teams.` }
      const teams = makeTeams(entries, teamCount)
      const sizes = teams.map(t => t.length)
      const sizeText = Math.min(...sizes) === Math.max(...sizes) ? String(sizes[0]) : `${Math.min(...sizes)}–${Math.max(...sizes)}`
      return {
        output: teams.map((team, i) => `Team ${i + 1}: ${team.join(', ')}`).join('\n'),
        stats: [total, { label: 'Teams', value: String(teamCount) }, { label: 'People per team', value: sizeText }],
      }
    }
    const count = Math.round(Number(o.count) || 1)
    if (!o.repeats && count > entries.length) {
      return { output: '', error: `You asked for ${formatNumber(count)} winners but there ${entries.length === 1 ? 'is only 1 entry' : `are only ${formatNumber(entries.length)} entries`}. Pick fewer, or allow repeats.` }
    }
    const winners = pickWinners(entries, count, o)
    return {
      output: count === 1 ? winners[0] : numbered(winners),
      stats: [total, { label: count === 1 ? 'Winner' : 'Picked', value: count === 1 ? winners[0] : formatNumber(count) }],
    }
  },
}
