// Git helpers: Conventional Commit message builder, branch name generator
// (checked against git's check-ref-format rules) and GitHub URL parser.
import { removeAccents, splitWords } from '../text/case.js'
import { formatCount } from '../text/spec-utils.js'
import { shellQuote } from './dev-web-shell.js'

// ── Conventional commits ────────────────────────────────────────────────

export const COMMIT_TYPES = [
  { value: 'feat', label: 'feat: a new feature' },
  { value: 'fix', label: 'fix: a bug fix' },
  { value: 'docs', label: 'docs: documentation only' },
  { value: 'style', label: 'style: formatting, no code change' },
  { value: 'refactor', label: 'refactor: code change that is not a fix or feature' },
  { value: 'perf', label: 'perf: performance improvement' },
  { value: 'test', label: 'test: adding or fixing tests' },
  { value: 'build', label: 'build: build system or dependencies' },
  { value: 'ci', label: 'ci: continuous integration' },
  { value: 'chore', label: 'chore: other maintenance' },
  { value: 'revert', label: 'revert: undo an earlier commit' },
]

/** Wraps text at `width` columns; bullet lines ("- ", "* ", "1. ") get a hanging indent. Paragraphs stay apart. */
export function wrapText(text, width = 72) {
  const paragraphs = text.replace(/\r\n?/g, '\n').split(/\n\s*\n/)
  return paragraphs.map(paragraph => {
    const items = []
    for (const line of paragraph.split('\n')) {
      if (/^\s*([-*+]|\d+[.)])\s/.test(line) || !items.length) items.push(line.trim())
      else items[items.length - 1] += ` ${line.trim()}`
    }
    return items.map(item => {
      const bullet = /^([-*+]|\d+[.)])\s+/.exec(item)
      const indent = bullet ? ' '.repeat(bullet[0].length) : ''
      const words = item.split(/\s+/).filter(Boolean)
      const lines = []
      let current = ''
      for (const word of words) {
        if (current && current.length + 1 + word.length > width) {
          lines.push(current)
          current = indent + word
        } else current = current ? `${current} ${word}` : word
      }
      if (current) lines.push(current)
      return lines.join('\n')
    }).join('\n')
  }).filter(Boolean).join('\n\n')
}

/** "#12, 34 JIRA-9" → ['#12', '#34', 'JIRA-9']. */
export function issueRefs(text) {
  return (text || '').split(/[\s,;]+/).map(s => s.trim()).filter(Boolean).map(s => (/^\d+$/.test(s) ? `#${s}` : s))
}

const IMPERATIVE = {
  added: 'add', fixed: 'fix', updated: 'update', removed: 'remove', changed: 'change', improved: 'improve', refactored: 'refactor',
  renamed: 'rename', moved: 'move', deleted: 'delete', created: 'create', implemented: 'implement', merged: 'merge', bumped: 'bump',
  upgraded: 'upgrade', reverted: 'revert', adds: 'add', fixes: 'fix', updates: 'update', removes: 'remove', changes: 'change',
}

