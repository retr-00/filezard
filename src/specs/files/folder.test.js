import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  scanDirectoryHandle, scanEntries, fromFileList, filterItems, summarize, largestFiles, buildTree, nodeAt, childrenBySize,
  fileListCsv, fileListJson, textTree,
} from './folder.js'
import { formatDateTime } from './files-util.js'

// Fakes with the shapes of the browser APIs.
const fileHandle = (name, content, lastModified = 1000) => ({ kind: 'file', name, getFile: async () => new File([content], name, { lastModified }) })
const brokenHandle = name => ({ kind: 'file', name, getFile: async () => { throw Object.assign(new Error('locked'), { name: 'NotReadableError' }) } })
const dirHandle = (name, children) => ({ kind: 'directory', name, async *values() { yield* children } })
const fileEntry = (name, content) => ({ isFile: true, isDirectory: false, name, file: (ok) => setTimeout(() => ok(new File([content], name)), 0) })
function dirEntry(name, children, batch = 2) {
  return {
    isFile: false, isDirectory: true, name,
    createReader() {
      let i = 0
      return { readEntries(ok) { const out = children.slice(i, i + batch); i += batch; setTimeout(() => ok(out), 0) } }
    },
  }
}

const tree = () => dirHandle('Photos', [
  fileHandle('b.jpg', 'bbb'),
  fileHandle('a10.jpg', 'a10'),
  fileHandle('a2.jpg', 'a2'),
  dirHandle('2023', [fileHandle('beach.png', 'x'.repeat(2048), 5000), dirHandle('deep', [fileHandle('note.txt', 'hi', 9000)])]),
  dirHandle('empty', []),
  dirHandle('.git', [fileHandle('config', '[core]')]),
])

test('folders picked with the File System Access API are walked in natural order', async () => {
  const seen = []
  const scan = await scanDirectoryHandle(tree(), { onProgress: p => seen.push(p.files) })
  assert.equal(scan.rootName, 'Photos')
  assert.deepEqual(scan.items.slice(0, 3).map(i => i.path), ['a2.jpg', 'a10.jpg', 'b.jpg'])
  assert.deepEqual(new Set(scan.items.map(i => i.path)), new Set(['a2.jpg', 'a10.jpg', 'b.jpg', '2023/beach.png', '2023/deep/note.txt', '.git/config']))
  assert.deepEqual(new Set(scan.folders), new Set(['2023', '2023/deep', 'empty', '.git']), 'empty folders are seen too')
  assert.equal(scan.truncated, false)
  const beach = scan.items.find(i => i.name === 'beach.png')
  assert.equal(beach.size, 2048)
  assert.equal(beach.lastModified, 5000)
  assert.equal(beach.parent.name, '2023', 'each item keeps its folder handle for renaming')
  assert.ok(seen.length > 0)
})

test('the walk can stay at the top, stop at a limit, skip unreadable files and be cancelled', async () => {
  const top = await scanDirectoryHandle(tree(), { recursive: false })
  assert.deepEqual(top.items.map(i => i.path), ['a2.jpg', 'a10.jpg', 'b.jpg'])
  const capped = await scanDirectoryHandle(tree(), { maxFiles: 2 })
  assert.equal(capped.items.length, 2)
  assert.equal(capped.truncated, true)
  const broken = await scanDirectoryHandle(dirHandle('x', [fileHandle('ok.txt', 'ok'), brokenHandle('locked.db')]))
  assert.deepEqual(broken.items.map(i => i.path), ['ok.txt'])
  assert.equal(broken.skipped, 1)
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(scanDirectoryHandle(tree(), { signal: controller.signal }), { name: 'AbortError' })
  // Handles that only offer entries() (older implementations) work as well.
  const old = { kind: 'directory', name: 'old', async *entries() { yield ['a.txt', fileHandle('a.txt', 'a')] } }
  assert.deepEqual((await scanDirectoryHandle(old)).items.map(i => i.path), ['a.txt'])
})

