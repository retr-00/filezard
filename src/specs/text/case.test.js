import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  splitWords, removeAccents, toIdentifierCase, toTitleCase, toSentenceCase, toCapitalizedCase,
  toSwapCase, toAlternatingCase, convertCase,
  caseConverter, lowercase, uppercase, titleCase, sentenceCase, camelCase, pascalCase, snakeCase,
  kebabCase, constantCase, dotCase, pathCase,
} from './case.js'
import { optionDefaults, specValues, visibleOptions } from './spec-utils.js'

test('splitWords handles spaces, separators and case changes', () => {
  assert.deepEqual(splitWords('hello world'), ['hello', 'world'])
  assert.deepEqual(splitWords('XMLHttpRequest'), ['XML', 'Http', 'Request'])
  assert.deepEqual(splitWords('user_id-value.name/path'), ['user', 'id', 'value', 'name', 'path'])
  assert.deepEqual(splitWords("don't stop rock'n'roll"), ['dont', 'stop', 'rocknroll'])
  assert.deepEqual(splitWords('version2Update'), ['version2', 'Update'])
  assert.deepEqual(splitWords('  --  '), [])
  assert.deepEqual(splitWords(''), [])
})

test('identifier styles', () => {
  const cases = {
    camel: 'helloWorldAgain',
    pascal: 'HelloWorldAgain',
    snake: 'hello_world_again',
    kebab: 'hello-world-again',
    constant: 'HELLO_WORLD_AGAIN',
    dot: 'hello.world.again',
    path: 'hello/world/again',
    train: 'Hello-World-Again',
  }
  for (const [style, expected] of Object.entries(cases)) {
    assert.equal(toIdentifierCase('Hello world, again!', style), expected, style)
  }
  assert.equal(toIdentifierCase('XMLHttpRequest', 'camel'), 'xmlHttpRequest')
  assert.equal(toIdentifierCase('HTTPServer', 'snake'), 'http_server')
  assert.equal(toIdentifierCase('first-name', 'camel'), 'firstName')
  assert.equal(toIdentifierCase('user_id', 'pascal'), 'UserId')
  assert.equal(toIdentifierCase("don't stop", 'camel'), 'dontStop')
  assert.equal(toIdentifierCase('version 2 update', 'camel'), 'version2Update')
  assert.throws(() => toIdentifierCase('x', 'nope'))
})

test('identifier styles work line by line and keep line endings', () => {
  assert.equal(toIdentifierCase('a b\nc d', 'camel'), 'aB\ncD')
  assert.equal(toIdentifierCase('a b\r\nc d\r\n', 'snake'), 'a_b\r\nc_d\r\n')
  assert.equal(toIdentifierCase('one\n\ntwo words', 'kebab'), 'one\n\ntwo-words')
})

test('accents can be kept or removed', () => {
  assert.equal(toIdentifierCase('Crème brûlée', 'camel'), 'crèmeBrûlée')
  assert.equal(toIdentifierCase('Crème brûlée', 'camel', { accents: false }), 'cremeBrulee')
  assert.equal(removeAccents('Straße Øresund Łódź'), 'Strasse Oresund Lodz')
  // Decomposed input (e + combining acute) is treated like the composed letter.
  assert.equal(toIdentifierCase('cafe\u0301 au lait', 'snake'), 'café_au_lait')
})

test('title case', () => {
  assert.equal(toTitleCase('the lord of the rings'), 'The Lord of the Rings')
  assert.equal(toTitleCase('a tale of two cities'), 'A Tale of Two Cities')
  assert.equal(toTitleCase('what is it for'), 'What Is It For')
  assert.equal(toTitleCase('THE QUICK BROWN FOX'), 'The Quick Brown Fox')
  assert.equal(toTitleCase('NASA and the ISS'), 'NASA and the ISS')
  assert.equal(toTitleCase('my iPhone case'), 'My iPhone Case')
  assert.equal(toTitleCase('well-known facts'), 'Well-Known Facts')
  assert.equal(toTitleCase('star wars: a new hope'), 'Star Wars: A New Hope')
  assert.equal(toTitleCase('the lord of the rings', { smallWords: false }), 'The Lord Of The Rings')
  assert.equal(toTitleCase('NASA rocks', { keepCaps: false }), 'Nasa Rocks')
  assert.equal(toTitleCase('über straße'), 'Über Straße')
  assert.equal(toTitleCase('one\r\ntwo of three'), 'One\r\nTwo of Three')
})

