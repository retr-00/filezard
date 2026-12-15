// Encrypting a PDF with chosen permissions, with or without a password to open it, on top of
// qpdf (WebAssembly). Used by Change PDF Password and Restrict PDF.
//
// src/utils/qpdfCore.js's encryptPdf always needs an open password and only knows three
// permission switches, so restriction-only files (they open freely but block printing or
// copying) are made here. Inputs must already be decrypted (use decryptPdf from
// src/utils/qpdf.js first, which handles every way an existing password can be stored).
// Like encryptPdf, nothing is returned until the result has been checked.
// DOM-free: the browser wiring is in src/tools/pdf/pdf-convert/qpdfLock.js.
import { passwordProblem, PdfProcessingError } from '../../utils/qpdfCore.js'
import { permissionsFromP } from './pdf-convert-pdf.js'

const IN = '/input.pdf'
const OUT = '/output.pdf'
const PW = '/check.pw'

export const PRINT_CHOICES = [
  { value: 'full', label: 'Allowed' },
  { value: 'low', label: 'Low quality only' },
  { value: 'none', label: 'Not allowed' },
]

export const MODIFY_CHOICES = [
  { value: 'all', label: 'Allowed' },
  { value: 'annotate', label: 'Only comments, form filling and page changes' },
  { value: 'form', label: 'Only form filling, signing and page changes' },
  { value: 'assembly', label: 'Only adding, removing and turning pages' },
  { value: 'none', label: 'Not allowed' },
]

export const OPEN_PERMISSIONS = { print: 'full', copy: true, modify: 'all' }

const PRINTS = new Set(PRINT_CHOICES.map(c => c.value))
const MODIFIES = new Set(MODIFY_CHOICES.map(c => c.value))

// The four editing permissions of a PDF (/P bits 11, 6, 9 and 4), by qpdf's names, and what
// each of qpdf's --modify levels sets them to.
const EDIT_FLAGS = ['assemble', 'annotate', 'form', 'modifyOther']
const QPDF_FLAG = { assemble: 'assemble', annotate: 'annotate', form: 'form', modifyOther: 'modify-other' }
export const EDIT_LEVELS = {
  all: { assemble: true, annotate: true, form: true, modifyOther: true },
  annotate: { assemble: true, annotate: true, form: true, modifyOther: false },
  form: { assemble: true, annotate: false, form: true, modifyOther: false },
  assembly: { assemble: true, annotate: false, form: false, modifyOther: false },
  none: { assemble: false, annotate: false, form: false, modifyOther: false },
}

/**
 * The editing permissions to write: a level's, or with modify 'file' the exact ones read from
 * the file (`flags`), for files whose permissions match none of the levels.
 */
export function editFlags({ modify = 'all', flags } = {}) {
  if (modify === 'file') {
    if (!flags || !EDIT_FLAGS.every(k => typeof flags[k] === 'boolean')) throw new PdfProcessingError('Unknown permission setting.')
    return Object.fromEntries(EDIT_FLAGS.map(k => [k, flags[k]]))
  }
  if (!MODIFIES.has(modify)) throw new PdfProcessingError('Unknown permission setting.')
  return { ...EDIT_LEVELS[modify] }
}

/** The menu entry for editing permissions kept exactly as the file has them. */
export function fileEditChoice(flags) {
  const allowed = [flags.annotate && 'comments', flags.form && 'form filling', flags.assemble && 'page changes', flags.modifyOther && 'other changes'].filter(Boolean)
  const list = allowed.length > 1 ? `${allowed.slice(0, -1).join(', ')} and ${allowed[allowed.length - 1]}` : allowed[0]
  return { value: 'file', label: allowed.length ? `As in the file: only ${list}` : 'As in the file: none' }
}

/** True when the permissions block anything. */
export const isRestricted = p => p.print !== 'full' || !p.copy || p.modify !== 'all'

/** The qpdf options for a set of permissions. */
export function permissionArgs({ print = 'full', copy = true, modify = 'all', flags } = {}) {
  if (!PRINTS.has(print)) throw new PdfProcessingError('Unknown permission setting.')
  if (modify !== 'file') {
    if (!MODIFIES.has(modify)) throw new PdfProcessingError('Unknown permission setting.')
    return [`--print=${print}`, `--extract=${copy ? 'y' : 'n'}`, `--modify=${modify}`]
  }
  // Each editing permission on its own, so none is widened (qpdf's levels all allow page changes).
  const exact = editFlags({ modify, flags })
  return [`--print=${print}`, `--extract=${copy ? 'y' : 'n'}`, ...EDIT_FLAGS.map(k => `--${QPDF_FLAG[k]}=${exact[k] ? 'y' : 'n'}`)]
}

/**
 * Permissions from the /P value of an encryption dictionary, in the same shape. Editing
 * permissions that match one of the levels give that level; any other mix (for example comments
 * and form filling without page changes) gives modify 'file' with the exact `flags`, so that
 * writing them back widens nothing. (Accessibility, bit 10, is not kept: AES-256 files always
 * allow it, as PDF 2.0 requires.) Pass the revision `R` (readEncryptionInfo gives it): 40-bit
 * revision 2 files have no separate page-change and form-filling bits.
 */
export function permissionsFromBits(P, R) {
  const p = permissionsFromP(P, R)
  if (!p) return { ...OPEN_PERMISSIONS }
  const flags = { assemble: p.assemble, annotate: p.annotate, form: typeof R === 'number' && R < 3 ? p.fillForms : ((P >>> 0) & (1 << 8)) !== 0, modifyOther: p.modify }
  const level = Object.keys(EDIT_LEVELS).find(name => EDIT_FLAGS.every(k => EDIT_LEVELS[name][k] === flags[k]))
  return level ? { print: p.print, copy: p.copy, modify: level } : { print: p.print, copy: p.copy, modify: 'file', flags }
}

