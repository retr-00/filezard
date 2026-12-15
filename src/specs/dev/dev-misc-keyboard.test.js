import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAIN_ROWS, NAV_ROWS, NUMPAD, ALL_KEYS, LAYOUT_CODES, keyLabel, describeKeyEvent, codeSnippets, untestedKeys } from './dev-misc-keyboard.js'

const units = row => row.reduce((sum, item) => sum + item.width, 0)

test('the layout is a 104-key ANSI keyboard with aligned rows', () => {
  assert.equal(ALL_KEYS.length, 104)
  assert.equal(LAYOUT_CODES.size, 104, 'every code appears once')
  for (const row of MAIN_ROWS) assert.equal(units(row), 15)
  for (const row of NAV_ROWS) assert.equal(units(row), 3)
  assert.equal(MAIN_ROWS.flat().filter(i => !i.gap).length, 74)
  assert.equal(NAV_ROWS.flat().filter(i => !i.gap).length, 13)
  assert.equal(NUMPAD.length, 17)
  // Numpad cells never overlap and fill the 4 × 5 grid.
  const cells = new Set()
  for (const key of NUMPAD) {
    for (let r = key.row; r < key.row + (key.rowSpan || 1); r++) {
      for (let c = key.col; c < key.col + (key.colSpan || 1); c++) {
        const id = `${r},${c}`
        assert.equal(cells.has(id), false, `${key.code} overlaps at ${id}`)
        cells.add(id)
      }
    }
  }
  assert.equal(cells.size, 20)
  for (const code of ['KeyA', 'Digit0', 'Space', 'ShiftRight', 'NumpadEnter', 'ArrowUp', 'F12', 'Backquote', 'ContextMenu']) assert.ok(LAYOUT_CODES.has(code), code)
})

test('key labels', () => {
  assert.equal(keyLabel(' '), 'Space')
  assert.equal(keyLabel('a'), 'a')
  assert.equal(keyLabel('Enter'), 'Enter')
  assert.match(keyLabel('Dead'), /accent/)
  assert.match(keyLabel('Process'), /input method/)
  assert.equal(keyLabel(''), '(none)')
  assert.equal(keyLabel(undefined), '(none)')
})

test('describing key events', () => {
  const info = describeKeyEvent({
    type: 'keydown', key: 'A', code: 'KeyA', keyCode: 65, location: 0, shiftKey: true, ctrlKey: false, altKey: false, metaKey: false, repeat: false,
    getModifierState: name => name === 'CapsLock',
  })
  assert.deepEqual(info, {
    type: 'keydown', key: 'A', keyLabel: 'A', code: 'KeyA', keyCode: 65, location: 0, locationName: 'Standard', modifiers: ['Shift'], repeat: false,
    isComposing: false, capsLock: true, numLock: false, onLayout: true,
  })
  const right = describeKeyEvent({ key: 'Shift', code: 'ShiftRight', keyCode: 16, location: 2, shiftKey: true }, 'keyup')
  assert.equal(right.type, 'keyup')
  assert.equal(right.locationName, 'Right')
  assert.equal(right.capsLock, null)
  assert.equal(describeKeyEvent({ key: '5', code: 'Numpad5', location: 3 }).locationName, 'Numpad')
  const ime = describeKeyEvent({ key: 'Process', code: '', keyCode: 229, isComposing: true })
  assert.equal(ime.isComposing, true)
  assert.equal(ime.onLayout, false)
  assert.deepEqual(describeKeyEvent({ key: 'MediaPlayPause', code: 'MediaPlayPause', location: 9 }).locationName, 'Unknown')
  assert.deepEqual(describeKeyEvent({ key: 'x', code: 'KeyX', ctrlKey: true, altKey: true, metaKey: true, shiftKey: true }).modifiers, ['Ctrl', 'Shift', 'Alt', 'Meta'])
})

test('code snippets quote keys safely', () => {
  assert.deepEqual(codeSnippets({ key: 'Enter', code: 'Enter' }), ['event.key === "Enter"', 'event.code === "Enter"'])
  assert.deepEqual(codeSnippets({ key: '"', code: 'Quote' }), ['event.key === "\\""', 'event.code === "Quote"'])
  assert.deepEqual(codeSnippets({ key: '\\', code: 'Backslash' }), ['event.key === "\\\\"', 'event.code === "Backslash"'])
  assert.deepEqual(codeSnippets({ key: 'Process', code: '' }), [])
  assert.deepEqual(codeSnippets({ key: 'Unidentified', code: 'KeyQ' }), ['event.code === "KeyQ"'])
})

test('keys still to test', () => {
  const all = untestedKeys(new Set())
  assert.equal(all.length, 104)
  assert.ok(all.includes('Left Shift'))
  assert.ok(all.includes('Right Ctrl'))
  assert.ok(all.includes('Numpad 5'))
  assert.ok(all.includes('Num'))
  assert.ok(all.includes('['))
  assert.ok(all.includes('←'))
  const fewer = untestedKeys(['KeyA', 'Space', 'ShiftLeft'])
  assert.equal(fewer.length, 101)
  assert.equal(fewer.includes('A'), false)
  assert.equal(fewer.includes('Left Shift'), false)
  assert.ok(fewer.includes('Right Shift'))
})
