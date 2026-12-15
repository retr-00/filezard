import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  SemverError, parseVersion, formatVersion, compareVersions, versionDiff, coerceVersion, bumpVersion, parseRange, rangeText,
  checkRange, describeRange, semverCalculator, semverParser, RELEASES, MAX_VERSIONS, MAX_TABLE_ROWS,
} from './dev-misc-semver.js'
import { specValues, visibleOptions } from '../util.js'

const v = text => parseVersion(text)
const cmp = (a, b) => compareVersions(v(a), v(b))
const expand = (range, options) => rangeText(parseRange(range, options))
const sat = (range, version, options) => checkRange(v(version), parseRange(range, options), options).matches
const run = (input, overrides) => semverCalculator.run(input, specValues(semverCalculator, overrides))

test('parses valid versions (semver.org examples)', () => {
  const full = v('1.0.0-alpha.1+build.5')
  assert.deepEqual([full.major, full.minor, full.patch], [1n, 0n, 0n])
  assert.deepEqual(full.prerelease, ['alpha', 1n])
  assert.deepEqual(full.build, ['build', '5'])
  for (const ok of ['0.0.0', '1.2.3', '10.20.30', '1.0.0-alpha', '1.0.0-0.3.7', '1.0.0-x.7.z.92', '1.0.0-x-y-z.--', '1.0.0-alpha+001',
    '1.0.0+20130313144700', '1.0.0-beta+exp.sha.5114f85', '1.0.0+21AF26D3----117B344092BD', '1.2.3-0', '1.2.3+0123', '1.2.3----RC-SNAPSHOT.12.9.1--.12+788']) {
    assert.equal(formatVersion(v(ok)), ok, ok)
  }
  assert.equal(v('v1.2.3').prefixed, true)
  assert.equal(formatVersion(v('=1.2.3')), '1.2.3')
  assert.equal(formatVersion(v('  V2.0.0  ')), '2.0.0')
  assert.equal(v('1.2.3').prefixed, false)
  assert.equal(v('99999999999999999999.0.0').major, 99999999999999999999n)
})

test('rejects invalid versions with a reason', () => {
  const cases = [
    ['1.2', /three numbers.*write 1\.2\.0/],
    ['1', /write 1\.0\.0/],
    ['01.2.3', /major version "01" has a leading zero/],
    ['1.02.3', /minor version "02" has a leading zero/],
    ['1.2.3-01', /leading zero/],
    ['1.2.3-0123', /leading zero/],
    ['1.2.3-', /pre-release after "-" is empty/],
    ['1.2.3-a..b', /empty part/],
    ['1.2.3+', /Build metadata after "\+" is empty/],
    ['1.2.3+a+b', /letters A-Z, digits and hyphens/],
    ['1.2.3-α', /letters A-Z/],
    ['1.2.3.4', /4 numbers/],
    ['1..3', /empty number/],
    ['a.b.c', /not a whole number/],
    ['', /Enter a version/],
    ['v', /no version numbers/],
    ['Hello world 123', /not a whole number/],
  ]
  for (const [text, reason] of cases) assert.throws(() => v(text), err => err instanceof SemverError && reason.test(err.message), text)
})

test('precedence follows semver.org section 11', () => {
  const chain = ['1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta', '1.0.0-beta.2', '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0']
  for (let i = 1; i < chain.length; i++) {
    assert.equal(cmp(chain[i - 1], chain[i]), -1, `${chain[i - 1]} < ${chain[i]}`)
    assert.equal(cmp(chain[i], chain[i - 1]), 1)
  }
  assert.equal(cmp('1.0.0', '2.0.0'), -1)
  assert.equal(cmp('2.0.0', '2.1.0'), -1)
  assert.equal(cmp('2.1.0', '2.1.1'), -1)
  assert.equal(cmp('1.9.0', '1.10.0'), -1, 'numbers compare as numbers')
  assert.equal(cmp('1.2.3', '1.2.10'), -1)
  assert.equal(cmp('1.0.0+build.1', '1.0.0+build.2'), 0, 'build metadata is ignored')
  assert.equal(cmp('1.0.0-Beta', '1.0.0-alpha'), -1, 'ASCII order: capitals sort first')
  assert.equal(cmp('9007199254740993.0.0', '9007199254740992.0.0'), 1, 'beyond Number precision')
  assert.equal(cmp('1.0.0-2', '1.0.0-10'), -1)
})

