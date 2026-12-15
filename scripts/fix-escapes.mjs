// Rewrites invisible / special literal characters in plain .js files as \u escapes (rule 12 in
// docs/adding-tools.md). The character list is in scripts/escapes.mjs.
// Usage: node scripts/fix-escapes.mjs file1.js file2.js ...
// Not for .jsx: inside JSX text an escape would show as the characters "\u00A0". Write those
// as {'\u00A0'} by hand; scripts/check-part.mjs reports where they are.
import { readFileSync, writeFileSync } from 'node:fs'
import { escapeSpecial } from './escapes.mjs'

for (const file of process.argv.slice(2)) {
  if (/\.jsx$/i.test(file)) {
    console.log(`${file}: skipped (.jsx files need {'\\u…'} expressions; fix them by hand)`)
    continue
  }
  const { text, changed } = escapeSpecial(readFileSync(file, 'utf8'))
  if (changed) writeFileSync(file, text)
  console.log(`${file}: ${changed} replaced`)
}
