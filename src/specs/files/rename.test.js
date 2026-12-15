import { test } from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import {
  RENAME_OPTIONS, replaceText, newName, numberingOrder, planRenames, planCounts, executeRenames, undoRows,
  renameErrorMessage, renamedCopiesZip, zipDate, tempNameFor, recoveryNoteName,
} from './rename.js'
import { formatZipDate } from './zip-read.js'
import { formatDateTime } from './files-util.js'
import { specValues, visibleOptions } from '../util.js'

const spec = { options: RENAME_OPTIONS }
const opts = overrides => specValues(spec, overrides)
const when = new Date(2024, 2, 5, 6, 7, 8).getTime()
const item = (path, size = 1, lastModified = when) => ({ path, name: path.split('/').pop(), size, lastModified })

test('the numbering options only show when the pattern uses {n}', () => {
  assert.ok(!visibleOptions(spec).some(o => o.key === 'digits'))
  assert.ok(visibleOptions(spec, opts({ pattern: 'Photo {N}' })).some(o => o.key === 'digits'))
  assert.ok(!visibleOptions(spec).some(o => o.key === 'matchCase'))
})

test('find and replace is plain text, optionally case-sensitive', () => {
  assert.equal(replaceText('IMG_001 img_002', 'img_', 'Photo-'), 'Photo-001 Photo-002')
  assert.equal(replaceText('IMG_001 img_002', 'img_', 'Photo-', true), 'IMG_001 Photo-002')
  assert.equal(replaceText('a.b.c', '.', '$&'), 'a$&b$&c', 'no regular expressions, no $ patterns')
  assert.equal(replaceText('same', '', 'x'), 'same')
})

test('patterns with number, date, time and folder', () => {
  const photo = item('Trip/IMG_0001.JPG')
  assert.equal(newName(photo, 0, opts({ pattern: 'Holiday {n} {date}' }), { folderName: 'Trip' }).name, 'Holiday 001 2024-03-05.JPG')
  assert.equal(newName(photo, 4, opts({ pattern: '{folder}-{n}', start: 10, step: 5, digits: 2, extension: 'lower' }), { folderName: 'Trip' }).name, 'Trip-30.jpg')
  assert.equal(newName(photo, 0, opts({ pattern: '{date}_{time}_{name}' })).name, '2024-03-05_06-07-08_IMG_0001.JPG')
  assert.equal(newName({ ...photo, lastModified: 0 }, 0, opts({ pattern: '{date}' })).name, 'no-date.JPG')
  assert.equal(newName(photo, 0, opts({ pattern: '{unknown} {name}' })).name, '{unknown} IMG_0001.JPG')
  assert.equal(newName(item('README'), 0, opts({ pattern: '{name}-old' })).name, 'README-old', 'no extension stays without one')
})

test('letter case, spaces and accents', () => {
  const f = name => newName(item(name), 0, opts())
  assert.equal(newName(item('My Holiday Photo (1).jpg'), 0, opts({ caseMode: 'kebab' })).name, 'my-holiday-photo-1.jpg')
  assert.equal(newName(item('My Holiday Photo.jpg'), 0, opts({ caseMode: 'snake' })).name, 'my_holiday_photo.jpg')
  assert.equal(newName(item('My Holiday Photo.jpg'), 0, opts({ caseMode: 'camel' })).name, 'myHolidayPhoto.jpg')
  assert.equal(newName(item('my holiday photo.JPG'), 0, opts({ caseMode: 'capitalized' })).name, 'My Holiday Photo.JPG')
  assert.equal(newName(item('Report Final.PDF'), 0, opts({ caseMode: 'lower', extension: 'lower' })).name, 'report final.pdf')
  assert.equal(newName(item('a b  c.txt'), 0, opts({ spaces: 'underscore' })).name, 'a_b_c.txt')
  assert.equal(newName(item('a b  c.txt'), 0, opts({ spaces: 'hyphen' })).name, 'a-b-c.txt')
  assert.equal(newName(item('a b  c.txt'), 0, opts({ spaces: 'remove' })).name, 'abc.txt')
  assert.equal(newName(item('Crème brûlée.txt'), 0, opts({ accents: true })).name, 'Creme brulee.txt')
  assert.equal(f('unchanged.txt').name, 'unchanged.txt')
})

