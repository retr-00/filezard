// Reading and writing shell command lines, for the cURL and HTTPie tools.
// shellWords: POSIX shells (bash, zsh): quotes, $'…' ANSI-C strings, backslash
// line continuations; PowerShell backtick continuations are joined first.
// cmdWords: Windows Command Prompt (^ escapes and continuations, then the
// Microsoft C runtime's quoting rules), as in "Copy as cURL (cmd)".

export class ShellError extends Error {}

const SIMPLE_ESCAPES = { n: '\n', t: '\t', r: '\r', a: '\u0007', b: '\b', e: '\u001b', E: '\u001b', f: '\f', v: '\v', '\\': '\\', "'": "'", '"': '"', '?': '?' }

// $'…' strings: returns { text, end } where end is just after the closing quote.
function readAnsiC(input, start) {
  let text = ''
  let bytes = []
  const flush = () => {
    if (bytes.length) {
      text += new TextDecoder('utf-8').decode(new Uint8Array(bytes))
      bytes = []
    }
  }
  let j = start
  while (j < input.length) {
    const c = input[j]
    if (c === "'") {
      flush()
      return { text, end: j + 1 }
    }
    if (c !== '\\') {
      flush()
      text += c
      j++
      continue
    }
    const e = input[j + 1]
    if (e === 'x') {
      const m = /^[0-9a-fA-F]{1,2}/.exec(input.slice(j + 2, j + 4))
      if (m) { bytes.push(parseInt(m[0], 16)); j += 2 + m[0].length; continue }
    }
    if (e !== undefined && /[0-7]/.test(e)) {
      const m = /^[0-7]{1,3}/.exec(input.slice(j + 1, j + 4))
      bytes.push(parseInt(m[0], 8) & 0xff)
      j += 1 + m[0].length
      continue
    }
    flush()
    if (e === 'u' || e === 'U') {
      const m = (e === 'u' ? /^[0-9a-fA-F]{1,4}/ : /^[0-9a-fA-F]{1,8}/).exec(input.slice(j + 2, j + 10))
      if (m) { text += String.fromCodePoint(Math.min(parseInt(m[0], 16), 0x10ffff)); j += 2 + m[0].length; continue }
    }
    if (e === 'c' && input[j + 2] !== undefined) { text += String.fromCharCode(input.charCodeAt(j + 2) & 0x1f); j += 3; continue }
    if (e !== undefined && Object.hasOwn(SIMPLE_ESCAPES, e)) { text += SIMPLE_ESCAPES[e]; j += 2; continue }
    text += `\\${e ?? ''}`
    j += 2
  }
  throw new ShellError("A $'…' string is never closed.")
}

/**
 * Splits a POSIX shell command into words. Stops at the first unquoted |, ;, &, > or <
 * (only one command is read). Returns { words, notes } where notes may include
 * 'variables' ($NAME left as written), 'substitution' (`…` or $(…)) and 'stopped'.
 */
