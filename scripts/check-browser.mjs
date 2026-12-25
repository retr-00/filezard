// Run after npm run build. Pass one or more tool IDs to recheck just those routes.
// Uses isolated Chromium profiles and only permits requests to the local Vite preview.
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { PDFDocument } from 'pdf-lib'
import { preview } from 'vite'
import { allTools, categories, getTool } from '../src/registry/index.js'

const button = (area, name) => area.getByRole('button', { name, exact: true })
const fixture = (name, mimeType, bytes) => ({ name, mimeType, buffer: Buffer.from(bytes) })

async function fixtures(page) {
  const [png, jpg, webp] = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 180
    canvas.height = 120
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, 180, 120)
    ctx.fillStyle = '#136fcc'
    ctx.fillRect(18, 20, 148, 75)
    ctx.fillStyle = '#151725'
    ctx.font = '28px sans-serif'
    ctx.fillText('Sample', 30, 68)
    return ['image/png', 'image/jpeg', 'image/webp'].map(type => canvas.toDataURL(type).split(',')[1])
  })
  const image = fixture('sample.png', 'image/png', Buffer.from(png, 'base64'))
  const pdf = await PDFDocument.create()
  const picture = await pdf.embedPng(image.buffer)
  for (const number of [1, 2, 3]) {
    const sheet = pdf.addPage([360, 510])
    sheet.drawText('Sample page ' + number, { x: 20, y: 400 })
    sheet.drawImage(picture, { x: 20, y: 100, width: 180, height: 120 })
  }
  const field = pdf.getForm().createTextField('fixture')
  field.setText('Demo')
  field.addToPage(pdf.getPage(0), { x: 12, y: 12, width: 70, height: 18 })
  const csv = 'name,score\nAda Doe,5\nBen Roe,9\nAda Doe,5\nZoe Doe,\n'
  const fonts = 'node_modules/@fontsource-variable/dm-sans/files/'
  const font = (await readdir(fonts)).find(path => path.endsWith('.woff2'))
  return {
    image, jpg: fixture('sample.jpg', 'image/jpeg', Buffer.from(jpg, 'base64')),
    webp: fixture('sample.webp', 'image/webp', Buffer.from(webp, 'base64')),
    // Tiny solid-color fixtures for formats that Canvas cannot encode.
    avif: fixture('teal.avif', 'image/avif', Buffer.from('AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAAD5bWV0YQAAAAAAAAAvaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAFBpY3R1cmVIYW5kbGVyAAAAAA5waXRtAAAAAAABAAAAHmlsb2MAAAAARAAAAQABAAAAAQAAASEAAAAcAAAAKGlpbmYAAAAAAAEAAAAaaW5mZQIAAAAAAQAAYXYwMUNvbG9yAAAAAGppcHJwAAAAS2lwY28AAAAUaXNwZQAAAAAAAAAQAAAAEAAAABBwaXhpAAAAAAMICAgAAAAMYXYxQ4EADAAAAAATY29scm5jbHgAAgACAAIAAAAAF2lwbWEAAAAAAAAAAQABBAECgwQAAAAkbWRhdAoGGAz/2wCAMhIYAAAAUAAAAACpjmNuTsx/sIA=', 'base64')),
    bmp: fixture('teal.bmp', 'image/bmp', Buffer.from('Qk1mAAAAAAAAADYAAAAoAAAABAAAAAQAAAABABgAAAAAADAAAAAAAAAAAAAAAAAAAAAAAAAAfn4Afn4Afn4Afn4Afn4Afn4Afn4Afn4Afn4Afn4Afn4Afn4Afn4Afn4Afn4Afn4A', 'base64')),
    pdf: fixture('sample.pdf', 'application/pdf', await pdf.save()),
    data: fixture('sample.csv', 'text/csv', csv),
    'tsv-to-csv': fixture('sample.tsv', 'text/tab-separated-values', csv.replaceAll(',', '\t')),
    'font-inspector': fixture(font, 'font/woff2', await readFile(fonts + font)),
    'svg-to-png': fixture('dot.svg', 'image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="18" cy="20" r="9"/></svg>'),
    'gif-frame-extractor': fixture('dot.gif', 'image/gif', Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64')),
  }
}

