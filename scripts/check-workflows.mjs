// Extra browser workflows for media, archives and bespoke tools. Run after building.
// Requires Chrome (or CHROME) and ffmpeg/ffprobe with H.264 and AAC support on PATH.
// Uses synthetic audio, video, camera and screen inputs and an isolated clipboard.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { PDFDocument } from 'pdf-lib'
import JSZip from 'jszip'
import QRCode from 'qrcode'
import { allTools } from '../src/registry/index.js'

// The other image and PDF workflows are in check-core.mjs.
const core = new Set([
  'resize', 'compress', 'crop', 'convert', 'rotate', 'watermark', 'filters', 'annotate', 'meme', 'base64', 'bulk',
  'pdf-editor', 'word-to-pdf', 'pdf-to-word', 'merge-pdf', 'split-pdf', 'compress-pdf', 'pdf-to-image',
  'image-to-pdf', 'rotate-pdf', 'page-numbers', 'protect-pdf', 'unlock-pdf', 'pdf-metadata',
])
const only = new Set(process.argv.slice(2))
if (only.has('decrypt-text')) only.add('encrypt-text')
if (only.has('decrypt-file')) only.add('encrypt-file')
const tools = allTools.filter(t => !core.has(t.id) && (!t.load.spec || ['files', 'media'].includes(t.category)))
const temp = resolve(tmpdir())
const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } })
const base = 'http://127.0.0.1:' + server.httpServer.address().port + '/'
const root = fs.mkdtempSync(join(temp, 'filezard-workflows-'))
let browser
try {
  browser = await chromium.launch({
    ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' }),
    args: ['--mute-audio'],
  })
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.abort())
  const nav = async id => {
    await page.goto(base + '#/tool/' + id, { waitUntil: 'domcontentloaded' })
    await page.locator('main [data-tool="' + id + '"]').waitFor()
  }
  const btn = name => page.locator('main').getByRole('button', { name, exact: typeof name === 'string' }).first()
  const click = name => btn(name).click()
  const upload = files => page.locator('main input[type=file]').first().setInputFiles(files)
  const download = async name => {
    const [file] = await Promise.all([page.waitForEvent('download'), click(name)])
    const path = join(root, basename(file.suggestedFilename()))
    await file.saveAs(path)
    assert.ok(fs.statSync(path).size > 0)
    return path
  }
  const tone = join(root, 'tone.wav'),
    tone2 = join(root, 'second.wav'),
    video = join(root, 'synthetic.mp4')
  const ff = (...args) => execFileSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", ...args], {
    windowsHide: true
  })
  ff('-f', 'lavfi', '-i', 'sine=frequency=523:sample_rate=48000:duration=2', '-af', 'adelay=500,apad=pad_dur=0.5', '-ac', '2', tone)
  fs.copyFileSync(tone, tone2)
  ff('-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24:duration=3', '-i', tone, '-c:v', 'libx264', '-g', '24', '-pix_fmt', 'yuv420p', '-crf', '16', '-c:a', 'aac', video)
  const probe = f => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height,channels,codec_name:stream_side_data=rotation:format=duration', '-of', 'json', f], {
    windowsHide: true
  }))
  const edit = async (label, val) => {
    const f = page.getByLabel(label, {
      exact: true
    }).first()
    await f.fill(String(val))
    await f.blur()
  }
  const select = async (label, name) => {
    await page.getByRole('combobox', {
      name: label
    }).first().click()
    await page.getByRole('option', {
      name
    }).first().click()
  }
  const visible = async s => page.locator('main').getByText(s, {
    exact: typeof s === 'string'
  }).first().waitFor()
  const dir = join(root, 'fixture')
  fs.mkdirSync(dir)
  const text = 'sample data here'
  const alpha = join(dir, 'alpha.txt'),
    beta = join(dir, 'beta.txt'),
    gamma = join(dir, 'gamma.txt')
  fs.writeFileSync(alpha, text)
  fs.writeFileSync(beta, 'different')
  fs.writeFileSync(gamma, text)
  const origZip = join(root, 'input.zip')
  fs.writeFileSync(origZip, await new JSZip().file('alpha.txt', text).file('beta.txt', 'different').generateAsync({
    type: 'nodebuffer'
  }))
  const validateZip = async (f, expected = 'alpha.txt') => {
    const z = await JSZip.loadAsync(fs.readFileSync(f))
    assert.equal(Object.keys(z.files).filter(k => !z.files[k].dir).length, 2)
    assert.equal(await z.file(expected).async('text'), text)
  }
  await page.addInitScript(() => {
    // Only synthetic non-user video and audio input.
    const media = async constraints => {
      const output = new MediaStream()
      if (constraints.audio) {
        const ctx = new AudioContext(),
          osc = ctx.createOscillator(),
          sink = ctx.createMediaStreamDestination()
        osc.frequency.value = 451
        osc.connect(sink)
        osc.start()
        output.addTrack(sink.stream.getAudioTracks()[0])
      }
      if (constraints.video) {
        const canvas = document.createElement('canvas')
        canvas.width = 320
        canvas.height = 180
        const ctx = canvas.getContext('2d')
        const draw = () => {
          ctx.fillStyle = '#dede42'
          ctx.fillRect(0, 0, 320, 180)
          ctx.fillStyle = 'black'
          ctx.fillRect((Date.now() / 20) % 320, 45, 10, 90)
        }
        draw()
        const v = canvas.captureStream(20).getVideoTracks()[0]
        output.addTrack(v)
        const interval = setInterval(() => v.readyState === 'ended' ? clearInterval(interval) : draw(), 50)
      }
      return output
    }
    navigator.mediaDevices.getUserMedia = media
    navigator.mediaDevices.getDisplayMedia = media
    navigator.mediaDevices.enumerateDevices = async () => []
  })
  const actionMap = {
    'trim-video': 'Trim video',
    'crop-video': 'Crop video',
    'video-screenshot': 'Capture this frame',
    'video-frame-extractor': 'Extract frames',
    'video-thumbnail-generator': 'Make thumbnails',
    'video-to-gif': 'Make GIF',
    'compress-video': 'Compress video',
    'resize-video': 'Resize video',
    'rotate-video': 'Rotate video',
    'video-speed-changer': 'Change speed',
    'mute-video': 'Remove sound',
    'extract-audio': 'Extract audio',
    'video-converter': 'Convert video',
    'audio-trimmer': 'Save the selection',
    'audio-converter': 'Convert',
    'audio-joiner': 'Join files',
    'audio-volume-changer': 'Change volume',
    'normalize-audio': 'Normalize',
    'audio-fade': 'Apply fades',
    'reverse-audio': 'Reverse',
    'stereo-to-mono': 'Convert to mono',
    'audio-silence-remover': 'Remove silence',
    'audio-speed-changer': 'Change speed',
    'audio-tempo-changer': 'Change tempo',
    'audio-pitch-shifter': 'Change pitch',
    'binaural-beats-generator': 'Make binaural beats',
    'dtmf-tone-generator': 'Make tones'
  }
  const testMedia = async id => {
    const record = id.endsWith('-recorder')
    const isVideo = id.includes('video') || ['media-inspector', 'extract-audio'].includes(id)
    if (record) {
      if (id === 'webcam-recorder') await btn('Start camera').click()
      await btn('Start recording').click()
      const stop = btn(id === 'voice-recorder' ? 'Stop' : 'Stop and save')
      await stop.waitFor()
      await page.waitForTimeout(1100)
      await stop.click()
    } else if (!id.endsWith('-generator') || ['video-thumbnail-generator', 'audio-waveform-generator'].includes(id)) {
      await upload(isVideo ? video : id === 'audio-joiner' ? [tone, tone2] : tone)
    }
    if (id === 'binaural-beats-generator') await edit('Length', 0.5)
    if (id === 'resize-video') await select('New size', 'A percentage')
    if (id === 'video-converter') await select('Convert to', /WebM/)
    if (['trim-video', 'audio-trimmer'].includes(id)) await edit('End', 2)
    if (id === 'crop-video') await edit('Width', 160)
    if (id === 'audio-inspector') {
      await visible('Peak level')
      await visible(/48,?000 Hz/)
      return '48kHz and peak level'
    }
    if (id.endsWith('-inspector')) {
      await visible('Video codec')
      await visible(/320.*180/)
      return 'video codec & 320x180 resolution'
    }
    if (actionMap[id]) await btn(actionMap[id]).click()
    const output = await download(id === 'voice-recorder' ? 'Download as WAV' : id === 'video-screenshot' ? /^Download .*\.(png|jpe?g|webp)$/i : ['audio-waveform-generator', 'audio-spectrogram'].includes(id) ? 'Download PNG' : 'Download')
    const metadata = probe(output),
      v = metadata.streams.find(s => s.codec_type === 'video'),
      a = metadata.streams.find(s => s.codec_type === 'audio'),
      d = Number(metadata.format.duration)
    if (['video-frame-extractor', 'video-thumbnail-generator', 'video-screenshot', 'audio-spectrogram', 'audio-waveform-generator', 'video-to-gif'].includes(id)) {
      assert.ok(v?.width > 0 && v.height > 0)
      if (id === 'video-to-gif') assert.equal(v.codec_name, 'gif')
    } else {
      if ((isVideo && id !== 'extract-audio') || id === 'screen-recorder' || id === 'webcam-recorder') assert.ok(v?.width > 0)
      else assert.ok(a?.channels >= 1)
      if (!record) assert.ok(d > 0)
    }
    if (id === 'rotate-video') assert.ok(Math.abs(v.side_data_list?.[0].rotation) === 90 || v.width === 180)
    if (id === 'resize-video') assert.equal(v.width, 160)
    if (id === 'crop-video') assert.equal(v.width, 160)
    if (id === 'video-converter') assert.match(output, /\.webm$/)
    if (id === 'mute-video') assert.equal(a, undefined)
    if (id === 'extract-audio') assert.equal(v, undefined)
    if (id === 'stereo-to-mono') assert.equal(a.channels, 1)
    if (id === 'audio-silence-remover') assert.ok(d >= 1.9 && d < 2.8)
    const expected = {
      'trim-video': 2,
      'audio-trimmer': 2,
      'audio-joiner': 6,
      'audio-tempo-changer': 2.5,
      'audio-speed-changer': 2,
      'video-speed-changer': 1.5,
      'binaural-beats-generator': 30
    } [id]
    if (expected) assert.ok(Math.abs(d - expected) < .15)
    return [v?.codec_name, v?.width, a?.codec_name, a?.channels, d].join(' ')
  }
  const testFiles = async id => {
    switch (id) {
      case 'create-zip':
        await upload([alpha, beta])
        await btn('Create ZIP').click()
        await validateZip(await download('Download'))
        break
      case 'zip-viewer':
        await upload(origZip)
        await btn('Preview alpha.txt').click()
        await visible(text)
        break
      case 'extract-zip':
        await upload(origZip)
        assert.equal(fs.readFileSync(await download('Save alpha.txt'), 'utf8'), text)
        break
      case 'file-info-viewer':
        await upload(origZip)
        await visible('Matches')
        await visible(/ZIP archive/i)
        break
      case 'file-type-checker':
        await upload({
          name: 'sample.jpg',
          mimeType: 'image/jpeg',
          buffer: fs.readFileSync(origZip)
        })
        await visible('Wrong extension')
        await validateZip(await download('Download'), 'alpha.txt')
        break
      case 'compare-files':
        await upload([alpha, beta])
        await visible('Different')
        break
      default: {
        if (id === 'batch-rename-files') {
          await page.locator('input[aria-label="Choose files"]').setInputFiles([alpha, beta])
          await edit('New name', 'new-{name}')
          await validateZip(await download('Download renamed copies (ZIP)'), 'new-alpha.txt')
        } else {
          await page.locator('input[webkitdirectory]').setInputFiles(dir)
          const csv = fs.readFileSync(await download(id === 'duplicate-file-finder' ? 'Full report (CSV)' : 'CSV'), 'utf8')
          assert.match(csv, /alpha.txt/)
          assert.match(csv, /gamma.txt/)
          if (id === 'duplicate-file-finder') assert.doesNotMatch(csv, /beta.txt/)
          else assert.match(csv, /beta.txt/)
        }
      }
    }
  }
  const testUtility = async id => {
    switch (id) {
      case 'scientific-calculator':
        await edit('Expression', '5! + 3^2 - sqrt(16)')
        await click('equals')
        await visible('Ans = 125')
        break
      case 'qr-code-scanner':
        await click('Photo or screenshot')
        const qr = 'Filezard generated test code'
        await upload({
          name: 'test-qr.png',
          mimeType: 'image/png',
          buffer: await QRCode.toBuffer(qr)
        })
        assert.equal(await page.getByLabel('Full text in the code').inputValue(), qr)
        break
      case 'countdown-timer':
        await edit('Minutes', 0)
        await edit('Seconds', 1)
        await click('Start')
        await visible('Time is up!')
        await click('Reset')
        break
      case 'stopwatch':
        await click('Start')
        await page.waitForTimeout(250)
        await click('Lap')
        await click('Stop')
        assert.match(fs.readFileSync(await download('Download CSV'), 'utf8'), /Lap.*Total/i)
        break
      case 'pomodoro-timer':
        await click('Start focus')
        await click('Pause')
        await click('Skip')
        await btn('Start short break').waitFor()
        break
      case 'countdown-to-date':
        await edit('Event name', 'Test date')
        await visible('Until Test date')
        break
      case 'world-clock':
        await click('Remove New York')
        await page.getByLabel('Add a city or time zone').first().fill('Paris')
        await page.getByRole('option', {
          name: /Paris/
        }).first().click()
        await btn('Remove Paris').waitFor()
        break
      case 'tone-generator':
        await click('Up 1 hertz')
        assert.equal(await page.getByLabel('Exact frequency').inputValue(), '441')
        await click('Play tone')
        await click('Stop')
        break
      case 'noise-generator':
        await click('Play')
        await page.getByRole('radio', {
          name: /Pink noise/i
        }).click()
        await click('Stop')
        break
      case 'metronome':
        await click('Faster by 5')
        assert.equal(await page.getByLabel('Tempo in beats per minute').inputValue(), '105')
        await click('Start')
        await click('Stop')
        break
      case 'webcam-photo':
        await click('Start camera')
        await page.waitForFunction(() => document.querySelector('main video')?.videoWidth > 0)
        await click('Take photo')
        const shot = await download(/^Download .*\.(jpg|png|jpeg|webp)$/i)
        const size = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'json', shot], {
          windowsHide: true
        })).streams[0]
        assert.deepEqual(size, {
          width: 320,
          height: 180
        })
        break
      default:
        throw Error('No test for ' + id)
    }
  }
  const testBusiness = async id => {
    await btn('Fill with example').click()
    const f = await download('Download PDF')
    const pdf = await PDFDocument.load(fs.readFileSync(f))
    assert.ok(pdf.getPageCount() > 0)
    return pdf.getPageCount() + ' pages, ' + fs.statSync(f).size + ' bytes'
  }
  const save = async name => fs.readFileSync(await download(name), 'utf8')
  const savePng = async () => {
    const bytes = fs.readFileSync(await download('Download PNG'))
    assert.equal(bytes.toString('ascii', 1, 4), 'PNG')
    assert.ok(bytes.readUInt32BE(16) > 10 && bytes.readUInt32BE(20) > 10)
  }
  await page.addInitScript(() => {
    navigator.clipboard.writeText = async value => {
      window.lastCopy = value
    }
  })
  const textTest = async id => {
    if (['markdown-editor', 'markdown-preview', 'markdown-to-html'].includes(id)) {
      await edit('Markdown', '# Heading\n\n**Strong** text')
      await page.waitForTimeout(500)
      assert.match(await save(id === 'markdown-to-html' ? 'Download' : 'Download .html'), /<strong>Strong<\/strong>/)
    } else if (id.endsWith('-diff')) {
      const type = id === 'markdown-diff' ? 'Markdown' : 'text'
      await edit('Original ' + type, 'first line\nbefore\n')
      await edit('Changed ' + type, 'first line\nafter\n')
      const patch = await save('Download .patch')
      assert.match(patch, /-before/)
      assert.match(patch, /\+after/)
    } else {
      await edit('Your text', 'Abc123')
      await page.evaluate(() => {
        window.lastCopy = null
      })
      await click(/^Copy /)
      const copy = await page.evaluate(() => window.lastCopy)
      assert.ok(copy && copy !== 'Abc123' && Array.from(copy).length >= 6)
    }
  }
  const dataTest = async id => {
    if (id.startsWith('csv-')) {
      await edit('CSV data', 'Name,Count\nData1,12\nData2,13\n')
      if (id === 'csv-chart-maker') return savePng()
      if (id === 'csv-editor') {
        await btn('Actions for row 1').click()
        await page.getByRole('menuitem', {
          name: 'Delete row'
        }).click()
        assert.doesNotMatch(await save('Download CSV'), /Data1/)
      } else assert.match(await save('Download CSV'), /Data1,12/)
    } else if (id === 'json-editor') {
      await edit('JSON', '{ "val": 55 }')
      await click('Minify')
      assert.equal((await save('Download')).trim(), '{"val":55}')
    } else if (id === 'json-viewer') {
      await edit('JSON', '{"hello":"TestValue"}')
      await visible(/TestValue/)
    } else {
      await edit('Original JSON', '{"a":1}')
      await edit('Changed JSON', '{"a":2}')
      const patch = JSON.parse(await save('Download JSON Patch'))
      assert.ok(patch.some(item => item.op === 'replace' && item.path === '/a' && item.value === 2))
    }
  }
  const devTest = async id => {
    switch (id) {
      case 'regex-tester':
        await edit('Regular expression', '[0-9]+')
        await edit('Test text', 'a12 b34')
        await page.locator('main mark[title="Match 2"]').waitFor()
        break
      case 'regex-pattern-library':
        await edit('Search patterns', 'email')
        await edit('Test text (optional)', 'someone@example.test')
        await visible('1 match')
        break
      case 'unix-timestamp-converter':
        await edit('Timestamp or date', '1704067200')
        await visible(/2024-01-01/)
        break
      case 'morse-code-translator':
        await edit('Text or Morse code', 'SOS')
        assert.match(await save('Download'), /\.\.\. --- \.\.\./)
        break
      case 'html-playground':
      case 'css-playground':
      case 'javascript-playground': {
        const [name, src] = id === 'html-playground' ? ['HTML', '<h1>Demo123</h1>'] : id === 'css-playground' ? ['CSS', 'body{color:red}/* Demo123 */'] : ['JavaScript', 'console.log("Demo123")']
        await edit(name, src)
        await click('Run')
        assert.match(await save('Download .html'), /Demo123/)
        break
      }
      case 'http-client':
        await edit('URL', base + 'ads.txt')
        await click('Send')
        assert.equal((await save('Download body')).trim(), fs.readFileSync('public/ads.txt', 'utf8').trim())
        break
      case 'http-status':
        await edit('Search by code, name or meaning', '404')
        await visible(/Not Found/i)
        break
      case 'mime-lookup':
        await edit('Search by extension, type or description', 'png')
        await visible('image/png')
        break
      case 'http-headers-reference':
        await edit('Search headers by name or purpose', 'Content-Type')
        await visible('Content-Type')
        break
      case 'git-commands':
        await edit('Search by task or command', 'status')
        await visible(/git status/)
        break
      case 'ascii-table':
        await edit('Search by character, number or name', '65')
        await visible('01000001')
        break
      case 'gitignore-generator':
        await edit('Your own rules (optional)', '*.generated')
        assert.match(await save('Download .gitignore'), /\*\.generated/)
        break
      case 'browser-info':
        assert.match(await save('Download as text'), /Chrome/)
        break
      case 'keyboard-tester':
        await page.locator('main [tabindex="0"]:not(button,a)').first().press('t')
        await visible('KeyT')
        break
      case 'hex-viewer':
        await upload({
          buffer: Buffer.from('ABC'),
          name: 'test.txt',
          mimeType: 'text/plain'
        })
        assert.match(await save('Download dump'), /41 42 43/)
        break
      default:
        throw Error('No test for ' + id)
    }
  }
  const designTest = async id => {
    switch (id) {
      case 'color-picker':
      case 'color-converter':
        await edit(id === 'color-picker' ? 'Colour code' : 'Colour in any format', '#ddaaaa')
        await click('Copy RGB')
        assert.match(await page.evaluate(() => window.lastCopy), /221.*170.*170/)
        break
      case 'svg-viewer':
        await click('Try an example')
        await savePng()
        break
      case 'type-scale-generator':
        await edit('Variable name', 'test-type')
        assert.match(await save('Download'), /--test-type/)
        break
      case 'font-pairing-generator':
        await edit('Heading size', 46)
        assert.match(await save('Download'), /font-family/)
        break
      default:
        throw Error('No test for ' + id)
    }
  }

  const pass = 'correct example for tool testing',
    message = 'Local synthetic fixture text'
  let encryptedFile, encryptedText
  const securityTest = async id => {
    switch (id) {
      case 'totp-generator':
        await click('Create a new secret')
        await click('Copy code')
        const code = await page.evaluate(() => window.lastCopy)
        assert.ok(/^\d{6}$/.test(code))
        await edit('Check a code', code)
        await visible('This code is valid right now.')
        break
      case 'rsa-key-generator':
      case 'ssh-key-generator':
      case 'key-pair-generator':
        await click(/^Generate .*key/i)
        await btn('Generate a new key').waitFor()
        assert.ok(await page.locator('main textarea[readonly]:visible').count() >= 2)
        break
      case 'encrypt-text':
        await edit('Text to encrypt', message)
        await edit('Password', pass)
        await edit('Confirm password', pass)
        await click('Encrypt')
        encryptedText = await save('Download')
        assert.ok(encryptedText.length > message.length)
        break
      case 'decrypt-text':
        await edit('Encrypted text', encryptedText)
        await edit('Password', pass)
        await click('Decrypt')
        assert.equal(await save('Download'), message)
        break
      case 'encrypt-file':
        await upload({
          name: 'generated.txt',
          buffer: Buffer.from(message),
          mimeType: 'text/plain'
        })
        await edit('Password', pass)
        await edit('Confirm password', pass)
        encryptedFile = await download('Encrypt and download')
        assert.ok(fs.statSync(encryptedFile).size > message.length)
        break
      case 'decrypt-file':
        await upload(encryptedFile)
        await edit('Password', pass)
        assert.equal(await save('Decrypt and download'), message)
        break
      default:
        throw Error('No test for ' + id)
    }
  }

  const fixture = async (name = 'test.pdf', words = 'Filezard QA', blank = false) => {
    const doc = await PDFDocument.create()
    for (const w of [340, 360]) {
      const p = doc.addPage([w, 480])
      p.drawText(words, {
        x: 40,
        y: 420,
        size: 20
      })
    }
    if (blank) doc.addPage([340, 480])
    return {
      name,
      mimeType: 'application/pdf',
      buffer: Buffer.from(await doc.save())
    }
  }
  const pdf = await fixture(),
    secondPdf = await fixture('changed.pdf', 'Updated in QA'),
    withBlank = await fixture('blank.pdf', 'Filezard QA', true)
  const png = c => {
    const path = join(root, c + '.png')
    execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=' + c + ':s=300x200', '-frames:v', '1', path], {
      windowsHide: true
    })
    return path
  }
  const image1 = png('orange'),
    image2 = png('lime')
  const enter = async (id, category) => {
    if (['text-favicon', 'text-to-pdf', 'markdown-to-pdf', 'html-to-pdf'].includes(id)) await page.locator('main .MuiPaper-root').first().waitFor()
    else if (id === 'compare-pdf') {
      await upload(pdf)
      await page.waitForTimeout(400)
      await page.locator('main input[type=file]').last().setInputFiles(secondPdf)
    } else if (id === 'compare-images') await upload([image1, image2])
    else if (category === 'image') await upload(image1)
    else await upload(id === 'remove-blank-pdf-pages' ? withBlank : pdf)
  }
  const checkImage = async bytes => {
    const size = await page.evaluate(async data => {
      const img = await createImageBitmap(new Blob([data]))
      const size = [img.width, img.height]
      img.close()
      return size
    }, new Uint8Array(bytes))
    assert.ok(size[0] > 10 && size[1] > 10)
  }
  const bytes = async name => fs.readFileSync(await download(name))
  const validate = async (name, n) => {
    const doc = await PDFDocument.load(await bytes(name))
    if (n) assert.equal(doc.getPageCount(), n)
    else assert.ok(doc.getPageCount() >= 1)
    return doc
  }
  const drag = async () => {
    const canvas = page.locator('main canvas').first()
    await canvas.scrollIntoViewIfNeeded()
    const b = await canvas.boundingBox()
    await page.mouse.move(b.x + .1 * b.width, b.y + .1 * b.height)
    await page.mouse.down()
    await page.mouse.move(b.x + .75 * b.width, b.y + .25 * b.height, {
      steps: 10
    })
    await page.mouse.up()
  }
  const testExtra = async id => {
    switch (id) {
      case 'redact-image':
        await click('Add a box')
        await checkImage(await bytes(/^Download redacted/))
        break
      case 'text-favicon':
        await edit('Letters or emoji', 'X')
        assert.match((await bytes('favicon.svg')).toString(), /svg/)
        break
      case 'image-viewer':
        await click('Turn the view (R)')
        await page.locator('main img[style*="rotate(90deg)"]').first().waitFor()
        break
      case 'compare-images':
        await click('Differences')
        await checkImage(await bytes('Download the difference picture'))
        break
      case 'organize-pdf-pages':
        await click('Delete page 1')
        await validate(/^Save PDF/, 1)
        break
      case 'reorder-pdf-pages':
        await click('Reverse all')
        const doc = await validate(/^Save PDF/, 2)
        assert.equal(doc.getPage(0).getWidth(), 360)
        break
      case 'pdf-page-studio':
        await click('Copy page 1')
        await validate(/^Save PDF/, 3)
        break
      case 'remove-blank-pdf-pages':
        await click('Remove blank pages')
        await validate('Download', 2)
        break
      case 'annotate-pdf':
      case 'sign-pdf':
        await click(id === 'annotate-pdf' ? 'Highlight' : 'Draw')
        await page.waitForTimeout(300)
        await drag()
        await validate('Save & Download PDF', 2)
        break
      case 'pdf-viewer':
        await click('Next page')
        await page.waitForFunction(() => document.querySelector('[aria-label="Page number"]')?.value === '2' || Array.from(document.querySelectorAll('main input')).some(i => i.value === '2'), null, {
          timeout: 3000
        })
        break
      case 'pdf-presentation':
        await click('Start presentation')
        await page.locator('canvas[aria-label="Page 1"]').waitFor()
        await page.keyboard.press('ArrowRight')
        await page.locator('canvas[aria-label="Page 2"]').waitFor()
        await click('End the presentation')
        break
      case 'pdf-screenshot':
        await checkImage(await bytes('Download PNG'))
        break
      case 'compare-pdf':
        await click('Compare the text')
        await visible(/Changes on pages 1, 2/)
        break
      case 'pdf-to-html':
        await click('Convert to HTML')
        assert.match((await bytes('Download HTML')).toString(), /<html/i)
        break
      case 'text-to-pdf':
      case 'html-to-pdf':
      case 'markdown-to-pdf':
        await click('Try an example')
        await validate(/^Download PDF \(/)
        break
      case 'pdf-to-jpg':
      case 'pdf-to-png':
      case 'pdf-to-webp': {
        const zip = await JSZip.loadAsync(await bytes('Download all (ZIP)'))
        assert.equal(Object.keys(zip.files).length, 2)
        for (const entry of Object.values(zip.files)) {
          assert.ok(entry.name.endsWith(id.slice(7)))
          await checkImage(await entry.async('nodebuffer'))
        }
        break
      }
      case 'change-pdf-password':
      case 'restrict-pdf': {
        const p = page.locator('main input[type=password]')
        await p.nth(0).fill('local-test-password')
        await p.nth(1).fill('local-test-password')
        assert.match((await bytes(id === 'change-pdf-password' ? 'Change Password & Download' : 'Restrict & Download')).toString('latin1'), /\/Encrypt\b/)
        break
      }
      case 'redact-pdf':
        await edit('Words or phrases to redact (one per line)', 'Filezard')
        await click('Mark every match')
        await validate(/^Redact .*download/i, 2)
        break
      default:
        throw Error('No test for ' + id)
    }
  }
  const tests = {
    media: testMedia, files: testFiles, utility: testUtility, calc: testUtility,
    business: testBusiness, text: textTest, data: dataTest, dev: devTest,
    design: designTest, security: securityTest, pdf: testExtra, image: testExtra,
  }
  const failures = []
  const selected = only.size ? tools.filter(t => only.has(t.id)) : tools
  if (only.size) assert.equal(selected.length, only.size, 'Unrecognized workflow ID')
  for (const { id, category } of selected) {
    try {
      await nav(id)
      if (category === 'image' || category === 'pdf') await enter(id, category)
      const result = await tests[category](id)
      assert.deepEqual(errors.splice(0), [])
      console.log('PASS', id, result || '')
    } catch (error) {
      console.error('FAIL', id, error, errors.splice(0))
      failures.push(id)
    }
  }
  console.log(selected.length - failures.length + ' of ' + selected.length + ' workflows passed.')
  assert.deepEqual(failures, [])
} finally {
  await browser?.close()
  await server.close()
  if (dirname(root) === temp && basename(root).startsWith('filezard-workflows-')) {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 })
  }
}
