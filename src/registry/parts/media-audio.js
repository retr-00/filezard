// Registry entries for the "media-audio" group. See ../index.js and docs/adding-tools.md.
import {
  Volume2, Sunset, Rewind, Speaker, VolumeX, SlidersHorizontal, Gauge, Drum, Piano, FileAudio, Combine, Headphones, Phone,
  ScanSearch, Scissors, AudioLines, ChartArea, Mic,
} from 'lucide-react'
import { bindSpec } from '../bind.js'

// Spec modules, loaded on first use.
const editSpecs = () => import('../../specs/media/media-audio-edit.js')
const timeSpecs = () => import('../../specs/media/media-audio-time.js')
const convertSpecs = () => import('../../specs/media/media-audio-convert.js')
const generateSpecs = () => import('../../specs/media/media-audio-generate.js')
const inspectSpecs = () => import('../../specs/media/media-audio-inspect.js')

const audioWords = ['audio', 'mp3', 'wav', 'm4a', 'sound', 'music', 'recording']

export default [
  // ── Editing on the waveform, and recording ──────────────────────────────
  {
    id: 'audio-trimmer', name: 'Audio Trimmer', icon: Scissors, kind: 'file',
    desc: 'Cut a song or recording down to the part you want, or cut a part out, right on its waveform',
    keywords: [...audioWords, 'trim audio', 'cut audio', 'audio cutter', 'mp3 cutter', 'cut mp3', 'trim mp3', 'ringtone maker', 'clip audio', 'shorten audio'],
    guide: {
      steps: [
        'Drop an audio file in the box above, or click to choose one.',
        'Drag across the waveform to select a part, fine-tune it with the handles or by typing times, and press Play selection to check it.',
        'Choose to keep the selection or cut it out, pick WAV, M4A or Opus, and save.',
      ],
      features: ['Zoom in for precise cuts', 'Keep a part or cut it out', 'Smooth, click-free cuts', 'Nothing is uploaded'],
    },
    load: () => import('../../tools/media/media-audio/AudioTrimmerTool.jsx'),
  },
  {
    id: 'voice-recorder', name: 'Voice Recorder', icon: Mic, kind: 'live',
    desc: 'Record your voice with your microphone, play it back and download it as recorded or as WAV',
    keywords: ['audio recorder', 'record audio', 'online voice recorder', 'microphone recorder', 'record voice', 'voice memo', 'dictaphone', 'mic recorder'],
    load: () => import('../../tools/media/media-audio/VoiceRecorderTool.jsx'),
  },

  // ── Looking at audio ────────────────────────────────────────────────────
  {
    id: 'audio-waveform-generator', name: 'Audio Waveform Generator', icon: AudioLines, kind: 'visual',
    desc: 'Turn a song or recording into a waveform image in your own colours and size, as PNG or SVG',
    keywords: ['waveform image', 'audio waveform', 'sound wave image', 'waveform png', 'waveform svg', 'soundwave art', 'podcast waveform', 'audiogram', 'mp3 waveform'],
    guide: {
      steps: [
        'Drop an audio file in the box above, or click to choose one.',
        'Pick a style, the size, the bar width and the colours while the preview updates.',
        'Download the waveform as a PNG picture or an SVG drawing.',
      ],
      features: ['Bars or classic waveform', 'Gradient colours', 'Transparent background', 'PNG and SVG'],
    },
    load: () => import('../../tools/media/media-audio/AudioWaveformTool.jsx'),
  },
  {
    id: 'audio-spectrogram', name: 'Audio Spectrogram', icon: ChartArea, kind: 'visual',
    desc: 'See which frequencies sound when in a recording, as a colour spectrogram you can save as PNG',
    keywords: [...audioWords, 'spectrogram', 'spectrum analyzer', 'frequency analyzer', 'audio spectrum', 'sonogram', 'frequency over time', 'fft'],
    guide: {
      steps: [
        'Drop an audio file in the box above, or click to choose one.',
        'Read the picture: time runs left to right, pitch rises bottom to top, and louder sounds are brighter. Point at it to read exact values.',
        'Change the frequency detail, scale and colours if you like, then download it as PNG.',
      ],
      features: ['Linear or logarithmic frequency scale', 'Time and frequency read-out', 'Four colour schemes', 'Nothing is uploaded'],
    },
    load: () => import('../../tools/media/media-audio/AudioSpectrogramTool.jsx'),
  },
  {
    id: 'audio-inspector', name: 'Audio Inspector', icon: ScanSearch, kind: 'file',
    desc: 'Check an audio file’s format, sample rate, channels, peak and RMS levels, loudness, clipping and silence',
    keywords: [...audioWords, 'audio analyzer', 'audio info', 'check audio levels', 'lufs meter', 'loudness meter', 'peak level', 'clipping detector', 'sample rate checker', 'bit depth', 'is it mono'],
    guide: {
      steps: [
        'Drop an audio file in the box above, or click to choose one.',
        'Read its format and levels: sample rate, channels, peak, RMS, loudness in LUFS, clipping and silence at each end.',
        'Copy or download the report if you need to keep it.',
      ],
      features: ['Loudness as in EBU R 128', 'Finds clipping and DC offset', 'Spots mono saved as stereo', 'Nothing is uploaded'],
    },
    load: bindSpec('file', inspectSpecs, 'audioInspector'),
  },

  // ── Converting and joining ──────────────────────────────────────────────
  {
    id: 'audio-converter', name: 'Audio Converter', icon: FileAudio, kind: 'file',
    desc: 'Convert MP3, M4A, OGG, FLAC, WAV and the sound of videos to WAV, M4A (AAC) or Opus',
    keywords: [...audioWords, 'convert audio', 'mp3 to wav', 'm4a to wav', 'wav to m4a', 'ogg to wav', 'flac to wav', 'video to audio', 'audio format converter', 'sample rate converter', 'opus'],
    load: bindSpec('file', convertSpecs, 'audioConverter'),
  },
  {
    id: 'audio-joiner', name: 'Audio Joiner', icon: Combine, kind: 'file',
    desc: 'Join several audio files into one, in the order you choose, with gaps or crossfades between them',
    keywords: [...audioWords, 'merge audio', 'combine audio', 'join mp3', 'merge mp3', 'combine songs', 'audio merger', 'concatenate audio', 'crossfade'],
    guide: {
      steps: [
        'Drop two or more audio files in the box above, then put them in order with the arrows.',
        'Choose what goes between them: nothing, a few seconds of silence or a crossfade.',
        'Join them and download the result as WAV, M4A or Opus.',
      ],
      features: ['Any order', 'Silence or crossfades between files', 'Mixed formats and sample rates', 'Nothing is uploaded'],
    },
    load: bindSpec('file', convertSpecs, 'audioJoiner'),
  },

  // ── Simple edits ────────────────────────────────────────────────────────
  {
    id: 'audio-volume-changer', name: 'Audio Volume Changer', icon: Volume2, kind: 'file',
    desc: 'Make audio louder or quieter by a set number of decibels, with a limiter that stops distortion',
    keywords: [...audioWords, 'volume booster', 'increase volume', 'make audio louder', 'make mp3 louder', 'boost volume', 'reduce volume', 'amplify audio', 'gain', 'decibels'],
    load: bindSpec('file', editSpecs, 'audioVolume'),
  },
  {
    id: 'normalize-audio', name: 'Normalize Audio', icon: SlidersHorizontal, kind: 'file',
    desc: 'Bring audio to a set peak level, or to a loudness target in LUFS so several files sound equally loud',
    keywords: [...audioWords, 'normalise audio', 'normalize mp3', 'lufs', 'loudness normalization', 'peak normalization', 'even out volume', 'same volume', 'ebu r128', 'podcast loudness'],
    load: bindSpec('file', editSpecs, 'normalizeAudio'),
  },
  {
    id: 'audio-fade', name: 'Fade In and Out Audio', icon: Sunset, kind: 'file',
    desc: 'Add a fade-in at the start and a fade-out at the end of a song or recording',
    keywords: [...audioWords, 'fade in', 'fade out', 'audio fade', 'fade music', 'fade mp3', 'crossfade', 'fade effect'],
    load: bindSpec('file', editSpecs, 'audioFade'),
  },
  {
    id: 'reverse-audio', name: 'Reverse Audio', icon: Rewind, kind: 'file',
    desc: 'Play a song, voice or sound effect backwards and save it as a new file',
    keywords: [...audioWords, 'play backwards', 'reverse song', 'reverse mp3', 'backwards audio', 'reverse voice', 'backmasking'],
    load: bindSpec('file', editSpecs, 'reverseAudio'),
  },
  {
    id: 'stereo-to-mono', name: 'Stereo to Mono Converter', icon: Speaker, kind: 'file',
    desc: 'Mix stereo audio down to mono, keep only one channel, or split left and right into two files',
    keywords: [...audioWords, 'mono', 'convert to mono', 'mono audio', 'split stereo', 'left channel', 'right channel', 'downmix'],
    load: bindSpec('file', editSpecs, 'stereoToMono'),
  },
  {
    id: 'audio-silence-remover', name: 'Remove Silence from Audio', icon: VolumeX, kind: 'file',
    desc: 'Cut long pauses and dead air out of recordings, or trim the silence at the start and end',
    keywords: [...audioWords, 'remove silence', 'trim silence', 'cut pauses', 'dead air', 'silence remover', 'podcast', 'shorten pauses'],
    load: bindSpec('file', editSpecs, 'removeSilence'),
  },

  // ── Speed, tempo and pitch ──────────────────────────────────────────────
  {
    id: 'audio-speed-changer', name: 'Audio Speed Changer', icon: Gauge, kind: 'file',
    desc: 'Speed audio up or slow it down, keeping the pitch natural or letting it change like a tape',
    keywords: [...audioWords, 'speed up audio', 'slow down audio', 'playback speed', 'speed up mp3', 'slow down song', 'speed up voice', 'nightcore', 'slowed', 'time stretch'],
    load: bindSpec('file', timeSpecs, 'audioSpeed'),
  },
  {
    id: 'audio-tempo-changer', name: 'Audio Tempo Changer', icon: Drum, kind: 'file',
    desc: 'Change the tempo of a song by a percentage or to a new BPM without changing its pitch',
    keywords: [...audioWords, 'change tempo', 'bpm changer', 'change bpm', 'tempo without pitch', 'time stretch', 'practice slower', 'dj tempo'],
    load: bindSpec('file', timeSpecs, 'audioTempo'),
  },
  {
    id: 'audio-pitch-shifter', name: 'Audio Pitch Shifter', icon: Piano, kind: 'file',
    desc: 'Raise or lower the pitch of a song or voice by semitones and cents without changing its speed',
    keywords: [...audioWords, 'pitch changer', 'change pitch', 'key changer', 'transpose song', 'change key', 'semitones', 'voice pitch', 'pitch shift'],
    load: bindSpec('file', timeSpecs, 'audioPitch'),
  },

  // ── Generators ──────────────────────────────────────────────────────────
  {
    id: 'binaural-beats-generator', name: 'Binaural Beats Generator', icon: Headphones, kind: 'generator',
    desc: 'Make a binaural beats audio file with your own beat and base tone, length, fades and background noise',
    keywords: ['binaural beats', 'binaural', 'brainwave', 'alpha waves', 'theta waves', 'delta waves', 'focus music', 'sleep sounds', 'meditation tones', 'headphones'],
    guide: {
      steps: [
        'Choose the beat frequency, the base tone and how long the file should be.',
        'Add pink, brown or white noise underneath if you like, and pick WAV, M4A or Opus.',
        'Make the file, then play it here or download it. Listen with headphones at a low volume.',
      ],
      features: ['Any beat from 0.5 to 40 Hz', 'Up to an hour long', 'Optional background noise', 'Made on your device'],
    },
    load: bindSpec('file', generateSpecs, 'binauralBeats'),
  },
  {
    id: 'dtmf-tone-generator', name: 'DTMF Tone Generator', icon: Phone, kind: 'generator',
    desc: 'Turn a phone number or key sequence into telephone keypad tones and save them as a WAV file',
    keywords: ['dtmf', 'touch tone', 'dial tones', 'phone keypad sounds', 'telephone tones', 'dtmf generator', 'tone dialing', 'ivr test'],
    guide: {
      steps: [
        'Type the keys to dial: digits, *, #, A to D, and commas for pauses.',
        'Set the tone length, the silence between tones and the sample rate (8,000 Hz for phone systems).',
        'Make the tones, play them here or download the WAV file.',
      ],
      features: ['All 16 keypad tones', 'Pauses with commas', 'Table of frequencies and timings', 'Made on your device'],
    },
    load: bindSpec('file', generateSpecs, 'dtmfGenerator'),
  },
]
