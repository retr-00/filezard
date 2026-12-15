// Registry entries for the "dev-encode" group. See ../index.js and docs/adding-tools.md.
import {
  FileCode2, ScanText, SquareAsterisk, Hexagon, SquareCode, Binary, FileDigit, Type,
  Globe, Unlink, Link2, Ampersand, ReplaceAll, RotateCw, Languages, Omega, Microscope,
  Fingerprint, Dices, KeyRound, Stamp, Calculator, Split, TextSearch, Brackets,
  Regex, LibraryBig, CalendarClock, Radio,
} from 'lucide-react'
import { bindSpec } from '../bind.js'

// Spec modules, loaded on first use.
const byteSpecs = () => import('../../specs/dev/dev-encode-bytes.js')
const urlSpecs = () => import('../../specs/dev/dev-encode-url.js')
const entitySpecs = () => import('../../specs/dev/dev-encode-html-entities.js')
const cipherSpecs = () => import('../../specs/dev/dev-encode-ciphers.js')
const unicodeSpecs = () => import('../../specs/dev/dev-encode-unicode.js')
const idSpecs = () => import('../../specs/dev/dev-encode-ids.js')
const jwtSpecs = () => import('../../specs/dev/dev-encode-jwt.js')
const numberBaseSpecs = () => import('../../specs/dev/dev-encode-number-base.js')
const regexSpecs = () => import('../../specs/dev/dev-encode-regex.js')

// Bespoke components.
const regexTesterTool = () => import('../../tools/dev/dev-encode/RegexTesterTool.jsx')
const regexLibraryTool = () => import('../../tools/dev/dev-encode/RegexLibraryTool.jsx')
const timestampTool = () => import('../../tools/dev/dev-encode/TimestampTool.jsx')
const morseTool = () => import('../../tools/dev/dev-encode/MorseTool.jsx')

const text = (module, name) => bindSpec('text', module, name)

const JWT_DECODER_GUIDE = {
  steps: [
    'Paste a JSON Web Token, with or without the “Bearer ” prefix.',
    'Read the header and payload, and check the claims table for who issued it and when it expires.',
    'Copy the decoded JSON if you need it. Check the signature on your server before trusting the token.',
  ],
  features: ['Shows expiry in plain words', 'Times shown as dates', 'Clearly marked as not verified', 'The token never leaves your browser'],
}
const REGEX_TESTER_GUIDE = {
  steps: [
    'Type a regular expression (JavaScript syntax) and switch on the flags you need, such as g for every match.',
    'Paste the text to search: matches are highlighted and listed with their capture groups.',
    'Optionally type a replacement to preview the result, then copy the pattern or the new text.',
  ],
  features: ['Live highlighting', 'Named and numbered groups', 'Replacement preview', 'Runaway patterns are stopped after 1.5 s'],
}
const REGEX_LIBRARY_GUIDE = {
  steps: [
    'Search for what you need to check or find, such as “email”, “date” or “IP”.',
    'Read what the pattern accepts and rejects, then copy it.',
    'Paste some text to see which patterns match it.',
  ],
  features: ['Tested patterns with examples', 'Safe on long text', 'Copy as /pattern/ or plain text', 'Nothing is sent to a server'],
}
const TIMESTAMP_GUIDE = {
  steps: [
    'Type a Unix timestamp, or a date such as 2025-01-31T14:30:00Z, or pick a date and time.',
    'Choose a time zone; dates without an offset are read in that zone.',
    'Copy the format you need. Put one value per line to convert a whole list.',
  ],
  features: ['Seconds, milliseconds, micro- and nanoseconds', 'Every time zone', 'ISO 8601 and RFC 2822', 'Live current time'],
}
const MORSE_GUIDE = {
  steps: [
    'Type text to turn into Morse code, or paste dots and dashes to read them; the direction is detected for you.',
    'Copy or download the result.',
    'Choose a speed and tone and press “Make sound” to hear the code, or save it as a WAV file.',
  ],
  features: ['Letters, digits and punctuation', 'Plays the code as sound', 'WAV download', 'Nothing is sent to a server'],
}
const JWT_GENERATOR_GUIDE = {
  steps: [
    'Write the payload as a JSON object, or press “Try an example”.',
    'Choose an algorithm and enter a secret (HS256) or paste a private key (RS256, PS256, ES256).',
    'Copy the signed token; the issued-at and expiry times are added for you.',
  ],
  features: ['HS, RS, PS and ES algorithms', 'Signed with your browser’s Web Crypto', 'Keys never leave your device', 'Free, no sign-up required'],
}

