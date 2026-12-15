import { test } from 'node:test'
import assert from 'node:assert/strict'
import hljs from 'highlight.js/lib/core'
import {
  LANGUAGES, THEMES, BACKGROUNDS, roleOf, htmlToTokens, highlightCode, limitCode, cellWidth, gridLines, codeLayout, paintCode, codeToImage,
  MAX_LINES, MAX_COLUMNS, DETECT_SAMPLE, measureCellWidth, detectedLanguageText,
} from './dev-misc-code-image.js'
import { specValues, visibleOptions } from '../util.js'

/** A 2D context stand-in that records calls with the state they were made in. */
function fakeContext() {
  const calls = []
  const state = { fillStyle: '', strokeStyle: '', font: '', textAlign: 'start', textBaseline: 'alphabetic', shadowColor: '', shadowBlur: 0, shadowOffsetY: 0, lineWidth: 1 }
  const ctx = new Proxy(state, {
    get(target, prop) {
      if (prop in target) return target[prop]
      if (prop === 'measureText') return text => ({ width: [...text].length * 7 })
      if (prop === 'createLinearGradient') {
        return (...args) => {
          const gradient = { stops: [], addColorStop(offset, color) { this.stops.push([offset, color]) } }
          calls.push({ name: 'createLinearGradient', args, gradient })
          return gradient
        }
      }
      return (...args) => { calls.push({ name: prop, args, state: { ...target } }) }
    },
    set(target, prop, value) { target[prop] = value; return true },
  })
  return { ctx, calls }
}

const joined = tokens => tokens.map(t => t.text).join('')

test('every offered language is registered with highlight.js', () => {
  for (const lang of LANGUAGES) assert.ok(hljs.getLanguage(lang.value), lang.value)
  assert.equal(new Set(LANGUAGES.map(l => l.value)).size, LANGUAGES.length)
})

test('tokens always join back into the original code', () => {
  const samples = [
    ['javascript', 'const s = `a${b}c` // <x> & "y" \'z\'\nif (a < b && c > d) {}'],
    ['xml', '<div class="a">x &amp; y</div>\n<script>let a = 1 < 2</script>'],
    ['python', 'def f(x):\n    return x * 2  # double "quotes" \'single\''],
    ['sql', "SELECT name FROM users WHERE id = 1 AND note <> 'a&b';"],
    ['json', '{"a": [1, 2.5, true, null], "b": "<tag>"}'],
    ['css', '.a > .b::after { content: "&"; color: #fff; }'],
    ['bash', 'echo "$HOME" && ls -la | grep "<x>" > out.txt'],
    ['markdown', '# Title\n\n**bold** and `code` <br> & more'],
    ['rust', "fn longest<'a>(x: &'a str) -> &'a str { x }"],
    ['plaintext', 'é 日本 😀 \t tab & <tag>'],
    ['php', '<?php echo "<b>" . $x; ?>'],
  ]
  for (const [lang, code] of samples) assert.equal(joined(highlightCode(code, lang).tokens), code, lang)
  for (const [, code] of samples) assert.equal(joined(highlightCode(code, 'auto').tokens), code)
  assert.equal(joined(highlightCode('x', 'not-a-language').tokens), 'x')
  assert.deepEqual(highlightCode('', 'auto'), { tokens: [], language: 'plaintext' })
})

test('scopes become colour roles', () => {
  const roles = code => highlightCode(code, 'javascript').tokens.filter(t => t.text.trim()).map(t => [t.text.trim(), t.role])
  assert.deepEqual(roles('const x = 1 // hi'), [['const', 'keyword'], ['x =', 'default'], ['1', 'number'], ['// hi', 'comment']])
  assert.ok(roles('function greet() {}').some(([text, role]) => text === 'greet' && role === 'function'))
  assert.ok(roles('class Foo {}').some(([text, role]) => text === 'Foo' && role === 'type'))
  assert.ok(roles('const s = "hi"').some(([text, role]) => text === '"hi"' && role === 'string'))
  assert.equal(roleOf('hljs-title class_'), 'type')
  assert.equal(roleOf('hljs-title function_'), 'function')
  assert.equal(roleOf('hljs-variable language_'), 'keyword')
  assert.equal(roleOf('hljs-variable constant_'), 'literal')
  assert.equal(roleOf('hljs-made-up'), null)
  // An inner scope without a colour falls back to the outer one.
  assert.deepEqual(htmlToTokens('<span class="hljs-string">a<span class="hljs-subst">b</span><span class="hljs-nothing">c</span></span>d'),
    [{ text: 'a', role: 'string' }, { text: 'b', role: 'default' }, { text: 'c', role: 'string' }, { text: 'd', role: 'default' }])
  assert.deepEqual(htmlToTokens('&lt;&gt;&amp;amp;&quot;&#x27;'), [{ text: '<>&amp;"\'', role: 'default' }])
})

