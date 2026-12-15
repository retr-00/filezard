// Scientific calculator: type an expression or use the keypad. The result updates as
// you type; "=" (or Enter) keeps it in the history and stores it as Ans.
// Parsing and maths are in src/specs/calc/expression.js (no eval).
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Paper, Box, TextField, Button, Typography, Alert, ToggleButton, ToggleButtonGroup, IconButton, Tooltip,
} from '@mui/material'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import { CopyIconButton, panelSx } from '../shells/common'
import { evaluate, formatResult, plainResult, keypadText } from '../../specs/calc/expression.js'

const HISTORY_LIMIT = 20

// [label, text inserted, accessible name, kind]
const KEYS = [
  ['sin', 'sin(', 'sine'], ['cos', 'cos(', 'cosine'], ['tan', 'tan(', 'tangent'], ['π', 'π', 'pi'], ['e', 'e', 'Euler’s number e'],
  ['sin⁻¹', 'asin(', 'inverse sine'], ['cos⁻¹', 'acos(', 'inverse cosine'], ['tan⁻¹', 'atan(', 'inverse tangent'], ['(', '(', 'open bracket'], [')', ')', 'close bracket'],
  ['ln', 'ln(', 'natural logarithm'], ['log', 'log(', 'logarithm base 10'], ['x²', '²', 'square'], ['xʸ', '^', 'power'], ['√', '√(', 'square root'],
  ['eˣ', 'e^(', 'e to the power'], ['10ˣ', '10^(', '10 to the power'], ['n!', '!', 'factorial'], ['%', '%', 'percent'], ['mod', ' mod ', 'modulo'],
  ['7', '7', null, 'digit'], ['8', '8', null, 'digit'], ['9', '9', null, 'digit'], ['DEL', null, 'delete', 'delete'], ['AC', null, 'clear all', 'clear'],
  ['4', '4', null, 'digit'], ['5', '5', null, 'digit'], ['6', '6', null, 'digit'], ['×', '×', 'multiply', 'op'], ['÷', '÷', 'divide', 'op'],
  ['1', '1', null, 'digit'], ['2', '2', null, 'digit'], ['3', '3', null, 'digit'], ['+', '+', 'plus', 'op'], ['−', '−', 'minus', 'op'],
  ['0', '0', null, 'digit'], ['.', '.', 'decimal point', 'digit'], ['Ans', 'Ans', 'previous answer'], ['|x|', 'abs(', 'absolute value'], ['=', null, 'equals', 'equals'],
]

