// Exercise the original 11 image and 13 PDF tools from upload to downloaded bytes.
// From the project root, run npm run build, then node scripts/check-core.mjs.
// An optional first argument selects another local build directory. Set CHROME to
// a Chromium executable path to use it in place of the installed Chrome channel.
// Fixtures are generated in memory. The browser can only reach the local preview.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { PDFDocument } from 'pdf-lib'
import { Document, Paragraph, Packer } from 'docx'
import JSZip from 'jszip'

async function fixtures(page) {
  const urls = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 200
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#1062ce'
    ctx.fillRect(0, 0, 320, 200)
    ctx.fillStyle = '#ffffbe'
    ctx.fillRect(72, 85, 180, 32)
    ctx.fillStyle = '#700040'
    ctx.font = '20px sans-serif'
    ctx.fillText('Filezard QA', 92, 108)
    return [canvas.toDataURL(), canvas.toDataURL('image/jpeg', 0.95)]
  })
  const [png, jpg] = urls.map(url => Buffer.from(url.split(',')[1], 'base64'))
  const doc = await PDFDocument.create()
  doc.setTitle('Filezard Fixture')
  doc.setAuthor('Test Author')
  const photo = await doc.embedJpg(jpg)
  // Distinct widths make page order and extraction observable.
  for (const width of [360, 370]) {
    const sheet = doc.addPage([width, 480])
    sheet.drawText('Filezard sample', { x: 24, y: 430, size: 18 })
    sheet.drawImage(photo, { x: 20, y: 125, width: 320, height: 200 })
  }
  const word = new Document({
    sections: [{ children: [new Paragraph('Generated Filezard sample')] }],
  })
  return {
    image: { name: 'sample.png', mimeType: 'image/png', buffer: png },
    second: { name: 'second.jpg', mimeType: 'image/jpeg', buffer: jpg },
    pdf: { name: 'sample.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) },
    docx: {
      name: 'sample.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: await Packer.toBuffer(word),
    },
  }
}

async function checkPdf(data, pages = 2) {
  const doc = await PDFDocument.load(data)
  assert.equal(doc.getPageCount(), pages)
  assert(doc.getPages().every(p => p.node.Contents()), 'Expected non-empty pages')
  return doc
}

async function checkImage(page, data, width = 320, height = 200) {
  const result = await page.evaluate(async bytes => {
    const bitmap = await createImageBitmap(new Blob([bytes]))
    const { width, height } = bitmap
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    ctx.drawImage(bitmap, 0, 0)
    bitmap.close()
    const { data } = ctx.getImageData(0, 0, width, height)
    let sum = 0, gray = true, opaque = true
    for (let i = 0; i < data.length; i += 4) {
      sum += data[i] + data[i + 1] + data[i + 2]
      gray &&= data[i] === data[i + 1] && data[i] === data[i + 2]
      opaque &&= data[i + 3] === 255
    }
    return { width, height, sum, gray, opaque }
  }, new Uint8Array(data))
  assert.deepEqual([result.width, result.height], [width, height])
  assert(result.sum > 0)
  return result
}

async function drag(page, from, to) {
  const canvas = page.locator('main canvas').first()
  await canvas.scrollIntoViewIfNeeded()
  const box = await canvas.boundingBox()
  const point = ([x, y]) => [box.x + x * box.width, box.y + y * box.height]
  await page.mouse.move(...point(from))
  await page.mouse.down()
  await page.mouse.move(...point(to), { steps: 10 })
  await page.mouse.up()
}

