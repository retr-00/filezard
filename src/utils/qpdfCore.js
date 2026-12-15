// PDF password protection and unlocking on top of qpdf compiled to WebAssembly.
//
// This file has no browser-only imports so the same logic can be exercised
// from Node. `qpdf.js` wires it to the bundled wasm file.

// The PDF 2.0 security handler (AES-256) only uses the first 127 bytes of a
// password. qpdf does not reject longer ones and the result cannot be opened
// by any reader, so they have to be refused before encrypting.
export const MAX_PASSWORD_BYTES = 127

const IN = '/input.pdf'
const OUT = '/output.pdf'
const CURRENT_PW = '/current.pw'
const NEW_PW = '/new.pw'

export class PdfPasswordError extends Error {
  /** @param {'required' | 'incorrect'} reason */
  constructor(reason) {
    super(reason === 'required' ? 'This PDF needs a password to open.' : 'Incorrect password.')
    this.name = 'PdfPasswordError'
    this.reason = reason
  }
}

export class PdfNotEncryptedError extends Error {
  constructor() {
    super('This PDF is not password-protected.')
    this.name = 'PdfNotEncryptedError'
  }
}

export class PdfProcessingError extends Error {
  constructor(message) {
    super(message)
    this.name = 'PdfProcessingError'
  }
}

/**
 * Explains why a string cannot be used as a new PDF password.
 * @param {string} password
 * @returns {string | null} A message for the user, or null if it is usable.
 */
export function passwordProblem(password) {
  if (!password) return 'Please enter a password.'
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(password)) return 'Passwords cannot contain line breaks or other control characters.'
  // PDF readers are meant to normalise an AES-256 password (SASLprep) before
  // using it, and qpdf does not. A password that normalisation would change
  // opens in some readers and not in others, so it is refused up front.
  if (saslprepForm(password) !== password) {
    return 'That password contains a character PDF readers handle inconsistently (for example a non-breaking space, a superscript, an ellipsis or a full-width letter). Please replace it.'
  }
  const bytes = new TextEncoder().encode(password).length
  if (bytes > MAX_PASSWORD_BYTES) {
    return `That password is too long. PDF passwords can be at most ${MAX_PASSWORD_BYTES} bytes; this one is ${bytes}.`
  }
  return null
}

// RFC 3454 tables used by SASLprep: characters mapped to nothing (B.1) and
// non-ASCII spaces mapped to a plain space (C.1.2), followed by NFKC.
const MAPPED_TO_NOTHING = /[\u00ad\u034f\u1806\u180b-\u180d\u200b-\u200d\u2060\ufe00-\ufe0f\ufeff]/g
const NON_ASCII_SPACE = /[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/g

function saslprepForm(password) {
  return password.replace(MAPPED_TO_NOTHING, '').replace(NON_ASCII_SPACE, ' ').normalize('NFKC')
}

// PDFDocEncoding code points 0x80-0xA0 that differ from Latin-1. Passwords of
// RC4 and AES-128 files are stored in this encoding rather than UTF-8.
const PDF_DOC_ENCODING = {
  0x2022: 0x80, 0x2020: 0x81, 0x2021: 0x82, 0x2026: 0x83, 0x2014: 0x84, 0x2013: 0x85, 0x0192: 0x86,
  0x2044: 0x87, 0x2039: 0x88, 0x203a: 0x89, 0x2212: 0x8a, 0x2030: 0x8b, 0x201e: 0x8c, 0x201c: 0x8d,
  0x201d: 0x8e, 0x2018: 0x8f, 0x2019: 0x90, 0x201a: 0x91, 0x2122: 0x92, 0xfb01: 0x93, 0xfb02: 0x94,
  0x0141: 0x95, 0x0152: 0x96, 0x0160: 0x97, 0x0178: 0x98, 0x017d: 0x99, 0x0131: 0x9a, 0x0142: 0x9b,
  0x0153: 0x9c, 0x0161: 0x9d, 0x017e: 0x9e, 0x20ac: 0xa0,
}

function toPdfDocEncoding(password) {
  const bytes = []
  for (const char of password) {
    const code = char.codePointAt(0)
    if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa1 && code <= 0xff)) bytes.push(code)
    else if (PDF_DOC_ENCODING[code]) bytes.push(PDF_DOC_ENCODING[code])
    else return null
  }
  return Uint8Array.from(bytes)
}