/** Permissions from qpdf's --show-encryption report, with each editing permission in `flags`. */
export function parseShowEncryption(output) {
  const allowed = label => new RegExp(`^${label}: allowed\\s*$`, 'm').test(output)
  const print = allowed('print high resolution') ? 'full' : allowed('print low resolution') ? 'low' : 'none'
  const flags = {
    assemble: allowed('modify document assembly'),
    annotate: allowed('modify annotations'),
    form: allowed('modify forms'),
    modifyOther: allowed('modify other'),
  }
  let modify = 'none'
  if (flags.modifyOther) modify = 'all'
  else if (flags.annotate) modify = 'annotate'
  else if (flags.form) modify = 'form'
  else if (flags.assemble) modify = 'assembly'
  return {
    print,
    copy: allowed('extract for any purpose'),
    modify,
    flags,
    userPasswordEmpty: /^User password = \s*$/m.test(output),
  }
}

/**
 * @param {() => Promise<(options: object) => Promise<any>>} loadModule
 *   Resolves to the qpdf factory with `locateFile` already applied (see src/utils/qpdf.js).
 */
export function makeLocker(loadModule) {
  async function withSession(job) {
    const captured = []
    const sink = code => { if (code !== null && code !== undefined) captured.push(code & 0xff) }
    let qpdf
    try {
      const createModule = await loadModule()
      qpdf = await createModule({ preRun: [module => module.FS.init(() => null, sink, sink)] })
    } catch (cause) {
      const error = new PdfProcessingError('The PDF engine could not be loaded. Check your connection or reload the page, then try again.')
      error.cause = cause
      throw error
    }
    const run = args => {
      captured.length = 0
      let code
      try {
        code = qpdf.callMain(args)
      } catch (e) {
        if (typeof e?.status !== 'number') throw new PdfProcessingError('The PDF engine stopped unexpectedly. The file may be too large for this device.')
        code = e.status
      }
      return { code, output: new TextDecoder().decode(Uint8Array.from(captured)) }
    }
    return job({ write: (path, data) => qpdf.FS.writeFile(path, data), read: path => qpdf.FS.readFile(path), run })
  }

  /**
   * Encrypts unencrypted PDF bytes with AES-256.
   * @param {Uint8Array} bytes
   * @param {{ userPassword?: string, ownerPassword: string, print?: string, copy?: boolean, modify?: string, flags?: object }} options
   *   userPassword '' (the default) makes a file that opens without a password.
   *   modify 'file' writes the editing permissions in `flags` exactly (see permissionsFromBits).
   * @returns {Promise<Uint8Array>}
   */
  async function lockPdf(bytes, { userPassword = '', ownerPassword, print = 'full', copy = true, modify = 'all', flags } = {}) {
    const problem = passwordProblem(ownerPassword) || (userPassword ? passwordProblem(userPassword) : null)
    if (problem) throw new PdfProcessingError(problem)
    const perms = { print, copy, modify, flags }
    const expected = editFlags(perms)
    const args = [
      IN, '--encrypt',
      ...(userPassword ? [`--user-password=${userPassword}`] : []),
      `--owner-password=${ownerPassword}`, '--bits=256', ...permissionArgs(perms), '--', OUT,
    ]
    return withSession(session => {
      session.write(IN, bytes)
      const result = session.run(args)
      if (/invalid password/i.test(result.output)) throw new PdfProcessingError('This PDF is still encrypted. Remove its password first.')
      if (result.code !== 0 && result.code !== 3) {
        if (/can't find PDF header/i.test(result.output)) throw new PdfProcessingError('This file is not a PDF.')
        throw new PdfProcessingError('This PDF appears to be damaged. Open it in a PDF viewer, save or print it as a new PDF, and try that file.')
      }
      // Check the result before handing it back.
      const check = (password, extra = []) => {
        const pw = password === undefined ? [] : (session.write(PW, password), [`--password-file=${PW}`])
        return session.run([...pw, ...extra, OUT])
      }
      const fail = () => new PdfProcessingError('The protected file failed verification, so nothing was saved. Try different passwords.')
      const plain = check(undefined, ['--requires-password'])
      if (userPassword) {
        if (!(plain.code === 0 || /invalid password/i.test(plain.output))) throw fail()
        if (check(userPassword, ['--requires-password']).code !== 3) throw fail()
      } else if (plain.code !== 3) throw fail()
      if (check(ownerPassword, ['--requires-password']).code !== 3) throw fail()
      const report = check(ownerPassword, ['--show-encryption'])
      if (report.code !== 0 || !/Supplied password is owner password/.test(report.output)) throw fail()
      // (With AES-256 qpdf cannot show the open password from the owner password, so that line is not compared;
      // the --requires-password checks above cover it.)
      // Every permission must be exactly as asked: none may be wider (or narrower).
      const got = parseShowEncryption(report.output)
      if (got.print !== perms.print || got.copy !== perms.copy || EDIT_FLAGS.some(k => got.flags[k] !== expected[k])) throw fail()
      return session.read(OUT)
    })
  }

  return { lockPdf }
}

/** A random password nobody needs to know (lets restrictions hold when no permissions password is chosen). */
export function randomOwnerPassword() {
  const bytes = new Uint8Array(24)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}
