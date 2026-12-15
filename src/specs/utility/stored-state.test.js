import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadStored, saveStored } from './stored-state.js'

// A stand-in for localStorage that records every write.
function fakeStorage(entries = {}) {
  const data = new Map(Object.entries(entries))
  const writes = []
  return {
    data,
    writes,
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { writes.push([key, value]); data.set(key, String(value)) },
  }
}

// What useStoredState does: load once, then save the current value after every render.
function visit(getStorage, key, initial) {
  const loaded = loadStored(getStorage, key, initial)
  let saved = loaded.text
  return { value: loaded.value, save: value => { saved = saveStored(getStorage, key, value, saved) } }
}

test('a first visit writes nothing until the value changes', () => {
  const storage = fakeStorage()
  const page = visit(() => storage, 'filezard:pomodoro', { focus: 25, sound: true })
  assert.deepEqual(page.value, { focus: 25, sound: true })
  page.save(page.value) // first render
  page.save(page.value) // React runs effects twice in development
  page.save({ focus: 25, sound: true }) // an equal copy is not a change
  assert.deepEqual(storage.writes, [])
  assert.equal(storage.data.size, 0)

  page.save({ focus: 30, sound: true })
  assert.deepEqual(storage.writes, [['filezard:pomodoro', '{"focus":30,"sound":true}']])
  page.save({ focus: 30, sound: true })
  assert.equal(storage.writes.length, 1, 'the same value again writes nothing')
  page.save({ focus: 25, sound: true })
  assert.equal(storage.writes.length, 2)
  assert.equal(storage.data.get('filezard:pomodoro'), '{"focus":25,"sound":true}', 'a change back to the default is saved too')
})

test('a null default (Countdown to Date) is not written either', () => {
  const storage = fakeStorage()
  const page = visit(() => storage, 'filezard:date-countdown', null)
  assert.equal(page.value, null)
  page.save(null)
  assert.deepEqual(storage.writes, [])
  page.save({ title: 'Launch', target: '2027-01-01T09:00' })
  assert.equal(storage.data.get('filezard:date-countdown'), '{"title":"Launch","target":"2027-01-01T09:00"}')
})

test('values saved earlier are read and left as they are', () => {
  const storage = fakeStorage({
    'filezard:world-clock': '["Asia/Tokyo|Tokyo","Europe/London|London"]',
    // Saved by hand or by an older version, with spaces: the same value, so no rewrite.
    'filezard:world-clock-options': '{ "hour12": true, "seconds": false }',
    // Earlier versions saved the default on the first visit; it still loads.
    'filezard:date-countdown': 'null',
  })
  const clock = visit(() => storage, 'filezard:world-clock', ['America/New_York|New York'])
  assert.deepEqual(clock.value, ['Asia/Tokyo|Tokyo', 'Europe/London|London'])
  clock.save(clock.value)
  const options = visit(() => storage, 'filezard:world-clock-options', { hour12: false, seconds: true })
  assert.deepEqual(options.value, { hour12: true, seconds: false })
  options.save({ hour12: true, seconds: false })
  const countdown = visit(() => storage, 'filezard:date-countdown', { title: 'x' })
  assert.equal(countdown.value, null)
  countdown.save(null)
  assert.deepEqual(storage.writes, [])

  clock.save(['Asia/Tokyo|Tokyo'])
  assert.deepEqual(storage.writes, [['filezard:world-clock', '["Asia/Tokyo|Tokyo"]']])
})

test('damaged entries and blocked storage fall back to the default without errors', () => {
  // Not JSON: the default is used, and the entry is only replaced by a real change.
  const damaged = fakeStorage({ 'filezard:pomodoro': '{"focus":' })
  const page = visit(() => damaged, 'filezard:pomodoro', { focus: 25 })
  assert.deepEqual(page.value, { focus: 25 })
  page.save({ focus: 25 })
  assert.deepEqual(damaged.writes, [])
  page.save({ focus: 40 })
  assert.equal(damaged.data.get('filezard:pomodoro'), '{"focus":40}')

  // Reading localStorage itself throws (blocked by the browser), or there is no storage.
  const blocked = () => { throw Object.assign(new Error('The operation is insecure.'), { name: 'SecurityError' }) }
  for (const getStorage of [blocked, () => null]) {
    const memoryOnly = visit(getStorage, 'k', [1, 2])
    assert.deepEqual(memoryOnly.value, [1, 2])
    assert.doesNotThrow(() => memoryOnly.save([3]))
  }

  // Storage full: nothing breaks, and the next change tries again.
  let full = true
  const quota = fakeStorage()
  const setItem = quota.setItem
  quota.setItem = (key, value) => { if (full) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' }); setItem(key, value) }
  const loaded = loadStored(() => quota, 'k', 'a')
  assert.equal(saveStored(() => quota, 'k', 'b', loaded.text), '"a"', 'a failed write keeps what storage still holds')
  full = false
  assert.equal(saveStored(() => quota, 'k', 'b', '"a"'), '"b"')
  assert.equal(quota.data.get('k'), '"b"')
})

test('values that cannot be written as JSON are skipped', () => {
  const storage = fakeStorage()
  const loop = {}
  loop.self = loop
  assert.equal(saveStored(() => storage, 'k', loop, '"a"'), '"a"')
  assert.equal(saveStored(() => storage, 'k', undefined, '"a"'), '"a"')
  assert.deepEqual(storage.writes, [])
})
