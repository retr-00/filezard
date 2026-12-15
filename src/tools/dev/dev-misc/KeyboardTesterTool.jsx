// Keyboard tester: press keys in the test area to see each event's key, code,
// keyCode, location and modifiers, and watch the keys light up on a 104-key
// keyboard. Tab is recorded but still moves focus, so the area never traps the
// keyboard. Layout and helpers: src/specs/dev/dev-misc-keyboard.js.
import React, { useRef, useState } from 'react'
import { Paper, Box, Typography, Button, Chip } from '@mui/material'
import { CopyIconButton, StatGrid, ResultTable, panelSx } from '../../shells/common'
import { MAIN_ROWS, NAV_ROWS, NUMPAD, ALL_KEYS, describeKeyEvent, codeSnippets, untestedKeys } from '../../../specs/dev/dev-misc-keyboard.js'

const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
const UNIT = 30
const GAP = 4
const HISTORY_SIZE = 40
const COLORS = {
  idle: { background: '#ffffff', borderColor: '#d1d5db', color: '#374151' },
  done: { background: '#dcfce7', borderColor: '#86efac', color: '#166534' },
  held: { background: '#34495e', borderColor: '#34495e', color: '#ffffff' },
}
// Pixel strings: in sx a bare 1 means 100%, which made this box as big as the viewport
// and let narrow pages scroll sideways.
const visuallyHidden = { position: 'absolute', width: '1px', height: '1px', p: 0, m: '-1px', border: 0, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }

const keyWidth = units => units * UNIT + (units - 1) * GAP

function KeyCap({ item, state, produced, sx }) {
  const extra = produced && produced.toLowerCase() !== item.label.toLowerCase() && produced.length <= 2 ? produced : ''
  return (
    <Box
      title={item.code}
      sx={{
        ...COLORS[state], height: UNIT, border: '1px solid', borderRadius: '5px', display: 'flex', flexDirection: 'column', alignItems: 'center',
        justifyContent: 'center', fontSize: '0.62rem', lineHeight: 1.1, overflow: 'hidden', whiteSpace: 'nowrap', px: '2px', transition: 'background 0.08s',
        boxShadow: state === 'held' ? 'none' : '0 1px 0 #e5e7eb', ...sx,
      }}
    >
      <span>{item.label}</span>
      {extra && <span style={{ fontSize: '0.56rem', opacity: 0.75 }}>{extra}</span>}
    </Box>
  )
}

function KeyRow({ items, stateOf, produced, sx }) {
  return (
    <Box sx={{ display: 'flex', gap: `${GAP}px`, ...sx }}>
      {items.map((item, i) => (item.gap
        ? <Box key={`gap-${i}`} sx={{ width: keyWidth(item.width), height: UNIT, flexShrink: 0 }} />
        : <KeyCap key={item.code} item={item} state={stateOf(item.code)} produced={produced[item.code]} sx={{ width: keyWidth(item.width), flexShrink: 0 }} />))}
    </Box>
  )
}

