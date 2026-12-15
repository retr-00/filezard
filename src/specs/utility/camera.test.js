import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cameraErrorMessage, cameraUnavailableReason, applyPhotoFilter, photoFilename, videoConstraints, PHOTO_FILTERS } from './camera.js'

test('camera errors in plain words', () => {
  assert.match(cameraErrorMessage({ name: 'NotAllowedError' }), /blocked/)
  assert.match(cameraErrorMessage({ name: 'SecurityError' }), /blocked/)
  assert.match(cameraErrorMessage({ name: 'NotFoundError' }), /No camera was found/)
  assert.match(cameraErrorMessage({ name: 'NotReadableError' }), /Another app/)
  assert.match(cameraErrorMessage({ name: 'OverconstrainedError' }), /lower resolution/)
  assert.equal(cameraErrorMessage({ name: 'Unsupported', message: 'Custom reason.' }), 'Custom reason.')
  assert.match(cameraErrorMessage(new TypeError('x')), /could not be started/)
  assert.match(cameraErrorMessage(undefined), /could not be started/)
  assert.match(cameraUnavailableReason({ secure: false, hasMediaDevices: true }), /https/)
  assert.match(cameraUnavailableReason({ secure: true, hasMediaDevices: false }), /This browser cannot use a camera/)
  assert.equal(cameraUnavailableReason({ secure: true, hasMediaDevices: true }), '')
})

const pixel = (...rgba) => ({ data: new Uint8ClampedArray(rgba), width: 1, height: 1 })

test('photo filters match the CSS filter matrices', () => {
  // grayscale(1): 0.2126 × 255 = 54.2 on every channel.
  assert.deepEqual([...applyPhotoFilter(pixel(255, 0, 0, 255), 'gray').data], [54, 54, 54, 255])
  // sepia(1) on (10, 20, 30): 24.98, 22.25, 17.33.
  assert.deepEqual([...applyPhotoFilter(pixel(10, 20, 30, 128), 'sepia').data], [25, 22, 17, 128])
  // contrast(1.5): (100 − 127.5) × 1.5 + 127.5 = 86.25; 255 overflows and is clamped.
  assert.deepEqual([...applyPhotoFilter(pixel(100, 200, 255, 255), 'contrast').data], [86, 236, 255, 255])
  assert.deepEqual([...applyPhotoFilter(pixel(10, 20, 30, 40), 'invert').data], [245, 235, 225, 40])
  assert.deepEqual([...applyPhotoFilter(pixel(10, 20, 30, 40), 'none').data], [10, 20, 30, 40])
  assert.deepEqual(PHOTO_FILTERS.map(f => f.value), ['none', 'gray', 'sepia', 'contrast', 'invert'])
})

test('photo file names and camera constraints', () => {
  assert.equal(photoFilename(new Date(2026, 11, 8, 15, 30, 45), 'png'), 'webcam-2026-12-08-153045.png')
  assert.equal(photoFilename(new Date(2026, 0, 2, 3, 4, 5), 'jpg', 1), 'webcam-2026-01-02-030405-2.jpg')
  assert.deepEqual(videoConstraints({ deviceId: 'abc', resolution: '1920x1080' }), { deviceId: { exact: 'abc' }, width: { ideal: 1920 }, height: { ideal: 1080 } })
  assert.deepEqual(videoConstraints({ facingMode: 'environment' }), { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } })
})
