// Registry entries for the "security" group. See ../index.js and docs/adding-tools.md.
import {
  KeyRound, Key, KeySquare, FileKey2, SquareTerminal, RectangleEllipsis, BookKey, Asterisk, Binary, Regex,
  TimerReset, Lock, LockOpen, FileLock2, UnlockKeyhole, FileCheck2, ScanEye, ImageOff,
} from 'lucide-react'
import { bindSpec } from '../bind.js'

// Spec modules, loaded on first use.
const generatorSpecs = () => import('../../specs/security/generators.js')
const passphraseSpecs = () => import('../../specs/security/passphrase.js')
const sha256Specs = () => import('../../specs/security/sha256.js')
const exifSpecs = () => import('../../specs/security/exif.js')
const metadataSpecs = () => import('../../specs/security/metadata.js')

// Bespoke components (their logic is in src/specs/security/).
const totpTool = () => import('../../tools/security/TotpTool.jsx')
const keyTool = () => import('../../tools/security/KeyPairTool.jsx')
const textCryptoTool = () => import('../../tools/security/TextCryptoTool.jsx')
const fileCryptoTool = () => import('../../tools/security/FileCryptoTool.jsx')

const passwordKeywords = ['strong password', 'random password', 'secure password']
const keyKeywords = ['public key', 'private key', 'key pair', 'web crypto']
const cryptoKeywords = ['aes', 'aes-256', 'password protect', 'encryption', 'decryption']

// How-to copy for pages where the default for their kind would be wrong.
const TOTP_GUIDE = {
  steps: [
    'Paste the secret key or otpauth link a service gave you, or create a new secret to test with.',
    'Read the current code. A new one appears every 30 seconds, with a countdown.',
    'Check a code from your app or server, or show a QR code to add the secret to an authenticator app.',
  ],
  features: ['RFC 6238 time-based codes', 'SHA-1, SHA-256 and SHA-512', 'otpauth links and QR codes', 'Secret never leaves your device'],
}
const ENCRYPT_TEXT_GUIDE = {
  steps: [
    'Type or paste the text you want to protect.',
    'Choose a strong password and type it twice.',
    'Copy or download the encrypted text and send it. Share the password another way.',
  ],
  features: ['AES-256-GCM encryption', '600,000-round password hashing', 'Detects any change', 'Nothing is sent to a server'],
}
const DECRYPT_TEXT_GUIDE = {
  steps: [
    'Paste the encrypted text, including the BEGIN and END lines if it has them.',
    'Enter the password it was encrypted with.',
    'Read, copy or download the original text.',
  ],
  features: ['AES-256-GCM decryption', 'Checks the text was not changed', 'Line breaks in pasted text are fine', 'Nothing is sent to a server'],
}
const ENCRYPT_FILE_GUIDE = {
  steps: [
    'Add the file you want to protect by dragging it into the area above or clicking to browse.',
    'Choose a strong password and type it twice.',
    'Save the encrypted .fzenc file. Share the password another way than the file.',
  ],
  features: ['AES-256-GCM encryption', 'Any file type', 'Tamper detection', 'Files never leave your device'],
}
const DECRYPT_FILE_GUIDE = {
  steps: [
    'Add the encrypted .fzenc file.',
    'Enter the password it was encrypted with.',
    'Save the original file, checked for any change.',
  ],
  features: ['AES-256-GCM decryption', 'Works even if the file was renamed', 'Refuses changed or cut-off files', 'Files never leave your device'],
}
const CHECKSUM_GUIDE = {
  steps: [
    'Add one or more files by dragging them into the area above or clicking to browse.',
    'Read each SHA-256 checksum, or copy them all in sha256sum format.',
    'To check a download, paste the checksum published by its website and see whether it matches.',
  ],
  features: ['Files never leave your device', 'Any file size', 'Checks against a published checksum', 'sha256sum-compatible list'],
}
const VIEWER_GUIDE = {
  steps: [
    'Add a photo by dragging it into the area above or clicking to browse.',
    'Read the summary: format, size, camera, settings, date and any GPS location.',
    'Scroll the table for every tag, or copy all of them as JSON.',
  ],
  features: ['EXIF, GPS, XMP and IPTC', 'JPEG, PNG, WebP, HEIC and more', 'Shows hidden location data', 'Photos never leave your device'],
}