test('long code is trimmed to what can be drawn before it is coloured', () => {
  assert.deepEqual(limitCode('a\nb\n'), { text: 'a\nb', hiddenLines: 0 })
  const many = limitCode(Array.from({ length: MAX_LINES + 7 }, (_, i) => `line ${i}`).join('\n'))
  assert.equal(many.hiddenLines, 7)
  assert.equal(many.text.split('\n').length, MAX_LINES)
  const wide = limitCode('y'.repeat(MAX_COLUMNS * 10))
  assert.equal(wide.text.length, MAX_COLUMNS * 4)
  // Detection only reads a sample of long code, then colours all of it in that language.
  const longPython = Array.from({ length: 400 }, (_, i) => `def f${i}(x):\n    return x * ${i}  # comment`).join('\n')
  assert.ok(longPython.length > DETECT_SAMPLE)
  const result = highlightCode(longPython, 'auto')
  assert.equal(result.language, 'python')
  assert.equal(joined(result.tokens), longPython)
})

test('language detection', () => {
  assert.equal(highlightCode(codeToImage.options[0].default, 'auto').language, 'javascript')
  assert.equal(highlightCode('def add(a, b):\n    """Add two numbers."""\n    return a + b\n\nprint(add(1, 2))', 'auto').language, 'python')
  assert.equal(highlightCode('SELECT id, name FROM users WHERE active = 1 ORDER BY name;', 'auto').language, 'sql')
})

test('grid cell widths', () => {
  assert.equal(cellWidth('a'), 1)
  assert.equal(cellWidth('é'), 1)
  assert.equal(cellWidth('e\u0301'), 1)
  assert.equal(cellWidth('©'), 1)
  assert.equal(cellWidth('日'), 2)
  assert.equal(cellWidth('한'), 2)
  assert.equal(cellWidth('Ａ'), 2)
  assert.equal(cellWidth('😀'), 2)
  assert.equal(cellWidth('❤\uFE0F'), 2)
  assert.equal(cellWidth('👍🏽'), 2)
  assert.equal(cellWidth('\u200B'), 0)
  assert.equal(cellWidth('\u0007'), 0)
})

test('grid lines: tabs, wide characters, runs and limits', () => {
  const line = (text, options) => gridLines([{ text, role: 'default' }], options).lines
  assert.deepEqual(line('a\tb')[0], { cols: 5, runs: [{ text: 'a', col: 0, role: 'default' }, { text: 'b', col: 4, role: 'default' }] })
  // A tab that starts on a tab stop moves to the next one, as in a terminal.
  assert.deepEqual(line('ab\tc', { tabSize: 2 })[0].runs.map(r => r.col), [0, 4])
  assert.deepEqual(line('a\tc', { tabSize: 2 })[0].runs.map(r => r.col), [0, 2])
  assert.deepEqual(line('日本a')[0], { cols: 5, runs: [{ text: '日', col: 0, role: 'default' }, { text: '本', col: 2, role: 'default' }, { text: 'a', col: 4, role: 'default' }] })
  assert.deepEqual(line('abc')[0].runs, [{ text: 'abc', col: 0, role: 'default' }])
  // Non-ASCII characters may be drawn by a fallback font, so each sits on its own cell
  // and the text after them stays on the grid.
  assert.deepEqual(line('a✓✓b c')[0], {
    cols: 6,
    runs: [{ text: 'a', col: 0, role: 'default' }, { text: '✓', col: 1, role: 'default' }, { text: '✓', col: 2, role: 'default' }, { text: 'b c', col: 3, role: 'default' }],
  })
  assert.deepEqual(line('é→x')[0].runs.map(r => [r.text, r.col]), [['é', 0], ['→', 1], ['x', 2]])
  assert.equal(line('a\nb').length, 2)
  assert.equal(line('a\n').length, 1)
  assert.equal(line('').length, 1)
  assert.equal(line('a\r\nb').map(l => l.runs[0].text).join('|'), 'a|b')
  assert.equal(line('x\u200By')[0].cols, 2)
  const cut = line('abcdefgh', { maxColumns: 5 })[0]
  assert.equal(cut.runs.map(r => r.text).join(''), 'abcde…')
  assert.equal(cut.runs.at(-1).role, 'comment')
  const many = gridLines([{ text: 'l1\nl2\nl3\nl4\nl5', role: 'default' }], { maxLines: 3 })
  assert.equal(many.truncatedLines, 2)
  assert.equal(many.lines.length, 4)
  assert.equal(many.lines[3].runs[0].text, '… 2 more lines')
  const mixed = gridLines([{ text: 'if ', role: 'keyword' }, { text: 'x', role: 'default' }]).lines[0]
  assert.deepEqual(mixed.runs, [{ text: 'if ', col: 0, role: 'keyword' }, { text: 'x', col: 3, role: 'default' }])
})

