// The two engines the pdf-convert specs use, behind seams so Node tests can supply their own:
//   pdf.js  (reading text and drawing pages): in the browser the app's own loader in
//           src/utils/pdfUtils.js, which points pdf.js at the bundled worker.
//   qpdf    (removing encryption before a file is inspected): src/utils/qpdf.js.
// Both are imported lazily, so this module (and every spec that uses it) loads in Node.

let pdfjsLoader = () => import('../../utils/pdfUtils.js').then(m => m.getPdfjs())
// Where the app's pdf.js finds the CMaps and standard fonts the site ships (pdfjsAssetParams).
let pdfjsParams = () => import('../../utils/pdfUtils.js').then(m => m.pdfjsAssetParams())
let decryptor = (bytes, password) => import('../../utils/qpdf.js').then(m => m.decryptPdf(bytes, password))

/**
 * Replaces the engines (tests only).
 *   pdfjs()                    resolves to the pdf.js module (which then keeps its own defaults
 *                              for CMaps and standard fonts)
 *   decrypt(bytes, password?)  resolves to the decrypted bytes, or throws an error
 *                              named 'PdfPasswordError' when a password is needed
 */
export function setEngines({ pdfjs, decrypt } = {}) {
  if (pdfjs) {
    pdfjsLoader = pdfjs
    pdfjsParams = async () => ({})
  }
  if (decrypt) decryptor = decrypt
}

export const loadPdfjs = () => pdfjsLoader()

export const decryptBytes = (bytes, password) => decryptor(bytes, password)

/** An error whose message can be shown to the user as it is. */
export class PdfReadError extends Error {
  /** @param {'password' | 'wrong-password' | 'invalid' | 'other'} reason */
  constructor(message, reason = 'other') {
    super(message)
    this.name = 'PdfReadError'
    this.reason = reason
  }
}

export const NEEDS_PASSWORD_MESSAGE = 'This PDF needs a password to open. Unlock it first with the Unlock PDF tool (you need its password), then try the unlocked copy.'

/** Turns a pdf.js loading error into one with a plain message. */
export function friendlyPdfjsError(error, { password } = {}) {
  const name = error?.name || ''
  if (name === 'PasswordException') {
    // pdf.js: code 1 = a password is needed, 2 = the password given is wrong.
    if (error.code === 2 || password) return new PdfReadError('That password is not correct for this PDF.', 'wrong-password')
    return new PdfReadError('This PDF needs a password to open.', 'password')
  }
  if (name === 'InvalidPDFException' || name === 'MissingPDFException' || name === 'FormatError') {
    return new PdfReadError('This file is not a PDF, or it is too damaged to read.', 'invalid')
  }
  if (error instanceof PdfReadError) return error
  return new PdfReadError('This PDF could not be read. It may be damaged or use features this tool does not support.', 'other')
}

/**
 * Opens PDF bytes with pdf.js. The bytes are copied, because pdf.js hands its copy
 * to its worker. Call doc.destroy() when done.
 * @param {Uint8Array} bytes
 * @param {{ password?: string }} [options]
 */
export async function openWithPdfjs(bytes, { password } = {}) {
  const [pdfjs, params] = await Promise.all([loadPdfjs(), pdfjsParams()])
  const task = pdfjs.getDocument({
    ...params,
    data: bytes.slice(),
    password: password || undefined,
    verbosity: 0,
    isEvalSupported: false,
  })
  try {
    return await task.promise
  } catch (error) {
    task.destroy?.()
    throw friendlyPdfjsError(error, { password })
  }
}

/** True for the error decryptBytes throws when a file needs a password. */
export const isPasswordError = error => error?.name === 'PdfPasswordError'

// Errors whose messages are written for people (ours, qpdf's wrapper's, the text diff's).
// Anything else (a library's internal error) is replaced by a plain sentence.
const PLAIN_ERRORS = new Set([
  'PdfReadError', 'PdfPasswordError', 'PdfNotEncryptedError', 'PdfProcessingError', 'TooDifferentError',
  'StreamTooLargeError', 'StreamDecodeError',
])

/** The message to show for an error: its own when it is one of ours, else `fallback`. */
export function plainMessage(error, fallback) {
  return error && PLAIN_ERRORS.has(error.name) && typeof error.message === 'string' && error.message ? error.message : fallback
}