// The byte forms a typed password may have been stored in, most likely first.
// Native qpdf tries these itself; the WebAssembly build does not.
function existingPasswordCandidates(password) {
  const encoder = new TextEncoder()
  const candidates = [encoder.encode(password)]
  const prepped = saslprepForm(password)
  if (prepped !== password) candidates.push(encoder.encode(prepped))
  // eslint-disable-next-line no-control-regex
  if (/[^\u0000-\u007f]/.test(password)) {
    const legacy = toPdfDocEncoding(password)
    if (legacy) candidates.push(legacy)
  }
  return candidates
}

function isOk(result) {
  // 0 = success, 3 = success with warnings.
  return result.code === 0 || result.code === 3
}

function isPasswordFailure(result) {
  return /invalid password/i.test(result.output)
}

// qpdf prefixes recoverable problems with "WARNING:"; anything else it prints
// while failing is the fatal error, as "<program>: <file>: <message>".
function fatalMessage(result) {
  const line = result.output
    .split('\n')
    .map(l => l.trim())
    .find(l => l && !l.startsWith('WARNING:'))
  if (!line) return ''
  return line.replace(/^[^:]*:\s*/, '').replace(/^\/(input|output)\.pdf:\s*/, '')
}

// This build of qpdf does not repair damaged files the way the desktop tool
// does, so a structural error is final. Say what the user can do about it.
function failure(result) {
  if (/can't find PDF header/i.test(result.output)) return new PdfProcessingError('This file is not a PDF.')
  return new PdfProcessingError('This PDF appears to be damaged. Open it in a PDF viewer, save or print it as a new PDF, and try that file.')
}

/**
 * @param {() => Promise<(options: object) => Promise<any>>} loadModule
 *   Resolves to the qpdf factory with `locateFile` already applied.
 */
export function makeQpdf(loadModule) {
  // A fresh instance per job: a failed run cannot poison the next one, and the
  // wasm heap (which holds the input and output) is released afterwards.
  async function withSession(job) {
    const captured = []
    const sink = code => { if (code !== null && code !== undefined) captured.push(code & 0xff) }
    let qpdf
    try {
      const createModule = await loadModule()
      qpdf = await createModule({
        // Route qpdf's stdout/stderr to us instead of the console.
        preRun: [module => module.FS.init(() => null, sink, sink)],
      })
    } catch (cause) {
      const error = new PdfProcessingError('The PDF engine could not be loaded. Check your connection or reload the page, then try again.')
      error.cause = cause
      throw error
    }

    const session = {
      write: (path, data) => qpdf.FS.writeFile(path, data),
      read: path => qpdf.FS.readFile(path),
      run(args) {
        captured.length = 0
        let code
        try {
          code = qpdf.callMain(args)
        } catch (e) {
          code = typeof e?.status === 'number' ? e.status : 2
          if (typeof e?.status !== 'number') {
            throw new PdfProcessingError('The PDF engine stopped unexpectedly. The file may be too large for this device.')
          }
        }
        return { code, output: new TextDecoder().decode(Uint8Array.from(captured)) }
      },
    }
    return job(session)
  }

  function passwordArgs(session, path, password) {
    if (password === undefined || password === null) return []
    session.write(path, password)
    return [`--password-file=${path}`]
  }

  // Runs a command against a file the user supplied a password for, trying
  // each byte form that password may have been stored in.
  function runWithPassword(session, password, buildArgs) {
    if (password === undefined || password === null) return session.run(buildArgs([]))
    // qpdf reads the password file up to the first line break.
    if (/[\r\n]/.test(password)) throw new PdfPasswordError('incorrect')
    let result
    for (const candidate of existingPasswordCandidates(password)) {
      result = session.run(buildArgs(passwordArgs(session, CURRENT_PW, candidate)))
      if (!isPasswordFailure(result)) break
    }
    return result
  }

  // Reports how a file on the virtual disk is protected, given an optional password.
  function inspect(session, path, password, pwPath = CURRENT_PW) {
    const result = session.run([...passwordArgs(session, pwPath, password), '--requires-password', path])
    if (result.code === 3) return { encrypted: true, opens: true }
    if (result.code === 0 || isPasswordFailure(result)) return { encrypted: true, opens: false }
    if (result.code === 2 && !fatalMessage(result)) return { encrypted: false, opens: true }
    throw failure(result)
  }

  /**
   * Reports whether a PDF is encrypted and whether it needs a password to open.
   * @param {Uint8Array} bytes
   * @returns {Promise<{ encrypted: boolean, needsPassword: boolean }>}
   */
  async function inspectPdf(bytes) {
    return withSession(session => {
      session.write(IN, bytes)
      const state = inspect(session, IN)
      return { encrypted: state.encrypted, needsPassword: state.encrypted && !state.opens }
    })
  }

  /**
   * Encrypts a PDF with AES-256.
   * @param {Uint8Array} bytes
   * @param {object} options
   * @param {string} options.userPassword Password needed to open the file.
   * @param {string} [options.ownerPassword] Password that lifts the restrictions. Defaults to the user password.
   * @param {string} [options.currentPassword] Password of the input, if it is already encrypted.
   * @param {boolean} [options.allowPrinting]
   * @param {boolean} [options.allowCopying]
   * @param {boolean} [options.allowEditing]
   * @returns {Promise<Uint8Array>}
   */
  async function encryptPdf(bytes, options) {
    const {
      userPassword,
      ownerPassword = userPassword,
      currentPassword,
      allowPrinting = true,
      allowCopying = true,
      allowEditing = true,
    } = options
    const problem = passwordProblem(userPassword) || passwordProblem(ownerPassword)
    if (problem) throw new PdfProcessingError(problem)

    return withSession(session => {
      session.write(IN, bytes)
      const options = ['--encrypt', `--user-password=${userPassword}`, `--owner-password=${ownerPassword}`, '--bits=256']
      if (!allowPrinting) options.push('--print=none')
      if (!allowCopying) options.push('--extract=n')
      if (!allowEditing) options.push('--modify=none')

      const result = runWithPassword(session, currentPassword, pw => [...pw, IN, ...options, '--', OUT])
      if (isPasswordFailure(result)) throw new PdfPasswordError(currentPassword ? 'incorrect' : 'required')
      if (!isOk(result)) throw failure(result)

      // Never hand back a file that was not checked: it must refuse to open
      // without the password and open with it.
      const locked = inspect(session, OUT)
      const unlocked = inspect(session, OUT, userPassword, NEW_PW)
      if (!locked.encrypted || locked.opens || !unlocked.opens) {
        throw new PdfProcessingError('The encrypted file failed verification, so nothing was saved. Try a different password.')
      }
      return session.read(OUT)
    })
  }

  /**
   * Removes encryption from a PDF.
   * @param {Uint8Array} bytes
   * @param {string} [password] Needed only if the file does not open without one.
   * @returns {Promise<Uint8Array>}
   */
  async function decryptPdf(bytes, password) {
    return withSession(session => {
      session.write(IN, bytes)
      if (!inspect(session, IN).encrypted) throw new PdfNotEncryptedError()

      const supplied = password ? password : undefined
      const result = runWithPassword(session, supplied, pw => [...pw, '--decrypt', IN, OUT])
      if (isPasswordFailure(result)) throw new PdfPasswordError(supplied ? 'incorrect' : 'required')
      if (!isOk(result)) throw failure(result)

      if (inspect(session, OUT).encrypted) {
        throw new PdfProcessingError('The unlocked file failed verification, so nothing was saved.')
      }
      return session.read(OUT)
    })
  }

  return { inspectPdf, encryptPdf, decryptPdf }
}