async function directory(page, base) {
  await page.goto(base)
  const search = page.getByLabel('Search all tools')
  await search.waitFor()
  await page.keyboard.press('Control+k')
  assert(await search.evaluate(el => document.activeElement === el))
  await search.fill('no-such-tool-12345')
  await page.getByText('No tools found').waitFor()
  await search.press('Escape')
  await button(page, 'List view').click()
  await page.locator('.list-layout').first().waitFor()
  await button(page, 'Grid view').click()
  await button(page, 'Add Merge PDFs to favorites').click()
  await page.locator('nav a[href="#/favorites"]').click()
  await page.reload()
  await page.locator('.tool-card a[href="#/tool/merge-pdf"]').click()
  await button(page, 'Remove Merge PDFs from favorites').click()
  await button(page, 'Back').click()
  await page.getByText('No favorites yet').waitFor()
  await page.locator('nav a[href="#/recent"]').click()
  await page.getByRole('heading', { name: 'Merge PDFs' }).waitFor()
  await button(page, 'Clear recent').click()
  await page.getByText('No recent tools').waitFor()

  for (const category of categories) {
    await page.locator('nav a[data-category="' + category.id + '"]').click()
    await page.getByRole('heading', { level: 1, name: category.name, exact: true }).waitFor()
    const links = page.locator('.tool-card a')
    const hrefs = await links.evaluateAll(nodes => nodes.map(n => n.getAttribute('href')))
    assert.deepEqual(hrefs, category.tools.map(t => '#/tool/' + t.id))
  }
  await page.getByLabel('Sort tools').selectOption('name')
  const names = await page.locator('.tool-card h3').allTextContents()
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)))
  await search.fill('word counter')
  await search.press('Enter')
  await page.locator('[data-tool="word-counter"]').waitFor()
  await button(page, 'Back').click()
  assert.equal(await search.inputValue(), 'word counter')
  await page.locator('.tool-card a').first().click()
  await page.keyboard.press('Control+k')
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox').fill('json formatter')
  await dialog.getByRole('textbox').press('Enter')
  await page.locator('[data-tool="json-formatter"]').waitFor()
  await page.setViewportSize({ width: 375, height: 812 })
  await button(page, 'Open tools menu').click()
  await page.locator('.mobile-drawer a[data-category="image"]').click()
  await page.getByRole('heading', { level: 1, name: 'Image Tools' }).waitFor()
  assert.equal(await page.getByLabel('Sort tools').inputValue(), 'name')
  await page.locator('.tool-card a[href="#/tool/resize"]').click()
  await page.locator('[data-tool="resize"]').waitFor()
  await page.goto(base + '#removebg')
  await page.locator('[data-tool="remove-white-background"]').waitFor()
  console.log('Directory, categories, layout, keyboard search, favorites, recent tools, mobile menu and legacy links passed.')
}

async function exercise(page, tool, files) {
  const area = page.locator('.tool-body')
  const binding = tool.load.spec
  if (!binding || tool.category === 'media') return
  const spec = (await binding.module())[binding.name]
  if (binding.shell === 'text') {
    if (spec.input !== false) await button(area, 'Try an example').click()
    if (tool.id === 'social-share-links') await area.getByLabel('Post text', { exact: true }).fill('Hello')
    if (spec.live === false) await button(area, spec.actionLabel || 'Generate').click()
    // The validators deliberately supply broken examples. They must recover on valid input.
    if (tool.id === 'json-validator' || tool.id === 'xml-validator') {
      const error = area.locator('.MuiAlert-outlinedError')
      await error.waitFor()
      assert.match(await error.innerText(), /line \d+/i)
      const valid = tool.id === 'json-validator' ? '{"valid":true}' : '<word>hello</word>'
      await area.getByLabel(spec.input.label, { exact: true }).fill(valid)
      await error.waitFor({ state: 'hidden' })
    }
    await page.waitForFunction(() => {
      const body = document.querySelector('.tool-body')
      return body.querySelector('textarea[readonly]:not([aria-hidden])')?.value ||
        body.querySelector('table, .MuiAlert-standardError, .MuiAlert-outlinedError, .MuiTypography-h6')
    })
  }
  if (binding.shell === 'image') {
    const format = tool.id.split('-to-')[0]
    const sample = format === 'gif' ? files['gif-frame-extractor'] : files[format]
    await area.locator('input[type=file]').first().setInputFiles(sample || files.image)
    const [download] = await Promise.all([page.waitForEvent('download'), button(area, 'Download image').click()])
    const data = await readFile(await download.path())
    assert(data.length > 0, 'Empty image')
    await download.delete()
  }
  if (binding.shell === 'file') {
    const input = spec.accept?.includes('.pdf') ? files.pdf : files[tool.id] || files[tool.category] || files.image
    const pair = spec.minFiles > 1 || tool.id === 'interleave-pdf-pages' || tool.id === 'gif-maker'
    await area.locator('input[type=file]').first().setInputFiles(pair ? [input, { ...input, name: 'second-' + input.name }] : input)
    const values = {
      'delete-pdf-pages': ['Pages to delete', '1'], 'extract-pdf-pages': ['Pages to extract', '1'],
      'csv-split-column': ['Column to split', 'name'], 'csv-merge-columns': ['Columns to merge, in order', 'name,score'],
      'csv-sort-filter': ['Sort by column', 'score'],
    }
    if (values[tool.id]) {
      const [label, value] = values[tool.id]
      await area.getByLabel(label, { exact: true }).fill(value)
    }
    if (!spec.auto) await button(area, spec.actionLabel || 'Process').click()
    await area.locator('table, pre, textarea[readonly]:not([aria-hidden]), .MuiTypography-h6, .MuiAlert-outlinedError')
      .or(button(area, 'Download')).first().waitFor()
  }
  if (binding.shell === 'calc') {
    await button(area, 'Reset').click()
    assert((await area.locator('[aria-live="polite"]').innerText()).trim(), 'Missing calculation')
  }
  if (binding.shell === 'visual') {
    if (spec.randomize) await button(area, 'Shuffle').click()
    await area.locator('img[alt="Preview"], canvas, textarea[readonly]:not([aria-hidden])').first().waitFor()
  }
}