test('version differences and coercion', () => {
  assert.equal(versionDiff(v('1.2.3'), v('2.0.0')), 'major')
  assert.equal(versionDiff(v('1.2.3'), v('1.3.0')), 'minor')
  assert.equal(versionDiff(v('1.2.3'), v('1.2.4')), 'patch')
  assert.equal(versionDiff(v('1.2.3-beta'), v('1.2.3')), 'pre-release')
  assert.equal(versionDiff(v('1.2.3+a'), v('1.2.3+b')), 'build metadata')
  assert.equal(versionDiff(v('1.2.3'), v('1.2.3')), 'none')
  assert.equal(coerceVersion('v1.2'), '1.2.0')
  assert.equal(coerceVersion('release 3'), '3.0.0')
  assert.equal(coerceVersion('1.2.3.4'), '1.2.3')
  assert.equal(coerceVersion('01.2.3'), '1.2.3')
  assert.equal(coerceVersion('x1.2'), '1.2.0')
  assert.equal(coerceVersion('abc'), null)
})

test('bumps match npm version', () => {
  const cases = [
    ['1.2.3', 'major', '', '2.0.0'], ['1.2.3', 'minor', '', '1.3.0'], ['1.2.3', 'patch', '', '1.2.4'],
    ['1.2.3-tag', 'major', '', '2.0.0'], ['1.0.0-1', 'major', '', '1.0.0'], ['1.2.0-1', 'minor', '', '1.2.0'],
    ['1.2.3-1', 'minor', '', '1.3.0'], ['1.2.3-beta', 'patch', '', '1.2.3'], ['1.2.3+build', 'patch', '', '1.2.4'],
    ['1.2.3-4', 'prerelease', '', '1.2.3-5'], ['1.2.3-alpha.0.beta', 'prerelease', '', '1.2.3-alpha.1.beta'],
    ['1.2.3-alpha.10.0.beta', 'prerelease', '', '1.2.3-alpha.10.1.beta'], ['1.2.3-alpha.9.beta', 'prerelease', '', '1.2.3-alpha.10.beta'],
    ['1.2.3', 'prerelease', '', '1.2.4-0'], ['1.2.3-beta', 'prerelease', '', '1.2.3-beta.0'],
    ['1.2.0', 'prepatch', '', '1.2.1-0'], ['1.2.0-1', 'prepatch', '', '1.2.1-0'], ['1.2.0', 'preminor', '', '1.3.0-0'],
    ['1.2.3-1', 'preminor', '', '1.3.0-0'], ['1.2.0', 'premajor', '', '2.0.0-0'], ['1.2.3-1', 'premajor', '', '2.0.0-0'],
    ['1.2.3', 'prerelease', 'dev', '1.2.4-dev.0'], ['1.2.3-dev', 'prerelease', 'dev', '1.2.3-dev.0'],
    ['1.2.3-dev.0', 'prerelease', 'dev', '1.2.3-dev.1'], ['1.2.3-0', 'prerelease', 'dev', '1.2.3-dev.0'],
    ['1.2.3-alpha.0', 'prerelease', 'dev', '1.2.3-dev.0'], ['1.2.3-dev.bar', 'prerelease', 'dev', '1.2.3-dev.0'],
    ['1.2.0', 'prepatch', 'dev', '1.2.1-dev.0'], ['1.2.3-1', 'preminor', 'dev', '1.3.0-dev.0'], ['1.2.3-1', 'premajor', 'dev', '2.0.0-dev.0'],
    ['1.2.3', 'major', 'dev', '2.0.0'],
  ]
  for (const [from, release, preid, expected] of cases) assert.equal(formatVersion(bumpVersion(v(from), release, preid)), expected, `${from} ${release} ${preid}`)
  assert.throws(() => bumpVersion(v('1.2.3'), 'prerelease', '01'), /leading zero/)
  assert.throws(() => bumpVersion(v('1.2.3'), 'prerelease', 'a b'), /letters A-Z/)
  assert.throws(() => bumpVersion(v('1.2.3'), 'huge'), /Unknown release/)
})