/** Builds the message. Returns { header, message, warnings } or { error }. */
export function buildCommit(v) {
  const type = (v.type || '').trim()
  const description = (v.description || '').trim().replace(/\s+/g, ' ')
  if (!description) return { error: 'Write a short description of the change, like "add search to the help page".' }
  if (/\n/.test(v.description || '')) return { error: 'The description must be one line; put details in the body.' }
  const scope = (v.scope || '').trim()
  if (/[()\s]/.test(scope)) return { error: 'The scope must be one word without spaces or brackets, like api or user-profile.' }
  const header = `${type}${scope ? `(${scope})` : ''}${v.breaking ? '!' : ''}: ${description}`
  const parts = [header]
  const body = (v.body || '').trim()
  if (body) parts.push(v.wrap ? wrapText(body, 72) : body)
  const footers = []
  const note = (v.breakingNote || '').trim()
  if (v.breaking && note) footers.push(`BREAKING CHANGE: ${note.replace(/\s*\n\s*/g, ' ')}`)
  for (const ref of issueRefs(v.issues)) footers.push(`${v.issueVerb || 'Closes'} ${ref}`)
  if (footers.length) parts.push(footers.join('\n'))

  const warnings = []
  if (header.length > 72) warnings.push(`The first line is ${header.length} characters; many tools cut it off after 72 (50 is ideal).`)
  else if (header.length > 50) warnings.push(`The first line is ${header.length} characters: fine, though 50 or fewer reads best.`)
  if (/[.!?]$/.test(description)) warnings.push('Leave out the full stop at the end of the description.')
  if (/^\p{Lu}\p{Ll}/u.test(description)) warnings.push('Descriptions usually start with a lowercase letter.')
  const firstWord = description.split(' ')[0]
  const command = IMPERATIVE[firstWord.toLowerCase()]
  if (command) warnings.push(`Write the description as a command: "${command} …" rather than "${firstWord} …".`)
  if (type === 'revert' && !/This reverts commit [0-9a-f]{7,40}/i.test(body)) warnings.push('A revert usually says which commit it undoes in the body: "This reverts commit <hash>."')
  return { header, message: parts.join('\n\n'), paragraphs: parts, warnings }
}

export const conventionalCommit = {
  input: false,
  options: [
    { key: 'type', label: 'Type', type: 'select', default: 'feat', choices: COMMIT_TYPES },
    { key: 'scope', label: 'Scope (optional)', type: 'text', default: '', placeholder: 'api, auth, ui…' },
    { key: 'description', label: 'Description', type: 'text', default: 'add search to the help page', placeholder: 'what the change does, in the imperative', wide: true },
    { key: 'body', label: 'Body (optional)', type: 'textarea', default: '', placeholder: 'Why the change was made, and anything reviewers should know.', rows: 4 },
    { key: 'breaking', label: 'Breaking change', type: 'toggle', default: false, help: 'Adds ! after the type and a BREAKING CHANGE footer.' },
    { key: 'breakingNote', label: 'What breaks, and how to update', type: 'text', default: '', wide: true, show: v => v.breaking },
    { key: 'issues', label: 'Issues (optional)', type: 'text', default: '', placeholder: '#123, #456 or PROJ-42' },
    { key: 'issueVerb', label: 'Issue footer', type: 'select', default: 'Closes', choices: [{ value: 'Closes', label: 'Closes #…' }, { value: 'Fixes', label: 'Fixes #…' }, { value: 'Refs', label: 'Refs #… (does not close)' }] },
    { key: 'wrap', label: 'Wrap the body at 72 characters', type: 'toggle', default: true },
    { key: 'format', label: 'Show as', type: 'select', default: 'message', choices: [{ value: 'message', label: 'Commit message' }, { value: 'command', label: 'git commit command' }] },
  ],
  output: { label: 'Commit message', filename: 'COMMIT_EDITMSG', rows: 8 },
  monospace: true,
  run(input, options) {
    const result = buildCommit(options)
    if (result.error) return { error: result.error }
    const command = options.format === 'command'
    const output = command
      ? `git commit ${result.paragraphs.map(p => `-m ${shellQuote(p)}`).join(' ')}`
      : result.message
    return {
      output,
      // The message saves as git's own COMMIT_EDITMSG (usable with git commit -F); the command is a shell script.
      ...(command ? { filename: 'git-commit.sh', type: 'application/x-sh' } : { filename: 'COMMIT_EDITMSG', type: 'text/plain' }),
      stats: [{ label: 'First line', value: `${result.header.length} characters` }],
      note: result.warnings.join(' '),
    }
  },
}

// ── Branch names ────────────────────────────────────────────────────────