export function shellWords(command) {
  const input = command.replace(/`\r?\n/g, ' ') // PowerShell line continuations
  const words = []
  const notes = new Set()
  const n = input.length
  let word = null
  let i = 0
  const add = text => { word = (word ?? '') + text }
  const push = () => { if (word !== null) words.push(word); word = null }
  while (i < n) {
    const c = input[i]
    if (c === '\\') {
      const next = input[i + 1]
      if (next === '\n') { i += 2; continue }
      if (next === '\r' && input[i + 2] === '\n') { i += 3; continue }
      if (next === undefined) { i++; continue }
      add(next)
      i += 2
      continue
    }
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { push(); i++; continue }
    if (c === '#' && word === null) {
      while (i < n && input[i] !== '\n') i++
      continue
    }
    if (c === "'") {
      const end = input.indexOf("'", i + 1)
      if (end === -1) throw new ShellError('A single quote (\') is never closed.')
      add(input.slice(i + 1, end))
      i = end + 1
      continue
    }
    if (c === '$' && input[i + 1] === "'") {
      const { text, end } = readAnsiC(input, i + 2)
      add(text)
      i = end
      continue
    }
    if (c === '"' || (c === '$' && input[i + 1] === '"')) {
      let j = c === '$' ? i + 2 : i + 1
      let text = ''
      for (; j < n; j++) {
        const d = input[j]
        if (d === '"') break
        if (d === '\\' && j + 1 < n && '"\\$`\n'.includes(input[j + 1])) {
          if (input[j + 1] !== '\n') text += input[j + 1]
          j++
          continue
        }
        if (d === '$' && /[A-Za-z_{(]/.test(input[j + 1] || '')) notes.add(input[j + 1] === '(' ? 'substitution' : 'variables')
        if (d === '`') notes.add('substitution')
        text += d
      }
      if (j >= n) throw new ShellError('A double quote (") is never closed.')
      add(text)
      i = j + 1
      continue
    }
    if ('|;&<>'.includes(c)) {
      // "2>&1": the digits belong to the redirection, not to the command.
      if ((c === '>' || c === '<') && word !== null && /^\d+$/.test(word)) word = null
      push()
      notes.add('stopped')
      break
    }
    if (c === '$' && /[A-Za-z_{(]/.test(input[i + 1] || '')) notes.add(input[i + 1] === '(' ? 'substitution' : 'variables')
    if (c === '`') notes.add('substitution')
    add(c)
    i++
  }
  push()
  return { words, notes: [...notes] }
}

/** Splits a Windows Command Prompt line: cmd's ^ escapes first, then the C runtime's quoting. */
export function cmdWords(command) {
  const notes = new Set()
  // 1. What cmd.exe passes on: ^ escapes the next character outside double quotes.
  let line = ''
  let quoted = false
  for (let i = 0; i < command.length; i++) {
    const c = command[i]
    if (!quoted && c === '^') {
      const next = command[i + 1]
      if (next === '\r' && command[i + 2] === '\n') { i += 2; continue }
      if (next === '\n') { i++; continue }
      if (next !== undefined) line += next
      i++
      continue
    }
    if (c === '"') quoted = !quoted
    if (!quoted && (c === '\r' || c === '\n')) { line += ' '; continue }
    if (!quoted && '|&<>'.includes(c)) { notes.add('stopped'); break }
    if (c === '%' && /%[A-Za-z_][\w]*%/.test(command.slice(i, i + 64))) notes.add('variables')
    line += c
  }
  // 2. The Microsoft C runtime's rules for splitting arguments.
  const words = []
  let word = null
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '\\') {
      let count = 0
      while (line[i] === '\\') { count++; i++ }
      if (line[i] === '"') {
        word = (word ?? '') + '\\'.repeat(Math.floor(count / 2))
        if (count % 2) word += '"'
        else { inQuotes = !inQuotes; word = word ?? '' }
      } else {
        word = (word ?? '') + '\\'.repeat(count)
        i--
      }
      continue
    }
    if (c === '"') {
      if (inQuotes && line[i + 1] === '"') { word = (word ?? '') + '"'; i++; continue }
      inQuotes = !inQuotes
      word = word ?? ''
      continue
    }
    if (!inQuotes && (c === ' ' || c === '\t')) {
      if (word !== null) words.push(word)
      word = null
      continue
    }
    word = (word ?? '') + c
  }
  if (word !== null) words.push(word)
  return { words, notes: [...notes] }
}

/** True when a command was copied for the Windows Command Prompt (^ continuations or ^" quotes). */
export function looksLikeCmd(command) {
  return /\^\r?\n/.test(command) || /\^"/.test(command)
}

const SAFE_WORD = /^[A-Za-z0-9_\-+.,/:@%]+$/

/** Quotes a word for POSIX shells only when needed, with single quotes. */
export function shellQuote(word) {
  if (word !== '' && SAFE_WORD.test(word)) return word
  return `'${word.replace(/'/g, "'\\''")}'`
}