test('dropped folders are walked through webkitGetAsEntry entries, in batches', async () => {
  const dropped = dirEntry('Music', [fileEntry('b.mp3', 'bb'), dirEntry('Live', [fileEntry('x.mp3', 'xyz'), fileEntry('y.mp3', 'y'), fileEntry('z.mp3', 'z')]), fileEntry('a.mp3', 'a')])
  const one = await scanEntries([dropped])
  assert.equal(one.rootName, 'Music')
  assert.deepEqual(one.items.map(i => i.path), ['a.mp3', 'b.mp3', 'Live/x.mp3', 'Live/y.mp3', 'Live/z.mp3'])
  assert.deepEqual(one.folders, ['Live'])
  const several = await scanEntries([fileEntry('loose.txt', 'l'), dirEntry('Docs', [fileEntry('d.txt', 'd')])])
  assert.equal(several.rootName, '')
  assert.deepEqual(several.items.map(i => i.path), ['loose.txt', 'Docs/d.txt'])
  const capped = await scanEntries([dropped], { maxFiles: 3 })
  assert.equal(capped.items.length, 3)
  assert.equal(capped.truncated, true)
})

test('folder inputs give paths below the chosen folder; plain picks give names', () => {
  const withPath = (content, name, path) => Object.defineProperty(new File([content], name), 'webkitRelativePath', { value: path })
  const picked = fromFileList([withPath('a', 'a.txt', 'Root/a.txt'), withPath('bb', 'b.txt', 'Root/sub/deeper/b.txt')])
  assert.equal(picked.rootName, 'Root')
  assert.deepEqual(picked.items.map(i => i.path), ['a.txt', 'sub/deeper/b.txt'])
  assert.deepEqual(picked.folders, ['sub', 'sub/deeper'])
  const loose = fromFileList([new File(['1'], 'one.txt'), new File(['2'], 'two.txt')])
  assert.equal(loose.rootName, '')
  assert.deepEqual(loose.items.map(i => i.path), ['one.txt', 'two.txt'])
})

const items = [
  { path: 'photos/beach.jpg', name: 'beach.jpg', size: 3 * 1024 * 1024, lastModified: 3000 },
  { path: 'photos/sun.JPG', name: 'sun.JPG', size: 1024 * 1024, lastModified: 1000 },
  { path: 'docs/cv.pdf', name: 'cv.pdf', size: 200 * 1024, lastModified: 2000 },
  { path: 'docs/old/notes.txt', name: 'notes.txt', size: 500, lastModified: 0 },
  { path: 'empty.log', name: 'empty.log', size: 0, lastModified: 4000 },
  { path: '.DS_Store', name: '.DS_Store', size: 6148, lastModified: 4000 },
  { path: 'Thumbs.db', name: 'Thumbs.db', size: 100, lastModified: 4000 },
]

test('hidden and system files are left out unless asked for', () => {
  assert.equal(filterItems(items).length, 5)
  assert.equal(filterItems(items, { includeHidden: true }).length, 7)
})

test('summary: totals, kinds, extensions, size ranges and dates', () => {
  const s = summarize(filterItems(items), ['empty-folder'])
  assert.equal(s.files, 5)
  assert.equal(s.folders, 4, 'photos, docs, docs/old and the empty folder')
  assert.equal(s.totalBytes, 4 * 1024 * 1024 + 200 * 1024 + 500)
  assert.equal(s.medianBytes, 200 * 1024)
  assert.equal(s.emptyFiles, 1)
  assert.equal(s.largest.name, 'beach.jpg')
  assert.equal(s.newest.name, 'empty.log')
  assert.equal(s.oldest.name, 'sun.JPG', 'files without a date are ignored')
  assert.equal(s.depth, 2)
  assert.deepEqual(s.kinds.map(k => [k.kind, k.count]), [['Images', 2], ['Documents', 2], ['Other', 1]])
  assert.deepEqual(s.extensions[0], { ext: 'jpg', count: 2, bytes: 4 * 1024 * 1024 })
  assert.deepEqual(s.buckets.filter(b => b.count).map(b => [b.label, b.count]), [['Empty', 1], ['Under 1 KB', 1], ['100 KB to 1 MB', 1], ['1 MB to 10 MB', 2]])
  assert.deepEqual(largestFiles(items, 2).map(i => i.name), ['beach.jpg', 'sun.JPG'])
  assert.equal(summarize([]).largest, null)
})

