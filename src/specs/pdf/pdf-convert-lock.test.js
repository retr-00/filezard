import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeLocker, permissionArgs, permissionsFromBits, parseShowEncryption, isRestricted, randomOwnerPassword, fileEditChoice, OPEN_PERMISSIONS } from './pdf-convert-lock.js'
import { readEncryptionInfo, permissionsFromP } from './pdf-convert-pdf.js'
import { useNodeEngines, textPdf, nodeQpdfLoader, nodeQpdf, pageTexts } from './pdf-convert-fixtures.js'

useNodeEngines()
const { lockPdf } = makeLocker(nodeQpdfLoader())

const opensWith = async (bytes, password) => {
  try {
    return (await pageTexts(bytes, { password }))[0]
  } catch (error) {
    return error.name
  }
}

test('permission options and their round trip through /P', () => {
  assert.deepEqual(permissionArgs({ print: 'low', copy: false, modify: 'form' }), ['--print=low', '--extract=n', '--modify=form'])
  assert.throws(() => permissionArgs({ print: 'sometimes' }), /Unknown permission/)
  assert.equal(isRestricted(OPEN_PERMISSIONS), false)
  assert.equal(isRestricted({ ...OPEN_PERMISSIONS, copy: false }), true)
  assert.deepEqual(permissionsFromBits(undefined), OPEN_PERMISSIONS)
  assert.deepEqual(permissionsFromBits(-4), OPEN_PERMISSIONS)
  assert.match(randomOwnerPassword(), /^[0-9a-f]{48}$/)
  assert.notEqual(randomOwnerPassword(), randomOwnerPassword())
})

test('qpdf permission reports are read', () => {
  const out = 'R = 6\nP = -2108\nUser password = \nSupplied password is owner password\nextract for accessibility: allowed\nextract for any purpose: not allowed\nprint low resolution: allowed\nprint high resolution: not allowed\nmodify document assembly: allowed\nmodify forms: allowed\nmodify annotations: not allowed\nmodify other: not allowed\nmodify anything: not allowed\n'
  assert.deepEqual(parseShowEncryption(out), {
    print: 'low', copy: false, modify: 'form', flags: { assemble: true, annotate: false, form: true, modifyOther: false }, userPasswordEmpty: true,
  })
})

test('editing permissions that match no level are kept exactly, never widened', async () => {
  const { qpdfTransform } = await import('./pdf-convert-fixtures.js')
  const plain = await textPdf(['Form to fill'])
  // Comments and form filling allowed, page changes not; then only form filling; then everything but page changes.
  for (const [flags, expected] of [
    [['--assemble=n', '--annotate=y', '--form=y', '--modify-other=n'], { assemble: false, annotate: true, form: true, modifyOther: false }],
    [['--assemble=n', '--annotate=n', '--form=y', '--modify-other=n'], { assemble: false, annotate: false, form: true, modifyOther: false }],
    [['--assemble=n', '--annotate=y', '--form=y', '--modify-other=y'], { assemble: false, annotate: true, form: true, modifyOther: true }],
  ]) {
    const old = await qpdfTransform(plain, ['--encrypt', '--user-password=old-pass', '--owner-password=own', '--bits=256', '--print=low', '--extract=n', ...flags, '--'])
    const read = permissionsFromBits(readEncryptionInfo(old).P)
    assert.deepEqual(read, { print: 'low', copy: false, modify: 'file', flags: expected })
    assert.equal(isRestricted(read), true)
    // Change PDF Password with the permissions as filled in: the new file allows exactly the same.
    const decrypted = await nodeQpdf().decryptPdf(old, 'old-pass')
    const changed = await lockPdf(decrypted, { userPassword: 'new-pass', ownerPassword: randomOwnerPassword(), ...read })
    const after = permissionsFromP(readEncryptionInfo(changed).P)
    assert.equal(after.assemble, false, 'page changes stay blocked')
    assert.deepEqual(permissionsFromBits(readEncryptionInfo(changed).P), read)
    assert.equal(await opensWith(changed, 'new-pass'), 'Form to fill')
  }
  assert.deepEqual(permissionArgs({ print: 'none', copy: true, modify: 'file', flags: { assemble: false, annotate: true, form: true, modifyOther: false } }),
    ['--print=none', '--extract=y', '--assemble=n', '--annotate=y', '--form=y', '--modify-other=n'])
  assert.throws(() => permissionArgs({ modify: 'file' }), /Unknown permission/)
  assert.deepEqual(fileEditChoice({ assemble: false, annotate: true, form: true, modifyOther: false }), { value: 'file', label: 'As in the file: only comments and form filling' })
  assert.deepEqual(fileEditChoice({ assemble: false, annotate: false, form: false, modifyOther: false }).label, 'As in the file: none')
  // 40-bit (revision 2) files have no page-change or form bits: their reserved bits must not read as allowed.
  for (const [flags, expected] of [
    [['--modify=n', '--annotate=n'], { modify: 'none' }],
    [['--modify=n', '--annotate=y'], { modify: 'file', flags: { assemble: false, annotate: true, form: true, modifyOther: false } }],
  ]) {
    const weak = await qpdfTransform(plain, ['--allow-weak-crypto', '--encrypt', '--owner-password=own', '--bits=40', '--print=y', '--extract=y', ...flags, '--'])
    const info = readEncryptionInfo(weak)
    assert.equal(info.R, 2)
    const read = permissionsFromBits(info.P, info.R)
    assert.deepEqual(read, { print: 'full', copy: true, ...expected })
    const relocked = await lockPdf(await nodeQpdf().decryptPdf(weak), { ownerPassword: 'owner pass', ...read })
    const after = permissionsFromP(readEncryptionInfo(relocked).P)
    assert.equal(after.assemble, false, 'page changes stay blocked')
    assert.equal(after.fillForms, expected.modify !== 'none')
  }
  // Files whose permissions match a level still read as that level.
  for (const level of ['all', 'annotate', 'form', 'assembly', 'none']) {
    const enc = await qpdfTransform(plain, ['--encrypt', '--owner-password=own', '--bits=256', `--modify=${level}`, '--'])
    assert.equal(permissionsFromBits(readEncryptionInfo(enc).P).modify, level)
  }
})

