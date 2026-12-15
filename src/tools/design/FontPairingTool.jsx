// Font pairing: heading and body font stacks built from fonts that are already
// on people's devices, previewed together, with the CSS to copy. Nothing is
// downloaded, so the page also shows which font of each stack this device
// actually has (measured with a canvas, on this device only) and says so when
// it has none of them, or when headings and body text come out looking the same.
// Stacks, pairings and the wording are in src/specs/design/fonts.js.
import React, { useMemo, useState } from 'react'
import { Paper, Box, Typography, Alert } from '@mui/material'
import { OptionsForm, defaultsFor, effectiveValues, panelSx } from '../shells/common'
import { CodeBlock } from './DesignParts'
import { fontPairingOptions, resolvePairing, pairingCss, pairingOnDevice, describeDeviceFont, smallHeadingSize } from '../../specs/design/fonts.js'

const TEST_TEXT = 'mmmmmmmmmmlli1WQ@#ÀÉ'
const FALLBACKS = ['monospace', 'serif', 'sans-serif']

/**
 * Font checks for this device, done by measuring text on a canvas: a font that
 * is present changes the width compared with the fallback families, and two
 * font-family values that give the same width draw the same (or look-alike) letters.
 * Null when the browser cannot measure.
 */
function deviceFonts() {
  try {
    const ctx = document.createElement('canvas').getContext('2d')
    const width = family => { ctx.font = `72px ${family}`; return ctx.measureText(TEST_TEXT).width }
    const css = name => (/^[A-Za-z-]+$/.test(name) ? name : `"${name}"`)
    const base = Object.fromEntries(FALLBACKS.map(f => [f, width(f)]))
    return {
      has: name => FALLBACKS.some(f => width(`${css(name)}, ${f}`) !== base[f]),
      sameFace: (a, b) => width(css(a)) === width(css(b)),
    }
  } catch {
    return null
  }
}

export default function FontPairingTool() {
  const [options, setOptions] = useState(() => defaultsFor(fontPairingOptions))
  const values = useMemo(() => effectiveValues(fontPairingOptions, options), [options])
  const pairing = useMemo(() => resolvePairing(values), [values])
  const css = useMemo(() => pairingCss(values), [values])
  // Measured only when the stacks change, not on every slider move.
  const used = useMemo(() => {
    const device = deviceFonts()
    try {
      return device && pairingOnDevice(pairing, device)
    } catch {
      return null
    }
  }, [pairing.heading.id, pairing.body.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const headingStyle = {
    fontFamily: pairing.heading.css,
    fontWeight: pairing.weight,
    fontSize: values.headingSize,
    lineHeight: 1.2,
    margin: 0,
    textTransform: pairing.uppercase ? 'uppercase' : 'none',
    letterSpacing: pairing.uppercase ? '0.04em' : 'normal',
    overflowWrap: 'anywhere',
  }
  const bodyStyle = { fontFamily: pairing.body.css, fontSize: values.bodySize, lineHeight: values.lineHeight, margin: 0, maxWidth: '65ch', overflowWrap: 'anywhere' }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <OptionsForm options={fontPairingOptions} values={options} onChange={setOptions} />
        {pairing.note && <Typography variant="body2" color="text.secondary">{pairing.note}</Typography>}
      </Paper>

      <Paper variant="outlined" sx={{ ...panelSx, bgcolor: '#fffdf8', color: '#1f2937' }} aria-label="Font pairing preview">
        {/* Styled divs rather than h2/h3, so the preview does not join the page's heading outline. */}
        <div style={headingStyle}>{values.headingText || 'Heading'}</div>
        <p style={bodyStyle}>{values.bodyText || 'Body text'}</p>
        <div style={{ ...headingStyle, fontSize: smallHeadingSize(values.headingSize) }}>A smaller heading</div>
        <p style={{ ...bodyStyle, fontSize: Math.max(12, values.bodySize - 2), color: '#4b5563' }}>
          Caption text, figures 0123456789 and punctuation “quotes”, (brackets) &amp; ampersands.
        </p>
      </Paper>

      <Paper variant="outlined" sx={panelSx}>
        <Typography variant="subtitle2" fontWeight={700}>On this device</Typography>
        <Typography variant="body2" color="text.secondary">
          Headings ({pairing.heading.label}): <strong>{used ? describeDeviceFont(used.heading, pairing.heading.generic) : '…'}</strong>
          <br />
          Body ({pairing.body.label}): <strong>{used ? describeDeviceFont(used.body, pairing.body.generic) : '…'}</strong>
        </Typography>
        {used && used.warnings.length > 0 && (
          <Alert severity="warning" variant="outlined">
            {used.warnings.map(warning => <div key={warning}>{warning}</div>)}
            <div>The CSS is still right: each device shows the first listed font it has.</div>
          </Alert>
        )}
        <Alert severity="info" variant="outlined">
          Each list names similar fonts that come with Windows, macOS, iOS, Android or Linux, or are often installed on them, so nothing is downloaded and pages stay fast and private.
          Each visitor sees the first font in the list that their device has, and their browser’s default font of that kind when it has none of them, so check the pairing on the devices that matter to you.
        </Alert>
      </Paper>

      <CodeBlock label="CSS" text={css} filename="font-pairing.css" />
    </Box>
  )
}
