// Keyboard tester data and helpers, DOM-free. The on-screen keyboard is a
// 104-key ANSI layout keyed by KeyboardEvent.code, which names a physical key
// position, so it lights the right key whatever layout (QWERTY, AZERTY…) is set.
// The page itself is src/tools/dev/dev-misc/KeyboardTesterTool.jsx.

const k = (code, label, width = 1) => ({ code, label, width })
const gap = width => ({ gap: true, width })
const letters = (codes, prefix = 'Key') => codes.split('').map(ch => k(`${prefix}${ch}`, ch))
const digits = '1234567890'.split('').map(d => k(`Digit${d}`, d))
const fn = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => k(`F${from + i}`, `F${from + i}`))

/** Main block rows; every row is 15 key units wide. */
export const MAIN_ROWS = [
  [k('Escape', 'Esc'), gap(1), ...fn(1, 4), gap(0.5), ...fn(5, 8), gap(0.5), ...fn(9, 12)],
  [k('Backquote', '`'), ...digits, k('Minus', '-'), k('Equal', '='), k('Backspace', 'Backspace', 2)],
  [k('Tab', 'Tab', 1.5), ...letters('QWERTYUIOP'), k('BracketLeft', '['), k('BracketRight', ']'), k('Backslash', '\\', 1.5)],
  [k('CapsLock', 'Caps Lock', 1.75), ...letters('ASDFGHJKL'), k('Semicolon', ';'), k('Quote', "'"), k('Enter', 'Enter', 2.25)],
  [k('ShiftLeft', 'Shift', 2.25), ...letters('ZXCVBNM'), k('Comma', ','), k('Period', '.'), k('Slash', '/'), k('ShiftRight', 'Shift', 2.75)],
  [k('ControlLeft', 'Ctrl', 1.25), k('MetaLeft', 'Win', 1.25), k('AltLeft', 'Alt', 1.25), k('Space', 'Space', 6.25), k('AltRight', 'Alt', 1.25),
    k('MetaRight', 'Win', 1.25), k('ContextMenu', 'Menu', 1.25), k('ControlRight', 'Ctrl', 1.25)],
]

/** Navigation and arrow keys, three keys wide. */
export const NAV_ROWS = [
  [k('PrintScreen', 'PrtSc'), k('ScrollLock', 'ScrLk'), k('Pause', 'Pause')],
  [k('Insert', 'Ins'), k('Home', 'Home'), k('PageUp', 'PgUp')],
  [k('Delete', 'Del'), k('End', 'End'), k('PageDown', 'PgDn')],
  [gap(3)],
  [gap(1), k('ArrowUp', '↑'), gap(1)],
  [k('ArrowLeft', '←'), k('ArrowDown', '↓'), k('ArrowRight', '→')],
]

/** Number pad on a 4 × 5 grid (col and row start at 1); + and Enter are two rows tall, 0 is two columns wide. */
export const NUMPAD = [
  { ...k('NumLock', 'Num'), col: 1, row: 1 }, { ...k('NumpadDivide', '/'), col: 2, row: 1 }, { ...k('NumpadMultiply', '*'), col: 3, row: 1 },
  { ...k('NumpadSubtract', '-'), col: 4, row: 1 },
  { ...k('Numpad7', '7'), col: 1, row: 2 }, { ...k('Numpad8', '8'), col: 2, row: 2 }, { ...k('Numpad9', '9'), col: 3, row: 2 },
  { ...k('NumpadAdd', '+'), col: 4, row: 2, rowSpan: 2 },
  { ...k('Numpad4', '4'), col: 1, row: 3 }, { ...k('Numpad5', '5'), col: 2, row: 3 }, { ...k('Numpad6', '6'), col: 3, row: 3 },
  { ...k('Numpad1', '1'), col: 1, row: 4 }, { ...k('Numpad2', '2'), col: 2, row: 4 }, { ...k('Numpad3', '3'), col: 3, row: 4 },
  { ...k('NumpadEnter', 'Enter'), col: 4, row: 4, rowSpan: 2 },
  { ...k('Numpad0', '0'), col: 1, row: 5, colSpan: 2 }, { ...k('NumpadDecimal', '.'), col: 3, row: 5 },
]

/** Every key on the on-screen keyboard: [{ code, label }]. */
export const ALL_KEYS = [...MAIN_ROWS.flat(), ...NAV_ROWS.flat(), ...NUMPAD].filter(item => !item.gap)
export const LAYOUT_CODES = new Set(ALL_KEYS.map(item => item.code))

const LOCATIONS = ['Standard', 'Left', 'Right', 'Numpad']

const SPECIAL_KEYS = {
  ' ': 'Space',
  Dead: 'Dead key (an accent waiting for the next letter)',
  Unidentified: 'Unidentified',
  Process: 'Process (an input method is handling it)',
}

/** A readable name for an event.key value. */
export function keyLabel(key) {
  if (key === undefined || key === null || key === '') return '(none)'
  return SPECIAL_KEYS[key] || key
}

/** The facts about a keyboard event, from any object with KeyboardEvent fields. */
export function describeKeyEvent(e, type = e.type || 'keydown') {
  const modifiers = [['ctrlKey', 'Ctrl'], ['shiftKey', 'Shift'], ['altKey', 'Alt'], ['metaKey', 'Meta']].filter(([field]) => e[field]).map(([, name]) => name)
  const state = name => (typeof e.getModifierState === 'function' ? !!e.getModifierState(name) : null)
  return {
    type,
    key: e.key ?? '',
    keyLabel: keyLabel(e.key),
    code: e.code || '',
    keyCode: e.keyCode ?? 0,
    location: e.location ?? 0,
    locationName: LOCATIONS[e.location] || 'Unknown',
    modifiers,
    repeat: !!e.repeat,
    isComposing: !!e.isComposing,
    capsLock: state('CapsLock'),
    numLock: state('NumLock'),
    onLayout: LAYOUT_CODES.has(e.code),
  }
}

/** Lines a developer can paste to react to this key. */
export function codeSnippets(info) {
  const lines = []
  if (info.key && info.key !== 'Unidentified' && info.key !== 'Process') lines.push(`event.key === ${JSON.stringify(info.key)}`)
  if (info.code) lines.push(`event.code === ${JSON.stringify(info.code)}`)
  return lines
}

/** Labels of the keys that have not been pressed yet. */
export function untestedKeys(pressedCodes) {
  const pressed = pressedCodes instanceof Set ? pressedCodes : new Set(pressedCodes)
  return ALL_KEYS.filter(item => !pressed.has(item.code)).map(item => (item.code.startsWith('Numpad') && !item.label.startsWith('Num') ? `Numpad ${item.label}` : sideLabel(item)))
}

function sideLabel(item) {
  if (/Left$/.test(item.code) && !item.code.startsWith('Arrow') && !item.code.startsWith('Bracket')) return `Left ${item.label}`
  if (/Right$/.test(item.code) && !item.code.startsWith('Arrow') && !item.code.startsWith('Bracket')) return `Right ${item.label}`
  return item.label
}