export default function KeyboardTesterTool() {
  const [last, setLast] = useState(null)
  const [history, setHistory] = useState([])
  const [pressed, setPressed] = useState(() => new Set())
  const [held, setHeld] = useState(() => new Set())
  const [produced, setProduced] = useState(() => ({}))
  const [extra, setExtra] = useState(() => new Set())
  const [focused, setFocused] = useState(false)
  const counter = useRef(0)

  const add = (setter, code) => setter(set => (set.has(code) ? set : new Set(set).add(code)))

  // Read the browser's own KeyboardEvent: it has every field (code, isComposing, getModifierState).
  const record = (e, type) => {
    const info = { ...describeKeyEvent(e.nativeEvent || e, type), id: ++counter.current }
    setHistory(h => [info, ...h].slice(0, HISTORY_SIZE))
    if (info.code) {
      add(setPressed, info.code)
      if (!info.onLayout) add(setExtra, info.code)
    }
    return info
  }

  const onKeyDown = e => {
    // Keep keys from scrolling or triggering browser shortcuts while testing, but never trap Tab.
    if (e.key !== 'Tab') e.preventDefault()
    const info = record(e, 'keydown')
    setLast(info)
    if (info.code) {
      add(setHeld, info.code)
      if (info.key && [...info.key].length <= 2) setProduced(p => (p[info.code] === info.key ? p : { ...p, [info.code]: info.key }))
    }
  }

  const onKeyUp = e => {
    if (e.key !== 'Tab') e.preventDefault()
    // Some keys (Print Screen on Windows) only ever send keyup; record() still counts them.
    const info = record(e, 'keyup')
    if (info.code) setHeld(set => { if (!set.has(info.code)) return set; const next = new Set(set); next.delete(info.code); return next })
  }

  const reset = () => {
    setLast(null)
    setHistory([])
    setPressed(new Set())
    setHeld(new Set())
    setProduced({})
    setExtra(new Set())
  }

  const stateOf = code => (held.has(code) ? 'held' : pressed.has(code) ? 'done' : 'idle')
  const tested = ALL_KEYS.filter(item => pressed.has(item.code)).length
  const remaining = untestedKeys(pressed)
  const snippets = last ? codeSnippets(last) : []

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <Box
          tabIndex={0}
          role="application"
          aria-label="Keyboard test area. Press any key to test it. Tab is recorded and then moves focus on."
          onKeyDown={onKeyDown}
          onKeyUp={onKeyUp}
          onFocus={() => setFocused(true)}
          onBlur={() => { setFocused(false); setHeld(new Set()) }}
          onClick={e => e.currentTarget.focus()}
          sx={{
            border: '2px dashed', borderColor: focused ? '#34495e' : '#d0d5dd', borderRadius: 3, minHeight: 130, p: 3, textAlign: 'center',
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 1, cursor: 'pointer', outline: 'none',
            bgcolor: focused ? '#f8fafc' : '#fafbfc', transition: 'border-color 0.15s',
          }}
        >
          {!focused && <Typography fontWeight={600}>Click here, then press any key</Typography>}
          {focused && !last && <Typography fontWeight={600}>Listening. Press any key.</Typography>}
          {last && (
            <>
              <Typography sx={{ fontFamily: MONO, fontWeight: 800, fontSize: { xs: '2rem', sm: '2.6rem' }, lineHeight: 1.1, wordBreak: 'break-all' }}>
                {last.keyLabel}
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ fontFamily: MONO }}>{last.code || 'no code'}</Typography>
            </>
          )}
          {focused && <Typography variant="caption" color="text.secondary">Tab is recorded and then moves on, so you can always leave this area.</Typography>}
        </Box>
        <Box aria-live="polite" sx={visuallyHidden}>{last ? `${last.keyLabel}, code ${last.code || 'none'}` : ''}</Box>

        {last && (
          <>
            <StatGrid
              color="#34495e"
              stats={[
                { label: 'event.key', value: last.keyLabel },
                { label: 'event.code', value: last.code || '(empty)' },
                { label: 'event.keyCode', value: last.keyCode, hint: 'Deprecated, but still sent' },
                { label: 'event.location', value: `${last.location} · ${last.locationName}` },
              ]}
            />
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
              {last.modifiers.map(m => <Chip key={m} size="small" label={m} />)}
              {last.repeat && <Chip size="small" color="warning" variant="outlined" label="Repeating (key held down)" />}
              {last.isComposing && <Chip size="small" variant="outlined" label="Composing (input method)" />}
              {last.capsLock && <Chip size="small" variant="outlined" label="Caps Lock is on" />}
              {last.numLock === false && <Chip size="small" variant="outlined" label="Num Lock is off" />}
            </Box>
            {snippets.length > 0 && (
              <Box>
                <Typography variant="caption" color="text.secondary">For your code</Typography>
                {snippets.map(line => (
                  <Box key={line} sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                    <Typography component="code" variant="body2" sx={{ fontFamily: MONO, wordBreak: 'break-all' }}>{line}</Typography>
                    <CopyIconButton text={line} title={`Copy ${line}`} />
                  </Box>
                ))}
              </Box>
            )}
          </>
        )}
      </Paper>

      <Paper variant="outlined" sx={panelSx}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap' }}>
          <Typography variant="subtitle2" fontWeight={700}>{tested} of {ALL_KEYS.length} keys tested</Typography>
          <Button size="small" color="inherit" onClick={reset} disabled={!history.length} sx={{ textTransform: 'none' }}>Start again</Button>
        </Box>
        <Box sx={{ overflowX: 'auto', pb: 1 }} aria-hidden="true">
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'flex-start', minWidth: keyWidth(15) }}>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: `${GAP}px` }}>
              {MAIN_ROWS.map((row, i) => <KeyRow key={i} items={row} stateOf={stateOf} produced={produced} sx={i === 0 ? { mb: 1 } : undefined} />)}
            </Box>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: `${GAP}px` }}>
              {NAV_ROWS.map((row, i) => <KeyRow key={i} items={row} stateOf={stateOf} produced={produced} sx={i === 0 ? { mb: 1 } : undefined} />)}
            </Box>
            <Box sx={{ display: 'grid', gridTemplateColumns: `repeat(4, ${UNIT}px)`, gridAutoRows: `${UNIT}px`, gap: `${GAP}px`, mt: `${UNIT + GAP + 8}px` }}>
              {NUMPAD.map(item => (
                <KeyCap
                  key={item.code}
                  item={item}
                  state={stateOf(item.code)}
                  produced={produced[item.code]}
                  sx={{ gridColumn: `${item.col} / span ${item.colSpan || 1}`, gridRow: `${item.row} / span ${item.rowSpan || 1}`, height: 'auto' }}
                />
              ))}
            </Box>
          </Box>
        </Box>
        <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
          {['idle', 'done', 'held'].map(state => (
            <Box key={state} sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
              <Box sx={{ width: 14, height: 14, borderRadius: '3px', border: '1px solid', ...COLORS[state] }} />
              <Typography variant="caption" color="text.secondary">{state === 'idle' ? 'Not pressed yet' : state === 'done' ? 'Works' : 'Held down now'}</Typography>
            </Box>
          ))}
        </Box>
        {extra.size > 0 && (
          <Typography variant="body2">Also pressed (not on this keyboard): <span style={{ fontFamily: MONO }}>{[...extra].join(', ')}</span></Typography>
        )}
        {remaining.length > 0 && remaining.length < ALL_KEYS.length && (
          <Typography variant="caption" color="text.secondary">Still to test: {remaining.join(', ')}</Typography>
        )}
        {remaining.length === 0 && <Typography variant="body2" color="success.main" fontWeight={600}>Every key on the layout has been pressed.</Typography>}
      </Paper>

      {history.length > 0 && (
        <Paper variant="outlined" sx={panelSx}>
          <Typography variant="subtitle2" fontWeight={700}>Events, newest first</Typography>
          <ResultTable
            maxHeight={320}
            table={{
              columns: ['Event', 'key', 'code', 'keyCode', 'Location', 'Modifiers', 'Repeat'],
              rows: history.map(h => [h.type, h.keyLabel, h.code || '—', String(h.keyCode), h.locationName, h.modifiers.join('+') || '—', h.repeat ? 'Yes' : '']),
            }}
          />
        </Paper>
      )}

      <Typography variant="caption" color="text.secondary">
        Some keys never reach a web page: the Fn key, and shortcuts that the system or the browser keeps for itself (such as Alt+Tab or Ctrl+W).
        The keyboard picture follows physical key positions (event.code), so it is right for any language layout; the small letter on a key is what it typed.
        On phones and tablets, on-screen keyboards often report Unidentified keys (keyCode 229), so this test is meant for physical keyboards.
      </Typography>
    </Box>
  )
}
