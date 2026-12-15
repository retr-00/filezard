import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as specs from './image-resize.js'
import {
  sizeFor, blurRadius, layoutImage, planImage, drawPlan, canvasFilterWorks, socialImageResizer, profilePictureCropper, instagramStoryResizer,
  youtubeThumbnailResizer, PREVIEW_SIDE, MIN_SIDE, MAX_SIDE,
} from './image-resize.js'
import { IMAGE_SIZES, SIZE_NOTES } from './platform-data.js'
import { specValues, visibleOptions } from '../util.js'

/** A stand-in for a 2D canvas context that records what is drawn. */
function recorder() {
  const calls = []
  const state = {}
  const ctx = new Proxy(state, {
    get(target, prop) {
      if (prop === 'calls') return calls
      if (prop in target) return target[prop]
      return (...args) => { calls.push([prop, ...args]) }
    },
    set(target, prop, value) {
      calls.push(['set', prop, value])
      target[prop] = value
      return true
    },
  })
  return { ctx, calls }
}

const PAGES = {
  instagramPostResizer: 'instagram-post',
  instagramStoryResizer: 'story',
  xPostImageResizer: 'x-post',
  xHeaderResizer: 'x-header',
  linkedinPostImageResizer: 'linkedin-post',
  linkedinBannerResizer: 'linkedin-banner',
  youtubeThumbnailResizer: 'youtube-thumbnail',
  youtubeBannerResizer: 'youtube-banner',
  profilePictureCropper: 'profile',
}

test('platform sizes are sane, unique and labelled with their pixels', () => {
  const values = IMAGE_SIZES.map(s => s.value)
  assert.equal(new Set(values).size, values.length)
  for (const size of IMAGE_SIZES) {
    assert.ok(size.width >= MIN_SIDE && size.width <= MAX_SIDE && size.height >= MIN_SIDE && size.height <= MAX_SIDE, size.value)
    assert.ok(size.label.includes(`${size.width} × ${size.height}`), size.label)
    assert.ok(['official', 'derived', 'convention'].includes(size.source), size.value)
    assert.ok(size.groups.length > 0)
  }
  for (const group of Object.values(PAGES)) assert.ok(SIZE_NOTES[group], group)
})

test('output sizes, including clamped custom sizes', () => {
  assert.deepEqual(sizeFor({ size: 'x-header' }), { width: 1500, height: 500 })
  assert.deepEqual(sizeFor({ size: 'youtube-thumbnail-4k' }), { width: 3840, height: 2160 })
  assert.deepEqual(sizeFor({ size: 'linkedin-page-cover' }), { width: 1512, height: 256 })
  assert.deepEqual(sizeFor({ size: 'custom', width: 640.4, height: 360 }), { width: 640, height: 360 })
  assert.deepEqual(sizeFor({ size: 'custom', width: 2, height: 90000 }), { width: MIN_SIDE, height: MAX_SIDE })
  assert.deepEqual(sizeFor({ size: 'custom', width: '', height: 'x' }), { width: 1080, height: 1080 })
  assert.deepEqual(sizeFor({ size: 'nope' }), { width: IMAGE_SIZES[0].width, height: IMAGE_SIZES[0].height })
})

const SRC = { width: 2000, height: 1000 }
const OUT = { width: 1080, height: 1080 }
const WHITE = { type: 'fill', color: '#ffffff' }
const imageOf = ops => ops.find(op => op.type === 'image')

test('crop to fill: centred, moved and zoomed, on white', () => {
  assert.deepEqual(layoutImage(SRC, OUT, { fit: 'cover', focusX: 50, focusY: 50, zoom: 100 }), [WHITE, { type: 'image', x: -540, y: 0, w: 2160, h: 1080 }])
  assert.equal(imageOf(layoutImage(SRC, OUT, { fit: 'cover', focusX: 0, focusY: 50, zoom: 100 })).x, 0)
  assert.equal(imageOf(layoutImage(SRC, OUT, { fit: 'cover', focusX: 100, focusY: 50, zoom: 100 })).x, -1080)
  const zoomed = imageOf(layoutImage(SRC, OUT, { fit: 'cover', focusX: 50, focusY: 50, zoom: 200 }))
  assert.deepEqual(zoomed, { type: 'image', x: -1620, y: -540, w: 4320, h: 2160 })
  // Missing values fall back to a centred crop.
  assert.deepEqual(imageOf(layoutImage(SRC, OUT, {})), { type: 'image', x: -540, y: 0, w: 2160, h: 1080 })
})

