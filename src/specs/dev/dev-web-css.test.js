import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatCss, cssFormatter, tokenizeCss, minifyCss, cssSignificant, cssMinifier, beautifier } from './dev-web-css.js'
import { specValues } from '../util.js'

const plain = { shortColors: false, dropLeadingZeros: false }

test('the library loads through the CommonJS wrapper', () => {
  assert.equal(typeof beautifier('css'), 'function')
  assert.equal(typeof beautifier('html'), 'function')
  assert.throws(() => beautifier('nope'), /could not be loaded/)
})

test('formatter', () => {
  assert.equal(formatCss('a{color:red}b>c,d{margin:0}'), 'a {\n  color: red\n}\n\nb > c,\nd {\n  margin: 0\n}')
  assert.equal(formatCss('a{color:red}', { indent: '4' }), 'a {\n    color: red\n}')
  assert.equal(formatCss('a{color:red}', { indent: 'tab' }), 'a {\n\tcolor: red\n}')
  assert.equal(formatCss('a{color:red}', { braceStyle: 'expand' }), 'a\n{\n  color: red\n}')
  assert.equal(formatCss('a,b{x:y}', { selectorPerLine: false }), 'a, b {\n  x: y\n}')
  assert.equal(formatCss('a>b{x:y}', { spaceAroundCombinator: false }), 'a>b {\n  x: y\n}')
  const once = formatCss(cssFormatter.input.sample)
  assert.equal(formatCss(once), once, 'formatting twice changes nothing')
  assert.deepEqual(cssSignificant(once), cssSignificant(cssFormatter.input.sample), 'formatting keeps every token')
  const out = cssFormatter.run(cssFormatter.input.sample, specValues(cssFormatter))
  assert.match(out.output, /^\/\* Card component \*\/\n\.card \{\n {2}display: flex;/)
})

test('tokenizer', () => {
  const kinds = css => tokenizeCss(css).filter(t => t.type !== 'space').map(t => `${t.type}:${t.text}`)
  assert.deepEqual(kinds('a{b:url(x y.png)}'), ['word:a', 'punct:{', 'word:b', 'punct::', 'url:url(x y.png)', 'punct:}'])
  assert.deepEqual(kinds("a::after{content:'}'}"), ['word:a', 'punct::', 'punct::', 'word:after', 'punct:{', 'word:content', 'punct::', "string:'}'", 'punct:}'])
  assert.deepEqual(kinds(String.raw`.\31  .x`), [String.raw`word:.\31 `, 'word:.x'])
  assert.equal(tokenizeCss('/*! a */')[0].important, true)
  assert.equal(tokenizeCss('a{content:"open').at(-1).open, true)
})

test('minifier keeps the spaces that change meaning', () => {
  const cases = [
    ['div :hover { color : red ; }', 'div :hover{color:red}'],
    ['a > b , c ~ d + e { margin : 0 auto !important ; }', 'a>b,c~d+e{margin:0 auto!important}'],
    ['x { width: calc( 100% - ( 2 * 10px ) + 1px ); }', 'x{width:calc(100% - (2 * 10px) + 1px)}'],
    ['@media screen and (min-width: 600px) { a { b: c } }', '@media screen and (min-width:600px){a{b:c}}'],
    ['.a:not( .b ) .c , :is(a) :hover [href] {}', '.a:not(.b) .c,:is(a) :hover [href]{}'],
    ['a :has( > img ) { x: y }', 'a :has(> img){x:y}'],
    ['a { background: url( "x y.png" ) no-repeat , url(a.png) ; font: 12px / 1.5 Arial; content: "a  b" "c" }', 'a{background:url("x y.png") no-repeat,url(a.png);font:12px/1.5 Arial;content:"a  b" "c"}'],
    [String.raw`.\31  .x { color: rgb(0 0 0 / 50%) }`, String.raw`.\31  .x{color:rgb(0 0 0/50%)}`],
    ['.card { & .child { color: red } &:hover{color:blue} }', '.card{& .child{color:red}&:hover{color:blue}}'],
    // A stray ; between rules makes browsers drop the next rule, so it stays.
    ['a { color: red;; } ; b{;x:y}', 'a{color:red};b{x:y}'],
    ['a/* note */b{x:y}', 'a b{x:y}'],
    ['[data-x = "y"] { x : y }', '[data-x="y"]{x:y}'],
  ]
  for (const [input, expected] of cases) assert.equal(minifyCss(input, plain), expected, input)
})

test('comments, colours and zeros', () => {
  assert.equal(minifyCss('/*! licence */ a{b:c} /* note */'), '/*! licence */ a{b:c}')
  assert.equal(minifyCss('/*! licence */ a{b:c}', { keepImportantComments: false }), 'a{b:c}')
  assert.equal(minifyCss('a{color:#FFFFFF;background:#aabbccdd;border-color:#abcdef}'), 'a{color:#fff;background:#abcd;border-color:#abcdef}')
  assert.equal(minifyCss('#ffffff{color:#ffffff}'), '#ffffff{color:#fff}', 'an id selector is not a colour')
  assert.equal(minifyCss('a{opacity:0.50;margin:-0.5em 0.0 10.5px}'), 'a{opacity:.50;margin:-.5em .0 10.5px}')
  assert.equal(minifyCss(':root{--white:#ffffff;--gap:0.5rem}'), ':root{--white:#ffffff;--gap:0.5rem}', 'custom properties stay as written')
  assert.equal(minifyCss('a{color:#FFFFFF}', { shortColors: false }), 'a{color:#FFFFFF}')
})

test('minifying keeps every meaningful token, and minifying twice changes nothing', () => {
  const corpus = [
    cssMinifier.input.sample,
    '@import url("theme.css") screen;\n@font-face { font-family: "My Font"; src: url(a.woff2) format("woff2"); }\nhtml { -webkit-text-size-adjust: 100% }',
    '@supports (display: grid) and (not (display: inline-grid)) { .g { display: grid; grid-template-columns: [full-start] minmax(1em, 1fr) [main-start] minmax(0, 40em) [main-end]; } }',
    '@keyframes spin { from { transform: rotate(0deg) } to { transform: rotate(360deg) } }\n.x::before { content: "\\201C"; }',
    'a:hover > b ~ c + d, e f\tg\n{ margin : 0 -1px 0 calc( -1 * var( --gap , 4px ) ) }',
  ]
  for (const css of corpus) {
    const once = minifyCss(css, plain)
    assert.deepEqual(cssSignificant(once), cssSignificant(css), css.slice(0, 40))
    assert.equal(minifyCss(once, plain), once)
    assert.ok(once.length < css.length)
  }
})

test('the minifier spec', () => {
  const run = (input, o) => cssMinifier.run(input, specValues(cssMinifier, o))
  const out = run(cssMinifier.input.sample)
  assert.equal(out.output, '.card{display:flex;gap:12px;padding:16px 20px;border:1px solid #ddd;border-radius:8px;background:rgba(255,255,255,.9)}.card>h2,.card .title{font:600 1.25rem/1.3 system-ui,sans-serif;margin:0}.card :is(a,button):hover{color:#06f}@media (max-width:600px){.card{flex-direction:column;padding:calc(1rem + 2px)}}')
  assert.equal(out.stats[1].value, '1')
  assert.match(run('a{content:"open}').note, /never closed/)
  assert.equal(run('Hello world 123').output, 'Hello world 123')
})
