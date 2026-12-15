import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toSymbolic, toOctal, toChmodSymbolic, parseMode, applySymbolic, isExpression, shellQuote, chmodCalculator, ChmodError } from './dev-misc-chmod.js'
import { specValues, visibleOptions } from '../util.js'

const run = overrides => chmodCalculator.compute(specValues(chmodCalculator, overrides))
const results = out => Object.fromEntries(out.results.map(r => [r.label, r.value]))

test('symbolic strings, including special bits', () => {
  assert.equal(toSymbolic(0o755), 'rwxr-xr-x')
  assert.equal(toSymbolic(0o644), 'rw-r--r--')
  assert.equal(toSymbolic(0o600), 'rw-------')
  assert.equal(toSymbolic(0o000), '---------')
  assert.equal(toSymbolic(0o777), 'rwxrwxrwx')
  assert.equal(toSymbolic(0o4755), 'rwsr-xr-x')
  assert.equal(toSymbolic(0o4644), 'rwSr--r--')
  assert.equal(toSymbolic(0o2755), 'rwxr-sr-x')
  assert.equal(toSymbolic(0o2745), 'rwxr-Sr-x')
  assert.equal(toSymbolic(0o1777), 'rwxrwxrwt')
  assert.equal(toSymbolic(0o1666), 'rw-rw-rwT')
  assert.equal(toSymbolic(0o7777), 'rwsrwsrwt')
  assert.equal(toSymbolic(0o7000), '--S--S--T')
})

test('octal and symbolic chmod arguments', () => {
  assert.equal(toOctal(0o755), '755')
  assert.equal(toOctal(0o7), '007')
  assert.equal(toOctal(0o4755), '4755')
  assert.equal(toOctal(0o755, { pad: true }), '0755')
  assert.equal(toChmodSymbolic(0o755), 'u=rwx,g=rx,o=rx')
  assert.equal(toChmodSymbolic(0o640), 'u=rw,g=r,o=')
  assert.equal(toChmodSymbolic(0o4755), 'u=rwxs,g=rx,o=rx')
  assert.equal(toChmodSymbolic(0o1777), 'u=rwx,g=rwx,o=rwxt')
  // The symbolic command sets exactly the same mode, from any start.
  for (const mode of [0, 0o644, 0o755, 0o4755, 0o2770, 0o1777, 0o7777, 0o4644]) {
    for (const start of [0, 0o777, 0o7777]) assert.equal(applySymbolic(toChmodSymbolic(mode), start).mode, mode)
  }
})

test('reading octal modes', () => {
  assert.equal(parseMode('755').mode, 0o755)
  assert.equal(parseMode('0755').mode, 0o755)
  assert.equal(parseMode('00755').mode, 0o755)
  assert.equal(parseMode('4755').mode, 0o4755)
  assert.equal(parseMode('7').mode, 0o7, 'chmod reads 7 as 007')
  assert.equal(parseMode(' 644 ').kind, 'octal')
  assert.throws(() => parseMode('789'), /0 to 7/)
  assert.throws(() => parseMode('12345'), /too many digits/)
  assert.throws(() => parseMode(''), ChmodError)
})

test('reading ls -l strings', () => {
  assert.equal(parseMode('rwxr-xr-x').mode, 0o755)
  assert.equal(parseMode('-rw-r--r--').mode, 0o644)
  assert.deepEqual(parseMode('drwxr-sr-x'), { mode: 0o2755, fileType: 'directory', kind: 'ls', notes: [] })
  assert.equal(parseMode('rwsr-xr-x').mode, 0o4755)
  assert.equal(parseMode('rwSr--r--').mode, 0o4644)
  assert.equal(parseMode('rw-rw-rwT').mode, 0o1666)
  assert.equal(parseMode('drwxrwxrwt').mode, 0o1777)
  assert.equal(parseMode('-rw-r--r--@').mode, 0o644)
  assert.equal(parseMode('-rw-r--r--+').mode, 0o644)
  assert.equal(parseMode('lrwxrwxrwx').fileType, 'symbolic link')
  assert.throws(() => parseMode('wrxr-xr-x'), /not a valid permission string/)
  // Round trip for every mode.
  for (let mode = 0; mode <= 0o7777; mode++) assert.equal(parseMode(toSymbolic(mode)).mode, mode)
})

