import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  toHashtag, phrasesOf, uniqueTags, readHashtags, sortTags, chunk, hashtagChecks, textToHashtags, hashtagOrganizer,
} from './hashtags.js'
import { specValues } from '../util.js'

test('phrases and words become hashtags', () => {
  assert.equal(toHashtag('summer vibes'), '#SummerVibes')
  assert.equal(toHashtag('summer vibes', { style: 'lower' }), '#summervibes')
  assert.equal(toHashtag('summer Vibes', { style: 'keep' }), '#summerVibes')
  assert.equal(toHashtag("don't stop"), '#DontStop')
  assert.equal(toHashtag('self-care Sunday'), '#SelfCareSunday')
  assert.equal(toHashtag('NASA photos'), '#NASAPhotos') // inner capitals are kept
  assert.equal(toHashtag('iPhone tips'), '#iPhoneTips')
  assert.equal(toHashtag('SUMMER VIBES'), '#SummerVibes') // caps lock is undone first
  // One word in capitals is an abbreviation, kept as written.
  assert.equal(toHashtag('NASA'), '#NASA')
  assert.equal(toHashtag('UK'), '#UK')
  assert.equal(toHashtag('NASA 2024'), '#NASA2024')
  assert.equal(toHashtag('A'), '#A')
  assert.equal(toHashtag('NASA', { style: 'lower' }), '#nasa')
  assert.equal(toHashtag('café au lait'), '#CaféAuLait')
  assert.equal(toHashtag('café au lait', { ascii: true }), '#CafeAuLait')
  assert.equal(toHashtag('東京 旅行'), '#東京旅行')
  assert.equal(toHashtag('#already tagged'), '#AlreadyTagged')
  assert.equal(toHashtag('top_10 list'), '#Top_10List')
  assert.equal(toHashtag('2024'), null) // a hashtag needs a letter
  assert.equal(toHashtag('!!!'), null)
})

test('input splits into phrases, or words, and a # starts a new one', () => {
  assert.deepEqual(phrasesOf('summer vibes, beach day\nno filter'), ['summer vibes', 'beach day', 'no filter'])
  assert.deepEqual(phrasesOf('#summer #beach day'), ['summer', 'beach day'])
  assert.deepEqual(phrasesOf('one two, three', 'words'), ['one', 'two', 'three'])
  assert.deepEqual(phrasesOf('  \n , ;'), [])
})

test('duplicates ignore case and keep the first spelling', () => {
  assert.deepEqual(uniqueTags(['#Travel', '#travel', '#TRAVEL', '#beach']), ['#Travel', '#beach'])
})

test('Text to Hashtags runs with its options', () => {
  const run = (input, overrides) => textToHashtags.run(input, specValues(textToHashtags, overrides))
  assert.equal(run('summer vibes, beach day, Summer Vibes').output, '#SummerVibes #BeachDay')
  assert.equal(run('summer vibes, beach day, Summer Vibes', { unique: false }).output, '#SummerVibes #BeachDay #SummerVibes')
  assert.equal(run('summer vibes', { split: 'words' }).output, '#Summer #Vibes')
  // An all-capital word stays as written in both modes.
  assert.equal(run('NASA photos', { split: 'words' }).output, '#NASA #Photos')
  assert.equal(run('NASA photos').output, '#NASAPhotos')
  assert.equal(run('NASA, UK trip').output, '#NASA #UKTrip')
  assert.equal(run('a b, c d', { separator: 'newline' }).output, '#AB\n#CD')
  const skipped = run('2024, 1999, ok')
  assert.equal(skipped.output, '#Ok')
  assert.match(skipped.note, /“2024”, “1999”/)
  assert.equal(skipped.stats.find(s => s.label === 'Skipped').value, '2')
  assert.equal(run('').output, '')
})

test('reading hashtags from text, or from plain words', () => {
  assert.deepEqual(readHashtags('Nice #Sunset at the #beach #2024').tags, ['#Sunset', '#beach'])
  const words = readHashtags('summer, beach sunset 2024')
  assert.deepEqual(words.tags, ['#summer', '#beach', '#sunset'])
  assert.equal(words.fromWords, true)
  assert.deepEqual(words.skipped, ['2024'])
  assert.deepEqual(readHashtags('plain words only', 'tags').tags, [])
})

test('sorting, sets and platform checks', () => {
  assert.deepEqual(sortTags(['#b', '#Ca', '#a10', '#a9']), ['#b', '#Ca', '#a10', '#a9'])
  assert.deepEqual(sortTags(['#b', '#Ca', '#a10', '#a9'], 'alpha'), ['#a9', '#a10', '#b', '#Ca'])
  assert.deepEqual(sortTags(['#ccc', '#a', '#bb'], 'short'), ['#a', '#bb', '#ccc'])
  assert.deepEqual(sortTags(['#ccc', '#a', '#bb'], 'long'), ['#ccc', '#bb', '#a'])
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]])
  assert.deepEqual(chunk([1, 2], 0), [[1, 2]])
  assert.deepEqual(chunk([], 3), [])
  const status = name => hashtagChecks(6).find(row => row[0].startsWith(name))[2]
  assert.equal(status('Instagram'), 'Over Instagram’s limit')
  assert.equal(status('TikTok'), 'Over TikTok’s limit')
  assert.equal(status('Threads'), 'Only the first becomes the topic')
  assert.equal(status('X'), 'Allowed, but more than suggested')
  assert.equal(status('YouTube'), 'Fits')
  assert.equal(hashtagChecks(5).find(row => row[0].startsWith('Instagram'))[2], 'Fits')
  assert.equal(hashtagChecks(1).find(row => row[0].startsWith('Threads'))[2], 'Fits')
  assert.equal(hashtagChecks(61).find(row => row[0].startsWith('YouTube'))[2], 'YouTube would ignore them all')
})

test('the organizer cleans, caps and splits a list', () => {
  const input = 'Love this! #Sunset #beach #sunset #Travel #2024 #beach'
  const run = overrides => hashtagOrganizer.run(input, specValues(hashtagOrganizer, overrides))
  const plain = run()
  assert.equal(plain.output, '#Sunset #beach #Travel')
  assert.equal(plain.stats.find(s => s.label === 'Found').value, '5')
  assert.equal(plain.stats.find(s => s.label === 'Duplicates removed').value, '2')
  assert.equal(run({ sort: 'alpha' }).output, '#beach #Sunset #Travel')
  assert.equal(run({ lowercase: true }).output, '#sunset #beach #travel')
  assert.equal(run({ max: 2 }).output, '#Sunset #beach')
  assert.equal(run({ setSize: 2 }).output, '#Sunset #beach\n\n#Travel')
  assert.equal(run({ setSize: 2, separator: 'newline' }).output, '#Sunset\n#beach\n\n#Travel')
  assert.equal(run({ unique: false }).output, '#Sunset #beach #sunset #Travel #beach')
  assert.equal(plain.table.rows.length, 5)
})

test('the organizer explains when it finds nothing', () => {
  const none = hashtagOrganizer.run('no tags here', specValues(hashtagOrganizer, { read: 'tags' }))
  assert.equal(none.output, '')
  assert.match(none.note, /No #hashtags found/)
  const words = hashtagOrganizer.run('summer beach', specValues(hashtagOrganizer))
  assert.equal(words.output, '#summer #beach')
  assert.match(words.note, /every word became one/)
})