test('names are made valid and empty names are refused', () => {
  assert.equal(newName(item('x.txt'), 0, opts({ pattern: 'a/b:c?' })).name, 'a_b_c_.txt')
  assert.equal(newName(item('x.txt'), 0, opts({ pattern: 'con' })).name, '_con.txt')
  const empty = newName(item('x.txt'), 0, opts({ pattern: '   ' }))
  assert.equal(empty.name, 'x.txt')
  assert.match(empty.error, /empty/)
})

test('numbering order', () => {
  const list = [item('b10.txt', 3, 3000), item('b2.txt', 1, 1000), item('a.txt', 2, 2000)]
  assert.deepEqual(numberingOrder(list, 'name').map(i => i.name), ['a.txt', 'b2.txt', 'b10.txt'])
  assert.deepEqual(numberingOrder(list, 'modified').map(i => i.name), ['b2.txt', 'a.txt', 'b10.txt'])
  assert.deepEqual(numberingOrder(list, 'newest').map(i => i.name), ['b10.txt', 'a.txt', 'b2.txt'])
  assert.deepEqual(numberingOrder(list, 'size').map(i => i.name), ['b2.txt', 'a.txt', 'b10.txt'])
  assert.deepEqual(numberingOrder(list, 'listed').map(i => i.name), ['b10.txt', 'b2.txt', 'a.txt'])
})

test('plans never give two files in one folder the same name', () => {
  const rows = planRenames([item('a.txt'), item('b.txt'), item('c.txt'), item('sub/d.txt')], opts({ pattern: 'same' }))
  assert.deepEqual(rows.map(r => [r.dir, r.to, r.status]), [
    ['', 'same.txt', 'rename'], ['', 'same (2).txt', 'adjusted'], ['', 'same (3).txt', 'adjusted'], ['sub', 'same.txt', 'rename'],
  ])
  assert.deepEqual(planCounts(rows), { total: 4, changing: 4, same: 0, adjusted: 2, errors: 0 })
})

test('names that stay, other files and folders are never overwritten (ignoring case)', () => {
  const occupied = new Map([['', ['photo.txt', 'Archive']]])
  const rows = planRenames([item('Readme.txt'), item('notes.txt'), item('x.txt')], opts({ find: 'notes', replace: 'README' }), { occupied })
  assert.deepEqual(rows.map(r => [r.from, r.to, r.status]), [['notes.txt', 'README (2).txt', 'adjusted'], ['Readme.txt', 'Readme.txt', 'same'], ['x.txt', 'x.txt', 'same']])
  const taken = planRenames([item('a.txt')], opts({ pattern: 'PHOTO' }), { occupied })
  assert.equal(taken[0].to, 'PHOTO (2).txt')
  const folder = planRenames([item('a.txt')], opts({ pattern: 'archive', extension: 'keep' }), { occupied: new Map([['', ['Archive.txt']]]) })
  assert.equal(folder[0].to, 'archive (2).txt')
  // A change of case only is a real rename and does not collide with itself.
  const caseOnly = planRenames([item('PHOTO.JPG')], opts({ extension: 'lower' }))
  assert.deepEqual([caseOnly[0].to, caseOnly[0].status], ['PHOTO.jpg', 'rename'])
})

// An in-memory folder that, like Windows and macOS, ignores case in names.
function fakeFolder(names, { failOn = null } = {}) {
  const files = new Map(names.map(n => [n.toLowerCase(), { name: n, content: `content of ${n}` }]))
  const adapter = {
    async exists(row, name) { return files.has(name.toLowerCase()) },
    async rename(row, from, to) {
      if (failOn && failOn(from, to)) throw Object.assign(new Error('nope'), { name: 'NotSupportedError' })
      const file = files.get(from.toLowerCase())
      if (!file) throw Object.assign(new Error('missing'), { name: 'NotFoundError' })
      if (files.has(to.toLowerCase()) && to.toLowerCase() !== from.toLowerCase()) throw Object.assign(new Error('exists'), { name: 'InvalidModificationError' })
      files.delete(from.toLowerCase())
      file.name = to
      files.set(to.toLowerCase(), file)
    },
  }
  const state = () => Object.fromEntries([...files.values()].map(f => [f.name, f.content]).sort())
  return { adapter, files, state }
}

const row = (from, to, status = 'rename') => ({ item: { name: from }, dir: '', from, to, status, message: '' })