test('symbolic expressions behave like chmod', () => {
  const apply = (expr, start) => applySymbolic(expr, start).mode
  assert.equal(apply('u=rwx,g=rx,o=', 0o644), 0o750)
  assert.equal(apply('u+x', 0o644), 0o744)
  assert.equal(apply('go-w', 0o666), 0o644)
  assert.equal(apply('a+X', 0o644), 0o644, 'X adds nothing when no execute bit is set')
  assert.equal(apply('a+X', 0o744), 0o755)
  assert.equal(apply('+x', 0o644), 0o755)
  assert.equal(apply('g=u', 0o640), 0o660)
  assert.equal(apply('o=g', 0o750), 0o755)
  assert.equal(apply('u+s', 0o755), 0o4755)
  assert.equal(apply('g+s', 0o755), 0o2755)
  assert.equal(apply('o+t', 0o777), 0o1777)
  assert.equal(apply('u+t', 0o755), 0o755, 't only applies to others')
  assert.equal(apply('o+s', 0o755), 0o755, 's does not apply to others')
  assert.equal(apply('+t', 0o777), 0o1777)
  assert.equal(apply('a=', 0o7777), 0)
  assert.equal(apply('u=rw,go=r', 0o777), 0o644)
  assert.equal(apply('u+rw-x', 0o755), 0o655)
  assert.equal(apply('ug+w,o-rwx', 0o644), 0o660)
  assert.equal(apply('u=rwx', 0o4644), 0o744, 'u= clears setuid')
  assert.equal(apply('u+x,a+X', 0o644), 0o755, 'X sees the execute bit added earlier')
  assert.deepEqual(applySymbolic('+x', 0o644).notes, ['umask'])
  assert.deepEqual(applySymbolic('a+X', 0o644).notes, ['X'])
  for (const bad of ['u=q', 'z+x', 'u', 'g=ur', 'u+x,,g+w']) assert.throws(() => applySymbolic(bad, 0o644), ChmodError, bad)
})

test('telling expressions from numbers and ls strings', () => {
  assert.equal(isExpression('u+x'), true)
  assert.equal(isExpression('a=r'), true)
  assert.equal(isExpression('755'), false)
  assert.equal(isExpression('-rwxr-xr-x'), false)
  assert.equal(isExpression('rw-r--r--'), false)
  assert.equal(isExpression(''), false)
})

test('shell quoting of the file name', () => {
  assert.equal(shellQuote('script.sh'), 'script.sh')
  assert.equal(shellQuote('/var/www/html'), '/var/www/html')
  assert.equal(shellQuote('my file.txt'), "'my file.txt'")
  assert.equal(shellQuote("it's.txt"), "'it'\\''s.txt'")
  assert.equal(shellQuote('$(rm -rf).txt'), "'$(rm -rf).txt'")
})