test('ranges expand like npm', () => {
  const cases = [
    ['^1.2.3', '>=1.2.3 <2.0.0-0'], ['^0.2.3', '>=0.2.3 <0.3.0-0'], ['^0.0.3', '>=0.0.3 <0.0.4-0'],
    ['^1.2.3-beta.2', '>=1.2.3-beta.2 <2.0.0-0'], ['^0.0.3-beta', '>=0.0.3-beta <0.0.4-0'], ['^1.2.x', '>=1.2.0 <2.0.0-0'],
    ['^0.0.x', '>=0.0.0 <0.1.0-0'], ['^0.0', '>=0.0.0 <0.1.0-0'], ['^1.x', '>=1.0.0 <2.0.0-0'], ['^0.x', '>=0.0.0 <1.0.0-0'],
    ['~1.2.3', '>=1.2.3 <1.3.0-0'], ['~1.2', '>=1.2.0 <1.3.0-0'], ['~1', '>=1.0.0 <2.0.0-0'], ['~0.2.3', '>=0.2.3 <0.3.0-0'],
    ['~0.2', '>=0.2.0 <0.3.0-0'], ['~0', '>=0.0.0 <1.0.0-0'], ['~1.2.3-beta.2', '>=1.2.3-beta.2 <1.3.0-0'], ['~>1.2', '>=1.2.0 <1.3.0-0'],
    ['1.2.3 - 2.3.4', '>=1.2.3 <=2.3.4'], ['1.2 - 2.3.4', '>=1.2.0 <=2.3.4'], ['1.2.3 - 2.3', '>=1.2.3 <2.4.0-0'], ['1.2.3 - 2', '>=1.2.3 <3.0.0-0'],
    ['*', '*'], ['', '*'], ['x', '*'], ['1.x', '>=1.0.0 <2.0.0-0'], ['1.2.x', '>=1.2.0 <1.3.0-0'], ['1', '>=1.0.0 <2.0.0-0'],
    ['1.2', '>=1.2.0 <1.3.0-0'], ['>1', '>=2.0.0'], ['>1.2', '>=1.3.0'], ['<1.2', '<1.2.0-0'], ['<=1.2', '<1.3.0-0'], ['<=1', '<2.0.0-0'],
    ['>=1.2', '>=1.2.0'], ['=1.2.3', '1.2.3'], ['1.2.3', '1.2.3'], ['>*', '<0.0.0-0'], ['>= 1.2.3', '>=1.2.3'], ['^ 1.2', '>=1.2.0 <2.0.0-0'],
    ['1.x || >=2.5.0 || 5.0.0 - 7.2.3', '>=1.0.0 <2.0.0-0 || >=2.5.0 || >=5.0.0 <=7.2.3'], ['>=1.0.0 <1.5.0', '>=1.0.0 <1.5.0'],
    ['^1.2.3+build', '>=1.2.3 <2.0.0-0'], ['v1.2.3', '1.2.3'],
  ]
  for (const [range, expected] of cases) assert.equal(expand(range), expected, range)
  assert.equal(expand('2.x', { includePrerelease: true }), '>=2.0.0-0 <3.0.0-0')
  assert.equal(expand('^2.0.0', { includePrerelease: true }), '>=2.0.0 <3.0.0-0')
})

test('invalid ranges are reported', () => {
  for (const bad of ['blerg', '>>1', '1.2.3.4', '^01.2', '1 | 2', '1.2.x-beta', '>=', '=>1.0.0']) {
    assert.throws(() => parseRange(bad), SemverError, bad)
  }
})

test('versions inside ranges (npm range-include cases)', () => {
  const yes = [
    ['1.0.0 - 2.0.0', '1.2.3'], ['^1.2.3+build', '1.2.3'], ['^1.2.3+build', '1.3.0'], ['*', '1.2.3'], ['>=1.0.0', '1.0.0'], ['>=1.0.0', '1.1.0'],
    ['>1.0.0', '1.0.1'], ['<=2.0.0', '2.0.0'], ['<=2.0.0', '1.9999.9999'], ['<=2.0.0', '0.2.9'], ['<2.0.0', '1.9999.9999'], ['>= 1.0.0', '1.0.0'],
    ['~2.4', '2.4.0'], ['~2.4', '2.4.5'], ['~1', '1.2.3'], ['~>1', '1.2.3'], ['~ 1.0', '1.0.2'], ['>=1', '1.0.0'], ['<1.2', '1.1.1'],
    ['~v0.5.4-pre', '0.5.5'], ['~v0.5.4-pre', '0.5.4'], ['=0.7.x', '0.7.2'], ['<=0.7.x', '0.7.2'], ['>=0.7.x', '0.7.2'], ['<=0.7.x', '0.6.2'],
    ['~1.2.1 >=1.2.3', '1.2.3'], ['~1.2.1 =1.2.3', '1.2.3'], ['~1.2.1 1.2.3', '1.2.3'], ['>=1.2.1 1.2.3', '1.2.3'], ['>=1.2', '1.2.8'],
    ['^1.2.3', '1.8.1'], ['^0.1.2', '0.1.2'], ['^0.1', '0.1.2'], ['^0.0.1', '0.0.1'], ['^1.2', '1.4.2'], ['^1.2 ^1', '1.4.2'],
    ['^1.2.3-alpha', '1.2.3-pre'], ['^1.2.0-alpha', '1.2.0-pre'], ['^0.0.1-alpha', '0.0.1-beta'], ['^0.0.1-alpha', '0.0.1'],
    ['^0.1.1-alpha', '0.1.1-beta'], ['^x', '1.2.3'], ['x - 1.0.0', '0.9.7'], ['x - 1.x', '0.9.7'], ['1.0.0 - x', '1.9.7'], ['1.x - x', '1.9.7'],
    ['<=7.x', '7.9.9'], ['2.x || 3.x', '3.1.0'], ['1.2.3-beta.1 - 1.2.3', '1.2.3-beta.5'],
  ]
  for (const [range, version] of yes) assert.equal(sat(range, version), true, `${version} in ${range}`)
})

