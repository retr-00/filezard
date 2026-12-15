// chmod calculator (CalcTool spec): Unix permissions as octal (755), symbolic
// text (rwxr-xr-x) and chmod commands, in both directions. Covers setuid,
// setgid and the sticky bit, ls -l strings, and symbolic expressions such as
// u+x,go-w applied to a current mode the way chmod applies them.

/** An input problem, with a message that can be shown to the user as is. */
export class ChmodError extends Error {}

export const SETUID = 0o4000
export const SETGID = 0o2000
export const STICKY = 0o1000

const CLASSES = [
  { key: 'u', name: 'Owner', shift: 6, special: SETUID },
  { key: 'g', name: 'Group', shift: 3, special: SETGID },
  { key: 'o', name: 'Others', shift: 0, special: STICKY },
]
const PERMS = [
  { key: 'r', word: 'read', bit: 4 },
  { key: 'w', word: 'write', bit: 2 },
  { key: 'x', word: 'execute', bit: 1 },
]

/**
 * The nine-character permission string, with s/S for setuid and setgid and t/T
 * for the sticky bit (the capital means the execute bit under it is off).
 */
export function toSymbolic(mode) {
  let out = ''
  for (const c of CLASSES) {
    const bits = (mode >> c.shift) & 7
    out += bits & 4 ? 'r' : '-'
    out += bits & 2 ? 'w' : '-'
    const exec = bits & 1
    if (mode & c.special) {
      const letter = c.key === 'o' ? 't' : 's'
      out += exec ? letter : letter.toUpperCase()
    } else out += exec ? 'x' : '-'
  }
  return out
}

/** "755", or four digits when a special bit is set ("4755"); pad gives "0755". */
export function toOctal(mode, { pad = false } = {}) {
  const special = (mode >> 9) & 7
  const base = (mode & 0o777).toString(8).padStart(3, '0')
  return special || pad ? `${special}${base}` : base
}

/** A symbolic chmod argument that sets exactly this mode: u=rwx,g=rx,o=rx. */
export function toChmodSymbolic(mode) {
  return CLASSES.map(c => {
    const bits = (mode >> c.shift) & 7
    let perms = PERMS.filter(p => bits & p.bit).map(p => p.key).join('')
    if (mode & c.special) perms += c.key === 'o' ? 't' : 's'
    return `${c.key}=${perms}`
  }).join(',')
}

const OCTAL = /^0?[0-7]{1,4}$/
const LS = /^([-dlcbps])?([-r][-w][-xsS][-r][-w][-xsS][-r][-w][-xtT])([.+@])?$/
const FILE_TYPES = { '-': 'regular file', d: 'directory', l: 'symbolic link', c: 'character device', b: 'block device', p: 'named pipe', s: 'socket' }

/** True when the text is a symbolic expression (u+x, go-w, a=r) rather than a number or an ls string. */
export function isExpression(text) {
  const s = String(text ?? '').trim()
  return s !== '' && !OCTAL.test(s) && !LS.test(s) && /[-+=]/.test(s)
}

function fromLs(text) {
  const m = text.match(LS)
  const chars = m[2]
  let mode = 0
  CLASSES.forEach((c, i) => {
    const [r, w, x] = chars.slice(i * 3, i * 3 + 3)
    if (r === 'r') mode |= 4 << c.shift
    if (w === 'w') mode |= 2 << c.shift
    if ('xst'.includes(x)) mode |= 1 << c.shift
    if ('sStT'.includes(x)) mode |= c.special
  })
  return { mode, fileType: m[1] ? FILE_TYPES[m[1]] : '' }
}

// Bits each class letter may change (chmod applies s to u and g, t only to o).
const WHO_MASK = { u: 0o4700, g: 0o2070, o: 0o1007 }

/**
 * Applies a symbolic expression ("u=rwx,g+w,o-r", "a+X", "g=u") to a mode.
 * Without u, g, o or a the change applies to everyone; real chmod would also
 * leave out the bits in the umask then.
 */