test('in-place renaming handles swaps, chains and case-only changes without losing a file', async () => {
  const folder = fakeFolder(['a.txt', 'b.txt', 'c.txt', 'PHOTO.JPG', 'keep.txt'])
  const rows = [row('a.txt', 'b.txt'), row('b.txt', 'c.txt'), row('c.txt', 'a.txt'), row('PHOTO.JPG', 'photo.jpg'), row('keep.txt', 'keep.txt', 'same')]
  const progress = []
  const result = await executeRenames(rows, folder.adapter, { progress: f => progress.push(f) })
  assert.equal(result.renamed.length, 4)
  assert.deepEqual(result.failed, [])
  assert.deepEqual(folder.state(), {
    'a.txt': 'content of c.txt', 'b.txt': 'content of a.txt', 'c.txt': 'content of b.txt', 'keep.txt': 'content of keep.txt', 'photo.jpg': 'content of PHOTO.JPG',
  })
  assert.equal(progress.at(-1), 1)
  // Undo puts every name back.
  const undo = await executeRenames(undoRows(result.renamed), folder.adapter)
  assert.equal(undo.renamed.length, 4)
  assert.deepEqual(folder.state(), {
    'a.txt': 'content of a.txt', 'b.txt': 'content of b.txt', 'c.txt': 'content of c.txt', 'keep.txt': 'content of keep.txt', 'PHOTO.JPG': 'content of PHOTO.JPG',
  })
})

test('if renaming fails part way through the first phase, everything is put back', async () => {
  let calls = 0
  const folder = fakeFolder(['a.txt', 'b.txt', 'c.txt'], { failOn: () => ++calls === 3 })
  const before = folder.state()
  const result = await executeRenames([row('a.txt', 'x.txt'), row('b.txt', 'y.txt'), row('c.txt', 'z.txt')], folder.adapter)
  assert.equal(result.error, 'This browser cannot rename files in place.')
  assert.deepEqual(result.renamed, [])
  assert.deepEqual(result.leftovers, [])
  assert.deepEqual(folder.state(), before)
})

test('a name taken after planning stops the run before anything moves', async () => {
  const folder = fakeFolder(['a.txt', 'b.txt'])
  const realExists = folder.adapter.exists
  folder.adapter.exists = async (r, name) => name === 'new.txt' || realExists(r, name)
  const before = folder.state()
  const result = await executeRenames([row('a.txt', 'new.txt'), row('b.txt', 'other.txt')], folder.adapter)
  assert.deepEqual(result.renamed, [])
  assert.equal(result.stale, true)
  assert.match(result.error, /“new\.txt” already exists/)
  assert.deepEqual(folder.state(), before)
})

// A folder like Chromium's local file system: names ignore case, and move() onto an
// existing file REPLACES it (what FileSystemHandle.move does), so any unchecked move loses data.
function replacingFolder(names, { afterRename } = {}) {
  const files = new Map(names.map(n => [n.toLowerCase(), { name: n, content: `content of ${n}` }]))
  let renames = 0
  const adapter = {
    async exists(r, name) { return files.has(name.toLowerCase()) },
    async rename(r, from, to) {
      const file = files.get(from.toLowerCase())
      if (!file) throw Object.assign(new Error('missing'), { name: 'NotFoundError' })
      files.delete(from.toLowerCase())
      file.name = to
      files.set(to.toLowerCase(), file) // whatever was there is gone
      afterRename?.(++renames, files)
    },
  }
  const add = name => files.set(name.toLowerCase(), { name, content: `content of ${name}` })
  const contents = () => [...files.values()].map(f => f.content).sort()
  const names_ = () => [...files.values()].map(f => f.name).sort()
  return { adapter, files, add, contents, names: names_ }
}

const shiftUp = ['001.jpg', '002.jpg', '003.jpg', '004.jpg', '005.jpg']
const shiftRows = () => shiftUp.map((name, i) => row(name, `00${i + 2}.jpg`))

test('a file that appears during the run is never overwritten: the blocked file keeps a temporary name with its old name in it', async () => {
  // 006.jpg arrives (a sync client, say) once every file has its temporary name.
  const folder = replacingFolder(shiftUp, { afterRename: (n, files) => { if (n === 5) files.set('006.jpg', { name: '006.jpg', content: 'content of 006.jpg' }) } })
  const result = await executeRenames(shiftRows(), folder.adapter)
  assert.deepEqual(result.renamed.map(r => r.to), ['002.jpg', '003.jpg', '004.jpg', '005.jpg'])
  assert.equal(result.failed.length, 1)
  const [blocked] = result.failed
  assert.equal(blocked.restored, false, '005.jpg now holds the old 004.jpg, so the file cannot go back there')
  assert.match(blocked.message, /“006\.jpg” already exists/)
  assert.match(blocked.temp, /^renaming-[0-9a-f]{12}-005\.jpg$/)
  // Every file's content is still there: nothing was replaced.
  assert.deepEqual(folder.contents(), [...shiftUp, '006.jpg'].map(n => `content of ${n}`).sort())
  assert.deepEqual(folder.names(), ['002.jpg', '003.jpg', '004.jpg', '005.jpg', '006.jpg', blocked.temp].sort())
})

