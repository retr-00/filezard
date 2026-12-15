import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  wrapText, issueRefs, buildCommit, conventionalCommit, checkRefFormat, branchName, gitBranchName, parseGitHubUrl, gitHubLinks, githubUrlParser,
} from './dev-web-git.js'
import { shellWords } from './dev-web-shell.js'
import { specValues, visibleOptions } from '../util.js'

test('wrapping commit bodies', () => {
  assert.equal(wrapText('word '.repeat(20).trim(), 20), 'word word word word\nword word word word\nword word word word\nword word word word\nword word word word')
  assert.equal(wrapText('one\ntwo\n\nthree'), 'one two\n\nthree')
  assert.equal(wrapText('- first item that is rather long\n- second', 20), '- first item that is\n  rather long\n- second')
  assert.equal(wrapText('https://example.com/a-very-long-url-that-cannot-be-split', 20), 'https://example.com/a-very-long-url-that-cannot-be-split')
  assert.deepEqual(issueRefs('#12, 34 PROJ-9'), ['#12', '#34', 'PROJ-9'])
})

test('commit messages', () => {
  const base = { type: 'feat', description: 'add search', wrap: true, issueVerb: 'Closes' }
  assert.equal(buildCommit(base).message, 'feat: add search')
  assert.equal(buildCommit({ ...base, scope: 'help' }).header, 'feat(help): add search')
  assert.equal(buildCommit({ ...base, breaking: true }).header, 'feat!: add search')
  assert.equal(
    buildCommit({ ...base, type: 'fix', scope: 'api', breaking: true, breakingNote: 'the id field is now a string', body: 'Explain why.', issues: '12, #34' }).message,
    'fix(api)!: add search\n\nExplain why.\n\nBREAKING CHANGE: the id field is now a string\nCloses #12\nCloses #34',
  )
  assert.match(buildCommit({ ...base, description: '' }).error, /short description/)
  assert.match(buildCommit({ ...base, scope: 'two words' }).error, /one word/)
  const warn = description => buildCommit({ ...base, description }).warnings.join(' ')
  assert.match(warn('added search.'), /full stop/)
  assert.match(warn('added search'), /"add …" rather than "added …"/)
  assert.match(warn('Add search'), /lowercase/)
  assert.match(warn('x'.repeat(80)), /cut it off after 72/)
  assert.equal(warn('add search'), '')
  assert.match(buildCommit({ ...base, type: 'revert' }).warnings.join(' '), /This reverts commit/)
})

test('commit spec, as a message and as a git command', () => {
  const run = o => conventionalCommit.run('', specValues(conventionalCommit, o))
  assert.equal(run({}).output, 'feat: add search to the help page')
  const command = run({ body: "Users asked for it; it's done.", format: 'command' }).output
  assert.equal(command, "git commit -m 'feat: add search to the help page' -m 'Users asked for it; it'\\''s done.'")
  assert.deepEqual(shellWords(command).words, ['git', 'commit', '-m', 'feat: add search to the help page', '-m', "Users asked for it; it's done."])
  assert.ok(!visibleOptions(conventionalCommit).some(o => o.key === 'breakingNote'))
  assert.ok(visibleOptions(conventionalCommit, specValues(conventionalCommit, { breaking: true })).some(o => o.key === 'breakingNote'))
})

test('a commit message saves as COMMIT_EDITMSG, a git command as a shell script', () => {
  const run = o => conventionalCommit.run('', specValues(conventionalCommit, o))
  const expected = { message: ['COMMIT_EDITMSG', 'text/plain'], command: ['git-commit.sh', 'application/x-sh'] }
  assert.deepEqual(Object.keys(expected), conventionalCommit.options.find(o => o.key === 'format').choices.map(c => c.value))
  for (const [format, file] of Object.entries(expected)) {
    const out = run({ format })
    assert.deepEqual([out.filename, out.type], file, format)
  }
  assert.match(run({ format: 'command' }).output, /^git commit -m /)
  assert.equal(run({ description: '' }).filename, undefined, 'an error has nothing to download')
})

test("branch names follow git's rules", () => {
  assert.deepEqual(checkRefFormat('feature/add-login'), [])
  for (const bad of ['a..b', 'a b', 'a~b', 'a^b', 'a:b', 'a?b', 'a*b', 'a[b', 'a\\b', 'a@{b', 'a//b', '/a', 'a/', 'a.', 'a/.b', 'a.lock', 'a/b.lock/c', '@', '-a', '', 'tab\there']) {
    assert.ok(checkRefFormat(bad).length > 0, JSON.stringify(bad))
  }
  assert.equal(branchName('Fix login button not working on Safari'), 'feature/fix-login-button-not-working-on-safari')
  assert.equal(branchName('Fix login button', { prefix: 'fix/', ticket: 'PROJ-142' }), 'fix/PROJ-142-fix-login-button')
  assert.equal(branchName('Fix login', { prefix: '', ticket: '#77', separator: '_' }), '77_fix_login')
  assert.equal(branchName('Crème brûlée: don’t burn it!', { prefix: '' }), 'creme-brulee-dont-burn-it')
  assert.equal(branchName('Crème brûlée', { prefix: '', ascii: false }), 'crème-brûlée')
  assert.equal(branchName('Добавить поиск', { prefix: '' }), '', 'other scripts are dropped in ASCII mode')
  assert.equal(branchName('Add the export to the reports page', { prefix: '', dropStopWords: true }), 'add-export-reports-page')
  assert.equal(branchName('one two three four five six', { prefix: '', maxLength: 14 }), 'one-two-three')
  assert.equal(branchName('Supercalifragilisticexpialidocious', { prefix: '', maxLength: 10 }), 'supercalif')
  assert.equal(branchName('Keep CASE', { prefix: '', lowercase: false }), 'Keep-CASE')
  assert.equal(branchName('x', { prefix: 'my team//', ticket: 'a b' }), 'my-team/a-b-x')
  for (const title of ['..weird..title..', 'feature: v1.2.lock', 'a/b//c', '@{-1}', '~^:?*[\\ odd']) {
    const name = branchName(title)
    assert.deepEqual(checkRefFormat(name), [], `${title} → ${name}`)
  }
})