export function applySymbolic(expression, start) {
  let mode = start
  const notes = new Set()
  for (const raw of String(expression).split(',')) {
    const clause = raw.trim()
    const m = clause.match(/^([ugoa]*)((?:[-+=](?:[ugo]|[rwxXst]*))+)$/)
    if (!m) throw new ChmodError(`"${clause || raw}" is not a symbolic mode. Use who (u, g, o, a), then +, - or =, then letters from rwxXst, as in u+x or go-w.`)
    let who = m[1].replace(/a/g, 'ugo')
    if (!who) { who = 'ugo'; notes.add('umask') }
    const mask = [...new Set(who)].reduce((acc, w) => acc | WHO_MASK[w], 0)
    for (const op of m[2].match(/[-+=](?:[ugo](?![rwxXst])|[rwxXst]*)/g)) {
      const sign = op[0]
      const letters = op.slice(1)
      let value = 0
      if (/^[ugo]$/.test(letters)) {
        const source = CLASSES.find(c => c.key === letters)
        value = ((mode >> source.shift) & 7) * 0o111
      } else {
        for (const ch of letters) {
          if (ch === 'r') value |= 0o444
          else if (ch === 'w') value |= 0o222
          else if (ch === 'x') value |= 0o111
          else if (ch === 'X') { if (mode & 0o111) value |= 0o111; notes.add('X') } // as it stands now, like chmod
          else if (ch === 's') value |= SETUID | SETGID
          else if (ch === 't') value |= STICKY
        }
      }
      const change = value & mask
      if (sign === '+') mode |= change
      else if (sign === '-') mode &= ~change
      else mode = (mode & ~mask) | change
    }
  }
  return { mode: mode & 0o7777, notes: [...notes] }
}

/**
 * Reads 755, 0755, 4755, rwxr-xr-x, -rwxr-xr-x, drwxr-sr-x, or a symbolic
 * expression applied to `start`. Returns { mode, kind, fileType, notes }.
 */
export function parseMode(text, start = 0o644) {
  const s = String(text ?? '').trim()
  if (!s) throw new ChmodError('Enter a mode such as 755, rwxr-xr-x or u=rwx,g=rx,o=r.')
  if (/^\d+$/.test(s)) {
    if (/[89]/.test(s)) throw new ChmodError(`${s} is not an octal mode: each digit goes from 0 to 7.`)
    if (!OCTAL.test(s)) throw new ChmodError(`${s} has too many digits: a mode has three (755) or four with special bits (4755).`)
    return { mode: parseInt(s, 8), kind: 'octal', fileType: '', notes: [] }
  }
  if (LS.test(s)) return { ...fromLs(s), kind: 'ls', notes: [] }
  if (/^[-dlcbps]?[-rwxsStT]{9}[.+@]?$/.test(s)) {
    throw new ChmodError(`"${s}" is not a valid permission string: each group of three reads r, w, then x (or s, S, t, T in the last place).`)
  }
  const { mode, notes } = applySymbolic(s, start)
  return { mode, kind: 'expression', fileType: '', notes }
}