test('versions outside ranges (npm range-exclude cases)', () => {
  const no = [
    ['1.0.0 - 2.0.0', '2.2.3'], ['1.2.3+asdf - 2.4.3+asdf', '1.2.3-pre.2'], ['^1.2.3+build', '2.0.0'], ['^1.2.3+build', '1.2.0'],
    ['^1.2.3', '1.2.3-pre'], ['^1.2', '1.2.0-pre'], ['>1.2', '1.3.0-beta'], ['<=1.2.3', '1.2.3-beta'], ['^1.2.3', '1.2.3-beta'],
    ['=0.7.x', '0.7.0-asdf'], ['>=0.7.x', '0.7.0-asdf'], ['<=0.7.x', '0.7.0-asdf'], ['<1', '1.0.0-beta'], ['< 1', '1.0.0-beta'],
    ['1.0.0', '1.0.1'], ['>=1.0.0', '0.0.0'], ['>=1.0.0', '0.1.0'], ['>1.0.0', '0.0.1'], ['<=2.0.0', '3.0.0'], ['<2.0.0', '2.0.0'],
    ['>=0.1.97', '0.1.93'], ['0.1.20 || 1.2.4', '1.2.3'], ['>=0.2.3 || <0.0.1', '0.0.3'], ['>=0.2.3 || <0.0.1', '0.2.2'],
    ['2.x.x', '1.1.3'], ['2.x.x', '3.1.3'], ['1.2.x', '1.3.3'], ['1.2.x || 2.x', '3.1.3'], ['1.2.x || 2.x', '1.1.3'], ['2.*.*', '1.1.3'],
    ['1.2.*', '1.3.3'], ['2', '1.1.2'], ['2.3', '2.4.1'], ['~0.0.1', '0.1.0-alpha'], ['~0.0.1', '0.1.0'], ['~2.4', '2.5.0'], ['~2.4', '2.3.9'],
    ['~>3.2.1', '3.3.2'], ['~>3.2.1', '3.2.0'], ['~1', '0.2.3'], ['~>1', '2.2.3'], ['~1.0', '1.1.0'], ['<1', '1.0.0'], ['>=1.2', '1.1.1'],
    ['=0.7.x', '0.8.2'], ['>=0.7.x', '0.6.2'], ['<0.7.x', '0.7.2'], ['<1.2.3', '1.2.3-beta'], ['=1.2.3', '1.2.3-beta'], ['>1.2', '1.2.8'],
    ['^0.0.1', '0.0.2'], ['^1.2.3', '2.0.0-alpha'], ['^1.2.3', '1.2.2'], ['^1.2', '1.1.9'], ['*', '1.2.3-foo'], ['^0.0.1-alpha', '0.0.2-alpha'],
    ['>*', '1.0.0'],
  ]
  for (const [range, version] of no) assert.equal(sat(range, version), false, `${version} not in ${range}`)
})