test('a file added before the run, but after the folder was read, stops it before anything moves', async () => {
  const folder = replacingFolder([...shiftUp, '006.jpg'])
  const result = await executeRenames(shiftRows(), folder.adapter)
  assert.equal(result.stale, true)
  assert.match(result.error, /“006\.jpg” already exists/)
  assert.deepEqual(folder.names(), [...shiftUp, '006.jpg'])
  assert.deepEqual(folder.contents(), [...shiftUp, '006.jpg'].map(n => `content of ${n}`).sort())
})

test('putting names back after a failed first phase never replaces a file that took the old name', async () => {
  let intruder = false
  const folder = replacingFolder(['a.txt', 'b.txt', 'c.txt'], {
    afterRename: (n, files) => {
      if (n === 2) { files.set('a.txt', { name: 'a.txt', content: 'a new a.txt from another program' }); intruder = true }
    },
  })
  const failing = { ...folder.adapter, rename: async (r, from, to) => { if (from === 'c.txt') throw Object.assign(new Error('busy'), { name: 'NoModificationAllowedError' }); return folder.adapter.rename(r, from, to) } }
  const result = await executeRenames([row('a.txt', 'x.txt'), row('b.txt', 'y.txt'), row('c.txt', 'z.txt')], failing)
  assert.ok(intruder)
  assert.match(result.error, /in use or read-only/)
  assert.equal(result.leftovers.length, 1)
  assert.match(result.leftovers[0], /^renaming-[0-9a-f]{12}-a\.txt \(was a\.txt\)$/)
  assert.ok(folder.contents().includes('a new a.txt from another program'))
  assert.ok(folder.contents().includes('content of a.txt'))
  assert.deepEqual(folder.names().filter(n => !n.startsWith('renaming-')), ['a.txt', 'b.txt', 'c.txt'])
})

test('an interrupted run leaves temporary names that hold the old names, and a recovery note in the folder', async () => {
  const folder = replacingFolder(['Contract - signed.pdf', 'Tax return 2025.pdf', 'Passport scan.jpg'])
  let calls = 0
  // The page closes when the second phase starts: nothing after that ever happens.
  const closing = {
    exists: (r, name) => (calls >= 3 ? new Promise(() => {}) : folder.adapter.exists(r, name)),
    rename: async (r, from, to) => { calls++; return folder.adapter.rename(r, from, to) },
  }
  const notes = new Map()
  const note = { write: async (name, text) => { notes.set(name, text) }, remove: async name => { notes.delete(name) } }
  const rows = [row('Contract - signed.pdf', 'Doc 1.pdf'), row('Tax return 2025.pdf', 'Doc 2.pdf'), row('Passport scan.jpg', 'Doc 3.jpg')]
  executeRenames(rows, closing, { note })
  await new Promise(resolve => setTimeout(resolve, 20))
  const left = folder.names()
  const token = /^renaming-([0-9a-f]{12})-/.exec(left[0])?.[1]
  assert.ok(token, left[0])
  assert.deepEqual(left, ['Contract - signed.pdf', 'Passport scan.jpg', 'Tax return 2025.pdf'].map(n => `renaming-${token}-${n}`).sort())
  // The note names itself after the run and explains how to undo the temporary names.
  assert.deepEqual([...notes.keys()], [recoveryNoteName(token)])
  const text = notes.get(recoveryNoteName(token))
  assert.match(text, new RegExp(`delete "renaming-${token}-" from the start`))
  assert.ok(text.includes(`"Tax return 2025.pdf" -> "renaming-${token}-Tax return 2025.pdf" -> "Doc 2.pdf"`), text)
  // The note's Batch Rename recipe (Find the prefix, Replace with nothing) gives the old names back.
  assert.match(text, new RegExp(`Find "renaming-${token}-", Replace with nothing`))
  const recovered = planRenames(left.map(name => item(name)), opts({ find: `renaming-${token}-`, replace: '' }))
  assert.deepEqual(recovered.map(r => r.to).sort(), ['Contract - signed.pdf', 'Passport scan.jpg', 'Tax return 2025.pdf'])
  assert.ok(recovered.every(r => r.status === 'rename'))
})