test('layout size and the export scale', () => {
  const values = specValues(codeToImage)
  const layout = codeLayout(values, 9)
  const longest = Math.max(...values.code.split('\n').map(l => l.length))
  assert.equal(layout.lines.length, 7)
  assert.equal(layout.lineHeight, 24)
  assert.equal(layout.window.width, Math.ceil(longest * 9) + 48)
  assert.equal(layout.window.height, 40 + 7 * 24 + 36)
  assert.equal(layout.width, layout.window.width + 96)
  assert.equal(layout.height, layout.window.height + 96)
  assert.equal(layout.scale, 2)
  assert.equal(layout.language, 'javascript')
  assert.equal(codeLayout({ ...values, lineNumbers: true }, 9).gutterCols, 3)
  assert.equal(codeLayout({ ...values, code: '', windowControls: false }, 9).window.width, 20 * 9 + 48)
  assert.equal(measureCellWidth(15), 9, 'Node has no canvas: 0.6 em')

  const size = codeToImage.canvas.size(values)
  assert.equal(size.width, Math.ceil(size.layout.width * size.layout.scale))
  assert.equal(size.height, Math.ceil(size.layout.height * size.layout.scale))

  const huge = Array.from({ length: MAX_LINES + 50 }, () => 'x'.repeat(MAX_COLUMNS + 20)).join('\n')
  const big = codeToImage.canvas.size({ ...values, code: huge, fontSize: 28, lineNumbers: true, scale: 3 })
  assert.ok(big.layout.scaled)
  assert.ok(big.width <= 16384 && big.height <= 16384)
  assert.ok(big.width * big.height <= 16777216)
  assert.equal(big.layout.truncatedLines, 50)
  assert.equal(big.layout.gutterCols, 5)

  // Rounding the canvas up to whole pixels must stay within the iOS limit of
  // 16,777,216 pixels (before, 1987 × 8445 = 16,780,215 came out in Chrome).
  for (const lines of [120, 300, 450]) {
    for (const fontSize of [10, 15, 28]) {
      for (const scale of [2, 3]) {
        const code = Array.from({ length: lines }, (_, i) => `const value${i} = compute(${'x, '.repeat(70)}${i})`).join('\n')
        const s = codeToImage.canvas.size({ ...values, code, fontSize, scale })
        assert.ok(s.width * s.height <= 16777216, `${lines} lines at ${fontSize}px ${scale}x: ${s.width} x ${s.height}`)
        assert.ok(s.width <= 16384 && s.height <= 16384)
      }
    }
  }
  assert.ok(codeLayout({ ...values, code: huge, scale: 3 }, 8.247).scale > 0.8, 'lowered only as far as needed')
})

function codeText(calls, layout) {
  const left = layout.window.x + layout.padX + layout.gutterCols * layout.cellWidth
  const top = layout.window.y + layout.titleBar + layout.padY
  const rows = layout.lines.map(() => [])
  for (const call of calls.filter(c => c.name === 'fillText' && c.state.textAlign === 'left')) {
    const [text, x, y] = call.args
    const row = Math.round((y - top) / layout.lineHeight - 0.5)
    const col = Math.round((x - left) / layout.cellWidth)
    rows[row][col] = text
  }
  return rows.map(cells => {
    let out = ''
    cells.forEach((text, col) => { if (text !== undefined) out = out.padEnd(col) + text })
    return out
  })
}