const requested = process.argv.slice(2)
const selected = requested.length ? requested.map(id => {
  assert(getTool(id), 'Unknown tool ' + id)
  return getTool(id)
}) : allTools
const server = await preview({ configFile: false, preview: { port: 0, host: '127.0.0.1' } })
const base = 'http://127.0.0.1:' + server.httpServer.address().port + '/'
const failures = []
let browser
try {
  browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' })
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  await context.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort())
  const setup = await context.newPage()
  setup.setDefaultTimeout(8000)
  setup.on('pageerror', err => failures.push('Directory ' + err.message))
  const files = await fixtures(setup)
  if (!requested.length) {
    await directory(setup, base)
  }
  await setup.close()

  async function sweep(width) {
    const queue = [...selected]
    let passed = 0
    async function worker() {
      const page = await context.newPage()
      page.setDefaultTimeout(8000)
      await page.setViewportSize({ width, height: width > 600 ? 900 : 812 })
      let id
      page.on('pageerror', err => failures.push(width + ' ' + id + ' ' + err.message))
      page.on('console', msg => {
        if (msg.type() === 'error' && msg.text().includes('crashed')) failures.push(width + ' ' + id + ' ' + msg.text())
      })
      await page.goto(base)
      await page.waitForSelector('#catalog-search')
      while (queue.length) {
        const tool = queue.shift()
        id = tool.id
        const area = page.locator('[data-tool="' + id + '"]')
        try {
          await page.evaluate(name => { window.location.hash = '/tool/' + name }, id)
          await page.waitForFunction(name => {
            const el = document.querySelector('[data-tool]')
            return el?.dataset.tool === name && el.childElementCount && !el.textContent.includes('Loading tool…') &&
              (el.querySelector('button, input, textarea, select, canvas, iframe, table, [role="button"]') || el.textContent.trim().length > 20)
          }, id)
          assert.equal(await page.locator('main h1').first().innerText(), tool.name)
          if (width > 600) await exercise(page, tool, files)
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
          const error = await area.locator('.MuiAlert-outlinedError, .MuiAlert-standardError').allTextContents()
          assert.equal(error.length, 0, error.join(' '))
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
          assert(overflow < 2, 'Page overflows by ' + overflow + 'px')
          passed++
          if (passed % 100 === 0) console.log(width + 'px checked ' + passed + ' tools')
        } catch (err) {
          const detail = (await area.innerText({ timeout: 500 }).catch(() => '')).slice(-180)
          const failure = [width, id, err.message.slice(0, 170), detail].join(' ')
          console.error(failure)
          failures.push(failure)
        }
      }
      await page.close()
    }
    await Promise.all(Array.from({ length: Math.min(6, selected.length) }, worker))
    console.log(width + 'px: ' + passed + ' of ' + selected.length + ' passed.')
  }
  await sweep(1366)
  await sweep(375)
} finally {
  await browser?.close()
  await server.close()
}
if (failures.length) {
  console.error(failures.join('\n'))
  process.exitCode = 1
}