// Pieces the keypad inserts as a unit, so DEL removes them in one go.
const UNITS = /(asin\(|acos\(|atan\(|sin\(|cos\(|tan\(|abs\(|ln\(|log\(|√\(|e\^\(|10\^\(| mod |Ans)$/

// Right after "=", these keys carry on from the result; any other key starts a new calculation.
const CONTINUES = new Set(['^', '²', '!', '%', ' mod ', '×', '÷', '+', '−'])

function tryEvaluate(expression, angle, ans) {
  try {
    return { value: evaluate(expression, { angle, ans }) }
  } catch (e) {
    return { error: e?.message || 'That expression could not be worked out.' }
  }
}

export default function ScientificCalculatorTool() {
  const [expr, setExpr] = useState('')
  const [angle, setAngle] = useState('deg')
  const [ans, setAns] = useState(0)
  const [history, setHistory] = useState([])
  const [shownError, setShownError] = useState('')
  const inputRef = useRef(null)
  const caret = useRef(null) // null = end of the expression
  // A new object for every keypad edit, so each one renders and is applied exactly once, even when
  // the text does not change (AC or Escape on an empty expression). A request left waiting would
  // move the caret on the next keystroke: typing 1 then 2 gave "21".
  const [caretRequest, setCaretRequest] = useState(null)
  const justEvaluated = useRef(false)

  const live = useMemo(() => tryEvaluate(expr, angle, ans), [expr, angle, ans])
  const isPlainNumber = /^\s*-?\d*\.?\d+\s*$/.test(expr)

  // Put the caret back where the keypad left it (only when the field has focus).
  useLayoutEffect(() => {
    const input = inputRef.current
    if (!caretRequest || !input || document.activeElement !== input) return
    input.setSelectionRange(caretRequest.position, caretRequest.position)
  }, [caretRequest])

  const update = (next, position) => {
    setExpr(next)
    setShownError('')
    justEvaluated.current = false
    caret.current = position >= next.length ? null : { start: position, end: position }
    setCaretRequest({ position })
  }

  const selection = () => {
    const c = caret.current
    if (!c) return { start: expr.length, end: expr.length }
    return { start: Math.min(c.start, expr.length), end: Math.min(c.end, expr.length) }
  }

  const insert = text => {
    const { start, end } = selection()
    const before = expr.slice(0, start)
    // Keeps keys apart where they would merge: 2, e, + is "2e +" and 5, 10ˣ is "5×10^(".
    const piece = keypadText(before, text)
    update(before + piece + expr.slice(end), start + piece.length)
  }

  const backspace = () => {
    const { start, end } = selection()
    if (start !== end) return update(expr.slice(0, start) + expr.slice(end), start)
    if (start === 0) return undefined
    const before = expr.slice(0, start)
    const unit = UNITS.exec(before)
    const cut = unit ? unit[0].length : [...before].at(-1).length
    return update(expr.slice(0, start - cut) + expr.slice(start), start - cut)
  }

  const clearAll = () => update('', 0)

  const equals = () => {
    if (!expr.trim()) return
    const { value, error } = tryEvaluate(expr, angle, ans)
    if (error) { setShownError(error); return }
    if (value === null) return
    setHistory(h => [{ expr: expr.trim(), value, angle }, ...h].slice(0, HISTORY_LIMIT))
    setAns(value)
    const plain = plainResult(value)
    update(plain, plain.length)
    justEvaluated.current = true
  }

  // A number, function or constant right after "=" starts a new calculation.
  const enter = text => (justEvaluated.current && !CONTINUES.has(text) ? update(text, text.length) : insert(text))

  const press = ([, text, , kind]) => {
    if (kind === 'delete') return backspace()
    if (kind === 'clear') return clearAll()
    if (kind === 'equals') return equals()
    return enter(text)
  }

  const trackCaret = e => {
    const { selectionStart, selectionEnd, value } = e.target
    caret.current = selectionStart === value.length && selectionEnd === value.length ? null : { start: selectionStart, end: selectionEnd }
  }

  const value = live.value
  const hasValue = typeof value === 'number'

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <TextField
          inputRef={inputRef}
          label="Expression"
          placeholder="e.g. 2 × sin(30) + √16"
          value={expr}
          onChange={e => { setExpr(e.target.value); setShownError(''); justEvaluated.current = false; trackCaret(e) }}
          onKeyDown={e => {
            if (e.key === 'Enter') { e.preventDefault(); equals() } else if (e.key === 'Escape') { e.preventDefault(); clearAll() }
          }}
          fullWidth
          autoComplete="off"
          slotProps={{
            htmlInput: {
              spellCheck: false,
              inputMode: 'text',
              onSelect: trackCaret,
              'aria-describedby': 'sci-result',
              style: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '1.25rem' },
            },
          }}
        />

        <Box id="sci-result" aria-live="polite" sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 0.5, minHeight: 48 }}>
          {hasValue && !isPlainNumber && (
            <Typography variant="body2" color="text.secondary" sx={{ mr: 'auto' }}>Result</Typography>
          )}
          {hasValue && (
            <>
              <Typography component="output" variant="h4" fontWeight={800} sx={{ color: '#1a1a2e', wordBreak: 'break-all', textAlign: 'right', fontSize: { xs: '1.6rem', sm: '2rem' } }}>
                {formatResult(value)}
              </Typography>
              <CopyIconButton text={plainResult(value)} title="Copy result" />
            </>
          )}
          {!hasValue && !shownError && (
            <Typography variant="body2" color="text.secondary">
              {expr.trim() ? 'Keep typing…' : 'Type an expression or use the keypad.'}
            </Typography>
          )}
        </Box>
        {shownError && <Alert severity="warning" variant="outlined">{shownError}</Alert>}

        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
          <ToggleButtonGroup
            size="small"
            exclusive
            value={angle}
            onChange={(_, next) => next && setAngle(next)}
            aria-label="Angle unit for sin, cos and tan"
          >
            <ToggleButton value="deg" sx={{ textTransform: 'none', px: 2 }}>Degrees</ToggleButton>
            <ToggleButton value="rad" sx={{ textTransform: 'none', px: 2 }}>Radians</ToggleButton>
          </ToggleButtonGroup>
          <Typography variant="caption" color="text.secondary">Ans = {formatResult(ans)}</Typography>
        </Box>

        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: { xs: 0.75, sm: 1 } }}>
          {KEYS.map(key => {
            const [label, , name, kind] = key
            const isEquals = kind === 'equals'
            const isDigit = kind === 'digit'
            const isAction = kind === 'delete' || kind === 'clear'
            return (
              <Button
                key={label}
                onClick={() => press(key)}
                aria-label={name || label}
                variant={isEquals ? 'contained' : 'outlined'}
                color={isAction ? 'error' : 'inherit'}
                sx={{
                  minWidth: 0,
                  py: { xs: 1, sm: 1.25 },
                  textTransform: 'none',
                  fontSize: isDigit ? '1.1rem' : '0.95rem',
                  fontWeight: isDigit || isEquals ? 700 : 500,
                  borderColor: '#e3e3e8',
                  bgcolor: isEquals ? '#27ae60' : isDigit ? '#fff' : '#f7f8fa',
                  color: isEquals ? '#fff' : undefined,
                  '&:hover': { bgcolor: isEquals ? '#1e8e4e' : '#eef0f3', borderColor: '#d5d5dc' },
                }}
              >
                {label}
              </Button>
            )
          })}
        </Box>
      </Paper>

      {history.length > 0 && (
        <Paper variant="outlined" sx={{ ...panelSx, gap: 1 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <Typography variant="subtitle2" fontWeight={700}>History</Typography>
            <Tooltip title="Clear history">
              <IconButton size="small" aria-label="Clear history" onClick={() => setHistory([])}>
                <DeleteOutlineIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </Box>
          {history.map((item, i) => (
            <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: 1, borderTop: '1px solid #f0f0f0', pt: 1 }}>
              <Button
                onClick={() => enter(plainResult(item.value))}
                sx={{ flex: 1, minWidth: 0, justifyContent: 'space-between', textTransform: 'none', color: 'text.primary', gap: 2 }}
                aria-label={`Insert ${formatResult(item.value)} (from ${item.expr})`}
              >
                <Typography component="span" variant="body2" color="text.secondary" sx={{ fontFamily: 'ui-monospace, Menlo, Consolas, monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'left' }}>
                  {item.expr}{item.angle === 'rad' && /sin|cos|tan/.test(item.expr) ? ' (rad)' : ''}
                </Typography>
                <Typography component="span" variant="body2" fontWeight={700}>= {formatResult(item.value)}</Typography>
              </Button>
              <CopyIconButton text={plainResult(item.value)} title="Copy" />
            </Box>
          ))}
          <Typography variant="caption" color="text.secondary">Tap a line to insert its result. History is cleared when you leave the page.</Typography>
        </Paper>
      )}

      <Typography variant="caption" color="text.secondary">
        Order of operations: brackets, then powers (2^3^2 = 2^9), then × and ÷ left to right, then + and −. A number next to a bracket,
        constant or function multiplies (2π, 3(4 + 5)) at the same level as ×, so 1/2π = π/2. −2^2 = −4. % divides by 100. Typed 2e3 or
        2e+3 is scientific notation (2,000); write 2e + 3 or 2 × e + 3 for Euler’s number. Results show 12 significant digits.
      </Typography>
    </Box>
  )
}