export default [
  // ── Passwords and PINs ──────────────────────────────────────────────────
  {
    id: 'password-generator', name: 'Password Generator', icon: RectangleEllipsis, kind: 'generator',
    desc: 'Create strong random passwords with the length and characters you choose',
    keywords: [...passwordKeywords, 'password maker', 'password creator', 'generate password', 'random characters'],
    load: bindSpec('text', generatorSpecs, 'passwordGenerator'),
  },
  {
    id: 'passphrase-generator', name: 'Passphrase Generator', icon: BookKey, kind: 'generator',
    desc: 'Make strong, memorable passphrases from random everyday words',
    keywords: [...passwordKeywords, 'passphrase', 'diceware', 'random words', 'memorable password', 'word password'],
    load: bindSpec('text', passphraseSpecs, 'passphraseGenerator'),
  },
  {
    id: 'pin-generator', name: 'PIN Generator', icon: Asterisk, kind: 'generator',
    desc: 'Make random PIN codes that skip easy guesses like 1234, 1111 and birth years',
    keywords: ['random pin', 'pin code', 'pin number', '4 digit pin', '6 digit pin', 'random number code'],
    load: bindSpec('text', generatorSpecs, 'pinGenerator'),
  },
  {
    id: 'totp-generator', name: '2FA Code Generator (TOTP)', icon: TimerReset, kind: 'live', guide: TOTP_GUIDE,
    desc: 'Get the current two-factor code for a secret key or otpauth link, or make a new secret',
    keywords: ['2fa', 'totp', 'two factor', 'authenticator', 'one-time password', 'otp', 'google authenticator', 'mfa code', 'otpauth'],
    load: totpTool,
  },

  // ── Random values and keys ──────────────────────────────────────────────
  {
    id: 'random-string-generator', name: 'Random String Generator', icon: Regex, kind: 'generator',
    desc: 'Generate random strings of letters, digits, symbols or your own characters',
    keywords: ['random string', 'random text', 'random characters', 'random id', 'token generator', 'alphanumeric'],
    load: bindSpec('text', generatorSpecs, 'randomString'),
  },
  {
    id: 'random-hex-generator', name: 'Random Hex Generator', icon: Binary, kind: 'generator',
    desc: 'Generate random hexadecimal strings of any length, with or without 0x',
    keywords: ['random hex', 'hex string', 'hexadecimal', 'random bytes', 'hex token', 'nonce'],
    load: bindSpec('text', generatorSpecs, 'randomHex'),
  },
  {
    id: 'secret-key-generator', name: 'Secret Key Generator', icon: KeyRound, kind: 'generator',
    desc: 'Make random secret keys for JWT signing, API tokens, sessions and encryption',
    keywords: ['secret key', 'api key', 'jwt secret', 'hs256 secret', 'session secret', 'encryption key', 'random key', 'app secret'],
    load: bindSpec('text', generatorSpecs, 'secretKey'),
  },
  {
    id: 'random-base64-key', name: 'Random Base64 Key Generator', icon: Key, kind: 'generator',
    desc: 'Generate random keys of any size encoded as Base64 or URL-safe Base64',
    keywords: ['base64 key', 'random base64', 'base64url', 'random bytes base64', 'secret key base64'],
    load: bindSpec('text', generatorSpecs, 'randomBase64Key'),
  },
  {
    id: 'key-pair-generator', name: 'Key Pair Generator', icon: KeySquare, kind: 'generator', props: { variant: 'keyPair' },
    desc: 'Generate Ed25519, ECDSA or RSA key pairs as PEM, JWK or OpenSSH files',
    keywords: [...keyKeywords, 'ecdsa', 'ed25519', 'es256', 'jwk generator', 'pem key', 'pkcs8', 'jwt keys'],
    load: keyTool,
  },
  {
    id: 'ssh-key-generator', name: 'SSH Key Generator', icon: SquareTerminal, kind: 'generator', props: { variant: 'ssh' },
    desc: 'Make an Ed25519, RSA or ECDSA SSH key pair for servers, GitHub and GitLab',
    keywords: [...keyKeywords, 'ssh key', 'ssh-keygen', 'id_ed25519', 'id_rsa', 'authorized_keys', 'openssh', 'github ssh key'],
    load: keyTool,
  },
  {
    id: 'rsa-key-generator', name: 'RSA Key Generator', icon: FileKey2, kind: 'generator', props: { variant: 'rsa' },
    desc: 'Generate 2048, 3072 or 4096-bit RSA key pairs as PEM (PKCS#8 or PKCS#1), JWK or OpenSSH',
    keywords: [...keyKeywords, 'rsa key', 'rsa 2048', 'rsa 4096', 'pkcs1', 'rsa private key', 'pem'],
    load: keyTool,
  },

  // ── Encryption ──────────────────────────────────────────────────────────
  {
    id: 'encrypt-text', name: 'Encrypt Text', icon: Lock, kind: 'text', props: { mode: 'encrypt' }, guide: ENCRYPT_TEXT_GUIDE,
    desc: 'Lock a message with a password using AES-256 so only people with the password can read it',
    keywords: [...cryptoKeywords, 'encrypt message', 'secret message', 'password protect text', 'cipher text'],
    load: textCryptoTool,
  },
  {
    id: 'decrypt-text', name: 'Decrypt Text', icon: LockOpen, kind: 'text', props: { mode: 'decrypt' }, guide: DECRYPT_TEXT_GUIDE,
    desc: 'Unlock text made with Encrypt Text using its password',
    keywords: [...cryptoKeywords, 'decrypt message', 'unlock text', 'read encrypted text'],
    load: textCryptoTool,
  },
  {
    id: 'encrypt-file', name: 'Encrypt File', icon: FileLock2, kind: 'file', props: { mode: 'encrypt' }, guide: ENCRYPT_FILE_GUIDE,
    desc: 'Password-protect any file with AES-256 encryption before you send or store it',
    keywords: [...cryptoKeywords, 'encrypt file', 'password protect file', 'lock file', 'secure file'],
    load: fileCryptoTool,
  },
  {
    id: 'decrypt-file', name: 'Decrypt File', icon: UnlockKeyhole, kind: 'file', props: { mode: 'decrypt' }, guide: DECRYPT_FILE_GUIDE,
    desc: 'Open a file made with Encrypt File using its password',
    keywords: [...cryptoKeywords, 'decrypt file', 'unlock file', 'open encrypted file', 'fzenc'],
    load: fileCryptoTool,
  },

  // ── Files and photos ────────────────────────────────────────────────────
  {
    id: 'file-sha256', name: 'SHA-256 File Checksum', icon: FileCheck2, kind: 'file', guide: CHECKSUM_GUIDE,
    desc: 'Get the SHA-256 checksum of any file and check a download against a published one',
    keywords: ['sha256', 'sha-256', 'checksum', 'file hash', 'verify download', 'sha256sum', 'integrity check', 'hash file'],
    load: bindSpec('file', sha256Specs, 'fileSha256'),
  },
  {
    id: 'exif-viewer', name: 'EXIF Viewer', icon: ScanEye, kind: 'file', guide: VIEWER_GUIDE,
    desc: 'See a photo’s hidden details: camera, settings, date, GPS location and every metadata tag',
    keywords: ['exif', 'image metadata', 'photo metadata', 'exif data', 'gps location photo', 'camera info', 'xmp', 'iptc', 'image info'],
    load: bindSpec('file', exifSpecs, 'exifViewer'),
  },
  {
    id: 'exif-remover', name: 'EXIF Remover', icon: ImageOff, kind: 'file',
    desc: 'Strip GPS location, camera details and other metadata from JPEG, PNG and WebP photos without re-encoding',
    keywords: ['remove exif', 'remove metadata', 'strip metadata', 'remove gps from photo', 'delete exif', 'image metadata remover', 'privacy photo'],
    load: bindSpec('file', metadataSpecs, 'exifRemover'),
  },
]