/** Quotes a file name for a POSIX shell when it needs it. */
export function shellQuote(name) {
  const s = String(name ?? '')
  if (/^[\w@%+=:,./-]+$/.test(s)) return s
  return `'${s.replace(/'/g, `'\\''`)}'`
}

function describeClass(mode, c) {
  const bits = (mode >> c.shift) & 7
  const words = PERMS.filter(p => bits & p.bit).map(p => p.word)
  return words.length ? words.join(', ') : 'nothing'
}

const DEFAULT_ON = new Set(['ur', 'uw', 'ux', 'gr', 'gx', 'or', 'ox'])

const tick = v => v.mode !== 'read'

export const chmodCalculator = {
  inputs: [
    {
      key: 'mode', label: 'Start from', type: 'select', default: 'tick', wide: true,
      choices: [{ value: 'tick', label: 'Ticking the permissions' }, { value: 'read', label: 'A mode I have (755, rwxr-xr-x or u+x)' }],
    },
    ...CLASSES.flatMap(c => PERMS.map(p => ({
      key: `${c.key}${p.key}`, label: `${c.name}: ${p.word}`, type: 'toggle', default: DEFAULT_ON.has(`${c.key}${p.key}`), show: tick,
    }))),
    { key: 'setuid', label: 'Set user ID (setuid)', type: 'toggle', default: false, show: tick },
    { key: 'setgid', label: 'Set group ID (setgid)', type: 'toggle', default: false, show: tick },
    { key: 'sticky', label: 'Sticky bit', type: 'toggle', default: false, show: tick },
    {
      key: 'expression', label: 'Mode', type: 'text', default: '644', placeholder: '755, 4755, rwxr-xr-x or u=rwx,g=rx,o=', wide: true,
      help: 'An octal number, an ls -l string, or a symbolic change like u+x,go-w.', show: v => v.mode === 'read',
    },
    {
      key: 'start', label: 'Current mode', type: 'text', default: '644', placeholder: '644',
      help: 'The mode the change starts from.', show: v => v.mode === 'read' && isExpression(v.expression),
    },
    { key: 'file', label: 'File or folder name (for the command)', type: 'text', default: 'script.sh', placeholder: 'script.sh' },
    { key: 'recursive', label: 'Include everything inside a folder (-R)', type: 'toggle', default: false },
  ],
  columns: 3,
  compute(v) {
    let mode = 0
    let fileType = ''
    const notes = []
    if (v.mode === 'read') {
      try {
        let start = 0o644
        if (isExpression(v.expression)) {
          const startText = String(v.start ?? '').trim() || '644'
          const parsedStart = parseMode(startText)
          if (parsedStart.kind === 'expression') return { error: 'The current mode must be a number like 644 or a string like rw-r--r--.' }
          start = parsedStart.mode
        }
        const parsed = parseMode(v.expression, start)
        mode = parsed.mode
        fileType = parsed.fileType
        if (parsed.notes.includes('umask')) notes.push('Without u, g, o or a, real chmod leaves out the bits blocked by your umask.')
        if (parsed.notes.includes('X')) notes.push('X adds execute only to folders and to files that already have it; here it was applied as for a file.')
      } catch (e) {
        return { error: e instanceof ChmodError ? e.message : 'That mode could not be read.' }
      }
    } else {
      for (const c of CLASSES) {
        for (const p of PERMS) if (v[`${c.key}${p.key}`]) mode |= p.bit << c.shift
      }
      if (v.setuid) mode |= SETUID
      if (v.setgid) mode |= SETGID
      if (v.sticky) mode |= STICKY
    }

    const octal = toOctal(mode)
    const file = shellQuote(String(v.file ?? '').trim() || 'FILE')
    const flag = v.recursive ? '-R ' : ''
    const specials = [mode & SETUID && 'setuid', mode & SETGID && 'setgid', mode & STICKY && 'sticky bit'].filter(Boolean)
    const typeChar = fileType === 'directory' ? 'd' : '-'
    const results = [
      { label: 'Octal', value: octal, primary: true },
      { label: 'Symbolic', value: toSymbolic(mode), primary: true },
      { label: 'Command', value: `chmod ${flag}${octal} ${file}`, primary: true },
      // The command and the mode codes get copy buttons; the plain-words rows below do not.
      { label: 'Symbolic command', value: `chmod ${flag}${toChmodSymbolic(mode)} ${file}`, copy: true },
      { label: 'ls -l shows', value: `${typeChar}${toSymbolic(mode)}`, copy: true },
      { label: 'With a leading zero', value: toOctal(mode, { pad: true }), copy: true },
      ...CLASSES.map(c => ({ label: `${c.name} can`, value: describeClass(mode, c) })),
      { label: 'Special bits', value: specials.length ? specials.join(', ') : 'none' },
    ]
    if (fileType) results.push({ label: 'File type (from the ls string)', value: fileType })

    const yes = (cond) => (cond ? 'Yes' : '—')
    const table = {
      columns: ['Who', 'Read (4)', 'Write (2)', 'Execute (1)', 'Digit'],
      rows: [
        ...CLASSES.map(c => {
          const bits = (mode >> c.shift) & 7
          return [c.name, yes(bits & 4), yes(bits & 2), yes(bits & 1), String(bits)]
        }),
      ],
    }
    if (mode & 0o7000) {
      table.rows.push(['Special: setuid (4), setgid (2), sticky (1)', yes(mode & SETUID), yes(mode & SETGID), yes(mode & STICKY), String((mode >> 9) & 7)])
    }

    if (mode & 0o002) notes.push('Everyone on the system can change this (world-writable). Use it only when you really need to.')
    if (mode & SETUID) notes.push('setuid runs a program with its owner\'s rights; Linux ignores it on scripts.')
    if (mode & SETGID) notes.push('setgid on a folder makes new files inside it take the folder\'s group.')
    if (mode & STICKY) notes.push('The sticky bit on a folder (like /tmp) lets only a file\'s owner delete or rename it.')
    if (/[ST]/.test(toSymbolic(mode))) notes.push('A capital S or T means the special bit is set without execute, which is usually a mistake.')
    return { results, table, note: notes.join(' ') || undefined }
  },
  notes: 'Each digit adds read (4), write (2) and execute (1) for the owner, the group and everyone else. An optional first digit adds setuid (4), setgid (2) and the sticky bit (1).',
}