test('sentence case', () => {
  assert.equal(toSentenceCase('HELLO WORLD. THIS IS A TEST!'), 'Hello world. This is a test!')
  assert.equal(toSentenceCase('i think i can, i\'m sure'), 'I think I can, I\'m sure')
  assert.equal(toSentenceCase('first line\nsecond line'), 'First line\nSecond line')
  assert.equal(toSentenceCase('first line\nsecond line', { eachLine: false }), 'First line\nsecond line')
  assert.equal(toSentenceCase('use e.g. this one. and i.e. that'), 'Use e.g. this one. And i.e. that')
  assert.equal(toSentenceCase('we met NASA staff. "great," they said'), 'We met NASA staff. "Great," they said')
  assert.equal(toSentenceCase('hi', { pronoun: false }), 'Hi')
  assert.equal(toSentenceCase(''), '')
})

test('capitals typed with caps lock are fixed per sentence, acronyms elsewhere are kept', () => {
  assert.equal(toSentenceCase('THIS WAS TYPED IN CAPS. but NASA is fine.'), 'This was typed in caps. But NASA is fine.')
  assert.equal(
    sentenceCase.run(sentenceCase.input.sample, specValues(sentenceCase)),
    'This sentence was typed with caps lock on. I think it reads better now!\nSo does this second line.',
  )
  assert.equal(toTitleCase('NASA LAUNCHES NEW ROCKET: what the ISS crew thinks'), 'Nasa Launches New Rocket: What the ISS Crew Thinks')
  assert.equal(toCapitalizedCase('SHOUTING HERE; calm NASA there'), 'Shouting Here; Calm NASA There')
})

test('capitalized, swap and alternating case', () => {
  assert.equal(toCapitalizedCase('the lord of the rings'), 'The Lord Of The Rings')
  assert.equal(toSwapCase('Hello World'), 'hELLO wORLD')
  assert.equal(toAlternatingCase('hello world'), 'hElLo WoRlD')
  assert.equal(convertCase('Straße', 'upper'), 'STRASSE')
  assert.equal(convertCase('ÀÉÎ', 'lower'), 'àéî')
})

test('emoji and other symbols pass through', () => {
  assert.equal(toTitleCase('hello 👋🏽 world'), 'Hello 👋🏽 World')
  assert.equal(toIdentifierCase('hello 👋🏽 world', 'snake'), 'hello_world')
  assert.equal(toSwapCase('a👍b'), 'A👍B')
})

test('presets fix the mode and hide the mode option', () => {
  const presets = { lowercase, uppercase, titleCase, sentenceCase, camelCase, pascalCase, snakeCase, kebabCase, constantCase, dotCase, pathCase }
  const expected = {
    lowercase: 'hello world', uppercase: 'HELLO WORLD', titleCase: 'Hello World', sentenceCase: 'Hello world',
    camelCase: 'helloWorld', pascalCase: 'HelloWorld', snakeCase: 'hello_world', kebabCase: 'hello-world',
    constantCase: 'HELLO_WORLD', dotCase: 'hello.world', pathCase: 'hello/world',
  }
  for (const [name, spec] of Object.entries(presets)) {
    assert.ok(!spec.options.some(o => o.key === 'mode'), `${name} hides mode`)
    const values = specValues(spec)
    assert.equal(spec.run('hello World', values), expected[name], name)
  }
  // Options that depend on the hidden mode still show on the right pages.
  const visible = spec => visibleOptions(spec).map(o => o.key)
  assert.deepEqual(visible(titleCase), ['smallWords', 'keepCaps'])
  assert.deepEqual(visible(camelCase), ['accents'])
  assert.deepEqual(visible(lowercase), [])
})

test('the converter defaults to sentence case', () => {
  assert.equal(caseConverter.run('HELLO THERE', optionDefaults(caseConverter.options)), 'Hello there')
})
