import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cssBlob, blobRadius, morphTarget } from './blob.js'
import { specValues } from '../util.js'

test('each edge’s two radii add up to 100%', () => {
  assert.equal(blobRadius({ top: 30, right: 60, bottom: 70, left: 40 }), '30% 70% 30% 70% / 40% 60% 40% 60%')
  assert.equal(blobRadius({ top: 0, right: 100, bottom: 50, left: 50 }), '0% 100% 50% 50% / 50% 100% 0% 50%')
  const radius = blobRadius({ top: 38, right: 32, bottom: 64, left: 57 })
  const [h, v] = radius.split(' / ').map(s => s.split(' ').map(p => parseInt(p, 10)))
  assert.equal(h[0] + h[1], 100, 'top edge')
  assert.equal(h[2] + h[3], 100, 'bottom edge')
  assert.equal(v[1] + v[2], 100, 'right edge')
  assert.equal(v[0] + v[3], 100, 'left edge')
})

test('default blob CSS', () => {
  const out = cssBlob.render(specValues(cssBlob))
  assert.equal(out.code[0].text, '.blob {\n  width: 300px;\n  height: 300px;\n  border-radius: 38% 62% 36% 64% / 57% 32% 68% 43%;\n  background: linear-gradient(135deg, #8b5cf6, #ec4899);\n}')
  assert.equal(out.previewStyle.borderRadius, '38% 62% 36% 64% / 57% 32% 68% 43%')
})

test('animation adds keyframes that morph to a second shape', () => {
  const out = cssBlob.render(specValues(cssBlob, { animate: true, duration: 6 }))
  assert.match(out.code[0].text, /animation: blob-morph 6s ease-in-out infinite;/)
  assert.match(out.code[0].text, /@keyframes blob-morph \{\n  0%, 100% \{ border-radius: 38% 62% 36% 64% \/ 57% 32% 68% 43%; \}\n  50% \{ border-radius: [^;]+; \}\n\}$/)
  assert.equal(out.previewStyle.animation, undefined, 'the preview has no keyframes, so no animation')
  assert.deepEqual(morphTarget({ top: 38, right: 32, bottom: 64, left: 57 }), { top: 43, right: 38, bottom: 68, left: 64 })
})

test('shuffle stays inside the box', () => {
  for (let i = 0; i < 20; i++) {
    const next = cssBlob.randomize(specValues(cssBlob))
    for (const k of ['top', 'right', 'bottom', 'left']) assert.ok(next[k] >= 15 && next[k] <= 85)
  }
})