for (const perms of [
  { print: 'none', copy: false, modify: 'none' },
  { print: 'low', copy: true, modify: 'annotate' },
  { print: 'full', copy: false, modify: 'assembly' },
  { print: 'full', copy: true, modify: 'form' },
]) {
  test(`restriction-only file: ${JSON.stringify(perms)}`, async () => {
    const plain = await textPdf(['Restricted content'])
    const out = await lockPdf(plain, { ownerPassword: 'owner pass', ...perms })
    const info = readEncryptionInfo(out)
    assert.equal(info.method, 'AES-256')
    assert.deepEqual(permissionsFromBits(info.P), perms)
    assert.equal(await opensWith(out), 'Restricted content', 'opens without a password')
    // The app's own Unlock removes it without a password, which is why the UI says restrictions are advisory.
    const unlocked = await nodeQpdf().decryptPdf(out)
    assert.equal(readEncryptionInfo(unlocked), null)
  })
}

test('a file with a new open password: the old one fails, the new one works, permissions are kept', async () => {
  const plain = await textPdf(['Secret minutes'])
  const old = await nodeQpdf().encryptPdf(plain, { userPassword: 'old-pass', allowPrinting: false })
  const oldPerms = permissionsFromBits(readEncryptionInfo(old).P)
  assert.equal(oldPerms.print, 'none')
  const decrypted = await nodeQpdf().decryptPdf(old, 'old-pass')
  const changed = await lockPdf(decrypted, { userPassword: 'new-pass', ownerPassword: randomOwnerPassword(), ...oldPerms })
  assert.equal(await opensWith(changed, 'new-pass'), 'Secret minutes')
  assert.equal(await opensWith(changed, 'old-pass'), 'PasswordException')
  assert.equal(await opensWith(changed), 'PasswordException')
  assert.deepEqual(permissionsFromBits(readEncryptionInfo(changed).P), oldPerms)
})

test('bad passwords and inputs are refused with plain messages', async () => {
  const plain = await textPdf(['x'])
  await assert.rejects(lockPdf(plain, { ownerPassword: '' }), /enter a password/)
  await assert.rejects(lockPdf(plain, { ownerPassword: 'line\nbreak' }), /line breaks/)
  await assert.rejects(lockPdf(plain, { ownerPassword: 'ok-owner', userPassword: 'x'.repeat(200) }), /too long/)
  await assert.rejects(lockPdf(new TextEncoder().encode('not a pdf'), { ownerPassword: 'owner' }), /not a PDF/)
  const encrypted = await nodeQpdf().encryptPdf(plain, { userPassword: 'abcd' })
  await assert.rejects(lockPdf(encrypted, { ownerPassword: 'owner' }), /still encrypted/)
})

test('nothing is returned when the engine produces a file that fails the checks', async () => {
  // A fake engine that "succeeds" but copies the input unencrypted.
  const files = new Map()
  const fake = async () => async () => ({
    FS: { writeFile: (p, d) => files.set(p, d), readFile: p => files.get(p), init: () => {} },
    callMain(args) {
      if (args.includes('--encrypt')) { files.set('/output.pdf', files.get('/input.pdf')); return 0 }
      if (args.includes('--requires-password')) return 2 // "not encrypted"
      return 0
    },
  })
  const { lockPdf: broken } = makeLocker(fake)
  await assert.rejects(broken(await textPdf(['x']), { ownerPassword: 'owner' }), /failed verification/)
  const failing = async () => { throw new Error('offline') }
  await assert.rejects(makeLocker(failing).lockPdf(await textPdf(['x']), { ownerPassword: 'owner' }), /could not be loaded/)
})

test('the same password for opening and for permissions (a file with no restrictions)', async () => {
  const plain = await textPdf(['Open book'])
  const out = await lockPdf(plain, { userPassword: 'same-pass', ownerPassword: 'same-pass' })
  assert.equal(await opensWith(out, 'same-pass'), 'Open book')
  assert.equal(await opensWith(out), 'PasswordException')
  assert.deepEqual(permissionsFromBits(readEncryptionInfo(out).P), OPEN_PERMISSIONS)
})