test('branch name spec', () => {
  const run = (input, o) => gitBranchName.run(input, specValues(gitBranchName, o))
  const out = run(gitBranchName.input.sample)
  assert.equal(out.output, 'feature/fix-login-button-not-working-on-safari\nfeature/add-csv-export-to-the-reports-page\nfeature/update-readme-setup-steps-for-windows')
  assert.equal(out.table.rows[0][2], 'OK')
  assert.equal(run('Add search', { command: true }).output, 'git switch -c feature/add-search')
  assert.equal(run('Add search', { prefix: 'custom', customPrefix: 'ada/' }).output, 'ada/add-search')
  assert.match(run('Добавить').note, /could not be made valid/)
  assert.equal(run('Hello world 123').output, 'feature/hello-world-123')
})

test('GitHub URLs', () => {
  const p = parseGitHubUrl('https://github.com/nodejs/node/blob/main/lib/internal/url.js#L120-L135')
  assert.deepEqual([p.kind, p.owner, p.repo, p.ref, p.path, p.lines], ['File', 'nodejs', 'node', 'main', 'lib/internal/url.js', '120–135'])
  const links = Object.fromEntries(gitHubLinks(p))
  assert.equal(links['Raw file'], 'https://raw.githubusercontent.com/nodejs/node/main/lib/internal/url.js')
  assert.equal(links['File on GitHub'], 'https://github.com/nodejs/node/blob/main/lib/internal/url.js#L120-L135')
  assert.equal(links['Clone (SSH)'], 'git@github.com:nodejs/node.git')
  const cases = [
    ['git@github.com:octo-org/my.repo.git', { kind: 'Clone URL', owner: 'octo-org', repo: 'my.repo' }],
    ['https://github.com/octo/repo.git', { kind: 'Repository', repo: 'repo' }],
    ['github.com/octo/repo', { kind: 'Repository', owner: 'octo' }],
    ['octo/repo', { kind: 'Repository', repo: 'repo' }],
    ['https://github.com/octo/repo/tree/v2.0/docs/guide', { kind: 'Folder', ref: 'v2.0', path: 'docs/guide' }],
    ['https://raw.githubusercontent.com/octo/repo/refs/heads/main/README.md', { kind: 'Raw file', ref: 'main', path: 'README.md' }],
    ['https://github.com/octo/repo/pull/42/files', { kind: 'Pull request', number: '42', tab: 'files' }],
    ['https://github.com/octo/repo/issues/7', { kind: 'Issue', number: '7' }],
    ['https://github.com/octo/repo/commit/0a1b2c3d', { kind: 'Commit', sha: '0a1b2c3d' }],
    ['https://github.com/octo/repo/releases/tag/v1.2.3', { kind: 'Release', ref: 'v1.2.3' }],
    ['https://github.com/octo/repo/compare/main...feature/x', { kind: 'Comparison', base: 'main', ref: 'feature/x' }],
    ['https://github.com/octo/repo/actions/runs/123456', { kind: 'Actions run', number: '123456' }],
    ['https://api.github.com/repos/octo/repo/contents/src/a.js?ref=dev', { kind: 'API', path: 'src/a.js', ref: 'dev' }],
    ['https://gist.github.com/octo/aa5a315d61ae9438b18d', { kind: 'Gist', gist: 'aa5a315d61ae9438b18d' }],
    ['https://github.com/octo', { kind: 'User or organisation', owner: 'octo' }],
    ['https://github.com/octo/repo/blob/main/My%20File.md', { kind: 'File', path: 'My File.md' }],
  ]
  for (const [url, expected] of cases) {
    const parsed = parseGitHubUrl(url)
    for (const [key, value] of Object.entries(expected)) assert.equal(parsed[key], value, `${url}: ${key}`)
  }
  assert.equal(Object.fromEntries(gitHubLinks(parseGitHubUrl('https://github.com/octo/repo/blob/main/My%20File.md')))['Raw file'], 'https://raw.githubusercontent.com/octo/repo/main/My%20File.md')
  assert.match(parseGitHubUrl('https://gitlab.com/a/b').error, /not a GitHub address/)
  assert.match(parseGitHubUrl('https://github.com/').error, /home page/)
  assert.match(parseGitHubUrl('https://github.com/bad_owner!/x').error, /not a valid GitHub user/)
  assert.match(parseGitHubUrl('').error, /Paste/)
})

test('GitHub URL spec', () => {
  const out = githubUrlParser.run(githubUrlParser.input.sample, specValues(githubUrlParser))
  const json = JSON.parse(out.output)
  assert.equal(json.links['Clone (GitHub CLI)'], 'gh repo clone nodejs/node')
  assert.match(out.note, /cannot be told apart/)
  assert.ok(out.table.rows.some(r => r[0] === 'Lines' && r[1] === '120–135'))
  assert.ok(githubUrlParser.run('Hello world 123', {}).error)
})