/** Problems with a branch name under git's check-ref-format rules (empty when valid). */
export function checkRefFormat(name) {
  const problems = []
  if (!name) return ['The name is empty.']
  if (name === '@') problems.push('A branch cannot be named "@".')
  if (/[\u0000- \u007f~^:?*[\\]/.test(name)) problems.push('Spaces, control characters and ~ ^ : ? * [ \\ are not allowed.')
  if (name.includes('..')) problems.push('".." is not allowed.')
  if (name.includes('@{')) problems.push('"@{" is not allowed.')
  if (name.includes('//')) problems.push('Two slashes in a row are not allowed.')
  if (name.startsWith('/') || name.endsWith('/')) problems.push('It cannot start or end with "/".')
  if (name.endsWith('.')) problems.push('It cannot end with ".".')
  if (name.split('/').some(part => part.startsWith('.') || part.endsWith('.lock'))) problems.push('No part may start with "." or end with ".lock".')
  if (name.startsWith('-')) problems.push('It cannot start with "-" (git would read it as an option).')
  return problems
}

const STOP_WORDS = new Set(['a', 'an', 'the', 'to', 'of', 'for', 'on', 'in', 'at', 'and', 'or', 'with', 'is', 'are', 'be', 'by', 'from', 'into', 'when', 'it', 'its', 'this', 'that'])

/** Cleans a ticket key or prefix down to characters git and most tools accept. */
function cleanPiece(text, separator) {
  return text.trim().replace(/^#/, '').replace(/[^A-Za-z0-9._/-]+/g, separator).replace(/\/{2,}/g, '/').replace(/^[-_./]+|[-_.]+$/g, '')
}

/** Branch name for one title. */
export function branchName(title, { prefix = 'feature/', ticket = '', separator = '-', maxLength = 50, lowercase = true, ascii = true, dropStopWords = false } = {}) {
  let text = title.replace(/['’]/g, '')
  if (ascii) text = removeAccents(text)
  let words = splitWords(text)
  if (ascii) words = words.map(w => w.replace(/[^A-Za-z0-9]/g, '')).filter(Boolean)
  if (dropStopWords && words.length > 2) words = words.filter(w => !STOP_WORDS.has(w.toLowerCase()))
  if (lowercase) words = words.map(w => w.toLowerCase())
  const limit = Math.max(8, Number(maxLength) || 50)
  let slug = ''
  for (const word of words) {
    const next = slug ? `${slug}${separator}${word}` : word
    if (next.length > limit) {
      if (!slug) slug = word.slice(0, limit)
      break
    }
    slug = next
  }
  const cleanPrefix = prefix ? cleanPiece(prefix, separator).replace(/\/?$/, '/') : ''
  const key = ticket ? cleanPiece(ticket, separator) : ''
  if (!slug && !key) return '' // nothing usable was left of the title
  return `${cleanPrefix === '/' ? '' : cleanPrefix}${[key, slug].filter(Boolean).join(separator)}`
}

export const PREFIXES = [
  { value: 'feature/', label: 'feature/' }, { value: 'fix/', label: 'fix/' }, { value: 'bugfix/', label: 'bugfix/' },
  { value: 'hotfix/', label: 'hotfix/' }, { value: 'chore/', label: 'chore/' }, { value: 'docs/', label: 'docs/' },
  { value: 'refactor/', label: 'refactor/' }, { value: 'release/', label: 'release/' }, { value: 'test/', label: 'test/' },
  { value: '', label: 'No prefix' }, { value: 'custom', label: 'Custom…' },
]

export const gitBranchName = {
  input: { label: 'Task or issue titles', placeholder: 'One per line, e.g. "Fix login button on Safari"', rows: 5, sample: 'Fix login button not working on Safari\nAdd CSV export to the reports page\nUpdate README: setup steps for Windows' },
  options: [
    { key: 'prefix', label: 'Prefix', type: 'select', default: 'feature/', choices: PREFIXES },
    { key: 'customPrefix', label: 'Custom prefix', type: 'text', default: '', placeholder: 'e.g. ada/', show: v => v.prefix === 'custom' },
    { key: 'ticket', label: 'Ticket or issue key (optional)', type: 'text', default: '', placeholder: 'PROJ-142 or #142' },
    { key: 'separator', label: 'Word separator', type: 'select', default: '-', choices: [{ value: '-', label: 'Hyphen (fix-login)' }, { value: '_', label: 'Underscore (fix_login)' }] },
    { key: 'maxLength', label: 'Longest description', type: 'number', default: 50, min: 10, max: 120, step: 1, unit: 'chars' },
    { key: 'lowercase', label: 'Lowercase', type: 'toggle', default: true },
    { key: 'ascii', label: 'Plain ASCII (é → e, other scripts dropped)', type: 'toggle', default: true },
    { key: 'dropStopWords', label: 'Leave out small words (the, a, to, of…)', type: 'toggle', default: false },
    { key: 'command', label: 'Show as git switch -c commands', type: 'toggle', default: false },
  ],
  output: { label: 'Branch names', filename: 'branches.txt', rows: 5 },
  monospace: true,
  run(input, options) {
    const titles = input.split(/\r\n|\r|\n/).map(l => l.trim()).filter(Boolean)
    const prefix = options.prefix === 'custom' ? options.customPrefix : options.prefix
    const rows = []
    const lines = []
    let invalid = 0
    for (const title of titles) {
      const name = branchName(title, { ...options, prefix })
      const problems = name ? checkRefFormat(name) : ['No letters or digits were left; turn off "Plain ASCII" for other scripts.']
      if (problems.length) invalid++
      rows.push([title, name || '(nothing left)', problems.length ? problems[0] : 'OK'])
      if (name) lines.push(options.command ? `git switch -c ${shellQuote(name)}` : name)
    }
    if (!titles.length) return { error: 'Type a title.' }
    return {
      output: lines.join('\n'),
      table: { columns: ['Title', 'Branch', 'Git check'], rows },
      note: invalid ? `${formatCount(invalid)} name${invalid === 1 ? '' : 's'} could not be made valid; check the table.` : '',
    }
  },
}

// ── GitHub URLs ─────────────────────────────────────────────────────────

const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/
const REPO = /^[A-Za-z0-9._-]{1,100}$/

/**
 * Reads a GitHub address: web URLs (repository, file, folder, raw, commit, issue,
 * pull request, release, compare, Actions run, wiki), raw.githubusercontent.com,
 * gists, the API, SSH and git:// clone URLs, and "owner/repo".
 * Returns { owner, repo, kind, ref, path, lines, number, … } or { error }.
 */
export function parseGitHubUrl(input) {
  let text = input.trim()
  if (!text) return { error: 'Paste a GitHub URL.' }
  let m = /^git@([\w.-]+):(.+)$/.exec(text)
  if (m) text = `ssh://git@${m[1]}/${m[2]}`
  if (/^[\w.-]+\/[\w.-]+$/.test(text) && !text.includes('.com')) text = `https://github.com/${text}`
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `https://${text}`
  let url
  try { url = new URL(text) } catch { return { error: 'This is not a valid URL.' } }
  const host = url.hostname.toLowerCase().replace(/^www\./, '')
  const segments = url.pathname.split('/').filter(Boolean).map(s => { try { return decodeURIComponent(s) } catch { return s } })
  const out = { host, kind: '', owner: '', repo: '', ref: '', path: '', lines: '', number: '', sha: '', protocol: url.protocol.replace(':', '') }

  if (host === 'gist.github.com' || host === 'gist.githubusercontent.com') {
    out.kind = 'Gist'
    out.owner = segments[0] || ''
    out.gist = segments[1] || ''
    if (!out.gist && /^[0-9a-f]{20,}$/.test(out.owner)) { out.gist = out.owner; out.owner = '' }
    if (!out.gist) return { error: 'This gist URL has no gist ID.' }
    return out
  }
  if (host === 'raw.githubusercontent.com') {
    ;[out.owner, out.repo] = segments
    let rest = segments.slice(2)
    if (rest[0] === 'refs' && (rest[1] === 'heads' || rest[1] === 'tags')) rest = rest.slice(2)
    out.kind = 'Raw file'
    out.ref = rest[0] || ''
    out.path = rest.slice(1).join('/')
  } else if (host === 'api.github.com') {
    if (segments[0] !== 'repos') return { error: 'Only api.github.com/repos/… addresses are understood.' }
    ;[out.owner, out.repo] = segments.slice(1)
    out.kind = 'API'
    if (segments[3] === 'contents') out.path = segments.slice(4).join('/')
    out.ref = url.searchParams.get('ref') || ''
  } else if (host === 'github.com') {
    if (!segments.length) return { error: 'This is the GitHub home page, not a repository.' }
    ;[out.owner, out.repo] = segments
    const [, , section, ...rest] = segments
    if (!out.repo) out.kind = 'User or organisation'
    else if (!section) out.kind = 'Repository'
    else if (section === 'tree' || section === 'blob' || section === 'raw' || section === 'edit' || section === 'blame') {
      out.kind = { tree: 'Folder', blob: 'File', raw: 'Raw file', edit: 'File (edit)', blame: 'File (blame)' }[section]
      out.ref = rest[0] || ''
      out.path = rest.slice(1).join('/')
      const lines = /^#L(\d+)(?:C\d+)?(?:-L(\d+)(?:C\d+)?)?$/.exec(url.hash)
      if (lines) out.lines = lines[2] ? `${lines[1]}–${lines[2]}` : lines[1]
    } else if (section === 'commit') { out.kind = 'Commit'; out.sha = rest[0] || '' }
    else if (section === 'commits') { out.kind = 'Commit history'; out.ref = rest.join('/') }
    else if (section === 'issues' && rest[0]) { out.kind = 'Issue'; out.number = rest[0] }
    else if (section === 'pull' && rest[0]) { out.kind = 'Pull request'; out.number = rest[0]; if (rest[1]) out.tab = rest[1] }
    else if (section === 'discussions' && rest[0]) { out.kind = 'Discussion'; out.number = rest[0] }
    else if (section === 'releases' && rest[0] === 'tag') { out.kind = 'Release'; out.ref = rest.slice(1).join('/') }
    else if (section === 'releases' && rest[0] === 'download') { out.kind = 'Release download'; out.ref = rest[1] || ''; out.path = rest.slice(2).join('/') }
    else if (section === 'compare') {
      out.kind = 'Comparison'
      const [base, head] = rest.join('/').split(/\.{2,3}/)
      out.base = base || ''
      out.ref = head || ''
    } else if (section === 'actions' && rest[0] === 'runs') { out.kind = 'Actions run'; out.number = rest[1] || '' }
    else if (section === 'wiki') { out.kind = 'Wiki page'; out.path = rest.join('/') }
    else out.kind = `Repository page (${section})`
  } else {
    return { error: `"${url.hostname}" is not a GitHub address.` }
  }
  if (out.repo) out.repo = out.repo.replace(/\.git$/, '')
  if (out.owner && !OWNER.test(out.owner)) return { error: `"${out.owner}" is not a valid GitHub user or organisation name.` }
  if (out.repo && !REPO.test(out.repo)) return { error: `"${out.repo}" is not a valid repository name.` }
  if (url.protocol === 'ssh:' || url.protocol === 'git:') out.kind = 'Clone URL'
  if ((out.kind === 'Clone URL' || out.kind === 'Repository') && !out.repo) return { error: 'The URL has no repository name.' }
  return out
}

const ghPath = path => path.split('/').map(encodeURIComponent).join('/')

/** Useful addresses derived from parsed parts. */
export function gitHubLinks(p) {
  const links = []
  if (p.kind === 'Gist') {
    links.push(['Gist', `https://gist.github.com/${p.owner ? `${p.owner}/` : ''}${p.gist}`])
    links.push(['Clone (HTTPS)', `https://gist.github.com/${p.gist}.git`])
    return links
  }
  if (!p.repo) {
    links.push(['Profile', `https://github.com/${p.owner}`])
    links.push(['API', `https://api.github.com/users/${p.owner}`])
    return links
  }
  const base = `https://github.com/${p.owner}/${p.repo}`
  links.push(['Repository', base])
  links.push(['Clone (HTTPS)', `${base}.git`])
  links.push(['Clone (SSH)', `git@github.com:${p.owner}/${p.repo}.git`])
  links.push(['Clone (GitHub CLI)', `gh repo clone ${p.owner}/${p.repo}`])
  if (p.ref && p.path && /File|Raw file|Folder/.test(p.kind)) {
    const path = ghPath(p.path)
    const lineHash = p.lines ? `#L${p.lines.replace('–', '-L')}` : ''
    if (p.kind !== 'Folder') {
      links.push(['File on GitHub', `${base}/blob/${p.ref}/${path}${lineHash}`])
      links.push(['Raw file', `https://raw.githubusercontent.com/${p.owner}/${p.repo}/${p.ref}/${path}`])
    } else links.push(['Folder on GitHub', `${base}/tree/${p.ref}/${path}`])
    links.push(['API (contents)', `https://api.github.com/repos/${p.owner}/${p.repo}/contents/${path}?ref=${encodeURIComponent(p.ref)}`])
  } else if (p.kind === 'Issue' || p.kind === 'Pull request') {
    links.push([p.kind, `${base}/${p.kind === 'Issue' ? 'issues' : 'pull'}/${p.number}`])
    links.push(['API', `https://api.github.com/repos/${p.owner}/${p.repo}/${p.kind === 'Issue' ? 'issues' : 'pulls'}/${p.number}`])
    if (p.kind === 'Pull request') links.push(['Patch', `${base}/pull/${p.number}.patch`])
  } else if (p.kind === 'Commit' && p.sha) {
    links.push(['Commit', `${base}/commit/${p.sha}`])
    links.push(['Patch', `${base}/commit/${p.sha}.patch`])
    links.push(['API', `https://api.github.com/repos/${p.owner}/${p.repo}/commits/${p.sha}`])
  } else links.push(['API', `https://api.github.com/repos/${p.owner}/${p.repo}`])
  return links
}

export const githubUrlParser = {
  input: { label: 'GitHub URL', placeholder: 'https://github.com/owner/repo/blob/main/src/app.js#L10-L20', rows: 3, sample: 'https://github.com/nodejs/node/blob/main/lib/internal/url.js#L120-L135' },
  output: { label: 'Parts as JSON', filename: 'github-url.json', type: 'application/json', rows: 10 },
  monospace: true,
  run(input) {
    const line = input.split(/\r\n|\r|\n/).map(l => l.trim()).find(Boolean) || ''
    const p = parseGitHubUrl(line)
    if (p.error) return { error: p.error }
    const labels = [['kind', 'Type'], ['owner', 'Owner'], ['repo', 'Repository'], ['ref', p.kind === 'Comparison' ? 'Compared branch' : 'Branch, tag or commit'], ['base', 'Base'], ['path', 'Path'], ['lines', 'Lines'], ['number', 'Number'], ['sha', 'Commit'], ['gist', 'Gist ID'], ['tab', 'Tab']]
    const rows = labels.filter(([key]) => p[key]).map(([key, label]) => [label, p[key]])
    const links = gitHubLinks(p)
    const json = Object.fromEntries(Object.entries(p).filter(([, v]) => v))
    json.links = Object.fromEntries(links)
    const notes = []
    if (p.ref && p.path) notes.push('A branch name that contains "/" (such as feature/login) cannot be told apart from the start of the path without asking GitHub; this assumes it has none.')
    if (input.split(/\r\n|\r|\n/).filter(l => l.trim()).length > 1) notes.push('Only the first line was read.')
    return { output: JSON.stringify(json, null, 2), table: { columns: ['Part', 'Value'], rows: [...rows, ...links] }, note: notes.join(' ') }
  },
}