test('a size tree for drilling into folders', () => {
  const root = buildTree(filterItems(items), ['docs/empty'], 'Stuff')
  assert.equal(root.bytes, 4 * 1024 * 1024 + 200 * 1024 + 500)
  assert.equal(root.files, 5)
  const docs = nodeAt(root, 'docs')
  assert.equal(docs.bytes, 200 * 1024 + 500)
  assert.equal(docs.files, 2)
  assert.equal(nodeAt(root, 'docs/empty').bytes, 0)
  assert.equal(nodeAt(root, 'nope'), null)
  assert.deepEqual(childrenBySize(root).map(c => [c.type, c.name]), [['folder', 'photos'], ['folder', 'docs'], ['file', 'empty.log']])
  assert.deepEqual(childrenBySize(docs).map(c => c.name), ['cv.pdf', 'old', 'empty'])
})

test('exports: CSV, JSON and a text tree', () => {
  const list = filterItems(items)
  const report = fileListCsv(list)
  assert.ok(report.startsWith('\uFEFFPath,'), 'a byte order mark comes first, for Excel')
  const csv = report.slice(1).split('\r\n')
  assert.equal(report.lastIndexOf('\uFEFF'), 0, 'exactly one byte order mark')
  assert.equal(csv[0], 'Path,Name,Folder,Extension,Size (bytes),Size,Last modified,Kind')
  assert.equal(csv[1], `docs/cv.pdf,cv.pdf,docs,pdf,204800,200 KB,${formatDateTime(2000, { seconds: true })},Documents`)
  assert.equal(csv.length, 7, 'header, 5 rows and a final empty line')
  const json = JSON.parse(fileListJson(list, 'Stuff'))
  assert.equal(json.folder, 'Stuff')
  assert.equal(json.files, 5)
  assert.equal(json.list[0].path, 'docs/cv.pdf')
  assert.equal(json.list[1].lastModified, '', 'unknown dates stay empty')
  const small = [
    { path: 'a.txt', name: 'a.txt', size: 10 },
    { path: 'sub/b.txt', name: 'b.txt', size: 2048 },
    { path: 'sub/c.txt', name: 'c.txt', size: 1 },
  ]
  assert.equal(textTree(small, { rootName: 'Root' }), [
    'Root/  (2.01 KB, 3 files)',
    '├── sub/  (2.00 KB)',
    '│   ├── b.txt  (2.00 KB)',
    '│   └── c.txt  (1 B)',
    '└── a.txt  (10 B)',
  ].join('\n'))
  assert.equal(textTree(small, { rootName: 'Root', sizes: false }).split('\n')[0], 'Root/')
  assert.match(textTree(small, { maxLines: 2 }), /stopped after 2 lines/)
})

test('the CSV download starts with a UTF-8 byte order mark, so Excel reads non-Latin names', async () => {
  const named = [
    { path: 'Fotos/café.jpg', name: 'café.jpg', size: 3, lastModified: 0 },
    { path: 'Отчёты/итог.txt', name: 'итог.txt', size: 5, lastModified: 0 },
    { path: '写真/東京.png', name: '東京.png', size: 7, lastModified: 0 },
  ]
  const csv = fileListCsv(named)
  // What the download button saves: downloadData puts the text in a Blob (UTF-8).
  const bytes = new Uint8Array(await new Blob([csv], { type: 'text/csv;charset=utf-8' }).arrayBuffer())
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf])
  assert.notDeepEqual([...bytes.slice(3, 6)], [0xef, 0xbb, 0xbf], 'only one byte order mark')
  const rows = new TextDecoder().decode(bytes).split('\r\n') // the decoder drops the mark, as spreadsheets do
  assert.equal(rows[0], 'Path,Name,Folder,Extension,Size (bytes),Size,Last modified,Kind')
  assert.ok(rows.some(row => row.startsWith('Fotos/café.jpg,café.jpg,Fotos,jpg,3,3 B,')))
  assert.ok(rows.some(row => row.startsWith('Отчёты/итог.txt,итог.txt,Отчёты,txt,5,5 B,')))
  assert.ok(rows.some(row => row.startsWith('写真/東京.png,東京.png,写真,png,7,7 B,')))
})