test('letting pre-releases match', () => {
  const inc = { includePrerelease: true }
  const yes = [
    ['2.x', '2.0.0-pre.0'], ['2.x', '2.1.0-pre.0'], ['1.1.x', '1.1.0-a'], ['1.1.x', '1.1.1-a'], ['*', '1.0.0-rc1'], ['^1.0.0-0', '1.0.1-rc1'],
    ['^1.0.0-rc2', '1.0.1-rc1'], ['^1.0.0', '1.0.1-rc1'], ['^1.0.0', '1.1.0-rc1'], ['1 - 2', '2.0.0-pre'], ['1 - 2', '1.0.0-pre'],
    ['1.0 - 2', '1.0.0-pre'], ['=0.7.x', '0.7.0-asdf'], ['>=0.7.x', '0.7.0-asdf'], ['<=0.7.x', '0.7.0-asdf'], ['>=1.0.0 <=1.1.0', '1.1.0-pre'],
  ]
  for (const [range, version] of yes) assert.equal(sat(range, version, inc), true, `${version} in ${range} with pre-releases`)
  const no = [['^1.0.0', '1.0.0-rc1'], ['^1.2.3-rc2', '2.0.0'], ['^1.0.0', '2.0.0-rc1'], ['<2', '2.0.0-beta']]
  for (const [range, version] of no) assert.equal(sat(range, version, inc), false, `${version} not in ${range} with pre-releases`)
})

test('reasons and plain-English range descriptions', () => {
  const sets = parseRange('^1.2.0')
  assert.equal(checkRange(v('1.0.0'), sets).reason, 'not >=1.2.0')
  assert.equal(checkRange(v('2.0.0-rc.1'), sets).reason, 'not <2.0.0-0')
  assert.equal(checkRange(v('1.4.0-beta.2'), sets).reason, 'a pre-release, and the range names no pre-release of 1.4.0')
  assert.equal(describeRange(sets), '1.2.0 or later and below 2.0.0 (no 2.0.0 pre-releases)')
  assert.equal(describeRange(parseRange('*')), 'any version')
  assert.equal(describeRange(parseRange('1.2.3')), 'exactly 1.2.3')
  assert.equal(describeRange(parseRange('>*')), 'no version')
  assert.equal(describeRange(parseRange('>1.2.3 || <=0.5.0')), 'later than 1.2.3, or up to 0.5.0')
})

test('tool: check a list against a range (default mode with the sample)', () => {
  const out = run(semverCalculator.input.sample, {})
  assert.equal(out.output, '1.2.0\n1.2.3\n1.4.0\n1.10.1')
  const stats = Object.fromEntries(out.stats.map(s => [s.label, s.value]))
  assert.deepEqual(stats, { Matching: '4 of 9', 'Highest match': '1.10.1', 'Lowest match': '1.2.0', 'Range means': '>=1.2.0 <2.0.0-0' })
  assert.deepEqual(out.table.rows[0], ['1.0.0', 'No', 'not >=1.2.0'])
  assert.deepEqual(out.table.rows[9], ['1.2', 'Invalid', 'SemVer needs three numbers, MAJOR.MINOR.PATCH: write 1.2.0.'])
  assert.match(out.note, /means: 1\.2\.0 or later/)
  assert.match(out.note, /One line is not valid SemVer/)
  const withPre = run(semverCalculator.input.sample, { prerelease: true })
  assert.equal(withPre.stats[0].value, '5 of 9')
  assert.match(run('1.2.3', { range: '>>1' }).error, /range could not be read/)
  assert.match(run('Hello world 123', {}).error, /No valid versions found/)
  assert.match(run('   \n  ', {}).error, /Enter one or more versions/)
})

test('tool: sort, bump and compare', () => {
  const sorted = run(semverCalculator.input.sample, { mode: 'sort' })
  assert.equal(sorted.output, '1.0.0\n1.2.0\n1.2.3\n1.4.0-beta.2\n1.4.0\n1.10.1\n2.0.0-rc.1\n2.0.0\n2.1.0')
  assert.equal(run('1.0.0\n2.0.0\n1.0.0', { mode: 'sort', order: 'desc' }).output, '2.0.0\n1.0.0')
  assert.equal(run('1.0.0\n2.0.0\n1.0.0', { mode: 'sort', unique: false }).output, '1.0.0\n1.0.0\n2.0.0')

  const one = run('1.2.3', { mode: 'bump' })
  assert.equal(one.output, '1.3.0')
  assert.equal(one.table.rows.length, RELEASES.length)
  assert.deepEqual(one.table.rows.map(r => r[1]), ['2.0.0', '1.3.0', '1.2.4', '2.0.0-beta.0', '1.3.0-beta.0', '1.2.4-beta.0', '1.2.4-beta.0'])
  assert.equal(run('1.2.3\n2.0.0-rc.1', { mode: 'bump', release: 'prerelease', preid: 'rc' }).output, '1.2.4-rc.0\n2.0.0-rc.2')
  assert.match(run('1.2.3', { mode: 'bump', release: 'prerelease', preid: '01' }).error, /leading zero/)

  const compared = run('1.2.3', { mode: 'compare' })
  assert.equal(compared.output, '1.2.3 < 2.0.0')
  assert.deepEqual(compared.stats.map(s => s.value), ['1.2.3 < 2.0.0', 'major', '2.0.0'])
  const many = run('1.0.0\n2.0.0+build\n3.0.0', { mode: 'compare' })
  assert.deepEqual(many.table.rows.map(r => r[1]), ['older than 2.0.0', 'same precedence as 2.0.0', 'newer than 2.0.0'])
  assert.match(many.note, /Build metadata/)
  assert.match(run('1.0.0', { mode: 'compare', other: 'two' }).error, /Compare with/)
})