test('the recovery note is removed after a clean run, and kept (and named) when a file is left with a temporary name', async () => {
  const notes = new Map()
  const note = { write: async (name, text) => { notes.set(name, text) }, remove: async name => { notes.delete(name) } }
  const clean = replacingFolder(shiftUp)
  const done = await executeRenames(shiftRows(), clean.adapter, { note })
  assert.equal(done.failed.length, 0)
  assert.equal(done.note, undefined)
  assert.equal(notes.size, 0)

  const blocked = replacingFolder(shiftUp, { afterRename: (n, files) => { if (n === 5) files.set('006.jpg', { name: '006.jpg', content: 'late' }) } })
  const stuck = await executeRenames(shiftRows(), blocked.adapter, { note })
  assert.equal(stuck.failed[0].restored, false)
  assert.equal(notes.size, 1)
  assert.equal(stuck.note, [...notes.keys()][0])
  // A note that cannot be written does not stop the renaming (the temporary names still hold the old names).
  const unwritable = { write: async () => { throw new Error('read-only') }, remove: async () => {} }
  const anyway = await executeRenames(shiftRows(), replacingFolder(shiftUp).adapter, { note: unwritable })
  assert.equal(anyway.renamed.length, 5)
  assert.equal(anyway.note, undefined)
})

test('temporary names fit in 255 bytes, keep the extension, and differ per attempt', () => {
  const token = 'abcdef012345'
  assert.equal(tempNameFor('photo.jpg', token), 'renaming-abcdef012345-photo.jpg')
  assert.equal(tempNameFor('photo.jpg', token, { attempt: 2 }), 'renaming-abcdef012345-2-photo.jpg')
  const bytes = s => new TextEncoder().encode(s).length
  for (const name of ['x'.repeat(250) + '.jpeg', 'é'.repeat(126) + '.txt', '\u{1F600}'.repeat(63) + '.png', 'y'.repeat(255)]) {
    const temp = tempNameFor(name, token)
    assert.ok(bytes(temp) <= 255, `${bytes(temp)} bytes`)
    assert.ok(temp.startsWith(`renaming-${token}-`))
    if (name.includes('.')) assert.ok(temp.endsWith(name.slice(name.lastIndexOf('.'))), temp)
    assert.ok(!/[\ud800-\udbff]$/.test(temp.replace(/\.[^.]*$/, '')), 'no half of a surrogate pair')
  }
})

test('error messages are plain words', () => {
  const r = row('a.txt', 'b.txt')
  assert.match(renameErrorMessage({ name: 'NotAllowedError' }, r), /not allowed/)
  assert.match(renameErrorMessage({ name: 'NotFoundError' }, r), /no longer there/)
  assert.match(renameErrorMessage({ name: 'NoModificationAllowedError' }, r), /in use or read-only/)
  assert.match(renameErrorMessage(new Error('?'), r), /could not be renamed/)
})

test('renamed copies come as a ZIP with folders, new names and the original dates', async () => {
  const lastModified = new Date(2024, 0, 2, 13, 45).getTime()
  const list = ['a.txt', 'sub/b.txt', 'skip.txt'].map(path => {
    const file = new File([`data ${path}`], path.split('/').pop(), { lastModified })
    return { path, name: file.name, size: file.size, lastModified, file }
  })
  const rows = planRenames(list, opts({ find: 'a', replace: 'A', matchCase: true }))
  const data = await renamedCopiesZip(rows)
  const zip = await JSZip.loadAsync(data)
  const names = Object.keys(zip.files).filter(n => !zip.files[n].dir).sort()
  assert.deepEqual(names, ['A.txt', 'skip.txt', 'sub/b.txt'])
  assert.equal(await zip.file('A.txt').async('string'), 'data a.txt')
  assert.equal(formatZipDate(zip.file('A.txt').date), formatDateTime(lastModified), 'shows the same local time after extraction')
  assert.equal(formatZipDate(zipDate(lastModified)), formatDateTime(lastModified))
  const huge = [{ ...rows[0], item: { ...rows[0].item, size: 2 * 1024 ** 3 } }]
  await assert.rejects(renamedCopiesZip(huge), /up to 1.00 GB/)
})