test('paint draws every character in its cell', () => {
  const values = specValues(codeToImage)
  const { ctx, calls } = fakeContext()
  const size = codeToImage.canvas.size(values)
  codeToImage.canvas.paint(ctx, values, size)
  assert.deepEqual(codeText(calls, size.layout), values.code.split('\n'))
  const title = calls.find(c => c.name === 'fillText' && c.state.textAlign === 'center')
  assert.equal(title.args[0], 'greet.js')
  assert.equal(calls.filter(c => c.name === 'arc').length, 3)
  assert.equal(calls.filter(c => c.name === 'createLinearGradient').length, 1)
  assert.deepEqual(calls.find(c => c.name === 'createLinearGradient').gradient.stops, [[0, '#0ea5e9'], [1, '#6366f1']])
  assert.deepEqual(calls[0], { name: 'save', args: [], state: calls[0].state })
  assert.deepEqual(calls[1].args, [2, 2], 'drawn at the export scale')
  assert.equal(calls.at(-1).name, 'restore')
  const comment = calls.find(c => c.name === 'fillText' && c.args[0].startsWith('// Fetch'))
  assert.equal(comment.state.fillStyle, THEMES.midnight.comment)
  assert.match(comment.state.font, /^italic 15px/)
  // Shadow sizes ignore ctx.scale(), so they must be multiplied by the export scale (2×).
  const windowFill = calls.find(c => c.name === 'fill' && c.state.fillStyle === THEMES.midnight.window)
  assert.equal(windowFill.state.shadowBlur, 80)
  assert.equal(windowFill.state.shadowOffsetY, 28)
  const textFill = calls.find(c => c.name === 'fillText')
  assert.equal(textFill.state.shadowBlur, 0, 'the text itself has no shadow')
})

test('the image size is shown, including when it had to be lowered', () => {
  const values = { ...specValues(codeToImage), language: 'javascript' }
  const size = codeToImage.canvas.size(values)
  assert.deepEqual(codeToImage.render(values).code, [{ label: 'Image size', text: `${size.width} × ${size.height} pixels (2×)` }])
  const huge = { ...values, code: Array.from({ length: 300 }, () => 'z'.repeat(250)).join('\n'), fontSize: 28, scale: 3 }
  assert.match(codeToImage.render(huge).code[0].text, /^\d+ × \d+ pixels\. The size was lowered from 3× to 0\.\d+× so that browsers can draw an image this large\.$/)
})

test('with "Detect automatically", the info block says which language was used', () => {
  const values = specValues(codeToImage)
  assert.equal(values.language, 'auto')
  const size = codeToImage.canvas.size(values)
  assert.deepEqual(codeToImage.render(values).code, [{
    label: 'Image size and language',
    text: `${size.width} × ${size.height} pixels (2×)\nDetected language: JavaScript. If that is wrong, pick the right one in the Language menu above.`,
  }])
  const python = { ...values, code: 'def add(a, b):\n    """Add two numbers."""\n    return a + b\n\nprint(add(1, 2))' }
  assert.equal(codeToImage.render(python).code[0].text.split('\n')[1], 'Detected language: Python. If that is wrong, pick the right one in the Language menu above.')
  // Nothing recognised: the size line stays first, then a plain explanation.
  const huge = { ...values, code: Array.from({ length: 300 }, () => 'z'.repeat(250)).join('\n'), fontSize: 28, scale: 3 }
  const [sizeLine, languageLine, extra] = codeToImage.render(huge).code[0].text.split('\n')
  assert.match(sizeLine, /^\d+ × \d+ pixels\. The size was lowered from 3× to 0\.\d+× so that browsers can draw an image this large\.$/)
  assert.equal(languageLine, 'No language was recognised, so the code is shown without colours. Pick one in the Language menu above.')
  assert.equal(extra, undefined)
  // No line for empty code or for a language the user chose.
  assert.deepEqual(codeToImage.render({ ...values, code: ' \n ' }).code.map(b => b.label), ['Image size'])
  assert.deepEqual(codeToImage.render({ ...values, language: 'python', code: python.code }).code.map(b => b.label), ['Image size'])
  // Menu labels, not highlight.js names.
  assert.equal(detectedLanguageText('csharp'), 'Detected language: C#. If that is wrong, pick the right one in the Language menu above.')
  assert.match(detectedLanguageText('xml'), /^Detected language: HTML \/ XML\./)
  assert.match(detectedLanguageText('bash'), /^Detected language: Bash \/ shell\./)
})

