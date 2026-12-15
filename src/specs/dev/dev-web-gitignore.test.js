import { test } from 'node:test'
import assert from 'node:assert/strict'
import { GITIGNORE_TEMPLATES, TEMPLATE_GROUPS, buildGitignore, findTemplates } from './dev-web-gitignore.js'

test('templates are well formed', () => {
  const ids = GITIGNORE_TEMPLATES.map(t => t.id)
  assert.equal(new Set(ids).size, ids.length)
  const groups = new Set(TEMPLATE_GROUPS.map(g => g.value))
  for (const t of GITIGNORE_TEMPLATES) {
    assert.ok(groups.has(t.group), t.id)
    assert.ok(t.lines.some(l => l && !l.startsWith('#')), `${t.id} has rules`)
    for (const line of t.lines) {
      assert.equal(line, line.trim(), `${t.id}: no stray spaces in "${line}"`)
      assert.ok(!/[\u0000-\u001f]/.test(line), `${t.id}: no control characters`)
    }
    const rules = t.lines.filter(l => l && !l.startsWith('#'))
    assert.equal(new Set(rules).size, rules.length, `${t.id}: no repeated rule`)
  }
  const emacs = GITIGNORE_TEMPLATES.find(t => t.id === 'emacs').lines
  assert.ok(emacs.includes('\\#*\\#'), 'a literal # is escaped')
})

test('building merges sections and leaves out repeated rules', () => {
  const { text, rules, skipped } = buildGitignore(['macos', 'node'])
  assert.ok(text.startsWith('# ── Node.js ──\n# Dependencies\nnode_modules/\n'), 'list order, not click order')
  assert.ok(text.includes('\n\n# ── macOS ──\n.DS_Store\n'))
  assert.ok(text.endsWith('\n'))
  assert.equal(skipped, 0)
  assert.equal(rules, text.split('\n').filter(l => l && !l.startsWith('#')).length)
  const merged = buildGitignore(['node', 'vite', 'linux', 'vim'])
  assert.equal(merged.text.split('\n').filter(l => l === 'dist/').length, 1)
  assert.equal(merged.text.split('\n').filter(l => l === '*~').length, 1)
  assert.equal(merged.skipped, 2)
  // Negations come after the rule they make an exception to.
  const java = buildGitignore(['java', 'gradle']).text
  assert.ok(java.indexOf('*.jar') < java.indexOf('!gradle/wrapper/gradle-wrapper.jar'))
})

test('headings can be turned off; extra rules are added once', () => {
  const plain = buildGitignore(['windows'], { headings: false }).text
  assert.ok(!plain.includes('#'))
  assert.ok(plain.startsWith('Thumbs.db\n'))
  const extra = buildGitignore(['macos'], { extra: '  secrets/\n.DS_Store\n# my note\n*.bak  ' }).text
  assert.ok(extra.includes('# ── Your own rules ──\nsecrets/\n# my note\n*.bak\n'))
  assert.equal(extra.split('\n').filter(l => l === '.DS_Store').length, 1)
  assert.equal(buildGitignore([]).text, '')
  assert.equal(buildGitignore(['nope']).text, '')
  assert.equal(buildGitignore([], { extra: '# only a comment' }).text, '')
})

test('search finds templates by name and keywords', () => {
  assert.deepEqual(findTemplates('flutter'), ['dart'])
  assert.ok(findTemplates('python').includes('django'))
  assert.equal(findTemplates('').length, GITIGNORE_TEMPLATES.length)
  assert.deepEqual(findTemplates('zzz'), [])
})
