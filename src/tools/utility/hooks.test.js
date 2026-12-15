// The camera and microphone guards in hooks.js. captureGate is plain JavaScript; the hooks run
// on a small stand-in for React (one component; effects run once on mount and clean up on
// unmount), because Node has no DOM renderer. A module hook points hooks.js's "react" at it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'

const STAND_IN = `
const s = { hooks: [], i: 0, component: null }
export function useState(init) {
  const i = s.i++
  if (!(i in s.hooks)) s.hooks[i] = { value: typeof init === 'function' ? init() : init }
  const h = s.hooks[i]
  return [h.value, v => { h.value = typeof v === 'function' ? v(h.value) : v }]
}
export function useRef(init) {
  const i = s.i++
  if (!(i in s.hooks)) s.hooks[i] = { current: init }
  return s.hooks[i]
}
export function useCallback(fn) {
  const i = s.i++
  if (!(i in s.hooks)) s.hooks[i] = { fn }
  return s.hooks[i].fn
}
export function useEffect(effect) {
  const i = s.i++
  if (!(i in s.hooks)) s.hooks[i] = { effect, ran: false, cleanup: null }
}
export function render() {
  s.i = 0
  const out = s.component()
  for (const h of s.hooks) if (h.effect && !h.ran) { h.ran = true; h.cleanup = h.effect() || null }
  return out
}
export function mount(component) { s.hooks = []; s.component = component; return render() }
export function unmount() { for (const h of s.hooks) if (typeof h.cleanup === 'function') h.cleanup() }
export default { useState, useRef, useCallback, useEffect }
`
const standIn = `data:text/javascript,${encodeURIComponent(STAND_IN)}`
register(`data:text/javascript,${encodeURIComponent(`export async function resolve(specifier, context, next) {
  return specifier === 'react' ? { url: ${JSON.stringify(standIn)}, shortCircuit: true } : next(specifier, context)
}`)}`)
const { captureGate, stopStream, useCameraStream, useCaptureGate } = await import('./hooks.js')
const React = await import(standIn)

/** A fake camera stream whose tracks remember being stopped. */
let made = 0
function fakeStream() {
  const track = { stopped: false, stop() { this.stopped = true } }
  return { id: ++made, track, getTracks: () => [track] }
}
const isOn = stream => !stream.track.stopped

/** getUserMedia that waits until the test answers the "permission prompt". */
function fakeDevices() {
  const prompts = []
  globalThis.window = { isSecureContext: true }
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    writable: true,
    value: {
      mediaDevices: {
        getUserMedia: () => new Promise((resolve, reject) => prompts.push({ allow: resolve, deny: reject })),
        enumerateDevices: async () => [{ kind: 'videoinput', deviceId: 'cam1', label: 'Camera' }],
      },
    },
  })
  return prompts
}

test('captureGate: only the newest request counts, and none after Stop or closing', () => {
  const gate = captureGate()
  const first = gate.begin()
  assert.equal(gate.isCurrent(first), true)
  const second = gate.begin()
  assert.equal(gate.isCurrent(first), false, 'a newer request makes the older one stale')
  const late = fakeStream()
  assert.equal(gate.keep(first, late), null)
  assert.equal(isOn(late), false, 'a stale stream is switched off')
  const kept = fakeStream()
  assert.equal(gate.keep(second, kept), kept)
  assert.equal(isOn(kept), true)
  const third = gate.begin()
  gate.cancel()
  assert.equal(gate.isCurrent(third), false, 'Stop makes the pending request stale')
  const fourth = gate.begin()
  gate.close()
  assert.equal(gate.isCurrent(fourth), false, 'closing the tool makes everything stale')
  assert.equal(gate.isCurrent(gate.begin()), false, 'and anything begun afterwards')
  gate.open()
  assert.equal(gate.isCurrent(gate.begin()), true, 'reopened (React runs effects twice in development)')
  stopStream(null)
  stopStream({})
  stopStream({ getTracks: () => [{ stop() { throw new Error('gone') } }] })
})

test('useCaptureGate closes with the component', async () => {
  let gate
  React.mount(() => { gate = useCaptureGate() })
  const request = gate.begin()
  React.unmount()
  const stream = fakeStream()
  assert.equal(gate.keep(request, stream), null)
  assert.equal(isOn(stream), false)
})

test('a camera allowed after the tool closed is switched off', async () => {
  const prompts = fakeDevices()
  const camera = React.mount(() => useCameraStream())
  const pending = camera.start({})
  React.unmount() // the user opens another tool while the permission prompt is still showing
  const stream = fakeStream()
  prompts[0].allow(stream) // ...and then allows the camera
  assert.equal(await pending, null)
  assert.equal(isOn(stream), false)
})

test('quick changes of camera or resolution leave only the newest stream on', async () => {
  const prompts = fakeDevices()
  let camera = React.mount(() => useCameraStream())
  const firstStart = camera.start({})
  const first = fakeStream()
  prompts[0].allow(first)
  assert.equal(await firstStart, first)
  camera = React.render()
  assert.equal(camera.stream, first)
  assert.deepEqual(camera.devices.map(d => d.deviceId), ['cam1'])
  // Two changes before the first restart has finished.
  const restartA = camera.start({ width: 1920 })
  const restartB = camera.start({ width: 640 })
  assert.equal(isOn(first), false, 'the old stream stops when a restart begins')
  const a = fakeStream()
  const b = fakeStream()
  prompts[2].allow(b)
  prompts[1].allow(a) // the older request is answered last
  assert.equal(await restartA, null)
  assert.equal(await restartB, b)
  assert.equal(isOn(a), false, 'the superseded stream is switched off')
  assert.equal(isOn(b), true)
  camera = React.render()
  assert.equal(camera.stream, b)
  assert.equal(camera.starting, false)
  camera.stop()
  assert.equal(isOn(b), false)
  React.unmount()
})

test('Stop while the camera is starting keeps it off when access arrives', async () => {
  const prompts = fakeDevices()
  let camera = React.mount(() => useCameraStream())
  const pending = camera.start({})
  camera.stop()
  const late = fakeStream()
  prompts[0].allow(late)
  assert.equal(await pending, null)
  assert.equal(isOn(late), false)
  camera = React.render()
  assert.equal(camera.stream, null)
  assert.equal(camera.starting, false)
  // A refusal for a stale request does not show an error either.
  const again = camera.start({})
  camera.stop()
  prompts[1].deny(Object.assign(new Error('denied'), { name: 'NotAllowedError' }))
  assert.equal(await again, null)
  assert.equal(React.render().error, '')
  // A refusal for the current request does.
  const third = camera.start({})
  prompts[2].deny(Object.assign(new Error('denied'), { name: 'NotAllowedError' }))
  assert.equal(await third, null)
  assert.notEqual(React.render().error, '')
  React.unmount()
})