test('paint options: line numbers, wide text, backgrounds, no window bar', () => {
  const base = specValues(codeToImage)
  const numbered = { ...base, lineNumbers: true }
  const a = fakeContext()
  codeToImage.canvas.paint(a.ctx, numbered, codeToImage.canvas.size(numbered))
  assert.deepEqual(a.calls.filter(c => c.name === 'fillText' && c.state.textAlign === 'right').map(c => c.args[0]), ['1', '2', '3', '4', '5', '6', '7'])

  const wide = { ...base, code: 'const 名前 = "日本"; // 😀 ok', language: 'javascript' }
  const b = fakeContext()
  const wideSize = codeToImage.canvas.size(wide)
  codeToImage.canvas.paint(b.ctx, wide, wideSize)
  const cells = codeText(b.calls, wideSize.layout)[0]
  assert.equal(cells.replace(/\s+/g, ''), wide.code.replace(/\s+/g, ''))

  const solid = { ...base, background: 'solid', bgColor: '#123456' }
  const c = fakeContext()
  codeToImage.canvas.paint(c.ctx, solid, codeToImage.canvas.size(solid))
  assert.equal(c.calls.find(x => x.name === 'fillRect').state.fillStyle, '#123456')
  assert.equal(c.calls.some(x => x.name === 'createLinearGradient'), false)

  const clear = { ...base, background: 'none', windowControls: false, shadow: false }
  const d = fakeContext()
  codeToImage.canvas.paint(d.ctx, clear, codeToImage.canvas.size(clear))
  assert.equal(d.calls.some(x => x.name === 'fillRect'), false)
  assert.equal(d.calls.some(x => x.name === 'arc'), false)
  assert.equal(d.calls.some(x => x.name === 'fillText' && x.state.textAlign === 'center'), false)
  assert.match(codeToImage.render(clear).background, /repeating-conic-gradient/)

  const long = { ...base, title: `${'a-very-long-folder-name/'.repeat(6)}component.tsx` }
  const e = fakeContext()
  const longSize = codeToImage.canvas.size(long)
  codeToImage.canvas.paint(e.ctx, long, longSize)
  const title = e.calls.find(x => x.name === 'fillText' && x.state.textAlign === 'center').args[0]
  assert.ok(title.endsWith('…'))
  assert.ok([...title].length * 7 <= longSize.layout.window.width - 160)

  const missing = fakeContext()
  paintCode(missing.ctx, { ...base, theme: 'unknown', background: 'unknown' }, codeLayout(base, 9))
  assert.ok(missing.calls.some(x => x.name === 'fillText'))
})

test('themes define every colour, and options are valid', () => {
  const roles = ['default', 'keyword', 'builtin', 'type', 'literal', 'number', 'string', 'comment', 'meta', 'function', 'attribute', 'variable', 'tag', 'property', 'punctuation', 'operator', 'addition', 'deletion']
  for (const [name, theme] of Object.entries(THEMES)) {
    for (const key of [...roles, 'window', 'chrome', 'lineNumber']) assert.match(theme[key], /^#[0-9a-f]{6}$/, `${name}.${key}`)
    assert.match(theme.border, /^rgba\(/)
  }
  for (const bg of Object.values(BACKGROUNDS)) if (bg.stops) for (const stop of bg.stops) assert.match(stop, /^#[0-9a-f]{6}$/)
  const keys = overrides => visibleOptions(codeToImage, specValues(codeToImage, overrides)).map(o => o.key)
  assert.ok(keys({}).includes('title'))
  assert.equal(keys({ windowControls: false }).includes('title'), false)
  assert.ok(keys({ background: 'solid' }).includes('bgColor'))
})