test('Filezard image and PDF workflows', async t => {
  const server = await preview({
    configFile: false,
    build: { outDir: process.argv[2] || 'dist' },
    preview: { host: '127.0.0.1', port: 0 },
  })
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.httpServer.address().port + '/'
  const browser = await chromium.launch(
    process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' }
  )
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 }, serviceWorkers: 'block' })
  page.setDefaultTimeout(15000)
  await page.context().route('**/*', route =>
    route.request().url().startsWith(base) ? route.continue() : route.abort()
  )
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const { image, second, pdf, docx } = await fixtures(page)
  const original = await checkImage(page, image.buffer)
  const main = page.locator('main')
  const button = name => main.getByRole('button', { name, exact: true })
  const field = name => main.getByLabel(name, { exact: true })
  const select = async name => {
    await main.getByRole('combobox').first().click()
    await page.getByRole('option', { name, exact: true }).click()
  }
  const download = async action => {
    const target = typeof action === 'string' ? button(action) : action
    const [file] = await Promise.all([page.waitForEvent('download'), target.click()])
    const data = await readFile(await file.path())
    await file.delete()
    return data
  }
  const changed = async action => {
    const result = await checkImage(page, await download(action))
    assert.notEqual(result.sum, original.sum)
  }
  const run = (id, files, verify) => t.test(id, async () => {
    // Use a fresh document so controls from the preceding tool cannot match.
    await page.goto(base + '?check=' + id + '#/tool/' + id)
    const picker = main.locator('input[type=file]').first()
    if ((files === image && id !== 'base64') || id === 'bulk') {
      // A broken image must display an error and allow the next file to be opened.
      await picker.setInputFiles({ ...image, buffer: Buffer.from('broken') })
      await main.getByRole('alert').first().waitFor()
    }
    if (id === 'pdf-metadata') {
      await picker.setInputFiles({ ...pdf, buffer: Buffer.from('broken') })
      await main.getByRole('alert').first().waitFor()
      await button('View Another PDF').click()
    }
    await picker.setInputFiles(files)
    await verify()
    assert.deepEqual(errors.splice(0), [])
  })

  await run('resize', image, async () => {
    await field('Width').fill('160')
    await checkImage(page, await download('Download Resized'), 160, 100)
    await field('Width').fill('0')
    assert(await button('Download Resized').isDisabled())
  })
  await run('compress', image, async () => {
    const data = await download('Download Compressed')
    assert.equal(data.readUInt16BE(), 0xffd8)
    await checkImage(page, data)
  })
  await run('crop', image, async () => {
    await select('1:1 Square')
    await checkImage(page, await download('Download Cropped'), 120, 120)
    // Drag the bottom-right handle past the edge. The crop must remain inside.
    await drag(page, [0.6875, 0.8], [0.9, 1.2])
    const result = await checkImage(page, await download('Download Cropped'), 160, 160)
    assert(result.opaque)
  })
  await run('convert', image, async () => {
    const headers = { PNG: '89504e47', JPG: 'ffd8', WebP: '52494646', GIF: '474946', BMP: '424d' }
    for (const [format, header] of Object.entries(headers)) {
      if (format !== 'PNG') await select(format)
      const data = await download('Download as ' + format)
      assert(data.toString('hex').startsWith(header), 'Unexpected ' + format + ' header')
      await checkImage(page, data)
    }
  })
  await run('rotate', image, async () => {
    await button('+90°').click()
    await checkImage(page, await download('Download'), 200, 320)
  })
  await run('watermark', image, async () => {
    await field('Watermark Text').fill('Sample')
    await changed('Download Watermarked')
  })
  await run('filters', image, async () => {
    await main.getByText('B&W', { exact: true }).click()
    assert((await checkImage(page, await download('Download'))).gray)
    await button('Reset').click()
    await main.getByRole('slider', { name: 'Sharpen' }).press('End')
    await changed('Download')
  })
  await run('annotate', image, async () => {
    await drag(page, [0.1, 0.2], [0.9, 0.6])
    await changed('Download')
  })
  await run('meme', image, async () => {
    await field('Top Text').fill('TEST')
    await field('Bottom Text').fill('OK')
    await changed('Download Meme')
  })
  await run('base64', image, async () => {
    await button('Raw Base64').click()
    assert.equal(await main.locator('textarea').inputValue(), image.buffer.toString('base64'))
  })
  await run('bulk', [image, second], async () => {
    await button('Process All').click()
    await button('Download All').waitFor()
    const save = button('Save')
    assert.equal(await save.count(), 2)
    for (let i = 0; i < 2; i++) await checkImage(page, await download(save.nth(i)), 800, 500)
  })

  await run('pdf-editor', pdf, async () => {
    await button('Rectangle').click()
    await drag(page, [0.1, 0.4], [0.75, 0.6])
    const data = await download('Save & Download PDF')
    await checkPdf(data)
    assert(!pdf.buffer.equals(data))
  })
  await run('word-to-pdf', docx, async () => {
    await checkPdf(await download('Convert to PDF'), 1)
  })
  await run('pdf-to-word', pdf, async () => {
    const zip = await JSZip.loadAsync(await download('Convert to Word'))
    assert.match(await zip.file('word/document.xml').async('string'), /Filezard/)
  })
  await run('merge-pdf', [pdf, { ...pdf, name: 'more.pdf' }], async () => {
    await checkPdf(await download('Merge & Download'), 4)
  })
  await run('split-pdf', pdf, async () => {
    await field('Start Page').fill('2')
    const doc = await checkPdf(await download('Extract Pages'), 1)
    assert.equal(doc.getPage(0).getWidth(), 370)
    await field('End Page').fill('1')
    assert(await button('Extract Pages').isDisabled())
    await button('Every N Pages').click()
    await field('Pages per Split').fill('0')
    assert(await button('Split & Download All').isDisabled())
  })
  await run('compress-pdf', pdf, async () => {
    const data = await download('Compress & Download')
    assert(data.length <= pdf.buffer.length)
    await checkPdf(data)
  })
  await run('pdf-to-image', pdf, async () => {
    const zip = await JSZip.loadAsync(await download('Download all (ZIP)'))
    assert.equal(Object.keys(zip.files).length, 2)
    for (const [i, file] of Object.values(zip.files).entries()) {
      await checkImage(page, await file.async('nodebuffer'), 720 + i * 20, 960)
    }
  })
  await run('image-to-pdf', [image, second], async () => {
    const doc = await checkPdf(await download('Create PDF'))
    assert.equal(doc.getPage(0).getWidth(), 320)
  })
  await run('rotate-pdf', pdf, async () => {
    await main.getByAltText('Page 1').waitFor()
    await button('Rotate All').click()
    const doc = await checkPdf(await download('Save Rotated PDF'))
    assert.deepEqual(doc.getPages().map(p => p.getRotation().angle), [90, 90])
  })
  await run('page-numbers', pdf, async () => {
    const data = await download('Apply & Download')
    await checkPdf(data)
    assert(!pdf.buffer.equals(data))
  })
  let protectedFile
  await run('protect-pdf', pdf, async () => {
    const passwords = main.locator('input[type=password]')
    await passwords.nth(0).fill('qa-fixture')
    await passwords.nth(1).fill('qa-fixture')
    const buffer = await download('Protect & Download')
    assert.match(buffer.toString('latin1'), /\/Encrypt\b/)
    protectedFile = { ...pdf, name: 'protected.pdf', buffer }
  })
  await run('unlock-pdf', protectedFile, async () => {
    await main.locator('input[type=password]').first().fill('qa-fixture')
    const doc = await checkPdf(await download('Unlock & Download'))
    assert(!doc.isEncrypted)
  })
  await run('pdf-metadata', pdf, async () => {
    await main.getByText('Filezard Fixture', { exact: true }).waitFor()
    await main.getByText('Test Author', { exact: true }).first().waitFor()
  })
})