const base64Keywords = ['base64', 'b64', 'encode', 'decode', 'data uri', 'atob', 'btoa']
const numberKeywords = ['text to', 'to text', 'converter', 'translator', 'encode', 'decode', 'utf-8']
const urlKeywords = ['percent encoding', 'url encode', 'url decode', 'urlencode', 'encodeuricomponent', 'query string', 'uri']
const entityKeywords = ['html entities', 'html escape', 'html unescape', 'character references', '&amp;', 'nbsp']
const unicodeKeywords = ['unicode', 'utf-8', 'utf-16', 'code point', 'character code']

export default [
  // ── Regular expressions ─────────────────────────────────────────────────
  {
    id: 'regex-tester', name: 'Regex Tester', icon: Regex, kind: 'text', guide: REGEX_TESTER_GUIDE,
    desc: 'Test a regular expression on your text with live highlighting, capture groups and replacement',
    keywords: ['regex', 'regexp', 'regular expression', 'regex tester', 'regex checker', 'test regex', 'javascript regex', 'regex debugger'],
    load: regexTesterTool,
  },
  {
    id: 'regex-pattern-library', name: 'Regex Pattern Library', icon: LibraryBig, kind: 'text', guide: REGEX_LIBRARY_GUIDE,
    desc: 'Copy tested regular expressions for emails, URLs, IP addresses, dates, postcodes and more',
    keywords: ['regex patterns', 'common regex', 'regex examples', 'email regex', 'url regex', 'ip regex', 'date regex', 'regex cheat sheet'],
    load: regexLibraryTool,
  },
  {
    id: 'regex-splitter', name: 'Regex Splitter', icon: Split, kind: 'text',
    desc: 'Split text into pieces wherever a regular expression matches',
    keywords: ['split text', 'regex split', 'split by regex', 'explode string', 'delimiter', 'tokenize'],
    load: text(regexSpecs, 'regexSplitter'),
  },
  {
    id: 'regex-match-extractor', name: 'Regex Match Extractor', icon: TextSearch, kind: 'text',
    desc: 'Pull every match of a regular expression, or one capture group, out of a text',
    keywords: ['regex extract', 'extract matches', 'capture group', 'grep', 'find all matches', 'regex to csv'],
    load: text(regexSpecs, 'regexMatchExtractor'),
  },
  {
    id: 'regex-escape', name: 'Regex Escape', icon: Brackets, kind: 'text',
    desc: 'Escape . * ? ( ) and other special characters so a regex matches text literally',
    keywords: ['escape regex', 'regex quote', 'preg_quote', 're.escape', 'literal regex', 'escape special characters'],
    load: text(regexSpecs, 'regexEscape'),
  },

  // ── URLs ────────────────────────────────────────────────────────────────
  {
    id: 'url-encoder', name: 'URL Encoder / Decoder', icon: Globe, kind: 'text',
    desc: 'Percent-encode text for URLs, query strings and forms, or decode it back',
    keywords: [...urlKeywords, 'encodeuri', 'form encoding', '%20'],
    load: text(urlSpecs, 'urlCodec'),
  },
  {
    id: 'url-decoder', name: 'URL Decoder', icon: Unlink, kind: 'text',
    desc: 'Turn %20-style codes back into readable text and list a link’s query parameters',
    keywords: [...urlKeywords, 'decodeuricomponent', 'unescape url', 'query parameters'],
    load: text(urlSpecs, 'urlDecoder'),
  },
  {
    id: 'slug-generator', name: 'URL Slug Generator', icon: Link2, kind: 'text',
    desc: 'Turn titles into clean, lowercase URL slugs such as my-first-post',
    keywords: ['slug', 'slugify', 'permalink', 'seo url', 'url friendly', 'clean url', 'transliterate'],
    load: text(urlSpecs, 'slugGenerator'),
  },

  // ── HTML entities ───────────────────────────────────────────────────────
  {
    id: 'html-entity-encoder', name: 'HTML Entity Encoder / Decoder', icon: Ampersand, kind: 'text',
    desc: 'Escape & < > and quotes as HTML entities, or decode entities back into text',
    keywords: [...entityKeywords, 'html encode', 'escape html', '&lt;', 'special characters'],
    load: text(entitySpecs, 'htmlEntityCodec'),
  },
  {
    id: 'html-entity-decoder', name: 'HTML Entity Decoder', icon: ReplaceAll, kind: 'text',
    desc: 'Turn &amp;, &eacute;, &#233; and every other HTML entity back into plain characters',
    keywords: [...entityKeywords, 'html decode', 'decode entities', 'unescape html'],
    load: text(entitySpecs, 'htmlEntityDecoder'),
  },

  // ── Time ────────────────────────────────────────────────────────────────
  {
    id: 'unix-timestamp-converter', name: 'Unix Timestamp Converter', icon: CalendarClock, kind: 'calc', guide: TIMESTAMP_GUIDE,
    desc: 'Turn Unix timestamps into dates and dates into timestamps, in seconds or milliseconds and any time zone',
    keywords: ['timestamp', 'unix time', 'epoch', 'epoch converter', 'date to timestamp', 'timestamp to date', 'milliseconds', 'iso 8601', 'time zone'],
    load: timestampTool,
  },

  // ── IDs and tokens ──────────────────────────────────────────────────────
  {
    id: 'uuid-generator', name: 'UUID Generator', icon: Fingerprint, kind: 'generator',
    desc: 'Create random (v4), time-ordered (v7) or name-based (v5) UUIDs, one or a thousand at a time',
    keywords: ['uuid', 'guid', 'uuid v4', 'uuid v7', 'uuid v5', 'unique id', 'random id', 'generate guid'],
    load: text(idSpecs, 'uuidGenerator'),
  },
  {
    id: 'nanoid-generator', name: 'Nano ID Generator', icon: Dices, kind: 'generator',
    desc: 'Create short, URL-safe random IDs with your own length and characters',
    keywords: ['nanoid', 'nano id', 'short id', 'random string', 'unique id', 'url safe id', 'random id'],
    load: text(idSpecs, 'nanoidGenerator'),
  },
  {
    id: 'jwt-decoder', name: 'JWT Decoder', icon: KeyRound, kind: 'text', guide: JWT_DECODER_GUIDE,
    desc: 'Read the header and claims of a JSON Web Token and see when it expires, without verifying it',
    keywords: ['jwt', 'json web token', 'decode jwt', 'token inspector', 'bearer token', 'jwt claims', 'id token', 'access token'],
    load: text(jwtSpecs, 'jwtDecoder'),
  },
  {
    id: 'jwt-generator', name: 'JWT Generator', icon: Stamp, kind: 'text', guide: JWT_GENERATOR_GUIDE,
    desc: 'Sign a JSON Web Token with HS256, RS256, PS256 or ES256 in your browser',
    keywords: ['jwt', 'json web token', 'create jwt', 'sign jwt', 'jwt signer', 'hs256', 'rs256', 'es256', 'test token'],
    load: text(jwtSpecs, 'jwtGenerator'),
  },

  // ── Ciphers ─────────────────────────────────────────────────────────────
  {
    id: 'rot13', name: 'ROT13 Encoder / Decoder', icon: RotateCw, kind: 'text',
    desc: 'Hide spoilers and puzzle answers with ROT13, ROT47 or a Caesar shift, and reveal them again',
    keywords: ['rot13', 'rot47', 'rot5', 'rot18', 'caesar cipher', 'caesar shift', 'spoiler', 'letter shift'],
    load: text(cipherSpecs, 'rot13Spec'),
  },
  {
    id: 'morse-code-translator', name: 'Morse Code Translator', icon: Radio, kind: 'text', guide: MORSE_GUIDE,
    desc: 'Translate text to Morse code and back, then play it as sound or save it as audio',
    keywords: ['morse code', 'morse translator', 'morse to text', 'text to morse', 'sos', 'dots and dashes', 'morse audio', 'cw'],
    load: morseTool,
  },

  // ── Unicode ─────────────────────────────────────────────────────────────
  {
    id: 'unicode-converter', name: 'Unicode Escape Converter', icon: Languages, kind: 'text',
    desc: 'Turn text into \\u00E9, \\u{1F600} or &#xE9; escapes for code, or decode escapes back into text',
    keywords: [...unicodeKeywords, 'unicode converter', 'unicode escape', 'unescape', 'text to unicode', 'unicode to text', 'json escape'],
    load: text(unicodeSpecs, 'unicodeConverter'),
  },
  {
    id: 'code-point-converter', name: 'Unicode Code Point Converter', icon: Omega, kind: 'text',
    desc: 'List the code point of every character (U+00E9, 233) or turn code points back into text',
    keywords: [...unicodeKeywords, 'u+', 'codepoint', 'char code', 'code point to character', 'character to code point'],
    load: text(unicodeSpecs, 'codePointConverter'),
  },
  {
    id: 'unicode-inspector', name: 'Unicode Character Inspector', icon: Microscope, kind: 'stats',
    desc: 'See every character in a text, including invisible ones, look-alike letters and their encodings',
    keywords: [...unicodeKeywords, 'invisible characters', 'zero width space', 'homoglyph', 'character info', 'what character is this'],
    load: text(unicodeSpecs, 'unicodeInspector'),
  },

  // ── Base64 and Base32 ───────────────────────────────────────────────────
  {
    id: 'base64-encoder', name: 'Base64 Encoder / Decoder', icon: FileCode2, kind: 'text',
    desc: 'Encode text to Base64 or decode it back, with URL-safe and UTF-16 options',
    keywords: [...base64Keywords, 'base64 encode', 'url safe base64', 'base64url', 'powershell encodedcommand'],
    load: text(byteSpecs, 'base64Codec'),
  },
  {
    id: 'base64-decoder', name: 'Base64 Decoder', icon: ScanText, kind: 'text',
    desc: 'Turn Base64 or a data: URI back into readable text',
    keywords: [...base64Keywords, 'base64 decode', 'base64 to text', 'decode base64 string'],
    load: text(byteSpecs, 'base64Decoder'),
  },
  {
    id: 'base32-encoder', name: 'Base32 Encoder / Decoder', icon: SquareAsterisk, kind: 'text',
    desc: 'Encode text to Base32 or decode it, in the RFC 4648, extended hex or Crockford alphabet',
    keywords: ['base32', 'base 32', 'rfc 4648', 'crockford', 'base32hex', 'totp secret', 'encode', 'decode'],
    load: text(byteSpecs, 'base32Codec'),
  },

  // ── Numbers ─────────────────────────────────────────────────────────────
  {
    id: 'number-base-converter', name: 'Number Base Converter', icon: Calculator, kind: 'calc',
    desc: 'Convert numbers of any size between decimal, hex, binary, octal and any base from 2 to 36',
    keywords: ['base converter', 'radix', 'decimal to binary', 'binary to decimal', 'hex to decimal', 'decimal to hex', 'octal to decimal', 'twos complement', 'base 36'],
    load: bindSpec('calc', numberBaseSpecs, 'numberBaseConverter'),
  },

  // ── Text as numbers ─────────────────────────────────────────────────────
  {
    id: 'hex-encoder', name: 'Hex Encoder', icon: Hexagon, kind: 'text',
    desc: 'Turn text into hexadecimal bytes, with 0x, \\x or % prefixes',
    keywords: [...numberKeywords, 'text to hex', 'hex encode', 'hexadecimal', 'string to hex', 'ascii to hex'],
    load: text(byteSpecs, 'hexEncoder'),
  },
  {
    id: 'hex-decoder', name: 'Hex Decoder', icon: SquareCode, kind: 'text',
    desc: 'Turn hexadecimal bytes such as 48 65 6C 6C 6F back into text',
    keywords: [...numberKeywords, 'hex to text', 'hex decode', 'hex to string', 'hex to ascii'],
    load: text(byteSpecs, 'hexDecoder'),
  },
  {
    id: 'binary-converter', name: 'Text to Binary Converter', icon: Binary, kind: 'text',
    desc: 'Turn text into 0s and 1s, or binary code back into text',
    keywords: [...numberKeywords, 'binary translator', 'binary to text', 'binary code', 'text to binary', 'ones and zeros'],
    load: text(byteSpecs, 'binaryConverter'),
  },
  {
    id: 'octal-converter', name: 'Text to Octal Converter', icon: FileDigit, kind: 'text',
    desc: 'Turn text into octal byte values, or octal back into text',
    keywords: [...numberKeywords, 'octal', 'base 8', 'octal to text', 'text to octal', 'octal escape'],
    load: text(byteSpecs, 'octalConverter'),
  },
  {
    id: 'ascii-converter', name: 'ASCII Code Converter', icon: Type, kind: 'text',
    desc: 'See the ASCII (decimal) code of every character, or turn codes back into text',
    keywords: [...numberKeywords, 'ascii', 'ascii codes', 'char codes', 'character codes', 'ascii to text', 'text to ascii', 'decimal'],
    load: text(byteSpecs, 'asciiConverter'),
  },
]