test('fit inside a colour or a blurred copy', () => {
  assert.deepEqual(layoutImage(SRC, OUT, { fit: 'contain', background: '#123456' }), [
    { type: 'fill', color: '#123456' },
    { type: 'image', x: 0, y: 270, w: 1080, h: 540 },
  ])
  const radius = blurRadius(1080, 1080, 40)
  assert.equal(radius, 86)
  const [base, back, front] = layoutImage(SRC, OUT, { fit: 'blur', blur: 40 })
  assert.deepEqual(base, WHITE)
  assert.deepEqual(front, { type: 'image', x: 0, y: 270, w: 1080, h: 540 })
  assert.equal(back.blur, 86)
  // The blurred copy covers the frame plus twice the radius on every side.
  assert.ok(back.x <= -2 * radius + 1e-9 && back.y <= -2 * radius + 1e-9)
  assert.ok(back.x + back.w >= 1080 + 2 * radius - 1e-9 && back.y + back.h >= 1080 + 2 * radius - 1e-9)
  assert.ok(Math.abs(back.w / back.h - 2) < 1e-9) // same shape as the photo
})

test('circle cut is the last step', () => {
  const ops = layoutImage(SRC, OUT, { fit: 'cover', shape: 'circle' })
  assert.deepEqual(ops[ops.length - 1], { type: 'circle' })
})

test('the preview draws the same layout, smaller', () => {
  for (const size of ['story', 'instagram-landscape', 'youtube-banner', 'x-header']) {
    for (const fit of ['cover', 'contain', 'blur']) {
      const o = { size, fit, focusX: 30, focusY: 70, zoom: 140, blur: 40 }
      const full = planImage({ width: 4000, height: 3000 }, o, { scale: 1 })
      const preview = planImage({ width: 1200, height: 900 }, o, { scale: 0.3 })
      assert.deepEqual({ width: full.width, height: full.height }, sizeFor(o))
      assert.ok(Math.max(preview.width, preview.height) <= PREVIEW_SIDE)
      assert.deepEqual(preview.ops.map(op => op.type), full.ops.map(op => op.type))
      full.ops.forEach((op, i) => {
        const p = preview.ops[i]
        if (op.type !== 'image') return
        for (const [key, side] of [['x', 'width'], ['w', 'width'], ['y', 'height'], ['h', 'height']]) {
          assert.ok(Math.abs(op[key] / full[side] - p[key] / preview[side]) < 0.005, `${size} ${fit} ${key}`)
        }
      })
    }
  }
})

test('the transform returns the output size and a draw function', () => {
  const plan = socialImageResizer.transform({ width: 64, height: 48 }, specValues(socialImageResizer, { size: 'x-header' }), { scale: 1 })
  assert.equal(plan.width, 1500)
  assert.equal(plan.height, 500)
  const { ctx, calls } = recorder()
  plan.draw(ctx, { width: 64, height: 48 })
  // 64 × 48 scaled by 1500 / 64 is 1500 × 1125, centred in a frame 500 tall.
  assert.deepEqual(calls.filter(c => c[0] === 'drawImage')[0].slice(2), [0, -312.5, 1500, 1125])
})

test('drawing: fill, image, circle and both blur methods', () => {
  const source = { width: 2000, height: 1000 }
  const contain = recorder()
  drawPlan(contain.ctx, source, planImage(source, { size: 'instagram-square', fit: 'contain', background: '#abcdef' }), { blurFilter: true })
  assert.deepEqual(contain.calls.filter(c => c[0] !== 'set'), [
    ['fillRect', 0, 0, 1080, 1080],
    ['drawImage', source, 0, 270, 1080, 540],
  ])
  assert.ok(contain.calls.some(c => c[0] === 'set' && c[1] === 'fillStyle' && c[2] === '#abcdef'))

  const circle = recorder()
  drawPlan(circle.ctx, source, planImage(source, { size: 'profile-400', fit: 'cover', shape: 'circle' }), { blurFilter: true })
  assert.ok(circle.calls.some(c => c[0] === 'set' && c[1] === 'globalCompositeOperation' && c[2] === 'destination-in'))
  assert.ok(circle.calls.some(c => c[0] === 'ellipse' && c[1] === 200 && c[2] === 200 && c[3] === 200 && c[4] === 200))

  const filtered = recorder()
  drawPlan(filtered.ctx, source, planImage(source, { size: 'instagram-square', fit: 'blur', blur: 40 }), { blurFilter: true })
  assert.ok(filtered.calls.some(c => c[0] === 'set' && c[1] === 'filter' && c[2] === 'blur(86px)'))
  assert.equal(filtered.calls.filter(c => c[0] === 'drawImage').length, 2)

  // Without canvas filters the picture is shrunk on a second canvas, then stretched back.
  const small = recorder()
  const made = []
  const withDocument = {
    ...source,
    ownerDocument: { createElement: tag => { const canvas = { tag, getContext: () => small.ctx }; made.push(canvas); return canvas } },
  }
  const fallback = recorder()
  drawPlan(fallback.ctx, withDocument, planImage(source, { size: 'instagram-square', fit: 'blur', blur: 40 }), { blurFilter: false })
  assert.equal(made.length, 1)
  assert.equal(made[0].tag, 'canvas')
  assert.ok(made[0].width > 0 && made[0].width < 100)
  assert.ok(small.calls.some(c => c[0] === 'drawImage'))
  assert.ok(!fallback.calls.some(c => c[1] === 'filter'))
  assert.equal(fallback.calls.filter(c => c[0] === 'drawImage')[0][1], made[0])
})

