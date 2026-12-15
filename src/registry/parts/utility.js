// Registry entries for the "utility" group. See ../index.js and docs/adding-tools.md.
import {
  QrCode, Wifi, Contact, Barcode, ScanBarcode, Hash, UserRound, Shuffle, Dices, Palette,
  Timer, Watch, AlarmClockCheck, CalendarClock, Earth, AudioWaveform, Waves, Metronome, ScanQrCode, Camera,
} from 'lucide-react'
import { bindSpec } from '../bind.js'

// Spec modules, loaded on first use.
const qrSpecs = () => import('../../specs/utility/qr.js')
const barcodeSpecs = () => import('../../specs/utility/barcode.js')
const numberSpecs = () => import('../../specs/utility/random-number.js')
const nameSpecs = () => import('../../specs/utility/random-name.js')
const pickerSpecs = () => import('../../specs/utility/random-picker.js')
const diceSpecs = () => import('../../specs/utility/dice.js')
const colorSpecs = () => import('../../specs/utility/random-color.js')

const qrKeywords = ['qr code', 'qrcode', 'qr generator', 'make qr code', 'create qr code', 'qr png', 'qr svg']
const barcodeKeywords = ['barcode', 'bar code', 'barcode maker', 'product barcode', 'barcode png', 'barcode svg', 'check digit']
const RETAIL_BARCODE_GUIDE = {
  steps: [
    'Type the product number without its last digit to have the check digit worked out, or type it in full to have it checked.',
    'Adjust the bar width, height and colours. Keep dark bars on a light background.',
    'Download the barcode as PNG or SVG and test-scan a print before using it on packaging.',
  ],
  features: ['Check digit added or verified', 'PNG and SVG download', 'Standard guard bars and digits', 'Made on your device'],
}