test('tool: options shown per mode', () => {
  const keys = overrides => visibleOptions(semverCalculator, specValues(semverCalculator, overrides)).map(o => o.key)
  assert.deepEqual(keys({}), ['mode', 'range', 'prerelease'])
  assert.deepEqual(keys({ mode: 'bump' }), ['mode', 'release'])
  assert.deepEqual(keys({ mode: 'bump', release: 'preminor' }), ['mode', 'release', 'preid'])
  assert.deepEqual(keys({ mode: 'parse' }), ['mode'])
})

test('very long lists are capped and say so', () => {
  const many = Array.from({ length: 2500 }, (_, i) => `1.${i}.0`).join('\n')
  const sorted = run(many, { mode: 'sort' })
  assert.equal(sorted.output.split('\n').length, 2500)
  assert.equal(sorted.table.rows.length, MAX_TABLE_ROWS)
  assert.match(sorted.note, /first 2,000 rows/)
  const huge = Array.from({ length: MAX_VERSIONS + 5 }, (_, i) => `0.0.${i}`).join('\n')
  const capped = run(huge, { mode: 'sort' })
  assert.equal(capped.output.split('\n').length, MAX_VERSIONS)
  assert.match(capped.note, /first 20,000 versions were read/)
  assert.equal(run('1.0.0\n2.0.0', { mode: 'sort' }).note, undefined)
})

test('SemVer parser preset', () => {
  assert.equal(semverParser.options.some(o => o.key === 'mode'), false)
  assert.deepEqual(visibleOptions(semverParser), [])
  const parse = input => semverParser.run(input, specValues(semverParser))
  const single = parse('2.1.0-rc.1+build.42')
  assert.deepEqual(single.stats.map(s => [s.label, s.value]), [
    ['Major', '2'], ['Minor', '1'], ['Patch', '0'], ['Pre-release', 'rc.1'], ['Build', 'build.42'], ['Stable release', 'No'],
  ])
  assert.deepEqual(JSON.parse(single.output), {
    input: '2.1.0-rc.1+build.42', valid: true, version: '2.1.0-rc.1+build.42', major: 2, minor: 1, patch: 0, prerelease: ['rc', 1], build: ['build', '42'], stable: false,
  })
  const bad = parse('1.2')
  assert.match(bad.error, /three numbers/)
  assert.match(bad.table.rows[0][7], /Closest valid version: 1\.2\.0/)
  const many = parse(semverParser.input.sample)
  assert.deepEqual(many.stats, [{ label: 'Valid', value: 2 }, { label: 'Invalid', value: 3 }])
  assert.equal(JSON.parse(many.output).length, 5)
  assert.match(many.table.rows[1][7], /prefix is not part of SemVer/)
  assert.equal(JSON.parse(parse('99999999999999999999.0.0').output).major, '99999999999999999999')
})

test('tool: parsing downloads JSON as .json; the other modes keep versions.txt', () => {
  for (const out of [run('1.2.3', { mode: 'parse' }), run('1.2', { mode: 'parse' }), run(semverParser.input.sample, { mode: 'parse' })]) {
    assert.deepEqual([out.filename, out.type], ['versions.json', 'application/json'])
    assert.doesNotThrow(() => JSON.parse(out.output), 'the file holds JSON, even for invalid versions')
  }
  const preset = semverParser.run('2.0.0', specValues(semverParser))
  assert.deepEqual([preset.filename, preset.type], [semverParser.output.filename, semverParser.output.type])
  for (const mode of ['range', 'sort', 'bump', 'compare']) {
    const out = run(semverCalculator.input.sample, { mode })
    assert.equal(out.filename, undefined, mode)
    assert.equal(out.type, undefined, mode)
  }
  assert.equal(semverCalculator.output.filename, 'versions.txt')
})