test('each platform page lists only its own sizes', () => {
  for (const [name, group] of Object.entries(PAGES)) {
    const spec = specs[name]
    const sizes = IMAGE_SIZES.filter(s => s.groups.includes(group)).map(s => s.value)
    const sizeOption = spec.options.find(o => o.key === 'size')
    if (sizes.length === 1) {
      assert.equal(sizeOption, undefined, name)
      assert.equal(spec.fixed.size, sizes[0])
    } else {
      assert.deepEqual(sizeOption.choices.map(c => c.value), sizes, name)
      assert.match(sizeOption.help, /Checked/)
    }
    const keys = visibleOptions(spec).map(o => o.key)
    assert.ok(!keys.includes('width') && !keys.includes('height'), name)
    assert.equal(keys.includes('shape'), name === 'profilePictureCropper', name)
    const plan = spec.transform({ width: 800, height: 600 }, specValues(spec), { scale: 1 })
    assert.deepEqual({ width: plan.width, height: plan.height }, sizeFor(specValues(spec)))
    assert.ok(spec.output.suffix.startsWith('_'))
  }
  // JPEG everywhere (every platform accepts it, files stay small), except the round profile picture.
  for (const name of Object.keys(PAGES)) assert.equal(specs[name].output.type, name === 'profilePictureCropper' ? 'image/png' : 'image/jpeg', name)
  assert.equal(socialImageResizer.output.type, 'image/jpeg')
  assert.equal(specValues(instagramStoryResizer).fit, 'blur')
})

test('a shrunk preview blurs by the same share of the picture as the download', () => {
  const source = { width: 320, height: 200 }
  const radius = blurRadius(3840, 2160, 40)
  assert.equal(radius, 173)
  const plan = planImage(source, { size: 'youtube-thumbnail-4k', fit: 'blur', blur: 40 })
  const full = recorder()
  drawPlan(full.ctx, source, plan, { blurFilter: true })
  assert.ok(full.calls.some(c => c[0] === 'set' && c[1] === 'filter' && c[2] === 'blur(173px)'))
  // The shell draws a 3840 px preview 1200 px wide after ctx.scale(0.3125); filter radii do not shrink with it.
  const preview = recorder()
  drawPlan(preview.ctx, source, plan, { blurFilter: true, scale: 0.3125 })
  assert.ok(preview.calls.some(c => c[0] === 'set' && c[1] === 'filter' && c[2] === 'blur(54.0625px)'))

  // The page's transform passes the shell's drawInfo.scale on. A stand-in canvas whose blur works:
  const probe = { filter: '', fillStyle: '', fillRect() {}, getImageData: () => ({ data: [0, 0, 0, 255] }) }
  assert.equal(canvasFilterWorks({ filter: 'none', canvas: { ownerDocument: { createElement: () => ({ getContext: () => probe }) } } }), true)
  const o = specValues(youtubeThumbnailResizer, { fit: 'blur', blur: 40 })
  const page = youtubeThumbnailResizer.transform(source, o, { scale: 1, preview: true })
  assert.deepEqual({ width: page.width, height: page.height }, { width: 3840, height: 2160 })
  const shrunk = recorder()
  page.draw(shrunk.ctx, source, { scale: 0.3125 })
  assert.ok(shrunk.calls.some(c => c[0] === 'set' && c[1] === 'filter' && c[2] === 'blur(54.0625px)'))
  const download = recorder()
  page.draw(download.ctx, source, { scale: 1 })
  assert.ok(download.calls.some(c => c[0] === 'set' && c[1] === 'filter' && c[2] === 'blur(173px)'))
})

test('the general resizer shows custom sizes and the right controls for each fit', () => {
  const keys = values => visibleOptions(socialImageResizer, specValues(socialImageResizer, values)).map(o => o.key)
  assert.deepEqual(keys({}), ['size', 'fit', 'focusX', 'focusY', 'zoom'])
  assert.deepEqual(keys({ size: 'custom', fit: 'contain' }), ['size', 'width', 'height', 'fit', 'background'])
  assert.deepEqual(keys({ fit: 'blur' }), ['size', 'fit', 'blur'])
  assert.equal(specValues(socialImageResizer).shape, 'square')
})