export default [
  // ── QR codes ────────────────────────────────────────────────────────────
  {
    id: 'qr-code-generator', name: 'QR Code Generator', icon: QrCode, kind: 'generator',
    desc: 'Make a QR code for a link, text, Wi-Fi, contact, email, phone call or SMS, and save it as PNG or SVG',
    keywords: [...qrKeywords, 'url to qr', 'link qr code', 'text to qr', 'email qr', 'sms qr', 'phone qr'],
    guide: {
      steps: [
        'Choose what the code should hold: a link, text, Wi-Fi details, a contact card, an email, a phone call or a text message.',
        'Fill in the fields and pick the size, colours and error correction while the preview updates.',
        'Download the code as PNG or SVG, and scan it with your phone to check it before printing.',
      ],
      features: ['Static codes that never expire', 'PNG and SVG download', 'Custom colours with a contrast check', 'Made on your device'],
    },
    load: bindSpec('visual', qrSpecs, 'qrCodeGenerator'),
  },
  {
    id: 'wifi-qr-code', name: 'Wi-Fi QR Code Generator', icon: Wifi, kind: 'generator',
    desc: 'Make a QR code that joins your Wi-Fi network when guests scan it',
    keywords: [...qrKeywords, 'wifi qr', 'wi-fi qr', 'wifi password qr', 'share wifi', 'guest wifi', 'wpa'],
    guide: {
      steps: [
        'Enter the network name (SSID) exactly as it appears, the password and the security type.',
        'Adjust the size and colours if you like.',
        'Download the code and print it; guests scan it with their phone camera to join.',
      ],
      features: ['Works with iPhone and Android cameras', 'Special characters escaped correctly', 'Hidden networks supported', 'Your password stays on your device'],
    },
    load: bindSpec('visual', qrSpecs, 'wifiQrCode'),
  },
  {
    id: 'vcard-qr-code', name: 'Contact QR Code (vCard)', icon: Contact, kind: 'generator',
    desc: 'Put your name, phone, email and address in a QR code that phones save as a contact',
    keywords: [...qrKeywords, 'vcard qr', 'vcf', 'business card qr', 'contact qr', 'digital business card'],
    guide: {
      steps: [
        'Fill in the contact details you want to share. Only the name or company is required.',
        'Check the preview and the vCard text under it.',
        'Download the QR code for a business card or sign, or download the .vcf file itself.',
      ],
      features: ['vCard 3.0, read by iPhone and Android', 'Download the .vcf too', 'Accents and other alphabets supported', 'Made on your device'],
    },
    load: bindSpec('visual', qrSpecs, 'vcardQrCode'),
  },
  {
    id: 'qr-code-scanner', name: 'QR Code Scanner', icon: ScanQrCode, kind: 'live',
    desc: 'Read a QR code with your camera or from a photo or screenshot, and see what it contains before opening it',
    keywords: ['qr reader', 'scan qr code', 'read qr code', 'qr code reader', 'scan qr from image', 'qr decoder', 'wifi qr scanner'],
    guide: {
      steps: [
        'Press Start camera and allow access, or switch to Photo or screenshot and drop, choose or paste an image.',
        'Hold the code inside the frame until it is read.',
        'Check what the code contains: links, Wi-Fi details and contacts are laid out clearly. Copy the text, or open a link if you trust it.',
      ],
      features: ['Camera or image', 'Shows links before you open them', 'Reads Wi-Fi and contact codes', 'Nothing leaves your device'],
    },
    load: () => import('../../tools/utility/QrScannerTool.jsx'),
  },

  // ── Barcodes ────────────────────────────────────────────────────────────
  {
    id: 'barcode-generator', name: 'Barcode Generator', icon: Barcode, kind: 'generator',
    desc: 'Make Code 128, Code 39, EAN, UPC, ITF-14 and Codabar barcodes and save them as PNG or SVG',
    keywords: [...barcodeKeywords, 'code 128', 'code128', 'code 39', 'ean', 'upc', 'itf-14', 'interleaved 2 of 5', 'codabar', 'upc-e', 'ean-8'],
    guide: {
      steps: [
        'Choose the barcode type: Code 128 for any text, EAN or UPC for shop products, ITF-14 for cartons.',
        'Enter the value. Product numbers get their check digit added or checked automatically.',
        'Adjust the size and colours, then download as PNG or SVG.',
      ],
      features: ['9 barcode types', 'Check digits added or verified', 'PNG and SVG download', 'Made on your device'],
    },
    load: bindSpec('visual', barcodeSpecs, 'barcodeGenerator'),
  },
  {
    id: 'ean-13-barcode', name: 'EAN-13 Barcode Generator', icon: ScanBarcode, kind: 'generator', guide: RETAIL_BARCODE_GUIDE,
    desc: 'Make an EAN-13 product barcode, with the check digit worked out or verified',
    keywords: [...barcodeKeywords, 'ean13', 'ean 13', 'ean-13', 'european article number', 'gtin-13', 'gtin', 'retail barcode'],
    load: bindSpec('visual', barcodeSpecs, 'ean13Barcode'),
  },
  {
    id: 'upc-a-barcode', name: 'UPC-A Barcode Generator', icon: ScanBarcode, kind: 'generator', guide: RETAIL_BARCODE_GUIDE,
    desc: 'Make a 12-digit UPC-A product barcode, with the check digit worked out or verified',
    keywords: [...barcodeKeywords, 'upc', 'upca', 'upc a', 'upc-a', 'universal product code', 'gtin-12', 'retail barcode'],
    load: bindSpec('visual', barcodeSpecs, 'upcaBarcode'),
  },

  // ── Random ──────────────────────────────────────────────────────────────
  {
    id: 'random-number-generator', name: 'Random Number Generator', icon: Hash, kind: 'generator',
    desc: 'Pick random whole or decimal numbers in any range, with or without repeats',
    keywords: ['random number', 'rng', 'number picker', 'pick a number', 'lottery numbers', 'random integer', 'number generator'],
    guide: {
      steps: [
        'Set the smallest and largest number, how many numbers you want and how many decimal places.',
        'Turn on "No repeats" for draws where every number must be different, such as raffles.',
        'Press Generate again for a new draw, then copy or download the numbers.',
      ],
      features: ['Cryptographically secure randomness', 'No bias towards any number', 'Up to 10,000 numbers at once', 'Nothing is sent to a server'],
    },
    load: bindSpec('text', numberSpecs, 'randomNumberGenerator'),
  },
  {
    id: 'random-name-generator', name: 'Random Name Generator', icon: UserRound, kind: 'generator',
    desc: 'Make up realistic first and last names for characters, test data or games',
    keywords: ['name generator', 'fake name', 'random name', 'character name', 'name picker', 'baby name ideas', 'test names'],
    guide: {
      steps: [
        'Choose how many names you need and the format, such as first and last name or last name first.',
        'Pick usually female, usually male or any first names.',
        'Press New names until you like the list, then copy or download it.',
      ],
      features: ['Hundreds of common names', 'Five name formats', 'No repeated names', 'Made on your device'],
    },
    load: bindSpec('text', nameSpecs, 'randomNameGenerator'),
  },
  {
    id: 'random-picker', name: 'Random Picker', icon: Shuffle, kind: 'generator',
    desc: 'Pick winners from a list, shuffle it into a random order, or split it into teams',
    keywords: ['random name picker', 'pick a winner', 'raffle', 'giveaway picker', 'team generator', 'random team', 'list randomizer', 'draw names', 'choose random'],
    guide: {
      steps: [
        'Type or paste your entries, one per line, or open a text file.',
        'Choose whether to pick winners, shuffle the whole list or split it into teams.',
        'Press Pick at random. Each press is a fresh, fair draw.',
      ],
      features: ['Fair, unbiased draws', 'Several winners at once', 'Even teams', 'Your list stays on your device'],
    },
    load: bindSpec('text', pickerSpecs, 'randomPicker'),
  },
  {
    id: 'dice-roller', name: 'Dice Roller & Coin Flip', icon: Dices, kind: 'generator',
    desc: 'Roll any number of dice, from d4 to d100, or flip coins and count heads and tails',
    keywords: ['roll dice', 'dice roll', 'virtual dice', 'd20', 'd6', 'rpg dice', 'flip a coin', 'coin toss', 'heads or tails', 'coin flipper'],
    guide: {
      steps: [
        'Choose Roll dice or Flip coins.',
        'Set how many dice and how many sides, and an amount to add if your game uses one.',
        'Press Roll or flip again for every new throw.',
      ],
      features: ['d4, d6, d8, d10, d12, d20, d100 or any size', 'Totals worked out for you', 'Fair, unbiased results', 'Works offline once loaded'],
    },
    load: bindSpec('text', diceSpecs, 'diceRoller'),
  },
  {
    id: 'random-color-generator', name: 'Random Color Generator', icon: Palette, kind: 'visual',
    desc: 'Get random colours or palettes in bright, pastel, dark, warm or cool styles, with HEX, RGB and HSL codes',
    keywords: ['random colour', 'random color', 'color picker random', 'random hex color', 'palette generator', 'colour ideas', 'random rgb'],
    guide: {
      steps: [
        'Choose how many colours you want and a style, such as pastel or vivid.',
        'Press Shuffle for new colours until you find ones you like.',
        'Copy the codes or CSS variables, or download the swatches as PNG or SVG.',
      ],
      features: ['Nine colour styles', 'HEX, RGB and HSL codes', 'CSS variables ready to paste', 'Made on your device'],
    },
    load: bindSpec('visual', colorSpecs, 'randomColorGenerator'),
  },

  // ── Time ────────────────────────────────────────────────────────────────
  {
    id: 'countdown-timer', name: 'Countdown Timer', icon: Timer, kind: 'live',
    desc: 'Set a timer in hours, minutes and seconds and hear an alarm when it reaches zero',
    keywords: ['timer', 'online timer', 'kitchen timer', '5 minute timer', '10 minute timer', 'alarm timer', 'egg timer', 'countdown clock'],
    guide: {
      steps: [
        'Type the hours, minutes and seconds, or pick a quick time such as 5 or 10 minutes.',
        'Press Start. Pause, resume or add a minute at any time; the time left also shows in the browser tab.',
        'When time is up the alarm plays. Keep this page open and the sound on.',
      ],
      features: ['Stays accurate in background tabs', 'Alarm and optional notification', 'Keeps the screen on while running', 'No sign-up or app needed'],
    },
    load: () => import('../../tools/utility/CountdownTimerTool.jsx'),
  },
  {
    id: 'stopwatch', name: 'Stopwatch', icon: Watch, kind: 'live',
    desc: 'Time anything to the hundredth of a second, with laps you can copy or save as CSV',
    keywords: ['online stopwatch', 'lap timer', 'split timer', 'chronometer', 'time tracker', 'stop watch'],
    guide: {
      steps: [
        'Press Start (or the Space bar) to begin timing.',
        'Press Lap (or L) to record a lap; the fastest and slowest laps are highlighted.',
        'Stop and copy the laps, or download them as a CSV file for a spreadsheet.',
      ],
      features: ['Hundredths of a second', 'Unlimited laps', 'Keyboard shortcuts', 'CSV export'],
    },
    load: () => import('../../tools/utility/StopwatchTool.jsx'),
  },
  {
    id: 'pomodoro-timer', name: 'Pomodoro Timer', icon: AlarmClockCheck, kind: 'live',
    desc: 'Work in focused sessions with short breaks and a longer break after every few rounds',
    keywords: ['pomodoro', 'focus timer', 'study timer', 'tomato timer', '25 minute timer', 'productivity timer', 'work timer'],
    guide: {
      steps: [
        'Press Start focus and work until the timer ends: 25 minutes by default.',
        'Take the break that follows; every fourth session earns a longer break.',
        'Change the lengths, automatic starts and sounds in the settings; they are remembered in this browser.',
      ],
      features: ['Custom session and break lengths', 'Automatic phase changes', 'Sound and notifications', 'Settings saved on this device'],
    },
    load: () => import('../../tools/utility/PomodoroTool.jsx'),
  },
  {
    id: 'countdown-to-date', name: 'Countdown to a Date', icon: CalendarClock, kind: 'live',
    desc: 'Count the days, hours, minutes and seconds until an event, a holiday or a deadline',
    keywords: ['countdown', 'event countdown', 'days until', 'how many days until', 'countdown clock', 'new year countdown', 'christmas countdown', 'deadline'],
    guide: {
      steps: [
        'Name your event and pick its date and time, or choose New Year, Christmas or Halloween.',
        'Watch the days, hours, minutes and seconds count down.',
        'Open the full-screen view to show it on a big screen. The event is remembered in this browser.',
      ],
      features: ['Live seconds', 'Full-screen view', 'Counts up after the date', 'Saved on this device only'],
    },
    load: () => import('../../tools/utility/DateCountdownTool.jsx'),
  },
  {
    id: 'world-clock', name: 'World Clock', icon: Earth, kind: 'live',
    desc: 'See the time in cities around the world and compare time zones for meetings and calls',
    keywords: ['time zones', 'time zone converter', 'what time is it in', 'current time', 'utc time', 'meeting planner', 'international time', 'timezone'],
    guide: {
      steps: [
        'Your own time is at the top. Search for a city, country or time zone to add a clock.',
        'Each clock shows the date, UTC offset and how far ahead or behind it is, with daylight saving applied.',
        'Pick a date and time to compare a meeting time across every city, then return to the live time.',
      ],
      features: ['Hundreds of time zones', 'Daylight saving handled', 'Plan a meeting time', 'Your cities saved on this device'],
    },
    load: () => import('../../tools/utility/WorldClockTool.jsx'),
  },

  // ── Sound ───────────────────────────────────────────────────────────────
  {
    id: 'tone-generator', name: 'Tone Generator', icon: AudioWaveform, kind: 'live',
    desc: 'Play a pure tone or a frequency sweep from 20 Hz to 20 kHz to test speakers, hearing or tuning',
    keywords: ['frequency generator', 'sine wave generator', 'test tone', 'hz generator', 'audio frequency', 'sweep generator', '440 hz', 'speaker test', 'hearing test tone'],
    guide: {
      steps: [
        'Turn your volume down first, then press Play tone.',
        'Drag the slider or type a frequency; pick a waveform and balance between left and right.',
        'Switch to Sweep to glide from one frequency to another over a few seconds.',
      ],
      features: ['20 Hz to 20 kHz', 'Sine, square, triangle and sawtooth', 'Note name and tuning shown', 'Made on your device'],
    },
    load: () => import('../../tools/utility/ToneGeneratorTool.jsx'),
  },
  {
    id: 'noise-generator', name: 'White, Pink and Brown Noise', icon: Waves, kind: 'live',
    desc: 'Play white, pink or brown noise for focus, sleep or masking sounds, with a sleep timer',
    keywords: ['white noise', 'pink noise', 'brown noise', 'brown noise generator', 'white noise generator', 'sleep sounds', 'focus sounds', 'noise machine', 'tinnitus'],
    guide: {
      steps: [
        'Choose white, pink or brown noise and press Play.',
        'Set a comfortable volume, and a sleep timer if you want it to fade out on its own.',
        'Switch colours while it plays; the change is a smooth crossfade.',
      ],
      features: ['Three noise colours', 'Seamless loop', 'Sleep timer with fade-out', 'Made on your device, no downloads'],
    },
    load: () => import('../../tools/utility/NoiseGeneratorTool.jsx'),
  },
  {
    id: 'metronome', name: 'Metronome', icon: Metronome, kind: 'live',
    desc: 'Keep steady time from 20 to 300 BPM with accents, subdivisions and tap tempo',
    keywords: ['online metronome', 'bpm', 'click track', 'tempo', 'tap tempo', 'beat keeper', 'practice metronome'],
    guide: {
      steps: [
        'Set the tempo with the slider, the plus and minus buttons, or by tapping along to music.',
        'Choose the beats per bar, clicks per beat and sound.',
        'Press Start or the Space bar. The dots show where you are in the bar.',
      ],
      features: ['Steady audio-clock timing', 'Accented first beat', 'Eighths, triplets and sixteenths', 'Tap tempo'],
    },
    load: () => import('../../tools/utility/MetronomeTool.jsx'),
  },

  // ── Camera ──────────────────────────────────────────────────────────────
  {
    id: 'webcam-photo', name: 'Webcam Photo', icon: Camera, kind: 'live',
    desc: 'Take photos with your webcam, with a self-timer, mirror and filters, and download them',
    keywords: ['webcam', 'take a photo', 'camera online', 'selfie', 'photo booth', 'webcam capture', 'webcam test', 'snapshot'],
    guide: {
      steps: [
        'Press Start camera and allow access when your browser asks.',
        'Choose a filter, self-timer and image format, then press Take photo.',
        'Download the photos you like, one at a time or all together as a ZIP.',
      ],
      features: ['Self-timer', 'Mirror and filters', 'PNG or JPEG', 'Photos never leave your device'],
    },
    load: () => import('../../tools/utility/WebcamPhotoTool.jsx'),
  },
]