test('calculator: ticking permissions', () => {
  const out = run({})
  const r = results(out)
  assert.equal(r.Octal, '755')
  assert.equal(r.Symbolic, 'rwxr-xr-x')
  assert.equal(r.Command, 'chmod 755 script.sh')
  assert.equal(r['Symbolic command'], 'chmod u=rwx,g=rx,o=rx script.sh')
  assert.equal(r['ls -l shows'], '-rwxr-xr-x')
  assert.equal(r['Owner can'], 'read, write, execute')
  assert.equal(r['Group can'], 'read, execute')
  assert.equal(r['Special bits'], 'none')
  assert.deepEqual(out.results.filter(x => x.primary).map(x => x.label), ['Octal', 'Symbolic', 'Command'])
  assert.deepEqual(out.table.rows[0], ['Owner', 'Yes', 'Yes', 'Yes', '7'])
  assert.deepEqual(out.table.rows[2], ['Others', 'Yes', '—', 'Yes', '5'])
  assert.equal(out.note, undefined)

  const special = results(run({ setuid: true, sticky: true, file: 'my file', recursive: true }))
  assert.equal(special.Octal, '5755')
  assert.equal(special.Symbolic, 'rwsr-xr-t')
  assert.equal(special.Command, "chmod -R 5755 'my file'")
  assert.equal(special['Special bits'], 'setuid, sticky bit')

  const none = results(run({ ur: false, uw: false, ux: false, gr: false, gx: false, or: false, ox: false, file: '' }))
  assert.equal(none.Octal, '000')
  assert.equal(none.Command, 'chmod 000 FILE')
  assert.equal(none['Owner can'], 'nothing')
  assert.match(run({ ow: true }).note, /world-writable/)
  assert.match(run({ setuid: true, ux: false }).note, /capital S or T/)
})

test('calculator: reading a mode', () => {
  const r = results(run({ mode: 'read', expression: '644' }))
  assert.equal(r.Symbolic, 'rw-r--r--')
  assert.equal(r.Command, 'chmod 644 script.sh')
  const ls = results(run({ mode: 'read', expression: 'drwxr-sr-x' }))
  assert.equal(ls.Octal, '2755')
  assert.equal(ls['ls -l shows'], 'drwxr-sr-x')
  assert.equal(ls['File type (from the ls string)'], 'directory')
  assert.equal(results(run({ mode: 'read', expression: 'u+x,go-r', start: '644' })).Octal, '700')
  assert.equal(results(run({ mode: 'read', expression: 'g+w', start: 'rw-r--r--' })).Octal, '664')
  assert.match(run({ mode: 'read', expression: '+x' }).note, /umask/)
  assert.match(run({ mode: 'read', expression: '999' }).error, /0 to 7/)
  assert.match(run({ mode: 'read', expression: 'u+x', start: 'g+w' }).error, /current mode must be/)
  assert.match(run({ mode: 'read', expression: 'Hello world 123' }).error, /not a symbolic mode/)
  assert.match(run({ mode: 'read', expression: '' }).error, /Enter a mode/)
})

test('calculator: copy buttons on the commands and mode codes, not on the plain-words rows', () => {
  // CalcTool shows a copy button on primary results and on rows with copy: true.
  const copyable = out => out.results.filter(r => r.primary || r.copy).map(r => r.label)
  assert.deepEqual(copyable(run({})), ['Octal', 'Symbolic', 'Command', 'Symbolic command', 'ls -l shows', 'With a leading zero'])
  assert.deepEqual(copyable(run({ mode: 'read', expression: 'drwxr-sr-x' })), ['Octal', 'Symbolic', 'Command', 'Symbolic command', 'ls -l shows', 'With a leading zero'])
  assert.equal(results(run({}))['With a leading zero'], '0755')
  assert.equal(chmodCalculator.copyResults, undefined)
})

test('calculator: inputs shown per mode', () => {
  const keys = overrides => visibleOptions(chmodCalculator, specValues(chmodCalculator, overrides)).map(o => o.key)
  assert.deepEqual(keys({}), ['mode', 'ur', 'uw', 'ux', 'gr', 'gw', 'gx', 'or', 'ow', 'ox', 'setuid', 'setgid', 'sticky', 'file', 'recursive'])
  assert.deepEqual(keys({ mode: 'read' }), ['mode', 'expression', 'file', 'recursive'])
  assert.deepEqual(keys({ mode: 'read', expression: 'u+x' }), ['mode', 'expression', 'start', 'file', 'recursive'])
})
