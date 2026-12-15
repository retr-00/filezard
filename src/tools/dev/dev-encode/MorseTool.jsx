// Morse Code Translator: text to Morse and back (detected automatically), plus
// the code as sound you can play or save as a WAV file. The translation and the
// WAV writer are in src/specs/dev/dev-encode-ciphers.js.
import React, { useEffect, useMemo, useState } from 'react'
import { Paper, Box, TextField, Typography, Alert, Button, Slider } from '@mui/material'
import GraphicEqIcon from '@mui/icons-material/GraphicEq'
import DownloadIcon from '@mui/icons-material/Download'
import { OptionsForm, defaultsFor, CopyButton, DownloadTextButton, downloadData, panelSx } from '../../shells/common'
import { translateMorse, morseToWav, morseDuration, formatSeconds } from '../../../specs/dev/dev-encode-ciphers.js'

const MONO = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '0.9rem' }

const OPTIONS = [
  {
    key: 'mode', label: 'Direction', type: 'select', default: 'auto',
    choices: [{ value: 'auto', label: 'Detect automatically' }, { value: 'encode', label: 'Text to Morse code' }, { value: 'decode', label: 'Morse code to text' }],
  },
  {
    key: 'symbols', label: 'Write dots and dashes as', type: 'select', default: 'ascii', show: v => v.mode !== 'decode',
    choices: [{ value: 'ascii', label: 'Full stop and hyphen ( . - )' }, { value: 'pretty', label: 'Middle dot and minus sign' }],
  },
]

const SAMPLE = 'SOS. Hello, World!'

export default function MorseTool() {
  const [input, setInput] = useState('')
  const [options, setOptions] = useState(() => defaultsFor(OPTIONS))
  const [wpm, setWpm] = useState(18)
  const [tone, setTone] = useState(600)
  const [audio, setAudio] = useState(null)
  const [soundError, setSoundError] = useState('')

  const result = useMemo(() => (input.trim() ? translateMorse(input, options) : null), [input, options])
  const morse = result ? (result.direction === 'encode' ? result.output : input) : ''

  // Sound made for older text or settings is out of date: drop it.
  useEffect(() => {
    setSoundError('')
    setAudio(old => {
      if (old) URL.revokeObjectURL(old.url)
      return null
    })
  }, [morse, wpm, tone])
  useEffect(() => () => { if (audio) URL.revokeObjectURL(audio.url) }, [audio])

  const makeSound = () => {
    try {
      const wav = morseToWav(morse, { wpm, frequency: tone })
      setAudio({ url: URL.createObjectURL(new Blob([wav], { type: 'audio/wav' })), wav })
      setSoundError('')
    } catch (e) {
      setSoundError(e.message)
    }
  }

  const seconds = morse ? morseDuration(morse, wpm) : 0

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <TextField
          label="Text or Morse code"
          placeholder="Type text to turn into Morse code, or paste dots and dashes to read them…"
          value={input}
          onChange={e => setInput(e.target.value)}
          multiline
          minRows={4}
          maxRows={14}
          fullWidth
          slotProps={{ htmlInput: { spellCheck: false, style: MONO } }}
        />
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
          <Button size="small" onClick={() => setInput(SAMPLE)} sx={{ textTransform: 'none' }}>Try an example</Button>
          {input && <Button size="small" color="inherit" onClick={() => setInput('')} sx={{ textTransform: 'none' }}>Clear</Button>}
          {result && (
            <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto' }}>
              {result.direction === 'encode' ? 'Reading this as text' : 'Reading this as Morse code'}
            </Typography>
          )}
        </Box>
        <OptionsForm options={OPTIONS} values={options} onChange={setOptions} />
        <Typography variant="caption" color="text.secondary">
          Letters are separated by spaces and words by “/”. Morse code has no capital letters, so decoded text is in capitals.
        </Typography>
      </Paper>

      {result?.note && <Alert severity="info" variant="outlined">{result.note}</Alert>}

      {result && (
        <Paper variant="outlined" sx={panelSx}>
          <TextField
            label={result.direction === 'encode' ? 'Morse code' : 'Text'}
            value={result.output}
            multiline
            minRows={4}
            maxRows={14}
            fullWidth
            slotProps={{ htmlInput: { readOnly: true, spellCheck: false, style: MONO } }}
          />
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <CopyButton text={result.output} />
            <DownloadTextButton text={result.output} filename={result.direction === 'encode' ? 'morse.txt' : 'text.txt'} />
            <Button size="small" disabled={!result.output} onClick={() => setInput(result.output)} sx={{ textTransform: 'none' }}>Use as input</Button>
          </Box>
        </Paper>
      )}

      {seconds > 0 && (
        <Paper variant="outlined" sx={panelSx}>
          <Typography variant="subtitle2" fontWeight={700}>Listen</Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 3 }}>
            <Box>
              <Typography variant="body2" color="text.secondary">Speed: <strong>{wpm} words per minute</strong></Typography>
              <Slider value={wpm} min={5} max={40} step={1} onChange={(_, v) => setWpm(v)} aria-label="Speed in words per minute" size="small" />
            </Box>
            <Box>
              <Typography variant="body2" color="text.secondary">Tone: <strong>{tone} Hz</strong></Typography>
              <Slider value={tone} min={300} max={1000} step={10} onChange={(_, v) => setTone(v)} aria-label="Tone in hertz" size="small" />
            </Box>
          </Box>
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
            <Button variant="contained" size="small" startIcon={<GraphicEqIcon />} onClick={makeSound} sx={{ textTransform: 'none', bgcolor: '#e5322d', '&:hover': { bgcolor: '#c62828' } }}>
              Make sound
            </Button>
            <Button
              size="small"
              variant="outlined"
              startIcon={<DownloadIcon />}
              disabled={!audio}
              onClick={() => audio && downloadData(audio.wav, 'morse.wav', 'audio/wav')}
              sx={{ textTransform: 'none' }}
            >
              Download WAV
            </Button>
            <Typography variant="caption" color="text.secondary">About {formatSeconds(seconds)} long</Typography>
          </Box>
          {soundError && <Alert severity="warning" variant="outlined">{soundError}</Alert>}
          {audio && <Box component="audio" controls autoPlay src={audio.url} sx={{ width: '100%' }} aria-label="Morse code sound" />}
        </Paper>
      )}
    </Box>
  )
}
